/** The Trommel's second batch of mods (2026-12-31): improved gear ratio, tracer belt, twin, oversized holo sight. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { modWares, weaponWares } from '../contracts/shop/data';
import type { FireNote, ModId } from '../core/gameplay';
import { limitsOf } from '../net/authority';
import { PERK_TRACERS } from '../net/world/remoteFire';
import { armourHit, classOf } from '../enemies/damage';
import { AMMO, TUNING, WEAPONS } from './data';
import { MOD_ORDER, MODS, TROMMEL_GEAR, TROMMEL_TRACER_EVERY, moddedDef, modsClash } from './mods';
import { makeRange, type Range } from './testkit';
import { TWIN_PITCH, TWIN_SPACING } from './trommelSound';
import { movedSight } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { trommelDef } from './viewmodels/models/trommel';
import { dressModel } from './viewmodels/rest';
import { REMOTE_MODS } from './watch';

const NEW: readonly ModId[] = ['trommelGear', 'trommelTracer', 'trommelTwin', 'trommelHolo', 'trommelAp'];
const def = (...ids: ModId[]) => moddedDef('buzzsaw', new Set(ids));
const stock = WEAPONS.buzzsaw;

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.weapons.give('buzzsaw');
  r.weapons.switchTo('buzzsaw');
  r.run(0.7);
});

function fit(...ids: ModId[]): void {
  for (const id of ids) {
    r.weapons.grantMod(id);
    expect(r.weapons.fitMod(id, true)).toBe(true);
  }
}

/** Fires for `seconds` at full spin with a bottomless magazine; the notes and the tracer of every round. */
function burst(seconds: number): { rounds: number; barrels: number[]; cones: number[]; told: (string | null | undefined)[]; drawn: string[]; dirs: THREE.Vector3[] } {
  const out = { rounds: 0, barrels: [] as number[], cones: [] as number[], told: [] as (string | null | undefined)[], drawn: [] as string[], dirs: [] as THREE.Vector3[] };
  r.weapons.modifiers.bottomlessMag = true;
  r.input.simulate('fire', true);
  r.run(1);
  const note = (r.weapons as unknown as { note: FireNote }).note;
  const off = r.ctx.events.on('weapon:fired', () => {
    out.rounds++;
    out.barrels.push(note.barrel);
    out.cones.push(note.cone);
    out.told.push(note.tracer);
  });
  const combat = r.ctx.combat as unknown as { fireRay: (o: THREE.Vector3, d: THREE.Vector3, s: { tracer?: string }) => unknown };
  const fire = combat.fireRay;
  combat.fireRay = function (o, d, s) {
    out.drawn.push(s.tracer!);
    out.dirs.push(d.clone());
    return fire.call(this, o, d, s);
  };
  r.run(seconds);
  combat.fireRay = fire;
  off();
  r.input.simulate('fire', false);
  r.run(1.5);
  return out;
}

const farthest = (dirs: THREE.Vector3[]): number => Math.max(...dirs.map(d => Math.acos(Math.min(1, -d.z / d.length()))));

describe('Improved gear ratio', () => {
  it('is a quarter more rounds a second on the stock gun and on the overdrive motor, in a cone three times as wide', () => {
    expect(1 / def('trommelGear').interval).toBeCloseTo(31.25, 6);
    expect(1 / def('trommelGear', 'trommelMotor').interval).toBeCloseTo(40, 6);
    expect(def('trommelGear').spread).toBeCloseTo(0.036, 9);
    expect(TROMMEL_GEAR.spread).toBe(3);
  });

  it('opens the cone, and only it does: the gun and its other mods keep the row\'s', () => {
    expect(stock.spread).toBe(0.012);
    for (const id of MOD_ORDER) if (MODS[id].weapon === 'buzzsaw' && id !== 'trommelGear') expect(def(id).spread, id).toBe(stock.spread);
    const plain = farthest(burst(2).dirs);
    fit('trommelGear');
    const wide = burst(2);
    expect(plain).toBeLessThan(0.0125);
    expect(farthest(wide.dirs)).toBeGreaterThan(0.022);
    expect(farthest(wide.dirs)).toBeLessThan(0.0375);
    expect(wide.rounds).toBeGreaterThanOrEqual(60);
    expect(wide.rounds).toBeLessThanOrEqual(65);
    expect(r.weapons.spreadAngle).toBeCloseTo(0.036, 9);
  });
});

describe('Tracer belt', () => {
  it('burns every fifth round, tells the others which, and changes nothing else', () => {
    const { tracerEvery, ...rest } = def('trommelTracer');
    expect(tracerEvery).toBe(TROMMEL_TRACER_EVERY);
    const { tracerEvery: none, ...own } = stock;
    expect(none).toBeUndefined();
    expect(rest).toEqual(own);
    fit('trommelTracer');
    const b = burst(2);
    const burning = b.drawn.map((t, i) => (t === 'trommelTracer' ? i : -1)).filter(i => i >= 0);
    expect(burning.length).toBeGreaterThanOrEqual(9);
    for (let i = 1; i < burning.length; i++) expect(burning[i]! - burning[i - 1]!).toBe(5);
    expect(b.drawn.filter(t => t !== 'trommelTracer').every(t => t === stock.tracer)).toBe(true);
    b.told.forEach((t, i) => expect(t ?? null, `round ${i}`).toBe(b.drawn[i] === 'trommelTracer' ? 'trommelTracer' : null));
    // On the wire by number, after the perks' (append only).
    expect(PERK_TRACERS.slice(0, 4)).toEqual(['hellfire', 'bloodthirst', 'berserk', 'trommelTracer']);
  });

  it('shows over a perk\'s tracer, and the gun without the belt never burns one', () => {
    r.weapons.modifiers.tracer = 'hellfire';
    expect(burst(1).drawn.every(t => t === 'hellfire')).toBe(true);
    fit('trommelTracer');
    r.weapons.modifiers.tracer = 'hellfire';
    expect(new Set(burst(1).drawn)).toEqual(new Set(['hellfire', 'trommelTracer']));
  });
});

describe('Twin Trommel', () => {
  it('doubles the rate on top of whatever else is fitted, and the belt with it', () => {
    expect(1 / def('trommelTwin').interval).toBeCloseTo(50, 6);
    expect(1 / def('trommelTwin', 'trommelMotor').interval).toBeCloseTo(64, 6);
    expect(1 / def('trommelTwin', 'trommelMotor', 'trommelGear').interval).toBeCloseTo(80, 6);
    const d = def('trommelTwin');
    expect([d.magSize, d.reserve, d.maxReserve]).toEqual([stock.magSize * 2, stock.reserve * 2, stock.maxReserve * 2]);
    expect(def('trommelTwin', 'trommelPack').maxReserve).toBe(960);
    expect(d.damage).toBe(stock.damage);
    // Twice the rounds at 0.6 of the shake each: a fifth more than one gun, not twice.
    expect((d.shake / d.interval) / (stock.shake / stock.interval)).toBeCloseTo(1.2, 6);
  });

  it('fires the two clusters in turn, at fifty a second, heard at two pitches', () => {
    const pitches: number[] = [];
    const play = r.ctx.audio.play;
    r.ctx.audio.play = ((id: string, o?: { pitch?: number }) => { if (id === 'trommel_shot') pitches.push(o?.pitch ?? 1); }) as typeof play;
    fit('trommelTwin');
    const b = burst(2);
    r.ctx.audio.play = play;
    expect(b.rounds).toBeGreaterThanOrEqual(97);
    expect(b.rounds).toBeLessThanOrEqual(103);
    for (let i = 1; i < b.barrels.length; i++) expect(b.barrels[i]).toBe(1 - b.barrels[i - 1]!);
    const mean = (odd: number) => { const p = pitches.filter((_, i) => i % 2 === odd); return p.reduce((s, x) => s + x, 0) / p.length; };
    const [a, c] = [mean(0), mean(1)];
    expect(Math.min(a, c) / Math.max(a, c)).toBeCloseTo(TWIN_PITCH, 1);
  });

  it('keeps every round when it is fitted and taken off again', () => {
    const total = () => { const a = r.weapons.ammo('buzzsaw'); return a.mag + a.reserve; };
    const before = total();
    fit('trommelTwin');
    expect(total()).toBe(before);
    expect(r.weapons.ammo('buzzsaw').magSize).toBe(240);
    r.weapons.fitMod('trommelTwin', false);
    expect(total()).toBe(before);
    expect(r.weapons.ammo('buzzsaw').magSize).toBe(120);
  });

  it('is inside what the co-op host lets the gun fire', () => {
    expect(limitsOf('buzzsaw')!.fastest).toBeLessThanOrEqual(1 / 80 + 1e-9);
  });
});

describe('Oversized holo sight', () => {
  it('gives the gun ADS, spins the barrels with it, and swaps with the spiderweb', () => {
    expect(modsClash('trommelHolo', 'trommelSight')).toBe(true);
    fit('trommelSight');
    fit('trommelHolo');
    expect(r.weapons.fitted.has('trommelSight')).toBe(false);
    r.weapons.aimHold = true;
    r.input.simulate('aim', true);
    r.run(0.8);
    expect(r.weapons.aim).toBeGreaterThan(0.95);
    expect(r.weapons.charge).toBeGreaterThan(0.95);
    r.input.simulate('aim', false);
  });
});

describe('AP rounds', () => {
  it('goes by every gun\'s AP rules, on the 7.62 mm and on the 12 mm', () => {
    const d = def('trommelAp');
    expect([d.load, d.tracer]).toEqual(['ap', 'ap']);
    expect(d.damage).toBeCloseTo(stock.damage * AMMO.ap.flesh, 9);
    expect(d.penetration).toBeCloseTo(AMMO.ap.penetration, 9);
    expect(d.burst).toBe(stock.burst);
    expect(1 / d.interval).toBeCloseTo(25, 6);
    const heavy = def('trommelAp', 'trommel12');
    expect(heavy.damage).toBeCloseTo(WEAPONS.piledriver.damage * AMMO.ap.flesh, 9);
    expect(heavy.penetration).toBeCloseTo(WEAPONS.piledriver.penetration + AMMO.ap.penetration, 9);
    expect(heavy.burst).toBeUndefined();
  });

  it('puts most of a round through a plate that stops the plain one', () => {
    const cls = classOf('buzzsaw', stock.damage);
    const plain = armourHit(cls, 100, stock.damage, stock.damage, 1);
    const ap = armourHit(cls, 100, stock.damage * AMMO.ap.flesh, stock.damage * AMMO.ap.flesh, 1, 'ap');
    expect(ap.through).toBeCloseTo(stock.damage * 0.8 * 0.75, 6);
    expect(ap.through).toBeGreaterThan(plain.through);
  });

  it('leaves the tracer belt its red fifth round', () => {
    fit('trommelAp', 'trommelTracer');
    expect(new Set(burst(1).drawn)).toEqual(new Set(['ap', 'trommelTracer']));
  });
});

describe('Stacking, shop, co-op table and parts', () => {
  it('stacks everything but the two sights', () => {
    const mine = MOD_ORDER.filter(m => MODS[m].weapon === 'buzzsaw');
    for (const a of mine) for (const b of mine) {
      if (a === b) continue;
      expect(modsClash(a, b), `${a} ${b}`).toBe((a === 'trommelSight' || a === 'trommelHolo') && (b === 'trommelSight' || b === 'trommelHolo'));
    }
  });

  it('sells them all after the gun and before wave 10 of Endless Humans', () => {
    const gun = weaponWares('outpost').buzzsaw!.wave;
    const mods = modWares('outpost');
    for (const id of NEW) {
      expect(MOD_ORDER).toContain(id);
      expect(REMOTE_MODS[id].sees.length).toBeGreaterThan(0);
      expect(mods[id].price).toBeGreaterThan(0);
      expect(mods[id].wave, id).toBeGreaterThanOrEqual(gun);
      expect(mods[id].wave, id).toBeLessThan(10);
    }
  });

  it('dresses the second gun as the first, moves the sights and the grip to the middle, and keeps the muzzles apart', () => {
    const prev = globalThis.document;
    const g = new Proxy({}, { get: () => () => {} });
    (globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
    try {
      const mat = new THREE.MeshStandardMaterial();
      const mats = {
        hard: mat, glass: mat, sightGlass: mat, decal: mat, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }), screen: () => mat,
        glow: (color: number) => new THREE.MeshBasicMaterial({ color }),
      } as unknown as VmMaterials;
      const d = trommelDef(new Kit(mats));
      const parts = d.model.parts;
      const seen = (name: string): boolean => { for (let o: THREE.Object3D | null = parts[name]!; o; o = o.parent) if (!o.visible) return false; return true; };
      const dress = (...ids: ModId[]) => dressModel(d.model.root, d, new Set(ids));
      const only = (on: string[], off: string[]) => { for (const n of on) expect(seen(n), n).toBe(true); for (const n of off) expect(seen(n), n).toBe(false); };

      dress();
      only(['barrels', 'foregrip', 'handle', 'grip'], ['twin', 'barrelsB', 'gearRing', 'gearPinion', 'tracerBand', 'tracerLinks', 'bigHolo']);
      dress('trommelTwin');
      only(['twin', 'barrelsB', 'canB', 'chuteB', 'stockMotorB'], ['foregrip', 'handle', 'barrels3B', 'packFeedB', 'packDrumB', 'overdriveB', 'gearRingB', 'tracerBandB']);
      dress('trommelTwin', 'trommel12', 'trommelGear', 'trommelMotor', 'trommelTracer', 'trommelPack');
      only(['barrels3', 'barrels3B', 'gearRing', 'gearRingB', 'overdriveB', 'tracerPack', 'tracerPackB', 'packFeedB', 'packDrumB'], ['barrels', 'barrelsB', 'can', 'canB', 'chuteB', 'stockMotorB']);
      dress('trommelTracer');
      only(['tracerBand', 'tracerLinks', 'can'], ['tracerPack', 'twin']);
      dress('trommelTwin', 'trommelAp');
      only(['apBand', 'apLinks', 'apBandB', 'apLinksB'], ['tracerLinks', 'tracerLinksB', 'apPack']);
      dress('trommelHolo');
      only(['bigHolo', 'foregrip'], ['handle', 'spiderSight']);

      for (const id of ['trommelSight', 'trommelHolo'] as const) expect(movedSight(d, d.mods![id]!, new Set([id, 'trommelTwin']))![0]).toBeCloseTo(TWIN_SPACING / 2, 9);
      const s = d.model.sockets;
      for (const [a, b] of [['muzzle', 'muzzle1'], ['muzzle3', 'muzzle31']] as const) expect(s[b]!.position.x - s[a]!.position.x).toBeCloseTo(TWIN_SPACING, 9);
    } finally {
      (globalThis as unknown as { document: unknown }).document = prev;
    }
  });
});

it('the drive still needs its spin-up: no mod here touches it', () => {
  for (const id of NEW) expect(def(id).spin?.spinUp ?? TUNING.buzzsaw.spinUp, id).toBe(TUNING.buzzsaw.spinUp);
});
