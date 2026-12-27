/**
 * Caution tape across a doorway: strands of a few points that hang, sway when something passes, stretch over whoever runs into them
 * and then give, at the middle or off one jamb. What is left hangs from the other and trails. Every screen in co-op tears its own:
 * it stops nobody and nothing hangs on it.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';

export interface TapeSpec { a: readonly [number, number, number]; b: readonly [number, number, number] }

const POINTS = 15, WIDTH = 0.072;
/** Metres of slack over the straight line, and how far past its length it stretches before it goes. */
const SLACK = 1.022, GIVES = 1.09;
/** Radius of a body to a strand, its height, and how near it has to be to be asked about. */
const BODY = 0.36, TALL = 1.85, NEAR = 2.2;

interface Strand {
  p: Float32Array; q: Float32Array;
  /** Length of each piece, and whether the piece from i to i + 1 still holds. */
  rest: number; held: Uint8Array;
  pinA: boolean; pinB: boolean;
  home: { a: THREE.Vector3; b: THREE.Vector3 };
  /** Seconds left before it is still enough to leave alone. */
  awake: number;
  torn: boolean;
  first: number;
}

/** The words on it, over and over: black on yellow, with a hatched edge. */
function printed(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f0b400'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#17150f';
  for (let x = -64; x < 1100; x += 512) {
    g.save(); g.translate(x + 40, 0);
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * 26, 64); g.lineTo(i * 26 + 13, 64); g.lineTo(i * 26 + 41, 0); g.lineTo(i * 26 + 28, 0); g.closePath(); g.fill(); }
    g.font = '700 38px "Arial Narrow", Arial, sans-serif'; g.textBaseline = 'middle';
    g.fillText('CAUTION · OUT OF SERVICE', 142, 34, 356);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();

export class CautionTape {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly strands: Strand[] = [];
  private readonly pos: THREE.BufferAttribute;
  private seed = 5;
  private dirty = true;

  constructor(private readonly ctx: Ctx, specs: readonly TapeSpec[], private readonly bodies: () => Iterable<{ position: THREE.Vector3; speed: THREE.Vector3 | null }>) {
    const n = specs.length * POINTS * 2, geometry = new THREE.BufferGeometry(), uv = new Float32Array(n * 2), idx: number[] = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    specs.forEach((s, k) => {
      const a = new THREE.Vector3(...s.a), b = new THREE.Vector3(...s.b), length = a.distanceTo(b) * SLACK;
      const strand: Strand = { p: new Float32Array(POINTS * 3), q: new Float32Array(POINTS * 3), rest: length / (POINTS - 1), held: new Uint8Array(POINTS - 1), pinA: true, pinB: true, home: { a, b }, awake: 0, torn: false, first: k * POINTS * 2 };
      this.strands.push(strand);
      for (let i = 0; i < POINTS; i++) {
        const v = strand.first + i * 2, u = (i * strand.rest) / 0.9 + k * 0.37;
        uv.set([u, 1, u, 0], v * 2);
        if (i) idx.push(v - 2, v - 1, v + 1, v - 2, v + 1, v);
      }
    });
    geometry.setAttribute('position', this.pos);
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(idx);
    const material = new THREE.MeshStandardMaterial({ map: printed(), roughness: 0.5, side: THREE.DoubleSide });
    material.defines!.OP_WORLD = '';
    ctx.render.materials?.patch?.(material);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'Office • caution tape';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.reset();
  }

  private rand(): number { this.seed = (Math.imul(this.seed, 48271) >>> 0) % 2147483647; return this.seed / 2147483647; }

  private lay(s: Strand): void {
    s.held.fill(1);
    s.pinA = s.pinB = true;
    s.torn = false;
    for (let i = 0; i < POINTS; i++) {
      const t = i / (POINTS - 1);
      _v.lerpVectors(s.home.a, s.home.b, t).y -= 0.13 * 4 * t * (1 - t) * (s.rest / 0.19);
      _v.toArray(s.p, i * 3); _v.toArray(s.q, i * 3);
    }
  }

  /** It parts at piece `i`, or comes off the jamb it is nearest to. */
  tear(s: Strand, i: number, push?: THREE.Vector3): void {
    if (s.torn) return;
    s.torn = true;
    const off = this.rand();
    if (off < 0.36) { if (i < POINTS / 2) s.pinA = false; else s.pinB = false; } else s.held[Math.max(1, Math.min(POINTS - 3, i))] = 0;
    // The loose ends spring back a little and go with whoever went through.
    for (let k = 0; k < POINTS; k++) {
      const near = Math.max(0, 1 - Math.abs(k - i) / 5) * 0.045;
      s.q[k * 3] = s.q[k * 3]! - (push?.x ?? 0) * near * 0.35 + (this.rand() - 0.5) * near;
      s.q[k * 3 + 1] = s.q[k * 3 + 1]! - near * 0.4 * this.rand();
      s.q[k * 3 + 2] = s.q[k * 3 + 2]! - (push?.z ?? 0) * near * 0.35 + (this.rand() - 0.5) * near;
    }
    s.awake = 7;
    _w.fromArray(s.p, i * 3);
    this.ctx.audio?.play?.('tape_snap', { position: _w });
  }

  /** A burst takes every strand near it. */
  blast(at: THREE.Vector3, radius: number): void {
    for (const s of this.strands) {
      const d = _v.lerpVectors(s.home.a, s.home.b, 0.5).distanceTo(at);
      if (d > radius + 1) continue;
      this.tear(s, Math.round(this.rand() * (POINTS - 1)), _u.subVectors(_v, at).normalize().multiplyScalar(14));
      s.awake = 7;
    }
  }

  /** A blade or a round through one, near this point. */
  cut(at: THREE.Vector3, reach = 0.12): void {
    for (const s of this.strands) {
      if (s.torn || at.distanceToSquared(_v.lerpVectors(s.home.a, s.home.b, 0.5)) > 4) continue;
      for (let i = 0; i < POINTS; i++) if (_w.fromArray(s.p, i * 3).distanceTo(at) < reach) { this.tear(s, i); break; }
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const b of this.bodies()) for (const s of this.strands) {
      const { a, b: e } = s.home, y = b.position.y;
      if (Math.abs(y - (a.y + e.y) / 2) > 2.6) continue;
      if (Math.abs(b.position.x - (a.x + e.x) / 2) > NEAR + 0.8 || Math.abs(b.position.z - (a.z + e.z) / 2) > NEAR) continue;
      this.meet(s, b.position, b.speed);
    }
    for (const s of this.strands) if (s.awake > 0) { s.awake -= dt; this.move(s, Math.min(dt, 1 / 30)); }
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  }

  /** A body against a strand: it is pushed out of the way, and goes when it has no more to give. */
  private meet(s: Strand, at: THREE.Vector3, speed: THREE.Vector3 | null): void {
    let hit = -1;
    for (let i = 0; i < POINTS; i++) {
      const o = i * 3, y = s.p[o + 1]!;
      if (y < at.y - 0.02 || y > at.y + TALL) continue;
      let dx = s.p[o]! - at.x, dz = s.p[o + 2]! - at.z;
      const d = Math.hypot(dx, dz);
      if (d >= BODY) continue;
      hit = i;
      if (d < 1e-3) { dx = speed?.x ?? 0; dz = speed?.z ?? 1; }
      // Forward with it rather than round it: tape is carried on the chest.
      const v = Math.hypot(speed?.x ?? 0, speed?.z ?? 0);
      if (v > 1 && s.held.every(h => h)) { dx = dx * 0.3 + (speed!.x / v) * BODY; dz = dz * 0.3 + (speed!.z / v) * BODY; }
      const l = Math.hypot(dx, dz) || 1;
      s.p[o] = at.x + (dx / l) * BODY; s.p[o + 2] = at.z + (dz / l) * BODY;
    }
    if (hit < 0) return;
    s.awake = Math.max(s.awake, s.torn ? 1.5 : 2.5);
    if (s.torn) return;
    let length = 0;
    for (let i = 1; i < POINTS; i++) length += Math.hypot(s.p[i * 3]! - s.p[i * 3 - 3]!, s.p[i * 3 + 1]! - s.p[i * 3 - 2]!, s.p[i * 3 + 2]! - s.p[i * 3 - 1]!);
    if (length > s.rest * (POINTS - 1) * GIVES) this.tear(s, hit, speed ?? undefined);
  }

  private move(s: Strand, dt: number): void {
    this.dirty = true;
    const { p, q } = s, floor = Math.min(s.home.a.y, s.home.b.y) - 1.9, drag = Math.exp(-(s.torn ? 1.9 : 3.2) * dt), t = this.ctx.time?.elapsed ?? 0;
    for (let i = 0; i < POINTS; i++) {
      const o = i * 3;
      for (let k = 0; k < 3; k++) {
        const v = (p[o + k]! - q[o + k]!) * drag;
        q[o + k] = p[o + k]!;
        p[o + k] = p[o + k]! + v;
      }
      // Thin plastic falls slowly, and turns as it does.
      p[o + 1] = p[o + 1]! - 5.2 * dt * dt;
      if (s.torn) { p[o]! += Math.sin(t * 3.1 + i * 0.9) * 0.05 * dt * dt * 14; p[o + 2]! += Math.cos(t * 2.7 + i * 1.3) * 0.05 * dt * dt * 14; }
      if (p[o + 1]! < floor + 0.02) { p[o + 1] = floor + 0.02; q[o] = p[o]!; q[o + 2] = p[o + 2]!; }
    }
    for (let round = 0; round < 7; round++) {
      if (s.pinA) s.home.a.toArray(p, 0);
      if (s.pinB) s.home.b.toArray(p, (POINTS - 1) * 3);
      for (let i = 0; i < POINTS - 1; i++) {
        if (!s.held[i]) continue;
        const a = i * 3, b = a + 3, dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!, d = Math.hypot(dx, dy, dz);
        if (d <= s.rest) continue;
        const k = ((d - s.rest) / d) * 0.5;
        p[a] = p[a]! + dx * k; p[a + 1] = p[a + 1]! + dy * k; p[a + 2] = p[a + 2]! + dz * k;
        p[b] = p[b]! - dx * k; p[b + 1] = p[b + 1]! - dy * k; p[b + 2] = p[b + 2]! - dz * k;
      }
    }
    if (s.pinA) s.home.a.toArray(p, 0);
    if (s.pinB) s.home.b.toArray(p, (POINTS - 1) * 3);
  }

  /** Ribbons: each point is an edge across the strand, upright where it is stretched and slewing where it hangs. */
  private draw(): void {
    const out = this.pos.array as Float32Array;
    for (const s of this.strands) for (let i = 0; i < POINTS; i++) {
      // Of a parted strand the last point of each half ends square; the piece between has no width.
      const o = i * 3, v = (s.first + i * 2) * 3, a = i > 0 && s.held[i - 1] ? o - 3 : o, b = i < POINTS - 1 && s.held[i] ? o + 3 : o;
      _u.set(s.p[b]! - s.p[a]!, s.p[b + 1]! - s.p[a + 1]!, s.p[b + 2]! - s.p[a + 2]!).normalize();
      _w.set(0, 1, 0).addScaledVector(_u, -_u.y);
      // Hanging straight down it has no upright: it lies flat to the wall it hangs on.
      if (_w.lengthSq() < 0.09) _w.set(Math.cos(i * 0.35), 0, Math.sin(i * 0.35) * 0.4).addScaledVector(_u, -_w.dot(_u));
      _w.normalize().multiplyScalar(WIDTH / 2);
      for (const [n, e] of [1, -1].entries()) { out[v + n * 3] = s.p[o]! + _w.x * e; out[v + n * 3 + 1] = s.p[o + 1]! + _w.y * e; out[v + n * 3 + 2] = s.p[o + 2]! + _w.z * e; }
    }
    // The gap in a parted one: the quad between its two ends is folded shut.
    const idx = this.mesh.geometry.index!, list = idx.array as Uint16Array | Uint32Array;
    this.strands.forEach((s, k) => {
      for (let i = 0; i < POINTS - 1; i++) {
        const at = (k * (POINTS - 1) + i) * 6, v = s.first + i * 2;
        if (s.held[i]) list.set([v, v + 1, v + 3, v, v + 3, v + 2], at); else list.fill(v, at, at + 6);
      }
    });
    idx.needsUpdate = this.pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  reset(): void {
    for (const s of this.strands) { this.lay(s); s.awake = 1.2; }
    this.dirty = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}
