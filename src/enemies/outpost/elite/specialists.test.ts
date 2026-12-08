/**
 * The Elite specialists (docs/notes/elite-specialists.md): when they come and inside what caps, what each wears, and each
 * one's trick and counter, on a stand-in Outpost with the real Elite system and the real specialist systems.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { specialistKitOf } from '../../../characters/elite/specialistKit';
import { HumanoidBone as B } from '../../../characters/rig';
import type { Ctx, GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { ModelMaterials } from '../../../progression/modelkit';
import { cleanOvertimeGun } from '../../../net/world/overtimeTroops';
import { ELITE_MOUNT } from '../../../vehicles/emplacements/elite';
import { Emplacements, MOUNT_LEVELS } from '../../../vehicles/emplacement';
import type { SeatRig } from '../../../vehicles/seat';
import { ENEMIES } from '../../data';
import { Enemy } from '../../Enemy';
import { eliteLineRows } from '../chatter/elite';
import { Outpost } from '../index';
import { Dread, moraleState } from '../morale';
import { composeOvertimeRound } from '../overtime/compose';
import { isBossRound, isMiniBossRound, overtimeRound } from '../overtime/plan';
import { TroopLedger } from '../overtime/troops';
import { canLiaisonSee, directorHasLock, resetAirLiaisons, updateAirLiaisons } from '../overtime/troops/airLiaison';
import { LinkedPairSystem, setActiveLinkedPairSystem } from '../overtime/troops/linkedPair';
import { MoraleOfficerManager } from '../overtime/troops/moraleOfficer';
import { OpticSystem } from '../overtime/troops/optic';
import { WeaponsTeamSystem } from '../overtime/troops/weaponsTeam';
import '../overtime/troops/airLiaison';
import { enlist, Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { eliteCap, eliteRound } from './arrival';
import { EliteSystem } from './index';
import { ELITE_MAX_ALIVE, ELITES, type EliteId } from './plan';
import {
  dealSpecialists, ELITE_SPECIALISTS, ELITE_SPECIALTY_IDS, SPECIAL, SPECIAL_FROM, specialistsInRound, specialtyOpen, type EliteSpecialtyId,
} from './specialistPlan';
import { specialistStats, turnBack } from './specialists';
import { assignJobs, pickAnchor } from './tac/jobs';
import { freshTactics, type Vip } from './tac/state';
import { Vips } from './tac/vip';
import { freshSurvival } from './survival';
import { freshAdvisor } from './advisors';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

const rolls = (seed: number): (() => number) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 0x100000000;
  };
};

// ---------------------------------------------------------------------------------------------------------------------------
// A stand-in world
// ---------------------------------------------------------------------------------------------------------------------------

function character(): Enemy['char'] {
  const bones = Array.from({ length: 24 }, () => new THREE.Object3D());
  return {
    archetype: 'stand-in',
    bones,
    rig: { height: 1.85 },
    root: new THREE.Group(),
    attachProp(bone: number, object: THREE.Object3D) { bones[bone]!.add(object); },
    anim: { disarm: vi.fn(), rearm: vi.fn(), play: vi.fn() },
  } as unknown as Enemy['char'];
}

function body(uid: number, id: EliteId | 'trooper', x: number, z: number): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = id;
  e.def = ENEMIES[id];
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.position.set(x, 0, z);
  e.center.set(x, 1.1, z);
  e.char = character();
  return e;
}

/** Slabs of wall across the x axis, for sight tests. */
function slabs(walls: readonly (readonly [number, number])[]) {
  return (from: THREE.Vector3, dir: THREE.Vector3, max: number) => {
    if (dir.y < -0.5) {
      const d = from.y / -dir.y;
      return d >= 0 && d <= max ? { distance: d, point: new THREE.Vector3(from.x, 0, from.z), normal: new THREE.Vector3(0, 1, 0) } : null;
    }
    if (Math.abs(dir.x) < 0.2) return null;
    let best: { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
    for (const [a, b] of walls) {
      if (from.x >= a && from.x <= b) return { distance: 0, point: from.clone(), normal: new THREE.Vector3(-Math.sign(dir.x), 0, 0) };
      const t = ((dir.x > 0 ? a : b) - from.x) / dir.x;
      if (t > 0 && t <= max && (!best || t < best.distance)) {
        best = { distance: t, point: from.clone().addScaledVector(dir, t), normal: new THREE.Vector3(-Math.sign(dir.x), 0, 0) };
      }
    }
    return best;
  };
}

function world(walls: readonly (readonly [number, number])[] = []) {
  let now = 0;
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const said: { key: string; uid: number }[] = [];
  const player = {
    position: new THREE.Vector3(20, 0, 0), chest: new THREE.Vector3(20, 1.1, 0), eye: new THREE.Vector3(20, 1.6, 0), forward: new THREE.Vector3(-1, 0, 0),
    velocity: new THREE.Vector3(), alive: true, parked: false, mount: 'foot', health: 100, maxHealth: 100,
  };
  let handle = 1;
  const ctx = {
    events,
    time: { get elapsed() { return now; } },
    render: { scene, materials: { patch: <T>(m: T) => m }, lights: { flash: vi.fn() }, camera: new THREE.PerspectiveCamera() },
    player,
    physics: {
      raycast: slabs(walls),
      raycastInto: (from: THREE.Vector3, dir: THREE.Vector3, max: number) => slabs(walls)(from, dir, max) !== null,
      addStaticBox: () => ({ handle: handle++, setTranslation: vi.fn(), setRotation: vi.fn(), setHalfExtents: vi.fn() }),
    },
    world: { nav: { groundHeight: () => 0, nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => { out.set(p.x, 0, p.z); return true; } }, zoneAt: () => null },
    audio: { play: vi.fn(), startLoop: vi.fn(() => ({ stop: vi.fn(), setPitch: vi.fn(), setVolume: vi.fn(), setPosition: vi.fn() })) },
    hud: { feed: vi.fn(), floatText: vi.fn(), hitMarker: vi.fn() },
    fx: { sparks: vi.fn(), smoke: vi.fn(), muzzleFlash: vi.fn(), tracer: vi.fn(), shellCasing: vi.fn(), chips: vi.fn(), embers: vi.fn(), explosion: vi.fn() },
    combat: { fireRay: vi.fn() },
    input: { pressed: () => false, isDown: () => false },
    allies: { allies: [] },
    progression: { award: vi.fn() } as Record<string, unknown>,
    enemies: { vehicles: { addExtra: vi.fn(), removeExtra: vi.fn() }, applyDamage: vi.fn() },
  } as unknown as Ctx;
  const rig = { seat: null, hud: { open: vi.fn() }, shell: {}, holdGrade: vi.fn(), releaseGrade: vi.fn() } as unknown as SeatRig;
  const emplacements = new Emplacements(ctx, new ModelMaterials(ctx), rig, () => {});
  (ctx.progression as unknown as { callInsManager: unknown }).callInsManager = { emplacements };

  const soldiers: Soldier[] = [];
  const killed: Enemy[] = [];
  const linkedHost = {
    stagger: vi.fn(),
    applyDamage: vi.fn(),
    model: { kill: (e: Enemy) => { e.alive = false; killed.push(e); } },
  };
  const linkedPairs = new LinkedPairSystem(ctx, linkedHost, () => 0.5);
  setActiveLinkedPairSystem(linkedPairs);
  const o = Object.create(Outpost.prototype) as Outpost & Record<string, unknown>;
  const w = { get now() { return now; }, player, ctx, enemies: { queued: 0, linkedPairs, focus: vi.fn(), outpost: o } };
  const sayElite = vi.fn((key: string, s: Soldier) => { said.push({ key, uid: s.e.uid }); return now + 1; });
  const reclaim = vi.fn();
  const rejoin = vi.fn();
  Object.assign(o, {
    w, soldiers, squads: [], prisoners: 0, dread: new Dread(), manager: { alive: [] }, waves: { overtime: false },
    comms: { sayElite, relay: vi.fn() }, crowd: null, captives: { fateOf: () => 'flee' }, reclaimWeapon: reclaim, rejoin,
    collapse: vi.fn(), intel: { report: vi.fn() },
  });
  Object.assign(o, { moraleOfficers: new MoraleOfficerManager(o), optic: new OpticSystem(o), weaponsTeam: new WeaponsTeamSystem(o) });
  const system = new EliteSystem(o);
  Object.assign(o, { elite: system });
  const module = system.modules[3]!;
  module.init!();
  const squad = new OutpostSquad(1, 'Alpha', o);

  let uid = 100;
  /** An Elite on the field, carrying `special` if one is named. */
  const elite = (id: EliteId, x: number, z = 0, special: EliteSpecialtyId | null = null): Soldier => {
    const s = new Soldier();
    s.e = body(uid++, id, x, z);
    system.prepare(s, id);
    enlist(s.e, s);
    squad.join(s);
    soldiers.push(s);
    (system as unknown as { nextSpecial: EliteSpecialtyId | null }).nextSpecial = special;
    system.enlist(s, squad);
    s.sees = true;
    return s;
  };
  /** A Garrison man on the field. */
  const man = (x: number, z = 0): Soldier => {
    const s = new Soldier();
    s.e = body(uid++, 'trooper', x, z);
    enlist(s.e, s);
    s.morale = s.baseMorale = 70;
    soldiers.push(s);
    return s;
  };
  const tick = (seconds: number, dt = 0.1): void => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      now += dt;
      o.moraleOfficers.update(dt, now);
      o.optic.update(dt);
      o.weaponsTeam.update(dt);
      linkedPairs.update(dt);
      module.update!(dt, now);
      emplacements.update(dt, true);
    }
  };
  return { o, w, ctx, system, module, squad, soldiers, elite, man, tick, said, events, emplacements, linkedPairs, linkedHost, killed, reclaim, rejoin, player, scene };
}

const keys = (said: { key: string }[]): string[] => said.map(s => s.key);

/** The names of what hangs on a body's bone. */
const hung = (e: Enemy, bone: number): string[] => e.char.bones[bone]!.children.map(c => c.name);

afterEach(() => resetAirLiaisons());

// ---------------------------------------------------------------------------------------------------------------------------
// When they come
// ---------------------------------------------------------------------------------------------------------------------------

describe('the Elite specialists\' arrival', () => {
  it('brings none before round 20, one on 20 and 21, two from 22, and none on a boss round', () => {
    for (let n = 11; n <= 60; n++) {
      const r = overtimeRound(n);
      const teams = eliteRound(n, r.men, rolls(n)).teams;
      const got = dealSpecialists(r, teams, [], rolls(n + 1));
      if (n < SPECIAL_FROM || isBossRound(n)) expect(got, `round ${n}`).toHaveLength(0);
      else expect(got.length, `round ${n}`).toBe(specialistsInRound(n));
      expect(new Set(got).size).toBe(got.length);
    }
  });

  it('takes a seat and never adds a man: sizes, caps and the shield, medic, minigun and flamer are as before', () => {
    const bag: EliteSpecialtyId[] = [];
    for (let n = 20; n <= 80; n++) {
      const r = overtimeRound(n);
      const arrival = eliteRound(n, r.men, rolls(n));
      const before = arrival.teams.map(t => [...t.members]);
      const got = dealSpecialists(r, arrival.teams, bag, rolls(n * 7));
      let seats = 0;
      arrival.teams.forEach((t, i) => {
        expect(t.members).toHaveLength(before[i]!.length);
        const special = t.specials?.filter(s => s) ?? [];
        expect(new Set(special).size, 'one kind a team').toBeLessThanOrEqual(1);
        expect(t.type === 'advisors' && special.length > 0, 'never the Advisors').toBe(false);
        seats += special.length;
        t.members.forEach((m, k) => {
          const s = t.specials?.[k];
          if (!s) expect(m, 'an ordinary seat is untouched').toBe(before[i]![k]);
          else {
            expect(m).toBe(ELITE_SPECIALISTS[s].unit);
            expect(['elite_riot', 'elite_warden', 'elite_brute', 'elite_flamer']).not.toContain(before[i]![k]);
          }
        });
      });
      expect(seats).toBe(got.reduce((sum, id) => sum + ELITE_SPECIALISTS[id].men, 0));
      expect(eliteCap(n)).toBeLessThanOrEqual(ELITE_MAX_ALIVE);
      const wave = composeOvertimeRound(r, { roll: rolls(n), elite: arrival.teams });
      expect(wave.men, 'the round\'s men are unchanged').toBe(r.men);
      for (const sq of wave.squads) if (sq.specials?.includes('emplacement')) expect(sq.way, 'a gun crew never jumps').not.toBe('parachute');
      expect(wave.squads.filter(sq => sq.specials?.some(s => s)).length).toBe(arrival.teams.filter(t => t.specials?.some(s => s)).length);
    }
  });

  it('sends all five before any comes again, and the Director only when there are strikes to direct', () => {
    const bag: EliteSpecialtyId[] = [];
    const seen: EliteSpecialtyId[] = [];
    for (let n = 25; seen.length < 20 && n < 200; n++) {
      if (isBossRound(n) || isMiniBossRound(n)) continue;
      const r = overtimeRound(n);
      seen.push(...dealSpecialists(r, eliteRound(n, r.men, rolls(n)).teams, bag, rolls(3)));
    }
    for (let i = 0; i + 5 <= 20; i += 5) expect(new Set(seen.slice(i, i + 5)).size, `${seen}`).toBe(5);
    expect(specialtyOpen('director', overtimeRound(20))).toBe(false);
    expect(overtimeRound(20).miniBoss).not.toBeNull();
    expect(specialtyOpen('director', overtimeRound(22))).toBe(true);
  });

  it('counts against the Garrison specialist\'s cap, so the field never has more of that job', () => {
    const ledger = new TroopLedger();
    ledger.begin(overtimeRound(22));
    expect(ledger.room('optic')).toBe(true);
    ledger.reserve('optic');
    expect(ledger.room('optic')).toBe(false);
    const e = body(1, 'elite_smg', 0, 0);
    ledger.field('optic', e, {});
    expect(ledger.alive('optic')).toBe(1);
    // A crew's two men are one gun.
    const unit = {};
    ledger.field('weaponsTeam', body(2, 'elite_lmg', 0, 0), unit);
    ledger.field('weaponsTeam', body(3, 'elite_lmg', 0, 0), unit);
    expect(ledger.alive('weaponsTeam')).toBe(1);
    expect(ledger.room('weaponsTeam')).toBe(false);
    e.alive = false;
    expect(ledger.alive('optic')).toBe(0);
  });

  it('is built on an Elite unit of 372 health, with a voice that has his words', () => {
    for (const id of ELITE_SPECIALTY_IDS) {
      const sheet = ELITE_SPECIALISTS[id];
      expect(ELITES[sheet.unit].hp, id).toBe(372);
      expect(sheet.voices).toHaveLength(sheet.men);
    }
    for (const [key, voice] of [
      ['preach', 'el1'], ['directorLock', 'el2'], ['directorMark', 'el2'], ['gunSetup', 'el3'], ['gunSet', 'el3'], ['eyeLock', 'el3'],
      ['eyeFlush', 'el3'], ['twinsLink', 'el2'], ['twinFrenzy', 'el2'], ['twinSpent', 'el2'], ['preacherDown', 'el2'], ['directorDown', 'el1'], ['eyeDown', 'el1'],
    ] as const) expect(eliteLineRows(key, voice).length, key).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Each one's trick
// ---------------------------------------------------------------------------------------------------------------------------

describe('the Doctrine Preacher', () => {
  it('wears horns, a vox and a jaw amp, and pays 1100 if he is ever lifted out', () => {
    const t = world();
    const p = t.elite('elite_trooper', 0, 0, 'preacher');
    expect(p.elite!.special).toBe('preacher');
    expect(t.o.moraleOfficers.isPreacher(p)).toBe(true);
    expect(p.bounty).toBe(SPECIAL.preacher.bounty);
    expect(hung(p.e, B.chest)).toEqual(expect.arrayContaining(['preacherHorns', 'preacherVox']));
    expect(hung(p.e, B.head)).toContain('preacherJaw');
    expect(p.voice).toBe(16);
  });

  it('keeps the Garrison within 16 m from breaking, and leans on no Elite', () => {
    const t = world();
    const p = t.elite('elite_trooper', 0, 0, 'preacher');
    const near = t.man(15.5);
    const far = t.man(17);
    const mate = t.elite('elite_smg', 3);
    expect(t.o.moraleOfficers.isProtected(near)).toBe(true);
    expect(t.o.moraleOfficers.isProtected(far)).toBe(false);
    t.tick(0.5);
    const morale = mate.morale;
    p.e.alive = false;
    t.o.moraleOfficers.onKilled(p, t.w.now);
    expect(moraleState(near.morale, 0)).not.toBe('steady');
    expect(mate.morale).toBe(morale);
    expect(far.morale).toBe(70);
  });

  it('turns a runner within reach back to the fight with each sermon, and leaves a prisoner alone', () => {
    const t = world();
    const p = t.elite('elite_trooper', 0, 0, 'preacher');
    const runner = t.man(8);
    runner.fate = 'flee';
    runner.morale = 5;
    const kneeling = t.man(6);
    kneeling.fate = 'surrender';
    kneeling.surrendered = true;
    const gone = t.man(40);
    gone.fate = 'flee';
    t.tick(SPECIAL.preacher.firstSermon + 0.3);
    expect(keys(t.said)).toContain('preach');
    expect(runner.fate).toBe('none');
    expect(runner.morale).toBeGreaterThanOrEqual(SPECIAL.preacher.rallyMorale);
    expect(t.rejoin).toHaveBeenCalledWith(runner);
    expect(kneeling.fate).toBe('surrender');
    expect(gone.fate).toBe('flee');
    expect(specialistStats(t.system)!.rallied).toBe(1);
    // Every eight seconds after.
    t.tick(SPECIAL.preacher.sermonEvery);
    expect(specialistStats(t.system)!.sermons).toBe(2);
    expect(p.fighting).toBe(true);
  });

  it('is mourned by name by one of his own', () => {
    const t = world();
    const p = t.elite('elite_trooper', 0, 0, 'preacher');
    const mate = t.elite('elite_smg', 4);
    p.e.alive = false;
    t.module.killed!(p as never, {} as never);
    expect(t.said).toContainEqual({ key: 'preacherDown', uid: mate.e.uid });
  });

  it('can turn any runner back', () => {
    const t = world();
    const d = t.man(0);
    d.fate = 'flee';
    d.state = 'broken';
    turnBack(t.o, d, 10);
    expect(d.fighting).toBe(true);
    expect(d.state).toBe('shaken');
    expect(t.reclaim).toHaveBeenCalledWith(d);
  });
});

describe('the Strike Director', () => {
  it('locks through one wall, not two, and the Garrison\'s Liaison through none', () => {
    const one = world([[10, 10.3]]);
    const d = one.elite('elite_trooper', 0, 0, 'director');
    expect(hung(d.e, B.chest)).toContain('directorMast');
    expect(hung(d.e, B.head)).toContain('directorEye');
    updateAirLiaisons(one.ctx);
    expect(directorHasLock()).toBe(true);
    expect(keys(one.said)).toContain('directorLock');
    expect(one.scene.getObjectByName('directorLock')?.visible).toBe(true);
    expect(canLiaisonSee(new THREE.Vector3(0, 1.6, 0), one.player.position, one.ctx.physics)).toBe(false);

    resetAirLiaisons();
    const two = world([[8, 8.3], [12, 12.3]]);
    two.elite('elite_trooper', 0, 0, 'director');
    updateAirLiaisons(two.ctx);
    expect(directorHasLock()).toBe(false);
  });

  it('loses the lock for good when he dies', () => {
    const t = world();
    const d = t.elite('elite_trooper', 0, 0, 'director');
    const mate = t.elite('elite_trooper', 5);
    updateAirLiaisons(t.ctx);
    expect(directorHasLock()).toBe(true);
    d.e.alive = false;
    t.events.emit('enemy:killed', { enemy: d.e } as never);
    expect(directorHasLock()).toBe(false);
    expect(t.said).toContainEqual({ key: 'directorDown', uid: mate.e.uid });
    expect(t.scene.getObjectByName('directorLock')).toBeUndefined();
  });
});

describe('the Heavy Emplacement Team', () => {
  const crew = () => {
    const t = world();
    const gunner = t.elite('elite_lmg', -20, 0, 'emplacement');
    const loader = t.elite('elite_lmg', -19, 1, 'emplacement');
    return { t, gunner, loader };
  };
  /** Puts both men where they are walking to. */
  const arrive = (t: ReturnType<typeof world>, ...men: Soldier[]): void => {
    t.tick(0.1);
    for (const m of men) m.e.behaviours.find(b => b.name === 'eliteCrew')!.frame!(m.e, t.w as never, 0.1);
    for (const m of men) m.e.position.copy(m.e.moveTarget);
  };

  it('carries its load with its guns away, and its own formation leaves it be', () => {
    const { t, gunner, loader } = crew();
    expect(hung(gunner.e, B.chest)).toContain('crewGun');
    expect(hung(loader.e, B.chest)).toContain('crewTripod');
    for (const m of [gunner, loader]) {
      expect(m.elite!.busy).toBe(true);
      expect(m.e.attacks.map(a => a.name)).not.toContain('eliteFlail');
      expect(m.e.behaviours.find(b => b.name === 'eliteCrew')!.score(m.e, t.w as never)).toBeGreaterThan(2);
    }
    expect([gunner.voice, loader.voice]).toEqual([18, 17]);
  });

  it('has the armoured gun up in 3 s, firing no spread, and leaves it to the player when both are dead', () => {
    const { t, gunner, loader } = crew();
    arrive(t, gunner, loader);
    t.tick(2.8);
    expect(t.emplacements.all).toHaveLength(0);
    t.tick(0.5);
    expect(t.emplacements.all).toHaveLength(1);
    const gun = t.emplacements.all[0]!;
    expect(gun.level).toBe(ELITE_MOUNT);
    expect(ELITE_MOUNT.spread).toBe(0);
    expect(ELITE_MOUNT.shield.width).toBeGreaterThan(MOUNT_LEVELS[0]!.shield.width);
    expect(keys(t.said)).toEqual(expect.arrayContaining(['gunSetup', 'gunSet']));
    // The loader's own gun is back in his hands; the gunner's is not.
    t.tick(0.2);
    expect(loader.e.attacks.map(a => a.name)).toContain('eliteFlail');
    expect(gunner.e.attacks.map(a => a.name)).not.toContain('eliteFlail');
    expect(gun.occupant).toBe(gunner.e);
    // The gunner dies: the loader takes the gun.
    gunner.e.alive = false;
    t.o.weaponsTeam.onHit(gunner, true);
    t.tick(1);
    expect(gun.occupant).toBe(loader.e);
    loader.e.alive = false;
    t.o.weaponsTeam.onHit(loader, true);
    t.tick(0.3);
    expect(gun.occupant).toBeNull();
    expect(gun.destroyed).toBe(false);
  });

  it('waits to be down off the rope, and for its second man, before it picks its ground', () => {
    const t = world();
    const squad = new OutpostSquad(3, 'Charlie', t.o);
    const team = t.system.muster('hammer', squad, 2, ['elite_lmg', 'elite_lmg'], ['emplacement', 'emplacement']);
    const first = t.elite('elite_lmg', -20);
    // Landed in the same team as a rope arrival is: the claim comes from the team, not the Lab.
    first.elite!.team = team;
    first.e.pinned = true;
    t.o.weaponsTeam.enlist(first);
    t.tick(2);
    expect(first.elite!.busy).toBe(true);
    expect(t.emplacements.all).toHaveLength(0);
    first.e.pinned = false;
    const at = first.e.moveTarget.clone();
    t.tick(1);
    // Still waiting for the man the team owes it.
    expect(first.e.moveTarget.distanceTo(at)).toBeLessThan(0.01);
    expect(t.emplacements.all).toHaveLength(0);
  });

  it('is abandoned if either man dies setting it up', () => {
    const { t, gunner, loader } = crew();
    arrive(t, gunner, loader);
    t.tick(1);
    loader.e.alive = false;
    t.o.weaponsTeam.onHit(loader, true);
    t.tick(3);
    expect(t.emplacements.all).toHaveLength(0);
    expect(gunner.elite!.busy).toBe(false);
    expect(gunner.e.attacks.map(a => a.name)).toContain('eliteFlail');
  });

  it('keeps a gunship tail coming off in 6 to 10 s in the player\'s hands, and crosses the wire as the Elite gun', () => {
    const seconds = 200 / (ELITE_MOUNT.roundsPerSecond * ELITE_MOUNT.damage * 0.048);
    expect(seconds).toBeGreaterThanOrEqual(6);
    expect(seconds).toBeLessThanOrEqual(10);
    const ev = cleanOvertimeGun({ t: 'otgun', op: 'place', id: 3, pos: [1, 0, 2], yaw: 1, arc: 1.5, pitchMax: 0.9, elite: true });
    expect(ev).toMatchObject({ elite: true });
  });
});

describe('the Panoptic', () => {
  it('goes bare-headed under three lenses, and calls a grenade onto a man behind a wall', () => {
    const t = world([[10, 10.3]]);
    const thrower = t.elite('elite_smg', 3);
    const s = t.elite('elite_smg', 0, 0, 'panoptic');
    expect(s.e.plates.filter(p => p.spec.regions.includes('head'))).toHaveLength(0);
    expect(hung(s.e, B.head)).toContain('panopticHead');
    expect(t.o.optic.isPanoptic(s)).toBe(true);
    t.tick(SPECIAL.panoptic.flushEvery / 2 + 0.5);
    // The call comes first, the grenade after it.
    expect(keys(t.said)).toEqual(expect.arrayContaining(['eyeLock', 'eyeFlush']));
    expect(thrower.throwKind).toBeNull();
    t.tick(SPECIAL.panoptic.flushDelay);
    expect(thrower.throwKind).toBe('frag');
    expect(thrower.throwAt.distanceTo(t.player.position)).toBeLessThan(0.01);
    const eye = specialistKitOf(s.e.char)!.eye!.group;
    expect(eye.visible).toBe(true);
    s.e.alive = false;
    t.tick(0.2);
    expect(eye.visible).toBe(false);
    expect(t.o.optic.isPanoptic(s)).toBe(false);
  });

  it('asks nothing while he can see him in the open', () => {
    const t = world();
    const thrower = t.elite('elite_smg', 3);
    t.elite('elite_smg', 0, 0, 'panoptic');
    t.tick(12);
    expect(thrower.throwKind).toBeNull();
  });
});

describe('the Neural Twins', () => {
  const twins = () => {
    const t = world();
    const a = t.elite('elite_smg', 0, 0, 'twins');
    const b = t.elite('elite_smg', 1, 0, 'twins');
    return { t, a, b };
  };
  const die = (t: ReturnType<typeof world>, s: Soldier): void => {
    s.e.alive = false;
    t.events.emit('enemy:killed', { enemy: s.e, damage: { source: 'harrow' } } as never);
  };

  it('are linked, lit down the spine, and jolt each other', () => {
    const { t, a, b } = twins();
    expect(hung(a.e, B.chest)).toContain('twinSpine');
    expect(t.linkedPairs.pairOf(a.e)).toBe(t.linkedPairs.pairOf(b.e));
    t.events.emit('enemy:hit', { enemy: a.e, damage: { amount: 20, dir: new THREE.Vector3(1, 0, 0) }, result: { killed: false } } as never);
    t.tick(0.2);
    expect(t.linkedHost.stagger).toHaveBeenCalledWith(b.e, expect.any(Number), expect.anything(), expect.any(Number));
  });

  it('send the survivor into a 10 s frenzy at 1.45 times the speed, then he drops', () => {
    const { t, a, b } = twins();
    const speed = b.e.speedMul;
    die(t, a);
    expect(b.elite!.busy).toBe(true);
    expect(b.e.speedMul).toBeCloseTo(speed * SPECIAL.twins.berserkSpeed);
    const smg = b.e.attacks.find(x => x.name === 'eliteSmg')!;
    expect(smg.windup).toBe(SPECIAL.twins.windup);
    expect(b.e.behaviours.find(x => x.name === 'eliteTwinFrenzy')!.score(b.e, t.w as never)).toBeGreaterThan(2);
    expect(keys(t.said)).toContain('twinFrenzy');
    expect(t.o.blocksRoomEntry.call({ overtimeActive: false } as never, b.e, 0, 0)).toBe(false);
    t.tick(SPECIAL.twins.berserkSeconds - 0.5);
    expect(b.e.alive).toBe(true);
    t.tick(1);
    expect(t.killed).toContain(b.e);
  });

  it('pay CLEAN DISCONNECT for both inside 3 s', () => {
    const { t, a, b } = twins();
    const clean: boolean[] = [];
    t.events.on('overtime:disconnect', e => clean.push(e.clean));
    die(t, a);
    t.tick(2);
    die(t, b);
    expect(clean).toContain(true);
  });
});

describe('in an Elite team', () => {
  const stand = (uid: number, id: EliteId, special: EliteSpecialtyId | null = null): Soldier => {
    const s = new Soldier();
    s.e = body(uid, id, uid, 0);
    s.e.shield = id === 'elite_riot';
    s.elite = { id, team: null, abandoned: false, aloneSince: -1, special, busy: false, tactics: freshTactics(), survival: freshSurvival(), advisor: freshAdvisor() };
    return s;
  };

  it('keeps the Preacher in the shield\'s pocket, perches the Director, holds the Panoptic back and flanks the Twins together', () => {
    const shield = stand(1, 'elite_riot');
    const preacher = stand(2, 'elite_trooper', 'preacher');
    const director = stand(3, 'elite_trooper', 'director');
    const eye = stand(4, 'elite_smg', 'panoptic');
    const a = stand(5, 'elite_smg', 'twins');
    const b = stand(6, 'elite_smg', 'twins');
    const men = [shield, preacher, director, eye, a, b];
    assignJobs(men, shield, shield, false);
    expect(preacher.elite!.tactics.kind).toBe('shelter');
    expect(director.elite!.tactics.kind).toBe('perch');
    expect(eye.elite!.tactics.kind).toBe('rear');
    expect([a.elite!.tactics.kind, b.elite!.tactics.kind]).toEqual(['flank', 'flank']);
    expect(a.elite!.tactics.side).toBe(b.elite!.tactics.side);
    // With no shield the Preacher walks with the gun.
    assignJobs(men.slice(1), eye, null, false);
    expect(preacher.elite!.tactics.kind).toBe('medic');
  });

  it('never builds a formation on a specialist', () => {
    const gun = stand(1, 'elite_lmg', 'emplacement');
    const rifle = stand(2, 'elite_trooper');
    expect(pickAnchor([gun, rifle], null, null, gun)).toBe(rifle);
  });

  it('has another team wall up on a Preacher or Panoptic, never his own', () => {
    const preacher = stand(7, 'elite_trooper', 'preacher');
    preacher.e.alive = true;
    const guard = stand(8, 'elite_riot');
    const tac = {
      o: { soldiers: [preacher, guard], waves: { overtime: false }, moraleOfficers: { isOfficer: () => false }, overtimeActive: false },
      w: { player: { position: new THREE.Vector3(60, 0, 0) } },
      stats: { escorts: 0 },
    };
    const brain = (men: Soldier[], type: string) => ({ team: { type, members: men }, anchor: men[0], vip: null as Vip | null, shielded: true });
    const own = brain([preacher], 'escort');
    const other = brain([guard], 'escort');
    new Vips(tac as never).update(new Map([[1, own], [2, other]]) as never, 100);
    expect(own.vip).toBeNull();
    expect(other.vip?.key).toBe(preacher.e.uid);
  });

  it('hands a team\'s specialties to the men of the right unit as they land', () => {
    const t = world();
    const squad = new OutpostSquad(2, 'Bravo', t.o);
    const team = t.system.muster('phalanx', squad, 3, ['elite_trooper', 'elite_smg', 'elite_trooper'], [null, 'panoptic', 'preacher']);
    const claim = (id: EliteId): EliteSpecialtyId | null => (t.system as unknown as { claimSpecial(x: unknown, y: EliteId): EliteSpecialtyId | null }).claimSpecial(team, id);
    expect(claim('elite_riot')).toBeNull();
    expect(claim('elite_smg')).toBe('panoptic');
    expect(claim('elite_trooper')).toBe('preacher');
    expect(claim('elite_trooper')).toBeNull();
  });
});
