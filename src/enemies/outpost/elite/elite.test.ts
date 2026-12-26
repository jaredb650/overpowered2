/**
 * Elite Troops' foundation: the sheets (health, 1x plates, guns), the teams, when they arrive, the wide shield's hit surface,
 * and what every Elite does whatever is built on top (no Dread, no surrender but the abandoned last man, no heart shot).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameEvents } from '../../../core/contracts';
import { EventBus } from '../../../core/events';
import { ENEMY_IDS } from '../../../net/world/wire';
import { ENEMY_NAMES } from '../../../ui/data';
import { fearsFire } from '../../behaviours';
import { ENEMIES, waveScale } from '../../data';
import { Enemy } from '../../Enemy';
import { profileOf } from '../../reactions';
import { WoundSystem } from '../../wounds';
import type { AiWorld } from '../../aiWorld';
import { RULES } from '../chatter/lines';
import { VOICES } from '../chatter/voices';
import { Comms } from '../comms';
import type { CommsLine } from '../events';
import { ROLE_OF } from '../doctrine';
import { Outpost } from '../index';
import { Dread } from '../morale';
import { composeOvertimeRound } from '../overtime/compose';
import { isBossRound, overtimeRound, OT_MAX_ALIVE } from '../overtime/plan';
import { enlist, Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { advisorRound, eliteCap, eliteRound } from './arrival';
import { ELITE_FOR } from './chatter';
import { ALONE_SECONDS, EliteSystem } from './index';
import {
  bodyTypeOf, ELITE_GUNS, ELITE_IDS, ELITE_LINES, ELITE_MAX_ALIVE, ELITE_SHIELD, ELITE_TEAM_IDS, ELITE_TEAMS, ELITES, isElite, isEliteId, type EliteId,
} from './plan';
import { piercesShields, shieldRay, shieldWidth, wayWidth } from './shield';
import { LIMB_TRIM } from './units';
import { eliteAttacks, swing } from './weapons';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

const plateHp = (id: EliteId): number[] => ENEMIES[id].plates!.map(p => Math.round(p.hp * ENEMIES[id].hp));

describe('the eleven sheets', () => {
  it('are in the cast, on the wire, in the squads, named, and cybernetic', () => {
    expect(ELITE_IDS).toHaveLength(11);
    for (const id of ELITE_IDS) {
      expect(ENEMIES[id].id).toBe(id);
      expect(ENEMY_IDS, id).toContain(id);
      expect(ROLE_OF[id], id).toBe(ELITES[id].role);
      expect(ENEMY_NAMES[id], id).toBe(ELITES[id].name);
      expect(isElite(id)).toBe(true);
      expect(isElite({ id })).toBe(true);
      const e = new Enemy();
      e.id = id;
      e.def = ENEMIES[id];
      expect(profileOf(e)!.pain, id).toBe(0.2);
      expect(fearsFire(e), id).toBe(false);
    }
    // The wire's older indexes are where they were.
    expect(ENEMY_IDS.indexOf('butcher')).toBe(22);
    expect(ENEMY_IDS.indexOf('elite_trooper')).toBe(23);
    expect(isEliteId('trooper')).toBe(false);
    expect(isElite(null)).toBe(false);
  });

  it('have three times their round-10 counterpart\'s health, the Corpsman a Rifleman\'s and the Advisor 500, with no scaling on top', () => {
    const w10 = (id: 'trooper' | 'gunner' | 'brute' | 'rocketeer' | 'sniper' | 'riot') => Math.round(ENEMIES[id].hp * waveScale(10).health);
    const want: Record<EliteId, number> = {
      elite_trooper: 3 * w10('trooper'), elite_smg: 3 * w10('trooper'), elite_lmg: 3 * w10('trooper'), elite_gunner: 3 * w10('gunner'),
      elite_brute: 3 * w10('brute'), elite_rocketeer: 3 * w10('rocketeer'), elite_sniper: 3 * w10('sniper'), elite_riot: 3 * w10('riot'),
      elite_warden: 372, elite_flamer: 3 * w10('trooper'), elite_advisor: 500,
    };
    for (const id of ELITE_IDS) {
      expect(ENEMIES[id].fixedStats, id).toBe(true);
      // Rounding aside (the plan rounds the round-10 man first).
      expect(Math.abs(ENEMIES[id].hp - want[id]), `${id}: ${ENEMIES[id].hp} against ${want[id]}`).toBeLessThanOrEqual(3);
    }
    expect(ENEMIES.elite_trooper.hp).toBe(372);
    expect(ENEMIES.elite_brute.hp).toBe(1377);
  });

  it('keep plates at today\'s one-times size, and still come apart', () => {
    expect(plateHp('elite_trooper').slice(0, 2)).toEqual([62, 37]);
    expect(plateHp('elite_gunner').slice(0, 2)).toEqual([80, 48]);
    expect(plateHp('elite_brute').slice(0, 6)).toEqual([69, 64, 50, 32, 32, 37]);
    expect(plateHp('elite_riot').slice(0, 1)).toEqual([69]);
    expect(plateHp('elite_warden').slice(0, 1)).toEqual([62]);
    // A normal man's carrier at round 10 is 0.5 of 124.
    expect(plateHp('elite_trooper')[0]).toBe(Math.round(0.5 * ENEMIES.trooper.hp * waveScale(10).health));
    expect(ENEMIES.elite_trooper.limbFrac).toBeCloseTo(ENEMIES.trooper.limbFrac * LIMB_TRIM);
    expect(ENEMIES.elite_flamer.fireproof).toBe(true);
    expect(ENEMIES.elite_rocketeer.tank).toMatchObject({ rearOnly: true, radius: 5.5, damage: 160 });
    expect(bodyTypeOf('elite_brute')).toBe('brute');
    expect(bodyTypeOf('warden')).toBe('warden');
  });

  it('are armed: the minigun at 1,500 a minute, and only a shotgun spreads', () => {
    for (const id of ELITE_IDS) expect(eliteAttacks(id).length, id).toBeGreaterThan(1);
    const gun = eliteAttacks('elite_brute').find(a => a.name === 'eliteMinigun')!;
    expect(gun.active).toBeCloseTo(60 / 1500);
    expect(gun.windup).toBeCloseTo(0.95);
    // Dead on: 100 health in under a second of the stream.
    expect(Math.ceil(100 / ELITE_GUNS.minigun.damage) * ELITE_GUNS.minigun.gap).toBeLessThan(1);
    expect(eliteAttacks('elite_lmg').find(a => a.name === 'eliteFlail')!.active).toBeCloseTo(0.075);
    expect(ELITES.elite_lmg.kit.mag).toBe(100);
    expect(Object.keys(ELITE_GUNS).filter(k => 'spreadX' in ELITE_GUNS[k as keyof typeof ELITE_GUNS])).toEqual(['shotgun']);
  });

  it('swing a gun no faster than asked', () => {
    const aim = new THREE.Vector3(0, 0, 1);
    swing(aim, new THREE.Vector3(1, 0, 0), 0.2);
    expect(Math.acos(aim.z)).toBeCloseTo(0.2);
    swing(aim, new THREE.Vector3(1, 0, 0), 4);
    expect(aim.x).toBeCloseTo(1);
  });
});

describe('the teams', () => {
  it('put a Corpsman in every team but the Advisors, three shotguns in the room clearers, and nobody with an Advisor', () => {
    for (const t of ELITE_TEAM_IDS) {
      const men = ELITE_TEAMS[t].members;
      const medics = men.filter(m => m === 'elite_warden').length;
      if (t === 'advisors') expect(men.every(m => m === 'elite_advisor')).toBe(true);
      else {
        expect(medics, t).toBe(1);
        expect(men, t).not.toContain('elite_advisor');
      }
    }
    expect(ELITE_TEAMS.breach.members.filter(m => m === 'elite_gunner')).toHaveLength(3);
  });
});

/** A seeded roll. */
const rolls = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('arriving in Overtime', () => {
  it('sends nothing before round 11, one Phalanx on 11, and keeps inside the caps for ever', () => {
    for (let n = 1; n <= 10; n++) expect(eliteRound(n, 30).teams).toEqual([]);
    expect(eliteRound(11, 30, rolls(1)).teams.map(t => t.type)).toEqual(['phalanx']);
    expect(eliteCap(11)).toBe(6);
    for (let n = 11; n <= 80; n++) {
      const men = overtimeRound(n).men;
      const r = eliteRound(n, men, rolls(n));
      expect(r.cap).toBeLessThanOrEqual(ELITE_MAX_ALIVE);
      expect(r.cap).toBeLessThan(OT_MAX_ALIVE);
      expect(r.teams.length, `round ${n}`).toBeGreaterThan(0);
      expect(r.teams.reduce((a, t) => a + t.members.length, 0)).toBeLessThanOrEqual(men);
      // No team is bigger than the round allows alive.
      for (const t of r.teams) expect(t.members.length).toBeLessThanOrEqual(r.cap);
      if (isBossRound(n)) expect(r.teams.map(t => t.type)).toEqual(['escort']);
    }
  });

  it('brings the minigun and the room clearers on 15', () => {
    const r = eliteRound(15, overtimeRound(15).men, rolls(3));
    expect(r.teams.map(t => t.type)).toEqual(['hammer', 'breach']);
    expect(r.teams[0]!.members).toContain('elite_brute');
  });

  it('brings Advisors on 16, every third round, three then four, never on a boss round and never first', () => {
    const rounds = Array.from({ length: 21 }, (_, i) => 11 + i).filter(advisorRound);
    expect(rounds).toEqual([16, 19, 22, 25, 28, 31]);
    for (const n of rounds) {
      const teams = eliteRound(n, overtimeRound(n).men, rolls(n)).teams;
      const hunters = teams.findIndex(t => t.type === 'advisors');
      expect(hunters, `round ${n}`).toBeGreaterThan(0);
      expect(teams[hunters]!.members).toHaveLength(n >= 22 ? 4 : 3);
    }
  });

  it('is part of the round\'s men, as whole squads, and changes nothing when there are none', () => {
    const r = overtimeRound(11);
    const elite = eliteRound(11, r.men, rolls(2)).teams;
    const wave = composeOvertimeRound(r, { roll: rolls(5), elite });
    expect(wave.men).toBe(r.men);
    const teams = wave.squads.filter(s => s.elite);
    expect(teams.map(s => s.elite)).toEqual(['phalanx']);
    expect(teams[0]!.members).toEqual([...ELITE_TEAMS.phalanx.members]);
    expect(teams[0]!.troop).toBeNull();
    expect(wave.squads.indexOf(teams[0]!)).toBe(1);
    for (const s of wave.squads) if (!s.elite) expect(s.members.some(isEliteId)).toBe(false);
    expect(composeOvertimeRound(r, { roll: rolls(5), elite: [] })).toEqual(composeOvertimeRound(r, { roll: rolls(5) }));
  });
});

describe('the wide shield', () => {
  const feet = { x: 0, y: 0, z: 0 };
  /** A level round from 10 m in front (he faces +Z), `side` metres to his right, `height` up. */
  const shot = (side: number, height: number, fold = 0) => shieldRay(feet, 0, fold, { x: -side, y: height, z: 10 }, { x: 0, y: 0, z: -1 }, 100);

  it('stops a round out to about 1.1 m each side of him, down to the shins', () => {
    expect(shot(0, 1.3)).not.toBeNull();
    expect(shot(0.9, 1)).not.toBeNull();
    expect(shot(-1.05, 1)).not.toBeNull();
    expect(shot(1.2, 1)).toBeNull();
    expect(shot(0, ELITE_SHIELD.bottom - 0.1)).toBeNull();
    expect(shot(0, ELITE_SHIELD.top + 0.1)).toBeNull();
    expect(shieldWidth(0)).toBeCloseTo(ELITE_SHIELD.width);
  });

  it('has a port on his gun side', () => {
    const { port } = ELITE_SHIELD;
    expect(shot((port.from + port.to) / 2, (port.low + port.high) / 2)).toBeNull();
    expect(shot(-(port.from + port.to) / 2, (port.low + port.high) / 2)).not.toBeNull();
  });

  it('folds to its middle', () => {
    expect(shot(0.9, 1, 1)).toBeNull();
    expect(shot(0.4, 1, 1)).not.toBeNull();
    expect(shieldWidth(1)).toBeCloseTo(ELITE_SHIELD.centre);
  });

  it('is no wall from the side or behind', () => {
    expect(shieldRay(feet, 0, 0, { x: 10, y: 1, z: 0.4 }, { x: -1, y: 0, z: 0 }, 100)).toBeNull();
    expect(shieldRay(feet, 0, 0, { x: 0, y: 1, z: -10 }, { x: 0, y: 0, z: 1 }, 100)).toBeNull();
  });

  it('turns with him, and says which way its face points', () => {
    const hit = shieldRay(feet, Math.PI / 2, 0, { x: 10, y: 1, z: 0 }, { x: -1, y: 0, z: 0 }, 100)!;
    expect(hit.distance).toBeCloseTo(10 - ELITE_SHIELD.forward);
    expect(hit.nx).toBeCloseTo(1);
    expect(hit.nz).toBeCloseTo(0);
  });

  it('lets piercing rounds by and stops the rest', () => {
    expect(piercesShields('auger')).toBe(true);
    expect(piercesShields('smg', true)).toBe(true);
    expect(piercesShields('smg', false, 'ap')).toBe(true);
    expect(piercesShields('smg')).toBe(false);
    expect(piercesShields('rocket', false, undefined, 'directBlast')).toBe(false);
    expect(piercesShields('bodkin', true)).toBe(false);
  });

  it('measures the way ahead for folding', () => {
    expect(wayWidth(feet, 0, () => 1)).toBeCloseTo(2);
    expect(wayWidth(feet, 0, (_x, _y, _z, _dx, _dz, reach) => reach)).toBeGreaterThan(ELITE_SHIELD.foldUnder);
  });
});

type Fake = Outpost & Record<string, unknown>;

function body(uid: number, id: EliteId): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = id;
  e.def = ENEMIES[id];
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.position.set(10, 0, 0);
  e.hasLos = true;
  return e;
}

/** A stand-in Outpost: the real prototype and the real Elite system, the world stubbed. */
function world(ids: EliteId[], others = 0) {
  const events = new EventBus<GameEvents>();
  const w = {
    now: 0,
    player: { position: new THREE.Vector3(), mount: 'foot' },
    ctx: { events },
    enemies: { queued: 0 },
  };
  const soldiers: Soldier[] = [];
  const o = Object.create(Outpost.prototype) as Fake;
  const sayElite = vi.fn(() => -1);
  const collapsed: [Soldier, string][] = [];
  Object.assign(o, {
    w, soldiers, squads: [], prisoners: 0, dread: new Dread(), manager: { alive: new Array(ids.length + others) },
    waves: { overtime: false }, comms: { sayElite }, crowd: null,
  });
  const system = new EliteSystem(o);
  Object.assign(o, { elite: system });
  const q = new OutpostSquad(1, 'Alpha', o);
  const men = ids.map((id, i) => {
    const s = new Soldier();
    s.e = body(100 + i, id);
    system.prepare(s, id);
    enlist(s.e, s);
    q.join(s);
    system.enlist(Object.assign(s, { e: s.e }), q);
    s.sees = true;
    soldiers.push(s);
    return s;
  });
  const real = o.collapse.bind(o);
  const tick = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      w.now += 0.25;
      system.update(0.25, w.now);
    }
  };
  return { w, o, system, men, q, tick, collapsed, sayElite, events, real };
}

describe('what every Elite does', () => {
  it('wears his own sheet and rank, and never a garrison voice', () => {
    const { men } = world(['elite_trooper', 'elite_riot']);
    const [rifle, shield] = men as [Soldier, Soldier];
    expect(rifle.rankDef.label).toBe('Elite');
    expect(rifle.bounty).toBe(650);
    expect(rifle.mag).toBe(36);
    expect(shield.role).toBe('shield');
    expect(VOICES[rifle.voice]).toBe('el1');
    expect(VOICES[shield.voice]).toBe('el3');
    expect(rifle.e.attacks.map(a => a.name)).toContain('eliteCarbine');
  });

  it('ignores fear of any kind', () => {
    const { o, men } = world(['elite_trooper']);
    o.scare(men[0]!, 500);
    expect(men[0]!.morale).toBe(100);
    o.collapse(men[0]!, 'flee');
    o.collapse(men[0]!, 'surrender');
    expect(men[0]!.fate).toBe('none');
  });

  it('never gives up with anyone else still standing', () => {
    const { o, men, tick } = world(['elite_trooper'], 3);
    const spy = vi.spyOn(o, 'collapse').mockImplementation(() => {});
    men[0]!.e.health = 5;
    tick(ALONE_SECONDS * 3);
    expect(spy).not.toHaveBeenCalled();
  });

  it('gives up as the abandoned last man: badly hurt at once, else after a few seconds in the player\'s sight', () => {
    const hurt = world(['elite_gunner']);
    const spy = vi.spyOn(hurt.o, 'collapse').mockImplementation(() => {});
    hurt.men[0]!.e.health = hurt.men[0]!.e.maxHealth * 0.2;
    hurt.tick(0.5);
    expect(spy).toHaveBeenCalledWith(hurt.men[0], 'surrender');
    expect(hurt.men[0]!.elite!.abandoned).toBe(true);

    const whole = world(['elite_gunner']);
    const later = vi.spyOn(whole.o, 'collapse').mockImplementation(() => {});
    whole.tick(ALONE_SECONDS - 0.5);
    expect(later).not.toHaveBeenCalled();
    whole.tick(1.5);
    expect(later).toHaveBeenCalledWith(whole.men[0], 'surrender');
  });

  it('is never the Advisor who gives up', () => {
    const { o, men, tick } = world(['elite_advisor']);
    const spy = vi.spyOn(o, 'collapse').mockImplementation(() => {});
    men[0]!.e.health = 1;
    tick(20);
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not wait while more are on the way', () => {
    const { w, o, tick, men } = world(['elite_trooper']);
    const spy = vi.spyOn(o, 'collapse').mockImplementation(() => {});
    w.enemies.queued = 4;
    men[0]!.e.health = 1;
    tick(8);
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps to its own: no garrison man joins them and no Advisor shares a squad', () => {
    const { system, q } = world(['elite_trooper']);
    expect(system.fits(q, 'elite_smg')).toBe(true);
    expect(system.fits(q, 'elite_advisor')).toBe(false);
    const stranger = new Soldier();
    stranger.squad = new OutpostSquad(2, 'Bravo', q.outpost);
    expect(q.absorb(stranger)).toBe(false);
  });

  it('counts a team in, and says when it is wiped', () => {
    const { o, system, events } = world([]);
    const formed = vi.fn(), wiped = vi.fn();
    events.on('elite:team', formed);
    events.on('elite:teamWiped', wiped);
    const q = new OutpostSquad(3, 'Charlie', o);
    system.muster('blitz', q, 2);
    const men = (['elite_trooper', 'elite_smg'] as const).map((id, i) => {
      const s = new Soldier();
      s.e = body(200 + i, id);
      system.prepare(s, id);
      q.join(s);
      system.enlist(s, q);
      return s;
    });
    expect(formed).toHaveBeenCalledTimes(1);
    expect(men[0]!.elite!.team!.type).toBe('blitz');
    system.detach(men[0]!);
    expect(wiped).not.toHaveBeenCalled();
    system.detach(men[1]!);
    expect(wiped).toHaveBeenCalledWith({ team: 'blitz', squad: 'Charlie' });
    expect(system.teams).toHaveLength(0);
  });

  it('dies by his health, not by one round to the heart or the head', () => {
    const take = (elite: boolean, zone: 'heart' | 'head' | 'lung', fatal: boolean) => {
      const wounds = Object.create(WoundSystem.prototype) as WoundSystem & Record<string, unknown>;
      const mortal = vi.fn();
      Object.assign(wounds, { w: { now: 0 }, record: vi.fn(), mark: vi.fn(), cry: vi.fn(), goMortal: mortal, ring: vi.fn() });
      const s = { elite: elite ? {} : null, injuries: {} };
      const b = { condition: 'healthy', floored: false };
      const dead = (wounds as unknown as { takePlaced(...a: unknown[]): boolean }).takePlaced(s, b, { zone, side: 0, glancing: false }, {}, 0.2, fatal, 60);
      return { dead, mortal: mortal.mock.calls.length };
    };
    expect(take(false, 'heart', false).dead).toBe(true);
    expect(take(false, 'head', false).dead).toBe(true);
    expect(take(false, 'lung', false).mortal).toBe(1);
    expect(take(true, 'heart', false).dead).toBe(false);
    expect(take(true, 'head', false).dead).toBe(false);
    expect(take(true, 'lung', false).mortal).toBe(0);
    expect(take(true, 'head', true).dead).toBe(true);
  });

  it('speaks only keys that exist', () => {
    for (const key of Object.values(ELITE_FOR)) expect(ELITE_LINES).toContain(key);
  });

  it('says his own voice\'s line for the moment, and never a garrison one', () => {
    const events = new EventBus<GameEvents>();
    const heard: CommsLine[] = [];
    events.on('comms:line', l => heard.push({ ...l }));
    const soldiers: Soldier[] = [];
    const w = {
      now: 100, player: { position: new THREE.Vector3(0, 0, -10), velocity: new THREE.Vector3(), speed: 0 },
      enemies: { outpost: { doctrine: { radioSilence: false }, soldiers } },
      ctx: { events, player: { health: 100, maxHealth: 100 }, audio: { play: () => {} } },
    } as unknown as AiWorld;
    const comms = new Comms(w);
    const { system, o } = world([]);
    const q = new OutpostSquad(4, 'Delta', o);
    const [rifle, advisor] = (['elite_trooper', 'elite_advisor'] as const).map((id, i) => {
      const s = new Soldier();
      s.e = body(300 + i, id);
      s.e.center.copy(s.e.position);
      const squad = id === 'elite_advisor' ? new OutpostSquad(5, 'Echo', o) : q;
      system.prepare(s, id);
      squad.join(s);
      system.enlist(s, squad);
      soldiers.push(s);
      return s;
    }) as [Soldier, Soldier];
    comms.say('contact', rifle);
    expect(heard).toHaveLength(1);
    expect(RULES[heard[0]!.row!]!.id).toMatch(/^ch\.elite\.spot\.el1\./);
    expect(VOICES[heard[0]!.voice!]).toBe('el1');
    // A garrison call with no Elite meaning is dropped.
    w.now += 60;
    comms.say('fear', rifle);
    expect(heard).toHaveLength(1);
    // The Advisor has no line for a deserter, and his own for the rest.
    expect(comms.sayElite('deserterWarn', advisor, true)).toBe(-1);
    w.now += 60;
    comms.sayElite('advisorKick', advisor, true);
    expect(RULES[heard.at(-1)!.row!]!.id).toMatch(/^ch\.elite\.advisorKick\.el4\./);
  });
});
