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
import { LANCE_LOOK, beamGirth, beamHurtRadius, comboFromGiant, type Lance } from './lance';
import { LANCE_MODS } from './lanceMods';
import { HOLD_BONE, HOLD_NONE } from './hold';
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

    it('fans at fixed ±9°, each beam drawn thin enough that the three stand apart at 20 m', () => {
      const [l, c, rr] = LANCE_MODS.prism.angles;
      expect(c).toBe(0);
      expect(l).toBe(-rr);
      expect(rr * 180 / Math.PI).toBeCloseTo(9, 3);
      // The side beams dip a fixed 2.3°, so the fan opens on the firer's own screen and still meets a body 20 m out.
      expect(LANCE_MODS.prism.dip * 180 / Math.PI).toBeCloseTo(2.29, 1);
      expect(1.62 - 20 * Math.tan(LANCE_MODS.prism.dip)).toBeGreaterThan(0.6);
      // Adjacent beams 20 m out are further apart than one beam's whole drawn glow (sheath) as it leaves the gun.
      const apart = 2 * 20 * Math.sin(rr / 2);
      const glow = BEAM.sheath * BEAM.thick * LANCE_MODS.prism.widthScale;
      expect(apart).toBeGreaterThan(glow * 1.4);
    });

    it('each prism beam hurts within its own drawn core and not a whole beam\'s', () => {
      fit('lancePrism');
      // 15 m out, halfway between the middle beam and the right one: 1.18 m from either line, which is inside a whole
      // beam's core (1.27 m half-width, plus the body's 0.35 m) but outside a prism beam's (0.51 m plus 0.35 m).
      const half = LANCE_MODS.prism.angles[2] / 2;
      const off = r.enemies.add(15 * Math.tan(half), -15);
      const on = r.enemies.add(0, -15);
      hold(FULL_HOLD);
      r.run(0.3);
      expect(burnHits(on).length).toBeGreaterThan(0);
      expect(burnHits(off).length).toBe(0);
    });
  });

  describe('Beam hurts what it draws', () => {
    type Look = { beams: { column: { scale: THREE.Vector3 } }[] };
    type State = { t: number; duration: number; widthScale: number; radius: number };
    const lance = () => r.weapons.lance as unknown as { look: Look; beamState: State };
    /** Half the drawn white core's width, metres (the core strip is 0.5 m wide at scale 1, scaled by width x 2 x girth). */
    const drawnHalf = () => lance().look.beams[0]!.column.scale.x * 0.5 * 0.5;

    it.each([
      ['stock', [] as ModId[], 1.2, 1.35],
      ['overcharge', ['lanceOvercharge'] as ModId[], 2.4, 2.6],
      ['prism', ['lancePrism'] as ModId[], 0.48, 0.54],
    ])('%s: its hurt radius is half its drawn core, all the way through', (_name, mods, lo, hi) => {
      fit(...mods);
      r.input.simulate('fire', true);
      r.run(T.tapTime + T.chargeTime + (mods.includes('lanceOvercharge') ? LANCE_MODS.overcharge.chargeTime + 0.08 : 0.1));
      r.input.simulate('fire', false);
      r.run(1 / 60);
      expect(r.weapons.lance.beaming).toBe(true);
      const b = lance().beamState;
      const start = beamHurtRadius(0, b.duration, b.widthScale, b.radius);
      expect(start).toBeGreaterThan(lo);
      expect(start).toBeLessThan(hi);
      for (let i = 0; i < 8; i++) {
        const hurt = beamHurtRadius(b.t, b.duration, b.widthScale, b.radius);
        // The core flickers ±13 % about its width.
        expect(Math.abs(drawnHalf() - hurt) / hurt).toBeLessThan(0.15);
        r.run(b.duration * 0.1);
      }
    });

    it('stock: a trooper 1.6 m off the line, inside the drawn core, burns; one 2.4 m off does not', () => {
      const inside = r.enemies.add(1.6, -10);
      const outside = r.enemies.add(-2.4, -10);
      hold(FULL_HOLD);
      r.run(0.3);
      expect(burnHits(inside).length).toBeGreaterThan(0);
      expect(burnHits(outside).length).toBe(0);
      expect(BEAM.width * 0.5 * beamGirth(0)).toBeGreaterThan(1.2);
    });

    it('overcharge: a trooper 2.7 m off the line is inside its 5 m core and is vaporized', () => {
      fit('lanceOvercharge');
      const inside = r.enemies.add(2.7, -12);
      const outside = r.enemies.add(-4, -12);
      r.input.simulate('fire', true);
      r.run(T.tapTime + T.chargeTime + LANCE_MODS.overcharge.chargeTime + 0.08);
      r.input.simulate('fire', false);
      r.run(0.3);
      const hits = burnHits(inside);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every(h => h.vaporize === true)).toBe(true);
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

  describe('7b. Sticky Plasma on a body (lanceSticky)', () => {
    /** A man with a real spine and chest under one root, as the rig has them (spine 1, chest 2). */
    const rigged = (x: number, z: number) => {
      const enemy = r.enemies.add(x, z, 100000);
      const root = new THREE.Group();
      root.position.copy(enemy.position);
      const spine = enemy.char.bones[1]!;
      const chest = enemy.char.bones[2]!;
      spine.position.set(0, 0.8, 0);
      chest.position.set(0, 0.2, 0);
      root.add(spine);
      spine.add(chest);
      root.updateMatrixWorld(true);
      const char = enemy.char as unknown as { epoch: number; live: boolean };
      char.epoch = 0;
      char.live = true;
      const move = (nx: number, nz: number) => {
        enemy.position.set(nx, 0, nz);
        enemy.center.set(nx, 1.2, nz);
        root.position.set(nx, 0, nz);
        root.updateMatrixWorld(true);
      };
      return { enemy, root, spine, chest, move };
    };
    /** Fires a sticky ball and steps until it has stuck. Returns it and the seconds it took. */
    const stickOne = () => {
      click();
      let t = 0;
      let ball = balls()[0];
      while (ball && !ball.resting && t < 1) {
        r.run(1 / 60);
        t += 1 / 60;
        ball = balls()[0];
      }
      expect(ball?.resting).toBe(true);
      return ball!;
    };
    /** Steps until the ball has gone off; the seconds that took. */
    const untilPop = (ball: ReturnType<typeof balls>[number], limit = 3) => {
      const before = r.record.explosions;
      let t = 0;
      while (ball.live && r.record.explosions === before && t < limit) {
        r.run(1 / 60);
        t += 1 / 60;
      }
      return t;
    };

    it('takes hold of the nearest bone still on the body when the hit cut off the bone it struck, rides it, and pops at 1 s', () => {
      fit('lanceSticky');
      ballMode();
      const man = rigged(0, -8);
      // The ball's own hit cut the chest away (gore folds its bone, Character.hideLimb) before the charge took hold.
      man.chest.scale.setScalar(1e-5);
      man.root.updateMatrixWorld(true);
      const ball = stickOne();
      expect(ball.hold.kind).toBe(HOLD_BONE);
      expect(ball.hold.bone).toBe(1);
      const local = man.spine.worldToLocal(ball.position.clone());
      for (let i = 1; i <= 20; i++) {
        man.move(i * 0.15, -8 - i * 0.05);
        r.run(1 / 60);
        expect(ball.resting).toBe(true);
        expect(ball.position.distanceTo(man.spine.localToWorld(local.clone()))).toBeLessThan(1e-4);
      }
      const t = 20 / 60 + untilPop(ball);
      expect(t).toBeGreaterThan(LANCE_MODS.sticky.fuse - 0.1);
      expect(t).toBeLessThan(LANCE_MODS.sticky.fuse + 0.1);
    });

    it('loses its hold (the bone is cut away under it) and still pops on its fuse where it was, not floating for 20 s', () => {
      fit('lanceSticky');
      ballMode();
      const man = rigged(0, -8);
      const ball = stickOne();
      expect(ball.hold.kind).toBe(HOLD_BONE);
      expect(ball.hold.bone).toBe(2);
      r.run(0.2);
      man.chest.scale.setScalar(1e-5);
      man.root.updateMatrixWorld(true);
      const at = ball.position.clone();
      r.run(1 / 60);
      expect(ball.hold.kind).toBe(HOLD_NONE);
      expect(ball.resting).toBe(true);
      expect(ball.life).toBeLessThan(LANCE_MODS.sticky.fuse);
      r.run(0.3);
      expect(ball.position.distanceTo(at)).toBeLessThan(1e-6);
      const t = 0.2 + 1 / 60 + 0.3 + untilPop(ball);
      expect(t).toBeGreaterThan(LANCE_MODS.sticky.fuse - 0.1);
      expect(t).toBeLessThan(LANCE_MODS.sticky.fuse + 0.1);
      expect(ball.live).toBe(false);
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

  describe('10. Lance ball mod isolation (no leak onto other projectiles)', () => {
    for (const ballMod of ['lanceImplosion', 'lanceArc', 'lanceSticky'] as const) {
      it(`with ${ballMod} fitted and fired, thrown hand grenades stay completely plain`, () => {
        fit(ballMod);
        ballMode();
        r.wall(-14, 0.3);
        const bystander = r.enemies.add(3.0, -10);
        // Fire a Lance ball first so the shared Weapons.projectile spec and projectile pool hold its state.
        click();
        r.run(1.5);
        r.combat.projectiles.clear();
        const implosionsBefore = r.combat.projectiles.implosions.stats.spawned;
        r.record.sounds.length = 0;
        bystander.hits.length = 0;

        // Throw a hand grenade and let it fly & detonate.
        r.input.simulate('grenade', true);
        r.run(0.05);
        r.input.simulate('grenade', false);
        r.run(1 / 60);
        const g = r.combat.projectiles.active.find(p => p.source === 'grenade');
        expect(g).toBeDefined();
        expect(g!.lanceMod).toBe(null);
        expect(g!.sticky).toBe(false);

        r.run(3.5);
        expect(r.combat.projectiles.implosions.stats.spawned).toBe(implosionsBefore);
        expect(r.record.sounds).not.toContain('lance_implode_pull');
        expect(r.record.sounds).not.toContain('lance_implode_pop');
        expect(r.record.sounds).not.toContain('lance_arc');
        expect(bystander.hits.every(h => h.source !== 'lance')).toBe(true);
      });

      it(`with ${ballMod} fitted and fired, other weapons, enemy ordnance, and co-op watcher copies never inherit Lance ball mods`, () => {
        fit(ballMod);
        ballMode();
        click();
        r.run(0.1);
        r.combat.projectiles.clear();
        const implosionsBefore = r.combat.projectiles.implosions.stats.spawned;
        r.record.sounds.length = 0;

        // Player weapons: RGL (launcher, mgl), satchel, rocket, howitzer, quiver.
        for (const id of ['mgl', 'satchel', 'rocket', 'howitzer', 'quiver'] as const) {
          r.weapons.give(id);
          r.weapons.switchTo(id);
          r.run(0.6);
          click();
          if (id === 'quiver') r.run(0.15);
          const spawned = r.combat.projectiles.active.filter(p => p.source === id);
          expect(spawned.length).toBeGreaterThan(0);
          for (const p of spawned) {
            expect(p.lanceMod).toBe(null);
            if (id !== 'satchel') expect(p.sticky).toBe(false);
          }
          r.combat.projectiles.clear();
        }

        // Enemy grenade & rocket, and a co-op watcher copy of a grenade (even with a stray lanceMod on the spec).
        r.combat.spawnProjectile({
          origin: v(0, 1.5, -8), velocity: v(0, 0, -10), kind: 'grenade', team: 'enemy', damage: 50, source: 'trooper',
          fuse: 0.2, gravity: 18, explosion: { radius: 4, damage: 50, kind: 'grenade' },
        });
        r.combat.spawnProjectile({
          origin: v(0, 1.5, -8), velocity: v(0, 0, -30), kind: 'rocket', team: 'enemy', damage: 80, source: 'rocket',
          lifetime: 1, explosion: { radius: 5, damage: 80, kind: 'rocket' },
        });
        const f = friend();
        const watcher = new Watcher(r.ctx, f);
        watcher.launch({
          origin: v(0, 1.5, -6), velocity: v(0, 0, -12), kind: 'grenade', team: 'player', damage: 1, source: 'grenade',
          fuse: 0.2, gravity: 18, explosion: { radius: 4, damage: 0, kind: 'grenade' }, lanceMod: 'implosion',
        });
        for (const p of r.combat.projectiles.active) {
          expect(p.lanceMod).toBe(null);
        }
        r.run(0.6);
        expect(r.combat.projectiles.implosions.stats.spawned).toBe(implosionsBefore);
        expect(r.record.sounds).not.toContain('lance_implode_pull');
        expect(r.record.sounds).not.toContain('lance_implode_pop');
        expect(r.record.sounds).not.toContain('lance_arc');
      });
    }
  });

  describe('11. All Lance mod pairings & synergies', () => {
    const OC_HOLD = T.tapTime + T.chargeTime + LANCE_MODS.overcharge.chargeTime + 0.1;
    const QUICK_HOLD = T.tapTime + LANCE_MODS.quickCap.chargeTime + 0.08;
    const burstHits = (d: Dummy) => d.hits.filter(h => h.type === 'explosive');

    it('Scope + Prism tightens the 3-beam fan from ±9° (hip) to ±3.5° (ADS)', () => {
      fit('lanceScope', 'lancePrism');
      // Hip-fire first: ±9°
      hold(FULL_HOLD);
      const hipDirs = r.weapons.lance.beamDirections.map(d => d.clone());
      const hipAngle = Math.atan2(hipDirs[2]!.x, -hipDirs[2]!.z);
      expect(hipAngle * 180 / Math.PI).toBeCloseTo(9, 1);
      r.run(BEAM.seconds + BEAM.recover + 0.2);

      // ADS: ±3.5°
      r.input.simulate('aim', true);
      r.run(0.3);
      expect(r.weapons.aim).toBeGreaterThan(0.9);
      hold(FULL_HOLD);
      const adsDirs = r.weapons.lance.beamDirections.map(d => d.clone());
      const adsAngle = Math.atan2(adsDirs[2]!.x, -adsDirs[2]!.z);
      expect(adsAngle * 180 / Math.PI).toBeCloseTo(3.5, 1);
      r.input.simulate('aim', false);
    });

    it('Overcharge Capacitor works in Ball mode (Overgiant: bigger, slower, deadlier, vents if overheld)', () => {
      fit('lanceOvercharge');
      ballMode();
      const d = r.enemies.add(0, -14);
      hold(OC_HOLD);
      expect(r.weapons.lance.fired.overgiants).toBe(1);
      expect(cell()).toBe(WEAPONS.lance.magSize - LANCE_MODS.overcharge.giantCost);
      expect(r.weapons.lance.giantCount).toBe(1);
      r.run(1.5);
      expect(r.weapons.lance.giantCount).toBe(0);
      const hit = burstHits(d)[0]!;
      expect(hit).toBeDefined();
      expect(hit.amount).toBeGreaterThan(T.giant.damage * 1.3);

      // Overholding in Ball mode triggers thermal vent just like Beam mode.
      (r.weapons as unknown as { slots: Record<string, { ammo: { mag: number } }> }).slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      r.input.simulate('fire', true);
      r.run(OC_HOLD + LANCE_MODS.overcharge.ventAfter + 0.15);
      r.input.simulate('fire', false);
      expect(r.weapons.lance.fired.vents).toBe(1);
      expect(r.weapons.lance.ventRemaining).toBeGreaterThan(0);
    });

    it('Overcharge + Storage banks overbeam in Beam mode and overgiant in Ball mode', () => {
      fit('lanceOvercharge', 'lanceStorage');
      hold(OC_HOLD);
      expect(r.weapons.lance.stored).toBe('overbeam');
      expect(r.weapons.ammoMode).toBe('OVERCHARGE · STORED');
      click();
      expect(r.weapons.lance.beamOvercharged).toBe(true);
      r.run(LANCE_MODS.overcharge.seconds + LANCE_MODS.overcharge.recover + 0.2);

      (r.weapons as unknown as { slots: Record<string, { ammo: { mag: number } }> }).slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      ballMode();
      hold(OC_HOLD);
      expect(r.weapons.lance.stored).toBe('overgiant');
      expect(r.weapons.ammoMode).toBe('OVERCHARGE · STORED');
      click();
      expect(r.weapons.lance.fired.overgiants).toBe(1);
    });

    it('Quick Capacitor accelerates both Giant Ball charge and Storage Cell banking to 0.8 s', () => {
      fit('lanceQuickCap', 'lanceStorage');
      ballMode();
      hold(QUICK_HOLD);
      expect(r.weapons.lance.stored).toBe('giant');
      click();
      expect(r.weapons.lance.fired.giants).toBe(1);
      expect(r.weapons.lance.giantCount).toBe(1);
    });

    it('Prism Splitter launches a 3-orb Giant Ball fan and carries Sticky / Arc / Implosion onto all 3 orbs', () => {
      // Prism + Sticky Giant -> 3 orbs fly and latch onto walls
      fit('lancePrism', 'lanceSticky');
      r.wall(-12, 0.5);
      ballMode();
      hold(FULL_HOLD);
      expect(r.weapons.lance.giantCount).toBe(3);
      r.run(0.9);
      // All 3 latched onto wall and waiting on 1.2 s fuse (still active!)
      expect(r.weapons.lance.giantCount).toBe(3);
      expect(r.record.sounds).toContain('lance_plasma');
      r.run(LANCE_MODS.sticky.giantFuse + 0.3);
      expect(r.weapons.lance.giantCount).toBe(0);

      // Prism + Arc Giant -> 3 orbs zap enemies in flight across a wide corridor (in front of the wall at z = -12)
      fit('lancePrism', 'lanceArc');
      (r.weapons as unknown as { slots: Record<string, { ammo: { mag: number } }> }).slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      const left = r.enemies.add(-5, -9);
      const right = r.enemies.add(5, -9);
      hold(FULL_HOLD);
      expect(r.weapons.lance.giantCount).toBe(3);
      r.run(0.75);
      expect(left.hits.length).toBeGreaterThan(0);
      expect(right.hits.length).toBeGreaterThan(0);
      expect(r.record.sounds).toContain('lance_arc');
      r.run(2.5);

      // Prism + Implosion Giant -> 3 orbs open 3 big gravity singularities on wall impact
      fit('lancePrism', 'lanceImplosion');
      (r.weapons as unknown as { slots: Record<string, { ammo: { mag: number } }> }).slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      const impBefore = r.combat.projectiles.implosions.stats.spawned;
      hold(FULL_HOLD);
      expect(r.weapons.lance.giantCount).toBe(3);
      r.run(1.2);
      expect(r.combat.projectiles.implosions.stats.spawned - impBefore).toBe(3);
    });

    it('Storage Cell survives mode switching so solo players can bank Beam -> launch Ball -> swap -> fire banked Beam into it', () => {
      fit('lanceStorage');
      const farEnemy = r.enemies.add(10, -14);

      // Bank a full Beam in Beam mode.
      hold(FULL_HOLD);
      expect(r.weapons.lance.stored).toBe('beam');
      expect(r.weapons.ammoMode).toBe('BEAM · STORED');

      // Switch to Ball mode: stored Beam is preserved!
      r.weapons.lance.switchMode();
      expect(r.weapons.lance.mode).toBe('ball');
      expect(r.weapons.lance.stored).toBe('beam');
      expect(r.weapons.ammoMode).toBe('BALL · BEAM STORED');

      // Fire a plasma ball without consuming the stored Beam.
      click();
      expect(r.weapons.lance.fired.balls).toBe(1);
      expect(r.weapons.lance.stored).toBe('beam');

      // Switch back to Beam mode and click once: stored Beam fires immediately and detonates the flying ball!
      r.weapons.lance.switchMode();
      expect(r.weapons.lance.mode).toBe('beam');
      expect(r.weapons.ammoMode).toBe('BEAM · STORED');
      r.run(0.15);
      click();
      expect(r.weapons.lance.beaming).toBe(true);
      expect(r.weapons.lance.fired.combos).toBe(1);
      expect(burstHits(farEnemy).length).toBeGreaterThan(0);
    });

    it('Rapid Cycler trims post-shot recovery on Rail, Beam, and Giant Ball, and mode-swap caps giant recovery', () => {
      // Stock Rail recovery vs Rapid Rail recovery.
      fit();
      click();
      const stockCd = (r.weapons as unknown as { slots: Record<string, { cooldown: number }> }).slots.lance!.cooldown;
      r.run(1);

      fit('lanceRapid');
      click();
      const rapidCd = (r.weapons as unknown as { slots: Record<string, { cooldown: number }> }).slots.lance!.cooldown;
      expect(rapidCd).toBeCloseTo(stockCd * LANCE_MODS.rapid.recoverScale, 3);
      r.run(1);

      // Firing a Giant Ball (0.7 s cooldown) then switching modes caps remaining cooldown to modeSwapCooldown (0.12 s).
      fit();
      ballMode();
      hold(FULL_HOLD);
      const giantCdBefore = (r.weapons as unknown as { slots: Record<string, { cooldown: number }> }).slots.lance!.cooldown;
      expect(giantCdBefore).toBeGreaterThan(0.5);
      r.weapons.lance.switchMode();
      const giantCdAfter = (r.weapons as unknown as { slots: Record<string, { cooldown: number }> }).slots.lance!.cooldown;
      expect(giantCdAfter).toBeLessThanOrEqual(LANCE_MODS.combo.modeSwapCooldown + 1e-6);
    });
  });

  describe('12. Beam × Plasma Ball special midair explosions (all 4 variants & scaling tiers)', () => {
    const OC_HOLD = T.tapTime + T.chargeTime + LANCE_MODS.overcharge.chargeTime + 0.1;
    const burstHits = (d: Dummy) => d.hits.filter(h => h.type === 'explosive');

    it('Plain Nova scales cleanly across Tap+Rail < Giant+Beam < Overcharge Beam + Overgiant', () => {
      // Tier 1: Tap + Rail (radius 16 m, base dmg 1400)
      fit();
      const d1 = r.enemies.add(10, -14);
      r.combat.spawnProjectile({
        origin: v(0, 1.5, -14), velocity: v(0, 0, -80), kind: 'plasma', team: 'player', damage: 60, source: 'lance', lifetime: 2,
      });
      r.run(1 / 60); // 1 frame of 80 m/s travel: swept check still catches it reliably!
      click();
      expect(r.weapons.lance.fired.combos).toBe(1);
      const tapHit = burstHits(d1)[0]!;
      expect(tapHit).toBeDefined();
      expect(tapHit.blastKind).toBe('lanceCombo');

      // Tier 2: Overbeam + Overgiant (radius 26.4 m, 2x dmg!)
      fit('lanceOvercharge', 'lanceStorage');
      const dFar = r.enemies.add(20, -14); // 20 m off-axis: outside plain 16 m blast, inside 26.4 m overBoth blast!
      const slots = (r.weapons as unknown as { slots: Record<string, { ammo: { mag: number } }> }).slots;
      slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      hold(OC_HOLD); // bank overbeam in Storage Cell!
      r.weapons.lance.switchMode();
      // Temporarily un-bank? No: launch Overgiant via non-storage or charge/bank Overgiant & swap!
      // Fire an Overgiant first (with Storage off), then immediately release a banked Overbeam into it!
      r.weapons.fitMod('lanceStorage', false);
      slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      hold(OC_HOLD); // launches Overgiant directly!
      expect(r.weapons.lance.giantCount).toBe(1);
      // Switch to Beam mode and fire Overbeam while Overgiant is still drifting!
      r.weapons.lance.switchMode();
      slots.lance!.ammo.mag = WEAPONS.lance.magSize;
      r.run(0.15);
      // Place Overgiant mid-flight at z = -14 right in front of the Overbeam
      r.weapons.lance.giantAt!.set(0, 1.5, -14);
      hold(OC_HOLD);
      expect(r.weapons.lance.fired.combos).toBe(2);
      expect(r.weapons.lance.giantCount).toBe(0);
      const overHit = burstHits(dFar)[0]!;
      expect(overHit).toBeDefined();
      expect(overHit.blastKind).toBe('lanceCombo');
      expect(overHit.amount).toBeGreaterThan(tapHit.amount);
    });

    it('Sticky Cluster Shatter triggers on flying OR stuck Sticky Balls and spawns non-recursive radial sticky sub-orbs', () => {
      fit('lanceSticky', 'lanceStorage');
      r.wall(-12, 0.5);
      const enemy = r.enemies.add(6, -11);

      // Bank a Beam in Storage, switch to Ball, stick a Sticky Ball to the wall, swap back, and fire the banked Beam before the 1 s fuse expires!
      hold(FULL_HOLD);
      r.weapons.lance.switchMode();
      click();
      r.run(0.25);
      const stuck = r.combat.projectiles.active.filter(p => p.kind === 'plasma' && p.sticky);
      expect(stuck.length).toBe(1);
      expect(stuck[0]!.resting).toBe(true);

      r.weapons.lance.switchMode();
      r.run(0.15);
      click(); // fires banked Beam immediately into the stuck Sticky Ball!
      expect(r.weapons.lance.fired.combos).toBe(1);
      expect(burstHits(enemy).some(h => h.blastKind === 'lanceComboSticky')).toBe(true);

      // Should have scattered 6 sticky sub-orbs with noCombo = true so the ongoing beam never chains them!
      const subOrbs = r.combat.projectiles.active.filter(p => p.kind === 'plasma' && p.sticky && p.noCombo);
      expect(subOrbs.length).toBe(LANCE_MODS.combo.sticky.scatterBase);
      r.run(0.4);
      expect(r.weapons.lance.fired.combos).toBe(1); // zero recursive combos!
      // Sub-orbs fly, latch, and pop within flight + max fuse!
      r.run(2.4);
      expect(r.combat.projectiles.active.filter(p => p.noCombo).length).toBe(0);
    });

    it('Arc Lightning Storm spawns a hovering supercell that bolts enemies across the room and chains secondary hops', () => {
      fit('lanceArc');
      const e1 = r.enemies.add(9, -14);
      const e2 = r.enemies.add(13, -14); // 4 m from e1 -> chain hop target!
      const e3 = r.enemies.add(-9, -14);
      const stormsBefore = r.combat.projectiles.arcStorms.stats.spawned;
      const boltsBefore = r.combat.projectiles.arcStorms.stats.bolts;

      r.combat.spawnProjectile({
        origin: v(0, 1.5, -14), velocity: v(0, 0, -25), kind: 'plasma', team: 'player', damage: 60, source: 'lance',
        lifetime: 2, lanceMod: 'arc',
      });
      click();

      expect(r.weapons.lance.fired.combos).toBe(1);
      expect(r.combat.projectiles.arcStorms.stats.spawned).toBe(stormsBefore + 1);
      expect(r.combat.projectiles.arcStorms.activeCount).toBe(1);
      expect(burstHits(e1).some(h => h.blastKind === 'lanceComboArc')).toBe(true);

      r.run(0.5);
      expect(r.combat.projectiles.arcStorms.stats.bolts).toBeGreaterThan(boltsBefore);
      expect(e1.hits.length).toBeGreaterThan(1);
      expect(e2.hits.length).toBeGreaterThan(0);
      expect(e3.hits.length).toBeGreaterThan(0);

      r.run(LANCE_MODS.combo.arc.stormDuration + 0.3);
      expect(r.combat.projectiles.arcStorms.activeCount).toBe(0);
    });

    it('Implosion Super-Singularity pulls enemies from across the room then collapses in a massive violet nova', () => {
      fit('lanceImplosion');
      const distant = r.enemies.add(11, -14);
      const startDist = distant.position.distanceTo(v(0, 1.5, -14));
      const superBefore = r.combat.projectiles.implosions.stats.superSpawned;
      const sentBooms: string[] = [];
      (r.ctx as unknown as { coop?: { hosting: boolean; world: unknown } }).coop = {
        hosting: true,
        world: { boom: (_at: THREE.Vector3, kind: string) => sentBooms.push(kind), blast: () => {}, launched: () => 0 },
      };

      r.combat.spawnProjectile({
        origin: v(0, 1.5, -14), velocity: v(0, 0, -15), kind: 'plasma', team: 'player', damage: 60, source: 'lance',
        lifetime: 2, lanceMod: 'implosion',
      });
      click();

      expect(r.weapons.lance.fired.combos).toBe(1);
      expect(r.combat.projectiles.implosions.stats.superSpawned).toBe(superBefore + 1);
      expect(sentBooms).toContain('lanceComboImplosion');
      expect(r.record.sounds).toContain('lance_combo');
      expect(r.record.sounds).toContain('lance_implode_pull');

      // Halfway through pull: distant enemy is dragged inward toward the singularity!
      r.run(0.7);
      const pulledDist = distant.position.distanceTo(v(0, 1.5, -14));
      expect(pulledDist).toBeLessThan(startDist - 4);

      // After pullTime: collapse nova detonates with lanceComboImplosion!
      r.run(1.1);
      expect(r.record.sounds).toContain('lance_implode_pop');
      expect(burstHits(distant).some(h => h.blastKind === 'lanceComboImplosion')).toBe(true);
      (r.ctx as unknown as { coop?: unknown }).coop = undefined;
    });

    it('Prism Splitter 3-beam fan detonates a 3-orb Prism Giant volley simultaneously', () => {
      fit('lancePrism');
      ballMode();
      hold(FULL_HOLD);
      expect(r.weapons.lance.giantCount).toBe(3);

      r.weapons.lance.switchMode();
      r.weapons.give('lance'); // top up cell for immediate beam
      r.run(0.15);
      hold(FULL_HOLD);
      expect(r.weapons.lance.fired.combos).toBe(3);
      expect(r.weapons.lance.giantCount).toBe(0);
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

    it('replays overgiant and Prism+Scope aimed shots for a teammate without hurting anyone', () => {
      const d = r.enemies.add(0, -10);
      const f = friend();
      const watcher = new Watcher(r.ctx, f);
      watcher.hold('lance', ['lanceOvercharge', 'lancePrism', 'lanceScope', 'lanceImplosion']);

      const beforeGiants = WATCHED.giants;
      const note: FireNote = {
        kind: 'overgiant', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: true, to: v(0, 0, 0),
      };
      watcher.fire('lance', f.eye, f.forward, note);
      expect(WATCHED.giants).toBe(beforeGiants + 1);
      watcher.update(0.2);
      watcher.loop('giant', v(0, 1.5, -10), v(0, 0, 1), false);
      watcher.update(1.4);
      expect(d.hits.length).toBe(0);
    });

    it('a teammate\'s Sticky Giant latches onto a body on this screen too, and waits for their game to say it went off', () => {
      const d = r.enemies.add(0, -10);
      const f = friend();
      const watcher = new Watcher(r.ctx, f);
      watcher.hold('lance', ['lanceSticky']);
      const note: FireNote = {
        kind: 'giant', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: v(0, 0, 0),
      };
      watcher.fire('lance', f.eye, f.forward, note);
      const lance = (watcher as unknown as { lance(): Lance }).lance();
      // The puppet Lance runs on the game's clock: step both a frame at a time.
      const step = (seconds: number) => {
        for (let t = 0; t < seconds - 1e-6; t += 1 / 60) {
          r.run(1 / 60);
          watcher.update(1 / 60);
        }
      };
      step(1.0);
      // Stuck on the trooper, where the host's beam can still find it, and not flown on past him.
      expect(lance.giantAt).not.toBeNull();
      expect(lance.giantAt!.distanceTo(d.center)).toBeLessThan(2);
      // Past its own fuse it still waits for the shooter's `land` ...
      step(LANCE_MODS.sticky.giantFuse);
      expect(lance.giantCount).toBe(1);
      // ... and goes off by itself only if that never comes. It hurt nobody here.
      step(1.0);
      expect(lance.giantCount).toBe(0);
      expect(d.hits.length).toBe(0);
    });

    it('a guest reads a giant ball\'s combo from the blast radius exactly as the host chose it, for every tier and variant', () => {
      const tiers = LANCE_MODS.combo.tiers;
      const variants = [
        ['plain', 1], ['sticky', LANCE_MODS.combo.sticky.radiusMult], ['arc', LANCE_MODS.combo.arc.radiusMult],
        ['implosion', LANCE_MODS.combo.implosion.popRadiusMult],
      ] as const;
      for (const [variant, mult] of variants) {
        for (const [name, tier] of Object.entries(tiers)) {
          if (tier.over) continue;
          const radius = T.combo.radius * tier.radius * mult;
          expect(comboFromGiant(variant, radius), `${variant} ${name}`).toBe(name.startsWith('giant'));
        }
      }
    });

    it('cosmetic ArcStormPool and Super-Singularity ImplosionPool on a co-op guest run visuals with zero damage', () => {
      const d = r.enemies.add(4, -14);
      r.combat.projectiles.arcStorms.spawn(v(0, 1.5, -14), 18, 0.5, 0, 6, true, true);
      r.combat.projectiles.implosions.spawnEx(v(0, 1.5, -14), null, {
        pullTime: 0.4, pullRadius: 18, enemySpeed: 21, bodyWake: -120, bodyPull: -58,
        popRadius: 18, popDamage: 0, popImpulse: 200, lift: 0, cosmetic: true, superCombo: true, overcharged: true,
      });
      r.run(0.7);
      expect(d.hits.length).toBe(0);
      expect(r.record.sounds).toContain('lance_implode_pop');
    });
  });
});
