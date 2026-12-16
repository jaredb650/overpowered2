/**
 * Every word General Whitcombe (Theatre Command), the Council and Item 9 say in Endless Humans Overtime, outside the troopers' rows:
 * the approved script (docs/proposals/overtime-script.md, 8dcb9ecb), sections 1, 2, 3 and 5. The box reads the handover, the
 * authorisations, the notice and the between-round lines from here; Item 9's own words go out as relayed chatter
 * (`enemies/outpost/overtime/item9Talk.ts`). The troopers' rows of section 4, and the General's lines inside them, are chatter rows.
 *
 * As in `lines.ts`: an id is a key written next to its line, never a position, and it is also the recording's name. Box lines are
 * `public/audio/voice/<id>.mp3`; Item 9's field lines are `public/audio/chatter/<id>.i9.mp3` (the General's net replies to him
 * `<id>.gwhit.mp3`). Change a line's words and it wants recording again. In the lines he is "Theatre" or "the General"; his name is
 * only on the name plate (`ui/commander/overtime.ts THEATRE`).
 *
 * `direction` is the delivery note the voice pass sends with the words (tools/voice/overtime-lines.py). Nothing here imports three.js.
 */
import type { TroopId, WhitcombeMood } from '../outpost/overtime/plan';

export type OtSpeaker = 'theatre' | 'council' | 'item9';

export interface OtLine {
  /** Stable. Also the name of the audio file. */
  id: string;
  speaker: OtSpeaker;
  text: string;
  /** Whitcombe's tone for this line (his voice direction), or null for the Council and Item 9. */
  mood: WhitcombeMood | null;
  /** The delivery note for the voice pass. */
  direction: string;
  /** Where its recording lives: the box (`audio/voice`) or the field (`audio/chatter`, with the voice's suffix). */
  bus: 'box' | 'field';
  /** False: shown as text only, never recorded (the Council's Overtime lines wait for the owner's go on a Council session). */
  voiced: boolean;
}

type Keyed = Readonly<Record<string, string>>;

// -------------------------------------------------------------------------------------------------
// How they sound. One voice, one manner: what changes over a run is how much he has committed, not his tone.
// -------------------------------------------------------------------------------------------------

const GENERAL = 'A calm, precise senior general speaking over a field radio. Unhurried, composed, cold and thorough. Never raises his voice.';
export const WHITCOMBE_DIRECTION: Readonly<Record<WhitcombeMood, string>> = {
  assessing: `${GENERAL} Measured, studying his enemy.`,
  engaged: `${GENERAL} Firm and certain.`,
  committed: `${GENERAL} Heavier now; every word is final.`,
  total: `${GENERAL} Very quiet and flat, tired underneath, absolutely certain.`,
};
const ITEM9 = 'Quiet, polite and tired, speaking straight to the listener. Soft, flat and even, slightly too calm.';
const COUNCIL = 'Cold, clipped bureaucratic announcer, entirely unbothered.';

// -------------------------------------------------------------------------------------------------
// Section 1: the handover, the answers to the form, and the end
// -------------------------------------------------------------------------------------------------

/** Theatre Command, after the Commander's last words and the Council's two closing lines. */
const HANDOVER: Keyed = {
  dead: 'This is Theatre Command. The Outpost\'s commander is dead. From now on, you deal with me.',
  reports: 'I\'ve read his reports. Ten rounds of traps and gadgets. He was fighting you like a pest.',
  helicopters: 'He asked me for helicopters eleven times. I refused, because he would have wasted them.',
  assigned: 'As of now, every unit in this theatre is assigned to you. They are already moving.',
};

/** The Council, unbothered. */
const OBJECTION: Keyed = {
  lodged: 'An objection to the fulfilment has been lodged by the human military. In force.',
  heard: 'Objections are heard in the order received. Overtime is available.',
};

const ANSWER_COUNCIL: Keyed = {
  accepted: 'Overtime accepted. Please do not leave the site. The site will be coming to you.',
  clockedOut: 'Timesheet accepted. The win is yours to keep. The site is not.',
  noAnswer: 'No answer was received. Silence has been filed as a resignation.',
  died: 'Overtime has ended. Hours worked will be paid to the estate.',
};

const ANSWER_THEATRE: Keyed = {
  accepted: 'Sixty seconds. Use them. I will.',
  clockedOut: 'Understood. The file stays open.',
  died: 'Confirm the kill. Stand the units down. Close the operation.',
};

// -------------------------------------------------------------------------------------------------
// Section 2: the authorisations, read in the break before a troop first walks in, each with its stamp
// -------------------------------------------------------------------------------------------------

/** The troops the script authorises, in the order they come. */
export type AuthorisedTroop = Extract<TroopId, 'moraleOfficer' | 'optic' | 'airLiaison' | 'flameTrooper' | 'weaponsTeam' | 'linkedPair'>;

export interface Authorisation {
  troop: AuthorisedTroop;
  /** Printed under the words, never spoken: `AUTHORISED · THEATRE COMMAND · OT-11`. */
  code: string;
  /** His tone for it, from the round it was written for. */
  mood: WhitcombeMood;
  lines: readonly string[];
}

export const AUTHORISATIONS: readonly Authorisation[] = [
  {
    troop: 'moraleOfficer', code: 'OT-11', mood: 'assessing',
    lines: [
      'Authorisation one. Morale Officers, attached to squads. Your work breaks men. They stop it breaking them.',
      'Declared weakness, as the Council requires: men near him hold while he speaks. Kill him and they don\'t.',
      'Taken alive, he is worth a good deal to your Council. I\'d prefer you didn\'t.',
    ],
  },
  {
    troop: 'optic', code: 'OT-12', mood: 'assessing',
    lines: [
      'Authorisation two. Optics. An artificial eye that sees through one wall. Hiding stops working today.',
      'Declared weakness: the lens shows through the same wall. Kill him and the squads are guessing again.',
    ],
  },
  {
    troop: 'airLiaison', code: 'OT-12A', mood: 'assessing',
    lines: [
      'Authorisation three. Off-site artillery, called by an Air Liaison. Open ground is no longer yours.',
      'Declared weakness: he must see you to aim. Tall aerial, red beam. And a roof stops every round.',
    ],
  },
  {
    troop: 'flameTrooper', code: 'OT-13', mood: 'assessing',
    lines: [
      'Authorisation four. Flame sections. Any room you hold will be emptied, not entered.',
      'Declared weakness: his fuel tanks. Hit from behind, they burst and take anyone near. From the front: legs.',
    ],
  },
  {
    troop: 'weaponsTeam', code: 'OT-15', mood: 'engaged',
    lines: [
      'Authorisation five. Heavy weapons teams. Two men, a tripod gun, and a long lane you will not cross.',
      'Declared weakness: four seconds to set up, a shield on the front only, and a slow turn. Flank it.',
      'If you take the gun, it remains army property. It will be recovered.',
    ],
  },
  {
    troop: 'linkedPair', code: 'OT-16', mood: 'engaged',
    lines: [
      'Authorisation six. Linked pairs. Two soldiers on one nerve link. Each sees what the other sees.',
      'Declared weakness: wound one and both stagger. Kill one, the other charges you for ten seconds, then fails.',
      'Kill both inside three seconds and neither does anything at all.',
    ],
  },
];

export const authorisationOf = (troop: TroopId): Authorisation | undefined => AUTHORISATIONS.find(a => a.troop === troop);
/** The stamp printed under an authorisation. */
export const authorisedStamp = (code: string): string => `AUTHORISED · THEATRE COMMAND · ${code}`;

/** Item 9: a routine notice the first time one is in a wave. A chip says `ITEM 9 ATTACHED` after that. */
const ITEM9_NOTICE: Keyed = {
  attached: 'Notice: a conversion unit, Item 9, is attached this round.',
  limbs: 'Watch the lights. Break one limb to expose the core on his back. The chest is armoured.',
};

// -------------------------------------------------------------------------------------------------
// Section 3: the General between rounds. Never repeated in a run (`ui/commander/theatre.ts` deals them).
// -------------------------------------------------------------------------------------------------

export type BreakBand = 'measured' | 'committed' | 'everything' | 'total';
/** Lowest first. A band's lines are for the breaks before rounds `from` and on, up to the next band's `from`. */
export const BREAK_BANDS: readonly { band: BreakBand; from: number; mood: WhitcombeMood }[] = [
  { band: 'measured', from: 11, mood: 'assessing' },
  { band: 'committed', from: 16, mood: 'engaged' },
  { band: 'everything', from: 21, mood: 'committed' },
  { band: 'total', from: 30, mood: 'total' },
];

const BREAK: Readonly<Record<BreakBand, readonly string[]>> = {
  measured: [
    'Everything you\'ve done so far worked on a man who panicked. I don\'t.',
    'These are line troops. Trained, rested and paid. You\'ll notice the difference.',
    'I lose men. That\'s been accounted for. You have one life. That\'s been accounted for as well.',
    'Each round, I send more than you killed in the last one. It is arithmetic.',
    'There\'s no hurry. Every break you take, I take too, and I have more to do with it.',
    'To the Outpost you were a disaster. To this theatre you\'re an operation. Operations end.',
    'I have reassigned three divisions to this site. That isn\'t a threat. It\'s a schedule.',
    'The Council expects you to win. My staff expect you to tire. My staff are usually right.',
    'His traps are gone. His mortars are gone. From here, it\'s soldiers. Properly led.',
  ],
  committed: [
    'Everyone tires. You\'ve tired more slowly than most. That changes the timetable, not the result.',
    'From here on, nothing I send you is spare. All of it is chosen.',
    'I no longer count your kills. I count my reserves. They\'re larger.',
    'There is no deal and no ceasefire. There is the next round.',
    'My officers have asked to rest their men. Denied. Consider yours denied as well.',
    'I\'ve drawn units off three fronts to send here. Those fronts will hold. You will not.',
    'Your ammunition is bought by the round. Mine is made by the tonne.',
    'The men who finish you will be decorated. The citations are already written.',
    'This position has cost more than the campaign it belonged to. I\'ll pay what it takes.',
  ],
  everything: [
    'I have committed the reserve, and the reserve behind it. The army is saving nothing now.',
    'I have authority to spend anything on this. I intend to use all of it.',
    'Whatever it costs is now acceptable. I have that in writing.',
    'Every unit that can reach you is moving. The rest are being carried.',
    'I\'m told this site has no strategic value. It has one. You\'re standing on it.',
    'Staff estimate one more round for you. They\'ve been wrong before, by a round.',
    'There\'s a hearing on my conduct next month. I\'ll attend it after this.',
    'I\'ve emptied the training schools. Instructors fight well. You\'ll see.',
    'Nobody has done what you\'ve done. That makes you worth the cost. It doesn\'t make you safe.',
    'The Council sends me invoices for your overtime. I sign them. It\'s cheaper than stopping.',
    'Nobody asks me what I need any more. They ask me where to send it.',
    'Each round you survive, my orders get wider. They are very wide now.',
  ],
  total: [
    'I have stopped reading the totals.',
    'There is no budget for this now. There\'s the order, and it hasn\'t changed.',
    'The depots, the kitchens and the clerks have been given rifles and a week of training. They\'re on their way.',
    'I have been promoted twice during this operation. The operation is you.',
    'The war elsewhere has been paused. This is the war now.',
    'I have written to more families than I have soldiers left. I\'ll keep writing.',
    'Your hours are paid at time and a half. Mine aren\'t paid. I\'m still here.',
    'Everything I command is now pointed at one square kilometre.',
    'My staff asked to be relieved. I relieved them. I have new staff.',
    'Another general would have stopped by now. That\'s why it\'s me.',
    'Each round costs me a town\'s worth of men. I have more towns.',
    'You will make a mistake. Everyone does. I\'ll be here for it.',
    'I don\'t need you to lose this round. I need you to lose one round.',
    'There\'s nobody above me on this now. Nobody to tell me to stop.',
    'The staff college teaches this site now. Not as a victory. As a method.',
    'I\'ve stopped sending men I know by name. I don\'t know anyone\'s name now.',
    'At this rate the army runs out before you do. I have accepted that.',
    'I\'m not angry with you. I want that understood. This is simply the work.',
    'Every round, I learn something. So do you. I learn it faster, with more people.',
    'You can\'t win this. You can only keep doing it. I can keep doing it longer.',
  ],
};

/** Said once, when every line of the last band is used (about round 50). After it, the box shows only the stamp. */
const CLOSING = 'I have nothing further to say to you. The orders stand.';
/** What the box prints at a break once he has nothing further to say. Not spoken. */
export const ordersStandStamp = (round: number): string => `ORDERS STAND · THEATRE COMMAND · OT-${round}`;

// -------------------------------------------------------------------------------------------------
// Section 5: Item 9's own lines. Quiet, polite, tired, straight to the player; cut off mid-word when hit, like everyone.
// -------------------------------------------------------------------------------------------------

/** What Item 9 can be saying. His builder calls `Item9Talk.say(kind)`; limb and death lines also follow the events. */
export type Item9Kind =
  | 'arrive' | 'hunt' | 'leap' | 'charge' | 'shieldRocket' | 'limbHurt' | 'leftArm' | 'rightArm' | 'legs' | 'head' | 'bySound'
  | 'coreOpen' | 'mending' | 'past' | 'downsPlayer' | 'dying'
  /** His answer when a trooper speaks to him ("Excuse me, sir— er, Item?", a trooper row, section 4k). */
  | 'answer';

const ITEM9_LINES: Readonly<Record<Item9Kind, readonly (readonly [string, string?])[]>> = {
  arrive: [['Good afternoon. I\'ve been asked to come and see you.'], ['Item 9, on site. I\'m sorry about this.']],
  hunt: [
    ['Please hold still. It\'s quicker.'],
    ['I can see you through the wall. I\'m sorry. I don\'t choose what I see.'],
    ['You don\'t have to run. I\'ll get there either way.'],
    ['I\'m not angry. They took that part out first.'],
  ],
  leap: [['Excuse me.', 'brief and apologetic, under his breath'], ['Mind out, please.', 'brief and apologetic'], ['You should move.', 'polite, almost a whisper']],
  charge: [['Charging. Sorry.', 'matter-of-fact, a little apologetic'], ['I know where you stop.', 'very calm, precise']],
  shieldRocket: [['Not that, please. The arm does that. I\'m not sure how.']],
  limbHurt: [['That\'s the warranty.', 'a small wince, still polite'], ['Ow. Sorry. I still say ow. It\'s a habit.', 'a small wince, then polite']],
  leftArm: [['That was the shield arm. I\'d rather you didn\'t use rockets now. You will, though.']],
  rightArm: [['That was the gun. I\'ll have to come closer. I\'m sorry.']],
  legs: [['Those were the legs. I\'ll be along. Slowly.']],
  head: [['I can\'t see you any more. I can hear you, though. You breathe quite loudly.']],
  bySound: [['Hello? I used to hear a whole floor typing. I can hear you.', 'quiet, listening, unhurried']],
  coreOpen: [["My back is open. Don't make me turn around.", 'quiet, a little pleading, still polite']],
  mending: [['Thank you for waiting. I\'ll just put this back.'], ['Re-seating. Bear with me.']],
  past: [
    ['I used to be in payroll. Third floor. I had a plant.', 'quiet and wistful'],
    ['They left my lanyard on. It still opens one door.', 'quiet and wistful'],
    ['They gave my desk to someone. I hope they water the plant.', 'quiet and wistful'],
  ],
  downsPlayer: [['Done. I\'m sorry. There\'s a card to fill in.']],
  dying: [
    ['Please return me to stores.', 'fading, gentle'],
    ['Oh. Thank you. I think. Please return me to stores.', 'fading, gentle, a little relieved'],
    ['Tell payroll I\'m— no. They\'d only file it.', 'fading, gentle, giving up on a thought'],
  ],
  answer: [['Item is fine. I\'m not a sir any more.', 'mild, polite, a small correction']],
};

/** One exchange between the General and Item 9 on the net: steps in order. */
export interface NetExchange {
  key: string;
  steps: readonly { speaker: 'theatre' | 'item9'; text: string }[];
}

export const ITEM9_NET: readonly NetExchange[] = [
  {
    key: 'cleared',
    steps: [
      { speaker: 'theatre', text: 'Item 9, you are cleared.' },
      { speaker: 'item9', text: 'Yes, sir. Is my desk still there?' },
      { speaker: 'theatre', text: 'No.' },
    ],
  },
  {
    key: 'status',
    steps: [
      { speaker: 'theatre', text: 'Item 9, status.' },
      { speaker: 'item9', text: 'Two arms, sir. For now.' },
      { speaker: 'theatre', text: 'Sufficient. Continue.' },
    ],
  },
  { key: 'lost', steps: [{ speaker: 'theatre', text: 'Item 9 is lost. Log it. Recover the core if anyone can reach it.' }] },
];
/** The id of one step of an exchange: `ot.net.item9.<key>.<n>`. */
export const netStepId = (key: string, n: number): string => `ot.net.item9.${key}.${n + 1}`;

// -------------------------------------------------------------------------------------------------
// Everything above, as lines
// -------------------------------------------------------------------------------------------------

const theatre = (id: string, text: string, mood: WhitcombeMood): OtLine =>
  ({ id, speaker: 'theatre', text, mood, direction: WHITCOMBE_DIRECTION[mood], bus: 'box', voiced: true });
const council = (id: string, text: string): OtLine => ({ id, speaker: 'council', text, mood: null, direction: COUNCIL, bus: 'box', voiced: false });

export const OT_LINES: readonly OtLine[] = [
  ...Object.entries(HANDOVER).map(([k, t]) => theatre(`ot.theatre.handover.${k}`, t, 'assessing')),
  ...Object.entries(OBJECTION).map(([k, t]) => council(`ot.council.objection.${k}`, t)),
  ...Object.entries(ANSWER_COUNCIL).map(([k, t]) => council(`ot.council.answer.${k}`, t)),
  ...Object.entries(ANSWER_THEATRE).map(([k, t]) => theatre(`ot.theatre.answer.${k}`, t, 'assessing')),
  ...AUTHORISATIONS.flatMap(a => a.lines.map((t, i) => theatre(`ot.theatre.auth.${a.troop}.${i + 1}`, t, a.mood))),
  ...Object.entries(ITEM9_NOTICE).map(([k, t]) => theatre(`ot.theatre.item9Notice.${k}`, t, 'engaged')),
  ...BREAK_BANDS.flatMap(b => BREAK[b.band].map((t, i) => theatre(`ot.theatre.break.${b.band}.${i + 1}`, t, b.mood))),
  theatre('ot.theatre.break.closing', CLOSING, 'total'),
  ...(Object.keys(ITEM9_LINES) as Item9Kind[]).flatMap(kind => ITEM9_LINES[kind].map(([text, how], i): OtLine => ({
    id: `ot.item9.${kind}.${i + 1}`, speaker: 'item9', text, mood: null, direction: how ? `${ITEM9} ${how[0]!.toUpperCase()}${how.slice(1)}.` : ITEM9,
    bus: 'field', voiced: true,
  }))),
  ...ITEM9_NET.flatMap(x => x.steps.map((s, i): OtLine => s.speaker === 'theatre'
    ? { ...theatre(netStepId(x.key, i), s.text, 'engaged'), bus: 'field' }
    : { id: netStepId(x.key, i), speaker: 'item9', text: s.text, mood: null, direction: ITEM9, bus: 'field', voiced: true })),
];

const BY_ID = new Map(OT_LINES.map(l => [l.id, l]));
export const otLine = (id: string): OtLine => {
  const l = BY_ID.get(id);
  if (!l) throw new Error(`no Overtime line ${id}`);
  return l;
};
const group = (prefix: string): OtLine[] => OT_LINES.filter(l => l.id.startsWith(prefix));

export const HANDOVER_LINES: readonly OtLine[] = group('ot.theatre.handover.');
export const OBJECTION_LINES: readonly OtLine[] = group('ot.council.objection.');
export const authorisationLines = (troop: AuthorisedTroop): OtLine[] => group(`ot.theatre.auth.${troop}.`);
export const ITEM9_NOTICE_LINES: readonly OtLine[] = group('ot.theatre.item9Notice.');
export const breakLines = (band: BreakBand): OtLine[] => group(`ot.theatre.break.${band}.`);
export const CLOSING_LINE: OtLine = otLine('ot.theatre.break.closing');
export const item9Lines = (kind: Item9Kind): OtLine[] => group(`ot.item9.${kind}.`);

/** The band for the break before round `round` (11 or more). */
export function bandFor(round: number): BreakBand {
  let band: BreakBand = 'measured';
  for (const b of BREAK_BANDS) if (round >= b.from) band = b.band;
  return band;
}

/**
 * What the voice is sent: the words as a reader says them. "Item 9" is "Item Nine", and a sentence broken off with a dash keeps a
 * short pause instead of the dash.
 */
export const spokenText = (text: string): string => text.replace(/Item 9/g, 'Item Nine').replace(/—\s*/g, ', ');
