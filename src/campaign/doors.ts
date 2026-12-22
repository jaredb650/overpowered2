/**
 * Scripted doors and gates. A leaf is a real collider that moves, in the way the Crucible's crushers do, and a shut door leaves the
 * soldiers' and the squad's route graphs, so nobody plans a walk through it.
 *
 * A leaf that would close on the player stops above them and waits, so a closing door can never bury anyone in it. It waits a few
 * seconds for any of the player's men who are nearly through, as well, and anyone else still under it is walked clear. The men it does
 * shut out are brought round by `KeepUp` (keepUp.ts).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import { MOVE } from '../player/tuning';
import type { Ally } from '../allies/ally';
import type { RouteFinder } from '../enemies/outpost/routes';
import { followsPlayer } from './keepUp';
import type { DoorDef } from './types';

const THICK = 0.3;
/** Metres either side of the leaf that count as under it. Tighter than a body pressed against it, which must not hold a door up. */
const UNDER = 0.5;
/** Past the end of a door's width, the player is beside it. */
const BESIDE = 0.6;
/** Shut enough that nobody can be routed through it. */
const ROUTE_SHUT = 0.5;
/** Held for the squad: still a way through, and still over a man's head. */
const HOLD_OPEN = 0.55;
/** A man this near the opening can run through it in the time the door waits. */
const NEARLY = 14;
const HOLD_SECONDS = 4;
/** How fast someone under a leaf is walked out from under it, and how far. */
const CLEAR_SPEED = 2.4;
const CLEAR = UNDER + 0.35;

const _c = new THREE.Vector3();
const _h = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Every route finder anybody on this page walks by. A page with no soldiers has only the squad's own, and that not before its first man. */
export function floors(ctx: Ctx): RouteFinder[] {
  const soldiers = (ctx.enemies as unknown as { outpost?: { routes: RouteFinder } | null }).outpost?.routes;
  return [...new Set([soldiers, ctx.allies?.routes])].filter(r => !!r);
}

interface Part {
  mesh: THREE.Mesh;
  collider: RAPIER.Collider;
  /** Which way this part goes along the door's width, for a slide or a split. */
  side: number;
}

// Trim is in leaf space so the bottom stripe rides the rising edge of a
// shutter and both halves of the gate keep their lights when they part.
function panelTrim(leaf: THREE.Mesh, ctx: Ctx): void {
  const ribs = new THREE.InstancedMesh(leaf.geometry, ctx.render.materials.world('steelDark'), 7);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) {
    ribs.setMatrixAt(i, matrix.makeScale(1, 0.018, 1.15).setPosition(0, -0.32 + i * 0.18, 0));
  }
  for (let i = 0; i < 2; i++) ribs.setMatrixAt(5 + i, matrix.makeScale(0.04, 1, 1.2).setPosition(i ? -0.45 : 0.45, 0, 0));
  const stripe = new THREE.Mesh(leaf.geometry, ctx.render.materials.world('hazard'));
  stripe.scale.set(1, 0.11, 1.22);
  stripe.position.y = -0.43;
  const light = new THREE.Mesh(leaf.geometry, ctx.render.materials.world('emissiveOrange'));
  light.scale.set(0.46, 0.022, 1.12);
  light.position.y = -0.36;
  leaf.add(ribs, stripe, light);
}

class Door {
  readonly parts: Part[] = [];
  open: number;
  target: number;
  /** Share per second. */
  rate = 0;
  done: (() => void) | null = null;
  /** Shutting: which side the player was on when it began (the sign along `through`), and how long it has waited for the squad. */
  side = 0;
  held = 0;
  /** Unit vector along the width. */
  readonly across = new THREE.Vector3();
  readonly through = new THREE.Vector3();

  constructor(readonly def: DoorDef, ctx: Ctx, material: THREE.Material) {
    this.open = this.target = def.start;
    const { yaw, kind } = def;
    this.through.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.across.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _q.setFromAxisAngle(UP, yaw);
    // A mirror finish on the central pane reflects the player's light
    // straight into the camera and completely masks the boarding animation.
    if (def.look === 'glass') {
      material = new THREE.MeshBasicMaterial({ color: 0x416575, transparent: true, opacity: 0.12, depthWrite: false });
    }
    const sides = kind === 'split' ? [-1, 1] : [1];
    for (const side of sides) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
      if (def.look === 'panel') panelTrim(mesh, ctx);
      mesh.quaternion.copy(_q);
      mesh.castShadow = mesh.receiveShadow = def.look !== 'glass';
      ctx.render.scene.add(mesh);
      _c.set(...def.at);
      _h.set(def.width / 2, def.height / 2, THICK / 2);
      const collider = ctx.physics.addStaticBox(_c, _h, _q, 'metal');
      this.parts.push({ mesh, collider, side });
    }
    this.place();
  }

  /** A shutter rolls up into its lintel, so its bottom edge rises and its top never moves. Leaves slide away whole. */
  place(): void {
    const { def, open } = this;
    const [x, y, z] = def.at;
    for (const p of this.parts) {
      let width = def.width;
      let height = def.height;
      _c.set(x, y + def.height / 2, z);
      if (def.kind === 'shutter') {
        height = Math.max(def.height * (1 - open), 0.02);
        _c.y = y + def.height - height / 2;
      } else {
        const share = def.kind === 'split' ? 0.5 : 1;
        width = def.width * share;
        const shift = (open + (def.kind === 'split' ? 0.5 : 0)) * width * p.side;
        _c.addScaledVector(this.across, shift);
      }
      p.mesh.visible = def.kind !== 'shutter' || open < 1;
      p.mesh.position.copy(_c);
      p.mesh.scale.set(width, height, THICK);
      p.collider.setTranslation(_c);
      p.collider.setHalfExtents(_h.set(width / 2, height / 2, THICK / 2));
    }
  }
}

export class Doors {
  private readonly doors = new Map<string, Door>();
  private moving = 0;
  private floor: RouteFinder | null | undefined;

  constructor(private readonly ctx: Ctx, private readonly squad: readonly Ally[] = []) {}

  /** `seconds` of 0 puts it there now. */
  set(id: string, def: DoorDef, open: number, seconds: number, done: () => void): void {
    const { ctx } = this;
    let door = this.doors.get(id);
    if (!door) {
      door = new Door(def, ctx, ctx.render.materials.world(def.look ?? 'hazard'));
      this.doors.set(id, door);
    }
    door.target = clamp(open);
    if (door.target < door.open) {
      door.side = Math.sign(this.along(door, ctx.player.position)) || 1;
      door.held = 0;
      // Everyone comes through a door that shuts for good, a man told to stand somewhere included.
      if (def.seals && seconds > 0) for (const a of this.squad) if (a.order === 'post' && !a.detached && !a.scriptedGoal) ctx.allies?.setOrder(a, 'follow');
    }
    if (seconds <= 0 || door.target === door.open) {
      door.open = door.target;
      if (door.open < ROUTE_SHUT) this.clearUnder(door, Infinity);
      door.place();
      this.route(door);
      this.settle(door, false);
      done();
      return;
    }
    this.route(door);
    const interrupted = door.done;
    if (!interrupted) this.moving++;
    door.rate = Math.abs(door.target - door.open) / seconds;
    door.done = done;
    interrupted?.();
    _v.set(...def.at);
    ctx.audio.play('crusher_rise', { position: _v });
  }

  private route(door: Door): void {
    const { def, through } = door;
    // Shutting, the way through is there until the leaf is really down, so the men on it finish their walk.
    const shut = Math.max(door.target, door.open) < ROUTE_SHUT;
    for (const r of floors(this.ctx)) r.setClosed(def.at[0], def.at[2], through.x, through.z, def.width, shut, def.at[1]);
  }

  private settle(door: Door, loud: boolean): void {
    if (door.done) this.moving--;
    const done = door.done;
    door.done = null;
    if (loud && door.open < 0.02) {
      const { ctx } = this;
      _v.set(...door.def.at);
      ctx.fx.dust(_v, UP, 3);
      ctx.camera.addTrauma(0.12);
      ctx.audio.play('crusher_slam', { position: _v, volume: 0.8 });
      ctx.audio.play('metal_clang', { position: _v, pitch: 0.6 });
    }
    done?.();
  }

  /** Metres through the door from its leaf, along the way it faces. */
  private along(door: Door, p: THREE.Vector3): number {
    return (p.x - door.def.at[0]) * door.through.x + (p.z - door.def.at[2]) * door.through.z;
  }

  private under(door: Door, p: THREE.Vector3): boolean {
    const { def, across } = door;
    return Math.abs(this.along(door, p)) < CLEAR && p.y > def.at[1] - 1.5 && p.y < def.at[1] + def.height
      && Math.abs((p.x - def.at[0]) * across.x + (p.z - def.at[2]) * across.z) < def.width / 2 + 0.3;
  }

  /** One of the player's men on the wrong side and nearly here. */
  private squadComing(door: Door): boolean {
    for (const a of this.squad) {
      const p = a.body.position;
      if (!followsPlayer(a) || this.along(door, p) * door.side > CLEAR) continue;
      if (Math.abs(p.y - door.def.at[1]) < 3 && Math.hypot(p.x - door.def.at[0], p.z - door.def.at[2]) < NEARLY) return true;
    }
    return false;
  }

  /** Walks everyone under the leaf out from under it, up to `step` metres: the squad to the player's side, anyone else the short way. True if it is not clear yet. */
  private clearUnder(door: Door, step: number): boolean {
    let busy = false;
    const move = (p: THREE.Vector3, side: number): void => {
      if (!this.under(door, p)) return;
      const left = CLEAR + 0.02 - this.along(door, p) * side;
      p.addScaledVector(door.through, side * Math.min(step, left));
      if (step < left) busy = true;
    };
    for (const a of this.ctx.allies?.allies ?? []) {
      if (a.state !== 'dead') move(a.body.position, this.squad.includes(a) ? door.side : Math.sign(this.along(door, a.body.position)) || 1);
    }
    for (const e of this.ctx.enemies.alive ?? []) if (!e.isBoss) move(e.position, Math.sign(this.along(door, e.position)) || 1);
    return busy;
  }

  /** How open a shutting door has to stay this frame, whatever it was told. 0 for no reason to wait. */
  private waits(door: Door, dt: number): number {
    if (door.target >= ROUTE_SHUT) return 0;
    if (door.def.seals && this.along(door, this.ctx.player.position) * door.side < 0) return HOLD_OPEN;
    if (door.open >= ROUTE_SHUT && door.held < HOLD_SECONDS && this.squadComing(door)) {
      door.held += dt;
      return HOLD_OPEN;
    }
    // A leaf over head height has not reached anyone yet.
    if (door.def.kind === 'shutter' && door.open * door.def.height > MOVE.standHeight + 0.4) return 0;
    return this.clearUnder(door, CLEAR_SPEED * dt) ? door.open : 0;
  }

  /** Lowest the shutter's edge may come with the player under it, or 0 when they are clear. */
  private headroom(door: Door): number {
    const { player } = this.ctx;
    const { def, through, across } = door;
    _v.copy(player.position).sub(_c.set(...def.at));
    if (Math.abs(_v.dot(through)) > UNDER || Math.abs(_v.dot(across)) > def.width / 2 + BESIDE) return 0;
    const body = player.sliding || player.crouched ? MOVE.crouchHeight : MOVE.standHeight;
    return _v.y + body + 0.08;
  }

  update(dt: number): void {
    // The squad's floor is made with its first man, after the doors were set.
    if (this.floor !== this.ctx.allies?.routes) {
      this.floor = this.ctx.allies?.routes;
      for (const door of this.doors.values()) this.route(door);
    }
    if (this.moving === 0) return;
    for (const door of this.doors.values()) {
      if (!door.done) continue;
      const closing = door.target < door.open;
      const step = door.rate * dt;
      let next = closing ? Math.max(door.target, door.open - step) : Math.min(door.target, door.open + step);
      if (closing) {
        const clearance = this.headroom(door);
        if (clearance > 0) next = Math.max(next, door.def.kind === 'shutter' ? Math.min(door.open, clearance / door.def.height) : door.open);
        // A door already lower than it should wait at rises back to it: the player is on the wrong side of a door that shuts for good.
        const hold = this.waits(door, dt);
        if (next < hold) next = Math.min(hold, door.open + step);
      }
      const passed = (door.open < ROUTE_SHUT) !== (next < ROUTE_SHUT);
      door.open = next;
      door.place();
      if (passed) this.route(door);
      if (door.open === door.target) this.settle(door, true);
    }
  }
}
