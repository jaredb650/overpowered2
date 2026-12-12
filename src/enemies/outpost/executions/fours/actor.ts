import * as T from 'three';
import { sampleGetUp, GetUpPose } from '../../../../characters/animation/getUp';
import { Limb } from '../../../../characters/animation/ik';
import { HumanoidBone as H } from '../../../../characters/rig';

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const q = (pitch: number, yaw = 0, twist = 0) => new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, twist, 'YXZ'));
const mix = T.MathUtils.lerp;
const ease = (t: number, a: number, b: number) => T.MathUtils.smoothstep(t, a, b);
const point = (bone: T.Bone, x = 0, y = 0, z = 0) => bone.localToWorld(v(x, y, z));

// The frames can be sampled in any order. The first touch, delayed weight transfer and
// rebound have separate clocks so pausing on contact never advances the other tracks.
function drop(s: number, start: number, end: number) {
  const u = T.MathUtils.clamp((s - start) / (end - start), 0, 1);
  const bounce = Math.max(0, s - end);
  return u ** 1.75 - .083 * Math.sin(Math.min(Math.PI, bounce * 23)) * Math.exp(-10 * bounce);
}

export const falls = {
  //                               travel X, Z   yaw    twist    neck pitch/yaw  chest, hips land
  face:     [-.14, -.235, -.31, -.17, -1.00, -.49, .355, .44],
  ribs:     [-.33, -.035, -.27, -.42,   .30,  .36, .315, .39],
  stock:    [ .08, -.105,  .12,  .15,   .38,  .28, .234, .36],
  pistol:   [-.16, -.065, -.38, -.20,  -.36, -.98, .305, .408],
  sword:    [-.06,  .018, -.05, -.06,   .12,  .12, .302, .345],
  furrow:   [-.105, .041, -.15, -.11, .12, -.26, .268, .348],
  claymore: [-.06,  .030, -.05, -.05,  -.15, -.20, .235, .29],
} as const;
export type Take = keyof typeof falls;

// End of each glove path relative to the shoulder, and how widely the
// knees part. The side hit leaves the far arm trailing, the overhead
// impacts buckle both elbows, the front kick throws a hand ahead.
const landing = {
  face:     [[.14,.45], [.31,.10], .109],
  ribs:     [[.12,.37], [.39,-.08], .186],
  stock:    [[.10,.31], [.18,.24], .081],
  pistol:   [[.23,.33], [.35,.12], .149],
  sword:    [[.26,.34], [.22,.403], .16],
  furrow:   [[.323,.24], [.24,.37], .192],
  claymore: [[.399,.19], [.355,.289], .207],
} as const;

export function poseActor(b: T.Bone[]) {
  const hips = b[H.hips], spine = b[H.spine], chest = b[H.chest];
  const arms = [1, -1].map(side => {
    const i = side > 0 ? H.upperArmL : H.upperArmR;
    const arm = new Limb(b[i], b[i+1], b[i+2], v(side * .3, 0, -1));
    const j = side > 0 ? H.thighL : H.thighR;
    const leg = new Limb(b[j], b[j+1], b[j+2], v(0, 0, 1));
    // Map the baked glove's palm and finger axes onto the floor.
    const y = arm.c.position.clone().normalize(), x = v().crossVectors(y, v(0,0,1)).normalize();
    const bind = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, v().crossVectors(x,y))).invert();
    return { side, arm, leg, bind };
  });
  const p = new GetUpPose();
  return (id: Take, t: number, impact: number) => {
    const [dx,dz,yaw,roll,nod,turn,land,seat] = falls[id];
    const u = Math.min(1,t/impact), s = t - impact;
    const match = ease(u, .02, .96);
    const [caught,free,splay] = landing[id];
    sampleGetUp('prone', .316 + .144 * ease(u,0,.78), p);
    const heave = Math.sin(Math.PI * u) ** 2;
    const hit = ease(s,0,.071) * (1-ease(s,.075,land+.05));
    const swing = ease(s,0,.16), slide = ease(s,.03,seat+.12);
    const sink = drop(s,.049,seat);
    const drive = id === 'stock' || id === 'claymore' || id === 'furrow' ? .62 : id === 'sword' ? .37 : 0;
    const fold = mix(drop(s,.01,land), ease(s,0,land),drive);
    const torque = -roll * (1.37*swing - .96*slide);
    const lift = id === 'face' ? .074 * hit : 0;
    const scatter = ease(s,.06,land+.13);
    hips.position.copy(p.hips).lerp(v(0,.495,-.44),match);
    hips.position.x += heave * .021 + dx * (.38*swing + .62*slide);
    hips.position.z += dz * (.26*swing + .74*slide);
    hips.position.y += .018*heave - .325 * sink;
    const hipPitch = mix(p.pitch,1.49,match) + .054*sink;
    const hipYaw = yaw * (.31*swing+.49*slide);
    const lean = mix(p.roll,0,match);
    hips.quaternion.copy(q(hipPitch, hipYaw, lean));
    // The shoulders arrive before the pelvis. Compensate along the whole spine
    // over that interval, keeping the upper body above the floor.
    const bow = mix(p.bend,.07,match) + Math.asin((.320*fold - .325*sink - lift - .12*Math.abs(torque)*fold)/.442);
    spine.quaternion.copy(q(.45*bow,0,0));
    const chestQ = q(hipPitch+bow, hipYaw + yaw*(.72*swing-.52*slide), lean).multiply(q(0,torque));
    chest.quaternion.copy(hips.quaternion).multiply(spine.quaternion).invert().multiply(chestQ);
    const settle = ease(s,land-.135,land+.045);
    const look = mix(p.head,-.74,match) - (id === 'face' ? .61 * (match - ease(s,0,.071)) : 0) + .32*heave + nod*hit + .93*settle
      - (id === 'stock' ? .22 : id === 'sword' ? .095 : .058) * (ease(s,land-.08,land+.01)-ease(s,land+.01,land+.17));
    const sideLook = (id === 'pistol' || id === 'ribs' ? .64 : id === 'stock' ? -.54 : .23)*heave + turn*hit + Math.sign(turn)*.98*settle;
    b[H.neck].quaternion.copy(q(.45*look,.4*sideLook));
    b[H.head].quaternion.copy(q(.55*look,.6*sideLook));
    for (const {side,arm,leg,bind} of arms) {
      const near = Math.sign(dx) === side;
      const slip = ease(s,near ? .035 : .072, land + (near ? .026 : .11));
      const hand = (side > 0 ? p.leadHand : p.trailHand).clone();
      hand.y = .075;
      hand.lerp(v(side*.30, .075, side>0 ? .11 : .056),match);
      const [lateral, forward] = near ? caught : free;
      const release = point(arm.a).add(v(side*lateral,0,forward).applyAxisAngle(v(0,1,0),yaw));
      release.y = .076;
      hand.lerp(release,slip);
      hand.y += (near ? .024 : id === 'ribs' ? .17 : .09) * Math.sin(Math.PI*slip);
      arm.solve(point(arm.a),chestQ,hand,v(side*(.73+.6*slip),.28-.73*slip,-.61+.38*slip));
      const fingers = v(side*(.24-(near ? .64 : .23)*slip),-.02,1).normalize();
      const inward = v(0,-side,0);
      const thumb = v().crossVectors(inward,fingers).normalize();
      arm.setHand(new T.Quaternion().setFromRotationMatrix(new T.Matrix4()
        .makeBasis(inward,v().crossVectors(thumb,inward),thumb)).multiply(bind));

      // Anchor each knee on its own side. As the hips sink, the shin trails
      // behind it and the boot tips off the toe onto its instep.
      const hip = point(leg.a);
      const trail = ease(s,.07,seat+.13+(near ? 0 : .048));
      const kneeX = side * mix(.074,near ? splay : .68*splay,trail);
      const kneeY = .100 + .009 * Math.sin(Math.PI*trail) - hip.y;
      const kneeZ = -Math.sqrt(Math.max(.0001,leg.l1**2 - kneeX**2 - kneeY**2));
      const ankleY = .21 + (near ? .059 : .11)*Math.sin(Math.PI*trail) - .15*trail;
      const ankleX = side * (.015+(near ? .014 : .071)*scatter) - dx*.24*trail;
      const ankle = v(hip.x+kneeX+ankleX,ankleY,hip.z+kneeZ-Math.sqrt(Math.max(.0001,leg.l2**2-ankleX**2-(ankleY-hip.y-kneeY)**2)));
      leg.solve(hip,hips.quaternion,ankle,v(kneeX,kneeY,kneeZ));
      leg.setEnd(q(1.12+1.96*trail,-side*(.11+.27*trail),-side*.39*trail));
    }
    hips.updateMatrixWorld(true);
    return {
      head: point(b[H.head],0,.113,.018),
      ribs: point(chest,0,.12,0),
      back: point(chest,0,.12,-.217),
    };
  };
}
