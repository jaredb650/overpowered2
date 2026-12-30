/**
 * The door ambush (owner, 2026-12-27), on the Office only: a player who runs everywhere runs into a room whose every doorway can be shut,
 * all of them slam, and two cloakers who were already in there open fire. The doors were programmed to open when somebody in the room
 * dies. Nobody thought about who. So killing one of them is the way out, and blowing a door down is the other.
 *
 * Which rooms will do is worked out once, from the soldiers' own route graph with every door taken off it: what is left joined to one
 * side of a doorway is a room, and the doors it touches are all its doors. Anything with a gap that is no door leaks out into the
 * building and is thrown away as too big.
 */
import * as THREE from 'three';
import type { Soldier } from '../outpost/soldier';
import type { Door } from '../outpost/squad';
import type { Commander } from './index';

const DOORS: readonly [number, number] = [2, 3];
/** Square metres. */
const FLOOR: readonly [number, number] = [14, 190];
/** In a run, and a player this low is left alone. */
export const MOST_AMBUSHES = 2;
const MERCY = 0.4;
/** Metres past a doorway before he counts as in, and nobody else may stand nearer a doorway than this when they fall. */
const PAST_DOOR = 1.7;
const CLEAR = 1.1;
/** Seconds after the doors before the guns. */
const BEAT = 0.55;
/** If nobody has died by then something is wrong, and the doors open. */
const GIVE_UP = 40;

const _a = new THREE.Vector3();

export interface Room {
  doors: Door[];
  y: number;
  area: number;
  /** One key a square metre of its floor. */
  floor: Set<number>;
  spots: THREE.Vector3[];
}

const key = (x: number, z: number): number => Math.floor(x) * 4096 + Math.floor(z);

export class Ambush {
  rooms: Room[] | null = null;
  room: Room | null = null;
  state: 'idle' | 'set' | 'shut' = 'idle';
  /** Sprung this run. */
  sprung = 0;
  private men: Soldier[] = [];
  private at = 0;
  private opened = false;

  constructor(private readonly c: Commander) {}

  reset(): void {
    this.clear();
    this.sprung = 0;
  }

  private clear(): void {
    this.room = null;
    this.state = 'idle';
    this.men.length = 0;
    this.opened = false;
  }

  /** The maps it is for: one with storeys and ceilings. The Kill House's rooms have no roof, and you would climb out (owner: off there). */
  get allowed(): boolean {
    return this.c.roofed && !this.c.disabled && this.sprung < MOST_AMBUSHES;
  }

  /** Every room with two or three doors and no other way out. */
  survey(): Room[] {
    if (this.rooms) return this.rooms;
    const { o, doorList } = this.c;
    const out: Room[] = [];
    this.rooms = out;
    const known = doorList.filter(d => d.y !== undefined);
    if (known.length === 0) return out;
    for (const d of known) o.routes.setClosed(d.x, d.z, d.dx, d.dz, d.w, true, d.y);
    const claimed = new Set<string>();
    for (const d of known) for (const side of [1, -1]) {
      _a.set(d.x + d.dx * side * 1.8, d.y! + 0.1, d.z + d.dz * side * 1.8);
      const tag = `${key(_a.x, _a.z)}|${Math.round(d.y!)}`;
      if (claimed.has(tag)) continue;
      const floor = new Set<number>();
      const spots: THREE.Vector3[] = [];
      let leaks = false;
      for (const p of o.routes.reachable(_a)) {
        if (Math.abs(p.y - d.y!) > 1) { leaks = true; break; }
        const k = key(p.x, p.z);
        if (!floor.has(k)) {
          floor.add(k);
          spots.push(p.clone());
        }
        if (floor.size > FLOOR[1]) { leaks = true; break; }
      }
      for (const k of floor) claimed.add(`${k}|${Math.round(d.y!)}`);
      if (leaks || floor.size < FLOOR[0]) continue;
      const near = (x: number, z: number): boolean => {
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (floor.has(key(x + i, z + j))) return true;
        return false;
      };
      const doors = known.filter(q => Math.abs(q.y! - d.y!) < 1 && (near(q.x + q.dx * 1.5, q.z + q.dz * 1.5) || near(q.x - q.dx * 1.5, q.z - q.dz * 1.5)));
      if (doors.length < DOORS[0] || doors.length > DOORS[1]) continue;
      out.push({ doors, y: d.y!, area: floor.size, floor, spots });
    }
    for (const d of known) o.routes.setClosed(d.x, d.z, d.dx, d.dz, d.w, false, d.y);
    return out;
  }

  /** The round brings cloakers: is there a room for them? The one the players go through most, two doors before three. */
  prepare(): boolean {
    this.clear();
    if (!this.allowed) return false;
    let best: Room | null = null;
    let bestScore = -Infinity;
    const cells = this.c.books.hotCells(200);
    for (const r of this.survey()) {
      if (this.players().some(p => this.inside(r, p.position, 0))) continue;
      let visits = 0;
      for (const k of cells) if (Math.abs(k.y - r.y) < 2) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (r.floor.has(key(k.x + i - 2, k.z + j - 2))) { visits += k.visits; i = j = 4; }
      const score = Math.min(visits, 12) + (r.doors.length === 2 ? 4 : 0) + Math.random() * 2;
      if (score <= bestScore) continue;
      bestScore = score;
      best = r;
    }
    if (!best) return false;
    this.room = best;
    this.state = 'set';
    return true;
  }

  private players(): readonly { position: THREE.Vector3; alive: boolean; health: number; maxHealth: number }[] {
    const crowd = this.c.o.crowd?.players();
    return crowd ? crowd.map(p => p.player) : [this.c.w.ctx.player];
  }

  /** Is this in the room, and `past` metres clear of every one of its doorways? */
  inside(r: Room, p: THREE.Vector3, past: number): boolean {
    if (Math.abs(p.y - r.y) > 2.4 || !r.floor.has(key(p.x, p.z))) return false;
    return past <= 0 || r.doors.every(d => Math.hypot(p.x - d.x, p.z - d.z) > past);
  }

  /** A corner of the room for one of them, out of line with the doors. False when there is no room to wait in. */
  post(s: Soldier, out: THREE.Vector3): boolean {
    const r = this.room;
    if (!r || this.state !== 'set') return false;
    if (!this.men.includes(s)) this.men.push(s);
    let bestScore = -Infinity;
    for (const p of r.spots) {
      let score = Math.random();
      for (const d of r.doors) {
        const away = Math.hypot(p.x - d.x, p.z - d.z);
        // Off to the side of a doorway, so nobody sees him by looking in.
        score += Math.min(away, 6) * 0.5 + Math.min(Math.abs((p.x - d.x) * d.dz - (p.z - d.z) * d.dx), 4) * 0.6;
      }
      for (const m of this.men) if (m !== s) score += Math.min(m.e.position.distanceTo(p), 6) * 0.4;
      if (score <= bestScore) continue;
      bestScore = score;
      out.copy(p);
    }
    return bestScore > -Infinity;
  }

  /** He is one of the two it is for, and it has not gone off: he waits for the doors, not for a target. */
  wants(s: Soldier): boolean {
    return this.state !== 'idle' && this.men.includes(s);
  }

  update(now: number): void {
    const r = this.room;
    if (!r || this.state === 'idle') return;
    this.men = this.men.filter(s => s.fighting && s.e.alive);
    if (this.state === 'set') {
      // Both dead or gone before anybody came: there is no trap.
      const ready = this.men.filter(s => this.inside(r, s.e.position, 0));
      if (ready.length === 0) return;
      const players = this.players();
      if (!players.some(p => p.alive && p.health >= p.maxHealth * MERCY && this.inside(r, p.position, PAST_DOOR))) return;
      // Never on anybody: not on a player in a doorway, not on one of their own.
      if (players.some(p => p.alive && r.doors.some(d => Math.hypot(p.position.x - d.x, p.position.z - d.z) < CLEAR && Math.abs(p.position.y - r.y) < 2.4))) return;
      if (this.c.barricades.seal(r.doors, r.y) < r.doors.length) {
        this.c.barricades.open();
        this.clear();
        return;
      }
      this.sprung++;
      this.state = 'shut';
      this.at = now + BEAT;
      this.c.w.ctx.audio.play('boss_alarm', { volume: 0.5, duration: 1.4 });
      return;
    }
    if (this.at > 0 && now >= this.at) {
      this.at = 0;
      this.opened = false;
      const squad = this.men[0]?.squad;
      if (squad) this.c.cloakers.spring(squad);
      this.giveUpAt = now + GIVE_UP;
    }
    const players = this.players();
    const out = players.every(p => !p.alive || !this.inside(r, p.position, 0));
    if (this.at === 0 && (this.opened || out || this.men.length === 0 || now >= this.giveUpAt)) {
      const lived = players.some(p => p.alive);
      this.c.barricades.open();
      if (lived) this.c.noted('ambushes');
      this.clear();
    }
  }
  private giveUpAt = 0;

  /** Somebody died. If it was in the room, that is what the doors were waiting for. */
  onDeath(at: THREE.Vector3): void {
    const r = this.room;
    if (this.state !== 'shut' || !r || Math.abs(at.y - r.y) > 2.4) return;
    // A step's grace: he may have fallen against a wall or over a desk, which is no floor of anybody's.
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (r.floor.has(key(at.x + i, at.z + j))) this.opened = true;
  }
}
