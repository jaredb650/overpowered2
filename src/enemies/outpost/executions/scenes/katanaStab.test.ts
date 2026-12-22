/**
 * The stab and twist (scenes/katanaStab.ts, katana plan section 7.1): contract, times and sounds, pure pose maths
 * (monotone plunge through exact contact, upright blade, 90 deg CW twist in place, skin clip, real sword length), real
 * arms across all three lying poses on `downed` and `floor` plus Warden/Sniper, steel vs energy hooks, and full runs on
 * the real Outpost (including cancelling with no kill and no reward when a blast throws a downed ragdoll away before 0.41).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { katanaProp } from '../../../../weapons/viewmodels/models/sword';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import { Executions, isSound } from '../index';
import { armCheck, LIES } from '../armCheck';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { checkScene, type PickFacts, type SceneApi } from '../scene';
import stab, {
  BURIED_H, CALL_SOUNDS, CLEAR, CONTACT, DIST, DRAW, DROP, EDGE0_DEG, ENTER, FLICK_FROM, FLICK_TO, FLICK_WHOOSH, HIDE,
  KILL, LEFT_OFF, LENGTH, LOWER_FROM, MARK, PLUNGE, PULL_END, PULL_H, RIP, SHOW, SPRAY, START_H, TIP_ALONG, TOP_H,
  TWIST_FROM, TWIST_RAD, TWIST_TO, WIND, computeStabPose, plungeY, stabPose,
} from './katanaStab';
import { SHAKE_CALL, SWING_PEAK } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------------------------
// Contract, timings, registry, sounds
// ---------------------------------------------------------------------------------------------

describe('katanaStab: contract, timings, pool and sounds', () => {
  it('is registered as a real blade ground scene for downed and floor with sword only', () => {
    expect(SCENES.find(s => s.id === 'katanaStab')).toBe(stab);
    expect(stab.placeholder).toBeFalsy();
    expect(stab.bodies).toEqual(['downed', 'floor']);
    expect(stab.weapons).toEqual(['sword']);
    expect(stab.blade).toBe(true);
    expect(stab.ground).toEqual({ anchor: 'core' });
    expect(stab.fov).toBe(76);
    expect(stab.framing.downed).toEqual({ dist: DIST, aim: 'core', drop: DROP });
    expect(stab.framing.floor).toEqual({ dist: DIST, aim: 'core', drop: DROP });
  });

  it('passes checkScene with zero errors (K22)', () => {
    expect(checkScene(stab, sounds)).toEqual([]);
  });

  it('keeps the approved beat sheet times, cuts, turns and kill spec (K1, K4, K16)', () => {
    expect(SHOW).toBe(0.18);
    expect(WIND).toBe(0.31);
    expect(PLUNGE).toBe(0.36);
    expect(PLUNGE - WIND).toBeGreaterThanOrEqual(0.03);
    expect(PLUNGE - WIND).toBeLessThanOrEqual(0.08);
    expect(ENTER).toBe(0.41);
    expect(CONTACT).toBe(0.42);
    expect(MARK).toBe(0.43);
    expect(KILL).toBe(0.44);
    expect(KILL - PLUNGE).toBeGreaterThanOrEqual(0.05);
    expect(KILL - PLUNGE).toBeLessThanOrEqual(0.10 + 1e-9);
    expect(TWIST_FROM).toBe(0.61);
    expect(SPRAY).toBe(0.69);
    expect(TWIST_TO).toBe(0.75);
    expect(RIP).toBe(0.87);
    expect(CLEAR).toBe(0.99);
    expect(LEFT_OFF).toBe(0.775);
    expect(PULL_END).toBe(1.02);
    expect(FLICK_FROM).toBeGreaterThanOrEqual(PULL_END);
    expect(FLICK_TO).toBe(1.195);
    expect(LOWER_FROM).toBeGreaterThanOrEqual(FLICK_TO);
    expect(HIDE).toBeLessThan(DRAW);
    expect(DRAW).toBe(1.36);
    expect(LENGTH).toBe(1.51);
    expect(stab.levelOutAt).toBe(PULL_END);
    expect(KILL).toBeLessThan(TWIST_FROM);
    expect(TWIST_TO).toBeLessThan(LEFT_OFF);
    expect(LEFT_OFF).toBeLessThan(RIP);
    expect(stab.killAt).toBe(KILL);
    expect(stab.drawAt).toBe(DRAW);
    expect(stab.length).toBe(LENGTH);
    expect(stab.cuts).toEqual([{ from: PLUNGE, to: KILL, thrust: true, tip: 0.40 }]);
    expect(stab.turns).toEqual([{ from: TWIST_FROM, to: LEFT_OFF }]);
    expect(stab.contact).toEqual({ t: CONTACT, at: 'core', prop: 'katana', socket: 'tip' });
    expect(stab.kill).toEqual({ type: 'slash', region: 'chest', at: 'core', dir: [0, -1, 0], force: 3, over: 100 });
    expect(stab.kill!.slice).toBeUndefined();
    // No slow-motion stand-in FOV punch.
    expect(stab.cues.some(c => 'fov' in c)).toBe(false);
    // Victim keys: flare 0 on every key.
    for (const k of stab.victim) expect(k.shape.flare).toBe(0);
  });

  it('uses only valid catalog sound ids on every cue and call cue (K21)', () => {
    for (const c of stab.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    // The plunge's thrust (the katana's stab swing) peaks as the tip goes into his chest at ENTER, the energy swing beside it.
    const swing = stab.cues.find(c => 'sound' in c && c.sound === 'katana_stab');
    expect(swing?.t).toBe(+(ENTER - SWING_PEAK.katana_stab).toFixed(3));
    expect(stab.cues.some(c => 'call' in c && c.call === SHAKE_CALL.energySwing && c.t === swing?.t)).toBe(true);
    // Time order.
    for (let i = 1; i < stab.cues.length; i++) expect(stab.cues[i]!.t).toBeGreaterThanOrEqual(stab.cues[i - 1]!.t);
  });

  it('is picked for downed and floor when holding the katana, and never allowed with other weapons', () => {
    for (const body of ['downed', 'floor'] as const) {
      const swordFacts: PickFacts = { body, state: body, headWhole: true, armR: true, armL: true, lane: true, weapon: 'sword', type: 'trooper' };
      const swordAllowed = allowedScenes(SCENES, swordFacts);
      expect(swordAllowed.some(s => s.id === 'katanaStab')).toBe(true);
      expect(pickScene(swordAllowed, swordFacts, ['katanaReversal'])?.id).toBe('katanaStab');
      expect(pickScene(swordAllowed, swordFacts, ['katanaStab'])?.id).toBe('katanaReversal');

      const gunFacts: PickFacts = { ...swordFacts, weapon: 'smg' };
      expect(allowedScenes(SCENES, gunFacts).some(s => s.id === 'katanaStab')).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Pure blade pose maths and real sword model chord
// ---------------------------------------------------------------------------------------------

describe('katanaStab: pure pose maths (9.4, K4, K5, K7, K12)', () => {
  it('TIP_ALONG matches the real sword model guard-to-tip distance within 2 mm', () => {
    const g = globalThis as { document?: unknown };
    const hadDoc = g.document !== undefined;
    if (!hadDoc) {
      g.document = { createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
    }
    try {
      const mat = new THREE.MeshStandardMaterial();
      const kit = new Kit({
        hard: mat, glass: mat, decal: mat, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
        glow: (c: number) => new THREE.MeshBasicMaterial({ color: c }),
      } as unknown as VmMaterials);
      const sword = katanaProp(kit).model;
      sword.root.updateMatrixWorld(true);
      const guard = new THREE.Vector3().setFromMatrixPosition(sword.sockets.guard!.matrixWorld);
      const tip = new THREE.Vector3().setFromMatrixPosition(sword.sockets.tip!.matrixWorld);
      expect(Math.abs(guard.distanceTo(tip) - TIP_ALONG)).toBeLessThan(0.002);
    } finally {
      if (!hadDoc) delete g.document;
    }
  });

  it('plungeY is strictly monotone decreasing from rest, hits y1 exactly at CONTACT, and reaches y2 at KILL', () => {
    const y0 = 1.21, y1 = 1.01, y2 = 0.53;
    expect(plungeY(PLUNGE, y0, y1, y2)).toBe(y0);
    expect(plungeY(CONTACT, y0, y1, y2)).toBeCloseTo(y1, 9);
    expect(plungeY(KILL, y0, y1, y2)).toBe(y2);
    let prev = y0;
    for (let t = PLUNGE + 0.001; t <= KILL + 1e-9; t += 0.001) {
      const cur = plungeY(t, y0, y1, y2);
      expect(cur).toBeLessThanOrEqual(prev + 1e-12);
      prev = cur;
    }
  });

  it('finishes the plunge before rotating, turns 90 degrees at fixed depth, then withdraws without turning', () => {
    const H = V(0, 0.25, 0);
    const coreY = 0.14;
    const fwd = V(0, 0, -1);
    const right = V(1, 0, 0);
    const down = V(0, -1, 0);
    const p = stabPose();

    // Upright within 8 deg (exact 0 deg) from WIND through PULL_END.
    for (let t = WIND; t < PULL_END - 1e-6; t += 0.005) {
      computeStabPose(p, t, H, coreY, fwd, right);
      expect(deg(p.dir.angleTo(down))).toBeLessThan(8);
      expect(Math.abs(p.dir.dot(p.edge))).toBeLessThan(1e-6);
    }

    // Plunge travel >= 0.40 m, exact tip on coreY at CONTACT.
    const gTop = computeStabPose(stabPose(), PLUNGE, H, coreY, fwd, right).guard.y;
    const gBuried = computeStabPose(stabPose(), KILL, H, coreY, fwd, right).guard.y;
    expect(gTop - gBuried).toBeGreaterThanOrEqual(0.40);
    const gContact = computeStabPose(stabPose(), CONTACT, H, coreY, fwd, right).guard.y;
    expect(Math.abs((gContact - TIP_ALONG) - coreY)).toBeLessThan(0.005);

    // Twist 90 deg CW with a stationary guard.
    const startTwist = computeStabPose(stabPose(), TWIST_FROM, H, coreY, fwd, right);
    const g0 = startTwist.guard.clone();
    const e0 = startTwist.edge.clone();
    for (let t = TWIST_FROM; t <= RIP; t += 0.005) {
      computeStabPose(p, t, H, coreY, fwd, right);
      expect(p.guard.distanceTo(g0)).toBeLessThan(1e-6);
      expect(p.clip).toBeCloseTo(BURIED_H, 6);
    }
    const endTwist = computeStabPose(stabPose(), TWIST_TO - 1e-6, H, coreY, fwd, right);
    expect(deg(e0.angleTo(endTwist.edge))).toBeCloseTo(deg(TWIST_RAD), 2);
    for (let t = PLUNGE; t < TWIST_FROM; t += 0.005) {
      expect(computeStabPose(p, t, H, coreY, fwd, right).edge.distanceTo(e0)).toBeLessThan(1e-6);
    }
    let last = g0.y;
    for (let t = RIP + 0.005; t < PULL_END; t += 0.005) {
      computeStabPose(p, t, H, coreY, fwd, right);
      expect(p.edge.distanceTo(endTwist.edge)).toBeLessThan(1e-6);
      expect(p.guard.y).toBeGreaterThan(last);
      last = p.guard.y;
    }
    // Clockwise seen from above: e0 x e1 points DOWN (y < 0).
    expect(new THREE.Vector3().crossVectors(e0, endTwist.edge).y).toBeLessThan(-0.99);

    // Clip only while the tip is inside.
    expect(computeStabPose(p, 0.33, H, coreY, fwd, right).clip).toBeNull();
    for (const t of [0.42, 0.44, TWIST_FROM, SPRAY, TWIST_TO, RIP]) {
      computeStabPose(p, t, H, coreY, fwd, right);
      expect(p.clip, `clipped at ${t}`).not.toBeNull();
      expect(p.guard.y - p.clip!).toBeCloseTo(H.y, 4);
    }
    expect(computeStabPose(p, PULL_END, H, coreY, fwd, right).clip).toBeNull();
    // Sanity bounds on exported geometry constants.
    expect(START_H).toBeLessThan(TOP_H);
    expect(PULL_H).toBeGreaterThan(BURIED_H);
    expect(EDGE0_DEG).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Real arm-check across all three lying poses on downed & floor, plus Warden and Sniper
// ---------------------------------------------------------------------------------------------

describe('katanaStab: real armCheck across all lying poses and body sizes (K8, K9, K18)', () => {
  for (const body of ['downed', 'floor'] as const) {
    for (const lie of LIES) {
      it(`${body} lying on ${lie}: nothing over limits, wrists <= 25 deg, point leads <= 1 deg`, () => {
        const r = armCheck(stab, body, { lie });
        expect(r.over).toEqual([]);
        expect(r.worst.R.wrist).toBeLessThanOrEqual(25);
        expect(r.worst.L.wrist).toBeLessThanOrEqual(25);
        expect(r.cuts).toHaveLength(1);
        expect(r.cuts[0]!.lead).toBeLessThanOrEqual(1);
        expect(r.roll).toBeLessThanOrEqual(5);
      });
    }
  }

  for (const type of ['warden', 'sniper'] as const) {
    it(`${type} downed on back: nothing over limits`, () => {
      const r = armCheck(stab, 'downed', { type, lie: 'back' });
      expect(r.over).toEqual([]);
      expect(r.roll).toBeLessThanOrEqual(5);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Hooks: steel vs energy blade (K20)
// ---------------------------------------------------------------------------------------------

function fakeApi(energy: boolean) {
  const calls: string[] = [];
  const cam = new THREE.PerspectiveCamera(76, 1.6, 0.05, 50);
  cam.position.set(0, 1.37, 0.45);
  cam.lookAt(0, 0.15, 0);
  cam.updateMatrixWorld(true);
  const viewCam = new THREE.PerspectiveCamera(76, 1.6, 0.05, 50);
  viewCam.updateMatrixWorld(true);
  const h = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const api = {
    energy,
    body: 'downed',
    enemy: { alive: true },
    char: {},
    ctx: {
      render: { camera: cam, viewCamera: viewCam },
      fx: {
        bloodStab: () => calls.push('fx.bloodStab'),
        bloodHit: () => calls.push('fx.bloodHit'),
        bloodJet: () => calls.push('fx.bloodJet'),
        bloodDrip: () => calls.push('fx.bloodDrip'),
        sparks: () => calls.push('fx.sparks'),
        embers: () => calls.push('fx.embers'),
      },
      gore: {
        wound: (_c: unknown, d?: { vaporize?: boolean; stab?: { blade: string; through?: boolean } }) =>
          calls.push(`gore.wound:${Boolean(d?.vaporize)}:${d?.stab?.blade ?? 'none'}:${Boolean(d?.stab?.through)}`),
        bleedWound: (_c: unknown, _b: unknown, _p: unknown, tier: number) => calls.push(`gore.bleedWound:${tier}`),
      },
      audio: {
        play: (id: string) => calls.push(`sound:${id}`),
      },
    },
    topOf: (_p: string, out: THREE.Vector3) => out.set(0, 0.25, 0),
    point: (_p: string, out: THREE.Vector3) => out.set(0, 0.14, 0),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    hand: () => h,
    flick: (len: number) => calls.push(`flick:${len}`),
    burstStabPlates: () => { calls.push('burstStabPlates'); return 0; },
    katana: {
      pose: () => calls.push('katana.pose'),
      poseOn: () => calls.push('katana.poseOn'),
      clip: (m: number | null) => calls.push(`clip:${m === null ? 'null' : 'on'}`),
      trail: (on: boolean) => calls.push(`trail:${on}`),
      blood: (a: number) => calls.push(`blood:${a}`),
      beam: (a: number) => calls.push(`beam:${a}`),
      tip: (out: THREE.Vector3) => out.set(0, 0.3, 0),
    },
  } as unknown as SceneApi;
  return { api, calls };
}

describe('katanaStab: hooks for steel vs energy blade (K20)', () => {
  const allCues = [
    'stab:trailOn', 'stab:enter', 'stab:mark', 'stab:impact', 'stab:trailOff', 'stab:twist',
    'stab:spray', 'stab:rip', 'stab:clear', 'stab:whoosh', 'stab:flick', 'stab:off',
  ];

  it('steel: plate burst, through stab wound, bloodHit, bloodJet, arterial bleedWound tier 3, bloodDrip, flick(1.0), bloodied then cleaned', () => {
    const f = fakeApi(false);
    stab.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const c of allCues) stab.hooks!.cue!(f.api, c);
    stab.hooks!.killed!(f.api);
    expect(f.calls).toContain('trail:true');
    expect(f.calls).toContain('trail:false');
    expect(f.calls).toContain('burstStabPlates');
    expect(f.calls).toContain('gore.wound:false:katana:true');
    expect(stab.cues).toContainEqual({ t: ENTER, call: 'stab:enter' });
    expect(f.calls.filter(c => c === 'fx.bloodStab')).toHaveLength(2);
    expect(f.calls).toContain('fx.bloodHit');
    expect(f.calls).toContain('fx.bloodJet');
    expect(f.calls).toContain('gore.bleedWound:3');
    expect(f.calls).toContain('fx.bloodDrip');
    expect(f.calls).toContain('flick:1');
    expect(f.calls).toContain('blood:0');
    expect(f.calls).toContain('blood:1');
    expect(f.calls).toContain('sound:katana_slice_kill');
    expect(f.calls).toContain('sound:katana_twist_full');
    expect(f.calls).toContain('sound:flesh_slosh');
    expect(f.calls).toContain('sound:blood_spray_short');
    expect(f.calls).toContain('sound:katana_stab_rip');
    expect(f.calls).toContain('sound:katana_exec_blood_shake');
    expect(f.calls).not.toContain('beam:0');
  });

  it('energy blade: seared through-stab wound, sparks, embers, katana_energy_sear, beam(0), katana_energy_off, zero blood and zero wet sounds', () => {
    const f = fakeApi(true);
    stab.hooks!.begin!(f.api);
    f.calls.length = 0;
    for (const c of allCues) stab.hooks!.cue!(f.api, c);
    expect(f.calls).toContain('burstStabPlates');
    expect(f.calls).toContain('gore.wound:true:katana:true');
    expect(f.calls).toContain('fx.sparks');
    expect(f.calls).toContain('fx.embers');
    expect(f.calls).toContain('sound:katana_energy_sear');
    expect(f.calls).toContain('sound:katana_energy_swing');
    expect(f.calls).toContain('sound:katana_energy_off');
    expect(f.calls).toContain('beam:0');
    expect(f.calls).toContain('flick:1');
    const forbidden = [
      'gore.wound:false:katana:true', 'fx.bloodStab', 'fx.bloodHit', 'fx.bloodJet', 'fx.bloodDrip',
      'sound:katana_slice_kill', 'sound:katana_twist_full', 'sound:flesh_slosh',
      'sound:blood_spray_short', 'sound:katana_stab_rip', 'sound:katana_exec_blood_shake',
    ];
    for (const bad of forbidden) expect(f.calls, bad).not.toContain(bad);
    expect(f.calls.some(c => c.startsWith('gore.bleedWound'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Real Outpost integration: downed ragdoll, floor scripted, energy vaporize, blast cancel before 0.41 (9.4)
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  const anim = {
    state: 'idle', prone: false, posture: 'none',
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(),
    holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(),
    setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(), reset: vi.fn(), step: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
    setShape: vi.fn(), setPose: vi.fn(),
  } as unknown as CharacterInstance;
}

function game(energy: boolean) {
  let goreDowned = false;
  let goreLanded = true;
  let blockLos = false;
  const giveBack = vi.fn(() => true);
  const flickLine = vi.fn();
  const bleedWound = vi.fn();
  const gore = {
    wound: vi.fn(() => false),
    headPellets: vi.fn(() => 1),
    sever: vi.fn(() => null),
    knockdown: vi.fn(() => false),
    downed: vi.fn(() => (goreDowned ? { standing: false, led: false, landed: goreLanded, groundY: 0 } : null)),
    handedBack: vi.fn(() => null),
    rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(),
    slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(),
    owns: () => false, fling: vi.fn(() => true), giveBack, pinned: () => false,
    flickLine, bleedWound,
  };
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
      if (d.y >= -1e-4) return null;
      const t = o.y / -d.y;
      return t <= max ? { distance: t, point: new THREE.Vector3(o.x + d.x * t, 0, o.z + d.z * t), normal: new THREE.Vector3(0, 1, 0) } : null;
    },
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (blockLos && d.y > -0.95) {
        out.distance = Math.min(0.4, max * 0.5);
        out.point.copy(o).addScaledVector(d, out.distance);
        return true;
      }
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false,
    sweepCapsule: () => null,
    radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
  });
  const record = (name: string) => new Proxy({}, { get: (_t, call) => (...a: unknown[]) => { log.push({ what: `${name}.${String(call)}(${a.filter(x => typeof x !== 'object').join(',')})`, t: ctx.time.playerElapsed - started }); } });
  (ctx as { fx: unknown }).fx = record('fx');
  (ctx as { camera: unknown }).camera = record('camera');
  const player = {
    position: new THREE.Vector3(0, 0, 5.5),
    eye: new THREE.Vector3(0, 1.62, 5.5),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, -0.58, -0.81).normalize(),
    yaw: 0, pitch: -0.62,
    health: 40, maxHealth: 100, armor: 20, armorCap: 200,
    alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const props: string[] = [];
  const katana: string[] = [];
  let shown = false;
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripRrev: socketStub, pommelL: socketStub }, parts: {} };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, hand: string, show: boolean, socket?: string) => {
      if (id === 'katana' && show !== shown) props.push(`${id}:${hand}:${show}:${socket ?? ''}`);
      if (id === 'katana') shown = show;
    },
    placeProp: vi.fn(), gripTarget: vi.fn(), slideOnEnds: vi.fn(), setHand: vi.fn(), solve: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : undefined),
    setKatana: (o: { energy: boolean }) => katana.push(`energy:${o.energy}`),
    clipBlade: (m: number | null) => { if (m !== null) katana.push('clip'); },
    trail: (on: boolean) => katana.push(`trail:${on}`),
    bladeBlood: (a: number) => katana.push(`blood:${a}`),
    beam: (a: number) => katana.push(`beam:${a}`),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  const setHolstered = vi.fn((on: boolean) => { log.push({ what: `holster:${on}`, t: ctx.time.playerElapsed - started }); });
  (ctx as { weapons: unknown }).weapons = { current: 'sword', fitted: new Set(energy ? ['swordEnergy'] : []), setHolstered, meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  // The game offers the katana's scenes only with registry KATANA_EXECUTIONS on; this test plays its own scene either way.
  x.scenes = SCENES;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = (mode: 'floored' | 'goreDown') => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.e.center.set(0, 0.25, 4);
    s.e.yaw = 0.77;
    s.e.char.root.position.set(0, 0, 4);
    s.e.char.root.rotation.y = 0.77;
    s.e.char.bones[HB.hips]!.position.set(0, 0.16, 0);
    s.e.char.bones[HB.hips]!.rotation.x = 1.4;
    s.e.char.root.updateMatrixWorld(true);
    if (mode === 'floored') {
      s.injuries.floored = true;
    } else {
      goreDowned = true;
      s.e.health = Math.round(s.e.maxHealth * 0.5);
    }
    return s;
  };
  return {
    ctx, o, x, player, hands, props, katana, log, gore, giveBack, flickLine, bleedWound, frame, run, man,
    setGoreLanded: (v: boolean) => { goreLanded = v; },
    setBlockLos: (v: boolean) => { blockLos = v; },
    markStart: () => { started = ctx.time.playerElapsed; },
    now: () => ctx.time.playerElapsed - started,
  };
}

describe('katanaStab on the real Outpost (downed, floor, steel, energy, and blast cancel)', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const mode of ['goreDown', 'floored'] as const) {
    for (const energy of [false, true]) {
      it(`${mode}, ${energy ? 'energy' : 'steel'}: plays end-to-end, kills at 0.44, flicks 1.0 m, no slow motion, untouchable`, () => {
        const g = game(energy);
        const s = g.man(mode);
        g.run(0.25);
        expect(g.x.focused).toBe(s);
        const savedPos = s.e.position.clone();
        const savedRootPos = s.e.char.root.position.clone();
        const savedYaw = s.e.yaw;

        const kills: { t: number; k: KillEvent }[] = [];
        const ends: number[] = [];
        let hurt = 0;
        g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
        g.ctx.events.on('execution:end', () => ends.push(g.now()));
        g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
        const scale = g.ctx.time.scale;

        g.markStart();
        g.x.force = 'katanaStab';
        g.x.hold.begin();
        expect(g.x.metrics.id).toBe('katanaStab');
        expect(g.x.metrics.body).toBe(mode === 'goreDown' ? 'downed' : 'floor');

        for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
          g.player.takeDamage({ amount: 10 });
          g.frame();
          expect(g.ctx.time.scale).toBe(scale);
        }

        expect(hurt).toBe(0);
        if (mode === 'goreDown') {
          expect(g.giveBack).not.toHaveBeenCalled();
          expect((s.e.char.anim as unknown as { setPosture: ReturnType<typeof vi.fn> }).setPosture).not.toHaveBeenCalled();
          expect((s.e.char.anim as unknown as { blendFrom: ReturnType<typeof vi.fn> }).blendFrom).not.toHaveBeenCalled();
          expect(s.e.position.distanceTo(savedPos)).toBeLessThan(1e-5);
          expect(s.e.char.root.position.distanceTo(savedRootPos)).toBeLessThan(1e-5);
          expect(s.e.yaw).toBeCloseTo(savedYaw, 6);
        }

        expect(kills).toHaveLength(1);
        expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
        expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
        expect(kills[0]!.k.damage.source).toBe('execute_katanaStab');
        expect(kills[0]!.k.damage.type).toBe('slash');
        expect(kills[0]!.k.damage.region).toBe('chest');
        expect(kills[0]!.k.damage.vaporize === true).toBe(energy);

        expect(g.props).toEqual(['katana:R:true:gripRrev', 'katana:R:false:']);
        expect(g.katana).toContain(`energy:${energy}`);
        expect(g.katana).toContain('clip');
        expect(g.katana).toContain('trail:true');
        expect(g.katana).toContain('trail:false');

        if (energy) {
          expect(g.katana).not.toContain('blood:1');
          expect(g.katana).toContain('beam:0');
          expect(g.bleedWound).not.toHaveBeenCalled();
        } else {
          expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
          expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
          expect(g.bleedWound).toHaveBeenCalledTimes(1);
        }

        expect(g.flickLine).toHaveBeenCalledTimes(1);
        const flickCall = g.flickLine.mock.calls[0]!;
        expect(flickCall[2]).toBe(1.0);
        expect(flickCall[3]).toBe(energy ? 'scorch' : 'blood');

        expect(ends).toHaveLength(1);
        expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
        expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
        expect(g.player.parked).toBe(false);
        expect(g.player.health).toBeGreaterThan(40);
      });
    }
  }

  it('thrown away by a blast before 0.41: cancels cleanly with no kill, no reward, and player freed (9.4)', () => {
    for (const cause of ['displaced', 'airborne', 'occluded'] as const) {
      const g = game(false);
      const s = g.man('goreDown');
      const kills: KillEvent[] = [];
      const ends: boolean[] = [];
      g.ctx.events.on('enemy:killed', k => kills.push(k));
      g.ctx.events.on('execution:end', e => ends.push(e.aborted));

      g.markStart();
      expect(g.x.startOn(s, 'katanaStab')).toBe(true);
      // Run to 0.30 s (well before ENTER 0.41 and KILL 0.44).
      g.run(0.30);
      expect(g.x.active).toBe(true);
      expect(s.e.alive).toBe(true);

      if (cause === 'displaced') {
        s.e.char.root.position.set(3.5, 0, 4);
        s.e.char.root.updateMatrixWorld(true);
      } else if (cause === 'airborne') {
        g.setGoreLanded(false);
      } else {
        g.setBlockLos(true);
      }

      g.run(0.4);
      expect(g.x.active).toBe(false);
      expect(g.player.parked).toBe(false);
      expect(s.e.alive).toBe(true);
      expect(s.executing).toBeNull();
      expect(s.e.damageFilter).toBeNull();
      expect(kills).toHaveLength(0);
      expect(g.x.metrics.kills).toBe(0);
      expect(g.bleedWound).not.toHaveBeenCalled();
      expect(g.flickLine).not.toHaveBeenCalled();
      expect(g.player.health).toBe(40);
      expect(g.player.armor).toBe(20);
      expect(ends).toEqual([true]);
    }
  });
});
