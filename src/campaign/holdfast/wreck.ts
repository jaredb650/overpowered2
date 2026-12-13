import * as THREE from 'three';
import { ModelBuilder, type ModelMaterials } from '../../progression/modelkit';
import { UTILITY_AIRFRAME } from '../../vehicles/utilityModel';

/** Keep the incoming Packmule's profile, open door and livery after the flying
 * model goes back to its pool. The rotor has sheared into the dock floor. */
export function downedPackmule(materials: ModelMaterials) {
  const b = new ModelBuilder();
  UTILITY_AIRFRAME.build(b);
  b.cyl(0.32, 0.4, 0.33, 10, '#272724', { at: [0, 2.5, 0.3] });
  for (const side of [-1, 1]) {
    b.box(0.44, 0.055, 2.8, '#191e22', { at: [0.4 * side, 2.43, 0.3 + 1.28 * side], rot: [0.1 * side, 0.3, 0] });
    b.box(1.8, 0.08, 0.42, '#302d27', { at: [0.8 * side, 2.39, 0.3 - 0.25 * side], rot: [0, 0.3, -0.2 * side] });
    b.glow(new THREE.BoxGeometry(0.14, 0.09, 0.46), '#f66413', 3, { at: [side * 0.84, 1.48, -1.25] });
  }
  const hull = materials.group(b);
  hull.position.set(0, 1.28, 0);
  hull.rotation.set(0.15, 2.72, -0.42, 'YXZ');

  const spill = new ModelBuilder();
  // A shattered blade, detached tip and drag scars behind the impact.
  spill.box(0.38, 0.08, 5.1, '#363a3b', { at: [-3.7, 0.08, 1.8], rot: [0, -0.61, 0] });
  spill.box(0.38, 0.09, 0.46, '#ffb13a', { at: [-5.3, 0.08, 4.08], rot: [0, -0.61, 0] });
  for (const x of [-1.2, 0.8]) {
    spill.box(0.5, 0.012, 10, '#222122', { at: [x - 1.7, 0.012, 3.6], rot: [0, -0.41, 0] });
  }
  // Cases spilled out of the open door. Keep the walk to the door gun clear.
  for (const [x, z, yaw] of [[-3.1, -1.1, -0.3], [-4.2, 0.15, 0.7], [-5.4, -1.6, 0.1]] as const) {
    spill.box(1.18, 0.68, 0.84, '#655845', { at: [x, 0.34, z], rot: [0, yaw, 0] });
    for (const d of [-0.39, 0.39]) {
      spill.box(0.09, 0.71, 0.88, '#bf8436', { at: [x + d * Math.cos(yaw), 0.35, z - d * Math.sin(yaw)], rot: [0, yaw, 0] });
    }
  }
  const group = materials.group(spill);
  group.add(hull);
  return { group, hull };
}
