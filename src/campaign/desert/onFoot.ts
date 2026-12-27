/**
 * Desert Raid's sections on foot, the Warren to the plane: everything that is not the tower, the sewer or Quist himself (setpieces.ts).
 * The mission's rows call in here by section; each part is its own file and knows nothing of the others.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx } from '../../core/contracts';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import { DESERT_Z } from '../../world/map/desert/plan';
import type { Enemy } from '../../enemies/Enemy';
import type { MissionRunner } from '../runner';
import { CaveLamps } from './caveLamps';
import { Footing } from './footing';
import { Leaving } from './leaving';
import { Perches, weakenTimber } from './perches';
import { QuistSightings, type SightingId } from './sightings';
import { WarrenGuns } from './warrenGuns';

/** The convoy's way out, shut until the convoy wants it. The gateway is 20 m of open road that led straight past four sections to the plane. */
const BYPASS = { x0: 41.4, x1: 61.6, z: DESERT_Z.pumpNorthGate, height: 3.4 } as const;

/**
 * Ground a squad keeps to. A garrison that hears shooting next door goes to it, which emptied the plane's first bay into the cave and
 * brought the men in the drain up into the yard before the player had met them.
 */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Box3 =>
  new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
const SEWER = box(-8, -7, -83.5, 14, -0.9, -25);
const MOUTH = box(-14, -4, -176, 14, 4, -150.5);
const CAVE = box(-14, -4, -199, 14, 4, -152);
const FORECOURT = box(-45, -1, -264, 45, 6, -204);
export const GROUND: Readonly<Record<string, THREE.Box3>> = {
  sewer_sump: SEWER, sewer_gallery: SEWER, sewer_exit_guard: SEWER,
  cave_mouth_guard: MOUTH, cave_mouth_east: MOUTH, cave_chamber_main: CAVE, cave_chamber_east: CAVE, cave_exit_ambush: CAVE,
  plane_forecourt: FORECOURT, plane_forecourt_e: FORECOURT,
  plane_bay1: box(-3.7, 0, -233.5, 3.7, 6, -211), plane_bay2: box(-3.7, 0, -247.6, 3.7, 6, -234.4), plane_tail_guard: box(-3.7, 0, -262, 3.7, 6, -248.4),
};
const GROUND_EVERY = 0.4;
/** The men behind each of the plane's doors, and what is said when the last of them is in. The door stays shut until then, however fast the bay
 * in front of it was cleared: it used to open on men appearing. */
const BEHIND_DOOR: Readonly<Record<string, string>> = { plane_bay2: 'dr:bay2_in', plane_tail_guard: 'dr:tail_in' };

export class DesertOnFoot {
  readonly guns: WarrenGuns;
  readonly footing: Footing;
  readonly leaving: Leaving;
  readonly perches: Perches;
  readonly lamps: CaveLamps;
  readonly sightings: QuistSightings;
  private barrier: THREE.Group | null = null;
  private barrierCollider: RAPIER.Collider | null = null;
  private perching = false;
  private active = false;

  private groundIn = 0;
  private readonly manned = new Set<string>();
  private readonly men: Enemy[] = [];

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner) {
    this.guns = new WarrenGuns(ctx, runner);
    this.footing = new Footing(ctx);
    this.leaving = new Leaving(ctx, runner);
    this.perches = new Perches(ctx, runner);
    this.lamps = new CaveLamps(ctx, runner);
    this.sightings = new QuistSightings(ctx);
  }

  /** The player is on his feet, in any section from the Warren on. */
  private begin(): void {
    if (this.active) return;
    this.active = true;
    weakenTimber(this.ctx);
    this.shutBypass();
  }

  warren(): void { this.begin(); this.guns.start(); }
  pump(): void { this.begin(); }
  /** The towers are manned while the player is still under the street, so nobody appears on them. */
  perch(): void { this.begin(); this.perching = true; }
  terraces(): void { this.perch(); }
  cave(): void { this.begin(); this.lamps.start(); }
  plane(): void { this.begin(); this.lamps.clear(); }
  /** The convoy is coming in: the road opens and the rest of it is somebody else's section. */
  exfil(): void {
    this.sightings.clear();
    this.lamps.clear();
    this.openBypass();
  }

  see(id: string): void { this.sightings.show(id as SightingId); }
  /** Called with the men of a section the player has left (`dr.leave`, a comma list of tags). */
  leave(tags: string): void { this.leaving.leave(tags.split(',')); }

  private shutBypass(): void {
    const { physics, render } = this.ctx;
    if (this.barrierCollider || typeof physics?.addStaticBox !== 'function') return;
    const { x0, x1, z, height } = BYPASS;
    if (!this.barrier) {
      const b = new ModelBuilder();
      const n = 9, w = (x1 - x0) / n, sheets = ['#6b4731', '#7c5a3c', '#4c5054', '#80492c', '#5f6466'];
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * w - (x1 - x0) / 2, h = height * (0.86 + 0.14 * Math.sin(i * 2.4)), lean = Math.sin(i * 5.1) * 0.035;
        b.box(w * 1.04, h, 0.09, sheets[i % sheets.length]!, { at: [x, h / 2, (i % 2) * 0.12], rot: [0, 0, lean] });
        for (let k = -2; k <= 2; k++) b.box(0.05, h * 0.98, 0.05, '#3a2c21', { at: [x + (k * w) / 5, h / 2, (i % 2) * 0.12 + 0.07], rot: [0, 0, lean] });
        b.box(0.16, height + 0.25, 0.16, '#33363a', { at: [x - w / 2, (height + 0.25) / 2, -0.12] });
        b.cyl(0.05, 0.05, 1.9, 6, '#33363a', { at: [x, 0.85, -0.78], rot: [0.95, 0, 0] });
      }
      for (const y of [0.8, 2.3]) b.box(x1 - x0, 0.14, 0.12, '#3c4045', { at: [0, y, -0.1] });
      this.barrier = new ModelMaterials(this.ctx).group(b);
      this.barrier.name = 'desert.bypassBarrier';
      this.barrier.position.set((x0 + x1) / 2, 0, z);
      render.scene.add(this.barrier);
    }
    this.barrier.visible = true;
    this.barrierCollider = physics.addStaticBox(new THREE.Vector3((x0 + x1) / 2, 3, z), new THREE.Vector3((x1 - x0) / 2 + 0.3, 3, 0.35), null, 'metal');
    physics.markNoClimb?.(this.barrierCollider);
  }

  private openBypass(): void {
    if (this.barrier) this.barrier.visible = false;
    if (this.barrierCollider) this.ctx.physics.world?.removeCollider(this.barrierCollider, false);
    this.barrierCollider = null;
  }

  private doorsManned(): void {
    const host = this.runner.host as unknown as { arriving?(tag: string): boolean };
    for (const tag in BEHIND_DOOR) {
      if (this.manned.has(tag) || this.runner.spawned(tag) === 0 || host.arriving?.(tag)) continue;
      this.manned.add(tag);
      this.runner.signal(BEHIND_DOOR[tag]!);
    }
  }

  private keepGround(dt: number): void {
    this.groundIn -= dt;
    if (this.groundIn > 0) return;
    this.groundIn = GROUND_EVERY;
    this.doorsManned();
    const host = this.runner.host as unknown as { bodies?(tag: string, out: Enemy[]): Enemy[] };
    if (!host.bodies) return;
    for (const tag in GROUND) {
      if (this.runner.left(tag) === 0) continue;
      const bounds = GROUND[tag]!;
      for (const e of host.bodies(tag, this.men)) if (e.combatBounds !== bounds) e.combatBounds = bounds;
    }
  }

  update(dt: number): void {
    this.leaving.update(dt);
    if (!this.active) return;
    this.keepGround(dt);
    this.guns.update();
    this.footing.update(dt);
    if (this.perching) this.perches.update(dt);
    this.lamps.update(dt);
    this.sightings.update(dt);
  }

  clear(): void {
    this.active = this.perching = false;
    this.manned.clear();
    this.guns.clear();
    this.footing.clear();
    this.leaving.clear();
    this.perches.clear();
    this.lamps.clear();
    this.sightings.clear();
    this.openBypass();
  }
}
