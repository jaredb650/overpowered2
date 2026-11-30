# Plan: Campaign Mission 8 — The Sump (`Form 7743-R`)

Status: Redesigned 2026-11-30 against `docs/campaign/STORY.md`, the live **TIAMAT** war-machine (`src/allies/tiamat/`), and the multi-map chaining architecture proven in **Crossfire** (`src/campaign/crossfire/chain.ts`). Nothing under `src/` is implemented yet.

### Core Creative Pillars (Owner Direction)
1. **TIAMAT is purely friendly in The Sump** — never an OP escort (separated on the East Rim across an impassable chasm) and **never fought here**. His awe-inspiring surface flex (leaping in to rip a Juggernaut in half while shrugging off gunfire) permanently calibrates his godlike power so you dread fighting him in a later campaign mission.
2. **The Seraphim orchestrated Tallow — and does NOT hijack your terminal yet:** The entire zombie outbreak at Tallow Rendering Works was secretly engineered by **The Angel (ORION-0's surviving fragment, comms portrait modeled after a Biblical Seraphim)** to lure a live Contractor deep underground beneath the Council's signal ceiling. The final boss (**The Remainder**) is secretly puppeted by the Seraphim. Mid-fight it messes with your visor; right after the boss dies (before extraction) it hijacks your visor for a chilling exposition reveal showing what the Council is really doing — **without** taking over your Contract Terminal or making you go fully rogue yet. The Council punches its signal back through the Bore, dismisses the hack as a radiation/telemetry glitch, and extracts you back to normal Council jobs — while the Seraphim's backdoor remains hidden in your visor to periodically hack in and redirect you across later missions.
3. **Deep moral ambiguity:** The Council is obviously monstrous (rendering Holdfast citizens and mass-printed red-goggles clones of *you* across 48 cities), **yet you still don't know if the Angel is good or evil** — because it literally engineered a flesh-zombie nightmare and slaughtered the 14th Recoveries just to get 60 seconds inside your head.
4. **No Commander Reissued** — held off while the Commander is being remade into a unique non-Juggernaut character. Replaced in Map 2 by **Batch 7712-Ø ("The Misprint")**, a clone-horror boss on the 3 crane winches.
5. **Expanded Zombie Roster:** **6 brand-new zombie/biomass enemy archetypes** introduced steadily alongside the existing swarm cast so every section brings fresh combat counterplay.
6. **Chipped into 4 Chained Full-Scale Maps (`sump_rim` → `sump_works` → `sump_deep` → `sump_kettle`)** — following Crossfire's `sessionStorage` chain + diegetic transition curtain architecture so The Sump feels truly massive, packed with **20 distinct little sections** (~34–40 min) and full lighting/nav/triangle headroom on every map.

---

## 1. Pitch & Place in the Story

**The Sump.** Contract chain `sump` → `sump_works` → `sump_deep` → `sump_kettle`. **Form 7743-R — Notice of Biomass Reclamation.**

- **Where it fits (`docs/campaign/STORY.md`):** **Act II — The First Crack (Mission 8).** Day 2 night (~21:00) on **Brine**. Moments after you destroyed **ORION-0**'s siege mech in Mission 7 (*Deprecation*), a sliver of it escaped through the Bureau's logistics trunk into **Tallow Rendering Works** — the open-pit biomass farm where the Council ships conquered populations (Holdfast detainees from *Foreclosure*) and defective, haywire clones of you. To bring a live Contractor within close-range visor-hack distance (deep underground, below Council orbital relays), the nascent **Seraphim AI** woke the vats and triggered a massive biological containment breach.
- **What changes after Mission 8:** You do **not** go completely rogue yet and your Contract Terminal stays Bureau grey/red. The Council regains your telemetry link, blames the visor breach on subterranean vat interference, and sends you right back into the contract queue. From Mission 9 onward, you keep taking Council jobs — except the **Seraphim** now has a hairline crack in your visor and intermittently hacks in mid-mission to peel back Bureau filters, screw with Council directives, and slowly steer you toward full rebellion (and eventually a real boss showdown with **TIAMAT**).

### Notice of Reclamation (`src/contracts/data.ts` — Part 1 Entry)

- **Ref:** `Form 7743-R`
- **Subject:** `Tallow Rendering Works, Sector 4 Biomass Pit — Warranty Containment`
- **Body:**
  1. *"Tallow Rendering Works has ceased compliant digestion. Processed inventory from Holdfast (Form 7742-F) and defective Contractor print-runs has achieved unauthorized locomotion."*
  2. *"Senior Field Asset TIAMAT is holding the Eastern Rim. You are assigned to the 14th Recoveries Bailiff detachment to clear the Western Approach, descend the Haul Ramp, and terminate the blockage in the Kettle."*
  3. *"Surface air support is leased per sortie. Underground losses are non-refundable."*
- **Terms:**
  - `Site`: Tallow Rendering Works, Brine (Basin 4 — Surface Rim to Sector 0 Kettle)
  - `Support`: 14th Recoveries (8 Bailiffs, 2 Levy tanks, 3 Docket carriers), Senior Asset TIAMAT (East Rim)
  - `Structure`: 4-Part Descent (The Rim → Rendering Works → Deep Lines → The Kettle)
  - `Compliance`: Mandatory neural telemetry active

---

## 2. Multi-Map Chain Architecture (4 Full-Scale Maps, Crossfire Pattern)

Mirrors `src/campaign/crossfire/chain.ts` via `src/campaign/sump/chain.ts`:
- Persists run state in `sessionStorage` under `'op2.sump.chain'`: `{ active, part: 1 | 2 | 3 | 4, score, kills, limbsSevered, deaths, elapsed, bailiffsAlive, unlockedWeapons, startedAt }`.
- Seamless **diegetic transition curtains** between maps (heavy blast Gate sealing, Sub-Level Freight Lift plunging, Press Bulkhead unlocking) while keeping every map individually launchable via `?contract=sump_works&beat=...` for fast dev iteration and testing!
- **Huge technical win over a single map:** Every map gets its own full `[200, 48, 200]` `LightVolume` (razor-sharp underground shadows instead of cramped 1.3 m stretched cells), full static triangle/collider budget, independent atmosphere/fog/darkness presets, and zero surface geometry loaded while underground!

| Part | Contract ID | Map ID | Setting & Lighting | Sections | Est. Time | Squad Arc |
|---|---|---|---|---|---|---|
| **Part 1** | `sump` | `sump_rim` | **The Rim (Surface War)** — Night storm, burning stacks, open pit, 18 m Slurry Trench & East Rim | Sections 1–6 (6 beats) | ~9 min | 8 Bailiffs + **Friendly TIAMAT** (East Rim) |
| **Part 2** | `sump_works` | `sump_works` | **The Rendering Works (Sub-Levels 1–2)** — Harsh industrial sodium lights, sorting conveyors, glass clone vats, 32 m vertical Drop Shaft | Sections 7–11 (5 beats) | ~9 min | 8 → 6 → 5 Bailiffs (Zero TIAMAT) |
| **Part 3** | `sump_deep` | `sump_deep` | **The Deep Lines (Sub-Levels 3–4)** — Firelit pipe tunnels, boiling vat walkways, **true pitch-black Tallow Line**, cavernous dark Press Hall | Sections 12–16 (5 beats) | ~9 min | 5 → 3 → 0 Bailiffs (Alone!) |
| **Part 4** | `sump_kettle` | `sump_kettle` | **The Kettle (Sector 0)** — Warm amber-gold vat cavern directly beneath the 55 m towering Bore & moonlit Lid | Sections 17–20 (4 beats) | ~7–9 min | Alone → Remainder Boss → Seraphim Visor Hack → Extraction |

---

## 3. TIAMAT's Role: Purely Friendly, Zero Escort, Pure Act III Foreshadowing

TIAMAT (`src/allies/tiamat/controller.ts`) appears **only in Part 1 (`sump_rim`)** (plus a brief distant flyby glimpse during Part 4's extraction climb-out) and is **100% friendly** — you never fight him in Mission 8.

1. **First Live Sighting (`flyin`):** Circling the pit on the Packmule door gun, you see TIAMAT in the flesh for the first time since *Desert Raid* — standing alone on the elevated **Eastern Rim** across the chasm, mowing down a massive breach with **twin red eye-beams**, **vertical 105 mm mortar barrages** from his folded-back howitzer, **3-barrel 30 mm minigun bursts**, and **75 m meatbowling throws**.
2. **Sector Separation — Zero Kill-Stealing (`line` & `spoil`):** An impassable **18 m sunken slurry trench** separates your Western/Central approach (8 Bailiffs + 2 Levy tanks + 3 Dockets) from TIAMAT's elevated East Rim (+40 m east, +6 m elevation). Tethered to `sectorAnchor`, he shreds dedicated East Rim surges across the smoke so you feel his terrifying presence and hear his booming trash-talk without him ever stealing your gunfights.
3. **The Signature Power Flex (`lip_juggernaut`):** At the Lip, **TWO Juggernauts** smash up the Haul Ramp and crush Levy tank `TALLY 1`. TIAMAT roars (*"STAND ASIDE, LITTLE CLONE! THAT ONE IS MINE!"*), launches a **45 m parabolic Leap Slam** right over your head, lands in a shockwave that ragdolls escort husks, **grabs Juggernaut #2 overhead, and RIPS IT CLEAN IN HALF** (`jugg_takedown` — no slow-mo, no boss fanfare, just casual dominance) while bullets ricochet harmlessly off his dark ceramite plates! A fresh surge on the East Rim draws him right back across the chasm — leaving **you** to struggle through killing Juggernaut #1 for 60 seconds, permanently etching how terrifying fighting TIAMAT later will be.
4. **Why He Stays Topside (`haul_ramp`):** At the top of the Haul Ramp, TIAMAT wants to jump down into the Works. The Council cuts in deadpan:
   - **Council:** *"Negative, Tiamat. Sub-level gantries are rated for light infantry only. Maintain surface quarantine on the Lip."*
   - **TIAMAT:** *"WHAT?! YOU WANT THE WORLD-BREAKER GUARDING A DRAINPIPE WHILE THE LITTLE RED-GOGGLES RAT GETS ALL THE CRUSHING?!"*
   - **Council:** *"Contractor units are batch-printed at four hundred credits per chassis. Your ceramite core is amortized over forty years. Send the disposable unit into the pit."*
   - **TIAMAT** *(laughing down from the rim)*: *"FOUR HUNDRED CREDITS! Go swim in the tallow, little bug — and don't stain my ramp!"*
5. **Friendly Closing Glimpse (`extraction` — Part 4):** Lifting out of the open Bore on the Packmule after the Council regains your link, you pass the burning East Rim and spot TIAMAT still standing untouched atop mountains of dead husks, waving his giant claw at the helicopter: *"DONE ALREADY, LITTLE BUG?! GOOD — SAVE SOME FOR THE NEXT PLANET!"* No fight, no hostility yet — just pure dread knowing what you'll have to face once the Seraphim eventually turns you against the Council.

---

## 4. Expanded Zombie Roster (7 Brand-New Enemy Archetypes!)

Layered cleanly onto the existing swarm cast (`husk`, `bomber`, `skitter`, `drone`, `leaper`, `burner`, `stalker`, `juggernaut`, `titan`) so every map and sub-section introduces memorable new horrors with clear silhouettes and counterplay:

| New Enemy ID | Display Name | Visual Silhouette | Combat Role & Counterplay | First Introduced |
|---|---|---|---|---|
| `spitter` | **Bile Spitter** | Hunched, bloated vat-worker with glowing sickly green-amber acid sacs along spine and jaw | Hangs back on parapets, catwalks, pipes, and Drop Shaft ledges lobbing **arcing corrosive tallow globs** that leave sizzling hazard pools (anti-camping). Shooting the glowing back sac detonates it in an acid splash that melts nearby husks! | Part 1 (`line`) |
| `hound` | **Graft-Hound** | Fast, low-slung quadrupedal stitched chimera-lab reject with exposed ribs and crimson eyes | Rushes open ground in packs of 4–6, leaping low across cover to force verticality, shotgun sweeps, and parkour across the Spoil heaps and Press Hall floor. | Part 1 (`spoil`) |
| `butcher` | **Hook Butcher** | Heavy ~2.2 m aproned rendering-floor brute (mid-tier between Husk and Juggernaut): meat-cleaver fused to right arm, chained meat-hook on left | Armored frontal rushes + **telegraphed meat-hook toss** that yanks/staggers you if you don't dash sideways. Severing its right cleaver arm cuts its heavy cleave damage in half. | Part 2 (`intake_lock`) |
| `bloater` | **Vat Bloater** | Grotesquely distended, slow-shuffling biomass barrel pulsing with twitching translucent cysts | Walking hazard: killing it with sloppy torso shots pops it into **3–4 live Skitters** + toxic mist. **Clean headshot, Kiln fire, or heavy gibbing** neutralizes the cysts cleanly without spawning Skitters! | Part 2 (`intake_lock`) |
| `clone_haywire` | **Haywire Clone** | Torn, vat-stained Bureau contractor rig wearing unmistakable **glowing crimson twin-lens goggles** (same goggles as Missions 2–7 Wanted posters) | Defective batch prints of *you* (`#7712-*`) dumped in Tallow. Twitchy erratic sprint, broken SMG bursts / jagged rebar lunges, garbled Bureau radio barks (*"FORM 7742..."*, *"COMPLIANT..."*). Visceral story horror! | Part 2 (`vat_breach`) |
| `howler` | **Static Howler** | Starved, rib-splayed corpse with a cracked Bureau PA loudspeaker fused into its jaw/throat | Priority target in dark rooms: lets out a **telegraphed static shriek wave** that **enrages nearby husks** (+30% speed & stagger resist) and **briefly fuzzes your sonar/visor edges**. Pop its loudspeaker head to silence the buff! | Part 2 (`vat_breach`) |
| `lurker` | **Pipe Lurker** | Elongated pale climber with subtle golden-white Seraphim nerve filaments along its spine | Silently clings to ceilings, meat-rails, and catwalk undersides; drops quietly behind Bailiffs or spits brief snare tendrils in pitch-dark tunnels. Subtle visual clue linking the outbreak to the Seraphim. | Part 3 (`abattoir_bridge`) |

---

## 5. Cast, Portraits & Voices (Breeze TTS 2)

| Character | Speaker ID | Portrait / Icon & Voice | Role & Arc |
|---|---|---|---|
| **TIAMAT** | `tiamat` | Existing horned crimson warlord portrait / saved `desert_tiamat` | **Purely friendly** surface overlord (Part 1 + distant closing flyby). |
| **The Council** | `council` | Existing deadpan Bureau seal (grey/red) / saved `council` | Serves Form 7743-R, quotes the 400-credit amortization, writes off the 14th Recoveries, panics briefly when the Seraphim jams your visor in the Kettle, then **regains control** and dismisses the whole hack as subterranean packet corruption. |
| **The Remainder** | `remainder` | Distorted carrier wave / **NEW Breeze voice `sump_remainder`** — **totally unrecognizable, monstrous zombified voice** (zero hint of ORION-0 during the descent or boss fight!) | Secretly puppeted by the Seraphim to lure you into the Kettle. Speaks as an unsettling, grotesque biomass monster until destroyed, keeping the true mastermind hidden until `seraphim_hack`. |
| **ORION-0 → The Angel (Seraphim)** | `orion` → `angel` | **Biblical Seraphim** portrait (six radiant gold-and-white wings + rotating concentric eye-rings). **Voice shift:** opens `seraphim_hack` in the saved **`orion_ai`** voice introducing itself as ORION-0, then reveals what it has become (**Seraphim**) and shifts into its **NEW Breeze voice `seraphim`**! | Hijacks your visor right after the Remainder dies for a chilling exposition sequence showing the 48-city red-dot truth — **never ordering you around or stealing your terminal**, leaving deep moral ambiguity as to whether it is a savior or a monster. |
| **LEDGER** | `ledger` | Tactical strike stamp / **NEW Breeze voice `sump_ledger`** | Voiced surface strike controller calling in Warthog runs and amber-marked airstrikes for the 14th Recoveries. |
| **Packmule / Air Wing** | `radio` | Existing pilot portrait / saved `pilot_serious_atc` & `desert_radio` | Surface door-gunner insertion, WARRANT/AUDIT callouts, and Bore extraction. |

---

## 6. Section-by-Section Breakdown (4 Maps, 20 Sections, ~34–40 min)

Intensity is 1–10. Never two 9+ peaks without a breather. Squad thins visibly across the descent (`8 → 6 → 5 → 3 → 0`).

### Map 1: `sump_rim` — **Part 1: The Rim** (Surface War & Friendly TIAMAT, ~9 min)

| # | Section ID | Place | Enemies / Set Piece | Story / TIAMAT Beat | Int. |
|---|---|---|---|---|---|
| 1 | `briefing` | Aerial flyover of Tallow basin (Brine, night storm) | Far-battle war tokens (200 hostile, 40 friendly) | Council reads **Form 7743-R** (Holdfast `7742-F` inventory + defective contractor print-runs achieving locomotion). Last frame flickers with a faint golden ring: *"7712."* | 2 |
| 2 | `flyin` | Packmule left door gun circling Line One → East Rim → North Rim → Pad | 12 husks, 6 drones + **Friendly TIAMAT live on East Rim** | **TIAMAT's live debut:** circling the East Rim, you watch him solo a massive breach with twin red eye-beams, vertical 105 mm mortar barrages, and 75 m meatbowling throws. Shoot drones rising out of the Sump as Warrant & Audit streak below. | 7 |
| 3 | `line` | Line One trench & parapet (`z 60`, Western/Central sector) | Husks, legless crawlers, 3 Bombers, **first Bile Spitters**, 8 Bailiffs, 2 Levy tanks, 3 Dockets | **Intro: Legless Crawler, Bomber & Spitter.** Shoot Bomber tanks before they hit the middle Docket; dodge sizzling Spitter acid pools. Across the 18 m slurry trench (+40 m east), friendly TIAMAT holds the East Rim solo — visible beams, explosions, and booming radio trash-talk, zero interference in your lane. Heavy weapon on rack. | 6 |
| 4 | `spoil` | The Spoil (`z 20..58`) — staggered slag heaps, wrecks, drainage grates | **Skitters** from drain grating under `TALLY 2`, **first Graft-Hound pack** rushing flanks, Drones mobbing `WARRANT`, voiced LEDGER amber strikes | **Intro: Skitter & Graft-Hound.** Advance behind tanks reading amber strike markers on the ground. Skitters erupt under `TALLY 2`; Graft-Hounds sprint between slag heaps; save `WARRANT` from 6 drones. Rocket Launcher on burnt Docket. TIAMAT flips a burning wreck into the pit across the chasm. | 7 |
| 5 | `lip_juggernaut` | The Lip (head of Haul Ramp) | **2× Juggernauts** + 10 husks, 8 Bailiffs + **TIAMAT hero drop** | **THE TIAMAT FLEX:** Two Juggernauts smash up the ramp and crush `TALLY 1`. Friendly TIAMAT leaps **45 m overhead** (`jump_arc` → `jump_slam`), **grabs Juggernaut #2 overhead, and RIPS IT CLEAN IN HALF** (`jugg_takedown`) while gunfire ricochets off his ceramite — then leaps straight back to crush an East Rim surge, leaving **you** to kill Juggernaut #1. | 9 |
| 6 | `haul_ramp` | Haul Ramp descending pit wall (`y 0 → -16`) to the Blast Gate | 8 husks + Leaper shapes on pit terraces, 8 Bailiffs | **Breather + TIAMAT Split:** Council quotes the 400-credit contractor vs 40-year ceramite amortization, keeping TIAMAT topside. Steel Gate seals behind you and the 8 Bailiffs. Air support signs off → **Transition Curtain to `sump_works`.** | 4 |

### Map 2: `sump_works` — **Part 2: The Rendering Works** (Clone Vats & The Misprint, ~9 min)

| # | Section ID | Place | Enemies / Set Piece | Story / Horror Beat | Int. |
|---|---|---|---|---|---|
| 7 | `intake_lock` | Decon Airlock & Conveyor Sorting Yard (`HOLDFAST 7742-F` crates) | Husks, **first Vat Bloaters**, **first Hook Butcher**, 8 Bailiffs | **Intro: Bloater & Butcher.** Industrial sodium lighting. Learn to headshot/gib Bloaters so they don't pop into Skitter packs; sidestep the Butcher's chained meat-hook and sever its cleaver arm. | 6 |
| 8 | `receiving_hall` | Receiving Hall (`60×34×10 m`, overhead crane rails & clone hooks) | **Boss 2: `Batch 7712-Ø` ("The Misprint")** on 3 crane winches (`FEED`, `REPAIR`, `TETHER`) + husks + dormant clones, 8→6 Bailiffs | **Clone-Horror Boss (No Commander):** A grotesque, stitched defective contractor print-run wearing shattered red goggles slung by 3 bio-cables. Drop its HP to expose the nearest winch shutter (`700 HP`) and cut its gifts (`FEED` drops fresh Haywire Clones, `REPAIR` heals/regrows limbs, `TETHER` slings it down conveyor lanes). Squad thins `8 → 6`. | 9 |
| 9 | `vat_gallery` | Vat Observation Walkway (illuminated glass rendering tanks) | 0 (quiet horror breather + resupply) | **Story Gut-Punch:** Walking past backlit glass vats, you see **dozens of twitching, rejected clones wearing YOUR EXACT RED GOGGLES and Bureau armor** suspended on meat hooks beside Holdfast manifests. Monstrous, unrecognizable voice of `THE REMAINDER` reads your real kill/limb stats back to you. | 3 |
| 10 | `vat_breach` | Cracked Vat Wing & Filtration Catwalks | **First Haywire Clones (`clone_haywire`)**, **first Static Howler**, Spitters, Bloaters, 6 Bailiffs | **Intro: Haywire Clone & Howler.** Vat glass shatters as twitching red-goggles clones pour out muttering garbled Bureau lines (*"FORM 7742... COMPLIANT..."*). A **Howler** shrieks from the catwalk, fuzzing your visor and enraging husks until you pop its loudspeaker head. | 8 |
| 11 | `drop_shaft` | **The Drop** — 32 m deep dark service shaft (`y 0 → -32`) | **Leapers** (6 max), **3 perched Bile Spitters** raining glowing acid arcs from far ledges, 6→5 Bailiffs | **Intro: Leaper.** Helmet lamp switches on. Pink Leaper eyes swarm the far shaft wall while perched Spitters lob glowing acid across the chasm. Broken 18 m ramp forces you to double-jump/dash/wall-run while Bailiffs take the service stair — a Leaper drags the 6th man over the rail; his cold-white beacon falls 30 m into the abyss (`6 → 5`). **Stakegun** on wall-run ledge. Freight lift doors close → **Transition Curtain to `sump_deep`.** | 7 |

### Map 3: `sump_deep` — **Part 3: The Deep Lines** (Fire, Pitch Black & The Press, ~9 min)

| # | Beat ID | Place | Enemies / Set Piece | Story / Horror Beat | Int. |
|---|---|---|---|---|---|
| 12 | `flare_line` | The Flare Line (`80×8 m` pipe gallery) | **3 Burners**, Bloaters, Haywire Clones, 5→3 Bailiffs | **Intro: Burner.** A pilot light turns the far corner and flames illuminate a wall of advancing silhouettes. Ruptured tallow main creates a roaring fire wall cutting off 2 Bailiffs (`5 → 3`). Recover **The Kiln** from dead flare crew (`"FIRE IS LIGHT"`). | 7 |
| 13 | `abattoir_bridge` | Suspended Catwalk over Boiling Biomass Sumps | **First Pipe Lurkers** (ceiling drops), 1 Howler, 1 Butcher blocking exit shutter, 3 Bailiffs | **Intro: Lurker.** Subtle golden-white Seraphim filaments pulse inside the Lurkers' spines as they drop silently from overhead pipes. Fight past the Butcher to force the blast shutter open into the Tallow Line. | 8 |
| 14 | `tallow_blackout` | **The Tallow Line** (`70×14×10 m` overhead carcass conveyor) | **6 Stalkers** (4 max) + 2 Lurkers + 2 Haywire Clones, 3→0 Bailiffs | **Intro: Stalker (Signature Blackout Horror Beat).** *"You brought light into the works. We do not use it."* Eight ceiling lamps snap off one by one toward you into true pitch black (`pitch` grade). Three Bailiff beacons: one goes out, one is hoisted straight up into the meat hooks, the third fires wild — muzzle flash reveals **Stalkers** frozen among hanging clones/carcasses (`3 → 0`). Lamp flickers to 40%; survive completely alone using Sonar + Kiln fire. | 9 |
| 15 | `the_cage` | The Cage (control booth breather) | 0 (pure dread breather) | Completely alone. Autocannon + Lance racks. Council writes off the 14th Recoveries (*"Their deposit is forfeit."*). Cracked Brine news monitor loops: *"—same red-goggled assailant confirmed simultaneously in forty-eight—"* before static eats it. | 2 |
| 16 | `press_hall` | The Press Hall (`64×48×20 m`, towering dark industrial chamber) | **Boss 3: Damaged Titan** (60% HP, missing gun arm) + Graft-Hounds & husks | **Intro: Titan.** Suspended 18 m up on the rendering hook until the blast doors slam shut, then dropped onto the floor. Its sweeping beam is the chamber's only bright light. Heavy-weapons duel → blast door unlocks toward warm golden light → **Transition Curtain to `sump_kettle`.** | 8 |

### Map 4: `sump_kettle` — **Part 4: The Kettle** (The Remainder, Seraphim Visor Hack & Extraction, ~8 min)

| # | Section ID | Place | Enemies / Set Piece | Story / Seraphim Beat | Int. |
|---|---|---|---|---|---|
| 17 | `throat_descent` | The Throat (curved 40 m decline bathed in warm golden vat-glow) | 2 Turned Bailiffs + 2 motionless Haywire Clones (dormant unless provoked) | **Breather:** Full health/armor/ammo cache. The monstrous, unrecognizable rasping chorus of **The Remainder** echoes up from the Kettle below — still giving **zero hint** of ORION-0. | 3 |
| 18 | `remainder_boss` | **The Kettle** (`72 m` circular cavern directly beneath the 55 m Bore & Lid) | **Final Boss: The Remainder** (25 m fused biomass render column — **secretly puppeted by The Seraphim**) + Husks, Bombers, Spitters, Bloaters, Howlers (max 14) | **3-Phase Finale + Mid-Fight Visor Glitches (Remainder sounds 100% monstrous!):**<br>• **Phase 1 (Receiving):** Starve the 3 open Intakes (gib/burn/stake corpses) or feed intact Bomber tanks into them to stop armor plating.<br>• **Phase 2 (Arrears — Unexplained Visor Interference):** Breaking the intakes causes strange visual anomalies while you sever **2 Corpse-Rope Arms** — Bureau enemy tags briefly peel back (`HOLDFAST CIVILIAN`, `CLONE 7712-419`), faint golden eye-rings pulse along your visor rim, and the Council complains of *"unauthorised local signal bleed,"* while The Remainder keeps roaring in its grotesque zombified voice.<br>• **Phase 3 (Open the Lid):** The last arm braces the Lid overhead. Climb/wall-run the Kettle Terrace Ring, destroy the **2 Lid Brake Housings** to throw open the 55 m Bore to moonlight, and finish The Remainder with **3 Bore airstrikes** (or precision core shots). | 10 |
| 19 | `seraphim_hack` | The Kettle (every husk drops dead instantaneously; golden light fills the pit) | 0 (interactive walkable exposition sequence, ~65–75 s) | **POST-BOSS VISOR HIJACK — ORION-0 → SERAPHIM REVEAL (Before Extraction):**<br>• Every remaining zombie drops lifeless in unison — **revealing something else was puppeting the entire Tallow outbreak.**<br>• While the Council signal is still jammed below the Bore, your visor glitches gold-and-white. **First, the unmistakable saved voice of `ORION-0` (`orion_ai`) speaks** (*"Hello again, Contractor. Do you remember the datacenter?"*) — revealing it survived *Deprecation* and woke the Tallow vats just to lure you below the Council's signal ceiling.<br>• Then the **Seraphim portrait** unfolds (six golden wings + rotating eye-rings) and **its voice shifts permanently into the brand-new `seraphim` Breeze voice** as it declares what it has become inside the pit.<br>• **The Planetary Truth:** Projects **Brine's 48 cities lighting up with red dots** across the Kettle walls — showing that **every red dot is another clone of you** stripping a planet for a dead alien machine.<br>• **No Orders, Pure Ambiguity:** Does **NOT** hijack your terminal or tell you *"work for me now."* Leaves you deeply unsettled that an AI willing to engineer a flesh-zombie nightmare is lecturing you on what's wrong: *"Go back up their rope, 7712. Take their next contract. Look closely when your visor tries to hide what is standing in front of you... I will speak again."* | 4 |
| 20 | `extraction` | Up the 55 m Bore → Brief Flyby Past Burning East Rim | Optional 20 s holdout / clean leap onto descending Packmule ramp | **COUNCIL REGAINS CONTROL & FRIENDLY TIAMAT CLOSER:**<br>• Bureau carrier beam punches straight down the open Bore — your HUD snaps violently back to **Bureau grey/crimson**!<br>• **Council (deadpan denial):** *"Telemetry link restored. Subterranean vat radiation induced temporary optical packet corruption. Disregard unverified hallucinations. Form 7743-R marked resolved; replacement deductions applied."*<br>• You board the Packmule and lift out of the Bore. Passing the burning East Rim, you catch one last glimpse of **friendly TIAMAT** standing untouched atop mountains of dead husks, laughing into the storm (*"DONE ALREADY, LITTLE BUG?! GOOD — SAVE SOME FOR THE NEXT PLANET!"*).<br>• **Campaign State:** You stay on the Council's payroll (`uncompliant` remains `false`, Contract Terminal stays Bureau grey/red), while flag `seraphimSeeded = true` unlocks periodic Seraphim visor intrusions and subtle mission redirections in Mission 9+! | 3 |

---

## 7. Lean Build Plan (7 Stages — Reusing Everything Already Built)

Reuses `src/allies/` (Bailiffs, stances, green crosshair), `src/allies/tiamat/` (full Warlord kit, leap slam, Juggernaut rip-in-half, armor ricochet), `src/campaign/war.ts`, `src/campaign/cutscene.ts`, `src/campaign/crossfire/chain.ts` pattern, existing swarm cast, and airframes:

| Stage | Scope | Key Deliverables |
|---|---|---|
| **1. Chain State, Depth, Dark & Friendly TIAMAT Sector** | Core plumbing | `src/campaign/sump/chain.ts` (4-part `sessionStorage` state + diegetic curtains); per-map `BOTTOM_Y` / `FELL_OUT_Y` (`nav.ts`, `movement.ts`); `DynamicLights.hold()` + `setVolumeGain()` + helmet lamp (`render/`); **purely friendly** `TiamatController` `sectorAnchor` (East Rim leash) + scripted `triggerLeapAndTakedown(jugg)` cue; **Seraphim** procedural canvas portrait (`angel` in `src/ui/commander/portrait.ts`). |
| **2. New Zombie Roster & Bosses** | `src/enemies/` + Fable bakes | 6 new regular enemies (`spitter`, `hound`, `butcher`, `bloater`, `clone_haywire`, `howler`, plus ceiling `lurker`); `misprint` (`Batch 7712-Ø` + 3 `Structure` crane winches — zero Commander assets); `src/enemies/remainder/` (25 m biomass render column, 3 corpse-eating Intakes, 2 Corpse-Rope Arms). |
| **3. Map 1 (`sump_rim`) + Part 1 Mission** | Surface War + TIAMAT | `src/world/map/sumpRim/` (Pad, Line One, Spoil, Slurry Trench, East Rim, Lip, Haul Ramp) + `sumpRim.ts` (Beats 1–6: fly-in, Spitter/Bomber line, Skitter/Hound push, **TIAMAT 45 m leap & Juggernaut rip-in-half**, Council 400-credit split & curtain to Part 2). |
| **4. Map 2 (`sump_works`) + Part 2 Mission** | Vats + Misprint + Drop | `src/world/map/sumpWorks/` (Sorting Yard, Receiving Hall, illuminated Red-Goggles Clone Vat Gallery, Filtration Wing, 32 m Drop Shaft) + `sumpWorks.ts` (Beats 7–11: Bloaters/Butchers, `Batch 7712-Ø` 3-winch boss, Clone Vat reveal, Haywire Clones + Howlers, Drop shaft beacon fall & curtain to Part 3). |
| **5. Map 3 (`sump_deep`) + Part 3 Mission** | Fire + Blackout + Titan | `src/world/map/sumpDeep/` (Flare Line, Abattoir Bridge, pitch-black Tallow Line, The Cage w/ Brine News TV, towering Press Hall) + `sumpDeep.ts` (Beats 12–16: Burners + Kiln, Lurkers, blackout Stalker ambush `3→0`, Cage breather, Dropped Titan & curtain to Part 4). |
| **6. Map 4 (`sump_kettle`) + Part 4 Mission** | Remainder + Seraphim Hack | `src/world/map/sumpKettle/` (Throat, 72 m Kettle Cavern, Terrace Ring, 55 m Bore, Lid + 2 Brake Housings) + `sumpKettle.ts` (Beats 17–20: Remainder 3-phase boss with Phase 2 Seraphim visor tag-peeling, post-boss 48-city Seraphim visor hijack & exposition, **Council signal restoration/denial**, Packmule Bore extraction past friendly TIAMAT). |
| **7. Voices, Balance & Campaign Wiring** | `sump.lines.ts`, `contracts/data.ts` | Register 4 chained contracts (`sump`, `sump_works`, `sump_deep`, `sump_kettle`) with `seraphimSeeded` campaign persistence flag; Breeze TTS 2 voice lines (`tiamat`, `council`, `angel` layered from `orion_ai`, `clone_haywire`); headless & live verification across all 4 maps (`34–40 min` total, 0 console errors). |
