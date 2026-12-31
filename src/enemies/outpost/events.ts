/**
 * What the Outpost tells the rest of the game. Other systems listen; nothing here knows who.
 *
 *   enemy:surrendered, enemy:executed   the Geneva Suggestion
 *   enemy:backshot                      back-shot rewards. Emitted after the damage, for score and feedback
 *   comms:line                          the on-screen feed and, later, the recorded voices
 *   enemy:broken, enemy:escaped, squad:broken, dread:spike   style scoring, the HUD and The Commander
 *   enemy:wounded                       section 14.6's style labels, once per man per zone, with what it pays
 *   enemy:condition                     a man moved between section 14.1's conditions
 *   prisoner:grabbed, questioned, freed, refused, rearmed   what became of a man who gave up
 *   prisoner:cuffed, secured            the capture and the drone (airlift.ts)
 */
import type * as THREE from 'three';
import type { DamageInfo } from '../../core/contracts';
import type { DamageResult, EnemyInstance, KillEvent } from '../../core/gameplay';
import type { Condition, ZoneId } from '../wounds/rules';

/** The keys an Elite speaks by (the `<key>` of `ch.elite.<key>.…`). */
export type EliteKey =
  | 'spot' | 'order' | 'formationHold' | 'fanOut' | 'gapFire' | 'flank' | 'cutOff' | 'shieldDown' | 'comradeDown' | 'rescueGo'
  | 'rescueHopeless' | 'rescueUp' | 'painSelf' | 'burnSelf' | 'burnBreach' | 'burnScream' | 'extinguish' | 'mercyShot' | 'rallyRegular'
  | 'deserterWarn' | 'deserterComply' | 'deserterShot' | 'vipEscort' | 'lastAlive' | 'questioned' | 'killPlayer' | 'reload'
  | 'grenadeOut' | 'grenadeIn' | 'adaptFire' | 'adaptFlash' | 'adaptExplosive' | 'adaptSniper' | 'adaptMelee' | 'adaptVertical'
  | 'adaptCamp' | 'adaptAir' | 'adaptShield' | 'advisorKick' | 'advisorDive' | 'advisorSmoke' | 'advisorLast' | 'advisorTeamWiped'
  // The Elite specialists' own calls (elite/specialists.ts).
  | 'preach' | 'preacherDown' | 'directorLock' | 'directorMark' | 'directorDown' | 'gunSetup' | 'gunSet' | 'eyeLock' | 'eyeFlush'
  | 'eyeDown' | 'twinsLink' | 'twinFrenzy' | 'twinSpent' | 'grabbed';
export type EliteConcept = `el${Capitalize<EliteKey>}`;

export type CommsKind =
  | 'contact' | 'lost' | 'noise' | 'manDown' | 'leaderDown' | 'takingCommand' | 'medic' | 'reloading' | 'moving' | 'covering'
  | 'flanking' | 'frag' | 'flash' | 'breach' | 'fallback' | 'regroup' | 'fear' | 'panic' | 'surrender' | 'fix' | 'squadGone'
  | 'hit' | 'dying' | 'beg' | 'scream' | 'rescue' | 'lastStand' | 'order' | 'ally'
  | 'pinning' | 'flushing' | 'rushing' | 'cutoff' | 'ambushSet' | 'spring' | 'opening' | 'wounded' | 'dry' | 'refused' | 'hostage' | 'clearShot' | 'obey' | 'behindUs'
  // The squad comms system's own (docs/design/squad-comms.md).
  | 'ack'
  | 'plateHeld' | 'plateGone' | 'pierced' | 'artery' | 'gut' | 'limbLost' | 'downed'
  | 'set' | 'playerHit'
  | 'rocketOut' | 'gunDown' | 'hold'
  // The regular troops' subtypes (variants/): their own calls, and what the others say of them.
  | 'tubeOut' | 'smokeOut' | 'cannonOut' | 'runnerGo' | 'doubleGo' | 'patchGo' | 'patchDone' | 'tieOff' | 'medicLost' | 'wardUp' | 'wardGone' | 'spotCall' | 'sniperMove' | 'kindNear' | 'kindNearReply' | 'kindDown' | 'kindNet' | 'kindNetReply'
  | 'contactReport' | 'copy' | 'status' | 'squadWiped' | 'sayAgain' | 'radioCheck' | 'radioLost' | 'radioGrab'
  | 'flee' | 'holdout' | 'fakeOut' | 'revenge' | 'taunt'
  // A cornered man with his pistol at his own head (flight.ts `selfFrame`): his personality's own words, said over anything.
  | 'selfEnd'
  | 'habit'
  | 'shieldUp' | 'stackOn' | 'shieldPush' | 'breakOut' | 'shieldFlanked' | 'shieldDown' | 'merge'
  // Combined-arms vehicle, ordnance, and air-ground pilot radio concepts.
  | 'vehSpotted' | 'ordnance' | 'vehHijack' | 'vehRoadkill' | 'vehAir' | 'vehArmor' | 'groundAirCall'
  | 'airInbound' | 'airStrike' | 'airDogfight' | 'airEvade' | 'airDown' | 'airSplash'
  // A burnt man's own words (gore overhaul 2, stage 3d; enemies/burnt.ts): only he says them, between his screams and sobs.
  | 'burnFire' | 'burnWP' | 'burnDown' | 'burnLast'
  // Squad chatter 2, part A: what his body lets him say (chatter/condition.ts).
  | 'helmetHeld' | 'helmetGone' | 'dazed' | 'cleared'
  | 'captiveTell' | 'captiveLie' | 'captiveNone' | 'cuffed' | 'lifted' | 'recruitJoin' | 'recruitSorry'
  // Squad chatter 2, part B: the steps of the conversations (chatter/conversations.ts).
  | 'rescueReply' | 'rescueBait' | 'escortGo' | 'dragStart' | 'dragYelp' | 'treating' | 'revived' | 'thanks' | 'cantStandLie' | 'dontLie'
  | 'rescuerKilled' | 'patientDied' | 'saviorDied' | 'savedDied'
  | 'youGood' | 'youGoodReply' | 'hesGood'
  | 'ownGoalReport' | 'ownGoalObject' | 'ownGoalInsist' | 'fragKilled' | 'fragKilledReply' | 'watchThrow' | 'thenMove' | 'whoThrew' | 'blameEnemy'
  | 'backBlast' | 'backBlastReply'
  | 'whereIsHe' | 'hereHeIs' | 'anyoneSee' | 'negative' | 'habitHint'
  | 'soundOff' | 'soundUp' | 'soundOffDead'
  | 'pushback' | 'thatsAnOrder' | 'fineGoing'
  | 'reloadAgain' | 'reloadAgainReply' | 'revengeAnswer' | 'resume'
  // Squad chatter 2, part C: noticing the player's gear and tricks (chatter/notice.ts).
  | 'notice' | 'noticeAsk' | 'noticeAnswer' | 'noticeAfter' | 'radioNotice' | 'radioNoticeReply' | 'radioNoticeMore'
  | 'gearSwitch' | 'gearBack' | 'gearBackReply' | 'gearCount' | 'gearCountReply' | 'holdStill'
  | 'coopCount' | 'coopCountReply' | 'coopSame' | 'coopSameReply'
  // Squad chatter 2, part D: witnessed moments (chatter/witness.ts).
  | 'deathSeen' | 'deathSeenReply' | 'callinSeen' | 'callinAsk' | 'callinAnswer' | 'callinRadio' | 'callinRadioReply'
  | 'hazardWarn' | 'hazardJoke' | 'hazardReply' | 'bodiesSeen' | 'stuckOnYou' | 'stuckWhat' | 'stuckAfter'
  | 'prisonerSeen' | 'prisonerAsk' | 'prisonerAnswer' | 'momentSeen' | 'momentReply'
  // The flamethrower (chatter/fire.ts, outpost/fireFear.ts): a friend catching fire, begging not to go near, "Kill him now!".
  | 'fireWatch' | 'fireWatchReply' | 'fireBeg' | 'fireRush' | 'fireRefuse' | 'fireForce' | 'fireGo'
  // The sword's arc (notice.ts), grenades sent back (chatter/returns.ts), grenade etiquette (conversations.ts).
  | 'meleeTurn' | 'meleeTurnReply' | 'grenadeBack' | 'grenadeBackReply' | 'throwSorry' | 'throwAngry'
  // Squad chatter 2, stage 5: quiet moments (chatter/quiet.ts), wave arrivals and the Office (chatter/arrivals.ts).
  | 'smallTalk' | 'smallTalkReply' | 'smallTalkMore' | 'smallTalkEnd' | 'smallTalkCut'
  | 'heardThat' | 'heardReply' | 'checkIt' | 'allClear' | 'bodyFound'
  | 'waveBrief' | 'waveBriefAsk' | 'waveBriefAnswer' | 'waveBriefMore'
  | 'officeSpot' | 'officeReply'
  // Talking to each other 2 (2026-12-04): the answers a fight is made of (comms.ts CHAIN).
  | 'checkIn' | 'checkInReply' | 'pressure' | 'pressureReply' | 'steady' | 'steadyReply' | 'waitUp' | 'keepUp' | 'getBack' | 'refuseBack'
  | 'eyesOn' | 'dyingReply' | 'dyingLast' | 'fixAck' | 'backUp' | 'spareMag' | 'magThanks' | 'lostReply' | 'playerHitReply'
  | 'welcomeBack' | 'dazedReply' | 'surrenderSeen' | 'griefAck'
  // Endless Humans Overtime (overtime/netTalk.ts): the troopers' rows and General Whitcombe's own on the net (`voice: gwhit`).
  | 'otHandover' | 'otHandoverHush' | 'otAuthOrder' | 'otAuthReply' | 'otAuthReply2' | 'otBrief' | 'otBriefAsk' | 'otBriefAnswer'
  | 'otBriefMore' | 'otNetAsk' | 'otNetReply' | 'otNetCall' | 'otNetAnswer' | 'otNetClose' | 'otOrder' | 'otOrderAck' | 'otFear'
  | 'otFearAnswer' | 'otSending' | 'otSendingAnswer' | 'otTroopRumour' | 'otTroopRumourAnswer' | 'otTroopNear' | 'otTroopNearAnswer'
  | 'otTroopDown' | 'otTroopDownAnswer' | 'otTroopTaken' | 'otTroopTakenAnswer' | 'otTroopBurst' | 'otItem9Ask'
  // Overtime 2D (Tactics on the net): platoon orders, squad acks, leader succession, and 4-voice habit calls.
  | 'otPlatoonOrder' | 'otPlatoonAck' | 'otPlatoonLeaderDown' | 'otPlatoonSergeantUp' | 'otHabitCall'
  // Overtime 3W–7W (Batch 1 troops, bosses, strikes, machine rounds, tank drop, and Theatre net exchanges).
  | 'otFlamerOwn' | 'otFlamerSquad' | 'otMoraleReg' | 'otMoraleSquad' | 'otOpticCall' | 'otOpticSquad'
  | 'otLinkedCall' | 'otLinkedSquad' | 'otGunTeamCall' | 'otGunTeamSquad' | 'otItem9Squad' | 'otTroopNet'
  | 'otFrameBoss' | 'otFrameSquad' | 'otProvostBoss' | 'otProvostSquad' | 'otBossNet'
  | 'otLiaisonCall' | 'otStrikeWarn' | 'otStrikeNet'
  | 'otMachineCall' | 'otMachineNet'
  | 'otTankDropCall' | 'otTankDropNet'
  // Executions stage D (chatter/lines.ts, executions/voice.ts).
  | 'execVictim' | 'execWitness'
  // Soldier AI 2 (2026-12-27): steadying a friend who is losing it, and a stray taken in (outpost/nerve.ts).
  | 'snapOut' | 'snapReply' | 'snapFail' | 'giveUpStop' | 'giveUpTurn' | 'giveUpStay' | 'haulBack' | 'turnBack'
  | 'strayAsk' | 'strayTell' | 'strayCalm' | 'strayOk' | 'rally' | 'rallyReply' | 'healedCheer'
  // The last men of a wave (outpost/lastMen.ts).
  | 'lastGroup' | 'lastGroupReply' | 'lastCharge' | 'lastRadio' | 'giveUpAll' | 'giveUpAllReply'
  // What a squad tries, what failed, and pulling out together (outpost/plays.ts, squad.ts).
  | 'badGround' | 'holdHere' | 'pullBack' | 'peelGo' | 'peelMove' | 'shiftFire' | 'heEmpty' | 'needHelp' | 'helpComing' | 'helpHere'
  | 'refuseGo' | 'refuseShove' | 'refuseGoes' | 'waitHimOut' | 'baitRun' | 'bloodTrail'
  // One man and his mate (outpost/moments.ts).
  | 'aimedAt' | 'aimedMate' | 'gunUp' | 'gunGot' | 'gunLeave' | 'tableOver' | 'propUp' | 'propReply' | 'capBait' | 'friendFound' | 'doorWas' | 'prisonerShot' | 'onGrenade' | 'gaveLife'
  // Regulars with Elites behind them.
  | 'elitePush' | 'deserterSeen' | 'deserterAfter'
  // The spotter drone the radio man flies (outpost/spotter.ts).
  | 'droneUp' | 'droneFound' | 'droneLost' | 'droneDown'
  // The Elite Troops' own calls (Overtime; ids `ch.elite.<key>.<voice>.<n>`): the key with `el` in front, so none of them is
  // ever mistaken for a garrison concept (its gaps, priority and answers are its own).
  | EliteConcept;

/** Speaker bubble presentation style (matches overtime/plan.ts BubbleStyle, plus explicit megaphone/quiet aliases). */
export type CommsBubbleStyle = 'plain' | 'brackets' | 'capitals' | 'floating' | 'stockLabel' | 'rank';

export interface CommsLine {
  kind: CommsKind;
  text: string;
  /** 'Alpha', 'Bravo'. */
  squad: string;
  /** 'Cpl Marsh · Alpha'. Null for Command itself. */
  speaker: string | null;
  enemy: EnemyInstance | null;
  /** Where it was said from. Shared and reused: copy it to keep it. */
  position: THREE.Vector3;
  /** The rule table's row (chatter/lines.ts `RULES`), or -1 for words a caller chose. Absent from lines outside the Outpost's brain. */
  row?: number;
  /** The name ids (chatter/names.ts `NAME_LIST`) the feed tag and the {dead} slot used, or -1. */
  name?: number;
  dead?: number;
  /** The row's other blanks as filled ({clock}, {squad}...), or null. */
  slots?: Record<string, string> | null;
  /** Why this row won, for the debug overlay. Empty on a co-op guest. */
  why?: string;
  /** The speaker's voice for life (chatter/voices.ts), or -1. */
  voice?: number;
  /** Explicit chatter clip key (without `.t2`/`.t3`) for relayed lines (`row === -1`), or null. */
  clip?: string | null;
  /** True when a relayed clip should play on the map-wide radio channel rather than spatially from `enemy`. */
  radio?: boolean;
  /** The radios are off (`doctrine.radioSilence`): nothing of this comes over the air, and only somebody near him hears it, from where he stands. */
  offAir?: boolean;
  /** True for friendly Dogfight wingmen and allied aircrews so the HUD styles them in var(--friend) while preserving semantic kind. */
  ally?: boolean;
  /** Optional speaker bubble style override (Item 9 stock label, Platoon Leader rank mark, Morale megaphone, quiet brackets). */
  bubble?: CommsBubbleStyle;
}

declare module '../../core/contracts' {
  interface GameEvents {
    'comms:line': CommsLine;
    /** The speaker talking was killed or badly hit `at` characters into the line: it ends there, with a dash. */
    'comms:cut': { enemy: EnemyInstance | null; speaker?: string | null; at: number; radio: boolean };
    /** Morale ran out. The weapon is on the floor and `fate` says what happens next. */
    'enemy:broken': { enemy: EnemyInstance; fate: 'flee' | 'surrender' };
    /** Hands up, on the knees. No longer a threat, and no longer counted for the wave. */
    'enemy:surrendered': { enemy: EnemyInstance };
    /** A surrendered enemy was killed. Sent after `enemy:killed`, with the same event. */
    'enemy:executed': { kill: KillEvent };
    /** A hit from behind. `fleeing` is true while it is running for a gate. */
    'enemy:backshot': { enemy: EnemyInstance; damage: DamageInfo; result: DamageResult; fleeing: boolean };
    /** A broken enemy reached a gate and left the round. */
    'enemy:escaped': { enemy: EnemyInstance };
    /** A squad was cut down so fast that its survivors broke. */
    'squad:broken': { squad: string; survivors: number };
    /** A hit found a part of a man worth naming. `damage` is only good for this call. */
    'enemy:wounded': { enemy: EnemyInstance; zone: ZoneId; label: string; bonus: number; damage: DamageInfo };
    /** Healthy, wounded, mortal, downed or dead: section 14.1. Not sent for 'dead', which is `enemy:killed`. */
    'enemy:condition': { enemy: EnemyInstance; condition: Condition };
    /** Dread jumped. `cause` is a perk id, a call-in id, or 'squad'. */
    'dread:spike': { dread: number; cause: string };
    /** A squad finished a drill, well or badly. For the record of how a fight went, and for bots. */
    'squad:drill': { squad: string; drill: string; done: boolean; seconds: number };
    /** A leader facing the flamethrower ordered the rush at it (fireFear.ts): "Kill him now!" */
    'squad:fireRush': { squad: string; thermite: boolean };
    /** The player took a prisoner by the collar. */
    'prisoner:grabbed': { enemy: EnemyInstance };
    /**
     * He talked. `truthful` is false when what he said was a lie. `marks` is what his word put on the map (shared and reused: copy
     * it to keep it) and `seconds` how long it stays: the co-op host passes them on, so the whole team sees what he gave up.
     */
    'prisoner:questioned': { enemy: EnemyInstance; truthful: boolean; marks?: readonly { at: THREE.Vector3; label: string }[]; seconds?: number };
    /** The player let him go. */
    'prisoner:freed': { enemy: EnemyInstance };
    /** He was shot on his knees and lived, so he has stopped being a prisoner. */
    'prisoner:refused': { enemy: EnemyInstance };
    /** He got hold of a gun and is back in the fight. */
    'prisoner:rearmed': { enemy: EnemyInstance };
    /** The player cuffed him for extraction. */
    'prisoner:cuffed': { enemy: EnemyInstance };
    /** The drone lifted him or he left on foot. `bounty` is the credits it paid, 0 in a mode without them. Once per man. */
    'prisoner:secured': { enemy: EnemyInstance; bounty: number; onFoot?: boolean };
  }
}
