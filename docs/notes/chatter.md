# Squad chatter 2: what a man can say, and talking to each other

Built on branch `chatter-2` (stages 1 and 2 of `docs/proposals/squad-chatter-2.md`). The chatter system itself (rows, the picker,
the radio, the voices) is `docs/design/squad-comms.md` and `docs/proposals/squad-chatter.md`; this note is what stages 1 and 2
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

## Not built here

Stages 3 to 6 (noticing gear, witnessed moments beyond the own goals, the new voices, fresh-line memory). The voice pass. The
riot shield and ward sets (optional). The Commander stays out (owner's decision).
