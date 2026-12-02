/**
 * The eight ARBITRATION modes, each run tick by tick on a fake host: no server, no sockets, no physics, no clock but the
 * one the test turns. Every mode is played on a real layout from src/pvp/mapLayouts.ts, so the rules are checked against
 * the maps they will be played on.
 */
import { describe, expect, it } from 'vitest';
import { PVP_BUTTON } from '../../src/net/pvpWire';
import { PVP_MAP_LAYOUTS } from '../../src/pvp/mapLayouts';
import { PVP_NO_SLOT, type PvpDamageSourceId, type PvpMapLayout, type PvpTeam } from '../../src/pvp/types';
import { createMode, modeFits, PVP_MODE_IDS } from '../modes';
import { AD_CAPTURE_BONUS_SEC, AttackDefendMode } from '../modes/attackDefend';
import { CONQUEST_BLEED_PER_SEC, CONQUEST_MOTOR_POOL_ARMOR, ConquestMode } from '../modes/conquest';
import { CP5_CAPTURE_BONUS_SEC, Cp5Mode } from '../modes/cp5';
import { CTF_RETURN_SEC, CtfMode } from '../modes/ctf';
import { DEMOLISH_DEFUSE_SEC, DEMOLISH_FUSE_SEC, DEMOLISH_HALF_ROUNDS, DEMOLISH_PLANT_SEC, DemolishMode } from '../modes/demolish';
import { FfaMode } from '../modes/ffa';
import { KothMode } from '../modes/koth';
import { TdmMode } from '../modes/tdm';
import { captureMult, type ModeAwardKind, type ModeHost, type ModeKill, type ModePlayer, type PvpModeRules, type V3 } from '../modes/types';

interface P { slot: number; team: PvpTeam; alive: boolean; bot: boolean; pos: V3; buttons: number; vehicleSlot: number }

class Host implements ModeHost {
  timeMs = 0;
  list: P[] = [];
  awards: { slot: number; kind: ModeAwardKind; points: number }[] = [];
  lines: string[] = [];
  blasts: { pos: V3; radius: number; damage: number; source: PvpDamageSourceId }[] = [];
  respawns = 0;
  players(): readonly ModePlayer[] { return this.list; }
  award(slot: number, kind: ModeAwardKind, points: number): void { this.awards.push({ slot, kind, points }); }
  announce(text: string): void { this.lines.push(text); }
  respawnAll(): void { this.respawns++; for (const p of this.list) p.alive = true; }
  explode(pos: V3, radius: number, damage: number, source: PvpDamageSourceId): void { this.blasts.push({ pos, radius, damage, source }); }
  random(): number { return 0; }
  add(team: PvpTeam, pos: readonly number[] = [900, 0, 900]): P {
    const p: P = { slot: this.list.length, team, alive: true, bot: false, pos: [pos[0]!, pos[1]!, pos[2]!], buttons: 0, vehicleSlot: -1 };
    this.list.push(p);
    return p;
  }
}

/** Far from every objective of every map. */
const AWAY: V3 = [900, 0, 900];
const put = (p: P, at: readonly number[]): void => { p.pos = [at[0]!, at[1]!, at[2]!]; };

/** Runs the mode for `seconds` in steps of a tenth of a second. Returns the seconds run before `until` came true, or -1. */
function run(mode: PvpModeRules, host: Host, seconds: number, until?: () => boolean, stepMs = 100): number {
  for (let t = 0; t < seconds * 1000; t += stepMs) {
    host.timeMs += stepMs;
    mode.tick(stepMs, host);
    if (until?.()) return (t + stepMs) / 1000;
  }
  return until ? -1 : seconds;
}

const kill = (killer: P | null, victim: P, source: PvpDamageSourceId = 'smg'): ModeKill => ({
  killer: killer ? killer.slot : PVP_NO_SLOT, victim: victim.slot, killerTeam: killer ? killer.team : victim.team, victimTeam: victim.team, source,
  headshot: false, pos: [victim.pos[0], victim.pos[1], victim.pos[2]],
});

const layout = (id: string): PvpMapLayout => PVP_MAP_LAYOUTS[id]!;
const NOW = { warmupSec: 0, roundEndSec: 1, halftimeSec: 1 };

function start<T extends PvpModeRules>(mode: T, host: Host): T {
  mode.start(host);
  // Two ticks: the first leaves warmup, the second is the first of the round.
  run(mode, host, 0.2);
  return mode;
}

describe('the mode factory', () => {
  it('makes each of the eight modes from its id', () => {
    expect(PVP_MODE_IDS).toEqual(['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish']);
    const made = PVP_MODE_IDS.map(id => createMode(id, layout('faultline'), { modeOptions: {} }));
    expect(made.map(m => m.id)).toEqual(PVP_MODE_IDS);
    expect(made[0]).toBeInstanceOf(TdmMode);
    expect(made[1]).toBeInstanceOf(FfaMode);
    expect(made[2]).toBeInstanceOf(Cp5Mode);
    expect(made[3]).toBeInstanceOf(AttackDefendMode);
    expect(made[4]).toBeInstanceOf(ConquestMode);
    expect(made[5]).toBeInstanceOf(KothMode);
    expect(made[6]).toBeInstanceOf(CtfMode);
    expect(made[7]).toBeInstanceOf(DemolishMode);
    expect(() => createMode('nope' as never, layout('killhouse'))).toThrow(RangeError);
  });

  it('reads its options from a server config or takes them bare', () => {
    expect(createMode('tdm', layout('killhouse'), { modeOptions: { scoreLimit: 20 } }).scoreLimit).toBe(20);
    expect(createMode('tdm', layout('killhouse'), { scoreLimit: 30 }).scoreLimit).toBe(30);
    expect(createMode('tdm', layout('killhouse')).scoreLimit).toBe(75);
  });

  it('starts every mode in warmup on every map that recommends it, with objectives the wire can carry', () => {
    for (const map of Object.values(PVP_MAP_LAYOUTS)) {
      for (const id of map.recommendedModes) {
        expect(modeFits(id, map), `${id} on ${map.mapId}`).toBeNull();
        const host = new Host();
        host.add(1); host.add(2);
        const mode = createMode(id, map, NOW);
        mode.start(host);
        expect(mode.phase).toBe('warmup');
        run(mode, host, 1);
        expect(mode.phase, `${id} on ${map.mapId}`).toBe('live');
        for (const o of mode.objectives()) {
          expect(o.id).toBeGreaterThanOrEqual(0);
          expect(o.id).toBeLessThan(256);
          expect(o.progress).toBeGreaterThanOrEqual(0);
          expect(o.progress).toBeLessThanOrEqual(1);
          expect(o.pos.every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  it('says why a mode does not fit a map with nothing for it', () => {
    const bare: PvpMapLayout = { ...layout('killhouse'), controlPoints: [], latticeEdges: [], bombSites: [] };
    expect(modeFits('cp5', bare)).toMatch(/control points/);
    expect(modeFits('conquest', bare)).toMatch(/lattice/);
    expect(modeFits('demolish', bare)).toMatch(/bomb sites/);
    expect(modeFits('tdm', bare)).toBeNull();
  });
});

describe('Team Deathmatch', () => {
  it('is first to 75 kills, and only kills of the other side count', () => {
    const host = new Host();
    const a = host.add(1), a2 = host.add(1), b = host.add(2);
    const mode = start(new TdmMode(layout('sandglass'), NOW), host);
    expect(mode.phase).toBe('live');
    expect(mode.scoreLimit).toBe(75);
    expect(host.respawns).toBe(1);
    // Not points: a team kill, a suicide, the world.
    mode.onKill(kill(a, a2), host);
    mode.onKill(kill(a, a), host);
    mode.onKill(kill(null, b, 'fall'), host);
    expect([mode.scoreA, mode.scoreB]).toEqual([0, 0]);
    mode.onKill(kill(b, a), host);
    expect(mode.scoreB).toBe(1);
    for (let i = 0; i < 74; i++) mode.onKill(kill(a, b), host);
    expect(mode.scoreA).toBe(74);
    expect(mode.phase).toBe('live');
    mode.onKill(kill(a, b), host);
    expect(mode.scoreA).toBe(75);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(1);
    expect(mode.damageEnabled()).toBe(false);
    // The match is over: nothing more is scored.
    mode.onKill(kill(a, b), host);
    expect(mode.scoreA).toBe(75);
  });

  it('ends after 10 minutes with the side ahead, or a draw', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new TdmMode(layout('sandglass'), NOW), host);
    expect(mode.timeLeftMs).toBeGreaterThan(599_000);
    mode.onKill(kill(b, a), host);
    mode.onKill(kill(b, a), host);
    mode.onKill(kill(a, b), host);
    expect(run(mode, host, 601, () => mode.phase === 'postmatch', 1000)).toBeGreaterThan(598);
    expect(mode.winner).toBe(2);

    const drawn = start(new TdmMode(layout('sandglass'), { ...NOW, timeLimitSec: 30 }), host);
    run(drawn, host, 31);
    expect(drawn.phase).toBe('postmatch');
    expect(drawn.winner).toBe(0);
  });

  it('brings the dead back after three seconds, at their own side\'s spawns', () => {
    const host = new Host();
    const a = host.add(1);
    const mode = start(new TdmMode(layout('sandglass'), NOW), host);
    expect(mode.canRespawn(a)).toBe(true);
    expect(mode.respawnDelayMs(a, 12_345)).toBe(3000);
    expect(mode.spawnPoints(1)).toEqual(layout('sandglass').spawnsA);
    expect(mode.spawnPoints(2)).toEqual(layout('sandglass').spawnsB);
    expect(mode.pointOwner('a')).toBeNull();
  });
});

describe('Free-For-All', () => {
  it('is first to 30 kills, every player against every other', () => {
    const host = new Host();
    const p = [host.add(0), host.add(0), host.add(0)];
    const mode = start(new FfaMode(layout('killhouse'), NOW), host);
    expect(mode.ffa).toBe(true);
    expect(mode.scoreLimit).toBe(30);
    expect(mode.spawnPoints(0)).toBe(layout('killhouse').spawnsFfa);
    for (let i = 0; i < 12; i++) mode.onKill(kill(p[1]!, p[0]!), host);
    for (let i = 0; i < 29; i++) mode.onKill(kill(p[2]!, p[0]!), host);
    mode.onKill(kill(p[0]!, p[0]!), host);
    // The leader's kills and the runner-up's.
    expect([mode.scoreA, mode.scoreB]).toEqual([29, 12]);
    expect(mode.phase).toBe('live');
    mode.onKill(kill(p[2]!, p[1]!), host);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winnerSlot).toBe(2);
    expect(mode.winner).toBe(0);
  });

  it('ends after 8 minutes with the leader, and with nobody on a tie', () => {
    const host = new Host();
    const p = [host.add(0), host.add(0)];
    const mode = start(new FfaMode(layout('killhouse'), NOW), host);
    expect(mode.timeLeftMs).toBeGreaterThan(479_000);
    mode.onKill(kill(p[1]!, p[0]!), host);
    run(mode, host, 481, () => mode.phase === 'postmatch', 1000);
    expect(mode.winnerSlot).toBe(1);

    const tied = start(new FfaMode(layout('killhouse'), { ...NOW, timeLimitSec: 20 }), host);
    tied.onKill(kill(p[1]!, p[0]!), host);
    tied.onKill(kill(p[0]!, p[1]!), host);
    run(tied, host, 21);
    expect(tied.phase).toBe('postmatch');
    expect(tied.winnerSlot).toBe(PVP_NO_SLOT);
  });
});

describe('5-Point Push', () => {
  const map = layout('sandglass');
  const at = (i: number): readonly number[] => map.controlPoints![i]!.pos;

  it('opens only the front line: a point further up the chain cannot be taken', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new Cp5Mode(map, NOW), host);
    expect(mode.chain.map(p => p.owner)).toEqual([1, 1, 0, 2, 2]);
    expect(mode.mayCapture(2, 1)).toBe(true);
    expect(mode.mayCapture(2, 2)).toBe(true);
    expect(mode.mayCapture(3, 1)).toBe(false);
    expect(mode.mayCapture(1, 2)).toBe(false);
    expect(mode.objectives().map(o => o.locked)).toEqual([true, true, false, true, true]);
    // Team A stands on D, two points ahead of the line, for half a minute: nothing.
    put(a, at(3));
    put(b, AWAY);
    run(mode, host, 30);
    expect(mode.chain[3]!.owner).toBe(2);
    expect(mode.chain[3]!.progress).toBe(0);
    expect(host.awards).toEqual([]);
  });

  it('takes a point faster with more players on it, and not at all while it is contested', () => {
    const seconds = (n: number): number => {
      const host = new Host();
      for (let i = 0; i < n; i++) host.add(1, at(2));
      host.add(2);
      const mode = start(new Cp5Mode(map, NOW), host);
      return run(mode, host, 30, () => mode.chain[2]!.owner === 1);
    };
    const one = seconds(1), two = seconds(2), three = seconds(3);
    expect(one).toBeCloseTo(map.controlPoints![2]!.captureSeconds, 0);
    expect(two).toBeCloseTo(one / captureMult(2), 0);
    expect(three).toBeLessThan(two);
    expect(captureMult(1)).toBe(1);
    expect(captureMult(2)).toBe(1.5);
    expect(captureMult(50)).toBe(3);

    const host = new Host();
    const a = host.add(1, at(2)), b = host.add(2, at(2));
    const mode = start(new Cp5Mode(map, NOW), host);
    run(mode, host, 20);
    expect(mode.chain[2]!.owner).toBe(0);
    expect(mode.chain[2]!.progress).toBe(0);
    expect(mode.objectives()[2]!.contested).toBe(true);
    // The defender steps off: the bar fills. A dead player and one in a vehicle hold nothing.
    put(b, AWAY);
    a.vehicleSlot = 3;
    run(mode, host, 10);
    expect(mode.chain[2]!.progress).toBe(0);
    a.vehicleSlot = -1;
    a.alive = false;
    run(mode, host, 10);
    expect(mode.chain[2]!.progress).toBe(0);
    a.alive = true;
    expect(run(mode, host, 10, () => mode.chain[2]!.owner === 1)).toBeGreaterThan(0);
  });

  it('adds time for a capture, pays the capturers, and moves the front line on', () => {
    const host = new Host();
    const a = host.add(1, at(2)), a2 = host.add(1, at(2)), b = host.add(2);
    const mode = start(new Cp5Mode(map, NOW), host);
    run(mode, host, 100, () => false);
    const before = mode.timeLeftMs;
    // (Already taken in the first seconds of that run.)
    expect(mode.chain[2]!.owner).toBe(1);
    expect(host.awards.filter(w => w.kind === 'capture').map(w => [w.slot, w.points])).toEqual([[a.slot, 200], [a2.slot, 200]]);
    expect(mode.mayCapture(3, 1)).toBe(true);
    expect(mode.mayCapture(2, 2)).toBe(true);
    expect(mode.mayCapture(1, 2)).toBe(false);
    expect(mode.pointOwner('c')).toBe(1);
    put(a, at(3)); put(a2, AWAY);
    run(mode, host, 30, () => mode.chain[3]!.owner === 1);
    expect(mode.timeLeftMs).toBeGreaterThan(before + CP5_CAPTURE_BONUS_SEC * 1000 - 9000);
    // The line has moved: Team B's front is D now. C is behind it and cannot be touched.
    expect(mode.mayCapture(3, 2)).toBe(true);
    expect(mode.mayCapture(2, 2)).toBe(false);
    put(a, AWAY); put(b, at(2));
    run(mode, host, 30);
    expect(mode.chain[2]!.owner).toBe(1);
    put(b, at(3));
    run(mode, host, 30, () => mode.chain[3]!.owner === 2);
    expect(mode.chain[3]!.owner).toBe(2);
    // E is cut off for Team A again: D must be theirs first.
    expect(mode.mayCapture(4, 1)).toBe(false);
  });

  it('gives the round to the team that holds all five, and the match to the first to two', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new Cp5Mode(map, NOW), host);
    const sweep = (): void => {
      for (const i of [2, 3, 4]) { put(a, at(i)); expect(run(mode, host, 40, () => mode.chain[i]!.owner === 1)).toBeGreaterThan(0); }
    };
    sweep();
    expect(mode.phase).toBe('round_end');
    expect(mode.winner).toBe(1);
    expect([mode.scoreA, mode.scoreB]).toEqual([1, 0]);
    put(a, AWAY);
    run(mode, host, 2);
    // A new round: the points are back where they started and everyone is brought back.
    expect(mode.phase).toBe('live');
    expect(mode.round).toBe(2);
    expect(mode.chain.map(p => p.owner)).toEqual([1, 1, 0, 2, 2]);
    expect(host.respawns).toBe(2);
    sweep();
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(1);
    expect(mode.scoreA).toBe(2);
    void b;
  });

  it('holds the clock at zero while a capture is under way, then gives the round to whoever holds more', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new Cp5Mode(map, { ...NOW, timeLimitSec: 20 }), host);
    put(a, at(2));
    run(mode, host, 8);
    expect(mode.chain[2]!.owner).toBe(1);
    // Both teams are on D as the clock runs out: a fight over a point holds the round open.
    put(a, at(3)); put(b, at(3));
    run(mode, host, 40);
    expect(mode.timeLeftMs).toBe(0);
    expect(mode.phase).toBe('live');
    expect(mode.chain[3]!.contested).toBe(true);
    // Team A gives it up. With nobody capturing, the round ends: three points to two.
    put(a, AWAY);
    expect(run(mode, host, 30, () => mode.phase !== 'live')).toBeGreaterThan(0);
    expect(mode.phase).toBe('round_end');
    expect(mode.chain.filter(p => p.owner === 1).length).toBe(3);
    expect(mode.winner).toBe(1);
    expect([mode.scoreA, mode.scoreB]).toEqual([1, 0]);
  });

  it('spawns a team in waves, and reads its chain from a vehicle map', () => {
    const host = new Host();
    const a = host.add(1);
    const mode = start(new Cp5Mode(map, NOW), host);
    // Never sooner than a death cam, always on a wave.
    for (const now of [0, 1000, 2999, 3001, 5999, 6000, 7777]) {
      const wait = mode.respawnDelayMs(a, now);
      expect(wait).toBeGreaterThanOrEqual(3000);
      expect(wait).toBeLessThanOrEqual(9000);
      expect((now + wait) % 6000).toBe(0);
    }
    const front = new Cp5Mode(layout('frontline'), NOW);
    expect(front.chain.map(p => p.id)).toEqual(['north_warpgate', 'fuel_depot', 'bridgehead', 'foundry', 'south_warpgate']);
    front.start(host);
    expect(front.chain.map(p => p.owner)).toEqual([1, 0, 0, 0, 2]);
    expect(front.mayCapture(1, 1)).toBe(true);
    expect(front.mayCapture(2, 1)).toBe(false);
    expect(front.mayCapture(3, 2)).toBe(true);
  });
});

describe('Attack / Defend', () => {
  const map = layout('holdfast');
  const point = (id: string): readonly number[] => map.controlPoints!.find(p => p.id === id)!.pos;

  it('opens one stage at a time, to the attackers only, and a sector taken stays taken', () => {
    const host = new Host();
    const a = host.add(1), d = host.add(2);
    const mode = start(new AttackDefendMode(map, NOW), host);
    expect(mode.attackers).toBe(1);
    expect(mode.stages.map(s => s.map(p => p.id))).toEqual([['main_gate', 'west_gate'], ['square', 'salt_street'], ['quay', 'harbour']]);
    expect(mode.scoreLimit).toBe(6);
    // Stage 2 is shut while stage 1 stands.
    put(a, point('square'));
    run(mode, host, 20);
    expect(mode.pointOwner('square')).toBe(2);
    expect(mode.objectives().find(o => o.id === map.controlPoints!.findIndex(p => p.id === 'square'))!.locked).toBe(true);
    const clock = mode.timeLeftMs;
    put(a, point('main_gate'));
    expect(run(mode, host, 20, () => mode.pointOwner('main_gate') === 1)).toBeGreaterThan(0);
    expect(mode.timeLeftMs).toBeGreaterThan(clock + AD_CAPTURE_BONUS_SEC * 1000 - 12_000);
    expect(mode.stage).toBe(0);
    // The defenders cannot take it back.
    put(a, AWAY); put(d, point('main_gate'));
    run(mode, host, 30);
    expect(mode.pointOwner('main_gate')).toBe(1);
    put(d, AWAY); put(a, point('west_gate'));
    run(mode, host, 20, () => mode.stage === 1);
    expect(mode.stage).toBe(1);
    expect(mode.scoreA).toBe(2);
    expect(host.awards.filter(w => w.kind === 'capture')).toHaveLength(2);
    expect(host.lines.some(l => /Stage 2 is open/.test(l))).toBe(true);
  });

  it('gives a half to the defenders when the clock runs out, swaps sides at halftime, and ends early once the second attackers are ahead', () => {
    const host = new Host();
    const one = host.add(1), two = host.add(2);
    const mode = start(new AttackDefendMode(map, { ...NOW, timeLimitSec: 30 }), host);
    put(one, point('main_gate'));
    run(mode, host, 12, () => mode.pointOwner('main_gate') === 1);
    put(one, AWAY);
    // One sector, then nothing more: the clock (30 s and the bonus) runs down.
    run(mode, host, 200, () => mode.phase === 'halftime');
    expect(mode.phase).toBe('halftime');
    expect(mode.winner).toBe(2);
    expect(mode.results[0]).toMatchObject({ attackers: 1, sectors: 1, all: false });
    run(mode, host, 2);
    // Second half: Team B attacks, from the attackers' spawns, against sectors that are all standing again.
    expect(mode.phase).toBe('live');
    expect(mode.round).toBe(2);
    expect(mode.attackers).toBe(2);
    // (The base spawns: a forward spawn opens only once its sector is the team's.)
    expect(mode.spawnPoints(2)).toEqual(map.spawnsA.filter(s => !s.controlPoint));
    expect(mode.spawnPoints(1).every(s => map.spawnsB.includes(s))).toBe(true);
    expect(mode.spawnPoints(1).length).toBeGreaterThan(0);
    expect(mode.stages.flat().every(p => p.owner === 1)).toBe(true);
    put(two, point('main_gate'));
    run(mode, host, 20, () => mode.pointOwner('main_gate') === 2);
    expect(mode.phase).toBe('live');
    put(two, point('west_gate'));
    run(mode, host, 20, () => mode.phase === 'postmatch');
    // Two sectors to one: the second attackers have it, and the half stops there.
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(2);
    expect([mode.scoreA, mode.scoreB]).toEqual([1, 2]);
  });

  it('gives a half to the attackers who take the last stage, and the match to whoever took more', () => {
    const host = new Host();
    const one = host.add(1), two = host.add(2);
    const mode = start(new AttackDefendMode(map, NOW), host);
    for (const id of ['main_gate', 'west_gate', 'square', 'salt_street', 'quay', 'harbour']) {
      put(one, point(id));
      expect(run(mode, host, 30, () => mode.pointOwner(id) === 1), id).toBeGreaterThan(0);
    }
    expect(mode.phase).toBe('halftime');
    expect(mode.winner).toBe(1);
    expect(mode.results[0]).toMatchObject({ sectors: 6, all: true });
    put(one, AWAY);
    run(mode, host, 2);
    // Team B takes nothing, and its clock runs out.
    run(mode, host, 300, () => mode.phase === 'postmatch', 500);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(1);
    expect([mode.scoreA, mode.scoreB]).toEqual([6, 0]);
    void two;
  });

  it('holds the clock while the attackers are on a sector, and sends attackers back in sooner than defenders', () => {
    const host = new Host();
    const one = host.add(1), two = host.add(2);
    const mode = start(new AttackDefendMode(map, { ...NOW, timeLimitSec: 10 }), host);
    // Both on the gate: contested, so nothing is taken, but the attackers are there and the half does not end.
    put(one, point('main_gate')); put(two, point('main_gate'));
    run(mode, host, 30);
    expect(mode.timeLeftMs).toBe(0);
    expect(mode.phase).toBe('live');
    put(one, AWAY);
    run(mode, host, 30, () => mode.phase !== 'live');
    expect(mode.phase).toBe('halftime');
    expect(mode.winner).toBe(2);
    expect(mode.respawnDelayMs(one, 0) % 5000).toBe(0);
    expect(mode.respawnDelayMs(two, 0) % 8000).toBe(0);
    expect(mode.respawnDelayMs(two, 0)).toBeGreaterThanOrEqual(mode.respawnDelayMs(one, 0));
  });

  it('reads its stages from an infantry map\'s control points', () => {
    const mode = new AttackDefendMode(layout('bank'), NOW);
    expect(mode.stages.length).toBe(3);
    expect(mode.totalSectors).toBe(layout('bank').controlPoints!.length);
    expect(mode.firstAttackers).toBe(1);
  });
});

describe('Lattice Conquest', () => {
  const map = layout('frontline');
  const point = (id: string): readonly number[] => map.controlPoints!.find(p => p.id === id)!.pos;

  it('enforces the lattice: only a facility joined to one the team holds can be taken', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new ConquestMode(map, NOW), host);
    const index = (id: string): number => mode.points.findIndex(p => p.id === id);
    expect(mode.pointOwner('north_warpgate')).toBe(1);
    expect(mode.pointOwner('south_warpgate')).toBe(2);
    expect(mode.mayCapture(index('fuel_depot'), 1)).toBe(true);
    expect(mode.mayCapture(index('radar_array'), 1)).toBe(true);
    for (const id of ['bridgehead', 'hangar_bay', 'foundry', 'south_warpgate']) expect(mode.mayCapture(index(id), 1), id).toBe(false);
    for (const id of ['hangar_bay', 'foundry']) expect(mode.mayCapture(index(id), 2), id).toBe(true);
    expect(mode.mayCapture(index('fuel_depot'), 2)).toBe(false);
    // Team A stands on the bridgehead, which no line joins to anything of theirs: a minute of nothing.
    put(a, point('bridgehead'));
    run(mode, host, 60);
    expect(mode.pointOwner('bridgehead')).toBe(0);
    expect(mode.points[index('bridgehead')]!.progress).toBe(0);
    // The fuel depot is joined to their warpgate. Taking it joins them to the bridgehead and the hangar.
    put(a, point('fuel_depot'));
    expect(run(mode, host, 20, () => mode.pointOwner('fuel_depot') === 1)).toBeCloseTo(8, 0);
    expect(mode.mayCapture(index('bridgehead'), 1)).toBe(true);
    expect(mode.mayCapture(index('hangar_bay'), 1)).toBe(true);
    expect(mode.mayCapture(index('foundry'), 1)).toBe(false);
    put(a, point('bridgehead'));
    expect(run(mode, host, 20, () => mode.pointOwner('bridgehead') === 1)).toBeGreaterThan(0);
    expect(host.awards.filter(w => w.kind === 'capture' && w.slot === a.slot)).toHaveLength(2);
    void b;
  });

  it('bleeds the tickets of the side that holds fewer facilities, and takes one for every death', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new ConquestMode(map, NOW), host);
    expect([mode.scoreA, mode.scoreB, mode.scoreLimit]).toEqual([500, 500, 500]);
    // Level on facilities: no bleed.
    run(mode, host, 10);
    expect([mode.scoreA, mode.scoreB]).toEqual([500, 500]);
    put(a, point('fuel_depot'));
    run(mode, host, 20, () => mode.pointOwner('fuel_depot') === 1);
    put(a, AWAY);
    const start2 = mode.tickets[2];
    run(mode, host, 10);
    // Two facilities to one: Team B loses 0.4 a second.
    expect(start2 - mode.tickets[2]).toBeCloseTo(CONQUEST_BLEED_PER_SEC * 10, 1);
    expect(mode.tickets[1]).toBe(500);
    put(a, point('radar_array'));
    run(mode, host, 20, () => mode.pointOwner('radar_array') === 1);
    put(a, AWAY);
    const start3 = mode.tickets[2];
    run(mode, host, 10);
    // Three to one: twice as fast.
    expect(start3 - mode.tickets[2]).toBeCloseTo(CONQUEST_BLEED_PER_SEC * 2 * 10, 1);
    mode.onKill(kill(b, a), host);
    mode.onKill(kill(b, a), host);
    expect(mode.tickets[1]).toBe(498);
    expect(mode.scoreA).toBe(498);
  });

  it('gives what each facility is for to the team that holds it, and to nobody else', () => {
    const host = new Host();
    const a = host.add(1);
    const mode = start(new ConquestMode(map, NOW), host);
    for (const team of [1, 2] as const) {
      for (const kind of ['motor_pool', 'airfield', 'mech_bay', 'uplink'] as const) expect(mode.facilityHeld(team, kind), `${team} ${kind}`).toBe(false);
      expect(mode.spawnArmorBonus(team)).toBe(0);
      expect(mode.streakScoreMult(team)).toBe(1);
      expect(mode.reconPulseSec(team)).toBe(0);
    }
    const take = (id: string): void => {
      put(a, point(id));
      expect(run(mode, host, 30, () => mode.pointOwner(id) === 1), id).toBeGreaterThan(0);
    };
    take('fuel_depot');
    expect(mode.facilityHeld(1, 'motor_pool')).toBe(true);
    expect(mode.spawnArmorBonus(1)).toBe(CONQUEST_MOTOR_POOL_ARMOR);
    expect(mode.facilityHeld(1, 'airfield')).toBe(false);
    take('radar_array');
    expect(mode.facilityHeld(1, 'uplink')).toBe(true);
    expect(mode.streakScoreMult(1)).toBe(1.25);
    expect(mode.reconPulseSec(1)).toBe(20);
    take('hangar_bay');
    expect(mode.facilityHeld(1, 'airfield')).toBe(true);
    expect(mode.facilityHeld(1, 'mech_bay')).toBe(false);
    take('foundry');
    expect(mode.facilityHeld(1, 'mech_bay')).toBe(true);
    for (const kind of ['motor_pool', 'airfield', 'mech_bay', 'uplink'] as const) expect(mode.facilityHeld(2, kind)).toBe(false);
    expect(mode.spawnArmorBonus(2)).toBe(0);
    // Where a map has no facility of a kind, nothing is locked behind it.
    const plain = new ConquestMode(layout('badlands'), NOW);
    plain.start(host);
    const kinds = new Set(layout('badlands').controlPoints!.map(p => p.facility));
    for (const kind of ['motor_pool', 'airfield', 'mech_bay', 'uplink'] as const) if (!kinds.has(kind)) expect(plain.facilityHeld(2, kind)).toBe(true);
  });

  it('ends when a side runs out of tickets, or with the side that has more when the clock stops', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new ConquestMode(map, { ...NOW, tickets: 20 }), host);
    expect([mode.scoreA, mode.scoreB]).toEqual([20, 20]);
    put(a, point('fuel_depot'));
    run(mode, host, 20, () => mode.pointOwner('fuel_depot') === 1);
    for (let i = 0; i < 12; i++) mode.onKill(kill(a, b), host);
    expect(mode.phase).toBe('live');
    expect(run(mode, host, 60, () => mode.phase === 'postmatch')).toBeGreaterThan(0);
    expect(mode.winner).toBe(1);
    expect(mode.scoreB).toBe(0);

    const timed = start(new ConquestMode(map, { ...NOW, timeLimitSec: 30 }), host);
    put(a, AWAY);
    timed.onKill(kill(b, a), host);
    run(timed, host, 31);
    expect(timed.phase).toBe('postmatch');
    expect(timed.winner).toBe(2);
  });

  it('opens a forward spawn only while its point is held, and never locks a team out of the map', () => {
    const forward: PvpMapLayout = { ...map, spawnsA: [...map.spawnsA, { pos: [-186, 0, -60], yaw: 0, controlPoint: 'fuel_depot' }] };
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new ConquestMode(forward, NOW), host);
    expect(mode.spawnPoints(1).some(s => s.controlPoint === 'fuel_depot')).toBe(false);
    put(a, point('fuel_depot'));
    run(mode, host, 20, () => mode.pointOwner('fuel_depot') === 1);
    expect(mode.spawnPoints(1).some(s => s.controlPoint === 'fuel_depot')).toBe(true);
    expect(mode.spawnPoints(2).some(s => s.controlPoint === 'fuel_depot')).toBe(false);
    // Team B loses everything: its own warpgate is still open to it.
    for (const p of mode.points) if (p.owner === 2) p.owner = 1;
    const home = mode.points.findIndex(p => p.id === 'south_warpgate');
    expect(mode.mayCapture(home, 2)).toBe(true);
    expect(mode.mayCapture(mode.points.findIndex(p => p.id === 'bridgehead'), 2)).toBe(false);
    void b;
  });
});

describe('King of the Hill', () => {
  const map = layout('killhouse');

  it('runs a team\'s clock while it is alone on the hill, and wins at 180 seconds', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new KothMode(map, NOW), host);
    expect(mode.hills).toHaveLength(1);
    expect(mode.scoreLimit).toBe(180);
    const hill = mode.hill!.def.pos;
    put(a, hill);
    run(mode, host, 60);
    expect(mode.scoreA).toBe(60);
    expect(mode.objectives()[0]).toMatchObject({ kind: 'hill', owner: 1, contested: false, locked: false });
    // Both on it: neither clock moves.
    put(b, hill);
    run(mode, host, 30);
    expect([mode.scoreA, mode.scoreB]).toEqual([60, 0]);
    expect(mode.objectives()[0]!.contested).toBe(true);
    // Team B alone.
    put(a, AWAY);
    run(mode, host, 45);
    expect([mode.scoreA, mode.scoreB]).toEqual([60, 45]);
    // Nobody: nothing.
    put(b, AWAY);
    run(mode, host, 20);
    expect([mode.scoreA, mode.scoreB]).toEqual([60, 45]);
    put(a, hill);
    expect(run(mode, host, 130, () => mode.phase === 'postmatch')).toBeCloseTo(120, 0);
    expect(mode.winner).toBe(1);
    expect(mode.scoreA).toBe(180);
    // A point a second held, roughly: 60 + 120 seconds of it.
    expect(host.awards.filter(w => w.kind === 'hill' && w.slot === a.slot).length).toBeGreaterThan(170);
  });

  it('moves the hill round the map when it rotates', () => {
    const host = new Host();
    const a = host.add(1);
    const mode = start(new KothMode(map, { ...NOW, kothRotate: true, kothRotateSec: 10 }), host);
    expect(mode.hills.length).toBe(map.controlPoints!.length);
    expect(mode.active).toBe(0);
    expect(mode.objectives().map(o => o.locked)).toEqual([false, true, true, true, true]);
    put(a, mode.hills[0]!.def.pos);
    run(mode, host, 9);
    expect(mode.scoreA).toBe(9);
    run(mode, host, 2);
    expect(mode.active).toBe(1);
    expect(mode.objectives().map(o => o.locked)).toEqual([true, false, true, true, true]);
    // Standing on the old hill is worth nothing now.
    const held = mode.scoreA;
    run(mode, host, 5);
    expect(mode.scoreA).toBe(held);
    expect(host.lines.some(l => /The claim moves/.test(l))).toBe(true);
  });

  it('ends on the clock with the side that held longer, and reads a vehicle map\'s own hill', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new KothMode(map, { ...NOW, timeLimitSec: 40 }), host);
    put(b, mode.hill!.def.pos);
    run(mode, host, 25);
    put(b, AWAY);
    run(mode, host, 20);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(2);
    expect(new KothMode(layout('faultline'), NOW).hills.map(h => h.id)).toEqual(['relay']);
    expect(new KothMode(layout('holdfast'), NOW).hills.map(h => h.id)).toEqual(['square']);
    void a;
  });
});

describe('Capture the Flag', () => {
  const map = layout('spindle');
  const baseA = map.flagSpawns!.a, baseB = map.flagSpawns!.b;

  it('scores when the other team\'s flag is carried home, and only while your own is there', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new CtfMode(map, NOW), host);
    expect(mode.scoreLimit).toBe(3);
    expect(mode.objectives().map(o => [o.kind, o.owner, o.carrier])).toEqual([['flag', 1, PVP_NO_SLOT], ['flag', 2, PVP_NO_SLOT]]);
    put(a, baseB);
    run(mode, host, 0.2);
    expect(mode.isCarrier(a.slot)).toBe(true);
    expect(mode.objectives()[1]).toMatchObject({ carrier: a.slot, capturer: 1 });
    expect(host.awards.at(-1)).toMatchObject({ slot: a.slot, kind: 'flag_pickup' });
    // The flag goes where its carrier goes.
    put(a, [10, 0, 0]);
    run(mode, host, 0.2);
    expect(mode.flagOf(2).pos).toEqual([10, 0, 0]);
    // Team B takes Team A's flag meanwhile: Team A cannot score with its own flag gone.
    put(b, baseA);
    run(mode, host, 0.2);
    expect(mode.isCarrier(b.slot)).toBe(true);
    put(a, baseA);
    run(mode, host, 1);
    expect(mode.scoreA).toBe(0);
    // Team B's carrier dies; Team A touches its own flag where it fell, which sends it home.
    put(b, [20, 0, 5]);
    run(mode, host, 0.2);
    b.alive = false;
    mode.onKill(kill(a, b), host);
    expect(mode.flagOf(1)).toMatchObject({ state: 'dropped', pos: [20, 0, 5] });
    expect(mode.objectives()[0]!.contested).toBe(true);
    put(a, [20, 0, 5]);
    run(mode, host, 0.2);
    expect(mode.flagOf(1).state).toBe('home');
    expect(host.awards.at(-1)).toMatchObject({ slot: a.slot, kind: 'flag_return' });
    // Now the capture counts.
    put(a, baseA);
    run(mode, host, 0.2);
    expect(mode.scoreA).toBe(1);
    expect(mode.isCarrier(a.slot)).toBe(false);
    expect(mode.flagOf(2)).toMatchObject({ state: 'home', pos: [baseB[0], baseB[1], baseB[2]] });
    expect(host.awards.at(-1)).toMatchObject({ slot: a.slot, kind: 'flag_capture', points: 200 });
  });

  it('sends a dropped flag home after 20 seconds, and lets the other team pick it up before then', () => {
    const host = new Host();
    const a = host.add(1), a2 = host.add(1), b = host.add(2);
    const mode = start(new CtfMode(map, NOW), host);
    put(a, baseB);
    run(mode, host, 0.2);
    put(a, [0, 0, 10]);
    run(mode, host, 0.2);
    a.alive = false;
    mode.onKill(kill(b, a), host);
    put(a, AWAY);
    expect(mode.flagOf(2).state).toBe('dropped');
    expect(mode.objectives()[1]!.timerMs).toBeGreaterThan((CTF_RETURN_SEC - 1) * 1000);
    // A team mate picks it up off the ground. That is not a second pickup award.
    const pickups = host.awards.filter(w => w.kind === 'flag_pickup').length;
    put(a2, [0, 0, 10]);
    run(mode, host, 0.2);
    expect(mode.isCarrier(a2.slot)).toBe(true);
    expect(host.awards.filter(w => w.kind === 'flag_pickup').length).toBe(pickups);
    a2.alive = false;
    mode.onKill(kill(b, a2), host);
    put(a2, AWAY);
    run(mode, host, CTF_RETURN_SEC - 1);
    expect(mode.flagOf(2).state).toBe('dropped');
    run(mode, host, 1.5);
    expect(mode.flagOf(2).state).toBe('home');
    expect(mode.flagOf(2).pos).toEqual([baseB[0], baseB[1], baseB[2]]);
  });

  it('is first to three captures, and drops the flag of a carrier who leaves', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new CtfMode(map, NOW), host);
    for (let n = 1; n <= 3; n++) {
      put(a, baseB);
      run(mode, host, 0.2);
      expect(mode.isCarrier(a.slot)).toBe(true);
      if (n === 2) {
        // Leaves mid-run: the flag is on the ground where they were.
        mode.onLeave(a.slot, host);
        expect(mode.flagOf(2).state).toBe('dropped');
        run(mode, host, 0.2);
        expect(mode.isCarrier(a.slot)).toBe(true);
      }
      put(a, baseA);
      run(mode, host, 0.2);
      expect(mode.scoreA).toBe(n);
    }
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(1);
    void b;
  });

  it('tells a bot what to do with a flag', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = start(new CtfMode(map, NOW), host);
    expect(mode.botGoal(a)).toMatchObject({ why: 'take', pos: [baseB[0], baseB[1], baseB[2]] });
    put(a, baseB);
    run(mode, host, 0.2);
    expect(mode.botGoal(a)).toMatchObject({ why: 'score', pos: [baseA[0], baseA[1], baseA[2]] });
    void b;
  });
});

describe('Demolition', () => {
  const map = layout('sandglass');
  const siteA = map.bombSites!.find(s => s.id === 'A')!.pos, siteB = map.bombSites!.find(s => s.id === 'B')!.pos;

  function setup(): { host: Host; mode: DemolishMode; a: P; a2: P; b: P; b2: P } {
    const host = new Host();
    const a = host.add(1), a2 = host.add(1), b = host.add(2), b2 = host.add(2);
    const mode = start(new DemolishMode(map, NOW), host);
    return { host, mode, a, a2, b, b2 };
  }

  it('waits for both sides before the first round, and gives the bomb to an attacker', () => {
    const host = new Host();
    const b = host.add(2);
    const mode = new DemolishMode(map, NOW);
    mode.start(host);
    run(mode, host, 5);
    expect(mode.phase).toBe('warmup');
    host.add(1);
    run(mode, host, 0.2);
    expect(mode.phase).toBe('live');
    expect(mode.attackers).toBe(2);
    expect(mode.isCarrier(b.slot)).toBe(true);
    expect(mode.scoreLimit).toBe(7);
    expect(mode.sites.map(s => s.id).sort()).toEqual(['A', 'B']);
    // One life: nobody comes back mid-round. No streak from the air.
    expect(mode.canRespawn(b)).toBe(false);
    expect(mode.allowsStreak('airstrike')).toBe(false);
    expect(mode.allowsStreak('ac130')).toBe(false);
    expect(mode.allowsStreak('sentry')).toBe(true);
    // The attackers start from Team B's side.
    expect(mode.spawnPoints(2)).toBe(map.spawnsB);
    expect(mode.spawnPoints(1)).toBe(map.spawnsA);
  });

  it('plants after 3 s of [E] on a site, burns for 40 s, and the blast wins the round for the attackers', () => {
    const { host, mode, b } = setup();
    expect(mode.isCarrier(b.slot)).toBe(true);
    put(b, siteA);
    // On the site but not holding [E]: nothing.
    run(mode, host, 4);
    expect(mode.bomb.state).toBe('carried');
    b.buttons = PVP_BUTTON.use;
    run(mode, host, 2);
    expect(mode.bomb.state).toBe('carried');
    expect(mode.objectives()[0]!.progress).toBeCloseTo(2 / DEMOLISH_PLANT_SEC, 1);
    // Let go: the plant starts over.
    b.buttons = 0;
    run(mode, host, 0.2);
    expect(mode.bomb.plantMs).toBe(0);
    b.buttons = PVP_BUTTON.use;
    expect(run(mode, host, 5, () => mode.bomb.state === 'planted')).toBeCloseTo(DEMOLISH_PLANT_SEC, 1);
    expect(mode.bomb.site).toBe(0);
    expect(host.awards.at(-1)).toMatchObject({ slot: b.slot, kind: 'plant', points: 200 });
    expect(mode.objectives()[0]).toMatchObject({ kind: 'bomb_site', contested: true, capturer: 2 });
    expect(mode.objectives()[1]!.locked).toBe(true);
    expect(mode.timeLeftMs).toBeGreaterThan((DEMOLISH_FUSE_SEC - 1) * 1000);
    b.buttons = 0;
    expect(run(mode, host, 45, () => mode.phase !== 'live')).toBeCloseTo(DEMOLISH_FUSE_SEC, 0);
    expect(mode.phase).toBe('round_end');
    expect(mode.winner).toBe(2);
    expect([mode.scoreA, mode.scoreB]).toEqual([0, 1]);
    expect(host.blasts).toHaveLength(1);
    expect(host.blasts[0]!.pos).toEqual([siteA[0], siteA[1], siteA[2]]);
    // The next round: the bomb is back in an attacker's hands and everyone is alive again.
    run(mode, host, 2);
    expect(mode.phase).toBe('live');
    expect(mode.round).toBe(2);
    expect(mode.bomb.state).toBe('carried');
    expect(host.respawns).toBe(2);
  });

  it('defuses after 5 s of [E] beside the bomb, which wins the round for the defenders', () => {
    const { host, mode, a, b } = setup();
    put(b, siteB);
    b.buttons = PVP_BUTTON.use;
    run(mode, host, 5, () => mode.bomb.state === 'planted');
    expect(mode.bomb.site).toBe(1);
    b.buttons = 0;
    put(b, AWAY);
    put(a, siteB);
    a.buttons = PVP_BUTTON.use;
    run(mode, host, 3);
    expect(mode.objectives()[1]!.progress).toBeCloseTo(3 / DEMOLISH_DEFUSE_SEC, 1);
    // Steps back from it: the defuse starts over.
    a.buttons = 0;
    run(mode, host, 0.2);
    expect(mode.bomb.defuseMs).toBe(0);
    a.buttons = PVP_BUTTON.use;
    expect(run(mode, host, 10, () => mode.phase !== 'live')).toBeCloseTo(DEMOLISH_DEFUSE_SEC, 1);
    expect(mode.bomb.state).toBe('defused');
    expect(mode.winner).toBe(1);
    expect([mode.scoreA, mode.scoreB]).toEqual([1, 0]);
    expect(host.awards.at(-1)).toMatchObject({ slot: a.slot, kind: 'defuse' });
    expect(host.blasts).toHaveLength(0);
  });

  it('ends a round by elimination, with one twist: a planted bomb still has to be defused', () => {
    // Every attacker dead before the plant: the defenders have it.
    let s = setup();
    s.b.alive = false; s.mode.onKill(kill(s.a, s.b), s.host);
    expect(s.mode.bomb.state).toBe('dropped');
    run(s.mode, s.host, 0.2);
    expect(s.mode.phase).toBe('live');
    s.b2.alive = false; s.mode.onKill(kill(s.a, s.b2), s.host);
    run(s.mode, s.host, 0.2);
    expect(s.mode.phase).toBe('round_end');
    expect(s.mode.winner).toBe(1);

    // Every defender dead: the attackers have it.
    s = setup();
    s.a.alive = false; s.a2.alive = false;
    run(s.mode, s.host, 0.2);
    expect(s.mode.winner).toBe(2);

    // The bomb is down and the attackers are all dead: the round goes on until it is defused or goes off.
    s = setup();
    put(s.b, siteA);
    s.b.buttons = PVP_BUTTON.use;
    run(s.mode, s.host, 5, () => s.mode.bomb.state === 'planted');
    s.b.alive = false; s.b2.alive = false;
    run(s.mode, s.host, 10);
    expect(s.mode.phase).toBe('live');
    run(s.mode, s.host, 40, () => s.mode.phase !== 'live');
    expect(s.mode.winner).toBe(2);
  });

  it('gives the round to the defenders when the clock runs out with no bomb down, and lets a dropped bomb be picked up', () => {
    const { host, mode, a, b, b2 } = setup();
    put(b, [5, 0, 5]);
    run(mode, host, 0.2);
    b.alive = false;
    mode.onKill(kill(a, b), host);
    expect(mode.bomb.state).toBe('dropped');
    expect(mode.objectives()[2]).toMatchObject({ kind: 'flag', contested: true, pos: [5, 0, 5] });
    put(b2, [5, 0, 5]);
    run(mode, host, 0.2);
    expect(mode.isCarrier(b2.slot)).toBe(true);
    expect(run(mode, host, 130, () => mode.phase !== 'live', 500)).toBeGreaterThan(110);
    expect(mode.winner).toBe(1);
  });

  it('swaps sides after round 6 and is won by the first team to 7 rounds', () => {
    const { host, mode, a, a2 } = setup();
    // The defenders are wiped out every round.
    const attackersWin = (): void => {
      const defenders = host.list.filter(p => p.team !== mode.attackers);
      for (const p of defenders) p.alive = false;
      run(mode, host, 0.2);
    };
    for (let round = 1; round <= DEMOLISH_HALF_ROUNDS; round++) {
      expect(mode.round).toBe(round);
      attackersWin();
      expect(mode.phase).toBe(round === DEMOLISH_HALF_ROUNDS ? 'halftime' : 'round_end');
      if (round < DEMOLISH_HALF_ROUNDS) run(mode, host, 1.2);
    }
    expect([mode.scoreA, mode.scoreB]).toEqual([0, 6]);
    expect(mode.attackers).toBe(2);
    run(mode, host, 1.2);
    // Second half: Team A attacks from Team B's old side, and has the bomb.
    expect(mode.phase).toBe('live');
    expect(mode.attackers).toBe(1);
    expect(mode.spawnPoints(1)).toBe(map.spawnsB);
    expect(mode.spawnPoints(2)).toBe(map.spawnsA);
    expect(mode.isCarrier(a.slot) || mode.isCarrier(a2.slot)).toBe(true);
    // Team B, defending now, needs one more round: it wipes out the attackers.
    for (const p of host.list.filter(q => q.team === 1)) p.alive = false;
    run(mode, host, 0.2);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(2);
    expect([mode.scoreA, mode.scoreB]).toEqual([0, 7]);
  });

  it('sends a bot with the bomb to plant it and a defender to defuse it', () => {
    const { host, mode, a, b } = setup();
    expect(mode.botGoal(b)).toMatchObject({ why: 'plant', use: true });
    expect(mode.botGoal(a)).toMatchObject({ why: 'hold' });
    put(b, siteA);
    b.buttons = PVP_BUTTON.use;
    run(mode, host, 5, () => mode.bomb.state === 'planted');
    expect(mode.botGoal(a)).toMatchObject({ why: 'defuse', use: true, pos: [siteA[0], siteA[1], siteA[2]] });
    expect(mode.botGoal(b)).toMatchObject({ why: 'guard' });
  });
});

describe('what every mode shares', () => {
  it('counts down a warmup before the first round, and hurts nobody between rounds', () => {
    const host = new Host();
    const a = host.add(1), b = host.add(2);
    const mode = new TdmMode(layout('killhouse'), { warmupSec: 5 });
    mode.start(host);
    run(mode, host, 4.8);
    expect(mode.phase).toBe('warmup');
    expect(mode.damageEnabled()).toBe(true);
    // A kill in warmup is not a point.
    mode.onKill(kill(a, b), host);
    expect(mode.scoreA).toBe(0);
    run(mode, host, 0.4);
    expect(mode.phase).toBe('live');
    mode.forceEnd(2, PVP_NO_SLOT, host);
    expect(mode.phase).toBe('postmatch');
    expect(mode.winner).toBe(2);
    expect(mode.damageEnabled()).toBe(false);
    expect(mode.canRespawn(a)).toBe(false);
  });

  it('ends any mode at once for the Tactical Nuke', () => {
    for (const id of PVP_MODE_IDS) {
      const host = new Host();
      host.add(1); host.add(2);
      const mode = createMode(id, layout('faultline'), NOW);
      mode.start(host);
      run(mode, host, 0.3);
      mode.forceEnd(1, 7, host);
      expect(mode.phase, id).toBe('postmatch');
      expect(mode.winner, id).toBe(1);
      expect(mode.winnerSlot, id).toBe(7);
    }
  });
});
