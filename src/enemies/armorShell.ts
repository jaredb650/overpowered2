import * as THREE from 'three';
import type { PlateSpec } from './armor';

const cuffAngle = 1.95;
const gasket = 0x0e1015;
const iron = 0x22242a;
type Point = [number, number, number];

/** The intact shell and its fragments use the same curved surface. */
export function plateSurface(spec: PlateSpec) {
  const [w, h, d] = spec.size;
  const sleeve = spec.shape === 'sleeve';
  const back = spec.facing === 'back';
  const chest = spec.facing === 'front' && spec.regions[0] === 'chest';
  const carrier = spec.face === 'carrier';
  const belly = spec.regions[0] === 'abdomen';
  const cap = spec.regions[0] === 'head';
  const halfW = sleeve ? (w / 2 + d) * cuffAngle : w / 2;
  const halfH = h / 2;

  // Coordinates on the press die. Lift is in fractions of the available depth, along
  // the radius for a cuff. The neck scoops out of the top and the hem dips at the keel.
  function surface(u: number, v: number, lift: number): Point {
    if (sleeve) {
      const r = w / 2 + d * (0.84 + lift - 0.09 * v * v + 0.2 * v);
      return [Math.sin(u * cuffAngle) * r, halfH * (v - 0.05 * v * v), Math.cos(u * cuffAngle) * r];
    }
    const taper = chest ? 0.95 + 0.05 * v : cap ? 1 : 0.91 + 0.09 * v;
    const neck = chest ? Math.max(0, 1 - 2.4 * u * u) * Math.max(0, v) ** 2 * 0.32 : 0;
    const y = v - neck + (cap ? 0 : 0.11 * u * u * (1 - v) * 0.5);
    const arch = cap ? 0.36 : chest || belly ? 0.48 : back ? 0.22 : 0.38;
    // Keep the upper carrier tucked under the arms, with its mass down over the ribs.
    const rake = carrier ? 0.36 * v : 0;
    return [halfW * u * taper, halfH * y, d * (0.8 - arch * u * u - (cap ? 0.24 : 0.1) * v * v + lift - rake)];
  }

  return { surface, halfW, halfH, sleeve, back, chest, carrier, belly, cap };
}

/** One indexed mesh, including the fasteners. Share normals across each pressed face and
 * the roll at its edge. Start a new ring at the seam to keep a crisp shadow line. */
export function armorShell(spec: PlateSpec): THREE.BufferGeometry {
  const [w, h, d] = spec.size;
  const { body, rib, edge, stripe, bolt } = spec.paint;
  const { surface, halfW, halfH, sleeve, back, chest, carrier, belly, cap } = plateSurface(spec);
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const paint = new THREE.Color();
  function vertex(p: Point, color: number, wear = 0): number {
    paint.setHex(color);
    colors.push(paint.r, paint.g, paint.b);
    uv.push(wear, 0);
    return positions.push(...p) / 3 - 1;
  }
  function quad(a: number, b: number, c: number, e: number): void {
    indices.push(a, b, c, a, c, e);
  }
  function join(inner: number[], outer: number[]): void {
    for (let i = 0; i < inner.length; i++) {
      const j = (i + 1) % inner.length;
      quad(inner[i], outer[i], outer[j], inner[j]);
    }
  }

  // Every smaller stamping follows the same compound curve as its parent. Inset
  // the top face, roll it down to a narrow lip, then run a dark skirt into the seat.
  function panel(cx: number, cy: number, rx: number, ry: number, lift: number, color: number,
                 cut = 0.2, base = false): void {
    const nx = Math.max(2, Math.round(rx * (sleeve ? 11 : 6)) * 2);
    const ny = Math.max(2, Math.round(ry * 7));
    const bevel = Math.min(d * (base ? 0.2 : 0.09), halfW * rx * 0.24, halfH * ry * 0.23);
    function point(i: number, j: number, inset: number, z: number): Point {
      const x = i * 2 / nx - 1, y = j * 2 / ny - 1;
      const clip = Math.min(rx, ry * halfH / halfW) * cut * Math.max(0, Math.abs(y) * 3.5 - 2.5);
      const u = cx + x * (rx - inset / halfW - clip);
      const v = cy + y * (ry - inset / halfH);
      return surface(u, v, z);
    }
    const face: number[][] = [];
    for (let j = 0; j <= ny; j++) {
      face[j] = [];
      for (let i = 0; i <= nx; i++) {
        face[j][i] = vertex(point(i, j, bevel, lift), color);
        if (i && j) quad(face[j - 1][i - 1], face[j - 1][i], face[j][i], face[j][i - 1]);
      }
    }
    const border: [number, number][] = [];
    for (let i = 0; i < nx; i++) border.push([i, 0]);
    for (let j = 0; j < ny; j++) border.push([nx, j]);
    for (let i = nx; i > 0; i--) border.push([i, ny]);
    for (let j = ny; j > 0; j--) border.push([0, j]);
    const top = border.map(([i, j]) => face[j][i]);
    const ring = (inset: number, z: number, tint: number, wear: number) =>
      border.map(([i, j]) => vertex(point(i, j, inset, z), tint, wear));
    const roll = bevel / d;
    const lip = ring(bevel * 0.24, lift - roll * 0.28, color === gasket ? iron : edge, 0.82);
    join(top, lip);
    join(lip, ring(0, lift - roll, color, 0.28));
    const side = ring(0, lift - roll, base ? rib : iron, 0.12);
    const seat = ring(bevel * 0.3, base ? -0.36 : -0.03, gasket, 0);
    join(side, seat);
    if (!base) return;

    // A return all the way round the loose piece. Follow the curve round the
    // inside of the arm, or sink the liner into the vest for a solid fit.
    const backing = -d * (spec.facing ? 0.45 : 0.18);
    const liner = border.map(([i, j]) => {
      const p = point(i, j, bevel * 1.45, -0.6);
      if (!sleeve) p[2] = backing;
      return vertex(p, iron);
    });
    join(seat, liner);
    if (sleeve) {
      // Cap with a curved grid that shares every perimeter vertex, including the cut corners.
      const row = (j: number, i: number) => {
        if (j === ny) return liner[2 * nx + ny - i];
        if (i === 0) return liner[liner.length - j];
        if (i === nx) return liner[nx + j];
        return vertex(point(i, j, bevel * 1.45, -0.6), iron);
      };
      let prev = liner.slice(0, nx + 1);
      for (let j = 1; j <= ny; j++) {
        const next = Array.from({ length: nx + 1 }, (_, i) => row(j, i));
        for (let i = 0; i < nx; i++) quad(prev[i], next[i], next[i + 1], prev[i + 1]);
        prev = next;
      }
    } else {
      const center = vertex([0, 0, backing], gasket);
      for (let i = 0; i < liner.length; i++) indices.push(center, liner[(i + 1) % liner.length], liner[i]);
    }
  }

  // Black seating washer, dull steel bevel, recessed socket.
  function fastener(u: number, v: number, z = 0): void {
    const radius = Math.min(w * (sleeve ? 0.066 : 0.033), h * 0.055, 0.024);
    const circle = (r: number, height: number, color: number, wear = 0) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i + 0.5) * Math.PI / 4;
        return vertex(surface(u + Math.cos(a) * radius * r / halfW, v + Math.sin(a) * radius * r / halfH,
          z + radius * height / d), color, wear);
      });
    const socket = circle(0.34, 0.38, gasket);
    const head = circle(0.72, 0.44, bolt, 0.6);
    const washer = circle(0.9, 0.21, iron);
    join(socket, head);
    join(head, washer);
    join(washer, circle(1.14, -0.12, gasket));
    const center = vertex(surface(u, v, z + radius * 0.28 / d), gasket);
    for (let i = 0; i < socket.length; i++) indices.push(center, socket[i], socket[(i + 1) % socket.length]);
  }

  // Raked bars of paint across a raised face. Keep the stripes on the broad
  // parts of the silhouette so they can still be picked out across the room.
  function bars(u: number, v: number, z: number, step: number, height: number): void {
    for (let i = -1; i <= 1; i++) {
      const mark = (x: number, y: number) =>
        vertex(surface(u + (i + x + y * 0.22) * step, v + y * height, z + (sleeve ? 0.04 : 0.016)), stripe);
      // Subdivide round the arm so a straight chord never sinks into the cuff.
      const segments = sleeve ? 4 : 1;
      let a = mark(-0.38, -1), b = mark(-0.38, 1);
      for (let j = 1; j <= segments; j++) {
        const x = j * 0.76 / segments - 0.38;
        const c = mark(x, -1), e = mark(x, 1);
        quad(a, c, e, b);
        a = c;
        b = e;
      }
    }
  }

  panel(0, 0, 1, 1, 0, belly ? iron : body, cap ? 0.38 : 0.19, true);
  if (belly) {
    // Stepped lames, wider and deeper towards the chest.
    for (const y of [-0.59, 0, 0.59]) {
      const lift = 0.19 + y * 0.10;
      panel(0, y, 0.94 + y * 0.04, 0.268, lift, y === 0 ? rib : body);
      for (const s of [-1, 1]) fastener(0.76 * s, y, lift);
    }
  } else if (chest || back) {
    // Thick rails flank the inset centre. The back carries exhaust louvers,
    // the Juggernaut a furnace grille, the Brute a ribbed breastplate.
    for (const s of [-1, 1]) {
      panel(0.721 * s, 0, 0.19, 0.82, 0.21, rib, 0.38);
      for (const y of [-0.57, 0.57]) fastener(0.721 * s, y, 0.21);
      bars(0.721 * s, carrier ? -0.235 : 0.10, 0.21, 0.086, carrier ? 0.155 : 0.106);
    }
    if (back || spec.face === 'furnace') {
      panel(0, -0.11, 0.49, 0.57, 0.12, iron, 0.28);
      panel(0, -0.11, 0.427, 0.48, 0.135, gasket);
      for (let i = -3; i <= 3; i++) {
        if (back) panel(0, -0.11 + i * 0.12, 0.38, 0.046, 0.24, rib);
        else panel(i * 0.11, -0.11, 0.032, 0.425 - 0.012 * i * i, 0.235, rib);
      }
    } else if (carrier) {
      // Twin cells with thick retaining flaps below the soldier's crossed arms.
      for (const s of [-1, 1]) {
        panel(0.241 * s, -0.39, 0.225, 0.38, 0.255, gasket);
        panel(0.241 * s, -0.2, 0.213, 0.16, 0.33, rib);
        panel(0.241 * s, -0.43, 0.085, 0.19, 0.31, body);
        fastener(0.241 * s, -0.5, 0.31);
      }
    } else {
      panel(0, -0.1, 0.47, 0.6, 0.13, rib, 0.35);
      for (let i = -2; i <= 2; i++) panel(i * 0.146, -0.25, 0.044, 0.35 - 0.033 * i * i, 0.225, body);
      bars(0, 0.23, 0.13, 0.15, 0.079);
    }
  } else {
    panel(0, 0, sleeve ? 0.51 : 0.55, 0.82, 0.2, rib, 0.33);
    for (const s of [-1, 1]) {
      for (const y of [-0.55, 0.55]) fastener(0.73 * s, y);
      panel(0.19 * s, 0.15, 0.046, 0.43, 0.25, iron);
    }
    if (!cap) bars(0, -0.52, 0.2, sleeve ? 0.21 : 0.19, 0.105);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.userData.shellFinish = true;
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
