/**
 * OWNER: the SURVIVAL builder. What the survival side hangs on a body. The adaptations' gear (coated suit, hip
 * extinguisher, flash shutter, bolt-on visor) is the models builder's, worn through `setEliteAdaptation`; made here are only
 * what that has no part for: the hose and nozzle he takes in hand, a dead Corpsman's pack, and the bolt-on visor as a plate
 * that can be shot off (a copy of the models' piece). Everything is built once a body and shown or hidden, so nothing is
 * made in a fight.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { eliteLook, setEliteAdaptation, type EliteAdaptation } from '../../../characters/elite/kit';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CharacterInstance, Ctx } from '../../../core/contracts';

const BLACK = 0x0e1014;
const PLATE = 0x1b1f27;
const EDGE = 0x39404c;
const CAN = 0x7a1010;
const FOIL = 0x8c96a4;

// ---------------------------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------------------------

/** A flat outline with bevelled edges, `depth` thick, centred. Front +Z. */
function slab(points: readonly (readonly [number, number])[], depth: number, bevel: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) s.lineTo(points[i]![0], points[i]![1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

function paint(g: THREE.BufferGeometry, color: number, at: readonly [number, number, number] = [0, 0, 0], rot: readonly [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  out.rotateX(rot[0]);
  out.rotateY(rot[1]);
  out.rotateZ(rot[2]);
  out.translate(at[0], at[1], at[2]);
  out.computeVertexNormals();
  const c = new THREE.Color(color);
  const n = out.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

let lit: THREE.Material | null = null;
let litOwner: object | null = null;
let glow: THREE.MeshBasicMaterial | null = null;

function material(ctx: Ctx): THREE.Material {
  const owner = ctx.render?.materials ?? null;
  if (!lit || litOwner !== owner) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.35, roughness: 0.55 });
    lit = owner?.patch(m) ?? m;
    litOwner = owner;
  }
  return lit;
}

const redGlow = (): THREE.MeshBasicMaterial => (glow ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.16, 0.08), toneMapped: false }));

function mesh(ctx: Ctx, parts: THREE.BufferGeometry[], name: string, lines: THREE.BufferGeometry[] = []): THREE.Mesh {
  const m = new THREE.Mesh(mergeGeometries(parts, false) ?? new THREE.BufferGeometry(), material(ctx));
  m.name = name;
  m.castShadow = true;
  if (lines.length) {
    const g = mergeGeometries(lines.map(l => (l.index ? l.toNonIndexed() : l)), false);
    if (g) m.add(new THREE.Mesh(g, redGlow()));
  }
  ctx.render?.registerBatchedProp?.(m);
  return m;
}

const line = (w: number, h: number, at: readonly [number, number, number]): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(w, h);
  g.translate(at[0], at[1], at[2]);
  return g;
};

/** The nozzle in his hand: a grip, a short lance and a wide mouth, front +Z. */
function nozzle(ctx: Ctx): THREE.Mesh {
  const horn = new THREE.CylinderGeometry(0.036, 0.016, 0.09, 10);
  horn.rotateX(Math.PI / 2);
  const pipe = new THREE.CylinderGeometry(0.016, 0.016, 0.2, 8);
  pipe.rotateX(Math.PI / 2);
  return mesh(ctx, [
    paint(pipe, EDGE, [0, 0.02, 0.08]),
    paint(horn, BLACK, [0, 0.02, 0.22]),
    paint(slab([[-0.014, -0.045], [0.014, -0.045], [0.018, 0.03], [-0.018, 0.03]], 0.026, 0.004), BLACK, [0, -0.015, 0], [0.2, 0, 0]),
    paint(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), CAN, [0, 0.02, -0.02], [Math.PI / 2, 0, 0]),
  ], 'svNozzle', [line(0.04, 0.006, [0, 0.058, 0.2])]);
}

/** One link of the hose, along +Z from 0 to 1: scaled to its length each frame. */
function hose(ctx: Ctx): THREE.Mesh {
  const g = new THREE.CylinderGeometry(0.016, 0.016, 1, 6, 1, true);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, 0.5);
  const m = mesh(ctx, [paint(g, 0x14161a)], 'svHose');
  m.frustumCulled = false;
  return m;
}

/** The bolt-on visor: a thick faceted face plate with one narrow lit slit and four bolts. */
function visorPlate(ctx: Ctx): THREE.Mesh {
  const parts = [
    paint(slab([[-0.09, -0.055], [-0.045, -0.078], [0.045, -0.078], [0.09, -0.055], [0.096, 0.04], [0.05, 0.062], [-0.05, 0.062], [-0.096, 0.04]], 0.022, 0.007), PLATE),
    paint(slab([[-0.075, -0.008], [0.075, -0.008], [0.075, 0.008], [-0.075, 0.008]], 0.012, 0.002), BLACK, [0, 0.008, 0.016]),
  ];
  for (const x of [-0.072, 0.072]) {
    for (const y of [-0.036, 0.038]) {
      const bolt = new THREE.CylinderGeometry(0.009, 0.011, 0.014, 6);
      bolt.rotateX(Math.PI / 2);
      parts.push(paint(bolt, FOIL, [x, y, 0.02]));
    }
  }
  return mesh(ctx, parts, 'svVisor', [line(0.11, 0.006, [0, 0.008, 0.0235])]);
}

/** A medic's pack with a lit cross, taken off the dead Corpsman. */
function pack(ctx: Ctx): THREE.Mesh {
  const parts = [
    paint(slab([[-0.13, -0.14], [0.13, -0.14], [0.13, 0.11], [0.09, 0.15], [-0.09, 0.15], [-0.13, 0.11]], 0.08, 0.012), PLATE, [0, 0.07, -0.2]),
    paint(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), FOIL, [-0.09, 0.12, -0.25]),
    paint(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), CAN, [0.09, 0.12, -0.25]),
  ];
  const cross = [line(0.035, 0.11, [0, 0, 0]), line(0.11, 0.035, [0, 0, 0])];
  for (const c of cross) {
    c.rotateY(Math.PI);
    c.translate(0, 0.09, -0.256);
  }
  return mesh(ctx, parts, 'svPack', cross);
}

// ---------------------------------------------------------------------------------------------------------------------------
// On a body
// ---------------------------------------------------------------------------------------------------------------------------

interface Worn {
  visor?: THREE.Mesh;
  pack?: THREE.Mesh;
  nozzle?: THREE.Mesh;
  hoseA?: THREE.Mesh;
  hoseB?: THREE.Mesh;
}

const worn = new WeakMap<CharacterInstance, Worn>();
const of = (char: CharacterInstance): Worn => {
  let w = worn.get(char);
  if (!w) worn.set(char, w = {});
  return w;
};

/** The head's scale against a 1.85 m man. */
const size = (char: CharacterInstance): number => (char.rig?.height ?? 1.85) / 1.85;

/** Hangs `m` on a bone if it is not there already (a pooled body drops its extras when it is reused). */
function hang(char: CharacterInstance, bone: number, m: THREE.Mesh): void {
  if (m.parent !== char.bones[bone]) char.attachProp?.(bone, m, true);
  m.visible = true;
}

/** One adaptation's gear on or off. A body with no Elite look (its model did not load) wears nothing. */
export function wear(char: CharacterInstance, kind: Exclude<EliteAdaptation, 'visorArmour'>, on: boolean): boolean {
  return setEliteAdaptation(char, kind, on);
}

/** Where the face is, off the head bone, on a body with no visor of its own to copy. */
const FACE = { y: 0.076, z: 0.147 };

/**
 * The bolt-on visor's own mesh for this body, on his face: a copy of the models' piece, so it can be shot off and fly like
 * any plate and the body still has its own for next time. Null for a body that cannot hang one.
 */
export function visorMesh(ctx: Ctx, char: CharacterInstance): THREE.Mesh | null {
  if (!char.bones?.length || !char.attachProp) return null;
  const w = of(char);
  const head = char.bones[B.head]!;
  // One shot off is flying about as debris: this body gets another.
  if (w.visor && w.visor.parent && w.visor.parent !== head) w.visor = undefined;
  let m = w.visor;
  if (!m) {
    const own = eliteLook(char)?.adaptations.get('visorArmour')?.[0];
    if (own) {
      m = own.clone();
      m.material = own.material;
    } else {
      m = visorPlate(ctx);
      m.scale.setScalar(size(char));
      m.position.set(0, FACE.y * size(char), FACE.z * size(char));
    }
    m.name = 'svVisor';
    ctx.render?.registerBatchedProp?.(m);
    m.userData.home = { p: m.position.clone(), q: m.quaternion.clone(), s: m.scale.clone() };
    w.visor = m;
  }
  // Back where it belongs, whatever a last life as debris did to it.
  const home = m.userData.home as { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 };
  m.position.copy(home.p);
  m.quaternion.copy(home.q);
  m.scale.copy(home.s);
  hang(char, B.head, m);
  return m;
}

export function hideVisor(char: CharacterInstance): void {
  const m = worn.get(char)?.visor;
  if (m && m.parent === char.bones[B.head]) m.visible = false;
}

/** The dead Corpsman's pack on a new back. */
export function wearPack(ctx: Ctx, char: CharacterInstance, on: boolean): void {
  const w = of(char);
  if (!on) {
    if (w.pack) w.pack.visible = false;
    return;
  }
  if (!char.bones?.length || !char.attachProp) return;
  const m = (w.pack ??= pack(ctx));
  m.scale.setScalar(size(char));
  hang(char, B.chest, m);
}

const _hip = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _inv = new THREE.Matrix4();
const _q = new THREE.Quaternion();

/**
 * The nozzle in his left hand, pointed at `target` (world), with the hose back to the hip. Call every frame while he sprays.
 * Returns the nozzle's mouth in `out`.
 */
export function holdNozzle(ctx: Ctx, char: CharacterInstance, target: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const hand = char.bones?.[B.handL];
  const hips = char.bones?.[B.hips];
  if (!hand || !hips || !char.root) return out.copy(target);
  const w = of(char);
  const n = (w.nozzle ??= nozzle(ctx));
  const a = (w.hoseA ??= hose(ctx));
  const b = (w.hoseB ??= hose(ctx));
  const root = char.root;
  // In the body's own space, so they go with it and are put away by hiding.
  for (const m of [n, a, b]) {
    if (m.parent !== root) root.add(m);
    m.visible = true;
  }
  root.updateWorldMatrix(true, false);
  _inv.copy(root.matrixWorld).invert();
  hand.getWorldPosition(_hand);
  hips.getWorldPosition(_hip);
  _dir.subVectors(target, _hand).normalize();
  out.copy(_hand).addScaledVector(_dir, 0.27 * size(char));
  _hand.applyMatrix4(_inv);
  n.position.copy(_hand);
  _mid.copy(target).applyMatrix4(_inv).sub(_hand).normalize();
  n.quaternion.setFromUnitVectors(_z, _mid);
  _hip.applyMatrix4(_inv);
  _hip.x += 0.2 * size(char);
  _mid.addVectors(_hip, _hand).multiplyScalar(0.5);
  _mid.y -= 0.18;
  _mid.x += 0.1;
  stretch(a, _hip, _mid);
  stretch(b, _mid, _hand);
  return out;
}

function stretch(m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  m.position.copy(from);
  _dir.subVectors(to, from);
  const len = _dir.length();
  m.scale.set(1, 1, Math.max(0.001, len));
  m.quaternion.copy(_q.setFromUnitVectors(_z, _dir.divideScalar(len || 1)));
}

export function stowNozzle(char: CharacterInstance): void {
  const w = worn.get(char);
  if (!w) return;
  for (const m of [w.nozzle, w.hoseA, w.hoseB]) if (m) m.visible = false;
}

/** Everything of ours off a body (it is being reused). */
export function strip(char: CharacterInstance): void {
  stowNozzle(char);
  const w = worn.get(char);
  if (w?.pack) w.pack.visible = false;
  hideVisor(char);
}
