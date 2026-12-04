/**
 * The flamethrower, as the men talk about it (owner, 2026-12-04: "they should be terrified of you if you have a flamethrower ...
 * They should not be excited to get incinerated to death"). Host only; every line an ordinary row. The fear itself is
 * outpost/fireFear.ts; the first sighting ("Flamethrower! He's got a flamethrower!") and the thermite correction after it are
 * the noticing's (notice.ts, subjects `flamer` and `thermite`).
 *
 *   watch   a man catches fire and a friend sees it: "He's burning! Get it off him!" -> (55 %) a second man,
 *           "Don't look. Nothing you can do." Thermite on him has its own words ("It's through his plate!").
 *   beg     a frightened man told to go inside the hose's reach (`Outpost.order` stops him at the line): "I'm not going near
 *           that! I'm not!" Answered by the leader (comms.ts CHAIN: `fireForce` -> `fireGo`).
 *   rush    a determined leader orders "Kill him now!" (fireFear.ts `killHimNow`): a frightened man begs off (`fireRefuse`),
 *           the leader forces it (`fireForce`), and the man goes (`fireGo`); with nobody frightened, a determined man answers
 *           grimly (`fireGo`, the Veteran's own rows first).
 */
import type { AiWorld } from '../../aiWorld';
import type { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import type { Conversations } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { CAST, personalityOf } from './personality';
import { isDetermined } from '../fireFear';
import { WITNESS_RANGE } from '../morale';

/** Seconds between "He's burning!" lines across the map, and between one man's begging. */
export const WATCH_GAP = 6;
export const BEG_GAP = 14;
/** Seconds between any two men begging, across the map. */
const BEG_ANY_GAP = 5;
/** Chance a stopped order is begged off aloud, and that a second man answers the burning. */
export const BEG_CHANCE = 0.4;
const WATCH_REPLY = 0.55;

const THERMITE: Record<string, boolean> = { thermite: true };
const PLAIN: Record<string, boolean> = {};
/** Going in afraid, or going in to end it. */
const SCARED: Record<string, boolean> = { scared: true };
const GRIM: Record<string, boolean> = { grim: true };

export class FireTalk {
  private watchAt = -99;
  private begAt = -99;
  /** For the probe and the tests. */
  readonly stats = { watch: 0, beg: 0, rush: 0 };

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {}

  reset(): void {
    this.watchAt = this.begAt = -99;
    this.stats.watch = this.stats.beg = this.stats.rush = 0;
  }

  private get now(): number {
    return this.w.now;
  }

  /** A man just caught fire: the nearest friend who sees him says so. */
  watch(burning: Soldier, thermite: boolean, now = this.now): boolean {
    const o = this.talk.o;
    if (!o || now - this.watchAt < WATCH_GAP) return false;
    const at = burning.e.position;
    let a: Soldier | null = null;
    let near = WITNESS_RANGE * WITNESS_RANGE;
    for (const s of o.soldiers) {
      if (s === burning || !s.fighting || !s.e.alive || s.e.burning > 0 || s.voice === burning.voice) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d >= near || (s.squad !== burning.squad && d > 64) || !this.talk.can(s, 'fireWatch')) continue;
      near = d;
      a = s;
    }
    if (!a) return false;
    const b = Math.random() < WATCH_REPLY ? this.talk.mate(a, 'fireWatchReply', SHOUT_RANGE, CAST.flat, burning) : null;
    const c = this.talk.open('fireWatch', a, b);
    if (!c) return false;
    const flags = thermite ? THERMITE : PLAIN;
    c.step('a', 'fireWatch', { essential: true, flags: () => flags, patience: 2 });
    if (b) c.step('b', 'fireWatchReply', { personal: true, flags: () => flags, patience: 3 });
    this.watchAt = now;
    this.stats.watch++;
    this.talk.advance(c, now);
    return true;
  }

  /** He was told to go inside the hose's reach and stopped at the line: sometimes he says so. */
  beg(s: Soldier, level: number): void {
    const now = this.now;
    if (now - s.fireBegAt < BEG_GAP || now - this.begAt < BEG_ANY_GAP || Math.random() > BEG_CHANCE) return;
    s.fireBegAt = now;
    if (!this.talk.can(s, 'fireBeg')) return;
    if (this.talk.comms.say('fireBeg', s, null, { flags: level === 2 ? THERMITE : PLAIN }) >= 0) {
      this.begAt = now;
      this.stats.beg++;
    }
  }

  /** "Kill him now!": the leader's order, a frightened man's refusal, the leader forcing it, and the man going. */
  rush(q: OutpostSquad, level: number): boolean {
    const a = q.leader;
    if (!a?.fighting || !this.talk.can(a, 'fireRush')) return false;
    // A frightened man answers first (the Rookie before the others); with none, a determined one, the Veteran first.
    let b: Soldier | null = null;
    for (const m of q.members) {
      if (m === a || !m.fighting || m.voice === a.voice || m.fireLevel === 0 || isDetermined(personalityOf(m.voice), m.isLeader)) continue;
      if (m.e.position.distanceTo(a.e.position) > SHOUT_RANGE || !this.talk.can(m, 'fireRefuse')) continue;
      b = m;
      break;
    }
    const scared = b !== null;
    b ??= this.talk.mate(a, 'fireGo', SHOUT_RANGE, CAST.flat);
    const c = this.talk.open('fireRush', a, b);
    if (!c) return false;
    const flags = level === 2 ? THERMITE : PLAIN;
    c.step('a', 'fireRush', { essential: true, personal: true, flags: () => flags, patience: 2 });
    if (b && scared) {
      c.step('b', 'fireRefuse', { personal: true, flags: () => flags, patience: 3 });
      c.step('a', 'fireForce', { personal: true, flags: () => flags, patience: 3 });
      c.step('b', 'fireGo', { personal: true, flags: () => SCARED, patience: 3 });
    } else if (b) c.step('b', 'fireGo', { personal: true, flags: () => GRIM, patience: 3 });
    this.stats.rush++;
    this.talk.advance(c, this.now);
    return true;
  }
}
