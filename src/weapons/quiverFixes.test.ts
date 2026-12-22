/**
 * The Quiver mods' review fixes (2026-12-02): Spotter paint (a caller's damage record left alone, enemy and vehicle uids kept
 * apart, a boss's capped instakill, the co-op resend rule), one motor push a frame, the tandem jet and walls, warheads that end
 * by a near miss or by running out of time, the SAM's air blast for aircraft only, helix salvos (no MIRV split, a Braid once
 * a salvo, the same total whatever the pod, the four-tube corners), the Loiter motor indoors, the Delayed fuse's hold on a
 * pooled body and its push on the living, a co-op watcher's copy of the fuse, and a MIRV split with the pool full.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import type { EnemyId, ExplosionSpec, MissileTarget, ModId, ProjectileSpec } from '../core/gameplay';
import { makeCtx } from '../sandbox/harness';
import { EnemyManager } from '../enemies/EnemyManager';
import type { Enemy } from '../enemies/Enemy';
import { TUNING, WEAPONS } from './data';
import { QUIVER_MODS, WARHEAD, MOTOR, HELIX_END, airborne, helixShare, isEnemyTarget, type QuiverRound } from './quiverMods';
import {
  QPHASE, braidFirst, noteFuseDeath, resetBraids, resetFuseDeaths, samAirTarget, tandemJetLength,
} from './quiverRounds';
import {
  SPOT_ENEMY, SPOT_VEHICLE, isSpotted, spottedAmount, spotterMark, spotterMarkUid, spotterMultiplier, spotterReset,
} from './quiverSpotter';
import { makeRange, type Range } from './testkit';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function round(over: Partial<QuiverRound> = {}): QuiverRound {
  return { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false, ...over };
}

/** A lone Quiver round flying straight from `from` along `dir`, as `Weapons.fireMissile` launches one. */
function launch(r: Range, q: Partial<QuiverRound>, from: THREE.Vector3, dir: THREE.Vector3, over: Partial<ProjectileSpec> = {}): void {
  r.combat.spawnProjectile({
    origin: from.clone(), velocity: dir.clone().normalize().multiplyScalar(over.topSpeed ?? 40), kind: 'rocket', team: 'player',
    damage: 110, source: 'quiver', turnRate: 0.0001, accel: 0, topSpeed: 40, size: 0.6, quiver: round(q),
    explosion: { radius: 3.5, damage: 90, kind: 'rocket' }, ...over,
  });
}

function equip(r: Range, mods: readonly ModId[]): void {
  r.weapons.setLoadout(['quiver'], { mods, exclusiveMods: true });
}

/** Every blast `Combat.explode` is asked for, by source, with its damage. */
function blasts(r: Range): { source: string; damage: number }[] {
  const out: { source: string; damage: number }[] = [];
  const explode = r.combat.explode.bind(r.combat);
  r.combat.explode = ((at: THREE.Vector3, spec: ExplosionSpec) => {
    out.push({ source: spec.source, damage: spec.damage });
    return explode(at, spec);
  }) as typeof r.combat.explode;
  return out;
}

beforeEach(() => {
  spotterReset();
  resetBraids();
  resetFuseDeaths();
});

// ---------------------------------------------------------------------------------------------
// Spotter paint
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), setHurt: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  return { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn() } as unknown as CharacterInstance;
}

function enemies() {
  const player = { position: v(0, 0, 0), eye: v(0, 1.6, 0), velocity: v(0, 0, 0), forward: v(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0 };
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null), knockdown: vi.fn(() => false), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false,
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, x = 0): Enemy => {
    const e = manager.spawn(id, v(x, 0, -6))!;
    e.dist = 6;
    e.inView = true;
    return e;
  };
  return { ctx, manager, spawn };
}

const hit = (amount: number): DamageInfo => ({
  amount, type: 'bullet', point: v(0.1, 1.2, -5.8), dir: v(0, 0, -1), force: 4, source: 'rivet', region: 'chest', bone: B.chest,
});

describe('Spotter paint', () => {
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.999));
  afterEach(() => vi.restoreAllMocks());

  it('lands 25% harder but leaves the caller\'s damage record as it was, so a reused record never compounds', () => {
    const { ctx, manager, spawn } = enemies();
    const painted = spawn('brute');
    const plain = spawn('brute', 3);
    spotterMark(painted, ctx.time.elapsed);
    expect(spotterMultiplier(painted, ctx.time.elapsed)).toBeCloseTo(1.25);
    // Chain Storm, the orbital burn and the nuke hand the same record to hit after hit.
    const record = hit(40);
    const before = { painted: painted.health, plain: plain.health };
    for (let i = 0; i < 3; i++) {
      manager.applyDamage(painted, record);
      expect(record.amount).toBe(40);
      manager.applyDamage(plain, record);
      expect(record.amount).toBe(40);
    }
    const tookPainted = before.painted - painted.health;
    const tookPlain = before.plain - plain.health;
    expect(tookPlain).toBeGreaterThan(0);
    expect(tookPainted / tookPlain).toBeCloseTo(1.25, 2);
  });

  it('never raises a boss\'s capped instakill, and never carries a boss hit past the cap', () => {
    const cap = TUNING.autocannon.bossDamage;
    expect(spottedAmount(cap, 1.25, true)).toBe(cap);
    expect(spottedAmount(cap * 2, 1.25, true)).toBe(cap * 2);
    expect(spottedAmount(800, 1.25, true)).toBe(cap);
    expect(spottedAmount(100, 1.25, true)).toBe(125);
    expect(spottedAmount(cap, 1.25, false)).toBe(cap * 1.25);
    expect(spottedAmount(100, 1, true)).toBe(100);
  });

  it('keeps an enemy\'s uid and a vehicle\'s apart: both count from 1', () => {
    const man = { uid: 5, center: v(0, 1.2, -10), alive: true, char: {} } as unknown as MissileTarget;
    const tank = { uid: 5, center: v(4, 1.5, -20), alive: true, paintRadius: 3, def: { kind: 'tank' } } as unknown as MissileTarget;
    expect(isEnemyTarget(man)).toBe(true);
    expect(isEnemyTarget(tank)).toBe(false);
    spotterMark(tank, 0);
    expect(isSpotted(tank, 1)).toBe(true);
    expect(isSpotted(man, 1)).toBe(false);
    spotterReset();
    spotterMark(man, 0);
    expect(isSpotted(man, 1)).toBe(true);
    expect(isSpotted(tank, 1)).toBe(false);
    // Marked by number alone (a teammate's word before the target is here): the kind still has to match.
    spotterReset();
    const ctx = { enemies: { alive: [], vehicles: { paintable: (out: MissileTarget[]) => { out.length = 0; return 0; } } } } as unknown as Ctx;
    spotterMarkUid(ctx, 5, 0, SPOT_VEHICLE);
    expect(spotterMultiplier({ uid: 5 }, 1, SPOT_VEHICLE)).toBeCloseTo(1.25);
    expect(spotterMultiplier({ uid: 5 }, 1, SPOT_ENEMY)).toBe(1);
  });

  it('a teammate\'s vehicle mark finds the vehicle in the paintable list, not the enemy with the same number', () => {
    const man = { uid: 9, center: v(0, 1.2, -10), alive: true, char: {} } as unknown as MissileTarget;
    const jet = { uid: 9, center: v(0, 80, -200), alive: true, paintRadius: 8, kind: 'raptor' } as unknown as MissileTarget;
    const ctx = { enemies: { alive: [man], vehicles: { paintable: (out: MissileTarget[]) => { out.length = 0; out.push(jet); return 1; } } } } as unknown as Ctx;
    expect(spotterMarkUid(ctx, 9, 0, SPOT_VEHICLE)).toBe(true);
    expect(isSpotted(jet, 1)).toBe(true);
    expect(isSpotted(man, 1)).toBe(false);
    spotterReset();
    spotterMarkUid(ctx, 9, 0, SPOT_ENEMY);
    expect(isSpotted(man, 1)).toBe(true);
    expect(isSpotted(jet, 1)).toBe(false);
  });

  it('tells the others of a new mark, and of a re-mark only when their copy is about to run out', () => {
    const spotted = vi.fn();
    const ctx = { coop: { world: { spotted } } } as unknown as Ctx;
    const man = { uid: 3, center: v(0, 1.2, -10), alive: true, char: {} } as unknown as MissileTarget;
    const hull = { uid: 4, center: v(0, 1.2, -10), alive: true } as unknown as MissileTarget;
    spotterMark(man, 0, ctx);
    expect(spotted).toHaveBeenCalledTimes(1);
    expect(spotted).toHaveBeenLastCalledWith(3, false);
    // A held micro pod re-marks him every 0.085 s: nothing more is sent while their copy has time left.
    for (let t = 0.085; t < 3.4; t += 0.085) spotterMark(man, t, ctx);
    expect(spotted).toHaveBeenCalledTimes(1);
    spotterMark(man, 3.6, ctx);
    expect(spotted).toHaveBeenCalledTimes(2);
    spotterMark(man, 3.7, ctx);
    expect(spotted).toHaveBeenCalledTimes(2);
    spotterMark(hull, 3.7, ctx);
    expect(spotted).toHaveBeenLastCalledWith(4, true);
  });
});

// ---------------------------------------------------------------------------------------------
// Flight
// ---------------------------------------------------------------------------------------------

/** Seconds a lone round takes from launch to `top` m/s at 60 fps. */
async function timeToTop(q: Partial<QuiverRound> | null, launchSpeed: number, accel: number, top: number): Promise<number> {
  const r = await makeRange();
  r.combat.spawnProjectile({
    origin: v(0, 30, 0), velocity: v(0, 0, -launchSpeed), kind: 'rocket', team: 'player', damage: 110, source: 'quiver',
    turnRate: 3.6, steerDelay: 0.14, accel, topSpeed: top, size: 0.6, lifetime: 5, quiver: q ? round(q) : undefined,
    explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
  });
  const p = r.combat.projectiles.active[0]!;
  let t = 0;
  while (p.velocity.length() < top - 1e-3 && t < 3) {
    r.run(1 / 60);
    t += 1 / 60;
  }
  return t;
}

describe('the motor pushes once a frame, whatever steers the round', () => {
  it('a plain missile, a modded one and a SAM reach top speed when their acceleration says', async () => {
    const t = TUNING.quiver;
    const expected = (t.topSpeed - t.launchSpeed) / t.accel;
    const plain = await timeToTop(null, t.launchSpeed, t.accel, t.topSpeed);
    const tandem = await timeToTop({ warhead: WARHEAD.tandem }, t.launchSpeed, t.accel, t.topSpeed);
    const cluster = await timeToTop({ warhead: WARHEAD.cluster, motor: MOTOR.top }, t.launchSpeed, t.accel, t.topSpeed);
    for (const got of [plain, tandem, cluster]) expect(Math.abs(got - expected)).toBeLessThanOrEqual(1 / 60 + 1e-6);
    const S = QUIVER_MODS.sam;
    const sam = await timeToTop({ sam: true }, S.launchSpeed, S.accel, S.topSpeed);
    expect(Math.abs(sam - (S.topSpeed - S.launchSpeed) / S.accel)).toBeLessThanOrEqual(1 / 60 + 1e-6);
  });

  it('a Loiter round under a low ceiling flies on as a plain missile; in the open it climbs', async () => {
    const indoors = await makeRange();
    indoors.physics.addStaticBox(v(0, 4, -10), v(30, 0.25, 30), null, 'concrete');
    indoors.physics.flushQueries();
    launch(indoors, { motor: MOTOR.loiter }, v(0, 1.4, -1), v(0, 0, -1));
    expect(indoors.combat.projectiles.active[0]!.quiver.phase).toBe(QPHASE.normal);
    const open = await makeRange();
    launch(open, { motor: MOTOR.loiter }, v(0, 1.4, -1), v(0, 0, -1));
    expect(open.combat.projectiles.active[0]!.quiver.phase).toBe(QPHASE.climb);
  });
});

// ---------------------------------------------------------------------------------------------
// Tandem jet and walls
// ---------------------------------------------------------------------------------------------

describe('the tandem jet stops at walls', () => {
  it('measures to the first wall, through one no thicker than the pierce, and never through a thick one', async () => {
    const r = await makeRange();
    r.wall(-10, 0.5);
    r.wall(-30, 3, 'concrete', 0, 10);
    const o = v(0, 1, -6);
    const line = v(0, 0, -1);
    const far = { far: -1 };
    expect(tandemJetLength(r.ctx, o, line, 13, 0, null, far)).toBeCloseTo(4, 2);
    expect(far.far).toBe(-1);
    // Overcharged: through the 0.5 m wall (far face 4.5 m out) and on to the end of its reach.
    expect(tandemJetLength(r.ctx, o, line, 13, QUIVER_MODS.tandem.wall, null, far)).toBeCloseTo(13, 2);
    expect(far.far).toBeCloseTo(4.5, 2);
    // A 3 m wall has no far face within 1.2 m: no pierce.
    const o2 = v(0, 1, -26);
    expect(tandemJetLength(r.ctx, o2, line, 13, QUIVER_MODS.tandem.wall, null, far)).toBeCloseTo(4, 2);
    expect(far.far).toBe(-1);
    // Struck on the wall's face itself.
    expect(tandemJetLength(r.ctx, v(0, 1, -10), line, 13, 0, 0, far)).toBe(0);
  });

  it('does not reach a body behind a wall; overcharged it goes through a thin one into him, never a thick one', async () => {
    for (const [thick, charge, through] of [[0.5, 0, false], [0.5, 1, true], [2, 1, false]] as const) {
      const r = await makeRange();
      r.wall(-10, thick);
      const d = r.enemies.add(0, -10 - thick - 1.4, 5000);
      launch(r, { warhead: WARHEAD.tandem, charge }, v(0, 1, -3), v(0, 0, -1));
      r.run(0.6);
      const jet = d.hits.filter(h => h.source === 'quiver_tandem' && h.type === 'bullet');
      expect(jet.length > 0, `${thick} m wall, charge ${charge}`).toBe(through);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Warheads that end without a square hit
// ---------------------------------------------------------------------------------------------

describe('a near miss and a round out of time go off as their warhead', () => {
  it('a tandem round passing a body goes off as a jet at him, not a plain blast', async () => {
    const r = await makeRange();
    const seen = blasts(r);
    const d = r.enemies.add(0.9, -14, 5000);
    launch(r, { warhead: WARHEAD.tandem }, v(0, 1.2, -2), v(0, 0, -1));
    r.run(0.6);
    expect(seen.some(b => b.source === 'quiver_tandem')).toBe(true);
    expect(seen.some(b => b.source === 'quiver')).toBe(false);
    expect(d.hits.some(h => h.source === 'quiver_tandem' && h.type === 'bullet')).toBe(true);
  });

  it('a Delayed fuse passing beside its body lodges in him and burns, then blows', async () => {
    const r = await makeRange();
    const d = r.enemies.add(0.9, -14, 5000);
    launch(r, { warhead: WARHEAD.fuse }, v(0, 1.2, -2), v(0, 0, -1));
    r.run(0.45);
    const p = r.combat.projectiles.active[0];
    expect(p?.quiver.phase).toBe(QPHASE.lodged);
    expect(d.hits.some(h => h.source === 'quiver_fuse_impact')).toBe(true);
    r.run(1.2);
    expect(d.hits.some(h => h.source === 'quiver_fuse' && h.type === 'explosive')).toBe(true);
  });

  it('a tandem round whose time runs out goes off as a jet', async () => {
    const r = await makeRange();
    const seen = blasts(r);
    launch(r, { warhead: WARHEAD.tandem }, v(0, 5, -2), v(0, 0, -1), { lifetime: 0.3 });
    r.run(0.5);
    expect(r.combat.projectiles.active.length).toBe(0);
    expect(seen.map(b => b.source)).toEqual(['quiver_tandem']);
  });
});

// ---------------------------------------------------------------------------------------------
// Helix salvos
// ---------------------------------------------------------------------------------------------

describe('helix salvos', () => {
  it('a Braid goes off once a salvo, from whichever missile ends first, even when the lead runs out early', async () => {
    for (const killLead of [false, true]) {
      const r = await makeRange();
      equip(r, ['quiverBraid']);
      const seen = blasts(r);
      r.player.forward.copy(v(0, 0, -1));
      r.wall(-25, 1);
      r.input.simulate('aim', true);
      r.run(1 / 60);
      r.input.simulate('aim', false);
      const flying = r.combat.projectiles.active.filter(p => p.quiver.round.helix === HELIX_END.braid);
      expect(flying.length).toBe(4);
      if (killLead) flying.sort((a, b) => a.serial - b.serial)[0]!.life = 0.05;
      r.run(1.5);
      expect(seen.filter(b => b.source === 'quiver_braid').length, `lead out early: ${killLead}`).toBe(1);
      expect(seen.find(b => b.source === 'quiver_braid')!.damage).toBeCloseTo(QUIVER_MODS.braid.damage * 4);
    }
    // The registry by itself: once per salvo and side, and a round with no salvo number always goes.
    expect(braidFirst(77, false)).toBe(true);
    expect(braidFirst(77, false)).toBe(false);
    expect(braidFirst(77, true)).toBe(true);
    expect(braidFirst(0, false)).toBe(true);
    expect(braidFirst(0, false)).toBe(true);
  });

  it('a Braid salvo hits as hard from the micro pod and the six-tube pod as from the plain four tubes', async () => {
    const totals: number[] = [];
    for (const mods of [['quiverBraid'], ['quiverBraid', 'quiverMicro'], ['quiverBraid', 'quiverSix']] as ModId[][]) {
      const r = await makeRange();
      equip(r, mods);
      const seen = blasts(r);
      r.player.forward.copy(v(0, 0, -1));
      r.wall(-25, 1);
      r.input.simulate('aim', true);
      r.run(1 / 60);
      r.input.simulate('aim', false);
      r.run(1.5);
      totals.push(seen.filter(b => b.source === 'quiver_braid').reduce((n, b) => n + b.damage, 0));
    }
    expect(totals[0]).toBeCloseTo(QUIVER_MODS.braid.damage * 4);
    expect(totals[1]).toBeCloseTo(totals[0]!);
    expect(totals[2]).toBeCloseTo(totals[0]!);
    expect(helixShare({ pod: 'micro' })).toBe(0.5);
    expect(helixShare({ pod: 'six' })).toBeCloseTo(4 / 6);
    expect(helixShare(undefined)).toBe(1);
  });

  it('helix missiles never MIRV-split in flight: the bus gives each tube its second strand at the launch', async () => {
    for (const mods of [['quiverMirv'], ['quiverMirv', 'quiverAirburst']] as ModId[][]) {
      const r = await makeRange();
      equip(r, mods);
      r.player.forward.copy(v(0, 0, -1));
      r.input.simulate('aim', true);
      r.run(1 / 60);
      r.input.simulate('aim', false);
      const launched = r.combat.projectiles.active.length;
      expect(launched).toBe(8);
      expect(r.weapons.ammo('quiver').mag).toBe(0);
      let most = 0;
      for (let i = 0; i < 90; i++) {
        r.run(1 / 60);
        most = Math.max(most, r.combat.projectiles.active.length);
      }
      expect(most, mods.join('+')).toBe(launched);
    }
  });

  it('the plain block with three rounds left fires each from its own corner, as before the mods', async () => {
    const r = await makeRange();
    equip(r, []);
    r.player.forward.copy(v(0, 0, -1));
    // One spent: the next salvo has three, in tubes 1 to 3.
    r.weapons.ammo('quiver').mag = 3;
    const phases: number[] = [];
    const spawn = r.combat.spawnProjectile.bind(r.combat);
    r.combat.spawnProjectile = (spec: ProjectileSpec) => {
      if (spec.helix) phases.push(spec.helix.phase);
      spawn(spec);
    };
    r.input.simulate('aim', true);
    r.run(0.4);
    r.input.simulate('aim', false);
    // Tubes 1, 2 and 3: top right, bottom left, bottom right.
    expect(phases.map(p => +p.toFixed(4))).toEqual([Math.atan2(1, 1), Math.atan2(-1, -1), Math.atan2(-1, 1)].map(p => +p.toFixed(4)));
    void WEAPONS;
  });
});

// ---------------------------------------------------------------------------------------------
// SAM air blast
// ---------------------------------------------------------------------------------------------

describe('the SAM\'s air blast is for aircraft', () => {
  it('goes by what a target is, then by its height over the ground under it, never by its size', async () => {
    const r = await makeRange();
    const t = (o: object): MissileTarget => ({ alive: true, center: v(0, 2, -40), ...o }) as unknown as MissileTarget;
    expect(samAirTarget(r.ctx, t({ def: { kind: 'chopper' } }))).toBe(true);
    expect(samAirTarget(r.ctx, t({ kind: 'raptor' }))).toBe(true);
    expect(samAirTarget(r.ctx, t({ def: { kind: 'tank' }, center: v(0, 40, -40), paintRadius: 4 }))).toBe(false);
    // A site, a ship, a big crawler: no kind, a big hull, on the ground.
    expect(samAirTarget(r.ctx, t({ paintRadius: 9, center: v(0, 3, -40) }))).toBe(false);
    expect(samAirTarget(r.ctx, t({ paintRadius: 2, center: v(0, 30, -40) }))).toBe(true);
    expect(samAirTarget(r.ctx, t({ char: {}, center: v(0, 30, -40) }))).toBe(false);
    // The paint priority uses the same kinds.
    expect(airborne(t({ def: { kind: 'chopper' } }), 0)).toBe(true);
    expect(airborne(t({ def: { kind: 'tank' }, center: v(0, 40, -40) }), 0)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Delayed fuse
// ---------------------------------------------------------------------------------------------

/** The range's gore answers nothing; this one throws bodies (`thrustBone`). */
function withThrust(r: Range, thrust: (...args: unknown[]) => boolean): void {
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, { get: (t, k) => (k === 'thrustBone' ? thrust : Reflect.get(t, k)) });
}

async function lodged(r: Range, d: ReturnType<Range['enemies']['add']>) {
  launch(r, { warhead: WARHEAD.fuse }, v(0, 1.2, -2), v(0, 0, -1));
  for (let i = 0; i < 60; i++) {
    r.run(1 / 60);
    const p = r.combat.projectiles.active[0];
    if (p?.quiver.phase === QPHASE.lodged) return p;
  }
  void d;
  throw new Error('never lodged');
}

describe('the Delayed fuse', () => {
  it('throws the body it is in, and lets go of a body given back to its pool', async () => {
    const r = await makeRange();
    const thrust = vi.fn(() => true);
    withThrust(r, thrust);
    const d = r.enemies.add(0, -12, 5000);
    const p = await lodged(r, d);
    r.run(0.1);
    expect(thrust).toHaveBeenCalled();
    expect((thrust.mock.calls[0] as unknown[])[4]).toBe(QUIVER_MODS.fuse.maxSpeed);
    // Gibbed, and the body given to someone else: another epoch.
    (d.char as { epoch?: number }).epoch = 7;
    thrust.mockClear();
    r.run(0.1);
    expect(thrust).not.toHaveBeenCalled();
    expect(p.quiver.lodgeChar).toBe(null);
  });

  it('pushes a man who lives through his knockback, never his position', async () => {
    const r = await makeRange();
    const d = r.enemies.add(0, -12, 5000) as ReturnType<Range['enemies']['add']> & { push: THREE.Vector3 };
    d.push = v(0, 0, 0);
    const at = d.position.clone();
    await lodged(r, d);
    r.run(0.3);
    expect(d.alive).toBe(true);
    expect(d.position.distanceTo(at)).toBe(0);
    expect(Math.hypot(d.push.x, d.push.z)).toBeGreaterThan(1);
    expect(Math.hypot(d.push.x, d.push.z)).toBeLessThanOrEqual(QUIVER_MODS.fuse.shove + 1e-6);
  });

  it('a watcher\'s copy rides a body that is already dead there, throws it, and never jumps to a bone-space point', async () => {
    const r = await makeRange();
    const thrust = vi.fn(() => true);
    withThrust(r, thrust);
    const d = r.enemies.add(0, -12, 5000);
    d.alive = false;
    r.enemies.alive.length = 0;
    noteFuseDeath(d);
    const copy = (tag: number) => r.combat.projectiles.spawn({
      origin: v(0, 1.2, -6), velocity: v(0, 0, -40), kind: 'rocket', team: 'player', damage: 1, source: 'quiver', cosmetic: true,
      tag, turnRate: 0.0001, quiver: round({ warhead: WARHEAD.fuse }), explosion: { radius: 1, damage: 0, kind: 'rocket' },
    });
    copy(11);
    const p = r.combat.projectiles.active[0]!;
    r.combat.projectiles.hold(11, v(0.05, 0.1, 0.02), v(0, 0, -1), d.uid, 2);
    expect(p.quiver.phase).toBe(QPHASE.lodged);
    expect(p.quiver.lodgeChar).toBe(d.char);
    r.run(0.1);
    expect(thrust).toHaveBeenCalled();
    // An enemy this screen never had: the copy stays where it flew to.
    copy(12);
    const q = r.combat.projectiles.active.find(x => x.tag === 12)!;
    const was = q.position.clone();
    r.combat.projectiles.hold(12, v(0.05, 0.1, 0.02), v(0, 0, -1), 999, 2);
    expect(q.quiver.phase).toBe(QPHASE.lodged);
    expect(q.position.distanceTo(was)).toBeLessThan(1e-6);
  });
});

// ---------------------------------------------------------------------------------------------
// The pool
// ---------------------------------------------------------------------------------------------

describe('a MIRV split with the projectile pool full', () => {
  it('recycles an old round for its children, never its own parent', async () => {
    const r = await makeRange();
    const d = r.enemies.add(0, -40, 5000);
    // The bus first, so it is the oldest round in the pool.
    r.combat.spawnProjectile({
      origin: v(0, 1.4, -1), velocity: v(0, 0, -40), kind: 'rocket', team: 'player', damage: 110, source: 'quiver', turnRate: 3.6,
      accel: 0, topSpeed: 40, size: 0.6, target: d, quiver: round({ mirv: 3 }), explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    for (let i = 0; i < 255; i++) {
      r.combat.projectiles.spawn({
        origin: v(i - 128, 300, 50), velocity: v(0, 0.01, 0), kind: 'rocket', team: 'player', damage: 1, source: 'quiver', lifetime: 30,
      });
    }
    expect(r.combat.projectiles.count).toBe(256);
    let children: THREE.Vector3[] = [];
    for (let i = 0; i < 60 && children.length === 0; i++) {
      r.run(1 / 60);
      children = r.combat.projectiles.active.filter(p => p.quiver.round.child).map(p => p.position.clone());
    }
    expect(children.length).toBe(3);
    // Made from the parent where it split (about 16 m short of the mark), not from a recycled stranger.
    for (const c of children) expect(c.distanceTo(children[0]!)).toBeLessThan(2);
    expect(children[0]!.z).toBeLessThan(-15);
    expect(children[0]!.z).toBeGreaterThan(-30);
  });
});

// ---------------------------------------------------------------------------------------------
// Loiter climb and orbit
// ---------------------------------------------------------------------------------------------

describe('the Loiter motor climbs and circles as its numbers say', () => {
  // The motor pushes before the loiter steering throttles (`Projectiles.step`); when the brake did not take that push back
  // the round flew at top speed (58 m/s) and climbed to about 40 m and circled about 18 m wide.
  it.each([30, 60, 144])('at %i fps: peak about `height` m over the launch, orbit about `radius` m round the anchor', async (fps) => {
    const r = await makeRange();
    const t = TUNING.quiver;
    const m = QUIVER_MODS.loiter;
    const y0 = 1.4;
    r.combat.spawnProjectile({
      origin: v(0, y0, -1), velocity: v(0, 0, -t.launchSpeed), kind: 'rocket', team: 'player', damage: 110, source: 'quiver',
      turnRate: t.turnRate, steerDelay: t.steerDelay, accel: t.accel, topSpeed: t.topSpeed, size: 0.6,
      quiver: round({ motor: MOTOR.loiter }), explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    const p = r.combat.projectiles.active[0]!;
    expect(p.quiver.phase).toBe(QPHASE.climb);
    let peak = -Infinity;
    let circling = 0;
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < (m.climb + m.seconds) * fps && p.live && p.quiver.phase !== QPHASE.dive; i++) {
      r.run(1 / fps, fps);
      peak = Math.max(peak, p.position.y);
      if (p.quiver.phase !== QPHASE.circle) continue;
      circling += 1 / fps;
      const rad = Math.hypot(p.position.x - p.quiver.anchor.x, p.position.z - p.quiver.anchor.z);
      lo = Math.min(lo, rad);
      hi = Math.max(hi, rad);
    }
    // It circled the whole hunt (nobody about) and then dove.
    expect(circling).toBeGreaterThan(m.seconds - 0.2);
    expect(p.quiver.phase).toBe(QPHASE.dive);
    expect(peak - y0).toBeGreaterThan(m.height * 0.8);
    expect(peak - y0).toBeLessThan(m.height * 1.2);
    expect(lo).toBeGreaterThan(m.radius * 0.8);
    expect(hi).toBeLessThan(m.radius * 1.2);
  });
});
