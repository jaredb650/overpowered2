/**
 * Routes to anywhere. The world's flow field answers one question, the way to the player, and a flank is exactly the
 * route that is not that. This is A* over the same nav nodes, with one extra cost: ground the threat can see.
 *
 * The graph is rebuilt from the nav grid's public arrays rather than its private links, walks only: soldiers do not use
 * jump links or pads.
 */
import * as THREE from 'three';

/** Where a walker may step from flat floor, and from a slope. Matches nav.ts. */
const STEP = 0.62;
const SLOPE_STEP = 1.08;
/** A route passes through at most this many points. Past that it is cut short and the walker asks again on arrival. */
const MAX_POINTS = 40;
/** Hard stop on one search, so no query can take a frame. */
const MAX_EXPANSIONS = 7000;
/** And one that is allowed to go on (`RouteFinder.long`): from the street to the top of the Office's tower. */
const LONG_EXPANSIONS = 60000;
/** Cost of a metre of open ground in view of the threat, against 1 for a metre out of it. */
const EXPOSED_COST = 5;
/** Walls cost a little, so a route runs down the middle of a corridor. */
const WALL_COST = 0.12;
/** Sampling step along a straight cut across open floor, and how far each side of the line has to be floor as well. */
const CUT_STEP = 0.5;
const BODY_HALF = 0.45;

/** The parts of the nav graph a route needs. `ctx.world.nav` is one of these on every real map. */
export interface NavGrid {
  readonly nodeCount: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly slopeX: Float32Array;
  readonly slopeZ: Float32Array;
  readonly clearance: Uint8Array;
  readonly minX: number;
  readonly minZ: number;
  readonly nx: number;
  readonly nz: number;
  readonly cell?: number;
  readonly colStart: Int32Array;
  /** Nodes a wall, gate or shack stands on since the sample (NavGraph.setBlocked). Not floor while above zero. */
  readonly blocked?: Uint8Array;
  /** Changes when the nodes do: a building came down and the floors were sampled again (world/navKeeper.ts). */
  readonly revision?: number;
  locate(p: THREE.Vector3, ring?: number): number;
}

/** Anything that can say whether a point on the map is in the enemy's view. */
export interface Exposure {
  exposed(x: number, z: number): boolean;
}

/** A walked path. Fixed size, so a soldier keeps one for life. */
export class Route {
  readonly x = new Float32Array(MAX_POINTS);
  readonly y = new Float32Array(MAX_POINTS);
  readonly z = new Float32Array(MAX_POINTS);
  count = 0;
  /** Index of the point being walked to. */
  next = 0;
  /** Metres from first point to last. */
  length = 0;

  clear(): void {
    this.count = this.next = 0;
    this.length = 0;
  }

  get done(): boolean {
    return this.next >= this.count;
  }

  /** Writes the point `distance` metres along the route, stopping at its end. */
  pointAt(distance: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.count === 0) return out;
    let left = distance;
    for (let i = 1; i < this.count; i++) {
      const dx = this.x[i]! - this.x[i - 1]!, dy = this.y[i]! - this.y[i - 1]!, dz = this.z[i]! - this.z[i - 1]!;
      const d = Math.hypot(dx, dy, dz);
      if (left <= d && d > 0) {
        const t = left / d;
        return out.set(this.x[i - 1]! + dx * t, this.y[i - 1]! + dy * t, this.z[i - 1]! + dz * t);
      }
      left -= d;
    }
    const last = this.count - 1;
    return out.set(this.x[last]!, this.y[last]!, this.z[last]!);
  }

  push(x: number, y: number, z: number): boolean {
    if (this.count >= MAX_POINTS) return false;
    if (this.count > 0) {
      const i = this.count - 1;
      this.length += Math.hypot(x - this.x[i]!, y - this.y[i]!, z - this.z[i]!);
    }
    this.x[this.count] = x;
    this.y[this.count] = y;
    this.z[this.count] = z;
    this.count++;
    return true;
  }
}

/** Metres round a place somebody could not get through, how long it is kept, and how many. */
const SNAG = 1;
const SNAG_FOR = 70;
const SNAGS = 10;

/**
 * Places a man has walked against and not got past, whatever the floor plan says: a board a few centimetres thick between two cells, a
 * wreck, something thrown down in a passage. Routes go round them for a while, if there is a way round. Without it he walks at the
 * same wall until the wave is over, and the wave is never over.
 */
export class Snags implements Exposure {
  private readonly at: { x: number; z: number; until: number }[] = [];
  private now = 0;

  reset(): void {
    this.at.length = 0;
  }

  note(x: number, z: number, now: number): void {
    this.now = now;
    const old = this.at.find(p => Math.hypot(p.x - x, p.z - z) < SNAG * 0.6);
    if (old) {
      old.until = now + SNAG_FOR;
      return;
    }
    if (this.at.length >= SNAGS) this.at.shift();
    this.at.push({ x, z, until: now + SNAG_FOR });
  }

  /** Itself while there is anything to go round, else null: what a route is asked with. */
  current(now: number): Snags | null {
    this.now = now;
    while (this.at.length > 0 && this.at[0]!.until <= now) this.at.shift();
    return this.at.length > 0 ? this : null;
  }

  exposed(x: number, z: number): boolean {
    for (const p of this.at) if (p.until > this.now && Math.hypot(p.x - x, p.z - z) < SNAG) return true;
    return false;
  }
}

export class RouteFinder {
  private nav: NavGrid | null = null;
  private start = new Int32Array(1);
  private to = new Int32Array(0);
  private cost = new Float32Array(0);
  private g = new Float32Array(0);
  private cameFrom = new Int32Array(0);
  private stamp = new Int32Array(0);
  private exposed = new Uint8Array(0);
  private heapNode = new Int32Array(0);
  private heapKey = new Float32Array(0);
  private heapG = new Float32Array(0);
  private heapSize = 0;
  private trail = new Int32Array(0);
  private pass = 0;
  /** Nodes a barricade has taken off the graph. */
  private closed = new Uint8Array(0);
  /** The same barricades by place, for when the graph under them is sampled again. */
  private readonly shut = new Map<string, Parameters<RouteFinder['setClosed']>>();
  private revision: number | undefined = 0;
  /**
   * Searches left that may go on past the usual limit. The limit is a building of a floor or two: in the Office it ends on the ground,
   * so nobody found a way to the roof or up the tower, and a player up there was left alone. The Outpost deals them out, a few a second.
   */
  long = 0;

  get ready(): boolean {
    return this.nav !== null;
  }

  build(nav: NavGrid): void {
    this.nav = nav;
    this.revision = nav.revision;
    const n = nav.nodeCount;
    const start = new Int32Array(n + 1);
    const to: number[] = [];
    const cost: number[] = [];
    const cell = nav.cell ?? 1;
    const slopeStep = SLOPE_STEP * cell;
    const walkable = (a: number, cx: number, cz: number, dx: number, dz: number): number => {
      if (cx < 0 || cz < 0 || cx >= nav.nx || cz >= nav.nz) return -1;
      const c = cz * nav.nx + cx;
      const steep = this.sloped(a);
      let best = -1;
      let bestD = Infinity;
      for (let i = nav.colStart[c]!; i < nav.colStart[c + 1]!; i++) {
        const rise = nav.py[i]! - nav.py[a]!;
        const d = Math.abs(rise);
        // A slope is climbed up its fall line. Across it, a stair's side is a ledge no walker can step: the rise must be one
        // either end's slope explains (or a plain step), not just within the slope's limit. A diagonal passes through a corner
        // of two other cells, one of which may be that ledge, so it takes a plain step only.
        const fits = d <= STEP || (dx * dz === 0 && (Math.abs(rise - nav.slopeX[a]! * dx * cell - nav.slopeZ[a]! * dz * cell) <= STEP ||
          Math.abs(rise - nav.slopeX[i]! * dx * cell - nav.slopeZ[i]! * dz * cell) <= STEP));
        if (fits && d <= (steep || this.sloped(i) ? slopeStep : STEP) && d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    const DX = [1, 0, -1, 0, 1, -1, -1, 1], DZ = [0, 1, 0, -1, 1, 1, -1, -1];
    const side = [0, 0, 0, 0];
    for (let a = 0; a < n; a++) {
      start[a] = to.length;
      const cx = Math.floor((nav.px[a]! - nav.minX) / cell), cz = Math.floor((nav.pz[a]! - nav.minZ) / cell);
      for (let d = 0; d < 4; d++) side[d] = walkable(a, cx + DX[d]!, cz + DZ[d]!, DX[d]!, DZ[d]!);
      for (let d = 0; d < 8; d++) {
        // Diagonals only through open corners, as in nav.ts, so no step clips a wall end.
        const b = d < 4 ? side[d]! : side[d - 4]! >= 0 && side[(d - 3) & 3]! >= 0 ? walkable(a, cx + DX[d]!, cz + DZ[d]!, DX[d]!, DZ[d]!) : -1;
        if (b < 0) continue;
        to.push(b);
        cost.push(((d < 4 ? 1 : Math.SQRT2) + (3 - nav.clearance[b]!) * WALL_COST) * cell);
      }
    }
    start[n] = to.length;
    this.start = start;
    this.to = Int32Array.from(to);
    this.cost = Float32Array.from(cost);
    this.g = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.stamp = new Int32Array(n);
    this.exposed = new Uint8Array(n);
    this.heapNode = new Int32Array(to.length + 2);
    this.heapKey = new Float32Array(to.length + 2);
    this.heapG = new Float32Array(to.length + 2);
    this.trail = new Int32Array(n);
    this.closed = new Uint8Array(n);
    this.pass = 0;
    for (const door of this.shut.values()) this.setClosed(...door);
  }

  /** The graph, with the links here matching its nodes. */
  private get grid(): NavGrid | null {
    if (this.nav && this.nav.revision !== this.revision) this.build(this.nav);
    return this.nav;
  }

  /** Takes a door off the graph, or puts it back. Only the door's own frame goes: the rooms either side stay as they were. `y` is its own floor, on a map with storeys. */
  setClosed(x: number, z: number, dx: number, dz: number, width: number, shut: boolean, y?: number): void {
    const nav = this.grid;
    if (!nav) return;
    const key = `${x},${z},${y}`;
    if (shut) this.shut.set(key, [x, z, dx, dz, width, shut, y]); else this.shut.delete(key);
    const cell = nav.cell ?? 1;
    const reach = Math.ceil((width / 2) / cell) + 1;
    const cx = Math.floor((x - nav.minX) / cell), cz = Math.floor((z - nav.minZ) / cell);
    for (let az = cz - reach; az <= cz + reach; az++) {
      for (let ax = cx - reach; ax <= cx + reach; ax++) {
        if (ax < 0 || az < 0 || ax >= nav.nx || az >= nav.nz) continue;
        const c = az * nav.nx + ax;
        for (let i = nav.colStart[c]!; i < nav.colStart[c + 1]!; i++) {
          const along = Math.abs((nav.px[i]! - x) * dx + (nav.pz[i]! - z) * dz);
          const across = Math.abs((nav.px[i]! - x) * dz - (nav.pz[i]! - z) * dx);
          if (along < Math.max(1, cell) && across <= width / 2 + 0.5 && (y === undefined ? nav.py[i]! < 2 : Math.abs(nav.py[i]! - y) < 2)) this.closed[i] = shut ? 1 : 0;
        }
      }
    }
  }

  private sloped(i: number): boolean {
    const nav = this.nav!;
    return Math.abs(nav.slopeX[i]!) + Math.abs(nav.slopeZ[i]!) > 0.05;
  }

  /**
   * Walkable destinations in breadth-first order. A caller looking for open sky can pause between
   * frames without tying up the A* scratch arrays. The yielded position is reused.
   */
  *reachable(from: THREE.Vector3, passable?: (point: THREE.Vector3) => boolean): Generator<THREE.Vector3> {
    const nav = this.grid;
    if (!nav) return;
    const first = nav.locate(from, 4);
    if (first < 0) return;
    const seen = new Uint8Array(nav.nodeCount);
    const queue = new Int32Array(nav.nodeCount);
    const point = new THREE.Vector3();
    queue[0] = first;
    seen[first] = 1;
    let count = 1;
    for (let i = 0; i < count; i++) {
      const u = queue[i]!;
      if (u !== first && (this.closed[u] || nav.blocked?.[u])) continue;
      point.set(nav.px[u]!, nav.py[u]!, nav.pz[u]!);
      if (u !== first && passable && !passable(point)) continue;
      yield point;
      for (let l = this.start[u]!; l < this.start[u + 1]!; l++) {
        const v = this.to[l]!;
        if (seen[v]) continue;
        seen[v] = 1;
        queue[count++] = v;
      }
    }
  }

  private push(node: number, key: number, gVal: number): void {
    let i = this.heapSize++;
    if (i >= this.heapNode.length) {
      const nextCap = Math.max(64, this.heapNode.length * 2);
      const nextNode = new Int32Array(nextCap);
      const nextKey = new Float32Array(nextCap);
      const nextG = new Float32Array(nextCap);
      nextNode.set(this.heapNode);
      nextKey.set(this.heapKey);
      nextG.set(this.heapG);
      this.heapNode = nextNode;
      this.heapKey = nextKey;
      this.heapG = nextG;
    }
    const { heapNode, heapKey, heapG } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapKey[p]! <= key) break;
      heapNode[i] = heapNode[p]!;
      heapKey[i] = heapKey[p]!;
      heapG[i] = heapG[p]!;
      i = p;
    }
    heapNode[i] = node;
    heapKey[i] = key;
    heapG[i] = gVal;
  }

  private pop(): number {
    const { heapNode, heapKey, heapG } = this;
    const top = heapNode[0]!;
    const n = --this.heapSize;
    const node = heapNode[n]!;
    const key = heapKey[n]!;
    const gVal = heapG[n]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && heapKey[c + 1]! < heapKey[c]!) c++;
      if (heapKey[c]! >= key) break;
      heapNode[i] = heapNode[c]!;
      heapKey[i] = heapKey[c]!;
      heapG[i] = heapG[c]!;
      i = c;
    }
    heapNode[i] = node;
    heapKey[i] = key;
    heapG[i] = gVal;
    return top;
  }

  /**
   * Writes a route into `out`. False when there is none. With `avoid`, ground it can see costs EXPOSED_COST times more. `budget` is the
   * most nodes it opens: enough for a building, not for the way round a fort's walls, which asks for more (contracts/defense/siege.ts).
   */
  find(from: THREE.Vector3, to: THREE.Vector3, out: Route, avoid: Exposure | null = null, budget?: number, bounds?: THREE.Box3 | null): boolean {
    out.clear();
    if (bounds && !bounds.containsPoint(to)) return false;
    const nav = this.grid;
    if (!nav) return false;
    const a = nav.locate(from, 4);
    const b = nav.locate(to, 4);
    if (a < 0 || b < 0) return false;
    const { px, py, pz } = nav;
    const { g, cameFrom, stamp, start, to: links, cost } = this;
    const pass = ++this.pass;
    const bx = px[b]!, by = py[b]!, bz = pz[b]!;
    this.heapSize = 0;
    g[a] = 0;
    cameFrom[a] = -1;
    stamp[a] = pass;
    this.push(a, 0, 0);
    let found = false;
    let expansions = 0;
    let limit = budget ?? MAX_EXPANSIONS;
    while (this.heapSize > 0) {
      if (expansions >= limit) {
        // A caller with a budget of his own means it.
        if (budget !== undefined || this.long <= 0 || limit === LONG_EXPANSIONS) break;
        this.long--;
        limit = LONG_EXPANSIONS;
      }
      const popG = this.heapG[0]!;
      const u = this.pop();
      if (popG > g[u]!) continue;
      expansions++;
      if (u === b) {
        found = true;
        break;
      }
      const gu = g[u]!;
      for (let l = start[u]!, end = start[u + 1]!; l < end; l++) {
        const v = links[l]!;
        if (this.closed[v] || nav.blocked?.[v]) continue;
        if (bounds && (px[v]! < bounds.min.x || px[v]! > bounds.max.x || pz[v]! < bounds.min.z || pz[v]! > bounds.max.z ||
          py[v]! < bounds.min.y || py[v]! > bounds.max.y)) continue;
        const seen = stamp[v] === pass;
        if (seen && gu >= g[v]!) continue;
        let step = cost[l]!;
        if (avoid) {
          // Visibility belongs to the destination, shared by every incoming edge.
          // The search stamp expires it before the next soldier or a new sight line.
          if (!seen) this.exposed[v] = avoid.exposed(px[v]!, pz[v]!) ? 1 : 0;
          if (this.exposed[v]) step *= EXPOSED_COST;
        }
        const gv = gu + step;
        if (seen && gv >= g[v]!) continue;
        stamp[v] = pass;
        g[v] = gv;
        cameFrom[v] = u;
        const dx = Math.abs(px[v]! - bx), dz = Math.abs(pz[v]! - bz);
        this.push(v, gv + Math.max(dx, dz) + 0.41 * Math.min(dx, dz) + Math.abs(py[v]! - by), gv);
      }
    }
    if (!found) return false;
    this.smooth(a, b, out, avoid);
    if (out.count > 0 && out.count < MAX_POINTS) out.push(to.x, to.y, to.z);
    return out.count > 0;
  }

  /** Grid paths zigzag. Drops every node a straight walk can skip, so men cut across open floor as people do. */
  private smooth(a: number, b: number, out: Route, avoid: Exposure | null): void {
    const { trail, cameFrom } = this;
    const nav = this.nav!;
    let n = 0;
    for (let v = b; v >= 0; v = cameFrom[v]!) {
      trail[n++] = v;
      if (v === a) break;
    }
    let anchor = n - 1;
    out.push(nav.px[trail[anchor]!]!, nav.py[trail[anchor]!]!, nav.pz[trail[anchor]!]!);
    for (let i = n - 2; i >= 0; i--) {
      if (i > 0 && this.straight(trail[anchor]!, trail[i - 1]!, avoid)) continue;
      const v = trail[i]!;
      if (!out.push(nav.px[v]!, nav.py[v]!, nav.pz[v]!)) return;
      anchor = i;
    }
  }

  /**
   * True when a walk from node to node stays over walkable columns the whole way. With `avoid`, a cut may not step out into
   * view from cover either: straightening the route must not undo the detour the search just paid for.
   */
  private straight(a: number, b: number, avoid: Exposure | null): boolean {
    const nav = this.nav!;
    const ax = nav.px[a]!, ay = nav.py[a]!, az = nav.pz[a]!;
    const dx = nav.px[b]! - ax, dy = nav.py[b]! - ay, dz = nav.pz[b]! - az;
    const length = Math.hypot(dx, dz);
    const steps = Math.ceil(length / CUT_STEP);
    // Shoulders count. A line that only just clears a wall end has a man's arm through it.
    const sx = (-dz / length) * BODY_HALF, sz = (dx / length) * BODY_HALF;
    const open = avoid !== null && (avoid.exposed(ax, az) || avoid.exposed(ax + dx, az + dz));
    // The floor under the line, step by step: a walker climbs at most a step between samples, so a cut onto a stair's side fails.
    let floor = ay;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = ax + dx * t, y = ay + dy * t, z = az + dz * t;
      const h = this.floorAt(x, y, z);
      if (!(Math.abs(h - floor) <= STEP)) return false;
      floor = h;
      if (!this.overFloor(x + sx, y, z + sz) || !this.overFloor(x - sx, y, z - sz)) return false;
      if (avoid && !open && avoid.exposed(x, z)) return false;
    }
    return Math.abs(ay + dy - floor) <= STEP;
  }

  /** The floor's height under a point on a cut: the node within a slope's step of `y`, on its own plane. NaN for none, or shut. */
  private floorAt(x: number, y: number, z: number): number {
    const nav = this.nav!;
    const cell = nav.cell ?? 1;
    const cx = Math.floor((x - nav.minX) / cell), cz = Math.floor((z - nav.minZ) / cell);
    if (cx < 0 || cz < 0 || cx >= nav.nx || cz >= nav.nz) return NaN;
    const c = cz * nav.nx + cx;
    const slopeStep = SLOPE_STEP * cell;
    for (let i = nav.colStart[c]!, end = nav.colStart[c + 1]!; i < end; i++) {
      if (Math.abs(nav.py[i]! - y) >= slopeStep) continue;
      if (this.closed[i] !== 0 || nav.blocked?.[i]) return NaN;
      return nav.py[i]! + nav.slopeX[i]! * (x - nav.px[i]!) + nav.slopeZ[i]! * (z - nav.pz[i]!);
    }
    return NaN;
  }

  private overFloor(x: number, y: number, z: number): boolean {
    const nav = this.nav!;
    const cell = nav.cell ?? 1;
    const cx = Math.floor((x - nav.minX) / cell), cz = Math.floor((z - nav.minZ) / cell);
    if (cx < 0 || cz < 0 || cx >= nav.nx || cz >= nav.nz) return false;
    const c = cz * nav.nx + cx;
    const slopeStep = SLOPE_STEP * cell;
    for (let i = nav.colStart[c]!, end = nav.colStart[c + 1]!; i < end; i++) {
      if (Math.abs(nav.py[i]! - y) < slopeStep) return this.closed[i] === 0 && !nav.blocked?.[i];
    }
    return false;
  }
}
