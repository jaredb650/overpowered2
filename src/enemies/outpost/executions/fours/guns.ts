import { Euler, MathUtils, Mesh, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { gimletDef } from '../../../../weapons/viewmodels/models/gimlet';
import { ultramagDef } from '../../../../weapons/viewmodels/models/ultramag';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { dressModel } from '../../../../weapons/viewmodels/rest';
import type { Clip } from './clip';

// Locate the outer cap of a dressed viewmodel in its local frame. Ignore the hidden
// attachments and average the surface ring so changing the gun does not change the choreography.
function cap(root: Object3D, rifle: boolean) {
  root.updateMatrixWorld(true);
  const p = new Vector3(), sum = new Vector3();
  let edge = -Infinity, count = 0;
  for (let pass = 0; pass < 2; pass++) {
    root.traverseVisible(o => {
      if (!(o instanceof Mesh)) return;
      const v = o.geometry.attributes.position;
      for (let i = 0; i < v.count; i++) {
        p.fromBufferAttribute(v, i).applyMatrix4(o.matrixWorld);
        const x = rifle ? p.z : -p.y;
        if (!pass) edge = Math.max(edge, x);
        else if (x > edge - .006) { sum.add(p); count++; }
      }
    });
  }
  sum.divideScalar(Math.max(1, count));
  if (rifle) sum.z = edge;
  else sum.y = -edge;
  return sum;
}

// Shape-preserving Hermite interpolation. Time is nonuniform so a fast key can
// sit between slow beats without flattening the swing or overshooting a turn.
type Key = [time: number, x: number, y: number, z: number, a: number, b: number, c: number, d?: number];
function track(keys: Key[]) {
  const out = new Float64Array(keys[0].length);
  const slopes = keys.map((key, i) => key.map((v, j) => {
    if (!i || i === keys.length - 1) return 0;
    const p = keys[i - 1], n = keys[i + 1];
    const a = (v! - p[j]!) / (key[0] - p[0]);
    const b = (n[j]! - v!) / (n[0] - key[0]);
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
  }));
  return (t: number) => {
    let i = 0;
    while (i + 2 < keys.length && keys[i + 1][0] < t) i++;
    const a = keys[i], b = keys[i + 1], dt = b[0] - a[0];
    const u = MathUtils.clamp((t - a[0]) / dt, 0, 1);
    for (let j = 1; j < out.length; j++) {
      out[j] = a[j]! + (b[j]! - a[j]!) * u * u * (3 - 2 * u)
        + dt * u * (1 - u) * ((1 - u) * slopes[i][j] - u * slopes[i + 1][j]);
    }
    return out;
  };
}

// The camera anticipation leads the prop on the way in. On the rebound it
// lags behind, then follows the body down while the hands return to frame.
// Time, eye XYZ, look point XYZ, roll.
const stockEye: Key[] = [
  [0,    -.65, 1.53, 1.17, -.012, .42,  .096,  .013],
  [.24,  -.58, 1.44, 1.04, -.058, .465, .139, -.008],
  [.48,  -.51, 1.39,  .97, -.119, .555, .192, -.066],
  [.61,  -.49, 1.375, .95, -.16,  .589, .21,  -.091],
  [.72,  -.385,1.25,  .88, -.174, .594, .217, -.077],
  [.78,  -.28, 1.14,  .84, -.16,  .57,  .21,  -.036],
  [.824, -.235,1.105, .81, -.128, .505, .198,  .017],
  [.887, -.209,1.125, .8,  -.081, .485, .207,  .044],
  [1.03, -.204,1.135, .82,  .01,  .332, .198,  .032],
  [1.23, -.247,1.19,  .87,  .042, .201, .148,  .004],
  [1.56, -.362,1.434,1.02,  .055, .184, .036, -.017],
  [1.79, -.392,1.522,1.07,  .037, .17,  .017, -.004],
  [1.90, -.399,1.517,1.07,  .03,  .166, .013,  0],
];

const pistolEye: Key[] = [
  [0,    .593, 1.49, 1.095,  .024, .435, .1,   -.012],
  [.185, .482, 1.37,  .958,  .028, .465, .159, -.004],
  [.34,  .421, 1.311, .89,   .02,  .516, .23,   .021],
  [.49,  .405, 1.274, .862,  .064, .557, .287,  .055],
  [.588, .361, 1.201, .838,  .082, .562, .313,  .063],
  [.66,  .29,  1.073, .801,  .061, .548, .302,  .021],
  [.698, .257, 1.039, .784,  .013, .507, .29,  -.035],
  [.75,  .241, 1.053, .778, -.054, .49,  .268, -.058],
  [.91,  .215, 1.112, .8,   -.195, .347, .21,  -.046],
  [1.09, .261, 1.247, .857, -.222, .211, .145, -.019],
  [1.4,  .414, 1.464, .962, -.202, .175, .072,  .012],
  [1.57, .438, 1.49,  .987, -.187, .169, .057,  .006],
  [1.68, .442, 1.484, .985, -.183, .16,  .054,  .002],
];

// Time, model origin in eye space, pitch/yaw/roll. At the marked beat the
// origin is derived from the prop mesh marker and the all-fours contact pose.
const stockKeys: Key[] = [
  [0,    .156,-.161,-.435,  .016, .129, -.045],
  [.174, .153,-.188,-.415,  .088, .224, -.12],
  [.335, .067,-.15, -.409, .24,  .708,-.31],
  [.47, -.128,-.003,-.434, .388,1.555,-.51],
  [.57, -.282, .117,-.386, .431,2.112,-.605],
  [.658,-.352, .165,-.332, .39, 2.285,-.601],
  [.711,-.344, .176,-.322, .36, 2.307,-.569],
  [.754,-.251, .15, -.398, .345,2.302,-.551],
  [.78,     0,    0,    0, .34, 2.3,  -.55],
  [.807,-.116, .089,-.51, .351,2.305,-.558],
  [.853,-.11,  .062,-.519, .322,2.298,-.55],
  [.943,-.203, .025,-.427, .238,2.216,-.53],
  [1.04,-.247,-.039,-.389, .126,1.916,-.47],
  [1.21,-.102,-.181,-.45,  .04, 1.224,-.322],
  [1.46, .126,-.257,-.402,  .09,  .46,  -.26],
  [1.68, .163,-.169,-.451,  .019, .118, -.041],
  [1.79, .151,-.148,-.439, -.002, .115, -.03],
  [1.90, .155,-.163,-.437,  .016, .136, -.047],
];

const pistolKeys: Key[] = [
  [0,    .143,-.152,-.422,  .013, .113, -.018],
  [.141, .121,-.184,-.44,  -.026, .137, -.071],
  [.287, .204,-.154,-.411,  .153,-.105,-.33],
  [.416, .29, -.016,-.405,  .445,-.561,-.681],
  [.535, .365, .131,-.413,  .47, -.789,-.958],
  [.581, .366, .172,-.421,  .389,-.772,-1.163],
  [.62,  .284, .181,-.492,  .329,-.739,-1.218],
  [.66,     0,    0,    0,  .307,-.694,-1.248],
  [.688, .037, .109,-.646,  .316,-.657,-1.267],
  [.752,-.028, .056,-.657,  .342,-.511,-1.269],
  [.84, -.026, .036,-.591,  .296,-.333,-1.158],
  [.98,  .065,-.041,-.448,  .145,-.17, -.864],
  [1.16, .144,-.166,-.385,  .089, .052,-.411],
  [1.33, .175,-.217,-.44,   .104, .137, -.124],
  [1.53, .137,-.147,-.426,  .018, .095, -.001],
  [1.68, .141,-.159,-.422,  .013, .112, -.018],
];

// The pistol's left hand peels off, fans open for balance, closes on the
// follow-through and catches the other glove as it comes back to guard.
const offhand: Key[] = [
  [.155, -.011,-.267,-.343, .2, -.04, 1.35, .05],
  [.33,  -.211,-.188,-.372, .2, -.25, 1.11, .67],
  [.52,  -.308,-.132,-.417, .33,-.36,  .79, .97],
  [.645, -.364,-.231,-.362, .27,-.52,  .7,  .72],
  [.863, -.332,-.332,-.291, .2, -.43,  .93, .15],
  [1.09, -.227,-.292,-.3,   .3, -.37, 1.04, .39],
  [1.24, -.094,-.249,-.395, .18,-.18, 1.29, .71],
  [1.42,  .082,-.258,-.362, .1, -.09, 1.48, .37],
];

function direct(camera: PerspectiveCamera, e: Float64Array) {
  camera.position.set(e[1], e[2], e[3]);
  camera.lookAt(e[4], e[5], e[6]);
  camera.rotateZ(e[7]);
  camera.updateMatrixWorld();
}

// Retime the player and camera together. The new contact lands on a whole
// frame at 60 Hz. Ease back to real time over the first few frames of recoil,
// then shorten the return to guard independently of the trooper's fall.
function makeClip(rifle: boolean, duration: number, impact: number): Clip {
  const sourceEye = rifle ? stockEye : pistolEye;
  const sourceHit = rifle ? .78 : .66;
  const end = sourceEye.at(-1)!;
  const sourceEnd = end[0];
  function playerTime(t: number) {
    const age = t - impact;
    const extra = rifle ? .42 : .36;
    if (age <= 0) {
      const u = t / impact;
      return sourceHit * u + (sourceHit - impact * (1 + extra)) * u * (1 - u);
    }
    const brake = .09;
    const u = Math.min(1, age / brake);
    const overshoot = extra * brake / 2;
    const recovery = sourceEnd - sourceHit - (duration - impact) - overshoot;
    return sourceHit + age + overshoot * u * (2 - u)
      + recovery * MathUtils.smoothstep(t, impact + brake, duration);
  }
  return {
    duration, impact, exit: new Vector3(end[1], end[2], end[3]),
    build(kit, _root, view, equipment) {
      const def = equipment?.gun ?? (rifle ? gimletDef : ultramagDef)(kit);
      // Share the equipped model's geometry and materials. Its draw/holster animation keeps
      // exclusive ownership of the original transforms and sockets.
      const prop = equipment?.gun ? def.model.root.clone() : def.model.root;
      prop.visible = true;
      prop.position.setScalar(0);
      prop.quaternion.identity();
      dressModel(prop, def, equipment?.mods ?? new Set());
      const right = new Arm(kit, 1), left = new Arm(kit, -1);
      view.add(prop, right.mesh, left.mesh);
      const eye = track(sourceEye);
      const hand = track(offhand);
      const angles = new Euler(0, 0, 0, 'YXZ'), grip = new Quaternion(), free = new Quaternion();
      const wrist = new Vector3(), v = new Vector3();
      const elbowLine = new Vector3(), cuffLine = new Vector3();
      const R = new Vector3(.42, -.62, -.02), L = new Vector3(-.44, -.62, -.02);
      const poleR = new Vector3(.75, -.7, .1), poleL = new Vector3(-.55, -.85, .1);
      const keys = (rifle ? stockKeys : pistolKeys).map(k => [...k] as Key);
      const hit = keys.find(k => k[0] === sourceHit)!;
      const contactCamera = new PerspectiveCamera();
      direct(contactCamera, eye(sourceHit));
      const centre = new Vector3(0, .59013, .30253).applyMatrix4(contactCamera.matrixWorldInverse);
      const marker = !equipment?.gun || ((def.id === 'gimlet' || def.id === 'ultramag') && !equipment.mods?.size)
        ? new Vector3(...(rifle ? [0, .035, .364] : [0, -.142, .082]))
        : cap(prop, rifle);
      angles.set(hit[4], hit[5], hit[6]);
      const normal = (rifle ? new Vector3(0,0,-1) : new Vector3(0,1,0))
        .applyEuler(angles).multiplyScalar(rifle ? .17 : .122);
      const socket = new Object3D();
      socket.name = 'contact';
      socket.position.copy(marker);
      prop.add(socket);
      centre.add(normal).sub(marker.applyEuler(angles));
      [hit[1], hit[2], hit[3]] = centre.toArray();
      const move = track(keys);
      const arms = [right, left].map(arm => {
        const support = rifle && def.id === 'tacker' ? { socket: 'forendL', pose: HANDS.support } : def.left;
        const bind = (arm === right ? def.right : support) ?? def.right!;
        const joint = prop.getObjectByName(bind.socket)!;
        // A grip can sit under a moving part (for example a pump).
        joint.updateWorldMatrix(true, false);
        return { arm, bind, position: joint.getWorldPosition(new Vector3()), rotation: joint.getWorldQuaternion(new Quaternion()) };
      });

      return ({ t: clock, camera }) => {
        const t = playerTime(clock);
        direct(camera, eye(t));
        const pose = move(t);
        prop.position.set(pose[1], pose[2], pose[3]);
        prop.quaternion.setFromEuler(angles.set(pose[4], pose[5], pose[6]));

        for (const {arm, bind, position, rotation} of arms) {
          grip.multiplyQuaternions(prop.quaternion, rotation);
          wrist.copy(position).applyQuaternion(prop.quaternion).add(prop.position);
          arm.pose.set(bind.pose);
          if (!rifle && arm === left) {
            const release = !def.left ? 1 : MathUtils.smoothstep(t, .155, .322) * (1 - MathUtils.smoothstep(t, 1.187, 1.42));
            const h = hand(t);
            wrist.lerp(v.set(h[1], h[2], h[3]), release);
            grip.slerp(free.setFromEuler(angles.set(h[4], h[5], h[6])), release);
            for (let i = 0; i < arm.pose.length; i++) {
              const curl = MathUtils.lerp(HANDS.relaxed[i], HANDS.open[i], h[7]);
              arm.pose[i] = MathUtils.lerp(bind.pose[i], curl, release);
            }
          }
          arm.applyPose();
          arm.solve(wrist, grip, arm === right ? R : L, arm === right ? poleR : poleL, .8, null, true);
          if (rifle && arm === left) {
            // Let the elbow lead the turn instead of folding the wrist back
            // when the long prop crosses the top of the frame.
            elbowLine.subVectors(wrist,arm.bones[1].position).normalize();
            cuffLine.set(0,0,-1).applyQuaternion(grip);
            const arc=elbowLine.angleTo(cuffLine);
            if (arc > .78) {
              const limit=.78+.18*Math.tanh((arc-.78)/.18);
              elbowLine.applyAxisAngle(v.crossVectors(elbowLine,cuffLine).normalize(),arc-limit);
              arm.solve(wrist,grip,L,poleL,.8,elbowLine,true);
            }
          }
        }
      };
    },
  };
}

export const stock = makeClip(true, 1.50, .55);
export const pistol = makeClip(false, 1.30, .45);
