import { describe, expect, it } from 'vitest';
import { HUMVEE, TRUCK } from '../../enemies/vehicles/data';
import { Driver, roadHeight } from '../../enemies/vehicles/drive';
import { FORECLOSURE } from '../missions/foreclosure';
import { SLIP_DOORS, SLIP_ROUTES } from '../missions/foreclosure.places';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { bootRate } from './boot';

function dock() {
  const host = new FakeHost();
  const run = new MissionRunner(FORECLOSURE, host);
  run.start('slip');
  const signal = (name: string) => { run.signal('fc:' + name); run.update(1 / 30); };
  return { run, host, signal };
}

describe('Slip defence', () => {
  it('leads with covered arrivals and carries the survivors through the kneel and boarding', () => {
    const { host, run, signal } = dock();
    expect(host.log.some(row => row.startsWith('vehicle '))).toBe(false);
    signal('bootStarted');
    expect(host.doorStates).toMatchObject({ scoutWest: 1, scoutEast: 1, freightEast: 0, freightWest: 0 });
    expect(run.left('slip.east') + run.left('slip.west')).toBe(6);
    expect(run.left('slip.w2')).toBe(0);
    signal('slipWave1');
    expect(host.doorStates).toMatchObject({ freightWest: 1, freightEast: 1 });
    expect(run.left('slip.w2')).toBe(7);
    signal('slipWave2');
    expect(run.left('slip.rope')).toBe(1);
    expect(run.left('slip.jug')).toBe(4);
    expect(host.log.some(row => row.startsWith('squad slip.'))).toBe(false);
    signal('booted');
    expect(run.beat?.id).toBe('mount');
    host.frameDone!();
    run.update(1 / 30);
    expect(run.beat?.id).toBe('foreclosure');
    expect(host.log).not.toContain('sweep');
    for (const tag of ['slip.techWest', 'slip.techEast', 'slip.truck1', 'slip.truck2', 'slip.chopper', 'slip.jug', 'slip.w2']) {
      expect(run.left(tag), tag).toBeGreaterThan(0);
    }
  });

  it('counts the booked carriers and all their passengers before granting the boot bonus', () => {
    const { run, signal } = dock();
    const waves = [
      ['slip.east', 'slip.west', 'slip.techWest', 'slip.techEast'],
      ['slip.w2', 'slip.truck1', 'slip.truck2'],
      ['slip.chopper', 'slip.jug'],
    ];
    for (const [i, wave] of waves.entries()) {
      signal(['bootStarted', 'slipWave1', 'slipWave2'][i]!);
      for (const tag of wave) {
        expect(run.left(tag), tag).toBeGreaterThan(0);
        while (run.left(tag)) {
          expect(bootRate(i, run)).toBe(1);
          run.unitGone(tag, true, 'rocket');
        }
      }
      expect(bootRate(i, run)).toBe(3);
    }
  });

  it.each(Object.keys(SLIP_DOORS))('drives %s out of sight to the dismount, after its shutter clears', id => {
    const { at, seconds, width, height } = SLIP_DOORS[id]!;
    const marks = SLIP_ROUTES[id]!.map(key => FORECLOSURE.marks[key]!);
    const road = marks.map(mark => mark.at);
    const [x, , z] = road[0]!;
    const def = id.startsWith('scout') ? HUMVEE : TRUCK;
    const driver = new Driver(def.drive);
    const dir = Math.sign(at[0] - x);
    expect(Math.abs(x - at[0])).toBeGreaterThan(def.halfLength + 0.3);
    expect(width).toBeGreaterThan(2 * def.halfWidth);
    expect(height).toBeGreaterThan(def.roof);
    driver.begin(x, z, dir * Math.PI / 2, marks.map(m => ({ x: m.at[0], z: m.at[2], hold: m.hold ?? 0 })));
    let time = 0, steep = 0;
    while (time < 12 && !driver.done) {
      driver.update(1 / 60, Infinity);
      if (time < seconds) expect(driver.x).toBeCloseTo(x);
      const dx = dir * def.drive.wheelbase / 2;
      const fall = roadHeight(road, driver.x - dx, z) - roadHeight(road, driver.x + dx, z);
      steep = Math.max(steep, fall / def.drive.wheelbase);
      time += 1 / 60;
    }
    expect(driver.done).toBe(true);
    expect(steep).toBeCloseTo(6 / 16);
    expect(roadHeight(road, driver.x, z)).toBeCloseTo(-6);
    expect(driver.z).toBeCloseTo(z);
    expect(Math.abs(driver.x - at[0])).toBeGreaterThan(18);
    expect(time - seconds).toBeGreaterThan(3);
  });
});
