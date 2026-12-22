/** Static world weapons for remote players. Build on equip / fit change, then just pose the returned root. */
import * as THREE from 'three';
import { mergeAttributes } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS } from './data';
import { MODS, moddedDef, modShutOut } from './mods';
import { Anim, type HandCtl, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import type { Model } from './viewmodels/kit/model';
import { animateLauncher } from './viewmodels/models/gimletLauncher';
import { dressModel } from './viewmodels/rest';

interface HeldModel {
  root: THREE.Object3D;
  muzzle: THREE.Vector3;
  support: THREE.Vector3 | null;
}

interface Template extends HeldModel {
  owned: THREE.BufferGeometry[];
  attached: number;
  evicted: boolean;
}

// cloneForPose only needs an empty mesher for its destination. It copies the source meshes by reference.
const emptyKit = new Kit({ decalRegions: {} } as VmMaterials);
const glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
const cache = new Map<string, Template>();
const MAX_FITS = 8;

// Even the turntable's clean material shares the local player's scope cutout and perk effects.
// Reuse its program and textures with independent uniforms so aiming can't erase a remote weapon.
const worldMaterials = new WeakMap<THREE.Material, THREE.Material>();
function worldMaterial(source: THREE.Material): THREE.Material {
  const clean = source.userData.clean as THREE.Material | undefined;
  if (!clean) return source;
  const existing = worldMaterials.get(clean);
  if (existing) return existing;
  const world = clean.clone();
  world.customProgramCacheKey = () => clean.customProgramCacheKey();
  world.onBeforeCompile = (shader, renderer) => {
    clean.onBeforeCompile(shader, renderer);
    shader.uniforms.uScope = { value: new THREE.Vector4() };
    for (const key of ['uGunHeat', 'uPerkHeat', 'uBerserk', 'uFrost']) shader.uniforms[key] = { value: 0 };
  };
  worldMaterials.set(clean, world);
  return world;
}

/** Reverse Model.hand's wrist offset after following the same part hierarchy and grip changes as Rig.resolveHand. */
function palm(model: Model, hand: HandCtl): THREE.Vector3 | null {
  const base = hand.base && model.sockets[hand.base];
  if (!base) return null;
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
  base.matrixWorld.decompose(p, q, scale);
  for (let i = 0; i < hand.steps; i++) {
    const socket = model.sockets[hand.names[i]!];
    if (!socket) continue;
    const at = new THREE.Vector3(), rotation = new THREE.Quaternion();
    socket.matrixWorld.decompose(at, rotation, scale);
    p.lerp(at, hand.weights[i]!);
    q.slerp(rotation, hand.weights[i]!);
  }
  return p.add(new THREE.Vector3(0, -0.027, -0.062).applyQuaternion(q));
}

/** One indexed draw per visible kit layer. Copy directly into the final buffers, keeping the packed surface attributes. */
function mergeLayer(meshes: THREE.Mesh[], lit: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const first = meshes[0]!.geometry;
  for (const name of lit ? ['position'] : Object.keys(first.attributes)) {
    g.setAttribute(name, mergeAttributes(meshes.map(m => m.geometry.getAttribute(name) as THREE.BufferAttribute)));
  }
  const pos = g.getAttribute('position');
  const count = meshes.reduce((n, m) => n + m.geometry.index!.count, 0);
  const indices = pos.count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  const colors = lit ? new Float32Array(pos.count * 3) : null;
  if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const normal = g.getAttribute('normal');
  const v = new THREE.Vector3(), n = new THREE.Matrix3();
  let start = 0, index = 0;
  for (const mesh of meshes) {
    const src = mesh.geometry.index!.array;
    for (let i = 0; i < src.length; i++) indices[index++] = src[i]! + start;
    const end = start + mesh.geometry.getAttribute('position').count;
    const matrix = mesh.matrixWorld;
    if (normal) n.getNormalMatrix(matrix);
    for (let i = start; i < end; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      pos.setXYZ(i, v.x, v.y, v.z);
      if (colors) (mesh.material as THREE.MeshBasicMaterial).color.toArray(colors, i * 3);
      if (normal) {
        v.fromBufferAttribute(normal, i).applyNormalMatrix(n);
        normal.setXYZ(i, v.x, v.y, v.z);
      }
    }
    start = end;
  }
  return g;
}

function batch(model: Model, right: THREE.Vector3, owned: THREE.BufferGeometry[]): THREE.Group {
  const layers = new Map<THREE.Material, THREE.Mesh[]>();
  const root = new THREE.Group();
  model.root.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material as THREE.Material;
    const material = mat.userData.base?.isColor ? glow : (mat.userData.held as THREE.Material | undefined) ?? worldMaterial(mat);
    let layer = layers.get(material);
    if (!layer) layers.set(material, layer = []);
    layer.push(o);
  });
  for (const [material, meshes] of layers) {
    const first = meshes[0]!;
    const merge = meshes.length > 1 || material === glow;
    const geometry = merge ? mergeLayer(meshes, material === glow) : first.geometry;
    const mesh = new THREE.Mesh(geometry, material);
    if (merge) owned.push(geometry);
    else mesh.applyMatrix4(first.matrixWorld);
    mesh.position.sub(right);
    mesh.renderOrder = first.renderOrder;
    root.add(mesh);
  }
  return root;
}

function build(def: ViewDef, id: WeaponId, fitted: Set<ModId>): Template | null {
  const model = def.model.cloneForPose(emptyKit);
  // Clips write to glow colours. Only the baked vertex colours survive, and the rig's materials stay untouched.
  const colors = new Map<THREE.Material, THREE.MeshBasicMaterial>();
  for (const [key, source] of Object.entries(model.glows)) {
    const base = source.userData.base ?? source.color;
    const copy = new THREE.MeshBasicMaterial({ color: base });
    copy.userData.base = base;
    colors.set(source, copy);
    model.glows[key] = copy;
  }
  model.root.traverse(o => {
    if (o instanceof THREE.Mesh) o.material = colors.get(o.material) ?? o.material;
  });

  const row = moddedDef(id, fitted);
  const a = new Anim();
  a.model = model;
  a.parts = model.parts;
  a.mods = fitted;
  a.right.begin(def.right);
  a.left.begin(def.left);
  a.mag = a.magSize = Math.max(1, row.magSize);
  a.reserve = row.reserve;
  // Melee clips keep swing history and trails bound to the live blade. The Lance clip writes its shared charge screen.
  // Both are already at rest after cloneForPose. Other clips select loaded parts, grips and variant muzzle sockets.
  if (id === 'gimlet') {
    // Null mods keeps the local launcher's raise transition out of the pose. Fit its support grip at rest.
    a.mods = null;
    def.animate(a);
    a.mods = fitted;
    animateLauncher(a, 0);
  } else if (row.mode !== 'melee' && id !== 'lance') def.animate(a);
  // The Judge keeps the local fan-hammer transition between frames. Only its base grip (gun or shield) applies here.
  if (id === 'judge') a.left.steps = 0;
  dressModel(model.root, { ...def, model, readout: undefined }, fitted);
  model.root.updateMatrixWorld(true);
  const right = palm(model, a.right);
  const support = row.akimbo ? null : palm(model, a.left);
  const sockets = model.sockets;
  let muzzle = (row.mode === 'melee' && sockets.tip) || sockets.muzzle;
  // Same precedence as Rig.look: the suppressor on a longer barrel beats the barrel itself.
  for (const [mod, look] of Object.entries(def.mods ?? {})) {
    if (look.muzzle && fitted.has(mod as ModId)) {
      muzzle = sockets[look.muzzle] ?? muzzle;
      break;
    }
  }
  if (!right || !muzzle) return null;
  const owned: THREE.BufferGeometry[] = [];
  const root = batch(model, right, owned);
  if (!root.children.length) return null;
  return {
    root, owned, attached: 0, evicted: false,
    muzzle: new THREE.Vector3().setFromMatrixPosition(muzzle.matrixWorld).sub(right),
    support: support?.sub(right) ?? null,
  };
}

function release(fit: Template): void {
  if (fit.evicted && !fit.attached) for (const g of fit.owned) g.dispose();
}

/**
 * Metres from the right palm, +X right, +Y up, bore / blade along -Z. Akimbo returns the right weapon alone.
 * Instances own their transforms. Detach the root on unequip, never dispose the shared buffers or materials.
 */
export function heldModel(viewmodel: unknown, id: WeaponId, mods: readonly ModId[] = []): HeldModel | null {
  if (id === 'fists' || !Object.hasOwn(WEAPONS, id)) return null;
  const def = (viewmodel as { allDefs?: Record<string, ViewDef> } | undefined)?.allDefs?.[id];
  if (!def?.model?.cloneForPose || !def.right || !def.model.sockets?.muzzle) return null;
  const fitted = new Set(mods.filter(m => MODS[m]?.weapon === id));
  for (const m of fitted) if (modShutOut(m, fitted)) fitted.delete(m);
  const key = def.model.root.uuid + ':' + [...fitted].sort().join(',');
  const fit = cache.get(key) ?? build(def, id, fitted);
  if (!fit) return null;
  cache.delete(key);
  cache.set(key, fit);
  if (cache.size > MAX_FITS) {
    const [oldest, old] = cache.entries().next().value!;
    cache.delete(oldest);
    old.evicted = true;
    release(old);
  }
  const root = fit.root.clone();
  root.addEventListener('added', () => { fit.attached++; });
  root.addEventListener('removed', () => { fit.attached--; release(fit); });
  return { root, muzzle: fit.muzzle.clone(), support: fit.support?.clone() ?? null };
}
