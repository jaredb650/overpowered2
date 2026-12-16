import type { Vector3 } from 'three';
import { cap } from './volumeContact';
import type { VolumeState } from './volumeField';

/** Bit 7 of the unused seam field on an edge imprint. The repeat
 * count stays in the upper eighths of the same value. */
export const SWEEP_MARK = 128 / 2048;
export const SWEEP_RATE = 0.215;
export const SWEEP_LIMIT = 0.039;

/** Compression and drag start immediately. The opening impulse arrives
 * at each row as the blade travels past. A second load can bring a
 * pending release forward but cannot postpone or erase its momentum. */
export function charge(m: VolumeState, n: number, along: number, half: number, axis: Vector3, load: number): void {
  const u = Math.max(0, Math.min(1, 0.5 + 0.5 * along / Math.max(half, 1e-6)));
  const ticks = 1 + Math.round(120 * u * Math.min(SWEEP_LIMIT, SWEEP_RATE * half));
  const pending = m.release ??= new Float32Array(m.u.length);
  pending[n] += axis.x * load;
  pending[n + 1] += axis.y * load;
  pending[n + 2] += axis.z * load;
  pending[n + 3] = pending[n + 3] ? Math.min(pending[n + 3], ticks) : ticks;
  m.charged = true;
}

export function release(m: VolumeState, scale: number): void {
  const a = m.release!;
  m.charged = false;
  for (let n = 0; n < a.length; n += 4) {
    if (!a[n + 3]) continue;
    if (m.u[n + 3]) {
      if (--a[n + 3]) { m.charged = true; continue; }
      m.v[n] += a[n]; m.v[n + 1] += a[n + 1]; m.v[n + 2] += a[n + 2];
      cap(m.v, n, 0.009 * scale);
    }
    a.fill(0, n, n + 4);
  }
}
