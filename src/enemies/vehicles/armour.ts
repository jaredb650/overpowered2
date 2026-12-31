/**
 * What a hit is worth on a vehicle. Pure arithmetic, so a test can hold the whole of section 17 to it.
 *
 * The shaped-charge rule is the same as on a plated man (`SHAPED_CHARGE`): a direct hit doubles and goes through, its splash has
 * little left. Soft-skins have no armour to go through, so blasts simply wreck them and bullets count.
 */
import type { VehicleKind } from '../../campaign/types';
import type { ExplosionKind } from '../../core/contracts';
import { SHAPED_CHARGE } from '../../weapons/data';
import {
  ARMOUR_BLAST_MOST, ARMOUR_BLAST_SHARE, AUGER_ON_ARMOUR, COCKPIT_SHELL_SCALE, SABOT_ON_ARMOUR, SENTRY_ON_AIR, SKIN_BULLETS, SKIN_PARTS, SOFT_BLAST_SCALE, SOFT_SOURCE_SCALE, SOURCE_SCALE,
  type PartDef, type VehicleDef,
} from './data';

/** Armoured ground vehicle kinds destroyed in a single direct tandem rocket hit (`rocketTandem`). */
export const TANDEM_ARMOUR_KILL: ReadonlySet<VehicleKind> = new Set<VehicleKind>(['tank']);

/**
 * Seconds between two thermite pool sears on one vehicle (the pools tick four times a second). A stream lays a dozen pools
 * around a hull; without this each one would sear it and a tank would melt in well under a second.
 */
export const THERMITE_SEAR_GAP = 0.2;

/** Bullets are anything that lands with no blast behind it. */
export function bulletDamage(def: VehicleDef, part: PartDef, amount: number, source: string): number {
  if (!def.armoured) return amount * part.scale * (SOFT_SOURCE_SCALE[source] ?? 1);
  if (source === 'sabot') return amount * SABOT_ON_ARMOUR * part.scale;
  if (source === 'auger') return amount * AUGER_ON_ARMOUR * part.scale;
  if (source === 'kiln_thermite') return amount * part.scale;
  if (source === 'sentry' && def.kind === 'chopper') return amount * SENTRY_ON_AIR * part.scale;
  const skin = SKIN_BULLETS[source];
  return skin !== undefined && SKIN_PARTS.has(part.id) ? amount * skin * part.scale : 0;
}

/**
 * A Quiver tandem jet (`source` 'quiver_tandem') on armour: its precursor has cleared the plate, so the shaped-charge cap does
 * not apply and the jet counts `TANDEM_ARMOUR_GAIN` times its amount (748 full size, 1122 on armour: a tank in one; a MIRV
 * child, micro or nano share takes 2, 4 or 8), never more than `TANDEM_ARMOUR_MOST`. Only here: a boss or a site that takes
 * a vehicle hit as it comes (`VehicleSystem` extras) gets the plain amount.
 */
export const TANDEM_ARMOUR_GAIN = 1.5;
export const TANDEM_ARMOUR_MOST = 1600;

/**
 * The satchel's anti-armour charges (weapons/charges.ts): the shaped charge's copper jet and the anti-tank mine under the belly
 * are made for plate, so the caps on ordinary blasts do not apply to them. One kills a tank. Never more than this.
 */
const MINE_ON_ARMOUR: ReadonlySet<string> = new Set(['satchel_shaped', 'satchel_tankmine', 'satchel_ied']);
export const CHARGE_ARMOUR_MOST = 2600;

// The gunship is armoured against bullets, but its skin still takes airburst damage.
function blastScale(def: VehicleDef, source: string): number {
  if (def.kind === 'chopper' && (source === 'frame_flak' || source === 'frame_rotary_airburst')) return 1;
  return SOURCE_SCALE[source] ?? 1;
}

/** A rocket or a shell landing on the part itself. The blast that follows is counted apart, by `splashDamage`. */
export function directDamage(def: VehicleDef, part: PartDef, amount: number, kind: ExplosionKind, source: string): number {
  if (!def.armoured) return amount * SOFT_BLAST_SCALE * part.scale * (SOFT_SOURCE_SCALE[source] ?? 1);
  if (source === 'quiver_tandem') {
    // Precursor clears reactive armour so the shaped-charge jet delivers its calibrated punch through any part (tracks included).
    return Math.min(amount * TANDEM_ARMOUR_GAIN, TANDEM_ARMOUR_MOST) * Math.max(1, part.scale);
  }
  if (MINE_ON_ARMOUR.has(source)) return Math.min(amount, CHARGE_ARMOUR_MOST) * Math.max(1, part.scale);
  const charge = SHAPED_CHARGE[kind];
  const hit = charge ? Math.min(amount, charge.most) * charge.direct : Math.min(amount, ARMOUR_BLAST_MOST) * ARMOUR_BLAST_SHARE;
  const perfect = part.id === 'cockpit' && kind === 'shell' ? COCKPIT_SHELL_SCALE : 1;
  // A perfect round stays perfect whichever gun sent it, unless the round cannot penetrate armour at all (scale 0).
  const baseScale = blastScale(def, source);
  const scale = baseScale === 0 ? 0 : perfect > 1 ? 1 : baseScale;
  const dealt = hit * part.scale * perfect * scale;
  if (source === 'rocket_tandem' && TANDEM_ARMOUR_KILL.has(def.kind)) return Math.max(dealt, def.health);
  return dealt;
}

/** A blast nearby, already scaled by how far it was. `instakill` weapons have a number here: nothing one-shots armour by accident. */
export function splashDamage(def: VehicleDef, amount: number, kind: ExplosionKind, source: string): number {
  if (source === 'kiln_thermite') return amount;
  // The blast in the belly, not the ordinary blast that comes with it (weapons/charges.ts `tankmineOff`): that one is under the cap.
  if (def.armoured && (source === 'satchel_tankmine' || source === 'satchel_ied') && amount > ARMOUR_BLAST_MOST) return Math.min(amount, CHARGE_ARMOUR_MOST);
  if (!def.armoured) return amount * SOFT_BLAST_SCALE * (SOFT_SOURCE_SCALE[source] ?? 1);
  const charge = SHAPED_CHARGE[kind];
  const hit = charge ? Math.min(amount, charge.most) * charge.splash : Math.min(amount, ARMOUR_BLAST_MOST) * ARMOUR_BLAST_SHARE;
  return hit * blastScale(def, source);
}
