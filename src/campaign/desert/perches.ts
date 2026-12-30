/**
 * The High Terraces from below: one marksman to a tower, and he stays up there. Before he fires, his sight catches the sun and his laser
 * comes down onto the player (enemies/outpost/weapons.ts draws the laser; the wink off the glass is this file's), so he is a place to look
 * at and not a surprise. Shoot him, or shoot the legs: the towers, tents and shoring here are old dry timber, and a rifle will do it.
 *
 * And from the west cliff, men on ropes.
 */
import * as THREE from 'three';
import type { PostureName } from '../../characters/animation/postures';
import type { Ctx } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { soldierOf } from '../../enemies/outpost/soldier';
import type { MissionRunner } from '../runner';

export const PERCH_TAGS = ['perch_w', 'perch_e', 'perch_nw', 'perch_ne'] as const;
export const ROPE_TAG = 'cliff_ropes';
/** Lines from the rim of the west cliff to the second terrace, over the gap at its foot: top anchor, bottom anchor. Men ride down hanging off them. */
export const ROPES: readonly { from: readonly [number, number, number]; to: readonly [number, number, number] }[] = [
  { from: [-46.6, 16.8, -109.4], to: [-35.6, 3.6, -109.4] },
  { from: [-46.6, 16.8, -114.5], to: [-35.6, 3.6, -114.5] },
];
/** Feet under the line, and metres a second along it. */
const HANG = 2.1;
const SLIDE = 6.5;
/** North of this the player is on his way up. */
const FAR_PAIR_FROM = -97;
/** Timber the player's own rifle can bring down: what holds up a tower, a tent and a gantry. By the start of the cluster's tag. */
const DRY_TIMBER = ['terraces.tower.', 'terraces.tent.', 'terraces.catwalk.', 'cave.shoring.'] as const;

interface Host {
  bodies(tag: string, out: Enemy[]): Enemy[];
}

interface Climber {
  e: Enemy;
  uid: number;
  rope: number;
  /** Share of the way down. */
  down: number;
}

const posture = (e: Enemy, p: PostureName): void => (e.char.anim as { setPosture?: (p: PostureName) => void }).setPosture?.(p);

const _eye = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** A leg takes this much more than the map gives it, so a burst that misses the man does not also take his tower. */
const STOUT = 2;

/** The legs under these shrug off a rifle, as every timber house does. Marked weak, they take what any gun does, and two bring the thing down. */
export function weakenTimber(ctx: Ctx): number {
  const clusters = (ctx.world as unknown as { objects?: { destruction?: { allClusters?(): readonly { tag?: string; id: string; nodes: readonly { hp: number; maxHp: number; spec: { kind: string; breakaway?: boolean } }[] }[] } } } | undefined)
    ?.objects?.destruction?.allClusters?.();
  let n = 0;
  for (const c of clusters ?? []) {
    const id = c.tag ?? c.id;
    if (!DRY_TIMBER.some(t => id.startsWith(t))) continue;
    for (const node of c.nodes) {
      if (node.spec.kind !== 'column' || node.spec.breakaway) continue;
      node.spec.breakaway = true;
      node.hp = node.maxHp = node.maxHp * STOUT;
      n++;
    }
  }
  return n;
}

export class Perches {
  private readonly list: Enemy[] = [];
  private readonly posted = new Map<number, THREE.Vector3>();
  private readonly aiming = new Set<number>();
  /** Every sniper seen up there so far. Their Spotters are not counted down: the player is told of snipers. */
  private readonly snipers = new Set<number>();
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
    let up = 0, near = 0, sent = 0;
    // The far pair hold their fire until he is on the stairs or the near pair are down: a duel, not four rifles at the head of a ladder.
    for (const tag of PERCH_TAGS) {
      if (this.runner.spawned(tag) > 0) sent++;
      for (const e of this.host.bodies(tag, this.list)) if (e.id === 'sniper' && e.alive) {
        this.snipers.add(e.uid);
        up++;
        if (tag === 'perch_w' || tag === 'perch_e') near++;
      }
    }
    const open = this.ctx.player.position.z < FAR_PAIR_FROM || (near === 0 && this.snipers.size >= 2);
    for (const tag of PERCH_TAGS) for (const e of this.host.bodies(tag, this.list)) this.keepUp(e, (tag === 'perch_nw' || tag === 'perch_ne') && !open);
    if (sent >= PERCH_TAGS.length && this.snipers.size >= PERCH_TAGS.length && up !== this.left) {
      if (this.left > up) this.ctx.hud?.feed?.(up === 0 ? 'THE TOWERS ARE CLEAR' : `SNIPER DOWN — ${up} STILL ON THE TOWERS`, '#5ce08a');
      this.left = up;
    }
    for (const e of this.host.bodies(ROPE_TAG, this.list)) if (!this.roped.has(e.uid)) this.rope(e);
  }

  /** He holds his tower. Left to his squad's planning he climbs down to join the fight, and a sniper on the ground is just a man with a rifle. */
  private keepUp(e: Enemy, quiet: boolean): void {
    const s = soldierOf(e);
    if (!s) return;
    if (!this.posted.has(e.uid)) this.posted.set(e.uid, e.position.clone());
    s.squad.directed = true;
    s.silent = quiet;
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
    e.position.set(from[0], from[1] - HANG, from[2]);
    posture(e, 'handsUp');
    this.climbers.push({ e, uid: e.uid, rope, down: 0 });
    if (!this.lines[rope]) {
      _a.set(...from);
      _b.set(...to);
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, _a.distanceTo(_b), 5), new THREE.MeshStandardMaterial({ color: '#2b2620', roughness: 0.95 }));
      line.position.lerpVectors(_a, _b, 0.5);
      line.quaternion.setFromUnitVectors(_up, _a.sub(_b).normalize());
      this.ctx.render.scene.add(line);
      this.lines[rope] = line;
    }
    this.ctx.audio?.play?.('gear_rustle', { position: e.position, volume: 0.8 });
  }

  private slide(dt: number): void {
    for (let i = this.climbers.length - 1; i >= 0; i--) {
      const c = this.climbers[i]!;
      const { e, uid, rope } = c;
      const { from, to } = ROPES[rope]!;
      if (!e.alive || e.uid !== uid || e.downed) {
        // Shot off it: he drops from where he was.
        if (e.uid === uid) e.pinned = false;
        this.climbers.splice(i, 1);
        continue;
      }
      _a.set(...from);
      _b.set(...to);
      c.down += (SLIDE * dt) / _a.distanceTo(_b);
      _a.lerp(_b, Math.min(1, c.down));
      const y = _a.y - HANG;
      e.position.set(_a.x, Math.max(y, to[1]), _a.z);
      e.groundY = e.position.y;
      if (y > to[1]) continue;
      e.groundSampleAt?.set(_a.x, _a.z);
      e.lastProgress?.copy(e.position);
      e.pinned = false;
      e.mode = 'flow';
      posture(e, 'stand');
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
    this.snipers.clear();
    this.roped.clear();
    this.nextRope = 0;
    this.left = -1;
    this.in = 0;
  }
}
