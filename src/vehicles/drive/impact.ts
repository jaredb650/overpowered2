import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { ownPanel, updatePanel } from './panels';

export interface Footprint {
  halfWidth: number;
  halfLength: number;
  frame?: 'step' | 'stomp';
  /** A hull roof underfoot may be several metres above the road. */
  support?: number;
}

/** Separating axes of both footprints. A side-by-side pass or an overpass isn't a crush. */
export function underTracks(at: THREE.Vector3, yaw: number, tank: Footprint,
  other: THREE.Vector3, heading: number, hull: Footprint, onRoof = false): boolean {
  const x = other.x - at.x, z = other.z - at.z;
  if ((!onRoof && Math.abs(other.y - at.y) > 1.1) || x * x + z * z > 144) return false;
  const c = Math.abs(Math.cos(yaw - heading)), s = Math.abs(Math.sin(yaw - heading));
  const tx = Math.cos(yaw), tz = Math.sin(yaw), hx = Math.cos(heading), hz = Math.sin(heading);
  return Math.abs(x * tx - z * tz) < tank.halfWidth + c * hull.halfWidth + s * hull.halfLength
    && Math.abs(x * tz + z * tx) < tank.halfLength + s * hull.halfWidth + c * hull.halfLength
    && Math.abs(x * hx - z * hz) < hull.halfWidth + c * tank.halfWidth + s * tank.halfLength
    && Math.abs(x * hz + z * hx) < hull.halfLength + s * tank.halfWidth + c * tank.halfLength;
}

interface PressedPanel {
  mesh: THREE.Mesh;
  local: THREE.Matrix4;
  points: Float32Array;
  load: Float32Array;
}

const up = new THREE.Vector3(0, 1, 0);
const smooth = THREE.MathUtils.smoothstep;

/** Sample the actual tank footprint in the victim's local space. Each vertex keeps
 * its peak load so backing up, stopping or driving across the same wreck again
 * leaves the previous folds in place. No change to the root or its physics pose. */
export class TrackCrush {
  private readonly skins: PressedPanel[] = [];
  private wheel?: THREE.Object3D;
  private readonly hub = new THREE.Vector3();
  private readonly kick = new THREE.Vector3();
  private flight = -1;
  private nextBurst = 0;
  private age = 0;
  private readonly local = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);

  constructor(private readonly ctx: Ctx, readonly root: THREE.Object3D, center: THREE.Vector3, wheels?: readonly THREE.Object3D[]) {
    // A single front wheel can shear off as a rigid part. Paired rear axles stay with the chassis.
    const candidates = wheels ?? root.children.filter(o => o.name === 'front');
    const entry = this.local.copy(center).sub(root.position).applyAxisAngle(up, -root.rotation.y);
    for (const candidate of candidates) {
      if (candidate.parent !== root || Math.abs(candidate.position.x) <= 0.25) continue;
      if (!this.wheel || candidate.position.distanceToSquared(entry) < this.wheel.position.distanceToSquared(entry)) {
        this.wheel = candidate;
      }
    }
    if (this.wheel) {
      this.hub.copy(this.wheel.position);
      this.wheel.traverse(o => {
        if (o instanceof THREE.Mesh) ctx.render?.unregisterBatchedProp?.(o);
      });
    }
    root.updateWorldMatrix(true, true);
    const inv = root.matrixWorld.clone().invert();
    root.traverseVisible(obj => {
      if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.SkinnedMesh || obj.parent === this.wheel
        || !obj.geometry.attributes.position || !obj.geometry.attributes.color) return;
      ownPanel(ctx, obj);
      const pos = obj.geometry.attributes.position;
      const toRoot = new THREE.Matrix4().multiplyMatrices(inv, obj.matrixWorld);
      const points = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) this.p.fromBufferAttribute(pos, i).applyMatrix4(toRoot).toArray(points, i * 3);
      this.skins.push({ mesh: obj, local: toRoot.invert(), points, load: new Float32Array(pos.count) });
    });
  }

  press(center: THREE.Vector3, yaw: number, tank: Footprint): void {
    const origin = this.local.copy(center).sub(this.root.position).applyAxisAngle(up, -this.root.rotation.y);
    const angle = yaw - this.root.rotation.y;
    if (Math.abs(origin.x - this.last.x) < 0.028 && Math.abs(origin.z - this.last.z) < 0.028
      && Math.abs(angle - this.last.y) < 0.012) return;
    this.last.set(origin.x, angle, origin.z);
    const c = Math.cos(angle), s = Math.sin(angle);
    const width = tank.halfWidth, length = tank.halfLength;
    const stomp = tank.frame === 'stomp';
    const p = this.p;
    let peak = 0;
    let fxX = 0, fxZ = 0;
    for (const { mesh, local, points, load } of this.skins) {
      const { position, color } = mesh.geometry.attributes;
      const lamp = mesh.material instanceof THREE.MeshBasicMaterial;
      let changed = false;
      for (let i = 0; i < load.length; i++) {
        if (load[i] === 1) continue;
        const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
        const dx = x - origin.x, dz = z - origin.z;
        const across = c * dx - s * dz, along = s * dx + c * dz;
        const edge = Math.abs(across);
        let force: number;
        if (stomp) {
          // Distance to the foot rectangle. Only corners need a hypotenuse.
          const u = Math.max(0, edge - width), v = Math.max(0, Math.abs(along) - length);
          if (u >= 2.4 || v >= 2.4) continue;
          force = 1 - smooth(u > 0 && v > 0 ? Math.hypot(u, v) : u + v, 0.45, 2.4);
        } else {
          // Metal starts folding ahead of the leading wheel. The belly leaves a ridge between two deeper tread marks.
          if (edge >= width + 1.05) continue;
          const contact = smooth(length - Math.abs(along), -0.86 - 0.16 * y, 0.48);
          if (!contact) continue;
          const span = 1 - smooth(edge, width - 0.12, width + 1.05);
          const tread = 1 - smooth(Math.abs(edge - width * 0.77), 0.23, 0.74);
          force = contact * span * (tank.frame ? 1 : 0.78 + 0.22 * tread);
        }
        const increase = force - load[i];
        if (increase < 0.003) continue;
        load[i] = force;
        if (increase > peak && y > 0.48) {
          peak = increase;
          fxX = x;
          fxZ = z;
        }
        const crease = Math.sin(x * 6.4 + z * 2.3) * Math.cos(z * 4.6 - x * 1.9);
        const bend = force * Math.min(y, 1.7);
        const flare = bend * (0.19 * Math.tanh(across * 2) + 0.085 * crease);
        const drag = bend * (0.16 * Math.tanh(along) + 0.06 * crease);
        const floor = y * 0.086 + Math.min(y, 0.6) * (0.15 + 0.11 * crease);
        p.set(x + c * flare + s * drag, Math.max(0.018, y + (floor - y) * force), z - s * flare + c * drag);
        p.applyMatrix4(local);
        position.setXYZ(i, p.x, p.y, p.z);
        const shade = lamp && force > 0.35 ? 0.03 : 1 - increase * (0.56 + 0.22 * crease);
        color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
        changed = true;
      }
      if (changed) updatePanel(mesh.geometry);
    }
    if (this.wheel && this.flight < 0) {
      const dx = this.hub.x - origin.x, dz = this.hub.z - origin.z;
      const across = c * dx - s * dz;
      if (Math.abs(across) < width + 0.22 && Math.abs(s * dx + c * dz) < length + 0.32) {
        this.flight = 0;
        const out = across < 0 ? -1 : 1;
        this.kick.set(c * out + 0.18 * s, 0, -s * out + 0.18 * c).multiplyScalar(3.65);
        this.ctx.audio?.play('veh_hit_heavy', { position: this.root.position, pitch: 0.82, volume: 0.65 });
      }
    }
    if (peak > 0.03 && this.age >= this.nextBurst) {
      this.nextBurst = this.age + 0.105;
      p.set(fxX, 0.48, fxZ).applyQuaternion(this.root.quaternion).add(this.root.position);
      this.ctx.fx?.sparks?.(p, up, 9, 0xffb252);
      this.ctx.fx?.dust?.(p, up, 0.85);
    }
  }

  update(dt: number): void {
    this.age += dt;
    if (!this.wheel || this.flight < 0 || this.flight >= 1.36) return;
    // Free spin, one hard bounce, a smaller skip, then the wheel falls onto its rim.
    const t = this.flight = Math.min(1.36, this.flight + dt);
    const roll = 1 - (1 - t / 1.36) ** 2;
    const lean = smooth(t, 0.53, 1.32);
    const bounce = t < 0.57 ? 10 * t * (0.57 - t) : t < 0.89 ? 9 * (t - 0.57) * (0.89 - t)
      : t < 1.08 ? 8 * (t - 0.89) * (1.08 - t) : 0;
    this.wheel.position.copy(this.hub).addScaledVector(this.kick, roll);
    this.wheel.position.y = this.hub.y * (1 - 0.64 * lean) + bounce;
    this.wheel.rotation.set(roll * 10, Math.atan2(this.kick.x, this.kick.z), -lean * Math.PI / 2, 'YZX');
  }
}
