/**
 * The Sump at four speeds, with the radio taking as long as the recordings do: somebody who never stops, somebody who plays it,
 * somebody slow, and somebody who stands about at every step. No line may be said of something that is not there, nobody may be left
 * with nothing to do, and nothing may wait for ever. `OUT=<folder> npx vitest run <this file>` writes each run down, line by line.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROUTE as deep } from '../../../world/map/sumpDeep/plan';
import { ROUTE as kettle } from '../../../world/map/sumpKettle/plan';
import { ROUTE as rim } from '../../../world/map/sumpRim/plan';
import { ROUTE as works } from '../../../world/map/sumpWorks/plan';
import { GAP_SECONDS, readSeconds } from '../../airtime';
import { MissionRunner } from '../../runner';
import { FakeHost } from '../../testkit';
import type { Cutscene, Mission, Vec3 } from '../../types';
import { LIP_CUES } from '../bosses/lip/film';
import { SUMP_CALLS as C, SUMP_EXTRA_CALLS as X, SUMP_SECTIONS as S, SUMP_SIGNALS as SIG } from '../ids';
import { SUMP_LINES } from '../lines';
import { SUMP_MISSION_DEFS } from './index';

const VOICE = 'public/audio/voice/';
const recorded = new Set<string>(JSON.parse(readFileSync(VOICE + 'manifest.json', 'utf8')).clips);
/** 64 kbps, so a clip's size is its length. */
const clip = (id: string): number => (recorded.has(id) ? statSync(VOICE + id + '.mp3').size / 8000 : 0);
const seconds = (l: { id: string; text: string }): number => Math.max(readSeconds(l.text), clip(l.id)) + GAP_SECONDS;

const routes = new Map([...rim, ...works, ...deep, ...kettle].map(r => [r.section as string, r.path]));

interface Player {
  name: string;
  /** Metres a second, kills a second, seconds a boss takes, seconds stood still at each turn of the way. */
  speed: number;
  kill: number;
  boss: number;
  dawdle: number;
  /** Stops to fight, and picks up what is lying about. */
  thorough: boolean;
}
const PLAYERS: Player[] = [
  { name: 'rusher', speed: 13, kill: 2, boss: 20, dawdle: 0, thorough: false },
  { name: 'normal', speed: 7, kill: 0.8, boss: 60, dawdle: 0, thorough: true },
  { name: 'slow', speed: 3, kill: 0.35, boss: 120, dawdle: 0, thorough: true },
  { name: 'loiterer', speed: 5, kill: 0.2, boss: 160, dawdle: 40, thorough: true },
];

/** What has to be so as a line starts, read off the game and not off the script: men in the squad, bodies up under a tag. */
const COUNT: Record<string, number> = {
  'rim.radio.lip_clear': 8,
  'rim.radio.ramp_gate': 8,
  'works.radio.misprint_tether_loss': 6,
  'works.radio.breach_clear': 6,
  'works.radio.drop_lift_board': 5,
  'deep.radio.bridge_enter': 3,
  'deep.council.blackout_alone_note': 0,
  'deep.remainder.blackout_alone': 0,
};
const THERE: Record<string, string[]> = {
  'rim.radio.line_bombers': ['line_bombers'],
  'rim.ledger.line_spitters': ['line_spitters'],
  'rim.radio.spoil_skitters': ['spoil_skitters'],
  'rim.radio.spoil_hounds': ['spoil_hounds_w', 'spoil_hounds_e'],
  'rim.radio.lip_juggs': ['lip_jugg_2'],
  'rim.tiamat.lip_leap': ['lip_jugg_2'],
  'rim.ledger.lip_jugg_1': ['lip_jugg_1'],
  'works.radio.intake_bloater': ['yard_bloaters'],
  'works.radio.intake_butcher': ['yard_butcher'],
  'works.radio.breach_clones': ['breach_clones_1', 'breach_clones_2'],
  'works.radio.breach_howler': ['breach_howler'],
  'works.radio.drop_leapers_spitters': ['drop_leapers_1'],
  'deep.radio.flare_burners': ['flare_burners'],
  'deep.radio.bridge_lurkers': ['bridge_lurkers_1', 'bridge_lurkers_2'],
  'deep.radio.bridge_butcher': ['bridge_howler'],
  'deep.council.press_titan_brief': ['press_titan'],
};
/** Said of a fight that is over: nobody left of it. */
const OVER: Record<string, string[]> = {
  'rim.ledger.line_clear': ['line_wave_1', 'line_wave_2', 'line_spitters'],
  'rim.tiamat.lip_rip_done': ['lip_jugg_2'],
  'rim.radio.lip_clear': ['lip_jugg_1', 'lip_jugg_2'],
  'works.radio.breach_clear': ['breach_clones_1', 'breach_clones_3', 'breach_howler'],
};
/** Everything the player has to be told in time, and how long it may wait for the radio. */
const WARNINGS = [...Object.keys(THERE), 'works.radio.misprint_winch_hint', 'kettle.council.boss_p1_hint', 'kettle.council.boss_p2_one_left'];
const LATEST = 12;
/** Where standing still is right: a film, the door gun, a speech with a key to skip it, and a boss who is on nobody's books. */
const RESTS: string[] = [S.briefing, S.flyin, S.seraphimHack, S.remainderBoss];

const MILESTONES: Record<string, string[]> = {
  /** The last of these is the kill; `half` is the health bar. */
  [S.lipDuel]: ['duel'],
  [S.receivingHall]: [SIG.firstWinchDown, SIG.limbRestored, SIG.secondWinchDown, SIG.westRailLost, SIG.lastWinchDown, SIG.misprintDown],
  [S.pressHall]: ['half', SIG.titanDown],
  [S.remainderBoss]: [SIG.firstIntakeDown, SIG.remainderIntakesDown, SIG.firstArmDown, SIG.remainderArmsDown, SIG.lidOpened, SIG.firstStrike, SIG.remainderDead],
  [S.extraction]: [SIG.extractionBoarded],
};
const BOSS: Record<string, string> = {
  [S.lipDuel]: 'lip_jugg_1', [S.receivingHall]: 'misprint_boss', [S.pressHall]: 'press_titan', [S.remainderBoss]: 'kettle_chute_1',
};
/** What the director answers a call with, and how long the scene takes. */
const ANSWERS: Record<string, readonly (readonly [string, number])[]> = {
  [X.muster]: [[SIG.squadIn, 2.5]],
  [C.bailiffDropAbyss]: [[SIG.millerCaught, 1.5], [SIG.millerLost, 4.6]],
  [C.flareFireSpill]: [[SIG.fireLost, 9]],
  [X.bailiffStage + 'snuff']: [[SIG.beaconOneLost, 1]],
  [X.bailiffStage + 'last']: [[SIG.lastBeaconLost, 0.2]],
};

interface Said {
  id: string;
  asked: number;
  at: number;
  heard: number;
  length: number;
}

function play(mission: Mission, who: Player) {
  const host = new FakeHost();
  const text: string[] = [], said: Said[] = [], wrong: string[] = [];
  const asked = new Map<string, number>();
  let t = 0, dead = 0, deadest = 0, deadWhere = '';
  let air = null as { said: Said; done: () => void } | null;
  let later: { at: number; run: () => void }[] = [];
  const log = (s: string) => text.push(`${mission.id} ${t.toFixed(1).padStart(6)} ${(runner?.beat?.id ?? '').padEnd(16)} ${s}`);
  const short = (id: string) => id.replace('mission.sump.', '');
  const after = (secs: number, run: () => void) => { later.push({ at: t + secs, run }); };

  host.hush = () => {
    if (air && air.said.length - (t - air.said.at) > 0.5) log(`CUT   ${air.said.id} after ${(t - air.said.at).toFixed(1)} of ${air.said.length.toFixed(1)}`);
    if (air) air.said.heard = t - air.said.at;
    air = null;
  };
  host.isSpeaking = () => air !== null;
  host.speak = (line, done) => {
    const id = short(line.id), at = asked.get(line.id) ?? t;
    const s: Said = { id, asked: at, at: t, heard: 0, length: seconds(line as { id: string; text: string }) };
    said.push(s);
    air = { said: s, done };
    log(`SAY   ${id} (${s.length.toFixed(1)})${t - at > 2 ? ` LATE by ${(t - at).toFixed(1)}` : ''}`);
    if (id in COUNT && host.rosterMen.length !== COUNT[id]) wrong.push(`${id}: ${host.rosterMen.length} men up`);
    if (id in THERE && !THERE[id]!.some(tag => runner.left(tag) > 0)) wrong.push(`${id}: nothing there`);
    if (id === 'rim.ledger.lip_jugg_1' && !guns.has('rocket') && !racks.some(r => r.weapon === 'rocket')) wrong.push(`${id}: no rocket launcher`);
    if (id in OVER && OVER[id]!.some(tag => runner.left(tag) > 0)) wrong.push(`${id}: not over`);
  };
  host.door = (id, _def, open, secs, done) => {
    if (host.doorStates[id] !== open && secs > 0) log(`door  ${id} -> ${open}`);
    host.doorStates[id] = open;
    if (secs <= 0) done();
    else after(secs, done);
  };
  host.place = m => {
    log(`PLACE ${m.at.join(',')}`);
    at = [...m.at];
  };
  const showing = host.cutscene.bind(host);
  let film: Cutscene | null = null;
  host.cutscene = (id, scene, done) => {
    showing(id, scene, done);
    film = scene as Cutscene;
  };
  /** TIAMAT's man, torn in the film or by the skip of it. */
  const torn = () => { if (runner.left('lip_jugg_2')) runner.unitGone('lip_jugg_2', true, 'ally_tiamat_rip'); };
  host.banner = b => log(`banner ${b}`);
  host.rounds = ((weapon: string) => (guns.has(weapon) ? 100 : Infinity)) as FakeHost['rounds'];
  let leaving = false;
  host.sweep = tag => { if (tag) after(4, () => { while (runner.left(tag)) runner.unitGone(tag, false, ''); }); };
  const guns = new Set<string>();
  let racks: { weapon: string; at: Vec3; took: () => void }[] = [];
  host.rack = (weapon: string, mark: unknown, took: () => void) => { racks.push({ weapon, at: (mark as { at: Vec3 }).at, took }); };
  const call = host.call.bind(host);
  host.call = (name, arg) => {
    call(name, arg);
    if (name === X.lipDuel) torn();
    leaving ||= name.startsWith('sump.handoff');
    for (const [signal, secs] of ANSWERS[name + (name === X.bailiffStage ? arg : '')] ?? []) after(secs, () => runner.signal(signal));
  };

  const runner: MissionRunner = new MissionRunner(mission, host);
  const say = Reflect.get(runner, 'say') as (...a: unknown[]) => void;
  Reflect.set(runner, 'say', (id: string, ...rest: unknown[]) => {
    asked.set(id, t);
    say.call(runner, id, ...rest);
  });
  runner.start();

  let beat = '', path: Vec3[] = [], point = 0, stage = 0, next = 0, kills = 0, stand = 0, filming = false, riding = 0, leg = 0;
  let at: number[] = [...mission.marks[runner.beat!.checkpoint!.at]!.at];
  const dt = 0.1;
  for (; t < 2400 && runner.state === 'running'; t += dt) {
    if (runner.beat && runner.beat.id !== beat) {
      beat = runner.beat.id;
      log(`==== ${beat}`);
      path = [...(routes.get(beat) ?? [])];
      if (beat === S.tallowBlackout) path.push([-57, 0, -33]);
      point = stage = next = 0;
      stand = who.dawdle;
      if (beat === S.spoil) after(9, () => runner.signal(SIG.truckAtDrain));
    }
    if (air && t >= air.said.at + air.said.length) {
      const { done, said: s } = air;
      s.heard = s.length;
      air = null;
      done();
    }
    const due = later.filter(l => l.at <= t);
    later = later.filter(l => l.at > t);
    for (const l of due) l.run();
    if (host.cutsceneDone && !filming) {
      filming = true;
      const lip = film === mission.cutscenes.lipDrop, skip = lip && !who.thorough;
      const end = () => {
        // His last shot waits for his last word.
        if (lip && !skip && air) return after(dt, end);
        filming = false;
        host.film.end(skip);
      };
      if (lip) {
        after(LIP_CUES.line, () => { if (filming) runner.signal(SIG.lipDrop); });
        after(LIP_CUES.rip, () => { if (filming) { torn(); runner.signal(SIG.tiamatRipDone); } });
      }
      after(skip ? 1 : film!.shots.reduce((sum, s) => sum + s.seconds, 0), end);
    }
    if (host.rideDone && t >= riding) {
      const names = Object.values(mission.routes)[0]!;
      riding = t + 3.2;
      if (leg < names.length) runner.signal('ride:' + names[leg++]);
      else {
        host.rideDone();
        host.rideDone = null;
        at = [-14, 1, 108];
      }
    }
    if (!host.rideDone && !host.cutsceneDone) {
      const tags = Object.keys(runner.describe().tags as object).filter(tag => runner.left(tag) > 0);
      const bosses = [...Object.values(BOSS), 'lip_jugg_2'];
      // They take a few seconds to come.
      kills = tags.length ? kills + dt * who.kill : -4 * who.kill;
      if (kills >= 1) {
        kills = 0;
        // Whoever there are most of.
        const tag = tags.filter(k => !bosses.includes(k) || k === 'kettle_chute_1').sort((a, b) => runner.left(b) - runner.left(a))[0];
        if (tag && beat !== S.dropShaft) runner.unitGone(tag, true, 'harrow');
      }
      const alive = tags.reduce((n, tag) => n + runner.left(tag), 0);
      let blocked = who.thorough && alive > 3 && beat !== S.dropShaft;
      if ((stand -= dt) > 0) blocked = true;
      const goal = path[point];
      if (!blocked && goal) {
        const far = Math.hypot(goal[0] - at[0]!, goal[1] - at[1]!, goal[2] - at[2]!), step = who.speed * dt;
        const to = far <= step ? [...goal] : at.map((v, i) => v + (goal[i]! - v) * step / far);
        for (const [id, door] of Object.entries(mission.doors)) {
          if ((host.doorStates[id] ?? door.start) > 0.5) continue;
          const n = [-Math.sin(door.yaw), -Math.cos(door.yaw)] as const;
          const off = (p: number[]) => (p[0]! - door.at[0]) * n[0] + (p[2]! - door.at[2]) * n[1];
          const a = off(at), b = off(to), side = Math.abs((to[0]! - door.at[0]) * n[1] - (to[2]! - door.at[2]) * n[0]);
          if ((Math.sign(a) !== Math.sign(b) || Math.abs(b) < 0.5) && Math.abs(b) <= Math.abs(a) && side < door.width / 2 && Math.abs(at[1]! - door.at[1]) < 3) blocked = true;
        }
        if (!blocked) {
          at = to;
          if (far <= step) {
            point++;
            stand = who.dawdle;
          }
        }
      }
      host.feet = { x: at[0]!, y: at[1]!, z: at[2]! };
      const near = racks.filter(r => (who.thorough || beat === S.theCage) && Math.hypot(r.at[0] - at[0]!, r.at[2] - at[2]!) < 9);
      racks = racks.filter(r => !near.includes(r));
      for (const r of near) after(3 + who.dawdle / 2, () => { guns.add(r.weapon); r.took(); });
      // Shut in, or at the end of the way, with nobody to fight.
      if (stand <= 0 && (blocked || point >= path.length) && alive === 0 && !leaving && !RESTS.includes(beat)) {
        if ((dead += dt) > deadest) {
          deadest = dead;
          deadWhere = `${beat}: ${host.objectiveText.join() || 'no objective'}`;
        }
      } else {
        if (dead > 4) log(`IDLE  ${dead.toFixed(1)} s, nobody to fight and nowhere to go`);
        dead = 0;
      }
    }
    const steps = MILESTONES[beat], begun = beat === S.extraction ? point >= path.length - 3 : runner.spawned(BOSS[beat] ?? '') > 0;
    if (steps && begun && stage < steps.length) {
      next ||= t + (beat === S.extraction ? 5 : who.boss / steps.length);
      if (t >= next) {
        const signal = steps[stage++]!;
        next = 0;
        log(`      ${signal}`);
        host.bodies = signal === 'half' ? 0.4 : 1;
        if (signal.startsWith('sump:')) runner.signal(signal);
        if (stage === steps.length && BOSS[beat] && beat !== S.remainderBoss) runner.unitGone(BOSS[beat]!, true, 'harrow');
      }
    }
    runner.update(dt);
  }
  log(`END   ${runner.state}`);
  for (const id of asked.keys()) if (!said.some(s => s.id === short(id))) text.push(`${mission.id} UNSAID ${short(id)} (asked at ${asked.get(id)!.toFixed(1)})`);
  return { runner, text, said, wrong, deadest, deadWhere };
}

const runs = PLAYERS.map(who => ({ who, maps: SUMP_MISSION_DEFS.map(mission => play(mission, who)) }));
if (process.env.OUT) for (const { who, maps } of runs) writeFileSync(`${process.env.OUT}/${who.name}.log`, maps.flatMap(m => m.text).join('\n'));

describe.each(runs)('The Sump at the pace of a $who.name', ({ maps }) => {
  it('gets to the end of every map', () => expect(maps.map(m => m.runner.state)).toEqual(['won', 'won', 'won', 'won']));

  it('hears nothing said of what is not there', () => expect(maps.flatMap(m => m.wrong)).toEqual([]));

  it('is never left standing with nobody to fight and nowhere to go', () => {
    for (const m of maps) expect(m.deadest, m.deadWhere).toBeLessThan(12);
  });

  it('is warned in time, or not at all', () => {
    for (const s of maps.flatMap(m => m.said)) if (WARNINGS.includes(s.id)) expect(s.at - s.asked, s.id).toBeLessThan(LATEST);
  });
});

it('gives every line of the Sump a pace at which it is heard', () => {
  const heard = new Set(runs.flatMap(r => r.maps.flatMap(m => m.said.filter(s => s.heard > (clip('mission.sump.' + s.id) || s.length) * 0.6).map(s => 'mission.sump.' + s.id))));
  expect(SUMP_LINES.map(l => l.id).filter(id => !/redeploy/.test(id) && !heard.has(id))).toEqual([]);
});
