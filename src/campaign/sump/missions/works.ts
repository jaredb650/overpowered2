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
import type { DoorDef, Loadout, Mark, Mission, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_NEW_BOSSES,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_EXTRA_CALLS,
  SUMP_SIGNALS,
} from '../ids';
import { awaits, before, breakWave, during, reached, say, squad, sweep, up } from './script';
import { sumpMissionLines } from '../lines';

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.works;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const BOSS = SUMP_NEW_BOSSES;

const ROUTED_TO_ONE = 'mission.sump.works.council.redeploy_1';
const WARRANTY = 'mission.sump.works.council.redeploy_2';
const OFF_THE_BELT = 'mission.sump.works.remainder.redeploy_1';

const YARD_WAVES = ['yard_bloaters', 'yard_wave_1', 'yard_butcher', 'yard_cull', 'yard_flank'];
const BREACH_WAVES = ['breach_clones_1', 'breach_howler', 'breach_perch', 'breach_clones_2', 'breach_clones_3'];

const FIRST_WINCH = SIG.firstWinchDown;
const SECOND_WINCH = SIG.secondWinchDown;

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
  seals: true,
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
  galleryDoor: GATES.galleryBulkhead,
  farLanding: SUMP_WORKS_PLACES.breakFarLip,
  shaftTop: { at: SUMP_WORKS_PLACES.shaftTop.at, yaw: SUMP_WORKS_PLACES.shaftTop.yaw },
  shaftLeaperNorth: { at: LEAPER_HOLDS[2]!, yaw: Math.PI },
  shaftLeaperWest: { at: LEAPER_HOLDS[0]!, yaw: -Math.PI / 2 },

  // Canonical set-piece anchors from SUMP_ANCHORS.works
  [A.entryAirlock]: { at: SUMP_WORKS_ANCHORS[A.entryAirlock].at, yaw: SUMP_WORKS_ANCHORS[A.entryAirlock].yaw },
  [A.misprintSpawn]: { at: SUMP_WORKS_ANCHORS[A.misprintSpawn].at, yaw: SUMP_WORKS_ANCHORS[A.misprintSpawn].yaw },
  [A.vatGlassLeft]: { at: SUMP_WORKS_ANCHORS[A.vatGlassLeft].at, yaw: SUMP_WORKS_ANCHORS[A.vatGlassLeft].yaw },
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
  galleryEnter: { min: [30, -1, -26], max: [48, 6, -3] },
  galleryMid: toZone(TRIGGERS.galleryMid),
  galleryEnd: toZone(TRIGGERS.galleryEnd),
  breachEnter: toZone(TRIGGERS.breachEnter),
  breachMid: toZone(TRIGGERS.breachMid),
  shaftHead: toZone(TRIGGERS.shaftHead),
  shaftBreak: toZone(TRIGGERS.shaftBreak),
  westRamp: { min: [-84, -12, -54], max: [-68, 2, -26] },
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
  redeployLines: [ROUTED_TO_ONE, WARRANTY, OFF_THE_BELT],
  nudge: 40,
  berth: 10,
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: {},

  beats: [
    // Section 7: intake_lock — Decon Airlock & Conveyor Sorting Yard
    {
      id: S.intakeLock,
      title: 'Intake Lock & Sorting Yard',
      checkpoint: { at: 'airlockStart', loadout: WORKS_LOADOUT },
      // Nobody has met The Remainder yet.
      redeployLines: [ROUTED_TO_ONE, WARRANTY],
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
        { do: 'banner', text: 'THE SUMP — PART 02', sub: 'RECEIVING   /   HOLDFAST 7742-F   /   FREIGHT STILL MOVING' },
        say('mission.sump.works.council.intake_enter', { about: before('inYard') }),
        // As long as it takes to be told where to go.
        { do: 'wait', seconds: 4.5 },
        { do: 'door', door: 'deconInner', open: 1, wait: true },
        { do: 'objective', id: 'clear_yard', text: 'Cross the sorting belts to Receiving', at: 'yardSouth' },
        { do: 'until', when: reached('yardEnter') },
        { do: 'signal', name: 'inYard' },
        { do: 'music', state: 'hard' },
        { do: 'objective', id: 'clear_yard', text: 'Clear the sorting belts', at: 'yardNorthSpawn' },
        { do: 'hint', text: 'Shoot Bloaters in the head. Gut hits release Skitters.', seconds: 5 },
        squad('yard_bloaters', 'yardNorthSpawn', ['bloater', 'bloater']),
        squad('yard_wave_1', 'yardNorthSpawn', ['husk', 'husk', 'husk', 'husk', 'husk', 'husk']),
        say('mission.sump.works.radio.intake_bloater', { about: 'yard_bloaters' }),
        { do: 'until', when: { any: [{ zone: 'yardCross' }, { left: 2, tag: 'yard_wave_1' }] } },
        squad('yard_butcher', 'butcherDoor', ['butcher']),
        squad('yard_cull', 'butcherDoor', ['husk', 'husk', 'husk']),
        squad('yard_flank', 'yardWestSpawn', ['bloater', 'husk', 'husk', 'husk']),
        { do: 'objective', id: 'clear_yard', text: 'Break the ambush at the cross aisle', at: 'butcherDoor' },
        { do: 'hint', text: 'Dash across the hook with {dash}. Shoot off the cleaver arm.', seconds: 6 },
        say('mission.sump.works.radio.intake_butcher', { about: 'yard_butcher' }),
        say('mission.sump.works.radio.intake_crates', { about: ['yard_wave_1', 'yard_cull', 'yard_flank'] }),
        ...breakWave(YARD_WAVES),
        { do: 'done', id: 'clear_yard' },
        { do: 'music', state: 'easy' },
        { do: 'objective', id: 'receiving', text: 'Follow the voice to the Receiving shutter', at: 'hallEntry' },
        // The door does not wait for the voice: it follows the player in, and stops for the thing it was talking about.
        say('mission.sump.works.remainder.intake_first_voice', { now: true, about: before('inHall') }),
        { do: 'door', door: 'hallShutter', open: 1, wait: true },
        { do: 'done', id: 'receiving' },
        { do: 'goto', beat: S.receivingHall },
      ],
    },

    // Section 8: receiving_hall — Boss 2: Batch 7712-Ø ("The Misprint")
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
        { do: 'banner', text: 'RECEIVING HALL', sub: 'YOUR ID   /   7712     REJECT BATCH   /   7712-Ø' },
        { do: 'objective', id: 'enter_hall', text: 'Enter Receiving through the north shutter', at: A.misprintSpawn },
        say('mission.sump.works.radio.intake_clear', { about: before('inHall') }),
        say('mission.sump.works.council.misprint_detect', { about: before('inHall') }),
        { do: 'until', when: { zone: 'hallEnter' } },
        { do: 'signal', name: 'inHall' },
        { do: 'done', id: 'enter_hall' },
        { do: 'door', door: 'hallShutter', open: 0 },
        squad('misprint_boss', 'misprintFloor', [BOSS.misprint]),
        { do: 'objective', id: 'kill_misprint', text: 'Hit the Misprint. Shoot the open winch.   0/3' },
        { do: 'hint', text: 'Follow the cable up. The open shutter exposes a winch for ten seconds.', seconds: 7 },
        { do: 'wait', seconds: 2 },
        say('mission.sump.works.radio.misprint_winch_hint', { about: before(FIRST_WINCH, SIG.misprintDown) }),
        say('mission.sump.works.remainder.misprint_intro', { about: before(FIRST_WINCH, SIG.misprintDown) }),
        { do: 'until', when: { signal: SIG.misprintDown } },
        ...sweep('misprint_feed_clones', 'misprint_tether_clones'),
        { do: 'done', id: 'kill_misprint' },
        say('mission.sump.works.remainder.misprint_down', { now: true, about: before('atGlass') }),
        awaits(SIG.westRailLost, 4),
        { do: 'roster', men: SIX_BAILIFFS },
        { do: 'music', state: 'easy' },
        { do: 'door', door: 'hallExit', open: 1, wait: true },
        { do: 'goto', beat: S.vatGallery },
      ],
      cues: [
        // The nearest surviving winch opens. Its moving marker is the only reliable aim point.
        during(FIRST_WINCH, [SECOND_WINCH, SIG.misprintDown], [
          { do: 'objective', id: 'kill_misprint', text: 'Hurt the body to expose another winch.   1/3' },
          squad('misprint_feed_clones', 'feedDropA', ['clone_haywire', 'clone_haywire', 'clone_haywire']),
          say('mission.sump.works.clone_haywire.misprint_feed_bark',
            { within: 4, about: up('misprint_feed_clones', before(SIG.limbRestored, SECOND_WINCH, SIG.misprintDown)) }),
        ]),
        // Only once the hoist has really put a limb back, and only while its winch still hangs.
        during(SIG.limbRestored, [SIG.repairWinchDown, SIG.misprintDown], [
          say('mission.sump.works.radio.misprint_repair_call', { within: 9, about: before(SIG.repairWinchDown, SIG.misprintDown) }),
        ]),
        during(SECOND_WINCH, [SIG.misprintDown], [
          { do: 'objective', id: 'kill_misprint', text: 'Shoot the last open winch, then finish the body' },
          squad('misprint_tether_clones', 'feedDropB', ['clone_haywire', 'clone_haywire']),
          { do: 'drop', item: 'ammo', at: 'hallEntry' },
          // The cable of the winch that broke comes down on the two at the west rail.
          awaits(SIG.westRailLost, 6),
          { do: 'roster', men: SIX_BAILIFFS },
          { do: 'banner', text: 'WEST RAIL', sub: '14TH RECOVERIES   /   6 LIVE SIGNALS' },
          say('mission.sump.works.radio.misprint_tether_loss', { now: true, about: before(SIG.lastWinchDown, SIG.misprintDown) }),
        ]),
      ],
    },

    // Section 9: vat_gallery — Vat Observation Walkway (Quiet Horror Breather, 0 Enemies)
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
        { do: 'objective', id: 'walk_gallery', text: 'Take the east exit to the vat gallery', at: SUMP_RACKS.vatResupply },
        { do: 'until', when: reached('galleryEnter', 'galleryMid', 'galleryEnd') },
        { do: 'signal', name: 'atGlass' },
        { do: 'banner', text: 'OBSERVATION WALKWAY', sub: 'LOT 7712   /   FAILED INSPECTION   /   RETAIN FOR PARTS' },
        { do: 'objective', id: 'walk_gallery', text: 'Follow the glass past the red goggles', at: A.vatGlassLeft },
        say('mission.sump.works.radio.vat_discovery', { about: before('endOfGlass') }),
        say('mission.sump.works.council.vat_dismiss', { about: before('manifest') }),
        { do: 'until', when: reached('galleryMid', 'galleryEnd') },
        { do: 'signal', name: 'manifest' },
        { do: 'call', name: SUMP_EXTRA_CALLS.vatStatsInject },
        { do: 'objective', id: 'walk_gallery', text: 'Follow the aisle to the far bulkhead', at: 'galleryDoor' },
        { do: 'until', when: { zone: 'galleryEnd' } },
        { do: 'signal', name: 'endOfGlass' },
        // For a player who has let the PA run dry, or who stops at the cache.
        say('mission.sump.works.radio.vat_resupply', { within: 3, about: before('inWing') }),
        // A runner gets the count read out beside the cache, and never waits longer than this for it.
        awaits('countRead', 4),
        { do: 'done', id: 'walk_gallery' },
        { do: 'door', door: 'galleryBulkhead', open: 1, wait: true },
        { do: 'goto', beat: S.vatBreach },
      ],
      cues: [
        {
          when: { signal: 'manifest' },
          run: [
            say('mission.sump.works.remainder.vat_stats_kills', { wait: true, about: before('inWing') }),
            { do: 'signal', name: 'countRead' },
            say('mission.sump.works.remainder.vat_stats_limbs', { about: before('endOfGlass') }),
          ],
        },
      ],
    },

    // Section 10: vat_breach — Cracked Vat Wing & Filtration Catwalks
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
        { do: 'objective', id: 'clear_vat_wing', text: 'Enter the cracked wing and clear the first vats', at: 'breachEntry' },
        { do: 'until', when: { zone: 'breachEnter' } },
        { do: 'signal', name: 'inWing' },
        say('mission.sump.works.remainder.breach_wake', { now: true, about: before('secondRow') }),
        { do: 'call', name: SUMP_EXTRA_CALLS.breachGlass, arg: '0' },
        squad('breach_clones_1', 'breachVat1', ['clone_haywire', 'clone_haywire', 'clone_haywire', 'clone_haywire', 'bloater', 'bloater']),
        say('mission.sump.works.radio.breach_clones', { about: ['breach_clones_1', 'breach_clones_2'] }),
        { do: 'until', when: { any: [{ zone: 'breachMid' }, { left: 2, tag: 'breach_clones_1' }] } },
        { do: 'signal', name: 'secondRow' },
        { do: 'objective', id: 'clear_vat_wing', text: 'Silence the Howler above the vats', at: 'howlerPerch' },
        squad('breach_howler', 'howlerPerch', ['howler'], 'hold'),
        squad('breach_perch', 'howlerPerch', ['spitter', 'spitter'], 'hold'),
        { do: 'call', name: SUMP_EXTRA_CALLS.breachGlass, arg: '2' },
        squad('breach_clones_2', 'breachVat3', ['clone_haywire', 'clone_haywire', 'clone_haywire', 'husk', 'husk', 'husk']),
        say('mission.sump.works.radio.breach_howler', { about: 'breach_howler' }),
        say('mission.sump.works.clone_haywire.breach_bark_2', { about: 'breach_clones_2' }),
        { do: 'until', when: { any: [{ left: 2, tag: 'breach_clones_2' }, { after: 12 }] } },
        { do: 'objective', id: 'clear_vat_wing', text: 'Clear the last row to open the shaft lock', at: 'breachVat5' },
        { do: 'call', name: SUMP_EXTRA_CALLS.breachGlass, arg: '4' },
        squad('breach_clones_3', 'breachVat5', ['clone_haywire', 'clone_haywire', 'bloater', 'spitter']),
        say('mission.sump.works.clone_haywire.breach_bark_1', { about: ['breach_clones_2', 'breach_clones_3'] }),
        say('mission.sump.works.clone_haywire.breach_bark_3', { about: 'breach_clones_3' }),
        ...breakWave(BREACH_WAVES),
        { do: 'done', id: 'clear_vat_wing' },
        say('mission.sump.works.radio.breach_clear', { now: true, about: { cleared: BREACH_WAVES } }),
        { do: 'door', door: 'shaftLock', open: 1, wait: true },
        { do: 'goto', beat: S.dropShaft },
      ],
    },

    // Section 11: drop_shaft — The Drop (32 m Vertical Dark Service Shaft)
    {
      id: S.dropShaft,
      title: 'The Drop Shaft',
      checkpoint: { at: 'shaftTop', loadout: WORKS_LOADOUT },
      redeployLines: [WARRANTY, OFF_THE_BELT],
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'door', door: 'shaftLock', open: 1, seconds: 0 },
        { do: 'door', door: 'dropDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'liftDoors', open: 1, seconds: 0 },
        { do: 'roster', men: SIX_BAILIFFS, at: A.dropStairEntry },
        { do: 'rack', weapon: 'stakegun', at: SUMP_RACKS.dropStakegun, optional: true, label: 'STAKEGUN' },
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'stair' },
        { do: 'objective', id: 'descend_shaft', text: 'Enter the shaft through the west lock', at: 'shaftTop' },
        { do: 'until', when: reached('shaftHead', 'shaftBreak', 'shaftFarLip', 'handoff') },
        { do: 'banner', text: 'THE DROP', sub: 'LIGHTING OFFLINE   /   FREIGHT LIFT 32 M BELOW' },
        { do: 'objective', id: 'descend_shaft', text: 'Take the outer ramp or service stairs to the white lift', at: A.freightLift },
        squad('drop_spitter_1', A.dropSpitterPerch1, ['spitter'], 'hold'),
        squad('drop_spitter_2', A.dropSpitterPerch2, ['spitter'], 'hold'),
        squad('drop_spitter_3', A.dropSpitterPerch3, ['spitter'], 'hold'),
        squad('drop_leapers_1', 'shaftLeaperNorth', ['leaper', 'leaper', 'leaper']),
        // At the head of the stair, whose rail is open there: further down the cage hides him.
        { do: 'call', name: C.bailiffDropAbyss, arg: A.dropBailiffFall },
        awaits(SIG.millerCaught, 4),
        say('mission.sump.works.radio.drop_bailiff_fall', { now: true }),
        awaits(SIG.millerLost, 8),
        { do: 'roster', men: FIVE_BAILIFFS },
        { do: 'banner', text: 'MILLER   /   SIGNAL LOST', sub: '14TH RECOVERIES   /   5 LIVE SIGNALS' },
        say('mission.sump.works.radio.drop_leapers_spitters', { about: up('drop_leapers_1', before('halfway')) }),
        say('mission.sump.works.council.drop_lamp', { about: before('halfway') }),
        say('mission.sump.works.remainder.drop_taunt', { about: before('halfway') }),
        { do: 'until', when: { any: [reached('shaftFarLip', 'handoff'), { signal: SIG.dropShaftCleared }] } },
        { do: 'signal', name: 'halfway' },
        { do: 'objective', id: 'descend_shaft', text: 'Board the lift. Leave the Spitters above you.', at: A.freightLift },
        squad('drop_leapers_2', 'shaftLeaperWest', ['leaper', 'leaper', 'leaper']),
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'done', id: 'descend_shaft' },
        { do: 'call', name: SUMP_EXTRA_CALLS.muster },
        awaits(SIG.squadIn, 8),
        { do: 'door', door: 'liftDoors', open: 0 },
        say('mission.sump.works.radio.drop_lift_board', { wait: true, about: { signal: SIG.squadIn } }),
        ...sweep('drop_spitter_1', 'drop_spitter_2', 'drop_spitter_3', 'drop_leapers_1', 'drop_leapers_2'),
        { do: 'call', name: C.handoffToDeep },
        { do: 'finish' },
      ],
      cues: [{
        when: { all: [{ zone: 'westRamp' }, { not: { signal: 'halfway' } }] },
        run: [
          { do: 'objective', id: 'descend_shaft', text: 'Cross the gap on the west wall', at: 'farLanding' },
          { do: 'hint', text: 'Jump toward the wall, then {dash} along it. The ledge holds a Stakegun.', seconds: 7 },
          say('mission.sump.works.radio.drop_ramp_wallrun', { about: { all: [{ zone: 'westRamp' }, before('halfway', 'took:stakegun')] } }),
        ],
      }],
    },
  ],
};
