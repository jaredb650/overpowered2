import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import { ModelBuilder, type ModelMaterials } from '../progression/modelkit';
import { ownPanel, releasePanels, updatePanel } from '../vehicles/drive/panels';
import type { StandIn } from './cockpit';
import { shell } from './models/armor';

const up = new THREE.Vector3(0, 1, 0);
const down = new THREE.Vector3(0, -1, 0);
const v = new THREE.Vector3(), dir = new THREE.Vector3(), eye = new THREE.Vector3();
const rest = new THREE.Quaternion();
const MAX_PIECES = 28;

interface Piece {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  height: number;
  age: number;
  impacts: number;
  heavy: boolean;
  hot: boolean;
}

/** Bake only the lit, painted parts of the equipped rig. No spare loadouts, lights, effects or shared GPU resources.
 * All vertices at a seam use the same deformation, so the shell folds instead of splitting into triangle confetti. */
function salvage(root: THREE.Object3D, crush: number, center: THREE.Vector3): THREE.BufferGeometry | null {
  root.updateWorldMatrix(true, true);
  const parts: THREE.Mesh[] = [];
  let count = 0;
  root.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)
        || o.material.transparent || !o.geometry.attributes.color) return;
    parts.push(o);
    count += o.geometry.index?.count ?? o.geometry.attributes.position.count;
  });
  if (!count) return null;
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  let k = 0;
  for (const m of parts) {
    const { index, attributes: a } = m.geometry;
    const mirrored = m.matrixWorld.determinant() < 0;
    const n = index?.count ?? a.position.count;
    for (let i = 0; i < n; i++, k++) {
      // Mirrored arm mounts have reversed winding when their world transform is baked.
      const t = mirrored ? i + 2 - 2 * (i % 3) : i;
      const j = index ? index.getX(t) : t;
      v.fromBufferAttribute(a.position, j).applyMatrix4(m.matrixWorld);
      pos.setXYZ(k, v.x, v.y, v.z);
      color.setXYZ(k, a.color.getX(j), a.color.getY(j), a.color.getZ(j));
    }
  }
  g.setAttribute('position', pos);
  g.setAttribute('color', color);
  g.computeBoundingBox();
  g.boundingBox!.getCenter(center);
  g.center();
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const crease = Math.max(0, 1 - Math.abs(x + 0.32 * z - 0.18 * y) * 1.65);
    const fold = crease * Math.max(0, y + 0.48) * 0.46;
    pos.setXYZ(i, x + 0.15 * y * crush, y * (1 - 0.21 * crush) - fold * crush, z + 0.13 * crease);
    const soot = 0.66 - 0.54 * crease;
    color.setXYZ(i, color.getX(i) * soot + 0.009, color.getY(i) * soot + 0.006, color.getZ(i) * soot + 0.005);
  }
  g.center();
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

/** A buckled sandwich of painted armor, contrasting edge stripe and exposed ribs. */
function fragment(i: number, paint: string, stripe: string, size: number): THREE.BufferGeometry {
  const b = new ModelBuilder();
  if (i % 3 === 2) {
    // Torn piston with its collars and a rod pulled out of alignment.
    const rot = [Math.PI / 2, 0, 0] as const;
    b.cyl(0.17, 0.19, 0.96, 8, paint, { rot });
    for (const z of [-0.4, 0.37]) b.cyl(0.21, 0.21, 0.11, 8, stripe, { at: [0, 0, z], rot });
    b.cyl(0.1, 0.09, 0.82, 8, '#838a93', { at: [0.09, 0, 0.78], rot: [Math.PI / 2, 0.25, 0] });
  } else {
    const h = i % 2 ? 0.32 : 0.19;
    shell(b, paint, [[-0.83, 0.88, 0.1, h, -0.17], [-0.47, 1.12, 0.16, 0.04], [0.08, 1, 0.16, -0.09],
      [0.57, 0.91, 0.13, 0.08], [0.74, 0.52, 0.07, 0.19, 0.15]]);
    b.box(1.03, 0.18, 0.14, stripe, { at: [0, 0, -0.33], rot: [0.24, 0, 0] });
    for (const x of [-0.32, 0, 0.32]) {
      b.box(0.09, 0.12, 1.13 - x, '#34393c', { at: [x, -0.16, 0.11], rot: [-0.13, x * 0.22, 0] });
      b.cyl(0.046, 0.055, 0.07, 6, '#94908b', { at: [x, 0.13, 0.46] });
    }
  }
  const g = b.solidGeometry()!;
  g.scale(size, size, size).center();
  g.computeBoundingBox();
  return g;
}

/** Cosmetic debris belongs to its suit. Sleeping pieces cost no physics bodies or raycasts.
 * Only the latest two suit loads can accumulate, even with unlimited replacement drops. */
export class FrameWreckage {
  private readonly pieces: Piece[] = [];
  private readonly damaged = new Set<THREE.Object3D>();
  private smokeIn = 0;

  constructor(private readonly ctx: Ctx, private readonly materials: ModelMaterials) {}

  /** Dent the main painted shell at the world-space hit. Copy-on-write preserves shared models on restart. */
  dent(root: THREE.Object3D, point: THREE.Vector3, severity: number): void {
    let hull: THREE.Mesh | undefined;
    root.updateWorldMatrix(true, true);
    root.traverseVisible(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && !o.material.transparent && o.geometry.attributes.color
        && (!hull || o.geometry.attributes.position.count > hull.geometry.attributes.position.count)) hull = o;
    });
    if (!hull) return;
    const { rest: original, original: source } = ownPanel(this.ctx, hull);
    this.damaged.add(root);
    const g = hull.geometry;
    const { position: p, color: c } = g.attributes;
    if (!source.boundingBox) source.computeBoundingBox();
    const center = source.boundingBox!.getCenter(new THREE.Vector3());
    const local = hull.worldToLocal(point.clone());
    source.boundingBox!.clampPoint(local, local);
    dir.subVectors(center, local);
    if (dir.lengthSq() < 0.01) dir.copy(down);
    dir.normalize();
    const radius = 0.95 + 1.6 * severity;
    for (let i = 0; i < p.count; i++) {
      v.fromArray(original, i * 3);
      const k = 1 - v.distanceTo(local) / radius;
      if (k <= 0) continue;
      const d = k * k * (3 - 2 * k);
      const fold = d * severity * (0.64 + 0.22 * Math.sin(v.x * 6 + v.y * 2.5));
      v.addScaledVector(dir, fold);
      p.setXYZ(i, v.x, v.y, v.z);
      const soot = 1 - d * 0.87;
      c.setXYZ(i, c.getX(i) * soot, c.getY(i) * soot, c.getZ(i) * soot);
    }
    updatePanel(g);
  }

  /** Capture the player's exterior even when the last view was from inside the cockpit. */
  suit(body: StandIn, left: THREE.Object3D, right: THREE.Object3D, feet: THREE.Vector3, yaw: number): void {
    body.pose(feet, yaw, yaw, 0, 0, 0, 0, false, eye, { parked: true });
    this.disassemble(body, left, right, feet, yaw);
  }

  /** A network vehicle is already posed beneath its transformed parent. */
  disassemble(body: StandIn, left: THREE.Object3D, right: THREE.Object3D, feet: THREE.Vector3, yaw: number): void {
    this.detach(body.legs, new THREE.Vector3(0, 1, 0), 0.9);
    this.detach(body.torso, new THREE.Vector3(Math.sin(yaw) * 2, 3.6, Math.cos(yaw) * 2), 1, true);
    this.arm(left, -1, yaw);
    this.arm(right, 1, yaw);
    this.burst(feet, body.finish.plate, body.finish.accent);
  }

  arm(root: THREE.Object3D, side: number, yaw: number): void {
    this.detach(root, new THREE.Vector3(Math.cos(yaw) * side * 6, 4.6, -Math.sin(yaw) * side * 6), 0.42);
  }

  private detach(root: THREE.Object3D, velocity: THREE.Vector3, crush: number, hot = false): void {
    const center = new THREE.Vector3();
    const g = salvage(root, crush, center);
    if (!g) return;
    this.launch(g, center, velocity, true, hot);
  }

  burst(feet: THREE.Vector3, paint: string, stripe: string, scale = 1): void {
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + 0.31;
      const speed = (4 + (i * 7 % 9)) * scale;
      const size = (0.48 + 0.18 * (i % 5)) * scale;
      const at = new THREE.Vector3(Math.sin(a) * 1.4, 3.1 + i % 3, Math.cos(a) * 1.4).multiplyScalar(scale).add(feet);
      this.launch(fragment(i, paint, stripe, size), at,
        new THREE.Vector3(Math.sin(a) * speed, (4 + i % 6) * scale, Math.cos(a) * speed), false, i === 3);
    }
  }

  private launch(g: THREE.BufferGeometry, at: THREE.Vector3, velocity: THREE.Vector3, heavy: boolean, hot: boolean): void {
    if (this.pieces.length >= MAX_PIECES) this.remove(this.pieces.shift()!);
    const mesh = new THREE.Mesh(g, this.materials.solid);
    mesh.name = 'frame.salvage';
    mesh.position.copy(at);
    const spin = new THREE.Vector3(2 + velocity.z, 1.7, -velocity.x).multiplyScalar(heavy ? 0.45 : 1.25);
    this.ctx.render.scene.add(mesh);
    this.pieces.push({ mesh, velocity, spin, height: -g.boundingBox!.min.y, age: 0, impacts: 0, heavy, hot });
  }

  update(dt: number): void {
    if (dt <= 0 || !this.pieces.length) return;
    this.smokeIn -= dt;
    const { fx, audio, render, physics } = this.ctx;
    for (const p of this.pieces) {
      const { mesh, velocity, spin, height, heavy } = p;
      const at = mesh.position;
      const before = p.age;
      p.age += dt;
      if (p.hot && this.smokeIn <= 0 && p.age < 24) {
        v.copy(at).y += height * 0.72;
        fx.smoke(v, 0x262427, heavy ? 1.8 : 0.7, 2.3);
        if (p.age < 5) fx.embers(v, 5, 1.8);
      }
      if (p.hot && before < 0.58 && p.age >= 0.58) {
        fx.explosion(at, { radius: 2.2, kind: 'shell', scale: 0.72 });
        render.lights.flash(at, 0xff6821, 8, 14, 0.24);
        audio.play('explosion_debris', { position: at, pitch: 0.8, volume: 0.62 });
      }
      if (p.impacts >= 3) continue;
      velocity.y -= 21 * dt;
      mesh.rotateX(spin.x * dt);
      mesh.rotateY(spin.y * dt);
      mesh.rotateZ(spin.z * dt);
      const travel = velocity.length() * dt;
      dir.copy(velocity).normalize();
      const hit = physics.raycast?.(at, dir, travel + 0.08, CG.World);
      if (hit && hit.normal.y < 0.55 && hit.normal.lengthSq() > 0.5) {
        at.copy(hit.point).addScaledVector(hit.normal, 0.11);
        velocity.reflect(hit.normal).multiplyScalar(0.48);
      } else {
        at.addScaledVector(velocity, dt);
      }
      if (velocity.y >= 0) continue;
      // Probe from the previous height to catch thin decks and ledges at long frame times.
      v.copy(at).y -= velocity.y * dt;
      const ground = physics.raycast?.(v, down, height - velocity.y * dt + 0.04, CG.World);
      if (!ground || ground.normal.y < 0.5) {
        if (p.age > 10) { mesh.visible = false; p.impacts = 3; }
        continue;
      }
      at.y = ground.point.y + height;
      if (!p.impacts) {
        fx.dust(ground.point, ground.normal, heavy ? 1.7 : 0.55);
        fx.chips(ground.point, 0xffab54, heavy ? 12 : 4);
        if (heavy) audio.play('metal_clang', { position: at, pitch: 0.62, volume: 0.72 });
        if (p.hot) render.decals?.stampScorchFloor?.(at.x, ground.point.y, at.z, heavy ? 3.3 : 1.2, 0.95);
      }
      p.impacts++;
      velocity.multiplyScalar(heavy ? 0.48 : 0.62);
      velocity.y *= -0.54;
      spin.multiplyScalar(0.36);
      rest.setFromAxisAngle(up, mesh.rotation.y);
      mesh.quaternion.slerp(rest, p.impacts / 3);
    }
    if (this.smokeIn <= 0) this.smokeIn = 0.27;
  }

  private remove(p: Piece): void {
    p.mesh.removeFromParent();
    p.mesh.geometry.dispose();
  }

  clear(): void {
    for (const root of this.damaged) releasePanels(root);
    this.damaged.clear();
    for (const p of this.pieces) this.remove(p);
    this.pieces.length = this.smokeIn = 0;
  }
}
