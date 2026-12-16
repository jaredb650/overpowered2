/** A small volume lifted with the original surface. Six triangular
 * prisms share a hub and a rim. Every prism has three tetrahedra so a
 * face may flex while resisting collapse and inversion. */
import { Matrix4, Vector3 as V } from 'three';
import { islandPoint, type Island } from '../characters/anatomy/islandShape';
import { HUB, LAYER } from './islandSurface';
import type { PeelHeat } from './peelHeat';
import type { ContactPlane } from './peelMotion';

const points = () => Array.from({ length: 2 * LAYER }, () => new V());
const nodes = Array.from({ length: 2 * LAYER }, (_, i) => i);
export const ALL_SECTORS = (1 << HUB) - 1;
const H = 1 / 120;
const t = new V(), w = new V(), u = new V(), v = new V(), x = new V(), y = new V(), z = new V(), g = new V();
const target = new V(), push = new V(), shift = new V();
interface Link { a: number; b: number; rest: number; give: number }
interface Cell { a: number; b: number; c: number; d: number; volume: number }

function volume(a: V, b: V, c: V, d: V): number {
  u.subVectors(b, a); v.subVectors(c, a); w.subVectors(d, a);
  return z.crossVectors(u, v).dot(w);
}

export class IslandMotion {
  readonly patch: Island;
  readonly rigid: boolean;
  readonly sectors: number = ALL_SECTORS;
  readonly samples: number = (1 << LAYER) - 1;
  readonly nodes: readonly number[] = nodes;
  readonly p = points();
  readonly velocity = points();
  private readonly old = points();
  private readonly links: Link[] = [];
  private readonly cells: Cell[] = [];
  readonly centre = new V();
  readonly normal = new V();
  readonly side = new V();
  readonly leaf = { centre: this.centre, last: new V(), contact: 0, point: new V(), off: 0 };
  readonly leaves = [this.leaf] as const;
  age = 0;
  rest = 0;
  away = 0;
  held = 0;
  heat?: PeelHeat;
  private readonly root = [new V(), new V()];
  private readonly goals = [new V(), new V()];
  private readonly anchor: [number, number];
  private readonly lastFrame = new V();
  private remainder = 0;
  private readonly hinge: number;
  private readonly speed: number;

  constructor(...args: [patch: Island, pose: Matrix4, rigid: boolean, point: V, sweep: V]
    | [source: IslandMotion, sectors: number]) {
    if (args.length === 2) {
      // Keep the original numbering for the atlas, roots and thermal
      // samples. Only boundary spokes and the pole get two moving copies.
      const [source, sectors] = args;
      this.patch = source.patch;
      this.rigid = source.rigid;
      this.sectors = sectors;
      const next = ((sectors << 1) & ALL_SECTORS) | (sectors >> (HUB - 1));
      this.samples = sectors | next | (1 << HUB);
      this.nodes = nodes.filter(i => this.samples & (1 << (i % LAYER)));
      for (const i of this.nodes) {
        this.p[i]!.copy(source.p[i]!);
        this.velocity[i]!.copy(source.velocity[i]!);
      }
      // Leave the two cut edges unpinned. A bend spans two consecutive
      // sectors, so keeping its endpoints is insufficient across a gap.
      this.held = source.held & sectors & next;
      this.anchor = source.anchor;
      this.lastFrame.copy(source.lastFrame);
      for (let k = 0; k < 2; k++) {
        this.root[k]!.copy(source.root[k]!);
        this.goals[k]!.copy(source.goals[k]!);
      }
      const active = this.samples | (this.samples << LAYER);
      for (const l of source.links) {
        if (!(active & (1 << l.a)) || !(active & (1 << l.b))) continue;
        if (l.a < HUB && l.b === (l.a + 2) % HUB && !(sectors & (1 << l.a))) continue;
        this.links.push(l);
      }
      for (let i = 0; i < HUB; i++) if (sectors & (1 << i)) {
        const k = i * 3;
        this.cells.push(source.cells[k]!, source.cells[k + 1]!, source.cells[k + 2]!);
      }
      this.age = source.age;
      this.away = source.away;
      this.remainder = source.remainder;
      this.hinge = source.hinge;
      this.speed = source.speed;
      this.heat = source.heat?.portion(this.samples);
      this.measure();
      this.normal.copy(source.normal);
      this.leaf.last.copy(this.centre);
      return;
    }
    const [patch, pose, rigid, point, sweep] = args;
    this.patch = patch;
    this.rigid = rigid;
    this.normal.copy(patch.outward).transformDirection(pose);
    this.hinge = (rigid ? 0.08 : 0.19) * (1 - patch.load * 0.58);
    this.speed = (rigid ? 1.14 : 0.87) + 0.72 * patch.load;
    const seed = 285 * patch.centre.x + 133 * patch.centre.y + 73 * patch.centre.z;
    let far = -Infinity, pivot = 0;
    for (let i = 0; i < LAYER; i++) {
      const p = this.p[i]!;
      if (i === HUB) p.copy(patch.centre);
      else islandPoint(patch, i, p);
      const thickness = patch.thickness * (i === HUB ? 1 : 0.66 + 0.16 * Math.sin(seed + 3.67 * i));
      this.p[i + LAYER]!.copy(p).lerp(patch.centre, i === HUB ? 0 : 0.08 + 0.065 * Math.sin(seed + i * 5))
        .addScaledVector(patch.outward, -thickness).applyMatrix4(pose);
      p.applyMatrix4(pose);
      const score = p.distanceToSquared(point) + patch.radius * 0.68 * (p.y - point.y);
      if ((i & 1) && score > far) { pivot = i; far = score; }
    }
    this.anchor = [pivot, (pivot + (Math.sin(seed) > 0 ? 1 : HUB - 1)) % HUB];
    const inverse = new Matrix4().copy(pose).invert();
    for (let k = 0; k < 2; k++) {
      const i = this.anchor[k]!;
      this.held |= 1 << i;
      this.root[k]!.copy(this.p[i]!).applyMatrix4(inverse);
      this.goals[k]!.copy(this.p[i]!);
    }
    this.lastFrame.copy(this.goals[0]!);
    const link = (a: number, b: number, give: number) => {
      this.links.push({ a, b, rest: this.p[a]!.distanceTo(this.p[b]!), give });
    };
    const tetra = (a: number, b: number, c: number, d: number) => {
      this.cells.push({ a, b, c, d, volume: volume(this.p[a]!, this.p[b]!, this.p[c]!, this.p[d]!) });
    };
    for (let i = 0; i < HUB; i++) {
      const j = (i + 1) % HUB;
      link(i, j, 0.76); link(i, HUB, 0.67);
      link(i + LAYER, j + LAYER, 0.52); link(i + LAYER, HUB + LAYER, 0.48);
      link(i, i + LAYER, 0.58);
      link(i, j + LAYER, 0.22); link(i, HUB + LAYER, 0.24);
      link(i, (i + 2) % HUB, rigid ? 0.65 : 0.23);
      tetra(HUB, i, j, HUB + LAYER);
      tetra(i, j, HUB + LAYER, i + LAYER);
      tetra(j, HUB + LAYER, i + LAYER, j + LAYER);
    }
    link(HUB, HUB + LAYER, 0.78);
    this.measure();
    this.leaf.last.copy(this.centre);
    t.copy(sweep).projectOnPlane(this.normal).normalize();
    for (let i = 0; i < this.p.length; i++) {
      if ((1 << i) & this.held) continue;
      const speed = 0.46 + 0.25 * Math.sin(seed + i) + 0.14 * (i < LAYER ? 1 : 0);
      this.velocity[i]!.copy(t).multiplyScalar(0.12).addScaledVector(this.normal, speed * this.speed);
    }
  }

  strike(origin: V, direction: V, strength: number, wave = false): void {
    if (strength < 0.08) return;
    if (strength > 0.36) this.held = 0;
    else this.held &= 1 << this.anchor[0];
    this.impulse(origin, direction, strength, wave);
  }

  /** Parting loads the moving material. Uncut stitches keep their
   * original release clock, including any accumulated heat damage. */
  part(origin: V, direction: V, strength: number, separation: V, speed: number): void {
    this.impulse(origin, direction, strength, false);
    for (const i of this.nodes) if (!(this.held & (1 << i)))
      this.velocity[i]!.addScaledVector(separation, speed).clampLength(0, 8);
  }

  private impulse(origin: V, direction: V, strength: number, wave: boolean): void {
    this.rest = this.leaf.contact = 0;
    push.copy(direction).normalize();
    if (push.dot(this.normal) < 0 && this.age < this.hinge + 0.06)
      push.reflect(this.normal).normalize();
    const scale = Math.max(0.01, this.patch.radius * 2.35);
    for (const i of this.nodes) {
      // Expanding waves have already paid for travel from their source.
      // Keep the torque across the piece without attenuating them twice.
      const gain = wave ? 1 - 0.2 * t.subVectors(this.p[i]!, this.centre).dot(push) / scale
        : 0.47 + 0.85 / (1 + this.p[i]!.distanceToSquared(origin) / (scale * scale));
      this.velocity[i]!.addScaledVector(push, gain * strength).clampLength(0, 8);
    }
  }

  private preserve(c: Cell): void {
    const a = this.p[c.a]!, b = this.p[c.b]!, d = this.p[c.c]!, e = this.p[c.d]!;
    const current = volume(a, b, d, e);
    x.crossVectors(v, w);
    y.crossVectors(w, u);
    g.copy(x).add(y).add(z).negate();
    if (this.held & (1 << c.a)) g.setScalar(0);
    if (this.held & (1 << c.b)) x.setScalar(0);
    if (this.held & (1 << c.c)) y.setScalar(0);
    const denom = x.lengthSq() + y.lengthSq() + z.lengthSq() + g.lengthSq();
    if (denom < 1e-13) return;
    const lambda = (c.volume - current) * (current * c.volume < 0 ? 1 : 0.67) / denom;
    a.addScaledVector(g, lambda); b.addScaledVector(x, lambda);
    d.addScaledVector(y, lambda); e.addScaledVector(z, lambda);
  }

  get leastVolumeRatio(): number {
    let ratio = Infinity;
    for (const c of this.cells) ratio = Math.min(ratio,
      volume(this.p[c.a]!, this.p[c.b]!, this.p[c.c]!, this.p[c.d]!) / c.volume);
    return ratio;
  }

  private measure(): void {
    const partial = this.sectors !== ALL_SECTORS;
    if (partial) {
      this.centre.setScalar(0);
      for (const i of this.nodes) this.centre.add(this.p[i]!);
      this.centre.divideScalar(this.nodes.length);
      this.side.subVectors(this.p[this.nodes[0]!]!, this.p[HUB]!);
    } else {
      this.centre.lerpVectors(this.p[HUB]!, this.p[HUB + LAYER]!, 0.5);
      this.side.subVectors(this.p[2]!, this.p[0]!).normalize();
    }
    if (partial || this.patch.notched) {
      // Three alternate vertices can wind backwards on an L. Sum the
      // actual sector areas so the release and surface relief face out.
      this.normal.setScalar(0);
      for (let i = 0; i < HUB; i++) if (this.sectors & (1 << i)) {
        u.subVectors(this.p[i]!, this.p[HUB]!);
        v.subVectors(this.p[(i + 1) % HUB]!, this.p[HUB]!);
        this.normal.add(t.crossVectors(u, v));
      }
      this.normal.normalize();
      this.side.projectOnPlane(this.normal).normalize();
    } else this.normal.crossVectors(this.side, t.subVectors(this.p[4]!, this.p[0]!)).normalize();
  }

  private step(plane: ContactPlane | undefined, left: number): void {
    this.age += H;
    this.heat?.step(this.held);
    // The two short mountings can fail at different temperatures. The
    // cells between them still preserve the volume of the backing.
    const damage = this.heat?.dose;
    const grip = damage ? 1 - damage[this.anchor[0]]! * (this.rigid ? 0.49 : 0.78) : 1;
    const stitch = damage ? 1 - damage[this.anchor[1]]! * 0.84 : 1;
    if (this.held && this.age >= this.hinge * 0.36 * stitch) this.held &= 1 << this.anchor[0];
    if (this.held && this.age >= this.hinge * grip) {
      this.held = 0;
      // Recoil of the final attachment. Vary moment arm across the piece.
      for (const i of this.nodes) {
        const f = i % LAYER === this.anchor[0] ? 1 : 0.48;
        this.velocity[i]!.addScaledVector(this.normal, this.speed * f);
      }
    }
    if (!this.held) this.away += H;
    for (const i of this.nodes) {
      const p = this.p[i]!;
      this.old[i]!.copy(p);
      if (this.held & (1 << i)) {
        p.lerp(this.goals[i === this.anchor[0] ? 0 : 1]!, 1 / left);
        continue;
      }
      const speed = this.velocity[i]!;
      speed.y -= H * 10.8;
      p.addScaledVector(speed, H * 0.994);
    }
    if (plane && !this.held) {
      // At speed a thin backing can cross the whole contact plane in a
      // substep. Spend the shared overshoot as translation at first
      // contact. Leave only local compression to the volume constraints.
      let depth = 0;
      for (const i of this.nodes) depth = Math.max(depth, 0.002 - t.subVectors(this.p[i]!, plane.point).dot(plane.normal));
      const carry = depth - Math.min(0.003, this.patch.thickness * 0.16);
      if (carry > 0) for (const i of this.nodes) this.p[i]!.addScaledVector(plane.normal, carry);
    }
    for (let it = 0; it < 4; it++) {
      for (const l of this.links) {
        const a = this.p[l.a]!, b = this.p[l.b]!;
        const length = t.subVectors(b, a).length();
        if (length < 1e-7) continue;
        const freeA = !(this.held & (1 << l.a)), freeB = !(this.held & (1 << l.b));
        const f = (1 - l.rest / length) * (this.rigid && l.b < LAYER ? 0.96 : l.give) * (freeA && freeB ? 0.5 : 1);
        if (freeA) a.addScaledVector(t, f);
        if (freeB) b.addScaledVector(t, -f);
      }
      for (const cell of this.cells) this.preserve(cell);
      if (plane) for (const j of this.nodes) {
        if (this.held & (1 << j)) continue;
        const at = this.p[j]!;
        const d = t.subVectors(at, plane.point).dot(plane.normal);
        if (d < 0.002) at.addScaledVector(plane.normal, 0.002 - d);
      }
    }
    let touch = 0, top = 0;
    this.leaf.point.setScalar(0);
    for (const j of this.nodes) {
      const velocity = this.velocity[j]!, at = this.p[j]!;
      velocity.subVectors(at, this.old[j]!).multiplyScalar(1 / H).clampLength(0, 8);
      if (plane && t.subVectors(at, plane.point).dot(plane.normal) <= 0.0027) {
        this.leaf.point.add(at);
        touch++;
        velocity.sub(plane.velocity);
        const k = velocity.dot(plane.normal);
        velocity.addScaledVector(plane.normal, -k).multiplyScalar(0.69)
          .addScaledVector(plane.normal, Math.max(0, k)).add(plane.velocity);
      }
      top = Math.max(top, velocity.lengthSq());
    }
    if (plane && touch) {
      this.leaf.point.multiplyScalar(1 / touch);
      this.leaf.point.addScaledVector(plane.normal, t.subVectors(plane.point, this.leaf.point).dot(plane.normal));
    }
    this.leaf.contact = touch ? Math.min(1, this.leaf.contact + 0.38) : 0;
    this.rest = touch && top < 0.013 ? this.rest + H : 0;
    this.measure();
  }

  update(dt: number, pose?: Matrix4, plane?: ContactPlane): boolean {
    if (!(dt > 0)) return false;
    if (this.held && !pose) this.held = 0;
    if (this.held && pose) {
      for (let k = 0; k < 2; k++) this.goals[k]!.copy(this.root[k]!).applyMatrix4(pose);
      target.copy(this.goals[0]!);
      shift.subVectors(target, this.lastFrame);
      if (shift.lengthSq() > 0.42 ** 2) this.held = 0;
      this.lastFrame.copy(target);
    }
    if (!this.heat?.active && this.rest > 0.24 && plane && plane.velocity.lengthSq() < 1e-6) {
      this.age += dt;
      this.away += dt;
      return false;
    }
    this.remainder += Math.min(0.1, dt);
    const steps = Math.floor((this.remainder + 1e-9) / H);
    if (!steps) return false;
    this.remainder -= steps * H;
    this.leaf.last.copy(this.centre);
    for (let left = steps; left > 0; left--) this.step(plane, left);
    return true;
  }
}
