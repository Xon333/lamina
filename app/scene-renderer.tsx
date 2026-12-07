import {useEffect, useMemo, useRef} from 'react';
import * as T from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {mergePickerGeometries} from './model-geometry';
import {GpuFrameGate, VisibleFrameClock, updateVisibleControls} from './scene-frame';
import {createExplosionLayout} from './explosion-layout';
import {decodeModelResponse, loadModelChunks} from './model-download';
import {setStudioEnvironment, STUDIO_ROUGHNESS} from './studio-lighting';
import {createElbowLabels} from './elbow-labels';
import {PointerTap} from './pointer-tap';
import {CAMERA_VIEWS, type View} from './camera-views';
import {SYSTEMS, type SystemId} from './anatomy';
import type {SceneGeometry} from './scene-scope';
import {DEFAULT_HIGHLIGHT, HIGHLIGHTS, sceneVisibility, type SceneState} from './scene-state';
let nextOwner = 0;
interface Props {
  geometry: SceneGeometry;
  state: SceneState;
  onSelect: (id: string) => void;
  onProgress: (n: number) => void;
  onError: (s: string) => void;
}
export default function SceneRenderer({geometry, state, onSelect, onProgress, onError}: Props) {
  const visibility = useMemo(() => sceneVisibility(state), [state]);
  const host = useRef<HTMLDivElement>(null),
    latest = useRef({state, visibility}),
    select = useRef(onSelect),
    progress = useRef(onProgress),
    error = useRef(onError),
    invalidate = useRef<() => void>(() => {}),
    resetHover = useRef<() => void>(() => {});
  latest.current = {state, visibility};
  select.current = onSelect;
  progress.current = onProgress;
  error.current = onError;
  useEffect(() => {
    const {parts, chunks} = geometry;
    const el = host.current!;
    el.dataset.sceneOwner = String(++nextOwner);
    el.dataset.loadState = 'loading';
    el.dataset.geometryParts = String(parts.length);
    el.dataset.geometryChunks = String(chunks.length);
    el.dataset.loadedChunks = '0';
    el.dataset.pickerOwners = '0';
    el.dataset.renderBatches = '0';
    el.dataset.highlightedParts = '0';
    el.dataset.visibleParts = '0';
    el.dataset.autoRotate = 'false';
    let disposed = false,
      frame = 0,
      dirty = true,
      ready = false,
      lastFit = '',
      layoutKey = '',
      amount = 0;
    let inViewport = true,
      contextUnavailable = false,
      inFrame = false;
    const frameClock = new VisibleFrameClock();
    // Keep chunk arrival CPU-only: drawing every partial assembly multiplies loading work.
    const canRender = () =>
      ready &&
      !disposed &&
      !contextUnavailable &&
      !document.hidden &&
      inViewport &&
      el.clientWidth > 0 &&
      el.clientHeight > 0;
    // One pending frame at most. Camera damping and explicit animation keep it alive;
    // a settled or hidden viewer has no frame callback or polling timer.
    const requestFrame = () => {
      if (!frame && !inFrame && canRender()) frame = requestAnimationFrame(animate);
    };
    const requestRender = () => {
      dirty = true;
      requestFrame();
    };
    const suspend = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      frameClock.reset();
    };
    const visibilityChanged = () => {
      if (canRender()) {
        frameClock.reset();
        requestRender();
      } else {
        clearHover();
        suspend();
      }
    };
    let lastState: SceneState | null = null;
    const abort = new AbortController();
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({antialias: true, alpha: true});
    } catch {
      el.dataset.loadState = 'error';
      error.current(
        'This browser could not start the 3D viewer. Please try a browser with WebGL enabled.',
      );
      return;
    }
    const gpu = new GpuFrameGate(renderer.getContext());
    renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 768 ? 1.5 : 2));
    renderer.setClearColor(0, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive human anatomy. Drag to orbit, pinch or scroll to zoom, and tap a structure to inspect it.',
    );
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(34, 1, 0.005, 100),
      controls = new OrbitControls(camera, renderer.domElement);
    camera.position.set(1.4, 1.05, 3.6);
    controls.target.set(0, 0.85, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.minDistance = 0.07;
    controls.maxDistance = 40;
    controls.minPolarAngle = 0.00001;
    controls.maxPolarAngle = Math.PI - 0.00001;
    const disposeEnvironment = setStudioEnvironment(renderer, scene);
    scene.add(new T.HemisphereLight(0xfff6e8, 0xbbb2a5, 0.48));
    const key = new T.DirectionalLight(0xfff6e9, 2.45);
    key.position.set(-3, 4, 3);
    scene.add(key);
    const rim = new T.DirectionalLight(0xe2edff, 1.35);
    rim.position.set(2, 2, -3);
    scene.add(rim);
    const width = T.MathUtils.ceilPowerOfTwo(parts.length);
    let data = new Float32Array(width * 4),
      selectedData = new Uint8Array(width * 4),
      markerPositions = new Float32Array(parts.length * 3);
    const partTexture = new T.DataTexture(data, width, 1, T.RGBAFormat, T.FloatType);
    partTexture.needsUpdate = true;
    const selectionTexture = new T.DataTexture(selectedData, width, 1);
    selectionTexture.needsUpdate = true;
    const materials: T.Material[] = [],
      geometries: T.BufferGeometry[] = [],
      pickers: (T.Mesh | undefined)[] = [],
      centers = parts.map((p) =>
        new T.Vector3()
          .fromArray(p.bounds[0])
          .add(new T.Vector3().fromArray(p.bounds[1]))
          .multiplyScalar(0.5),
      );
    const pickMaterial = new T.MeshBasicMaterial({side: T.DoubleSide});
    materials.push(pickMaterial);
    const batches: {mesh: T.Mesh; indices: number[]}[] = [];
    const offsets: T.Vector3[] = [],
      bounds = parts.map(
        (p) =>
          new T.Box3(
            new T.Vector3().fromArray(p.bounds[0]),
            new T.Vector3().fromArray(p.bounds[1]),
          ),
      );
    const markerGeometry = new T.BufferGeometry();
    markerGeometry.setAttribute('position', new T.BufferAttribute(markerPositions, 3));
    const markerMaterial = new T.PointsMaterial({
      color: 0xb1bcc4,
      size: 5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.82,
      depthTest: false,
    });
    markerMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\nif (distance(gl_PointCoord, vec2(0.5)) > 0.5) discard;',
      );
    };
    const markers = new T.Points(markerGeometry, markerMaterial);
    markers.frustumCulled = false;
    markers.renderOrder = 10;
    markers.visible = false;
    scene.add(markers);
    const hover = document.createElement('div');
    hover.className = 'part-hover';
    hover.setAttribute('role', 'tooltip');
    hover.hidden = true;
    el.appendChild(hover);
    type Target = {
      index: number;
      x: number;
      y: number;
      left: number;
      right: number;
      top: number;
      bottom: number;
    };
    let targets: Target[] = [];
    const projected = new T.Vector3();
    const vertex = new T.Vector3();
    const findTarget = (x: number, y: number, radius: number) => {
      let best = -1,
        score = Infinity;
      for (const t of targets) {
        if (!pickable(t.index)) continue;
        const dx = Math.max(t.left - x, 0, x - t.right),
          dy = Math.max(t.top - y, 0, y - t.bottom),
          distance = Math.hypot(dx, dy);
        if (distance > radius) continue;
        const candidate = distance + Math.hypot(t.x - x, t.y - y) * 0.025;
        if (candidate < score) {
          score = candidate;
          best = t.index;
        }
      }
      return best;
    };
    const selectionActive = {value: 0},
      selectionAccent = {value: new T.Color(HIGHLIGHTS[DEFAULT_HIGHLIGHT])},
      hoveredPart = {value: -1};
    const materialFor = (system: string) => {
      const m = new T.MeshStandardMaterial({
        color: SYSTEMS.find((s) => s.id === system)?.color ?? '#aebbb8',
        metalness: 0,
        roughness: STUDIO_ROUGHNESS,
        envMapIntensity: 0.27,
        side: T.DoubleSide,
      });
      m.onBeforeCompile = (shader) => {
        shader.uniforms.partState = {value: partTexture};
        shader.uniforms.selectionState = {value: selectionTexture};
        shader.uniforms.stateWidth = {value: width};
        shader.uniforms.selectionActive = selectionActive;
        shader.uniforms.selectionAccent = selectionAccent;
        shader.uniforms.hoveredPart = hoveredPart;
        const varyings = `varying float partVisible;
          varying float partSelected;
          varying float partHovered;`;
        shader.vertexShader = `attribute float partIndex;
          uniform sampler2D partState;
          uniform sampler2D selectionState;
          uniform float stateWidth;
          uniform float hoveredPart;
          ${varyings}
          ${shader.vertexShader}`;
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec2 stateUv = vec2((partIndex + 0.5) / stateWidth, 0.5);
          vec4 state = texture2D(partState, stateUv);
          transformed += state.xyz;
          partVisible = state.w;
          partSelected = texture2D(selectionState, stateUv).r;
          partHovered = 1.0 - step(0.5, abs(partIndex - hoveredPart));`,
        );
        shader.fragmentShader = `uniform float selectionActive;
          uniform vec3 selectionAccent;
          ${varyings}
          ${shader.fragmentShader}`;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nif (partVisible < 0.5) discard;',
        );
        // Tint the diffuse material in linear colour. The actual normals, lights and
        // occlusion still model every ridge and recess, including on the active part.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 contextColor = vec3(0.16, 0.15, 0.13) + 0.45 * luminance(diffuseColor.rgb);
          diffuseColor.rgb = mix(diffuseColor.rgb, contextColor, selectionActive * 0.72);
          float tint = max(partSelected, partHovered * 0.58);
          diffuseColor.rgb = mix(diffuseColor.rgb, selectionAccent, tint);
          diffuseColor.a = mix(diffuseColor.a, 1.0, partSelected);`,
        );
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
          outgoingLight += selectionAccent * (0.025 + 0.22 * edge * edge) * tint;
          #include <opaque_fragment>`,
        );
      };
      materials.push(m);
      return m;
    };
    const mats = new Map(SYSTEMS.map((s) => [s.id, materialFor(s.id)]));
    let loaded = 0;
    const loadChunk = async (ci: number) => {
      const {source: chunk, partIndices} = chunks[ci];
      const compressed = !!chunk.gzip && typeof DecompressionStream !== 'undefined';
      const response = await fetch(compressed ? chunk.gzip! : chunk.url, {signal: abort.signal});
      const buffer = await decodeModelResponse(response, chunk.bytes, compressed, abort.signal);
      if (disposed || contextUnavailable) return;
      const groups = new Map<SystemId, {geometries: T.BufferGeometry[]; indices: number[]}>();
      for (const i of partIndices) {
        const p = parts[i];
        const g = new T.BufferGeometry();
        geometries.push(g);
        g.setAttribute(
          'position',
          new T.BufferAttribute(new Float32Array(buffer, p.positions, p.vertexCount * 3), 3),
        );
        // GPU normalized signed-short normals keep the complete atlas compact in memory.
        g.setAttribute(
          'normal',
          new T.BufferAttribute(new Int16Array(buffer, p.normals, p.vertexCount * 3), 3, true),
        );
        g.setIndex(new T.BufferAttribute(new Uint32Array(buffer, p.indices, p.indexCount), 1));
        g.boundingBox = bounds[i].clone();
        g.computeBoundingSphere();
        const pick = new T.Mesh(g, pickMaterial);
        pick.matrixAutoUpdate = false;
        pickers[i] = pick;
        g.setAttribute(
          'partIndex',
          new T.BufferAttribute(new Float32Array(p.vertexCount).fill(i), 1),
        );
        const group = groups.get(p.system) ?? {geometries: [], indices: []};
        group.geometries.push(g);
        group.indices.push(i);
        groups.set(p.system, group);
      }
      for (const [system, group] of groups) {
        const merged = mergePickerGeometries(group.geometries);
        geometries.push(merged);
        const mesh = new T.Mesh(merged, mats.get(system));
        mesh.frustumCulled = false;
        mesh.visible = false;
        batches.push({mesh, indices: group.indices});
        scene.add(mesh);
      }
      lastState = null;
      loaded++;
      el.dataset.loadedChunks = String(loaded);
      el.dataset.pickerOwners = String(pickers.filter(Boolean).length);
      el.dataset.renderBatches = String(batches.length);
      progress.current(Math.round((loaded / chunks.length) * 100));
      requestRender();
    };

    const viewDirection = (view: View) =>
      new T.Vector3(...CAMERA_VIEWS[view].direction).normalize();
    // Fit the visible assembly inside its own canvas. Controls and inspectors occupy
    // separate layout cells. Projecting the corners also handles side and pole views.
    const fit = (view: View) => {
      const box = new T.Box3(),
        translated = new T.Box3(),
        offset = new T.Vector3();
      bounds.forEach((source, i) => {
        if (data[i * 4 + 3] > 0.5)
          box.union(translated.copy(source).translate(offset.fromArray(data, i * 4)));
      });
      if (box.isEmpty()) return;
      const center = box.getCenter(new T.Vector3()),
        direction = viewDirection(view),
        right = new T.Vector3().crossVectors(camera.up, direction).normalize(),
        up = new T.Vector3().crossVectors(direction, right),
        tangent = Math.tan(T.MathUtils.degToRad(camera.fov / 2)),
        padding = latest.current.state.labelConcepts ? 1.22 : 1.12;
      let distance = controls.minDistance;
      for (let i = 0; i < 8; i++) {
        offset
          .set(
            i & 1 ? box.max.x : box.min.x,
            i & 2 ? box.max.y : box.min.y,
            i & 4 ? box.max.z : box.min.z,
          )
          .sub(center);
        const extent = Math.max(
          Math.abs(offset.dot(right)) / camera.aspect,
          Math.abs(offset.dot(up)),
        );
        distance = Math.max(
          distance,
          offset.dot(direction) + (padding * extent) / tangent + camera.near,
        );
      }
      controls.maxDistance = Math.max(40, distance * 2);
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(direction, distance);
      controls.update();
      invalidateProjection();
      dirty = true;
    };
    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) {
        suspend();
        return;
      }
      layoutKey = '';
      invalidateProjection();
      lastState = null;
      lastFit = '';
      renderer.setPixelRatio(
        Math.min(devicePixelRatio, el.clientWidth < 768 || el.clientHeight < 600 ? 1.5 : 2),
      );
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
      requestRender();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    const intersection = new IntersectionObserver((entries) => {
      inViewport = entries.some((entry) => entry.isIntersecting);
      visibilityChanged();
    });
    intersection.observe(el);
    document.addEventListener('visibilitychange', visibilityChanged);
    const raycaster = new T.Raycaster(),
      pointer = new T.Vector2(),
      tap = new PointerTap(),
      worldBox = new T.Box3(),
      hitPoint = new T.Vector3();
    let hoverPoint: {clientX: number; clientY: number} | null = null,
      hoverDirty = false,
      labelsDirty = false,
      hasSolid = false;
    const anchors = new Map<number, {x: number; y: number} | null>();
    let labels: ReturnType<typeof createElbowLabels> | undefined;
    let labelConcepts: SceneState['labelConcepts'];
    const setHoveredPart = (index: number) => {
      if (index === hoveredPart.value) return;
      hoveredPart.value = index;
      requestRender();
    };
    const clearHover = () => {
      setHoveredPart(-1);
      hoverPoint = null;
      hoverDirty = false;
      hover.hidden = true;
      renderer.domElement.style.cursor = 'grab';
    };
    const invalidateProjection = () => {
      anchors.clear();
      labelsDirty = true;
      hoverDirty = !!hoverPoint;
    };
    const cameraChanged = () => {
      invalidateProjection();
      requestRender();
    };
    controls.addEventListener('start', clearHover);
    controls.addEventListener('change', cameraChanged);
    const pickable = (i: number) =>
      data[i * 4 + 3] > 0.5 &&
      latest.current.visibility.includes(parts[i]) &&
      !(hasSolid && parts[i].system === 'integumentary');
    const pickMesh = (x: number, y: number) => {
      pointer.set((x / el.clientWidth) * 2 - 1, 1 - (y / el.clientHeight) * 2);
      raycaster.setFromCamera(pointer, camera);
      // In the full body a ray can cross many nested organs. Test bounding boxes
      // front to back so a nearer surface can rule out every more distant mesh.
      const candidates: {mesh: T.Mesh; index: number; entry: number}[] = [];
      const ray = raycaster.ray;
      pickers.forEach((mesh, i) => {
        if (!mesh || !pickable(i)) return;
        worldBox.copy(bounds[i]).translate(mesh.position);
        if (!ray.intersectBox(worldBox, hitPoint)) return;
        const entry = worldBox.containsPoint(ray.origin) ? 0 : ray.origin.distanceTo(hitPoint);
        candidates.push({mesh, index: i, entry});
      });
      candidates.sort((a, b) => a.entry - b.entry);
      let nearest = Infinity,
        found = -1;
      for (const {mesh, index, entry} of candidates) {
        if (entry > nearest) break;
        const hit = raycaster.intersectObject(mesh, false)[0];
        if (hit && hit.distance < nearest) {
          nearest = hit.distance;
          found = index;
        }
      }
      return found;
    };
    // A name can point only to a screen position whose frontmost mesh owns that name.
    // Try the centre first, then a bounded sample of its actual surface for curved or partly covered parts.
    const labelAnchor = (i: number) => {
      if (anchors.has(i)) return anchors.get(i) ?? null;
      const mesh = pickers[i];
      let anchor = null;
      if (mesh && pickable(i)) {
        const vertices = mesh.geometry.getAttribute('position');
        const indices = mesh.geometry.getIndex()!;
        const {start, count} = mesh.geometry.drawRange;
        for (let sample = 0; sample <= 16; sample++) {
          if (!sample) projected.copy(centers[i]);
          else {
            // Picker attributes span a merged batch. Only these indexed triangles belong to this mesh.
            const face = start + 3 * Math.floor(((sample - 0.5) / 16) * (count / 3));
            projected.set(0, 0, 0);
            for (let k = face; k < face + 3; k++)
              projected.add(vertex.fromBufferAttribute(vertices, indices.getX(k)));
            projected.multiplyScalar(1 / 3);
          }
          projected.add(mesh.position).project(camera);
          if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1)
            continue;
          const x = Math.round(((projected.x + 1) * el.clientWidth) / 2);
          const y = Math.round(((1 - projected.y) * el.clientHeight) / 2);
          if (pickMesh(x, y) === i) {
            anchor = {x, y};
            break;
          }
        }
      }
      anchors.set(i, anchor);
      return anchor;
    };
    const pickTarget = (x: number, y: number, radius: number) => {
      const found = pickMesh(x, y);
      return found < 0 && amount > 0.45 ? findTarget(x, y, radius) : found;
    };
    const down = (e: PointerEvent) => {
      clearHover();
      tap.down(e.pointerId, e.clientX, e.clientY, e.pointerType === 'touch' ? 12 : 5);
    };
    const move = (e: PointerEvent) => {
      tap.move(e.pointerId, e.clientX, e.clientY);
      if (!ready || e.buttons || e.pointerType === 'touch') {
        clearHover();
        return;
      }
      if (hoverPoint?.clientX === e.clientX && hoverPoint.clientY === e.clientY) return;
      hoverPoint = {clientX: e.clientX, clientY: e.clientY};
      hoverDirty = true;
      requestFrame();
    };
    const updateHover = () => {
      if (!hoverPoint || !hoverDirty) return;
      hoverDirty = false;
      const rect = el.getBoundingClientRect();
      const x = hoverPoint.clientX - rect.left,
        y = hoverPoint.clientY - rect.top;
      const index = pickTarget(x, y, 12);
      setHoveredPart(index);
      hover.hidden = index < 0;
      renderer.domElement.style.cursor = index < 0 ? 'grab' : 'pointer';
      if (index >= 0) {
        if (hover.textContent !== parts[index].name) hover.textContent = parts[index].name;
        hover.style.left = `${Math.max(8, Math.min(x + 14, el.clientWidth - hover.offsetWidth - 8))}px`;
        hover.style.top = `${Math.max(8, Math.min(y + 18, el.clientHeight - hover.offsetHeight - 8))}px`;
      }
    };
    const cancel = (e: PointerEvent) => {
      tap.cancel(e.pointerId);
      clearHover();
    };
    const chooseMesh = (index: number) => {
      if (ready && index >= 0 && pickable(index)) {
        clearHover();
        select.current(parts[index].id);
      }
    };
    const up = (e: PointerEvent) => {
      if (!tap.up(e.pointerId, e.clientX, e.clientY) || !ready) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      chooseMesh(pickTarget(x, y, e.pointerType === 'touch' ? 24 : 16));
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', cancel);
    renderer.domElement.addEventListener('pointerleave', clearHover);
    const requestLabels = () => {
      labelsDirty = true;
      requestFrame();
    };
    let lastExtent = -1;
    function animate(time: number) {
      frame = 0;
      if (!canRender()) {
        frameClock.reset();
        return;
      }
      // Check only for requested work. The final idle frame leaves no polling loop;
      // a later input reuses its completed fence before submitting the latest state.
      if (!gpu.ready()) {
        frame = requestAnimationFrame(animate);
        return;
      }
      inFrame = true;
      const dt = frameClock.tick(time);
      const {state: s, visibility} = latest.current;
      const {focusIds, highlighted, includes} = visibility;
      if (s.labelConcepts !== labelConcepts) {
        labels?.dispose();
        labelConcepts = s.labelConcepts;
        labels = labelConcepts
          ? createElbowLabels(el, parts, labelConcepts, chooseMesh, requestLabels)
          : undefined;
        invalidateProjection();
      }
      const isolated = focusIds !== null;
      const changed =
        lastState?.highlight !== s.highlight ||
        lastState?.visible !== s.visible ||
        lastState?.selected !== s.selected ||
        lastState?.isolate !== s.isolate ||
        lastState?.context !== s.context ||
        lastState?.scope !== s.scope;
      const moving = Math.abs(amount - s.explode) > 0.0001;
      if (moving) {
        amount = T.MathUtils.damp(amount, s.explode, 8, dt);
        dirty = true;
      }
      if (changed || moving || lastExtent < 0) {
        const visibleParts = parts.filter(includes);
        const nextLayoutKey =
          visibleParts.map((p) => p.id).join(',') + ':' + camera.aspect.toFixed(3);
        if (nextLayoutKey !== layoutKey) {
          invalidateProjection();
          const layout = createExplosionLayout(visibleParts, camera.aspect);
          parts.forEach((p, i) => {
            const cell = layout.cells.get(p.id);
            offsets[i] = cell ? new T.Vector3(cell.x, cell.y + 0.85, 0) : centers[i].clone();
          });
          layoutKey = nextLayoutKey;
        }

        let highlightedCount = 0,
          visibleCount = 0;
        parts.forEach((p, i) => {
          const c = centers[i],
            destination = offsets[i];
          let dx = 0,
            dy = 0,
            dz = 0;
          if (amount <= 0.45) {
            const t = amount / 0.45;
            const group = SYSTEMS.findIndex((sys) => sys.id === p.system);
            const angle = (group / SYSTEMS.length) * Math.PI * 2;
            dx = Math.sin(angle) * t * 0.48;
            dy = (c.y - 0.85) * t * 0.28;
            dz = Math.cos(angle) * t * 0.48;
          } else {
            const t = (amount - 0.45) / 0.55,
              group = SYSTEMS.findIndex((sys) => sys.id === p.system),
              angle = (group / SYSTEMS.length) * Math.PI * 2;
            dx = T.MathUtils.lerp(Math.sin(angle) * 0.48, destination.x - c.x, t);
            dy = T.MathUtils.lerp((c.y - 0.85) * 0.28, destination.y - c.y, t);
            dz = T.MathUtils.lerp(Math.cos(angle) * 0.48, -c.z, t);
          }
          const selected = highlighted.has(p.id);
          data.set([dx, dy, dz, includes(p) ? 1 : 0], i * 4);
          selectedData[i * 4] = selected ? 255 : 0;
          if (data[i * 4 + 3] > 0.5) {
            visibleCount++;
            if (selected) highlightedCount++;
          }
          markerPositions.set(
            data[i * 4 + 3] > 0.5 ? [c.x + dx, c.y + dy, c.z + dz] : [10000, 10000, 10000],
            i * 3,
          );
          const mesh = pickers[i];
          if (mesh) {
            mesh.position.set(dx, dy, dz);
            mesh.updateMatrix();
            mesh.updateMatrixWorld(true);
          }
        });
        // Keep the existing per-part shader mask for mixed batches. Entirely hidden
        // batches need no draw call, vertex work or fragment discard.
        batches.forEach(({mesh, indices}) => {
          mesh.visible = indices.some((i) => data[i * 4 + 3] > 0.5);
        });
        selectionAccent.value.set(HIGHLIGHTS[s.highlight ?? DEFAULT_HIGHLIGHT]);
        selectionActive.value = highlightedCount ? 1 : 0;
        hasSolid = visibleParts.some((p) => p.system !== 'integumentary');
        const skin = mats.get('integumentary')!;
        // Skin is a faint shell around internal anatomy, and a solid study surface by itself.
        skin.needsUpdate = skin.transparent !== hasSolid;
        skin.transparent = hasSolid;
        skin.depthWrite = !hasSolid;
        skin.opacity = hasSolid ? 0.1 : 1;
        if (moving) invalidateProjection();
        el.dataset.highlightedParts = String(highlightedCount);
        el.dataset.visibleParts = String(visibleCount);
        partTexture.needsUpdate = true;
        selectionTexture.needsUpdate = true;
        markerGeometry.attributes.position.needsUpdate = true;
        lastExtent = amount;
        dirty = true;
      }
      const fitKey = [s.view, s.reset, focusIds?.join(','), el.clientWidth, el.clientHeight].join(
        ':',
      );
      if (fitKey !== lastFit || moving) {
        fit(!isolated && amount > 0.5 ? 'front' : s.view);
        lastFit = fitKey;
      }
      controls.enableRotate = amount < 0.8;
      controls.mouseButtons.LEFT = amount < 0.8 ? T.MOUSE.ROTATE : T.MOUSE.PAN;
      controls.touches.ONE = amount < 0.8 ? T.TOUCH.ROTATE : T.TOUCH.PAN;
      markers.visible = amount > 0.75;
      controls.autoRotate = s.rotate && amount < 0.4;
      controls.autoRotateSpeed = 0.65;
      const cameraMoving = updateVisibleControls(controls, dt);
      if (controls.autoRotate) dirty = true;
      if (dirty) {
        camera.updateMatrixWorld();
        targets = [];
        if (amount > 0.45) {
          parts.forEach((p, i) => {
            if (data[i * 4 + 3] < 0.5 || (hasSolid && p.system === 'integumentary')) return;
            let left = Infinity,
              right = -Infinity,
              top = Infinity,
              bottom = -Infinity;
            for (let corner = 0; corner < 8; corner++) {
              projected
                .set(
                  p.bounds[corner & 1 ? 1 : 0][0] + data[i * 4],
                  p.bounds[corner & 2 ? 1 : 0][1] + data[i * 4 + 1],
                  p.bounds[corner & 4 ? 1 : 0][2] + data[i * 4 + 2],
                )
                .project(camera);
              const x = ((projected.x + 1) * el.clientWidth) / 2,
                y = ((1 - projected.y) * el.clientHeight) / 2;
              left = Math.min(left, x);
              right = Math.max(right, x);
              top = Math.min(top, y);
              bottom = Math.max(bottom, y);
            }
            projected
              .copy(centers[i])
              .add(new T.Vector3(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]))
              .project(camera);
            if (projected.z < -1 || projected.z > 1) return;
            targets.push({
              index: i,
              x: ((projected.x + 1) * el.clientWidth) / 2,
              y: ((1 - projected.y) * el.clientHeight) / 2,
              left,
              right,
              top,
              bottom,
            });
          });
        }
      }
      updateHover();
      if (dirty) {
        el.dataset.autoRotate = String(controls.autoRotate);
        renderer.render(scene, camera);
        gpu.submitted();
        dirty = false;
      }

      if (labels && labelsDirty) labels.update(highlighted, labelAnchor);
      labelsDirty = false;
      lastState = s;
      inFrame = false;
      if (Math.abs(amount - s.explode) > 0.0001 || controls.autoRotate || cameraMoving)
        frame = requestAnimationFrame(animate);
      else frameClock.reset();
    }
    resetHover.current = clearHover;
    invalidate.current = () => {
      labelsDirty = true;
      requestRender();
    };
    requestRender();
    // Failure and unmount share one release path. A failed load must not leave
    // partial batches alive or let another worker resurrect this renderer.
    const release = (status: 'disposed' | 'error' | 'context-lost') => {
      if (disposed) return;
      disposed = true;
      ready = false;
      invalidate.current = () => {};
      resetHover.current = () => {};
      abort.abort();
      suspend();
      gpu.dispose();
      observer.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', visibilityChanged);
      controls.removeEventListener('change', cameraChanged);
      controls.removeEventListener('start', clearHover);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', cancel);
      renderer.domElement.removeEventListener('pointerleave', clearHover);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      const owned = new Set(geometries);
      scene.traverse((o) => {
        if (o instanceof T.Mesh && !owned.has(o.geometry)) {
          geometries.push(o.geometry);
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          materials.push(...ms);
        }
      });
      geometries.push(markerGeometry);
      for (const geometry of new Set(geometries)) {
        geometry.dispose();
        geometry.setIndex(null);
        for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
      }
      for (const material of new Set([...materials, markerMaterial])) {
        material.dispose();
        material.onBeforeCompile = () => {};
      }
      scene.environment = null;
      scene.clear();
      disposeEnvironment();
      partTexture.dispose();
      selectionTexture.dispose();
      partTexture.source.data = null;
      selectionTexture.source.data = null;
      geometries.length = 0;
      materials.length = 0;
      pickers.length = 0;
      batches.length = 0;
      mats.clear();
      centers.length = 0;
      bounds.length = 0;
      offsets.length = 0;
      targets = [];
      data = new Float32Array(0);
      selectedData = new Uint8Array(0);
      markerPositions = new Float32Array(0);
      lastState = null;
      clearHover();
      labels?.dispose();
      hover.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      el.dataset.loadState = status;
      el.dataset.loadedChunks = '0';
      el.dataset.pickerOwners = '0';
      el.dataset.renderBatches = '0';
      el.dataset.highlightedParts = '0';
      el.dataset.visibleParts = '0';
      el.dataset.autoRotate = 'false';
    };
    const contextLost = (e: Event) => {
      e.preventDefault();
      contextUnavailable = true;
      release('context-lost');
      error.current('The 3D session was paused by your device. Reload to continue.');
    };
    renderer.domElement.addEventListener('webglcontextlost', contextLost);
    void loadModelChunks(chunks.length, loadChunk, abort)
      .then(() => {
        if (!disposed && !contextUnavailable) {
          ready = true;
          el.dataset.loadState = 'ready';
          requestRender();
        }
      })
      .catch((e) => {
        if (!disposed && !contextUnavailable) {
          release('error');
          error.current(e instanceof Error ? e.message : 'Could not load the anatomy.');
        }
      });
    return () => release('disposed');
  }, [geometry]);
  useEffect(() => {
    resetHover.current();
  }, [state.scope, state.context, state.selected, state.isolate, state.reset]);
  useEffect(() => {
    invalidate.current();
  }, [state]);
  return <div className="scene" ref={host} />;
}
