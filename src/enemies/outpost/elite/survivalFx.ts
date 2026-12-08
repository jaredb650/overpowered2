/**
 * The sounds and puffs of the survival side's motions. The host calls them as the motion runs (survivalFire.ts,
 * survivalRescue.ts, survivalDiscipline.ts) and a co-op guest calls the same ones as its copy plays the same motion
 * (coopPuppet.ts), so every screen hears and sees one thing.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { FOAM } from './survivalPlan';

const _at = new THREE.Vector3();

/** He hits the floor to roll. */
export function rollThud(ctx: Ctx, at: THREE.Vector3): void {
  ctx.audio.play('body_fall_concrete', { position: at, volume: 0.45 });
  ctx.audio.play('body_drag', { position: at, volume: 0.9, pitch: 1.2 });
}

/** The roll smothers the flames. */
export function rollPuff(ctx: Ctx, at: THREE.Vector3): void {
  _at.set(at.x, at.y + 0.3, at.z);
  ctx.fx.smoke(_at, 0x6a6f76, 1.5, 1.6);
  ctx.audio.play('body_drag', { position: at, volume: 0.8 });
}

/** Where the extinguisher's jet is on the man `t` seconds into the spray: his chest to his knees and back, twice. */
export function foamAim(center: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = Math.max(0, (t - FOAM.jet) / (FOAM.off - FOAM.jet));
  out.copy(center);
  out.y -= Math.abs(Math.sin(u * Math.PI * 2)) * 0.65 - 0.2;
  return out;
}

export function foamHiss(ctx: Ctx, mouth: THREE.Vector3): void {
  ctx.audio.play('elite_extinguisher', { position: mouth, volume: 1 });
}

/** The white cloud left on the man foamed. */
export function foamCloud(ctx: Ctx, center: THREE.Vector3): void {
  _at.copy(center);
  ctx.fx.smoke(_at, 0xdfe4e8, 1.25, 1.4);
}

export function dragScrape(ctx: Ctx, at: THREE.Vector3): void {
  ctx.audio.play('body_drag', { position: at, volume: 0.9 });
}

/** The injector on a dragged man: a short hiss and a red light. */
export function treatHiss(ctx: Ctx, at: THREE.Vector3): void {
  ctx.audio.play('steam_burst', { position: at, volume: 0.25, pitch: 2.2 });
  ctx.render?.lights?.flash(at, 0xff2a18, 2.5, 2.5, 0.35);
}

export function tourniquetHiss(ctx: Ctx, at: THREE.Vector3): void {
  ctx.audio.play('steam_burst', { position: at, volume: 0.2, pitch: 2.6 });
  ctx.render?.lights?.flash(at, 0xff2a18, 1.8, 2, 0.3);
}

export function kitClunk(ctx: Ctx, at: THREE.Vector3): void {
  ctx.audio.play('reload_mag_in', { position: at, volume: 0.7, pitch: 0.7 });
}

/** The mercy shot lands. */
export function mercyBlood(ctx: Ctx, head: THREE.Vector3, dir: THREE.Vector3): void {
  ctx.fx.bloodHit(head, dir, 1.4);
  ctx.fx.bloodSpray?.(head, dir, 0.7);
}
