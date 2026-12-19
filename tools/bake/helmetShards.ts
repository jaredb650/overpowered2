import { MeshoptSimplifier } from 'meshoptimizer';
import { Vector3 } from 'three';
import { compact } from './meshops';

/** Both break patterns reference the prop's own vertices, including its paint and normals.
 * Weld atlas seams first so they neither constrain simplification nor become cracks. */
export function helmetShards(id: string, position: Float32Array, color: Uint8Array, indices: Uint32Array): Uint16Array {
  if (position.length / 3 > 65535) throw Error('Helmet shard indices require a 16-bit prop');
  const weld = MeshoptSimplifier.generatePositionRemap(position, 3);
  const welded = indices.map(i => weld[i]);
  const { mesh, remap, extra } = compact({ positions: position, indices: welded }, Float32Array.from(color, x => x / 255), 4);
  const source = new Uint32Array(mesh.positions.length / 3);
  remap.forEach((v, i) => { if (v >= 0) source[v] = i; });
  // Thin attachments (especially the Trooper's antenna) can otherwise collapse
  // entirely. Lock the model's six extremes before reducing the shell.
  const locks = new Uint8Array(source.length);
  for (let axis = 0; axis < 3; axis++) {
    let lo = 0, hi = 0;
    for (let i = 1; i < source.length; i++) {
      const value = mesh.positions[3 * i + axis];
      if (value < mesh.positions[3 * lo + axis]) lo = i;
      if (value > mesh.positions[3 * hi + axis]) hi = i;
    }
    locks[lo] = locks[hi] = 1;
  }

  // The Trooper's whip breaks into disconnected islands in the voxel bake.
  // Span the shaft with a single double-sided strip on the ear piece.
  const nearest = (x: number, y: number, z: number) => {
    const distance = (i: number) => (position[3 * i] - x) ** 2 + (position[3 * i + 1] - y) ** 2 + (position[3 * i + 2] - z) ** 2;
    return source.reduce((a, b) => distance(a) < distance(b) ? a : b);
  };
  const whip = id === 'trooperHelmet' ? [
    nearest(-0.115, 0.12, -0.03), nearest(-0.106, 0.12, -0.03),
    nearest(-0.148, 0.395, -0.094), nearest(-0.145, 0.397, -0.093),
    nearest(-0.157, 0.42, -0.1), nearest(-0.144, 0.42, -0.1), nearest(-0.149, 0.428, -0.1),
  ] : null;
  const va = new Vector3(), vb = new Vector3(), vc = new Vector3(), middle = new Vector3();
  const data: number[] = [];
  for (const count of [2, 3]) {
    // Budget two triangles per exposed edge for the thin return lip.
    for (let target = 104 * count; ; target -= 8) {
      if (target < 48) throw Error('Cannot fit helmet debris in triangle budget');
      const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
        mesh.indices, mesh.positions, 3, extra!, 4, [0.16, 0.16, 0.16, 0], locks, target * 3, 1, ['RegularizeLight'],
      );
      const low = reduced.map(i => source[i]);
      const pieces = Array.from({ length: count }, () => ({ faces: [] as number[], rim: new Map<number, number[]>() }));
      // Sweep around the head starting to one side of the visor. Follow existing
      // edges for matching, irregular fractures and balance work across the slots.
      const faces = Array.from({ length: low.length / 3 }, (_, t) => {
        const i = t * 3;
        const a = low[i], b = low[i + 1], c = low[i + 2];
        va.fromArray(position, a * 3);
        vb.fromArray(position, b * 3);
        vc.fromArray(position, c * 3);
        middle.copy(va).add(vb).add(vc).divideScalar(3);
        const normal = vb.sub(va).cross(vc.sub(va)).normalize();
        // Discard the solid plug underneath the crown and the thick inner
        // hood of hollow props. The plate material shows both sides of the skin.
        const plug = middle.y < 0.12 && normal.y < -0.6 && Math.hypot(middle.x, middle.z) < 0.085;
        const inside = normal.dot(middle.setY(middle.y - 0.1)) < -0.02;
        const angle = Math.atan2(middle.x, middle.z) + Math.PI / count + 0.18;
        return { a, b, c, keep: !plug && !inside, angle: angle < 0 ? angle + Math.PI * 2 : angle };
      }).filter(f => f.keep).sort((a, b) => a.angle - b.angle);
      faces.forEach(({ a, b, c }, i) => {
        const piece = pieces[Math.floor(i * count / faces.length)];
        piece.faces.push(a, b, c);
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          if (!piece.rim.delete(v * 65536 + u)) piece.rim.set(u * 65536 + v, [v, u]);
        }
      });
      // Only torn edges have a mate on another piece. Leave the factory
      // openings alone, spending the rest of the budget on the outer shell.
      for (const piece of pieces) {
        for (const [key, [a, b]] of piece.rim) {
          if (!pieces.some(p => p.rim.has(a * 65536 + b))) piece.rim.delete(key);
        }
      }
      if (whip) {
        const [a, b, c, d, e, f, g] = whip;
        const ear = pieces.find(p => p.faces.includes(a) || p.faces.includes(b)) ?? pieces[count - 1];
        ear.faces.push(a, b, c, b, d, c, e, f, g);
      }
      if (pieces.some(p => !p.faces.length)) throw Error('Empty helmet shard');
      if (pieces.some(p => p.faces.length / 3 + 2 * p.rim.size > 96)) continue;
      for (const { faces, rim } of pieces) data.push(faces.length, rim.size, ...faces, ...Array.from(rim.values()).flat());
      break;
    }
  }
  return Uint16Array.from(data);
}
