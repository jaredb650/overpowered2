/**
 * Contract, geometry, gating, blade clipping, and timing checks for `takedownBrute` (2.40 s Brute-only rear knife takedown).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CATALOG } from '../../../../audio/catalog';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import type { CharacterInstance } from '../../../../core/contracts';
import type { EnemyInstance } from '../../../../core/gameplay';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH_LONG, checkScene, victimPoint, isTakedownId, type Cue, type PickFacts, type SceneApi } from '../scene';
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
  RAPID,
  FIRST_APEX,
  FIRST_APEX_GUARD,
  FIRST_IN,
  FIRST_OUT,
  FIRST_WIND,
  FINAL_APEX,
  FINAL_APEX_GUARD,
  FINAL_IN,
  FINAL_WIND,
  FINAL_OFF,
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
      expect(ids.sort()).toEqual(['takedownBack', 'takedownSlit', 'takedownStab']);
    }
  });

  it('uses reverse-grip Shiv, stows both hands off-screen before drawAt, and marks the sweep, three quick hits and the finish', () => {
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
    expect(marks.slice(1, 4).map(c => c.bone)).toEqual([HB.neck, HB.neck, HB.neck]);
    expect(marks.slice(1, 4).map(c => c.t)).toEqual(RAPID.map(r => r.hit));
    expect(marks[4]!.bone).toBe(HB.head);
    expect(marks[1]!.entry!.off![0]).toBeLessThan(-0.05);
    expect(marks[4]!.entry!.off![0]).toBe(0);
    for (const m of marks.slice(1)) expect(m.stab?.blade).toBe('knife');
  });

  it('opens and bleeds each contact, then sprays from the moving wound as the hand clears it', () => {
    const { api } = makeFakeApi();
    const openPatch = vi.fn(), bleedWound = vi.fn(), bloodHit = vi.fn(), bloodJet = vi.fn();
    Object.assign(api.char, { openPatch });
    Object.assign(api.ctx, { gore: { bleedWound }, fx: { bloodHit, bloodJet } });
    const marks = takedownBrute.cues.filter((c): c is Extract<Cue, { mark: unknown }> => 'mark' in c);
    const calls = takedownBrute.cues.filter((c): c is Extract<Cue, { call: string }> => 'call' in c);
    expect(calls).toHaveLength(2 * marks.length);
    marks.forEach(({ bone, entry, t }, i) => {
      const open = calls[2 * i]!, spray = calls[2 * i + 1]!;
      expect(Math.abs(open.t - t)).toBeLessThan(0.012);
      const point = () => victimPoint(api.char, entry!.at, entry!.off, new THREE.Vector3());
      takedownBrute.hooks!.cue!(api, open.call);
      expect(openPatch.mock.calls[i]!.slice(0, 2)).toEqual([bone, point()]);
      expect(bleedWound.mock.calls[i]!.slice(1, 4)).toEqual([bone, point(), 3]);
      expect(bloodHit.mock.calls[i]![0]).toEqual(point());
      api.char.root.position.x += 0.1;
      takedownBrute.hooks!.cue!(api, spray.call);
      expect(bloodJet.mock.calls[i]![0]).toEqual(point());
    });
    expect(new Set(bleedWound.mock.calls.map(c => c[4].zone)).size).toBe(5);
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

  it('clears each rapid strike before the next one and twists only inside TWIST_START..TWIST_END', () => {
    expect(neckGuardGap(FIRST_WIND)).toBeCloseTo(GAP_WIND, 4);
    for (const [i, { hit, off }] of RAPID.entries()) {
      expect(neckGuardGap(hit)).toBeCloseTo(GAP_IN, 4);
      const next = RAPID[i + 1];
      if (next) {
        expect(next.hit - hit).toBeLessThan(0.2);
        expect(neckGuardGap((hit + next.hit) / 2)).toBeGreaterThan(BLADE_LEN);
        expect(new THREE.Vector3(...off).distanceTo(new THREE.Vector3(...next.off))).toBeGreaterThan(0.07);
      }
    }
    expect(FINAL_IN - RAPID[2].hit).toBeGreaterThan(0.23);
    expect(neckGuardGap(FINAL_WIND)).toBeCloseTo(GAP_WIND_FINAL, 4);
    expect(neckGuardGap(FINAL_IN)).toBeCloseTo(GAP_IN_FINAL, 4);
    expect(neckGuardGap(PULL_END)).toBeGreaterThan(0.2);

    expect(TWIST_DELTA_DEG).toBeGreaterThan(70);
    expect(bladeTwist(FIRST_IN)).toBe(TWIST_PRE);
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
    expect(neckWeight(FINAL_IN)).toBeCloseTo(1, 5);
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
      if (t >= FIRST_WIND && t <= FIRST_OUT) {
        expect(Number.isFinite(f.bladeMesh.scale.z)).toBe(true);
      }
    }
    takedownBrute.hooks!.end!(f.api, false);
    expect(f.bladeMesh.scale.z).toBeCloseTo(1, 5);
  });

  it('advances continuously from the sweep through the final shove', () => {
    const steps = takedownBrute.steps!.filter(k => k.t <= PUSH_END);
    expect(steps.at(-1)?.t).toBe(PUSH_END);
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]!.fwd).toBeGreaterThan(steps[i - 1]!.fwd);
    }
  });

  it('loads real force with visible anticipation holds, full blade clearance, and wide screen-space travel (1440x900 @ fov 74)', () => {
    const tanV = Math.tan((74 * Math.PI) / 360);
    const aspect = 1440 / 900;
    const across = (p: readonly [number, number, number]) => 50 + (p[0] / (-p[2] * tanV * aspect)) * 50;
    const down = (p: readonly [number, number, number]) => 50 - (p[1] / (-p[2] * tanV)) * 50;

    // Anticipation pauses before each strike.
    expect(HAM_WIND - HAM_COIL).toBeGreaterThanOrEqual(0.035);
    expect(FIRST_WIND - FIRST_APEX).toBeGreaterThanOrEqual(0.035);
    expect(FINAL_WIND - FINAL_APEX).toBeGreaterThanOrEqual(0.06);

    // Every wind-up clears the entire 17.6 cm blade well above skin (no tiny poking).
    expect(GAP_WIND).toBeGreaterThan(BLADE_LEN + 0.1);
    expect(GAP_WIND_FINAL).toBeGreaterThan(GAP_WIND);

    // Hamstring sweeps across roughly half the screen width.
    expect(across(HAM_END_GUARD) - across(HAM_COIL_GUARD)).toBeGreaterThanOrEqual(45);

    // Both apexes raise the guard high into the upper third while staying safely forward of the near plane.
    for (const g of [FIRST_APEX_GUARD, FINAL_APEX_GUARD]) {
      expect(down(g)).toBeLessThanOrEqual(30);
      expect(down(g)).toBeGreaterThanOrEqual(12);
      expect(g[2]).toBeLessThanOrEqual(-0.34);
    }
    // Final skull stab raises highest and targets the center-back of his skull (above low neck base).
    expect(down(FINAL_APEX_GUARD)).toBeLessThan(down(FIRST_APEX_GUARD));
    expect(down(PULL_APEX_GUARD)).toBeLessThanOrEqual(28);
    expect(FINAL_OFF[1]).toBeGreaterThan(0);
    expect(FINAL_OFF[2]).toBeLessThanOrEqual(-0.12);

    // Bone-seat hit-stop, dramatic forward head lever, >= 90 deg wrench twist, and layered bone-cracking audio.
    expect(PUSH_START - FINAL_IN).toBeGreaterThanOrEqual(0.035);
    const windPose = takedownBrute.victim.find(k => Math.abs(k.t - FINAL_WIND) < 1e-6)!;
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
