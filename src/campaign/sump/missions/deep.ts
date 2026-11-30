/**
 * Campaign Mission 8 — Part 3: The Deep Lines (`sump_deep`, contract `sump_deep`, `Form 7743-R`).
 *
 * Sub-Levels 03–04. Squad thins 5 -> 3 -> 0 Bailiffs (player ends Part 3 completely alone):
 *   12. flare_line      — 80x8 m pipe gallery; intro Burners, tallow fire spill (5 -> 3), recover The Kiln
 *   13. abattoir_bridge — Suspended catwalk over boiling sumps; intro Pipe Lurkers, Howler & Hook Butcher
 *   14. tallow_blackout — Signature pitch-black horror; 8 lamps snap off, hooks hoist, Stalkers (3 -> 0), Sonar + Kiln survival
 *   15. the_cage        — Solo control booth breather; Autocannon & Lance racks, cracked Brine 48-city news monitor
 *   16. press_hall      — Boss 3: Damaged Titan on overhead rendering hook + Graft-Hounds; handoff to The Kettle
 */
import type { AllyType } from '../../../allies/data';
import type { EnemyId } from '../../../core/gameplay';
import {
  COVER_LINES,
  GATES,
  PLAYER_SPAWNS,
  STALKER_MARKS,
  SUMP_DEEP_ANCHORS,
  SUMP_DEEP_PLACES,
  SUMP_DEEP_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpDeep/plan';
import type { DoorDef, Loadout, Mark, Mission, Step, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_EXISTING_ENEMIES,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_SIGNALS,
  SUMP_VARIANTS,
  type SumpNewEnemyId,
  type SumpVariantId,
} from '../ids';
import { SUMP_REDEPLOY_LINES_BY_MAP, sumpMissionLines } from '../lines';

type DeepEnemyId =
  | (typeof SUMP_EXISTING_ENEMIES)[number]
  | SumpNewEnemyId
  | SumpVariantId;

const squadMen = (...ids: readonly DeepEnemyId[]): readonly EnemyId[] => ids as readonly EnemyId[];

const say = (
  id: string,
  opts: { wait?: boolean; now?: boolean; again?: boolean; within?: number; unless?: string | readonly string[] } = {},
): Step => ({
  do: 'say',
  line: id,
  ...opts,
});

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.deep;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const NEW = SUMP_NEW_ENEMIES;
const VAR = SUMP_VARIANTS;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as {
  readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K;
};

const FIVE_BAILIFFS: readonly AllyType[] = [
  'rifleman',
  'rifleman',
  'gunner',
  'shotgunner',
  'medic',
];

const THREE_BAILIFFS: readonly AllyType[] = [
  'rifleman',
  'gunner',
  'shotgunner',
];

const DEEP_START_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'rocket', 'sword', 'buzzsaw', 'stakegun'],
  grenades: 4,
  chip: 'sonar',
};

const DEEP_KILN_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'rocket', 'sword', 'buzzsaw', 'kiln', 'stakegun'],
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

const LAMP = A.tallowLamps;
const PERCH = A.lurkerPerches;

const LAMP_MARKS: Record<string, Mark> = Object.fromEntries(
  LAMP.map(id => [id, { at: SUMP_DEEP_ANCHORS[id].at, yaw: SUMP_DEEP_ANCHORS[id].yaw }]),
);

const PERCH_MARKS: Record<string, Mark> = Object.fromEntries(
  PERCH.map(id => [id, { at: SUMP_DEEP_ANCHORS[id].at, yaw: SUMP_DEEP_ANCHORS[id].yaw }]),
);

const MARKS: Readonly<Record<string, Mark>> = {
  // Checkpoints & squad positions
  liftStart: { at: [PLAYER_SPAWNS[0]!.x, PLAYER_SPAWNS[0]!.y, PLAYER_SPAWNS[0]!.z], yaw: PLAYER_SPAWNS[0]!.yaw },
  pilotLight: { at: SUMP_DEEP_PLACES.pilotLight.at, yaw: SUMP_DEEP_PLACES.pilotLight.yaw },
  flareBaySpawn: { at: [-4, 0, 40], yaw: Math.PI / 2 },
  flareCornerRally: { at: COVER_LINES.flareCorner.slots[0]!, yaw: COVER_LINES.flareCorner.yaw },
  bridgeStart: { at: [25, 0, 17], yaw: 0 },
  bridgeDeckLine: { at: COVER_LINES.bridgeDeck.slots[1]!, yaw: COVER_LINES.bridgeDeck.yaw },
  howlerPost: { at: SUMP_DEEP_PLACES.howlerPost.at, yaw: SUMP_DEEP_PLACES.howlerPost.yaw },
  butcherPost: { at: SUMP_DEEP_PLACES.butcherPost.at, yaw: SUMP_DEEP_PLACES.butcherPost.yaw },
  tallowStart: { at: [16, 0, -33], yaw: Math.PI / 2 },
  tallowLastLine: { at: COVER_LINES.tallowLast.slots[0]!, yaw: COVER_LINES.tallowLast.yaw },
  stalkerPack1: { at: STALKER_MARKS[1]!, yaw: -Math.PI / 2 },
  stalkerPack2: { at: STALKER_MARKS[4]!, yaw: -Math.PI / 2 },
  tallowWestSpawn: { at: [-47, 0, -33], yaw: -Math.PI / 2 },
  cageCenter: { at: [-57, 0, -33], yaw: Math.PI / 2 },
  pressDoorInside: { at: SUMP_DEEP_PLACES.pressDoorInside.at, yaw: SUMP_DEEP_PLACES.pressDoorInside.yaw },
  pressKennelNorth: { at: [-88, -4, -12], yaw: -Math.PI / 2 },
  pressKennelSouth: { at: [-64, -4, 24], yaw: 0 },
  goldLight: { at: SUMP_DEEP_PLACES.goldLight.at, yaw: SUMP_DEEP_PLACES.goldLight.yaw },

  // Canonical set-piece anchors from SUMP_ANCHORS.deep
  [A.flareEntry]: { at: SUMP_DEEP_ANCHORS[A.flareEntry].at, yaw: SUMP_DEEP_ANCHORS[A.flareEntry].yaw },
  [A.flareFireSpill]: { at: SUMP_DEEP_ANCHORS[A.flareFireSpill].at, yaw: SUMP_DEEP_ANCHORS[A.flareFireSpill].yaw },
  [A.flareCrewBody]: { at: SUMP_DEEP_ANCHORS[A.flareCrewBody].at, yaw: SUMP_DEEP_ANCHORS[A.flareCrewBody].yaw },
  [A.abattoirBridge]: { at: SUMP_DEEP_ANCHORS[A.abattoirBridge].at, yaw: SUMP_DEEP_ANCHORS[A.abattoirBridge].yaw },
  [A.tallowHoistPoint]: { at: SUMP_DEEP_ANCHORS[A.tallowHoistPoint].at, yaw: SUMP_DEEP_ANCHORS[A.tallowHoistPoint].yaw },
  [A.cageMonitor]: { at: SUMP_DEEP_ANCHORS[A.cageMonitor].at, yaw: SUMP_DEEP_ANCHORS[A.cageMonitor].yaw },
  [A.pressTitanHook]: { at: SUMP_DEEP_ANCHORS[A.pressTitanHook].at, yaw: SUMP_DEEP_ANCHORS[A.pressTitanHook].yaw },
  [A.pressExitBulkhead]: { at: SUMP_DEEP_ANCHORS[A.pressExitBulkhead].at, yaw: SUMP_DEEP_ANCHORS[A.pressExitBulkhead].yaw },

  // Weapon racks from SUMP_DEEP_RACKS
  [SUMP_RACKS.flareKiln]: { at: SUMP_DEEP_RACKS[SUMP_RACKS.flareKiln].at, yaw: SUMP_DEEP_RACKS[SUMP_RACKS.flareKiln].yaw },
  [SUMP_RACKS.cageAutocannon]: { at: SUMP_DEEP_RACKS[SUMP_RACKS.cageAutocannon].at, yaw: SUMP_DEEP_RACKS[SUMP_RACKS.cageAutocannon].yaw },
  [SUMP_RACKS.cageLance]: { at: SUMP_DEEP_RACKS[SUMP_RACKS.cageLance].at, yaw: SUMP_DEEP_RACKS[SUMP_RACKS.cageLance].yaw },

  // 8 ceiling lamps & 4 Pipe Lurker perches
  ...LAMP_MARKS,
  ...PERCH_MARKS,
};

const ZONES: Readonly<Record<string, Zone>> = {
  flareEnter: toZone(TRIGGERS.flareEnter),
  flareSpill: toZone(TRIGGERS.flareSpill),
  flareCrew: toZone(TRIGGERS.flareCrew),
  bridgeEnter: toZone(TRIGGERS.bridgeEnter),
  bridgeDeck: toZone(TRIGGERS.bridgeDeck),
  tallowEnter: toZone(TRIGGERS.tallowEnter),
  blackoutStart: toZone(TRIGGERS.blackoutStart),
  tallowEnd: toZone(TRIGGERS.tallowEnd),
  cage: toZone(TRIGGERS.cage),
  pressEnter: toZone(TRIGGERS.pressEnter),
  handoff: toZone(TRIGGERS.handoff),
};

const DOORS: Readonly<Record<string, DoorDef>> = {
  liftGate: toDoor(GATES.liftGate, 1.4),
  bridgeDoor: toDoor(GATES.bridgeDoor, 1.6),
  tallowShutter: toDoor(GATES.tallowShutter, 1.8),
  cageDoor: toDoor(GATES.cageDoor, 1.4),
  cageExit: toDoor(GATES.cageExit, 1.4),
  pressBlastDoor: toDoor(GATES.pressBlastDoor, 1.2),
  pressExit: toDoor(GATES.pressExit, 2.2),
};

export const sumpDeepMission: Mission = {
  id: SUMP_MISSIONS.deep,
  title: 'The Sump — Part 3: The Deep Lines',
  corpses: 28,
  loadout: DEEP_START_LOADOUT,
  lines: sumpMissionLines(SUMP_MAPS.deep),
  redeployLines: SUMP_REDEPLOY_LINES_BY_MAP[SUMP_MAPS.deep],
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: {},

  beats: [
    // =============================================================================================
    // Section 12: flare_line — The Flare Line (80x8 m Pipe Gallery)
    // =============================================================================================
    {
      id: S.flareLine,
      title: 'The Flare Line',
      checkpoint: { at: 'liftStart', loadout: DEEP_START_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        { do: 'door', door: 'liftGate', open: 0, seconds: 0 },
        { do: 'door', door: 'bridgeDoor', open: 0, seconds: 0 },
        { do: 'door', door: 'tallowShutter', open: 0, seconds: 0 },
        { do: 'door', door: 'cageDoor', open: 0, seconds: 0 },
        { do: 'door', door: 'cageExit', open: 0, seconds: 0 },
        { do: 'door', door: 'pressBlastDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'pressExit', open: 0, seconds: 0 },
        { do: 'roster', men: FIVE_BAILIFFS, at: A.flareEntry },
        { do: 'rack', weapon: 'kiln', at: SUMP_RACKS.flareKiln, label: 'THE KILN — FIRE IS LIGHT' },
        { do: 'drop', item: 'ammo', at: A.flareCrewBody },
        { do: 'banner', text: 'THE SUMP — PART 03', sub: 'SUB-LEVEL 03 // THE FLARE LINE' },
        { do: 'door', door: 'liftGate', open: 1, wait: true },
        { do: 'objective', id: 'clear_flare', text: 'Push down the Flare Line and recover The Kiln from the dead flare crew', at: SUMP_RACKS.flareKiln },
        { do: 'until', when: { zone: 'flareEnter' } },
        say('mission.sump.deep.radio.flare_enter'),
        say('mission.sump.deep.remainder.flare_ignite'),
        { do: 'music', state: 'hard' },
        {
          do: 'squad',
          tag: 'flare_burners',
          men: squadMen(OLD.burner, OLD.burner, OLD.burner, NEW.bloater, NEW.bloater),
          at: 'pilotLight',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.radio.flare_burners'),
        { do: 'until', when: { zone: 'flareSpill' } },
        // Ruptured tallow main cuts off 2 Bailiffs behind the roaring fire wall (5 -> 3)
        { do: 'call', name: C.flareFireSpill, arg: A.flareFireSpill },
        { do: 'roster', men: THREE_BAILIFFS, at: 'flareCornerRally' },
        say('mission.sump.deep.radio.flare_fire_wall'),
        {
          do: 'squad',
          tag: 'flare_clones',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire, NEW.cloneHaywire),
          at: 'flareBaySpawn',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.clone_haywire.flare_bark', { within: 8 }),
        { do: 'until', when: { all: [{ cleared: ['flare_burners', 'flare_clones'] }, { zone: 'flareCrew' }] } },
        say('mission.sump.deep.radio.flare_kiln', { wait: true }),
        { do: 'done', id: 'clear_flare' },
        { do: 'door', door: 'bridgeDoor', open: 1 },
        { do: 'goto', beat: S.abattoirBridge },
      ],
    },

    // =============================================================================================
    // Section 13: abattoir_bridge — Suspended Catwalk over Boiling Biomass Sumps
    // =============================================================================================
    {
      id: S.abattoirBridge,
      title: 'Abattoir Bridge',
      checkpoint: { at: 'bridgeStart', loadout: DEEP_KILN_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        { do: 'door', door: 'bridgeDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'tallowShutter', open: 0, seconds: 0 },
        { do: 'roster', men: THREE_BAILIFFS, at: 'bridgeDeckLine' },
        { do: 'banner', text: 'ABATTOIR BRIDGE', sub: 'THREE BAILIFFS REMAINING // WATCH THE PIPES OVERHEAD' },
        { do: 'objective', id: 'cross_bridge', text: 'Cross the Abattoir Bridge and drop the Hook Butcher guarding the shutter', at: A.abattoirBridge },
        { do: 'until', when: { zone: 'bridgeEnter' } },
        say('mission.sump.deep.radio.bridge_enter'),
        say('mission.sump.deep.remainder.bridge_look_up'),
        {
          do: 'squad',
          tag: 'bridge_lurkers_1',
          men: squadMen(NEW.lurker, NEW.lurker),
          at: PERCH[0],
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'bridge_lurkers_2',
          men: squadMen(NEW.lurker, NEW.lurker),
          at: PERCH[1],
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.radio.bridge_lurkers'),
        { do: 'until', when: { any: [{ zone: 'bridgeDeck' }, { cleared: 'bridge_lurkers_1' }] } },
        {
          do: 'squad',
          tag: 'bridge_howler',
          men: squadMen(NEW.howler),
          at: 'howlerPost',
          orders: 'hold',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'bridge_butcher',
          men: squadMen(NEW.butcher, OLD.husk, OLD.husk, OLD.husk),
          at: 'butcherPost',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.radio.bridge_butcher'),
        { do: 'until', when: { cleared: ['bridge_lurkers_1', 'bridge_lurkers_2', 'bridge_howler', 'bridge_butcher'] } },
        { do: 'done', id: 'cross_bridge' },
        say('mission.sump.deep.radio.bridge_clear', { wait: true }),
        { do: 'door', door: 'tallowShutter', open: 1 },
        { do: 'goto', beat: S.tallowBlackout },
      ],
    },

    // =============================================================================================
    // Section 14: tallow_blackout — The Tallow Line (Signature Pitch-Black Horror Section)
    // =============================================================================================
    {
      id: S.tallowBlackout,
      title: 'The Tallow Line — Blackout',
      checkpoint: { at: 'tallowStart', loadout: DEEP_KILN_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        { do: 'door', door: 'tallowShutter', open: 1, seconds: 0 },
        { do: 'door', door: 'cageDoor', open: 0, seconds: 0 },
        { do: 'roster', men: THREE_BAILIFFS, at: 'tallowLastLine' },
        { do: 'banner', text: 'THE TALLOW LINE', sub: 'OVERHEAD CARCASS CONVEYOR // HOLD FORMATION' },
        { do: 'objective', id: 'survive_blackout', text: 'Advance down the Tallow Line to The Cage control booth', at: 'cageCenter' },
        { do: 'until', when: { zone: 'tallowEnter' } },
        { do: 'until', when: { zone: 'blackoutStart' } },
        { do: 'music', state: 'hard' },
        say('mission.sump.deep.remainder.blackout_trigger'),
        // All 8 ceiling lamps snap off sequentially into true pitch darkness
        { do: 'call', name: C.lampSnapOff, arg: LAMP.join(',') },
        { do: 'call', name: C.setDarkness, arg: 'pitch' },
        say('mission.sump.deep.radio.blackout_lamps'),
        { do: 'wait', seconds: 2.5 },
        // Second Bailiff hoisted straight up into the ceiling hooks (3 -> 0 squad wipe)
        { do: 'call', name: C.bailiffHoistHooks, arg: A.tallowHoistPoint },
        say('mission.sump.deep.radio.blackout_hoist'),
        {
          do: 'squad',
          tag: 'tallow_stalkers_1',
          men: squadMen(OLD.stalker, OLD.stalker, OLD.stalker, OLD.stalker),
          at: 'stalkerPack1',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'tallow_lurkers_1',
          men: squadMen(NEW.lurker),
          at: PERCH[2],
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.radio.blackout_last_man', { wait: true }),
        // Final Bailiff beacon goes dark — player is now completely alone
        { do: 'roster', men: [] },
        {
          do: 'squad',
          tag: 'tallow_clones',
          men: squadMen(NEW.cloneHaywire, NEW.cloneHaywire),
          at: 'tallowWestSpawn',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.clone_haywire.blackout_bark', { within: 8 }),
        say('mission.sump.deep.remainder.blackout_alone'),
        { do: 'hint', text: 'You are alone in pitch black. Pulse your Sonar brain chip [T] and sweep The Kiln [9] to light up Stalkers before they flank you!', seconds: 9 },
        say('mission.sump.deep.council.blackout_alone_note'),
        { do: 'until', when: { any: [{ left: 2, tag: 'tallow_stalkers_1' }, { signal: SIG.blackoutSurvived }] } },
        {
          do: 'squad',
          tag: 'tallow_stalkers_2',
          men: squadMen(OLD.stalker, OLD.stalker),
          at: 'stalkerPack2',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'tallow_lurkers_2',
          men: squadMen(NEW.lurker),
          at: PERCH[3],
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'until',
          when: {
            any: [
              { signal: SIG.blackoutSurvived },
              { cleared: ['tallow_stalkers_1', 'tallow_stalkers_2', 'tallow_lurkers_1', 'tallow_lurkers_2', 'tallow_clones'] },
            ],
          },
        },
        { do: 'done', id: 'survive_blackout' },
        say('mission.sump.deep.remainder.blackout_survived', { wait: true }),
        { do: 'door', door: 'cageDoor', open: 1 },
        { do: 'until', when: { zone: 'tallowEnd' } },
        { do: 'goto', beat: S.theCage },
      ],
    },

    // =============================================================================================
    // Section 15: the_cage — The Cage (Solo Control Booth Breather)
    // =============================================================================================
    {
      id: S.theCage,
      title: 'The Cage',
      checkpoint: { at: 'cageCenter', loadout: DEEP_KILN_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'cageDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'cageExit', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'rack', weapon: 'autocannon', at: SUMP_RACKS.cageAutocannon, optional: true, label: 'AUTOCANNON' },
        { do: 'rack', weapon: 'lance', at: SUMP_RACKS.cageLance, optional: true, label: 'LANCE' },
        { do: 'drop', item: 'health', at: 'cageCenter' },
        { do: 'drop', item: 'armor', at: 'cageCenter' },
        { do: 'drop', item: 'ammo', at: 'cageCenter' },
        { do: 'banner', text: 'THE CAGE', sub: '14TH RECOVERIES WRITTEN OFF // HEAVY LOCKERS UNLOCKED' },
        { do: 'objective', id: 'arm_in_cage', text: 'Inspect the control booth, grab the Autocannon or Lance, and enter the Press Hall', at: A.cageMonitor },
        { do: 'until', when: { zone: 'cage' } },
        say('mission.sump.deep.council.cage_writeoff', { wait: true }),
        say('mission.sump.deep.radio.cage_news_loop', { wait: true }),
        say('mission.sump.deep.council.cage_dismiss', { wait: true }),
        { do: 'done', id: 'arm_in_cage' },
        { do: 'door', door: 'cageExit', open: 1 },
        { do: 'goto', beat: S.pressHall },
      ],
    },

    // =============================================================================================
    // Section 16: press_hall — The Press Hall (Boss 3: Damaged Titan)
    // =============================================================================================
    {
      id: S.pressHall,
      title: 'The Press Hall — Damaged Titan',
      checkpoint: { at: 'pressDoorInside', loadout: DEEP_KILN_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'deep' },
        { do: 'door', door: 'cageExit', open: 1, seconds: 0 },
        { do: 'door', door: 'pressBlastDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'pressExit', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'banner', text: 'THE PRESS HALL', sub: 'DAMAGED TITAN CHASSIS // HEAVY ENGAGEMENT' },
        { do: 'objective', id: 'enter_press', text: 'Enter the Press Hall', at: A.pressTitanHook },
        { do: 'until', when: { zone: 'pressEnter' } },
        { do: 'done', id: 'enter_press' },
        { do: 'door', door: 'pressBlastDoor', open: 0 },
        {
          do: 'squad',
          tag: 'press_titan',
          men: squadMen(VAR.damagedTitan),
          at: A.pressTitanHook,
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.remainder.press_drop'),
        say('mission.sump.deep.council.press_titan_brief'),
        { do: 'objective', id: 'kill_titan', text: 'Destroy the Damaged Titan and reach the golden bulkhead', at: A.pressTitanHook },
        { do: 'until', when: { any: [{ below: 0.5, tag: 'press_titan' }, { signal: SIG.titanDown }] } },
        {
          do: 'squad',
          tag: 'press_hounds_n',
          men: squadMen(NEW.hound, NEW.hound, OLD.husk, OLD.husk),
          at: 'pressKennelNorth',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'press_hounds_s',
          men: squadMen(NEW.hound, NEW.hound, OLD.husk, OLD.husk),
          at: 'pressKennelSouth',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.deep.remainder.press_hounds', { within: 8, unless: SIG.titanDown }),
        { do: 'until', when: { any: [{ signal: SIG.titanDown }, { cleared: 'press_titan' }] } },
        { do: 'sweep', tag: 'press_hounds_n' },
        { do: 'sweep', tag: 'press_hounds_s' },
        { do: 'done', id: 'kill_titan' },
        say('mission.sump.deep.remainder.press_titan_down', { wait: true }),
        { do: 'door', door: 'pressExit', open: 1, wait: true },
        { do: 'objective', id: 'enter_throat', text: 'Follow the golden light through the Press Bulkhead into Sector Zero', at: A.pressExitBulkhead },
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'done', id: 'enter_throat' },
        { do: 'place', at: 'goldLight' },
        say('mission.sump.deep.council.press_handoff', { wait: true }),
        { do: 'call', name: C.handoffToKettle },
        { do: 'finish' },
      ],
    },
  ],
};
