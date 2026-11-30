/**
 * Campaign Mission 8 — Part 2: The Rendering Works (`sump_works`, contract `sump_works`, `Form 7743-R`).
 *
 * Sub-Levels 01–02. Zero TIAMAT. Squad thins 8 -> 6 -> 5 Bailiffs. The Remainder speaks over the
 * plant PA as a monstrous, unrecognizable pit-voice (zero hint of ORION-0):
 *   7.  intake_lock    — Decon Airlock & Conveyor Sorting Yard; intro Vat Bloater & Hook Butcher
 *   8.  receiving_hall — Boss 2: Batch 7712-Ø ("The Misprint") on 3 crane winches (NO Commander Reissued)
 *   9.  vat_gallery    — Quiet glass-vat horror breather; live `{kills}` / `{limbs}` Remainder lines
 *   10. vat_breach     — Cracked Vat Wing & catwalks; intro Haywire Clone & Static Howler
 *   11. drop_shaft     — 32 m dark shaft (`deep`), Leapers + 3 perched Bile Spitters (NO Hive Snipers), Stakegun ledge, Freight Lift handoff
 */
import type { AllyType } from '../../../allies/data';
import type { EnemyId } from '../../../core/gameplay';
import {
  BREACH_VATS,
  COVER_LINES,
  GATES,
  LEAPER_HOLDS,
  PLAYER_SPAWNS,
  SUMP_WORKS_ANCHORS,
  SUMP_WORKS_PLACES,
  SUMP_WORKS_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpWorks/plan';
import type { DoorDef, Loadout, Mark, Mission, Step, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_EXISTING_ENEMIES,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_SIGNALS,
  type SumpNewBossId,
  type SumpNewEnemyId,
} from '../ids';
import { SUMP_REDEPLOY_LINES_BY_MAP, sumpMissionLines } from '../lines';

type WorksEnemyId =
  | (typeof SUMP_EXISTING_ENEMIES)[number]
  | SumpNewEnemyId
  | SumpNewBossId;

const squadMen = (...ids: readonly WorksEnemyId[]): readonly EnemyId[] => ids as readonly EnemyId[];

const say = (
  id: string,
  opts: { wait?: boolean; now?: boolean; again?: boolean; within?: number; unless?: string | readonly string[] } = {},
): Step => ({
  do: 'say',
  line: id,
  ...opts,
});

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.works;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const NEW = SUMP_NEW_ENEMIES;
const BOSS = SUMP_NEW_BOSSES;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as {
  readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K;
};

const EIGHT_BAILIFFS: readonly AllyType[] = [
  'rifleman',
  'rifleman',
  'rifleman',
  'gunner',
  'gunner',
  'shotgunner',
  'rocketeer',
  'medic',
];

const SIX_BAILIFFS: readonly AllyType[] = [
  'rifleman',
  'rifleman',
  'gunner',
  'shotgunner',
  'rocketeer',
  'medic',
];

const FIVE_BAILIFFS: readonly AllyType[] = [
  'rifleman',
  'rifleman',
  'gunner',
  'shotgunner',
  'medic',
];

const WORKS_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'rocket', 'sword', 'buzzsaw'],
  grenades: 4,
  chip: 'sonar',
};

const toDoor = (g: (typeof GATES)[keyof typeof GATES], seconds = 1.6): DoorDef => ({
  at: g.at,
  yaw: g.yaw,
  width: g.width,
  height: g.height,
  kind: g.kind,
  seconds,
  start: g.start,
});

const toZone = (z: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] }): Zone => ({
  min: z.min,
  max: z.max,
});

const MARKS: Readonly<Record<string, Mark>> = {
  // Checkpoints & squad positions
  airlockStart: { at: [PLAYER_SPAWNS[0]!.x, PLAYER_SPAWNS[0]!.y, PLAYER_SPAWNS[0]!.z], yaw: PLAYER_SPAWNS[0]!.yaw },
  yardSouth: { at: COVER_LINES.yardSouth.slots[3]!, yaw: COVER_LINES.yardSouth.yaw },
  yardNorthSpawn: { at: [0, 0, 28], yaw: Math.PI },
  yardWestSpawn: { at: [-24, 0, 42], yaw: -Math.PI / 2 },
  butcherDoor: { at: SUMP_WORKS_PLACES.butcherDoor.at, yaw: SUMP_WORKS_PLACES.butcherDoor.yaw },
  hallEntry: { at: [0, 0, 18], yaw: 0 },
  hallSouthLine: { at: COVER_LINES.hallSouth.slots[3]!, yaw: COVER_LINES.hallSouth.yaw },
  misprintFloor: { at: SUMP_WORKS_PLACES.misprintFloor.at, yaw: SUMP_WORKS_PLACES.misprintFloor.yaw },
  feedDropA: { at: SUMP_WORKS_PLACES.feedDropA.at, yaw: SUMP_WORKS_PLACES.feedDropA.yaw },
  feedDropB: { at: SUMP_WORKS_PLACES.feedDropB.at, yaw: SUMP_WORKS_PLACES.feedDropB.yaw },
  galleryStart: { at: [34, 0, -6], yaw: -Math.PI / 2 },
  galleryFile: { at: COVER_LINES.galleryFile.slots[0]!, yaw: COVER_LINES.galleryFile.yaw },
  breachEntry: { at: [24, 0, -58], yaw: Math.PI / 2 },
  breachEastLine: { at: COVER_LINES.breachEast.slots[0]!, yaw: COVER_LINES.breachEast.yaw },
  breachVat1: { at: BREACH_VATS[0]!.at, yaw: Math.PI / 2 },
  breachVat3: { at: BREACH_VATS[2]!.at, yaw: Math.PI / 2 },
  breachVat5: { at: BREACH_VATS[4]!.at, yaw: -Math.PI / 2 },
  howlerPerch: { at: SUMP_WORKS_PLACES.howlerPerch.at, yaw: SUMP_WORKS_PLACES.howlerPerch.yaw },
  shaftTop: { at: SUMP_WORKS_PLACES.shaftTop.at, yaw: SUMP_WORKS_PLACES.shaftTop.yaw },
  shaftLeaperNorth: { at: LEAPER_HOLDS[2]!, yaw: Math.PI },
  shaftLeaperWest: { at: LEAPER_HOLDS[0]!, yaw: -Math.PI / 2 },
  liftMuster: { at: COVER_LINES.liftMuster.slots[0]!, yaw: COVER_LINES.liftMuster.yaw },

  // Canonical set-piece anchors from SUMP_ANCHORS.works
  [A.entryAirlock]: { at: SUMP_WORKS_ANCHORS[A.entryAirlock].at, yaw: SUMP_WORKS_ANCHORS[A.entryAirlock].yaw },
  [A.winchFeed]: { at: SUMP_WORKS_ANCHORS[A.winchFeed].at, yaw: SUMP_WORKS_ANCHORS[A.winchFeed].yaw },
  [A.winchRepair]: { at: SUMP_WORKS_ANCHORS[A.winchRepair].at, yaw: SUMP_WORKS_ANCHORS[A.winchRepair].yaw },
  [A.winchTether]: { at: SUMP_WORKS_ANCHORS[A.winchTether].at, yaw: SUMP_WORKS_ANCHORS[A.winchTether].yaw },
  [A.misprintSpawn]: { at: SUMP_WORKS_ANCHORS[A.misprintSpawn].at, yaw: SUMP_WORKS_ANCHORS[A.misprintSpawn].yaw },
  [A.vatGlassLeft]: { at: SUMP_WORKS_ANCHORS[A.vatGlassLeft].at, yaw: SUMP_WORKS_ANCHORS[A.vatGlassLeft].yaw },
  [A.vatGlassRight]: { at: SUMP_WORKS_ANCHORS[A.vatGlassRight].at, yaw: SUMP_WORKS_ANCHORS[A.vatGlassRight].yaw },
  [A.dropRampBreak]: { at: SUMP_WORKS_ANCHORS[A.dropRampBreak].at, yaw: SUMP_WORKS_ANCHORS[A.dropRampBreak].yaw },
  [A.dropStairEntry]: { at: SUMP_WORKS_ANCHORS[A.dropStairEntry].at, yaw: SUMP_WORKS_ANCHORS[A.dropStairEntry].yaw },
  [A.dropBailiffFall]: { at: SUMP_WORKS_ANCHORS[A.dropBailiffFall].at, yaw: SUMP_WORKS_ANCHORS[A.dropBailiffFall].yaw },
  [A.dropSpitterPerch1]: { at: SUMP_WORKS_ANCHORS[A.dropSpitterPerch1].at, yaw: SUMP_WORKS_ANCHORS[A.dropSpitterPerch1].yaw },
  [A.dropSpitterPerch2]: { at: SUMP_WORKS_ANCHORS[A.dropSpitterPerch2].at, yaw: SUMP_WORKS_ANCHORS[A.dropSpitterPerch2].yaw },
  [A.dropSpitterPerch3]: { at: SUMP_WORKS_ANCHORS[A.dropSpitterPerch3].at, yaw: SUMP_WORKS_ANCHORS[A.dropSpitterPerch3].yaw },
  [A.freightLift]: { at: SUMP_WORKS_ANCHORS[A.freightLift].at, yaw: SUMP_WORKS_ANCHORS[A.freightLift].yaw },

  // Weapon & resupply racks from SUMP_WORKS_RACKS
  [SUMP_RACKS.vatResupply]: { at: SUMP_WORKS_RACKS[SUMP_RACKS.vatResupply].at, yaw: SUMP_WORKS_RACKS[SUMP_RACKS.vatResupply].yaw },
  [SUMP_RACKS.dropStakegun]: { at: SUMP_WORKS_RACKS[SUMP_RACKS.dropStakegun].at, yaw: SUMP_WORKS_RACKS[SUMP_RACKS.dropStakegun].yaw },
};

const ZONES: Readonly<Record<string, Zone>> = {
  yardEnter: toZone(TRIGGERS.yardEnter),
  yardCross: toZone(TRIGGERS.yardCross),
  hallEnter: toZone(TRIGGERS.hallEnter),
  galleryEnter: toZone(TRIGGERS.galleryEnter),
  galleryMid: toZone(TRIGGERS.galleryMid),
  galleryEnd: toZone(TRIGGERS.galleryEnd),
  breachEnter: toZone(TRIGGERS.breachEnter),
  breachMid: toZone(TRIGGERS.breachMid),
  shaftHead: toZone(TRIGGERS.shaftHead),
  shaftBreak: toZone(TRIGGERS.shaftBreak),
  shaftFarLip: toZone(TRIGGERS.shaftFarLip),
  handoff: toZone(TRIGGERS.handoff),
};

const DOORS: Readonly<Record<string, DoorDef>> = {
  deconOuter: toDoor(GATES.deconOuter, 1.8),
  deconInner: toDoor(GATES.deconInner, 1.4),
  hallShutter: toDoor(GATES.hallShutter, 1.8),
  hallExit: toDoor(GATES.hallExit, 1.6),
  galleryBulkhead: toDoor(GATES.galleryBulkhead, 1.8),
  shaftLock: toDoor(GATES.shaftLock, 1.6),
  dropDoor: toDoor(GATES.dropDoor, 1.2),
  liftDoors: toDoor(GATES.liftDoors, 2.0),
};

export const sumpWorksMission: Mission = {
  id: SUMP_MISSIONS.works,
  title: 'The Sump — Part 2: The Rendering Works',
  corpses: 32,
  loadout: WORKS_LOADOUT,
  lines: sumpMissionLines(SUMP_MAPS.works),
  redeployLines: SUMP_REDEPLOY_LINES_BY_MAP[SUMP_MAPS.works],
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: {},

  beats: [
    // =============================================================================================
    // Section 7: intake_lock — Decon Airlock & Conveyor Sorting Yard
    // =============================================================================================
    {
      id: S.intakeLock,
      title: 'Intake Lock & Sorting Yard',
      checkpoint: { at: 'airlockStart', loadout: WORKS_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 6, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'deconOuter', open: 0, seconds: 0 },
        { do: 'door', door: 'deconInner', open: 0, seconds: 0 },
        { do: 'door', door: 'hallShutter', open: 0, seconds: 0 },
        { do: 'door', door: 'hallExit', open: 0, seconds: 0 },
        { do: 'door', door: 'galleryBulkhead', open: 0, seconds: 0 },
        { do: 'door', door: 'shaftLock', open: 0, seconds: 0 },
        { do: 'door', door: 'dropDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'liftDoors', open: 1, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: A.entryAirlock },
        { do: 'banner', text: 'THE SUMP — PART 02', sub: 'SUB-LEVEL 01 // THE RENDERING WORKS' },
        say('mission.sump.works.council.intake_enter'),
        { do: 'door', door: 'deconInner', open: 1, wait: true },
        { do: 'objective', id: 'clear_yard', text: 'Clear the Conveyor Sorting Yard and breach the Receiving Hall', at: 'yardSouth' },
        { do: 'until', when: { zone: 'yardEnter' } },
        { do: 'music', state: 'hard' },
        say('mission.sump.works.radio.intake_crates'),
        {
          do: 'squad',
          tag: 'yard_wave_1',
          men: squadMen(NEW.bloater, NEW.bloater, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk),
          at: 'yardNorthSpawn',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.radio.intake_bloater', { within: 8 }),
        { do: 'until', when: { any: [{ zone: 'yardCross' }, { left: 4, tag: 'yard_wave_1' }] } },
        {
          do: 'squad',
          tag: 'yard_butcher',
          men: squadMen(NEW.butcher, OLD.husk, OLD.husk, OLD.husk),
          at: 'butcherDoor',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'yard_flank',
          men: squadMen(NEW.bloater, OLD.husk, OLD.husk, OLD.husk),
          at: 'yardWestSpawn',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.radio.intake_butcher', { within: 8 }),
        { do: 'until', when: { cleared: ['yard_wave_1', 'yard_butcher', 'yard_flank'] } },
        { do: 'done', id: 'clear_yard' },
        say('mission.sump.works.remainder.intake_first_voice', { wait: true }),
        say('mission.sump.works.radio.intake_clear'),
        { do: 'door', door: 'hallShutter', open: 1 },
        { do: 'goto', beat: S.receivingHall },
      ],
    },

    // =============================================================================================
    // Section 8: receiving_hall — Boss 2: Batch 7712-Ø ("The Misprint")
    // =============================================================================================
    {
      id: S.receivingHall,
      title: 'Receiving Hall — The Misprint',
      checkpoint: { at: 'hallEntry', loadout: WORKS_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'hallShutter', open: 1, seconds: 0 },
        { do: 'door', door: 'hallExit', open: 0, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'hallSouthLine' },
        { do: 'drop', item: 'ammo', at: 'hallSouthLine' },
        { do: 'drop', item: 'armor', at: 'hallSouthLine' },
        { do: 'banner', text: 'RECEIVING HALL', sub: 'BATCH 7712-ZERO // THE MISPRINT' },
        { do: 'objective', id: 'enter_hall', text: 'Enter the Receiving Hall', at: A.misprintSpawn },
        { do: 'until', when: { zone: 'hallEnter' } },
        { do: 'done', id: 'enter_hall' },
        { do: 'door', door: 'hallShutter', open: 0 },
        {
          do: 'squad',
          tag: 'misprint_boss',
          men: squadMen(BOSS.misprint),
          at: 'misprintFloor',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.council.misprint_detect'),
        say('mission.sump.works.remainder.misprint_intro'),
        say('mission.sump.works.radio.misprint_winch_hint'),
        { do: 'objective', id: 'kill_misprint', text: 'Destroy all three crane winches (FEED, REPAIR, TETHER) and decommission The Misprint', at: A.winchFeed },
        { do: 'until', when: { any: [{ below: 0.72, tag: 'misprint_boss' }, { signal: SIG.misprintDown }] } },
        {
          do: 'squad',
          tag: 'misprint_feed_clones',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire, NEW.cloneHaywire),
          at: 'feedDropA',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.clone_haywire.misprint_feed_bark', { within: 8, unless: SIG.misprintDown }),
        { do: 'objective', id: 'cut_repair', text: 'Break the REPAIR crane winch on the north wall', at: A.winchRepair },
        { do: 'until', when: { any: [{ below: 0.42, tag: 'misprint_boss' }, { signal: SIG.misprintDown }] } },
        say('mission.sump.works.radio.misprint_repair_call', { within: 8, unless: SIG.misprintDown }),
        {
          do: 'squad',
          tag: 'misprint_tether_clones',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire),
          at: 'feedDropB',
          orders: 'hunt',
          ensure: true,
        },
        // Squad thins 8 -> 6 Bailiffs during the TETHER winch slam phase
        { do: 'roster', men: SIX_BAILIFFS },
        say('mission.sump.works.radio.misprint_tether_loss', { within: 8, unless: SIG.misprintDown }),
        { do: 'objective', id: 'cut_tether', text: 'Sever the TETHER winch on the east wall and finish The Misprint', at: A.winchTether },
        { do: 'until', when: { any: [{ signal: SIG.misprintDown }, { cleared: 'misprint_boss' }] } },
        { do: 'sweep', tag: 'misprint_feed_clones' },
        { do: 'sweep', tag: 'misprint_tether_clones' },
        { do: 'done', id: 'kill_misprint' },
        { do: 'done', id: 'cut_repair' },
        { do: 'done', id: 'cut_tether' },
        say('mission.sump.works.remainder.misprint_down', { wait: true }),
        say('mission.sump.works.council.misprint_cleared'),
        { do: 'door', door: 'hallExit', open: 1 },
        { do: 'goto', beat: S.vatGallery },
      ],
    },

    // =============================================================================================
    // Section 9: vat_gallery — Vat Observation Walkway (Quiet Horror Breather, 0 Enemies)
    // =============================================================================================
    {
      id: S.vatGallery,
      title: 'Vat Observation Walkway',
      checkpoint: { at: 'galleryStart', loadout: WORKS_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 6, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'hallExit', open: 1, seconds: 0 },
        { do: 'door', door: 'galleryBulkhead', open: 0, seconds: 0 },
        { do: 'roster', men: SIX_BAILIFFS, at: 'galleryFile' },
        { do: 'drop', item: 'health', at: SUMP_RACKS.vatResupply },
        { do: 'drop', item: 'armor', at: SUMP_RACKS.vatResupply },
        { do: 'drop', item: 'ammo', at: SUMP_RACKS.vatResupply },
        { do: 'banner', text: 'VAT OBSERVATION WALKWAY', sub: 'MANUFACTURING VARIANCE // ZERO HOSTILES' },
        { do: 'objective', id: 'walk_gallery', text: 'Pass through the Vat Observation Walkway to the Resupply Cache', at: A.vatGlassLeft },
        { do: 'until', when: { zone: 'galleryEnter' } },
        say('mission.sump.works.radio.vat_discovery'),
        say('mission.sump.works.council.vat_dismiss'),
        { do: 'until', when: { zone: 'galleryMid' } },
        // Live kill & severed-limb totals interpolated from op2.sump.chain on HUD dialogue box
        say('mission.sump.works.remainder.vat_stats_kills', { wait: true }),
        { do: 'objective', id: 'reach_resupply', text: 'Resupply and approach the Cracked Vat Wing bulkhead', at: A.vatGlassRight },
        say('mission.sump.works.remainder.vat_stats_limbs', { wait: true }),
        { do: 'until', when: { zone: 'galleryEnd' } },
        say('mission.sump.works.radio.vat_resupply', { wait: true }),
        { do: 'done', id: 'walk_gallery' },
        { do: 'done', id: 'reach_resupply' },
        { do: 'door', door: 'galleryBulkhead', open: 1 },
        { do: 'goto', beat: S.vatBreach },
      ],
    },

    // =============================================================================================
    // Section 10: vat_breach — Cracked Vat Wing & Filtration Catwalks
    // =============================================================================================
    {
      id: S.vatBreach,
      title: 'Cracked Vat Wing',
      checkpoint: { at: 'breachEntry', loadout: WORKS_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'galleryBulkhead', open: 1, seconds: 0 },
        { do: 'door', door: 'shaftLock', open: 0, seconds: 0 },
        { do: 'roster', men: SIX_BAILIFFS, at: 'breachEastLine' },
        { do: 'banner', text: 'CRACKED VAT WING', sub: 'CONTAINMENT FAILURE // REJECT BATCH ACTIVE' },
        { do: 'objective', id: 'clear_vat_wing', text: 'Clear the Cracked Vat Wing and reach the Drop Shaft lock', at: 'howlerPerch' },
        { do: 'until', when: { zone: 'breachEnter' } },
        say('mission.sump.works.remainder.breach_wake'),
        {
          do: 'squad',
          tag: 'breach_clones_1',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire, NEW.cloneHaywire, NEW.cloneHaywire, NEW.bloater, NEW.bloater),
          at: 'breachVat1',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.clone_haywire.breach_bark_1', { within: 8 }),
        say('mission.sump.works.radio.breach_clones', { within: 8 }),
        { do: 'until', when: { any: [{ zone: 'breachMid' }, { left: 2, tag: 'breach_clones_1' }] } },
        {
          do: 'squad',
          tag: 'breach_howler',
          men: squadMen(NEW.howler, NEW.spitter, NEW.spitter),
          at: 'howlerPerch',
          orders: 'hold',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'breach_clones_2',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire, NEW.cloneHaywire, OLD.husk, OLD.husk, OLD.husk),
          at: 'breachVat3',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.clone_haywire.breach_bark_2', { within: 8 }),
        say('mission.sump.works.radio.breach_howler', { within: 8 }),
        { do: 'until', when: { left: 2, tag: 'breach_clones_2' } },
        {
          do: 'squad',
          tag: 'breach_clones_3',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire, NEW.bloater, NEW.spitter),
          at: 'breachVat5',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.clone_haywire.breach_bark_3', { within: 8 }),
        { do: 'until', when: { cleared: ['breach_clones_1', 'breach_howler', 'breach_clones_2', 'breach_clones_3'] } },
        { do: 'done', id: 'clear_vat_wing' },
        say('mission.sump.works.radio.breach_clear', { wait: true }),
        { do: 'door', door: 'shaftLock', open: 1 },
        { do: 'goto', beat: S.dropShaft },
      ],
    },

    // =============================================================================================
    // Section 11: drop_shaft — The Drop (32 m Vertical Dark Service Shaft)
    // =============================================================================================
    {
      id: S.dropShaft,
      title: 'The Drop Shaft',
      checkpoint: { at: 'shaftTop', loadout: WORKS_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'door', door: 'shaftLock', open: 1, seconds: 0 },
        { do: 'door', door: 'dropDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'liftDoors', open: 1, seconds: 0 },
        { do: 'roster', men: SIX_BAILIFFS, at: A.dropStairEntry },
        { do: 'rack', weapon: 'stakegun', at: SUMP_RACKS.dropStakegun, optional: true, label: 'STAKEGUN' },
        { do: 'banner', text: 'THE DROP', sub: 'SUB-LEVEL 02 SERVICE SHAFT // 32M DESCENT' },
        { do: 'objective', id: 'descend_shaft', text: 'Descend 32 m down the Drop Shaft to the Freight Lift', at: A.freightLift },
        { do: 'until', when: { zone: 'shaftHead' } },
        // Deep darkness engages helmet lamp automatically
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        say('mission.sump.works.council.drop_lamp'),
        say('mission.sump.works.remainder.drop_taunt'),
        // 3 perched Bile Spitters on far ledges (NO Hive Snipers, NO Commander Reissued)
        { do: 'squad', tag: 'drop_spitter_1', men: squadMen(NEW.spitter), at: A.dropSpitterPerch1, orders: 'hold', ensure: true },
        { do: 'squad', tag: 'drop_spitter_2', men: squadMen(NEW.spitter), at: A.dropSpitterPerch2, orders: 'hold', ensure: true },
        { do: 'squad', tag: 'drop_spitter_3', men: squadMen(NEW.spitter), at: A.dropSpitterPerch3, orders: 'hold', ensure: true },
        {
          do: 'squad',
          tag: 'drop_leapers_1',
          men: squadMen(OLD.leaper, OLD.leaper, OLD.leaper),
          at: 'shaftLeaperNorth',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.works.radio.drop_leapers_spitters'),
        { do: 'until', when: { zone: 'shaftBreak' } },
        say('mission.sump.works.radio.drop_ramp_wallrun'),
        { do: 'hint', text: 'Main ramp is sheared off — dash & wall-run across the west chute wall! Grab the Stakegun on the mid-wall ledge.', seconds: 8 },
        { do: 'objective', id: 'cross_break', text: 'Wall-run past the sheared ramp and descend to the Freight Lift', at: A.dropRampBreak },
        { do: 'until', when: { zone: 'shaftFarLip' } },
        { do: 'done', id: 'cross_break' },
        // Leaper drags 6th Bailiff over the stair rail into the abyss (6 -> 5 Bailiffs)
        { do: 'call', name: C.bailiffDropAbyss, arg: A.dropBailiffFall },
        { do: 'roster', men: FIVE_BAILIFFS, at: 'liftMuster' },
        say('mission.sump.works.radio.drop_bailiff_fall'),
        {
          do: 'squad',
          tag: 'drop_leapers_2',
          men: squadMen(OLD.leaper, OLD.leaper, OLD.leaper),
          at: 'shaftLeaperWest',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'until',
          when: {
            any: [
              { signal: SIG.dropShaftCleared },
              {
                all: [
                  { zone: 'handoff' },
                  { cleared: ['drop_spitter_1', 'drop_spitter_2', 'drop_spitter_3', 'drop_leapers_1', 'drop_leapers_2'] },
                ],
              },
            ],
          },
        },
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'done', id: 'descend_shaft' },
        { do: 'door', door: 'liftDoors', open: 0, wait: true },
        say('mission.sump.works.radio.drop_lift_board', { wait: true }),
        say('mission.sump.works.council.drop_attenuation', { wait: true }),
        { do: 'call', name: C.handoffToDeep },
        { do: 'finish' },
      ],
    },
  ],
};
