# Proposal: squad chatter 2 — soldiers who talk to each other and notice things

**Status (2026-12-02): fully built on branch `chatter-2`: stages 1 to 6, the four voices and every row voiced in them (23,088 clips; ten prisoner rows text only by the owner's decision). See `docs/notes/chatter.md`, "The four voices". Not merged into `dev` or pushed.** Builds on `docs/proposals/squad-chatter.md`
(stages A to I, built) and the owner's spec `docs/design/squad-comms.md`. That spec already asked for personalities per soldier and
for answers like "Where is he?" → "Second floor, left window!"; neither was built. The burn lines (`burn-lines-script.md`) are
being built in another job right now and are not part of this plan, except that part A takes over their on/off switch.

Every example line below is only there to show the tone. The real lines get written later, batch by batch, for the owner's OK.

## 1. What the owner asked for

- **Call and response.** Lines are said *to* someone, and someone answers. For example: a man calls for help, a buddy comes and
  drags him ("I've got you"), the wounded man thanks him, and reacts if his rescuer is killed.
- **Notice the player's gear.** The player's weapon (a sword, then "correction, an energy sword"), akimbo pistols, gear nobody
  should be able to carry (the Howitzer, the heavy guns).
- **Helmet lines apart from plate lines.** A cracked helmet is not "plates cracked".
- **Wounds limit speech.** A concussed or badly wounded man doesn't say "Ha, plate caught it, try again". Fire already works this
  way in the burn job; do the same for every other state.
- **Hazards.** Napalm, white phosphorus.
- **Witnessed moments.** A man blows himself up ("let's tell Command it was enemy fire"), a frag or flash lands at a buddy's
  feet, a run of sword kills ("subject may be a ninja").
- **Lots of rare lines.** Breeze makes lines free, so fill the game with lines you only hear in one exact moment.

### The tone, as I read it

- **Professionals facing something absurd.** They are ordinary soldiers in a bureaucratic army. The jokes come from men trying to
  stay on procedure ("All callsigns, be advised...") while the target is carrying artillery on his shoulder. Deadpan, never wacky,
  never winking at the player.
- **Specific, not generic.** Test every line: *could it play in any other moment?* If yes, it's filler.
- **Talking to someone.** Nearly every new line has a listener. Many have an answer written for them.
- **Horror stays serious.** Burns, the dying and a rescue gone wrong are played straight. The jokes come from the healthy, the bored
  and the confused, never from the man with no legs.
- **Not psychic.** They only comment on what they saw or heard.

## 2. What exists today (the parts that matter)

- **The lines.** 1,026 lines (`chatter/lines.json`), two trooper voices (`t2`, `t3`), 5,597 clips, 77 MB.
- **How a line is picked.** The picker already prefers the line with the most matching facts (`rules.ts`). That's a good base:
  adding new facts makes specific lines beat generic ones on their own.
- **Answers.** Only fixed pairs exist: "Frag out" → "Copy", "Reloading" → "Covering", a contact report → "Copy" (`CHAIN` and
  `NET_CHAIN` in `comms.ts`). No answer is written for a particular call. No exchange is longer than two lines, apart from one
  hard-coded scene (the dead-radioman check).
- **Rescues are silent.** The drag-and-heal behaviour is already built (`behaviours.ts`, `index.ts`). A helper runs to the man,
  drags him if he's in the open, treats him (4.5 s, or 2.6 s for a medic), and he stands up at 40% health. If the helper is killed,
  someone else is sent. The only voice in all of it is "Medic!" and "I'm going for him!".
- **Weapons.** The soldiers have no idea what the player is holding. "Habit" lines count kill types (headshots, blasts, blade,
  backs) and speak once after 4.
- **Helmet hits use plate lines.** A helmet stopping a round says the same lines as a chest plate. The cocky ones are among them:
  "Ha. Plates held.", "Armour held. Try harder.". **The same helmet hit rings his bell for 2.4 s** (`wounds/index.ts:190`), so
  today the cocky line plays exactly while he's dazed. That's your complaint in one bug.
- **What limits speech.** Only a throat or lung wound (he goes silent) and fire (silent; the burn job is adding its own lines).
  Concussion, a rung bell, being knocked down, a lost arm, crawling and having surrendered don't limit speech at all.
- **Personalities.** Every line has a personality field. It's empty on all 1,026.
- **Call-ins and brain chips.** A call-in gets one generic fear line. Decoy, Bulwark, cloak, Blink, Gun Kata and Focus are never
  mentioned.
- **Hazards.** Soldiers walk around world fire but never mention napalm, phosphorus or burning bodies.
- **Their own grenades.** A frag hurts the thrower and his friends, and a flashbang dazes friends within 5 m. Nothing is said about
  it. A grenade doesn't record who threw it, so that needs adding.

## 3. The plan, in six parts

### Part A: "Could he say that?" — speech limits by condition

When a soldier is about to speak, the game works out his condition, and the condition decides which lines he may say. Lines already
carry a mood tag (calm, urgent, cocky, scared, pain and so on). So this is mostly a table, not a rewrite.

| Condition | When | May say | May not say | New lines needed |
|---|---|---|---|---|
| **Fine** | default | anything | — | — |
| **Bell rung** | Several causes: a helmet stops a round, or a glancing head hit (2.4 s); a blast concussion (3–6 s); a friendly flash within 5 m (1.5 s); getting up from a knockout (kick, stomp, blast) | short dazed lines, pain | orders, callouts with directions, cocky lines, taunts, jokes | dazed lines ("...What hit me?", "Can't hear. Can't hear anything."), and coming-back lines when it wears off ("Okay. Okay, I'm good.") |
| **Hurt** | wounded but standing (limp, arm wound, gut) | tactical calls said through pain | cocky lines, taunts, jokes | hurt versions of the common calls ("Reloading— ah— reloading!") |
| **No arm** | arm or hand lost | pain, medic, fear, warnings | reloading, "frag out", "covering" (he can't do any of them) | a few |
| **Down** | on the floor, crawling, bleeding out | medic, answers to his rescuer, warnings, dying lines, begging | everything else | the rescue lines (part B) |
| **Dying** | the last 3–6 s | dying lines | everything else | exists |
| **On fire / burnt** | burn job | the burn job's four sets only | everything else | being built elsewhere |
| **No voice** | throat or lung wound | nothing | — | exists |
| **Broken** | broken morale, fleeing, cowering | panic, fleeing, begging | orders, cocky lines | mostly exists |
| **Captive** | surrendered, cuffed, questioned, lifted by the drone | captive lines | everything else | new (see part D) |

Two rules on top:

- If an answer (part B) falls to a man who can't give it, someone else answers. Or he answers in his condition: "Say again? My
  ears—".
- A man speaks about his condition when it changes, not all the time.

**Helmet lines, new and separate from the plates:**

| Set | When | Example tone |
|---|---|---|
| `helmetHeld` | A round stops on his helmet. **Always said dazed**, because that hit rings his bell. | "Hit my— helmet held. I think." / "Head shot, I'm fine, I'm fine— am I fine?" |
| `helmetGone` | The helmet is knocked off | "Lost my helmet!" / "Lid's gone! Keep him off my head!" |
| Buddy check (part B) | A friend sees it | "You good?" → "...What?" → "He's good." |

The chest plate keeps `plateHeld`, `plateGone` and `pierced`, and its cocky lines only play while he's Fine. The riot shield and
the ward borrow the plate lines today; each could get a small set of its own (optional). When the Commander orders stronger helmets
and they keep saving men: "These new lids are worth every credit."

### Part B: Conversations

A conversation is a small written script of 2 to 5 lines. It names who starts and who answers, and the lines are written together
so every answer fits its call. Each man still speaks in his own voice, and the normal picker still chooses his line.

How it runs:

1. **Something happens.** A man goes down, a sword is seen, a frag lands among friends.
2. **The game picks who takes part.**
   - Whoever saw it starts.
   - The answer comes from the nearest squadmate who can hear him and is able to talk. On the radio, it comes from another
     squad's radioman.
   - Sometimes the squad leader cuts in as a third voice.
3. **The lines play in order with natural gaps.** Each step can depend on what happened since. If the man who should answer has
   died, the next line is about that ("Hale? ...Hale?").
4. **Anything urgent cuts the conversation:** a grenade, a contact call, a man down. It doesn't pick up again, except very rarely
   as a joke ("As I was saying—").
5. **Limits, so it stays a treat.**
   - At most one conversation per squad.
   - A gap of about 25 s between funny ones across the map.
   - Warnings always win.

Each step is a small pool of lines that all fit after any line of the step before. Three steps with 5 lines each give 125
different conversations from 15 recordings. When a joke needs one exact answer, the call and its answer are written as a fixed pair.

**Shouted or radio.** Within about 20 m they shout to each other, and you hear it only when you're near. Farther apart, they use
the radio, which you hear across the map through the radio filter. A conversation stays on the channel it started on. The radio
ones give you news from elsewhere on the map ("All callsigns, be advised...").

#### The rescue, with every turn it can take

| Moment | Speaker | Tone |
|---|---|---|
| He goes down | the wounded man | "Medic!" Or his buddy's name, if the buddy is alive. |
| A helper is sent | the rescuer | "Hang on, I've got you." His buddy says his name. A medic is calm: "Let me see it." |
| He answers | the wounded man | "Hurry." / "Thank God." If the player is close: **"Don't! He's waiting for you!"** (he knows he's bait) |
| The drag starts | rescuer, then the wounded man | "Moving you. This'll hurt." → a yelp |
| Escorts come (if sent) | an escort | "Go, I've got you covered." |
| Treatment | the rescuer | "Pressure here. Hold it. Hold it." |
| He's back on his feet | the rescuer → the wounded man | "You're good. Up." → "I owe you one." |
| He can't stand (spine or leg) | the rescuer → the wounded man | "You're gonna be fine." (a lie) → "Don't lie to me." |
| The rescuer is killed mid-drag | the wounded man | screams the rescuer's name; his next lines are about him |
| The wounded man dies mid-drag | the rescuer | "Stay with me— ...He's gone." Then he fights on, bitter. |
| Later, the rescuer dies | the man he saved | "He pulled me out!" (his own grief line, plus revenge) |
| Later, the saved man dies | the rescuer | "I just patched him up!" |

Each man remembers who saved him, for the rest of the match. That's what makes the later lines possible.

#### Other conversations

| Moment | Conversation |
|---|---|
| Asking where the player is (from the owner's spec) | "Where is he?" → "Second floor, left window!" The answer uses the real direction and height. |
| Lost him | "Anyone see him?" → "Negative." → "He likes roofs. Check the roofs." (uses the match memory) |
| After a fight | Leader: "Sound off." → each survivor: "Up." → silence where the dead should answer → "...Martinez? ...Okay." |
| An order nobody likes | Leader: "Push the gate." → the nervous one: "Into *that*?" → "That's an order." |
| Too many reloads | "Reloading!" → "Again?" |
| Revenge | "That's for Hale!" → a friend: "Get some!" or "Easy, easy, you'll get yourself killed." |
| A helmet check | (above) |

### Part C: Noticing the player's gear and tricks

**What counts as noticing.**
- A soldier notices something only if he saw it (the player in view, within about 40 m) or heard something you can't mistake
  (the Howitzer, the Iron Storm, the spin-up of a rotary gun).
- The first squad to notice reports it on the radio. After that, every squad knows, so later lines can build on it: "Still got
  the howitzer?" → "Still got the howitzer."

**Memory for the match.** The game remembers which weapons the player used and how many kills each one got. That allows:

- first sighting: a report and a short conversation
- a switch: "He's changed to the sword."
- coming back to one: "He's back on the howitzer." → "Of course he is."
- counting: "That's six with the shovel."

**Nicknames.** Once they know his gear, the call-outs use it as his name: "Sword guy, left side!", "Howitzer's on the roof!". In
co-op, this is how they tell the players apart: "The one with the sword is flanking, the howitzer one's on the roof." If two
players carry the same gear: "Why are there two with swords?"

#### Weapons

| Gear | What they notice | Example conversation (tone only) |
|---|---|---|
| SWORD (katana) | a man with a sword | "All callsigns, target is carrying a sword." → "...We have rifles." → "Tell that to Second Squad." |
| Energy blade mod | the sword glows; men vanish when cut; it goes through plate | "Correction: the sword is glowing." → "Why is it glowing?" → "Nobody knows why it's glowing." |
| Sword blocking bullets | the guard stops rounds | "He's blocking our rounds with it!" → "You can't *do* that!" |
| Akimbo (SMG, Rivet, Ultramag, Judge, Autoraffica) | two guns | "He's got two pistols!" → "Okay, that's kind of sick." → leader: "Stop admiring the target." |
| 105MM HOWITZER | artillery on his shoulder | "Is that a howitzer?" → "Negative, howitzers have wheels." → *boom* → "...Amend that." |
| IRON STORM | 36 barrels | "How many barrels is that?" → "Yes." |
| TROMMEL, PILEDRIVER | a mounted gun carried by hand | "He's hip-firing a mounted gun!" → "Where's the mount?" → "*He's* the mount!" |
| AUTOCANNON | it knocks him back every shot | "It keeps knocking him over." → "Then shoot him while he's over!" |
| FLAIL (belt-fed) | they wait for a reload that never comes | "Why isn't he reloading?" → "Belt-fed." → "...I hate belt-fed." |
| AUTOCLAVE (microwave) | men swell and burst | "Is Reyes... swelling?" → "Don't look at him. *Don't look at him.*" |
| GAFF (harpoon on a reel) | men reeled in | "He harpooned Dekker!" → "Like a fish?" → "*Exactly* like a fish!" |
| STAKEGUN | men pinned to walls | "He nailed Moss to the wall." |
| KILN (napalm hose) | fire | "Flamethrower! Spread out!" (and the hazard calls in part D) |
| LANCE | an energy beam | "What does the manual say about energy weapons?" → "Pray." |
| QUIVER (homing missiles) | rockets that turn | "The rockets are turning!" → "Rockets don't turn!" → "*These* do!" |
| RGL sticky rounds | a bomb stuck on a friend | "Hey. Something's stuck on your back." → "What?" → *boom* → a third man: "...It was a bomb." |
| SATCHEL CHARGE | charges on walls | "He's putting charges on the wall! Clear the wall!" |
| SPADE, PRYBAR, COSH, SHIV | tools as weapons | "He's using a shovel." → "To dig?" → "Not to dig." |
| AUTORAFFICA smart aim | the pistol finds heads | "His pistol is aiming *for* him!" |
| Big mags (Thresher drum, Flail 200 box) | the size of it | "That drum's bigger than my head." |
| Suppressor | no sound | "I can't tell where it's coming from!" |
| Pistol + riot shield | he has their gear | a riot trooper: "He's got a shield. That's *our* thing." |
| Kicking a grenade back | their own grenade returns | "He *kicked* it back!" → "Who kicks a grenade?!" |

#### Brain chips and hardware

| Gear | Example |
|---|---|
| Decoy | "I've been shooting at a picture of him." → "For how long?" → "...A while." |
| Bulwark | "He put up a wall. He *carries* a wall." |
| Phase (cloak) | "He's gone. He just— gone." → "People don't just go." |
| Blink | "He teleported." → leader: "Do *not* say 'teleported' on an open channel." |
| Focus (slow-mo; to them the player is impossibly fast) | "How is he moving like that?!" |
| Gun Kata (said by a survivor) | "Everybody dropped at once. *Everybody.*" |
| Dread | "Does anyone else feel... wrong?" → "Shut up. Yes." |
| Scramble | "Vance, what are you doing?!" → "I don't know! I don't *know!*" |
| Voice Box (a surrendered man fights for the player) | "Hollis is shooting at us!" → Hollis: "Sorry! I'm so sorry!" |
| Jump jet | "He can fly?" → "Since when can he fly?" |

#### Movement and melee

| Feat | Example |
|---|---|
| Wall run | "He's running on the wall!" → "Then shoot the wall!" |
| Slide under fire | "He slid *under* it." |
| Bunny hopping, dashing | a marksman: "Hold *still*!" |
| Kicks | "He kicked Sato across the room." → "With his foot?" → "With his foot." |
| Head stomp | "He jumped on Cole's head." |
| Kicked off a ledge | "He kicked Ward off the roof!" |
| Ground slam | "He came down out of the sky and we all fell over." |
| A run of blade kills (your "ninja", generalized) | "Command, request we reclassify the target." → "As what?" → "...Ninja." → "That is not a recognised category." |

### Part D: Witnessed moments (the rare ones)

#### Own goals and friendly fire

| Moment | Example |
|---|---|
| A man kills himself with his own frag | "For the report: hostile ordnance." → "It was *his* grenade." → "Hostile. Ordnance." |
| A frag kills a friend | "You killed Pike!" → "He was *in the radius!*" |
| A frag lands at a friend's feet | "Watch your throw, I'm *right here*!" → "Then *move*!" |
| A friendly flash dazes his own men | the dazed man: "Who threw that?!" → the thrower: "...Him. The enemy did." |
| A rocket back-blast hits a friend | "Watch the back blast, you nearly cooked me!" |

#### How a friend died

Each of these gets its own grief lines, in place of a plain "Man down":

| How he died | Example |
|---|---|
| Head cut off | "Where's his head? Where's his *head*?" |
| Blown apart | "There's nothing left to drag." |
| Vaporized by the energy blade | "He was there. He was *just* there." |
| Boiled (Autoclave) | played straight, horror |
| Harpooned and reeled in | "It dragged him away! It *reeled him in!*" |
| Kicked to death | "He kicked him to death. *Kicked.*" |
| A body flies past a soldier | "Did Bates just fly past me?" |

#### Call-ins (in place of today's one fear line)

| Call-in | Example |
|---|---|
| Airstrike | "Jets! Get under something!" |
| Warthog gun run | "What was that noise?" → "That was Charlie Squad." |
| AC-130 | "Something's circling us." → "Is it ours?" → "We don't own anything that big." |
| Orbital | "The sky just opened." |
| Nuke | on the radio: "Command, we have a bright light over—" then static. Once per run. |
| Sentry | "He has a turret. Who gave him a turret?" |
| Frame (mech) | "He's in a walking tank." → "Since when do tanks walk?" |
| TIAMAT (the ally) | "What *is* that?" → "It's on *his* side." |

#### Hazards

| Hazard | Example |
|---|---|
| Napalm on the ground | "Fire on the ground! Go around!" → "Don't step in it, it sticks!" |
| White phosphorus | "Phosphorus! Don't breathe it!" → "Where do I breathe, then?" |
| Burning bodies nearby | "Don't look at it. Keep moving." |
| A building on fire (the fire overhaul) | "The building's going up! Get out!" |
| Explosive barrels | "Who stacks fuel next to the guard post?" |
| A charge on a wall | "Charge on the wall! Clear the wall!" |

#### Prisoners

| Moment | Example |
|---|---|
| The player lets one go | "He let Hart walk." → "...Can he do that?" |
| The drone lifts a cuffed man | "A drone just took Okafor." → "Took him where?" → "*Up.*" |
| A questioned man talks | He gives up his friends out loud: "Two by the tower! Two by the tower, please!" The game already shows them to the player; now he says it. His squad: "Did Kell just give us up?" |
| A man shot with his hands up | "He shot him with his hands up." → "Nobody's surrendering after that." |
| Cuffed, then lifted | "Where are you taking me?" / "Wait— how high is this going?" |

#### Quiet moments, arrivals, maps and co-op

- **Small talk while unaware** (stealth). Two buddies chat about army life, and a kill cuts them off mid-sentence. For example:
  "Did you file your hours?" → "What hours?" → "Exactly." The jokes are about the Council's forms, the mandatory wellness hour and
  the pension. The owner's spec listed a stealth ladder ("Did you hear that?" → "Probably nothing") as an open idea; this is where
  it lands.
- **Wave arrivals in Endless Humans.** A radio briefing as they arrive, using what really happened last wave: "Command says one
  target." → "One?" → "One. And a lot of paperwork." Then "He's using a sword, by the way." Round 10: "There's nobody after us.
  We're the last ones."
- **Finding a body.** "Found Collins. ...He's been here a while."
- **The Office map.** "He's in Accounting!" → "Keep him away from the archive!"
- **Co-op.**
  - Telling players apart by their gear (part C).
  - "There's two of them!" → "...There's *four* of them."
  - A downed player picked back up: "They picked him back up?!"
- **The player stims.** "He's patching up, push!"

### Part E: Personalities and more voices

Your spec wanted personalities (by-the-book, nervous rookie, cocky veteran and so on). Conversations need them, because an answer
is funny because of who says it.

**The plan.** Each soldier voice gets one personality, and a man keeps it for life. A suggested set of six:

- **Veteran:** dry, unimpressed.
- **Rookie:** nervous; asks what everyone is thinking.
- **Stickler:** procedure, forms, regulations. The Council's voice in a helmet.
- **Wiseguy:** sarcasm.
- **Hothead:** bravado and taunts.
- **Quiet one:** few words; the marksman type.

**How the lines split.**
- Shared lines (contact, reload, man down; all 1,026 existing) need every voice.
- Personality lines only need their own voice. That keeps the clip count sane.
- Conversations are cast by personality: the rookie asks "Is that a howitzer?", the veteran answers flatly, the stickler wants to
  log it.

**Today there are 2 voices**, so a three-man conversation has two men who sound the same. Breeze copies a voice from a sample, so
new voices need samples (question 1 below).

### Part F: Keeping it fresh

- **New lines first.** The game remembers, in the browser and across sessions, which lines the player has heard. When several
  lines fit, it prefers one he hasn't heard yet. This is the "I've never heard that before" lever.
- **Rare lines.** Some lines are once per match. The best gags are once ever per player.
- **Specific beats generic.** The picker already prefers the line with the most matching facts. Parts C and D add the facts, and
  the generic lines stay as the floor.
- **Never noisy.** One conversation per squad. About 25 s between funny ones across the map. A cap on radio lines per minute.
  Warnings always win.

## 4. Rules for writing the lines

1. Every new line has a listener, or answers someone.
2. Specific: a line only makes sense in its moment.
3. Deadpan. The humour is the gap between procedure and the absurd. No memes, no fourth wall, no other games, no brands.
4. Short: radio lines under about 8 words, conversation lines 10 at most.
5. True to his condition: a man says only what his body allows (part A).
6. Swearing as today; no slurs.
7. Names only where the name is the point (grief, rescue). Each name multiplies the recordings by 12.
8. A delivery note on every line ("dazed, slurred", "flat, sarcastic"). Breeze takes it as direction, so the dazed lines sound
   dazed.

## 5. For the builders: what the picker needs to know

**Facts about the speaker**
- His condition (part A).
- Helmet lost, arm lost.
- Who saved him, and who he saved.
- His personality.

**Facts about the player**
- Weapon id and class; whether it's an absurd weapon; melee.
- Energy blade, akimbo, shield, and notable mods.
- Wall-running, sliding, jump jet (polled, because it has no event), cloaked, decoy up.

**Facts about what happened**
- How a man died: beheaded, blown apart, vaporized, boiled, burned, harpooned, blunt, blade, kicked, explosive, his own grenade,
  run over, or a call-in id.
- Hazards close by: napalm, phosphorus, fire, burning bodies.

**Match memory**
- Weapons seen and kills per weapon.
- The player's nickname.
- What last wave cost them.

**New hooks to add**
- The thrower on every enemy grenade (`lob` and `dropGrenade` in `outpost/weapons.ts`).
- Friends dazed by a flash (`updateBangs`).
- Friends in a frag's radius (`clear()` in `listeners.ts`).
- A player-grenade-thrown event.
- The rescue's steps: drag start, back on his feet, rescuer killed.
- Knocked down and getting up.

**How it fits the current code**
- Conversations live in a small new file. Their lines go in `lines.json` as ordinary rows, so the picker, the limits, the voices,
  the clip names and co-op all keep working unchanged.
- New rows go at the **end** of `lines.json` only, because co-op guests look rows up by position.

**Tests**
- No cocky line can be reached while dazed, hurt or down.
- Every conversation step has a line for every condition that can reach it.
- In a 10-minute simulated fight, lines per minute stay under the cap.

## 6. Making the clips

1. **Scripts first.** Write the scripts in themed batches. Each batch gets the owner's OK before anything is generated, as with
   the burn lines.
2. **A generator in the repo.** None exists for chatter yet; `tools/scripts/chatter-voices.mjs` is the old ElevenLabs tool. The new
   one:
   - reads `lines.json` and expands the names
   - calls the local Breeze server with each line's delivery note
   - trims and levels each clip
   - writes the manifest, and picks up where it stopped if interrupted
3. **Automatic take check.** Each clip is transcribed by a local speech-to-text model and compared with its text. Wrong takes are
   made again. Bad takes have shipped before (the purged transport and tank voices). The owner spot-checks a listening page per
   batch.
4. **Size.**
   - A clip averages 14 KB.
   - 1,000 new lines in the 2 current voices is about 28 MB.
   - Each new voice costs about 36 MB just to cover the existing shared lines.
   - Chatter is 77 MB today. The site can take several hundred MB more, but it adds up in git.

## 7. Build order

Each stage is written, approved by the owner, built, tested and voiced on its own, and is playable alone.

- **0. Wait for the burn lines job.** It's editing `comms.ts` and `lines.json` right now.
- **1. Speech limits and helmet lines.** The smallest stage, and it fixes "cocky while concussed" straight away. About 50 new lines. **Built** (116 rows, `chatter/condition.ts`, `states.ts`, `personality.ts`).
- **2. Conversations.** The engine, the rescue, the own goals and friendly fire, and "Where is he?" About 150 lines. **Built** (231 rows, `chatter/conversations.ts`; also lost him, the sound-off, pushback, "Again?", revenge answered, the helmet check).
- **3. Noticing.** Weapons, mods, akimbo, brain chips, feats, nicknames, and telling co-op players apart. About 350 lines. **Built** (620 rows, `chatter/notice.ts`, `kit.ts`).
- **4. Witnessed moments.** Grief by how a man died, call-ins, hazards, prisoners. About 250 lines. **Built** (281 rows, `chatter/witness.ts`).
- **5. Personalities and new voices.** Also small talk and wave briefings. About 300 lines, plus re-voicing the shared lines. **Built** (257 rows, `chatter/quiet.ts`, `arrivals.ts`, casting by `CAST`; the new voices are the voices job's).
- **6. New-lines-first memory, once-ever lines, tuning by play.** **Built** (`chatter/heard.ts`, 9 once-ever rows, `tools/scripts/chatter-tune.mjs`; one panicked man held to a line every 15 s).

## 8. The owner's decisions (2026-12-02)

1. **Voices: 4 in all.** Keep `t2` and `t3` and add two more, `t4` and `t5`. The new two are designed from text prompts in Breeze;
   there are no samples. Each new voice gets every shared line, so a man dealt one is never silent.
2. **One fixed personality per voice.** Four personalities, one per voice: **Veteran** (dry, unimpressed), **Rookie** (nervous,
   asks what everyone is thinking), **Stickler** (procedure, forms, regulations: the Council in a helmet) and **Wiseguy**
   (sarcasm). A man keeps his voice, and so his personality, for life. The Hothead and Quiet one from part E are dropped. Bravado
   (talking big) stays as a separate trait.
3. **Tone: as written** in section 1.
4. **The Commander: left out.** He never answers the troops.
5. **Build everything in one go**, stage 0 to 6, with no questions to the owner. The builders make their own best calls and list
   them in their reports. Commit locally on branch `chatter-2`, never push.
