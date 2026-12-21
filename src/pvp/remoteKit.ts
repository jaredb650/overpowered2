import type { ModId, WeaponId } from '../core/gameplay';
import { S2C_WEAPON_KIT, WIRE_MAX_SLOTS, type S2CWeaponKit } from '../net/pvpWire';
import type { PvpLoadout } from './types';

const starters = ['rifle', 'shotgun', 'pistol'] as const;

/** Both authorities publish only the fitted guns of the loadout actually worn. No loadout clears the seat. */
export function weaponKit(slot: number, worn?: PvpLoadout): S2CWeaponKit {
  const guns: S2CWeaponKit['guns'] = [];
  if (worn) for (const key of starters) {
    const mods = worn[`${key}Mods`];
    if (mods.length) guns.push({ weapon: worn[key], mods });
  }
  return { op: S2C_WEAPON_KIT, slot, guns };
}

/** Ignore repeated submissions and edits to other equipment during spawn protection. */
export function kitChanged(before: PvpLoadout, after: PvpLoadout): boolean {
  for (const key of starters) {
    const a = before[`${key}Mods`], b = after[`${key}Mods`];
    if (a.length !== b.length || (a.length && before[key] !== after[key]) || a.some((id, i) => id !== b[i])) return true;
  }
  return false;
}

const fitted = new WeakMap<object, S2CWeaponKit['guns']>();
const bare: readonly ModId[] = [];

/** The renderer asks with the session's RemotePvpPlayer. No lookups by slot across sessions. */
export function remoteMods(player: object, weapon: WeaponId): readonly ModId[] {
  const guns = fitted.get(player);
  if (guns) for (const gun of guns) if (gun.weapon === weapon) return gun.mods;
  return bare;
}

type Players = { get(slot: number): object | null };

/** The manager retains each player object from first sight. Until then hold at most one kit per seat.
 * Clears travel in order with kits, so a delayed or partial movement snapshot cannot restore old attachments. */
export class RemoteKits {
  private readonly pending = new Map<number, S2CWeaponKit>();

  receive(msg: S2CWeaponKit, players: Players): void {
    const player = players.get(msg.slot);
    this.pending.delete(msg.slot);
    if (!msg.guns.length) {
      if (player) fitted.delete(player);
    } else if (player) fitted.set(player, msg.guns);
    else this.pending.set(msg.slot, msg);
  }

  bind(players: Players): void {
    if (!this.pending.size) return;
    for (const [slot, msg] of this.pending) {
      const player = players.get(slot);
      if (player) {
        fitted.set(player, msg.guns);
        this.pending.delete(slot);
      }
    }
  }

  clear(players: Players | null): void {
    this.pending.clear();
    if (players) for (let slot = 0; slot < WIRE_MAX_SLOTS; slot++) {
      const player = players.get(slot);
      if (player) fitted.delete(player);
    }
  }
}
