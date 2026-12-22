/**
 * The Warren's two mounted guns.
 *
 *   roof    the optional rotary on the rooftop deck. It stands at the deck's north-east corner, not its middle, and dips 0.62 rad, so its
 *           rounds clear the edge and land from 4 m past the deck to the pump yard. (In the middle of the deck, behind 0.96 m of sandbag
 *           and dipping 0.15, every round into the street hit the bags or the deck: desert-minigun.mjs.) Nothing hurts it until the player
 *           has been on it once.
 *   street  a .50 behind a shield on the east side of the avenue, worked by the enemy through the war's crews (campaign/war.ts). It covers
 *           the avenue and nothing else, and swings slowly, so the way past it is round the side. Kill the crew and it is the player's,
 *           free to turn on what comes down from the north.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { MOUNT_LEVELS, type Emplacement, type Emplacements, type EmplacementSpec, type MountLevel } from '../../vehicles/emplacement';
import { WARREN_MINIGUN } from '../../world/map/desert/plan';
import type { MissionRunner } from '../runner';
import type { War } from '../war';

export const CREW_TAG = 'warren_gunner';
/** Said when the street gun stops being the enemy's: taken, or wrecked. */
export const STREET_GUN_OUT = 'dr:street_gun_out';

const ROOF_MOUNT: MountLevel = {
  ...MOUNT_LEVELS[2]!,
  name: 'M134 ROTARY // ROOF MOUNT',
  maxHp: 1200,
  // Nine seconds of fire rather than six: there is a whole street coming.
  heatPerShot: 1 / 300,
  // Low and narrow. The deck's own bags are the cover; a full plate hides the street straight below.
  shield: { width: 1.1, bottom: 0.88, top: 1.32 },
};

export const ROOF_GUN = {
  pos: [WARREN_MINIGUN.pos[0] + 2, WARREN_MINIGUN.pos[1], WARREN_MINIGUN.pos[2] - 1.6] as const,
  /** North-east, down the avenue. The arc takes in the pump yard to the north and the whole street to the east. */
  yaw: -0.75,
  arc: 1.35,
  pitchMin: -0.62,
  pitchMax: 0.4,
} as const;

const STREET_MOUNT: MountLevel = { ...MOUNT_LEVELS[1]!, name: 'M2A1 .50 // STREET MOUNT', maxHp: 420, hostileDamage: 7, traverse: 0.75 };

export const STREET_GUN = {
  pos: [8.6, 0, 15.5] as const,
  /** South-west, at the middle of the avenue by the gate. */
  yaw: Math.atan2(8.6, -28.5),
  arc: 0.62,
  /** How far it turns once the player has it. */
  takenArc: 2.7,
} as const;

const near = (e: Emplacement, [x, y, z]: readonly [number, number, number], within: number): boolean =>
  Math.hypot(e.spec.pos.x - x, e.spec.pos.y - y, e.spec.pos.z - z) <= within;

export class WarrenGuns {
  roof: Emplacement | null = null;
  street: Emplacement | null = null;
  private crewed = false;
  private manned = false;
  private out = false;

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner) {}

  private get emplacements(): Emplacements | undefined {
    return (this.ctx.progression as unknown as { callInsManager?: { emplacements?: Emplacements } } | undefined)?.callInsManager?.emplacements;
  }

  private get war(): War | undefined {
    return (this.runner.host as unknown as { war?: War }).war;
  }

  /** Puts a gun there once. A run that is started again finds it standing, as `Emplacements.clear` left it. */
  private stand(spec: EmplacementSpec, at: readonly [number, number, number], replaces = 0): Emplacement | null {
    const guns = this.emplacements;
    if (!guns) return null;
    const all = Array.isArray(guns.all) ? guns.all : [];
    const mine = all.find(e => e.spec.mount === spec.mount && near(e, at, 0.1));
    if (mine) return mine;
    if (replaces > 0) for (const e of all.filter(o => near(o, at, replaces))) guns.remove(e);
    return guns.place(spec);
  }

  start(): void {
    this.crewed = this.manned = this.out = false;
    // The map puts a plain one in the middle of the deck. Two guns on one spot was the other half of the trouble.
    this.roof = this.stand({
      pos: new THREE.Vector3(...ROOF_GUN.pos), yaw: ROOF_GUN.yaw, arc: ROOF_GUN.arc, pitchMin: ROOF_GUN.pitchMin, pitchMax: ROOF_GUN.pitchMax,
      mount: ROOF_MOUNT, sheltered: true,
    }, ROOF_GUN.pos, 4);
    this.street = this.stand({
      pos: new THREE.Vector3(...STREET_GUN.pos), yaw: STREET_GUN.yaw, arc: STREET_GUN.arc, mount: STREET_MOUNT,
    }, STREET_GUN.pos);
  }

  update(): void {
    const gun = this.street;
    if (!gun || this.out) return;
    if (!this.crewed) {
      // The crew arrive round the corner and walk to it. Ordered onto it before the first of them exists, they would appear on it.
      if (this.runner.left(CREW_TAG) === 0 || !this.war) return;
      this.war.crew(gun, CREW_TAG);
      this.crewed = true;
      return;
    }
    if (gun.hostile) this.manned = true;
    if (!gun.destroyed && (this.runner.left(CREW_TAG) > 0 || gun.hostile)) return;
    this.out = true;
    if (!gun.destroyed) {
      gun.widen(STREET_GUN.takenArc);
      this.ctx.hud?.feed?.(this.manned ? 'STREET GUN SILENT — IT IS YOURS' : 'STREET GUN UNMANNED — IT IS YOURS', '#5ce08a');
    }
    this.runner.signal(STREET_GUN_OUT);
  }

  clear(): void {
    this.roof = this.street = null;
    this.crewed = this.manned = this.out = false;
  }
}
