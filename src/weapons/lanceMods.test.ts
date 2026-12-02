/**
 * The Lance's nine weapon mods: catalogue unlock waves (< 10 in Endless Humans incl. Office), slot exclusions,
 * stacking, ADS scope without sway, Stage-3 Overcharge + thermal vent lockout, Quick Capacitor charge & wall loss,
 * Prism Splitter deterministic 3-beam fan, Storage Cell charge banking, Rapid Cycler ball cadence, Sticky Plasma
 * attachment & fuse, Arc Ball lightning zaps, Implosion Ball gravity vortex & pop, and co-op Watcher replay.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FireNote, ModId } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { TUNING, WEAPONS } from './data';
import { LANCE_LOOK } from './lance';
import { LANCE_MODS } from './lanceMods';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { makeRange, type Dummy, type Range } from './testkit';
import { REMOTE_MODS, WATCHED, Watcher, type Shooter } from './watch';

const T = TUNING.lance;
const BEAM = T.beam;
const FULL_HOLD = T.tapTime + T.chargeTime + 0.1;

const LANCE_MOD_IDS: readonly ModId[] = [
  'lanceScope', 'lanceOvercharge', 'lanceQuickCap', 'lancePrism',
  'lanceStorage', 'lanceRapid', 'lanceSticky', 'lanceArc', 'lanceImplosion',
];

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function friend(at = v(0, 1, 0)): Shooter & { gestures: string[] } {
  const gestures: string[] = [];
  return {
    eye: at.clone(), forward: v(0, 0, -1), velocity: v(0, 0, 0), gestures, seat: 1,
    muzzle: (out: THREE.Vector3) => out.copy(at).add(v(0.2, -0.2, -0.5)),
    gesture: kind => { gestures.push(kind); },
  };
}

describe('Lance mod catalogue, slots, and stacking', () => {
  it('registers all 9 mods in MODS, MOD_ORDER, MOD_WARES, and REMOTE_MODS', () => {
    for (const id of LANCE_MOD_IDS) {
      expect(MODS[id], id).toBeDefined();
      expect(MODS[id].weapon, id).toBe('lance');
      expect(MOD_ORDER, id).toContain(id);
      expect(REMOTE_MODS[id], id).toBeDefined();
      expect(MOD_WARES[id], id).toBeDefined();
      expect(MOD_WARES[id].lore.length, id).toBeGreaterThan(10);
      // Every Lance mod unlocks before round 10 in Endless Humans (and its Office variant, contract 'outpost').
      expect(lockWave('outpost', MOD_WARES[id].wave), id).toBeLessThan(10);
    }
  });

  it('enforces capacitor and ball slot exclusions while stacking independent slots', () => {
    expect(MODS.lanceOvercharge.slot).toBe('capacitor');
    expect(MODS.lanceQuickCap.slot).toBe('capacitor');
    expect(MODS.lanceSticky.slot).toBe('ball');
    expect(MODS.lanceArc.slot).toBe('ball');
    expect(MODS.lanceImplosion.slot).toBe('ball');

    // Rapid stacks with every ball mod; Scope, Overcharge, Prism, Storage stack together.
    const stacked = moddedDef('lance', new Set<ModId>([
      'lanceScope', 'lanceOvercharge', 'lancePrism', 'lanceStorage', 'lanceRapid', 'lanceArc',
    ]));
    expect(stacked.ads).toBeDefined();
    expect(stacked.lance).toEqual({
      scope: true,
      capacitor: 'overcharge',
      prism: true,
      storage: true,
      rapid: true,
      ball: 'arc',
    });
  });
});

describe('Lance mods on the test range', () => {
  let r: Range;

  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('lance');
    r.tap('weapon7');
    r.run(0.5);
    r.record.sounds.length = 0;
  });

  const fit = (...ids: ModId[]) => {
    for (const id of ids) {
      r.weapons.grantMod(id);
      expect(r.weapons.fitMod(id, true)).toBe(true);
    }
  };
  const cell = () => r.weapons.ammo('lance').mag;
  const click = (fps = 60) => {
    r.input.simulate('fire', true);
    r.run(1 / fps, fps);
    r.input.simulate('fire', false);
    r.run(1 / fps, fps);
  };
  const hold = (seconds: number, fps = 60) => {
    r.input.simulate('fire', true);
    r.run(seconds, fps);
    r.input.simulate('fire', false);
    r.run(1 / fps, fps);
  };
  const holdR = (seconds = T.modeHold + 0.05) => {
    r.input.simulate('reload', true);
    r.run(seconds);
    r.input.simulate('reload', false);
    r.run(1 / 60);
  };
  const ballMode = () => {
    holdR();
    expect(r.weapons.lance.mode).toBe('ball');
  };
  const burnHits = (d: Dummy) => d.hits.filter(h => h.type === 'fire');
  const balls = () => r.combat.projectiles.active.filter(p => p.kind === 'plasma');

  describe('1. Scope (lanceScope)', () => {
    it('lets RMB aim down sights and Shift focus-zoom, while stock Lance does not ADS', () => {
      // Stock Lance does not ADS on RMB.
      r.input.simulate('aim', true);
      r.run(0.35);
      expect(r.weapons.aim).toBe(0);
      r.input.simulate('aim', false);
      r.run(0.1);

      // With Scope fitted, RMB aims down sights and Shift (dash) engages breath focus zoom.
      fit('lanceScope');
      r.input.simulate('aim', true);
      r.run(0.35);
      expect(r.weapons.aim).toBeGreaterThan(0.9);
      expect(r.weapons.adsZoom.mag).toBe(1);

      r.input.simulate('dash', true);
      r.run(0.3);
      expect(r.weapons.adsZoom.on).toBe(true);
      expect(r.weapons.adsZoom.mag).toBeGreaterThan(1.3);

      // Charging while aimed does not cancel ADS.
      r.input.simulate('fire', true);
      r.run(0.5);
      expect(r.weapons.aim).toBeGreaterThan(0.9);
      r.input.simulate('fire', false);
      r.input.simulate('dash', false);
      r.input.simulate('aim', false);
      r.run(0.05);
      r.tap('aim');
      r.run(0.35);
      expect(r.weapons.aim).toBe(0);
    });
  });

  describe('2. Overcharge Capacitor (lanceOvercharge)', () => {
    it('climbs to Stage 3 past full charge, fires a 3 s orbital-class overbeam, and vaporizes', () => {
      fit('lanceOvercharge');
      const firedKinds: string[] = [];
      const off = r.ctx.events.on('weapon:fired', e => firedKinds.push(e.note?.kind ?? 'gun'));
      const d = r.enemies.add(0, -14);
      const over = LANCE_MODS.overcharge;

      r.input.simulate('fire', true);
      r.run(T.tapTime + T.chargeTime + over.chargeTime + 0.08);
      expect(LANCE_LOOK.overcharge).toBeCloseTo(1, 2);
      r.input.simulate('fire', false);
      r.run(1 / 60);

      expect(firedKinds).toContain('overbeam');
      expect(r.weapons.lance.beaming).toBe(true);
      // Still beaming well past stock beam's 2 s duration.
      r.run(BEAM.seconds + 0.3);
      expect(r.weapons.lance.beaming).toBe(true);
      r.run(over.seconds - BEAM.seconds);
      expect(r.weapons.lance.beaming).toBe(false);
      expect(cell()).toBe(WEAPONS.lance.magSize - over.cost);

      const hits = burnHits(d);
      expect(hits.length).toBeGreaterThan(10);
      expect(hits.every(h => h.vaporize === true)).toBe(true);
      expect(hits[0]!.amount).toBeCloseTo(over.dps * BEAM.tick, 3);
      off();
    });

    it('vents thermally and briefly locks the gun when held too long past full overcharge', () => {
      fit('lanceOvercharge');
      const d = r.enemies.add(0, -10);
      const over = LANCE_MODS.overcharge;

      r.input.simulate('fire', true);
      r.run(T.tapTime + T.chargeTime + over.chargeTime + over.ventAfter + 0.15);
      r.input.simulate('fire', false);

      expect(r.weapons.lance.beaming).toBe(false);
      expect(LANCE_LOOK.vent).toBeGreaterThan(0);
      expect(r.weapons.ammoMode).toBe('VENTING');
      expect(r.record.sounds).toContain('lance_vent');
      expect(cell()).toBe(WEAPONS.lance.magSize);
      expect(d.hits.length).toBe(0);

      // Locked out: clicking during vent lock fires nothing.
      click();
      expect(d.hits.length).toBe(0);

      // Once lockout clears, the gun works again.
      r.run(over.ventLock + 0.1);
      expect(LANCE_LOOK.vent).toBe(0);
      click();
      expect(d.hits.length).toBeGreaterThan(0);
    });
  });

  describe('3. Quick Capacitor (lanceQuickCap)', () => {
    it('reaches full charge in ~0.8 s and loses one wall of rail penetration', () => {
      fit('lanceQuickCap');
      expect(r.weapons.fitMod('lanceOvercharge', false)).toBe(false);

      // Charges to full in 0.8 s (well before stock 1.3 s).
      r.input.simulate('fire', true);
      r.run(T.tapTime + LANCE_MODS.quickCap.chargeTime + 0.05);
      expect(r.weapons.charge).toBe(1);
      r.input.simulate('fire', false);
      // Wait for full beam duration + recovery before testing rail tap.
      r.run(BEAM.seconds + BEAM.recover + 0.15);

      // Rail shot penetrates 1 wall (not 2).
      r.wall(-6, 0.25);
      r.wall(-12, 0.25);
      const afterOne = r.enemies.add(0, -9);
      const afterTwo = r.enemies.add(0, -16);
      click();
      r.run(0.2);
      expect(afterOne.hits.length).toBeGreaterThan(0);
      expect(afterTwo.hits.length).toBe(0);
    });
  });

  describe('4. Prism Splitter (lancePrism)', () => {
    it('fires 3 deterministic beams in a fixed fan that hit left, center, and right targets', () => {
      fit('lancePrism');
      const dist = 16;
      const sideX = Math.sin(LANCE_MODS.prism.angles[2]) * dist;
      const sideZ = -Math.cos(LANCE_MODS.prism.angles[2]) * dist;
      const left = r.enemies.add(-sideX, sideZ);
      const center = r.enemies.add(0, -dist);
      const right = r.enemies.add(sideX, sideZ);
      const outside = r.enemies.add(6, -dist);

      hold(FULL_HOLD);
      r.run(0.35);

      expect(burnHits(left).length).toBeGreaterThan(0);
      expect(burnHits(center).length).toBeGreaterThan(0);
      expect(burnHits(right).length).toBeGreaterThan(0);
      expect(burnHits(outside).length).toBe(0);
    });
  });

  describe('5. Storage Cell (lanceStorage)', () => {
    it('banks a full charge on release, survives dashing/moving, and fires immediately on next LMB', () => {
      fit('lanceStorage');
      const d = r.enemies.add(0, -12);

      // Charge to full and release -> banks instead of firing.
      hold(FULL_HOLD);
      expect(r.weapons.lance.beaming).toBe(false);
      expect(LANCE_LOOK.stored).toBeGreaterThan(0);
      expect(r.weapons.ammoMode).toContain('STORED');
      expect(d.hits.length).toBe(0);

      // Move / wait 2 seconds while banked.
      r.player.velocity.set(14, 0, 0);
      r.run(2.0);
      expect(LANCE_LOOK.stored).toBeGreaterThan(0);
      expect(r.weapons.lance.beaming).toBe(false);

      // Quick tap of LMB immediately releases the banked beam!
      click();
      expect(r.weapons.lance.beaming).toBe(true);
      expect(LANCE_LOOK.stored).toBe(0);
      r.run(0.25);
      expect(burnHits(d).length).toBeGreaterThan(0);
    });

    it('fizzles cleanly if held longer than storage holdSeconds', () => {
      fit('lanceStorage');
      hold(FULL_HOLD);
      expect(LANCE_LOOK.stored).toBeGreaterThan(0);
      r.run(LANCE_MODS.storage.holdSeconds + 0.2);
      expect(LANCE_LOOK.stored).toBe(0);
      expect(cell()).toBe(WEAPONS.lance.magSize);
      expect(r.record.sounds).toContain('railgun_fizzle');
    });
  });

  describe('6. Rapid Cycler (lanceRapid)', () => {
    it('fires plasma balls roughly twice as fast and stacks with ball mods', () => {
      ballMode();
      let stockFired = 0;
      for (let i = 0; i < 6; i++) {
        click();
        r.run(0.11);
      }
      stockFired = r.weapons.lance.fired.balls;

      // Reset cell and fit Rapid + Arc.
      r.weapons.give('lance');
      fit('lanceRapid', 'lanceArc');
      const before = r.weapons.lance.fired.balls;
      for (let i = 0; i < 6; i++) {
        click();
        r.run(0.11);
      }
      const rapidFired = r.weapons.lance.fired.balls - before;
      expect(rapidFired).toBeGreaterThan(stockFired);
      expect(rapidFired).toBe(6);
      expect(balls().some(b => b.lanceMod === 'arc')).toBe(true);
    });
  });

  describe('7. Sticky Plasma (lanceSticky)', () => {
    it('sticks to a moving enemy and pops ~1 s later with focused plasma damage', () => {
      fit('lanceSticky');
      ballMode();
      const d = r.enemies.add(0, -10);
      click();
      // Let ball reach the target and latch on.
      r.run(0.35);
      const stuck = balls().find(b => b.sticky);
      expect(stuck).toBeDefined();
      expect(stuck!.resting).toBe(true);
      const beforePop = r.record.explosions;

      // Move enemy sideways while stuck: ball follows it!
      d.position.x = 3.5;
      for (const bone of d.char.bones) {
        bone.position.x += 3.5;
        bone.updateMatrixWorld(true);
      }
      r.run(0.3);
      expect(stuck!.position.x).toBeGreaterThan(2.0);
      expect(r.record.explosions).toBe(beforePop);

      // Pops ~1 s after latching.
      r.run(0.75);
      expect(r.record.explosions).toBeGreaterThan(beforePop);
      expect(d.hits.some(h => h.type === 'explosive')).toBe(true);
    });
  });

  describe('8. Arc Ball (lanceArc)', () => {
    it('zaps nearby enemies with cyan lightning as the plasma ball flies past', () => {
      fit('lanceArc');
      ballMode();
      // Enemy 3.5 m off the ball's line (within 5.5 m arc radius, well outside direct hit radius).
      const beside = r.enemies.add(3.5, -14);
      click();
      expect(balls().some(b => b.lanceMod === 'arc')).toBe(true);
      r.run(0.6);
      expect(beside.hits.length).toBeGreaterThan(0);
      expect(beside.hits.some(h => h.amount === LANCE_MODS.arc.damage)).toBe(true);
      expect(r.record.sounds).toContain('lance_arc');
    });
  });

  describe('9. Implosion Ball (lanceImplosion)', () => {
    it('pulls nearby enemies inward on impact and then pops with radial damage', () => {
      fit('lanceImplosion');
      ballMode();
      r.wall(-12, 0.3);
      const near = r.enemies.add(4.5, -11);
      const startDist = Math.hypot(near.position.x, near.position.z + 12);

      click();
      expect(balls().some(b => b.lanceMod === 'implosion')).toBe(true);
      // Let ball hit the wall at z = -12 (~0.32 s), then pull for 0.5 s.
      r.run(0.8);
      expect(r.record.sounds).toContain('lance_implode_pull');
      const pulledDist = Math.hypot(near.position.x, near.position.z + 12);
      expect(pulledDist).toBeLessThan(startDist - 1.5);

      // Finish pull duration -> pop blast!
      r.run(0.55);
      expect(r.record.sounds).toContain('lance_implode_pop');
      expect(near.hits.some(h => h.type === 'explosive')).toBe(true);
    });
  });

  describe('Co-op Watcher replay', () => {
    it('replays overbeam and prism beams for a teammate without hurting anyone', () => {
      const d = r.enemies.add(0, -10);
      const f = friend();
      const watcher = new Watcher(r.ctx, f);
      watcher.hold('lance', ['lanceOvercharge', 'lancePrism']);

      const before = WATCHED.beams;
      const note: FireNote = {
        kind: 'overbeam', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: v(0, 0, 0),
      };
      watcher.fire('lance', f.eye, f.forward, note);
      expect(WATCHED.beams).toBe(before + 1);
      watcher.update(0.2);
      watcher.loop('beam', null, null, false);
      expect(d.hits.length).toBe(0);
    });
  });
});
