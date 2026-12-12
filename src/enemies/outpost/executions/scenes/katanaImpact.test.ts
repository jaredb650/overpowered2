import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { armCheck } from '../armCheck';
import { SCENE_FOV, type ExecScene } from '../scene';
import bash, { BASH } from './katanaBash';
import bisect, { CONTACT, CROWN } from './katanaBisect';
import disarm, { BAT, THROAT } from './katanaDisarm';
import face, { IN as FACE_IN, NECK } from './katanaFace';
import reversal from './katanaReversal';
import skewer, { IN as SKEWER_IN } from './katanaSkewer';
import spin from './katanaSpin';
import ySplit, { IN as THROAT_IN, SPLIT } from './katanaYSplit';

// A fast recovery can hide a slow impact in the total distance for a cut.
// Check the rendered point in the 15 ms on each side of contact, in metres per second.
// Bash stops on contact. The second stroke in Bisect starts with the palm strike.
type Beat = [time: number, approach: number, through: number];
const moves: [ExecScene, Beat[]][] = [
  [disarm, [[BAT, 22, 20], [THROAT, 29, 26]]],
  [face, [[FACE_IN, 2.3, 4.5], [NECK, 5.8, 8.5]]],
  [ySplit, [[THROAT_IN, 2.3, 4.5], [SPLIT, 7, 13]]],
  [bisect, [[CROWN, 16, 18], [CONTACT, 0, 7.5]]],
  [spin, [[spin.killAt, 24, 22]]],
  [skewer, [[SKEWER_IN, 4.5, 6], [skewer.killAt, 9, 16]]],
  [reversal, [[reversal.killAt, 5.5, 6]]],
  [bash, [[BASH, 5.5, 0]]],
];

for (const [scene, beats] of moves) {
  it(`${scene.id} keeps its impact speed`, () => {
    const dt = 0.005;
    const { rows } = armCheck(scene, scene.bodies[0], { dt, posed: true });
    // Undo armCheck's 16:10 projection to measure the motion seen from the player's eye.
    const tan = Math.tan((scene.fov ?? SCENE_FOV) * Math.PI / 360);
    function point(t: number): Vector3 {
      const row = rows[Math.round((t - rows[0].t) / dt)];
      const [x, y, depth] = row.prop!.tip;
      return new Vector3(x * depth * tan * 1.6, y * depth * tan, -depth);
    }
    const span = 3 * dt;
    for (const [t, approach, through] of beats) {
      const hit = point(t);
      if (approach) expect(hit.distanceTo(point(t - span)) / span, `into ${t}s`).toBeGreaterThan(approach);
      if (through) expect(hit.distanceTo(point(t + span)) / span, `past ${t}s`).toBeGreaterThan(through);
    }
  });
}
