/** The one move that names a kill. The score keeper still adds the independent style bonuses. */
import type { KillEvent, WeaponId } from '../core/gameplay';
import type { ExecId } from '../enemies/outpost/executions/scene';
import type { Kind as JuggernautExecution } from '../enemies/juggernaut/scene';
import { THROWBACK } from '../weapons/throwback';
import { SCORE } from './data';

interface Reward { label: string; bonus: number }
const reward = (label: string, bonus: number): Reward => ({ label, bonus });

/** Facts only the attack can know. Keep damage.source intact for perks, credit and the run report. */
const TRICKS = {
  barrel: reward('POWDER KEG', 100),
  tank: reward('TANKED', 125),
  chainBlast: reward('DOMINO EFFECT', 200),
  fuelTank: reward('FUEL CRISIS', 175),
  bellowsLaunch: reward('EJECTED', 125),
  bellowsBowl: reward('WRECKING BALL', 200),
  airborneTarget: reward('CLAY PIGEON', 175),
  shieldPin: reward('HUMAN SHIELD', 175),
  skewer: reward('KEBAB LINE', 175),
  grenadeChain: reward('FUSE BOX', 175),
  wall: reward('WALLBANG', 125),
  launcher: reward('UNDERBARREL', 75),
  smart: reward('SMART MONEY', 75),
  stake: reward('TICKING STAKE', 100),
  thermo: reward('HEAT WAVE', 75),
  napalm: reward('STICKY HEAT', 100),
  phosphorus: reward('WHITE HOT', 100),
  direct: reward('DIRECT HIT', 75),
  quad: reward('FOUR OF A KIND', 100),
  slug: reward('SLUGFEST', 50),
  airburst: reward('RAIN CHECK', 125),
  lanceCombo: reward('BALL LIGHTNING', 175),
  lanceComboSticky: reward('STATIC CLING', 200),
  lanceComboArc: reward('THUNDERHEAD', 200),
  lanceComboImplosion: reward('EVENT HORIZON', 225),
  selfPistol: reward('LAST RESORT', 250),
  punt: reward('FIELD GOAL', 250),
  bat: reward('HOME RUN', 225),
  framePunt: reward('STEEL TOE', 225),
  signedFor: reward('SIGNED FOR', 250),
  puntReturn: reward('PUNT RETURN', 350),
  batReturn: reward('BACK TO THE PITCHER', 325),
  ownGoal: reward('OWN GOAL', 175),
  throwBack: reward('RETURN TO SENDER', THROWBACK.bonusScore),
  airShot: reward('SKEET SHOOTER', 300),
  groundShot: reward('SHORT FUSE', 125),
  puntShot: reward('DROP GOAL', 450),
  batShot: reward('LINE DRIVE', 425),
  throwShot: reward('HOT POTATO', 400),
  rocketShot: reward('INTERCEPTOR', 350),
  shieldBounce: reward('BAD REFLECTION', 200),
  stick: reward('STUCK ON YOU', 150),
  shieldStick: reward('SPECIAL DELIVERY', 225),
  corpseStick: reward('DEAD DROP', 250),
  backKick: reward('REAR VIEW', 125),
  juggle: reward('KEEP IT UP', 200),
  launch: reward('LIFTOFF', 150),
  corpseBowl: reward('DEAD WEIGHT', 250),
  kneeSplat: reward('HARD STOP', 200),
  kneeFlurry: reward('KNEE FLURRY', 250),
  draw: reward('QUICK DRAW', 125),
  thrust: reward('LUNGE', 100),
  claymoreThrust: reward('PIKE THROUGH', 125),
  bayonetHook: reward('REAP', 100),
  bayonetHeavyHook: reward('REAP', 125),
  bayonetDrive: reward('BREAKTHROUGH', 125),
  bayonetCharge: reward('CHARGE!', 150),
  bank: reward('BANK SHOT', 150),
  headHop: reward('CONNECT THE DOTS', 175),
  collateral: reward('TWO FOR ONE', 175),
  throughBody: reward('THROUGH AND THROUGH', 100),
  arc: reward('LIVE WIRE', 100),
};
export type KillTrick = keyof typeof TRICKS;
export function isKillTrick(value: unknown): value is KillTrick {
  return typeof value === 'string' && Object.hasOwn(TRICKS, value);
}

/** Scene bonuses are on top of the once-per-scene execution reward. */
const EXECUTIONS: Record<ExecId | JuggernautExecution, Reward> = {
  pistol: reward('CHIN MUSIC', 75),
  knife: reward('CLOSE SHAVE', 75),
  grenade: reward('PARTING GIFT', 125),
  headRip: reward('HEADHUNTER', 125),
  floorPistol: reward('FINAL NOTICE', 75),
  floorKnife: reward('PINNED DOWN', 75),
  stomp: reward('CURB STOMP', 100),
  katanaStab: reward('RUN THROUGH', 75),
  katanaDraw: reward('FIRST DRAW', 100),
  katanaBehead: reward('OFF THE TOP', 100),
  katanaSkewer: reward('SHISH KEBAB', 100),
  katanaCuts: reward('PAPER CUTS', 125),
  katanaRise: reward('RISING SUN', 100),
  katanaDisarm: reward('DISARMED', 125),
  katanaSpin: reward('SPIN CYCLE', 100),
  katanaFace: reward('FACE LIFT', 100),
  katanaBash: reward('POMMELLED', 75),
  katanaBisect: reward('HALF PRICE', 125),
  katanaYSplit: reward('FORK IN THE ROAD', 150),
  katanaReversal: reward('REVERSE CARD', 150),
  boneSpear: reward('BONE PICKER', 125),
  spearHand: reward('HAND DELIVERED', 100),
  faceDent: reward('DENTAL PLAN', 100),
  headChop: reward('CHOP SHOP', 100),
  backhand: reward('DISMISSED', 125),
  fingerGun: reward("YOU'RE FIRED", 125),
  handshake: reward('SEVERANCE PACKAGE', 150),
  pullStart: reward('SELF STARTER', 175),
  eliteSmash: reward('HARD HEADED', 250),
  elitePress: reward('UNDER REVIEW', 250),
  eliteHeadRip: reward('CLEAN BREAK', 275),
  eliteSlam: reward('HOSTILE TAKEOVER', 275),
  gaffHaymaker: reward('RETURN TO SENDER', 200),
  gaffPiledriver: reward('PERSONNEL DROP', 250),
  gaffRipcord: reward('HEART TO HEART', 250),
  gaffLeash: reward('SHORT LEASH', 250),
  airTakedown: reward('CRASH LANDING', 200),
  whipSnap: reward('WHIPLASH', 175),
  takedownBack: reward('BLIND SPOT', 100),
  takedownStab: reward('BACKSTAB', 100),
  takedownSlit: reward('HUSH MONEY', 100),
  takedownBrute: reward('SLEEPING GIANT', 150),
  claymoreCrownfall: reward('CROWNFALL', 125),
  claymoreUndertow: reward('UNDERTOW', 125),
  claymoreReaper: reward('THE REAPER', 125),
  claymoreSaltire: reward('SALTIRE', 150),
  claymoreBreaker: reward('BREAKER', 100),
  claymoreMillwheel: reward('MILLWHEEL', 125),
  claymoreAnvil: reward('THE ANVIL', 125),
  claymoreStake: reward('HIGH STAKES', 150),
  foursFace: reward('FACEPLANT', 100),
  foursStock: reward('STOCK TAKE', 100),
  foursPistol: reward('DOWN PAYMENT', 100),
  katanaFours: reward('LOW CUT', 100),
  claymoreFours: reward('GROUND SPLITTER', 125),
  furrowRam: reward('BATTERING RAM', 100),
  furrowSwitchback: reward('SWITCHBACK', 125),
  furrowReap: reward('HARVEST TIME', 125),
  furrowLift: reward('HEAVE HO', 150),
  furrowCrosscut: reward('CROSSCUT', 125),
  furrowTriple: reward('TRIPLE TIME', 150),
  furrowTwist: reward('CORKSCREW', 150),
  furrowPin: reward('PINNED', 100),
  furrowChop: reward('BREAK GROUND', 125),
  furrowFours: reward('STAY DOWN', 125),
  backBreaker: reward('BACK BREAKER', 300),
  deadWeight: reward('HEAVY LIFTING', 300),
};

const MOVES: Record<string, Reward> = {
  kick: reward('BOOT CAMP', 75),
  stomp: reward('HEADSTOMP', 150),
  diveKick: reward('DIVE KICK', 125),
  sideKick: reward('FLYING SIDEKICK', 125),
  flyingKnee: reward('FLYING KNEE', 150),
  kneeSolo: reward('FLYING KNEE', 150),
  slideTackle: reward('SLIDE TACKLE', 100),
  legSweep: reward('SWEEP THE LEG', 100),
  roundhouse: reward('ROUNDHOUSE', 100),
  tornado: reward('TORNADO KICK', 125),
  wallKick: reward('WALL KICK', 150),
  kickDash: reward('DASH KICK', 100),
  kickVault: reward('VAULT KICK', 150),
  kickLedge: reward('LEDGE KICK', 150),
  kickBoost: reward('BOOST KICK', 125),
  kickHop: reward('STEPPING STONE', 150),
  kickAxe: reward('AXE KICK', 125),
  kickSpin: reward('SPINNING BACK KICK', 175),
  kickKnee: reward('KNEE STRIKE', 100),
  kickSide: reward('SIDEKICK', 100),
  wallSplat: reward('WALLPAPER', 175),
  bodyBowl: reward('HUMAN BOWLING', 200),
  slam: reward('GROUND POUND', 100),
  sword_slam: reward('EARTH SPLITTER', 125),
  air_assassinate_slam: reward('DEATH FROM ABOVE', 175),
  air_assassinate_blade: reward('FALLING STEEL', 175),
  sword: reward('KATANA CUT', 50),
  sword_stab: reward('SKEWERED', 75),
  sword_heavy: reward('HEAVY METAL', 75),
  sword_cleave: reward('CLEAVER', 100),
  sword_tornado: reward('WHIRLWIND', 125),
  sword_wave: reward('RAZOR WAVE', 125),
  sword_flurry: reward('PIN CUSHION', 125),
  sword_dash_slash: reward('DASH SLASH', 125),
  sword_boost_slash: reward('BOOST SLASH', 150),
  sword_parry: reward('RIGHT BACK AT YOU', 200),
  sword_ricochet: reward('TRICK REFLECTION', 175),
  sword_deflect: reward('DEFLECTED', 150),
  greatsword: reward('CLAYMORE CUT', 50),
  greatsword_stab: reward('BROADSIDE', 75),
  greatsword_heavy: reward('HIGHLAND CHOP', 100),
  greatsword_cleave: reward('LOG SPLITTER', 125),
  greatsword_tornado: reward('WINDMILL', 125),
  greatsword_wave: reward('TIDAL WAVE', 125),
  greatsword_flurry: reward('STEEL STORM', 125),
  knife: reward('SHANKED', 75),
  knife_stab: reward('DEEP CUT', 100),
  fists: reward('KNOCKOUT', 75),
  baton: reward('NIGHT SHIFT', 75),
  baton_stab: reward('GUT CHECK', 100),
  crowbar: reward('PRY BAR', 75),
  crowbar_heavy: reward('FORCED ENTRY', 100),
  shovel: reward('SPADE WORK', 75),
  shovel_heavy: reward('GRAVEDIGGER', 100),
  stealth_takedown: reward('LIGHTS OUT', 150),

  grenade: reward('FRAGGED', 50),
  scramble_pistol: reward('OVERRIDE', 225),
  scramble_grenade: reward('WALKING BOMB', 175),
  scramble_berserk: reward('MUTINY', 150),
  scramble_panic: reward('MELTDOWN', 125),
  scramble_bail: reward('ABANDON SHIP', 125),
  scramble_kamikaze: reward('NOSE DIVE', 200),
  bloodhound: reward('SIC EM', 75),
  strafing_run: reward('FLYBY', 50),
  secondHeart: reward('SECOND WIND', 125),
  blastBoots: reward('BLAST OFF', 125),
  blastBoots_dash: reward('AFTERBURNER', 150),
  slideSpikes: reward('SLIP AND SLIDE', 125),
  hydraulic_limb: reward('HELPING HAND', 175),
  drone: reward('FALLING DEBRIS', 100),
  titan_death: reward('LAST LAUGH', 100),
  spitter_acid: reward('ACID BATH', 100),
  gib: reward('SPARE PARTS', 200),
  wreck: reward('TOTALLED', 100),
  tank_drop: reward('HEAVY DELIVERY', 175),
  wireBomb: reward('WIRE TAP', 125),
  volatile_decoy: reward('BAIT AND SWITCH', 150),
  rocket_wp: reward('PHOSPHORUS', 50),
  rocket_tandem: reward('ONE TWO PUNCH', 75),
  rocket_siege: reward('EVICTION NOTICE', 75),
  kiln_thermite: reward('BURN THROUGH', 75),
  howitzer_cluster: reward('CARPET BOMB', 75),
  satchel_mine: reward('WATCH YOUR STEP', 75),
  satchel_claymore: reward('FRONT TOWARD ENEMY', 75),
  satchel_shaped: reward('COPPER PLATED', 75),
  satchel_tankmine: reward('SPEED BUMP', 100),
  satchel_ied: reward('COLLECT CALL', 75),
  quiver_airburst: reward('CLOUD BURST', 75),
  quiver_braid: reward('CROSS STITCH', 75),
  quiver_braid_far: reward('LONG THREAD', 100),
  quiver_cluster: reward('SCATTERSHOT', 75),
  quiver_flechette: reward('DART BOARD', 75),
  quiver_fuse_impact: reward('TIME BOMB', 75),
  quiver_sam: reward('NO FLY ZONE', 75),
  quiver_sam_flak: reward('FLAK ATTACK', 75),
  quiver_tandem: reward('DOUBLE TROUBLE', 75),
  quiver_thermo: reward('OUT OF BREATH', 75),
  quiver_napalm: reward('SLOW ROAST', 75),
  quiver_arc: reward('PASS IT ON', 75),
  quiver_cryo: reward('COLD CALL', 75),
  quiver_gravity: reward('GROUP HUG', 100),
  quiver_acid: reward('DISSOLVED', 75),
  quiver_ring: reward('SURROUNDED', 75),
  quiver_line: reward('IN GOOD ORDER', 75),
  quiver_fuse: reward('LATE FEE', 75),
  quiver_ram: reward('EXCUSE ME', 100),
  quiver_vent: reward('BEHIND YOU', 125),
  chopper_crash: reward('HARD LANDING', 100),
  door_gun_crash: reward('LAST FLIGHT', 100),
  ac130_crash: reward('MAYDAY', 100),
  ac130_25mm: reward('GUN RUN', 25),
  ac130_40mm: reward('BOMBARDMENT', 25),
  ac130_40mm_ap: reward('ARMOUR CHECK', 25),
  ac130_flak: reward('LEAD RAIN', 25),
  ac130_105mm: reward('BIG BERTHA', 25),
  ac130_wp: reward('SCORCHED EARTH', 25),
  ac130_bomb: reward('BOMBS AWAY', 25),
  throwback_frag: TRICKS.throwBack,
  frag: reward('FRIENDLY FIRE', 125),
  mine: reward('MIND YOUR STEP', 50),
  tripwire: reward('TRIP HAZARD', 75),
  claymore: reward('WRONG WAY', 75),
  mortar: reward('DANGER CLOSE', 50),
  rigged: reward('BOOBY TRAP', 75),
  deadman: reward("DEAD MAN'S SWITCH", 75),
  barrel: TRICKS.barrel,
  tank: TRICKS.tank,
  world_explosion: reward('CHAIN BLAST', 75),
  hazard_chain: TRICKS.chainBlast,
  lava: reward('HOT BATH', 50),
  crusher: reward('FLAT PACK', 75),
  electric: reward('SHORT CIRCUIT', 50),
  structural_collapse: reward('BRING THE HOUSE DOWN', 200),
  chandelier: reward('LIGHTS DOWN', 200),
  glass_breach: reward('BROKEN WINDOW', 125),
  ragdoll_glass: reward('THROUGH THE GLASS', 175),
  elevator_breach: reward('GOING DOWN', 175),
  zipline_snap: reward('CUT THE CORD', 200),
  jp8_pipeline: reward('PIPE DREAM', 150),
  fell: reward('GRAVITY CHECK', 150),
  crash: reward('CRASH AND BURN', 100),
  trample: reward('TRAMPLED', 100),
  bleed: reward('BLED DRY', 50),
  burn: reward('SLOW BURN', 50),
  world_fire: reward('WILDFIRE', 50),
  structure_fire: reward('HOUSE FIRE', 100),
  shack_fire: reward('SMOKED OUT', 100),
  wreck_fire: reward('BURNING WRECK', 100),
  vehicle_blast: reward('SECONDARY BLAST', 100),
  vehicle_ram: reward('HIT AND RUN', 100),
  hydraulic_fling: reward('HUMAN CANNONBALL', 150),
  hydraulic_overload: reward('OVERPRESSURE', 125),
  breach_charge: reward('KNOCK KNOCK', 100),
  cook_off: reward('COOK OFF', 125),
  kineticPlating: reward('KICKBACK', 125),
  deadeye_pierce: reward('DEADEYE', 125),
  chain_storm: reward('CHAIN LIGHTNING', 25),
  chain_reaction: reward('CHAIN REACTION', 25),
  skyfall: reward('SKYFALL', 75),
  drop_pod: reward('EXPRESS DELIVERY', 150),
  sentry: reward('WATCHDOG', 10),
  orbital: reward('FROM ORBIT', 25),
  airstrike: reward('AIR MAIL', 25),
  warthog: reward('STRAFING RUN', 25),
  chopper_cannon: reward('ROTOR WASH', 25),
  chopper_rocket: reward('HELL FROM ABOVE', 25),
  door_gun: reward('OPEN DOOR', 25),
  black_sun: reward('ECLIPSE', 25),
  nuke: reward('GROUND ZERO', 10),
  frame_foot: reward('UNDERFOOT', 75),
  frame_stomp: reward('SEISMIC STOMP', 75),
  frame_charge: reward('BULLDOZER', 100),
  frame_kick: reward('BOOST KICK', 100),
  frame_backhand: reward('BACKHAND', 100),
  frame_shield_bash: reward('SHIELD BASH', 100),
  frame_shield_reflect: reward('REBOUND', 150),
  frame_sword_impale: reward('IMPALED', 100),
  frame_sword_wave: reward('SHOCKWAVE', 75),
};

/** Ordinary gun kills earn the target's base value. A style (even a plain headshot) takes precedence. */
const WEAPON_KILLS: Record<WeaponId, string> = {
  smg: 'SPRAY DOWN', gimlet: 'DRILLED', harrow: 'HARROWED', shear: 'DOUBLE TAP', bodkin: 'NEEDLEWORK',
  flail: 'BELT FED', shotgun: 'BUCKSHOT', thresher: 'THRESHED', deuce: 'DOUBLE BARREL', billhook: 'HOOKED',
  mattock: 'SLUGGED', rocket: 'ROCKET KILL', quiver: 'GUIDED TOUR', mgl: 'GRENADE LAUNCHER', satchel: 'DEMOLITION',
  howitzer: 'SHELL SHOCK', sabot: 'SABOT KILL', awl: 'PUNCTURED', furrow: 'BOLT ACTION', auger: 'BORED THROUGH',
  autocannon: 'CANNON FODDER', judge: 'SENTENCED', rivet: 'RIVETED', ultramag: 'MAGNUM FORCE',
  autoraffica: 'BURST FIRE', tacker: 'TACKED', sprig: 'SPRIG KILL', lance: 'PLASMA BURN',
  autoclave: 'BLOWN AWAY', buzzsaw: 'SAWDUST', piledriver: 'PILEDRIVEN', metalstorm: 'HAILSTORM',
  kiln: 'WELL DONE', stakegun: 'NAILED IT', gaff: 'HARPOONED',
  fists: 'KNOCKOUT', sword: 'KATANA CUT', greatsword: 'CLAYMORE CUT', shovel: 'SPADE WORK', knife: 'SHANKED', baton: 'NIGHT SHIFT', crowbar: 'PRY BAR',
};

export function basicKill(source: string): string {
  if (Object.hasOwn(WEAPON_KILLS, source)) return WEAPON_KILLS[source as WeaponId];
  // Mounted weapons and their variants already identify the vehicle and attack in the source.
  if (/^(frame|emplacement|viper|moto|quad|jackal|aegis|bastion|kestrel|valkyrie|harrier|raptor|hornet|lancer|ac130|gunship|quiver|rocket|satchel)_/.test(source)) {
    return source.replaceAll('_', ' ').toUpperCase();
  }
  return 'ELIMINATED';
}

const SPECIAL = {
  wallHead: reward('X-RAY VISION', 200),
  bankHead: reward('CORNER POCKET', 225),
  doubleHead: reward('SECOND OPINION', 225),
  slideHead: reward('LOW PROFILE', 75),
  runHead: reward('OFF THE WALL', 125),
  airHead: reward('FLYING ACE', 75),
  farHead: reward('PINPOINT', 100),
  closeHead: reward('POINT AND CLICK', 50),
  bayonet: reward('FIX BAYONETS', 100),
  floorBayonet: reward('PIN IT DOWN', 125),
  spall: reward('SPLINTERED', 125),
  bellowsDraw: reward('SUCTION CUP', 125),
  bellowsPunt: reward('BLOWN AWAY', 75),
  shrapnel: reward('CATCH THE RAIN', 100),
  feet: reward('COLD FEET', 75),
  hand: reward('BUTTERFINGERS', 100),
  airTargetHead: reward('PULL!', 250),
  dryIce: reward('COLD SNAP', 150),
  plasma: reward('VAPORIZED', 100),
  roadkill: reward('ROADKILL', 100),
  scramble: reward('TURNCOAT', 100),
  execution: reward('FINISHING BLOW', 75),
  parryBlast: reward('PARRY THE BLAST', 250),
  ricochetBlast: reward('EXPLOSIVE REBOUND', 225),
};

/** Only the host sees some of these details. Send the resulting key with the kill so the guest prices it locally. */
export function killTrick(e: KillEvent): KillTrick | undefined {
  const { damage: d } = e;
  if (d.trick) return d.trick;
  if (d.source === 'burn') {
    if (e.enemy.burnKind === 'napalm') return 'napalm';
    if (e.enemy.burnKind === 'wp') return 'phosphorus';
  }
  // A named move (e.g. a parried rocket) beats generic direct impact and ammo modifiers.
  if (Object.hasOwn(MOVES, d.source) || d.source.startsWith('execute_')) return;
  if (d.blastKind === 'grenade') {
    if (d.source === 'gimlet') return 'launcher';
    if (d.source === 'bodkin') return 'smart';
    if (d.source === 'stakegun') return 'stake';
  }
  if (d.blastKind === 'thermoRocket' || d.blastKind === 'thermobaric') return 'thermo';
  if (d.throughWall && !(d.source === 'auger' && d.type === 'pellet')) return 'wall';
  if (d.shieldMode === 'directBlast') return 'direct';
  if (!e.headshot && e.enemy.frozen <= 0) {
    if (d.shieldMode === 'quadBlast') return 'quad';
    if (d.shieldMode === 'slug') return 'slug';
  }
}

/** Pick one primary reward, most specific first. No time windows or guesses from the currently equipped weapon. */
export function skillshot(e: KillEvent, parked: boolean): Reward | undefined {
  const { damage: d, headshot: head } = e;
  const { source } = d;
  const trick = killTrick(e);
  if (trick) {
    if (head && trick === 'wall') return SPECIAL.wallHead;
    if (head && trick === 'airborneTarget') return SPECIAL.airTargetHead;
    if (head && trick === 'bank') return SPECIAL.bankHead;
    if (head && trick === 'collateral') return SPECIAL.doubleHead;
    return TRICKS[trick];
  }
  if (source.startsWith('execute_')) {
    const id = source.slice(8);
    return Object.hasOwn(EXECUTIONS, id) ? EXECUTIONS[id as keyof typeof EXECUTIONS] : SPECIAL.execution;
  }
  if (source === 'furrow' && d.type === 'slash') return d.region === 'head' ? SPECIAL.floorBayonet : SPECIAL.bayonet;
  if (source === 'sword_parry' && d.type === 'explosive') return SPECIAL.parryBlast;
  if (source === 'sword_ricochet' && d.type === 'explosive') return SPECIAL.ricochetBlast;
  if (Object.hasOwn(MOVES, source)) return MOVES[source];
  if (source.endsWith('_roadkill') || source.endsWith('_ram')) return SPECIAL.roadkill;
  if (source.startsWith('scramble_')) return SPECIAL.scramble;
  if (source === 'auger' && d.type === 'pellet') return SPECIAL.spall;
  if (source === 'autoclave') return d.type === 'shock' ? SPECIAL.bellowsDraw : SPECIAL.bellowsPunt;
  if ((source === 'rocket' || source === 'bodkin') && d.type === 'pellet') return SPECIAL.shrapnel;
  if (d.vaporize) return SPECIAL.plasma;
  if (!head && e.enemy.frozen <= 0) {
    if (d.region === 'handL' || d.region === 'handR') return SPECIAL.hand;
    if (d.region === 'footL' || d.region === 'footR') return SPECIAL.feet;
  }
  if (head && e.enemy.frozen > 0) return SPECIAL.dryIce;
  if (head && !parked) {
    if (e.playerWallRunning) return SPECIAL.runHead;
    if (e.playerSliding) return SPECIAL.slideHead;
    if (e.playerAirborne) return SPECIAL.airHead;
    if (e.distance >= SCORE.longShot) return SPECIAL.farHead;
    if (e.distance <= SCORE.pointBlank) return SPECIAL.closeHead;
  }
}
