import { expect, it } from 'vitest';
import { COURSE } from '../../../campaign/meridian/course';
import { authorHeadlessMap, createHeadlessKit, createHeadlessMapSpec, HeadlessPhysics } from '../../kit/nullKit';
import { ANNEX_BOUNDS, ANNEX_STAGES, authorAnnex } from './index';

it('supports every Meridian entry on a real collider and leaves the jumps and scanner open', async () => {
  const physics = await HeadlessPhysics.create();
  try {
    const spec = createHeadlessMapSpec({ ...ANNEX_BOUNDS, y0: -10, y1: 150 });
    authorHeadlessMap(createHeadlessKit(physics), spec, { stages: ANNEX_STAGES, author: authorAnnex });
    for (const { id, start: [x, y, z] } of COURSE) {
      expect(physics.groundHeightAt(x, z, y + 1.85, 2), id).toBeCloseTo(y, 3);
    }
    expect(physics.groundHeightAt(0, -61, 5, 8)).toBeNull();
    expect(physics.groundHeightAt(0, -86, 5, 8)).toBeNull();
    for (const x of [84, 88, 92]) {
      for (const y of [1, 3.5, 6]) {
        expect(physics.hasLineOfSight({ x, y, z: -14 }, { x, y, z: -310 }), 'runway clearance').toBe(true);
      }
    }
    for (const y of [.9, 1.7]) {
      expect(physics.hasLineOfSight({ x: 0, y, z: -2 }, { x: 0, y, z: -11 })).toBe(y < 1);
    }
    expect(spec.emplacements).toHaveLength(1);
  } finally {
    physics.dispose();
  }
});
