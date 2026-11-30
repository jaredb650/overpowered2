/**
 * The clone vat of the Rendering Works: a 4.6 m glass column on a turned steel plinth, capped by a feed manifold.
 * Whole, it is backlit from its floor and a printed Contractor hangs in the fluid as a dark shape with two red lenses.
 * Shattered (`vat_breach`), the glass is a ring of teeth, the fluid is on the floor and whatever was inside has left.
 *
 * Origin on the floor at the centre. The front is +Z: the batch plate, and the side a shattered vat broke out of.
 */
import * as THREE from 'three';
import {
  TALLOW, Parts, cached, mesh, lathe, tube, rod, capsule, chamferBox, stud, seeded, tallowMaterials, glowMaterial,
  stencilDecal, layDecal,
} from './core';

export const CLONE_VAT = {
  height: 4.6,
  /** Foot ring radius: what a collider should cover. */
  footRadius: 1.16,
  glassRadius: 0.8,
  glassBottom: 0.66,
  glassTop: 3.52,
  /** Where the clone's feet hang, above the floor. */
  cloneFeet: 0.98,
} as const;

export interface CloneVatOpts {
  /** The glass is broken and the fluid spilled out of the front. */
  shattered?: boolean;
  /** A clone hangs inside. */
  hasSilhouette?: boolean;
  /** Last three digits of the batch stencil on the plate (`7712-041`). Left out, the plate reads `BATCH 7712`. */
  batch?: number;
}

export interface CloneVat {
  group: THREE.Group;
  /** The glass column (or its remains), for a hit test or a shatter effect. */
  glass: THREE.Mesh;
  /** The hanging clone's centre of mass, if there is one. */
  cloneSocket: THREE.Object3D;
  /** The top of the feed pipe, where a ceiling pipe run joins. */
  feedSocket: THREE.Object3D;
  /** 0 dark to 1 full. Only a whole vat is lit. */
  setBacklight(level: number): void;
  /** 0 dark to 1 full: the clone's two lenses. */
  setGoggles(level: number): void;
  dispose(): void;
}

const R = CLONE_VAT.glassRadius;
const Y0 = CLONE_VAT.glassBottom;
const Y1 = CLONE_VAT.glassTop;
const FLUID_TOP = 3.4;
/** Sides to every turned part of the vat. */
const SEG = 20;

/** The hung body. `limp` is the drained vat's: lower, arms straight down, nothing floating. */
function clone(b: Parts, limp: boolean): void {
  const f = limp ? 0.74 : CLONE_VAT.cloneFeet;
  const skin = limp ? '#48504e' : '#0c0f10';
  const suit = limp ? '#101216' : '#08090a';
  const y = (h: number) => f + h;
  // Trunk: turned, then flattened front to back.
  b.matte(lathe([0, 0.86, 0.14, 0.88, 0.18, 0.98, 0.16, 1.14, 0.2, 1.32, 0.235, 1.44, 0.16, 1.53, 0.06, 1.57, 0.055, 1.62], 8, { soft: true }),
    suit, { at: [0, f, 0], scale: [1, 1, 0.68] });
  // Head, bowed; the helmet shell is a second, slightly larger cap over the back of it.
  const bow = limp ? 0.55 : 0.2;
  b.matte(new THREE.SphereGeometry(0.115, 8, 6), suit, { at: [0, y(1.72), 0.02 + bow * 0.05], scale: [0.94, 1.12, 1.02], rot: [bow, 0, 0] });
  b.matte(new THREE.SphereGeometry(0.127, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.46), suit, { at: [0, y(1.735), 0.005 + bow * 0.05], scale: [0.96, 1.08, 1.08], rot: [bow - 0.35, 0, 0] });
  // Arms and legs. Floating, the elbows and knees are a little bent; drained, everything hangs.
  const side = (s: number) => {
    const elbow = limp ? [s * 0.27, y(1.17), 0.01] : [s * 0.32, y(1.19), -0.02 + s * 0.02];
    const wrist = limp ? [s * 0.275, y(0.9), 0.04] : [s * 0.31, y(0.95), 0.1 - s * 0.03];
    const hand = limp ? [s * 0.275, y(0.78), 0.05] : [s * 0.3, y(0.85), 0.15 - s * 0.03];
    b.matte(capsule([s * 0.235, y(1.45), 0], elbow, 0.062, 5), suit);
    b.matte(capsule(elbow, wrist, 0.05, 5), limp && s > 0 ? skin : suit);
    b.matte(capsule(wrist, hand, 0.042, 5), skin);
    const knee = limp ? [s * 0.1, y(0.47), 0.03] : [s * 0.115, y(0.5), 0.07 + s * 0.035];
    const ankle = limp ? [s * 0.095, y(0.07), 0] : [s * 0.1, y(0.09), -0.04 + s * 0.03];
    const toe = limp ? [s * 0.1, y(-0.1), 0.07] : [s * 0.105, y(-0.08), 0.06 + s * 0.03];
    b.matte(capsule([s * 0.1, y(0.9), 0], knee, 0.085, 5), suit);
    b.matte(capsule(knee, ankle, 0.064, 5), suit);
    b.matte(capsule(ankle, toe, 0.05, 5), suit);
  };
  side(1);
  side(-1);
  // The umbilical: from the cap, down behind the head, into the nape.
  b.matte(tube([0.1, 3.54, -0.2, 0.06, y(2.25), -0.26, 0, y(1.95), -0.2, 0, y(1.6), -0.09], 0.022, 4, 2), '#0a0c0d');
  if (!limp) {
    // Two lenses. The only warm thing behind the glass.
    for (const s of [-1, 1]) {
      b.glow(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 6), TALLOW.bureauRed, 2.4,
        { at: [s * 0.042, y(1.7), 0.158], rot: [Math.PI / 2 + bow, 0, 0], smooth: false }, 'goggles');
    }
  }
}

function plinthAndCap(b: Parts): void {
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid;
  // Foot ring, plinth wall, seat collar. Each a separate turn so the collar can be the worn, lighter metal.
  b.round(lathe([1.16, 0, 1.16, 0.07, 1.04, 0.07, 1.0, 0.13, 1.0, 0.42], SEG), S);
  b.round(lathe([1.0, 0.42, 0.95, 0.47, 0.95, 0.485], SEG), M);
  // A thin groove of cold light under the collar: where the backlight comes from.
  b.glow(lathe([0.945, 0.485, 0.945, 0.505], SEG), TALLOW.vatLight, 1.5);
  b.round(lathe([0.95, 0.505, 0.95, 0.56, 0.88, 0.62, 0.88, 0.69, 0.815, 0.69, 0.815, 0.662, 0, 0.662], SEG), E);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.13;
    b.steel(stud(0.034, 0.035, 4), E, { at: [Math.cos(a) * 1.1, 0.07, Math.sin(a) * 1.1] });
  }
  // Four stanchions clamp the column between plinth and cap, with two hoops round the glass.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    b.steel(chamferBox(0.07, 2.92, 0.1, 0.012), S, { at: [c * 0.875, 2.1, s * 0.875], rot: [0, -a, 0] });
    b.steel(chamferBox(0.13, 0.16, 0.16, 0.02), M, { at: [c * 0.88, 0.74, s * 0.88], rot: [0, -a, 0] });
    b.steel(new THREE.BoxGeometry(0.13, 0.16, 0.16), M, { at: [c * 0.88, 3.46, s * 0.88], rot: [0, -a, 0] });
  }
  for (const yy of [1.62, 2.62]) b.round(lathe([0.812, yy - 0.035, 0.842, yy - 0.035, 0.842, yy + 0.035, 0.812, yy + 0.035], SEG), M);
  // Cap: a ceiling inside, a heavy collar, a shallow cone up to the manifold boss, and the feed pipe.
  b.round(lathe([0, 3.52, 0.9, 3.52, 0.9, 3.66, 0.84, 3.72, 0.84, 3.84], SEG), E);
  b.round(lathe([0.84, 3.84, 0.56, 3.98, 0.3, 3.98, 0.22, 4.12, 0.22, 4.2], SEG), S);
  b.round(lathe([0.22, 4.2, 0.29, 4.2, 0.29, 4.27, 0.13, 4.27, 0.13, 4.6, 0, 4.6], 10), M);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.steel(stud(0.024, 0.03, 4), E, { at: [Math.cos(a) * 0.255, 4.27, Math.sin(a) * 0.255] });
  }
  // Manifold: a ring main round the boss, four spokes with a valve body each, four hoses down to the stanchions.
  b.round(new THREE.TorusGeometry(0.52, 0.055, 5, 16), M, { at: [0, 4.12, 0], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    b.round(rod([c * 0.2, 4.12, s * 0.2], [c * 0.48, 4.12, s * 0.48], 0.04, 5), S);
    b.steel(new THREE.BoxGeometry(0.13, 0.13, 0.11), E, { at: [c * 0.36, 4.12, s * 0.36], rot: [0, -a, 0] });
    const h = a + Math.PI / 4;
    const hc = Math.cos(h), hs = Math.sin(h);
    b.matte(tube([hc * 0.52, 4.12, hs * 0.52, hc * 0.74, 4.16, hs * 0.74, hc * 0.9, 4.02, hs * 0.9, hc * 0.87, 3.86, hs * 0.87], 0.03, 4, 2), TALLOW.rubber);
    b.round(lathe([0.045, 0, 0.045, 0.2], 6), E, { at: [hc * 0.87, 3.68, hs * 0.87] });
  }
  // One hand wheel and one gauge, off to the front-left: a place for the eye to stop.
  b.round(new THREE.TorusGeometry(0.11, 0.014, 3, 8), E, { at: [-0.36, 4.3, 0.36], rot: [Math.PI / 2, 0, 0] });
  b.round(rod([-0.36, 4.12, 0.36], [-0.36, 4.3, 0.36], 0.016, 5), S);
  b.steel(new THREE.BoxGeometry(0.2, 0.014, 0.02), E, { at: [-0.36, 4.3, 0.36], rot: [0, 0.6, 0] });
  b.steel(new THREE.BoxGeometry(0.2, 0.014, 0.02), E, { at: [-0.36, 4.3, 0.36], rot: [0, 0.6 + Math.PI / 2, 0] });
  b.round(lathe([0.07, 0, 0.07, 0.05, 0.058, 0.05], 10), S, { at: [0.3, 4.02, 0.5], rot: [1.15, 0, 0] });
  b.matte(lathe([0.058, 0.051, 0.001, 0.051], 10), '#8f979b', { at: [0.3, 4.02, 0.5], rot: [1.15, 0, 0], smooth: false });
  // Batch plate box on the plinth's front.
  b.steel(chamferBox(0.62, 0.2, 0.12, 0.015), M, { at: [0, 0.27, 0.99] });
}

function wholeVat(b: Parts): void {
  // The far inside wall of the fluid, facing in: seen through the near glass it is the light the clone hangs against.
  const wall = new THREE.CylinderGeometry(0.75, 0.75, FLUID_TOP - Y0, SEG, 3, true);
  wall.scale(-1, 1, 1);
  b.glow(wall, TALLOW.vatLight, 1, {
    at: [0, (FLUID_TOP + Y0) / 2, 0],
    grade: (p, c) => {
      // Clamped: a hair past the top would hand `pow` a negative and paint the vertex NaN, which the bloom then spreads.
      const t = Math.min(1, Math.max(0, (p.y - Y0) / (FLUID_TOP - Y0)));
      c.multiplyScalar(0.5 * Math.pow(1 - t, 1.3) + 0.1);
    },
  }, 'backlight');
  // The lit floor of the vat and the dim underside of the surface.
  b.glow(lathe([0.79, 0.668, 0, 0.668], SEG), TALLOW.vatLight, 0.85, { grade: (p, c) => c.multiplyScalar(0.55 + 0.45 * Math.hypot(p.x, p.z) / 0.75) }, 'backlight');
  b.glow(lathe([0, FLUID_TOP, 0.75, FLUID_TOP], SEG), TALLOW.vatLight, 0.1, {}, 'backlight');
  // The fluid between the clone and the eye.
  b.add('fluid', new THREE.CylinderGeometry(0.775, 0.775, FLUID_TOP - Y0, SEG, 1, true), '#0d1f22', { at: [0, (FLUID_TOP + Y0) / 2, 0], smooth: true });
  b.add('glass', new THREE.CylinderGeometry(R, R, Y1 - Y0, SEG, 1, true), TALLOW.glass, { at: [0, (Y1 + Y0) / 2, 0], smooth: true });
}

function shatteredVat(b: Parts): void {
  const rng = seeded(7712);
  const N = 22;
  const pos: number[] = [], nor: number[] = [];
  const put = (t: number, yy: number) => {
    pos.push(Math.cos(t) * R, yy, Math.sin(t) * R);
    nor.push(Math.cos(t), 0, Math.sin(t));
  };
  const fan = (pts: [number, number][]) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      put(pts[0]![0], pts[0]![1]); put(pts[i + 1]![0], pts[i + 1]![1]); put(pts[i]![0], pts[i]![1]);
    }
  };
  /** How much glass still stands at this angle: nothing at the front, most at the back. */
  const stand = (t: number) => {
    const front = (1 + Math.sin(t)) / 2;
    return Math.pow(1 - front, 1.3);
  };
  for (let j = 0; j < N; j++) {
    const t0 = (j / N) * Math.PI * 2, t1 = ((j + 1) / N) * Math.PI * 2, tm = t0 + (t1 - t0) * rng.range(0.25, 0.75);
    const k = stand(tm);
    // Teeth rising from the plinth.
    const hl = 0.04 + k * rng.range(0.2, 1.5), hr = 0.04 + k * rng.range(0.2, 1.5);
    const hp = Math.max(hl, hr) + 0.05 + k * rng.range(0.1, 1.1);
    fan([[t0, Y0], [t1, Y0], [t1, Y0 + hr], [tm, Y0 + hp], [t0, Y0 + hl]]);
    // Shorter ones still held by the cap, at the back only.
    if (k > 0.3) {
      const dl = k * rng.range(0.05, 0.5), dr = k * rng.range(0.05, 0.5), dp = Math.max(dl, dr) + k * rng.range(0.05, 0.6);
      fan([[t1, Y1], [t0, Y1], [t0, Y1 - dl], [tm, Y1 - dp], [t1, Y1 - dr]]);
    }
  }
  const teeth = new THREE.BufferGeometry();
  teeth.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  teeth.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  b.add('glass', teeth, TALLOW.glass, { smooth: true });
  // Panes on the floor in front, where they fell.
  for (let i = 0; i < 11; i++) {
    const a = Math.PI / 2 + rng.range(-1.0, 1.0), d = rng.range(1.25, 2.7);
    const w = rng.range(0.12, 0.42), l = rng.range(0.15, 0.6);
    const shard = new THREE.BufferGeometry();
    shard.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -w / 2, 0, -l / 2, w * rng.range(-0.2, 0.5), 0, l / 2, w / 2, 0, -l * rng.range(0.1, 0.5),
    ]), 3));
    b.add('glass', shard, TALLOW.glass, { at: [Math.cos(a) * d, 0.012 + i * 0.0015, Math.sin(a) * d], rot: [rng.range(-0.06, 0.06), rng.range(0, 6.28), rng.range(-0.06, 0.06)] });
  }
  // What ran out: a skin left on the vat floor, a sheet over the lip and down the plinth, a pool on the floor.
  b.wax(lathe([0.81, 0.668, 0, 0.668], 18), TALLOW.tallowDeep, { smooth: false });
  b.wax(lathe([1.175, 0.004, 1.172, 0.082, 1.05, 0.085, 1.012, 0.14, 1.012, 0.42, 0.962, 0.475, 0.962, 0.56, 0.892, 0.628, 0.892, 0.702, 0.8, 0.704], 9,
    { soft: true, from: Math.PI / 2 - 0.5, sweep: 1.0 }), TALLOW.tallow);
  const pool: number[] = [];
  const cx = 0, cz = 1.55, M = 26;
  const rim = (i: number): [number, number] => {
    const a = (i / M) * Math.PI * 2;
    const r = 1.05 + 0.34 * Math.sin(a * 2 + 0.6) + 0.2 * Math.sin(a * 3 + 2.1) + 0.12 * Math.sin(a * 5 + 4);
    return [cx + Math.cos(a) * r * 1.15, cz + Math.sin(a) * r * 0.9];
  };
  for (let i = 0; i < M; i++) {
    const [ax, az] = rim(i), [bx, bz] = rim(i + 1);
    const ix = cx + (ax - cx) * 0.8, iz = cz + (az - cz) * 0.8, jx = cx + (bx - cx) * 0.8, jz = cz + (bz - cz) * 0.8;
    pool.push(cx, 0.03, cz, jx, 0.026, jz, ix, 0.026, iz);
    pool.push(ix, 0.026, iz, jx, 0.026, jz, bx, 0.004, bz, ix, 0.026, iz, bx, 0.004, bz, ax, 0.004, az);
  }
  const poolGeo = new THREE.BufferGeometry();
  poolGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pool), 3));
  poolGeo.computeVertexNormals();
  b.wax(poolGeo, TALLOW.tallow, { smooth: true, grade: (p, c) => c.multiplyScalar(0.72 + 0.28 * Math.min(1, Math.hypot(p.x - cx, p.z - cz) / 1.2)) });
  // Runs down the plinth front that never reached the pool.
  for (const [x, top, len] of [[-0.34, 0.4, 0.2], [0.3, 0.38, 0.27], [0.47, 0.36, 0.13]] as const) {
    const z = Math.sqrt(1.02 * 1.02 - x * x);
    b.wax(capsule([x, top, z], [x, top - len, z + 0.004], 0.022, 5), TALLOW.tallow);
  }
}

export function createCloneVat(opts: CloneVatOpts = {}): CloneVat {
  const shattered = !!opts.shattered, sil = !!opts.hasSilhouette;
  const built = cached(`vat:${shattered ? 1 : 0}${sil ? 1 : 0}`, () => {
    const b = new Parts();
    plinthAndCap(b);
    if (shattered) shatteredVat(b);
    else wholeVat(b);
    if (sil) clone(b, shattered);
    return b;
  });
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = shattered ? 'tallow:vat:shattered' : 'tallow:vat';
  mesh(group, built, 'steel', m.steel);
  mesh(group, built, 'matte', m.matte);
  mesh(group, built, 'wax', m.wax);
  mesh(group, built, 'glow', m.glow);
  const backlight = mesh(group, built, 'backlight', m.glow);
  const goggles = mesh(group, built, 'goggles', m.glow);
  const fluid = mesh(group, built, 'fluid', m.fluid);
  if (fluid) fluid.renderOrder = 1;
  const glass = mesh(group, built, 'glass', m.glass)!;
  glass.renderOrder = 2;

  const plate = stencilDecal(opts.batch === undefined ? 'BATCH 7712' : `7712-${String(Math.abs(opts.batch) % 1000).padStart(3, '0')}`, 0.11, 0.52);
  group.add(layDecal(plate, [0, 0.27, 1.05], [0, 0, 1], [1, 0, 0]));

  const cloneSocket = new THREE.Object3D();
  cloneSocket.position.set(0, (shattered ? 0.74 : CLONE_VAT.cloneFeet) + 0.97, 0);
  const feedSocket = new THREE.Object3D();
  feedSocket.position.set(0, CLONE_VAT.height, 0);
  group.add(cloneSocket, feedSocket);

  const own: THREE.Material[] = [];
  /** The first time a copy is dimmed it takes its own material, so the row of vats beside it stays as it was. */
  const dim = (target: THREE.Mesh | null, level: number) => {
    if (!target) return;
    if (target.material === m.glow) own.push((target.material = glowMaterial()));
    (target.material as THREE.MeshBasicMaterial).color.setScalar(Math.max(0, level));
  };
  return {
    group, glass, cloneSocket, feedSocket,
    setBacklight: level => dim(backlight, level),
    setGoggles: level => dim(goggles, level),
    dispose: () => { for (const mat of own) mat.dispose(); },
  };
}
