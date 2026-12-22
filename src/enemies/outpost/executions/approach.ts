import type { Cue, ExecId, ExecScene, HandKey, V3, VictimPoint } from './scene';

type Anchor = { on: VictimPoint; off: V3 };
export interface Approach {
  angle: number;
  side: 'front' | 'left' | 'right' | 'rear';
  strike?: Anchor;
  brace?: Anchor;
  pitch?: number;
}

// These crossing strokes already target the centre of mass, so both cuts
// can run in the player's frame regardless of the direction the rig faces.
const crossing = (id: ExecId) => id === 'claymoreSaltire' || id === 'furrowCrosscut' || id === 'katanaCuts';
export const canApproach = (id: ExecId) => id === 'knife' || id === 'pistol' || crossing(id);
export const strokeYaw = (scene: ExecScene, yaw: number): number =>
  scene.approach && crossing(scene.id) ? yaw + scene.approach.angle : yaw;
export const bearing = (x: number, z: number, yaw: number): number => {
  const a = Math.atan2(x, z) - yaw;
  return Math.atan2(Math.sin(a), Math.cos(a));
};

// The bearing is measured at the clear spot, once. Never change hands halfway
// through a take as the player leans over him or the ragdoll takes his root.
export function fromApproach(scene: ExecScene, angle: number): ExecScene {
  const floor = scene.id === 'floorPistol' || scene.id === 'floorKnife';
  if (!floor && !canApproach(scene.id)) return scene;
  const x = Math.sin(angle), z = Math.cos(angle);
  const side = z > 0.707 ? 'front' : z < -0.707 ? 'rear' : x > 0 ? 'left' : 'right';
  const rear = side === 'rear';
  const pistol = scene.id === 'pistol' || scene.id === 'floorPistol';
  // A frontal jaw grab already fits. At the flank take the near shoulder,
  // behind him take the yoke, and on the ground brace across the near temple.
  if (!floor && side === 'front') return scene;
  const turn = ([r, y, f]: V3): V3 => [r * z + f * x, y, f * z - r * x];
  if (crossing(scene.id)) {
    // The hips stay put. Resolve the keyed recoil in the victim's axes
    // while the sword, the scoring marks and the final slice share a plane.
    const victim = scene.victim.map(k => {
      const { roll = 0, bend = 0, turn = 0 } = k.shape;
      return { ...k, shape: { ...k.shape, roll: roll * z - bend * x, bend: bend * z + roll * x, turn: turn - 0.15 * x } };
    });
    return { ...scene, approach: { angle, side }, victim };
  }
  const brace: Anchor = floor
    ? { on: 'head', off: [-0.082 * z + 0.024 * x, 0.108 * x + 0.028 * z, -0.078] }
    : { on: 'core', off: turn([-0.094, rear ? 0.245 : 0.278, rear ? 0.15 : 0.223]) };
  const strike: Anchor = floor
    ? { on: 'head', off: pistol
        ? [0.083 * x + 0.022 * z, 0.083 * z - 0.022 * x, -0.052]
        : [0.031 * z, -0.097 - 0.029 * z, -0.086] }
    : pistol
      ? { on: 'head', off: turn([0.012, rear ? -0.057 : -0.016, 0.098]) }
      : { on: 'nape', off: [0.078 * x, rear ? -0.016 : 0.039, 0.06 + 0.078 * z] };
  const pitch = floor ? (pistol ? (rear ? -0.34 : -0.22) : z * 0.096)
    : pistol ? (rear ? 0.53 : 0.57) : rear ? 0.32 : 0.29;
  const left = scene.left.map((k): HandKey => 'on' in k.at ? {
    ...k, at: brace,
    palm: turn(floor ? [0.32, -0.92, -0.18] : [0.22, -0.12, -0.96]),
    fingers: turn(floor ? [0.16, -0.12, -0.97] : [0.16, 0.82, -0.54]),
  } : k);
  // The off-side windup clears the bracing arm. Blend back into the prop
  // solver before contact, so the wrist, wound and sound share one anchor.
  const contact = scene.contact!;
  const right = scene.right.map((k): HandKey => {
    if (!('view' in k.at) || k.t >= contact.t || k.t <= 0.1) return k;
    const [r, y, f] = k.at.view;
    const w = Math.sin(Math.PI * (k.t - 0.1) / (contact.t - 0.1));
    return { ...k, at: { view: [r + w * (rear ? 0.076 : 0.041), y + w * (rear ? 0.042 : -0.025), f] } };
  });
  const cues = scene.cues.map((c): Cue => {
    if ('mark' in c) {
      const stab = c.stab?.spurt ? { ...c.stab, spurt: turn(c.stab.spurt) } : c.stab;
      return { ...c, entry: { at: strike.on, off: strike.off }, dir: c.dir && turn(c.dir), stab };
    }
    if ('blood' in c) return { ...c, blood: strike.on, dir: c.dir && turn(c.dir) };
    if ('sound' in c && (c.at === 'chin' || c.at === 'collar' || c.at === 'back')) {
      return { ...c, at: c.at === 'chin' ? strike.on : brace.on };
    }
    return c;
  });
  const victim = floor ? scene.victim : scene.victim.map(k => ({
    ...k, shape: { ...k.shape, head: (k.shape.head ?? 0) * (rear ? -0.55 : 0.4),
      bend: (k.shape.bend ?? 0) * (rear ? -0.85 : 0.25), roll: -x * 0.11 },
  }));
  const kill = scene.kill;
  const framing = { ...scene.framing };
  if (!floor && framing.stand) {
    framing.stand = { ...framing.stand, aim: pistol ? 'head' : 'nape', drop: rear ? 0.01 : 0 };
  }
  return {
    ...scene, framing,
    camera: floor || rear ? scene.camera : scene.camera.map(k => ({
      ...k, drop: (k.drop ?? 0) - (k.t > scene.killAt + 0.16 ? 0 : 0.069),
    })),
    approach: { angle, side, brace, strike, pitch }, left, right, victim, cues,
    contact: { ...contact, at: strike.on, off: strike.off },
    kill: kill && { ...kill, dir: turn(kill.dir), fling: kill.fling && { ...kill.fling, dir: turn(kill.fling.dir) } },
  };
}
