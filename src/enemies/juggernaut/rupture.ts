import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep } from '../../core/math';

// A crease runs all the way down each side, but the tears turn across it
// at different heights. Outer pieces stay caught under the lip of the pack.
export const tears = [-0.238, -0.107, 0.083, 0.238];

// A single draw on the intact outer plate. Its local +Z faces the player.
// Keep this separate from the pool's deformable, breakable collision mesh.
let cover: Mesh | undefined;
export function serviceHatch(): Mesh {
  if (cover) return cover.clone();
  const parts: BufferGeometry[] = [];
  const trim = 0x656469, iron = 0x303440, rubber = 0x111219, amber = 0xe18a30;
  const color = new Color();
  function fit(g: BufferGeometry, paint: number, x: number, y: number, z: number) {
    const p = g.getAttribute('position');
    const colors: number[] = [];
    color.setHex(paint);
    for (let i = 0; i < p.count; i++) {
      const u = x + p.getX(i), v = y + p.getY(i);
      // Sink the rails along the two curved sides of the Juggernaut's pack.
      p.setXYZ(i, u, v, z + p.getZ(i) - 0.36 * u * u - 0.18 * v * v);
      const wear = 0.78 + 0.23 * Math.sin(120 * u + 67 * v);
      colors.push(color.r * wear, color.g * wear, color.b * wear);
    }
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
  const bar = (x: number, y: number, z: number, w: number, h: number, d: number, paint: number, angle = 0) =>
    fit(new RoundedBoxGeometry(w, h, d, 1, 0.005).rotateZ(angle), paint, x, y, z);
  const nut = (x: number, y: number, z: number, r: number, paint: number) =>
    fit(new CylinderGeometry(r * 0.88, r, 0.014, 6).toNonIndexed().rotateX(Math.PI / 2), paint, x, y, z);
  for (const s of [-1, 1]) {
    bar(s * 0.157, 0, 0.144, 0.261, 0.418, 0.027, rubber);
    bar(s * 0.266, 0, 0.159, 0.048, 0.425, 0.037, trim);
    bar(s * 0.055, 0, 0.167, 0.056, 0.453, 0.046, iron);
    for (const end of [-1, 1]) {
      nut(s * 0.265, end * 0.176, 0.181, 0.018, iron);
      nut(s * 0.265, end * 0.176, 0.19, 0.009, 0x999592);
      bar(s * 0.055, end * 0.188, 0.19, 0.06, 0.024, 0.008, amber);
    }
    for (let i = 0; i < 6; i++) {
      const y = 0.057 * (i - 2.5);
      bar(s * 0.163, y, 0.166, 0.158, 0.034, 0.026, iron, -0.23 * s);
      bar(s * 0.163, y - 0.013, 0.179, 0.147, 0.005, 0.004, trim, -0.23 * s);
    }
  }
  nut(0, 0, 0.19, 0.089, trim);
  nut(0, 0, 0.198, 0.074, rubber);
  nut(0, 0, 0.206, 0.052, amber);
  nut(0, 0, 0.214, 0.039, iron);
  cover = new Mesh(mergeGeometries(parts), new MeshStandardMaterial({ vertexColors: true, metalness: 0.69, roughness: 0.42 }));
  return cover.clone();
}

/** Both faces of a buckled sheet, including the thickness of the sheared edge.
 * X measures distance from the fold. The last two rows roll back on themselves. */
export function tornSteel(side: number, part: number): BufferGeometry {
  const random = mulberry32(1842 + 13 * side + part);
  const positions: number[] = [], colors: number[] = [];
  const tint = new Color();
  const strip = [0, 0.14, 0.27, 0.5, 0.74, 0.94, 1];
  const start = tears[part]!, end = tears[part + 1]!;
  const rows = 13;
  const slices: Vector3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows;
    const y = start + u * (end - start);
    const fracture = 0.035 * random() + 0.024 * Math.sin(67 * y + side) - 0.056 * Math.abs(y / 0.24) ** 4;
    const buckle = 0.021 * Math.cos(42 * y + side) + 0.01 * random();
    for (const face of [-1, 1]) {
      slices.push(strip.map(f => {
        const r = 0.164 * f + fracture * f ** 3;
        const shift = 0.015 * Math.sin(y * 29 + side) * f + 0.005 * Math.cos(32 * y) * f ** 2;
        const curl = 0.029 * smoothstep(0.62, 1, f) + 0.012 * Math.sin(Math.PI * f);
        return new Vector3(-side * r, y + shift, 0.006 * face - curl + f * buckle);
      }));
    }
  }
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: number, light: number) => {
    tint.setHex(color).multiplyScalar(light);
    for (const p of [a, b, c, c, d, a]) {
      positions.push(p.x, p.y, p.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (let i = 0; i < rows; i++) {
    const front = slices[2 * i]!, back = slices[2 * i + 1]!;
    const next = slices[2 * i + 2]!, reverse = slices[2 * i + 3]!;
    for (let j = 0; j < strip.length - 1; j++) {
      const k = j + 1;
      const exposed = j === strip.length - 2;
      const wear = random() * 0.36 + 0.74;
      const paint = j === 1 ? 0x935028 : j > 2 ? 0x38383e : 0x1c2029;
      quad(front[j]!, front[k]!, next[k]!, next[j]!, exposed ? 0x89837a : paint, wear);
      quad(back[j]!, reverse[j]!, reverse[k]!, back[k]!, exposed ? 0x978375 : j === 0 ? 0x331215 : 0x2d2b30, wear);
      if (exposed) quad(front[k]!, back[k]!, reverse[k]!, next[k]!, 0xc3b59e, wear);
      if (!i) quad(front[j]!, back[j]!, back[k]!, front[k]!, 0x74645b, wear);
      if (i === rows - 1) quad(next[j]!, next[k]!, reverse[k]!, reverse[j]!, 0x74645b, wear);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** Layer overlapping oblique bundles under the rim. Colour, grain and ridges
 * run down the fibres and fall into shadow where they tuck under the panel. */
export function muscleBed(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const random = mulberry32(2776);
  const p = new Vector3(), shade = new Color();
  const dark = new Color(0x24050c), red = new Color(0x941818), fascia = new Color(0xba6751);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 37; i++) {
      const fine = i >= 13;
      const y = fine ? random() * 0.416 - 0.208 : (i - 6) * 0.036;
      const taper = 1 - 0.29 * (y / 0.23) ** 2;
      const x = (fine ? 0.082 + random() * 0.061 : 0.128 + random() * 0.016) * taper;
      const z = (fine ? 0.045 + random() * 0.025 : 0.095) + 0.04 * (1 - taper);
      const width = fine ? 0.003 + 0.012 * random() : 0.045 + random() * 0.022;
      const length = 0.058 + 0.061 * random();
      const lean = 0.018 + 0.032 * random();
      const seed = random() * 24;
      const tissue = fine && random() < 0.13 ? fascia : red;
      const shape = new SphereGeometry(1, fine ? 9 : 18, 14);
      const pos = shape.getAttribute('position'), rgb: number[] = [];
      for (let j = 0; j < pos.count; j++) {
        p.fromBufferAttribute(pos, j);
        const strand = Math.sin(p.x * 14 + p.y * 3 + seed) * Math.cos(8 * p.z + p.y * 2);
        const bulge = 0.88 + 0.12 * Math.cos(p.y * 7 + seed) + strand * 0.09;
        const depth = z + p.z * (fine ? width * 0.88 : 0.066 * taper) * bulge;
        pos.setXYZ(j, side * (x + lean * p.y + 0.011 * Math.sin(4 * p.y + seed)) + p.x * width * bulge,
          y + p.y * length, depth);
        const rim = smoothstep(0.255, 0.164, Math.abs(y + p.y * length));
        shade.copy(dark).lerp(tissue, smoothstep(0.112, 0.024, depth) * (0.6 + 0.4 * rim) * (0.66 + 0.29 * strand));
        rgb.push(shade.r, shade.g, shade.b);
      }
      shape.setAttribute('color', new Float32BufferAttribute(rgb, 3));
      shape.computeVertexNormals();
      parts.push(shape);
    }
  }
  return mergeGeometries(parts);
}
