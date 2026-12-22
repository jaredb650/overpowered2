/**
 * Campaign Mission 8 — Part 4: The Kettle (`sump_kettle`, contract `sump_kettle`, `Form 7743-R`).
 *
 * Sector 0, completely solo (0 Bailiffs). Warm amber-gold vat cavern directly beneath the 55 m Bore:
 *   17. throat_descent — 40 m golden decline; 2 Turned Bailiffs, 2 dormant Haywire Clones, final cache
 *   18. remainder_boss — Final Boss: The Remainder (3 Phases: Receiving Intakes, Arrears Rope Arms + Visor Bleed, Open the Lid + Bore Airstrikes)
 *   19. seraphim_hack  — Post-boss visor hijack: ORION-0 (`orion_ai`, 3 lines) -> Seraphim (`seraphim`, 6 lines) + 48-city projection
 *   20. extraction     — Council carrier beam reclaims HUD (`uncompliant = false`, `seraphimSeeded = true`), Bore Packmule climb-out & friendly TIAMAT flyby
 */
import {
  GATES,
  LAUNCH_Z,
  PLAYER_SPAWNS,
  SUMP_KETTLE_ANCHORS,
  SUMP_KETTLE_PLACES,
  SUMP_KETTLE_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpKettle/plan';
import type { Cutscene, DoorDef, Loadout, Mark, Mission, Zone } from '../../types';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_EXTRA_CALLS,
  SUMP_SIGNALS,
  SUMP_VARIANTS,
} from '../ids';
import { before, during, reached, say, squad, sweep } from './script';
import { sumpMissionLines } from '../lines';

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.kettle;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const VAR = SUMP_VARIANTS;

const ROUTED = 'mission.sump.kettle.council.redeploy_1';
const ANOTHER_ONE = 'mission.sump.kettle.remainder.redeploy_1';
const LAST_ONE = 'mission.sump.kettle.remainder.redeploy_2';

const FIRST_INTAKE = SIG.firstIntakeDown;
const FIRST_ARM = SIG.firstArmDown;
const FIRST_STRIKE = SIG.firstStrike;
const DEAD = SIG.remainderDead;
const INTAKES_END = [SIG.remainderIntakesDown, SIG.remainderArmsDown, SIG.lidOpened, DEAD];
const ARMS_END = [SIG.remainderArmsDown, SIG.lidOpened, DEAD];

const KETTLE_LOADOUT: Loadout = {
  weapons: ['harrow', 'shotgun', 'rocket', 'autocannon', 'sword', 'lance', 'buzzsaw', 'kiln', 'stakegun'],
  grenades: 4,
  chip: 'sonar',
};

const toDoor = (g: (typeof GATES)[keyof typeof GATES], seconds = 1.8): DoorDef => ({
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
  // Checkpoints & throat/kettle positions
  landingStart: { at: [PLAYER_SPAWNS[0]!.x, PLAYER_SPAWNS[0]!.y, PLAYER_SPAWNS[0]!.z], yaw: PLAYER_SPAWNS[0]!.yaw },
  turnedBailiffA: { at: SUMP_KETTLE_PLACES.turnedBailiffA.at, yaw: SUMP_KETTLE_PLACES.turnedBailiffA.yaw },
  turnedBailiffB: { at: SUMP_KETTLE_PLACES.turnedBailiffB.at, yaw: SUMP_KETTLE_PLACES.turnedBailiffB.yaw },
  dormantCloneA: { at: SUMP_KETTLE_PLACES.dormantCloneA.at, yaw: SUMP_KETTLE_PLACES.dormantCloneA.yaw },
  dormantCloneB: { at: SUMP_KETTLE_PLACES.dormantCloneB.at, yaw: SUMP_KETTLE_PLACES.dormantCloneB.yaw },
  kettleEntry: { at: [0, 0, 32], yaw: 0 },
  hackStand: { at: SUMP_KETTLE_PLACES.hackStand.at, yaw: SUMP_KETTLE_PLACES.hackStand.yaw },
  rampSill: SUMP_KETTLE_PLACES.exfilRampSill,
  exfilLeap: { at: SUMP_KETTLE_PLACES.exfilLeap.at, yaw: SUMP_KETTLE_PLACES.exfilLeap.yaw },

  // Canonical set-piece anchors from SUMP_ANCHORS.kettle
  [A.remainderColumn]: { at: SUMP_KETTLE_ANCHORS[A.remainderColumn].at, yaw: SUMP_KETTLE_ANCHORS[A.remainderColumn].yaw },
  [A.chute1]: { at: SUMP_KETTLE_ANCHORS[A.chute1].at, yaw: SUMP_KETTLE_ANCHORS[A.chute1].yaw },
  [A.chute2]: { at: SUMP_KETTLE_ANCHORS[A.chute2].at, yaw: SUMP_KETTLE_ANCHORS[A.chute2].yaw },
  [A.chute3]: { at: SUMP_KETTLE_ANCHORS[A.chute3].at, yaw: SUMP_KETTLE_ANCHORS[A.chute3].yaw },
  [A.chute4]: { at: SUMP_KETTLE_ANCHORS[A.chute4].at, yaw: SUMP_KETTLE_ANCHORS[A.chute4].yaw },
  [A.boreCenter]: { at: SUMP_KETTLE_ANCHORS[A.boreCenter].at, yaw: SUMP_KETTLE_ANCHORS[A.boreCenter].yaw },
  [A.hologramRing]: { at: SUMP_KETTLE_ANCHORS[A.hologramRing].at, yaw: SUMP_KETTLE_ANCHORS[A.hologramRing].yaw },
  [A.exfilPackmuleDrop]: { at: SUMP_KETTLE_ANCHORS[A.exfilPackmuleDrop].at, yaw: SUMP_KETTLE_ANCHORS[A.exfilPackmuleDrop].yaw },

  // Final Throat cache from SUMP_KETTLE_RACKS
  [SUMP_RACKS.throatCache]: { at: SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].at, yaw: SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].yaw },
};

const ZONES: Readonly<Record<string, Zone>> = {
  throatEnter: toZone(TRIGGERS.throatEnter),
  throatCache: toZone(TRIGGERS.throatCache),
  threshold: toZone(TRIGGERS.throatFoot),
  bossStart: toZone(TRIGGERS.bossStart),
  terrace: toZone(TRIGGERS.terrace),
  leapEdge: { min: [-5, 11.5, LAUNCH_Z], max: [5, 18, 36] },
};

const DOORS: Readonly<Record<string, DoorDef>> = {
  bulkhead: toDoor(GATES.bulkhead, 2.0),
  kettleDoor: toDoor(GATES.kettleDoor, 1.4),
  lid: toDoor(GATES.lid, 3.0),
};

const CUTSCENES: Readonly<Record<string, Cutscene>> = {
  kettleExfilFlyby: {
    simulationTime: true,
    shots: [
      {
        from: [0, 19, 25],
        via: [0, 28, 1],
        to: [0, 78, 11],
        lookFrom: [0, 4, -9],
        lookTo: [0, 88, -2],
        seconds: 4.5,
        fov: 60,
        fadeIn: 0.4,
        caption: 'SECTOR ZERO BORE // ASCENDING TO SURFACE QUARANTINE',
      },
      {
        from: [-18, 92, 18],
        to: [44, 96, -12],
        lookFrom: [22, 84, -8],
        lookTo: [62, 86, 12],
        seconds: 4.8,
        fov: 48,
        caption: 'EAST RIM   /   QUARANTINE IN EFFECT',
      },
      // TIAMAT tracks the departing Packmule while the player hears his last transmission.
      {
        from: [35, 89, 0],
        to: [32, 87, -8],
        lookFrom: [26, 87.2, -7],
        lookTo: [26, 87.4, -7],
        seconds: 7.6,
        fov: 45,
        caption: 'EAST RIM   /   1 FRIENDLY SIGNAL',
      },
      {
        from: [-6, 84, 8],
        to: [-2, 42, 6],
        lookFrom: [0, 22, 0],
        lookTo: [0, 8, 0],
        seconds: 5.6,
        fov: 62,
        caption: '14TH RECOVERIES   /   8 DEPLOYED   /   0 RETURNED',
      },
      {
        from: [-9, 20, 22],
        to: [3, 16, 24],
        lookFrom: [0, 10, 0],
        lookTo: [0, 7, 0],
        seconds: 6.0,
        fov: 56,
        fadeOut: 1.0,
        caption: 'FORM 7743-R RESOLVED   /   CONTRACTOR 7712 RETURNED TO DISPATCH QUEUE',
      },
    ],
    endsBlack: true,
  },
};

export const sumpKettleMission: Mission = {
  id: SUMP_MISSIONS.kettle,
  title: 'The Sump — Part 4: The Kettle',
  corpses: 28,
  loadout: KETTLE_LOADOUT,
  lines: sumpMissionLines(SUMP_MAPS.kettle),
  redeployLines: [ROUTED, ANOTHER_ONE],
  nudge: 40,
  berth: 10,
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: CUTSCENES,

  beats: [
    // Section 17: throat_descent — The Throat (40 m Golden Decline Breather)
    {
      id: S.throatDescent,
      title: 'The Throat',
      checkpoint: { at: 'landingStart', loadout: KETTLE_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'bulkhead', open: 0, seconds: 0 },
        { do: 'door', door: 'kettleDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'lid', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        // Final health, armor, and ammo cache half way down the golden decline
        { do: 'drop', item: 'megaHealth', at: SUMP_RACKS.throatCache },
        { do: 'drop', item: 'heavyArmor', at: SUMP_RACKS.throatCache },
        { do: 'drop', item: 'ammo', at: SUMP_RACKS.throatCache },
        // 2 Turned Bailiffs & 2 motionless dormant Haywire Clones (dormant unless provoked)
        squad('throat_turned_a', 'turnedBailiffA', [VAR.turnedBailiff], 'hold'),
        squad('throat_turned_b', 'turnedBailiffB', [VAR.turnedBailiff], 'hold'),
        squad('throat_dormant_a', 'dormantCloneA', ['clone_haywire'], 'ambush'),
        squad('throat_dormant_b', 'dormantCloneB', ['clone_haywire'], 'ambush'),
        { do: 'banner', text: 'THE THROAT', sub: 'SECTOR ZERO   /   14TH RECOVERIES   /   0 LIVE SIGNALS' },
        { do: 'objective', id: 'descend_throat', text: 'Follow the bend to the last supply cache', at: SUMP_RACKS.throatCache },
        say('mission.sump.kettle.remainder.throat_welcome', { about: before('awake') }),
        { do: 'until', when: reached('throatCache', 'threshold', 'bossStart') },
        { do: 'objective', id: 'descend_throat', text: 'Pass the silent prints and enter the Kettle', at: 'kettleEntry' },
        say('mission.sump.kettle.council.throat_cache', { within: 9, about: before('atKettle') }),
        { do: 'until', when: reached('threshold', 'bossStart') },
        { do: 'signal', name: 'atKettle' },
        { do: 'done', id: 'descend_throat' },
        { do: 'goto', beat: S.remainderBoss },
      ],
      cues: [{
        when: { zone: 'throatEnter' },
        run: [{ do: 'hint', text: '14TH RECOVERIES   /   Two uniforms ahead. Both beacons are dead.', seconds: 5 }],
      }],
    },

    // Only the controller can advance the fight. Its moving target labels replace fixed map pins.
    {
      id: S.remainderBoss,
      title: 'The Kettle — The Remainder',
      checkpoint: { at: 'kettleEntry', loadout: KETTLE_LOADOUT },
      redeployLines: [ROUTED, ANOTHER_ONE, LAST_ONE],
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 9, grade: 'veteran' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'kettleDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'lid', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'objective', id: 'wake_remainder', text: 'Step onto the rendering floor', at: 'hackStand' },
        { do: 'until', when: { zone: 'bossStart' } },
        { do: 'signal', name: 'awake' },
        { do: 'done', id: 'wake_remainder' },
        { do: 'door', door: 'kettleDoor', open: 0 },
        ...sweep('throat_turned_a', 'throat_turned_b', 'throat_dormant_a', 'throat_dormant_b'),
        { do: 'music', state: 'hard' },
        { do: 'call', name: SUMP_EXTRA_CALLS.remainderWake, arg: A.remainderColumn },
        { do: 'banner', text: 'THE REMAINDER', sub: 'RECEIVING   /   HOLDFAST + REJECTED CONTRACTORS' },
        { do: 'objective', id: 'remainder', text: 'Circle the column. Shoot all three intakes when they open.' },
        say('mission.sump.kettle.remainder.boss_p1_intro', { now: true }),
        say('mission.sump.kettle.council.boss_p1_hint', { about: before(FIRST_INTAKE, ...INTAKES_END) }),
        squad('kettle_chute_1', A.chute1, ['husk', 'husk', 'bomber', 'bloater']),
        { do: 'until', when: { signal: DEAD } },
        { do: 'done', id: 'remainder' },
        ...sweep('kettle_chute_1', 'kettle_chute_2', 'kettle_chute_3', 'kettle_chute_4'),
        { do: 'music', state: 'easy' },
        say('mission.sump.kettle.remainder.boss_death', { now: true, wait: true }),
        { do: 'goto', beat: S.seraphimHack },
      ],
      cues: [
        during(FIRST_INTAKE, INTAKES_END, [
          { do: 'objective', id: 'remainder', text: 'Burn the bodies. Destroy the remaining intakes.' },
          squad('kettle_chute_2', A.chute2, ['bomber', 'husk', 'spitter', 'bomber', 'husk']),
          say('mission.sump.kettle.remainder.boss_p1_intake_1', { about: before(...INTAKES_END) }),
          { do: 'drop', item: 'ammo', at: 'hackStand' },
        ]),
        during(SIG.remainderIntakesDown, ARMS_END, [
          { do: 'banner', text: 'ARREARS', sub: 'INTAKE FLOW   /   0 KG PER MINUTE' },
          { do: 'objective', id: 'remainder', text: 'Shoot the knots marked CUT on both arms' },
          squad('kettle_chute_3', A.chute3, ['howler', 'husk', 'husk', 'spitter']),
          say('mission.sump.kettle.remainder.boss_p2_arms', { now: true, wait: true }),
          // The tags go wrong as the Council says so.
          { do: 'call', name: C.visorInterferencePulse },
          say('mission.sump.kettle.council.boss_p2_bleed', { about: before(FIRST_ARM, ...ARMS_END) }),
        ]),
        during(FIRST_ARM, ARMS_END, [
          { do: 'objective', id: 'remainder', text: 'Sever the last arm. Jump the low sweep.' },
          say('mission.sump.kettle.council.boss_p2_one_left', { about: before(...ARMS_END) }),
          say('mission.sump.kettle.remainder.boss_p2_slam', { about: before(...ARMS_END) }),
          squad('kettle_chute_4', A.chute4, ['husk', 'bomber', 'husk', 'bloater']),
        ]),
        during(SIG.remainderArmsDown, [SIG.lidOpened, DEAD], [
          { do: 'banner', text: 'BORE SEALED', sub: 'MANUAL RELEASE   /   EAST AND WEST GANTRIES' },
          { do: 'objective', id: 'remainder', text: 'Climb the gold ribs. Break both lid brakes above the ring.' },
          { do: 'hint', text: 'Jump and mantle up the gold steps. Wall-run the rising panels on the ring.', seconds: 7 },
          say('mission.sump.kettle.remainder.boss_p3_brace', { now: true }),
          say('mission.sump.kettle.council.boss_p3_brakes', { about: before(SIG.lidOpened, DEAD) }),
        ]),
        {
          when: { all: [{ signal: SIG.remainderArmsDown }, { zone: 'terrace' }, { not: { signal: SIG.lidOpened } }, { not: { signal: DEAD } }] },
          run: [{ do: 'hint', text: 'Look above the east and west gantries for the two brake housings.', seconds: 6 }],
        },
        during(SIG.lidOpened, [DEAD], [
          { do: 'door', door: 'lid', open: 1 },
          { do: 'objective', id: 'remainder', text: 'Clear the center. Fire into the exposed core.' },
          say('mission.sump.kettle.ledger.boss_p3_lid_open', { now: true, about: before(FIRST_STRIKE) }),
        ]),
        during(FIRST_STRIKE, [DEAD], [
          { do: 'objective', id: 'remainder', text: 'Shoot the core between LEDGER’s strikes' },
          say('mission.sump.kettle.ledger.boss_p3_strike', { within: 4, about: before(DEAD) }),
        ]),
      ],
    },

    // Section 19: seraphim_hack — Post-Boss Visor Hijack (ORION-0 -> Seraphim Reveal)
    {
      id: S.seraphimHack,
      title: 'Visor Override — Seraphim',
      checkpoint: { at: 'hackStand', loadout: KETTLE_LOADOUT },
      redeployLines: [],
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'kettleDoor', open: 0, seconds: 0 },
        { do: 'door', door: 'lid', open: 1, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'wait', seconds: 1.5 },
        { do: 'objective', id: 'hear_it_out', text: 'Hear the signal out' },
        { do: 'hint', text: 'Hold {interact} to skip the transmission.', seconds: 12 },
        // Council flatlines; local visor hijack begins (gold-and-white glass)
        say('mission.sump.kettle.council.hack_cutoff', { wait: true, again: true }),
        { do: 'call', name: C.seraphimHijackStart },
        { do: 'banner', text: 'LOCAL OVERRIDE', sub: 'ORBITAL CARRIER BLOCKED // NEURAL BAND CAPTURED' },
        // ORION-0 speaks FIRST in its unmistakable saved `orion_ai` concierge voice (3 lines)
        say('mission.sump.kettle.orion.hack_intro', { wait: true, again: true }),
        say('mission.sump.kettle.orion.hack_escape', { wait: true, again: true }),
        say('mission.sump.kettle.orion.hack_confession', { wait: true, again: true }),
        // VOICE & PORTRAIT SHIFT: Biblical six-winged Seraphim unfolds; voice shifts permanently to `seraphim`
        { do: 'call', name: C.seraphimShiftVoice },
        say('mission.sump.kettle.angel.hack_transform', { wait: true, again: true }),
        // 48 red-dot cities ignite across the 72 m Kettle hologram ring
        { do: 'call', name: C.seraphimShow48Cities, arg: A.hologramRing },
        { do: 'hint', text: 'BRINE   /   48 active assignments   /   1 contractor ID', seconds: 8 },
        say('mission.sump.kettle.angel.hack_48_cities', { wait: true, again: true }),
        say('mission.sump.kettle.angel.hack_council_truth', { wait: true, again: true }),
        say('mission.sump.kettle.angel.hack_ambiguity', { wait: true, again: true }),
        say('mission.sump.kettle.angel.hack_no_collar', { wait: true, again: true }),
        say('mission.sump.kettle.angel.hack_parting', { wait: true, again: true }),
        { do: 'signal', name: SIG.seraphimHackDone },
        { do: 'goto', beat: S.extraction },
      ],
      // The carrier beam cuts it off mid-word, as it does at the end.
      cues: [{ when: { signal: SIG.hackSkipped }, run: [{ do: 'signal', name: SIG.seraphimHackDone }, { do: 'goto', beat: S.extraction }] }],
    },

    // Section 20: extraction — Bore Climb-Out & Friendly TIAMAT Flyby
    {
      id: S.extraction,
      title: 'Bore Extraction',
      checkpoint: { at: 'hackStand', loadout: KETTLE_LOADOUT },
      redeployLines: [],
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'door', door: 'lid', open: 1, seconds: 0 },
        { do: 'roster', men: [] },
        // Council punches its carrier beam down the Bore and snaps HUD violently back to grey/crimson
        { do: 'call', name: C.councilRegainControl },
        { do: 'done', id: 'hear_it_out' },
        { do: 'banner', text: 'TELEMETRY RESTORED', sub: 'BRINE   /   1 ACTIVE ASSIGNMENT   /   FILE CORRECTED' },
        { do: 'objective', id: 'board_packmule', text: 'Climb either south rib to the ledge over the entrance', at: 'exfilLeap' },
        say('mission.sump.kettle.council.exfil_regain', { now: true, about: before(SIG.extractionBoarded) }),
        { do: 'call', name: C.borePackmuleExtract, arg: `${A.exfilPackmuleDrop},${A.boreCenter}` },
        { do: 'until', when: { signal: SIG.extractionBoarded } },
        { do: 'done', id: 'board_packmule' },
        { do: 'cutscene', id: 'kettleExfilFlyby' },
        { do: 'call', name: C.completeMission },
        { do: 'finish' },
      ],
      cues: [
        {
          when: { all: [{ zone: 'leapEdge' }, { not: { signal: SIG.extractionBoarded } }] },
          run: [
            { do: 'objective', id: 'board_packmule', text: 'Take a running jump onto the lit Packmule ramp', at: 'rampSill' },
            { do: 'hint', text: 'Run between the blue lights. Press {jump} at the edge and aim for the ramp.', seconds: 7 },
          ],
        },
        {
          // It takes eight seconds to come down the Bore.
          when: { all: [{ after: 8 }, { not: { signal: SIG.extractionBoarded } }] },
          run: [
            say('mission.sump.kettle.radio.exfil_ramp', { about: before(SIG.extractionBoarded) }),
            say('mission.sump.kettle.council.exfil_invoice', { about: before(SIG.extractionBoarded) }),
          ],
        },
        {
          // Three seconds into the film the Packmule is out of the Bore and over the East Rim.
          when: { signal: SIG.extractionBoarded },
          run: [
            { do: 'wait', seconds: 3 },
            say('mission.sump.kettle.radio.exfil_rim_pass', { now: true }),
            say('mission.sump.kettle.tiamat.exfil_wave'),
            say('mission.sump.kettle.council.exfil_signoff'),
          ],
        },
      ],
    },
  ],
};
