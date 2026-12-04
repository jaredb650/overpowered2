/**
 * Shared procedural modelling kit and material palette for emplacements.
 *
 * Uses the game's hard-surface `VmMaterials` + `Mesher` pipeline (bevelled profiles, weighted normals,
 * triplanar brushed metal / chipped olive paint / stippled rubber, baked AO) patched into the world
 * light volume and fog. Falls back cleanly to plain `MeshStandardMaterial` in headless Vitest runs
 * where `document` is absent.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { F } from '../../weapons/viewmodels/kit/finishes';
import { Kit } from '../../weapons/viewmodels/kit/kit';
import { VmMaterials } from '../../weapons/viewmodels/kit/materials';
import { Kind, type Finish, type Mesher } from '../../weapons/viewmodels/kit/mesher';

/** Contrasting emplacement finish palette: gunmetal, grey-olive military paint, matte black rubber, worn steel, brass. */
export const EMP_F = {
  /** Primary dark gunmetal for tubes, barrels, receivers and breech blocks. */
  gunmetal: { color: 0x333942, rough: 0.42, metal: 0.82, wear: 0.72, kind: Kind.brushed },
  /** Deeper blued-slate steel for trunnions, yokes, baseplate ribs, and barrel flutes. */
  steelDark: { color: 0x242930, rough: 0.46, metal: 0.78, wear: 0.65 },
  /** Machined brushed steel for lead screws, elevation rods, recoil pistons, and pins. */
  steelBright: { color: 0x7c848e, rough: 0.3, metal: 0.96, wear: 0.2, kind: Kind.brushed },
  /** Desaturated grey-olive military paint for baseplates, shields, ammo cans, and housings. */
  olive: { color: 0x454d42, rough: 0.62, metal: 0.12, wear: 0.92 },
  /** Darker grey-olive shadow tone for trim plates, brackets, and structural webs. */
  oliveDark: { color: 0x31372f, rough: 0.66, metal: 0.12, wear: 0.85 },
  /** Matte stippled black rubber for spade grips, crank handles, seat cushions, and shock pads. */
  rubber: F.rubber,
  /** Matte dark charcoal polymer for sight housings, latches, and wheel rims. */
  polymer: F.polymer,
  /** Interior dark cavity for bores, vents, and sight apertures. */
  bore: F.black,
  /** Warm brass for 40 mm casings, belt links, thumb triggers, and calibration dials. */
  brass: F.brass,
  /** Gold-anodized fuze / warhead cap accent for grenades and mortar noses. */
  fuze: { color: 0xb89640, rough: 0.34, metal: 0.85, wear: 0.15 },
  /** Charred twisted steel for destroyed emplacement wrecks. */
  charred: { color: 0x1b1a19, rough: 0.88, metal: 0.3, wear: 0.1 },
  scorch: { color: 0x2a241f, rough: 0.85, metal: 0.25, wear: 0.1 },
} as const satisfies Record<string, Finish>;

/** Thin cold-blue world glow accent for sight reticles, level vials, and status ticks. */
export const EMP_GLOW_CYAN: readonly [number, number] = [0x39e0ff, 2.2];
/** Subtle warm amber accent for mechanical ready/sight markers. */
export const EMP_GLOW_AMBER: readonly [number, number] = [0xffae3a, 1.8];

const kitCache = new WeakMap<object, Kit>();

/**
 * Returns a shared `Kit` bound to `ctx.render.materials`.
 * Uses `clean` (no blood uniforms) on `hard` so emplacements share one shader program with low overhead.
 */
export function getEmplacementKit(ctx: Ctx): Kit {
  const key = (ctx.render?.materials as unknown as object | undefined) ?? ctx;
  const cached = kitCache.get(key);
  if (cached) return cached;

  let kit: Kit;
  if (typeof document !== 'undefined' && typeof ctx.render?.materials?.patch === 'function') {
    const vm = new VmMaterials(ctx.render.materials);
    // Use `clean` as `hard` so emplacement meshes don't run viewmodel blood sampling, while keeping arms intact.
    const worldMats = {
      ...vm,
      hard: vm.clean,
      handR: vm.clean,
      handL: vm.clean,
      clean: vm.clean,
      glass: vm.glass,
      decal: vm.decal,
      decalRegions: vm.decalRegions,
      glow: (color: THREE.ColorRepresentation, intensity: number) => vm.glow(color, intensity),
    } as unknown as VmMaterials;
    kit = new Kit(worldMats);
  } else {
    const mat = new THREE.MeshStandardMaterial({ color: 0x505860, roughness: 0.5, metalness: 0.5 });
    kit = new Kit({
      hard: mat,
      handR: mat,
      handL: mat,
      clean: mat,
      glass: mat,
      decal: mat,
      decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: THREE.ColorRepresentation, intensity: number) {
        const g = new THREE.MeshBasicMaterial({ color });
        g.color.multiplyScalar(intensity);
        g.userData.base = g.color.clone();
        return g;
      },
    } as unknown as VmMaterials);
  }
  kitCache.set(key, kit);
  return kit;
}

/** Disposes all geometries inside a group without touching shared materials. */
export function disposeGroupGeometries(group: THREE.Object3D): void {
  group.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) mesh.geometry.dispose();
  });
}

/** Helper to draw a chamfered strut/leg cylinder between two 3D points on a `Mesher`. */
export function strutBetween(
  m: Mesher,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  rA: number,
  rB: number,
  seg = 12,
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  m.at(a, [e.x, e.y, e.z], () => {
    m.lathe(
      [
        [0, len, 0],
        [rB, len, rB * 0.15],
        [rA, 0, rA * 0.15],
        [0, 0, 0],
      ],
      seg,
    );
  });
}
