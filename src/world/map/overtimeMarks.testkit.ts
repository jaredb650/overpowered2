/**
 * Shared checks for the Overtime map marks (piece 1C): build the real map headless (Rapier, the nav sample), then hold every
 * hover, drop, tank pad and approach to `MARK_RULES`. Used by killhouse-marks.test.ts and office-marks.test.ts, one map a file
 * because the map is chosen by `location.search` at import time.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../core/contracts';
import { MARK_RULES, type MarkPoint, type OvertimeMarks } from '../../enemies/outpost/overtime/plan';

type WorldT = import('../World').World;

export interface MarkWorld {
  world: WorldT;
  physics: Ctx['physics'];
}

export async function buildMarkWorld(map: string): Promise<MarkWorld> {
  vi.stubGlobal('location', { search: `?map=${map}` });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../World');
  const { createHeadlessGame } = await import('../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  const physics = game.ctx.physics;
  const world = new World(game.ctx);
  (game.ctx as Ctx).world = world;
  await world.build();
  (physics as unknown as { flushQueries(): void }).flushQueries();
  if ((await import('../nav')).LINK_WALK !== LINK_WALK) throw new Error('nav.ts renumbered its link kinds');
  return { world, physics };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DOWN = V(0, -1, 0);
/** Aircraft fly outside the invisible containment, so their queries carry `Air` and pass it, as the game's own do. */
const SKY_MASK = CG.World | CG.Air;

export type Mark = MarkPoint & { kind: 'hover' | 'drop' | 'pad' | 'mech'; reach: number };


export function allMarks(m: OvertimeMarks): Mark[] {
  return [
    ...m.mechPads.map(p => ({ ...p, kind: 'mech' as const, reach: p.radius })),
    ...m.hover.map(h => ({ ...h, kind: 'hover' as const, reach: ROPE_SPREAD })),
    ...m.drop.map(d => ({ ...d, kind: 'drop' as const, reach: d.radius })),
    ...m.pads.map(p => ({ ...p, kind: 'pad' as const, reach: Math.hypot(MARK_RULES.padBox.w, MARK_RULES.padBox.l) / 2 })),
  ];
}

/** The two ropes hang either side of the transport: men land anywhere within this of the hover point. */
export const ROPE_SPREAD = 2;
/** The transport's rotor disc. It hovers with this much clear sky round it. */
export const ROTOR = 6;
/** Room for the transport's body and rotor under the ceiling. */
export const HOVER_HEADROOM = 4;
/** The rooftop map's rule: a transport hovers at least this far above the floor it ropes onto. */
export const HOVER_MIN = 8;

/** The centre and a ring of `n` at `r`. */
export function ring(x: number, z: number, r: number, n = 8): [number, number][] {
  const out: [number, number][] = [[x, z]];
  for (let i = 0; i < n; i++) out.push([x + Math.cos((i * 2 * Math.PI) / n) * r, z + Math.sin((i * 2 * Math.PI) / n) * r]);
  return out;
}

/** Points over a whole disc: the centre and rings every `step` out to `r` (the rim always), about `step` apart round each. */
export function disc(x: number, z: number, r: number, step = 0.5): [number, number][] {
  const out: [number, number][] = [[x, z]];
  for (let rr = step; rr < r - 1e-6; rr += step) out.push(...ring(x, z, rr, Math.max(8, Math.ceil((2 * Math.PI * rr) / step))).slice(1));
  out.push(...ring(x, z, r, Math.max(8, Math.ceil((2 * Math.PI * r) / step))).slice(1));
  return out;
}

/** World points across a pad's footprint, every `step`, edges included. Local +Z is the pad's length (a camera's yaw). */
export function padGrid(p: { x: number; z: number; yaw: number }, w: number, l: number, step = 0.5): [number, number][] {
  const out: [number, number][] = [];
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  for (let a = -w / 2; a <= w / 2 + 1e-6; a += step) {
    for (let b = -l / 2; b <= l / 2 + 1e-6; b += step) out.push([p.x + a * c + b * s, p.z - a * s + b * c]);
  }
  return out;
}

/** Physics' collision word, (membership << 16) | filter. Not imported: Physics loads the dev flags, which read the stubbed URL. */
const groups = (membership: number, filter: number): number => ((membership & 0xffff) << 16) | (filter & 0xffff);
/** nav.ts's LINK_WALK; buildMarkWorld checks it still is. */
const LINK_WALK = 0;
/** The query word for `mask`, as Physics builds it: with `Air` in it the invisible containment is not met. What bodies pass (a bench's seat, a lamp's glass) is in nobody's way. */
const queryGroups = (mask: number): number => groups(mask & CG.Air ? CG.Air : 0xffff & ~CG.Sturdy, mask);
/**
 * Solids start this far above a mark's floor: just clear of the floor itself, so anything standing on it, of any size, is
 * inside the shape. Every mark's floor is flat to well under this (floorFaults allows 0.15 only for its rays).
 */
const LIFT = 0.03;

/** The nav's own arrays, read for the walking-route check (fields are private in TypeScript only). */
interface NavArrays {
  nodeCount: number;
  px: Float32Array; py: Float32Array; pz: Float32Array;
  blocked: Uint8Array;
  linkStart: Int32Array; linkTo: Int32Array; linkKind: Uint8Array;
  locate(p: THREE.Vector3, ring?: number): number;
}

export class MarkChecks {
  constructor(private readonly w: MarkWorld, private readonly marks: OvertimeMarks) {}

  private get nav() { return this.w.world.navGraph; }

  /**
   * The first solid overlapping a vertical cylinder of radius `r` from `y0` up to the ceiling (or a box, with `box`), or null.
   * One exact shape test against every collider, so nothing of any size inside it is missed between samples.
   */
  solidIn(x: number, z: number, y0: number, r: number, mask: number = CG.World, box?: { w: number; l: number; yaw: number; top: number }): RAPIER.Collider | null {
    const top = box ? y0 + box.top : this.marks.ceiling;
    const half = (top - y0) / 2;
    const shape = box ? new RAPIER.Cuboid(box.w / 2, half, box.l / 2) : new RAPIER.Cylinder(half, r);
    const yaw = box?.yaw ?? 0;
    const rot = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const world = (this.w.physics as unknown as { world: RAPIER.World }).world;
    return world.intersectionWithShape({ x, y: y0 + half, z }, rot, shape, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, queryGroups(mask));
  }

  /** Sky above (x, y, z) clear to the ceiling, as a thin column. */
  skyOpen(x: number, y: number, z: number, mask: number = CG.World): boolean {
    return this.solidIn(x, z, y + LIFT, 0.05, mask) === null;
  }

  /** The floor's height under (x, z), searching down from `y + 1`, or null with none within 2 m. */
  floorUnder(x: number, y: number, z: number): number | null {
    const hit = this.w.physics.raycast(V(x, y + 1, z), DOWN, 3, CG.World | CG.Sturdy);
    return hit ? hit.point.y : null;
  }

  /** The nearest nav node within `MARK_RULES.floorWithin` across the ground, on the mark's floor; null with none. */
  navNear(m: MarkPoint): THREE.Vector3 | null {
    const out = V(0, 0, 0);
    const r = MARK_RULES.floorWithin;
    if (!this.nav.nearest(V(m.x, m.y + 0.1, m.z), r + 0.5, out)) return null;
    if (Math.hypot(out.x - m.x, out.z - m.z) > r || Math.abs(out.y - m.y) > 0.5) return null;
    return out;
  }

  private get arrays(): NavArrays { return this.nav as unknown as NavArrays; }

  /** The nav node at a point, or -1. */
  nodeAt(p: THREE.Vector3): number { return this.arrays.locate(V(p.x, p.y + 0.1, p.z), 1); }

  /**
   * Metres of the shortest walk from node `a` to node `b`: walk links only (no drops, jumps or jump pads), never through a
   * blocked node, worked out fresh each call (the flow field's cached distances play no part). Infinity when there is none.
   * `cut(from, to)` refuses single links, for the test that proves a cut-off mark is reported.
   */
  walkRoute(a: number, b: number, cut?: (from: number, to: number) => boolean): number {
    const n = this.arrays;
    if (a < 0 || b < 0) return Infinity;
    const dist = new Float64Array(n.nodeCount).fill(Infinity);
    const heap: number[] = []; // pairs flattened: [d, node, d, node, ...] kept as a binary heap on d
    const push = (d: number, v: number) => {
      heap.push(d, v);
      let i = heap.length / 2 - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p * 2]! <= heap[i * 2]!) break;
        [heap[p * 2], heap[i * 2]] = [heap[i * 2]!, heap[p * 2]!];
        [heap[p * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1]!, heap[p * 2 + 1]!];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const top: [number, number] = [heap[0]!, heap[1]!];
      const lv = heap.pop()!, ld = heap.pop()!;
      if (heap.length) {
        heap[0] = ld; heap[1] = lv;
        let i = 0;
        const m = heap.length / 2;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let s = i;
          if (l < m && heap[l * 2]! < heap[s * 2]!) s = l;
          if (r < m && heap[r * 2]! < heap[s * 2]!) s = r;
          if (s === i) break;
          [heap[s * 2], heap[i * 2]] = [heap[i * 2]!, heap[s * 2]!];
          [heap[s * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1]!, heap[s * 2 + 1]!];
          i = s;
        }
      }
      return top;
    };
    dist[a] = 0;
    push(0, a);
    while (heap.length) {
      const [d, u] = pop();
      if (d > dist[u]!) continue;
      if (u === b) return d;
      for (let l = n.linkStart[u]!; l < n.linkStart[u + 1]!; l++) {
        if (n.linkKind[l] !== LINK_WALK) continue;
        const v = n.linkTo[l]!;
        if (n.blocked[v]) continue;
        if (cut?.(u, v)) continue;
        const nd = d + Math.hypot(n.px[v]! - n.px[u]!, n.py[v]! - n.py[u]!, n.pz[v]! - n.pz[u]!);
        if (nd < dist[v]!) { dist[v] = nd; push(nd, v); }
      }
    }
    return Infinity;
  }

  /** Nodes within `r` metres of a point on its floor: a mark's patch of nav, for the cut test. */
  nodesNear(m: MarkPoint, r: number): Set<number> {
    const n = this.arrays, out = new Set<number>();
    for (let i = 0; i < n.nodeCount; i++) {
      if (Math.abs(n.py[i]! - m.y) < 0.6 && Math.hypot(n.px[i]! - m.x, n.pz[i]! - m.z) <= r) out.add(i);
    }
    return out;
  }

  /** Least distance across the ground from any player start. */
  fromStart(m: MarkPoint): number {
    return Math.min(...this.w.world.playerSpawns.map(s => Math.hypot(s.position.x - m.x, s.position.z - m.z)));
  }

  private where(c: RAPIER.Collider): string {
    const t = c.translation();
    return `${t.x.toFixed(1)},${t.y.toFixed(1)},${t.z.toFixed(1)}`;
  }

  /**
   * What is wrong with the sky over a mark; empty when nothing is. The mark's whole circle (a pad's whole footprint) is one
   * solid shape from just above its floor to the ceiling, and a hover point's 6 m rotor disc another from rotor height up.
   */
  skyFaults(m: Mark): string[] {
    const bad: string[] = [];
    const y0 = m.y + LIFT;
    const p = m as unknown as { yaw: number };
    const hit = m.kind === 'pad'
      ? this.solidIn(m.x, m.z, y0, 0, CG.World, { w: MARK_RULES.padBox.w, l: MARK_RULES.padBox.l, yaw: p.yaw, top: this.marks.ceiling - y0 })
      : this.solidIn(m.x, m.z, y0, m.reach);
    if (hit) bad.push(`${m.kind} ${m.id}: something over it, the collider at ${this.where(hit)}`);
    if (m.kind === 'hover') {
      const h = (this.marks.hover.find(h => h.id === m.id))!.hover;
      if (h < HOVER_MIN) bad.push(`hover ${m.id}: ${h} m is lower than ${HOVER_MIN}`);
      if (m.y + h > this.marks.ceiling - HOVER_HEADROOM) bad.push(`hover ${m.id}: ${m.y + h} m leaves no headroom under ${this.marks.ceiling}`);
      const rotor = this.solidIn(m.x, m.z, m.y + h - 2.2, ROTOR, SKY_MASK);
      if (rotor) bad.push(`hover ${m.id}: the rotor disc meets the collider at ${this.where(rotor)}`);
    }
    return bad;
  }

  /** What is wrong with the ground under a mark: where men land, there must be floor at the mark's height, every 0.25 m. */
  floorFaults(m: Mark): string[] {
    const bad: string[] = [];
    const pts = m.kind === 'pad' ? padGrid(m as unknown as { x: number; z: number; yaw: number }, MARK_RULES.padBox.w, MARK_RULES.padBox.l, 0.25) : disc(m.x, m.z, m.reach, 0.25);
    for (const [x, z] of pts) {
      const f = this.floorUnder(x, m.y, z);
      if (f === null || Math.abs(f - m.y) > 0.15) bad.push(`${m.kind} ${m.id}: floor at ${x.toFixed(1)},${z.toFixed(1)} is ${f === null ? 'missing' : f.toFixed(2)}, not ${m.y}`);
    }
    return bad;
  }

  /** A pad's 6 x 11 x 4 m box: one exact shape test, so nothing inside it is missed. */
  padBoxFaults(p: OvertimeMarks['pads'][number]): string[] {
    const { w, l, h } = MARK_RULES.padBox;
    const hit = this.solidIn(p.x, p.z, p.y + LIFT, 0, CG.World, { w, l, yaw: p.yaw, top: h - LIFT });
    return hit ? [`pad ${p.id}: the collider at ${this.where(hit)} is inside its box`] : [];
  }

  /** An approach's line through `through` at its altitude, across the map: clear of everything, containment aside. */
  lineClear(yaw: number, altitude: number, through: { x: number; z: number }, half: number): boolean {
    const dir = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const from = V(through.x - dir.x * half, altitude, through.z - dir.z * half);
    return this.w.physics.raycast(from, dir, half * 2, SKY_MASK) === null;
  }
}

/** The angle between two headings, 0 to pi. */
export const turnBetween = (a: number, b: number): number => {
  const d = Math.abs(((a - b) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
  return d;
};

/**
 * The finish line for one map, as tests: counts, open sky to the ceiling, a walkable floor within 3 m, a walking route both
 * ways to the map's hub, 15 m or more from the player's start, the pads' clear box, and the approach lines.
 */
export function markSuite(map: OvertimeMarks['map'], load: () => Promise<OvertimeMarks>, extra?: (get: () => { w: MarkWorld; marks: OvertimeMarks; checks: MarkChecks }) => void): void {
  let w: MarkWorld;
  let marks: OvertimeMarks;
  let checks: MarkChecks;
  beforeAll(async () => {
    w = await buildMarkWorld(map);
    marks = await load();
    checks = new MarkChecks(w, marks);
  }, 180000);

  describe(`Overtime marks on ${map}`, () => {
    it('are for this map, with enough of each kind and no id twice', () => {
      expect(w.world.def.id).toBe(map);
      expect(marks.map).toBe(map);
      expect(marks.hover.length).toBeGreaterThanOrEqual(MARK_RULES.minHover);
      expect(marks.drop.length).toBeGreaterThanOrEqual(MARK_RULES.minDrop);
      expect(marks.pads.length).toBeGreaterThanOrEqual(MARK_RULES.minPads);
      expect(marks.approaches.length).toBeGreaterThanOrEqual(MARK_RULES.minApproaches);
      for (const list of [marks.hover, marks.drop, marks.pads, marks.approaches, marks.mechPads]) {
        const ids = list.map(m => m.id);
        expect(new Set(ids).size, ids.join()).toBe(ids.length);
      }
      expect(marks.mechPads.length, 'Frame pads').toBeGreaterThanOrEqual(MARK_RULES.minMechPads);
      for (const d of marks.drop) expect(d.radius, d.id).toBeGreaterThan(0);
      // The whole 7 m circle is what the sky and floor checks cover, so a pad may not claim less.
      for (const f of marks.mechPads) expect(f.radius * 2, f.id).toBeGreaterThanOrEqual(MARK_RULES.mechPadAcross);
      for (const p of marks.pads) expect(p.label.length, p.id).toBeGreaterThan(0);
    });

    it('counts only distinct places: no two marks of one kind within 2 m of each other', () => {
      const bad: string[] = [];
      for (const [kind, list] of [['hover', marks.hover], ['drop', marks.drop], ['pad', marks.pads], ['Frame pad', marks.mechPads]] as const) {
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!, b = list[j]!;
          const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          if (d < 2) bad.push(`${kind} ${a.id} and ${b.id} are ${d.toFixed(2)} m apart`);
        }
      }
      expect(bad).toEqual([]);
    });

    it('has open sky to the ceiling over every mark, its rope spread, drop circle, pad, Frame circle and rotor', () => {
      expect(allMarks(marks).flatMap(m => checks.skyFaults(m))).toEqual([]);
    });

    it('has floor at the mark\'s height wherever men land, and a walkable floor within 3 m of every mark', () => {
      const bad = allMarks(marks).flatMap(m => checks.floorFaults(m));
      for (const m of allMarks(marks)) if (!checks.navNear(m)) bad.push(`${m.kind} ${m.id}: no walkable floor within ${MARK_RULES.floorWithin} m`);
      expect(bad).toEqual([]);
    });

    it('gives every mark a walking route to the rest of the map and back (walk links only, worked out fresh), so nobody is stranded', () => {
      const hub = checks.nodeAt(w.world.def.navHub);
      expect(hub).toBeGreaterThanOrEqual(0);
      const far = 400;
      const bad: string[] = [];
      for (const m of allMarks(marks)) {
        const at = checks.navNear(m);
        const node = at ? checks.nodeAt(at) : -1;
        if (node < 0) { bad.push(`${m.kind} ${m.id}: off the nav`); continue; }
        const out = checks.walkRoute(node, hub), back = checks.walkRoute(hub, node);
        if (!(out < far)) bad.push(`${m.kind} ${m.id}: cannot walk to the hub (${out})`);
        if (!(back < far)) bad.push(`${m.kind} ${m.id}: cannot be walked to from the hub (${back})`);
      }
      expect(bad).toEqual([]);
    });

    it('keeps every mark 15 m or more from the player\'s start, across the ground', () => {
      expect(w.world.playerSpawns.length).toBeGreaterThan(0);
      const near = allMarks(marks).filter(m => checks.fromStart(m) < MARK_RULES.fromStart).map(m => `${m.kind} ${m.id} ${checks.fromStart(m).toFixed(1)} m`);
      expect(near).toEqual([]);
    });

    it('keeps each tank pad\'s 6 x 11 x 4 m box clear, on flat floor', () => {
      expect(marks.pads.flatMap(p => checks.padBoxFaults(p))).toEqual([]);
    });

    it('flies its approaches on four headings at least 60 degrees apart, over everything and under the ceiling', () => {
      const a = marks.approaches;
      const bad: string[] = [];
      for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
        if (turnBetween(a[i]!.yaw, a[j]!.yaw) < Math.PI / 3 - 1e-6) bad.push(`${a[i]!.id} and ${a[j]!.id} are under 60 degrees apart`);
      }
      const hub = w.world.def.navHub;
      for (const ap of a) {
        if (!(ap.altitude < marks.ceiling)) bad.push(`${ap.id}: ${ap.altitude} m is not under the ${marks.ceiling} m ceiling`);
        if (!checks.lineClear(ap.yaw, ap.altitude, hub, 200)) bad.push(`${ap.id}: its line over the hub hits something`);
      }
      // A transport comes in on one of them to every hover point, then sinks straight down to hover.
      for (const h of marks.hover) {
        if (!a.some(ap => checks.lineClear(ap.yaw, ap.altitude, h, 200))) bad.push(`hover ${h.id}: no approach line over it is clear`);
        if (!checks.skyOpen(h.x, h.y + h.hover, h.z)) bad.push(`hover ${h.id}: cannot sink from the approach to hover`);
      }
      expect(bad).toEqual([]);
    });

    it('puts every mark at its level\'s floor height', () => {
      const bad: string[] = [];
      for (const m of allMarks(marks)) {
        const f = checks.floorUnder(m.x, m.y, m.z);
        if (f === null || Math.abs(f - m.y) > 0.15) bad.push(`${m.kind} ${m.id}: y ${m.y} but floor ${f}`);
      }
      expect(bad).toEqual([]);
    });

    it('proves the clearance checks: a 0.3 m block (0.1 m on the floor) in a pad\'s box, a Frame circle, a drop circle, a rope spread, a rotor disc or high in the sky fails', () => {
      const phys = w.physics as unknown as { world: RAPIER.World; flushQueries(): void };
      const pad = marks.pads[0]!, mech = marks.mechPads[0]!, drop = marks.drop[0]!, hov = marks.hover[0]!;
      const c = Math.cos(pad.yaw), s = Math.sin(pad.yaw);
      // Off any sample grid: odd fractions of a metre and odd angles. `round(m, r, ang, dy)` is r out from a mark at ang, dy up.
      const round = (m: MarkPoint, r: number, ang: number, dy: number): readonly [number, number, number] =>
        [m.x + Math.cos(ang) * r, m.y + dy, m.z + Math.sin(ang) * r];
      const cases: { name: string; p: readonly [number, number, number]; size?: number; faults: () => string[] }[] = [
        { name: 'pad box', p: [pad.x + 1.37 * c + 2.61 * s, pad.y + 0.15, pad.z - 1.37 * s + 2.61 * c], faults: () => checks.padBoxFaults(pad) },
        { name: 'pad sky', p: [pad.x - 2.13 * c - 4.07 * s, pad.y + 12.3, pad.z + 2.13 * s - 4.07 * c], faults: () => checks.skyFaults({ ...pad, kind: 'pad', reach: 0 }) },
        { name: 'Frame circle', p: round(mech, mech.radius - 0.2, 0.41, 0.15), faults: () => checks.skyFaults({ ...mech, kind: 'mech', reach: mech.radius }) },
        { name: 'Frame sky', p: round(mech, 1.37, 5.3, 15.7), faults: () => checks.skyFaults({ ...mech, kind: 'mech', reach: mech.radius }) },
        { name: 'drop circle', p: round(drop, drop.radius * 0.9, 2.2, 0.15), faults: () => checks.skyFaults({ ...drop, kind: 'drop', reach: drop.radius }) },
        { name: 'rope spread', p: round(hov, 1.53, 0.66, 0.15), faults: () => checks.skyFaults({ ...hov, kind: 'hover', reach: ROPE_SPREAD }) },
        { name: 'rotor disc', p: round(hov, ROTOR - 0.4, 1.1, hov.hover - 1), faults: () => checks.skyFaults({ ...hov, kind: 'hover', reach: ROPE_SPREAD }) },
        // 0.1 m cubes sitting on the floor, between any floor samples.
        { name: 'pad box, 0.1 m on the floor', p: [pad.x - 2.37 * c + 3.13 * s, pad.y + 0.05, pad.z + 2.37 * s + 3.13 * c], size: 0.05, faults: () => checks.padBoxFaults(pad) },
        { name: 'Frame circle, 0.1 m on the floor', p: round(mech, mech.radius * 0.63, 2.71, 0.05), size: 0.05, faults: () => checks.skyFaults({ ...mech, kind: 'mech', reach: mech.radius }) },
        { name: 'drop circle, 0.1 m on the floor', p: round(drop, drop.radius * 0.47, 4.03, 0.05), size: 0.05, faults: () => checks.skyFaults({ ...drop, kind: 'drop', reach: drop.radius }) },
      ];
      const missed: string[] = [];
      for (const k of cases) {
        const [x, y, z] = k.p;
        expect(k.faults(), `${k.name} is clean before the block`).toEqual([]);
        const h = k.size ?? 0.15;
        const block = w.physics.addStaticBox(V(x, y, z), V(h, h, h), null, 'concrete');
        phys.flushQueries();
        if (k.faults().length === 0) missed.push(`${k.name}: a ${(h * 2).toFixed(1)} m block at ${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)} was not seen`);
        phys.world.removeCollider(block, false);
        phys.flushQueries();
        expect(k.faults(), `${k.name} is clean again`).toEqual([]);
      }
      expect(missed).toEqual([]);
    });

    it('proves the route check: a mark whose walk links in and out are cut is reported stranded', () => {
      const hub = checks.nodeAt(w.world.def.navHub);
      for (const m of [marks.mechPads[0]!, marks.drop[0]!]) {
        const node = checks.nodeAt(checks.navNear(m)!);
        expect(checks.walkRoute(node, hub)).toBeLessThan(400);
        expect(checks.walkRoute(hub, node)).toBeLessThan(400);
        const patch = checks.nodesNear(m, ('radius' in m ? m.radius : 3) + 1);
        expect(patch.has(node)).toBe(true);
        const cutIn = (u: number, v: number) => !patch.has(u) && patch.has(v);
        const cutOut = (u: number, v: number) => patch.has(u) && !patch.has(v);
        expect(checks.walkRoute(hub, node, cutIn), `${m.id}: cut its way in`).toBe(Infinity);
        expect(checks.walkRoute(node, hub, cutOut), `${m.id}: cut its way out`).toBe(Infinity);
      }
    });

    extra?.(() => ({ w, marks, checks }));
  });
}
