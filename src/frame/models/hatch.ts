import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { ModelMaterials } from '../../progression/modelkit';
import { AMBER, BRASS, DARK, frameBuilder, GUNMETAL, IRON, OBSIDIAN, PLATE, prism, RED, STEEL, type FramePalette } from './shared';

/** Torso space. The lip and rail are also the pilot's actual palm targets. */
export const LIP = 0.596, EDGE = 3.33, RAIL = 2.14;
const PIN = 2.68;
const across = [0, 0, Math.PI / 2] as const;

function outline(w: number, h: number, c: number): [number, number][] {
  return [[-w+c,-h],[w-c,-h],[w,-h+c],[w,h-c],[w-c,h],[-w+c,h],[-w,h-c],[-w,-h+c]];
}

/** Swaged rear bulkhead. Only the tail of the welded armour is shortened. Keep the
 * nozzles outboard and leave the volume aft of the seat free for the door and pilot. */
export function fitBulkhead(group: THREE.Group): THREE.Group {
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry, p = g.getAttribute('position');
    for (let i = 0; i < p.count; ++i) {
      const z = p.getZ(i);
      if (z > 1.45) p.setZ(i, 1.45 + 0.38 * Math.tanh((z - 1.45) / 0.38));
    }
    g.computeBoundingSphere();
    g.computeBoundingBox();
  });
  return group;
}

type Point = [number, number];
const yAxis = new THREE.Vector3(0, 1, 0);
const link = new THREE.Vector3();

/** A hydraulic clevis between a fixed pin and a moving eye. A rigid barrel
 * covers the sliding end of the polished rod at every extension. */
class Ram {
  private readonly barrel: THREE.Group;
  private readonly rod: THREE.Group;
  constructor(root: THREE.Group, materials: ModelMaterials, paint: FramePalette,
    private readonly anchor: THREE.Vector3, private readonly eye: THREE.Vector3, length: number) {
    const b = frameBuilder(paint), r = frameBuilder(paint);
    b.cyl(0.061, 0.061, length, 10, PLATE, { at: [0, length / 2, 0] });
    b.cyl(0.073, 0.073, 0.065, 10, BRASS, { at: [0, length - 0.045, 0] });
    b.cyl(0.085, 0.085, 0.162, 10, IRON, { at: [0, 0, 0], rot: across });
    r.cyl(0.038, 0.038, 1, 10, STEEL, { at: [0, 0.5, 0] });
    this.barrel = materials.group(b);
    this.rod = materials.group(r);
    this.barrel.position.copy(anchor);
    this.rod.position.copy(anchor);
    root.add(this.barrel, this.rod);
  }

  follow(panel: THREE.Group): void {
    link.copy(this.eye).applyQuaternion(panel.quaternion).add(panel.position).sub(this.anchor);
    this.rod.scale.y = link.length();
    this.barrel.quaternion.setFromUnitVectors(yAxis, link.normalize());
    this.rod.quaternion.copy(this.barrel.quaternion);
  }
}

/** Four independent armour pieces. The same hardpoints carry welded trusses on the Open Frame. */
export class RearHatch {
  readonly root = new THREE.Group();
  readonly crown = new THREE.Group();
  readonly step = new THREE.Group();
  readonly cheeks = [new THREE.Group(), new THREE.Group()];
  private readonly dogs: THREE.Group[] = [];
  private readonly rams: Ram[] = [];
  private readonly plates: THREE.Group[] = [];
  private readonly trusses: THREE.Group[] = [];
  private engine?: THREE.Group;
  private engineZ = 0;
  progress = 0;

  constructor(materials: ModelMaterials, paint: FramePalette) {
    this.root.name = 'frame.hatch';
    const b = frameBuilder(paint);
    // Recessed bucket with bolsters, ribbed upholstery and two harness straps.
    b.solid(prism(outline(0.83, 0.93, 0.19), 0.12, 0.035), DARK, { at: [0, 1.36, 1.86] });
    b.solid(prism(outline(0.36, 0.51, 0.13), 0.14, 0.05), IRON, { at: [0, 1.09, 1.97] });
    b.solid(prism(outline(0.24, 0.15, 0.05), 0.18, 0.04), GUNMETAL, { at: [0, 1.84, 1.98] });
    for (let i = 0; i < 5; i++) b.solid(prism(outline(0.16, 0.042, 0.022), 0.06, 0.012), OBSIDIAN,
      { at: [0, 0.88 + i * 0.132, 2.06] });
    for (const s of [-1, 1]) {
      b.solid(prism(outline(0.087, 0.48, 0.065), 0.25, 0.04), GUNMETAL, { at: [s * 0.38, 1.16, 1.99], rot: [0, 0, -s * 0.09] });
      b.solid(prism(outline(0.039, 0.41, 0.02), 0.052, 0.012), PLATE, { at: [s * 0.22, 1.24, 2.07], rot: [0, 0, -s * 0.18] });
      b.solid(prism(outline(0.054, 0.069, 0.02), 0.044, 0.009), BRASS, { at: [s * 0.23, 1.32, 2.11] });
      // Cast jambs, inset seals and luminous landing guides.
      b.solid(prism(outline(0.138, 0.89, 0.1), 0.91, 0.045), GUNMETAL, { at: [s * 0.82, 1.36, 2.045] });
      b.solid(prism(outline(0.085, 0.68, 0.06), 0.096, 0.014), IRON, { at: [s * 0.783, 1.36, 2.51] });
      b.glow(prism(outline(0.012, 0.54, 0.012), 0.016, 0.004), AMBER, 3, { at: [s * 0.718, 1.36, 2.56] });
      b.cyl(0.034, 0.034, 0.69, 12, BRASS, { at: [s * 0.537, 1.39, RAIL] });
      for (const y of [1.05, 1.73]) b.cyl(0.05, 0.05, 0.22, 10, STEEL, { at: [s * 0.624, y, RAIL], rot: across });
      for (const y of [0.71, 2.01]) {
        b.solid(prism([[-0.18,-0.08],[0.15,-0.08],[0.15,0.08],[0.02,0.08]], 0.61, 0.025), PLATE,
          { at: [s * 0.75, y, 2.2], rot: [0, 0, (s > 0 ? 0 : Math.PI) + (y > 1 ? 1 : -1) * s * 0.7] });
      }
    }
    for (const y of [0.4, 2.32]) b.solid(prism(outline(0.864, 0.128, 0.094), 0.94, 0.04), OBSIDIAN, { at: [0, y, 2.05] });
    for (const s of [-1, 1]) {
      // Angled console wells sit just inside the grab hoops. Cable looms run
      // behind each rail up to the overhead service disconnect.
      b.solid(prism(outline(0.087, 0.23, 0.04), 0.16, 0.023), OBSIDIAN,
        { at: [s * 0.642, 0.857, 2.277], rot: [-0.25, -s * 0.36, 0] });
      for (let i = 0; i < 4; i++) {
        b.glow(prism(outline(0.052 - 0.008 * i, 0.012, 0.008), 0.012, 0.003), i === 2 ? AMBER : '#52e5e0', 3.2,
          { at: [s * 0.603, 0.937 - i * 0.055, 2.35 + i * 0.014], rot: [-0.25, -s * 0.36, 0] });
      }
      const cable = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.6, 0.82, 2.17), new THREE.Vector3(s * 0.61, 1.34, 2.02),
        new THREE.Vector3(s * 0.52, 2.09, 2.03), new THREE.Vector3(s * 0.26, 2.16, 2.29),
      ]);
      b.solid(new THREE.TubeGeometry(cable, 15, 0.028, 6), IRON, { at: [0, 0, 0] });
      b.cyl(0.082, 0.082, 0.3, 10, STEEL, { at: [s * 0.62, 0.44, PIN], rot: across });
      b.cyl(0.076, 0.076, 0.56, 10, STEEL, { at: [s * 1.04, 1.38, 2.37], rot: across });
      b.solid(prism(outline(0.24, 0.084, 0.066), 0.34, 0.03), PLATE, { at: [s * 0.88, 1.38, 2.32] });
    }
    this.root.add(materials.group(b), this.crown, this.step, ...this.cheeks);

    // Each outline is also the centreline for its cage version. Shrink the
    // ceramic face and the interior liner separately to expose the steel edge.
    const panel = (root: THREE.Group, pts: Point[], cx: number, cy: number, depth: number, color: string) => {
      const skin = frameBuilder(paint), cage = frameBuilder(paint);
      const inset = (k: number) => pts.map(([x, y]): Point => [cx + k * (x - cx), cy + k * (y - cy)]);
      skin.solid(prism(inset(0.95), depth, 0.026), GUNMETAL, { at: [0, 0, 0] });
      skin.solid(prism(inset(0.84), 0.098, 0.029), color, { at: [0, 0, depth / 2 + 0.029] });
      skin.solid(prism(inset(0.78), 0.05, 0.015), IRON, { at: [0, 0, -depth / 2] });
      for (let i = 0; i < pts.length; ++i) {
        const [x, y] = pts[i]!, [u, v] = pts[(i + 1) % pts.length]!;
        cage.cyl(0.046, 0.046, Math.hypot(x - u, y - v) + 0.047, 8, i % 3 ? STEEL : BRASS,
          { at: [(x + u) / 2, (y + v) / 2, 0], rot: [0, 0, Math.atan2(x - u, v - y)] });
      }
      const plate = materials.group(skin), gate = materials.group(cage);
      this.plates.push(plate);
      this.trusses.push(gate);
      root.add(plate, gate);
    };
    // A swept central ridge drops between the two shoulder scales. It travels
    // straight up before rotating nose-first onto the top of the backpack.
    panel(this.crown, [[-0.16, 0], [0.16, 0], [0.59, 0.47], [1.02, 0.87], [0.79, 1.16],
      [0.41, 1.29], [-0.41, 1.29], [-0.79, 1.16], [-1.02, 0.87], [-0.59, 0.47]], 0, 0.8, 0.23, PLATE);
    panel(this.step, [[-0.57, -0.14], [0.57, -0.14], [0.84, 0.18], [0.54, 0.4], [0.17, 0.66],
      [-0.17, 0.66], [-0.54, 0.4], [-0.84, 0.18]], 0, 0.24, 0.16, OBSIDIAN);
    const roof = frameBuilder(paint), tread = frameBuilder(paint);
    for (let i = 0; i < 4; ++i) {
      roof.solid(prism(outline(0.19 + i * 0.087, 0.039, 0.033), 0.11, 0.012), OBSIDIAN,
        { at: [0, 0.35 + i * 0.135, 0.205], rot: [0.38, 0, 0] });
      tread.cyl(0.019, 0.019, 1.17 - i * 0.15, 8, STEEL, { at: [0, 0.04 + 0.125 * i, -0.121], rot: across });
    }
    roof.glow(prism(outline(0.47, 0.017, 0.017), 0.02, 0.005), RED, 3.3, { at: [0, 0.915, 0.202] });
    roof.glow(prism(outline(0.33, 0.015, 0.012), 0.02, 0.005), AMBER, 2.2, { at: [0, 0.51, -0.15] });
    tread.cyl(0.048, 0.048, 1.12, 12, STEEL, { at: [0, 0.65, -0.102], rot: across });
    for (const s of [-1, 1]) {
      tread.cyl(0.052, 0.052, 0.32, 12, BRASS, { at: [s * 0.31, 0.65, -0.102], rot: across });
      for (let i = 0; i < 6; i++) tread.cyl(0.054, 0.054, 0.012, 12, IRON,
        { at: [s * (0.19 + i * 0.047), 0.65, -0.102], rot: across });
      const cheek = this.cheeks[s < 0 ? 0 : 1]!;
      // Local origin at the outer pin. The facets retract laterally first,
      // then turn round the shoulder to reveal the return faces and oil lines.
      const points: Point[] = [[0.025, -0.17], [0.2, -0.17], [0.84, -0.63], [1.04, -0.52],
        [1.32, 0.23], [1.13, 0.69], [1.01, 0.79], [0.59, 0.4], [0.16, -0.07], [0.025, -0.07]];
      panel(cheek, points.map(([x, y]) => [s * (x - 0.93), y]), -s * 0.14, 0, 0.19, OBSIDIAN);
      const trim = frameBuilder(paint);
      trim.solid(prism(outline(0.078, 0.34, 0.062), 0.067, 0.018), PLATE,
        { at: [s * 0.092, 0.057, 0.171], rot: [0, 0, -s * 0.24] });
      trim.glow(prism(outline(0.015, 0.2, 0.011), 0.02, 0.003), AMBER, 2.6,
        { at: [-s * 0.051, 0.03, 0.17], rot: [0, 0, -s * 0.24] });
      trim.cyl(0.076, 0.076, 0.49, 10, BRASS, { at: [0, 0, -0.19], rot: [Math.PI / 2, 0, 0] });
      cheek.add(materials.group(trim));
      const latch = frameBuilder(paint);
      latch.solid(prism(outline(0.126, 0.056, 0.038), 0.094, 0.023), BRASS, { at: [0, 0, 0] });
      latch.cyl(0.039, 0.039, 0.064, 8, STEEL, { at: [0, 0, 0.057], rot: [Math.PI / 2, 0, 0] });
      const dog = materials.group(latch);
      dog.rotation.z = s * 0.81;
      cheek.add(dog);
      this.dogs.push(dog);
      this.rams.push(new Ram(this.root, materials, paint, new THREE.Vector3(s * 0.88, 1.38, 2.09),
        new THREE.Vector3(0, 0, -0.225), 0.29));
      const eye = new THREE.Vector3(s * 0.59, 0.62, -0.09);
      roof.cyl(0.089, 0.089, 0.266, 12, BRASS, { at: [eye.x, eye.y, eye.z], rot: across });
      this.rams.push(new Ram(this.root, materials, paint, new THREE.Vector3(s * 0.84, 1.56, 2.37), eye, 0.4));
      const foot = new THREE.Vector3(s * 0.554, 0.216, -0.012);
      tread.cyl(0.075, 0.075, 0.19, 10, BRASS, { at: [foot.x, foot.y, foot.z], rot: across });
      this.rams.push(new Ram(this.root, materials, paint, new THREE.Vector3(s * 0.71, 0.25, 2.42), foot, 0.32));
    }
    this.crown.add(materials.group(roof));
    this.step.add(materials.group(tread));
    this.setGate(false);
    this.pose(0);
  }

  setGate(open: boolean): void {
    for (const g of this.trusses) g.visible = open;
    for (const p of this.plates) p.visible = !open;
  }

  /** The solid engine block and its gimbals ride the upper lift carriage. */
  carry(engine?: THREE.Group): void {
    if (engine === this.engine) return;
    if (this.engine) this.engine.position.set(0, 0, this.engineZ);
    this.engine = engine;
    this.engineZ = engine?.position.z ?? 0;
    this.pose(this.progress);
  }

  pose(t: number): void {
    this.progress = t;
    const pop = smoothstep(0, 0.13, t), split = smoothstep(0.13, 0.51, t);
    const fold = smoothstep(0.26, 0.56, t), lift = smoothstep(0.28, 0.84, t);
    const drop = smoothstep(0.32, 0.79, t);
    const recoil = Math.sin(Math.PI * smoothstep(0.79, 1, t));
    this.crown.position.set(0, 1.22 + 1.29 * lift + 0.053 * recoil, PIN + 0.12 * pop - 0.23 * lift);
    this.crown.rotation.x = -1.21 * smoothstep(0.54, 0.88, t) - 0.035 * recoil;
    this.step.position.set(0, 0.44, PIN + 0.067 * (pop - drop));
    this.step.rotation.x = Math.PI / 2 * drop + 0.075 * recoil;
    for (let i = 0; i < 2; ++i) {
      const s = i ? 1 : -1, cheek = this.cheeks[i]!;
      this.dogs[i]!.position.set(s * (-0.32 + 0.17 * pop), 0.402 - 0.08 * pop, 0.228);
      cheek.position.set(s * (0.93 + 0.85 * split + 0.032 * recoil), 1.29 + 0.11 * fold, PIN + 0.075 * pop - 0.26 * fold);
      cheek.rotation.set(0, -s * 0.95 * fold, -s * 0.17 * fold);
      this.rams[i * 3]!.follow(cheek);
      this.rams[i * 3 + 1]!.follow(this.crown);
      this.rams[i * 3 + 2]!.follow(this.step);
    }
    if (this.engine) this.engine.position.set(0, 0.27 * lift, this.engineZ - 0.34 * lift);
  }
}
