/**
 * What TIAMAT calls the things around him: enemies, enemy vehicles, enemy jets and the player's own rides, each mapped to a
 * `TiamatSubject` so a bark can be about that very thing (`radio.bark(kind, at, false, subject)`). Pure lookups, no state.
 * Also used by controller.ts (behaviour side) to tag grudge / revenge / hurt barks.
 */
import type * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { DriveVehicleId } from '../../vehicles/drive/types';
import type { TiamatSubject } from './lines';

/** Outpost doctrine roles (src/enemies/outpost/doctrine.ts `Role`): the soldier's real job, which can differ from his id. */
const ROLE_SUBJECT: Readonly<Record<string, TiamatSubject | null>> = {
  rifle: 'rifleman',
  shotgun: 'shotgunner',
  machinegun: 'gunner',
  rocket: 'rocketeer',
  marksman: 'sniper',
  shield: 'rifleman',
  medic: null,
};

/** By enemy id, when he is not an Outpost soldier (doctrine.ts `ROLE_OF`: `gunner` carries the shotgun, `brute` the MG). */
const ID_SUBJECT: Readonly<Record<string, TiamatSubject>> = {
  trooper: 'rifleman',
  gunner: 'shotgunner',
  brute: 'gunner',
  rocketeer: 'rocketeer',
  sniper: 'sniper',
  riot: 'rifleman',
  juggernaut: 'juggernaut',
  titan: 'juggernaut',
  damaged_titan: 'juggernaut',
  drone: 'drone',
};

interface EnemyLike {
  readonly id: string;
}

interface OutpostLike {
  soldierOf?(e: object): { readonly role?: string } | undefined;
}

/** An enemy's subject, or null for anything he has no words for (zombies, medics). */
export function tiamatSubjectOfEnemy(e: EnemyLike, ctx?: Ctx | null): TiamatSubject | null {
  const outpost = (ctx?.enemies as unknown as { outpost?: OutpostLike } | undefined)?.outpost;
  const role = outpost?.soldierOf?.(e)?.role;
  if (role && role in ROLE_SUBJECT) return ROLE_SUBJECT[role] ?? null;
  return ID_SUBJECT[e.id] ?? null;
}

/** Enemy vehicle kinds (src/campaign/types.ts `VehicleKind`). */
export function tiamatSubjectOfVehicleKind(kind: string): TiamatSubject | null {
  switch (kind) {
    case 'humvee': return 'car';
    case 'truck': return 'truck';
    case 'tank': return 'tank';
    case 'chopper':
    case 'transport':
    case 'doorGunner': return 'heli';
    default: return null;
  }
}

/** The player's driveable rides (src/vehicles/drive/data.ts categories). */
const DRIVE_SUBJECT: Readonly<Record<DriveVehicleId, TiamatSubject>> = {
  jackal: 'car',
  quad: 'car',
  moto: 'car',
  viper: 'car',
  bastion: 'truck',
  aegis: 'tank',
  kestrel: 'heli',
  valkyrie: 'heli',
  harrier: 'jet',
  warthog: 'jet',
  raptor: 'jet',
  hornet: 'jet',
  lancer: 'jet',
};

export function tiamatSubjectOfDrive(id: string): TiamatSubject | null {
  return (DRIVE_SUBJECT as Readonly<Record<string, TiamatSubject>>)[id] ?? null;
}

/** True for subjects that fly: his favourite hatred. */
export function tiamatIsAircraft(subject: TiamatSubject | null | undefined): boolean {
  return subject === 'heli' || subject === 'jet';
}

/** Something hostile near him, for banter's scan. */
export interface TiamatSeen {
  readonly subject: TiamatSubject;
  readonly position: THREE.Vector3;
}

interface LiveVehicleLike {
  readonly alive: boolean;
  readonly retired?: boolean;
  readonly position: THREE.Vector3;
  readonly def?: { readonly kind?: string };
}

interface JetLike {
  readonly alive?: boolean;
  readonly team?: string;
  readonly theater?: unknown;
  readonly position?: THREE.Vector3;
}

/**
 * Calls `fn` with every live hostile thing he could name: enemies (by role), enemy vehicles, enemy jets. Reads the
 * managers by duck type so a stand-in ctx (tests, sandboxes) simply yields nothing.
 */
export function forEachTiamatSeen(ctx: Ctx, fn: (subject: TiamatSubject, position: THREE.Vector3) => void): void {
  const enemies = ctx.enemies as unknown as
    | { alive?: readonly (EnemyLike & { position: THREE.Vector3; alive?: boolean })[]; vehicles?: { live?: readonly LiveVehicleLike[]; extras?: readonly unknown[] } }
    | undefined;
  const alive = enemies?.alive;
  if (alive) {
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (e.alive === false) continue;
      const s = tiamatSubjectOfEnemy(e, ctx);
      if (s) fn(s, e.position);
    }
  }
  const live = enemies?.vehicles?.live;
  if (live) {
    for (let i = 0; i < live.length; i++) {
      const v = live[i]!;
      if (!v.alive || v.retired) continue;
      const s = tiamatSubjectOfVehicleKind(v.def?.kind ?? '');
      if (s) fn(s, v.position);
    }
  }
  const extras = enemies?.vehicles?.extras;
  if (extras) {
    for (let i = 0; i < extras.length; i++) {
      const j = extras[i] as JetLike;
      if (j && j.theater !== undefined && j.team === 'enemy' && j.alive !== false && j.position) fn('jet', j.position);
    }
  }
}
