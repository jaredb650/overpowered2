/** One set of contact, recovery and defence rules for Quick Host and the dedicated server. */
import type { WeaponId } from '../core/gameplay';
import type { C2SMelee } from '../net/pvpWire';
import { KATANA_PARRY } from '../weapons/melee/data';
import { KICK } from '../weapons/melee/kickData';
import { PVP_KATANA, PVP_WEAPON_STATS } from './balance';
import { isPvpMelee } from './loadout';
import type { PvpMeleeAttack, PvpMeleeId } from './types';

type Vec = [number, number, number];
interface Fighter {
  weaponId: WeaponId | null;
  yaw: number;
  pitch: number;
  guard: number;
  blocking: boolean;
  guardBrokenUntilMs: number;
  parryUntilMs: number;
  parryReadyMs: number;
  meleeReadyMs: number;
  lastMeleeRequest: number | null;
  meleeSeq: number;
  meleeVisibleUntilMs: number;
  meleeKind: PvpMeleeAttack | undefined;
}
export type MeleeState = Omit<Fighter, 'weaponId' | 'yaw' | 'pitch'>;

export function meleeState(previous?: MeleeState): MeleeState {
  return {
    guard: PVP_KATANA.guardSec, blocking: false, guardBrokenUntilMs: 0, parryUntilMs: 0, parryReadyMs: 0,
    meleeReadyMs: 0, lastMeleeRequest: previous?.lastMeleeRequest ?? null, meleeSeq: previous?.meleeSeq ?? 0,
    meleeKind: undefined, meleeVisibleUntilMs: 0,
  };
}

export const canGuard = (w: WeaponId | null): boolean => w === 'sword' || w === 'greatsword' || w === 'fists';
export const defending = (p: Fighter, now: number): boolean => canGuard(p.weaponId) && (p.blocking || now < p.parryUntilMs);

export function dropGuard(p: Fighter): void {
  p.blocking = false;
  p.parryUntilMs = 0;
}

function drain(p: Fighter, amount: number, now: number): void {
  p.guard = Math.max(0, p.guard - amount);
  if (!p.guard) {
    dropGuard(p);
    p.guardBrokenUntilMs = now + 3000;
  }
}

export function stepGuard(p: Fighter, now: number, dt: number, seated: boolean): void {
  // Repeat the cue across lost snapshots, then retire it before a late join can replay an old attack.
  if (seated || now >= p.meleeVisibleUntilMs) p.meleeKind = undefined;
  if (seated || !canGuard(p.weaponId)) dropGuard(p);
  if (p.blocking) drain(p, dt, now);
  else if (now >= p.guardBrokenUntilMs) p.guard = Math.min(PVP_KATANA.guardSec, p.guard + dt * 0.6);
}

function faces(p: Fighter, incoming: readonly number[]): boolean {
  const horizontal = Math.hypot(incoming[0]!, incoming[2]!);
  return horizontal > 0 && (Math.sin(p.yaw) * incoming[0]! + Math.cos(p.yaw) * incoming[2]!) > 0.34 * horizontal;
}

export function blocksBullet(p: Fighter, now: number, dir: readonly number[]): boolean {
  if (!defending(p, now) || p.weaponId === 'fists' || !faces(p, dir)) return false;
  if (now >= p.parryUntilMs) drain(p, 0.15, now);
  return true;
}

/** Contact-to-contact limits. A single recovery clock also prevents alternating weapons or kicking through recovery. */
const HEAVY_MS: Record<PvpMeleeId, number> = {
  fists: 290, sword: 360, greatsword: 520, knife: 300, baton: 360, crowbar: 620, shovel: 720,
};
const LIGHT_REACH: Record<PvpMeleeId, number> = {
  fists: 1.42, sword: 2.8, greatsword: 3.1, knife: 1.6, baton: 1.8, crowbar: 1.9, shovel: 2.3,
};
interface Strike {
  kind: PvpMeleeAttack;
  source: PvpMeleeId | 'kick';
  dir: Vec;
  damage: number;
  piercing: boolean;
  reach: number;
  minDot: number;
  sever: boolean;
}

/** The client reports contact, never a victim, a damage value or a trusted origin. Guard messages do not count as swings. */
export function acceptMelee(p: Fighter, m: C2SMelee, now: number): Strike | null {
  if (p.lastMeleeRequest !== null) {
    const delta = (m.seq - p.lastMeleeRequest) >>> 0;
    if (!delta || delta >= 0x80000000) return null;
  }
  p.lastMeleeRequest = m.seq;
  const w = m.weaponId;
  // A quick fist tap releases held cover while its independent parry window is still open.
  if (m.kind === 'block_off') { p.blocking = false; return null; }
  if (p.weaponId !== w) return null;
  if (m.kind === 'block_on' || m.kind === 'parry') {
    if (!canGuard(w) || now < p.guardBrokenUntilMs || p.guard <= 0.2) return null;
    if (m.kind === 'block_on') p.blocking = true;
    else if (now >= p.parryReadyMs) {
      p.parryUntilMs = now + KATANA_PARRY.parryWindow * 1000;
      p.parryReadyMs = p.parryUntilMs + KATANA_PARRY.whiffCooldown * 1000;
    }
    return null;
  }
  const kind = m.kind;
  if (kind === 'lunge' && w !== 'sword') return null;
  const len = Math.hypot(...m.dir);
  if (!(len > 0.9 && len < 1.1)) return null;
  // Use the server's latest look. A mismatched attack packet cannot reach behind the shooter.
  const c = Math.cos(p.pitch);
  const dir: Vec = [-Math.sin(p.yaw) * c, Math.sin(p.pitch), -Math.cos(p.yaw) * c];
  if ((dir[0] * m.dir[0] + dir[1] * m.dir[1] + dir[2] * m.dir[2]) / len < 0.95) return null;
  let strike: Strike, interval: number;
  if (kind === 'kick') {
    interval = (KICK.duration + KICK.cooldown) * 1000;
    strike = { kind, source: 'kick', dir, damage: 45, piercing: false, reach: 2, minDot: 0.74, sever: false };
  } else {
    if (!isPvpMelee(w)) return null;
    const stats = PVP_WEAPON_STATS[w];
    const light = kind === 'light';
    const narrow = kind === 'lunge' || (!light && (w === 'knife' || w === 'baton'));
    interval = light ? 60000 / stats.rpm : kind === 'lunge' ? 650 : HEAVY_MS[w];
    strike = {
      kind, source: w, dir, damage: light ? stats.damage : stats.altDamage, piercing: stats.armorPiercing,
      reach: light ? LIGHT_REACH[w] : w === 'sword' && kind === 'heavy' ? 3.1 : stats.maxRange,
      minDot: narrow ? 0.92 : w === 'fists' ? 0.85 : w === 'greatsword' || w === 'shovel' ? 0.53 : 0.65,
      sever: w === 'sword' || w === 'greatsword' || (w === 'shovel' && !light),
    };
  }
  // Allow one tick of jitter without letting early packets accelerate a chain.
  if (now + 35 < p.meleeReadyMs) return null;
  p.meleeReadyMs = Math.max(now, p.meleeReadyMs) + interval;
  dropGuard(p);
  p.meleeKind = kind;
  p.meleeVisibleUntilMs = now + 500;
  p.meleeSeq = (p.meleeSeq + 1) & 0xff;
  return strike;
}

interface Target { pos: readonly number[]; crouch: boolean }

/** Aim at the closest height on the torso, including a crouched or sliding target. Only the nearest visible body takes it. */
export function meleeTarget<T extends Fighter>(
  attacker: T, strike: Strike, eye: Vec, now: number, players: Iterable<T>,
  sample: (p: T) => Target | null, visible: (at: Vec) => boolean,
): { victim: T; point: Vec; dir: Vec; damage: number } | null {
  const aim = strike.dir;
  let nearest = strike.reach, hit: { victim: T; point: Vec; dir: Vec; damage: number } | null = null;
  for (const victim of players) {
    if (victim === attacker) continue;
    const pose = sample(victim);
    if (!pose) continue;
    const { pos, crouch } = pose;
    const x = pos[0]! - eye[0], z = pos[2]! - eye[2];
    const targetY = eye[1] - pos[1]! + aim[1] * Math.hypot(x, z) / Math.max(0.01, Math.hypot(aim[0], aim[2]));
    const height = Math.max(crouch ? 0.35 : 0.6, Math.min(crouch ? 1.05 : 1.65, targetY));
    const point: Vec = [pos[0]!, pos[1]! + height, pos[2]!];
    const y = point[1] - eye[1], d = Math.hypot(x, y, z);
    if (d < 0.001 || d > nearest || (x * aim[0] + y * aim[1] + z * aim[2]) / d < strike.minDot || !visible(point)) continue;
    nearest = d;
    hit = { victim, point, dir: [x / d, y / d, z / d], damage: strike.damage };
  }
  if (!hit || !defending(hit.victim, now) || !faces(hit.victim, hit.dir)) return hit;
  const v = hit.victim;
  if (now < v.parryUntilMs) {
    attacker.meleeReadyMs = Math.max(attacker.meleeReadyMs, now + 600);
    return null;
  }
  if (strike.kind === 'kick') drain(v, v.guard, now);
  else {
    drain(v, strike.kind === 'light' ? 0.55 : 1.35, now);
    hit.damage *= v.weaponId === 'fists' ? 0.5 : 0.2;
  }
  return hit;
}
