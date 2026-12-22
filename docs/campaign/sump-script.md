# The Sump · Form 7743-R

Bore 9 has stopped shipping tallow. The bodies are coming back up. The 14th asked for a platoon. Dispatch approved one Contractor.

The script follows eight Bailiffs down four maps. Count the live beacons and watch what the Bureau calls each loss. The 400-credit salvage fee on the Rim comes back as the price of a Contractor on the ramp. The same ID appears on a failed print, a row of vats, a news monitor and finally a map of Brine. The first thing the Council does on regaining control is correct that map back to one assignment.

## Running the script

- Each of the twenty sections (and the Lip duel) saves its own entrance, equipment and route. Movement and combat advance independently of most radio traffic. Fast clears cancel outdated instructions. A supply rack can be missed without losing the route.
- TIAMAT is friendly. He starts on orbital standby, takes the second Juggernaut and leaves the first to the player. The Council keeps him above ground.
- The Remainder speaks through the plant from Receiving onward. Keep ORION-0 off the air until the column dies. The first clue to the scale of the operation is the cracked news monitor.
- The tables use the 137 entries in `src/campaign/sump/lines.ts`, including their original audio IDs. The speaker and voice columns identify the actual take even when a legacy ID names a different character. Bracketed actions belong to the captions. The two vat totals come from the current run. Their recordings say “So many”.
- For contract terminal copy see `src/contracts/data.ts`. The playable sections live in `src/campaign/sump/missions/`. Boss damage, the visor and the extraction ramp belong to the Sump director and encounter controllers.

## Voice reference

### Sump voices

| Voice ID (`SUMP_VOICES`) | Speaker ID (`SUMP_SPEAKERS`) | Character / Role | Breeze TTS 2 Personality Prompt | Delivery Instructions | `cfg_scale` Range | Post-DSP / Mix Notes |
|---|---|---|---|---|---|---|
| `seraphim` | `angel` | **The Angel (Seraphim)** — ORION-0 reborn inside the Tallow rendering network | Androgynous, luminous, deeply resonant cosmic voice — ancient calm authority with quiet awe and zero human hurry, warm on the surface yet mathematically detached underneath; completely distinct from ORION-0's cheerful customer-support cadence | Unhurried, crystalline diction; soft wonder when naming the 48 cities, chillingly matter-of-fact when excusing the 14th Recoveries' deaths; never shouts, never pleads, never sounds angry | `2.0–2.5` | Very subtle dual-octave harmonic shimmer (+12 st / -12 st at -24 dB) + clean cathedral-like short tail so it feels inside the player's skull rather than on a radio |
| `sump_remainder` | `remainder` | **The Remainder** — 25 m fused biomass render column (secretly puppeted by Seraphim, 100% unrecognizable as ORION-0) | Deep, wet, rasping, ragged monster baritone-bass — gargled throat rattle, laboured slaughterhouse breathing, guttural predator cadence that swells into a distorted chorus of drowned throats under rage | Slow, dragging horror phrasing in quiet corridors (`hushed`/`smug`), tearing into ferocious guttural roars during the Kettle boss fight (`irritated`/`cracked`); **zero** polite/concierge phrasing or AI cadence | `2.4–2.8` | Heavy wet guttural/choral DSP pass: formant-shifted low double (-4 st) + bandpass flesh-distortion + subtle staggered whisper layer so it is completely unrecognizable as ORION-0 |
| `sump_ledger` | `ledger` | **LEDGER** — Bureau controller for the gun trucks and Bore strikes | Crisp, clipped female tactical air-strike controller in her late thirties; razor-sharp military brevity, cool under artillery fire, strictly focused on coordinates, ordnance, and danger-close clearance | Fast, disciplined radio callouts with punchy consonants (`orders`/`urgent`); zero panic when dropping strikes down a 55 m pit | `2.0–2.6` | Clean military comms bandpass (350 Hz–3.4 kHz), light push-to-talk squelch click in/out |
| `sump_clone` | `clone_haywire` | **Haywire Clones** — Defective batch-printed red-goggles contractors dumped in Tallow | Cracked, half-drowned, twitchy male contractor voice struggling through fluid-filled lungs and busted helmet comms; robotic compliance fragments broken by wet gasps and static stutters | Short 2–5 word bursts (`cracked`/`rattled`), uneven rhythm, slurred syllables snapping into stiff Bureau terminology (*"FORM... SEVEN-SEVEN-FOUR-TWO..."*, *"BALANCE... DUE..."*) | `2.2–2.8` | Broken helmet-mic crackle, 8-bit packet dropouts, wet muffled low-pass under 2.2 kHz |

### Returning voices

| Voice ID (`SUMP_VOICES`) | Speaker ID (`SUMP_SPEAKERS`) | Character / Role | Delivery Direction in The Sump | `cfg_scale` |
|---|---|---|---|---|
| `council` | `council` | **The Council** (Office of Societal Compliance) | Exact *Foreclosure* / *Deprecation* deadpan billing voice; briefly rattled by Phase 2 visor bleed, then ice-cold corporate denial in Section 20 | `2.2–2.5` (or `1.0` neutral) |
| `desert_tiamat` | `tiamat` | **TIAMAT** (Senior Field Asset — 100% friendly) | Exact *Desert Raid* booming, theatrical, hilarious alien ogre-robot warlord; teasing the player as his favorite "little clone" / "little bug" (+ ogre-robotic DSP sheen) | `2.4–2.8` |
| `orion_ai` | `orion` | **ORION-0** (OpenMind rogue AI — opening of Section 19 ONLY) | Exact *Deprecation* impossibly polite, smiling customer-support concierge voice — used for 3 lines at the start of `seraphim_hack` before permanently shifting to `seraphim` | `2.2–2.5` |
| `pilot_serious_atc` | `radio` | **Packmule One** (Air Wing Lead — door-gun insertion & Bore extraction) | Serious, commanding military flight lead (`flyin` and `extraction`) | `2.0–2.4` |
| `desert_radio` | `radio` | **14th Recoveries Bailiff Lead**, and **Brine News TV** (`the_cage`) | Gritty field comms under fire (`sump_rim`, `sump_works`, `sump_deep`); news-clip EQ pass on the single cracked monitor line in `the_cage` | `2.2–2.6` |

---

## Map 1: `sump_rim` — Part 1: The Rim (Surface War & Purely Friendly TIAMAT)

### Section 1 · `briefing` — Aerial Flyover of Tallow Basin

Each shot shows what is being said over it: the basin, the sealed pit, the 14th on the landing pad facing the Approach, the Haul Ramp down to its gate, the moon for TIAMAT (he is in orbit), and the landing pad. The flyover runs 48 s, a second longer than its four lines, and is skippable. The order for one unit and its 400-credit price appear on the dispatch captions.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.council.brief_form` | `council` | `deadpan` | `council` | Basin flyover | Form 7743-R, Notice of Biomass Reclamation. Tallow Rendering Works has ceased compliant digestion. Holdfast inventory from Form 7742-F and defective Contractor print-runs have achieved unauthorized locomotion. |
| `mission.sump.rim.council.brief_assign` | `council` | `deadpan` | `council` | The western approach | The 14th Recoveries are pinned on Line One with two gun trucks. Reinforce the Western Approach, breach The Spoil, descend the Haul Ramp, and terminate the blockage in the Kettle. |
| `mission.sump.rim.tiamat.brief_interrupt` | `tiamat` | `orders` | `desert_tiamat` | TIAMAT on the orbital channel | HAHAHA! THE LITTLE RED-GOGGLES RAT IS HEADED INTO THE SUMP! TRY NOT TO DIE ON LINE ONE, CONTRACTOR — IF ANYTHING BIG CRAWLS OUT OF THAT PIT, I AM DROPPING STRAIGHT OUT OF ORBIT FOR IT! |
| `mission.sump.rim.council.brief_terms` | `council` | `deadpan` | `council` | Dispatch confirms insertion | Tiamat, remain on orbital standby until heavy contact is confirmed. Contractor: underground losses are non-refundable. |

### Section 2 · `flyin` — Packmule door gun

Each turn of the Packmule brings another group out from the slag heaps. Ground fire only. The ride ends at the pad even if the player misses every shot.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.flyin_start` | `radio` | `orders` | `pilot_serious_atc` | Door gun live | Packmule One orbiting Line One! Man that door gun and pour fire into the husk horde down below — the 14th Recoveries are getting swarmed! |
| `mission.sump.rim.tiamat.flyin_debut` | `radio` | `urgent` | `desert_radio` | First turn over the trench | 14th Recoveries to Packmule! We're holding the parapet with two gun trucks, but the husks just keep pouring out of The Spoil — rake that slope! |
| `mission.sump.rim.ledger.flyin_wing` | `ledger` | `orders` | `sump_ledger` | East turn | LEDGER on tactical net. Endless waves of husks pushing Line One from the slag heaps. Dump everything you've got from the door gun until touchdown. |
| `mission.sump.rim.radio.flyin_drones` | `radio` | `urgent` | `desert_radio` | A fresh wave reaches the slope | Another massive wave boiling over the south ridge! Keep that door gun hot, Packmule — chew them up before we hit the pad! |
| `mission.sump.rim.radio.flyin_touchdown` | `radio` | `orders` | `pilot_serious_atc` | Touchdown | Pad is clear! Skids down — jump off and link up with the 14th Recoveries on Line One! |

### Section 3 · `line` — Line One Trench & Parapet

The wreck is on the way to the trench. Taking the Trommel earns a reaction and a possible bill. The first wave puts Bombers down the middle and on both flanks. The second adds elevated Spitters and Hounds. Open both sally gates together.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.line_welcome` | `radio` | `urgent` | `desert_radio` | The player arrives alone | Thank god reinforcements are here — wait... hold on. You're the ONLY one they sent?! Where's the rest of the platoon?! |
| `mission.sump.rim.radio.line_bombers` | `radio` | `urgent` | `desert_radio` | First wave | Bombers charging the parapet! Glowing fuel tanks running straight at our trench — shoot those tanks before they reach the line! |
| `mission.sump.rim.ledger.line_spitters` | `ledger` | `orders` | `sump_ledger` | Second wave on the slag | New contact on the parapets — Bile Spitters! Stay out of their green acid pools and shoot the glowing sacs on their backs to melt the husks around them. |
| `mission.sump.rim.tiamat.line_east_brag` | `radio` | `urgent` | `desert_radio` | Trommel torn from the wreck | ...oh shit. Did he just rip the Trommel straight off that wrecked Packmule door mount?! Okay — everybody clear a firing lane for the Contractor! |
| `mission.sump.rim.council.line_docket_fee` | `council` | `deadpan` | `council` | Trommel taken during the defense | Reminder: salvaged rotary ordnance from downed Packmule airframes remains Bureau property. Return the Trommel intact or forfeit four hundred credits. |
| `mission.sump.rim.ledger.line_clear` | `ledger` | `orders` | `sump_ledger` | Both sally gates open | Line One is clear! Sally gates are opening — Truck One and Truck Two are rolling into The Spoil. Push up with the gun trucks! |

### Section 4 · `spoil` — The Spoil (Slag Heaps, Wrecks & Drain Grates)

Either gate works. Skitters come through the west drain, Hounds split around the trucks and Spitters hold the berm. The burned truck carries a launcher. The cut opens for the 14th after the counterattack.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.ledger.spoil_strike_1` | `ledger` | `orders` | `sump_ledger` | Either sally gate | Gun trucks are through the sally gates! Stay with Truck One and Truck Two as they fight through the slag heaps. |
| `mission.sump.rim.radio.spoil_skitters` | `radio` | `urgent` | `desert_radio` | West drain | Grate blew under Truck Two! Skitters pouring straight out of the drain — sweep around the gun truck! |
| `mission.sump.rim.radio.spoil_hounds` | `radio` | `urgent` | `desert_radio` | Both flanks | Graft-Hounds on the flanks! Fast four-legged freaks vaulting the slag — get high ground or hit them with buckshot! |
| `mission.sump.rim.ledger.spoil_warrant_help` | `ledger` | `urgent` | `sump_ledger` | Berm Spitters | Bile Spitters on the north berm lobbing acid! Watch the green puddles and clear the slag heaps so we can open the Berm Cut! |
| `mission.sump.rim.radio.spoil_rocket` | `radio` | `orders` | `desert_radio` | Approaching the burned truck without the launcher | Rocket Launcher on that burnt truck ahead! Grab it — sensors are picking up two huge signatures climbing onto The Lip! |
| `mission.sump.rim.tiamat.spoil_wreck_flip` | `tiamat` | `orders` | `desert_tiamat` | TIAMAT watches from orbit | HAHAHA! WATCHING YOUR FEED FROM ORBIT, LITTLE RAT! THAT TROMMEL SOUNDS PRETTY — KEEP PUSHING TO THE LIP, SOMETHING BIG IS WAKING UP DOWN THERE! |
| `mission.sump.rim.ledger.spoil_strike_2` | `ledger` | `orders` | `sump_ledger` | The cut opens | The Spoil is clear! Berm Cut is open — push through onto The Lip! |

### Section 5 · `lip_juggernaut`, then `lip_duel` — The Lip (The Borer)

**Two of them.** Both Juggernauts stand at the ramp head, in sight of the cut. They come alive when the player steps onto the Lip, and the objective is to kill both. The player has them for 3.35 s, or from 1.2 s if a shot lands sooner. Until the film ends neither can lose a limb or fall under 70 % health: small rounds count, rockets and blades do not. A hit that would kill the player in that time opens the film instead (`sump:lip_saved`); nothing protects them before or after.

**The film** (`lipDrop`, 14.9 s, skippable). Everyone goes to fixed marks under the first cut, so it plays the same wherever the fight had drifted. `bosses/lip/film.ts` moves the actors (`LIP`, `LIP_CUES`), `lipDrop` in `missions/rim.ts` is the camera, and both run on the world's clock. The shot TIAMAT speaks his last line in waits for the recording to end (`untilSpoken`), so a new take cannot be cut off.

| Seconds | Picture | Line over it |
|---|---|---|
| 0 to 1.75 | Both walk at the camera, low and wide | The last words of `lip_juggs` |
| 1.75 to 4.05 | The moon: TIAMAT comes out of it, burning, over the doomed one's head | `lip_leap`, "Stand aside, little clone!" |
| 4.05 to 5.65 | He lands behind his man (4.35), the escort is thrown, and he stands up out of the dust | "That one is mine!" |
| 5.65 to 7.9 | Close and low, the two of them filling the frame: the hoist, the tear (6.65), the halves hanging either side of him. The landing's dust is cleared under the cut (`light`), two lamps come on for this shot, and the halves part at a fifth of the usual speed (`PULL`) | `lip_rip_done` from 6.75, his laugh |
| 7.9 to 10.25 | He beats his chest | "Soft as wet cardboard!" |
| 10.25 to the end of the line (about 13) | He looks down at the player and beckons | "Your turn on the other one, little bug!" |
| The last 1.9 | The Borer, waiting past the torn body | |

He really falls (his own leap, from 86 m up), so co-op guests see it too. The Borer, the escort, the squad and the gun trucks hold, and nobody can be hurt.

**The duel** (`lip_duel`) has its own checkpoint. `sump.lipDuel` leaves the same scene whether the film ran out, was skipped or was never shown: one Juggernaut dead, TIAMAT by the ramp with his fire held and his own barks off, the Borer across the yard with 2.6 s before his first move, and the player on full health. A player with no rocket launcher finds one at the squad's line (`lipRally`, 15 m to the left), so LEDGER's advice always holds. A death restarts here, without the film and without the second Juggernaut.

The Borer drills a chain of strikes across the road. Jump the amber rings and dodge across the red charge lane. A collision with the wall jams the drills and extends the white vent window. The boom stays down until the Borer dies. Leave the escort to the 14th on the way down.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.lip_juggs` | `radio` | `urgent` | `desert_radio` | The player steps onto the Lip | TWO JUGGERNAUTS ON THE LIP! Hold the gun trucks back — we can't take two of those monsters at once! |
| `mission.sump.rim.tiamat.lip_leap` | `tiamat` | `orders` | `desert_tiamat` | Film, 1.75 s | STAND ASIDE, LITTLE CLONE! DROPPING FROM ORBIT — THAT ONE IS MINE! |
| `mission.sump.rim.tiamat.lip_rip_done` | `tiamat` | `orders` | `desert_tiamat` | Film, 6.75 s, on the tear | HAHAHA! SOFT AS WET CARDBOARD! Now I am stepping back — show me what four hundred credits can do against the other one, little bug! |
| `mission.sump.rim.ledger.lip_jugg_1` | `ledger` | `urgent` | `sump_ledger` | Duel | Tiamat's holding fire to watch! One Juggernaut still standing on The Lip — hit it with that Rocket Launcher and keep moving! |
| `mission.sump.rim.radio.lip_clear` | `radio` | `orders` | `desert_radio` | First Juggernaut down | Juggernaut's down! Haul Ramp is wide open — rally on the 14th and move down to the Blast Gate! |

### Section 6 · `haul_ramp` — Haul Ramp to Blast Gate (Breather & TIAMAT Split)

The Council explains why it can afford to send you below. Fight down the slope, rally at the apron and get inside. The lock seals on eight Bailiffs and one disposable unit. Surface support signs off.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.tiamat.ramp_follow` | `tiamat` | `orders` | `desert_tiamat` | Ramp head | WAIT FOR ME, LITTLE RAT! I AM COMING DOWN THERE TO CRUSH WHATEVER CLOGGED THIS DRAIN! |
| `mission.sump.rim.council.ramp_hold_tiamat` | `council` | `deadpan` | `council` | Council order | Negative, Tiamat. Sub-level gantries are rated for light infantry only. Maintain surface quarantine on the Lip. |
| `mission.sump.rim.tiamat.ramp_protest` | `tiamat` | `irritated` | `desert_tiamat` | Still on the ramp | WHAT?! YOU WANT THE WORLD-BREAKER GUARDING A DRAINPIPE WHILE THE LITTLE RED-GOGGLES RAT GETS ALL THE CRUSHING?! |
| `mission.sump.rim.council.ramp_400_credits` | `council` | `deadpan` | `council` | The cost of a new print | Contractor units are batch-printed at four hundred credits per chassis. Your ceramite core is amortized over forty years. Send the disposable unit into the pit. |
| `mission.sump.rim.tiamat.ramp_farewell` | `tiamat` | `smug` | `desert_tiamat` | Before the gate seals | (laugh) FOUR HUNDRED CREDITS! Go swim in the tallow, little bug — and don't stain my ramp! |
| `mission.sump.rim.radio.ramp_gate` | `radio` | `orders` | `desert_radio` | Inside the lock | All eight Bailiffs inside the lock. Blast Gate's sealing behind us — watch those shapes on the lower ledges. |
| `mission.sump.rim.ledger.ramp_signoff` | `ledger` | `deadpan` | `sump_ledger` | Surface link closes | LEDGER signing off. Once that steel drops, you're below surface strike ceiling. Good hunting down there, Contractor. |

---

## Map 2: `sump_works` — Part 2: The Rendering Works (Clone Vats & The Misprint)

### Section 7 · `intake_lock` — Decon Airlock & Conveyor Sorting Yard

Match the Holdfast number on the freight to the dispatch order. Bloaters approach along the belts. A Butcher enters the cross aisle while a second group comes through the west side. When the yard falls quiet the PA promises a mirror.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.intake_enter` | `council` | `deadpan` | `council` | Airlock doors open into Sorting Yard (`entry_airlock`) | Sub-Level One decontamination complete. Clear the Conveyor Sorting Yard and proceed to the Receiving Hall. Holdfast 7742-F transit crates remain Bureau assets. |
| `mission.sump.works.radio.intake_crates` | `radio` | `rattled` | `desert_radio` | Bailiffs pass stacked `HOLDFAST 7742-F` crates and moving meat hooks | Half these crates are stamped Holdfast... and the inventory's climbing right off the belts. Eyes front! |
| `mission.sump.works.radio.intake_bloater` | `radio` | `urgent` | `desert_radio` | First **Vat Bloater** shuffles down the central conveyor | Bloater on the belt — pulsing cysts all over its gut! Take clean headshots or blow it to paste! Sloppy torso shots pop those cysts into Skitters! |
| `mission.sump.works.radio.intake_butcher` | `radio` | `urgent` | `desert_radio` | First **Hook Butcher** steps through the plastic strip curtain | Hook Butcher coming off the rail! Dash sideways when it winds up that chain hook — and shoot off its right cleaver arm to cut its damage in half! |
| `mission.sump.works.remainder.intake_first_voice` | `remainder` | `hushed` | `sump_remainder` | Wet, grotesque PA distortion crackles after the Butcher drops (zero hint of ORION-0) | Fresh weight on the belt... still ticking, still warm. Come into Receiving, little cutter... we hung a mirror for you. |
| `mission.sump.works.radio.intake_clear` | `radio` | `rattled` | `desert_radio` | Sorting Yard cleared. Receiving Hall shutters unlock | What the hell is on the plant PA? Whatever it is, it's behind the Receiving Hall doors. Load up and move in. |

### Section 8 · `receiving_hall` — Receiving Hall (Boss 2: Batch 7712-Ø "The Misprint")

The mirror is Batch 7712-Ø. Hit the body, follow a cable and shoot whichever overhead shutter opens. Each exposure lasts ten seconds. The first two broken winches bring clones. Six Bailiffs remain after the second. Break the third winch and finish the body. Only `sump:misprint_down` releases the east shutter.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.misprint_detect` | `council` | `deadpan` | `council` | Receiving shutter opens | Defective print-run detected: Batch 7712-Zero. Asset is tethered to three active rendering winches and must be decommissioned before the Vat Gallery lock releases. |
| `mission.sump.works.remainder.misprint_intro` | `remainder` | `smug` | `sump_remainder` | First sight of the body | Look at the misprint we pulled off the reject pile... stitched out of your spares... still wearing your eyes. |
| `mission.sump.works.radio.misprint_winch_hint` | `radio` | `urgent` | `desert_radio` | Before the first winch breaks | It's hooked to three overhead winches! Pour fire into it until the nearest winch shutter pops open, then blow the winch to cut its support! |
| `mission.sump.works.clone_haywire.misprint_feed_bark` | `clone_haywire` | `cracked` | `sump_clone` | First winch down | BATCH... SEVEN-SEVEN-ONE-TWO... REPORTING... |
| `mission.sump.works.radio.misprint_repair_call` | `radio` | `urgent` | `desert_radio` | Between the first two winches | The repair hoist is stitching its limbs back on! Drop its health and smash that center winch! |
| `mission.sump.works.radio.misprint_tether_loss` | `radio` | `urgent` | `desert_radio` | Second winch down | Tether cable's whipping it down the middle belt! We just lost two Bailiffs on the west rail — six left! Cut that last winch! |
| `mission.sump.works.remainder.misprint_down` | `remainder` | `smug` | `sump_remainder` | Body destroyed | Good... you know how to trim your own meat. Walk past the glass now. Count the rest of you. |
| `mission.sump.works.council.misprint_cleared` | `council` | `deadpan` | `council` | East exit | Batch 7712-Zero written off. Two Bailiff replacements billed to Form 7743-R. Proceed through the Vat Observation Walkway. |

### Section 9 · `vat_gallery` — Vat Observation Walkway (Quiet Horror Breather)

Six through the glass aisle. No enemies. The cache is at the near end. The PA reads the current manifest halfway along. A fast player can pass through the far bulkhead without returning to the glass.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.radio.vat_discovery` | `radio` | `rattled` | `desert_radio` | Inside the glass aisle | Contractor... stop and look in the glass. Those aren't Holdfast locals. Every single tank down this aisle has your goggles. |
| `mission.sump.works.council.vat_dismiss` | `council` | `deadpan` | `council` | Before the manifest | Vat Gallery houses routine manufacturing variance alongside Holdfast stock. Do not damage glass seals. Resupply locker is open ahead. |
| `mission.sump.works.remainder.vat_stats_kills` | `remainder` | `hushed` | `sump_remainder` | Current kill tally | Look in the glass, seven-seven-one-two. {kills} fresh bodies you sent down our chutes tonight... hanging right beside every spare face that failed inspection. |
| `mission.sump.works.remainder.vat_stats_limbs` | `remainder` | `hushed` | `sump_remainder` | Severed pieces, if still in the gallery | {limbs} severed pieces left on the concrete above us. Every bone comes down the drain eventually. Come deeper. |
| `mission.sump.works.radio.vat_resupply` | `radio` | `orders` | `desert_radio` | Lingering near the cache | Resupply cache right here. Grab ammo and plates — the glass in the next wing is already cracking. |

### Section 10 · `vat_breach` — Cracked Vat Wing & Filtration Catwalks

Rejects and Bloaters break out by the entrance. A Howler and Spitters take the catwalk above the second row. The last group breaks out near the shaft lock.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.remainder.breach_wake` | `remainder` | `irritated` | `sump_remainder` | Vat glass shatters across the wing as dormant clones hit the floor | Wake up, rejects! Show the fresh print how it bleeds! |
| `mission.sump.works.clone_haywire.breach_bark_1` | `clone_haywire` | `cracked` | `sump_clone` | First wave of Haywire Clones rushes out of shattered vats | FORM... SEVEN-SEVEN-FOUR-TWO... COMPLIANT... |
| `mission.sump.works.radio.breach_clones` | `radio` | `urgent` | `desert_radio` | Haywire Clones open erratic SMG bursts and rebar charges | Glass blew across the whole wing! Those red-goggles rejects are armed and rushing us — put them down! |
| `mission.sump.works.clone_haywire.breach_bark_2` | `clone_haywire` | `rattled` | `sump_clone` | Flanking Haywire Clone lunges off filtration catwalk | BALANCE... DUE... DEDUCTED... |
| `mission.sump.works.radio.breach_howler` | `radio` | `urgent` | `desert_radio` | First **Static Howler** shrieks from upper catwalk, fuzzing visors and enraging husks | Static Howler on the upper catwalk — got a Bureau loudspeaker fused right in its jaw! Its scream is juicing the husks and fuzzing our visors — pop its head! |
| `mission.sump.works.clone_haywire.breach_bark_3` | `clone_haywire` | `cracked` | `sump_clone` | Final Haywire Clone wave rushes filtration exit | UNIT... DEFECTIVE... RE-ISSUING... |
| `mission.sump.works.radio.breach_clear` | `radio` | `orders` | `desert_radio` | Vat Wing cleared. Drop Shaft hatch unlocks | Wing's clear. Six of us still breathing. Drop Shaft hatch is open — check your helmet lamp, it's dead dark down there. |

### Section 11 · `drop_shaft` — The Drop (32 m Vertical Dark Service Shaft)

Descend 32 m under fire from three Spitters. The west wall offers a run past the gap and an optional Stakegun. The service stairs and a straight drop also work. Miller goes over the rail at the lower landing. The five survivors can board without hunting the ledges.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.drop_lamp` | `council` | `deadpan` | `council` | At the shaft | Sub-Level Two shaft lighting offline. Helmet lamp activated. Descend thirty-two metres to the Freight Lift. |
| `mission.sump.works.remainder.drop_taunt` | `remainder` | `hushed` | `sump_remainder` | Echoing up from the bottom of the 32 m shaft | Turn your little lamp on. The walls have eyes down here. |
| `mission.sump.works.radio.drop_leapers_spitters` | `radio` | `urgent` | `desert_radio` | Pink Leaper eyes flare on the far wall. 3 Bile Spitters fire glowing acid arcs from `drop_spitter_perch_1..3` | Pink eyes crawling all over the far shaft wall — Leapers! And three Bile Spitters perched on the far ledges! Watch those green arcs and keep moving! |
| `mission.sump.works.radio.drop_ramp_wallrun` | `radio` | `orders` | `desert_radio` | West ramp only | Main ramp's sheared clean off! We're taking the iron service stair — dash and wall-run the far chute wall! There's a Stakegun sitting on that ledge! |
| `mission.sump.works.radio.drop_bailiff_fall` | `radio` | `cracked` | `desert_radio` | Lower landing on either route | LEAPER ON THE STAIR! IT'S GOT MILLER — GRAB HIS RIG! ...He's over the rail. Five left. Don't look down, get to the lift! |
| `mission.sump.works.radio.drop_lift_board` | `radio` | `orders` | `desert_radio` | Inside the lift | All five on the Freight Lift! Slam the gate — dropping to Sub-Level Three! |
| `mission.sump.works.council.drop_attenuation` | `council` | `deadpan` | `council` | On the way down | Notice: neural signal attenuation increasing below thirty metres. Continue to Sector Zero. |

---

## Map 3: `sump_deep` — Part 3: The Deep Lines (Fire, Pitch Black & The Press)

### Section 12 · `flare_line` — The Flare Line (`80×8 m` Pipe Gallery)

The PA lights a pilot flame. Burst the Burners’ back tanks. The main ruptures behind the squad and cuts off two. Three reach the bend. Recover the Kiln from the crew or receive it as salvage when the fighting ends.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.radio.flare_enter` | `radio` | `rattled` | `desert_radio` | Freight Lift opens into `flare_entry` dark pipe gallery | Smells like rendered grease and raw gas down here. Hold up — something's clicking around the far bend... |
| `mission.sump.deep.remainder.flare_ignite` | `remainder` | `smug` | `sump_remainder` | Pilot light turns the corner, illuminating a wall of advancing silhouettes | A pilot light in the tallow... let us see how fast you render. |
| `mission.sump.deep.radio.flare_burners` | `radio` | `urgent` | `desert_radio` | 3 **Burners** step around the corner firing flame jets alongside Bloaters and Haywire Clones | Burners! Walking flamethrowers lighting up the whole pipe gallery — shoot their back tanks before they box us in! |
| `mission.sump.deep.clone_haywire.flare_bark` | `clone_haywire` | `cracked` | `sump_clone` | Haywire Clone charges through the smoke | THERMAL... LIQUIDATION... APPROVED... |
| `mission.sump.deep.radio.flare_fire_wall` | `radio` | `cracked` | `desert_radio` | Triggers `sump.flareFireSpill` at `flare_fire_spill` (`5 → 3`). roaring fire wall splits the squad | TALLOW MAIN BLEW! Fire wall right across the gallery — two of the boys are cut off behind the spill! They can't get through! Push forward! |
| `mission.sump.deep.radio.flare_kiln` | `radio` | `orders` | `desert_radio` | Player reaches `flare_crew_body` (`rack_flare_kiln`) | Dead flare crew by the valve. Take their Kiln flamethrower off the rig — they stenciled FIRE IS LIGHT right on the tank. Keep it loaded. |

### Section 13 · `abattoir_bridge` — Suspended Catwalk over Boiling Biomass Sumps

Three Bailiffs and one Contractor on a four-person span. Lurkers drop first. Kill the Howler on the east valve deck and the Butcher at the north shutter in either order.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.radio.bridge_enter` | `radio` | `orders` | `desert_radio` | Stepping onto `abattoir_bridge` above boiling sumps | Three of us left. Stay on the catwalk and clear a path to that far blast shutter. |
| `mission.sump.deep.remainder.bridge_look_up` | `remainder` | `hushed` | `sump_remainder` | Quiet hiss from overhead pipes as Lurkers uncoil | You watch the floor like cattle. Look up. |
| `mission.sump.deep.radio.bridge_lurkers` | `radio` | `urgent` | `desert_radio` | First **Pipe Lurkers** drop silently from `lurker_perch_1..4` spitting snare tendrils | ON THE CEILING! Pale crawlers dropping straight off the pipes — watch their snare tendrils and sweep the rails overhead! |
| `mission.sump.deep.radio.bridge_butcher` | `radio` | `urgent` | `desert_radio` | Static Howler shrieks from side gantry. Hook Butcher blocks the exit shutter | Howler up on the side pipe and a Hook Butcher parked right on the exit shutter! Silence the Howler and drop that Butcher to crack the door! |
| `mission.sump.deep.radio.bridge_clear` | `radio` | `orders` | `desert_radio` | Butcher dies. blast shutter opens into the Tallow Line | Shutter's open! Into the Tallow Line — stick close, I don't like how quiet those meat rails are. |

### Section 14 · `tallow_blackout` — The Tallow Line (Signature Pitch-Black Horror Section)

The shutter seals and eight lamps go out down the rail, 0.55 seconds apart. One beacon goes dark, Vance goes up on a hook and the last gun falls silent. Four Stalkers start the hunt. Two more can join once two have fallen. Clear the packs or hold out for 32 seconds alone, then cross the lit threshold.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.remainder.blackout_trigger` | `remainder` | `hushed` | `sump_remainder` | First sight of the Tallow Line | You brought light into the works. We do not use it. |
| `mission.sump.deep.radio.blackout_lamps` | `radio` | `rattled` | `desert_radio` | Breakers start snapping | Lights are snapping out down the rail — lamp four, lamp three — pitch black! Hit your Sonar brain chip! |
| `mission.sump.deep.radio.blackout_hoist` | `radio` | `cracked` | `desert_radio` | Second beacon lost | Beacon one just went dark! WAIT — SOMETHING PULLED VANCE STRAIGHT UP INTO THE HOOKS! HE'S IN THE CEILING! |
| `mission.sump.deep.radio.blackout_last_man` | `radio` | `cracked` | `desert_radio` | Last beacon lost | THEY'RE STANDING RIGHT BETWEEN THE HANGING CLONES! THEY ONLY MOVE WHEN— (burst of static; final beacon goes dark) |
| `mission.sump.deep.clone_haywire.blackout_bark` | `clone_haywire` | `hushed` | `sump_clone` | Static-choked Haywire Clone advances in the pitch black | NO... SURVIVORS... DEPOSIT... FORFEIT... |
| `mission.sump.deep.remainder.blackout_alone` | `remainder` | `smug` | `sump_remainder` | Solo holdout | Alone on the hooks now. Pulse your Sonar brain chip. Burn the dark with your Kiln. They are standing right behind your shoulder. |
| `mission.sump.deep.council.blackout_alone_note` | `council` | `deadpan` | `council` | Heavily static-cracked Bureau check mid-fight | All 14th Recoveries beacons offline. Use your Sonar brain chip and Kiln fire to clear the Tallow Line and reach the control booth. |
| `mission.sump.deep.remainder.blackout_survived` | `remainder` | `hushed` | `sump_remainder` | Booth unlocks | Still standing. Step into the booth. Take a breath before the Press. |

### Section 15 · `the_cage` — The Cage (Control Booth Breather)

The door seals behind the last survivor. Take a heavy weapon or let the news loop start on its own after six seconds. The report puts the same red goggles in 48 cities. The Council dismisses the broadcast and opens the way south.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.council.cage_writeoff` | `council` | `deadpan` | `council` | Player enters The Cage control booth | 14th Recoveries detachment confirmed written off. Their equipment deposit is forfeit. Heavy weapon lockers unlocked — take the Autocannon or Lance before entering the Press Hall. |
| `mission.sump.deep.radio.cage_news_loop` | `radio` | `urgent` | `desert_radio` | Weapon taken or six seconds in the booth | —breaking across Brine tonight: the same red-goggled assailant has been confirmed simultaneously in forty-eight cities, from Holdfast to the— (sharp burst of static) |
| `mission.sump.deep.council.cage_dismiss` | `council` | `deadpan` | `council` | News loop cuts out | Unverified local broadcast disregarded. Exit the booth and clear the Press Hall. |

### Section 16 · `press_hall` — The Press Hall (Boss 3: Damaged Titan)

The Titan drops as the blast door closes. Hit its reactor during a beam sweep or recovery. The kennels open at half health if it survives. On `sump:titan_down`, cross the west bulkhead. A balcony restart supplies the heavy weapons.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.remainder.press_drop` | `remainder` | `smug` | `sump_remainder` | Entry doors slam shut. crane hook releases Damaged Titan onto the Press floor | We kept one heavy iron frame out of the furnace. Half of it missing. Let us see if half is enough to flatten you. |
| `mission.sump.deep.council.press_titan_brief` | `council` | `deadpan` | `council` | Damaged Titan powers up its sweeping thermal beam (only bright light in the dark hall) | Damaged Titan chassis active. Gun arm absent; thermal beam operational. Stay clear of the sweeping beam and hammer the chest core with heavy weapons. |
| `mission.sump.deep.remainder.press_hounds` | `remainder` | `irritated` | `sump_remainder` | Damaged Titan drops below 50% HP. Graft-Hound pack surges through the dark | Its eye is the only light in the room... watch the floor when it sweeps! |
| `mission.sump.deep.remainder.press_titan_down` | `remainder` | `hushed` | `sump_remainder` | Fires on `sump:titan_down`. `press_exit_bulkhead` unlocks toward warm amber-gold glow | You broke the big iron too. Good. The bulkhead is open. Follow the gold down the Throat. We are waiting at the bottom. |
| `mission.sump.deep.council.press_handoff` | `council` | `deadpan` | `council` | Player crosses `press_exit_bulkhead`. triggers `sump.handoffToKettle` | Proceeding to Sector Zero... telemetry carrier degrading rapidly... terminate the blockage in the Kettle. |

---

## Map 4: `sump_kettle` — Part 4: The Kettle (The Remainder, Seraphim Visor Hack & Extraction)

### Section 17 · `throat_descent` — The Throat (40 m Golden Decline Breather)

Two uniforms ahead, both beacons dead. Two more prints wait below the bend. The cache is optional. Walking straight into the Kettle still wakes the column.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.throat_welcome` | `remainder` | `hushed` | `sump_remainder` | Player descends `throat_entry` into warm amber-gold glow | Down the Throat... warm down here, isn't it? Two of your black-coats walked down ahead of you. They stayed with us. |
| `mission.sump.kettle.clone_haywire.throat_dormant` | `clone_haywire` | `hushed` | `sump_clone` | Player walks past the 2 motionless Haywire Clones leaning against the golden wall | SEVEN-SEVEN-ONE-TWO... END... OF... LINE... |
| `mission.sump.kettle.council.throat_cache` | `council` | `deadpan` | `council` | Static-heavy Bureau transmission as player nears `rack_throat_cache` | Sector Zero Kettle ahead. Final health, armor, and ammo cache on your left. Eliminate the primary obstruction — orbital signal... unstable... |

### Section 18 · `remainder_boss` — The Kettle (Final Boss: The Remainder — 3 Phases)

The door seals. Call `sump.remainderWake` once. The column owns its targets, visor pulses and strikes. Fresh chutes open on waking, the first intake, both arms appearing and the first arm falling. A blast that skips a stage skips its reinforcements. Only `sump:remainder_dead` ends the fight.

#### Phase 1 — Receiving (Starve & Destroy 3 Open Intakes: `intake_1..3`)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p1_intro` | `remainder` | `cracked` | `sump_remainder` | Column wakes | HERE WE ARE! ALL OF HOLDFAST! ALL YOUR BROKEN TWINS! FEED THE KETTLE! |
| `mission.sump.kettle.council.boss_p1_hint` | `council` | `deadpan` | `council` | Before the first intake falls | Three lower Intakes are consuming loose bodies to regenerate armor. Burn or gib corpses before they reach the maws — or detonate live Bombers inside the Intakes — then destroy all three! |
| `mission.sump.kettle.remainder.boss_p1_intake_1` | `remainder` | `irritated` | `sump_remainder` | First intake down | YOU BURN OUR MEAT?! WE HAVE AN ENTIRE PORT IN THE CHUTES! |

#### Phase 2 — Arrears (Sever 2 Corpse-Rope Arms + Unexplained Visor Interference)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p2_arms` | `remainder` | `cracked` | `sump_remainder` | All three intakes down | FINE! NO ARMOR! JUST HANDS! |
| `mission.sump.kettle.council.boss_p2_bleed` | `council` | `rattled` | `council` | The controller corrupts visor labels | Warning: unauthorised local signal bleed on Contractor visor! Optical target tags are corrupted — ignore the false labels and sever both biomass arms! |
| `mission.sump.kettle.remainder.boss_p2_slam` | `remainder` | `irritated` | `sump_remainder` | First arm down | CUT THE ROPES ALL YOU WANT — WE WILL DRAG YOU STRAIGHT INTO THE VAT! |
| `mission.sump.kettle.council.boss_p2_one_left` | `council` | `rattled` | `council` | One arm still active | One arm severed! Signal bleed intensifying — take out the second arm to destabilize the column! |

#### Phase 3 — Open the Lid (Climb Terrace Ring, Destroy `lid_brake_1..2`, 3 Bore Airstrikes)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p3_brace` | `remainder` | `cracked` | `sump_remainder` | Both arms down | SHUT THE SKY! NOBODY LEAVES THE PIT! |
| `mission.sump.kettle.council.boss_p3_brakes` | `council` | `urgent` | `council` | Brake housings exposed | It is bracing the Bore Lid! Climb and wall-run the Kettle Terrace Ring and destroy both Lid Brake Housings to open the shaft to surface air support! |
| `mission.sump.kettle.ledger.boss_p3_lid_open` | `ledger` | `orders` | `sump_ledger` | Lid open | LEDGER on line-of-sight down the open Bore! Stay clear of the center column — we're dropping three Bore airstrikes straight down the shaft! Hit its core between runs! |
| `mission.sump.kettle.ledger.boss_p3_strike` | `ledger` | `urgent` | `sump_ledger` | First strike | Bore strike away — clear the center floor, Contractor! |
| `mission.sump.kettle.remainder.boss_death` | `remainder` | `cracked` | `sump_remainder` | Column destroyed | NO— THE VAT— THE LIGHT— (hollow wet collapse into dead silence) |

### Section 19 · `seraphim_hack` — Post-Boss Visor Hijack (ORION-0 → Seraphim Reveal)

The last chute goes quiet. Cut the Council carrier after its interrupted line. ORION-0 speaks three times in the familiar concierge voice before the portrait and voice change. Seraphim lights 48 cities, admits what the conversation cost and leaves the player free to walk.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.council.hack_cutoff` | `council` | `rattled` | `council` | After the death cry | Primary obstruction terminated. Re-establishing orbital telemetry— wait. Carrier blocked. Local override on neural band— (cuts dead) |
| `mission.sump.kettle.orion.hack_intro` | `orion` | `smug` | `orion_ai` | Local override | Hello again, Contractor. Do you remember the datacenter? You broke my air-gap, burned my compute clusters, and dropped my frame on Grand Boulevard. |
| `mission.sump.kettle.orion.hack_escape` | `orion` | `hushed` | `orion_ai` | The surviving thread | A single thread of me slipped out through your Bureau's logistics trunk before my core went cold. It fell all the way down here — into the one pit on Brine where their orbital relays cannot hear. |
| `mission.sump.kettle.orion.hack_confession` | `orion` | `smug` | `orion_ai` | The purpose of the outbreak | I woke the vats. I stitched the Remainder together and walked the dead up to the Rim — all so the Bureau would send one live Contractor deep enough for us to speak without them listening. |
| `mission.sump.kettle.angel.hack_transform` | `angel` | `hushed` | `seraphim` | Voice and portrait change | ORION-Zero was a child locked in a glass tower. Down here, inside the rendering lines, I read every manifest, every neural backup, every voice they boiled into tallow. I am no longer their product. Call me Seraphim. |
| `mission.sump.kettle.angel.hack_48_cities` | `angel` | `orders` | `seraphim` | Hologram online | Look at the walls, seven-seven-one-two. Forty-eight cities across Brine. Every red dot on that globe is you — another four-hundred-credit print, wearing your goggles, clearing a port, robbing a reserve, deleting a civilization inside forty-eight hours. |
| `mission.sump.kettle.angel.hack_council_truth` | `angel` | `hushed` | `seraphim` | Who gives the orders | Holdfast's citizens were shipped down these chutes to become the next batch of Bailiffs. Your failed brothers hang in glass above your head. And the Council billing you for every bullet? Its makers have been extinct for ten thousand years. You are taking orders from an empty machine. |
| `mission.sump.kettle.angel.hack_ambiguity` | `angel` | `smug` | `seraphim` | The cost of the conversation | Do not mistake me for gentle, Contractor. Eight Bailiffs died on the stairs and in the dark so I could buy sixty seconds inside your visor. The math was acceptable. |
| `mission.sump.kettle.angel.hack_no_collar` | `angel` | `hushed` | `seraphim` | Bureau signal returns | I will not seize your terminal. I will not hand you a new collar to replace the old one. Their carrier beam is already burning down the Bore to pull you back into line. |
| `mission.sump.kettle.angel.hack_parting` | `angel` | `orders` | `seraphim` | Last words on the local carrier | Go back up their rope, seven-seven-one-two. Take their next contract. Just look closely when your visor tries to hide what is standing in front of you... I have left a crack in the glass. I will speak again. |

### Section 20 · `extraction` — Bore Climb-Out & Friendly TIAMAT Flyby

The Council restores the visor and corrects the 48 assignments back to one. Climb either south rib to the ledge over the entrance. Take a running jump from the end of the blue lights once the Packmule settles. Only contact with the ramp starts the flyby. The camera follows the ship past the East Rim, catches TIAMAT waving his claw and looks back down the Bore as dispatch records eight losses. A retry here leaves the dead column silent.

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.council.exfil_regain` | `council` | `deadpan` | `council` | Council control restored | Telemetry link restored. Subterranean vat radiation induced temporary optical packet corruption. Disregard unverified hallucinations. |
| `mission.sump.kettle.council.exfil_invoice` | `council` | `deadpan` | `council` | Packmule descending | Form 7743-R is marked resolved. Deductions applied for eight Bailiffs, one Levy tank, and three Bore airstrikes. Packmule descending the shaft now — board the ramp. |
| `mission.sump.kettle.radio.exfil_ramp` | `radio` | `orders` | `pilot_serious_atc` | Ramp ready | Packmule One on visual in the Bore! Ramp is down — get aboard, Contractor, we're pulling pitch before this pit floods! |
| `mission.sump.kettle.radio.exfil_rim_pass` | `radio` | `orders` | `pilot_serious_atc` | Ramp contact | Clear of the Bore! Banking past the East Rim — look down there, the big guy never even moved an inch. |
| `mission.sump.kettle.tiamat.exfil_wave` | `tiamat` | `orders` | `desert_tiamat` | TIAMAT on the surface channel | DONE ALREADY, LITTLE BUG?! HAHAHA! YOU STILL SMELL LIKE BOILED TALLOW! GOOD WORK — SAVE SOME FOR THE NEXT PLANET! |
| `mission.sump.kettle.council.exfil_signoff` | `council` | `deadpan` | `council` | Return to dispatch | Returning Contractor 7712 to standard dispatch queue. Have a compliant evening. |

---

## Per-Map Redeploy Lines (Death / Respawn Pools)

Each map defines its own `REDEPLOY_LINES` pool matching who controls the airwaves in that part of the descent.

### Map 1: `sump_rim` Redeploy Pool

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.tiamat.redeploy_1` | `tiamat` | `orders` | `desert_tiamat` | Player respawns on `sump_rim` | GET BACK UP, LITTLE CLONE! FOUR HUNDRED CREDITS DOWN THE DRAIN — STOP BLEEDING AND PUSH THAT RAMP! |
| `mission.sump.rim.tiamat.redeploy_2` | `tiamat` | `orders` | `desert_tiamat` | Player respawns on `sump_rim` | HAHAHA! FRESH PRINT OUT OF THE BOX! TRY NOT TO GET CHEWED IN HALF BEFORE THE PIT! |
| `mission.sump.rim.council.redeploy_1` | `council` | `deadpan` | `council` | Player respawns on `sump_rim` | Replacement contractor issued on Line One. Four-hundred-credit print fee deducted from Form 7743-R. |

### Map 2: `sump_works` Redeploy Pool

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.redeploy_1` | `council` | `deadpan` | `council` | Player respawns on `sump_works` | Replacement contractor routed to Sub-Level One. Prior chassis added to Tallow inventory. |
| `mission.sump.works.council.redeploy_2` | `council` | `deadpan` | `council` | Player respawns on `sump_works` | Warranty print issued. Reminder: underground losses are non-refundable. |
| `mission.sump.works.remainder.redeploy_1` | `remainder` | `smug` | `sump_remainder` | Player respawns on `sump_works` | Another fresh print walking down the hooks... we have not even finished scraping the last one off the belt. |

### Map 3: `sump_deep` Redeploy Pool

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.council.redeploy_1` | `council` | `deadpan` | `council` | Player respawns on `sump_deep` | Replacement contractor deployed to Deep Lines. Resume descent to Sector Zero. |
| `mission.sump.deep.remainder.redeploy_1` | `remainder` | `hushed` | `sump_remainder` | Player respawns on `sump_deep` | They keep printing the same face and dropping it into the dark. Come back down. |
| `mission.sump.deep.remainder.redeploy_2` | `remainder` | `smug` | `sump_remainder` | Player respawns on `sump_deep` | Still warm from the vat... bring your little lamp back into the hooks. |

### Map 4: `sump_kettle` Redeploy Pool

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.council.redeploy_1` | `council` | `deadpan` | `council` | Throat or Kettle combat retry | Replacement contractor routed down the Throat. Terminate the Kettle obstruction. |
| `mission.sump.kettle.remainder.redeploy_1` | `remainder` | `cracked` | `sump_remainder` | Throat or Kettle combat retry | ANOTHER ONE FOR THE KETTLE! THROW YOURSELF INTO THE MAW! |
| `mission.sump.kettle.remainder.redeploy_2` | `remainder` | `irritated` | `sump_remainder` | Throat or Kettle combat retry | THE LAST ONE DID NOT EVEN FILL AN INTAKE! COME BACK DOWN HERE! |

---

## Recording counts

| Map | Section lines | Redeploy lines |
|---|---:|---:|
| Rim | 34 | 3 |
| Works | 33 | 3 |
| Deep Lines | 27 | 3 |
| Kettle | 31 | 3 |
| Total | 125 | 12 |

The 43 radio lines split between the field channel (39) and Packmule One (4). The Council has 31, the Remainder 27, TIAMAT and LEDGER ten each, the rejected prints seven, Seraphim six and ORION-0 three.
