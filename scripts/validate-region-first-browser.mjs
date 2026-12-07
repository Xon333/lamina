// Representative region-first checks on the caller's actual Playwright page.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseAtlasLink, resolveAtlasLink, serializeAtlasLink} from '../app/course-navigation.ts';
import {COURSE_SOURCE_PREFIX, courseSourceUrl, noteSourceLinks} from '../app/course-sources.ts';
import {SPACE_O_COURSE_ID} from '../app/course.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const geometryPath = (url) => /\/models\/[^/]+\.bin(?:\.gz)?$/.test(new URL(url).pathname);
const sceneModulePath = (url) =>
  /\/(?:app\/)?scene(?:-renderer)?(?:[.-])/.test(new URL(url).pathname);

// Adapted from validate-memory-browser.mjs: observe actual buffer ownership and
// the browser's context-lost event. Losing a context never counts as deletion.
function installOwnershipProbe() {
  const contexts = new WeakMap(),
    buffers = new WeakMap(),
    records = new Map(),
    observedExtensions = new WeakSet();
  let contextId = 0,
    bufferId = 0;
  // oxlint-disable-next-line typescript/unbound-method -- The wrapper restores the canvas receiver with apply.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (...args) {
    const gl = getContext.apply(this, args);
    if (gl && ['webgl', 'webgl2', 'experimental-webgl'].includes(args[0]) && !contexts.has(gl)) {
      const id = ++contextId,
        main = document.querySelector('main');
      contexts.set(gl, id);
      this.dataset.regionCheckContext = String(id);
      const record = {
        buffers: new Map(),
        bindings: new Map(),
        created: 0,
        deleted: 0,
        draws: 0,
        contextLost: false,
        contextLostEvent: false,
        initialRoute: {
          mode: main?.dataset.mode,
          scope: Number(main?.dataset.scopeCount ?? 0),
          selected: Number(main?.dataset.selectedCount ?? 0),
        },
      };
      records.set(id, record);
      this.addEventListener('webglcontextlost', () => {
        record.contextLost = true;
        record.contextLostEvent = true;
      });
      this.addEventListener('webglcontextrestored', () => {
        record.contextLost = false;
      });
    }
    return gl;
  };
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(
    Boolean,
  )) {
    for (const name of [
      'getExtension',
      'createBuffer',
      'bindBuffer',
      'bufferData',
      'deleteBuffer',
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
    ]) {
      if (!Object.hasOwn(type.prototype, name)) continue;
      const original = type.prototype[name];
      type.prototype[name] = function (...args) {
        const result = original.apply(this, args),
          record = records.get(contexts.get(this));
        if (!record) return result;
        if (
          name === 'getExtension' &&
          args[0] === 'WEBGL_lose_context' &&
          result &&
          !observedExtensions.has(result)
        ) {
          observedExtensions.add(result);
          const lose = result.loseContext,
            gl = this;
          result.loseContext = function (...values) {
            const value = lose.apply(this, values);
            // Observe the real context state, not merely a request. A detached
            // canvas can be collected before its asynchronous loss event arrives.
            record.contextLost = gl.isContextLost();
            return value;
          };
        }
        if (name === 'createBuffer' && result) {
          const id = ++bufferId;
          buffers.set(result, id);
          record.buffers.set(id, 0);
          record.created++;
        }
        if (name === 'bindBuffer')
          record.bindings.set(args[0], args[1] ? buffers.get(args[1]) : null);
        if (name === 'bufferData') {
          const id = record.bindings.get(args[0]),
            source = args[1];
          if (id !== undefined && id !== null) {
            let bytes = typeof source === 'number' ? source : source?.byteLength || 0;
            if (ArrayBuffer.isView(source) && args.length > 3) {
              const width = source.BYTES_PER_ELEMENT || 1,
                offset = args[3] || 0;
              bytes = args[4] ? args[4] * width : Math.max(0, source.byteLength - offset * width);
            }
            record.buffers.set(id, bytes);
          }
        }
        if (name === 'deleteBuffer' && args[0] && record.buffers.delete(buffers.get(args[0])))
          record.deleted++;
        if (name.startsWith('draw')) record.draws++;
        return result;
      };
    }
  }
  window.__regionFirstOwnership = () =>
    [...records].map(([id, record]) => ({
      id,
      connected: !!document.querySelector(`canvas[data-region-check-context="${id}"]`),
      buffers: record.buffers.size,
      bufferBytes: [...record.buffers.values()].reduce((a, b) => a + b, 0),
      created: record.created,
      deleted: record.deleted,
      draws: record.draws,
      contextLost: record.contextLost,
      contextLostEvent: record.contextLostEvent,
      initialRoute: record.initialRoute,
    }));
}

/**
 * The parent owns browser launch/closure. Run-code can import this function and
 * pass its existing page; all screenshots and the report remain local to output.
 * A fresh document is used for each cold route, retaining that same browser page.
 */
export async function checkRegionFirst({
  page,
  base,
  output = path.join(root, '.private-course/region-first-browser'),
  timeout = 60000,
  sourceHead = false,
  requireCourse = false,
  desktopViewport = {width: 1440, height: 1000},
} = {}) {
  assert.ok(page && base, 'checkRegionFirst requires the caller’s page and base URL');
  const home = new URL(base);
  home.hash = '';
  assert.ok(['http:', 'https:'].includes(home.protocol), 'base must be an HTTP(S) app URL');
  output = path.resolve(output);
  await mkdir(output, {recursive: true});
  const report = {
    kind: 'Representative region-first UI and explicit WebGL ownership cleanup; not total memory',
    status: 'running',
    checks: [],
    screenshots: [],
    requests: [],
    errors: [],
  };
  let phase = 'cold-chooser',
    releaseCourse,
    courseRoute;
  const scriptReads = new Set(),
    sceneModules = [];
  const onRequest = (request) => {
    report.requests.push({phase, url: request.url(), type: request.resourceType()});
  };
  const onPageError = (error) => {
    report.errors.push({phase, kind: 'pageerror', message: error.message});
  };
  const onConsole = (message) => {
    if (message.type() !== 'error') return;
    report.errors.push({phase, kind: 'console', message: message.text()});
  };
  const onRequestFailed = (request) => {
    const message = request.failure()?.errorText ?? 'Request failed';
    // Document navigation and renderer disposal deliberately abort stale fetches.
    if (message !== 'net::ERR_ABORTED')
      report.errors.push({phase, kind: 'requestfailed', url: request.url(), message});
  };
  const onResponse = (response) => {
    const url = response.url();
    if (response.status() >= 400) {
      report.errors.push({phase, kind: 'http', url, status: response.status()});
    }
    if (response.request().resourceType() !== 'script') return;
    const requestedPhase = phase;
    if (sceneModulePath(url)) sceneModules.push({phase: requestedPhase, url});
    // Production filenames can be hashed. Identify the lazy renderer by its
    // existing canvas label as well as dev/module paths, without chunk counts.
    const read = response
      .text()
      .then((body) => {
        if (body.includes('Interactive human anatomy. Drag to orbit'))
          sceneModules.push({phase: requestedPhase, url});
      })
      .catch((error) => {
        report.errors.push({
          phase: requestedPhase,
          kind: 'script-read',
          url,
          message: String(error),
        });
      });
    scriptReads.add(read);
    read.finally(() => scriptReads.delete(read));
  };
  page.on('request', onRequest);
  page.on('pageerror', onPageError);
  page.on('console', onConsole);
  page.on('requestfailed', onRequestFailed);
  page.on('response', onResponse);
  const record = (name, evidence = {}) => {
    report.checks.push({name, ...evidence});
  };
  const screenshot = async (name) => {
    const filename = path.join(output, `${name}.png`);
    await page.screenshot({path: filename, fullPage: true});
    report.screenshots.push(filename);
  };
  const state = async (selector, attribute, value) => {
    await page.waitForFunction(
      ({selector, attribute, value}) =>
        document.querySelector(selector)?.getAttribute(attribute) === String(value),
      {selector, attribute, value},
      {timeout},
    );
  };
  const ownership = () => page.evaluate(() => window.__regionFirstOwnership());
  const scene = () => page.locator('.scene');
  const ready = async () => {
    await state('.scene', 'data-load-state', 'ready');
    await page.locator('.scene canvas').waitFor({state: 'visible', timeout});
    await page.locator('.loading').waitFor({state: 'hidden', timeout});
    await page.waitForFunction(
      () => Number(document.querySelector('.scene')?.dataset.visibleParts) > 0,
      null,
      {timeout},
    );
  };
  const live = async (label) => {
    const contexts = await ownership(),
      active = contexts.filter((context) => context.connected);
    assert.equal(active.length, 1, `${label}: exactly one connected WebGL owner`);
    assert.equal(active[0].contextLost, false, `${label}: displayed context remains usable`);
    assert.ok(
      active[0].bufferBytes > 0 && active[0].draws > 0,
      `${label}: real geometry buffers and draws observed`,
    );
    return {owner: await scene().getAttribute('data-scene-owner'), context: active[0].id};
  };
  const retired = async (previous, label) => {
    await page.waitForFunction(
      (id) =>
        window
          .__regionFirstOwnership()
          .some(
            (context) =>
              context.id === id &&
              !context.connected &&
              context.contextLost &&
              context.buffers === 0 &&
              context.bufferBytes === 0,
          ),
      previous.context,
      {timeout},
    );
    const context = (await ownership()).find((context) => context.id === previous.context);
    assert.equal(
      context.deleted,
      context.created,
      `${label}: all created buffer handles explicitly deleted`,
    );
    record(label, {context});
  };
  const noScene = async (label) => {
    assert.equal(await page.locator('canvas').count(), 0, `${label}: no canvas`);
    assert.deepEqual(await ownership(), [], `${label}: no WebGL context initialized`);
    assert.deepEqual(
      report.requests.filter((request) => request.phase === phase && geometryPath(request.url)),
      [],
      `${label}: no geometry requested`,
    );
    await Promise.all(scriptReads);
    assert.deepEqual(
      sceneModules.filter((module) => module.phase === phase),
      [],
      `${label}: lazy scene module remains unfetched`,
    );
  };
  try {
    await page.addInitScript(installOwnershipProbe);
    await page.setViewportSize(desktopViewport);
    // Clear the document before navigation; page routing also disables HTTP cache.
    const uncached = (route) => route.continue();
    await page.route('**/models/**', uncached);
    try {
      await page.goto('about:blank');
      await page.goto(home.href, {waitUntil: 'domcontentloaded', timeout});
      const courseEnabled =
        (await page.locator('meta[name="lamina-private-course"][content="enabled"]').count()) > 0;
      await page.getByRole('heading', {name: 'Choose a region', exact: true}).waitFor({timeout});
      await page.getByRole('link', {name: 'Hand', exact: true}).waitFor({timeout});
      assert.equal(await page.title(), 'Lamina');
      const brand = page.locator('.chooser-header .atlas-brand');
      assert.equal((await brand.textContent()).trim(), 'Lamina');
      assert.equal(await brand.locator('svg path').count(), 3);
      const markBackground = () =>
        brand.locator('.brand-mark').evaluate((mark) => getComputedStyle(mark).backgroundColor);
      assert.equal(await markBackground(), 'rgb(35, 51, 55)');
      await noScene('Cold blank chooser');
      await state('meta[name=theme-color]', 'content', '#182326');
      await page.getByRole('button', {name: 'Switch to light mode'}).waitFor();
      await screenshot('chooser-dark-desktop');
      await page.setViewportSize({width: 390, height: 844});
      await page.getByRole('link', {name: 'Hand', exact: true}).waitFor();
      await screenshot('chooser-dark-mobile');
      await page.getByRole('button', {name: 'Switch to light mode'}).click();
      await state('meta[name=theme-color]', 'content', '#f7f5ef');
      await page.reload({waitUntil: 'domcontentloaded'});
      await page.getByRole('button', {name: 'Switch to dark mode'}).waitFor();
      assert.equal(await markBackground(), 'rgb(234, 230, 220)');
      await screenshot('chooser-light-mobile');
      const homeLayout = () =>
        page
          .locator('.region-home')
          .evaluate((home) => [home.scrollHeight, home.querySelector('footer').offsetTop]);
      const closedLayout = await homeLayout();
      const jointMenu = page.locator('.chooser-regions details').first();
      await jointMenu.locator('summary').click();
      await jointMenu.getByRole('link', {name: 'Elbow', exact: true}).waitFor();
      assert.deepEqual(
        await homeLayout(),
        closedLayout,
        'Opening a joint menu keeps the home layout',
      );
      const lowerMenu = page.locator('.chooser-regions details').last();
      await lowerMenu.locator('summary').click();
      await lowerMenu.getByRole('link', {name: 'Hip', exact: true}).waitFor();
      await jointMenu.getByRole('link', {name: 'Elbow', exact: true}).waitFor({state: 'hidden'});
      assert.deepEqual(
        await homeLayout(),
        closedLayout,
        'Switching joint menus keeps the home layout',
      );
      await jointMenu.locator('summary').click();
      await jointMenu.evaluate((menu) => menu.scrollIntoView({block: 'center'}));
      const jointRows = await page
        .locator('.chooser-regions details > summary')
        .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
      assert.equal(jointRows[0], jointRows[1], 'Opening one menu keeps both triggers aligned');
      await screenshot('chooser-joints-mobile');
      await jointMenu.locator('summary').click();
      await page.getByRole('button', {name: 'Sources & credits'}).click();
      await page.getByText('Lamina uses the BodyParts3D adult male reference model.').waitFor();
      await page.getByRole('link', {name: 'CC BY 4.0 license'}).waitFor();
      assert.equal(
        await page.getByRole('link', {name: 'CC BY 4.0 license'}).getAttribute('href'),
        'https://creativecommons.org/licenses/by/4.0/',
      );
      await screenshot('credits-mobile');
      await page.keyboard.press('Escape');
      await page.setViewportSize(desktopViewport);
      await screenshot('chooser-desktop');
      await noScene('Chooser across themes and credits');
      record('Cold blank chooser has no canvas, lazy scene module or geometry');

      const catalogue = await page.request.get(new URL('/models/atlas.json', home).href);
      assert.ok(catalogue.ok(), 'Served anatomy catalogue is available');
      const atlas = await catalogue.json();
      assert.equal(atlas.parts.length, 2234, 'Source catalogue retains all 2,234 meshes');
      const route = () => parseAtlasLink(new URL(page.url()).hash);
      const expected = () => resolveAtlasLink(route(), atlas, null);
      const checkAssembly = async () => {
        const resolved = expected();
        await state('main', 'data-scope-count', resolved.scopeElements.length);
        await state('.scene', 'data-geometry-parts', resolved.scopeElements.length);
        await state('.scene', 'data-visible-parts', resolved.scopeElements.length);
        await state('main', 'data-selected-count', 0);
        return resolved;
      };
      phase = 'hand';
      // Let one chunk finish so the percentage stays between 0 and 100 during the check.
      const handChunks = [];
      const holdAfterFirst = (route) => {
        handChunks.push(route);
        if (handChunks.length === 1) return route.continue();
      };
      await page.route(geometryPath, holdAfterFirst);
      try {
        await page.getByRole('link', {name: 'Hand', exact: true}).click();
        const status = page.getByRole('status');
        const percent = await status.getByText(/^[1-9]\d?% ·/).innerText({timeout});
        const meter = status.getByRole('progressbar', {name: 'Preparing anatomy', exact: true});
        assert.deepEqual(
          await meter.evaluate((el) => [el.tagName, el.value, el.max], undefined, {timeout}),
          ['PROGRESS', Number.parseInt(percent, 10), 100],
        );
      } finally {
        await page.unroute(geometryPath, holdAfterFirst);
        await Promise.all(handChunks.slice(1).map((chunk) => chunk.continue()));
      }
      await state('main', 'data-region', 'hand');
      await ready();
      await checkAssembly();
      await page.waitForFunction(() => document.title === 'Hand · Lamina');
      const handBoth = await live('Hand');
      record('Hand opens from chooser UI as an unselected assembly', handBoth);

      phase = 'hand-side';
      const workspace = page.locator('.workspace-nav');
      const structures = workspace.getByRole('button', {name: 'Structures', exact: true});
      assert.equal(await structures.getAttribute('aria-pressed'), 'true');
      assert.equal(
        await workspace.getByRole('button').nth(1).getAttribute('aria-label'),
        'Structures',
      );
      const sides = page.getByRole('group', {name: 'Body side'});
      const left = sides.getByRole('button', {name: 'Left side'});
      const right = sides.getByRole('button', {name: 'Right side'});
      assert.equal(await left.getAttribute('aria-pressed'), 'true');
      assert.equal(await right.getAttribute('aria-pressed'), 'true');
      await left.click();
      assert.equal(await left.getAttribute('aria-pressed'), 'false');
      assert.equal(await right.getAttribute('aria-pressed'), 'true');
      await page.waitForFunction(
        () => new URLSearchParams(location.hash.slice(1)).get('side') === 'right',
        null,
        {timeout},
      );
      await ready();
      await checkAssembly();
      const handRight = await live('Right hand');
      assert.notEqual(
        handRight.context,
        handBoth.context,
        'Changing geometry scope replaces the renderer',
      );
      await retired(handBoth, 'Side switch deletes buffers and observes context loss');
      record(
        'Body side control resolves the right-hand scope from the served catalogue',
        handRight,
      );

      phase = 'scaphoid';
      await page.getByRole('button', {name: 'Structures', exact: true}).click();
      const scaphoidPart = atlas.parts.find(
        (part) => /scaphoid/i.test(part.name) && expected().scopeElements.includes(part.id),
      );
      assert.ok(scaphoidPart, 'Right-hand assembly contains a source-named scaphoid');
      await page.locator(`.region-detail button[data-mesh="${scaphoidPart.id}"]`).click();
      await state('main', 'data-selected-count', 1);
      await state('main', 'data-isolate', false);
      await state('.scene', 'data-highlighted-parts', 1);
      const visible = Number(await scene().getAttribute('data-visible-parts'));
      assert.ok(visible > 1, 'Scaphoid highlight preserves visible surrounding parts');
      assert.deepEqual(
        await live('Scaphoid highlighted'),
        handRight,
        'Contextual highlight preserves renderer and GL owner',
      );
      await screenshot('hand-scaphoid-context');
      const scaphoidCard = page.locator('.structure-study-card');
      await scaphoidCard.getByRole('button', {name: 'Save to study set', exact: true}).click();
      await page.getByRole('button', {name: 'Study set', exact: true}).click();
      await screenshot('saved-study-set');
      await page.locator('.study-set-open').filter({hasText: scaphoidPart.name}).click();
      await state('main', 'data-active-structure', scaphoidPart.conceptId);
      await scaphoidCard
        .getByRole('button', {name: 'Remove from study set', exact: true})
        .waitFor();
      await scaphoidCard.getByRole('button', {name: 'Copy a link to this selection'}).click();
      const address = scaphoidCard.getByRole('textbox', {name: 'Copy this address'});
      if (await address.isVisible()) assert.equal(await address.inputValue(), page.url());
      else await scaphoidCard.getByText('Link copied.', {exact: true}).waitFor();
      await scaphoidCard.getByRole('button', {name: 'Remove from study set', exact: true}).click();
      await scaphoidCard.getByRole('button', {name: 'Save to study set', exact: true}).waitFor();
      record('Saved mesh reopens from Study set and the card copies its current scene link');
      record('Scaphoid highlights within its assembly with a stable owner', {
        mesh: scaphoidPart.id,
        visibleParts: visible,
        ...handRight,
      });

      await page
        .locator('.structure-study-card')
        .getByRole('button', {name: 'Isolate', exact: true})
        .click();
      await state('main', 'data-isolate', true);
      await state('.scene', 'data-visible-parts', 1);
      assert.deepEqual(
        await live('Scaphoid isolated'),
        handRight,
        'Isolation keeps the same geometry owner',
      );
      await page
        .locator('.structure-study-card')
        .getByRole('button', {name: 'Show context', exact: true})
        .click();
      await state('main', 'data-isolate', false);
      await state('.scene', 'data-visible-parts', visible);
      assert.deepEqual(await live('Assembly restored'), handRight);
      record('Explicit isolate and restore keep the regional renderer');

      phase = 'rotation';
      await page.getByRole('button', {name: 'Rotate body', exact: true}).click();
      await state('.scene', 'data-auto-rotate', true);
      const draws = (await ownership()).find((context) => context.id === handRight.context).draws;
      await page.waitForFunction(
        ({id, draws}) =>
          window
            .__regionFirstOwnership()
            .some((context) => context.id === id && context.draws > draws),
        {id: handRight.context, draws},
        {timeout},
      );
      await page.getByRole('button', {name: 'Pause rotation', exact: true}).click();
      await state('.scene', 'data-auto-rotate', false);
      assert.deepEqual(await live('Rotation paused'), handRight);
      record('Rotation starts, produces a subsequent GL draw, and pauses');

      phase = 'foot';
      // Search/inspection closes via Escape; region navigation remains real UI.
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Regions', exact: true}).click();
      assert.equal(
        await page.locator('.region-panel').getByRole('button').first().textContent(),
        'Hand',
      );
      await page.locator('.region-panel').getByText('Lower limb', {exact: true}).click();
      await screenshot('regions-desktop');
      await page.locator('.region-panel').getByRole('button', {name: 'Foot', exact: true}).click();
      await state('main', 'data-region', 'foot');
      await ready();
      await checkAssembly();
      const foot = await live('Foot');
      assert.notEqual(foot.context, handRight.context);
      await retired(handRight, 'Hand to Foot deletes actual GL buffers and observes context loss');
      await screenshot('foot-desktop');
      record('Foot opens through region navigation', foot);

      phase = 'narrow';
      await page.setViewportSize({width: 390, height: 844});
      await page.getByRole('button', {name: 'Structures', exact: true}).click();
      await page.locator('.region-detail').waitFor({state: 'visible', timeout});
      // Wait for the renderer's resize, then record geometry/layout without pixel thresholds.
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector('.scene canvas');
          return (
            canvas &&
            Math.round(canvas.getBoundingClientRect().width) ===
              document.querySelector('.scene').clientWidth
          );
        },
        null,
        {timeout},
      );
      const documentSize = await page.evaluate(() => ({
        viewport: {width: innerWidth, height: innerHeight},
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));
      assert.deepEqual(documentSize.viewport, {width: 390, height: 844});
      assert.ok(
        documentSize.scrollWidth <= documentSize.clientWidth &&
          documentSize.bodyScrollWidth <= documentSize.clientWidth,
        '390 × 844 document has no horizontal overflow with structures open',
      );
      await screenshot('foot-390x844');
      record(
        'Narrow 390 × 844 document and open inspector have no horizontal overflow',
        documentSize,
      );

      phase = 'return-home';
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      assert.equal(await page.locator('canvas').count(), 0);
      await retired(foot, 'Return home disposes Foot');

      phase = 'joint-link';
      const jointSummary = jointMenu.locator('summary');
      await jointSummary.click();
      await jointSummary.focus();
      const wrist = jointMenu.getByRole('link', {name: 'Wrist', exact: true});
      await wrist.evaluate((link) => {
        const summary = link.closest('details').querySelector('summary');
        // Reproduce browsers that blur the summary without focusing the link on mouse down.
        link.addEventListener(
          'mousedown',
          (event) => {
            event.preventDefault();
            summary.blur();
          },
          {once: true},
        );
      });
      await wrist.click();
      await state('main', 'data-region', 'wrist');
      assert.equal(route().regionId, 'wrist');
      await ready();
      const wristOwner = await live('Wrist');
      record('Wrist opens from the joint menu after a pointer press blurs the summary', wristOwner);
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      await retired(wristOwner, 'Returning home releases Wrist');
      await page.setViewportSize(desktopViewport);

      phase = 'thorax-plate';
      await page.getByRole('link', {name: /Left second rib.*Study the thorax/}).click();
      await ready();
      await state('main', 'data-active-structure', 'FMA8012');
      assert.equal(route().meshId, 'FJ3229');
      await page
        .locator('.structure-study-card')
        .getByText(/sternal angle/)
        .waitFor();
      await screenshot('thorax-second-rib');
      const thorax = await live('Thorax plate');
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      await retired(thorax, 'Returning home releases the illustrated thorax');

      phase = 'body-surface';
      await page.getByRole('link', {name: 'Body surface', exact: true}).click();
      await ready();
      const surfaceOwner = await live('Body surface');
      assert.equal(
        await page.getByRole('combobox', {name: 'Region layers'}).count(),
        0,
        'Body surface offers only its available anatomy',
      );
      await page.getByRole('button', {name: 'Skin', exact: true}).click();
      await state('.scene', 'data-highlighted-parts', 1);
      await page.getByRole('heading', {name: 'Skin', exact: true}).waitFor();
      await screenshot('body-surface-selected');
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      await retired(surfaceOwner, 'Returning home releases the surface view');

      phase = 'explorer';
      await page.getByRole('link', {name: 'Full Body Explorer', exact: true}).click();
      await state('main', 'data-mode', 'explorer');
      await ready();
      await state('.scene', 'data-geometry-parts', 2234);
      await state('.scene', 'data-picker-owners', 2234);
      const explorer = await live('Full Body Explorer');
      await screenshot('full-body-explorer');
      record(
        'Explicit Full Body Explorer retains all 2,234 geometry parts and picker owners',
        explorer,
      );
      await page.getByRole('button', {name: 'Search', exact: true}).click();
      const explorerSearch = page.getByRole('combobox', {
        name: 'Search named anatomical structures',
      });
      await explorerSearch.fill('FMA13303');
      await page.getByRole('option').filter({hasText: 'FMA13303'}).click();
      await state('main', 'data-active-structure', 'FMA13303');
      await page
        .locator('.structure-study-card')
        .getByRole('heading', {name: 'humerus', exact: true})
        .waitFor();
      assert.equal(route().mode, 'explorer');
      assert.deepEqual(await live('Explorer selection'), explorer);
      await page.getByRole('button', {name: 'Display settings'}).click();
      const azure = page.getByRole('button', {name: 'Azure', exact: true});
      assert.equal(await azure.getAttribute('aria-pressed'), 'true');
      assert.equal(
        await azure.locator('i').evaluate((swatch) => getComputedStyle(swatch).backgroundColor),
        'rgb(28, 138, 209)',
      );
      await page.getByRole('button', {name: 'Carmine', exact: true}).click();
      assert.equal(await azure.getAttribute('aria-pressed'), 'false');
      await screenshot('display-settings-desktop');
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Study card', exact: true}).click();
      await page.getByRole('button', {name: 'Switch to dark mode'}).click();
      await screenshot('full-body-explorer-dark');
      await page.setViewportSize({width: 390, height: 844});
      await screenshot('full-body-explorer-dark-mobile');
      await page.getByRole('button', {name: 'Switch to light mode'}).click();
      await screenshot('full-body-explorer-light-mobile');
      await page.setViewportSize(desktopViewport);
      await page.getByRole('button', {name: 'Isolate', exact: true}).click();
      await state('.scene', 'data-visible-parts', 2);
      await screenshot('humerus-isolated');
      await page.getByRole('button', {name: 'Show context', exact: true}).click();
      record(
        'Full Explorer search opens the humerus card and display settings preserve geometry ownership',
      );
      phase = 'explorer-home';
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      assert.equal(await page.locator('canvas').count(), 0);
      await retired(explorer, 'Return home disposes Full Body Explorer');

      phase = 'elbow';
      const elbowLink = {
        mode: 'region',
        regionId: 'elbow',
        side: 'right',
        layer: 'muscles',
        view: 'right-side',
        structureId: 'FMA37667',
        meshId: 'FJ1486',
      };
      await page.goto(home.href + serializeAtlasLink(elbowLink), {waitUntil: 'domcontentloaded'});
      await ready();
      const elbow = await live('Right elbow');
      const elbowScope = expected().scopeElements.length;
      await page.getByRole('button', {name: 'Structures', exact: true}).click();
      const inspector = page.locator('.region-detail');
      const row = inspector.locator('[data-mesh="FJ1486"]');
      const muscleLabel = page.locator('.anatomy-label[data-mesh="FJ1486"]');
      const card = page.locator('.structure-study-card');
      const clear = card.getByRole('button', {name: 'Clear selection'});
      const muscleAnchor = () =>
        muscleLabel.evaluate((button) => {
          const box = button.getBoundingClientRect();
          return {
            x: button.dataset.side === 'right' ? box.left - 14 : box.right + 14,
            y: box.top + box.height / 2,
          };
        });
      const tooltip = page.locator('.part-hover');
      const assertTarget = async () => {
        await state('main', 'data-active-structure', 'FMA37667');
        assert.equal(route().meshId, 'FJ1486');
        assert.equal(route().view, 'right-side');
        await state('.scene', 'data-highlighted-parts', 1);
        await state('.scene', 'data-visible-parts', elbowScope);
        await page.getByRole('button', {name: 'Structures', exact: true}).click();
        assert.equal(await row.getAttribute('aria-pressed'), 'true');
        await page.getByRole('button', {name: 'Study card', exact: true}).click();
        assert.deepEqual(await live('Brachialis in context'), elbow);
      };
      for (const [width, height] of [
        [1440, 1000],
        [390, 844],
      ]) {
        await page.setViewportSize({width, height});
        await assertTarget();
        assert.equal(
          await card.getByRole('link', {name: 'TeachMeAnatomy'}).getAttribute('href'),
          'https://teachmeanatomy.info/upper-limb/muscles/upper-arm/',
        );
        await muscleLabel.waitFor({state: 'visible', timeout});
        await card.evaluate(async (panel) => {
          await Promise.all(panel.getAnimations().map((animation) => animation.finished));
        });
        await page.waitForFunction(
          () => {
            const elements = [...document.querySelectorAll('.anatomy-label')];
            const bounds = document.querySelector('.study-workspace').getBoundingClientRect();
            if (
              bounds.left < 0 ||
              bounds.right > innerWidth ||
              bounds.top < 0 ||
              bounds.bottom > innerHeight
            )
              return false;
            const seen = [bounds];
            for (const label of elements) {
              if (getComputedStyle(label).visibility === 'hidden') {
                if (label.tabIndex >= 0) return false;
                continue;
              }
              const box = label.getBoundingClientRect();
              if (
                label.tabIndex !== 0 ||
                box.left < 0 ||
                box.top < 0 ||
                box.right > innerWidth ||
                box.bottom > innerHeight ||
                seen.some(
                  (rect) =>
                    rect.left < box.right &&
                    rect.right > box.left &&
                    rect.top < box.bottom &&
                    rect.bottom > box.top,
                ) ||
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== label
              )
                return false;
              seen.push(box);
            }
            return seen.length > 1;
          },
          null,
          {timeout},
        );
        const surface = await muscleAnchor();
        await page.mouse.move(surface.x, surface.y);
        await tooltip.waitFor({state: 'visible', timeout});
        assert.equal(await tooltip.textContent(), 'Right brachialis');
        await page.mouse.move(1, 1);
        await tooltip.waitFor({state: 'hidden', timeout});
        await screenshot(`elbow-inspector-${width}x${height}`);
        await page.getByRole('button', {name: 'Switch to dark mode'}).click();
        await screenshot(`elbow-dark-${width}x${height}`);
        await page.getByRole('button', {name: 'Switch to light mode'}).click();
      }
      await clear.click();
      await muscleLabel.click();
      await assertTarget();
      await clear.click();
      await row.focus();
      await page.keyboard.press('Space');
      await assertTarget();
      await clear.click();
      await muscleLabel.focus();
      await page.keyboard.press('Enter');
      assert.equal(await muscleLabel.evaluate((button) => button === document.activeElement), true);
      await assertTarget();

      await clear.click();
      await state('.anatomy-label[data-mesh="FJ1486"]', 'aria-pressed', false);
      const anchor = await muscleAnchor();
      await page.mouse.move(anchor.x, anchor.y);
      await tooltip.waitFor({state: 'visible', timeout});
      assert.equal(await tooltip.textContent(), 'Right brachialis');
      await state('main', 'data-selected-count', 0);
      await page.mouse.click(anchor.x, anchor.y);
      await assertTarget();
      await card.getByRole('button', {name: 'Isolate', exact: true}).click();
      await state('.scene', 'data-visible-parts', 1);
      assert.equal(await page.locator('.anatomy-label:visible').count(), 1);
      await card.getByRole('button', {name: 'Show context', exact: true}).click();
      await state('.scene', 'data-visible-parts', elbowScope);
      await page.mouse.move(anchor.x, anchor.y);
      await page.mouse.move(1, 1);
      await tooltip.waitFor({state: 'hidden', timeout});
      record(
        'Elbow mesh, list and keyboard-accessible labels select the same catalogue target in context',
        {mesh: 'FJ1486', structure: 'FMA37667', visibleParts: elbowScope},
      );
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Lamina home', exact: true}).click();
      await state('main', 'data-mode', 'chooser');
      await retired(elbow, 'Return home releases elbow labels and geometry');
      assert.equal(await page.locator('.anatomy-label').count(), 0);
      await page.setViewportSize(desktopViewport);

      if (!courseEnabled) {
        assert.ok(!requireCourse, 'A real private course runtime is required');
        phase = 'course-unavailable';
        await page.goto('about:blank');
        await page.goto(`${home.href}#course=${SPACE_O_COURSE_ID}`, {
          waitUntil: 'domcontentloaded',
          timeout,
        });
        await page.getByText('This course is not available in this deployment').waitFor({timeout});
        await noScene('Course link on a public build');
        assert.deepEqual(
          report.requests.filter((request) => new URL(request.url).pathname === '/api/course'),
          [],
          'Public pages make no course request, including from a course link',
        );
        record('Public chooser and course link make no course request');
      } else {
        const courseResponse = await page.request.get(new URL('/api/course', home).href);
        assert.ok(courseResponse.ok(), 'The configured runtime serves its course');
        const runtime = await courseResponse.json(),
          course = runtime.course;
        const selection = course?.selections.find(
          (selection) => selection.region && selection.noteBindingIds?.length,
        );
        assert.ok(selection, 'Available course has an assembly with source bindings');
        const link = {mode: 'course', courseId: course.courseId, selectionId: selection.id};
        const resolved = resolveAtlasLink(link, atlas, course),
          scope = new Set(resolved.scopeElements);
        assert.ok(scope.size > 1, 'Direct course selection resolves an assembly');
        phase = 'course-pending';
        const gate = new Promise((resolve) => {
          releaseCourse = resolve;
        });
        courseRoute = async (route) => {
          await gate;
          await route.continue();
        };
        await page.route('**/api/course', courseRoute);
        await page.goto('about:blank');
        const requested = page.waitForRequest(
          (request) => new URL(request.url()).pathname === '/api/course',
          {timeout},
        );
        await page.goto(`${home.href}${serializeAtlasLink(link)}`, {
          waitUntil: 'domcontentloaded',
          timeout,
        });
        await requested;
        await state('main', 'data-mode', 'chooser');
        await noScene('Unresolved direct course route');
        record(
          'Fresh direct course route waits for course resolution before importing the renderer',
        );
        phase = 'course-direct';
        releaseCourse();
        await state('main', 'data-mode', 'course');
        await ready();
        await state('main', 'data-scope-count', scope.size);
        await state('main', 'data-selected-count', 0);
        await state('.scene', 'data-geometry-parts', scope.size);
        await state('.scene', 'data-visible-parts', scope.size);
        const courseOwner = await live('Direct course assembly');
        const active = (await ownership()).find((context) => context.id === courseOwner.context);
        assert.deepEqual(
          active.initialRoute,
          {mode: 'course', scope: scope.size, selected: 0},
          'Assembly resolved before WebGL creation',
        );
        const chunkIndices = [
          ...new Set(atlas.parts.filter((part) => scope.has(part.id)).map((part) => part.chunk)),
        ];
        const compressed = await page.evaluate(() => typeof DecompressionStream !== 'undefined');
        const expectedPaths = chunkIndices
          .map((index) => {
            const chunk = atlas.chunks[index];
            return new URL(compressed && chunk.gzip ? chunk.gzip : chunk.url, home).pathname;
          })
          .sort();
        const fetchedPaths = report.requests
          .filter((request) => request.phase === phase && geometryPath(request.url))
          .map((request) => new URL(request.url).pathname)
          .sort();
        assert.deepEqual(
          fetchedPaths,
          expectedPaths,
          'Fresh course fetches exactly the scope-referenced chunk URLs',
        );
        await page.unroute('**/api/course', courseRoute);
        courseRoute = undefined;
        record(
          'Direct course assembly initializes before WebGL and fetches only referenced chunks',
          {scopeParts: scope.size, chunks: expectedPaths, ...courseOwner},
        );

        await page.getByRole('button', {name: 'Strukture', exact: true}).click();
        await page.locator('.source-disclosure summary').click();
        const expectedHrefs = selection.noteBindingIds.flatMap((id) => {
          const binding = course.noteBindings[id];
          const hrefs = [];
          if (binding.note.canonicalUrl) {
            hrefs.push(binding.note.canonicalUrl);
          } else {
            const {native, browser} = noteSourceLinks(binding.note, runtime.links);
            if (native) hrefs.push(native);
            if (browser) hrefs.push(browser);
          }
          hrefs.push(courseSourceUrl(id, {kind: 'pdf', page: binding.courseSource.page}));
          binding.figures.forEach((figure, index) =>
            hrefs.push(courseSourceUrl(id, {kind: 'figure', index})),
          );
          if (binding.capture) hrefs.push(courseSourceUrl(id, {kind: 'capture'}));
          return hrefs;
        });
        const hrefs = await page
          .locator('.course-sources a')
          .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
        assert.deepEqual(
          hrefs,
          expectedHrefs,
          'Every source href preserves the exact binding, path and anchor from runtime/helpers',
        );
        if (sourceHead)
          for (const href of new Set(
            hrefs
              .filter((href) => href.startsWith(COURSE_SOURCE_PREFIX))
              .map((href) => href.split('#')[0]),
          )) {
            const response = await page.request.head(new URL(href, home).href);
            assert.ok(response.ok(), `Bound HTTP source HEAD succeeds: ${href}`);
          }
        await screenshot('course-direct-sources');
        record('Exact source hrefs checked without launching Obsidian', {
          links: hrefs.length,
          httpSourceHead: sourceHead,
        });
        phase = 'course-home';
        await page.keyboard.press('Escape');
        await page.getByRole('button', {name: 'Lamina, začetna stran', exact: true}).click();
        await state('main', 'data-mode', 'chooser');
        await retired(courseOwner, 'Return home disposes direct course assembly');
      }
      await Promise.all(scriptReads);
      assert.deepEqual(
        report.errors,
        [],
        'No uncaught page, HTTP, script-read or failed-request errors',
      );
      report.status = 'passed';
      return report;
    } finally {
      releaseCourse?.();
      if (courseRoute) await page.unroute('**/api/course', courseRoute);
      await page.unroute('**/models/**', uncached);
    }
  } catch (error) {
    report.status = 'failed';
    report.error = String(error);
    try {
      await screenshot('failure');
    } catch {
      /* Preserve the original failure if page is unavailable. */
    }
    throw error;
  } finally {
    await Promise.all(scriptReads);
    page.off('request', onRequest);
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
    page.off('requestfailed', onRequestFailed);
    page.off('response', onResponse);
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  }
}

async function main() {
  const {launchAtlasBrowser, startAtlasServer} = await import('./headless-atlas.mjs');
  const publicOnly = process.argv.includes('--public');
  const output = publicOnly
    ? await mkdtemp(path.join(tmpdir(), 'lamina-e2e-'))
    : path.resolve(
        process.env.ATLAS_TEST_OUTPUT || path.join(root, '.private-course/region-first-browser'),
      );
  console.log(`Region-first browser report directory: ${output}`);
  let server,
    browser,
    base = publicOnly ? undefined : process.env.ATLAS_TEST_URL;
  try {
    if (!base) {
      const {runtimeConfig} = await import('../server/private-runtime.mjs');
      ({server, base} = await startAtlasServer(publicOnly ? {} : runtimeConfig()));
    }
    browser = await launchAtlasBrowser();
    const context = await browser.newContext({reducedMotion: 'reduce', serviceWorkers: 'block'});
    const page = await context.newPage();
    const report = await checkRegionFirst({
      page,
      base,
      output,
      sourceHead: !publicOnly && process.env.ATLAS_TEST_SOURCE_HEAD === '1',
      requireCourse: !publicOnly && process.env.ATLAS_TEST_REQUIRE_COURSE === '1',
    });
    console.log(
      `Region-first browser checks passed (${report.checks.length} checks). Local report: ${path.join(output, 'report.json')}`,
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      await server?.[Symbol.asyncDispose]();
    }
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
  await main();
