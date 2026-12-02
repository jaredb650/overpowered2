# Squad chatter 2: what a man can say, and talking to each other

Built on branch `chatter-2` (stages 1 to 4 of `docs/proposals/squad-chatter-2.md`). The chatter system itself (rows, the picker,
the radio, the voices) is `docs/design/squad-comms.md` and `docs/proposals/squad-chatter.md`; this note is what stages 1 to 4
added. All new rows are **text only** for now (no clip; the feed shows them and the synth grunt stands in, as for any row without
a take). A later stage records them in all four voices. Every new row carries a `direction` field: the delivery note for Breeze.

## Stage 1: "Could he say that?" (`src/enemies/outpost/chatter/condition.ts`)

When a man is about to speak, `conditionOf(s, now)` reads his body, worst first:

| Condition | When (fields read) | May say |
|---|---|---|
| mute | `injuries.mute` (throat, lung) | nothing (as before) |
| burnt | `burnMuted(e)` (enemies/burnt.ts) | only the burn job's four sets, through `Comms.burnLine` (unchanged) |
| captive | `surrendered`, `cuffed`, `collared`, or a questioned man with `nonHostile` (a Voice Box recruit) | captive lines, surrender, begging, pain, the fake surrender's shout |
| dying | `injuries.condition === 'mortal'` | dying, scream, hit, beg, medic, last stand, his rescue answers |
| down | `downed`, `injuries.floored`, `crawling` | pain, medic, begging, warnings (`rescueBait`), answers to his rescuer, his last stand |
| dazed | `injuries.concussed(now)` (helmet ring 2.4 s, glancing head hit, blast 3–6 s, a friendly flash 1.5 s), `e.rising > 0`, knocked flat (`e.downed` while not wounded-down), or `Soldier.dazedUntil` (2 s after a get-up) | pain, panic, his own dazed lines; no orders, no callouts, no fear speeches, nothing cocky |
| broken | morale `broken`, fleeing, cornered | pain, fear, panic, grief, holding out, a bravado taunt |
| armless | `maim.gunArm`/`offArm` gone, or `injuries.armL/armR/handL/handR` | pain, fear, grief, callouts, warnings; reload, frag and covering only as his one-handed rows |
| hurt | any wound (`injuries.count > 0`), a limp, hunched | everything but cocky and defiant rows; his hurt variants win where they exist |
| fine | otherwise | anything |

How it works: each concept has a class (pain, fear, panic, grief, hands, order, callout, warn, aid, patient, captive, act, banter,
recover, talk) and each class a set of conditions. A **cocky** row is said only while Fine; a **defiant** row too, except the acts
the game announces (`lastStand`: fine/hurt/armless/down/dying; `fakeOut`: fine/captive; `holdout`: fine/hurt/armless/broken; a
bravado taunt: fine/hurt/broken). A row with a condition among its criteria (`hurt: true`, `armless: true`, `dazed: true`) is
that condition's own variant: said only then, and it outscores the plain rows. Every row's allowed set is worked out once at load
as a bit mask (`ALLOW`), and `rules.ts score()` tests it with one AND (plus the personality and channel, below).

`Comms.say` returns early (before the kind's gap is spent) when the concept has no row for his condition. `Comms.canSay(kind, s)`
asks the same question; the fixed answers (`CHAIN`, `NET_CHAIN`) pass over a man who cannot give them, so the answer falls to
someone who can, and a dazed man answers "Frag out!" in his condition ("What? Say that again?", `ack` rows with `dazed`).

**A man speaks about his condition when it changes** (`chatter/states.ts`, four times a second on the host): knocked flat or
getting up sets `dazedUntil`; going dazed says `dazed` (60 %, unless he just spoke, e.g. his helmet line), with `knocked` or
`blast` variants; coming out of it says `cleared` (50 %); a Voice Box recruit says `recruitJoin` once and now and then
`recruitSorry` to his old squad. A man inside a conversation answers in it instead.

**Helmet apart from plate.** `DamageResult.helmet` (set in `enemies/damage.ts` when the plate in the way `isHelmetPlate`).
`reactions.ts`: a helmet stop says `helmetHeld`, a helmet knocked off says `helmetGone` (both written dazed: that hit rings his bell
in `wounds/index.ts onPlate` before the event); a round through a helmet is the head wound's to voice. A chest plate keeps
`plateHeld`/`plateGone`/`pierced`; its cocky rows only while Fine, and a hurt man has his own `plateHeld` rows. The riot shield and
the ward keep the plate lines (their own small sets were optional and are not built).

**Captives.** `prisoner:cuffed` says `cuffed`, `prisoner:secured` (the drone lifts him) says `lifted`. A questioned man gives up
his friends as rows now (`captiveTell` with `{squad}`, `{count}`, `{place}`, an `ambush` and a `one` variant; `captiveNone`;
`captiveLie` with `{place}`); the old hand-written sentence is the fallback when the row cannot be said (`prisoners.ts`).

**Personalities** (`chatter/personality.ts`). A man's personality is his voice's: `personalities.json` in the chatter folder
(`{ "veteran": "t2", ... }`, written by the voices job) is read with an eager glob; until it exists the provisional pairing is
t2 = Veteran, t3 = Wiseguy. A row with `personality` is said only by that personality; null rows are shared. Rookie and Stickler
rows exist but nobody says them until their voices are dealt (`VOICE_COUNT` stays 2). Bravado stays its own trait.

Stage 1 rows (116): helmetHeld 13, helmetGone 9, dazed 11, cleared 9, captiveTell 7, captiveLie 3, captiveNone 3, cuffed 5,
lifted 4, recruitJoin 3, recruitSorry 5; hurt variants of reloading 6, contact 4, covering 3, frag 3, flash 3, ack 3, moving 3,
plateHeld 4; armless variants of reloading 3, frag 3, covering 3, medic 3; dazed `ack` 3.

## Stage 2: conversations (`src/enemies/outpost/chatter/conversations.ts`)

`Comms.talk` is a `Conversations` engine, stepped from `Comms.update()` (host only; a guest returns at once and hears each line
through `net/world/chatter.ts` like any row, since every step is a row). A conversation is a cast (`a` starts, `b` answers, `c` a
third) and up to 8 steps; each step is a concept (a pool of rows), a speaker, who the line is about (`{dead}`), optional facts,
a pause, and a branch (`pick`) evaluated when the step comes due. Pool: 6 conversations, 8 steps each, reused.

- **Casting**: the nearest squadmate in earshot who can say the step (`canSay`), preferring personalities (the Rookie pushes
  back and asks where he is, the Veteran or Wiseguy answers a reload, a Veteran radioman gives the habit hint). A man who cannot
  say his step is replaced (`recast`) or the step is left out; if the starter cannot, the conversation ends.
- **Gaps**: the line's airtime, then 0.2 to 0.6 s, plus a step's own pause (the sound-off's 1.6 s silence before a dead name).
  A step whose speaker's squad is talking waits up to 4 s, then is left out.
- **Cuts**: a URGENT or critical line by anyone in the squad ends it (`heardLine`); a funny one picks up again 8 % of the time with
  `resume` ("Anyway. Where was I?"). Rescues, deaths by frag and the like are not cut: they are the urgent business.
- **Limits**: one per squad (a weightier one, `WEIGHT`, pushes a lighter one off: rescue and frag deaths 3, own goal, where,
  lost, sound-off and later grief 2, the funny ones 1, the at-the-feet joke 0); `FUNNY_GAP` 25 s map-wide between light funny ones;
  `PER_MINUTE` = 12 conversation lines a minute map-wide; shouted only within `SHOUT_RANGE` 20 m (a rescue carries 45 m),
  beyond it the radio; a conversation keeps its channel (`ChatterFacts.channel` picks only rows on that channel).
- **Fixed chains kept**: `CHAIN` and `NET_CHAIN` still answer "Frag out!" and the contact report. `Comms.say` asks
  `talk.said(kind, s, until)` after each line; it returns true only for the third "Reloading!" in a minute, when "Again?"
  takes the place of "Covering!".

The conversations:

| Id | Trigger | Steps |
|---|---|---|
| rescueGo | `index.ts assignAid` (with the first escort `sendEscort` sent) | rescuer `rescue` (buddy: his name; medic: calm rows) → patient `rescueReply`, or `rescueBait` when the player is within `BAIT_WARN` 14 m of him → escort `escortGo` |
| rescueDrag | `behaviours.ts aid`, the drag starts | `dragStart` → `dragYelp` |
| rescueTreat | `beginTreatment` (70 %) | `treating` |
| rescueUp | after `wounds.revive`, on his feet | `revived` → `thanks`; remembered in `saved` (uid → uid) for the match |
| rescueStable | after `wounds.revive`, cannot stand | `cantStandLie` → `dontLie` |
| rescuerKilled / patientDied | `Outpost.onDetach` → `talk.detached(s)` before the links are cleared, killed only (`health <= 0`) | the other one of the pair, about the dead man |
| saviorDied / savedDied | the same, later in the match, from `saved` | the man he saved / the man who saved him |
| helmetCheck | a `helmetHeld` line (50 %), a squadmate within 12 m | `youGood` → `youGoodReply` (dazed rows while still rung) → third `hesGood` (`wasDazed` rows) |
| ownGoal | a frag kills its own thrower (`thrown` ledger, not a dropped last-stand grenade) | witness `ownGoalReport` → second witness `ownGoalObject` → `ownGoalInsist` |
| fragKilled | a frag kills a friend of the thrower | witness `fragKilled` → thrower `fragKilledReply` |
| atFeet | a thrown frag lands within 2.5 m of a friend (60 %) | `watchThrow` → `thenMove` |
| flashed | a friend's flash dazes his own men (`updateBangs`, 70 %) | the dazed man `whoThrew` → thrower `blameEnemy` |
| backBlast | a friend in the rocket's back blast (`listeners.ts backBlast`, 50 %) | `backBlast` → `backBlastReply` |
| where | slow scan: a squad knows he is about (`knownAt` < 12 s) but cannot see him, someone can (45 s a squad, 15 s map-wide) | `whereIsHe` → `hereHeIs` read from the asker's view (`SayWith.view`): clock, `above`, `roof` (> 6 m up), `below`, `behind`, `charging`; on the radio the compass (`{cardinal}`) |
| lost | nobody has seen him for `LOST_AFTER` 10 s and this squad had him (30 s map-wide) | radioman `anyoneSee` → another squad's `negative` → `habitHint` from the side's habits (`high`, `flanks`, `blade`, `heads`, `blasts` at 2+) |
| soundOff | the squad lost men in a contact and has had 22 s quiet | leader `soundOff` → up to 3 `soundUp` → 1.6 s silence and `soundOffDead` per dead man (2 at most) |
| pushback | the leader's `breach`, `rushing`, `flushing`, `cutoff` (22 %) | `pushback` → leader `thatsAnOrder` → (55 %) `fineGoing` |
| reloadAgain | third `reloading` in 60 s (60 %) | `reloadAgain` → `reloadAgainReply`, instead of `covering` |
| revenge | a `revenge` line (50 %) | `revengeAnswer` (backing him up or telling him to get down) |

**Grenades now carry their thrower**: `weapons.ts lob` and `dropGrenade` call `talk.thrown(s, spot, fuse, flash, deliberate)`; a
10-entry ledger matches a `frag` kill to the throw by place and time (0.7 s); `Outpost.flashbang(at, fuse, by)` keeps the thrower.

Stage 2 rows (231): rescue 7, rescueReply 5, rescueBait 5, escortGo 4, dragStart 5, dragYelp 4, treating 6, revived 4, thanks 6,
cantStandLie 4, dontLie 5, rescuerKilled 5, patientDied 4, saviorDied 5, savedDied 4, youGood 5, youGoodReply 7, hesGood 7,
ownGoalReport 4, ownGoalObject 4, ownGoalInsist 4, fragKilled 4, fragKilledReply 4, watchThrow 4, thenMove 4, whoThrew 4,
blameEnemy 4, backBlast 4, backBlastReply 4, whereIsHe 7, hereHeIs 19, anyoneSee 4, negative 4, habitHint 13, soundOff 4,
soundUp 5, soundOffDead 6, pushback 6, thatsAnOrder 5, fineGoing 4, reloadAgain 5, reloadAgainReply 4, revengeAnswer 6, resume 3.

## Engine additions for stages 3 and 4 (`chatter/conversations.ts`, `rules.ts`)

- A step can carry its own `channel` (a squad's shouted talk relayed on the radio by its operator), a `waitFor` (the line waits
  for something to happen, at most `waitMax` s, else is left out: "...Amend that." waits for the howitzer to go off), `personal`
  (his personality's own row wins: `ChatterFacts.personal` adds one point to a row whose `personality` matches; unset, as in
  stages 1 and 2, a personality row is only a filter), `patience` (seconds it waits for its squad's turn; noticing steps wait
  `PATIENCE` 7 s, others `STEP_WAIT` 4 s) and `essential` (the opening line: left out, the conversation ends rather than answer
  nothing).
- A conversation has a `subject` (a fact name: 'sword', 'airstrike', 'napalm') passed to every step as a fact, `said` (lines so
  far) and `serial` (which opening). `Conversations.opened` logs every opening and whether it was a light funny one.
- New ids: `notice`, `noticeRadio`, `gearBack`, `gearCount`, `coopCount`, `coopSame`, `hazardJoke` (light, keep the 25 s gap,
  weight 1); `callin`, `callinRadio`, `prisoner`, `moment`, `stuck` (weight 2, not light); `death` (weight 3). `death` and
  `stuck` are not cut by urgent lines.
- New condition class `joke` (`condition.ts`): the bewildered questions and deadpan answers (`noticeAsk`, `noticeAnswer`,
  `noticeAfter`, `gearBackReply`, `gearCountReply`, `coopSameReply`, `hazardJoke`, `hazardReply`) are said only by a man who is
  Fine. `deathSeen` and `bodiesSeen` are grief; `callinAsk`/`callinAnswer` fear; `hazardWarn` a warning; the rest callouts.
- `URGENT` gains `deathSeen` and `hazardWarn`: a hazard warning never waits for the line gap or the funny gap, and it cuts a joke
  in the air. `KIND_GAP`: `holdStill` 30, `hazardWarn` 5, `momentSeen` 12, `bodiesSeen` 20.

## Stage 3: noticing (`chatter/notice.ts`, `chatter/kit.ts`)

**What counts as noticing.** Twice a second `Noticing` builds a table of the players (the host from `ctx.weapons`, each guest from
`ctx.coop.remotes`: `remote.watcher.holding` and `watcher.has(mod)`, the guest's own `held` word; akimbo from the pose's `-ak`
tag; position from the remote's body). A man notices a player only if he `sees` him, is after him (`Enemy.quarry` at the
player's position; alone, whoever he sees is the player) and is within `NOTICE_RANGE` 40 m. The unmistakable sounds are heard by
men who cannot see him, within `HEAR_RANGE` 140 m: the howitzer's and the Iron Storm's shots (`weapon:fired`), a heavy gun
spinning up (`weapon:loop` kind `spin`: the Trommel, Piledriver and autocannon). Guest shots raise no `weapon:fired` on the host,
so a guest's gear is noticed by sight only.

**Subjects** (`kit.ts`, plain words, never the catalogue's names; a test checks): `sword`, `energyBlade` (`swordEnergy`),
`akimbo` (the five akimbo guns), `shield` (`<gun>Shield`), `howitzer`, `ironStorm`, `mountedGun` (Trommel, Piledriver),
`autocannon`, `beltFed` (Flail), `autoclave`, `harpoon` (Gaff), `stakegun`, `flamer` (Kiln), `beam` (Lance), `homing` (Quiver),
`sticky` (RGL `mglSticky`), `satchel`, `shovel`, `crowbar`, `cosh` (the baton, said "baton"/"little club"), `knife`,
`smartPistol` (Autoraffica), `bigMag` (Thresher; Flail and Piledriver boxes). Event subjects: `parry` (a `sword_deflect` hit),
`suppressed` (a man drops within 0.35 s of a suppressed shot and his squad saw nothing), `grenadeKick` (new event `player:punt`
from `Kick.ts` when a kick bats a live grenade), `decoy` (5 s after `decoy:deployed`, a man within 35 m), `bulwark`, `cloak`
(`chip:used` phase, a man who saw him in the last 1.6 s), `blink` (on the radio), `focus` (`chip:used` focus, a man who sees
him), `kata` (`chip:kata`, a survivor of a squad that lost two men within 3 s), `dread` (`dread:cast`, within 30 m),
`scramble` (`scramble:triggered` infantry: a friend, and the scrambled man answers), `turncoat` (a Voice Box recruit within 30 m
of a man of the side he left; the recruit answers with his own `recruitSorry`), `jets`, `wallRun`, `slide` (under fire: the
seer fired in the last 1.2 s), `kickFly` (a kick hit that did not kill), `ledge` (a kicked man down 3 m within 2.5 s), `slam`
(a big `player:slam`), `ninja` (`NINJA_KILLS` 4 blade kills in 25 s: the radio asks for a new threat category, four lines).

**Reporting.** The first man to notice says it to his squad: `notice` (or `gearSwitch`, "He's swapped to artillery!", when he
changed from something they had seen) -> `noticeAsk` (the Rookie first, then Stickler, Wiseguy, Veteran) -> `noticeAnswer` (the
Veteran first) -> for the howitzer, Iron Storm and homing rockets `noticeAfter`, waiting up to 8 s for the gear to be used.
40 % of the time the squad's operator relays it on the net (`radioNotice`). A radioman or leader with nobody near puts it on the
net instead (`radioNotice` -> another squad's `radioNoticeReply`), as are Blink and the ninja request. The side knows a subject
(`known`) from the moment its report opens, and forgets it again if the report itself was never said (a busy squad), so the
next man may say it; after `GIVE_UP` 40 s in plain view it is known silently. The sword's glow is said only after the sword
("Correction: the sword is glowing."). Every event subject is once a match.

**Memory and nicknames.** Switching back to something known is `gearBack` -> `gearBackReply` ("And the shovel's back." ->
"Course he is."). Kills by each subject are counted (`kills`) and said at `COUNTS` 3, 6, 10, 15, 20 by a man within 30 m of
the body (`gearCount` -> `gearCountReply`, `{count}` in words). Once a report has been said, `Noticing.nick` (called from
`Comms.read` for every line) sets his nickname fact with `NICK_CHANCE` 0.45: `nickSword`, `nickHowitzer`, `nickBarrels`,
`nickBigGun`, `nickFlamer`, `nickHarpoon`, `nickShovel`, `nickTwoGuns`, `nickBeam`, `nickShield`, `nickKnife`, `nickDish`,
`nickCannon`, with new `contact` and `hereHeIs` rows ("Sword guy! 2 o'clock!"); `coop` is set when two or more players were
seen in the last 20 s and picks "The one with the sword!". A marksman (else any seer, 30 %) says `holdStill` after 4 dashes or
jumps in 3 s.

**Co-op.** `coopCount` ("There's two of them!") the first time two players are seen, answered with the real count when it comes
due ("...There's four of them."); again when the count grows. `coopSame` when two players carry the same gear ("Two shovels.
There are two shovels.") once a subject.

Stage 3 rows (620; 370 shared, personality: Veteran 69, Wiseguy 70, Stickler 59, Rookie 52): notice 102, noticeAsk 207,
noticeAnswer 87, noticeAfter 13, radioNotice 41, radioNoticeReply 35, radioNoticeMore 7, gearSwitch 18, gearBack 15,
gearBackReply 10, gearCount 14, gearCountReply 8, holdStill 6, coopCount 5, coopCountReply 6, coopSame 10, coopSameReply 7,
nickname rows in contact 20 and hereHeIs 9.

## Stage 4: witnessed moments (`chatter/witness.ts`)

- **Grief by how he died.** `squad.ts onLoss` asks `Witness.grief` before "Man down": `kit.ts deathFlags` reads the kill
  (`damage.vaporize` vaporised; source `autoclave` boiled, `gaff` harpooned, `stakegun` pinned, `stomp` stomped, a kick source
  kicked; his head off (`char.severed` has 'head') beheaded; `gibbed` blown apart; shovel, crowbar, baton blunt; call-in and
  ally kills are left to their own lines). A man within 3.5 m behind a kicked or blown-apart body (from the player's side) says
  `flewPast`; one within 2.2 m of a man beheaded, blown apart or boiled says `bloodOnMe`; else his buddy if he saw it, or the
  nearest squadmate within `GRIEF_RANGE` 25 m. The line is said at once (`deathSeen`, URGENT) or "Man down" is said as before,
  never both; 45 % of the time a friend answers (`deathSeenReply`, by personality). Straight, except the kicks and tools, where
  the bewilderment is the point.
- **Call-ins** (`callin:used`, `callin:teammate`): the man nearest where it lands, within 90 m: `callinSeen` -> `callinAsk` ->
  `callinAnswer` for airstrike, Warthog, both choppers, sentry, orbital and Black Sun (as the orbital), AC-130, Frame, and
  TIAMAT's first kill (`ally_tiamat*`). `Outpost.spike` leaves out its generic fear line when `Witness.covered` says the call-in
  had its own. 7 s after the Warthog's call, if it killed men, another squad's operator asks on the net and is answered "That
  was {squad}." ("...Was." if wiped). The nuke: one operator's call, cut off two thirds through by `comms:cut`, once a run.
- **Hazards** (a scan a second, 8 men a scan round the roster): napalm (`Combat.flames.patches`, within radius + 3 m),
  phosphorus (new `WpCloud.liveCenters`, within 7 m), world fire (`world.fire.heatAt` over 0.35), a satchel thrown in view
  (`weapon:fired` satchel), a bomb on a friend (`EnemyInstance.bolted`, or new `Projectiles.stuckBodies`). `hazardWarn` is
  said at once, `HAZARD_GAP` 10 s side-wide per kind; 40 % of the time a remark follows when the funny gap allows
  (`hazardJoke` -> `hazardReply`). Barrels and tanks going off (`world:explosion`) get only the remark, after the bang.
  Burning bodies (`Outpost.watchingBurn`) get a quiet `bodiesSeen` (not urgent, 30 s gap). The bomb on a friend is once a match
  the conversation `stuckOnYou` -> `stuckWhat` (the man himself) -> `stuckAfter`, which waits up to 7 s for him to die.
- **Prisoners**: `prisoner:freed` (released), `prisoner:secured` (lifted, with the third line "Up."), `prisoner:questioned`
  truthful (talked), `enemy:executed` (straight): `prisonerSeen` about him -> `prisonerAsk` or `prisonerAnswer`.
- **Moments**: `stim:inject` in view: `momentSeen` with `stim` ("He's patching up! Push!"); a co-op player getting up from
  down in view (from the noticing table): `momentSeen` revived -> `momentReply`.

Stage 4 rows (281; 205 shared, personality: Veteran 21, Wiseguy 19, Stickler 18, Rookie 18): deathSeen 41, deathSeenReply 22,
callinSeen 23, callinAsk 30, callinAnswer 18, callinRadio 9, callinRadioReply 8, hazardWarn 18, bodiesSeen 7, hazardJoke 21,
hazardReply 11, stuckOnYou 6, stuckWhat 4, stuckAfter 7, prisonerSeen 15, prisonerAsk 12, prisonerAnswer 13, momentSeen 9,
momentReply 7.

Game code touched outside the chatter: `squad.ts` (grief before "Man down"), `index.ts` (`spike` skips its fear line when
covered), `core/contracts.ts` + `weapons/melee/Kick.ts` (`player:punt`), `weapons/wp.ts` (`liveCenters`),
`weapons/Projectiles.ts` (`stuckBodies`). Only the two rookie and stickler voices are not dealt yet (`VOICE_COUNT` 2), so their
rows wait for stage 5, as stage 1's did.

## Testing

- `chatter/condition.test.ts`: no cocky row outside Fine and no defiant row outside Fine but the announced acts (by mask and by
  the picker over every concept, tier and condition); the dazed, armless, down, captive, burnt and mute tables; every new row has
  a `direction`, conversation lines at most 10 words, radio at most 8; `conditionOf` on a body; personality by voice; helmet vs
  plate routing through `reactions.ts` (a dazed helmet line, plate lines on a fine man, hurt plate rows, never cocky).
- `chatter/conversations.test.ts`: every step's concept (read from the source) has a line for every condition that can reach it
  (`STEP_REACH`), every tier and channel; the rescue's turns (call, answer, bait warning, escort, drag, revive and remembered,
  cannot stand, rescuer killed, patient died, later grief both ways); own goal, frag on a friend, a dropped grenade is no joke,
  the friendly flash; where is he (roof at 12 o'clock shouted; north on the radio when far); "Again?" replacing "Covering!";
  an urgent frag cutting the helmet check; a 10-minute simulated fight: conversation lines never over 12 a minute, all lines
  never over 55 a minute.
- `chatter.test.ts`: the "something for every tier" test now checks a concept in the first condition that says it, and the
  not-repeating test's siblings leave out rows a plain man may not say (personality, condition).
- Browser proof `tools/scripts/chatter2.mjs` (real Endless Humans run on the Kill House, F4 readout on): a man put down as
  bleeding out does it, the Outpost's own aid sends a helper, and the conversation plays; then a light round at a helmeted head.
- Co-op proof `tools/scripts/coop-chatter2.mjs` (`coop-all.mjs --only chatter2`): the guest gets every new-row line the host
  said, same row, words and man, in the same order.
- `chatter/notice.test.ts` (stage 3): subjects from a kit and a kill source; no catalogue names; no sighting without sight or
  beyond 40 m; a first sighting with its question and answer, once a match; the howitzer heard out of sight; a report the squad
  was too busy to say is retried, and no nickname comes before it; switch and "back on"; counts at 3; nicknames once known;
  the glow said after the sword; personality rows picked for each of the four when `personal`, a shared one for a man with
  none, and the Veteran's own row in a real conversation; a kick sending a man flying; a decoy; the ninja radio exchange in four
  lines; every step of notice.ts and witness.ts in `STEP_REACH`; `deathFlags`.
- `chatter/witness.test.ts` (stage 4): grief in place of "Man down" for boiled, beheaded, blown apart, vaporised, harpooned,
  kicked; the flown-past and blood cases; a plain round is plain; no cocky grief row; napalm warned at once inside the funny gap
  and the line gap, not again inside its gap; the sticky bomb conversation waits for the blast; an airstrike's lines and the
  fear line left out; the nuke cut off, once; a man let go; a man shot with his hands up; a 10-minute fight with the howitzer,
  sword, shovel, Iron Storm, kicks, call-ins and napalm: under 55 lines and 12 conversation lines a minute, and no light
  conversation opening inside 25 s of the one before.
- Browser proof `tools/scripts/chatter34.mjs` (Kill House, F4 readout on; the men's grenades taken away so their own frag calls
  do not cut every conversation): the sword sighting and relay, the glow correction with its question and answer, the howitzer
  switch, answer, shot and "...Amend that.", and a real sentry call-in's reaction.
- Co-op proof `tools/scripts/coop-chatter34.mjs` (`coop-all.mjs --only chatter34`): a guest with a shovel in front of a squad,
  the host far off with another gun: the host's men notice the guest's shovel, and the guest gets every stage 3 and 4 line,
  same row, words, man and order.

## Not built here

Stages 5 and 6 (the new voices and their personalities' rows, small talk, wave briefings, fresh-line memory). From parts C and
D, not built: the Office map's lines and finding a body later (stage 5 material). Known limits: blood on a man is judged by
distance only; a guest's howitzer is seen, never heard (guest shots raise no event on the host); the jump jets, wall run and
slide of a guest are read from the pose's move. The voice pass. The
riot shield and ward sets (optional). The Commander stays out (owner's decision).
