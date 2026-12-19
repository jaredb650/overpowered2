import { PerspectiveCamera, QuadraticBezierCurve3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BAILIFF_BODIES } from '../../allies/data';
import { FlightPath } from '../../vehicles/flight';
import { FORECLOSURE } from '../missions/foreclosure';
import { MARKS, SKY_ROUTES } from '../missions/foreclosure.places';
import { outpostWarmup } from '../outpost/warmup';
import { MissionRunner } from '../runner';
import { missionWithCustomLoadout } from '../starter';
import { FakeHost } from '../testkit';
import { bootRate } from './boot';
import { PORT_FIGHTS, portBounds } from './encounters';
import { portTurn } from './route';

function checkpoint(id: string) {
  const host = new FakeHost();
  const run = new MissionRunner(FORECLOSURE, host);
  run.start(id);
  const tick = () => run.update(1 / 30);
  function clear(...tags: string[]) {
    for (const tag of tags) for (let n = run.left(tag); n > 0; n--) run.unitGone(tag, true, 'smg');
    tick();
  }
  return { host, run, tick, clear };
}

describe('Holdfast handoffs', () => {
  it.each([true, false])('books one roadblock for a runner who beats the flight to Crane Street (early kill %s)', early => {
    const { host, run, tick, clear } = checkpoint('market');
    host.feet = { x: 56.5, y: 0, z: 7 };
    tick();
    expect(run.left('grandad')).toBe(1);
    expect(host.calls).toContainEqual(['mark', 'grandad']);
    if (early) clear('grandad');
    clear(...PORT_FIGHTS.market!.tags);
    expect(run.beat?.id).toBe('courier');
    expect(host.cutsceneDone).not.toBeNull();
    host.film.end(true);
    tick();
    expect(run.beat?.id).toBe('stacks');
    expect(host.log.filter(l => l === 'vehicle grandad')).toHaveLength(1);
    expect(run.left('grandad')).toBe(early ? 0 : 1);
    // The aircraft can be in the air after skipping. Its delayed signals
    // must not reset the new fight or repeat its cutscene.
    run.signal('war:hit');
    run.signal('war:downed');
    tick();
    run.down();
    run.redeploy();
    expect(run.left('grandad')).toBe(early ? 0 : 1);
    expect(run.spawned('grandad')).toBe(1);
    clear(...PORT_FIGHTS.stacks!.tags);
    if (!early) {
      expect(run.beat?.id).toBe('stacks');
      clear('grandad');
    }
    expect(run.beat?.id).toBe('quay');
  });

  it('plays the crossing without a position check and credited kills survive the film', () => {
    const { host, run, tick, clear } = checkpoint('courier');
    expect(host.calls).toContainEqual(['courier', 'courierWreck']);
    clear('grandad');
    run.signal('war:hit');
    tick();
    run.signal('war:downed');
    tick();
    expect(run.beat?.id).toBe('courier');
    host.film.end(false);
    tick();
    expect(run.beat?.id).toBe('stacks');
    expect(run.left('grandad')).toBe(0);
  });

  it('waits for the upgrade after an early tower collapse, then remembers a convoy engaged from the air', () => {
    const { host, run, tick, clear } = checkpoint('flak');
    host.frameDone!();
    run.signal('flak:flattened');
    tick();
    expect(run.beat?.id).toBe('flak');
    run.signal('upgrade:howitzer');
    tick();
    expect(run.beat?.id).toBe('pans');
    host.frameDone!();
    tick();
    expect(host.log).toContain('call fc.motherReveal');
    expect(host.log.some(row => row.startsWith('vehicle convoy.'))).toBe(false);
    host.feet = { x: -21, y: 18, z: -40 };
    tick();
    const convoy = ['convoy.truck1', 'convoy.truck2', 'convoy.truck3', 'convoy.tank1', 'convoy.tank2'];
    for (const tag of convoy) expect(run.left(tag)).toBe(1);
    expect(run.left('convoy.crew')).toBe(9);
    const transports = () => host.calls.filter(([, arg]) => arg?.startsWith('fastRope:convoy'));
    expect(transports()).toEqual([
      ['fc.slipWreck', 'fastRope:convoyLz1:convoyLz1'],
      ['fc.slipWreck', 'fastRope:convoyLz2:convoyLz2'],
    ]);
    tick();
    expect(host.log.filter(row => row.startsWith('vehicle convoy.'))).toEqual(convoy.map(tag => `vehicle ${tag}`));
    expect(transports()).toHaveLength(2);
    host.feet.x = 0;
    tick();
    clear(...convoy);
    expect(run.beat?.id).toBe('mother');
    host.frameDone!();
    tick();
    expect(host.log.filter(row => row.startsWith('call fc.mother'))).toEqual(['call fc.motherReveal', 'call fc.motherFight']);
  });

  it('only speeds boot in the gap after every group in the current wave arrived and cleared', () => {
    const todo = new Set(['slip.west', 'slip.truck2', 'slip.jug']);
    let booked = false;
    const roster = { spawned: (tag: string) => +(!todo.has(tag) || booked), left: (tag: string) => +(todo.has(tag) && booked) };
    for (const [wave, last] of [...todo].entries()) {
      booked = false;
      expect(bootRate(wave, roster)).toBe(1);
      booked = true;
      expect(bootRate(wave, roster)).toBe(1);
      todo.delete(last);
      expect(bootRate(wave, roster)).toBe(3);
    }
  });

  it('warms the replay inventory, crew and optional cases without the Outpost commander', () => {
    const plan = outpostWarmup(missionWithCustomLoadout(FORECLOSURE, [{ weapon: 'harrow', mods: [] }]));
    for (const id of [...BAILIFF_BODIES, 'warden', 'sniper', 'rocketeer']) expect(plan.characters.has(id)).toBe(true);
    for (const id of ['harrow', 'sabot', 'thresher', 'rocket'] as const) expect(plan.weapons.has(id)).toBe(true);
    expect(plan.characters.has('outpost_commander')).toBe(false);
  });
});

describe('Holdfast navigation', () => {
  const turn = (id: string, x: number, z: number, y = 0) => portTurn(id, { x, y, z })?.label;
  it('leads both the crane aisle and the east detour up the real stairs, including after a fall', () => {
    expect(turn('thresher', 70, 27)).toBe('CRANE AISLE');
    expect(turn('thresher', 110, 30)).toBe('QUAY STREET');
    expect(turn('thresher', 117, 12)).toBe('QUAY ROAD');
    expect(turn('thresher', 117, -50)).toBe('QUAY STAIRS');
    expect(turn('thresher', 56, -32)).toBe('QUAY STAIRS');
    expect(turn('thresher', 60, -58.6, 3)).toBe('CLIMB');
    expect(turn('thresher', 68, -60, 6)).toBe('THRESHER');
    expect(turn('thresher', 68, -60)).toBe('QUAY STAIRS');
  });

  it('yields to the interaction prompts, then turns the Frame out of the dock and across the harbour', () => {
    expect(turn('initBoot', 112, -81, -6)).toBeUndefined();
    expect(turn('back', 112, -81, -3)).toBe('SOUTH RAMP');
    expect(turn('back', 118, -51)).toBeUndefined();
    expect(turn('howitzer', 118, -50)).toBe('HARBOUR');
    expect(turn('howitzer', 44, -50)).toBe('UPGRADE POD');
    expect(turn('howitzer', 39, -96)).toBeUndefined();
    expect(turn('salt', 44, -98)).toBe('WEST ROAD');
    expect(turn('salt', -2, -95)).toBe('WEST GATE');
    expect(turn('salt', -11, -23)).toBe('SALT FLATS');
  });

  it('keeps a bearing right up to the door and uses the shorter pod reach on foot', () => {
    expect(turn('initBoot', 112, -75, -6)).toBeUndefined();
    expect(turn('board', 112, -76.5, -6)).toBe('DISTRAINT 4');
    expect(turn('board', 112, -77, -6)).toBeUndefined();
    expect(turn('board', 112, -80, 0)).toBe('DISTRAINT 4');
    expect(turn('howitzer', 41, -96)).toBe('UPGRADE POD');
    expect(portTurn('howitzer', { x: 41, y: 4, z: -96 }, true)).toBeNull();
  });

  it('puts counterattack vehicles on the ground and requires each marked vehicle', () => {
    const { host, run, tick, clear } = checkpoint('foreclosure');
    host.frameDone!();
    tick();
    const convoy: string[] = [];
    for (const step of run.beat!.start!) if (step.do === 'vehicle') {
      expect(MARKS[step.at]!.at[1]).toBe(0);
      expect(host.calls).toContainEqual(['mark', step.tag]);
      convoy.push(step.tag);
    }
    run.signal('fc:rampageDone');
    clear(...PORT_FIGHTS.foreclosure!.tags);
    for (const tag of convoy.reverse()) {
      expect(run.beat?.id).toBe('foreclosure');
      clear(tag);
    }
    expect(run.beat?.id).toBe('flak');
  });

  it('keeps every gated squad in its district even if its roof disappears, leaving unrelated fights free', () => {
    for (const beat of FORECLOSURE.beats) {
      for (const s of beat.start ?? []) {
        if (s.do !== 'squad') continue;
        const bounds = portBounds.get(s.tag);
        if (!bounds) continue;
        const point = new Vector3(...MARKS[s.at]!.at);
        expect(bounds.containsPoint(point), s.tag).toBe(true);
        expect(bounds.containsPoint(point.setY(0)), s.tag).toBe(true);
      }
    }
    expect(portBounds.has('ow.rush')).toBe(false);
  });
});

it('keeps the courier in the frame at 4:3 through the hit and dive, with no pause on the cut', () => {
  const flight = new FlightPath(SKY_ROUTES.courier!.map(name => {
    const { at: [x, y, z], hit, travel } = MARKS[name]!;
    return { x, y, z, name, travel, hit: !!hit, hold: 0 };
  }), 20);
  const film = FORECLOSURE.cutscenes.intercept!;
  expect(film.simulationTime).toBe(true);
  let t = 0;
  const hit = flight.arrival(SKY_ROUTES.courier!.indexOf('courierHit'));
  expect(hit).toBeGreaterThan(10.488); // Recorded fee notice.
  for (const shot of film.shots) {
    if (t >= flight.ends) break;
    const eye = new QuadraticBezierCurve3(new Vector3(...shot.from), new Vector3(...shot.via!), new Vector3(...shot.to));
    const camera = new PerspectiveCamera(shot.fov, 4 / 3, 0.05, 500);
    for (let i = 0; i <= 30; i++) {
      const u = i / 30;
      eye.getPoint(u, camera.position);
      camera.lookAt(new Vector3(...shot.lookFrom).lerp(new Vector3(...shot.lookTo), u));
      camera.updateMatrixWorld();
      const p = flight.at(t + u * shot.seconds, new Vector3()).project(camera);
      expect(Math.abs(p.x)).toBeLessThan(0.96);
      expect(Math.abs(p.y)).toBeLessThan(0.74);
      expect(p.z).toBeLessThan(1);
    }
    t += shot.seconds;
    if (t - shot.seconds < hit) expect(t).toBeLessThanOrEqual(hit + 1e-6);
  }
  expect(t).toBeCloseTo(flight.ends);
});
