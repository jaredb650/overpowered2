/**
 * Per-vertex ambient occlusion, baked at load.
 *
 * The whole model is splatted into a coarse occupancy grid, including every moving part at its rest position.
 * Each vertex then marches a fixed set of hemisphere rays through the grid. It costs a few milliseconds per gun,
 * and it is what seats a screw into a plate and a magazine into a well instead of leaving them floating.
 */
import * as THREE from 'three';
import type { Layer, PartNode } from './mesher';

interface Item { layer: Layer; offset: THREE.Vector3; }

function gather(node: PartNode, offset: THREE.Vector3, out: Item[]): void {
  const hard = node.layers.get('hard');
  if (hard && hard.count > 0) out.push({ layer: hard, offset: offset.clone() });
  for (const c of node.children) gather(c, offset.clone().add(c.pivot), out);
}

const DIR_N = 14;
const DIR_X = new Float64Array(DIR_N);
const DIR_Y = new Float64Array(DIR_N);
const DIR_Z = new Float64Array(DIR_N);
{
  // Fibonacci hemisphere around +Z.
  for (let i = 0; i < DIR_N; i++) {
    const z = 0.12 + (0.88 * (i + 0.5)) / DIR_N;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.39996;
    DIR_X[i] = Math.cos(a) * r;
    DIR_Y[i] = Math.sin(a) * r;
    DIR_Z[i] = z;
  }
}

const R0 = 2.2, R1 = 3.6, R2 = 5.8, R3 = 9.5, R4 = 15;
const W0 = 1, W1 = 0.8, W2 = 0.6, W3 = 0.4, W4 = 0.25;
const WSUM_AVG = (W0 + W1 + W2 + W3 + W4) / 5;

export function bakeAo(root: PartNode, strength = 1.15): void {
  const items: Item[] = [];
  gather(root, new THREE.Vector3(), items);
  if (items.length === 0) return;

  let loX = Infinity, loY = Infinity, loZ = Infinity;
  let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
  for (const { layer, offset } of items) {
    const p = layer.p;
    const ox0 = offset.x, oy0 = offset.y, oz0 = offset.z;
    for (let i = 0, k = 0; i < layer.count; i++, k += 3) {
      const x = p[k]! + ox0;
      const y = p[k + 1]! + oy0;
      const z = p[k + 2]! + oz0;
      if (x < loX) loX = x; if (y < loY) loY = y; if (z < loZ) loZ = z;
      if (x > hiX) hiX = x; if (y > hiY) hiY = y; if (z > hiZ) hiZ = z;
    }
  }
  const sx = hiX - loX, sy = hiY - loY, sz = hiZ - loZ;
  const cell = Math.max(0.0028, Math.max(sx, sy, sz) / 220);
  const pad = 4;
  const nx = Math.ceil(sx / cell) + pad * 2;
  const ny = Math.ceil(sy / cell) + pad * 2;
  const nz = Math.ceil(sz / cell) + pad * 2;
  const nxy = nx * ny;
  const grid = new Uint8Array(nxy * nz);
  const ox = loX - pad * cell;
  const oy = loY - pad * cell;
  const oz = loZ - pad * cell;
  const inv = 1 / cell;

  for (const { layer, offset } of items) {
    const p = layer.p;
    const idx = layer.i;
    const offX = offset.x - ox, offY = offset.y - oy, offZ = offset.z - oz;
    for (let t = 0, len = idx.length; t < len; t += 3) {
      const a = idx[t]! * 3;
      const b = idx[t + 1]! * 3;
      const c = idx[t + 2]! * 3;
      const ax = (p[a]! + offX) * inv, ay = (p[a + 1]! + offY) * inv, az = (p[a + 2]! + offZ) * inv;
      const bx = (p[b]! + offX) * inv, by = (p[b + 1]! + offY) * inv, bz = (p[b + 2]! + offZ) * inv;
      const cx = (p[c]! + offX) * inv, cy = (p[c + 1]! + offY) * inv, cz = (p[c + 2]! + offZ) * inv;
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = cx - ax, acy = cy - ay, acz = cz - az;
      const bcx = cx - bx, bcy = cy - by, bcz = cz - bz;
      const longest2 = Math.max(
        abx * abx + aby * aby + abz * abz,
        acx * acx + acy * acy + acz * acz,
        bcx * bcx + bcy * bcy + bcz * bcz,
      );
      const steps = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(longest2) * 1.2)));
      const invSteps = 1 / steps;
      for (let i = 0; i <= steps; i++) {
        const u = i * invSteps;
        const maxJ = steps - i;
        for (let j = 0; j <= maxJ; j++) {
          const v = j * invSteps;
          const w = 1 - u - v;
          const gx = (ax * w + bx * u + cx * v) | 0;
          const gy = (ay * w + by * u + cy * v) | 0;
          const gz = (az * w + bz * u + cz * v) | 0;
          grid[gz * nxy + gy * nx + gx] = 1;
        }
      }
    }
  }

  const occScale = strength / (DIR_N * WSUM_AVG * 0.55);
  for (const { layer, offset } of items) {
    const p = layer.p;
    const n = layer.n;
    const aOut = layer.a;
    const offX = offset.x - ox, offY = offset.y - oy, offZ = offset.z - oz;
    for (let i = 0, k = 0; i < layer.count; i++, k += 3) {
      const gpx = (p[k]! + offX) * inv;
      const gpy = (p[k + 1]! + offY) * inv;
      const gpz = (p[k + 2]! + offZ) * inv;
      const wx = n[k]!;
      const wy = n[k + 1]!;
      const wz = n[k + 2]!;
      // Tangent basis around the normal.
      let ux0: number, uy0: number, uz0: number;
      if (Math.abs(wz) < 0.9) {
        ux0 = -wy; uy0 = wx; uz0 = 0;
      } else {
        ux0 = 0; uy0 = -wz; uz0 = wy;
      }
      const uLen = Math.sqrt(ux0 * ux0 + uy0 * uy0 + uz0 * uz0);
      const ul = 1 / (uLen || 1);
      const ux = ux0 * ul, uy = uy0 * ul, uz = uz0 * ul;
      const vx = wy * uz - wz * uy;
      const vy = wz * ux - wx * uz;
      const vz = wx * uy - wy * ux;
      let occ = 0;
      for (let di = 0; di < DIR_N; di++) {
        const d0 = DIR_X[di]!, d1 = DIR_Y[di]!, d2 = DIR_Z[di]!;
        const dx = ux * d0 + vx * d1 + wx * d2;
        const dy = uy * d0 + vy * d1 + wy * d2;
        const dz = uz * d0 + vz * d1 + wz * d2;
        let hit = 0;
        let gx = (gpx + dx * R0) | 0, gy = (gpy + dy * R0) | 0, gz = (gpz + dz * R0) | 0;
        if (gx >= 0 && gy >= 0 && gz >= 0 && gx < nx && gy < ny && gz < nz) {
          if (grid[gz * nxy + gy * nx + gx]) {
            hit = W0;
          } else {
            gx = (gpx + dx * R1) | 0; gy = (gpy + dy * R1) | 0; gz = (gpz + dz * R1) | 0;
            if (gx >= 0 && gy >= 0 && gz >= 0 && gx < nx && gy < ny && gz < nz) {
              if (grid[gz * nxy + gy * nx + gx]) {
                hit = W1;
              } else {
                gx = (gpx + dx * R2) | 0; gy = (gpy + dy * R2) | 0; gz = (gpz + dz * R2) | 0;
                if (gx >= 0 && gy >= 0 && gz >= 0 && gx < nx && gy < ny && gz < nz) {
                  if (grid[gz * nxy + gy * nx + gx]) {
                    hit = W2;
                  } else {
                    gx = (gpx + dx * R3) | 0; gy = (gpy + dy * R3) | 0; gz = (gpz + dz * R3) | 0;
                    if (gx >= 0 && gy >= 0 && gz >= 0 && gx < nx && gy < ny && gz < nz) {
                      if (grid[gz * nxy + gy * nx + gx]) {
                        hit = W3;
                      } else {
                        gx = (gpx + dx * R4) | 0; gy = (gpy + dy * R4) | 0; gz = (gpz + dz * R4) | 0;
                        if (gx >= 0 && gy >= 0 && gz >= 0 && gx < nx && gy < ny && gz < nz && grid[gz * nxy + gy * nx + gx]) {
                          hit = W4;
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
        occ += hit * d2;
      }
      const ao = 1 - occ * occScale;
      aOut[i * 4 + 3] = ao <= 0 ? 0 : Math.round(ao * 255);
    }
  }
}
