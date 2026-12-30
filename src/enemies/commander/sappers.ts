/**
 * The sappers (owner, 2026-12-27): no trap appears by itself. Three men with packs walk out as the round opens and set every one of them
 * by hand, where the player spends time: mines and wires on the ground they use, bombs by the pickups they take, a prize with a bomb
 * under it, a charge on a body, and late on a whole wired room. Two work, the third covers them. Catch them early and nothing is set.
 * What is left when the round ends is cleared away, so traps never pile up.
 */
import * as THREE from 'three';
import type { KillEvent, PickupKind } from '../../core/gameplay';
import { pick, rand } from '../../core/math';
import { pose } from '../outpost/soldier';
import type { Door } from '../outpost/squad';
import type { Device } from './devices';
import type { Commander } from './index';
import type { Unit } from './units';

export type JobKind = 'mine' | 'wire' | 'pickup' | 'bait' | 'body' | 'room';

interface Job {
  kind: JobKind;
  readonly at: THREE.Vector3;
  door: Door | null;
  by: Unit | null;
}

/** Seconds on his knees over one. */
export const SETTING = 3;
/** Traps in a round, and from round 7. */
export const MOST = 6;
export const MOST_LATE = 8;
const LATE = 7;
const BAIT_FROM = 4;
const ROOM_CHARGES = 3;
/** Metres into a room before it counts as walking in, so a look round the door frame is free. */
const ROOM_DEPTH = 3.5;
const ROOM_FUSE = 3;
const ROOM_RIPPLE = 0.3;
/** Pickup charges go off this long after the pickup is taken. Long enough to leave at a run. */
const PICKUP_FUSE = 0.55;
const PICKUP_REACH = 1.8;
const BODY_REACH = 2.1;
const BODIES = 8;
/** Nothing is set this close to a player, or anywhere they could watch it being done. */
const CLEAR_OF_PLAYER = 9;
/** This close to one and in sight, he drops what he is doing and fights. */
const FIGHT_AT = 15;
/** Seconds he gives a walk before he tries another place. */
const WALK_LIMIT = 16;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();

export class Sappers {
  /** What is still to be set. */
  readonly jobs: Job[] = [];
  /** Set this round. */
  set = 0;
  /** How many he sent them out to set. */
  asked = 0;
  private men = 0;
  private shot = 0;
  private readonly bodies: THREE.Vector3[] = [];
  private bodyAt = 0;
  private readonly rigged: Device[] = [];
  private roomGroup = 0;
  private room: { min: THREE.Vector3; max: THREE.Vector3; name: string } | null = null;
  private roomUntil = -1;
  private roomStep = 0;

  constructor(private readonly c: Commander) {}

  reset(): void {
    this.sweep();
    this.bodies.length = 0;
    this.bodyAt = 0;
  }

  /** The round is over: every trap still out there goes, and so does the list. */
  sweep(): void {
    const { devices } = this.c;
    for (const d of [...devices.live]) if (d.kind !== 'tube') devices.disarm(d);
    this.jobs.length = 0;
    this.rigged.length = 0;
    this.set = this.asked = this.men = this.shot = 0;
    this.room = null;
    this.roomUntil = -1;
    this.roomGroup = this.roomStep = 0;
  }

  /** The round they come out in: what they are to set. Where is worked out as each is begun, from where the players are by then. */
  orders(wave: number): void {
    const most = wave >= LATE ? MOST_LATE : MOST;
    const list: JobKind[] = ['mine', 'pickup', 'wire', 'mine', 'pickup', 'body'];
    if (wave >= BAIT_FROM) list.splice(3, 0, 'bait');
    if (wave >= LATE) list.splice(2, 0, 'room', 'room', 'room');
    this.jobs.length = 0;
    for (const kind of list.slice(0, most)) this.jobs.push({ kind, at: new THREE.Vector3(), door: null, by: null });
    this.asked = this.jobs.length;
  }

  // ---- The men --------------------------------------------------------------------------------------------------------

  tick(u: Unit, now: number): void {
    const { c } = this;
    const { s } = u;
    const e = s.e;
    if (u.step === 0) {
      u.step = 1;
      this.men++;
      u.until = 0;
    }
    if (this.jobs.length === 0) {
      this.free(u);
      c.units.stand(u);
      return;
    }
    if (e.dist < FIGHT_AT && e.hasLos) {
      this.free(u);
      this.drop(u);
      return;
    }
    // The last of them covers the others, unless he is all there is.
    const mates = c.units.list.filter(x => x.kind === 'sapper' && x.s.fighting && x.s.e.alive);
    if (mates.length > 1 && mates[mates.length - 1] === u) {
      const lead = mates[0]!;
      this.drop(u);
      _a.set(lead.s.e.position.x + 2.6, lead.s.e.position.y, lead.s.e.position.z + 1.8);
      if (e.position.distanceTo(lead.s.e.position) > 6 && c.w.ctx.world.nav.nearest(_a, 3, _b)) {
        u.post.copy(_b);
        c.units.goTo(u, 1);
      }
      return;
    }
    let job = this.jobs.find(j => j.by === u) ?? null;
    if (!job) {
      job = this.next(u);
      if (!job) return;
      u.post.copy(job.at);
      u.arrived = false;
      u.until = now + WALK_LIMIT;
      u.placed = true;
      return;
    }
    if (u.pose) {
      if (now < u.until) return;
      this.free(u);
      this.jobs.splice(this.jobs.indexOf(job), 1);
      if (this.lay(job)) this.set++;
      return;
    }
    c.units.goTo(u, 1);
    if (u.arrived) {
      if (this.watched(job.at)) {
        this.drop(u);
        return;
      }
      u.pose = 'kneelBy';
      u.until = now + SETTING;
      e.thinkAt = 0;
      e.behaviourUntil = 0;
      c.w.ctx.audio.play('gear_rustle', { position: e.center, volume: 1, pitch: 0.9 });
      c.w.ctx.audio.play('bomber_beep', { position: e.center, volume: 0.3, pitch: 0.8 });
    } else if (now >= u.until) this.drop(u);
  }

  /** He leaves this one for somebody else, or for later. */
  private drop(u: Unit): void {
    for (const j of this.jobs) if (j.by === u) j.by = null;
  }

  private free(u: Unit): void {
    if (!u.pose) return;
    u.pose = null;
    pose(u.s.e, 'stand');
    u.s.e.thinkAt = 0;
    u.s.e.behaviourUntil = 0;
  }

  /** Off the list, dead or standing down. All of them shot before half of it was set, and he has something to say about it. */
  left(u: Unit): void {
    if (u.kind !== 'sapper') return;
    this.drop(u);
    if (u.s.e.alive) return;
    this.shot++;
    if (this.shot === 3 && this.set * 2 <= this.asked) this.c.noted('sappersShot', 3);
  }

  /** The next thing to set, with a place for it. One there is no place for just now goes to the back. */
  private next(u: Unit): Job | null {
    for (let i = 0; i < this.jobs.length; i++) {
      const j = this.jobs[i]!;
      if (j.by || !this.place(j)) continue;
      j.by = u;
      return j;
    }
    return null;
  }

  // ---- Where ----------------------------------------------------------------------------------------------------------

  /** True when a player could see this spot, or is near it. */
  watched(at: THREE.Vector3): boolean {
    const { w, o } = this.c;
    _d.copy(at);
    _d.y += 0.5;
    if (o.crowd?.players()) return o.playerDistance(at) < CLEAR_OF_PLAYER || o.seenByAny(_d);
    return at.distanceTo(w.player.position) < CLEAR_OF_PLAYER || w.director.clearLine(_d, w.player.eye);
  }

  private occupied(at: THREE.Vector3, reach: number): boolean {
    for (const d of this.c.devices.live) if (d.position.distanceTo(at) < reach) return true;
    for (const j of this.jobs) if (j.by && j.at.distanceTo(at) < reach) return true;
    return false;
  }

  private ground(out: THREE.Vector3): boolean {
    const { books, posts, w } = this.c;
    for (const cell of books.hotCells(14)) {
      out.set(cell.x + rand(-1, 1), cell.y, cell.z + rand(-1, 1));
      if (!w.ctx.world.nav.nearest(out, 2, out) || this.occupied(out, 4) || this.watched(out)) continue;
      return true;
    }
    return posts.farRoom(14, out) && !this.occupied(out, 4) && !this.watched(out);
  }

  private place(j: Job): boolean {
    const { c } = this;
    const { nav } = c.w.ctx.world;
    switch (j.kind) {
      case 'mine': return this.ground(j.at);
      case 'wire': {
        for (const i of c.books.hotDoors(8)) {
          const door = c.doorList[i];
          if (!door || !c.posts.doorFloor(door, _a) || this.occupied(_a, 2) || this.watched(_a)) continue;
          j.at.copy(_a);
          j.door = door;
          return true;
        }
        return false;
      }
      case 'pickup': {
        const list = c.w.ctx.progression.pickups;
        if (!Array.isArray(list)) return false;
        for (const p of list) {
          if (!p.active || this.occupied(p.position, 1.5) || this.watched(p.position)) continue;
          _a.set(p.position.x + 0.55, p.position.y, p.position.z + 0.3);
          if (!nav.nearest(_a, 1.5, _a)) continue;
          j.at.copy(_a);
          return true;
        }
        return false;
      }
      case 'bait': return this.ground(j.at);
      case 'body': {
        for (const at of this.bodies) {
          if (this.occupied(at, 2) || this.watched(at) || !nav.nearest(at, 2, _a)) continue;
          j.at.copy(_a);
          return true;
        }
        return false;
      }
      case 'room': return this.roomSpot(j.at);
    }
  }

  /** A place on the floor of the room the player likes, the same room for all three. */
  private roomSpot(out: THREE.Vector3): boolean {
    const { c } = this;
    const { world } = c.w.ctx;
    if (!this.room) {
      const rooms = world.zones.filter(z => z.id.includes('room'));
      const zone = rooms.find(z => z.name === c.lastRoom) ?? (rooms.length > 0 ? pick(rooms) : undefined);
      if (!zone) return false;
      this.room = { min: zone.bounds.min, max: zone.bounds.max, name: zone.name };
      this.roomGroup = c.devices.newGroup();
    }
    const { min, max } = this.room;
    _a.set(rand(min.x + 2, max.x - 2), min.y + 0.2, rand(min.z + 2, max.z - 2));
    if (!world.nav.nearest(_a, 4, _a) || this.occupied(_a, 2.5) || this.watched(_a)) return false;
    out.copy(_a);
    return true;
  }

  // ---- What -----------------------------------------------------------------------------------------------------------

  private lay(j: Job): boolean {
    const { c } = this;
    const { devices } = c;
    c.w.ctx.audio.play('grenade_pin', { position: j.at, volume: 0.8, pitch: 0.7 });
    switch (j.kind) {
      case 'mine':
        devices.mine(j.at);
        return true;
      case 'wire': {
        const door = j.door!;
        const half = door.w / 2 - 0.12;
        _b.set(j.at.x - door.dz * half, j.at.y, j.at.z + door.dx * half);
        _c.set(j.at.x + door.dz * half, j.at.y, j.at.z - door.dx * half);
        devices.tripwire(_b, _c);
        return true;
      }
      case 'bait':
        c.w.ctx.progression.spawnPickup('megaHealth', j.at);
        _a.set(j.at.x + 0.6, j.at.y, j.at.z + 0.35);
        if (!c.w.ctx.world.nav.nearest(_a, 1.2, _a)) _a.copy(j.at);
        this.rigged.push(devices.charge(_a, 'rigged', 0));
        return true;
      case 'pickup':
        this.rigged.push(devices.charge(j.at, 'rigged', 0));
        return true;
      case 'body':
        devices.charge(j.at, 'rigged', BODY_REACH);
        return true;
      case 'room':
        devices.charge(j.at, 'rigged', 0).group = this.roomGroup;
        return true;
    }
  }

  /** A player just took a pickup. If it was rigged, the charge beside it lets them know. */
  onPickup(_kind: PickupKind, at: THREE.Vector3): void {
    for (const d of this.rigged) {
      if (d.live && !d.lit && d.position.distanceTo(at) < PICKUP_REACH) {
        this.c.devices.trigger(d, PICKUP_FUSE);
        this.c.w.ctx.audio.play('bomber_beep', { position: d.position, pitch: 1.8 });
      }
    }
  }

  onKilled(k: KillEvent): void {
    const p = this.bodies[this.bodyAt % BODIES] ?? (this.bodies[this.bodyAt % BODIES] = new THREE.Vector3());
    p.copy(k.enemy.position);
    this.bodyAt++;
  }

  update(): void {
    if (this.room) this.watchRoom(this.c.w.now);
  }

  private get wired(): number {
    let n = 0;
    for (const d of this.c.devices.live) if (d.group === this.roomGroup && this.roomGroup > 0) n++;
    return n;
  }

  private watchRoom(now: number): void {
    const { c } = this;
    const { w, devices, o } = c;
    const room = this.room!;
    if (this.roomUntil < 0) {
      if (this.wired < ROOM_CHARGES - 1) return;
      const within = (q: THREE.Vector3): boolean => q.y > room.min.y - 1 && q.y < room.max.y + 0.5
        && q.x > room.min.x + ROOM_DEPTH && q.x < room.max.x - ROOM_DEPTH && q.z > room.min.z + ROOM_DEPTH && q.z < room.max.z - ROOM_DEPTH;
      let p = w.player.position;
      let inside = within(p);
      // Co-op: the room is wired for whoever walks into it.
      const crowd = inside ? undefined : o.crowd?.players();
      if (crowd) for (const q of crowd) if (q.player.alive && within(q.player.position)) { p = q.player.position; inside = true; break; }
      if (!inside) return;
      this.roomUntil = now + ROOM_FUSE;
      this.roomStep = 0;
      w.ctx.audio.play('siren_loop', { volume: 0.7, duration: ROOM_FUSE });
      w.ctx.audio.play('boss_alarm', { volume: 0.5, duration: ROOM_FUSE });
      c.radio('radio.room.armed', null, { room: room.name });
      o.noise(p, 18);
      return;
    }
    if (now < this.roomUntil) return;
    for (const d of devices.live) {
      if (d.group !== this.roomGroup || d.lit) continue;
      devices.trigger(d, 0.05 + this.roomStep++ * ROOM_RIPPLE);
    }
    this.room = null;
    this.roomUntil = -1;
  }
}
