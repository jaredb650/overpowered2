/**
 * Every voice line of **TIAMAT**, Council Annihilation Engine (`src/allies/tiamat/lines.ts`).
 *
 * Each line's `id` maps 1:1 to `public/audio/voice/<id>.mp3` (Breeze TTS 2, saved voice `desert_tiamat`) and is listed in
 * `public/audio/voice/manifest.json`. Ids: `tiamat.<group>.<kind>[.<subject>].<n>`, group `combat` (what he does: barked
 * by controller.ts), `banter` (what he sees: barked by banter.ts) or `talk` (answers to the player's E: talk.ts).
 * The `cue` is the delivery direction sent to Breeze with the line. Generator: `tools/out/tiamat-voice/` (see
 * docs/notes/voices.md, "TIAMAT's voice").
 */
import type { Tone } from '../../enemies/commander/adaptations';

/** Kinds barked by controller.ts on his own decisions (the behaviour side). */
export type TiamatCombatKind =
  | 'deploy'
  | 'death'
  | 'eyebeam'
  | 'throw'
  | 'melee'
  | 'vehicle'
  | 'howitzer'
  | 'minigun'
  | 'kill'
  | 'shield_up'
  | 'shield_bash'
  | 'shield_down'
  | 'hurt'
  | 'low_health'
  | 'grudge'
  | 'revenge'
  | 'car_throw'
  | 'car_hit_air'
  | 'car_miss'
  | 'anti_jet'
  | 'aircraft_spotted'
  | 'player_shot'
  | 'rocket_block'
  | 'rocket_catch'
  | 'rocket_return'
  | 'rage'
  | 'jet_swat'
  | 'jet_swat_miss';

/** Kinds he says about what goes on around him (banter.ts). */
export type TiamatBanterKind =
  | 'spot'
  | 'flee'
  | 'surrender'
  | 'cower'
  | 'execute'
  | 'player_multikill'
  | 'player_down'
  | 'player_vehicle'
  | 'player_frame'
  | 'airstrike'
  | 'warthog'
  | 'ac130'
  | 'nuke'
  | 'callin'
  | 'callin_close'
  | 'aircraft_down'
  | 'kill_steal'
  | 'lull'
  | 'wave_start'
  | 'wave_clear'
  | 'idle'
  | 'idle_sit'
  | 'idle_kick'
  | 'idle_clean';

/** His answers when the player presses E at him (talk.ts). */
export type TiamatTalkKind =
  | 'talk_calm'
  | 'talk_fight'
  | 'talk_hurt'
  | 'talk_wrecked'
  | 'talk_shot'
  | 'talk_annoyed'
  | 'talk_order';

export type TiamatLineKind = TiamatCombatKind | TiamatBanterKind | TiamatTalkKind;

/** What a line is about: lets one kind carry targeted variants (a sniper grudge vs a machine-gunner grudge). */
export type TiamatSubject =
  | 'rifleman'
  | 'gunner'
  | 'sniper'
  | 'rocketeer'
  | 'shotgunner'
  | 'juggernaut'
  | 'drone'
  | 'tank'
  | 'car'
  | 'truck'
  | 'heli'
  | 'jet'
  | 'player';

export const TIAMAT_SUBJECTS: readonly TiamatSubject[] = [
  'rifleman', 'gunner', 'sniper', 'rocketeer', 'shotgunner', 'juggernaut', 'drone', 'tank', 'car', 'truck', 'heli', 'jet', 'player',
];

export const TIAMAT_COMBAT_KINDS: readonly TiamatCombatKind[] = [
  'deploy', 'death', 'eyebeam', 'throw', 'melee', 'vehicle', 'howitzer', 'minigun', 'kill', 'shield_up', 'shield_bash',
  'shield_down', 'hurt', 'low_health', 'grudge', 'revenge', 'car_throw', 'car_hit_air', 'car_miss', 'anti_jet',
  'aircraft_spotted', 'player_shot', 'rocket_block', 'rocket_catch', 'rocket_return', 'rage', 'jet_swat', 'jet_swat_miss',
];
export const TIAMAT_BANTER_KINDS: readonly TiamatBanterKind[] = [
  'spot', 'flee', 'surrender', 'cower', 'execute', 'player_multikill', 'player_down', 'player_vehicle', 'player_frame',
  'airstrike', 'warthog', 'ac130', 'nuke', 'callin', 'callin_close', 'aircraft_down', 'kill_steal', 'lull', 'wave_start',
  'wave_clear', 'idle', 'idle_sit', 'idle_kick', 'idle_clean',
];
export const TIAMAT_TALK_KINDS: readonly TiamatTalkKind[] = [
  'talk_calm', 'talk_fight', 'talk_hurt', 'talk_wrecked', 'talk_shot', 'talk_annoyed', 'talk_order',
];

export interface TiamatLine {
  readonly id: string;
  readonly kind: TiamatLineKind;
  readonly text: string;
  readonly tone: Tone;
  /** Direction cue used when generating the voice recording via Breeze TTS 2. */
  readonly cue: string;
  /** Optional target: `bark(kind, origin, force, subject)` prefers lines whose subject matches. */
  readonly subject?: TiamatSubject;
  /**
   * True while the line has no recorded clip yet: subtitles and the comms feed only, no audio is fetched. Every such
   * line is listed in `docs/notes/tiamat-pending-voice.md`; `voice.test.ts` keeps the two in step. Remove the flag when
   * the clip is in `public/audio/voice/manifest.json`.
   */
  readonly textOnly?: true;
}

// ---- Delivery cues (Breeze `instruction`) ------------------------------------------------------------------------------
const ROAR = 'thunderous roaring alien warlord battle bark, booming bass, very loud';
const GLEE = 'gleeful booming warlord laughter, cruel delight, very loud';
const SCORN = 'booming contemptuous mockery, theatrical sneer, loud';
const FURY = 'furious snarling rage, booming metallic roar, shouting';
const SKY = 'apoplectic personal hatred, roaring furious shout at an aircraft overhead';
const PAIN = 'outraged booming grunt of pain turning into fury, shouting';
const SMUG = 'smug booming theatrical boast, deep chuckling, loud';
const GRUFF = 'gruff booming impatience, loud and dismissive';
const LORE = 'booming conversational alien warlord, amused and grand, loud';
const BOSS = 'booming superior officer scolding a subordinate, loud and contemptuous';

type Entry = string | readonly [text: string, tone?: Tone, cue?: string];

/** One block: every line of one kind (and subject), numbered in order from `from`. */
function block(
  group: 'combat' | 'banter' | 'talk',
  kind: TiamatLineKind,
  subject: TiamatSubject | null,
  tone: Tone,
  cue: string,
  entries: readonly Entry[],
  from = 1,
): TiamatLine[] {
  const idKind = kind.startsWith('talk_') ? kind.slice(5) : kind;
  const base = `tiamat.${group}.${idKind}${subject ? `.${subject}` : ''}`;
  return entries.map((e, i) => {
    const [text, t, c] = typeof e === 'string' ? [e] : e;
    const line: TiamatLine = { id: `${base}.${from + i}`, kind, text, tone: t ?? tone, cue: c ?? cue };
    return subject ? { ...line, subject } : line;
  });
}

const C = (kind: TiamatCombatKind, subject: TiamatSubject | null, tone: Tone, cue: string, entries: readonly Entry[], from = 1) =>
  block('combat', kind, subject, tone, cue, entries, from);
const B = (kind: TiamatBanterKind, subject: TiamatSubject | null, tone: Tone, cue: string, entries: readonly Entry[]) =>
  block('banter', kind, subject, tone, cue, entries);
const T = (kind: TiamatTalkKind, tone: Tone, cue: string, entries: readonly Entry[]) => block('talk', kind, null, tone, cue, entries);

/** The first 25 lines (voiced before this bank grew): kept word for word so their clips still match. */
const ORIGINAL_LINES: readonly TiamatLine[] = [
  { id: 'tiamat.combat.deploy.1', kind: 'deploy', text: 'TIAMAT has descended! Try not to get crushed under my boots, little contractor!', tone: 'smug', cue: 'booming theatrical alien warlord arrival, laughing arrogantly' },
  { id: 'tiamat.combat.deploy.2', kind: 'deploy', text: 'Behold perfection in gunmetal and flesh! Step aside and witness real carnage!', tone: 'smug', cue: 'grandiose booming roar, manic pride and mockery' },
  { id: 'tiamat.combat.deploy.3', kind: 'deploy', text: 'You actually called me down here?! Good! I was bored of watching through satellites!', tone: 'irritated', cue: 'booming impatient ogre warlord, delighted by violence' },
  { id: 'tiamat.combat.eyebeam.1', kind: 'eyebeam', text: 'Stare into the furnace! Twin ocular incineration!', tone: 'cracked', cue: 'maniacal roaring battle cry, unhinged fury' },
  { id: 'tiamat.combat.eyebeam.2', kind: 'eyebeam', text: 'Look into my eyes, insects! Burn to ash!', tone: 'cracked', cue: 'thunderous snarling rage, booming metallic roar' },
  { id: 'tiamat.combat.eyebeam.3', kind: 'eyebeam', text: 'Double red beam! Let us see what melts first!', tone: 'smug', cue: 'gleeful maniacal warlord roar, booming bass' },
  { id: 'tiamat.combat.throw.1', kind: 'throw', text: 'Fly, little meat-sack! See how far you bounce!', tone: 'smug', cue: 'delighted mocking warlord laugh while hurling someone' },
  { id: 'tiamat.combat.throw.2', kind: 'throw', text: 'Catch your friend, vermin! He is coming in hot!', tone: 'smug', cue: 'booming theatrical mockery, laughing maliciously' },
  { id: 'tiamat.combat.throw.3', kind: 'throw', text: 'Hold still! You make an excellent bowling ball!', tone: 'smug', cue: 'gleeful savage amusement, deep roaring voice' },
  { id: 'tiamat.combat.throw.4', kind: 'throw', text: 'Off you go! Tell the sky TIAMAT sent you!', tone: 'cracked', cue: 'booming triumphant laugh, hurling a soldier across the map' },
  { id: 'tiamat.combat.melee.1', kind: 'melee', text: 'Out of my way, vermin! Scatter like chaff!', tone: 'irritated', cue: 'thunderous roaring swipe, furious booming contempt' },
  { id: 'tiamat.combat.melee.2', kind: 'melee', text: 'Too close! Taste my siege claw!', tone: 'cracked', cue: 'ferocious roaring battle bark, heavy snarling anger' },
  { id: 'tiamat.combat.melee.3', kind: 'melee', text: 'Ha! Look at them fly! Soft little creatures!', tone: 'smug', cue: 'booming cruel laughter, mocking delight' },
  { id: 'tiamat.combat.vehicle.1', kind: 'vehicle', text: 'A tin can?! Watch me flip it like a pancake!', tone: 'smug', cue: 'booming amused scorn, roaring with delight' },
  { id: 'tiamat.combat.vehicle.2', kind: 'vehicle', text: 'Cute armor! Upside down it goes!', tone: 'smug', cue: 'mocking thunderous boast, playful warlord menace' },
  { id: 'tiamat.combat.vehicle.3', kind: 'vehicle', text: 'Scrap metal! Flip the whole convoy!', tone: 'cracked', cue: 'roaring furious glee, booming metallic rage' },
  { id: 'tiamat.combat.howitzer.1', kind: 'howitzer', text: 'One hundred and five millimetres of Council courtesy!', tone: 'smug', cue: 'grandiose theatrical booming announcement' },
  { id: 'tiamat.combat.howitzer.2', kind: 'howitzer', text: 'Shoulder artillery! Deleting that entire grid square!', tone: 'irritated', cue: 'booming commanding warlord bark, arrogant fury' },
  { id: 'tiamat.combat.minigun.1', kind: 'minigun', text: 'Eat thirty millimetres of high-explosive brass!', tone: 'cracked', cue: 'maniacal roaring war cry over heavy gunfire' },
  { id: 'tiamat.combat.minigun.2', kind: 'minigun', text: 'Spin it up! Turn them into confetti!', tone: 'smug', cue: 'gleeful roaring violence, booming bass voice' },
  { id: 'tiamat.combat.kill.1', kind: 'kill', text: 'Magnificent! Look at the red mist!', tone: 'smug', cue: 'booming theatrical admiration of carnage, deep laughing' },
  { id: 'tiamat.combat.kill.2', kind: 'kill', text: 'Try to keep up, little meat-puppet! I am carrying this whole operation!', tone: 'irritated', cue: 'arrogant booming mockery aimed at his contractor ally' },
  { id: 'tiamat.combat.death.1', kind: 'death', text: 'Impossible! This chassis will be rebuilt—and I will flatten this entire sector!', tone: 'cracked', cue: 'furious booming alien warlord roar cut off by static' },
  { id: 'tiamat.combat.death.2', kind: 'death', text: 'Critical hull breach?! Remember this, vermin—TIAMAT does not stay buried!', tone: 'irritated', cue: 'outraged thunderous growl fading into radio static' },
];

// =========================================================================================================================
// COMBAT: what he does (controller.ts barks these)
// =========================================================================================================================
export const TIAMAT_COMBAT_LINES: readonly TiamatLine[] = [
  ...ORIGINAL_LINES,

  // ---- More of the original kinds ----
  ...C('deploy', null, 'smug', SMUG, [
    'TIAMAT is here! Everyone else can go home!',
    'Stand back, little contractor! The grown-ups have arrived!',
    'Somebody called for a warlord?! Here I am!',
  ], 4),
  ...C('death', null, 'cracked', 'furious booming roar collapsing into static', [
    'No! Not in front of the contractor!',
  ], 3),
  ...C('eyebeam', null, 'cracked', ROAR, [
    'Laser eyes! Look away! Too late!',
    'Staring contest! I win!',
    'Hot eyes! Very hot eyes!',
  ], 4),
  ...C('eyebeam', 'heli', 'cracked', SKY, ['Eyes up! Burn, rotor-pig!', 'I will cut your blades off with my eyes!']),
  ...C('eyebeam', 'jet', 'cracked', SKY, ['Fly through my eyes, sky coward!']),
  ...C('eyebeam', 'sniper', 'smug', SCORN, ['You looking at me, sniper? I am looking back!']),
  ...C('eyebeam', 'tank', 'smug', GLEE, ['Let us see you melt, tank!']),
  ...C('throw', null, 'smug', GLEE, ['Throwing practice!', 'Bowling time!'], 5),
  ...C('throw', 'rifleman', 'smug', GLEE, ['Up you go, little rifleman!']),
  ...C('throw', 'gunner', 'smug', GLEE, ['Machine gunner! Spray from up there!']),
  ...C('throw', 'sniper', 'smug', GLEE, ['Sniper! Now you have the high ground!']),
  ...C('throw', 'rocketeer', 'smug', GLEE, ['Rocket man! Fly like your rockets!']),
  ...C('throw', 'shotgunner', 'smug', GLEE, ['You wanted close? Now you want far!']),
  ...C('throw', 'juggernaut', 'cracked', ROAR, ['Heavy one! Still flies!']),
  ...C('melee', null, 'irritated', FURY, ['Swat!', 'Get off my boots!'], 4),
  ...C('vehicle', null, 'smug', GLEE, ['Flip!'], 4),
  ...C('vehicle', 'car', 'smug', GLEE, ['Little car! Upside down!']),
  ...C('vehicle', 'truck', 'smug', GLEE, ['Gun truck! Roll over!']),
  ...C('vehicle', 'tank', 'cracked', ROAR, ['Tank! Belly up like a beetle!']),
  ...C('howitzer', null, 'smug', ROAR, ['Shell out!', 'Artillery! Duck, contractor!', 'One hundred and five! Fire!'], 3),
  ...C('howitzer', 'tank', 'smug', SMUG, ['A shell for the tank! Special delivery!']),
  ...C('minigun', null, 'cracked', ROAR, [
    'Spin up! Spray and pray! I do not pray!',
    'Thirty millimetre lullaby!',
    'Hold still! I am counting holes!',
  ], 3),
  ...C('minigun', 'heli', 'cracked', SKY, ['Spin up! Shoot down the rotor-pig!', 'Lead in the sky! Fall, helicopter!']),
  ...C('minigun', 'jet', 'cracked', SKY, ['Thirty millimetres in your face, jet!']),
  ...C('kill', null, 'smug', GLEE, ['Next!', 'Too easy!', 'Another one for the pile!', 'Ha! Pulp!'], 3),
  ...C('kill', 'sniper', 'smug', GLEE, ['No more sniper!']),
  ...C('kill', 'rocketeer', 'smug', GLEE, ['Rocket man, out of rockets!']),
  ...C('kill', 'gunner', 'smug', GLEE, ['Machine gunner, jammed forever!']),
  ...C('kill', 'shotgunner', 'smug', GLEE, ['Shotgun? Shot. Gone.']),
  ...C('kill', 'juggernaut', 'cracked', ROAR, ['Big one down! Bring me a bigger one!']),
  ...C('kill', 'drone', 'smug', GLEE, ['Drone swatted!']),
  ...C('kill', 'tank', 'smug', GLEE, ['Tank opened like a tin!']),
  ...C('kill', 'heli', 'cracked', SKY, ['Helicopter dead! Best day!']),

  // ---- Tower shield ----
  ...C('shield_up', null, 'smug', BOSS, [
    'Shield up! Get behind me, little contractor!',
    'Wall of TIAMAT! Hide, small one!',
    'Shields! Let them waste their bullets!',
    'Behind the shield! That is not advice, that is an order!',
    'Raise the wall! Knock knock, insects! Nobody is home!',
  ]),
  ...C('shield_up', 'rocketeer', 'irritated', ROAR, ['Rockets! Shield up! Bounce them!']),
  ...C('shield_up', 'sniper', 'irritated', SCORN, ['Sniper! Shoot the wall, coward!']),
  ...C('shield_up', 'gunner', 'smug', SCORN, ['Machine gun! Shield up! Rattle away!']),
  ...C('shield_up', 'tank', 'irritated', ROAR, ['Tank shell incoming! Shield!']),
  ...C('shield_bash', null, 'cracked', ROAR, [
    'Knock knock!',
    'Shield to the face!',
    'Flattened! Like paperwork!',
    'Charge! Out of my road!',
    'Ha! Doormat!',
  ]),
  ...C('shield_bash', 'juggernaut', 'cracked', ROAR, ['Big armour, big fall!']),
  ...C('shield_bash', 'tank', 'cracked', GLEE, ['Ram the tank! Ha! Dented!']),
  ...C('shield_bash', 'shotgunner', 'smug', SCORN, ['Point blank? My blank is bigger!']),
  ...C('shield_down', null, 'smug', SMUG, [
    'Shield down. Enough hiding. Time to hurt them.',
    'Down it goes! Now we play rough!',
    'Shield away! I am bored of defence!',
    'Fold the wall! TIAMAT attacks!',
  ]),

  // ---- Getting hurt ----
  ...C('hurt', null, 'irritated', PAIN, [
    'Ow! You will pay for that!',
    'Who did that?!',
    'A dent! A dent in TIAMAT!',
    'That stung! Now I am angry!',
    'Scratch my paint, I scratch your face off!',
  ]),
  ...C('hurt', 'rifleman', 'irritated', PAIN, ['Rifle bullets? Pebbles! Annoying pebbles!']),
  ...C('hurt', 'gunner', 'irritated', PAIN, ['Stop rattling at me, machine gunner!']),
  ...C('hurt', 'sniper', 'irritated', PAIN, ['A sniper pricked me! Where are you, needle man?!', 'Sniper! Hiding on a hill like a coward!']),
  ...C('hurt', 'rocketeer', 'irritated', PAIN, ['Rocket to the face! Rude!', 'Who brought rockets?! I want his arms!']),
  ...C('hurt', 'shotgunner', 'smug', SCORN, ['A shotgun? Up close? Brave. Stupid, but brave.']),
  ...C('hurt', 'juggernaut', 'cracked', PAIN, ['The big one hits back! Good!']),
  ...C('hurt', 'drone', 'irritated', PAIN, ['A drone bit me! A flying toaster bit me!']),
  ...C('hurt', 'tank', 'irritated', PAIN, ['Tank shell! Right in the chest plate!', 'That tank just signed its own scrap papers!']),
  ...C('hurt', 'car', 'irritated', PAIN, ['Run me over? I am not a speed bump!']),
  ...C('hurt', 'truck', 'irritated', PAIN, ['A truck hit me! A truck!']),
  ...C('hurt', 'heli', 'cracked', SKY, ['The helicopter shot me! The helicopter!', 'Rotor-pig! You dare?!']),
  ...C('hurt', 'jet', 'cracked', SKY, ['A jet?! Strafing TIAMAT?! Come down and say that!']),
  ...C('hurt', 'player', 'irritated', BOSS, ['Friendly fire, little contractor?! I will remember that.']),
  ...C('low_health', null, 'rattled', 'booming warlord, badly damaged but defiant, shouting through pain', [
    'Chassis failing! TIAMAT does not fail!',
    'Hull breach! Fine! I fight better angry!',
    'Warning lights everywhere! I like red!',
    'I am leaking! Somebody will pay for the oil!',
    'Low on everything except rage!',
  ]),
  ...C('low_health', 'heli', 'cracked', SKY, ['Shot down by a helicopter? Never! Never!']),

  // ---- The unit that hurt him most ----
  ...C('grudge', null, 'irritated', FURY, ['You. Yes, you. You are first.', 'I remember faces. I remember yours.']),
  ...C('grudge', 'rifleman', 'irritated', SCORN, ['You with the rifle! You just volunteered!', 'Little rifleman. Little grave.']),
  ...C('grudge', 'gunner', 'irritated', FURY, ['Machine gunner! Keep spraying! I am coming for the hose!', 'You and your bullet hose! Mine is bigger!']),
  ...C('grudge', 'sniper', 'irritated', FURY, ['Sniper! I see your glint! Run!', 'Hiding on the ridge, sniper? I am bringing the ridge down!']),
  ...C('grudge', 'rocketeer', 'cracked', FURY, ['Rocket man! I will feed you your tube!', 'You fired a rocket at TIAMAT. Last mistake.']),
  ...C('grudge', 'shotgunner', 'irritated', SCORN, ['Shotgun! You want close? I am coming close!', 'You wanted point blank. Here comes point blank.']),
  ...C('grudge', 'juggernaut', 'smug', SMUG, ['Big man in big armour! Let us see who folds!', 'Juggernaut! Finally, something my size! Almost.']),
  ...C('grudge', 'drone', 'irritated', SCORN, ['That drone! Buzz buzz! Swat!', 'Flying trash! Get down here!']),
  ...C('grudge', 'tank', 'cracked', FURY, ['That tank! Out of the can, sardines!', 'Tank! I am going to peel you!']),
  ...C('grudge', 'car', 'irritated', SCORN, ['That little car! I will crumple it like a letter!', 'Buggy! Stop driving in circles and die!']),
  ...C('grudge', 'truck', 'irritated', FURY, ['Gun truck! You are my next throw!', 'That truck! I will put it on its roof!']),
  ...C('grudge', 'heli', 'cracked', SKY, ['Helicopter! You! I hate you most of all!', 'Rotor-pig! I am coming for your blades!']),
  ...C('grudge', 'jet', 'cracked', SKY, ['That jet! Come back here and fight on the ground!', 'Fast little sky coward! I will catch you!']),
  ...C('grudge', 'player', 'irritated', BOSS, [
    'Contractor! You hurt me more than the enemy did! Impressive. Stop it.',
    'Little contractor, you are on my list now. The short list.',
  ]),

  // ---- Killing it ----
  ...C('revenge', null, 'smug', GLEE, ['Debt collected!', 'That is what you get!']),
  ...C('revenge', 'rifleman', 'smug', GLEE, ['Rifleman cancelled!', 'Pew pew, no more!']),
  ...C('revenge', 'gunner', 'smug', GLEE, ['Hose off! Machine gunner, retired!', 'Who is spraying now? Nobody!']),
  ...C('revenge', 'sniper', 'smug', GLEE, ['Sniper squashed! Hide from that!', 'Look through your scope now! Oh. No head.']),
  ...C('revenge', 'rocketeer', 'smug', GLEE, ['Rocket man, grounded!', 'No more rockets for you. No more anything!']),
  ...C('revenge', 'shotgunner', 'smug', GLEE, ['Close enough for you?!', 'Shotgun, meet claw. Claw wins.']),
  ...C('revenge', 'juggernaut', 'cracked', ROAR, ['Big armour, big crunch!', 'Juggernaut? Jugger-not!']),
  ...C('revenge', 'drone', 'smug', GLEE, ['Swatted!', 'Drone, meet ground!']),
  ...C('revenge', 'tank', 'smug', GLEE, ['Tank opened! Who wants sardines?!', 'Scrap! Lovely scrap!']),
  ...C('revenge', 'car', 'smug', GLEE, ['Car crumpled!', 'Parking ticket! Permanent!']),
  ...C('revenge', 'truck', 'smug', GLEE, ['Truck totalled!', 'Gun truck? Gun wreck!']),
  ...C('revenge', 'heli', 'cracked', 'ecstatic booming triumph, roaring laughter at a burning helicopter', [
    'Down you come, rotor-pig! Ha ha ha!',
    'Helicopter killed! Best day! Best day!',
  ]),
  ...C('revenge', 'jet', 'cracked', 'ecstatic booming triumph, roaring laughter at a falling jet', [
    'Jet down! Who is fast now?!',
    'Sky coward, swatted out of the sky!',
  ]),

  // ---- Throwing cars and tanks (subject: the aircraft he throws at, or the thing he throws) ----
  ...C('car_throw', null, 'cracked', ROAR, ['Catch!', 'Special delivery!', 'Heads up! Way up!']),
  ...C('car_throw', 'heli', 'cracked', SKY, ['Helicopter! Catch this car!', 'Fly into this, rotor-pig!', 'Here comes a car to the face, helicopter!']),
  ...C('car_throw', 'jet', 'cracked', SKY, ['Jet! Have a car!', 'Outrun this, sky coward!']),
  ...C('car_throw', 'tank', 'cracked', ROAR, ['Sixty tonnes of tank! Airmail!', 'Tank goes up! Way up!']),
  ...C('car_throw', 'truck', 'cracked', ROAR, ['Truck! Airborne!']),
  ...C('car_throw', 'car', 'cracked', ROAR, ['Car! Up you go!']),
  ...C('car_hit_air', null, 'smug', GLEE, ['Ha! Swatted out of the sky!', 'Direct hit! Car beats helicopter!', 'Ha ha! Who needs missiles?!']),
  ...C('car_hit_air', 'heli', 'cracked', 'ecstatic booming triumph, roaring laughter', ['Helicopter down! With a car! A car!', 'Rotor-pig, meet bumper!']),
  ...C('car_hit_air', 'jet', 'cracked', 'ecstatic booming triumph, roaring laughter', ['I hit a jet with a car! Write that down!', 'Jet down! Air superiority, TIAMAT style!']),
  ...C('car_miss', null, 'irritated', FURY, ['Bah! Next one!', 'Missed! The car was defective!', 'Hold still, you flying coward!', 'Wind! It was the wind!']),

  // ---- Aircraft ----
  ...C('anti_jet', null, 'cracked', SKY, [
    'Come down here, coward!',
    'Eyes up! Burn, jet!',
    'Fly lower! I dare you!',
    'You are fast. I am angrier!',
    'Pilots! I hate pilots!',
  ]),
  ...C('aircraft_spotted', null, 'irritated', SKY, ['Aircraft! I hate aircraft!']),
  ...C('aircraft_spotted', 'heli', 'irritated', SKY, [
    'Helicopter! Oh, I hate helicopters!',
    'Rotors! I hear rotors! Somebody is about to die!',
    'A helicopter! Flying is cheating!',
    'Get down here, rotor-pig!',
  ]),
  ...C('aircraft_spotted', 'jet', 'irritated', SKY, [
    'Jet! Fast little coward!',
    'A jet in my sky! My sky!',
    'Fighter jet! Come down and fight like a tank!',
    'I hear a jet! Somebody hold my gun!',
  ]),
  ...C('aircraft_spotted', 'drone', 'irritated', SCORN, ['Drone! Flying toaster!']),

  // ---- The player shooting him ----
  ...C('player_shot', null, 'irritated', BOSS, [
    'Watch the paint, contractor! Point it at the enemy!',
    'Ha! Testing my armour? Hit harder!',
    'That tickles! Save your ammo for them!',
    'My armour costs more than your entire sector! Aim forward!',
    'Wrong target, little contractor!',
    'Shoot me again and I will use you as a club!',
    'Friendly fire is still fire!',
    'I am on your side! Mostly!',
  ]),
];

// =========================================================================================================================
// BANTER: what he sees (banter.ts barks these)
// =========================================================================================================================
export const TIAMAT_BANTER_LINES: readonly TiamatLine[] = [
  // ---- Seeing each kind of enemy near him ----
  ...B('spot', 'rifleman', 'smug', SCORN, [
    'Riflemen. How quaint.',
    'More little riflemen! Line up!',
    'Rifles! You brought rifles to a TIAMAT fight!',
  ]),
  ...B('spot', 'gunner', 'smug', SCORN, [
    'Machine gunner! Spraying like a garden hose!',
    'Look at the machine gunner! All noise, no aim!',
    'A machine gun nest! I love nests! I stomp nests!',
  ]),
  ...B('spot', 'sniper', 'irritated', SCORN, [
    'Sniper on the ridge! I see your little glint!',
    'A sniper! Hiding! Typical!',
    'Sniper, contractor! Keep moving! I can stand still, you cannot!',
  ]),
  ...B('spot', 'rocketeer', 'smug', SCORN, [
    'Rocket men! Shoulders full of fireworks!',
    'Rocketeer! Point that tube at me, I dare you!',
    'Rockets! Keep your head down, little contractor!',
  ]),
  ...B('spot', 'shotgunner', 'smug', SCORN, [
    'Shotgun boys! They want to get close! Let them!',
    'Shotguns! Cute! Come closer, cuties!',
  ]),
  ...B('spot', 'juggernaut', 'smug', SMUG, [
    'Juggernaut! A real one! Mine!',
    'Big armoured fellow! Leave him for TIAMAT!',
    'A juggernaut! Finally, a toy that does not break on the first throw!',
  ]),
  ...B('spot', 'drone', 'irritated', SCORN, ['Drones! Buzzing little pests!', 'Flying toasters inbound!']),
  ...B('spot', 'tank', 'smug', GLEE, [
    'A tank! Oh, I love tanks! They are like presents!',
    'Tank! Leave it to me, little contractor! Tanks are mine!',
    'Tank rolling in! I am going to open it like a gift!',
  ]),
  ...B('spot', 'car', 'smug', SCORN, ['Buggy! Look at it go!', 'A little car! Toy cars for the toy army!']),
  ...B('spot', 'truck', 'smug', SCORN, ['Gun truck! I call the truck!', 'Technical incoming! Some idiot welded a gun to a truck!']),
  ...B('spot', 'heli', 'irritated', SKY, [
    'Helicopter! I hate it already!',
    'Rotor-pig in the air! Somebody give me something to throw!',
    'A helicopter. Flying around like it owns the sky. It does not!',
  ]),
  ...B('spot', 'jet', 'irritated', SKY, ['Jet overhead! Show-off!', 'Jets! Cowards with wings!']),

  // ---- Broken enemies near him ----
  ...B('flee', null, 'smug', GLEE, [
    'Running? Run faster!',
    'Look at them run! Ha!',
    'Yes! Run! Tell your friends about TIAMAT!',
    'Flee, insects! Flee!',
    'Retreat? There is no retreat from TIAMAT!',
  ]),
  ...B('surrender', null, 'smug', SCORN, [
    'Surrender? Pathetic. Contractor, you take him. I do not do paperwork.',
    'Hands up? That just makes you a bigger target!',
    'Kneeling already? I have not even started!',
    'Another one gives up. They always give up.',
    'On your knees! Good! Stay small!',
  ]),
  ...B('cower', null, 'smug', SCORN, [
    'Look at this one shaking! Adorable!',
    'Hiding your head will not help. I can see the rest of you.',
    'Crying? Do not cry. It makes you slippery.',
  ]),
  ...B('execute', null, 'smug', GLEE, [
    'Ha! Cold, contractor! I like you a little more now.',
    'No prisoners! Finally, someone sensible!',
    'Mercy is for clerks!',
  ]),

  // ---- The player ----
  ...B('player_multikill', null, 'smug', 'grudging booming respect mixed with mockery, loud', [
    'Not bad, little contractor! Not TIAMAT, but not bad!',
    'Three at once?! Who taught you that? Me. I taught you.',
    'Ha! The little one bites!',
    'Show-off! Good! Do it again!',
    'Acceptable! Barely! Do more!',
    'You are stealing my kills, contractor! Stop it! No, do not stop.',
  ]),
  ...B('player_down', null, 'irritated', BOSS, [
    'Contractor down! Get up! I did not say you could rest!',
    'Up, little contractor! Dying is for the enemy!',
    'Is that it? Get up! The Council paid for that clone!',
    'Get up! I am not carrying you!',
    'On your feet! That is an order! See? I give orders!',
  ]),
  ...B('player_vehicle', null, 'smug', SMUG, ['Nice ride! Do not scratch it!']),
  ...B('player_vehicle', 'car', 'smug', SMUG, ['Nice little car! Crash it into them!']),
  ...B('player_vehicle', 'truck', 'smug', SMUG, ['Drive the truck into them! Ha!']),
  ...B('player_vehicle', 'tank', 'smug', GLEE, ['Look at the little contractor in a big tank!', 'A tank! Good! Now you are almost useful!']),
  ...B('player_vehicle', 'heli', 'cracked', SKY, ['A helicopter?! You traitor! Get down from there!', 'You fly now?! I am ashamed of you!']),
  ...B('player_vehicle', 'jet', 'cracked', SKY, ['A jet?! Contractor! We do not fly! We stomp!']),
  ...B('player_frame', null, 'smug', SMUG, ['The Frame! A little metal suit! Look, we match!', 'Ha! You climbed into a can! Cute!']),

  // ---- The player's call-ins ----
  ...B('airstrike', null, 'irritated', SKY, [
    'Airstrike! Show-offs in the sky!',
    'Air support! Why do they get wings?!',
    'Careful where you drop those, contractor!',
  ]),
  ...B('warthog', null, 'irritated', SKY, ['The Warthog! That ugly plane! Fine, it is useful!', 'Gun plane! I hate it a little less than the others!']),
  ...B('ac130', null, 'irritated', SKY, ['Gunship overhead! Tell it to aim away from TIAMAT!', 'Flying artillery! Bah! Mine is on my shoulder!']),
  ...B('nuke', null, 'cracked', 'manic booming disbelief turning into delight, roaring laughter', [
    'A nuke?! Little contractor! Have you lost your mind?! I love it!',
    'Nuke! Duck! I mean you! I do not duck!',
  ]),
  ...B('callin', null, 'smug', SMUG, ['Call-in? Fine! More toys!', 'Calling for help? I am the help!']),
  ...B('callin_close', null, 'irritated', FURY, [
    'Watch where you drop that! That nearly hit TIAMAT!',
    'Your air support just singed my horns!',
    'Contractor! Tell your pilots I have their names!',
  ]),
  ...B('aircraft_down', null, 'cracked', 'ecstatic booming triumph, roaring laughter', [
    'Aircraft down! Beautiful!',
    'Burn, sky trash! Burn!',
    'Another one falls out of the sky! I love gravity!',
  ]),
  ...B('kill_steal', null, 'irritated', GRUFF, ['Kill stealer! Hmph! Good shot.']),
  ...B('kill_steal', 'tank', 'irritated', GRUFF, ['You stole my tank! I was going to open that!']),
  ...B('kill_steal', 'truck', 'irritated', GRUFF, ['That truck was mine!']),
  ...B('kill_steal', 'heli', 'smug', SMUG, ['You shot down the helicopter? Good. Fine. I wanted it.']),

  // ---- Lulls and rounds ----
  ...B('lull', null, 'irritated', GRUFF, [
    'Quiet. Too quiet. I hate quiet.',
    'Where did everyone go? Come back! I was having fun!',
    'Bored now. Somebody attack us.',
    'Is it over? It cannot be over. I am not tired.',
    'Contractor, find me more enemies. That is not an order. It is a craving.',
  ]),
  ...B('wave_start', null, 'smug', ROAR, [
    'Here they come! Finally!',
    'Another wave! Line them up!',
    'More insects! Good!',
    'Next round! I do not count, I crush!',
  ]),
  ...B('wave_clear', null, 'smug', SMUG, [
    'Wave cleared! I did most of it!',
    'Done! I did seventy percent. You did the rest. The small rest.',
    'Clear! Bring the next ones!',
    'That is it? Tell them to send their best!',
  ]),
  ...B('idle', null, 'smug', LORE, [
    'My left knee servo squeaks. Nobody tell the Council.',
    'I could crush this whole valley. I am being polite.',
    'The Council says I must not eat prisoners. The Council is no fun.',
    'Smell that? That is victory. And some diesel.',
    'I am humming. Warlords may hum.',
  ]),
];

// =========================================================================================================================
// TALK: answers to the player's E (talk.ts picks the pool)
// =========================================================================================================================
export const TIAMAT_TALK_LINES: readonly TiamatLine[] = [
  ...T('talk_calm', 'smug', LORE, [
    'What? I am busy being magnificent.',
    'Speak, little contractor. Quickly. I am a busy warlord.',
    'You want advice? Shoot the ones still moving.',
    'The Council built me from nine species and a tank. You were built from leftovers.',
    'I was a general before they gave me the cannon. Now I am a general with a cannon.',
    'I hate aircraft. Did I mention? I hate aircraft. Flying is cheating.',
    'Helicopters. Loud, fragile, smug. Like clerks with rotors.',
    'I have a thirty millimetre arm, a siege claw and a shoulder howitzer. You have one gun. Sad.',
    'The Office of Societal Compliance sends me forms. I eat the forms.',
    'Madam Secretary says I may not announce the Council. I announce it anyway. Loudly.',
    'You are a clone, little contractor. So am I. But I am a much bigger clone.',
    'When they print you again, ask for more muscle.',
    'Advice: walk behind me. Things in front of me die.',
    'I do not sleep. I idle angrily.',
    'My eyes shoot lasers. Yours leak. That is the difference between us.',
    'Stay close. Not that close. I step on things.',
    'You are my subordinate. Remember that. Salute. Fine, do not salute.',
    'The Council values you at a very reasonable price. I am priceless.',
    'The Salt King sat on a throne inside an airplane. I hate airplanes even more now.',
    'Someday they might point me at you, little contractor. I will make it quick. Probably.',
    'I have thrown a tank. I have thrown a truck. Do not make me throw you.',
    'Ask me again later. Or never. Never is good.',
    'Your armour is cardboard. Mine is ceramite. Do the maths.',
    'Questions? File them with the Council. They love forms.',
    'Jets are just helicopters that are scared to stop. I hate them both.',
    'The best part of a helicopter is the crash.',
  ]),
  ...T('talk_fight', 'irritated', GRUFF, [
    'Not now! I am busy killing!',
    'Talk later! Shoot now!',
    'You want to chat?! In this?!',
    'Contractor! Gun! Enemy! Use them!',
    'Busy! Ask the enemy. They have time. Not much.',
    'Not now, I am counting corpses!',
    'Less talking! More shooting!',
  ]),
  ...T('talk_hurt', 'rattled', 'booming warlord in pain, short-tempered and loud', [
    'Do not look at me! It is a flesh wound! A metal wound!',
    'I am fine! I am leaking, but fine!',
    'Not now. I am angry and on fire.',
    'If you have a repair kit, give it. If not, go away.',
    'Hurt? TIAMAT does not get hurt. TIAMAT gets furious.',
    'Go away, contractor. I am bleeding oil and patience.',
  ]),
  ...T('talk_wrecked', 'smug', SMUG, [
    'Did you see that?! Tell me you saw that!',
    'Ha! Did you count them? I lost count! Seven? Twelve?',
    'Magnificent, yes? You may praise me.',
    'Look at the pile! I made that pile!',
    'You want an autograph? I sign with my boot.',
    'That is how TIAMAT does it. Take notes.',
  ]),
  ...T('talk_shot', 'irritated', BOSS, [
    'You shot me and now you want to talk?!',
    'First you shoot me, then you chat? Bold.',
    'Talk to me after you shoot me? I will talk with my claw.',
    'Apologise. Now. Loudly.',
    'I remember who shoots me, contractor. Everyone I remember is dead. Except you. For now.',
    'No. Go away. You shot me.',
  ]),
  ...T('talk_annoyed', 'irritated', 'booming exasperated warlord losing patience, shouting', [
    'What?! What?! What?!',
    'Stop poking me!',
    'Again? I am not a vending machine!',
    'Press that button once more and I will throw you.',
    'You are like a fly. A talking fly.',
    'Do you not have enemies to kill?',
    'I am counting. One more time and you fly.',
    'Enough! Go away, little contractor!',
  ]),
  ...T('talk_order', 'smug', 'booming superior officer laughing off an order from a subordinate, loud', [
    'I do not take orders! I give them!',
    'You? Ordering me? Ha ha ha ha!',
    'Request denied. Request laughed at.',
    'Did the little contractor just give TIAMAT an order? Adorable.',
    'I outrank you by nine species and a cannon.',
    'No. Next question.',
    'Orders come down, little contractor. Not up.',
    'File a form. In triplicate. Then I will ignore it.',
    'I take orders from the Council. And barely.',
    'You want me to do what? No. I will do the opposite, louder.',
  ]),
];


// =========================================================================================================================
// THE UPGRADE: rockets, rage, jets, loafing about. Text only until the clips are recorded (`textOnly`, see TiamatLine).
// =========================================================================================================================
const DELIGHT = 'booming gleeful warlord, delighted showing off, loud';
const AFFRONT = 'booming outraged warlord, personally offended, loud';
const SLOPPY = 'lazy booming warlord muttering to himself, relaxed and amused, medium loudness';

/** Marks lines as not yet voiced. */
const textOnly = (lines: readonly TiamatLine[]): TiamatLine[] => lines.map(l => ({ ...l, textOnly: true as const }));

export const TIAMAT_UPGRADE_COMBAT_LINES: readonly TiamatLine[] = textOnly([
  // ---- Blocking a rocket with the tower shield ----
  ...C('rocket_block', null, 'smug', DELIGHT, [
    'Rocket? Meet wall!',
    'Boom! On my shield! Tickles!',
    'Is that all? I have been hit harder by paperwork!',
    'Shield: one. Rocket: zero!',
  ]),
  ...C('rocket_block', 'rocketeer', 'smug', SCORN, ['Rocket man! You spent your one rocket on my shield!', 'You aimed at TIAMAT? Bold. Wrong, but bold!']),
  ...C('rocket_block', 'tank', 'smug', SCORN, ['Tank shell on the shield! Try a bigger one!', 'A cannon ball! Cute! Dented the paint, no more!']),
  ...C('rocket_block', 'heli', 'irritated', SKY, ['Helicopter rockets! Bounce off, rotor-pig!']),
  ...C('rocket_block', 'jet', 'irritated', SKY, ['Jet missile! On my shield! Come back and try again!']),
  ...C('rocket_block', 'player', 'irritated', AFFRONT, ['Your rocket, little contractor?! On my shield?! Aim at THEM!', 'Friendly rocket on the wall! Watch where you point that tube!']),

  // ---- Catching one in the siege claw ----
  ...C('rocket_catch', null, 'cracked', DELIGHT, [
    'Got it! Hold still, little rocket!',
    'Caught! Look, I am holding a bomb!',
    'Mine now! Thank you for the gift!',
    'Ha! In the claw!',
  ]),
  ...C('rocket_catch', 'rocketeer', 'smug', GLEE, ['Rocket man, you threw me a present!', 'Caught your rocket! Do you want it back? You will get it back!']),
  ...C('rocket_catch', 'tank', 'cracked', GLEE, ['A tank shell! In my hand! Ha ha ha!', 'I am holding a tank shell! Tell no one how heavy it is!']),
  ...C('rocket_catch', 'heli', 'cracked', SKY, ['Snatched from the sky! Rotor-pig, your rocket is mine!']),
  ...C('rocket_catch', 'jet', 'cracked', SKY, ['A jet missile! Caught like a ball! Come here, jet!']),
  ...C('rocket_catch', 'player', 'smug', DELIGHT, ['Your rocket! I will use it better than you!', 'Little contractor, I caught your rocket! Do you see how good I am?']),

  // ---- Throwing it back ----
  ...C('rocket_return', null, 'cracked', ROAR, [
    'Return to sender!',
    'Special delivery! Postage paid!',
    'Take it back! I do not accept gifts!',
    'Your rocket! Catch!',
  ]),
  ...C('rocket_return', 'rocketeer', 'smug', GLEE, ['Rocket man! Here is your rocket! Open it!']),
  ...C('rocket_return', 'tank', 'cracked', GLEE, ['Tank! Eat your own shell!']),
  ...C('rocket_return', 'heli', 'cracked', SKY, ['Helicopter! Your own rocket! Fall down!', 'Back up the sky it goes! Burn, rotor-pig!']),
  ...C('rocket_return', 'jet', 'cracked', SKY, ['Jet! Your missile is coming back for you!', 'Fast jet, faster rocket! Goodbye!']),
  ...C('rocket_return', 'player', 'smug', DELIGHT, ['Your rocket, thrown better! Watch and learn!', 'Contractor! I improved your rocket! It has arms now!']),

  // ---- Rage ----
  ...C('rage', null, 'cracked', 'screaming apocalyptic warlord rage, voice cracking and booming, deafening', [
    'ENOUGH! Now I am ANGRY!',
    'You wanted TIAMAT? Now you get ALL of TIAMAT!',
    'Warnings off! Safeties off! EVERYTHING off!',
    'I was holding back! I was being NICE!',
    'No more shield! No more mercy! No more PATIENCE!',
    'My chassis is broken! So is my temper! RUN!',
    'RED! EVERYTHING IS RED! I LOVE IT!',
    'I will tear this whole sector out by the roots!',
    'Come closer! I want to be the last thing you see!',
    'Rage mode! There is no off switch! I checked!',
    'Fear me properly this time!',
    'The Council built me for this! Hold on, little contractor, it gets loud!',
  ]),

  // ---- Leaping at a low jet ----
  ...C('jet_swat', null, 'cracked', SKY, [
    'Come down from there!',
    'Too low, jet! Got you!',
    'Caught the sky coward! Crunch!',
    'You flew in MY airspace! Gotcha!',
    'Jet in the claw! Look at it wriggle!',
    'Eat dirt, jet! Eat all of it!',
    'I can jump, little jet! Nobody told you I could jump!',
    'Fast? Not fast enough! SLAM!',
    'Falling out of the sky! My favourite weather!',
    'One jet, torn out of the clouds! Applause!',
    'Hands off the sky! It is mine!',
    'Who is scared now, jet?!',
  ]),
  ...C('jet_swat_miss', null, 'irritated', SKY, [
    'Missed! The jet was too fast! Cowardly flying!',
    'Come back! I was not finished!',
    'Hold still, jet! You are ruining my jump!',
    'That landing was deliberate! Ignore it!',
    'Bah! My knees! Cheating jet!',
    'Too high! I meant to miss! Mostly!',
    'Do not laugh, contractor! He cheated!',
    'Next time you do not get away! Next time!',
    'Hit the ground instead! Rude ground!',
    'Fast little sky coward! I will remember the stripes on your wings!',
  ]),
]);

export const TIAMAT_UPGRADE_BANTER_LINES: readonly TiamatLine[] = textOnly([
  // ---- Sitting on a wreck between waves ----
  ...B('idle_sit', null, 'smug', SLOPPY, [
    'This wreck is my throne. The Salt King had a plane, I have a truck.',
    'Sit. Rest. Ignore the oil dripping on my leg.',
    'Good wreck. Very sturdy. Someone did a nice job destroying it.',
    'A king needs a seat. The seat does not need to be good.',
    'Do not tell the Council I am sitting down. I am inspecting.',
    'My knees creak. It is not age. It is gravity being rude.',
    'I would nap, but I do not sleep. I stare angrily at nothing instead.',
    'Wake me when more enemies arrive. I am not sleeping. I am resting my rage.',
    'Look at me, little contractor. Warlord at ease. Fear the stillness.',
    'This armchair used to be a tank. Now it is mine.',
  ]),

  // ---- Kicking bodies ----
  ...B('idle_kick', null, 'smug', SLOPPY, [
    'Still warm! Kick!',
    'This one is in the way. I will fix that.',
    'Football! Terrible football! They have no bounce!',
    'Tidying up! Paperwork says clear the field!',
    'Are you dead? Are you? Kick. Yes. Dead.',
    'Over the wall with you! Distance counts!',
    'Little meat-sack. Little meat-sock!',
    'I was bored. You were available.',
    'That is for the dent in my shin!',
    'One for the Council! Two for me!',
  ]),

  // ---- Cleaning his claw ----
  ...B('idle_clean', null, 'irritated', SLOPPY, [
    'Blood in the hinge. Again. Always in the hinge.',
    'A claw this size takes polish. Polish takes patience. I have neither.',
    'Between the fingers! They hide between the fingers!',
    'I should have a servant for this. Maintenance, bring me a rag! No one? Fine.',
    'Shining my claw! Look at it gleam! Who is the shiny one? Me!',
    'Ceramite does not chip. It only looks sad when dirty.',
    'Someone left a helmet in my knuckle. Rude.',
    'Wipe, wipe, wipe. I conquer worlds and I do laundry.',
    'Do you want to hold my cleaning cloth, contractor? No? Smart.',
    'I keep the claw clean for the next ones. Very polite of me.',
  ]),
]);

/** Every line he has, in every group. */
export const TIAMAT_LINES: readonly TiamatLine[] = [
  ...TIAMAT_COMBAT_LINES,
  ...TIAMAT_BANTER_LINES,
  ...TIAMAT_TALK_LINES,
  ...TIAMAT_UPGRADE_COMBAT_LINES,
  ...TIAMAT_UPGRADE_BANTER_LINES,
];

/** The lines that still have no recorded clip (subtitles only). */
export const TIAMAT_TEXT_ONLY_LINES: readonly TiamatLine[] = TIAMAT_LINES.filter(l => l.textOnly);

/** The words Breeze is given for a line: his name spoken as a word, not spelled out. */
export function tiamatSpoken(text: string): string {
  return text.replace(/TIAMAT/g, 'Tiamat').replace(/—/g, ', ');
}

const BY_KIND = new Map<TiamatLineKind, TiamatLine[]>();
const BY_KIND_SUBJECT = new Map<string, TiamatLine[]>();
const ALL_OF_KIND = new Map<TiamatLineKind, TiamatLine[]>();
for (const line of TIAMAT_LINES) {
  let all = ALL_OF_KIND.get(line.kind);
  if (!all) ALL_OF_KIND.set(line.kind, (all = []));
  all.push(line);
  if (line.subject) {
    const key = `${line.kind}|${line.subject}`;
    let list = BY_KIND_SUBJECT.get(key);
    if (!list) BY_KIND_SUBJECT.set(key, (list = []));
    list.push(line);
  } else {
    let list = BY_KIND.get(line.kind);
    if (!list) BY_KIND.set(line.kind, (list = []));
    list.push(line);
  }
}

/** True when `kind` has lines written for `subject` itself (not only the generic fallback). */
export function tiamatHasTargeted(kind: TiamatLineKind, subject: TiamatSubject): boolean {
  return (BY_KIND_SUBJECT.get(`${kind}|${subject}`)?.length ?? 0) > 0;
}

/** Lines for a kind: the subject's own lines when it has any, else the kind's generic lines. */
export function tiamatPool(kind: TiamatLineKind, subject?: TiamatSubject | null): readonly TiamatLine[] {
  if (subject) {
    const targeted = BY_KIND_SUBJECT.get(`${kind}|${subject}`);
    if (targeted && targeted.length > 0) return targeted;
  }
  const generic = BY_KIND.get(kind);
  if (generic && generic.length > 0) return generic;
  // A kind with only targeted lines and no match: any line of the kind.
  return ALL_OF_KIND.get(kind) ?? [];
}

/**
 * Stateful picker: shuffles each pool and deals it out, so no line repeats until its pool is used up, and never the same
 * line twice in a row across a reshuffle.
 */
export class TiamatLinePicker {
  private readonly decks = new Map<readonly TiamatLine[], TiamatLine[]>();
  private readonly lastByPool = new Map<readonly TiamatLine[], TiamatLine>();

  pick(kind: TiamatLineKind, subject?: TiamatSubject | null): TiamatLine {
    return this.deal(tiamatPool(kind, subject));
  }

  /** Deal the next line from any fixed pool. */
  deal(pool: readonly TiamatLine[]): TiamatLine {
    if (pool.length <= 1) return pool[0]!;
    let deck = this.decks.get(pool);
    if (!deck || deck.length === 0) {
      deck = pool.slice();
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = deck[i]!;
        deck[i] = deck[j]!;
        deck[j] = t;
      }
      // Dealt from the end: keep the line just said away from the end of the fresh deck.
      const last = this.lastByPool.get(pool);
      if (last && deck[deck.length - 1] === last) {
        const t = deck[0]!;
        deck[0] = deck[deck.length - 1]!;
        deck[deck.length - 1] = t;
      }
      this.decks.set(pool, deck);
    }
    const line = deck.pop()!;
    this.lastByPool.set(pool, line);
    return line;
  }
}
