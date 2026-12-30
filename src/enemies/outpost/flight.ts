/**
 * A broken man running. He never leaves the map: he runs from cover to cover, away from every player and out of their sight, and
 * plans again when one closes in. Caught (a player on top of him, or on him for a few seconds, or nowhere left to run), he does one
 * thing, weighed by his nerve, his rank, his wounds and what the player has done to prisoners:
 *
 *   surrender   hands up and on his knees, into the capture flow (prisoners.ts)
 *   fight       cornered-rat courage: a gun again, a last-stand line, and he never breaks again
 *   fake        hands up, and when a player comes close to take him he fumbles at his vest (a rustle, a red glint) before the pin
 *   cower       crouched, arms over his head, shaking and begging. Not a prisoner: he can be shot, and he runs again once nobody is looking
 *   taunt       wounded, he stands his ground and tells the player to get it over with
 *   self        rare, about once a run: the pistol goes to his head (`selfFrame`). Likelier for a player known for shooting
 *               prisoners, likelier with every chance that passed, and much less likely once one man has done it
 *
 * A man who has been running too long stops: he gives up or he fights, so a wave always ends.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../characters/rig';
import type { DamageInfo } from '../../core/contracts';
import type { Enemy } from '../Enemy';
import type { Outpost } from './index';
import type { Rank } from './rank';
import { SELF_DRAW_AT, SELF_LINE_AT, SELF_SHOT_AT } from '../../characters/animation/selfShot';
import { pose, soldierOf, type Soldier } from './soldier';
import { dropGrenade, soldierAttacks } from './weapons';

export type Reaction = 'surrender' | 'fight' | 'fake' | 'cower' | 'taunt' | 'self';
export const REACTIONS: readonly Reaction[] = ['surrender', 'fight', 'fake', 'cower', 'taunt', 'self'];

/** Destinations: no nearer than this, no further. */
const RUN_MIN = 8;
const RUN_MAX = 48;
/** Candidates checked for a player's line of sight, best first. */
const SIGHT_CHECKS = 5;
/** A run must end at least this far from every player. */
const SAFE_GAP = 12;
/** A player this close and in sight, and he is caught. */
export const CORNERED = 5;
/** A player this close and in sight for CAUGHT_SECONDS, and he is caught. */
export const CAUGHT_RANGE = 12;
export const CAUGHT_SECONDS = 3.5;
/** A player this close and in sight makes him think again about where he is going, this often. */
export const CHASED_RANGE = 18;
export const REPLAN_SECONDS = 1.6;
/** Seconds of running before he stops for good, one way or the other. */
export const FLEE_LIMIT = 50;
/** Catching his breath at the end of a run, out of sight. */
export const BREATH = [0.5, 1.6] as const;
/** A cowering or taunting man runs again once nobody has seen him for this long. */
const UNSEEN_SECONDS = 2.5;
/** Fake surrender: how close a player comes before the hand goes to the vest, the fumble, and the pin after it. */
export const FAKE_RANGE = 4.5;
export const FUMBLE_SECONDS = 0.9;
const PIN_SECONDS = 1;
/** Seconds across the whole fight between fake-surrender grenade plots. */
export const FAKE_COOLDOWN = 45;
/**
 * Self (owner, 2026-12-04: "rare, but you should see it about once in a run"). Not a weight of its own but a share of the roll:
 * SELF_SHARE of it for a cornered man with a pistol in a hand that can hold it, seen by a player (never a man who simply ran out
 * of time, far off). Each prisoner shot this run adds SELF_PER_EXECUTION of that share (to SELF_EXECUTIONS_MAX of them). Until
 * one man has done it this run, each such man who did not adds SELF_PER_MISS; after, each man who did multiplies it by
 * SELF_AFTER instead. Never over SELF_CAP. The arithmetic and the bot's counts are in docs/notes/outpost.md, "Cornered".
 */
export const SELF_SHARE = 0.12;
export const SELF_PER_EXECUTION = 0.5;
export const SELF_EXECUTIONS_MAX = 4;
export const SELF_PER_MISS = 0.4;
export const SELF_AFTER = 0.25;
export const SELF_CAP = 0.6;

/** Rank's share of each reaction. Veterans fight, conscripts cower. */
const FIGHT: Record<Rank, number> = { conscript: 0.25, regular: 0.4, veteran: 0.65, elite: 0.9 };
const COWER: Record<Rank, number> = { conscript: 0.6, regular: 0.45, veteran: 0.25, elite: 0.1 };
const FAKE = 0.012;

export interface CornerFacts {
  morale: number;
  rank: Rank;
  /** Rank's willingness to give up (rank.ts `gives`). */
  gives: number;
  /** Allowed to kneel: doctrine, and not already shot on his knees once. */
  canSurrender: boolean;
  /** A gun to fight with: his own on the floor near him, or a pistol. */
  armed: boolean;
  grenade: boolean;
  /** A pistol and a hand to hold it. */
  pistol: boolean;
  /** 0 whole to 1 dying. */
  wounded: number;
  bravado: boolean;
  /** Prisoners the players have shot, and men they let go, this run. */
  executed: number;
  freed: number;
  /** He has run out of time: only giving up or fighting will do. */
  timeout: boolean;
  /** This run: men who could have shot themselves and did not since the last who did, and men who did (Outpost `selfMissed`, `selves`). */
  selfMissed: number;
  selves: number;
}

/** The share of the roll that is `self` for these facts, 0 when it is not on the table. */
export function selfShare(f: CornerFacts): number {
  if (f.timeout || !f.pistol) return 0;
  const told = 1 + Math.min(f.executed, SELF_EXECUTIONS_MAX) * SELF_PER_EXECUTION;
  // Until one man has done it, each chance that passed makes the next likelier; after, each one done makes it rarer.
  const climb = f.selves === 0 ? 1 + f.selfMissed * SELF_PER_MISS : SELF_AFTER ** f.selves;
  return Math.min(SELF_CAP, SELF_SHARE * told * climb);
}

/** Relative odds of each reaction. Zero is not on the table. */
export function cornerWeights(f: CornerFacts): Record<Reaction, number> {
  const mercy = 1 + Math.min(f.freed, 4) * 0.1;
  // Word gets round: a man who knows prisoners get shot does not kneel so easily, and fights or plays dirty instead.
  const dread = 1 + f.executed * 0.5;
  const w: Record<Reaction, number> = {
    surrender: f.canSurrender ? ((0.4 + f.gives) * mercy) / dread : 0,
    fight: f.armed ? FIGHT[f.rank] * (f.bravado ? 1.5 : 1) * (1 + f.executed * 0.25) : 0,
    fake: f.grenade && f.canSurrender && !f.timeout ? FAKE * dread : 0,
    cower: f.timeout ? 0 : COWER[f.rank] * (f.morale < 6 ? 1.3 : 1),
    taunt: !f.timeout && f.wounded >= 0.5 ? 0.6 * f.wounded : 0,
    self: 0,
  };
  // Out of time with nothing to fight with and nowhere to kneel: he fights with whatever he finds (`fight` reclaims his gun).
  if (f.timeout && w.surrender === 0 && w.fight === 0) w.fight = 1;
  // Self is a share of the whole roll, whatever the rest add up to: so many in a hundred cornered men, of any rank.
  const share = selfShare(f);
  if (share > 0) {
    let rest = 0;
    for (const r of REACTIONS) rest += w[r];
    w.self = rest > 0 ? (rest * share) / (1 - share) : 1;
  }
  return w;
}

/** One reaction from the weights, by `roll` in [0, 1). */
export function pickReaction(w: Record<Reaction, number>, roll: number): Reaction {
  let total = 0;
  for (const r of REACTIONS) total += w[r];
  let at = roll * total;
  for (const r of REACTIONS) {
    at -= w[r];
    if (at < 0 && w[r] > 0) return r;
  }
  return w.surrender > 0 ? 'surrender' : 'fight';
}

const flat = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

/** How far the straight run from `a` to `b` passes from `p`. */
function pastBy(a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

/**
 * How good a place `to` is to run to from `me`, with every player in `players`: far from all of them, not past one, not a marathon,
 * and out of their sight (`seen`). -Infinity for a place that is no escape at all.
 */
export function fleeScore(me: THREE.Vector3, to: THREE.Vector3, players: readonly THREE.Vector3[], seen: boolean): number {
  const walk = flat(me, to);
  if (walk < RUN_MIN || walk > RUN_MAX) return -Infinity;
  let near = Infinity;
  let past = 0;
  for (const p of players) {
    const d = flat(p, to);
    near = Math.min(near, d);
    const by = pastBy(me, to, p);
    if (by < 6) past += 6 - by;
  }
  if (near < SAFE_GAP) return -Infinity;
  return Math.min(near, 40) - past * 4 - walk * 0.15 - (seen ? 25 : 0) + Math.random() * 4;
}

export interface FleeCandidate {
  at: THREE.Vector3;
  score: number;
}

/** The best few places to run to, best first, before anyone has looked for a line of sight. */
export function bestRuns(me: THREE.Vector3, places: Iterable<THREE.Vector3>, players: readonly THREE.Vector3[], out: FleeCandidate[], n = SIGHT_CHECKS): FleeCandidate[] {
  out.length = 0;
  if (n <= 0) return out;
  for (const at of places) {
    const score = fleeScore(me, at, players, false);
    if (score === -Infinity) continue;
    if (out.length === n && score <= out[n - 1]!.score) continue;
    const item = { at, score };
    let i = out.length < n ? out.length : n - 1;
    if (out.length < n) out.push(item);
    while (i > 0 && out[i - 1]!.score < score) {
      out[i] = out[i - 1]!;
      i--;
    }
    out[i] = item;
  }
  return out;
}

/** What he knows about himself and the run, for the weights. */
export function cornerFacts(o: Outpost, s: Soldier, timeout: boolean): CornerFacts {
  const e = s.e;
  const b = s.injuries;
  const gunNear = !!s.droppedAt && s.droppedAt.distanceTo(e.position) < 15;
  // The pistol goes to his head in his right hand (selfShot.ts).
  const pistol = s.def.sidearm && !s.spentSidearm && !b.armR && !b.handR;
  return {
    morale: s.morale,
    rank: s.rank,
    gives: s.rankDef.gives,
    canSurrender: o.doctrine.surrender && !s.refused && !s.holdout,
    armed: gunNear || (s.def.sidearm && !s.spentSidearm && !b.armless),
    grenade: s.grenades > 0 && !b.mute && o.w.now - (o.lastFakeAt ?? -Infinity) >= FAKE_COOLDOWN,
    pistol,
    wounded: b.condition === 'mortal' ? 1 : Math.max(0, Math.min(1, 1 - e.health / e.maxHealth)),
    bravado: s.bravado,
    executed: o.captives.executed,
    freed: o.captives.freed,
    timeout,
    selfMissed: o.selfMissed ?? 0,
    selves: o.selves ?? 0,
  };
}

/** Caught. He picks one thing and does it. */
export function corner(o: Outpost, s: Soldier, timeout: boolean, roll = Math.random()): Reaction {
  const w = cornerWeights(cornerFacts(o, s, timeout));
  const r = pickReaction(w, roll);
  // The run's count: a chance that passed makes the next likelier; one taken makes the rest of the run's far less likely.
  if (r === 'self') {
    o.selves = (o.selves ?? 0) + 1;
    o.selfMissed = 0;
  } else if (w.self > 0) o.selfMissed = (o.selfMissed ?? 0) + 1;
  const e = s.e;
  const now = o.w.now;
  // The round has a man in it who runs at you with the pin out (desperate.ts), and this is a man with nowhere to go.
  if (!timeout && r !== 'self' && r !== 'surrender' && r !== 'fake' && o.desperate?.takes(s)) {
    o.reclaimWeapon(s);
    o.rejoin(s);
    e.attacks = [];
    return 'fight';
  }
  s.cornerAt = now;
  e.thinkAt = 0;
  e.behaviourUntil = 0;
  switch (r) {
    case 'surrender':
      s.fate = 'surrender';
      // Or he says so. The round has its fakes counted out for it (desperate.ts); the odds above are on top.
      if (!timeout && now - (o.lastFakeAt ?? -Infinity) >= FAKE_COOLDOWN) o.desperate?.fakesIt(s, now);
      break;
    case 'fake':
      s.fate = 'surrender';
      s.fakeRolled = true;
      s.fake = 'waiting';
      o.lastFakeAt = now;
      break;
    case 'fight':
      fightOn(o, s);
      break;
    case 'cower':
    case 'taunt':
    case 'self':
      s.corner = r;
      break;
  }
  return r;
}

/** Cornered-rat courage. Back in a squad with a gun, and he will not break again. */
function fightOn(o: Outpost, s: Soldier): void {
  const e = s.e;
  const b = s.injuries;
  s.fate = 'none';
  s.corner = 'none';
  s.holdout = true;
  s.morale = Math.max(s.morale, 13);
  s.state = 'panicked';
  e.attacks = soldierAttacks(e.id);
  const gun = s.droppedAt;
  if (gun && gun.distanceTo(e.position) < 15) s.scramble = gun;
  else if (s.def.sidearm && !s.spentSidearm && !b.armless) o.wounds.drawSidearm(s, b);
  else o.reclaimWeapon(s);
  o.rejoin(s);
  o.comms.say('lastStand', s);
}

/** Running again, from wherever the cowering or taunting left him. */
export function runAgain(s: Soldier): void {
  s.corner = 'none';
  s.caughtSince = -1;
  s.plannedAt = -99;
  s.e.thinkAt = 0;
}

/**
 * A man on his knees who means to take someone with him. Close enough, and his hand goes to his vest: a rustle, a red glint, a
 * second to see it. Then the line, the pin, and the grenade a second after that. Runs on the morale tick and each frame he kneels.
 */
export function plotting(o: Outpost, s: Soldier, now: number): void {
  const e = s.e;
  if (!s.fake || s.collared || s.cuffed || !s.surrendered) return;
  if (s.fake === 'waiting') {
    if (e.dist > FAKE_RANGE || !e.hasLos) return;
    s.fake = 'fumbling';
    s.fakeAt = now + FUMBLE_SECONDS;
    pose(e, 'fumble');
    o.w.ctx.audio.play('gear_rustle', { position: e.center, volume: 1, pitchJitter: 0.1 });
    o.w.telegraphs.glint(e.center, 0xff2010, 0.45, FUMBLE_SECONDS + PIN_SECONDS);
    return;
  }
  if (s.fake === 'fumbling' && now >= s.fakeAt) {
    s.fake = 'pinned';
    s.fakeAt = now + PIN_SECONDS;
    // The shout is the warning (and the HUD's GRENADE), so it cuts whatever he was still saying.
    o.comms.silence(e);
    o.comms.say('fakeOut', s);
    o.w.ctx.audio.play('grenade_pin', { position: e.center, volume: 0.9 });
    e.char.anim.play('throw', 0.5);
    return;
  }
  if (s.fake === 'pinned' && now >= s.fakeAt) {
    s.fake = null;
    if (s.grenades <= 0) return;
    s.grenades--;
    o.lastFakeAt = now;
    dropGrenade(e, o.w);
  }
}

const _head = new THREE.Vector3();
const _left = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _back = new THREE.Vector3();
const SHOT: DamageInfo = { amount: 0, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '', region: 'head', trick: 'selfPistol' };

/** Each frame of the cornered stand-offs that are not a surrender. False once he is running again. */
export function standOff(o: Outpost, s: Soldier, now: number): boolean {
  const e = s.e;
  const seen = e.hasLos && e.dist < 40;
  if (seen) s.watchedAt = now;
  if (s.corner === 'cower' || s.corner === 'taunt') {
    if (now - s.watchedAt > UNSEEN_SECONDS) {
      runAgain(s);
      return false;
    }
    if (s.corner === 'cower') o.comms.say('beg', s);
    // The bravado rows are the "come on, I'm right here" ones.
    else if (seen) o.comms.say('taunt', s, null, { flags: { bravado: true }, personal: true });
    return true;
  }
  // The end itself runs every frame (`selfFrame`), on the animator's clock: a think can come a third of a second late.
  return s.corner === 'self';
}

/**
 * Each frame of a cornered man's end. His posture's timeline (characters/animation/selfShot.ts) moves his hand, the pistol and his
 * head; this puts the pistol in his hand as the hand reaches the holster, has him speak as it comes clear (one of his own
 * personality's `selfEnd` lines, said at once and cutting whatever he was saying, so nothing cuts it), and fires at the end.
 */
export function selfFrame(o: Outpost, s: Soldier, now: number): void {
  if (s.corner !== 'self' || !s.e.alive) return;
  const e = s.e;
  const since = now - s.cornerAt;
  // The last man of a wave says his piece on the radio first (lastMen.ts), and has nothing to add after it.
  if (since < 0) {
    // Whatever he was at when he made up his mind puts him on his feet as it ends: the handset goes back to his ear.
    if (s.lastWords && s.asked !== 'radio') pose(e, 'radio');
    return;
  }
  if (s.selfStage === 0) {
    s.selfStage = 1;
    pose(e, 'selfShot');
  } else if (s.selfStage === 1 && since >= SELF_DRAW_AT) {
    s.selfStage = 2;
    o.wounds.drawSidearm(s, s.injuries, true);
    o.w.ctx.audio.play('weapon_draw', { position: e.center, volume: 0.9 });
  } else if (s.selfStage === 2 && since >= SELF_LINE_AT) {
    s.selfStage = 3;
    if (s.lastWords) return;
    o.comms.silence(e);
    o.comms.say('selfEnd', s, null, { force: true });
  } else if (s.selfStage === 3 && since >= SELF_SHOT_AT) {
    s.selfStage = 4;
    shootSelf(o, e);
  }
}

/** A pistol round's worth: under `HEAD_BURST_DAMAGE` (enemies/damage.ts), so the head keeps its shape and takes a hole. */
const SELF_ROUND = 30;
/** Thrown off his feet by it, away from the gun: the ragdoll takes him, he does not fold where he stands. */
const SELF_FORCE = 140;

/**
 * Through the right temple, right to left, with his own round. A head wound where it went in (the gore's `wound`, as any round
 * that kills leaves its mark), the flash and the shot, then the damage model's death for a headshot: a hole, not a burst head,
 * and the ragdoll with a head shot's twitch, thrown to his left.
 */
function shootSelf(o: Outpost, e: Enemy): void {
  const head = e.char.bones[B.head] ?? e.char.root;
  head.getWorldPosition(_head);
  // His left, in the world: the way the round goes.
  _left.set(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
  SHOT.amount = SELF_ROUND;
  SHOT.point.copy(_head).addScaledVector(_left, -0.08);
  SHOT.point.y += 0.06;
  SHOT.dir.copy(_left);
  SHOT.dir.y = 0.08;
  SHOT.dir.normalize();
  SHOT.force = SELF_FORCE;
  SHOT.bone = B.head;
  SHOT.source = e.id;
  const ctx = o.w.ctx;
  ctx.audio.play('enemy_pistol', { position: _head, volume: 1.2 });
  // His radio is still open: that is how you know, wherever you are.
  if (soldierOf(e)?.lastWords) ctx.audio.play('enemy_pistol', { volume: 0.22, pitch: 0.82 });
  _muzzle.copy(SHOT.point).addScaledVector(_left, -0.04);
  ctx.fx.muzzleFlash(_muzzle, _back.copy(_left), 'enemy');
  o.w.telegraphs.glint(_muzzle, 0xffd27a, 0.35, 0.08);
  ctx.gore.wound(e.char, SHOT, 1);
  o.killOutright(e, SHOT);
}
