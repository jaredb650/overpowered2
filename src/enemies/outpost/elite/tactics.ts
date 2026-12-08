/**
 * OWNER: the TACTICS builder (formations, shield shelter and fan-out, gap fire, doors and stairs, pursuit, VIP escort,
 * and the adaptations that are about where men go). docs/notes/elite-tactics.md; the work is in tac/.
 *
 * This file is the module: it gives every Elite team (not the Advisors, who are the advisor builder's) its own brain in
 * place of the Outpost's squad planner (`squadThink`), adds the formation behaviour, and listens for what it needs.
 */
import * as THREE from 'three';
import { isGuest } from '../../../core/coop';
import type { Soldier } from '../soldier';
import type { EliteModuleFactory, EliteTeam } from './module';
import { GrenadeDrill, Habits, screenShare } from './tac/adapt';
import { formationBehaviour } from './tac/move';
import { FORM, IDEAS } from './tac/numbers';
import { leaveSpot } from './tac/place';
import { checkFire } from './tac/lanes';
import { freshBrain, onJob } from './tac/state';
import { Tac } from './tac/tac';
import { TeamAI } from './tac/team';
import { Vips } from './tac/vip';

export { freshTactics, type TacticsState } from './tac/state';

/** What the probes and tests reach through `tacticsOf(host)`. */
export interface TacticsDebug {
  readonly tac: Tac;
  readonly habits: Habits;
  readonly ai: TeamAI;
}

const DEBUG = new WeakMap<object, TacticsDebug>();
export const tacticsOf = (host: object): TacticsDebug | undefined => DEBUG.get(host);

const SAMPLE = 0.25;

export const tactics: EliteModuleFactory = host => {
  const tac = new Tac(host);
  const ai = new TeamAI(tac);
  const habits = new Habits(tac);
  const grenades = new GrenadeDrill(tac);
  const vips = new Vips(tac);
  const form = formationBehaviour(tac);
  DEBUG.set(host, { tac, habits, ai });

  let sampleAt = 0;
  /** Each player's room as of last look (by co-op slot; alone, the one). */
  const inside = [0, 1, 2, 3].map(() => ({ roomId: null as string | null, at: new THREE.Vector3() }));
  const live = new Set<number>();

  const mine = (team: EliteTeam | null): team is EliteTeam => !!team && team.type !== 'advisors';

  /** The last way anyone went out of a room: somebody watches it next time (an idea of this builder's). */
  const watchDoor = (slot: number, p: THREE.Vector3): void => {
    const graph = tac.o.platoon?.graph;
    if (!graph?.built) return;
    const was = inside[slot & 3]!;
    const room = graph.roomAt(p);
    const id = room?.isIndoorRoom ? room.id : null;
    if (id === was.roomId) {
      if (id) was.at.copy(p);
      return;
    }
    if (was.roomId) {
      const before = graph.rooms.find(r => r.id === was.roomId);
      const ex = before ? graph.nearestExitOf(before, was.at, 8) : null;
      if (ex) tac.lastDoor = ex.index;
    }
    was.roomId = id;
    was.at.copy(p);
  };

  const watchDoors = (): void => {
    const crowd = tac.o.crowd?.players();
    if (!crowd) watchDoor(0, tac.w.player.position);
    else for (let i = 0; i < crowd.length; i++) watchDoor(crowd[i]!.slot, crowd[i]!.player.position);
  };

  /** A player starts a reload close by: the men behind the shields and out on the flanks go at once. */
  const rush = (duration: number, player: THREE.Vector3): void => {
    if (isGuest(tac.w.ctx) || duration < IDEAS.rushMinReload) return;
    const now = tac.w.now;
    for (const b of tac.brains.values()) {
      const anchor = b.anchor;
      if (!anchor || !anchor.fighting || !b.seeing || now - b.rushAt < IDEAS.rushEvery) continue;
      if (anchor.e.position.distanceTo(player) > IDEAS.rushReach) continue;
      b.rushAt = now;
      tac.stats.rushes++;
      for (const s of b.team.members) {
        const t = s.elite?.tactics;
        if (!t || !s.fighting || onJob(s)) continue;
        t.rushUntil = now + IDEAS.rushSeconds;
        if (t.kind === 'flank') t.planAt = 0;
        if (t.kind === 'shelter') t.flared = false;
      }
      ai.say(b, anchor.e.position.distanceTo(player) < 12 ? 'fanOut' : 'order', true);
    }
  };

  const reference = (): number => {
    let sum = 0, n = 0;
    for (const s of tac.o.soldiers) {
      if (!s.fighting) continue;
      sum += s.e.position.y;
      n++;
    }
    return n > 0 ? sum / n : 0;
  };

  return {
    behaviours: [form],

    init() {
      const { events } = tac.w.ctx;
      events.on('weapon:reload', r => {
        // The host's own (in co-op the sense may be pointed at a friend: their reload comes as `coop:reload`).
        if (r.phase === 'start' && host.soldiers.length > 0) rush(r.duration, tac.w.ctx.coop?.world?.me.position ?? tac.w.player.position);
      });
      events.on('coop:reload', r => { if (host.soldiers.length > 0) rush(r.duration, r.position); });
      events.on('enemy:killed', k => { if (!isGuest(tac.w.ctx)) habits.killed(k); });
      events.on('callin:used', () => { if (!isGuest(tac.w.ctx)) habits.called(); });
      events.on('coop:callin', () => habits.called());
    },

    reset() {
      tac.reset();
      habits.reset();
      grenades.reset();
      vips.reset();
      sampleAt = 0;
      for (const was of inside) was.roomId = null;
    },

    update(_dt, now) {
      if (now >= sampleAt) {
        sampleAt = now + SAMPLE;
        if (tac.o.overtimeActive || host.soldiers.length > 0) {
          let fighting = 0;
          for (const s of tac.o.soldiers) if (s.fighting) fighting++;
          habits.sample(SAMPLE, fighting, reference());
        }
      }
      if (host.soldiers.length === 0) {
        if (tac.brains.size > 0) tac.brains.clear();
        return;
      }
      if (host.teams.length === 0 && tac.brains.size === 0) return;
      watchDoors();
      live.clear();
      for (const team of host.teams) {
        if (!mine(team) || team.members.length === 0) continue;
        live.add(team.serial);
        let b = tac.brains.get(team.serial);
        if (!b) {
          b = freshBrain(team);
          // Facing wherever the squad's first man faces, so nobody spins on arrival.
          const first = team.members[0]!;
          b.fwd.x = Math.sin(first.e.yaw);
          b.fwd.z = Math.cos(first.e.yaw);
          b.threat.copy(team.squad.knownAt >= 0 ? team.squad.threat : first.e.position);
          b.thinkAt = now + (team.serial % 4) * 0.04;
          tac.brains.set(team.serial, b);
        }
        if (now >= b.thinkAt) {
          b.thinkAt = now + FORM.think;
          ai.think(b, FORM.think, now);
        }
      }
      for (const serial of tac.brains.keys()) if (!live.has(serial)) tac.brains.delete(serial);
      vips.update(tac.brains, now);
      grenades.update(now);
      checkFire(tac);
    },

    teamFormed(team) {
      if (mine(team)) habits.announce();
    },

    removed(s) {
      leaveSpot(s);
      s.elite.tactics.kind = 'none';
    },

    hit(s, damage) {
      habits.hit(s, damage);
    },

    killed(s: Soldier) {
      // A death lane: the others walk round the spot for a while (an idea of this builder's).
      const p = s.e.position;
      tac.deaths.mark(p.x, p.y, p.z, tac.w.now + IDEAS.deathSeconds);
    },

    squadThink(_squad, team) {
      return mine(team) && team.members.length > 0;
    },

    composeTeam(type, members, round) {
      habits.compose(type, members, round);
    },

    roundCleared() {
      habits.roundCleared();
    },

    damageShare(victim, damage) {
      return screenShare(tac, victim, damage);
    },
  };
};
