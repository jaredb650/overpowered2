import { Vector3 } from 'three';
import type { AudioPlayHandle, AudioSystem, Ctx, DamageInfo, GameEvents, PlayOptions } from '../core/contracts';
import type { DamageResult, EnemyInstance } from '../core/gameplay';
import { DevFlags } from '../core/devflags';
import { Gore5 } from '../core/gore5';
import { clamp } from '../core/math';
import { findDamageCell } from '../characters/anatomy/damageMemory';
import { damageFamily, Family } from '../gore/damageFamily';
import { closeSound, type Strike } from './contactAcoustics';

/** Measured from the bank's silence trim. The seven takes peak 17–179 ms in. Leave
 * about 30 ms of each attack, including the entire attack of the shortest one.
 * Keep these in catalogue order. A partial pack plays from the beginning. */
const LEAD = [0.045, 0.032, 0.086, 0.148, 0, 0.032, 0.094];
// The underlying body recordings peak 60–115 ms in. Preserve roughly 50 ms
// of each for the roll after the short contact at the front.
const BODY_LEAD = [0.028, 0.031, 0.028, 0.022, 0.014, 0.044];
const CLOSE = 11;
const MIDDLE = 24;
const REST = 0.42;
const DROP_RADIUS = 4;

interface Cut {
  gain: number;
  pitch: number;
  send: number;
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
  private readonly cut: Cut = { gain: 1, pitch: 1, send: 1, offset: 0, duration: 0, delay: 0 };
  private readonly probe = { cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: 0, regions: 0, radius: 0 };
  private frame = -1;
  private gear = false;
  private broken = false;
  private opening = 0;
  private hard = 0;
  private heavy = false;
  private spread = false;
  private run = 0;
  private weight = 0;
  private executing = false;
  private dropUntil = -Infinity;
  private nextDrop = -Infinity;
  private nextSplash = -Infinity;
  private readonly accent: Strike = {
    kind: 'strike', gear: false, broken: false, spread: false, opening: 0, hard: 0, fracture: 0,
    dry: 0, mass: 0, run: 0, pulse: 0,
  };
  private close = false;
  private lastStrike = -Infinity;
  private phase = 0;
  private readonly focus = new Vector3();
  private focusedAt = -Infinity;

  private readonly at = new Vector3();
  private readonly anchor = new Vector3();
  private readonly opts: PlayOptions = { position: this.at, pitchJitter: 0 };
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

  /** The book already holds this strike. Probe with a point, so only the
   * aperture that's actually there counts. Its normal faces into the body.
   * Keep the layer fractions, never the pooled hit, character data or cell. */
  private readLayers(enemy: EnemyInstance, d: DamageInfo): void {
    const s = d.surface;
    if (!DevFlags.preciseHits || s?.part !== -1 || d.bone == null) return;
    const cells = enemy.char?.woundCells;
    if (!cells?.length) return;
    const q = this.probe;
    q.cx = s.point.x; q.cy = s.point.y; q.cz = s.point.z;
    q.nx = -s.normal.x; q.ny = -s.normal.y; q.nz = -s.normal.z;
    q.regions = s.mask;
    const c = findDamageCell(cells, q, true, d.bone);
    if (!c || c.hits < 2) return;
    this.opening = 1 - c.skin;
    this.accent.fracture = c.fracture;
    // Let the last fifth of soft cover give way to a short, stiff knock.
    // As the hard layer splits it loses that attack again.
    this.hard = Math.max(0, 1 - 5 * c.muscle) * (1 - c.fracture);
  }

  /** Called once for a packet, before Combat plays its first material sample. */
  contact(enemy: EnemyInstance, d: DamageInfo, result: DamageResult, weight: number, burst: number): void {
    this.stop();
    this.frame = -1;
    this.close = false;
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
    this.broken = Gore5.sound && result.armour === 'broken';
    this.opening = this.hard = this.accent.fracture = 0;
    if (Gore5.sound && !this.gear) this.readLayers(enemy, d);
    this.heavy = family === Family.heavy || weight >= 0.54;
    this.spread = family === Family.spread;
    this.run = Math.min(1, burst / 3);
    this.weight = weight;
    if (distance >= CLOSE * CLOSE) return;
    if (closeSound()) {
      this.close = true;
      const a = this.accent, now = this.ctx.time.realElapsed;
      a.gear = this.gear;
      a.broken = this.broken;
      a.spread = this.spread;
      a.opening = this.opening;
      a.hard = this.hard;
      const burn = enemy.char?.burn;
      a.dry = !this.gear && Number.isFinite(burn) ? clamp((burn! - 0.23) * 1.45) : 0;
      a.mass = clamp(weight + (d.region === 'abdomen' ? 0.18 : d.region && d.region !== 'chest' ? -0.2 : 0));
      a.run = this.run;
      // Include hits inside Reactions' punch gap. Closer spacing shortens
      // the individual contacts, while alternate impacts lean on different
      // layers even once the ordinary burst counter has saturated.
      const gap = now - this.lastStrike;
      this.phase = this.run ? this.phase + 1 : 0;
      a.pulse = this.run ? (this.phase % 2 ? 1 : -1) * (0.55 + 0.45 * clamp(1 - gap / 0.18)) : 0;
      this.lastStrike = now;
      if ((this.heavy || this.spread) && !this.run && now - this.focusedAt > 0.38) {
        this.focus.copy(this.point);
        this.focusedAt = now;
      }
    }
    this.dropUntil = this.ctx.time.realElapsed + 1.6;
    if (!enemy.alive || result.killed || result.killSoon || result.severed.length || !enemy.center) return;
    if (!this.heavy && !this.spread && !this.gear && burst < 2) return;
    this.owner = enemy;
    this.uid = enemy.uid;
    this.anchor.copy(enemy.center);
    this.at.copy(this.point);
    this.due = this.ctx.time.realElapsed + (this.broken ? 0.425 : this.gear ? 0.34 : 0.265) + weight * 0.045;
    if (this.close) this.due += 0.19 * clamp(1 / this.ctx.time.slowmo - 1, 0, 1.6);
  }

  get strike(): Strike | undefined { return this.close ? this.accent : undefined; }

  /** Only new, nearby incidental starts yield to a close isolated impact.
   * The effect expires in 110 ms even under continuous fire. Never automate
   * a bus, another player's confirmation, an existing loop or a voice line. */
  detailGain(id: string, point: Vector3): number {
    const age = this.ctx.time.realElapsed - this.focusedAt;
    if (age >= 0.11 || age < 0 || !this.enabled || !closeSound()) return 1;
    if (!id.startsWith('impact_decal_drop_') && id !== 'ragdoll_rustle' && id !== 'ragdoll_bump'
      && id !== 'gib_rain' && id !== 'gib_pat' && id !== 'gib_slosh') return 1;
    const local = clamp(1 - this.focus.distanceToSquared(point) / (3.25 ** 2));
    return 1 - 0.63 * local * clamp((0.11 - age) / 0.075);
  }

  /** Edits are local to Combat's already playing 3D takes, never a corpse, a
   * remote hit elsewhere, a synth fallback, a 2D cue or a different frame. */
  material(id: string, frame: number, point: Vector3, take: number, count: number): Cut | null {
    if (this.frame !== frame || !this.point.equals(point)) return null;
    const c = this.cut;
    c.offset = c.delay = 0;
    c.pitch = 1;
    // Keep the centre cue's normal room. At close range the combined
    // material returns would otherwise mask the quieter, moving release.
    c.send = Gore5.sound ? (this.owner ? 0.24 : 1) * (1 - 0.75 * this.run) : 1;
    switch (id) {
      case 'bullet_body':
        c.gain = this.broken ? 0.54 : this.gear ? 0.24 : (1 - 0.48 * this.run) * (1 - 0.38 * this.opening);
        c.pitch = 1 - 0.15 * this.opening + 0.34 * this.hard;
        c.duration = (0.17 - 0.055 * this.run) * Math.min(1, c.pitch);
        break;
      case 'flesh_bullet_impact':
        c.offset = count === LEAD.length ? LEAD[take]! : 0;
        c.delay = this.broken ? 0.046 : this.gear ? 0.032 : this.spread ? 0.021 : 0.008;
        if (!this.gear && !this.run) c.delay += 0.011 * this.opening;
        c.gain = this.broken ? 0.68 : this.gear ? 0.32 : 1 - 0.2 * this.run;
        c.pitch = 1 - 0.2 * this.opening + 0.22 * this.hard;
        // Voice measures duration in sample time. Compensate for pitch
        // and let the softer take ring longer only on isolated contacts.
        c.duration = count === LEAD.length
          ? (0.18 - 0.084 * this.run + (this.run ? -0.017 : 0.038) * this.opening) * c.pitch : 0.32;
        break;
      case 'flesh_bullet_hard':
        c.offset = 0.092;
        c.delay = this.spread ? 0.024 : 0.008;
        c.gain = this.broken ? 0.61 : this.gear ? 0.43 : 0.96 - 0.46 * this.opening + 0.46 * this.hard;
        c.duration = Gore5.sound ? 0.235 - 0.093 * this.run - 0.043 * this.hard : 0.235;
        break;
      case 'blood_spritz':
        c.gain = this.broken ? 0.38 : this.gear ? 0.15 : 0.78;
        c.delay = 0.033;
        c.duration = Gore5.sound ? 0.205 - 0.085 * this.run : 0.205;
        break;
      default: return null;
    }
    if (this.close) {
      const a = this.accent;
      if (id === 'bullet_body') {
        if (count === BODY_LEAD.length) c.offset = BODY_LEAD[take];
        c.delay = 0.009 + 0.005 * a.pulse;
        c.pitch *= 1 + 0.07 * a.pulse - 0.055 * a.mass;
        c.gain *= 0.96 + 0.13 * a.pulse - 0.28 * a.dry;
      } else if (id === 'flesh_bullet_impact') {
        c.pitch *= 1 - 0.09 * a.pulse;
        c.gain *= (1 - 0.19 * a.pulse) * (1 - 0.73 * a.dry);
        c.delay += 0.004 * a.pulse;
      } else if (id === 'flesh_bullet_hard') {
        c.offset = 0.133 + 0.028 * a.run;
        c.gain *= 0.91 - 0.23 * a.fracture;
      } else if (id === 'blood_spritz') {
        c.offset = 0.039;
        c.gain *= 1 - 0.9 * a.dry;
      }
    }
    return c;
  }

  /** The marker stays immediate. Hard fittings speak early, the mass of a
   * broad hit comes later. Keep a short centred cue in the gap on fast runs. */
  get current(): boolean { return this.frame === this.ctx.time.frame; }
  get dryPunch(): boolean { return Gore5.sound && this.owner !== null; }
  get thudDelay(): number { return this.gear ? 0.005 : this.spread ? 0.021 : 0.008 + 0.009 * this.weight; }
  get thudGain(): number {
    return (1 - 0.36 * this.opening + 0.31 * this.hard) * (1 + 0.12 * (this.strike?.pulse ?? 0));
  }
  get thudPitch(): number {
    if (this.gear) return this.broken ? 0.93 : 1.12;
    return (this.heavy ? 0.83 : 0.94) * (1 - 0.13 * this.opening + 0.52 * this.hard);
  }
  get thudLength(): number { return 0.144 - (0.046 + 0.016 * this.opening) * this.run - 0.041 * this.hard; }
  get confirmDelay(): number { return this.gear ? 0.017 : this.spread ? 0.042 : 0.027 - this.run * 0.009; }
  get confirmGain(): number { return this.gear ? 0.32 : (1 - this.run * 0.43) * (1 - 0.45 * this.opening); }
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
    let id = this.gear ? 'ragdoll_gear_rattle' : 'blood_drip';
    // Only an isolated release gets the take's normal send to the current
    // room. A run leaves a single short, dry detail in the same voice.
    o.dry = !Gore5.sound || this.run > 0;
    if (Gore5.sound) {
      if (this.gear) {
        o.pitch *= this.broken ? 0.82 : 1.16;
        o.duration = this.broken ? 0.32 : 0.16;
      } else if (this.opening > 0.5 && !this.run) {
        id = 'wet_squelch';
        o.volume *= 0.52;
        o.duration = 0.25;
        o.pitch *= 0.85 + 0.19 * this.hard;
      }
      o.volume *= 1 - 0.28 * this.run;
      o.duration *= 1 - 0.32 * this.run;
    }
    if (this.close && closeSound() && !this.gear) {
      const a = this.accent;
      if (a.dry > 0.68) {
        id = 'ragdoll_rustle';
        o.volume *= 0.55;
        o.pitch *= 1.16;
        o.dry = true;
      } else {
        o.pitch *= 1 - 0.13 * a.mass - 0.06 * a.fracture + a.pulse * 0.085;
        o.volume *= (1 - 0.65 * a.dry) * (1 + 0.22 * a.opening);
      }
    }
    this.voice = this.audio.playTracked(id, o);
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
    this.close = false;
    this.lastStrike = this.focusedAt = -Infinity;
    this.phase = 0;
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
