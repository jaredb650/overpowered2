/**
 * Bots that keep a server from standing empty (docs/proposals/pvp.md, "Bot Backfill"). `--bots N` (or the `bot_backfill`
 * mutator) keeps at least N players in the match: bots fill the difference and step aside, one for one, as people join.
 *
 * A bot is an ordinary player record that the server drives instead of a socket. It goes through the same doors as a
 * person: its shots are judged by the same hit check with the same fire rate and magazine, it takes the same damage, it
 * captures a point by standing on it and plants a bomb by holding [E].
 *
 *   where to go    the mode's own answer first (a point to take, the hill, a flag, a bomb site), then a power weapon pad
 *                  that is ready and close, then somewhere the enemy spawns
 *   how to get there  a graph of the layout's own places (spawns, points, pads) joined wherever a person could walk a
 *                  straight line between two of them, searched for the shortest way; the last stretch is walked straight
 *   the ground     every step is put on the floor `physics.groundHeightAt` finds, refuses a wall in front of it or a
 *                  drop too far to survive, and slides along what it cannot pass
 *   fighting       sees an enemy only with a clear line to them; waits a human's reaction time before the first shot;
 *                  aims at a point that wanders round the target, more with distance; fires in bursts
 *
 * No slow motion, no knowledge a player would not have: a bot does not see through walls.
 */
import type { WeaponId } from '../../src/core/gameplay';
import { PVP_BUTTON } from '../../src/net/pvpWire';
import { PVP_WEAPON_STATS } from '../../src/pvp/balance';
import { PVP_PLAYER_FLAG, type PvpMapLayout, type PvpTeam } from '../../src/pvp/types';
import type { HeadlessPhysics } from '../../src/world/kit/nullKit';
import type { BotGoal } from '../modes/types';
import { aimDir, EYE_STAND, yawPitchOf, type Vec3 } from './lagcomp';

export const BOT_NAMES: readonly string[] = [
  'AUDITOR-7', 'CLERK-12', 'NOTARY-3', 'BAILIFF-9', 'ASSESSOR-4', 'REGISTRAR-8', 'ADJUSTER-2', 'ACTUARY-6', 'PROCTOR-5', 'USHER-11',
  'ARCHIVIST-1', 'TELLER-14', 'COURIER-10', 'WARDEN-13', 'SURVEYOR-15', 'STEWARD-16', 'MARSHAL-17', 'CENSOR-18', 'BURSAR-19', 'ENVOY-20',
  'PROVOST-21', 'SEXTON-22', 'BEADLE-23', 'REEVE-24', 'SCRIVENER-25', 'TALLYMAN-26', 'FACTOR-27', 'CHANDLER-28', 'VERGER-29', 'ALMONER-30',
  'CATCHPOLE-31', 'SUMNER-32',
];

export const BOT = {
  speed: 6.2,
  /** Metres a bot looks for a fight in. */
  sightM: 70,
  /** Radians a second it can turn its aim. */
  turnRate: 7,
  /** Seconds from first seeing an enemy to the first shot: the least and the most. */
  reactSec: [0.26, 0.48] as readonly [number, number],
  /** Metres its aim wanders off the target at point blank, and metres more for each metre of distance. */
  aimError: 0.26,
  aimErrorPerM: 0.017,
  /** The step it will climb, and the furthest it will drop: nobody is hurt by a fall here, only by falling out of the map. */
  maxDropM: 40,
  maxStepM: 0.62,
  /** A drop of more than this is a jump, not a step: the bot falls it rather than appearing at the bottom. */
  stepDownM: 1.1,
  gravity: 22,
} as const;

/** What a bot reads and writes of its own player record, and reads of everybody else's. */
export interface BotActor {
  readonly slot: number;
  team: PvpTeam;
  readonly alive: boolean;
  readonly bot: boolean;
  pos: number[];
  vel: number[];
  yaw: number;
  pitch: number;
  buttons: number;
  moveX: number;
  moveZ: number;
  /** `PVP_PLAYER_FLAG` bits a client would report of itself: airborne, firing. */
  flags: number;
  weaponId: WeaponId | null;
  readonly vehicleSlot: number;
  readonly spawnShieldUntilMs: number;
  readonly jumpPadAtMs: number;
  readonly loadout: { rifle: WeaponId; shotgun: WeaponId; pistol: WeaponId };
  readonly carried: readonly { weapon: WeaponId; mag: number; reserve: number }[];
}

export interface BotHost {
  readonly timeMs: number;
  readonly physics: HeadlessPhysics | null;
  readonly layout: PvpMapLayout;
  readonly ffa: boolean;
  /** Below this height is death: a floor down there is no floor to drop to. */
  readonly killY: number;
  /** The map's playable box: the floor inside it is what the bots learn their way round. */
  readonly bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  actors(): Iterable<BotActor>;
  actor(slot: number): BotActor | null;
  /** The mode's wish for this bot. */
  goalFor(bot: BotActor): BotGoal | null;
  /** Weapon pads with something on them now. */
  readyPads(): readonly (readonly number[])[];
  /** Pulls the trigger. The server judges it as it would a person's shot. False: it did not fire (empty, too soon). */
  fire(bot: BotActor, weapon: WeaponId, origin: Vec3, dir: Vec3): boolean;
  /** Rounds in the magazine of a gun the bot holds. */
  magazine(bot: BotActor, weapon: WeaponId): number;
  reload(bot: BotActor, weapon: WeaponId): void;
  /** False between rounds: nobody shoots. */
  fighting(): boolean;
  random(): number;
}

interface Brain {
  goal: BotGoal | null;
  goalAtMs: number;
  path: Vec3[];
  at: number;
  target: number;
  seenAtMs: number;
  thinkAtMs: number;
  nextShotMs: number;
  burst: number;
  aimOff: Vec3;
  aimAtMs: number;
  strafe: number;
  strafeUntilMs: number;
  stuckSec: number;
  /** In the air off a jump pad. */
  flying: boolean;
  skill: number;
}

// ---------------------------------------------------------------------------------------------
// The graph a bot finds its way on
// ---------------------------------------------------------------------------------------------

/** Metres between two samples of a line that is being checked for walking. Close enough that a ramp is not a wall. */
const SAMPLE_M = 0.75;

/**
 * Could a person walk the straight line from `a` to `b`? Every `SAMPLE_M` there must be a floor above `minY`, no more than
 * a step up from the last (down is free: a drop is one way), with no wall between the two samples, and the line must end
 * on `b`'s own floor.
 */
export function walkable(physics: HeadlessPhysics, a: readonly number[], b: readonly number[], maxLen = 90, minY = -Infinity): boolean {
  const dx = b[0]! - a[0]!, dz = b[2]! - a[2]!;
  const len = Math.hypot(dx, dz);
  if (len > maxLen) return false;
  if (len < 0.05) return Math.abs(b[1]! - a[1]!) < 1;
  const steps = Math.max(1, Math.ceil(len / SAMPLE_M));
  let px = a[0]!, py = a[1]!, pz = a[2]!;
  const from = { x: 0, y: 0, z: 0 }, dir = { x: dx / len, y: 0, z: dz / len };
  for (let i = 1; i <= steps; i++) {
    const x = a[0]! + (dx * i) / steps, z = a[2]! + (dz * i) / steps;
    const y = physics.groundHeightAt(x, z, py + 1.3, 1.3 + BOT.maxDropM);
    if (y === null || y <= minY || y - py > BOT.maxStepM) return false;
    from.x = px; from.y = Math.max(py, y) + 0.9; from.z = pz;
    if (physics.castRay(from, dir, Math.hypot(x - px, z - pz)) !== null) return false;
    px = x; py = y; pz = z;
  }
  return Math.abs(py - b[1]!) < 1.2;
}

/** The most nodes a graph holds, the layout's own places included. */
export const NAV_MAX_NODES = 4000;

/**
 * A map's floor as a graph: the layout's own places (objectives, spawns, pads) and a grid of points sampled from every
 * floor under the sky, joined wherever a person could walk a straight line from one to the next. A drop is a one-way
 * line. A room whose door no line of the grid happened to cross is joined to the rest by longer lines tried just for it.
 * Built once a map, the first time a bot needs it: a few tenths of a second on a small map, about a second on Iron Front.
 */
export class BotNav {
  readonly nodes: Vec3[] = [];
  readonly edges: { to: number; cost: number }[][] = [];
  /** Milliseconds the build took. */
  buildMs = 0;

  private readonly pads: readonly { pos: readonly number[]; radius: number; velocity: readonly number[] }[];
  /** The node standing on each jump pad: a walk on to it is a flight to wherever the pad throws. */
  readonly padNodes = new Set<number>();

  /** Metres between the sampled points. 0: the layout's places only (no bounds were given). */
  readonly spacing: number;

  constructor(
    layout: PvpMapLayout, private readonly physics: HeadlessPhysics | null, private readonly minY = -Infinity,
    bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number } | null = null, maxNodes = NAV_MAX_NODES,
  ) {
    const started = performance.now();
    this.pads = layout.jumpPads ?? [];
    const add = (p: readonly number[], apart = 2.2): void => {
      if (this.nodes.length >= maxNodes) return;
      // Two places a couple of metres apart are one place to walk to.
      for (const n of this.nodes) if (Math.abs(n[1] - p[1]!) < 1.5 && Math.hypot(n[0] - p[0]!, n[2] - p[2]!) < apart) return;
      this.nodes.push([p[0]!, p[1]!, p[2]!]);
    };
    // Objectives first, so a cap on the nodes never drops one of them.
    for (const c of layout.controlPoints ?? []) add(c.pos);
    if (layout.flagSpawns) { add(layout.flagSpawns.a); add(layout.flagSpawns.b); }
    for (const s of layout.bombSites ?? []) add(s.pos);
    for (const s of [...layout.spawnsA, ...layout.spawnsB, ...layout.spawnsFfa]) add(s.pos);
    for (const w of layout.weaponPickups) add(w.pos);
    for (const c of layout.capsules) add(c.pos);
    /** The layout's own places come first in `nodes`: this many of them. */
    const places = this.nodes.length;
    // Then the floor itself: a grid of points, on every floor a column passes through, with room to stand.
    const area = bounds ? (bounds.x1 - bounds.x0) * (bounds.z1 - bounds.z0) : 0;
    this.spacing = bounds && physics ? Math.max(3.5, Math.sqrt(area / 2200)) : 0;
    if (bounds && physics && this.spacing > 0) {
      const down = { x: 0, y: -1, z: 0 }, up = { x: 0, y: 1, z: 0 };
      const from = { x: 0, y: 0, z: 0 };
      const floorMin = Math.max(minY, bounds.y0);
      for (let x = bounds.x0 + this.spacing / 2; x < bounds.x1; x += this.spacing) {
        for (let z = bounds.z0 + this.spacing / 2; z < bounds.z1; z += this.spacing) {
          let top = bounds.y1 - 1;
          for (let layer = 0; layer < 3 && top > floorMin; layer++) {
            from.x = x; from.y = top; from.z = z;
            const hit = physics.castRay(from, down, top - floorMin);
            if (!hit) break;
            // Started inside something solid: look again from a little lower.
            if (hit.dist < 0.05) { top -= 0.7; layer--; if (top <= floorMin) break; continue; }
            const y = top - hit.dist;
            top = y - 0.7;
            if (y <= floorMin + 0.01 || physics.surfaceOf(hit.colliderHandle) === 'lava') continue;
            // Room to stand: nothing within a person's height above it.
            from.y = y + 0.15;
            if (physics.castRay(from, up, 1.75) !== null) continue;
            add([x, y, z], this.spacing * 0.45);
          }
        }
      }
    }
    // A sampled point is joined to the ones next to it; one of the layout's own places a little further, since it may
    // stand in a room the grid has only a point or two in.
    const own = places;
    const near = this.spacing > 0 ? this.spacing * 1.65 : layout.archetype === 'combined_arms' ? 75 : 48;
    const long = this.spacing > 0 ? this.spacing * 3.2 : near;
    for (let i = 0; i < this.nodes.length; i++) this.edges.push([]);
    if (physics) {
      // A grid of buckets, so each node is only tried against the ones near it.
      const cell = Math.max(long, 8);
      const buckets = new Map<string, number[]>();
      this.nodes.forEach((n, i) => { const k = `${Math.floor(n[0] / cell)},${Math.floor(n[2] / cell)}`; const list = buckets.get(k); if (list) list.push(i); else buckets.set(k, [i]); });
      const around = (a: Vec3, visit: (j: number, d: number) => void): void => {
        const cx = Math.floor(a[0] / cell), cz = Math.floor(a[2] / cell);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) for (const j of buckets.get(`${gx},${gz}`) ?? []) {
          const b = this.nodes[j]!;
          visit(j, Math.hypot(a[0] - b[0], a[2] - b[2]));
        }
      };
      const linked = new Set<number>();
      const join = (i: number, j: number, d: number, reach: number): void => {
        const pair = i < j ? i * 65536 + j : j * 65536 + i;
        if (linked.has(pair)) return;
        linked.add(pair);
        const a = this.nodes[i]!, b = this.nodes[j]!;
        if (!this.clearOfPads(a, b)) return;
        // A line is only an edge if it can be walked: often one way and not the other (a drop).
        if (walkable(physics, a, b, reach, minY)) this.edges[i]!.push({ to: j, cost: d });
        if (walkable(physics, b, a, reach, minY)) this.edges[j]!.push({ to: i, cost: d });
      };
      for (let i = 0; i < this.nodes.length; i++) {
        const reach = i < own ? long : near;
        around(this.nodes[i]!, (j, d) => { if (j !== i && d <= (j < own ? long : reach) && (j > i || d > near)) join(i, j, d, long); });
      }
      // The jump pads: each is a place of its own. Walk on to it from beside it, and the only way on from it is the
      // flight to wherever it lands, which is how the upper decks of a tower are reached at all.
      for (const pad of this.pads) {
        const land = this.landing(pad);
        if (!land || this.nodes.length >= maxNodes + 64) continue;
        const at = this.nodes.length;
        this.nodes.push([pad.pos[0]!, pad.pos[1]!, pad.pos[2]!]);
        this.edges.push([]);
        this.padNodes.add(at);
        for (let i = 0; i < at; i++) {
          if (this.padNodes.has(i)) continue;
          const a = this.nodes[i]!;
          const d = Math.hypot(a[0] - pad.pos[0]!, a[2] - pad.pos[2]!);
          if (d <= near && walkable(physics, a, pad.pos, near, minY)) this.edges[i]!.push({ to: at, cost: d });
        }
        let best = -1, bestD = Math.max(8, this.spacing * 2);
        for (let i = 0; i < at; i++) {
          if (this.padNodes.has(i)) continue;
          const b = this.nodes[i]!;
          const d = Math.hypot(b[0] - land[0], b[2] - land[2]);
          if (d < bestD && Math.abs(b[1] - land[1]) < 1.2 && walkable(physics, land, b, bestD + 1, minY)) { bestD = d; best = i; }
        }
        // A flight is quick: it costs a third of the ground it covers.
        if (best >= 0) this.edges[at]!.push({ to: best, cost: Math.hypot(land[0] - pad.pos[0]!, land[2] - pad.pos[2]!) / 3 + bestD });
      }
      // Rooms the grid's short lines never found the door of: the smaller islands are tried with longer lines, twice over.
      for (let pass = 0; pass < 2 && this.spacing > 0; pass++) {
        const island = this.islands();
        const size = new Map<number, number>();
        for (const c of island) size.set(c, (size.get(c) ?? 0) + 1);
        let biggest = -1, most = 0;
        for (const [c, n] of size) if (n > most) { most = n; biggest = c; }
        let joined = 0;
        for (let i = 0; i < this.nodes.length; i++) {
          if (island[i] === biggest || (size.get(island[i]!) ?? 0) < 2) continue;
          around(this.nodes[i]!, (j, d) => { if (island[j] !== island[i] && d <= long) { const before = this.edges[i]!.length + this.edges[j]!.length; join(i, j, d, long); if (this.edges[i]!.length + this.edges[j]!.length > before) joined++; } });
        }
        if (joined === 0) break;
      }
    }
    this.buildMs = performance.now() - started;
  }

  /** Where a jump pad's throw comes down: the arc flown in small steps until it meets a floor. Null if it leaves the map. */
  private landing(pad: { pos: readonly number[]; velocity: readonly number[] }): Vec3 | null {
    const physics = this.physics;
    if (!physics) return null;
    const p = { x: pad.pos[0]!, y: pad.pos[1]! + 0.3, z: pad.pos[2]! };
    let vx = pad.velocity[0]!, vy = pad.velocity[1]!, vz = pad.velocity[2]!;
    const dt = 1 / 30;
    for (let t = 0; t < 12; t += dt) {
      vy -= BOT.gravity * dt;
      const sx = vx * dt, sy = vy * dt, sz = vz * dt;
      const len = Math.hypot(sx, sy, sz);
      const hit = len > 1e-6 ? physics.castRay(p, { x: sx / len, y: sy / len, z: sz / len }, len) : null;
      if (hit) {
        // A wall on the way up or across stops the flight sideways; it falls from there.
        if (hit.normal.y < 0.5) { vx = 0; vz = 0; if (vy > 0) vy = 0; continue; }
        return hit.point.y > this.minY ? [hit.point.x, hit.point.y, hit.point.z] : null;
      }
      p.x += sx; p.y += sy; p.z += sz;
      if (p.y <= this.minY) return null;
    }
    return null;
  }

  /** Which island each node is on: nodes joined by a line either way are on one island. */
  private islands(): number[] {
    const n = this.nodes.length;
    const both: number[][] = Array.from({ length: n }, () => []);
    this.edges.forEach((list, i) => { for (const e of list) { both[i]!.push(e.to); both[e.to]!.push(i); } });
    const island = new Array<number>(n).fill(-1);
    for (let i = 0; i < n; i++) {
      if (island[i] !== -1) continue;
      island[i] = i;
      const stack = [i];
      while (stack.length > 0) for (const j of both[stack.pop()!]!) if (island[j] === -1) { island[j] = i; stack.push(j); }
    }
    return island;
  }

  /** Does the straight line from `a` to `b` stay off every jump pad on its own floor? */
  clearOfPads(a: readonly number[], b: readonly number[]): boolean {
    const dx = b[0]! - a[0]!, dz = b[2]! - a[2]!;
    const len2 = dx * dx + dz * dz;
    for (const pad of this.pads) {
      if (Math.abs(pad.pos[1]! - a[1]!) > 2.5 && Math.abs(pad.pos[1]! - b[1]!) > 2.5) continue;
      // A line that ends on the pad is a walk on to it, which is the point.
      if (Math.hypot(b[0]! - pad.pos[0]!, b[2]! - pad.pos[2]!) < 0.6) continue;
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((pad.pos[0]! - a[0]!) * dx + (pad.pos[2]! - a[2]!) * dz) / len2)) : 0;
      if (Math.hypot(a[0]! + dx * t - pad.pos[0]!, a[2]! + dz * t - pad.pos[2]!) < pad.radius + 0.5) return false;
    }
    return true;
  }

  private straight(a: readonly number[], b: readonly number[], maxLen?: number): boolean {
    return !!this.physics && this.clearOfPads(a, b) && walkable(this.physics, a, b, maxLen, this.minY);
  }

  nearest(p: readonly number[]): number {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      if (this.padNodes.has(i)) continue;
      const n = this.nodes[i]!;
      const d = Math.hypot(n[0] - p[0]!, n[2] - p[2]!) + Math.abs(n[1] - p[1]!) * 3;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  /** The node to start from: the nearest the bot can walk straight to, else just the nearest. */
  private entry(p: readonly number[]): number {
    if (!this.physics) return this.nearest(p);
    const order = this.nodes.map((n, i) => ({ i, d: this.padNodes.has(i) ? Infinity : Math.hypot(n[0] - p[0]!, n[2] - p[2]!) + Math.abs(n[1] - p[1]!) * 3 })).sort((x, y) => x.d - y.d);
    for (const o of order.slice(0, 6)) if (this.straight(p, this.nodes[o.i]!)) return o.i;
    return order[0]?.i ?? -1;
  }

  /** The places to walk through from `from` to `to`, the last of them `to` itself. Straight there if no way is known. */
  path(from: readonly number[], to: readonly number[]): Vec3[] {
    const goal: Vec3 = [to[0]!, to[1]!, to[2]!];
    if (this.nodes.length === 0) return [goal];
    if (this.straight(from, to)) return [goal];
    const start = this.entry(from), end = this.nearest(to);
    if (start < 0 || end < 0) return [goal];
    // Dijkstra on a binary heap: a few thousand nodes on the biggest map, and it runs once a goal, not once a tick.
    const n = this.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const heap: number[] = [start];
    const cost: number[] = [0];
    dist[start] = 0;
    while (heap.length > 0) {
      // Take the nearest: the root. Put the last in its place and let it sink.
      const u = heap[0]!, du = cost[0]!;
      const lastNode = heap.pop()!, lastCost = cost.pop()!;
      if (heap.length > 0) {
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i, mc = lastCost;
          if (l < heap.length && cost[l]! < mc) { m = l; mc = cost[l]!; }
          if (r < heap.length && cost[r]! < mc) m = r;
          if (m === i) break;
          heap[i] = heap[m]!; cost[i] = cost[m]!;
          i = m;
        }
        heap[i] = lastNode; cost[i] = lastCost;
      }
      if (du > dist[u]!) continue;
      if (u === end) break;
      for (const e of this.edges[u]!) {
        const d = du + e.cost;
        if (d >= dist[e.to]!) continue;
        dist[e.to] = d;
        prev[e.to] = u;
        // Push, and let it rise.
        let i = heap.length;
        heap.push(e.to); cost.push(d);
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (cost[parent]! <= d) break;
          heap[i] = heap[parent]!; cost[i] = cost[parent]!;
          i = parent;
        }
        heap[i] = e.to; cost[i] = d;
      }
    }
    // No way is known: straight at it, and the bot's own feet will find out.
    if (dist[end] === Infinity) return [goal];
    const out: Vec3[] = [goal];
    for (let n = end; n >= 0; n = prev[n]!) out.unshift(this.nodes[n]!);
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// The bots
// ---------------------------------------------------------------------------------------------

const wrap = (a: number): number => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class BotSystem {
  private readonly brains = new Map<number, Brain>();
  private nav: BotNav | null = null;

  constructor(private readonly host: BotHost) {}

  get count(): number { return this.brains.size; }

  add(slot: number): void {
    const r = this.host.random();
    this.brains.set(slot, {
      goal: null, goalAtMs: -1e9, path: [], at: 0, target: -1, seenAtMs: 0, thinkAtMs: 0, nextShotMs: 0, burst: 0, aimOff: [0, 0, 0], aimAtMs: 0,
      strafe: r < 0.5 ? -1 : 1, strafeUntilMs: 0, stuckSec: 0, flying: false, skill: 0.35 + r * 0.5,
    });
  }

  remove(slot: number): void {
    this.brains.delete(slot);
  }

  has(slot: number): boolean {
    return this.brains.has(slot);
  }

  /** The map changed: what was known of the old one is no use. */
  reset(): void {
    this.nav = null;
    for (const b of this.brains.values()) { b.goal = null; b.path = []; b.at = 0; b.target = -1; b.goalAtMs = -1e9; b.flying = false; }
  }

  /** The graph of the map, built the first time it is asked for. */
  graph(): BotNav {
    return (this.nav ??= new BotNav(this.host.layout, this.host.physics, this.host.killY, this.host.bounds));
  }

  step(dtMs: number): void {
    const dt = dtMs / 1000;
    for (const [slot, brain] of this.brains) {
      const bot = this.host.actor(slot);
      if (!bot) continue;
      bot.buttons = 0;
      bot.moveX = bot.moveZ = 0;
      bot.flags &= ~(PVP_PLAYER_FLAG.firing | PVP_PLAYER_FLAG.airborne | PVP_PLAYER_FLAG.crouch);
      if (!bot.alive) { brain.target = -1; brain.path = []; brain.goal = null; brain.flying = false; continue; }
      if (bot.vehicleSlot >= 0) continue;
      this.think(bot, brain);
      this.walk(bot, brain, dt);
      this.fight(bot, brain, dt);
    }
  }

  private hostile(bot: BotActor, other: BotActor): boolean {
    return other.slot !== bot.slot && (this.host.ffa || bot.team === 0 || other.team !== bot.team);
  }

  /** A few times a second: who can I see, and where am I going? */
  private think(bot: BotActor, brain: Brain): void {
    const host = this.host;
    const now = host.timeMs;
    if (now < brain.thinkAtMs) return;
    brain.thinkAtMs = now + 150 + host.random() * 60;

    const eye = { x: bot.pos[0]!, y: bot.pos[1]! + EYE_STAND, z: bot.pos[2]! };
    let best = -1, bestD: number = BOT.sightM;
    if (host.fighting()) {
      for (const other of host.actors()) {
        if (!other.alive || !this.hostile(bot, other) || now < other.spawnShieldUntilMs) continue;
        const d = Math.hypot(other.pos[0]! - eye.x, other.pos[1]! - bot.pos[1]!, other.pos[2]! - eye.z);
        // The one already being fought is kept a little longer than a nearer newcomer would be taken.
        if (d >= (other.slot === brain.target ? bestD + 6 : bestD)) continue;
        if (host.physics && !host.physics.hasLineOfSight(eye, { x: other.pos[0]!, y: other.pos[1]! + 1.1, z: other.pos[2]! })) continue;
        best = other.slot;
        bestD = d;
      }
    }
    if (best !== brain.target) {
      brain.target = best;
      if (best >= 0) {
        const [lo, hi] = BOT.reactSec;
        brain.seenAtMs = now + (hi - (hi - lo) * brain.skill) * 1000;
        brain.burst = 0;
      }
    }

    // A goal is kept until it is reached or has grown old; the mode is asked again then.
    const reached = brain.goal && Math.hypot(brain.goal.pos[0] - bot.pos[0]!, brain.goal.pos[2] - bot.pos[2]!) <= Math.max(0.8, brain.goal.radius)
      && Math.abs(brain.goal.pos[1] - bot.pos[1]!) < 3;
    if (!brain.goal || now - brain.goalAtMs > (reached && !brain.goal.use ? 1500 : 6000)) {
      const next = this.pickGoal(bot);
      const moved = !brain.goal || !next || Math.hypot(next.pos[0] - brain.goal.pos[0], next.pos[2] - brain.goal.pos[2]) > 1.5 || Math.abs(next.pos[1] - brain.goal.pos[1]) > 1.5;
      brain.goal = next;
      brain.goalAtMs = now;
      if (next && (moved || brain.path.length === 0)) {
        brain.path = this.graph().path(bot.pos, next.pos);
        brain.at = 0;
      }
    }
  }

  private pickGoal(bot: BotActor): BotGoal | null {
    const host = this.host;
    const wish = host.goalFor(bot);
    // A power weapon lying a few steps away is worth the detour, unless the mode has an errand that will not wait.
    if (bot.carried.length === 0 && (!wish || (wish.why !== 'plant' && wish.why !== 'defuse' && wish.why !== 'score'))) {
      let near: readonly number[] | null = null, nearD = 22;
      for (const pad of host.readyPads()) {
        const d = Math.hypot(pad[0]! - bot.pos[0]!, pad[2]! - bot.pos[2]!);
        if (d < nearD && Math.abs(pad[1]! - bot.pos[1]!) < 4) { nearD = d; near = pad; }
      }
      if (near) return { pos: [near[0]!, near[1]!, near[2]!], radius: 0.8, why: 'weapon' };
    }
    if (wish) return wish;
    const l = host.layout;
    const pool = host.ffa || bot.team === 0 ? l.spawnsFfa : bot.team === 1 ? l.spawnsB : l.spawnsA;
    const list = pool.length > 0 ? pool : [...l.spawnsA, ...l.spawnsB];
    if (list.length === 0) return null;
    const s = list[Math.floor(host.random() * list.length) % list.length]!;
    return { pos: [s.pos[0], s.pos[1], s.pos[2]], radius: 4, why: 'roam' };
  }

  /** One tick of walking: along the path, round what is in the way, on the floor. */
  private walk(bot: BotActor, brain: Brain, dt: number): void {
    const host = this.host;
    const physics = host.physics;
    const now = host.timeMs;

    // Thrown by a jump pad: a body in flight until it lands.
    if (now - bot.jumpPadAtMs < 80 && !brain.flying) brain.flying = true;
    if (brain.flying) {
      bot.flags |= PVP_PLAYER_FLAG.airborne;
      bot.vel[1] = bot.vel[1]! - BOT.gravity * dt;
      const nx = bot.pos[0]! + bot.vel[0]! * dt, ny = bot.pos[1]! + bot.vel[1]! * dt, nz = bot.pos[2]! + bot.vel[2]! * dt;
      const floor = physics?.groundHeightAt(nx, nz, Math.max(ny, bot.pos[1]!) + 1.2, 60) ?? 0;
      bot.pos[0] = nx; bot.pos[2] = nz;
      if (bot.vel[1]! <= 0 && ny <= floor) {
        bot.pos[1] = floor;
        bot.vel[0] = bot.vel[1] = bot.vel[2] = 0;
        brain.flying = false;
        brain.path = [];
        brain.goalAtMs = -1e9;
      } else bot.pos[1] = ny;
      return;
    }

    const goal = brain.goal;
    let wx = 0, wz = 0;
    if (goal) {
      while (brain.at < brain.path.length - 1 && Math.hypot(brain.path[brain.at]![0] - bot.pos[0]!, brain.path[brain.at]![2] - bot.pos[2]!) < 1.3) brain.at++;
      const next = brain.path[brain.at] ?? goal.pos;
      const dx = next[0] - bot.pos[0]!, dz = next[2] - bot.pos[2]!;
      const d = Math.hypot(dx, dz);
      const last = brain.at >= brain.path.length - 1;
      const arrive = last ? Math.max(0.35, goal.radius * 0.7) : 0.2;
      if (d > arrive) { wx = dx / d; wz = dz / d; }
      // There, with a job to do there: hold [E] (plant, defuse) and stand still.
      if (last && goal.use && d <= Math.max(0.8, goal.radius) && Math.abs(goal.pos[1] - bot.pos[1]!) < 3) { bot.buttons |= PVP_BUTTON.use; wx = wz = 0; }
    }
    // In a fight: side to side across the enemy's aim, still drifting toward the goal.
    const foe = brain.target >= 0 ? host.actor(brain.target) : null;
    if (foe && !(bot.buttons & PVP_BUTTON.use)) {
      if (now >= brain.strafeUntilMs) { brain.strafe = -brain.strafe; brain.strafeUntilMs = now + 600 + host.random() * 900; }
      const fx = foe.pos[0]! - bot.pos[0]!, fz = foe.pos[2]! - bot.pos[2]!;
      const fd = Math.hypot(fx, fz) || 1;
      wx = wx * 0.55 + (-fz / fd) * brain.strafe * 0.8;
      wz = wz * 0.55 + (fx / fd) * brain.strafe * 0.8;
      const wl = Math.hypot(wx, wz);
      if (wl > 1) { wx /= wl; wz /= wl; }
    }
    const wl = Math.hypot(wx, wz);
    if (wl < 1e-3) { bot.vel[0] = bot.vel[1] = bot.vel[2] = 0; brain.stuckSec = 0; return; }

    const speed = BOT.speed * (foe ? 0.8 : 1) * Math.min(1, wl);
    let dx = wx / wl, dz = wz / wl;
    const step = speed * dt;
    // A jump pad in the way is walked round, unless it is the next place on the route.
    {
      const next = brain.path[brain.at];
      for (const pad of host.layout.jumpPads ?? []) {
        if (Math.abs(pad.pos[1] - bot.pos[1]!) > 2) continue;
        if (next && Math.hypot(next[0] - pad.pos[0], next[2] - pad.pos[2]) < 0.6 && Math.abs(next[1] - pad.pos[1]) < 2) continue;
        const ox = bot.pos[0]! - pad.pos[0], oz = bot.pos[2]! - pad.pos[2];
        const od = Math.hypot(ox, oz);
        if (od > pad.radius + 1.2 || od < 1e-3) continue;
        const inward = (dx * ox + dz * oz) / od;
        if (inward >= 0) continue;
        dx -= (inward * ox) / od; dz -= (inward * oz) / od;
        const l = Math.hypot(dx, dz);
        if (l > 1e-3) { dx /= l; dz /= l; } else { dx = -oz / od; dz = ox / od; }
      }
    }
    let moved = false;
    for (let attempt = 0; attempt < 2 && !moved; attempt++) {
      if (physics) {
        const hit = physics.castRay({ x: bot.pos[0]!, y: bot.pos[1]! + 0.9, z: bot.pos[2]! }, { x: dx, y: 0, z: dz }, step + 0.45);
        if (hit) {
          // Along the wall, not into it.
          const dot = dx * hit.normal.x + dz * hit.normal.z;
          dx -= dot * hit.normal.x; dz -= dot * hit.normal.z;
          const l = Math.hypot(dx, dz);
          if (l < 0.2) break;
          dx /= l; dz /= l;
          continue;
        }
      }
      const nx = bot.pos[0]! + dx * step, nz = bot.pos[2]! + dz * step;
      const floor = physics ? physics.groundHeightAt(nx, nz, bot.pos[1]! + 1.2, 1.2 + BOT.maxDropM) : bot.pos[1]!;
      // No floor, a floor below the kill line, or a step too tall: not that way.
      if (floor === null || floor <= host.killY || floor - bot.pos[1]! > BOT.maxStepM) break;
      bot.vel[0] = dx * speed; bot.vel[1] = 0; bot.vel[2] = dz * speed;
      bot.pos[0] = nx; bot.pos[2] = nz;
      // Off a ledge: it falls from here, as anyone would.
      if (bot.pos[1]! - floor > BOT.stepDownM) brain.flying = true; else bot.pos[1] = floor;
      moved = true;
    }
    // What the keys would be, for anyone watching the bot's legs: forward and sideways of where it looks.
    const f = aimDir(bot.yaw, 0);
    bot.moveZ = Math.max(-1, Math.min(1, dx * f[0] + dz * f[2]));
    bot.moveX = Math.max(-1, Math.min(1, dx * -f[2] + dz * f[0]));
    if (moved) { brain.stuckSec = 0; return; }
    bot.vel[0] = bot.vel[1] = bot.vel[2] = 0;
    brain.stuckSec += dt;
    brain.strafe = -brain.strafe;
    // Nowhere to go from here by this road: ask for another, and soon for somewhere else altogether.
    if (brain.stuckSec > 0.7) {
      brain.stuckSec = 0;
      brain.goalAtMs = -1e9;
      brain.path = [];
      brain.goal = null;
    }
  }

  /** The gun for this distance: a power weapon if there is one with rounds in it, the shotgun up close, else the rifle. */
  private weaponFor(bot: BotActor, dist: number): WeaponId {
    for (const c of bot.carried) {
      if (c.mag <= 0 && c.reserve <= 0) continue;
      const s = (PVP_WEAPON_STATS as Readonly<Record<string, { maxRange: number; splashRadius: number } | undefined>>)[c.weapon];
      if (!s) continue;
      if (s.maxRange > 0 && dist > s.maxRange) continue;
      // Nothing that bursts is fired at arm's length.
      if (s.splashRadius > 0 && dist < s.splashRadius + 2) continue;
      if (c.weapon === 'satchel' || c.weapon === 'gaff') continue;
      return c.weapon;
    }
    return dist < 7 ? bot.loadout.shotgun : bot.loadout.rifle;
  }

  private fight(bot: BotActor, brain: Brain, dt: number): void {
    const host = this.host;
    const now = host.timeMs;
    const foe = brain.target >= 0 ? host.actor(brain.target) : null;
    if (!foe || !foe.alive) {
      // Nobody to shoot: look where the feet are going.
      const speed = Math.hypot(bot.vel[0]!, bot.vel[2]!);
      if (speed > 0.5) {
        const want = yawPitchOf(bot.vel[0]!, 0, bot.vel[2]!);
        bot.yaw = wrap(bot.yaw + Math.max(-BOT.turnRate * dt, Math.min(BOT.turnRate * dt, wrap(want.yaw - bot.yaw))));
        bot.pitch *= 0.8;
      }
      return;
    }
    const ex = bot.pos[0]!, ey = bot.pos[1]! + EYE_STAND, ez = bot.pos[2]!;
    const dist = Math.hypot(foe.pos[0]! - ex, foe.pos[1]! - bot.pos[1]!, foe.pos[2]! - ez);
    // The point being aimed at wanders round the target, further off the further away it is.
    if (now >= brain.aimAtMs) {
      brain.aimAtMs = now + 280 + host.random() * 200;
      const spread = (BOT.aimError + BOT.aimErrorPerM * dist) * (1.5 - brain.skill);
      const g = (): number => (host.random() + host.random() + host.random() - 1.5) * 1.15;
      brain.aimOff[0] = g() * spread; brain.aimOff[1] = g() * spread * 0.8; brain.aimOff[2] = g() * spread;
    }
    // The chest, mostly; a good shot goes for the head now and then.
    const height = brain.skill > 0.7 && brain.burst % 5 === 0 ? 1.55 : 1.15;
    const tx = foe.pos[0]! + brain.aimOff[0] + foe.vel[0]! * 0.05, ty = foe.pos[1]! + height + brain.aimOff[1], tz = foe.pos[2]! + brain.aimOff[2] + foe.vel[2]! * 0.05;
    const want = yawPitchOf(tx - ex, ty - ey, tz - ez);
    const turn = BOT.turnRate * dt;
    bot.yaw = wrap(bot.yaw + Math.max(-turn, Math.min(turn, wrap(want.yaw - bot.yaw))));
    bot.pitch += Math.max(-turn, Math.min(turn, want.pitch - bot.pitch));

    if (!host.fighting() || now < brain.seenAtMs || now < brain.nextShotMs || now < bot.spawnShieldUntilMs - 2000) return;
    if (Math.abs(wrap(want.yaw - bot.yaw)) > 0.07 || Math.abs(want.pitch - bot.pitch) > 0.07) return;
    const weapon = this.weaponFor(bot, dist);
    bot.weaponId = weapon;
    if (host.magazine(bot, weapon) <= 0) {
      host.reload(bot, weapon);
      brain.nextShotMs = now + 300;
      return;
    }
    const stats = (PVP_WEAPON_STATS as Readonly<Record<string, { rpm: number } | undefined>>)[weapon];
    const interval = 60000 / Math.max(30, Math.min(900, stats?.rpm ?? 600));
    if (host.fire(bot, weapon, [ex, ey, ez], aimDir(bot.yaw, bot.pitch))) {
      bot.flags |= PVP_PLAYER_FLAG.firing;
      bot.buttons |= PVP_BUTTON.fire;
      brain.burst++;
    }
    // A burst, then a breath: nobody holds the trigger down for a whole magazine.
    const pause = brain.burst > 0 && brain.burst % (5 + Math.floor(brain.skill * 6)) === 0 ? 220 + host.random() * 260 : 0;
    brain.nextShotMs = now + interval + pause;
  }
}

/**
 * How many bots a server should have now: enough to bring it up to the floor, never more than there are seats for, and
 * none once people alone reach the floor.
 */
export function botsWanted(floor: number, humans: number, maxPlayers: number): number {
  return Math.max(0, Math.min(floor - humans, maxPlayers - humans));
}
