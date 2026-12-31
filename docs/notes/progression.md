# Progression: streaks, perks, call-ins, powerups, pickups, score

`src/progression/`. `createProgression(ctx)` from `index.ts`. Sandbox: `/?sandbox=progression`.

| File | What it is |
|---|---|
| `data.ts` | Ladder, multipliers, general styles and multi-kill rewards |
| `skillshots.ts` | Kill feed names, move bonuses and the rules that select one per victim |
| `implants.ts` | Catalogue, prices, Mk descriptions, body mounts and loadout rules for 24 streaks and 24 hardware units. The separate brain chip rack also contributes to maker sets. |
| `hardware.ts` | Applies the 20 standard and 4 Off-Label hardware units and their equipment costs. |
| `streaksV2.ts` | Combat triggers, Mk scaling, maker bonuses and HUD progress for fitted streaks. |
| `synergies.ts` | Counts fitted equipment from 9 makers across all three families and resolves 13 named bonuses. |
| `index.ts` | The kill flow: counters, ladder, style gate, assists, frame update, reset |
| `perks.ts` | Activation, countdowns, stacking, the one writer of `weapons.modifiers` and `player.modifiers`, grade choice |
| `counters.ts` | `TimeWindow` (sliding) and `Combo` (gap-based) |
| `score.ts` | Scoring, style labels, multi-kills, high score |
| `chains.ts`, `frost.ts` | Chain Storm and Chain Reaction, Frost Nova. The Sentinels (three orbiting gun drones, combo 20) were taken off the ladder on 2026-11-13 and removed on 2026-11-16; the AA sentry call-in has their rung |
| `callins/manager.ts` | Ownership, cooldowns, keys, the holster, running strikes |
| `callins/targeting.ts` | Aim solve, confirm, cancel, the Warthog drag |
| `callins/ground.ts` | `GroundRing`, `GroundStrip` and `GroundProbe` |
| `callins/bodies.ts` | `BodyQuery`: bodies in a ball, and waking resting corpses |
| `callins/airstrike.ts`, `warthog.ts`, `orbital.ts`, `blacksun.ts`, `nuke.ts` | The strikes. `bomber.ts` is the airstrike's Lancer, `ordnance.ts` its big bomb and the nuke |
| `callins/sentry.ts`, `frameDrop.ts` | The AA sentry (its model, `SentryRig`, and the strike) and the Distraint Frame dropped as a call-in. See "The AA sentry and the Frame" |
| `callins/ac130.ts`, `ac130Guns.ts`, `ac130Rounds.ts`, `ac130Model.ts`, `ac130Data.ts` | The gunship: the seat, views, impacts and white phosphorus; the four guns and the crew; what is in the air; the airframe; its numbers |
| `callins/airframe.ts`, `radio.ts` | Shared by aircraft call-ins. See "Building another aircraft" |
| `callins/gunnerStrike.ts`, `attackChopper.ts`, `doorGunner.ts`, `heliData.ts` | The two helicopters: the flight and the AI crew they share, each one's flying and guns, their numbers |
| `callins/shared.ts` | `Strike`, `Aircraft` (what anti-air shoots at), `FLARE_LOCKOUT`, `TapOrHold` |
| `callins/antiAir.ts`, `crash.ts` | The enemy fights the aircraft: hunters, the lock, missiles, flares, rounds on the door gunner; a shot-down aircraft's fall and wreck |
| `src/vehicles/seat.ts` | The gunner's seat: the view, the parked body, aiming, marking enemies, always handing control back |
| `src/vehicles/emplacement.ts` | Mounted guns on the ground, manned through the same seat. See the end of `vehicles.md` |
| `src/vehicles/pilot.ts`, `skyline.ts`, `targets.ts` | The Harrow's autopilot, the height of the map, finding the fight |
| `src/vehicles/hud.ts`, `gunner.css` | The overlay that replaces the on-foot HUD in a seat |
| `src/vehicles/attackModel.ts`, `utilityModel.ts`, `guns.ts`, `loft.ts` | Both airframes, the M134 and the chin cannon, the hull lofter |
| `pickups/pickups.ts`, `pods.ts`, `models.ts` | Drops, map items, capsules, drop pods (weapon caches; the Crucible shop's supply pods) |

## Implants

### Builds to try

| Fitted gear | How to play it | Payoff at Mk I |
|---|---|---|
| Cold Front + Spring Heels | Get two kills within 7 m in 5 s, then dash or jump out of a slide. | Freeze nearby enemies for 2 s on activation and dashes. Flash Freeze adds pulses to slide, double and wall jumps. Bosses resist. |
| Switchback + Dash Loader | Kill with two different weapons in 6 s and keep swapping. | Shock rounds bounce twice. Load half a magazine free on activation and each swap. Hot Swap makes the usual 40% dash reload free, too. |
| Repo Man + Salvage Coil | Get two kills without armour in 6 s, then chase drops. | Restore 30 armour, then 20 per kill. Revolving Credit adds 8 per pickup. The coil drops ammo every fifth personal kill even where the shop disables random drops. |
| Live Wire + Blood Drive | Get two kills in 7 s while sliding, wall running or within 1.5 s of a dash. | Zap up to three nearby targets for 80 each. Dash to repeat once a second. With less than one dash charge, spend 12 HP and keep partial charge. Requires more than 12 HP. |
| Bounty Lens + Executioner | Hit a target that survives, then finish it. | Auto-Tag once per 4 s. The mark passes to a nearby target even while the fire-rate bonus rearms. No Tag brain chip slot needed. |

### Balance and integration notes

- **Reliable triggers.** Tag and Phase record their state on the kill before clearing it. Unseen checks a soldier’s actual sight history. Reputation counts a brutal execution once. Rampage counts incoming hits before armour absorption and still checks for low health separately.
- **Movement.** Momentum needs two fast kills and refunds dash charge. Mag Boots return a dash on wall jumps. Slide Spikes restore movement resources on contact. Blast Boots knock enemies down once per dash without a random roll.
- **Sustain.** Steady Hand rewards aimed headshot kills with 20% of a magazine. Unseen restores 40% and can restart Phase or Cloak Weave. Field Medic permits armour repair at full health. Armour purchases respect the fitted cap. Kinetic Plating retains excess charge and Glass Jaw preserves overheal when other equipment changes.
- **Higher tiers.** Hellfire scales bullet and rocket radii. SLOWMO gains a damage bonus above Mk I. Skyfall, Chain Storm and Chain Reaction scale their actual damage. Abattoir increases sever damage on eligible attacks. Deadeye applies armour penetration to the primary round and hits behind it.
- **Scope.** Run purchases, slots, caps and the separate PvP balance table retain their existing rules. The catalogue drives procurement, the lab and the contractor’s equipment models.

### Catalogue and rules

`docs/proposals/implants.md` is the v1 design (built 2026-11-15); `docs/proposals/implants-v2.md` is the v2 overhaul:

- **Core, always on:** Adrenaline and Geneva Suggestion (`CORE`). **SLOWMO** was moved out of `CORE` into a 0-credit Streak Implant (owned by default, unfitted at run start) so Crucible players no longer trigger unwanted slow-mo unless they deliberately fit it.
- **Three families & 2→4 slot tracks:**
  - **(A) Streak Implants** have 2 slots to start and 4 at most. Each of the 24 streaks has three tiers. Mk II adds 25% duration and 15% to the scalable part of its effect. Mk III adds 50% duration and 30% to the same part. Rearm takes 30, 25 or 20 seconds respectively. Procurement compares actual values with `implantDescription`. For example, Switchback loads 50%, 57.5% or 65% of a magazine and always gives two bounces. The HUD shows trigger progress and rearm time.
  - **(B) Hardware** has 1 slot to start and 4 at most. The 24 units include four Off-Label choices with a cost (Glass Jaw, Bleeder, Heavy Frame and Blood Drive). Always-on passives driven by `HardwareRuntime` (`src/progression/hardware.ts`). **Steady Hand** sets `AdsZoom.holdScale` 2 and `cooldownScale` 0.75: the Shift focus zoom holds **7 s** where the rule elsewhere is 3.5 s (11.2 s on an SMG with the full stock, whose own breath is 5.6 s) and cools 1.875 s instead of 2.5 s. The owner approved the 7 s by name (2026-12-02); it is the one exception to the 3.5 s cap in `CLAUDE.md`. Test: `src/weapons/adsZoom.test.ts`. **Glare Shutters** (`glareShutters`, Vernier, head, 550 credits, catalogue wave 1, Endless Humans round 1; added 2026-12-04 at the owner's ask for "an upgrade (not a brain chip) that protects your eyes from flashbangs") sets `player.flashStrengthScale` 0.4 and `flashSecondsScale` 0.5 (`GLARE_SHUTTERS`), read by `Suppression.flash` (`docs/notes/outpost.md`, "Flashbang"): a bang dead ahead at 3 m goes from 0.96 for 5.3 s of white to 0.38 for 1.2 s. On the body (shop studio, menu backdrop) it is two smoked eyelid plates hung from a brow rail with a thin lit line on each and a motor at each temple (`opticsHead` variant `shutters`, `src/characters/implants.ts`); like every head part it does not show in first person. In co-op each player's own screen judges their own eyes, so a guest with it is protected there. Procurement and the lab both list it from `HARDWARE_ORDER`. Tests: `src/progression/hardware.test.ts`, `src/enemies/outpost/flash.test.ts`, and the Procurement purchase and lab test in `src/contracts/shop/shop.test.ts`.
  - **(C) Brain Chips** (`family: 'chip'`, 16 total in `src/contracts/chips.ts` + `headlamp.ts` + `sonar.ts` + `tag.ts` + `scramble.ts` + `chipsTactical.ts` + `chipsCombat.ts`). **Headlamp** (`headlamp`, 350 cr, wave 0, Vernier) is a toggleable wide headlight flood (`HEADLAMP_BEAM` in `src/contracts/headlamp.ts`: twin 45° half-cone SpotLights splayed ±24° horizontally with 0.85 penumbra, 52 m range, 1/d decay, created dark at boot for zero shader recompile) that starts on when fitted, lights up everything in front of you regardless of the weapon in hand, persists while holding another chip, and toggles on/off on key T with no cooldown; in co-op, `headlamp:tap` relays via `SharedImplants` to widen the teammate's `Watcher` brow spotlight (`FRIEND_HEADLAMP`). **Thermal** (`thermal`, 1,900 cr, wave 5, Vernier) is kept and redesigned as a toggleable "superior Sonar" reusing `src/vehicles/vision.ts` (`highlightEnemyVision` + `EnemyBracketPool` / `.gn-tag` brackets) with zero black-hot full-screen grade and the same red-alive / grey-dead ragdoll readout as Sonar (no save migration needed). Also includes Sonar (upgraded with 3-bucket dead-or-alive readout: **CYAN** standing, **RED** downed/ragdolled alive/rising, **GREY** dead corpses capped at 32), Focus, Gun Kata, **Tag** (15 s visor, 0.5 s crosshair lock ring, persistent through-wall HP/armour-plate/weak-spot telemetry, +50% kill credits, shared in co-op), **Scramble** (random unpredictable infantry/tank/aircraft hijacks with violet cranial halo + subtitle-only unhinged lines + `scramble:triggered` squad-radio hook), Decoy, Bloodhound, Cook Off, Dread, Strafing Run, Phase, Bulwark, Blink, and Uplink. Start with 2 slots, expand to 4 (`CHIP_SLOT_WARES`). Chips recharge faster by matching playstyle (e.g. Tag from headshots, Scramble from executions, Decoy from dashing past enemies).
- **Decoy and Bulwark in a fight (single player; `src/core/targets.ts`).** Both hang registries on `ctx` (`ctx.decoys`, `ctx.shields`), made by the chips. **Decoy:** a hologram (180 HP, `CHIPS.decoy.duration` = 10 s) is a `DecoyTarget`; `EnemyManager.updateEnemyAs` asks `ctx.decoys.pick(e.position)` for every enemy within 22 m and, if one answers, sets `focusTarget` for that enemy's whole turn: `w.player` and `w.ctx.player` are the hologram's stand-in, so perception, aim, movement, melee and gunfire all use it (line of sight via `Director.hasSight`, soldiers' senses and squad thinking through `focus()`, ground vehicles through `VehicleSystem.quarry`). Contact bumps (`touch`), suppression and flashbangs still use the real player, and a chasing enemy is never "stranded" (the path field is to the real player). Rounds that meet it (projectile sweep, `Combat.enemyRay`, enemy blasts, homing missiles) hurt it, not the player. It ends at 0 HP or time; `DecoyChip.spawnAt(pos, yaw, volatile, { owner, hp, duration })` is the one entry a co-op host uses for a guest's cast. With no line of sight a chaser follows the flow field (to the real player) until it sees the hologram; in co-op it paths to the hologram instead (`Targeting.steer`), its melee tests the hologram alone (`everyPlayer`) and soldiers who were aiming at a friend aim at it. **In co-op a guest's Decoy, Bulwark and Dread run on the host** (the host validates place and rate, clamps HP and time, owns the hologram or wall as that guest's; Dread is -55 morale within 26 m of the guest, 35% wider with Compliance 2pc), and every screen draws the hologram and wall the host says stand: `docs/notes/coop.md`, "Brain chips a guest casts that run on the host". **Bulwark:** `BulwarkChip` is a `ShotShield`; an enemy projectile, grenade or hitscan ray crossing a live wall from its front stops 0.12 m in front of the face (rockets and grenades go off there), the wall pays the round's damage (and the chip recharges 1 s per 40), and an enemy blast reaching the player through a wall is absorbed whole, no shove. The player's own fire passes. `BulwarkChip.placeAt(pos, yaw, hp, duration, owner)` is the co-op entry (one wall per owner). Tests: `src/enemies/decoy.test.ts`, `src/contracts/bulwarkFire.test.ts`; proof `tools/scripts/decoy-live.mjs`.
- **Concordat Relay 2pc is live on Sonar and Uplink:** `applyConcordatSonar` (`contracts/chipsTactical.ts`, re-read twice a second from `contracts/index.ts`) sets `Sonar.rangeScale` 1.35 (ring reach 85 m to 115 m on the Outpost map, same sweep time so it also moves faster) and `Sonar.cooldownCut` 2 s (8 to 6, the few-enemies 3 to 1; `SONAR.minCooldown` 1 s). The Uplink pulse radius is 24 m x 1.35 and teammates receive the sender's radius. In co-op the SLOWMO team slow-mo lasts the perk's Mk length (5 / 6.25 / 7.5 s plus 0.25 s): the clock asks `progression.perkSeconds`, and the host clamps any request to `SLOW.slowmo.cap` (7.75 s).
- **Maker sets and synergies** count the equipped streaks, hardware and brain chips together. Off-Label items have no maker. Two or three pieces from a maker earn set bonuses. The 13 named synergies have their own requirements in `synergies.ts`. The shop lists active synergies and previews compatible implant pairs before purchase.
- **Rearm & Caps:** 30 s base rearm (`CAPS.rearm`, trimmed by Mk II/III). Global caps stay hard: damage `6x`, fire rate `2x`, pellets `2x`, speed `3.5x`, exploding-bullet blasts `6/frame` (shared by Hellfire and Strafing Run), Cook Off staggered max 12/cast.
- **Rearm history:** before implants, Blood Thirst, Hellfire, Berserk and Chain Storm all re-armed on the first kill after they
  ended, which in a swarm meant always on. Blood Thirst's and Hellfire's windows now clear when they fire, and Berserk's and Chain
  Storm's combo rung moves on even while the perk runs.
- **Berserk, toned:** invulnerable, dual SMGs and bottomless as before; 2x damage (was 5x), 1.5x fire rate (3x), 1.4x speed (2x),
  no extra pellets (3x) (`STACK` in `data.ts`; `?implants=0` keeps the old numbers).
- **One capsule at a time:** a new capsule ends the one running, silently (`PerkRunner.grant`). Frost Nova is one-shot and ends nothing.
- **Bullet blasts:** at most 6 Hellfire bullet blasts a frame (`Combat.bulletBlast`). Past that a round hits as a plain one at
  Hellfire's 1.25x. The stake's exploding round is a projectile and is not counted.
- The HUD's combo ladder shows Berserk and Chain Storm only when fitted (`rungShown`, `ui/hud/combo.ts`).
- **Taking one off** (shop or lab) ends its effect silently; putting one on clears its kill window (`loadoutChanged`).
- **The look:** each implant/hardware unit maps to an anatomical mount on the contractor (`src/characters/implants.ts`: forearm, visor, shins, chest, back, spine, shoulder, boots) and is dressed on the baked contractor (`BodyStage` studio in Procurement) and first-person viewmodel (`wearOnViewmodel`).
- **Jump Jet** (now in Hardware, 1800, after wave 6; Endless Humans after wave 3): always on while fitted, `loadoutChanged` sets `player.jumpJet`. In place of the double jump, jump pressed again in the air, or held 0.22 s from a jump, burns a back-mounted jet (`jetForces` and `updateJet` in `player/Player.ts`, numbers `jet*` in `player/tuning.ts`): 3 s of fuel, climb at up to 7 m/s fading to hover over 1.6 s, extra air control to 10 m/s. Let go and it coasts. It refills 2 s after the last burn, full in 3 s; on the ground 0.5 s, full in 1.2 s. A wall run, climb, cling, dash, slam, mantle or vault takes over from it, and with jump still held it burns again once they end. The HUD's tach shows the tank beside the dash pips. Sound `flame_loop` at 1.3 (the Frame's jets at 0.55), `flame_ignite`, `flame_stop`; flames `fx.jet`. Co-op sends it as the `jet` pose, and friends draw the back flames. The part is a twin-cell pack on the chest bone, slotted so the core's spine shows; the studio turns him round for it (`back` view).
- **Procurement, Infirmary & Lab:** Procurement exposes dedicated **Streak Implants**, **Hardware**, and **Brain Chips** tabs (alongside Weapons, Mods, and Frame), with Maker Set pills, Mk II/III upgrade rows, Off-Label downside callouts, and `lockWave` keeping every unlock reachable by the break after wave 9 in Endless Humans. Outpost Defense's Infirmary (`contracts/defense/economy.ts`) and the Lab (`src/lab/implants.ts`) expose all 3 families and Mk tier upgrades.
- **Co-op replication:** `src/net/world/implants.ts` (`SharedImplants`, `REMOTE_CHIPS`, `REMOTE_IMPLANTS`, `IMPLANT_WIRE = { implant: 'fact' }`) replicates Tag (no-echo `shared=true`), Scramble outcomes/subtitles/halos, Decoy holograms, Bulwark shields, Blink warp bursts, and Uplink/Squad Leader team chip-charge pulses with host validation and 120 ms rate-limiting. `slowmo` and `focus` continue through host-authoritative `SlowBoard` (`src/net/world/slow.ts`, `clock.ts`) with the mandatory `"X used Y"` team notice.
- `?implants=0` (dev) keeps the old perk-ladder mode for A/B comparison: every perk earnable, the old Berserk, no caps and no rearm.
- Sandbox: `/?sandbox=implants&fit=hellfire,butcher&preview=skyfall&yaw=0.5`.
- **Scramble's kills are the caster's.** Everything a Scrambled unit does (its suicide, the squadmates it shoots, an allied tank's
  shells, a kamikaze) is damage source `scramble_*`, which the co-op credit table counts as the player's own (`PLAYER_MADE` in
  `net/world/credit.ts`). A guest's Scramble is a request: the guest draws the halo and line on its copy only, and sends
  `{ t: 'implant', kind: 'scramble' }`; the host checks the target (alive, hostile, not a scripted NPC, not a prisoner) and the
  outcome, then runs it on its own enemy under `creditAs(guest)` (`ScrambleChip.applyRemote`), so kills, pay and score go to the
  guest, and relays it for the others to draw. The host's own cast credits the host. Solo, every Scramble kill is the player's.
  Bosses take a heavy hit from the suicide outcomes (`bossHit`), never their end. At most 8 scrambles at once
  (`SCRAMBLE_MAX_ACTIVE`); enemy and vehicle uids are kept apart (a vehicle's key is minus its uid). Tags and scrambles are
  stepped every frame by `Contracts.update`, fitted or not, so a teammate's show on a screen without the chip.
- **Scramble moves and shoots like the rest of the game** (`contracts/scrambleWalk.ts`, `enemies/vehicles/`). Infantry: Scramble
  never writes a position. A Scrambled man has `scriptedNpc` set (his AI is off, `EnemyManager` still runs `updateMovement` on him),
  and Scramble writes his goal (`mode 'point'`, `moveTarget`, `pace`) from an A* route over the nav graph (the outpost's
  `RouteFinder`, or its own on the same graph), repathed every 0.9 s. So he goes round walls, stays on the floor, and runs the
  normal run animation. The flow-field escapes to the player are switched off for him (`probeAt`, `flowUntil`) and given back at
  the end. Berserk (10 s): walks the route to the nearest other enemy, stops 7 m off with a clear line (physics ray, no shooting
  through walls), side-steps and shoots (34 per 0.55 s); the player is never a target. Wild panic (6 s): runs to a new reachable
  spot 5 to 12 m off (route at most 2.5x the straight line) every 0.9 to 2 s, 1.3x speed. Grenade man runs the route to a mate.
  Bailed crew spawn on the nearest walkable spot and are berserk or panic men. Machines: `vehicle_allied` and `aircraft_allied` set
  `Vehicle.allied = { caster }` for 12 s (and `retarget()`, which drops the old aim). While set, `VehicleSystem.findGroundTarget`
  (`by: vehicle`) returns only enemy men and enemy machines in range with a clear line (armour first for a tank), never the
  player, a teammate or a squad ally, never another allied machine, a scripted man or a prisoner; the tank's cannon and roof gun,
  the gunship's gun and rockets and the door gunner's minigun all fire as `team: 'player'`, source `scramble_*`, with no blast
  push or self damage and no friendly-fire blast on the player's allies; the allied tank does not ram; a gunship ignores the
  player's own aircraft. Co-op: `VehicleSystem.update` runs an allied machine under `creditAs(caster)`, so its rays and direct
  hits are the guest's; a shell or rocket in flight is credited when it lands to the host (not yet carried with its owner).
  `aircraft_kamikaze` and `vehicle_bail` are as before. Tests: `contracts/scramble.test.ts`; proof `tools/scripts/scramble-proof.mjs`.
- **Voice Box** enlists the surrendered man the player questions (`prisoner:questioned`); it never listens to E itself, so tap
  to question and hold to capture work as before. While enlisted (18 s, at most 3) his own AI is off and nothing targets him
  (`scriptedNpc`, `nonHostile`, restored after). He follows the player (`stepRecruit`): in `flow` mode, the enemy nav's flow
  field to the player, with walk and run animation, whenever the player is over 8 m off (or over 10 m while he has a target), and
  plants (`point` mode, facing locked) inside 5 m. Every 0.3 s he looks for the nearest hostile man within 28 m with a clear
  world ray; he turns on him (under 0.35 rad), plays `shoot`, and fires one 24 damage round every 0.65 s under the
  `ally_recruit` source (credit as before). A shot only ever lands on that enemy, never the player. Past 14 m from the player he
  breaks off to catch up. His mode and facing are put back on release.
- **Hydraulic Arm fling**: the player's own melee hit (`MELEE_SRC`) calls `ctx.enemies.knockdown(enemy, dir, 18)`
  (`EnemyManager.knockdown` -> `DamageModel.knockFlat`), the real gore knockdown a Sparta kick uses: thrown along the strike at
  18 m/s (lighter men go further; a lift of 2.5 m/s or more), lies and rises as after a blast (about 5-7 s after a long slide).
  A man already down takes the push on his body. A corpse gets an 18 m/s impulse (`gore.damageCorpse`, force 18 x 85). Bosses and
  machines are not knocked (`profileOf` is null), nor a co-op guest's copy. The same call is behind `applyKnockdown`, so Blast Boots'
  dash, Second Heart, Kinetic Plating, Slide Spikes and the hurled limb knock men down for real.

## Public API

The contract is `ProgressionSystem` in `core/gameplay.ts`.

One meaning widened: `targeting` also stays set to `'orbital'` while the beam is being steered. The viewmodel polls it to hold the designator up and the HUD keeps its reticle.

Events out: `perk:start`, `perk:end`, `callin:ready`, `callin:used`, `combo:changed`, `score:gain`, `pickup:collected`. Events in: `enemy:killed`, `enemy:hit`, `enemy:severed`, `enemy:executed`, `wave:clear`, `player:slam`, `player:died`, `run:end`.

## Combat rules

**Clocks.** Perks, combo, windows, strike timelines and pickups run on `realDt`, as the first game's wall clock did. Ordnance and the Black Sun's pull run on `dt`. Stims run on `playerDt`. All of it stops with `update()`, so pause holds it.

**Thresholds** include Blood Thirst at 4 kills in 5 s, Hellfire at 7 in 10 s for a 7 s burst, Adrenaline at 3 melee kills in 3 s and SLOWMO at 3 headshots in 3 s. Airstrike needs combo 8, Warthog 12 and Berserk 15.

**Stacking.** Damage, fire rate, pellets and speed multiply across effects (`STACK`), with speed capped at 3.5x and, since implants, damage at 6x, fire rate at 2x (Berserk's akimbo SMG counted as 2x) and pellets at 2x (`CAPS` in `implants.ts`). Modifiers are rebuilt from the active list every frame, so nothing can go stale. Retrigger is per effect: `ignore` keeps the counter so the perk re-arms on the first kill after it ends (the first game's near-permanent Blood Thirst), `refresh` restarts it, `stack` adds and restarts (Adrenaline, to 3).

**Style perks changed from DESIGN section 9.** Pacing was the problem: a perfect bot fired five perks in 15 s of wave 1, and they crowded out the rewards at combo 20 and above.

| Perk | DESIGN | Now | Why |
|---|---|---|---|
| Butcher | 3 limbs in 2 s | 4 different bodies in 6 s, direct hits only | The first sever per victim during the streak heals 6 HP at Mk I. |
| Skyfall | 3 airborne kills in 4 s | 3 in 6 s, each after 0.35 s off the ground | A plain hop lasts 0.57 s. |
| Chain Reaction | 3 kills from one explosion | 4, and not under Hellfire | Rockets reach 3 in a swarm with no aiming, and Hellfire makes every round an explosion |
| Overdrive | 5 kills above 25 m/s | 3 in 10 s above 18 m/s | Count actual speed so movement equipment helps meet the threshold. |

With implants enabled, `STYLE_GATE` spaces starts 5 s apart. Each streak still has its own Mk rearm after it ends. Kills stay in their trigger window while the gate is shut. The legacy `?implants=0` mode keeps the 20 s spacing.

SLOWMO: hits on one head inside 0.35 s count once. At 10 rounds a second a burst is not three good shots.

**Assist kills.** Kills from `ASSIST_SOURCES` (the five strikes, the AA sentry, Chain Storm, Chain Reaction, drop pods) pay score and drops and keep the combo alive, but climb it at half rate and feed no perk window. Before this one Airstrike was worth up to 30 rungs, and a nuke's own bodies fired Berserk, Hellfire and Overdrive at once.

**Measured pacing**, real waves, real time, from the first kill. "Human" is a bot with 0.3 s reaction, aim error and eased turning. Still better than most people, and one run each.

| Bot | Perks in the first 15 s | Berserk | Best combo |
|---|---|---|---|
| Perfect aim, before | 5 | | |
| Perfect aim, now | 3 | 51 s | 17 |
| Human-like, now | 2 | 30 s | 16 |

**Geneva Suggestion.** `enemy:executed` pays `STYLE.geneva` on top of the kill, through the usual multipliers, and starts the `geneva` effect, which stacks to 5 and scales damage and fire rate per stack (`STACK.geneva*`). It has no grade and borrows `style_bonus` for its sound. See `docs/notes/contracts.md`.

**Grades.** One grade shows at a time, the highest in `GRADE_RANK`: Berserk, SLOWMO, Time Warp, Hellfire, Overdrive, Chain Storm, Blood Thirst, Butcher, Chain Reaction, Skyfall, Adrenaline. The capsules have no grade. SLOWMO outranks Hellfire on purpose: see Known limitations. Death sets the `death` grade, which nothing else did.

## Skillshots

Each enemy kill gets one primary name. The feed shows the total for that victim. Add the move bonus to the enemy's base value and any qualifying headshot, movement, range, status and multi-kill bonuses, then multiply by combo, speed and Overtime. Ordinary gun kills keep their base value. Executions still grant their separate once-per-scene reward.

| How the kill happened | Feed name | Move bonus |
|---|---|---:|
| Stomp a downed enemy's head | HEADSTOMP | +150 |
| Perform the stomp execution | CURB STOMP | +100 |
| A cornered soldier turns his pistol on himself | LAST RESORT | +250 |
| Scramble causes the sidearm outcome | OVERRIDE | +225 |
| Throw a grenade back by hand | RETURN TO SENDER | +150 |
| Hit the original thrower with the throwback | SIGNED FOR | +250 |
| Bat a grenade with a melee weapon | HOME RUN | +225 |
| Punt a grenade | FIELD GOAL | +250 |
| Kill the original thrower with the punt | PUNT RETURN | +350 |
| Shoot a resting grenade | SHORT FUSE | +125 |
| Shoot a grenade in flight | SKEET SHOOTER | +300 |
| Shoot a thrown-back grenade in flight | HOT POTATO | +400 |
| Shoot a batted grenade in flight | LINE DRIVE | +425 |
| Shoot a punted grenade in flight | DROP GOAL | +450 |
| Shoot down an incoming rocket | INTERCEPTOR | +350 |
| Knock an enemy into another enemy | HUMAN BOWLING | +200 |
| Punt a corpse into another enemy | DEAD WEIGHT | +250 |
| Shoot a launched enemy before landing | CLAY PIGEON | +175 |
| Land a headshot on that launched enemy | PULL! | +250 |
| Hit a head through cover | X-RAY VISION | +200 |
| Trigger a second barrel or fuel tank in a chain | DOMINO EFFECT | +200 |

A punt that kills the thrower and a bystander gives the thrower **PUNT RETURN** and the bystander **FIELD GOAL**. Shooting the same punt in flight earns **DROP GOAL** for each victim instead. A grenade interaction that kills nobody earns no kill bonus.

Use `damage.source` for moves with their own source and `damage.trick` when multiple actions share a source. Carry the latter on the projectile or blast and clear it on reuse. Co-op sends the key with the host's kill confirmation. The credited player applies their own multipliers. Physical head hits still drive damage reactions, while only eligible shots count as scoring headshots.

## Call-ins

Key enters targeting, gun holstered, off hand up. A fresh click confirms, RMB cancels and keeps the call-in, the same key cancels, sky aim plays `callin_denied` and stays in targeting. The Warthog pins on press and confirms on release, so dragging sets the heading.

The walkie and designator are the viewmodel's `Offhand`, driven by `progression.targeting`. An earlier `HeldDevice` here drew a second one on top, so it was removed.

**Overlays are projected.** `GroundRing` and `GroundStrip` are volumes drawn from the inside that rebuild world position from `render.depthTexture`, so the footprint is exact on ramps, crates and walls. A draped grid stood up into a cone over any post. Walls in the footprint get 30% strength.

| Strike | Timeline after the click | Notes |
|---|---|---|
| Airstrike | Radio 0, 24 bombs leave the Lancer 1.8 to 2.9, cue 3, Lancer over the mark 4.1, they land 5 to 6.1, the big one lands 7.7 | Finale radius 20, instakill, only throws the player. See "The bombing run" |
| Warthog | Cue 2, 50 shells 4 to 6.45, roar 6.5, jet overhead 6 | 60 m corridor, 1.2 m spacing. Each shell gets a clear line to its own impact, so an overhang cannot eat part of the run |
| Orbital | Pilot laser 0.9 s, beam 7.4 s, then it detonates | Steers at 34 m/s. **Wide** to 2.6 s: 420 damage a second in 6 m, sets people alight. **Drawing in** to 6.7 s: 6 m to 2.2 m, pink to red, up to 4,200 a second (a boss takes 840 at most), and from a quarter of the way whoever it kills is vaporized. **White** for the last 0.7 s. **Detonation**: everyone in 20 m is vaporized, through cover; bosses take 900; a building takes it as a 20 m bomb. The player is pushed, never hurt. RMB lets go: the beam parks, plays out and detonates there, and the gun comes back. `beamAt` in `orbital.ts` is the whole clock; the rumble is felt from 75 m and `orbital_focus` climbs for the 4.8 s it draws in |
| AC-130 | Inbound 0 to 9, on station to 129, gone by 141 | No mark: tap or hold the key. See below |
| Black Sun | Grows 1 s, pulls to 6.2, collapses, implodes at 6.75 | Dragged by the feet, walls hold them, crush within 3.5 m from T+2.6. Corpses orbit at 10 m. Implosion radius 28, bodies leave at about 55 m/s. Uses `finisher`, so the nuke keeps its own recipe |
| Nuke | Siren 6 s, missile for the last 2.8 s, flash, front from 38 to 105 m/s | Kills every enemy it reaches, bosses within a few frames despite their per-hit cap. Sky, ash, cloud and moonlight stay for 45 s, gone by 70 s |

**The bombing run** (2026-12-26, made honest 2026-12-30; `airstrike.ts`, `bomber.ts`, numbers in `AIRSTRIKE`). The old strike's 15
rockets out of an empty sky are a pass by the flyable Lancer. It comes in from ahead of the caller, 34 degrees off their line of
sight (`slant`), 110 m over the mark (it was 56, which the owner found far too low) or 40 m over the tallest roof on its way, belly
doors open, then sweeps its wings, lights its burners and climbs out.
- **Every bomb comes off the aircraft, at the aircraft's own speed (66 m/s), and falls the whole way.** No bomb may start anywhere
  else. Until 2026-12-30 one whose way was blocked started in the air over its own mark, and the rest left at 84 m/s and flew out
  ahead of the nose; the owner saw both. Where and when each bomb lands is still rolled when the strike is called. Its fall takes 3.2 s
  from any height, and `dragFor` finds the drag that puts it there, so the rhythm on the ground is always the same and every bomb
  drops back behind the aircraft. Aims past the edge of the map are drawn in toward the mark.
- **What is in the way is met.** A bomb goes off on the first thing it hits. One whose floor has a roof over it (`under`) breaks its
  way in instead (`src/weapons/bore.ts`, `ProjectileSpec.bore`): at each thing that can break it makes a hole (`WorldObjects.bore`),
  with a small blast, dust and falling ceiling, for up to 3 of them (the big bomb: 12), and goes off on the marked floor. Something
  its bombs cannot break (`WorldObjects.givesWayTo`), or thicker than 3 m, it goes off on.
- **The side it comes from.** If a tower would stop some of the bombs and the other side of the caller's view is clearer, it comes
  from there (`line`). With towers on both sides, the towers take the hits.
- **A solid roof cannot be marked** (`Targeting.roofed`): when what is over the mark and most of the ground 8 m round it cannot be
  broken, the ring goes out, the click is refused with a line in the feed, and the call-in is kept. Share of the floor this covers:
  Crucible 32 %, Open Mind 25 %, Chancery 24 %, Bank 22 %, Outpost 18 %, Desert 8 %, Kill House 2 %, Office, Holdfast and Retraining none.
- **The stick:** 24 bombs of the old rockets' damage (100, radius 6), aimed inside 14 m so no blast leaves the 20 m ring. They
  are real projectiles (`bomb`, with `drag`), and are drawn as a `howitzer` blast through `ExplosionSpec.look`, damage and sound as a rocket.
- **The big one:** a 5.5 m bomb on a drogue (`ordnance.ts` `BombFall`), 4.7 s in the air, the last thing out of the belly. The blast is unchanged; the picture adds
  `fx.heavyBlast` at 0.7 and a shorter screen flash. The aircraft and the fireball are built with the map.
- `tools/scripts/airstrike-clip.mjs` films it on any map; `airstrike.test.ts` checks that all of it comes off the aircraft and
  where and when it lands; `world/map/office/office-airstrike.test.ts` bombs the real Office and looks for the holes.


### Co-op: every call-in on every screen

Any player's call-in plays on every other screen through the same strike class, on a context that cannot hurt anything. The full
account (the table per call-in, the wire, the numbers) is in `docs/notes/coop.md`, "Call-ins on every screen". What a strike
needs to take part:

- **`StrikeOrder.seed`.** Everything a strike rolls that decides where something lands comes from `rngOf(order)` (`shared.ts`), not
  `Math.random()`: the airstrike's bombs, the Warthog's shells, the sentry's first facing. The manager draws a fresh seed for
  every call (`launch`), so alone nothing changes; in co-op the seed goes out with the order and every copy rolls the same.
- **`StrikeNet`** (`shared.ts`), for a strike that does things its order cannot say. The caller's own gets `tell(kind, numbers)`
  and says them as they happen; a copy is a `puppet`, does none of it by itself, and plays what it hears through
  `Strike.news(kind, numbers)`. Kinds are `link.ts` `NewsKind`. The Orbital Lance tells its aim, the gunship every round
  (`Battery.onRound`, played by `Battery.echo`), a helicopter its pose and triggers (`GunnerStrike.say` / `shadow`).
- **`mirrored: true`** on every blast a strike makes, so the caller's game does not also send it as a `boom` (the copy draws it).
- **`kit.cosmetic`** guards the few things a strike does past its context: a prompt for the player (the Frame's seat), a state
  written onto an enemy. `everyone(kit)` is the HUD for a banner that is every player's business (the nuke's countdown).
- **`Strike.where`**: where the thing a player would look at is. The co-op proof compares a caller's with its copies'.

`CallInManager` is the game's side of the line (`CallinLink`, `ctx.progression.callinLink`): `send` is set by co-op while there
are others to tell, `mirror` (`CallinMirror`) plays theirs, `callAt(id, point, heading, ai)` makes a call from a script.
A new call-in must be added to `CallinMirror.launch`, or the others will see nothing.

### The AA sentry and the Frame

**AA sentry** (`sentry`, key I, combo 20, cooldown 75 s, Outpost Defense 1,800; numbers in `SENTRY`). The Sentinels' old rung. Key,
then click a spot: a 4 m ring for 1.2 s, the pod falls from 120 m (from under any roof over the spot), lands for 120 in 4 m
(`drop_pod`), and the twin 20 mm rises out of its column in 1.4 s. On station 60 s, then it stows and blows its own mount. It
engages only what flies, out to 85 m with a clear line: the enemy's missiles first (a missile held in the sight 0.45 s bursts:
its `target` and `decoy` are cleared and anti-air bursts it on its next step), then the nearest `drone`, sticking to a target until
another is a fifth nearer. 3.2 rad/s slew, fires within 0.06 rad: 9 rounds a second from alternate barrels, 45 each through
`combat.fireRay` with `heavy` tracers, source `sentry`, an assist. A man on the ground is never its target; a round can still
hit one that stands in the line. The model is one rig built at load (`SentryRig`): octagonal column and skirt on four splayed
feet, a turning housing with an ammunition box either side, a cradle with the fire-control head, two barrels that kick.

**Distraint Frame** (`frame`, key K, combo 35, cooldown 180 s, Outpost Defense 4,000; numbers in `FRAME_DROP`). No mark. It lands
9 m ahead of the player (where the player stands if that spot has no 7 m of sky), on its jets in 2 s after a 1.6 s ring: 220 in
7 m, a slam and a crack. It stands empty (`Frame.stand`) with a marker; within 4.5 m, E boards it (`Frame.board(feet, yaw, 45)`).
The seat's timer runs, and at 0 the Frame puts the player out beside it (`seat.ts`) and is gone in smoke. Unboarded for 30 s, it
is taken back. Its kills are the Frame's own sources (`frame_*`), not assists, so they climb the combo at the full rate; nothing
hurts it while crewed (stage 5 of Foreclosure has not given it health yet). The body is the stage 3 stand-in of boxes.

Two traps, both fixed here, that any new blast or pull should know:

- **`combat.explode` on an exact floor point reaches nobody.** Its line-of-sight ray starts on the floor and stops there. Use `aboveFloor(p)` from `callins/shared.ts`.
- **Rapier drops impulses applied inside its query callback.** Use `BodyQuery`: collect, then push. Resting corpses have no body at all: `BodyQuery.wake` makes gore wake what its budget of 14 allows.

### Tactical Nuke

`callins/nukeBands.ts` holds the tuning and the integral of the pressure speed. The first 0.6 s run at 38 m/s.
The front then gains 48 m/s each second up to 105. Full white lasts roughly a quarter second. The flash ends at
0.39 s and the warm exposure pulse fades by 0.99 s. The radius-60 fireball starts at 15% scale. It and the wide cloud base grow back to
full size over 1.78 to 2.38 s. Front glare, dust and heat haze come back with them. The first white frames spread the
fireball upload, the first draw of the cloud and the opening of the individual body surfaces. Foreclosure keeps its own whiteout, hit stop, front and wreckage timing. `?nukebodies=0` restores
the earlier strike. PvP has a separate tactical nuke.

**Where it bursts.** Marked on a roof or an upper floor, the missile goes through everything that can move, break or come down
(`WorldObjects.comesApart`), holing each floor on its way, and bursts on the true ground under the mark (`trueGround` in `nuke.ts`). A roof that
never breaks counts as ground. A burst inside a building that comes apart gets no shelter from that building's walls (`sheltered`,
`gore/nukeRemains.ts`). Foreclosure's staged finale is as it was.

At first light, before `nukeSweep` can remove walls, sample the line from each enemy's centre to four metres above
the mark. The thresholds are 12, 32, 75 and 140 m on the Crucible. Multiply by the longest side of the map bounds
divided by 344, clamped to 0.2 through 1. The exposed inner band dies immediately. Everyone else dies at the front.
A wall moves A to B at the front and every other band to E. Bosses stay on the existing repeated damage path.
Pressure shakes the camera and shoves the player at 2.6 m/s, then launches them 1.39 s later at the original
velocity computed on contact. Foreclosure still launches at once. Drops roll and reserve their slots on the kill.
Visibility, collection and the expiry clock wait 2.2 s for A, 1.75 s for B and 1.32 s for C through E. Body effects are in the gore notes under “Nuclear blast”.

Only the caller deals damage. The mirror can start the flash from local poses. A guest's claim and the host's kill
carry the band, throw speed and standing choice as optional fields outside the positional hit tuple. The host also sends the number
of cuts before cosmetic dismemberment. Each side uses the same uid for variations. The kill feed and score remain
active while floating bonuses over the bodies are suppressed.

The nuke sets the whole chain moving at 46 to 20 m/s, falling off over 220 m. A living body already on physics
gets that velocity on each part. The front wakes loose objects 12 m ahead of it and records each rigid body it
pushes so a piece travelling with the slower front cannot take an impulse every frame.

Strike, overlay and aftermath shaders are compiled at load by unrendered stand-ins on layer 31. three's compile pass only walks visible objects, hence a layer and not `visible = false`. In the last measured run no custom shader compiled during a strike. Standard-material programs still appear on the first bodies of a run: at least some of those are gore's, which `docs/notes/fx.md` already flags.

## Aircraft: flown or sent in

The door gunner (J), the attack chopper (H) and the AC-130 (M) are each the player's to fly or an AI's
(`docs/proposals/air-support.md`, sections 1, 2, 4 and 5).

- **Tap** the key: the player takes the seat. **Hold** it `CALLIN_HOLD` (0.35 s, `input/bindings.ts`): it goes in with its crew
  on the guns, the player keeps the body and the gun stays drawn. `TapOrHold` in `shared.ts` decides, `CallInManager.readKeys` feeds it.
- **Nothing can be called from a seat.** `readKeys` returns while `seats.occupied`, so with three aircraft ready, send in the AIs first
  and tap the one to fly last.
- **Any way out of the seat with something left hands it to the crew:** E, the seat's clock, death. The crew fights on with the same
  `shoot` (helicopters) or the same `Battery` (gunship), and there is no way back in: the call-in is spent and nothing reboards a seat.
  Rounds spent (helicopters) or time up (gunship) sends it home instead.
- **How long:** helicopters until their rounds are gone, or `aiSeconds` from the call (door 90, chopper 120) so the one airframe is home
  before the cooldown (`aircraft.test.ts`). The gunship on its two minutes, ammunition unlimited, magazines only.
- **A seat the crew kept was never boarded,** so `GunnerSeat.leave` only undoes anything when `rig.seat` is itself. Without that, an AI
  aircraft ending would tear down the seat the player is sitting in on another one.
- **What anti-air shoots at:** every aircraft is an `Aircraft` (`shared.ts`). See "The enemy fights the aircraft" below.
- **The crews.** Helicopters (`GunnerStrike.aiFight`): the sight goes straight onto the man nearest the middle of the fight, the gun
  swings after it, and the trigger is pulled in bursts (`ai.burst`, `ai.rest`) while he is inside the arc. The chopper adds rockets on a
  knot of 3. Under AI the guns are heard from the aircraft and nothing shakes the player's view.

## The enemy fights the aircraft

Part 2 of `docs/proposals/air-support.md` (section 3). `AntiAir` (`callins/antiAir.ts`, numbers in `ANTI_AIR`) is owned by the
`CallInManager`, which hands it every running `Aircraft` each frame on the strike clock.

- **Who hunts.** Rocketeers (the swarm's and the Outpost's, both `rocketeer`), the Juggernaut and the Titan, within 330 m of an
  aircraft, never a prisoner. One at a time across the map: a new hunter is picked only with nobody hunting and the rest run out, 8 s
  after the first aircraft is up and 14 to 22 s after each hunt ends. The pick is random among everyone in reach; the target is the
  aircraft the player is in if it is in reach, or the nearest.
- **A boss pounded from the air** (`enemy:hit` from a source starting with an aircraft's `sources`: `door`, `chopper`, `ac130`) turns on
  that aircraft at once, outside the rest, as long as fewer than two are hunting; at most one missile per boss every 10 s after its last.
- **The lock** is 3.2 s (a boss's 2.4). The seat in that aircraft hears `aa_lock`, a pip whose gap closes from 0.42 s to 0.1 s, then
  `aa_launch`, a two-tone warble, as the missile leaves. From the ground neither is heard. No marker on screen. A hunter who dies, or an
  aircraft going down or gone home, ends the lock.
- **The missile** is anti-air's own, not a combat projectile: it leaves the man steeply up and leaning toward the aircraft, 16 m/s
  building to 60 m/s at 26 m/s², turning at 2.6 rad/s. It is drawn as a hot spark held to 9 px (`Ac130Rounds.flash`, a second instance of
  the gunship's renderer), with `airstrikeTrail` and its own thick smoke every 0.05 s so it reads from the gunship's sensor 200 m up. About
  4.5 s to the gunship, 1.5 to 2.5 s to a helicopter. It hits within 5 m, and bursts on its own after 11 s or when its aircraft is gone.
  Its bursts are a look and a sound only.
- **Flares** are noticed by the aircraft's `flares` count going down, so the seat, the pilot and the crew all throw them the same way.
  Each pop throws 6 decoys from 6 m under the aircraft (at the eye a flare is the whole screen), drawn unless the aircraft draws its
  own (the gunship's fans, `drawsFlares`). Every missile on that aircraft more than 14 m from it turns onto a decoy and bursts on it, or
  in mid-air when the decoy burns out. Closer than that, it is too late.
  - **The player** pops them with the jump key (Space) in the chopper and gunship seats: 3 each, no refill, `FLARE_LOCKOUT` (3 s) after
    each pop, shown as a reload on the panel's FLARES row (a fifth row on the gunship). The hint says so.
  - **The door gunner's pilot** throws his own 2 (`armour.pilot`); the key does nothing there. **Any crew** (after E, or sent in) throws
    its own too. Both throw at 55 to 95 m out but not before 0.6 s after launch, and 30% of the time late, at 6 to 12 m, which is inside
    the 14 m: the flares go and the missile hits anyway.
- **Hits.** `hit()`: door gunner 1, chopper 2, gunship 3, with a radio line and a shake in the seat. `shot()`: only the door gunner
  takes rounds (`armour.rounds` 24). Every 0.4 s each trooper, gunner, brute, warden or riot within 75 m of it rolls a landing round at
  12% falling to nothing at 75 m, and each sniper within 260 m at 6%; 45% of rolls put an enemy tracer up whether it lands or not. Nobody
  stops fighting the ground to do it: it is a roll, not their own fire. The chopper and gunship never take rounds. An enemy chopper's
  burst on the door gunner is a round too.
- **Shot down** (`down()`, which the Commander's MANPADS `shootDown` also calls): the seat empties at once (the player is back in the
  body), the guns and engines stop, `MAYDAY`, and a `Crash` (`crash.ts`) takes the airframe: fire trail, black smoke, the helicopters
  spinning up to 4.5 rad/s, the gunship nosing over and carried in toward its circle's middle so it lands on the map, falling at 11 and 9
  m/s². Where it meets `skyline.ground` (or after 14 s): a blast of 420 in 9 m (helicopter) or 900 in 16 m (gunship) as the player's team
  with `selfDamage 0`, `playerPush 0` and `worldObject` (no barrel goes off), the finisher fireball, a scorch, then the wreck burns 9 or 12 s
  and the strike ends. In the Office it hits the first solid thing in its way instead and breaks it (`docs/notes/world.md`, "Aircraft that
  come down"). Source `door_crash`, `chopper_crash`, `ac130_crash`. A mission's fixed flight is never hunted and takes no rounds.
- **Enemy choppers** see one friendly at a time (`VehicleTargets.setFriendly`). Anti-air hands them a stand-in that follows the
  helicopter the player is in, or else any helicopter still up, so two helicopters no longer clear each other. A burst on a crew-flown
  helicopter now comes off its time (`clock`), where it used to do nothing. The gunship is never their target.
- **Tests:** `aircraft.test.ts`, "Part 2". **Live:** `tools/scripts/airsupport-live.mjs` modes `missile`, `flares`, `crash`, `pilot`.
- **Rough:** a hunter does not visibly turn and aim up during the lock; the missile just leaves his chest. The door gunner's rounds are
  rolled, not real enemy fire. Missile bursts near a helicopter can fill the door gunner's view.

## The AC-130

Key M, combo 28, cooldown 180 s, ring 34 m. Radius 160, altitude 185, a 33 s lap, drawn at 1.8x. A fixed left-hand circle (a pylon
turn) over what the crosshair was on when the key went, or the player's feet over open sky. The centre never moves.
All of it runs on the strike clock except the rounds and the white phosphorus, which run on `dt`.

**The seat** (tap). The view cuts from a chase camera to the sensor ball under the nose at 5 s, on station at 9. The sight is
dead-locked on the ground (`lock` 1). The seat's clock is the time left on station.

| Key | Gun | Magazine, reload | Flight from 245 m | Round |
|---|---|---|---|---|
| 1 | 25 mm Gatling | 120 at 18 a second, 4 s | 1.3 s | 55 in 2.6 m. A stream |
| 2 (again: round) | 40 mm | 12, 0.32 s apart, 4.5 s | 1.9 s | **HE** 170 in 5 m on the first surface. **AP** through up to 3 roofs or walls of 1.6 m each (`pierce`: `passWall` on the per-wall rule, and never down through the ground), then 320 in 2.8 m. **Flak** goes off 2.5 m short of the first enemy or surface on its line (`fuze`): 60 in 2.5 m and 14 pellets of 75 in a 0.32 rad cone, 24 m reach, as player rays |
| 3 (again: round) | 105 mm | 2, 1.6 s apart, 7 s | 4.6 s on an arc, whistle | **HE** 620 in 12 m, 5 m up, drawn as an artillery shell landing since 2026-12-02 (a quick flash, a column of earth or grey dust by the floor it struck, a dust ring and a fast shock front: `docs/notes/fx.md`, "Blast waves and the 105"; damage and radius unchanged). **WP** 200 in 6 m, white streamers, and a cloud 8 m across for 14 s: anyone in it burns 5 s (`e.burning`, the Burner's fire). It never looks for the player |
| 4 | Glide bomb | 1 a sortie | about 5 s | The ramp opens 2.6 s (`metal_groan`), a clink (`casing_heavy`), it falls 1 s, then glides at 55 m/s turning onto the laser, which is the middle of the screen all the way down (`steerBomb`). Instakill in 28 m, 5 m up, the biggest blast after the nuke, shake felt on the ground out to 160 m |

Each magazine reloads on its own clock the moment it is empty, whichever gun is on the trigger, so the juggle is the game. RMB zooms
(x2.7). R cycles the view: **TV** (normal picture, enemy boxes), **WHITE HOT** and **BLACK HOT** (the `thermal` grade plus a CSS
filter on the canvas, `grayscale` and for black-hot `invert`, since a grade cannot invert; enemies glow white, so black in black-hot;
no boxes, and the panel turns dark on the white sky). `GunnerSeat.look` sets all of it and `leave` undoes it. E hands it to the crew.

**The crew** (hold, or after E) fires through the same `Battery`, so it waits on the same magazines:

| Gun | Target | Round |
|---|---|---|
| 25mm | Nearest with a clear line, the aim dragged at 11 m/s so the stream walks on | |
| 40mm | Thickest knot, a string of 6 across the line of fire | AP if there is anything over him within 30 m, flak on a knot of 3 or more (all on its middle), HE otherwise |
| 105mm | Thickest knot over 9 m from the player | HE and WP by turns, "WILLIE PETE, SHOT" |
| Bomb | Once, after 25 s on station, on a boss or a knot of 5 | The laser stays on him all the way down |

**Never harms the player.** Every blast is `selfDamage: 0, playerPush: 0`, and goes through `combat.explode` as a `worldObject`,
because that is the only way to stop a shell setting off a map barrel, and a barrel's own blast does hurt. The flag leaves the look and
sound to the caller, which is why each round has its own and no `ExplosionKind` was added. Flak pellets are player rays. WP only writes
`burning` on enemies.

**Keep the 49 degrees.** At 33 degrees a 4.2 m wall shadowed most of a 10 m room. A parabola's mean slope is its chord's, so curving the
rounds cannot fix a shallow orbit.

**Arming.** The ship flies outside both maps' invisible walls, so a round live from the muzzle bursts in mid-air on their outer faces.
`Battery.armRange` casts from the aim back up the path and returns how close to the aim the round goes live: just short of a low wall so
it strikes, just under anything over 8 m so a roof cannot eat the crew's fire (except AP, which is meant to meet it), and otherwise only
as far as the line was tested. It is measured from the start of each step.

**The laser** is drawn from 15% of the way down the beam: a line that starts at the seat's own eye clips the near plane into a streak
across the screen. From the seat it is a dot under the crosshair; from the ground, a red line from the ship.

### Building another aircraft

```ts
const frame = new Airframe(materials, scene, SPEC);   // AirframeSpec: build(), rotors, mounts, optional strobe and scale
frame.fly(position, forward, roll);                   // call each frame. Negative roll dips the left wing
frame.update(dt);                                     // spins rotors, blinks the strobe
frame.mount('door', out);                             // a named mount in world space
const path = new OrbitPath(plan);                     // pure function of time: path.at(t), path.heading(t), path.roll(t)
path.begin(center, arriveAtAngle);
const engines = new EngineSound(ctx, plan);           // start(fade), update(position, swell, dt, listener?), stop(fade)
soundPoint(source, listener, range, out);             // one-shots from beyond the distance model, returns the true distance
new Radio(ctx, 'CALLSIGN', color).say('LINE');        // call radio.update(dt) each frame
```

`RotorSpec.axis` is `'y'` for a main rotor and `'x'` for a tail rotor. The Door Gunner's circle is an `OrbitPlan`. `Airframe.root` must stay parented to the scene, because `mount` reads its transform directly.

## The gunner's seats

Keys H and J, no mark to choose. Door Gunner at combo 18, Attack Chopper at 22: past Berserk, because a seat takes the player out of the fight for up to a minute, and the chopper higher because it has a second weapon and a pilot who goes to the fight. Both credit at the strike rate through `ASSIST_SOURCES`.

| | Attack Chopper (Harrow) | Door Gunner (Packmule) |
|---|---|---|
| Time, cooldown | 60 s, 150 s | 45 s, 120 s |
| Flight | `Autopilot`: runs in, circles the thickest knot, reverses every 13 to 26 s | `OrbitPath`, left-hand, centre sliding after the fight |
| Guns | LMB 30mm, 320 rounds at 10 a second. RMB rockets, 38. Both at once | LMB 20 mm rotary cannon, 1000 rounds at 30 a second, 0.5 s spin-up, every other one a tracer. 60 damage a round. Every round bursts where it lands and goes on through 1.4 m of roof or wall: the one gun with both (`docs/notes/weapons.md`, "The door gun"). `?doorgun=old` is the M134: 1800 at 60 a second, 22 a round, neither |
| Zoom | Wheel, x2.5 | RMB, x1.8 |
| Arc | 112 degrees either side of the nose | 69 degrees either side of the door |
| Picture | `thermal` grade: cold grey, only fire keeps colour | The normal grade, hot tracers on the cold map |

**Packmule visuals.** `src/vehicles/doorGunModel.ts` builds the housing and rotating drum shared with the cabin and films.
The occupied seat adds `callins/doorGunEffects.ts` for the flash, drifting smoke, barrel glow and instrument display.
Heat is cosmetic. The SPIN meter beside the ammunition shows the actual spin-up. The camera kicks hardest on the first
shot, settles into a lighter shake during a burst and scales down while zoomed. Leaving the seat restores the shared
materials and releases the close-up effects.

**The flight.** Tap, 3 s watching it fly in from a chase camera, cut to the seat, fight, cut back. E hands it to the crew (see "Aircraft: flown or sent in"); once the rounds or `aiSeconds` are gone it leaves over the next 10 s. `GunnerStrike` outlives the seat, so `seat.leave` hands control back at once and the strike carries on until the aircraft has gone. `leave` is the one way out and undoes everything, so every exit is safe: rounds, time, E, death, a new run.

**The body** is parked by `player.park`, on the nearest honest floor if the player was in the air or on a hazard. Nothing can touch it. Enemies keep coming and claw at the wire shell, which is also what the `YOU` tag finds from the air. The player gets 2.5 s of grace on return, because that crowd is still standing there.

**The aim** is yaw and pitch in the world, read from `input.frameLook`. `lock` takes out most of the aircraft's own motion from the line of sight, so the reticle stays on a spot on the ground with the mouse still. Eye and gun both turn about the mount, so the gun holds its place on screen. The horizon takes a share of the bank from the aircraft's up vector, which is why a bank tips the view when looking ahead and pitches it when looking out of a door.

**Guns are world objects,** not viewmodels: they are seen from the ground too, and a tracer leaves the real muzzle. The aircraft flies over the top of the light volume, so they use `materials.nearby`, which has a little emissive. Without it the M134 was a black hole in the picture.

Traps found the hard way:

- **Anything flying needs `Skyline`.** A ray down and one ahead let the Harrow fly 22 m into the Crucible. The height grid is widened by a rotor's reach, and the Harrow reads it along its path and the Packmule around its whole circle, so a lap stays level. Measured clearance is now 18 m and 14 m at worst.
- **The strike runs before `CameraRig`.** A muzzle flash inside 3 m reads the camera's matrix, which was a frame old on a moving aircraft and put the flash metres off the barrel. `seat.update` ends with `camera.syncSeat()`.
- **Blasts near the body are not near the player.** `Combat.blast` shook and flashed the gunner's screen for every shell landing by the parked body, and every kill there splashed lens blood and paid POINT BLANK. `player.parked` now turns all of that off.
- **`clearance` on the Kill House is 5.** The Skyline reads the top of the invisible walls, 26 m, and at any more the pilot climbs to clear them every time he nears the edge.

### Adding a seat

Extend `GunnerStrike` with `fly`, `shoot` and `spent`. Give it a `HeliPlan` and a `Ride`, add a key, and add its source prefix to `ASSIST_SOURCES`. Air-to-air from DESIGN section 17 goes in `GunnerStrike.scan`: while an enemy chopper is up, write it into `fight`.

## Stims

`stims.ts`, numbers in `STIM` (`data.ts`). Health pickups are stims now, in every mode: the `health` pickup kind keeps its id (campaign
drops, the minimap, `pickup_health`) and its look, but collecting one puts a stim in the kit instead of healing. The kit holds 5, and a
run starts with 1. A full kit leaves the pickup lying there (`Pickups.wants`), the way a health pack used to wait at full health, and
kill drops roll a stim far less often while the kit is full. Mega Health is unchanged: a rare map prize that heals 100 past max at
once, and the Commander's bait. It stays because it is a different decision (go out and get it now) from a stim (spend one when you
choose), and the bait trap needs something worth walking into a crossfire for.

The stim key (`stim`, Q by default) injects one: heal 30 (a health pack gave 25; a little more for the second it costs). The injection
is 1 s on the player's clock. `weapons.occupy(1)` stops and blocks fire, aim, reload, melee, grenades and switching, and a cooking
grenade is thrown. `holdSpeed` (the heavy guns' clamp) holds ground speed to 45% of run speed. The heal lands at 0.5 s, when the needle
goes in. Damage does not cancel it; dying does. Refused with `ui_error` and a feed line at full health or with none left. Ignored while
an injection runs, for 0.35 s after one, while seated or while aiming a call-in, so a double press does not spend two.
`stim:inject` starts the off hand's animation (`docs/notes/viewmodels.md`). Sounds: `stim_click` on the press, `stim_hiss` at the heal.

`progression.stims` is the `StimKit` contract: `count`, `max`, `injecting` (0..1 or -1), `give(n)`, `spend()`. **`spend()` is the hook
for reviving an ally** (Outpost Defense piece 2): it takes one stim and does nothing else, returning false when there is none. The
caller plays its own animation and sound. Nothing calls it yet. Test: `stims.test.ts`.

## Pickups

**Co-op:** the drop pods (supply pods and weapon caches) are shared: the host calls one, every screen flies it, each player shops
or takes their own share (`docs/notes/coop.md`, "The shared world"). Everything else in this section stays each player's own.

Drops 30% per kill, weighted toward what the player lacks, capped at 24, expire in 28 s. Map items: 3 Mega Health and 3 Heavy Armor on `world.pickupSpots` by a stride that lands on the Kill House deck corners, respawning at 45 s and 35 s. A map can also hide items (`MapSpec.stashes`): there once a run, no beam, no minimap dot. Ambient supply every 10 s. Capsules first at 25 s, then every 32 to 48 s, from a shuffled bag of all ten, 30 s life, at least 35 m away, with a `hud.marker`. Pods every second wave clear, with the unlock order in `CACHE_ORDER`, then full resupply once the arsenal is complete. A weapon's family members (`docs/notes/weapons.md`) come with it and are not in `CACHE_ORDER`: the Harrow, the Thresher and the Quiver are there from the start with the SMG, the shotgun and the rocket, the Rivet arrives in the Judge's cache, and the Piledriver in the cache that brings the Trommel, which `CACHE_ORDER` still calls `buzzsaw`. Key 4 starts with the Sabot. The explosive autocannon is its upgrade and is earned: it is second in `CACHE_ORDER` (Judge, Autocannon, Lance, Buzzsaw, Kiln, Stakegun), so the wave 4 pod brings it and everything after it comes one pod later than before. It was a starting weapon, so it comes early rather than last. `?slot4=old` takes it out of the list and makes it a starting weapon again. `weapons.give` and `setLoadout` do that themselves, so a mission that hands out the SMG hands out the Harrow.

## Tuning knobs

| Want | Change |
|---|---|
| Thresholds | `WINDOWS`, `COMBO_PERKS`, `CALLINS[id].combo`, `CHAIN_REACTION_KILLS`, `OVERDRIVE_MIN_SPEED` |
| Style perk rate | `STYLE_GATE` |
| How far strikes lift the combo | `ASSIST_COMBO_EVERY`, `ASSIST_SOURCES` |
| Which grade wins | `GRADE_RANK` |
| Screen punch per perk | `MINOR`, `MAJOR`, `HUGE` and the `moment` per effect |
| Strikes | `AIRSTRIKE`, `WARTHOG`, `ORBITAL`, `BLACK_SUN`, `NUKE`. The gunship is `AC130` in `callins/ac130Data.ts` |
| The helicopters | `ATTACK` and `DOOR` in `callins/heliData.ts`. Aim hold is `seat.lock`, the thermal picture is `thermal` in `render/post/grades.ts` |
| Score | `SCORE`, `STYLE`, `MULTI_KILLS`. Speed tiers follow the 12.5 run speed |
| Pickups | `PICKUP`, `CAPSULE`, `DROP_POD`, `MEGA`, `REGEN`, `FROST` |

## Verified

`/?sandbox=progression`: 116 of 116, on a simulated clock. Everything below is the real game with real enemies, zero console errors in every run. Scripted runs used a stepped clock, so load cannot change what is on screen.

| Thing | Result |
|---|---|
| All five call-ins, Crucible road, 18 enemies each | Key, cancel keeps the call-in, sky click rejected, click confirms, cooldown runs. Airstrike, Orbital (steered) and Nuke credited 18 of 18, Black Sun 17 or 18. Warthog 5 of 18: the pack crossed the corridor before the shells |
| Kill House | Orbital, Black Sun, Airstrike and Nuke killed 6, 10, 9 and 10 of 10 at 16 m. Warthog not run there |
| Black Sun | Corpses gathered at the hole, thrown from about 10 m to 35 m in 0.8 s |
| Nuke | The pack died about 88 m out and came to rest at 104 m on average, leaving at up to 28 m/s. Sky, cloud and burnt moonlight still up at T+25 |
| All ten powerups | Quad 4x and ends, Haste 1.5x, Vampire +12, Ricochet 3, Shock arced to a second brute, Ghost sends enemies to `lost` past 15 m, Magnet pulled an item in from 26 m, Regen, Frost froze 6 of 6 and the shot one shattered, Time Warp 0.25 then 1 |
| Pickups | Mega 100 to 200 then decays, Heavy Armor +100, Health +25 and left alone at full health. Drops 13 in 40 kills, all on the floor. (Before stims: a health pickup is now one stim) |
| Stims (Test Range, 2026-11-14) | Refused at full health. 28 to 58 at 0.50 s, one stim spent. Fire held through the second: 0 rounds, then 4 in the 0.3 s after |
| Caches | Wave 2 and wave 4 clears each sent a pod. `weapons.give` unlocked Judge then Lance (before the autocannon went second in the list) |
| Perks | Sentinels (since removed) killed 10 of 10, Chain Storm 10 of 12 by arc, Chain Reaction 9 of 10 by blast, Butcher severed, Skyfall slam, Overdrive follows speed, Adrenaline 1.45x at 3 stacks |
| Reset | Nuke sky, four strikes, ten effects, a pod and a capsule, then death, then a new run: every modifier neutral, time scale 1, grade neutral, moon restored, no extra scene objects, and nothing landed in the next 9 s |
| High score | 7725 in localStorage, read back after a reload. Now one per contract: see `docs/notes/contracts.md`. `op2_highscore` is The Crucible's |
| Air support part 1, Kill House, Retina (`tools/scripts/airsupport-live.mjs`, 2026-11-14) | `views`: TV, white-hot, black-hot, the filter cleared on return to TV. `rounds`: HE, AP and flak from the seat. `wp`: cloud up, 3 enemies burning, player untouched. `bomb`: ramp, guiding, blast on the crosshair, 3 kills (men under the Kill House decks are behind cover, as for any blast). `ai`: J and M held, player kept the gun; 21 door gun kills, the gunship crew switched to WP. `handover`: H tapped, E, the Harrow killed 16 more with the player on the ground; a second H was refused on cooldown. No aircraft round reached `takeDamage` in any run |
| AC-130, Kill House, real AI, stationary player, 6 extra enemies every 12 s (`tools/scripts/ac130-live.mjs`, `AC_MODE=full`). Before the air support update: the siege had phases and Hellfires, and that script still calls it through the old mark | 75 kills: 25mm 34, 40mm 24, 105mm 9, Hellfire 8. Wall hits: 25mm 52 of 653, 40mm 8 of 82, Hellfire 0 of 7, 105mm 5 of 11. All 37 radio lines in order. Airframe hidden at the end, cooldown still running |
| AC-130 never harms (`AC_MODE=safe`, Range) | Mortal player, husks only, in the box for 145 s: 106 kills, health 100 to 100, nothing from the ship reached `takeDamage`, all 13 pushes were husk melee. Run before the 105 bubble went from 14 m to 9 m, which does not touch the blast spec |
| AC-130 on the Crucible (`AC_MODE=roof`) | Under a 4 m Transit roof, final build: 96 kills in 100 s, with rounds arriving inside it. Scrapyard: 96 kills. The ship set off no barrels in either run, while Sentinels (since removed) set off 3 nearby in an earlier one |
| AC-130 reset (`AC_MODE=reset`) | New run with six rounds in the air: airframe and rounds gone on the reset frame, no explosion or radio line in the next 12 s, cooldown 0, no strike left |
| AC-130 frame cost | All of progression during the siege: median 0.1 ms, p99 0.9 ms, worst 3 ms |
| Seats, full flights (`tools/scripts/seat-live.mjs`, a bot holding the sight on enemies) | Door Gunner, Kill House: 1800 rounds, WINCHESTER, control back, 16 kills. Attack Chopper, Crucible: 37 kills, combo to 19. Both maps and the Range, no console errors |
| Seat flying | Harrow on the Crucible: 56 m from the fight on average, bank to 27 degrees, clearance at worst 18 m. Packmule: 44 m, 17 degrees, 14 m |
| Seat safety (`SEAT_MODE=safe`) | Mortal player, husks on the body, every round fired: no damage event, health 100, then 18 m walked and 22 rounds fired on the real gun. Any later hit logs as `parked=false grace=0` |
| Seat exits (`SEAT_MODE=exits`), final build | E, death, new run and quit to menu all leave the body free, the panel gone and the gun drawn. Pause froze the clock and the seat carried on after resume |
| Seat frame cost, Crucible, Retina | Strike 0.2 ms, panel 0.07 ms, the x-ray pass 0.6 ms. Whole frame 7.6 ms CPU, not firing. Held fire measured 24.6 ms at 30 fps, against 12.9 on foot with nothing happening: that is explosions and ragdolls, and it is not a like-for-like comparison. Kill House, firing the M134: 16.7 ms frames at the median, 33 at p95 |

## Known limitations

- **The Hellfire grade is too strong for this map, and only the render owner can fix it.** `gain [1.34, 0.86, 0.46]` multiplies a world lit cyan, which has no red to lift, so lit floors go teal and pale areas tan. That is the wash from `playtest-t15.png`. Ranking SLOWMO above it fixes the pair, but Hellfire alone still looks like that. Suggested: pull `gain` toward neutral and use `isolate` to keep orange, as Berserk does. Blood Thirst turns blue into pink for its whole 10 s in the same way, milder.
- **The HUD hint during steering** is the one in `CALLINS.orbital`, which covers both stages.
- **Air-to-air from `DESIGN.md` section 17 is not built,** because no enemy chopper exists to fight. See "Adding a seat". Anti-air is part 2 of `docs/proposals/air-support.md`; only the hooks are here.
- **Only one friendly aircraft is visible to the enemy chopper** (`setFriendly` has one slot), and a crew-flown helicopter ignores its hits.
- **`tools/scripts/ac130-live.mjs` still calls the gunship through a mark,** which it no longer has.
- **Nobody has flown a seat with hands.** Aim hold, sensitivity at zoom, pacing and how the bail key sits are all unjudged. The kill counts are a bot that cannot miss by aiming, and they say little about a person.
- **Neither helicopter has a sound of its own.** Rotors are `drone_rotor_loop` pitched down, the door gun plays the Trommel's loops (the `minigun_*` ids, rewritten for a 20 mm gun and turned to its 30 rounds a second), the cannon is the autocannon pitched up. None of it has been listened to.
- **Rounds aimed outward over a near wall still burst on the invisible containment.** The -0.36 rad pitch stop covers the map itself. Nothing tells a ray an invisible wall from a real one, and the fix is a flag from the world owner.
- **The sonar key still works in a seat.** It pings from the parked body and does nothing useful. One test of `player.parked` in `contracts/sonar.ts` would stop it.
- **The parked body still collects pickups** that land on it.
- **The nuke ring shows 90 m,** but the front reaches the whole map. There is no truthful ring for that.
- **Only 14 ragdolls simulate at once,** so a big pile feeds the Black Sun a few bodies at a time. Corpses past the budget stay down.
- **A swarm siege can carry the combo a long way by itself.** The half rate is the same as every strike, but it was built for strikes that last seconds. On the Crucible, with extra spawns and Sentinels and Chain Storm also running, a player who never fired reached combo 70 and earned Black Sun and the nuke. If that feels cheap, the place to change it is `ASSIST_COMBO_EVERY` or a rate for this source.
- **Gunship splash can still execute a prisoner,** which pays Geneva Suggestion: 4 to 8 grants a run with nobody else shooting. The crew only avoids aiming at them. `onExecuted` in `index.ts` has no `ASSIST_SOURCES` test, and one would close it.
- **Gunship hits tick the player's hit marker** for the whole two minutes, because `Combat.blast` and `audio/reactions.ts` do that for every player-team source. Harmless for a 3 s strike. Over a siege it may blur the player's own hit feedback.
- **The targeting HUD says DANGER CLOSE and turns the ring red** when the player stands in the box, though the ship cannot hurt them. On the Kill House that is nearly always. `Targeting.drawPreview` and `dangerClose` exclude the nuke the same way, a one-line change each.
- **The gunship has no sound of its own.** The engines are `drone_rotor_loop` at two low pitches, the 25mm is `enemy_minigun_loop` pitched down, and the rest are existing ids. A real turboprop drone and gun reports need recipes in `src/audio`.
- **Nobody has played this with hands.** Every result is a script or a bot, and nothing here has been listened to. The pacing numbers are one run each. Frame time on the first strike of a run was not measured.
- **Skyfall and the speed tiers depend on `player.grounded` and `player.speed`** as the player system reports them. `wallRunning` counts as airborne for Skyfall.
