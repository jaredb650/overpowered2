/**
 * Campaign Mission 8 — Part 1: The Rim (`sump_rim`, contract `sump`, `Form 7743-R`).
 *
 * Surface war on the lip of Tallow Rendering Works:
 *   1. briefing       — Aerial flyover of Tallow Basin, Council terms & TIAMAT orbital standby
 *   2. flyin          — Packmule door-gun orbit over Line One, mowing down ground husk waves pressing the 14th
 *   3. line           — Downed Packmule wreck (tear-off TROMMEL), solo reinforcement reaction, massive Line One horde
 *   4. spoil          — The Spoil slag heaps with two friendly gun trucks, drain Skitters, Hounds, Bile Spitters & Rocket rack
 *   5. lip_juggernaut — Dual Juggernaut breach, TIAMAT orbital drop rip on Juggernaut #2, passive watch solo duel vs Juggernaut #1
 *   6. haul_ramp      — Haul Ramp descent, Council 400-credit amortization ruling, Blast Gate handoff
 */
import type { AllyType } from '../../../allies/data';
import {
  COVER_LINES,
  FLYIN_WAYPOINTS,
  GATES,
  PLAYER_SPAWNS,
  rampY,
  SPITTER_PERCHES,
  SUMP_RIM_ANCHORS,
  SUMP_RIM_PLACES,
  SUMP_RIM_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpRim/plan';
import type { Cutscene, DoorDef, Loadout, Mark, Mission, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_EXTRA_CALLS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_SIGNALS,
} from '../ids';
import { awaits, before, breakWave, reached, say, squad, sweep, up } from './script';
import { sumpMissionLines } from '../lines';

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.rim;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;

const FRESH_PRINT = 'mission.sump.rim.tiamat.redeploy_2';
const ISSUED_ON_LINE_ONE = 'mission.sump.rim.council.redeploy_1';
const PUSH_THAT_RAMP = 'mission.sump.rim.tiamat.redeploy_1';

const LINE_WAVES = ['line_wave_1', 'line_bombers', 'line_wave_1_w', 'line_wave_1_e', 'line_spitters', 'line_wave_2', 'line_wave_2_e'];
const SPOIL_WAVES = ['spoil_skitters', 'spoil_horde_1', 'spoil_spitters', 'spoil_hounds_w', 'spoil_hounds_e', 'spoil_flank_w', 'spoil_flank_e', 'spoil_berm'];

const husks = (count: number) => Array.from({ length: count }, () => 'husk' as const);
const flyby = (index: number) => ({ signal: 'ride:' + FLYIN_MARK_IDS[index] });

const EIGHT_BAILIFFS: readonly AllyType[] = ['rifleman', 'rifleman', 'rifleman', 'gunner', 'gunner', 'shotgunner', 'rocketeer', 'medic'];

const RIM_START_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'sword'],
  grenades: 4,
  chip: 'sonar',
};

const RIM_SPOIL_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'sword', 'buzzsaw'],
  grenades: 4,
  chip: 'sonar',
};

const RIM_LIP_LOADOUT: Loadout = {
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

const FLYIN_MARK_IDS = FLYIN_WAYPOINTS.map((_, idx) => `${A.flyinWaypoints}_${idx}`);
const FLYIN_MARKS: Record<string, Mark> = Object.fromEntries(
  FLYIN_WAYPOINTS.map((at, idx) => [FLYIN_MARK_IDS[idx]!, { at }]),
);

const MARKS: Readonly<Record<string, Mark>> = {
  // Player & checkpoint spawns
  playerPad: { at: [PLAYER_SPAWNS[0]!.x, PLAYER_SPAWNS[0]!.y, PLAYER_SPAWNS[0]!.z], yaw: PLAYER_SPAWNS[0]!.yaw },
  lineCenter: { at: COVER_LINES.lineParapet.slots[3]!, yaw: COVER_LINES.lineParapet.yaw },
  spoilSouthLine: { at: COVER_LINES.spoilSouth.slots[3]!, yaw: COVER_LINES.spoilSouth.yaw },
  spoilMidLine: { at: COVER_LINES.spoilMid.slots[3]!, yaw: COVER_LINES.spoilMid.yaw },
  lipRally: { at: COVER_LINES.lip.slots[3]!, yaw: COVER_LINES.lip.yaw },
  rampHead: { at: SUMP_RIM_PLACES.rampHead.at, yaw: SUMP_RIM_PLACES.rampHead.yaw },
  gateApronMuster: { at: COVER_LINES.gateMuster.slots[0]!, yaw: COVER_LINES.gateMuster.yaw },
  gateLock: { at: SUMP_RIM_PLACES.gateLock.at, yaw: SUMP_RIM_PLACES.gateLock.yaw },
  sallyEastGate: { at: GATES.sallyEast.at, yaw: GATES.sallyEast.yaw },
  spoilCutGate: { at: GATES.spoilCut.at, yaw: GATES.spoilCut.yaw },

  // Canonical set-piece anchors from SUMP_ANCHORS.rim
  [A.tiamatEastAnchor]: { at: SUMP_RIM_ANCHORS[A.tiamatEastAnchor].at, yaw: SUMP_RIM_ANCHORS[A.tiamatEastAnchor].yaw },
  [A.tiamatEastSurge1]: { at: SUMP_RIM_ANCHORS[A.tiamatEastSurge1].at, yaw: SUMP_RIM_ANCHORS[A.tiamatEastSurge1].yaw },
  [A.tiamatEastSurge2]: { at: SUMP_RIM_ANCHORS[A.tiamatEastSurge2].at, yaw: SUMP_RIM_ANCHORS[A.tiamatEastSurge2].yaw },
  [A.tiamatLeapTarget]: { at: SUMP_RIM_ANCHORS[A.tiamatLeapTarget].at, yaw: SUMP_RIM_ANCHORS[A.tiamatLeapTarget].yaw },
  [A.juggSpawn1]: { at: SUMP_RIM_ANCHORS[A.juggSpawn1].at, yaw: SUMP_RIM_ANCHORS[A.juggSpawn1].yaw },
  [A.juggSpawn2]: { at: SUMP_RIM_ANCHORS[A.juggSpawn2].at, yaw: SUMP_RIM_ANCHORS[A.juggSpawn2].yaw },
  [A.docketMid]: { at: SUMP_RIM_ANCHORS[A.docketMid].at, yaw: SUMP_RIM_ANCHORS[A.docketMid].yaw },
  [A.drainGrating]: { at: SUMP_RIM_ANCHORS[A.drainGrating].at, yaw: SUMP_RIM_ANCHORS[A.drainGrating].yaw },
  [A.burntDocket]: { at: SUMP_RIM_ANCHORS[A.burntDocket].at, yaw: SUMP_RIM_ANCHORS[A.burntDocket].yaw },
  [A.blastGate]: { at: SUMP_RIM_ANCHORS[A.blastGate].at, yaw: SUMP_RIM_ANCHORS[A.blastGate].yaw },

  // Weapon racks from SUMP_RIM_RACKS
  [SUMP_RACKS.lineHeavy]: { at: SUMP_RIM_RACKS[SUMP_RACKS.lineHeavy].at, yaw: SUMP_RIM_RACKS[SUMP_RACKS.lineHeavy].yaw },
  [SUMP_RACKS.spoilRocket]: { at: SUMP_RIM_RACKS[SUMP_RACKS.spoilRocket].at, yaw: SUMP_RIM_RACKS[SUMP_RACKS.spoilRocket].yaw },

  // Tactical spawn / set-piece marks derived from plan geometry
  lineSurgeCenter: { at: [-14, 0, 44], yaw: Math.PI },
  lineSurgeWest: { at: [-40, 0, 44], yaw: Math.PI },
  lineSurgeEast: { at: [8, 0, 44], yaw: Math.PI },
  spoilCenterSurge: { at: [-14, 0, 36], yaw: Math.PI },
  spitterPerch1: { at: SPITTER_PERCHES[0]!.at, yaw: SPITTER_PERCHES[0]!.yaw },
  spitterPerch2: { at: SPITTER_PERCHES[1]!.at, yaw: SPITTER_PERCHES[1]!.yaw },
  spitterPerch3: { at: SPITTER_PERCHES[2]!.at, yaw: SPITTER_PERCHES[2]!.yaw },
  spoilHoundsWest: { at: [-52, 0, 34], yaw: -Math.PI / 2 },
  spoilHoundsEast: { at: [19, 0, 32], yaw: Math.PI / 2 },
  lipJugg1: { at: [-8, 0, 5], yaw: Math.PI },
  lipJugg2: { at: [4, 0, 7], yaw: Math.PI },
  lipRampHusks: { at: [4, rampY(4), -8], yaw: 0 },
  tiamatRampOverlook: { at: SUMP_RIM_PLACES.tiamatRampOverlook.at, yaw: SUMP_RIM_PLACES.tiamatRampOverlook.yaw },
  rampLowerHusks: { at: [-48, rampY(-48), -8], yaw: -Math.PI / 2 },

  // Packmule door-gun route waypoints
  ...FLYIN_MARKS,
};

const ZONES: Readonly<Record<string, Zone>> = {
  lineEnter: toZone(TRIGGERS.lineEnter),
  spoilEnter: toZone(TRIGGERS.spoilEnter),
  spoilMid: toZone(TRIGGERS.spoilMid),
  spoilBerm: { min: [TRIGGERS.spoilBerm.min[0], -1, 20], max: TRIGGERS.spoilBerm.max },
  lipEnter: toZone(TRIGGERS.lipEnter),
  rampEnter: toZone(TRIGGERS.rampEnter),
  rampLanding: toZone(TRIGGERS.rampLanding),
  gateApron: toZone(TRIGGERS.gateApron),
  handoff: toZone(TRIGGERS.handoff),
};

const DOORS: Readonly<Record<string, DoorDef>> = {
  sallyEast: toDoor(GATES.sallyEast, 1.4),
  sallyWest: toDoor(GATES.sallyWest, 1.4),
  spoilCut: toDoor(GATES.spoilCut, 2.0),
  aditDoor: toDoor(GATES.aditDoor, 1.0),
  rampBoom: toDoor(GATES.rampBoom, 1.2),
  blastGate: toDoor(GATES.blastGate, 2.4),
};

const CUTSCENES: Readonly<Record<string, Cutscene>> = {
  rimBriefing: {
    shots: [
      {
        from: [-92, 44, 124],
        to: [-46, 34, 62],
        lookFrom: [-14, 4, 24],
        lookTo: [-14, -10, -28],
        seconds: 10,
        fov: 50,
        fadeIn: 0.7,
        caption: 'THE SUMP   /   PART 01   /   FORM 7743-R   /   TALLOW BASIN',
      },
      {
        from: [-34, 16, -24], via: [-22, 6, -34], to: [-2, -6, -25],
        lookFrom: [-16, -24, -40], lookTo: [-16, -28, -40],
        seconds: 10, fov: 48,
        caption: 'INBOUND   /   HOLDFAST 7742-F   /   TREAT AS INERT',
      },
      {
        from: [-44, 12, 56],
        to: [-31, 6.8, 47],
        lookFrom: [-36, 8, 39.5],
        lookTo: [-36, 9, 39.5],
        seconds: 8,
        fov: 48,
        caption: 'LINE ONE & THE SPOIL // 14TH RECOVERIES HOLDING THE PERIMETER',
      },
      {
        from: [-24, 6, 57], to: [-5, 4, 53],
        lookFrom: [-14, 1.5, 44], lookTo: [-14, 1.6, 44],
        seconds: 10, fov: 55,
        caption: '14TH RECOVERIES   /   REQUESTED ONE PLATOON   /   APPROVED ONE UNIT',
      },
      {
        from: [55, 18, -8], to: [41, 43, -35],
        lookFrom: [78, 13, -33], lookTo: [84, 48, -36],
        seconds: 12, fov: 52,
        caption: 'TIAMAT   /   STANDBY   /   OPEN CHANNEL',
      },
      {
        from: [-48, 26, 134],
        to: [-14, 14, 122],
        lookFrom: [-14, 2, 108],
        lookTo: [-14, 0, 62],
        seconds: 9,
        fov: 52,
        fadeOut: 0.5,
        caption: 'DISPATCH CONFIRMED   /   CONTRACTOR 7712   /   400 CR',
      },
    ],
  },
};

export const sumpRimMission: Mission = {
  id: SUMP_MISSIONS.rim,
  title: 'The Sump — Part 1: The Rim',
  corpses: 64,
  maxHostile: 64,
  loadout: RIM_START_LOADOUT,
  lines: sumpMissionLines(SUMP_MAPS.rim),
  // Each section adds the ones that name a place it is really in.
  redeployLines: [FRESH_PRINT],
  nudge: 40,
  berth: 10,
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {
    [A.flyinWaypoints]: FLYIN_MARK_IDS,
  },
  cutscenes: CUTSCENES,

  beats: [
    // Section 1: briefing — Aerial Flyover of Tallow Basin
    {
      id: S.briefing,
      title: 'Briefing — Tallow Basin',
      checkpoint: { at: 'playerPad', loadout: RIM_START_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge1}` },
        { do: 'door', door: 'sallyEast', open: 0, seconds: 0 },
        { do: 'door', door: 'sallyWest', open: 0, seconds: 0 },
        { do: 'door', door: 'spoilCut', open: 0, seconds: 0 },
        { do: 'door', door: 'aditDoor', open: 0, seconds: 0 },
        { do: 'door', door: 'rampBoom', open: 0, seconds: 0 },
        { do: 'door', door: 'blastGate', open: 0, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'lineCenter' },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'trench' },
        say('mission.sump.rim.council.brief_form'),
        say('mission.sump.rim.council.brief_assign'),
        say('mission.sump.rim.tiamat.brief_interrupt'),
        say('mission.sump.rim.council.brief_terms'),
        { do: 'cutscene', id: 'rimBriefing' },
        { do: 'goto', beat: S.flyin },
      ],
      cues: [{
        when: { after: 21 },
        run: [squad('brief_contact', 'lineSurgeCenter', [...husks(10), 'bomber', 'bomber'])],
      }],
    },

    // Section 2: flyin — Packmule Door-Gun Orbit Over Line One (Endless Ground Husk Waves, No Drones)
    {
      id: S.flyin,
      title: 'Packmule Fly-In',
      checkpoint: { at: 'playerPad', loadout: RIM_START_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge1}` },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'lineCenter' },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'trench' },
        { do: 'banner', text: 'PACKMULE INSERTION', sub: 'RAKE THE HUSK HORDE PRESSING LINE ONE' },
        { do: 'objective', id: 'flyin_sweep', text: 'Rake the slope ahead of the trench until touchdown', at: 'lineSurgeCenter' },
        say('mission.sump.rim.radio.flyin_start'),
        squad('flyin_horde_1', 'lineSurgeCenter', [...husks(14)]),
        squad('flyin_horde_1w', 'lineSurgeWest', [...husks(10)]),
        { do: 'ride', seat: 'doorGunner', route: A.flyinWaypoints },
        { do: 'done', id: 'flyin_sweep' },
        { do: 'place', at: 'playerPad' },
        { do: 'goto', beat: S.line },
      ],
      cues: [
        {
          when: flyby(1),
          run: [
            squad('flyin_horde_2', 'lineSurgeEast', [...husks(10), 'bomber', 'bomber']),
            say('mission.sump.rim.tiamat.flyin_debut', { within: 8, about: before('landing') }),
          ],
        },
        {
          when: flyby(3),
          run: [
            squad('flyin_horde_3', 'lineSurgeCenter', [...husks(12)]),
          ],
        },
        {
          when: flyby(5),
          run: [
            squad('flyin_horde_4', 'lineSurgeWest', [...husks(10), 'bomber', 'bomber']),
          ],
        },
        {
          when: flyby(7),
          run: [
            squad('flyin_horde_5', 'lineSurgeEast', [...husks(12)]),
          ],
        },
        // The last leg down to the pad: said while the skids are still coming down.
        { when: flyby(8), run: [{ do: 'signal', name: 'landing' }, say('mission.sump.rim.radio.flyin_touchdown', { now: true })] },
      ],
    },

    // Section 3: line — Downed Packmule TROMMEL Tear-Off & Line One Horde Defense
    {
      id: S.line,
      title: 'Line One',
      checkpoint: { at: 'playerPad', loadout: RIM_START_LOADOUT },
      redeployLines: [ISSUED_ON_LINE_ONE, FRESH_PRINT],
      start: [
        { do: 'callins', held: false },
        { do: 'threat', level: 6, grade: 'regular' },
        { do: 'music', state: 'hard' },
        ...sweep('brief_contact', 'flyin_horde_1', 'flyin_horde_1w', 'flyin_horde_2', 'flyin_horde_3', 'flyin_horde_4', 'flyin_horde_5'),
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge1}` },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'lineCenter' },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'trench' },
        { do: 'rack', weapon: 'buzzsaw', at: SUMP_RACKS.lineHeavy, label: 'TEAR OFF TROMMEL' },
        { do: 'drop', item: 'ammo', at: A.docketMid },
        { do: 'banner', text: 'LINE ONE', sub: '14TH RECOVERIES TRENCH // TEAR THE TROMMEL OFF THE WRECK' },
        { do: 'objective', id: 'reach_line', text: 'Join the 14th at the trench beyond the wreck', at: 'lineCenter' },
        say('mission.sump.rim.radio.line_welcome', { about: before('atLine') }),
        { do: 'until', when: reached('lineEnter', 'spoilEnter') },
        { do: 'signal', name: 'atLine' },
        { do: 'call', name: SUMP_EXTRA_CALLS.bailiffStage, arg: 'join' },
        { do: 'done', id: 'reach_line' },
        { do: 'objective', id: 'hold_line', text: 'Hold the trench. Shoot the Bombers’ fuel tanks.', at: 'lineSurgeCenter' },
        squad('line_bombers', 'lineSurgeCenter', ['bomber', 'bomber', 'bomber']),
        squad('line_wave_1', 'lineSurgeCenter', [...husks(11)]),
        squad('line_wave_1_w', 'lineSurgeWest', [...husks(8), 'bomber', 'bomber']),
        squad('line_wave_1_e', 'lineSurgeEast', [...husks(6), 'bomber', 'bomber']),
        say('mission.sump.rim.radio.line_bombers', { about: 'line_bombers' }),
        { do: 'until', when: { any: [{ left: 8, tag: 'line_wave_1' }, { after: 14 }] } },
        { do: 'objective', id: 'hold_line', text: 'Break the second wave. Spitters on the high slag.', at: 'spitterPerch1' },
        { do: 'hint', text: 'Burst the Spitters’ green sacs over the horde.', seconds: 6 },
        squad('line_spitters', 'spitterPerch1', ['spitter', 'spitter', 'spitter', 'spitter'], 'hold'),
        squad('line_wave_2', 'lineSurgeWest', [...husks(12), 'bomber', 'bomber', 'hound', 'hound']),
        squad('line_wave_2_e', 'lineSurgeEast', [...husks(11), 'bomber', 'bomber', 'spitter']),
        say('mission.sump.rim.ledger.line_spitters', { about: 'line_spitters' }),
        ...breakWave(LINE_WAVES),
        { do: 'done', id: 'hold_line' },
        say('mission.sump.rim.ledger.line_clear', { now: true, about: { cleared: LINE_WAVES } }),
        { do: 'door', door: 'sallyEast', open: 1 },
        { do: 'door', door: 'sallyWest', open: 1, wait: true },
        { do: 'goto', beat: S.spoil },
      ],
      cues: [
        {
          when: { signal: 'took:buzzsaw' },
          run: [
            // The Bombers' tanks matter more than who tore what off what.
            say('mission.sump.rim.tiamat.line_east_brag', { within: 6, about: { any: [before('atLine'), { cleared: 'line_bombers' }] } }),
            { do: 'hint', text: 'PACKMULE SALVAGE   /   TROMMEL   /   Return intact for deposit', seconds: 5 },
          ],
        },
      ],
    },

    // Section 4: spoil — The Spoil (Friendly Gun Trucks, Slag Heaps, Skitters, Hounds & Spitters)
    {
      id: S.spoil,
      title: 'The Spoil',
      checkpoint: { at: 'lineCenter', loadout: RIM_SPOIL_LOADOUT },
      redeployLines: [ISSUED_ON_LINE_ONE, FRESH_PRINT],
      start: [
        { do: 'callins', held: false },
        { do: 'threat', level: 6, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge2}` },
        { do: 'door', door: 'sallyEast', open: 1, seconds: 0 },
        { do: 'door', door: 'sallyWest', open: 1, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'spoilSouthLine' },
        { do: 'rack', weapon: 'rocket', at: SUMP_RACKS.spoilRocket, label: 'ROCKET LAUNCHER' },
        { do: 'drop', item: 'armor', at: A.burntDocket },
        { do: 'banner', text: 'THE SPOIL', sub: 'ADVANCE THROUGH THE SLAG HEAPS WITH TALLY ONE & TALLY TWO' },
        { do: 'objective', id: 'enter_spoil', text: 'Follow either gun truck through the sally gates', at: 'sallyEastGate' },
        { do: 'until', when: reached('spoilEnter', 'spoilMid', 'spoilBerm', 'lipEnter') },
        { do: 'done', id: 'enter_spoil' },
        { do: 'signal', name: 'inSpoil' },
        { do: 'objective', id: 'clear_spoil', text: 'Cover Tally Two at the west drain', at: A.drainGrating },
        squad('spoil_horde_1', 'spoilCenterSurge', [...husks(10), 'bomber', 'bomber']),
        squad('spoil_spitters', 'spitterPerch2', ['spitter', 'spitter', 'spitter'], 'hold'),
        { do: 'until', when: { any: [reached('spoilMid', 'spoilBerm'), { cleared: ['spoil_skitters', 'spoil_horde_1'] }] } },
        { do: 'objective', id: 'clear_spoil', text: 'Drive the Hounds off both flanks', at: 'spoilMidLine' },
        { do: 'hint', text: 'Take the high slag or switch to buckshot.', seconds: 5 },
        squad('spoil_hounds_w', 'spoilHoundsWest', ['hound', 'hound', 'hound', 'hound', 'hound']),
        squad('spoil_hounds_e', 'spoilHoundsEast', ['hound', 'hound', 'hound', 'hound', 'hound']),
        squad('spoil_flank_w', 'spoilHoundsWest', [...husks(9), 'bomber', 'bomber']),
        squad('spoil_flank_e', 'spoilHoundsEast', [...husks(9), 'bomber', 'bomber']),
        say('mission.sump.rim.radio.spoil_hounds', { about: ['spoil_hounds_w', 'spoil_hounds_e'] }),
        // She hears the TROMMEL only from a player who has it: `ammo` is true of a gun in hand, whatever is left in it.
        say('mission.sump.rim.tiamat.spoil_wreck_flip', { within: 10, about: { all: [{ ammo: 'buzzsaw', under: Infinity }, before('atBerm')] } }),
        { do: 'until', when: { any: [{ zone: 'spoilBerm' }, { cleared: ['spoil_hounds_w', 'spoil_hounds_e'] }] } },
        { do: 'signal', name: 'atBerm' },
        { do: 'objective', id: 'clear_spoil', text: 'Clear the berm. Rockets on the burnt truck.', at: 'spitterPerch3' },
        squad('spoil_berm', 'spitterPerch3', ['spitter', 'spitter', 'spitter', ...husks(11), 'bomber', 'bomber', 'bomber', 'bomber']),
        say('mission.sump.rim.radio.spoil_rocket', { about: up('spoil_berm', before('took:rocket')) }),
        ...breakWave(SPOIL_WAVES),
        { do: 'done', id: 'clear_spoil' },
        say('mission.sump.rim.ledger.spoil_strike_2', { now: true }),
        { do: 'door', door: 'spoilCut', open: 1, wait: true },
        { do: 'goto', beat: S.lipJuggernaut },
      ],
      cues: [{
        // The grate goes under Tally Two, so it waits for the truck, and a player ahead of the truck is not told about it.
        when: { signal: 'inSpoil' },
        run: [
          { do: 'until', when: { any: [{ signal: SIG.truckAtDrain }, { zone: 'spoilBerm' }, { after: 12 }] } },
          squad('spoil_skitters', A.drainGrating, [...Array.from({ length: 12 }, () => 'skitter' as const), ...husks(4)]),
          say('mission.sump.rim.radio.spoil_skitters', { within: 6, about: up('spoil_skitters', { signal: SIG.truckAtDrain }) }),
        ],
      }],
    },

    // Section 5: lip_juggernaut — The Lip (TIAMAT Orbital Drop Rip & Solo Watch Standoff)
    {
      id: S.lipJuggernaut,
      title: 'The Lip',
      checkpoint: { at: 'spoilMidLine', loadout: RIM_LIP_LOADOUT },
      start: [
        { do: 'callins', held: false },
        { do: 'threat', level: 7, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge2}` },
        { do: 'door', door: 'spoilCut', open: 1, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'lipRally' },
        { do: 'drop', item: 'ammo', at: 'lipRally' },
        { do: 'drop', item: 'health', at: 'lipRally' },
        { do: 'banner', text: 'THE LIP', sub: 'HAUL RAMP HEAD // DUAL JUGGERNAUT BREACH' },
        { do: 'objective', id: 'push_lip', text: 'Push through the open Berm Cut onto The Lip', at: 'spoilCutGate' },
        { do: 'until', when: { zone: 'lipEnter' } },
        { do: 'done', id: 'push_lip' },
        { do: 'door', door: 'aditDoor', open: 1 },
        { do: 'objective', id: 'kill_jugg_1', text: 'Hold the Lip. Keep both heavies off the trucks.' },
        { do: 'hint', text: 'Jump the amber rings. Dash out of the red lane. Fire when the drills vent white.', seconds: 8 },
        squad('lip_jugg_1', 'lipJugg1', ['juggernaut']),
        squad('lip_jugg_2', 'lipJugg2', ['juggernaut']),
        squad('lip_escort', 'lipRampHusks', [...husks(8), 'bomber', 'bomber', 'hound', 'hound']),
        squad('lip_escort_2', A.juggSpawn1, [...husks(8), 'bomber', 'hound']),
        say('mission.sump.rim.radio.lip_juggs', { now: true }),
        { do: 'wait', seconds: 2.6 },
        // TIAMAT drops from orbit onto Juggernaut #2, rips it in half, then steps back to watch you solo Juggernaut #1
        say('mission.sump.rim.tiamat.lip_leap', { now: true }),
        { do: 'call', name: C.tiamatLeapRipJugg, arg: `${A.tiamatLeapTarget},${A.juggSpawn2}` },
        { do: 'until', when: { any: [{ signal: SIG.tiamatRipDone }, { after: 8 }] } },
        { do: 'sweep', tag: 'lip_jugg_2' },
        say('mission.sump.rim.tiamat.lip_rip_done'),
        { do: 'call', name: C.tiamatReturnEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge2}` },
        say('mission.sump.rim.ledger.lip_jugg_1', { unless: 'duelOver' }),
        { do: 'objective', id: 'kill_jugg_1', text: 'Kill the Borer. Bait a charge into a wall.' },
        { do: 'until', when: { cleared: 'lip_jugg_1' } },
        { do: 'signal', name: 'duelOver' },
        { do: 'done', id: 'kill_jugg_1' },
        { do: 'door', door: 'rampBoom', open: 1, wait: true },
        say('mission.sump.rim.radio.lip_clear', { now: true }),
        { do: 'goto', beat: S.haulRamp },
      ],
    },

    // Section 6: haul_ramp — Haul Ramp to Blast Gate (Breather & TIAMAT Split)
    {
      id: S.haulRamp,
      title: 'Haul Ramp',
      checkpoint: { at: 'rampHead', loadout: RIM_LIP_LOADOUT },
      redeployLines: [PUSH_THAT_RAMP, FRESH_PRINT],
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatReturnEastRim, arg: `tiamatRampOverlook,${A.tiamatEastAnchor}` },
        { do: 'door', door: 'rampBoom', open: 1, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'rampHead' },
        { do: 'banner', text: 'HAUL RAMP', sub: 'DESCEND TO THE BLAST GATE — SUB-LEVEL 01' },
        { do: 'objective', id: 'descend_ramp', text: 'Rally at the ramp past the east boom', at: 'rampHead' },
        { do: 'until', when: reached('rampEnter', 'rampLanding', 'gateApron', 'handoff') },
        ...sweep('lip_escort', 'lip_escort_2'),
        { do: 'objective', id: 'descend_ramp', text: 'Fight down the ramp to the Blast Gate', at: A.blastGate },
        // The quarrel is for the walk down. It is over at the gate, however much of it was heard.
        say('mission.sump.rim.tiamat.ramp_follow', { about: before('atGate') }),
        say('mission.sump.rim.council.ramp_hold_tiamat', { about: before('atGate') }),
        say('mission.sump.rim.tiamat.ramp_protest', { about: before('atGate') }),
        say('mission.sump.rim.council.ramp_400_credits', { about: before('atGate') }),
        say('mission.sump.rim.tiamat.ramp_farewell', { about: before('atGate') }),
        squad('ramp_husks', 'rampLowerHusks', [...husks(8), 'hound', 'hound', 'bomber', 'bomber']),
        squad('ramp_husks_2', 'gateApronMuster', [...husks(6), 'hound', 'bomber']),
        { do: 'until', when: reached('gateApron', 'handoff') },
        { do: 'signal', name: 'atGate' },
        { do: 'done', id: 'descend_ramp' },
        say('mission.sump.rim.ledger.ramp_signoff', { about: before('inLock') }),
        { do: 'objective', id: 'enter_lock', text: 'Step inside the Blast Gate lock', at: 'gateLock' },
        { do: 'door', door: 'blastGate', open: 1, wait: true },
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'signal', name: 'inLock' },
        { do: 'done', id: 'enter_lock' },
        { do: 'call', name: SUMP_EXTRA_CALLS.muster },
        awaits(SIG.squadIn, 10),
        { do: 'door', door: 'blastGate', open: 0 },
        { do: 'banner', text: 'BLAST GATE SEALED', sub: '8 BAILIFFS   /   1 DISPOSABLE UNIT   /   400 CR' },
        say('mission.sump.rim.radio.ramp_gate', { wait: true, about: { signal: SIG.squadIn } }),
        ...sweep('ramp_husks', 'ramp_husks_2'),
        { do: 'call', name: C.handoffToWorks },
        { do: 'finish' },
      ],
      cues: [
        {
          when: { zone: 'rampLanding' },
          run: [{ do: 'hint', text: 'GANTRY LIMIT   /   Infantry only. Heavy assets remain above the red line.', seconds: 6 }],
        },
      ],
    },
  ],
};
