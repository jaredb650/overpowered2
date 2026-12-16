import * as THREE from 'three';
import type { MuzzleKind, MuzzleSource } from '../../core/contracts';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';

const VAPOR = hot(0xbcc7d1, 0.9);
const STEP = 1 / 60;
const SLOTS = 12;

class Plume {
  source?: MuzzleSource;
  left = false;
  barrel = 0;
  weapon = '';
  readonly last = new THREE.Vector3();
  time = 0;
  next = 0;
  end = -Infinity;
  heat = 0;
  scale = 1;
  phase = 0;
}

/** Follow only the emitting tip. Already released smoke remains in world space through
 * recoil, turns and weapon swaps. Untracked shots leave a shorter curl at the shot origin. */
export class MuzzleSmoke {
  private readonly pool = Array.from({ length: SLOTS }, () => new Plume());
  private readonly point = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();

  fire(core: FxCore, at: THREE.Vector3, kind: MuzzleKind, source?: MuzzleSource, left = false, barrel = 0): void {
    if (kind === 'plasma' || kind === 'flame') return;
    const { ctx, now } = core;
    if (source && source === ctx.viewmodel && ctx.player.parked) source = undefined;
    if ((!source || source !== ctx.viewmodel) && at.distanceToSquared(ctx.render.camera.position) > 25 * 25) return;
    const weapon = source && source === ctx.viewmodel ? ctx.weapons.current : '';
    let slot: Plume | undefined;
    let oldest: Plume | undefined;
    for (const p of this.pool) {
      if (p.end > now && p.source === source && p.left === left && p.barrel === barrel && p.weapon === weapon
        && (source || p.last.distanceToSquared(at) < 0.09)) {
        slot = p;
        break;
      }
      // Nearby untracked effects cannot displace a player's active plume.
      if ((!p.weapon || p.end <= now || weapon) && (!oldest || p.end < oldest.end)) oldest = p;
    }
    if (!slot) {
      if (!oldest) return;
      slot = oldest;
      slot.source = source;
      slot.weapon = weapon;
      slot.left = left;
      slot.barrel = barrel;
      slot.time = now;
      slot.next = now + 0.035;
      slot.phase = now * 17 + barrel * 2 + (left ? 3 : 0);
      slot.heat = 0;
      slot.last.copy(at);
    }
    if (!source) slot.last.copy(at);
    slot.scale = kind === 'suppressed' ? 0.65 : kind === 'autocannon' || kind === 'rotary' || kind === 'hmg' ? 1.45 : 1;
    slot.heat = Math.min(1, slot.heat + 0.23);
    slot.end = now + (source ? 0.65 + slot.heat * 1.35 : 0.28 + slot.heat * 0.25);
  }

  update(core: FxCore): void {
    const { ctx, now } = core;
    for (const p of this.pool) {
      if (p.end === -Infinity) continue;
      if (now >= p.end || (p.weapon && (ctx.weapons.current !== p.weapon || !ctx.player.alive || ctx.player.parked))) {
        p.source = undefined;
        p.end = -Infinity;
        continue;
      }
      const dt = now - p.time;
      if (dt <= 0) continue;
      this.point.copy(p.last);
      if (p.source instanceof THREE.Object3D) p.source.getWorldPosition(this.point);
      else p.source?.muzzle(this.point, p.left, p.barrel);
      // A teleport or a long frame mustn't lay a streak across the map.
      if (this.point.distanceToSquared(p.last) > 0.8 || dt > 0.1) {
        p.last.copy(this.point);
        p.next = Math.max(p.next, now);
      }
      p.heat = Math.max(0, p.heat - dt * 0.48);
      const scale = p.scale * (0.92 + 0.36 * p.heat);
      while (p.next <= now) {
        const t = p.next;
        p.next += STEP;
        const a = this.sample.lerpVectors(p.last, this.point, (t - p.time) / dt);
        const phase = p.phase + t * 13.8;
        const fade = Math.min(1, (p.end - t) * 3.8);
        const alpha = fade * (0.208 + p.heat * 0.035) * (0.87 + 0.13 * Math.sin(phase * 1.8));
        core.puffs.begin(VAPOR, alpha, t, 1.15, 0.013 * scale, 0.076 * scale, 0.88, 0.24, 0.2, SmokeMode.Wisp)
          .add(a.x, a.y, a.z, 0.055 + 0.057 * Math.sin(phase), 0.425 + 0.028 * Math.sin(phase * 0.6),
            0.064 * Math.cos(phase * 0.91), 0.55, phase);
      }
      p.last.copy(this.point);
      p.time = now;
    }
  }

  clear(): void {
    for (const p of this.pool) {
      p.source = undefined;
      p.end = -Infinity;
    }
  }
}
