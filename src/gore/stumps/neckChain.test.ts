import { Group, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { NeckChain } from './neckChain';

it.each([-1, 1])('keeps the vertebrae joined as the head comes free on side %i', side => {
  const spine = new NeckChain(side);
  const helmet = new Group();
  helmet.add(spine);
  helmet.rotation.set(-0.14, 0.3, side * 0.71);
  const top = spine.getWorldPosition(new Vector3());
  const socket = top.clone().add(new Vector3(0, -0.37, -0.05));
  spine.extract(socket, 1);
  const links = spine.children;
  const before = links.map(part => part.position.clone());
  const loose = new Group();
  loose.quaternion.copy(helmet.quaternion);
  loose.add(spine);
  const body = new Quaternion();
  spine.swing(loose.quaternion, body, 0, 0);
  for (const [i, part] of links.entries()) expect(part.position.distanceTo(before[i]!)).toBeLessThan(1e-6);
  for (let frame = 1; frame <= 60; frame++) {
    const t = frame / 60;
    loose.rotation.z = side * Math.cos(t * 7);
    spine.swing(loose.quaternion, body, t, Math.max(0, 1 - 8 * Math.abs(t - 0.75)));
    expect(links[0]!.position.length()).toBe(0);
    for (let i = 1; i < links.length; i++) {
      expect(links[i]!.position.distanceTo(links[i - 1]!.position)).toBeCloseTo(0.055, 5);
    }
  }
  expect(links.at(-1)!.getWorldPosition(new Vector3()).y).toBeLessThan(top.y - 0.21);
});
