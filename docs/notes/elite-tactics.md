# Elite Troops: team tactics (as built, 2026-12-08)

How an Elite team fights. Base: `docs/notes/elite-foundation.md`. Design: `docs/proposals/elite-troops.md` sections 0 and 4.
Code: `src/enemies/outpost/elite/tactics.ts` (the module) and `elite/tac/`. All numbers are in `tac/numbers.ts`. Every Elite
team but the Advisors gets its own brain in place of the Outpost's squad planner (`squadThink`); an Elite with no team (one
Lab spawn) keeps the soldiers' own behaviours.

| File | What |
|---|---|
| `tac/team.ts` | One team's brain: who it fights, phase, each man's place |
| `tac/jobs.ts` | Jobs dealt again whenever a man dies, goes down, gets up, or the shield goes |
| `tac/move.ts` | The body: one behaviour `eliteForm` (score 2: over move and hold, under rescue, fire and wounds) |
| `tac/rooms.ts` | Stack, grenade, two-door entry |
| `tac/lanes.ts` | Lines of fire: hold, check fire, keep out of a gun's lane |
| `tac/vip.ts` | Walling up on a boss, Morale Officer or Platoon Leader |
| `tac/adapt.ts` | The seven habits about position, grenade drill, blast screening |
| `tac/geometry.ts` | Pure sums (slots, lanes, walked trail, death spots) |

## Formations

The shield bearer is the anchor; everyone is placed from him. He walks at 2.45 m/s (3.0 beyond 22 m), waits when a sheltered
man is over 3.9 m back, and plants 4.6 m from you.

| Job | Where | Fire |
|---|---|---|
| Shelter (shotguns, then SMG, flamer; medic in the rear pocket) | `(±0.82, -1.45)` and `(0, -2.1)` behind the face; a second row for a breach team's five. In file along the path he walked when his wings are folded (a doorway) | shotguns hold until 10 m; SMG and medic pick through a clear line |
| Machine gun, Heavy Gunner | 7.2 m back, 2.5 m (3.8) to the side with a clear line; crouched | only with no friend in the line |
| Rifleman | 74 degrees off the line, 11 to 22 m out, in cover, by a way you cannot watch (20 degrees tighter per rifleman lost) | free |
| Ordnance / Marksman | 12 m back / a perch 22 to 46 m out, higher is better, any floor | free |

- **Fan-out:** the shield sees you within 10 m: the shotguns and SMG sprint out 3.1 m to both sides, then in on you from 58
  degrees (105 for a third) at about 4.6 m, never more than 7.5 m from the shield and never to a spot behind a wall. Back
  in beyond 12 m or after 3.5 s unseen. Radio `fanOut`.
- **Shield destroyed:** radio `shieldDown`; 2.2 s of diving apart into cover, then two halves bound by turns (2.7 s) while
  the gun holds the lane.
- **No shield (Blitz, Hammer):** the heaviest gun is the anchor; the quick men go wide both sides; the medic walks off the
  gunner's shoulder. In a Hammer team the rifleman goes 105 degrees round.
- **Gap fire:** a man's line may pass no closer than 0.7 m to anyone, and never across a friend's shield face. Checked
  every frame while a burst runs (the burst stops); other men's places are moved out of a running gun's lane.

## Walking

Each man walks straight to his place when the nav says he can, else along his own route. The short search (3,500 nodes,
11,000 to climb) cannot get round The Office, which needs up to 70,000: when it finds nothing, one long search (90,000,
one man's a second for all of them) is made, and its route is walked for 4 s before it is planned again. A search that
finds nothing leaves the route he is on. Jammed three times, he steps aside, to the other side the next time. Without
these, a man cut off from his team walked into the building's wall for a minute or more.

## Rooms and doors

You indoors, the team outside within 17 m of a door of your room: the shield stacks 1.7 m outside it with the others
behind, riflemen go round to the farthest other door (28 m of walking or less), a gun or medic watches the door you last
used, then a flash or frag goes in from behind the shield (smoke across the door if nothing is left), and 1.35 s later both
doors go. Elite squads may enter your room only then, or once fanned (`OutpostSquad.eliteEntry`, which opens the Overtime
room-entry guard).

## Pursuit

Out of sight for 2.2 s (remembered 24 s): the shield walks your trail; the free men take your room's other doors, one each,
farthest first, or 13 m ahead of where you were heading, off to their own sides, higher ground if you went down. Never in
file behind the shield. Radio `cutOff`.

## VIPs

Priority: bosses (Provost, Captured Frame, the pilot once out), Morale Officers, the Platoon Leader. The VIP Escort Detail
stays with one: shield 2.7 m in front (4.2 for the mech) toward you, shotguns 2.6 m either side, gun and medic behind, and
the close men go to meet you inside 9 m. With no escort, a shield team steps in for a boss or officer only while you are
within 10 m of him, and goes back past 16. Radio `vipEscort`.

## Adaptations

Counted over a round (all enemies' kills), decided when it is cleared, announced on the radio when the next round's first
team arrives (`host.adapt`), dropped after two rounds without the habit (the headshot one is kept for the run: it is shared
with the visor armour). Fire, flash and visor armour are
`survival.ts`'s (it can listen to `elite:adapt` for `sniper`).

| Habit (id) | Read from | What changes, and the counter |
|---|---|---|
| Explosives (`explosive`) | 3 blast kills, or 2 and a quarter | Wider places. Your frag: the shield turns to it and stops most of the blast for men behind (35% gets through), others run, one at his feet picks it up and throws it back along a clear arc. Counter: cook it, or throw behind them |
| Long and head shots (`sniper`) | 4, or 2 and 30% | Smoke over long lanes (every 9 s), runners zig-zag, one rifleman or SMG a round replaced by a marksman. Counter: Sonar, get close |
| Blade and boot (`melee`) | 3, or 2 and a quarter | One more shotgun a team; they stay tucked until 6.5 m; riflemen stay within 11 m. Counter: explosives, height |
| Height (`vertical`) | 28% of the fighting off the floor | One man keeps his gun and eyes up; the marksman takes height. Counter: drop behind him |
| Camping (`camp`) | 40% of the fighting in one spot | Frags instead of flashes, faster stack, farther second door, riflemen wider. Counter: move before the throw |
| Air support (`air`) | one call-in | One extra rocket a round; on your next call they get indoors and apart for 18 s. Counter: wait them out |
| Rounds through shields (`shield`) | 3 piercing hits on a bearer or sheltered man | Bearer stands 26 degrees off square, swapping sides; men staggered; two shields close edge to edge. Counter: explosives, flanks |

## This builder's own ideas (not asked for)

- **Death lanes:** where a friend fell is walked round for 40 s (routes and new places avoid it, 2.8 m).
- **Your reload:** a reload of 0.9 s or more within 24 m sends the sheltered men out early (to 17 m) and the flankers in
  closer for 1.9 s, once every 7 s. Radio `fanOut` or `order`.
- **Your door:** they remember the door you last used and put somebody on it. Radio `cutOff`.

## Hooks added outside `tac/`

`module.ts` / `index.ts`: `damageShare` (blast screening), called by `EnemyManager.applyDamage` for Elites only.
`squad.ts`: `eliteEntry`. `Combat` / `Projectiles`: `listPlayerGrenades`, `takePlayerGrenade`.

## Seams with the survival side

- A man with a survival job (`survival.job` other than `none`) is left out of his team's formation, and his place is
  filled; a bearer covering a casualty is still the anchor. Survival's job behaviours must keep scoring above `eliteForm` (2).
- The `sniper` habit is shared: once on, tactics never switches it off.
- The Lab's "ELITE TROOPS" section holds tactics' "Learnt" toggles; survival's test buttons go beside them (a merge of the
  two conflicts in `lab/index.ts` and `lab/panel.ts` only: keep both rows).
- Checked by a trial merge of survival's commit e52195189 (not kept): typecheck, Outpost and tactics tests and the 40 fights
  passed (shelter 82%, fan-out 93 of 96).

## Checking it

- `src/enemies/outpost/elite/tactics.test.ts` (sums, jobs, habits, composition, screening).
- `tools/scripts/elite-tactics-sim.test.ts`: real maps and AI, headless. `OP2_ELITE_SIM=full` prints 40 fights;
  `OP2_ELITE_SIM_ONE=map:scenario:seed:seconds:teams[:adaptations]` runs one.
- `tools/scripts/elite-tactics-adapt.test.ts`: each adaptation and idea triggered and measured (about 5 s).
- `tools/scripts/elite-tactics-live.mjs` (a real Overtime round), `elite-tactics-video.mjs` (overhead clips).

Last full run (40 fights, Kill House and The Office, 6 to 18 Elites): shotguns within 2.6 m behind a living shield beyond
10 m in 82% of samples (88% outside the 3 s after a fan; average 1.9 m); fan-out within 4 s in 77 of 79 closings; 10 of
9,291 rounds passed through a friend's line; no man stuck for 4 s (one stall freed by the unjam step); module and
formation cost 0.018 ms a frame on average, under 0.5 ms at the 99th percentile, worst single frames a few ms (route
searches). A second-floor fight in The Office is weaker: 46 to 68% sheltered (they file up the stairs) and an occasional
4 s stall.

## Known limits

- Co-op: decisions are the host's and nothing new is sent. A frag can only be taken from the host's own player (a guest's
  frags are the guest's to simulate), and a guest may still see a frag the host's Elite took. For the co-op builder.
- A man jammed off the floor or under a ramp is put back on it after about three seconds.
- The orphans of a broken shield do not join another team's shield.
- Elite specialists and the Advisors are not planned here.
