# Handoff: where things stand (2026-11-19)

Written when development moved from the owner's 8 GB M1 Mac to a remote machine. Rules and how to work: `CLAUDE.md` at the repo root.
Update this file when the state below changes.

## Live vs local

- **Butter (branch `butter`): LIVE as 34fce9d24 (2026-12-31), and it made the owner's Mac freeze whenever he shot someone** (reading depth back from the graphics card). The
  first fix (fe18eb389, live) took that out: 138 freezes a minute became 21, where the older builds had 0 to 5. The rest was break-up kits prepared between waves for all
  49 loaded soldier types (2.9 s of work, about 30 freezes, the worst 250 ms) and a background shader queue. Both are out on `butter`, NOT pushed. `docs/notes/render.md`,
  "What is not drawn". **Still open:** a round that hits costs a frame of 10 to 25 ms on the Linux machine in every build since gore 13, most of it `fitFlesh`
  (`tools/scripts/hit-cost.mjs`, `COST_PROFILE=1`). What it was: fewer draws of loose pieces, no freeze when a lamp is shot out, chests that open
  only where the damage is, skulls that break where the round went in, room shadows in the Office. `docs/notes/render.md`, "What is not drawn"; `docs/notes/gore.md`,
  "Torso breaks". Not measured on the owner's Mac, co-op not run. **Found and left for the owner:** the special behaviours of seven Sump enemies
  (`src/campaign/sump/enemies/`: spitter, bloater, butcher, hound, howler, lurker, haywire clone) are written and tested but nothing loads them. About 130 old gore
  switches (`Gore4` to `Gore14`, `DevFlags`) still carry the code from before each update.
- **The satchel's charges (2026-12-31): pushed on the 31st, not yet played by the owner.** Satchels are counted again and are light on
  buildings; six mods turn the pack into a demolition charge, a mine, a claymore, a shaped charge, an anti-tank mine or an IED rung by flip phone.
  `docs/notes/weapons.md`, "The satchel's charges".
- **Gore 13, solid flesh (2026-12-30): pushed on the 30th; the owner has approved the look ("this is beautiful") from films.** Skin, fat, muscle and clothes have real
  thickness, no black round wounds, heavy flaps hang and swing, a chest is destroyed in stages, scalps peel past the break. Single player.
  **Open: phase two, co-op.** The co-op proofs have not been run on it. `docs/notes/gore13/README.md`.
- **Gore 14, blood with a body (2026-12-30): pushed on the 30th at the owner's word, seen by the owner in films, not yet played.** Heavy 3D globs burst and spill out of opened
  chests, heads, limbs and cuts, big holes pour in streams and pool, two sliders in Settings (Gore) set how much, and the big floor stains wait for the blood that makes them. Single player checked, co-op not run. `docs/notes/gore14.md`.
- **The Commander, version 2 (2026-12-27): pushed on the 27th, not yet played by the owner.** Endless
  Humans rounds 1 to 10. New words in his own recorded voice, one line and a short overheard order between rounds; red smoke thrown by a man, a sapper
  squad that sets every trap and pays when you defuse one, a man with a jammer box, cloaked ambushers, a door ambush on the Office, suicide runners, whole-radio
  silence, and the green exosuit from mission 1 on round 10. Claymores, trip cables, foil, dead men's switches, playing dead and false calls are gone.
  Spec `docs/proposals/commander-2.md`, as built `docs/notes/commander.md`. Open: his mid-fight orders are in his old words, two orders are the agent's own.

- **Sniper teams and the Warden's ladder (2026-12-27): pushed on the 27th, not yet played by the owner.** Snipers come in twos with a Spotter as
  bodyguard, take the high windows (the Office's tower), glint, and show no beam until half a second before the shot while the Spotter lives. Two new
  snipers replace the rag suit everywhere, and the campaign and The Crucible have the pairs too (only the Elites' sniper is still alone). The Warden shields the gunner first, then the medic, then the lead. The 29 new lines are
  voiced in all four trooper voices (116 clips). `docs/notes/troop-variants.md`, "Sniper teams".
- **The Office works like the Kill House (2026-12-27): pushed on the 27th, not yet played by the owner.** Mortar teams work there
  (only on players in the open), Item 9 comes at last, the swordsmen and the Provost walk in from the far side and can climb to any floor, and
  soldiers now come up to the roof and the tower. `docs/notes/commander.md`, "The mortar on the Office"; `docs/notes/overtime.md`, "Getting about on
  the Office". Not run in co-op.
- **Five jobs pushed together (2026-12-27, second batch), none played by the owner in this form:** the readable parry on the two swordsmen
  (`docs/notes/duelists.md`), the Harrow kits' second pass (`docs/notes/weapons.md`), the shop pod kiosk, the Desert Raid overhaul of the 22nd
  (`docs/campaign/desert-raid-3.md`) and the performance fixes of the 22nd (mission lights that are never hidden, settled rubble drawn together:
  `docs/notes/render.md`, `docs/notes/world.md`). A framed building (the Office) keeps its own shared meshes and is left out of the rubble pages.

- **Soldier AI 2 (2026-12-27): pushed on the 27th, on alone and in co-op, not yet played by the owner.** Human soldiers fight from cover and
  remember what failed, squads work in pairs from round 5, men haul up, slap and talk round friends who are losing their nerve, a rifleman takes up a
  dead machine gunner's gun, the last few of a wave stand or charge instead of hiding, a spotter drone finds you instead of Command, and sixteen
  tables on the Office can be thrown over. 1,758 new voice clips. `docs/notes/soldier-ai.md`. In co-op the host's
  `?squads=alone` turns it off, to look for a fault (`livelySquads`, `src/core/coop.ts`).
- **Four jobs pushed together (2026-12-27), none played by the owner yet:** the new troops (next entry), the falls and the last seconds
  (`docs/notes/gore.md`; single player only, like the rest of the in-between), the map icons (`docs/notes/ui.md`) and the short, heavy-fire-only
  suppression (`docs/notes/outpost.md`). Fitted to each other on the way: one man with one of the new submachine guns does not blur the player
  (`SMG_PRESS`), and a casualty who is out of the fight is not a red dot on the minimap.
- **New regular troops, medics, team leads, the Warden (2026-12-27): pushed on the 27th.** Fifteen subtypes of the
  four ordinary men, from round 1 to round 8 and all through Overtime; a Combat Medic and a visible team lead in every squad; patches,
  bandages and tied stumps that stay on; the Warden is a shield technician who throws bubbles on his squad and is no longer a medic; an Ultra
  Heavy Grenadier in a bomb suit. `docs/notes/troop-variants.md`. Not yet played by the owner: every number is a first guess from bots.

- **The Office overhaul (2026-12-26): pushed on the 26th.** The Office has a new look, by night and by day (a golden sun, turned down on
  2026-12-26 because it blinded), new signs, trees, parked cars and rain. Walls, doors, furniture and cars take damage by what they are
  made of, and the building really comes apart: floors, columns, the car park and the tower stand on what holds them up and fall
  when it goes. Only big bore guns and real explosives break it; small guns, shotguns, grenades and the grenade launcher never do. Satchels are
  the tool for bringing it down, and a set of them goes off all at once. Aircraft that crash on it smash what they land on. "Reset destruction"
  in the pause menu puts it back. The Distraint Frame's new weapons are fitted in: a Heavy Missile wrecks a section, it does not flatten the place.
  `docs/notes/world.md`, "The Office comes apart". **Not in co-op yet:** the building breaks only on the host's screen, and a guest's blasts do
  nothing to it there; what has to be sent is in that note under "Co-op: not wired yet". Known leftovers: the minimap and the baked light do
  not change when walls go; broken concrete lying about cannot be stood on (piles and steel can); the building is close to its limits
  for triangles and lights, so new dressing must first save some. On other maps the Heavy Missile's damage name (`wireBomb`) is on no list in
  `destructionMaterials.ts`, so it counts as a small gun against their walls; that was so before and is not fixed.

- **The Office's tower (2026-12-27): live since `64a4c39e8`, not yet played by the owner.** The skyscraper over the Office is a real building of
  eleven floors with stairs, a lift shaft and a way up the outside; both lifts are out of service behind tape, with a hatch out of the car; steel doors dent and tear,
  the front doors are toughened glass; drainpipes on the office and the car park; the tower breaks floor by floor and falls as storeys of its own pieces.
  `docs/notes/world.md`, "The Office's tower" and "What a door is made of". Also in the player: wall runs go round columns that stand out of a wall
  (`docs/notes/player.md`, "Ribs"), on every map. Known limits: like the rest of the building the tower breaks only on the host's screen in co-op; a late joiner sees
  holes in doors but not dents; frame cost on a Mac has not been measured.

- **Parkour overhaul (2026-12-26): live since `7c34b6bfe`;** the owner played it first ("It's perfect"). Climbs start only on real walls,
  heads go round lips, wall runs dodge trim and cross doorways and corners, a tap of the slide key on landing rolls, posts are
  climbed over and perched on, hands and boots stay on the real wall. `docs/notes/player.md`, "The parkour overhaul". Every number
  is a first guess from bots. Not in it, by the owner's order: mag boots and the other movement implants, which are to be things
  you feel and not stat boosts (a job of its own). The roll, the perch and the corner use the game's own sounds, re-pitched.

- **Quiver mods 2 (branch `feat/quiver-mods-2`, 2026-12-22): on `dev` and live, not yet played by the owner.** Seventeen new mods, an
  ending of its own for every warhead on a right click, the SAM as the jumbo of each. `docs/notes/weapons.md`, "The Quiver's second
  batch". Nobody has played it: every number is a first guess. All its sounds are the game's own, re-pitched.

- **Squad chatter 2 (branch `chatter-2`, 2026-12-02): push-ready, NOT merged into `dev` and NOT pushed.** Soldiers who talk to
  each other (rescues, helmet checks, own goals, "Where is he?"), notice the player's gear and tricks, react to call-ins, hazards
  and prisoners, brief each wave, make small talk, with four voices of one personality each (t2 Veteran, t3 Stickler, t4 Rookie,
  t5 Wiseguy) and every line voiced in them: 23,088 clips, 244.6 MB in `public/audio/chatter/`; the owner's seven pain grunts
  for soldiers, and any damaging hit cutting a talking man's line. `docs/notes/chatter.md` ("The four voices"),
  `docs/notes/voices.md` ("Squad chatter 2"), plan `docs/proposals/squad-chatter-2.md`. Open: the t2/t3 clips of the old rows
  are ElevenLabs-made and everything newer Breeze-made (same loudness, slightly different grain); nobody has listened to the new
  clips yet; the ten prisoner rows with a place are text only (owner's decision); small talk is rare in Endless Humans by design;
  the Phase cloak does not hide the player from human soldiers (an older bug, not from this branch).
- **Gore overhaul 2 (branch `gore-overhaul`, 2026-12-02), pushed with the other open threads on 2026-12-02.** Made from `origin/dev` 3897ab36; every stage of
  `docs/proposals/gore-overhaul-2.md` (ragdoll repair, fire rules, chest rules, the inner body, precise hits, strips and
  bores, torn stumps and bone pieces, blood from wounds, armour marks, burn-away, the boxer's curl, white phosphorus, burn
  sounds and silence, and the always-physical nearest enemies), each behind a URL switch for the old one. The plan's
  "Status" table lists every commit, switch and weak spot, and the final check (tests, `dist/` audit, smoke, soak, frame
  times). The owner has seen and approved stage 1's look only; the rest he has not played. **The owner decides:**
  (1) the burn-lines script `docs/proposals/burn-lines-script.md` (36 screamed lines) before any voice generation; (2) the
  source and licence of his 25 burn sound files (`public/audio/sfx/burn/`, 2.2 MB) (they shipped with this push; say if they must come off). Still to check in play: the Bellows' `lie` knockdown option
  against the always-physical bodies (both kept by the merge).
- **Public site** (https://jaredb650.github.io/overpowered2/): `origin/dev` at **`5cadcb2`** (2026-11-21): the finished co-op
  overhaul (on the site since `d2e2f8a`, 2026-11-19) and the gore update on top of it, pushed on the owner's "push" after tsc,
  build, the whole suite (3,114 passed) and the `dist/` audit in a clean worktree. Nobody has played either yet.
  What co-op is now, what is proven and what is not: `docs/notes/coop.md` ("What is proven") and `docs/notes/coop-overhaul.md`.
- **The gore update (damage response update), live since `5cadcb2`**; the branch `gore-update` is the same commit and can be
  deleted. Every hit shows and the struck part swings, gibs add up to the
  body destroyed, free guts and organs that burst, fire that chars and eats skin, bodies and blood that stay and heap (a "Mess"
  setting), a redrawn decal sheet with big stains, readable limb wear, blood on the weapon. Rules, switches and log:
  `docs/notes/gore-update.md`; what it costs and what is proven: `docs/notes/gore.md`; the owner's pictures and videos:
  `tools/out/gore-update/LOOK.md` on the dev machine (not in git). Open for the owner: "a hit spoils his aim" has almost no
  effect as tuned (0.35 s against a 0.8 s burst gap); the one-step physics change is off by default (`?onestep=1`); a tie-break
  fix in `src/player/collide.ts` (the Office start no longer hangs in the desk); GPU memory is up about 150 MB.
- **The Bellows (2026-12-02):** key 7's second gun, the microwave Autoclave, is replaced under the same id (`autoclave`) by a
  physics toy: a shockwave that throws a room and a draw that carries one body on the crosshair and throws it. No ammunition.
  `docs/notes/weapons.md`, "The Bellows". Nobody has played it yet; its numbers are a first guess.
- **Local on `dev`, NOT pushed:** Campaign Mission 2 (**Foreclosure**, `/?contract=foreclosure`) is now complete nose-to-tail
  across all 16 sections (Stages 4, 5, 8, 10, 11): upgraded Distraint Frame (bevelled hull/cockpit, 3-stage canopy cracks,
  locational `FrameParts` + HUD diagram, destructible stalls, wreck tossing, vehicle stagger, `kneel`/`board`/`eject`, leg
  sappers, anti-air top-attack lock/smoke, standing dread), breakable 4-gun `FlakTower`, 3-phase 30 m `OldMother` salt crawler
  boss fight with walkable Rapier stern deck & Stern Engine, `Foreclosure` mission director (Slip wreck + door gun + Bureau
  T&C boot HUD, red-goggles wanted posters, Boss Integrity HUD, Harbourmaster PA squelch and cuff/kill finale). Verified with
  `tsc`, production build, full Vitest suite (3,125 passed, 0 failed), and two live Playwright visual passes (1440×900 @ 2×).
  Details: `docs/campaign/FORECLOSURE.md` and `docs/notes/frame.md`.
- **Local on `dev`, NOT pushed: the menu update (2026-11-22).** Shops list rows as buyable / short of credits / greyed, by name
  with a gun's mods together; every purchase asks first; mouse hover selects a row like the arrow keys; the cheat panel is
  alphabetical; Esc backs out of every menu (a one-line "click or press any key" prompt where the browser wants a gesture); the
  Distraint Frame has a loadout (either arm any of rotary / 40 mm / 105 mm, the pod, standard legs, cockpit, engine) chosen on a new
  screen (main menu Frame, pause menu, Procurement's Frame tab). `docs/notes/ui.md`, `docs/notes/frame.md` ("Loadout"), `docs/notes/lab.md`.
- **Only on the owner's Mac, not in any clone:**
  - Uncommitted leftovers (19 lines, owner hasn't decided): `docs/notes/viewmodels.md` (a rewritten Ultramag description and an
    exposed-action reload write-up), `docs/notes/weapons.md` (Harrow 50/100 → 60/120 in the text), `src/core/gameplay.ts` and
    `src/weapons/mods.ts` (ModId lines reordered), `src/weapons/Weapons.ts` (an import moved). Never stage these on that machine.
  - An old stash, `stash@{0}` on `48260a8` (Foreclosure stage 9 era): small edits to `src/core/contracts.ts`,
    `src/player/CameraRig.ts`, `src/weapons/viewmodels/rig.ts` (8 lines). Unknown purpose; leave it unless the owner asks.
  - The commercial placeholder music (`public/audio/music/`) and the ElevenLabs key (kept outside the repo). Neither ever goes in git.

## Built recently (all live at `da2ff4c`)

- Co-op: lobby/join fixes, invite link straight to the password, ready-up, Force start, SMG default; error reports (human-readable
  errors, chunk-load retry); one game tab per browser; shared sonar in co-op (thermal stays personal); bosses take a guest's
  instakill as the same 900 hit a host gets.
- Settings and UX: cheats password, sensitivity up to 10, "Press [Q] to heal", hold rings for capture and revive, ADS focus zoom
  (Shift while aiming, 3.5 s cap + cooldown).
- Economy: supply pods sell ammo/heal/armour; Endless Humans economy (poor early, buy anything late; capture pays ~300); sell
  weapons; drop weapon (U).
- Weapons and mods: shotguns +10–15% and a new double-barrel sound (staggered double play); Ultramag earlier unlock, compensator,
  laser locked to the crosshair; weapon light mod; SMG kit (starts with a light, 50-round "Mag Tape", stock lengthens focus); akimbo
  mod (SMG + pistols; Autoraffica akimbo keeps dual smart mode with two crosshairs); flechette ammo for all shotguns; Harrow API;
  Raufoss visuals; autocannon flak airburst; Lance beam ("Kamehameha"); HMG red dot/ACOG; Awl extended barrel + greased bolt;
  energy-blade katana; **Flail** LMG (100/200 box, red dot/ACOG, API).
- Brain chip **Gun Kata** (hold to charge, targets glow red). Implant **Jump Jet**.
- Enemies: flee rework (cornered enemies surrender, fight, fake-surrender with a grenade, cower, taunt, rarely suicide; nobody despawns).
- **Retraining** tutorial (~10 min): first launch goes into it, except `?join=` invite links; the "EXIT · VOLUNTARY" door is the
  skip; finale is a town of prisoners and a nuke. Everyone else reaches it from Play > Training. Design: `docs/design/tutorial.md`.

## Pending work and open owner questions

### 1. Co-op fix plan — waiting for "go"
Owner, after a playtest: "don't fix now, just note." Read `docs/notes/coop-audit.md` (section E is the fix list) and
`docs/research/coop-netcode.md` (sections 5–6). The owner's reports and causes:
- Guest gets kicked while the host loads first: no load barrier; the guest's 20 s / 30 s timers (`SILENCE_MS`, `HOST_WAIT_MS` in
  `src/net/lobby.ts`) trip.
- Guest gore stripped and laggy: fixed 0.6 severity, one round trip late, no interpolation buffer, enemy fire FX missing.
- Third-person weapon FX missing: the Lance beam is invisible to others; every gun shows one generic tracer.
- Dropped weapons not seen by the guest: not reproduced; likely events dropped while loading.
- Only the host sees the supply pod in Endless Humans: confirmed race at `src/progression/pickups/pods.ts:201` (the guest replays
  "wave cleared" before the break phase, so its pod retires at once).

Batches:
- **Batch 1** (~4–5 agent-days): load barrier (host waits in an empty map, "Waiting for X", real errors), pod race fix, full guest
  gore (real severity + seed + shooter distance, instant predicted blood puff), per-weapon third-person FX (Lance first), resend
  drops to late joiners, fix `tools/scripts/coop-kit.mjs` `startPair`.
- **Batch 2:** 150 ms snapshot interpolation buffer, steady send clock, unreliable channel, compact encoding, host per-frame waste.
- **Batch 3:** enemy attack visuals for guests, call-ins and the mech visible to all, shared destructibles, KF-style co-op slow-mo.
- **Open questions:** start batch 1? Want the instant blood puff on your own hits? OK that corpses land slightly differently on each screen?

### 2. Gore and ragdolls — waiting for the owner
`docs/proposals/gore-ragdoll-proposals.md`. Recommended first batch: pre-warm the first gib (42–72 ms stall today); measure the
ragdoll budget on the M1 and try SIMD Rapier (`@dimforge/rapier3d-simd-compat` 0.21.0 exists; API match unverified); sword cuts
near a joint use the sever path (limp halves; today waist-cut legs stay standing); corpses sink only out of view; loose limbs can
be cut again. **Taste questions open:** sword cut style, hit-stop on severs/gibs, red flash on big kills, corpse count / clear at
wave break, wall pins for heavy rounds, throwable heads, more gore.

### 3. Offered to the owner, no answer yet
- Polish the Flail's shop-studio stock and box.
- Weapon light lags one frame (the laser had the same bug and was fixed).
- Drop the Council box subtitle "Office of Societal Compliance" (`src/ui/commander/index.ts`).
- Energy-blade cut cleanup.
- Remove plain AP ammo from the Flail.
- FPS counter / frame limit setting (the main loop is uncapped `requestAnimationFrame`, `src/core/Game.ts` ~line 194; the menu
  renders every 2nd/4th frame).
- "Team Focus" = co-op slow-mo option A (`docs/research/coop-slowmo.md`): **decided and built on `coop-overhaul`** (one player
  slows everyone, with a notice; `docs/notes/coop.md`, "Time: the team's slow motion"). Not on `dev` until the owner merges.

### 4. Owner's own to-dos
- Deploy the Cloudflare Worker in `tools/turn-worker/` (TURN relay + error log in D1) and give its URL; until then
  `WORKER_URL` in `src/net/turn.ts` is empty (STUN only), and error reports have nowhere to go.
- Rotate the ElevenLabs key.

### 5. Weapon ideas backlog (stowed, not scheduled)
`docs/proposals/weapon-ideas-backlog.md`: riot shield pistol mod, microwave emitter (the owner's favourite), Stakegun hold-R ammo
cycling (tether bolt, sticky charge), shiv → throwing knives. Rejected: saw blades, arc gun.
The owner's newer list (2026-11-22: attachments, fixes, new weapons, the smart-gun rework, suggestions, build order): `docs/proposals/weapons-wishlist.md`.

## Known broken or unclear

- `tools/scripts/coop-kit.mjs` `startPair` fails on a fresh browser profile: first launch goes into Retraining. Fix is in co-op batch 1.
- The five co-op reports above (load kick, guest gore, third-person FX, guest drops, Endless Humans pod).
- Retraining: some drills were passed by the test bot cheating, so they're not proven by a real run; the energy-blade cut-in-half
  frames were unclear in 1 fps captures.
- Gore: waist-cut legs stay standing; first gib stalls 42–72 ms; dead bodies end in a few stock poses (knee fold; Brutes freeze knees-up); loose limbs
  can't be cut again (details in the gore audit).
- The gore audit's screenshots (`tools/out/gore-audit/`, cited in the gore docs) exist only on the owner's Mac, and its capture script was not kept.
