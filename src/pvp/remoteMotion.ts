/** Animation clocks for a single replicated body. Everything here is cosmetic, in the player's yaw frame. */
import { MathUtils } from 'three';
import type { WeaponId } from '../core/gameplay';
import { WEAPONS } from '../weapons/data';
import { isMelee, MELEE, PUNCHES } from '../weapons/melee/data';
import { KICK } from '../weapons/melee/kickData';
import { PVP_WEAPON_STATS } from './balance';
import { PVP_PLAYER_FLAG as F, type PvpPlayerSnapshot } from './types';
import type { SampledPose } from './hitboxes';

const { clamp, smoothstep, lerp } = MathUtils;
export const FLASH_SEC = 0.06;
const TAU = 2 * Math.PI;
type Strike = NonNullable<PvpPlayerSnapshot['meleeKind']>;

export class RemoteMotion {
  private fresh = true;
  private wasAir = false;
  private fall = 0;
  private landingAge = 1;
  private landingStrength = 0;
  private previousFire = false;
  private lastSeq?: number;
  private lastEventTime = -Infinity;
  private nextShot = 0;
  private swingDuration = 1;
  private drawDuration = 1;
  private reloadAge = 0;

  weapon: WeaponId | null = null;
  phase = 0;
  gait = 0;
  lateral = 0;
  forward = 0;
  air = 0;
  rise = 0;
  wall = 0;
  landing = 0;
  slide = 0;
  crouch = 0;
  ads = 0;
  guard = 0;
  recoil = 0;
  leftRecoil = 0;
  leftShot = false;
  private nextLeft = false;
  flash = 0;
  reload = 0;
  reloadProgress = 0;
  shell = false;
  draw = 0;
  action: Strike | null = null;
  variant = 0;
  progress = 1;
  load = 0;
  drive = 0;
  follow = 0;
  kick = 0;
  chamber = 0;

  reset(): void {
    this.fresh = true;
    this.leftShot = this.nextLeft = false;
    this.leftRecoil = 0;
    this.wasAir = this.previousFire = false;
    this.lastEventTime = -Infinity;
    this.lastSeq = undefined;
    this.weapon = this.action = null;
    this.phase = this.fall = this.variant = this.nextShot = this.flash = this.recoil = this.draw = this.reloadAge = 0;
    this.progress = this.landingAge = 1;
  }

  private strike(kind: Strike): void {
    const id = this.weapon;
    if (kind !== 'kick' && (!id || !isMelee(id))) return;
    this.action = kind;
    this.progress = 0;
    this.variant = (this.variant + 1) % 6;
    if (kind === 'kick') this.swingDuration = KICK.duration;
    else if (id && isMelee(id)) {
      const def = MELEE[id];
      const light = def.chain[(this.variant + def.chain.length - 1) % def.chain.length];
      this.swingDuration = kind === 'light' ? Math.max(0.24, light.seconds)
        : kind === 'lunge' ? 0.39 : id === 'fists' ? PUNCHES.left.seconds : def.heavy?.seconds ?? (id === 'greatsword' ? 0.76 : 0.52);
    }
  }

  /** Returns true just on a gunshot. Accept an action only once, even across repeated snapshots or a small clock correction. */
  step(s: SampledPose, dt: number, stale: boolean, dual = false): boolean {
    const f = s.flags;
    const id = s.weaponId ?? null;
    const fresh = this.fresh;
    this.fresh = false;
    const blend = fresh ? 1 : 1 - Math.exp(-dt * 19);
    const quick = fresh ? 1 : 1 - Math.exp(-dt * 29);
    const air = !!(f & (F.airborne | F.jet | F.wallrunL | F.wallrunR));
    const slide = !!(f & F.slide);
    const speed = stale ? 0 : Math.hypot(s.vx, s.vz);
    const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
    // Keep some travel direction while decelerating. An abrupt stop should settle both boots, not reverse the step.
    if (speed > 0.05) {
      this.lateral = lerp(this.lateral, (s.vx * cs - s.vz * sn) / speed, blend);
      this.forward = lerp(this.forward, -(s.vx * sn + s.vz * cs) / speed, blend);
    }
    this.slide = lerp(this.slide, +slide, quick);
    this.crouch = lerp(this.crouch, !slide && f & F.crouch ? 1 : 0, quick);
    this.air = lerp(this.air, +air, quick);
    this.wall = lerp(this.wall, f & F.wallrunL ? -1 : f & F.wallrunR ? 1 : 0, blend);
    this.rise = lerp(this.rise, clamp(s.vy / 8, -1, 1), blend);
    this.gait = lerp(this.gait, !slide && (!air || Math.abs(this.wall) > 0.1) ? Math.min(speed / 3.5, 1) : 0, blend);
    // Short walking steps and a faster running cadence. Keep the clock moving through a slow strafe.
    const cadence = Math.min(3.1, 0.78 + 0.225 * speed) * Math.min(1, speed / 0.65);
    this.phase = (this.phase + dt * cadence * Math.min(1, this.gait * 6) * TAU) % TAU;
    if (air) this.fall = Math.max(this.fall, -s.vy);
    else if (this.wasAir) {
      this.landingAge = 0;
      this.landingStrength = clamp(this.fall * 0.095, 0.35, 1);
      this.fall = 0;
    }
    this.wasAir = air;
    this.landingAge += dt;
    this.landing = this.landingStrength * smoothstep(this.landingAge, 0, 0.055) * (1 - smoothstep(this.landingAge, 0.055, 0.28));

    const changed = this.weapon !== id;
    if (changed) {
      this.weapon = id;
      this.leftShot = this.nextLeft = false;
      this.leftRecoil = 0;
      this.draw = fresh ? 0 : 1;
      this.drawDuration = Math.max(0.15, id ? WEAPONS[id].drawTime : 0.18);
      this.reloadAge = this.ads = this.guard = this.reload = this.nextShot = this.recoil = this.flash = 0;
      this.action = null;
      this.progress = 1;
    }
    const blade = !!id && isMelee(id);
    const firing = !!(f & F.firing) && !stale;
    const reload = !!id && !!(f & F.reloading) && !blade;
    this.progress = Math.min(1, this.progress + dt / this.swingDuration);
    if (this.progress === 1) this.action = null;
    const sampleTime = s.actionTimeMs ?? 0;
    if (s.meleeSeq !== undefined && s.meleeKind && s.meleeSeq !== this.lastSeq && sampleTime > this.lastEventTime) {
      this.lastSeq = s.meleeSeq;
      this.lastEventTime = sampleTime;
      this.strike(s.meleeKind);
    } else if (blade && s.meleeSeq === undefined && firing && !this.previousFire) {
      // Older peers have only a firing edge. Holding that bit must never create a stream of fake swings.
      this.strike('light');
    }
    this.previousFire = firing;
    const u = this.progress;
    const kick = this.action === 'kick';
    const heavy = this.action === 'heavy';
    const apex = heavy ? 0.34 : 0.18;
    const hit = heavy ? 0.52 : 0.36;
    this.load = kick ? 0 : smoothstep(u, 0, apex) * (1 - smoothstep(u, apex, hit));
    this.drive = kick ? 0 : smoothstep(u, apex, hit) * (1 - smoothstep(u, hit + 0.07, 0.94));
    this.follow = kick ? 0 : smoothstep(u, hit, hit + 0.22) * (1 - smoothstep(u, hit + 0.22, 1));
    const t = u * KICK.duration;
    this.chamber = kick ? smoothstep(t, 0, KICK.chamberEnd) * (1 - smoothstep(t, KICK.liveEnd + 0.04, KICK.duration)) : 0;
    this.kick = kick ? smoothstep(t, KICK.chamberEnd, KICK.impactAt + 0.02) * (1 - smoothstep(t, KICK.liveEnd, KICK.duration - 0.045)) : 0;

    this.draw = this.action ? 0 : Math.max(s.holster ?? 0, this.draw - dt / this.drawDuration);
    this.guard = lerp(this.guard, f & F.blocking && !this.action ? 1 : 0, quick);
    this.ads = lerp(this.ads, f & F.ads && !blade && !reload && !kick ? 1 : 0, blend);
    this.reload = lerp(this.reload, +reload, blend);
    if (reload) {
      this.reloadAge += dt;
      const def = WEAPONS[id], tube = def.shellReload;
      this.shell = !!tube;
      this.reloadProgress = tube ? (Math.max(0, this.reloadAge - tube.start) / tube.perShell) % 1
        : Math.min(1, this.reloadAge / Math.max(0.2, def.reloadTime * 0.85));
    } else this.reloadAge = 0;

    this.flash = Math.max(0, this.flash - dt);
    const decay = Math.exp(-18 * dt);
    this.recoil *= decay;
    this.leftRecoil *= decay;
    if (!id || blade || kick || !firing || reload || f & F.blocking) {
      if (kick || blade) this.flash = 0;
      this.nextShot = 0;
      return false;
    }
    if (this.nextShot > 0) this.nextShot -= dt;
    if (this.nextShot > 0) return false;
    const rpm = (PVP_WEAPON_STATS as Partial<Record<WeaponId, { rpm: number }>>)[id]?.rpm ?? 600;
    const interval = Math.max(1 / 30, (dual ? 30 : 60) / rpm);
    this.nextShot = this.nextShot <= -interval ? interval : this.nextShot + interval;
    this.draw = 0;
    this.flash = FLASH_SEC;
    this.leftShot = dual && this.nextLeft;
    this.nextLeft = dual && !this.leftShot;
    const kickback = clamp(WEAPONS[id].recoil, 0.4, 1.25);
    if (this.leftShot) this.leftRecoil = Math.min(1.35, this.leftRecoil + kickback);
    else this.recoil = Math.min(1.35, this.recoil + kickback);
    return true;
  }
}
