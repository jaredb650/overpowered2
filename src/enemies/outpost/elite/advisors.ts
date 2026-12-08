/**
 * OWNER: the ADVISOR builder (docs/notes/elite-advisors.md; the work is in adv/). The elite of the Elites: teams of Advisors
 * only, who hunt the player with their own brain, ignore everyone who is not one of them, never surrender, and fight with
 * flying kicks, dives, vaults, smoke, sidesteps and a swagger. One of each team patches the others. Wiping a whole team is
 * a big moment on their side.
 *
 * This file is the module: it gives Advisor squads their own mind in place of the Outpost's (`squadThink`), adds the two
 * behaviours (a move, and the walk between moves), hears the hits that stop a move, and plays the team-wiped beats.
 */
import * as THREE from 'three';
import { isGuest } from '../../../core/coop';
import type { Ctx } from '../../../core/contracts';
import type { Soldier } from '../soldier';
import { Hunt, huntBehaviour } from './adv/hunt';
import { moveBehaviour, Moves, pathWorld } from './adv/moves';
import { MID_AIR } from './adv/numbers';
import type { PathWorld } from './adv/path';
import type { MoveKind } from './adv/state';
import { Wipe } from './adv/wipe';
import type { EliteHost, EliteModuleFactory, EliteSoldier } from './module';

export { freshAdvisor, type AdvisorState, type MoveKind } from './adv/state';

/** Hit sources that are a boot or a blast: they take a man out of any move. */
const BOOTS: ReadonlySet<string> = new Set(['kick', 'dashKick', 'flyingKnee', 'legSweep', 'stomp', 'airKick', 'spartaKick', 'slideKick']);

/** What the Lab, the probes and the tests reach through `advisorsOf(host)`. */
export interface AdvisorDebug {
  readonly moves: Moves;
  readonly hunt: Hunt;
  readonly wipe: Wipe;
  /** Every living Advisor. */
  list(): EliteSoldier[];
  /** Makes `s` do this as soon as he can, whatever the rules say. */
  order(s: Soldier, what: MoveKind | 'swagger'): void;
}

const DEBUG = new WeakMap<object, AdvisorDebug>();
export const advisorsOf = (host: object): AdvisorDebug | undefined => DEBUG.get(host);

const isAdvisor = (s: Soldier): s is EliteSoldier => s.elite?.id === 'elite_advisor';

/** The path checks, asking the world only once it is there. */
function lazyPath(ctx: () => Ctx): PathWorld {
  let made: PathWorld | null = null;
  const get = (): PathWorld => (made ??= pathWorld(ctx()));
  return {
    wall: (from, dir, reach) => get().wall(from, dir, reach),
    top: (x, y, z) => get().top(x, y, z),
    floor: (x, y, z) => get().floor(x, y, z),
  };
}

export const advisors: EliteModuleFactory = (host: EliteHost) => {
  const path = lazyPath(() => host.w.ctx);
  let moves: Moves;
  let hunt: Hunt;
  const move = moveBehaviour(() => moves);
  const walk = huntBehaviour(() => hunt);
  moves = new Moves({ host, path, cellOf: s => hunt.cells.get(s.squad) ?? null, behaviour: move });
  hunt = new Hunt(host, moves, path);
  const wipe = new Wipe(host);
  /** Men each squad has lost, and where the last one fell. */
  const lost = new WeakMap<object, number>();
  const lastFell = new THREE.Vector3();
  /** The men with a move or a walk running, for the checks a behaviour cannot make (a ragdoll runs none). */
  const list = (): EliteSoldier[] => host.soldiers.filter(s => isAdvisor(s) && s.e.alive);

  DEBUG.set(host, {
    moves, hunt, wipe, list,
    order(s, what) {
      if (isAdvisor(s)) s.elite.advisor.order = what;
    },
  });

  return {
    behaviours: [move, walk],

    init() {
      const { events } = host.w.ctx;
      events.on('weapon:fired', () => hunt.playerFired());
      events.on('coop:shots', () => hunt.playerFired());
      events.on('elite:teamWiped', t => {
        if (t.team === 'advisors' && !isGuest(host.w.ctx)) wipe.start(host.w.now, lastFell.x, lastFell.z);
      });
    },

    reset() {
      hunt.reset();
      wipe.reset();
      moves.cans.reset();
    },

    update(dt, now) {
      for (let i = 0; i < host.soldiers.length; i++) {
        const s = host.soldiers[i]!;
        if (!isAdvisor(s)) continue;
        // Gore has him, or he is gone: no behaviour of ours is running to notice.
        if (s.elite.advisor.move.kind !== null && (s.e.downed || !s.e.alive || !s.fighting)) moves.abort(s);
        // The Outpost's rescue may still pick him for a garrison man: that man is nothing to him.
        if (s.patient) {
          s.patient.rescuer = null;
          s.patient = null;
          s.aidStage = 'none';
        }
      }
      hunt.update(dt, now);
      moves.cans.update(dt);
      for (const c of hunt.cells.values()) {
        if (c.saidLast || c.size < 2 || !lost.get(c.squad) || hunt.count(c) !== 1) continue;
        const team = c.squad.eliteTeam;
        if (team && team.joined < team.size) continue;
        const last = host.soldiers.find(s => s.squad === c.squad && isAdvisor(s) && s.fighting);
        if (!last) continue;
        // The last of them says so, and stops pacing himself.
        if (host.say(last, 'advisorLast', true) >= 0) c.saidLast = true;
        last.elite!.advisor.kickAt = Math.min(last.elite!.advisor.kickAt, now + 1);
        last.elite!.advisor.diveAt = Math.min(last.elite!.advisor.diveAt, now + 0.5);
        c.smokeAt = Math.min(c.smokeAt, now + 1);
      }
      wipe.update(now);
    },

    spawned(s) {
      if (isAdvisor(s)) hunt.joined(s);
    },

    removed(s) {
      if (!isAdvisor(s)) return;
      moves.abort(s);
      moves.hidePistol(s.e);
      hunt.rest(s);
      lost.set(s.squad, (lost.get(s.squad) ?? 0) + 1);
      lastFell.copy(s.e.position);
    },

    killed(s) {
      if (!isAdvisor(s)) return;
      moves.abort(s);
      moves.hidePistol(s.e);
      hunt.rest(s);
    },

    hit(s, damage, result) {
      if (!isAdvisor(s)) return;
      s.elite.advisor.threatAt = host.w.now;
      const heavy = damage.type === 'explosive' || BOOTS.has(damage.source);
      moves.hurt(s, result.dealt, heavy, damage.dir, MID_AIR);
    },

    // Their orders are their own: the Outpost's planner and the platoon say nothing to them.
    squadThink(squad, team) {
      return team ? team.type === 'advisors' : !!squad.members[0] && isAdvisor(squad.members[0]);
    },

    // Nobody else's rescue is for them; their own man with the injector is.
    claimCasualty(hurt) {
      return isAdvisor(hurt);
    },
  };
};
