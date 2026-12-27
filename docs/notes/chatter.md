# Squad chatter 2: what a man can say, and talking to each other

Built on branch `chatter-2` (stages 1 to 6 of `docs/proposals/squad-chatter-2.md`, and the voices). The chatter system itself
(rows, the picker, the radio, the voices) is `docs/design/squad-comms.md` and `docs/proposals/squad-chatter.md`; this note is what
squad chatter 2 added. Every row is voiced in all four soldier voices (a personality row in its own voice only) except the few
listed in "The four voices" below, which stay text. Every new row carries a `direction` field: the delivery note for Breeze.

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
`reactions.ts` requests `helmetHeld` or `helmetGone` for a helmet stop or break. A head stun takes priority and gives
the soldier his own groan, including when the helmet absorbed the hit. A chest plate keeps
`plateHeld`/`plateGone`/`pierced`; its cocky rows only while Fine, and a hurt man has his own `plateHeld` rows. The riot shield and
the ward keep the plate lines (their own small sets were optional and are not built).

**Captives.** `prisoner:cuffed` says `cuffed`, `prisoner:secured` (the drone lifts him) says `lifted`. A questioned man gives up
his friends as rows now (`captiveTell` with `{squad}`, `{count}`, `{place}`, an `ambush` and a `one` variant; `captiveNone`;
`captiveLie` with `{place}`), said with `SayWith.force` (`prisoners.ts`): at once, cutting his squad's line, past a row's cooldown,
never queued, so it is said once and always as a row a co-op guest can rebuild. The old hand-written fallback is gone.

**Personalities** (`chatter/personality.ts`). A man's personality is his voice's: `personalities.json` in the chatter folder
(`{ "veteran": "t2", ... }`, written by the voices job) is read with an eager glob; until it exists the provisional pairing is
the voices job's final one (t2 Veteran, t3 Stickler, t4 Rookie, t5 Wiseguy; stage 5). A row with `personality` is said only by that personality; null rows are shared. Rookie and Stickler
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
  A step whose speaker's squad is talking waits up to 4 s, then is left out; one that waiting cannot help (no row off its
  cooldown, his condition, the same sentence) is left out at once. While its next line is due, a conversation holds its squad's
  turn (see "Talking to each other" below).
- **Cuts**: a URGENT or critical line by anyone in the squad ends it (`heardLine`); a funny one picks up again 8 % of the time with
  `resume` ("Anyway. Where was I?"). Rescues, deaths by frag and the like are not cut: they are the urgent business.
- **Limits**: one per squad (a weightier one, `WEIGHT`, pushes a lighter one off: rescue and frag deaths 3, own goal, where,
  lost, sound-off and later grief 2, the funny ones 1, the at-the-feet joke 0); `FUNNY_GAP` 25 s map-wide between light funny ones;
  `PER_MINUTE` = 20 conversation lines a minute map-wide (12 until 2026-12-03); shouted only within `SHOUT_RANGE` 20 m (a rescue carries 45 m),
  beyond it the radio; a conversation keeps its channel (`ChatterFacts.channel` picks only rows on that channel).
- **Fixed chains kept** (widened on 2026-12-03, below): `CHAIN` and `NET_CHAIN` still answer "Frag out!" and the contact report. `Comms.say` asks
  `talk.said(kind, s, until)` after each line; it returns true only for the third "Reloading!" in a minute, when "Again?"
  takes the place of "Covering!".

The conversations:

| Id | Trigger | Steps |
|---|---|---|
| rescueGo | `index.ts assignAid` (with the first escort `sendEscort` sent) | rescuer `rescue` (buddy: his name; the Combat Medic, `medic.ts`: calm rows) → patient `rescueReply`, or `rescueBait` when the player is within `BAIT_WARN` 14 m of him → escort `escortGo` |
| rescueDrag | `behaviours.ts aid`, the drag starts | `dragStart` → `dragYelp` |
| rescueTreat | `beginTreatment` (70 %) | `treating` |
| rescueUp | after `wounds.revive`, on his feet | `revived` → `thanks`; remembered in `saved` (uid → uid) for the match |
| rescueStable | after `wounds.revive`, cannot stand | `cantStandLie` → `dontLie` |
| rescuerKilled / patientDied | `Outpost.onDetach` → `talk.detached(s)` before the links are cleared, killed only (`health <= 0`) | the other one of the pair, about the dead man |
| saviorDied / savedDied | the same, later in the match, from `saved` | the man he saved / the man who saved him |
| helmetCheck | a `helmetHeld` line (50 %), a squadmate within 12 m | `youGood` → `youGoodReply` (dazed rows while still rung) → third `hesGood` (`wasDazed` rows) |
| ownGoal | a frag kills its own thrower (`thrown` ledger, not a dropped grenade: the fake surrender's or the Commander's) | witness `ownGoalReport` → second witness `ownGoalObject` → `ownGoalInsist` |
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

**Grenades now carry their thrower**: `weapons.ts lob` and `dropGrenade` call `talk.thrown(s, spot, fuse, flash, deliberate)`,
which returns a tag in a 10-entry ledger; the grenade carries it to its blast (`ExplosionSpec.throwTag`, through
`Projectiles.blastTag`, `copyBlast`, the pressure wave) and every hit it makes (`DamageInfo.throwTag`). A `frag` kill is put down
to that throw only; its dead are gathered until 0.3 s after the last (`SETTLE`), then one conversation is said about them (own
goal first). `Outpost.flashbang(at, fuse, by)` keeps the thrower.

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
next man may say it; after `GIVE_UP` 40 s in plain view it is known silently (no more first sightings), but he is called by it
("Sword guy!") only once a report of it has been said. Kills by a subject count from the start of the match, seen or not. The sword's glow is said only after the sword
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
  the conversation `stuckOnYou` -> `stuckWhat` (the man himself) -> `stuckAfter`, which waits up to 7 s for that charge to go
  off (the bolt's time, or the sticky charge gone from him), and is left out if he was shot first. He is marked warned only once
  the warning or the joke has really started; with nobody near, a later scan tries again.
- **Prisoners**: `prisoner:freed` (released), `prisoner:secured` (lifted, with the third line "Up."), `prisoner:questioned`
  truthful (talked), `enemy:executed` (straight): `prisonerSeen` about him -> `prisonerAsk` or `prisonerAnswer`.
- **Moments**: `stim:inject` in view, or a guest's stim (the `DOING.stim` bit of their pose, read by the noticing scan):
  `momentSeen` with `stim` ("He's patching up! Push!"); a co-op player getting up from
  down in view (from the noticing table): `momentSeen` revived -> `momentReply`.

Stage 4 rows (281; 205 shared, personality: Veteran 21, Wiseguy 19, Stickler 18, Rookie 18): deathSeen 41, deathSeenReply 22,
callinSeen 23, callinAsk 30, callinAnswer 18, callinRadio 9, callinRadioReply 8, hazardWarn 18, bodiesSeen 7, hazardJoke 21,
hazardReply 11, stuckOnYou 6, stuckWhat 4, stuckAfter 7, prisonerSeen 15, prisonerAsk 12, prisonerAnswer 13, momentSeen 9,
momentReply 7.

Game code touched outside the chatter: `squad.ts` (grief before "Man down"), `index.ts` (`spike` skips its fear line when
covered), `core/contracts.ts` + `weapons/melee/Kick.ts` (`player:punt`), `weapons/wp.ts` (`liveCenters`),
`weapons/Projectiles.ts` (`stuckBodies`). Only the two rookie and stickler voices are not dealt yet (`VOICE_COUNT` 2), so their
rows wait for stage 5, as stage 1's did.

## Stage 5: personalities as behaviour, quiet moments, arrivals, the Office (`chatter/quiet.ts`, `chatter/arrivals.ts`)

**Voices and personalities** (`chatter/personality.ts`). The provisional pairing is now the voices job's final one: t2 Veteran,
t3 Stickler, t4 Rookie, t5 Wiseguy (`PROVISIONAL`). `mapPersonalities` reads that job's `personalities.json` in its real shape
(`{ "personalities": { "veteran": "t2", ... } }`, a flat one too) when it is merged. `VOICE_COUNT` stays 2 here, so until the voices
job deals t4 and t5 only the Veteran and the Stickler speak; the Rookie and Wiseguy rows wait for them.

**Who gets which part.** `CAST` is the casting table every conversation uses: `ask` (the Rookie first), `flat` (the Veteran), `log`
(the Stickler), `undercut` (the Wiseguy); a preferred man counts 8 m nearer (`Conversations.mate`). Every `mate` call of stages
2 to 5 now names one of the four. The Stickler, who led nothing before, now files the own-goal report (`ownGoalReport`), counts the
kills aloud (`gearCountReply`), asks about a man let go, opens the forms and wellness small talk and answers the briefing; the
Wiseguy answers "Again?", the helmet check's third line, two of a kind and the hazard remarks.

**Bravado** stays its own trait, now dealt by personality (`BRAVADO_BY`, 25 % on average once four voices are dealt): Wiseguy 42 %,
Veteran 30 %, Rookie 22 %, Stickler 6 %. The taunt calls ask for the speaker's own row (`personal`): the Rookie's bravado is a
nervous show-off ("You don't scare me! Much!"), the Wiseguy and the Veteran have two each, the Stickler says the shared ones.

**Small talk** (`Quiet`). Two men of a squad within 7 m chat in a fixed script: 14 scripts (`SCRIPTS`: forms, the wellness hour,
the pension, pay grades, the food, boots, the night shift, promotion), 3 or 4 lines, each cast by personality, each step's own
personality variant winning where there is one. Only while nothing is happening: the squad has never seen the player
(`seenAt`), is not lying in ambush (`OutpostSquad.inAmbush`), nobody on the map sees him, every man of it is steady and Fine, and
`QUIET_FOR` 20 s have passed without a kill, a hit, an unsuppressed shot, a call-in or a fight called aloud (contact, reload,
frag, pain, a flank...); a match starts as if something just had. In stealth mode only while every man of the squad is unaware.
`SMALL_TALK_GAP` 150 s map-wide, once a squad, a 12 % chance at each 2 s scan, and it does not hold up the funny-line gap. Any work
said in the squad ends it for good (`heardLine`). Its lines are said by silent stealth guards too (`SayWith.quiet`).
In Endless Humans the Commander re-fixes the player every 6 s and the squads hunt him, so small talk there needs a real lull
(the player unseen and quiet for 20 s before a squad has ever seen him): rare by design. It is at home in stealth missions.

**Cut short.** One of the two killed mid-chat: Comms cuts his line mid-word (`comms:cut`, as before), and `squad.ts onLoss` asks
`Quiet.cutShort` before grief and "Man down": the other man's reaction (`smallTalkCut`, critical, cutting his own sentence:
"{dead}? ...{dead}!", the Veteran's "Down. Shooter. Get low, get low.").

**The stealth ladder.** `StealthDirector` gained `onChatter` (fired with `onGuardStateChange`, which the mission owns, plus what
made him suspicious: sound, sight, a light going out) and `onCorpseFound` (a corpse now carries the dead man's `snapDead` and when
he fell). Unaware to suspicious: `heardThat` ("Did you hear that?") -> a squadmate's `heardReply` (Veteran "Rats. Place is full of
rats.", Rookie "That wasn't nothing.") -> the leader's `checkIt` with the real compass ("Check the north side."); `LADDER_GAP` 25 s.
The search running out: `allClear` (60 %, 30 s apart). Outside stealth mode the old "Heard something" (`noise`) of a squad that has
never seen him gets the answer and the order half the time. A body found: `bodyFound`, said at once before the alert spreads,
naming him when the finder may, and "He's been here a while." when he fell over `STALE_BODY` 30 s before.

**Wave briefings** (`Arrivals`). Any wave mode whose men come in as squads (`wave:start` and the Outpost's squads: Endless Humans,
the Office, Outpost Defense, Rooftop...). The first squad formed after the wave starts (`Outpost.lastSquadId`) briefs on the net
once a second man is in (or 6 s): its radioman's `waveBrief` -> `waveBriefAsk` (a squadmate, the Rookie first; else another
squad's operator) -> `waveBriefAnswer` (the Stickler, the Veteran on the final round) -> `waveBriefMore` when there is one more
true thing. The facts are last wave's real tally (`Arrivals.last`): men lost (`lostFew` with `{count}` in words, `lostMany` from
12), prisoners taken, call-ins used, the best-known gear from the noticing memory (the most kills among the subjects the side
knows), or more than one player. Wave 1 is `first` ("Command says one man." -> "One? Just the one?" -> "One. Forty pages of
briefing. One."). The final round of Endless Humans (`FINAL_WAVE` 10, contract `outpost` only, `Arrivals.isFinal`) is `final`:
"That's everyone. Nobody after us." -> "Nobody? Then who comes for us?" -> "We are the reserves." On the Office the shift words.

**The Office** (`?map=office` only, `Arrivals.onOffice`). Every 1.5 s the player's room is looked up from the map's own plan
(`officeRoom`, `world/map/office/plan.ts ROOMS` by floor; corridors, stairs and the lift lobby are not places). The first time a
man who sees him within 40 m has him in a named room: `officeSpot` ("He's in Records!") -> a squadmate's `officeReply` ("Not
Records! Those are originals!", the Wiseguy first). Once a room a match, 45 s apart, light (the funny-line gap applies).

**Holdfast has no Council.** A row may carry `council: true` (rules.ts); `score` rules it out for the `holdfast` faction, which
otherwise borrows the garrison's rows. 66 rows are tagged: 18 old ones (the pension, the forms, Council property, requisitions,
"submit a form"...) and 48 new (the Council small-talk scripts and a few Stickler answers). A test checks that every concept with
a Council row still has a plain row for Holdfast in every tier. Of the 14 scripts, food1, boots1, shift1 and shift2 are not
Council talk, so the militia can still chat.

**Hazard warnings now cut in.** Stage 4 said a hazard warning is said at once, but its rows were `tactical`, so it waited behind
a squadmate's ordinary call (the stage 4 test failed for 7 seeds in 8). The 18 `hazardWarn` rows are now `critical`.

Stage 5 rows (257; 191 shared, personality: Veteran 15, Rookie 16, Stickler 17, Wiseguy 18): smallTalk 17, smallTalkReply 22,
smallTalkMore 17, smallTalkEnd 14, smallTalkCut 10, heardThat 10, heardReply 11, checkIt 5, allClear 7, bodyFound 9, waveBrief 16,
waveBriefAsk 15, waveBriefAnswer 15, waveBriefMore 30, officeSpot 20, officeReply 31, taunt (bravado by personality) 8.

Tests: `chatter/quiet.test.ts` (small talk only while nothing is happening, a script's lines, never in a fight, cut short by a kill
with the dead man cut mid-word and the friend's reaction, every script step has a line and only for a Fine man, the ladder from
silent guards with the real compass, a body found named and stale, the stealth hooks kept apart from the mission's, Holdfast never
saying a Council row and never left silent, the mapping in the real JSON's shape, every part of `CAST` used, bravado by personality)
and `chatter/arrivals.test.ts` (wave 1's briefing, a later wave's real count in words and its call-in, the final round only on
round 10 of Endless Humans and not Rooftop's tenth, the Office's rooms only on the Office map and once a room). Browser proof
`tools/scripts/chatter56.mjs` (Kill House, F4 readout): wave 1's briefing on the net; then, with the Ghost powerup (no fix) and the
men's notice zeroed each frame so a lull can happen, small talk starts after 20 quiet seconds and its second speaker is shot dead
mid-word; his friend reacts.

## Stage 6: new lines first, once-ever lines, tuning (`chatter/heard.ts`, `rules.ts`, `comms.ts`)

**New lines first.** `HeardRows` remembers, across sessions, which rows this profile has heard: the row ids in localStorage
(`op2.chatter.heard.v1`, one id a line, oldest first, at most `HEARD_CAP` 6000, more than the table's 2,567 rows; ids the table no
longer has are dropped on load). A row is heard when this screen presents it: `ui/Hud.ts` marks it (`presented`) only when it was
shown on the feed or its take started playing (text Off with no take, out of earshot or a full voice pool: not heard), on the host
and a guest alike. Storage is written at most every 5 s (the HUD's frame clock, `HeardRows.update`), on a reset, and when the page is
hidden or goes away (`pagehide`, `visibilitychange`); a write that fails stays pending. Every storage
access is in try/catch: nothing stored, a private window, a full or blocked storage, or none at all (the tests: `heardRows()` is
null) all work, and then the picker is exactly as before. In `ChatterMemory.pick`, among the rows that tie for best and are open:
first a row never heard on this profile (weighted at random), then a row not said this run, then the one said longest ago. It
never overrides a cooldown, the condition gate, a personality or specificity: it only orders the ties.

**Once-ever lines.** `once` now means `'match'` (once a run) or `'ever'` (once on this profile; without storage, once a run). Nine
rows are `'ever'`, each in a pool that keeps other rows so the moment never goes silent: the nuke's "Command, we have a bright
light over the—", the sticky bomb's "...For the report: adhesive ordnance.", the ninja's "Copy. Ninja. I'll tell the others." and
"...Ninja. Recommend ninja.", the howitzer's "...Wheels optional, apparently.", Blink's "Copy. Very relocated. Hugely relocated.",
the Iron Storm's "More than we have. That's the count.", the decoy's "Sir, I think I've been shooting a picture." and the Office's
"Mind the plants. Facilities counts the plants." Unheard rows win first, so a player meets each of them early, once.

**Tuning by play** (`tools/scripts/chatter-tune.mjs`: Endless Humans on the Kill House, a bot that aims at the nearest man it
can see and fires, a new station every 30 s, 8 minutes, waves 1 to 5). Before / after:

| | before | after |
|---|---|---|
| lines a minute (mean) | 20.5 | 20.7 |
| busiest 60 s | 38 | 33 |
| radio lines a minute | 5.4 | 5.9 |
| conversations opened / finished / cut / dropped | 31 / 21 / 1 / 5 | 24 / 18 / 1 / 4 |
| rows said again within 2 min | 6 (all panic or surrender) | 2 (pain grunts) |
| a funny conversation's line holding up a tactical call | 0 | 0 |
| panic lines | 19 | 7 |
| wave briefings | 5 of 5 waves | 5 of 5 |

Not too chatty (the test caps are 55 lines and 12 conversation lines a minute) and not too quiet, so the caps stay. The one fix:
a panicked man went through all ten panic rows, one every 5 s, for a minute; now one man says a panic line at most every
`PER_MAN_GAP` 15 s (comms.ts), others are not held back. `Comms.stats` (lines, `funnyBeatTactical`) and `Conversations.stats`
(opened, finished, cut, dropped) are the counters the bot reads. Fights are not repeatable, so the two runs differ by more than the
fix; the panic numbers and the repeats are the fix's.

Tests: `chatter/heard.test.ts` (a row never heard wins its tie; all heard, the old order; specificity and cooldowns untouched;
written at most every few seconds and read back; only ids, capped, unknown ids dropped; a storage that throws, none, or nothing
stored; `once` is 'match' or 'ever', a short list, never a pool's only row; an 'ever' row once on a profile and once a match
without storage; the Off setting matches `ui/settings.ts`), and the per-man panic gap in `quiet.test.ts`. In the browser, 45 s of
wave 1 stored 11 row ids.

## The review of stages 1 to 6 (fixes)

- **Pooled soldiers**: a conversation's roles (`Convo.a/b/c`) and a step's `who` keep the body's uid they were cast with and read
  as nobody once it changes; `Outpost.onDetach` -> `talk.detached` clears a leaving man from every live conversation. Queued lines
  (`Comms` pending) keep the uid too. The nuke's cut-off is `Comms.cutLine(e, uid, from)`: that line only.
- **Grenade calls**: `frag` is class `throw` (Fine, hurt, dazed, broken; a one-armed man has his own rows), `flash` is
  `throwFlash` (the same and one-armed). A call lost at the pin is said at the release with `force`, and its queued copy dropped.
- **Queued lines** keep a copy of the call site's facts and slots (a hazard warning reused `Witness.flags`).
- **Rescue**: a later stage of the same pair's rescue takes over from the one being said (`RESCUE_STAGE`); `rescuerKilled` and
  `patientDied` weigh 4 and push anything off.
- **Where is he**: the seer's quarry is kept (`Convo.target`); when the answer is due the AI's player is pointed at it
  (`Outpost.focus`), the bearing worked out then, and pointed back; a player who left the world drops the answer.
- **Guest slam and stim**: `Outpost.told` 'slam' feeds `notice.slam`; the guest's pose stim bit feeds `witness.stim(at)`.
- **Jokes**: rows marked `joke: true` (30 shared rows: the helmet check's "He's good. Probably.", the own-goal cover-up and the
  thrower's denial, three back-blast answers, "If I die, I'm haunting you.", "As I was saying", and a few radio and briefing
  quips) and every Wiseguy row but four said straight (`joke: false`: his grief reply, his small-talk shock, his two bravado taunts)
  are Fine only (`rowMask`). `ownGoalReport`, `ownGoalInsist`, `blameEnemy` and `resume` are Fine-only steps now.
- **Lines a minute**: checked before every conversation line; a step with no room waits its patience, then the conversation ends.
- **Grief** needs a clear line (`director.clearLine`) from the witness's eyes to the body, else the plain "Man down".
- **Waiting feats** with no witness are looked for again every 0.5 s (`SCAN`), not every frame.
- **Retired squads**: the sound-off list, "lost him" and "where is he" times are pruned when a squad leaves `o.squads`; a cleared
  conversation lets go of its steps' men, dead and closures.
- **Spin-up**: the noticing listens for `weapon:loop` `whine` (the rotary's spin-up), sent from the shooter's position.

Tests: `chatter/review.test.ts` (one case per fix). Co-op proof `tools/scripts/coop-chatter-review.mjs` (`coop-all.mjs --only
chatter-review`): "Where is he?" about a guest east of the asker with the host west, the guest's stim and slam remarked on, and a
prisoner talking once while his squad is mid-line, each heard the same on the guest's screen.

## The review of stages 5 and 6 (fixes)

- **Still worth saying** (`Convo.apt`, asked before every step; false ends it unsaid): a briefing only while it is the wave it is
  about and its squad has no contact (no man of it sees him, none did in the last 3 s); a squad that walks in with him in sight
  does not start one (it waits, and lapses after `BRIEF_WAIT`). A stealth ladder only while none of its guards is alert and there
  is no lockdown (outside stealth mode: the squad has not seen him since). The Office's opener only while he is still in that room.
- **The briefing's report waits for the air**: a step with `turn` is said in its own turn (the radio net's reservation and the line
  gap), not as an answer; the briefing's opening report is one. Its answers still follow it at once.
- **Small talk cut short**: `squad.ts onLoss` asks `Quiet.cutShort` first, for a leader too (his friend's reaction in place of
  "Leader down"; the new leader still takes command), and only once a line of the chat was said (`Convo.said`).
- **Small talk stops mid-word**: whatever ends it (a shot, a hit, a fight called) cuts the line in the air (`Conversations.cutSaying`:
  that line, by uid and start). A guest's loud shots end it too: the guest's `shots` note carries the share that were loud in
  `left` (left out when all were, 0 when all were suppressed), and `Outpost.told` calls `Quiet.heardShot` when it is above 0.
- **Co-op cut**: a guest's `chatcut` for a man it killed itself (its predicted kill took him off the drawn ones) reaches his kept
  body (`Replicas.body`), as a burnt man's last words do.
- **The briefing's facts are the wave's own**: the tally counts from `wave:start` to `wave:clear` and is kept at the clear (a call-in
  in the break counts for nobody; without a clear, at the next start as before). The gear named is the known gear with the most
  kills in that wave (`killsFrom`), not over the match. "Nobody came back" (`lostMany`) needs `LOST_MANY` dead and a wipe: no
  prisoner taken and no man of the side alive at the end (`WaveTally.wiped`); otherwise the count. The "one more thing" is left out
  when its speaker has no row for it in his condition.
- **Heard where presented, once-ever on each screen**: see stage 6 above; `presentable` keeps a once-ever gag this profile has heard
  off the feed and out of the ears even when a co-op host (who never heard it) picks it.
- **The Office**: each man who sees a player looks up the room of the player he sees (`e.quarry`; alone, the player), so a guest in
  Records is called in Records. The room and the 45 s gap are spent when the opener is said (`Convo.onLine`), not when it opens.
  (The light-line gap of 25 s is still spent at the open, as for every light conversation.)
- **Jokes**: 20 more stage 5 rows marked `joke: true` (Fine only): the Veteran's rats, the Rookie's "I definitely heard something",
  the Stickler's logged nothing, his rats and forms in the ladder and the briefing, the Rookie's "Mostly sure", "The number one?",
  the deadpan briefing asides (mounted gun by hand, the sword "Still.", the shovel, the nuke "Had.", orbit "Somehow.", helicopters
  "Plural.", the walking tank, the big friend, "Correction: men.", surrender not authorised) and the break room's kettle. The straight
  rows stay for a hurt man; no text changed.
- **A cornered man's taunt**: the bravado taunt rows (`bravado: true`) are allowed for a broken man too (flight.ts `standOff` asks
  for them of a cornered man, whom the table calls broken); his ordinary taunts stay shut.

Tests: `chatter/review56.test.ts` (one case per finding; 21 of its 25 fail on the code before these fixes; of the other four, three prove
finding 1 was already fixed by the previous review: a recycled soldier never answers a briefing, a ladder or an Office remark, and is
not "cut short"; the fourth is the control, a suppressed shot leaving small talk alone)
and `net/world/crowd.test.ts` (the loud share). Co-op proof `tools/scripts/coop-chatter-review56.mjs` (`coop-all.mjs --only
chatter-review56`, Endless Humans on the Office, the men's minds frozen so only their talk runs): a guard watching the guest in
Records calls Records with the host in the cubicles, heard the same on the guest's screen; the guest's suppressed shots leave the
host's small talk going, its loud shots end it and cut the line in the air on both screens; a once-ever gag the guest's profile has
heard stays off its feed while the host shows it; and a host's cut reaches a man the guest took off its drawn ones as its own
predicted kill does.

## A hit cuts a talking man (soldier pain grunts, 2026-12-02)

`chatter/interrupt.ts` listens for injury and death in both Comms and the local audio player. Comms drops the speaker's
queued calls and sends `comms:cut` for the active text. The player stops the actual recording even if the text has
finished, the clip is loading, or the speaker used a custom relay. This applies to local shouts, conversations and radio.

Direct painful hits and shock leave 0.55 s before ordinary chatter can resume. A named wound, a change to wounded,
mortal or downed, a lost limb or damage of at least 30% of maximum health leaves 1.2 s. Fresh wound reactions can still
play. A head stun reserves 1.8 s for the soldier's groan. A seizure keeps speech off while the body is locked.
Death stops any current line, including a pain cry. The separate `burnLast` cue remains available for a burned casualty.
Guests react to local damage and death even when the shooter gets the only hit or kill event.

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

## The four voices (final state, 2026-12-02)

A man is dealt one of four voices for life when he joins his first squad, and the voice is his personality
(`chatter/personalities.json`): `t2` Veteran, `t3` Stickler, `t4` Rookie, `t5` Wiseguy (`chatter/voices.ts`: `VOICES` indices
0 to 3, `VOICE_COUNT = 4`; the pilot and crew voices follow from index 4, looked up by name through `VOICE_INDEX`).

- **Dealing** (`squad.ts join`): the voice after his buddy's, or in turn from a place that moves with the squad's id
  (`(id + seat - 1) % 4`), so every four men in a row are all four voices, buddies never share one and a leader is not always
  the same voice. Replicated to guests with the soldier's identity (`net/world/identity.ts`).
- **Personality rows** (`personality` set in `lines.json`, 418 rows) are picked only for a man of that personality
  (`rules.ts score`), and their clips exist only in that voice (`chatter.test.ts`, "ships a personality row's clips only in its
  own voice"; the four-voices browser proof below).
- **Relayed commander clips** (`Comms.relay` with a clip key and no man) cycle over all four voices. Command's own radio lines
  with no speaker (the thermal `fix`) are always `t2`.
- **Pain grunts** (`audio/hitGrunts.ts VOICE_PITCH`): t2 0.97, t3 1.03, t4 1.06 (the young one), t5 0.94.
- **Which clip plays** (`voices.ts clipFor`): the exact words said, `<row id>~<blank values>.<voice>`. Only `{to}` and `{range}`
  stand in (`STAND_IN`: rendered once with "All units" and "50 metres"); any other blank needs its exact value, so a count of
  "three" never plays the "one" take and the line is text instead. Every blank's rendered values are in `chatter/slots.json`,
  which the generator reads too; a row may widen or narrow a blank with its own `values` (the gear counts say three, six, ten,
  fifteen, twenty; the co-op counts two to four; the wave briefings' losses one to twenty). `chatter.test.ts` checks every clip
  on disk is a name the game can ask for.
- **Lines started by a blank** start with a capital on the feed (`rules.ts lineText`: "Six. Keep your head down.").

**Clips** (`public/audio/chatter/`, 244.6 MB, 23,088 clips in `manifest.json`):

| Voice | Rows 0 to 1061 (stage I and burn rows) | Rows 1062 on (squad chatter 2) | Commander relay | MB |
|---|---|---|---|---|
| `t2` Veteran | 2,533 (ElevenLabs; burn rows Breeze) | 3,032 (Breeze) | 121 | 66.0 |
| `t3` Stickler | 2,533 (ElevenLabs; burn rows Breeze) | 3,036 (Breeze) | 121 | 59.6 |
| `t4` Rookie | 2,533 (Breeze) | 3,011 (Breeze) | 121 | 50.1 |
| `t5` Wiseguy | 2,533 (Breeze) | 3,032 (Breeze) | 121 | 64.2 |

The other 361 files (3.6 MB) are the pilots', tank crews' and call-in aircrews' (`airRadio.ts`, `callins/radio.ts`). Rows: 2,567 in
`lines.json` (1,505 added by squad chatter 2; 89 are the air radio's, voiced by the pilots). The `t2` and `t3` voices of rows
1062 on are Breeze copies of the owner's ElevenLabs voices (`trooper1`, `trooper2`), like the burn rows: the same loudness
(-18 LUFS) but a slightly different grain from the old ElevenLabs takes. How they were made: `docs/notes/voices.md`.

**Text only, and why:**
- The ten prisoner rows with a `{place}` (`captiveTell` h.1 to h.3, ambush.1 and .2, one.1 and .2; `captiveLie` h.1 to h.3,
  marked `"voiced": false`): squad x count x map zone would be about 154,000 clips (owner's decision, 2026-12-02). The prisoner's
  `captiveNone` and the "I don't know anything" relay are voiced.
- Two clips the take check never passed in 23 tries: `smallTalkCut.dead.1~Wall.t2` (heard "Whoa! Whoa!") and
  `waveBriefAnswer.lostFew.vet.1~ten.t2` (the "ten" swallowed). Those two lines are text for that voice and value.
- A blank value the pass did not render (a squad past Hotel, a nickname-less dead man: `comms.ts` already picks the plain row
  when voices are on, a count outside a row's `values`): that line is text.

Tests: `chatter.test.ts` ("one voice per man, for life": four voices dealt, personality rows said and shipped in their own voice,
exact clip lookup, every clip a name the game can say, capitals), `burnLines.test.ts` (the 36 burn rows in all four voices),
`hitGrunts.test.ts` (four tilts). Browser proof `tools/scripts/chatter-voices4.mjs` (Endless Humans on the Kill House, a bot
playing 6 minutes): on 2026-12-02, 85 lines, all with a clip, 83 played by an audio element (t2 21, t3 25, t4 17, t5 17), none
failed; 4 personality rows, each in its own voice; 4 asks answered, all by another man in another voice.

## Talking to each other (2026-12-03)

The owner, after squad chatter 2 went live: "I'm hearing new voices, but I'm not hearing more interaction. They don't feel like
they're communicating with each other." Nobody had measured what a player hears in a real fight, so a probe does now.

**The probe** (`tools/scripts/chatter-talk.mjs`, through `tools/shot.mjs`). Endless Humans: a bot that plays like a player (walks at
the nearest squad to 10-18 m, strafes, dashes, jumps, shoots whoever it sees, throws a grenade every ~25 s, kicks at its feet, swaps
guns every 40 s; it cannot be hurt). The Outpost: `TALK_MODE=beat` plays the mission's fights one after another (`softskins` to
`stack`, `runner.start`, a section left after 12 s empty or 100 s), with the same bot (`TALK_MODE=mission` logs over
`mission-play.mjs`, which got through the opening only). It wraps `Comms.say` and the HUD's voices and logs every line: time, man,
voice and personality, row and concept, the system that said it (old bark, fixed answer, conversation, notice, witness, quiet,
arrival), the call it answers and how many seconds after that call ended, metres from the player, shouted or radio, whether the
HUD played it and its level. Every conversation opened, refused, finished, cut or dropped is logged with its reason through
`Comms.trace` (null in play; `Comms.refusal` says why a `say` said nothing). It counts an exchange when two lines of one
conversation, or a call and its answer, were both heard, by two men in two voices; and a second of "fighting" when a squad of two
or more steady men (not broken, not lying silent) is within 40 m of the player.

**What was wrong** (before, Endless Humans 3 runs of 6.5 min; The Outpost 4 runs of 7 min):
- Old one-off barks were two thirds of what plays (66-73 %); only 15-18 % of heard lines (Outpost 7-23 %) were part of an exchange:
  about 1.5 exchanges a minute (Outpost 0.6-2.3).
- The fixed answers covered six calls (frag, flash, rocket, merge, reload, gun down) and fired 0 to 11 times a run. The calls a
  fight is made of had no answer at all: man down (9-15 a run), I'm hit (10-19), panic (8-16), the leader's orders, medic.
- The conversations were mostly the rescue, and the player kills the wounded man, so most ended after one line
  (`pushedOff:patientDied`, `cannotSay`). `PER_MINUTE` 12 refused "Where is he?" 11-19 times a run.
- Not the problem: distance and delay. An answer that came was 0.1-0.6 s after its call, from a man 10-26 m from the player.

**What changed:**
- **Answers** (`comms.ts CHAIN`, now `{ kind, chance, lead?, prefer?, personal? }`): frag, flash, rocket, merge -> ack; reload
  -> covering (as before); a dry gun 90 %, pinning 60 %, plate gone 50 % -> covering; the leader's moving -> stackOn ("On your
  back.") 60 %; rushing, breach, cutoff, regroup 70 %, flushing, fallback 60 %, taking command 80 % -> obey ("Copy.", "Wilco.");
  opening -> ack 60 %; gun down -> hold; medic 60 %, gut and artery 50 %, I'm hit 35 %, panic 50 %, fear 35 % -> hold ("Stay down!
  Just stay down!"), from the leader if he is near; man down 70 % -> deathSeenReply ("Eyes up. Eyes on the fight.", the Veteran
  first, his own row where he has one). Every answer is an existing pool, voiced in all four voices.
- **Who answers**: within `ANSWER_RANGE` 28 m of the caller (it was any distance; 40 m since 2026-12-04): the leader for a steadying answer, else his buddy,
  else the nearest, a preferred personality 8 m nearer; nobody of his squad near, a man of another squad beside him.
- **The answer gets the turn** (`Comms.holdFloor`): while a call's answer (2.5 s, `ANSWER_WAIT`) or a conversation's next line (up to
  `FLOOR_AHEAD` 3 s ahead, plus 0.6 s) is due, the squad's other ordinary lines wait behind it (queued, said after it if still fresh,
  `STALE` 4 s); a critical or urgent line still cuts in. A joke or small talk never holds it, so a tactical call still ends small
  talk. An answer keeps to its call's pace rather than its kind's map-wide gap (one squad's "Covering!" no longer silences
  another's); its rows' cooldowns still hold. When the answer comes due and the man chosen has gone, cannot say it, or has spoken since
  it was queued (his own grunt, his own grenade), another man beside the caller who has not spoken since answers; with nobody,
  it is left out (two men throwing do not "copy" each other).
- **"Contact!" -> "Where?" -> "Your 2 o'clock!"** (`Conversations.spotted`, `SPOTTED` 70 %): a squadmate within 20 m who cannot see
  him asks; the spotter (or a squadmate in earshot, if he is down by then) answers from the asker's view.
- **The rescue**: with no escort, a squadmate covers the rescuer ("Going for him. Cover me." -> "Covering."): always when the
  wounded man could not answer (mute, gone), else 40 %.
- **Command's fix** is acknowledged ("Copy, moving.", `obey`) by the radioman or leader nearest the player within 55 m, never in
  Command's own voice (t2).
- `PER_MINUTE` 12 -> 20. A conversation step that waiting cannot help (no row off cooldown, his condition) is left out at once
  instead of holding the turn 4 s.

**Before and after** (the same probe and seeds):

| per run: range (mean) | Endless Humans before | after | The Outpost before | after |
|---|---|---|---|---|
| heard lines in a two-voice exchange, % | 16-21 (18) | 20-34 (25) | 7-23 (14) | 16-31 (25) |
| exchanges a minute | 1.4-2.9 (2.1) | 2-3.5 (2.6) | 0.6-2.3 (1.3) | 1.6-3.3 (2.7) |
| exchanges a minute of fighting | 3.9-7 (5) | 4.4-6 (5.4) | 2.2-6.3 (3.9) | 3.9-9.6 (7.4) |
| longest fighting stretch with no exchange, s | 32-47 (41) | 24-40 (34) | 29-43 (36) | 19-49 (30) |
| heard lines that are old one-off barks, % | 70-73 (72) | 53-61 (58) | 63-68 (66) | 53-64 (59) |
| lines heard a minute | 19.1-27.9 (23.4) | 19.6-24.5 (22.6) | 17.2-21.8 (19.1) | 20.2-25.3 (21.9) |
| fixed answers said a run | 2-9 (4) | 4-12 (7) | 2-11 (5) | 8-20 (15) |
| an answer starts after its call ends, median s | 0.31-0.49 (0.4) | 0.23-0.45 (0.33) | 0.11-0.41 (0.23) | 0.11-0.27 (0.17) |

Endless Humans: 3 runs each of 6.5 min, waves 1 to 5; The Outpost: 4 runs each of 7 min (one after-run 5.6 min). "Fighting" is a
second with a squad of two or more steady men (not broken, not lying silent) within 40 m of the player. Fights are not repeatable,
so runs of the same code differ by a lot: three earlier batches of nearly the final code gave 21-37 % in exchanges in Endless
Humans (the first "before" batch 13-17 %). The lines a minute did not go up: an answer takes the place of a one-off bark.

One minute of Endless Humans as a player hears it, after (`<-` an answer, seconds after its call ended):

```
5:31.8  t5 wiseguy  #55        16.6 m   [stage1] He knocked my helmet clean off.
5:31.9  t5 wiseguy  #55        16.7 m   [bark] Took one. I am fine.
5:32.0  t2 veteran  #56        6.7 m    [convo rescueGo] Lucky, stay down! I'm on my way!
5:34.8  t3 stickler #57        14.8 m   [bark] Casualty: Buck. Mark him.
5:37.3  t2 veteran  #59        9.4 m    [chain] Don't look at him. Look at the door.  <- answers 0.08s after
5:38.0  t3 stickler #60        14.3 m   [bark] Tick is down. I was right next to him.
5:39.3  t3 stickler #60        13 m     [bark] Fuck this, fuck this!
5:40.3  t3 stickler #60        12.6 m   [bark] Don't leave me!
5:40.7  t3 stickler #63        10.3 m   [bark] Buck. Copy. Moving on. Moving on.
5:43.7  t5 wiseguy  #65        20.2 m   [bark] Rounds are hitting him. He does not care.
5:45.1  t3 stickler #60        37.4 m   [bark] Got wounded, need help!
5:45.1  t3 stickler #60        37.4 m   [bark] I can't move! I can't move!
5:45.1  t3 stickler #63        20.9 m   [convo rescueGo] Kid! Hold on, I'm coming!  <- answers -2.52s after
5:47.1  t2 veteran  #51        15.3 m   [convo rescueGo] Hang on! Coming to you!
5:47.2  t3 stickler #52        radio    [convo where] Alpha to anyone. Need his position.
5:47.8  t3 stickler #60        59.9 m   [convo rescueGo] Keep your head down coming in.  <- answers 0.23s after
5:48.6  t4 rookie   #53        17.4 m   [bark] That was Lucky. That was my man.
5:49.4  t2 veteran  #51        17.3 m   [convo patientDied] Lucky? ...Lucky. Okay. Okay.
5:49.6  t3 stickler #63        53.3 m   [convo rescueTreat] Pressure here. Keep your hand there.
5:51.6  t4 rookie   #53        radio    [convo where] Bearing south-east from you, Alpha.  <- answers 1.4s after
5:54.1  t3 stickler #63        49.8 m   [convo rescueUp] You're patched. Up you get.
5:55.5  t2 veteran  #51        radio    [bark] We lost Bravo.
5:57.0  t3 stickler #60        50.2 m   [convo rescueUp] Thanks. Thanks for coming.  <- answers 0.41s after
5:57.3  t4 rookie   #53        radio    [convo lost] All callsigns, Bravo. Where did he go?
5:59.3  t5 wiseguy  #68        39.1 m   [bark] Armour held. Try harder.
6:00.6  t4 rookie   #67        26.7 m   [bark] Shield up. Stack on me.
6:00.9  t2 veteran  #51        radio    [convo lost] Negative. Quiet on our side.  <- answers 0.46s after
6:02.4  t3 stickler #60        46.8 m   [bark] I'm not dying here!
6:04.1  t3 stickler #52        radio    [convo lost] Watch your backs. He comes round.  <- answers 0.57s after
6:06.1  t4 rookie   #67        8.2 m    [bark] Pushing!
6:07.6  t2 veteran  #69        19 m     [stage1] Okay. Okay, I'm back.
6:09.6  t5 wiseguy  #65        20.5 m   [bark] Shield's gone. Break up.
6:10.0  t4 rookie   #67        17.5 m   [bark] That's one down. Hold together.
6:12.1  t3 stickler #63        25 m     [bark] Command, the subject is still standing.
6:12.8  t2 veteran  #69        19.1 m   [chain] Later. Grieve later. Now fire.  <- answers 0.11s after
```

What still keeps answers away (the seven after-runs together): nobody steady within 28 m (a panicking, hit or wounded man whose
squad is broken or dead: only a man who is Fine or hurt may give an order; 63 answers), a man who has spoken since and nobody
else free (12), the Commander's radio silence (it mutes "Copy", "Covering" and "Hold" as it mutes the calls; 13); conversations
pushed off by a weightier one (55, mostly the wounded man killed before his rescue is said: `pushedOff:patientDied`) or whose
speaker cannot say his line (`cannotSay`, 53). The armour sections of The Outpost have few infantry and its ambushes lie silent on
purpose.

**Exchanges that would need new lines** (proposals then; all six written, voiced and wired on 2026-12-04: "Talking to each other 2" below): a squadmate's check after "I'm hit!" or "Plate held!"
that is not about a helmet ("You good?" -> "Still in it."; the helmet check's rows name the helmet); two scared men answering each
other in a rout ("Run!" -> "Wait for me!"), since a broken man may give no order; a steadying word a man who is not leading can
say to a panicking one ("Easy. Breathe. Stay with me."); "Contact!" answered by a man who sees him too ("Got him." / "Eyes on.");
a dying man's words answered by the man beside him ("I've got you. I'm here."); a radioman acknowledging Command's fix on the net
with his callsign ("Alpha copies. Moving."; the `copy` rows' "Good copy, {squad}" has no clip for "Command").

Tests: `chatter/talk.test.ts` (every answer an existing pool; reload covered right after another squad's cover; man down answered by
another man in another voice; panic told to hold by the leader; a squadmate's call waits behind the answer; a critical call still
cuts in; a joke never holds the turn; an answer whose man spoke since is dropped; another free man answers when the one chosen
cannot; nobody beyond `ANSWER_RANGE`, a man of another
squad beside him does; contact -> where -> the answer from the asker's view; Command's fix acknowledged in another voice), and
`conversations.test.ts` (the rescue's cover, always when the wounded man cannot answer). `review.test.ts`, `quiet.test.ts` and
`chatter.test.ts` pass unchanged.

## Talking to each other 2 (2026-12-04)

The owner, on the first fix: "Why don't we generate those missing lines? We have Breeze TTS." So the exchanges a real squad has and
the game had no lines for were written, voiced in the four voices and wired. And in the probe's transcript a rescuer and the wounded
man spoke in one voice, which sounds like one man talking to himself: an answer is now never in the voice of the line it answers.

**The rows** (`lines.json` rows 2579 to 2818, 240 rows (after the cornered man's twelve, 2567 to 2578), 23 new concepts; written by `tools/voice/talk2-rows.py`, which appends and
refuses to run twice). Every concept has at least three shared rows in every tier and rows of its own for each personality (95 of
the 240), so one exchange sounds different by who is in it. Tiers keep their words (a steady man never calls the player "it"; a scared
man never says "tango"). The only blank is `{squad}` (the radioman's callsign: 8 clips a voice); no name, place or clock.

| Concept | Rows | Says it | Class (condition.ts) | Example |
|---|---|---|---|---|
| `checkIn` | 16 | a squadmate after "I'm hit!", "Plate held!" (`plate` rows), "It went through!" | callout | "Where'd that round go?" |
| `checkInReply` | 23 | the man who was hit (`hurt`, `plate` variants) | recover | "Through and through. I can work." |
| `pressure` | 15 | a squadmate after "Medic!", a gut wound (`gut`), an artery, a lost limb (`limb`) | aid | "Don't push them back in. Just hold." |
| `pressureReply` | 10 | the bleeding man (a dying man too) | pain | "Why is blood so warm?" |
| `steady` | 17 | the man beside a panicking or frightened one (not the leader's order) | talk | "Breathe out, then squeeze. Like the range." |
| `steadyReply` | 8 | the frightened man (broken too) | panic | "Okay. Okay. Just don't leave." |
| `waitUp` | 8 | another frightened or running man, to a runner | panic | "Wait. Is this a withdrawal or a rout?" |
| `keepUp` | 7 | the runner | panic | "Then keep up!" |
| `getBack` | 9 | a steady man (the leader first), to a runner | order | "Running's how you die. Back." |
| `refuseBack` | 5 | the runner | panic | "Not for this pay!" |
| `eyesOn` | 12 | a man who sees him too, after "Contact!" | callout | "Visual confirmed." |
| `dyingReply` | 11 | the man beside a dying man | grief | "I've got you. I'm here." |
| `dyingLast` | 9 | the dying man, after it | pain (dying) | "I want to go home." |
| `fixAck` | 8 | the radioman or leader nearest the player, on the net, after Command's fix | callout | "Bravo copies. Moving." |
| `backUp` | 10 | the man who reloaded, after "Covering." | hands | "Weapon serviceable. Firing." |
| `spareMag` | 10 | a squadmate after "I'm out!" | hands | "One magazine. Sign for that later." |
| `magThanks` | 10 | the dry man | talk | "Good throw." |
| `lostReply` | 11 | a squadmate after "Lost visual." (the Veteran first) | callout | "He comes back. They always come back." |
| `playerHitReply` | 10 | a squadmate after "Tagged him!" or "He's hurt!" | callout | "Hit noted. Continue." |
| `welcomeBack` | 8 | a squadmate after "Okay, I'm back." | talk | "Noted. Resume your sector." |
| `dazedReply` | 8 | a squadmate after a dazed line | aid | "Rung bell. You'll live. Up." |
| `surrenderSeen` | 8 | a squadmate when a man gives up | talk | "Wait, can we do that?" |
| `griefAck` | 7 | the man who called "Man down!", after "Eyes up." | grief | "How are you so calm?" |

Speech limits hold as for every row (stage 1): a joke (every Wiseguy row but five said straight: "Ask me after.", "Hands on the hole.
That's the whole plan.", "Breathe. Bad day. Not your last.", "Hey. No jokes now. I'm here.", "Tell them I was funny.") only while
Fine; nothing cocky while hurt or dazed; a frightened man's answers are open to a broken man; a dying man's last words only after
the man beside him answered him.

**The wiring** (`comms.ts`):
- `CHAIN` holds one answer or a list (`Answers`, `answersOf`). One roll against the list's summed chances picks one, and when nobody
  can give it (no frightened man near for "Wait for me!") the next is tried, so the call is answered as often as the sum says. New
  fields: `then` / `thenChance` (the third turn: the man who called replies to the answer, rolled when the answer is chosen, said
  only once the answer was said, and not when he has spoken since), `flags` (facts for both: `plate`, `gut`, `limb`), `sees` (only
  a man who sees the player), `scared` (only a frightened man: panicked, broken or running, and a running man still counts).
- The calls and answers, with chances (`ANSWER_RANGE` and the rest below): reloading -> covering 1 -> backUp 0.35; dry -> spareMag 0.35 -> magThanks 0.6, else covering
  0.55; flanking -> covering 0.4; hold -> obey 0.4; contact -> eyesOn 0.45 (when "Where?" did not take it); lost -> lostReply 0.45;
  playerHit -> playerHitReply 0.45, wounded 0.35; medic -> pressure 0.35 -> pressureReply 0.5, else hold 0.25 (leader); hit -> checkIn
  0.35 -> checkInReply 0.85, else hold 0.12; plateHeld -> checkIn 0.35 (plate) -> checkInReply 0.85; pierced -> checkIn 0.45 ->
  checkInReply; gut -> pressure 0.4 (gut) -> pressureReply 0.5, else hold 0.15; artery -> pressure 0.45 -> 0.5, else hold 0.1;
  limbLost -> pressure 0.45 (limb) -> 0.4; downed -> hold 0.35 (leader); dying -> dyingReply 0.6 -> dyingLast 0.5; panic ->
  waitUp 0.25 (scared) -> keepUp 0.5, else steady 0.3 -> steadyReply 0.6, else hold 0.15 (leader); flee -> waitUp 0.4 (scared) ->
  keepUp 0.5, else getBack 0.3 (leader) -> refuseBack 0.5; fear -> steady 0.3 -> steadyReply 0.5, else hold 0.1; dazed -> dazedReply
  0.4; cleared -> welcomeBack 0.45; surrender -> surrenderSeen 0.4; manDown -> deathSeenReply 0.7 -> griefAck 0.35. The rest as before.
- Command's fix is acknowledged on the radio with the callsign (`fixAck`, `{squad}` = his own squad) instead of the shouted "Copy",
  by the radioman or leader nearest the player at any distance (`FIX_ANSWER_RANGE`; 55 m answered 3 fixes in 47).
- `ANSWER_RANGE` 28 -> 40 m (a shout carries; the voices are heard to 65 m): "nobody near to answer" was the commonest reason an
  answer was not said. "Help me!" (`scream`) -> pressure 0.3 or the leader's hold 0.2; "the leader's down" -> deathSeenReply 0.5.
- The leader's order that brings a pushback ("Can somebody else go first?") is not also answered "Copy." (one man said both).
- "Contact!" with "Where?" opened (`Conversations.spotted` now returns true) takes the answer; with everyone near seeing him, a man
  who sees him says "Eyes on."
- **A full air** (`BUSY_LINES` 30 in `BUSY_SECONDS` 30 across the map): no new answer is started, without taking a roll. An answer
  skips the line gap, so in a frantic fight answers would stack on top of the barks; a real fight is this full for about 2 % of its
  lines (10 in 10 s, the first setting, was 12 % and cut about a hundred answers in eight runs). `witness.test.ts`'s 10-minute stress fight (55 lines a minute at most) passes unchanged with it.

**Never the same voice:**
- A fixed answer (`answerer`, and the man found when the one chosen cannot) is never in the caller's voice; Command's fix never in
  Command's (t2), as before; another squad's operator (`listener(o, squad, notVoice)`, NET_CHAIN's "Copy", "Anyone see him?") never in
  the caller's.
- Every conversation step (`Conversations.advance`) checks `Convo.prevVoice`, the voice of the line it answers (the last line said in
  it, or the call that opened it: "Reloading!", the helmet line, "Contact!", the leader's order, revenge): in that voice, another man
  who can say it answers (a step that may be recast), or the step is left out (`skip ... sameVoice`; an essential one ends the
  conversation). A man may go on after his own line only after a pause (the sound-off's silence before a dead name).
- Casting picks other voices to begin with: `mate()` never a man in the voice of the man he answers nor of the third (`not`);
  `bystander()` for the own-goal and the friendly frag; "Where?" an asker whose answer comes in another voice; "Anyone see him?" a
  listener in another voice; the sound-off's men each in a voice of their own, none the leader's.
- **Voices in a squad** (`squad.ts join`): a fresh squad of four already had four voices. A new man joining a squad that had lost
  men could repeat a voice still in it; he now takes the first voice from the dealt one that nobody in the squad has. A fifth man
  still shares one, and a man who already has a voice keeps it for life (a merge can put two of one voice together: the rules above
  keep them from answering each other).

**Before and after** (`tools/scripts/chatter-talk.mjs`, the same seeds per side and mode, each run about 6.5 min, the same seeds;
`tools/scripts/chatter-talk-table.mjs` redoes the analysis from each run's saved lines, so both sides are counted alike; "before" is
branch `chatter-talk` c2456763):

Three tuning passes, the same two seeds each (Endless Humans waves 1 to 5; The Outpost's fights from `softskins`). Pass 1: the
answers as written, `ANSWER_RANGE` 28 m, the full-air brake at 10 lines in 10 s (it cut about a hundred answers in eight runs).
Pass 2: the brake at 30 in 30 s. Pass 3 (kept): answers carry 40 m, Command's fix answered at any distance, screams and "the
leader's down" answered, no "Copy" with a pushback.

The Outpost:

| per run: range (mean) | before | pass 1 | pass 2 | pass 3 (kept) |
|---|---|---|---|---|
| heard lines in a two-voice exchange, % | 36.2-37.2 (36.7) | 23.1-23.8 (23.5) | 28-28.8 (28.4) | 27.5-32.4 (30) |
| exchanges a minute | 3.5-4.1 (3.8) | 1.8-3.1 (2.4) | 2.3-3.2 (2.8) | 3-4.1 (3.5) |
| exchanges a minute of fighting | 9.7-10.5 (10.1) | 6.7-7.4 (7) | 5.1-7.4 (6.2) | 6.9-10.2 (8.5) |
| seconds of fighting per exchange | 5.7-6.2 (6) | 8.1-9 (8.6) | 8.2-11.9 (10.1) | 5.9-8.7 (7.3) |
| longest fighting stretch with no exchange, s | 13-28 (20.5) | 18-36 (27) | 21-23 (22) | 9-41 (25) |
| three-turn exchanges a run | 0-1 (0.5) | 0-2 (1) | 2-4 (3) | 0-3 (1.5) |
| answers heard in the voice of their call | 1-2 (1.5) | 0-0 (0) | 0-3 (1.5) | 0-0 (0) |
| lines heard a minute | 19.6-21.8 (20.7) | 15.2-27.8 (21.5) | 19.4-23.2 (21.3) | 21.8-26.9 (24.4) |
| heard lines that are old one-off barks, % | 58.5-62.8 (60.6) | 59.3-65.3 (62.3) | 57.6-59.5 (58.5) | 57.5-64.5 (61) |
| fixed answers said a run | 20-23 (21.5) | 10-15 (12.5) | 12-20 (16) | 14-20 (17) |

Endless Humans:

| per run: range (mean) | before | pass 1 | pass 2 | pass 3 (kept) |
|---|---|---|---|---|
| heard lines in a two-voice exchange, % | 26.5-38.3 (32.4) | 30.9-39.9 (35.4) | 30.2-35.6 (32.9) | 34.3-44 (39.2) |
| exchanges a minute | 2.7-4.4 (3.5) | 2.9-4.8 (3.9) | 3.6-4.1 (3.9) | 3.4-5.6 (4.5) |
| exchanges a minute of fighting | 6.6-9 (7.8) | 5.4-10.7 (8.1) | 9-9.2 (9.1) | 11.7-11.8 (11.7) |
| seconds of fighting per exchange | 6.7-9.1 (7.9) | 5.6-11.1 (8.4) | 6.5-6.6 (6.6) | 5.1-5.1 (5.1) |
| longest fighting stretch with no exchange, s | 21-24 (22.5) | 14-19 (16.5) | 15-18 (16.5) | 13-17 (15) |
| three-turn exchanges a run | 1-4 (2.5) | 4-7 (5.5) | 3-5 (4) | 2-6 (4) |
| answers heard in the voice of their call | 2-4 (3) | 0-0 (0) | 0-2 (1) | 0-1 (0.5) |
| lines heard a minute | 21-25.3 (23.2) | 20.7-26.9 (23.8) | 24.3-26.5 (25.4) | 20.5-28 (24.3) |
| heard lines that are old one-off barks, % | 55.7-60.6 (58.1) | 52.2-53.7 (53) | 63.8-63.9 (63.8) | 54.9-59 (56.9) |
| fixed answers said a run | 13-16 (14.5) | 9-16 (12.5) | 15-16 (15.5) | 12-24 (18) |

Fights are not repeatable, so a run differs from the next by a lot: the before side's two other seeds (3 and 4) measured 7.5 % and
27 % in exchanges on The Outpost (its seeds 1 and 2 happened to be the high ones), and four runs of pass 2 gave 32 to 39 % in Endless
Humans. The lines a minute did not go down: answers are said on top of the barks, about 1 to 3 a minute more. The "same voice" that
is left in pass 3 is the probe's grouping, not an answer: one man's call tied to another man's answer of the same voice (two "Man
down!" calls at once). What still keeps answers away, as counted in the runs: nobody near the caller who is in the fight, in another
voice and able to say it (a broken squad, a lone survivor, a squad spread out: "hold nobody" 55, "deathSeenReply nobody" 20 in four
runs of pass 2); the chosen man saying something of his own first (`spokeSince`); the rescue's lines pushed off when the wounded man
is killed first (`pushedOff`, 51). The calls the bot never brings (lost visual, tagged him, dry, through the plate) could not be
measured.

One minute of Endless Humans, pass 3 (seed 1, `<-` an answer):

```
4:55.5  t5 wiseguy  #49        20.4 m   [bark] I am hit.
4:56.9  t5 wiseguy  #49        21.3 m   [bark] Medic! Man down at my position!
4:59.8  t3 stickler #47        31.1 m   [chain] Keep pressure. Don't look down.  <- answers 0.11s after
5:03.4  t2 veteran  #50        33.9 m   [bark] We lost the lead. Hold your positions.
5:06.7  t3 stickler #47        31.6 m   [chain] Note the time. Keep your sector.  <- answers 0.1s after
5:08.5  t3 stickler #52        34 m     [bark] Hit low. Still breathing.
5:11.0  t2 veteran  #51        32.7 m   [chain] Don't push them back in. Just hold.  <- answers 0.1s after
5:13.9  t5 wiseguy  #59        7.9 m    [bark] Gut shot. Gut shot.
5:22.9  t2 veteran  #62        27.1 m   [bark] One down. Close the gap.
5:25.3  t5 wiseguy  #61        10.6 m   [chain] Breathe. Don't look. Just breathe.
5:28.4  t2 veteran  #62        14.4 m   [chain] Yeah. Later.  <- answers 0.12s after
5:29.8  t2 veteran  #51        3.9 m    [bark] Run! Just run!
5:34.4  t4 rookie   #53        9.5 m    [chain] Deep breath. Short bursts.  <- answers 2.79s after
5:40.0  t2 veteran  #62        23.2 m   [convo rescueGo] Going for him. Cover me.
5:41.6  t3 stickler #52        12.3 m   [bark] Gravel! No, no, Gravel!
5:42.5  t2 veteran  #62        11.9 m   [convo patientDied] Gravel? ...Gravel. Okay. Okay.
```

Tests: `chatter/talk2.test.ts` (every answer and third turn has three shared rows in every tier; rows appended, none inserted; no
line repeats, none over ten words, every one directed, the only blank `{squad}`; jokes only while Fine, nothing cocky hurt or dazed;
the exchanges: hit -> check -> answer, the plate's own, a rout's two voices, get back -> refused, a panic steadied by the man beside
him, eyes on, a dying man answered and his last words, pressure, a reload covered and back up; no third turn when the caller spoke
since; a full air leaves a call unanswered; an only man in the caller's voice does not answer, another voice does before a nearer
same one; a rescuer and wounded man in one voice: the reply left out, the escort still answers; a man joining a thinned squad gets a
free voice; a fresh squad of four has four voices). Changed for the new answers: `talk.test.ts` (CHAIN entries are lists; the man
down's third turn; the leader's "Hold" is now the third choice for a panic, so its test pins the roll at 0.6; Command's fix is
`fixAck`), `condition.test.ts` (16 tries instead of 8 for the hurt man's plate lines: plateHeld's answer takes a roll from the seeded
sequence), `review.test.ts` (nine Wiseguy rows said straight, was four). Co-op: `tools/scripts/coop-chatter-talk2.mjs` (in
`coop-all.mjs`, `--only chatter`): the host's men answer and the guest hears every new-row line, same row, words, man, order and
clip, and no answer in its call's voice.

Listening file: `tools/out/chatter-talk-2/sampler/` on the dev machine (`sampler.mp3`, 3:16, 22 exchanges in 64 real clips, with
`index.md`; `tools/voice/talk2-sampler.py` makes it). Nobody has listened to it yet.

## A cornered man's last words (`selfEnd`, 2026-12-04)

A cornered man who puts his pistol to his head (`outpost/flight.ts selfFrame`, `docs/notes/outpost.md` "Cornered") says one line of
his own personality's as the gun comes clear of the holster (0.45 s in, `SELF_LINE_AT`), in place of the generic `dying` line he
used to say. Concept `selfEnd`, class `act`, said in every condition but captive, mute and burnt (`condition.ts ACT`). Twelve rows,
three a personality, appended to `lines.json` (rows 2567 to 2578): priority `critical`, `interruptible: false`, tiers low and
desperate, the Wiseguy's `joke: false` (said straight). `selfFrame` first `silence`s whatever he was saying, then says it with
`force: true`: at once, past the kind's gap and his squad's turn, never queued. Nothing of his squad cuts a critical,
non-interruptible line, and in the voice pool a critical line is never given up for a lower one; a round that hits him still cuts
him off, as any hit does.

| Personality (voice) | Lines |
|---|---|
| Veteran (`t2`, `trooper1`) | "Last round's mine. Not yours." / "I'll handle my own discharge." / "My sidearm. My call." |
| Stickler (`t3`, `trooper2`) | "Regulations. Never be taken alive." / "Per the manual. One round." / "This is correct procedure." |
| Rookie (`t4`, `trooper3`) | "Just pull. Just pull the trigger..." / "You won't take me! I'll shoot!" / "Oh God. Oh God, the safety's off." |
| Wiseguy (`t5`, `trooper4`) | "Keep your bullet. You're welcome." / "Nah. I brought my own gun." / "Tell the Council I resigned. Loudly." |

Clips: `public/audio/chatter/ch.garrison.selfEnd.{vet,stick,rook,wise}.{1,2,3}.{t2,t3,t4,t5}.mp3`, one voice each, made locally with
Breeze TTS 2 (`tools/voice/chatter-breeze.py --only ch.garrison.selfEnd`, owner's approval 2026-12-04), the same pipeline and
format as every other chatter clip (-18 LUFS, mono 24 kHz 32 kbit/s), every take read back word for word by the speech-to-text
check. 1.3 to 2.9 s long, 99 KB for the twelve: every one ends before the shot at 3.7 s (`selfShot.test.ts` checks the sizes).
The first takes ran 3.3 to 5.4 s, so the directions were made quicker and three texts shorter before they were made again.

## Fire, briefings, the sword's arc, grenades (2026-12-04)

The owner, playing: "Do they comment on you having a flamethrower? ... it seems pretty scary getting incinerated with thermite. So
I think they should be like terrified of you ... They should not be excited to get incinerated to death." And: "Every round they're
like 'last shift didn't clock in'. They say the same thing every time." Then: the sword should be a joke until it kills ("we have
guns?"), a squad cut down by the blade should say so ("what is he, a fucking ninja?"), and grenades sent back and thrown too close
should be talked about.

**The rows** (`lines.json` rows 2819 to 3197, 379 rows, 120 of them personality rows; written by `tools/voice/fire-rows.py`, which
appends and refuses to run twice). Every row is dealt only the tiers its words are allowed in (the tier words of `chatter.test.ts`:
a steady man says neither "it" nor "God"), every new concept has three plain shared rows in every tier and a row of each
personality's own. Four old rows were edited in place, none moved: the flamethrower's "Incendiaries need a permit." and "At least
we're warm." are `retired: true` (`rules.ts score` never picks a retired row; "Love fire. Love that for us." stays as the one joke,
the Wiseguy's, so a Fine man's only), and the sword's two dead-serious sightings ("Blade! He's carrying a sword!", "Net, be advised.
Edged weapon.") now need `blooded`.

| Concept | Rows | Who says it | Class |
|---|---|---|---|
| `notice`, `noticeAsk`, `noticeAnswer`, `radioNotice(Reply)`, `gearSwitch`, `gearBack` (`flamer`) | 33 | the first sighting of the hose, terror: "Flamethrower! He's got a flamethrower!" | as before |
| the same (`thermite`) | 22 | a correction after the hose: "Correction! White flame! That's thermite!" -> "Can you put that out?" -> "Nothing puts thermite out." | as before |
| `fireWatch` / `fireWatchReply` | 15 / 8 | a friend who sees a man catch fire / a second man | fear |
| `fireBeg` | 9 | a frightened man stopped at the hose's line ("I'm not going near that! I'm not!") | panic |
| `fireRush` / `fireRefuse` / `fireForce` / `fireGo` | 10 / 9 / 8 / 12 | the leader's "Kill him now!", a frightened man's refusal, the leader forcing it, the man going (`scared` or `grim` rows) | order / panic / order / fear |
| `notice`... (`sword`, `blooded`) | 12 | the sword seen before it has killed: amused, `joke: true`; after: afraid | as before |
| `meleeTurn` / `meleeTurnReply` | 17 / 7 | the men who laughed, after two kills with it: "Okay. The sword isn't funny anymore." (sword, glowing sword, shovel, crowbar, baton, knife) | fear |
| `deathSeen`, `deathSeenReply` | 28 / 6 | grief by `burned`, `halved`, `bladed`, `ninja`, and two more `blownApart` | grief |
| `grenadeBack` / `grenadeBackReply` | 22 / 9 | a grenade of theirs thrown back, kicked, sliced, shot ("He kicked my grenade!" when it was his) | warn / callout |
| `throwSorry`, `throwAngry`, and `fragKilledReply`, `whoThrew`, `watchThrow` | 8, 10, 6, 2, 3 | grenade etiquette | talk / panic |
| `waveBrief`, `waveBriefAsk`, `waveBriefAnswer`, `waveBriefMore` | 77, 28, 26, 1 | the briefings, by angle, both maps | callout |

**Speaking of fire** (`chatter/fire.ts`; the fear itself is `outpost/fireFear.ts`, `docs/notes/outpost.md` "Fire"):
- *A man catches fire* (`Outpost.caught`, each morale tick, the men newly alight): the nearest man within 14 m who is not burning
  and not in his voice says `fireWatch` (URGENT, critical: at once), 55 % a second man answers; `thermite` rows when thermite is on
  him. `WATCH_GAP` 6 s map-wide. Conversation `fireWatch`, weight 3, not cut by urgent lines.
- *Begging*: an order stopped at the hose's line (urgency 2) is begged off 40 % of the time, `BEG_GAP` 14 s a man and 5 s map-wide.
  CHAIN `fireBeg` -> `fireForce` (the leader, 0.4) -> `fireGo` with `scared` (0.5).
- *"Kill him now!"*: when a squad's rush is ordered (`killHimNow`), the leader `fireRush` -> the first frightened man (not
  determined, in another voice) `fireRefuse` -> the leader `fireForce` -> the same man `fireGo` (`scared`); with nobody frightened, a
  man (the Veteran first) `fireGo` (`grim`). The rush's own "Rushing!" is left out (`fireOrderUntil`).
- *Thermite* is a subject of its own (`kit.ts`: the Kiln with `kilnThermite`), said only after `flamer` (`notice.ts`, as the glowing
  sword after the sword). Nickname: `nickFlamer`.
- *No jokes about fire on the ground* while anyone holds the hose: `witness.ts` skips the napalm and fire `hazardJoke`.

**The sword's arc** (`notice.ts`). A first sighting of absurd melee (`MELEE_ARC`: sword, glowing sword, shovel, crowbar, baton, knife)
carries `blooded` when it has already killed (kills by subject, the glowing sword's are the sword's): then the fear rows. Before, the
plain and amused rows ("Is that a sword? Does he know we have guns?", `joke: true`, Fine only), and the subject is remembered as one
they laughed at. At its second kill (`TURN_KILLS`; not on a kill counted aloud, the count goes first) a man within 30 m of the body
says `meleeTurn` and a friend answers, once a subject a match (conversation `meleeTurn`, weight 2). Fire was never a joke: its rows
are terror from the start.

**Grief by how he died** (`kit.ts deathFlags`, `witness.ts grief`): new `halved` (`KillEvent.sliced`), `burned` (fire damage, or he
died alight), `bladed` (a blade source with nothing coming off); and `ninja`: a second blade death in one squad within `NINJA_SQUAD`
8 s ("What is he, a fucking ninja?!"), in the squad, not only on the net after a run (notice.ts's `ninja`, unchanged). Shot through
cover is not built: the kill event carries no sign that the round passed a wall.

**Grenades sent back** (`chatter/returns.ts`). Listens to `grenade:returned { how: 'throw' | 'kick' | 'slice' | 'shot', thrower:
enemy uid | null, kind: 'frag' | 'flash', pos }`, raised in solo and on the co-op host by the grenade code (`weapons/Projectiles.ts`,
the `flash-eyes` job; a guest's return reaches the host first; `slice` is any melee swing, the Distraint Frame's punt is a `kick`).
The kick's old `player:punt` is not listened to: it carries no thrower. The thrower says it (`mine`: "He kicked my grenade!") within
45 m, else the nearest man within 30 m; 50 % a squadmate answers ("Can he do that? Is that allowed?"; "He cut a grenade. With a
sword." only when the player nearest it holds the sword). The same how within 0.6 s and 4 m is said once; `RETURN_GAP` 5 s. A kick
also counts as notice.ts's once-a-match `grenadeKick`, so it is not said twice. A returned flash does not start the "Whose flash was
that?" exchange (the grenade code passes `returned` and the Outpost leaves it out). Tested with synthetic events.

**Grenade etiquette** (`conversations.ts`). A flash at a friend's feet is now talked about as a frag was: `watchThrow` (`flash` rows,
angrier) -> the thrower's `throwSorry` (always for a flash, 50 % for a frag, else `thenMove`) -> 60 % for a flash, 35 % for a frag,
the friend's `throwAngry`. A friend's flash that dazes his own men: `whoThrew` -> 35 % `blameEnemy` (a Fine man's joke), else
`throwSorry` -> 60 % `throwAngry`. A frag that kills a friend: `fragKilled` -> `fragKilledReply` (excuses and now apologies) -> 35 %
`throwAngry`.

**The briefing never repeats** (`arrivals.ts`, `rules.ts fresh`). The Office had one row per state, the most specific, so it won
every round. Now:
- *Angles*: wave 1 `first`, the final round `final`; any other wave picks one of `ANGLES` that holds, built from the match so far
  (`Arrivals.facts`): `lostMany` (wiped, 12 or more), `lostFew`, `avenge` (4 or more lost), `streak` (the last 2 waves both lost
  men), `tally` (20 or more dead this match), `again` (wave 3 on: "They keep sending us."), `late` (wave 7 on), `clean` (nobody
  lost). Of those, the one used least this match that still has an opener nobody has said, for this speaker and this map
  (`freshOpener`); ties in list order. Every angle has rows on both maps (the Office's in shift words).
- *Fresh*: every part (the opener, the question, the answer and the one more thing) is said with `SayWith.fresh` (a step's
  `fresh`): `ChatterMemory.pick` leaves out rows said this match while one that is not can be said, over specificity. The
  question, the answer and the one more thing are said only when such a line exists for that man (`Arrivals.freshFor`; the one
  more thing needs one about its own fact), else that part is left out: no part repeats in a match. The opener's angle is chosen
  so it has one; when every opener has been said (far past round ten), the usual pick (the one said longest ago), so the briefing
  never runs dry.
- `Arrivals.angles` lists the angle of each briefing (the probe reads it).

**The briefing in the browser** (`tools/scripts/chatter-briefs.mjs`: ten rounds of Endless Humans, the men kept from seeing the
player so every wave's first squad briefs, each wave killed off after its briefing). The first run briefed 8 and 9 waves of 10: the
opening report waited for a busy radio net at a wave's start and gave up after 6 s; with 12 s (`OPENER_PATIENCE`), every wave:

| Wave | Kill House | The Office |
|---|---|---|
| 1 | Alpha at the wire. One hostile, per Command. | Morning shift at the lobby. One visitor. |
| 2 | Charlie inbound. Eight didn't come back. | Next shift's in. Last shift lost eight. |
| 3 | Inbound. For the last wave. Every one. | New shift in. This one's for last shift. |
| 4 | Inbound. Nobody from last wave reports. | Shift change. Last shift's desks are empty. |
| 5 | In. Losses again. Every single wave. | Next shift. Losses every shift so far. |
| 6 | At the wire. The list keeps growing. | Shift change. Empty desks outnumber us now. |
| 7 | At the wire. Command sends more. Us. | Shift change. Still the one visitor. |
| 8 | Inbound. Not many of us left. | Late shift in. Lights are low. |
| 9 | In. Last wave's gone. All of them. | Next shift's in. Nobody from last shift. |
| 10 | Echo in. Final wave. There's no one else. | Final shift. Nobody's covering after us. |

No opening report, question or answer was said twice in either match.

Tests: `chatter/fire.test.ts` (rows appended, directed, short, no repeats, the only blank `{squad}`; every new concept in every
personality; one fire joke, Fine only, retired rows never picked; the fresh picker; ten briefings all different on the Kill House
and on the Office with six or more angles, thirty past round ten all different; a man catching fire; "Kill him now!" in four turns;
begging answered and not repeated; thermite after the hose; the sword amused then afraid; burned, halved, bladed, ninja; a kicked
grenade said once by its thrower; sliced and shot through the event; a flash at a friend's feet), `outpost/fireFear.test.ts` (the
numbers, the floor, determined men, the hose's line, the player table). Changed: `conversations.test.ts` (the friendly flash now
has its third turn, and the thrower owning up), `notice.test.ts` (the kill count runs 8 s a kill, room for the shovel's turn),
`review.test.ts` (34 Wiseguy rows said straight, was 12).

Integration test `outpost/fireFear.integration.test.ts`: the Outpost's real morale tick, `order`, the squad's fall-back bar and the
surrender judge on a stand-in Outpost with a player holding the Kiln (no `fireLevel` set by hand): morale drops (more with thermite,
less for the leader, none for a rifle); never broken by the sight at Dread 0, 60 or 100; the squad's order stopped at 14 m, the
leader's not, a man inside backed out; an alarm run and stealth-mode orders carried out to the panel for a minute of fear; the
fall-back bar and the surrender signs and willingness moved; "Kill him now!" once, then not again inside 22 s. With the fear tick
disconnected five of its six tests fail. `chatter/fire.test.ts` also plays ten rounds with the same losses and flamethrower kills
every wave on both maps: no briefing line twice (four repeated before `freshFor`).

Co-op proof `tools/scripts/coop-chatter-fire.mjs` (`coop-all.mjs --only chatter-fire`): the guest holds a rifle (the host lists no
hose, no man faces one), then the flamethrower with thermite: the host lists the guest's hose at level 2, its men face it and the
sight takes their morale (read from the host, never set); the men's own begging and rushes follow, with a man catching fire,
"Kill him now!" and a kicked grenade made to happen; every line reaches the guest, same row, words, man and order, with its clip.
The game is live, so the guest is put back in front of the squad each few seconds and each scripted exchange waits for the squad
to be free.

**Voices** (`docs/notes/voices.md`): the 379 rows in the four voices, 1,212 clips (shared rows in all four, personality rows in
their own), the same generator and pipeline as talk 2 (`tools/voice/chatter-breeze.py --rows-from`, `--post-check`), one Breeze
server: -18.2 to -17.8 LUFS, peaks at or under -1.0 dBFS, every take read back word for word. One line the check kept hearing as
"cue" was reworded before it shipped ("Great. A queue. To die." is "Great. Taking turns to die."). `--check-plan` after: nothing
new missing (the two old never-passed clips only). Listening file: `tools/out/chatter-fire/sampler/` on the dev machine
(`sampler.mp3`, 3:01, 18 exchanges in 49 clips, with `index.md`; `tools/voice/fire-sampler.py` makes it). Nobody has listened yet.

**Measured** (`tools/scripts/chatter-fire.mjs`: Endless Humans on the Kill House, the talk bot holding one gun for 5 minutes at 5 to
10 m, seeds 1 and 2; the rifle is the Harrow at the same range). Three tuning passes: pass 1 as written (begging only on urgent
orders: never said); pass 2 begging on every stopped order and on backing off, men backing out even mid-order (every one still
dropped at the line gap); pass 3, kept, `fireBeg` URGENT. Fights are not repeatable: read the two seeds as a range.

| per 5 min run (seed 1 / seed 2) | rifle | flamethrower | flamethrower + thermite |
|---|---|---|---|
| men killed | 50 / 61 | 30 / 29 | 50 / 49 |
| surrenders | 2 / 2 | 8 / 6 | 12 / 6 |
| surrenders per 10 kills | 0.4 / 0.3 | 2.7 / 2.1 | 2.4 / 1.2 |
| broke and ran | 25 / 30 | 21 / 20 | 26 / 26 |
| squad fall-backs | 3 / 6 | 0 / 6 | 2 / 4 |
| "Kill him now!" rushes ordered | 0 / 0 | 5 / 3 | 7 / 5 |
| mean distance of men who see him, m | 12.1 / 12.4 | 11.3 / 13 | 13 / 15.8 |
| share of those inside 14 m | 0.77 / 0.57 | 0.63 / 0.67 | 0.71 / 0.67 |
| mean morale of fighting men | 91.6 / 86.3 | 90.7 / 78.6 | 88.6 / 86.5 |
| morale taken by the sight of the hose | 0 / 0 | 129 / 62 | 233 / 188 |
| orders stopped at the hose's line / men backed off | 0 / 0 | 50, 18 / 15, 9 | 101, 30 / 40, 24 |
| fire lines heard (watch, beg, rush and answers, burned grief) | 0 / 0 | 5 / 9 | 16 / 6 |
| lines heard a minute (all) | 14.2 / 14.3 | 18.2 / 16.8 | 21.7 / 18.8 |

Men facing the hose give up five to seven times as often per kill as men facing a rifle; with thermite more men are reached and
killed, so its rate per kill is no higher, but the sight costs them twice the morale. The distance kept is muddied by the bot, which
walks at them to 5 m: about 1 to 3 m more with thermite. A determined leader orders the rush 3 to 7 times a run.

## Not built here

Known limits: blood on a man is judged by
distance only; a guest's howitzer is seen, never heard (guest shots raise no event on the host); the jump jets, wall run and
slide of a guest are read from the pose's move. Nobody has listened to the new clips yet (a sampler:
`tools/out/chatter2/sampler/` on the dev machine). The riot shield and ward sets (optional). The Commander stays out (owner's decision).
Small talk in Endless Humans needs a real lull (the Commander's fix keeps the squads hunting): it is rare there by design, at home
in stealth missions; the stealth ladder and bodies found are stealth mode only (Quiet Title), proved by unit tests, not in a
browser. The Phase cloak does not reach the Outpost's eyes (`PlayerSense` carries no stealth value; seen while building the proof,
not changed here).

### Execution voices (Stage D, rows 2819 to 2834, 2026-12-04)

Two concepts added for close-quarters executions (`src/enemies/outpost/executions/voice.ts`, `src/enemies/outpost/chatter/lines.ts`, `src/enemies/outpost/chatter/witness.ts`):

- **`execVictim`** (6 shared rows, all 4 voices = 24 clips): cut-off panicked expletives and last-second words keyed by execution state (`execKneel` for `surrendered`/`cower`/`floor`, `execDying` for `mortal`, `execPanic` for `panic`), `priority: "critical"`, `interruptible: false`, `channel: "scream"`. `victimLine()` forces over whatever the victim was saying; `cut()` calls `comms.silence(s.e)` on the kill frame, and `Comms.cut()` still emits `comms:cut` for `execVictim` while `now < talk.until` even when short text finished typing earlier, so `Hud.voices.cut()` stops playback within one frame.
- **`execWitness`** (6 shared rows + 4 personality rows = 28 clips): short gut reactions (2–5 words), `priority: "emotional"`, `channel: "shout"`. One witness within 14 m who saw the kill speaks 0.4–1.2 s after a non-surrendered execution, at most once every 20 s (`EXEC_WITNESS_GAP`). Replaces `manDown`/`deathSeen` (never both). A surrendered victim keeps the existing `prisonerSeen` conversation and does not fire `execWitness`.
- **`deathFlags` (`chatter/kit.ts`)**: `execute_grenade` maps to `kicked` and `execute_arm` maps to `blunt` when `execWitness` is on cooldown or nobody is within 14 m.
- `EXEC_VICTIM` and `EXEC_WITNESS` are exported as `CommsKind` constants from `chatter/lines.ts` (re-exported by `chatter/rules.ts`) while `events.ts` stays untouched (`NEED: src/enemies/outpost/events.ts` to add `'execVictim' | 'execWitness'` to the union).

## The Elite Troops' lines (2026-12-08)

The Overtime faction has its own words, in its own four voices (`el1` to `el4`, `VOICES` 16 to 19). Rows 4022 to 4509:
`ch.elite.<key>.<voice>.<n>`, `faction: "elite"`, concept `el<Key>` (so no garrison gap, priority or answer applies to them), one
row a line in one voice (`voice` field). `chatter/elite.ts` `eliteLineRows(key, voice)` gives a speaker his own rows; an Elite
never says another voice's line, and never a garrison line.

| Voice | Who says it |
|---|---|
| `el1` the Preacher | Squad leaders, riflemen, rocketeers |
| `el2` Assault | Shotgun, SMG, LMG, marksman, medic |
| `el3` Heavy | Minigun, shield, flamer |
| `el4` Advisor | The Advisors |

43 keys; at least three lines per key for each voice that says it (four for spot, order, flank, comradeDown, painSelf, reload,
killPlayer, advisorLast and advisorTeamWiped).
- **Advisors** have no deserterWarn, deserterComply, deserterShot, rallyRegular, vipEscort, lastAlive or questioned lines.
- **advisorKick, advisorDive, advisorSmoke, advisorLast** are theirs alone; **advisorTeamWiped** is the other three's.
- **Own wounds and fire** (painSelf, burnSelf) are flat and detached; burnBreach is strained; only burnScream screams.
- **adapt\*** lines say what they are changing because of the player, on the radio, as does advisorTeamWiped.
- No row has a blank; `hold` is the clip's length plus 0.1 s. Tests: `chatter/elite.test.ts`.
- **Condition** (`condition.ts`): the garrison's "only a Fine man talks big" does not apply. A captured Elite answers when
  questioned and a hurt Advisor stays cocky; only a throat or lung wound, or being `burnt`, silences him.
- **The specialists' calls** (rows 4510 to 4539, `docs/notes/elite-specialists.md`): 13 more keys, each in one voice only,
  one to four lines each: preach, directorDown, eyeDown (`el1`); preacherDown, directorLock, directorMark, twinsLink,
  twinFrenzy, twinSpent (`el2`); gunSetup, gunSet, eyeLock, eyeFlush (`el3`).

**Playing them** (`Comms.sayElite`, reached by `outpost.elite.say(soldier, key, force)`; with no soldier, the first Elite on his
feet whose voice has the key). The unit gives the voice (`elite/chatter.ts` `eliteVoiceIndex`; the man who leads a team is `el1`,
Advisors always `el4`). The line takes the squad's turn for the length of its recording, shows on the feed and in a bubble, and
is cut by pain or death like any other. Co-op guests get the row and voice from the host.

**Said in the game as of the foundation:** spot, order, formationHold, fanOut, gapFire, flank, cutOff, shieldDown, comradeDown,
rescueGo, painSelf, reload, grenadeOut, grenadeIn, lastAlive, questioned, killPlayer. The `adapt*` keys are said by
`elite.adapt(id)`, which nothing calls yet. **Recorded but nothing says them yet:** rescueHopeless, rescueUp, burnSelf,
burnBreach, burnScream, extinguish, mercyShot, rallyRegular, deserterWarn, deserterComply, deserterShot, vipEscort,
advisorKick, advisorDive, advisorSmoke, advisorLast, advisorTeamWiped (the survival, tactics and advisor seams in `elite/`).
If Elite ids are ever added to `HUMAN_VOICES` (enemies/burnt.ts), a burning Elite counts as `burnt` and his burn lines would
be refused.

## Soldier AI 2 (rows 4540 to 5071, 2026-12-27)

532 rows (`tools/voice/ai2-rows.py`, ids with `.ai2`) for what the squads now do (`docs/notes/soldier-ai.md`): hauling a friend up (`snapOut`, `snapReply`, `snapFail`), talking a
man out of giving up (`giveUpStop`, `giveUpTurn`, `giveUpStay`), the last man of another squad (`stray...`), a leader's word (`rally`), the end of a wave (`lastGroup`, `lastCharge`, `lastRadio`,
`giveUpAll`), pulling back (`pullBack`, `peelGo`, `peelMove`), two squads as one (`needHelp`, `helpComing`, `shiftFire`, `waitHimOut`), doors, blood, grenades, prisoners shot, the drone, and
about eight more for each of the calls a player hears most.

- **A man by himself** (`criteria.alone`, the fact `alone`: the last on his feet of a squad that had others, nobody within 26 m) never says what is meant for others
  (`TO_THE_OTHERS`, `comms.ts`). A concept with an `alone` row says that one instead.
- **Rows for a broken man alone that no broken man may say** (68 of them, never once heard) are a panicked man's now (`DESPERATE_ONLY`, `rules.ts`).
- **"Flanking left."** has `criteria.left`: the only old row changed, and only in when it is said (`overtimeChatter.test.ts` knows of it).
- **`fix`** (Command has him) is said once in 55 s at most and only if some squad did not know. **Helmets** are remarked on 2.6 s after the hit, once his head is clear.
- The rules in `chatter.test.ts` hold the new rows to the names each tier may use for the player, not to the pronoun "it", which in these is a gun or a wall.
