/** The Rocket Launcher's and the Quiver's tandem rules side by side in `directDamage`: each keeps to its own source. */
import { describe, expect, it } from 'vitest';
import { bossHit, TUNING, WEAPONS } from '../../weapons/data';
import { QUIVER_MODS } from '../../weapons/quiverMods';
import { directDamage, TANDEM_ARMOUR_GAIN, TANDEM_ARMOUR_MOST } from './armour';
import { CHOPPER, TANK } from './data';

const ROCKET = WEAPONS.rocket.damage;
const ROCKET_TANDEM = ROCKET * TUNING.rocketTandem.directMult;
const Q = QUIVER_MODS.tandem;
const QUIVER_FULL = Q.damage * Q.vehicle;

describe('two tandem rules in directDamage', () => {
  it('each full-size round kills a tank in one on every part', () => {
    for (const p of TANK.parts) {
      expect(directDamage(TANK, p, ROCKET_TANDEM, 'rocket', 'rocket_tandem'), p.id).toBeGreaterThanOrEqual(TANK.health);
      expect(directDamage(TANK, p, QUIVER_FULL, 'rocket', 'quiver_tandem'), p.id).toBeGreaterThanOrEqual(TANK.health);
    }
  });

  it('the Quiver jet never takes the Rocket Launcher tank floor: a nano share stays a share', () => {
    const hull = TANK.parts.find(p => p.id === 'hull')!;
    const nano = directDamage(TANK, hull, QUIVER_FULL * Q.nanoVehicle, 'rocket', 'quiver_tandem');
    expect(nano).toBeLessThan(TANK.health);
    expect(nano).toBeCloseTo(Math.min(QUIVER_FULL * Q.nanoVehicle * TANDEM_ARMOUR_GAIN, TANDEM_ARMOUR_MOST) * Math.max(1, hull.scale));
  });

  it('the rocket tandem never takes the Quiver gain off a tank: a chopper gets plain shaped-charge maths', () => {
    const body = CHOPPER.parts.find(p => p.id === 'body')!;
    expect(directDamage(CHOPPER, body, ROCKET_TANDEM, 'rocket', 'rocket_tandem')).toBe(directDamage(CHOPPER, body, ROCKET_TANDEM, 'rocket', 'rocket'));
    expect(directDamage(CHOPPER, body, ROCKET_TANDEM, 'rocket', 'rocket_tandem')).toBeLessThan(CHOPPER.health);
  });

  it('bosses stay on bossHit: neither tandem source makes a boss hit an instakill', () => {
    expect(bossHit(true, ROCKET_TANDEM, ROCKET * TUNING.rocketTandem.bossMult)).toBeLessThan(9999);
    expect(bossHit(true, QUIVER_FULL)).toBe(QUIVER_FULL);
  });
});
