import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { Kit } from './kit';
import { createPlumes, plume, type PlumeOpts } from './plume';

const build = (o: PlumeOpts) => {
  const k = { geo: { m: new THREE.Matrix4().elements } } as unknown as Kit;
  plume(k, 0, 0, 0, o);
  const { mesh } = createPlumes(k);
  return { puffs: (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount, defines: (mesh.material as THREE.ShaderMaterial).defines };
};

it('keeps steam on a floor to a few puffs, because the player stands inside it', () => {
  const steam = build({ smoke: 0.6, rise: 0.8, pale: 1.4 });
  expect(steam.puffs).toBeLessThanOrEqual(4);
  expect(steam.defines).toHaveProperty('STEAM');
});
it('leaves other smoke as it was', () => {
  const smoke = build({ smoke: 0.5, rise: 3, pale: 0.5 });
  expect(smoke.puffs).toBe(15);
  expect(smoke.defines).not.toHaveProperty('STEAM');
});
