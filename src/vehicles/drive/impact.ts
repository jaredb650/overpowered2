import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { DriveVehicleDef } from './types';
import type { VehicleModelRig } from './models';

interface Footprint { halfWidth: number; halfLength: number }

/** Separating axes of both footprints. A side-by-side pass or an overpass isn't a crush. */
export function underTracks(at: THREE.Vector3, yaw: number, tank: Footprint,
  other: THREE.Vector3, heading: number, hull: Footprint): boolean {
  const x = other.x - at.x, z = other.z - at.z;
  if (Math.abs(other.y - at.y) > 1.1 || x * x + z * z > 144) return false;
  const c = Math.abs(Math.cos(yaw - heading)), s = Math.abs(Math.sin(yaw - heading));
  const tx = Math.cos(yaw), tz = Math.sin(yaw), hx = Math.cos(heading), hz = Math.sin(heading);
  return Math.abs(x * tx - z * tz) < tank.halfWidth + c * hull.halfWidth + s * hull.halfLength
    && Math.abs(x * tz + z * tx) < tank.halfLength + s * hull.halfWidth + c * hull.halfLength
    && Math.abs(x * hx - z * hz) < hull.halfWidth + c * tank.halfWidth + s * tank.halfLength
    && Math.abs(x * hz + z * hx) < hull.halfLength + s * tank.halfWidth + c * tank.halfLength;
}

/** One private copy per damaged panel. Only bend the shell, never steering, riders or turrets. */
export class Crumple {
  private readonly panels = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private hits = 0;

  dent(ctx: Ctx, rig: VehicleModelRig, def: DriveVehicleDef, yaw: number, normal: THREE.Vector3, strength: number): void {
    if (this.hits >= 3 || Math.abs(normal.y) > 0.6 || def.category === 'tracked'
      || def.category === 'jet' || def.category === 'helicopter') return;
    const inward = normal.clone().setY(0).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    if (inward.lengthSq() < 0.5) return;
    const extent = Math.abs(inward.x) * def.halfWidth + Math.abs(inward.z) * def.halfLength;
    const depth = Math.min(0.24, extent * 0.12) * Math.min(1, strength);
    const p = new THREE.Vector3();
    const toBody = new THREE.Matrix4(), toMesh = new THREE.Matrix4();
    for (const group of rig.body.children) {
      if (group === rig.turret || group === rig.subTurret || rig.wheelsFront.includes(group) || rig.wheelsRear.includes(group)
        || rig.riders.some(r => r.root === group) || !group.visible) continue;
      group.updateMatrix();
      for (const mesh of group instanceof THREE.Mesh ? [group] : group.children) {
        if (!(mesh instanceof THREE.Mesh) || mesh instanceof THREE.SkinnedMesh) continue;
        toBody.copy(group.matrix);
        if (mesh !== group) {
          mesh.updateMatrix();
          toBody.multiply(mesh.matrix);
        }
        toMesh.copy(toBody).invert();
        const src = mesh.geometry.getAttribute('position');
        if (!src) continue;
        for (let i = 0; i < src.count; i++) {
          p.fromBufferAttribute(src, i).applyMatrix4(toBody);
          const weight = THREE.MathUtils.smoothstep(-p.dot(inward), extent * 0.42, extent);
          if (weight <= 0) continue;
          if (!this.panels.has(mesh)) {
            ctx.render.unregisterBatchedProp?.(mesh);
            this.panels.set(mesh, mesh.geometry);
            mesh.geometry = mesh.geometry.clone();
          }
          p.addScaledVector(inward, depth * weight);
          p.y += depth * weight * (0.22 + 0.15 * Math.sin(p.x * 9 + p.z * 5));
          p.applyMatrix4(toMesh);
          mesh.geometry.getAttribute('position').setXYZ(i, p.x, p.y, p.z);
        }
        if (this.panels.has(mesh)) {
          mesh.geometry.getAttribute('position').needsUpdate = true;
          mesh.geometry.computeVertexNormals();
          mesh.geometry.computeBoundingSphere();
          mesh.geometry.computeBoundingBox();
        }
      }
    }
    this.hits++;
  }

  dispose(): void {
    for (const [mesh, original] of this.panels) {
      mesh.geometry.dispose();
      mesh.geometry = original;
    }
    this.panels.clear();
  }
}
