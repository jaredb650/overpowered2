/**
 * The SPRIG and its Auto Sear (docs/proposals/sprig.md, sections 2 and 7): the row, the cone's maths, semi dead on the
 * crosshair, full auto at 1,200 a minute inside a cone that opens as it fires, the selector on hold R, and the guard that
 * nothing else ever gets a cone.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId, WeaponId } from '../core/gameplay';
import { TUNING, WEAPONS, WEAPON_ORDER } from './data';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { SPRIG, bloomDecay, bloomShot, searConeOf, searLevelOf } from './sprig';
import { SeededRandom, randomInConeExact } from '../core/math';
import { makeRange, type Range } from './testkit';

const G = WEAPONS.sprig;
const S = SPRIG.sear;
const C = S.cone;

let r: Range;
let callouts: string[];
let flashes: string[];
let rays: { dir: THREE.Vector3; at: number; cone: number }[];
let notes: { cone: number; seed: number }[];

async function setup(mods: ModId[] = []): Promise<void> {
  r = await makeRange();
  r.reset();
  callouts = [];
  flashes = [];
  rays = [];
  notes = [];
  (r.ctx.hud as { callout?: (t: string) => void }).callout = t => callouts.push(t);
  // The kit's fx is a proxy that drops what is set on it: wrap it in one that hands out the spy.
  const fx = r.ctx.fx;
  const spy = (_p: unknown, _d: unknown, kind: string) => { flashes.push(kind); };
  r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'muzzleFlash' ? spy : Reflect.get(t, k)) });
  const fire = r.combat.fireRay.bind(r.combat);
  r.combat.fireRay = (o, d, spec) => {
    rays.push({ dir: d.clone(), at: r.ctx.time.elapsed, cone: r.weapons.searCone });
    return fire(o, d, spec);
  };
  r.ctx.events.on('weapon:fired', e => notes.push({ cone: e.note!.cone, seed: e.note!.seed }));
  r.weapons.give('sprig');
  for (const id of mods) {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, true);
  }
  r.weapons.switchTo('sprig');
  r.run(0.5);
  expect(r.weapons.current).toBe('sprig');
  rays.length = notes.length = flashes.length = callouts.length = 0;
}

/** R held for `seconds`, then let go. */
function holdR(seconds: number): void {
  r.input.simulate('reload', true);
  r.run(seconds);
  r.input.simulate('reload', false);
  r.run(1 / 60);
}

/** The trigger held for `seconds` at `fps`, then let go. */
function hold(seconds: number, fps = 240): void {
  r.input.simulate('fire', true);
  r.run(seconds, fps);
  r.input.simulate('fire', false);
  r.run(1 / fps, fps);
}

const angle = (d: THREE.Vector3) => d.angleTo(r.player.forward);

describe('the SPRIG row', () => {
  it('is the semi gun on key 6 after the Tacker: 17 rounds, a pull each, no spread, no sear', () => {
    expect(G).toMatchObject({ id: 'sprig', name: 'SPRIG', slot: 6, base: 'judge', mode: 'semi', magSize: 17, damage: 34, interval: 0.1 });
    expect(G.spread).toBe(0);
    expect(G.sear).toBeUndefined();
    expect(G.climb).toBeUndefined();
    expect(G.rumble).toBeUndefined();
    expect(WEAPON_ORDER.indexOf('sprig')).toBe(WEAPON_ORDER.indexOf('tacker') + 1);
  });
});

describe('the cone, on paper', () => {
  it('fires its first round at rest, its 13th at the cap, and never opens past it', () => {
    let b: number = C.start;
    const cones: number[] = [];
    for (let i = 0; i < 40; i++) {
      cones.push(b);
      b = bloomShot(b, C);
    }
    expect(cones[0]).toBe(C.start);
    expect(cones[11]!).toBeLessThan(C.max);
    expect(cones[12]!).toBeCloseTo(C.max, 9);
    expect(Math.max(...cones)).toBeLessThanOrEqual(C.max + 1e-12);
  });

  it('holds for `delay` after the last round, then closes to rest within 0.36 s of it', () => {
    let b: number = C.max;
    let since = 0;
    const dt = 1 / 240;
    let restAt = -1;
    for (let i = 0; i < 240; i++) {
      b = bloomDecay(b, C, since, dt);
      since += dt;
      if (since <= C.delay - 1e-9) expect(b).toBe(C.max);
      if (restAt < 0 && b <= C.start) restAt = since;
    }
    expect(restAt).toBeGreaterThan(0);
    expect(restAt).toBeLessThanOrEqual(0.36);
  });

  it('is 0.75 of itself aimed, 1.25 in the air, and akimbo\'s zoom does not tighten it', () => {
    expect(searConeOf(0.04, C, 1, false, false)).toBeCloseTo(0.03, 9);
    expect(searConeOf(0.04, C, 0, true, false)).toBeCloseTo(0.05, 9);
    expect(searConeOf(0.04, C, 1, false, true)).toBeCloseTo(0.04, 9);
    expect(searLevelOf(C.start, C)).toBe(0);
    expect(searLevelOf(C.max, C)).toBe(1);
  });
});

describe('the SPRIG without the sear', () => {
  beforeEach(() => setup());

  it('puts 200 pulled rounds exactly down the aim, 0.1 s apart at the closest, and sends a cone of 0', () => {
    r.weapons.modifiers.bottomlessMag = true;
    for (let i = 0; i < 200; i++) {
      r.tap('fire');
      r.run(0.11 - 2 / 60, 240);
    }
    expect(rays.length).toBe(200);
    for (const ray of rays) expect(angle(ray.dir)).toBeLessThan(1e-6);
    for (let i = 1; i < rays.length; i++) expect(rays[i]!.at - rays[i - 1]!.at).toBeGreaterThan(0.1 - 1e-6);
    expect(notes.every(n => n.cone === 0)).toBe(true);
    expect(flashes.length).toBe(200);
    expect(flashes.every(f => f === 'pistol')).toBe(true);
    expect(r.weapons.searCone).toBe(0);
    expect(r.weapons.searLevel).toBe(0);
  });

  it('reloads on the press of R: no selector, no notice, held or not', () => {
    r.weapons.ammo('sprig').mag = 5;
    r.input.simulate('reload', true);
    r.run(0.05);
    expect(r.weapons.reloading).toBe(true);
    r.run(1);
    r.input.simulate('reload', false);
    r.run(0.5);
    expect(callouts).toEqual([]);
    expect(r.weapons.ammo('sprig').mag).toBe(17);
  });
});

describe('the Auto Sear', () => {
  beforeEach(() => setup(['sprigSear']));

  it('fires 0.05 s apart held, the first round at rest and the cone growing after each, every round inside its cone', () => {
    r.weapons.modifiers.bottomlessMag = true;
    hold(25);
    expect(rays.length).toBeGreaterThanOrEqual(499);
    // A frame at 240 fps is 4 ms: each gap within one, and the average exactly 0.05 s.
    for (let i = 1; i < rays.length; i++) expect(Math.abs(rays[i]!.at - rays[i - 1]!.at - 0.05)).toBeLessThan(1 / 240 + 1e-6);
    expect((rays.at(-1)!.at - rays[0]!.at) / (rays.length - 1)).toBeCloseTo(0.05, 4);
    expect(notes[0]!.cone).toBeCloseTo(C.start, 9);
    expect(notes[12]!.cone).toBeCloseTo(C.max, 9);
    for (let i = 0; i < rays.length; i++) expect(angle(rays[i]!.dir), `round ${i}`).toBeLessThanOrEqual(notes[i]!.cone + 1e-9);
    // They do scatter: past the 13th round, most land well off the centre.
    const wide = rays.slice(13).filter(ray => angle(ray.dir) > C.max * 0.3).length;
    expect(wide / (rays.length - 13)).toBeGreaterThan(0.7);
    expect(flashes.length).toBe(rays.length);
    expect(flashes.every(f => f === 'sprigAuto')).toBe(true);
    expect(r.record.sounds.filter(s => s === 'sprig_shot_auto').length).toBe(rays.length);
    expect(r.record.sounds).not.toContain('sprig_shot');
  });

  it('climbs: the aim itself walks up a round at a time', () => {
    const p0 = r.player.pitch;
    r.weapons.ammo('sprig').mag = 17;
    hold(1);
    expect(rays.length).toBe(17);
    expect(r.player.pitch - p0).toBeGreaterThan(17 * S.climb.pitch * 0.8);
    expect(r.player.pitch - p0).toBeLessThan(17 * S.climb.pitch * 1.2);
  });

  it('shows its cone to the HUD while open and lets it close after the last round', () => {
    r.weapons.modifiers.bottomlessMag = true;
    expect(r.weapons.searCone).toBeCloseTo(C.start, 9);
    hold(0.7);
    expect(r.weapons.searCone).toBeCloseTo(C.max, 6);
    expect(r.weapons.searLevel).toBeCloseTo(1, 6);
    r.run(0.36, 240);
    expect(r.weapons.searCone).toBeCloseTo(C.start, 9);
    expect(r.weapons.searLevel).toBe(0);
  });

  it('three rounds, a pause of 0.2 s, three more never opens past 0.02 rad', () => {
    r.weapons.modifiers.bottomlessMag = true;
    hold(0.13);
    r.run(0.2, 240);
    hold(0.13);
    expect(rays.length).toBe(6);
    expect(Math.max(...notes.map(n => n.cone))).toBeLessThan(0.02);
  });

  it('switches to semi on hold R with its notice: the gun as issued, 0.1 s apart, dead on the aim', () => {
    holdR(S.hold + 0.05);
    expect(callouts).toEqual([S.labels.semi]);
    expect(r.weapons.searCone).toBe(0);
    r.weapons.modifiers.bottomlessMag = true;
    hold(1);
    expect(rays.length).toBe(1);
    for (let i = 0; i < 20; i++) {
      r.tap('fire');
      r.run(0.11 - 2 / 60, 240);
    }
    expect(rays.length).toBe(21);
    for (const ray of rays) expect(angle(ray.dir)).toBeLessThan(1e-6);
    for (let i = 2; i < rays.length; i++) expect(rays[i]!.at - rays[i - 1]!.at).toBeGreaterThan(0.1 - 1e-6);
    expect(flashes.length).toBe(21);
    expect(flashes.every(f => f === 'pistol')).toBe(true);
    expect(r.record.sounds).toContain('sprig_shot');
    expect(r.record.sounds).not.toContain('sprig_shot_auto');
    holdR(S.hold + 0.05);
    expect(callouts).toEqual([S.labels.semi, S.labels.auto]);
  });

  it('a tap of R reloads; a hold during the reload does nothing', () => {
    r.weapons.ammo('sprig').mag = 3;
    r.tap('reload');
    r.run(0.05);
    expect(r.weapons.reloading).toBe(true);
    holdR(S.hold + 0.1);
    expect(callouts).toEqual([]);
    r.run(1.2);
    expect(r.weapons.ammo('sprig').mag).toBe(17);
    expect(r.weapons.searCone).toBeGreaterThan(0);
  });

  it('every draw starts in full auto, with the notice if it was on semi; the Harrow keeps its own selector', async () => {
    r.weapons.give('harrow');
    r.weapons.switchTo('harrow');
    r.run(0.6);
    holdR(WEAPONS.harrow.select!.hold + 0.05);
    const harrowMode = callouts.at(-1);
    r.weapons.switchTo('sprig');
    r.run(0.5);
    holdR(S.hold + 0.05);
    expect(callouts.at(-1)).toBe(S.labels.semi);
    r.weapons.switchTo('harrow');
    r.run(0.6);
    callouts.length = 0;
    r.weapons.switchTo('sprig');
    r.run(0.5);
    expect(callouts).toEqual([S.labels.auto]);
    expect(r.weapons.searCone).toBeGreaterThan(0);
    // The Harrow was left on its second mode: still there.
    r.weapons.switchTo('harrow');
    r.run(0.6);
    callouts.length = 0;
    holdR(WEAPONS.harrow.select!.hold + 0.05);
    expect(callouts.at(-1)).not.toBe(harrowMode);
  });

  it('aimed, the cone is 0.75 of the hip\'s; in the air, 1.25', () => {
    r.weapons.modifiers.bottomlessMag = true;
    hold(0.7);
    const hip = r.weapons.searCone;
    r.player.grounded = false;
    expect(r.weapons.searCone / hip).toBeCloseTo(1.25, 6);
    r.player.grounded = true;
    r.input.simulate('aim', true);
    r.run(0.05, 240);
    r.input.simulate('fire', true);
    r.run(0.6, 240);
    expect(r.weapons.aim).toBeCloseTo(1, 3);
    expect(r.weapons.searCone / C.max).toBeCloseTo(1 + (C.ads - 1) * r.weapons.aim, 6);
    // Aimed, the muzzle is a hand from the eye: full auto flashes the Rivet's small pop there, not its big star.
    flashes.length = 0;
    const before = rays.length;
    r.run(0.2, 240);
    expect(rays.length - before, `mag ${r.weapons.ammo('sprig').mag} reloading ${r.weapons.reloading}`).toBeGreaterThan(2);
    expect(flashes.length).toBeGreaterThan(2);
    expect(flashes.every(f => f === 'pistol')).toBe(true);
    r.input.simulate('fire', false);
    r.input.simulate('aim', false);
  });

  it('the same seed gives the same directions (co-op draws from it)', async () => {
    r.ctx.coop = { host: true } as never;
    r.weapons.modifiers.bottomlessMag = true;
    hold(0.5);
    expect(notes.every(n => n.seed > 0)).toBe(true);
    const fwd = r.player.forward;
    for (let i = 0; i < rays.length; i++) {
      // Re-drawn the way the co-op sender does (remoteFire.ts): the same call, the same seed, the same cone.
      const rng = new SeededRandom().seed(notes[i]!.seed);
      const again = randomInConeExact(fwd, notes[i]!.cone, new THREE.Vector3(), rng);
      expect(again.angleTo(rays[i]!.dir), `round ${i}`).toBeLessThan(1e-9);
    }
  });
});

describe('the Auto Sear: review fixes', () => {
  beforeEach(() => setup(['sprigSear']));

  it('draws every round from its seed in solo too, inside its cone exactly', () => {
    r.weapons.modifiers.bottomlessMag = true;
    hold(2);
    expect(rays.length).toBeGreaterThan(30);
    expect(notes.every(n => n.seed > 0)).toBe(true);
    const fwd = r.player.forward;
    for (let i = 0; i < rays.length; i++) {
      const again = randomInConeExact(fwd, notes[i]!.cone, new THREE.Vector3(), new SeededRandom().seed(notes[i]!.seed));
      expect(again.angleTo(rays[i]!.dir), `round ${i}`).toBeLessThan(1e-9);
      expect(angle(rays[i]!.dir), `round ${i}`).toBeLessThanOrEqual(notes[i]!.cone);
    }
  });

  it('a held R that the auto reload catches does nothing: no switch mid-reload, and none after', () => {
    r.weapons.ammo('sprig').mag = 1;
    r.input.simulate('fire', true);
    r.input.simulate('reload', true);
    r.run(1 / 240, 240);
    r.input.simulate('fire', false);
    expect(rays.length).toBe(1);
    r.run(S.hold + 0.2, 240);
    expect(r.weapons.reloading).toBe(true);
    r.input.simulate('reload', false);
    r.run(1.5, 240);
    expect(r.weapons.reloading).toBe(false);
    expect(callouts).toEqual([]);
    expect(r.weapons.ammo('sprig').mag).toBe(17);
    expect(r.weapons.searCone).toBeGreaterThan(0);
  });

  it('the unholster after a call-in draws it in full auto, with its notice; the Harrow keeps its own', () => {
    r.weapons.give('harrow');
    r.weapons.switchTo('harrow');
    r.run(0.6);
    holdR(WEAPONS.harrow.select!.hold + 0.05);
    const harrowMode = callouts.at(-1);
    r.weapons.switchTo('sprig');
    r.run(0.5);
    holdR(S.hold + 0.05);
    expect(r.weapons.searCone).toBe(0);
    callouts.length = 0;
    r.weapons.setHolstered(true);
    r.run(0.5);
    r.weapons.setHolstered(false);
    r.run(0.5);
    expect(callouts).toEqual([S.labels.auto]);
    expect(r.weapons.searCone).toBeCloseTo(C.start, 9);
    // The Harrow, holstered and drawn the same way, keeps the mode it was left on.
    r.weapons.switchTo('harrow');
    r.run(0.6);
    r.weapons.setHolstered(true);
    r.run(0.5);
    r.weapons.setHolstered(false);
    r.run(0.6);
    callouts.length = 0;
    holdR(WEAPONS.harrow.select!.hold + 0.05);
    expect(callouts.at(-1)).not.toBe(harrowMode);
  });

  it('a respawn brings it back in full auto with its cone at rest', () => {
    r.weapons.modifiers.bottomlessMag = true;
    hold(0.7);
    expect(r.weapons.searCone).toBeCloseTo(C.max, 6);
    // Dead on full bloom (no death event: a co-op respawn only brings the body back), then up again.
    r.player.alive = false;
    r.run(1 / 240, 240);
    r.player.alive = true;
    r.run(1 / 240, 240);
    expect(r.weapons.searCone).toBeCloseTo(C.start, 9);
    holdR(S.hold + 0.05);
    expect(r.weapons.searCone).toBe(0);
    callouts.length = 0;
    r.player.alive = false;
    r.run(2, 240);
    r.player.alive = true;
    r.run(1 / 240, 240);
    expect(callouts).toEqual([S.labels.auto]);
    expect(r.weapons.searCone).toBeCloseTo(C.start, 9);
  });
});

describe('the exact cone draw', () => {
  it('never leaves its cone, lands evenly over it, and works straight up and down', () => {
    const rng = new SeededRandom().seed(12345);
    const out = new THREE.Vector3();
    const dirs = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0.3, 0.8, -0.5).normalize()];
    for (const d of dirs) {
      let inner = 0;
      const n = 20000;
      for (let i = 0; i < n; i++) {
        randomInConeExact(d, C.max, out, () => rng());
        expect(Math.abs(out.length() - 1)).toBeLessThan(1e-12);
        const a = out.angleTo(d);
        if (a > C.max) throw new Error(`left the cone: ${a} > ${C.max}`);
        if (a < C.max / Math.SQRT2) inner++;
      }
      // Even over the disc: half the area lies inside 1/sqrt(2) of the radius.
      expect(inner / n).toBeGreaterThan(0.48);
      expect(inner / n).toBeLessThan(0.52);
    }
    // At the very edge of the random draw it is still inside.
    randomInConeExact(dirs[0]!, C.max, out, () => 1 - 2 ** -53);
    expect(out.angleTo(dirs[0]!)).toBeLessThanOrEqual(C.max);
  });
});

describe('the Auto Sear, akimbo', () => {
  beforeEach(() => setup(['sprigSear', 'sprigAkimbo']));

  it('fires 66 rounds in 1.65 s, both guns growing one bloom: full in about 0.3 s', () => {
    r.weapons.ammo('sprig').mag = 66;
    expect(r.weapons.ammo('sprig').magSize).toBe(34);
    r.weapons.modifiers.bottomlessMag = true;
    hold(1.65 - 1 / 240);
    expect(rays.length).toBe(66);
    expect(notes[12]!.cone).toBeCloseTo(C.max, 9);
    expect(Math.abs(rays[12]!.at - rays[0]!.at - 0.3)).toBeLessThan(1 / 240 + 1e-6);
  });
});

describe('the compensator with the sear', () => {
  it('takes the kick down, and full auto\'s climb and the cone\'s growth; the cap stays', () => {
    const d = moddedDef('sprig', new Set<ModId>(['sprigSear', 'sprigComp']));
    expect(d.kick).toBeCloseTo(G.kick * 0.65, 9);
    expect(d.sear!.climb.pitch).toBeCloseTo(S.climb.pitch * 0.65, 9);
    expect(d.sear!.cone.perShot).toBeCloseTo(C.perShot * 0.8, 9);
    expect(d.sear!.cone.max).toBe(C.max);
    expect(d.sear!.interval).toBe(S.interval);
  });
});

describe('the guard: the cone is the SPRIG\'s with its sear, and nothing else\'s', () => {
  it('sets `sear` on no weapon row, and on no single-mod def but the SPRIG with the sear', () => {
    for (const id of WEAPON_ORDER) expect(WEAPONS[id].sear, id).toBeUndefined();
    for (const m of MOD_ORDER) {
      const def = moddedDef(MODS[m].weapon, new Set<ModId>([m]));
      if (m === 'sprigSear') expect(def.sear).toBe(S);
      else expect(def.sear, m).toBeUndefined();
    }
    // Every mod id, the shared lists' too (light, akimbo, shield, magwell).
    for (const m of Object.keys(MODS) as ModId[]) {
      if (m === 'sprigSear') continue;
      expect(MODS[m].patch.sear, m).toBeUndefined();
    }
  });

  it('reads 0 for the cone with every other gun in hand, even after a sear dump', async () => {
    await setup(['sprigSear']);
    r.weapons.modifiers.bottomlessMag = true;
    hold(0.7);
    for (const id of WEAPON_ORDER as WeaponId[]) {
      if (id === 'sprig') continue;
      r.weapons.give(id);
      r.weapons.switchTo(id);
      r.run(1 / 60);
      expect(r.weapons.current, id).toBe(id);
      expect(r.weapons.searCone, id).toBe(0);
      expect(r.weapons.searLevel, id).toBe(0);
    }
    expect(TUNING).toBeDefined();
  });
});
