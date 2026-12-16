import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';

/** Both the support and film passes need the door's actual swept arc.
 * These colliders have no rigid body, so Rapier has no previous pose.
 * Local X runs from a fixed hinge to the latch, Y from floor to lintel. */
export interface PanelMotion {
  collider: RAPIER.Collider;
  pivot: Vector3;
  before: number;
  yaw: number;
  height: number;
  width: number;
  depth: number;
  at: number;
  solid: (x: number, y: number) => boolean;
}

type Physics = Ctx['physics'];
const history = new WeakMap<Physics, { slots: PanelMotion[]; next: number }>();
const empty: readonly PanelMotion[] = [];

export function movingPanels(physics: Physics): readonly PanelMotion[] {
  return history.get(physics)?.slots ?? empty;
}

export function recordPanel(ctx: Ctx, collider: RAPIER.Collider, pivot: Vector3, before: number, yaw: number,
  width: number, height: number, depth: number, solid: PanelMotion['solid']): void {
  if ((!Gore6.transfer && !Gore6.support) || yaw === before || !ctx.time) return;
  const at = ctx.time.elapsed;
  let bank = history.get(ctx.physics);
  if (!bank) history.set(ctx.physics, bank = { slots: [], next: 0 });
  const i = bank.next;
  bank.next = (i + 1) % 16;
  const slot = bank.slots[i];
  if (!slot) bank.slots[i] = { collider, pivot, before, yaw, width, height, depth, solid, at };
  else {
    slot.collider = collider;
    slot.pivot = pivot;
    slot.before = before;
    slot.yaw = yaw;
    slot.width = width;
    slot.height = height;
    slot.depth = depth;
    slot.solid = solid;
    slot.at = at;
  }
}
