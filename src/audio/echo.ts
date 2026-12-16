import { Vector3 } from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { clamp } from '../core/math';
import type { Landing, Strike } from './contactAcoustics';
import { kRate } from './voices';

const REACH = 12;
const MAX_DELAY = 0.075; // Round trip to a wall 12 m away, plus one render quantum.
const up = new Vector3(0, 1, 0);

function rayHit(): RayHit {
  return { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
}

/**
 * Two image sources. A ray finds a candidate plane. Mirror the contact in
 * that plane and intersect the listener-to-image line with it. Both legs
 * have to meet the actual surface there. This rejects a finite wall that
 * ends at a doorway as well as a return hidden behind a different wall.
 */
export class EchoPaths {
  readonly delay = [0, 0];
  readonly gain = [0, 0];
  readonly point = [new Vector3(), new Vector3()];
  cover = 0;
  send = 1;
  span = 0;
  private readonly site = new Vector3();
  private readonly listener = new Vector3();
  private readonly wall = rayHit();
  private readonly leg = rayHit();
  private readonly ray = new Vector3();
  private readonly image = new Vector3();
  private readonly bounce = new Vector3();
  private readonly saved = [0, 0];
  private blocked = 0;
  private measured = -Infinity;
  private last = -Infinity;
  private lastStrike = -Infinity;
  private density = 0;

  reset(): void {
    this.measured = this.last = this.lastStrike = -Infinity;
    this.density = 0;
  }

  private reaches(ctx: Ctx, origin: Vector3): boolean {
    const ray = this.ray.subVectors(this.bounce, origin);
    const length = ray.length();
    return length > 0.06
      && ctx.physics.raycastInto(origin, ray.multiplyScalar(1 / length), length + 0.03, CG.World, this.leg)
      && Math.abs(length - this.leg.distance) < 0.03
      && this.leg.surface === this.wall.surface && this.leg.normal.dot(this.wall.normal) > 0.98;
  }

  private survey(ctx: Ctx, at: Vector3, ear: Vector3): void {
    this.site.copy(at);
    this.listener.copy(ear);
    this.saved[0] = this.saved[1] = this.blocked = 0;
    if (!ctx.physics?.raycastInto) return;
    const ray = this.ray.subVectors(at, ear);
    const direct = ray.length();
    const h = this.wall;
    if (direct > 0.12 && ctx.physics.raycastInto(ear, ray.multiplyScalar(1 / direct), direct - 0.08, CG.World, h)) {
      this.blocked = h.surface === 'grate' ? 0.28 : h.surface === 'glass' ? 0.48 : 1;
    }
    // Start just above a resting piece, outside the floor collider.
    const p = this.site;
    p.y += 0.025;
    const r = Math.hypot(at.x - ear.x, at.z - ear.z);
    const x = r < 0.01 ? 0 : (at.x - ear.x) / r, z = r < 0.01 ? 1 : (at.z - ear.z) / r;
    for (let i = 0; i < 4; i++) {
      const dir = i === 0 ? up : i === 1 ? ray.set(x, 0, z)
        : i === 2 ? ray.set(z, 0, -x) : ray.set(-z, 0, x);
      if (!ctx.physics.raycastInto(p, dir, REACH, CG.World, h) || h.distance < 0.18
        || h.surface === 'dirt' || h.surface === 'flesh' || h.surface === 'lava') continue;
      const depth = -h.distance * h.normal.dot(dir);
      const listenerDepth = this.bounce.subVectors(ear, h.point).dot(h.normal);
      if (depth < 0.12 || listenerDepth < 0.06) continue;
      const image = this.image.copy(p).addScaledVector(h.normal, -2 * depth);
      const path = ear.distanceTo(image);
      const extra = path - direct;
      if (extra < 0.27) continue;
      const delay = Math.max(0.0015, extra / 343);
      const hard = h.surface === 'metal' || h.surface === 'armor' || h.surface === 'energy';
      const reflect = hard ? 0.5 : h.surface === 'grate' ? 0.25 : h.surface === 'glass' ? 0.42 : 0.36;
      const incidence = (depth + listenerDepth) / path;
      const gain = reflect * (0.58 + 0.42 * incidence) / (1 + 0.105 * extra);
      if (gain <= this.saved[1]) continue;
      this.bounce.lerpVectors(ear, image, listenerDepth / (listenerDepth + depth));
      if (!this.reaches(ctx, ear) || !this.reaches(ctx, p)) continue;
      // Two survey directions can find the same plane. A pair of different
      // walls at equal distances, on the other hand, can flank the listener.
      if (this.saved[0] && this.point[0].distanceToSquared(this.bounce) < 0.2 ** 2) continue;
      const slot = gain > this.saved[0] ? 0 : 1;
      if (slot === 0) {
        this.saved[1] = this.saved[0];
        this.delay[1] = this.delay[0];
        this.point[1].copy(this.point[0]);
      }
      this.saved[slot] = gain;
      this.delay[slot] = delay;
      this.point[slot].copy(this.bounce);
    }
    h.collider = this.leg.collider = null;
  }

  sample(ctx: Ctx, at: Vector3, ear: Vector3, layer: Strike | Landing, pressure: number): void {
    const now = ctx.time.realElapsed;
    const age = now - this.measured;
    const near = this.site.distanceToSquared(at) < 0.55 ** 2 && this.listener.distanceToSquared(ear) < 0.55 ** 2;
    // A missed survey is dry. Do not move a reflection or an obstruction
    // to a different contact while the ray budget is occupied.
    // A small piece off to one side can land a frame before an isolated
    // hit. Reserve one survey for that hit, never for repeats in a volley.
    const fresh = layer.kind === 'strike' && !layer.run && now - this.lastStrike > 0.32;
    if (layer.kind === 'strike') this.lastStrike = now;
    const valid = near || fresh || age >= 0.08;
    if ((fresh && !near) || (age >= 0.08 && (!near || age >= 0.18))) {
      this.survey(ctx, at, ear);
      this.measured = now;
    }
    this.cover = valid ? this.blocked : 0;
    // A volley and a shower of pieces compete for the same short tail.
    // Leave room for a new isolated landing as soon as the run lets up.
    const recent = this.density * clamp(1 - (now - this.last) / 0.32);
    this.density = Math.min(1.4, recent + (layer.kind === 'fragment' ? 0.38 : 0.64));
    this.last = now;
    const run = layer.kind === 'strike' ? layer.run : 0;
    const busy = clamp(Math.max(fresh ? 0 : recent, run, (pressure - 0.42) / 0.32));
    const weight = layer.kind === 'strike' ? 1 + 0.24 * layer.mass
      : layer.kind === 'body' ? 0.8 + 0.34 * layer.strength : 0.74;
    const scale = valid ? weight * (1 - 0.68 * busy) : 0;
    this.gain[0] = this.saved[0] * scale;
    this.gain[1] = this.saved[1] * scale * (1 - busy);
    this.span = (layer.kind === 'fragment' ? 0.067 : 0.102) * (1 - 0.59 * busy);
    const room = valid ? this.saved[0] + this.saved[1] : 0;
    this.send = (0.62 + 2.4 * Math.min(0.64, room)) * (1 - 0.74 * busy);
  }
}

interface Tap {
  gate: GainNode;
  delay: DelayNode;
  pan: PannerNode;
  input: GainNode | null;
  freeAt: number;
}

/** Four shared wall returns. Tap the voice after its fade and distance
 * attenuation but before its panner. No second source, voice or timer.
 * Each panner keeps the world point so a head turn moves the return too. */
export class ImpactEchoes {
  private readonly taps: Tap[] = [];

  constructor(private readonly ac: AudioContext, output: AudioNode) {
    const high = ac.createBiquadFilter(), low = ac.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 165;
    low.type = 'lowpass';
    low.frequency.value = 5400;
    high.connect(low);
    low.connect(output);
    for (let i = 0; i < 4; i++) {
      const gate = ac.createGain(), delay = ac.createDelay(MAX_DELAY), pan = ac.createPanner();
      gate.gain.value = 0;
      pan.distanceModel = 'linear';
      pan.rolloffFactor = 0;
      pan.panningModel = 'equalpower';
      kRate(delay.delayTime, pan.positionX, pan.positionY, pan.positionZ);
      gate.connect(delay);
      delay.connect(pan);
      pan.connect(high);
      this.taps.push({ gate, delay, pan, input: null, freeAt: 0 });
    }
  }

  /** The allocator can cut and immediately reuse a voice, even mid-attack. */
  detach(input: GainNode): void {
    for (const tap of this.taps) if (tap.input === input) {
      input.disconnect(tap.gate);
      tap.input = null;
    }
  }

  connect(input: GainNode, paths: EchoPaths, when: number, rate: number): void {
    const now = this.ac.currentTime;
    const span = Math.min(0.16, paths.span / Math.max(0.1, rate));
    let i = 0;
    for (const tap of this.taps) {
      if (i >= 2 || paths.gain[i] < 0.025) return;
      if (tap.freeAt > now) continue;
      tap.input?.disconnect(tap.gate);
      tap.input = input;
      const p = paths.point[i], gain = tap.gate.gain;
      tap.pan.positionX.value = p.x;
      tap.pan.positionY.value = p.y;
      tap.pan.positionZ.value = p.z;
      tap.delay.delayTime.value = paths.delay[i];
      gain.setValueAtTime(paths.gain[i], when);
      gain.setValueAtTime(paths.gain[i], when + span * 0.64);
      gain.linearRampToValueAtTime(0, when + span);
      // Leave the entire delay line silent before re-aiming it at another wall.
      tap.freeAt = when + span + MAX_DELAY + 0.008;
      input.connect(tap.gate);
      i++;
    }
  }
}
