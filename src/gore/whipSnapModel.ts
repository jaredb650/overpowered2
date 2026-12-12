/**
 * What the whip snap leaves in the hand (gore/whipSnap.ts): a bare pelvis, and a length of spine hanging off its sacrum, built in
 * code with the stump kit (gore/stumps/kit.ts) at the size of a 1.85 m man.
 *
 * The pelvis is in the hips bone's own axes (x his left, y up, z his front, the origin at the hips bone), so that its hip
 * sockets sit on the thigh bones' origins (x -/+ 0.1, y -0.05). Two flared iliac wings with a thick crest, the sockets, the
 * pubic rami and ischium round the two real holes below, the sacrum with its foramina and a tail. A vertebra is built with its
 * lower face at the origin, +y toward the next one, +z its front.
 */
import * as THREE from 'three';
import { blob, BLOOD, curve, disc, loft, noise, Paint, ring, Soup, tissue, tube, type Painter } from './stumps/kit';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Bone as it comes out of a body: ivory, with blood lying on it in patches and in every low place. */
const bone = (soak: number): Painter => (p, out) =>
  tissue.bone(out, 0.62 + 0.38 * noise(p.x * 60, p.y * 60, p.z * 60))
    .tint(new THREE.Color(0xc7ab82), 0.6)
    .stain(soak + 0.75 * Math.max(0, noise(p.x * 24 + 3, p.y * 18, p.z * 24)) - 0.06);
const BONE = bone(0.34);
const BONE_WET = bone(0.6);
const gristle: Painter = (p, out) => tissue.cartilage(out, 0.5 + 0.5 * noise(p.x * 40, p.y * 40, p.z * 40)).tint(BLOOD, 0.22).stain(0.3);
const shred: Painter = (p, out) => tissue.muscle(out, 0.3 + 0.5 * noise(p.x * 80, p.y * 40, p.z * 80)).blood(0.35, 0.3);
const cord: Painter = (p, out) => tissue.cord(out, 0.7 + 0.3 * noise(p.x * 60, p.y * 30, p.z * 60)).stain(0.28);
const hole: Painter = (_p, out) => tissue.lumen(out);

/** Where the hip joints are, either side (his right is -1): the thigh bones' own origins on the rig. */
export const PELVIS_HIP = { x: 0.1, y: -0.05, z: 0 } as const;
/** Where the spine leaves the sacrum, pelvis axes. */
export const SACRUM_TOP = { x: 0, y: 0.064, z: -0.052 } as const;
/** One vertebra with its disc, metres, and how many hang (the last with the cord trailing out of it). */
export const VERTEBRA_LENGTH = 0.043;
export const VERTEBRAE = 7;

/** A thick flat sheet of bone between two curves (an iliac wing): both faces, and a rounded rim all round. */
function sheet(s: Soup, lower: readonly THREE.Vector3[], upper: readonly THREE.Vector3[], bulge: THREE.Vector3, thick: number): void {
  const cols = 11, rows = 6;
  const a = curve(lower, cols - 1), b = curve(upper, cols - 1);
  const mid: THREE.Vector3[][] = [];
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j < cols; j++) {
      const u = j / (cols - 1);
      const p = new THREE.Vector3().lerpVectors(a[j]!, b[j]!, t);
      // Dished: the wing bows out in its middle and is flat at its edges.
      p.addScaledVector(bulge, Math.sin(Math.PI * t) * Math.sin(Math.PI * (0.12 + 0.76 * u)));
      row.push(p);
    }
    mid.push(row);
  }
  const normal = (i: number, j: number): THREE.Vector3 => {
    const du = new THREE.Vector3().subVectors(mid[i]![Math.min(cols - 1, j + 1)]!, mid[i]![Math.max(0, j - 1)]!);
    const dv = new THREE.Vector3().subVectors(mid[Math.min(rows - 1, i + 1)]![j]!, mid[Math.max(0, i - 1)]![j]!);
    const n = du.cross(dv).normalize();
    return n.dot(bulge) < 0 ? n.negate() : n;
  };
  // Thin in the middle of the wing, thick toward its edges, as the real one is.
  const half = (i: number, j: number): number => {
    const edge = Math.max(Math.abs(i / (rows - 1) - 0.5), Math.abs(j / (cols - 1) - 0.5)) * 2;
    return thick * (0.4 + 0.6 * edge * edge);
  };
  const outer = mid.map((row, i) => row.map((p, j) => p.clone().addScaledVector(normal(i, j), half(i, j))));
  const inner = mid.map((row, i) => row.map((p, j) => p.clone().addScaledVector(normal(i, j), -half(i, j))));
  // Which way round the faces go depends on which way the curves run: found from one face's own winding.
  const w = new THREE.Vector3().subVectors(outer[0]![1]!, outer[0]![0]!).cross(new THREE.Vector3().subVectors(outer[1]![0]!, outer[0]![0]!));
  const flip = w.dot(normal(0, 0)) < 0;
  loft(s, outer, BONE, { open: true, flip });
  loft(s, inner, BONE_WET, { open: true, flip: !flip });
  // The rim: a bead round all four edges closes the two faces.
  const rim = (path: THREE.Vector3[]): void => {
    tube(s, path, () => thick * 0.98, BONE, { sides: 6 });
  };
  rim(mid[0]!);
  rim(mid[rows - 1]!);
  rim(mid.map(r => r[0]!));
  rim(mid.map(r => r[cols - 1]!));
}

/** A rod of bone along a smooth curve, its radius from `r0` to `r1`. */
function strut(s: Soup, pts: readonly THREE.Vector3[], r0: number, r1: number, paint: Painter = BONE, sides = 6): void {
  const path = curve(pts, 7);
  tube(s, path, (_i, t) => r0 + (r1 - r0) * t, paint, { sides });
}

/** A lump: an ellipsoid at `at`, a little uneven. */
function lump(s: Soup, at: THREE.Vector3, rx: number, ry: number, rz: number, paint: Painter, rough = 0.08): void {
  blob(s, 8, 6, (dir, out) => {
    const k = 1 + rough * noise(dir.x * 3 + at.x * 50, dir.y * 3, dir.z * 3);
    out.set(at.x + dir.x * rx * k, at.y + dir.y * ry * k, at.z + dir.z * rz * k);
  }, paint);
}

/** A torn string of muscle or ligament hanging off the bone toward `+y` (down, with the pelvis hung by its leg). */
function strand(s: Soup, from: THREE.Vector3, length: number, r: number, seed: number, paint: Painter = shred): void {
  const pts = [from.clone()];
  for (let i = 1; i <= 3; i++) {
    const t = i / 3;
    pts.push(v(
      from.x + noise(seed + i, 2.1, 0.3) * length * 0.35 * t,
      from.y + length * t,
      from.z + noise(seed + i, 7.7, 1.9) * length * 0.35 * t,
    ));
  }
  tube(s, curve(pts, 5), (_i, t) => r * (1 - 0.8 * t) * (1 + 0.35 * noise(t * 7, seed, 0.5)), paint, { sides: 4, squash: 0.55 });
}

/**
 * The pelvis. `held` is the side whose leg stays on (+1 his left, -1 his right): its socket holds the ball of the thigh
 * bone. The other socket is empty, its ligaments torn: that leg went.
 */
export function pelvisSoup(held: 1 | -1): Soup {
  const s = new Soup();
  for (const side of [1, -1] as const) {
    const x = (k: number): number => side * k;
    // The wing of the hip bone: a dished fan from over the socket up to the crest.
    const crest = [v(x(0.113), 0.052, 0.07), v(x(0.139), 0.096, 0.044), v(x(0.144), 0.116, -0.002), v(x(0.108), 0.108, -0.048), v(x(0.044), 0.076, -0.07)];
    const base = [v(x(0.098), -0.012, 0.042), v(x(0.108), -0.018, 0.012), v(x(0.094), -0.016, -0.02), v(x(0.062), -0.002, -0.046), v(x(0.038), 0.026, -0.068)];
    sheet(s, base, crest, v(x(0.017), 0.002, -0.006), 0.0078);
    // The thick lip of the crest, and the knob at its front.
    strut(s, crest, 0.0116, 0.0116);
    lump(s, v(x(0.113), 0.052, 0.07), 0.012, 0.014, 0.012, BONE);
    lump(s, v(x(0.045), 0.076, -0.07), 0.012, 0.013, 0.011, BONE);
    // The heavy bar of bone over and behind the socket.
    strut(s, [v(x(0.098), -0.01, 0.036), v(x(0.1), -0.018, 0.004), v(x(0.074), -0.012, -0.034), v(x(0.046), 0.02, -0.064)], 0.017, 0.015);
    // The socket: a deep cup with a raised lip, facing out and down.
    const cup = v(x(0.092), -0.048, 0.004);
    const out = v(x(0.86), -0.42, 0.28).normalize();
    const lip = ring(cup.clone().addScaledVector(out, 0.008), out, v(0, 1, 0), 12, () => 0.029);
    tube(s, [...lip, lip[0]!], () => 0.0078, BONE, { sides: 6 });
    disc(s, 3, 12, (r, a, p) => {
      const u = v(0, 1, 0).addScaledVector(out, -out.y).normalize();
      const w = new THREE.Vector3().crossVectors(out, u);
      p.copy(cup).addScaledVector(u, Math.cos(a) * r * 0.029 * side).addScaledVector(w, Math.sin(a) * r * 0.029)
        .addScaledVector(out, -0.012 + 0.02 * r * r);
    }, side === held ? BONE : (p, o) => (p.distanceTo(cup) < 0.016 ? hole(p, o, 0, 0) : BONE_WET(p, o, 0, 0)));
    if (side === held) {
      // The ball of the thigh bone in it, and its neck running down into the leg.
      const joint = v(x(PELVIS_HIP.x), PELVIS_HIP.y, PELVIS_HIP.z);
      lump(s, joint, 0.025, 0.025, 0.025, bone(0.12), 0.03);
      // Long enough to cross to the torn thigh the pelvis stands off from.
      strut(s, [joint, v(x(0.134), -0.082, -0.002), v(x(0.112), -0.13, -0.002), v(x(0.092), -0.2, -0.002)], 0.017, 0.02);
    } else {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        strand(s, v(cup.x + out.x * 0.012, cup.y + Math.cos(a) * 0.022, cup.z + Math.sin(a) * 0.022), 0.05 + 0.035 * Math.abs(noise(i, 4.2, 9)), 0.0042, 11 + i, i % 2 ? shred : cord);
      }
    }
    // Front of the pelvis: the upper ramus to the middle, the lower one back down to the sitting bone, and the bone above
    // that up to the socket. Between them, the hole.
    strut(s, [v(x(0.086), -0.044, 0.032), v(x(0.056), -0.06, 0.068), v(x(0.014), -0.076, 0.075)], 0.0165, 0.013);
    lump(s, v(x(0.017), -0.087, 0.072), 0.0165, 0.023, 0.012, BONE);
    strut(s, [v(x(0.016), -0.1, 0.068), v(x(0.035), -0.122, 0.044), v(x(0.052), -0.14, 0.006)], 0.0115, 0.0145);
    lump(s, v(x(0.056), -0.137, -0.012), 0.021, 0.025, 0.027, BONE_WET, 0.14);
    strut(s, [v(x(0.056), -0.135, -0.016), v(x(0.07), -0.106, -0.022), v(x(0.086), -0.066, -0.014)], 0.021, 0.022);
    strut(s, [v(x(0.07), -0.07, -0.026), v(x(0.052), -0.068, -0.046)], 0.0085, 0.0022);
    // Meat the blow did not take.
    strand(s, v(x(0.14), 0.108, 0.02), 0.055, 0.006, 31 + side);
    strand(s, v(x(0.115), 0.1, -0.04), 0.04, 0.0048, 41 + side);
    strand(s, v(x(0.055), -0.128, -0.014), 0.045, 0.005, 51 + side);
  }
  // The join in front: gristle.
  lump(s, v(0, -0.086, 0.073), 0.0075, 0.017, 0.008, gristle, 0.02);
  // The sacrum: a curved wedge, wide at the top, with its two rows of holes, and the tail under it.
  const stations = [
    { y: 0.062, z: -0.052, w: 0.05, d: 0.019 }, { y: 0.036, z: -0.064, w: 0.047, d: 0.017 }, { y: 0.008, z: -0.074, w: 0.035, d: 0.0135 },
    { y: -0.022, z: -0.08, w: 0.023, d: 0.01 }, { y: -0.048, z: -0.077, w: 0.012, d: 0.007 },
  ];
  const rings = stations.map(k => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push(v(Math.cos(a) * k.w, k.y, k.z + Math.sin(a) * k.d));
    }
    return pts;
  });
  const ids = loft(s, rings, BONE, { flip: false });
  const cap = (i: number, up: boolean): void => {
    const k = stations[i]!;
    const c = s.add(v(0, k.y + (up ? 0.004 : -0.005), k.z), tissue.cartilage(new Paint(), 0.6).blood(0.4, 0.2));
    const loop = ids[i]!;
    for (let j = 0; j < loop.length; j++) {
      const n = (j + 1) % loop.length;
      if (up) s.tri(c, loop[n]!, loop[j]!);
      else s.tri(c, loop[j]!, loop[n]!);
    }
  };
  cap(0, true);
  cap(stations.length - 1, false);
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const y = 0.043 - 0.066 * t, z = -0.045 - 0.028 * Math.min(1, t * 1.5), w = 0.022 - 0.01 * t;
    for (const side of [1, -1]) lump(s, v(side * w, y, z + 0.0005 - 0.004 * t), 0.0058, 0.0058, 0.0032, hole, 0);
    // The ridge down its back.
    lump(s, v(0, y, z - 0.032 + 0.016 * t), 0.006, 0.01, 0.0075, BONE);
  }
  for (let i = 0; i < 3; i++) lump(s, v(0, -0.058 - i * 0.0125, -0.075 + i * 0.006), 0.009 - i * 0.002, 0.0072, 0.0058 - i * 0.001, BONE);
  strand(s, v(0.02, 0.055, -0.076), 0.07, 0.0065, 61);
  strand(s, v(-0.028, 0.045, -0.074), 0.05, 0.005, 67);
  strand(s, v(0.004, -0.07, -0.062), 0.04, 0.0038, 71, cord);
  return s;
}

/**
 * One lumbar vertebra with the disc above it. `tip` is the last of the length: its disc is torn and the cord and its nerves
 * hang on out of it.
 */
export function vertebraSoup(tip: boolean, seed: number): Soup {
  const s = new Soup();
  const h = 0.031;
  // The drum of the body: waisted, with flared plates.
  const rings: THREE.Vector3[][] = [];
  for (const [t, r] of [[0, 0.0218], [0.12, 0.0246], [0.45, 0.0206], [0.8, 0.0238], [1, 0.0212]] as const) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      pts.push(v(Math.cos(a) * r, t * h, 0.006 + Math.sin(a) * r * 0.78 * (Math.sin(a) < 0 ? 0.8 : 1)));
    }
    rings.push(pts);
  }
  const ids = loft(s, rings, BONE);
  for (const [i, up] of [[0, false], [rings.length - 1, true]] as const) {
    const c = s.add(v(0, up ? h : 0, 0.006), tissue.cartilage(new Paint(), 0.7).blood(0.3, 0.1));
    const loop = ids[i]!;
    for (let j = 0; j < loop.length; j++) {
      const n = (j + 1) % loop.length;
      if (up) s.tri(c, loop[n]!, loop[j]!);
      else s.tri(c, loop[j]!, loop[n]!);
    }
  }
  // The disc, standing a little proud.
  if (!tip) lump(s, v(0, h + 0.006, 0.006), 0.0215, 0.0068, 0.017, gristle, 0.04);
  else strand(s, v(0.008, h, 0.01), 0.03, 0.006, seed + 3, gristle);
  // The arch round the cord: two stalks back from the drum, the plates that meet behind, the spine of it and the two wings.
  for (const side of [1, -1]) {
    strut(s, [v(side * 0.013, 0.019, -0.006), v(side * 0.0135, 0.018, -0.022), v(0, 0.015, -0.032)], 0.0052, 0.0048, BONE, 5);
    strut(s, [v(side * 0.013, 0.019, -0.018), v(side * 0.031, 0.021, -0.024), v(side * 0.047, 0.024, -0.026)], 0.0055, 0.0032, BONE, 5);
  }
  tube(s, curve([v(0, 0.017, -0.03), v(0, 0.012, -0.046), v(0, 0.006, -0.06)], 4), (_i, t) => 0.0072 - 0.0022 * t, BONE, { sides: 5, squash: 0.62, side: v(1, 0, 0) });
  // The cord through the arch.
  tube(s, [v(0, -0.006, -0.016), v(0.001, 0.018, -0.0165), v(0, VERTEBRA_LENGTH + 0.004, -0.016)], () => 0.0068, cord, { sides: 6 });
  if (noise(seed, 0.7, 2.2) > -0.1 || tip) strand(s, v(0.021, 0.014, -0.004), 0.034, 0.0038, seed + 9);
  if (noise(seed, 5.1, 3.3) > 0) strand(s, v(-0.02, 0.012, -0.012), 0.028, 0.0034, seed + 17);
  if (tip) {
    // The cord trails out of the break, frayed into its roots.
    tube(s, curve([v(0, VERTEBRA_LENGTH, -0.016), v(0.006, 0.075, -0.012), v(-0.004, 0.104, -0.02), v(0.003, 0.13, -0.012)], 12),
      (_i, t) => 0.0062 * (1 - 0.55 * t), cord, { sides: 7 });
    for (let i = 0; i < 4; i++) {
      strand(s, v(0.002 * i - 0.003, 0.066 + i * 0.008, -0.015), 0.045 + 0.012 * i, 0.0021, seed + 23 + i, cord);
    }
    for (let i = 0; i < 3; i++) strand(s, v(-0.014 + i * 0.012, h, 0.012 - i * 0.008), 0.045 + 0.016 * i, 0.0055, seed + 37 + i);
  }
  return s;
}

/** Both halves of the model, for the tests and the budget. */
export function snapTriangles(): { pelvis: number; vertebrae: number } {
  let vertebrae = 0;
  for (let i = 0; i < VERTEBRAE; i++) vertebrae += vertebraSoup(i === VERTEBRAE - 1, i).triangles;
  return { pelvis: pelvisSoup(-1).triangles, vertebrae };
}
