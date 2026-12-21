/** A cracked plate on a flexible strip of scalp. The attachment follows the
 * fitted edge in head space. Gravity and the moving pivot work in world space. */
import * as THREE from 'three';
import type { FlapSite } from './cranial';
import type { SliceField } from './sliced';
import { fan, loft, Paint, Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3;
const lift = new V(), out = new V(), anchor = new V(), accel = new V(), speed = new V();
const at = new V(), dir = new V(), turn = new THREE.Quaternion();
const tick = 1 / 120;
const clamp = THREE.MathUtils.clamp;

// Local Y runs up the broken plate. Its negative Z face is exposed bone.
// Rings at the root form the soft hinge. Above that the whole plate swings rigidly.
function plate(site: FlapSite): THREE.BufferGeometry {
  const s = new Soup(), { length, width, phase, soft } = site;
  const split = Math.sin(phase * 3.9), lean = Math.cos(phase * 2.3);
  const profile = soft ? [1, 0.96, 0.93, 0.84, 0.92, 0.83, 0.78, 0.64, 0.6, 0.48, 0.28, 0.10]
    : split > 0.36 ? [0.8, 0.6, 0.44, 0.51, 0.74, 0.96, 1, 0.96, 0.86, 0.87, 0.78, 0.55]
    : split < -0.36 ? [0.52, 0.31, 0.23, 0.38, 0.73, 1, 0.88, 0.64, 0.57, 0.38, 0.28, 0.1]
    : [0.65, 0.54, 0.29, 0.41, 0.85, 0.94, 1, 0.91, 0.83, 0.75, 0.48, 0.18];
  const thickness = Math.min(width * 0.29, soft ? 0.0034 : 0.0076);
  const rings = profile.map((w, i) => Array.from({ length: 24 }, (_, j) => {
    const a = j * Math.PI / 12, t = i / (profile.length - 1);
    const x = Math.cos(a), z = -Math.sin(a);
    const jag = Math.sin(phase + 15 * x) * 0.061 + Math.cos(phase + 7 * x + i) * 0.049;
    const y = t + (i < 4 ? 0 : jag * t + x * 0.17 * t * lean + t * t * Math.sin(x * 9 + phase) * 0.082);
    const r = w + (i > 3 ? Math.sin(phase + i * 2.2 + x * 3.6) * 0.14 : 0);
    return new V(width * (x * r + t * t * 0.43 * lean), y * length,
      thickness * Math.sign(z) * Math.sqrt(Math.abs(z)) * (i < 4 ? 0.54 : 1)
      + width * (-0.25 * x * x * w + 0.055 * Math.cos(i + phase) - t * t * (soft ? 0.52 : 0.29)));
  }));
  const ids = loft(s, rings, (_, o, i, j) => {
    const k = 0.46 + 0.25 * Math.cos(j * 0.74 + phase) + 0.18 * Math.sin(i * 1.37 + j);
    if (j > 13 && j < 23 && i < 10 && (soft || i < 6 + 3 * Math.sin(phase + j))) {
      return tissue.head(o, k).stain(0.18 + 0.32 * k);
    }
    if (soft) return j === 0 || j === 12 ? tissue.fat(o, k).blood(0.52) : tissue.muscle(o, k).blood(0.38);
    if (i < 4) return tissue.muscle(o, k).blood(0.47);
    if (j === 0 || j === 12 || i === 11) return tissue.sponge(o, k);
    if (j < 12) return tissue.bone(o, k).stain(k).blood(0.13 + 0.33 * k);
    return tissue.muscle(o, k).blood(0.42 + 0.28 * k);
  });
  fan(s, ids[0]!, new V(), tissue.muscle(new Paint()), true);
  const tip = rings.at(-1)!.reduce((p, q) => p.add(q), new V()).divideScalar(24);
  fan(s, ids.at(-1)!, tip, (soft ? tissue.muscle : tissue.sponge)(new Paint()).stain(0.4));
  for (let i = 0; i < 3; i++) {
    const j = 2 + 4 * i;
    const path = rings.slice(0, i === 1 ? 8 : i + 4).map((r, k) => {
      const p = r[j]!.clone();
      p.x += width * 0.09 * Math.sin(phase + i + k * 1.5);
      p.z -= width * 0.055;
      return p;
    });
    tube(s, path, (_, t) => width * (0.105 - 0.08 * t), (_, o) => i === 1
      ? tissue.vein(o).blood(0.38) : tissue.muscle(o).blood(0.52), { sides: 5 });
  }
  const g = s.geometry();
  // A conservative sphere about the hinge stays valid as the plate rotates.
  g.boundingSphere = new THREE.Sphere(new V(), length * 1.6 + width);
  g.boundingBox = null;
  g.setAttribute('aRest', g.getAttribute('position').clone());
  return g;
}

export class SkullFlap {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly prev = new V();
  private readonly velocity = new V();
  private angle: number;
  private rate: number;
  private carry = 0;
  private readonly hinge = new THREE.Quaternion();
  private sleeping = 0;
  private readonly lastUp = new V();

  constructor(readonly site: FlapSite, mat: THREE.Material, parent: THREE.Group, private readonly start?: number) {
    const { normal, outward, root, phase } = site;
    this.mesh = new THREE.Mesh(plate(site), mat);
    this.mesh.name = site.soft ? 'wound:skin-flap' : 'wound:skull-flap';
    this.mesh.position.copy(root);
    this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V().crossVectors(normal, outward), normal, outward));
    this.hinge.copy(this.mesh.quaternion);
    const settled = start === undefined;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    this.prev.copy(root).applyMatrix4(parent.matrixWorld);
    this.angle = settled ? 2.4 : 0.44;
    this.rate = settled ? 0 : 8 + 4 * Math.sin(phase);
    this.draw(settled ? 1 : 0);
  }

  private draw(unfold: number): void {
    const g = this.mesh.geometry, rest = g.getAttribute('aRest'), pos = g.getAttribute('position');
    const { length, phase } = this.site;
    // Start folded into the wound. Rotate the whole strip around its root
    // as the cut reaches it, leaving the free hinge motion running underneath.
    this.mesh.quaternion.copy(this.hinge);
    if (unfold < 1) this.mesh.rotateX((this.site.soft ? -3.3 : -2.48) * (1 - unfold * unfold * (3 - 2 * unfold)));
    const joint = length * 0.31;
    const twist = (this.site.soft ? 0.42 : 0.19) * Math.sin(phase) + 0.011 * this.rate;
    for (let i = 0; i < rest.count; i++) {
      const t = clamp(rest.getY(i) / joint, 0, 1);
      // Leave the root buried in the rim as the strip curls over the edge.
      const flex = this.site.soft ? clamp(rest.getY(i) / length, 0, 1) : 0;
      const angle = THREE.MathUtils.lerp(1.14, this.angle, t * t) + flex * (0.34 + 0.016 * this.rate);
      const x = rest.getX(i), y = rest.getY(i) - joint * t, z = rest.getZ(i);
      const bend = t * twist;
      const across = x * Math.cos(bend) - z * Math.sin(bend);
      const deep = x * Math.sin(bend) + z * Math.cos(bend);
      pos.setXYZ(i, across, joint * t * (0.52 - t * 0.39) + y * Math.cos(angle) - deep * Math.sin(angle),
        joint * (t * 1.35 - 0.28) + y * Math.sin(angle) + deep * Math.cos(angle));
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }

  update(matrix: THREE.Matrix4, dt: number, floor: number, now: number): void {
    if (dt <= 0) return;
    const { root, length, normal, outward, phase } = this.site;
    anchor.copy(root).applyMatrix4(matrix);
    lift.copy(normal).transformDirection(matrix);
    out.copy(outward).transformDirection(matrix);
    const moved = this.prev.distanceToSquared(anchor);
    if (moved > 1e-9 || lift.distanceToSquared(this.lastUp) > 1e-6) this.sleeping = 0;
    if (this.sleeping > 1.5) return;
    this.lastUp.copy(lift);
    this.sleeping += dt;
    speed.subVectors(anchor, this.prev).multiplyScalar(1 / dt);
    if (dt > 0.15 || moved > 0.16) {
      speed.setScalar(0);
      this.velocity.setScalar(0);
      this.rate = 0;
    }
    this.prev.copy(anchor);
    accel.subVectors(this.velocity, speed).multiplyScalar(1 / dt).clampLength(0, 42);
    accel.y -= 9.81;
    this.velocity.copy(speed);
    this.carry += Math.min(dt, 0.066);
    const spring = (this.site.soft ? 10 : 18) + 5 * Math.sin(phase);
    while (this.carry >= tick) {
      this.carry -= tick;
      const sn = Math.sin(this.angle), cs = Math.cos(this.angle);
      const moment = (accel.dot(out) * cs - accel.dot(lift) * sn) / (length * 0.55);
      this.rate += tick * (moment - spring * (this.angle - 1.5) - this.rate * 5.8);
      this.rate = clamp(this.rate, -19, 19);
      this.angle += this.rate * tick;
      const tip = anchor.y + length * (0.31 * out.y + 0.69 * (sn * out.y + cs * lift.y));
      if (tip < floor + 0.005) {
        const derivative = cs * out.y - sn * lift.y;
        if (this.rate * derivative < 0) this.rate *= -0.2;
        this.angle += clamp((floor + 0.005 - tip) * derivative / length, -0.16, 0.16);
      }
      if (this.angle > 2.87 || this.angle < 0.21) {
        this.angle = clamp(this.angle, 0.21, 2.87);
        this.rate *= -0.31;
      }
    }
    this.draw(this.start === undefined ? 1 : clamp((now - this.start) / 0.064, 0, 1));
  }

  /** Hand the deformed mesh to the normal loose-piece lifetime and collision budget. */
  detach(sliced: SliceField | undefined, impulse: THREE.Vector3): void {
    const mesh = this.mesh, g = mesh.geometry;
    mesh.updateWorldMatrix(true, false);
    mesh.removeFromParent();
    if (!sliced) { g.dispose(); return; }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const origin = g.boundingBox!.getCenter(new V());
    at.copy(origin).applyMatrix4(mesh.matrixWorld);
    mesh.matrixWorld.decompose(dir, turn, speed);
    g.translate(-origin.x, -origin.y, -origin.z);
    g.addGroup(0, g.index!.count, 0);
    const { min, max } = g.boundingBox!;
    const hull = new Float32Array(36 * 3);
    const pos = g.getAttribute('position');
    for (let i = 0; i < 36; i++) dir.fromBufferAttribute(pos, Math.floor(i * pos.count / 36)).toArray(hull, i * 3);
    const side = { geometry: g, origin, hull, min, max, capArea: 0, capCenter: new V(), capNormal: new V(0, 0, 1) };
    // Carry the pivot and hinge velocities into the rigid body. Discard the
    // impulse component that would launch the fragment back through the skull.
    dir.set(0, 0, 1).applyQuaternion(turn);
    const tangent = this.rate * this.site.length * 0.45;
    speed.set(0, -Math.sin(this.angle) * tangent, Math.cos(this.angle) * tangent).applyQuaternion(turn);
    speed.add(this.velocity).clampLength(0, 4).addScaledVector(impulse, 1.5);
    speed.addScaledVector(dir, Math.max(0, 0.85 - 1.5 * impulse.dot(dir)));
    const half = sliced.throwPiece(side, mesh.material, at, turn, speed, 14, 0, mesh.material);
    half.shared = false;
  }
}
