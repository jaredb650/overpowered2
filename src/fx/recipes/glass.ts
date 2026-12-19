import * as THREE from 'three';
import type { GlassRegion } from '../../core/contracts';
import { clamp, rand } from '../../core/math';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { CHIP } from '../palette';

const SHADE = hot(0x6899b9, 0.85);
const GLINT = hot(0xbfeaff, 5);
const u = new THREE.Vector3(), v = new THREE.Vector3(), normal = new THREE.Vector3();
const hit = new THREE.Vector3(), pos = new THREE.Vector3(), vel = new THREE.Vector3(), spin = new THREE.Vector3();
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();

/** Project a contact or blast onto the thin axis of the actual pane, including pitched skylights. */
export function glassBreak(core: FxCore, center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3, impact = center, region?: GlassRegion): void {
  const axis = half.x < half.y && half.x < half.z ? 0 : half.y < half.z ? 1 : 2;
  const i = (axis + 1) % 3, j = (axis + 2) % 3;
  const w = half.getComponent(i), h = half.getComponent(j);
  if (w <= 0 || h <= 0) return;
  const plug = region && !region.frame;
  const count = core.takeGlassShards(plug ? 12 : Math.min(44, Math.ceil(12 + 24 * w * h)));
  if (!count) return;
  u.setScalar(0).setComponent(i, 1).applyQuaternion(rotation);
  v.setScalar(0).setComponent(j, 1).applyQuaternion(rotation);
  normal.setScalar(0).setComponent(axis, 1).applyQuaternion(rotation);
  hit.subVectors(impact, center);
  const x = clamp(hit.dot(u), -w, w), y = clamp(hit.dot(v), -h, h);
  const side = hit.dot(normal);
  // The entry face gives the through direction. A scripted break at the centre can fall either way.
  if (side > 0 || (side === 0 && Math.random() < 0.5)) normal.negate();
  hit.copy(center).addScaledVector(u, x).addScaledVector(v, y);
  // Probe below skylights so a stale nav sample cannot catch glass in midair.
  const floor = core.floorAt(center.x, center.y - (Math.abs(normal.y) > 0.9 ? half.getComponent(axis) + 0.3 : 0), center.z);
  const blast = Math.abs(side) > half.getComponent(axis) + 0.1;
  const falling = fracture(core, w, h, x, y, floor, blast, Math.floor(count / 10), region);

  // A tight cone of splinters punches out first. Fine chips from the edges follow the larger faces.
  const pieces = core.chips.begin('shard', CHIP.glass, core.birth, 1.1, -19, floor, 0.26, 0.61, 0.45);
  for (let k = 0; k < count - falling; k++) {
    const jet = plug || k % 3 === 1;
    const px = jet ? clamp(x + rand(-0.09, 0.09), -w, w) : (2 * (k + Math.random()) / (count - falling) - 1) * w;
    const py = jet ? clamp(y + rand(-0.09, 0.09), -h, h) : (2 * ((k * 0.618034 + Math.random() * 0.22) % 1) - 1) * h;
    pos.copy(center).addScaledVector(u, px).addScaledVector(v, py);
    const speed = jet ? rand(4, 10) : rand(0.6, 4);
    vel.subVectors(pos, hit).normalize().multiplyScalar(rand(0.3, jet ? 3.5 : 1.7))
      .addScaledVector(normal, k % 5 ? speed : -speed * 0.55);
    pieces.setColor(k % 3 ? CHIP.glass : SHADE);
    pieces.setLife(rand(0.68, 1.36));
    pieces.add(pos.x, pos.y, pos.z, vel.x, vel.y + rand(0, 1.65), vel.z, rand(0.011, jet ? 0.029 : 0.048),
      rand(-15, 15), rand(-16, 16), rand(-11, 11));
    if (k % 9 === 0) core.flashes.star(pos.x, pos.y, pos.z, GLINT, 0.12, core.now + rand(0, 0.065), 0.055, 4, 0.2, 0.62, 0.45, 6);
  }
}

// Fan out to successive points on the perimeter, including every corner. Cut each wedge across
// both rays at increasing intervals. Independent cuts give T junctions and narrow slivers near the hit.
// All vectors here are offsets from the hit, in world axes.
function fracture(core: FxCore, w: number, h: number, x: number, y: number, floor: number, blast: boolean, maxLandings: number, region?: GlassRegion): number {
  let landings = 0;
  function release(p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s = p, rim = false): void {
    pos.copy(p).add(q).add(r);
    if (s !== p) pos.add(s);
    pos.multiplyScalar(s === p ? 1 / 3 : 0.25);
    const distance = pos.length();
    const force = 1 / (1 + 2.4 * distance);
    const delay = Math.min(0.095, distance * rand(0.026, 0.05)) + (rim && Math.random() < 0.32 ? rand(0.035, 0.14) : 0);
    const speed = (blast ? 2.6 : 0.6) + force * 8;
    vel.copy(pos).normalize().multiplyScalar(rand(0.25, 0.9) * speed)
      .addScaledVector(normal, speed * (Math.random() < 0.19 ? rand(-0.7, -0.2) : rand(0.45, 1.4)));
    vel.y += rand(-0.32, 0.94);
    spin.copy(u).multiplyScalar(rand(-1, 1)).addScaledVector(v, rand(-1, 1)).addScaledVector(normal, rand(-0.45, 0.45))
      .normalize().multiplyScalar(rand(4, 12) + force * 15);
    a.subVectors(p, pos);
    b.subVectors(q, pos);
    c.subVectors(r, pos);
    d.subVectors(s, pos);
    pos.add(hit);
    const life = rand(0.59, 0.96);
    core.glass.add(core.birth, delay + life, floor, delay, pos, vel, spin, a, b, c, s === p ? a : d);

    // A few large pieces burst again at first contact. Spend part of the existing chip allowance
    // and schedule on the same world clock, with the same 17 m/s² gravity as the faces.
    if (!rim || landings >= maxLandings || pos.y <= floor || pos.y - floor > 10) return;
    const t = (vel.y + Math.sqrt(vel.y * vel.y + 34 * (pos.y - floor))) / 17;
    if (t > life * 0.88 || Math.random() > 0.36) return;
    landings++;
    const chips = core.chips.begin('shard', CHIP.glass, core.birth + delay + t, 0.46, -19, floor, 0.28, 0.58, 0.35);
    for (let k = 0; k < 3; k++) {
      chips.add(pos.x + vel.x * t, floor + 0.008, pos.z + vel.z * t,
        vel.x * 0.38 + rand(-1.6, 1.6), rand(0.65, 2), vel.z * 0.38 + rand(-1.6, 1.6),
        rand(0.013, 0.034), rand(-21, 21), rand(-21, 21), rand(-21, 21));
    }
  }

  function wedge(hasHole: boolean): void {
    const cuts = clamp(Math.ceil((left.length() + right.length()) * 1.18), 2, 5);
    innerL.copy(startLeft);
    innerR.copy(startRight);
    for (let m = 1; m <= cuts; m++) {
      const rim = m === cuts;
      if (rim) {
        outerL.copy(left);
        outerR.copy(right);
      } else {
        outerL.copy(startLeft).lerp(left, ((m + rand(-0.38, 0.38)) / cuts) ** 1.45);
        outerR.copy(startRight).lerp(right, ((m + rand(-0.38, 0.38)) / cuts) ** 1.45);
      }
      if (m === 1 && !hasHole) release(innerL, outerL, outerR);
      else if (Math.random() < 0.32) {
        release(innerL, outerL, outerR, innerL, rim);
        release(innerL, outerR, innerR, innerL, rim);
      } else release(innerL, outerL, outerR, innerR, rim);
      innerL.copy(outerL);
      innerR.copy(outerR);
    }
  }

  function edge(x0: number, y0: number, dx: number, dy: number): void {
    if (Math.abs(x0 * dy - y0 * dx) < 1e-6) return;
    const rays = clamp(Math.ceil(Math.hypot(dx, dy) * 1.8), 2, 6);
    left.copy(u).multiplyScalar(x0).addScaledVector(v, y0);
    for (let k = 1; k <= rays; k++) {
      const f = k === rays ? 1 : (k + rand(-0.36, 0.36)) / rays;
      right.copy(u).multiplyScalar(x0 + dx * f).addScaledVector(v, y0 + dy * f);
      wedge(false);
      left.copy(right);
    }
  }
  if (region) {
    // Work relative to the current impact, even if the first hole is on the opposite side.
    const relative = (p: THREE.Vector2, out: THREE.Vector3) => out.copy(u).multiplyScalar(p.x - x).addScaledVector(v, p.y - y);
    const { rim, frame } = region;
    for (let k = 0; k < rim.length; k++) {
      const next = (k + 1) % rim.length;
      relative(rim[k]!, startLeft);
      relative(rim[next]!, startRight);
      if (frame) {
        relative(frame[k]!, left);
        relative(frame[next]!, right);
        wedge(true);
      } else {
        innerL.setScalar(0);
        release(innerL, startLeft, startRight);
      }
    }
    return landings * 3;
  }
  startLeft.setScalar(0);
  startRight.setScalar(0);
  edge(-w - x, -h - y, 2 * w, 0);
  edge(w - x, -h - y, 0, 2 * h);
  edge(w - x, h - y, -2 * w, 0);
  edge(-w - x, h - y, 0, -2 * h);
  return landings * 3;
}

const left = new THREE.Vector3(), right = new THREE.Vector3();
const startLeft = new THREE.Vector3(), startRight = new THREE.Vector3();
const innerL = new THREE.Vector3(), innerR = new THREE.Vector3();
const outerL = new THREE.Vector3(), outerR = new THREE.Vector3();
