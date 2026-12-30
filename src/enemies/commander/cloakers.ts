/**
 * The Cloaker (owner, 2026-12-27): a rare ambusher with a small gun and a cloak suit. Standing still he is all but invisible and nothing
 * finds him, neither the radar nor the sonar. Walking he is still hard to see, but the radar has him. He waits on ground the player uses
 * and opens up at close range. The cloak drops when he fires, is hit or burns, and comes back after a few seconds' peace.
 *
 * He answers a player who never stops running. On the Office the two of them wait in a room whose doors then shut (ambush.ts).
 */
import * as THREE from 'three';
import { pose, type Soldier } from '../outpost/soldier';
import { cloakClock, putCloak } from './cloakLook';
import type { Commander } from './index';
import type { Unit } from './units';

/** He opens fire when a player is this near and in sight. */
export const SPRING_AT = 9;
/** Near enough to touch: there is no hiding from that. */
const BUMP = 2.2;
/** Nobody waits for ever. */
const WAIT_LIMIT = 70;
/** With every player this far off for this long he goes and finds them. */
const FAR_OFF = 38;
const FAR_FOR = 14;
/** Seconds without firing or being hit before the cloak comes back. */
export const RECLOAK = 4;
/** Metres a second under which he counts as standing still. */
const STILL = 0.45;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

interface Cloak {
  s: Soldier;
  on: boolean;
  still: boolean;
  health: number;
  /** The last time he fired or was hurt. */
  loudAt: number;
}

export class Cloakers {
  readonly cloaks: Cloak[] = [];

  constructor(private readonly c: Commander) {}

  reset(): void {
    for (const k of this.cloaks) putCloak(k.s.e.char, false);
    this.cloaks.length = 0;
  }

  /** The next man through the gate is one of them: a Runner's body and gun (no plate, quick, a submachine gun) under the suit. */
  dress(): void {
    this.c.o.variants?.force('runner');
  }

  private of(s: Soldier): Cloak | null {
    for (const k of this.cloaks) if (k.s === s) return k;
    return null;
  }

  isOn(s: Soldier): boolean {
    return this.of(s)?.on === true;
  }

  /** Cloaked and not moving: no radar and no sonar finds him. */
  unseen(s: Soldier): boolean {
    const k = this.of(s);
    return !!k && k.on && k.still;
  }

  private enrol(s: Soldier): Cloak {
    const k: Cloak = { s, on: false, still: false, health: s.e.health, loudAt: -99 };
    this.cloaks.push(k);
    this.set(k, true);
    return k;
  }

  private set(k: Cloak, on: boolean): void {
    if (k.on === on) return;
    const { ctx } = this.c.w;
    const e = k.s.e;
    k.on = on;
    putCloak(e.char, on, k.still);
    ctx.audio.play('steam_burst', { position: e.center, volume: on ? 0.3 : 0.7, pitch: on ? 1.9 : 1.5 });
    if (!on) ctx.fx.sparks(e.center, _b.set(0, 1, 0), 10, 0x9fd8ff);
  }

  // ---- Waiting --------------------------------------------------------------------------------------------------------

  tick(u: Unit, now: number): void {
    const { c } = this;
    const { s } = u;
    const e = s.e;
    if (u.step === 0) {
      u.step = 1;
      this.enrol(s);
      e.attacks = [];
      s.silent = true;
      u.until = now + WAIT_LIMIT;
      u.sawAt = now;
    }
    // On his way to the room with the doors, or in it, he lets you go by and waits for the doors (ambush.ts), unless you walk into him.
    const held = c.ambush.wants(s);
    const near = e.dist < (held ? BUMP : SPRING_AT) && e.hasLos;
    if (e.health < e.maxHealth || near || now >= u.until) {
      this.spring(s.squad);
      return;
    }
    if (e.dist < FAR_OFF) u.sawAt = now;
    if (!held && u.arrived && now - u.sawAt > FAR_FOR) {
      u.placed = u.arrived = false;
      u.sawAt = now;
    }
    if (!u.placed) {
      if (!(c.ambush.post(s, _a) || this.hide(s.seat, _a))) return;
      u.post.copy(_a);
      u.placed = true;
      this.wait(u, false);
    }
    if (u.pose) return;
    c.units.goTo(u, 1);
    if (u.arrived) this.wait(u, true);
  }

  private wait(u: Unit, on: boolean): void {
    if ((u.pose !== null) === on) return;
    u.pose = on ? 'crouch' : null;
    if (!on) pose(u.s.e, 'stand');
    u.s.e.thinkAt = 0;
    u.s.e.behaviourUntil = 0;
  }

  /** Somewhere on the ground the players use, near enough to matter, that they are not looking at. */
  private hide(seat: number, out: THREE.Vector3): boolean {
    const { books, o, posts, w } = this.c;
    for (const cell of books.hotCells(18)) {
      out.set(cell.x + (seat % 2 ? 1.6 : -1.6), cell.y, cell.z);
      const d = o.playerDistance(out);
      if (d < 12 || d > 34 || !w.ctx.world.nav.nearest(out, 2.5, out) || this.c.sappers.watched(out)) continue;
      return true;
    }
    return posts.farRoom(14, out);
  }

  /** Both of them at once, cloaks down, guns up. From here they are an ordinary pair with a trick. */
  spring(squad: Soldier['squad']): void {
    const { units } = this.c;
    for (const u of [...units.list]) {
      if (u.s.squad !== squad || u.kind !== 'cloaker') continue;
      const k = this.of(u.s) ?? this.enrol(u.s);
      this.wait(u, false);
      this.set(k, false);
      k.loudAt = this.c.w.now;
      u.s.silent = false;
      u.s.alertUntil = this.c.w.now + 6;
      u.s.notice = 1;
      units.stand(u);
    }
  }

  /** No longer one of the Commander's posts. His suit is his own and still works. */
  left(u: Unit): void {
    if (u.kind !== 'cloaker') return;
    u.s.silent = false;
  }

  // ---- The suit -------------------------------------------------------------------------------------------------------

  /** Every frame: a cloak that drops a third of a second late is a bug. */
  update(now: number): void {
    if (this.cloaks.length === 0) return;
    cloakClock(now);
    for (let i = this.cloaks.length - 1; i >= 0; i--) {
      const k = this.cloaks[i]!;
      const { s } = k;
      const e = s.e;
      const mine = this.c.o.soldierOf(e) === s;
      if (!mine || !e.alive || !s.fighting || e.downed) {
        if (mine) this.set(k, false);
        this.cloaks.splice(i, 1);
        continue;
      }
      if (s.firedAt > k.loudAt) k.loudAt = s.firedAt;
      if (e.health < k.health || e.burning > 0) k.loudAt = now;
      k.health = e.health;
      const still = Math.hypot(e.velocity.x, e.velocity.z) < STILL;
      const quiet = now - k.loudAt;
      if (k.on && quiet < 0.25) this.set(k, false);
      else if (!k.on && quiet > RECLOAK && !e.attack && s.state !== 'panicked') this.set(k, true);
      if (still !== k.still) {
        k.still = still;
        if (k.on) putCloak(e.char, true, still);
      }
    }
  }

  /** His body is going back in the pool, or to somebody else. */
  strip(s: Soldier): void {
    putCloak(s.e.char, false);
  }
}
