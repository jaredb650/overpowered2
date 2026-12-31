/** The Autoraffica's model and clip: what each mod shows, the sight line, the slide opening off the housing, and the twirl. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { WEAPONS } from '../../data';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { TWIRL, autorafficaDef } from './autoraffica';

let kit: Kit;
let def: ViewDef;

beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  kit = new Kit({
    hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number) { const g = new THREE.MeshBasicMaterial({ color }); g.userData.base = g.color.clone(); return g; },
  } as unknown as VmMaterials);
});
beforeEach(() => { def = autorafficaDef(kit); });

function start(): Anim {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.mag = a.magSize = WEAPONS.autoraffica.magSize;
  a.mods = new Set();
  a.draw = 1;
  return a;
}

/** One frame of the clip on the rest pose, as the rig runs it. */
function frame(a: Anim, dt = 1 / 60): void {
  a.dt = dt;
  def.model.resetParts();
  a.gunP.set(0, 0, 0);
  a.gunR.set(0, 0, 0);
  a.right.begin(def.right);
  a.left.begin(def.left);
  def.animate(a);
}
const spin = (): number => def.model.parts.spin!.rotation.x + 0;

describe('the Autoraffica on show', () => {
  it('shows each mod only while it is fitted, the long magazine in place of the short one', () => {
    const shown = (mods: ModId[], part: string): boolean => {
      def.model.resetParts();
      dressModel(def.model.root, def, new Set(mods));
      return def.model.parts[part]!.visible;
    };
    for (const [mod, look] of Object.entries(def.mods!)) {
      expect(shown([], look.part), `bare: ${look.part}`).toBe(false);
      expect(shown([mod as ModId], look.part), mod).toBe(true);
    }
    expect(shown([], 'magStd')).toBe(true);
    expect(shown(['autorafficaMag'], 'magStd')).toBe(false);
    expect(Object.keys(def.mods!).sort()).toEqual(['autorafficaAp', 'autorafficaHp', 'autorafficaLight', 'autorafficaMag', 'autorafficaPlusP', 'autorafficaShield']);
  });

  it('aims level: both sights on one line over the bore', () => {
    expect(def.sight![1]).toBe(def.rear![1]);
    expect(def.sight![0]).toBe(0);
    expect(def.model.sockets.muzzle!.position.y).toBeLessThan(def.sight![1]);
    expect(def.model.sockets.muzzle!.position.z).toBeLessThan(def.sight![2]);
  });
});

describe('the Autoraffica\'s clip', () => {
  it('throws the slide back on every round, shuts it before the next of the burst, and holds it open dry', () => {
    const a = start();
    const rest = (): number => { def.model.resetParts(); return def.model.parts.slide!.position.z; };
    const back = (t: number): number => { a.sinceFire = t; frame(a); return def.model.parts.slide!.position.z - rest0; };
    const rest0 = rest();
    expect(back(99)).toBe(0);
    expect(back(0.012)).toBeGreaterThan(0.03);
    expect(back(WEAPONS.autoraffica.interval)).toBe(0);
    a.mag = 0;
    expect(back(99)).toBeGreaterThan(0.03);
  });

  it('twirls once when the smart aim goes off: whole turns, no roll, the hand staying put', () => {
    const a = start();
    a.smart = 1;
    frame(a);
    expect(spin()).toBe(0);
    const hand = def.model.sockets.gripR!;
    expect(hand.parent).toBe(def.model.root);
    let last = 0, most = 0, frames = 0;
    for (let i = 0; i < 90; i++) {
      a.smart *= 0.85;
      frame(a);
      expect(a.gunR.z).toBe(0);
      if (spin() > 0) { expect(spin()).toBeGreaterThanOrEqual(last); last = spin(); most = Math.max(most, last); frames++; }
    }
    expect(most).toBeCloseTo(Math.PI * 2 * TWIRL.turns);
    expect(frames / 60).toBeLessThanOrEqual(TWIRL.seconds);
    expect(spin()).toBe(0);
    expect(def.model.parts.spin!.position.x).toBeCloseTo(0);
  });

  it('is never in the way: a shot, the sights or a reload ends the twirl on that frame, and aiming does not start one', () => {
    for (const stop of [(a: Anim) => { a.sinceFire = 0; }, (a: Anim) => { a.aim = 0.2; }, (a: Anim) => { a.reload = 0.01; }]) {
      const a = start();
      a.smart = 1;
      frame(a);
      for (let i = 0; i < 12; i++) { a.smart *= 0.85; frame(a); }
      expect(spin()).toBeGreaterThan(0);
      stop(a);
      frame(a);
      expect(spin()).toBe(0);
    }
    const a = start();
    a.smart = 1;
    frame(a);
    for (let i = 1; i <= 30; i++) { a.aim = i / 30; a.smart = 1 - a.aim; frame(a); expect(spin()).toBe(0); }
    for (let i = 30; i >= 0; i--) { a.aim = i / 30; a.smart = 1 - a.aim; frame(a); expect(spin()).toBe(0); }
  });

  it('keeps the smart aim\'s light out in burst', () => {
    const a = start();
    frame(a);
    const dark = def.model.glows.eye!.color.r;
    a.smart = 1;
    frame(a);
    expect(def.model.glows.eye!.color.r).toBeGreaterThan(dark * 20);
  });
});
