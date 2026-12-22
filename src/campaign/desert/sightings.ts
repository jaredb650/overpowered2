/**
 * Quist, before the plane. He runs his town from the front of it: the player sees him at the head of the next stretch, giving the order the
 * loudspeakers carry, and then sees his back. He cannot be hurt here, only hurried: a round off his plate, or the player coming near, and he
 * is away along his own route and out of sight. The man at the end of the corridor is somebody the player has been chasing all along.
 */
import * as THREE from 'three';
import type { PostureName } from '../../characters/animation/postures';
import { CG, type Ctx, type DamageInfo } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { stripQuistGear, styleQuistNpc } from './saltbloods';

export type SightingId = 'pumpStation' | 'terraceLedge' | 'caveExit';

interface Sighting {
  /** Where he stands, then the way he runs. The last point is where nobody can see him. */
  readonly path: readonly (readonly [number, number, number])[];
  /** He goes when the player is this near, or after this long, or when he is shot at. */
  readonly near: number;
  readonly seconds: number;
}

const RUN = 7.4;
export const SIGHTINGS: Readonly<Record<SightingId, Sighting>> = {
  // Behind the pump station's window, then out of its west door, round the tower and up the street that is about to be shut.
  pumpStation: {
    path: [[18.4, 0, -34.7], [17.6, 0, -36], [14.6, 0, -36], [9, 0, -44], [4.5, 0, -51], [3, 0, -57], [9, 0, -61], [13, 0, -61]],
    near: 17, seconds: 13,
  },
  // On the lip of the second terrace, looking down at the ladder head.
  terraceLedge: {
    path: [[-5.2, 3.6, -103.4], [-3, 3.6, -108], [0, 3.6, -118], [0, 3.6, -127], [0, 0, -138], [0, 0, -147], [0, -2.5, -158], [-8, -2.5, -164]],
    near: 15, seconds: 7,
  },
  // At the top of the cave's far ramp, against the light.
  caveExit: {
    path: [[0, -1.6, -196.5], [0, 0, -202], [2, 0, -207], [12, 0, -216], [12, 0, -226]],
    near: 24, seconds: 6,
  },
};

const _v = new THREE.Vector3();
const _back = new THREE.Vector3(0, 0, 1);
const _down = new THREE.Vector3(0, -1, 0);

export class QuistSightings {
  private body: Enemy | null = null;
  private uid = 0;
  private sighting: Sighting | null = null;
  private leg = 0;
  private clock = 0;
  private running = false;
  private unmark: (() => void) | null = null;

  constructor(private readonly ctx: Ctx) {}

  get showing(): boolean { return this.body !== null; }
  get fleeing(): boolean { return this.running; }
  get at(): THREE.Vector3 | null { return this.body?.position ?? null; }

  private posture(p: PostureName): void {
    (this.body?.char?.anim as { setPosture?: (p: PostureName) => void } | undefined)?.setPosture?.(p);
  }

  show(id: SightingId): void {
    this.clear();
    const sighting = SIGHTINGS[id];
    const start = sighting.path[0]!;
    if (typeof this.ctx.enemies?.spawn !== 'function') return;
    const e = this.ctx.enemies.spawn('trooper', _v.set(...start)) as Enemy | null;
    if (!e) return;
    e.scriptedNpc = e.nonHostile = true;
    e.displayName = 'HADREK QUIST';
    e.armor = 0;
    if (Array.isArray(e.plates)) e.plates = [];
    e.footbound = true;
    e.mode = 'hold';
    e.face = 'lock';
    e.damageFilter = (d: DamageInfo) => this.glance(d);
    styleQuistNpc(e, this.ctx);
    this.body = e;
    this.uid = e.uid;
    this.sighting = sighting;
    this.leg = 0;
    this.clock = 0;
    this.running = false;
    this.place(start[0], start[1], start[2], 0, 0, 0);
    this.posture('stand');
    this.unmark = this.ctx.hud?.follow ? this.ctx.hud.follow(e.center, 'HADREK QUIST', '#ff9c38') : null;
  }

  private glance(d: DamageInfo): boolean {
    const e = this.body;
    if (e) {
      _v.copy(e.position).y += 1.4;
      this.ctx.fx?.sparks?.(_v, _back, 8, 0xffd27a);
      this.ctx.audio?.play?.('armour_stopped', { position: _v, volume: 0.7, pitchJitter: 0.1 });
      if (!d.source.startsWith('ally')) this.bolt();
    }
    return false;
  }

  /** Off he goes. */
  bolt(): void {
    if (!this.body || this.running) return;
    this.running = true;
    this.leg = 1;
    this.posture('flee');
  }

  private place(x: number, y: number, z: number, yaw: number, vx: number, vz: number): void {
    const e = this.body!;
    e.position.set(x, y, z);
    e.groundY = y;
    e.groundSampleAt?.set(x, z);
    e.yaw = yaw;
    e.velocity.set(vx, 0, vz);
    e.center.set(x, y + 1.1, z);
  }

  update(dt: number): void {
    const e = this.body, s = this.sighting;
    if (!e || !s) return;
    // The pool has him back (a sweep, a new run): there is nobody to move.
    if (!e.alive || e.uid !== this.uid) {
      this.forget();
      return;
    }
    this.clock += dt;
    const { player } = this.ctx;
    if (!this.running) {
      const yaw = Math.atan2(player.position.x - e.position.x, player.position.z - e.position.z);
      this.place(e.position.x, e.position.y, e.position.z, yaw, 0, 0);
      if (this.clock > s.seconds || player.position.distanceTo(e.position) < s.near) this.bolt();
      return;
    }
    const to = s.path[this.leg];
    if (!to) {
      this.clear();
      return;
    }
    const dx = to[0] - e.position.x, dz = to[2] - e.position.z, d = Math.hypot(dx, dz);
    const step = RUN * dt;
    if (d <= step + 0.05) {
      this.leg++;
      return;
    }
    const x = e.position.x + (dx / d) * step, z = e.position.z + (dz / d) * step;
    // Stairs and ramps: his feet go where the floor is, and between two heights of it if there is none to be found.
    const floor = this.ctx.physics.raycast(_v.set(x, e.position.y + 1.1, z), _down, 3, CG.World);
    const y = floor ? e.position.y + 1.1 - floor.distance : e.position.y + (to[1] - e.position.y) * Math.min(1, step / d);
    this.place(x, y, z, Math.atan2(dx, dz), (dx / d) * RUN, (dz / d) * RUN);
  }

  private forget(): void {
    this.unmark?.();
    this.unmark = null;
    this.body = null;
    this.sighting = null;
    this.running = false;
  }

  clear(): void {
    const e = this.body;
    if (e && e.uid === this.uid) {
      e.damageFilter = null;
      e.scriptedNpc = e.nonHostile = false;
      e.displayName = undefined;
      stripQuistGear(e);
      if (e.alive) (this.ctx.enemies as unknown as { withdraw?(e: Enemy): void }).withdraw?.(e);
    }
    this.forget();
  }
}
