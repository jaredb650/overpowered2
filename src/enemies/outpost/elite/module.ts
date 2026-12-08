/**
 * The seams (docs/notes/elite-foundation.md, "Who owns what"). A builder writes a module in his own file (tactics.ts,
 * survival.ts, advisors.ts, coop.ts), and `EliteSystem` (index.ts) calls it. Nobody has to edit outpost/index.ts to plug in.
 *
 * Types only, plus the event names. Every hook runs on the machine that decides (single player, or the co-op host) unless it
 * says otherwise.
 */
import type { DamageInfo } from '../../../core/contracts';
import type { DamageResult, EnemyInstance, KillEvent } from '../../../core/gameplay';
import type { AiWorld } from '../../aiWorld';
import type { AttackDef, Behaviour } from '../../brain';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import type { OutpostSquad } from '../squad';
import type { AdvisorState } from './advisors';
import type { EliteAdaptationId, EliteId, EliteLine, EliteTeamId } from './plan';
import type { EliteSpecialtyId } from './specialistPlan';
import type { SurvivalState } from './survival';
import type { TacticsState } from './tactics';

/** One Elite team on the field: the squad it is, and what it set out as. */
export interface EliteTeam {
  /** Never reused in a run. */
  serial: number;
  type: EliteTeamId;
  squad: OutpostSquad;
  /** Men it was sent with. */
  size: number;
  /** Its living men, in the order they arrived. */
  readonly members: Soldier[];
  /** How many have arrived so far. */
  joined: number;
  /** Specialties still to be handed out, each to the next man of that unit to arrive. */
  pending?: { id: EliteId; special: EliteSpecialtyId }[];
}

/** What `Soldier.elite` holds. Each builder's own slot is defined in his own file, so nobody edits a shared list of fields. */
export interface EliteState {
  id: EliteId;
  team: EliteTeam | null;
  /** The last man of the wave, who has given up (index.ts). Nothing else makes an Elite surrender. */
  abandoned: boolean;
  /** When he was first found to be the last one alive, for the "alone in contact" clock. -1: not alone. */
  aloneSince: number;
  /** The specialist he is (specialists.ts), or null for an ordinary man of his unit. */
  special: EliteSpecialtyId | null;
  /** His specialty has his legs (a gun crew at work, a twin in his frenzy): the team's formation leaves him be. */
  busy: boolean;
  tactics: TacticsState;
  survival: SurvivalState;
  advisor: AdvisorState;
}

export type EliteSoldier = Soldier & { elite: EliteState };

/** What a module is given. The same object every time. */
export interface EliteHost {
  readonly outpost: Outpost;
  readonly w: AiWorld;
  /** Every living Elite, in the order he arrived. */
  readonly soldiers: readonly EliteSoldier[];
  readonly teams: readonly EliteTeam[];
  /** The Overtime round being fought, 0 outside Overtime (the Lab). */
  readonly round: number;
  /** Adaptations in force. */
  readonly adaptations: ReadonlySet<EliteAdaptationId>;
  /** Turns an adaptation on or off, tells everyone (`elite:adapt`) and has a man announce a new one on the radio. */
  adapt(id: EliteAdaptationId, on?: boolean): void;
  /** An Elite radio line through Comms. Silent while no rows exist for the key. Returns when it ends, or -1. */
  say(s: Soldier | null, key: EliteLine, force?: boolean): number;
}

export interface EliteModule {
  /** Once, when the Outpost's systems start. */
  init?(): void;
  /** A new run. */
  reset?(): void;
  /** Every frame. */
  update?(dt: number, now: number): void;
  /** An Elite is on the field: sheet, weapons, plates and look already on, in his squad. */
  spawned?(s: EliteSoldier): void;
  /** Every man of a team has arrived (`team.joined === team.size`). Also for a Lab team. */
  teamFormed?(team: EliteTeam): void;
  /** He left the field for any reason (killed, lifted out, withdrawn). */
  removed?(s: EliteSoldier): void;
  /** A hit he lived through. */
  hit?(s: EliteSoldier, d: DamageInfo, res: DamageResult): void;
  /** Before a hit lands: the share of it he takes (1 all of it). For a shield between a man and a blast. Keep it cheap. */
  damageShare?(s: EliteSoldier, d: DamageInfo): number;
  /** He was killed. */
  killed?(s: EliteSoldier, kill: KillEvent): void;
  /** A squad is about to plan. Return true to say "I have given its orders", and its own planner stays quiet this tick. */
  squadThink?(squad: OutpostSquad, team: EliteTeam | null, now: number): boolean;
  /** A casualty is looking for help. Return true to take him: the ordinary rescue (`Outpost.assignAid`) leaves him alone. */
  claimCasualty?(hurt: Soldier, now: number): boolean;
  /**
   * Behaviours added to every Elite's, scored with the soldiers' own (behaviours.ts): downed 9, cuffed 8, held 7.5, bolted 6,
   * surrender 5.5, flee 5, scramble 3.4, selfAid 3.2, aid 3, posted/move 1.4, hold 1. Return 0 for a man it is not for.
   */
  readonly behaviours?: readonly Behaviour[];
  /** Attacks added to an Elite of this unit, with his own (weapons.ts). `requires` gates them. */
  attacks?(id: EliteId): readonly AttackDef[];
  /** A team is being picked for the coming round: change its men to answer the player (adaptations). Keep the count. */
  composeTeam?(type: EliteTeamId, members: EliteId[], round: number): void;
  /** An Overtime round starts (after its squads are composed), and is cleared. */
  roundStart?(round: number): void;
  roundCleared?(round: number): void;
}

export type EliteModuleFactory = (host: EliteHost) => EliteModule;

declare module '../../../core/contracts' {
  interface GameEvents {
    /** An Elite is on the field. Fires on the host and, from its own copy, on a co-op guest. */
    'elite:spawned': { enemy: EnemyInstance; unit: EliteId; team: EliteTeamId | null };
    /** Every man of a team has arrived. */
    'elite:team': { team: EliteTeamId; squad: string; men: number; round: number };
    /** The last man of a team is gone. `advisorTeamWiped` is the big one (advisors.ts). */
    'elite:teamWiped': { team: EliteTeamId; squad: string };
    /** The last Elite of the wave gave up. */
    'elite:abandoned': { enemy: EnemyInstance };
    /** An adaptation came into force or lapsed. */
    'elite:adapt': { what: EliteAdaptationId; round: number; on: boolean };
    /** The Heavy Gunner's gun: spinning up, firing, running down. Formations clear the lane on it. */
    'elite:minigun': { enemy: EnemyInstance; phase: 'spinup' | 'fire' | 'spindown' };
  }
}
