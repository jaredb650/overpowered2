/**
 * Noticing the player's gear and tricks (docs/proposals/squad-chatter-2.md, part C). Host only; every line is an ordinary row
 * said through the conversations (chatter/conversations.ts), so co-op guests hear it by the existing path.
 *
 *   seeing      a man notices only what he saw: the player he is after in view (`Soldier.sees`) within `NOTICE_RANGE`, or what
 *               nobody can mistake by ear (the howitzer's shot, the Iron Storm's volley, a heavy gun spinning up)
 *   reporting   the first to notice says it to his squad ("He's got a sword!" -> the Rookie asks -> the Veteran answers); a radioman
 *               or leader with nobody near puts it on the net instead, and a squad's radioman sometimes relays it. From then on
 *               the side knows (`known`, per match), so later lines build on it and the first sighting is never said twice
 *   memory      per match: what he has carried, kills by each, the last thing they saw him holding. A switch to something new
 *               opens with "He's changed to a sword!"; coming back to a known one is "He's back on the howitzer." -> "Of
 *               course he is."; kills are counted aloud at 3, 6, 10, 15 and 20 ("That's six with the shovel.")
 *   nicknames   once they know his gear, his name in a callout is the gear (`nick`, read by Comms for every line): "Sword guy,
 *               left side!". In co-op the players are told apart the same way ("The one with the sword!"), two of a kind is
 *               "Why are there two with swords?", and "There's two of them!" can be answered "...Four."
 *   events      brain chips, hardware and feats are noticed once a match each, by a man who saw them: a decoy, a Bulwark wall,
 *               the phase cloak, a Blink (on the radio, where "teleported" is not an approved word), Focus, Gun Kata's
 *               survivors, Dread, Scramble, a Voice Box recruit firing on his old squad, the jump jets, a wall run, a slide
 *               under fire, a kick that sends a man flying or off a ledge, a ground slam, a parry, a grenade kicked back,
 *               suppressed fire, and a run of blade kills ("request a new threat category")
 *
 * Every answer is cast by personality (the Rookie asks, the Veteran is unimpressed, the Stickler cites the regulations, the
 * Wiseguy is sarcastic) and its row is his personality's own where one exists (`personal`). All light conversations keep the
 * 25 s gap and the lines-a-minute budget (chatter/conversations.ts); nothing here cuts a tactical call.
 *
 * No allocation in the scans: the player table, pending events and trackers are fixed pools.
 */
import * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { Outpost } from '../index';
import { soldierOf, type Soldier } from '../soldier';
import type { OutpostSquad } from '../squad';
import type { CommsKind } from '../events';
import { ROLE_OF } from '../doctrine';
import { ALLY_SOURCE } from '../../../allies/data';
import { isMelee } from '../../../weapons/melee/data';
import type { ModId, WeaponId } from '../../../core/gameplay';
import { snapDead } from '../comms';
import { isGuest } from '../../../core/coop';
import { DOING } from '../../../net/pose';
import { CAST, type Personality } from './personality';
import type { Conversations, Convo } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { bladeNotShot } from '../../../weapons/bayonet';
import { BLADE_SOURCES, KICK_SOURCES, KIT_SUBJECTS, NICK, countWord, kitOf, subjectOfSource, type Subject } from './kit';

/** Metres within which a man notices what the player carries. */
export const NOTICE_RANGE = 40;
/** Metres the unmistakable sounds carry. */
export const HEAR_RANGE = 140;
/**
 * Seconds a noticing step waits for its squad's turn: a fight keeps squads talking, and a question asked into a busy squad is
 * still worth asking a few seconds late. The opening line is essential: left out, the rest is not said.
 */
export const PATIENCE = 7;
/** Seconds between the scans of who sees whom. */
const SCAN = 0.5;
/**
 * Seconds a piece of gear can be in plain view before the side simply knows it, said or not: no first sighting is tried after
 * that. Knowing it silently is not saying it: he is called by it ("Sword guy!") only once a report of it has been said.
 */
const GIVE_UP = 40;
/** Chance a callout uses his nickname, once they know his gear. */
export const NICK_CHANCE = 0.45;
/** Chance a squad's radioman relays a first sighting to the net after the squad has had its say. */
const RELAY = 0.4;
/** Kills with one piece of gear that are counted aloud. */
export const COUNTS: readonly number[] = [3, 6, 10, 15, 20];
/** Blade kills within `NINJA_WINDOW` seconds that make the radio ask for a new threat category. */
export const NINJA_KILLS = 4;
const NINJA_WINDOW = 25;
/** Dashes and jumps within 3 s that make a marksman lose his patience. */
const HOP_COUNT = 4;
/** Metres down a kicked man must fall to have gone off a ledge, and how long he is watched. */
const LEDGE_DROP = 3;
const LEDGE_WATCH = 2.5;
const MAX_BODIES = 4;
const MAX_PENDING = 8;
const MAX_LEDGES = 4;

/** Who asks about a new thing, and who answers it, in order of preference. */
const ASKERS: readonly Personality[] = CAST.ask;
const ANSWERERS: readonly Personality[] = CAST.flat;
/** Said on the net, by nature: the reclassification request and the word nobody may use on an open channel. */
const RADIO_SUBJECTS: ReadonlySet<Subject> = new Set<Subject>(['blink', 'ninja']);
/** A last word that waits for the gear to be used ("Negative, artillery has a crew." ... boom ... "...Amend that."). */
const AFTER: ReadonlySet<Subject> = new Set<Subject>(['howitzer', 'ironStorm', 'homing']);
/** Weapons heard before they are seen, by their sound: a shot, or a loop of this kind. */
const HEARD_SHOT: Partial<Record<WeaponId, Subject>> = { howitzer: 'howitzer', metalstorm: 'ironStorm' };
const HEARD_SPIN: Partial<Record<WeaponId, Subject>> = { buzzsaw: 'mountedGun', piledriver: 'mountedGun', autocannon: 'autocannon' };

/** One player as the men can see him: the host first, then each guest (co-op). */
interface Body {
  live: boolean;
  readonly pos: THREE.Vector3;
  readonly kit: Subject[];
  n: number;
  /** The weapon's own subject, or null for a plain gun. */
  main: Subject | null;
  /** What they last saw him holding, and what he switched from (kept until the switch has been said). */
  shown: Subject | null;
  from: Subject | null;
  seenAt: number;
  move: 'wallrun' | 'slide' | 'jet' | '';
  downed: boolean;
  /** Down at the last scan: getting up again is "They picked him back up?!" (co-op). */
  wasDown: boolean;
  /** A guest's stim in his pose at the last scan (pose.ts DOING.stim): a new one is "He's patching up, push!". */
  stim: boolean;
}

interface Pending {
  live: boolean;
  sub: Subject;
  at: number;
  until: number;
  readonly pos: THREE.Vector3;
}

interface Ledge {
  live: boolean;
  s: Soldier | null;
  uid: number;
  y: number;
  until: number;
}

/** The player's kills that count: not the men's own grenades, bleeding, hazards or friendly AI. */
const byPlayer = (source: string): boolean =>
  !!source && !(source in ROLE_OF) && source !== 'frag' && source !== 'bleed' && source !== 'hazard' && !ALLY_SOURCE.test(source);

const NO_FLAGS: Record<string, boolean> = {};
/** He has already killed with it: the first sighting is fear, not a joke (the sword's arc). */
const BLOODED: Record<string, boolean> = { blooded: true };
/**
 * The absurd melee (owner, 2026-12-04: "you're either confused ('we have guns?') or entertained ... and then scared when he's
 * actually fucking you up"). Seen before it has killed anyone, it is a joke; after `TURN_KILLS` kills with it, the men who
 * laughed say they were wrong (`meleeTurn`), once a subject a match. Kills are counted by subject (`kills`).
 */
const MELEE_ARC: ReadonlySet<Subject> = new Set<Subject>(['sword', 'energyBlade', 'shovel', 'crowbar', 'cosh', 'knife']);
export const TURN_KILLS = 2;
const HEARD: Record<string, boolean> = { heard: true };
const FINAL: Record<string, boolean> = { final: true };
const MORE: Record<string, boolean> = { more: true };

export class Noticing {
  /** What the side knows this match: said once, then built on. */
  readonly known = new Set<Subject>();
  /** What has been said aloud (or known long enough): only then is he called by it. */
  private readonly named = new Set<Subject>();
  /** Kills by subject this match, and the last count said aloud. */
  readonly kills = new Map<Subject, number>();
  private readonly countSaid = new Map<Subject, number>();
  /** Once-a-match moments that are not subjects (co-op head counts, two of a kind). */
  private readonly once = new Set<string>();
  /** When a subject was first in plain view, for `GIVE_UP`. */
  private readonly firstVisible = new Map<Subject, number>();
  /** Sounds already remarked on before anyone saw the gear. */
  private readonly heard = new Set<Subject>();
  /** Absurd melee first seen before it had killed (a joke then), and those whose joke has since turned to fear. */
  private readonly amused = new Set<Subject>();
  private readonly turnedOn = new Set<Subject>();
  /** Voice Box recruits already shouted about, by uid. */
  private readonly turned = new Set<number>();
  /** When each subject was last fired or used by the host. */
  private readonly usedAt = new Map<Subject, number>();
  private readonly bodies: Body[] = Array.from({ length: MAX_BODIES }, () => ({
    live: false, pos: new THREE.Vector3(), kit: ['sword', 'sword', 'sword'] as Subject[], n: 0, main: null, shown: null, from: null, seenAt: -99, move: '' as const, downed: false, wasDown: false, stim: false,
  }));
  private nBodies = 0;
  private readonly pending: Pending[] = Array.from({ length: MAX_PENDING }, () => ({ live: false, sub: 'decoy' as Subject, at: 0, until: 0, pos: new THREE.Vector3() }));
  private readonly ledges: Ledge[] = Array.from({ length: MAX_LEDGES }, () => ({ live: false, s: null, uid: -1, y: 0, until: 0 }));
  /** First sightings in the air: known from the moment they open, forgotten again if the report itself was never said. */
  private readonly reports: { live: boolean; sub: Subject; c: Convo | null; serial: number }[] = Array.from({ length: 6 }, () => ({ live: false, sub: 'sword' as Subject, c: null, serial: 0 }));
  private readonly bladeAt = new Float64Array(NINJA_KILLS).fill(-Infinity);
  private bladeHead = 0;
  private readonly hopAt = new Float64Array(HOP_COUNT).fill(-Infinity);
  private hopHead = 0;
  private suppressedAt = -99;
  private scanAt = 0;
  /** The last few of the player's kills, by squad: Gun Kata's survivors. */
  private readonly lossSquad: (OutpostSquad | null)[] = new Array<OutpostSquad | null>(8).fill(null);
  private readonly lossAt = new Float64Array(8).fill(-Infinity);
  private lossHead = 0;
  /** Players the men have seen in the last 20 s, for "There's two of them!". */
  private recentPlayers = 1;
  private reportedPlayers = 1;

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    const ev = w.ctx.events;
    ev.on('weapon:fired', f => { if (!bladeNotShot(f)) this.fired(f.weapon, f.suppressed === true, f.origin); });
    // A heavy gun spinning up (Weapons.ts sends the spin-up as `whine`, from where the shooter stands).
    ev.on('weapon:loop', l => {
      if (l.on && (l.kind === 'whine' || l.kind === 'spin')) this.heardSound(HEARD_SPIN[l.weapon] ?? null, l.at);
    });
    ev.on('enemy:killed', k => this.killed(k.enemy, k.damage?.source ?? ''));
    ev.on('enemy:hit', h => this.hit(h.enemy, h.damage?.source ?? '', h.result?.killed === true));
    ev.on('chip:used', c => {
      if (c.id === 'phase') this.soon('cloak', 0, 1.5, this.hostPos());
      else if (c.id === 'focus') this.soon('focus', 0.3, 4, this.hostPos());
    });
    ev.on('chip:kata', () => this.soon('kata', 1.2, 4, this.hostPos()));
    ev.on('decoy:deployed', d => this.soon('decoy', 5, 12, d.position));
    ev.on('bulwark:deployed', b => this.soon('bulwark', 1.5, 8, b.position));
    ev.on('blink:warped', b => this.soon('blink', 0, 1, b.from));
    ev.on('dread:cast', d => this.soon('dread', 1, 5, d.origin));
    ev.on('player:slam', s => this.slam(s.position, s.radius, s.big === true));
    ev.on('player:punt', p => this.soon('grenadeKick', 0.6, 3, p.position));
    ev.on('player:dashed', () => this.hop());
    ev.on('player:jumped', () => this.hop());
    ev.on('scramble:triggered', s => {
      if (s.targetKind === 'infantry') this.scrambled(s.uid);
    });
  }

  reset(): void {
    this.known.clear();
    this.named.clear();
    this.kills.clear();
    this.countSaid.clear();
    this.once.clear();
    this.firstVisible.clear();
    this.heard.clear();
    this.turned.clear();
    this.amused.clear();
    this.turnedOn.clear();
    this.usedAt.clear();
    for (const b of this.bodies) {
      b.live = false;
      b.shown = b.main = b.from = null;
      b.seenAt = -99;
      b.wasDown = b.downed = b.stim = false;
    }
    this.nBodies = 0;
    for (const p of this.pending) p.live = false;
    for (const l of this.ledges) {
      l.live = false;
      l.s = null;
    }
    for (const r of this.reports) {
      r.live = false;
      r.c = null;
    }
    this.bladeAt.fill(-Infinity);
    this.hopAt.fill(-Infinity);
    this.suppressedAt = -99;
    this.scanAt = 0;
    this.lossSquad.fill(null);
    this.lossAt.fill(-Infinity);
    this.recentPlayers = this.reportedPlayers = 1;
  }

  private get now(): number {
    return this.w.now;
  }

  /** Only the host's men think; a guest hears the lines. */
  private get host(): boolean {
    return !isGuest(this.w.ctx);
  }

  private hostPos(): THREE.Vector3 {
    return (this.w.ctx.player as { position?: THREE.Vector3 } | undefined)?.position ?? this.w.player.position;
  }

  // -------------------------------------------------------------------------------------------
  // The player table
  // -------------------------------------------------------------------------------------------

  /** The host's player and every guest, as the men can see them. */
  private refresh(): void {
    const ctx = this.w.ctx;
    let n = 0;
    const me = this.bodies[n++]!;
    me.live = true;
    me.pos.copy(this.hostPos());
    const wp = ctx.weapons as { current?: WeaponId; fitted?: ReadonlySet<ModId>; akimbo?: boolean } | undefined;
    me.n = wp?.current ? kitOf(wp.current, m => wp.fitted?.has(m) ?? false, wp.akimbo === true, me.kit) : 0;
    me.main = me.n > 0 ? mainOf(me.kit, me.n) : null;
    const pl = ctx.player as { wallRunning?: boolean; sliding?: boolean; jetting?: boolean; downed?: boolean } | undefined;
    me.move = pl?.wallRunning ? 'wallrun' : pl?.sliding ? 'slide' : pl?.jetting ? 'jet' : '';
    me.downed = pl?.downed === true;
    const remotes = ctx.coop?.remotes;
    if (remotes) {
      for (const r of remotes.values()) {
        if (n >= MAX_BODIES) break;
        const b = this.bodies[n++]!;
        b.live = true;
        b.pos.copy(r.char.root.position);
        const pose = r.buffer.latest?.()?.pose;
        const akimbo = typeof pose?.weapon === 'string' && pose.weapon.endsWith('-ak');
        b.n = r.watcher.held ? kitOf(r.watcher.holding, m => r.watcher.has(m), akimbo, b.kit) : 0;
        b.main = b.n > 0 ? mainOf(b.kit, b.n) : null;
        const move = pose?.move;
        b.move = move === 'wallrun' || move === 'wallrunR' ? 'wallrun' : move === 'slide' ? 'slide' : move === 'jet' ? 'jet' : '';
        b.downed = r.downed || move === 'downed';
        // A guest's stim reaches the host as a bit of their pose, not as the host's own 'stim:inject'.
        const stim = ((pose?.flags ?? 0) & DOING.stim) !== 0;
        if (stim && !b.stim) this.talk.witness.stim(b.pos);
        b.stim = stim;
      }
    }
    for (let i = n; i < this.nBodies; i++) {
      this.bodies[i]!.live = false;
      this.bodies[i]!.shown = this.bodies[i]!.from = null;
      this.bodies[i]!.stim = false;
    }
    this.nBodies = n;
  }

  /** Is this man after this player? Alone, whoever he sees is the player. */
  private targets(s: Soldier, b: Body): boolean {
    if (this.nBodies <= 1) return true;
    const q = (s.e as { quarry?: { position?: THREE.Vector3 } | null }).quarry;
    return !!q?.position && q.position.distanceToSquared(b.pos) < 4;
  }

  /** The player this man is after, or null. */
  private bodyOf(s: Soldier): Body | null {
    if (this.nBodies <= 1) return this.nBodies === 1 ? this.bodies[0]! : null;
    for (let i = 0; i < this.nBodies; i++) if (this.targets(s, this.bodies[i]!)) return this.bodies[i]!;
    return null;
  }

  /** The nearest man who sees this player within `range` and could say `kind`. */
  private seer(o: Outpost, b: Body, range: number, kind: CommsKind = 'notice'): Soldier | null {
    let best: Soldier | null = null;
    let near = range * range;
    for (const s of o.soldiers) {
      if (!s.fighting || !s.sees || !s.e.alive) continue;
      const d = s.e.position.distanceToSquared(b.pos);
      if (d > near || !this.targets(s, b) || !this.talk.can(s, kind)) continue;
      near = d;
      best = s;
    }
    return best;
  }

  /** The nearest fighting man within `range` of a spot who could say `kind`; `sees` asks that he has the player in view. */
  private near(o: Outpost, at: THREE.Vector3, range: number, kind: CommsKind, sees = false, not: Soldier | null = null): Soldier | null {
    let best: Soldier | null = null;
    let d2 = range * range;
    for (const s of o.soldiers) {
      if (s === not || !s.fighting || !s.e.alive || (sees && !s.sees)) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d > d2 || !this.talk.can(s, kind)) continue;
      d2 = d;
      best = s;
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // The scans
  // -------------------------------------------------------------------------------------------

  update(o: Outpost, now: number): void {
    if (!this.host) return;
    if (now >= this.scanAt) {
      this.scanAt = now + SCAN;
      this.refresh();
      this.scan(o, now);
    }
    for (const p of this.pending) if (p.live && now >= p.at) this.due(o, p, now);
    for (const l of this.ledges) if (l.live) this.ledge(o, l, now);
    for (const r of this.reports) {
      if (!r.live || !r.c) continue;
      if (r.c.live && r.c.serial === r.serial) {
        if (r.c.said > 0) {
          r.live = false;
          this.named.add(r.sub);
        }
        continue;
      }
      if (r.c.said > 0 && r.c.serial === r.serial) {
        r.live = false;
        this.named.add(r.sub);
        continue;
      }
      // Over before a word of it: a busy squad. The next man to see it may say it.
      r.live = false;
      this.known.delete(r.sub);
    }
  }

  /** Watches a first sighting's report until its first line is said. */
  private watchReport(sub: Subject, c: Convo): void {
    const r = this.reports.find(x => !x.live) ?? this.reports[0]!;
    r.live = true;
    r.sub = sub;
    r.c = c;
    r.serial = c.serial;
  }

  private scan(o: Outpost, now: number): void {
    let recent = 0;
    for (let i = 0; i < this.nBodies; i++) {
      const b = this.bodies[i]!;
      const a = this.seer(o, b, NOTICE_RANGE);
      if (now - b.seenAt < 20) recent++;
      const up = b.wasDown && !b.downed;
      b.wasDown = b.downed;
      if (!a) continue;
      b.seenAt = now;
      if (up && this.nBodies > 1) this.talk.witness.revived(a);
      this.sighted(o, b, a, now);
      this.moves(o, b, a);
    }
    this.recentPlayers = Math.max(1, recent);
    if (this.nBodies > 1) this.coop(o, now);
    this.turncoats(o);
  }

  /** What he has in his hands, seen by `a`: a first sighting, a switch, or coming back to an old favourite. */
  private sighted(o: Outpost, b: Body, a: Soldier, now: number): void {
    // A change they saw: remembered until it has been said (a light line may have to wait its turn).
    if (b.main !== b.shown) {
      if (b.shown !== null) b.from = b.shown;
      b.shown = b.main;
    }
    if (b.from === b.main) b.from = null;
    for (let i = 0; i < b.n; i++) {
      const sub = b.kit[i]!;
      if (this.known.has(sub)) continue;
      // The energy blade is a correction to the sword, so the sword is said first.
      if (sub === 'energyBlade' && !this.known.has('sword')) continue;
      // Thermite is a correction to the flamethrower ("Correction: that's thermite."), so the flamethrower is said first.
      if (sub === 'thermite' && !this.known.has('flamer')) continue;
      if (!this.firstVisible.has(sub)) this.firstVisible.set(sub, now);
      const switched = b.from !== null && sub === b.main;
      if (this.first(o, sub, a, switched)) {
        this.known.add(sub);
        if (sub === b.main) b.from = null;
      } else if (now - this.firstVisible.get(sub)! > GIVE_UP) {
        // Known without a word said: no nickname until a report of it is said.
        this.known.add(sub);
      }
      return;
    }
    if (b.main && b.from !== null && this.known.has(b.main) && this.back(b.main, a)) b.from = null;
  }

  /** A first sighting: to the squad, or to the net when he has nobody near. */
  private first(o: Outpost, sub: Subject, a: Soldier, switched: boolean): boolean {
    const now = this.now;
    const q = a.squad;
    const ask = this.talk.mate(a, 'noticeAsk', SHOUT_RANGE, ASKERS);
    if ((a === q.radioman || a === q.leader) && !ask && this.radio(o, sub, a)) return true;
    if (switched && !this.talk.can(a, 'gearSwitch')) return false;
    const c = this.talk.open('notice', a, ask);
    if (!c) return false;
    c.subject = sub;
    const blood = this.blood(sub);
    if (blood === NO_FLAGS && MELEE_ARC.has(sub)) this.amused.add(sub);
    c.step('a', switched ? 'gearSwitch' : 'notice', { essential: true, patience: PATIENCE, flags: () => blood });
    if (ask) {
      c.step('b', 'noticeAsk', { personal: true, patience: PATIENCE, flags: () => blood });
      c.c = this.talk.mate(a, 'noticeAnswer', SHOUT_RANGE, ANSWERERS, ask) ?? a;
      c.step('c', 'noticeAnswer', { personal: true, patience: PATIENCE, flags: () => blood });
      if (AFTER.has(sub)) c.step('a', 'noticeAfter', { waitFor: cv => (this.usedAt.get(sub) ?? -99) > cv.startedAt, waitMax: 8, patience: PATIENCE });
    }
    const r = q.radioman;
    if (!AFTER.has(sub) && r && r.fighting && o.squads.length > 1 && Math.random() < RELAY) c.step('a', 'radioNotice', { who: r, channel: 'radio', patience: PATIENCE });
    this.talk.advance(c, now);
    this.watchReport(sub, c);
    return true;
  }

  /** On the net: the report and another squad's operator answering it. */
  private radio(o: Outpost, sub: Subject, a: Soldier): boolean {
    const b = netListener(o, a.squad, 'radioNoticeReply', this.talk);
    if (!b || !this.talk.can(a, 'radioNotice')) return false;
    const c = this.talk.open('noticeRadio', a, b, 'radio');
    if (!c) return false;
    c.subject = sub;
    c.slots.squad = a.squad.name;
    c.slots.to = b.squad.name;
    const blood = this.blood(sub);
    if (blood === NO_FLAGS && MELEE_ARC.has(sub)) this.amused.add(sub);
    c.step('a', 'radioNotice', { essential: true, patience: PATIENCE, flags: () => blood });
    c.step('b', 'radioNoticeReply', { personal: true, patience: PATIENCE, flags: () => blood });
    if (sub === 'ninja') {
      c.step('a', 'radioNoticeMore', { patience: PATIENCE });
      c.step('b', 'radioNoticeReply', { personal: true, flags: () => FINAL, patience: PATIENCE });
    } else if (sub === 'blink' && Math.random() < 0.5) c.step('a', 'radioNoticeMore', { patience: PATIENCE });
    this.talk.advance(c, this.now);
    this.watchReport(sub, c);
    return true;
  }

  /** "He's back on the howitzer." -> "Of course he is." */
  private back(sub: Subject, a: Soldier): boolean {
    if (!this.talk.can(a, 'gearBack')) return false;
    const b = this.talk.mate(a, 'gearBackReply', SHOUT_RANGE, CAST.flat);
    const c = this.talk.open('gearBack', a, b);
    if (!c) return false;
    c.subject = sub;
    c.step('a', 'gearBack', { essential: true, patience: PATIENCE });
    if (b) c.step('b', 'gearBackReply', { personal: true, patience: PATIENCE });
    this.talk.advance(c, this.now);
    return true;
  }

  /** What he is doing in plain view: running along a wall, sliding under their fire, flying. */
  private moves(o: Outpost, b: Body, a: Soldier): void {
    if (b.move === 'wallrun') this.event(o, 'wallRun', a);
    else if (b.move === 'jet') this.event(o, 'jets', a);
    else if (b.move === 'slide' && this.now - a.firedAt < 1.2) this.event(o, 'slide', a);
  }

  /** Co-op: how many of them there are, and two carrying the same thing. */
  private coop(o: Outpost, now: number): void {
    if (this.recentPlayers > this.reportedPlayers) {
      const first = this.reportedPlayers < 2;
      const a = this.anySeer(o, 'coopCount');
      if (a && !this.once.has(first ? 'coop2' : `coop${this.recentPlayers}`)) {
        const b = this.talk.mate(a, 'coopCountReply', SHOUT_RANGE, CAST.ask);
        const c = this.talk.open('coopCount', a, b);
        if (c) {
          this.once.add(first ? 'coop2' : `coop${this.recentPlayers}`);
          this.reportedPlayers = this.recentPlayers;
          // "There's two of them!" first; the answer is the real count, said when it comes due.
          c.slots.count = countWord(first ? 2 : this.recentPlayers);
          c.step('a', 'coopCount', { flags: () => (first ? NO_FLAGS : MORE), essential: true, patience: PATIENCE });
          if (b) {
            c.step('b', 'coopCountReply', {
              flags: cv => {
                const more = this.recentPlayers > 2 && first;
                cv.slots.count = countWord(this.recentPlayers);
                return more ? MORE : NO_FLAGS;
              },
            });
          }
          this.talk.advance(c, now);
        }
      }
    }
    // Two seen with the same gear.
    for (let i = 0; i < this.nBodies; i++) {
      const x = this.bodies[i]!;
      if (!x.main || now - x.seenAt > 10 || !this.known.has(x.main)) continue;
      for (let j = i + 1; j < this.nBodies; j++) {
        const y = this.bodies[j]!;
        if (y.main !== x.main || now - y.seenAt > 10 || this.once.has(`same:${x.main}`)) continue;
        const a = this.seer(o, y, NOTICE_RANGE, 'coopSame') ?? this.seer(o, x, NOTICE_RANGE, 'coopSame');
        if (!a) continue;
        const b = this.talk.mate(a, 'coopSameReply', SHOUT_RANGE, CAST.undercut);
        const c = this.talk.open('coopSame', a, b);
        if (!c) continue;
        this.once.add(`same:${x.main}`);
        c.subject = x.main;
        c.step('a', 'coopSame', { essential: true, patience: PATIENCE });
        if (b) c.step('b', 'coopSameReply', { personal: true, patience: PATIENCE });
        this.talk.advance(c, now);
      }
    }
  }

  private anySeer(o: Outpost, kind: CommsKind): Soldier | null {
    for (let i = 0; i < this.nBodies; i++) {
      const s = this.seer(o, this.bodies[i]!, NOTICE_RANGE, kind);
      if (s) return s;
    }
    return null;
  }

  /** A Voice Box recruit firing for the player, seen by a man of the side he left. */
  private turncoats(o: Outpost): void {
    for (const s of o.soldiers) {
      const e = s.e as { nonHostile?: boolean; alive: boolean; uid: number };
      if (!s.questioned || e.nonHostile !== true || !e.alive || this.turned.has(e.uid)) continue;
      const a = this.near(o, s.e.position, 30, 'notice', false, s);
      if (!a || !this.talk.can(s, 'recruitSorry')) continue;
      this.turned.add(e.uid);
      this.event(o, 'turncoat', a, s, s, true);
      return;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------------------------

  /** A one-off thing seen near `at`, to look for a witness from `delay` seconds on, until `window` has passed. */
  private soon(sub: Subject, delay: number, window: number, at: THREE.Vector3): void {
    if (!this.host || this.known.has(sub)) return;
    const p = this.pending.find(x => !x.live) ?? null;
    if (!p) return;
    p.live = true;
    p.sub = sub;
    p.at = this.now + delay;
    p.until = this.now + delay + window;
    p.pos.copy(at);
  }

  private due(o: Outpost, p: Pending, now: number): void {
    if (now > p.until || this.known.has(p.sub)) {
      p.live = false;
      return;
    }
    let a: Soldier | null = null;
    switch (p.sub) {
      case 'decoy':
        // A man who has been firing at the projection, near it.
        a = this.near(o, p.pos, 35, 'notice');
        break;
      case 'cloak':
      case 'blink':
        for (const s of o.soldiers) {
          if (!s.fighting || now - s.knownAt > 1.6 || s.e.position.distanceTo(p.pos) > NOTICE_RANGE) continue;
          if (this.talk.can(s, p.sub === 'blink' ? 'radioNotice' : 'notice')) {
            a = s;
            break;
          }
        }
        break;
      case 'kata':
        // A survivor of a squad that just lost two or more men at once.
        for (let i = 0; i < this.lossSquad.length && !a; i++) {
          const q = this.lossSquad[i];
          if (!q || now - this.lossAt[i]! > 3) continue;
          let n = 0;
          for (let j = 0; j < this.lossSquad.length; j++) if (this.lossSquad[j] === q && now - this.lossAt[j]! <= 3) n++;
          if (n < 2) continue;
          for (const m of q.members) if (m.fighting && this.talk.can(m, 'notice')) a = m;
        }
        break;
      case 'dread':
        a = this.near(o, p.pos, 30, 'notice');
        break;
      case 'slam':
        a = this.near(o, p.pos, 18, 'notice');
        break;
      default:
        a = this.near(o, p.pos, NOTICE_RANGE, 'notice', true);
    }
    if (!a) {
      // Nobody fit to see it yet: looked for again at the scans' pace, until its window closes.
      p.at = now + SCAN;
      return;
    }
    p.live = false;
    this.event(o, p.sub, a);
  }

  /** A ground slam at `at` (the host's own, or a co-op guest's note: Outpost.told): a big one is remarked on, once a match. */
  slam(at: THREE.Vector3, radius: number, big: boolean): void {
    if (big || radius >= 4) this.soon('slam', 0.4, 3, at);
  }

  /**
   * A one-off noticing, once a match: `a` says it, `about` is who it happened to ({dead} in the rows), `b` answers (by default
   * the squad's asker). A Voice Box recruit answers with his own apology (`sorry`).
   */
  private event(o: Outpost, sub: Subject, a: Soldier, about: Soldier | null = null, b: Soldier | null = null, sorry = false): boolean {
    if (this.known.has(sub) && sub !== 'turncoat') return false;
    if (RADIO_SUBJECTS.has(sub)) {
      if (!this.radio(o, sub, a)) return false;
      this.known.add(sub);
      return true;
    }
    if (!this.talk.can(a, 'notice')) return false;
    const ask = b ?? this.talk.mate(a, 'noticeAsk', SHOUT_RANGE, ASKERS, about);
    const c = this.talk.open('notice', a, ask);
    if (!c) return false;
    c.subject = sub;
    if (about) c.dead = snapDead(about, a);
    c.step('a', 'notice', { about: about ? 'dead' : null, essential: true, patience: PATIENCE });
    if (sorry) c.step('b', 'recruitSorry', { patience: PATIENCE });
    else if (ask) {
      c.step('b', 'noticeAsk', { personal: true, about: ask === about ? null : 'a', patience: PATIENCE });
      c.c = this.talk.mate(a, 'noticeAnswer', SHOUT_RANGE, ANSWERERS, ask) ?? a;
      c.step('c', 'noticeAnswer', { personal: true, patience: PATIENCE });
    }
    this.talk.advance(c, this.now);
    if (sub !== 'turncoat') {
      this.known.add(sub);
      this.watchReport(sub, c);
    }
    return true;
  }

  /** Something he fired: remembered for "...Amend that.", heard from afar, and suppressed fire noted. */
  private fired(weapon: WeaponId, suppressed: boolean, origin: THREE.Vector3): void {
    if (!this.host) return;
    const sub = subjectOfSource(weapon);
    if (sub) this.usedAt.set(sub, this.now);
    if (suppressed) this.suppressedAt = this.now;
    this.heardSound(HEARD_SHOT[weapon] ?? null, origin);
  }

  /** A sound nobody mistakes, by men who cannot see him: once a match a subject, before anyone has seen it. */
  private heardSound(sub: Subject | null, at: THREE.Vector3): void {
    const o = this.talk.o;
    if (!sub || !o || !this.host || this.known.has(sub) || this.heard.has(sub)) return;
    let a: Soldier | null = null;
    let near = HEAR_RANGE * HEAR_RANGE;
    for (const s of o.soldiers) {
      if (!s.fighting || s.sees || !s.e.alive) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d < near && this.talk.can(s, 'notice')) {
        near = d;
        a = s;
      }
    }
    if (!a) return;
    const b = this.talk.mate(a, 'noticeAsk', SHOUT_RANGE, ASKERS);
    const c = this.talk.open('notice', a, b);
    if (!c) return;
    this.heard.add(sub);
    c.subject = sub;
    c.step('a', 'notice', { flags: () => HEARD, essential: true, patience: PATIENCE });
    if (b) c.step('b', 'noticeAsk', { personal: true, flags: () => HEARD, patience: PATIENCE });
    this.talk.advance(c, this.now);
  }

  private killed(enemy: object, source: string): void {
    const o = this.talk.o;
    const dead = soldierOf(enemy);
    if (!o || !this.host || !dead || !byPlayer(source)) return;
    const now = this.now;
    this.lossSquad[this.lossHead] = dead.squad;
    this.lossAt[this.lossHead] = now;
    this.lossHead = (this.lossHead + 1) % this.lossAt.length;
    if (source === 'sword_parry' || source === 'sword_deflect') this.parried(o, dead);
    // Suppressed fire: a man drops and his squad has not seen where from.
    if (now - this.suppressedAt < 0.35 && !isMelee(source) && !this.known.has('suppressed') && !dead.squad.members.some(m => m !== dead && m.sees)) {
      const a = this.near(o, dead.e.position, 25, 'notice', false, dead);
      if (a && a.squad === dead.squad) this.event(o, 'suppressed', a);
    }
    // A run of blade kills: the net asks for a new category.
    if (BLADE_SOURCES.has(source)) {
      this.bladeAt[this.bladeHead] = now;
      this.bladeHead = (this.bladeHead + 1) % NINJA_KILLS;
      let n = 0;
      for (let i = 0; i < NINJA_KILLS; i++) if (now - this.bladeAt[i]! <= NINJA_WINDOW) n++;
      if (n >= NINJA_KILLS && !this.known.has('ninja')) {
        const r = this.radioman(o, dead);
        if (r) this.event(o, 'ninja', r);
      }
    }
    // Every kill counts from the start of the match, seen or not; the count is said aloud, by a man near the body, only once
    // the side knows what did it.
    const sub = subjectOfSource(source);
    if (!sub) return;
    const n = (this.kills.get(sub) ?? 0) + 1;
    this.kills.set(sub, n);
    // The joke turning to fear waits for a kill that is not counted aloud (the count is said at its marks).
    if (n >= TURN_KILLS && !COUNTS.includes(n) && this.turn(o, sub, dead)) return;
    if (!this.known.has(sub) || !COUNTS.includes(n) || (this.countSaid.get(sub) ?? 0) >= n) return;
    const a = this.near(o, dead.e.position, 30, 'gearCount', false, dead);
    if (!a) return;
    const b = this.talk.mate(a, 'gearCountReply', SHOUT_RANGE, CAST.log);
    const c = this.talk.open('gearCount', a, b);
    if (!c) return;
    this.countSaid.set(sub, n);
    c.subject = sub;
    c.slots.count = countWord(n);
    c.nextAt = now + 1;
    c.step('a', 'gearCount', { essential: true, patience: PATIENCE });
    if (b) c.step('b', 'gearCountReply', { personal: true, patience: PATIENCE });
  }

  /** Kills by the weapon behind this subject (the glowing sword's kills are the sword's). */
  private blood(sub: Subject): Record<string, boolean> {
    return (this.kills.get(sub === 'energyBlade' ? 'sword' : sub) ?? 0) > 0 ? BLOODED : NO_FLAGS;
  }

  /**
   * The joke is over: a man near the body, of a side that laughed at the sword (or the shovel...), says so, and a friend answers.
   * Once a subject a match. The glowing sword's kills are the sword's: said as the glowing one when they know it glows.
   */
  private turn(o: Outpost, sub: Subject, dead: Soldier): boolean {
    const said: Subject = sub === 'sword' && this.amused.has('energyBlade') ? 'energyBlade' : sub;
    if (!this.amused.has(said) || this.turnedOn.has(said)) return false;
    const a = this.near(o, dead.e.position, 30, 'meleeTurn', false, dead);
    if (!a) return false;
    const b = this.talk.mate(a, 'meleeTurnReply', SHOUT_RANGE, CAST.flat);
    const c = this.talk.open('meleeTurn', a, b);
    if (!c) return false;
    this.turnedOn.add(said);
    if (said === 'energyBlade') this.turnedOn.add('sword');
    c.subject = said;
    c.nextAt = this.now + 0.8;
    c.step('a', 'meleeTurn', { essential: true, personal: true, patience: PATIENCE });
    if (b) c.step('b', 'meleeTurnReply', { personal: true, patience: PATIENCE });
    return true;
  }

  /** A squad's operator to ask the net, preferring the dead man's squad. */
  private radioman(o: Outpost, dead: Soldier): Soldier | null {
    const own = dead.squad.radioman;
    if (own && own !== dead && own.fighting && this.talk.can(own, 'radioNotice')) return own;
    for (const q of o.squads) if (q.radioman?.fighting && this.talk.can(q.radioman, 'radioNotice')) return q.radioman;
    return null;
  }

  /** A man the sword's guard turned his own round on. */
  private parried(o: Outpost, s: Soldier): void {
    if (this.known.has('parry')) return;
    const a = this.near(o, s.e.position, 25, 'notice', false, s);
    if (a) this.event(o, 'parry', a);
  }

  private hit(enemy: object, source: string, killed: boolean): void {
    const o = this.talk.o;
    if (!o || !this.host) return;
    const s = soldierOf(enemy);
    if (!s || !s.e.alive) return;
    if ((source === 'sword_parry' || source === 'sword_deflect') && !killed) {
      if (!this.known.has('parry') && this.talk.can(s, 'notice')) this.event(o, 'parry', s);
      return;
    }
    if (!KICK_SOURCES.has(source) || killed) return;
    // Kicked across the room: his squadmate saw it. Watched for a fall off a ledge as well.
    const l = this.ledges.find(x => !x.live) ?? null;
    if (l) {
      l.live = true;
      l.s = s;
      l.uid = s.e.uid;
      l.y = s.e.position.y;
      l.until = this.now + LEDGE_WATCH;
    }
    if (this.known.has('kickFly')) return;
    const a = this.near(o, s.e.position, 25, 'notice', false, s);
    if (a) this.event(o, 'kickFly', a, s);
  }

  private ledge(o: Outpost, l: Ledge, now: number): void {
    const s = l.s;
    if (!s || now > l.until || s.e.uid !== l.uid || this.known.has('ledge')) {
      l.live = false;
      l.s = null;
      return;
    }
    if (s.e.position.y > l.y - LEDGE_DROP) return;
    l.live = false;
    l.s = null;
    const a = this.near(o, s.e.position, 40, 'notice', false, s);
    if (a) this.event(o, 'ledge', a, s);
  }

  private scrambled(uid: number): void {
    const o = this.talk.o;
    if (!o || !this.host || this.known.has('scramble')) return;
    const s = o.soldiers.find(x => x.e.uid === uid) ?? null;
    if (!s) return;
    const a = this.near(o, s.e.position, 25, 'notice', false, s);
    if (a) this.event(o, 'scramble', a, s, this.talk.can(s, 'noticeAsk') ? s : null);
  }

  /** Dashing and hopping in plain view: a marksman loses his patience ("Hold still!"). */
  private hop(): void {
    const o = this.talk.o;
    if (!o || !this.host) return;
    const now = this.now;
    this.hopAt[this.hopHead] = now;
    this.hopHead = (this.hopHead + 1) % HOP_COUNT;
    for (let i = 0; i < HOP_COUNT; i++) if (now - this.hopAt[i]! > 3) return;
    let a: Soldier | null = null;
    for (const s of o.soldiers) {
      if (!s.fighting || !s.sees || !this.talk.can(s, 'holdStill')) continue;
      if (s.role === 'marksman') {
        a = s;
        break;
      }
      a ??= Math.random() < 0.3 ? s : null;
    }
    if (a) this.talk.comms.say('holdStill', a);
  }

  // -------------------------------------------------------------------------------------------
  // Read by every line (Comms.read)
  // -------------------------------------------------------------------------------------------

  /** His nickname as a fact, once they know the gear he is after: "Sword guy, left side!". Co-op: `coop`. */
  nick(s: Soldier, flags: Record<string, boolean>): void {
    flags.coop = this.recentPlayers >= 2;
    const b = this.bodyOf(s);
    if (!b?.main || !this.named.has(b.main)) return;
    const f = NICK[b.main];
    if (f && Math.random() < NICK_CHANCE) flags[f] = true;
  }

  /** For the debug overlay and tests: what the side knows. */
  knows(sub: Subject): boolean {
    return this.known.has(sub);
  }
}

/**
 * The operator of the nearest other squad who can answer on the net (radio.ts `listener`, but passing over a man who cannot
 * talk: a body still on the roster for a frame after his death, a dazed or burning operator).
 */
export function netListener(o: Outpost, from: OutpostSquad, kind: CommsKind, talk: Pick<Conversations, 'can'>): Soldier | null {
  let best: Soldier | null = null;
  let near = Infinity;
  const at = from.radioman?.e.position ?? from.leader?.e.position ?? null;
  for (const q of o.squads) {
    const r = q.radioman;
    if (q === from || !r || !r.fighting || !q.members.includes(r) || !talk.can(r, kind)) continue;
    const d = at ? r.e.position.distanceToSquared(at) : 0;
    if (d < near) {
      near = d;
      best = r;
    }
  }
  return best;
}

/** The weapon's own subject: the first of the kit (two guns or the shield, else the weapon, else its notable mod). */
function mainOf(kit: readonly Subject[], n: number): Subject | null {
  return n > 0 && KIT_SUBJECTS.has(kit[0]!) ? kit[0]! : null;
}

export type { Convo };
