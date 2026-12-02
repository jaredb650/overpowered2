/**
 * Ambient occlusion for a gun whose mods take the place of each other.
 *
 * The kit's bake (kit/ao.ts) splats every part of a model into one grid, hidden mod parts too, so a part that stands where
 * another does (a second launcher inside the first, four warheads on one nose) shades it black, and every mod added darkens the
 * bare gun a little. Here the bake is done in passes instead. A pass names the parts that are on the gun together (`on`), and
 * then groups of parts that are fitted on top of those one at a time (`shade`): each group is lit as if it and the `on` parts
 * were the whole gun, and nothing else is touched. The marching is the kit's, number for number, so a part shaded here sits
 * beside one shaded there without a seam.
 *
 * Build the model with `ao: false` (kit/model.ts) after calling this, or the kit's bake runs over it.
 */
import * as THREE from 'three';
import type { Layer, PartNode } from '../kit/mesher';

export interface AoPass {
  /** Parts on the gun in this pass, by name, besides the root's own geometry. A part's children are not counted with it. */
  readonly on: readonly string[];
  /** Groups of parts, each shaded alone on top of `on`. A name that is also in `on` is shaded with the rest of `on` in place. */
  readonly shade: readonly (readonly string[])[];
}

interface Item { layer: Layer; x: number; y: number; z: number }

const DIRS: [number, number, number][] = [];
{
  // Fibonacci hemisphere around +Z: the kit's.
  const n = 14;
  for (let i = 0; i < n; i++) {
    const z = 0.12 + (0.88 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.39996;
    DIRS.push([Math.cos(a) * r, Math.sin(a) * r, z]);
  }
}
const REACH = [2.2, 3.6, 5.8, 9.5, 15];
const WEIGHT = [1, 0.8, 0.6, 0.4, 0.25];
const WSUM = 3.05;
const PAD = 16;

/** Every part's solid layer with where it sits at rest, by name. The root is ''. */
function index(root: PartNode): Map<string, Item> {
  const out = new Map<string, Item>();
  const walk = (node: PartNode, name: string, x: number, y: number, z: number): void => {
    const hard = node.layers.get('hard');
    if (hard && hard.count > 0) out.set(name, { layer: hard, x, y, z });
    for (const c of node.children) walk(c, c.name, x + c.pivot.x, y + c.pivot.y, z + c.pivot.z);
  };
  walk(root, '', 0, 0, 0);
  return out;
}

/** Shades the parts named in `passes`, a pass at a time. `cell` is the grid's, metres: the kit's is the gun's length over 220. */
export function bakeModAo(root: PartNode, passes: readonly AoPass[], cell = 0.0034, strength = 1.15): void {
  const items = index(root);
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
  const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const used = new Set<string>(['']);
  for (const pass of passes) {
    for (const name of pass.on) used.add(name);
    for (const group of pass.shade) for (const name of group) used.add(name);
  }
  for (const name of used) {
    const it = items.get(name);
    if (!it) continue;
    const p = it.layer.p;
    for (let i = 0; i < it.layer.count; i++) {
      const x = p[i * 3]! + it.x, y = p[i * 3 + 1]! + it.y, z = p[i * 3 + 2]! + it.z;
      if (x < lo.x) lo.x = x; if (y < lo.y) lo.y = y; if (z < lo.z) lo.z = z;
      if (x > hi.x) hi.x = x; if (y > hi.y) hi.y = y; if (z > hi.z) hi.z = z;
    }
  }
  if (lo.x > hi.x) return;
  const inv = 1 / cell;
  const nx = Math.ceil((hi.x - lo.x) * inv) + PAD * 2;
  const ny = Math.ceil((hi.y - lo.y) * inv) + PAD * 2;
  const nz = Math.ceil((hi.z - lo.z) * inv) + PAD * 2;
  const ox = lo.x - PAD * cell, oy = lo.y - PAD * cell, oz = lo.z - PAD * cell;
  // Bit 1: the parts that are on. Bit 2: the group being shaded.
  const grid = new Uint8Array(nx * ny * nz);

  const splat = (it: Item, bit: number, set: boolean): void => {
    const p = it.layer.p;
    const idx = it.layer.i;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
      const ax = p[a]! + it.x, ay = p[a + 1]! + it.y, az = p[a + 2]! + it.z;
      const bx = p[b]! + it.x, by = p[b + 1]! + it.y, bz = p[b + 2]! + it.z;
      const cx = p[c]! + it.x, cy = p[c + 1]! + it.y, cz = p[c + 2]! + it.z;
      const longest = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
      const steps = Math.min(64, Math.max(1, Math.ceil(longest * inv * 1.2)));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const u = i / steps, v = j / steps, w = 1 - u - v;
          const gx = ((ax * w + bx * u + cx * v - ox) * inv) | 0;
          const gy = ((ay * w + by * u + cy * v - oy) * inv) | 0;
          const gz = ((az * w + bz * u + cz * v - oz) * inv) | 0;
          const k = (gz * ny + gy) * nx + gx;
          grid[k] = set ? grid[k]! | bit : grid[k]! & ~bit;
        }
      }
    }
  };

  const march = (it: Item): void => {
    const { p, n, a } = it.layer;
    for (let i = 0; i < it.layer.count; i++) {
      const px = p[i * 3]! + it.x, py = p[i * 3 + 1]! + it.y, pz = p[i * 3 + 2]! + it.z;
      const wx = n[i * 3]!, wy = n[i * 3 + 1]!, wz = n[i * 3 + 2]!;
      const flat = Math.abs(wz) < 0.9;
      const ux0 = flat ? -wy : 0, uy0 = flat ? wx : -wz, uz0 = flat ? 0 : wy;
      const ul = 1 / (Math.hypot(ux0, uy0, uz0) || 1);
      const ux = ux0 * ul, uy = uy0 * ul, uz = uz0 * ul;
      const vx = wy * uz - wz * uy, vy = wz * ux - wx * uz, vz = wx * uy - wy * ux;
      let occ = 0;
      for (const d of DIRS) {
        const dx = ux * d[0] + vx * d[1] + wx * d[2];
        const dy = uy * d[0] + vy * d[1] + wy * d[2];
        const dz = uz * d[0] + vz * d[1] + wz * d[2];
        let hit = 0;
        for (let s = 0; s < REACH.length; s++) {
          const r = REACH[s]! * cell;
          const gx = ((px + dx * r - ox) * inv) | 0;
          const gy = ((py + dy * r - oy) * inv) | 0;
          const gz = ((pz + dz * r - oz) * inv) | 0;
          if (gx < 0 || gy < 0 || gz < 0 || gx >= nx || gy >= ny || gz >= nz) break;
          if (grid[(gz * ny + gy) * nx + gx]) { hit = WEIGHT[s]!; break; }
        }
        occ += hit * d[2];
      }
      occ /= DIRS.length * (WSUM / REACH.length) * 0.55;
      a[i * 4 + 3] = Math.round(Math.max(0, 1 - occ * strength) * 255);
    }
  };

  const rootItem = items.get('');
  for (const pass of passes) {
    grid.fill(0);
    if (rootItem) splat(rootItem, 1, true);
    const on = new Set(pass.on);
    for (const name of on) {
      const it = items.get(name);
      if (it) splat(it, 1, true);
    }
    for (const group of pass.shade) {
      const extra: Item[] = [];
      for (const name of group) {
        const it = items.get(name);
        if (!it) continue;
        if (!on.has(name)) { splat(it, 2, true); extra.push(it); }
      }
      for (const name of group) {
        const it = items.get(name);
        if (it) march(it);
      }
      for (const it of extra) splat(it, 2, false);
    }
  }
}

/** A copy of `node` with only the parts `keep` allows, sharing their geometry: what the kit's own bake is run over. */
export function pruned(node: PartNode, keep: (name: string) => boolean): PartNode {
  return { ...node, children: node.children.filter(c => keep(c.name)).map(c => pruned(c, keep)) };
}
