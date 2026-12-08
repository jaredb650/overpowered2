/**
 * OWNER: the SURVIVAL builder. The Elites' wounded (docs/proposals/elite-troops.md section 6, docs/notes/elite-survival.md).
 *
 * Every half second each downed Elite is looked at: viable, wait, or hopeless. A hopeless man is called as such and nobody
 * goes. A viable one is covered before anyone moves: a shield bearer plants in front of him, or smoke blooms; only then does
 * the dragger (the Corpsman first) go in, take his collar one-handed with the gun still on the threat, haul him out of
 * sight and patch him up. One rescue a team at a time. A try that goes wrong is called off, the spot is remembered as a
 * kill lane, and after two failures the man is written off.
 *
 * Two ideas of the builder's own: a man nobody can come to yet ties off his own wound and buys time, and when a Corpsman
 * dies a squadmate takes the kit off his body and does his job.
 */
import * as THREE from 'three';
import type { Soldier } from '../soldier';
import type { EliteSoldier, EliteTeam } from './module';
import { able, RANK, stateOf, type Core } from './survivalCore';
import { dragScrape, kitClunk, tourniquetHiss, treatHiss } from './survivalFx';
import { wearPack } from './survivalKit';
import { FOAM, RESCUE as R } from './survivalPlan';
import { dragPose, kitPose, screenPose, tourniquetPose, treatPose } from './survivalStunts';

export interface TriageFacts {
  /** Seconds left on his bleed clock, and what getting hands on him would take. */
  left: number;
  needed: number;
  /** Burnt out of the fight: nothing to save him for. */
  burnt: boolean;
  /** Tries that have failed, seconds left of the wait after one, and whether things have eased since. */
  tries: number;
  lockedFor: number;
  eased: boolean;
  /** The player has a line on him, and how far away the player is. */
  seen: boolean;
  distance: number;
  screen: boolean;
  smoke: boolean;
  /** Spine or pelvis: he cannot help at all. */
  paralysed: boolean;
  /** A rescuer was shot on this spot a moment ago. */
  lane: boolean;
  /** Somebody is able to drag. */
  dragger: boolean;
}

export type Verdict = 'go' | 'wait' | 'hopeless';

/** Past this the player's line on a casualty is not worth screening against. */
const SCREEN_MATTERS = 42;

export function triage(f: TriageFacts): Verdict {
  if (f.burnt || f.tries >= R.tries) return 'hopeless';
  if (!f.dragger) return 'wait';
  if (f.left < f.needed) return 'hopeless';
  if (f.tries > 0 && (f.lockedFor > 0 || !f.eased)) return 'wait';
  // The player standing over him: nobody comes.
  if (f.seen && f.distance < R.onTop) return 'wait';
  if (f.seen && f.paralysed && f.distance < R.paralysedClear) return 'wait';
  // In the player's sight with nothing to put between them is a kill box.
  if (f.seen && f.distance < SCREEN_MATTERS && !f.screen && !f.smoke) return 'wait';
  if (f.lane && !f.screen) return 'wait';
  return 'go';
}

type Phase = 'cover' | 'fetch' | 'drag' | 'treat';

interface Rescue {
  on: boolean;
  team: EliteTeam | null;
  casualty: EliteSoldier | null;
  dragger: EliteSoldier | null;
  screen: EliteSoldier | null;
  /** When the smoke was thrown, -1 for none. */
  smokeAt: number;
  phase: Phase;
  since: number;
  startedAt: number;
  flankSince: number;
  dragAt: number;
  /** Where the casualty is being hauled to. */
  readonly dest: THREE.Vector3;
  /** Where the dragger was a moment ago, and when that was: stuck short of the goal, he treats where he is. */
  readonly was: THREE.Vector3;
  wasAt: number;
  /** Which way the threat is from the casualty, flat and unit. */
  readonly toward: THREE.Vector3;
}

interface Lane {
  readonly at: THREE.Vector3;
  until: number;
}

interface Kit {
  on: boolean;
  team: EliteTeam | null;
  readonly at: THREE.Vector3;
  since: number;
  taker: EliteSoldier | null;
}

const RUN = 4.5;
const SCREEN_RUN = 3.6;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** A dragger in this order: a medic of his own team, any medic, a rifleman of his own, any rifleman. */
const DRAGS: ReadonlySet<string> = new Set(['elite_warden', 'elite_trooper', 'elite_smg', 'elite_gunner', 'elite_lmg', 'elite_rocketeer', 'elite_sniper', 'elite_flamer']);

export class Rescues {
  private readonly pool: Rescue[] = Array.from({ length: 8 }, () => ({
    on: false, team: null, casualty: null, dragger: null, screen: null, smokeAt: -1, phase: 'cover' as Phase, since: 0, startedAt: 0,
    flankSince: -1, dragAt: 0, dest: new THREE.Vector3(), was: new THREE.Vector3(), wasAt: 0, toward: new THREE.Vector3(),
  }));
  private readonly lanes: Lane[] = Array.from({ length: 6 }, () => ({ at: new THREE.Vector3(), until: -1 }));
  private laneNext = 0;
  private readonly kits: Kit[] = Array.from({ length: 4 }, () => ({ on: false, team: null, at: new THREE.Vector3(), since: 0, taker: null }));
  private kitNext = 0;
  private lookAt = 0;

  constructor(private readonly core: Core) {}

  reset(): void {
    for (const r of this.pool) r.on = false;
    for (const l of this.lanes) l.until = -1;
    for (const k of this.kits) k.on = false;
    this.lookAt = 0;
  }

  /** What this man is doing in a rescue now (co-op tells a guest's copy of him), with when it started; null for none. */
  phaseOf(s: Soldier): { phase: Phase; since: number; casualty: EliteSoldier } | null {
    for (let i = 0; i < this.pool.length; i++) {
      const r = this.pool[i]!;
      if (r.on && r.dragger === s && r.casualty) return { phase: r.phase, since: r.since, casualty: r.casualty };
    }
    return null;
  }

  /** The rescues under way (tests and probes). */
  get active(): readonly Rescue[] {
    return this.pool.filter(r => r.on);
  }

  /** The way from `from` to the threat, flat and unit: the nearest living player. */
  private threat(from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const eyes = this.core.outpost.playerEyes();
    let best = Infinity;
    out.set(0, 0, 1);
    for (let i = 0; i < eyes.length; i++) {
      const d = eyes[i]!.distanceToSquared(from);
      if (d < best) {
        best = d;
        out.subVectors(eyes[i]!, from);
      }
    }
    out.y = 0;
    return out.lengthSq() < 1e-6 ? out.set(0, 0, 1) : out.normalize();
  }

  update(): void {
    const now = this.core.now;
    if (now >= this.lookAt) {
      this.lookAt = now + 0.1;
      this.survey(now);
      this.kitCalls(now);
    }
    for (const r of this.pool) if (r.on) this.run(r, now);
    const list = this.core.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      const job = s.elite.survival.job;
      if (job === 'tourniquet') this.tying(s, now);
      else if (job === 'kit') this.taking(s, now);
      // A job left behind by a rescue that is over.
      else if ((job === 'drag' || job === 'screen') && !this.holds(s)) this.core.end(s);
    }
  }

  private holds(s: Soldier): boolean {
    for (const r of this.pool) if (r.on && (r.dragger === s || r.screen === s)) return true;
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Who gets help
  // -------------------------------------------------------------------------------------------

  private survey(now: number): void {
    const list = this.core.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      const st = s.elite.survival;
      if (!s.downed || !s.e.alive || s.elite.id === 'elite_advisor' || s.injuries.stabilised || now < st.lookAt) continue;
      st.lookAt = now + R.every;
      this.assess(s, now);
    }
  }

  private teamBusy(team: EliteTeam | null): boolean {
    for (const r of this.pool) if (r.on && r.team === team) return true;
    return false;
  }

  private rescued(s: Soldier): boolean {
    for (const r of this.pool) if (r.on && r.casualty === s) return true;
    return false;
  }

  private inLane(at: THREE.Vector3, now: number): boolean {
    for (const l of this.lanes) if (l.until > now && l.at.distanceToSquared(at) < R.laneRadius * R.laneRadius) return true;
    return false;
  }

  private free(s: EliteSoldier, casualty: EliteSoldier): boolean {
    const st = s.elite.survival;
    // A specialist at his own work (a gun crew, a frenzied twin) is not free for another's.
    return s !== casualty && able(s) && !s.elite.busy && !st.alight && RANK[st.job] < RANK.drag && s.e.attack?.name !== 'eliteMinigun';
  }

  private bearer(casualty: EliteSoldier): EliteSoldier | null {
    return this.core.nearest(casualty.e.position, R.shieldReach, s => s.elite.id === 'elite_riot' && s.e.shield && s.e.shieldBroken <= 0 && this.free(s, casualty));
  }

  /** A shield bearer standing near, busy or not. */
  private shieldAbout(casualty: EliteSoldier): boolean {
    return this.core.nearest(casualty.e.position, R.shieldReach, s => s !== casualty && s.elite.id === 'elite_riot' && s.e.shield && s.e.alive) !== null;
  }

  private dragger(casualty: EliteSoldier): EliteSoldier | null {
    const team = casualty.elite.team;
    const at = casualty.e.position;
    let best: EliteSoldier | null = null;
    let bestScore = Infinity;
    for (const s of this.core.host.soldiers) {
      // A man too hurt to go on dragging is never sent: the try would be called off as it began and count against the casualty.
      if (!DRAGS.has(s.elite.id) || !this.free(s, casualty) || s.e.health < s.e.maxHealth * R.breakHealth || s.e.maim.legs < 2) continue;
      const d = s.e.position.distanceTo(at);
      if (d > R.dragReach) continue;
      const score = d + (s.elite.survival.medic ? 0 : 100) + (s.elite.team === team ? 0 : 40);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /** Looks at one casualty and does something about him, or writes him off. */
  private assess(c: EliteSoldier, now: number): void {
    const st = c.elite.survival;
    if (st.hopeless || this.rescued(c)) return;
    const at = c.e.position;
    const seen = this.core.seen(c.e.center);
    if (seen) st.seenAt = now;
    const distance = this.core.playerDistance(at);
    const screen = this.bearer(c);
    const drag = this.dragger(c);
    const b = c.injuries;
    let needed = R.margin;
    if (drag) {
      const speed = (drag.elite.survival.medic ? R.corpsman : R.other).speed;
      const wait = !seen ? 0 : screen ? screen.e.position.distanceTo(at) / SCREEN_RUN : R.bloom;
      // The clock stops once hands are working on him: what counts is getting him there.
      needed += Math.max(drag.e.position.distanceTo(at) / RUN, wait) + (seen ? 5 / speed : 0);
    }
    const verdict = triage({
      left: b.bleedsOutAt - now,
      needed,
      burnt: c.e.burnSurvivor || st.job === 'doomed',
      tries: st.tries,
      lockedFor: Math.max(0, st.lockUntil - now),
      eased: distance > R.safeRange || now - st.seenAt >= R.safeUnseen,
      seen,
      distance,
      screen: screen !== null,
      smoke: drag !== null && drag.elite.survival.smokes > 0,
      paralysed: b.paralysed,
      lane: this.inLane(at, now),
      dragger: drag !== null,
    });
    if (verdict === 'hopeless') {
      this.writeOff(c);
      return;
    }
    // His shield is better than smoke: with a bearer about to be free and time on the clock, they wait a moment for him.
    if (verdict === 'go' && !screen && seen && distance < SCREEN_MATTERS && b.bleedsOutAt - now - needed > R.shieldWait && this.shieldAbout(c)) {
      this.tieOff(c, now);
      return;
    }
    if (verdict === 'go' && drag && !this.teamBusy(c.elite.team)) {
      this.begin(c, drag, seen && distance < SCREEN_MATTERS ? screen : null, seen, now);
      return;
    }
    this.tieOff(c, now);
  }

  private writeOff(c: EliteSoldier): void {
    const st = c.elite.survival;
    st.hopeless = true;
    const by = this.core.nearest(c.e.position, 30, s => s !== c);
    if (by) this.core.say(by, 'rescueHopeless', true);
    this.core.w.ctx.events.emit('elite:rescue', { enemy: c.e, what: 'hopeless', by: by?.e ?? null });
  }

  // -------------------------------------------------------------------------------------------
  // A rescue
  // -------------------------------------------------------------------------------------------

  private begin(c: EliteSoldier, drag: EliteSoldier, screen: EliteSoldier | null, seen: boolean, now: number): void {
    const r = this.pool.find(p => !p.on);
    if (!r || !this.core.start(drag, 'drag', c)) return;
    r.on = true;
    r.team = c.elite.team;
    r.casualty = c;
    r.dragger = drag;
    r.screen = screen && this.core.start(screen, 'screen', c) ? screen : null;
    r.smokeAt = -1;
    r.phase = 'cover';
    r.since = r.startedAt = now;
    r.flankSince = -1;
    r.dragAt = 0;
    c.rescuer = drag;
    this.core.halt(drag.e);
    this.threat(c.e.position, r.toward);
    if (!r.screen && seen && drag.elite.survival.smokes > 0) {
      // No shield for this one: smoke between him and the gun, and wait for it to bloom.
      drag.elite.survival.smokes--;
      _a.copy(c.e.position).addScaledVector(r.toward, 3);
      this.core.w.ctx.world.nav.nearest(_a, 4, _a);
      this.core.outpost.commander.smoke.pop(_a);
      drag.e.char.anim.play('throw', 1);
      r.smokeAt = now;
      this.core.w.ctx.events.emit('elite:rescue', { enemy: c.e, what: 'smoke', by: drag.e });
    }
    this.core.say(r.screen ?? drag, 'rescueGo', true);
    this.core.w.ctx.events.emit('elite:rescue', { enemy: c.e, what: 'go', by: drag.e });
  }

  private emit(r: Rescue, what: 'fetch' | 'drag' | 'treat' | 'up' | 'abort'): void {
    if (r.casualty) this.core.w.ctx.events.emit('elite:rescue', { enemy: r.casualty.e, what, by: r.dragger?.e ?? null });
  }

  /** Both helpers back to the fight. */
  private release(r: Rescue): void {
    if (!r.on) return;
    r.on = false;
    const { casualty: c, dragger: d, screen: s } = r;
    if (c && c.rescuer === d) c.rescuer = null;
    if (d) {
      d.aidStage = 'none';
      if (stateOf(d)?.job === 'drag' && stateOf(d)?.other === c) this.core.end(d);
    }
    if (s && stateOf(s)?.job === 'screen') this.core.end(s);
    r.casualty = r.dragger = r.screen = null;
  }

  /** It went wrong: nobody else walks into it for a while, and the second time he is written off. */
  abort(r: Rescue, now: number): void {
    const c = r.casualty;
    const d = r.dragger;
    if (!c) {
      this.release(r);
      return;
    }
    const st = c.elite.survival;
    st.tries++;
    st.lockUntil = now + R.lockout;
    st.lookAt = now + R.every;
    const lane = this.lanes[this.laneNext]!;
    this.laneNext = (this.laneNext + 1) % this.lanes.length;
    lane.at.copy(d ? d.e.position : c.e.position);
    lane.until = now + R.laneSeconds;
    this.emit(r, 'abort');
    this.release(r);
    if (st.tries >= R.tries && c.e.alive) this.writeOff(c);
  }

  private run(r: Rescue, now: number): void {
    const c = r.casualty;
    const d = r.dragger;
    if (!c || !d || !c.e.alive || !c.downed) {
      this.release(r);
      return;
    }
    const e = d.e;
    const dst = stateOf(d);
    if (!e.alive || d.downed || e.downed || e.maim.legs < 2 || e.health < e.maxHealth * R.breakHealth || dst?.job !== 'drag' || dst.other !== c) {
      this.abort(r, now);
      return;
    }
    // The cover is for the spot the casualty lies on; the dragger counts once he is there with him.
    const seenDown = this.core.seen(c.e.center);
    const seen = seenDown || this.core.seen(e.center);
    if (seen) c.elite.survival.seenAt = now;
    const there = r.phase === 'drag' || r.phase === 'treat';
    if (seen && (this.core.playerDistance(c.e.position) < R.onTop || (there && this.core.playerDistance(e.position) < R.onTop))) {
      this.abort(r, now);
      return;
    }
    this.threat(c.e.position, r.toward);
    if (r.screen && !this.screening(r, r.screen, seen, now)) return;
    if (r.phase === 'cover') this.covering(r, c, d, seenDown, now);
    else if (r.phase === 'fetch') this.fetching(r, c, d, now);
    else if (r.phase === 'drag') this.hauling(r, c, d, now);
    else this.treating(r, c, d, now);
  }

  /** The shield plants between the casualty and the gun, and stays there as he is hauled away. False: the rescue is off. */
  private screening(r: Rescue, s: EliteSoldier, seen: boolean, now: number): boolean {
    const e = s.e;
    const st = stateOf(s);
    if (!e.alive || s.downed || e.downed || !e.shield || st?.job !== 'screen' || st.other !== r.casualty) {
      if (!seen) {
        r.screen = null;
        return true;
      }
      this.abort(r, now);
      return false;
    }
    const c = r.casualty!.e.position;
    _a.copy(c).addScaledVector(r.toward, R.screenAhead);
    this.core.w.ctx.world.nav.nearest(_a, 2, _a);
    // Facing the threat the whole way, so he backs up with them.
    e.yaw = Math.atan2(r.toward.x, r.toward.z);
    const arrived = this.core.walk(s, _a, r.phase === 'drag' ? R.corpsman.speed + 0.3 : SCREEN_RUN, 'lock', 0.35);
    screenPose(e, !arrived);
    if (arrived) e.face = 'lock';
    // The player round the side of the face: nothing is being screened.
    if (seen && e.position.distanceTo(c) < R.screenNear) {
      this.threat(e.position, _b);
      const cos = Math.sin(e.yaw) * _b.x + Math.cos(e.yaw) * _b.z;
      if (cos < R.flankCos) {
        if (r.flankSince < 0) r.flankSince = now;
        else if (now - r.flankSince > R.flankSeconds) {
          this.abort(r, now);
          return false;
        }
      } else r.flankSince = -1;
    }
    return true;
  }

  private covering(r: Rescue, c: EliteSoldier, d: EliteSoldier, seen: boolean, now: number): void {
    this.core.halt(d.e);
    this.core.face(d.e, c.e.position);
    _a.copy(c.e.position).addScaledVector(r.toward, R.screenAhead);
    const shield = r.screen !== null && r.screen.e.position.distanceTo(_a) <= R.screenReady;
    const smoke = r.smokeAt >= 0 && now - r.smokeAt >= R.bloom;
    // Out of the player's sight there is nothing to screen.
    if (shield || smoke || (!seen && !r.screen)) {
      r.phase = 'fetch';
      r.since = now;
      this.emit(r, 'fetch');
    } else if (now - r.since > 9 || (!r.screen && r.smokeAt < 0 && seen)) {
      // The cover never formed. Nobody walked into anything, so it is no failed try: he is looked at again shortly.
      c.elite.survival.lookAt = now + R.again;
      this.emit(r, 'abort');
      this.release(r);
    }
  }

  private fetching(r: Rescue, c: EliteSoldier, d: EliteSoldier, now: number): void {
    const e = d.e;
    const at = c.e.position;
    // He comes in from behind the casualty, with the casualty between him and the gun.
    _a.copy(at).addScaledVector(r.toward, -R.offset);
    this.core.w.ctx.world.nav.nearest(_a, 2, _a);
    const arrived = this.core.walk(d, _a, RUN, 'move', 0.4);
    const gap = Math.hypot(e.position.x - at.x, e.position.z - at.z);
    // Arrived where the floor let him stand is near enough to reach.
    const near = gap <= R.grab || (arrived && gap <= R.grab + 0.7);
    // Nobody drags a body the physics still has.
    if (near && !c.e.downed) {
      this.pickDest(r, c);
      r.phase = 'drag';
      r.since = now;
      r.was.copy(e.position);
      r.wasAt = now + 1;
      d.elite.survival.route.clear();
      d.elite.survival.routeAt = 0;
      this.emit(r, 'drag');
    } else if (now - r.since > 10) this.abort(r, now);
  }

  /** A near place out of the player's sight and well away, behind him by choice; with none, straight back. */
  private pickDest(r: Rescue, c: EliteSoldier): void {
    const o = this.core.outpost;
    const at = c.e.position;
    let best = Infinity;
    let found = false;
    for (const spot of o.cover.spots) {
      const p = spot.position;
      const d = p.distanceTo(at);
      if (d > R.haul || spot.claimedBy !== 0 || Math.abs(p.y - at.y) > 1) continue;
      // How much of the way there is toward the threat (1) or away from it (-1): never toward.
      const ahead = d > 0.1 ? ((p.x - at.x) * r.toward.x + (p.z - at.z) * r.toward.z) / d : 0;
      const score = d + (ahead + 1) * 4;
      if (ahead > 0.35 || score >= best || this.core.playerDistance(p) < R.haulClear) continue;
      _b.set(p.x, p.y + 0.9, p.z);
      if (this.core.seen(_b)) continue;
      r.dest.copy(p);
      best = score;
      found = true;
    }
    if (found) return;
    r.dest.copy(at).addScaledVector(r.toward, -R.backOff);
    if (!this.core.w.ctx.world.nav.nearest(r.dest, 5, r.dest)) r.dest.copy(at);
  }

  private hauling(r: Rescue, c: EliteSoldier, d: EliteSoldier, now: number): void {
    const e = d.e;
    const body = c.e;
    const kind = d.elite.survival.medic ? R.corpsman : R.other;
    // Backwards, looking over the casualty at the threat, gun up.
    const dx = body.position.x - e.position.x, dz = body.position.z - e.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    e.yaw = Math.atan2(dx, dz);
    const there = this.core.walk(d, r.dest, kind.speed, 'lock', 0.5);
    dragPose(e);
    body.position.x = e.position.x + (dx / dist) * R.offset;
    body.position.z = e.position.z + (dz / dist) * R.offset;
    body.yaw = Math.atan2(-dx, -dz);
    body.mode = 'hold';
    body.velocity.x = body.velocity.z = 0;
    body.moveTarget.copy(body.position);
    if (now >= r.dragAt) {
      r.dragAt = now + 0.85;
      dragScrape(this.core.w.ctx, body.position);
    }
    let stuck = false;
    if (now >= r.wasAt) {
      stuck = r.was.distanceToSquared(e.position) < 0.09;
      r.was.copy(e.position);
      r.wasAt = now + 1;
    }
    if (there || stuck || now - r.since > 12) {
      r.phase = 'treat';
      r.since = now;
      d.aidStage = 'treat';
      this.core.halt(e);
      treatHiss(this.core.w.ctx, body.center);
      this.emit(r, 'treat');
    }
  }

  private treating(r: Rescue, c: EliteSoldier, d: EliteSoldier, now: number): void {
    const kind = d.elite.survival.medic ? R.corpsman : R.other;
    this.core.halt(d.e);
    this.core.face(d.e, c.e.position);
    treatPose(d.e);
    c.e.mode = 'hold';
    c.e.velocity.x = c.e.velocity.z = 0;
    if (now - r.since < kind.treat) return;
    this.core.outpost.wounds.revive(c, c.e.maxHealth * kind.health);
    this.core.say(d, 'rescueUp', true);
    this.emit(r, 'up');
    this.release(r);
  }

  // -------------------------------------------------------------------------------------------
  // The tourniquet (the builder's own idea)
  // -------------------------------------------------------------------------------------------

  /** Nobody can come yet: he ties it off himself, once, and buys the others time. */
  private tieOff(c: EliteSoldier, now: number): void {
    const st = c.elite.survival;
    const b = c.injuries;
    if (st.tourniquetUsed || c.e.downed || b.armless || st.alight || b.bleedsOutAt - now > 14 || b.bleedsOutAt - now < R.tourniquet + 0.3) return;
    if (!this.core.start(c, 'tourniquet')) return;
    st.tourniquetUsed = true;
    this.core.say(c, 'painSelf');
  }

  private tying(c: EliteSoldier, now: number): void {
    const st = c.elite.survival;
    const e = c.e;
    if (!c.downed || e.downed || !e.alive) {
      this.core.end(c);
      return;
    }
    tourniquetPose(e);
    this.core.halt(e);
    if (now - st.jobAt < R.tourniquet) return;
    c.injuries.bleedsOutAt += R.tourniquetBuys;
    tourniquetHiss(this.core.w.ctx, e.center);
    this.core.w.ctx.events.emit('elite:rescue', { enemy: e, what: 'tourniquet', by: null });
    this.core.end(c);
  }

  // -------------------------------------------------------------------------------------------
  // The dead medic's kit (the builder's own idea)
  // -------------------------------------------------------------------------------------------

  /** A man who carried a medic's kit has fallen: somebody should pick it up. */
  dropped(c: EliteSoldier): void {
    const k = this.kits[this.kitNext]!;
    this.kitNext = (this.kitNext + 1) % this.kits.length;
    k.on = true;
    k.team = c.elite.team;
    k.at.copy(c.e.position);
    k.since = this.core.now;
    k.taker = null;
  }

  private kitCalls(now: number): void {
    for (const k of this.kits) {
      if (!k.on) continue;
      if (now - k.since > 45) {
        k.on = false;
        continue;
      }
      if (now - k.since < 1.5 || (k.taker && stateOf(k.taker)?.job === 'kit' && k.taker.e.alive)) continue;
      // A team that still has a medic needs no second.
      const covered = this.core.host.soldiers.some(s => s.elite.team === k.team && s.elite.survival.medic && s.fighting);
      if (covered) {
        k.on = false;
        continue;
      }
      const taker = this.core.nearest(k.at, R.kitReach, s => s.elite.team === k.team && s.elite.id !== 'elite_riot' && s.elite.id !== 'elite_brute'
        && able(s) && !s.elite.busy && s.elite.survival.job === 'none' && !s.elite.survival.alight && this.core.playerDistance(s.e.position) > R.onTop);
      if (taker && this.core.start(taker, 'kit')) {
        k.taker = taker;
        taker.elite.survival.goal.copy(k.at);
      }
    }
  }

  private taking(s: EliteSoldier, now: number): void {
    const st = s.elite.survival;
    let k: Kit | null = null;
    for (let i = 0; i < this.kits.length; i++) if (this.kits[i]!.on && this.kits[i]!.taker === s) k = this.kits[i]!;
    if (!k || s.downed || s.e.downed) {
      this.core.end(s);
      return;
    }
    if (st.phase === 0) {
      if (this.core.walk(s, k.at, RUN, 'move', 0.9)) {
        st.phase = 1;
        st.jobAt = now;
      } else if (now - st.jobAt > 7) {
        k.taker = null;
        this.core.end(s);
      }
      return;
    }
    this.core.halt(s.e);
    this.core.face(s.e, k.at);
    kitPose(s.e);
    if (now - st.jobAt < R.kit) return;
    k.on = false;
    this.give(s);
    this.core.say(s, 'rescueGo');
    kitClunk(this.core.w.ctx, s.e.center);
    this.core.w.ctx.events.emit('elite:rescue', { enemy: s.e, what: 'kit', by: s.e });
    this.core.end(s);
  }

  /** He is the medic now: the pack, the smoke, and the canister if they carry them. */
  give(s: EliteSoldier): void {
    const st = s.elite.survival;
    st.medic = true;
    st.smokes = R.smokes;
    if (this.core.host.adaptations.has('fire')) st.charges = FOAM.charges;
    wearPack(this.core.w.ctx, s.e.char, true);
  }

  /** He left the field: whatever he was part of is looked at again. */
  removed(s: EliteSoldier): void {
    for (const r of this.pool) {
      if (!r.on) continue;
      if (r.casualty === s) this.release(r);
      else if (r.dragger === s) this.abort(r, this.core.now);
      else if (r.screen === s) {
        if (this.core.seen(r.casualty!.e.center)) this.abort(r, this.core.now);
        else r.screen = null;
      }
    }
  }
}
