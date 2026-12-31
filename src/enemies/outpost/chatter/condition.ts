/**
 * "Could he say that?" (docs/proposals/squad-chatter-2.md, part A). When a man is about to speak, his body decides which lines he
 * may say. A concussed man does not say "Ha. Plates held."; a man with no arms does not call a reload; a man on the floor calls
 * for help, answers his rescuer, warns, begs and dies, and says nothing else.
 *
 *   condition  when                                                  may say
 *   fine       default                                               anything
 *   dazed      a rung bell: a helmet stop or a glancing head hit,    pain, panic and his own dazed lines, the call for a grenade he
 *              a blast concussion, a friend's flash, getting up      really throws; no orders, no callouts, nothing cocky or defiant
 *              from a knockdown
 *   hurt       wounded but on his feet                               tactical calls said through pain; nothing cocky or defiant
 *   armless    an arm or a hand gone or useless                      pain, medic, fear, warnings, callouts; no reload, frag or
 *                                                                    covering, no orders
 *   down       on the floor, crawling                                medic, answers to his rescuer, warnings, begging, pain
 *   dying      mortal: his last seconds                              dying lines, pain, begging, his last stand
 *   burnt      on fire or burnt (enemies/burnt.ts)                   the burn job's four sets, through Comms.burnLine only
 *   mute       a throat or lung wound                                nothing
 *   broken     broken nerve, fleeing, cornered                       panic, fleeing, begging, grief; no orders, nothing cocky
 *   captive    surrendered, cuffed, collared, a Voice Box recruit    captive lines, pleading, pain
 *
 * The table is over concepts, plus the rows' emotion tags and joke marks: a cocky row is said only while Fine, a defiant one too, except the
 * few that announce what the game is doing (`ACT`: the last stand's pin, the fake surrender's grenade, refusing to break, a
 * bravado man's taunt while his nerve goes). A row with a condition among its criteria (`dazed: true`, `hurt: true`...) is that
 * condition's own variant and is said only then; it outscores the plain rows by its criterion, so a hurt man says the hurt
 * "Reloading" where he has one. Each row's set is worked out once, as a bit mask (`ALLOW`), so the picker's test is one AND.
 *
 * No three.js, so a test can feed it.
 */
import type { CommsKind } from '../events';
import type { Soldier } from '../soldier';
import { burnMuted } from '../../burnt';
import { EXEC_VICTIM, EXEC_WITNESS, RULES } from './lines';
import type { ChatterRule } from './rules';

export type SpeakerCondition = 'fine' | 'dazed' | 'hurt' | 'armless' | 'down' | 'dying' | 'burnt' | 'mute' | 'broken' | 'captive';
export const CONDITIONS: readonly SpeakerCondition[] = ['fine', 'dazed', 'hurt', 'armless', 'down', 'dying', 'burnt', 'mute', 'broken', 'captive'];

export const BIT: Readonly<Record<SpeakerCondition, number>> = {
  fine: 1, dazed: 2, hurt: 4, armless: 8, down: 16, dying: 32, burnt: 64, mute: 128, broken: 256, captive: 512,
};
const B = BIT;

/** What each kind of line is, for the table. A concept missing here is talk: said by a man in a fit state to talk. */
const CLASS: Readonly<Record<string, readonly CommsKind[]>> = {
  pain: ['hit', 'scream', 'artery', 'gut', 'limbLost', 'downed', 'medic', 'plateGone', 'pierced', 'plateHeld', 'helmetHeld', 'helmetGone', 'dazed', 'beg', 'whoThrew', 'pressureReply', 'dyingLast'],
  /** Taking in how bad it is: not for a man whose head is still ringing. */
  fear: ['fear', 'squadGone', 'callinAsk', 'callinAnswer', 'fireWatch', 'fireWatchReply', 'fireGo', 'meleeTurn', 'meleeTurnReply', 'otHandover', 'otHandoverHush', 'otFear', 'otFearAnswer', 'otSending', 'otSendingAnswer', 'otItem9Squad', 'otFrameSquad', 'otProvostSquad'],
  /** Blind fear: a dazed man can still run, beg and give up. */
  panic: ['panic', 'flee', 'surrender', 'refused', 'waitUp', 'keepUp', 'refuseBack', 'steadyReply', 'fireBeg', 'fireRefuse', 'throwAngry',
    // Soldier AI 2: a man who has lost it, or is only just getting it back.
    'snapReply', 'snapFail', 'giveUpTurn', 'giveUpStay', 'turnBack', 'strayTell', 'refuseGo', 'refuseGoes', 'baitRun', 'pullBack', 'peelGo', 'peelMove', 'needHelp', 'giveUpAllReply'],
  grief: ['manDown', 'leaderDown', 'rescuerKilled', 'patientDied', 'saviorDied', 'savedDied', 'deathSeen', 'bodiesSeen', 'smallTalkCut', 'dyingReply', 'griefAck', 'friendFound', 'deserterSeen', 'deserterAfter', 'prisonerShot', 'gaveLife', 'otTroopDown', 'otTroopDownAnswer', 'otTroopBurst', 'otPlatoonLeaderDown', EXEC_WITNESS],
  hands: ['reloading', 'covering', 'rocketOut', 'tubeOut', 'smokeOut', 'cannonOut', 'runnerGo', 'doubleGo', 'patchGo', 'patchDone', 'tieOff', 'medicLost', 'wardUp', 'wardGone', 'spotCall', 'sniperMove', 'set', 'dry', 'backUp', 'spareMag'],
  /** The call for a grenade leaving his hand: whoever really throws one says so, dazed or shaken too (outpost/weapons.ts). */
  throw: ['frag'],
  /** The flashbang's call: one-armed too (there is no one-handed variant of it). */
  throwFlash: ['flash'],
  order: ['takingCommand', 'regroup', 'fallback', 'flanking', 'moving', 'breach', 'rushing', 'pinning', 'flushing', 'cutoff', 'opening', 'spring', 'ambushSet', 'hold', 'stackOn', 'shieldPush', 'shieldUp', 'breakOut', 'merge', 'obey', 'order', 'soundOff', 'thatsAnOrder', 'getBack', 'fireRush', 'fireForce',
    // Soldier AI 2: a leader's words, and what one man tells another to do.
    'snapOut', 'giveUpStop', 'haulBack', 'rally', 'badGround', 'holdHere', 'shiftFire', 'helpComing', 'helpHere', 'refuseShove', 'waitHimOut', 'gunUp', 'gunLeave', 'propUp', 'capBait', 'elitePush', 'strayCalm',
    // Overtime: the squad's "Yes, sir.", platoon orders, succession, and Theatre net exchanges.
    'otOrderAck', 'otAuthOrder', 'otNetReply', 'otNetCall', 'otNetClose', 'otOrder',
    'otPlatoonOrder', 'otPlatoonAck', 'otPlatoonSergeantUp', 'otMoraleReg', 'otProvostBoss',
    'otTroopNet', 'otBossNet', 'otStrikeNet', 'otMachineNet', 'otTankDropNet'],
  callout: [
    'contact', 'contactReport', 'lost', 'noise', 'behindUs', 'clearShot', 'fix', 'status', 'wounded', 'playerHit', 'vehSpotted', 'vehAir', 'vehArmor', 'groundAirCall',
    'vehHijack', 'vehRoadkill', 'habit', 'hostage', 'shieldFlanked', 'shieldDown', 'copy', 'sayAgain', 'radioCheck', 'radioLost', 'radioGrab', 'squadWiped', 'ack', 'gunDown', 'kindNear', 'kindNearReply', 'kindDown', 'kindNet', 'kindNetReply',
    'whereIsHe', 'hereHeIs', 'anyoneSee', 'negative', 'habitHint',
    'notice', 'gearSwitch', 'gearBack', 'radioNotice', 'radioNoticeReply', 'radioNoticeMore', 'gearCount', 'holdStill',
    'coopCount', 'coopCountReply', 'coopSame', 'callinSeen', 'callinRadio', 'callinRadioReply', 'prisonerSeen', 'momentSeen', 'stuckOnYou', 'stuckWhat',
    // Stage 5: the stealth ladder, a body found, the wave briefing, the Office's rooms.
    'heardThat', 'heardReply', 'checkIt', 'allClear', 'bodyFound', 'waveBrief', 'waveBriefAsk', 'waveBriefAnswer', 'waveBriefMore', 'officeSpot',
    // Talking to each other 2: the answers to a call (comms.ts CHAIN).
    'heEmpty', 'bloodTrail', 'aimedAt', 'aimedMate', 'gunGot', 'tableOver', 'doorWas', 'strayAsk', 'droneUp', 'droneFound', 'droneLost', 'droneDown',
    'checkIn', 'eyesOn', 'fixAck', 'lostReply', 'playerHitReply',
    'grenadeBackReply',
    // Endless Humans Overtime (overtime/netTalk.ts): the briefing, the net, the troops, habits, bosses, strikes, machines.
    'otBrief', 'otBriefAsk', 'otBriefAnswer', 'otBriefMore', 'otNetAsk', 'otNetAnswer', 'otAuthReply', 'otAuthReply2', 'otTroopRumour',
    'otTroopRumourAnswer', 'otTroopNear', 'otTroopNearAnswer', 'otTroopTaken', 'otTroopTakenAnswer', 'otItem9Ask',
    'otHabitCall', 'otFlamerOwn', 'otFlamerSquad', 'otMoraleSquad', 'otOpticCall', 'otOpticSquad',
    'otLinkedCall', 'otLinkedSquad', 'otGunTeamCall', 'otGunTeamSquad', 'otFrameBoss', 'otLiaisonCall', 'otMachineCall',
  ],
  warn: ['onGrenade', 'ordnance', 'rescueBait', 'hazardWarn', 'grenadeBack', 'otStrikeWarn', 'otTankDropCall'],
  /** The rescuer's own words, and what a man said to his rescuer. */
  aid: ['rescue', 'dragStart', 'treating', 'revived', 'cantStandLie', 'escortGo', 'pressure', 'dazedReply'],
  patient: ['rescueReply', 'dragYelp', 'dontLie', 'propReply'],
  captive: ['captiveTell', 'captiveLie', 'captiveNone', 'cuffed', 'lifted', 'recruitJoin', 'recruitSorry'],
  act: ['lastStand', 'fakeOut', 'holdout', 'selfEnd', EXEC_VICTIM, 'lastGroup', 'lastGroupReply', 'lastCharge', 'lastRadio', 'giveUpAll'],
  banter: ['taunt', 'revenge'],
  /** Coming back to it after a rung bell, and answering a friend's check. */
  recover: ['cleared', 'youGoodReply', 'thanks', 'checkInReply', 'rallyReply', 'healedCheer', 'strayOk'],
  /**
   * Remarks on what the player gets up to (squad chatter 2, parts C and D): the bewildered questions and the deadpan answers.
   * Only a man who is Fine makes them: never the hurt, the maimed or the dying.
   */
  joke: ['noticeAsk', 'noticeAnswer', 'noticeAfter', 'gearBackReply', 'gearCountReply', 'coopSameReply', 'hazardJoke', 'hazardReply', 'officeReply'],
  /** Small talk while nothing is happening (stage 5): only between men who are Fine. */
  idle: ['smallTalk', 'smallTalkReply', 'smallTalkMore', 'smallTalkEnd'],
  /** The Elite Troops' own calls: cybernetic men who keep talking in any state a living, unburnt body can. */
  elite: [
    'elSpot', 'elOrder', 'elFormationHold', 'elFanOut', 'elGapFire', 'elFlank', 'elCutOff', 'elShieldDown', 'elComradeDown',
    'elRescueGo', 'elRescueHopeless', 'elRescueUp', 'elPainSelf', 'elBurnSelf', 'elBurnBreach', 'elBurnScream', 'elExtinguish',
    'elMercyShot', 'elRallyRegular', 'elDeserterWarn', 'elDeserterComply', 'elDeserterShot', 'elVipEscort', 'elLastAlive',
    'elQuestioned', 'elKillPlayer', 'elReload', 'elGrenadeOut', 'elGrenadeIn', 'elAdaptFire', 'elAdaptFlash', 'elAdaptExplosive',
    'elAdaptSniper', 'elAdaptMelee', 'elAdaptVertical', 'elAdaptCamp', 'elAdaptAir', 'elAdaptShield', 'elAdvisorKick',
    'elAdvisorDive', 'elAdvisorSmoke', 'elAdvisorLast', 'elAdvisorTeamWiped',
    'elPreach', 'elPreacherDown', 'elDirectorLock', 'elDirectorMark', 'elDirectorDown', 'elGunSetup', 'elGunSet', 'elEyeLock',
    'elEyeFlush', 'elEyeDown', 'elTwinsLink', 'elTwinFrenzy', 'elTwinSpent', 'elGrabbed',
  ],
};

const ABLE = B.fine | B.hurt | B.armless;
const MASK_OF_CLASS: Readonly<Record<string, number>> = {
  pain: ABLE | B.dazed | B.down | B.broken,
  fear: ABLE | B.broken,
  panic: ABLE | B.dazed | B.broken,
  grief: ABLE | B.down | B.broken,
  hands: B.fine | B.hurt,
  // A one-armed man has his own one-handed frag calls (rows with `armless`), never the plain ones.
  throw: B.fine | B.hurt | B.dazed | B.broken,
  throwFlash: B.fine | B.hurt | B.dazed | B.broken | B.armless,
  order: B.fine | B.hurt,
  callout: ABLE,
  warn: ABLE | B.down,
  aid: ABLE,
  patient: B.down | B.dying | B.fine | B.hurt,
  captive: B.captive,
  act: 0,
  banter: B.fine | B.hurt,
  recover: ABLE | B.dazed,
  joke: B.fine,
  idle: B.fine,
  elite: ABLE | B.dazed | B.down | B.dying | B.broken | B.captive,
  talk: ABLE,
};

/** Who is still allowed his announced act, whatever his condition. */
const ACT: Readonly<Partial<Record<CommsKind, number>>> = {
  lastStand: B.fine | B.hurt | B.armless | B.down | B.dying,
  fakeOut: B.fine | B.captive,
  holdout: B.fine | B.hurt | B.armless | B.broken,
  // The last men of a wave say it whatever shape they are in (outpost/lastMen.ts).
  lastGroup: B.fine | B.hurt | B.armless | B.dazed | B.broken,
  lastGroupReply: B.fine | B.hurt | B.armless | B.dazed | B.broken,
  lastCharge: B.fine | B.hurt | B.armless | B.dazed | B.broken,
  lastRadio: B.fine | B.hurt | B.armless | B.dazed | B.broken,
  giveUpAll: B.fine | B.hurt | B.armless | B.dazed | B.broken,
  // The pistol is at his head: whatever state he is in, these are his words.
  selfEnd: B.fine | B.hurt | B.armless | B.broken | B.dazed | B.down | B.dying,
  // Grabbed for an execution: whatever living state he is in (kneeling captive, broken/panicked, dying/floored), these are his cut-off words.
  [EXEC_VICTIM]: B.fine | B.hurt | B.armless | B.broken | B.dazed | B.down | B.dying | B.captive,
};
/** A dying man's few words. */
const DYING: ReadonlySet<CommsKind> = new Set<CommsKind>(['dying', 'scream', 'hit', 'beg', 'medic', 'downed', 'artery', 'gut', 'limbLost', 'lastStand', 'rescueReply', 'dragYelp', 'dontLie', 'rescueBait', 'rescuerKilled', 'pressureReply', 'dyingLast']);
/** What a prisoner may still say. */
const CAPTIVE: ReadonlySet<CommsKind> = new Set<CommsKind>(['surrender', 'beg', 'refused', 'fakeOut', 'panic', 'scream', 'hit', 'dying', 'giveUpStay', 'snapFail', 'giveUpAllReply']);

const CLASS_OF = new Map<string, string>();
for (const c in CLASS) for (const k of CLASS[c]!) CLASS_OF.set(k, c);

/** The table's class of a concept ('talk' when not listed). */
export const classOf = (concept: CommsKind): string => CLASS_OF.get(concept) ?? 'talk';

/** Condition facts a row may carry as criteria, making it that condition's own line. */
export const CONDITION_FLAGS: ReadonlySet<string> = new Set<string>(['dazed', 'hurt', 'armless', 'down', 'dying', 'broken', 'captive']);

/** The conditions a concept is said in, before any row's emotion. */
export function conceptMask(concept: CommsKind): number {
  let m = ACT[concept] ?? MASK_OF_CLASS[classOf(concept)]!;
  if (DYING.has(concept)) m |= B.dying;
  if (CAPTIVE.has(concept)) m |= B.captive;
  return m;
}

/** The conditions this row may be said in. */
export function rowMask(r: ChatterRule): number {
  // A condition's own variant: said in that condition only (its criterion is what keeps it out of the others).
  let own = 0;
  for (const k in r.criteria) if (r.criteria[k] && CONDITION_FLAGS.has(k)) own |= B[k as SpeakerCondition];
  if (own) return own;
  let m = conceptMask(r.concept);
  // The Elites keep their manner whatever their bodies are doing: a prisoner still sneers and a hurt Advisor is still cocky. The
  // garrison's rules below (only a man who is Fine talks big) are not theirs.
  if (r.faction === 'elite') return m;
  // The bravado tell ("Is that all you got?") is a man whose nerve is going: hurt or broken, never dazed or down. A cornered man
  // (broken by the table) taunting in his stand-off (flight.ts standOff) says these and only these of the taunts.
  const bravado = r.concept === 'taunt' && r.criteria.bravado === true;
  if (bravado) m |= B.broken;
  if (r.emotion === 'cocky' || r.emotion === 'defiant') {
    m &= ACT[r.concept] ?? (bravado ? B.fine | B.hurt | B.broken : B.fine);
  }
  // A joke is for a man who is Fine, whatever emotion its delivery is tagged with: a row marked `joke`, and every Wiseguy row
  // except the few reviewed as said straight (`joke: false`: his grief, his bravado act).
  if (r.joke === true || (r.personality === 'wiseguy' && r.joke !== false)) m &= B.fine;
  return m;
}

/** Every row's mask, by row index. */
export const ALLOW: Uint16Array = Uint16Array.from(RULES, rowMask);

/** True when some row of this concept may be said in this condition (any tier). */
export function conceptOpen(concept: CommsKind, cond: SpeakerCondition): boolean {
  const bit = B[cond];
  const rows = OPEN.get(concept);
  return rows !== undefined && (rows & bit) !== 0;
}
const OPEN = new Map<CommsKind, number>();
RULES.forEach((r, i) => OPEN.set(r.concept, (OPEN.get(r.concept) ?? 0) | ALLOW[i]!));

/** Seconds after a knockdown's get-up that he is still dazed (`Soldier.dazedUntil`, set by chatter/states.ts). */
export const KNOCKED_DAZE = 2;

/**
 * His condition now, worst first. `now` is the AI clock. A Voice Box recruit (hardware.ts: `nonHostile` on a questioned man) is a
 * captive for this: he fights for the player, but every word out of him is a prisoner's.
 */
export function conditionOf(s: Soldier, now: number): SpeakerCondition {
  const b = s.injuries;
  // Plain objects stand in for bodies in the tests: a missing field is a healthy one.
  const e = s.e as Partial<Soldier['e']> & Soldier['e'];
  if (b.mute) return 'mute';
  if (burnMuted(e)) return 'burnt';
  if (s.surrendered || s.cuffed || s.collared || (s.questioned && (e as { nonHostile?: boolean }).nonHostile === true)) return 'captive';
  if (b.condition === 'mortal') return 'dying';
  if (s.downed || b.floored || s.crawling) return 'down';
  if (b.concussed(now) || (e.rising ?? 0) > 0 || (e.downed === true && !s.downed) || now < s.dazedUntil) return 'dazed';
  if (s.state === 'broken' || s.fate === 'flee' || s.corner !== 'none') return 'broken';
  const m = e.maim;
  if ((m && (!m.gunArm || !m.offArm)) || b.armL || b.armR || b.handL || b.handR) return 'armless';
  if (b.count > 0 || b.limp !== 0 || b.hunched) return 'hurt';
  return 'fine';
}
