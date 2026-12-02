/**
 * Headgear in the fire (headgearMelt.ts, burnBody.ts `BurnAwayField`): it melts as the fire opens the skin at his brow,
 * thermite runs it as fast as it runs the rest of his fire, and by the time his face has burnt through it has sloughed off
 * (alive or dead) and lies in a heap. A real helmet-shaped mesh on a head bone, a stand-in for the skin.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { BurnAway, BurnAwayField } from './burnBody';
import { advanceMelt, deformHeadgear, dripsFor, HeadgearTuning, meltBoxOf, meltTarget } from './headgearMelt';

describe('how far it melts', () => {
  it('starts as the fire reaches his brow and is all the way by the time his face has burnt through', () => {
    expect(meltTarget(0)).toBe(0);
    expect(meltTarget(HeadgearTuning.from)).toBe(0);
    expect(meltTarget(HeadgearTuning.through)).toBe(1);
    let last = 0;
    for (let h = 0; h <= 0.6; h += 0.01) {
      expect(meltTarget(h)).toBeGreaterThanOrEqual(last);
      last = meltTarget(h);
    }
  });

  it('never goes back, never jumps, and runs six times as fast under thermite', () => {
    expect(advanceMelt(0.6, 0.2, 1)).toBe(0.6);
    expect(advanceMelt(0, 1, 1 / 60)).toBeCloseTo(HeadgearTuning.speed / 60, 6);
    const until = (rate: number) => {
      let m = 0, t = 0;
      while (m < 1 && t < 30) { m = advanceMelt(m, 1, 1 / 60, rate); t += 1 / 60; }
      return t;
    };
    expect(until(6)).toBeCloseTo(until(1) / 6, 1);
  });
});

/** A helmet-ish dome: a hemisphere 30 cm across, open at the bottom, sitting on a head bone. */
function helmet(): THREE.Mesh {
  const g = new THREE.SphereGeometry(0.15, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial());
}

describe('its shape', () => {
  it('sags at the crown, runs in drips below the rim, and is the same for the same man on every screen', () => {
    const g = helmet().geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const n = pos.length / 3;
    const box = meltBoxOf(pos, n, { y0: 0, h: 1, cx: 0, cz: 0, size: 1 });
    const angles = new Float32Array(HeadgearTuning.drips), lengths = new Float32Array(HeadgearTuning.drips);
    dripsFor(77, angles, lengths);
    const a = new Float32Array(n * 3), b = new Float32Array(n * 3);
    deformHeadgear(pos, n, box, 1, 77, angles, lengths, a);
    deformHeadgear(pos, n, box, 1, 77, angles, lengths, b);
    expect(Array.from(a)).toEqual(Array.from(b));
    const top = (arr: ArrayLike<number>) => { let y = -Infinity; for (let i = 0; i < n; i++) y = Math.max(y, arr[i * 3 + 1]!); return y; };
    const bottom = (arr: ArrayLike<number>) => { let y = Infinity; for (let i = 0; i < n; i++) y = Math.min(y, arr[i * 3 + 1]!); return y; };
    expect(top(a)).toBeLessThan(top(pos) - 0.25 * box.h);
    expect(bottom(a)).toBeLessThan(bottom(pos) - 0.2 * box.h);
    const none = new Float32Array(n * 3);
    deformHeadgear(pos, n, box, 0, 77, angles, lengths, none);
    for (let i = 0; i < n * 3; i++) expect(none[i]).toBeCloseTo(pos[i]!, 6);
  });
});

/** A body as far as the burn reads and moves it: a head bone in a scene with a helmet on it. */
function body(head: () => number) {
  const scene = new THREE.Scene();
  const bone = new THREE.Bone();
  bone.position.set(0, 1.7, 0);
  scene.add(bone);
  const prop = helmet();
  bone.add(prop);
  const base = prop.geometry;
  let melted = 0;
  const skin = {
    burnOpen: 0,
    setBurnOpen(v: number) { skin.burnOpen = v; },
    fireOpenOver: () => head(),
    meltHeadgear(k: number) { melted = k; },
    headgearOn(out: THREE.Object3D[]) { out.length = 0; if (prop.parent === bone && prop.visible) out.push(prop); return out.length; },
    shedHeadgear(out: THREE.Object3D[]) { skin.headgearOn(out); for (const o of out) o.visible = false; return out.length; },
  };
  return { scene, bone, prop, base, skin, melted: () => melted };
}

function field() {
  const ctx = makeCtx({ physics: { raycastInto: () => false } as unknown as Ctx['physics'] });
  return { ctx, field: new BurnAwayField(ctx) };
}

/** Seconds of a living man burning, his brow opening `perSecond` a second, until his helmet is off (or `limit`). */
function burn(rate: number, perSecond: number, limit = 20) {
  const { ctx, field: f } = field();
  let t = 0;
  const b = body(() => Math.min(1, t * perSecond));
  const a = new BurnAway();
  a.reset(0, 0);
  const steps: { t: number; geometry: boolean; visible: boolean; melt: number }[] = [];
  let off = -1;
  for (; t < limit; t += 1 / 60) {
    ctx.time.tick(1 / 60);
    f.step(a, b.skin, true, 0, 0, 0, false, 1 / 60, rate, 4242);
    f.update(1 / 60);
    steps.push({ t, geometry: b.prop.geometry !== b.base, visible: b.prop.visible, melt: a.melt });
    if (!b.prop.visible && off < 0) off = t;
    if (off >= 0 && t > off + 3) break;
  }
  return { b, a, f, off, steps, scene: b.scene };
}

describe('a helmet in the fire', () => {
  it('melts on a copy of its own shape, then sloughs off a living man as his face burns through and lies in a heap', () => {
    const { b, a, f, off, steps, scene } = burn(1, 0.15);
    const through = HeadgearTuning.through / 0.15;
    // Melting before it came off: its shape swapped for a melting copy while still on his head.
    expect(steps.some(s => s.geometry && s.visible)).toBe(true);
    // Gone: off at about the time his face burnt through (a little after: it never melts faster than `speed`).
    expect(a.shed).toBe(true);
    expect(off).toBeGreaterThan(through * 0.6);
    expect(off).toBeLessThan(through + 1.5);
    // The prop on his head is hidden and wears its own shape again; a charred heap lies in the world instead.
    expect(b.prop.visible).toBe(false);
    expect(b.prop.geometry).toBe(b.base);
    expect(f.stats().lying + f.stats().falling).toBe(1);
    expect(scene.getObjectByName('melted-headgear')).toBeDefined();
    expect(b.melted()).toBe(1);
  });

  it('goes sooner under thermite', () => {
    // The same brow; thermite's rate runs his whole fire six times as fast, his brow included.
    const plain = burn(1, 0.12);
    const thermite = burn(6, 0.12 * 6);
    expect(thermite.off).toBeGreaterThan(0);
    expect(thermite.off).toBeLessThan(plain.off / 3);
  });

  it('stays on a man the fire never gets to the head of', () => {
    const { a, b } = burn(1, 0, 6);
    expect(a.melt).toBe(0);
    expect(b.prop.visible).toBe(true);
    expect(b.prop.geometry).toBe(b.base);
  });

  it('comes off a burnt-out corpse once it has gone soft, whatever is left at the brow', () => {
    const { ctx, field: f } = field();
    const b = body(() => 0.3);
    const a = new BurnAway();
    a.reset(0, 0.3);
    a.toCorpse(0.5);
    for (let i = 0; i < 600 && !a.shed; i++) {
      ctx.time.tick(1 / 60);
      f.step(a, b.skin, false, 1, 0, i / 600, true, 1 / 60, 1, 9);
      f.update(1 / 60);
    }
    expect(a.shed).toBe(true);
    expect(b.prop.visible).toBe(false);
  });

  it('hands its shape back when the body is given back mid-melt, and its piece goes back to the pool', () => {
    const { ctx, field: f } = field();
    const b = body(() => 0.25);
    const a = new BurnAway();
    a.reset(0, 0);
    for (let i = 0; i < 30; i++) { ctx.time.tick(1 / 60); f.step(a, b.skin, true, 0, 0, 0, false, 1 / 60, 1, 3); f.update(1 / 60); }
    expect(b.prop.geometry).not.toBe(b.base);
    expect(f.stats().head).toBe(1);
    // Character.reset puts its own shape back (restoreHeadgear).
    b.prop.geometry = b.base;
    f.update(1 / 60);
    expect(f.stats().head).toBe(0);
  });

  it('keeps a hard cap on pieces: past it the oldest heap is taken', () => {
    const { ctx, field: f } = field();
    for (let n = 0; n < HeadgearTuning.pieces + 4; n++) {
      const b = body(() => 1);
      const a = new BurnAway();
      a.reset(0, 0);
      for (let i = 0; i < 240 && !a.shed; i++) { ctx.time.tick(1 / 60); f.step(a, b.skin, true, 0, 0, 0, false, 1 / 60, 1, n); f.update(1 / 60); }
      for (let i = 0; i < 120; i++) { ctx.time.tick(1 / 60); f.update(1 / 60); }
      expect(a.shed).toBe(true);
    }
    const s = f.stats();
    expect(s.head + s.falling + s.lying).toBeLessThanOrEqual(HeadgearTuning.pieces);
  });
});
