/**
 * The Elite Troops' code-built pieces: the carriers and heavy plates that shoot off, the adaptation attachments (fire
 * mantle, hip extinguisher, flash shutter, bolt-on visor), the thin gear that gives a role its outline (rifle case, ram,
 * drip frame: rounds pass it) and a link of the minigun's belt. Bevelled outlines with flat
 * facets, vertex-painted in the suit's blacks, with the thin red lines as a second unlit mesh.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const ELITE_PAINT = { body: 0x20242c, rib: 0x2c323b, edge: 0x566070, bolt: 0x6d757f, stripe: 0xb4140e } as const;

const BODY = new THREE.Color(ELITE_PAINT.body);
const RIB = new THREE.Color(ELITE_PAINT.rib);
const EDGE = new THREE.Color(ELITE_PAINT.edge);
const BOLT = new THREE.Color(ELITE_PAINT.bolt);
const MANTLE = new THREE.Color(0x2e333b);
const MANTLE_SEAM = new THREE.Color(0x191c22);
const CAN = new THREE.Color(0x2c3236);
const CAN_BAND = new THREE.Color(0x8a1a12);
const BRASS = new THREE.Color(0x7a5a24);
const RUBBER = new THREE.Color(0x0b0b0d);
const FLUID = new THREE.Color(0x3c090d);
const CERAMIC = new THREE.Color(0xb4aea6);
const SLATE = new THREE.Color(0x52667c);
const CLEAR = new THREE.Color(0x46575d);

/** One flat-shaded, vertex-coloured part. Faces whose normal leans away from the part's front take the edge colour. */
function painted(geo: THREE.BufferGeometry, face: THREE.Color, edge: THREE.Color = face): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const colors = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    // A bevel face looks along two axes at once.
    const bevel = (nx > 0.35 ? 1 : 0) + (ny > 0.35 ? 1 : 0) + (nz > 0.35 ? 1 : 0) >= 2;
    const c = bevel ? edge : face;
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.clearGroups();
  return g;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s1 = new THREE.Vector3(1, 1, 1);

function placed(g: THREE.BufferGeometry, at: readonly [number, number, number], rot: readonly [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  e.set(rot[0], rot[1], rot[2]);
  q.setFromEuler(e);
  m4.compose(v.set(at[0], at[1], at[2]), q, s1);
  return g.applyMatrix4(m4);
}

/** A bevelled 2D outline, `depth` thick, centred on z. */
export function profile(pts: readonly (readonly [number, number])[], depth: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i]![0], pts[i]![1]);
  shape.closePath();
  const d = Math.max(0.001, depth - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}

const rectOutline = (w: number, h: number, ch: number): [number, number][] => [
  [-w / 2 + ch, -h / 2], [w / 2 - ch, -h / 2], [w / 2, -h / 2 + ch], [w / 2, h / 2 - ch], [w / 2 - ch, h / 2], [-w / 2 + ch, h / 2], [-w / 2, h / 2 - ch], [-w / 2, -h / 2 + ch],
];

export const block = (w: number, h: number, d: number, ch = Math.min(w, h) * 0.2): THREE.BufferGeometry => profile(rectOutline(w, h, ch), d, Math.min(ch, d * 0.35));

const stud = (r: number): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(r * 0.7, r, r, 6);
  g.rotateX(Math.PI / 2);
  return g;
};

export interface ElitePiece {
  /** Lit, vertex-coloured. */
  solid: THREE.BufferGeometry;
  /** Unlit red, or null. */
  glow: THREE.BufferGeometry | null;
}

/** The suit's colours, for pieces built elsewhere (specialistKit.ts). */
export const ELITE_TONES = { body: BODY, rib: RIB, edge: EDGE, bolt: BOLT, rubber: RUBBER, brass: BRASS, band: CAN_BAND, cloth: MANTLE_SEAM } as const;

export class Parts {
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly lit: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, face: THREE.Color, edge: THREE.Color, at: readonly [number, number, number], rot?: readonly [number, number, number]): this {
    this.solid.push(placed(painted(g, face, edge), at, rot));
    return this;
  }

  plate(g: THREE.BufferGeometry, at: readonly [number, number, number], rot?: readonly [number, number, number]): this {
    return this.add(g, BODY, EDGE, at, rot);
  }

  bolt(at: readonly [number, number, number], r = 0.008): this {
    return this.add(stud(r), BOLT, BOLT, at);
  }

  line(w: number, h: number, at: readonly [number, number, number], rot?: readonly [number, number, number]): this {
    const g = new THREE.BoxGeometry(w, h, 0.004);
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    this.lit.push(placed(n, at, rot));
    return this;
  }

  done(): ElitePiece {
    const solid = mergeGeometries(this.solid, false)!;
    solid.computeBoundingBox();
    solid.computeBoundingSphere();
    return { solid, glow: this.lit.length ? mergeGeometries(this.lit, false)! : null };
  }
}

/**
 * A chest carrier `w` by `h`: two halves chined on a keel, a collar notch, bolts and two slanted red dashes. Front face
 * +Z, centred. `light` is the thinner, narrower vest (SMG, Marksman, Advisor).
 */
export function carrierFront(w: number, h: number, light = false): ElitePiece {
  const p = new Parts();
  const d = light ? 0.038 : 0.054;
  const chine = 0.26;
  for (const s of [1, -1]) {
    const half: [number, number][] = [
      [0, -h * 0.5], [s * w * 0.28, -h * 0.46], [s * w * 0.46, -h * 0.18], [s * w * 0.5, h * 0.26], [s * w * 0.36, h * 0.5], [s * w * 0.13, h * 0.5], [0, h * 0.36],
    ];
    p.plate(profile(s > 0 ? half : half.slice().reverse(), d, 0.009), [0, 0, -0.002], [0, s * chine, 0]);
    const x = s * w * 0.27;
    const z = d / 2 - Math.sin(chine) * w * 0.27 + 0.001;
    p.line(w * 0.2, 0.0095, [x, h * 0.12, z + 0.001], [0, s * chine, s * 0.38]);
    p.bolt([s * w * 0.36, h * 0.34, d / 2 - Math.sin(chine) * w * 0.36], 0.0085);
    p.bolt([s * w * 0.28, -h * 0.32, d / 2 - Math.sin(chine) * w * 0.28], 0.0085);
    // A mag cell on the lower half of each side.
    if (!light) {
      const cellZ = d / 2 - Math.sin(chine) * w * 0.2 + 0.009;
      p.add(block(w * 0.26, h * 0.27, 0.038), RIB, EDGE, [s * w * 0.2, -h * 0.22, cellZ], [0, s * chine, 0]);
      p.add(block(w * 0.22, h * 0.075, 0.011), BODY, RIB, [s * w * 0.22, -h * 0.18, cellZ + 0.019], [0, s * chine, 0]);
    }
  }
  p.add(block(0.034, h * (light ? 0.62 : 0.76), 0.022), RIB, EDGE, [0, -h * 0.06, d / 2]);
  p.line(0.008, h * 0.2, [0, h * 0.1, d / 2 + 0.0125]);
  return p.done();
}

/** The back plate: a ridged slab. Front face +Z (turned to face away when worn). */
export function carrierBack(w: number, h: number): ElitePiece {
  const p = new Parts();
  p.plate(profile([[-w * 0.36, -h * 0.5], [w * 0.36, -h * 0.5], [w * 0.5, h * 0.22], [w * 0.34, h * 0.5], [-w * 0.34, h * 0.5], [-w * 0.5, h * 0.22]], 0.03, 0.01), [0, 0, 0]);
  p.add(block(0.05, h * 0.8, 0.026), RIB, EDGE, [0, 0, 0.018]);
  for (const s of [1, -1]) {
    p.line(w * 0.24, 0.01, [s * w * 0.24, h * 0.18, 0.017], [0, 0, s * -0.3]);
    p.bolt([s * w * 0.34, h * 0.34, 0.016]);
    p.bolt([s * w * 0.28, -h * 0.36, 0.016]);
  }
  return p.done();
}

/** The Heavy Gunner's belly plate: three overlapping chined lames. */
export function abdomenPlate(w: number, h: number): ElitePiece {
  const p = new Parts();
  for (let i = 0; i < 3; i++) {
    const y = h * (0.32 - i * 0.32);
    const ww = w * (1 - i * 0.08);
    for (const s of [1, -1]) p.plate(block(ww * 0.52, h * 0.34, 0.03), [s * ww * 0.245, y, -ww * 0.055 + i * 0.004], [0, s * 0.24, 0]);
    p.bolt([ww * 0.38, y, 0.0]);
    p.bolt([-ww * 0.38, y, 0.0]);
  }
  p.line(w * 0.18, 0.011, [0, h * 0.32, 0.017]);
  return p.done();
}

/** An upper arm plate: a faceted three-sided wrap, face toward +Z (turned outward when worn). */
export function armPlate(w: number, h: number): ElitePiece {
  const p = new Parts();
  p.plate(profile([[-w * 0.46, -h * 0.5], [w * 0.46, -h * 0.5], [w * 0.5, h * 0.3], [w * 0.2, h * 0.5], [-w * 0.2, h * 0.5], [-w * 0.5, h * 0.3]], 0.034, 0.011), [0, 0, 0]);
  for (const s of [1, -1]) p.plate(block(w * 0.5, h * 0.86, 0.024), [s * w * 0.6, -h * 0.02, -w * 0.18], [0, s * 0.85, 0]);
  p.line(0.011, h * 0.5, [0, -h * 0.04, 0.019]);
  p.bolt([w * 0.3, h * 0.3, 0.018]);
  p.bolt([-w * 0.3, h * 0.3, 0.018]);
  return p.done();
}

/**
 * The coated fire suit, worn over the kit: a quilted heat mantle over the shoulders with a standing collar. Graphite with
 * a sheen so it parts from the matte black at range. Built round the neck: y 0 at the top of the shoulders, `w` the
 * shoulder width, `d` the chest's depth.
 */
export function fireMantle(w: number, d: number): ElitePiece {
  const p = new Parts();
  // Quilted lames front and back, each narrower than the one under it.
  for (const side of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const y = 0.012 - i * 0.052;
      const ww = w * (0.98 - i * 0.07);
      const z = side * (d * (0.44 + i * 0.045));
      p.add(block(ww, 0.058, 0.022, 0.014), i % 2 ? MANTLE_SEAM : MANTLE, MANTLE_SEAM, [0, y, z], [side * -0.14, side > 0 ? 0 : Math.PI, 0]);
    }
  }
  // Over the shoulders.
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      p.add(block(0.07, 0.024, d * 0.98, 0.008), i % 2 ? MANTLE_SEAM : MANTLE, MANTLE_SEAM, [s * (w * 0.2 + i * 0.066), 0.052 - i * 0.026, 0], [0, 0, -s * 0.32]);
    }
  }
  // Collar: eight standing quilts.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    p.add(block(0.082, 0.086, 0.022, 0.016), MANTLE, MANTLE_SEAM, [Math.sin(a) * 0.115, 0.088, Math.cos(a) * 0.115 - 0.008], [0, a, 0]);
  }
  return p.done();
}

/** A quilted band for a thigh or forearm, part of the fire suit: `r` the limb's radius, `h` its length; axis +Y. */
export function fireWrap(r: number, h: number): ElitePiece {
  const p = new Parts();
  // Three padded rolls, each one unbroken ring with a dark seam either side. Separate flat blocks lit as a checkerboard.
  const roll = h / 3;
  for (let ring = 0; ring < 3; ring++) {
    const profile = [[r - 0.006, -0.5], [r + 0.006, -0.42], [r + 0.012, -0.18], [r + 0.012, 0.18], [r + 0.006, 0.42], [r - 0.006, 0.5]].map(([x, y]) => new THREE.Vector2(x!, y! * roll));
    p.add(new THREE.LatheGeometry(profile, 14), MANTLE, MANTLE, [0, roll - ring * roll, 0]);
    p.add(new THREE.CylinderGeometry(r + 0.001, r + 0.001, 0.008, 14, 1, true), MANTLE_SEAM, MANTLE_SEAM, [0, roll * 1.5 - ring * roll, 0]);
  }
  return p.done();
}

/** The hip foam canister: an upright bottle with red bands, a valve head and a hose with a flared nozzle. */
export function extinguisher(): ElitePiece {
  const p = new Parts();
  p.add(new THREE.CylinderGeometry(0.052, 0.052, 0.2, 10), CAN, CAN, [0, 0, 0]);
  p.add(new THREE.CylinderGeometry(0.03, 0.052, 0.032, 10), CAN, CAN, [0, 0.115, 0]);
  p.add(new THREE.CylinderGeometry(0.052, 0.04, 0.02, 10), CAN, CAN, [0, -0.11, 0]);
  for (const y of [0.05, -0.05]) p.add(new THREE.CylinderGeometry(0.055, 0.055, 0.022, 10), CAN_BAND, CAN_BAND, [0, y, 0]);
  p.add(block(0.032, 0.036, 0.032), BOLT, BOLT, [0, 0.148, 0]);
  p.add(block(0.016, 0.012, 0.075), EDGE, EDGE, [0, 0.172, 0.022], [-0.18, 0, 0]);
  const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.152, -0.012), new THREE.Vector3(0.035, 0.13, -0.075), new THREE.Vector3(0.07, 0.0, -0.075), new THREE.Vector3(0.065, -0.085, -0.02), new THREE.Vector3(0.06, -0.09, 0.07),
  ]), 20, 0.011, 6);
  p.add(hose, RUBBER, RUBBER, [0, 0, 0]);
  const nozzle = new THREE.CylinderGeometry(0.03, 0.013, 0.06, 8);
  nozzle.rotateX(Math.PI / 2);
  p.add(nozzle, RIB, EDGE, [0.06, -0.09, 0.1]);
  // Belt clip.
  p.add(block(0.03, 0.06, 0.03), RIB, EDGE, [-0.045, 0.04, 0]);
  p.line(0.02, 0.006, [0, 0.0, 0.054]);
  return p.done();
}

/** The shuttered flash visor: a frame over the eyes and five slats across it. `w` the face's width; front +Z. */
export function flashShutter(w: number): ElitePiece {
  const p = new Parts();
  for (const y of [0.037, -0.037]) p.add(block(w + 0.018, 0.012, 0.022, 0.004), RIB, EDGE, [0, y, 0]);
  for (const s of [1, -1]) {
    p.add(block(0.016, 0.088, 0.024, 0.004), RIB, EDGE, [s * (w / 2 + 0.006), 0, -0.002]);
    p.bolt([s * (w / 2 + 0.006), 0.028, 0.013], 0.006);
    p.bolt([s * (w / 2 + 0.006), -0.028, 0.013], 0.006);
    // The arm back to the temple.
    p.add(block(0.01, 0.018, 0.09, 0.003), RIB, EDGE, [s * (w / 2 + 0.012), 0, -0.048]);
  }
  // Slats angled so only thin gaps let the red through.
  for (let i = 0; i < 5; i++) p.plate(block(w - 0.004, 0.0105, 0.006, 0.002), [0, 0.026 - i * 0.013, 0.006], [0.5, 0, 0]);
  return p.done();
}

/** Bolt-on visor armour: a thick faceted plate over the face with one narrow lit slit and four big bolts. */
export function boltVisor(w: number): ElitePiece {
  const p = new Parts();
  for (const s of [1, -1]) {
    const up: [number, number][] = [[0, 0.012], [s * w * 0.5, 0.012], [s * w * 0.54, 0.036], [s * w * 0.36, 0.062], [0, 0.07]];
    const low: [number, number][] = [[0, -0.012], [s * w * 0.5, -0.012], [s * w * 0.46, -0.05], [s * w * 0.18, -0.078], [0, -0.082]];
    p.plate(profile(s > 0 ? up : up.slice().reverse(), 0.028, 0.008), [0, 0, 0], [0, s * 0.34, 0]);
    p.plate(profile(s > 0 ? low.slice().reverse() : low, 0.028, 0.008), [0, 0, 0], [0, s * 0.34, 0]);
    p.bolt([s * w * 0.38, 0.038, 0.016 - Math.sin(0.34) * w * 0.38], 0.01);
    p.bolt([s * w * 0.36, -0.04, 0.016 - Math.sin(0.34) * w * 0.36], 0.01);
    p.line(w * 0.4, 0.007, [s * w * 0.22, 0, -Math.sin(0.34) * w * 0.22 + 0.002], [0, s * 0.34, s * 0.08]);
  }
  p.add(block(0.02, 0.15, 0.016, 0.006), RIB, EDGE, [0, -0.004, 0.012]);
  return p.done();
}

/** One link of the minigun's belt: a brass round in a black clip. The round lies along +Z, the belt runs along +X. */
export function beltLink(): THREE.BufferGeometry {
  const round = new THREE.CylinderGeometry(0.0095, 0.0095, 0.062, 6);
  round.rotateX(Math.PI / 2);
  const tip = new THREE.ConeGeometry(0.0085, 0.022, 6);
  tip.rotateX(Math.PI / 2);
  tip.translate(0, 0, 0.042);
  const clip = new THREE.BoxGeometry(0.022, 0.025, 0.024);
  clip.translate(0, 0, -0.008);
  return mergeGeometries([painted(round, BRASS), painted(tip, RIB), painted(clip, BODY, EDGE)], false)!;
}

/** What an Elite's free hand holds while he reloads: long axis +Y, centred on the palm. */
export function heldRound(kind: 'mag' | 'drum' | 'box' | 'rocket' | 'cell'): ElitePiece {
  const p = new Parts();
  if (kind === 'mag') {
    p.plate(profile([[-0.028, -0.085], [0.032, -0.085], [0.036, 0.07], [0.02, 0.092], [-0.026, 0.08]], 0.034, 0.008), [0, 0, 0]);
    p.add(block(0.04, 0.02, 0.04), BRASS, BRASS, [0.002, 0.1, 0]);
    p.line(0.012, 0.09, [0.002, -0.01, 0.019]);
  } else if (kind === 'drum') {
    const body = new THREE.CylinderGeometry(0.085, 0.085, 0.07, 10);
    body.rotateX(Math.PI / 2);
    p.add(body, BODY, EDGE, [0, 0, 0]);
    p.add(block(0.04, 0.06, 0.045), RIB, EDGE, [0, 0.095, 0]);
    p.line(0.07, 0.01, [0, 0, 0.037]);
  } else if (kind === 'box') {
    p.plate(block(0.15, 0.12, 0.09, 0.018), [0, 0, 0]);
    p.add(block(0.12, 0.02, 0.07), RIB, EDGE, [0, 0.07, 0]);
    for (let i = 0; i < 4; i++) p.add(block(0.016, 0.05, 0.016), BRASS, BRASS, [-0.045 + i * 0.03, 0.1, 0]);
    p.line(0.1, 0.012, [0, 0, 0.047]);
  } else if (kind === 'rocket') {
    p.add(new THREE.CylinderGeometry(0.05, 0.05, 0.34, 8), RIB, EDGE, [0, 0, 0]);
    p.add(new THREE.ConeGeometry(0.05, 0.12, 8), CAN_BAND, CAN_BAND, [0, 0.23, 0]);
    for (const a of [0, 1, 2, 3]) p.add(block(0.07, 0.07, 0.008), BODY, EDGE, [Math.cos((a * Math.PI) / 2) * 0.05, -0.15, Math.sin((a * Math.PI) / 2) * 0.05], [0, -(a * Math.PI) / 2, 0]);
    p.add(new THREE.CylinderGeometry(0.053, 0.053, 0.018, 8), CAN_BAND, CAN_BAND, [0, 0.1, 0]);
  } else {
    p.add(new THREE.CylinderGeometry(0.045, 0.045, 0.19, 8), CAN, CAN, [0, 0, 0]);
    for (const y of [-0.07, 0.07]) p.add(new THREE.CylinderGeometry(0.05, 0.05, 0.022, 8), BODY, EDGE, [0, y, 0]);
    p.add(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6), BOLT, BOLT, [0, 0.115, 0]);
    p.line(0.01, 0.1, [0, 0, 0.047]);
  }
  return p.done();
}

const _up = new THREE.Vector3(0, 1, 0);

/** A round rod from `a` to `b`. */
function rod(p: Parts, a: readonly [number, number, number], b: readonly [number, number, number], r: number, colour: THREE.Color): void {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize()));
  p.add(g, colour, colour, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
}

/** The Marksman's rifle case: a long chined sleeve with strapped bands and a fat muzzle cap, long axis +Y, centred. */
export function rifleCase(len: number): ElitePiece {
  const p = new Parts();
  const h = len / 2;
  p.plate(profile([[-0.042, -h], [0.042, -h], [0.06, -len * 0.3], [0.06, len * 0.28], [0.044, h - 0.02], [-0.044, h - 0.02], [-0.06, len * 0.28], [-0.06, -len * 0.3]], 0.072, 0.016), [0, 0, 0]);
  p.add(block(0.128, 0.13, 0.1, 0.028), SLATE, EDGE, [0, h - 0.04, 0]);
  p.add(block(0.1, 0.05, 0.09, 0.012), BODY, EDGE, [0, -h + 0.02, 0]);
  for (const y of [-len * 0.18, len * 0.17]) {
    p.add(block(0.138, 0.046, 0.094, 0.012), SLATE, EDGE, [0, y, 0]);
    p.bolt([0.04, y, 0.049]);
    p.bolt([-0.04, y, 0.049]);
  }
  for (const s of [-1, 1]) p.line(0.018, len * 0.18, [0, len * 0.31, s * 0.0385]);
  p.line(0.06, 0.012, [0, h - 0.04, 0.052]);
  return p.done();
}

/** The Breacher's ram: a heavy tube slung across his back, capped ends out past both shoulders. Long axis X, centred. */
export function breachRam(): ElitePiece {
  const p = new Parts();
  rod(p, [-0.56, 0, 0], [0.56, 0, 0], 0.058, RIB);
  for (const s of [1, -1]) {
    const cap = new THREE.CylinderGeometry(0.092, 0.092, 0.095, 8);
    cap.rotateZ(Math.PI / 2);
    p.add(cap, CAN_BAND, EDGE, [s * 0.56, 0, 0]);
    const collar = new THREE.CylinderGeometry(0.073, 0.073, 0.052, 8);
    collar.rotateZ(Math.PI / 2);
    p.add(collar, BODY, EDGE, [s * 0.37, 0, 0]);
    p.add(new THREE.TorusGeometry(0.062, 0.015, 6, 10, Math.PI), BOLT, BOLT, [s * 0.22, 0.045, 0]);
    // Cradles to the back plate.
    p.add(block(0.05, 0.1, 0.09, 0.016), BODY, EDGE, [s * 0.11, -0.02, 0.07]);
    for (const z of [-0.093, 0.093]) p.line(0.014, 0.068, [s * 0.56, 0, z]);
  }
  return p.done();
}

/**
 * The Corpsman's drip frame: a flat bar over his head on two arms, a bottle hung at each end and a lit cross. Built round
 * the chest bone: y from the chest, z 0 at the arms' plane, behind his back.
 */
export function dripFrame(): ElitePiece {
  const p = new Parts();
  const y = (unit: number) => unit - 1.25;
  for (const s of [1, -1]) {
    rod(p, [s * 0.13, y(1.4), 0], [s * 0.36, y(1.94), 0], 0.026, RIB);
    const full = s > 0 ? FLUID : CLEAR;
    p.add(new THREE.CylinderGeometry(0.064, 0.064, 0.22, 10), full, full, [s * 0.37, y(1.77), 0.04]);
    for (const at of [1.68, 1.775, 1.868]) p.add(new THREE.CylinderGeometry(0.07, 0.07, 0.022, 10), BODY, EDGE, [s * 0.37, y(at), 0.04]);
    const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.37, y(1.66), 0.04), new THREE.Vector3(s * 0.3, y(1.55), 0.06), new THREE.Vector3(s * 0.16, y(1.5), 0),
    ]), 12, 0.012, 6);
    p.add(hose, FLUID, FLUID, [0, 0, 0]);
  }
  p.add(block(0.86, 0.07, 0.076, 0.018), CERAMIC, EDGE, [0, y(1.945), 0]);
  p.add(block(0.185, 0.166, 0.106, 0.024), BODY, EDGE, [0, y(1.945), 0]);
  for (const s of [-1, 1]) {
    p.line(0.038, 0.124, [0, y(1.945), s * 0.055]);
    p.line(0.124, 0.038, [0, y(1.945), s * 0.0555]);
  }
  return p.done();
}

