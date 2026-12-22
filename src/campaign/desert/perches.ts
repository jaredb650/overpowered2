/**
 * The High Terraces from below: one marksman to a tower, and he stays up there. Before he fires, his sight catches the sun and his laser
 * comes down onto the player (enemies/outpost/weapons.ts draws the laser; the wink off the glass is this file's), so he is a place to look
 * at and not a surprise. Shoot him, or shoot the legs: the towers, tents and shoring here are old dry timber, and a rifle will do it.
 *
 * And from the west cliff, men on ropes.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { soldierOf } from '../../enemies/outpost/soldier';
import type { MissionRunner } from '../runner';

export const PERCH_TAGS = ['perch_w', 'perch_e', 'perch_nw', 'perch_ne'] as const;
export const ROPE_TAG = 'cliff_ropes';
/** Down the west cliff: over the top at `from`, feet on the terrace at `to`. */
export const ROPES: readonly { from: readonly [number, number, number]; to: readonly [number, number, number] }[] = [
  { from: [-39.2, 11.7, -109], to: [-37.2, 3.6, -109] },
  { from: [-39.2, 11.7, -114.5], to: [-37.2, 3.6, -114.5] },
];
const SLIDE = 4.6;
/** Timber the player's own rifle can bring down: what holds up a tower, a tent and a gantry. By the start of the cluster's tag. */
const DRY_TIMBER = ['terraces.tower.', 'terraces.tent.', 'terraces.catwalk.', 'cave.shoring.'] as const;

interface Host {
  bodies(tag: string, out: Enemy[]): Enemy[];
}

interface Climber {
  e: Enemy;
  uid: number;
  rope: number;
}

const _eye = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** The legs under these stop only a round that would stop at a house. Marked weak, they take what any gun does (140 each, two bring it down). */
export function weakenTimber(ctx: Ctx): number {
  const clusters = (ctx.world as unknown as { objects?: { destruction?: { allClusters?(): readonly { tag?: string; id: string; nodes: readonly { spec: { kind: string; breakaway?: boolean } }[] }[] } } } | undefined)
    ?.objects?.destruction?.allClusters?.();
  let n = 0;
  for (const c of clusters ?? []) {
    const id = c.tag ?? c.id;
    if (!DRY_TIMBER.some(t => id.startsWith(t))) continue;
    for (const node of c.nodes) {
      if (node.spec.kind !== 'column') continue;
      node.spec.breakaway = true;
      n++;
    }
  }
  return n;
}

export class Perches {
  private readonly list: Enemy[] = [];
  private readonly posted = new Map<number, THREE.Vector3>();
  private readonly aiming = new Set<number>();
  private readonly climbers: Climber[] = [];
  private readonly roped = new Set<number>();
  private readonly lines: THREE.Mesh[] = [];
  private nextRope = 0;
  private left = -1;
  private in = 0;

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner) {}

  get watching(): number { return this.posted.size; }
  get onRopes(): number { return this.climbers.length; }

  private get host(): Partial<Host> { return this.runner.host as unknown as Partial<Host>; }

  update(dt: number): void {
    this.slide(dt);
    this.in -= dt;
    if (this.in > 0 || !this.host.bodies) return;
    this.in = 0.05;
    let up = 0, sent = 0;
    for (const tag of PERCH_TAGS) {
      sent += this.runner.spawned(tag);
      up += this.runner.left(tag);
      for (const e of this.host.bodies(tag, this.list)) this.keepUp(e);
    }
    if (sent >= PERCH_TAGS.length && up !== this.left) {
      if (this.left > up) this.ctx.hud?.feed?.(up === 0 ? 'THE TOWERS ARE CLEAR' : `SNIPER DOWN — ${up} STILL ON THE TOWERS`, '#5ce08a');
      this.left = up;
    }
    for (const e of this.host.bodies(ROPE_TAG, this.list)) if (!this.roped.has(e.uid)) this.rope(e);
  }

  /** He holds his tower. Left to his squad's planning he climbs down to join the fight, and a sniper on the ground is just a man with a rifle. */
  private keepUp(e: Enemy): void {
    const s = soldierOf(e);
    if (!s) return;
    if (!this.posted.has(e.uid)) this.posted.set(e.uid, e.position.clone());
    s.squad.directed = true;
    s.silent = false;
    if (e.laser >= 0 && !this.aiming.has(e.uid)) {
      this.aiming.add(e.uid);
      _eye.copy(e.center).y += 0.55;
      this.ctx.render.lights?.flash?.(_eye, 0xfff0c8, 16, 7, 0.28);
      this.ctx.fx?.sparks?.(_eye, _up, 3, 0xffffff);
    } else if (e.laser < 0) this.aiming.delete(e.uid);
  }

  private rope(e: Enemy): void {
    this.roped.add(e.uid);
    const rope = this.nextRope++ % ROPES.length;
    const { from, to } = ROPES[rope]!;
    e.pinned = true;
    e.airborne = false;
    e.mode = 'hold';
    e.face = 'player';
    e.velocity.set(0, 0, 0);
    e.position.set(from[0], from[1], from[2]);
    this.climbers.push({ e, uid: e.uid, rope });
    if (!this.lines[rope]) {
      const length = from[1] - to[1];
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, length, 5), new THREE.MeshStandardMaterial({ color: '#2b2620', roughness: 0.95 }));
      line.position.set((from[0] + to[0]) / 2 + 0.2, (from[1] + to[1]) / 2, from[2]);
      line.rotation.z = Math.atan2(from[0] - to[0], length) * -0.9;
      this.ctx.render.scene.add(line);
      this.lines[rope] = line;
    }
    this.ctx.audio?.play?.('gear_rustle', { position: e.position, volume: 0.8 });
  }

  private slide(dt: number): void {
    for (let i = this.climbers.length - 1; i >= 0; i--) {
      const { e, uid, rope } = this.climbers[i]!;
      const { from, to } = ROPES[rope]!;
      if (!e.alive || e.uid !== uid || e.downed) {
        // Shot off it: he drops from where he was.
        if (e.uid === uid) e.pinned = false;
        this.climbers.splice(i, 1);
        continue;
      }
      const y = e.position.y - SLIDE * dt;
      if (y > to[1]) {
        const u = (from[1] - y) / (from[1] - to[1]);
        e.position.set(from[0] + (to[0] - from[0]) * u, y, from[2]);
        e.groundY = y;
        continue;
      }
      e.position.set(to[0], to[1], to[2]);
      e.groundY = to[1];
      e.groundSampleAt?.set(to[0], to[2]);
      e.lastProgress?.copy(e.position);
      e.pinned = false;
      e.mode = 'flow';
      e.char.anim.play('land', 1.2);
      this.climbers.splice(i, 1);
    }
  }

  clear(): void {
    for (const c of this.climbers) if (c.e.uid === c.uid) c.e.pinned = false;
    for (const l of this.lines) {
      l?.removeFromParent();
      l?.geometry.dispose();
    }
    this.lines.length = this.climbers.length = 0;
    this.posted.clear();
    this.aiming.clear();
    this.roped.clear();
    this.nextRope = 0;
    this.left = -1;
    this.in = 0;
  }
}

/** Whether a tower deck still has a floor to post a man on (raycast down from head height). */
export function deckStands(ctx: Ctx, at: readonly [number, number, number]): boolean {
  _eye.set(at[0], at[1] + 0.6, at[2]);
  return ctx.physics.raycast(_eye, _up.clone().negate(), 1.2, CG.World) !== null;
}
