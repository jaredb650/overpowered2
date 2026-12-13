import { Euler, Quaternion, Vector3 } from 'three';
import { Legs } from '../../../../weapons/viewmodels/legs';
import type { Clip } from './clip';

// Coordinates in the player's horizontal frame at contact. Z is back toward the player.
// Key the ankle independently of the knee plane so the heel can lead the backswing,
// the knee can overtake it, and the boot can finish the arc after the hips brake.
type Step = readonly [
  t: number, ankleX: number, ankleY: number, ankleZ: number,
  hipX: number, hipY: number, hipZ: number, poleX: number, poleY: number,
  pitch: number, yaw: number, roll: number,
];
type Look = readonly [
  t: number, eyeX: number, eyeY: number, eyeZ: number,
  aimX: number, aimY: number, aimZ: number, roll: number,
];

// Continuous velocities on unevenly spaced keys. Flatten only a channel turning around,
// e.g. the ankle keeps moving across the picture while forward travel checks.
function sample(keys: readonly (Step | Look)[], t: number, out: number[]) {
  let k = 0;
  while (k < keys.length - 2 && t > keys[k + 1][0]) k++;
  const a = keys[k], b = keys[k + 1], h = b[0] - a[0];
  const u = Math.min(1, Math.max(0, (t - a[0]) / h));
  const s = u * u * (3 - 2 * u);
  function slope(i: number, j: number) {
    if (i === 0 || i === keys.length - 1) return 0;
    const l = keys[i - 1], m = keys[i], r = keys[i + 1];
    const p = (m[j] - l[j]) / (m[0] - l[0]), q = (r[j] - m[j]) / (r[0] - m[0]);
    return p * q > 0 ? 2 * p * q / (p + q) : 0;
  }
  for (let j = 1; j < a.length; j++) {
    out[j] = a[j] + (b[j] - a[j]) * s
      + h * u * (1 - u) * ((1 - u) * slope(k, j) - u * slope(k + 1, j));
  }
}

function kick(
  side: 'R' | 'L', impact: number, goal: Vector3, heading: number,
  steps: readonly Step[], looks: readonly Look[],
): Clip {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading);
  return {
    exit: new Vector3().fromArray(looks.at(-1)!, 1).applyQuaternion(turn).add(goal),
    duration: looks[looks.length - 1][0], impact,
    build(kit, root) {
      const legs = new Legs(kit);
      root.add(legs.root);
      const toe = new Vector3(), top = new Vector3(), pole = new Vector3();
      const sole = new Vector3(), hip = new Vector3(), aim = new Vector3();
      const angles = new Euler(), boot = new Quaternion();
      const p: number[] = [], c: number[] = [];
      return ({ camera, t }) => {
        sample(looks, t, c);
        camera.position.fromArray(c, 1).applyQuaternion(turn).add(goal);
        camera.lookAt(aim.fromArray(c, 4).applyQuaternion(turn).add(goal));
        camera.rotateZ(c[7]);
        camera.updateMatrixWorld();

        sample(steps, t, p);
        boot.setFromEuler(angles.set(p[9], p[10], p[11], 'YXZ')).premultiply(turn);
        toe.set(0, 0, -1).applyQuaternion(boot);
        top.set(0, 1, 0).applyQuaternion(boot);
        // The existing two-bone solver wants the tread centre. Keep the ankle welded
        // to its key as the foot rolls from pointed to flat.
        sole.fromArray(p, 1).applyQuaternion(turn).add(goal).addScaledVector(toe, .07).addScaledVector(top, -.112);
        hip.fromArray(p, 4).applyQuaternion(turn).add(goal);
        pole.set(p[7], p[8], -1).applyQuaternion(turn);
        legs.poseExecLeg(side, hip, sole, pole, toe, undefined, top);
      };
    },
  };
}

// A compact heel fold, then a rising instep that carries across the centre line.
// Let the eye trail the foot through the crossing and settle on the landing.
export const face = kick('R', .50, new Vector3(.036, 0, .359), .38, [
  //  t       ankle                 hip                   pole         boot pitch / yaw / roll
  [0,     .22, .125, 1.115,     .16, .933, 1.14,     .35, .24,      0,    -.17,  0],
  [.105,  .22, .125, 1.115,     .12, .874, 1.06,     .41, .32,      0,    -.17,  0],
  [.206,  .26, .38,  1.234,     .08, .835, 1.015,    .51, .39,     -.64,  -.19, -.08],
  [.32,   .34, .561, 1.071,     .103,.888, 1.01,     .73, .53,    -1.23,  -.23, -.18],
  [.37,   .36, .512,  .948,     .114,.91,   .992,    .76, .61,    -1.17,  -.21, -.19],
  [.433,  .338,.391,  .711,    .144,.9,    .956,    .79, .89,     -.734, -.10, -.14],
  [.476,  .166,.447,  .438,    .153,.88,   .936,    .70, 1.25,    -.137,  .02, -.09],
  [.50,   .026,.573,  .212,    .146,.873,  .928,    .63, 1.56,     .243,  .11, -.04],
  [.518, -.023,.607,  .203,    .13, .88,   .93,     .57, 1.8,      .357,  .16, -.04],
  [.59,  -.235,.752,  .19,     .052,.927,  .96,     .36, 2.1,      .683,  .31, -.13],
  [.658, -.245,.778,  .247,    .046,.926,  .974,    .42, 2.2,      .723,  .33, -.19],
  [.769, -.037,.569,  .511,    .084,.892,  .997,    .68, 1.22,     .132,  .13, -.307],
  [.894,  .206,.253,  .838,    .156,.89,  1.044,    .57, .61,     -.39,  -.09, -.07],
  [.982,  .259,.125,  .976,    .194,.853, 1.078,    .44, .40,      0,    -.19,  0],
  [1.04,  .259,.125,  .976,    .203,.842, 1.074,    .44, .36,      0,    -.19,  0],
  [1.20,  .259,.125,  .976,    .188,.933, 1.08,     .4,  .34,      0,    -.19,  0],
], [
  [0,     .02, 1.598,  .988,    -.015, .49,  -.18,   0],
  [.157, -.048,1.442,  .851,    -.012, .5,   -.08,   .019],
  [.346, -.115,1.439,  .886,     .081, .55,   .041,  .065],
  [.456, -.11, 1.381,  .846,     .074, .54,   .028,  .012],
  [.50,  -.108,1.344,  .801,     .016, .536,  .024, -.036],
  [.526, -.104,1.364,  .795,    -.016, .564, -.021, -.069],
  [.564, -.114,1.374,  .799,    -.041, .541, -.039, -.062],
  [.67,  -.128,1.479,  .812,    -.162, .46,  -.135, -.089],
  [.925, -.017,1.423,  .852,    -.155, .28,  -.293, -.017],
  [1.025, .042,1.402,  .863,    -.123, .229, -.346,  .011],
  [1.2,   .052,1.596,  .917,    -.089, .279, -.383,  0],
]);
