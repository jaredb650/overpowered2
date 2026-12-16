/** A short strand between wet surfaces as a hand lets go. Uses spare
 * points in the existing stream batch. There is no collision or emitter. */
import { Vector3 } from 'three';
import type { CharacterInstance } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { BLOOD_STRIDE } from '../fx/layers/hose';

const SNAP = 0.212;
const RECOIL = 0.078;
const FALL = 0.215;

class Contact {
  char: CharacterInstance | null = null;
  body = 0;
  hand = 0;
  touched = 0;
  released = -1;
  broken = -1;
  shed = false;
  readonly onBody = new Vector3();
  readonly onHand = new Vector3();
  readonly drop = new Vector3();
  readonly drift = new Vector3();
}

// Same point format as PourField. A negative last value is the exact
// diameter, the break bit starts a separate strip in the shared mesh.
function point(out: Float32Array, n: number, p: Vector3, serial: number, start: number, width: number): void {
  const i = n * BLOOD_STRIDE;
  out[i] = p.x;
  out[i + 1] = p.y;
  out[i + 2] = p.z;
  // -3 distinguishes a fine contact thread from a stream or bead.
  out[i + 3] = -3;
  out[i + 4] = serial;
  out[i + 5] = start;
  out[i + 6] = -width;
}

export class WetStrings {
  release?: (point: Vector3, velocity: Vector3) => boolean;
  private readonly contacts = Array.from({ length: 4 }, () => new Contact());
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly p = new Vector3();

  touch(char: CharacterInstance, body: number, onBody: Vector3, hand: number, onHand: Vector3, now: number): void {
    let slot: Contact | undefined;
    for (const s of this.contacts) {
      if (s.char === char) { slot = s; break; }
      if (!s.char) slot = s;
    }
    if (!slot) return;
    slot.char = char;
    slot.body = body;
    slot.hand = hand;
    slot.onBody.copy(onBody);
    slot.onHand.copy(onHand);
    slot.touched = now;
    slot.released = slot.broken = -1;
    slot.shed = false;
  }

  forget(char: CharacterInstance, mask?: Uint8Array): void {
    for (const s of this.contacts) if (s.char === char && (!mask || mask[s.body] || mask[s.hand])) s.char = null;
  }

  clear(): void {
    for (const s of this.contacts) s.char = null;
  }

  append(out: Float32Array, count: number, limit: number, now: number): number {
    const { a, b, p } = this;
    for (const s of this.contacts) {
      const char = s.char;
      if (!char) continue;
      const body = char.bones[s.body], hand = char.bones[s.hand];
      if (!DevFlags.wetStrings || !DevFlags.handTransfer || !body || !hand || !char.root.parent || !char.root.visible ||
          !char.anim || now - s.touched > 4) { s.char = null; continue; }
      if (char.anim.woundHand === s.hand && s.released < 0) continue;
      if (char.anim.leavingWound !== s.hand) { s.char = null; continue; }
      if (s.released < 0) s.released = now;
      a.copy(s.onBody).applyMatrix4(body.matrixWorld);
      b.copy(s.onHand).applyMatrix4(hand.matrixWorld);
      const gap = a.distanceTo(b);
      if (s.broken < 0) {
        if (gap > 0.38) { s.char = null; continue; }
        if (gap < 0.021) continue;
        const pull = Math.min(1, gap / SNAP);
        const sag = 0.005 + 0.036 * pull * pull;
        if (gap < SNAP && now - s.released < 0.15) {
          if (count + 7 > limit) continue;
          // A small belly sags under gravity. The narrow waist thins
          // during the pull while the two menisci stay on the surfaces.
          for (let i = 0; i <= 6; i++) {
            const u = i / 6, waist = 4 * u * (1 - u);
            p.lerpVectors(a, b, u);
            p.y -= sag * waist * (0.78 + 0.44 * u);
            const width = 0.0067 - 0.0049 * waist - 0.0013 * pull + (i === 3 ? 0.0047 : 0);
            point(out, count++, p, 11 + u, i === 0 ? 1 : 0, width);
          }
          continue;
        }
        s.broken = now;
        s.drop.lerpVectors(a, b, 0.5);
        s.drop.y -= sag;
        s.drift.subVectors(b, a).multiplyScalar(1.6);
        s.shed = !!(DevFlags.shedDrops && this.release?.(s.drop, s.drift));
      }
      const t = now - s.broken;
      if (t >= FALL) { s.char = null; continue; }
      if (t < RECOIL && count + 8 <= limit) {
        for (let i = 0; i < 2; i++) {
          const base = i === 0 ? a : b;
          const k = 1 - t / (i === 0 ? RECOIL : RECOIL * 0.74);
          if (k < 0.08) continue;
          point(out, count++, base, 12, 1, 0.0048);
          p.lerpVectors(base, s.drop, 0.29 * k * k);
          p.y -= 0.022 * k;
          point(out, count++, p, 12.35, 0, 0.0014);
          p.lerpVectors(base, s.drop, 0.6 * k * k);
          p.y -= 0.029 * k;
          point(out, count++, p, 12.6, 0, 0.0045 + 0.0012 * k);
        }
      }
      if (s.shed || count + 2 > limit) continue;
      p.copy(s.drop).addScaledVector(s.drift, t);
      p.y -= 4.905 * t * t;
      const diameter = 0.009 * Math.min(1, (FALL - t) / 0.05);
      point(out, count++, p, 14, 1, diameter);
      p.y += diameter * 0.8 + 0.057 * t;
      point(out, count++, p, 14.5, 0, diameter * 0.56);
    }
    return count;
  }
}
