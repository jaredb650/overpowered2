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
import type { EnemyId } from '../../../core/gameplay';
import {
  COVER_LINES,
  FLYIN_WAYPOINTS,
  GATES,
  PLAYER_SPAWNS,
  SPITTER_PERCHES,
  SUMP_RIM_ANCHORS,
  SUMP_RIM_PLACES,
  SUMP_RIM_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpRim/plan';
import type { Cutscene, DoorDef, Loadout, Mark, Mission, Step, Zone } from '../../types';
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
  type SumpNewEnemyId,
} from '../ids';
import { SUMP_REDEPLOY_LINES_BY_MAP, sumpMissionLines } from '../lines';

type RimEnemyId = (typeof SUMP_EXISTING_ENEMIES)[number] | SumpNewEnemyId;
const squadMen = (...ids: readonly RimEnemyId[]): readonly EnemyId[] => ids as readonly EnemyId[];

const say = (
  id: string,
  opts: { wait?: boolean; now?: boolean; again?: boolean; within?: number; unless?: string | readonly string[] } = {},
): Step => ({
  do: 'say',
  line: id,
  ...opts,
});

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.rim;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const NEW = SUMP_NEW_ENEMIES;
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
  lipRampHusks: { at: [4, -3, -8], yaw: 0 },
  tiamatRampOverlook: { at: SUMP_RIM_PLACES.tiamatRampOverlook.at, yaw: SUMP_RIM_PLACES.tiamatRampOverlook.yaw },
  rampLowerHusks: { at: [-48, -14, -8], yaw: -Math.PI / 2 },

  // Packmule door-gun route waypoints
  ...FLYIN_MARKS,
};

const ZONES: Readonly<Record<string, Zone>> = {
  lineEnter: toZone(TRIGGERS.lineEnter),
  spoilEnter: toZone(TRIGGERS.spoilEnter),
  spoilMid: toZone(TRIGGERS.spoilMid),
  spoilBerm: toZone(TRIGGERS.spoilBerm),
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
        seconds: 4.5,
        fov: 50,
        fadeIn: 0.7,
        caption: 'FORM 7743-R // TALLOW RENDERING WORKS — SECTOR 4 BASIN',
      },
      {
        from: [26, 26, 78],
        to: [-28, 22, 48],
        lookFrom: [-14, 2, 54],
        lookTo: [-14, 2, 26],
        seconds: 4.0,
        fov: 48,
        caption: 'LINE ONE & THE SPOIL // 14TH RECOVERIES HOLDING THE PERIMETER',
      },
      {
        from: [-48, 26, 134],
        to: [-14, 14, 122],
        lookFrom: [-14, 2, 108],
        lookTo: [-14, 0, 62],
        seconds: 3.2,
        fov: 52,
        fadeOut: 0.5,
        caption: 'PAD LZ // 14TH RECOVERIES DETACHMENT — LINE ONE',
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
  redeployLines: SUMP_REDEPLOY_LINES_BY_MAP[SUMP_MAPS.rim],
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {
    [A.flyinWaypoints]: FLYIN_MARK_IDS,
  },
  cutscenes: CUTSCENES,

  beats: [
    // =============================================================================================
    // Section 1: briefing — Aerial Flyover of Tallow Basin
    // =============================================================================================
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
        { do: 'banner', text: 'THE SUMP — PART 01', sub: 'FORM 7743-R // TALLOW BASIN RIM' },
        say('mission.sump.rim.council.brief_form'),
        say('mission.sump.rim.council.brief_assign'),
        say('mission.sump.rim.tiamat.brief_interrupt'),
        say('mission.sump.rim.council.brief_terms'),
        { do: 'cutscene', id: 'rimBriefing' },
        { do: 'goto', beat: S.flyin },
      ],
    },

    // =============================================================================================
    // Section 2: flyin — Packmule Door-Gun Orbit Over Line One (Endless Ground Husk Waves, No Drones)
    // =============================================================================================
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
        { do: 'banner', text: 'PACKMULE INSERTION', sub: 'RAKE THE HUSK HORDE PRESSING LINE ONE' },
        { do: 'objective', id: 'flyin_sweep', text: 'Man the Packmule door gun and mow down the husk horde pressing Line One', at: 'lineCenter' },
        say('mission.sump.rim.radio.flyin_start'),
        {
          do: 'squad',
          tag: 'flyin_horde_1',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
          ),
          at: 'lineSurgeCenter',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'flyin_horde_1w',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
          ),
          at: 'lineSurgeWest',
          orders: 'hunt',
          ensure: true,
        },
        { do: 'ride', seat: 'doorGunner', route: A.flyinWaypoints },
        say('mission.sump.rim.radio.flyin_touchdown', { now: true }),
        { do: 'done', id: 'flyin_sweep' },
        { do: 'place', at: 'playerPad' },
        { do: 'goto', beat: S.line },
      ],
      cues: [
        {
          when: { after: 5 },
          run: [
            {
              do: 'squad',
              tag: 'flyin_horde_2',
              men: squadMen(
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.bomber, OLD.bomber,
              ),
              at: 'lineSurgeEast',
              orders: 'hunt',
              ensure: true,
            },
            say('mission.sump.rim.tiamat.flyin_debut', { within: 8 }),
          ],
        },
        {
          when: { after: 11 },
          run: [
            {
              do: 'squad',
              tag: 'flyin_horde_3',
              men: squadMen(
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
              ),
              at: 'lineSurgeCenter',
              orders: 'hunt',
              ensure: true,
            },
            say('mission.sump.rim.ledger.flyin_wing', { within: 8 }),
          ],
        },
        {
          when: { after: 17 },
          run: [
            {
              do: 'squad',
              tag: 'flyin_horde_4',
              men: squadMen(
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.bomber, OLD.bomber,
              ),
              at: 'lineSurgeWest',
              orders: 'hunt',
              ensure: true,
            },
            say('mission.sump.rim.radio.flyin_drones', { within: 8 }),
          ],
        },
        {
          when: { after: 23 },
          run: [
            {
              do: 'squad',
              tag: 'flyin_horde_5',
              men: squadMen(
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
                OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
              ),
              at: 'lineSurgeEast',
              orders: 'hunt',
              ensure: true,
            },
          ],
        },
      ],
    },

    // =============================================================================================
    // Section 3: line — Downed Packmule TROMMEL Tear-Off & Line One Horde Defense
    // =============================================================================================
    {
      id: S.line,
      title: 'Line One',
      checkpoint: { at: 'playerPad', loadout: RIM_START_LOADOUT },
      start: [
        { do: 'callins', held: false },
        { do: 'threat', level: 6, grade: 'regular' },
        { do: 'music', state: 'hard' },
        { do: 'sweep', tag: 'flyin_horde_1' },
        { do: 'sweep', tag: 'flyin_horde_1w' },
        { do: 'sweep', tag: 'flyin_horde_2' },
        { do: 'sweep', tag: 'flyin_horde_3' },
        { do: 'sweep', tag: 'flyin_horde_4' },
        { do: 'sweep', tag: 'flyin_horde_5' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatHoldEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge1}` },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'lineCenter' },
        { do: 'rack', weapon: 'buzzsaw', at: SUMP_RACKS.lineHeavy, label: 'TEAR OFF TROMMEL' },
        { do: 'drop', item: 'ammo', at: A.docketMid },
        { do: 'banner', text: 'LINE ONE', sub: '14TH RECOVERIES TRENCH // TEAR THE TROMMEL OFF THE WRECK' },
        { do: 'objective', id: 'reach_line', text: 'Tear the TROMMEL off the downed Packmule and join the 14th on Line One', at: SUMP_RACKS.lineHeavy },
        say('mission.sump.rim.radio.line_welcome'),
        { do: 'until', when: { zone: 'lineEnter' } },
        { do: 'done', id: 'reach_line' },
        { do: 'objective', id: 'hold_line', text: 'Hold Line One with the 14th Recoveries and the gun trucks', at: 'lineCenter' },
        {
          do: 'squad',
          tag: 'line_wave_1',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber, OLD.bomber,
          ),
          at: 'lineSurgeCenter',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'line_wave_1_w',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber,
          ),
          at: 'lineSurgeWest',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'line_wave_1_e',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber,
          ),
          at: 'lineSurgeEast',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.rim.radio.line_bombers', { within: 8 }),
        { do: 'until', when: { any: [{ left: 8, tag: 'line_wave_1' }, { after: 14 }] } },
        {
          do: 'squad',
          tag: 'line_spitters',
          men: squadMen(NEW.spitter, NEW.spitter, NEW.spitter, NEW.spitter),
          at: 'spitterPerch1',
          orders: 'hold',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'line_wave_2',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber, NEW.hound, NEW.hound,
          ),
          at: 'lineSurgeWest',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'line_wave_2_e',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber, NEW.spitter,
          ),
          at: 'lineSurgeEast',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.rim.ledger.line_spitters', { within: 8 }),
        {
          do: 'until',
          when: {
            any: [
              { cleared: ['line_wave_1', 'line_wave_1_w', 'line_wave_1_e', 'line_spitters', 'line_wave_2', 'line_wave_2_e'] },
              {
                all: [
                  { cleared: 'line_spitters' },
                  { left: 2, tag: 'line_wave_1' },
                  { left: 2, tag: 'line_wave_1_w' },
                  { left: 2, tag: 'line_wave_1_e' },
                  { left: 2, tag: 'line_wave_2' },
                  { left: 2, tag: 'line_wave_2_e' },
                ],
              },
            ],
          },
        },
        { do: 'sweep', tag: 'line_wave_1' },
        { do: 'sweep', tag: 'line_wave_1_w' },
        { do: 'sweep', tag: 'line_wave_1_e' },
        { do: 'sweep', tag: 'line_wave_2' },
        { do: 'sweep', tag: 'line_wave_2_e' },
        { do: 'done', id: 'hold_line' },
        say('mission.sump.rim.ledger.line_clear', { wait: true }),
        { do: 'door', door: 'sallyEast', open: 1 },
        { do: 'door', door: 'sallyWest', open: 1 },
        { do: 'goto', beat: S.spoil },
      ],
      cues: [
        {
          when: { signal: 'took:buzzsaw' },
          run: [
            say('mission.sump.rim.tiamat.line_east_brag', { now: true }),
            { do: 'objective', id: 'reach_line', text: 'Join the 14th Recoveries on Line One', at: 'lineCenter' },
          ],
        },
        {
          when: { after: 18 },
          run: [say('mission.sump.rim.council.line_docket_fee', { within: 10 })],
        },
      ],
    },

    // =============================================================================================
    // Section 4: spoil — The Spoil (Friendly Gun Trucks, Slag Heaps, Skitters, Hounds & Spitters)
    // =============================================================================================
    {
      id: S.spoil,
      title: 'The Spoil',
      checkpoint: { at: 'lineCenter', loadout: RIM_SPOIL_LOADOUT },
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
        { do: 'banner', text: 'THE SPOIL', sub: 'ADVANCE THROUGH THE SLAG HEAPS WITH TRUCK 1 & TRUCK 2' },
        { do: 'objective', id: 'enter_spoil', text: 'Advance through the open Sally Gate into The Spoil with the gun trucks', at: 'sallyEastGate' },
        { do: 'until', when: { zone: 'spoilEnter' } },
        { do: 'done', id: 'enter_spoil' },
        say('mission.sump.rim.ledger.spoil_strike_1'),
        { do: 'objective', id: 'clear_spoil', text: 'Clear The Spoil with the gun trucks and push to the Berm Cut', at: 'spoilMidLine' },
        {
          do: 'squad',
          tag: 'spoil_skitters',
          men: squadMen(
            OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter,
            OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter, OLD.skitter,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk,
          ),
          at: A.drainGrating,
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'spoil_horde_1',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber,
          ),
          at: 'spoilCenterSurge',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'spoil_spitters',
          men: squadMen(NEW.spitter, NEW.spitter, NEW.spitter),
          at: 'spitterPerch2',
          orders: 'hold',
          ensure: true,
        },
        say('mission.sump.rim.radio.spoil_skitters', { within: 8 }),
        { do: 'until', when: { any: [{ zone: 'spoilMid' }, { cleared: 'spoil_skitters' }] } },
        {
          do: 'squad',
          tag: 'spoil_hounds_w',
          men: squadMen(
            NEW.hound, NEW.hound, NEW.hound, NEW.hound, NEW.hound,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber,
          ),
          at: 'spoilHoundsWest',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'spoil_hounds_e',
          men: squadMen(
            NEW.hound, NEW.hound, NEW.hound, NEW.hound, NEW.hound,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber,
          ),
          at: 'spoilHoundsEast',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.rim.radio.spoil_hounds', { within: 8 }),
        say('mission.sump.rim.tiamat.spoil_wreck_flip', { within: 10 }),
        { do: 'until', when: { any: [{ zone: 'spoilBerm' }, { cleared: ['spoil_hounds_w', 'spoil_hounds_e'] }] } },
        {
          do: 'squad',
          tag: 'spoil_berm',
          men: squadMen(
            NEW.spitter, NEW.spitter, NEW.spitter,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber, OLD.bomber, OLD.bomber,
          ),
          at: 'spitterPerch3',
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.rim.ledger.spoil_warrant_help', { within: 8 }),
        say('mission.sump.rim.radio.spoil_rocket', { within: 10 }),
        {
          do: 'until',
          when: {
            any: [
              { cleared: ['spoil_skitters', 'spoil_horde_1', 'spoil_spitters', 'spoil_hounds_w', 'spoil_hounds_e', 'spoil_berm'] },
              {
                all: [
                  { cleared: 'spoil_spitters' },
                  { left: 2, tag: 'spoil_skitters' },
                  { left: 2, tag: 'spoil_horde_1' },
                  { left: 2, tag: 'spoil_hounds_w' },
                  { left: 2, tag: 'spoil_hounds_e' },
                  { left: 2, tag: 'spoil_berm' },
                ],
              },
            ],
          },
        },
        { do: 'sweep', tag: 'spoil_skitters' },
        { do: 'sweep', tag: 'spoil_horde_1' },
        { do: 'sweep', tag: 'spoil_hounds_w' },
        { do: 'sweep', tag: 'spoil_hounds_e' },
        { do: 'sweep', tag: 'spoil_berm' },
        { do: 'done', id: 'clear_spoil' },
        say('mission.sump.rim.ledger.spoil_strike_2', { wait: true }),
        { do: 'door', door: 'spoilCut', open: 1 },
        { do: 'goto', beat: S.lipJuggernaut },
      ],
    },

    // =============================================================================================
    // Section 5: lip_juggernaut — The Lip (TIAMAT Orbital Drop Rip & Solo Watch Standoff)
    // =============================================================================================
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
        { do: 'door', door: 'rampBoom', open: 1 },
        {
          do: 'squad',
          tag: 'lip_jugg_1',
          men: squadMen(OLD.juggernaut),
          at: 'lipJugg1',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'lip_jugg_2',
          men: squadMen(OLD.juggernaut),
          at: 'lipJugg2',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'lip_escort',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, OLD.bomber, NEW.hound, NEW.hound,
          ),
          at: 'lipRampHusks',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'lip_escort_2',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            OLD.bomber, NEW.hound,
          ),
          at: A.juggSpawn1,
          orders: 'hunt',
          ensure: true,
        },
        say('mission.sump.rim.radio.lip_juggs'),
        { do: 'wait', seconds: 1.5 },
        // TIAMAT drops from orbit onto Juggernaut #2, rips it in half, then steps back to watch you solo Juggernaut #1
        say('mission.sump.rim.tiamat.lip_leap', { now: true }),
        { do: 'call', name: C.tiamatLeapRipJugg, arg: `${A.tiamatLeapTarget},${A.juggSpawn2}` },
        { do: 'until', when: { any: [{ signal: SIG.tiamatRipDone }, { after: 8 }] } },
        { do: 'sweep', tag: 'lip_jugg_2' },
        say('mission.sump.rim.tiamat.lip_rip_done'),
        { do: 'call', name: C.tiamatReturnEastRim, arg: `${A.tiamatEastAnchor},${A.tiamatEastSurge2}` },
        say('mission.sump.rim.ledger.lip_jugg_1'),
        { do: 'objective', id: 'kill_jugg_1', text: 'Destroy the remaining Juggernaut on The Lip while Tiamat watches', at: 'lipJugg1' },
        {
          do: 'until',
          when: {
            all: [
              { cleared: 'lip_jugg_1' },
              {
                any: [
                  { cleared: ['lip_escort', 'lip_escort_2'] },
                  { all: [{ left: 2, tag: 'lip_escort' }, { left: 2, tag: 'lip_escort_2' }] },
                ],
              },
            ],
          },
        },
        { do: 'sweep', tag: 'lip_escort' },
        { do: 'sweep', tag: 'lip_escort_2' },
        { do: 'done', id: 'kill_jugg_1' },
        say('mission.sump.rim.radio.lip_clear', { wait: true }),
        { do: 'goto', beat: S.haulRamp },
      ],
    },

    // =============================================================================================
    // Section 6: haul_ramp — Haul Ramp to Blast Gate (Breather & TIAMAT Split)
    // =============================================================================================
    {
      id: S.haulRamp,
      title: 'Haul Ramp',
      checkpoint: { at: 'rampHead', loadout: RIM_LIP_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 5, grade: 'regular' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'call', name: C.tiamatReturnEastRim, arg: `tiamatRampOverlook,${A.tiamatEastAnchor}` },
        { do: 'door', door: 'rampBoom', open: 1, seconds: 0 },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'rampHead' },
        { do: 'banner', text: 'HAUL RAMP', sub: 'DESCEND TO THE BLAST GATE — SUB-LEVEL 01' },
        { do: 'objective', id: 'descend_ramp', text: 'Move to the Haul Ramp head with the 14th Recoveries', at: 'rampHead' },
        { do: 'until', when: { zone: 'rampEnter' } },
        { do: 'objective', id: 'descend_ramp', text: 'Descend the Haul Ramp with the 14th Recoveries to the Blast Gate', at: A.blastGate },
        say('mission.sump.rim.tiamat.ramp_follow'),
        say('mission.sump.rim.council.ramp_hold_tiamat'),
        say('mission.sump.rim.tiamat.ramp_protest'),
        say('mission.sump.rim.council.ramp_400_credits'),
        say('mission.sump.rim.tiamat.ramp_farewell'),
        {
          do: 'squad',
          tag: 'ramp_husks',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            NEW.hound, NEW.hound, OLD.bomber, OLD.bomber,
          ),
          at: 'rampLowerHusks',
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'ramp_husks_2',
          men: squadMen(
            OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk, OLD.husk,
            NEW.hound, OLD.bomber,
          ),
          at: 'gateApronMuster',
          orders: 'hunt',
          ensure: true,
        },
        { do: 'until', when: { all: [{ zone: 'gateApron' }, { cleared: ['ramp_husks', 'ramp_husks_2'] }] } },
        { do: 'door', door: 'blastGate', open: 1, wait: true },
        { do: 'roster', men: EIGHT_BAILIFFS, at: 'gateApronMuster' },
        { do: 'objective', id: 'enter_lock', text: 'Step inside the Blast Gate lock', at: 'gateLock' },
        { do: 'until', when: { zone: 'handoff' } },
        { do: 'done', id: 'descend_ramp' },
        { do: 'done', id: 'enter_lock' },
        { do: 'door', door: 'blastGate', open: 0, wait: true },
        say('mission.sump.rim.radio.ramp_gate', { wait: true }),
        say('mission.sump.rim.ledger.ramp_signoff', { wait: true }),
        { do: 'call', name: C.handoffToWorks },
        { do: 'finish' },
      ],
      cues: [
        {
          when: { zone: 'rampLanding' },
          run: [{ do: 'hint', text: 'Shapes on the far pit terraces — stay on the ramp and push down to the Blast Gate.', seconds: 6 }],
        },
      ],
    },
  ],
};
