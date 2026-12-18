/**
 * Blood on separate kit (2026-12-06, the owner: "the blood goes under his vest and drips out onto his legs"). A front plate
 * fitted over a body as its own mesh (`enemies/armor.ts`, the Outpost rifleman's carrier) has no share of the body's blood
 * map, so the soak and the streaks that `surfaceBlood.ts` paints on the body under it were hidden and came out below it.
 *
 * Now every such plate carries `userData.bloodGear` (its width, height and depth, `EnemyManager.fitPlates`), and whatever
 * the body's blood paints under its face is painted on the plate too: a small map of its own in the plate's local x, y
 * (`GEAR_MAP` texels across), drawn by a copy of the plate material as wet, glossy dark red lying on the paint. A streak that
 * runs past its bottom edge drops a drip off the edge and goes on down the body below. Up to `GEAR_SLOTS` plates hold blood at
 * once. A sword line seeds runs on the plate itself. A sliced body passes the wet material and its runs to the attached
 * plate copy until it detaches.
 */
import * as THREE from 'three';
import { paintedPlate, plateFinish } from '../characters/plateFinish';
import type { Ctx } from '../core/contracts';
import { mulberry32 } from '../core/math';

/** A 34 cm carrier needs about 2.7 mm per texel for separate fine trickles. */
export const GEAR_MAP = 128;
/** Plates holding blood at once. A plate past the cap stays clean, as before. */
export const GEAR_SLOTS = 12;

/** What a piece of kit tells the blood about itself: its face in its own space is x in ±w/2, y in ±h/2, z 0..depth. */
export interface BloodGearInfo {
  w: number;
  h: number;
  depth: number;
}

interface CutRun {
  x: number;
  y: number;
  age: number;
  reach: number;
  speed: number;
  width: number;
  phase: number;
}

export class GearSlot {
  readonly data = new Uint8Array(GEAR_MAP * GEAR_MAP * 2);
  readonly tex: THREE.DataTexture;
  readonly material: THREE.MeshStandardMaterial;
  owner: THREE.Mesh | null = null;
  original: THREE.Material | THREE.Material[] | null = null;
  dirty = false;
  readonly runs: CutRun[] = [];
  onPiece = false;
  w = 0.3;
  h = 0.3;

  constructor(material: THREE.MeshStandardMaterial) {
    this.tex = new THREE.DataTexture(this.data, GEAR_MAP, GEAR_MAP, THREE.RGFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    this.material = material;
    const size = new THREE.Vector2(this.w, this.h);
    material.userData.gear = { tex: this.tex, size };
  }
}

const GEAR_VERTEX = /* glsl */ `
#include <common>
varying vec3 vGearPos;`;
const GEAR_POS = /* glsl */ `
#include <begin_vertex>
vGearPos = position;`;
const GEAR_PARS = /* glsl */ `
#include <common>
uniform sampler2D tGearBlood;
uniform vec2 uGearSize;
varying vec3 vGearPos;
float gearBlood = 0.0;
float gearThick = 0.0;`;
// Blood lying on the plate: the same dark crimson family as on the body (material.ts, OP2_BLOOD_FLOW), on top of the paint
// and not a tint of it; wet and glossy, and not metal.
const GEAR_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec2 gb = texture2D(tGearBlood, vGearPos.xy / uGearSize + 0.5).rg;
  gearBlood = smoothstep(0.03, 0.3, gb.r);
  gearThick = smoothstep(0.35, 0.85, gb.r);
  vec3 film = mix(vec3(0.21, 0.005, 0.006), vec3(0.12, 0.0025, 0.0035), gearThick);
  film = mix(film, vec3(0.36, 0.010, 0.012), gb.g * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, film, gearBlood * 0.98);
}`;
const GEAR_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(0.3, 0.12, gearThick), gearBlood);`;
const GEAR_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor *= 1.0 - gearBlood * 0.92;`;

/** The renderer also uses this exact finish for a compile-only plate, without reserving a slot. */
export function gearMaterial(ctx: Ctx | null): THREE.MeshStandardMaterial {
  // The plate's own material (armor.ts plateMaterial), with the blood over it.
  const m = paintedPlate();
  m.name = 'gear-blood';
  const patched = ctx?.render?.materials?.patch ? ctx.render.materials.patch(m) : m;
  patched.onBeforeCompile = shader => {
    const g = patched.userData.gear as { tex: THREE.Texture; size: THREE.Vector2 };
    shader.uniforms.tGearBlood = { value: g.tex };
    shader.uniforms.uGearSize = { value: g.size };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', GEAR_VERTEX).replace('#include <begin_vertex>', GEAR_POS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', GEAR_PARS)
      .replace('#include <color_fragment>', GEAR_COLOR)
      .replace('#include <roughnessmap_fragment>', GEAR_ROUGH)
      .replace('#include <metalnessmap_fragment>', GEAR_METAL);
    plateFinish(shader);
  };
  patched.customProgramCacheKey = () => 'op2-gear-blood';
  return patched;
}

/** Cheap texel hash 0..1, for a ragged soak edge. */
function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class GearBlood {
  readonly slots: GearSlot[] = [];
  private readonly free: GearSlot[] = [];
  /** Texels uploaded this frame (diagnostics). */
  uploaded = 0;

  constructor(private readonly ctx: Ctx | null) {}

  /** Compile both an attached (batched) and a loose plate before the first hit. */
  warm(): void {
    if (!this.ctx || this.slots.length) return;
    const slot = new GearSlot(gearMaterial(this.ctx));
    this.slots.push(slot);
    this.free.push(slot);
    // Without normals Three compiles a flat-shaded variant the plates never use.
    const geometry = new THREE.PlaneGeometry();
    const stand = new THREE.Mesh(geometry, slot.material);
    stand.visible = false;
    stand.add(new THREE.InstancedMesh(geometry, slot.material, 1));
    // The close-up depth pass sees individual pieces, with either finish.
    if (this.ctx.render.warmViewOccluder) {
      const clean = new THREE.Mesh(geometry, this.ctx.render.materials.patch(paintedPlate()));
      clean.add(new THREE.Mesh(geometry, slot.material));
      this.ctx.render.warmViewOccluder(clean);
    }
    this.ctx.render.scene.add(stand);
  }

  /** The slot holding `mesh`'s blood, taking one (and putting the blood material on it) if it has none. Null past the cap. */
  acquire(mesh: THREE.Mesh, info: BloodGearInfo): GearSlot | null {
    for (const s of this.slots) {
      if (s.owner !== mesh) continue;
      // Re-seated with its plain material (a respawn): start clean.
      if (mesh.material !== s.material) {
        s.original = mesh.material;
        s.data.fill(0);
        s.runs.length = 0;
        s.dirty = true;
        mesh.material = s.material;
      }
      return s;
    }
    let s = this.free.pop() ?? null;
    if (!s) {
      if (this.slots.length >= GEAR_SLOTS) return null;
      s = new GearSlot(gearMaterial(this.ctx));
      this.slots.push(s);
    }
    s.owner = mesh;
    s.original = mesh.material;
    s.w = info.w;
    s.h = info.h;
    (s.material.userData.gear as { size: THREE.Vector2 }).size.set(info.w, info.h);
    s.data.fill(0);
    s.dirty = true;
    mesh.material = s.material;
    return s;
  }

  /** Gives the slot back and the plate its own material. */
  release(s: GearSlot): void {
    if (!s.owner) return;
    if (s.owner.material === s.material && s.original) s.owner.material = s.original;
    s.owner = null;
    s.original = null;
    s.runs.length = 0;
    s.onPiece = false;
    this.free.push(s);
  }

  /** The plate is copied onto the held pieces. Its wet map stays with that copy until it comes off. */
  transfer(s: GearSlot, clone: THREE.Mesh): void {
    if (s.owner && s.original) s.owner.material = s.original;
    s.owner = clone;
    s.onPiece = true;
  }

  /** Start on the actual face cut by the blade. Projecting the body under a raised plate leaves a dry gap. */
  cut(s: GearSlot, segments: readonly number[], normal: THREE.Vector3): void {
    const inv = new THREE.Matrix4().copy(s.owner!.matrixWorld).invert();
    const n = normal.clone().transformDirection(inv);
    const axis = new THREE.Vector3(-n.y, n.x, 0).normalize();
    const seed = segments.length * 7919 + s.runs.length;
    const rng = mulberry32(seed);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const starts = new Map<number, THREE.Vector3>();
    const pitch = 0.033;
    for (let i = 0; i < segments.length; i += 9) {
      a.fromArray(segments, i).applyMatrix4(inv);
      b.fromArray(segments, i + 3).applyMatrix4(inv);
      const u = axis.dot(a), v = axis.dot(b);
      if (Math.abs(u - v) < 1e-5) continue;
      // Pick the outermost crossing in each column, so a buckle and the plate beneath share a stream.
      for (let k = Math.floor(Math.min(u, v) / pitch); k * pitch <= Math.max(u, v); k++) {
        // Share the jittered position across every triangle that crosses this interval.
        const t = ((k + 0.1 + hash(k, seed) * 0.8) * pitch - u) / (v - u);
        if (t < 0 || t > 1) continue;
        const z = a.z + (b.z - a.z) * t;
        if (z > (starts.get(k)?.z ?? -Infinity)) starts.set(k, a.clone().lerp(b, t));
      }
    }
    for (const { x, y } of starts.values()) {
      if (s.runs.length >= 48) break;
      const size = 0.16 + rng() * 0.84;
      const width = 0.0016 + size * 0.0042;
      s.runs.push({
        x, y, age: -rng() * 0.16, phase: rng() * Math.PI * 2,
        reach: 0.009 + size * size * 0.27, speed: 0.07 + size * 0.24, width,
      });
      // A few tiny flecks at the torn edge break up the shoulders of the longer runs.
      for (let j = 0; j < 5; j++) {
        const dx = x + (rng() - 0.5) * 0.032;
        const dy = y + (rng() - 0.7) * 0.023;
        this.paintLine(s, dx, dy, dx, dy, width * rng(), 0.2 + rng() * 0.5, 0.6);
      }
    }
  }

  private runCuts(s: GearSlot, dt: number): void {
    const m = s.owner!.matrixWorld.elements;
    // World down tangent to the plate, in its current frame. Old paint stays put as the chest turns.
    const gx = -m[1]!, gy = -m[5]!;
    for (let i = s.runs.length - 1; i >= 0; i--) {
      const r = s.runs[i]!;
      r.age += dt;
      if (r.age <= 0) continue;
      const step = Math.min(r.reach, Math.min(dt, r.age) * r.speed);
      const wobble = 0.12 * Math.sin(r.phase + r.age * 21);
      const x = r.x + step * (gx - gy * wobble), y = r.y + step * (gy + gx * wobble);
      const width = r.width * (0.87 + 2.3 * Math.exp(-r.age * 19) + 0.33 * Math.sin(r.phase + r.age * 35));
      this.paintLine(s, r.x, r.y, x, y, width, 0.95, 1);
      r.x = x;
      r.y = y;
      r.reach -= step;
      if (r.reach <= 0 || r.age > 1.15 || Math.abs(x) > s.w / 2 || Math.abs(y) > s.h / 2) {
        this.paintLine(s, x, y, x, y, r.width * 1.85, 1, 1);
        s.runs.splice(i, 1);
      }
    }
  }

  /**
   * A soak on the plate round local (x, y), radius `r` metres, reaching `1 + stretch` times as far down (local `dx, dy`, unit)
   * as across, a little up. Only raises texels, like the body's.
   */
  paintSoak(s: GearSlot, x: number, y: number, r: number, dx: number, dy: number, stretch: number, amount: number, fresh: number): void {
    const S = GEAR_MAP;
    const sx = S / s.w, sy = S / s.h;
    const reach = r * (1 + stretch) * 1.1;
    const x0 = Math.max(0, Math.floor((x - reach) * sx + S / 2)), x1 = Math.min(S - 1, Math.ceil((x + reach) * sx + S / 2));
    const y0 = Math.max(0, Math.floor((y - reach) * sy + S / 2)), y1 = Math.min(S - 1, Math.ceil((y + reach) * sy + S / 2));
    const down = 1 / (1 + stretch);
    const inv = 1 / r;
    for (let ty = y0; ty <= y1; ty++) {
      const ly = (ty + 0.5 - S / 2) / sy - y;
      for (let tx = x0; tx <= x1; tx++) {
        const lx = (tx + 0.5 - S / 2) / sx - x;
        const along = lx * dx + ly * dy;
        const a = along > 0 ? along * down : along * 1.5;
        const d = Math.sqrt(Math.max(0, lx * lx + ly * ly - along * along + a * a)) * inv;
        const k = d + (hash(tx >> 2, ty >> 2) - 0.5) * 0.3 + (hash(tx, ty) - 0.5) * 0.12;
        if (k >= 1) continue;
        const t = Math.min(1, (1 - k) / 0.85);
        this.stamp(s, tx, ty, amount * (0.1 + 0.9 * t * t), fresh * t);
      }
    }
  }

  /** A streak on the plate from local (x0, y0) to (x1, y1), `width` metres across. */
  paintLine(s: GearSlot, x0: number, y0: number, x1: number, y1: number, width: number, amount: number, fresh: number): void {
    const S = GEAR_MAP;
    const sx = S / s.w, sy = S / s.h;
    const ax = x0 * sx + S / 2, ay = y0 * sy + S / 2, bx = x1 * sx + S / 2, by = y1 * sy + S / 2;
    const rad = Math.max(0.7, (width * sx) / 2);
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - rad - 1)), maxX = Math.min(S - 1, Math.ceil(Math.max(ax, bx) + rad + 1));
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - rad - 1)), maxY = Math.min(S - 1, Math.ceil(Math.max(ay, by) + rad + 1));
    const ex = bx - ax, ey = by - ay;
    const len2 = ex * ex + ey * ey;
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const px = tx + 0.5 - ax, py = ty + 0.5 - ay;
        const t = len2 > 1e-6 ? Math.min(1, Math.max(0, (px * ex + py * ey) / len2)) : 0;
        const qx = px - ex * t, qy = py - ey * t;
        const d = Math.sqrt(qx * qx + qy * qy) / rad;
        if (d >= 1) continue;
        const soft = 1 - d * d;
        this.stamp(s, tx, ty, amount * (0.45 + 0.55 * soft), fresh * soft);
      }
    }
  }

  private stamp(s: GearSlot, tx: number, ty: number, cov: number, fresh: number): void {
    const o = (ty * GEAR_MAP + tx) * 2;
    const r = Math.min(255, (cov * 255) | 0);
    if (r > s.data[o]!) {
      s.data[o] = r;
      s.dirty = true;
    }
    const g = Math.min(255, (fresh * 255) | 0);
    if (g > s.data[o + 1]!) {
      s.data[o + 1] = g;
      s.dirty = true;
    }
  }

  /** The coverage at local (x, y), 0..1 (tests and diagnostics). */
  coverageAt(s: GearSlot, x: number, y: number): number {
    const tx = Math.floor(x * (GEAR_MAP / s.w) + GEAR_MAP / 2), ty = Math.floor(y * (GEAR_MAP / s.h) + GEAR_MAP / 2);
    if (tx < 0 || ty < 0 || tx >= GEAR_MAP || ty >= GEAR_MAP) return 0;
    return s.data[(ty * GEAR_MAP + tx) * 2]! / 255;
  }

  /** Texels with blood on a slot (diagnostics). */
  covered(s: GearSlot): number {
    let n = 0;
    for (let i = 0; i < s.data.length; i += 2) if (s.data[i]! > 12) n++;
    return n;
  }

  /** Uploads the maps that changed this frame (32 KB each). */
  flush(dt = 0): void {
    this.uploaded = 0;
    for (const s of this.slots) {
      if (s.onPiece && !s.owner?.parent) this.release(s);
      if (s.runs.length && dt > 0) this.runCuts(s, dt);
      if (!s.dirty || !s.owner) continue;
      s.dirty = false;
      s.tex.needsUpdate = true;
      this.uploaded++;
    }
  }

  clear(): void {
    for (const s of this.slots) this.release(s);
  }
}
