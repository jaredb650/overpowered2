import {
  BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3, type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HumanoidBone as B } from '../../characters/rig';
import { dentedHelmet, type HelmetDamage } from './helmetDamage';

const helmets = new WeakMap<BufferGeometry, BufferGeometry>();
const suits = new WeakMap<BufferGeometry, BufferGeometry>();

/** The welded skin bridges chest, collar and helmet. When the head turns or
 * comes off those triangles stretch into a fan. Split the index at both seams
 * for the close-up, sharing the original vertex buffers and skin material. */
export function helmetShell(chain: BufferGeometry, keepSuit = false): BufferGeometry {
  const cache = keepSuit ? suits : helmets;
  const cached = cache.get(chain);
  if (cached) return cached;
  const indices = chain.index?.array;
  const bones = chain.getAttribute('skinIndex'), weights = chain.getAttribute('skinWeight');
  if (!indices || !bones || !weights) return chain;
  const surface = (i: number) => {
    let part = 0;
    for (let k = 0; k < 4; k++) {
      const bone = bones.getComponent(i, k), weight = weights.getComponent(i, k);
      if (bone === B.head && weight >= 0.97) return 2;
      if ((bone === B.head || bone === B.neck) && weight > 0) part = 1;
    }
    return part;
  };
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!, part = surface(a);
    if ((part === 2 || (keepSuit && !part)) && surface(b) === part && surface(c) === part) kept.push(a, b, c);
  }
  if (!kept.length) return chain;
  const shell = new BufferGeometry();
  for (const [name, attr] of Object.entries(chain.attributes)) shell.setAttribute(name, attr);
  shell.setIndex(kept);
  shell.boundingSphere = chain.boundingSphere;
  shell.boundingBox = chain.boundingBox;
  cache.set(chain, shell);
  return shell;
}

// Shared parts. A loose head can stay in the world after the execution ends.
let jaw: Group | undefined, socket: Group | undefined, joint: Group | undefined;
function steel(color: number, roughness = 0.42) {
  return new MeshStandardMaterial({ color, metalness: 0.72, roughness });
}

// Close only the cut underneath the jaw. Leave the baked face and slit exposed.
export function chinGuard(): Group {
  if (jaw) return jaw.clone();
  jaw = new Group();
  const shell = new RoundedBoxGeometry(0.278, 0.104, 0.306, 2, 0.034);
  shell.translate(0, 0.03, 0.013);
  jaw.add(new Mesh(shell, steel(0x29272a)));
  return jaw.clone();
}

/** Overlapping steel bands turn inside the socket. They leave with the neck. */
function neckBands(): Group {
  if (joint) return joint.clone();
  joint = new Group();
  const sleeve = new Mesh(new CylinderGeometry(0.139, 0.174, 0.2, 24), steel(0x1c1c23));
  sleeve.position.set(0, 0.076, 0.026);
  joint.add(sleeve);
  const bands: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const radius = 0.189 - 0.013 * i;
    bands.push(new CylinderGeometry(radius - 0.009, radius, 0.032, 24).translate(0, 0.025 + i * 0.047, 0.029));
  }
  joint.add(new Mesh(mergeGeometries(bands), steel(0x38343b, 0.57)));
  return joint.clone();
}

/** The lower ring stays on the chest. Its recessed centre receives the neck cut. */
function collar(): Group {
  if (socket) return socket.clone();
  socket = new Group();
  const iron = steel(0x363338), rim = steel(0x625c56, 0.34);
  const ring = (top: number, bottom: number, height: number, y: number, mat: MeshStandardMaterial) => {
    const part = new Mesh(new CylinderGeometry(top, bottom, height, 24), mat);
    part.position.y = y;
    socket!.add(part);
  };
  ring(0.225, 0.362, 0.19, -0.054, iron);
  ring(0.236, 0.245, 0.024, 0.04, rim);
  ring(0.207, 0.207, 0.016, 0.056, steel(0x0e0b0a, 0.76));
  const pins: BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const theta = i * Math.PI / 5;
    pins.push(new CylinderGeometry(0.015, 0.015, 0.016, 6).translate(0.222 * Math.cos(theta), 0.057, 0.222 * Math.sin(theta)));
  }
  socket.add(new Mesh(mergeGeometries(pins), rim));
  return socket.clone();
}

const along = new Vector3(0, 1, 0), axis = new Vector3(), anchor = new Vector3();
let ram: Group | undefined;
function piston(): Group {
  if (ram) return ram.clone();
  ram = new Group();
  ram.add(new Mesh(new CylinderGeometry(0.016, 0.016, 1, 12).translate(0, 0.5, 0), steel(0x908a80, 0.27)));
  const barrel = new Mesh(new CylinderGeometry(0.031, 0.04, 0.55, 12).translate(0, 0.275, 0), steel(0x242327));
  const rings = new Mesh(mergeGeometries([0.12, 0.41, 0.53].map(y =>
    new CylinderGeometry(0.041, 0.041, 0.053, 12).translate(0, y, 0))), steel(0x9b5625));
  ram.add(barrel, rings);
  return ram.clone();
}

export class HelmetCloseup {
  private readonly jaw = chinGuard();
  private readonly struts = [piston(), piston()];
  private readonly ring = collar();
  private readonly joint = neckBands();
  private damage?: HelmetDamage;
  private readonly originals = new Map<SkinnedMesh, {
    original: BufferGeometry; applied: BufferGeometry; damage?: HelmetDamage;
  }>();

  constructor(private readonly body: { mesh: SkinnedMesh; root: Object3D; bones: readonly Object3D[] }, private readonly side = 1) {
    body.bones[B.head]!.add(this.jaw);
    body.bones[B.neck]!.add(this.joint);
    body.bones[B.chest]!.add(this.ring);
    this.ring.position.copy(body.bones[B.neck]!.position);
    this.ring.add(...this.struts);
    this.apply();
  }

  socket(out: Vector3): Vector3 {
    return this.ring.localToWorld(out.set(0, 0.075, 0.033));
  }

  /** A short ram either side of the throat. Its sleeve stays bolted to
   * the collar as the head twists, and the shaft retracts when it tears free. */
  pose(release: number, damage?: HelmetDamage, draw = 0): void {
    this.damage = damage;
    // The outer bands stay seated as the head is hauled up through them.
    if (draw > 0) {
      this.ring.getWorldPosition(anchor);
      this.joint.parent!.worldToLocal(anchor);
      const seat = Math.min(1, draw * 3.8);
      this.joint.position.copy(anchor).multiplyScalar(seat);
      this.joint.scale.y = 1 - 0.59 * seat;
    }
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const strut = this.struts[i]!;
      strut.visible = release < 1;
      if (!strut.visible) continue;
      strut.position.set(0.148 * s, 0.047, 0.143);
      this.jaw.localToWorld(anchor.set(s * 0.122, 0.055, 0.122));
      this.ring.worldToLocal(anchor);
      axis.subVectors(anchor, strut.position);
      const length = Math.max(0.015, axis.length());
      strut.quaternion.setFromUnitVectors(along, axis.normalize());
      strut.scale.y = length * (1 - release);
      strut.children[1]!.scale.y = strut.children[2]!.scale.y = Math.min(1, 0.21 / length);
    }
  }

  /** A wound backing or a detail change can replace the original skin during the scene. */
  apply(): void {
    const skin = this.body.mesh;
    if (!skin) return;
    const last = this.originals.get(skin);
    const src = skin.geometry;
    const current = last?.applied === src;
    if (current && last.damage === this.damage) return;
    const original = current ? last.original : src;
    const shell = helmetShell(original, true);
    const applied = this.damage ? dentedHelmet(shell, skin, this.damage, this.side) : shell;
    for (const mesh of this.body.root.children) {
      if (mesh instanceof SkinnedMesh && mesh.geometry === src) {
        this.originals.set(mesh, { original, applied, damage: this.damage });
        mesh.geometry = applied;
      }
    }
  }

  dispose(): void {
    this.jaw.removeFromParent();
    this.joint.removeFromParent();
    this.ring.removeFromParent();
    for (const [mesh, { original, applied }] of this.originals) {
      if (mesh.geometry === applied) mesh.geometry = original;
    }
    this.originals.clear();
  }
}
