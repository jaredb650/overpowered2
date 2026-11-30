/**
 * Campaign Mission 8 — Part 4: The Kettle (`sump_kettle`, contract `sump_kettle`, `Form 7743-R`).
 *
 * Sector 0, completely solo (0 Bailiffs). Warm amber-gold vat cavern directly beneath the 55 m Bore:
 *   17. throat_descent — 40 m golden decline; 2 Turned Bailiffs, 2 dormant Haywire Clones, final cache
 *   18. remainder_boss — Final Boss: The Remainder (3 Phases: Receiving Intakes, Arrears Rope Arms + Visor Bleed, Open the Lid + Bore Airstrikes)
 *   19. seraphim_hack  — Post-boss visor hijack: ORION-0 (`orion_ai`, 3 lines) -> Seraphim (`seraphim`, 6 lines) + 48-city projection
 *   20. extraction     — Council carrier beam reclaims HUD (`uncompliant = false`, `seraphimSeeded = true`), Bore Packmule climb-out & friendly TIAMAT flyby
 */
import type { EnemyId } from '../../../core/gameplay';
import {
  GATES,
  PLAYER_SPAWNS,
  SUMP_KETTLE_ANCHORS,
  SUMP_KETTLE_PLACES,
  SUMP_KETTLE_RACKS,
  TRIGGERS,
} from '../../../world/map/sumpKettle/plan';
import type { Cutscene, DoorDef, Loadout, Mark, Mission, Step, Zone } from '../../types';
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
  SUMP_VARIANTS,
  type SumpNewBossId,
  type SumpNewEnemyId,
  type SumpVariantId,
} from '../ids';
import { SUMP_REDEPLOY_LINES_BY_MAP, sumpMissionLines } from '../lines';

type KettleEnemyId =
  | (typeof SUMP_EXISTING_ENEMIES)[number]
  | SumpNewEnemyId
  | SumpNewBossId
  | SumpVariantId;

const squadMen = (...ids: readonly KettleEnemyId[]): readonly EnemyId[] => ids as readonly EnemyId[];

const say = (
  id: string,
  opts: { wait?: boolean; now?: boolean; again?: boolean; within?: number; unless?: string | readonly string[] } = {},
): Step => ({
  do: 'say',
  line: id,
  ...opts,
});

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.kettle;
const C = SUMP_CALLS;
const SIG = SUMP_SIGNALS;
const NEW = SUMP_NEW_ENEMIES;
const BOSS = SUMP_NEW_BOSSES;
const VAR = SUMP_VARIANTS;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as {
  readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K;
};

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
  exfilLeap: { at: SUMP_KETTLE_PLACES.exfilLeap.at, yaw: SUMP_KETTLE_PLACES.exfilLeap.yaw },

  // Canonical set-piece anchors from SUMP_ANCHORS.kettle
  [A.throatEntry]: { at: SUMP_KETTLE_ANCHORS[A.throatEntry].at, yaw: SUMP_KETTLE_ANCHORS[A.throatEntry].yaw },
  [A.remainderColumn]: { at: SUMP_KETTLE_ANCHORS[A.remainderColumn].at, yaw: SUMP_KETTLE_ANCHORS[A.remainderColumn].yaw },
  [A.intake1]: { at: SUMP_KETTLE_ANCHORS[A.intake1].at, yaw: SUMP_KETTLE_ANCHORS[A.intake1].yaw },
  [A.intake2]: { at: SUMP_KETTLE_ANCHORS[A.intake2].at, yaw: SUMP_KETTLE_ANCHORS[A.intake2].yaw },
  [A.intake3]: { at: SUMP_KETTLE_ANCHORS[A.intake3].at, yaw: SUMP_KETTLE_ANCHORS[A.intake3].yaw },
  [A.chute1]: { at: SUMP_KETTLE_ANCHORS[A.chute1].at, yaw: SUMP_KETTLE_ANCHORS[A.chute1].yaw },
  [A.chute2]: { at: SUMP_KETTLE_ANCHORS[A.chute2].at, yaw: SUMP_KETTLE_ANCHORS[A.chute2].yaw },
  [A.chute3]: { at: SUMP_KETTLE_ANCHORS[A.chute3].at, yaw: SUMP_KETTLE_ANCHORS[A.chute3].yaw },
  [A.chute4]: { at: SUMP_KETTLE_ANCHORS[A.chute4].at, yaw: SUMP_KETTLE_ANCHORS[A.chute4].yaw },
  [A.lidBrake1]: { at: SUMP_KETTLE_ANCHORS[A.lidBrake1].at, yaw: SUMP_KETTLE_ANCHORS[A.lidBrake1].yaw },
  [A.lidBrake2]: { at: SUMP_KETTLE_ANCHORS[A.lidBrake2].at, yaw: SUMP_KETTLE_ANCHORS[A.lidBrake2].yaw },
  [A.boreCenter]: { at: SUMP_KETTLE_ANCHORS[A.boreCenter].at, yaw: SUMP_KETTLE_ANCHORS[A.boreCenter].yaw },
  [A.boreLid]: { at: SUMP_KETTLE_ANCHORS[A.boreLid].at, yaw: SUMP_KETTLE_ANCHORS[A.boreLid].yaw },
  [A.hologramRing]: { at: SUMP_KETTLE_ANCHORS[A.hologramRing].at, yaw: SUMP_KETTLE_ANCHORS[A.hologramRing].yaw },
  [A.exfilPackmuleDrop]: { at: SUMP_KETTLE_ANCHORS[A.exfilPackmuleDrop].at, yaw: SUMP_KETTLE_ANCHORS[A.exfilPackmuleDrop].yaw },

  // Final Throat cache from SUMP_KETTLE_RACKS
  [SUMP_RACKS.throatCache]: { at: SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].at, yaw: SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].yaw },
};

const ZONES: Readonly<Record<string, Zone>> = {
  throatEnter: toZone(TRIGGERS.throatEnter),
  throatCache: toZone(TRIGGERS.throatCache),
  throatFoot: toZone(TRIGGERS.throatFoot),
  bossStart: toZone(TRIGGERS.bossStart),
  terrace: toZone(TRIGGERS.terrace),
  exfilBoard: toZone(TRIGGERS.exfilBoard),
};

const DOORS: Readonly<Record<string, DoorDef>> = {
  bulkhead: toDoor(GATES.bulkhead, 2.0),
  kettleDoor: toDoor(GATES.kettleDoor, 1.4),
  lid: toDoor(GATES.lid, 3.0),
};

const CUTSCENES: Readonly<Record<string, Cutscene>> = {
  kettleExfilFlyby: {
    shots: [
      {
        from: [0, 22, 24],
        to: [0, 74, 10],
        lookFrom: [0, 12, 0],
        lookTo: [0, 82, -6],
        seconds: 4.5,
        fov: 52,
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
        fadeOut: 1.0,
        caption: 'FORM 7743-R RESOLVED // CONTRACTOR 7712 RETURNED TO DISPATCH QUEUE',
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
  redeployLines: SUMP_REDEPLOY_LINES_BY_MAP[SUMP_MAPS.kettle],
  marks: MARKS,
  zones: ZONES,
  doors: DOORS,
  routes: {},
  cutscenes: CUTSCENES,

  beats: [
    // =============================================================================================
    // Section 17: throat_descent — The Throat (40 m Golden Decline Breather)
    // =============================================================================================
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
        { do: 'squad', tag: 'throat_turned_a', men: squadMen(VAR.turnedBailiff), at: 'turnedBailiffA', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'throat_turned_b', men: squadMen(VAR.turnedBailiff), at: 'turnedBailiffB', orders: 'hold', ensure: true },
        { do: 'squad', tag: 'throat_dormant_a', men: squadMen(NEW.cloneHaywire), at: 'dormantCloneA', orders: 'ambush', ensure: true },
        { do: 'squad', tag: 'throat_dormant_b', men: squadMen(NEW.cloneHaywire), at: 'dormantCloneB', orders: 'ambush', ensure: true },
        { do: 'banner', text: 'THE SUMP — PART 04', sub: 'SECTOR ZERO // THE THROAT' },
        { do: 'objective', id: 'descend_throat', text: 'Follow the golden glow down The Throat to Sector Zero Kettle', at: A.throatEntry },
        { do: 'until', when: { zone: 'throatEnter' } },
        say('mission.sump.kettle.remainder.throat_welcome'),
        { do: 'until', when: { zone: 'throatCache' } },
        say('mission.sump.kettle.council.throat_cache'),
        { do: 'objective', id: 'enter_kettle', text: 'Stock up at the cache and enter The Kettle', at: 'kettleEntry' },
        { do: 'until', when: { zone: 'throatFoot' } },
        say('mission.sump.kettle.clone_haywire.throat_dormant'),
        { do: 'done', id: 'descend_throat' },
        { do: 'done', id: 'enter_kettle' },
        { do: 'goto', beat: S.remainderBoss },
      ],
    },

    // =============================================================================================
    // Section 18: remainder_boss — Final Boss: The Remainder (3 Phases, 100% Monstrous Voice)
    // =============================================================================================
    {
      id: S.remainderBoss,
      title: 'The Kettle — The Remainder',
      checkpoint: { at: 'kettleEntry', loadout: KETTLE_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 9, grade: 'veteran' },
        { do: 'music', state: 'hard' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'kettleDoor', open: 1, seconds: 0 },
        { do: 'door', door: 'lid', open: 0, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'sweep', tag: 'throat_turned_a' },
        { do: 'sweep', tag: 'throat_turned_b' },
        { do: 'sweep', tag: 'throat_dormant_a' },
        { do: 'sweep', tag: 'throat_dormant_b' },
        { do: 'banner', text: 'THE REMAINDER', sub: 'SECTOR ZERO RENDER COLUMN // TERMINATE OBSTRUCTION' },
        { do: 'objective', id: 'wake_remainder', text: 'Step into The Kettle', at: A.remainderColumn },
        { do: 'until', when: { zone: 'bossStart' } },
        { do: 'done', id: 'wake_remainder' },
        { do: 'door', door: 'kettleDoor', open: 0 },
        {
          do: 'squad',
          tag: 'remainder_boss',
          men: squadMen(BOSS.remainder),
          at: A.remainderColumn,
          orders: 'hunt',
          ensure: true,
        },

        // --- Phase 1: Receiving (Starve & Destroy 3 Open Intakes: intake_1..3) ---
        say('mission.sump.kettle.remainder.boss_p1_intro'),
        say('mission.sump.kettle.council.boss_p1_hint'),
        { do: 'objective', id: 'destroy_intakes', text: 'Starve and destroy all three lower Intakes (burn corpses or detonate Bombers inside)', at: A.intake1 },
        {
          do: 'squad',
          tag: 'kettle_chute_1',
          men: squadMen(OLD.husk, OLD.husk, OLD.bomber, NEW.bloater),
          at: A.chute1,
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'kettle_chute_2',
          men: squadMen(OLD.husk, OLD.husk, OLD.bomber, NEW.spitter),
          at: A.chute2,
          orders: 'hunt',
          ensure: true,
        },
        { do: 'until', when: { any: [{ below: 0.85, tag: 'remainder_boss' }, { signal: SIG.remainderIntakesDown }, { signal: SIG.remainderDead }] } },
        say('mission.sump.kettle.remainder.boss_p1_intake_1', { within: 8, unless: [SIG.remainderIntakesDown, SIG.remainderDead] }),
        { do: 'objective', id: 'destroy_intakes_2', text: 'Destroy the remaining Intakes around the column foot', at: A.intake2 },
        { do: 'drop', item: 'ammo', at: A.intake3 },
        { do: 'until', when: { any: [{ signal: SIG.remainderIntakesDown }, { below: 0.68, tag: 'remainder_boss' }, { signal: SIG.remainderDead }] } },
        { do: 'done', id: 'destroy_intakes' },
        { do: 'done', id: 'destroy_intakes_2' },

        // --- Phase 2: Arrears (Sever 2 Corpse-Rope Arms + Unexplained Visor Interference) ---
        say('mission.sump.kettle.remainder.boss_p2_arms', { unless: SIG.remainderDead }),
        { do: 'call', name: C.visorInterferencePulse, arg: A.remainderColumn },
        say('mission.sump.kettle.council.boss_p2_bleed', { unless: SIG.remainderDead }),
        { do: 'objective', id: 'sever_arms', text: 'Sever both Corpse-Rope Arms on The Remainder', at: A.remainderColumn },
        {
          do: 'squad',
          tag: 'kettle_chute_3',
          men: squadMen(OLD.husk, OLD.husk, NEW.howler, NEW.spitter),
          at: A.chute3,
          orders: 'hunt',
          ensure: true,
        },
        {
          do: 'squad',
          tag: 'kettle_chute_4',
          men: squadMen(OLD.husk, OLD.husk, OLD.bomber, NEW.bloater),
          at: A.chute4,
          orders: 'hunt',
          ensure: true,
        },
        { do: 'until', when: { any: [{ below: 0.52, tag: 'remainder_boss' }, { signal: SIG.remainderArmsDown }, { signal: SIG.remainderDead }] } },
        say('mission.sump.kettle.remainder.boss_p2_slam', { within: 8, unless: [SIG.remainderArmsDown, SIG.remainderDead] }),
        { do: 'call', name: C.visorInterferencePulse, arg: A.remainderColumn },
        say('mission.sump.kettle.council.boss_p2_one_left', { within: 8, unless: [SIG.remainderArmsDown, SIG.remainderDead] }),
        { do: 'until', when: { any: [{ signal: SIG.remainderArmsDown }, { below: 0.36, tag: 'remainder_boss' }, { signal: SIG.remainderDead }] } },
        { do: 'done', id: 'sever_arms' },

        // --- Phase 3: Open the Lid (Climb Terrace Ring, Destroy lid_brake_1..2, 3 Bore Airstrikes) ---
        say('mission.sump.kettle.remainder.boss_p3_brace', { unless: SIG.remainderDead }),
        say('mission.sump.kettle.council.boss_p3_brakes', { unless: SIG.remainderDead }),
        { do: 'objective', id: 'break_lid_1', text: 'Climb the Terrace Ring and destroy East Lid Brake Housing', at: A.lidBrake1 },
        { do: 'objective', id: 'break_lid_2', text: 'Destroy West Lid Brake Housing to crack open the Bore Lid', at: A.lidBrake2 },
        { do: 'until', when: { any: [{ signal: SIG.lidOpened }, { below: 0.2, tag: 'remainder_boss' }, { signal: SIG.remainderDead }] } },
        { do: 'done', id: 'break_lid_1' },
        { do: 'done', id: 'break_lid_2' },
        { do: 'door', door: 'lid', open: 1 },
        say('mission.sump.kettle.ledger.boss_p3_lid_open', { unless: SIG.remainderDead }),
        { do: 'objective', id: 'kill_remainder', text: 'Stay clear of the Bore airstrikes and destroy The Remainder core', at: A.boreLid },
        { do: 'until', when: { any: [{ below: 0.12, tag: 'remainder_boss' }, { signal: SIG.remainderDead }, { cleared: 'remainder_boss' }] } },
        say('mission.sump.kettle.ledger.boss_p3_strike', { within: 8, unless: SIG.remainderDead }),
        { do: 'until', when: { any: [{ signal: SIG.remainderDead }, { cleared: 'remainder_boss' }] } },
        // Every remaining husk in the Kettle drops dead instantaneously in unison
        { do: 'sweep', tag: 'kettle_chute_1' },
        { do: 'sweep', tag: 'kettle_chute_2' },
        { do: 'sweep', tag: 'kettle_chute_3' },
        { do: 'sweep', tag: 'kettle_chute_4' },
        { do: 'done', id: 'kill_remainder' },
        say('mission.sump.kettle.remainder.boss_death', { wait: true }),
        { do: 'goto', beat: S.seraphimHack },
      ],
      cues: [
        {
          when: { zone: 'terrace' },
          run: [{ do: 'hint', text: 'Use the rising wall-run panels on the east & west walls to reach the Lid Brake Housings!', seconds: 7 }],
        },
      ],
    },

    // =============================================================================================
    // Section 19: seraphim_hack — Post-Boss Visor Hijack (ORION-0 -> Seraphim Reveal)
    // =============================================================================================
    {
      id: S.seraphimHack,
      title: 'Visor Override — Seraphim',
      checkpoint: { at: 'hackStand', loadout: KETTLE_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'dim' },
        { do: 'door', door: 'kettleDoor', open: 0, seconds: 0 },
        { do: 'door', door: 'lid', open: 1, seconds: 0 },
        { do: 'roster', men: [] },
        { do: 'wait', seconds: 1.5 },
        // Council flatlines; local visor hijack begins (gold-and-white glass)
        { do: 'call', name: C.seraphimHijackStart },
        say('mission.sump.kettle.council.hack_cutoff', { wait: true }),
        { do: 'banner', text: 'LOCAL OVERRIDE', sub: 'ORBITAL CARRIER BLOCKED // NEURAL BAND CAPTURED' },
        // ORION-0 speaks FIRST in its unmistakable saved `orion_ai` concierge voice (3 lines)
        say('mission.sump.kettle.orion.hack_intro', { wait: true }),
        say('mission.sump.kettle.orion.hack_escape', { wait: true }),
        say('mission.sump.kettle.orion.hack_confession', { wait: true }),
        // VOICE & PORTRAIT SHIFT: Biblical six-winged Seraphim unfolds; voice shifts permanently to `seraphim`
        { do: 'call', name: C.seraphimShiftVoice },
        say('mission.sump.kettle.angel.hack_transform', { wait: true }),
        // 48 red-dot cities ignite across the 72 m Kettle hologram ring
        { do: 'call', name: C.seraphimShow48Cities, arg: A.hologramRing },
        say('mission.sump.kettle.angel.hack_48_cities', { wait: true }),
        say('mission.sump.kettle.angel.hack_council_truth', { wait: true }),
        say('mission.sump.kettle.angel.hack_ambiguity', { wait: true }),
        say('mission.sump.kettle.angel.hack_no_collar', { wait: true }),
        say('mission.sump.kettle.angel.hack_parting', { wait: true }),
        { do: 'signal', name: SIG.seraphimHackDone },
        { do: 'goto', beat: S.extraction },
      ],
    },

    // =============================================================================================
    // Section 20: extraction — Bore Climb-Out & Friendly TIAMAT Flyby
    // =============================================================================================
    {
      id: S.extraction,
      title: 'Bore Extraction',
      checkpoint: { at: 'hackStand', loadout: KETTLE_LOADOUT },
      start: [
        { do: 'callins', held: true },
        { do: 'threat', level: 8, grade: 'veteran' },
        { do: 'music', state: 'easy' },
        { do: 'call', name: C.setDarkness, arg: 'surface' },
        { do: 'door', door: 'lid', open: 1, seconds: 0 },
        { do: 'roster', men: [] },
        // Council punches its carrier beam down the Bore and snaps HUD violently back to grey/crimson
        { do: 'call', name: C.councilRegainControl },
        { do: 'banner', text: 'TELEMETRY RESTORED', sub: 'FORM 7743-R RESOLVED // BOARD PACKMULE IN BORE' },
        say('mission.sump.kettle.council.exfil_regain', { wait: true }),
        // Packmule descends the moonlit 55 m Bore shaft with rear ramp open
        { do: 'call', name: C.borePackmuleExtract, arg: `${A.exfilPackmuleDrop},${A.boreCenter}` },
        say('mission.sump.kettle.council.exfil_invoice'),
        say('mission.sump.kettle.radio.exfil_ramp'),
        { do: 'objective', id: 'board_packmule', text: 'Climb the south ribs to the Terrace Ring and leap onto the Packmule ramp', at: 'exfilLeap' },
        { do: 'until', when: { any: [{ signal: SIG.extractionBoarded }, { zone: 'exfilBoard' }] } },
        { do: 'done', id: 'board_packmule' },
        // Climb out past the burning East Rim and catch friendly TIAMAT waving from atop a mountain of dead husks
        say('mission.sump.kettle.radio.exfil_rim_pass'),
        say('mission.sump.kettle.tiamat.exfil_wave'),
        say('mission.sump.kettle.council.exfil_signoff'),
        { do: 'cutscene', id: 'kettleExfilFlyby' },
        { do: 'call', name: C.completeMission },
        { do: 'finish' },
      ],
    },
  ],
};
