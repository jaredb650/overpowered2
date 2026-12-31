/**
 * Every word the Commander, the Council and the intercepts say, in one file, so that it can be read, recorded and tested as a script
 * (sections 18 and 19). `tools/scripts/voice-script.ts` turns this into the sheet for the recording session.
 *
 * An id is built from a key written next to its line, not from where the line sits, so lines can be moved and the recordings stay
 * matched. Change a line's words and it wants recording again. Change its key and it has lost its audio.
 *
 * Slots are `{n}`, `{room}`, `{squad}` and `{dir}`: a take for each word. A line with two different ones would need every pairing recorded,
 * so it stays text in the box. What he says in Endless Humans, and what he is overheard ordering, are in said.ts and have none.
 *
 * Nothing here imports three.js.
 */
import { CALLSIGNS } from '../outpost/doctrine';
import { phaseOf, TONE_OF, type Tone } from './adaptations';
import { ARRIVE, BEG, BOSS, OVERHEARD, PLAYER_DIES, SAID, type OrderKey, type Said, type SaidTopic } from './said';

/**
 * `harbourmaster`: Holdfast PA; `governor`: Reserve PA/gunship; `quist`: Hadrek Quist (Surplus PA); `tiamat`: TIAMAT (Desert Raid);
 * `darrow`: Col Darrow (Valken Airbase); `halvorsen`: Gen Halvorsen (Fortress Halcyon); `mercer`: Capt Mercer (Halcyon Beachhead);
 * `viper`: Viper Flight (Crossfire air wing); `carrier`: CVN-91 Actual (carrier air control);
 * `faultman`: Ram Faultman (OpenMind CEO); `orion`: ORION-0 (OpenMind rogue AI in AEGIS-0);
 * `ledger`: Tallow Works automated PA / plant ledger; `remainder`: The Remainder (Kettle furnace biomass);
 * `angel`: The Seraphim (ORION-0 unfolded); `clone_haywire`: Defective Bailiff clone (#7712-Δ).
 */
export type Speaker =
  | 'commander' | 'council' | 'intercept' | 'radio'
  | 'harbourmaster' | 'governor' | 'quist' | 'tiamat'
  | 'darrow' | 'halvorsen' | 'mercer' | 'viper' | 'carrier'
  | 'faultman' | 'orion'
  | 'ledger' | 'remainder' | 'angel' | 'clone_haywire';
/** The arc's four, plus what the others sound like. */
export type Emotion = Tone | 'orders' | 'deadpan' | 'urgent' | 'hushed';

export interface Line {
  /** Stable. Also the name of the audio file. */
  id: string;
  speaker: Speaker;
  emotion: Emotion;
  text: string;
  /** Who the box says is speaking, where one speaker is several people. */
  from?: readonly [name: string, tag: string];
}

/** The drills he gives orders for. */
export type OrderDrill = 'flank' | 'frag' | 'flash' | 'cutOff' | 'rush' | 'baseOfFire';

type Keyed = Readonly<Record<string, string>>;

// -------------------------------------------------------------------------------------------------
// The Council
// -------------------------------------------------------------------------------------------------

/** The Council's replies to letters he no longer writes. Nothing picks them now; kept, with their takes, because some are the owner's own words. */
const COUNCIL: Record<Tone, Keyed> = {
  smug: {
    extinctions: 'Your appeal has been received. Processing time is 6-8 extinctions.',
    collection: 'Extermination takes place Monday to Sunday. Please have your civilisation out for collection.',
    road: 'The extermination in your area is now in progress. Please keep your species off the road.',
    permit: 'The contractor is reminded to display their permit somewhere visible. The wreckage will do.',
    queue: 'Thank you for your patience. You are number 4,112 in the queue for mercy.',
    validated: 'Your extinction has been validated for four hours.',
    casenumber: 'Commander, you have been assigned a case number. Please do not contact us.',
    survey: 'A survey of your settlement found it to be in breach of being a settlement.',
  },
  irritated: {
    box: 'Form 7742-C does not have a box for "No". Please do not draw one.',
    outrage: 'Correspondence containing the word "outrage" will be returned unread.',
    person: 'Appeals must be lodged in person. Our offices are in another galaxy. We close at four.',
    fire: 'Your letter was unsigned. Your letter was also on fire.',
    stamped: 'Please enclose a stamped addressed planet.',
    tone: 'The Council does not respond to tone.',
    capitals: 'Complaints written entirely in capitals are filed under Weather.',
    amended: 'Your complaint has been amended to read "Thank you". No further action is required.',
  },
  rattled: {
    bribes: 'Bribes must be submitted in triplicate to the Bribes Office, which has been exterminated.',
    mugs: 'The Council has reviewed your offer of mugs. The offer is noted. The mugs have been destroyed.',
    partial: 'Partial extermination is not a service we offer.',
    families: '"Families" is not a recognised exemption. See also: "children", "please".',
    hold: 'Your call is important to us. You are no longer important to us. Please hold.',
    rebate: 'You may be eligible for a 5% discount on your own extinction. Terms apply. Terms are extinction.',
    pension: 'Pensions will be honoured in full for all surviving recipients.',
    giftvoucher: 'Gift vouchers cannot be exchanged for continued existence.',
  },
  cracked: {
    leaflet: 'The Council notes you have stopped using full sentences. A leaflet is on its way.',
    heritage: 'The gift shop is not a protected heritage site.',
    thursday: 'We are sorry for your loss. Your loss is scheduled for Thursday.',
    rating: 'How did we do? Please rate your extermination from 1 to 5. There will be no survivors to thank.',
    singing: 'Please stop singing on the emergency channel.',
    sky: 'The Council cannot process the arrest of the sky.',
    margaret: 'Your mortar is not a dependant.',
    closing: 'This office will close when you do.',
  },
};

/** What the Council files about a round, now and then, in place of nothing. Only what the player did, so it is never a reply to a letter nobody heard. */
const COUNCIL_TOPICS: Partial<Record<SaidTopic, string>> = {
  prisoners: 'The Geneva Suggestion remains advisory.',
  sonar: 'Sonar use in an extinction zone is permitted until 11pm.',
  pickups: 'Items removed from the site remain the property of nobody, shortly.',
  camp: 'The contractor is reminded that loitering is only an offence for the locals.',
  air: 'Aircraft above the site are authorised. Aircraft below the site are your problem.',
  high: 'The contractor is not required to wear a hard hat.',
};

// -------------------------------------------------------------------------------------------------
// The end of a run
// -------------------------------------------------------------------------------------------------

const DEAD: Keyed = {
  boiler: 'Tell Command... it was the boiler.',
  call: 'Somebody... cancel my four o\'clock.',
  suit: 'Don\'t tell them... about the suit.',
};

const COUNCIL_FINAL: Keyed = {
  fulfilled: 'Contract 7742-C is fulfilled. Please leave the site as you found it. Absent.',
  invoice: 'Thank you for choosing extermination. The gift shop has been added to your invoice.',
};

// -------------------------------------------------------------------------------------------------
// The radio: heard on the comms feed, by the men, mid-wave
// -------------------------------------------------------------------------------------------------

/**
 * What he tells a squad to do, mid-fight, on the open channel (the owner's words, approved 2026-12-30). The first word is always who it is
 * for, and the move has to be plain, because it really comes. A line may only say what is true of any player it can be said about.
 * Keyed by drill, so that orders.ts can find them.
 */
const ORDERS: Readonly<Record<OrderDrill, Keyed>> = {
  flank: {
    front: '{squad}, stop running at the front of him! That\'s where the gun is! Go around!',
    quiet: '{squad}, get behind him. And be quiet about it! ...I know I\'m shouting!',
  },
  frag: {
    pin: '{squad}, he\'s not moving. Throw a grenade at him. And pull the pin first this time!',
    further: '{squad}, blow him out of there! And throw it further than last time!',
  },
  flash: {
    eyes: '{squad}, flashbang him, then go in. And close YOUR eyes this time!',
    order: '{squad}, blind him, then shoot him. In that order!',
  },
  cutOff: {
    front: '{squad}, stop chasing him, you\'re never going to catch him! Get in front of him!',
    stand: '{squad}, get ahead of him and wait. You like standing around, so go stand over there!',
  },
  rush: {
    all: '{squad}, everybody in! He can\'t shoot all of you! ...He can\'t shoot all of you at once!',
    behind: '{squad}, charge him! I\'m right behind you! ...I\'m not, but go!',
  },
  baseOfFire: {
    head: '{squad}, keep shooting! I don\'t care if you hit him, just keep his head down!',
    stuck: '{squad}, keep him stuck there. If he moves, shoot him. If he doesn\'t move, shoot him.',
  },
};

const RADIO: Keyed = {
  'radio.marker.ask.a': 'I can\'t see him! Somebody close, throw red on him!',
  'radio.marker.ask.b': 'No eyes on. Need red smoke on his position!',
  'radio.marker.throw.a': 'Throwing red!',
  'radio.marker.throw.b': 'Red smoke, going out!',
  'radio.jammer.lost.a': 'Jammer\'s down! He broke the jammer!',
  'radio.jammer.lost.b': 'We\'ve lost the jammer!',
  'radio.spotter.eyes.a': 'Spotter has eyes on. Lasing.',
  'radio.spotter.eyes.b': 'Target painted. Hold it there.',
  'radio.spotter.eyes.c': 'I have it. Stand by the tubes.',
  'radio.spotter.fire.a': 'Fire mission, fire mission!',
  'radio.spotter.fire.b': 'Rounds out! Smoke on target!',
  'radio.spotter.fire.c': 'Shot, over. Get clear of the red!',
  'radio.mortar.tubeLost.a': 'Tube\'s gone! We\'re out of it!',
  'radio.mortar.tubeLost.b': 'Mortar\'s down! No more fire support!',
  'radio.posts.abandon.a': 'All posts, all posts. There\'s nobody left. Go and find it.',
  'radio.posts.abandon.b': 'Leave your posts. Everyone. That\'s an order.',
  'radio.room.armed.a': '{room} is live. Three seconds.',
  'radio.room.armed.b': 'It\'s in {room}! Blow it!',
  'radio.smoke.out.a': 'Smoke out!',
  'radio.smoke.out.b': 'Popping smoke on the deck!',
  'radio.manpads.lock.a': 'Tone. I have tone.',
  'radio.manpads.lock.b': 'Aircraft! Locked on!',
  'radio.manpads.hit.a': 'Splash one!',
  'radio.manpads.hit.b': 'Hit! It\'s breaking off!',
  'radio.manpads.miss.a': 'Missile away. No hit.',
};

// -------------------------------------------------------------------------------------------------
// Outpost Defense: he is the one at the walls now, and the Council is the player's handler on the radio
// -------------------------------------------------------------------------------------------------

/**
 * What happens on the fort that someone says something about. `contracts/defense/radio.ts` picks from these. None has a take yet: the
 * box prints them and plays nothing, and `voice-script.ts` will list them for the next session.
 */
export type DefenseEvent =
  | 'open' | 'wave' | 'armour' | 'truck' | 'chopper' | 'juggernaut' | 'titan' | 'all' | 'mortar' | 'charge' | 'breach' | 'engineer'
  | 'shop' | 'lost' | 'repair' | 'losses' | 'long' | 'hire' | 'clear' | 'tankDown' | 'chopperDown' | 'playerDead';

/** His lines, by event. Each key carries its own emotion, so a recording session knows how he feels saying it. */
const DEFENSE_CMD: Record<DefenseEvent, Readonly<Record<string, readonly [Tone, string]>>> = {
  open: {
    squatter: ['smug', 'This is the Commander. You are squatting in a fort. I\'ve brought some men to discuss it.'],
    rings: ['smug', 'Three rings of wall. Very good. I\'ve counted them. I\'ve also counted my men. I have more men.'],
    wall: ['smug', 'Lovely little fort. I\'ll be taking it off you a wall at a time.'],
  },
  wave: {
    shed: ['smug', 'Here comes another lot. I\'ve got loads of them. I keep them in a shed.'],
    key: ['smug', 'Open the gate. No? We\'ll open it for you. We\'ve brought a key. The key is a bomb.'],
    lunch: ['smug', 'Right, lads. Walls, then lunch. Walls first.'],
    again: ['irritated', 'Again. Over the field, at the walls, all of you. Again.'],
    overtime: ['irritated', 'This is overtime now. Do you know what overtime costs? I\'m billing you.'],
    memo: ['irritated', 'I\'ve sent a memo round. It says get in the fort. That\'s the whole memo.'],
    volunteers: ['rattled', 'These are volunteers. I asked who wanted to go. I pointed at them while I asked.'],
    cooks: ['rattled', 'That\'s the cooks. I\'ve sent the cooks. Somebody give the cooks a gun.'],
    last: ['rattled', 'This is the last wave. I\'ve said that before. This time I mean it more.'],
    dog: ['cracked', 'Everyone. Everyone left. Clive\'s brother. Clive\'s brother\'s dog. Go.'],
    dreams: ['cracked', 'I dream about your walls. They\'re taller in the dreams. I still lose.'],
    giftshop: ['cracked', 'We\'ve closed the gift shop. Everyone who worked in the gift shop is in this wave.'],
  },
  armour: {
    bitch: ['smug', 'I\'m putting armour on your bitch ass.'],
    parking: ['smug', 'I\'ve brought a tank. Don\'t worry about the parking. It parks wherever it likes.'],
    money: ['smug', 'Let\'s see how your walls get on with a tank. My money\'s on the tank.'],
    ink: ['irritated', 'I\'ve signed out a tank. In ink. Make it worth my bloody while.'],
    driven: ['rattled', 'A tank. Yes. A whole tank. That\'s what you\'ve driven me to. And it\'s driving.'],
    margaret: ['cracked', 'I\'ve named the tank Margaret Two. Margaret One is a mortar. Margaret Two is angrier.'],
  },
  truck: {
    minibus: ['smug', 'Here\'s the minibus. Mind the step, lads. Mind the bullets, mostly.'],
    delivery: ['irritated', 'Delivery for the fort. Signed for by whoever\'s still standing.'],
    carpool: ['rattled', 'We\'re carpooling now. Fuel\'s gone up. Everything\'s gone up. Mostly my men.'],
  },
  chopper: {
    wave: ['smug', 'Look up. No, further. That\'s my helicopter. Give it a wave.'],
    roof: ['smug', 'I\'ve sent the helicopter. You\'ll like it. It gets a lovely view of your roof.'],
    letter: ['irritated', 'The helicopter is borrowed. If you scratch it, I\'m the one who gets the letter.'],
    cloud: ['rattled', 'Hit something. Anything. The pilot\'s been up there an hour and he\'s hit a cloud.'],
  },
  juggernaut: {
    when: ['smug', 'I\'ve had something dug up for you. Don\'t ask from where. Don\'t ask from when.'],
    basement: ['rattled', 'We found him in the basement. He wouldn\'t stay down. Now he\'s your problem.'],
  },
  titan: {
    measured: ['smug', 'This one\'s big. Bigger than your walls. I measured.'],
    allowed: ['cracked', 'I\'ve let the big one out. I\'m not allowed to let the big one out. Nobody tell the Council.'],
  },
  all: {
    everything: ['rattled', 'Everything. The tanks, the helicopter, the thing in the basement. All of it. Now.'],
    crypt: ['cracked', 'I\'ve emptied the motor pool, the hangar and the crypt. We have a crypt. Had a crypt.'],
  },
  mortar: {
    diary: ['smug', 'Margaret\'s set up in the field. She\'s got your walls in her diary.'],
    invent: ['smug', 'Mortars. They go up, then they come down on you. I didn\'t invent it. I wish I had.'],
    paperwork: ['irritated', 'Heads down. Or don\'t. Honestly, it\'s less paperwork if you don\'t.'],
    aim: ['rattled', 'Aim at the fort. The big thing with walls. No. The other way. The other way!'],
  },
  charge: {
    doorbell: ['smug', 'That\'s a charge on your wall. Think of it as a doorbell. A very loud doorbell.'],
    door: ['smug', 'We\'re making a door. You didn\'t give us one, so we\'re making one.'],
    seven: ['irritated', 'Seven seconds. Count them with me. Or run. Running\'s also fine.'],
    hands: ['rattled', 'Don\'t shoot the charge! It took him ages! He\'s not good with his hands!'],
  },
  breach: {
    made: ['smug', 'Oh, look. A door. Where did that come from? We made it. We made a door.'],
    air: ['smug', 'We\'ve improved your ventilation. No need to thank us. In you go, lads.'],
    onion: ['smug', 'That\'s another ring. Like an onion. We\'re peeling you. You\'re the onion.'],
    rubble: ['irritated', 'Told you. Walls are a suggestion. Through you go, lads. Mind the rubble.'],
    time: ['rattled', 'We\'re in! We\'re actually in! Somebody write down the time!'],
    framed: ['cracked', 'A hole. A beautiful hole. I\'m going to have it framed.'],
  },
  engineer: {
    sheep: ['smug', 'We\'ve built a little ramp. Over the wall they go. Like sheep. Armed sheep.'],
    neighbours: ['smug', 'Sandbags. We\'re moving in. You\'ve got neighbours now.'],
    permission: ['irritated', 'My engineers are building. No planning permission. Report us.'],
  },
  shop: {
    paying: ['smug', 'My lads are doing a bit of shopping. They\'re not paying.'],
    closing: ['smug', 'Closing time at the shop. Everybody out. Everybody dead.'],
    review: ['irritated', 'We\'re leaving a review of your shop. One star. Bullet holes.'],
  },
  lost: {
    business: ['smug', 'Out of business. Shame. I hear the competition\'s very aggressive.'],
    feels: ['smug', 'Now you know how it feels. I had a gift shop once.'],
    receipt: ['rattled', 'We got the shop! Keep the receipt! There\'s no receipt! We burned it!'],
  },
  repair: {
    morning: ['irritated', 'You\'re fixing the wall. We blew that up. That took a man all morning.'],
    quote: ['irritated', 'Oh, you\'re a builder now. Do you do quotes? I\'ve got a hole in my army.'],
    cheating: ['rattled', 'You can\'t just repair it! That\'s cheating! Is that cheating? Someone check the form!'],
    life: ['cracked', 'We knock it down. You put it back. We knock it down. This is my life now.'],
  },
  losses: {
    plenty: ['smug', 'Fine. Plenty more where they came from. Recruitment\'s very good this time of year.'],
    names: ['irritated', 'Stop that. I had names for those. Now I have to learn new names.'],
    clive: ['irritated', 'That was Clive\'s whole section. Clive is going to be furious. Clive was in that section.'],
    brave: ['rattled', 'I have to write to their mothers! All of them! I\'ve run out of "brave"!'],
    field: ['rattled', 'The field\'s full! There\'s nowhere to put them! Stop putting them in the field!'],
    arm: ['cracked', 'Another one. Lovely. I\'m keeping a tally on my arm. I\'m running out of arm.'],
    hell: ['cracked', 'Bloody hell. Bloody, bloody hell. That was a whole platoon. That was a whole Thursday.'],
  },
  long: {
    home: ['irritated', 'You\'re still in there. Of course you are. Don\'t you have a home to go to?'],
    job: ['irritated', 'You\'ve held that fort longer than I\'ve held a job. I\'ve had this job eleven years.'],
    rent: ['rattled', 'How long are you staying? Accounts says we should be charging you rent.'],
    pension: ['rattled', 'Fourteen months to my pension. That was before you. It feels like forty.'],
    outside: ['cracked', 'I\'ve forgotten what it\'s like out there. Is there an out there? Is it all walls now?'],
    dark: ['cracked', 'I don\'t sleep. I lie in the dark and I listen to you not dying.'],
  },
  hire: {
    double: ['smug', 'You\'ve hired help. How much? I\'ll pay double. I won\'t. But I\'ll say I will.'],
    payroll: ['irritated', 'Oh, you\'ve got friends now. You bought them. That\'s not friendship, that\'s payroll.'],
    dennis: ['rattled', 'Is that one of mine? He looks like one of mine. Dennis? Dennis, is that you?'],
  },
  clear: {
    regroup: ['smug', 'We\'re regrouping. That was regrouping. You\'ll know when we attack.'],
    tea: ['irritated', 'Fine. Tea break. Then we\'re doing that again, and it\'s going to go differently.'],
    count: ['rattled', 'Count off. Count off! One. Is that it? Just one? Who said one?'],
    stops: ['cracked', 'Again. We\'ll go until one of us stops. It won\'t be me. It might be me.'],
  },
  tankDown: {
    signed: ['rattled', 'That was signed out in my name! Do you know what a tank costs? Neither do I! It\'s a lot!'],
    knew: ['cracked', 'Margaret Two. We hardly knew her. She ran over Clive\'s foot, and we hardly knew her.'],
  },
  chopperDown: {
    piece: ['rattled', 'That was borrowed! I have to give that back! In one piece!'],
    sky: ['cracked', 'The sky\'s had another one. I told them not to go up there.'],
  },
  playerDead: {
    keys: ['smug', 'Somebody find the keys. We\'re moving back in.'],
    bodies: ['smug', 'My fort. My lovely fort. Mind the bodies, lads. They\'re mostly ours.'],
  },
};

/**
 * What the Council tells the player is actually happening, in her own voice and short enough to read in a fight. `{dir}` is one or
 * more sides of the fort, as `sidesWord` says them. A line with `{n}` and `{dir}` both is text only, by the usual rule.
 */
const DEFENSE_COUNCIL: Keyed = {
  'open.brief': 'Contractor, this is the Office of Societal Compliance. We will call each wave and where it comes from. Hold the fort.',
  'open.hours': 'Contractor. Hostiles will come through the fence. Watch the radio for directions. This call is recorded.',
  'wave.massing': 'Wave {n}. Hostiles massing to the {dir}.',
  'wave.inbound': 'Wave {n} inbound from the {dir}. Man the walls.',
  'wave.infantry': 'Wave {n}. Infantry approaching from the {dir}.',
  'boss.tanks': 'Wave {n}. Armour. Tanks will come up the roads. Infantry from the {dir}.',
  'boss.choppers': 'Wave {n}. Attack helicopter authorised. Infantry from the {dir}.',
  'boss.juggernaut': 'Wave {n}. A Juggernaut will be dropped on the field. Infantry from the {dir}.',
  'boss.titan': 'Wave {n}. A Titan. Do not ask us where they found it. Infantry from the {dir}.',
  'boss.all': 'Wave {n}. Everything they have: armour, air and worse. Infantry from the {dir}.',
  'reinforce.a': 'Enemy reinforcements, {dir}.',
  'reinforce.b': 'Reinforcements coming through the fence, {dir}.',
  'reinforce.c': 'More infantry entering the field from the {dir}.',
  'tank.a': 'Tank approaching from the {dir}.',
  'tank.b': 'Armour on the {dir} road.',
  'truck.a': 'Troop truck inbound, {dir}.',
  'truck.b': 'Vehicle with infantry approaching from the {dir}.',
  'humvee.a': 'Scout car approaching from the {dir}.',
  'chopper.a': 'Attack helicopter inbound from the {dir}.',
  'chopper.b': 'Attack helicopter inbound, {dir}. Take cover.',
  juggernaut: 'Juggernaut on the field, {dir} side.',
  titan: 'Titan on the field, {dir} side.',
  bombers: 'Bombers on foot, {dir}. Stop them short of the wall.',
  'mortar.a': 'Enemy mortar set up to the {dir}. It is marked.',
  'mortar.b': 'Mortar pit active, {dir}. Expect incoming fire.',
  pad: 'Engineers have built a jump pad at the {dir} wall.',
  cover: 'Engineers building cover in the field, {dir}.',
  'charge.outer': 'Charge on the outer wall, {dir} side.',
  'charge.middle': 'Charge on the middle wall, {dir} side.',
  'charge.core': 'Charge on the core wall, {dir} side.',
  'breach.outer': 'Breach. Outer wall, {dir} side.',
  'breach.middle': 'Breach. Middle wall, {dir} side.',
  'breach.core': 'Breach. Core wall, {dir} side.',
  'gate.outer': 'Outer gate down, {dir} side.',
  'gate.middle': 'Middle gate down, {dir} side.',
  'gate.core': 'Core gate down, {dir} side.',
  'shop.barracks': 'The Barracks is under attack.',
  'shop.armoury': 'The Armoury is under attack.',
  'shop.infirmary': 'The Infirmary is under attack.',
  'lost.barracks': 'The Barracks has been lost. It can be rebuilt in a break.',
  'lost.armoury': 'The Armoury has been lost. It can be rebuilt in a break.',
  'lost.infirmary': 'The Infirmary has been lost. It can be rebuilt in a break.',
  tankDown: 'Tank destroyed.',
  chopperDown: 'Attack helicopter down.',
  'clear.a': 'Wave repelled. You have a break. Resupply.',
  'clear.b': 'Area secure. The break has started.',
  'clear.c': 'Hostiles neutralised. The shops are open.',
  soon: 'Ten seconds to the next wave. Get to the walls.',
};

// -------------------------------------------------------------------------------------------------
// Everything above, as lines
// -------------------------------------------------------------------------------------------------

function table(prefix: string, speaker: Speaker, emotion: Emotion, keyed: Keyed): Line[] {
  return Object.keys(keyed).map(key => ({ id: `${prefix}.${key}`, speaker, emotion, text: keyed[key]! }));
}

const councilTable = (): Line[] => {
  const out: Line[] = [];
  for (const tone of Object.keys(COUNCIL) as Tone[]) out.push(...table(`council.${tone}`, 'council', 'deadpan', COUNCIL[tone]));
  for (const topic of Object.keys(COUNCIL_TOPICS) as SaidTopic[]) out.push({ id: `council.topic.${topic}`, speaker: 'council', emotion: 'deadpan', text: COUNCIL_TOPICS[topic]! });
  out.push(...table('council.final', 'council', 'deadpan', COUNCIL_FINAL));
  return out;
};

/** How he sounds saying it: by the first round it fits. */
const toneOf = (l: Said): Tone => TONE_OF[phaseOf(l.from + 1)];
const saidTable = (): Line[] => SAID.map(l => ({ id: l.id, speaker: 'commander', emotion: toneOf(l), text: l.text }));

/** `intercept.<answer>` is his order, `.re` his man's answer, `.last` the last word. */
const overheardTable = (): Line[] => (Object.keys(OVERHEARD) as OrderKey[]).flatMap(key => {
  const [order, reply, last] = OVERHEARD[key];
  const out: Line[] = [
    { id: `intercept.${key}`, speaker: 'intercept', emotion: 'orders', text: order },
    { id: `intercept.${key}.re`, speaker: 'intercept', emotion: 'orders', text: reply },
  ];
  if (last) out.push({ id: `intercept.${key}.last`, speaker: 'intercept', emotion: 'orders', text: last });
  return out;
});

const radioTable = (): Line[] => [
  ...Object.keys(RADIO).map(id => ({ id, speaker: 'radio' as const, emotion: 'urgent' as const, text: RADIO[id]! })),
];

/** The whole script. */
export const LINES: readonly Line[] = [
  ...saidTable(),
  ...overheardTable(),
  ...councilTable(),
  ...table('cmd.arrive', 'commander', 'smug', ARRIVE),
  ...table('cmd.boss', 'commander', 'cracked', BOSS),
  ...table('cmd.beg', 'commander', 'cracked', BEG),
  ...table('cmd.dead', 'commander', 'cracked', DEAD),
  ...table('cmd.playerDead', 'commander', 'smug', PLAYER_DIES),
  ...(Object.keys(ORDERS) as OrderDrill[]).flatMap(drill => table(`cmd.order.${drill}`, 'commander', 'smug', ORDERS[drill])),
  ...radioTable(),
  ...(Object.keys(DEFENSE_CMD) as DefenseEvent[]).flatMap(ev => Object.entries(DEFENSE_CMD[ev]).map(([key, [emotion, text]]): Line => ({ id: `cmd.def.${ev}.${key}`, speaker: 'commander', emotion, text }))),
  ...table('council.def', 'council', 'deadpan', DEFENSE_COUNCIL),
];

const BY_ID = new Map(LINES.map(l => [l.id, l]));
export const lineById = (id: string): Line | undefined => BY_ID.get(id);

const lines = (prefix: string): Line[] => LINES.filter(l => l.id.startsWith(prefix));

/** One line for a family such as `radio.spotter.eyes`, varied so a voice does not repeat itself. */
export function radioLine(family: string): Line | null {
  const list = lines(`${family}.`);
  return list.length > 0 ? list[Math.floor(Math.random() * list.length)]! : null;
}

/** One way of telling a squad to do this. "He's not moving" is only for a player who is not (`still`). */
export const orderLine = (drill: OrderDrill, still = false): Line => {
  const list = lines(`cmd.order.${drill}.`).filter(l => still || l.id !== 'cmd.order.frag.pin');
  return list[Math.floor(Math.random() * list.length)]!;
};

export const councilOn = (topic: SaidTopic): Line | undefined => lineById(`council.topic.${topic}`);
export const FIRST: readonly Line[] = lines('cmd.arrive.');
export const LAST_WORDS: readonly Line[] = lines('cmd.dead.');
export const FINAL_COUNCIL: readonly Line[] = lines('council.final.');
export const PLAYER_DOWN: readonly Line[] = lines('cmd.playerDead.');
/** His Outpost Defense lines for an event, and the Council's for a key (`breach.outer` has one line, `reinforce` has three). */
export const defenseLines = (ev: DefenseEvent): Line[] => lines(`cmd.def.${ev}.`);
export const councilDefense = (key: string): Line[] => LINES.filter(l => l.id === `council.def.${key}` || l.id.startsWith(`council.def.${key}.`));
/** Outpost Defense says only these. Everything else he says belongs to the Kill House. */
export const isDefenseLine = (id: string): boolean => id.startsWith('cmd.def.') || id.startsWith('council.def.');

// -------------------------------------------------------------------------------------------------
// Slots: what is recorded for each
// -------------------------------------------------------------------------------------------------

/** The Kill House's spaces, as `world.zones` names them. */
export const ROOM_WORDS: readonly string[] = ['TYRES', 'LANES', 'CRATES', 'STREET', 'SANDBAGS', 'PLYWOOD', 'TILES', 'PLANT', 'COURT', 'RING', 'YARD'];

/** The squads, in the order they are raised. */
export const SQUAD_WORDS: readonly string[] = CALLSIGNS;

/** The fort's sides, 0 north (-z) to 3 west, as the Council says them. */
export const SIDE_WORDS: readonly string[] = ['north', 'east', 'south', 'west'];

/** One or more sides in one phrase, always in compass order: `north and east`, `north, east, south and west`. */
export function sidesWord(sides: Iterable<number>): string {
  const words = [...new Set(sides)].sort((a, b) => a - b).map(i => SIDE_WORDS[i & 3]!);
  return words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Every `{dir}` there is: each of the fifteen sets of sides. */
export const DIR_WORDS: readonly string[] = Array.from({ length: 15 }, (_, m) => sidesWord([0, 1, 2, 3].filter(i => (m + 1) & (1 << i))));

const SLOT = /\{(n|room|squad|dir)\}/g;

/** The different slots in a line. */
export const slotsOf = (text: string): string[] => [...new Set([...text.matchAll(SLOT)].map(m => m[1]!))];

/** True when no small set of takes can cover this line, so it stays as text. */
export const textOnly = (line: Line): boolean => slotsOf(line.text).length > 1;
