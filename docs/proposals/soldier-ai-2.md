# Human soldiers: what works, what is broken, and a smarter squad

Audit of the live build `a9a8bccde`, 2026-12-27.

**Built** the same day on branch `soldier-ai-2`, with the owner's changes: no Commander work, no new looks or troop types, nobody ever turns on an Elite.
What was built, how it works and what was left out: `docs/notes/soldier-ai.md`. Below is the audit and the plan as they were written.

**How it was checked.** All the soldier code was read. Then about 190 fights were run on the real Kill House and Office, with the real
soldier brains and a scripted player, counting every squad move, rescue, surrender and spoken line. Two limits: the scripted player is
not you, and these fights have no picture or sound, so they say what the men decide and never how it looks.

---

## 1. The short answer

You are right on nearly every point, and the numbers show why.

1. **They really are "a bunch of guys coming at you".** Up to round 10, every attack plan a squad can make ends with everybody running
   to within 9 m of you. Ordinary squads spend 50% of their time walking toward you and 3% firing from a settled position.
2. **They really don't use cover much.** With you in sight range, men are in cover 12% of the time, standing in the open 25%, moving 63%.
3. **Falling back as a group already exists, and it is broken.** They shout "Fall back!" and then 78% of the time move less than 3 m.
4. **The smart squad brain exists too, and it is locked to round 11 and later.** Nothing technical requires that.
5. **The Commander mostly places traps and special men.** His spoken orders almost never change what a squad was about to do.
6. **You can't see who leads.** Squad leaders and radio men look the same as everyone else, so those systems are invisible.
7. **The talk repeats because the pools are tiny.** Most fight calls have 4 to 7 usable sentences, shared by all four voices.

So the job is less "invent new AI" and more "fix four things, unlock what is there, join it into one chain of command, then add the
showpiece moments on top".

---

## 2. Working well: leave these alone

- Going down, crawling, last-stand pistol, treating their own wounds, being dragged and revived.
- Breaking and running, the cornered choices (surrender, fake surrender, cowering, taunting, suicide), capture and the drone.
- Fear: watching friends burn, the flamethrower, executions, a squad cut down fast.
- The riot shield wall that nearby men join.
- Covering a friend who reloads. Handing over a spare magazine.
- Flashbangs, thrown-back flashes, scattering from grenades, jumping clear of a friend's grenade.
- Mortar team with spotter, jammer, and the Commander's briefings that quote your real numbers.
- **Elites shooting deserters.** It works and it fires often in rounds 11 and later. A 1.8 second warning, then he obeys or is shot. You can
  stop it for 150 points.
- The Elite teams' own tactics.

---

## 3. Broken or badly designed

| # | What happens now | Measured | Fix |
|---|---|---|---|
| 1 | **"Fall back!" goes nowhere.** The retreat ends on its first thought: either no path is found from the middle point between the men (which can be inside a wall), or the "better ground" is under 6 m away | 78% move under 3 m, 8% move 10 m or more | Path from the leader, not the middle. Demand ground at least 15 m away and out of sight |
| 2 | **They pull back far too late.** A squad waits until half are gone | 89% of retreats are called with one or two men left | Decide at the first or second loss, while there is still a group |
| 3 | **Cutting you off nearly always fails.** They shout "Cut him off!" and give up about a second later | Works 3 to 4% of the time | Send men only when they can get there first, and let them arrive after losing sight of you |
| 4 | **No plan for staying put and fighting.** Base of fire lasts 1.2 s, then flank, then everyone runs in | 3% of squad time | A real "hold and shoot from cover" play that lasts 10 to 20 s |
| 5 | **Losing the leader barely matters.** A 1.4 s pause and some fear. If he is knocked down rather than killed, not even that | From the code | See section 5 |
| 6 | **Killing the radio man barely matters.** His squad stops sharing sightings, but Command tells every squad where you are anyway after 6 s without a sighting | From the code | Command's fix reaches only squads with a working radio |
| 7 | **Rescuers belong to anyone.** The nearest free man goes, whatever his squad | 46% are his own squad. In 39% of the others, someone in his own squad was free | Own squad first, then the medic, then others |
| 8 | **The Commander's posted men crowd out real squads.** Mortar crews, lane guards and the like do not use the squad brain at all | 23 to 54% of the men in rounds 2 to 9 | At most 5 posted men, and real squads go in first |
| 9 | **Commander's orders change nothing.** He looks at the same things the squad looks at and picks the same move | Same plan with or without the order in most cases tested | He should order what a squad would never choose alone (section 5) |
| 10 | **Two of his answers delete features for the rest of a run.** "Radio silence" mutes 32 kinds of talk. "Nobody surrenders" ends captures | Picked in 13 and 19 of 36 long games (the scripted player shoots prisoners, which brings the second one on) | Last two rounds, then wear off |
| 11 | **From round 11 the platoon leader changes his mind every 2 seconds.** In the open his plan is tied to where your camera points, so turning the mouse re-orders everyone | 87% of orders replaced within 5 s. All 61 room breaches that ran to an end failed | Tie plans to the building, and hold each one for 12 to 20 s |
| 12 | **From round 11 the radio is a flood** | 108 lines a minute, against 12 before | Follows from fixing 11, plus a hard limit |
| 13 | **An Elite nearby makes regulars braver, but nothing shows it.** No line, no push forward | From the code | See section 6 |

Smaller ones, all found in the code:
- A man whose nerve breaks while an Elite holds him in line keeps fighting with aim four times worse until his mood next changes.
- The Elite courage bonus is skipped for any soldier whose body has been reused.
- Shooting a kneeling prisoner frightens his friends, but his squad does not respond as it does to any other death.
- Rigged rooms never happen on the Office, and he announces them anyway.
- The project's own tactics measuring tool has been wrong since 12 December: it tells the soldiers you are always in the mech. Fixed in this
  branch.

---

## 4. Built, then locked, switched off or forgotten

| What | State | Verdict |
|---|---|---|
| Platoon leader: one squad pins you while others come from behind | Round 11 and later | **Bring forward**, after fixing its changes of mind |
| Block every exit but one and ambush that one | Round 11 and later | **Bring forward** |
| Nobody enters your room without a grenade first | Round 11 and later | **Bring forward** |
| Short covered dashes, with smoke for crossings | Round 11 and later | **Bring forward** |
| Leave thin walls when you shoot through them | Round 11 and later | **Bring forward.** This is your cover versus concealment idea, already written |
| Bunch up against a sword, stand off from fire, spread against explosives | Round 11 and later | **Bring forward**, one habit at a time |
| Move after your sonar ping | Round 11 and later | **Bring forward** |
| Bait: one man shows himself and draws you into an ambush | Written, never ordered by anyone | **Turn on** |
| "Shift fire!" as the flankers arrive | Only a number in a table | **Build** |
| Your favourite exit | Recorded, never used | **Use it**: someone waits there |
| Which cover is a tall wall | Worked out for every spot, never used | **Use it** for the new wall stances |
| Finding bodies, sending one man to look, patrols | Stealth mission only | **Reuse** between fights |
| Throwing your grenade back, pointing | Elites only | **Share** with veterans |
| Vaulting and diving | Advisors only | Vault for all, dive for grenades |
| Calm blind fire round a corner | Only panicking men | **Share** with men under heavy fire |
| Helmet lines ("Helmet held!") | Silent since 12 December. A head hit now stuns the man, so he cannot say it | Say it once he recovers |
| 68 desperate-mood lines | Can never play: a man in that mood is not allowed to say them | Retag |
| Human shield | Off since 15 November, by your decision | Your call. Leave off |
| Circling door gunner, round 13 and later | Planned, never built | Build later |
| 18 of the 25 planned Overtime troop types | Names and numbers only | Pick from section 8, delete the rest |

---

## 5. The redesign: one chain of command

Today there are three brains that hardly talk: the Commander, the squad, and the round 11 platoon leader. Make it one chain that runs in
every round and every mode that has human squads. Each level has one job, and killing each level does something you can see.

| Level | Decides | Kill him and |
|---|---|---|
| **Commander** (later the General) | The plan for the round, by name: seal the building, pincer, siege, hunt. Changes it when it costs too many men, and says so | He is off the map |
| **Platoon leader** | Which squad pins, which goes round, which seals, which waits in reserve. Holds a plan 12 to 20 s | 20 s of no joint plans, then a sergeant takes over |
| **Squad leader** | Which play his squad runs, and when to pull back | The play falls apart. 5 s of confusion, men drop to cover, then the next man takes over with simpler plays |
| **Pair** | Who moves, who shoots, who covers a reload, who drags whom | His partner reacts: rage, grief, or he freezes |

### They try something, and if it fails they try something else

This is the heart of it. Each squad keeps score of its own plays:

1. The leader calls a play out loud, one second before anyone moves.
2. The squad commits to it. No changing its mind unless something big happens.
3. It ends with a result: worked, stalled, or cost us men.
4. **A play that cost men is crossed off for this fight**, and he says so: "That door's a grave. Round the side."
5. The next squad to arrive knows what already failed.

So if you hold a doorway and drop two men, the next move is smoke, or a grenade, or another door. Never the same door again.

### What a squad does as it takes losses

| Losses | Now | New |
|---|---|---|
| First man | Fear, a shout, the nearest man fetches him. The attack carries on | Everyone into cover. Own squad goes for him, one drags, two shoot |
| Second man, or the leader | The same | Pull back together: smoke, one man at a time, wounded dragged along. Regroup 15 to 30 m back, then a different play |
| Half | "Fall back!" and standing still | Join the nearest squad, walking over to it, not switching sides by magic |
| Last one or two | Scatter or surrender one by one | One choice for the group: last stand back to back, surrender together on the leader's word, or run |

### The Commander, so you notice him

- He names a plan as the round starts, and you see it: "Seal the building" means squads at the exits before anyone comes in.
- He only orders what a squad would not do alone: hold and wait, two squads through two doors at once, everyone out and shell it.
- He picks a squad you can see, and names a place.
- When his plan fails he drops it on the radio, angry, and you hear the new one.
- His nine answers a run become ways of fighting first (sonar habit makes men move after a ping, camping makes them seal your exits),
  traps second.

### Keeping it fair

- No extra health, no better aim, no more men shooting at once than today.
- Every play is spoken one second before it happens.
- Plays unlock by training. Conscripts know three (rush, hold, run). Regulars five. Veterans eight. Elites keep things nobody else can do:
  the shield formation, two doors on one count, rescues under the shield.
- Every clever thing has an off switch you can shoot: leader, radio man, gunner, drone.

---

## 6. New moments, best first

"New animation" means body work is needed. "Have parts" means most of it is in the game.

### Squad moments

1. **Peeling back.** The squad breaks contact in a line. The nearest man turns and runs past the others while they fire, then the next.
   Everyone knows this from films. *New animation: turn and run, tap on the shoulder.*
2. **The whole-squad rescue.** Two fire, one throws smoke, one drags. The downed man shoots his pistol while he is dragged. *Have parts; new
   drag with pistol.*
3. **Corner pairs.** Two men on one corner, one kneeling, one standing over him, both leaning out together. *New animation.*
4. **Stack and breach.** Shoulder to shoulder on the wall, squeeze, door kicked in, flash, in left and right. *New animation. The stacking logic
   is there.*
5. **"He's got to come out."** They refuse to enter. They hold every way out, talk to you, roll grenades, and wait. *Have parts.*
6. **Bait.** One man shows himself and runs. If you follow, his friends are round the corner. *Have parts.*
7. **Calling for help.** A squad in trouble radios another by name, and that squad really comes. Kill the radio man first and nobody does. *Have
   parts.*
8. **Surrender together.** The leader shouts "That's it! Drop them!" and the whole squad kneels. *Have parts.*
9. **Last stand room.** The remains of two squads shut the doors, flip the furniture and wait. *New animation.*
10. **"Shift fire!"** The gunner pins you, then swings away the moment the flankers go in. *Have parts.*

### One or two men

11. **You aim at him, he ducks, his friend pops up.** The quickest way to make them feel alive, because it answers your crosshair. *Have parts.*
12. **Take over the gun.** The machine gunner drops, someone runs for the gun. Shoot him too and the next man thinks twice. The same with
    the radio, the shield and the rocket. *New pick-up animation.*
13. **Refusing.** The leader says go. The man shakes his head. The leader shoves him, or gives up on it. *New animation. Refusal lines exist.*
14. **Helmet on a rifle** pushed round the corner to see if you shoot. Rare. *New animation.*
15. **Hand signals** when they have not been noticed: fist up, two fingers, point. *New animation.*
16. **Finding a friend.** After a quiet spell, a man kneels by a body, says the name, takes the magazines. *Have parts.*
17. **"He's empty!"** They hear your gun click dry and push. Today they react only to a reload. *Have parts.*
18. **Diving from a grenade**, kicking or throwing it back. Very rarely a veteran drops onto it to save the others. *Dive is new.*
19. **Propped up.** A man who can't walk is sat against a wall, given a gun and told to cover. *New animation.*
20. **Following your blood** when you are badly hurt and run. *Have parts.*

### The room itself

21. **Flipping tables and desks** to make cover. This also fixes the lack of low cover. *New animation and a pushable prop.*
22. **Doors.** They notice one you left open, shut one to block you, shoot through one they heard close. *Nothing today: doors are never noticed.*
23. **Holes.** On the Office they use the hole you blew in the wall, or cover it. *Have parts.*
24. **Refusing bad ground.** Two men die in a doorway and nobody walks through it for 40 s. Elites do this already. *Have parts.*

### Around Elites

25. **Regulars push harder and look over their shoulder.** They go in ahead of the Elites, get shoved forward, and say why: "I'm more scared
    of them than him."
26. **Reacting to a deserter being shot.** Men who saw it freeze, look away, then fight on. Today nobody says or shows anything.
27. **Rare, your call: a squad turns on the Elite** who just shot their friend. About once a run at most.

### Walls: the cover idea you described

This is the best single animation job. On the Kill House **93% of cover spots are tall walls**, and only 7% have any waist-high side. On the Office
about half do. But there is only one cover pose, a crouch made for low walls. So everywhere else they squat at the foot of a tall wall, step out
1.2 m and tilt.

New set: back against the wall, shoulder to the wall, lean out standing, lean out low, blind fire round the edge, look over the shoulder to talk,
swap places with a friend. Then make men value those spots, so cover goes from 12% of a fight to about half.

---

## 7. What they say

**Why it repeats.** The 27 most common fight calls share 455 lines out of about 4,000, and a calm man can use about 125 of them. "Regroup",
"leader down" and "contact report" have three. Only two of the 455 belong to a personality, so the Rookie and the Veteran say the same
words. In the first ten minutes 28% of lines are repeats, and over half an hour 57% are. One line in seven is Command finding you, or someone
answering it.

**Why it sounds wrong.** Most calls do not check that what they say is true. All of these are real:

| They say | What is going on |
|---|---|
| "Form on me!" | He is the last man alive |
| "Varga is dead. Hold your positions." | The squad is charging at that moment |
| "I need a medic on Sable, now." | Sable is dead |
| "Covering fire" | He is alone, running to a casualty |
| "Oh god, he's in pieces!" | One clean headshot |
| "Flanking left." | Nobody checked. They may be going right |
| "Tango is reloading. Push." answered "Shit! Down!" | The answer was written for a grenade |
| "They're all gone" on the radio | Only the radio man died |

**Fix, in this order:**
1. Give every call the true facts: how many are left, who is firing, which side, which door, dead or wounded. No fact, no line.
2. A separate set for the last man alive. He never says "we". (85% of "moving" calls are said by a lone man today.)
3. At least 12 lines for each common call, and each personality gets its own.
4. A line already heard loses to one that has not been, every time.
5. Calls carry the plan: the play, the place, the result, what failed.
6. Command's fix is spoken once in a while, and only when it changes something.

The new lines need your four saved trooper voices, so it is writing and generating, no casting.

---

## 8. New enemy types

Each one gives a squad something to do together, and gives you something to shoot first.

| Type | What he does | Why he earns a place |
|---|---|---|
| **Visible squad leader** | Beret or marked helmet, arm band, points and shoves | Do this first. Without it none of section 5 can be seen |
| **Visible radio man** | Pack and tall aerial, handset to his ear when he calls | Same |
| **Drone operator** | A small drone finds you. Shoot it, or him, and they lose you | Replaces "Command has a fix", which today is free and can't be stopped |
| **Combat engineer** | Drops a folding steel barrier, props doors shut, blows holes | Brings waist-high cover to maps that lack it |
| **Breacher** | Ram or charge, always first through | Makes room entries a set piece |
| **Dog handler** | One dog that flushes you out of a corner. The dog runs home if he dies | A new kind of threat to a camper |
| **Veteran sergeant** | Rare. Steadies men, drags them back into line by the collar | The ordinary soldiers' answer to the Elites |

---

## 9. Build order

Each stage can be played and judged on its own.

1. **Fix what is broken.** Retreat, cut-off, rescue your own first, posted men, permanent mutes, the camera-tied plans. Visible leaders and radio
   men. Last-man talk.
2. **The squad that learns.** Plays with results, crossing off what failed, pulling back together, leader and radio losses that matter, "aim at
   one and another pops up".
3. **Walls.** The tall-wall set, corner pairs, the hold-and-shoot play.
4. **Bring the platoon brain forward**, a little each round from round 3, and the Commander's named plans.
5. **Talk.** True facts first, then the new lines.
6. **Showpieces**, a few at a time: peel, breach, take over the gun, flip the table, surrender together.
7. **New types**: drone operator and engineer first.

**How we will know**, with the same measuring tool:

| | Now | Goal |
|---|---|---|
| Time in cover during a fight | 12% | about 50% |
| Retreats that move 10 m or more | 8% | 80% |
| Retreats called with 3 or more men left | 11% | 60% |
| Cut-offs that work | 3 to 4% | 40% |
| Casualties fetched by their own squad | 46% | 80% |
| Same play tried again right after it cost men | not tracked | 0 |
| Repeated lines in the first ten minutes | 28% | under 10% |
| Damage to the player | today's | within 10% |

---

## 10. Decisions for you

1. **Smart squads from round 3?** Suggested: yes, a little more each round, with no extra health or aim.
2. **A squad that turns on an Elite?** Suggested: yes, rare. It touches the death-squad idea you like, so it is your call.
3. **"Nobody surrenders" and "radio silence" wear off after two rounds?** Suggested: yes.

---

## Where it is in the code

| Finding | Place |
|---|---|
| Every plan ends in a rush | `src/enemies/outpost/planner.ts` `ACTIONS`: up to round 10 only `rush`, `standOff` (vehicles only) and `lieInWait` give `KILLED` |
| Retreat | `squad.ts` `stepRetreat`, `shouldFallBack`; `index.ts` `betterGround`. First-thought endings over 133 retreats: no route 35%, under 6 m 10%, already 30 m off 11% |
| Cut-off | `squad.ts` `enterCutOff`, `stepCutOff`. Of 702: nobody could go 45%, turned or arrived without him 37%, lost sight 15%, worked 3% |
| Leader | `squad.ts` `onLoss` (`LEADERLESS_SECONDS` 1.4); `index.ts` `setDowned` drops a downed leader without it |
| Radio | `index.ts` `updateRadio`, and `fix`, which tells every squad |
| Rescue | `index.ts` `assignAid` |
| Round 11 lock | `index.ts` `overtimeActive`. Do not just flip it: it also turns off the ambush after a retreat, the two-man exit check, quiet reloads and the flamethrower rush. Split it into one switch per behaviour |
| Camera-tied plans | `platoon/platoon.ts` `planOpenField`, `planAntiWallShoot`: `baseBearing` from `player.forward` |
| Posted men | `src/enemies/commander/units.ts`, `index.ts` `compose`; `squad.ts` `directed` |
| Orders | `src/enemies/commander/orders.ts` |
| Tall walls | `cover.ts` `CoverSpot.tall` has no reader; `postures.ts` `cover` |
| Elite courage, deserters | `elite/survivalDiscipline.ts` |
| Speech | `comms.ts` `CHAIN`; `chatter/rules.ts`, `condition.ts`, `interrupt.ts` |

The counter, for before and after:

```sh
npx tsx tools/scripts/census.ts --map killhouse --bot strafe --seed 1 --from 1 --to 10 --duration 1800 --cont 1 --out <file>.json
npx tsx tools/scripts/census.ts --map office --bot camp --seed 1 --from 16 --to 16 --duration 240 --cont 0 --out <file>.json
```

Runs behind the numbers: 36 half-hour games from round 1 (four more stopped on a shutter the stand-in renderer cannot draw), 54 single rounds at 12, 16
and 22, and 98 shorter ones for the retreat, cut-off and order counts. The scripted player does not chase runaways, so rounds last longer than yours
and broken men are over-counted. Lines are counted map-wide, including those out of earshot.
