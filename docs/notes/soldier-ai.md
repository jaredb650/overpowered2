# Soldier AI 2: squads that decide together

Built on branch `soldier-ai-2` (2026-12-27; with the new troop types on `soldiers-together`) from `docs/proposals/soldier-ai-2.md`, with the owner's answers. What the soldiers did before, and
how it was measured, is in that proposal. The older parts of the squad's mind are in `outpost.md`.

## Single player only, for now

By the owner's order (2026-12-27) all of this is **on alone and off in co-op** until it is proved there: `livelySquads(ctx)` in `src/core/coop.ts` is the one switch, and
`?squads=coop` turns it on in co-op for the proofs. Off means: no plays, pincers or sieges, no holding a firefight, nobody seeing to a friend, no tables, vaults, last stands, gun or radio
fetching, grenade dives or drone. What co-op still gets is the repaired basics under it: cover that is really cover, pulling back to somewhere, whose wounded is whose, and nerve that comes back.
Measured with the switch off (32 games): the same rounds cleared as with it on, to within a tenth, and nobody stuck.

## The owner's rules for this work

- On-the-ground AI only. **No Commander changes** (that system gets its own redesign), except that "nobody surrenders" and "radio
  silence" wear off after two rounds. **No looks**: bodies, helmets and new troop types belong to the `troop-variants` branch.
- Smarter from round 3 on, a bit more each round. Never more health, better aim or more men firing at once. Regulars stay below Elites.
- **Nobody ever turns on an Elite.**
- Aiming at a man sends him behind cover; holding the aim without firing does not keep him there.
- Machine guns: a man may take over a dropped belt gun (the `flail` machine gunner from `troop-variants`), never a brute's arm gun.
- Men who still have their nerve do something about friends who are losing it, where the player can see it, and nerve really comes back.
- The last two or three men of a wave stand together and fight, or the last one charges, more than half the time. Next most often the
  last one shoots himself with his last words on the radio. Hunting a hidden runaway is about one wave in five.
- A friend brought back on his feet lifts everyone near. Medics come with `troop-variants`: do not add more rescues here.

## Which file does what

All in `src/enemies/outpost/` unless it says otherwise.

| Part | Where | In one line |
|---|---|---|
| What a squad knows, by round and training | `wits.ts` | `knows(squad, wit)`. Nothing before round 3; conscripts stop at round 4's tricks, regulars at 7's |
| Plays and lessons | `plays.ts` | A play that cost a man is off for 75 s within 17 m. Two dead in one spot: nobody walks there for 40 s |
| The squad's own drills | `squad.ts`, `planner.ts` | `firefight` (shoot it out from cover), pulling back, regrouping, cut-offs, breaches |
| Two squads as one, up to round 10 | `company.ts` | Pincer, siege, bait, calls for help. From round 11 the platoon leader does it (`platoon/`) |
| Nerve, and getting it back | `nerve.ts`, `morale.ts` | Slaps, shakes, hauling up, shouting at runaways, strays, a leader's word, a man healed |
| The end of a wave | `lastMen.ts` | Stand, surrender together, charge, last radio call, or run |
| One man's own ideas | `moments.ts` | Ducking your aim, your empty gun, tables, refusing, the dead, Elites behind them |
| Corners, doors, blood | `scenes.ts` | Two men on one corner, the shut door, the cap, the door you left open or shut, your blood, no mercy |
| Over a desk | `vault.ts` | The Advisors' vault, for anybody in a hurry whom it saves 2.5 m of walking |
| Grenades at their feet | `danger.ts` | Run, dive, send it back, fall on it |
| Walls | `cover.ts` (`tallFrom`, `corner`, `against`), `behaviours.ts` (`standAtWall`, `peek`) | On his feet against a tall wall, out round its end high or low |
| Gestures | `src/characters/animation/postures.ts` (`CLIPS`) | Postures that play through by themselves, and cross to a guest by name |
| The spotter drone | `spotter.ts`, `docs/notes/spotter.md` | The radio man's; what finds you now |
| Tables | `src/world/flipTables.ts`, `docs/notes/world.md` | Sixteen on the Office |
| Words | `chatter/lines.json` (ids with `.ai2`), `tools/voice/ai2-rows.py` | 532 rows, 1,758 clips (22 MB) in the four trooper voices |

## Smarter by the round

| Round | They learn |
|---|---|
| 3 | what failed here is not tried again; you aim at one and his mate comes up; they come when your gun clicks empty; two men on one corner |
| 4 | calling another squad by name; breaking contact one man at a time; taking up a dead man's gun |
| 5 | one squad pins, another goes round, and the first shifts its fire; throwing tables over |
| 6 | sealing a room and waiting; bait |
| 7 | a grenade before anybody goes in, smoke before anybody crosses; leaving thin walls you shoot through, moving after your sonar |

Other modes and missions have no such rounds: there it goes by training alone. Taking cover, fetching the wounded, pulling back and looking after a friend
need no schooling.

## A fight, start to end

1. **They shoot it out from cover** (`firefight`, 9 to 16 s): turns at looking out, one man at a time shifting a little nearer or a
   little round. Until now every plan ended with everybody running to within nine metres.
2. Then they get restless for 15 s and try something: a flank, a grenade, a rush, a breach, a cut-off. `PlayBook` remembers how it ended.
   A cut-off goes only where a man can really be there first (his way against yours, with a watch in hand).
3. **A man goes down:** everybody gets their head down, his own squad goes for him, and they may pull back together: 16% on the first
   man, 90% on the second, 72% if it was the leader, less for better troops. They go to ground somebody has a way to, out of your sight, and
   from round 4 one at a time past the others, with a tap on the shoulder and smoke from the better squads.
4. **Regroup** 15 to 30 m back: nerve returns, the leader says which way not to go again, and they come back another way.
5. **The leader falls:** the play falls apart, everybody gets behind something, and it is 2.6 to 5.5 s before somebody else has the squad
   and 20 s before it tries anything clever.

## Nerve

Fear still comes from what you do. What is new is the way back:

- **Dread weighs less** (`grit`, up to three quarters) on men who arrived in the last 16 s, who have friends or their leader by them, or whom somebody has just
  steadied. A fresh squad is no longer a broken one. Dread itself falls faster in a lull.
- **The fourth death in ten seconds** frightens less than the first (`numb`). Fire and what you do with a blade do not wear off like that.
- **A man who has curled up** is fetched by the nearest steady friend within 13 m: hauled up by the collar if he is down, then slapped or shaken.
  78% come round, less each time (three tries). Two pairs at once at most, and never within 6.5 m of you.
- **A man on his knees in the middle of a fight** is shouted at first (a third get up there and then, more with friends about and the leader calling). If not,
  somebody goes, hauls him up and walks him behind a wall.
- **A runaway** is shouted at, and stopped by hand if he passes within 6 m.
- **The last man of another squad** walks over to the one that takes him in; somebody asks him where the rest are, and calms him.
- A man helped keeps hold of himself for 14 s: 40% of the fear gets through, and he does not give up in that time.
- A leader goes round shaken men when it has been quiet for 4.5 s. A man brought back (by a medic too, `medic.ts`) lifts his squad by 22 and everybody near by 13.
- **Shoot a man on his knees where others see it** and for 45 s the odds of anybody kneeling to you are 30% of what they were.
- "Nobody surrenders" and "radio silence" (the Commander's) wear off after two rounds (`Commander.holds`).

## The end of a wave

Once the last of the wave is in and three or fewer whole soldiers are left (`LastMen`): stand 62, give up together 20, scatter 18. A stand pulls them
together on ground with cover, nobody breaks again, and after 15 to 22 s they come for you as one. The last one alone: after a stand,
charge 56, last call 34, fight on 10; otherwise charge 40, last call 38, run 22. A man who is burnt, crawling or bleeding out is left to it. Never with an Elite,
a boss or a machine still up.

- **A stand nobody comes to** becomes one rush, all of them together, about 35 s after it was made. So does a scattered group that still has its nerve, after 34 s.
- **The Commander's posted men** leave their posts when the wave is down to three and has been for 11 s. Until now a man could sit at a post with the whole wave dead.
- **A charging man under a ledge** you stand on backs off to where he can see you.
- **Nobody is stuck for good:** a man inside something (a table thrown over on him) is let out (`unstick`, `wedged`), and a place somebody has walked against twice is
  gone round by everybody for 70 s (`routes.ts` `Snags`).

## Things you can see them do

- **Aim at a man** looking out and he ducks (0.24 to 0.85 s, by training); 1.5 s later at most he is out again whether you still aim or not, and he does not fall
  for it again for 5 to 7 s. From round 3 a mate comes up as he goes down.
- **Tall walls:** he stands with his shoulder to it, near the end he will use, and leans out high or low; hit on one side he tries the
  other. Two men on one corner: one on a knee, one over him, out together.
- **The cap on a rifle:** two men or more, quiet for 3 to 16 s. Fire at it and the others know where to look.
- **Doors (the Office):** a stack that finds its door shut has one man run at it shoulder first. A squad pulling back shuts the door behind it once all are through. A door you
  opened is noticed for 40 s, and that is the way they go; one you shut within 15 m of a squad that knows how (round 7) gets shot through for 2.4 s.
- **Over, not round:** a man in a hurry goes over something waist-high (`vault.ts`, not in Overtime, where who may enter your room is the platoon leader's business).
- **A dead radio man's set** is fetched off his body by one of his squad, who then calls in. Shoot him and they have none.
- **A hole in the wall of a room they have sealed:** a man to spare takes a place from which he can see you through it.
- **Your blood:** below 40% health and out of sight, they follow where you were about 2 s ago, as long as one of them is within 10 m of it.
- **Grenades:** they run; with under a second left within 4 m they throw themselves flat; a veteran with 1.15 s to spare sends it back about
  half the time (once in 11 s a squad); and once in a long while (4 minutes apart at least) a veteran or a leader with two friends beside him falls on it.
- "I'm not going in there": a shaken man, or a regular who has just seen one die, may refuse a rush. The leader has a word, and a shove if he is near.
- A quiet spell, a body near: a man kneels by it, says his name and takes his magazines.
- Regulars with Elites within 16 m push harder, and say why. A deserter shot by them is seen, and nobody says it loudly.

## Taking over a belt gun

A trooper with the belt gun (`machineGunner`, `docs/notes/troop-variants.md`) who dies, goes down or has it shot out of his hands leaves it on the floor. About a second later (round 4
on) the nearest ordinary rifleman within 13 m goes for it, the leader calling for it: he crouches, takes it, and is the squad's gunner from then on, with half a belt or so. Shoot him on the
way and "Leave the gun!": nobody tries again for 24 s. If its own man gets back to it first, or the squad has another gunner, it stays where it is. Never a Brute's gun: that is part of his arm.

`moments.ts` has who goes and when; `Variants` (`variants/index.ts`: `carries`, `letGo`, `issue`) has the gun. Only his gun changes, not his looks (`CharacterLibrary.takeUp`). A guest is told by
bit 32 of `Enemy.variantLook`, beside the subtype's number.

## Words

- `tools/voice/ai2-rows.py` appends the rows and can be run again on another branch's `lines.json`: ids, and so clips, do not depend on where a row stands.
- **A man by himself** says nothing meant for others (`TO_THE_OTHERS` in `comms.ts`) and has lines of his own (`criteria.alone`).
- Command's "we have him" is said only when it told somebody something, once in 55 s at most. "Flanking left." is said only when it is left.
- A helmet that held is remarked on once his head has cleared. Sixty-eight lines written for a broken man that no broken man may say are now a panicked man's.
- `soldierAi.test.ts` holds the owner's rules; `chatter/chatter.test.ts` has the rules for the new rows.

## Measuring and looking

```sh
npx tsx tools/scripts/census.ts --map killhouse --bot strafe --seed 1 --from 3 --to 8 --duration 900 --cont 1 --out f.json      # `ai2` in the file counts every new thing
MOMENT=slap FORCE=1 WAVE=8 node tools/sheet.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" \
  --script tools/scripts/soldier-ai-film.mjs --frames 16 --every 140 --out tools/out/<you>/slap.png                             # any moment, caught in a real round
```

Old build against this one, 32 fifteen-minute games each (Killhouse and Office, four bots, four seeds, rounds 3 to 8 played on):

| | Before | Now |
|---|---:|---:|
| Of the time near the player, in cover | 13.7 % | 30.3 % |
| Pulling back really went 10 m or more | 8.7 % | 45.7 % |
| Pulling back went nowhere (under 3 m) | 70.5 % | 11.8 % |
| Men caught in a cut-off that worked | 36 | 159 |
| Wounded fetched by their own squad | 45.6 % | 65.1 % |
| Of all soldiers' time, steady / broken | 81.4 / 9.0 % | 94.5 / 2.1 % |
| Surrenders | 165 | 81 |
| Middle time from three men left to none | 54 s | 24 s |
| Damage to the player, per man near him per minute | 32.6 | 27.3 |
| Rounds cleared in fifteen minutes | 2.2 | 3.6 |

The end of a wave, over the same games: 41 stands, 41 charges, 17 gave up, 10 last radio calls, 18 scattered, 12 ran. Mean AI time a frame went from 0.06 to 0.10 ms; the worst frame did not change.
The bench has no models, so no machine gunner ever walks in there: the gun being taken over was checked in the browser (2 in 8 rounds, from about five gunners).

## Found on the way

- **Friends' bodies counted as walls.** The collision bit for signs and lamps (`CG.Sturdy`) was the same one gore uses for the legs of men on their muscles, so near the player any
  question about cover could be answered by somebody's shins. It is `1 << 14` now; gore keeps 10 to 13.
- **A runaway knocked down and patched up was put back on his old squad's roll** while he was on another's, which kept a wave open for ever.
- Squads on different floors searched for each other's player for ever; a marksman walked back and forth for want of a better range.

## Not built

- **Walking through a hole you blew in a wall.** The walking map does not change when a wall goes. They see through it, shoot through it and post a man on it.
- **The shield and the rocket launcher** stay where they fall.
- **Anything of the Commander's** beyond the two that wear off and the posts that end, and new troop types: other jobs.
