/**
 * Custom partial-head stump built specifically for the `faceDent` execution's knee strike (`kneeStump`).
 * Never deformed live per frame — baked once into a `Soup` on the unit head and cached per `StumpFit`.
 *
 * Anatomy left after the knee explodes the front and top of his head:
 *  - Lower jaw (chin, lower lip rim, mandible, lower gums and broken/remaining teeth, and the tongue lolling on the jaw).
 *  - Back and base of the skull on the neck (occipital cup rising high behind the ears, front and top completely gone).
 *  - Ragged three-layer skull fracture rim (outer table, spongy red diploë, inner table) with torn-back bloody scalp.
 *  - Brain matter (folded pink cortex, sheared pale white matter, cerebellum, and pooled blood) resting inside the open bowl.
 *  - Heavy wet blood drips down the chin, cheeks, skull rim, and neck.
 *
 * Distinct from the generic `jaw` (no back skull/brain), `shell` (no lower jaw/brain), and `brainpan` (keeps face/brow).
 */
import * as THREE from 'three';
import { registerFarPropGeometry } from '../../characters/Character';
import { bakeSeenAttributes } from './far';
import {
  brain, edgeDown, headAt, headDrip, headGrid, headRing, hindbrain, HEAD_C, neckColumn, NECK_AXIS_Z, SCALP, scalp,
  scrap, skull, type HeadCut,
} from './head';
import {
  blob, clamp01, curve, disc, fan, fbm, loft, noise, Paint, ring, Soup, sstep, tissue, tube,
} from './kit';
import { stumpMaterial, stumpMaterialInfo, type StumpPatch } from './material';
import { NECK_R, pipe } from './neck';
import { NECK_Z, UNIT_HEAD, UNIT_NECK, type StumpFit } from './index';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _pt = new Paint();

const HEAD_Z = -0.004;

/**
 * Cut surface height (metres, unit head) for the knee stump:
 *  - Low across the front (+Z): ~0.030 m so the entire face and upper jaw are gone, leaving the lower jaw, teeth, and tongue open.
 *  - Sweeps steeply up behind the ears (|turn| > 1.2) to ~0.145 m at the back of the skull (-Z), forming an open rear cranial cup.
 */
export function kneeStumpEdgeY(p: THREE.Vector3): number {
  const turn = Math.atan2(p.x, p.z - HEAD_C.z);
  const back = sstep(0.65, 2.35, Math.abs(turn));
  // Slight organic asymmetry: left occipital edge slightly taller than right.
  const asym = 0.010 * Math.sin(turn - 0.35) * back;
  const jag = fbm(p.x * 22, p.y * 18, p.z * 22, 2) * 0.011 + noise(turn * 7.5, 2.1, 0.6) * 0.004;
  return 0.030 + 0.114 * back + asym + jag;
}

function addLowerTooth(
  s: Soup, base: THREE.Vector3, along: THREE.Vector3,
  w: number, d: number, h: number, stub: boolean, seed: number,
): void {
  const up = v3(0, 1, 0);
  const across = new THREE.Vector3().crossVectors(up, along).normalize();
  const sides = 6;
  const loop = (y: number, sw: number, sd: number) => {
    const out: THREE.Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      out.push(v3(0, 0, 0).copy(base).addScaledVector(up, y)
        .addScaledVector(along, c * w * sw * 0.5)
        .addScaledVector(across, -sn * d * sd * 0.5));
    }
    return out;
  };
  const rings = stub
    ? [loop(-h * 0.22, 0.86, 0.86), loop(h * 0.22, 1.0, 0.94), loop(h * 0.44, 0.82, 0.76)]
    : [loop(-h * 0.22, 0.85, 0.85), loop(h * 0.42, 1.0, 0.98), loop(h * 0.88, 0.94, 0.46), loop(h, 0.86, 0.22)];
  const ids = loft(s, rings, (p, out, i) =>
    tissue.tooth(out, 0.84 + 0.16 * noise(p.x * 290 + seed, p.y * 290, p.z * 290))
      .stain((i === 0 ? 0.76 : 0.30) + 0.38 * noise(p.x * 130 + seed, p.y * 95, p.z * 130)),
  );
  const last = rings[rings.length - 1]!;
  const c = v3(0, 0, 0);
  for (const p of last) c.add(p);
  c.multiplyScalar(1 / last.length).addScaledVector(up, h * 0.04);
  fan(s, ids[ids.length - 1]!, c, stub ? tissue.sponge(_pt, 0.5).blood(0.42) : tissue.tooth(_pt, 0.82).stain(0.42));
}

const LOWER_ARCH: readonly (readonly [number, number, number, number, number])[] = [
  [0.005, 0.083, 0.0064, 0.0058, 0.0095],
  [0.014, 0.080, 0.0068, 0.0060, 0.0092],
  [0.0225, 0.074, 0.0074, 0.0072, 0.0102],
  [0.0295, 0.066, 0.0078, 0.0080, 0.0080],
  [0.0350, 0.056, 0.0084, 0.0084, 0.0076],
  [0.0395, 0.045, 0.0102, 0.0096, 0.0072],
];

/** Builds the unit-head `Soup` for the custom knee-strike partial-head stump. */
export function buildKneeStumpSoup(): Soup {
  const s = new Soup();
  const g = headGrid(30, 20);
  const cut: HeadCut = {
    keep: p => kneeStumpEdgeY(p) - p.y,
    retract: p => {
      const turn = Math.atan2(p.x, p.z - HEAD_C.z);
      // Keep the front lower lip intact while tearing scalp back along the ragged occipital skull rim.
      const back = sstep(0.6, 1.5, Math.abs(turn));
      return back * (0.0075 + 0.005 * noise(p.x * 38, p.y * 38, p.z * 38));
    },
    inside: true,
    stain: (p, k) => Math.max(
      sstep(0.045, 0.003, k),
      0.88 * sstep(0.11, 0.012, k) * (0.55 + 0.45 * noise(p.x * 13, 2.4, p.z * 13)),
    ),
  };

  // 1. Torn scalp / lower jaw skin shell + ragged 3-layer broken occipital & base skull wall.
  scalp(s, g, cut);
  skull(s, g, {
    keep: p => {
      const turn = Math.atan2(p.x, p.z - HEAD_C.z);
      // Skull wall exists across the back and sides (base + occipital bowl), stopping at the front jaw opening.
      const jawOpen = sstep(0.85, 0.35, Math.abs(turn)) * 0.04;
      return kneeStumpEdgeY(p) - jawOpen - p.y;
    },
    retract: cut.retract,
  }, { floor: 0.046, jag: 0.0044 });

  // 2. Floor of the lower jaw / mouth cavity: glossy dark blood pool over muscle wall.
  const q = v3(0, 0, 0);
  const floorY = 0.009;
  const rim = disc(s, 4, 24, (t, a, out) => {
    headRing(floorY, Math.PI / 2 + a, SCALP - 0.001, q);
    let dx = q.x, dz = q.z - NECK_AXIS_Z;
    const r = Math.hypot(dx, dz), least = NECK_R + 0.003;
    if (r < least) { dx = Math.cos(a) * least; dz = -Math.sin(a) * least; }
    out.set(dx * t, floorY + 0.003 * t ** 3 + fbm(dx * t * 50, 1.3, dz * t * 50, 2) * 0.0014, NECK_AXIS_Z + dz * t);
  }, (p, out) => tissue.pool(out, 0.72 + 0.28 * noise(p.x * 75, 2.7, p.z * 75)));
  const wall = rim.map(id => { s.point(id, q); return s.add(q, tissue.muscle(_pt, 0.28).blood(0.55, 0.65)); });
  const foot = rim.map(id => { s.point(id, q); q.y -= 0.022; return s.add(q, tissue.muscle(_pt, 0.22).blood(0.45, 0.6)); });
  foot.forEach((id, j) => { const k = (j + 1) % foot.length; s.quad(id, foot[k]!, wall[k]!, wall[j]!); });

  // 3. Lower gum & teeth on the surviving lower jaw (with knocked-out front teeth & broken stubs from the knee).
  const toothY = 0.022;
  const gumPts: THREE.Vector3[] = [];
  for (let i = LOWER_ARCH.length - 1; i >= 0; i--) gumPts.push(v3(-LOWER_ARCH[i]![0], toothY - 0.0035, LOWER_ARCH[i]![1]));
  for (let i = 0; i < LOWER_ARCH.length; i++) gumPts.push(v3(LOWER_ARCH[i]![0], toothY - 0.0035, LOWER_ARCH[i]![1]));
  tube(s, curve(gumPts, 20), i => 0.005 + 0.0008 * noise(i * 1.9, 3.1, 0.7),
    (p, out) => tissue.gum(out, 0.3 + 0.6 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.35 + 0.4 * Math.max(0, noise(p.x * 70, 2, p.z * 70)), 0.4),
    { sides: 6, side: v3(0, 1, 0) });

  for (const side of [-1, 1] as const) {
    for (let i = 0; i < LOWER_ARCH.length; i++) {
      // Knock out two front/side teeth and break two into jagged stubs.
      if ((side === 1 && i === 0) || (side === -1 && i === 2)) continue;
      const stub = (side === -1 && i === 0) || (side === 1 && i === 3);
      const [x, z, w, d, h] = LOWER_ARCH[i]!;
      const prev = LOWER_ARCH[Math.max(0, i - 1)]!;
      const next = LOWER_ARCH[Math.min(LOWER_ARCH.length - 1, i + 1)]!;
      const along = v3((next[0] - prev[0]) * side, 0, next[1] - prev[1]).normalize();
      if (i === 0) along.set(side, 0, -0.15).normalize();
      if (side < 0) along.negate();
      addLowerTooth(s, v3(x * side, toothY, z), along, w * 1.2, d * 1.15, h * 1.25, stub, i * 6.3 + side * 2);
    }
  }

  // 4. Broad wet grooved tongue lying on the lower jaw, lolled slightly over the right teeth.
  blob(s, 16, 11, (d, out) => {
    const tip = sstep(0.18, 1, d.z);
    const root = sstep(-0.3, -1, d.z);
    out.set(d.x * 0.023 * (1 - 0.34 * tip), 0.025 + d.y * 0.0105 * (1 - 0.38 * tip), 0.038 + d.z * 0.043);
    if (d.y > 0) out.y -= 0.003 * Math.exp(-((out.x / 0.0048) ** 2)) * (1 - tip);
    out.x -= 0.011 * tip ** 1.4 + 0.002;
    out.y += 0.0045 * tip ** 2 - 0.020 * root ** 1.5;
    out.z += 0.005 * tip;
  }, (p, out) =>
    tissue.tongue(out, 0.45 + 0.4 * noise(p.x * 160, p.y * 160, p.z * 160))
      .blood(0.22 + 0.42 * Math.max(0, noise(p.x * 50, p.y * 50, p.z * 50)) + 0.45 * sstep(0.008, -0.016, p.z), 0.6),
  );

  // 5. Open throat behind the tongue.
  pipe(s, v3(0, -0.02, -0.008), v3(0, 0.016, -0.006), 0.013, 0.0095,
    (p, out) => tissue.tongue(out, 0.32 + 0.28 * noise(p.x * 200, p.y * 60, p.z * 200)).blood(0.42, 0.6),
    (_p, out, t) => tissue.gum(out, 0.58 - 0.3 * t).blood(0.28 + t * 0.5, 0.6),
    { sides: 10, squash: 0.72, depth: 0.018, lean: 0.22 });

  // 6. Brain matter sitting inside the open occipital/base bowl: sheared diagonally from front-low to back-high,
  // with folded cortex tucked in the back and wet pale white matter + blood pool on the scooped front-facing cut.
  const cutNormal = v3(0, 0.52, 0.854).normalize();
  const cutOrigin = v3(0, 0.090, -0.022);
  const poolY = 0.068;
  brain(s, p => {
    // Keep brain strictly tucked inside the back skull bowl and below the ragged rear rim.
    const plane = (p.x - cutOrigin.x) * cutNormal.x + (p.y - cutOrigin.y) * cutNormal.y + (p.z - cutOrigin.z) * cutNormal.z;
    const ripple = fbm(p.x * 55, p.y * 55, p.z * 55, 2) * 0.005;
    let cut = 0;
    if (plane > ripple) {
      p.addScaledVector(cutNormal, -(plane - ripple));
      cut = 1;
    }
    const maxY = 0.132 + 0.008 * noise(p.x * 40, 1.2, p.z * 40);
    if (p.y > maxY) {
      p.y = maxY;
      cut = 1;
    }
    // Lower the brain slightly into the skull base bowl so it sits clearly on the base of the skull.
    p.y -= 0.014;
    p.z -= 0.008;
    return cut;
  }, {
    nu: 24,
    nv: 16,
    blood: p => clamp01(sstep(poolY + 0.012, poolY - 0.006, p.y) * 1.15 + 0.25 * sstep(-0.04, 0.01, p.z)),
  });

  // Cerebellum nestled at the base of the occipital cup.
  hindbrain(s, p => {
    const over = p.z - (-0.026);
    if (over > 0) { p.z -= over * 0.85; return 1; }
    return 0;
  });

  // 7. Jagged broken jawbone uprights (ramus) on both sides bridging up toward the shattered temporal base.
  for (const [side, topY] of [[1, 0.056], [-1, 0.048]] as const) {
    const path = curve([v3(side * 0.052, -0.004, 0.016), v3(side * 0.056, 0.022, 0.004), v3(side * 0.058, topY, -0.008)], 5);
    const ids = tube(s, path, i => 0.0096 - i * 0.0005,
      (p, out, i) => tissue.bone(out, 0.78 + 0.22 * noise(p.x * 120, p.y * 120, p.z * 120)).stain(0.28 + 0.35 * noise(p.x * 50, p.y * 50, p.z * 50) + (i < 2 ? 0.45 : 0)),
      { sides: 6, squash: 0.44, side: v3(0, 0, 1), start: 'open', end: 'open' });
    const top = path[path.length - 1]!;
    const jag = ids[ids.length - 1]!.map((id, j) => {
      s.point(id, q);
      q.y += 0.003 + 0.005 * Math.abs(noise(j * 2.7, side, 1.5));
      return s.add(q, tissue.bone(_pt, 0.9).stain(0.32));
    });
    ids[ids.length - 1]!.forEach((id, j) => { const k = (j + 1) % jag.length; s.quad(id, ids[ids.length - 1]![k]!, jag[k]!, jag[j]!); });
    fan(s, jag, v3(top.x, top.y - 0.001, top.z), tissue.sponge(_pt, 0.5).blood(0.4, 0.4));
  }

  // 8. Hanging torn flesh/scalp scraps from the shattered temporal & occipital rims.
  for (const [turn, len, w] of [[1.35, 0.036, 0.007], [-1.45, 0.034, 0.0065], [2.4, 0.030, 0.006]] as const) {
    const d0 = edgeDown(cut, turn);
    const a = headAt(v3(Math.sin(d0) * Math.sin(turn), Math.cos(d0), Math.sin(d0) * Math.cos(turn)), -0.001, v3(0, 0, 0));
    const d1 = d0 + len / 0.1;
    const b = headAt(v3(Math.sin(d1) * Math.sin(turn + 0.1), Math.cos(d1), Math.sin(d1) * Math.cos(turn + 0.1)), -0.004, v3(0, 0, 0));
    scrap(s, a, b, w, (p, out) => tissue.muscle(out, 0.38 + 0.3 * noise(p.x * 150, p.y * 150, p.z * 150)).blood(0.55, 0.7), 0.12);
  }

  // 9. Wet blood drips running down the jaw, sides, and back of the skull.
  for (const [turn, len, w] of [
    [0.08, 0.035, 0.007],
    [-0.35, 0.032, 0.0065],
    [0.95, 0.055, 0.007],
    [-1.05, 0.052, 0.0065],
    [2.1, 0.070, 0.007],
    [-2.25, 0.068, 0.0065],
    [3.05, 0.060, 0.006],
  ] as const) {
    const d0 = edgeDown(cut, turn);
    headDrip(s, turn, d0 - 0.015, d0 + len / 0.1, w, { thick: 0.0022 });
  }

  // 10. Neck column soaked all round, heaviest in front under the open jaw/bowl.
  neckColumn(s, p => {
    const a = Math.atan2(p.x, p.z - NECK_AXIS_Z);
    const side = 0.55 + 0.45 * Math.cos(a);
    const streak = 0.55 + 0.45 * noise(a * 3.8, 1.5, 0.5);
    return clamp01(side ** 1.2 * streak * sstep(-0.12, 0.02, p.y) * 1.1);
  }, { top: 0.01 });

  return s;
}

/** Compact ~120-triangle far-batch proxy for settled corpses wearing the knee stump. */
function buildFarKneeStumpSoup(): Soup {
  const s = new Soup();
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const y = -0.115 + 0.135 * t;
    const r = NECK_R * (1.02 - 0.05 * t);
    rings.push(ring(v3(0, y, NECK_AXIS_Z), v3(0, 1, 0), v3(1, 0, 0), 10, () => r));
  }
  loft(s, rings, (p, out) => tissue.neck(out).stain(sstep(-0.08, 0.02, p.y) * 0.8));
  blob(s, 10, 6, (d, out) => {
    headAt(d, 0.003, out);
    const cap = kneeStumpEdgeY(out);
    if (out.y > cap) out.y = cap;
  }, (p, out) => {
    const cap = kneeStumpEdgeY(p);
    if (p.y > cap - 0.008) {
      return p.z < 0.01 ? tissue.brain(out, 0.55).blood(0.55, 0.5) : tissue.muscle(out, 0.45).blood(0.65, 0.6);
    }
    return tissue.head(out).stain(sstep(0.0, 0.08, p.y) * 0.85);
  });
  return s;
}

function makeWarp(fit: Pick<StumpFit, 'neck' | 'head'>): (p: THREE.Vector3) => void {
  const nx = fit.neck[0] / UNIT_NECK, nz = fit.neck[1] / UNIT_NECK;
  const hx = fit.head[0] / UNIT_HEAD[0], hy = fit.head[1] / UNIT_HEAD[1], hz = fit.head[2] / UNIT_HEAD[2];
  return p => {
    const w = 1 - sstep(0, 0.05, p.y);
    const x = p.x * (hx + (nx - hx) * w);
    const zn = (p.z - NECK_Z) * nz + NECK_Z;
    const zh = (p.z - HEAD_Z) * hz + HEAD_Z;
    p.set(x, p.y > 0 ? p.y * hy : p.y, zh + (zn - zh) * w);
  };
}

let stumpSoupCache: Soup | null = null;
let farSoupCache: Soup | null = null;
const stumpSoup = (): Soup => (stumpSoupCache ??= buildKneeStumpSoup());
const farSoup = (): Soup => (farSoupCache ??= buildFarKneeStumpSoup());

const stumpGeos = new Map<string, THREE.BufferGeometry>();
const farGeos = new Map<string, THREE.BufferGeometry>();
const geoMeta = new WeakMap<THREE.BufferGeometry, Pick<StumpFit, 'neck' | 'head'>>();

/** Triangle count of the prebuilt knee-stump mesh. */
export const kneeStumpTriangles = (): number => stumpSoup().triangles;

/** Cached warped BufferGeometry for the knee stump. Built once per fit. */
export function kneeStumpGeometry(fit: Pick<StumpFit, 'neck' | 'head'>): THREE.BufferGeometry {
  const key = `${fit.neck.join(',')}|${fit.head.join(',')}`;
  let g = stumpGeos.get(key);
  if (g) return g;
  g = stumpSoup().geometry(makeWarp(fit));
  g.name = 'stump:kneeStump';
  stumpGeos.set(key, g);
  geoMeta.set(g, { neck: fit.neck, head: fit.head });
  return g;
}

/** Compact far-batch geometry for the knee stump. */
export function kneeStumpFarGeometry(
  fit: Pick<StumpFit, 'neck' | 'head' | 'neckColor' | 'headColor' | 'look'>,
  charred = false,
): THREE.BufferGeometry {
  const neckCol = new THREE.Color(fit.neckColor);
  const headCol = new THREE.Color(fit.headColor);
  const look = fit.look ?? 'fresh';
  const key = `${fit.neck.join(',')}|${fit.head.join(',')}|${neckCol.getHexString()}|${headCol.getHexString()}|${look}|${charred ? 1 : 0}`;
  let g = farGeos.get(key);
  if (g) return g;
  const s = farSoup();
  g = s.geometry(makeWarp(fit));
  const { aColor, aMat } = bakeSeenAttributes(s, neckCol, headCol, look, charred);
  g.setAttribute('aColor', aColor);
  g.setAttribute('aMat', aMat);
  g.name = 'stumpFar:kneeStump';
  farGeos.set(key, g);
  return g;
}

registerFarPropGeometry(mesh => {
  const gMeta = geoMeta.get(mesh.geometry);
  if (!gMeta) return null;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const mMeta = mat ? stumpMaterialInfo(mat) : undefined;
  if (!mMeta) return null;
  return kneeStumpFarGeometry({
    ...gMeta,
    neckColor: mMeta.neck,
    headColor: mMeta.head,
    look: mMeta.look,
  }, mMeta.charred);
});

/** Builds a ready-to-mount knee stump mesh for `char.standIn(HB.head, mesh, true)`. */
export function buildKneeStump(fit: StumpFit, patch?: StumpPatch): THREE.Mesh {
  const mesh = new THREE.Mesh(
    kneeStumpGeometry(fit),
    stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look }, patch),
  );
  mesh.name = 'stump:kneeStump';
  mesh.scale.setScalar(fit.scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
