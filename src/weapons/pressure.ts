/**
 * A blast whose pressure wave travels: a thermobaric rocket, a fuel-air bomb. The fireball is drawn at once, but the wall of
 * air leaves the centre at `WaveDef.speed` and each body is struck and thrown when the wall reaches it, not when the charge
 * goes off, so the eye sees the wave do it. The drawn wall (fx/layers/shockwall.ts) leaves at the same speed on the same clock.
 *
 * What it does to a body is still Combat's (`Combat.blastOne`: the same falloff, cover test, damage table and claim a blast
 * makes at once) and what throws a body is still the game's one path for it (`Physics.radialBand`, which gore, debris and
 * chairs hear band by band). A fixed pool: with every slot busy a blast goes off all at once, as any other.
 */
import * as THREE from 'three';
import type { Ctx, PlayOptions, RadialBand } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../core/gameplay';
import { clamp } from '../core/math';
import { EXPLOSIONS, type ExplosionDef, type WaveDef } from './data';
import type { Feel } from './Feel';

/** Waves at once. The standard rocket throws for 55 ms and the 48 m bomb for 210 ms. */
export const MAX_WAVES = 8;
/** The first step is taken when the charge goes off, this long, so whatever stood at the centre is hit on that frame. */
const FIRST_STEP = 1 / 60;
/** No step moves the front further than this many seconds' worth, so a long frame still throws the near before the far. */
const MAX_STEP = 1 / 30;

export interface WaveTally {
  count: number;
  kills: number;
}

/** Combat's side of it: what a blast does to one body. True once the body is dealt with (struck, spared by cover, or dead). */
export type StrikeOne = (e: EnemyInstance, center: THREE.Vector3, spec: ExplosionSpec, id: number, tally: WaveTally, front: number) => boolean;

interface Wave {
  live: boolean;
  readonly center: THREE.Vector3;
  readonly spec: ExplosionSpec;
  def: ExplosionDef;
  wave: WaveDef;
  id: number;
  /** Its number among waves (`RadialBand.id`), so each body is thrown by it once. */
  bandId: number;
  /** Metres the wall has travelled, and where it stops throwing. */
  front: number;
  reach: number;
  /** Throws only: someone else's blast (co-op) or one the host already counted. */
  loose: boolean;
  /** Co-op host: whose blast it is (net/world/credit.ts), so the kills of its later steps stay that player's. */
  owner: string | null;
  /** The player has yet to feel it: metres from the centre to the eye when it went off, or -1. */
  feelAt: number;
  feel: number;
  readonly struck: Set<number>;
}

/** Metres the wall of a `kind` blast of `radius` travels before it stops throwing things. */
export function waveReach(kind: ExplosionSpec['kind'], radius: number): number {
  const wave = EXPLOSIONS[kind].wave;
  return wave ? radius * wave.reach : radius;
}

/** Seconds after a `kind` blast its wall reaches something `distance` metres out. 0 for a blast with no wave. */
export function waveDelay(kind: ExplosionSpec['kind'], distance: number): number {
  const wave = EXPLOSIONS[kind].wave;
  return wave ? Math.max(0, distance) / wave.speed : 0;
}

export class PressureWaves {
  private readonly waves: Wave[] = [];
  private readonly list: EnemyInstance[] = [];
  private readonly tally: WaveTally = { count: 0, kills: 0 };
  private readonly band: RadialBand = { id: 0, inner: 0, outer: 0, top: 1 };
  private serial = 0;
  private readonly playOpts: PlayOptions = {};
  /** Waves in flight. */
  active = 0;

  constructor(private readonly ctx: Ctx, private readonly feel: Feel, private readonly strikeOne: StrikeOne) {
    for (let i = 0; i < MAX_WAVES; i++) {
      this.waves.push({
        live: false, center: new THREE.Vector3(), spec: { radius: 0, damage: 0, kind: 'rocket', source: '', team: 'player' },
        def: EXPLOSIONS.rocket, wave: { speed: 1, reach: 1, flat: 1, top: 1 }, id: 0, bandId: 0, front: 0, reach: 0, loose: false, owner: null,
        feelAt: -1, feel: 0, struck: new Set<number>(),
      });
    }
  }

  /**
   * Starts the wave of `spec` at `center` and takes its first step. False when the kind has no wave or every slot is busy:
   * the caller then lets the blast off at once. `loose`: it only throws what lies loose (a copy of someone else's blast).
   */
  start(center: THREE.Vector3, spec: ExplosionSpec, id: number, loose: boolean): boolean {
    const def = EXPLOSIONS[spec.kind];
    const wave = def.wave;
    if (!wave || this.active >= MAX_WAVES) return false;
    let w: Wave | null = null;
    for (let i = 0; i < this.waves.length; i++) if (!this.waves[i]!.live) { w = this.waves[i]!; break; }
    if (!w) return false;
    w.live = true;
    w.center.copy(center);
    const s = w.spec;
    s.radius = spec.radius;
    s.damage = spec.damage;
    s.kind = spec.kind;
    s.source = spec.source;
    s.team = spec.team;
    s.instakill = spec.instakill;
    s.vaporize = spec.vaporize;
    s.shake = spec.shake;
    s.throwTag = spec.throwTag;
    s.thrower = spec.thrower;
    s.trick = spec.trick;
    s.ignoresCover = spec.ignoresCover;
    w.def = def;
    w.wave = wave;
    w.id = id;
    w.bandId = ++this.serial;
    w.front = 0;
    w.reach = spec.radius * wave.reach;
    w.loose = loose;
    w.owner = this.ctx.coop?.world?.crediting ?? null;
    w.feelAt = -1;
    w.feel = 0;
    w.struck.clear();
    this.active++;
    this.step(w, FIRST_STEP);
    return true;
  }

  /**
   * The player stands `distance` m out, inside the wall's reach: it is felt (`closeness` 0..1 of the blast's shake) when the
   * wall gets there. Called for the wave just started.
   */
  feelLater(id: number, distance: number, closeness: number): void {
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!;
      // A small wave can already have crossed its entire reach in the first step. Match this
      // blast even then, without attaching its thump to another wave at the same position.
      if (w.id !== id) continue;
      if (distance <= w.front) this.smack(w, closeness);
      else { w.feelAt = distance; w.feel = closeness; }
      return;
    }
  }

  update(dt: number): void {
    if (this.active === 0 || dt <= 0) return;
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!;
      if (!w.live) continue;
      // A long frame is cut up, so the near are still thrown before the far.
      let left = dt;
      while (left > 1e-6 && w.live) {
        const h = Math.min(left, MAX_STEP);
        left -= h;
        this.step(w, h);
      }
    }
  }

  private step(w: Wave, dt: number): void {
    const c = this.ctx;
    const prev = w.front;
    const front = Math.min(w.reach, prev + w.wave.speed * dt);
    w.front = front;
    const radius = w.spec.radius;

    if (!w.loose && prev < radius) {
      const tally = this.tally;
      tally.count = tally.kills = 0;
      const world = w.owner ? c.coop?.world : undefined;
      const before = world?.creditAs(w.owner);
      const list = this.list;
      const n = c.enemies.query(w.center, Math.min(front, radius) + 2.5, list) || 0;
      for (let i = 0; i < n; i++) {
        const e = list[i]!;
        if (!e.alive || w.struck.has(e.uid)) continue;
        if (this.strikeOne(e, w.center, w.spec, w.id, tally, front)) w.struck.add(e.uid);
      }
      list.length = 0;
      world?.creditAs(before ?? null);
      if (tally.count > 0) c.hud.hitMarker(tally.kills > 0 ? 'kill' : 'body');
    }

    // The same strength a blast of this kind throws with at once, on the bodies the front passed in this step.
    const band = this.band;
    band.id = w.bandId;
    band.inner = prev;
    band.outer = front;
    band.top = w.wave.top;
    const strength = w.def.impulse * radius;
    if (c.physics.radialBand) c.physics.radialBand(w.center, radius * w.wave.flat, strength, band);
    else if (prev <= 0) c.physics.radialImpulse(w.center, radius * 1.35, strength);

    if (w.feelAt >= 0 && front >= w.feelAt) this.smack(w, w.feel);

    if (front >= w.reach) {
      w.live = false;
      w.struck.clear();
      this.active--;
    }
  }

  /** The wall reaches the player: the thump in the chest. */
  private smack(w: Wave, closeness: number): void {
    w.feelAt = -1;
    if (closeness <= 0) return;
    const c = this.ctx;
    const def = w.def;
    this.feel.shake((w.spec.shake ?? def.shake) * closeness);
    if (def.fovPunch > 0 && closeness > 0.05) c.camera.fovPunch(def.fovPunch * closeness, 0.16);
    c.render.post.chromatic?.(0.02 * closeness, 0.2);
    c.render.post.radialBlur?.(0.09 * closeness, 0.16);
    const sounds = w.wave.arrive;
    if (!sounds) return;
    const o = this.playOpts;
    for (let i = 0; i < sounds.length; i++) {
      const s = sounds[i]!;
      o.position = undefined;
      o.volume = (s.volume ?? 1) * clamp(0.35 + 0.65 * closeness);
      o.pitch = s.pitch ?? 1;
      o.pitchJitter = s.pitchJitter ?? 0;
      c.audio.play(s.id, o);
    }
  }

  reset(): void {
    for (let i = 0; i < this.waves.length; i++) {
      this.waves[i]!.live = false;
      this.waves[i]!.struck.clear();
    }
    this.active = 0;
  }
}
