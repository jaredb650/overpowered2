import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { parseModel } from '../characters/model';
import { plateGeometry } from './armor';
import { ENEMIES } from './data';
import { CARRIER } from './wounds/armour';

it.each(['brute', 'juggernaut', 'trooper'] as const)('seats the %s plates against the baked model with the crown exposed', id => {
  const raw = readFileSync(`public/assets/characters/${id}.bin`);
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const body = new THREE.Mesh(model.lods[0], material);
  for (const spec of id === 'trooper' ? [CARRIER] : ENEMIES[id].plates!) {
    if (!spec.facing) continue;
    const plate = new THREE.Mesh(plateGeometry(spec), material);
    plate.position.fromArray(model.meta.skeleton[spec.bone]!.pos).add(new THREE.Vector3(...spec.offset));
    if (spec.tilt) plate.rotation.set(...spec.tilt);
    plate.updateMatrixWorld();
    const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(plate.quaternion);
    // The body surface must fall between the outer shell and the backing.
    const ray = new THREE.Raycaster(plate.position.clone().add(outward), outward.negate());
    const surface = ray.intersectObject(body)[0]!.distance;
    const hits = ray.intersectObject(plate);
    const label = spec.regions[0] + ' ' + spec.facing;
    expect(hits[0]!.distance, label).toBeLessThan(surface);
    expect(hits[hits.length - 1]!.distance, label).toBeGreaterThan(surface);
    if (spec.facing === 'front' && spec.regions[0] === 'chest') {
      // Both rails need to stand proud of the suit, even where the chest curves away.
      for (const side of [-1, 1]) {
        ray.ray.origin.copy(plate.localToWorld(new THREE.Vector3(side * spec.size[0] * 0.35, 0, 1)));
        const suit = ray.intersectObject(body)[0]!.distance;
        const rail = ray.intersectObject(plate)[0]!.distance;
        expect(suit - rail, label).toBeGreaterThan(spec.size[2] * 0.35);
      }
    }
  }
});

it('wraps the Brute’s head on all sides and clears the crown', () => {
  const raw = readFileSync('public/assets/characters/brute.bin');
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const spec = ENEMIES.brute.plates!.find(p => p.regions.includes('head'))!;
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const body = new THREE.Mesh(model.lods[0], material);
  const helmet = new THREE.Mesh(plateGeometry(spec), material);
  const head = new THREE.Vector3(...model.meta.skeleton[spec.bone]!.pos);
  helmet.position.copy(head).add(new THREE.Vector3(...spec.offset));
  if (spec.tilt) helmet.rotation.set(...spec.tilt);
  helmet.updateMatrixWorld();
  const eye = head.clone().add(new THREE.Vector3(0, 0.12, 0));
  const directions = [new THREE.Vector3(0, 1, 0)];
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    directions.push(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
  }
  for (const direction of directions) {
    const ray = new THREE.Raycaster(eye.clone().addScaledVector(direction, 0.22), direction.negate());
    const gap = ray.intersectObject(body)[0]!.distance - ray.intersectObject(helmet)[0]!.distance;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(0.07);
  }
});
