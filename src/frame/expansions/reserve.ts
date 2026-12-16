import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { GunnerWeapon } from '../../vehicles/hud';
import { FRAME_PARTS } from '../loadout';
import type { ExpansionContext, ExpansionPlugin, FrameExpansion } from './types';

const up = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const cooldown = FRAME_PARTS.expReserve.expansion!.refill;

function discharge(ctx: Ctx, x: number, y: number, z: number): void {
  at.set(x, y + 3.4, z);
  ctx.fx?.ring?.(at, up, '#b6ebff', 3.6);
  ctx.render?.lights?.flash?.(at, '#7fcaff', 8, 9, 0.22);
  ctx.audio?.play?.('steam_burst', { position: at, volume: 0.8, pitch: 1.45 });
}

class Reserve implements FrameExpansion {
  readonly kind = 'reserve';
  readonly visual = { novaProgress: 0, aegisAlpha: 0, terminalActive: false, domePos: null, domeAlpha: 0 };
  private remaining = 0;

  trigger(u: ExpansionContext): boolean {
    if (this.remaining > 0 || !u.restoreDrive?.()) return false;
    this.remaining = cooldown;
    const { x, y, z } = u.feet;
    discharge(u.ctx, x, y, z);
    u.onNews?.('expansion', [5, x, y, z]);
    return true;
  }

  update(dt: number): void {
    this.remaining = Math.max(0, this.remaining - dt);
  }

  idleUpdate(dt: number): void { this.update(dt); }
  reset(): void { this.remaining = 0; }

  fillRow(row: GunnerWeapon): void {
    row.name = 'Q RESERVE';
    row.ammo = this.remaining > 0 ? 0 : 1;
    row.max = 1;
    row.reload = this.remaining > 0 ? 1 - this.remaining / cooldown : -1;
  }
}

export const RESERVE_EXPANSION: ExpansionPlugin = {
  kind: 'reserve',
  create: () => new Reserve(),
  remoteNews(ctx, values) { discharge(ctx, values[1] ?? 0, values[2] ?? 0, values[3] ?? 0); },
};
