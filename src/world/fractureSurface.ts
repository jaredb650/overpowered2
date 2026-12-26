/** Fracture surfaces for cast, laminated and sheet construction. Coordinates are in the
 * plane of the parent panel until emission. No extra draw calls or second material. */
import * as THREE from 'three';
import { clamp } from '../core/math';
import type { MaterialClass } from './fracture';
import { type FracturePiece, noise } from './structuralFracture';

type RGB = readonly [number, number, number];
type P = readonly [number, number, number];
interface Sample {
  layers: P[];
  reverse: boolean;
  interior: boolean;
  lip: number;
  seed: number;
}

export function fractureSurface(
  f: FracturePiece, tint: number | RGB | undefined, mat: MaterialClass, reinforced: boolean,
): THREE.BufferGeometry {
  return surface(f, tint, mat, reinforced, f.half.getComponent(f.plan.nAxis), true).geometry;
}

/** Only the torn sides, for a piece whose faces are the map's own (structuralSkin.ts), and the outline those faces are cut to:
 * [u, v, 1 where torn or 0 along the member's own end] per point, once for each side of the panel. */
export function fractureEdges(f: FracturePiece, t: number, mat: MaterialClass, reinforced: boolean): {
  front: number[]; back: number[]; edge: { mat: 'concrete'; p: Float32Array; n: Float32Array; uv: Float32Array; c: Uint8Array; idx: Uint32Array };
} {
  const { geometry: g, outline } = surface(f, undefined, mat, reinforced, t, false);
  const side = (at: 0 | 3) => outline.flatMap(o => [o.layers[at]![0], o.layers[at]![1], o.interior ? 1 : 0]);
  const p = g.getAttribute('position').array as Float32Array, idx = new Uint32Array(p.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  return {
    front: side(3), back: side(0),
    edge: { mat: 'concrete', p, n: g.getAttribute('normal').array as Float32Array, uv: g.getAttribute('uv').array as Float32Array, c: g.getAttribute('color').array as Uint8Array, idx },
  };
}

function surface(
  f: FracturePiece, tint: number | RGB | undefined, mat: MaterialClass, reinforced: boolean, t: number, faces: boolean,
): { geometry: THREE.BufferGeometry; outline: Sample[] } {
  const { uAxis, vAxis, nAxis, handedness } = f.plan;
  const ou = f.localOffset.getComponent(uAxis), ov = f.localOffset.getComponent(vAxis);
  const wood = mat === 'wood', metal = mat === 'metal';
  const paint: RGB = typeof tint === 'number' ? new THREE.Color(tint).toArray() as [number, number, number] : tint ?? [1, 1, 1];
  const core: RGB = wood ? [0.94, 0.67, 0.34] : metal ? [0.7, 0.75, 0.81] : [0.72, 0.68, 0.59];
  const positions: number[] = [], colours: number[] = [], uvs: number[] = [];
  const vertex = (p: P, rgb: RGB, brightness: number) => {
    const start = positions.length;
    positions[start + uAxis] = p[0];
    positions[start + vAxis] = p[1];
    positions[start + nAxis] = p[2];
    uvs.push((ou + p[0]) * 0.35, (ov + p[1]) * 0.35);
    colours.push(Math.min(255, rgb[0] * 255 * brightness), Math.min(255, rgb[1] * 255 * brightness),
      Math.min(255, rgb[2] * 255 * brightness), 255);
  };
  // Split normals along every sharp cut so a raw edge catches raking light.
  const tri = (a: P, b: P, c: P, rgb: RGB, shade = 1, side = 1) => {
    vertex(a, rgb, shade);
    if (handedness * side > 0) { vertex(b, rgb, shade); vertex(c, rgb, shade); }
    else { vertex(c, rgb, shade); vertex(b, rgb, shade); }
  };

  const outline: Sample[] = [];
  const bars: { u: number; v: number; du: number; dv: number; seed: number }[] = [];
  for (let i = 0; i < f.edges.length; i++) {
    const a = f.edges[i]!, b = f.edges[(i + 1) % f.edges.length]!;
    const du = b.u - a.u, dv = b.v - a.v, len = Math.hypot(du, dv);
    const shared = a.peer >= 0;
    const sign = a.peer < f.cellIndex ? -1 : 1;
    const key = Math.min(f.cellIndex, a.peer) * 31 + Math.max(f.cellIndex, a.peer);
    const seam = f.seed ^ Math.imul(key, 0x51d7348d);
    for (let j = 0; j < a.segments; j++) {
      const k = sign < 0 ? a.segments - j : j;
      const seed = seam ^ Math.imul(k, 771653);
      const u = a.u + du * j / a.segments, v = a.v + dv * j / a.segments;
      // Both fragments evaluate the same zig-zag in opposite directions. End points
      // stay fixed at triple junctions. Surface chips deepen into the material's core.
      const tooth = j ? sign * a.roughness : 0;
      const base = (noise(seed, 0) * 2 - 1) * 0.63;
      const layers: P[] = [];
      for (let r = 0; r < 4; r++) {
        const delta = tooth * (base + (noise(seed, r + 1) * 2 - 1) * 0.37);
        const depth = j && faces ? Math.min(t * 0.39, metal ? 0.026 : 0.074) * (0.12 + 0.88 * noise(seed, r + 5)) : 0;
        const n = r === 0 ? -t + depth : r === 3 ? t - depth : (r === 1 ? -0.36 : 0.32) * t;
        // A hair's breadth between two pieces that still stand: the crack you see before either falls.
        const crack = faces || !shared ? 1 : 1 - Math.min(0.03, 0.009 / Math.hypot(u, v));
        layers.push([(u - dv * delta / len) * crack, (v + du * delta / len) * crack, n]);
      }
      const lip = clamp((0.022 + noise(seed, 11) * (metal ? 0.032 : 0.083)) / Math.hypot(u, v), 0.008, 0.24);
      outline.push({ layers, reverse: sign < 0, interior: shared, lip, seed });
    }
    if (reinforced && t > 0.072 && shared && len > 0.48 && noise(seam, 204) > 0.23) {
      const count = Math.min(4, Math.ceil(len / 0.89));
      for (let j = 0; j < count; j++) {
        const at = (j + 0.32 + noise(seam, 205 + j) * 0.35) / count;
        bars.push({ u: a.u + du * at, v: a.v + dv * at, du: dv / len, dv: -du / len, seed: seam + j });
      }
    }
  }
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!, b = outline[(i + 1) % outline.length]!;
    if (!faces && !a.interior) continue;
    for (let layer = 0; layer < 3; layer++) {
      const p = a.layers[layer]!, q = b.layers[layer]!, r = b.layers[layer + 1]!, s = a.layers[layer + 1]!;
      const colour = a.interior ? core : paint;
      const shade = a.interior ? (layer === 1 ? 0.46 : 0.63) + noise(a.seed, 21 + layer) * 0.32 : 0.96;
      // A non-planar quad must use the same physical diagonal from either side.
      const variation = a.interior ? shade * (0.65 + 0.56 * noise(a.seed, 31 + layer)) : shade;
      if (a.reverse) {
        tri(p, q, s, colour, shade);
        tri(q, r, s, colour, variation);
      } else {
        tri(p, q, r, colour, shade);
        tri(p, r, s, colour, variation);
      }
    }
    if (faces) for (const side of [-1, 1]) {
      const at = side > 0 ? 3 : 0;
      const p = a.layers[at]!, q = b.layers[at]!;
      const s: P = [p[0] * (1 - a.lip), p[1] * (1 - a.lip), side * t];
      const r: P = [q[0] * (1 - b.lip), q[1] * (1 - b.lip), side * t];
      const exposed = a.interior && noise(a.seed, side * 7) > 0.34;
      tri(p, q, r, exposed ? core : paint, exposed ? 0.45 + noise(a.seed, 61) * 0.52 : 1, side);
      tri(p, r, s, exposed ? core : paint, exposed ? 0.84 : 1, side);
      if (f.cellIndex === 0 && side === f.strikeSide) {
        // Compressed crater on a surviving first hit. Subsequent deformation uses
        // this same geometry and damage state, including its unpainted torn lip.
        const center: P = [f.strike.u * 0.65, f.strike.v * 0.65, side * (t - Math.min(0.12, t * 0.64))];
        const crater = (end: P, seed: number): P => {
          const amount = clamp((0.09 + noise(seed, 81) * 0.13) / Math.hypot(end[0], end[1]), 0.04, 0.38);
          return [center[0] + (end[0] - center[0]) * amount, center[1] + (end[1] - center[1]) * amount, side * t];
        };
        const a0 = crater(s, a.seed), b0 = crater(r, b.seed);
        tri(center, a0, b0, core, 0.22 + 0.56 * noise(a.seed, 82), side);
        tri(a0, s, r, paint, 1, side);
        tri(a0, r, b0, paint, 1, side);
      } else {
        tri([0, 0, side * t], s, r, paint, 1, side);
      }
    }
  }

  // Two lengths of bent, rust-dark steel. Keep the roots buried below the fracture
  // and the tips inside the original slab thickness until the other side lets go.
  const steel: RGB = [0.23, 0.14, 0.09];
  for (const { u, v, du, dv, seed } of bars) {
    const length = 0.17 + noise(seed, 41) * 0.27;
    const bend = (noise(seed, 42) - 0.5) * 0.24, depth = (noise(seed, 43) - 0.5) * t;
    let previous: P[] = [];
    for (let j = 0; j < 3; j++) {
      const offset = j === 0 ? -0.095 : j === 1 ? 0.115 : length;
      const side = j === 2 ? bend : 0;
      const ring: P[] = [];
      for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 0.4, s = side + Math.cos(a) * 0.018;
        ring.push([u + du * offset - dv * s, v + dv * offset + du * s, depth + Math.sin(a) * 0.018 + (j === 2 ? t * 0.18 : 0)]);
      }
      if (j > 0) for (let k = 0; k < 5; k++) {
        const m = (k + 1) % 5;
        tri(previous[k]!, previous[m]!, ring[m]!, steel);
        tri(previous[k]!, ring[m]!, ring[k]!, steel);
      }
      if (j !== 1) for (let k = 1; k < 4; k++) tri(ring[0]!, ring[k]!, ring[k + 1]!, steel, 1.6, j === 0 ? -1 : 1);
      previous = ring;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(colours, 4, true));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return { geometry: g, outline };
}

/** A low fan of spoil with broad broken slabs in the middle and fine scree
 * around its edge. The whole ruin shares a draw and one step-height contact.
 * The skirts of the stones run into the bed so gaps never expose the sky. */
export function brokenMasonry(radius: number, height: number, seed: number): THREE.BufferGeometry {
  const p: number[] = [], uv: number[] = [], color: number[] = [];
  let seq = 0;
  const roll = () => noise(seed, ++seq);
  const emit = (a: P, b: P, c: P, shade: number, warm: number) => {
    for (const v of [a, b, c]) {
      p.push(...v);
      uv.push(v[0] * 0.55, (v[2] + v[1]) * 0.55);
      color.push(Math.min(255, shade * (1 + warm)), shade, shade * (0.98 - warm), 255);
    }
  };
  // A three-ring granular slope underneath the fractured faces.
  const n = 19;
  let last: P[] = [];
  for (const t of [0.31, 0.64, 1]) {
    const ring: P[] = [];
    for (let i = 0; i < n; i++) {
      const angle = Math.PI * 2 * (i + 0.4 * roll()) / n, d = radius * t * (0.83 + 0.18 * roll());
      const h = t === 1 ? -0.04 : height * (0.76 - t * t + 0.092 * roll());
      ring.push([Math.cos(angle) * d, h, -Math.sin(angle) * d]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (last.length) {
        emit(last[i]!, ring[i]!, ring[j]!, 72 + roll() * 41, 0.12);
        emit(last[i]!, ring[j]!, last[j]!, 71 + roll() * 23, 0.1);
      } else emit([0, height * 0.74, 0], ring[i]!, ring[j]!, 81, 0.08);
    }
    last = ring;
  }
  for (let i = 0; i < 62; i++) {
    const t = Math.sqrt((i + 0.2) / 62), theta = i * 2.39996 + roll() * 0.45;
    const x = Math.cos(theta) * radius * t, z = Math.sin(theta) * radius * t;
    const angle = Math.PI * 2 * roll(), c = Math.cos(angle), s = Math.sin(angle);
    const width = radius * (0.07 + 0.27 * (1 - t)) * (0.72 + 0.63 * roll());
    const depth = width * (0.39 + 0.55 * roll()), tilt = roll() - 0.5;
    const y = height * (0.86 - t * t * 0.82 + roll() * 0.23);
    const count = 5 + Math.floor(roll() * 4);
    const rim: P[] = [], foot: P[] = [];
    const shade = 100 + roll() * 90, warm = roll() > 0.81 ? 0.32 : roll() * 0.13;
    for (let j = 0; j < count; j++) {
      const a = Math.PI * 2 * (j + roll() * 0.44) / count;
      const u = width * Math.cos(a), v = depth * Math.sin(a) * (0.65 + 0.45 * roll());
      const dx = u * c + v * s, dz = u * s - v * c;
      const top = Math.max(0.04, y + tilt * u + v * 0.15);
      rim.push([x + dx, top, z + dz]);
      foot.push([x + dx * 1.17, -0.025, z + dz * 1.13]);
    }
    for (let j = 0; j < count; j++) {
      const k = (j + 1) % count;
      emit([x, y + width * 0.075, z], rim[j]!, rim[k]!, shade, warm);
      emit(rim[j]!, foot[j]!, foot[k]!, shade * 0.56, warm);
      emit(rim[j]!, foot[k]!, rim[k]!, shade * (0.65 + 0.24 * roll()), warm);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(color, 4, true));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
