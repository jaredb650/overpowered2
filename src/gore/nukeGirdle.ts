import * as THREE from 'three';
import { HumanoidBone as H } from '../characters/rig';

// One shared mesh for bare humanoids. The palette scales these local offsets to
// the rig's shoulder span, torso and hip height before it poses the two girdles.
function girdle(): THREE.BufferGeometry {
  const xyz: number[] = [],
    norm: number[] = [],
    indices: number[] = [],
    weights: number[] = [],
    tint: number[] = [];
  const axis = new THREE.Vector3(0, 1, 0);
  type Point = [number, number, number];
  function bridge(bone: number, a: Point, b: Point, width: number, depth = width): void {
    const start = new THREE.Vector3(...a),
      end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const g = new THREE.SphereGeometry(1, 8, 6).toNonIndexed();
    g.scale(width, delta.length() / 2 + 0.009, depth);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, delta.normalize()));
    const centre = start.lerp(end, 0.5);
    g.translate(centre.x, centre.y, centre.z);
    xyz.push(...g.getAttribute('position').array);
    norm.push(...g.getAttribute('normal').array);
    for (let i = 0; i < g.getAttribute('position').count; i++) {
      indices.push(bone, 0, 0, 0);
      weights.push(1, 0, 0, 0);
      tint.push(255, 255, 255, 2);
    }
    g.dispose();
  }
  for (const s of [-1, 1]) {
    // S bend from the sternum to the socket, with the blade running down the back.
    bridge(H.chest, [0, 0.18, 0.083], [s * 0.11, 0.217, 0.063], 0.014);
    bridge(H.chest, [s * 0.1, 0.215, 0.065], [s * 0.204, 0.235, 0.005], 0.017);
    bridge(H.chest, [s * 0.204, 0.235, 0.005], [s * 0.127, 0.185, -0.076], 0.021);
    bridge(H.chest, [s * 0.164, 0.208, -0.069], [s * 0.081, 0.095, -0.076], 0.048, 0.013);
    bridge(H.chest, [s * 0.204, 0.24, 0], [s * 0.204, 0.199, 0], 0.033);
    // Iliac crests and sacrum join both sockets around the open pubic arch.
    bridge(H.hips, [s * 0.114, 0.073, -0.034], [s * 0.069, -0.028, 0.005], 0.051, 0.035);
    bridge(H.hips, [0, 0.022, -0.044], [s * 0.097, 0.041, -0.04], 0.045, 0.025);
    bridge(H.hips, [s * 0.104, -0.029, 0.001], [0, -0.049, 0.071], 0.018);
    bridge(H.hips, [s * 0.098, -0.032, 0.002], [s * 0.055, -0.106, -0.004], 0.021);
    bridge(H.hips, [s * 0.055, -0.106, -0.004], [0, -0.049, 0.071], 0.014);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, values, size] of [
    ['position', xyz, 3],
    ['normal', norm, 3],
    ['skinIndex', indices, 4],
    ['skinWeight', weights, 4],
    ['aTint', tint, 4],
  ] as const)
    g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  return g;
}
export const girdleGeometry = girdle();
