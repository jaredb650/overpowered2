/**
 * OWNER: the SURVIVAL builder (wounded rescue, fire and extinguishers, the mercy shot, never ignoring a deserter, the lift
 * they give normal troops, and the adaptations about staying alive). docs/notes/elite-survival.md.
 *
 * This file is the module the foundation calls; the work is in the `survival*.ts` files beside it:
 *   survivalFire        coating stages, stop-drop-roll, extinguishers, the mercy shot
 *   survivalRescue      triage, screen, drag, treat; the tourniquet and the dead medic's kit
 *   survivalDiscipline  the lift to the garrison; deserters
 *   survivalAdapt       what they learn to bring (coated suits, extinguishers, shutters, visor armour)
 *   survivalCore        one man's state and the one job he can have
 *   survivalStunts      the motions; survivalKit the gear; survivalShots the two shots at his own side
 */
import type * as THREE from 'three';
import { isGuest } from '../../../core/coop';
import type { Enemy } from '../../Enemy';
import { soldierOf } from '../soldier';
import { guestShots } from './coopPuppet';
import type { EliteHost, EliteModule, EliteModuleFactory, EliteSoldier } from './module';
import { Adaptations } from './survivalAdapt';
import { Core, jobBehaviours, stateOf } from './survivalCore';
import { Discipline } from './survivalDiscipline';
import { Fire } from './survivalFire';
import { strip } from './survivalKit';
import { FIRE_ELITE, ELITE_DISCIPLINE } from './survivalPlan';
import { Rescues } from './survivalRescue';
import { shots } from './survivalShots';
import { FLAME_SOURCES } from '../../slowBurn';

export { freshSurvival, survivalBusy, type SurvivalState } from './survivalCore';
export { ELITE_DISCIPLINE };

export interface SurvivalSystem extends EliteModule {
  readonly core: Core;
  readonly fire: Fire;
  readonly rescue: Rescues;
  readonly discipline: Discipline;
  readonly adapt: Adaptations;
}

/** The survival module of a running Outpost (the Lab, probes and tests). */
export const survivalOf = (modules: readonly EliteModule[]): SurvivalSystem | null =>
  (modules.find(m => 'discipline' in m) as SurvivalSystem | undefined) ?? null;

export const survival: EliteModuleFactory = (host: EliteHost) => {
  const core = new Core(host);
  const fire = new Fire(core, () => host.adaptations.has('fire'));
  const rescue = new Rescues(core);
  const discipline = new Discipline(core);
  const adapt = new Adaptations(core, () => fire.ignitions);

  // A co-op guest only shows the host's shots: it aims at the man the host named, fires what the host fired and decides
  // nothing (coopPuppet.ts `guestShots`).
  const guest = (): boolean => isGuest(host.w.ctx);

  const hooks = {
    target(shooter: Enemy, out: THREE.Vector3): boolean {
      if (guest()) return guestShots.target(shooter, out);
      const s = soldierOf(shooter);
      const st = stateOf(s);
      if (!s || !st || (st.job !== 'mercy' && st.job !== 'warn')) return false;
      return discipline.target(s, out);
    },
    mercy(shooter: Enemy): void {
      if (guest()) return;
      const st = stateOf(soldierOf(shooter));
      if (st?.job === 'mercy' && st.other) fire.strike(shooter, st.other);
    },
    execute(shooter: Enemy, index: number): boolean {
      if (guest()) return guestShots.execute(shooter, host.w.ctx);
      const s = soldierOf(shooter);
      return !!s?.elite && discipline.round(s as EliteSoldier, index);
    },
    ended(shooter: Enemy, _interrupted: boolean, which: 'mercy' | 'execute'): void {
      if (guest()) return;
      const s = soldierOf(shooter);
      const st = stateOf(s);
      if (!s || !st) return;
      // The warning's own tick decides what an interruption meant (survivalDiscipline.ts); a finished one ends the job.
      if (which === 'execute' && st.job === 'warn' && !_interrupted) core.end(s);
      if (which === 'mercy' && st.job === 'mercy') core.end(s);
    },
  };

  const module: SurvivalSystem = {
    core,
    fire,
    rescue,
    discipline,
    adapt,
    behaviours: jobBehaviours,
    init() {
      shots.hooks = hooks;
      adapt.init();
      const { events } = host.w.ctx;
      events.on('weapon:flash', f => discipline.flashed(f.position, f.radius));
      events.on('flashbang:bang', b => { if (b.returned) discipline.flashed(b.position, 12); });
    },
    reset() {
      fire.reset();
      rescue.reset();
      discipline.reset();
      adapt.reset();
    },
    update(dt) {
      // The newest Outpost on this machine decides.
      shots.hooks = hooks;
      fire.update(dt);
      rescue.update();
      discipline.update();
    },
    spawned(s) {
      if (s.e.char) strip(s.e.char);
      const st = s.elite.survival;
      st.medic = s.elite.id === 'elite_warden';
      st.smokes = st.medic ? 2 : 0;
      fire.spawned(s);
      adapt.spawned(s);
    },
    removed(s) {
      core.end(s);
      rescue.removed(s);
    },
    hit(s, d, res) {
      if (d.type === 'fire' && FLAME_SOURCES.has(d.source)) fire.hosed(s);
      adapt.hit(d, res);
      discipline.hit(s, d);
    },
    killed(s, k) {
      adapt.killed(k);
      discipline.killed(s, k.damage);
      if (s.elite.survival.medic && s.elite.id !== 'elite_advisor') rescue.dropped(s);
    },
    // Elite casualties are all this module's: the ordinary rescue leaves them alone. Advisors are the advisor builder's.
    claimCasualty(hurt) {
      return !!hurt.elite && hurt.elite.id !== 'elite_advisor';
    },
    roundStart() {
      adapt.roundStart();
      fire.ignitions = 0;
    },
    roundCleared() {
      adapt.tally();
    },
  };
  return module;
};

/** Coating numbers other builders may read (the HUD, co-op). */
export { FIRE_ELITE };
