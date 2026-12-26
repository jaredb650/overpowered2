import * as THREE from 'three';
import { ModelMaterials } from '../../progression/modelkit';

// One tile per metre and a half. Generate once without a browser or a random gameplay seed.
let finish: THREE.DataTexture | undefined;
export function rolledSteel(): THREE.DataTexture {
  if (finish) return finish;
  const size = 256;
  let state = 1349;
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
  const data = new Uint8Array(size * size * 4);
  const mark = (x: number, y: number, v: number) => {
    const i = ((y & 255) * size + (x & 255)) * 4;
    data[i] = data[i + 1] = data[i + 2] = v;
    data[i + 3] = 255;
  };
  for (let y = 0; y < size; y++) {
    const grain = random() * 23;
    for (let x = 0; x < size; x++) mark(x, y, 158 + grain + 74 * random());
  }
  for (let i = 0; i < 380; i++) {
    const x = random() * size, y = random() * size, slope = random() - 0.5;
    const length = 2 + random() ** 4 * 42;
    for (let dx = 0; dx < length; dx++) {
      if (random() < 0.7) mark(x + dx, y + dx * slope, i % 3 ? 85 : 255);
    }
  }
  finish = new THREE.DataTexture(data, size, size);
  finish.wrapS = finish.wrapT = THREE.RepeatWrapping;
  finish.magFilter = THREE.LinearFilter;
  finish.minFilter = THREE.LinearMipmapLinearFilter;
  finish.generateMipmaps = true;
  finish.needsUpdate = true;
  return finish;
}

// Don't change shared aircraft, drops or world props. The cockpit and arms need less self-light than
// the high-altitude aircraft material, otherwise every recess turns the same pale blue.
const sets = new WeakMap<ModelMaterials, ModelMaterials>();
export function frameMaterials(source: ModelMaterials): ModelMaterials {
  const cached = sets.get(source);
  if (cached) return cached;
  const set = new ModelMaterials(source.ctx);
  for (const mat of [set.solid, set.nearby]) {
    mat.map = mat.roughnessMap = rolledSteel();
    mat.roughness = 0.76;
    mat.metalness = 0.54;
  }
  set.nearby.emissive.set('#101419');
  sets.set(source, set);
  return set;
}

/** Project onto the dominant face plane after merging. The local grain follows each moving joint.
 * Lighten narrow cut bevels and darken undersides to break up large, uniformly painted blocks. */
export function finishPlate(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 3) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    const side = x > y && x > z, top = !side && y > z;
    const shade = 0.86 + n.getY(i) * 0.24;
    const edge = Math.max(0, 0.88 - Math.max(x, y, z)) * 0.19;
    for (let j = i; j < i + 3; j++) {
      uv[2 * j] = (side ? pos.getZ(j) : pos.getX(j)) / 1.5;
      uv[2 * j + 1] = (top ? pos.getZ(j) : pos.getY(j)) / 1.5;
      c.setXYZ(j, c.getX(j) * shade + edge, c.getY(j) * shade + edge, c.getZ(j) * shade + edge);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
