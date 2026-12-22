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
import type { DoorDef, Loadout, Mark, Mission, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_EXTRA_CALLS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_SIGNALS,
  SUMP_VARIANTS,
} from '../ids';
import { DEFAULT_LAMP_SNAP_CADENCE } from '../depthDark';
import { awaits, before, breakWave, reached, say, squad, sweep, up } from './script';
import { SUMP_REDEPLOY_LINES_BY_MAP, sumpMissionLines } from '../lines';

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.deep;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const VAR = SUMP_VARIANTS;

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
  seals: true,
});

const toZone = (z: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] }): Zone => ({
  min: z.min,
  max: z.max,
});

const BLACKOUT_PACKS = ['tallow_stalkers_1', 'tallow_lurkers_1', 'tallow_clones', 'tallow_stalkers_2', 'tallow_lurkers_2'];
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
  titanDrop: { at: SUMP_DEEP_PLACES.titanDrop.at, yaw: SUMP_DEEP_PLACES.titanDrop.yaw },
  pressKennelNorth: { at: [-88, -4, -12], yaw: -Math.PI / 2 },
  pressKennelSouth: { at: [-64, -4, 24], yaw: 0 },

  // Canonical set-piece anchors from SUMP_ANCHORS.deep
  [A.flareEntry]: { at: SUMP_DEEP_ANCHORS[A.flareEntry].at, yaw: SUMP_DEEP_ANCHORS[A.flareEntry].yaw },
  [A.flareFireSpill]: { at: SUMP_DEEP_ANCHORS[A.flareFireSpill].at, yaw: SUMP_DEEP_ANCHORS[A.flareFireSpill].yaw },
  [A.flareCrewBody]: { at: SUMP_DEEP_ANCHORS[A.flareCrewBody].at, yaw: SUMP_DEEP_ANCHORS[A.flareCrewBody].yaw },
  [A.abattoirBridge]: { at: SUMP_DEEP_ANCHORS[A.abattoirBridge].at, yaw: SUMP_DEEP_ANCHORS[A.abattoirBridge].yaw },
  [A.tallowHoistPoint]: { at: SUMP_DEEP_ANCHORS[A.tallowHoistPoint].at, yaw: SUMP_DEEP_ANCHORS[A.tallowHoistPoint].yaw },
  [A.cageMonitor]: { at: SUMP_DEEP_ANCHORS[A.cageMonitor].at, yaw: SUMP_DEEP_ANCHORS[A.cageMonitor].yaw },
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
  flareEnter: { min: [-60, -1, 31], max: [-24, 6, 47] },
  flareSpill: toZone(TRIGGERS.flareSpill),
  flareCrew: toZone(TRIGGERS.flareCrew),
  bridgeEnter: toZone(TRIGGERS.bridgeEnter),
  bridgeDeck: toZone(TRIGGERS.bridgeDeck),
  // Both deck boxes end a metre short of the shutter. A dash can finish here during the Lurker delay.
  northShutter: { min: [22, -1, GATES.tallowShutter.at[2] - 0.5], max: [28, 9, -20] },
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
  nudge: 40,
  berth: 10,
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: {},

  beats: [
    // Section 12: flare_line — The Flare Line (80x8 m Pipe Gallery)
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
        say('mission.sump.deep.radio.flare_enter'),
        { do: 'wait', seconds: 3 },
        { do: 'door', door: 'liftGate', open: 1, wait: true },
        { do: 'objective', id: 'clear_flare', text: 'Find the flare crew at the end of the pipe gallery', at: SUMP_RACKS.flareKiln },
        { do: 'until', when: reached('flareEnter', 'flareSpill', 'flareCrew') },
        { do: 'music', state: 'hard' },
        // Two men bring up the rear from here, for the fire to cut off.
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'rear' },
        squad('flare_burners', 'pilotLight', ['burner', 'burner', 'burner']),
        squad('flare_bloaters', 'pilotLight', ['bloater', 'bloater']),
        say('mission.sump.deep.radio.flare_burners', { about: 'flare_burners' }),
        say('mission.sump.deep.remainder.flare_ignite', { about: before('spill') }),
        { do: 'until', when: reached('flareSpill', 'flareCrew') },
        { do: 'signal', name: 'spill' },
        // Ruptured tallow main cuts off 2 Bailiffs behind the roaring fire wall (5 -> 3)
        { do: 'call', name: C.flareFireSpill, arg: A.flareFireSpill },
        say('mission.sump.deep.radio.flare_fire_wall', { now: true }),
        { do: 'banner', text: 'MAIN RUPTURE', sub: '14TH RECOVERIES   /   TWO CUT OFF BEHIND THE FIRE' },
        { do: 'objective', id: 'clear_flare', text: 'Burst the Burners’ back tanks and reach the Kiln', at: SUMP_RACKS.flareKiln },
        squad('flare_clones', 'flareBaySpawn', ['clone_haywire', 'clone_haywire', 'clone_haywire']),
        // The rupture cuts the radio off, and with it a warning a runner has not had yet.
        say('mission.sump.deep.radio.flare_burners', { about: 'flare_burners' }),
        say('mission.sump.deep.clone_haywire.flare_bark', { about: 'flare_clones' }),
        say('mission.sump.deep.radio.flare_kiln', { about: before('took:kiln', 'crewClear') }),
        { do: 'until', when: { any: [{ zone: 'flareCrew' }, { signal: 'took:kiln' }] } },
        { do: 'objective', id: 'clear_flare', text: 'Clear the bend to open the bridge door', at: 'pilotLight' },
        ...breakWave(['flare_burners', 'flare_bloaters', 'flare_clones'], 18),
        // A fast player may have gone straight around the bend, out of pickup range.
        { do: 'signal', name: 'crewClear' },
        { do: 'done', id: 'clear_flare' },
        { do: 'door', door: 'bridgeDoor', open: 1, wait: true },
        // The next man to speak says how many are left, so the two behind the fire are settled first.
        awaits(SIG.fireLost, 14),
        { do: 'roster', men: THREE_BAILIFFS },
        say('mission.sump.deep.radio.bridge_enter', { about: before('dropped') }),
        { do: 'goto', beat: S.abattoirBridge },
      ],
      cues: [{
        when: { signal: SIG.fireLost },
        run: [
          { do: 'roster', men: THREE_BAILIFFS },
          { do: 'banner', text: '14TH RECOVERIES', sub: '3 LIVE SIGNALS' },
        ],
      }, {
        when: { all: [{ signal: 'crewClear' }, { not: { signal: 'took:kiln' } }] },
        run: [
          { do: 'give', weapon: 'kiln' },
          { do: 'hint', text: 'Flare crew salvage   /   Kiln issued. Save fuel for the dark.', seconds: 5 },
        ],
      }],
    },

    // Section 13: abattoir_bridge — Suspended Catwalk over Boiling Biomass Sumps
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
        { do: 'banner', text: 'ABATTOIR BRIDGE', sub: 'LOAD LIMIT   /   FOUR PERSONS INCLUDING CONTRACTOR' },
        { do: 'objective', id: 'cross_bridge', text: 'Cross to the middle deck above the boil', at: A.abattoirBridge },
        { do: 'until', when: reached('bridgeEnter', 'bridgeDeck', 'northShutter') },
        say('mission.sump.deep.remainder.bridge_look_up', { about: before('dropped') }),
        // They drop as he says "look up", sooner on somebody already at the far shutter.
        { do: 'until', when: { any: [
          { all: [{ after: 3 }, { zone: 'northShutter' }] }, { all: [{ after: 7 }, { zone: 'bridgeDeck' }] }, { after: 12 },
        ] } },
        { do: 'signal', name: 'dropped' },
        squad('bridge_lurkers_1', PERCH[0], ['lurker', 'lurker']),
        squad('bridge_lurkers_2', PERCH[1], ['lurker', 'lurker']),
        say('mission.sump.deep.radio.bridge_lurkers', { about: ['bridge_lurkers_1', 'bridge_lurkers_2'] }),
        { do: 'until', when: { any: [{ zone: 'northShutter' }, { cleared: 'bridge_lurkers_1' }, { after: 8 }] } },
        { do: 'objective', id: 'cross_bridge', text: 'Kill the Howler on the east deck', at: 'howlerPost' },
        squad('bridge_howler', 'howlerPost', ['howler'], 'hold'),
        squad('bridge_butcher', 'butcherPost', ['butcher']),
        squad('bridge_guard', 'butcherPost', ['husk', 'husk', 'husk', 'husk']),
        say('mission.sump.deep.radio.bridge_butcher', { about: 'bridge_howler' }),
        { do: 'until', when: { cleared: 'bridge_howler' } },
        { do: 'objective', id: 'cross_bridge', text: 'Kill the Hook Butcher at the north shutter', at: 'butcherPost' },
        { do: 'until', when: { cleared: 'bridge_butcher' } },
        ...breakWave(['bridge_guard', 'bridge_lurkers_1', 'bridge_lurkers_2'], 10),
        { do: 'done', id: 'cross_bridge' },
        say('mission.sump.deep.radio.bridge_clear', { now: true }),
        { do: 'door', door: 'tallowShutter', open: 1, wait: true },
        { do: 'goto', beat: S.tallowBlackout },
      ],
    },

    // Section 14: tallow_blackout — The Tallow Line (Signature Pitch-Black Horror Section)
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
        { do: 'objective', id: 'survive_blackout', text: 'Follow the hooks west to the control booth', at: 'cageCenter' },
        { do: 'until', when: reached('tallowEnter', 'blackoutStart', 'tallowEnd') },
        { do: 'banner', text: 'THE TALLOW LINE', sub: '8 LAMPS   /   3 BAILIFFS   /   1 CONTRACTOR' },
        say('mission.sump.deep.remainder.blackout_trigger', { now: true, again: true, wait: true }),
        { do: 'until', when: reached('blackoutStart', 'tallowEnd') },
        { do: 'door', door: 'tallowShutter', open: 0 },
        { do: 'call', name: C.lampSnapOff, arg: LAMP.join(',') },
        say('mission.sump.deep.radio.blackout_lamps', { now: true, again: true }),
        { do: 'objective', id: 'survive_blackout', text: 'Survive the blackout until the booth unlocks' },
        { do: 'hint', text: 'Pulse the Sonar brain chip with {sonar}. Sweep the hanging bodies with short Kiln bursts.', seconds: 9 },
        // Let the breakers travel the length of the rail before losing the last pool of light.
        { do: 'wait', seconds: LAMP.length * DEFAULT_LAMP_SNAP_CADENCE },
        { do: 'call', name: C.setDarkness, arg: 'pitch' },
        { do: 'music', state: 'hard' },
        squad('tallow_stalkers_1', 'stalkerPack1', ['stalker', 'stalker', 'stalker', 'stalker']),
        { do: 'wait', seconds: 2.7 },
        // One man at a time. Each line waits for the thing it is about, and each count for the body.
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'snuff' },
        awaits(SIG.beaconOneLost, 3.5),
        say('mission.sump.deep.radio.blackout_hoist', { now: true, again: true }),
        { do: 'wait', seconds: 2.1 },
        { do: 'call', name: C.bailiffHoistHooks, arg: A.tallowHoistPoint },
        squad('tallow_lurkers_1', PERCH[2], ['lurker']),
        { do: 'wait', seconds: 4.3 },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'stand' },
        say('mission.sump.deep.radio.blackout_last_man', { now: true, again: true, about: before('alone') }),
        // As long as he gets to talk.
        { do: 'wait', seconds: 3.5 },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'last' },
        awaits(SIG.lastBeaconLost, 4),
        { do: 'roster', men: [] },
        { do: 'banner', text: '14TH RECOVERIES', sub: '0 LIVE SIGNALS   /   1 CONTRACTOR' },
        squad('tallow_clones', 'tallowWestSpawn', ['clone_haywire', 'clone_haywire']),
        say('mission.sump.deep.clone_haywire.blackout_bark', { about: up('tallow_clones', before('boothOpen')) }),
        say('mission.sump.deep.remainder.blackout_alone', { about: before('boothOpen') }),
        { do: 'signal', name: 'alone' },
        // The last pair only joins once two are down. Holding out also wins if one is lost in the pipes.
        { do: 'until', when: { any: [{ signal: SIG.blackoutSurvived }, { signal: 'lineClear' }, { after: 32 }] } },
        { do: 'signal', name: 'boothOpen' },
        { do: 'music', state: 'easy' },
        { do: 'objective', id: 'survive_blackout', text: 'Get through the lit door at the end of the line', at: 'cageCenter' },
        say('mission.sump.deep.remainder.blackout_survived', { now: true, about: before('inCage') }),
        { do: 'door', door: 'cageDoor', open: 1 },
        { do: 'until', when: { zone: 'cage' } },
        { do: 'signal', name: 'inCage' },
        { do: 'done', id: 'survive_blackout' },
        ...sweep(...BLACKOUT_PACKS),
        { do: 'goto', beat: S.theCage },
      ],
      cues: [
        {
          when: { all: [{ signal: 'alone' }, { left: 2, tag: 'tallow_stalkers_1' }, { not: { signal: 'boothOpen' } }] },
          run: [
            squad('tallow_stalkers_2', 'stalkerPack2', ['stalker', 'stalker']),
            squad('tallow_lurkers_2', PERCH[3], ['lurker']),
            { do: 'until', when: { cleared: BLACKOUT_PACKS } },
            { do: 'signal', name: 'lineClear' },
          ],
        },
        {
          when: { signal: 'alone' },
          run: [
            { do: 'wait', seconds: 15 },
            say('mission.sump.deep.council.blackout_alone_note', { about: before('boothOpen') }),
          ],
        },
      ],
    },

    // Section 15: the_cage — The Cage (Solo Control Booth Breather)
    {
      id: S.theCage,
      title: 'The Cage',
      checkpoint: { at: 'cageCenter', loadout: DEEP_KILN_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'cageDoor', open: 0, seconds: 0.7 },
        { do: 'door', door: 'cageExit', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'rack', weapon: 'autocannon', at: SUMP_RACKS.cageAutocannon, optional: true, label: 'AUTOCANNON' },
        { do: 'rack', weapon: 'lance', at: SUMP_RACKS.cageLance, optional: true, label: 'LANCE' },
        { do: 'drop', item: 'health', at: 'cageCenter' },
        { do: 'drop', item: 'armor', at: 'cageCenter' },
        { do: 'drop', item: 'ammo', at: 'cageCenter' },
        { do: 'banner', text: 'THE CAGE', sub: '14TH RECOVERIES WRITTEN OFF // HEAVY LOCKERS UNLOCKED' },
        { do: 'objective', id: 'arm_in_cage', text: 'Raid the heavy lockers', at: SUMP_RACKS.cageAutocannon },
        // Telling somebody to take a gun is over once they have one.
        say('mission.sump.deep.council.cage_writeoff', { about: before('took:lance', 'took:autocannon') }),
        { do: 'until', when: { any: [{ signal: 'took:lance' }, { signal: 'took:autocannon' }, { after: 12 }] } },
        { do: 'objective', id: 'arm_in_cage', text: 'Hear the news out while the door unlocks', at: A.cageMonitor },
        { do: 'banner', text: 'BRINE LOCAL NEWS', sub: 'LIVE   /   48 SIMULTANEOUS SIGHTINGS' },
        say('mission.sump.deep.radio.cage_news_loop', { now: true, about: before('inPress') }),
        // The way out opens over the end of it.
        { do: 'wait', seconds: 5 },
        { do: 'done', id: 'arm_in_cage' },
        { do: 'door', door: 'cageExit', open: 1, wait: true },
        { do: 'goto', beat: S.pressHall },
      ],
    },

    // Section 16: press_hall — The Press Hall (Boss 3: Damaged Titan)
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
        { do: 'objective', id: 'enter_press', text: 'Enter the Press Hall', at: 'titanDrop' },
        say('mission.sump.deep.council.cage_dismiss', { about: before('inPress') }),
        { do: 'until', when: { zone: 'pressEnter' } },
        { do: 'signal', name: 'inPress' },
        { do: 'done', id: 'enter_press' },
        { do: 'door', door: 'pressBlastDoor', open: 0 },
        { do: 'banner', text: 'THE PRESS HALL', sub: 'SALVAGE HOLD   /   ONE FRAME EXEMPT FROM RENDERING' },
        { do: 'drop', item: 'ammo', at: 'pressDoorInside' },
        squad('press_titan', 'titanDrop', [VAR.damagedTitan]),
        say('mission.sump.deep.council.press_titan_brief', { now: true, about: before(SIG.titanDown) }),
        say('mission.sump.deep.remainder.press_drop', { about: before('hounds', SIG.titanDown) }),
        { do: 'objective', id: 'kill_titan', text: 'Shoot the glowing chest reactor as the Titan vents' },
        { do: 'hint', text: 'Dodge the beam. The reactor takes extra damage during the sweep and recovery.', seconds: 6 },
        { do: 'until', when: { signal: SIG.titanDown } },
        ...sweep('press_hounds_n', 'press_hounds_s'),
        { do: 'done', id: 'kill_titan' },
        { do: 'music', state: 'easy' },
        { do: 'signal', name: 'down' },
        { do: 'door', door: 'pressExit', open: 1 },
        { do: 'objective', id: 'enter_throat', text: 'Follow the gold through the west bulkhead', at: A.pressExitBulkhead },
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'done', id: 'enter_throat' },
        awaits('goldSaid', 5),
        { do: 'call', name: C.handoffToKettle },
        { do: 'finish' },
      ],
      cues: [{
        when: { all: [{ below: 0.5, tag: 'press_titan' }, { not: { signal: SIG.titanDown } }] },
        run: [
          { do: 'signal', name: 'hounds' },
          squad('press_hounds_n', 'pressKennelNorth', ['hound', 'hound', 'husk', 'husk']),
          squad('press_hounds_s', 'pressKennelSouth', ['hound', 'hound', 'husk', 'husk']),
          { do: 'hint', text: 'Hounds on both sides. Stay off the floor during the sweep.', seconds: 5 },
          say('mission.sump.deep.remainder.press_hounds', { about: before(SIG.titanDown) }),
        ],
      }, {
        // Said on the walk out, and the lift down waits a few seconds for the end of it.
        when: { signal: 'down' },
        run: [say('mission.sump.deep.remainder.press_titan_down', { now: true, wait: true }), { do: 'signal', name: 'goldSaid' }],
      }],
    },
  ],
};
