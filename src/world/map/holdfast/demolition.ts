/** Foreclosure-specific structures. Each piece owns its skin all the way from the static batch to the wreckage. */
import * as THREE from 'three';
import {
  makeStairNode, type StructuralClusterSpec, type StructuralNodeSpec, type TerraceClusterOptions,
} from '../../destruction';
import type { Kit } from '../../kit/kit';
import { FACE, Geo } from '../../kit/geo';
import { finalizeSignUVs, signId, signRect, type SignName } from '../../kit/signs';
import { AISLE, BOX, FUEL, GANTRY, type Rgb, type Stack, type Vec } from './plan';

type Part = StructuralNodeSpec;

/** Convert one skin without a permanent scene object. Keep the whole part in one local panel bucket. */
export function skin(draw: (geo: Geo) => void): THREE.BufferGeometry {
  const geo = new Geo();
  geo.setChunkBounds(-20, 100);
  draw(geo.use('panel'));
  const [b] = geo.buckets.values();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.p.slice(0, 3 * b.nv), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.n.slice(0, 3 * b.nv), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(b.uv.slice(0, 2 * b.nv), 2));
  g.setAttribute('color', new THREE.BufferAttribute(b.c.slice(0, 4 * b.nv), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(b.idx.subarray(0, b.ni)), 1));
  return g;
}

/** Corrugations, ironwork and lock bars share one material so a row fits in one draw call.
 * Only tessellate the ribs. The roof and floor are each two triangles. */
function freightSkin(hx: number, hy: number, hz: number, tint: Rgb): THREE.BufferGeometry {
  return skin(g => {
    g.tint(tint[0] * 1.6, tint[1] * 1.6, tint[2] * 1.6);
    g.box(0, 0, 0, hx, hy, hz, FACE.px | FACE.nx | FACE.py | FACE.ny);
    for (const sign of [-1, 1]) {
      g.push(0, 0, 0, sign > 0 ? 0 : Math.PI);
      for (let i = 0; i < 36; i++) {
        const a = (i / 18 - 1) * hx, b = ((i + 1) / 18 - 1) * hx;
        const u = i % 2 ? hz - 0.08 : hz, v = i % 2 ? hz : hz - 0.08;
        g.quad(a, -hy, u, b, -hy, v, b, hy, v, a, hy, u);
      }
      g.pop();
    }
    g.tint(0.21, 0.22, 0.24);
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        g.box(side * (hx - 0.08), 0, end * (hz - 0.075), 0.09, hy, 0.09, FACE.sides);
        g.box(0, side * (hy - 0.07), end * (hz - 0.04), hx, 0.07, 0.06, FACE.pz | FACE.nz | FACE.py | FACE.ny);
      }
    }
    g.tint(0.54, 0.55, 0.57);
    for (const offset of [-0.74, -0.16, 0.16, 0.74]) {
      g.box(hx + 0.016, 0, hz * offset, 0.022, hy - 0.13, 0.027, FACE.px | FACE.nz | FACE.pz);
    }
    g.tint(1.0, 0.88, 0.42).box(hx + 0.004, hy - 0.43, hz * 0.45, 0.004, 0.17, 0.21, FACE.px);
  });
}

function freight(id: string, pos: Vec, width: number, yaw: number, color: Rgb, below?: string): Part {
  const hx = BOX.l / 2, hy = BOX.h / 2, hz = width / 2;
  return {
    id, pos, half: [hx, hy, hz], yaw, color, mat: 'panel', kind: 'wall', hp: 205, tier: 1,
    geometry: () => freightSkin(hx, hy, hz, color), breakup: 'sheet',
    anchored: !below, supports: below ? [below] : [], navBlock: !below,
    // A falling load can punch through a nearby shed or another pile. Damage doesn't propagate
    // sideways inside its own stack, so cutting one lane still leaves the neighbouring lanes in play.
    impactRadius: below ? 4.6 : 2.5, impactDamage: below ? 148 : 60,
  };
}

/** The boxes stack on their own corner castings. The whole row does not disappear when one end is cut. */
export function freightStack(s: Stack, palette: readonly Rgb[], rng: () => number): StructuralClusterSpec {
  const alongX = s.along === 'x';
  const length = alongX ? s.x1 - s.x0 : s.z1 - s.z0, width = alongX ? s.z1 - s.z0 : s.x1 - s.x0;
  const bays = Math.round(length / BOX.l), lanes = Math.max(1, Math.round(width / BOX.w)), pitch = width / lanes;
  const nodes: Part[] = [];
  for (let level = 0; level < s.levels; level++) {
    for (let a = 0; a < bays; a++) for (let b = 0; b < lanes; b++) {
      const u = (a + 0.5) * BOX.l, v = (b + 0.5) * pitch;
      const x = s.x0 + (alongX ? u : v), z = s.z0 + (alongX ? v : u);
      const key = a + '.' + b + '.';
      const visible = !a || a === bays - 1 || !b || b === lanes - 1 || level === s.levels - 1;
      // Keep the seeded draws identical to the old static stack so downstream prop placements stay stable.
      const tint = palette[visible ? Math.floor(rng() * palette.length) : (a + b + level) % palette.length]!;
      const shade = visible ? 0.82 + rng() * 0.26 : 0.93;
      nodes.push(freight(key + level, [x, (level + 0.5) * BOX.h, z], pitch, alongX ? 0 : Math.PI / 2,
        [tint[0] * shade, tint[1] * shade, tint[2] * shade], level ? key + (level - 1) : undefined));
    }
  }
  return { tag: 'cargo.' + s.id, kind: 'cargo', label: 'BONDED FREIGHT ' + s.id, value: 125_000, nodes, collapseThreshold: 0.55 };
}

/** Draw the sign from the same compacted atlas as the static map. Reserve the slot at authoring
 * time and resolve its final row at runtime once every district has registered its signs. */
export function placard(name: SignName, pos: Vec, yaw: number, w: number, h: number, supports: string[]): Part {
  const [u0, v0, u1, v1] = signRect(signId(name));
  return {
    id: 'placard', pos, yaw, half: [w / 2, h / 2, 0.065], hp: 52, tier: 1, kind: 'wall', mat: 'signs',
    materialClass: 'metal', supportRole: 'infill', anchored: false, supports, fractureGrid: [1, 1],
    geometry: () => {
      const g = new THREE.BoxGeometry(w, h, 0.13, 5, 2, 1);
      const uv = g.getAttribute('uv'), normal = g.getAttribute('normal');
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(normal.getZ(i)) > 0.9) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
        else uv.setXY(i, u0 + 0.01, v0 - 0.1);
      }
      finalizeSignUVs(uv.array as Float32Array, uv.count);
      g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(uv.count * 4).fill(255), 4, true));
      return g;
    },
  };
}

function append(c: StructuralClusterSpec, ...parts: Part[]): StructuralClusterSpec {
  return { ...c, nodes: [...c.nodes, ...parts] };
}

/** Keep the collider's full-width running surface. The riveted web, maintenance rail and
 * diagonal stiffeners below it travel with their span when the bearing is knocked out. */
function craneSteel(n: Part): void {
  const [x, y, z] = n.half instanceof THREE.Vector3 ? n.half.toArray() : n.half;
  if (n.kind === 'craneBoom' && n.id !== 'hook_block') {
    n.breakup = 'sheet';
    n.materialClass = 'metal';
    n.mat = 'panel';
    n.color = [0.82, 0.48, 0.1];
    n.geometry = () => skin(g => {
      const bays = Math.ceil(x / 1.5) * 2, step = 2 * x / bays;
      g.tint(0.17, 0.21, 0.26).box(0, 0, 0, x, y - 0.09, z - 0.21);
      for (const side of [-1, 1]) {
        g.tint(0.97, 0.56, 0.12).box(0, side * (y - 0.08), 0, x, 0.08, z);
        g.tint(0.3).box(0, -y - 0.056, side * (z - 0.46), x, 0.08, 0.065);
        for (let i = 0; i < bays; i++) {
          const a = i * step - x, d = (i % 2 ? 1 : -1) * (y - 0.12);
          g.tint(0.94, 0.64, 0.24).cyl(a, d, side * (z - 0.11), a + step, -d, side * (z - 0.11), 0.115, 0.115, 5);
          g.tint(0.63, 0.36, 0.11).box(a, d, side * (z - 0.08), 0.13, 0.13, 0.09);
        }
      }
    });
  } else if (n.id === 'cab_north' || n.id === 'cab_south') {
    // Recess the glass between the posts. Both ends stay open for the run along the boom.
    n.mat = 'panel';
    n.materialClass = 'metal';
    n.breakup = 'sheet';
    n.geometry = () => skin(g => {
      g.tint(0.13, 0.29, 0.38).box(0, 0.34, 0, x, 0.86, z - 0.065);
      g.tint(1, 0.61, 0.13).box(0, -1, 0, x, 0.5, z);
      g.box(0, y - 0.16, 0, x, 0.16, z);
      g.tint(0.17, 0.21, 0.24).box(0, -0.49, 0, x, 0.07, z + 0.025);
      for (let i = -2; i <= 2; i++) {
        g.box(i * (x - 0.075) / 2, 0.34, 0, 0.075, 0.86, z);
      }
      g.box(0, -y + 0.11, 0, x, 0.11, z + 0.02);
      for (const side of [-1, 1]) {
        g.tint(0.35, 0.56, 0.66).box(0, 1.05, side * (z - 0.06), x - 0.13, 0.09, 0.008);
        g.tint(0.98, 0.88, 0.6).box(0, -0.74, side * z, x, 0.065, 0.016);
        for (let i = 0; i < 3; i++) {
          g.tint(0.3).box(-x + 0.85, -0.96 - i * 0.13, side * z, 0.59, 0.033, 0.03);
        }
      }
    });
  } else if (n.id === 'cab_roof') {
    n.mat = 'panel';
    n.materialClass = 'metal';
    n.breakup = 'sheet';
    n.geometry = () => skin(g => {
      g.tint(0.28, 0.34, 0.39).box(0, 0, 0, x, y, z);
      for (let i = -5; i <= 5; i++) g.box(i * 0.65, y, 0, 0.038, 0.055, z);
      for (const side of [-1, 1]) {
        g.tint(1, 0.63, 0.15).box(0, 0, side * z, x, y + 0.06, 0.06);
        g.box(side * x, 0, 0, 0.06, y + 0.06, z);
      }
    });
  } else if (n.id === 'tower_mast' || n.id.startsWith('east_leg')) {
    n.mat = 'panel';
    n.geometry = () => skin(g => {
      g.tint(0.25, 0.28, 0.31).box(0, 0, 0, x - 0.15, y, z - 0.15);
      for (const side of [-1, 1]) {
        g.tint(0.93, 0.72, 0.23).cyl(-x + 0.16, -y + 0.2, side * (z - 0.04),
          x - 0.16, y * 0.46, side * (z - 0.04), 0.1, 0.1, 5);
        for (const end of [-1, 1]) {
          g.tint(1, 0.61, 0.15).box(side * (x - 0.14), 0, end * (z - 0.14), 0.15, y, 0.15);
          g.tint(0.94, 0.62, 0.15).cyl(side * (x - 0.04), end * (y - 0.2), z - 0.15,
            side * (x - 0.04), 0, -z + 0.15, 0.12, 0.12, 5);
        }
        g.tint(0.95, 0.53, 0.09).box(0, side * (y - 0.13), 0, x + 0.06, 0.13, z + 0.06);
        g.tint(0.93).box(x + 0.12, 0, side * 0.37, 0.05, y, 0.045);
      }
      for (let i = 0; i < 2 * y; i += 0.43) g.box(x + 0.12, i - y, 0, 0.04, 0.036, 0.37);
    });
  } else if (n.id === 'hook_block') {
    n.mat = 'panel';
    n.geometry = () => skin(g => {
      g.tint(0.3).bevel(0, 0, 0, x, y, z, 0.14);
      for (const s of [-1, 1]) {
        g.tint(1, 0.57, 0.06).box(0, -0.42, s * z, 0.77, 0.14, 0.036);
        for (const e of [-1, 1]) {
          g.tint(0.69).cyl(s * 0.54, 0.38, e * 0.88, s * 1.12, -0.66, e * 5.85, 0.046, 0.046, 6);
        }
      }
    });
  }
  if (n.mat === 'paintYellow') n.materialClass = 'metal';
}

/** A sacrificial hoist and real suspended load over the road. Either break the winch, or take
 * the entire east girder down. A lifted box clears the Frame's head and the ground traffic below. */
export function loadGantry(crane: StructuralClusterSpec): StructuralClusterSpec {
  const x = (AISLE.x0 + AISLE.x1) / 2, z = (GANTRY.z0 + GANTRY.z1) / 2;
  const high = GANTRY.under, low = 14.65;
  const cable: Part = {
    id: 'hoist', pos: [x, (high + low) / 2, z], half: [0.24, (high - low) / 2, 0.24], mat: 'hazard',
    hp: 42, tier: 1, breakaway: true, materialClass: 'metal', kind: 'wall',
    anchored: false, supports: ['girder_east'], loadCapacity: 1e6,
  };
  const load = freight('sling', [x, 12.05, z], BOX.w, Math.PI / 2, [0.94, 0.34, 0.06], 'hook_block');
  load.breakaway = true;
  load.hp = 75;
  load.dropDamage = 1200;
  load.impactRadius = 7.2;
  load.impactDamage = 215;
  return append({
    ...crane,
    links: crane.links!.filter(([, b]) => b !== 'hook_block'),
    nodes: crane.nodes.map(n => n.id === 'hook_block'
      ? { ...n, supports: ['hoist'], half: [0.82, 0.65, 1.05], pos: [x, 14, z], impactRadius: 0 }
      : n),
  }, cable, load);
}

/** Open shops under the riflemen. A pair of piers carries each frontage, with a side entrance,
 * a glazed counter and a back wall that can be breached from the alley. Losing one bay does
 * not evict everyone from the roof. The office uses the same construction on two storeys. */
export function shopFronts(x: number, z: number, opts: TerraceClusterOptions, office = false): StructuralClusterSpec {
  const yaw = opts.yaw ?? 0, sign = Math.cos(yaw);
  const at = (dx: number, y: number, dz: number): Vec => [x + sign * dx, y, z + sign * dz];
  const w = opts.len, d = opts.depth / 2;
  const n = w >= 18 ? 3 : 2, span = w / n;
  const height = office ? 4.2 : opts.height ?? 3, h = height - 0.44;
  const nodes: Part[] = [];
  if (opts.stair) nodes.push({ ...makeStairNode('stair_ramp', opts.stair, { color: 0x8d887e }), navWalkable: true });
  const colors = opts.colors?.length ? opts.colors : [0xc87a56];
  for (let floor = 0; floor < (office ? 2 : 1); floor++) {
    const y = floor * height, ground = !floor, prefix = floor ? 'upper.' : '';
    for (let i = 0; i < n; i++) {
      const bay = prefix + i + '.', mid = (i + 0.5) * span - w / 2;
      const color = colors[i % colors.length]!;
      const carry = ground ? [] : [i + '.deck'];
      const deck = bay + 'deck', back = bay + 'back', pier = bay + 'pier', post = bay + 'post';
      const concrete = { yaw, tier: 2, mat: 'paintWhite', color, structuralMaterial: 'concrete',
        hp: 265, anchored: ground, navBlock: ground, supports: carry } as const;
      nodes.push(
        { ...concrete, id: back, kind: 'wall', pos: at(mid, y + h / 2, -d + 0.16),
          half: [span / 2 - 0.02, h / 2, 0.16], lazyFracture: true, fractureGrid: [3, 2] },
        { ...concrete, id: pier, kind: 'column', pos: at(mid - span / 2 + 0.22, y + h / 2, d - 0.22),
          half: [0.22, h / 2, 0.22], loadCapacity: 85_000 },
        { ...concrete, id: post, kind: 'column', pos: at(mid + span / 2 - 0.22, y + h / 2, d - 0.22),
          half: [0.22, h / 2, 0.22], loadCapacity: 85_000 },
      );
      // The upper storey is fully glazed. At street level the entrance alternates between sides.
      const entry = ground ? 1.9 : 0, paneW = span - 0.88 - entry, dx = mid + (i % 2 ? 1 : -1) * entry / 2;
      const sill = bay + 'sill', window = bay + 'pane';
      nodes.push(
        { ...concrete, id: sill, pos: at(dx, y + 0.39, d - 0.15), half: [paneW / 2, 0.39, 0.15],
          hp: 116, kind: 'wall', tier: 1, structuralMaterial: 'masonry' },
        { id: window, yaw, pos: at(dx, y + (0.78 + h - 0.33) / 2, d - 0.1), half: [paneW / 2, (h - 1.11) / 2, 0.035],
          mat: 'glass', tier: 0, kind: 'wall', hp: 9, color: [0.46, 0.73, 0.8], lazyFracture: true,
          anchored: false, supports: [sill, deck] },
        { id: bay + 'awning', yaw, pos: at(mid, y + h - 0.16, d + 0.18), half: [span / 2 - 0.43, 0.16, 0.54],
          mat: 'panel', color, kind: 'wall', tier: 1, hp: 88, anchored: false, supports: [deck], supportRole: 'infill' },
      );
      const supports = [back, pier, post];
      for (const side of [-1, 1]) {
        if (i !== (side < 0 ? 0 : n - 1)) continue;
        const end = bay + 'side';
        nodes.push({ ...concrete, id: end, pos: at(mid + side * (span / 2 - 0.16), y + h / 2, -0.06),
          half: [0.16, h / 2, d - 0.38], kind: 'wall', lazyFracture: true, fractureGrid: [2, 2] });
        supports.push(end);
      }
      nodes.push({
        id: deck, yaw, pos: at(mid, y + h + 0.22, 0), half: [span / 2, 0.22, d + 0.06],
        mat: 'concreteDark', kind: 'roof', tier: 2, structuralMaterial: 'concrete', hp: 290, anchored: false,
        supports, impactRadius: 5.2, impactDamage: 145, breakup: 'slab', navWalkable: !office,
      });
    }
  }
  if (office) nodes.push(placard('PORT OFFICE', at(0, 7.8, d + 0.83), yaw, 4.5, 1, ['upper.0.deck', 'upper.1.deck']));
  return {
    tag: opts.tag, kind: office ? 'tower' : 'terrace', label: opts.label, value: office ? 210_000 : 135_000,
    nodes, collapseThreshold: 0.6,
  };
}

/** Ring seams, bolted hoops, pressure dome and a red inspection valve. Each band can be
 * stripped separately. The three central tanks cook off at different times even on a direct hit. */
export function fuelStore(x: number, z: number, index: number, ladder: number): StructuralClusterSpec {
  const r = FUEL.r, h = FUEL.h / 3;
  const nodes: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const core = i === 1;
    const id = 'band.' + i;
    nodes.push({
      id, pos: [x, h * (i + 0.5), z], half: [r * 0.89, h / 2, r * 0.89], yaw: ladder,
      mat: 'panel', color: core ? [0.85, 0.12, 0.05] : [0.55, 0.58, 0.61], materialClass: 'metal',
      kind: core ? 'hazard' : 'wall', tier: 1, anchored: i === 0, navBlock: i === 0, hp: core ? 105 : 175,
      supportRole: 'load_bearing', supports: i ? ['band.' + (i - 1)] : [], breakup: 'sheet', impactRadius: 3, impactDamage: 42,
      ...(core ? { breakaway: true, hazardDelay: 0.34 + index * 0.41, hazardRadius: 12, hazardDamage: 320, fuelSpill: 4.5 } : {}),
      geometry: () => skin(g => {
        const y = h / 2;
        g.tint(core ? 1 : 0.92, core ? 0.16 : 0.92, core ? 0.08 : 0.9);
        g.lathe([0.001, -y, r, -y, r, y, 0.001, y], 0, 0, 0, 24);
        g.tint(0.24).lathe([r, -y, r + 0.1, -y + 0.03, r + 0.1, -y + 0.16, r, -y + 0.2], 0, 0, 0, 24);
        if (core) g.tint(1, 0.69, 0.07).lathe([r + 0.02, 0.54, r + 0.02, 0.77], 0, 0, 0, 24);
        g.tint(0.2);
        for (const dx of [-0.3, 0.3]) g.box(dx, 0, r + 0.22, 0.035, y, 0.035);
        for (const dy of [-0.65, 0, 0.65]) g.box(0, dy, r + 0.22, 0.3, 0.03, 0.035);
      }),
    });
  }
  nodes.push({
    id: 'dome', pos: [x, FUEL.h + 0.57, z], half: [r * 0.85, 0.57, r * 0.85], mat: 'panel', kind: 'roof',
    tier: 1, hp: 130, anchored: false, supports: ['band.2'], impactRadius: 4, impactDamage: 92, breakup: 'sheet',
    geometry: () => skin(g => {
      g.tint(0.74).lathe([0.001, -0.57, r, -0.57, r * 0.96, -0.26, r * 0.77, 0.16, r * 0.45, 0.4, 0.001, 0.52], 0, 0, 0, 24, true);
      g.tint(1, 0.12, 0.07).lathe([0.54, 0.44, 0.54, 0.75, 0.001, 0.75], 0, 0, 0, 12);
    }),
  });
  return { tag: 'farm.' + index, kind: 'fuelStore', value: 86_000, label: 'FUEL RESERVE ' + (index + 1), nodes };
}

/** The side walls are faced with steel X braces, foot plates and ladder rungs. Up top the
 * canopy sits on four individual yellow posts. Shooting them out drops the roof and its light. */
function lookout(k: Kit, c: StructuralClusterSpec): void {
  const deck = c.nodes.find(n => n.id === 'deck')!;
  const [x, y, z] = deck.pos instanceof THREE.Vector3 ? deck.pos.toArray() : deck.pos;
  const yaw = deck.yaw ?? 0, cos = Math.cos(yaw), sin = Math.sin(yaw);
  const at = (u: number, h: number, v: number): Vec => [x + u * cos + v * sin, y + h, z + v * cos - u * sin];
  const posts: Part[] = [];
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    posts.push({ id: 'post.' + side + '.' + end, pos: at(side * 1.96, 1.22, end * 1.69),
      yaw, half: [0.08, 1.06, 0.08], kind: 'column', mat: 'paintYellow', materialClass: 'metal',
      tier: 1, hp: 68, anchored: false, supports: ['deck'] });
  }
  deck.fractureGrid = [1, 1];
  const roof = c.nodes.find(n => n.id === 'canopy')!;
  roof.fractureGrid = [1, 1];
  roof.supports = posts.map(p => p.id);
  roof.geometry = () => skin(g => {
    g.tint(0.77, 0.57, 0.47).box(0, 0, 0, 2.35, 0.08, 2.35);
    g.tint(0.4);
    for (let u = -2; u <= 2; u += 0.4) g.box(u, 0.09, 0, 0.05, 0.045, 2.35);
    for (const v of [-1.69, 1.69]) g.box(0, -0.095, v, 2.22, 0.075, 0.08);
    g.box(0, -0.17, 2, 0.64, 0.15, 0.31);
    g.cyl(-1.84, 0, -1.6, -1.84, 1.65, -1.6, 0.045, 0.014, 6);
  });
  c.links = c.links!.filter(([, b]) => b !== 'canopy');
  c.nodes = [...c.nodes, ...posts, { id: 'flood', mat: 'emissiveOrange', materialClass: 'metal',
    yaw, pos: at(0, 2.21, 2.34), half: [0.56, 0.096, 0.03], kind: 'wall', tier: 1, hp: 8,
    breakaway: true, anchored: false, supports: ['canopy'], supportRole: 'infill' }];
  k.light(...at(0, 1.64, 2.55), 0xffbc6e, 40, 12);
  for (const n of c.nodes) {
    if (n.id !== 'legs_w' && n.id !== 'legs_e') continue;
    n.geometry = () => skin(g => {
      g.tint(0.46, 0.52, 0.58).box(0, 0, 0, 0.112, 2.8, 1.56);
      for (const s of [-1, 1]) {
        g.tint(0.9, 0.7, 0.52).box(0, 0, s * 1.65, 0.22, 2.8, 0.15);
        g.tint(0.32).box(0, -2.56, s * 1.64, 0.26, 0.24, 0.18);
        for (const end of [-1, 1]) {
          g.tint(0.93, 0.76, 0.48);
          g.cyl(s * 0.16, -2.6, end * 1.56, s * 0.16, 2.63, -end * 1.56, 0.1, 0.1, 6);
        }
        g.tint(1, 0.58, 0.1).box(0, -1.31, s * 1.65, 0.23, 0.17, 0.16);
      }
      g.tint(0.3);
      for (let h = -2.34; h < 2.8; h += 0.42) g.box(0, h, 1.84, 0.21, 0.03, 0.048);
    });
  }
}

/** Tune the shared builders only for Holdfast. Roof sheets tear after landing, while the
 * exposed power units and the two banks of cannery boilers vent before their secondary blasts. */
export function rigPort(k: Kit, clusters: readonly StructuralClusterSpec[]): void {
  for (const c of clusters) {
    c.fracture = 'irregular';
    if (c.kind === 'watchtower') lookout(k, c);
    if (c.kind === 'fountain') saltBasin(c);
    for (const n of c.nodes) {
      if (n.kind === 'hazard' && c.kind === 'cannery') {
        n.breakaway = true;
        n.hazardDelay = n.id === 'boiler_west' ? 0.45 : 1.06;
        n.fuelSpill = 2.6;
      } else if (n.kind === 'hazard' && c.kind === 'marketHall') {
        n.breakaway = true;
        n.hazardDelay = 0.62;
        n.fuelSpill = 1.8;
      } else if (n.kind === 'hazard' && c.kind === 'munitionsShed') {
        n.hazardDelay = 0.35;
      }
      if (n.kind === 'roof' && !n.geometry && (c.kind === 'barracks' || c.kind === 'shantyHouse')) {
        // The hit peels a local section out. Remaining spans can still fail on impact.
        n.fractureGrid = [3, 2];
        n.breakup = 'slab';
      }
      if (n.kind === 'roof' && (c.kind === 'boatShed' || c.kind === 'cannery' || c.kind === 'marketHall')) {
        n.breakup = 'sheet';
      }
      if (c.kind === 'gantryCrane' || c.kind === 'quayCrane') craneSteel(n);
      if (c.kind === 'cannery' && n.kind === 'wall') n.lazyFracture = true;
    }
  }
}

/** A bronze stock anchor at the centre of the salt basin. The eye and arms ride on the
 * shank when it snaps. The stock and the four ceramic coping stones can break off separately. */
function saltBasin(c: StructuralClusterSpec): void {
  for (const n of c.nodes) {
    if (n.id === 'anchor_shaft') {
      n.mat = 'panel';
      n.geometry = () => skin(g => {
        g.tint(0.32, 0.56, 0.52).lathe([0.61, -2.2, 0.61, -1.84, 0.36, -1.64, 0.34, -1.36, 0.19, -1.2, 0.14, 1.4], 0, 0, 0, 12);
        g.tint(1, 0.68, 0.24);
        for (const y of [-1.68, -1.36, 0.57, 1.24]) {
          const r = y < 0 ? 0.37 : 0.205;
          g.lathe([r - 0.09, y - 0.08, r, y - 0.06, r, y + 0.06, r - 0.09, y + 0.08], 0, 0, 0, 12);
        }
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8, b = a + Math.PI / 8;
          g.cyl(Math.cos(a) * 0.46, 1.83 + Math.sin(a) * 0.46, 0, Math.cos(b) * 0.46, 1.83 + Math.sin(b) * 0.46, 0, 0.105, 0.105, 8);
        }
      });
    } else if (n.id === 'anchor_cross') {
      n.mat = 'panel';
      n.geometry = () => skin(g => {
        for (const sign of [-1, 1]) {
          g.tint(0.34, 0.65, 0.55).cyl(0, -0.04, 0, sign * 0.82, 0.24, 0, 0.205, 0.165, 8);
          g.cyl(sign * 0.77, 0.2, 0, sign * 1.21, 0.83, 0, 0.17, 0.116, 8);
          g.tint(0.98, 0.72, 0.28).cyl(sign * 1.11, 0.72, 0, sign * 1.27, 1.34, 0, 0.33, 0.02, 4);
        }
      });
      const [x, , z] = n.pos instanceof THREE.Vector3 ? n.pos.toArray() : n.pos;
      c.nodes = [...c.nodes, {
        id: 'stock', pos: [x, 3.1, z], half: [1.07, 0.12, 0.14], mat: 'panel', color: [1, 0.69, 0.22],
        kind: 'wall', supports: ['anchor_shaft'], tier: 1, hp: 95, anchored: false,
      }];
    } else {
      const [x, , z] = n.half instanceof THREE.Vector3 ? n.half.toArray() : n.half;
      n.mat = 'tile';
      n.geometry = () => skin(g => {
        g.tint(0.42, 0.59, 0.59).bevel(0, -0.045, 0, x, 0.35, z, 0.055);
        g.tint(0.25, 0.38, 0.42).box(0, -0.31, 0, x + 0.035, 0.08, z + 0.035);
        g.tint(0.98, 0.68, 0.31).box(0, 0.266, 0, x + 0.02, 0.037, z + 0.02);
        g.tint(0.93, 0.88, 0.74).bevel(0, 0.354, 0, x + 0.055, 0.065, z + 0.055, 0.026);
      });
    }
  }
}
