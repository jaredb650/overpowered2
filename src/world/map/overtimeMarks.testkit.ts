/**
 * Shared checks for the Overtime map marks (piece 1C): build the real map headless (Rapier, the nav sample), then hold every
 * hover, drop, tank pad and approach to `MARK_RULES`. Used by killhouse-marks.test.ts and office-marks.test.ts, one map a file
 * because the map is chosen by `location.search` at import time.
 */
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
  return { world, physics };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DOWN = V(0, -1, 0);
/** Aircraft fly outside the invisible containment, so their queries carry `Air` and pass it, as the game's own do. */
const SKY_MASK = CG.World | CG.Air;

export type Mark = MarkPoint & { kind: 'hover' | 'drop' | 'pad' | 'mech'; reach: number };

/** The captured Frame's standing circle, metres across (the plan's 2.8). */
export const MECH_PAD = 7;

export function allMarks(m: OvertimeMarks, mech: readonly MarkPoint[] = []): Mark[] {
  return [
    ...mech.map(p => ({ ...p, kind: 'mech' as const, reach: MECH_PAD / 2 })),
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

/** Points over a whole disc: the centre and rings every 0.5 m out to `r`, about one point every 0.5 m round each. */
export function disc(x: number, z: number, r: number): [number, number][] {
  const out: [number, number][] = [[x, z]];
  for (let rr = 0.5; rr < r + 1e-6; rr += 0.5) out.push(...ring(x, z, rr, Math.max(8, Math.ceil((2 * Math.PI * rr) / 0.5))).slice(1));
  if (out.length && Math.abs((r / 0.5) % 1) > 1e-6) out.push(...ring(x, z, r, Math.ceil((2 * Math.PI * r) / 0.5)).slice(1));
  return out;
}

/** World points across a pad's footprint, every 0.5 m, edges included. Local +Z is the pad's length (a camera's yaw). */
export function padGrid(p: { x: number; z: number; yaw: number }, w: number, l: number, step = 0.5): [number, number][] {
  const out: [number, number][] = [];
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  for (let a = -w / 2; a <= w / 2 + 1e-6; a += step) {
    for (let b = -l / 2; b <= l / 2 + 1e-6; b += step) {
      // Yaw turns local (a, b) the way the camera turns: forward (0, -1) becomes (-sin, -cos).
      out.push([p.x + a * c + b * s, p.z - a * s + b * c]);
    }
  }
  return out;
}

export class MarkChecks {
  constructor(private readonly w: MarkWorld, private readonly marks: OvertimeMarks) {}

  private get nav() { return this.w.world.navGraph; }

  /** Sky above (x, y, z) clear to the ceiling. */
  skyOpen(x: number, y: number, z: number, mask: number = CG.World): boolean {
    const from = y + 0.2;
    return this.w.physics.raycast(V(x, from, z), UP, this.marks.ceiling - from, mask) === null;
  }

  /** The floor's height under (x, z), searching down from `y + 1`, or null with none within 2 m. */
  floorUnder(x: number, y: number, z: number): number | null {
    const hit = this.w.physics.raycast(V(x, y + 1, z), DOWN, 3, CG.World);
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

  route(from: THREE.Vector3, to: THREE.Vector3): number {
    this.nav.setTarget(to);
    this.nav.settle();
    return this.nav.pathDistance(from);
  }

  /** Least distance across the ground from any player start. */
  fromStart(m: MarkPoint): number {
    return Math.min(...this.w.world.playerSpawns.map(s => Math.hypot(s.position.x - m.x, s.position.z - m.z)));
  }

  /** What is wrong with the sky over a mark; empty when nothing is. */
  skyFaults(m: Mark): string[] {
    const bad: string[] = [];
    const pts = m.kind === 'pad' ? padGrid(m as unknown as { x: number; z: number; yaw: number }, MARK_RULES.padBox.w, MARK_RULES.padBox.l) : disc(m.x, m.z, m.reach);
    for (const [x, z] of pts) if (!this.skyOpen(x, m.y, z)) bad.push(`${m.kind} ${m.id}: roofed at ${x.toFixed(1)},${z.toFixed(1)}`);
    if (m.kind === 'hover') {
      const h = (this.marks.hover.find(h => h.id === m.id))!.hover;
      if (h < HOVER_MIN) bad.push(`hover ${m.id}: ${h} m is lower than ${HOVER_MIN}`);
      if (m.y + h > this.marks.ceiling - HOVER_HEADROOM) bad.push(`hover ${m.id}: ${m.y + h} m leaves no headroom under ${this.marks.ceiling}`);
      for (const [x, z] of ring(m.x, m.z, ROTOR)) if (!this.skyOpen(x, m.y + h - 2.2, z, SKY_MASK)) bad.push(`hover ${m.id}: rotor clips at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
    return bad;
  }

  /** What is wrong with the ground under a mark: where men land, there must be floor at the mark's height. */
  floorFaults(m: Mark): string[] {
    const bad: string[] = [];
    const pts = m.kind === 'pad' ? padGrid(m as unknown as { x: number; z: number; yaw: number }, MARK_RULES.padBox.w, MARK_RULES.padBox.l, 1) : disc(m.x, m.z, m.reach);
    for (const [x, z] of pts) {
      const f = this.floorUnder(x, m.y, z);
      if (f === null || Math.abs(f - m.y) > 0.15) bad.push(`${m.kind} ${m.id}: floor at ${x.toFixed(1)},${z.toFixed(1)} is ${f === null ? 'missing' : f.toFixed(2)}, not ${m.y}`);
    }
    return bad;
  }

  /** A pad's 6 x 11 x 4 m box: nothing inside it. Rays up from the floor every 0.5 m, then along it at three heights. */
  padBoxFaults(p: OvertimeMarks['pads'][number]): string[] {
    const { w, l, h } = MARK_RULES.padBox;
    const bad: string[] = [];
    for (const [x, z] of padGrid(p, w, l)) {
      if (this.w.physics.raycast(V(x, p.y + 0.05, z), UP, h, CG.World)) bad.push(`pad ${p.id}: something at ${x.toFixed(1)},${z.toFixed(1)} under ${h} m`);
    }
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    for (let a = -w / 2; a <= w / 2 + 1e-6; a += 0.5) {
      for (const y of [0.3, h / 2, h - 0.1]) {
        const ox = p.x + a * c - (l / 2) * s, oz = p.z - a * s - (l / 2) * c;
        if (this.w.physics.raycast(V(ox, p.y + y, oz), V(s, 0, c), l, CG.World)) bad.push(`pad ${p.id}: something along the box at ${a}, ${y} m`);
      }
    }
    return bad;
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
export function markSuite(map: OvertimeMarks['map'], load: () => Promise<OvertimeMarks>, loadMech: () => Promise<readonly MarkPoint[]>, extra?: (get: () => { w: MarkWorld; marks: OvertimeMarks; mech: readonly MarkPoint[]; checks: MarkChecks }) => void): void {
  let w: MarkWorld;
  let mech: readonly MarkPoint[];
  let marks: OvertimeMarks;
  let checks: MarkChecks;
  beforeAll(async () => {
    w = await buildMarkWorld(map);
    marks = await load();
    mech = await loadMech();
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
      for (const list of [marks.hover, marks.drop, marks.pads, marks.approaches]) {
        const ids = list.map(m => m.id);
        expect(new Set(ids).size, ids.join()).toBe(ids.length);
      }
      expect(mech.length, 'Frame pads').toBeGreaterThanOrEqual(8);
      expect(new Set(mech.map(m => m.id)).size).toBe(mech.length);
      for (const d of marks.drop) expect(d.radius, d.id).toBeGreaterThan(0);
      for (const p of marks.pads) expect(p.label.length, p.id).toBeGreaterThan(0);
    });

    it('has open sky to the ceiling over every mark, its rope spread, drop circle, pad, Frame circle and rotor', () => {
      expect(allMarks(marks, mech).flatMap(m => checks.skyFaults(m))).toEqual([]);
    });

    it('has floor at the mark\'s height wherever men land, and a walkable floor within 3 m of every mark', () => {
      const bad = allMarks(marks, mech).flatMap(m => checks.floorFaults(m));
      for (const m of allMarks(marks, mech)) if (!checks.navNear(m)) bad.push(`${m.kind} ${m.id}: no walkable floor within ${MARK_RULES.floorWithin} m`);
      expect(bad).toEqual([]);
    });

    it('gives every mark a walking route to the rest of the map and back, so nobody is stranded', () => {
      const hub = w.world.def.navHub;
      const far = 400;
      const bad: string[] = [];
      for (const m of allMarks(marks, mech)) {
        const at = checks.navNear(m);
        if (!at) { bad.push(`${m.kind} ${m.id}: off the nav`); continue; }
        const out = checks.route(at, hub), back = checks.route(hub, at);
        if (!(out < far)) bad.push(`${m.kind} ${m.id}: cannot walk to the hub (${out})`);
        if (!(back < far)) bad.push(`${m.kind} ${m.id}: the hub cannot walk to it (${back})`);
      }
      expect(bad).toEqual([]);
    });

    it('keeps every mark 15 m or more from the player\'s start, across the ground', () => {
      expect(w.world.playerSpawns.length).toBeGreaterThan(0);
      const near = allMarks(marks, mech).filter(m => checks.fromStart(m) < MARK_RULES.fromStart).map(m => `${m.kind} ${m.id} ${checks.fromStart(m).toFixed(1)} m`);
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
      for (const m of allMarks(marks, mech)) {
        const f = checks.floorUnder(m.x, m.y, m.z);
        if (f === null || Math.abs(f - m.y) > 0.15) bad.push(`${m.kind} ${m.id}: y ${m.y} but floor ${f}`);
      }
      expect(bad).toEqual([]);
    });

    extra?.(() => ({ w, marks, mech, checks }));
  });
}
