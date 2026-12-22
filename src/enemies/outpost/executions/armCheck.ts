/**
 * The arm check: plays one execution scene's hands through the REAL two-hand layer (weapons/viewmodels/execution.ts, the
 * real arms and props) against a stand-in man, with no browser, and says what the arms do: each wrist's bend, where the
 * hands and the blade are on the screen, whether a sleeve's cut end shows, how the edge or the point leads in each cut,
 * and every place a limit is passed. A scene builder runs it before keying a pose and after every change:
 *
 *   node tools/arm-check.mjs <scene> [body]        e.g.  node tools/arm-check.mjs katanaRise kneel
 *
 * `<scene>` is a file in `scenes/` (its default export). The report is printed and kept in `tools/out/arms/`.
 * How to use what it says: docs/notes/executions.md, "How to place hands and arms".
 *
 * What it is and is not. The hands, the arm solver, the props and their sockets, the scene's own keys and its
 * `hooks.frame` are the game's. The man is a stand-in: a Trooper's skeleton in its rest pose, standing `dist` metres off
 * (on his knees he is lowered 0.46 m, as measured in the test page); his posture keys are not played, only his `pull`,
 * `lift` and `yaw`. The eye is carried along the scene's `steps` and the look let go by its `free` keys as the core does
 * (the edge's lead is then read from the eye, so the carry is not the blade's travel). On `floor` and `downed` he lies down (`Lie`: on his back, his front or his left side; `layDown`):
 * a floored man where the core puts him (`dist` off, head toward the player, then the keys), a downed man or a `ground`
 * scene's man left where he fell, across the view with his head to the player's right and the floor under the scene's
 * ground anchor (`ground.anchor`, else his head) `dist` off, as the core places the player beside him. The look aims at the framing's point on him with the scene's camera keys. So wrists, sleeves, screen
 * places and leads are within a few degrees and centimetres of the game's; the finish line's numbers still come from
 * `exec-measure.mjs`. Everything else a hook may call (gore, sounds, effects, kills) is a no-op here.
 */
import * as THREE from 'three';
import { strokeYaw } from './approach';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import { HumanoidAnimator } from '../../../characters/animation/HumanoidAnimator';
import { postureShape } from '../../../characters/animation/postures';
import type { CharacterInstance } from '../../../core/contracts';
import type { EnemyId, ModId } from '../../../core/gameplay';
import { HumanoidBone as HB } from '../../../characters/rig';
import { smoothstep, wrapAngle } from '../../../core/math';
import { Arm } from '../../../weapons/viewmodels/arms';
import { ExecHands, inView, palmOf, wristFrame } from '../../../weapons/viewmodels/execution';
import { poseKatana } from '../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../weapons/viewmodels/kit/materials';
import { SHOULDER_L, SHOULDER_R } from '../../../weapons/viewmodels/rig';
import { landingEye, landingPitch, lean } from './air';
import {
  GLIDE, GLIDE_AIR, GLIDE_TAKEDOWN, REACH, ROOT_STILL, SCENE_FOV, bodyDir, cameraAt, freeAt, inWindows, levelAt, riseAt, segmentAt, smoothAt, smoothSegment, span, stepsAt, topOf, victimPoint,
  type Body, type CutWindow, type ExecScene, type HandKey, type KatanaGrip, type KatanaTurn, type PropId, type SceneApi, type Span, type V3,
  type VictimPoint,
} from './scene';

/** Wrist limits, degrees (finish-line row K9): a held pose; any frame; and, for katana scenes, the ends of a big cut. */
export const WRIST_HELD = 25;
export const WRIST_ANY = 40;
export const WRIST_CUT_END = 50;
/** A hand is "held" when its palm moves slower than this (m/s) for at least `HELD_SECS`. */
const HELD_SPEED = 0.3;
const HELD_SECS = 0.05;
/** The ends of a big cut: this long before it starts (the top of the wind-up) and after it ends (the stop). */
const BEFORE_CUT = 0.1;
const AFTER_CUT = 0.35;
/** The player's standing eye, and how far a kneeling man's chest is under a standing one's (measured in the test page). */
const EYE = 1.62;
const KNEEL_DROP = 0.46;
const ASPECT = 1.6;

export interface HandRow { shown: boolean; wrist: number; x: number; y: number; depth: number; reach: number; held: boolean }
export interface ArmRow {
  t: number;
  R: HandRow;
  L: HandRow;
  /** A sleeve's cut upper end is on the screen. */
  sleeve: boolean;
  /** The prop in the hands (the katana, the knife, the pistol): where its base and its point are on the screen. */
  prop: { id: PropId; base: [number, number, number]; tip: [number, number, number] } | null;
  /** In a cut window: degrees between what should lead (the edge; the point for a thrust; a flat for `flat`) and the travel. */
  lead: number | null;
}
export interface CutReport {
  from: number; to: number; kind: 'edge' | 'point' | 'flat';
  /** Worst degrees between what should lead and the way the cutting part moves. */
  lead: number;
  /** Metres the point and the base of the blade travel in the window. */
  tip: number; hands: number;
  /** Each wrist: its worst inside the window, at the top of the wind-up before it and at the stop after it. */
  R: { during: number; before: number; after: number };
  L: { during: number; before: number; after: number };
}
export interface ArmReport {
  scene: string; body: Body;
  /** How the stand-in lies on `floor` and `downed`; null standing or kneeling. */
  lie: Lie | null;
  /** The stand-in's pose and place in words (the report's second line). */
  pose: string;
  rows: ArmRow[];
  /** The rows at the scene's own key times (hands, camera, victim, props, cuts, the kill). */
  keys: ArmRow[];
  cuts: CutReport[];
  worst: { R: { wrist: number; t: number }; L: { wrist: number; t: number } };
  /** Degrees the prop turned about its own length, added up, outside the scene's `turns`. */
  roll: number;
  /** Every place a limit is passed, in plain words. Empty: nothing to fix. */
  over: string[];
  /** What the check could not play (a hook that threw in the stand-in, a body it has no stand-in for). */
  notes: string[];
}

// ---------------------------------------------------------------------------------------------
// The real hands
// ---------------------------------------------------------------------------------------------

let handsMade: ExecHands | null = null;
/** The real two-hand layer with its real arms and props, made once (outside a browser `document` is stubbed for the kit). */
export function realHands(): ExecHands {
  if (handsMade) return handsMade;
  const g = globalThis as { document?: unknown };
  if (g.document === undefined) {
    g.document = { createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
  }
  const material = new THREE.MeshStandardMaterial();
  const kit = new Kit({
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  // rig.ts's elbow poles (not exported there).
  handsMade = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, new THREE.Vector3(0.75, -0.7, 0.1), new THREE.Vector3(-0.55, -0.85, 0.1));
  return handsMade;
}

/** A wrist's bend, degrees, as executions/index.ts `wristBend` measures it: read after `hands.solve()`. */
export function wristOf(hands: ExecHands, side: 'L' | 'R'): number {
  const arm = hands.arm(side);
  const f = new THREE.Vector3().subVectors(arm.bones[3]!.position, arm.bones[1]!.position).normalize().applyQuaternion(arm.bones[3]!.quaternion.clone().invert());
  return THREE.MathUtils.radToDeg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
}

// ---------------------------------------------------------------------------------------------
// The stand-in stage
// ---------------------------------------------------------------------------------------------

/** Anything a hook calls that the check does not play: every member is this again, every call returns it. */
const nothing: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing),
  apply: () => nothing,
});

/** How a lying stand-in lies: on his back (face up), his front (face down) or his left side (his right flank up). */
export type Lie = 'back' | 'front' | 'side';
export const LIES: readonly Lie[] = ['back', 'front', 'side'];
/** Which way a body lies when nobody says: the core scripts a floored man prone (`scriptPosture(..., prone)`), a ragdoll on his back. */
export const LIE_OF: Readonly<Record<'floor' | 'downed', Lie>> = { floor: 'front', downed: 'back' };
/** In words, for the report. */
const LIE_TEXT: Readonly<Record<Lie, string>> = { back: 'on his back, face up', front: 'on his front, face down', side: 'on his left side, his right flank up' };
/**
 * The prone crawl's hips (characters/animation/HumanoidAnimator.ts, `plan === 'crawl'`): `PRONE_HIP_Y` of his height up,
 * `PRONE_HIP_Z` behind his root, pitched `PRONE_PITCH` so the spine runs along his front. On his side the hips sit
 * `SIDE_RAISE` higher (half their width, not their depth: scene.ts BODY_HALF, 0.17 against 0.12 m).
 */
const PRONE_PITCH = 1.42;
const PRONE_HIP_Y = 0.105;
const PRONE_HIP_Z = -0.2;
const SIDE_RAISE = 0.05;

function standIn(type: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(type));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  return { archetype: type, rig, root, bones, severed: new Set() } as unknown as CharacterInstance;
}

/**
 * Lays a stand-in down (`lie`): his hips as the prone crawl puts them, then turned about his spine. His head ends up toward
 * his own front (+Z of his root), so his root's yaw still says which way he lies. Call once; the bones are not animated.
 */
export function layDown(char: CharacterInstance, lie: Lie): void {
  const h = char.rig.height;
  const hips = char.bones[HB.hips]!;
  // About his spine first (his rest frame's Y): face down as is, face up half a turn, a quarter turn onto his left side.
  const roll = lie === 'front' ? 0 : lie === 'back' ? Math.PI : -Math.PI / 2;
  hips.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), PRONE_PITCH).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll));
  hips.position.set(0, PRONE_HIP_Y * h + (lie === 'side' ? SIDE_RAISE : 0), PRONE_HIP_Z * h);
  char.root.updateMatrixWorld(true);
}

/**
 * A stand-in man for `body` (lying for `floor` and `downed`) and where his root sits before the scene's keys: `pos` and
 * `yaw`. `ragdoll`: the keys do not move him (a downed man is a physics body the core leaves alone).
 */
export function stageStandIn(
  body: Body, dist: number, opts: { type?: EnemyId; lie?: Lie; yaw?: number; anchor?: VictimPoint | null } = {},
): { char: CharacterInstance; lie: Lie | null; pos: THREE.Vector3; yaw: number; ragdoll: boolean; laid: boolean } {
  const char = standIn(opts.type ?? 'trooper');
  const lying = body === 'floor' || body === 'downed';
  const lie = lying ? (opts.lie ?? LIE_OF[body]) : null;
  if (lie) layDown(char, lie);
  const pos = new THREE.Vector3(0, body === 'kneel' ? -KNEEL_DROP : 0, -dist);
  let yaw = opts.yaw ?? 0;
  // Where he fell (a ragdoll, or a `ground` scene's man): the core stands the player `dist` from the floor under the anchor.
  const laid = body === 'downed' || (lying && opts.anchor != null);
  if (laid) {
    yaw = opts.yaw ?? Math.PI / 2;
    char.root.position.set(0, 0, 0);
    char.root.rotation.set(0, yaw, 0);
    char.root.updateMatrixWorld(true);
    const a = victimPoint(char, opts.anchor ?? 'head', undefined, new THREE.Vector3());
    pos.set(-a.x, 0, -dist - a.z);
  }
  char.root.position.copy(pos);
  char.root.rotation.set(0, yaw, 0);
  char.root.updateMatrixWorld(true);
  return { char, lie, pos, yaw, ragdoll: body === 'downed', laid };
}

/**
 * The turn about `axis` (a unit vector, world) from orientation `from` to `to`, radians in (-PI, PI]. A quaternion and its
 * negative are the same turn, so the raw `2 atan2` reads a still blade whose quaternion changed sign as a full turn
 * (the 359 degree rolls of an edge pointing straight up); wrapped, as executions/index.ts measures `bladeRoll`.
 */
export function twistAbout(from: THREE.Quaternion, to: THREE.Quaternion, axis: THREE.Vector3): number {
  const d = from.clone().invert().premultiply(to);
  return wrapAngle(2 * Math.atan2(d.x * axis.x + d.y * axis.y + d.z * axis.z, d.w));
}

const deg = THREE.MathUtils.radToDeg;
const ZERO = new THREE.Vector3();
const v3 = (a: V3, out: THREE.Vector3): THREE.Vector3 => out.set(a[0], a[1], a[2]);

/**
 * Plays `scene` on `body` through the real hands and reports. `dt` is the step (1/120 s); `type` the stand-in's
 * archetype. Nothing of the game is changed and nothing is drawn.
 */
export function armCheck(
  scene: ExecScene, body: Body = scene.bodies[0] ?? 'stand', opts: { dt?: number; type?: EnemyId; lie?: Lie; posed?: boolean; mods?: ReadonlySet<ModId>; airYaw?: number } = {},
): ArmReport {
  const dt = opts.dt ?? 1 / 120;
  const bladeProp = scene.weapons?.includes('greatsword') ? 'claymore' : 'katana';
  const hands = realHands();
  const notes: string[] = [];
  const framing = scene.framing[body] ?? { dist: 0.6, aim: 'sternum' as VictimPoint, drop: 0 };
  if (!scene.framing[body]) notes.push(`the scene has no framing for ${body}: 0.6 m, aimed at his sternum, used`);
  const stage = stageStandIn(body, framing.dist, { type: opts.type, lie: opts.lie, yaw: scene.approach ? -scene.approach.angle : undefined, anchor: scene.ground?.anchor ?? null });
  const char = stage.char;
  if (scene.air) {
    stage.pos.z = 0;
    stage.yaw = opts.airYaw ?? 0;
    char.root.position.copy(stage.pos);
    char.root.rotation.y = stage.yaw;
    char.root.updateMatrixWorld(true);
  }
  const enemy = { alive: true, yaw: stage.yaw, position: char.root.position };
  // `posed`: the stand-in plays the scene's own posture keys through the real animator, as the core plays them on him,
  // instead of standing at his rest pose (sunk to kneeling height for `kneel`). On by default for a scene that puts him
  // down on his hands (`fours`): a man on all fours is a different shape, and his neck and points are not where the rest
  // pose has them.
  const posed = !stage.ragdoll && stage.lie === null
    && (opts.posed ?? scene.victim.some(k => (k.shape.fours ?? 0) > 0 || (body === 'kneel' && k.shape.kneel === 0)));
  const anim = posed ? new HumanoidAnimator(char.bones, char.rig, archetypeById(opts.type ?? 'trooper'), char.root, new Set(), () => false) : null;
  if (anim) {
    stage.pos.y = 0;
    if (body === 'kneel') {
      anim.scriptPosture(postureShape('kneel'), 100);
      anim.update(1, 0);
    }
  }
  let postureKey = -2;
  const fov = scene.fov ?? SCENE_FOV;
  const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const camera = new THREE.PerspectiveCamera(fov, ASPECT);
  const viewCamera = new THREE.PerspectiveCamera(fov, ASPECT);
  viewCamera.updateMatrixWorld(true);
  const toView = (w: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(w).applyMatrix4(camera.matrixWorldInverse);
  const dirToView = (d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(d).transformDirection(camera.matrixWorldInverse);
  const toWorld = (p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(p).applyMatrix4(camera.matrixWorld);

  // What a hook may use (scene.ts `SceneApi`): the hands, the man and the look are real here; the rest does nothing.
  const _k = new THREE.Vector3(), _kd = new THREE.Vector3(), _ke = new THREE.Vector3();
  const katana = {
    pose: (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn) => poseKatana(hands, guard, dir, edge, grip, turn, bladeProp),
    poseOn: (at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn) =>
      poseKatana(hands, toView(at, _k), dirToView(dir, _kd), dirToView(edge, _ke), grip, turn, bladeProp),
    flightGrip(socket: string, position: THREE.Vector3, rotation: THREE.Quaternion) {
      hands.propSocketWorld(bladeProp, socket, position, rotation);
    },
    flight(guard: THREE.Vector3 | null, rotation?: THREE.Quaternion) {
      if (guard && rotation) hands.placePropDirect(bladeProp, 'guard', guard, rotation);
      else hands.clearDirect(bladeProp);
    },
    clip: (m: number | null) => hands.clipBlade(m),
    trail: () => {}, blood: () => {}, beam: () => {},
    tip: (out: THREE.Vector3) => {
      const s = hands.prop(bladeProp).sockets.tip!;
      s.updateWorldMatrix(true, false);
      return toWorld(out.setFromMatrixPosition(s.matrixWorld), out);
    },
  };
  const context = {
    player: scene.air ? { yaw: 0 } : nothing,
    render: { camera, viewCamera, scene: new THREE.Scene() }, time: { dt, playerDt: dt, realDt: dt },
    viewmodel: { execHands: hands }, weapons: { fitted: opts.mods },
  };
  const real: Record<string, unknown> = {
    approach: scene.approach,
    ctx: new Proxy(context, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : nothing) }),
    enemy, char, body, energy: false, lane: null, limb: null, katana,
    point: (p: VictimPoint, out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    topOf: (p: VictimPoint, out: THREE.Vector3) => topOf(char, p, out),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(strokeYaw(scene, enemy.yaw), d, out),
    toView,
    hand: (side: 'L' | 'R') => (side === 'L' ? hands.L : hands.R),
    prop: (id: PropId) => hands.prop(id),
  };
  const api = new Proxy(real, { get: (t, k) => (k in t ? t[k as string] : nothing) }) as unknown as SceneApi;

  hands.own(true);
  hands.setBladeProp(bladeProp);
  const hook = (name: string, run: () => void): void => {
    try {
      run();
    } catch (err) {
      const note = `hooks.${name} threw in the stand-in (${(err as Error).message}): played without it from there`;
      if (!notes.includes(note)) notes.push(note);
    }
  };
  hook('begin', () => scene.hooks?.begin?.(api));

  const _span: Span = { a: -1, b: -1, u: 0 };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  const _palm = new THREE.Vector3(), _fing = new THREE.Vector3(), _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
  const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
  const aim = { yaw: 0, pitch: 0 };
  const free = { yaw: 0, pitch: 0, delta: NaN };
  const _freeSpan: Span = { a: -1, b: -1, u: 0 };
  const cam = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const step = new THREE.Vector3();
  const aimPoint = new THREE.Vector3();

  /** A key's palm point and directions, view space (the core's `anchor`). */
  const anchor = (k: HandKey, at: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3): void => {
    v3(k.palm, palm);
    v3(k.fingers, fingers);
    if ('grip' in k.at) palmOf(hands.R.position, hands.R.quaternion, at);
    else if ('view' in k.at) v3(k.at.view, at);
    else {
      toView(victimPoint(char, k.at.on, k.at.off, _a), at);
      dirToView(bodyDir(enemy.yaw, k.palm, _a), palm);
      dirToView(bodyDir(enemy.yaw, k.fingers, _a), fingers);
    }
  };
  const handSide = (keys: readonly HandKey[], side: 'L' | 'R', t: number): void => {
    const h = side === 'R' ? hands.R : hands.L;
    if (keys.length === 0 || t > scene.length) {
      h.shown = false;
      return;
    }
    span(keys, t, _span);
    const a = keys[_span.a]!, b = keys[_span.b]!, u = _span.u;
    if (scene.smooth && _span.a !== _span.b) {
      // As the core's `smoothHand`: each number on one smooth curve through the keys either side and their neighbours.
      const s0 = segmentAt(keys, t);
      const P = [0, 1, 2, 3].map(j => keys[s0 - 1 + j]);
      const got = P.map(k => {
        if (!k) return null;
        const at = new THREE.Vector3(), palm = new THREE.Vector3(), fing = new THREE.Vector3();
        anchor(k, at, palm, fing);
        return [at, palm, fing] as const;
      });
      const c3 = (w: 0 | 1 | 2, c: 0 | 1 | 2): number =>
        smoothSegment(keys, s0, t, got[0]?.[w].getComponent(c) ?? NaN, got[1]![w].getComponent(c), got[2]![w].getComponent(c), got[3]?.[w].getComponent(c) ?? NaN);
      _pa.set(c3(0, 0), c3(0, 1), c3(0, 2));
      _c.set(c3(1, 0), c3(1, 1), c3(1, 2)).normalize();
      _d.set(c3(2, 0), c3(2, 1), c3(2, 2)).normalize();
      hands.setHand(side, _pa, _c, _d);
    } else {
      anchor(a, _pa, _palm, _fing);
      _c.copy(_palm);
      _d.copy(_fing);
      anchor(b, _pb, _palm, _fing);
      hands.setHand(side, _pa.lerp(_pb, u), _c.lerp(_palm, u).normalize(), _d.lerp(_fing, u).normalize());
    }
    for (let i = 0; i < h.pose.length; i++) h.pose[i] = a.pose[i]! + (b.pose[i]! - a.pose[i]!) * u;
    h.shown = true;
  };
  const wristFor = (k: HandKey, p: THREE.Vector3, q: THREE.Quaternion): boolean => {
    if ('grip' in k.at) {
      if (!hands.propShown(k.at.grip) || !hands.prop(k.at.grip).sockets[k.at.socket]) return false;
      hands.gripTarget(k.at.grip, k.at.socket, p, q);
      return true;
    }
    anchor(k, _pa, _palm, _fing);
    wristFrame(_pa, _palm, _fing, p, q);
    return true;
  };
  /** A hand keyed onto a prop's other grip goes there after the hook (the core's `gripHands`). */
  const gripHands = (t: number): void => {
    for (const side of ['L', 'R'] as const) {
      const keys = side === 'R' ? scene.right : scene.left;
      if (keys.length === 0 || t > scene.length) continue;
      span(keys, t, _span);
      const a = keys[_span.a]!, b = keys[_span.b]!, u = _span.u;
      if (!('grip' in a.at) && !('grip' in b.at)) continue;
      const h = side === 'R' ? hands.R : hands.L;
      if (!wristFor(a, _a, _qa) || !wristFor(b, _b, _qb)) continue;
      h.position.lerpVectors(_a, _b, u);
      h.quaternion.slerpQuaternions(_qa, _qb, u);
    }
  };

  const rows: ArmRow[] = [];
  const world: { tip: THREE.Vector3; base: THREE.Vector3; part: THREE.Vector3; edge: THREE.Vector3; flat: THREE.Vector3; dir: THREE.Vector3; q: THREE.Quaternion }[] = [];
  const palms: { R: THREE.Vector3; L: THREE.Vector3 }[] = [];
  const screen = (p: THREE.Vector3): [number, number, number] => [+(p.x / (-p.z * tan * ASPECT)).toFixed(3), +(p.y / (-p.z * tan)).toFixed(3), +(-p.z).toFixed(3)];
  const end = scene.length;
  const baseYaw = body === 'back' ? Math.PI : 0;
  const sideX = -(framing.side ?? 0);
  const glide = scene.air ? GLIDE_AIR : scene.takedown ? GLIDE_TAKEDOWN : GLIDE;
  const splitRagdoll = scene.ragdollAt !== undefined && scene.ragdollAt > scene.killAt;
  const stillAt = splitRagdoll ? scene.ragdollAt! : scene.killAt;
  let killed = false;
  let ragdolled = false;
  let prev = -1;
  for (let i = 0; ; i++) {
    const t = Math.min(i * dt, end);
    // Him: at `dist`, facing the player (or away for `back`), with `framing.side`, pull/lift/turn, still for the last ROOT_STILL before ragdoll handoff.
    const tv = stillAt - ROOT_STILL <= t && t <= stillAt ? stillAt - ROOT_STILL : t;
    let pull = 0, lift = 0, yaw = 0;
    if (scene.victim.length > 0 && !stage.ragdoll) {
      const first = scene.victim[0]!;
      if (tv < first.t) {
        const w = smoothstep(0, first.t, tv);
        pull = (first.pull ?? 0) * w;
        lift = (first.lift ?? 0) * w;
        yaw = (first.yaw ?? 0) * w;
      } else {
        span(scene.victim, tv, _span);
        const a = scene.victim[_span.a]!, b = scene.victim[_span.b]!, u = _span.u;
        if (scene.smooth) {
          pull = smoothAt(scene.victim, tv, k => k.pull ?? 0);
          lift = smoothAt(scene.victim, tv, k => k.lift ?? 0);
          yaw = smoothAt(scene.victim, tv, k => k.yaw ?? 0);
        } else {
          pull = (a.pull ?? 0) + ((b.pull ?? 0) - (a.pull ?? 0)) * u;
          lift = (a.lift ?? 0) + ((b.lift ?? 0) - (a.lift ?? 0)) * u;
          yaw = (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * u;
        }
      }
    }
    if (!ragdolled) {
      // The core's sum: his spot (moved `framing.side` across, turned away for `back`), `pull` along the way he faces, `lift` up, `yaw` on his own.
      const y0 = stage.yaw + baseYaw;
      const pullYaw = y0 + (scene.approach?.angle ?? 0);
      char.root.position.set(stage.pos.x + sideX + Math.sin(pullYaw) * pull, stage.pos.y + lift, stage.pos.z + Math.cos(pullYaw) * pull);
      char.root.rotation.set(0, y0 + yaw, 0);
      enemy.yaw = y0 + yaw;
      char.root.updateMatrixWorld(true);
      if (anim) {
        // As the core: his body's base shape with the key in force laid over it, set when the key changes.
        let ki = -1;
        for (let j = 0; j < scene.victim.length; j++) if (scene.victim[j]!.t <= t) ki = j;
        if (ki !== postureKey) {
          postureKey = ki;
          const key = ki >= 0 ? scene.victim[ki]! : null;
          anim.scriptPosture({ ...postureShape(body === 'kneel' ? 'kneel' : 'stand'), ...key?.shape }, key?.rate);
        }
        anim.update(t > prev ? t - Math.max(prev, 0) : dt, 0);
        char.root.updateMatrixWorld(true);
      }
    }
    // The look: the eye lowered by the framing and the keys, carried along the scene's steps (forward is -Z, right +X, from
    // the stand spot), aimed at the framing's point on him until ragdoll handoff (after it, at where that point was), and let
    // go as the core lets it go (`free`: the direction it had while `free` was last 0, the turn back followed frame to frame).
    const k = smoothstep(0, glide, t);
    cameraAt(scene, t, cam);
    stepsAt(scene, t, step);
    // As the core: the aim point found first (trailed by a scene's `follow`), the eye's height his by a key's `level`.
    if (!ragdolled) {
      victimPoint(char, framing.aim, undefined, _a);
      if (scene.follow && t > dt) aimPoint.lerp(_a, 1 - Math.exp(-dt / scene.follow));
      else aimPoint.copy(_a);
    }
    const lvl = levelAt(scene, t);
    const drop = framing.drop * (1 - riseAt(scene, t));
    const own = EYE - drop * k;
    eye.set(step.z, lvl > 0 ? own + (aimPoint.y - own) * lvl * k - cam.z * k : EYE - (drop + cam.z) * k, -step.x);
    if (!ragdolled || (scene.steps && scene.steps.length > 0)) {
      _a.subVectors(aimPoint, eye);
      aim.yaw = Math.atan2(-_a.x, -_a.z);
      aim.pitch = Math.atan2(_a.y, Math.hypot(_a.x, _a.z));
    }
    const f = freeAt(scene, t, _freeSpan);
    if (f <= 0) {
      free.yaw = aim.yaw;
      free.pitch = aim.pitch;
      free.delta = NaN;
    } else if (f >= 1) free.delta = NaN;
    else {
      const raw = wrapAngle(aim.yaw - free.yaw);
      free.delta = Number.isNaN(free.delta) ? raw : free.delta + wrapAngle(raw - free.delta);
    }
    const delta = Number.isNaN(free.delta) ? wrapAngle(aim.yaw - free.yaw) : free.delta;
    const lookYaw = free.yaw + delta * (1 - f);
    const lookPitch = free.pitch + (aim.pitch - free.pitch) * (1 - f);
    if (scene.air) eye.set(0, landingEye(1.4 + EYE, char.rig, t) - cam.z, framing.dist * lean(t));
    camera.position.copy(eye);
    const pitch = scene.air ? landingPitch(-1.2, cam.y, t) : lookPitch + cam.y;
    camera.rotation.set(pitch, (scene.air ? 0 : lookYaw) + cam.x, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    for (const p of scene.props) if (p.t > prev && p.t <= t) hands.setProp(p.prop, p.hand, p.show, p.socket);
    for (const c of scene.cues) if ('call' in c && c.t > prev && c.t <= t) hook('cue', () => scene.hooks?.cue?.(api, c.call));
    if (!killed && t >= scene.killAt) {
      killed = true;
      if (!splitRagdoll) {
        ragdolled = true;
        enemy.alive = false;
      }
      hook('killed', () => scene.hooks?.killed?.(api));
    }
    if (splitRagdoll && !ragdolled && t >= stillAt) {
      ragdolled = true;
      enemy.alive = false;
    }
    // As the core: inside a `turns` window a palm on the pommel slides round it.
    hands.slideOnEnds(inWindows(scene.turns, t));
    handSide(scene.right, 'R', t);
    handSide(scene.left, 'L', t);
    hook('frame', () => scene.hooks?.frame?.(api, t, dt));
    gripHands(t);
    hands.solve(t);

    // What the arms did.
    const hand = (side: 'L' | 'R'): HandRow => {
      const h = side === 'R' ? hands.R : hands.L;
      if (!h.shown) return { shown: false, wrist: 0, x: 0, y: 0, depth: 0, reach: 0, held: false };
      const p = palmOf(h.position, h.quaternion, new THREE.Vector3());
      const s = screen(p);
      return { shown: true, wrist: +wristOf(hands, side).toFixed(1), x: s[0], y: s[1], depth: s[2], reach: +p.length().toFixed(3), held: false };
    };
    const R = hand('R'), L = hand('L');
    palms.push({
      R: palmOf(hands.R.position, hands.R.quaternion, new THREE.Vector3()),
      L: palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3()),
    });
    const sleeve = (R.shown && inView(_a.copy(hands.endR), tan, ASPECT)) || (L.shown && inView(_a.copy(hands.endL), tan, ASPECT));
    let prop: ArmRow['prop'] = null;
    let w: (typeof world)[number] | null = null;
    for (const id of ['katana', 'claymore', 'knife', 'pistol', 'grenade', 'sheath', 'furrow'] as const) {
      if (!hands.propShown(id)) continue;
      const model = hands.prop(id);
      if (!model.root.visible) continue;
      model.root.updateMatrixWorld(true);
      const tipS = model.sockets.tip ?? model.sockets.muzzle;
      const baseS = model.sockets.guard;
      const partS = model.sockets.mono ?? tipS;
      if (!tipS) continue;
      const tip = new THREE.Vector3().setFromMatrixPosition(tipS.matrixWorld);
      const base = baseS ? new THREE.Vector3().setFromMatrixPosition(baseS.matrixWorld) : model.root.position.clone();
      const part = partS ? new THREE.Vector3().setFromMatrixPosition(partS.matrixWorld) : tip.clone();
      const q = (baseS ?? model.root).getWorldQuaternion(new THREE.Quaternion());
      prop = { id, base: screen(base), tip: screen(tip) };
      // In the world, so the look's own turn is not counted as the blade's travel (the katana: -Z the blade, -Y the edge).
      // A scene that carries the player (`steps`): from the eye, so the carry is not counted either (what the arms do; the
      // blade's travel in the world, the dash in it, is exec-measure's K5).
      const cq = camera.quaternion;
      const from = scene.air || (scene.steps && scene.steps.length > 0) ? eye : ZERO;
      w = {
        tip: toWorld(tip, new THREE.Vector3()).sub(from), base: toWorld(base, new THREE.Vector3()).sub(from), part: toWorld(part, new THREE.Vector3()).sub(from),
        edge: new THREE.Vector3(0, -1, 0).applyQuaternion(q).applyQuaternion(cq), flat: new THREE.Vector3(1, 0, 0).applyQuaternion(q).applyQuaternion(cq),
        dir: new THREE.Vector3().subVectors(tip, base).normalize().applyQuaternion(cq), q: q.clone(),
      };
      break;
    }
    world.push(w ?? { tip: new THREE.Vector3(NaN), base: new THREE.Vector3(NaN), part: new THREE.Vector3(NaN), edge: new THREE.Vector3(), flat: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion() });
    rows.push({ t: +t.toFixed(4), R, L, sleeve, prop, lead: null });
    prev = t;
    if (t >= end) break;
  }
  hook('end', () => scene.hooks?.end?.(api, false));
  hands.own(false);

  // Held: a palm slower than HELD_SPEED for HELD_SECS and more.
  for (const side of ['R', 'L'] as const) {
    let run = 0;
    for (let i = 1; i < rows.length; i++) {
      const slow = rows[i]![side].shown && rows[i - 1]![side].shown && palms[i]![side].distanceTo(palms[i - 1]![side]) / dt < HELD_SPEED;
      run = slow ? run + 1 : 0;
      if (run * dt >= HELD_SECS) for (let j = i - run + 1; j <= i; j++) rows[j]![side].held = true;
    }
  }

  // The cuts: what leads, how far the blade goes, the wrists in and round them.
  const cuts: CutReport[] = [];
  const has = (i: number): boolean => Number.isFinite(world[i]!.tip.x);
  for (const c of scene.cuts ?? []) cuts.push(cutOf(c, rows, world, has, dt));
  // The prop's turn about its own length, outside the scene's `turns`.
  let roll = 0;
  let sum = 0;
  for (let i = 1; i < rows.length; i++) {
    if (!has(i) || !has(i - 1)) continue;
    const t = rows[i]!.t;
    if ((scene.turns ?? []).some(x => t > x.from && rows[i - 1]!.t < x.to)) continue;
    sum += twistAbout(world[i - 1]!.q, world[i]!.q, new THREE.Vector3(0, 0, -1).applyQuaternion(world[i]!.q));
    roll = Math.max(roll, Math.abs(deg(sum)));
  }

  // Over the limits.
  const over: string[] = [];
  const blade = scene.blade === true;
  const atCutEnd = (t: number): boolean => (scene.cuts ?? []).some(c => (t >= c.from - BEFORE_CUT && t <= c.to + AFTER_CUT));
  const worst = { R: { wrist: 0, t: 0 }, L: { wrist: 0, t: 0 } };
  for (const side of ['R', 'L'] as const) {
    const name = side === 'R' ? 'right' : 'left';
    let held = { wrist: 0, t: 0 }, any = { wrist: 0, t: 0 }, cutEnd = { wrist: 0, t: 0 };
    for (const r of rows) {
      const h = r[side];
      if (!h.shown) continue;
      if (h.wrist > worst[side].wrist) worst[side] = { wrist: h.wrist, t: r.t };
      const big = blade && atCutEnd(r.t);
      if (big) {
        if (h.wrist > cutEnd.wrist) cutEnd = { wrist: h.wrist, t: r.t };
      } else if (h.held) {
        if (h.wrist > held.wrist) held = { wrist: h.wrist, t: r.t };
      } else if (h.wrist > any.wrist) any = { wrist: h.wrist, t: r.t };
    }
    const limitAny = blade ? WRIST_CUT_END : WRIST_ANY;
    if (held.wrist > WRIST_HELD) over.push(`${name} wrist ${held.wrist.toFixed(0)} degrees in a held pose at ${held.t.toFixed(2)} s (limit ${WRIST_HELD})`);
    if (any.wrist > limitAny) over.push(`${name} wrist ${any.wrist.toFixed(0)} degrees at ${any.t.toFixed(2)} s (limit ${limitAny} on any frame)`);
    if (cutEnd.wrist > WRIST_CUT_END) over.push(`${name} wrist ${cutEnd.wrist.toFixed(0)} degrees at ${cutEnd.t.toFixed(2)} s, at the end of a big cut (limit ${WRIST_CUT_END})`);
    const far = rows.find(r => r[side].shown && r[side].y > -1 && r[side].y < 0 && Math.abs(r[side].x) < 1 && r[side].reach > REACH + 0.067);
    if (far) over.push(`${name} palm ${far[side].reach.toFixed(2)} m from the eye on the screen at ${far.t.toFixed(2)} s (the reach is ${(REACH + 0.067).toFixed(2)} to the palm)`);
  }
  const seen = rows.filter(r => r.sleeve);
  if (seen.length > 0) over.push(`a sleeve's cut end is on the screen from ${seen[0]!.t.toFixed(2)} to ${seen[seen.length - 1]!.t.toFixed(2)} s`);
  for (const c of cuts) {
    if (c.lead > 15) over.push(`the ${c.kind} does not lead the cut ${c.from} to ${c.to}: ${c.lead.toFixed(0)} degrees off the travel (limit 15)`);
  }
  if (blade && roll > 5) over.push(`the blade turns ${roll.toFixed(0)} degrees about its own length outside the scene's turns (limit 5)`);

  // The rows at the scene's own times.
  const times = new Set<number>();
  for (const k of [...scene.left, ...scene.right, ...scene.camera, ...scene.victim, ...scene.props]) times.add(k.t);
  for (const c of scene.cuts ?? []) {
    times.add(c.from);
    times.add(c.to);
  }
  times.add(scene.killAt);
  if (scene.ragdollAt !== undefined) times.add(scene.ragdollAt);
  times.add(scene.drawAt);
  const keys = [...times].filter(t => t <= end).sort((a, b) => a - b).map(t => rows[Math.min(rows.length - 1, Math.round(t / dt))]!);
  const pose = stage.lie === null
    ? (body === 'kneel' ? `on his knees, ${framing.dist} m off` : `standing, ${framing.dist} m off`)
      + (posed ? ', posed by the scene\'s own keys through the animator' : '')
    : `lying ${LIE_TEXT[stage.lie]}, ${stage.laid
      ? `where he fell: across the view, head to the right, the floor under his ${scene.ground?.anchor ?? 'head'} ${framing.dist} m off`
      : `where the core puts a floored man: ${framing.dist} m off, head toward the player, then the scene's keys`}`;
  return { scene: scene.id, body, lie: stage.lie, pose, rows, keys, cuts, worst, roll: +roll.toFixed(1), over, notes };
}

function cutOf(
  c: CutWindow, rows: readonly ArmRow[],
  world: readonly { tip: THREE.Vector3; base: THREE.Vector3; part: THREE.Vector3; edge: THREE.Vector3; flat: THREE.Vector3; dir: THREE.Vector3 }[],
  has: (i: number) => boolean, dt: number,
): CutReport {
  const kind = c.thrust ? 'point' : c.flat ? 'flat' : 'edge';
  let lead = 0, tip = 0, hands = 0;
  const wr = { R: { during: 0, before: 0, after: 0 }, L: { during: 0, before: 0, after: 0 } };
  const v = new THREE.Vector3(), f = new THREE.Vector3();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    for (const side of ['R', 'L'] as const) {
      if (!r[side].shown) continue;
      const w = r[side].wrist;
      if (r.t >= c.from - BEFORE_CUT && r.t <= c.from) wr[side].before = Math.max(wr[side].before, w);
      else if (r.t > c.from && r.t < c.to) wr[side].during = Math.max(wr[side].during, w);
      else if (r.t >= c.to && r.t <= c.to + AFTER_CUT) wr[side].after = Math.max(wr[side].after, w);
    }
    if (r.t <= c.from || rows[i - 1]!.t >= c.to || !has(i) || !has(i - 1)) continue;
    tip += world[i]!.tip.distanceTo(world[i - 1]!.tip);
    hands += world[i]!.base.distanceTo(world[i - 1]!.base);
    v.subVectors(world[i]!.part, world[i - 1]!.part);
    if (v.length() / dt < 0.5) continue;
    v.normalize();
    const what = kind === 'point' ? 'dir' : kind === 'flat' ? 'flat' : 'edge';
    f.addVectors(world[i]![what], world[i - 1]![what]).normalize();
    let dot = f.dot(v);
    if (kind === 'flat') dot = Math.abs(dot);
    else if (c.backEdge) dot = -dot;
    const a = deg(Math.acos(Math.max(-1, Math.min(1, dot))));
    (rows[i] as ArmRow).lead = +a.toFixed(1);
    lead = Math.max(lead, a);
  }
  return { from: c.from, to: c.to, kind, lead: +lead.toFixed(1), tip: +tip.toFixed(2), hands: +hands.toFixed(2), R: wr.R, L: wr.L };
}

// ---------------------------------------------------------------------------------------------
// The report, in words
// ---------------------------------------------------------------------------------------------

const pad = (s: string, n: number): string => s.padEnd(n);
function handText(h: HandRow): string {
  if (!h.shown) return pad('not drawn', 34);
  const where = Math.abs(h.x) <= 1 && Math.abs(h.y) <= 1 ? 'on ' : 'off';
  return pad(`${h.wrist.toFixed(0).padStart(3)} deg${h.held ? ' held' : '     '}  ${where} (${h.x.toFixed(2)}, ${h.y.toFixed(2)}) ${h.depth.toFixed(2)} m`, 34);
}

/**
 * The report as text. The screen places are in half-screens: (0, 0) the middle, (1, 1) the top right corner, (-1, -1) the
 * bottom left; `on`/`off` says whether the palm is on the screen; the metres are how far in front of the eye.
 */
export function armText(r: ArmReport): string {
  const out: string[] = [];
  out.push(`ARM CHECK  ${r.scene}  on ${r.body}  (a stand-in Trooper; the real hands, arms and props)`);
  out.push(`The man: ${r.pose}.`);
  out.push('');
  out.push(r.over.length === 0 ? 'Nothing over the limits.' : `OVER THE LIMITS (${r.over.length}):`);
  for (const o of r.over) out.push(`  - ${o}`);
  for (const n of r.notes) out.push(`  note: ${n}`);
  out.push('');
  out.push(`Worst wrist: right ${r.worst.R.wrist.toFixed(0)} deg at ${r.worst.R.t.toFixed(2)} s, left ${r.worst.L.wrist.toFixed(0)} deg at ${r.worst.L.t.toFixed(2)} s.  Limits: ${WRIST_HELD} held, ${WRIST_ANY} on any frame (katana scenes: ${WRIST_CUT_END} at the ends of a big cut).`);
  if (r.roll > 0) out.push(`The prop turns ${r.roll} deg about its own length outside the scene's turns.`);
  for (const c of r.cuts) {
    out.push('');
    out.push(`CUT ${c.from} to ${c.to} s: the ${c.kind} leads within ${c.lead} deg (limit 15); the point travels ${c.tip} m, the hands ${c.hands} m.`);
    out.push(`  right wrist: ${c.R.before.toFixed(0)} at the top of the wind-up, ${c.R.during.toFixed(0)} in the cut, ${c.R.after.toFixed(0)} at the stop.`);
    out.push(`  left wrist:  ${c.L.before.toFixed(0)} at the top of the wind-up, ${c.L.during.toFixed(0)} in the cut, ${c.L.after.toFixed(0)} at the stop.`);
  }
  out.push('');
  out.push('AT EACH KEY TIME   (wrist, held or moving, on or off the screen, place in half-screens, metres ahead of the eye)');
  out.push(`${pad('  t', 8)}${pad('right hand', 34)}  ${pad('left hand', 34)}  the prop: base -> point`);
  for (const k of r.keys) {
    const prop = k.prop ? `${k.prop.id} (${k.prop.base[0].toFixed(2)}, ${k.prop.base[1].toFixed(2)}) -> (${k.prop.tip[0].toFixed(2)}, ${k.prop.tip[1].toFixed(2)})` : '';
    out.push(`${pad(`  ${k.t.toFixed(2)}`, 8)}${handText(k.R)}  ${handText(k.L)}  ${prop}${k.sleeve ? '  SLEEVE END ON SCREEN' : ''}`);
  }
  return out.join('\n');
}
