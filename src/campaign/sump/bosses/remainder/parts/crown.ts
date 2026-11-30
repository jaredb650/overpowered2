/**
 * The collector crown's flaps and the Core behind them.
 *
 * The crown is an open lantern of eight steel posts (the column's own mesh). Until phase 3 a flap of mass hangs over
 * each bay between two posts, so the crown reads as one thick head. Each flap is two leaves hinged in line: the top
 * leaf curls first, so a flap peels from its tip like a skin, and ends standing out and curled over.
 *
 * The Core is a pressure vessel 2.9 m across, built of twelve staves with a slit between each pair, standing in a
 * caged sight-glass 4 m across. The light is a body inside the vessel: all that shows of it is the slits, through the
 * cage. That is the only gold in the room. Cracked, staves spring and cage bars bend; burst, the vessel stands open.
 */
import * as THREE from 'three';
import { Parts, lathe, rod, tube, capsule, tallowMaterials, glowMaterial } from '../../../../../world/kit/tallowKit/core';
import {
  C, DIM, RAD, TAU, Trash, ease, fbm, fromPositions, massColor, mix, planarUv, pushFace, sat, skinPatch, yawOut,
} from './shared';

export type CoreLook = 'caged' | 'cracked_1' | 'cracked_2' | 'burst';

// ---------------------------------------------------------------------------------------------------------------------
// Flaps
// ---------------------------------------------------------------------------------------------------------------------

const FLAP_R = DIM.crownR + 0.16;
const FLAP_W = FLAP_R * 45 * RAD;
/** The line two neighbouring flaps part along: it wanders, so the crown does not look panelled. Seam `k` lies between flap `k - 1` and flap `k`. */
const seamWander = (k: number, y: number): number => 0.32 * Math.sin(y * 1.25 + (k % 8) * 2.1) + 0.17 * Math.sin(y * 3.1 + (k % 8) * 1.3);
const FLAP_Y = [DIM.flareTop, 20.35, DIM.crownTop + 0.24] as const;
const FLAP_STEP = 0.36;

function flapLeaf(index: number, upper: boolean, bearing: number): THREE.BufferGeometry {
  const y0 = FLAP_Y[upper ? 1 : 0], y1 = FLAP_Y[upper ? 2 : 1];
  const seed = 60 + index * 3;
  // One swell for the whole crown, so shut flaps close into a single head; a groove where each will tear from the next.
  // In a flap's own frame +X is toward the flap before it round the crown.
  const sides = (y: number): readonly [number, number] => [seamWander(index + 1, y), seamWander(index, y)];
  const bulge = (x: number, y: number): number => {
    const at = bearing + x / FLAP_R;
    const [l, r] = sides(y);
    const edge = Math.min(x - (-FLAP_W / 2 + l), FLAP_W / 2 + r - x);
    return 0.36 + 0.24 * fbm(at, y, 67, 9, 0.3) + 0.09 * fbm(at, y, 68, 24, 0.8) - 0.13 * Math.exp(-Math.pow(edge / 0.2, 2));
  };
  const b = new Parts();
  const tone = new THREE.Color(), wet = new THREE.Color();
  b.add('mass', skinPatch(FLAP_R, -FLAP_W / 2, FLAP_W / 2, y0, y1, 7, 5, bulge, 0.26, 'front', false, sides), C.flesh, {
    smooth: true,
    grade: (p, c) => { c.copy(massColor(tone, bearing + p.x / FLAP_R, p.y, Math.hypot(p.x, p.z) - FLAP_R - 0.04)); },
  });
  // The underside is what was against the steel: raw, and bloodier in patches.
  b.add('mass', skinPatch(FLAP_R, -FLAP_W / 2, FLAP_W / 2, y0, y1, 7, 5, bulge, 0.26, 'back', false, sides), C.muscle, {
    smooth: true,
    grade: (p, c) => { c.set(C.muscle).multiplyScalar(0.62).lerp(wet.set(C.blood), Math.max(0, 0.28 * fbm(p.x, p.y, seed + 1, 5, 0.6))); },
  });
  // One of the dead in each leaf, half out of it.
  for (let k = upper ? 1 : 0; k < (upper ? 2 : 1); k++) {
    const x = (k === 0 ? -0.9 : 0.8) + 0.3 * Math.sin(index * 2.1 + k), y = mix(y0, y1, k === 0 ? 0.35 : 0.6);
    const a = x / FLAP_R, r = FLAP_R + bulge(x, y) - 0.08, s = 1.9;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0.5 * Math.sin(index * 1.7 + k * 3), 'YXZ')),
      new THREE.Vector3(s, s, s),
    );
    const skin = C.flesh;
    b.add('mass', capsule([0, 0, 0], [0, 0.5, 0], 0.17, 6, 2).scale(1.3, 1, 0.8).applyMatrix4(m), skin, { smooth: true });
    b.add('mass', new THREE.SphereGeometry(0.125, 5, 4).translate(0.03, 0.75, 0.06).applyMatrix4(m), skin, { smooth: true });
  }
  const g = planarUv(b.build().geo.get('mass')!, 5);
  // About its hinge: the bottom leaf turns on the flare's edge, the top one on the bottom one's top edge.
  return g.translate(0, -y0, -(upper ? FLAP_R + FLAP_STEP : FLAP_R));
}

export interface CrownFlaps {
  group: THREE.Group;
  /** 0 folded over the core, 1 peeled right back. `limp` 0 to 1 lets them fall from wherever they stand and hang. */
  setOpen(amount: number, limp?: number): void;
  readonly open: number;
}

export function buildFlaps(biomass: THREE.Material, trash: Trash): CrownFlaps {
  const group = new THREE.Group();
  group.name = 'remainder:crownFlaps';
  const leaves: { lower: THREE.Object3D; upper: THREE.Object3D; lag: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const bearing = (22.5 + i * 45) * RAD;
    const bay = new THREE.Group();
    bay.rotation.y = yawOut(bearing);
    const lower = new THREE.Mesh(trash.add(flapLeaf(i, false, bearing)), biomass);
    lower.name = `flap${i}:lower`;
    lower.position.set(0, FLAP_Y[0], FLAP_R);
    const upper = new THREE.Mesh(trash.add(flapLeaf(i, true, bearing)), biomass);
    upper.name = `flap${i}:upper`;
    upper.position.set(0, FLAP_Y[1] - FLAP_Y[0], FLAP_STEP);
    lower.add(upper);
    bay.add(lower);
    group.add(bay);
    leaves.push({ lower, upper, lag: ((i * 5) % 8) / 8 });
  }
  let open = -1, hang = -1;
  const flaps: CrownFlaps = {
    group,
    get open() { return open; },
    setOpen(amount, limp = 0) {
      const a = sat(amount), l = sat(limp);
      if (a === open && l === hang) return;
      open = a;
      hang = l;
      for (const f of leaves) {
        // Out of step with its neighbours: the crown comes apart, it does not open like a shutter.
        const k = sat(a * 1.3 - f.lag * 0.3);
        const drop = ease(sat(l * 1.4 - f.lag * 0.4));
        f.upper.rotation.x = mix(ease(k * 1.7) * 0.82, 0.25, drop);
        f.lower.rotation.x = mix(ease((k - 0.22) / 0.78) * (1.2 + 0.12 * Math.sin(f.lag * TAU)), 2.75, drop);
      }
    },
  };
  flaps.setOpen(0);
  return flaps;
}

// ---------------------------------------------------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------------------------------------------------

const VR = DIM.vesselR;
const LAT = 60 * RAD;

/** One stave of the vessel at a longitude, swung out about its foot by `splay` radians. */
function stave(lon: number, splay: number, out: number[]): void {
  const half = 9.6 * RAD, steps = 6;
  const pt = (lat: number, l: number, r: number): number[] => [r * Math.cos(lat) * Math.cos(l), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(l)];
  const start = out.length;
  for (let i = 0; i < steps; i++) {
    const a0 = -LAT + (i / steps) * 2 * LAT, a1 = -LAT + ((i + 1) / steps) * 2 * LAT;
    const o = [pt(a0, lon - half, VR), pt(a0, lon + half, VR), pt(a1, lon + half, VR), pt(a1, lon - half, VR)];
    const n = [pt(a0, lon - half, VR - 0.08), pt(a0, lon + half, VR - 0.08), pt(a1, lon + half, VR - 0.08), pt(a1, lon - half, VR - 0.08)];
    const far = pt((a0 + a1) / 2, lon, VR * 3);
    pushFace(out, o);
    pushFace(out, n, far);
    pushFace(out, [o[0]!, o[3]!, n[3]!, n[0]!], pt((a0 + a1) / 2, lon, VR));
    pushFace(out, [o[1]!, o[2]!, n[2]!, n[1]!], pt((a0 + a1) / 2, lon, VR));
    if (i === 0) pushFace(out, [o[0]!, o[1]!, n[1]!, n[0]!], pt(0, lon, VR));
    if (i === steps - 1) pushFace(out, [o[3]!, o[2]!, n[2]!, n[3]!], pt(0, lon, VR));
  }
  if (splay === 0) return;
  // Hinged where it meets the bottom cap, about the tangent there: its top goes out and down.
  const h = pt(-LAT, lon, VR);
  const m = new THREE.Matrix4().makeTranslation(h[0]!, h[1]!, h[2]!)
    .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-Math.sin(lon), 0, Math.cos(lon)), -splay))
    .multiply(new THREE.Matrix4().makeTranslation(-h[0]!, -h[1]!, -h[2]!));
  const v = new THREE.Vector3();
  for (let i = start; i < out.length; i += 3) {
    v.set(out[i]!, out[i + 1]!, out[i + 2]!).applyMatrix4(m);
    out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
  }
}

function staves(which: readonly number[], splay: (k: number) => number): THREE.BufferGeometry {
  const out: number[] = [];
  for (const k of which) stave((k + 0.5) * 30 * RAD, splay(k), out);
  const b = new Parts();
  b.steel(fromPositions(out), C.steelMid, {
    grade: (p, c) => { if (p.length() < VR - 0.03) c.set(C.steelDeep); },
  });
  return b.build().geo.get('steel')!;
}

/** A crack: a thin strip of light lying on the vessel, through the listed latitude, longitude points (degrees). */
function crack(b: Parts, pts: readonly (readonly [number, number])[], width: number): void {
  const out: number[] = [];
  const at = (la: number, lo: number): THREE.Vector3 => new THREE.Vector3(
    Math.cos(la * RAD) * Math.cos(lo * RAD), Math.sin(la * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD),
  ).multiplyScalar(VR + 0.025);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = at(pts[i]![0], pts[i]![1]), c = at(pts[i + 1]![0], pts[i + 1]![1]);
    const side = new THREE.Vector3().subVectors(c, a).cross(a).normalize().multiplyScalar(width / 2);
    const w0 = i === 0 ? 0.2 : 1, w1 = i === pts.length - 2 ? 0.2 : 1;
    const q = [
      a.clone().addScaledVector(side, w0), c.clone().addScaledVector(side, w1),
      c.clone().addScaledVector(side, -w1), a.clone().addScaledVector(side, -w0),
    ].map(v => v.toArray());
    pushFace(out, q);
  }
  b.glow(fromPositions(out), '#ffffff', 1);
}

function cageBars(which: readonly number[], bent: boolean): Parts {
  const b = new Parts();
  const y0 = DIM.flareTop + 0.22 - DIM.coreY, y1 = DIM.crownTop - DIM.coreY, R = DIM.cageR;
  for (const k of which) {
    const a = (k + 0.5) * (TAU / 16), x = Math.cos(a), z = Math.sin(a);
    if (!bent) b.round(rod([x * R, y0, z * R], [x * R, y1, z * R], 0.05, 5), C.steelEdge);
    else {
      // Sprung outward and torn at the top: it has had something come through it.
      const o = 0.55 + 0.25 * Math.sin(k * 2.3), t = 0.3 * Math.cos(k * 1.9);
      b.round(tube([
        x * R, y0, z * R,
        x * (R + o * 0.5) - z * t * 0.3, y0 + 1.5, z * (R + o * 0.5) + x * t * 0.3,
        x * (R + o) - z * t, y0 + 3.1, z * (R + o) + x * t,
        x * (R + o * 1.5) - z * t * 1.6, y0 + 4.1, z * (R + o * 1.5) + x * t * 1.6,
      ], 0.05, 5, 3), C.steelEdge);
    }
  }
  return b;
}

const BARS_A = [1, 6, 11], BARS_B = [3, 9, 14];
const BARS_KEEP = Array.from({ length: 16 }, (_, k) => k).filter(k => !BARS_A.includes(k) && !BARS_B.includes(k));
const STAVES_A = [0, 2, 4, 6, 8, 10], STAVES_B = [1, 5, 9], STAVES_C = [3, 7, 11];

const GOLD = new THREE.Color(C.gold);
const WHITE = new THREE.Color('#ffffff');

export class Core {
  readonly group = new THREE.Group();
  /** The weakspot socket: the vessel's centre. */
  readonly socket = new THREE.Object3D();
  /** 0 dark to about 1.6 white-hot: for whoever lights the crown and the shaft with it. */
  light = 1;
  /** How far toward white the light has gone, 0 gold to 1. */
  heat = 0;

  private look: CoreLook = 'caged';
  private lit = true;
  private flash = 0;
  private level = 1;
  private readonly orb: THREE.Mesh;
  /** No vertex colour on this one: the body of light is one colour, set every frame. */
  private readonly orbMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
  private readonly crackMat = glowMaterial();
  private readonly set: Record<string, THREE.Object3D> = {};

  constructor(trash: Trash) {
    const mats = tallowMaterials();
    trash.add(this.orbMat);
    trash.add(this.crackMat);
    this.crackMat.side = THREE.DoubleSide;
    this.group.name = 'remainder:core';
    this.group.position.set(0, DIM.coreY, 0);
    this.socket.name = 'core';
    this.group.add(this.socket);

    const steel = (name: string, geo: THREE.BufferGeometry): THREE.Mesh => {
      const m = new THREE.Mesh(trash.add(geo), mats.steel);
      m.name = name;
      this.group.add(m);
      this.set[name] = m;
      return m;
    };
    steel('stavesA', staves(STAVES_A, () => 0));
    steel('stavesB', staves(STAVES_B, () => 0));
    steel('stavesC', staves(STAVES_C, () => 0));
    steel('stavesB_sprung', staves(STAVES_B, k => 0.2 + 0.05 * (k % 3)));
    steel('stavesC_sprung', staves(STAVES_C, k => 0.3 + 0.06 * (k % 4)));
    steel('stavesBurst', staves([...STAVES_A, ...STAVES_B, ...STAVES_C], k => 0.75 + 0.3 * Math.abs(Math.sin(k * 2.7))));

    // Three hoops round the staves and the cap on top: what a burst takes off.
    const bands = new Parts();
    const band = (lat: number, w: number): void => {
      const r = VR * Math.cos(lat) + 0.02, y = VR * Math.sin(lat);
      bands.round(lathe([r, y - w, r + 0.06, y - w, r + 0.06, y + w, r, y + w], 28), C.steelEdge);
    };
    band(0, 0.09);
    band(36 * RAD, 0.06);
    band(-36 * RAD, 0.06);
    const capR = VR * Math.cos(LAT), capY = VR * Math.sin(LAT);
    bands.round(lathe([capR + 0.07, capY - 0.06, capR + 0.07, capY + 0.04, capR, capY + 0.04, 0.52, 1.36, 0.42, 1.44], 24), C.steelMid);
    steel('bands', bands.build().geo.get('steel')!);
    // The cage: sixteen bars and three hoops, 4 m across. The vessel's foot is drawn with it: neither ever goes.
    const keep = cageBars(BARS_KEEP, false);
    keep.round(lathe([0.42, -1.44, 0.52, -1.36, capR, -capY - 0.04, capR + 0.07, -capY - 0.04, capR + 0.07, -capY + 0.06], 24), C.steelMid);
    for (const y of [-1.7, 0, 1.55]) keep.round(new THREE.TorusGeometry(DIM.cageR, 0.05, 5, 32).rotateX(Math.PI / 2), C.steelEdge, { at: [0, y, 0] });
    steel('cage', keep.build().geo.get('steel')!);
    steel('barsA', cageBars(BARS_A, false).build().geo.get('steel')!);
    steel('barsB', cageBars(BARS_B, false).build().geo.get('steel')!);
    steel('barsA_bent', cageBars(BARS_A, true).build().geo.get('steel')!);
    steel('barsB_bent', cageBars(BARS_B, true).build().geo.get('steel')!);

    // The light: a body inside the vessel. Only the slits between staves show it.
    this.orb = new THREE.Mesh(trash.add(new THREE.SphereGeometry(VR - 0.2, 22, 14)), this.orbMat);
    this.orb.name = 'light';
    this.group.add(this.orb);
    const c1 = new Parts();
    crack(c1, [[38, 12], [22, 20], [10, 9], [-8, 17], [-24, 11]], 0.07);
    crack(c1, [[30, 136], [14, 128], [2, 140], [-16, 131]], 0.06);
    crack(c1, [[-6, 250], [-20, 262], [-34, 252], [-48, 258]], 0.06);
    const c2 = new Parts();
    crack(c2, [[50, 70], [34, 78], [20, 66], [4, 76], [-14, 68], [-30, 76]], 0.08);
    crack(c2, [[10, 9], [2, -4], [-12, 2]], 0.05);
    crack(c2, [[44, 196], [26, 188], [10, 200], [-10, 190], [-26, 199]], 0.08);
    crack(c2, [[20, 310], [4, 302], [-12, 314], [-30, 304], [-44, 312]], 0.07);
    crack(c2, [[2, 140], [-4, 152], [-18, 158]], 0.05);
    for (const [name, parts] of [['crack1', c1], ['crack2', c2]] as const) {
      const m = new THREE.Mesh(trash.add(parts.build().geo.get('glow')!), this.crackMat);
      m.name = name;
      this.group.add(m);
      this.set[name] = m;
    }
    this.show();
    this.paint(0);
  }

  setLook(look: CoreLook): void {
    if (look === this.look) return;
    const worse = ['caged', 'cracked_1', 'cracked_2', 'burst'].indexOf(look) > ['caged', 'cracked_1', 'cracked_2', 'burst'].indexOf(this.look);
    this.look = look;
    if (worse) this.flash = 1;
    this.show();
  }

  setLit(lit: boolean): void { this.lit = lit; }

  /** A hit on it: one white beat. */
  flinch(amount = 0.6): void { this.flash = Math.max(this.flash, amount); }

  update(dt: number, time: number): void {
    this.flash = Math.max(0, this.flash - dt * 2.2);
    const want = this.lit ? 1 : 0;
    this.level += (want - this.level) * (1 - Math.exp(-(this.lit ? 6 : 9) * dt));
    this.paint(time);
  }

  private show(): void {
    const n = ['caged', 'cracked_1', 'cracked_2', 'burst'].indexOf(this.look);
    const s = this.set;
    s.stavesA!.visible = n < 3;
    s.stavesB!.visible = n === 0;
    s.stavesB_sprung!.visible = n === 1 || n === 2;
    s.stavesC!.visible = n < 2;
    s.stavesC_sprung!.visible = n === 2;
    s.stavesBurst!.visible = n === 3;
    s.bands!.visible = n < 3;
    s.barsA!.visible = n < 1;
    s.barsA_bent!.visible = n >= 1;
    s.barsB!.visible = n < 2;
    s.barsB_bent!.visible = n >= 2;
    s.crack1!.visible = n === 1 || n === 2;
    s.crack2!.visible = n === 2;
  }

  private paint(time: number): void {
    const n = ['caged', 'cracked_1', 'cracked_2', 'burst'].indexOf(this.look);
    const heat = [0, 0.38, 0.72, 1][n]!;
    // It beats; cracked, it gutters as well.
    let beat = 1 + 0.07 * Math.sin(time * 2.4);
    if (n >= 2) beat += 0.14 * Math.sin(time * 23) * Math.sin(time * 7.1);
    const base = [3.4, 3.9, 4.5, 5][n]!;
    const k = this.level * (base * beat + this.flash * 4);
    this.heat = sat(heat + this.flash * 0.6);
    this.orbMat.color.copy(GOLD).lerp(WHITE, this.heat).multiplyScalar(k);
    this.crackMat.color.copy(WHITE).multiplyScalar(this.level * (2.6 + heat * 2.4 + this.flash * 4));
    this.light = this.level * (0.6 + heat + this.flash);
    const s = n === 3 ? 0.82 + 0.3 * this.flash : 1;
    this.orb.scale.setScalar(s);
    this.orb.visible = this.level > 0.01;
  }
}
