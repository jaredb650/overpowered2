/**
 * Salt merchants' houses. A shop bay carries the household above it. Rooms, roofs and even the
 * lamps use the destruction graph, so there is no second, permanent rendering of the building.
 */
import type { StructuralClusterSpec as Cluster, StructuralNodeSpec as Part } from '../../destruction';
import { FACE, type Geo } from '../../kit/geo';
import { finalizeNeonUVs, neonSignRect, registerNeonSign } from '../../kit/neonSign';
import { skin } from './demolition';
import { type Block, DYES, LEVEL, PAINTS, type Rgb, TERRACE, type Vec } from './plan';

const TRIM: Rgb = [0.99, 0.66, 0.19];
const IVORY: Rgb = [0.99, 0.89, 0.68];
const BEAM: Rgb = [0.2, 0.15, 0.135];
const COPPER: Rgb = [0.17, 0.47, 0.46];
const WARMS: readonly Rgb[] = [
  [0.95, 0.38, 0.18], [0.24, 0.63, 0.67], [0.96, 0.69, 0.29], [0.38, 0.52, 0.71], [0.75, 0.32, 0.29],
];

function place(x: number, z: number, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (dx: number, y: number, dz: number): Vec => [x + dx * c + dz * s, y, z - dx * s + dz * c];
}

/** Weatherboards, shutters and a projecting drying rail. All coordinates are relative to the wall. */
function front(g: Geo, w: number, paint: Rgb, dye: Rgb, seed: number, rise: number): void {
  g.tint(...paint).box(0, 0, 0, w, 1.35, 0.082);
  for (let i = -4; i <= 4; i++) {
    g.tint(0.43, 0.32, 0.24).box(0, i * 0.29, 0.084, w, 0.017, 0.012, FACE.pz | FACE.ny);
  }
  if (rise) {
    g.tint(...paint).tri(-w, 1.35, 0, w, 1.35, 0, 0, 1.35 + rise, 0);
    g.tri(w, 1.35, 0, -w, 1.35, 0, 0, 1.35 + rise, 0);
    g.tint(...BEAM).box(0, 1.38 + rise * 0.42, 0, 0.37, 0.22, 0.04);
    for (const y of [-0.12, 0, 0.12]) g.tint(...IVORY).box(0, 1.38 + rise * 0.42 + y, 0.05, 0.36, 0.018, 0.04);
  }
  g.tint(...BEAM).box(0, -1.24, 0, w, 0.105, 0.138);
  g.box(0, 1.25, 0, w, 0.105, 0.138);
  const wide = w >= 2.08, sash = wide ? 0.49 : 0.65;
  for (const s of [-1, 1]) {
    g.tint(...IVORY).box((w - 0.08) * s, 0, 0, 0.08, 1.35, 0.135);
    // Roof seam downpipes and rusted mounting rings.
    if (s === 1) {
      g.tint(0.35, 0.41, 0.4).cyl(w - 0.09, -1.35, 0.2, w - 0.09, 1.38, 0.2, 0.05, 0.05, 5);
      for (const y of [0.86, -0.8]) g.tint(...BEAM).box(w - 0.09, y, 0.175, 0.083, 0.035, 0.092);
    }
  }
  for (const x of wide ? [-w * 0.49, w * 0.49] : [0]) {
    g.tint(...BEAM).box(x, 0.14, 0.126, sash + 0.095, 0.74, 0.03);
    g.tint(...IVORY).box(x, -0.58, 0.21, sash + 0.16, 0.043, 0.137);
    g.box(x, 0.89, 0.21, sash + 0.13, 0.045, 0.127);
    g.box(x, 0.14, 0.226, 0.035, 0.68, 0.027);
    g.box(x, 0.39, 0.225, sash, 0.028, 0.026);
    for (const s of [-1, 1]) {
      g.push(x + (sash + 0.24) * s, 0.14, 0.24, -s * (seed % 3 + 1) * 0.18);
      g.tint(...dye).box(0, 0, 0, 0.155, 0.646, 0.04);
      for (const y of [-0.47, -0.3, -0.13, 0.04, 0.21, 0.38, 0.55]) {
        g.tint(0.23, 0.29, 0.32).box(0, y, 0.045, 0.139, 0.016, 0.01, FACE.pz);
      }
      g.pop();
    }
  }
  // A shallow gallery with a slatted rail and wash drying at unequal lengths.
  const depth = 0.58;
  g.tint(...BEAM).box(0, -1.14, 0.37, w * 0.87, 0.052, 0.35);
  g.tint(0.27, 0.36, 0.39);
  for (let i = -4; i <= 4; i++) {
    const x = i * w * 0.21;
    g.box(x, -0.68, depth, 0.028, 0.45, 0.028, FACE.sides);
  }
  g.tint(...IVORY).box(0, -0.24, depth, w * 0.87, 0.043, 0.046);
  if (seed % 3 === 2) {
    for (let i = -1; i <= 1; i++) {
      g.tint(0.86, 0.36, 0.19).lathe([0.156, 0, 0.22, 0.34, 0.246, 0.34, 0.246, 0.4], i * 0.64, -1.09, 0.37, 6);
      for (let j = -2; j <= 2; j++) {
        const x = i * 0.64, f = j * 0.16;
        g.tint(0.17, 0.45 + 0.11 * Math.sin(j), 0.19).tri(x - 0.12, -0.72, 0.32, x + 0.12, -0.72, 0.41, x + f, -0.04 - Math.abs(f), 0.61);
      }
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * w * 0.48, width = w * 0.19, hem = -1.07 - 0.13 * ((i + seed) % 3);
      g.tint(...(i === 1 ? IVORY : DYES[(seed + i) % DYES.length]!));
      for (let j = 0; j < 4; j++) {
        const l = x - width + width * j / 2, r = l + width / 2, dz = j % 2 ? 0.087 : 0;
        g.quad(l + 0.08, hem, 0.76 + dz, r + 0.08, hem, 0.847 - dz, r, -0.18, 0.65, l, -0.18, 0.65);
      }
    }
  }
}

/** A pair of folded zinc sheets with independent sloped collision shapes. */
function gables(nodes: Part[], at: ReturnType<typeof place>, yaw: number, name: string, y: number,
  w: number, d: number, rise: number, paint: Rgb, supports: string[], chimney: boolean): void {
  const angle = Math.atan2(rise, w), length = Math.hypot(w, rise) / 2 + 0.12;
  for (const s of [-1, 1]) {
    nodes.push({
      id: name + (s < 0 ? 'roofL' : 'roofR'), pos: at(s * w / 2, y + rise / 2 + 0.075, 0),
      half: [length, 0.08, d + 0.27], yaw, roll: -s * angle, mat: 'panel', color: paint, hp: 115, tier: 1,
      anchored: false, supports, kind: 'roof', materialClass: 'metal', structuralMaterial: 'timber',
      fractureGrid: [1, 1], breakup: 'sheet',
      geometry: () => skin(g => {
        g.tint(...paint).box(0, 0, 0, length, 0.066, d + 0.27);
        for (let i = -3; i <= 3; i++) {
          g.tint(0.31, 0.36, 0.37).box(i * length / 3.5, 0.073, 0, 0.022, 0.035, d + 0.27, FACE.px | FACE.nx | FACE.py);
        }
        g.tint(...BEAM).box(s * length, 0, 0, 0.057, 0.105, d + 0.31);
        for (const e of [-1, 1]) g.tint(...IVORY).box(0, -0.038, e * (d + 0.27), length + 0.05, 0.109, 0.043);
        // The rear gable is folded into the two sheets. Each half falls with its own rake.
        g.push(0, 0, -d + 0.08, 0, s * angle);
        const ridge = -s * w / 2, foot = -rise / 2 - 0.075;
        g.tint(...COPPER).tri(ridge, foot, 0, -ridge, foot, 0, ridge, foot + rise, 0);
        g.tri(-ridge, foot, 0, ridge, foot, 0, ridge, foot + rise, 0);
        g.tint(...BEAM).box(0, foot, 0, w / 2, 0.053, 0.078);
        g.pop();
        if (s > 0 && chimney) {
          g.push(-0.18, 0, -d * 0.44, 0, angle);
          g.tint(0.37, 0.22, 0.17).box(0, 0.6, 0, 0.23, 0.79, 0.25);
          g.tint(0.71, 0.53, 0.4).box(0, 1.35, 0, 0.29, 0.09, 0.32);
          g.tint(0.25).cyl(0, 1.41, 0, 0, 1.91, 0, 0.16, 0.15, 7);
          g.cyl(0, 1.91, 0, 0, 2.08, 0, 0.265, 0.04, 7);
          g.pop();
        }
      }),
    });
  }
}

interface Home {
  x: number; z: number; yaw: number; floor: number; width: number; depth: number;
  levels: number; seed: number; support?: string;
}

/** The lower storey is open at the rear. Its 1.62 m door leads onto the terrace roof walk. */
function home(nodes: Part[], o: Home): void {
  const { x, z, yaw, width, depth, seed, levels } = o;
  const at = place(x, z, yaw), w = width / 2, d = depth / 2;
  const base = o.support ? o.support + '.home.' : 'room.';
  let carry = o.support;
  for (let i = 0; i < levels; i++) {
    const name = base + i + '.', y = o.floor + i * 2.94, top = i === levels - 1;
    const rise = top ? Math.min(w * 0.65, 1.08 + seed % 3 * 0.2) : 0;
    const paint = WARMS[(seed + i) % WARMS.length]!, dye = DYES[(seed + 2 * i + 1) % DYES.length]!;
    const shell = {
      yaw, kind: 'wall', mat: 'paintWhite', color: paint, hp: 130, tier: 1,
      materialClass: 'wood', structuralMaterial: 'timber', loadCapacity: 28000,
      anchored: !carry, supports: carry ? [carry] : [], navBlock: !carry,
    } as const;
    const walls = [name + 'front', name + 'left', name + 'right', name + 'rear'];
    nodes.push({
      ...shell, id: walls[0]!, pos: at(0, y + 1.35, d - 0.09), half: [w, 1.35, 0.09], fractureGrid: [1, 1],
      geometry: () => skin(g => front(g, w, paint, dye, seed + i, rise)),
    });
    // Each pane group goes dark when its frame fails. A direct hit can put the light out first.
    const wide = w >= 2.08;
    nodes.push({
      id: name + 'lamps', pos: at(0, y + 1.49, d + 0.091), half: [wide ? w * 0.49 + 0.49 : 0.65, 0.66, 0.017],
      yaw, mat: seed % 4 === 1 && !i ? 'screen' : 'emissiveDim', structuralMaterial: 'glass',
      hp: 12, tier: 0, anchored: false, supports: [walls[0]!], supportRole: 'infill', kind: 'wall',
      geometry: () => skin(g => {
        for (const dx of wide ? [-w * 0.49, w * 0.49] : [0]) g.box(dx, 0, 0, wide ? 0.49 : 0.65, 0.66, 0.01);
      }),
    });
    for (const s of [-1, 1]) {
      nodes.push({
        ...shell, id: walls[s < 0 ? 1 : 2]!, pos: at(s * (w - 0.09), y + 1.35, 0),
        half: [0.09, 1.35, d - 0.18], lazyFracture: true, fractureGrid: [2, 2],
      });
    }
    const gap = i ? 0 : 1.62;
    nodes.push({
      ...shell, id: walls[3]!, pos: at(gap / 2, y + 1.35, -d + 0.09), half: [w - gap / 2, 1.35, 0.09],
      lazyFracture: true, fractureGrid: [2, 2],
    });
    if (top) {
      gables(nodes, at, yaw, name, y + 2.7, w, d, rise, seed % 2 ? COPPER : [0.71, 0.31, 0.2], walls, seed % 3 !== 1);
    } else {
      carry = name + 'floor';
      nodes.push({ id: carry, yaw, pos: at(0, y + 2.82, 0), half: [w, 0.12, d], kind: 'slab', mat: 'plywood',
        structuralMaterial: 'timber', hp: 175, tier: 1, anchored: false, supports: walls, lazyFracture: true, fractureGrid: [3, 2] });
    }
  }
}

/** The tide clock over the public weighhouse faces the square, gate and harbour. Each dial
 * breaks out of its own recess and the copper lantern comes down with the drum. */
function tideClock(nodes: Part[], x: number, z: number): void {
  const drum = 'clock.drum';
  nodes.push({
    id: drum, kind: 'tower', anchored: false, supports: ['upper.1.deck'], pos: [x, 10.9, z], half: [1.73, 2.5, 1.73],
    hp: 305, tier: 2, mat: 'paintWhite', structuralMaterial: 'masonry', breakup: 'slab',
    geometry: () => skin(g => {
      g.tint(0.9, 0.62, 0.34).box(0, 0, 0, 1.7, 2.5, 1.7);
      for (const y of [-2.34, -1.1, 2.42]) g.tint(...IVORY).box(0, y, 0, 1.88, 0.1, 1.88);
      for (let i = 0; i < 4; i++) {
        g.push(0, 0, 0, i * Math.PI / 2);
        for (const s of [-1, 1]) g.tint(...IVORY).box(1.6 * s, 0, 1.7, 0.13, 2.5, 0.096);
        g.tint(...COPPER).cyl(0, 0.64, 1.7, 0, 0.64, 1.85, 1.43, 1.39, 24);
        g.tint(...BEAM).box(0, -1.73, 1.71, 1.32, 0.41, 0.05);
        for (let j = -2; j <= 2; j++) g.tint(...COPPER).box(0, -1.73 + j * 0.16, 1.79, 1.32, 0.046, 0.082);
        // Recessed brass dial hands and roman-style index batons in front of opal glass.
        g.tint(...BEAM);
        for (let j = 0; j < 12; j++) {
          g.push(0, 0.64, 1.942, 0, j * Math.PI / 6);
          g.box(0, 1.08, 0, j % 3 ? 0.042 : 0.075, j % 3 ? 0.114 : 0.176, 0.021, FACE.pz);
          g.pop();
        }
        g.cyl(0, 0.64, 1.94, 0.76, 1.13, 1.94, 0.062, 0.046, 6);
        g.cyl(0, 0.64, 1.94, -0.54, 1.0, 1.94, 0.1, 0.056, 6);
        g.pop();
      }
    }),
  });
  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2;
    nodes.push({
      id: 'clock.' + i, pos: place(x, z, yaw)(0, 11.54, 1.88), half: [1.27, 1.27, 0.023], yaw,
      kind: 'wall', mat: 'emissiveDim', structuralMaterial: 'glass', hp: 22, tier: 0, anchored: false, supports: [drum],
      fractureGrid: [1, 1], geometry: () => skin(g => g.cyl(0, 0, -0.022, 0, 0, 0.022, 1.27, 1.27, 24, false, true)),
    });
  }
  nodes.push({
    id: 'clock.lantern', pos: [x, 14.77, z], half: [1.21, 1.37, 1.21], kind: 'roof', mat: 'panel', hp: 130, tier: 1,
    materialClass: 'metal', structuralMaterial: 'timber', anchored: false, supports: [drum], breakup: 'sheet',
    geometry: () => skin(g => {
      g.tint(...COPPER).lathe([2.86, -1.37, 2.86, -1.23, 1.1, -0.07, 1, 0.02], 0, 0, 0, 4, false, Math.PI / 4, Math.PI * 2.25);
      g.tint(...BEAM).lathe([0.96, 0.02, 0.96, 1.08], 0, 0, 0, 8);
      for (let i = 0; i < 8; i++) {
        g.push(0, 0, 0, i * Math.PI / 4);
        g.tint(...IVORY).box(0, 0.57, 0.96, 0.074, 0.55, 0.095);
        g.pop();
      }
      g.tint(...COPPER).lathe([1.32, 1.08, 1.32, 1.22, 0.51, 1.92, 0.13, 2.96], 0, 0, 0, 8);
      g.tint(1, 0.74, 0.18).cyl(0, 2.66, 0, 0, 4.2, 0, 0.08, 0.06, 7);
      g.box(0.39, 3.84, 0, 0.69, 0.13, 0.036);
    }),
  });
}

/** Cloth folds and scalloped edges rather than a solid awning slab. */
function valance(g: Geo, w: number, color: Rgb): void {
  const bays = Math.ceil(w * 2) * 2;
  g.tint(...BEAM).box(0, 0.05, -0.34, w, 0.105, 0.2);
  for (let i = 0; i < bays; i++) {
    const a = (2 * i / bays - 1) * w, b = (2 * (i + 1) / bays - 1) * w;
    g.tint(...(i % 2 ? IVORY : color));
    g.quad(a, -0.1, 0.54, b, -0.1, 0.54, b, 0.144, -0.2, a, 0.144, -0.2);
    g.quad(a, 0.144, -0.2, b, 0.144, -0.2, b, -0.1, 0.54, a, -0.1, 0.54);
    g.quad(a, -0.2, 0.54, b, -0.2, 0.54, b, -0.1, 0.54, a, -0.1, 0.54);
    g.tri(a, -0.2, 0.54, (a + b) / 2, -0.28, 0.53, b, -0.2, 0.54);
  }
  for (const s of [-1, 1]) g.tint(...BEAM).cyl(s * w, 0, -0.34, s * w, -0.13, 0.53, 0.038, 0.038, 5);
}

const SHOPS: Record<string, [string, string]> = {
  w1: ['NET LOFT', 'RIGGING & REPAIRS'], w3: ['SALT UNION', 'WEIGH HOUSE  ·  PIER 04'],
  w4: ['NIGHT FERRY', 'PASSAGE OFFICE'], w5: ['TIN ROOF', 'TEA & PROVISIONS'],
  w6: ['RED FIN', 'FRESH CATCH  ·  DAILY AUCTION'], e1: ['THE LANTERN', 'ROOMS BY THE TIDE'],
  e2: ['ROPEWORKS', 'CHANDLER & SAILMAKER'], e4: ['BRINE', 'COLD STORAGE'],
  e6: ['THE DORY', 'HOT PLATES  ·  ALL NIGHT'], e8: ['ICE HOUSE', 'WHOLESALE'],
};

/** One shopfront wears a named enamel plate. The night sign falls with the floor above it. */
function marquee(name: string, at: ReturnType<typeof place>, yaw: number, bay: number, span: number, dye: number): Part {
  const [title, subtitle] = SHOPS[name]!;
  const uv = neonSignRect(registerNeonSign({
    title, subtitle, color: ['#ffad60', '#77ebe7', '#ff8b95'][dye % 3], variant: 'plate',
  }));
  const w = Math.min(2.5, span / 2 - 0.58);
  return {
    id: 'marquee', pos: at(0, LEVEL.roof + 0.23, TERRACE.depth / 2 + 0.49), yaw, half: [w, 0.52, 0.076],
    mat: 'neon', materialClass: 'metal', structuralMaterial: 'timber', hp: 61, tier: 0, anchored: false, supports: [bay + '.deck'],
    supportRole: 'infill', kind: 'wall', breakup: 'sheet',
    geometry: () => {
      const mesh = skin(g => g.quadRect(-w, -0.52, 0.069, w, 0.52, ...uv));
      const a = mesh.getAttribute('uv');
      finalizeNeonUVs(a.array as Float32Array, a.count);
      return mesh;
    },
  };
}

/** Street elevations are deliberately asymmetric. Keep the marks in the middle bays open and
 * reserve a strip across the back of every roof for the player and the defenders on the stairs. */
const HEIGHTS: Record<string, number[]> = {
  w1: [1, 2], w3: [2, 0, 1], w4: [1, 0], w5: [0, 2], w6: [1, 0, 2],
  e1: [1, 2], e2: [2, 0], e4: [1, 0], e6: [0, 1], e8: [2, 0],
};
export function waterfront(c: Cluster, b: Block, z: number): Cluster {
  const nodes = [...c.nodes];
  arcade(nodes, b, z);
  if (b.tower) {
    tideClock(nodes, b.x0 + (b.x1 - b.x0) / 4, z);
    return { ...c, nodes };
  }
  const north = b.row === 'n', yaw = north ? Math.PI : 0;
  const floors = HEIGHTS[b.id]!, n = floors.length, span = (b.x1 - b.x0) / n;
  const seed = Number(b.id.slice(1)) + (north ? 1 : 0);
  for (let bay = 0; bay < n; bay++) {
    const x = (north ? b.x1 : b.x0) + (north ? -1 : 1) * (bay + 0.5) * span;
    const awning = nodes.find(p => p.id === bay + '.awning')!;
    awning.geometry = () => skin(g => valance(g, span / 2 - 0.43, DYES[(seed + bay) % DYES.length]!));
    awning.breakup = 'sheet';
    const levels = floors[bay]!;
    if (!levels) continue;
    if (bay === floors.findIndex(Boolean)) nodes.push(marquee(b.id, place(x, z, yaw), yaw, bay, span, seed));
    const onSquare = b.x0 === 85 && x < 92 || b.x1 === 55 && x > 50;
    home(nodes, {
      x: b.id === 'e6' ? x - 0.6 : x, z: z + (north ? -0.66 : 0.66),
      yaw: onSquare ? (x > 70 ? -1 : 1) * Math.PI / 2 : yaw,
      floor: LEVEL.roof, width: onSquare ? 3.08 : span - (b.id === 'e6' ? 2.15 : 0.74),
      depth: onSquare ? span - 0.86 : 3.03, levels, seed: seed + bay, support: bay + '.deck',
    });
  }
  return { ...c, nodes };
}

/** A salt worker's house built straight on the flats. The door opens into the service lane. */
export function saltHouse(x: number, z: number, yaw: number, seed: number, levels: number): Cluster {
  const nodes: Part[] = [];
  home(nodes, { x, z, yaw, floor: 0, seed, width: 4.1, depth: 3.46, levels });
  return { tag: 'shanty.' + seed, label: 'SALT WORKER HOUSE', kind: 'shantyHouse', nodes, value: 45000 };
}

/** The blank gable walls on either side of the square become arched side entrances. Two
 * castellated limewashed jambs carry a keystone and the architrave supporting the roof. */
function arcade(nodes: Part[], b: Block, z: number): void {
  const west = b.x1 === 55;
  if (!west && b.x0 !== 85) return;
  const yaw = (west ? 1 : -1) * Math.PI / 2, x = west ? b.x1 - 0.16 : b.x0 + 0.16;
  const at = place(x, z + (b.row === 'n' ? 0.06 : -0.06), yaw);
  const bay = west && b.row === 'n' ? '0' : west ? '2' : '1';
  const end = bay + '.side', index = nodes.findIndex(n => n.id === end);
  const h = (b.tower ? 4.2 : LEVEL.roof) - 0.44, width = TERRACE.depth / 2 - 0.38;
  const original = nodes[index]!, deck = nodes.find(p => p.id === bay + '.deck')!;
  const paint: Rgb = b.tower ? COPPER : b.row === 'n' ? [0.18, 0.48, 0.6] : [0.77, 0.32, 0.16];
  const radius = 0.96, centre = h - 1.04, jamb = (width - radius) / 2;
  const other = end + '.east', lintel = end + '.arch';
  const sides = [-1, 1].map((s): Part => ({
    ...original, id: s === 1 ? other : end, yaw, pos: at((width - jamb) * s, h / 2, 0), half: [jamb, h / 2, 0.16],
    lazyFracture: false, fractureGrid: [1, 1], loadCapacity: 65000, breakup: 'slab',
    geometry: () => skin(g => {
      g.tint(...IVORY).box(0, 0, 0, jamb, h / 2, 0.16);
      g.tint(...paint).box(0, -h / 2 + 0.39, 0.16, jamb, 0.39, 0.044);
      g.box(0, h / 2 - 0.27, 0.16, jamb, 0.27, 0.044);
      g.tint(...BEAM).box(0, -h / 2 + 0.13, 0.17, jamb, 0.13, 0.09);
      // Fluted timber pile on a glazed salt-resistant plinth.
      const u = (0.16 - jamb) * s;
      g.tint(...paint).cyl(u, -h / 2 + 0.24, 0.19, u, h / 2 - 1.04, 0.19, 0.151, 0.108, 8);
      for (const y of [-h / 2 + 0.34, h / 2 - 1.11]) g.tint(...TRIM).box(u, y, 0.19, 0.18, 0.09, 0.18);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI * (i / 8), v = Math.PI * ((i + 1) / 8);
        const point = (angle: number, r: number, depth: number): [number, number, number] =>
          [s * (Math.cos(angle) * r - width + jamb), centre - h / 2 + r * Math.sin(angle), depth];
        const out = (angle: number, depth = 0.137): [number, number, number] =>
          [s * (Math.cos(angle) * radius - width + jamb), h / 2 - 0.01, depth];
        const a0 = point(a, radius, 0.14), b0 = point(v, radius, 0.14);
        g.tint(...IVORY);
        if (s > 0) g.quad(...a0, ...out(a), ...out(v), ...b0);
        else g.quad(...b0, ...out(v), ...out(a), ...a0);
        g.tint(...(i % 2 ? IVORY : paint));
        const c = point(a, radius, 0.182), d = point(v, radius, 0.182);
        const e = point(v, radius + 0.215, 0.182), f = point(a, radius + 0.215, 0.182);
        if (s > 0) g.quad(...c, ...f, ...e, ...d);
        else g.quad(...d, ...e, ...f, ...c);
        const p = point(a, radius, -0.16), q = point(v, radius, -0.16);
        if (s > 0) g.quad(...p, ...c, ...d, ...q);
        else g.quad(...q, ...d, ...c, ...p);
        g.tint(...IVORY);
        if (s > 0) g.quad(...q, ...out(v, -0.16), ...out(a, -0.16), ...p);
        else g.quad(...p, ...out(a, -0.16), ...out(v, -0.16), ...q);
      }
    }),
  }));
  nodes.splice(index, 1, ...sides);
  deck.supports = [...deck.supports!, other];
  nodes.push({
    id: lintel, yaw, pos: at(0, h - 0.026, 0.185), half: [width, 0.117, 0.27], kind: 'wall', mat: 'paintWhite',
    hp: 96, tier: 1, anchored: false, supports: [end, other, deck.id], supportRole: 'infill',
    geometry: () => skin(g => {
      g.tint(...paint).box(0, 0.06, 0, width, 0.082, 0.25);
      g.tint(...IVORY).box(0, 0.182, 0, width + 0.13, 0.062, 0.34);
      g.tint(...TRIM).box(0, -0.017, 0.19, 0.116, 0.2, 0.127);
      for (let i = -5; i <= 5; i++) g.box(i * 0.325, -0.04, 0.13, 0.06, 0.037, 0.09);
    }),
  });
  if (b.tower) {
    const top = nodes.find(n => n.id === 'upper.' + end)!;
    top.geometry = () => skin(g => {
      front(g, width, COPPER, TRIM, 4, 0);
      for (const s of [-1, 1]) {
        g.tint(...COPPER).box(0, s * 1.615, 0, width, 0.265, 0.136);
        g.tint(...IVORY).box(0, s * 1.69, 0.125, width, 0.062, 0.068);
      }
    });
    top.lazyFracture = false;
    top.fractureGrid = [1, 1];
    top.yaw = yaw;
    top.pos = at(0, 6.08, 0.03);
    top.half = [width, 1.88, 0.12];
    nodes.push({
      id: 'office.gaslight', yaw, pos: at(0, 6.22, 0.206), half: [0.65, 0.66, 0.014],
      mat: 'emissiveDim', structuralMaterial: 'glass', hp: 18, tier: 0, anchored: false,
      supports: [top.id], kind: 'wall', supportRole: 'infill',
    });
  }
}

/** Narrow back houses on the other side of the roof stair, with a recessed
 * door and rooms over the cross street. They collapse separately from the shops. */
export function lodging(x: number, z: number, b: Block): Cluster {
  const west = b.x1 === 55, yaw = west ? Math.PI / 2 : -Math.PI / 2;
  const at = place(x, z, yaw);
  const nodes: Part[] = [];
  const c = PAINTS[west ? 1 : 0]!;
  const frame = {
    yaw, hp: 132, tier: 1, mat: 'paintWhite', color: c, kind: 'wall', anchored: true,
    structuralMaterial: 'masonry', navBlock: true, lazyFracture: true, loadCapacity: 65000,
  } as const;
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'left' : 'right';
    nodes.push(
      { ...frame, id: side, pos: at(1.252 * s, 1.4, 0), half: [0.092, 1.4, 1.99], fractureGrid: [3, 2] },
      { ...frame, id: side + '.pier', pos: at(1.076 * s, 1.4, 2.058), half: [0.26, 1.4, 0.123],
        kind: 'column', lazyFracture: false, geometry: () => skin(g => {
          g.tint(...c).box(0, 0, 0, 0.25, 1.4, 0.122);
          g.tint(...IVORY).box(0, 0, 0.111, 0.103, 1.4, 0.052);
          for (const y of [-1.22, -0.93, 0.96, 1.3]) g.tint(...TRIM).box(0, y, 0.04, 0.27, 0.06, 0.15);
        }) },
    );
  }
  nodes.push(
    { ...frame, id: 'back', pos: at(0, 1.4, -2.04), half: [1.34, 1.4, 0.12], fractureGrid: [2, 2] },
    { id: 'floor', pos: at(0, 2.92, 0), half: [1.38, 0.12, 2.3], yaw, kind: 'slab', mat: 'plywood', hp: 170,
      materialClass: 'wood', structuralMaterial: 'timber', tier: 1, anchored: false, supports: ['left', 'right', 'left.pier', 'right.pier', 'back'],
      lazyFracture: true, fractureGrid: [2, 2] },
    { id: 'visor', pos: at(0, 2.49, 2.57), half: [1.37, 0.142, 0.54], yaw, kind: 'wall', mat: 'paintWhite',
      hp: 55, tier: 1, anchored: false, supports: ['floor'], supportRole: 'infill', breakup: 'sheet', geometry: () => skin(g => valance(g, 1.37, c)) },
  );
  home(nodes, { x, z, yaw, floor: 3.04, seed: west ? 3 : 1, width: 2.7, depth: 4.26,
    levels: b.id === 'w3' || b.id === 'e5' ? 2 : 1, support: 'floor' });
  return { tag: 'lodging.' + b.id, label: 'QUAYSIDE LODGINGS', kind: 'shantyHouse', nodes, value: 91000 };
}

/** The militia took the roof of a boat repair shop. Keep its original stair, deck, nav
 * proxies and parapet, but open the space below and tie the roof to its actual supports. */
export function boatWorks(c: Cluster, x: number, z: number): Cluster {
  const nodes = c.nodes.filter(n => n.id !== 'wall_e' && n.id !== 'wall_w');
  const at = place(x, z, 0), h = LEVEL.roof - 0.36;
  const color: Rgb = x > 70 ? [0.27, 0.57, 0.68] : [0.96, 0.49, 0.24];
  const wall = {
    kind: 'wall', mat: 'paintWhite', color, hp: 128, tier: 1, structuralMaterial: 'masonry',
    anchored: true, navBlock: true, lazyFracture: true, fractureGrid: [3, 2],
  } as const;
  nodes.push(
    { ...wall, id: 'wall_e', pos: at(3.32, h / 2, 0), half: [0.18, h / 2, 2.68] },
    { ...wall, id: 'wall_w', pos: at(-3.32, h / 2, -1.46), half: [0.18, h / 2, 1.22] },
    { ...wall, id: 'back', pos: at(0, h / 2, -2.55), half: [3.14, h / 2, 0.13], supports: ['roof'] },
  );
  for (const s of [-1, 1]) {
    const id = s < 0 ? 'west' : 'east';
    nodes.push({
      id: 'pier.' + id, kind: 'column', pos: at(s * 3.27, h / 2, 2.46), half: [0.21, h / 2, 0.21],
      mat: 'panel', structuralMaterial: 'timber', loadCapacity: 44000, tier: 1, hp: 140,
      anchored: true, supports: ['roof'], navBlock: true,
      geometry: () => skin(g => {
        g.tint(...BEAM).box(0, 0, 0, 0.17, h / 2, 0.17);
        for (const y of [-1, -0.67, 0.6, 1.21]) g.tint(...TRIM).box(0, y, 0, 0.203, 0.087, 0.203);
        g.tint(...BEAM).cyl(0, 0.48, 0, -s * 0.95, 1.3, 0, 0.116, 0.114, 5);
      }),
    });
    // Old shutters open onto the workbench, leaving a full-width passage down the middle.
    nodes.push({
      id: 'bench.' + id, kind: 'wall', pos: at(s * 2.09, 0.41, 2.41), half: [0.965, 0.41, 0.275],
      mat: 'paintWhite', structuralMaterial: 'timber', hp: 56, tier: 0, anchored: true, navBlock: true,
      geometry: () => skin(g => {
        g.tint(...color).box(0, -0.04, 0, 0.945, 0.37, 0.234);
        g.tint(...BEAM).box(0, 0.37, 0, 0.974, 0.04, 0.31);
        for (const y of [-0.28, -0.19]) g.tint(...IVORY).box(0, y, 0.235, 0.945, 0.02, 0.014);
        for (const dx of [-0.48, 0, 0.28]) {
          g.tint(...(dx === 0 ? IVORY : TRIM)).cyl(dx, 0.4, 0, dx, 0.71, 0, 0.105, 0.106, 8, false, true);
          g.tint(0.22).cyl(dx, 0.705, 0, dx, 0.736, 0, 0.115, 0.115, 8, false, true);
        }
      }),
    });
  }
  nodes.push({
    id: 'shade', pos: at(0, 2.48, 2.92), half: [3.45, 0.15, 0.54],
    kind: 'wall', mat: 'paintWhite', hp: 65, tier: 1, anchored: false, supports: ['roof'],
    supportRole: 'infill', breakup: 'sheet', geometry: () => skin(g => valance(g, 3.45, color)),
  }, {
    id: 'strip', pos: at(0, 2.525, 1.11), half: [1.48, 0.075, 0.06],
    kind: 'wall', mat: 'emissiveDim', structuralMaterial: 'glass', hp: 13, tier: 0, anchored: false, supports: ['roof'],
  });
  return { ...c, nodes };
}
