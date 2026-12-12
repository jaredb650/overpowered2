/** All-fours execution. Units are metres and seconds. The live back marker drives the
 * contact section. The blade and both wrists are solved together in camera space. */
import { executionFurrow, BLADE_Y, furrowWrists } from '../../../../weapons/viewmodels/models/furrowFinish';
import { Object3D, Quaternion, Vector3 } from 'three';
import { smoothAt } from '../scene';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { guardFrame } from '../../../../weapons/viewmodels/katanaKit';
import { claymoreProp } from '../../../../weapons/viewmodels/models/greatsword';
import { katanaProp } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { Clip } from './clip';


const ease = (t: number, a: number, b: number) => inOut(seg(t, a, b));
type Vec = readonly [number, number, number];
type Key = { t: number; pos: Vec; dir: Vec; roll: number };
const key = (t: number, pos: Vec, dir: Vec, roll = 0): Key => ({ t, pos, dir, roll });

function sample(keys: Key[], t: number, pos: Vector3, dir: Vector3) {
  pos.set(smoothAt(keys, t, k => k.pos[0]), smoothAt(keys, t, k => k.pos[1]), smoothAt(keys, t, k => k.pos[2]));
  dir.set(smoothAt(keys, t, k => k.dir[0]), smoothAt(keys, t, k => k.dir[1]), smoothAt(keys, t, k => k.dir[2]));
  return smoothAt(keys, t, k => k.roll);
}

// Eye, look target, bank. The camera leads the pickup and trails the release.
const tachiCam = [
  key(0, [1.15, 1.64, -.48], [0, .53, -.13]),
  key(.21, [1.02, 1.51, -.39], [0, .57, -.06], -.027),
  key(.395, [1.09, 1.65, -.28], [0, .79, -.13], .038),
  key(.49, [1.04, 1.56, -.24], [0, .79, -.11], .012),
  key(.575, [.915, 1.457, -.17], [0, .776, -.087], -.039),
  key(.796, [.731, 1.235, -.155], [0, .596, -.108], -.012),
  key(.931, [.75, 1.227, -.192], [0, .538, -.116], -.039),
  key(1.13, [.879, 1.437, -.28], [0, .586, -.072], .037),
  key(1.258, [.923, 1.511, -.326], [0, .482, -.13], .017),
  key(1.58, [1.036, 1.626, -.39], [0, .41, -.147]),
];
const highlandCam = [
  key(0, [-1.29, 1.65, 0.59], [0, 0.498, 0.038]),
  key(.235, [-1.16, 1.515, 0.61], [0, 0.533, 0.095], .032),
  key(.52, [-1.304, 1.714, 0.698], [0, 0.758, 0.064], -.052),
  key(.615, [-1.278, 1.683, 0.65], [0, 0.794, 0.086], -.043),
  key(.73, [-1.087, 1.465, 0.518], [0, 0.748, 0.095], .042),
  key(.95, [-0.944, 1.208, 0.384], [0, 0.494, 0.053], .009),
  key(1.105, [-0.943, 1.236, 0.37], [0, 0.421, 0.023], .026),
  key(1.184, [-0.937, 1.224, 0.407], [0, 0.446, 0.021], .04),
  key(1.426, [-1.082, 1.524, 0.66], [0, 0.652, 0.063], -.06),
  key(1.688, [-1.156, 1.566, 0.74], [0, 0.391, 0.085], .023),
  key(1.95, [-1.206, 1.637, 0.757], [0, 0.366, 0.044]),
];

// Guard and direction in the eye's frame. Tachi swings in from the right,
// then breaks away to the right. The Highland comes across with both hands.
const tachi = [
  key(0, [.288, -.168, -.466], [.037, .412, -1], -.31),
  key(.126, [.347, -.203, -.482], [.386, .186, -1], -.54),
  key(.261, [.37, -.042, -.444], [.342, -.089, -1], -.264),
  key(.393, [.325, .213, -.369], [-.247, -.24, -1], .11),
  key(.508, [.25, .178, -.442], [-.339, -.26, -1], .033),
  key(.75, [.173, .14, -.55], [-.328, -.195, -1], -.089),
  key(.923, [.216, .15, -.541], [-.337, -.206, -1], -.518),
  key(1.087, [.321, .184, -.468], [-.375, -.324, -1], -.384),
  key(1.167, [.362, .105, -.473], [-.379, -.348, -1], -.17),
  key(1.292, [.33, -.102, -.49], [.415, -.107, -1], .275),
  key(1.349, [.324, -.161, -.491], [.374, -.072, -1], .228),
  key(1.58, [.288, -.168, -.466], [.037, .412, -1], -.31),
];
const highland = [
  key(0, [.213, -.166, -.637], [.08, .736, -1], -.31),
  key(.22, [.231, -.217, -.657], [.258, .566, -1], -.39),
  key(.395, [.321, .139, -.701], [.113, .163, -1], -.25),
  key(.554, [.245, .178, -.532], [-.257, -.209, -1], .078),
  key(.677, [.208, .156, -.536], [-.256, -.217, -1], .132),
  key(.961, [.17, .064, -.591], [-.235, -.185, -1], .168),
  key(1.153, [.147, .063, -.533], [-.235, -.171, -1], .346),
  key(1.394, [.166, .142, -.548], [-.22, -.184, -1], .178),
  key(1.493, [.258, .111, -.696], [.171, .07, -1], -.087),
  key(1.72, [.284, -.231, -.637], [.111, .55, -1], -.46),
  key(1.95, [.213, -.166, -.637], [.08, .736, -1], -.31),
];

function blade(heavy: boolean): Clip {
  const impact = heavy ? .66 : .5;
  const duration = heavy ? 1.95 : 1.58;
  const pull = heavy ? 1.187 : .936;
  const clear = heavy ? 1.345 : 1.046;
  const depth = heavy ? .318 : .263;
  // Carry speed through contact. Ease out the remaining travel, let the
  // steel ring, then ease into the pull and let it overshoot the surface.
  const release = heavy ? .117 : .085;
  const brake = heavy ? .105 : .074;
  const draw = heavy ? .219 : .195;
  const advance = draw * brake / release;
  const over = heavy ? .078 : .063;
  // Invert the smoothstep used by the withdrawal so the tip crosses the
  // surface exactly at 'clear' even when the two strokes differ in depth.
  const exit = .5 - Math.sin(Math.asin(1 - 2 * depth / (depth + over)) / 3);
  const extract = pull + (clear - pull) / exit;

  const exitPoint = new Vector3().fromArray((heavy ? highlandCam : tachiCam).at(-1)!.pos);
  return { impact, duration, clear, exit: exitPoint, build(kit, _root, view, equipment) {
    const prop = heavy ? claymoreProp(kit) : katanaProp(kit);
    if (equipment?.energy && 'setEnergy' in prop) prop.setEnergy(true);
    const { root, sockets: s } = prop.model;
    const gripR = heavy ? s.gripRturn! : s.gripRrev!;
    const guard = s.guard!;
    const reach = guard.position.distanceTo(s.tip!.position);
    const guardInv = guard.quaternion.clone().invert();
    const r = new Arm(kit, 1), l = new Arm(kit, -1);
    view.add(root, r.mesh, l.mesh);
    const shoulderR = new Vector3(.388, -.392, .065), shoulderL = new Vector3(-.39, -.395, .065);
    const poleR = new Vector3(.83, -.565, .18), poleL = new Vector3(-.85, -.57, .15);
    const look = new Vector3(), pivot = new Vector3(), dir = new Vector3(), edge = new Vector3(), aim = new Vector3();
    const lp = new Vector3(), rp = new Vector3(), p = new Vector3(), v = new Vector3(), free = new Vector3();
    const rq = new Quaternion(), lq = new Quaternion(), q = new Quaternion();
    const drive = new Vector3(), brace = new Vector3();
    r.pose.set(HANDS.hilt);
    r.applyPose();
    l.pose.set(HANDS.hilt);
    l.applyPose();

    // On the high two-handed arc the hand's up axis crosses world down.
    // Transport the cuff frame through the elbow instead of bisecting
    // opposite normals, which flips the sleeve on a single frame.
    function sleeve(arm: Arm) {
      const [upper, forearm, cuff] = arm.bones;
      forearm.quaternion.copy(cuff.quaternion);
      v.set(0, 0, -1).applyQuaternion(cuff.quaternion);
      p.set(0, 0, -1).applyQuaternion(upper.quaternion);
      upper.quaternion.setFromUnitVectors(v, p).multiply(cuff.quaternion);
    }

    return ({ t, back, camera }) => {
      const roll = sample(heavy ? highlandCam : tachiCam, t, camera.position, look);
      const age = Math.max(t - impact, 0);
      const snap = Math.sin(age * 73) * Math.exp(-age * 22);
      const clearAge = Math.max(t - clear, 0);
      const pluck = Math.sin(clearAge * 56) * Math.exp(-clearAge * 21);
      camera.lookAt(look);
      camera.rotateZ(roll + snap * (heavy ? .017 : -.011) + .006 * pluck);
      camera.rotateX((heavy ? -.027 : -.019) * snap + .01 * pluck);
      camera.updateMatrixWorld(true);

      const twist = sample(heavy ? highland : tachi, t, pivot, dir);
      dir.normalize();
      const lock = ease(t, impact - release - .093, impact - release + .018)
        * (1 - ease(t, clear, extract + .052));
      const seat = seg(age, 0, brake);
      const ring = Math.max(age - brake, 0);
      const withdrawal = ease(t, pull, extract);
      const counter = draw * (1 - seg(t, impact - release, impact) ** 2);
      const buried = advance * (2 * seat - seat * seat)
        + (depth - advance) * ease(age, 0, .2)
        - .015 * Math.sin(ring * 65) * Math.exp(-ring * 21)
        - (depth + over) * withdrawal;
      aim.copy(back).applyMatrix4(camera.matrixWorldInverse);
      drive.copy(aim).addScaledVector(dir, buried - counter - reach);
      // Small bow outside the contact window keeps the point readable in
      // projection. The lateral velocity is zero when the blade meets the mesh.
      const arc = (counter / draw) ** 2;
      drive.x += (heavy ? .079 : .058) * arc;
      drive.y += (heavy ? .113 : .102) * arc;
      pivot.lerp(drive, lock);

      // Axis of the hilt rotates continuously, without swapping grip sockets.
      edge.set(.74, -1, 0).projectOnPlane(dir).normalize().applyAxisAngle(dir, twist);
      guardFrame(dir, edge, root.quaternion).multiply(guardInv);
      root.position.copy(guard.position).applyQuaternion(root.quaternion).negate().add(pivot);
      root.updateMatrix();
      rp.copy(gripR.position).applyMatrix4(root.matrix);
      rq.multiplyQuaternions(root.quaternion, gripR.quaternion);

      if (heavy) {
        // Counter-rotate the lower grip as the other hand brings the crossguard over.
        const left = s.gripL!;
        q.setFromAxisAngle(dir, 1.62 + .462 * lock - .36 * twist);
        lp.copy(left.position).applyMatrix4(root.matrix).sub(pivot).applyQuaternion(q).add(pivot);
        lq.multiplyQuaternions(root.quaternion, left.quaternion).premultiply(q);
      } else {
        // Hands counterbalance one another. The free hand leads the rise,
        // opens as the body drops, then curls back during the recovery.
        const offer = ease(t, .146, .384) * (1 - ease(t, .531, .852));
        const reachBack = ease(t, .823, 1.042) * (1 - ease(t, 1.087, 1.462));
        const lift = .68 * offer + .44 * reachBack;
        p.set(-.341 + .087 * lift, -.376 + .326 * lift, -.365 - .113 * lift);
        p.y += .031 * Math.sin(16 * t) * lift;
        wristFrame(p, v.set(.84, -.73 + lift * .43, -.37), free.set(.273 + .29 * offer, .125 + lift * .25 - .19 * reachBack, -1), lp, lq);
        for (let i = 0; i < l.pose.length; i++) {
          const lag = (i >> 2) * .013;
          const close = ease(age, lag, lag + .108) * (1 - ease(age, .177 + lag, .372 + lag));
          const open = offer * .76 + reachBack * .28;
          const loose = HANDS.relaxed[i]! + open * (HANDS.open[i]! - HANDS.relaxed[i]!);
          l.pose[i] = loose + .41 * close * (HANDS.hilt[i]! - loose);
        }
        l.applyPose();
      }

      // Lead the high recovery with the left elbow. A conventional low pole
      // on this arc would pull the sleeve through the centre of the view.
      const support = heavy ? ease(t, .306, .453) * (1 - ease(t, 1.466, 1.641)) : 0;
      r.solve(rp, rq, shoulderR, poleR, 1 - .33 * support, null, true);
      if (heavy) shoulderL.y = -.4 + .555 * support;
      brace.set(.955, -.245, .054).normalize().multiplyScalar(support);
      l.solve(lp, lq, shoulderL, poleL, 1, brace, true);
      if (heavy) {
        sleeve(r);
        sleeve(l);
      }
      prop.blood(ease(t, impact, impact + .052));
      prop.update(t);
    };
  }};
}

export const sword = blade(false);
export const claymore = blade(true);

// Stay Down. The camera leads the dip, follows the crumple, then rocks back on the pull.
const furrowEye = [
  key(0, [1.22, 1.57, 0.42], [0, 0.47, -0.08]),
  key(0.24, [1.04, 1.41, 0.35], [0, 0.54, -0.04], -0.024),
  key(0.46, [1.1, 1.63, 0.31], [0, 0.74, -0.04], 0.042),
  key(0.57, [1.02, 1.54, 0.295], [0, 0.7, -0.04], 0.027),
  key(0.7, [0.91, 1.29, 0.215], [0, 0.627, -0.073], -0.035),
  key(0.91, [0.836, 1.055, 0.17], [0, 0.366, -0.113], -0.046),
  key(1.047, [0.852, 1.072, 0.198], [0, 0.372, -0.103], 0.015),
  key(1.25, [1.065, 1.44, 0.251], [0, 0.467, -0.108], 0.054),
  key(1.72, [1.18, 1.62, 0.29], [0, 0.435, -0.095]),
];
const furrowKeys = [
  key(0, [0.18, -0.22, -0.28], [0.13, 0.34, -1]),
  key(0.22, [0.25, -0.24, -0.21], [0.125, 0.25, -1]),
  key(0.42, [0.285, 0.02, -0.12], [-0.18, 0.34, -1]),
  key(0.54, [0.275, 0.14, -0.08], [-0.245, -0.18, -1]),
  key(0.735, [0.215, 0.07, -0.17], [-0.21, -0.1, -1]),
  key(1.03, [0.22, -0.04, -0.17], [-0.20, 0.035, -1]),
  key(1.24, [0.31, -0.04, -0.175], [-0.21, 0.21, -1]),
  key(1.43, [0.205, -0.23, -0.226], [-0.13, 0.075, -1]),
  key(1.72, [0.18, -0.246, -0.28], [-0.09, 0.295, -1]),
];

export const furrow: Clip = {
  impact: 0.6, clear: 1.106, duration: 1.72, exit: new Vector3(1.18, 1.62, 0.29),
  build(kit, _local, view, equipment) {
    const prop = executionFurrow(kit, equipment?.gun);
    prop.prepare(equipment?.mods);
    const { model, reach } = prop, { root } = model;
    const right = new Arm(kit, 1), left = new Arm(kit, -1);
    right.pose.set(HANDS.grip);
    left.pose.set(HANDS.support);
    right.applyPose();
    left.applyPose();
    view.add(root, right.mesh, left.mesh);
    const r = new Object3D(), l = new Object3D();
    const shoulderR = new Vector3(0.42, -0.55, -0.02), shoulderL = new Vector3(-0.38, -0.46, -0.02);
    const poleR = new Vector3(0.75, -0.7, 0.1), poleL = new Vector3(-0.55, -0.85, 0.1);
    const look = new Vector3(), dir = new Vector3(), edge = new Vector3(), contact = new Vector3(), fore = new Vector3();
    return ({ t, camera, back }) => {
      const roll = sample(furrowEye, t, camera.position, look);
      camera.lookAt(look);
      camera.rotateZ(roll);
      camera.updateMatrixWorld(true);
      sample(furrowKeys, t, root.position, dir);
      dir.normalize();
      edge.set(0, -1, 0).projectOnPlane(dir).normalize();
      guardFrame(dir, edge, root.quaternion);
      const age = t - furrow.impact;
      const u = seg(age, 0, 0.09);
      const press = 0.24 * (seg(age, -0.09, 0) ** 2 - 1 + u * (2 - u));
      const pull = ease(t, 1.03, 1.182);
      const lock = ease(t, 0.36, 0.51) * (1 - ease(t, 1.148, 1.293));
      // Let the weight settle into the pinned point before withdrawing.
      const load = seg(t, furrow.impact + 0.09, 1.03);
      const depth = press + 0.031 * (4 * load * (1 - load)) ** 2 - 0.48 * pull;
      contact.copy(back).applyMatrix4(camera.matrixWorldInverse)
        .addScaledVector(dir, depth - reach).addScaledVector(edge, BLADE_Y);
      root.position.lerp(contact, lock);
      prop.depth = Math.max(0, depth);
      prop.blood = ease(age, 0, 0.05);
      prop.update();
      furrowWrists(model, root.position, root.quaternion, r, l);
      right.solve(r.position, r.quaternion, shoulderR, poleR, 1, fore.set(0, 0, -0.76).applyQuaternion(r.quaternion), true);
      left.solve(l.position, l.quaternion, shoulderL, poleL, 1, fore.set(0, 0, -0.32).applyQuaternion(l.quaternion), true);
    };
  },
};
