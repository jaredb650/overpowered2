/**
 * Aim down sights: right click on a gun whose right button does nothing else. Toggled by default, held with `aimHold`; a
 * dash or a slide drops it, a reload suspends it; it tightens the cone and walks the player. The scoped guns and every gun
 * with its own use for the button keep it.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ShotSpec, WeaponId } from '../core/gameplay';
import { MOVE } from '../player/tuning';
import { TUNING, WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

let r: Range;
let fov = 1;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
  r.weapons.setLoadout(['smg', 'shotgun', 'sabot', 'autocannon', 'lance', 'buzzsaw', 'quiver', 'sword', 'kiln', 'rocket'], 0);
  (r.ctx.camera as unknown as { setAim(f: number, l: number): void }).setAim = f => { fov = f; };
  fov = 1;
  r.run(0.5);
});

function draw(id: WeaponId): void {
  r.weapons.switchTo(id);
  r.run(0.6);
  expect(r.weapons.current).toBe(id);
}

/** Every pellet's angle off the look, over `shots` trigger pulls. */
function pelletAngles(shots: number): number[] {
  const angles: number[] = [];
  const fire = r.combat.fireRay.bind(r.combat);
  r.combat.fireRay = (o: THREE.Vector3, d: THREE.Vector3, s: ShotSpec) => {
    angles.push(d.angleTo(r.player.forward));
    return fire(o, d, s);
  };
  for (let i = 0; i < shots; i++) {
    r.tap('fire');
    r.run(WEAPONS.shotgun.interval + 0.3); // past the refire and the kick settling, so the cone measured is the sight's alone
    // Never empty: an empty pump reloads, a reload lowers the sights, and a pull then cuts the reload short from the hip.
    r.weapons.refillMagazines();
  }
  r.combat.fireRay = fire;
  return angles;
}

describe('aim down sights', () => {
  it('is on the guns whose right button does nothing else, and only them', () => {
    const ads = (Object.keys(WEAPONS) as WeaponId[]).filter(id => WEAPONS[id].ads);
    expect(ads).toEqual(['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail', 'shotgun', 'thresher', 'billhook', 'mattock', 'mgl', 'howitzer', 'furrow', 'auger', 'rivet', 'ultramag', 'autoraffica', 'tacker', 'sprig', 'piledriver', 'metalstorm', 'kiln', 'gaff']);
    // The Deuce's right click is both barrels, the Judge's its fanning, the Rocket's its laser, the Stakegun's its other round
    // (the Piledriver's went to R held and it aims). The Rivet aims again since its burst went to the Autoraffica, whose burst is the trigger's.
    for (const id of ['rocket', 'sabot', 'autocannon', 'lance', 'buzzsaw', 'quiver', 'sword', 'knife', 'deuce', 'judge', 'stakegun'] as WeaponId[]) {
      expect(WEAPONS[id].ads, id).toBeUndefined();
    }
  });

  it('toggles on a click by default, over the gun’s time, and narrows the view', () => {
    expect(r.weapons.aimHold).toBe(false);
    r.tap('aim');
    r.run(WEAPONS.smg.ads!.time / 2);
    expect(r.weapons.aim).toBeGreaterThan(0.1);
    expect(r.weapons.aim).toBeLessThan(0.9);
    r.run(WEAPONS.smg.ads!.time);
    expect(r.weapons.aim).toBe(1);
    expect(fov).toBeCloseTo(1 - WEAPONS.smg.ads!.zoom, 5);
    r.tap('aim');
    r.run(0.4);
    expect(r.weapons.aim).toBe(0);
    expect(fov).toBe(1);
  });

  it('in hold mode is up only while the button is down', () => {
    r.weapons.aimHold = true;
    r.input.simulate('aim', true);
    r.run(0.4);
    expect(r.weapons.aim).toBe(1);
    r.input.simulate('aim', false);
    r.run(0.4);
    expect(r.weapons.aim).toBe(0);
    // A click is not a toggle in this mode.
    r.tap('aim');
    r.run(0.4);
    expect(r.weapons.aim).toBe(0);
  });

  it('tightens the shotgun’s cone', () => {
    draw('shotgun');
    const hip = pelletAngles(8);
    r.tap('aim');
    r.run(0.5);
    expect(r.weapons.aim).toBe(1);
    const aimed = pelletAngles(8);
    const cone = WEAPONS.shotgun.spread;
    expect(Math.max(...aimed)).toBeLessThanOrEqual(cone * TUNING.ads.spread + 1e-6);
    expect(Math.max(...hip)).toBeGreaterThan(cone * TUNING.ads.spread);
  });

  it('is dropped by a dash or a slide, and a toggle does not come back after', () => {
    for (const move of ['dashing', 'sliding'] as const) {
      r.tap('aim');
      r.run(0.4);
      expect(r.weapons.aim).toBe(1);
      (r.player as unknown as Record<string, boolean>)[move] = true;
      r.run(0.4);
      expect(r.weapons.aim, move).toBe(0);
      (r.player as unknown as Record<string, boolean>)[move] = false;
      r.run(0.4);
      expect(r.weapons.aim, move).toBe(0);
    }
  });

  it('in hold mode comes back after a dash if the button is still down', () => {
    r.weapons.aimHold = true;
    r.input.simulate('aim', true);
    r.run(0.4);
    (r.player as unknown as { dashing: boolean }).dashing = true;
    r.run(0.3);
    expect(r.weapons.aim).toBe(0);
    (r.player as unknown as { dashing: boolean }).dashing = false;
    r.run(0.4);
    expect(r.weapons.aim).toBe(1);
  });

  it('drops for a reload and comes back after it when toggled', () => {
    r.tap('aim');
    r.run(0.4);
    r.weapons.ammo().mag = 5;
    r.tap('reload');
    r.run(0.3);
    expect(r.weapons.reloading).toBe(true);
    expect(r.weapons.aim).toBe(0);
    r.run(WEAPONS.smg.reloadTime + 0.4);
    expect(r.weapons.reloading).toBe(false);
    expect(r.weapons.aim).toBe(1);
  });

  it('is dropped by a weapon switch', () => {
    r.tap('aim');
    r.run(0.4);
    draw('shotgun');
    expect(r.weapons.aim).toBe(0);
  });

  it('walks the player', () => {
    r.tap('aim');
    r.run(0.4);
    r.player.velocity.set(MOVE.runSpeed, 0, 0);
    r.run(1 / 60);
    const speed = Math.hypot(r.player.velocity.x, r.player.velocity.z);
    expect(speed).toBeLessThanOrEqual(MOVE.runSpeed * TUNING.ads.speed + 1e-6);
  });

  it('leaves the scoped guns’ zoom as it was', () => {
    for (const id of ['sabot', 'autocannon'] as WeaponId[]) {
      draw(id);
      r.tap('aim');
      r.run(0.4);
      expect(r.weapons.scoped, id).toBe(true);
      expect(r.weapons.aim, id).toBe(0);
      expect(fov, id).toBe(1);
      r.tap('aim');
      r.run(0.4);
      expect(r.weapons.scoped, id).toBe(false);
    }
  });

  it('leaves every gun with its own right-button use alone', () => {
    for (const id of ['lance', 'buzzsaw', 'quiver', 'sword'] as WeaponId[]) {
      draw(id);
      r.tap('aim');
      r.input.simulate('aim', true);
      r.run(0.4);
      expect(r.weapons.aim, id).toBe(0);
      expect(fov, id).toBe(1);
      if (id === 'buzzsaw') expect(r.weapons.charge).toBeGreaterThan(0);
      r.input.simulate('aim', false);
      r.run(0.4);
    }
    // And a toggle pressed on one of them is not waiting when an ADS gun comes out.
    draw('smg');
    r.run(0.4);
    expect(r.weapons.aim).toBe(0);
  });

  it('gives the Kiln hip-zoom on right click without raising sights, matching akimbo', () => {
    const vmAim: number[] = [];
    (r.ctx.viewmodel as unknown as { setAim(a: number): void }).setAim = a => { vmAim.push(a); };
    draw('kiln');
    vmAim.length = 0;

    // Toggle mode narrows FOV to 0.7 (0.3 zoom) while keeping the viewmodel in hip pose.
    r.tap('aim');
    r.run(0.3);
    expect(r.weapons.aim).toBe(1);
    expect(fov).toBeCloseTo(1 - WEAPONS.kiln.ads!.zoom, 5);
    expect(vmAim.length).toBeGreaterThan(0);
    expect(vmAim.every(a => a === 0)).toBe(true);

    // Shift focus zoom stacks on top of Kiln hip-zoom.
    r.input.simulate('dash', true);
    r.run(0.3);
    expect(r.weapons.adsZoom.mag).toBeGreaterThan(1.05);
    r.input.simulate('dash', false);
    r.tap('aim');
    r.run(0.3);
    expect(r.weapons.aim).toBe(0);
    expect(fov).toBe(1);

    // Hold mode zooms only while RMB is held and still never raises the viewmodel.
    r.weapons.aimHold = true;
    vmAim.length = 0;
    r.input.simulate('aim', true);
    r.run(0.3);
    expect(r.weapons.aim).toBe(1);
    expect(fov).toBeCloseTo(0.7, 5);
    expect(vmAim.every(a => a === 0)).toBe(true);
    r.input.simulate('aim', false);
    r.run(0.3);
    expect(r.weapons.aim).toBe(0);
    expect(fov).toBe(1);
  });
});
