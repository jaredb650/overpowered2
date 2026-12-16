/** A heavier fold between two parting faces. The four stitches can yield
 * independently. The same moving centre then hangs from one face, or falls
 * away, leaving shorter collars on the original two pieces. */
import { Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 as V } from 'three';
import type { Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore6 } from '../../core/gore6';
import { clamp } from '../../core/math';
import { GRAVITY } from '../../physics/Physics';
import type { FlyingPiece } from '../partingFilm';
import { LIMB_R } from './limb';
import { LIMB_STUMP_TAG, mountedStump, stumpTear } from './limbs';
import { stumpMaterialInfo } from './material';
import { seat, under, visible } from './separation';
import { FoldContact } from './separationContact';
import { FoldSurface } from './separationSurface';

const point = new V(), axis = new V(), side = new V(), delta = new V(), v = new V();
const inv = new Matrix4(), pose = new Matrix4();
const vectors = (n: number) => Array.from({ length: n }, () => new V());

/** Only the new cap group is eligible, so a point near an outer sleeve or
 * disjoint accessory cannot attach the flap to that piece's uncut surface. */
function cap(mesh: Mesh, target: V, out: V): number {
  const g = mesh.geometry, group = g.groups[1], index = g.index;
  if (!group || group.materialIndex !== 1 || !index || !group.count) return -1;
  const pos = g.getAttribute('position');
  const stride = Math.max(1, Math.ceil(group.count / 1536));
  let best = 0.087 ** 2;
  let found = -1;
  for (let i = group.start; i < group.start + group.count; i += stride) {
    v.fromBufferAttribute(pos, index.getX(i));
    const d = v.distanceToSquared(target);
    if (d >= best) continue;
    best = d;
    out.copy(v);
    found = index.getX(i);
  }
  return found;
}

class End {
  owner: Object3D | null = null;
  fragment: FlyingPiece | null = null;
  generation = 0;
  readonly vertex = [-1, -1, -1];
  readonly local = vectors(3);
  readonly to = vectors(3);
  readonly outward = new V();
  readonly normal = new V();
  winding = 0;

  get on(): boolean { return !!(this.owner || this.fragment); }

  move(matrix: Matrix4): void {
    for (const p of this.local) p.applyMatrix4(matrix);
    this.outward.transformDirection(matrix);
  }

  sample(scene: Object3D): void {
    let m: Matrix4;
    if (this.fragment) {
      const f = this.fragment;
      if (!f.alive || f.dry || f.generation !== this.generation) { this.fragment = null; return; }
      m = pose.makeRotationFromQuaternion(f.q).setPosition(f.p);
    } else {
      if (!this.owner) return;
      if (!visible(this.owner, scene)) { this.owner = null; return; }
      if (this.owner instanceof SkinnedMesh && this.vertex[0]! >= 0) {
        // The outer cut and the rigid half share the same vertex indices.
        // Undo the mesh-local conversion even before the first skinned draw.
        inv.copy(this.owner.bindMatrixInverse).invert();
        for (let j = 0; j < 3; j++) this.owner.getVertexPosition(this.vertex[j]!, this.to[j]!).applyMatrix4(inv);
        const [a, b, c] = this.to;
        if (this.winding) this.normal.crossVectors(v.subVectors(b!, a!), point.subVectors(c!, a!)).normalize().multiplyScalar(this.winding);
        return;
      }
      this.owner.updateWorldMatrix(true, false);
      m = this.owner.matrixWorld;
    }
    for (let j = 0; j < 3; j++) this.to[j]!.copy(this.local[j]!).applyMatrix4(m);
    this.normal.copy(this.outward).transformDirection(m);
  }

  /** Catch a folding section on the lip that still carries it. The disk
   * ends at the edge of the cut so a hanging flap can spill over the side. */
  lip(x: V[], width: number): void {
    if (!this.on || !this.normal.lengthSq()) return;
    const skin = width * 0.11;
    const radius = width * (this.vertex[0]! >= 0 ? 1.08 : 0.81);
    for (let i = 6; i < 20; i++) {
      const p = x[i]!;
      const d = delta.subVectors(p, this.to[2]!).dot(this.normal);
      if (d >= skin || d < -width * 0.6 || delta.addScaledVector(this.normal, -d).lengthSq() > radius ** 2) continue;
      p.addScaledVector(this.normal, (skin - d) * 0.74);
    }
  }
}

function constrain(a: V, b: V, length: number, strength: number, fixedA = false, fixedB = false): void {
  const d = delta.subVectors(b, a).length();
  if (d < 1e-7) return;
  const k = strength * (d - length) / d * (fixedA || fixedB ? 1 : 0.5);
  if (!fixedA) a.addScaledVector(delta, k);
  if (!fixedB) b.addScaledVector(delta, -k);
}

const widths = [0.56, 0.49, 0.31, 0.31, 0.47, 0.55, 0.58, 0.52, 0.44, 0.27, 0.27, 0.42, 0.55];

export class Fold {
  readonly ends = [new End(), new End()] as const;
  readonly points = vectors(26);
  readonly contact = new FoldContact();
  readonly velocity = vectors(26);
  private readonly old = vectors(26);
  private readonly initial = [0, 0];
  private readonly drive = vectors(2);
  private readonly resistance = [0, 0, 0, 0];
  private readonly wear = [0, 0, 0, 0];
  private readonly stretch = [1, 1];
  private length = 0;
  private strength = 0;
  private still = 0;
  private checked = 0;
  private fitted = false;
  private sides = 0;
  private working = false;
  readonly tension = [0, 0, 0, 0];
  held = 0;
  width = 0;
  born = 0;
  sample = 0;
  open = false;
  live = false;
  changed = false;
  slot = -1;
  get ink(): number { return this.contact.ink; }
  get attached(): number { return (this.held & 3 ? 1 : 0) + (this.held & 12 ? 1 : 0); }

  clear(): void {
    for (const e of this.ends) { e.owner = e.fragment = null; e.vertex.fill(-1); }
    this.contact.reset(0);
    this.live = false;
  }

  fit(a: Mesh, b: Mesh, at: V, normal: V, span: number, now: number, scene: Object3D): boolean {
    this.clear();
    a.updateWorldMatrix(true, false);
    b.updateWorldMatrix(true, false);
    const tear = stumpTear(a);
    this.fitted = !!tear;
    const size = this.fitted ? clamp(Math.abs(a.scale.y) * LIMB_R, 0.035, 0.103) : clamp(span, 0.075, 0.15);
    const strength = tear === 'shred' ? 0.76 : tear === 'pull' ? 1.18 : tear === 'flap' ? 1.09 : 0.96;
    this.strength = strength;
    this.width = size * (tear === 'shred' ? 0.76 : 1.08);
    this.length = (0.039 + size * 2.32) * (0.77 + 0.23 * strength);
    const A = this.ends[0], B = this.ends[1];
    const phase = Math.sin(14 * at.x - 3 * at.y + 11 * at.z);
    const weakA = phase < 0;
    this.resistance[0] = weakA ? 0.85 : 1.28;
    this.resistance[1] = weakA ? 1.0 : 1.17;
    this.resistance[2] = weakA ? 1.2 : 0.97;
    this.resistance[3] = weakA ? 1.31 : 0.82;
    axis.copy(normal).normalize();
    side.set(0.68, 0.13, 0.65).projectOnPlane(axis);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).projectOnPlane(axis);
    side.normalize();
    const angle = phase * 0.87;
    for (let j = 0; j < 2; j++) {
      const from = A.local[j]!, to = B.local[j]!;
      if (this.fitted) {
        const t = angle + (j ? 0.46 : -0.46);
        point.set(Math.sin(t) * LIMB_R * 0.69, 0.019, Math.cos(t) * LIMB_R * 0.69);
        seat(a, point, from);
        point.copy(from).applyMatrix4(a.matrixWorld).applyMatrix4(inv.copy(b.matrixWorld).invert());
        point.y = 0.018;
        seat(b, point, to);
      } else {
        point.copy(at).addScaledVector(side, size * 0.94)
          .addScaledVector(delta.crossVectors(axis, side), size * (j ? 0.29 : -0.29));
        point.applyMatrix4(inv.copy(a.matrixWorld).invert());
        A.vertex[j] = cap(a, point, from);
        if (A.vertex[j]! < 0) return false;
        point.copy(from).applyMatrix4(a.matrixWorld).applyMatrix4(inv.copy(b.matrixWorld).invert());
        B.vertex[j] = cap(b, point, to);
        if (B.vertex[j]! < 0) return false;
      }
    }
    for (const e of this.ends) {
      const m = e === A ? a : b;
      e.local[2]!.setScalar(0);
      e.outward.set(0, 1, 0);
      e.winding = 0;
      if (!this.fitted) {
        inv.copy(m.matrixWorld).invert();
        point.copy(at).applyMatrix4(inv);
        e.vertex[2] = cap(m, point, e.local[2]!);
        if (e.vertex[2]! < 0) return false;
        e.outward.copy(axis).multiplyScalar(e === A ? -1 : 1).transformDirection(inv);
        const [a, b, c] = e.local;
        const aligned = side.crossVectors(v.subVectors(b!, a!), point.subVectors(c!, a!)).normalize().dot(e.outward);
        if (Math.abs(aligned) > 0.65) e.winding = Math.sign(aligned);
      }
    }
    A.owner = a;
    B.owner = b;
    A.sample(scene);
    B.sample(scene);
    if (!A.on || !B.on || Math.min(A.to[0]!.distanceTo(A.to[1]!), B.to[0]!.distanceTo(B.to[1]!)) < 0.004) {
      this.clear();
      return false;
    }
    for (let j = 0; j < 2; j++) {
      this.initial[j] = A.to[j]!.distanceTo(B.to[j]!);
      this.stretch[j] = 1;
      this.drive[j]!.setScalar(0);
      for (let i = 0; i <= 12; i++) {
        const s = (i - +(i >= 3) - +(i >= 10)) / 10;
        this.points[i * 2 + j]!.lerpVectors(A.to[j]!, B.to[j]!, s);
        this.velocity[i * 2 + j]!.setScalar(0);
      }
    }
    this.slot = -1;
    this.wear.fill(0);
    this.tension.fill(0);
    this.still = 0;
    this.held = 15;
    this.sides = 3;
    this.open = false;
    this.live = true;
    this.sample = this.born = this.checked = now;
    this.contact.reset(0.28 + this.width * 0.86);
    return true;
  }

  strike(root: Object3D, at: V, dir: V, force: number): void {
    if (!this.open || this.sample <= this.born || !(force > 0) || !Number.isFinite(dir.lengthSq())) return;
    const reach = 0.12 + this.width;
    const x = this.points;
    for (let i = 0; i < 2; i++) {
      if (!under(this.ends[i]!.owner, root) || !(this.held & (i ? 12 : 3))) continue;
      const first = i ? 24 : 0;
      const d = Math.min(at.distanceTo(x[first]!), at.distanceTo(x[first + 1]!));
      if (d >= reach) continue;
      const amount = clamp(force / 7, 0, 1.65) * (1 - (d / reach) ** 2);
      for (let j = 0; j < 2; j++) {
        const k = i * 2 + j;
        this.wear[k] += amount * (1.02 + this.tension[k]! * 0.38);
      }
      for (let j = 2; j < 24; j++) {
        const local = clamp(1 - x[j]!.distanceTo(at) / (reach * 1.8));
        this.velocity[j]!.addScaledVector(dir, local * 3.1 * amount).clampLength(0, 9);
      }
      this.still = 0;
    }
  }

  /** Root motion, contact resistance and extension all act on the same
   * stitches. A first tear diverts the load to its surviving neighbour. */
  private strain(h: number, reaction: number): void {
    const x = this.points, both = (this.held & 3) && (this.held & 12);
    const jerkA = delta.subVectors(x[0]!, this.old[0]!).multiplyScalar(1 / h).distanceTo(this.drive[0]!);
    const jerkB = delta.subVectors(x[24]!, this.old[24]!).multiplyScalar(1 / h).distanceTo(this.drive[1]!);
    for (let j = 0; j < 2; j++) {
      const gap = x[j]!.distanceTo(x[24 + j]!);
      const stretch = clamp(gap / this.length, 1, 2.1);
      const load = both ? Math.max(0, (stretch - 1) / (0.82 * this.strength)) : 0;
      this.stretch[j] = both ? stretch : 1 + (this.stretch[j]! - 1) * Math.exp(-h * 28);
      for (let k = j; k < 4; k += 2) {
        const bit = 1 << k;
        if (!(bit & this.held)) continue;
        const oneSide = !(this.held & (1 << (k ^ 1)));
        const adjacent = k < 2 ? x[j]!.distanceTo(x[j + 6]!) : x[j + 24]!.distanceTo(x[j + 18]!);
        const local = Math.max(0, adjacent / (0.2 * this.length) - 1);
        const jerk = k < 2 ? jerkA : jerkB;
        const strain = Math.max(load, Math.min(1.16, local * 0.59)) * (oneSide ? 1.07 : 1);
        const prior = this.tension[k]!;
        this.tension[k] = strain;
        if (strain > 0.46) this.working = true;
        // Small, sustained strain is elastic. Reversals and an abrupt stop
        // after a catch cost more work than simple translation.
        this.wear[k] += 0.13 * Math.max(0, strain - Math.max(0.28, prior))
          + h * Math.max(0, strain - 0.46) ** 2 * 4
          + h * Math.max(0, reaction - 0.85) * 1.9
          + (both ? 0 : 0.048 * Math.max(0, jerk - 2.6));
        if (strain + this.wear[k]! >= this.resistance[k]!) this.held &= ~bit;
      }
    }
    this.drive[0]!.subVectors(x[0]!, this.old[0]!).multiplyScalar(1 / h);
    this.drive[1]!.subVectors(x[24]!, this.old[24]!).multiplyScalar(1 / h);
  }

  private step(h: number, fraction: number): void {
    const x = this.points, old = this.old, vel = this.velocity;
    const drag = Math.exp(-h * 4.5);
    for (let i = 0; i < 26; i++) {
      old[i]!.copy(x[i]!);
      if (i < 2 || i >= 24) x[i]!.lerp(this.ends[i < 2 ? 0 : 1].to[i & 1]!, fraction);
      else {
        vel[i]!.y += GRAVITY * h;
        x[i]!.addScaledVector(vel[i]!, h * drag);
      }
    }
    this.contact.advance(fraction);
    let reaction = 0;
    for (let pass = 0; pass < 5; pass++) {
      for (let k = 1; k <= 12; k++) {
        const r = pass & 1 ? 13 - k : k;
        const seam = r === 3 || r === 10;
        for (let j = 0; j < 2; j++) {
          const t = r * 2 + j;
          if (seam && !(this.held & (1 << (r === 3 ? j : j + 2)))) continue;
          const len = this.length * 0.1 * this.stretch[j]!;
          constrain(x[t - 2]!, x[t]!, seam ? 0 : len, seam ? 1 : 0.84, r === 1, r === 12);
          // A second-neighbour spring keeps a soft bend and avoids a stack
          // of accordion folds when the two roots approach each other.
          if (!seam && r > 1 && r !== 4 && r !== 11)
            constrain(x[t - 4]!, x[t]!, 1.94 * len, 0.12, r === 2, r === 12);
        }
        if (r === 12) continue;
        const width = widths[r]! * this.width;
        constrain(x[2 * r]!, x[2 * r + 1]!, width, 0.69);
        if (r >= 4 && r <= 9) {
          const diag = Math.hypot(width, this.length * 0.1 * (this.stretch[0]! + this.stretch[1]!) * 0.5);
          constrain(x[r * 2 - 1]!, x[r * 2]!, diag, 0.21);
          constrain(x[r * 2 - 2]!, x[r * 2 + 1]!, diag, 0.21);
        }
      }
      if (pass >= 3 && (!(this.held & 3) || !(this.held & 12))) {
        if (this.held & 3) this.ends[0].lip(x, this.width);
        if (this.held & 12) this.ends[1].lip(x, this.width);
      }
      if (pass === 2 || pass === 4) reaction = this.contact.press(x, old, vel, h, pass === 4);
      for (let k = 0; k < 4; k++) {
        if (!(this.held & 1 << k)) continue;
        const i = k < 2 ? 4 + k : 18 + (k & 1);
        x[i + 2]!.copy(x[i]!.lerp(x[i + 2]!, 0.5));
      }
    }
    this.strain(h, reaction);
    for (let i = 2; i < 24; i++)
      vel[i]!.subVectors(x[i]!, old[i]!).multiplyScalar(1 / h).clampLength(0, 12);
  }

  /** A redraw sees new root transforms, but advances neither wear nor time. */
  advance(ctx: Ctx, now: number, allowPrint: boolean): boolean {
    this.changed = false;
    const dt = now - this.sample, age = now - this.born;
    const [a, b] = this.ends;
    for (const end of this.ends) end.sample(ctx.render.scene);
    if (dt < 0 || !(a.on || b.on) || (!this.open && (!a.on || !b.on)) || (this.fitted && !DevFlags.tornStumps)) {
      this.clear();
      return false;
    }
    const camera = ctx.render.camera.position;
    const farA = !a.on || camera.distanceToSquared(a.to[0]!) > 7.5 ** 2;
    const farB = !b.on || camera.distanceToSquared(b.to[0]!) > 7.5 ** 2;
    if ((farA && farB) || (!this.held && camera.distanceToSquared(this.points[12]!) > 8 ** 2)) { this.clear(); return false; }
    let motion = 0, gap = 0;
    for (let j = 0; j < 2; j++) {
      if (a.on) motion = Math.max(motion, a.to[j]!.distanceToSquared(this.points[j]!));
      if (b.on) motion = Math.max(motion, b.to[j]!.distanceToSquared(this.points[24 + j]!));
      gap = Math.max(gap, a.to[j]!.distanceTo(b.to[j]!) - (this.fitted ? this.initial[j]! : 0));
    }
    if (!(motion < 1.35 ** 2)) { this.clear(); return false; }
    if (!this.open && gap < 0.018) {
      if (age > 0.39) this.clear();
      return false;
    }
    const sides = (a.on ? 1 : 0) + (b.on ? 2 : 0);
    this.changed = !this.open || sides !== this.sides || motion > 1e-10;
    if (this.changed) this.still = 0;
    this.sides = sides;
    this.open = true;
    if (!a.on) this.held &= 12;
    if (!b.on) this.held &= 3;
    if (!dt) return false;
    this.sample = now;
    const elapsed = Math.min(dt, 0.1);
    if (this.still > 1.5 && now - this.checked < 0.09) return false;
    this.checked = now;
    if (this.contact.probe(ctx, this.points, this.velocity, this.width, elapsed, this.attached < 2)) this.still = 0;
    if (this.still > 1.5) return false;
    this.changed = true;
    this.working = false;
    const n = Math.max(1, Math.ceil(elapsed * 120 - 1e-8));
    for (let i = n; i > 0; i--) this.step(elapsed / n, 1 / i);
    let speed = 0;
    for (let j = 6; j < 20; j++) speed = Math.max(speed, this.velocity[j]!.lengthSq());
    if (!(speed < Infinity)) { this.clear(); return false; }
    if (!this.working && speed < 0.065 ** 2) this.still += elapsed;
    else this.still = 0;
    return allowPrint && this.contact.stamp(ctx, age, this.width, this.points);
  }
}

/** Admission happens only through ordinary PartingFilm joins. Organ threads,
 * execution parts, armour, placeholders and dry surfaces retain their paths. */
export class SeparationFolds {
  private readonly pieces = Array.from({ length: 3 }, () => new Fold());
  private surface?: FoldSurface;
  private printedAt = -Infinity;
  private count = 0;

  constructor(private readonly ctx: Ctx) {}

  private get enabled(): boolean {
    const r = this.ctx.render;
    return Gore4.liquid && Gore4.parting && Gore6.emergent && Gore6.tissue && DevFlags.wetStrings &&
      DevFlags.tornSurfaces && DevFlags.underSkin && (r?.qualityLevel ?? 0) >= 2 && !r.dynamicResolution?.starved;
  }

  join(fixed: Object3D, free: Object3D, at: V, normal: V, spread: number): void {
    if (!this.enabled) return;
    let a: Mesh | undefined, b: Mesh | undefined;
    if (free instanceof Mesh && fixed instanceof Mesh && spread >= 0.07 && Gore6.cutting) {
      a = fixed;
      b = free;
    } else if (DevFlags.tornStumps) {
      b = mountedStump(free, 'limb');
      if (b) a = mountedStump(fixed, 'body', b.userData[LIMB_STUMP_TAG]);
      if (!a || !b || stumpTear(a) !== stumpTear(b)) return;
    }
    const scene = this.ctx.render.scene;
    if (!a || !b || !visible(a, scene) || !visible(b, scene)) return;
    let next: Fold | undefined;
    const now = this.ctx.time.elapsed;
    for (const fold of this.pieces) {
      if (fold.ends[0].owner === a || fold.ends[1].owner === b) return;
      if (!fold.live) next = fold;
      else if (now - fold.born > 0.6 && (!next || next.live && (fold.attached < next.attached ||
          (fold.attached === next.attached && fold.born < next.born)))) next = fold;
    }
    if (!next) return;
    const used = next.live;
    if (next.fit(a, b, at, normal, spread, now, scene)) {
      if (!used) this.count++;
    } else if (used) this.count--;
  }

  reanchor(old: Object3D, target: Object3D, root?: Object3D): void {
    if (!this.count) return;
    for (const f of this.pieces) for (const e of f.ends) if (e.owner === old) {
      if (old instanceof Mesh && root && e.vertex[0]! >= 0) {
        const skin = root.children.find(m => m instanceof SkinnedMesh && m.geometry === old.geometry);
        if (skin) { e.owner = skin; continue; }
      }
      old.updateWorldMatrix(true, false);
      target.updateWorldMatrix(true, false);
      e.move(inv.copy(target.matrixWorld).invert().multiply(old.matrixWorld));
      e.owner = target;
    }
  }

  fragment(old: Object3D, piece: FlyingPiece): void {
    if (!this.count) return;
    for (const f of this.pieces) {
      const e = f.ends[1], mesh = e.owner;
      if (mesh?.parent !== old) continue;
      mesh.updateWorldMatrix(true, false);
      e.move(inv.makeRotationFromQuaternion(piece.q).setPosition(piece.p).invert().multiply(mesh.matrixWorld));
      e.owner = null;
      e.fragment = piece;
      e.generation = piece.generation;
    }
  }

  strike(root: Object3D, point: V, dir: V, force: number): void {
    if (!this.count || !this.enabled) return;
    for (const f of this.pieces) if (f.live) f.strike(root, point, dir, force);
  }

  support(body: Object3D | null): FoldContact | undefined {
    if (body && this.count) for (const f of this.pieces)
      if (f.open && f.contact.active && f.ends[0].owner === body) return f.contact;
  }

  forget(root: Object3D): void {
    if (!this.count) return;
    for (const f of this.pieces) for (const e of f.ends) if (under(e.owner, root)) e.owner = null;
  }

  draw(now: number): void {
    if (!this.count) return;
    const enabled = this.enabled;
    let drawn = 0;
    for (const f of this.pieces) {
      if (!f.live) continue;
      if (!enabled) f.clear();
      else if (f.advance(this.ctx, now, this.printedAt !== now)) this.printedAt = now;
      if (!f.live) { this.count--; continue; }
      if (!f.open) continue;
      if (!this.surface) {
        const a = f.ends[0].owner, mats = this.ctx.render.materials;
        const patch = a instanceof Mesh && !Array.isArray(a.material) ? stumpMaterialInfo(a.material)?.patch : undefined;
        this.surface = new FoldSurface(this.pieces.length, patch ?? (mats?.patch ? m => mats.patch(m) ?? m : undefined));
        this.ctx.render.scene.add(this.surface.mesh);
      }
      this.surface.write(f, drawn++);
    }
    this.surface?.flush(drawn);
  }

  clear(): void {
    for (const f of this.pieces) f.clear();
    this.surface?.dispose();
    this.surface = undefined;
    this.count = 0;
    this.printedAt = -Infinity;
  }
}
