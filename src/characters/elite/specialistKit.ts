/**
 * The small add-ons that tell an Elite specialist from the unit he is built on (docs/notes/elite-specialists.md). Code-built:
 * no baked model, nothing added to the model budget. Same blacks, bevels and thin red lines as the rest of the Elite kit.
 *
 * Each role is told apart by outline: the Preacher's two round speaker horns and banner, the Strike Director's tall relay
 * mast, the gun crew's gun and folded tripod on their backs, the Panoptic's three-lens bar over a bare head, the Twins'
 * lit spine and neck. Pieces are one a bone (anything crossing a joint is two), hung until the body is reset.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import { HumanoidBone as B } from '../rig';
import { block, ELITE_TONES as T, Parts, profile, type ElitePiece } from './geometry';
import { eliteLook, pieceMesh } from './kit';

export type SpecialistRole = 'preacher' | 'director' | 'gunner' | 'loader' | 'panoptic' | 'twin';

export interface SpecialistBeam {
  /** The designator's mouth, on his head. */
  emitter: THREE.Object3D;
  /** The beam, in world space, with its dot at the far end. */
  group: THREE.Group;
  shaft: THREE.Mesh;
  dot: THREE.Mesh;
  /** The ring on the floor round whoever he has locked. In world space. */
  ring: THREE.Mesh;
}

export interface SpecialistEye {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Sprite;
}

export interface SpecialistKit {
  role: SpecialistRole;
  /** Its own pulsing red, so one man's lights can flare without the others'. */
  glow: THREE.MeshBasicMaterial;
  /** What he wears, by bone, in the order it is hung. */
  readonly hung: { bone: number; object: THREE.Object3D }[];
  /** The gun crew's load: hidden once the gun is up. */
  carried: THREE.Object3D | null;
  beam: SpecialistBeam | null;
  eye: SpecialistEye | null;
}

const kits = new WeakMap<object, Map<SpecialistRole, SpecialistKit>>();
const dressed = new WeakMap<object, SpecialistKit>();

/** The specialist kit this body wears now, if any. */
export function specialistKitOf(char: CharacterInstance | null | undefined): SpecialistKit | null {
  if (!char) return null;
  const k = dressed.get(char);
  return k && k.hung[0]?.object.parent ? k : null;
}

const RED = [3.4, 0.14, 0.08] as const;

/** Sets how hard his own lights burn: 0 out, 1 as the rest of the faction's, higher flaring. */
export function setSpecialistGlow(kit: SpecialistKit, level: number): void {
  const k = Math.max(0, level);
  kit.glow.color.setRGB(RED[0] * k + 0.02, RED[1] * k + 0.015, RED[2] * k + 0.015);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------------------------------------------------------

let plain: THREE.Material | null = null;
/** The faction's matte black, or a stand-in where there is no renderer (tests). */
function mesh(ctx: Ctx | null, piece: ElitePiece, name: string, glow: THREE.MeshBasicMaterial): THREE.Mesh {
  const stand = !ctx?.render?.materials;
  const material = stand ? (plain ??= new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })) : undefined;
  const m = pieceMesh(ctx as Ctx, { solid: piece.solid, glow: null }, name, material);
  if (piece.glow) {
    const g = new THREE.Mesh(piece.glow, glow);
    g.name = `${name}Glow`;
    g.userData.dropWith = true;
    m.add(g);
  }
  return m;
}

/** A lit disc or ring facing +Z, added to a piece's glow. */
class Glow {
  private readonly list: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, at: readonly [number, number, number], rot: readonly [number, number, number] = [0, 0, 0]): this {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)));
    n.translate(at[0], at[1], at[2]);
    this.list.push(n);
    return this;
  }

  on(ctx: Ctx | null, parts: Parts, name: string, material: THREE.MeshBasicMaterial): THREE.Mesh {
    const piece = parts.done();
    const m = mesh(ctx, { solid: piece.solid, glow: null }, name, material);
    const pieces = piece.glow ? [piece.glow, ...this.list] : this.list;
    for (let i = 0; i < pieces.length; i++) {
      const g = new THREE.Mesh(pieces[i]!, material);
      g.name = `${name}Glow`;
      g.userData.dropWith = true;
      m.add(g);
    }
    return m;
  }
}

const disc = (r: number, depth = 0.006, sides = 12): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, depth, sides).rotateX(Math.PI / 2);
const ring = (r: number, tube: number, sides = 18): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, 6, sides);
const rod = (a: readonly [number, number, number], b: readonly [number, number, number], r: number, sides = 6): THREE.BufferGeometry => {
  const from = new THREE.Vector3(...a);
  const along = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(r, r, along.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()));
  const mid = from.addScaledVector(along, 0.5);
  return g.translate(mid.x, mid.y, mid.z);
};
const tube = (points: readonly (readonly [number, number, number])[], r: number): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 16, r, 6);

const ZERO: [number, number, number] = [0, 0, 0];

/** Where the front of this body's chest plate stands, from the chest bone. */
function chestFront(char: CharacterInstance): { y: number; z: number } {
  const front = eliteLook(char)?.plates.get('front');
  return front ? { y: front.offset[1], z: front.offset[2] } : { y: 0.14, z: 0.16 };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The five
// ---------------------------------------------------------------------------------------------------------------------------

type Hang = (bone: number, object: THREE.Object3D) => THREE.Object3D;

/** Two round speaker horns on stalks beside his head, a doctrine banner over it, a vox on the chest and a jaw amp. */
function preacher(ctx: Ctx | null, char: CharacterInstance, glow: THREE.MeshBasicMaterial, hang: Hang): void {
  const horns = new Parts();
  const lit = new Glow();
  horns.plate(block(0.22, 0.09, 0.07), [0, 0.2, -0.27]);
  horns.line(0.14, 0.012, [0, 0.2, -0.308]);
  for (const s of [1, -1] as const) {
    horns.add(rod([s * 0.08, 0.2, -0.27], [s * 0.31, 0.46, -0.21], 0.024), T.rib, T.edge, ZERO);
    // The bell: a driver can, a long flared throat and a rolled steel lip, mouth forward and well out to the side.
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, s * 0.62, 0));
    const throat = new THREE.Vector3(s * 0.33, 0.49, -0.2);
    const along = (d: number): [number, number, number] => {
      const p = new THREE.Vector3(0, 0, d).applyQuaternion(turn).add(throat);
      return [p.x, p.y, p.z];
    };
    const flare = [[0.032, 0], [0.036, 0.07], [0.05, 0.15], [0.078, 0.215], [0.118, 0.262], [0.134, 0.272]].map(([r, y]) => new THREE.Vector2(r!, y!));
    horns.add(new THREE.LatheGeometry(flare, 16).rotateX(Math.PI / 2).applyQuaternion(turn), T.body, T.edge, along(0));
    horns.add(new THREE.CylinderGeometry(0.058, 0.05, 0.09, 10).rotateX(Math.PI / 2).applyQuaternion(turn), T.rib, T.edge, along(-0.02));
    horns.add(ring(0.134, 0.012, 20).applyQuaternion(turn), T.bolt, T.bolt, along(0.272));
    // Two bars across the mouth, and a red core deep in the throat.
    for (const roll of [0.5, -0.5]) horns.add(block(0.258, 0.016, 0.012, 0.004).rotateZ(roll).applyQuaternion(turn), T.rib, T.edge, along(0.262));
    lit.add(disc(0.034).applyQuaternion(turn), along(0.13));
    lit.add(new THREE.BoxGeometry(0.012, 0.012, 0.1).applyQuaternion(turn), [along(0.12)[0], along(0.12)[1] + 0.052, along(0.12)[2]]);
  }
  // The banner, above and behind his head (clear of the Rifleman body's own mast and block): two stacked chevrons.
  horns.add(rod([0, 0.2, -0.29], [0, 1.13, -0.29], 0.014), T.bolt, T.bolt, ZERO);
  horns.add(block(0.34, 0.03, 0.03), T.rib, T.edge, [0, 1.1, -0.29]);
  horns.add(profile([[-0.13, 0.2], [0.13, 0.2], [0.13, -0.16], [0.07, -0.2], [0, -0.13], [-0.07, -0.2], [-0.13, -0.16]], 0.012, 0.004), T.cloth, T.rib, [0, 0.88, -0.282]);
  for (const z of [-0.274, -0.29]) {
    for (const y of [0.98, 0.9]) {
      for (const s of [1, -1]) lit.add(new THREE.BoxGeometry(0.105, 0.022, 0.004), [s * 0.042, y, z], [0, 0, s * 0.62]);
    }
    lit.add(new THREE.BoxGeometry(0.09, 0.016, 0.004), [0, 0.79, z]);
  }
  for (const s of [1, -1]) horns.bolt([s * 0.15, 1.1, -0.273], 0.011);
  hang(B.chest, lit.on(ctx, horns, 'preacherHorns', glow));

  const front = chestFront(char);
  const vox = new Parts();
  const slats = new Glow();
  vox.plate(profile([[-0.11, -0.05], [-0.07, -0.085], [0.07, -0.085], [0.11, -0.05], [0.11, 0.05], [0.07, 0.085], [-0.07, 0.085], [-0.11, 0.05]], 0.05, 0.012), [0, 0, 0]);
  for (let i = 0; i < 4; i++) slats.add(new THREE.BoxGeometry(0.15 - Math.abs(i - 1.5) * 0.02, 0.016, 0.006), [0, 0.048 - i * 0.032, 0.027]);
  for (const s of [1, -1]) {
    vox.bolt([s * 0.09, 0.05, 0.028], 0.011);
    vox.bolt([s * 0.09, -0.05, 0.028], 0.011);
    vox.add(tube([[s * 0.07, 0.08, 0.0], [s * 0.1, 0.15, -0.015], [s * 0.07, 0.2, -0.07]], 0.014), T.rubber, T.rubber, ZERO);
  }
  const box = slats.on(ctx, vox, 'preacherVox', glow);
  box.position.set(0, front.y - 0.07, front.z + 0.045);
  hang(B.chest, box);

  const jaw = new Parts();
  const teeth = new Glow();
  jaw.plate(profile([[-0.07, 0.022], [0.07, 0.022], [0.058, -0.028], [0.026, -0.045], [-0.026, -0.045], [-0.058, -0.028]], 0.045, 0.01), [0, 0.012, 0.128]);
  for (let i = -1; i <= 1; i++) teeth.add(new THREE.BoxGeometry(0.01, 0.034, 0.004), [i * 0.026, 0.004, 0.153]);
  for (const s of [1, -1]) jaw.add(new THREE.CylinderGeometry(0.019, 0.019, 0.06, 8).rotateZ(Math.PI / 2), T.rib, T.edge, [s * 0.088, 0.02, 0.095]);
  hang(B.head, teeth.on(ctx, jaw, 'preacherJaw', glow));
}

/** A relay mast taller than two men's heads with a dish, and a designator grafted over the right eye. */
function director(ctx: Ctx | null, glow: THREE.MeshBasicMaterial, hang: Hang): SpecialistBeam {
  const mast = new Parts();
  const lit = new Glow();
  mast.plate(block(0.16, 0.2, 0.09), [0.1, 0.14, -0.29]);
  mast.line(0.09, 0.012, [0.1, 0.18, -0.338]);
  mast.add(rod([0.11, 0.2, -0.3], [0.12, 0.75, -0.3], 0.024), T.rib, T.edge, ZERO);
  mast.add(rod([0.12, 0.75, -0.3], [0.125, 1.46, -0.3], 0.013), T.bolt, T.bolt, ZERO);
  for (const [y, w] of [[0.82, 0.52], [1.06, 0.38], [1.28, 0.26]] as const) {
    mast.add(block(w, 0.024, 0.024), T.body, T.edge, [0.123, y, -0.3]);
    for (const s of [1, -1]) {
      mast.add(block(0.024, 0.09, 0.024), T.rib, T.edge, [0.123 + (s * w) / 2, y + 0.03, -0.3]);
      lit.add(new THREE.BoxGeometry(0.028, 0.026, 0.028), [0.123 + (s * w) / 2, y + 0.088, -0.3]);
    }
  }
  const bowl = [[0.012, 0], [0.07, 0.012], [0.13, 0.038], [0.165, 0.068]].map(([r, y]) => new THREE.Vector2(r!, y!));
  mast.add(new THREE.LatheGeometry(bowl, 14).rotateX(Math.PI / 2 - 0.5), T.body, T.edge, [-0.06, 0.56, -0.25]);
  mast.add(rod([0.115, 0.5, -0.3], [-0.06, 0.55, -0.26], 0.014), T.rib, T.edge, ZERO);
  mast.add(rod([-0.06, 0.56, -0.25], [-0.06, 0.62, -0.15], 0.007), T.bolt, T.bolt, ZERO);
  lit.add(new THREE.SphereGeometry(0.022, 8, 6), [-0.06, 0.62, -0.15]);
  lit.add(new THREE.SphereGeometry(0.038, 10, 8), [0.126, 1.49, -0.3]);
  hang(B.chest, lit.on(ctx, mast, 'directorMast', glow));

  const eye = new Parts();
  const lens = new Glow();
  eye.plate(block(0.058, 0.054, 0.1, 0.012), [-0.046, 0.096, 0.15]);
  eye.add(new THREE.CylinderGeometry(0.026, 0.03, 0.04, 10).rotateX(Math.PI / 2), T.rib, T.edge, [-0.046, 0.096, 0.215]);
  eye.add(block(0.14, 0.022, 0.016), T.rib, T.edge, [0, 0.13, 0.118]);
  eye.add(tube([[-0.07, 0.1, 0.12], [-0.118, 0.09, 0.05], [-0.108, 0.03, -0.03], [-0.07, -0.01, -0.07]], 0.009), T.rubber, T.rubber, ZERO);
  eye.add(tube([[-0.06, 0.07, 0.13], [-0.1, 0.04, 0.09], [-0.09, 0.0, 0.0]], 0.007), T.rubber, T.rubber, ZERO);
  lens.add(disc(0.019), [-0.046, 0.096, 0.237]);
  lens.add(ring(0.026, 0.004), [-0.046, 0.096, 0.236]);
  const head = lens.on(ctx, eye, 'directorEye', glow);
  hang(B.head, head);
  const emitter = new THREE.Object3D();
  emitter.position.set(-0.046, 0.096, 0.245);
  head.add(emitter);

  const group = new THREE.Group();
  group.name = 'directorBeam';
  const red = new THREE.MeshBasicMaterial({ color: 0xff1c10, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const shaftGeo = new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const shaft = new THREE.Mesh(shaftGeo, red);
  shaft.frustumCulled = false;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), red);
  dot.frustumCulled = false;
  group.add(shaft, dot);
  group.visible = false;
  const lockRing = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.08, 40, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff1c10, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  );
  lockRing.name = 'directorLock';
  lockRing.frustumCulled = false;
  lockRing.visible = false;
  return { emitter, group, shaft, dot, ring: lockRing };
}

/** Shoulder yoke and ear guards for both; returns the load he carries to the gun's place. */
function crew(ctx: Ctx | null, glow: THREE.MeshBasicMaterial, hang: Hang, gunner: boolean): THREE.Object3D {
  const yoke = new Parts();
  for (const s of [1, -1]) {
    yoke.plate(block(0.12, 0.05, 0.19), [s * 0.17, 0.255, -0.05], [0, 0, s * -0.18]);
    yoke.line(0.07, 0.01, [s * 0.17, 0.262, 0.047]);
  }
  if (!gunner) {
    // The loader's spare belt across his chest.
    for (let i = 0; i < 11; i++) yoke.add(new THREE.CylinderGeometry(0.012, 0.012, 0.075, 6), T.brass, T.brass, [-0.13 + i * 0.026, 0.2 - i * 0.025, 0.175], [0, 0, 0.76]);
  }
  hang(B.chest, mesh(ctx, yoke.done(), 'crewYoke', glow));

  const ears = new Parts();
  for (const s of [1, -1]) {
    ears.plate(block(0.04, 0.09, 0.08), [s * 0.128, 0.09, 0.005]);
    ears.line(0.008, 0.05, [s * 0.151, 0.09, 0.005], [0, s * (Math.PI / 2), 0]);
  }
  hang(B.head, mesh(ctx, ears.done(), 'crewEars', glow));

  const load = new Parts();
  const lit = new Glow();
  if (gunner) {
    // The gun across his shoulders, barrel out past his left.
    load.plate(profile([[-0.2, -0.08], [0.2, -0.08], [0.24, -0.02], [0.2, 0.085], [-0.17, 0.085], [-0.23, 0.02]], 0.15, 0.018), [-0.12, 0.33, -0.2]);
    load.add(new THREE.CylinderGeometry(0.038, 0.038, 0.82, 10).rotateZ(Math.PI / 2), T.rib, T.edge, [0.46, 0.34, -0.2]);
    for (let i = 0; i < 7; i++) load.add(new THREE.CylinderGeometry(0.062, 0.062, 0.014, 8).rotateZ(Math.PI / 2), T.body, T.edge, [0.18 + i * 0.07, 0.34, -0.2]);
    load.add(block(0.07, 0.1, 0.1), T.body, T.edge, [0.89, 0.34, -0.2]);
    for (const y of [0.04, -0.04]) load.add(rod([-0.31, 0.33 + y, -0.2], [-0.46, 0.33 + y, -0.2], 0.018), T.rubber, T.rubber, ZERO);
    load.add(block(0.14, 0.16, 0.12), T.body, T.edge, [-0.06, 0.18, -0.25]);
    lit.add(new THREE.BoxGeometry(0.3, 0.016, 0.004), [-0.12, 0.35, -0.282]);
    lit.add(new THREE.BoxGeometry(0.46, 0.012, 0.012), [0.4, 0.384, -0.2]);
    lit.add(new THREE.BoxGeometry(0.012, 0.11, 0.004), [-0.06, 0.18, -0.312]);
  } else {
    // The folded tripod up his back and the two leaves of the gun's shield strapped over it.
    for (const [x, lean] of [[-0.15, -0.07], [0, 0], [0.15, 0.07]] as const) {
      load.add(rod([x, -0.26, -0.28], [x + lean * 1.6, 0.84, -0.3], 0.022), T.bolt, T.bolt, ZERO);
      load.add(block(0.07, 0.04, 0.06), T.rib, T.edge, [x + lean * 1.6, 0.86, -0.3]);
    }
    for (const s of [1, -1]) {
      load.plate(profile([[-0.095, -0.27], [0.095, -0.27], [0.115, 0.22], [0.045, 0.32], [-0.095, 0.27]], 0.035, 0.012), [s * 0.112, 0.18, -0.34], [0, Math.PI + s * 0.22, 0]);
      lit.add(new THREE.BoxGeometry(0.014, 0.3, 0.004), [s * 0.14, 0.2, -0.368]);
    }
    load.add(new THREE.CylinderGeometry(0.12, 0.12, 0.15, 12).rotateZ(Math.PI / 2), T.body, T.edge, [0, -0.2, -0.3]);
    lit.add(ring(0.095, 0.008), [0.078, -0.2, -0.3], [0, Math.PI / 2, 0]);
    lit.add(ring(0.095, 0.008), [-0.078, -0.2, -0.3], [0, Math.PI / 2, 0]);
  }
  const carried = lit.on(ctx, load, gunner ? 'crewGun' : 'crewTripod', glow);
  hang(B.chest, carried);
  return carried;
}

let haloTexture: THREE.Texture | null = null;
function halo(): THREE.Texture | null {
  if (haloTexture) return haloTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.2, 'rgba(255,120,100,0.9)');
  fade.addColorStop(0.55, 'rgba(255,30,16,0.35)');
  fade.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  haloTexture = new THREE.CanvasTexture(canvas);
  return haloTexture;
}

/** Three lenses on a bolted bar across a bare head, cables down his spine, and the red point seen through walls. */
function panoptic(ctx: Ctx | null, glow: THREE.MeshBasicMaterial, hang: Hang): SpecialistEye {
  const bar = new Parts();
  const lit = new Glow();
  bar.plate(profile([[-0.125, -0.025], [-0.09, -0.045], [0.09, -0.045], [0.125, -0.025], [0.125, 0.03], [0.06, 0.052], [-0.06, 0.052], [-0.125, 0.03]], 0.05, 0.012), [0, 0.105, 0.115]);
  for (const [x, y, r] of [[0, 0.118, 0.04], [-0.078, 0.095, 0.029], [0.078, 0.095, 0.029]] as const) {
    bar.add(new THREE.CylinderGeometry(r + 0.008, r + 0.012, 0.05, 12).rotateX(Math.PI / 2), T.rib, T.edge, [x, y, 0.15]);
    lit.add(disc(r * 0.72), [x, y, 0.177]);
    lit.add(ring(r + 0.004, 0.0035), [x, y, 0.176]);
  }
  for (const s of [1, -1]) {
    bar.add(block(0.022, 0.05, 0.12), T.body, T.edge, [s * 0.122, 0.11, 0.05]);
    bar.bolt([s * 0.136, 0.11, 0.03], 0.012);
    bar.add(tube([[s * 0.12, 0.12, 0.0], [s * 0.08, 0.19, -0.075], [s * 0.025, 0.1, -0.125], [s * 0.022, 0.0, -0.1]], 0.012), T.rubber, T.rubber, ZERO);
  }
  bar.add(tube([[0, 0.15, 0.1], [0, 0.222, 0.01], [0, 0.17, -0.1], [0, 0.03, -0.12]], 0.015), T.rubber, T.rubber, ZERO);
  const head = lit.on(ctx, bar, 'panopticHead', glow);
  hang(B.head, head);

  const neck = new Parts();
  for (const s of [-1, 0, 1]) neck.add(tube([[s * 0.025, 0.12, -0.075], [s * 0.04, 0.04, -0.1], [s * 0.05, -0.04, -0.13]], 0.011), T.rubber, T.rubber, ZERO);
  hang(B.neck, mesh(ctx, neck.done(), 'panopticNeck', glow));

  const core = new Parts();
  const lamps = new Glow();
  core.plate(profile([[-0.12, -0.11], [0.12, -0.11], [0.15, 0.06], [0.07, 0.17], [-0.07, 0.17], [-0.15, 0.06]], 0.09, 0.018), [0, 0.14, -0.27]);
  for (let i = -1; i <= 1; i++) lamps.add(new THREE.SphereGeometry(0.02, 8, 6), [i * 0.06, 0.18, -0.322]);
  lamps.add(new THREE.BoxGeometry(0.17, 0.012, 0.004), [0, 0.09, -0.318]);
  for (const s of [1, -1]) core.add(tube([[s * 0.05, 0.28, -0.2], [s * 0.13, 0.34, -0.24], [s * 0.11, 0.2, -0.29]], 0.013), T.rubber, T.rubber, ZERO);
  hang(B.chest, lamps.on(ctx, core, 'panopticCore', glow));

  const group = new THREE.Group();
  group.name = 'panopticEye';
  group.position.set(0, 0.118, 0.19);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xff4030, depthTest: false, depthWrite: false, toneMapped: false, fog: false, transparent: true });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), dotMat);
  dot.renderOrder = 998;
  const map = halo();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: map ?? null, color: 0xff2a1a, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  }));
  sprite.renderOrder = 999;
  sprite.scale.setScalar(0.12);
  group.add(dot, sprite);
  head.add(group);
  return { group, core: dot, halo: sprite };
}

/** A lit spine: a node under the skull, rings round the neck, conduits down the back and out to the shoulders. */
function twin(ctx: Ctx | null, glow: THREE.MeshBasicMaterial, hang: Hang): void {
  const skull = new Parts();
  const lit = new Glow();
  skull.plate(block(0.11, 0.07, 0.04), [0, 0.05, -0.12]);
  lit.add(new THREE.BoxGeometry(0.016, 0.052, 0.004), [0, 0.05, -0.142]);
  for (const s of [1, -1]) {
    skull.add(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 10).rotateZ(Math.PI / 2), T.rib, T.edge, [s * 0.12, 0.07, -0.02]);
    lit.add(disc(0.018), [s * 0.134, 0.07, -0.02], [0, s * (Math.PI / 2), 0]);
    skull.add(tube([[s * 0.12, 0.07, -0.04], [s * 0.09, 0.05, -0.11], [s * 0.03, 0.04, -0.13]], 0.009), T.rubber, T.rubber, ZERO);
  }
  hang(B.head, lit.on(ctx, skull, 'twinSkull', glow));

  const neck = new Parts();
  const rings = new Glow();
  neck.add(ring(0.079, 0.012), T.rib, T.edge, [0, 0.015, 0], [Math.PI / 2, 0, 0]);
  for (const s of [1, -1]) rings.add(tube([[s * 0.045, 0.11, -0.07], [s * 0.075, 0.04, -0.05], [s * 0.07, -0.03, -0.08]], 0.012), ZERO);
  rings.add(ring(0.083, 0.0065), [0, 0.032, 0], [Math.PI / 2, 0, 0]);
  rings.add(tube([[0, 0.1, -0.085], [0, 0.03, -0.098], [0, -0.04, -0.12]], 0.015), ZERO);
  hang(B.neck, rings.on(ctx, neck, 'twinNeck', glow));

  const back = new Parts();
  const spine = new Glow();
  for (let i = 0; i < 6; i++) {
    const y = 0.27 - i * 0.075;
    const z = -0.215 - Math.sin((i / 5) * Math.PI) * 0.03;
    back.plate(block(0.095 - i * 0.006, 0.048, 0.05), [0, y, z]);
    spine.add(new THREE.BoxGeometry(0.036, 0.026, 0.008), [0, y, z - 0.029]);
    for (const s of [1, -1]) back.bolt([s * (0.036 - i * 0.002), y, z - 0.027], 0.008);
  }
  spine.add(tube([[0, 0.3, -0.19], [0, 0.18, -0.25], [0, 0.0, -0.25], [0, -0.13, -0.2]], 0.017), ZERO);
  for (const s of [1, -1]) {
    spine.add(tube([[s * 0.03, 0.2, -0.245], [s * 0.13, 0.29, -0.215], [s * 0.21, 0.26, -0.12], [s * 0.2, 0.22, -0.03]], 0.017), ZERO);
    back.add(new THREE.CylinderGeometry(0.036, 0.042, 0.04, 10), T.rib, T.edge, [s * 0.2, 0.215, -0.03]);
    spine.add(disc(0.022), [s * 0.2, 0.238, -0.03], [Math.PI / 2, 0, 0]);
  }
  hang(B.chest, spine.on(ctx, back, 'twinSpine', glow));
}

// ---------------------------------------------------------------------------------------------------------------------------
// Dressing
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Hangs the specialist's add-ons on this body, building them the first time it wears them. Safe to call again. The
 * Panoptic's helmet is taken off (a reset puts it back).
 */
export function dressSpecialist(ctx: Ctx | null, char: CharacterInstance, role: SpecialistRole): SpecialistKit {
  let byRole = kits.get(char);
  if (!byRole) kits.set(char, (byRole = new Map()));
  let kit = byRole.get(role);
  if (!kit) {
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(...RED), toneMapped: false, fog: false });
    const hung: SpecialistKit['hung'] = [];
    const hang: Hang = (bone, object) => {
      hung.push({ bone, object });
      return object;
    };
    const made: SpecialistKit = { role, glow, hung, carried: null, beam: null, eye: null };
    if (role === 'preacher') preacher(ctx, char, glow, hang);
    else if (role === 'director') made.beam = director(ctx, glow, hang);
    else if (role === 'gunner' || role === 'loader') made.carried = crew(ctx, glow, hang, role === 'gunner');
    else if (role === 'panoptic') made.eye = panoptic(ctx, glow, hang);
    else twin(ctx, glow, hang);
    byRole.set(role, (kit = made));
  }
  const scale = (char as { rig?: { height?: number } }).rig?.height;
  const k = scale ? scale / 1.85 : 1;
  for (const { bone, object } of kit.hung) {
    if (object.parent && object.parent === char.bones?.[bone]) continue;
    // The piece's own place is in unit-body metres: scaled with the body it hangs on.
    object.userData.restPosition ??= object.position.clone();
    object.position.copy(object.userData.restPosition as THREE.Vector3).multiplyScalar(k);
    object.scale.setScalar(k);
    char.attachProp(bone, object, true);
  }
  if (kit.carried) kit.carried.visible = true;
  if (kit.eye) kit.eye.group.visible = true;
  if (role === 'panoptic') {
    const helmet = eliteLook(char)?.helmet;
    if (helmet) helmet.visible = false;
  }
  setSpecialistGlow(kit, 1);
  dressed.set(char, kit);
  return kit;
}
