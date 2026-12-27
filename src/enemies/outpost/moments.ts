/**
 * What one man does on his own account in the middle of a squad's fight (docs/proposals/soldier-ai-2.md section 6). Small things, each of
 * which answers something the player can see himself doing:
 *
 *   the aim         You put your sights on a man looking out from behind something, and he ducks. If his squad has been at this a while
 *                   (wits.ts `decoy`) his mate comes up as he goes down. Keeping your sights there does not keep him down: he cannot see
 *                   you from behind a wall, so he comes out again in his own time, and does not fall for it twice in a hurry
 *   the empty gun   They hear it click and come (`empty`)
 *   the table       With nothing better to hide behind, a man throws one over and gets in behind it, and a friend with him (`tables`)
 *   the gun         A belt gun whose man is down is worth going for. If the man who goes for it dies on it, nobody else does (`takeOver`)
 *   the radio       A radio man's set is fetched off his body by one of his squad, who then calls in. Shoot him and they have none
 *   refusing        "I'm not going in there." The leader has a word, and a hand for it
 *   the dead        When it is quiet, a man kneels by a friend, says his name and takes his magazines
 *   the cap         Now and then somebody holds something up on the end of his gun to see whether you are awake (`decoy`)
 *   the Elites      Regulars with Elites behind them go in harder, and what is done to a deserter is not lost on those who see it
 *
 * Host only. None of it in stealth mode, none by Elites, none by the Commander's posted men.
 */
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import { CLIP_HIT, clipSeconds } from '../../characters/animation/postures';
import type { FlipTable, PlayerSystem } from '../../core/contracts';
import { chance, dampAngle, rand } from '../../core/math';
import { isMelee } from '../../weapons/melee/data';
import type { AiWorld } from '../aiWorld';
import { finishAttack, type Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import type { CoverSpot } from './cover';
import type { Outpost } from './index';
import { pose, soldierOf, type Errand, type Soldier } from './soldier';
import type { OutpostSquad } from './squad';
import { knows } from './wits';

export const MOMENTS = {
  /** How close to a man's middle your sights have to be, in metres at his distance plus a share of it, and how far off it counts. */
  aimWidth: 0.42,
  aimAngle: 0.012,
  aimRange: 46,
  /** Seconds in your sights before he goes down, by rank, and before he falls for it again. */
  react: { conscript: 0.85, regular: 0.5, veteran: 0.34, elite: 0.24 },
  again: [4.6, 7.4],
  /** Seconds he stays down for it. */
  down: [0.75, 1.5],
  tableReach: 7.5,
  tableEvery: 9,
  /** A man this close to a dropped gun goes for it, this long after. */
  gunReach: 13,
  radioReach: 16,
  gunDelay: [0.9, 2],
  gunShun: 24,
  mournAfter: 9,
  mournReach: 9,
  mournEvery: 30,
} as const;

/** Whoever knows about guns a man can take over (the variants' belt gunner). Nobody does until it is set. */
export interface GunKeeper {
  /** This man carries one that somebody else could pick up. */
  carries(s: Soldier): boolean;
  /** It is on the floor, and where; null when it cannot be told from the body. */
  letGo(s: Soldier): THREE.Vector3 | null;
  /** `s` has it in his hands now, and his own is left where he stands. */
  issue(s: Soldier): void;
}

/** He still has his nerve, and has seen what happened to the last one who went in. */
const NOT_KEEN = 74;

interface Fallen { at: THREE.Vector3; when: number; squad: OutpostSquad; name: number; nick: number; seen: boolean }
interface LooseGun { at: THREE.Vector3; when: number; squad: OutpostSquad; taker: Soldier | null; takerUid: number; died: number }

const _v = new THREE.Vector3();
const _at = new THREE.Vector3();
const flat = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

export class Moments {
  readonly stats = { ducks: 0, decoys: 0, tables: 0, guns: 0, gunsLost: 0, radios: 0, refusals: 0, mourned: 0, empties: 0, elitePush: 0 };
  /** The variants' belt gunner, once there is one (variants wiring). */
  guns: GunKeeper | null = null;
  private aimAt = 0;
  private slowAt = 0;
  private tableAt = 0;
  private mournAt = 0;
  private emptyAt = 0;
  private pushAt = 0;
  private readonly fallen: Fallen[] = [];
  private readonly loose: LooseGun[] = [];
  /** Cover that came with a table, by the table. */
  private readonly behind = new Map<number, CoverSpot[]>();
  private listening = false;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.aimAt = this.slowAt = this.tableAt = this.mournAt = this.emptyAt = this.pushAt = 0;
    this.fallen.length = this.loose.length = 0;
    this.behind.clear();
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  init(): void {
    if (this.listening) return;
    this.listening = true;
    const { events } = this.o.w.ctx;
    events.on('weapon:empty', () => this.heardEmpty());
    events.on('table:broken', t => this.tableGone(t.table));
    events.on('elite:deserter', d => this.deserter(d.target as Enemy, d.what));
  }

  update(now: number): void {
    const { o } = this;
    if (o.isStealthMode) return;
    if (now >= this.aimAt) {
      this.aimAt = now + 0.1;
      this.watchAim(now);
    }
    if (now < this.slowAt) return;
    this.slowAt = now + 0.5;
    o.badGround.tick(now);
    this.gunsOnTheFloor(now);
    this.throwTables(now);
    this.mourn(now);
    this.elitesBehind(now);
  }

  // -------------------------------------------------------------------------------------------
  // The aim
  // -------------------------------------------------------------------------------------------

  private watchAim(now: number): void {
    const { o } = this;
    const { ctx } = o.w;
    const crowd = o.crowd?.players() ?? null;
    const own = ctx.player;
    const armed = !isMelee((ctx.weapons as unknown as { current?: never } | undefined)?.current ?? ('' as never));
    for (const s of o.soldiers) {
      if (s.elite || !s.fighting || s.lastMan || s.task !== 'hold' || !s.spot || s.stage !== 'peek' || !s.exposed || s.blind || !s.e.hasLos || s.e.dist > MOMENTS.aimRange || s.squad.directed) {
        s.aimedSince = -1;
        continue;
      }
      const on = crowd ? crowd.some(c => c.player.alive && this.sightsOn(c.player, s)) : armed && own.alive && this.sightsOn(own, s);
      if (!on) {
        s.aimedSince = -1;
        continue;
      }
      if (s.aimedSince < 0) s.aimedSince = now + rand(-0.1, 0.12);
      if (now < s.duckReadyAt || now - s.aimedSince < MOMENTS.react[s.rank]) continue;
      this.duck(s, now);
    }
  }

  private sightsOn(p: PlayerSystem, s: Soldier): boolean {
    _v.subVectors(s.e.center, p.eye);
    const along = _v.dot(p.forward);
    if (along < 2) return false;
    const off = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
    // Taller than he is wide: half as much counts sideways as up and down, near enough.
    return off < MOMENTS.aimWidth + along * MOMENTS.aimAngle;
  }

  private duck(s: Soldier, now: number): void {
    const { o } = this;
    s.duckReadyAt = now + rand(MOMENTS.again[0], MOMENTS.again[1]);
    s.aimedSince = -1;
    this.stats.ducks++;
    o.hide(s);
    s.nextPeekAt = now + rand(MOMENTS.down[0], MOMENTS.down[1]);
    // Out the other side next time.
    s.hitAt = Math.max(s.hitAt, now - 4);
    if (!knows(s.squad, 'decoy')) return;
    let mate: Soldier | null = null;
    let least = 16;
    for (const m of s.squad.members) {
      if (m === s || !m.fighting || m.task !== 'hold' || m.hasOrder || m.state === 'panicked' || m.reloadUntil > 0 || m.mag <= 0 || m.weapon !== 'primary' || m.silent || m.patient || m.errand
          || m.e.pressure > m.rankDef.pinnedAt * 0.7 || m.aimedSince >= 0 || !m.spot) continue;
      const d = flat(m.e.position, s.e.position) - (m === s.buddy ? 4 : 0);
      if (d < least) {
        least = d;
        mate = m;
      }
    }
    if (!mate) return;
    this.stats.decoys++;
    mate.nextPeekAt = now + 0.12;
    if (mate.stage === 'peek') mate.peekUntil = Math.max(mate.peekUntil, now + 1.8);
    mate.alertUntil = Math.max(mate.alertUntil, now + 3);
    if (!chance(0.3)) return;
    const uid = mate.e.uid;
    o.comms.say('aimedAt', s, null, { noQueue: true });
    o.comms.after(1.1, () => { if (mate!.e.uid === uid && mate!.fighting && mate!.e.alive) o.comms.say('aimedMate', mate!, null, { noQueue: true }); });
  }

  // -------------------------------------------------------------------------------------------
  // The empty gun
  // -------------------------------------------------------------------------------------------

  private heardEmpty(): void {
    const { o } = this;
    const now = o.w.now;
    if (now < this.emptyAt || o.isStealthMode) return;
    let voice: Soldier | null = null;
    for (const q of o.squads) {
      if (q.directed || !q.inContact || !knows(q, 'empty')) continue;
      const ear = q.members.find(m => m.fighting && !m.silent && m.e.dist < 20 && m.state !== 'panicked');
      if (!ear) continue;
      q.opening(2.6);
      if (!voice || ear.e.dist < voice.e.dist) voice = ear;
    }
    if (!voice) return;
    this.emptyAt = now + 9;
    this.stats.empties++;
    o.comms.say('heEmpty', voice);
  }

  // -------------------------------------------------------------------------------------------
  // Tables
  // -------------------------------------------------------------------------------------------

  private throwTables(now: number): void {
    const { o } = this;
    const tables = o.w.ctx.world?.objects?.tables;
    if (!tables || tables.list.length === 0 || now < this.tableAt) return;
    for (const q of o.squads) {
      if (q.directed || !q.inContact || !knows(q, 'tables') || q.members.some(m => m.errand)) continue;
      for (const s of q.members) {
        if (!this.free(s, now) || s.def.base || s.role === 'shield') continue;
        // Only a man who could do with it: in the open, or behind something that is not doing him any good.
        if (s.spot && o.cover.protectedFrom(s.spot, q.threat)) continue;
        const threat = q.threat;
        const d = flat(s.e.position, threat);
        if (d < 6.5 || d > 34) continue;
        const t = this.tableFor(s, tables.list, threat);
        if (!t || !tables.grip(t, threat, _at) || flat(_at, s.e.position) > MOMENTS.tableReach + 1.5) continue;
        if (!this.send(s, { kind: 'table', at: _at.clone(), id: t.id, who: null, stage: 'go', since: now, began: now, done: false })) continue;
        this.tableAt = now + MOMENTS.tableEvery;
        o.comms.say('tableOver', s, null, { noQueue: true });
        return;
      }
    }
  }

  private tableFor(s: Soldier, list: readonly FlipTable[], threat: THREE.Vector3): FlipTable | null {
    let best: FlipTable | null = null;
    let least: number = MOMENTS.tableReach;
    for (const t of list) {
      if (t.state !== 'standing' || Math.abs(t.position.y - s.e.position.y) > 1) continue;
      const d = flat(t.position, s.e.position);
      // Not one that is nearer him than you.
      if (d >= least || flat(t.position, threat) < 5) continue;
      least = d;
      best = t;
    }
    return best;
  }

  /** It is over. Cover for him behind it, and for a friend. */
  private behindTable(s: Soldier, t: FlipTable, now: number): void {
    const { o } = this;
    this.stats.tables++;
    const spots: CoverSpot[] = [];
    for (const p of t.shelter) spots.push(o.cover.add(p, t.facing));
    this.behind.set(t.id, spots);
    if (spots.length === 0) return;
    spots.sort((a, b) => a.position.distanceToSquared(s.e.position) - b.position.distanceToSquared(s.e.position));
    o.order(s, spots[0]!.position, spots[0]!, 2, 0, 2, 1);
    if (!spots[1]) return;
    let mate: Soldier | null = null;
    let least = 11;
    for (const m of s.squad.members) {
      if (m === s || !this.free(m, now) || m.role === 'shield' || (m.spot && o.cover.protectedFrom(m.spot, s.squad.threat))) continue;
      const d = flat(m.e.position, spots[1].position);
      if (d < least) {
        least = d;
        mate = m;
      }
    }
    if (mate) o.order(mate, spots[1].position, spots[1], 2, 0.2, 1, 1);
  }

  private tableGone(t: FlipTable): void {
    const spots = this.behind.get(t.id);
    if (!spots) return;
    this.behind.delete(t.id);
    for (const spot of spots) {
      this.o.cover.drop(spot);
      for (const s of this.o.soldiers) if (s.spot === spot) { s.leaveCover(); s.squad.thinkAt = Math.min(s.squad.thinkAt, this.o.w.now + 0.1); }
    }
  }

  // -------------------------------------------------------------------------------------------
  // The gun
  // -------------------------------------------------------------------------------------------

  /** A man left the field: his gun may be worth something, and somebody may come and find him later. */
  onDead(s: Soldier, now: number): void {
    if (s.elite || this.o.isStealthMode) return;
    if (this.fallen.length > 24) this.fallen.shift();
    this.fallen.push({ at: s.e.position.clone(), when: now, squad: s.squad, name: s.name, nick: s.nick, seen: false });
    for (const g of this.loose) {
      if (g.taker !== s || s.e.uid !== g.takerUid) continue;
      // The man who went for it died on it. The next one thinks about that.
      g.taker = null;
      g.died++;
      g.when = now;
      this.stats.gunsLost++;
      const m = g.squad.members.find(k => k.fighting && !k.silent);
      if (m) this.o.comms.after(0.8, () => { if (m.fighting && m.e.alive) this.o.comms.say('gunLeave', m); });
    }
    // Shot out of his hands, or let go of as he went down, it is on the floor already.
    if (!this.guns?.carries(s) || s.weapon !== 'primary') return;
    this.gunDown(s, this.guns.letGo(s) ?? s.e.position.clone(), now);
  }

  /** The belt gun is on the floor at `at`: its man is dead, down, or has lost it. */
  gunDown(s: Soldier, at: THREE.Vector3, now: number): void {
    if (s.elite || this.o.isStealthMode || !this.guns?.carries(s) || this.loose.some(g => g.at === at)) return;
    if (this.loose.length >= 4) this.loose.shift();
    this.loose.push({ at, when: now + rand(MOMENTS.gunDelay[0], MOMENTS.gunDelay[1]), squad: s.squad, taker: null, takerUid: 0, died: 0 });
  }

  private gunsOnTheFloor(now: number): void {
    if (!this.guns || this.loose.length === 0) return;
    const { o } = this;
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const g = this.loose[i]!;
      // Its own man got back to it, or it has lain there long enough.
      if (now - g.when > 40 || (!g.taker && o.soldiers.some(s => s.e.alive && this.guns!.carries(s) && s.fighting && s.weapon === 'primary' && s.squad === g.squad))) {
        this.loose.splice(i, 1);
        continue;
      }
      if (g.taker || now < g.when || (g.died > 0 && now - g.when < MOMENTS.gunShun) || !knows(g.squad, 'takeOver')) continue;
      let best: Soldier | null = null;
      let least: number = MOMENTS.gunReach;
      for (const s of o.soldiers) {
        if (!this.free(s, now) || s.def.base || s.role !== 'rifle' || s.variant || s.e.id !== 'trooper' || s.squad.directed || (s.squad !== g.squad && g.squad.fighters() > 0) || Math.abs(s.e.position.y - g.at.y) > 1.5 || s.e.pressure > 0.45) continue;
        const d = flat(s.e.position, g.at) + (s.state === 'steady' ? 0 : 5) + (s.isLeader ? 4 : 0);
        if (d < least) {
          least = d;
          best = s;
        }
      }
      if (!best || !this.send(best, { kind: 'gun', at: g.at.clone(), id: i, who: null, stage: 'go', since: now, began: now, done: false })) continue;
      g.taker = best;
      g.takerUid = best.e.uid;
      const lead = best.squad.leader;
      if (lead && lead !== best && lead.fighting) o.comms.say('gunUp', lead);
    }
  }

  /** What to do once he has the set, by the man fetching it. */
  private readonly sets = new WeakMap<Soldier, (s: Soldier) => void>();

  /** The nearest man of the squad with nothing better to do goes for the set. False when there is none, or no way there. */
  fetchRadio(q: OutpostSquad, at: THREE.Vector3, got: (s: Soldier) => void): boolean {
    if (!livelySquads(this.o.w.ctx)) return false;
    const now = this.o.w.now;
    let best: Soldier | null = null;
    let least: number = MOMENTS.radioReach;
    for (const s of q.members) {
      if (!this.free(s, now) || s.def.base || s.role === 'shield' || Math.abs(s.e.position.y - at.y) > 1.5 || s.e.pressure > 0.5) continue;
      const d = flat(s.e.position, at) + (s.isLeader ? 4 : 0);
      if (d < least) {
        least = d;
        best = s;
      }
    }
    if (!best) return false;
    const d = flat(best.e.position, at) || 1;
    _at.set(at.x + ((best.e.position.x - at.x) / d) * 0.6, at.y, at.z + ((best.e.position.z - at.z) / d) * 0.6);
    this.sets.set(best, got);
    return this.send(best, { kind: 'radio', at: _at.clone(), id: 0, who: null, stage: 'go', since: now, began: now, done: false });
  }

  // -------------------------------------------------------------------------------------------
  // "I'm not going in there."
  // -------------------------------------------------------------------------------------------

  /** His nerve is going, or he has it and has just seen what happened to the last man who went in. Veterans go. */
  private reluctant(q: OutpostSquad, s: Soldier): boolean {
    if (s.state === 'shaken') return true;
    if (s.state !== 'steady' || q.lossesLately === 0 || s.rank === 'veteran' || s.rank === 'elite') return false;
    return s.morale < NOT_KEEN || chance(0.25);
  }

  /** The leader has just ordered them in. A shaken man may say no, and be shown that it was not a question. True when it is played. */
  refuse(q: OutpostSquad, now: number): boolean {
    if (!livelySquads(this.o.w.ctx)) return false;
    const lead = q.leader;
    if (!lead?.fighting || lead.state === 'panicked' || this.o.nerve.busy(lead)) return false;
    for (const s of q.members) {
      if (s === lead || !s.fighting || !this.reluctant(q, s) || s.errand || this.o.nerve.busy(s) || s.e.position.distanceToSquared(lead.e.position) > 49 || !chance(0.3)) continue;
      // He stays where he is while the others get ready, and says so once the leader has finished.
      s.cancelOrder();
      s.orderLockUntil = now + 4.6;
      s.orderPriority = 1;
      const uid = s.e.uid;
      const here = (): boolean => s.e.uid === uid && s.fighting && s.e.alive && !this.o.nerve.busy(s);
      const go = (): void => {
        s.orderLockUntil = 0;
        s.rushAt = 0;
      };
      const { comms, nerve } = this.o;
      comms.after(1.5, () => {
        if (!here()) return;
        if (comms.say('refuseGo', s, null, { force: true }) < 0) return go();
        this.stats.refusals++;
        nerve.gesture(s, 'refuse');
        comms.after(1.4, () => {
          if (!here() || !lead.fighting) return go();
          comms.say('refuseShove', lead, null, { force: true });
          if (s.e.position.distanceToSquared(lead.e.position) < 9) {
            nerve.gesture(lead, 'shove');
            nerve.gesture(s, 'shoved', this.o.w.now, 0.05);
          } else nerve.gesture(lead, 'handGo');
          comms.after(1.4, () => {
            if (!here()) return;
            go();
            nerve.steady(s, 8, 5);
            comms.say('refuseGoes', s, null, { noQueue: true });
          });
        });
      });
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // The dead
  // -------------------------------------------------------------------------------------------

  private mourn(now: number): void {
    const { o } = this;
    if (now < this.mournAt) return;
    for (const f of this.fallen) {
      if (f.seen || now - f.when < MOMENTS.mournAfter || now - f.when > 150) continue;
      for (const q of o.squads) {
        if (q.directed || now - q.seenAt < MOMENTS.mournAfter || q.members.some(m => m.errand)) continue;
        const s = q.members.find(m => this.free(m, now) && !m.isLeader && m.e.pressure < 0.1 && Math.abs(m.e.position.y - f.at.y) < 1 && flat(m.e.position, f.at) < (q === f.squad ? MOMENTS.mournReach : 4));
        if (!s) continue;
        f.seen = true;
        this.mournAt = now + MOMENTS.mournEvery;
        const d = flat(s.e.position, f.at) || 1;
        _at.set(f.at.x + ((s.e.position.x - f.at.x) / d) * 0.7, f.at.y, f.at.z + ((s.e.position.z - f.at.z) / d) * 0.7);
        if (this.send(s, { kind: 'mourn', at: _at.clone(), id: f.nick, who: null, stage: 'go', since: now, began: now, done: false })) return;
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Elites about
  // -------------------------------------------------------------------------------------------

  /** Regulars with Elites at their backs go in. They are more afraid of what is behind them. */
  private elitesBehind(now: number): void {
    const { o } = this;
    if (now < this.pushAt) return;
    this.pushAt = now + 3;
    if (!o.soldiers.some(s => s.elite && s.fighting)) return;
    for (const q of o.squads) {
      const lead = q.leader;
      if (q.directed || q.eliteTeam || !lead?.fighting || !q.inContact || q.drill === 'rush' || lead.state === 'panicked' || lead.elite) continue;
      if (!o.soldiers.some(m => m.elite && m.fighting && m.e.position.distanceToSquared(lead.e.position) < 256)) continue;
      if (!chance(0.35)) continue;
      this.pushAt = now + rand(16, 26);
      this.stats.elitePush++;
      q.opening(3.5);
      o.comms.say('elitePush', lead);
      return;
    }
  }

  /** One of theirs has just been shot by their own side for running. */
  private deserter(target: Enemy, what: string): void {
    if (what !== 'shot') return;
    const { o } = this;
    const now = o.w.now;
    let first: Soldier | null = null;
    let second: Soldier | null = null;
    for (const s of o.soldiers) {
      if (s.elite || !s.fighting || s.e === target || s.e.position.distanceToSquared(target.position) > 324) continue;
      // He stops what he is doing and looks, and then he looks somewhere else.
      if (s.task === 'hold' && !s.e.attack) {
        s.attention.attend('voice', target.center, now);
        s.attention.startledAt = now;
        s.nextPeekAt = Math.max(s.nextPeekAt, now + rand(0.9, 1.7));
      }
      if (!first) first = s;
      else if (!second && s.voice !== first.voice) second = s;
    }
    if (!first) return;
    const a = first, b = second;
    o.comms.after(1.1, () => { if (a.fighting && a.e.alive) o.comms.say('deserterSeen', a); });
    if (b) o.comms.after(3, () => { if (b.fighting && b.e.alive) o.comms.say('deserterAfter', b); });
  }

  // -------------------------------------------------------------------------------------------
  // Going and doing it
  // -------------------------------------------------------------------------------------------

  /** Nothing else on his plate. */
  free(s: Soldier, now: number): boolean {
    const e = s.e;
    return s.fighting && !s.elite && !s.silent && !s.errand && !s.patient && !s.scramble && !s.throwKind && !s.lastMan && s.weapon === 'primary' && s.reloadUntil <= now && s.state !== 'panicked'
      && !s.squad.directed && e.alive && !e.downed && e.stagger <= 0 && e.burning <= 0 && e.maim.arms === 2 && e.maim.legs === 2 && !s.injuries.concussed(now) && !this.o.nerve.busy(s) && !this.o.fireDrill?.busy(s);
  }

  private send(s: Soldier, errand: Errand): boolean {
    const { o } = this;
    if (!o.routeTo(s, errand.at)) return false;
    if (s.route.length > 22) {
      s.route.clear();
      return false;
    }
    if (s.e.attack) finishAttack(s.e, o.w, true);
    s.cancelOrder();
    s.leaveCover();
    s.task = 'hold';
    s.errand = errand;
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    return true;
  }

  drop(s: Soldier): void {
    const job = s.errand;
    s.errand = null;
    if (!job) return;
    s.route.clear();
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    if (job.kind === 'gun') for (const g of this.loose) if (g.taker === s) g.taker = null;
    s.squad.thinkAt = Math.min(s.squad.thinkAt, this.o.w.now + 0.2);
  }

  /** One frame of a man on an errand. */
  run(e: Enemy, s: Soldier, dt: number, walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): void {
    const job = s.errand;
    if (!job) return;
    const { o } = this;
    const now = o.w.now;
    if (job.stage === 'go') {
      if (now - job.began > 7 || e.pressure > s.rankDef.pinnedAt * 1.2 || (now - s.hitAt < 0.1 && chance(0.4))) return this.drop(s);
      e.mode = 'point';
      e.face = 'move';
      e.pace = (flat(e.position, job.at) < 2 ? 2.8 : 6) / e.def.speed;
      if (walk(e, s, o.w) || flat(e.position, job.at) < 0.4) {
        if (flat(e.position, job.at) > 1) return this.drop(s);
        this.reach(e, s, job, now);
      }
      return;
    }
    e.mode = 'hold';
    e.face = 'lock';
    e.moveTarget.copy(e.position);
    const t = now - job.since;
    if (job.kind === 'table') {
      e.yaw = dampAngle(e.yaw, Math.atan2(s.squad.threat.x - e.position.x, s.squad.threat.z - e.position.z), 12, dt);
      if (!job.done && t >= CLIP_HIT.flipTable) {
        job.done = true;
        const tables = o.w.ctx.world.objects.tables;
        const table = tables?.list.find(x => x.id === job.id);
        if (!table || !tables!.flip(table, e.position)) return this.drop(s);
        s.errand = null;
        this.behindTable(s, table, now);
        s.errand = job;
      }
      if (t < clipSeconds('flipTable')) return;
      s.errand = null;
      e.thinkAt = 0;
      e.behaviourUntil = 0;
    } else if (job.kind === 'gun') {
      if (!job.done && t >= CLIP_HIT.pickUp) {
        job.done = true;
        this.stats.guns++;
        for (let i = this.loose.length - 1; i >= 0; i--) if (this.loose[i]!.taker === s) o.offTheFloor(this.loose.splice(i, 1)[0]!.at);
        this.guns?.issue(s);
        o.comms.say('gunGot', s);
      }
      if (t >= clipSeconds('pickUp')) this.drop(s);
    } else if (job.kind === 'radio') {
      // Off his back, and up to the ear.
      if (!job.done && t >= clipSeconds('pickUp') - 0.2) {
        job.done = true;
        this.stats.radios++;
        pose(e, 'radio');
        this.sets.get(s)?.(s);
      }
      if (t >= clipSeconds('pickUp') + 1.9) this.drop(s);
    } else if (job.kind === 'mourn') {
      if (!job.done && t > 0.7) {
        job.done = true;
        this.stats.mourned++;
        o.comms.say('friendFound', s);
        s.reserve++;
      }
      if (t > 2.7 || e.pressure > 0.2 || s.sees) this.drop(s);
    } else this.drop(s);
  }

  private reach(e: Enemy, s: Soldier, job: Errand, now: number): void {
    s.route.clear();
    job.stage = 'do';
    job.since = now;
    pose(e, job.kind === 'table' ? 'flipTable' : job.kind === 'mourn' ? 'kneelBy' : 'pickUp');
  }
}

export function momentBehaviours(walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): Behaviour[] {
  return [
    {
      name: 'errand',
      score: e => (soldierOf(e)?.errand && soldierOf(e)!.fighting ? 3.45 : 0),
      enter(e) {
        const s = soldierOf(e)!;
        s.exposed = s.suppressing = s.blind = false;
        e.mode = 'point';
        e.face = 'move';
        e.pace = 6 / e.def.speed;
        pose(e, 'ready');
      },
      frame(e, w, dt) { w.enemies.outpost?.moments.run(e, soldierOf(e)!, dt, walk); },
      exit(e, w) {
        const s = soldierOf(e);
        if (s?.errand) w.enemies.outpost?.moments.drop(s);
        pose(e, 'stand');
      },
    },
  ];
}
