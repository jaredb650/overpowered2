/**
 * The implants as parts on the contractor (docs/proposals/implants.md, "How they look"). Each implant is a piece of hardware on
 * one region of his body: Gun implants replace the left forearm (the one in view in first person), Kill implants are visors, Move implants are on both shins, and
 * the core is a spine down his back. Built here from three.js primitives, in the game's way: dark steel and polymer lit by the
 * scene, with an unlit HDR glow in the perk's colour, so the bloom picks it out at a glance.
 *
 * The parts mount on bones, never baked into a model:
 *   dressBody(body, worn)        the baked contractor (menu backdrop, the shop's studio): parts on his bones, shown or hidden
 *   wearOnViewmodel(ctx, gun)    the first-person left arm: the Gun implant's forearm and knuckles on the arm's own bones
 *
 * A part is built once per body in a canonical frame and placed by a matrix, so one design serves both rigs:
 *   forearm  origin at the wrist, +Y up the forearm to the elbow, +Z the back of the forearm (out, when the arm hangs)
 *   hand     origin at the wrist, +Y along the fingers, +Z the back of the hand
 *   upper    origin at the shoulder, +Y up the arm from the elbow, +Z outward
 *   head, shin, chest   the bone's own axes (+Y up, +Z the way he faces, +X his left)
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ctx } from '../core/contracts';
import { IMPLANTS, type ImplantId } from '../progression/implants';
import type { Character } from './Character';
import { HumanoidBone as H } from './rig';

export type PartId = ImplantId | 'core';
type Layer = 'metal' | 'plate' | 'glow';
type V3 = readonly [number, number, number];

const ACCENT_OVERRIDE: Readonly<Partial<Record<PartId, string>>> = {
  bloodthirst: '#ff1a3a',
  berserk: '#ff3018',
  chainStorm: '#9a8cff',
  core: '#ff2a22',
};

const accentOf = (id: PartId): string => ACCENT_OVERRIDE[id] ?? (id === 'core' ? '#ff2a22' : IMPLANTS[id].color);
const ACCENT = new Proxy({} as Record<PartId, string>, { get: (_, prop: string) => accentOf(prop as PartId) });
/** Glow strength: above 1 is HDR, which the bloom spreads. */
const GLOW = 2.6;
const CARBON = 0x1b1d21;
const POLY = 0x3c4048;
const STEEL = 0x9aa1ab;
const DARK_STEEL = 0x50555d;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/** Collects primitives into three merged meshes: metal, painted plate and glow. Three draw calls a part at most. */
class Builder {
  private readonly parts: Record<Layer, THREE.BufferGeometry[]> = { metal: [], plate: [], glow: [] };

  add(layer: Layer, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    _q.setFromEuler(_e.set(rot[0], rot[1], rot[2]));
    g.applyMatrix4(_m.compose(_v.set(at[0], at[1], at[2]), _q, _s.set(scale[0], scale[1], scale[2])));
    g.computeVertexNormals();
    _c.set(color);
    if (layer === 'glow') _c.multiplyScalar(GLOW);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([_c.r, _c.g, _c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts[layer].push(g);
    return this;
  }

  box(layer: Layer, w: number, h: number, d: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3): this {
    return this.add(layer, new THREE.BoxGeometry(w, h, d), color, at, rot);
  }

  /** An armour plate: a box with its edges rounded, so the light runs along them. */
  plate(layer: Layer, w: number, h: number, d: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3): this {
    return this.add(layer, new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.45), color, at, rot);
  }

  /** A cylinder along +Y. */
  cyl(layer: Layer, r0: number, r1: number, h: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, seg = 14): this {
    return this.add(layer, new THREE.CylinderGeometry(r1, r0, h, seg), color, at, rot);
  }

  /**
   * A shell round the +Y axis from y0 (radius r0) to y1 (radius r1), centred on +Z and `arc` radians wide. Open, so the
   * materials are double sided.
   */
  shell(layer: Layer, r0: number, r1: number, y0: number, y1: number, arc: number, color: THREE.ColorRepresentation, centre = 0, seg = 20): this {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, arc >= Math.PI * 2 - 1e-3 ? false : true, centre - arc / 2, arc);
    return this.add(layer, g, color, [0, (y0 + y1) / 2, 0]);
  }

  /** A ring round the +Y axis at height y, or an arc of one centred on +Z. */
  ring(layer: Layer, r: number, tube: number, y: number, color: THREE.ColorRepresentation, arc = Math.PI * 2, scale: V3 = [1, 1, 1]): this {
    const g = new THREE.TorusGeometry(r, tube, 8, 28, arc);
    // The torus's arc starts on +X and turns toward +Y. Centre it on +Y, then lay it flat so +Y goes to +Z.
    g.rotateZ(Math.PI / 2 - arc / 2);
    g.rotateX(Math.PI / 2);
    return this.add(layer, g, color, [0, y, 0], [0, 0, 0], scale);
  }

  group(mats: ImplantMaterials): THREE.Group {
    const out = new THREE.Group();
    for (const layer of ['metal', 'plate', 'glow'] as const) {
      const list = this.parts[layer];
      if (!list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mats[layer]);
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      out.add(mesh);
    }
    return out;
  }
}

export interface ImplantMaterials {
  metal: THREE.Material;
  plate: THREE.Material;
  glow: THREE.Material;
}

function makeMaterials(patch: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial = m => m): ImplantMaterials {
  return {
    metal: patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide })),
    plate: patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.55, side: THREE.DoubleSide })),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, side: THREE.DoubleSide }),
  };
}

let plain: ImplantMaterials | null = null;
/** For the scenes the world renderer does not light: the menu's cabin and the shop's studio. */
export const plainMaterials = (): ImplantMaterials => (plain ??= makeMaterials());

// --- The parts ---------------------------------------------------------------------------------------------------

/** The forearm the parts wrap: its length, and its radius at the wrist and at the elbow. */
interface Fore { len: number; rw: number; re: number; }
const radiusAt = (f: Fore, y: number) => f.rw + (f.re - f.rw) * Math.min(1, Math.max(0, y / f.len));

/** Two glass lines of blood from the wrist to the elbow, a vial in a cage on the back of the wrist, and a band at each end. */
function bloodthirstFore(b: Builder, f: Fore): void {
  const a = ACCENT.bloodthirst;
  const L = f.len;
  b.ring('metal', radiusAt(f, 0.035) + 0.004, 0.008, 0.035, DARK_STEEL);
  b.ring('metal', radiusAt(f, L - 0.04) + 0.004, 0.009, L - 0.04, DARK_STEEL);
  b.shell('plate', radiusAt(f, 0.04) + 0.003, radiusAt(f, L - 0.045) + 0.003, 0.04, L - 0.045, 1.25, CARBON);
  for (const k of [-1, 1]) {
    const ang = k * 0.42;
    const y0 = 0.04, y1 = L - 0.045;
    const r = (radiusAt(f, y0) + radiusAt(f, y1)) / 2 + 0.011;
    const rx = Math.sin(ang) * r, rz = Math.cos(ang) * r;
    // A tube leans with the cone, so it lies on the surface all the way.
    const lean = Math.atan2(radiusAt(f, y1) - radiusAt(f, y0), y1 - y0);
    b.cyl('glow', 0.0062, 0.0062, y1 - y0, a, [rx, (y0 + y1) / 2, rz], [lean * Math.cos(ang), 0, -lean * Math.sin(ang)], 8);
    for (const y of [0.075, L * 0.55, L - 0.075]) b.box('metal', 0.016, 0.006, 0.016, STEEL, [rx, y, rz], [0, ang, 0]);
  }
  // The vial, standing proud on the back of the wrist.
  const z = radiusAt(f, 0.1) + 0.026;
  b.cyl('glow', 0.0125, 0.0125, 0.056, a, [0, 0.1, z]);
  for (const y of [0.068, 0.132]) b.cyl('metal', 0.0175, 0.0175, 0.01, STEEL, [0, y, z]);
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * Math.PI * 2 + 0.5;
    b.cyl('metal', 0.0024, 0.0024, 0.064, DARK_STEEL, [Math.sin(t) * 0.0155, 0.1, z + Math.cos(t) * 0.0155], [0, 0, 0], 6);
  }
  b.box('metal', 0.012, 0.05, 0.016, DARK_STEEL, [0, 0.1, z - 0.017]);
}

/** A furnace sleeve: dark fins over an orange glow, vented down both sides, two exhaust pipes to the elbow. */
function hellfireFore(b: Builder, f: Fore): void {
  const a = ACCENT.hellfire;
  const L = f.len;
  b.shell('glow', radiusAt(f, 0.03) + 0.012, radiusAt(f, L - 0.03) + 0.012, 0.03, L - 0.03, 3.6, a);
  b.shell('plate', radiusAt(f, 0.015) + 0.009, radiusAt(f, L - 0.015) + 0.009, 0.015, L - 0.015, 4.8, 0x2c2622);
  const fins = 7;
  for (let i = 0; i < fins; i++) {
    const y = 0.035 + (i / (fins - 1)) * (L - 0.07);
    const r = radiusAt(f, y) + 0.026;
    b.shell('metal', r, r, y - 0.0055, y + 0.0055, 3.9, 0x2a2b2f);
    // A fin is a short cylinder wall: cap its outer edge so it reads as a plate, not a ribbon.
    b.ring('metal', r, 0.0045, y, 0x34363b, 3.9);
  }
  for (const k of [-1, 1]) {
    const ang = k * 2.05;
    const r = radiusAt(f, L * 0.5) + 0.018;
    const x = Math.sin(ang) * r, z = Math.cos(ang) * r;
    b.cyl('metal', 0.009, 0.011, L * 0.9, DARK_STEEL, [x, L * 0.5, z], [0, 0, 0], 10);
    b.cyl('glow', 0.007, 0.007, 0.012, a, [x, L * 0.95 + 0.006, z], [0, 0, 0], 10);
    b.cyl('metal', 0.0135, 0.0135, 0.014, STEEL, [x, L * 0.95 - 0.004, z], [0, 0, 0], 10);
  }
  b.ring('metal', radiusAt(f, 0.012) + 0.01, 0.0075, 0.012, STEEL);
}

/** A slab of armour: a thick sleeve, plates layered over it, red seams and a lit core on the back. */
function berserkFore(b: Builder, f: Fore): void {
  const a = ACCENT.berserk;
  const L = f.len;
  const rw = radiusAt(f, 0) + 0.024, re = radiusAt(f, L) + 0.03;
  b.cyl('plate', rw, re, L + 0.01, 0x232429, [0, L / 2, 0], [0, 0, 0], 18);
  b.ring('glow', radiusAt(f, L * 0.36) + 0.028, 0.0035, L * 0.36, a);
  b.ring('glow', radiusAt(f, L * 0.7) + 0.031, 0.0035, L * 0.7, a);
  // Plates: one wide on the back, one each side, a lip over the wrist.
  const plate = (ang: number, y: number, w: number, h: number, out: number, tilt: number) => {
    const r = radiusAt(f, y) + out;
    b.plate('metal', w, h, 0.018, 0x4a4e57, [Math.sin(ang) * r, y, Math.cos(ang) * r], [tilt, ang, 0]);
  };
  plate(0, L * 0.22, 0.07, 0.085, 0.038, -0.12);
  plate(0, L * 0.53, 0.078, 0.075, 0.042, -0.1);
  plate(0, L * 0.82, 0.084, 0.07, 0.046, -0.08);
  for (const k of [-1, 1]) {
    plate(k * 1.25, L * 0.35, 0.055, 0.1, 0.034, 0);
    plate(k * 1.25, L * 0.72, 0.06, 0.09, 0.038, 0);
  }
  // The core on the back plate: what says "you cannot die".
  const zc = radiusAt(f, L * 0.53) + 0.051;
  b.cyl('glow', 0.016, 0.016, 0.006, a, [0, L * 0.53, zc], [Math.PI / 2, 0, 0], 16);
  b.add('metal', new THREE.TorusGeometry(0.019, 0.004, 6, 20), STEEL, [0, L * 0.53, zc + 0.002]);
  b.ring('metal', rw + 0.004, 0.009, 0.004, DARK_STEEL);
}

/** Berserk's knuckle plate, over the back of the hand, in the hand frame (+Y along the fingers, +Z its back). */
function berserkHand(b: Builder): void {
  b.plate('metal', 0.08, 0.065, 0.016, 0x4a4e57, [0, 0.05, 0.036], [0.12, 0, 0]);
  for (let i = 0; i < 4; i++) b.plate('metal', 0.018, 0.02, 0.018, 0x2e3036, [-0.029 + i * 0.0195, 0.088, 0.04], [0.2, 0, 0]);
  b.box('glow', 0.066, 0.004, 0.004, ACCENT.berserk, [0, 0.07, 0.0455], [0.12, 0, 0]);
}

/** Berserk's pauldron: stacked plates over the shoulder. Not in first person, where the shoulder is off screen. */
function berserkUpper(b: Builder): void {
  const a = ACCENT.berserk;
  // Domes over the top of the shoulder, each a step further down the arm, tipped out.
  for (let i = 0; i < 3; i++) {
    const r = 0.115 - i * 0.012;
    const g = new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.4);
    b.add(i === 0 ? 'metal' : 'plate', g, i === 0 ? 0x4a4e57 : 0x2c2e34, [0, -0.035 - i * 0.05, 0.045], [0.35, 0, 0], [1, 0.8, 1.05]);
  }
  b.add('glow', new THREE.TorusGeometry(0.105, 0.0045, 6, 32), a, [0, -0.057, 0.05], [Math.PI / 2 + 0.35, 0, 0], [1, 1.05, 1]);
}

/** The head: a visor band at eye level, as wide as the helmet's front. */
interface Head { y: number; z: number; r: number; }

function visorBand(b: Builder, h: Head, arc: number, depth: number, color: number): void {
  b.ring('plate', h.r, depth, h.y, color, arc, [1, 1.3, 1.08]);
}

/** One narrow slot with one bright line across it, and a cleaver's crest over the crown. */
function butcherHead(b: Builder, h: Head): void {
  const a = ACCENT.butcher;
  visorBand(b, h, Math.PI * 1.05, 0.017, 0x15161a);
  b.ring('glow', h.r + 0.021, 0.0045, h.y, a, Math.PI * 0.9, [1, 1, 1.08]);
  b.ring('metal', h.r + 0.004, 0.0045, h.y + 0.024, DARK_STEEL, Math.PI * 1.05, [1, 1, 1.08]);
  // The crest: a blade standing fore and aft over the crown, its edge lit.
  const top = h.y + 0.125;
  const shape = new THREE.Shape();
  shape.moveTo(-0.1, 0);
  shape.lineTo(0.08, 0);
  shape.quadraticCurveTo(0.11, 0.03, 0.06, 0.05);
  shape.lineTo(-0.08, 0.035);
  shape.lineTo(-0.1, 0);
  const blade = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false, curveSegments: 6 });
  b.add('metal', blade, 0x6a7079, [0.004, top - 0.02, h.z - 0.005], [0, -Math.PI / 2, 0], [1, 1.3, 1]);
  b.box('glow', 0.004, 0.005, 0.16, a, [0, top + 0.022, h.z - 0.01], [-0.14, 0, 0]);
}

/** Five amber lenses in a row that count the dead, and a fuse can at the left temple. */
function chainReactionHead(b: Builder, h: Head): void {
  const a = ACCENT.chainReaction;
  visorBand(b, h, Math.PI * 1.05, 0.02, 0x1a1b1f);
  for (let i = 0; i < 5; i++) {
    const ang = (i - 2) * 0.34;
    const r = h.r * 1.08 + 0.016;
    const at: V3 = [Math.sin(ang) * r * 0.93, h.y + 0.002, h.z + Math.cos(ang) * r];
    const big = i === 2 ? 1.25 : 1;
    b.cyl('glow', 0.0125 * big, 0.0125 * big, 0.006, a, at, [Math.PI / 2, 0, ang], 14);
    b.add('metal', new THREE.TorusGeometry(0.0145 * big, 0.003, 6, 16), STEEL, at, [0, ang, 0]);
  }
  b.cyl('metal', 0.014, 0.014, 0.05, DARK_STEEL, [h.r * 1.02 + 0.012, h.y + 0.01, h.z - 0.03], [Math.PI / 2, 0, 0], 12);
  b.cyl('glow', 0.008, 0.008, 0.052, a, [h.r * 1.02 + 0.012, h.y + 0.01, h.z - 0.03], [Math.PI / 2, 0, 0], 10);
}

/** A visor that hums, and two coils at the temples with lit tips. */
function chainStormHead(b: Builder, h: Head): void {
  const a = ACCENT.chainStorm;
  visorBand(b, h, Math.PI * 1.1, 0.019, 0x17171d);
  b.ring('glow', h.r + 0.015, 0.006, h.y, a, Math.PI * 0.75, [1, 1.2, 1.08]);
  for (const k of [-1, 1]) {
    const x = k * (h.r * 1.04 + 0.01);
    const base: V3 = [x, h.y + 0.02, h.z - 0.02];
    b.cyl('metal', 0.012, 0.009, 0.03, DARK_STEEL, base, [0, 0, -k * 0.25], 10);
    const tilt = -k * 0.25;
    const up = (d: number): V3 => [base[0] - Math.sin(tilt) * d, base[1] + Math.cos(tilt) * d, base[2]];
    b.cyl('metal', 0.003, 0.003, 0.11, STEEL, up(0.07), [0, 0, tilt], 6);
    for (let i = 0; i < 4; i++) b.add('metal', new THREE.TorusGeometry(0.009 - i * 0.0012, 0.0022, 6, 14), 0xb8862f, up(0.035 + i * 0.018), [Math.PI / 2, 0, tilt]);
    b.add('glow', new THREE.SphereGeometry(0.0075, 10, 8), a, up(0.128));
  }
}

/** A shin's length and which side is the outside. */
interface Shin { len: number; side: 1 | -1; }

/** A thruster on the outside of the calf, nozzle down and lit, with a blue flame; a stabiliser ring at the ankle. */
function skyfallShin(b: Builder, s: Shin): void {
  const a = ACCENT.skyfall;
  const x = s.side * 0.072;
  const yc = -s.len * 0.5, z = -0.03;
  // The mount: a saddle round the back of the calf, and an arm out to the pod.
  b.shell('plate', 0.062, 0.058, yc - 0.02, yc + 0.07, 2.2, 0x2a2e35, s.side > 0 ? 2.1 : -2.1);
  b.plate('metal', 0.03, 0.06, 0.03, DARK_STEEL, [s.side * 0.05, yc + 0.03, z]);
  // The pod.
  b.cyl('plate', 0.032, 0.036, 0.17, 0x353a43, [x, yc, z], [0, 0, 0], 18);
  b.add('metal', new THREE.SphereGeometry(0.032, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x4a4f58, [x, yc + 0.085, z]);
  for (const y of [yc + 0.055, yc - 0.035]) b.add('metal', new THREE.TorusGeometry(0.036, 0.0045, 6, 20), STEEL, [x, y, z], [Math.PI / 2, 0, 0]);
  // A lit strip down the outside, and two vents.
  b.box('glow', 0.006, 0.12, 0.012, a, [x + s.side * 0.034, yc + 0.005, z]);
  for (const y of [yc + 0.02, yc - 0.01]) b.box('glow', 0.004, 0.006, 0.03, a, [x, y, z - 0.034]);
  // The nozzle: a bell, open, the burner lit inside, and a short flame.
  b.add('metal', new THREE.CylinderGeometry(0.027, 0.04, 0.045, 18, 1, true), 0x7a808a, [x, yc - 0.107, z]);
  b.add('glow', new THREE.CircleGeometry(0.028, 18), a, [x, yc - 0.092, z], [Math.PI / 2, 0, 0]);
  b.add('glow', new THREE.ConeGeometry(0.026, 0.05, 16, 1, true), a, [x, yc - 0.152, z], [Math.PI, 0, 0]);
  // The stabiliser ring at the ankle, lit on the outside.
  const ankle = -s.len + 0.045;
  b.add('metal', new THREE.TorusGeometry(0.06, 0.008, 6, 24), DARK_STEEL, [0, ankle, 0.005], [Math.PI / 2, 0, 0], [1, 1.1, 1]);
  b.add('glow', new THREE.TorusGeometry(0.06, 0.0035, 6, 24, Math.PI), a, [0, ankle - 0.004, 0.005], [Math.PI / 2, 0, s.side > 0 ? -Math.PI / 2 : Math.PI / 2], [1, 1.1, 1]);
}

/** A carbon sprinter blade behind the calf, lit down both faces, and an actuator drum on the outside of the knee. */
function overdriveShin(b: Builder, s: Shin): void {
  const a = ACCENT.overdrive;
  const L = s.len;
  // The blade's spine in the leg's side view (u fore and aft, v up): down the back of the calf, round under the heel, a toe kick.
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector2(-0.07, 0.0), new THREE.Vector2(-0.125, -L * 0.36), new THREE.Vector2(-0.12, -L * 0.74),
    new THREE.Vector2(-0.09, -L - 0.035), new THREE.Vector2(-0.045, -L - 0.07),
  ].map(v => new THREE.Vector3(v.x, v.y, 0)));
  const n = 48;
  const outer: THREE.Vector2[] = [];
  const inner: THREE.Vector2[] = [];
  const faces: THREE.Vector3[][] = [[], []];
  const width = 0.036;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = spine.getPoint(t);
    const tan = spine.getTangent(t);
    const nx = -tan.y, ny = tan.x;
    // Thick at the knee, thin where it flexes.
    const w = 0.015 + 0.016 * (1 - t);
    outer.push(new THREE.Vector2(p.x - nx * w, p.y - ny * w));
    inner.push(new THREE.Vector2(p.x + nx * w * 0.5, p.y + ny * w * 0.5));
    // A lit line down each face, just off the blade.
    if (t > 0.04 && t < 0.9) for (const k of [0, 1]) faces[k]!.push(new THREE.Vector3((k ? 1 : -1) * (width / 2 + 0.0035), p.y - ny * w * 0.2, p.x - nx * w * 0.2));
  }
  const shape = new THREE.Shape([...outer, ...inner.reverse()]);
  const blade = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 8 });
  // The shape is drawn in (u, v) and extruded along +Z: turn it so u runs along +Z and the extrusion across the leg.
  blade.rotateY(-Math.PI / 2);
  b.add('metal', blade, 0x5a606a, [width / 2, 0, 0]);
  for (const f of faces) b.add('glow', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(f), 40, 0.0028, 5), a);
  // The cuff that holds it under the knee.
  b.shell('plate', 0.064, 0.06, -0.12, -0.05, 2.4, 0x30333a, Math.PI);
  // The actuator on the outside of the knee: a drum on the joint's axis, its rim lit.
  const x = s.side * 0.07;
  b.cyl('metal', 0.032, 0.032, 0.026, DARK_STEEL, [x, 0, -0.005], [0, 0, Math.PI / 2], 20);
  b.cyl('metal', 0.02, 0.02, 0.03, STEEL, [x + s.side * 0.004, 0, -0.005], [0, 0, Math.PI / 2], 16);
  b.add('glow', new THREE.TorusGeometry(0.032, 0.0032, 6, 24), a, [x + s.side * 0.014, 0, -0.005], [0, Math.PI / 2, 0]);
  b.plate('metal', 0.018, 0.1, 0.03, 0x30333a, [x - s.side * 0.004, -0.06, -0.02], [-0.1, 0, 0]);
}

/** A chamfered outline in XY, `w` by `h`, centred `oy` above the origin, corners cut by `c`. */
function chamfered(w: number, h: number, c: number, oy = 0): THREE.Shape {
  const x = w / 2, y = h / 2;
  return new THREE.Shape([
    [-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c],
  ].map(([u, v]) => new THREE.Vector2(u!, v! + oy)));
}

/**
 * Jump Jet: two fuel cells on a mount plate across his back, a bell nozzle under each, a crossover pipe over the top. The plate
 * is slotted down the middle, so the core's spine still shows between the cells.
 */
function jumpJetBack(b: Builder, back: number): void {
  const a = ACCENT.jumpJet;
  // The mount plate, bevelled, with the slot for the spine cut through it.
  const plate = chamfered(0.24, 0.29, 0.04);
  plate.holes.push(chamfered(0.056, 0.23, 0.014, 0.02));
  const pz = back - 0.046;
  b.add('plate', new THREE.ExtrudeGeometry(plate, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }),
    0x2a2e35, [0, 0.16, pz]);
  const cz = back - 0.078;
  const cell = new THREE.LatheGeometry([
    [0.0, 0.0], [0.03, 0.0], [0.04, 0.008], [0.044, 0.024], [0.044, 0.25], [0.04, 0.268], [0.026, 0.282], [0.0, 0.288],
  ].map(([r, y]) => new THREE.Vector2(r!, y!)), 24);
  for (const k of [-1, 1]) {
    const x = k * 0.079;
    b.add('plate', cell.clone(), 0x3a3f48, [x, 0.02, cz]);
    // Steel bands, and a lit line down the outer back of each cell, set into it.
    for (const y of [0.07, 0.25]) b.add('metal', new THREE.TorusGeometry(0.0455, 0.0042, 6, 24), STEEL, [x, y, cz], [Math.PI / 2, 0, 0]);
    const t = k * 0.65;
    b.box('glow', 0.004, 0.13, 0.004, a, [x + Math.sin(t) * 0.0425, 0.16, cz - Math.cos(t) * 0.0425], [0, t, 0]);
    // The clamp that holds the cell to the plate.
    b.plate('metal', 0.03, 0.05, 0.026, DARK_STEEL, [k * 0.062, 0.16, cz + 0.03]);
    // A valve on top.
    b.cyl('metal', 0.011, 0.011, 0.02, STEEL, [x, 0.315, cz], [0, 0, 0], 12);
    // The nozzle: a neck, then a bell, open, its burner lit inside and a thin lit lip.
    b.cyl('metal', 0.022, 0.026, 0.02, DARK_STEEL, [x, 0.012, cz], [0, 0, 0], 18);
    b.add('metal', new THREE.CylinderGeometry(0.022, 0.035, 0.05, 20, 1, true), 0x7a808a, [x, -0.022, cz]);
    b.add('glow', new THREE.CircleGeometry(0.021, 18), a, [x, -0.004, cz], [Math.PI / 2, 0, 0]);
    b.add('glow', new THREE.TorusGeometry(0.0352, 0.0018, 5, 24), a, [x, -0.047, cz], [Math.PI / 2, 0, 0]);
  }
  // The manifold between the nozzles, and the crossover pipe over the top.
  b.add('metal', new THREE.ExtrudeGeometry(chamfered(0.1, 0.026, 0.008), { depth: 0.024, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }),
    DARK_STEEL, [0, 0.03, cz - 0.012]);
  const pipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.079, 0.3, cz), new THREE.Vector3(0.045, 0.34, cz + 0.006), new THREE.Vector3(-0.045, 0.34, cz + 0.006),
    new THREE.Vector3(-0.079, 0.3, cz),
  ]);
  b.add('metal', new THREE.TubeGeometry(pipe, 24, 0.0055, 8), STEEL);
}

/** Standard issue: a spine down his back, vertebra plates over a red line. Small, because it is always there. */
function coreChest(b: Builder, back: number): void {
  const a = ACCENT.core;
  for (let i = 0; i < 6; i++) {
    const y = 0.33 - i * 0.05;
    const w = 0.05 - i * 0.003;
    b.box('metal', w, 0.03, 0.016, i % 2 ? 0x30333a : 0x3a3e46, [0, y, back - 0.012 + i * 0.002], [0.05 * i, 0, 0]);
  }
  b.box('glow', 0.006, 0.28, 0.004, a, [0, 0.2, back - 0.019]);
  b.cyl('metal', 0.016, 0.016, 0.02, DARK_STEEL, [0, 0.38, back + 0.035], [Math.PI / 2 + 0.4, 0, 0], 12);
}

// --- Implants v2 procedural body parts (bevelled multi-material silhouettes, thin HDR glow accents) --------------

/** Servo forearm rig: twin machined hydraulic pistons, cuff collars, and thin HDR status rail. */
function servoFore(b: Builder, f: Fore, a: string, variant: 'piston' | 'recoil' | 'gyro' | 'shunt' | 'loader' | 'twin'): void {
  const L = f.len;
  b.ring('metal', radiusAt(f, 0.03) + 0.008, 0.009, 0.03, DARK_STEEL);
  b.ring('metal', radiusAt(f, L - 0.035) + 0.009, 0.009, L - 0.035, DARK_STEEL);
  b.shell('plate', radiusAt(f, 0.035) + 0.006, radiusAt(f, L - 0.04) + 0.006, 0.035, L - 0.04, 2.2, CARBON);
  const rMid = radiusAt(f, L * 0.5) + 0.022;
  if (variant === 'loader') {
    // A segmented feed belt riding on a single bright guide.
    b.plate('plate', 0.076, L * 0.72, 0.022, POLY, [0, L * 0.5, rMid]);
    for (let i = 0; i < 6; i++) {
      const y = L * (0.23 + i * 0.11);
      b.cyl('metal', 0.008, 0.008, 0.054, 0xa47a38, [0, y, rMid + 0.017], [0, 0, Math.PI / 2], 8);
    }
    b.box('glow', 0.006, L * 0.62, 0.006, a, [0.033, L * 0.5, rMid + 0.012]);
  } else if (variant === 'twin') {
    for (const k of [-1, 1]) {
      const x = k * 0.025;
      b.plate('metal', 0.032, L * 0.62, 0.03, DARK_STEEL, [x, L * 0.5, rMid]);
      b.box('glow', 0.008, L * 0.5, 0.005, a, [x, L * 0.5, rMid + 0.016]);
      b.plate('plate', 0.039, 0.03, 0.034, STEEL, [x, L * (0.5 + k * 0.16), rMid + 0.004]);
    }
  } else if (variant === 'piston') {
    for (const k of [-1, 1]) {
      const x = k * 0.026;
      b.cyl('metal', 0.012, 0.012, L * 0.52, DARK_STEEL, [x, L * 0.36, rMid]);
      b.cyl('metal', 0.0075, 0.0075, L * 0.42, STEEL, [x, L * 0.72, rMid]);
      b.plate('plate', 0.026, 0.032, 0.016, POLY, [x, L * 0.56, rMid + 0.004]);
    }
    b.box('glow', 0.004, L * 0.65, 0.004, a, [0, L * 0.5, rMid + 0.009]);
  } else if (variant === 'recoil') {
    // Twin vector compensator exhaust nozzles angled forward along forearm
    for (const k of [-1, 1]) {
      const ang = k * 0.68;
      const rx = Math.sin(ang) * rMid, rz = Math.cos(ang) * rMid;
      b.plate('plate', 0.024, L * 0.62, 0.024, POLY, [rx, L * 0.5, rz], [0, ang, 0]);
      b.cyl('metal', 0.011, 0.015, 0.038, STEEL, [rx, L * 0.14, rz + 0.005], [0.22, ang, 0], 12);
      b.cyl('glow', 0.007, 0.007, 0.01, a, [rx, L * 0.11, rz + 0.007], [0.22, ang, 0], 10);
    }
    b.box('glow', 0.005, L * 0.5, 0.004, a, [0, L * 0.52, rMid + 0.006]);
  } else if (variant === 'gyro') {
    // Precision gimbal ring & damped wrist cuff
    for (const y of [L * 0.25, L * 0.55, L * 0.8]) {
      b.ring('metal', radiusAt(f, y) + 0.018, 0.005, y, STEEL);
    }
    b.plate('plate', 0.044, L * 0.58, 0.014, 0x262a31, [0, L * 0.52, rMid]);
    b.cyl('glow', 0.012, 0.012, 0.005, a, [0, L * 0.52, rMid + 0.009], [Math.PI / 2, 0, 0], 16);
  } else {
    // Open-loop Bleeder shunt: braided coil & pulsing twin valves
    for (const k of [-1, 1]) {
      b.cyl('glow', 0.0055, 0.0055, L * 0.72, a, [k * 0.022, L * 0.5, rMid - 0.004]);
      b.plate('metal', 0.018, 0.026, 0.016, DARK_STEEL, [k * 0.022, L * 0.3, rMid]);
      b.plate('metal', 0.018, 0.026, 0.016, DARK_STEEL, [k * 0.022, L * 0.7, rMid]);
    }
    b.cyl('metal', 0.018, 0.018, 0.048, STEEL, [0, L * 0.5, rMid + 0.005]);
    b.ring('glow', 0.02, 0.003, L * 0.5, a);
  }
}

/** Head optics & acoustic rigs: Vernier monocle, Glare Shutters, Compliance vocoder/horn, Nullform cowl, Off-Label neural arc. */
function opticsHead(b: Builder, h: Head, a: string, variant: 'optics' | 'lens' | 'shutters' | 'acoustic' | 'cowl' | 'offlabel'): void {
  visorBand(b, h, Math.PI * 1.02, 0.016, 0x181a20);
  if (variant === 'lens') {
    const z = h.z + h.r + 0.024;
    b.plate('plate', 0.114, 0.048, 0.018, POLY, [0, h.y, z - 0.018]);
    b.cyl('metal', 0.035, 0.03, 0.035, DARK_STEEL, [0.034, h.y, z], [Math.PI / 2, 0, 0], 20);
    b.add('glow', new THREE.TorusGeometry(0.024, 0.003, 6, 20), a, [0.034, h.y, z + 0.019]);
    b.box('glow', 0.012, 0.012, 0.004, a, [0.034, h.y, z + 0.019]);
    b.box('glow', 0.042, 0.004, 0.004, a, [-0.031, h.y, z - 0.008]);
  } else if (variant === 'shutters') {
    // Glare Shutters: a brow rail across the front, two smoked eyelid plates hung from it, raked to follow the face, each with
    // one thin lit line along its top edge, and a shutter motor on each temple.
    const front = h.z + h.r * 1.04 + 0.012;
    b.ring('metal', h.r + 0.022, 0.0055, h.y + 0.032, DARK_STEEL, Math.PI * 0.62, [1, 1, 1.1]);
    for (const k of [-1, 1]) {
      const x = k * 0.037;
      const rake = k * 0.3;
      b.plate('plate', 0.05, 0.03, 0.008, 0x162029, [x, h.y + 0.006, front], [0.12, rake, 0]);
      b.box('glow', 0.04, 0.0024, 0.002, a, [x, h.y + 0.019, front + 0.0045], [0.12, rake, 0]);
      b.box('metal', 0.006, 0.012, 0.006, STEEL, [x, h.y + 0.026, front - 0.002], [0, rake, 0]);
      b.plate('metal', 0.022, 0.036, 0.04, DARK_STEEL, [k * (h.r + 0.008), h.y + 0.012, h.z + 0.045]);
      b.cyl('metal', 0.008, 0.008, 0.012, STEEL, [k * (h.r + 0.022), h.y + 0.012, h.z + 0.045], [0, 0, Math.PI / 2], 12);
    }
    b.box('metal', 0.016, 0.008, 0.008, STEEL, [0, h.y + 0.022, front - 0.003]);
  } else if (variant === 'optics') {
    // Asymmetric precision rangefinder monocle over right eye + temple processor
    const r = h.r * 1.08 + 0.018;
    b.cyl('metal', 0.022, 0.02, 0.026, DARK_STEEL, [-0.036, h.y + 0.004, h.z + r], [Math.PI / 2, 0, 0], 16);
    b.cyl('glow', 0.014, 0.014, 0.005, a, [-0.036, h.y + 0.004, h.z + r + 0.012], [Math.PI / 2, 0, 0], 16);
    b.plate('plate', 0.022, 0.045, 0.06, POLY, [-h.r - 0.012, h.y + 0.01, h.z - 0.015]);
    b.box('glow', 0.004, 0.004, 0.045, a, [-h.r - 0.024, h.y + 0.01, h.z - 0.015]);
  } else if (variant === 'acoustic') {
    // Jawline vocoder grille + dual temple comms horns
    b.plate('metal', 0.088, 0.04, 0.024, DARK_STEEL, [0, h.y - 0.058, h.z + h.r * 1.02]);
    for (let i = -2; i <= 2; i++) b.box('glow', 0.004, 0.022, 0.005, a, [i * 0.014, h.y - 0.058, h.z + h.r * 1.02 + 0.013]);
    for (const k of [-1, 1]) {
      b.cyl('metal', 0.013, 0.018, 0.042, STEEL, [k * (h.r + 0.014), h.y + 0.025, h.z], [0, 0, k * Math.PI / 2], 12);
    }
  } else if (variant === 'cowl') {
    // Sleek faceted optical-baffle hood & twin narrow slit lenses
    b.plate('plate', 0.24, 0.075, 0.22, 0x1d222a, [0, h.y + 0.09, h.z - 0.01]);
    b.ring('glow', h.r + 0.018, 0.0035, h.y + 0.004, a, Math.PI * 0.72, [1, 1, 1.08]);
  } else {
    // Off-Label Glass Jaw: exposed gold-amber cranial limiter rails & unshielded capacitor crown
    b.ring('metal', h.r + 0.016, 0.006, h.y + 0.055, 0x8f7432, Math.PI * 1.6, [1, 1, 1.08]);
    b.ring('glow', h.r + 0.022, 0.004, h.y + 0.055, a, Math.PI * 1.2, [1, 1, 1.08]);
    for (const k of [-1, 1]) {
      b.plate('metal', 0.024, 0.062, 0.032, DARK_STEEL, [k * (h.r + 0.01), h.y - 0.015, h.z + 0.02]);
      b.box('glow', 0.005, 0.042, 0.005, a, [k * (h.r + 0.023), h.y - 0.015, h.z + 0.02]);
    }
  }
}

/** Lower-leg hardware: Blast Boots vents, Mag Boots coils, Slide Spikes spurs, Momentum gyros. */
function greaveShin(b: Builder, s: Shin, a: string, variant: 'blast' | 'mag' | 'spikes' | 'gyro' | 'spring' | 'rails'): void {
  const L = s.len;
  const yc = -L * 0.52;
  b.shell('plate', 0.064, 0.06, yc - 0.1, yc + 0.11, 3.0, 0x262a31, 0);
  if (variant === 'spring') {
    const x = s.side * 0.073;
    b.cyl('metal', 0.015, 0.015, L * 0.76, STEEL, [x, yc, 0], undefined, 10);
    for (let i = -3; i <= 3; i++) {
      b.add('glow', new THREE.TorusGeometry(0.025, 0.004, 5, 12), a, [x, yc + L * 0.07 * i, 0], [1.45, 0, 0]);
    }
    for (const k of [-1, 1]) b.plate('plate', 0.055, 0.044, 0.06, POLY, [x, yc + k * L * 0.31, 0]);
  } else if (variant === 'rails') {
    for (const k of [-1, 1]) {
      const x = k * 0.034;
      b.plate('metal', 0.028, L * 0.72, 0.032, DARK_STEEL, [x, yc, 0.06]);
      b.box('glow', 0.009, L * 0.64, 0.008, a, [x, yc, 0.077]);
      for (const end of [-1, 1]) b.cyl('metal', 0.019, 0.019, 0.034, 0xb87947, [x, yc + end * L * 0.29, 0.06]);
    }
  } else if (variant === 'blast') {
    // Reinforced blast greave + downward shaped discharge vents around ankle
    b.plate('metal', 0.075, 0.16, 0.024, DARK_STEEL, [0, yc + 0.01, 0.065]);
    for (const k of [-1, 1]) {
      b.cyl('metal', 0.016, 0.024, 0.055, STEEL, [k * 0.052, -L + 0.06, 0.01], [0, 0, k * 0.25], 12);
      b.cyl('glow', 0.012, 0.012, 0.008, a, [k * 0.055, -L + 0.032, 0.01], [0, 0, k * 0.25], 10);
    }
    b.box('glow', 0.05, 0.005, 0.005, a, [0, yc + 0.02, 0.078]);
  } else if (variant === 'mag') {
    // Three copper-steel electromagnetic rings + glowing tread band
    for (let i = 0; i < 3; i++) {
      const y = -L * (0.28 + i * 0.24);
      b.add('metal', new THREE.TorusGeometry(0.068, 0.008, 6, 20), 0x8e7240, [0, y, 0.004], [Math.PI / 2, 0, 0]);
    }
    b.add('glow', new THREE.TorusGeometry(0.072, 0.0038, 6, 24), a, [0, -L + 0.05, 0.006], [Math.PI / 2, 0, 0]);
  } else if (variant === 'spikes') {
    // Forward tungsten shin spurs angled down-forward for slide strikes
    b.plate('metal', 0.068, 0.18, 0.02, DARK_STEEL, [0, yc + 0.01, 0.064]);
    for (let i = 0; i < 3; i++) {
      const y = yc - 0.05 + i * 0.055;
      b.add('metal', new THREE.ConeGeometry(0.013, 0.065, 8), STEEL, [0, y, 0.095], [Math.PI * 0.45, 0, 0]);
    }
    b.box('glow', 0.005, 0.15, 0.005, a, [s.side * 0.036, yc + 0.01, 0.068]);
  } else {
    // Momentum inertia gyro wheels flanking the calf
    const x = s.side * 0.072;
    b.cyl('metal', 0.042, 0.042, 0.02, DARK_STEEL, [x, yc, 0], [0, 0, Math.PI / 2], 18);
    b.add('glow', new THREE.TorusGeometry(0.036, 0.004, 6, 20), a, [x + s.side * 0.012, yc, 0], [0, Math.PI / 2, 0]);
  }
}

/** Back packs: Surge Thruster vector pack, Dive Bomber intakes, Field Medic trauma case, Squad Leader mast. */
function packBack(b: Builder, back: number, a: string, variant: 'surge' | 'intake' | 'medic' | 'mast' | 'cryo' | 'coil' | 'drive'): void {
  const z = back - 0.065;
  b.plate('plate', 0.24, 0.27, 0.075, 0x262a32, [0, 0.16, z]);
  if (variant === 'cryo') {
    for (const k of [-1, 1]) {
      const x = k * 0.076;
      b.cyl('metal', 0.045, 0.045, 0.26, 0x9aaebf, [x, 0.16, z - 0.057]);
      for (const end of [-1, 1]) b.cyl('glow', 0.046, 0.046, 0.018, a, [x, 0.16 + end * 0.092, z - 0.057]);
    }
    for (let i = 0; i < 6; i++) b.box('plate', 0.076, 0.016, 0.048, POLY, [0, 0.08 + i * 0.032, z - 0.068], [-0.38, 0, 0]);
  } else if (variant === 'coil' || variant === 'drive') {
    const y = 0.16;
    b.cyl('metal', 0.11, 0.11, 0.056, DARK_STEEL, [0, y, z - 0.052], [Math.PI / 2, 0, 0], 24);
    b.add('glow', new THREE.TorusGeometry(0.094, 0.006, 6, 28), a, [0, y, z - 0.083]);
    if (variant === 'coil') {
      for (let i = 0; i < 4; i++) b.add('metal', new THREE.TorusGeometry(0.036 + i * 0.014, 0.006, 6, 24), 0xb47242, [0, y, z - 0.085]);
    } else {
      for (let i = 0; i < 8; i++) {
        const angle = Math.PI * i / 4;
        b.plate('metal', 0.028, 0.058, 0.012, STEEL, [Math.sin(angle) * 0.057, y + Math.cos(angle) * 0.057, z - 0.088], [0, 0, 0.48 - angle]);
      }
    }
    b.cyl('glow', 0.026, 0.026, 0.018, a, [0, y, z - 0.09], [Math.PI / 2, 0, 0], 16);
  } else if (variant === 'surge') {
    // Wide central vector-burn engine with twin angled vernier thrusters
    b.cyl('metal', 0.052, 0.042, 0.18, DARK_STEEL, [0, 0.14, z - 0.035], [0.2, 0, 0], 18);
    b.add('glow', new THREE.TorusGeometry(0.044, 0.005, 6, 20), a, [0, 0.05, z - 0.052], [Math.PI / 2 + 0.2, 0, 0]);
    for (const k of [-1, 1]) {
      b.plate('metal', 0.055, 0.13, 0.04, STEEL, [k * 0.11, 0.19, z - 0.015], [0, k * 0.3, k * 0.18]);
      b.box('glow', 0.005, 0.1, 0.005, a, [k * 0.132, 0.19, z - 0.036]);
    }
  } else if (variant === 'intake') {
    for (const k of [-1, 1]) {
      b.plate('metal', 0.075, 0.22, 0.065, POLY, [k * 0.085, 0.2, z - 0.025]);
      b.box('glow', 0.045, 0.01, 0.006, a, [k * 0.085, 0.29, z - 0.06]);
      b.box('glow', 0.045, 0.01, 0.006, a, [k * 0.085, 0.1, z - 0.06]);
    }
  } else if (variant === 'medic') {
    // White-steel trauma pack with glowing green cross emblem
    b.plate('plate', 0.22, 0.24, 0.068, 0xb8c2cc, [0, 0.16, z - 0.022]);
    b.box('glow', 0.085, 0.022, 0.006, a, [0, 0.16, z - 0.058]);
    b.box('glow', 0.022, 0.085, 0.006, a, [0, 0.16, z - 0.058]);
  } else {
    // Command relay mast rising above left shoulder
    b.plate('metal', 0.16, 0.2, 0.055, DARK_STEEL, [0, 0.16, z - 0.02]);
    b.cyl('metal', 0.008, 0.005, 0.34, STEEL, [0.095, 0.38, z - 0.02], [0, 0, -0.06], 10);
    b.add('glow', new THREE.SphereGeometry(0.016, 12, 10), a, [0.105, 0.55, z - 0.02]);
    b.box('glow', 0.11, 0.006, 0.005, a, [0, 0.2, z - 0.05]);
  }
}

/** Front chest rigs: Dermal ceramic plates, Second Heart reactor, Kinetic capacitor, Cloak mantle, Blast vest, Heavy Frame ballast. */
function chestRig(b: Builder, a: string, variant: 'press' | 'ceramic' | 'heart' | 'capacitor' | 'mantle' | 'blast' | 'heavy'): void {
  const fz = 0.155;
  if (variant === 'press') {
    b.plate('plate', 0.26, 0.23, 0.032, POLY, [0, 0.19, fz]);
    for (const k of [-1, 1]) {
      b.plate('metal', 0.23, 0.066, 0.03, STEEL, [0, 0.19 + k * 0.066, fz + 0.024]);
      b.box('glow', 0.17, 0.007, 0.006, a, [0, 0.19 + k * 0.042, fz + 0.04]);
    }
    for (let i = -2; i <= 2; i++) b.box('glow', 0.015, 0.03, 0.006, a, [i * 0.03, 0.19, fz + 0.019], [0, 0, -0.4]);
  } else if (variant === 'ceramic') {
    // Segmented bevelled ceramic chest tiles
    b.plate('plate', 0.28, 0.12, 0.036, 0x3b444f, [0, 0.24, fz]);
    b.plate('plate', 0.24, 0.1, 0.032, 0x2c323b, [0, 0.12, fz - 0.005]);
    b.box('glow', 0.22, 0.005, 0.005, a, [0, 0.18, fz + 0.02]);
  } else if (variant === 'heart') {
    // Redundant cardiac pump housing with glowing defibrillator core
    b.plate('metal', 0.24, 0.2, 0.034, DARK_STEEL, [0, 0.19, fz]);
    b.cyl('metal', 0.052, 0.052, 0.024, STEEL, [0.035, 0.21, fz + 0.016], [Math.PI / 2, 0, 0], 18);
    b.cyl('glow', 0.034, 0.034, 0.012, a, [0.035, 0.21, fz + 0.024], [Math.PI / 2, 0, 0], 16);
    b.box('glow', 0.005, 0.12, 0.005, a, [-0.06, 0.19, fz + 0.02]);
  } else if (variant === 'capacitor') {
    // Piezo discharge ribs across sternum
    b.plate('plate', 0.27, 0.22, 0.038, 0x262930, [0, 0.19, fz]);
    for (let i = 0; i < 4; i++) {
      const y = 0.11 + i * 0.052;
      b.plate('metal', 0.22, 0.024, 0.02, STEEL, [0, y, fz + 0.022]);
      b.box('glow', 0.18, 0.005, 0.005, a, [0, y, fz + 0.034]);
    }
  } else if (variant === 'mantle') {
    // Active-baffle optical cloak collar & angled shoulder drapes
    b.plate('plate', 0.34, 0.075, 0.18, 0x1f2630, [0, 0.31, 0.02]);
    for (const k of [-1, 1]) {
      b.plate('plate', 0.11, 0.19, 0.026, 0x222934, [k * 0.11, 0.18, fz], [0, k * 0.22, 0]);
      b.box('glow', 0.004, 0.15, 0.005, a, [k * 0.11, 0.18, fz + 0.015]);
    }
  } else if (variant === 'blast') {
    // High-collar EOD blast vest / bandolier
    b.plate('plate', 0.3, 0.24, 0.05, 0x35312c, [0, 0.18, fz + 0.005]);
    b.plate('metal', 0.26, 0.055, 0.04, DARK_STEEL, [0, 0.32, fz - 0.02], [-0.35, 0, 0]);
    for (let i = -2; i <= 2; i++) {
      b.cyl('metal', 0.014, 0.014, 0.055, STEEL, [i * 0.048, 0.13, fz + 0.032], [0, 0, 0], 10);
    }
    b.box('glow', 0.22, 0.006, 0.005, a, [0, 0.24, fz + 0.032]);
  } else {
    // Off-Label Heavy Frame: thick welded steel ballast slab + hazard rails
    b.plate('metal', 0.34, 0.27, 0.072, 0x3a3d42, [0, 0.18, fz + 0.016]);
    b.plate('metal', 0.32, 0.24, 0.065, 0x2f3237, [0, 0.18, -0.215]);
    for (const k of [-1, 1]) {
      b.plate('metal', 0.08, 0.1, 0.16, DARK_STEEL, [k * 0.21, 0.28, -0.02]);
      b.box('glow', 0.006, 0.18, 0.006, a, [k * 0.13, 0.18, fz + 0.055]);
    }
    b.box('glow', 0.24, 0.007, 0.005, a, [0, 0.26, fz + 0.055]);
  }
}

// --- Fitting them to the baked contractor ------------------------------------------------------------------------

type PartKind = 'fore' | 'hand' | 'upper' | 'head' | 'shinL' | 'shinR' | 'chest' | 'back' | 'front';

function bodyPartSpecs(id: PartId): readonly { bone: number; kind: PartKind }[] {
  if (id === 'core') return [{ bone: H.chest, kind: 'chest' }];
  if (id === 'berserk') return [{ bone: H.foreArmL, kind: 'fore' }, { bone: H.handL, kind: 'hand' }, { bone: H.upperArmL, kind: 'upper' }];
  switch (IMPLANTS[id].region) {
    case 'leftArm': return [{ bone: H.foreArmL, kind: 'fore' }];
    case 'head': return [{ bone: H.head, kind: 'head' }];
    case 'shins': return [{ bone: H.shinL, kind: 'shinL' }, { bone: H.shinR, kind: 'shinR' }];
    case 'back': return [{ bone: H.chest, kind: 'back' }];
    case 'chest': return [{ bone: H.chest, kind: 'front' }];
  }
}

/** The baked contractor's forearm and helmet, measured off the model (see docs). Metres. */
const BODY = {
  fore: { rw: 0.044, re: 0.054 },
  head: { y: 0.08, z: 0.012, r: 0.118 },
  /** Just proud of the back panel of the plate carrier, in chest space. */
  back: -0.205,
} as const;

/** A part's matrix from its canonical frame: origin, +Y along `y`, +Z toward `z` (made square to y). */
function frame(origin: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, scaleX = 1): THREE.Matrix4 {
  const ay = y.clone().normalize();
  const ax = new THREE.Vector3().crossVectors(ay, z).normalize();
  const az = new THREE.Vector3().crossVectors(ax, ay);
  return new THREE.Matrix4().makeBasis(ax.multiplyScalar(scaleX), ay, az).setPosition(origin);
}

function buildForearm(b: Builder, id: PartId, f: Fore): void {
  const a = accentOf(id);
  if (id === 'bloodthirst') bloodthirstFore(b, f);
  else if (id === 'hellfire') hellfireFore(b, f);
  else if (id === 'berserk') berserkFore(b, f);
  else if (id === 'recoilThrusters') servoFore(b, f, a, 'recoil');
  else if (id === 'dashLoader') servoFore(b, f, a, 'loader');
  else if (id === 'switchback') servoFore(b, f, a, 'twin');
  else if (id === 'steadyHand') servoFore(b, f, a, 'gyro');
  else if (id === 'bleeder') servoFore(b, f, a, 'shunt');
  else servoFore(b, f, a, 'piston');
}

function buildBodyPart(id: PartId, kind: PartKind, body: Character): THREE.Group {
  const bp = body.a.bindPositions;
  const b = new Builder();
  const g = new THREE.Group();
  const a = accentOf(id);
  if (kind === 'fore') {
    const toWrist = bp[H.handL]!.clone().sub(bp[H.foreArmL]!);
    const f: Fore = { len: toWrist.length(), ...BODY.fore };
    buildForearm(b, id, f);
    g.matrix.copy(frame(toWrist, toWrist.clone().negate(), new THREE.Vector3(1, 0, 0.15)));
  } else if (kind === 'hand') {
    berserkHand(b);
    const toWrist = bp[H.handL]!.clone().sub(bp[H.foreArmL]!);
    g.matrix.copy(frame(new THREE.Vector3(), toWrist, new THREE.Vector3(1, 0, 0.15)));
  } else if (kind === 'upper') {
    berserkUpper(b);
    const toElbow = bp[H.foreArmL]!.clone().sub(bp[H.upperArmL]!);
    g.matrix.copy(frame(new THREE.Vector3(), toElbow.negate(), new THREE.Vector3(1, 0, 0)));
  } else if (kind === 'head') {
    if (id === 'butcher') butcherHead(b, BODY.head);
    else if (id === 'chainReaction') chainReactionHead(b, BODY.head);
    else if (id === 'chainStorm') chainStormHead(b, BODY.head);
    else if (id === 'voiceBox' || id === 'reputation' || id === 'interrogator') opticsHead(b, BODY.head, a, 'acoustic');
    else if (id === 'unseen') opticsHead(b, BODY.head, a, 'cowl');
    else if (id === 'glassJaw') opticsHead(b, BODY.head, a, 'offlabel');
    else if (id === 'bountyLens') opticsHead(b, BODY.head, a, 'lens');
    else if (id === 'glareShutters') opticsHead(b, BODY.head, a, 'shutters');
    else opticsHead(b, BODY.head, a, 'optics');
  } else if (kind === 'shinL' || kind === 'shinR') {
    const shin = kind === 'shinL' ? H.shinL : H.shinR;
    const s: Shin = { len: bp[shin + 1]!.distanceTo(bp[shin]!), side: kind === 'shinL' ? 1 : -1 };
    if (id === 'skyfall') skyfallShin(b, s);
    else if (id === 'overdrive') overdriveShin(b, s);
    else if (id === 'blastBoots') greaveShin(b, s, a, 'blast');
    else if (id === 'springHeels') greaveShin(b, s, a, 'spring');
    else if (id === 'liveWire') greaveShin(b, s, a, 'rails');
    else if (id === 'magBoots') greaveShin(b, s, a, 'mag');
    else if (id === 'slideSpikes') greaveShin(b, s, a, 'spikes');
    else greaveShin(b, s, a, 'gyro');
  } else if (kind === 'back') {
    if (id === 'jumpJet') jumpJetBack(b, BODY.back);
    else if (id === 'coldFront') packBack(b, BODY.back, a, 'cryo');
    else if (id === 'salvageCoil') packBack(b, BODY.back, a, 'coil');
    else if (id === 'bloodDrive') packBack(b, BODY.back, a, 'drive');
    else if (id === 'longDash') packBack(b, BODY.back, a, 'surge');
    else if (id === 'diveBomber') packBack(b, BODY.back, a, 'intake');
    else if (id === 'fieldMedic') packBack(b, BODY.back, a, 'medic');
    else packBack(b, BODY.back, a, 'mast');
    g.position.y = 0.08;
  } else if (kind === 'front') {
    if (id === 'dermalPlating') chestRig(b, a, 'ceramic');
    else if (id === 'repoMan') chestRig(b, a, 'press');
    else if (id === 'secondHeart') chestRig(b, a, 'heart');
    else if (id === 'kineticPlating' || id === 'rampage') chestRig(b, a, 'capacitor');
    else if (id === 'cloakWeave') chestRig(b, a, 'mantle');
    else if (id === 'heavyFrame') chestRig(b, a, 'heavy');
    else chestRig(b, a, 'blast');
  } else {
    coreChest(b, BODY.back);
  }
  const part = b.group(plainMaterials());
  if (kind === 'fore' || kind === 'hand' || kind === 'upper') {
    g.matrixAutoUpdate = false;
    g.matrixWorldNeedsUpdate = true;
  }
  g.add(part);
  g.name = `implant:${id}`;
  return g;
}

const dressed = new WeakMap<Character, Map<PartId, THREE.Object3D[]>>();

/**
 * Shows the parts for `worn` on the baked contractor (and the core's spine always), hiding the rest.
 * Parts build lazily on first wear so dressing with any of the implants has zero upfront cost.
 */
export function dressBody(body: Character, worn: Iterable<ImplantId>): void {
  let parts = dressed.get(body);
  // A reset took them off: rebuild cleanly.
  const first = parts ? [...parts.values()][0]?.[0] : undefined;
  if (parts && first && first.parent === null) parts = undefined;
  if (!parts) {
    parts = new Map();
    dressed.set(body, parts);
  }
  const on = new Set<PartId>(worn);
  on.add('core');
  for (const id of on) {
    if (parts.has(id)) continue;
    const list: THREE.Object3D[] = [];
    for (const p of bodyPartSpecs(id)) {
      const g = buildBodyPart(id, p.kind, body);
      body.attachProp(p.bone, g, true);
      list.push(g);
    }
    parts.set(id, list);
  }
  for (const [id, list] of parts) for (const g of list) g.visible = on.has(id);
}

/**
 * Takes the parts off and frees their geometry, and the plain materials with it.
 */
export function undressBody(body: Character): void {
  const parts = dressed.get(body);
  if (!parts) return;
  dressed.delete(body);
  for (const list of parts.values()) {
    for (const g of list) {
      g.removeFromParent();
      g.traverse(o => (o as THREE.Mesh).geometry?.dispose());
    }
  }
  if (plain) for (const m of Object.values(plain)) m.dispose();
  plain = null;
}

// --- First person -------------------------------------------------------------------------------------------------

/** The viewmodel arm's bones (weapons/viewmodels/arms.ts): index 2 is the forearm's twist bone, 3 the hand. */
interface VmArm { bones: THREE.Bone[]; }
const VM_FORE = { half: 0.135, from: 0.105, rw: 0.05, re: 0.057, wide: 1.12 } as const;

const VM_LEFT_ARM_IDS: readonly ImplantId[] = [
  'bloodthirst', 'hellfire', 'berserk', 'frenzy',
  'hydraulicArm', 'recoilThrusters', 'steadyHand', 'bleeder', 'dashLoader', 'switchback',
];

const vmParts = new WeakMap<VmArm, Map<ImplantId, THREE.Object3D[]>>();
const vmMats = new WeakMap<Ctx['render'], ImplantMaterials>();

function buildVmParts(ctx: Ctx, arm: VmArm): Map<ImplantId, THREE.Object3D[]> {
  let mats = vmMats.get(ctx.render);
  if (!mats) {
    const lib = ctx.render.materials as { patch?: <T extends THREE.MeshStandardMaterial>(m: T) => T } | undefined;
    mats = makeMaterials(m => lib?.patch?.(m) ?? m);
    vmMats.set(ctx.render, mats);
  }
  const out = new Map<ImplantId, THREE.Object3D[]>();
  const twist = arm.bones[2]!, hand = arm.bones[3]!;
  const f: Fore = { len: VM_FORE.half * 2 - VM_FORE.from, rw: VM_FORE.rw, re: VM_FORE.re };
  for (const id of VM_LEFT_ARM_IDS) {
    const b = new Builder();
    buildForearm(b, id, f);
    const fore = b.group(mats);
    fore.matrixAutoUpdate = false;
    fore.matrix.copy(frame(new THREE.Vector3(0, 0, VM_FORE.from - VM_FORE.half), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0), VM_FORE.wide));
    twist.add(fore);
    const list: THREE.Object3D[] = [fore];
    if (id === 'berserk') {
      const hb = new Builder();
      berserkHand(hb);
      const knuckles = hb.group(mats);
      knuckles.matrixAutoUpdate = false;
      knuckles.matrix.copy(frame(new THREE.Vector3(0, -0.012, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)));
      hand.add(knuckles);
      list.push(knuckles);
    }
    out.set(id, list);
  }
  return out;
}

/**
 * Puts the active left-arm implant on the first-person viewmodel arm, or hides all (null).
 */
export function wearOnViewmodel(ctx: Ctx, leftArmImplant: ImplantId | null): void {
  const arm = (ctx.viewmodel as unknown as { armL?: VmArm } | undefined)?.armL;
  if (!arm?.bones?.[3]) return;
  let parts = vmParts.get(arm);
  if (!parts) {
    parts = buildVmParts(ctx, arm);
    vmParts.set(arm, parts);
  }
  for (const [id, list] of parts) for (const o of list) o.visible = id === leftArmImplant;
}
