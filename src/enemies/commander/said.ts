/**
 * What the Commander says between rounds of Endless Humans, 1 to 10, and what he is overheard ordering. The words are the owner's
 * (docs/proposals/commander-lines.md, all approved 2026-12-27): change none of them without asking him. Every line is recorded.
 *
 * A line is about what the player did and never hints at what is coming: that is the intercepted order's job. Each has the rounds it
 * fits (after which wave), because he starts out sure of himself and only loses it late, and a test for whether it is true.
 *
 * Nothing here imports three.js.
 */
import type { AdaptationId } from './adaptations';
import type { RoundReport } from './tracker';

export type SaidTopic =
  | 'camp' | 'run' | 'sonar' | 'prisoners' | 'captured' | 'losses' | 'hurt' | 'untouched' | 'sword' | 'kick' | 'air' | 'heads' | 'boom' | 'high'
  | 'pickups' | 'range' | 'bait' | 'listen' | 'gun' | 'jammer' | 'sappers' | 'doors' | 'late';

export interface Said {
  /** `cmd.<topic>.<key>`, and the name of the recording. */
  id: string;
  topic: SaidTopic;
  text: string;
  /** First and last wave after which it may be said. */
  from: number;
  to: number;
  /** One of the long ones: once a break and twice a run at the most. */
  rant?: boolean;
  /** Is it so? What the topic's own rule does not already say. */
  when?: (r: RoundReport) => boolean;
}

/** Shot four, five, six, seven or eight prisoners in the run: a take for each, and the number said is the real one. */
export const SHOT_COUNTS: readonly (readonly [number, string])[] = [[4, 'four'], [5, 'five'], [6, 'six'], [7, 'seven'], [8, 'eight']];

const say = (topic: SaidTopic, from: number, to: number, rows: Readonly<Record<string, string | readonly [text: string, more: Partial<Said>]>>): Said[] =>
  Object.entries(rows).map(([key, row]) => {
    const [text, more] = typeof row === 'string' ? [row, {}] : row;
    return { id: `cmd.${topic}.${key}`, topic, text, from, to, ...more };
  });

const MEDIEVAL = 'Okay, you want to swing your little sword around? Fine. Let\'s get medieval. And by that I mean in the general sense. We\'re going to shoot you. But, like, you know when they say "get medieval on your ass"? We\'re going to do that. But, you know, we\'re still going to use guns to do it. It\'s like a figure of speech. FUCK!';
const swordsmanship = (attack: string): string => `Look, I appreciate the swordsmanship, but could you just pull out a gun and shoot around a little? Leave some bullet holes, some casings, something like that? I'm the one who has to explain this mess to Theatre Command. If I have to say the words "${attack}" to General Whitcombe with a straight face, he'll smash my balls with a hammer. ...Oh god. Don't tell me you brought a hammer too.`;
const LEFT = 'I know you\'re listening, so I\'ll say this slowly. We are coming from your LEFT. I repeat, we are attacking your left side. (whispering) Fire team, hit him from the right. He thinks we\'re coming from the left.';
/** The line that sends a squad round the player's right for real (orders.ts). */
export const FEINT = 'cmd.listen.left';

export const SAID: readonly Said[] = [
  ...say('camp', 1, 9, {
    barbecue: 'Setting up camp, are we? Stay right there, we\'ll get the barbecue started.',
    comfy: 'Comfy over there? Good. Don\'t move.',
    legs: ['What, are your legs tired? Come out and fight, you coward!', { from: 3 }],
    rent: ['You\'ve been sitting there so long, I\'m charging you rent. My men are coming to collect.', { from: 3 }],
    timeout: ['Fine, stay in your corner. My men are coming to put you in timeout, motherfucker.', { from: 4 }],
    call: ['Are you done hiding? I\'ve got all day. Actually, I don\'t, I\'ve got a call at four. Get out of here!', { from: 4 }],
  }),
  ...say('run', 1, 9, {
    already: ['Running already? We just started.', { to: 2 }],
    flea: 'You\'re hopping around like a flea. You know what you use on fleas? Powder. And we\'ve got plenty of gunpowder.',
    tired: ['Stop running around! You\'ll only die tired.', { from: 3 }],
    man: ['Stop running and get shot like a man!', { from: 4 }],
    home: ['You like running? Great. Run home! The gate\'s right there!', { from: 4 }],
    quit: ['Quit jumping around, I\'m trying to kill you here!', { from: 5 }],
  }),
  ...say('sonar', 1, 9, {
    thanks: ['What\'s that noise, is that you? You\'re telling us where you are? Thank you. Keep it up.', { to: 3 }],
    us: ['Who are you looking for? It\'s just us in here! We\'re right here!', { from: 3 }],
    ping: ['Ping! Ping! Ping! Do you EVER stop ringing that thing?! Say goodbye to your little doorbell. We\'re turning it off.', { from: 3, when: r => r.pings >= 6 }],
    shove: ['Ping me one more time and I\'ll shove that thing somewhere you\'ll hear it every time you sit down.', { from: 4 }],
    thingy: ['Okay, for real this time, stop it with the little sonar thingy. It\'s actually really annoying.', { from: 5 }],
    shutup: ['Stop it with the pinging! Shut up. Shut up! SHUT UP!', { from: 6 }],
  }),
  ...say('prisoners', 1, 9, {
    ...Object.fromEntries(SHOT_COUNTS.map(([n, word]) => [`shot${n}`, [`You shot ${word} prisoners. Good. Saved me the bullets.`, { when: (r: RoundReport) => r.prisonersShot === n }]] as const)),
    cowards: 'Go ahead, shoot them. I\'ve got no use for cowards.',
    begging: 'You shot him while he was begging. Good. Now I don\'t have to walk all the way down there and do it.',
    culling: 'They surrendered and you gunned them down. Normally I\'d thank you for culling the weak from my ranks. But you shot everyone else too.',
  }),
  ...say('captured', 1, 9, {
    keep: ['You\'re taking prisoners? Keep them. I\'m not paying to get them back.', { when: r => r.captured >= 2 }],
    money: 'You tied him up? Wait, don\'t take him yet! He still owes me money!',
  }),
  ...say('losses', 1, 9, {
    shift: ['Okay, so you can shoot. Congratulations. That was the morning shift.', { to: 2 }],
    nice: ['You should have turned around when I was being nice. That was me being nice.', { to: 2 }],
    boots: ['If you keep killing my conscripts, I won\'t have anyone left to shine my boots.', { from: 3 }],
    sat: ['That was all of them? Already? I just sat down!', { from: 3, when: r => r.seconds < 60 }],
    cook: ['I had to draft the cook for that last one. You shot my cook! Now what am I supposed to eat?', { from: 4 }],
    trained: ['Are you serious? Who trained these guys? ...Oh. Did I train these guys?', { from: 4 }],
    already: ['Just die already, will you?', { from: 5 }],
    useless: ['Useless! Every last one of you!', { from: 6 }],
    dying: ['Stop dying and shoot him!', { from: 6 }],
    nothing: ['Okay, it\'s not funny anymore. We were stationed to defend this shithole specifically because there\'s nothing worth attacking! I don\'t even know why you\'re here. There\'s nothing of value here, and if there was, you\'ve already shot it to bits. I have to fill out fifteen forms for each man you\'ve just liquified. I have to go to their house later, hat in hand, and pout in front of their families. Is that not humiliating enough?! Why can\'t you just leave?', { from: 6, rant: true }],
  }),
  ...say('hurt', 1, 9, {
    carpet: 'You left some blood on my carpet. We\'re coming to collect the rest.',
    rat: 'I saw you squirm, you rat. We\'ve got more where that came from.',
    screaming: 'Was that you screaming? That was great. Do it again, I wasn\'t recording.',
    again: ['You\'re bleeding! Finally! Okay, everybody, whatever you just did, do that again!', { from: 4 }],
  }),
  ...say('untouched', 1, 9, {
    warming: ['My men are just warming up. ...You ARE warming up, right?', { to: 3 }],
    report: ['Could you just get hit once? Just once. I have to put something in the report.', { from: 4 }],
  }),
  ...say('sword', 1, 9, {
    time: 'A sword? What are you, a time traveler? Well, we\'ve got time machines too. Stand still and wait for the bang. We\'re jumping to the future, where I\'m tossing your corpse into my burn pit.',
    wipe: ['Do you wipe that thing off between people? That\'s disgusting.', { when: r => r.katanaKills > 0 }],
    lighter: ['You carried that all the way here? You know what\'s lighter? A gun!', { when: r => r.greatswordKills > 0 }],
    prank: ['Okay, I don\'t know what\'s happening right now. My men had guns. This intruder is playing with a fucking sword. I\'m not a fan of pranks. Sound off now, or you\'re all getting shot. ...Hello? ...Hello?', { from: 3, rant: true }],
    ninja: [swordsmanship('rogue ninja attack'), { from: 4, rant: true, when: r => r.katanaKills > r.greatswordKills }],
    highland: [swordsmanship('Highland warrior attack'), { from: 4, rant: true, when: r => r.greatswordKills >= r.katanaKills }],
    medieval: [MEDIEVAL, { from: 4, rant: true }],
  }),
  ...say('kick', 1, 9, {
    rude: 'Stop kicking! Don\'t you know it\'s rude?',
    sidekick: ['What\'s wrong with you? Who brings a flying side kick to a gunfight?', { when: r => r.sideKicks > 0 }],
    tarantino: 'I\'m a Tarantino fan myself, but now is NOT the time for FEET!',
    boards: 'Oh, how cute! A martial arts demonstration. Did anyone bring any wooden boards?',
    floor: ['Stop kicking my men! There are guns all over the floor! Pick one up!', { from: 4 }],
  }),
  ...say('air', 1, 9, {
    dust: ['You brought a plane? Good. Our surface-to-air missiles have been collecting dust.', { to: 3 }],
    ducks: ['Keep calling your birds, I love a good duck hunt. The AA\'s in the blinds. Quack for them again, I dare you.', { from: 2 }],
    paid: ['You know what one of those bombs costs? You could have paid me that much and I would have left!', { from: 4 }],
    another: ['Another plane? Where do you keep getting planes? Who\'s giving one guy air support? They won\'t give ME air support, and I\'m under fucking attack!', { from: 4, when: r => r.planes >= 2 }],
    first: ['You know, it would have been easier if you\'d just had your planes flatten this shithole FIRST. That would have been an explainable reason to abandon post. You could have just walked in after and done whatever you needed to do. But our spotter drones recorded you dropping in, and that footage is on Theatre Command\'s servers, so now WE\'RE stuck FIGHTING YOU!', { from: 5, rant: true }],
  }),
  ...say('heads', 1, 9, {
    free: ['Nice shot. That was a conscript. They\'re free.', { to: 3 }],
    caskets: ['Could you aim for the chest? I\'ve got families asking for open caskets.', { from: 3 }],
    helmets: ['Okay, so maybe I sold the good helmets. How was I supposed to know you were coming?', { from: 5 }],
  }),
  ...say('boom', 1, 9, {
    building: ['Go ahead, blow it up. It\'s not my building.', { to: 3 }],
    boot: ['Stop blowing them up! I have to send something home in the box. What am I supposed to send, a boot?', { from: 4 }],
    boiler: ['Command just called. They asked me how it\'s going, and I said it\'s fine. Then you blew something up. I had to tell them it was the boiler. We don\'t have a boiler! Now they\'re sending someone to inspect the boiler!', { from: 5, rant: true }],
  }),
  ...say('high', 1, 9, {
    stairs: 'Stay up there, then. Saves my snipers the stairs.',
    jump: 'Are you going to jump? Go ahead! When you land, we\'ll shoot your corpse a couple of times, and I\'ll put in the report that we shot you down from there.',
    roof: ['Nice view up there? You can see right in, can\'t you? That\'s because they never gave me a roof! I\'ve been asking for a roof for three years!', { from: 3, when: r => r.map === 'killhouse' }],
  }),
  ...say('pickups', 1, 9, {
    sell: 'Put that back! That\'s not yours. ...It\'s not mine either, but I was going to sell it.',
    yard: 'Stop picking things up! This is a military outpost, not a yard sale!',
    medkit: ['Another medkit? Good. I wanted to keep shooting you anyway.', { when: r => r.medkits >= 2 }],
  }),
  ...say('range', 1, 9, {
    back: 'Sniping from all the way in the back? Staying in the back is MY job!',
    binoculars: 'You\'re so far away I had to find my binoculars to laugh at you.',
    closer: ['Come closer! They can\'t hit anything from there. They can\'t hit anything from here either, but come closer!', { from: 4 }],
  }),
  ...say('bait', 1, 9, {
    hire: 'You shoot one, you wait for his friend, you shoot the friend. That\'s low. I\'d hire you if you weren\'t killing everybody.',
    rule: ['New rule, everybody! If your friend gets shot, he\'s not your friend anymore!', { from: 4 }],
  }),
  ...say('listen', 1, 9, {
    ape: 'Are you listening to this? This is a private channel! I can hear you mouth breathing like an ape.',
    own: 'Stop listening to my radio! Get your own radio!',
    left: [LEFT, { from: 2 }],
  }),
  ...say('gun', 2, 9, { poor: 'Same gun again? Great. Just what this outpost needs. Another poor person.' }),
  ...say('jammer', 1, 9, { broke: 'You broke my jammer? Fuck! I signed for that one with my actual name.' }),
  ...say('sappers', 1, 9, { shot: 'You shot my sappers! Now who\'s going to lay the mines? Me?!' }),
  ...say('doors', 1, 9, { out: 'The doors were programmed to open when somebody died in there. They can\'t detect who\'s on what side! ...We could have just left you locked in. Shit.' }),
  ...say('late', 7, 8, { bribe: ['Okay, let\'s talk like adults. How much are they paying you? I\'ll double it. ...I can\'t double it. I\'ll match it. ...Do you take ammo? I\'ve got loads of ammo. Nobody here is hitting anything with it!', { rant: true }] }),
];

/** As the player arrives. */
export const ARRIVE: Readonly<Record<string, string>> = {
  trespassing: 'You are trespassing on an official military outpost. Turn around now, or state your business. ...Nothing? Okay. Open fire.',
  ten: 'This is a restricted military outpost. You have ten seconds to turn around. Ten. Nine. You know what, I\'m busy. Shoot him.',
  home: 'I\'ve got a barracks full of armed men. You\'ve got you. Go home.',
  lunch: 'Drop your weapon and get on the ground. I\'ve got lunch in twenty minutes, and I won\'t be late.',
};

/** Round 10: after round 9, as his round starts, in the suit, and at the end of it. */
export const BOSS: Readonly<Record<string, string>> = {
  thieves: 'I\'m out of men. Are you happy? I\'m coming down there myself. Let\'s see if you\'re REALLY a problem, or if I\'ve been housing a barracks full of oxygen thieves.',
  suit: 'Fine. FINE! I\'m coming down there. Get my suit.',
  step: 'Stand still so I can step on you!',
  minigun: 'You see this? This is a minigun! Where\'s your minigun?',
  minigunTwo: 'You see this? This is a minigun! Where\'s your minigun? ...Okay, you have a minigun.',
  language: 'You hear that? Back home, that means "fuck off" in our language!',
  stores: 'Stop damaging the suit! I\'m not even supposed to have it! I\'m supposed to send it back to stores on Tuesday!',
};

export const BEG: Readonly<Record<string, string>> = {
  surrender: 'Wait, wait! I\'m done! I\'m done! I surrender! ...Don\'t tell anyone I said that.',
  everything: 'Look, I\'ll tell you everything! Everything! ...I don\'t know anything! But I\'ll tell you!',
  command: 'You kill me and all of Theatre Command comes down on this place! You want that? You don\'t want that!',
  officer: 'Come on, you can\'t kill me! I\'m an officer!',
  valuable: 'I\'m too valuable to kill! Ask anybody! ...Not them. Don\'t ask them!',
  outpost: 'Okay, okay, okay! You can have the outpost! Take it! I hate this outpost!',
  orders: 'I was just following orders! ...Okay, I was giving the orders. But somebody gave ME orders!',
  /** Only with men of his alive near him. */
  them: 'Shoot them! They\'re right there! I don\'t even like them!',
};

export const PLAYER_DIES: Readonly<Record<string, string>> = {
  told: 'Ha! I told you to turn around! Did everybody hear me tell him?',
  again: 'Is he dead? Shoot him again. ...Okay. Nobody has to know how long that took.',
  pockets: 'Check his pockets. Anything good is mine.',
};

/** What is overheard: his order, his man's answer, and now and then the last word. */
export type OrderKey = AdaptationId | 'ambush';
export const OVERHEARD: Readonly<Record<OrderKey, readonly [order: string, reply: string, last?: string]>> = {
  mortars: ['He\'s dug in. Mortars, flush him out.', 'Yes, sir.'],
  snipers: ['Smoke him out and put a sniper on the door.', 'Sniper moving.'],
  smoke: ['Smoke him out and put a sniper on the door.', 'Sniper moving.'],
  jammers: ['Kill that bloody sonar. Get the jammer up.', 'On it, sir.'],
  sappers: ['Rig everything he touches.', 'Sappers moving.'],
  spread: ['He\'s blowing you up in bunches. Spread out.', 'Spreading out, sir.'],
  shotguns: ['He\'s got a sword. Shotguns up front.', 'Gladly, sir.'],
  /** With no doors to shut: the Kill House. `ambush` is the one with doors. */
  cloakers: ['He won\'t stand still. Get the cloakers in there.', 'Cloakers moving.'],
  ambush: ['Next time he runs in, shut the doors on him.', 'Cloakers moving.'],
  manpads: ['Get the rockets up. I want that plane in pieces.', 'Launchers moving.'],
  radioJammer: ['He\'s calling planes again. Jam his radio.', 'On it, sir.'],
  helmets: ['He keeps going for the head. Heavy helmets, everybody.', 'We\'ve only got six, sir.', 'Then six of you.'],
  noSurrender: ['Anyone who surrenders, I\'ll shoot you myself.', '...Yes, sir.'],
  radioSilence: ['He\'s listening to us. Radios off.', 'Going dark.'],
};
