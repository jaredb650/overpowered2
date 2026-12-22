/**
 * The Warren's two mounted guns.
 *
 *   roof    the optional rotary on the rooftop deck, at its north-east corner behind a low lip of bags. It dips 0.62 rad, so its rounds
 *           clear the edge and land from about 5 m past the deck to the pump yard. (It was in the middle of a wider deck, behind 0.96 m of
 *           sandbag and dipping 0.15: every round into the street hit the bags or the deck. desert-minigun.mjs is the check.) Nothing hurts
 *           it until the player has been on it once.
 *   street  a .50 behind a shield on the east side of the avenue, worked by the enemy through the war's crews (campaign/war.ts). It covers
 *           the middle of the avenue and nothing else, and swings slowly, so the way past it is round the side. Kill the crew and it is the player's,
 *           free to turn on what comes down from the north.
 *
 * And the truck that brings the bounty's biggest customers, which does not go round the house in its way.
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
  pos: WARREN_MINIGUN.pos,
  /** North-east, down the avenue. The arc takes in the pump yard to the north and the whole street to the east. */
  yaw: -0.75,
  arc: 1.35,
  pitchMin: -0.62,
  pitchMax: 0.4,
} as const;

const STREET_MOUNT: MountLevel = { ...MOUNT_LEVELS[1]!, name: 'M2A1 .50 // STREET MOUNT', maxHp: 420, hostileDamage: 5, traverse: 0.7 };

export const STREET_GUN = {
  pos: [8.6, 0, 15.5] as const,
  /**
   * South-west, across the middle of the avenue. The gate itself is just outside its arc: the section starts there, and so does everybody who
   * dies in it. So is the avenue's east side, once he has crossed to it, which is the way round.
   */
  yaw: Math.PI * 0.75,
  arc: 0.5,
  /** How far it turns once the player has it. */
  takenArc: 2.7,
} as const;

/** The truck's tag, and the two walls of the shack at (22, 4) it comes through, east then west. */
export const TRUCK_TAG = 'warren_truck';
const THROUGH: readonly (readonly [number, number, number])[] = [[25, 1.4, 4], [19, 1.4, 4.2]];
const BUMPER = 5.6;

const near = (e: Emplacement, [x, y, z]: readonly [number, number, number], within: number): boolean =>
  Math.hypot(e.spec.pos.x - x, e.spec.pos.y - y, e.spec.pos.z - z) <= within;

const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class WarrenGuns {
  roof: Emplacement | null = null;
  street: Emplacement | null = null;
  private crewed = false;
  private manned = false;
  private out = false;
  private walls = 0;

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
    this.walls = 0;
    // In place of the plain one the map puts there: that one cannot dip.
    this.roof = this.stand({
      pos: new THREE.Vector3(...ROOF_GUN.pos), yaw: ROOF_GUN.yaw, arc: ROOF_GUN.arc, pitchMin: ROOF_GUN.pitchMin, pitchMax: ROOF_GUN.pitchMax,
      mount: ROOF_MOUNT, sheltered: true,
    }, ROOF_GUN.pos, 2.5);
    this.street = this.stand({
      pos: new THREE.Vector3(...STREET_GUN.pos), yaw: STREET_GUN.yaw, arc: STREET_GUN.arc, mount: STREET_MOUNT,
    }, STREET_GUN.pos);
    // Before his squad is ordered: the first of them comes on behind the gun, not round the corner from it, and has it from the first second.
    if (this.street) this.war?.crew(this.street, CREW_TAG);
  }

  /** The walls go ahead of its bumper, all at once. Mud brick stops a truck's ram dead, and it would have driven through the wall unbroken. */
  private breakThrough(): void {
    const at = THROUGH[this.walls];
    if (!at) return;
    const live = (this.ctx.enemies as unknown as { vehicles?: { live: readonly { alive: boolean; tag: string | null; position: THREE.Vector3 }[] } | null }).vehicles?.live;
    for (const v of live ?? []) {
      if (!v.alive || v.tag !== TRUCK_TAG || v.position.x - at[0] > BUMPER) continue;
      this.walls++;
      _v.set(...at);
      const { fx, audio, camera, world, player } = this.ctx;
      world.objects.damageExplosivesInRadius(_v, 2.9, 1400, 'breach_charge');
      fx.dust(_v, _up, 3.4);
      fx.smoke(_v, 0x9a7a56, 3.4, 2.2);
      fx.chips(_v, 0xb08a5c, 26);
      audio.play('wood_destroyed', { position: _v, volume: 1 });
      audio.play('concrete_destroyed', { position: _v, volume: 0.9 });
      audio.play('veh_hit_heavy', { position: _v, volume: 0.9, pitch: 0.85 });
      if (player.position.distanceTo(_v) < 40) camera.addTrauma(0.3);
      return;
    }
  }

  update(): void {
    this.breakThrough();
    const gun = this.street;
    if (!gun || this.out) return;
    if (!this.crewed) {
      this.crewed = this.runner.spawned(CREW_TAG) > 0;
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
