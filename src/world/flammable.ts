/**
 * What burns, and the burning of it. `FUELS` marks every material furniture is made of (world/furniture.ts `Stuff`) and `PROP_FUELS`
 * every breakable prop (world/breakables.ts) as something fire takes hold of or not: a map's things need nothing written on them. A
 * floor says it by its finish (`FireSim`), a building's timber and drywall in world/destruction.ts.
 *
 * `Burning` runs the fires on one such set. Heat adds up on a thing and leaks away again; past `ignite` it is alight. It then throws
 * flames off its box, blackens, warms what is round it (which is how fire goes from a desk to the chair to the partition), lights men
 * who lean on it, and after `seconds` it is spent and falls apart. Water where it stands (world/water.ts) puts it out half burnt.
 * Player safety: like all the world's fire it never hurts the player.
 *
 * Caps: `most` things alight in a set, `licks` flames a second over them all, the nearest `lights` lit and heard.
 */
import * as THREE from 'three';
import type { Ctx, DamageInfo } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import type { BreakKind } from './map/spec';
import type { Stuff } from './furniture';
import type { WaterField } from './water';

export interface Fuel {
  /** Heat it takes to catch. Napalm on it is about 2.5 a second, the desk burning beside it a tenth of that. */
  readonly ignite: number;
  /** Seconds it burns before nothing holds it together. */
  readonly seconds: number;
  /** Heat it gives off a second to what is round it. */
  readonly heat: number;
  /** Flame height against a wooden desk's. */
  readonly flame: number;
}

/** Null: it does not burn. Metal, stone, glass and earth only blacken. */
export const FUELS: Record<Stuff, Fuel | null> = {
  paper: { ignite: 0.3, seconds: 6, heat: 0.4, flame: 0.75 },
  cloth: { ignite: 0.55, seconds: 15, heat: 0.55, flame: 1.1 },
  shrub: { ignite: 0.6, seconds: 9, heat: 0.5, flame: 1.15 },
  board: { ignite: 0.95, seconds: 20, heat: 0.5, flame: 0.95 },
  wood: { ignite: 1.05, seconds: 24, heat: 0.6, flame: 1.1 },
  plastic: { ignite: 0.9, seconds: 10, heat: 0.35, flame: 0.6 },
  electronics: { ignite: 1.6, seconds: 8, heat: 0.25, flame: 0.5 },
  metal: null, ceramic: null, lamp: null, glass: null, stone: null, soil: null,
};

export const PROP_FUELS: Partial<Record<BreakKind, Fuel>> = {
  carton: { ignite: 0.35, seconds: 8, heat: 0.5, flame: 1 },
  plant: { ignite: 0.6, seconds: 9, heat: 0.45, flame: 1.1 },
  chair: { ignite: 0.8, seconds: 14, heat: 0.45, flame: 0.95 },
  divider: { ignite: 0.7, seconds: 16, heat: 0.6, flame: 1.25 },
  monitor: { ignite: 1.2, seconds: 8, heat: 0.25, flame: 0.55 },
};

export const BurnTuning = {
  most: 56,
  /** Heat lost a second by a thing that has not caught. */
  cool: 0.12,
  licks: 170,
  /** Metres from its surface that it warms others. */
  reach: 1.15,
  /** Seconds between its looks at what is round it. */
  tick: 0.5,
  lights: 3,
  /** Metres apart two of those must be. */
  apart: 4,
  far: 46,
  /** Seconds in the wet before it is out. */
  douse: 0.45,
};

/** Something with a box that can burn. `at` and `half` are read live, so it may be tumbling. */
export interface Burnable {
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
}

export interface Lit<T> {
  readonly thing: T;
  readonly fuel: Fuel;
  /** 0..1, how much of it has gone. */
  char: number;
  tick: number;
  wet: number;
  owed: number;
  /** Middle and half size as last read. */
  readonly at: THREE.Vector3;
  readonly half: THREE.Vector3;
  size: number;
}

export interface BurnHooks<T> {
  /** Its middle and half size now. False: it has gone, and its fire with it. */
  box(thing: T, at: THREE.Vector3, half: THREE.Vector3): boolean;
  /** Blackened this far, 0..1. Called when it shows. */
  char(thing: T, k: number): void;
  /** Alight, or put out before it was spent. */
  lit(thing: T, on: boolean): void;
  /** Nothing is left to burn. */
  spent(thing: T): void;
}

const _p = new THREE.Vector3();
const _spots: THREE.Vector3[] = Array.from({ length: BurnTuning.lights }, () => new THREE.Vector3());
const _dmg: DamageInfo = { amount: 0, type: 'fire', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), force: 0, source: 'world_fire' };

export class Burning<T extends Burnable> {
  readonly lit: Lit<T>[] = [];
  private readonly warm = new Map<T, { heat: number; at: number }>();
  private readonly near: EnemyInstance[] = [];
  private time = 0;
  private nextLight = 0;
  private tokens = 0;
  /** A co-op guest: what burns is the host's word, and here it is only drawn. */
  remote = false;

  constructor(private readonly ctx: Ctx, private readonly hooks: BurnHooks<T>) {}

  private get water(): WaterField | undefined {
    return (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
  }

  find(thing: T): Lit<T> | undefined {
    return this.lit.find(l => l.thing === thing);
  }

  /** Heat reaches a thing. True if that set it alight. */
  heat(thing: T, fuel: Fuel, energy: number): boolean {
    if (this.remote || energy <= 0 || this.find(thing)) return false;
    let w = this.warm.get(thing);
    if (!w) this.warm.set(thing, w = { heat: 0, at: this.time });
    w.heat = Math.max(0, w.heat - (this.time - w.at) * BurnTuning.cool) + energy;
    w.at = this.time;
    return w.heat >= fuel.ignite && this.ignite(thing, fuel);
  }

  ignite(thing: T, fuel: Fuel, char = 0): boolean {
    if (this.lit.length >= BurnTuning.most || this.find(thing)) return false;
    const l: Lit<T> = { thing, fuel, char, tick: Math.random() * BurnTuning.tick, wet: 0, owed: 0, at: new THREE.Vector3(), half: new THREE.Vector3(), size: 0 };
    if (!this.hooks.box(thing, l.at, l.half) || (!this.remote && this.water?.at(l.at))) return false;
    l.size = Math.sqrt(4 * (l.half.x * l.half.y + l.half.y * l.half.z + l.half.x * l.half.z));
    this.warm.delete(thing);
    this.lit.push(l);
    this.ctx.audio?.play?.('fire_crackle', { position: l.at, volume: 0.55, pitchJitter: 0.12 });
    this.hooks.lit(thing, true);
    return true;
  }

  /** Puts one out, with steam if `hiss`. */
  out(thing: T, hiss: boolean): void {
    const i = this.lit.findIndex(l => l.thing === thing);
    if (i < 0) return;
    const l = this.lit[i]!;
    this.lit.splice(i, 1);
    if (hiss) this.water?.hiss(l.at, Math.min(1.3, 0.45 + l.size * 0.5));
    this.hooks.lit(thing, false);
  }

  /** It is gone from the world: no more of its fire. */
  forget(thing: T): void {
    this.warm.delete(thing);
    const i = this.lit.findIndex(l => l.thing === thing);
    if (i >= 0) this.lit.splice(i, 1);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    if (!this.lit.length) return;
    const { fx, render } = this.ctx, T = BurnTuning, cam = render?.camera?.position, water = this.water;
    this.tokens = Math.min(T.licks * 0.12, this.tokens + T.licks * dt);
    // Every fire thins alike when there are many.
    let asked = 0;
    for (const l of this.lit) asked += 5 + l.size * 9;
    const thin = Math.min(1, T.licks / asked);
    for (let i = this.lit.length - 1; i >= 0; i--) {
      const l = this.lit[i];
      // One that went took others with it.
      if (!l) continue;
      if (!this.hooks.box(l.thing, l.at, l.half)) { this.lit.splice(i, 1); continue; }
      if (!this.remote) {
        l.wet = water?.at(l.at) ? l.wet + dt : Math.max(0, l.wet - dt);
        if (l.wet > T.douse) { this.out(l.thing, true); continue; }
      }
      const was = Math.floor(l.char * 10);
      l.char = Math.min(1, l.char + dt / l.fuel.seconds);
      if (Math.floor(l.char * 10) !== was) this.hooks.char(l.thing, l.char);
      if (l.char >= 1 && !this.remote) {
        this.lit.splice(i, 1);
        this.hooks.spent(l.thing);
        continue;
      }
      l.tick -= dt;
      if (l.tick <= 0 && !this.remote) {
        l.tick += T.tick;
        this.spread(l);
      }
      if (cam && l.at.distanceToSquared(cam) > T.far * T.far) continue;
      // Catching, burning, dying down.
      const heat = Math.min(1, 0.35 + l.char * 5) * Math.min(1, 0.25 + (1 - l.char) * 3);
      l.owed = Math.min(3, l.owed + dt * (5 + l.size * 9) * heat * thin);
      while (l.owed >= 1 && this.tokens >= 1) {
        l.owed--;
        this.tokens--;
        // Off its top and its sides, more from above.
        _p.set(Math.random() * 2 - 1, Math.random() < 0.6 ? 1 : Math.random() * 2 - 1, Math.random() * 2 - 1).multiply(l.half).applyQuaternion(l.thing.q).add(l.at);
        const size = Math.min(0.85, 0.22 + l.size * 0.38) * l.fuel.flame;
        fx.flameLick?.(_p, size * (0.7 + Math.random() * 0.5), heat);
        const r = Math.random();
        if (r < 0.05) fx.embers?.(_p, 1, 0.3);
        else if (r < 0.12) { _p.y += size * 0.8; fx.smokeWisp?.(_p, size * 1.5, 0.6); }
      }
    }
    if (this.time >= this.nextLight) { this.nextLight = this.time + 0.13; this.shine(cam); }
  }

  /** What it warms: everything in reach of its box, and the men against it. */
  private spread(l: Lit<T>): void {
    const T = BurnTuning, r = Math.max(l.half.x, l.half.y, l.half.z) + T.reach;
    const strength = Math.min(1, 0.4 + l.char * 4) * l.fuel.heat * Math.min(1.25, 0.35 + l.size * 0.5);
    (this.ctx.world?.objects as { radiate?(at: THREE.Vector3, radius: number, energy: number): void } | undefined)?.radiate?.(l.at, r, strength * T.tick);
    const enemies = this.ctx.enemies;
    if (l.size < 0.5 || !enemies?.query) return;
    const n = enemies.query(l.at, Math.max(l.half.x, l.half.z) + 0.55, this.near) || 0;
    for (let i = 0; i < n; i++) {
      const e = this.near[i]!;
      if (!e.alive || Math.abs(e.position.y + 0.8 - l.at.y) > 1.4 + l.half.y) continue;
      _dmg.amount = 9 * T.tick;
      _dmg.point.copy(e.position).setY(e.position.y + 0.8);
      enemies.applyDamage(e, _dmg);
      // Brushing past singes. Leaning on it lights him.
      if (e.alive && Math.random() < 0.4) enemies.afflict?.(e, 'burn', 3);
    }
  }

  /** The nearest few fires, kept apart, throw light and are heard. */
  private shine(cam: THREE.Vector3 | undefined): void {
    let used = 0;
    const T = BurnTuning;
    for (let pass = 0; pass < T.lights; pass++) {
      let best: Lit<T> | null = null, least = Infinity;
      for (const l of this.lit) {
        const d = cam ? l.at.distanceToSquared(cam) : 0;
        if (d >= least || d > T.far * T.far || l.size < 0.25) continue;
        let clear = true;
        for (let i = 0; i < used; i++) if (_spots[i]!.distanceToSquared(l.at) < T.apart * T.apart) clear = false;
        if (clear) { least = d; best = l; }
      }
      if (!best) return;
      let count = 0;
      for (const l of this.lit) if (l.at.distanceToSquared(best.at) < T.apart * T.apart) count++;
      _spots[used++]!.copy(best.at);
      _p.copy(best.at).setY(best.at.y + 0.5);
      this.ctx.render?.lights?.flash?.(_p, 0xff7426, Math.min(8, 2.4 + Math.sqrt(count) * 1.5) * (0.8 + Math.random() * 0.35), Math.min(13, 5.5 + Math.sqrt(count) * 1.6), 0.24);
      this.ctx.audio?.fireBed?.('fire', best, best.at, Math.min(1, 0.3 + Math.sqrt(count) * 0.16));
    }
  }

  reset(): void {
    this.lit.length = 0;
    this.warm.clear();
  }
}
