import * as THREE from 'three';
import type { Atmosphere } from './Sky';

// tools/bake/startup.mjs captures all six faces and the GGX-filtered 256..8 levels offline.
// Three r187 reads per-face mip chains (including level zero) from CompressedCubeTexture.
// RGBAFormat selects its uncompressed upload path, preserving the original linear half floats.
export function decodeEnvironment(buffer: ArrayBuffer): THREE.CompressedCubeTexture {
  const side = 256;
  const levels = [256, 128, 64, 32, 16, 8];
  const samples = levels.reduce((sum, n) => sum + n * n * 4, 0);
  if (buffer.byteLength !== samples * 6 * 2) throw new Error('Invalid sky reflection map');
  const pixels = new Uint16Array(buffer);
  for (let i = 4; i < pixels.length; i++) pixels[i] += pixels[i - 4]!;
  let offset = 0;
  const faces = Array.from({ length: 6 }, () => ({
    width: side, height: side,
    mipmaps: levels.map(width => {
      const data = pixels.subarray(offset, offset + width * width * 4);
      offset += data.length;
      return { width, height: width, data };
    }),
  }));
  const texture = new THREE.CompressedCubeTexture(faces, undefined, THREE.HalfFloatType);
  // @types/three narrows the format to compressed enums even for the RGBA upload branch.
  (texture as THREE.Texture).format = THREE.RGBAFormat;
  texture.isPMREMTexture = true;
  texture.needsUpdate = true;
  return texture;
}

export async function loadEnvironment(preset: Atmosphere): Promise<THREE.Texture | null> {
  try {
    const url = new URL(`./skyMaps/${preset}.bin`, import.meta.url);
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok || !response.body) throw new Error('Sky map HTTP ' + response.status);
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    return decodeEnvironment(await new Response(stream).arrayBuffer());
  } catch (error) {
    // Reflections are optional. Never fall back to baking the cube on a player's GPU.
    console.warn('Continuing without sky reflections', error);
    return null;
  }
}
