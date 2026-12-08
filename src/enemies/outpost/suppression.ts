/**
 * What being shot at does to the player, and what a flashbang does. Rounds that miss still cost something: the air cracks, the view
 * jumps, the image softens and the aim goes with it. That is why a machine gun on a lane works on a player who never gets hit, and why
 * dropping behind cover and moving on is a decision and not a habit.
 *
 * Nothing here takes health. All of it decays on the player's own clock, so a hit-stop cannot strand it.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { clamp, rand } from '../../core/math';
import type { AiWorld } from '../aiWorld';

/** Metres from a round to the player at which it starts to tell. */
const CRACK_RANGE = 3.4;
/** What one round adds at the closest and what a round on the far side of a wall adds. */
const PER_ROUND = 0.05;
const THROUGH_COVER = 0.4;
/** Seconds of quiet before it starts to lift, and how fast it lifts per second. */
const LINGER = 0.35;
const FADE = 0.42;
/** Radians one close round jolts the view by. It is a real shove on the aim, at full suppression. */
const JOLT = 0.02;
/** Trauma per second at full suppression. */
const SHAKE = 0.9;
/** Seconds between the pulses that keep the image torn. */
const PULSE_SECONDS = 0.12;
/** Pushes the music down so that the gunfire takes the room. */
const DUCK = 0.6;
/** How blurred the image is at full suppression, in the shader's own units. */
const BLUR = 1;

/**
 * A flashbang (owner, 2026-12-04: "looking away should reduce the effects of the flash"). It is judged where and when it goes
 * off (Projectiles.explode), by four things: a wall in the way stops it; distance, full inside `BLIND_NEAR` and gone at
 * `BLIND_RANGE` on a smooth curve; which way the eyes point, from all of it dead ahead to a third side on and `BACK_TURNED`
 * (a tenth) with it behind; and the Glare Shutters hardware (progression/hardware.ts) if fitted.
 */
export const BLIND_RANGE = 13;
export const BLIND_NEAR = 2;
/** Seconds of white at full strength, and at the faintest. */
export const BLIND_SECONDS = 5.5;
export const BLIND_MIN_SECONDS = 0.4;
const BLIND_INTENSITY = 11;
/** Fainter than this and the eyes do not notice: the bang is only heard. */
export const FLASH_FLOOR = 0.03;
/** Share of the blinding that having your back to it still costs: a brief white-out at most. */
export const BACK_TURNED = 0.1;
/** A standing soldier's eyes above his feet, metres. */
const SOLDIER_EYE = 1.6;

/**
 * How hard a bang hits a pair of eyes, 0..1. `distance` in metres from the eyes; `facing` the cosine of the angle between
 * where the eyes look and the bang (1 dead ahead, 0 side on, -1 behind). Walls are the caller's.
 */
export function flashStrength(distance: number, facing: number): number {
  if (!(distance < BLIND_RANGE)) return 0;
  const x = clamp((distance - BLIND_NEAR) / (BLIND_RANGE - BLIND_NEAR));
  const near = 1 - x * x * (3 - 2 * x);
  const f = (clamp(facing, -1, 1) + 1) / 2;
  return clamp(near * (BACK_TURNED + (1 - BACK_TURNED) * f * f));
}

/** Seconds of white for a bang of `strength`. */
export function flashSeconds(strength: number): number {
  return BLIND_MIN_SECONDS + (BLIND_SECONDS - BLIND_MIN_SECONDS) * clamp(strength);
}

/**
 * Seconds a soldier is dazed by a bang at `at` (`injuries.concussedUntil`; 0 for none), by exactly the player's rules: the same
 * strength curve from his head and where he faces (`yaw`), a wall between (`clearLine`), the same floor (`FLASH_FLOOR`) and the
 * same seconds (`flashSeconds`). His back to a bang close by is a short daze, as the player's is a brief haze. Thrown back at
 * his squad, a flash does to them what theirs does to the player.
 */
export function soldierDaze(s: { e: { position: THREE.Vector3; yaw: number } }, at: THREE.Vector3, clearLine: (a: THREE.Vector3, b: THREE.Vector3) => boolean): number {
  _head.copy(s.e.position);
  _head.y += SOLDIER_EYE;
  const d = _head.distanceTo(at);
  if (!(d < BLIND_RANGE)) return 0;
  _to.subVectors(at, _head);
  const facing = d > 1e-3 ? (Math.sin(s.e.yaw) * _to.x + Math.cos(s.e.yaw) * _to.z) / d : 1;
  const strength = flashStrength(d, facing);
  if (strength < FLASH_FLOOR || !clearLine(at, _head)) return 0;
  // Shuttered visors (an Elite adaptation) take most of it.
  return flashSeconds(strength) * ((s.e as { flashScale?: number }).flashScale ?? 1);
}

/** What the player wears against a bang: Glare Shutters set these (progression/hardware.ts). 1 is bare eyes. */
interface Eyes {
  flashStrengthScale?: number;
  flashSecondsScale?: number;
}

const _to = new THREE.Vector3();
const _head = new THREE.Vector3();

/** Toggled by player settings (ui/settings.ts). When false, incoming near-miss rounds produce no suppression blur, jolt or duck. */
export const SuppressionSetting = { enabled: true };

export class Suppression {
  /** 0 calm, 1 cannot think. */
  level = 0;
  /** How much of a bang the player is still inside. */
  blind = 0;
  /** Rounds that cracked past, for anyone measuring. */
  cracks = 0;
  private quietAt = 0;
  private pulseAt = 0;
  private blindUntil = 0;
  private blindSeconds = 1;
  /** The last bang that reached the eyes, for anyone measuring (tools/scripts/flash-eyes.mjs). */
  readonly last = { strength: 0, seconds: 0 };

  constructor(private readonly w: AiWorld) {}

  private get ctx(): Ctx {
    return this.w.ctx;
  }

  reset(): void {
    this.level = this.blind = this.cracks = 0;
    this.quietAt = this.pulseAt = this.blindUntil = 0;
    this.ctx.render.post.setSuppression?.(0);
    this.ctx.hud.dazzle?.(0);
  }

  /** One round went somewhere near. `line` is whether it had a clear run at the player. */
  round(muzzle: THREE.Vector3, dir: THREE.Vector3, line: boolean): void {
    if (!SuppressionSetting.enabled) return;
    const world = this.ctx.coop?.world;
    if (world?.targetPlayer && world.targetPlayer !== world.me) return;
    const { player } = this.w;
    // Rounds fired at a hologram decoy suppress nobody: the player is somewhere else.
    if (!player.alive || player.decoy) return;
    _to.subVectors(player.chest, muzzle);
    const along = _to.dot(dir);
    if (along <= 0) return;
    const miss = Math.sqrt(Math.max(_to.lengthSq() - along * along, 0));
    if (miss > CRACK_RANGE) return;
    const close = 1 - miss / CRACK_RANGE;
    const add = PER_ROUND * close * (line ? 1 : THROUGH_COVER);
    this.level = clamp(this.level + add);
    this.quietAt = this.w.now + LINGER;
    this.cracks++;
    if (!line) return;
    const kick = JOLT * close * (0.4 + this.level);
    this.ctx.camera.kick(rand(-kick, kick), rand(-kick, kick), rand(-kick, kick) * 0.6);
  }

  /** A bang went off at `at`, this frame: a wall, distance, where the eyes look and Glare Shutters decide how blind. */
  flash(at: THREE.Vector3): boolean {
    const { w } = this;
    const p = w.player;
    if (p.decoy) return false;
    const d = p.eye.distanceTo(at);
    if (d >= BLIND_RANGE || !w.director.clearLine(at, p.eye)) return false;
    _to.subVectors(at, p.eye);
    const facing = d > 1e-3 ? _to.dot(p.forward) / d : 1;
    const eyes = this.ctx.player as Ctx['player'] & Eyes;
    const strength = flashStrength(d, facing) * (eyes.flashStrengthScale ?? 1);
    if (strength < FLASH_FLOOR) return false;
    const seconds = flashSeconds(strength) * (eyes.flashSecondsScale ?? 1);
    this.last.strength = strength;
    this.last.seconds = seconds;
    const { audio, camera, render } = this.ctx;
    // The curve in post is the square of what is left, so this stays white for over half of `seconds` and then comes back slowly.
    // The white is added on top of the picture and saturates past about 1, so it goes by the square of the strength: a bang
    // full in the face (1) is 11 and white for seconds, one behind the player (0.1) is 0.11, a haze and not a white-out.
    render.post.flash(0xffffff, BLIND_INTENSITY * strength * strength, seconds);
    render.post.chromatic(0.5 * strength, seconds);
    camera.addTrauma(0.35 * strength);
    camera.kick(rand(-0.05, 0.05) * strength, rand(-0.05, 0.05) * strength, rand(-0.08, 0.08) * strength);
    audio.duck(0.9 * clamp(strength * 1.6), seconds);
    audio.play('ear_ring', { volume: strength, duration: seconds, unaffectedByTime: true });
    // A second, fainter bang does not cut a worse one short.
    if (w.now + seconds > this.blindUntil) {
      this.blindUntil = w.now + seconds;
      this.blindSeconds = seconds;
    }
    this.blind = Math.max(this.blind, strength);
    if (SuppressionSetting.enabled) {
      this.level = Math.max(this.level, strength);
      this.quietAt = w.now + seconds * 0.6;
    }
    return true;
  }

  get blinded(): boolean {
    return this.w.now < this.blindUntil;
  }

  update(dt: number): void {
    const { ctx, w } = this;
    if (this.blind > 0) {
      // Comes back slowly and all at the end, the way the white on the screen does.
      const left = (this.blindUntil - w.now) / this.blindSeconds;
      if (left <= 0) this.blind = 0;
      ctx.hud.dazzle?.(left <= 0 ? 0 : clamp(left * 2.2) * this.blind);
    }
    if (!SuppressionSetting.enabled) {
      this.level = 0;
      ctx.render.post.setSuppression?.(0);
      return;
    }
    if (w.now >= this.quietAt) this.level = Math.max(0, this.level - FADE * dt);
    const { level } = this;
    ctx.render.post.setSuppression?.(level * level * BLUR);
    if (level < 0.05) return;
    ctx.camera.addTrauma(level * level * SHAKE * dt);
    if (w.now < this.pulseAt) return;
    this.pulseAt = w.now + PULSE_SECONDS;
    ctx.render.post.chromatic(0.06 * level, 0.2);
    ctx.audio.duck(DUCK * level, 0.3);
  }
}
