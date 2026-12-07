/**
 * A grenade of theirs sent back (owner, 2026-12-04: "What the hell, he kicked my grenade!", "He sliced my grenade!", "He shot it
 * out of the air!"). Host only; every line an ordinary row.
 *
 * The event is `grenade:returned` { how: 'throw' | 'kick' | 'slice' | 'shot', thrower: the enemy uid that threw it or null, kind:
 * 'frag' | 'flash', pos }, raised in solo and on the co-op host by the grenade code (weapons/Projectiles.ts, the `flash-eyes` job;
 * a guest's return reaches the host first). `slice` is any melee swing, and the Distraint Frame's punt is a `kick`. The kick's old
 * `player:punt` is not listened to: it carries no thrower. The man who threw it says it ("my grenade") when he is near enough;
 * else the nearest man to it. A squadmate sometimes answers; "With a sword." only when the player nearest it holds one.
 */
import type * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { Soldier } from '../soldier';
import { isGuest } from '../../../core/coop';
import type { Conversations } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { CAST } from './personality';

export type ReturnHow = 'throw' | 'kick' | 'slice' | 'shot';
export interface GrenadeReturned {
  how: ReturnHow;
  thrower: number | null;
  kind: string;
  pos: { x: number; y: number; z: number };
}

/** Seconds between two returns said aloud, map-wide; a kick's two events closer than `SAME` s and `SAME_RANGE` m are one. */
export const RETURN_GAP = 5;
const SAME = 0.6;
const SAME_RANGE = 4;
/** Metres: the thrower says it within this of the grenade; anyone else within `NEAR`. */
const THROWER_RANGE = 45;
const NEAR = 30;
const REPLY = 0.5;
const HOWS: ReadonlySet<string> = new Set(['throw', 'kick', 'slice', 'shot']);

type Loose = { on(name: string, fn: (p: unknown) => void): void };

export class Returns {
  private saidAt = -99;
  private lastAt = -99;
  private lastHow = '';
  private readonly last = { x: 0, y: 0, z: 0 };
  private readonly flags: Record<string, boolean> = {};
  /** For the probe and the tests. */
  readonly stats = { heard: 0, said: 0 };

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    // Loosely typed: the event is declared by the grenade code's own job; a missing or malformed one is ignored.
    const ev = w.ctx.events as unknown as Loose;
    ev.on('grenade:returned', p => this.returned(p as GrenadeReturned));
  }

  reset(): void {
    this.saidAt = this.lastAt = -99;
    this.lastHow = '';
    this.stats.heard = this.stats.said = 0;
  }

  /** Holding the sword: the player nearest the grenade (the host, or a guest by their watcher's word). */
  private swordNear(p: { x: number; y: number; z: number }): boolean {
    const ctx = this.w.ctx as unknown as {
      weapons?: { current?: string };
      player?: { position?: THREE.Vector3 };
      coop?: { remotes?: { values(): Iterable<{ watcher: { held: boolean; holding: string }; char: { root: { position: THREE.Vector3 } } }> } } | null;
    };
    let best = ctx.player?.position ? Math.hypot(ctx.player.position.x - p.x, ctx.player.position.z - p.z) : Infinity;
    let sword = ctx.weapons?.current === 'sword';
    for (const r of ctx.coop?.remotes?.values() ?? []) {
      const at = r.char.root.position;
      const d = Math.hypot(at.x - p.x, at.z - p.z);
      if (d < best) {
        best = d;
        sword = r.watcher.held && r.watcher.holding === 'sword';
      }
    }
    return sword;
  }

  returned(r: GrenadeReturned): boolean {
    if (isGuest(this.w.ctx) || !r || !HOWS.has(r.how) || !r.pos) return false;
    const now = this.w.now;
    const same = r.how === this.lastHow && now - this.lastAt < SAME && Math.hypot(r.pos.x - this.last.x, r.pos.z - this.last.z) < SAME_RANGE;
    this.lastAt = now;
    this.lastHow = r.how;
    this.last.x = r.pos.x;
    this.last.y = r.pos.y;
    this.last.z = r.pos.z;
    if (same) return false;
    this.stats.heard++;
    // The kick's once-a-match remark (notice.ts 'grenadeKick') is this line now.
    if (r.how === 'kick') this.talk.notice.known.add('grenadeKick');
    const o = this.talk.o;
    if (!o || !Array.isArray(o.soldiers) || now - this.saidAt < RETURN_GAP) return false;
    let a: Soldier | null = null;
    let mine = false;
    if (r.thrower !== null && r.thrower !== undefined) {
      for (const s of o.soldiers) {
        if (s.e.uid !== r.thrower || !s.fighting || !s.e.alive) continue;
        if (dist(s, r.pos) < THROWER_RANGE && this.talk.can(s, 'grenadeBack')) {
          a = s;
          mine = true;
        }
        break;
      }
    }
    if (!a) {
      let near = NEAR;
      for (const s of o.soldiers) {
        if (!s.fighting || !s.e.alive || !this.talk.can(s, 'grenadeBack')) continue;
        const d = dist(s, r.pos);
        if (d < near) {
          near = d;
          a = s;
        }
      }
    }
    if (!a) return false;
    const b = Math.random() < REPLY ? this.talk.mate(a, 'grenadeBackReply', SHOUT_RANGE, CAST.ask) : null;
    const c = this.talk.open('grenadeBack', a, b);
    if (!c) return false;
    const flags = this.flags;
    for (const k in flags) delete flags[k];
    const flash = r.kind === 'flash' || r.kind === 'flashbang';
    // The kick and slice rows can call it a frag or say it was cut in half. A flash still has its own line and the general calls.
    if (!flash || r.how === 'throw' || r.how === 'shot') flags[r.how] = true;
    if (mine) flags.mine = true;
    if (flash) flags.flash = true;
    if (!flash && r.how === 'slice' && this.swordNear(r.pos)) flags.sword = true;
    const said = { ...flags };
    c.step('a', 'grenadeBack', { essential: true, flags: () => said, patience: 1 });
    if (b) c.step('b', 'grenadeBackReply', { personal: true, flags: () => said, patience: 3 });
    this.saidAt = now;
    this.stats.said++;
    this.talk.advance(c, now);
    return true;
  }
}

function dist(s: Soldier, p: { x: number; y: number; z: number }): number {
  const e = s.e.position;
  return Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z);
}
