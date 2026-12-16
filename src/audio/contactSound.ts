import { Vector3 } from 'three';
import type { AudioPlayHandle, AudioSystem, Ctx, DamageInfo, GameEvents, PlayOptions } from '../core/contracts';
import type { DamageResult, EnemyInstance } from '../core/gameplay';
import { DevFlags } from '../core/devflags';
import { damageFamily, Family } from '../gore/damageFamily';

/** Measured from the bank's silence trim. The seven takes peak 17–179 ms in. Leave
 * about 30 ms of each attack, including the entire attack of the shortest one.
 * Keep these in catalogue order. A partial pack plays from the beginning. */
const LEAD = [0.045, 0.032, 0.086, 0.148, 0, 0.032, 0.094];
const CLOSE = 11;
const MIDDLE = 24;
const REST = 0.42;
const DROP_RADIUS = 4;

interface Cut {
  gain: number;
  offset: number;
  duration: number;
  delay: number;
}

/**
 * One local impact in focus. Combat plays the material immediately after enemy:hit,
 * before Reactions lands its held layers. Edit the actual selected take there so
 * even a packet of pellets keeps its old start order and number of random draws.
 * Only the last contact can leave one quiet, moving sound when firing stops.
 */
export class ContactSound {
  private readonly point = new Vector3();
  private readonly cut: Cut = { gain: 1, offset: 0, duration: 0, delay: 0 };
  private frame = -1;
  private gear = false;
  private heavy = false;
  private spread = false;
  private run = 0;
  private weight = 0;
  private executing = false;
  private dropUntil = -Infinity;
  private nextDrop = -Infinity;
  private nextSplash = -Infinity;

  private readonly at = new Vector3();
  private readonly anchor = new Vector3();
  private readonly opts: PlayOptions = { position: this.at, pitchJitter: 0, dry: true };
  private owner: EnemyInstance | null = null;
  private uid = -1;
  private due = 0;
  private last = -Infinity;
  private voice: AudioPlayHandle | null = null;
  private serial = 0;

  constructor(private readonly ctx: Ctx, private readonly audio: AudioSystem,
    private readonly room: (gear: boolean, point: Vector3) => boolean) {
    ctx.events.on('execution:start', () => { this.executing = true; this.clear(); });
    ctx.events.on('execution:end', () => { this.executing = false; });
  }

  get enabled(): boolean { return !this.executing && !this.ctx.time.paused; }

  /** Called once for a packet, before Combat plays its first material sample. */
  contact(enemy: EnemyInstance, d: DamageInfo, result: DamageResult, weight: number, burst: number): void {
    this.stop();
    this.frame = -1;
    this.dropUntil = -Infinity;
    if (!this.enabled || !DevFlags.impactLayers || enemy.machine || enemy.id === 'titan' || result.doomed) return;
    const family = damageFamily(d);
    if (family !== Family.rapid && family !== Family.heavy && family !== Family.spread) return;
    const listener = this.ctx.player?.position;
    if (typeof listener?.x !== 'number') return;
    const distance = d.point.distanceToSquared(listener);
    if (!(distance < MIDDLE * MIDDLE)) return;
    this.frame = this.ctx.time.frame;
    if (this.point.distanceToSquared(d.point) > 2 ** 2) this.nextDrop = this.nextSplash = -Infinity;
    this.point.copy(d.point);
    this.gear = (d.surface != null && d.surface.part !== -1) || result.armour === 'through' || result.armour === 'broken';
    this.heavy = family === Family.heavy || weight >= 0.54;
    this.spread = family === Family.spread;
    this.run = Math.min(1, burst / 3);
    this.weight = weight;
    if (distance >= CLOSE * CLOSE) return;
    this.dropUntil = this.ctx.time.realElapsed + 1.6;
    if (!enemy.alive || result.killed || result.killSoon || result.severed.length || !enemy.center) return;
    if (!this.heavy && !this.spread && !this.gear && burst < 2) return;
    this.owner = enemy;
    this.uid = enemy.uid;
    this.anchor.copy(enemy.center);
    this.at.copy(this.point);
    this.due = this.ctx.time.realElapsed + (this.gear ? 0.34 : 0.265) + weight * 0.045;
  }

  /** Edits are local to Combat's already playing 3D takes, never a corpse, a
   * remote hit elsewhere, a synth fallback, a 2D cue or a different frame. */
  material(id: string, frame: number, point: Vector3, take: number, count: number): Cut | null {
    if (this.frame !== frame || !this.point.equals(point)) return null;
    const c = this.cut;
    c.offset = c.delay = 0;
    switch (id) {
      case 'bullet_body':
        c.gain = this.gear ? 0.24 : 1 - 0.48 * this.run;
        c.duration = 0.17 - 0.055 * this.run;
        break;
      case 'flesh_bullet_impact':
        c.offset = count === LEAD.length ? LEAD[take]! : 0;
        c.delay = this.gear ? 0.032 : this.spread ? 0.021 : 0.008;
        c.gain = this.gear ? 0.32 : 1 - 0.2 * this.run;
        c.duration = count === LEAD.length ? 0.18 - 0.084 * this.run : 0.32;
        break;
      case 'flesh_bullet_hard':
        c.offset = 0.092;
        c.delay = this.spread ? 0.024 : 0.008;
        c.gain = this.gear ? 0.43 : 0.96;
        c.duration = 0.235;
        break;
      case 'blood_spritz':
        c.gain = this.gear ? 0.15 : 0.78;
        c.delay = 0.033;
        c.duration = 0.205;
        break;
      default: return null;
    }
    return c;
  }

  /** The marker stays immediate. Hard fittings speak early, the mass of a
   * broad hit comes later. Keep a short centred cue in the gap on fast runs. */
  get current(): boolean { return this.frame === this.ctx.time.frame; }
  get thudDelay(): number { return this.gear ? 0.005 : this.spread ? 0.021 : 0.008 + 0.009 * this.weight; }
  get thudPitch(): number { return this.gear ? 1.12 : this.heavy ? 0.83 : 0.94; }
  get thudLength(): number { return 0.144 - 0.046 * this.run; }
  get confirmDelay(): number { return this.gear ? 0.017 : this.spread ? 0.042 : 0.027 - this.run * 0.009; }
  get confirmGain(): number { return this.gear ? 0.32 : 1 - this.run * 0.43; }
  get confirmLength(): number { return 0.126 - 0.064 * this.run; }

  /** A fan of marks on the floor was restarting up to eight quiet voices
   * every frame. Keep the first small drop and the first broad splash,
   * independently, and leave distant marks, hard impacts and prints alone. */
  foldDrop(id: string, point: Vector3): boolean {
    const now = this.ctx.time.realElapsed;
    if (now >= this.dropUntil || !id.startsWith('impact_decal_drop_')
      || this.point.distanceToSquared(point) > DROP_RADIUS * DROP_RADIUS) return false;
    if (id === 'impact_decal_drop_large') {
      if (now < this.nextSplash) return true;
      this.nextSplash = now + 0.075;
    } else {
      if (now < this.nextDrop) return true;
      this.nextDrop = now + 0.052 + this.run * 0.025;
    }
    return false;
  }

  /** A fall or actual loose equipment in the same place takes over. */
  landing(e: GameEvents['gore:impact'] | GameEvents['gore:rustle']): void {
    if (!this.owner || (e.kind !== 'body' && e.kind !== 'gear') || e.strength < 0.25) return;
    if (this.at.distanceToSquared(e.position) < 2.5 ** 2) this.stop();
  }

  update(): void {
    const e = this.owner;
    if (!e) return;
    const now = this.ctx.time.realElapsed;
    if (!e.alive || e.uid !== this.uid || e.center.distanceToSquared(this.anchor) > 6 ** 2 || !this.enabled) return this.stop();
    this.at.subVectors(e.center, this.anchor).add(this.point);
    if (this.at.distanceToSquared(this.ctx.player.position) > CLOSE * CLOSE) return this.stop();
    if (this.voice) {
      if (now - this.last >= REST || !this.room(this.gear, this.at)) return this.stop();
      this.voice.setPosition?.(this.at);
      return;
    }
    if (now < this.due) return;
    // Spend neither a timer nor a voice while pending. A late or masked
    // detail expires here instead of playing when the mix opens up again.
    if (now - this.due > 0.09 || now - this.last < REST || !this.room(this.gear, this.at) || !this.audio.playTracked) return this.stop();
    const hash = Math.imul((++this.serial ^ this.uid), 0x9e3779b1) >>> 0;
    const o = this.opts;
    // The fourth rattle has a 300 ms lead. Leave that long take for a fall.
    const take = hash >>> 30;
    o.variant = this.gear && take === 3 ? 4 : take;
    o.volume = this.gear ? 0.76 : this.spread ? 0.72 : 0.53 + 0.32 * this.weight;
    o.pitch = 1.06 - 0.24 * this.weight + (hash & 255) / 2550;
    o.duration = this.gear ? 0.29 : 0.2;
    this.voice = this.audio.playTracked(this.gear ? 'ragdoll_gear_rattle' : 'blood_drip', o);
    if (this.voice) this.last = now;
    else this.stop();
  }

  stop(): void {
    this.owner = null;
    this.voice?.stop(0.014);
    this.voice = null;
  }

  clear(): void {
    this.frame = -1;
    this.dropUntil = this.nextDrop = this.nextSplash = -Infinity;
    this.stop();
  }

  reset(): void {
    this.clear();
    this.last = -Infinity;
    this.serial = 0;
    this.executing = false;
  }
}
