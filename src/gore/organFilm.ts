import { Quaternion, Vector3 } from 'three';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { smoothstep } from '../core/math';
import type { FxCore } from '../fx/core';
import { sizeOf, type Collider } from '../fx/liquidFlight';
import type { SheetRunoff } from '../fx/runoff';
import type { OrganPress, PressedPiece } from './organSqueeze';
import { wetFields } from './wetBindings';

const floor = new Vector3(), tip = new Vector3(), span = new Vector3(), up = new Vector3();
const side = new Vector3(), a = new Vector3(), b = new Vector3(), q = new Quaternion();
const PAIRS = 12;

class Bridge {
  readonly local = new Vector3();
  readonly foot = new Vector3();
  readonly half = new Vector3();
  readonly slip = new Vector3();
  support: Collider | null = null;
  piece: PressedPiece | null = null;
  generation = 0;
  ink = 0;
  start = 0;
  reach = 0;
  strain = 0;
  broke = -1;

  /** Reconstruct both ends of the contact, including a rolling piece and
   * the squash in the chunk's instance matrix. Stretch only thins the
   * bridge. Closing the gap again cannot repair a broken thread. */
  draw(core: FxCore, now: number, eye: Vector3, pairs: number): number {
    const c = this.support, p = this.piece, age = now - this.start;
    if (age >= 0.21 || !p?.alive || p.generation !== this.generation || p.dry ||
        !c?.isValid() || !c.isEnabled() || c.isSensor() || !c.halfExtents(a) || !a.equals(this.half)) return -1;
    c.translation(a);
    c.rotation(q);
    floor.copy(this.foot).applyQuaternion(q).add(a);
    up.set(0, 1, 0).applyQuaternion(q);
    if (up.y < 0.6 || eye.distanceToSquared(floor) > 64) return -1;
    floor.addScaledVector(up, 0.004);
    tip.copy(this.local).applyQuaternion(p.q);
    const wide = 1 / Math.sqrt(Math.max(0.3, 1 - p.wob));
    tip.set(tip.x * wide, tip.y * (1 - p.wob) - Math.max(0, p.wob) * p.bulk * 0.5, tip.z * wide).add(p.p);
    const length = span.subVectors(tip, floor).length();
    const gap = span.dot(up);
    if (length >= this.reach * 1.4 || gap < -p.size) return -1;
    this.strain = Math.max(this.strain, length / this.reach, age / 0.21);
    const thin = smoothstep(0.31, 0.78, this.strain);
    if (this.strain >= 0.78 && this.broke < 0) this.broke = now;
    const recoil = this.broke < 0 ? 0 : smoothstep(0, 0.046, now - this.broke);
    if (recoil >= 1) return -1;
    if (pairs < PAIRS || length < 0.012 || gap < 0.004) return 0;
    side.subVectors(eye, floor).cross(span);
    if (side.lengthSq() < 1e-8) return 0;
    side.normalize();
    const radius = Math.min(0.019, 0.009 * Math.sqrt(this.ink / length));
    // The centre retains a little of the initial outward motion. As the
    // neck opens, each end gathers back onto its own moving surface.
    const drift = age * Math.exp(-20 * age) * (1 - recoil);
    for (let i = 0; i < PAIRS; i++) {
      const upper = i >= PAIRS / 2;
      const u = (upper ? PAIRS - 1 - i : i) / (PAIRS / 2 - 1);
      const t = upper ? 1 - u * 0.5 * (1 - recoil) : u * 0.5 * (1 - recoil);
      const bulge = (1 - u) ** 2, free = 4 * t * (1 - t);
      const bead = smoothstep(0.51, 0.81, u) * (1 - smoothstep(0.81, 1, u));
      const width = radius * (0.80 * (1 - thin) + bulge * (0.92 + 0.68 * thin) +
        (0.35 * thin + 0.53 * recoil) * bead + recoil * 0.32);
      const sag = Math.min(gap * t, free * (0.004 + 0.12 * length));
      a.copy(floor).addScaledVector(span, t).addScaledVector(up, -sag).addScaledVector(this.slip, free * drift);
      b.copy(a).addScaledVector(side, width);
      a.addScaledVector(side, -width);
      const end = recoil > 0 && u === 1;
      core.bloodHose.filmPair(a, b, side, !i || i === PAIRS / 2, t, -1, width,
        upper && end ? 0 : i, !upper && end ? 0 : PAIRS - 1 - i);
    }
    return PAIRS;
  }

  clear(): void {
    this.support = this.piece = null;
    this.ink = 0;
  }
}

/** The mobile lobe travels in a real flow slot. A smaller part adheres
 * to the two surfaces, then stays behind as non-transferable residue. */
export class OrganFilm {
  private readonly bridges = [new Bridge(), new Bridge()];
  readonly stats = { started: 0, uptake: 0, expressed: 0, live: 0 };
  constructor(private readonly core: FxCore, private readonly runoff: SheetRunoff) {}

  press(piece: PressedPiece, hit: OrganPress): boolean {
    const { point, normal, support, jet, ink } = hit;
    const { ctx, bloodNow: now } = this.core;
    const { flow, pools, stock } = this.runoff;
    const bridge = this.bridges.find(slot => !slot.piece);
    if (!bridge || flow.stats.live >= 4) return false;
    // Already measured liquid under the foot can be displaced too. The
    // dose belongs to the actual wet cell on this same box top. Debit
    // only after the shared flow slot and its support probe are granted.
    const wet = Gore6.transfer && DevFlags.wetTransfer ? wetFields.get(ctx.physics) : null;
    const film = wet?.find(0, point, normal, support);
    const dose = film?.dose;
    const take = dose && pools.owns(dose) && film.support?.collider === support
      ? Math.min(ink * 0.45, 0.24, dose.remaining * 0.65) : 0;
    const held = Gore4.parting && DevFlags.wetStrings ? (ink + take) * 0.21 : 0;
    const mobile = ink + take - held;
    const seed = Math.abs(point.x * 3.1 + point.z * 17 + point.y + now * 2.8) % 1;
    if (!flow.feed(now, point, normal, jet, sizeOf(mobile), seed, support, false, mobile, 0, now + 3.2)) return false;
    if (dose && take) {
      const before = dose.remaining;
      dose.remaining -= take;
      stock.picked -= before - dose.remaining;
    }
    stock.issued += ink;
    this.stats.uptake += take;
    this.stats.expressed += ink;
    this.stats.started++;
    if (held > 0) {
      bridge.support = support;
      bridge.foot.copy(hit.foot);
      support.halfExtents(bridge.half);
      bridge.piece = piece;
      bridge.generation = piece.generation;
      // Keep the pin inside the fitted ellipsoid when only a corner
      // of the rigid box struck. The footprint still follows that corner.
      const r = hit.root;
      const distance = Math.hypot(r.x / piece.hx, r.y / piece.hy, r.z / piece.hz);
      bridge.local.copy(r).multiplyScalar(Math.min(0.88, 0.96 / distance));
      bridge.start = now;
      bridge.strain = 0;
      bridge.broke = -1;
      bridge.slip.copy(jet).multiplyScalar(0.42);
      bridge.reach = 0.18 + 0.16 * Math.sqrt(ink);
      bridge.ink = held;
      this.stats.live++;
    }
    return true;
  }

  sync(now: number, eye: Vector3, pairs: number, enabled: boolean): number {
    for (const bridge of this.bridges) {
      if (!bridge.piece) continue;
      const used = enabled ? bridge.draw(this.core, now, eye, pairs) : -1;
      if (used >= 0) pairs -= used;
      else {
        this.runoff.stock.residue += bridge.ink;
        bridge.clear();
        this.stats.live--;
      }
    }
    return pairs;
  }

  get ink(): number { return this.bridges[0]!.ink + this.bridges[1]!.ink; }

  clear(): void {
    for (const bridge of this.bridges) bridge.clear();
    this.stats.started = this.stats.uptake = this.stats.expressed = this.stats.live = 0;
  }
}
