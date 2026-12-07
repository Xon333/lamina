import {
  CubeUVReflectionMapping,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  PMREMGenerator,
  RGBAFormat,
  type Scene,
  type WebGLRenderer,
} from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {studioLightPixels} from './studio-lighting-data';

// Three r159 samples only the two baked mips at roughness >= 0.8.
export const STUDIO_ROUGHNESS = 0.88;
// Keep the CubeUV face layout and equivalent minimum atlas height for Three's shader.
const width = 336,
  height = 64,
  stripWidth = 96,
  stripX = 240;
let pixels: Uint16Array<ArrayBuffer> | undefined;

/** Reuse the same radiance values in every renderer. Each owns its GPU texture. */
function createStudioEnvironment(): DataTexture {
  if (!pixels) {
    const bytes = Uint8Array.from(atob(studioLightPixels), (char) => char.charCodeAt(0));
    const source = new DataView(bytes.buffer);
    pixels = new Uint16Array(width * height * 4);
    for (let i = 0; i < bytes.length / 2; i++) {
      const value = source.getUint16(i * 2, true);
      const offset = (Math.floor(i / stripWidth) * width + stripX + (i % stripWidth)) * 4;
      pixels.fill(value, offset, offset + 3);
      pixels[offset + 3] = 0x3c00;
    }
  }
  const texture = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType);
  texture.mapping = CubeUVReflectionMapping;
  texture.colorSpace = LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function setStudioEnvironment(renderer: WebGLRenderer, scene: Scene): () => void {
  if (renderer.capabilities.isWebGL2) {
    const texture = createStudioEnvironment();
    scene.environment = texture;
    return () => texture.dispose();
  }
  // WebGL1 has optional half-float sampling support. Keep the existing lighting path there.
  const generator = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = generator.fromScene(room, 0.04);
  room.dispose();
  generator.dispose();
  scene.environment = target.texture;
  return () => target.dispose();
}
