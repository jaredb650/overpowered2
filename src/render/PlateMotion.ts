import { Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import { clamp } from '../core/math';

declare module '../core/contracts' {
  interface RenderSystem {
    /** Local contact on a plate that stayed attached. Never changes its collision pose. */
    rockPlate?(mesh: Mesh, point: Vector3, normal: Vector3, wear: number, worn: boolean): void;
  }
}

const LIFE = 0.28;

class Rock {
  mesh: Mesh | null = null;
  mount: Object3D | null = null;
  start = 0;
  hits = 0;
  amount = 0;
  applied = false;
  readonly lever = new Vector3();
  readonly axis = new Vector3();
  readonly normal = new Vector3();
  readonly center = new Vector3();
  readonly rest = new Matrix4();
}

/** The settled bend belongs to the plate. The short oscillation on top
 * of it belongs only to a drawn frame, including the attached decals. */
export class PlateMotion {
  private readonly slots = Array.from({ length: 12 }, () => new Rock());
  private readonly offset = new Vector3();
  private readonly delta = new Matrix4();
  private readonly turn = new Quaternion();
  active = false;

  kick(mesh: Mesh, point: Vector3, normal: Vector3, wear: number, worn: boolean, now: number): void {
    if (!mesh.parent || !mesh.matrixAutoUpdate || normal.lengthSq() < 0.1) return;
    let slot = this.slots[0]!;
    for (const s of this.slots) {
      if (s.mesh === mesh) { slot = s; break; }
      if (!s.mesh || (slot.mesh && s.start < slot.start)) slot = s;
    }
    const hits = mesh.userData.plateHits as number;
    const carry = slot.mesh === mesh && hits === slot.hits + 1 && now - slot.start < 0.125;
    slot.hits = hits;
    slot.mesh = mesh;
    slot.mount = mesh.parent;
    slot.start = now;
    slot.amount = (worn ? 0.57 : 1) * (0.72 + 0.45 * clamp(wear) + (carry ? 0.16 : 0));
    slot.normal.copy(normal).normalize();
    const box = mesh.geometry.boundingBox;
    slot.center.set(0, 0, 0);
    if (box) box.getCenter(slot.center);
    const arm = slot.lever.subVectors(point, slot.center);
    const radius = box ? Math.max(0.05, box.getSize(this.offset).length() * 0.4) : 0.18;
    slot.axis.crossVectors(slot.normal, arm).divideScalar(radius).clampLength(0, 1);
    this.active = true;
  }

  begin(now: number): void {
    this.active = false;
    for (const s of this.slots) {
      const m = s.mesh;
      if (!m) continue;
      const t = now - s.start;
      if (t < 0 || t >= LIFE || !m.visible || !m.matrixAutoUpdate || m.parent !== s.mount || m.userData.plateHits !== s.hits) {
        s.mesh = s.mount = null;
        continue;
      }
      this.active = true;
      // Start partway into compression so even a 30 Hz frame catches the first knock.
      const wave = Math.sin((t + 0.012) * 62) * Math.exp(-14 * t) * (1 - t / LIFE) * s.amount;
      const angle = 0.145 * wave * s.axis.length();
      this.turn.setFromAxisAngle(this.offset.copy(s.axis).normalize(), angle);
      this.delta.makeRotationFromQuaternion(this.turn);
      this.offset.copy(s.center).applyQuaternion(this.turn).negate().add(s.center).addScaledVector(s.normal, -0.013 * wave);
      this.delta.setPosition(this.offset);
      m.updateMatrix();
      s.rest.copy(m.matrix);
      s.applied = true;
      m.matrixAutoUpdate = false;
      m.matrix.multiply(this.delta);
      m.matrixWorldNeedsUpdate = true;
    }
  }

  end(): void {
    for (const s of this.slots) {
      if (!s.applied) continue;
      s.applied = false;
      const m = s.mesh!;
      m.matrix.copy(s.rest);
      m.matrixAutoUpdate = true;
      m.updateMatrixWorld(true);
    }
  }

  clear(): void {
    this.end();
    for (const s of this.slots) s.mesh = s.mount = null;
    this.active = false;
  }
}
