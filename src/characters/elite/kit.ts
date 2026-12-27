/**
 * What an Elite body wears and works beyond its baked model and the props its archetype mounts
 * (docs/notes/elite-looks.md). The library fits it once to each new body (`fitElite`) and squares it up at every spawn
 * (`refitElite`), so every way a body can appear (a wave, the lab, a guest's replica, a sandbox) shows the whole unit:
 *
 *  - the shell of individually baked plates, which `bindElitePlates` hands to the game's armour
 *    so they shoot off;
 *  - the minigun's barrel cluster, and the belt from his back pack to the gun;
 *  - the Bulwark's two shield wings;
 *  - the thin gear that gives a role its outline (the Marksman's rifle case, the Breacher's ram, the Corpsman's drip
 *    frame and the Advisor's cloth cape). The rigid pieces have their own hit surfaces.
 *  - the adaptations, off until asked for: the coated fire suit, the hip extinguisher, the flash shutter, the bolt-on
 *    visor armour.
 *
 * What moves the barrels and the wings in a fight is the game (enemies/outpost/elite/body.ts); `poseEliteWings` and
 * `spinEliteBarrels` are for pages with no enemy behind the body.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { Character } from '../Character';
import type { ArchetypeDef } from '../archetypes';
import type { Socket } from '../format';
import { HumanoidBone as B } from '../rig';
import type { HumanoidAnimator } from '../animation/index';
import { lampCeiling } from '../material';
import { plateFinish } from '../plateFinish';
import { capeGeometry, layCape } from './cape';
import { ELITE_CARRY } from './carry';
import { ELITE_SHIELD_WORLD } from './dims';
import {
  beltLink, boltVisor, breachRam, dripFrame, extinguisher, fireMantle, fireWrap, flashShutter,
  heldRound, rifleCase, type ElitePiece,
} from './geometry';
import type { BladeId } from '../blade/ids';
import type { EliteId } from './ids';
import { hasRigidGear, SHELL, type EliteSlot } from './shell';
import { readShell } from './readShell';
export type { EliteSlot } from './shell';

export type EliteAdaptation = 'coating' | 'extinguisher' | 'flashVisor' | 'visorArmour';
export const ELITE_ADAPTATIONS: readonly EliteAdaptation[] = ['coating', 'extinguisher', 'flashVisor', 'visorArmour'];

export interface EliteMount {
  /** The plate's own mesh, in its bone's space, and its unbloodied material. */
  mesh: THREE.Mesh;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  bone: number;
  offset: readonly [number, number, number];
  tilt: readonly [number, number, number];
  /** Width, height, depth, for the shards. */
  size: readonly [number, number, number];
}

const BELT_LINKS = 30;

export interface EliteLook {
  readonly id: EliteId | BladeId;
  readonly plates: Map<EliteSlot, EliteMount>;
  /** The worn helmet (or visor), if the archetype has one. */
  helmet: THREE.Mesh | null;
  gun: THREE.Mesh | null;
  barrels: THREE.Mesh | null;
  belt: THREE.InstancedMesh | null;
  /** The wing on his left first, then the right. */
  wings: readonly [THREE.Mesh, THREE.Mesh] | null;
  shield: THREE.Mesh | null;
  /** What his free hand holds while he reloads: shown by the animator, hidden otherwise. */
  held: THREE.Mesh | null;
  /** The role's own outline gear: a case, a ram, a drip frame or a cape. */
  gear: THREE.Mesh | null;
  readonly adaptations: Map<EliteAdaptation, THREE.Mesh[]>;
  readonly on: Set<EliteAdaptation>;
}

const looks = new WeakMap<object, EliteLook>();

export const eliteLook = (char: object): EliteLook | null => looks.get(char) ?? null;

/** Another suit of the same kind of plates (characters/blade): fitted, shot off and put back by the same code. */
export const registerLook = (char: object, look: EliteLook): void => void looks.set(char, look);

/** What the library lends the fit: a mesh of a baked prop it has loaded, and that prop's sockets. */
export interface PropSource {
  shell?: Uint8Array;
  make(model: string): THREE.Mesh | null;
  sockets(model: string): Record<string, Socket>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared geometry, materials and measurements
// ---------------------------------------------------------------------------------------------------------------------

let glowMaterial: THREE.MeshBasicMaterial | null = null;
const redMaterial = (): THREE.MeshBasicMaterial => (glowMaterial ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.14, 0.08), toneMapped: false, fog: false }));

/** How the library lights Elite models: little shine and a ceiling on lamp light, so they stay black under a weapon
 * light, with a firmer blue edge so they still part from the dark. */
export const ELITE_SURFACE = { spec: 0.24, rim: 0.4, most: 1.2 } as const;

/** A flat-faceted material for the code-built pieces, its shine cut as the models' is. */
function matte(ctx: Ctx, roughness: number, metalness: number, armor = false): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: !armor, side: THREE.DoubleSide, roughness, metalness });
  m.onBeforeCompile = shader => {
    if (armor) plateFinish(shader);
    const held = lampCeiling(ELITE_SURFACE.most.toFixed(2));
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.directSpecular *= ${ELITE_SURFACE.spec.toFixed(3)};\n${held}`);
  };
  if (armor) m.customProgramCacheKey = () => 'elite-armor';
  return ctx.render.materials.patch(m);
}

let plate: THREE.Material | null = null;
const eliteMaterial = (ctx: Ctx): THREE.Material => (plate ??= matte(ctx, 0.74, 0.35));

let armorMaterial: THREE.Material | null = null;
let coat: THREE.Material | null = null;
/** The fire suit: a duller, paler weave over the black plate. */
const coatedMaterial = (ctx: Ctx): THREE.Material => (coat ??= matte(ctx, 0.88, 0.2));

const pieces = new Map<string, ElitePiece>();
function piece(key: string, build: () => ElitePiece): ElitePiece {
  let p = pieces.get(key);
  if (!p) pieces.set(key, (p = build()));
  return p;
}

/** A mesh of a built piece: the lit solid, with its red lines as a child that goes wherever it goes. */
export function pieceMesh(ctx: Ctx, p: ElitePiece, name: string, material: THREE.Material = eliteMaterial(ctx)): THREE.Mesh {
  const mesh = new THREE.Mesh(p.solid, material);
  mesh.name = name;
  mesh.castShadow = true;
  if (p.glow) {
    const g = new THREE.Mesh(p.glow, redMaterial());
    g.name = `${name}Glow`;
    g.userData.dropWith = true;
    mesh.add(g);
  }
  return mesh;
}

interface Measured {
  /** Front and back of the body at the chest, and the face's front at eye height: from the bone, metres. */
  chestFront: number;
  chestBack: number;
  faceFront: number;
}

const measured = new Map<string, Measured>();

/** Reads the baked mesh once per body: where a plate has to sit to clear what is under it. */
function measure(c: Character, id: string, bind: readonly THREE.Vector3[], helmet: THREE.Mesh | null, scale: number): Measured {
  let m = measured.get(id);
  if (m) return m;
  const pos = c.mesh.geometry.getAttribute('position');
  const chest = bind[B.chest]!, head = bind[B.head]!;
  let front = 0, back = 0, face = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(x);
    if (ax < 0.11 * scale) {
      if (y > chest.y + 0.06 * scale && y < chest.y + 0.19 * scale) {
        front = Math.max(front, z);
        back = Math.min(back, z);
      }
    }
    if (ax < 0.04 * scale && y > head.y + 0.07 * scale && y < head.y + 0.12 * scale) face = Math.max(face, z);
  }
  if (helmet) {
    const g = helmet.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    face = Math.max(face, head.z + g.boundingBox!.max.z * scale);
  }
  m = {
    chestFront: front - chest.z,
    chestBack: back - chest.z,
    faceFront: face - head.z,
  };
  measured.set(id, m);
  return m;
}

const mirrored = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** The wing for the other side: the same geometry flipped in x, wound back the right way. */
function mirrorGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = mirrored.get(g);
  if (out) return out;
  out = g.clone();
  for (const name of ['position', 'normal']) {
    const a = out.getAttribute(name);
    if (!a) continue;
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  const index = out.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  mirrored.set(g, out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Outline gear
// ---------------------------------------------------------------------------------------------------------------------

/** The cloth cape passes rounds. */
function advisorCape(ctx: Ctx, c: Character, scale: number): THREE.Mesh {
  // His cape has its own geometry (it is laid for him alone) and is not batched.
  const g = capeGeometry();
  const cape = new THREE.Mesh(g.sheet, eliteMaterial(ctx));
  cape.name = 'eliteCape';
  cape.castShadow = true;
  cape.frustumCulled = false;
  const line = new THREE.Mesh(g.line, redMaterial());
  line.name = 'eliteCapeGlow';
  line.frustumCulled = false;
  cape.add(line);
  c.attachProp(B.chest, cape);
  cape.onBeforeRender = () => layCape(g, cape.matrixWorld, c.root.matrixWorld.elements[13]!, scale);
  // Laid once now, so it hangs right before anything has drawn it.
  c.root.updateMatrixWorld(true);
  layCape(g, cape.matrixWorld, c.root.matrixWorld.elements[13]!, scale);
  return cape;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fitting
// ---------------------------------------------------------------------------------------------------------------------

/** What each puts back in his gun by hand. The minigun is only cleared, and the Bulwark's other hand has the shield. */
const RELOADS: Partial<Record<EliteId, Parameters<typeof heldRound>[0]>> = {
  elite_trooper: 'mag', elite_smg: 'mag', elite_gunner: 'drum', elite_lmg: 'box', elite_rocketeer: 'rocket', elite_sniper: 'mag',
  elite_warden: 'mag', elite_flamer: 'cell', elite_advisor: 'mag',
};

/** The world-bind position of every rig bone of a freshly built body (its bones are at rest). */
function bindOf(c: Character): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  c.rig.bones.forEach((b, i) => {
    out[i] = new THREE.Vector3(...b.offset);
    if (b.parent >= 0) out[i]!.add(out[b.parent]!);
  });
  return out;
}

/** Builds the kit onto one new body. Call once, after its archetype's props are mounted. */
export function fitElite(ctx: Ctx, c: Character, def: ArchetypeDef, source: PropSource): void {
  const id = def.id as EliteId;
  const scale = def.proportions.scale;
  const bulk = def.proportions.bulk;
  const bind = bindOf(c);
  const named = (model: string) => (c.props.find(p => p.object.name === model)?.object as THREE.Mesh | undefined) ?? null;
  const headProp = def.props.find(p => p.socket === 'head');
  const gunProp = def.props.find(p => p.socket === 'handR');
  const helmet = headProp ? named(headProp.model) : null;
  const look: EliteLook = {
    id, plates: new Map(), helmet, gun: gunProp ? named(gunProp.model) : null, barrels: null, belt: null, wings: null,
    shield: null, held: null, gear: null, adaptations: new Map(), on: new Set(),
  };
  looks.set(c, look);
  const m = measure(c, id, bind, helmet, scale);

  const mount = (slot: EliteSlot, bone: number, p: ElitePiece, offset: [number, number, number], tilt: [number, number, number], size: [number, number, number]) => {
    const mesh = pieceMesh(ctx, p, `elitePlate_${slot}`, armorMaterial ??= matte(ctx, 0.68, 0.35, true));
    // Blood from wounds under its face is painted on it (gore/gearBlood.ts), as on the game's own plates.
    mesh.userData.bloodGear = { w: size[0], h: size[1], depth: size[2] };
    ctx.render.registerBatchedProp?.(mesh);
    mesh.position.set(...offset);
    mesh.rotation.set(...tilt);
    c.attachProp(bone, mesh);
    look.plates.set(slot, { mesh, geometry: p.solid, material: mesh.material as THREE.Material, bone, offset, tilt, size });
  };

  const heavy = id === 'elite_brute';
  if (source.shell) {
    for (const [slot, p] of readShell(source.shell, id, bind, scale)) {
      mount(slot, SHELL[slot][0], p, p.offset, [0, 0, 0], p.size);
    }
  }

  if (id === 'elite_brute' && look.gun) {
    const barrels = source.make('eliteMinigunBarrels');
    const seat = source.sockets(look.gun.name).barrels;
    if (barrels && seat) {
      barrels.position.set(seat.pos[0] / scale, seat.pos[1] / scale, seat.pos[2] / scale);
      barrels.userData.dropWith = true;
      look.gun.add(barrels);
      look.barrels = barrels;
    }
    const drum = named('eliteDrum');
    const feed = source.sockets(look.gun.name).feed;
    const outlet = source.sockets('eliteDrum').outlet;
    if (drum && feed && outlet) look.belt = ammoBelt(ctx, c, look, drum, new THREE.Vector3(...outlet.pos).divideScalar(scale), new THREE.Vector3(...feed.pos).divideScalar(scale));
  }

  if (id === 'elite_riot') {
    const shield = named('eliteShield');
    const wingL = source.make('eliteShieldWing');
    const sockets = source.sockets('eliteShield');
    if (shield && wingL && sockets.hingeL && sockets.hingeR) {
      const wingR = new THREE.Mesh(mirrorGeometry(wingL.geometry), wingL.material);
      wingR.name = 'eliteShieldWing';
      wingR.castShadow = true;
      ctx.render.registerBatchedProp?.(wingR);
      for (const [wing, seat] of [[wingL, sockets.hingeL], [wingR, sockets.hingeR]] as const) {
        wing.position.set(seat.pos[0] / scale, seat.pos[1] / scale, seat.pos[2] / scale);
        wing.userData.dropWith = true;
        shield.add(wing);
      }
      look.shield = shield;
      look.wings = [wingL, wingR];
    }
  }

  if (hasRigidGear(id)) {
    const rifle = id === 'elite_sniper', ram = id === 'elite_gunner';
    const gear = piece(`gear:${id}`, () => {
      const p = rifle ? rifleCase(1.42) : ram ? breachRam() : dripFrame();
      for (const g of [p.solid, p.glow]) g?.scale(scale, scale, scale);
      p.solid.computeBoundingBox();
      return p;
    });
    const offset: [number, number, number] = rifle ? [0.045 * scale, 0.2 * scale, -0.228 * scale]
      : ram ? [0, 0.262 * scale, -0.24 * scale] : [0, 0, m.chestBack + 0.04 * scale];
    mount('gear', B.chest, gear, offset, [0, 0, rifle ? -0.7 : 0], gear.solid.boundingBox!.getSize(new THREE.Vector3()).toArray());
    look.gear = look.plates.get('gear')!.mesh;
    look.gear.name = rifle ? 'eliteRifleCase' : ram ? 'eliteRam' : 'eliteDripFrame';
  } else if (id === 'elite_advisor') look.gear = advisorCape(ctx, c, scale);

  // The adaptations: built now, worn only when asked (`setEliteAdaptation`).
  const attach = (kind: EliteAdaptation, mesh: THREE.Mesh, bone: number) => {
    let list = look.adaptations.get(kind);
    if (!list) look.adaptations.set(kind, (list = []));
    mesh.userData.eliteBone = bone;
    ctx.render.registerBatchedProp?.(mesh);
    list.push(mesh);
  };
  const shoulderY = bind[B.upperArmL]!.y - bind[B.chest]!.y;
  const shoulderW = bind[B.upperArmL]!.x * 2;
  const depth = Math.max(0.16, m.chestFront - m.chestBack) * 0.86;
  const mantle = pieceMesh(ctx, piece(`mantle:${id}`, () => fireMantle(shoulderW + 0.1 * scale, depth)), 'eliteMantle', coatedMaterial(ctx));
  mantle.position.set(0, shoulderY + 0.045 * scale, (m.chestFront + m.chestBack) * 0.35);
  attach('coating', mantle, B.chest);
  for (const [bone, child, r, h] of [
    [B.thighL, B.shinL, 0.104, 0.22], [B.thighR, B.shinR, 0.104, 0.22], [B.foreArmL, B.handL, 0.07, 0.15], [B.foreArmR, B.handR, 0.07, 0.15],
  ] as const) {
    const thick = (1 + (bulk - 1) * 0.5) * scale;
    const wrap = pieceMesh(ctx, piece(`wrap:${id}:${r}`, () => fireWrap(r * thick, h * scale)), 'eliteWrap', coatedMaterial(ctx));
    const along = new THREE.Vector3(...c.rig.bones[child]!.offset);
    wrap.position.copy(along).multiplyScalar(0.5);
    wrap.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), along.normalize());
    attach('coating', wrap, bone);
  }
  const can = pieceMesh(ctx, piece('extinguisher', extinguisher), 'eliteExtinguisher');
  can.scale.setScalar(scale * 1.12);
  can.position.set((0.21 * bulk + 0.04) * scale, -0.06 * scale, -0.02 * scale);
  can.rotation.set(0, 0.25, -0.08);
  attach('extinguisher', can, B.hips);
  const faceW = (heavy ? 0.15 : 0.13) * scale;
  const shutter = pieceMesh(ctx, piece(`shutter:${scale}:${heavy}`, () => flashShutter(faceW)), 'eliteShutter');
  shutter.position.set(0, 0.092 * scale, m.faceFront + 0.012 * scale);
  attach('flashVisor', shutter, B.head);
  const visor = pieceMesh(ctx, piece(`visor:${scale}:${heavy}`, () => boltVisor(faceW * 1.12)), 'eliteBoltVisor');
  visor.position.set(0, 0.07 * scale, m.faceFront + 0.02 * scale);
  attach('visorArmour', visor, B.head);

  const anim = c.anim as unknown as HumanoidAnimator;
  anim.setCarry(ELITE_CARRY[id]);
  const round = RELOADS[id];
  if (round) {
    const held = pieceMesh(ctx, piece(`held:${round}`, () => heldRound(round)), 'eliteHeld');
    held.position.set(-0.025 * scale, -0.085 * scale, 0.02 * scale);
    // Across the palm, its top forward; a rocket lies along the hand.
    held.rotation.set(round === 'rocket' ? 1.35 : 1.05, 0, 0);
    held.scale.setScalar(scale);
    held.visible = false;
    c.attachProp(B.handL, held);
    anim.reloadProp = held;
    look.held = held;
  }
  poseEliteWings(c, 0);
}

/** Squares the kit up for a body coming out of the pool: plates back on, barrels still, wings open, no adaptations. */
export function refitElite(c: Character): void {
  const look = looks.get(c);
  if (!look) return;
  for (const kind of look.on) for (const mesh of look.adaptations.get(kind) ?? []) detach(c, mesh);
  look.on.clear();
  for (const [slot, mount] of look.plates) {
    const mesh = back(c, mount.mesh, mount.bone);
    if (mesh !== mount.mesh) {
      // A plate still flying may have a private, dented mesh. Start the replacement pristine.
      mesh.geometry = mount.geometry;
      look.plates.set(slot, { ...mount, mesh });
    }
    if (slot === 'gear') look.gear = mesh;
    mesh.material = mount.material;
    mesh.position.set(...mount.offset);
    mesh.rotation.set(...mount.tilt);
    mesh.scale.setScalar(1);
    mesh.visible = true;
  }
  if (look.helmet) {
    const helmet = back(c, look.helmet, B.head);
    look.helmet = helmet;
    helmet.position.set(0, 0, 0);
    helmet.rotation.set(0, 0, 0);
    helmet.scale.setScalar(c.rig.height / 1.85);
    helmet.visible = true;
  }
  if (look.held) look.held.visible = false;
  poseEliteWings(c, 0);
  spinEliteBarrels(c, 0);
}

/**
 * A plate or helmet back on its bone. One that was shot off and is still in the air keeps flying: the body gets a copy.
 */
function back(c: Character, mesh: THREE.Mesh, bone: number): THREE.Mesh {
  const on = c.bones[bone]!;
  if (mesh.parent === on) return mesh;
  if (!mesh.parent) {
    on.add(mesh);
    return mesh;
  }
  const again = mesh.clone();
  again.material = mesh.material;
  again.layers.set(0);
  const i = c.props.findIndex(p => p.object === mesh);
  if (i >= 0) c.props.splice(i, 1);
  c.attachProp(bone, again);
  return again;
}

/** Puts one adaptation on or takes it off. They go with a severed part and burn with the body, as any kit does. */
export function setEliteAdaptation(char: object, kind: EliteAdaptation, on: boolean): boolean {
  const c = char as Character;
  const look = looks.get(c);
  if (!look) return false;
  const meshes = look.adaptations.get(kind);
  if (!meshes) return false;
  if (on === look.on.has(kind)) return true;
  if (on) {
    look.on.add(kind);
    for (const mesh of meshes) c.attachProp(mesh.userData.eliteBone as number, mesh, true);
  } else {
    look.on.delete(kind);
    for (const mesh of meshes) detach(c, mesh);
  }
  return true;
}

function detach(c: Character, mesh: THREE.Mesh): void {
  const i = c.props.findIndex(p => p.object === mesh);
  if (i >= 0) c.props.splice(i, 1);
  mesh.removeFromParent();
}

/** The wings at `fold` 0 (spread) to 1 (folded behind), as the game poses them in a fight. */
export function poseEliteWings(char: object, fold: number): boolean {
  const look = looks.get(char as Character);
  if (!look?.wings) return false;
  const angle = ELITE_SHIELD_WORLD.cant + (ELITE_SHIELD_WORLD.folded - ELITE_SHIELD_WORLD.cant) * Math.min(1, Math.max(0, fold));
  look.wings[0].rotation.y = angle;
  look.wings[1].rotation.y = -angle;
  return true;
}

/** Turns the barrel cluster to `angle` radians. */
export function spinEliteBarrels(char: object, angle: number): boolean {
  const look = looks.get(char as Character);
  if (!look?.barrels) return false;
  look.barrels.rotation.z = angle;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// The belt
// ---------------------------------------------------------------------------------------------------------------------

const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();
const _at = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _side = new THREE.Vector3();
const _round = new THREE.Vector3();
const _up = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The ammunition belt from the back pack's outlet to the gun's feed: one instanced draw, laid along a slack curve every
 * frame it is seen (so it hangs right on a ragdoll too), gone if the gun has left his hand.
 */
function ammoBelt(ctx: Ctx, c: Character, look: EliteLook, drum: THREE.Mesh, outlet: THREE.Vector3, feed: THREE.Vector3): THREE.InstancedMesh {
  const belt = new THREE.InstancedMesh(piece('belt', () => ({ solid: beltLink(), glow: null })).solid, eliteMaterial(ctx), BELT_LINKS);
  belt.name = 'eliteBelt';
  belt.castShadow = true;
  belt.frustumCulled = false;
  belt.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < BELT_LINKS; i++) belt.setMatrixAt(i, _zero);
  c.root.add(belt);
  belt.onBeforeRender = () => layBelt(c, look, belt, drum, outlet, feed);
  return belt;
}

export function layBelt(c: Character, look: EliteLook, belt: THREE.InstancedMesh, drum: THREE.Mesh, outlet: THREE.Vector3, feed: THREE.Vector3): void {
  const gun = look.gun;
  const held = !!gun && gun.visible && drum.visible && gun.parent === c.bones[B.handR] && drum.parent === c.bones[B.chest]
    && !c.isHidden(B.handR) && !c.isHidden(B.chest);
  if (!held) {
    for (let i = 0; i < BELT_LINKS; i++) belt.setMatrixAt(i, _zero);
    belt.instanceMatrix.needsUpdate = true;
    return;
  }
  _inv.copy(c.root.matrixWorld).invert();
  const scale = c.rig.height / 1.85;
  _p0.copy(outlet).applyMatrix4(drum.matrixWorld).applyMatrix4(_inv);
  _p3.copy(feed).applyMatrix4(gun.matrixWorld).applyMatrix4(_inv);
  // Slack: out from the pack's right side and down, and up into the feed from below and outside.
  _side.set(-1, 0, 0).transformDirection(drum.matrixWorld).transformDirection(_inv);
  _p1.copy(_p0).addScaledVector(_side, 0.24 * scale);
  _p1.y -= 0.26 * scale;
  _side.set(-1, 0, 0).transformDirection(gun.matrixWorld).transformDirection(_inv);
  _round.set(0, 0, 1).transformDirection(gun.matrixWorld).transformDirection(_inv);
  _p2.copy(_p3).addScaledVector(_side, 0.2 * scale);
  _p2.y -= 0.24 * scale;
  for (let i = 0; i < BELT_LINKS; i++) {
    const t = (i + 0.5) / BELT_LINKS, u = 1 - t;
    _at.set(0, 0, 0).addScaledVector(_p0, u * u * u).addScaledVector(_p1, 3 * u * u * t).addScaledVector(_p2, 3 * u * t * t).addScaledVector(_p3, t * t * t);
    _tan.set(0, 0, 0).addScaledVector(_p0, -3 * u * u).addScaledVector(_p1, 3 * u * u - 6 * u * t).addScaledVector(_p2, 6 * u * t - 3 * t * t).addScaledVector(_p3, 3 * t * t).normalize();
    // The rounds lie across the belt, along the gun's barrels as near as the curve lets them.
    _up.copy(_round).addScaledVector(_tan, -_round.dot(_tan));
    if (_up.lengthSq() < 1e-4) _up.set(0, 1, 0).addScaledVector(_tan, -_tan.y);
    _up.normalize();
    _side.crossVectors(_up, _tan).normalize();
    _m.makeBasis(_tan, _side, _up);
    _m.scale(_s.setScalar(scale));
    _m.setPosition(_at);
    belt.setMatrixAt(i, _m);
  }
  belt.instanceMatrix.needsUpdate = true;
}

const _s = new THREE.Vector3();
