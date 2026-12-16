/** Six tetrahedra about the 0–7 diagonal. Each bit in a corner number
 * selects one parametric axis. Adjacent cells agree on the shared face. */
export const CUBE = Uint8Array.of(
  0, 1, 3, 7,  0, 3, 2, 7,  0, 2, 6, 7,
  0, 6, 4, 7,  0, 4, 5, 7,  0, 5, 1, 7,
);

type Points = Float32Array | Float64Array;

/** Six times signed volume, with xyz offsets rather than point IDs. Use
 * the sign of the fitted material so an inverted element pushes back. */
export function volume6(p: Points, a: number, b: number, c: number, d: number): number {
  const x = p[b] - p[a], y = p[b+1] - p[a+1], z = p[b+2] - p[a+2];
  const u = p[c] - p[a], v = p[c+1] - p[a+1], w = p[c+2] - p[a+2];
  const i = p[d] - p[a], j = p[d+1] - p[a+1], k = p[d+2] - p[a+2];
  return x * (v*k - w*j) + y * (w*i - u*k) + z * (u*j - v*i);
}

/** XPBD projection. Pass compliance / dt² and accumulate the multiplier
 * within one substep. Weights are inverse masses, indexed by point ID.
 * The gradient at the first corner balances the other three exactly. */
export function projectVolume(p: Points, a: number, b: number, c: number, d: number,
    rest: number, alpha: number, lambda = 0, weights?: Float32Array): number {
  const x = p[b] - p[a], y = p[b+1] - p[a+1], z = p[b+2] - p[a+2];
  const u = p[c] - p[a], v = p[c+1] - p[a+1], w = p[c+2] - p[a+2];
  const i = p[d] - p[a], j = p[d+1] - p[a+1], k = p[d+2] - p[a+2];
  const bx = v*k - w*j, by = w*i - u*k, bz = u*j - v*i;
  const cx = j*z - k*y, cy = k*x - i*z, cz = i*y - j*x;
  const dx = y*w - z*v, dy = z*u - x*w, dz = x*v - y*u;
  const ax = -bx-cx-dx, ay = -by-cy-dy, az = -bz-cz-dz;
  const wa = weights ? weights[a/3] : 1, wb = weights ? weights[b/3] : 1;
  const wc = weights ? weights[c/3] : 1, wd = weights ? weights[d/3] : 1;
  const denom = wa*(ax*ax + ay*ay + az*az) + wb*(bx*bx + by*by + bz*bz)
    + wc*(cx*cx + cy*cy + cz*cz) + wd*(dx*dx + dy*dy + dz*dz);
  if (denom < 1e-20) return lambda;
  const change = (rest - (x*bx + y*by + z*bz) - alpha*lambda) / (denom + alpha);
  const fa = wa*change, fb = wb*change, fc = wc*change, fd = wd*change;
  p[a] += ax*fa; p[a+1] += ay*fa; p[a+2] += az*fa;
  p[b] += bx*fb; p[b+1] += by*fb; p[b+2] += bz*fb;
  p[c] += cx*fc; p[c+1] += cy*fc; p[c+2] += cz*fc;
  p[d] += dx*fd; p[d+1] += dy*fd; p[d+2] += dz*fd;
  return lambda + change;
}
