/**
 * TIAMAT as other players see him: one presentation path shared by the machine that runs him and the ones that only draw him.
 *
 * - `TIAMAT_ACTIONS` / `TIAMAT_CLAW_ACTIONS`: append-only number tables for his controller actions and his model poses. The
 *   pose stream (net/world/tiamatWire.ts) carries the numbers. A new action is one more row at the end of the list.
 * - `TiamatTap`: the controller's `ctx`, with its effects, sounds, light flashes, the howitzer's rounds and camera shakes
 *   written down as they happen (`on` is set only on a co-op host with guests; alone the tap only passes calls through and
 *   behaves exactly as the plain `ctx`). Each recorded call is one row of `OPS`, the registry every effect plugs into: a
 *   future move needs nothing here unless it draws with a new kind of call.
 * - `TiamatOpPlayer`: plays those rows back on a guest, with the same effects, sounds and recipes the host drew.
 *
 * What is not a call (his body, the beam columns, the palm orbs, a car held in his claw) is carried by the pose and by
 * the presenter's cues (`TiamatPresenter`), and drawn by the guest's puppet (puppet.ts).
 */
import * as THREE from 'three';
import type { AudioSystem, Ctx, LoopHandle, LoopOptions, PlayOptions } from '../../core/contracts';
import type { Wreck } from '../../enemies/vehicles/wreck';
import type { TiamatClawAction } from './model';
import type { TiamatAction } from './controller';

/** Controller actions by wire number. Append only. */
export const TIAMAT_ACTIONS: readonly TiamatAction[] = [
  'none', 'vulcan_windup', 'vulcan_fire', 'eyebeam_charge', 'eyebeam_fire', 'howitzer_aim', 'howitzer_fire',
  'howitzer_barrage_windup', 'howitzer_barrage_fire', 'palm_charge', 'palm_blast_release', 'leap_windup', 'leap_air',
  'leap_slam', 'grab_hold', 'throw_release', 'jugg_rip_lift', 'jugg_rip_tear', 'melee_windup', 'melee_sweep',
  'shield_charge_windup', 'shield_charge', 'shield_bash', 'car_fetch', 'car_pickup', 'car_hold', 'car_throw_release',
  'rocket_catch', 'rocket_return', 'idle_walk', 'idle_sit', 'idle_kick', 'idle_clean', 'taunt_chestbeat', 'taunt_beckon',
  'taunt_flex',
];

/** Model poses (`TiamatPoseInput.clawAction`) by wire number. Append only. */
export const TIAMAT_CLAW_ACTIONS: readonly TiamatClawAction[] = [
  'idle', 'windup', 'sweep', 'grab_hold', 'throw_release', 'jugg_rip_lift', 'jugg_rip_tear', 'roar', 'vulcan_windup',
  'vulcan_fire', 'howitzer_aim', 'howitzer_fire', 'howitzer_barrage_windup', 'howitzer_barrage_fire', 'leap_windup',
  'leap_air', 'leap_slam', 'palm_charge', 'palm_blast_release', 'taunt_chestbeat', 'taunt_beckon', 'taunt_flex',
  'shield_charge_windup', 'shield_charge', 'shield_bash', 'car_pickup', 'car_hold', 'car_throw_release', 'rocket_catch',
  'rocket_return', 'jet_swat', 'idle_sit', 'idle_kick', 'idle_clean',
];

const ACTION_INDEX = new Map<string, number>(TIAMAT_ACTIONS.map((a, i) => [a, i]));
const CLAW_INDEX = new Map<string, number>(TIAMAT_CLAW_ACTIONS.map((a, i) => [a, i]));
export const tiamatActionId = (action: TiamatAction): number => ACTION_INDEX.get(action) ?? 0;
export const tiamatClawId = (action: TiamatClawAction): number => CLAW_INDEX.get(action) ?? 0;

/**
 * What the machine running him tells the presenter beside the recorded calls: the things a guest must fly or hold itself.
 * Set on the controller (`presenter`) by net/world/tiamat.ts on a co-op host; null alone, so none of it costs anything.
 */
export interface TiamatPresenter {
  /** He deployed (or redeployed at full health), was recalled, or his chassis was destroyed. */
  lifecycle(kind: 'deploy' | 'recall' | 'defeat', silent: boolean): void;
  /** A palm orb left his hand (`slot` is its pool index): straight flight at `velocity`. */
  orb(slot: number, origin: THREE.Vector3, velocity: THREE.Vector3, charged: boolean): void;
  /** That orb went off (or was cleared) at `at`. */
  orbEnd(slot: number, at: THREE.Vector3): void;
  /** He took hold of this wreck (a car, truck or tank he is about to throw); it rides his claw until `launch` or `drop`. */
  carry(wreck: Wreck, halfHeight: number): void;
  /** He threw it: it left his claw from where it is at `velocity`. */
  launch(wreck: Wreck, velocity: THREE.Vector3): void;
  /** He let go of it without a throw (cancelled, recalled, killed). */
  drop(wreck: Wreck, velocity: THREE.Vector3): void;
  /** He caught or blocked another player's rocket (the host's copy of it, `tag`): every screen retires that rocket. */
  rocketTaken(tag: number, at: THREE.Vector3): void;
}

/**
 * Told of every TIAMAT as it is built (controller.ts constructor), before he can deploy: a co-op host attaches to him then,
 * so even the first deploy's entrance is recorded. Set by net/world/tiamat.ts on a host; null otherwise.
 */
export const tiamatBuilt: { hook: ((ally: unknown) => void) | null } = { hook: null };

// ---- The registry of recorded calls ---------------------------------------------------------------------------------

/**
 * Effects (`ctx.fx`) by number. A method missing here still travels, by name. Append only: the number is on the wire.
 * `attachEmitter`, `lensBlood` and `clear` are never recorded (an emitter follows a local object; the others are this
 * screen's own).
 */
const FX_METHODS = [
  'sparks', 'ring', 'smoke', 'embers', 'tracer', 'explosion', 'arc', 'vaporRing', 'beam', 'heatShimmer', 'impact', 'inhale',
  'muzzleFlash', 'shellCasing', 'bloodJet', 'dust', 'slam', 'chips', 'bloodMist', 'bloodHit', 'bloodPuff', 'bloodSpray',
  'gibBurst', 'headBurst', 'wallSparks', 'jet', 'flame', 'dragonBreath', 'frostShatter', 'pickupSparkle', 'spawnIn',
] as const;
const FX_CODE = new Map<string, number>(FX_METHODS.map((m, i) => [m, i]));
const FX_SKIP = new Set(['attachEmitter', 'lensBlood', 'clear', 'warm', 'init', 'update', 'dispose']);
/** Which argument of an effect is a particle count (clamped when played back). */
const COUNT_ARG: Readonly<Record<string, number>> = { sparks: 2, embers: 1, chips: 2, inhale: 2, jet: 2 };

/** Op codes past the effects. */
export const OP = {
  /** An effect named by text (not in `FX_METHODS`): [OP.fxNamed, name, ...args]. */
  fxNamed: 90,
  /** `render.lights.flash`: [code, at, colour, intensity, radius, seconds]. */
  flash: 100,
  /** `audio.play`: [code, id, options]. */
  play: 101,
  playOneOf: 102,
  layer: 103,
  /** A looped sound: [code, loop number, id, options] / [code, n, volume, seconds] / ... / [code, n, seconds]. */
  loopStart: 110,
  loopVolume: 111,
  loopPitch: 112,
  loopPlace: 113,
  loopStop: 114,
  /** A camera shake felt by whoever stands near: [code, at, radius, peak, falloff 0/1]. */
  shake: 120,
  /** A gun kicking on his rig: [code, kind (see `KICKS`), amount]. */
  kick: 121,
  /** The howitzer's rounds (progression/callins/ac130Rounds.ts): `fire` and `flash`. */
  roundFire: 130,
  roundFlash: 131,
} as const;

export const KICKS = ['howitzer', 'howitzerRecoil', 'vulcan', 'palm'] as const;
export type TiamatKick = (typeof KICKS)[number];

/** Seconds between two recorded moves of one loop: a loop following him is moved here by the guest itself in between. */
const LOOP_PLACE_GAP = 0.2;
/** Seconds between two recorded volume or pitch changes of one loop. */
const LOOP_TUNE_GAP = 0.1;
/** Ops a frame, at most (a flood from a bug must not choke the lane). */
const OPS_PER_FRAME = 64;

const round2 = (x: number): number => Math.round(x * 100) / 100;
const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** One argument of a recorded call, in a form that crosses the wire and reads back the same. */
function enc(value: unknown): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? round3(value) : value > 0 ? 1e12 : value < 0 ? -1e12 : 0;
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    if (value.length === 7 && value.charCodeAt(0) === 35) {
      const n = parseInt(value.slice(1), 16);
      if (Number.isFinite(n)) return n;
    }
    return value.length > 48 ? value.slice(0, 48) : value;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object') {
    const v = value as { isVector3?: boolean; isColor?: boolean; x: number; y: number; z: number; getHex?: () => number };
    if (v.isVector3) return [round2(v.x), round2(v.y), round2(v.z)];
    if (v.isColor && v.getHex) return v.getHex();
  }
  return null;
}

function encPlay(o: PlayOptions | undefined): unknown[] {
  if (!o) return [];
  const out = [enc(o.position), enc(o.volume), enc(o.pitch), enc(o.pitchJitter), o.unaffectedByTime ? 1 : null, enc(o.offset), enc(o.delay), enc(o.duration)];
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

function encLoop(o: LoopOptions | undefined): unknown[] {
  if (!o) return [];
  const out = [enc(o.position), enc(o.volume), enc(o.pitch), enc(o.fadeIn), o.unaffectedByTime ? 1 : null, o.doppler ? 1 : null];
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const vecOf = (x: unknown): THREE.Vector3 | undefined =>
  Array.isArray(x) && x.length === 3 && finite(x[0]) && finite(x[1]) && finite(x[2]) && Math.abs(x[0]) < 1e5 && Math.abs(x[1]) < 1e5 && Math.abs(x[2]) < 1e5
    ? new THREE.Vector3(x[0], x[1], x[2]) : undefined;
const numOf = (x: unknown): number | undefined => (finite(x) ? (Math.abs(x) >= 1e12 ? Math.sign(x) * Infinity : x) : undefined);

function decPlay(a: unknown): PlayOptions | undefined {
  if (!Array.isArray(a)) return undefined;
  const o: PlayOptions = {};
  const p = vecOf(a[0]); if (p) o.position = p;
  const v = numOf(a[1]); if (v !== undefined) o.volume = Math.max(0, Math.min(4, v));
  const pitch = numOf(a[2]); if (pitch !== undefined) o.pitch = Math.max(0.05, Math.min(8, pitch));
  const j = numOf(a[3]); if (j !== undefined) o.pitchJitter = Math.max(0, Math.min(2, j));
  if (a[4] === 1) o.unaffectedByTime = true;
  const off = numOf(a[5]); if (off !== undefined) o.offset = Math.max(0, Math.min(60, off));
  const d = numOf(a[6]); if (d !== undefined) o.delay = Math.max(0, Math.min(10, d));
  const dur = numOf(a[7]); if (dur !== undefined) o.duration = Math.max(0, Math.min(60, dur));
  return o;
}

function decLoop(a: unknown): LoopOptions | undefined {
  if (!Array.isArray(a)) return undefined;
  const o: LoopOptions = {};
  const p = vecOf(a[0]); if (p) o.position = p;
  const v = numOf(a[1]); if (v !== undefined) o.volume = Math.max(0, Math.min(4, v));
  const pitch = numOf(a[2]); if (pitch !== undefined) o.pitch = Math.max(0.05, Math.min(8, pitch));
  const f = numOf(a[3]); if (f !== undefined) o.fadeIn = Math.max(0, Math.min(10, f));
  if (a[4] === 1) o.unaffectedByTime = true;
  if (a[5] === 1) o.doppler = true;
  return o;
}

const isText = (x: unknown, most = 48): x is string => typeof x === 'string' && x.length > 0 && x.length <= most;

/** One generic argument back: a vector, a number (a colour is a number), a word, or nothing. */
function dec(x: unknown): unknown {
  if (Array.isArray(x)) return vecOf(x);
  if (finite(x)) return numOf(x);
  if (typeof x === 'string' && x.length <= 48) return x;
  return undefined;
}

// ---- The tap (the machine that runs him) --------------------------------------------------------------------------

interface TappedLoop { readonly n: number; readonly id: string; readonly options: unknown[]; placedAt: number; readonly place: THREE.Vector3; alive: boolean; tunedAt: number }

/** A loop handle that writes down what is done with it, and does it. */
class RecordedLoop implements LoopHandle {
  constructor(private readonly tap: TiamatTap, private readonly real: LoopHandle, readonly entry: TappedLoop) {}
  get alive(): boolean { return this.real.alive; }
  setVolume(volume: number, seconds?: number): void { this.tap.loopOp(this.entry, OP.loopVolume, volume, seconds); this.real.setVolume(volume, seconds); }
  setPitch(pitch: number, seconds?: number): void { this.tap.loopOp(this.entry, OP.loopPitch, pitch, seconds); this.real.setPitch(pitch, seconds); }
  setPosition(position: THREE.Vector3): void { this.tap.loopPlace(this.entry, position); this.real.setPosition(position); }
  stop(seconds?: number): void { this.tap.loopOp(this.entry, OP.loopStop, seconds); this.entry.alive = false; this.tap.loops.delete(this.entry.n); this.real.stop(seconds); }
}

/**
 * The controller's `ctx`. Every effect, sound, light flash and round he makes goes through it; while `on`, each is also
 * written down (`take`), to be played on the other players' screens. Off (alone, or no guests), it only passes calls on.
 */
export class TiamatTap {
  /** True while what he does is recorded for other players (net/world/tiamat.ts sets it on a co-op host). */
  on = false;
  readonly ctx: Ctx;
  /** Loops started while recording that are still going, by number: a player who arrives late is told of them. */
  readonly loops = new Map<number, TappedLoop>();
  private ops: unknown[][] = [];
  private muted = 0;
  private thinEvery = 0;
  private thinCount = 0;
  private loopSerial = 0;
  /** Calls recorded since the tap was made, by kind of op, for the proofs and the tests. */
  readonly counts = { ops: 0, dropped: 0, muted: 0 };

  constructor(readonly raw: Ctx) {
    const tapped = Object.create(raw) as Ctx;
    tapped.fx = this.proxy(raw, 'fx', (name, args) => this.fxCall(name, args));
    tapped.audio = this.audioProxy(raw);
    tapped.render = this.renderProxy(raw);
    this.ctx = tapped;
  }

  /** Nothing in `run` is recorded: what a guest draws for itself from the pose (beam charge glow, palm orb trails). */
  muteWhile(run: () => void): void {
    this.muted++;
    try { run(); } finally { this.muted--; }
  }

  /** Begin/end a stretch that is not recorded (no closure, for per-frame code). Always paired. */
  mute(): void { this.muted++; }
  unmute(): void { if (this.muted > 0) this.muted--; }

  /** Begin/end a stretch where only one recorded call in `every` is kept (smoke trails behind things in flight). */
  thin(every: number): void { this.thinEvery = every; }
  unthin(): void { this.thinEvery = 0; }

  /** The rows recorded since the last take, or null. */
  take(): unknown[][] | null {
    if (this.ops.length === 0) return null;
    const out = this.ops;
    this.ops = [];
    return out;
  }

  /** Throws away what is recorded and forgets the loops (a new deploy, a session that ended). */
  reset(): void {
    this.ops = [];
    this.loops.clear();
  }

  /** A camera shake around `at`: felt here as before, and recorded so every other player feels it by their own distance. */
  shake(at: THREE.Vector3, radius: number, peak: number, falloff: boolean): void {
    const player = this.raw.player;
    if (player?.position) {
      const d = player.position.distanceTo(at);
      if (d < radius) this.raw.camera?.addTrauma?.(falloff ? (1 - d / radius) * peak : peak);
    }
    this.push([OP.shake, enc(at), enc(radius), enc(peak), falloff ? 1 : 0]);
  }

  /** A gun kicking on his rig: recorded, so the guest's model kicks too. The caller kicks its own model. */
  kick(kind: TiamatKick, amount: number): void {
    this.push([OP.kick, KICKS.indexOf(kind), enc(amount)]);
  }

  /** Wraps the howitzer's rounds so each `fire` and `flash` is recorded; everything else on them passes through. */
  recordRounds<T extends object>(rounds: T): T {
    const self = this;
    const fire = (rounds as unknown as { fire?: (...args: unknown[]) => void }).fire;
    const flash = (rounds as unknown as { flash?: (...args: unknown[]) => void }).flash;
    return new Proxy(rounds, {
      get(target, prop) {
        if (prop === 'fire' && fire) return (...args: unknown[]) => { self.push([OP.roundFire, ...args.map(enc)]); return fire.apply(target, args); };
        if (prop === 'flash' && flash) return (...args: unknown[]) => { self.push([OP.roundFlash, ...args.map(enc)]); return flash.apply(target, args); };
        const value = Reflect.get(target, prop, target) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
      set(target, prop, value) { return Reflect.set(target, prop, value, target); },
    });
  }

  push(op: unknown[]): void {
    if (!this.on) return;
    if (this.muted > 0) { this.counts.muted++; return; }
    if (this.thinEvery > 1 && (this.thinCount++ % this.thinEvery) !== 0) return;
    if (this.ops.length >= OPS_PER_FRAME) { this.counts.dropped++; return; }
    this.counts.ops++;
    this.ops.push(op);
  }

  loopOp(entry: TappedLoop, code: number, a?: number, b?: number): void {
    if (!entry.alive) return;
    // Loop changes are never thinned or muted away: a stop that is lost leaves a sound going on another screen.
    if (!this.on) return;
    // A pitch or volume swept every frame (a beam's charge) is told ten times a second: the sound follows close enough.
    if (code !== OP.loopStop) {
      const now = this.raw.time?.elapsed ?? 0;
      if (now - entry.tunedAt < LOOP_TUNE_GAP) return;
      entry.tunedAt = now;
    }
    const op = code === OP.loopStop ? [code, entry.n, enc(a)] : [code, entry.n, enc(a), enc(b)];
    if (this.ops.length < OPS_PER_FRAME * 2) this.ops.push(op);
  }

  loopPlace(entry: TappedLoop, at: THREE.Vector3): void {
    if (!this.on || !entry.alive) return;
    const now = this.raw.time?.elapsed ?? 0;
    if (now - entry.placedAt < LOOP_PLACE_GAP || entry.place.distanceToSquared(at) < 0.25) return;
    entry.placedAt = now;
    entry.place.copy(at);
    this.push([OP.loopPlace, entry.n, enc(at)]);
  }

  /** The rows that start every loop still going: for a player who arrives while one plays. */
  liveLoopRows(): unknown[][] {
    const rows: unknown[][] = [];
    for (const l of this.loops.values()) if (l.alive) rows.push([OP.loopStart, l.n, l.id, l.options]);
    return rows;
  }

  private fxCall(name: string, args: unknown[]): void {
    if (FX_SKIP.has(name)) return;
    const code = FX_CODE.get(name);
    const row: unknown[] = code === undefined ? [OP.fxNamed, name] : [code];
    if (name === 'explosion') {
      const o = args[1] as { radius?: number; kind?: string; scale?: number; normal?: THREE.Vector3 } | undefined;
      row.push(enc(args[0]), [enc(o?.radius), enc(o?.kind), enc(o?.scale), enc(o?.normal)]);
    } else {
      for (let i = 0; i < args.length; i++) row.push(enc(args[i]));
    }
    this.push(row);
  }

  /** A proxy over `raw[key]` whose every method is recorded through `record` before it runs. Cached per name. */
  private proxy<T extends object>(raw: Ctx, key: 'fx', record: (name: string, args: unknown[]) => void): T {
    const cache = new Map<string, (...args: unknown[]) => unknown>();
    const target = raw[key] as unknown as Record<string, unknown>;
    return new Proxy(target, {
      get: (t, prop) => {
        const value = Reflect.get(t, prop, t) as unknown;
        if (typeof prop !== 'string' || typeof value !== 'function') return value;
        let wrapped = cache.get(prop);
        if (!wrapped) {
          wrapped = (...args: unknown[]) => {
            if (this.on) record(prop, args);
            const fn = (t as Record<string, unknown>)[prop];
            return typeof fn === 'function' ? (fn as (...a: unknown[]) => unknown).apply(t, args) : undefined;
          };
          cache.set(prop, wrapped);
        }
        return wrapped;
      },
    }) as unknown as T;
  }

  private audioProxy(raw: Ctx): AudioSystem {
    const target = raw.audio as unknown as Record<string, unknown>;
    if (!target) return target as unknown as AudioSystem;
    const cache = new Map<string, (...args: unknown[]) => unknown>();
    return new Proxy(target, {
      get: (t, prop) => {
        const value = Reflect.get(t, prop, t) as unknown;
        if (typeof prop !== 'string' || typeof value !== 'function') return value;
        let wrapped = cache.get(prop);
        if (!wrapped) {
          wrapped = (...args: unknown[]) => {
            const fn = (t as Record<string, unknown>)[prop] as ((...a: unknown[]) => unknown) | undefined;
            if (typeof fn !== 'function') return undefined;
            if (!this.on || this.muted > 0) {
              if (this.on) this.counts.muted++;
              return fn.apply(t, args);
            }
            if (prop === 'startLoop') {
              const handle = fn.apply(t, args) as LoopHandle;
              if (!handle || !isText(args[0], 64)) return handle;
              const entry: TappedLoop = { n: ++this.loopSerial, id: args[0], options: encLoop(args[1] as LoopOptions | undefined), placedAt: 0, place: new THREE.Vector3(), alive: true, tunedAt: -Infinity };
              this.loops.set(entry.n, entry);
              if (this.ops.length < OPS_PER_FRAME * 2) this.ops.push([OP.loopStart, entry.n, entry.id, entry.options]);
              return new RecordedLoop(this, handle, entry);
            }
            if (prop === 'play' && isText(args[0], 64)) this.push([OP.play, args[0], encPlay(args[1] as PlayOptions | undefined)]);
            else if (prop === 'playOneOf' && Array.isArray(args[0])) this.push([OP.playOneOf, (args[0] as unknown[]).filter(s => isText(s, 64)).slice(0, 8), encPlay(args[1] as PlayOptions | undefined)]);
            else if (prop === 'layer' && Array.isArray(args[0])) {
              const layers = (args[0] as { id?: unknown; volume?: number; pitch?: number; offset?: number; delay?: number; duration?: number }[])
                .slice(0, 8).filter(l => isText(l?.id, 64)).map(l => [l.id, enc(l.volume), enc(l.pitch), enc(l.offset), enc(l.delay), enc(l.duration)]);
              this.push([OP.layer, layers, encPlay(args[1] as PlayOptions | undefined)]);
            }
            return fn.apply(t, args);
          };
          cache.set(prop, wrapped);
        }
        return wrapped;
      },
    }) as unknown as AudioSystem;
  }

  private renderProxy(raw: Ctx): Ctx['render'] {
    const render = raw.render as unknown as Record<string, unknown> | undefined;
    if (!render) return raw.render;
    const self = this;
    let lights: unknown = null;
    let lightsTarget: unknown = null;
    return new Proxy(render, {
      get(t, prop) {
        const value = Reflect.get(t, prop, t) as unknown;
        if (prop !== 'lights' || !value || typeof value !== 'object') return value;
        if (lightsTarget !== value) {
          lightsTarget = value;
          const real = value as Record<string, unknown>;
          lights = new Proxy(real, {
            get(lt, lp) {
              const fn = Reflect.get(lt, lp, lt) as unknown;
              if (lp !== 'flash' || typeof fn !== 'function') return typeof fn === 'function' ? (fn as (...a: unknown[]) => unknown).bind(lt) : fn;
              return (...args: unknown[]) => {
                if (self.on) self.push([OP.flash, ...args.slice(0, 5).map(enc)]);
                return (fn as (...a: unknown[]) => unknown).apply(lt, args);
              };
            },
          });
        }
        return lights;
      },
    }) as unknown as Ctx['render'];
  }
}

// ---- The player (a guest) ------------------------------------------------------------------------------------------

/** What a guest's puppet does for the rows that are not plain effects. */
export interface TiamatOpHost {
  kick(kind: TiamatKick, amount: number): void;
  roundFire(kind: string, from: THREE.Vector3, aim: THREE.Vector3, seconds: number, gravity: number, armRange: number): void;
  roundFlash(at: THREE.Vector3, size: number, seconds: number, minPx: number, r: number, g: number, b: number): void;
}

/** Ops a frame a guest will play at most. */
const PLAY_MOST = 160;
/** A loop with no word for this long is stopped here: the host's stop may have been lost with the host. */
const LOOP_STALE = 15;

/** Plays recorded rows with this screen's own effects, sounds and lights, mixed for where this player stands. */
export class TiamatOpPlayer {
  /** Rows played and refused (bad shape), for the proofs. */
  readonly counts = { played: 0, refused: 0, loops: 0, shakes: 0 };
  private readonly loops = new Map<number, { handle: LoopHandle; at: number }>();

  constructor(private readonly ctx: Ctx, private readonly host: TiamatOpHost) {}

  /** Loops going now, for the proofs. */
  get liveLoops(): number { return this.loops.size; }

  play(rows: unknown, clock: number): void {
    if (!Array.isArray(rows)) return;
    const n = Math.min(rows.length, PLAY_MOST);
    for (let i = 0; i < n; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || !finite(row[0])) { this.counts.refused++; continue; }
      try {
        if (this.one(row, clock)) this.counts.played++;
        else this.counts.refused++;
      } catch {
        this.counts.refused++;
      }
    }
  }

  /** Stops every loop (recall, death, a new generation, the session ending) or only those gone quiet. */
  stopLoops(clock = Infinity, all = true): void {
    for (const [n, l] of this.loops) {
      if (all || clock - l.at > LOOP_STALE) {
        try { l.handle.stop(0.15); } catch { /* already gone */ }
        this.loops.delete(n);
      }
    }
  }

  private one(row: unknown[], clock: number): boolean {
    const code = row[0] as number;
    const { ctx } = this;
    if (code < FX_METHODS.length || code === OP.fxNamed) {
      const name = code === OP.fxNamed ? row[1] : FX_METHODS[code];
      if (!isText(name, 32) || FX_SKIP.has(name)) return false;
      const fn = (ctx.fx as unknown as Record<string, unknown>)[name];
      if (typeof fn !== 'function') return false;
      const from = code === OP.fxNamed ? 2 : 1;
      if (name === 'explosion') {
        const at = vecOf(row[from]);
        const o = row[from + 1];
        if (!at || !Array.isArray(o)) return false;
        const radius = numOf(o[0]);
        if (radius === undefined || radius <= 0 || radius > 200) return false;
        const opts: { radius: number; kind?: string; scale?: number; normal?: THREE.Vector3 } = { radius };
        if (isText(o[1], 24)) opts.kind = o[1];
        const scale = numOf(o[2]); if (scale !== undefined) opts.scale = Math.max(0.05, Math.min(10, scale));
        const normal = vecOf(o[3]); if (normal) opts.normal = normal;
        (fn as (...a: unknown[]) => void).call(ctx.fx, at, opts);
        return true;
      }
      const args: unknown[] = [];
      for (let i = from; i < row.length && i < from + 8; i++) {
        let a = dec(row[i]);
        // A number past a colour's is no real argument.
        if (typeof a === 'number' && Math.abs(a) > 0xffffff) a = undefined;
        args.push(a);
      }
      // Particle counts stay what a real call would ask for.
      const count = COUNT_ARG[name];
      if (count !== undefined && typeof args[count] === 'number') args[count] = Math.max(0, Math.min(200, args[count] as number));
      if (!(args[0] instanceof THREE.Vector3)) return false;
      (fn as (...a: unknown[]) => void).apply(ctx.fx, args);
      return true;
    }
    switch (code) {
      case OP.flash: {
        const at = vecOf(row[1]);
        const color = numOf(row[2]), intensity = numOf(row[3]), radius = numOf(row[4]), seconds = numOf(row[5]);
        if (!at || color === undefined || intensity === undefined || radius === undefined || seconds === undefined) return false;
        ctx.render?.lights?.flash?.(at, color, Math.min(200, intensity), Math.min(300, radius), Math.min(5, Math.max(0, seconds)));
        return true;
      }
      case OP.play: {
        if (!isText(row[1], 64)) return false;
        ctx.audio?.play?.(row[1], decPlay(row[2]));
        return true;
      }
      case OP.playOneOf: {
        const ids = Array.isArray(row[1]) ? (row[1] as unknown[]).filter((s): s is string => isText(s, 64)) : [];
        if (ids.length === 0) return false;
        ctx.audio?.playOneOf?.(ids, decPlay(row[2]));
        return true;
      }
      case OP.layer: {
        if (!Array.isArray(row[1])) return false;
        const layers = (row[1] as unknown[]).slice(0, 8).filter((l): l is unknown[] => Array.isArray(l) && isText(l[0], 64)).map(l => {
          const layer: { id: string; volume?: number; pitch?: number; offset?: number; delay?: number; duration?: number } = { id: l[0] as string };
          const v = numOf(l[1]); if (v !== undefined) layer.volume = v;
          const p = numOf(l[2]); if (p !== undefined) layer.pitch = p;
          const o = numOf(l[3]); if (o !== undefined) layer.offset = o;
          const d = numOf(l[4]); if (d !== undefined) layer.delay = d;
          const u = numOf(l[5]); if (u !== undefined) layer.duration = u;
          return layer;
        });
        if (layers.length === 0) return false;
        ctx.audio?.layer?.(layers, decPlay(row[2]));
        return true;
      }
      case OP.loopStart: {
        const n = row[1];
        if (!Number.isSafeInteger(n) || !isText(row[2], 64)) return false;
        const old = this.loops.get(n as number);
        if (old) { try { old.handle.stop(0.05); } catch { /* gone */ } }
        const handle = ctx.audio?.startLoop?.(row[2], decLoop(row[3]));
        if (!handle) return false;
        this.loops.set(n as number, { handle, at: clock });
        this.counts.loops++;
        return true;
      }
      case OP.loopVolume:
      case OP.loopPitch:
      case OP.loopPlace:
      case OP.loopStop: {
        const l = this.loops.get(row[1] as number);
        if (!l) return true; // a loop that started before this player arrived, or already stopped: nothing to do
        l.at = clock;
        if (code === OP.loopStop) {
          const s = numOf(row[2]);
          l.handle.stop(s === undefined ? undefined : Math.max(0, Math.min(5, s)));
          this.loops.delete(row[1] as number);
        } else if (code === OP.loopPlace) {
          const at = vecOf(row[2]);
          if (at) l.handle.setPosition(at);
        } else {
          const v = numOf(row[2]), s = numOf(row[3]);
          if (v === undefined) return false;
          const secs = s === undefined ? undefined : Math.max(0, Math.min(5, s));
          if (code === OP.loopVolume) l.handle.setVolume(Math.max(0, Math.min(4, v)), secs);
          else l.handle.setPitch(Math.max(0.05, Math.min(8, v)), secs);
        }
        return true;
      }
      case OP.shake: {
        const at = vecOf(row[1]);
        const radius = numOf(row[2]), peak = numOf(row[3]);
        if (!at || radius === undefined || peak === undefined || radius <= 0) return false;
        const me = ctx.player?.position;
        if (me && ctx.player.alive !== false) {
          const d = me.distanceTo(at);
          if (d < radius) {
            ctx.camera?.addTrauma?.(Math.min(1, (row[4] === 1 ? 1 - d / radius : 1) * Math.max(0, peak)));
            this.counts.shakes++;
          }
        }
        return true;
      }
      case OP.kick: {
        const kind = KICKS[row[1] as number];
        const amount = numOf(row[2]);
        if (!kind || amount === undefined) return false;
        this.host.kick(kind, Math.max(0, Math.min(3, amount)));
        return true;
      }
      case OP.roundFire: {
        const from = vecOf(row[2]), aim = vecOf(row[3]);
        const seconds = numOf(row[4]), gravity = numOf(row[5]), arm = numOf(row[6]);
        if (!isText(row[1], 16) || !from || !aim || seconds === undefined || seconds <= 0 || seconds > 30 || gravity === undefined) return false;
        this.host.roundFire(row[1], from, aim, seconds, gravity, arm ?? Infinity);
        return true;
      }
      case OP.roundFlash: {
        const at = vecOf(row[1]);
        const nums = [numOf(row[2]), numOf(row[3]), numOf(row[4]), numOf(row[5]), numOf(row[6]), numOf(row[7])];
        if (!at || nums.some(x => x === undefined)) return false;
        const [size, seconds, minPx, r, g, b] = nums as number[];
        this.host.roundFlash(at, Math.min(50, size!), Math.min(3, seconds!), Math.min(64, minPx!), r!, g!, b!);
        return true;
      }
      default:
        return false;
    }
  }
}

// ---- The pose (one record of what he looks like now) ---------------------------------------------------------------

/** Flag bits of `TiamatPoseState.flags`. */
export const POSE_FLAG = {
  charging: 1 << 0,
  grounded: 1 << 1,
  palmAim: 1 << 2,
  heldRocket: 1 << 3,
  talkLook: 1 << 4,
  aim: 1 << 5,
  throwDir: 1 << 6,
  beams: 1 << 7,
  shield: 1 << 8,
  rage: 1 << 9,
  beamCharge: 1 << 10,
  beamFire: 1 << 11,
  alive: 1 << 12,
  /** The beam's far end stopped on a wall (the end bloom shows). */
  beamWall: 1 << 13,
} as const;

/** The model's continuous 0..1 inputs, in wire order (one byte each). */
export const POSE_UNITS = [
  'vulcanSpinRate', 'clawGrip', 'jawOpen', 'eyeRage', 'hitFlash', 'palmShotPhase', 'palmChargeLevel', 'howitzerDeploy',
  'damageFlinch', 'exhaustBoost', 'pivoting', 'shieldDeploy', 'shieldHeat', 'shieldGuard', 'shieldImpact', 'rageLevel',
] as const;
/** The model's angles, in wire order (radians). */
export const POSE_ANGLES = ['headYaw', 'headPitch', 'howitzerYaw', 'howitzerPitch', 'vulcanYaw', 'vulcanPitch'] as const;

/** Everything a guest needs to draw him for one moment. Filled by `TiamatAlly.fillPose`, carried by net/world/tiamatWire.ts. */
export interface TiamatPoseState {
  x: number; y: number; z: number; yaw: number;
  vx: number; vy: number; vz: number;
  speed: number;
  flags: number;
  action: number;
  claw: number;
  clawPhase: number;
  /** Seconds into the current action. */
  actionClock: number;
  hp: number;
  maxHp: number;
  shield: number;
  /** Beam charge (charging) or progress (firing), 0..1. */
  beam: number;
  readonly units: Float32Array;
  readonly angles: Float32Array;
  readonly aim: THREE.Vector3;
  readonly throwDir: THREE.Vector3;
  readonly beamL: THREE.Vector3;
  readonly beamR: THREE.Vector3;
}

export function createPoseState(): TiamatPoseState {
  return {
    x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, speed: 0, flags: 0, action: 0, claw: 0, clawPhase: 0, actionClock: 0,
    hp: 0, maxHp: 1, shield: 0, beam: 0,
    units: new Float32Array(POSE_UNITS.length), angles: new Float32Array(POSE_ANGLES.length),
    aim: new THREE.Vector3(), throwDir: new THREE.Vector3(), beamL: new THREE.Vector3(), beamR: new THREE.Vector3(),
  };
}

export function copyPoseState(from: TiamatPoseState, to: TiamatPoseState): TiamatPoseState {
  to.x = from.x; to.y = from.y; to.z = from.z; to.yaw = from.yaw; to.vx = from.vx; to.vy = from.vy; to.vz = from.vz;
  to.speed = from.speed; to.flags = from.flags; to.action = from.action; to.claw = from.claw; to.clawPhase = from.clawPhase;
  to.actionClock = from.actionClock; to.hp = from.hp; to.maxHp = from.maxHp; to.shield = from.shield; to.beam = from.beam;
  to.units.set(from.units); to.angles.set(from.angles);
  to.aim.copy(from.aim); to.throwDir.copy(from.throwDir); to.beamL.copy(from.beamL); to.beamR.copy(from.beamR);
  return to;
}
