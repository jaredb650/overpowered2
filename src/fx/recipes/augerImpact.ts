/**
 * The AUGER's 20 mm solid shot stopped by the world (docs/proposals/auger.md 2.5): the Mattock slug's micro artillery burst
 * (slugImpact.ts) at 1.6 times, and what a steel shot adds to it: a cone of white-yellow sparks off the face, a pale ring and a
 * short hard light. Bigger and brighter than the slug's, smaller than a grenade's. No fireball, no scorch, no warm glow: a
 * round hitting hard, not a blast.
 *
 *   augerImpact(core, point, normal, surface): void   (in game code `ctx.fx.augerImpact(point, normal, surface)`)
 *
 * Caps: the burst keeps the slug's rules (`SLUG_PER_FRAME` and its crowd window) with its own count (`BUDGET`), so it never
 * thins a Mattock slug's burst; past
 * `AUGER_PER_FRAME` in one frame the sparks, ring and light are left off. Nothing is allocated per call.
 *
 * Co-op: a watcher re-runs the shooter's ray (Combat.fireRay), whose wall stop calls this, so every screen draws it.
 */
import type * as THREE from 'three';
import type { SurfaceKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { sparkCone } from './bursts';
import { ring } from './misc';
import { makeSlugBudget, slugImpact } from './slugImpact';

/** The burst's size against the slug's. */
export const AUGER_IMPACT_SCALE = 1.6;
/** Most of the AUGER's own sparks, rings and lights in one frame. */
export const AUGER_PER_FRAME = 4;
/** Steel on steel: white-yellow, hot. */
const SPARK = hot(0xfff0c0, 4);
const RING = 0xe8e2d4;
const frame = { now: -1, count: 0 };
/** Its own count against the slug's caps (`SLUG_PER_FRAME`, the crowd window), so an AUGER hit never thins a Mattock slug's. */
const BUDGET = makeSlugBudget();

export function augerImpact(core: FxCore, point: THREE.Vector3, normal: THREE.Vector3, surface: SurfaceKind): void {
  slugImpact(core, point, normal, surface, AUGER_IMPACT_SCALE, BUDGET);
  if (surface === 'flesh') return;
  const now = core.now;
  if (frame.now !== now) {
    frame.now = now;
    frame.count = 0;
  }
  if (frame.count++ >= AUGER_PER_FRAME) return;
  const floor = core.floorAt(point.x, point.y, point.z);
  sparkCone(core, point.x, point.y, point.z, normal.x, normal.y, normal.z, SPARK, 22, floor, 18, 0.55, 0.02, 0.45);
  ring(core, point, normal, RING, 2.2);
  core.ctx.render.lights.flash(point, 0xffe6c0, 5, 6, 0.12);
}
