/**
 * Elite Troops on every screen: what they do that nothing else carries (docs/notes/elite-coop.md).
 *
 * Host to guests:
 * - `egear`: what each Elite wears from an adaptation, once per man per guest and again when it changes;
 * - `epose`: the survival motion a man is in (roll, extinguisher, drag, warning...), when it changes;
 * - `erel`: he starts a reload (or it is called off);
 * - `edes`: a warning begins (who at whom), he turned back, or the player stopped it;
 * - `emercy`: the mercy shot landed;
 * - `efrag`: an Elite picked up a player's frag: it is gone from every screen;
 * - `emove`: an Advisor starts, ends or lands (or misses) a move, or an ordinary soldier goes over a desk (outpost/vault.ts);
 * - `ewipe`: a whole Advisor team is dead (the banner).
 * Guest to host:
 * - `eflash`: my flash shell went off here (it counts against their shutters and stops an execution).
 *
 * The game side (what is read off a man, and how a copy shows it) is enemies/outpost/elite/coop.ts, coopPuppet.ts and
 * coopMoves.ts.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../characters/rig';
import type { Enemy } from '../../enemies/Enemy';
import type { Outpost } from '../../enemies/outpost';
import type { Soldier } from '../../enemies/outpost/soldier';
import { applyGear, eachPose, freshMove, HELD, MOVE_KINDS, POSES, readGear, readMove, type MoveView, type PoseName, type PoseView } from '../../enemies/outpost/elite/coop';
import { EliteMoves } from '../../enemies/outpost/elite/coopMoves';
import { ElitePuppets, guestShots } from '../../enemies/outpost/elite/coopPuppet';
import { WIPE, WIPE_BANNER } from '../../enemies/outpost/elite/adv/wipe';
import { reloadElite } from '../../enemies/outpost/elite/dress';
import { isEliteId } from '../../enemies/outpost/elite/plan';
import { mercyBlood } from '../../enemies/outpost/elite/survivalFx';
import { FLASH } from '../../weapons/mattock';
import type { WorldContext, WorldModule } from './context';
import type { Credit } from './credit';
import type { Replicas } from './replicas';
import { HostTime, hostStamp } from './hostTime';
import { validVec, type Vec } from './wire';

type DeserterNews = 'warn' | 'comply' | 'shot' | 'saved';
const NEWS: readonly DeserterNews[] = ['warn', 'comply', 'shot', 'saved'];

export type EliteEvent =
  /** `[uid, bits]` (elite/coop.ts `GEAR`). */
  | { t: 'egear'; list: [number, number][] }
  /** `p` indexes `POSES`; `s` seconds into it when sent; `o` the other man's uid; `ht` the host's clock. */
  | { t: 'epose'; uid: number; p: number; s: number; o?: number; ht: number }
  /** A reload of `s` seconds starts (0: the one running is called off). */
  | { t: 'erel'; uid: number; s: number }
  | { t: 'edes'; uid: number; o: number; k: DeserterNews }
  | { t: 'emercy'; uid: number; o: number }
  /** The frag numbered `tag` by the player in `slot` was taken. */
  | { t: 'efrag'; slot: number; tag: number }
  /**
   * An Advisor's move (`k` indexes `MOVE_KINDS`, 0 is over): `s` seconds into it, `m` mirrored, `to` the canister's spot,
   * `h` and `l` the vaulting hand's place and the cover's height, `f` a leap's flight, `o` the patient, `w` a kick that
   * missed, `x` one that landed.
   */
  | { t: 'emove'; uid: number; k: number; s: number; ht: number; m?: 1; to?: Vec; h?: Vec; l?: number; f?: number; o?: number; w?: 1; x?: 1 }
  | { t: 'ewipe' }
  /** Guest to host: my flash shell burst at `at`. */
  | { t: 'eflash'; at: Vec };

/** Ms between looks at the gear, and men named in one batch of it. */
const GEAR_EVERY = 200;
const GEAR_BATCH = 24;
/** The most men a state is kept for on either side. */
const MOST = 64;
/** Flash shells a guest may report a second, and how far from them one may burst. */
const FLASHES_PER_SECOND = 4;
const FLASH_REACH = FLASH.range + 20;

const uid = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffffffff;
const span = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const round = (n: number): number => Math.round(n * 100) / 100;

interface Sent { p: PoseName; other: number; start: number }
interface SentMove { start: number; whiff: boolean; hit: boolean; event: Extract<EliteEvent, { t: 'emove' }> }
interface Lobbyist { id: string; host: boolean; away?: boolean; slot: number }

const _head = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _at = new THREE.Vector3();
const _move = freshMove();
const pack = (v: THREE.Vector3): Vec => [round(v.x), round(v.y), round(v.z)];

export class EliteNet implements WorldModule {
  /** Guest: the copies' motions, and the Advisors' moves. */
  readonly puppets: ElitePuppets;
  readonly moves: EliteMoves;
  /** Host: the move each Advisor was last said to be in. */
  private readonly sentMoves = new Map<number, SentMove>();
  private readonly seenMoves = new Set<number>();
  /** Guest: seconds until the wipe's banner, or -1. */
  private bannerIn = -1;
  /** For the proofs: events sent (a host) and taken (a guest), by type. */
  readonly counts: Record<string, number> = {};

  /** Host: the motion each man was last said to be in. */
  private readonly poses = new Map<number, Sent>();
  private readonly seenPoses = new Set<number>();
  /** Host: each man's reload as last said (his `reloadUntil`). */
  private readonly reloads = new Map<number, number>();
  /** Host: the gear each guest has been told of, by uid. */
  private readonly gear = new Map<string, Map<number, number>>();
  private gearAt = 0;
  private readonly flashes = new Map<string, { second: number; n: number }>();
  private readonly downs = new Map<string, boolean>();
  private readonly clock = new HostTime();

  constructor(private readonly w: WorldContext, private readonly replicas: Replicas, private readonly credit: Pick<Credit, 'as'>) {
    this.moves = new EliteMoves(w.ctx, {
      chest: (id, out) => this.lookedAt(id, out, 1),
      enemy: id => this.replicas.enemy(id),
      glint: (at, color, size, seconds, follow) => this.w.manager.aiWorld?.telegraphs.glint(at, color, size, seconds, follow),
    });
    this.puppets = new ElitePuppets(w.ctx, id => this.replicas.enemy(id), (id, out) => this.lookedAt(id, out, 1.6), id => this.moves.busy(id));
    w.router.guest('emove', (value, _from, now) => this.moveIn(value, now));
    w.router.guest('ewipe', () => { this.took('ewipe'); this.bannerIn = WIPE.banner; });
    w.router.guest('egear', value => this.gearIn(value));
    w.router.guest('epose', (value, _from, now) => this.poseIn(value, now));
    w.router.guest('erel', value => this.reloadIn(value));
    w.router.guest('edes', value => this.deserterIn(value));
    w.router.guest('emercy', value => this.mercyIn(value));
    w.router.guest('efrag', value => this.fragIn(value));
    w.router.host('eflash', (value, from, now) => this.flashIn(value, from, now));
    if (w.hosting) {
      w.listen('elite:deserter', news => {
        if (news.what === 'chase' || !w.ready) return;
        // Before the shot's own event (attacks.ts) in this frame's batch, so a copy knows he turned back before it would fire.
        this.say({ t: 'edes', uid: news.enemy.uid, o: news.target.uid, k: news.what });
      });
      w.listen('elite:mercy', m => { if (w.ready) this.say({ t: 'emercy', uid: m.enemy.uid, o: m.target.uid }); });
      w.listen('elite:teamWiped', t => { if (w.ready && t.team === 'advisors') this.say({ t: 'ewipe' }); });
    } else {
      w.listen('weapon:flash', f => { if (w.ready) this.say({ t: 'eflash', at: [round(f.position.x), round(f.position.y), round(f.position.z)] }); });
    }
  }

  private say(event: EliteEvent, to?: string): void {
    this.counts[event.t] = (this.counts[event.t] ?? 0) + 1;
    this.w.send(event, to);
  }

  private get outpost(): Outpost | null {
    return (this.w.manager as { outpost?: Outpost | null }).outpost ?? null;
  }

  // ---------------------------------------------------------------------------------------------
  // Host
  // ---------------------------------------------------------------------------------------------

  update(now: number): void {
    if (!this.w.hosting || !this.w.ready) return;
    const outpost = this.outpost;
    if (!outpost?.elite) return;
    // Poses first: a swagger ends before the move that took its place begins.
    this.sendPoses(outpost);
    this.sendMoves(outpost);
    this.sendReloads(outpost);
    if (now >= this.gearAt) {
      this.gearAt = now + GEAR_EVERY;
      this.sendGear(outpost);
      this.watchDowns(outpost);
    }
  }

  private sendPoses(outpost: Outpost): void {
    const now = outpost.elite.w.now;
    this.seenPoses.clear();
    const take = (s: Soldier, view: PoseView): void => {
      const id = s.e.uid;
      this.seenPoses.add(id);
      const start = now - view.t;
      const sent = this.poses.get(id);
      // The same motion about the same man, begun at the same moment (or one with no moment): said already.
      if (sent && sent.p === view.p && sent.other === view.other && (HELD.has(view.p) || Math.abs(sent.start - start) < 0.25)) return;
      if (!sent && this.poses.size >= MOST) return;
      this.poses.set(id, { p: view.p, other: view.other, start });
      this.say({ t: 'epose', uid: id, p: POSES.indexOf(view.p), s: round(view.t), ...(view.other ? { o: view.other } : {}), ht: hostStamp() });
    };
    eachPose(outpost.elite, take);
    // A garrison man with an extinguisher off the wall (outpost/fireDrill.ts) is in the same motion as an Elite's carrier.
    outpost.fireDrill?.eachSpray((s, victim, t) => take(s, { p: 'spray', t, other: victim.e.uid }));
    for (const id of this.poses.keys()) {
      if (this.seenPoses.has(id)) continue;
      this.poses.delete(id);
      this.say({ t: 'epose', uid: id, p: 0, s: 0, ht: hostStamp() });
    }
  }

  private sendMoves(outpost: Outpost): void {
    const now = outpost.elite.w.now;
    const list = outpost.soldiers;
    this.seenMoves.clear();
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if ((!s.elite && !s.vaulting) || !readMove(s, _move)) continue;
      const id = s.e.uid;
      this.seenMoves.add(id);
      const start = now - _move.t;
      const sent = this.sentMoves.get(id);
      const same = !!sent && sent.event.k === MOVE_KINDS.indexOf(_move.k) && Math.abs(sent.start - start) < 0.25;
      if (same && sent.whiff === _move.whiff && sent.hit === _move.hit) continue;
      if (!sent && this.sentMoves.size >= MOST) continue;
      const event = this.moveEvent(id, _move);
      this.sentMoves.set(id, { start: same ? sent.start : start, whiff: _move.whiff, hit: _move.hit, event });
      this.say(event);
    }
    for (const id of this.sentMoves.keys()) {
      if (this.seenMoves.has(id)) continue;
      this.sentMoves.delete(id);
      this.say({ t: 'emove', uid: id, k: 0, s: 0, ht: hostStamp() });
    }
  }

  private moveEvent(id: number, v: MoveView): Extract<EliteEvent, { t: 'emove' }> {
    return {
      t: 'emove', uid: id, k: MOVE_KINDS.indexOf(v.k), s: round(v.t), ht: hostStamp(), ...(v.mirror ? { m: 1 as const } : {}),
      ...(v.k === 'smoke' ? { to: pack(v.to) } : {}), ...(v.k === 'vault' ? { h: pack(v.hand), l: round(v.lift) } : {}),
      ...(v.k === 'leap' ? { f: round(v.flight) } : {}), ...(v.other ? { o: v.other } : {}),
      ...(v.whiff ? { w: 1 as const } : {}), ...(v.hit ? { x: 1 as const } : {}),
    };
  }

  private sendReloads(outpost: Outpost): void {
    const list = outpost.elite.soldiers;
    const now = outpost.elite.w.now;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      const id = s.e.uid;
      const until = s.reloadUntil > now ? s.reloadUntil : 0;
      const was = this.reloads.get(id) ?? 0;
      if (until === was) continue;
      // Run to its end: nothing to call off.
      if (until === 0 && was <= now + 0.05) {
        this.reloads.delete(id);
        continue;
      }
      if (until === 0) this.reloads.delete(id);
      else this.reloads.set(id, until);
      this.say({ t: 'erel', uid: id, s: until > 0 ? round(until - now) : 0 });
    }
    if (this.reloads.size > MOST) this.reloads.clear();
  }

  private sendGear(outpost: Outpost): void {
    const { players } = this.w.session.lobby;
    const soldiers = outpost.elite.soldiers;
    for (const player of players as readonly Lobbyist[]) {
      if (player.host || player.away) continue;
      let told = this.gear.get(player.id);
      if (!told) this.gear.set(player.id, told = new Map());
      let list: [number, number][] | null = null;
      for (let i = 0; i < soldiers.length && (list?.length ?? 0) < GEAR_BATCH; i++) {
        const s = soldiers[i]!;
        if (!s.e.alive) continue;
        const bits = readGear(s);
        // A bare man is nothing to tell; one who has shed something is.
        if ((told.get(s.e.uid) ?? 0) === bits) continue;
        told.set(s.e.uid, bits);
        (list ??= []).push([s.e.uid, bits]);
      }
      if (told.size > MOST * 4) told.clear();
      if (list) this.say({ t: 'egear', list }, player.id);
    }
  }

  /** A guest put down is remarked on, as the host's own death is. */
  private watchDowns(outpost: Outpost): void {
    for (const player of this.w.session.lobby.players as readonly Lobbyist[]) {
      if (player.host) continue;
      // Read, never `life()`: that makes a record, and a record for a player not yet in counts as someone still standing.
      const down = !!this.w.team?.lives.get(player.id)?.down;
      if (down && this.downs.get(player.id) === false) {
        const body = this.w.session.remotes.get(player.id)?.char.root.position;
        if (body) outpost.elite.playerDown(body);
      }
      this.downs.set(player.id, down);
    }
  }

  private flashIn(value: Extract<EliteEvent, { t: 'eflash' }>, from: string, now: number): void {
    if (!validVec(value.at)) return;
    const sender = this.w.sender(from, now);
    if (!sender || this.w.life(from).down) return;
    const second = Math.floor(now / 1000);
    const rate = this.flashes.get(from) ?? { second, n: 0 };
    if (rate.second !== second) { rate.second = second; rate.n = 0; }
    this.flashes.set(from, rate);
    if (++rate.n > FLASHES_PER_SECOND) return;
    _at.fromArray(value.at);
    if (_at.distanceTo(sender.char.root.position) > FLASH_REACH) return;
    this.counts.eflash = (this.counts.eflash ?? 0) + 1;
    // As that guest's doing: what stopping an execution pays goes to them. The radius is the shell's own, never theirs to say.
    const before = this.credit.as(from);
    try { this.w.ctx.events.emit('weapon:flash', { position: _at.clone(), radius: FLASH.radius }); }
    finally { this.credit.as(before); }
  }

  /** Host: an Elite took a frag off the floor. `tag` is this screen's number for it, `copy` a friend's (theirs by seat). */
  grenadeTaken(tag: number, copy: boolean): void {
    if (!this.w.hosting || !this.w.ready || tag === 0) return;
    let slot = this.w.session.lobby.me?.slot;
    let raw = tag;
    if (copy) {
      const seat = tag >>> 16;
      raw = tag & 0xffff;
      slot = undefined;
      for (const remote of this.w.session.remotes.values()) if (remote.seat === seat) slot = remote.player.slot;
    }
    if (slot === undefined) return;
    this.say({ t: 'efrag', slot, tag: raw });
  }

  /** Host: a player's world is up (or back): the motions running now, and the gear told again by the next look. */
  catchUp(id: string): void {
    if (!this.w.hosting || !this.w.ready) return;
    this.gear.delete(id);
    const outpost = this.outpost;
    if (!outpost?.elite) return;
    const now = outpost.elite.w.now;
    for (const [man, sent] of this.poses) {
      this.say({ t: 'epose', uid: man, p: POSES.indexOf(sent.p), s: round(Math.max(0, now - sent.start)), ...(sent.other ? { o: sent.other } : {}), ht: hostStamp() }, id);
    }
    for (const sent of this.sentMoves.values()) this.say({ ...sent.event, s: round(Math.max(0, now - sent.start)), ht: hostStamp() }, id);
  }

  forgetPeer(id: string): void {
    this.gear.delete(id);
    this.flashes.delete(id);
    this.downs.delete(id);
  }

  // ---------------------------------------------------------------------------------------------
  // Guest
  // ---------------------------------------------------------------------------------------------

  /** Guest, each frame after the copies are posed. */
  animate(dt: number): void {
    this.puppets.tick(dt);
    this.moves.tick(dt);
    if (this.bannerIn >= 0) {
      this.bannerIn -= dt;
      if (this.bannerIn < 0) this.w.ctx.hud.banner?.(...WIPE_BANNER);
    }
  }

  /** Where the player a copy is after stands on this screen, `up` metres over their feet. False for no copy. */
  private lookedAt(id: number, out: THREE.Vector3, up: number): boolean {
    const replica = this.replicas.map.get(id);
    if (!replica) return false;
    const { lobby, remotes } = this.w.session;
    const slot = replica.to.target;
    let at = this.w.ctx.player.position;
    if (slot !== lobby.me?.slot) {
      for (const remote of remotes.values()) if (remote.player.slot === slot) at = remote.char.root.position;
    }
    out.copy(at);
    out.y += up;
    return true;
  }

  private moveIn(value: Extract<EliteEvent, { t: 'emove' }>, now: number): void {
    if (!uid(value.uid) || !Number.isInteger(value.k) || value.k < 0 || value.k >= MOVE_KINDS.length || !span(value.s, 0, 10)) return;
    if (value.to !== undefined && !validVec(value.to)) return;
    if (value.h !== undefined && !validVec(value.h)) return;
    if (value.l !== undefined && !span(value.l, 0, 3)) return;
    if (value.f !== undefined && !span(value.f, 0, 3)) return;
    if (value.k === 0) {
      this.took('emove');
      this.moves.end(value.uid);
      return;
    }
    const late = this.clock.late(value.ht, now);
    this.replicas.whenSeen(value.uid, enemy => {
      if (enemy.id !== 'elite_advisor' && MOVE_KINDS[value.k] !== 'vault') return;
      this.took('emove');
      const view = freshMove();
      view.k = MOVE_KINDS[value.k]!;
      view.t = value.s + late;
      view.mirror = value.m === 1;
      if (value.to) view.to.fromArray(value.to);
      if (value.h) view.hand.fromArray(value.h);
      view.lift = value.l ?? 0;
      view.flight = value.f ?? 0;
      view.other = uid(value.o) ? value.o : 0;
      view.whiff = value.w === 1;
      view.hit = value.x === 1;
      this.moves.set(enemy, view);
    });
  }

  /** Guest: whether a copy's posture is ours (replicas.ts asks as it poses each). */
  posture(enemy: Enemy): boolean {
    return this.puppets.size > 0 && this.puppets.pose(enemy);
  }

  private took(type: string): void {
    this.counts[type] = (this.counts[type] ?? 0) + 1;
  }

  private gearIn(value: Extract<EliteEvent, { t: 'egear' }>): void {
    if (!Array.isArray(value.list) || value.list.length > GEAR_BATCH) return;
    for (const row of value.list) {
      if (!Array.isArray(row) || !uid(row[0]) || !span(row[1], 0, 255) || !Number.isInteger(row[1])) continue;
      const bits = row[1];
      this.replicas.whenSeen(row[0], enemy => {
        if (!isEliteId(enemy.id)) return;
        this.took('egear');
        applyGear(this.w.ctx, enemy, bits);
      });
    }
  }

  private poseIn(value: Extract<EliteEvent, { t: 'epose' }>, now: number): void {
    if (!uid(value.uid) || !Number.isInteger(value.p) || value.p < 0 || value.p >= POSES.length || !span(value.s, 0, 600)) return;
    const other = uid(value.o) ? value.o : 0;
    const p = POSES[value.p]!;
    const seconds = value.s + this.clock.late(value.ht, now);
    if (p === 'none') {
      this.took('epose');
      this.puppets.clear(value.uid);
      return;
    }
    this.replicas.whenSeen(value.uid, enemy => {
      this.took('epose');
      this.puppets.set(enemy, p, seconds, other);
    });
  }

  private reloadIn(value: Extract<EliteEvent, { t: 'erel' }>): void {
    if (!uid(value.uid) || !span(value.s, 0, 12)) return;
    const enemy = this.replicas.enemy(value.uid);
    if (!enemy?.alive || !isEliteId(enemy.id)) return;
    this.took('erel');
    if (value.s <= 0) {
      (enemy.char.anim as unknown as { cancelReload?(): void }).cancelReload?.();
      return;
    }
    reloadElite(enemy, Math.max(0.6, value.s));
    this.w.ctx.audio.play('smg_reload', { position: enemy.center, volume: 0.45 });
  }

  private deserterIn(value: Extract<EliteEvent, { t: 'edes' }>): void {
    if (!uid(value.uid) || !uid(value.o) || !NEWS.includes(value.k)) return;
    this.took('edes');
    if (value.k === 'warn') {
      guestShots.complied.delete(value.uid);
      const target = this.replicas.enemy(value.o);
      if (target) guestShots.targets.set(value.uid, target);
      if (guestShots.targets.size > MOST) guestShots.targets.clear();
      return;
    }
    if (value.k === 'comply') {
      guestShots.complied.add(value.uid);
      if (guestShots.complied.size > MOST) guestShots.complied.clear();
      // He goes for his gun again.
      const man = this.replicas.enemy(value.o);
      if (man) (man.char.anim as unknown as { rearm?(): void }).rearm?.();
    }
    guestShots.targets.delete(value.uid);
  }

  private mercyIn(value: Extract<EliteEvent, { t: 'emercy' }>): void {
    if (!uid(value.uid) || !uid(value.o)) return;
    const shooter = this.replicas.enemy(value.uid);
    // The man may have been killed on this screen already (the death is its own event): his body is kept a moment.
    const man = this.replicas.enemy(value.o) ?? this.replicas.body(value.o);
    if (!shooter || !man) return;
    this.took('emercy');
    const bone = man.char.bones?.[B.head];
    if (bone) bone.getWorldPosition(_head);
    else _head.copy(man.center);
    _dir.subVectors(_head, shooter.center).normalize();
    mercyBlood(this.w.ctx, _head, _dir);
  }

  private fragIn(value: Extract<EliteEvent, { t: 'efrag' }>): void {
    if (!Number.isInteger(value.slot) || value.slot < 0 || value.slot > 3 || !span(value.tag, 1, 0xffff) || !Number.isInteger(value.tag)) return;
    const combat = this.w.ctx.combat as { dropGrenade?(tag: number, own: boolean): boolean };
    if (value.slot === this.w.session.lobby.me?.slot) {
      if (combat.dropGrenade?.(value.tag, true)) this.took('efrag');
      return;
    }
    for (const remote of this.w.session.remotes.values()) {
      if (remote.player.slot !== value.slot) continue;
      if (combat.dropGrenade?.((remote.seat << 16) | value.tag, false)) this.took('efrag');
    }
  }

  dispose(): void {
    this.moves.dispose();
    this.puppets.dispose();
    this.sentMoves.clear();
    this.bannerIn = -1;
    this.poses.clear();
    this.reloads.clear();
    this.gear.clear();
    this.flashes.clear();
    this.downs.clear();
  }
}

/** For a peer that is behind: which of these may be left out (net/pressure.ts). A fact never is. */
export const ELITE_WIRE: import('../pressure').WireClasses<EliteEvent> = {
  egear: 'fact', epose: 'fact', erel: 'cosmetic', edes: 'fact', emercy: 'cosmetic', efrag: 'fact', eflash: 'fact', emove: 'fact', ewipe: 'fact',
};
