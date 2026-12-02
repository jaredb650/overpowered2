import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { ModId } from '../../core/gameplay';
import { WEAPONS } from '../../weapons/data';
import { MODS, moddedDef } from '../../weapons/mods';
import { REMOTE_MODS } from '../../weapons/watch';
import { FxCore } from '../core';
import { SHIMMER_KIND, WAKE_CAP } from '../layers/shimmer';
import { HEAT_SLUG, SHOT_RECORDS, heatSlug, isHeatSlug, ringStations } from './heatSlug';

function makeCore(): { core: FxCore; setTime: (t: number) => void } {
  const time = { elapsed: 10, playerElapsed: 10, bloodElapsed: 10, paused: false, dt: 1 / 60 };
  const ctx = {
    time,
    render: {
      scene: new THREE.Scene(),
      viewScene: new THREE.Scene(),
      materials: { patch: () => {} },
    },
  } as unknown as Ctx;
  const core = new FxCore(ctx);
  return {
    core,
    setTime(t: number) {
      time.elapsed = t;
      time.playerElapsed = t;
      time.bloodElapsed = t;
    },
  };
}

/** Counts live wake records by SHIMMER_KIND integer part in `core.shimmer.wake`. */
function wakeKinds(core: FxCore): { tube: number; ring: number; pulse: number; total: number } {
  const wake = core.shimmer.wake;
  const now = core.now;
  const d = wake.data;
  const stride = wake.stride;
  let tube = 0, ring = 0, pulse = 0, total = 0;
  for (let i = 0; i < wake.cap; i++) {
    if (wake.deaths[i]! <= now) continue;
    total++;
    const k = Math.floor(d[i * stride + 7]!);
    if (k === SHIMMER_KIND.tube) tube++;
    else if (k === SHIMMER_KIND.ring) ring++;
    else if (k === SHIMMER_KIND.pulse) pulse++;
  }
  return { tube, ring, pulse, total };
}

function liveIn(ring: { cap: number; deaths: Float64Array }, now: number): number {
  let n = 0;
  for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++;
  return n;
}

describe('Heat Slug tracer choice per Ultramag mod set', () => {
  it('only changes the Hyper Mag; stock, Lightened Slide, Hair Trigger, Comp and Can alone keep their tracer', () => {
    expect(WEAPONS.ultramag.tracer).toBe('heavy');
    const keepHeavy: readonly ModId[][] = [
      [],
      ['ultramagSlide'],
      ['ultramagTrigger'],
      ['ultramagComp'],
      ['ultramagCan'],
      ['ultramagDot'],
      ['ultramagLam'],
      ['ultramagMag'],
      ['ultramagSlide', 'ultramagTrigger', 'ultramagComp', 'ultramagLam', 'ultramagMag'],
      ['ultramagSlide', 'ultramagTrigger', 'ultramagCan', 'ultramagDot'],
    ];
    for (const set of keepHeavy) {
      const def = moddedDef('ultramag', new Set(set));
      expect(def.tracer, set.join('+')).toBe('heavy');
      expect(isHeatSlug(def.tracer)).toBe(false);
    }
    // Ammo mods on the stock Ultramag keep their own tracers, never Heat Slug.
    expect(moddedDef('ultramag', new Set(['ultramagAp'])).tracer).toBe('ap');
    expect(moddedDef('ultramag', new Set(['ultramagHp'])).tracer).toBe('hp');
    expect(moddedDef('ultramag', new Set(['ultramagPlusP'])).tracer).toBe('plusP');
  });

  it('chooses heatSlug, heatSlugComp and heatGhost for bare, comp and suppressor Hyper Mag without touching spread', () => {
    const baseSpread = WEAPONS.ultramag.spread;

    const bare = moddedDef('ultramag', new Set(['ultramagHyper']));
    expect(bare.tracer).toBe('heatSlug');
    expect(bare.muzzle).toBe('hypermag');
    expect(bare.spread).toBe(baseSpread);

    const comp = moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagComp']));
    expect(comp.tracer).toBe('heatSlugComp');
    expect(comp.muzzle).toBe('hypercomp');
    expect(comp.spread).toBe(baseSpread);

    const can = moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagCan']));
    expect(can.tracer).toBe('heatGhost');
    expect(can.muzzle).toBe('suppressed');
    expect(can.spread).toBe(baseSpread);
  });

  it('holds across every valid Ultramag Hyper Mag mod combination (ammo, sights, akimbo/shield, mag, trigger)', () => {
    const muzzles: readonly (ModId | null)[] = [null, 'ultramagComp', 'ultramagCan'];
    const ammos: readonly (ModId | null)[] = [null, 'ultramagAp', 'ultramagHp', 'ultramagPlusP'];
    const hands: readonly (ModId | null)[] = [null, 'ultramagAkimbo', 'ultramagShield'];
    const extras: readonly ModId[] = ['ultramagTrigger', 'ultramagDot', 'ultramagLam', 'ultramagMag', 'ultramagMagwell'];
    const baseSpread = WEAPONS.ultramag.spread;
    for (const muzzle of muzzles) {
      for (const ammo of ammos) {
        for (const hand of hands) {
          const set = new Set<ModId>(['ultramagHyper', ...extras]);
          if (muzzle) set.add(muzzle);
          if (ammo) set.add(ammo);
          if (hand) set.add(hand);
          const def = moddedDef('ultramag', set);
          const want = muzzle === 'ultramagCan' ? 'heatGhost' : muzzle === 'ultramagComp' ? 'heatSlugComp' : 'heatSlug';
          expect(def.tracer, `${muzzle ?? 'bare'}+${ammo ?? 'ball'}+${hand ?? 'solo'}`).toBe(want);
          expect(def.spread).toBe(baseSpread);
        }
      }
    }
    expect(MODS.ultramagHyper.slot).toBe('barrel');
    expect(MODS.ultramagSlide.slot).toBe('barrel');
  });

  it('documents the co-op watcher variants for bare, comp and suppressor', () => {
    expect(REMOTE_MODS.ultramagHyper?.look).toBe('round');
    expect(REMOTE_MODS.ultramagHyper?.sees).toContain('Heat Slug');
    expect(REMOTE_MODS.ultramagComp?.sees).toContain('Heat Slug');
    expect(REMOTE_MODS.ultramagCan?.sees).toContain('Heat Slug');
  });
});

describe('Heat Slug proportions and ring spacing', () => {
  it('stays short, fast, lingering 0.3-0.4 s, with pressure rings every 2-3 m', () => {
    // heavy tracer is 18 m at 340 m/s; Heat Slug is about a third the length and faster.
    expect(HEAT_SLUG.slug.length).toBeLessThanOrEqual(7);
    expect(HEAT_SLUG.slug.length).toBeGreaterThanOrEqual(4);
    expect(HEAT_SLUG.slug.speed).toBeGreaterThan(340);
    expect(HEAT_SLUG.wake.linger).toBeGreaterThanOrEqual(0.3);
    expect(HEAT_SLUG.wake.linger).toBeLessThanOrEqual(0.4);
    expect(HEAT_SLUG.rings.every).toBeGreaterThanOrEqual(2);
    expect(HEAT_SLUG.rings.every).toBeLessThanOrEqual(3);
  });

  it('places pressure rings every 2.5 m, stops before the hit clearance, and caps at rings.max', () => {
    const out = new Float32Array(HEAT_SLUG.rings.max);

    const n12 = ringStations(12, out);
    expect(n12).toBe(4);
    expect(Array.from(out.subarray(0, n12))).toEqual([2.5, 5, 7.5, 10]);

    // Too short to clear the hit point: zero rings.
    expect(ringStations(2.8, out)).toBe(0);

    // Very long shot: never exceeds rings.max or room.
    const nLong = ringStations(120, out);
    expect(nLong).toBe(HEAT_SLUG.rings.max);
    expect(ringStations(120, out, HEAT_SLUG.rings.every, 3)).toBe(3);

    // Continuation after a wall keeps spacing via `first`.
    const nCont = ringStations(8, out, 1.0);
    expect(Array.from(out.subarray(0, nCont))).toEqual([1, 3.5, 6]);
  });
});

/** Live line records drawn with the streak's width: the slight tracer. */
function streaks(core: FxCore): { from: number[]; to: number[]; birth: number; life: number; rgb: number[]; speed: number; length: number; core: number; minPx: number }[] {
  const r = core.lines.ring;
  const d = r.data;
  const out = [];
  for (let i = 0; i < r.cap; i++) {
    if (r.deaths[i]! <= core.now) continue;
    const o = i * r.stride;
    if (Math.abs(d[o + 11]! - HEAT_SLUG.streak.width) > 1e-6) continue;
    out.push({
      from: [d[o]!, d[o + 1]!, d[o + 2]!], to: [d[o + 4]!, d[o + 5]!, d[o + 6]!], birth: d[o + 3]!, life: d[o + 7]!,
      rgb: [d[o + 8]!, d[o + 9]!, d[o + 10]!], speed: d[o + 12]!, length: d[o + 13]!, core: d[o + 14]!, minPx: d[o + 15]!,
    });
  }
  return out;
}

describe('Heat Slug slight tracer', () => {
  it('is thinner, shorter, dimmer and shorter-lived than heavy, warm, and rides with the slug', () => {
    const { streak, slug } = HEAT_SLUG;
    // heavy: 0.032 m wide, 18 m long, 340 m/s, rim gain 3, core 6, 1.5 px floor.
    expect(streak.width).toBeLessThan(0.032 / 2);
    expect(streak.length).toBeLessThan(18);
    expect(streak.length).toBeGreaterThan(slug.length);
    expect(streak.gain).toBeLessThan(3);
    expect(streak.core).toBeLessThan(6);
    expect(streak.minPx).toBeLessThan(1.5);
    // A 30 m shot: (30 + 12) / 700 = 0.06 s against heavy's (30 + 18) / 340 = 0.14 s.
    expect((30 + streak.length) / slug.speed).toBeLessThan((30 + 18) / 340 / 2);
  });

  it('draws one streak from the muzzle line for the bare and compensator rounds, none for the suppressor', () => {
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(0, 1.5, -30);
    for (const kind of ['heatSlug', 'heatSlugComp'] as const) {
      const { core } = makeCore();
      heatSlug(core, from, to, kind);
      const s = streaks(core);
      expect(s, kind).toHaveLength(1);
      expect(s[0]!.from).toEqual([0, 1.5, 0]);
      expect(s[0]!.to).toEqual([0, 1.5, -30]);
      expect(s[0]!.birth).toBeCloseTo(core.birth, 4);
      expect(s[0]!.speed).toBe(HEAT_SLUG.slug.speed);
      expect(s[0]!.length).toBe(HEAT_SLUG.streak.length);
      expect(s[0]!.life).toBeCloseTo((30 + HEAT_SLUG.streak.length) / HEAT_SLUG.slug.speed, 5);
      // Warm: red over green over blue.
      expect(s[0]!.rgb[0]!).toBeGreaterThan(s[0]!.rgb[1]!);
      expect(s[0]!.rgb[1]!).toBeGreaterThan(s[0]!.rgb[2]!);
    }
    const { core } = makeCore();
    heatSlug(core, from, to, 'heatGhost');
    expect(streaks(core)).toHaveLength(0);
  });

  it('carries on past a wall from when the slug gets there', () => {
    const { core } = makeCore();
    heatSlug(core, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 1.5, -14), 'heatSlug');
    heatSlug(core, new THREE.Vector3(0, 1.5, -14.2), new THREE.Vector3(0, 1.5, -28.2), 'heatSlug');
    const s = streaks(core).sort((a, b) => a.birth - b.birth);
    expect(s).toHaveLength(2);
    expect(s[1]!.birth - s[0]!.birth).toBeCloseTo(14 / HEAT_SLUG.slug.speed, 5);
  });

  it('stays inside the line pool cap under a long volley and drains on ctx.time', () => {
    const { core, setTime } = makeCore();
    const cap = core.lines.ring.cap;
    for (let i = 0; i < cap; i++) {
      setTime(10 + i * 0.0005);
      heatSlug(core, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 1.5, -50), i % 2 ? 'heatSlug' : 'heatSlugComp');
    }
    core.lines.ring.sync(core.now);
    expect(liveIn(core.lines.ring, core.now)).toBeLessThanOrEqual(cap);
    expect(core.lines.ring.geometry.instanceCount).toBeLessThanOrEqual(cap);
    setTime(11);
    core.lines.ring.sync(core.now);
    expect(core.lines.ring.geometry.instanceCount).toBe(0);
  });
});

describe('Heat Slug emission, variants and pool caps', () => {
  it('bare shot emits slug + ember lines, one wake tube, spaced hoops and impact thump without touching explosion shimmer', () => {
    const { core } = makeCore();
    heatSlug(core, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 1.5, -12), 'heatSlug');

    expect(liveIn(core.lines.ring, core.now)).toBe(3);
    expect(liveIn(core.shimmer.ring, core.now)).toBe(0);
    expect(wakeKinds(core)).toEqual({ tube: 1, ring: 4, pulse: 1, total: 6 });
  });

  it('compensator shot opens as a symmetric V from the comp vents and closes into one line at comp.join', () => {
    const { core } = makeCore();
    const from = new THREE.Vector3(0, 1.5, 0);
    const to = new THREE.Vector3(0, 1.5, -12);
    heatSlug(core, from, to, 'heatSlugComp');

    expect(liveIn(core.lines.ring, core.now)).toBe(3);
    expect(wakeKinds(core)).toEqual({ tube: 3, ring: 4, pulse: 1, total: 8 });

    // Inspect the three tube records in shimmer.wake: two V-arms ending at join, then one main tube starting at join.
    const wake = core.shimmer.wake;
    const d = wake.data;
    const s = wake.stride;
    const tubes: { fx: number; fy: number; fz: number; tx: number; ty: number; tz: number }[] = [];
    for (let i = 0; i < wake.cap; i++) {
      if (wake.deaths[i]! <= core.now) continue;
      const o = i * s;
      if (Math.floor(d[o + 7]!) === SHIMMER_KIND.tube) {
        tubes.push({ fx: d[o]!, fy: d[o + 1]!, fz: d[o + 2]!, tx: d[o + 8]!, ty: d[o + 9]!, tz: d[o + 10]! });
      }
    }
    expect(tubes).toHaveLength(3);
    const [armL, armR, main] = tubes;
    // Left and right arms start symmetrically across X, above bore Y, and converge to (0, 1.5, -comp.join).
    expect(armL!.fx).toBeCloseTo(-armR!.fx, 5);
    expect(Math.abs(armL!.fx)).toBeGreaterThan(0.05);
    expect(armL!.fy).toBeGreaterThan(from.y);
    expect(armR!.fy).toBeCloseTo(armL!.fy, 5);
    expect(armL!.tx).toBeCloseTo(0, 5);
    expect(armL!.tz).toBeCloseTo(-HEAT_SLUG.comp.join, 5);
    expect(armR!.tz).toBeCloseTo(-HEAT_SLUG.comp.join, 5);
    expect(main!.fz).toBeCloseTo(-HEAT_SLUG.comp.join, 5);
    expect(main!.tz).toBeCloseTo(-12, 5);
  });

  it('suppressor ghost round draws zero tracer lines and keeps the full air wake, rings and thump', () => {
    const { core } = makeCore();
    heatSlug(core, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 1.5, -12), 'heatGhost');

    expect(liveIn(core.lines.ring, core.now)).toBe(0);
    expect(wakeKinds(core)).toEqual({ tube: 1, ring: 4, pulse: 1, total: 6 });
  });

  it('caps a penetrating multi-segment shot at SHOT_RECORDS and does not redraw comp V-arms after a wall', () => {
    const { core } = makeCore();
    // Three 20 m segments chained in one frame (simulating wall penetration).
    heatSlug(core, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 1.5, -20), 'heatSlugComp');
    heatSlug(core, new THREE.Vector3(0, 1.5, -20.2), new THREE.Vector3(0, 1.5, -40.2), 'heatSlugComp');
    heatSlug(core, new THREE.Vector3(0, 1.5, -40.4), new THREE.Vector3(0, 1.5, -60.4), 'heatSlugComp');

    const counts = wakeKinds(core);
    expect(counts.total).toBeLessThanOrEqual(SHOT_RECORDS);
    // Comp V only at the muzzle (2 arms + 1 main = 3) + at most 1 tube per chained piece <= 5 tubes.
    expect(counts.tube).toBeLessThanOrEqual(5);
    expect(counts.ring).toBeLessThanOrEqual(HEAT_SLUG.rings.max);
  });

  it('holds hard pool caps under heavy akimbo + co-op volleys and drains cleanly on ctx.time', () => {
    const { core, setTime } = makeCore();
    const kinds = ['heatSlug', 'heatSlugComp', 'heatGhost'] as const;
    for (let i = 0; i < 60; i++) {
      setTime(10 + i * 0.004);
      const from = new THREE.Vector3((i % 4) * 0.5, 1.5, 0);
      const to = new THREE.Vector3((i % 4) * 0.5, 1.5, -50);
      heatSlug(core, from, to, kinds[i % 3]!);
    }

    core.shimmer.wake.sync(core.now);
    core.lines.ring.sync(core.now);
    expect(core.shimmer.wake.geometry.instanceCount).toBeLessThanOrEqual(WAKE_CAP);
    expect(liveIn(core.shimmer.wake, core.now)).toBeLessThanOrEqual(WAKE_CAP);
    expect(liveIn(core.shimmer.ring, core.now)).toBe(0);

    // Advance ctx.time past flight (50 / 700 = 0.072 s) + wake linger (0.36 s): every record expires cleanly.
    setTime(11.0);
    core.shimmer.wake.sync(core.now);
    core.lines.ring.sync(core.now);
    expect(core.shimmer.wake.geometry.instanceCount).toBe(0);
    expect(core.shimmer.wake.object.visible).toBe(false);
    expect(core.lines.ring.geometry.instanceCount).toBe(0);
    expect(core.lines.ring.object.visible).toBe(false);
  });
});
