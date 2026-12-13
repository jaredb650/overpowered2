/**
 * Holdfast's seawall and dock gates. Each bay still belongs to one Structures piece. All
 * courses, rust trails, warning lamps and rails live in that piece's stage, so a breach
 * can't leave a floating fascia. Local +Z is outside on the south wall, inside on the west.
 */
import { mulberry32 } from '../../../core/math';
import { FACE, type Geo } from '../../kit/geo';
import type { StructureSpec, WallFragment, WallSection, WallStyle } from '../../structures';
import { BREACH, MAIN_GATE, STEPS, WALL_GUNS, WEST_GATE } from './plan';

type Solid = WallSection['boxes'][number];
const POST = 0.8, DEPTH = 0.43;
const WATERLINE = 1.15;
const SILL = 2.82, HEAD = 4.12, JAMB = 0.09;
const BAND = FACE.pz | FACE.nz;
const groundBox = (x: number, w: number, h: number, d: number): Solid => [x, h / 2, 0, w, h / 2, d];

/** Both lock doors use the existing gate stage so a breach immediately satisfies the mission. */
export const PORT_WALL: WallStyle = { top: 'profile', height: 8.6, thick: 2 * DEPTH, pillar: POST, sections };

function sections(s: StructureSpec): WallSection[] {
  const west = s.yaw > 1, pillar = s.kind === 'pillar';
  const seed = Math.round(s.x * 1031 - s.z * 883);
  const w = pillar ? POST / 2 : (s.length - POST) / 2;
  if (s.kind === 'gate') {
    const height = west ? 8.9 : 8.12;
    return [
      { boxes: [groundBox(0, w, height, 0.32)], draw: g => lock(g, w, height),
        shed: (_, emit) => releaseLeaves(w, height, emit) },
      { boxes: [groundBox(0, w, 0.12, 0.4)], draw: g => tornDoors(g, w, seed) },
    ];
  }
  const apron = !west && WALL_GUNS.some(p => Math.abs(p.x - s.x) < 4.15);
  const high = west ? 9.1 : Math.abs(s.x - MAIN_GATE.x) < 11 ? 9.6 : PORT_WALL.height;
  const h = apron ? SILL : high;
  const d = pillar ? POST / 2 : DEPTH;
  if (pillar) {
    const top = apron ? h : h + 0.33;
    const boxes = [groundBox(0, w, top, d)];
    if (!apron) boxes.push([0, 1.12, (west ? -1 : 1) * 0.63, w, 1.12, 0.23]);
    return [
      { boxes, draw: g => pier(g, top, west, apron, seed), shed: (_, emit) => spall(w, 0.18, top, emit) },
      fracture(w, d, top, seed, true),
    ];
  }
  const charge = !west && Math.abs(s.x - BREACH.x) < 0.5;
  const slit = !apron && !charge && !west && STEPS.some(([a, b]) => s.x >= a && s.x <= b);
  const flag = west ? Math.abs(s.z - WEST_GATE.z) < 7 : Math.abs(s.x - MAIN_GATE.x) < 6;
  const boxes: Solid[] = slit
    ? [groundBox(0, w, SILL, d), [0, (HEAD + h) / 2, 0, w, (h - HEAD) / 2, d]]
    : [groundBox(0, w, h, d)];
  if (slit) for (const s of [-1, 1]) boxes.push([s * (w - JAMB), (SILL + HEAD) / 2, 0, JAMB, (HEAD - SILL) / 2, d]);
  return [
    { boxes, shed: (to, emit) => spall(w, to === 1 ? crackedSill(h) : 0.18, h, emit), draw: g => {
      bay(g, w, h, slit, charge, seed);
      if (flag) {
        g.push(0, h - 2.29, 0.96);
        colours(g, seed);
        g.pop();
      }
    } },
    fracture(w, d, h, seed, false),
    fracture(w, d, h, seed, true),
  ];
}

/** The gate sheds folded face plates, locking strips and the ends of its painted ribs.
 * Start each piece where it was fixed to a leaf, clear of the hinge stubs left below. */
function releaseLeaves(w: number, h: number, emit: WallFragment): void {
  for (const side of [-1, 1]) {
    const x = side * w / 2;
    for (let i = 0; i < 6; i++) {
      emit('steelDark', x, (i + 0.5) * h / 6, 0, w * 0.48, h / 12, 0.19 + Math.random() * 0.09, [0.4, 0.66, 0.78]);
    }
    for (const y of [0.25, 0.61]) {
      emit('rust', x, y * h, 0.39, w * 0.39, 0.114, 0.095, [0.96, 0.71, 0.32]);
      emit('steelDark', side * 0.19, y * h, -0.36, 0.095, h * 0.144, 0.09, 0.8);
    }
  }
}

const crackedSill = (height: number) => Math.min(2.08, height * 0.65);

/** A direct breach tears down the entire bay. A second hit sheds only the surviving sill.
 * The largest spalls come off at different heights, followed by smaller surface delaminations. */
function spall(w: number, from: number, top: number, emit: WallFragment): void {
  const post = w < 0.6, rows = Math.max(2, Math.ceil((top - from) / 1.82)), pitch = (top - from) / rows;
  for (let i = 0; i < rows; i++) {
    const y = from + (i + 0.5) * pitch;
    if (post) emit('concrete', 0, y, 0, w, pitch * 0.48, 0.39, 0.65);
    else {
      const cut = w * (Math.random() - 0.5) * 0.81;
      for (const s of [-1, 1]) {
        emit('concrete', (cut + s * w) / 2, y, 0, (w - s * cut) * 0.5, pitch * 0.49, 0.4, 0.53 + Math.random() * 0.29);
      }
    }
    for (const sign of [-1, 1]) {
      const r = 0.09 + Math.random() * 0.26;
      emit('concrete', (Math.random() - 0.5) * w * 1.7, y, sign * 0.46, r, r * 0.72, r * 0.47, 0.74);
    }
  }
  if (!post && top > HEAD && from < 4.93) {
    for (const s of [-1, 1]) emit('steelDark', 0, 4.93, s * 0.62, w * 0.77, 0.136, 0.118, 0.75);
  }
}

/** Cast wall, chamfered drain curb, old anti-fouling paint, salt stains and deep lookout slots. */
function bay(g: Geo, w: number, h: number, slit: boolean, charge: boolean, seed: number): void {
  const rand = mulberry32(seed), d = DEPTH;
  const shade = 0.49 + 0.3 * rand();
  g.use('concrete').tint(shade).box(0, (slit ? SILL : h) / 2, 0, w, (slit ? SILL : h) / 2, d, FACE.noBottom);
  if (slit) {
    g.box(0, (HEAD + h) / 2, 0, w, (h - HEAD) / 2, d);
    for (const s of [-1, 1]) {
      g.tint(0.32).box(s * (w - JAMB), (SILL + HEAD) / 2, 0, JAMB, (HEAD - SILL) / 2, d + 0.04);
      g.tint(0.23).box(s * (w - 0.225), HEAD - 0.12, 0, 0.14, 0.12, d + 0.02);
    }
    g.tint(0.4, 0.45, 0.47).box(0, HEAD + 0.12, 0, w, 0.12, d + 0.14, BAND | FACE.ny);
    g.box(0, SILL - 0.07, 0, w, 0.07, d + 0.06, BAND | FACE.py);
  }
  g.tint(0.26, 0.42, 0.44).box(0, WATERLINE / 2, 0, w, WATERLINE / 2, d + 0.018, BAND);
  g.tint(0.14).box(0, 0.12, 0, w, 0.12, d + 0.084, FACE.noBottom);
  g.tint(0.98, 0.64, 0.23).box(0, WATERLINE, 0, w, 0.065, d + 0.024, BAND);
  if (h > HEAD) {
    const ledge = h - 1.65;
    g.tint(0.41).box(0, ledge, 0, w, 0.22, d + 0.24);
    g.tint(0.91).box(0, ledge + 0.22, 0, w, 0.065, d + 0.29);
    g.tint(0.24, 0.42, 0.44).box(0, h - 0.78, 0, w, 0.56, d + 0.022, BAND);
    g.tint(0.38).box(0, h - 0.09, 0, w, 0.09, d + 0.12, FACE.noBottom);
    // Old pours show as alternating dark joints at the shuttering seams.
    g.tint(0.23).box(0, 2.77, 0, w, 0.033, d + 0.025, BAND);
    g.tint(0.18, 0.21, 0.22).box(0, ledge - 0.28, 0, w, 0.076, d + 0.019, BAND);
    g.tint(0.34).box(0, 4.44, 0, w, 0.082, d + 0.072);
    // Alternate steel ventilators and paired marker lights between the outer pilasters.
    const vent = rand() < 0.52;
    for (const side of [0, Math.PI]) {
      g.push(0, 0, 0, side);
      for (let i = 0; i < 7; i++) {
        const x = (rand() - 0.5) * 1.76 * w, y = i < 5 ? ledge - 0.29 : 2.78;
        const z = d + 0.005 + i * 0.001, a = 0.03 + rand() * 0.16;
        g.use('concrete').tint(0.35, 0.21 + rand() * 0.08, 0.16).tri(x + a, y, z, x - a, y, z, x - a * 0.6, y - rand() * 1.52, z);
      }
      // Pipes terminate against each buttress. In a breach the two couplings stay on the surviving pier.
      g.use('steelDark').tint(0.73).cyl(-w, 4.93, 0.62, w, 4.93, 0.62, 0.122, 0.122, 7);
      for (const s of [-1, 1]) {
        const x = s * (w - 0.31);
        g.use('steelDark').tint(0.51).box(x, 4.92, 0.49, 0.07, 0.22, 0.109);
        g.use('concrete').tint(0.68, 0.35, 0.11).cyl(x - 0.084, 4.93, 0.62, x + 0.084, 4.93, 0.62, 0.156, 0.156, 7);
      }
      g.pop();
      g.push(0, h - 0.78, 0, side);
      g.use('steelDark').tint(0.56).box(0, 0, d + 0.05, w * 0.69, 0.27, 0.06, FACE.pz | FACE.py | FACE.ny);
      if (vent) {
        g.tint(0.95);
        for (const y of [-0.13, 0.03, 0.19]) g.box(0, y, d + 0.136, w * 0.64, 0.031, 0.067, FACE.pz | FACE.py | FACE.ny);
      } else {
        for (const s of [-1, 1]) g.use('emissiveOrange').tint(0.73).box(s * w * 0.31, 0, d + 0.123, w * 0.26, 0.058, 0.01, FACE.pz);
      }
      g.pop();
    }
  }
  if (charge) {
    // The marked demolition bay lines up with the chevrons on the ground.
    g.use('concrete').tint(0.085, 0.135, 0.14).box(0, 1.4, d + 0.035, w - 0.15, 1.29, 0.045);
    for (const side of [-1, 1]) {
      g.use('hazard').tint().box(side * (w - 0.25), 1.4, d + 0.09, 0.1, 1.27, 0.05);
      for (const y of [1.34, 1.86]) {
        g.push(side * 0.34, y - 0.165, d + 0.105, 0, side * 0.452);
        g.use('emissiveOrange').tint(0.72).box(0, 0, 0, 0.39, 0.067, 0.02);
        g.pop();
      }
    }
  }
}

/** Salt-bleached free-port colours. The wind has caught the folds and torn both tails. */
function colours(g: Geo, seed: number): void {
  const random = mulberry32(seed), half = 1.02;
  g.use('steelDark').tint(0.7).cyl(-1.36, 0, 0, 1.36, 0, 0, 0.065, 0.065, 7);
  for (const s of [-1, 1]) {
    g.cyl(s * 1.25, 0.1, -0.57, s * 1.25, 0, 0, 0.06, 0.06, 6);
    g.cyl(s * 1.25, -0.51, -0.57, s * 1.25, 0, 0, 0.043, 0.043, 6);
  }
  g.use('plaster').tint(0.014, 0.105, 0.13).box(0, -1.51, 0, half, 1.52, 0.013);
  // Folded hems and a scalloped fly. Each hanging strip starts and finishes on the same seam as the next.
  let y = -4.2, z = 0;
  for (let i = 0; i < 16; i++) {
    const x = half * (i / 8 - 1), x1 = x + half / 8;
    const y1 = -3.41 - Math.abs(x1) * 0.88 - random() * 0.21, z1 = Math.sin(i * 0.93) * 0.11 + 0.11;
    g.tint(0.014, 0.094, 0.127).quad(x, y, z, x1, y1, z1, x1, -3.028, 0.013, x, -3.028, 0.013);
    y = y1; z = z1;
  }
  for (const s of [-1, 1]) {
    const x = s * 1.065;
    g.tint(0.022, 0.18, 0.19).quad(x - 0.045, -3.04, 0.014, x + 0.045, -3.69, 0.12, x + 0.045, 0, 0.022, x - 0.045, 0, 0.014);
    g.tint(0.65, 0.32, 0.065).box(s * 0.949, -1.52, 0.019, 0.024, 1.49, 0.007, FACE.pz);
  }
  // A brass anchor to match the upper flashings.
  g.tint(0.83, 0.53, 0.19).box(0, -0.23, 0.026, 0.93, 0.072, 0.007, FACE.pz);
  g.box(0, -2.89, 0.026, 0.93, 0.06, 0.007, FACE.pz);
  g.cyl(0, -0.77, 0.017, 0, -0.77, 0.033, 0.185, 0.185, 12);
  g.box(0, -1.75, 0.027, 0.079, 0.831, 0.008, FACE.pz);
  g.box(0, -1.18, 0.03, 0.47, 0.066, 0.008, FACE.pz);
  for (const s of [-1, 1]) {
    g.push(s * 0.33, -2.304, 0.037, 0, s * 0.552);
    g.box(0, 0, 0, 0.416, 0.082, 0.008, FACE.pz);
    g.pop();
    const x = s * 0.62;
    g.tri(x - 0.2, -2.21, 0.05, x + 0.2, -2.21, 0.05, s * 0.78, -1.78, 0.05);
  }
  g.tint(0.014, 0.105, 0.13).cyl(0, -0.77, 0.032, 0, -0.77, 0.042, 0.091, 0.091, 10);
}

/** Flaring sea-side buttress. The throat remains flush with the walk on the inside. */
function pier(g: Geo, h: number, west: boolean, low: boolean, seed: number): void {
  const w = POST / 2;
  g.push(0, 0, 0, west ? Math.PI : 0);
  g.use('concrete').tint(0.61).bevel(0, h / 2, 0, w, h / 2, w, 0.06);
  if (!low) {
    const slope = h * 0.6;
    g.tint(0.52);
    g.quad(-w, 0, 1.08, w, 0, 1.08, w, slope, w - 0.02, -w, slope, w - 0.02);
    g.tri(w, 0, 1.08, w, 0, w, w, slope, w - 0.02);
    g.tri(-w, 0, w, -w, 0, 1.08, -w, slope, w - 0.02);
    g.tint(0.36).box(0, 0.22, 0.71, w + 0.035, 0.22, 0.44, FACE.noBottom);
    for (const side of [-1, 1]) {
      g.tint(0.18).box(0, 4.93, side * 0.48, w, 0.29, 0.169);
      g.use('steelDark').tint(0.88).cyl(-w, 4.93, side * 0.62, w, 4.93, side * 0.62, 0.17, 0.17, 7);
      g.use('concrete').tint(0.23, 0.31, 0.31).box(0, h - 1.28, side * 0.61, 0.28, 0.86, 0.055);
    }
    g.tint(0.37).box(0, 5.61, 0, w + 0.055, 0.18, 0.64);
    g.tint(0.81).box(0, h - 1.22, 0, w + 0.04, 1.16, 0.60);
    g.tint(0.51).box(0, h - 0.1, 0, w + 0.12, 0.1, 0.76);
    if (Math.abs(seed) % 4 === 0) {
      g.use('steelDark').tint().box(0, h + 0.48, 0, 0.1, 0.48, 0.1);
      g.box(0, h + 0.92, 0, 0.32, 0.17, 0.18);
      g.use('emissiveWhite').tint(0.78).box(0, h + 0.92, 0, 0.28, 0.12, 0.186, BAND);
    }
  }
  g.pop();
}

/** Paired steel lock leaves, both faces operable, with cast lifting ribs and painted warning chevrons. */
function lock(g: Geo, w: number, h: number): void {
  g.use('concrete').tint(0.048).box(0, h / 2, 0, w, h / 2, 0.24);
  for (const yaw of [0, Math.PI]) {
    g.push(0, 0, 0, yaw);
    for (const s of [-1, 1]) {
      const x = s * w * 0.5, hw = w / 2 - 0.13;
      g.use('concrete').tint(0.047, 0.082, 0.103).bevel(x, h / 2, 0.252, hw, h / 2 - 0.14, 0.06, 0.04);
      for (let i = 1; i < 6; i++) {
        const y = h * i / 6;
        g.tint(0.018).box(x, y - 0.059, 0.32, hw, 0.057, 0.012, FACE.pz);
        g.tint(0.1, 0.125, 0.13).box(x, y, 0.34, hw, 0.044, 0.045, FACE.pz | FACE.py | FACE.ny);
      }
      for (const y of [h * 0.25, h * 0.61]) {
        g.push(x, y, 0.351, 0, s * 0.59);
        g.tint(0.046).bevel(0, -0.077, 0, hw * 1.09, 0.18, 0.05, 0.03);
        g.tint(0.53, 0.24, 0.042).bevel(0, 0, 0.049, hw * 1.09, 0.113, 0.06, 0.04);
        g.pop();
      }
      for (const u of [0.15, w - 0.143]) g.tint(0.13).bevel(s * u, h / 2, 0.318, 0.128, h / 2 - 0.1, 0.11, 0.05);
      for (const y of [1.23, 3.6, 5.97]) {
        g.tint(0.063).bevel(s * 0.52, y, 0.449, 0.49, 0.149, 0.081, 0.052);
        for (const u of [0.16, 0.86]) g.tint(0.35, 0.25, 0.11).cyl(s * u, y, 0.52, s * u, y, 0.566, 0.081, 0.07, 6);
      }
      g.use('hazard').tint().box(x, 0.62, 0.37, hw, 0.205, 0.06);
      g.use('concrete').tint(0.052).box(x, h * 0.865, 0.35, hw * 0.91, 0.43, 0.09);
      for (const i of [-1, 0, 1]) {
        g.use('emissiveOrange').tint(0.91).box(x + hw * i * 0.56, h * 0.865, 0.45, hw * 0.19, 0.065, 0.02, FACE.pz);
      }
      for (const y of [1.05, h * 0.48, h - 0.39]) {
        g.use('concrete').tint(0.075).box(s * (w - 0.16), y, 0.42, 0.19, 0.32, 0.09);
        g.tint(0.14, 0.115, 0.075).cyl(s * (w - 0.11), y - 0.29, 0.52, s * (w - 0.11), y + 0.29, 0.52, 0.096, 0.096, 7);
      }
    }
    g.pop();
  }
}

/** Cut and buckle the lower corners back on their hinges. The middle is a clear lane. */
function tornDoors(g: Geo, w: number, seed: number): void {
  const rand = mulberry32(seed);
  for (const side of [-1, 1]) {
    g.push(side * (w - 0.08), 0, 0, side * (1.29 + rand() * 0.18));
    const len = side * -1, step = 0.27;
    let last = 1.63, fold = 0;
    for (let i = 0; i < 7; i++) {
      const x = i * step * len, u = x + step * len, y = (0.15 + rand() * 0.46) + 1.1 * (1 - i / 6);
      const z = rand() * 0.12;
      g.use('steel').tint(0.28, 0.39, 0.43);
      for (const d of [-0.071, 0.071]) {
        if (d * len > 0) g.quad(x, 0, d, u, 0, d, u, y, d + z, x, last, d + fold);
        else g.quad(u, 0, d, x, 0, d, x, last, d + fold, u, y, d + z);
      }
      const d = len * 0.071;
      g.use('rust').tint().quad(x, last, fold - d, x, last, fold + d, u, y, z + d, u, y, z - d);
      last = y; fold = z;
    }
    g.pop();
  }
}

/** A broken bay has an asymmetric scallop through the thickness of the pour. Each
 * cross-section has separate front and rear spalls and a ragged exposed aggregate core.
 * The collision bands leave the centre traversable after the second structural hit. */
function fracture(w: number, d: number, height: number, seed: number, through: boolean): WallSection {
  const rng = mulberry32(seed + (through ? 199 : 31));
  const post = w < 0.6;
  const sill = through ? 0.16 : crackedSill(height);
  const shoulder = Math.min(w * 0.22, through ? 0.34 : 0.44);
  const boxes: Solid[] = [groundBox(0, w, sill, d)];
  const contour: [number, number][] = [];
  if (post) {
    for (let i = 0; i < 7; i++) contour.push([w * (i / 3 - 1), sill + 0.1 * rng()]);
  } else {
    for (const side of [-1, 1]) {
      const tip = through ? 1.12 + rng() * 0.82 : sill + (height - sill) * (0.34 + rng() * 0.45);
      boxes.push(groundBox(side * (w - shoulder / 2), shoulder, tip * 0.71, d));
      const lip: [number, number][] = [];
      for (let i = 0; i < 6; i++) {
        const a = i / 5;
        const x = side * (w - shoulder * 1.7 * a);
        lip.push([x, sill + (tip - sill) * (1 - a * a) * (0.68 + rng() * 0.32)]);
      }
      if (side < 0) contour.push(...lip, [-w * 0.35, sill + rng() * 0.15], [0, sill], [w * 0.35, sill + rng() * 0.13]);
      else contour.push(...lip.reverse());
    }
  }
  const edge = contour.map(([x, y]) => {
    const amount = Math.min(y * 0.45, 0.34);
    return { x, y, front: y - rng() * amount, back: y - rng() * amount, core: (rng() - 0.5) * d };
  });
  return { boxes, shed: through ? undefined : (_, emit) => spall(w, 0.18, sill, emit), draw(g) {
    const rand = mulberry32(seed);
    g.use('concrete');
    for (let i = 1; i < edge.length; i++) {
      const a = edge[i - 1]!, b = edge[i]!;
      g.tint(0.63).quad(a.x, 0, d, b.x, 0, d, b.x, b.front, d, a.x, a.front, d);
      g.quad(b.x, 0, -d, a.x, 0, -d, a.x, a.back, -d, b.x, b.back, -d);
      const stone = () => g.tint(0.27 + rand() * 0.65);
      stone().tri(a.x, a.front, d, b.x, b.front, d, a.x, a.y, a.core);
      stone().tri(b.x, b.front, d, b.x, b.y, b.core, a.x, a.y, a.core);
      stone().tri(a.x, a.y, a.core, b.x, b.y, b.core, b.x, b.back, -d);
      stone().tri(b.x, b.back, -d, a.x, a.back, -d, a.x, a.y, a.core);
      if (i === 2 || i === edge.length - 3 || (!through && i % 3 === 0)) {
        const dx = (rand() - 0.5) * 0.48, dz = (rand() - 0.5) * 0.6;
        g.use('rust').tint().tube([a.x, a.y - 0.19, a.core, a.x, a.y + 0.18, a.core, a.x + dx, a.y + 0.28 + rand() * 0.32, a.core + dz], 0.026, 5);
        g.use('concrete');
      }
    }
    // Seal the ragged ends if neighbouring buttresses have fallen too.
    for (const e of [edge[0]!, edge[edge.length - 1]!]) {
      const s = Math.sign(e.x), l = s > 0 ? e.front : e.back, r = s > 0 ? e.back : e.front;
      g.tint(0.42).quad(e.x, 0, s * d, e.x, 0, -s * d, e.x, r, -s * d, e.x, l, s * d);
      g.tri(e.x, l, s * d, e.x, r, -s * d, e.x, e.y, e.core);
    }
    // Rubble fans out toward both verges. Thin, non-square pieces keep the opening readable.
    for (let i = 0; i < (post ? 4 : 13); i++) {
      const x = w * (rand() * 2 - 1), z = (i % 2 ? 1 : -1) * (d + rand() * 0.91);
      const r = 0.07 + rand() * 0.25;
      g.push(x, 0, z, rand() * Math.PI);
      g.tint(0.32 + rand() * 0.49);
      const a = r * rand(), h = 0.66 * r;
      g.tri(-r, 0, r, r, 0, a, a, h, 0);
      g.tri(r, 0, a, -a, 0, -r, a, h, 0);
      g.tri(-a, 0, -r, -r, 0, r, a, h, 0);
      g.pop();
    }
  } };
}
