import { Group, Mesh, Quaternion, Vector3 } from 'three';
import { smoothstep } from '../../core/math';
import { curve, Soup, tissue, tube } from './kit';
import { vertebra } from './neck';
import { stumpMaterial } from './material';

const links = 6, pitch = 0.055;
const down = new Vector3(0, -1, 0);
const direction = new Vector3(), pivot = new Vector3(), inverse = new Quaternion();

// The same vertebra and spinal canal as the body's neck cut, scaled to
// the Juggernaut. Each rigid piece overlaps the cartilage of the next.
function section(index: number) {
  const last = index === links - 1;
  const soup = new Soup();
  const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
  vertebra(soup, at(0, 0, 0), { broken: last, cord: last ? 0.015 : 0.009, blood: 0.22 + 0.12 * Math.cos(index * 1.5) });
  if (!last) {
    tube(soup, [at(0, 0.011, 0), at(0, 0.017, 0), at(0, 0.023, 0)],
      i => i === 1 ? 0.012 : 0.014, (_, paint) => tissue.cartilage(paint).stain(0.57), { sides: 12 });
  }
  for (const side of [-1, 1]) {
    const tail = last ? (side < 0 ? 0.049 : 0.033) : 0.025;
    const arc = curve([at(side * 0.014, -0.003, -0.006), at(side * 0.018, 0.009, -0.001),
      at(side * 0.012, tail, last ? 0.009 : -0.006)], 8);
    tube(soup, arc, (_, t) => 0.006 * (last ? 1 - 0.82 * t : 1 - 0.31 * Math.sin(t * Math.PI)),
      (_, paint, i) => tissue.muscle(paint, 0.47 + 0.24 * Math.sin(i)).stain(0.41), { sides: 7 });
  }
  // Flaps around the arches and torn ends. Twist the cut towards the
  // pulling hand to show the forked processes along the side of the bone.
  const side = index % 2 ? -1 : 1;
  tube(soup, curve([at(0, -0.004, -0.023), at(0.011 * side, 0.007, -0.031),
    at(0.006 * side, 0.018, -0.028), at(0.017 * side, last ? 0.042 : 0.027, -0.02)], 9),
    (_, t) => 0.0075 * (1 - t * 0.8), (_, paint, i) => tissue.muscle(paint, 0.3 + i * 0.05).stain(0.53),
    { sides: 7, squash: 0.63 });
  // Keep the scale along the chain constant. Vary the lateral wings,
  // ridges and the height of the leading edge at each joint.
  return soup.geometry(p => {
    const wave = Math.cos(p.x * 286 + p.z * 504 + index * 2.5);
    p.y += 0.0015 * wave + p.x * 0.12 * Math.sin(3.7 * index);
    p.x *= 0.98 + 0.1 * Math.sin(index * 4.1) + 0.08 * wave;
    p.z = p.z * (0.95 + 0.11 * wave) + 0.012;
  }).rotateZ(Math.PI).scale(2.58, 2.8, 2.58);
}

let sections: ReturnType<typeof section>[] | undefined;

/** Runs from the base of the skull into the collar. On the rip the very
 * same assembly moves onto the severed head, including its broken tip. */
export class NeckChain extends Group {
  private readonly axis = down.clone();

  constructor(private readonly side: number) {
    super();
    this.position.set(0, 0.004, 0.063);
    this.visible = false;
    const material = stumpMaterial({ neck: 0x7f1410, head: 0x4b120b, limb: true });
    sections ??= Array.from({ length: links }, (_, i) => section(i));
    for (const shape of sections) this.add(new Mesh(shape, material));
  }

  extract(socket: Vector3, extension: number): void {
    this.visible = extension > 0;
    if (!this.visible) return;
    this.axis.copy(socket);
    this.worldToLocal(this.axis);
    const depth = this.axis.length();
    this.axis.normalize();
    pivot.setScalar(0);
    for (const [i, part] of this.children.entries()) {
      part.visible = i * pitch < depth;
      part.position.copy(pivot);
      part.quaternion.setFromUnitVectors(down, this.axis);
      part.rotateY(this.side * (1.8 + 0.17 * Math.sin(1.9 * i) + extension * i * 0.13));
      pivot.addScaledVector(this.axis, pitch);
    }
  }

  /** The pull takes up the slack from the skull down. The end trails the
   * reversal at the top of the swing, then folds sideways at the slam. */
  swing(helmet: Quaternion, body: Quaternion, age: number, drop: number): void {
    inverse.copy(helmet).invert().multiply(body);
    pivot.setScalar(0);
    for (const [i, part] of this.children.entries()) {
      const u = i / (links - 1);
      const time = age - 0.068 * u;
      const sway = 0.53 * Math.sin(time * 15.5) * Math.exp(-2.9 * time);
      const drag = smoothstep(0.31, 0.54, time) * (1 - smoothstep(0.75, 0.96, time));
      direction.set(this.side * (sway - drag * (0.22 + 0.64 * u) + 2.8 * drop),
        -1 + drop * (1.1 + 1.2 * u), -0.29 * Math.cos(14 * time) + 0.21 * u - 0.35 * drop);
      direction.normalize().applyQuaternion(inverse).lerp(this.axis, 1 - smoothstep(0, 0.13, time)).normalize();
      part.visible = true;
      part.position.copy(pivot);
      part.quaternion.setFromUnitVectors(down, direction);
      part.rotateY(this.side * (1.8 + 0.17 * Math.sin(1.9 * i) + i * 0.13 + 0.43 * Math.sin(time * 13) * u));
      pivot.addScaledVector(direction, pitch);
    }
  }
}
