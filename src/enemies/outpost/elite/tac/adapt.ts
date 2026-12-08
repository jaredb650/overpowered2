/**
 * What the player leaned on last round changes how they fight this one (docs/notes/elite-tactics.md, "Adaptations"). This
 * file owns the habits about position: explosives, long and head shots, blade and boot, height, camping, air support and
 * rounds through shields. Fire, flash and the bolt-on visor are the survival builder's.
 *
 * Counted over a round; decided when it is cleared; announced (host.adapt) when the next round's first team arrives, so a
 * man says it; dropped after two rounds without the habit.
 */
import * as THREE from 'three';
import type { DamageInfo } from '../../../../core/contracts';
import type { KillEvent } from '../../../../core/gameplay';
import { rand } from '../../../../core/math';
import { muzzleOf } from '../../../attacks';
import { isMelee } from '../../../../weapons/melee/data';
import type { Soldier } from '../../soldier';
import type { CoverSpot } from '../../cover';
import { ELITE_DISCIPLINE } from '../survivalPlan';
import type { EliteAdaptationId, EliteId, EliteTeamId } from '../plan';
import { piercesShields, shieldRay } from '../shield';
import { ADAPT } from './numbers';
import { goTo, leaveSpot } from './place';
import { onJob, type TeamBrain } from './state';
import type { Tac } from './tac';

export const OWNED: readonly EliteAdaptationId[] = ['explosive', 'sniper', 'melee', 'vertical', 'camp', 'air', 'shield'];
/** Kept for the run once learnt: the headshot habit also bolts on the survival side's visor armour. */
const KEPT: ReadonlySet<EliteAdaptationId> = new Set<EliteAdaptationId>(['sniper']);

/** What was counted in one round. */
export interface HabitCount {
  kills: number;
  blast: number;
  long: number;
  melee: number;
  /** Seconds of fighting, of them up high or off the floor, and holding one spot. */
  fight: number;
  high: number;
  camp: number;
  calls: number;
  pierce: number;
}

export const freshCount = (): HabitCount => ({ kills: 0, blast: 0, long: 0, melee: 0, fight: 0, high: 0, camp: 0, calls: 0, pierce: 0 });

const many = (n: number, of: number, least: number, share: number): boolean => n >= least || (n >= 2 && of > 0 && n / of >= share);

/** The habits a round's counts show. Pure. */
export function readHabits(c: HabitCount, out: Set<EliteAdaptationId> = new Set()): Set<EliteAdaptationId> {
  out.clear();
  if (many(c.blast, c.kills, ADAPT.blastKills, ADAPT.blastShare)) out.add('explosive');
  if (many(c.long, c.kills, ADAPT.longKills, ADAPT.longShare)) out.add('sniper');
  if (many(c.melee, c.kills, ADAPT.meleeKills, ADAPT.meleeShare)) out.add('melee');
  if (c.high >= ADAPT.highSeconds && c.fight > 0 && c.high / c.fight >= ADAPT.highShare) out.add('vertical');
  if (c.camp >= ADAPT.campSeconds && c.fight > 0 && c.camp / c.fight >= ADAPT.campShare) out.add('camp');
  if (c.calls > 0) out.add('air');
  if (c.pierce >= ADAPT.pierceHits) out.add('shield');
  return out;
}

const SPECIAL: Readonly<Partial<Record<EliteAdaptationId, EliteId>>> = { melee: 'elite_gunner', sniper: 'elite_sniper', air: 'elite_rocketeer' };

/** Who gives up his seat to the new man: a rifleman or an SMG, last seats first so the leader stays. */
function seatFor(members: readonly EliteId[]): number {
  for (let i = members.length - 1; i >= 0; i--) if (members[i] === 'elite_smg') return i;
  for (let i = members.length - 1; i >= 0; i--) if (members[i] === 'elite_trooper') return i;
  return -1;
}

export class Habits {
  readonly count = freshCount();
  /** Read last round, to be announced when the next team is in. */
  readonly pending = new Set<EliteAdaptationId>();
  private readonly seen = new Set<EliteAdaptationId>();
  private readonly unseen = new Map<EliteAdaptationId, number>();
  private composedRound = -1;
  private added = new Set<EliteAdaptationId>();
  /** Where each player (by co-op slot; alone, the one) last settled, and for how long they have stayed there. */
  private readonly camps = [0, 1, 2, 3].map(() => ({ at: new THREE.Vector3(), since: 0 }));

  constructor(private readonly tac: Tac) {}

  reset(): void {
    Object.assign(this.count, freshCount());
    this.pending.clear();
    this.unseen.clear();
    this.composedRound = -1;
    this.added.clear();
    for (const c of this.camps) c.since = 0;
  }

  killed(k: KillEvent): void {
    const d = k.damage;
    if (d.source === 'lab' || d.source === ELITE_DISCIPLINE) return;
    const c = this.count;
    c.kills++;
    if (d.type === 'explosive' || k.explosionId !== null) c.blast++;
    else if (d.type === 'slash' || isMelee(d.source) || d.source === 'kick') c.melee++;
    else if (k.distance >= ADAPT.longRange || (k.headshot && k.distance >= ADAPT.headRange)) c.long++;
  }

  /** A hit on a shield bearer, or a man behind one, by a round that goes straight through shields. */
  hit(s: Soldier, d: DamageInfo): void {
    if (!s.elite) return;
    const extra = d as DamageInfo & { armorPiercing?: boolean; load?: string; shieldMode?: string };
    if (d.type === 'explosive' || !piercesShields(d.source, extra.armorPiercing, extra.load, extra.shieldMode)) return;
    const t = s.elite.tactics;
    if ((s.elite.id === 'elite_riot' && s.e.shield) || t.kind === 'shelter') this.count.pierce++;
  }

  called(): void {
    this.count.calls++;
    if (this.tac.has('air')) this.tac.airUntil = this.tac.w.now + ADAPT.airHide;
  }

  /**
   * Four times a second while anyone is fighting: where the fight is spent. In co-op any player up high, or holding one spot,
   * counts (once, however many do).
   */
  sample(dt: number, fighting: number, reference: number): void {
    if (fighting === 0) return;
    const c = this.count;
    c.fight += dt;
    const crowd = this.tac.o.crowd?.players();
    let high = false;
    let camp = false;
    if (!crowd) {
      const player = this.tac.w.player;
      high = !!this.tac.w.ctx.player?.wallRunning || !player.grounded || player.position.y - reference > ADAPT.highAbove;
      camp = this.settled(0, player.position, dt);
    } else {
      for (let i = 0; i < crowd.length; i++) {
        const player = crowd[i]!.player;
        if (!player.alive) continue;
        if (player.wallRunning || !player.grounded || player.position.y - reference > ADAPT.highAbove) high = true;
        if (this.settled(crowd[i]!.slot, player.position, dt)) camp = true;
      }
    }
    if (high) c.high += dt;
    if (camp) c.camp += dt;
  }

  /** Has this player been in about one place long enough to be camping it? */
  private settled(slot: number, p: THREE.Vector3, dt: number): boolean {
    const camp = this.camps[slot & 3]!;
    if (camp.at.distanceToSquared(p) > ADAPT.campRadius * ADAPT.campRadius) {
      camp.at.copy(p);
      camp.since = 0;
      return false;
    }
    camp.since += dt;
    return camp.since > ADAPT.campAfter;
  }

  /** The round is over: what did he lean on? */
  roundCleared(): void {
    readHabits(this.count, this.seen);
    this.pending.clear();
    for (const id of OWNED) {
      if (this.seen.has(id)) {
        this.unseen.set(id, 0);
        if (!this.tac.has(id)) this.pending.add(id);
        continue;
      }
      const n = (this.unseen.get(id) ?? 0) + 1;
      this.unseen.set(id, n);
      if (this.tac.has(id) && n >= ADAPT.forget && !KEPT.has(id)) this.tac.host.adapt(id, false);
    }
    Object.assign(this.count, freshCount());
  }

  /** A team is on the field: now there is somebody to say what has changed. */
  announce(): void {
    if (this.pending.size === 0) return;
    for (const id of this.pending) this.tac.host.adapt(id, true);
    this.pending.clear();
  }

  private wants(id: EliteAdaptationId): boolean {
    return this.pending.has(id) || this.tac.has(id);
  }

  /** The coming round's men answer the habit: more shotguns, a counter-marksman, an extra rocket. The count stays. */
  compose(type: EliteTeamId, members: EliteId[], round: number): void {
    if (type === 'advisors') return;
    if (round !== this.composedRound) {
      this.composedRound = round;
      this.added.clear();
    }
    for (const id of ['sniper', 'air', 'melee'] as const) {
      if (!this.wants(id)) continue;
      const man = SPECIAL[id]!;
      // One counter-marksman and one extra rocket a round; a shotgun in every team that has a seat for one.
      if (id !== 'melee' && (this.added.has(id) || members.includes(man))) continue;
      const seat = seatFor(members);
      if (seat < 0) continue;
      members[seat] = man;
      this.added.add(id);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// What each looks like in the fight
// ---------------------------------------------------------------------------------------------------------------------------

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Smoke thrown over a long lane, and nobody runs it in a straight line. */
export function sniperTricks(tac: Tac, b: TeamBrain, men: readonly Soldier[], dist: number, now: number): void {
  if (b.seeing && dist > ADAPT.smokeFrom && now - b.smokeAt > ADAPT.smokeEvery && (b.phase === 'form' || b.phase === 'bound' || b.phase === 'hunt')) {
    _p.lerpVectors(b.anchor!.e.position, b.threat, 0.45);
    if (tac.snap(_p, 6)) {
      b.smokeAt = now;
      tac.o.commander.smoke.pop(_p);
      tac.stats.smokes++;
      tac.host.say(men[men.length - 1] ?? null, 'order');
    }
  }
  for (const s of men) {
    const t = s.elite!.tactics;
    if (t.kind === 'shelter' || (t.kind === 'point' && b.shielded)) continue;
    t.weave = ADAPT.zigzag;
  }
}

/** He is up high: one man stops what he is doing and keeps his gun on him. */
export function verticalWatch(tac: Tac, b: TeamBrain, men: readonly Soldier[]): void {
  const player = tac.w.player;
  const high = b.anchor !== null && (player.position.y - b.anchor.e.position.y > ADAPT.highAbove || tac.w.ctx.player?.wallRunning === true || !player.grounded);
  let watcher: Soldier | null = null;
  for (const kind of ['flank', 'gun', 'shelter', 'bound'] as const) {
    watcher = men.find(s => s.elite!.tactics.kind === kind && s.elite!.id !== 'elite_warden') ?? null;
    if (watcher) break;
  }
  if (!watcher) return;
  const t = watcher.elite!.tactics;
  // Watching even when he is down: that is the man looking up at the walls and rooftops.
  t.watch.copy(player.eye);
  t.watch.y += high ? 0 : 2.5;
  t.face = 'watch';
  t.fire = 'free';
  t.posture = 'stand';
  if (high && watcher.sees) t.hasGoal = false;
}

/** Against rounds that go through them, the shield stands off square and weaves, and two bearers close up. */
export function shieldAngle(tac: Tac, b: TeamBrain, anchor: Soldier, now: number): void {
  if (now >= b.angleAt) {
    b.angleAt = now + ADAPT.angleEvery;
    b.angleSide = b.angleSide === 1 ? -1 : 1;
  }
  const t = anchor.elite!.tactics;
  const p = anchor.e.position;
  const bearing = Math.atan2(b.threat.x - p.x, b.threat.z - p.z) + b.angleSide * ADAPT.angle;
  t.face = 'watch';
  t.watch.set(p.x + Math.sin(bearing) * 6, p.y + 1.2, p.z + Math.cos(bearing) * 6);
  for (const other of tac.brains.values()) {
    if (other === b || !other.shielded || !other.anchor || other.team.serial > b.team.serial) continue;
    const o = other.anchor.e.position;
    if (o.distanceTo(p) > 14 || Math.abs(o.y - p.y) > 1.5) continue;
    // Edge to edge, on the side we are already on.
    const rx = -other.fwd.z, rz = other.fwd.x;
    const side = (p.x - o.x) * rx + (p.z - o.z) * rz >= 0 ? 1 : -1;
    goTo(tac, anchor, o.x + rx * side * 1.9, o.y, o.z + rz * side * 1.9, 1.2);
    break;
  }
}

/** Indoor cover on this map, found once. */
let indoorSpots: CoverSpot[] | null = null;
let indoorFor: unknown = null;

function indoors(tac: Tac): readonly CoverSpot[] {
  const cover = tac.o.cover;
  if (indoorSpots && indoorFor === cover.spots) return indoorSpots;
  indoorFor = cover.spots;
  const graph = tac.o.platoon.graph;
  indoorSpots = graph.built ? cover.spots.filter(s => graph.roomAt(s.position)?.isIndoorRoom === true) : [];
  return indoorSpots;
}

/** His air support is overhead: everyone gets under a roof, apart. */
export function hideOrders(tac: Tac, men: readonly Soldier[], now: number): void {
  const spots = indoors(tac);
  for (const s of men) {
    const t = s.elite!.tactics;
    t.face = 'threat';
    t.fire = 'free';
    t.urgency = 2;
    t.posture = 'crouch';
    if (t.planAt > now && t.hasGoal) continue;
    t.planAt = tac.airUntil + 1;
    let best: CoverSpot | null = null;
    let bestD = 45 * 45;
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i]!;
      if (spot.claimedBy !== 0 && spot.claimedBy !== s.e.uid) continue;
      const d = spot.position.distanceToSquared(s.e.position);
      if (d >= bestD) continue;
      let crowded = false;
      for (const m of men) {
        const mt = m.elite!.tactics;
        if (m !== s && mt.hasGoal && m.spot && mt.goal.distanceToSquared(spot.position) < 16) { crowded = true; break; }
      }
      if (crowded) continue;
      best = spot;
      bestD = d;
    }
    leaveSpot(s);
    if (best) {
      s.spot = best;
      best.claimedBy = s.e.uid;
      t.goal.copy(best.position);
      t.hasGoal = true;
    } else {
      // No roof to be had: at least come apart.
      goTo(tac, s, s.e.position.x + rand(-6, 6), s.e.position.y, s.e.position.z + rand(-6, 6), 3);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// His grenades (the explosive habit): the shield steps between, the men behind it get further behind it, others run, and a
// man with one at his feet and time to spare picks it up and throws it back.
// ---------------------------------------------------------------------------------------------------------------------------

export interface Frag {
  readonly position: THREE.Vector3;
  fuse: number;
  speed: number;
}

export const makeFrags = (n = 6): Frag[] => Array.from({ length: n }, () => ({ position: new THREE.Vector3(), fuse: 0, speed: 0 }));

const GRAVITY = 22;

export class GrenadeDrill {
  private readonly frags = makeFrags();
  private saidAt = -99;
  private readonly shot = { flight: 1 };

  constructor(private readonly tac: Tac) {}

  reset(): void {
    this.saidAt = -99;
  }

  update(now: number): void {
    const tac = this.tac;
    if (!tac.has('explosive')) return;
    const combat = tac.w.ctx.combat;
    const n = combat.listPlayerGrenades?.(this.frags) ?? 0;
    for (let i = 0; i < n; i++) {
      const frag = this.frags[i]!;
      for (const b of tac.brains.values()) this.answer(b, frag, now);
    }
  }

  private answer(b: TeamBrain, frag: Frag, now: number): void {
    const tac = this.tac;
    const g = frag.position;
    const near = ADAPT.grenadeNear;
    const anchor = b.anchor;
    for (const s of b.team.members) {
      if (!s.elite || !s.fighting || onJob(s)) continue;
      const p = s.e.position;
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      if (d > near || Math.abs(g.y - p.y) > 2.5) continue;
      const t = s.elite.tactics;
      if (now - this.saidAt > 3) {
        this.saidAt = now;
        tac.host.say(s, 'grenadeIn', true);
      }
      // At his feet, slow, with time to spare: back it goes.
      if (d <= ADAPT.throwBackReach && frag.speed < 7 && frag.fuse >= ADAPT.throwBackFuse && now - t.threwBackAt > ADAPT.throwBackRest && s.e.maim.arms > 0 && s !== anchor) {
        if (this.throwBack(s, frag, now)) return;
      }
      const ux = (p.x - g.x) / (d || 1), uz = (p.z - g.z) / (d || 1);
      t.urgency = 2;
      t.speed = 0;
      if (s === anchor && b.shielded) {
        // He puts the shield between it and the men behind him.
        t.face = 'watch';
        t.watch.set(g.x, g.y + 0.5, g.z);
        t.hasGoal = false;
        tac.stats.screens++;
        continue;
      }
      if (b.shielded && anchor && t.kind === 'shelter') {
        const ap = anchor.e.position;
        const ax = ap.x - g.x, az = ap.z - g.z;
        const al = Math.hypot(ax, az) || 1;
        if (goTo(tac, s, ap.x + (ax / al) * 1.7, ap.y, ap.z + (az / al) * 1.7, 1.2)) continue;
      }
      leaveSpot(s);
      goTo(tac, s, p.x + ux * 4.5, p.y, p.z + uz * 4.5, 3);
    }
  }

  /** A way back to him: the flat throw if it clears everything, else a higher lob. False: nothing gets there. */
  private arc(from: THREE.Vector3, to: THREE.Vector3, out: { flight: number }): boolean {
    const reach = Math.hypot(to.x - from.x, to.z - from.z);
    const flat = Math.min(1.4, Math.max(0.5, reach / 14));
    for (let k = 0; k < 4; k++) {
      const flight = flat + k * 0.3;
      const vy = (to.y - from.y) / flight + 0.5 * GRAVITY * flight;
      let clear = true;
      _a.copy(from);
      for (let i = 1; i <= 8 && clear; i++) {
        const t = (flight * i) / 8;
        _b.set(from.x + (to.x - from.x) * (i / 8), from.y + vy * t - 0.5 * GRAVITY * t * t, from.z + (to.z - from.z) * (i / 8));
        clear = this.tac.clearLine(_a, _b);
        _a.copy(_b);
      }
      if (!clear) continue;
      out.flight = flight;
      return true;
    }
    return false;
  }

  private throwBack(s: Soldier, frag: Frag, now: number): boolean {
    const tac = this.tac;
    const w = tac.w;
    muzzleOf(s.e, _p);
    _p.y += 0.2;
    // Back to whoever is nearest where it lay: in co-op, almost always the one who threw it.
    let at = w.player.position;
    const crowd = tac.o.crowd?.players();
    if (crowd) {
      let best = Infinity;
      for (let i = 0; i < crowd.length; i++) {
        const player = crowd[i]!.player;
        const d = player.alive ? player.position.distanceToSquared(frag.position) : Infinity;
        if (d < best) {
          best = d;
          at = player.position;
        }
      }
    }
    _q.copy(at);
    _q.y += 0.2;
    if (!this.arc(_p, _q, this.shot)) return false;
    const fuse = w.ctx.combat.takePlayerGrenade?.(frag.position, 0.6) ?? -1;
    if (fuse < 0) return false;
    s.elite!.tactics.threwBackAt = now;
    s.e.char.anim.play('throw', 1.3);
    const flight = this.shot.flight;
    // It arrives before it goes off, so the player has the usual warning (and can send it back again).
    const left = Math.max(flight + 0.45, fuse - 0.1);
    _q.set((_q.x - _p.x) / flight, (_q.y - _p.y) / flight + 0.5 * GRAVITY * flight, (_q.z - _p.z) / flight);
    w.ctx.combat.spawnProjectile({
      origin: _p, velocity: _q, kind: 'grenade', team: 'enemy', damage: 0, source: 'frag', gravity: -GRAVITY, fuse: left, lifetime: left + 1,
      trail: 'none', shooter: s.e, thrower: s.e.uid, explosion: { radius: 6.5, damage: 62 * s.e.damageMul, kind: 'grenade', selfDamage: 1 },
    });
    w.ctx.audio.play('grenade_throw', { position: s.e.center, volume: 0.9, pitch: 1.1 });
    tac.stats.throwBacks++;
    tac.host.say(s, 'grenadeOut', true);
    return true;
  }
}

/** A blast met by a shield facing it does the man behind only part of its harm (once they know to stand there). */
export function screenShare(tac: Tac, victim: Soldier, d: DamageInfo): number {
  if (d.type !== 'explosive' || !tac.has('explosive') || !victim.elite) return 1;
  const c = victim.e.center;
  _p.set(c.x - d.dir.x * 3, c.y - d.dir.y * 3, c.z - d.dir.z * 3);
  for (const b of tac.brains.values()) {
    const bearer = b.anchor;
    if (!b.shielded || !bearer || bearer === victim || !bearer.e.shield) continue;
    if (bearer.e.position.distanceToSquared(victim.e.position) > 12) continue;
    if (shieldRay(bearer.e.position, bearer.e.yaw, bearer.e.eliteBody?.fold ?? 0, _p, d.dir, 3)) return ADAPT.screened;
  }
  return 1;
}
