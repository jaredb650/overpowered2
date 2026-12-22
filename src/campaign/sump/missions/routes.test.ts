import { describe, expect, it } from 'vitest';
import { ROUTE as deep } from '../../../world/map/sumpDeep/plan';
import { LAUNCH_Z, ROUTE as kettle, TERRACE } from '../../../world/map/sumpKettle/plan';
import { ROUTE as rim } from '../../../world/map/sumpRim/plan';
import { ROUTE as works } from '../../../world/map/sumpWorks/plan';
import { MissionRunner } from '../../runner';
import { FakeHost } from '../../testkit';
import type { Mission, Vec3 } from '../../types';
import { SUMP_EXTRA_CALLS, SUMP_CALLS as C, SUMP_SECTIONS as S, SUMP_SIGNALS as SIG } from '../ids';
import { SUMP_MISSION_DEFS, sumpDeepMission, sumpKettleMission, sumpRimMission, sumpWorksMission } from './index';

const routes = new Map([...rim, ...works, ...deep, ...kettle].map(r => [r.section as string, r.path]));
const exits = [C.handoffToWorks, C.handoffToDeep, C.handoffToKettle, C.completeMission];

// Follow map waypoints, never coordinates derived from the triggers under test. No retreading missed boxes.
function run(mission: Mission, section?: string) {
  const host = new FakeHost();
  const runner = new MissionRunner(mission, host);
  const move = ([x, y, z]: Vec3) => { host.feet = { x, y, z }; };
  function tick(seconds = 0.25) {
    const door = host.doorDone;
    host.doorDone = null;
    door?.();
    runner.update(seconds);
  }
  function checkpoint() {
    const save = runner.beat!.checkpoint!;
    const at = mission.marks[save.at]!.at;
    expect(host.deployed?.at).toBe(at.join(','));
    move(at);
  }
  function restart() {
    runner.down();
    host.racks.length = host.rackGuns.length = 0;
    host.doorDone = host.rideDone = host.cutsceneDone = null;
    runner.redeploy();
    checkpoint();
  }
  function defeat(tag: string) {
    while (runner.left(tag)) runner.unitGone(tag, true, 'harrow');
  }
  runner.start(section);
  checkpoint();
  return { runner, host, move, tick, restart, defeat };
}

describe('The Sump — forward routes', () => {
  SUMP_MISSION_DEFS.forEach((mission, part) => {
    for (const retry of [false, true]) {
      it(mission.id + (retry ? ' after dying at every checkpoint' : ' in one pass'), () => {
        const { runner, host, move, tick, restart, defeat } = run(mission);
        for (const beat of mission.beats) {
          expect(runner.beat?.id).toBe(beat.id);
          if (retry) {
            tick();
            restart();
            expect(runner.beat?.id).toBe(beat.id);
          }
          const path = routes.get(beat.id) ?? [];
          let point = 0;
          for (let frame = 0; frame < 240 && runner.state === 'running' && runner.beat?.id === beat.id; frame++) {
            if (host.cutsceneDone) host.film.end(retry);
            if (host.rideDone) {
              for (const names of Object.values(mission.routes)) {
                for (const name of names) {
                  runner.signal('ride:' + name);
                  tick();
                }
              }
              expect(runner.spawned('flyin_horde_5')).toBeGreaterThan(0);
              host.rideDone();
              host.rideDone = null;
            }
            if (point < path.length) move(path[point++]!);
            if (beat.id === S.tallowBlackout && host.doorStates.cageDoor) move(routes.get(S.theCage)![0]!);
            for (const tag of Object.keys(runner.describe().tags as object)) {
              if (beat.id !== S.dropShaft) defeat(tag);
            }
            if (runner.spawned('misprint_boss') && beat.id === S.receivingHall) runner.signal(SIG.misprintDown);
            if (runner.spawned('press_titan') && beat.id === S.pressHall) runner.signal(SIG.titanDown);
            if (beat.id === S.remainderBoss && runner.spawned('kettle_chute_1')) runner.signal(SIG.remainderDead);
            if (beat.id === S.extraction && point === path.length) runner.signal(SIG.extractionBoarded);
            tick();
            expect(runner.objectives.length).toBeLessThanOrEqual(1);
          }
          expect(runner.state === 'won' || runner.beat?.id !== beat.id, JSON.stringify(runner.describe())).toBe(true);
        }
        expect(host.finishedCount).toBe(1);
        expect(host.calls.at(-1)?.[0]).toBe(exits[part]);
        expect(runner.objectives).toEqual([]);
      });
    }
  });

  it('never restores the approach objective when the Trommel is taken after reaching the line', () => {
    const { runner, host, move, tick, restart } = run(sumpRimMission, S.line);
    move([-8, -1, 61]);
    tick();
    expect(host.taken('buzzsaw')).toBe(true);
    tick();
    expect(runner.objectives.map(o => o.id)).toEqual(['hold_line']);
    restart();
    expect(host.deployed?.weapons).toContain('buzzsaw');
    move([-8, -1, 61]);
    tick();
    expect(runner.objectives.map(o => o.id)).toEqual(['hold_line']);
  });

  it('allows the end of the gallery to be reached while the radio is occupied', () => {
    const { host, move, tick } = run(sumpWorksMission, S.vatGallery);
    host.autoSpeak = false;
    move([30, 0, -58]);
    for (let i = 0; i < 20; i++) tick();
    expect(host.calls.some(([name]) => name === SUMP_EXTRA_CALLS.vatStatsInject)).toBe(true);
    expect(host.doorStates.galleryBulkhead).toBe(1);
  });

  it('boards the freight lift after a direct drop with every ledge still hostile', () => {
    const { runner, host, move, tick } = run(sumpWorksMission, S.dropShaft);
    move([-64, -32, -48]);
    // Nothing here answers for the staged fall or the men still on the stairs, so this is the longest the lift can wait.
    for (let i = 0; i < 90; i++) tick();
    expect(host.calls.filter(([name]) => name === C.bailiffDropAbyss)).toHaveLength(1);
    expect(host.rosterMen).toHaveLength(5);
    expect(host.doorStates.liftDoors).toBe(0);
    expect(runner.state).toBe('won');
  });

  it('engages the bridge guards when a dash ends at the shutter during the ambush delay', () => {
    const { runner, move, tick } = run(sumpDeepMission, S.abattoirBridge);
    tick();
    move([25, 0, -21.5]);
    tick(3);
    tick();
    expect(runner.left('bridge_lurkers_1')).toBe(2);
    expect(runner.spawned('bridge_butcher')).toBe(1);
  });

  it('counts down the lamps before pitch, then lets a survivor escape with a pack still in the pipes', () => {
    const { runner, host, move, tick } = run(sumpDeepMission, S.tallowBlackout);
    move([-49, 0, -33]);
    for (let i = 0; i < 3; i++) tick();
    expect(host.calls.at(-1)?.[0]).toBe(C.lampSnapOff);
    tick(3);
    expect(host.calls.at(-1)?.[0]).toBe(C.lampSnapOff);
    for (let i = 0; i < 65; i++) tick(1);
    expect(host.calls).toContainEqual([C.setDarkness, 'pitch']);
    expect(host.rosterMen).toEqual([]);
    expect(runner.spawned('tallow_stalkers_2')).toBe(0);
    expect(host.doorStates.cageDoor).toBe(1);
    move([-53, 0, -33]);
    tick();
    expect(runner.beat?.id).toBe(S.theCage);
    expect(host.doorStates.cageDoor).toBe(0);
  });
});

describe('The Sump — controller milestones', () => {
  it('does not count body damage or a lost squad as cutting a winch or killing the Misprint', () => {
    const { runner, host, tick, defeat } = run(sumpWorksMission, S.receivingHall);
    tick();
    host.bodies = 0;
    defeat('misprint_boss');
    tick(60);
    expect(runner.spawned('misprint_feed_clones')).toBe(0);
    runner.signal(SIG.firstWinchDown);
    tick();
    expect(runner.spawned('misprint_feed_clones')).toBe(3);
    runner.signal(SIG.secondWinchDown);
    tick();
    // Eight until the cable has come down on the two at the rail.
    expect(host.rosterMen).toHaveLength(8);
    runner.signal(SIG.westRailLost);
    tick();
    expect(host.rosterMen).toHaveLength(6);
    expect(host.doorStates.hallExit).toBe(0);
    expect(host.objectiveText[0]).toContain('finish the body');
    runner.signal(SIG.misprintDown);
    tick();
    tick();
    expect(host.doorStates.hallExit).toBe(1);
  });

  it('does not send the kennels after a lethal shot and gives back on the balcony only the heavy weapon that was taken', () => {
    const { runner, host, move, tick, restart } = run(sumpDeepMission, S.theCage);
    host.taken('lance');
    for (let i = 0; i < 40 && runner.beat?.id !== S.pressHall; i++) tick();
    move([-57, 0, -15]);
    restart();
    expect(host.deployed?.weapons).toContain('lance');
    expect(host.deployed?.weapons).not.toContain('autocannon');
    tick();
    host.bodies = 0;
    runner.signal(SIG.titanDown);
    tick();
    expect(runner.spawned('press_hounds_n')).toBe(0);
    expect(host.doorStates.pressExit).toBe(1);
  });

  it('resets the column and all its phase gates on death, even if one blast took out several targets', () => {
    const { runner, host, tick, restart } = run(sumpKettleMission, S.remainderBoss);
    tick();
    runner.signal(SIG.firstIntakeDown);
    runner.signal(SIG.remainderIntakesDown);
    tick();
    expect(runner.spawned('kettle_chute_2')).toBe(0);
    expect(host.objectiveText[0]).toContain('both arms');
    restart();
    tick();
    expect(host.calls.filter(([name]) => name === SUMP_EXTRA_CALLS.remainderWake)).toHaveLength(2);
    expect(host.objectiveText[0]).toContain('three intakes');
    for (const [signal, text] of [
      [SIG.firstIntakeDown, 'remaining intakes'],
      [SIG.remainderIntakesDown, 'both arms'],
      [SIG.firstArmDown, 'last arm'],
      [SIG.remainderArmsDown, 'lid brakes'],
      [SIG.lidOpened, 'exposed core'],
      [SIG.firstStrike, 'between'],
    ] as const) {
      runner.signal(signal);
      tick();
      expect(host.objectiveText[0]).toContain(text);
    }
    expect(host.doorStates.lid).toBe(1);
    tick(60);
    expect(runner.beat?.id).toBe(S.remainderBoss);
    runner.signal(SIG.remainderDead);
    tick();
    tick();
    expect(runner.beat?.id).toBe(S.seraphimHack);
  });

  it('requires a landing on the real Packmule ramp, even inside the old airborne boarding volume', () => {
    const { runner, host, move, tick } = run(sumpKettleMission, S.extraction);
    move([0, TERRACE.y, LAUNCH_Z]);
    tick();
    expect(host.objectiveText[0]).toContain('running jump');
    move([0, 17, 17]);
    tick(10);
    expect(host.cutsceneDone).toBeNull();
    runner.signal(SIG.extractionBoarded);
    tick();
    expect(host.cutsceneDone).not.toBeNull();
  });
});
