/**
 * Canonical Name Sheet for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Handshake file #1 (owned by Neon Lead N0; read by all Neon & Fable lanes).
 * Every contract, map, mission, section, enemy, boss, speaker, voice, weapon-rack,
 * set-piece anchor, director call, and signal ID lives here as a typed constant.
 * No lane may type a Sump ID string by hand anywhere else.
 */

export const SUMP_FORM_REF = 'Form 7743-R' as const;
export const SUMP_CHAIN_KEY = 'op2.sump.chain' as const;
export const SUMP_SERAPHIM_SEEDED_KEY = 'op2_seraphim_seeded' as const;

export type SumpPart = 1 | 2 | 3 | 4;

/** Four chained contracts (Crossfire pattern: `sump` is the Campaign Menu entry). */
export const SUMP_CONTRACTS = {
  rim: 'sump',
  works: 'sump_works',
  deep: 'sump_deep',
  kettle: 'sump_kettle',
} as const;
export type SumpContractId = (typeof SUMP_CONTRACTS)[keyof typeof SUMP_CONTRACTS];

export const SUMP_PART_CONTRACTS: Readonly<Record<SumpPart, SumpContractId>> = {
  1: SUMP_CONTRACTS.rim,
  2: SUMP_CONTRACTS.works,
  3: SUMP_CONTRACTS.deep,
  4: SUMP_CONTRACTS.kettle,
};

/** Four chained maps (`src/world/map/sumpRim/`, `sumpWorks/`, `sumpDeep/`, `sumpKettle/`). */
export const SUMP_MAPS = {
  rim: 'sump_rim',
  works: 'sump_works',
  deep: 'sump_deep',
  kettle: 'sump_kettle',
} as const;
export type SumpMapId = (typeof SUMP_MAPS)[keyof typeof SUMP_MAPS];

/** Four mission script IDs (`src/campaign/missions/sumpRim.ts`, etc.). */
export const SUMP_MISSIONS = {
  rim: 'sump_rim',
  works: 'sump_works',
  deep: 'sump_deep',
  kettle: 'sump_kettle',
} as const;
export type SumpMissionId = (typeof SUMP_MISSIONS)[keyof typeof SUMP_MISSIONS];

/** All 21 sections across the 4 chained maps (say "sections", never "beats"). */
export const SUMP_SECTIONS = {
  // Part 1 — sump_rim (Surface War & Purely Friendly TIAMAT)
  briefing: 'briefing',
  flyin: 'flyin',
  line: 'line',
  spoil: 'spoil',
  lipJuggernaut: 'lip_juggernaut',
  lipDuel: 'lip_duel',
  haulRamp: 'haul_ramp',

  // Part 2 — sump_works (Rendering Works, Clone Vats & The Misprint)
  intakeLock: 'intake_lock',
  receivingHall: 'receiving_hall',
  vatGallery: 'vat_gallery',
  vatBreach: 'vat_breach',
  dropShaft: 'drop_shaft',

  // Part 3 — sump_deep (Deep Lines, Blackout & Press Hall)
  flareLine: 'flare_line',
  abattoirBridge: 'abattoir_bridge',
  tallowBlackout: 'tallow_blackout',
  theCage: 'the_cage',
  pressHall: 'press_hall',

  // Part 4 — sump_kettle (The Kettle, Remainder Boss, Seraphim Hack & Extraction)
  throatDescent: 'throat_descent',
  remainderBoss: 'remainder_boss',
  seraphimHack: 'seraphim_hack',
  extraction: 'extraction',
} as const;
export type SumpSectionId = (typeof SUMP_SECTIONS)[keyof typeof SUMP_SECTIONS];

export const SUMP_SECTIONS_BY_MAP: Readonly<Record<SumpMapId, readonly SumpSectionId[]>> = {
  [SUMP_MAPS.rim]: [
    SUMP_SECTIONS.briefing,
    SUMP_SECTIONS.flyin,
    SUMP_SECTIONS.line,
    SUMP_SECTIONS.spoil,
    SUMP_SECTIONS.lipJuggernaut,
    SUMP_SECTIONS.lipDuel,
    SUMP_SECTIONS.haulRamp,
  ],
  [SUMP_MAPS.works]: [
    SUMP_SECTIONS.intakeLock,
    SUMP_SECTIONS.receivingHall,
    SUMP_SECTIONS.vatGallery,
    SUMP_SECTIONS.vatBreach,
    SUMP_SECTIONS.dropShaft,
  ],
  [SUMP_MAPS.deep]: [
    SUMP_SECTIONS.flareLine,
    SUMP_SECTIONS.abattoirBridge,
    SUMP_SECTIONS.tallowBlackout,
    SUMP_SECTIONS.theCage,
    SUMP_SECTIONS.pressHall,
  ],
  [SUMP_MAPS.kettle]: [
    SUMP_SECTIONS.throatDescent,
    SUMP_SECTIONS.remainderBoss,
    SUMP_SECTIONS.seraphimHack,
    SUMP_SECTIONS.extraction,
  ],
};

/** Seven brand-new regular zombie/biomass enemies (models by Fable, animations & brains by Neon). */
export const SUMP_NEW_ENEMIES = {
  spitter: 'spitter',
  hound: 'hound',
  butcher: 'butcher',
  bloater: 'bloater',
  cloneHaywire: 'clone_haywire',
  howler: 'howler',
  lurker: 'lurker',
} as const;
export type SumpNewEnemyId = (typeof SUMP_NEW_ENEMIES)[keyof typeof SUMP_NEW_ENEMIES];

/** Two brand-new bosses (models & boss animations by Fable, boss logic by Neon). */
export const SUMP_NEW_BOSSES = {
  misprint: 'misprint',
  remainder: 'remainder',
} as const;
export type SumpNewBossId = (typeof SUMP_NEW_BOSSES)[keyof typeof SUMP_NEW_BOSSES];

/** Variants built on existing character models. */
export const SUMP_VARIANTS = {
  turnedBailiff: 'turned_bailiff',
  damagedTitan: 'damaged_titan',
} as const;
export type SumpVariantId = (typeof SUMP_VARIANTS)[keyof typeof SUMP_VARIANTS];

/** Existing swarm enemy IDs reused across The Sump (no Hive Snipers; Spitters take Drop Shaft ledges). */
export const SUMP_EXISTING_ENEMIES = [
  'husk',
  'bomber',
  'skitter',
  'drone',
  'leaper',
  'burner',
  'stalker',
  'juggernaut',
  'titan',
] as const;

/** Friendly surface vehicle kinds added/re-dressed for Part 1 (`sump_rim`). */
export const SUMP_FRIENDLY_VEHICLES = {
  levy: 'levy',
  docket: 'docket',
} as const;

/** Speaker IDs used in `sump*.lines.ts` (`orion` -> `angel` voice/portrait transition in `seraphim_hack`). */
export const SUMP_SPEAKERS = {
  council: 'council',
  tiamat: 'tiamat',
  radio: 'radio',
  ledger: 'ledger',
  remainder: 'remainder',
  orion: 'orion',
  angel: 'angel',
  cloneHaywire: 'clone_haywire',
} as const;
export type SumpSpeakerId = (typeof SUMP_SPEAKERS)[keyof typeof SUMP_SPEAKERS];

/** Breeze TTS 2 voice IDs (existing + 4 brand-new voices created in Lane N10). */
export const SUMP_VOICES = {
  // Existing saved voices
  council: 'council',
  tiamat: 'desert_tiamat',
  orion: 'orion_ai',
  airLead: 'pilot_serious_atc',
  airRadio: 'desert_radio',
  // Brand-new voices created locally with Breeze TTS 2
  seraphim: 'seraphim',
  remainder: 'sump_remainder',
  ledger: 'sump_ledger',
  cloneHaywire: 'sump_clone',
} as const;

/** Weapon racks & guaranteed pickups across the 4 maps. */
export const SUMP_RACKS = {
  lineHeavy: 'rack_line_heavy',        // Buzzsaw / heavy MG at Line One (Map 1)
  spoilRocket: 'rack_spoil_rocket',    // Rocket Launcher on burnt Docket in Spoil (Map 1)
  vatResupply: 'rack_vat_resupply',    // Resupply cache in Vat Gallery (Map 2)
  dropStakegun: 'rack_drop_stakegun',  // Stakegun on wall-run ledge in Drop Shaft (Map 2)
  flareKiln: 'rack_flare_kiln',        // The Kiln on dead flare crew in Flare Line (Map 3)
  cageAutocannon: 'rack_cage_auto',    // Autocannon in The Cage (Map 3)
  cageLance: 'rack_cage_lance',        // Lance in The Cage (Map 3)
  throatCache: 'rack_throat_cache',    // Final health/armor/ammo cache in The Throat (Map 4)
} as const;
export type SumpRackId = (typeof SUMP_RACKS)[keyof typeof SUMP_RACKS];

/**
 * Canonical named set-piece anchor prefixes/IDs that Fable's `plan.ts` files MUST export
 * and Neon's mission scripts reference by name (never raw coordinates).
 */
export const SUMP_ANCHORS = {
  // Map 1: sump_rim
  rim: {
    pad: 'pad_lz',
    overwatchMast: 'overwatch_mast',
    tiamatEastAnchor: 'tiamat_east_anchor',
    tiamatEastSurge1: 'tiamat_east_surge_1',
    tiamatEastSurge2: 'tiamat_east_surge_2',
    tiamatLeapTarget: 'tiamat_leap_target',
    juggSpawn1: 'jugg_spawn_1',
    juggSpawn2: 'jugg_spawn_2',
    tally1Scrape: 'tally_1_scrape',
    tally2Scrape: 'tally_2_scrape',
    docketWest: 'docket_west',
    docketMid: 'docket_mid',
    docketEast: 'docket_east',
    drainGrating: 'drain_grating',
    burntDocket: 'burnt_docket',
    blastGate: 'blast_gate',
    flyinWaypoints: 'flyin_waypoints',
  },
  // Map 2: sump_works
  works: {
    entryAirlock: 'entry_airlock',
    winchFeed: 'winch_feed',
    winchRepair: 'winch_repair',
    winchTether: 'winch_tether',
    misprintSpawn: 'misprint_spawn',
    vatGlassLeft: 'vat_glass_left',
    vatGlassRight: 'vat_glass_right',
    dropRampBreak: 'drop_ramp_break',
    dropStairEntry: 'drop_stair_entry',
    dropBailiffFall: 'drop_bailiff_fall',
    dropSpitterPerch1: 'drop_spitter_perch_1',
    dropSpitterPerch2: 'drop_spitter_perch_2',
    dropSpitterPerch3: 'drop_spitter_perch_3',
    freightLift: 'freight_lift',
  },
  // Map 3: sump_deep
  deep: {
    flareEntry: 'flare_entry',
    flareFireSpill: 'flare_fire_spill',
    flareCrewBody: 'flare_crew_body',
    abattoirBridge: 'abattoir_bridge',
    lurkerPerches: ['lurker_perch_1', 'lurker_perch_2', 'lurker_perch_3', 'lurker_perch_4'] as const,
    tallowLamps: [
      'tallow_lamp_1', 'tallow_lamp_2', 'tallow_lamp_3', 'tallow_lamp_4',
      'tallow_lamp_5', 'tallow_lamp_6', 'tallow_lamp_7', 'tallow_lamp_8',
    ] as const,
    tallowHoistPoint: 'tallow_hoist_point',
    cageMonitor: 'cage_news_monitor',
    pressTitanHook: 'press_titan_hook',
    pressExitBulkhead: 'press_exit_bulkhead',
  },
  // Map 4: sump_kettle
  kettle: {
    throatEntry: 'throat_entry',
    remainderColumn: 'remainder_column',
    intake1: 'intake_1',
    intake2: 'intake_2',
    intake3: 'intake_3',
    chute1: 'chute_1',
    chute2: 'chute_2',
    chute3: 'chute_3',
    chute4: 'chute_4',
    lidBrake1: 'lid_brake_1',
    lidBrake2: 'lid_brake_2',
    boreCenter: 'bore_center',
    boreLid: 'bore_lid',
    hologramRing: 'hologram_ring',
    exfilPackmuleDrop: 'exfil_packmule_drop',
  },
} as const;

/** Named boss winches (Misprint) and intakes/brakes (Remainder) shared across logic & models. */
export const MISPRINT_WINCHES = ['feed', 'repair', 'tether'] as const;
export type MisprintWinchKind = (typeof MISPRINT_WINCHES)[number];

/** Named weakspot keys (referenced by `docs/notes/sump-models.md` and Neon damage/AI code). */
export const SUMP_WEAKSPOTS = {
  spitterSac: 'sac',
  howlerSpeaker: 'speaker',
  butcherCleaverArm: 'cleaverArm',
  bloaterCysts: 'cysts',
  misprintWinchShutter: 'shutter',
  remainderIntakeMaw: 'maw',
  remainderArmSegment: 'armSegment',
  remainderCore: 'core',
  lidBrakeHousing: 'brake',
} as const;

/** Runtime Sump director calls (`sump.*`) and signals (`sump:*`) across all 4 parts. */
export const SUMP_CALLS = {
  // Chain handoffs
  handoffToWorks: 'sump.handoffToWorks',
  handoffToDeep: 'sump.handoffToDeep',
  handoffToKettle: 'sump.handoffToKettle',
  completeMission: 'sump.completeMission',
  // Map 1: TIAMAT & surface setpieces
  tiamatHoldEastRim: 'sump.tiamatHoldEastRim',
  tiamatLeapRipJugg: 'sump.tiamatLeapRipJugg',
  tiamatReturnEastRim: 'sump.tiamatReturnEastRim',
  // Map 2 & 3: Darkness, fire spill, blackout lamps
  setDarkness: 'sump.setDarkness',
  lampSnapOff: 'sump.lampSnapOff',
  flareFireSpill: 'sump.flareFireSpill',
  bailiffDropAbyss: 'sump.bailiffDropAbyss',
  bailiffHoistHooks: 'sump.bailiffHoistHooks',
  // Map 4: Remainder, Seraphim visor interference & post-boss hijack
  visorInterferencePulse: 'sump.visorInterferencePulse',
  seraphimHijackStart: 'sump.seraphimHijackStart',
  seraphimShiftVoice: 'sump.seraphimShiftVoice',
  seraphimShow48Cities: 'sump.seraphimShow48Cities',
  councilRegainControl: 'sump.councilRegainControl',
  borePackmuleExtract: 'sump.borePackmuleExtract',
} as const;
export type SumpCallName = (typeof SUMP_CALLS)[keyof typeof SUMP_CALLS];

export const SUMP_EXTRA_CALLS = {
  lipDuel: 'sump.lipDuel',
  tiamatRampFarewell: 'sump.tiamatRampFarewell',
  misprintStart: 'sump.misprintStart',
  vatStatsInject: 'sump.vatStatsInject',
  damagedTitanDrop: 'sump.damagedTitanDrop',
  remainderWake: 'sump.remainderWake',
  boreAirstrike: 'sump.boreAirstrike',
  tiamatExfilWave: 'sump.tiamatExfilWave',
  // Staged losses (losses.ts). `bailiffStage` takes which: trench, join, rail, stair, rear, line, snuff, stand, last.
  bailiffStage: 'sump.bailiffStage',
  breachGlass: 'sump.breachGlass',
  muster: 'sump.muster',
} as const;

// Local sound cues from the lamp controller. Neither one gates mission progress.
export const SUMP_POWER = {
  breakers: 'sump:breakers',
  lightsOut: 'sump:lights_out',
} as const;

export const SUMP_SIGNALS = {
  // Staged losses, each sent as the man dies.
  westRailLost: 'sump:west_rail_lost',
  millerCaught: 'sump:miller_caught',
  millerLost: 'sump:miller_lost',
  fireLost: 'sump:fire_lost',
  beaconOneLost: 'sump:beacon_one_lost',
  lastBeaconLost: 'sump:last_beacon_lost',
  /** The whole squad is in the lock or the lift with the player. */
  squadIn: 'sump:squad_in',
  /** Tally Two is on the drain grate. */
  truckAtDrain: 'sump:truck_at_drain',
  /** The repair hoist has put a limb back; the repair winch is gone; the last winch is gone. */
  limbRestored: 'sump:limb_restored',
  repairWinchDown: 'sump:repair_winch_down',
  lastWinchDown: 'sump:last_winch_down',
  firstWinchDown: 'sump:first_winch_down',
  secondWinchDown: 'sump:second_winch_down',
  firstIntakeDown: 'sump:first_intake_down',
  firstArmDown: 'sump:first_arm_down',
  firstStrike: 'sump:first_strike',
  /** The Lip: the player has hit a Juggernaut; a hit that would have killed the player; TIAMAT speaks; the tear. */
  lipHit: 'sump:lip_hit',
  lipSaved: 'sump:lip_saved',
  lipDrop: 'sump:lip_drop',
  tiamatRipDone: 'sump:tiamat_rip_done',
  misprintDown: 'sump:misprint_down',
  dropShaftCleared: 'sump:drop_shaft_cleared',
  blackoutSurvived: 'sump:blackout_survived',
  titanDown: 'sump:titan_down',
  remainderIntakesDown: 'sump:remainder_intakes_down',
  remainderArmsDown: 'sump:remainder_arms_down',
  lidOpened: 'sump:lid_opened',
  remainderDead: 'sump:remainder_dead',
  /** The player held the key to skip it. */
  hackSkipped: 'sump:hack_skipped',
  seraphimHackDone: 'sump:seraphim_hack_done',
  extractionBoarded: 'sump:extraction_boarded',
} as const;
export type SumpSignalName = (typeof SUMP_SIGNALS)[keyof typeof SUMP_SIGNALS];
