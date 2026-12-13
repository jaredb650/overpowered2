/** The projecting material belongs to the fitted cut face. Build it into that
 * mesh before clipping, then move only the added vertices. Its roots, like the
 * wound book, stay on the actor through the change from animation to physics. */
import * as THREE from 'three';
import { WoundKind, WoundRegion } from '../characters/anatomy/wounds';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3, smooth = THREE.MathUtils.smoothstep;
const SIDES = 6, ROWS = 5;
type Site = 'section' | 'socket' | 'mouth' | 'exit';
type Layer = 'soft' | 'hard' | 'cord';
interface Strip {
  first: number;
  end: number;
  root: THREE.Vector3;
  layer: Layer;
  seed: number;
  remaining: number;
  kick: number;
  struckAt: number;
}
interface Rim {
  strips: Strip[];
  rest: Float32Array;
  site: Site;
}

const rims = new WeakMap<THREE.BufferGeometry, Rim>();

/** Work in the modeller's own coordinates. The final curve of the section,
 * the depth of a socket and the rotation of an exit all come from its owner. */
export function layCranialRim(s: Soup, ring: readonly THREE.Vector3[], site: Site, scale: number, phase: number) {
  if (!Gore4.anatomy) return;
  const strips: Strip[] = [];
  const section = site === 'section', eye = site === 'socket';
  const count = section ? 9 : eye ? 4 : 6;
  const rand = (k: number) => {
    const v = Math.sin(phase + 31.37 * k) * 43758.54;
    return v - Math.floor(v);
  };
  for (let j = 0; j < count; j++) {
    const seed = rand(j), index = Math.floor((j + 0.74 * seed) * ring.length / count);
    const base = ring[index]!;
    const radius = Math.hypot(base.x, base.y);
    const inward = new V(-base.x, -base.y, 0).normalize(), tangent = new V(inward.y, -inward.x, 0);
    const reach = site === 'exit' ? 0.25 + 0.12 * seed : 0.34 + 0.27 * seed;
    const length = Math.min(radius * reach, (section ? 0.041 : 0.022) * scale);
    const width = Math.min(radius * 0.24, (section ? 0.014 : 0.009) * scale) * (0.63 + 0.36 * rand(j + 36));
    const curl = (rand(j + 73) - 0.5) * length;
    const add = (layer: Layer) => {
      const hard = layer === 'hard', cord = layer === 'cord';
      const first = s.vertices;
      const path = Array.from({ length: ROWS }, (_, i) => {
        const t = i / (ROWS - 1), fold = Math.sin(Math.PI * t);
        const p = base.clone().addScaledVector(inward, length * (t * (hard ? 0.83 : 1) - 0.06))
          .addScaledVector(tangent, curl * (hard ? t * 0.45 : t * t) + (cord ? width * 0.57 : 0));
        p.z += length * (hard ? 0.13 * t - 0.07 : 0.37 * fold + t * (0.36 * seed + 0.08) - 0.045);
        if (site === 'exit') p.z += length * 0.53 * t;
        return p;
      });
      tube(s, path, (i, t) => width * (cord ? 0.16 : hard ? 0.78 : 1) *
        (1 - t * (hard ? 0.91 : 0.56) + 0.09 * Math.sin(5 * i + phase + j)), (_, o, i, k) => {
          if (hard) return i === 0 ? tissue.sponge(o) : tissue.bone(o, seed).stain(0.20 + seed * 0.31);
          if (cord) return tissue.cord(o).blood(0.28 + 0.17 * seed);
          if (k === 2 && j % 2) return tissue.vein(o).blood(0.43);
          return (section && j % 3 ? tissue.brain(o, seed) : tissue.muscle(o, 0.72))
            .blood(0.31 + 0.13 * Math.cos(i * 2 + j)).stain(0.27);
        }, { sides: SIDES, side: tangent, squash: cord ? 0.72 : hard ? 0.29 : 0.41, start: 'open' });
      strips.push({ first, end: s.vertices, root: new V(), layer, seed, remaining: 1, kick: 0, struckAt: -Infinity });
    };
    if (site !== 'mouth' && (section || j % 2)) add('hard');
    add('soft');
    if (j % 2 === 0) add('cord');
  }

  // Record only after the owner has fitted and warped every point. Do not
  // move aRest, which carries the material's original texture coordinates.
  return (g: THREE.BufferGeometry) => {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    const p = new V();
    for (const strip of strips) {
      for (let i = 0; i < SIDES; i++) strip.root.add(p.fromBufferAttribute(pos, strip.first + i));
      strip.root.multiplyScalar(1 / SIDES);
    }
    const rest = new Float32Array(pos.array.subarray(3 * strips[0]!.first));
    rims.set(g, { strips, rest, site });
    if (g.boundingSphere) g.boundingSphere.radius += 0.03 * scale;
  };
}

const at = new V(), delta = new V(), inward = new V(), anchor = new V(), speed = new V(), local = new V();
const inverse = new THREE.Quaternion(), toMesh = new THREE.Quaternion();

/** Re-read the existing cells on edits and restoration. A point on the far
 * face, a stain or an unrelated piece of the rig cannot shorten this edge. */
function erode(mesh: THREE.Mesh, rim: Rim, char: CharacterInstance, scale: number): void {
  const bind = char.mesh.skeleton?.boneInverses[B.head];
  if (!bind || !char.woundCells?.length) return;
  toMesh.copy(mesh.quaternion).invert();
  for (const c of char.woundCells) {
    if (c.bone !== B.head || !(c.regions & WoundRegion.cranial) || c.kind > WoundKind.crater) continue;
    at.set(c.cx, c.cy, c.cz).applyMatrix4(bind).sub(mesh.position).applyQuaternion(toMesh);
    inward.set(c.nx, c.ny, c.nz).transformDirection(bind).applyQuaternion(toMesh);
    const radius = 1.63 * c.radius + scale * (rim.site === 'section' ? 0.035 : 0.014);
    const work = 0.10 * (1 - c.skin) + 0.39 * (1 - c.muscle) + 0.51 * (1 - c.boneIntegrity);
    const depth = Math.min(0.108 * scale, c.depth + 0.033 * scale);
    for (const strip of rim.strips) {
      if (strip.remaining <= 0) continue;
      delta.subVectors(strip.root, at);
      const along = delta.dot(inward);
      if (along < -0.015 * scale || along > depth) continue;
      const outside = delta.addScaledVector(inward, -along).length() / radius;
      const loss = work * (1 - smooth(outside, 0.61, 1));
      const start = strip.layer === 'hard' ? 0.54 : strip.layer === 'cord' ? 0.32 : 0.08;
      const end = strip.layer === 'hard' ? 1 : strip.layer === 'cord' ? 0.85 : 0.54;
      strip.remaining = Math.min(strip.remaining, 1 - smooth(loss, start + 0.09 * strip.seed, end - 0.07 * strip.seed));
    }
  }
}

/** One damped displacement per moving head. The free ends follow acceleration
 * and gravity. Bone only recedes, and every root stays buried in its own rim. */
export class CranialMaterial {
  private readonly active: { mesh: THREE.Mesh; rim: Rim }[] = [];
  private readonly prev = new V();
  private readonly velocity = new V();
  private readonly offset = new V();
  private readonly rate = new V();
  private readonly entry = new V();
  private readonly exit = new V();
  private contactAt = -Infinity;
  private last = -Infinity;
  private dirty = false;
  private idle = 0;

  hit(entry: THREE.Vector3, exit: THREE.Vector3 | undefined, now: number): void {
    this.entry.copy(entry);
    if (exit) this.exit.copy(exit);
    else this.exit.copy(entry);
    this.contactAt = now;
    this.dirty = true;
  }

  bind(group: THREE.Group): void {
    this.active.length = 0;
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const rim = rims.get(mesh.geometry);
      if (rim) this.active.push({ mesh, rim });
    }
    this.dirty = true;
  }

  update(char: CharacterInstance, matrix: THREE.Matrix4, now: number, dt: number, near: boolean): void {
    if (!this.active.length) return;
    const { scale, eyeY } = char.faceFit!;
    if (this.dirty) {
      for (const { mesh, rim } of this.active) {
        erode(mesh, rim, char, scale);
        if (now - this.contactAt > 0.09) continue;
        for (const strip of rim.strips) {
          anchor.copy(strip.root).applyQuaternion(mesh.quaternion).add(mesh.position);
          const distance = Math.min(anchor.distanceTo(this.entry), anchor.distanceTo(this.exit)) / scale;
          if (distance >= 0.119) continue;
          strip.kick = 1 - smooth(distance, 0.032, 0.119);
          strip.struckAt = this.contactAt;
        }
      }
      this.idle = 0;
      this.dirty = false;
    } else if (!near || dt <= 0) return;
    // Track a point above the joint, so a roll can pull the tips even when
    // there is no translation of the neck pivot.
    anchor.set(0, eyeY, 0.045 * scale).applyMatrix4(matrix);
    const reset = now - this.last > 0.12 || dt > 0.12 || this.prev.distanceToSquared(anchor) > 0.16;
    this.last = now;
    speed.subVectors(anchor, this.prev);
    this.prev.copy(anchor);
    if (reset) {
      this.offset.set(0, -0.009 * scale, 0);
      this.rate.setScalar(0);
      this.velocity.setScalar(0);
      speed.setScalar(0);
    }
    if (reset || speed.lengthSq() > 1e-10) this.idle = 0;
    if (this.idle > 1.2) return;
    const h = Math.min(Math.max(0, dt), 0.067);
    this.idle += h;
    speed.multiplyScalar(h > 0 ? 1 / h : 0).clampLength(0, 7);
    this.rate.addScaledVector(this.velocity, 0.24).addScaledVector(speed, -0.24).clampLength(0, 1.6);
    this.velocity.copy(speed);
    const steps = Math.ceil(h * 120);
    for (let i = 0; i < steps; i++) {
      const t = h / steps;
      this.rate.addScaledVector(this.offset, -460 * t);
      this.rate.y -= 4.2 * t * scale;
      this.rate.multiplyScalar(1 - 13 * t);
      this.offset.addScaledVector(this.rate, t).clampLength(0, 0.027 * scale);
    }
    inverse.setFromRotationMatrix(matrix).invert();
    for (const { mesh, rim } of this.active) {
      local.copy(this.offset).applyQuaternion(inverse).applyQuaternion(toMesh.copy(mesh.quaternion).invert());
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const first = rim.strips[0]!.first;
      const { rest } = rim;
      for (const { first: start, end, root, remaining, kick, layer, seed, struckAt } of rim.strips) {
        const flex = layer === 'hard' ? 0 : layer === 'cord' ? 0.75 : 0.44 + 0.22 * seed;
        delta.copy(local);
        // Brief compression before release. A new strike on the other side
        // does not restart this strip's pulse.
        const age = Math.max(0, now - struckAt);
        if (near && age < 0.44 && flex) {
          const release = Math.sin(34 * age - 0.53) * Math.exp(-age * 10) * 0.024 * scale;
          at.copy(root).applyQuaternion(mesh.quaternion).add(mesh.position);
          at.y -= eyeY;
          delta.addScaledVector(at.normalize().applyQuaternion(toMesh), kick * release);
        }
        for (let i = start; i < end; i++) {
          const t = Math.min(1, Math.floor((i - start) / SIDES) / (ROWS - 1));
          const k = t * t * flex * remaining;
          const j = (i - first) * 3;
          pos.setXYZ(i, root.x + (rest[j]! - root.x) * remaining + delta.x * k,
            root.y + (rest[j + 1]! - root.y) * remaining + delta.y * k,
            root.z + (rest[j + 2]! - root.z) * remaining + delta.z * k);
        }
      }
      pos.clearUpdateRanges();
      pos.addUpdateRange(3 * first, rest.length);
      pos.needsUpdate = true;
    }
  }
}
