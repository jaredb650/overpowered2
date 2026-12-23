import * as THREE from 'three';
import { fetchAsset } from '../../core/fetchAsset';
import { SHEET } from '../decalSheet';
import type { BakedSet } from './TextureBaker';

// Keep the retry independent of all five decal programs. The browser uploads the
// two original RGBA layers from tools/bake/startup.mjs with the same mip filtering.
export async function loadSafeDecals(anisotropy: number): Promise<BakedSet> {
  const url = new URL('./safeDecals.bin', import.meta.url);
  return fetchAsset(url.href, async response => {
    const stream = response.body!.pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    const width = SHEET.width / 2, height = SHEET.height / 2;
    const size = width * height * 4;
    if (buffer.byteLength !== size * 2) throw new Error('Invalid decal layers');
    function layer(offset: number) {
      const texture = new THREE.DataTexture(new Uint8Array(buffer, offset, size), width, height);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      return texture;
    }
    const albedo = layer(0), surface = layer(size);
    albedo.colorSpace = THREE.SRGBColorSpace;
    return { albedo, surface, dispose() { albedo.dispose(); surface.dispose(); } };
  }, 2, input => fetch(input, { signal: AbortSignal.timeout(10000) }));
}
