import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, SkinnedMesh, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance } from '../../core/contracts';
import { smoothstep } from '../../core/math';
import { Ligaments } from './ligaments';
import { muscleBed, tears, tornSteel } from './rupture';

const ivory = new Color(0xb49074), stain = new Color(0x55090a), shade = new Color();
const point = new Vector3(), tip = new Vector3(), axis = new Vector3(0, 1, 0);
// Centre of the fixed pack under the breakable armour, in the chest's bind frame.
const surface = new Vector3(0, 0.155, -0.568);
const recessed = new WeakMap<BufferGeometry, BufferGeometry>();

/** Push the actual back panel in, leaving its perimeter and the exhausts intact.
 * Share the original skin weights, UVs and indices. Other instances keep their
 * own intact panel, including after this one returns to the pool. */
function recess(skin: SkinnedMesh): BufferGeometry {
  const src = skin.geometry;
  const cached = recessed.get(src);
  if (cached) return cached;
  const bind = skin.skeleton.boneInverses[B.chest]!;
  const pos = src.getAttribute('position').clone();
  const bones = src.getAttribute('skinIndex');
  const colors = src.getAttribute('aColor').clone();
  for (let i = 0; i < pos.count; i++) {
    if (bones.getX(i) !== B.chest) continue;
    point.fromBufferAttribute(pos, i).applyMatrix4(bind).sub(surface);
    if (Math.abs(point.z) > 0.018) continue;
    const depth = smoothstep(0.222, 0.122, Math.abs(point.x)) * smoothstep(0.267, 0.17, Math.abs(point.y));
    if (!depth) continue;
    pos.setZ(i, pos.getZ(i) + 0.188 * depth);
    const shade = 1 - 0.85 * depth;
    colors.setXYZ(i, colors.getX(i) * shade, colors.getY(i) * shade, colors.getZ(i) * shade);
  }
  const out = new BufferGeometry();
  for (const [key, attr] of Object.entries(src.attributes)) out.setAttribute(key, attr);
  out.setAttribute('position', pos);
  out.setAttribute('aColor', colors);
  out.setIndex(src.index);
  out.boundingBox = src.boundingBox;
  out.boundingSphere = src.boundingSphere;
  recessed.set(src, out);
  return out;
}

/** Sculpt lobes into a single irregular arch with darker recessed facets and patches of exposed bone. */
function vertebra(index: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const exposure = 1 - 0.68 * smoothstep(2, 4.5, Math.abs(index - 4.5));
  const lobe = (x: number, y: number, z: number, w: number, h: number, d: number, tilt: number, tint: number) => {
    const shape = new SphereGeometry(1, 14, 9);
    const pos = shape.getAttribute('position');
    const rgb: number[] = [];
    for (let j = 0; j < pos.count; j++) {
      point.fromBufferAttribute(pos, j);
      const wave = Math.sin(point.x * 8 + point.z * 5 + index) * Math.cos(point.y * 7 + index * 5);
      const rim = 1 + wave * 0.115;
      const flare = 1 - point.z * 0.27;
      pos.setXYZ(j, point.x * rim * w * flare, point.y * rim * h * flare, point.z * d * rim);
      const bare = Math.max(0, tint - 0.47 * point.z - 0.39 * Math.abs(point.y) + wave * 0.31);
      shade.copy(stain).lerp(ivory, Math.min(1, bare)).multiplyScalar((0.55 + 0.25 * wave) * exposure);
      rgb.push(shade.r, shade.g, shade.b);
    }
    shape.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    shape.computeVertexNormals();
    shape.rotateY(tilt).translate(x, y, z);
    parts.push(shape);
  };
  lobe(0, 0, 0.014, 0.057, 0.042, 0.047, 0, 0.075);
  lobe(0, -0.008, -0.046, 0.015, 0.017, 0.038, 0, 0.41);
  for (const s of [-1, 1]) {
    lobe(s * 0.026, 0.003, -0.031, 0.04, 0.023, 0.022, -s * 0.46, 0.37);
    lobe(s * 0.06, 0, -0.011, 0.037, 0.013, 0.017, s * 0.34, 0.26);
    lobe(s * 0.033, 0.02, -0.022, 0.017, 0.018, 0.021, s * 0.21, 0.32);
  }
  return mergeGeometries(parts);
}

// Chipped flanges at the two ends of the break. The base of each shard
// stays embedded in the compressed arch as the broken halves spring apart.
function fractureEnd(): BufferGeometry {
  const chips: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.01;
    const length = 0.057 + 0.02 * Math.cos(5 * i) - 0.32 * Math.abs(x);
    const chip = new CylinderGeometry(i % 3 === 0 ? 0.002 : 0.006, 0.014 + 0.005 * Math.sin(i * 7), length, 5, 2);
    const pos = chip.getAttribute('position');
    const rgb: number[] = [];
    for (let j = 0; j < pos.count; j++) {
      const u = pos.getY(j) / length + 0.5;
      pos.setY(j, pos.getY(j) + u * (pos.getX(j) * 1.3 - pos.getZ(j)));
      shade.copy(stain).lerp(ivory, Math.min(1, 1.62 * u)).multiplyScalar(0.79 + 0.25 * u);
      rgb.push(shade.r, shade.g, shade.b);
    }
    chip.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    chip.computeVertexNormals();
    chip.translate(0, length / 2, 0).rotateX(-0.27 + 0.33 * Math.sin(i * 11))
      .rotateZ(-0.47 - 5 * x + 0.29 * Math.cos(i * 3)).translate(x, 0.008, -0.023 + 0.014 * Math.cos(i * 8));
    chips.push(chip);
  }
  return mergeGeometries(chips);
}

// Only the transforms change between scenes. Share the sculpted surfaces even
// if the previous Juggernaut was interrupted or its model was pooled.
function buildSurfaces() {
  return {
    ball: new SphereGeometry(1, 12, 8),
    muscle: muscleBed(),
    fracture: fractureEnd(),
    steel: [-1, 1].flatMap(side => tears.slice(1).map((_, i) => tornSteel(side, i))),
    bones: Array.from({ length: 10 }, (_, i) => vertebra(i)),
  };
}
let shared: ReturnType<typeof buildSurfaces> | undefined;

/** Chest-local coordinates. -Z points out of his back, +Y towards his neck. */
export class OpenBack {
  readonly root = new Group();
  private readonly originals = new Map<SkinnedMesh, BufferGeometry>();
  private readonly vertebrae: Group[] = [];
  private readonly fractures: Mesh[] = [];
  private readonly edges: Mesh[] = [];
  private readonly tendons: { mesh: Mesh; anchor: Vector3; joint: Group; release: number; width: number }[] = [];
  private readonly steel = new MeshStandardMaterial({ vertexColors: true, metalness: 0.8, roughness: 0.45, side: DoubleSide });
  private readonly tissue = new MeshStandardMaterial({ color: 0x530809, roughness: 0.35 });
  private readonly dark = new MeshStandardMaterial({ color: 0x210207, roughness: 0.51 });
  private readonly bone = new MeshStandardMaterial({ vertexColors: true, roughness: 0.39 });
  private readonly cord = new MeshStandardMaterial({ color: 0x8a2b20, roughness: 0.28 });
  private readonly muscle = new MeshStandardMaterial({ vertexColors: true, roughness: 0.344 });
  private readonly cordFibres = new Ligaments();
  private readonly discs: Mesh[] = [];

  constructor(private readonly body: Pick<CharacterInstance, 'mesh' | 'root'>) {
    const surfaces = shared ??= buildSurfaces();
    this.root.position.copy(surface);
    const bed = new Mesh(surfaces.ball, this.dark);
    bed.position.z = 0.178;
    bed.scale.set(0.192, 0.28, 0.04);
    this.root.add(this.cordFibres.mesh, bed, new Mesh(surfaces.muscle, this.muscle));
    for (const side of [-1, 1]) {
      for (let i = 0; i < tears.length - 1; i++) {
        const edge = new Mesh(surfaces.steel[this.edges.length]!, this.steel);
        edge.position.set(side * 0.17, 0, 0.021);
        this.edges.push(edge);
        this.root.add(edge);
      }
    }
    for (const [i, geometry] of surfaces.bones.entries()) {
      const v = new Group();
      this.root.add(v);
      this.vertebrae.push(v);
      const m = new Mesh(geometry, this.bone);
      m.scale.set(0.80 + 0.08 * Math.sin(i * 1.35), 1.03, 0.95);
      m.rotation.set(-0.2, Math.sin(i) * 0.11, Math.cos(i * 5) * 0.09);
      v.add(m);
      if (i === 4 || i === 5) {
        const edge = new Mesh(surfaces.fracture, this.bone);
        edge.rotation.z = i === 4 ? 0 : Math.PI;
        edge.rotation.y = i === 4 ? -0.29 : 0.35;
        edge.visible = false;
        this.fractures.push(edge);
        v.add(edge);
      }
      if (i > 0) {
        const disc = new Mesh(surfaces.ball, i === 5 ? this.cord : this.tissue);
        this.discs.push(disc);
        this.root.add(disc);
      }
      for (const side of [-1, 1]) {
        if ((i + side) % 4 === 0) continue;
        const mesh = new Mesh(surfaces.ball, (i - side) % 3 === 0 ? this.cord : this.tissue);
        this.root.add(mesh);
        const anchor = new Vector3(side * (0.112 + 0.019 * Math.sin(i * 4)), (i - 4.5) * 0.05 + 0.03 * Math.cos(i * 5 + side), 0.078);
        // The first yank strips the fine attachments. The deeper fibres
        // hold until the second yank or the actual break.
        const release = 0.18 + 0.8 * ((i * 13 + 3 * side + 11) % 17) / 16;
        const width = mesh.material === this.cord ? 0.004 : 0.011 + 0.004 * Math.sin(51 * anchor.y);
        this.tendons.push({ mesh, joint: v, anchor, release, width });
      }
    }
  }

  private stretch(mesh: Mesh, start: Vector3, end: Vector3, width: number): void {
    mesh.position.lerpVectors(start, end, 0.5);
    mesh.scale.set(width, point.subVectors(end, start).length() * 0.6, width);
    mesh.quaternion.setFromUnitVectors(axis, point.normalize());
  }

  pose(open: number, pull: number, split: number, torque: number, torn = 0, spring = 0, rupture = 0): void {
    this.root.visible = open > 0;
    if (!this.root.visible) return;
    // The fist breaks through the middle. Pulling at the fracture
    // folds the two sides back with different delays, then the tips rebound.
    for (let i = 0; i < this.edges.length; i++) {
      const right = i >= 3, centre = i % 3 === 1;
      const flex = centre ? 1 : 0.43;
      const start = (right ? 0 : 0.064) + (centre ? 0 : 0.074);
      const bend = smoothstep(start, 0.95, open);
      const angle = 0.078 + 0.91 * flex * open + (1.97 - 0.48 * flex) * bend
        + 0.17 * Math.cos(4 * i + 1) * open + 0.21 * spring * flex;
      this.edges[i]!.rotation.y = right ? -angle : angle;
    }
    for (let i = 0; i < 10; i++) {
      const v = this.vertebrae[i]!;
      const u = (i - 4.5) / 4.5;
      const middle = 1 - u * u;
      const twist = torque * u * middle;
      // The lower arc gives first. The other side resists for a few
      // frames and recoils into the cavity after the last fibres let go.
      const give = u < 0 ? split : smoothstep(0.18, 1, split);
      if (i === 4 || i === 5) {
        v.scale.set(1 + 0.13 * give, 1 - 0.31 * give, 1 - 0.19 * give);
        const edge = this.fractures[i - 4]!;
        edge.visible = give > 0;
        edge.scale.y = 1.35 * give;
      }
      const gap = give * Math.sign(u) * smoothstep(1, 0, Math.abs(u));
      // Positive Z is inside the pack. The tips start below its rim and the
      // outer joints stay buried even when the centre is pulled clear.
      const seat = 0.112 + 0.038 * u * u;
      const lift = 0.27 * pull * middle ** 1.31;
      v.position.set(twist * 0.17 - gap * 0.115 + 0.012 * Math.sin(u * 5), u * 0.264 + gap * 0.079,
        seat - lift + 0.072 * gap + twist * 0.13);
      v.rotation.set(Math.atan(2.1 * u * pull) + gap * 0.58, 0.32 * gap + 0.85 * twist, -0.4 * gap - 0.35 * torque * middle);
    }
    // Keep both arcs connected as the pull widens the joint spacing.
    // Only the joint between the hands gives way.
    for (const [i, disc] of this.discs.entries()) {
      const gap = i === 4 ? split : 0;
      disc.visible = gap < 0.94;
      if (disc.visible) this.stretch(disc, this.vertebrae[i]!.position, this.vertebrae[i + 1]!.position, 0.034 * (1 - gap));
    }
    this.cordFibres.pose(this.vertebrae[4]!.position, this.vertebrae[5]!.position, 0.033, rupture);
    for (const { mesh, anchor, joint, release, width } of this.tendons) {
      const part = smoothstep(release - 0.09, release, torn);
      tip.lerpVectors(joint.position, anchor, 0.88 * part);
      tip.y -= 0.055 * part;
      tip.z += 0.036 * part;
      const tension = smoothstep(0.08, 0.27, anchor.distanceTo(tip));
      this.stretch(mesh, anchor, tip, width * (1 - 0.59 * tension));
    }
    this.root.updateMatrixWorld(true);
  }

  grip(right: boolean, out: Vector3): Vector3 {
    return this.vertebrae[right ? 3 : 6]!.getWorldPosition(out);
  }

  /** Follow the folded metal, leaving room for the palm above it. */
  rim(right: boolean, y: number, out: Vector3): Vector3 {
    const edge = this.edges[(right ? 3 : 0) + (y < tears[1]! ? 0 : 1)]!;
    out.set(right ? -0.115 : 0.115, y, -0.017).applyMatrix4(edge.matrix);
    out.z -= 0.036;
    return this.root.localToWorld(out);
  }

  get applied(): boolean {
    const skin = this.body.mesh;
    const src = skin && this.originals.get(skin);
    return !!src && skin.geometry === recessed.get(src);
  }

  /** Match the skin and its wound backing, including changes of detail. */
  apply(): void {
    const skin = this.body.mesh;
    if (!skin || !this.root.visible || !this.root.parent || this.applied) return;
    const src = skin.geometry, dent = recess(skin);
    for (const mesh of this.body.root.children) {
      if (mesh instanceof SkinnedMesh && mesh.geometry === src) {
        this.originals.set(mesh, src);
        mesh.geometry = dent;
      }
    }
  }

  detach(): void {
    this.root.removeFromParent();
    for (const [mesh, src] of this.originals) {
      if (mesh.geometry === recessed.get(src)) mesh.geometry = src;
    }
    this.originals.clear();
  }

  dispose(): void {
    this.detach();
    this.cordFibres.dispose();
    for (const item of [this.bone, this.tissue, this.dark, this.steel, this.cord, this.muscle]) item.dispose();
  }
}
