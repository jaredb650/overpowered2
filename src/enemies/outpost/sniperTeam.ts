/**
 * Snipers come in twos (docs/notes/troop-variants.md, "Sniper teams"; owner, 2026-12-27): the shooter, and a Spotter in plate with a
 * heavy rifle who never leaves his side. The pair is a squad of its own that this drives: it picks the best place to shoot from on
 * the whole map, walks there, knocks the window out if there is one, shoots, and moves when it has been seen.
 *
 *   Vantage       the map's own high, open places, found once with rays, a few a frame
 *   SniperTeams   where each pair goes and when; on the host only
 *   escort        what the Spotter does with his legs
 *   covered       whether a sniper has his Spotter with him: then his beam shows only just before the shot (weapons.ts)
 *
 * A sniper alone (his Spotter dead) still fights from his post, and his beam is up the whole time he aims. A Spotter alone goes back
 * to being a rifleman.
 */
import * as THREE from 'three';
import { CG, type RayHit } from '../../core/contracts';
import { MISSION_ID } from '../../campaign/select';
import { clamp, rand, TAU } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import type { Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import type { CoverSpot } from './cover';
import type { Outpost } from './index';
import { calm, pose, soldierOf, type Soldier } from './soldier';
import type { OutpostSquad } from './squad';

export const TEAM = {
  /** Metres from the player he wants to shoot from: a sniper's gun does not reach past the last. */
  near: 22,
  far: 86,
  /** Closer than this and the place is no good any more: out, with the Spotter between them. */
  tooClose: 12,
  /** Seconds at a post with no sight of anyone before he looks for a better one. */
  patience: 16,
  /** Rounds from one post before he shifts, and seconds he gives a new one. */
  shots: 4,
  settle: 6,
  /** Metres the Spotter keeps to, and inside which his eyes count for the sniper. */
  beside: 1.5,
  covers: 7,
  /** Seconds before the shot that the beam comes on for a man with a Spotter. */
  beam: 0.5,
  /** Metres of height over the player that still make a place better. A roof 50 m up is only a longer walk. */
  height: 19,
} as const;

const TICK = 0.3;
const EYE = 1.6;
/** Panes nearer than this to where he stands are his to break; a window further off is somebody else's wall. */
const PANE = 2.7;
const RAYS_A_FRAME = 72;
/** How many of the map's places are kept. */
const KEPT = 90;
const MOST_KEPT = 420;
/** Of those near enough to the player, how many are worth a ray. */
const LOOKED_AT = 70;
/** Fewer places than this about the player, and open ground will have to do. */
const FEW = 5;
/** A square metre of one storey. */
const floorKey = (p: THREE.Vector3): number => (Math.floor(p.x) + 2048) * 4096 * 64 + (Math.floor(p.z) + 2048) * 64 + Math.round(p.y / 2.2) + 8;
const BEARINGS = 12;
const DIPS = [-0.02, -0.38] as const;
const SIGHT = 75;
/** The shortest line anybody would call a place to shoot from. */
const CLOSE_SIGHT = 17;
/** Seconds a place nobody could walk to is left alone. */
const BARRED = 45;
/** Seconds without any place to go before the pair fights as riflemen do. */
const NOWHERE = 10;
/** How near a wall counts as his sill, and his own half width off it. */
const SILL = 2.3;
const BODY = 0.42;
const AT_POST = 1.6;
/** The longest he stands waiting for his Spotter to catch up. */
const WAITS = 6;
/** Seconds in one spot on the way somewhere before he goes somewhere else. */
const GIVES_UP = 7;

const _eye = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const cellOf = (p: Perch): number => Math.floor(p.stand.x / 22) * 4096 + Math.floor(p.stand.z / 22);

export interface Perch {
  /** The cover it belongs to: where a route can end. Null on open ground, for a map with no better (`SniperTeams.ground`). */
  readonly spot: CoverSpot | null;
  /** Where he stands to shoot: right up against the sill or the parapet, or he sees only the sky over it. */
  readonly stand: THREE.Vector3;
  /** 0..1: how much of the map can be seen from it. */
  readonly open: number;
  /** The way it looks out. */
  readonly face: number;
}

/** How far a man at `from` sees along `dir`, looking through any pane right in front of him: he will have that out. */
function reach(w: AiWorld, from: THREE.Vector3, dir: THREE.Vector3, most: number): number {
  const { physics } = w.ctx;
  let gone = 0;
  _to.copy(from);
  for (let i = 0; i < 3; i++) {
    if (!physics.raycastInto(_to, dir, most - gone, CG.World, _hit)) return most;
    gone += _hit.distance;
    if (_hit.surface !== 'glass' || gone > PANE) return gone;
    _to.addScaledVector(dir, _hit.distance + 0.12);
    gone += 0.12;
  }
  return gone;
}

/**
 * Up against whatever low thing is in front of him on the side he looks out of, written to `out`: a window sill, a parapet. The floor
 * plan ends a metre and a half short of a wall, and from there nobody sees the street under it. False where there is none.
 */
function sill(w: AiWorld, at: THREE.Vector3, side: number, out: THREE.Vector3): boolean {
  const { physics } = w.ctx;
  const a = (side * Math.PI) / 2;
  const x = Math.round(Math.sin(a)), z = Math.round(Math.cos(a));
  _p.set(at.x, at.y + 0.5, at.z);
  if (!physics.raycastInto(_p, _dir.set(x, 0, z), SILL, CG.World, _hit) || _hit.surface === 'glass') return false;
  const d = _hit.distance - BODY;
  _p.y = at.y + EYE;
  if (d < 0.1 || reach(w, _p, _dir, 14) < 14) return false;
  out.set(at.x + x * d, at.y, at.z + z * d);
  return true;
}

/** Nothing but his own window between a man standing at `at` and `target`. */
export function commands(w: AiWorld, at: THREE.Vector3, target: THREE.Vector3): boolean {
  _eye.copy(at).y += EYE;
  _dir.subVectors(target, _eye);
  const d = _dir.length();
  if (d < 0.5) return true;
  return reach(w, _eye, _dir.multiplyScalar(1 / d), d - 0.2) >= d - 0.25;
}

/** What it is worth to have the player in view from there now. */
const LINE = 34;

/** What a place is worth to a pair standing at `from`, with the player at `target`. `line`: it looks at him now. */
export function worth(p: { readonly open: number }, at: THREE.Vector3, target: THREE.Vector3, from: THREE.Vector3, line: boolean): number {
  const up = at.y - target.y;
  const d = Math.hypot(at.x - target.x, at.z - target.z);
  return (line ? LINE : 0) + clamp(up, 0, TEAM.height) * 2.3 + p.open * 24
    - Math.hypot(at.x - from.x, at.z - from.z) * 0.16 - Math.abs(at.y - from.y) * 0.35
    - (d < 30 ? (30 - d) * 0.8 : 0);
}

/** The map's high and open places, found with a few rays a frame, and found again when a building comes down. */
export class Vantage {
  perches: Perch[] = [];
  done = false;
  private source: readonly CoverSpot[] | null = null;
  private work: Generator<void, void> | null = null;

  constructor(private readonly o: Outpost) {}

  update(): void {
    const { spots } = this.o.cover;
    if (spots !== this.source) {
      this.source = spots;
      this.perches = this.perches.filter(p => p.spot && spots.includes(p.spot));
      this.work = spots.length > 0 ? this.survey(spots) : null;
      this.done = spots.length === 0;
    }
    if (this.work?.next().done) {
      this.work = null;
      this.done = true;
    }
  }

  private *survey(spots: readonly CoverSpot[]): Generator<void, void> {
    const { w } = this.o;
    const found: Perch[] = [], near: Perch[] = [];
    const at = new THREE.Vector3();
    let rays = 0;
    // The ground is where most of the map is.
    const ys = spots.map(s => s.position.y).sort((a, b) => a - b);
    const ground = ys[Math.floor(ys.length * 0.3)] ?? 0;
    // High places first: a pair that comes in before this is done has the best of them to go to.
    const order = [...spots].sort((a, b) => Math.min(b.position.y - ground, TEAM.height) - Math.min(a.position.y - ground, TEAM.height));
    for (const spot of order) for (let side = 0; side <= 4; side++) {
      // Every sill he could stand at, and the open floor if there is none.
      const floor = side === 4;
      if (floor ? found[found.length - 1]?.spot === spot || near[near.length - 1]?.spot === spot : !sill(w, spot.position, side, at)) continue;
      if (floor) at.copy(spot.position);
      let sum = 0, best = 0, face = 0;
      const eye = at.clone();
      eye.y += EYE;
      for (let i = 0; i < BEARINGS; i++) {
        const a = (i / BEARINGS) * TAU;
        let far = 0;
        for (const dip of DIPS) {
          _dir.set(Math.sin(a), dip, Math.cos(a)).normalize();
          far += reach(w, eye, _dir, SIGHT);
          if (++rays >= RAYS_A_FRAME) {
            rays = 0;
            yield;
          }
        }
        sum += far;
        if (far > best) {
          best = far;
          face = a;
        }
      }
      const open = sum / (BEARINGS * DIPS.length * SIGHT);
      // A cupboard with a keyhole is no place to shoot from.
      if (best < CLOSE_SIGHT) continue;
      (best < SIGHT * 0.55 ? near : found).push({ spot, stand: at.clone(), open, face });
    }
    const rank = (p: Perch): number => p.open * 24 + clamp(p.stand.y - ground, 0, TEAM.height) * 2.1;
    found.sort((a, b) => rank(b) - rank(a));
    // A map of small rooms has hardly a long line in it: there the best of the short ones will do.
    if (found.length < KEPT * 0.6) found.push(...near.sort((a, b) => rank(b) - rank(a)));
    const kept: Perch[] = [];
    for (const p of found) {
      if (kept.length >= KEPT) break;
      let beside = 0;
      for (const k of kept) if (k.stand.distanceToSquared(p.stand) < 5 * 5) beside++;
      if (beside < 2) kept.push(p);
    }
    // And the best of every stretch of ground, or on a big map they are all at one end of it.
    const cells = new Set(kept.map(cellOf));
    for (const p of [...found, ...near]) {
      if (kept.length >= MOST_KEPT) break;
      const cell = cellOf(p);
      if (cells.has(cell)) continue;
      cells.add(cell);
      kept.push(p);
    }
    this.perches = kept;
  }
}

interface Team {
  readonly q: OutpostSquad;
  sniper: Soldier | null;
  guard: Soldier | null;
  perch: Perch | null;
  readonly at: THREE.Vector3;
  placed: boolean;
  arrived: boolean;
  /** When he got there, last saw anyone, and may think of moving again. */
  since: number;
  sawAt: number;
  moveAt: number;
  /** Rounds he had fired when he got there. */
  fired: number;
  tickAt: number;
  /** Where he last was that is more than a few steps from here, and when he left it. */
  readonly from: THREE.Vector3;
  fromAt: number;
  /** An order to walk was given, and where he stood. */
  asked: boolean;
  readonly askedFrom: THREE.Vector3;
  /** Since when he has stood waiting for his Spotter; below 0, until when he goes on without him. */
  waits: number;
  readonly barred: Map<Perch, number>;
  /** Everywhere he can walk to, once there has been somewhere he could not. */
  reach: Set<number> | null;
}

/** The pairs on the field, whichever side of a co-op game asks: a sniper who has his Spotter at his shoulder. */
export function covered(e: Enemy): boolean {
  const s = soldierOf(e);
  if (!s || s.role !== 'marksman' || s.elite) return false;
  const near = (m: Soldier): boolean => m.e.alive && !m.downed && m.e.position.distanceToSquared(e.position) < TEAM.covers * TEAM.covers;
  for (const m of s.squad.members) if (m !== s && s.squad.sniperTeam && m.fighting && near(m)) return true;
  // A guest's copies are not in the host's squads: there he is known by his kit.
  for (const m of s.squad.outpost.soldiers) if (m.variant?.id === 'sniperSpotter' && m !== s && near(m)) return true;
  return false;
}

export class SniperTeams {
  readonly vantage: Vantage;
  readonly teams = new Map<OutpostSquad, Team>();
  /** For tests and the bots: posts taken up, windows knocked out, moves after being found. */
  readonly tally = { posts: 0, panes: 0, shifts: 0, stoodDown: 0 };
  /** A mode that gives its men jobs takes them back here when the pair is done (contracts/defense). */
  onStandDown: ((s: Soldier) => void) | null = null;

  constructor(private readonly o: Outpost) {
    this.vantage = new Vantage(o);
  }

  reset(): void {
    this.teams.clear();
    this.tally.posts = this.tally.panes = this.tally.shifts = this.tally.stoodDown = 0;
  }

  update(now: number): void {
    const { o } = this;
    let any = false;
    for (let i = 0; i < o.squads.length; i++) {
      const q = o.squads[i]!;
      if (!q.sniperTeam) continue;
      any = true;
      let t = this.teams.get(q);
      if (!t) {
        t = {
          q, sniper: null, guard: null, perch: null, at: new THREE.Vector3(), placed: false, arrived: false, since: now, sawAt: now, moveAt: 0, fired: 0,
          tickAt: 0, from: new THREE.Vector3(0, -99, 0), fromAt: now, asked: false, askedFrom: new THREE.Vector3(), waits: 0, barred: new Map(), reach: null,
        };
        this.teams.set(q, t);
      }
      if (now < t.tickAt) continue;
      t.tickAt = now + TICK;
      o.focus(o.quarryOf(q));
      this.tick(t, now);
    }
    if (any) o.focus(null);
    // Measured from the first round on, so it is ready by the time a pair comes through the gate.
    if (o.routes.ready) this.vantage.update();
    for (const q of this.teams.keys()) if (!q.sniperTeam || q.members.length === 0) this.teams.delete(q);
  }

  private tick(t: Team, now: number): void {
    const { o } = this;
    const { q } = t;
    t.sniper = q.members.find(m => m.role === 'marksman') ?? null;
    t.guard = q.members.find(m => m.role !== 'marksman') ?? null;
    const s = t.sniper;
    // Whoever is left when the shooter is gone is a rifleman again. Before both are in, it is only early.
    if (!s) {
      if (q.arrived >= q.size) this.standDown(q);
      return;
    }
    // A pair somebody else marches (Endless War's lanes, a mission): the two keep together, and where they go is not decided here.
    if (!q.directed || MISSION_ID) return;
    if (o.waves.phase === 'clearing' && this.others() === 0) return this.standDown(q);
    // Down, giving up or running: his Spotter stays by him, and nobody is sent anywhere.
    if (!s.fighting || !calm(s) || s.injuries.concussed(now)) return;
    if (s.sees) t.sawAt = now;
    const threat = q.knownAt > 0 ? q.threat : o.w.player.chest;
    const d = Math.hypot(threat.x - s.e.position.x, threat.z - s.e.position.z);
    if (t.placed && !this.stands(t)) t.placed = false;
    if (t.placed && !t.arrived && s.e.position.distanceTo(t.at) < AT_POST) this.arrive(t, now);
    if (t.arrived && now >= t.moveAt && s.e.attack === null) {
      const found = now - s.hitAt < 2 || s.e.shotsFired - t.fired >= TEAM.shots;
      const close = s.sees && d < TEAM.tooClose;
      if (found || close || now - t.sawAt > TEAM.patience) this.shift(t, now, found || close);
    }
    if (!t.placed && !this.choose(t, now, false)) {
      // A map with nothing to shoot from: they do not stand at the gate for it.
      if (this.vantage.done && now - t.since > NOWHERE) this.standDown(q);
      return;
    }
    if (!t.arrived) return this.walk(t, now);
    // The last step, off the floor plan and up to the sill.
    if (s.e.behaviour?.name === 'hold' && s.e.mode === 'point') s.e.moveTarget.copy(t.perch!.stand);
    this.window(t, now, threat);
  }

  /** Everyone still in the fight who is not one of a pair: when there is nobody, the wave must not wait on a man in a tower. */
  private others(): number {
    let n = 0;
    for (const s of this.o.soldiers) if (s.fighting && s.e.alive && !s.squad.sniperTeam) n++;
    return n;
  }

  private stands(t: Team): boolean {
    return t.perch !== null && (!t.perch.spot || this.o.cover.spots.includes(t.perch.spot));
  }

  private arrive(t: Team, now: number): void {
    t.arrived = true;
    t.since = t.sawAt = now;
    t.moveAt = now + TEAM.settle;
    t.fired = t.sniper!.e.shotsFired;
    this.tally.posts++;
  }

  /** Somewhere else, if there is anywhere worth the walk. */
  private shift(t: Team, now: number, found: boolean): void {
    const was = t.perch;
    t.moveAt = now + TEAM.settle;
    if (!this.choose(t, now, found) || t.perch === was) {
      // Nowhere better: he stays, and has another look at it later.
      t.perch = was;
      t.placed = t.arrived = true;
      t.sawAt = now;
      t.fired = t.sniper!.e.shotsFired;
      return;
    }
    if (found) {
      this.tally.shifts++;
      this.o.comms.say('sniperMove', t.guard?.fighting ? t.guard : t.sniper!);
    }
  }

  /** The best place on the map for this pair, now; `leave`: anywhere but here. False when there is none. */
  private choose(t: Team, now: number, leave: boolean): boolean {
    const { o } = this;
    const s = t.sniper!;
    const target = _q.copy(t.q.knownAt > 0 ? t.q.threat : o.w.player.chest).clone();
    const some: { p: Perch; score: number }[] = [];
    const near = this.vantage.perches.filter(p => { const d = p.stand.distanceTo(target); return d > TEAM.near && d < TEAM.far; });
    for (const p of near.length < FEW ? [...this.vantage.perches, ...this.ground(target)] : this.vantage.perches) {
      const at = p.stand;
      if ((leave && p === t.perch) || (t.barred.get(p) ?? -1) > now) continue;
      if (t.reach && !t.reach.has(floorKey(p.spot?.position ?? at))) continue;
      const d = at.distanceTo(target);
      if (d < TEAM.near * 0.5 || d > TEAM.far) continue;
      let score = worth(p, at, target, s.e.position, false) + rand(0, 7);
      if (d < TEAM.near) score -= 15;
      // Two pairs in one window are one grenade.
      for (const other of this.teams.values()) if (other !== t && other.placed && other.at.distanceToSquared(at) < 9 * 9) score -= 45;
      // Found, the next window along will not do. Not found, he does not climb two floors for a slightly better view.
      if (leave && t.perch && at.distanceToSquared(t.perch.stand) < 7 * 7) score -= 12;
      if (!leave && p === t.perch) score += 12;
      some.push({ p, score });
    }
    some.sort((a, b) => b.score - a.score);
    let best: Perch | null = null;
    let top = -Infinity;
    for (let i = 0; i < some.length && i < LOOKED_AT; i++) {
      const { p, score } = some[i]!;
      if (score + LINE <= top) break;
      const full = score + (commands(o.w, p.stand, target) ? LINE : 0);
      if (full > top) {
        top = full;
        best = p;
      }
    }
    if (!best) return t.placed;
    t.perch = best;
    t.at.copy(best.spot?.position ?? best.stand);
    t.asked = false;
    t.placed = true;
    t.arrived = false;
    t.since = now;
    return true;
  }

  /** Open ground round the player with a line to him, for a map that has hardly any cover on it. */
  private ground(target: THREE.Vector3): Perch[] {
    const { w } = this.o;
    const out: Perch[] = [];
    const turn = rand(0, TAU);
    for (let i = 0; i < 24; i++) {
      const a = turn + (i / 24) * TAU, r = 32 + (i % 3) * 14;
      _p.set(target.x + Math.sin(a) * r, target.y, target.z + Math.cos(a) * r);
      const stand = new THREE.Vector3();
      if (w.ctx.world.nav.nearest(_p, 6, stand)) out.push({ spot: null, stand, open: 0.3, face: a + Math.PI });
    }
    return out;
  }

  private walk(t: Team, now: number): void {
    const s = t.sniper!;
    // He does not leave his Spotter behind: he slows for him, then stops, and only a man who is not coming is left to catch up.
    const apart = t.guard?.fighting && t.guard.e.attack === null ? t.guard.e.position.distanceTo(s.e.position) : 0;
    if (t.waits > 0) {
      if (apart > 4 && now - t.waits < WAITS) return;
      t.waits = apart > 4 ? -(now + WAITS * 2) : 0;
      t.fromAt = now;
    } else if (apart > 9 && now > -t.waits) {
      t.waits = now;
      s.cancelOrder();
      s.route.clear();
      s.task = 'hold';
      s.e.thinkAt = 0;
      return;
    }
    // Going nowhere: a door leaf across the way, a desk. That place and those beside it are left alone for a while.
    if (t.from.distanceToSquared(s.e.position) > 3 * 3) {
      t.from.copy(s.e.position);
      t.fromAt = now;
    } else if (now - t.fromAt > GIVES_UP) {
      for (const p of this.vantage.perches) if (p.stand.distanceToSquared(t.perch!.stand) < 6 * 6) t.barred.set(p, now + BARRED);
      t.placed = false;
      t.fromAt = now;
      s.cancelOrder();
      return;
    }
    if (s.task === 'move' || s.hasOrder) {
      s.urgency = apart > 5 ? 0 : 2;
      return;
    }
    // Told to go and did not take a step: there is no way there. From now on only places there is one to.
    if (t.asked && t.askedFrom.distanceToSquared(s.e.position) < 0.3) {
      t.reach = new Set();
      for (const at of this.o.routes.reachable(s.e.position)) t.reach.add(floorKey(at));
      t.asked = t.placed = false;
      return;
    }
    // Short of it: the way was longer than one route can be. On from here.
    t.asked = true;
    t.askedFrom.copy(s.e.position);
    this.o.order(s, t.at, null, 2, 0);
  }

  /** The glass comes out before the barrel goes through it. Everybody under it hears where he is. */
  private window(t: Team, now: number, threat: THREE.Vector3): void {
    if (now - t.since < 0.7 || t.sniper!.e.attack) return;
    const { w } = this.o;
    const s = t.sniper!;
    _eye.copy(s.e.position).y += EYE;
    _dir.subVectors(threat, _eye).normalize();
    // At the player through this window if it is on that side, and else the way it looks out.
    for (let i = 0; i < 2; i++) {
      if (i === 1) _dir.set(Math.sin(t.perch!.face), -0.12, Math.cos(t.perch!.face)).normalize();
      if (!w.ctx.physics.raycastInto(_eye, _dir, PANE, CG.World, _hit) || _hit.surface !== 'glass') continue;
      if (w.ctx.world.objects?.shatterGlass?.(_hit.collider, _hit.point, 'sniper')) {
        this.tally.panes++;
        return;
      }
    }
  }

  /** Nothing left to sit up there for: they come and fight like the rest. */
  standDown(q: OutpostSquad): void {
    if (!q.sniperTeam) return;
    q.sniperTeam = q.directed = false;
    this.teams.delete(q);
    this.tally.stoodDown++;
    q.thinkAt = this.o.w.now + 0.2;
    for (const m of q.members) {
      m.e.thinkAt = 0;
      m.e.behaviourUntil = 0;
      this.onStandDown?.(m);
    }
  }
}

interface Steps {
  walkRoute(e: Enemy, s: Soldier, w: AiWorld): boolean;
  reload(e: Enemy, s: Soldier, w: AiWorld): void;
}

/** The sniper a Spotter is with, while there is one to be with. */
export function charge(s: Soldier): Soldier | null {
  if (s.role === 'marksman' || (!s.squad.sniperTeam && s.variant?.id !== 'sniperSpotter')) return null;
  return s.squad.members.find(m => m.role === 'marksman' && m.e.alive && !m.surrendered && m.fate === 'none') ?? null;
}

/** Places round the sniper: across the line to the threat, and along it. */
const RIGHT = [[1, 0], [-1, 0], [0.4, -0.95], [-0.4, -0.95]] as const;
const LEFT = [[-1, 0], [1, 0], [-0.4, -0.95], [0.4, -0.95]] as const;
const FRONT = [[0, 1], [0.7, 0.7], [-0.7, 0.7]] as const;
const REROUTE = 0.7;
const RUN = 6;

/**
 * At his sniper's shoulder, wherever that is. On the move he keeps up with him; at the post he stands beside him; with the player close
 * he is between the two. He fires as he goes.
 */
export function escortBehaviour(step: Steps): Behaviour {
  /** Where he should be, and whether that is a step or two from here with nothing in the way at any height. */
  const straight = (e: Enemy, w: AiWorld, to: THREE.Vector3): boolean => {
    if (Math.hypot(to.x - e.position.x, to.z - e.position.z) > 3.2 || Math.abs(to.y - e.position.y) > 0.5) return false;
    for (const h of [0.45, 1.1]) {
      _eye.copy(e.position).y += h;
      _p.copy(to).y += h;
      if (!w.director.clearLine(_eye, _p)) return false;
    }
    return true;
  };
  const place = (e: Enemy, s: Soldier, his: Soldier, w: AiWorld, out: THREE.Vector3): boolean => {
    const at = his.e.position;
    const tx = s.squad.threat.x - at.x, tz = s.squad.threat.z - at.z;
    const d = Math.hypot(tx, tz) || 1;
    const front = d < 17;
    const side = s.seat % 2 === 0 ? 1 : -1;
    const nav = w.ctx.world.nav;
    // Beside him, or in a narrow place behind him; in front, across his muzzle, only to stop somebody who is nearly there.
    for (const k of front ? FRONT : side > 0 ? RIGHT : LEFT) {
      out.set(at.x + ((-tz / d) * k[0] + (tx / d) * k[1]) * TEAM.beside, at.y, at.z + ((tx / d) * k[0] + (tz / d) * k[1]) * TEAM.beside);
      if (!nav.nearest(out, 0.9, out) || Math.abs(out.y - at.y) > 0.8 || Math.hypot(out.x - at.x, out.z - at.z) < 0.85) continue;
      _p.copy(out).y += 1;
      if (w.director.clearLine(his.e.center, _p)) return straight(e, w, out);
    }
    // Nowhere to stand but on him: near enough is where he is.
    out.copy(e.position.distanceToSquared(at) < 2.2 * 2.2 ? e.position : at);
    return straight(e, w, out);
  };
  const _at = new THREE.Vector3();
  return {
    name: 'escort',
    score(e) {
      const s = soldierOf(e);
      if (!s || !s.fighting || !calm(s) || s.patient) return 0;
      const his = charge(s);
      if (!his) return 0;
      const d = his.e.position.distanceTo(e.position);
      const moving = Math.hypot(his.e.velocity.x, his.e.velocity.z) > 0.6;
      // Settled, he fights from where he stands like anybody (`hold`), until one of them has moved.
      if (d < TEAM.beside * 0.55 && !moving) return e.behaviour?.name === 'escort' ? 1.6 : 0;
      return d > (e.behaviour?.name === 'escort' ? TEAM.beside + 0.5 : TEAM.beside + 1.3) || moving ? 1.6 : 0;
    },
    enter(e, w) {
      const s = soldierOf(e)!;
      s.cancelOrder();
      s.leaveCover();
      s.task = 'hold';
      s.route.clear();
      s.plannedAt = w.now - REROUTE;
      s.kneeling = s.backing = false;
      e.mode = 'point';
      e.face = 'move';
      pose(e, 'ready');
    },
    think(e, w) {
      const s = soldierOf(e)!;
      step.reload(e, s, w);
      s.aim.copy(s.sees ? w.player.chest : s.squad.threat);
      s.exposed = s.sees && s.mag > 0 && s.reloadUntil === 0;
      e.face = s.sees && (e.attack || e.dist < 14) ? 'player' : 'move';
    },
    frame(e, w) {
      const s = soldierOf(e)!;
      const his = charge(s);
      if (!his) return;
      const d = his.e.position.distanceTo(e.position);
      const his2 = Math.hypot(his.e.velocity.x, his.e.velocity.z);
      // Behind, he runs; beside him, he goes at his pace.
      e.pace = Math.min(RUN, d > 4 ? RUN : Math.max(2.2, his2 + (d > 2.4 ? 1 : 0.1))) / e.def.speed;
      e.mode = 'point';
      if (place(e, s, his, w, _at)) {
        s.route.clear();
        e.moveTarget.copy(_at);
        return;
      }
      if (w.now - s.plannedAt >= REROUTE && w.enemies.outpost!.takeRoute()) {
        s.plannedAt = w.now;
        w.enemies.outpost!.routeTo(s, his.e.position);
      }
      if (!s.route.done) step.walkRoute(e, s, w);
    },
    exit(e) {
      const s = soldierOf(e);
      if (s) {
        s.route.clear();
        s.exposed = false;
      }
      pose(e, 'stand');
    },
  };
}
