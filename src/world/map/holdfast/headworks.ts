/** The harbour master's signal houses stand behind the tide wall on their own footings.
 * The concrete legs carry a flared steel gallery, individually lit window banks and a radio mast. */
import { buildGateTowerCluster, type StructuralClusterSpec, type StructuralNodeSpec } from '../../destruction';
import type { Kit } from '../../kit/kit';
import type { Site } from '../outpost/site';
import { skin } from './demolition';
import { MAIN_GATE, type Vec, WALL_Z, WEST_GATE, WEST_X } from './plan';

type Part = StructuralNodeSpec;
const SALT = [0.84, 0.76, 0.59] as const;
const AZURE = [0.17, 0.42, 0.49] as const;
const OCHRE = [0.97, 0.48, 0.09] as const;
const INK = [0.17, 0.21, 0.24] as const;

/** The underside narrows down to the girder bearing and the roof shades the sloped glass. */
function gallery(gate: boolean) {
  return skin(g => {
    const paint = gate ? OCHRE : AZURE;
    g.tint(...INK).bevel(0, -0.84, 0, 2.88, 0.48, 3.16, 0.16);
    g.tint(...paint).bevel(0, -0.66, 0, 2.95, 0.22, 3.21, 0.12);
    g.tint(...SALT).box(0, -0.43, 0, 2.96, 0.045, 3.22);
    g.tint(0.08, 0.18, 0.22).box(0, 0.24, 0, 2.78, 0.62, 3.06);
    g.tint(...INK).bevel(0, 1.06, 0, 3.12, 0.25, 3.36, 0.11);
    g.tint(...paint).box(0, 1.22, 0, 3.14, 0.058, 3.39);
    for (let face = 0; face < 4; face++) {
      const d = face % 2 ? 2.78 : 3.06, half = face % 2 ? 3.06 : 2.78;
      g.push(0, 0, 0, face * Math.PI / 2);
      for (const y of [1.56, 1.99]) g.tint(...INK).cyl(-half, y, d, half, y, d, 0.037, 0.037, 5);
      for (let i = -2; i <= 2; i++) {
        g.tint(...INK).cyl(i * half / 2, 1.27, d, i * half / 2, 2, d, 0.039, 0.039, 5);
        // Glazing canted over the lower flashings.
        g.push(half * i / 2.5, 0.23, d + 0.076, 0, 0, 0.14);
        g.tint(0.19, 0.41, 0.46).box(0, 0, 0, half / 5 - 0.035, 0.61, 0.03);
        g.tint(0.1, 0.12, 0.15).box(half / 5, 0, 0.016, 0.045, 0.636, 0.074);
        g.pop();
      }
      for (const s of [-1, 1]) {
        g.tint(...INK).cyl(s * 1.22, -2.72, d - 1.36, s * 2.24, -1.26, d - 0.12, 0.19, 0.145, 6);
        g.tint(...paint).box(s * (half - 0.16), 0.24, d + 0.04, 0.16, 0.65, 0.19);
      }
      g.pop();
    }
  });
}

function mast() {
  return skin(g => {
    g.tint(...INK).bevel(0, -1.8, 0, 0.92, 0.45, 0.78, 0.12);
    g.tint(...SALT).lathe([0.52, -1.38, 0.24, -0.67, 0.09, 2.25], 0, 0, 0, 8);
    for (const y of [-0.42, 0.52, 1.46]) {
      g.tint(...OCHRE).cyl(0, y, 0, 0, y + 0.38, 0, 0.27 - y * 0.05, 0.22 - y * 0.05, 7);
    }
    g.tint(...INK).box(0, 0.32, 0, 1.57, 0.07, 0.09);
    for (const s of [-1, 1]) {
      g.cyl(s * 1.46, 0.3, 0, s * 1.46, 1.65, 0, 0.052, 0.024, 5);
      g.tint(...SALT).cyl(0, -0.65, 0, 0.77 * s, -0.9, 0.84, 0.1, 0.39, 10);
      g.tint(0.08).cyl(0.77 * s, -0.9, 0.84, 0.79 * s, -0.91, 0.866, 0.31, 0.32, 10);
    }
  });
}

/** Service risers and access ladders are fastened to the actual section of pier they cross. */
function serviceRun(h: number, ladder: boolean) {
  return skin(g => {
    for (const side of [-1, 1]) {
      const r = ladder ? 0.038 : side < 0 ? 0.082 : 0.145;
      const x = side * (ladder ? 0.305 : 0.157);
      g.tint(...(ladder ? OCHRE : INK)).cyl(x, -h, 0, x, h, 0, r, r, 7);
      for (const y of [-h + 0.24, h - 0.24]) {
        g.tint(...INK).box(x, y, 0.105, 0.064, 0.09, 0.137);
        if (!ladder) g.tint(...OCHRE).cyl(x, y - 0.066, 0, x, y + 0.066, 0, r + 0.035, r + 0.035, 7);
      }
    }
    if (ladder) {
      const count = Math.round(h * 6);
      for (let i = 0; i < count; i++) {
        const y = -h + (2 * i + 1) * h / count;
        g.tint(...SALT).cyl(-0.32, y, 0, 0.32, y, 0, 0.029, 0.029, 5);
      }
    } else {
      g.tint(...INK).bevel(0, 0, 0, 0.407, 0.56, 0.16, 0.048);
      g.tint(...AZURE).box(0, 0, -0.165, 0.345, 0.488, 0.018);
      for (const y of [-0.23, -0.12, -0.01]) g.tint(...INK).box(0, y, -0.195, 0.24, 0.025, 0.022);
    }
  });
}

function house(x: number, z: number, lift: number, tag: string, label: string, gate: boolean): StructuralClusterSpec {
  // Keep the two independent pier chains. The shafts break into the same irregular load-bearing
  // sections as the rest of the district. Heavy fittings detach intact, then break on impact.
  const tower = buildGateTowerCluster([x, 0, z], { tag, label, w: 3.4, d: 3.82, h: lift, color: SALT, tier: 2 });
  const nodes: Part[] = tower.nodes.map(n => n.id === 'cap'
    ? { ...n, mat: 'panel', pos: [x, lift + 1.31, z], half: [2.95, 1.31, 3.2], geometry: () => gallery(gate),
      hp: 230, kind: 'tower', materialClass: 'metal', breakup: 'sheet' }
    : { ...n, kind: 'column', mat: 'concrete', structuralMaterial: 'concrete',
      color: n.id.startsWith('base_') ? SALT : AZURE, lazyFracture: true });
  const fixture = { kind: 'wall', tier: 1, hp: 31, anchored: false, materialClass: 'metal',
    supportRole: 'infill', fractureGrid: [1, 1], supports: ['cap'] } as const;
  const pans = x < WEST_X, pane = (pans ? 3.06 : 2.78) / 5;
  for (const s of [-1, 1]) {
    nodes.push({
      ...fixture, id: 'windows.' + s, half: [4.55 * pane, 0.39, 0.045], yaw: pans ? Math.PI / 2 : 0,
      pos: pans ? [x + s * 2.91, lift + 1.56, z] : [x, lift + 1.56, z + s * 3.19],
      mat: s < 0 && gate ? 'screen' : 'emissiveDim',
      geometry: () => skin(g => {
        for (let i = -2; i <= 2; i++) {
          if (i === (x > MAIN_GATE.x ? s : -s)) continue;
          g.box(i * 2 * pane, 0.185, 0, pane - 0.106, 0.085, 0.05);
          g.box(i * 2 * pane, -0.118, 0, pane - 0.106, i === 0 ? 0.044 : 0.154, 0.05);
        }
      }),
    });
    if (gate) {
      const h = lift / 4, ladder = (x < MAIN_GATE.x) === (s < 0);
      for (const upper of [false, true]) {
        const pier = (upper ? 'upper_' : 'base_') + (s < 0 ? 'w' : 'e');
        nodes.push({ ...fixture, id: pier + '.service', mat: 'panel', supports: [pier], hp: 65,
          pos: [x + s * 0.85, h * (upper ? 3 : 1), z - 2.05], half: [0.34, h, 0.124],
          geometry: () => serviceRun(h, ladder), breakup: 'sheet' });
      }
    }
  }
  if (gate || pans) {
    nodes.push({ ...fixture, id: 'radio', mat: 'panel', pos: [x, lift + 4.87, z], half: [0.44, 2.25, 0.44],
      geometry: mast, supportRole: 'load_bearing', hp: 84, breakup: 'sheet' });
    nodes.push({ ...fixture, id: 'beacon', mat: 'emissiveRed', pos: [x, lift + 7.22, z],
      half: [0.122, 0.12, 0.122], supports: ['radio'] });
  }
  return { ...tower, nodes };
}

/** Foundry lettering on a bolted, green-enamel casting. One plate comes
 * away from each face of the bridge, with its lettering still attached. */
function gateName(pos: Vec, yaw: number, w: number, h: number, supports: string[]): Part {
  return {
    id: 'placard', pos, yaw, half: [w / 2, h / 2, 0.09], hp: 52, tier: 1, kind: 'wall', mat: 'paintWhite',
    materialClass: 'metal', supportRole: 'infill', anchored: false, supports, breakup: 'sheet',
    geometry: () => skin(g => {
      g.tint(0.045, 0.19, 0.21).bevel(0, 0, -0.025, w / 2, h / 2, 0.057, 0.042);
      for (const side of [-1, 1]) {
        g.tint(...OCHRE).box(0, side * h * 0.432, 0.041, w * 0.465, 0.023, 0.019);
        for (const tier of [-1, 0, 1]) {
          const x = side * w * 0.477, y = tier * h * 0.39;
          g.tint(...SALT).cyl(x, y, 0.026, x, y, 0.084, 0.047, 0.047, 6);
        }
      }
      const unit = w / 86, stroke = unit * 0.87;
      g.tint(1.0, 0.91, 0.68);
      // Each run uses a 6 by 10 grid. Chamfered corners echo the cast rim.
      function line(letter: number, ...points: number[]): void {
        for (let i = 2; i < points.length; i += 2) {
          const a = points[i - 2]!, b = points[i - 1]!, c = points[i]!, d = points[i + 1]!;
          const x = (letter - 3.5) * 9.66 + (a + c) / 2 - 3, y = (b + d) / 2 - 5;
          g.push(x * unit, y * unit, 0.063, 0, Math.atan2(d - b, c - a));
          g.box(0, 0, 0, Math.hypot(c - a, d - b) * unit / 2 + stroke * 0.56, stroke, 0.046);
          g.pop();
        }
      }
      line(0, 0, 0, 0, 10); line(0, 6, 0, 6, 10); line(0, 0, 5, 6, 5);
      line(1, 1, 0, 0, 1, 0, 9, 1, 10, 5, 10, 6, 9, 6, 1, 5, 0, 1, 0);
      line(2, 0, 10, 0, 0, 6, 0);
      line(3, 0, 0, 0, 10, 4, 10, 6, 8, 6, 2, 4, 0, 0, 0);
      line(4, 0, 0, 0, 10, 6, 10); line(4, 0, 5, 4.5, 5);
      line(5, 0, 0, 2.5, 10, 3.5, 10, 6, 0); line(5, 1, 3, 5, 3);
      line(6, 6, 9, 5, 10, 1, 10, 0, 9, 0, 6.5, 6, 3.5, 6, 1, 5, 0, 1, 0, 0, 1);
      line(7, 0, 10, 6, 10); line(7, 3, 10, 3, 0);
    }),
  };
}

function bridge(tower: StructuralClusterSpec): StructuralClusterSpec {
  const x = MAIN_GATE.x, z = WALL_Z - 0.25, y = 9.49;
  const lintel: Part = {
    id: 'lintel', pos: [x, y, z], half: [5.43, 1.35, 1.16], mat: 'panel', kind: 'wall', materialClass: 'metal',
    tier: 2, hp: 335, supports: ['upper_e'], anchored: false, breakup: 'sheet',
    geometry: () => skin(g => {
      g.tint(...INK).bevel(0, 0, 0, 5.43, 1.35, 1.16, 0.12);
      for (const s of [-1, 1]) {
        g.tint(...OCHRE).box(0, s * 1.26, 0, 5.43, 0.074, 1.23);
        g.tint(0.56).box(s * 5.16, 0, 0, 0.16, 1.33, 1.21);
        g.tint(0.26).box(0, -1.36, s * 0.95, 5.43, 0.1, 0.11);
        for (const end of [-1, 1]) g.cyl(s * 2.33, -1.4, end * 0.96, s * 3.85, -2.89, end * 0.96, 0.135, 0.21, 6);
      }
    }),
  };
  return { ...tower, nodes: [...tower.nodes, lintel,
    gateName([x, y, z + 1.24], 0, 9.55, 2.12, ['lintel']),
    { ...gateName([x, y, z - 1.24], Math.PI, 9.55, 2.12, ['lintel']), id: 'marketFace' },
  ] };
}

/** The inland haul gate has a much wider span, so its hoists ride on a steel truss. */
function haulSpan(tower: StructuralClusterSpec): StructuralClusterSpec {
  const x = WEST_X - 1.87, z = WEST_GATE.z, y = 9.96;
  const truss: Part = {
    id: 'hoist', pos: [x, y, z], half: [5.62, 0.87, 0.86], yaw: Math.PI / 2, mat: 'panel', kind: 'wall',
    materialClass: 'metal', tier: 2, hp: 325, supports: ['upper_e'], anchored: false, breakup: 'sheet',
    geometry: () => skin(g => {
      for (const side of [-1, 1]) {
        g.tint(...INK).box(0, side * 0.746, 0, 5.62, 0.12, 0.86);
        g.tint(...OCHRE).box(0, side * 0.776, 0, 5.62, 0.046, 0.892);
        const d = side * 0.74;
        for (let i = -4; i < 4; i++) {
          const a = i * 1.385, b = i % 2 ? 0.684 : -0.684;
          g.tint(...SALT).cyl(a, b, d, a + 1.385, -b, d, 0.092, 0.092, 6);
        }
        g.tint(...AZURE).bevel(side * 3.39, 1.33, 0, 0.612, 0.46, 0.86, 0.074);
        g.tint(...INK).cyl(side * 3.39, 1.33, -0.971, side * 3.39, 1.33, 0.971, 0.365, 0.365, 12);
      }
      g.tint(...INK).box(0, 0, -0.7, 3.89, 0.86, 0.24);
    }),
  };
  return { ...tower, nodes: [...tower.nodes, truss, gateName([x - 1.016, y, z], -Math.PI / 2, 7.38, 1.49, ['hoist'])] };
}

export function headworks(k: Kit, site: Site): void {
  const place = (tower: StructuralClusterSpec, x: number, z: number) => {
    site.spec.cluster(tower);
    site.plan.blocks.push({ x0: x - 1.7, z0: z - 1.91, x1: x + 1.7, z1: z + 1.91 });
  };
  const z = WALL_Z - 2.46;
  for (const side of [-1, 1]) {
    const x = MAIN_GATE.x + side * 5.55;
    const tower = house(x, z, side < 0 ? 12.55 : 11.38, side < 0 ? 'gateTower.west' : 'gateTower.east',
      side < 0 ? 'WEST GATE TOWER' : 'EAST GATE TOWER', true);
    place(side < 0 ? bridge(tower) : tower, x, z);
    k.light(x, 7.1, WALL_Z + 4, side < 0 ? 0xffbf80 : 0xffe4c2, 89, 20);
  }
  for (const x of [2.4, 140]) place(house(x, z, 9.4, 'lookout.' + x, 'SALT WATCH', false), x, z);
  for (const side of [-1, 1]) {
    const x = WEST_X - 2.67, cz = WEST_GATE.z + side * 7.35;
    const tower = house(x, cz, side < 0 ? 10.4 : 11.4, 'pans.signal.' + side, 'WEST SIGNAL HOUSE', false);
    place(side < 0 ? haulSpan(tower) : tower, x, cz);
  }
}
