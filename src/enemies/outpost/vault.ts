/**
 * Over it instead of round it (docs/proposals/soldier-ai-2.md section 4, "vault for all"). A man running somewhere in a hurry who meets a
 * waist-high desk, barrier or wall puts a hand on it and goes over, if that saves him a detour and there is room to land. The motion and
 * the check for room are the Advisors' (elite/adv); this is an ordinary soldier's use of them, and a guest sees it by the same message.
 *
 * Never through a player's room in Overtime before the squad may enter it, never by a man with a wound that would stop him, a shield, or
 * the big gun. Host only.
 */
import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { MoveClip, MoveOpts } from '../../characters/animation/moveClip';
import { finishAttack, type Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import { VAULT_CLIP } from './elite/adv/clips';
import { pathWorld } from './elite/adv/moves';
import { VAULT } from './elite/adv/numbers';
import { findVault, newVault, type PathWorld, type Vault } from './elite/adv/path';
import type { Outpost } from './index';
import { pose, soldierOf, type Soldier } from './soldier';

export const OVER = {
  /** Seconds between looks at one man, and between his vaults. */
  look: 0.22,
  rest: 4,
  /** Metres the way round has to be longer than the way over. */
  saves: 2.5,
  /** Checks for room in one frame, on the whole field. */
  perFrame: 2,
} as const;

/** One man going over something. */
export interface Vaulting {
  t: number;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly aim: THREE.Vector3;
  readonly hand: THREE.Vector3;
  readonly yaw: number;
  readonly height: number;
  landed: boolean;
}

interface Animated {
  playMove?(clip: MoveClip, opts?: MoveOpts): void;
  endMove?(seconds?: number): void;
  resetFeet?(): void;
  cancelReload?(): void;
}
const animOf = (e: Enemy): Animated => e.char.anim as unknown as Animated;

const _dir = new THREE.Vector3();

export class Vaults {
  readonly stats = { vaults: 0, cutShort: 0 };
  private path: PathWorld | null = null;
  private readonly found: Vault = newVault();
  private readonly on: Soldier[] = [];

  constructor(private readonly o: Outpost) {}

  reset(): void {
    for (const s of [...this.on]) this.stop(s, true);
    this.stats.vaults = this.stats.cutShort = 0;
  }

  update(now: number): void {
    // Shot, bowled over or killed on the way: he comes down where he is.
    for (let i = this.on.length - 1; i >= 0; i--) {
      const s = this.on[i]!;
      const e = s.e;
      if (!e.alive || e.downed || s.downed || !s.fighting || e.stagger > 0.2 || soldierOf(e) !== s) this.stop(s, true);
    }
    let left: number = OVER.perFrame;
    for (const s of this.o.soldiers) {
      if (left <= 0) return;
      if (now < s.vaultAt || !this.able(s)) continue;
      s.vaultAt = now + OVER.look;
      if (!this.worthIt(s)) continue;
      left--;
      this.path ??= pathWorld(this.o.w.ctx);
      if (!findVault(this.path, s.e.position, _dir, this.found)) continue;
      this.start(s, now);
    }
  }

  private able(s: Soldier): boolean {
    const e = s.e;
    return s.task === 'move' && s.fighting && !s.elite && !s.vaulting && !s.backing && !s.silent && s.urgency === 2 && s.route.count > 0 && !s.route.done && !s.patient && !s.errand && !s.charging && s.state !== 'panicked'
      && s.role !== 'shield' && !s.def.base && s.reloadUntil <= 0 && !s.throwKind && !e.attack && !e.pinned && !e.airborne && !e.downed && e.stagger <= 0 && e.burning <= 0 && e.maim.legs === 2 && e.maim.arms === 2
      && !s.injuries.concussed(this.o.w.now) && s.injuries.condition !== 'mortal' && !s.injuries.breathless && !this.o.isStealthMode && !this.o.overtimeActive && !this.o.nerve.busy(s);
  }

  /** Straight at where he is going, is there less far to go than by the way he is walking? Writes the way into `_dir`. */
  private worthIt(s: Soldier): boolean {
    const p = s.e.position;
    const dx = s.dest.x - p.x, dz = s.dest.z - p.z;
    const straight = Math.hypot(dx, dz);
    if (straight < 2.6 || straight > 45 || Math.abs(s.dest.y - p.y) > 1) return false;
    let walk = 0;
    let x = p.x, z = p.z;
    const { route } = s;
    for (let i = route.next; i < route.count; i++) {
      walk += Math.hypot(route.x[i]! - x, route.z[i]! - z);
      x = route.x[i]!;
      z = route.z[i]!;
    }
    if (walk < straight + OVER.saves) return false;
    _dir.set(dx / straight, 0, dz / straight);
    // Something is close in front of him that way, and low: the cheap look before the dear one.
    return true;
  }

  start(s: Soldier, now = this.o.w.now, v: Vault = this.found): void {
    const e = s.e;
    const { w } = this.o;
    if (e.attack) finishAttack(e, w, true);
    if (e.physical) {
      w.ctx.gore.giveBack?.(e.char);
      e.physical = false;
      e.bodyStrength = 1;
    }
    const yaw = Math.atan2(v.land.x - e.position.x, v.land.z - e.position.z);
    const move: Vaulting = { t: 0, from: e.position.clone(), to: v.land.clone(), aim: s.squad.threat.clone(), hand: v.hand.clone(), yaw, height: v.height, landed: false };
    s.vaulting = move;
    s.vaultAt = now + OVER.rest + rand(0, 1.5);
    this.on.push(s);
    this.stats.vaults++;
    pose(e, 'stand');
    e.pinned = true;
    e.mode = 'hold';
    e.face = 'lock';
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.attackReadyAt = Math.max(e.attackReadyAt, now + VAULT.seconds);
    e.yaw = yaw;
    animOf(e).cancelReload?.();
    animOf(e).playMove?.(VAULT_CLIP, { target: move.aim, anchors: { hand: move.hand, neck: move.hand }, lift: v.height });
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    w.ctx.audio.play('footstep_metal', { position: v.hand, volume: 0.8, pitch: 0.75 });
    w.ctx.audio.play('gear_rustle', { position: e.center, volume: 0.6, pitch: 1.3 });
  }

  /** One frame of it. */
  step(e: Enemy, s: Soldier, dt: number): void {
    const m = s.vaulting;
    if (!m) return;
    m.t += dt;
    const u = clamp(m.t / VAULT.seconds);
    // Quick off the floor, over, and a firm stop (the Advisors' own curve).
    const k = u < 0.2 ? u * u * 3.1 : u > 0.8 ? 1 - (1 - u) * (1 - u) * 3.1 : 0.124 + (u - 0.2) * 1.253;
    e.position.set(m.from.x + (m.to.x - m.from.x) * k, m.from.y + (m.to.y - m.from.y) * u, m.from.z + (m.to.z - m.from.z) * k);
    e.yaw = m.yaw;
    e.airborne = u > 0.25 && u < 0.72;
    if (!m.landed && u >= 0.78) {
      m.landed = true;
      this.o.w.ctx.audio.play('footstep_metal', { position: e.position, volume: 0.8, pitch: 0.9 });
      this.o.w.ctx.fx.dust(e.position, _dir.set(Math.sin(m.yaw), 0, Math.cos(m.yaw)), 0.5);
    }
    if (u >= 1) this.stop(s, false);
  }

  private stop(s: Soldier, short: boolean): void {
    const i = this.on.indexOf(s);
    if (i >= 0) this.on.splice(i, 1);
    const m = s.vaulting;
    s.vaulting = null;
    if (!m) return;
    const e = s.e;
    if (soldierOf(e) !== s) return;
    e.pinned = false;
    const aloft = e.airborne;
    e.airborne = false;
    if (!e.alive || e.downed) return;
    animOf(e).endMove?.(short ? 0.12 : 0.16);
    animOf(e).resetFeet?.();
    if (short) {
      this.stats.cutShort++;
      // Out of the air under his own weight.
      if (aloft) {
        e.airborne = e.ballistic = true;
        e.velocity.set((m.to.x - m.from.x) * 0.6, 0, (m.to.z - m.from.z) * 0.6);
        e.verticalSpeed = 0;
        e.flightLeft = 0;
      }
    } else e.position.copy(m.to);
    e.groundY = e.position.y;
    e.groundSampleAt.set(e.position.x, e.position.z);
    e.lastProgress.copy(e.position);
    e.stuck = 0;
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    // The rest of his way, from this side of it.
    if (!short && s.task === 'move' && !this.o.routeTo(s, s.dest)) s.task = 'hold';
  }
}

export function vaultBehaviour(): Behaviour {
  return {
    name: 'vault',
    score: e => (soldierOf(e)?.vaulting ? 7.2 : 0),
    frame(e, w, dt) { w.enemies.outpost?.vaults.step(e, soldierOf(e)!, dt); },
  };
}
