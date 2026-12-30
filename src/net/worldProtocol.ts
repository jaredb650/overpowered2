/**
 * The co-op world's wire format, gathered for everyone outside `world/`. The pieces live with the code that owns them:
 * vectors and damage in world/wire.ts, the binary enemy snapshot in world/snapshot.ts, and each event's shape in the module
 * that sends and handles it. `WorldEvent` is the union of those: a module with a new event adds its type here, one line.
 */
import type { MissionEvent } from './mission';
import { OVERTIME_AIR_WIRE, type OvertimeAirEvent } from './world/overtime';
import { OVERTIME_TROOPS_WIRE, type OvertimeTroopsEvent } from './world/overtimeTroops';
import { OVERTIME_STRIKES_WIRE, type OvertimeStrikesEvent } from './world/overtimeStrikes';
import { OVERTIME_BOSSES_WIRE, type OvertimeBossesEvent } from './world/overtimeBosses';
import { DUELISTS_WIRE, type DuelistsEvent } from './world/duelists';
import { OVERTIME_MACHINES_WIRE, type OvertimeMachinesEvent } from './world/overtimeMachines';
import { OVERTIME_TANK_DROP_WIRE, type OvertimeTankDropEvent } from './world/overtimeTankDrop';
import type { TeamEvent } from './team';
import type { AirliftEvent } from './world/airlift';
import type { AlliesEvent } from './world/allies';
import type { AttackEvent } from './world/attacks';
import type { BoomEvent } from './world/booms';
import type { CallinsEvent } from './world/callins';
import type { CaptureEvent } from './world/capture';
import type { ChatterEvent } from './world/chatter';
import type { ClaimEvent, NackEvent } from './world/claims';
import type { CrowdEvent } from './world/crowd';
import type { EliteEvent } from './world/elite';
import { SPOTTER_WIRE, type SpotterEvent } from './world/spotter';
import type { SlowEvent } from './world/clock';
import type { DogfightEvent } from './world/dogfight';
import type { DriveablesEvent } from './world/driveables';
import type { EnemyFireEvent } from './world/enemyFire';
import type { FireSyncEvent } from './world/fire';
import type { FortEvent } from './world/fort';
import type { VillainPropsEvent } from './world/villainProps';
import type { CommanderExoEvent } from './world/commanderExo';
import type { GunEvent } from './world/guns';
import type { HitEvent } from './world/hits';
import type { PodEvent } from './world/pods';
import type { PropEvent } from './world/props';
import type { FireEvent, KataEvent, KitEvent, LoopEvent, MeleeFxEvent, ProjEvent, ReloadEvent } from './world/remoteFire';
import type { ImplantEvent } from './world/implants';
import type { SonarEvent } from './world/sonar';
import type { AwardEvent } from './world/credit';
import type { WhoEvent } from './world/identity';
import type { MoveEvent } from './world/moves';
import type { HurtEvent } from './world/targeting';
import type { VehiclesEvent } from './world/vehicles';
import type { VillainEvent } from './world/villain';
import type { TiamatEvent } from './world/tiamat';
import type { WarningEvent } from './world/warnings';

import { AIRLIFT_WIRE } from './world/airlift';
import { ALLIES_WIRE } from './world/allies';
import { ATTACKS_WIRE } from './world/attacks';
import { BOOMS_WIRE } from './world/booms';
import { CALLINS_WIRE } from './world/callins';
import { CAPTURE_WIRE } from './world/capture';
import { CHATTER_WIRE } from './world/chatter';
import { CLAIMS_WIRE } from './world/claims';
import { CLOCK_WIRE } from './world/clock';
import { CREDIT_WIRE } from './world/credit';
import { DOGFIGHT_WIRE } from './world/dogfight';
import { DRIVEABLES_WIRE } from './world/driveables';
import { ENEMY_FIRE_WIRE } from './world/enemyFire';
import { FIRE_WIRE } from './world/fire';
import { FORT_WIRE } from './world/fort';
import { GUNS_WIRE } from './world/guns';
import { HITS_WIRE } from './world/hits';
import { IDENTITY_WIRE } from './world/identity';
import { IMPLANT_WIRE } from './world/implants';
import { MOVES_WIRE } from './world/moves';
import { PODS_WIRE } from './world/pods';
import { PROPS_WIRE } from './world/props';
import { REMOTE_FIRE_WIRE } from './world/remoteFire';
import { SONAR_WIRE } from './world/sonar';
import { TARGETING_WIRE } from './world/targeting';
import { VEHICLES_WIRE } from './world/vehicles';
import { VILLAIN_PROPS_WIRE } from './world/villainProps';
import { COMMANDER_EXO_WIRE } from './world/commanderExo';
import { VILLAIN_WIRE } from './world/villain';
import { WARNINGS_WIRE } from './world/warnings';
import { TIAMAT_WIRE } from './world/tiamat';
import { TEAM_WIRE } from './team';
import { MISSION_WIRE } from './mission';
import { CROWD_WIRE } from './world/crowd';
import { ELITE_WIRE } from './world/elite';
import type { WireClass } from './pressure';

export * from './world/wire';
export * from './world/snapshot';
export type { HitClaim, StatusClaim, VehicleClaim } from './world/claims';
export type { Card, Ending, LifeState } from './team';

/** Everything that crosses the reliable `action` lane (world/context.ts `send`, world/router.ts). */
export type WorldEvent =
  | ClaimEvent      // world/claims.ts: hit, status, vhit
  | NackEvent       // world/claims.ts: nack (the host's "no" to a hit; hits.ts puts the guest's guess right)
  | HitEvent        // world/hits.ts: hitfx, kill, sever
  | FireEvent       // world/remoteFire.ts: fire
  | LoopEvent       // world/remoteFire.ts: loop
  | ProjEvent       // world/remoteFire.ts: round
  | KitEvent        // world/remoteFire.ts: held
  | ReloadEvent     // world/remoteFire.ts: reload
  | MeleeFxEvent    // world/remoteFire.ts: mfx
  | KataEvent       // world/remoteFire.ts: kata
  | HurtEvent       // world/targeting.ts: hurt, shove, ghost
  | EnemyFireEvent  // world/enemyFire.ts: ray, proj, projx, projhit, projret, efx
  | AttackEvent     // world/attacks.ts: atk, atkf, atke, say, bossfx
  | WarningEvent    // world/warnings.ts: zone, glint, laser, shock, strike, bang
  | VillainEvent    // world/villain.ts: cmd
  | BoomEvent       // world/booms.ts: boom
  | CallinsEvent    // world/callins.ts: callin, cin, cnews, mech, aadown
  | AirliftEvent    // world/airlift.ts: airlift
  | SonarEvent      // world/sonar.ts: sonar
  | ImplantEvent    // world/implants.ts: implant (tag, scramble, decoy, bulwark, blink, uplink, squadLeader)
  | ChatterEvent    // world/chatter.ts: chatter, chatcut
  | SlowEvent       // world/clock.ts: slow
  | CaptureEvent    // world/capture.ts: capture, credit
  | AwardEvent      // world/credit.ts: award
  | GunEvent        // world/guns.ts: gun
  | MoveEvent       // world/moves.ts: move
  | WhoEvent        // world/identity.ts: who
  | PodEvent        // world/pods.ts: pod
  | PropEvent       // world/props.ts: prop
  | FireSyncEvent   // world/fire.ts: fire_cells, fire_ext
  /** Guest to host: my world is up, send me what lies in the shared world (world.ts `catchUp`). */
  | { t: 'worldsync' }
  | VehiclesEvent   // world/vehicles.ts: vehicles, wreck
  | DriveablesEvent // world/driveables.ts: drv, drvx, drvf, vhijack, vhijackok
  | DogfightEvent   // world/dogfight.ts: dfstate, dfhit, dfshatter, dfbuy, dfnext, dfflare, dfrwr, dfdmg
  | FortEvent       // world/fort.ts: fort, fortstate, wallblast, wallhit, repair, repaired, fortbuy, fortsold, shell, fortsay, fortradio, gunseat
  | VillainPropsEvent | CommanderExoEvent // world/villainProps.ts: dev, devshot, snared, shutter, smoke
  | AlliesEvent     // world/allies.ts: allies, ashot, aorder, arefund
  | CrowdEvent      // world/crowd.ts: note, jam
  | EliteEvent      // world/elite.ts: egear, epose, erel, edes, emercy, efrag, eflash
  | SpotterEvent    // world/spotter.ts: spothit, spotpay
  | OvertimeAirEvent // world/overtime.ts: otair
  | OvertimeTroopsEvent // world/overtimeTroops.ts: ottroop, otgun
  | OvertimeStrikesEvent // world/overtimeStrikes.ts: otstrike
  | OvertimeBossesEvent | DuelistsEvent // world/overtimeBosses.ts: otframe, otframehit, otprovost
  | OvertimeMachinesEvent // world/overtimeMachines.ts: otmachine
  | OvertimeTankDropEvent // world/overtimeTankDrop.ts: ottankdrop, otcanopyhit
  | TeamEvent       // team.ts: life, card, team, revive, up, wave, over, restore, kit, ready, vote, sync, mark
  | MissionEvent    // mission.ts: mission, gather
  | TiamatEvent     // world/tiamat.ts: tlife, tfx, tloop, tcue, tsay, ttalk, tshot
  /** Host to guests: the host's tab went to the background (`on`) or came back. Declared, never sent or handled. */
  | { t: 'hidden'; on: boolean };

/**
 * Every event type, classed for a peer that is behind (net/pressure.ts): each module's own table, gathered. An event
 * type missing from its module's table does not compile. Built on first use, not as this file loads: the modules import
 * this file too, and their tables may not exist yet at that moment.
 */
const gather = (): { readonly [K in WorldEvent['t']]: WireClass } => ({
  ...AIRLIFT_WIRE,
  ...ALLIES_WIRE,
  ...ATTACKS_WIRE,
  ...BOOMS_WIRE,
  ...CALLINS_WIRE,
  ...CAPTURE_WIRE,
  ...CHATTER_WIRE,
  ...CLAIMS_WIRE,
  ...CLOCK_WIRE,
  ...CREDIT_WIRE,
  ...DOGFIGHT_WIRE,
  ...DRIVEABLES_WIRE,
  ...ENEMY_FIRE_WIRE,
  ...FIRE_WIRE,
  ...FORT_WIRE,
  ...GUNS_WIRE,
  ...HITS_WIRE,
  ...IDENTITY_WIRE,
  ...IMPLANT_WIRE,
  ...MOVES_WIRE,
  ...PODS_WIRE,
  ...PROPS_WIRE,
  ...REMOTE_FIRE_WIRE,
  ...SONAR_WIRE,
  ...TARGETING_WIRE,
  ...VEHICLES_WIRE,
  ...VILLAIN_PROPS_WIRE,
  ...COMMANDER_EXO_WIRE,
  ...VILLAIN_WIRE,
  ...WARNINGS_WIRE,
  ...TEAM_WIRE,
  ...OVERTIME_AIR_WIRE,
  ...OVERTIME_TROOPS_WIRE,
  ...OVERTIME_STRIKES_WIRE,
  ...OVERTIME_BOSSES_WIRE,
  ...DUELISTS_WIRE,
  ...OVERTIME_MACHINES_WIRE,
  ...OVERTIME_TANK_DROP_WIRE,
  ...MISSION_WIRE,
  ...CROWD_WIRE,
  ...ELITE_WIRE,
  ...SPOTTER_WIRE,
  ...TIAMAT_WIRE,
  worldsync: 'fact',
  hidden: 'fact',
});
let classes: ReadonlyMap<string, WireClass> | null = null;
export const eventClasses = (): ReadonlyMap<string, WireClass> => (classes ??= new Map(Object.entries(gather())));

/** May this event be left out for a peer that is behind? A type nobody declared is a fact. */
export function droppable(type: string): boolean {
  const found = eventClasses().get(type);
  return found !== undefined && found !== 'fact';
}
