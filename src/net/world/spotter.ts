/**
 * The garrison's spotter drones on every screen (enemies/outpost/spotter.ts). They are the host's: launched, flown and lost there,
 * and any living player can be found by one. The host sends the whole list ten times a second on the unreliable lane while there
 * is one to see (once a second when only wrecks are left), and each guest flies copies of them, with the same lamp, beep and
 * sound, smoothed between two words. A player who arrives late gets the list as they come in, wrecks included.
 *
 *   side `SIDE.spotter`  host to guests: every drone's row (`SpotterRow`)
 *   spothit              guest to host: my rounds, blades or flame took `dmg` off drone `id` this frame
 *   spotpay              host to one guest: you brought one down
 *
 * A guest's blast needs no word of its own: it goes to the host as a blast on the machines does (claims.ts `vhit`), and the host
 * works out what it reached. `Claims.blasting` says whose it was.
 */
import type { SpotterDrones, SpotterRow } from '../../enemies/outpost/spotter';
import { ROW_LENGTH } from '../../enemies/outpost/spotter';
import type { Claims } from './claims';
import type { WorldContext, WorldModule } from './context';
import { ListParts, SIDE, sendList } from './sideList';

export type SpotterEvent =
  | { t: 'spothit'; id: number; dmg: number }
  | { t: 'spotpay' };

const SEND_MS = 100;
const WRECK_MS = 1000;
/** Empty lists sent after the last one, for a lane that loses packets. */
const LAST_WORDS = 4;
const HITS_PER_SECOND = 40;
const MOST_DAMAGE = 5000;
/** Metres from a guest's body at which its hit is still believed. */
const RANGE = 400;

export class SpotterNet implements WorldModule {
  /** For the proofs. */
  readonly stats = { sent: 0, heard: 0, hitsSent: 0, hitsTaken: 0, hitsRefused: 0, paid: 0 };
  private readonly parts = new ListParts();
  private readonly rate = new Map<string, { second: number; n: number }>();
  /** Guest: what this frame's hits come to, by drone. */
  private readonly owed = new Map<number, number>();
  private linked: SpotterDrones | null = null;
  private sentAt = -Infinity;
  private lastWords = 0;
  /** Host: the guest whose hit is being applied. */
  private acting: string | null = null;

  constructor(private readonly w: WorldContext, private readonly claims: Claims) {
    w.side(SIDE.spotter, value => this.listIn(value));
    w.router.host('spothit', (value, from, now) => this.hitIn(value, from, now));
    w.router.guest('spotpay', () => {
      this.stats.paid++;
      this.find()?.pay(null);
    });
  }

  /** Built with the enemies, after the world: found on first use and linked once. Null where there is no garrison. */
  private find(): SpotterDrones | null {
    if (this.linked) return this.linked;
    const spotter = (this.w.manager as unknown as { outpost?: { spotter?: SpotterDrones } | null } | undefined)?.outpost?.spotter;
    if (!spotter) return null;
    spotter.link = {
      hit: (id, amount) => { this.owed.set(id, (this.owed.get(id) ?? 0) + amount); },
      who: () => this.acting ?? this.claims.blasting,
      pay: to => { this.w.send({ t: 'spotpay' }, to); },
    };
    return this.linked = spotter;
  }

  update(now: number): void {
    const spotter = this.find();
    if (!spotter || !this.w.ready) return;
    if (!this.w.hosting) {
      const { time } = this.w.ctx;
      spotter.updateGuest(time.dt, time.elapsed);
      if (this.owed.size === 0) return;
      for (const [id, dmg] of this.owed) {
        this.w.send({ t: 'spothit', id, dmg: Math.min(MOST_DAMAGE, Math.round(dmg * 10) / 10) });
        this.stats.hitsSent++;
      }
      this.owed.clear();
      return;
    }
    if (now - this.sentAt < SEND_MS) return;
    const rows = spotter.rows();
    if (rows.length === 0) {
      if (this.lastWords <= 0) return;
      this.lastWords--;
    } else {
      // The last word on a drone that has come to rest is not the same news ten times a second.
      if (!spotter.active && !rows.some(r => r[1] !== WRECK) && now - this.sentAt < WRECK_MS) return;
      this.lastWords = LAST_WORDS;
    }
    this.sentAt = now;
    this.stats.sent++;
    sendList(this.w, SIDE.spotter, Math.round(now), rows);
  }

  /** Host: a player who has just arrived sees what is in the air, and what lies on the floor. */
  catchUp(id: string): void {
    const rows = this.w.hosting ? this.find()?.rows() ?? [] : [];
    if (rows.length > 0) sendList(this.w, SIDE.spotter, Math.round(performance.now()), rows, id);
  }

  private listIn(value: unknown): void {
    const got = this.parts.take(value);
    if (!got) return;
    const rows: SpotterRow[] = [];
    for (const row of got.list.slice(0, 8)) {
      if (!Array.isArray(row) || row.length !== ROW_LENGTH || !row.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6)) continue;
      if (Number.isInteger(row[0]) && row[0] > 0) rows.push(row as SpotterRow);
    }
    this.stats.heard++;
    this.find()?.adopt(rows);
  }

  private hitIn(value: Extract<SpotterEvent, { t: 'spothit' }>, from: string, now: number): void {
    const spotter = this.find();
    const remote = this.w.sender(from, now);
    if (!spotter || !remote || this.w.life(from).down || !Number.isInteger(value.id) || !Number.isFinite(value.dmg) || value.dmg <= 0) return void this.stats.hitsRefused++;
    let r = this.rate.get(from);
    if (!r) this.rate.set(from, r = { second: 0, n: 0 });
    const second = Math.floor(now / 1000);
    if (second !== r.second) { r.second = second; r.n = 0; }
    const drone = spotter.all.find(d => d.id === value.id && d.alive);
    if (++r.n > HITS_PER_SECOND || !drone || drone.pos.distanceTo(remote.char.root.position) > RANGE) return void this.stats.hitsRefused++;
    this.acting = from;
    try {
      drone.jolt(null, Math.min(60, value.dmg));
      if (spotter.damage(value.id, Math.min(MOST_DAMAGE, value.dmg))) this.stats.hitsTaken++;
    } finally {
      this.acting = null;
    }
  }

  forgetPeer(id: string): void {
    this.rate.delete(id);
  }

  dispose(): void {
    if (this.linked) this.linked.link = null;
    this.linked = null;
  }
}

/** The row's phase for a wreck (spotter.ts `PHASES`). */
const WRECK = 7;

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const SPOTTER_WIRE: import('../pressure').WireClasses<SpotterEvent> = { spothit: 'fact', spotpay: 'fact' };
