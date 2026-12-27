/**
 * The body's side of a formation: one behaviour that walks a man to the place his team gave him, faces him the right way,
 * reloads, and lets him fire only when his orders say. It outranks the ordinary move and hold (score 2) and yields to
 * everything that happens to a man (rescue, fire, wounds, surrender), so it never fights another builder.
 */
import { dampAngle } from '../../../../core/math';
import type { PostureName } from '../../../../characters/animation/postures';
import type { AiWorld } from '../../../aiWorld';
import { finishAttack, type Behaviour } from '../../../brain';
import type { Enemy } from '../../../Enemy';
import { SIDEARM_MAG } from '../../../wounds/rules';
import { Route, type Exposure } from '../../routes';
import { pose, soldierOf, type Soldier } from '../../soldier';
import { ADAPT, FORM } from './numbers';
import type { Tac } from './tac';
import type { TacticsState } from './state';
import * as THREE from 'three';
import { reachableStep } from '../../../movement';

const SPRINT_SPEED = 6;
const WALK_SHARE = 0.62;
const WAYPOINT = 0.75;
const ARRIVED = 0.3;
const STALL_SECONDS = 1.1;
const STALL_METRES = 0.35;

const _n = new THREE.Vector3();

/** Against a marksman he never runs a straight line: his next step is thrown to one side and then the other. */
function weave(e: Enemy, w: AiWorld, t: TacticsState, left: number): void {
  if (t.weave <= 0 || left < 3) return;
  const dx = e.moveTarget.x - e.position.x, dz = e.moveTarget.z - e.position.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return;
  const side = Math.sin((w.now * Math.PI * 2) / ADAPT.zigzagPeriod + e.uid * 1.7) >= 0 ? t.weave : -t.weave;
  const step = Math.min(d, 2.2);
  const x = e.position.x + (dx / d) * step + (-dz / d) * side;
  const z = e.position.z + (dz / d) * step + (dx / d) * side;
  // Only onto floor: a zig that would walk him into a wall is left out.
  if (Number.isNaN(w.ctx.world.nav.groundHeight(x, e.position.y + 1, z))) return;
  e.moveTarget.set(x, e.position.y, z);
}

/** Routes walk round friends' death spots, and flankers keep out of his sight as well. */
class Avoid implements Exposure {
  y = 0;
  now = 0;
  hidden = false;
  constructor(private readonly tac: Tac) {}
  exposed(x: number, z: number): boolean {
    if (this.tac.deaths.near(x, this.y, z, this.now)) return true;
    return this.hidden && this.tac.o.intel.exposed(x, z);
  }
}

const wear = (e: Enemy, t: TacticsState, p: PostureName): void => {
  // Theirs are words for a fight: low is on one knee with the gun up, and nobody on this team stands easy in one.
  if (p === 'crouch') p = 'kneelFire';
  else if (p === 'stand') p = 'ready';
  if (t.worn === p) return;
  t.worn = p;
  pose(e, p);
};

/** Reload rules as the soldiers' own hold has them (behaviours.ts), with the Elite's own words. */
function reloading(e: Enemy, w: AiWorld, s: Soldier): boolean {
  const now = w.now;
  if (s.reloadUntil > 0) {
    if (now < s.reloadUntil) return true;
    s.reloadUntil = 0;
    if (s.weapon === 'sidearm') s.mag = SIDEARM_MAG;
    else {
      s.mag = s.def.mag;
      s.reserve--;
    }
    return false;
  }
  if (s.mag > 0) return false;
  if (s.weapon === 'primary' && s.reserve <= 0) {
    w.enemies.outpost!.runDry(s);
    return true;
  }
  s.reloadUntil = now + s.def.reload;
  w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.45 });
  w.enemies.outpost!.comms.say('reloading', s);
  return true;
}

export function formationBehaviour(tac: Tac): Behaviour {
  const avoid = new Avoid(tac);
  /** When the next long search may be made (one man's at a time). */
  let longAt = 0;
  /** Each search is made here, so one that finds nothing does not take away the route he is walking. */
  const sought = new Route();

  /** Sets `e.moveTarget` on the way to `t.goal`: straight when he can walk it, else along his own route. */
  const steer = (e: Enemy, w: AiWorld, s: Soldier, t: TacticsState): void => {
    const now = w.now;
    if (now >= t.walkAt) {
      t.walkAt = now + FORM.walkCheck;
      t.direct = tac.clearWalk(e.position, t.goal);
      if (t.direct) t.route.clear();
    }
    if (t.direct) {
      t.noRoute = false;
      e.moveTarget.copy(t.goal);
      return;
    }
    const r = t.route;
    const stale = r.count === 0 || r.done || (now >= t.routeAt && t.routeTo.distanceToSquared(t.goal) > 1);
    if (stale && now >= t.routeAt && tac.o.takeRoute()) {
      t.routeAt = now + FORM.reroute;
      t.routeTo.copy(t.goal);
      avoid.y = e.position.y;
      avoid.now = now;
      avoid.hidden = t.kind === 'flank' || t.kind === 'hunt' || t.kind === 'perch';
      const climb = Math.abs(t.goal.y - e.position.y) > 1.5;
      const routes = tac.o.routes;
      let found = climb
        ? routes.find(e.position, t.goal, sought, null, FORM.climbBudget)
        : routes.find(e.position, t.goal, sought, avoid, FORM.routeBudget) || routes.find(e.position, t.goal, sought, null, FORM.routeBudget);
      // With no route he walks straight at his goal, into whatever wall is between: so the long way is looked for too.
      if (!found && (now >= longAt || longAt - now > FORM.longGap) && tac.o.takeRoute()) {
        longAt = now + FORM.longGap;
        found = routes.find(e.position, t.goal, sought, null, FORM.longBudget);
        if (found) t.routeAt = now + FORM.longKeep;
      }
      if (found) {
        r.clear();
        for (let i = 0; i < sought.count; i++) r.push(sought.x[i]!, sought.y[i]!, sought.z[i]!);
        // A route starts at the nearest node, which can be on the far side of a ledge from him: skip what he can walk past.
        while (r.next < r.count - 1 && tac.clearWalk(e.position, _n.set(r.x[r.next + 1]!, r.y[r.next + 1]!, r.z[r.next + 1]!))) r.next++;
      } else {
        t.routeAt = now + FORM.routeBackoff;
        if (r.done) r.clear();
      }
      t.noRoute = r.count === 0;
      if (r.count > 1 && tac.deaths.count(now) > 0 && !t.detoured) {
        t.detoured = true;
        tac.stats.detours++;
      }
    }
    if (r.count === 0) {
      e.moveTarget.copy(t.goal);
      if (t.noRoute && t.goal.distanceToSquared(w.player.position) < FORM.flowNear * FORM.flowNear) e.mode = 'flow';
      return;
    }
    while (!r.done && Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z) < WAYPOINT) r.next++;
    if (r.done) e.moveTarget.copy(t.goal);
    else e.moveTarget.set(r.x[r.next]!, r.y[r.next]!, r.z[r.next]!);
  };

  /** Walking and getting nowhere: a fresh route, then a step to the side to unjam whoever he is stuck against. */
  const watchStall = (e: Enemy, w: AiWorld, t: TacticsState, left: number): void => {
    const now = w.now;
    if (left < 1.2) {
      t.stallAt = 0;
      return;
    }
    // Firing or reeling, he is not expected to get anywhere, but his count of stalls stands: a gun that never stops talking
    // must not hide a man who is jammed.
    if (e.attack !== null || e.stagger > 0) {
      t.stallAt = now + STALL_SECONDS;
      t.stallFrom.copy(e.position);
      return;
    }
    if (t.stallAt === 0) {
      t.stallAt = now + STALL_SECONDS;
      t.stallFrom.copy(e.position);
      return;
    }
    if (now < t.stallAt) return;
    if (e.position.distanceTo(t.stallFrom) < STALL_METRES) {
      // Off the floor altogether (shoved into a ledge, put down on one, or under a ramp): no walk will ever start there.
      const nav = w.ctx.world.nav;
      const floor = nav.groundHeight(e.position.x, e.position.y + 1, e.position.z);
      _n.copy(e.position);
      if (!Number.isNaN(floor)) _n.y = floor;
      if ((Number.isNaN(floor) || Math.abs(floor - e.position.y) > 0.8) && nav.nearest(_n, 3, _n) && reachableStep(e, w, _n)) {
        e.position.copy(_n);
        e.groundY = _n.y;
        e.groundSampleAt.set(_n.x, _n.z);
      }
      t.stalls++;
      t.direct = false;
      t.route.clear();
      t.routeAt = 0;
      t.walkAt = now + 1.2;
      // Shoved against geometry: back onto the floor, as the soldiers' own reroute does.
      if (t.stalls === 2 && w.ctx.world.nav.nearest(e.position, 2, _n) && reachableStep(e, w, _n)) {
        e.position.copy(_n);
        e.groundY = _n.y;
        e.groundSampleAt.set(_n.x, _n.z);
      }
      if (t.stalls >= 3) {
        tac.stats.deadlocks++;
        t.stalls = 0;
        const dx = t.goal.x - e.position.x, dz = t.goal.z - e.position.z;
        const d = Math.hypot(dx, dz) || 1;
        // The other side each time, or whichever side has floor: the same step again would meet the same thing.
        let side = (e.uid + t.jams++) % 2 === 0 ? 1 : -1;
        const aside = (): boolean => tac.snap(_n.set(e.position.x + (-dz / d) * side * 1.4, e.position.y, e.position.z + (dx / d) * side * 1.4), 1.5);
        if (aside() || ((side = -side), aside())) {
          t.route.push(_n.x, _n.y, _n.z);
          t.routeTo.copy(t.goal);
          t.routeAt = now + 0.9;
        }
      }
    } else t.stalls = 0;
    t.stallFrom.copy(e.position);
    t.stallAt = now + STALL_SECONDS;
  };

  const face = (e: Enemy, s: Soldier, t: TacticsState, moving: boolean, dt: number): void => {
    // An attack under way owns his facing (the minigun swings him as slowly as it swings).
    if (e.attack !== null) return;
    if (t.face === 'threat' && s.sees) {
      e.face = 'player';
      return;
    }
    if (t.face === 'move' && moving) {
      e.face = 'move';
      return;
    }
    e.face = 'lock';
    const wx = t.watch.x - e.position.x, wz = t.watch.z - e.position.z;
    if (wx * wx + wz * wz > 0.04) e.yaw = dampAngle(e.yaw, Math.atan2(wx, wz), e.def.turn, dt);
  };

  return {
    name: 'eliteForm',
    score(e) {
      const s = soldierOf(e);
      return s?.elite && s.elite.tactics.kind !== 'none' && s.fighting ? 2 : 0;
    },
    enter(e) {
      const t = soldierOf(e)!.elite!.tactics;
      e.mode = 'point';
      e.face = 'lock';
      t.worn = null;
      t.walkAt = t.stallAt = 0;
      t.route.clear();
    },
    think(e, w) {
      const s = soldierOf(e)!;
      const t = s.elite!.tactics;
      const q = s.squad;
      const now = w.now;
      if (s.sees) s.aim.copy(w.player.chest);
      else if (s.foe?.alive) s.aim.copy(s.foe.center);
      else q.fireOnLane(s, s.aim, now);
      s.suppressing = t.fire !== 'hold' && (t.kind === 'gun' || (t.kind === 'point' && s.def.base) || t.kind === 'bound') && q.firesBlind(now);
      if (reloading(e, w, s)) {
        s.exposed = false;
        return;
      }
      s.exposed = t.fire !== 'hold' && t.laneClear;
      s.canShoot = s.sees;
      s.noShotSince = 0;
      s.stage = s.exposed ? 'peek' : 'hide';
    },
    frame(e, w, dt) {
      const s = soldierOf(e)!;
      const t = s.elite!.tactics;
      if (!t.hasGoal) {
        e.mode = 'hold';
        face(e, s, t, false, dt);
        wear(e, t, t.posture);
        return;
      }
      const left = Math.hypot(t.goal.x - e.position.x, t.goal.z - e.position.z);
      const moving = left > ARRIVED || Math.abs(t.goal.y - e.position.y) > 1.1;
      if (!moving) {
        e.mode = 'hold';
        e.moveTarget.copy(e.position);
        t.stallAt = 0;
        wear(e, t, s.reloadUntil > 0 && t.kind !== 'point' ? 'crouch' : t.posture);
      } else {
        e.mode = 'point';
        steer(e, w, s, t);
        weave(e, w, t, left);
        let speed = t.speed;
        if (speed <= 0) speed = t.urgency === 2 && !s.injuries.breathless ? SPRINT_SPEED : t.urgency === 0 ? e.def.speed * WALK_SHARE : e.def.speed;
        e.pace = speed / e.def.speed;
        // Moving men stand up; a short shuffle behind a shield stays low.
        wear(e, t, left > 1.4 ? 'stand' : t.posture);
        watchStall(e, w, t, left);
      }
      face(e, s, t, moving, dt);
    },
    exit(e, w) {
      const s = soldierOf(e);
      if (!s) return;
      s.exposed = s.blind = s.suppressing = false;
      if (s.elite) s.elite.tactics.worn = null;
      // Whatever takes him now (a wound, a rescue) starts from a quiet gun.
      if (e.attack && e.attack.name === 'eliteMinigun') finishAttack(e, w, true);
      pose(e, 'stand');
    },
  };
}
