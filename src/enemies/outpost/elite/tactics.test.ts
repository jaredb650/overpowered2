/** The tactics builder's pieces (docs/notes/elite-tactics.md). The fight itself is tools/scripts/elite-tactics-sim.test.ts. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Enemy } from '../../Enemy';
import { ENEMIES } from '../../data';
import { Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import type { Outpost } from '../index';
import type { DamageInfo } from '../../../core/contracts';
import type { KillEvent } from '../../../core/gameplay';
import { freshAdvisor } from './advisors';
import type { EliteHost, EliteTeam } from './module';
import { ELITES, ELITE_TEAMS, type EliteAdaptationId, type EliteId, type EliteTeamId } from './plan';
import { freshSurvival } from './survival';
import { freshTactics, tactics } from './tactics';
import { freshCount, Habits, readHabits, screenShare } from './tac/adapt';
import { crossesBox, DeathSpots, laneBlockedBy, segmentDistance, slotAt, Trail, turnFlat } from './tac/geometry';
import { assignJobs, pickAnchor, rosterKey } from './tac/jobs';
import { FORM } from './tac/numbers';
import { freshBrain, onJob } from './tac/state';
import { Tac } from './tac/tac';

describe('formation sums', () => {
  it('puts a slot with negative z behind a man, whichever way he faces', () => {
    const out = { x: 0, z: 0 };
    slotAt(10, 0, 0, 1, -0.78, -1.5, out);
    expect(out.z).toBeCloseTo(-1.5);
    slotAt(0, 0, 1, 0, 0, -2, out);
    expect(out.x).toBeCloseTo(-2);
  });

  it('every shelter place is inside about 2.5 m, with bodies not overlapping', () => {
    for (const p of FORM.shelter) expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(2.5);
    for (let i = 0; i < FORM.shelter.length; i++) {
      for (let j = i + 1; j < FORM.shelter.length; j++) {
        expect(Math.hypot(FORM.shelter[i]!.x - FORM.shelter[j]!.x, FORM.shelter[i]!.z - FORM.shelter[j]!.z)).toBeGreaterThan(1);
      }
    }
  });

  it('turns the formation no faster than asked, the short way round', () => {
    const f = { x: 0, z: 1 };
    turnFlat(f, 1, 0, 0.5);
    expect(Math.atan2(f.x, f.z)).toBeCloseTo(0.5);
    turnFlat(f, -1, 0, 10);
    expect(f.x).toBeCloseTo(-1);
  });

  it('calls a lane blocked by a body in it, and clear past one beside it, behind it or beyond the target', () => {
    const mate = { x: 0, y: 0, z: 5, r: 0.7 };
    expect(laneBlockedBy(0, 1.4, 0, 0, 1.3, 15, mate)).toBe(true);
    expect(laneBlockedBy(1.2, 1.4, 0, 1.2, 1.3, 15, mate)).toBe(false);
    expect(laneBlockedBy(0, 1.4, 6, 0, 1.3, 15, mate)).toBe(false);
    expect(laneBlockedBy(0, 1.4, 0, 0, 1.3, 4, mate)).toBe(false);
    // Over his head from a deck.
    expect(laneBlockedBy(0, 6, 0, 0, 5, 15, mate)).toBe(false);
    expect(segmentDistance(0, 0, 0, 10, 3, 4)).toBeCloseTo(3);
  });

  it('walks followers back along the way the anchor went, round its corners', () => {
    const t = new Trail(0.3, 32);
    for (let z = 0; z <= 4; z += 0.4) t.push(0, 0, z);
    for (let x = 0.4; x <= 3; x += 0.4) t.push(x, 0, 4);
    const out = { x: 0, y: 0, z: 0 };
    expect(t.at(3, 0, 4, 1.5, out)).toBe(true);
    expect(out.z).toBeCloseTo(4);
    expect(out.x).toBeCloseTo(1.5, 1);
    // Round the corner.
    t.at(3, 0, 4, 4.5, out);
    expect(out.x).toBeCloseTo(0, 1);
    expect(out.z).toBeCloseTo(2.5, 0);
    expect(t.at(3, 0, 4, 40, out)).toBe(false);
  });

  it('knows a way that cuts through a room from one that goes by it', () => {
    expect(crossesBox(-5, 0, 5, 0, -2, -2, 2, 2)).toBe(true);
    expect(crossesBox(-5, 4, 5, 4, -2, -2, 2, 2)).toBe(false);
    expect(crossesBox(-5, 0, -3, 0, -2, -2, 2, 2)).toBe(false);
  });

  it('remembers where friends died, for a while', () => {
    const d = new DeathSpots(4, 2.8);
    d.mark(5, 0, 5, 40);
    expect(d.near(6, 0, 5, 10)).toBe(true);
    expect(d.near(6, 4, 5, 10)).toBe(false);
    expect(d.near(9, 0, 5, 10)).toBe(false);
    expect(d.near(5, 0, 5, 41)).toBe(false);
  });
});

function man(uid: number, id: EliteId): Soldier {
  const s = new Soldier();
  const e = new Enemy();
  e.uid = uid;
  e.id = id;
  e.def = ENEMIES[id];
  e.alive = true;
  e.health = e.maxHealth = e.def.hp;
  e.shield = id === 'elite_riot';
  s.e = e;
  s.role = ELITES[id].role;
  s.def = ELITES[id].kit;
  s.elite = { id, team: null, abandoned: false, aloneSince: -1, special: null, busy: false, tactics: freshTactics(), survival: freshSurvival(), advisor: freshAdvisor() };
  return s;
}

const team = (type: EliteTeamId): Soldier[] => ELITE_TEAMS[type].members.map((id, i) => man(i + 1, id));
const job = (men: Soldier[], id: EliteId, n = 0) => men.filter(m => m.elite!.id === id)[n]!.elite!.tactics;

describe('who does what', () => {
  it('a Phalanx: shield leads, shotgun and SMG behind it, medic in the rear pocket, gun back, rifleman wide', () => {
    const men = team('phalanx');
    const shield = men.find(m => m.elite!.id === 'elite_riot')!;
    const anchor = pickAnchor(men, shield, null, men[0]!);
    expect(anchor).toBe(shield);
    assignJobs(men, anchor, shield, false);
    expect(job(men, 'elite_riot').kind).toBe('point');
    expect(job(men, 'elite_gunner')).toMatchObject({ kind: 'shelter', index: 0, side: -1 });
    expect(job(men, 'elite_smg')).toMatchObject({ kind: 'shelter', index: 1, side: 1 });
    expect(job(men, 'elite_warden')).toMatchObject({ kind: 'shelter', index: 2 });
    expect(job(men, 'elite_lmg').kind).toBe('gun');
    expect(job(men, 'elite_trooper').kind).toBe('flank');
  });

  it('a breach team puts all three shotguns right behind the shield', () => {
    const men = team('breach');
    const shield = men[0]!;
    assignJobs(men, shield, shield, false);
    const places = men.filter(m => m.elite!.id === 'elite_gunner').map(m => m.elite!.tactics.index).sort();
    expect(places).toEqual([0, 1, 2]);
    expect(job(men, 'elite_flamer').index).toBe(3);
    expect(job(men, 'elite_warden').index).toBe(4);
  });

  it('a dead shotgun\'s place is taken, and the roster changes so jobs are dealt again', () => {
    const men = team('phalanx');
    const shield = men.find(m => m.elite!.id === 'elite_riot')!;
    assignJobs(men, shield, shield, false);
    const before = rosterKey(men, true);
    const left = men.filter(m => m.elite!.id !== 'elite_gunner');
    expect(rosterKey(left, true)).not.toBe(before);
    assignJobs(left, shield, shield, false);
    expect(job(left, 'elite_smg').index).toBe(0);
  });

  it('with the shield gone, the gun holds and the rest move by turns', () => {
    const men = team('phalanx').filter(m => m.elite!.id !== 'elite_riot');
    const anchor = pickAnchor(men, null, null, null);
    expect(anchor.elite!.id).toBe('elite_lmg');
    assignJobs(men, anchor, null, true);
    expect(job(men, 'elite_gunner').kind).toBe('bound');
    expect(job(men, 'elite_smg').kind).toBe('bound');
    expect(job(men, 'elite_gunner').index % 2).not.toBe(job(men, 'elite_smg').index % 2);
    expect(job(men, 'elite_warden').kind).toBe('medic');
  });

  it('a team that never had a shield goes wide both ways round its gun', () => {
    const men = team('blitz');
    const anchor = pickAnchor(men, null, null, men[0]!);
    assignJobs(men, anchor, null, false);
    expect(anchor.elite!.id).toBe('elite_lmg');
    const flanks = men.filter(m => m.elite!.tactics.kind === 'flank');
    expect(flanks.length).toBe(3);
    expect(new Set(flanks.map(m => m.elite!.tactics.side)).size).toBe(2);
  });
});

describe('beside the survival side', () => {
  it('leaves a man on a survival job out of the formation', () => {
    const s = man(3, 'elite_gunner');
    expect(onJob(s)).toBe(false);
    (s.elite!.survival as { job?: string }).job = 'drag';
    expect(onJob(s)).toBe(true);
    (s.elite!.survival as { job?: string }).job = 'none';
    expect(onJob(s)).toBe(false);
  });
});

describe('reading his habits', () => {
  const read = (over: Partial<ReturnType<typeof freshCount>>) => [...readHabits({ ...freshCount(), ...over })];

  it('names each habit from a round\'s counts', () => {
    expect(read({ kills: 12, blast: 3 })).toEqual(['explosive']);
    expect(read({ kills: 6, blast: 2 })).toEqual(['explosive']);
    expect(read({ kills: 12, long: 4 })).toEqual(['sniper']);
    expect(read({ kills: 12, melee: 3 })).toEqual(['melee']);
    expect(read({ fight: 40, high: 15 })).toEqual(['vertical']);
    expect(read({ fight: 60, camp: 30 })).toEqual(['camp']);
    expect(read({ calls: 1 })).toEqual(['air']);
    expect(read({ pierce: 3 })).toEqual(['shield']);
    expect(read({ kills: 20, blast: 1, long: 1, melee: 1, fight: 100, high: 5, camp: 10, pierce: 1 })).toEqual([]);
  });

  const host = () => {
    const on = new Set<EliteAdaptationId>();
    const said: [EliteAdaptationId, boolean][] = [];
    const h = {
      outpost: {} as Outpost, soldiers: [], teams: [], round: 12, adaptations: on,
      w: { now: 0, player: { position: new THREE.Vector3(), grounded: true }, ctx: {} },
      adapt: (id: EliteAdaptationId, yes = true) => { if (yes) on.add(id); else on.delete(id); said.push([id, yes]); },
      say: () => -1,
    } as unknown as EliteHost;
    return { h, on, said };
  };

  it('turns a habit on when the next team is in, and drops it after two rounds without it', () => {
    const { h, on, said } = host();
    const habits = new Habits(new Tac(h));
    const kill = (type: string, distance = 5, headshot = false) =>
      habits.killed({ damage: { type, source: 'x' } as DamageInfo, distance, headshot, explosionId: null } as KillEvent);
    for (let i = 0; i < 4; i++) kill('explosive');
    habits.roundCleared();
    expect(on.size).toBe(0);
    habits.announce();
    expect([...on]).toEqual(['explosive']);
    habits.roundCleared();
    expect(on.has('explosive')).toBe(true);
    habits.roundCleared();
    expect(on.has('explosive')).toBe(false);
    expect(said.at(-1)).toEqual(['explosive', false]);
  });

  it('counts long and head shots for the marksman habit, and a blade for the melee one', () => {
    const { h, on } = host();
    const habits = new Habits(new Tac(h));
    const kill = (type: string, source: string, distance: number, headshot = false) =>
      habits.killed({ damage: { type, source } as DamageInfo, distance, headshot, explosionId: null } as KillEvent);
    kill('bullet', 'sabot', 40);
    kill('bullet', 'harrow', 18, true);
    kill('bullet', 'harrow', 30);
    kill('bullet', 'harrow', 31);
    kill('slash', 'sword', 2);
    kill('slash', 'sword', 2);
    kill('slash', 'sword', 2);
    habits.roundCleared();
    habits.announce();
    expect([...on].sort()).toEqual(['melee', 'sniper']);
  });

  it('answers with who comes: a counter-marksman, more shotguns, an extra rocket, and the same count', () => {
    const { h, on } = host();
    const habits = new Habits(new Tac(h));
    for (const id of ['sniper', 'air', 'melee'] as const) on.add(id);
    const blitz = [...ELITE_TEAMS.blitz.members] as EliteId[];
    const phalanx = [...ELITE_TEAMS.phalanx.members] as EliteId[];
    habits.compose('blitz', blitz, 13);
    habits.compose('phalanx', phalanx, 13);
    expect(blitz).toHaveLength(ELITE_TEAMS.blitz.members.length);
    expect(blitz.filter(m => m === 'elite_sniper')).toHaveLength(1);
    expect(blitz.filter(m => m === 'elite_rocketeer')).toHaveLength(1);
    expect(blitz).toContain('elite_gunner');
    expect(blitz).toContain('elite_warden');
    // One counter-marksman and one extra rocket a round: the second team only gets the shotgun.
    expect(phalanx).not.toContain('elite_sniper');
    expect(phalanx.filter(m => m === 'elite_gunner').length).toBeGreaterThan(1);
    expect(phalanx).toContain('elite_riot');
    const advisors = [...ELITE_TEAMS.advisors.members] as EliteId[];
    habits.compose('advisors', advisors, 13);
    expect(advisors).toEqual(ELITE_TEAMS.advisors.members);
  });
});

describe('a blast against a shield', () => {
  it('does the sheltered man part of its harm only once they have learnt it, and only from the front', () => {
    const adaptations = new Set<EliteAdaptationId>();
    const h = { adaptations, w: { now: 0 }, outpost: {} } as unknown as EliteHost;
    const tac = new Tac(h);
    const bearer = man(1, 'elite_riot');
    const behind = man(2, 'elite_gunner');
    bearer.e.position.set(0, 0, 0);
    bearer.e.yaw = 0;
    behind.e.position.set(0.2, 0, -1.5);
    behind.e.center.set(0.2, 1.1, -1.5);
    const t = { serial: 1, type: 'phalanx', members: [bearer, behind], size: 2, joined: 2, squad: {} } as unknown as EliteTeam;
    const brain = freshBrain(t);
    brain.anchor = bearer;
    brain.shielded = true;
    tac.brains.set(1, brain);
    const blast = (dz: number) => ({ type: 'explosive', dir: new THREE.Vector3(0, 0, dz) }) as DamageInfo;
    expect(screenShare(tac, behind, blast(-1))).toBe(1);
    adaptations.add('explosive');
    expect(screenShare(tac, behind, blast(-1))).toBeLessThan(0.5);
    // From behind them there is no shield in the way.
    expect(screenShare(tac, behind, blast(1))).toBe(1);
    expect(screenShare(tac, behind, { type: 'bullet', dir: new THREE.Vector3(0, 0, -1) } as DamageInfo)).toBe(1);
  });
});

describe('the module', () => {
  it('plans every Elite team but the Advisors, and leaves a man with no team to the soldiers\' own brain', () => {
    const h = { adaptations: new Set(), soldiers: [], teams: [], w: {}, outpost: {} } as unknown as EliteHost;
    const m = tactics(h);
    const squad = {} as OutpostSquad;
    const of = (type: EliteTeamId, n: number) => ({ type, members: new Array(n) }) as unknown as EliteTeam;
    expect(m.squadThink!(squad, of('phalanx', 3), 0)).toBe(true);
    expect(m.squadThink!(squad, of('advisors', 3), 0)).toBe(false);
    expect(m.squadThink!(squad, null, 0)).toBe(false);
    const form = m.behaviours![0]!;
    const s = man(9, 'elite_trooper');
    expect(s.elite!.tactics.kind).toBe('none');
    expect(form.score(s.e, {} as never)).toBe(0);
  });

  it('opens the Overtime room-entry guard only while a team has called its entry', () => {
    const q = new OutpostSquad(1, 'Alpha', {} as Outpost);
    expect(q.breachEntryOpen).toBe(false);
    q.eliteEntry = true;
    expect(q.breachEntryOpen).toBe(true);
  });
});
