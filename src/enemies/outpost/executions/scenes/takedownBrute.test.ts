/**
 * Contract, geometry, gating, blade clipping, and timing checks for `takedownBrute` (2.40 s Brute-only rear knife takedown).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../../../audio/catalog';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import type { CharacterInstance } from '../../../../core/contracts';
import type { EnemyInstance } from '../../../../core/gameplay';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, checkScene, isTakedownId, type Cue, type PickFacts, type SceneApi } from '../scene';
import { BLADE_LEN, GUARD_Z } from './knife';
import takedownBrute, {
  DRAW,
  GAP_IN,
  GAP_IN_FINAL,
  GAP_WIND,
  GAP_WIND_FINAL,
  GLIDE_END,
  GRAB,
  HAM_COIL,
  HAM_COIL_GUARD,
  HAM_END,
  HAM_END_GUARD,
  HAM_HIT,
  HAM_WIND,
  KILL,
  KNEE_DROP,
  LENGTH,
  PULL_APEX_GUARD,
  PULL_END,
  PUSH_END,
  PUSH_START,
  RAGDOLL,
  S1_APEX,
  S1_APEX_GUARD,
  S1_IN,
  S1_OUT,
  S1_WIND,
  S2_APEX,
  S2_APEX_GUARD,
  S2_IN,
  S2_OUT,
  S2_WIND,
  S3_APEX,
  S3_APEX_GUARD,
  S3_IN,
  S3_OUT,
  S3_WIND,
  S4_APEX,
  S4_APEX_GUARD,
  S4_IN,
  S4_WIND,
  STAB4_OFF,
  TURNS,
  TWIST_DELTA_DEG,
  TWIST_END,
  TWIST_MID,
  TWIST_PEAK,
  TWIST_POST,
  TWIST_PRE,
  TWIST_START,
  bladeTwist,
  hamWeight,
  knifeBasis,
  neckGuardGap,
  neckWeight,
} from './takedownBrute';

const SOUNDS: ReadonlySet<string> = new Set(CATALOG.keys());

function facts(o: Partial<PickFacts> = {}): PickFacts {
  return {
    body: 'back', state: 'takedown', headWhole: true, armR: true, armL: true,
    lane: true, weapon: 'smg', type: 'brute', energy: false, armed: true, ...o,
  };
}

function makeFakeApi() {
  const rig = humanoidRig('brute', { scale: 1.22, bulk: 1.5, reach: 1.08 });
  const root = new THREE.Group();
  const bones: THREE.Object3D[] = [];
  for (const def of rig.bones) {
    const b = new THREE.Object3D();
    b.position.set(def.offset[0], def.offset[1], def.offset[2]);
    if (def.parent < 0) root.add(b);
    else bones[def.parent]!.add(b);
    bones.push(b);
  }
  root.updateMatrixWorld(true);
  const char = { root, bones, rig } as unknown as CharacterInstance;
  const enemy = { alive: true } as unknown as EnemyInstance;
  const bladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, BLADE_LEN));
  bladeMesh.position.set(0, 0, GUARD_Z - BLADE_LEN * 0.5);
  const prop = { root: new THREE.Group(), parts: new Map([['blade', bladeMesh]]), sockets: new Map() };
  const handL = { position: new THREE.Vector3(-0.2, -0.2, -0.45), quaternion: new THREE.Quaternion() };
  const handR = { position: new THREE.Vector3(0.2, -0.2, -0.45), quaternion: new THREE.Quaternion() };
  const eye = new THREE.Vector3(0, 1.5, -0.5);
  const viewCamera = new THREE.PerspectiveCamera(74, 16 / 9, 0.01, 20);
  const api = {
    ctx: { render: { camera: viewCamera, viewCamera } },
    enemy,
    char,
    body: 'back',
    point: (_p: unknown, out: THREE.Vector3) => out.set(0, 1.4, 0),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.set(w.x - eye.x, w.y - eye.y, -(w.z - eye.z)),
    hand: (side: 'L' | 'R') => (side === 'L' ? handL : handR),
    prop: () => prop,
    bodyDir: (d: readonly [number, number, number], out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
  } as unknown as SceneApi;
  return { api, handL, handR, bladeMesh, enemy };
}

describe('takedownBrute: contract, gating & beat structure', () => {
  it('passes checkScene with zero violations and fits MAX_LENGTH_LONG', () => {
    expect(checkScene(takedownBrute, SOUNDS)).toEqual([]);
    expect(takedownBrute.id).toBe('takedownBrute');
    expect(takedownBrute.takedown).toBe(true);
    expect(takedownBrute.long).toBe(true);
    expect(takedownBrute.bodies).toEqual(['back']);
    expect(takedownBrute.length).toBeCloseTo(LENGTH, 6);
    expect(takedownBrute.length).toBeLessThanOrEqual(MAX_LENGTH_LONG);
    expect(takedownBrute.killAt).toBeCloseTo(KILL, 6);
    expect(takedownBrute.ragdollAt).toBeCloseTo(RAGDOLL, 6);
    expect(takedownBrute.drawAt).toBeCloseTo(DRAW, 6);
    expect(takedownBrute.keepsGun).toBeUndefined();
    expect(isTakedownId('takedownBrute')).toBe(true);
    expect(takedownBrute.turns).toEqual(TURNS);
  });

  it('starts far enough behind to clear the Brute rear armor plate (~0.52 m) and has zero framing error at GLIDE_END', () => {
    const f = takedownBrute.framing.back!;
    expect(f.dist).toBeGreaterThanOrEqual(0.8);
    const glideCam = takedownBrute.camera.find(k => Math.abs(k.t - GLIDE_END) < 1e-6);
    expect(glideCam?.yaw ?? 0).toBe(0);
    expect(glideCam?.pitch ?? 0).toBe(0);
    const firstStep = takedownBrute.steps![0]!;
    expect(firstStep.t).toBeCloseTo(GLIDE_END, 6);
    expect(firstStep.fwd).toBe(0);
    expect(firstStep.right).toBe(0);
  });

  it('is offered strictly on Brutes (any weapon) and never on other archetypes', () => {
    expect(allowedScenes(SCENES, facts({ type: 'brute', weapon: 'smg' })).map(s => s.id)).toEqual(['takedownBrute']);
    expect(allowedScenes(SCENES, facts({ type: 'brute', weapon: 'sword' })).map(s => s.id)).toEqual(['takedownBrute']);
    for (const type of ['trooper', 'gunner', 'rocketeer', 'sniper', 'warden'] as const) {
      const ids = allowedScenes(SCENES, facts({ type })).map(s => s.id);
      expect(ids).not.toContain('takedownBrute');
      expect(ids.sort()).toEqual(['takedownSlit', 'takedownStab']);
    }
  });

  it('uses reverse-grip Shiv, stows both hands off-screen before drawAt, and covers hamstring + 4 distinct neck/skull wounds', () => {
    expect(takedownBrute.props[0]).toEqual({ t: 0.01, prop: 'knife', hand: 'R', show: true, socket: 'gripRrev' });
    for (const k of takedownBrute.right) expect(k.pose).toBe(HANDS.hilt);
    const lastL = takedownBrute.left[takedownBrute.left.length - 1]!;
    const lastR = takedownBrute.right[takedownBrute.right.length - 1]!;
    expect(lastL.t).toBeLessThanOrEqual(DRAW);
    expect(lastR.t).toBeLessThanOrEqual(DRAW);
    expect('view' in lastL.at && lastL.at.view[1]).toBeLessThan(-0.4);
    expect('view' in lastR.at && lastR.at.view[1]).toBeLessThan(-0.4);

    const marks = takedownBrute.cues.filter((c): c is Extract<Cue, { mark: unknown }> => 'mark' in c);
    expect(marks).toHaveLength(5);
    expect(marks[0]!.mark).toBe('kneeR');
    expect(marks[0]!.bone).toBe(HB.shinR);
    expect(marks[1]!.bone).toBe(HB.neck);
    expect(marks[2]!.bone).toBe(HB.neck);
    expect(marks[3]!.bone).toBe(HB.neck);
    expect(marks[4]!.bone).toBe(HB.head);
    // R neck (-X), L neck (+X), back of neck (0) are distinct entry offsets.
    expect(marks[1]!.entry!.off![0]).toBeLessThan(-0.05);
    expect(marks[2]!.entry!.off![0]).toBeGreaterThan(0.05);
    expect(marks[3]!.entry!.off![0]).toBe(0);
    for (const m of marks.slice(1)) expect(m.stab?.blade).toBe('knife');
  });

  it('buckles right leg on hamstring, drops onto both knees, and tilts head hard down/forward on final shove', () => {
    const buckle = takedownBrute.victim.find(k => k.t > HAM_END && k.t < KNEE_DROP)!;
    expect(buckle.shape.brace).toBe(1);
    expect(buckle.shape.drop).toBeGreaterThan(0.1);
    const kneel = takedownBrute.victim.find(k => Math.abs(k.t - KNEE_DROP) < 1e-6)!;
    expect(kneel.shape.kneel).toBe(1);
    expect(kneel.shape.drop).toBeGreaterThanOrEqual(0.25);
    const shove = takedownBrute.victim.find(k => Math.abs(k.t - PUSH_END) < 1e-6)!;
    expect(shove.shape.head).toBeGreaterThanOrEqual(0.6);
    expect(shove.shape.bend).toBeGreaterThanOrEqual(0.5);
    // Gentle dead-weight fall, no fling.
    expect(takedownBrute.kill!.fling).toBeUndefined();
    expect(takedownBrute.kill!.force).toBeLessThanOrEqual(10);
  });
});

describe('takedownBrute: orientation, gap profile & frame hook', () => {
  it('knifeBasis aligns -Z with bladeDir and -Y with edgeHint (proper right-handed rotation)', () => {
    const q = knifeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), 0, new THREE.Quaternion());
    const blade = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const edge = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
    expect(blade.distanceTo(new THREE.Vector3(0, -1, 0))).toBeLessThan(1e-5);
    expect(edge.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-5);
  });

  it('plunges cleanly across all 4 neck/skull beats and twists only inside TWIST_START..TWIST_END', () => {
    expect(neckGuardGap(S1_WIND)).toBeCloseTo(GAP_WIND, 4);
    expect(neckGuardGap(S1_IN)).toBeCloseTo(GAP_IN, 4);
    expect(neckGuardGap(S2_WIND)).toBeCloseTo(GAP_WIND, 4);
    expect(neckGuardGap(S2_IN)).toBeCloseTo(GAP_IN, 4);
    expect(neckGuardGap(S3_WIND)).toBeCloseTo(GAP_WIND, 4);
    expect(neckGuardGap(S3_IN)).toBeLessThan(0.02);
    expect(neckGuardGap(S4_WIND)).toBeCloseTo(GAP_WIND_FINAL, 4);
    expect(neckGuardGap(S4_IN)).toBeCloseTo(GAP_IN_FINAL, 4);
    expect(neckGuardGap(PULL_END)).toBeGreaterThan(0.2);

    expect(TWIST_DELTA_DEG).toBeGreaterThan(70);
    expect(bladeTwist(S1_IN)).toBe(TWIST_PRE);
    expect(bladeTwist(TWIST_START)).toBe(TWIST_PRE);
    expect(bladeTwist(TWIST_MID)).toBeCloseTo(TWIST_PEAK, 4);
    expect(bladeTwist(TWIST_END)).toBe(TWIST_POST);
    expect(bladeTwist(PULL_END)).toBe(TWIST_POST);
    // Both twist and slash-to-stab reorientation stay strictly inside `TURNS`.
    expect(HAM_END).toBeLessThanOrEqual(TURNS[0]!.from);
    expect(TURNS[0]!.to).toBeGreaterThanOrEqual(GRAB);
    expect(TURNS[1]!.from).toBeLessThan(TWIST_START);
    expect(TURNS[1]!.to).toBeGreaterThan(TWIST_END);
    expect(hamWeight(HAM_HIT)).toBeCloseTo(1, 5);
    expect(hamWeight(GRAB)).toBe(0);
    expect(neckWeight(HAM_HIT)).toBe(0);
    expect(neckWeight(S4_IN)).toBeCloseTo(1, 5);
  });

  it('runs begin/frame/end across the full 2.40 s without NaN, keeps hands within reach, and restores blade at end', () => {
    const f = makeFakeApi();
    takedownBrute.hooks!.begin!(f.api);
    for (let i = 0; i <= 144; i++) {
      const t = (i / 144) * LENGTH;
      f.handL.position.set(-0.22, -0.18, -0.45);
      f.handR.position.set(0.18, -0.18, -0.45);
      takedownBrute.hooks!.frame!(f.api, t, 1 / 60);
      expect(Number.isFinite(f.handR.position.x)).toBe(true);
      expect(Number.isFinite(f.handR.position.y)).toBe(true);
      expect(Number.isFinite(f.handR.position.z)).toBe(true);
      if (t >= HAM_WIND && t <= PULL_END) {
        expect(f.handR.position.length()).toBeLessThanOrEqual(0.651);
        expect(f.handL.position.length()).toBeLessThanOrEqual(0.651);
      }
      if (t === S1_OUT || t === S2_OUT || t === S3_OUT) {
        expect(Number.isFinite(f.bladeMesh.scale.z)).toBe(true);
      }
    }
    takedownBrute.hooks!.end!(f.api, false);
    expect(f.bladeMesh.scale.z).toBeCloseTo(1, 5);
  });

  it('loads real force with visible anticipation holds, full blade clearance, and wide screen-space travel (1440x900 @ fov 74)', () => {
    const tanV = Math.tan((74 * Math.PI) / 360);
    const aspect = 1440 / 900;
    const across = (p: readonly [number, number, number]) => 50 + (p[0] / (-p[2] * tanV * aspect)) * 50;
    const down = (p: readonly [number, number, number]) => 50 - (p[1] / (-p[2] * tanV)) * 50;

    // Anticipation pauses before each strike.
    expect(HAM_WIND - HAM_COIL).toBeGreaterThanOrEqual(0.035);
    expect(S1_WIND - S1_APEX).toBeGreaterThanOrEqual(0.035);
    expect(S2_WIND - S2_APEX).toBeGreaterThanOrEqual(0.035);
    expect(S3_WIND - S3_APEX).toBeGreaterThanOrEqual(0.035);
    expect(S4_WIND - S4_APEX).toBeGreaterThanOrEqual(0.06);

    // Every wind-up clears the entire 17.6 cm blade well above skin (no tiny poking).
    expect(GAP_WIND).toBeGreaterThan(BLADE_LEN + 0.1);
    expect(GAP_WIND_FINAL).toBeGreaterThan(GAP_WIND);

    // Hamstring sweeps across roughly half the screen width.
    expect(across(HAM_END_GUARD) - across(HAM_COIL_GUARD)).toBeGreaterThanOrEqual(45);

    // All 4 stab apexes raise the guard high into the upper third while staying safely forward of the near plane.
    for (const g of [S1_APEX_GUARD, S2_APEX_GUARD, S3_APEX_GUARD, S4_APEX_GUARD]) {
      expect(down(g)).toBeLessThanOrEqual(30);
      expect(down(g)).toBeGreaterThanOrEqual(12);
      expect(g[2]).toBeLessThanOrEqual(-0.34);
    }
    // Final skull stab raises highest of all 4 and targets the center-back of his skull (above low neck base).
    expect(down(S4_APEX_GUARD)).toBeLessThan(down(S3_APEX_GUARD));
    expect(down(S4_APEX_GUARD)).toBeLessThan(down(S1_APEX_GUARD));
    expect(down(S4_APEX_GUARD)).toBeLessThan(down(S2_APEX_GUARD));
    expect(down(PULL_APEX_GUARD)).toBeLessThanOrEqual(28);
    expect(STAB4_OFF[1]).toBeGreaterThan(0);
    expect(STAB4_OFF[2]).toBeLessThanOrEqual(-0.12);

    // Bone-seat hit-stop, dramatic forward head lever, >= 90 deg wrench twist, and layered bone-cracking audio.
    expect(PUSH_START - S4_IN).toBeGreaterThanOrEqual(0.035);
    const windPose = takedownBrute.victim.find(k => Math.abs(k.t - S4_WIND) < 1e-6)!;
    const leverPose = takedownBrute.victim.find(k => Math.abs(k.t - PUSH_END) < 1e-6)!;
    expect(leverPose.shape.head! - windPose.shape.head!).toBeGreaterThanOrEqual(1.3);
    expect(TWIST_DELTA_DEG).toBeGreaterThanOrEqual(90);

    const soundIds = takedownBrute.cues
      .filter((c): c is Extract<Cue, { sound: string }> => 'sound' in c && c.t >= KILL && c.t <= PULL_END)
      .map(c => c.sound);
    expect(soundIds).toEqual(expect.arrayContaining([
      'exec_skull_puncture',
      'exec_head_strain',
      'exec_chop_break',
      'exec_neck_snap',
      'bone_crack',
      'exec_elbow_snap',
      'skull_fragments',
      'exec_knife_twist',
      'katana_exec_stab_twist',
      'exec_knife_rip',
    ]));
  });
});
