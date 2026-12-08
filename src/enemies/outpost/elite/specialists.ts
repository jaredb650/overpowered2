/**
 * OWNER: the SPECIALISTS builder (docs/notes/elite-specialists.md). The Elite versions of the five built Overtime
 * specialists: this module hands each man to the Garrison specialist's own system (which now knows an Elite from a
 * Garrison man), gives him his voice, and does what only the Elite version does: the Preacher's sermon and rally, the
 * Director's warnings, the Panoptic's grenade calls, the Twins' frenzy.
 */
import * as THREE from 'three';
import { dressSpecialist } from '../../../characters/elite/specialistKit';
import { isGuest } from '../../../core/coop';
import type { Behaviour } from '../../brain';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { SOLDIER_BEHAVIOURS } from '../behaviours';
import { soldierAttacks } from '../weapons';
import { eliteLineRows } from '../chatter/elite';
import { VOICE_INDEX, VOICES } from '../chatter/voices';
import {
  airLiaisonStandOffBehaviour, enlistAirLiaison, setDirectorHooks, updateAirLiaisons,
} from '../overtime/troops/airLiaison';
import { setPanopticHooks } from '../overtime/troops/optic';
import { setTwinHooks } from '../overtime/troops/linkedPair';
import { eliteCrewBehaviour, setEliteCrewTalk, setEliteCrewWalk } from '../overtime/troops/weaponsTeam';
import { pose, soldierOf, type Soldier } from '../soldier';
import type { Outpost } from '../index';
import type { EliteHost, EliteModuleFactory, EliteSoldier } from './module';
import type { EliteLine } from './plan';
import { sermonRings } from './specialistFx';
import { ELITE_SPECIALISTS, SPECIAL, type EliteSpecialtyId } from './specialistPlan';
import { survivalBusy } from './survivalCore';
import { formationBehaviour } from './tac/move';
import { tacticsOf } from './tactics';
import { eliteAttacks } from './weapons';

/** The Director's standing back, for a man with no team formation to hold him (the Lab). */
const directorStandsBack: Behaviour = {
  ...airLiaisonStandOffBehaviour,
  name: 'eliteDirectorBack',
  score(e, w) {
    const s = soldierOf(e);
    return s?.elite?.special === 'director' && !survivalBusy(s) ? airLiaisonStandOffBehaviour.score(e, w) : 0;
  },
};

/** A twin whose other half is dead: straight at the player by the shortest real way, firing as he comes. */
const twinFrenzy: Behaviour = {
  name: 'eliteTwinFrenzy',
  score(e) {
    const s = soldierOf(e);
    return s?.elite?.special === 'twins' && s.elite.busy && s.fighting && !survivalBusy(s) ? 3.39 : 0;
  },
  enter(e) {
    e.mode = 'flow';
    e.face = 'player';
    e.pace = 1;
    pose(e, 'stand');
  },
  frame(e) {
    // Nothing is held back and nothing is behind cover: he fires the whole way in, and stops a few paces off (any closer
    // and his gun is no use to him).
    const s = soldierOf(e);
    if (s) {
      s.exposed = true;
      s.suppressing = true;
    }
    e.mode = e.dist < 3.5 && (e.hasLos || s?.sees) ? 'hold' : 'flow';
    e.face = 'player';
    e.pace = 1;
  },
  exit(e) {
    const s = soldierOf(e);
    if (s) s.suppressing = false;
  },
};

/** The frenzied twin's SMG: the same burst, hardly a wind-up and hardly a pause. */
const frenzyAttacks = () => eliteAttacks('elite_smg').map(a => (a.name === 'eliteSmg' ? { ...a, windup: SPECIAL.twins.windup, cooldown: SPECIAL.twins.cooldown } : a));
let frenzied: ReturnType<typeof frenzyAttacks> | null = null;

const _p = new THREE.Vector3();
/** A gun crew under its load, as a share of its run (the Garrison crew's own pace). */
const CARRY_PACE = 0.72;

/** A runner who hears the sermon goes back to work (as a deserter an Elite talks round does, elite/survivalDiscipline.ts). */
export function turnBack(o: Outpost, d: Soldier, now: number): void {
  d.fate = 'none';
  d.corner = 'none';
  d.fake = null;
  d.released = false;
  d.fledAt = -1;
  d.judgeAt = now + SPECIAL.preacher.rallyGrace;
  d.rearmCheckAt = 0;
  d.morale = Math.max(d.morale, SPECIAL.preacher.rallyMorale);
  d.scaredAt = now;
  d.state = 'shaken';
  const e = d.e;
  e.behaviours = SOLDIER_BEHAVIOURS;
  e.attacks = soldierAttacks(e.id);
  e.thinkAt = 0;
  e.behaviourUntil = 0;
  if (d.droppedAt && d.droppedAt.distanceTo(e.position) < 4) d.scramble = d.droppedAt;
  else o.reclaimWeapon(d);
  o.rejoin(d);
}

/** A man a sermon can reach: Garrison, alive, not the player's prisoner and not already out of it. */
const canRally = (d: Soldier): boolean => d.fate === 'flee' && !d.surrendered && !d.cuffed && !d.collared && !d.downed && !d.e.nonHostile && d.corner !== 'self';

export interface SpecialistStats {
  sermons: number;
  rallied: number;
  flushes: number;
  frenzies: number;
  locks: number;
}

const STATS = new WeakMap<object, SpecialistStats>();
/** For tests and probes. */
export const specialistStats = (host: object): SpecialistStats | undefined => STATS.get(host);

export const specialists: EliteModuleFactory = host => {
  const stats: SpecialistStats = { sermons: 0, rallied: 0, flushes: 0, frenzies: 0, locks: 0 };
  STATS.set(host, stats);
  const rings = sermonRings();
  let twinTurn = 0;
  /** The grenade the Panoptic has called and not yet seen thrown. */
  let called: { by: Soldier; at: THREE.Vector3; when: number } | null = null;

  const say = (s: Soldier | null, key: EliteLine, force = false): void => { host.say(s, key, force); };
  const o = (): Outpost => host.outpost;
  const manager = (): EnemyManager => host.w.enemies as unknown as EnemyManager;
  const feed = (text: string): void => { host.w.ctx.hud?.feed?.(text, '#ff3a28'); };

  /** Says a loss: by whoever of the faction is nearest, can speak and has words for it, other than the man himself. */
  const mourn = (key: EliteLine, at: THREE.Vector3, not: Soldier | null): void => {
    let best: EliteSoldier | null = null;
    let bestD = 40 * 40;
    for (const m of host.soldiers) {
      const d = m.e.position.distanceToSquared(at);
      if (m === not || !m.fighting || d >= bestD || eliteLineRows(key, VOICES[m.voice] ?? '').length === 0) continue;
      bestD = d;
      best = m;
    }
    if (best) say(best, key, true);
  };

  const sermon = (p: Soldier): void => {
    stats.sermons++;
    say(p, 'preach', true);
    const { ctx } = host.w;
    rings.start(ctx, p.e.position, SPECIAL.preacher.aura);
    ctx.audio.play('stomp_sub', { position: p.e.center, volume: 0.8, pitch: 0.8 });
    const now = host.w.now;
    const reach = SPECIAL.preacher.aura * SPECIAL.preacher.aura;
    // A copy: a man turned back moves between squads.
    for (const m of [...o().soldiers]) {
      if (m.elite || !m.e.alive || m.e.position.distanceToSquared(p.e.position) > reach) continue;
      if (canRally(m)) {
        turnBack(o(), m, now);
        stats.rallied++;
      } else if (m.fighting) m.morale = Math.max(m.morale, SPECIAL.preacher.rallyMorale);
    }
  };

  const canThrow = (m: Soldier): boolean => m.fighting && m.grenades > 0 && !m.throwKind && !m.silent && m.e.maim.arms > 0 && !m.elite?.busy && !survivalBusy(m);

  /** A frag onto the player, by whoever of the faction stands closest with one to throw: called now, thrown after. */
  const flush = (watcher: Soldier): void => {
    const target = host.w.player.position;
    let best: Soldier | null = null;
    let bestD = SPECIAL.panoptic.flushReach * SPECIAL.panoptic.flushReach;
    for (const m of host.soldiers) {
      if (m === watcher || !canThrow(m)) continue;
      const d = m.e.position.distanceToSquared(target);
      // Not from inside his own blast.
      if (d < 7 * 7 || d >= bestD) continue;
      bestD = d;
      best = m;
    }
    if (!best) return;
    called = { by: best, at: target.clone(), when: host.w.now + SPECIAL.panoptic.flushDelay };
    say(watcher, 'eyeFlush', true);
  };

  const throwCalled = (now: number): void => {
    if (!called || now < called.when) return;
    const { by, at } = called;
    called = null;
    if (!by.e.alive || !canThrow(by)) return;
    by.throwKind = 'frag';
    by.throwAt.copy(at);
    stats.flushes++;
  };

  const enlist = (s: EliteSoldier, kind: EliteSpecialtyId): void => {
    const sheet = ELITE_SPECIALISTS[kind];
    // The second man of a crew or a pair takes the second voice.
    let before = 0;
    for (const m of host.soldiers) if (m !== s && m.squad === s.squad && m.elite.special === kind) before++;
    s.voice = VOICE_INDEX[sheet.voices[Math.min(before, sheet.voices.length - 1)]!];
    const outpost = o();
    switch (kind) {
      case 'preacher': outpost.moraleOfficers.enlist(s); break;
      case 'director': enlistAirLiaison(s); break;
      case 'emplacement': outpost.weaponsTeam.enlist(s); break;
      case 'panoptic': outpost.optic.enlist(s); break;
      case 'twins': manager().linkedPairs.enlistSoldier(s); break;
    }
    if (outpost.waves?.overtime) outpost.waves.overtimeLoop.ledger.field(sheet.troop, s.e, s.elite.team ?? s.squad);
  };

  return {
    behaviours: [eliteCrewBehaviour, directorStandsBack, twinFrenzy],

    init() {
      o().moraleOfficers.onSermon = sermon;
      setDirectorHooks({
        locked(director) {
          stats.locks++;
          say(director, 'directorLock', true);
          feed('STRIKE DIRECTOR HAS A LOCK ON YOU');
        },
        marked(director) { say(director, 'directorMark', true); },
        lost(director, at) { mourn('directorDown', at, director); },
      });
      setPanopticHooks({
        sees(p) { say(p, 'eyeLock'); },
        throughWall(p) { flush(p); },
      });
      setTwinHooks({
        together(a, b) { say(twinTurn++ % 2 === 0 ? a : b, 'twinsLink'); },
        frenzy(s) {
          if (!s.elite) return;
          stats.frenzies++;
          s.elite.busy = true;
          s.e.attacks = frenzied ??= frenzyAttacks();
          s.e.behaviourUntil = 0;
          s.e.thinkAt = 0;
          say(s, 'twinFrenzy', true);
          host.w.ctx.audio.play('vox_scream', { position: s.e.center, pitch: 0.55, volume: 1 });
          feed('NEURAL TWIN IN FRENZY');
        },
        spent(s) { say(s, 'twinSpent', true); },
      });
      setEliteCrewTalk((crewman, what) => say(crewman, what === 'setup' ? 'gunSetup' : 'gunSet', true));
      // The gun crew walks as the formation walks (tactics.ts is made before this module).
      const tactics = tacticsOf(host);
      if (!tactics) return;
      const walker = formationBehaviour(tactics.tac);
      setEliteCrewWalk((e, w, dt, to) => {
        const s = soldierOf(e);
        const t = s?.elite?.tactics;
        if (!t) return;
        if (!t.hasGoal || t.goal.distanceToSquared(to) > 1) {
          t.goal.copy(to);
          t.hasGoal = true;
          t.route.clear();
          t.walkAt = t.stallAt = t.routeAt = 0;
          t.worn = null;
        }
        t.fire = 'hold';
        t.urgency = 1;
        t.speed = e.def.speed * CARRY_PACE;
        walker.frame!(e, w, dt);
      });
    },

    reset() {
      rings.clear();
      stats.sermons = stats.rallied = stats.flushes = stats.frenzies = stats.locks = 0;
      twinTurn = 0;
      called = null;
    },

    spawned(s) {
      const kind = s.elite.special;
      if (kind) enlist(s, kind);
    },

    update(dt, now) {
      rings.update(dt);
      throwCalled(now);
      // Overtime's strikes drive the Liaisons' beams; outside it (the Lab) the Director still has to show his.
      if (!isGuest(host.w.ctx) && !o().waves?.overtime && host.soldiers.some(s => s.elite.special === 'director')) updateAirLiaisons(host.w.ctx);
    },

    killed(s) {
      const kind = s.elite.special;
      if (kind === 'preacher') mourn('preacherDown', s.e.position, s);
      else if (kind === 'panoptic') mourn('eyeDown', s.e.position, s);
    },
  };
};

/** The Lab's and the tests' way to put one specialist (or both men of a crew or pair) on the field near `at`. */
export function spawnSpecialist(host: EliteHost & { bring(kind: EliteSpecialtyId, at: THREE.Vector3, squad?: Soldier['squad'] | null): Enemy | null }, kind: EliteSpecialtyId, at: THREE.Vector3, right: THREE.Vector3): Enemy[] {
  const out: Enemy[] = [];
  const men = ELITE_SPECIALISTS[kind].men;
  let squad: Soldier['squad'] | null = null;
  for (let i = 0; i < men; i++) {
    _p.copy(at).addScaledVector(right, (i - (men - 1) / 2) * 1.4);
    const e = host.bring(kind, _p, squad);
    if (!e) continue;
    squad = soldierOf(e)?.squad ?? null;
    out.push(e);
  }
  return out;
}

/** The look alone, for a body with no soldier behind it (the Test Range, which has no Outpost). */
export function dressSpecialistBody(ctx: EliteHost['w']['ctx'], e: Enemy, kind: EliteSpecialtyId, seat: number): void {
  if (kind === 'emplacement') dressSpecialist(ctx, e.char, seat === 0 ? 'gunner' : 'loader');
  else if (kind === 'preacher') dressSpecialist(ctx, e.char, 'preacher');
  else if (kind === 'director') dressSpecialist(ctx, e.char, 'director');
  else if (kind === 'panoptic') dressSpecialist(ctx, e.char, 'panoptic');
  else dressSpecialist(ctx, e.char, 'twin');
}
