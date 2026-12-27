/**
 * The world that breaks, shared: barrels, fuel tanks and the breakable props (windows, monitors, copiers, racks, chairs).
 * The objects and every rule are world/objects.ts and world/breakables.ts; this is their wire (`PropLink`).
 *
 * The host decides. A thing breaks once, for everyone, by its number in the map's list (the map is built from one seed, so the
 * lists match on every screen).
 *  - A guest tells the host what its own shots (`hit`, added up per frame) and blasts (`blast`) reached. What its own hit breaks
 *    it breaks at once on its own screen, as a guess; the host's `break` confirms it. A guess the host has not confirmed in
 *    `GUESS_MS` asks for the host's whole state (`ask`), which puts it right.
 *  - The host applies a guest's hit to its own copy, as that guest's doing (kill credit, credit.ts), and tells every guest what
 *    broke (`break`), which barrels came back (`restore`), which chairs flew (`knock`) and where they came to rest (`rest`).
 *  - On a guest a barrel or an exploding prop is drawn and felt, never counted: the host's copy hurt the enemies. Each player's
 *    own game works out what the blast does to that player (damage, push, shake) from where they really stand (`feel`).
 *  - A guest whose world comes up late gets the lot (`state`): what is broken, and where the moved chairs lie.
 *  - Facing knocked off the walls (`face`, world/facing.ts) goes both ways as the cells that are gone, a few times a second: a guest
 *    sends what its own rounds took off, the host adds it to its own and tells everyone. Only the look is at stake.
 *  - The map's timed machinery (crushers, live plates, gantries) runs on the host's clock on every screen, and the reactor is in
 *    the state the host's waves put it in (`clock`, every `CLOCK_MS` and at once when the reactor changes).
 */
import * as THREE from 'three';
import { MODES } from '../../world/furniture';
import type { GlassMark, GlassUpdate } from '../../world/glassPane';
import type { PropLink, PropSet, PropState } from '../../world/breakables';
import type { DoorState } from '../../world/map/office/doors';
import type { Objects } from '../../world/objects';
import type { WorldContext, WorldModule } from './context';
import type { Credit } from './credit';
import type { Targeting } from './targeting';
import { validVec, type Vec } from './wire';

/**
 * Guest to host: `hit` (set 'x' explosive, 'b' prop, 'c' parked car, 't' street tree or 'g' window cleaners' cradle, by `id`), `blast`, `bump` (movement), `pane` (structural glass), `ask`.
 * The host sends structural glass breaks by cluster and node key, grouped in `panes`.
 * Host to guests: `break` (`f`: parts of the furniture that came away, a number and a mode in one, world/furniture.ts), `restore` (explosive `id` is back), `knock` (chair `id` thrown at `v`), `rest` (chair `id` lies at
 * `p`, turned `q`), `state` (`x`: explosives gone, `b`: props broken, `chairs`: moved chairs), `clock` (`now`: the host's world
 * clock in seconds, `reactor`: its state), `car` (`cars`: parked cars as they are now), `cradle` (`cradles`: the same for the cradles), `tree` (`trees`: street trees as they are now), `table` (`tables`: tables that went over or broke), `rebuild` (restore all Badlands structures).
 */
export type PropEvent = {
  t: 'prop'; op: 'door' | 'face' | 'pane' | 'bump' | 'hit' | 'blast' | 'ask' | 'break' | 'restore' | 'knock' | 'rest' | 'state' | 'clock' | 'rebuild' | 'car' | 'tree' | 'cradle' | 'table';
  /** Parked cars that changed, or in a `state` all that have (world/cars.ts `row`). */
  cars?: number[][];
  /** Window cleaners' cradles, as the cars (world/cradles.ts `row`). */
  cradles?: number[][];
  /** Tables thrown over or shot to bits (world/flipTables.ts `row`). */
  tables?: number[][];
  face?: [number, string][];
  pane?: string; panes?: string[]; holes?: GlassUpdate[];
  side?: number; doors?: DoorState[]; rush?: boolean; moving?: number[];
  now?: number; reactor?: string;
  /** Street trees as the host has them, a row of numbers each (world/trees.ts `row`). */
  trees?: number[][];
  set?: PropSet; id?: number; amount?: number; source?: string; at?: Vec; r?: number; v?: Vec; p?: Vec; q?: number[];
  f?: number[];
  x?: number[]; b?: number[]; chairs?: [number, number[], number[]][];
};

/** A guess (this game's own hit broke it here) waits this long for the host's word before asking for the host's state. */
const GUESS_MS = 2500;
const ASK_EVERY_MS = 3000;
/** Host: what one guest may send a second: hits (a flamethrower, a pellet gun on a row of monitors) and blasts. */
const HITS_PER_SECOND = 300;
const BLASTS_PER_SECOND = 40;
/** Host: the most one hit or blast counts for, and how far from the sender's body its target may be. */
const MOST = 5000;
const REACH = 450;
/** Host: chair throws told to guests a second, at most (a blast in an office moves dozens). */
const KNOCKS_PER_SECOND = 90;
/** Includes the pose interpolation delay and a fast dash between pose updates. */
const CONTACT_REACH = 7;
const BUMPS_PER_SECOND = 24;
/** Host: how often guests are told its world clock, and how far a guest's may be off before it jumps instead of easing. */
const CLOCK_MS = 2000;
const CLOCK_SNAP = 0.75;
/** Tiles of facing in one message, and how often a game sends them. */
const FACES = 48;
const FACE_MS = 120;
const REACTOR = ['stable', 'unstable', 'critical'];
/** A `break` of set 'b' from here up is about fire on an office door leaf, by its slot, not a prop. */
const DOOR_FIRES = 500_000;
/** Entries in a `state` list, at most. */
const LIST = 4096;

interface Felt { at: THREE.Vector3; radius: number; damage: number; kind: 'barrel' | 'tank'; source: string }

const validPanes = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= LIST && v.every(id => typeof id === 'string' && id.length <= 256);
const faces = (rows: unknown): [number, string][] =>
  (Array.isArray(rows) && rows.length <= FACES ? rows.filter(r => Array.isArray(r) && r.length === 2 && Number.isInteger(r[0]) && r[0] >= 0 && typeof r[1] === 'string' && r[1].length === 57) : []);
const ints = (list: unknown): number[] | null =>
  (Array.isArray(list) && list.length <= LIST && list.every(n => Number.isInteger(n) && n >= 0 && n < 1e6) ? list as number[] : null);
const rows = (list: unknown): number[][] => (Array.isArray(list) && list.length <= 64 ? list.filter(r => ints(r)?.length) : []);
const nums = (list: unknown, n: number): list is number[] => Array.isArray(list) && list.length === n && list.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5);

/** Rows of world/cars.ts: every number whole and in range, or the row is dropped. */
const cars = (rows: unknown): number[][] =>
  (Array.isArray(rows) && rows.length <= 256 ? rows.filter(r => nums(r, 17) && r.slice(0, 10).every(n => Number.isInteger(n) && n >= 0)) : []);

/** Rows of world/cradles.ts. */
const cradles = (rows: unknown): number[][] =>
  (Array.isArray(rows) && rows.length <= 64 ? rows.filter(r => nums(r, 12) && r.slice(0, 5).every(n => Number.isInteger(n) && n >= 0)) : []);

function glassUpdates(rows: unknown): GlassUpdate[] {
  if (!Array.isArray(rows) || rows.length > LIST) return [];
  return rows.filter(row => Array.isArray(row) && row.length === 2 && nums(row[1], 4)
    && (typeof row[0] === 'string' ? row[0].length <= 256 : Number.isInteger(row[0]) && row[0] >= 0));
}

export class Props implements WorldModule, PropLink {
  /** For the proofs and the tests. */
  readonly stats = { hits: 0, blasts: 0, breaks: 0, got: 0, guesses: 0, asks: 0, refused: 0, states: 0 };
  /** Guest: true while a world blast is being felt, so the player takes its damage (`CoopWorld.allowsLocalDamage`). */
  feeling = false;
  get remotes(): PropLink['remotes'] { return this.w.session.remotes; }
  private objects: Objects | null = null;
  /** Guest: this frame's hits, added up per target and gun. */
  private readonly outbox = new Map<string, { set: PropSet; id: number; amount: number; source: string }>();
  /** Guest: what this game broke ahead of the host's word, and when. */
  private readonly guesses = new Map<string, number>();
  private readonly felt: Felt[] = [];
  private lastAsk = -Infinity;
  /** Host: each guest's allowance this second. */
  private readonly spent = new Map<string, { second: number; hits: number; blasts: number; asks: number; bumps: number }>();
  private knocks = 0;
  private knockSecond = 0;
  private nextClock = 0;
  private nextFace = 0;
  private readonly spot = new THREE.Vector3();
  private readonly brokenGlass: string[] = [];
  /** Host: parts of the furniture that came away this frame. */
  private readonly parts: number[] = [];
  private readonly trees: number[][] = [];

  constructor(private readonly w: WorldContext, private readonly credit: Credit, private readonly targeting: Targeting) {
    w.router.both('prop', (value, from, now) => (w.hosting ? this.hostIn(value, from, now) : this.guestIn(value)));
    if (w.hosting) w.listen('badlands:structures_reset', () => {
      if (w.session.match.mode !== 'badlands') return;
      // A pane broken earlier in this frame must not be sent after the rebuild.
      this.brokenGlass.length = 0;
      this.tell({ t: 'prop', op: 'rebuild' });
    });
  }

  get guest(): boolean { return !this.w.hosting; }

  /** The map is up: the barrels and the props are on the wire from here. */
  begin(): void {
    const objects = this.w.ctx.world?.objects as Objects | undefined;
    if (!objects || !('net' in objects)) return;
    this.objects = objects;
    objects.net = this;
    objects.facing.tracking = true;
    if (objects.destruction) objects.destruction.glassLink = {
      guest: this.guest,
      request: (pane, at, amount, source) => {
        if (!this.w.ready) return false;
        this.tell({ t: 'prop', op: 'pane', pane, at: at.toArray() as Vec, amount, source: source?.slice(0, 32) });
        return true;
      },
      guessed: pane => {
        this.stats.guesses++;
        this.guesses.set('pane' + pane, performance.now());
      },
      broke: pane => this.brokenGlass.push(pane),
      pierced: (key, mark) => this.pierced(key, mark),
    };
    if (objects.doors) objects.doors.link = {
      guest: this.guest,
      remotes: this.w.session.remotes,
      change: state => this.tell({ t: 'prop', op: 'door', doors: [state] }),
      burn: (slot, on) => this.broke('b', DOOR_FIRES + slot, on ? 'lit' : 'doused'),
      request: (id, side, at, amount, source) => this.tell({ t: 'prop', op: 'door', id, side, at: at.toArray() as Vec, amount, source }),
    };
  }

  forgetPeer(id: string): void { this.spent.delete(id); }

  dispose(): void {
    if (this.objects) {
      if (this.objects.doors) this.objects.doors.link = null;
      if (this.objects.destruction) this.objects.destruction.glassLink = null;
      this.objects.net = null;
      this.objects.facing.tracking = false;
      this.objects.clockSkew = 0;
    }
    this.objects = null;
  }

  // ---- PropLink: what the objects tell the wire ----------------------------------------------------------------

  pierced(id: number | string, mark: GlassMark): void {
    this.tell({ t: 'prop', op: 'pane', holes: [[id, mark]] });
  }

  hit(set: PropSet, id: number, amount: number, source: string, at?: THREE.Vector3): void {
    // Do not sum spatially distinct glass hits into a single heavy hit.
    if (at && this.w.ready) {
      this.stats.hits++;
      this.tell({ t: 'prop', op: 'hit', set, id, at: at.toArray() as Vec, amount: Math.min(MOST, amount), source: source.slice(0, 32) });
      return;
    }
    const key = `${set}${id}|${source}`;
    const held = this.outbox.get(key);
    if (held) held.amount += amount;
    else this.outbox.set(key, { set, id, amount, source });
  }

  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void {
    if (!this.w.ready) return;
    this.stats.blasts++;
    this.w.send({ t: 'prop', op: 'blast', at: center.toArray() as Vec, r: radius, amount, source });
  }

  requestBump(id: number, velocity: THREE.Vector3, rush: boolean): boolean {
    if (!this.guest || !this.w.ready) return false;
    // Only horizontal direction and speed matter. Higher speeds already saturate a chair's kick.
    const scale = Math.min(1, 40 / Math.hypot(velocity.x, velocity.z));
    this.tell({ t: 'prop', op: 'bump', id, v: [velocity.x * scale, 0, velocity.z * scale], rush });
    return true;
  }

  guessed(set: 'x' | 'b' | 'f' | 'chair', id: number): void {
    this.stats.guesses++;
    this.guesses.set(set + id, performance.now());
  }

  feel(center: THREE.Vector3, radius: number, damage: number, kind: 'barrel' | 'tank', source: string): void {
    // Next frame, from the world's own update: this can be called from inside the guest's own blast, and a blast inside a blast waits.
    if (this.felt.length < 64) this.felt.push({ at: center.clone(), radius, damage, kind, source });
  }

  broke(set: 'x' | 'b', id: number, source: string): void {
    this.stats.breaks++;
    this.tell({ t: 'prop', op: 'break', set, id, source: source.slice(0, 32) });
  }

  cars(rows: number[][]): void { this.tell({ t: 'prop', op: 'car', cars: rows }); }

  cradles(rows: number[][]): void { this.tell({ t: 'prop', op: 'cradle', cradles: rows }); }

  tables(rows: number[][]): void { this.tell({ t: 'prop', op: 'table', tables: rows }); }

  parted(code: number): void {
    this.stats.breaks++;
    this.parts.push(code);
  }

  tree(row: number[]): void { this.trees.push(row); }

  feelHere(run: () => void): void {
    this.feeling = true;
    try { run(); } finally { this.feeling = false; }
  }

  restored(id: number): void {
    this.tell({ t: 'prop', op: 'restore', id });
  }

  knocked(id: number, velocity: THREE.Vector3): void {
    const second = Math.floor(performance.now() / 1000);
    if (second !== this.knockSecond) { this.knockSecond = second; this.knocks = 0; }
    // Over the cap a chair's throw is not told; where it comes to rest still is.
    if (++this.knocks <= KNOCKS_PER_SECOND) this.tell({ t: 'prop', op: 'knock', id, v: velocity.toArray().map(n => Math.round(n * 100) / 100) as Vec });
  }

  rested(id: number, p: THREE.Vector3, q: THREE.Quaternion): void {
    this.tell({ t: 'prop', op: 'rest', id, p: p.toArray().map(n => Math.round(n * 1000) / 1000) as Vec, q: q.toArray().map(n => Math.round(n * 10000) / 10000) });
  }

  owner(): string | null { return this.credit.crediting; }

  as<T>(owner: string | null, run: () => T): T {
    const before = this.credit.as(owner);
    try { return run(); } finally { this.credit.as(before); }
  }

  anyoneNear(at: THREE.Vector3, radius: number): boolean {
    for (const target of this.targeting.players()) if (target.player.position.distanceTo(at) < radius) return true;
    return false;
  }

  reactor(): void {
    // The state is set after this returns: the clock goes out on the next frame, with it.
    this.nextClock = 0;
  }

  private tell(event: PropEvent, to?: string): void {
    if (this.w.ready) this.w.send(event, to);
  }

  private clock(to?: string): void {
    const o = this.objects;
    if (o) this.tell({ t: 'prop', op: 'clock', now: Math.round(this.w.ctx.time.elapsed * 1000) / 1000, reactor: o.reactorNow }, to);
  }

  // ---- frame ---------------------------------------------------------------------------------------------------

  update(now: number): void {
    if (this.objects && this.w.ready && now >= this.nextFace) {
      this.nextFace = now + FACE_MS;
      const face = this.objects.facing.drain(FACES);
      if (face.length) this.tell({ t: 'prop', op: 'face', face });
    }
    if (this.w.hosting) {
      if (this.brokenGlass.length) {
        for (let i = 0; i < this.brokenGlass.length; i += 64) this.tell({ t: 'prop', op: 'pane', panes: this.brokenGlass.slice(i, i + 64) });
        this.brokenGlass.length = 0;
      }
      for (let i = 0; i < this.parts.length; i += 128) this.tell({ t: 'prop', op: 'break', f: this.parts.slice(i, i + 128) });
      this.parts.length = 0;
      if (this.trees.length) this.tell({ t: 'prop', op: 'tree', trees: this.trees.splice(0) });
      if (now >= this.nextClock) {
        this.nextClock = now + CLOCK_MS;
        this.clock();
      }
      return;
    }
    if (this.w.ready && this.outbox.size) {
      for (const h of this.outbox.values()) {
        this.stats.hits++;
        this.w.send({ t: 'prop', op: 'hit', set: h.set, id: h.id, amount: Math.min(MOST, h.amount), source: h.source.slice(0, 32) });
      }
      this.outbox.clear();
    } else if (this.outbox.size > 512) {
      this.outbox.clear();
    }
    // What the host's barrels and props did to this player, worked out here from where the player really is.
    if (this.felt.length) {
      const combat = this.w.ctx.combat;
      for (const f of this.felt.splice(0)) {
        this.feeling = true;
        // The same blast combat makes of a map explosive in a solo game ('barrel', whatever went off), for this player alone.
        try { combat.explode(f.at, { radius: f.radius, damage: f.damage, kind: 'barrel', source: f.source, team: 'player', worldObject: true, playerOnly: true }); }
        finally { this.feeling = false; }
      }
    }
    // A guess the host never confirmed: ask for the host's state, which stands the thing up again or knocks down what is missing.
    let stale = false;
    for (const at of this.guesses.values()) if (now - at > GUESS_MS) stale = true;
    if (this.w.ready && stale && now - this.lastAsk > ASK_EVERY_MS) {
      // The answer is the host's whole state, which settles every guess at once.
      this.guesses.clear();
      this.lastAsk = now;
      this.stats.asks++;
      this.w.send({ t: 'prop', op: 'ask' });
    }
  }

  // ---- host ----------------------------------------------------------------------------------------------------

  /** Host: a guest whose world has just come up is told the world as broken as it is. */
  catchUp(id: string): void {
    const o = this.objects;
    if (!o) return;
    const props: PropState = o.props.state();
    this.stats.states++;
    const holes = [...o.props.glassHoles(), ...(o.destruction?.glassHoles() ?? [])];
    this.tell({ t: 'prop', op: 'state', holes, x: o.deadExplosives(), b: props.dead, f: props.parts, tables: o.tables?.state(), trees: o.props.trees.state(), chairs: props.chairs, moving: props.moving, panes: o.destruction?.brokenPanes(), doors: o.doors?.doors.map(d => d.state()), cars: o.cars?.state(), cradles: o.cradles?.state() }, id);
    // The first of these clears what the guest had, the rest add to it.
    const face = o.facing.state();
    for (let i = 0; i === 0 || i < face.length; i += FACES) this.tell({ t: 'prop', op: 'face', face: face.slice(i, i + FACES), now: i }, id);
    this.clock(id);
  }

  private allowance(from: string, now: number) {
    const second = Math.floor(now / 1000);
    let a = this.spent.get(from);
    if (!a || a.second !== second) this.spent.set(from, a = { second, hits: 0, blasts: 0, asks: 0, bumps: 0 });
    return a;
  }

  private hostIn(value: PropEvent, from: string, now: number): void {
    const o = this.objects;
    const sender = this.w.sender(from, now);
    if (!o || !sender) return;
    const allowance = this.allowance(from, now);
    if (value.op === 'ask') {
      if (++allowance.asks <= 1) this.catchUp(from);
      return;
    }
    const amount = typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount > 0 ? Math.min(MOST, value.amount) : 0;
    const source = typeof value.source === 'string' ? value.source.slice(0, 32) : '';
    const body = sender.char.root.position;
    if (this.w.life(from).down) return void this.stats.refused++;
    if (value.op === 'pane') {
      const key = value.pane;
      const contact = value.amount === undefined && value.source === undefined;
      const reach = contact ? CONTACT_REACH : REACH;
      if (++allowance.hits > HITS_PER_SECOND || typeof key !== 'string' || key.length > 256 || !validVec(value.at)
        || (!contact && (!amount || !source)) || body.distanceToSquared(this.spot.set(...value.at)) > reach ** 2
        || !this.as(from, () => o.destruction.hostPane(key, this.spot, contact ? undefined : amount, source))) return void this.stats.refused++;
      this.stats.got++;
      return;
    }
    if (value.op === 'face') {
      const rows = faces(value.face);
      if (++allowance.hits > HITS_PER_SECOND || !rows.length) return void this.stats.refused++;
      this.stats.got++;
      o.facing.adopt(rows, false, true);
      return;
    }
    if (value.op === 'bump') {
      const prop = Number.isInteger(value.id) ? o.props.props[value.id!] : undefined;
      if (++allowance.bumps > BUMPS_PER_SECOND || !prop?.alive || !prop.collider || typeof value.rush !== 'boolean'
        || !validVec(value.v) || value.v[1] !== 0 || Math.hypot(value.v[0], value.v[2]) > 40.01
        || body.distanceToSquared(prop.p) > CONTACT_REACH ** 2) return void this.stats.refused++;
      const velocity = this.spot.set(...value.v);
      // The host computes the kick and decides which props give way using the same rules as solo.
      if (!this.as(from, () => o.props.bump(prop.collider, velocity, value.rush!))) return void this.stats.refused++;
      this.stats.got++;
      return;
    }
    if (!amount || !source) return void this.stats.refused++;
    if (value.op === 'door') {
      if (!o.doors || !Number.isInteger(value.id) || !validVec(value.at) || ![-1, 0, 1].includes(value.side!) || ++allowance.hits > HITS_PER_SECOND) return;
      o.doors.hostRequest(value.id!, value.side!, this.spot.set(...value.at), body, amount, source);
    } else if (value.op === 'hit') {
      const id = value.id;
      const at = !Number.isInteger(id) ? undefined : value.set === 'x' ? o.explosives[id!]?.pos : value.set === 'b' ? o.props.props[id!]?.p : value.set === 'f' ? o.props.parts.parts[id!]?.c : value.set === 'c' ? o.cars.cars[id!]?.pos : value.set === 't' ? o.props.trees.trees[id!]?.boughs[0]?.at : value.set === 'g' ? o.cradles.at(id!) : undefined;
      if (!at || at.distanceTo(body) > REACH || ++allowance.hits > HITS_PER_SECOND) return void this.stats.refused++;
      this.stats.got++;
      const contact = validVec(value.at) ? this.spot.set(...value.at) : undefined;
      this.as(from, () => o.hostHit(value.set!, id!, amount, source, body, contact));
    } else if (value.op === 'blast') {
      if (!validVec(value.at) || typeof value.r !== 'number' || !(value.r > 0 && value.r <= 60) || ++allowance.blasts > BLASTS_PER_SECOND) return void this.stats.refused++;
      const at = this.spot.set(...value.at);
      if (at.distanceTo(body) > REACH) return void this.stats.refused++;
      this.stats.got++;
      this.as(from, () => o.hostBlast(at, value.r!, amount, source));
    }
  }

  // ---- guest ---------------------------------------------------------------------------------------------------

  private guestIn(value: PropEvent): void {
    const o = this.objects;
    if (!o) return;
    const id = Number.isInteger(value.id) && value.id! >= 0 ? value.id! : -1;
    if ((value.op === 'state' || value.op === 'door') && o.doors && Array.isArray(value.doors) && value.doors.length <= o.doors.doors.length) {
      for (const row of value.doors) o.doors.adopt(row, value.op === 'state');
    }
    switch (value.op) {
      case 'rebuild': {
        if (this.w.session.match.mode !== 'badlands') return;
        this.guesses.clear();
        this.outbox.clear();
        this.felt.length = 0;
        o.reset();
        this.w.ctx.hud.feed('BADLANDS STRUCTURES RESTORED', '#38e8ff');
        return;
      }
      case 'face':
        o.facing.adopt(faces(value.face), value.now === 0);
        return;
      case 'pane': {
        for (const [key, mark] of glassUpdates(value.holes)) {
          this.guesses.delete((typeof key === 'number' ? 'b' : 'pane') + key);
          if (typeof key === 'number') o.props.adoptHole(key, mark, true);
          else o.destruction?.adoptHole(key, mark, true);
        }
        if (!validPanes(value.panes)) return;
        for (const key of value.panes) this.guesses.delete('pane' + key);
        o.destruction?.adoptPanes(value.panes, false);
        return;
      }
      case 'break': {
        for (const code of ints(value.f) ?? []) {
          this.stats.got++;
          this.guesses.delete('f' + Math.floor(code / MODES));
          o.props.parts.partById(code);
        }
        if (id < 0 || (value.set !== 'x' && value.set !== 'b')) return;
        this.stats.got++;
        this.guesses.delete(value.set + id);
        if (value.set === 'b') this.guesses.delete('chair' + id);
        const source = typeof value.source === 'string' ? value.source.slice(0, 32) : '';
        if (id >= DOOR_FIRES) { if (value.set === 'b') o.doors?.burnById(id - DOOR_FIRES, source === 'lit'); return; }
        if (value.set === 'x') o.detonateById(id, source);
        else o.props.breakById(id, source);
        return;
      }
      case 'car':
        for (const row of cars(value.cars)) o.cars.adopt(row);
        return;
      case 'cradle':
        for (const row of cradles(value.cradles)) o.cradles.adopt(row);
        return;
      case 'table': for (const row of rows(value.tables)) o.tables?.adopt(row); return;
      case 'tree': for (const row of rows(value.trees)) o.props.trees.adopt(row, false); return;
      case 'restore': if (id >= 0) o.restoreById(id); return;
      case 'knock': {
        if (id < 0 || !validVec(value.v) || value.v.some(n => Math.abs(n) > 40)) return;
        // The initiating player already heard and simulated this kick. The host supplies its final pose.
        if (!this.guesses.delete('chair' + id)) o.props.knockById(id, this.spot.set(...value.v));
        return;
      }
      case 'rest': {
        if (id < 0 || !validVec(value.p) || !nums(value.q, 4)) return;
        this.guesses.delete('chair' + id);
        o.props.restById(id, this.spot.set(...value.p), new THREE.Quaternion().fromArray(value.q).normalize());
        return;
      }
      case 'clock': {
        if (typeof value.now !== 'number' || !Number.isFinite(value.now) || value.now < 0) return;
        // Ease onto the host's clock (the message's own delay jitters by a few ms); a real gap (a late join, a stall) jumps.
        const want = value.now - this.w.ctx.time.elapsed;
        o.clockSkew = Math.abs(want - o.clockSkew) > CLOCK_SNAP ? want : o.clockSkew + (want - o.clockSkew) * 0.2;
        if (typeof value.reactor === 'string' && REACTOR.includes(value.reactor)) o.setReactorState(value.reactor as Parameters<Objects['setReactorState']>[0]);
        return;
      }
      case 'state': {
        const x = ints(value.x), b = ints(value.b);
        if (!x || !b || !Array.isArray(value.chairs) || value.chairs.length > LIST) return;
        const chairs = value.chairs.filter(c => Array.isArray(c) && Number.isInteger(c[0]) && c[0] >= 0 && nums(c[1], 3) && nums(c[2], 4));
        this.stats.states++;
        this.guesses.clear();
        o.adoptExplosives(x);
        o.cars?.adoptAll(cars(value.cars));
        o.cradles?.adoptAll(cradles(value.cradles));
        const holes = new Map(glassUpdates(value.holes));
        if (validPanes(value.panes)) o.destruction?.adoptPanes(value.panes, true, holes);
        // Before the furniture: what came off a table lies about where the table is.
        o.tables?.adoptAll(rows(value.tables));
        o.props.adopt({ dead: b, chairs, moving: ints(value.moving) ?? [], parts: ints(value.f) ?? [] }, holes);
        for (const row of rows(value.trees)) o.props.trees.adopt(row, true);
        for (const [key, mark] of holes) {
          if (typeof key === 'number') o.props.adoptHole(key, mark, false);
          else o.destruction?.adoptHole(key, mark, false);
        }
        return;
      }
    }
  }
}

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const PROPS_WIRE: import('../pressure').WireClasses<PropEvent> = { prop: 'fact' };
