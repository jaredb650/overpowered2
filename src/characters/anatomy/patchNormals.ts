// These patches always have indexed, tightly packed Float32 positions.
// Match THREE.computeVertexNormals' winding, accumulation order and
// per-face Float32 rounding without going through generic attributes.
export function patchNormals(p: Float32Array, faces: Uint32Array | Uint16Array, n: Float32Array, count = p.length): void {
  n.fill(0, 0, count);
  for (let i = 0; i < faces.length; i += 3) {
    const a = 3 * faces[i], b = 3 * faces[i + 1], c = 3 * faces[i + 2];
    const cx = p[c] - p[b], cy = p[c + 1] - p[b + 1], cz = p[c + 2] - p[b + 2];
    const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2];
    const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
    for (let k = i; k < i + 3; k++) {
      const j = 3 * faces[k];
      n[j] += x; n[j + 1] += y; n[j + 2] += z;
    }
  }
  for (let i = 0; i < count; i += 3) {
    const x = n[i], y = n[i + 1], z = n[i + 2];
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] *= scale; n[i + 1] *= scale; n[i + 2] *= scale;
  }
}
