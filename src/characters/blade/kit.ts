/**
 * Dresses the two swordsmen's bodies (docs/notes/duelists.md): every plate as its own piece on its own bone, handed to the
 * game's armour so it can be shot off (`EnemyManager.fitPlates` finds it by its slot, as an Elite's shell), the sword in the
 * right hand, sheaths, and the skirts and tassets that give way before a lifted thigh.
 *
 * Fitted once to each new body by the library, so a wave, the lab, a guest's copy and a sandbox all show the whole man.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { Character } from '../Character';
import type { ArchetypeDef } from '../archetypes';
import type { Socket } from '../format';
import type { HumanoidAnimator } from '../animation/index';
import { HumanoidBone as B } from '../rig';
import { plateFinish } from '../plateFinish';
import { registerLook, type EliteLook } from '../elite/kit';
import { BLADE_SLOTS, bladeSlots, type BladeId, type BladeSlot, type IncumbentSlot, type RetainerSlot } from './ids';
import { knightPiece } from './knight';
import type { V3 } from './mesher';
import { samuraiPiece, samuraiScabbards } from './samurai';
import { greatsword, odachi, SWORDS } from './swords';

interface Built {
  solid: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
  offset: [number, number, number];
  size: [number, number, number];
}

export interface BladeLook {
  readonly id: BladeId;
  readonly look: EliteLook;
  /** In the right hand; its own space is swords.ts's. */
  readonly sword: THREE.Mesh;
  /** The edge alight (the Retainer), the channel down the blade (the Incumbent). */
  readonly hot: THREE.Mesh;
  /** Where the sword sits in a hand nobody is posing. */
  readonly rest: { p: THREE.Vector3; q: THREE.Quaternion };
  readonly scale: number;
  /** Panels that swing at the waist, and the point they swing from, in the hips' space. */
  readonly hinges: readonly { slot: BladeSlot; at: THREE.Vector3; side: -1 | 0 | 1; back: boolean }[];
}

const looks = new WeakMap<object, BladeLook>();
export const bladeLook = (char: object): BladeLook | null => looks.get(char) ?? null;

/** What a shattered piece of each suit is painted with. */
export const BLADE_PAINT = {
  ot_retainer: { body: 0x16181e, rib: 0x610c15, edge: 0x4d5562, bolt: 0x9aa5b2, stripe: 0xa1202b },
  ot_incumbent: { body: 0x3b434e, rib: 0x1d2127, edge: 0x7d8896, bolt: 0xa9b4c1, stripe: 0x9fd0ff },
} as const;

const EYES = { ot_retainer: [3.6, 0.2, 0.07], ot_incumbent: [1.2, 2.1, 3.3] } as const;
const EDGE = { ot_retainer: [3.4, 0.24, 0.06], ot_incumbent: [0.9, 1.7, 2.7] } as const;

let armour: THREE.Material | null = null;
const lights = new Map<string, THREE.MeshBasicMaterial>();

const light = (key: string, c: readonly [number, number, number]): THREE.MeshBasicMaterial => {
  let m = lights.get(key);
  if (!m) lights.set(key, m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]), toneMapped: false, fog: false }));
  return m;
};

/** Each triangle's own roughness and metal (`aSurf`), under the grain, scuffs and cracks every plate in the game has. */
function armourMaterial(ctx: Ctx): THREE.Material {
  if (armour) return armour;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6 });
  m.name = 'blade-armour';
  m.onBeforeCompile = shader => {
    plateFinish(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSurf;\nvarying vec2 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = aSurf;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurf;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vSurf.x > 0.001) roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vSurf.x > 0.001) metalnessFactor = vSurf.y;');
  };
  m.customProgramCacheKey = () => 'blade-armour';
  return armour = ctx.render.materials.patch(m);
}

const cache = new Map<BladeId, Map<BladeSlot, Built>>();

/** Every piece of a suit, seated on its bone and scaled to the body. Made once. */
export function bladePieces(id: BladeId, bind: readonly THREE.Vector3[], scale: number): Map<BladeSlot, Built> {
  let out = cache.get(id);
  if (out) return out;
  cache.set(id, out = new Map());
  for (const slot of bladeSlots(id)) {
    const piece = id === 'ot_retainer' ? samuraiPiece(slot as RetainerSlot) : knightPiece(slot as IncumbentSlot);
    const { solid, glow } = piece.build();
    solid.scale(scale, scale, scale);
    glow?.scale(scale, scale, scale);
    solid.computeBoundingBox();
    const centre = solid.boundingBox!.getCenter(new THREE.Vector3());
    const size = solid.boundingBox!.getSize(new THREE.Vector3()).toArray();
    solid.translate(-centre.x, -centre.y, -centre.z);
    solid.computeBoundingBox();
    solid.computeBoundingSphere();
    glow?.translate(-centre.x, -centre.y, -centre.z);
    out.set(slot, { solid, glow, size, offset: centre.sub(bind[BLADE_SLOTS[id][slot]![0]]!).toArray() });
  }
  return out;
}

interface SwordGeometry { sword: THREE.BufferGeometry; hot: THREE.BufferGeometry }
const swordCache = new Map<BladeId, SwordGeometry>();
function swordGeometry(id: BladeId): SwordGeometry {
  let g = swordCache.get(id);
  if (!g) {
    const made = id === 'ot_retainer' ? odachi() : greatsword();
    swordCache.set(id, g = { sword: made.sword.build(0.5).solid, hot: made.hot.build().glow! });
  }
  return g;
}

/** A sword on its own, for a page or a hand that has let go of it. */
export function swordMesh(ctx: Ctx, id: BladeId): { sword: THREE.Mesh; hot: THREE.Mesh } {
  const g = swordGeometry(id);
  const sword = new THREE.Mesh(g.sword, armourMaterial(ctx));
  sword.name = 'bladeSword';
  sword.castShadow = true;
  const hot = new THREE.Mesh(g.hot, light(`edge:${id}`, EDGE[id]));
  hot.name = 'bladeSwordHot';
  hot.userData.dropWith = true;
  hot.visible = id === 'ot_incumbent';
  sword.add(hot);
  return { sword, hot };
}

const HINGES: Record<BladeId, readonly { slot: BladeSlot; at: V3; side: -1 | 0 | 1; back: boolean }[]> = {
  ot_retainer: [
    { slot: 'skirtFront', at: [0, 1.02, 0.165], side: 0, back: false },
    { slot: 'skirtL', at: [0.17, 1.02, 0.06], side: 1, back: false },
    { slot: 'skirtR', at: [-0.17, 1.02, 0.06], side: -1, back: false },
    { slot: 'skirtBack', at: [0, 1.02, -0.165], side: 0, back: true },
  ],
  ot_incumbent: [
    { slot: 'tassetL', at: [0.158, 0.9, 0.16], side: 1, back: false },
    { slot: 'tassetR', at: [-0.158, 0.9, 0.16], side: -1, back: false },
  ],
};

export function fitBlade(ctx: Ctx, c: Character, def: ArchetypeDef, sockets: Record<string, Socket>): void {
  const id = def.id as BladeId;
  const scale = def.proportions.scale;
  const bind: THREE.Vector3[] = [];
  c.rig.bones.forEach((b, i) => {
    bind[i] = new THREE.Vector3(...b.offset);
    if (b.parent >= 0) bind[i]!.add(bind[b.parent]!);
  });
  const look: EliteLook = {
    id, plates: new Map(), helmet: null, gun: null, barrels: null, belt: null, wings: null, shield: null, held: null, gear: null,
    adaptations: new Map(), on: new Set(),
  };
  registerLook(c, look);
  const metal = armourMaterial(ctx);
  for (const [slot, p] of bladePieces(id, bind, scale)) {
    const mesh = new THREE.Mesh(p.solid, metal);
    mesh.name = `bladePlate_${slot}`;
    mesh.castShadow = true;
    mesh.userData.bloodGear = { w: p.size[0], h: p.size[1], depth: p.size[2] };
    if (p.glow) {
      const g = new THREE.Mesh(p.glow, light(`eyes:${id}`, EYES[id]));
      g.name = `bladePlate_${slot}Glow`;
      g.userData.dropWith = true;
      mesh.add(g);
    }
    const bone = BLADE_SLOTS[id][slot]![0];
    mesh.position.set(...p.offset);
    c.attachProp(bone, mesh);
    look.plates.set(slot, { mesh, geometry: p.solid, material: metal, bone, offset: p.offset, tilt: [0, 0, 0], size: p.size });
  }

  const { sword, hot } = swordMesh(ctx, id);
  sword.scale.setScalar(scale);
  const sock = sockets.handR;
  const rest = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  if (sock) {
    rest.p.set(...sock.pos);
    // The socket's Y is the thumb's side and its Z the way the knuckles go: a blade held in a fist leans a third of the way over.
    rest.q.set(...sock.rot).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6));
  }
  sword.position.copy(rest.p);
  sword.quaternion.copy(rest.q);
  c.attachProp(B.handR, sword);
  sword.scale.setScalar(scale);

  if (id === 'ot_retainer') {
    const g = samuraiScabbards().build(0.5).solid;
    g.scale(scale, scale, scale);
    g.translate(-bind[B.hips]!.x, -bind[B.hips]!.y, -bind[B.hips]!.z);
    const saya = new THREE.Mesh(g, metal);
    saya.name = 'bladeScabbards';
    saya.castShadow = true;
    c.attachProp(B.hips, saya);
    saya.scale.setScalar(1);
  }

  const blade: BladeLook = {
    id, look, sword, hot, rest, scale,
    hinges: HINGES[id].map(h => ({ slot: h.slot, side: h.side, back: h.back, at: new THREE.Vector3(...h.at).multiplyScalar(scale).sub(bind[B.hips]!) })),
  };
  looks.set(c, blade);
  (c.anim as unknown as HumanoidAnimator).onTick = () => swingSkirts(c, blade);
}

/** Squares him up as he comes out of the pool. */
export function refitBlade(c: Character): void {
  const b = looks.get(c);
  if (!b) return;
  b.sword.visible = true;
  b.sword.position.copy(b.rest.p);
  b.sword.quaternion.copy(b.rest.q);
  b.sword.scale.setScalar(b.scale);
  b.hot.visible = b.id === 'ot_incumbent';
  (c.anim as unknown as HumanoidAnimator).onTick = () => swingSkirts(c, b);
}

const _thigh = [new THREE.Vector3(), new THREE.Vector3()] as const;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

/** The skirts and tassets hang from the waist and are pushed up by whichever thigh is under them. */
function swingSkirts(c: Character, b: BladeLook): void {
  for (const s of [0, 1] as const) _thigh[s].set(0, -1, 0).applyQuaternion(c.bones[s ? B.thighR : B.thighL]!.quaternion);
  const pitch = (i: 0 | 1) => Math.atan2(_thigh[i].z, -_thigh[i].y);
  const splay = (i: 0 | 1) => Math.atan2(_thigh[i].x, -_thigh[i].y) * (i ? -1 : 1);
  const pl = pitch(0), pr = pitch(1);
  for (const h of b.hinges) {
    const m = b.look.plates.get(h.slot);
    if (!m || m.mesh.parent !== c.bones[m.bone]) continue;
    let x = 0, z = 0;
    if (h.back) x = Math.min(1.1, Math.max(0, -Math.min(pl, pr)) * 0.75);
    else if (h.side === 0) x = -Math.min(1.35, Math.max(0, pl, pr) * 0.7);
    else {
      const i = h.side > 0 ? 0 : 1, p = i ? pr : pl;
      x = p > 0 ? -Math.min(1.45, p * 0.86) : Math.min(0.5, -p * 0.4);
      z = h.side * Math.min(0.9, Math.max(0, splay(i)) * 0.95 + Math.max(0, p) * 0.08);
    }
    _q.setFromEuler(_e.set(x, 0, z));
    m.mesh.quaternion.copy(_q);
    m.mesh.position.copy(_v.set(...(m.offset as [number, number, number])).sub(h.at).applyQuaternion(_q)).add(h.at);
  }
}

export { SWORDS };
