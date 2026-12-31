import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx, GlassRegion } from '../core/contracts';
import { mulberry32 } from '../core/math';
import { isSmallArmsSource } from './destructionMaterials';

// Only these four numbers travel over the wire. The outline, collision and two stages of
// flying debris all use the same local polygon, independent of the random stream used by FX.
export type GlassMark = [x: number, y: number, radius: number, side: number];
export type GlassUpdate = [id: string | number, mark: GlassMark];

function axes(half: THREE.Vector3) {
  const n = half.x < half.y && half.x < half.z ? 0 : half.y < half.z ? 1 : 2;
  const u = (n + 1) % 3, v = (n + 2) % 3;
  return { n, u, v, w: half.getComponent(u), h: half.getComponent(v), depth: half.getComponent(n) };
}

export function fitsPane(half: THREE.Vector3, [x, y, r, side]: GlassMark): boolean {
  const { w, h, depth } = axes(half);
  // Leave a ligament of glass between the hole and every support. Hitting the border
  // unseats the whole pane. The opening is always narrower than the player's capsule.
  return r >= 0.16 && r <= 0.34 && Math.abs(side) === 1 && depth < 0.18 &&
    Math.abs(x) + r + 0.12 < w && Math.abs(y) + r + 0.12 < h;
}

export function punctureAt(center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3,
  at: THREE.Vector3, amount: number, source: string): GlassMark | null {
  if (amount >= 55 || !isSmallArmsSource(source)) return null;
  const local = at.clone().sub(center).applyQuaternion(rotation.clone().invert());
  const { n, u, v, depth } = axes(half);
  if (Math.abs(local.getComponent(n)) > depth + 0.05) return null;
  const mark: GlassMark = [local.getComponent(u), local.getComponent(v), 0.17 + amount * 0.003, Math.sign(local.getComponent(n)) || 1];
  return fitsPane(half, mark) ? mark : null;
}

/** A damaged pane borrows the original glass material and keeps the same Rapier handle. */
export class PiercedGlass {
  readonly mesh: THREE.Mesh;
  readonly remaining: GlassRegion;
  private readonly cracks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly original?: THREE.BufferGeometry;

  constructor(ctx: Ctx, collider: RAPIER.Collider, parent: THREE.Group, material: THREE.Material,
    center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3,
    readonly mark: GlassMark, live: boolean, existing?: THREE.Mesh) {
    const { n, u, v, w, h, depth } = axes(half);
    const [x, y, radius, side] = mark;
    const random = mulberry32(Math.round(x * 8192) ^ (Math.round(y * 8192) << 12));
    const point = (a: number, b: number, z: number) => new THREE.Vector3().setComponent(u, a).setComponent(v, b).setComponent(n, z);
    const origin = new THREE.Vector2(x, y);
    const rim: THREE.Vector2[] = [], frame: THREE.Vector2[] = [];
    // Include all four corners. Split wide angular gaps near the impact and long runs far away.
    const edge = (ax: number, ay: number, bx: number, by: number) => {
      const a = new THREE.Vector2(ax, ay), b = new THREE.Vector2(bx, by);
      const ab = b.clone().sub(a);
      const first = a.clone().sub(origin).normalize(), last = b.clone().sub(origin).normalize();
      const count = Math.min(10, Math.max(Math.ceil(ab.length() / 0.68), Math.ceil(first.angleTo(last) / 0.37)));
      for (let k = 0; k < count; k++) {
        const t = k ? (k + (random() - 0.5) * 0.55) / count : 0;
        const end = a.clone().lerp(b, t);
        const ray = end.clone().sub(origin).normalize();
        frame.push(end);
        rim.push(ray.multiplyScalar(radius * (0.63 + random() * 0.37)).add(origin));
      }
    };
    edge(-w, -h, w, -h);
    edge(w, -h, w, h);
    edge(w, h, -w, h);
    edge(-w, h, -w, -h);
    this.remaining = { rim, frame };

    const outline = new THREE.Shape([new THREE.Vector2(-w, -h), new THREE.Vector2(w, -h),
      new THREE.Vector2(w, h), new THREE.Vector2(-w, h)]);
    outline.holes.push(new THREE.Path(rim));
    const geometry = new THREE.ExtrudeGeometry(outline, { depth: depth * 2, bevelEnabled: false });
    geometry.translate(0, 0, -depth);
    geometry.applyMatrix4(new THREE.Matrix4().makeBasis(point(1, 0, 0), point(0, 1, 0), point(0, 0, 1)));
    const vertices = geometry.getAttribute('position');
    const tint = existing?.geometry.getAttribute('color');
    const color = new THREE.Uint8BufferAttribute(new Uint8Array(vertices.count * 4).fill(255), 4, true);
    if (tint) for (let i = 0; i < vertices.count; i++) color.setXYZ(i, tint.getX(0), tint.getY(0), tint.getZ(0));
    geometry.setAttribute('color', color);
    const { R } = ctx.physics;
    collider.setShape(new R.TriMesh(vertices.array as Float32Array, Uint32Array.from({ length: vertices.count }, (_, i) => i),
      R.TriMeshFlags.MERGE_DUPLICATE_VERTICES | R.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES));
    this.original = existing?.geometry;
    this.mesh = existing ?? new THREE.Mesh(geometry, material);
    this.mesh.geometry = geometry;
    if (!existing) {
      this.mesh.position.copy(center);
      this.mesh.quaternion.copy(rotation);
      parent.add(this.mesh);
    }

    // Two facets along each fracture. The dark bevel reads against a flashlight or the
    // sky and the pale lip catches light in a dark room. Taper the branches to a point.
    const lines: THREE.Vector3[] = [], colors: number[] = [];
    const split = (a: THREE.Vector2, b: THREE.Vector2, width: number, endWidth: number) => {
      const across = point(a.y - b.y, b.x - a.x, 0).normalize();
      const pa = point(a.x, a.y, 0), pb = point(b.x, b.y, 0);
      const glint = 0.86 + random() * 0.65;
      for (const face of [-1, 1]) {
        const light = face === 1 ? glint : width > 0.005 ? 0.035 : 0.31;
        const qa = pa.clone().addScaledVector(across, width * face);
        const qb = pb.clone().addScaledVector(across, endWidth * face);
        lines.push(pa, pb, qa, qa, pb, qb);
        for (let i = 0; i < 6; i++) colors.push(0.57 * light, 0.9 * light, light);
      }
    };
    const joints = rim.map((a, i) => a.clone().lerp(frame[i]!, Math.min(0.48, (0.06 + random() * 0.12) / a.distanceTo(frame[i]!))));
    rim.forEach((a, i) => {
      const next = (i + 1) % rim.length;
      split(a, rim[next]!, 0.01 + random() * 0.007, 0.009);
      const joint = joints[i]!;
      if (random() < 0.74) split(joint, joints[next]!, 0.004, 0.003);
      if (random() < 0.2) return;
      const reach = Math.min(1, (0.12 + random() * 0.76) / joint.distanceTo(frame[i]!));
      const tip = joint.clone().lerp(frame[i]!, reach);
      const kink = joint.clone().lerp(tip, 0.44);
      kink.x += (random() - 0.5) * 0.052;
      kink.y += (random() - 0.5) * 0.052;
      split(a, joint, 0.008, 0.0055);
      split(joint, kink, 0.0055, 0.004);
      split(kink, tip, 0.004, 0.0015);
      if (random() < 0.6) {
        const branch = kink.clone().lerp(tip, 0.62).rotateAround(kink, 0.54);
        branch.set(THREE.MathUtils.clamp(branch.x, -w, w), THREE.MathUtils.clamp(branch.y, -h, h));
        split(kink, branch, 0.0035, 0.001);
      }
    });
    const hairlines = new THREE.BufferGeometry().setFromPoints(lines);
    hairlines.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.cracks = new THREE.Mesh(hairlines, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    this.cracks.renderOrder = 1;
    this.mesh.add(this.cracks);

    if (live) {
      // The bullet camera keeps a pane whole until its own round gets there.
      this.cracks.userData.wallFrame = ctx.time?.frame;
      const at = point(x, y, depth * side).applyQuaternion(rotation).add(center);
      ctx.fx?.glassBreak?.(center, rotation, half, at, { rim });
      ctx.audio?.play?.('glass_break', { position: at, volume: 0.42, pitch: 1.35, pitchJitter: 0.07 });
      ctx.events?.emit?.('world:glassBreak', { position: at });
    }
  }

  dispose(): void {
    this.cracks.removeFromParent();
    this.cracks.geometry.dispose();
    this.cracks.material.dispose();
    this.mesh.geometry.dispose();
    if (this.original) this.mesh.geometry = this.original;
    else this.mesh.removeFromParent();
  }
}
