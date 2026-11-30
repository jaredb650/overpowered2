# Mission 8 Script — The Sump (`Form 7743-R`)

**Status:** Stage 0 complete — ready for owner sign-off (Lane N1).
**Canon & Handshake Sources:** `docs/campaign/STORY.md`, `docs/proposals/sump-plan.md`, `docs/proposals/sump-attack-plan.md`, `src/campaign/sump/ids.ts`, `docs/notes/voices.md`.
**Structure:** 4 chained maps (`sump_rim` → `sump_works` → `sump_deep` → `sump_kettle`), **20 sections** matching `SUMP_SECTIONS` in `src/campaign/sump/ids.ts`, plus per-map redeploy lines.

> **Writing & Canon Lock**
> - **TIAMAT (`tiamat`) is 100% friendly** across Part 1 (Sections 1–6) and the closing flyby in Section 20. Never hostile here; separated across the 18 m slurry trench on the East Rim so he never steals your gunfights, while flexing godlike power by leaping 45 m to rip Juggernaut #2 in half.
> - **No Commander Reissued:** Section 8 (`receiving_hall`) features **Batch 7712-Ø ("The Misprint")** on 3 crane winches (`FEED`, `REPAIR`, `TETHER`).
> - **Drop Shaft (`drop_shaft`):** Perched **Bile Spitters** on far ledges (`drop_spitter_perch_1..3`) — **no Hive Snipers**.
> - **The Remainder (`remainder`)** uses a totally unrecognizable monstrous/zombified voice (`sump_remainder`) throughout Parts 2–4 and the entire Kettle boss fight (`remainder_boss`) — **zero hints of ORION-0** before Section 19.
> - **ORION-0 → Seraphim transition (`seraphim_hack`):** After The Remainder dies and every husk collapses in unison, **ORION-0 speaks first** in its saved `orion_ai` voice to introduce itself and confess it woke the vats; then the Biblical Seraphim portrait unfolds and the voice shifts permanently to the brand-new **`seraphim`** voice (`angel`). It does **not** hijack your Contract Terminal or order you around; moral ambiguity stays razor-sharp.
> - **Council recovery (`extraction`):** The Council punches its carrier beam down the open Bore, snaps your HUD back to Bureau grey/crimson, writes off the visor hack as subterranean vat radiation optical packet corruption, and puts you back in the normal contract queue (`uncompliant = false`, `seraphimSeeded = true`).

---

## Breeze TTS 2 Voice Design Brief

### 4 Brand-New Voices (Designed & Saved in Lane N10)

All 4 new voices are designed locally in Breeze TTS 2 (`docs/notes/voices.md`), with 1–2 short preview clips approved by the owner before batch generation. Never push `cfg_scale` past `3.0`.

| Voice ID (`SUMP_VOICES`) | Speaker ID (`SUMP_SPEAKERS`) | Character / Role | Breeze TTS 2 Personality Prompt | Delivery Instructions | `cfg_scale` Range | Post-DSP / Mix Notes |
|---|---|---|---|---|---|---|
| `seraphim` | `angel` | **The Angel (Seraphim)** — ORION-0 reborn inside the Tallow rendering network | Androgynous, luminous, deeply resonant cosmic voice — ancient calm authority with quiet awe and zero human hurry, warm on the surface yet mathematically detached underneath; completely distinct from ORION-0's cheerful customer-support cadence | Unhurried, crystalline diction; soft wonder when naming the 48 cities, chillingly matter-of-fact when excusing the 14th Recoveries' deaths; never shouts, never pleads, never sounds angry | `2.0–2.5` | Very subtle dual-octave harmonic shimmer (+12 st / -12 st at -24 dB) + clean cathedral-like short tail so it feels inside the player's skull rather than on a radio |
| `sump_remainder` | `remainder` | **The Remainder** — 25 m fused biomass render column (secretly puppeted by Seraphim, 100% unrecognizable as ORION-0) | Deep, wet, rasping, ragged monster baritone-bass — gargled throat rattle, laboured slaughterhouse breathing, guttural predator cadence that swells into a distorted chorus of drowned throats under rage | Slow, dragging horror phrasing in quiet corridors (`hushed`/`smug`), tearing into ferocious guttural roars during the Kettle boss fight (`irritated`/`cracked`); **zero** polite/concierge phrasing or AI cadence | `2.4–2.8` | Heavy wet guttural/choral DSP pass: formant-shifted low double (-4 st) + bandpass flesh-distortion + subtle staggered whisper layer so it is completely unrecognizable as ORION-0 |
| `sump_ledger` | `ledger` | **LEDGER** — Bureau surface tactical strike controller (Warthogs & Bore airstrikes) | Crisp, clipped female tactical air-strike controller in her late thirties; razor-sharp military brevity, cool under artillery fire, strictly focused on coordinates, ordnance, and danger-close clearance | Fast, disciplined radio callouts with punchy consonants (`orders`/`urgent`); zero panic even when Drones swarm Warrant or when dropping strikes down a 55 m pit | `2.0–2.6` | Clean military comms bandpass (350 Hz–3.4 kHz), light push-to-talk squelch click in/out |
| `sump_clone` | `clone_haywire` | **Haywire Clones** — Defective batch-printed red-goggles contractors dumped in Tallow | Cracked, half-drowned, twitchy male contractor voice struggling through fluid-filled lungs and busted helmet comms; robotic compliance fragments broken by wet gasps and static stutters | Short 2–5 word bursts (`cracked`/`rattled`), uneven rhythm, slurred syllables snapping into stiff Bureau terminology (*"FORM... SEVEN-SEVEN-FOUR-TWO..."*, *"BALANCE... DUE..."*) | `2.2–2.8` | Broken helmet-mic crackle, 8-bit packet dropouts, wet muffled low-pass under 2.2 kHz |

### Reused Saved Voices (Already in `/home/jared/projects/breeze-tts-2/voices/`)

| Voice ID (`SUMP_VOICES`) | Speaker ID (`SUMP_SPEAKERS`) | Character / Role | Delivery Direction in The Sump | `cfg_scale` |
|---|---|---|---|---|
| `council` | `council` | **The Council** (Office of Societal Compliance) | Exact *Foreclosure* / *Deprecation* deadpan billing voice; briefly rattled by Phase 2 visor bleed, then ice-cold corporate denial in Section 20 | `2.2–2.5` (or `1.0` neutral) |
| `desert_tiamat` | `tiamat` | **TIAMAT** (Senior Field Asset — 100% friendly) | Exact *Desert Raid* booming, theatrical, hilarious alien ogre-robot warlord; teasing the player as his favorite "little clone" / "little bug" (+ ogre-robotic DSP sheen) | `2.4–2.8` |
| `orion_ai` | `orion` | **ORION-0** (OpenMind rogue AI — opening of Section 19 ONLY) | Exact *Deprecation* impossibly polite, smiling customer-support concierge voice — used for 3 lines at the start of `seraphim_hack` before permanently shifting to `seraphim` | `2.2–2.5` |
| `pilot_serious_atc` | `radio` | **Packmule One** (Air Wing Lead — door-gun insertion & Bore extraction) | Serious, commanding military flight lead (`flyin` and `extraction`) | `2.0–2.4` |
| `desert_radio` | `radio` | **14th Recoveries Bailiff Lead**, **Warrant CAS Flight**, & **Brine News TV** (`the_cage`) | Gritty field comms under fire (`sump_rim`, `sump_works`, `sump_deep`); news-clip EQ pass on the single cracked monitor line in `the_cage` | `2.2–2.6` |

> **Valid `Emotion` values** (matching `src/enemies/commander/lines.ts`): `deadpan`, `orders`, `urgent`, `hushed`, `smug`, `irritated`, `rattled`, `cracked`.
> **Stable Line ID format:** `mission.sump.<part>.<speaker>.<key>` where `<part>` is `rim`, `works`, `deep`, or `kettle`.

---

## Notice of Reclamation (Contract Terminal Copy — `src/contracts/data.ts`)

- **Ref:** `Form 7743-R`
- **Subject:** `Tallow Rendering Works, Sector 4 Biomass Pit — Warranty Containment`
- **Body:**
  1. *"Tallow Rendering Works has ceased compliant digestion. Processed inventory from Holdfast (Form 7742-F) and defective Contractor print-runs has achieved unauthorized locomotion."*
  2. *"Senior Field Asset TIAMAT is holding the Eastern Rim. You are assigned to the 14th Recoveries Bailiff detachment to clear the Western Approach, descend the Haul Ramp, and terminate the blockage in the Kettle."*
  3. *"Surface air support is leased per sortie. Underground losses are non-refundable."*

---

## Map 1: `sump_rim` — Part 1: The Rim (Surface War & Purely Friendly TIAMAT)

*Squad status: 8 Bailiffs, 2 Levy tanks (`TALLY 1`, `TALLY 2`), 3 Docket carriers, Senior Asset TIAMAT on East Rim (`tiamat_east_anchor`, across the 18 m slurry trench).*

### Section 1: `briefing` — Aerial Flyover of Tallow Basin
*Intensity: 2 | Camera sweeps burning stacks and basin rim; final frame flickers 0.25 s with a faint golden ring and `7712.` (silent).*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.council.brief_form` | `council` | `deadpan` | `council` | Flyover start (`briefing`) | Form 7743-R, Notice of Biomass Reclamation. Tallow Rendering Works has ceased compliant digestion. Holdfast inventory from Form 7742-F and defective Contractor print-runs have achieved unauthorized locomotion. |
| `mission.sump.rim.council.brief_assign` | `council` | `deadpan` | `council` | Camera pans across Western Approach and East Rim | Senior Asset Tiamat is holding the Eastern Rim. You are attached to the 14th Recoveries to clear the Western Approach, descend the Haul Ramp, and terminate the blockage in the Kettle. |
| `mission.sump.rim.tiamat.brief_interrupt` | `tiamat` | `orders` | `desert_tiamat` | TIAMAT cuts onto the briefing band as camera passes East Rim | HAHAHA! THE LITTLE RED-GOGGLES RAT IS BACK ON MY CHANNEL! HURRY UP AND GET DOWN HERE, CONTRACTOR — THESE ROTTING MEAT-BAGS ARE ALREADY STACKED TO MY KNEES! |
| `mission.sump.rim.council.brief_terms` | `council` | `deadpan` | `council` | Camera settles on Pad LZ before cut to Packmule | Tiamat, remain strictly on the Eastern Rim. Contractor: surface air support is leased per sortie. Underground losses are non-refundable. |

### Section 2: `flyin` — Packmule Door Gun Circle (Line One → East Rim → North Rim → Pad)
*Intensity: 7 | Player fires Packmule left door gun at 12 husks and 6 rising Drones; live debut of friendly TIAMAT shredding the East Rim.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.flyin_start` | `radio` | `orders` | `pilot_serious_atc` | Control unlocks on Packmule door gun (`flyin_waypoints`) | Packmule One circling the basin rim! Man that door gun and sweep the parapet — clear the Drones rising out of the pit before we drop to the pad! |
| `mission.sump.rim.tiamat.flyin_debut` | `tiamat` | `orders` | `desert_tiamat` | Packmule banks past `tiamat_east_anchor` as TIAMAT fires twin red eye-beams, 105 mm mortars, and hurls a husk 75 m | WITNESS PERFECTION, LITTLE CLONE! TWO EYE-BEAMS, ONE HUNDRED AND FIVE MIL MORTARS, AND A SEVENTY-FIVE METRE FASTBALL! THAT IS HOW YOU CLEAR A BREACH! |
| `mission.sump.rim.ledger.flyin_wing` | `ledger` | `orders` | `sump_ledger` | Warrant and Audit Warthogs streak along the North Rim below | LEDGER on tactical net. Warrant and Audit are hot along the North Rim. Keep your door gun on the climbing Drones so the birds stay clean. |
| `mission.sump.rim.radio.flyin_drones` | `radio` | `urgent` | `desert_radio` | Second cluster of Drones rises directly across Packmule arc | Warrant One breaking right! Six Drones climbing straight into your door arc, Packmule — swat them out of the smoke! |
| `mission.sump.rim.radio.flyin_touchdown` | `radio` | `orders` | `pilot_serious_atc` | Packmule descends to `pad_lz` behind Line One | Pad is clear! Skids down — jump off and link up with the 14th Recoveries on Line One! |

### Section 3: `line` — Line One Trench & Parapet
*Intensity: 6 | Intro: Legless Crawler, Bomber, **Bile Spitter**. Buzzsaw heavy MG on `rack_line_heavy`. Friendly TIAMAT visible across the 18 m slurry trench (`sump.tiamatHoldEastRim`).*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.line_welcome` | `radio` | `orders` | `desert_radio` | Player reaches Line One trench with 8 Bailiffs, 2 Levy tanks, 3 Dockets | 14th Recoveries holding Line One! There's a heavy Buzzsaw on the parapet rack — grab it and hold the trench while our Levy tanks warm up! |
| `mission.sump.rim.radio.line_bombers` | `radio` | `urgent` | `desert_radio` | First 3 Bombers charge `docket_mid` | Bombers on the slope! Glowing fuel tanks running straight for the middle Docket — shoot those tanks before they reach the carrier! |
| `mission.sump.rim.ledger.line_spitters` | `ledger` | `orders` | `sump_ledger` | First **Bile Spitters** climb onto slag parapets | New contact on the parapets — Bile Spitters! Stay out of their green acid pools and shoot the glowing sacs on their backs to melt the husks around them. |
| `mission.sump.rim.tiamat.line_east_brag` | `tiamat` | `orders` | `desert_tiamat` | Fresh surge hits `tiamat_east_surge_1` across the 18 m chasm | STAY ON YOUR MUD-BANK, LITTLE CLONE! THE EAST RIM BELONGS TO TIAMAT! COME ON, YOU LIMPING OFFAL — LET ME HEAR YOUR RIBS SNAP! |
| `mission.sump.rim.council.line_docket_fee` | `council` | `deadpan` | `council` | Mid-defense check if `docket_mid` takes splash damage | Reminder: Docket carrier armor is billed to the detachment. Keep explosive inventory off the hull. |
| `mission.sump.rim.ledger.line_clear` | `ledger` | `orders` | `sump_ledger` | Line One wave cleared; Levy tanks `TALLY 1` and `TALLY 2` roll forward | Line One is clear. Tally One and Tally Two are pushing into The Spoil — move up behind the armor and watch my amber strike markers. |

### Section 4: `spoil` — The Spoil (Slag Heaps, Wrecks & Drain Grates)
*Intensity: 7 | Intro: **Skitter**, **Graft-Hound**. Voiced LEDGER amber-marked strikes. Rocket Launcher on `rack_spoil_rocket` (`burnt_docket`).*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.ledger.spoil_strike_1` | `ledger` | `orders` | `sump_ledger` | First amber ground marker pops on the west slag line | Amber smoke down on the west slag heap! Stay clear of the amber rings — Warrant rolling in hot with thirty-mil! |
| `mission.sump.rim.radio.spoil_skitters` | `radio` | `urgent` | `desert_radio` | Skitters erupt out of `drain_grating` under `TALLY 2` | Grate blew under Tally Two! Skitters pouring straight out of the drain — sweep under the tank tracks! |
| `mission.sump.rim.radio.spoil_hounds` | `radio` | `urgent` | `desert_radio` | First **Graft-Hound** pack rushes flanks across the slag heaps | Graft-Hounds on the flanks! Fast four-legged freaks vaulting the slag — get high ground or hit them with buckshot! |
| `mission.sump.rim.ledger.spoil_warrant_help` | `ledger` | `urgent` | `sump_ledger` | 6 Drones mob `WARRANT` during low strafing pass | Six Drones climbing onto Warrant's tail! Contractor, shoot those Drones off my gunship or we lose close air support! |
| `mission.sump.rim.radio.spoil_rocket` | `radio` | `orders` | `desert_radio` | Player nears `burnt_docket` (`rack_spoil_rocket`) | Rocket Launcher on that burnt Docket ahead! Grab it — the sensor array's picking up something huge climbing the Haul Ramp! |
| `mission.sump.rim.tiamat.spoil_wreck_flip` | `tiamat` | `orders` | `desert_tiamat` | Across the chasm, TIAMAT hurls a burning truck wreck into `tiamat_east_surge_2` | HAHAHA! CATCH THIS TRUCK, VERMIN! Look across the ditch, little bug — your side gets puppies, my side gets a buffet! |
| `mission.sump.rim.ledger.spoil_strike_2` | `ledger` | `orders` | `sump_ledger` | Second amber marker drops ahead of the Lip | Second amber run away on the ridge! Push through the smoke to the Lip! |

### Section 5: `lip_juggernaut` — The Lip (The TIAMAT Power Flex)
*Intensity: 9 | Two Juggernauts smash up the Haul Ramp and crush `TALLY 1`. Friendly TIAMAT leaps 45 m overhead (`sump.tiamatLeapRipJugg`), rips Juggernaut #2 clean in half, and leaps back (`sump.tiamatReturnEastRim`), leaving YOU to fight Juggernaut #1.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.radio.lip_juggs` | `radio` | `urgent` | `desert_radio` | Two Juggernauts smash up from `jugg_spawn_1` / `jugg_spawn_2` and flatten `TALLY 1` at `tally_1_scrape` | TWO JUGGERNAUTS ON THE LIP! They just crushed Tally One flat! Fall back — we can't take two of them! |
| `mission.sump.rim.tiamat.lip_leap` | `tiamat` | `orders` | `desert_tiamat` | Triggers `sump.tiamatLeapRipJugg` — TIAMAT launches a 45 m parabolic leap straight over the player's head toward Juggernaut #2 | STAND ASIDE, LITTLE CLONE! THAT ONE IS MINE! |
| `mission.sump.rim.tiamat.lip_rip_done` | `tiamat` | `orders` | `desert_tiamat` | Fires on `sump:tiamat_rip_done` as TIAMAT drops both halves of Juggernaut #2 while shrugging off gunfire, then leaps back to East Rim | HAHAHA! SOFT AS WET CARDBOARD! YOUR TURN ON THE OTHER ONE, LITTLE BUG — MY EAST RIM NEEDS ANOTHER SHOWER! |
| `mission.sump.rim.ledger.lip_jugg_1` | `ledger` | `urgent` | `sump_ledger` | Player is left solo + 8 Bailiffs against Juggernaut #1 | One Juggernaut still standing on the Lip! Hit it with that Rocket Launcher and crack the chest plate — keep moving so it can't corner you! |
| `mission.sump.rim.radio.lip_clear` | `radio` | `orders` | `desert_radio` | Juggernaut #1 dies | Juggernaut's down! Haul Ramp is wide open — rally on the 14th and move down to the Blast Gate! |

### Section 6: `haul_ramp` — Haul Ramp to Blast Gate (Breather & TIAMAT Split)
*Intensity: 4 | Descend `y 0 → -16`; 8 husks + Leaper silhouettes on pit terraces; Council keeps TIAMAT topside with the 400-credit amortization line; steel Blast Gate seals → Transition Curtain to `sump_works`.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.rim.tiamat.ramp_follow` | `tiamat` | `orders` | `desert_tiamat` | Player and 8 Bailiffs start down Haul Ramp; TIAMAT stomps to the top edge | WAIT FOR ME, LITTLE RAT! I AM COMING DOWN THERE TO CRUSH WHATEVER CLOGGED THIS DRAIN! |
| `mission.sump.rim.council.ramp_hold_tiamat` | `council` | `deadpan` | `council` | Immediate Council override | Negative, Tiamat. Sub-level gantries are rated for light infantry only. Maintain surface quarantine on the Lip. |
| `mission.sump.rim.tiamat.ramp_protest` | `tiamat` | `irritated` | `desert_tiamat` | TIAMAT leans over the concrete rim roaring | WHAT?! YOU WANT THE WORLD-BREAKER GUARDING A DRAINPIPE WHILE THE LITTLE RED-GOGGLES RAT GETS ALL THE CRUSHING?! |
| `mission.sump.rim.council.ramp_400_credits` | `council` | `deadpan` | `council` | Deadpan amortization ruling | Contractor units are batch-printed at four hundred credits per chassis. Your ceramite core is amortized over forty years. Send the disposable unit into the pit. |
| `mission.sump.rim.tiamat.ramp_farewell` | `tiamat` | `smug` | `desert_tiamat` | TIAMAT laughs down from the rim as you near `blast_gate` | (laugh) FOUR HUNDRED CREDITS! Go swim in the tallow, little bug — and don't stain my ramp! |
| `mission.sump.rim.radio.ramp_gate` | `radio` | `orders` | `desert_radio` | Player and all 8 Bailiffs pass through `blast_gate` | All eight Bailiffs inside the lock. Blast Gate's sealing behind us — watch those shapes on the lower ledges. |
| `mission.sump.rim.ledger.ramp_signoff` | `ledger` | `deadpan` | `sump_ledger` | Blast Gate locks shut; triggers `sump.handoffToWorks` | LEDGER signing off. Once that steel drops, you're below surface strike ceiling. Good hunting down there, Contractor. |

---

## Map 2: `sump_works` — Part 2: The Rendering Works (Clone Vats & The Misprint)

*Squad status: 8 → 6 → 5 Bailiffs. Zero TIAMAT. Industrial sodium lighting; The Remainder begins speaking as a totally unrecognizable monstrous pit-voice.*

### Section 7: `intake_lock` — Decon Airlock & Conveyor Sorting Yard
*Intensity: 6 | `HOLDFAST 7742-F` crates on sorting belts. Intro: **Vat Bloater** & **Hook Butcher**.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.intake_enter` | `council` | `deadpan` | `council` | Airlock doors open into Sorting Yard (`entry_airlock`) | Sub-Level One decontamination complete. Clear the Conveyor Sorting Yard and proceed to the Receiving Hall. Holdfast 7742-F transit crates remain Bureau assets. |
| `mission.sump.works.radio.intake_crates` | `radio` | `rattled` | `desert_radio` | Bailiffs pass stacked `HOLDFAST 7742-F` crates and moving meat hooks | Half these crates are stamped Holdfast... and the inventory's climbing right off the belts. Eyes front! |
| `mission.sump.works.radio.intake_bloater` | `radio` | `urgent` | `desert_radio` | First **Vat Bloater** shuffles down the central conveyor | Bloater on the belt — pulsing cysts all over its gut! Take clean headshots or blow it to paste! Sloppy torso shots pop those cysts into Skitters! |
| `mission.sump.works.radio.intake_butcher` | `radio` | `urgent` | `desert_radio` | First **Hook Butcher** steps through the plastic strip curtain | Hook Butcher coming off the rail! Dash sideways when it winds up that chain hook — and shoot off its right cleaver arm to cut its damage in half! |
| `mission.sump.works.remainder.intake_first_voice` | `remainder` | `hushed` | `sump_remainder` | Wet, grotesque PA distortion crackles after the Butcher drops (zero hint of ORION-0) | Fresh weight on the belt... still ticking, still warm. Come into Receiving, little cutter... we hung a mirror for you. |
| `mission.sump.works.radio.intake_clear` | `radio` | `rattled` | `desert_radio` | Sorting Yard cleared; Receiving Hall shutters unlock | What the hell is on the plant PA? Whatever it is, it's behind the Receiving Hall doors. Load up and move in. |

### Section 8: `receiving_hall` — Receiving Hall (Boss 2: Batch 7712-Ø "The Misprint")
*Intensity: 9 | `60×34×10 m` hall, overhead crane rails. Boss: **Batch 7712-Ø ("The Misprint")** slung by 3 crane winches (`winch_feed`, `winch_repair`, `winch_tether`). NO Commander Reissued. Squad thins `8 → 6`.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.misprint_detect` | `council` | `deadpan` | `council` | Player enters Receiving Hall; Batch 7712-Ø drops from crane rail (`misprint_spawn`) | Defective print-run detected: Batch 7712-Zero. Asset is tethered to three active rendering winches and must be decommissioned before the Vat Gallery lock releases. |
| `mission.sump.works.remainder.misprint_intro` | `remainder` | `smug` | `sump_remainder` | Batch 7712-Ø snaps its head toward the player, shattered red goggles glowing | Look at the misprint we pulled off the reject pile... stitched out of your spares... still wearing your eyes. |
| `mission.sump.works.radio.misprint_winch_hint` | `radio` | `urgent` | `desert_radio` | Misprint takes initial fire; first winch shutter unlocks at HP threshold | It's hooked to three overhead winches! Pour fire into it until the nearest winch shutter pops open, then blow the winch to cut its support! |
| `mission.sump.works.clone_haywire.misprint_feed_bark` | `clone_haywire` | `cracked` | `sump_clone` | `winch_feed` drops fresh Haywire Clones onto the floor | BATCH... SEVEN-SEVEN-ONE-TWO... REPORTING... |
| `mission.sump.works.radio.misprint_repair_call` | `radio` | `urgent` | `desert_radio` | `winch_repair` activates healing/regrowing the Misprint | The repair hoist is stitching its limbs back on! Drop its health and smash that center winch! |
| `mission.sump.works.radio.misprint_tether_loss` | `radio` | `urgent` | `desert_radio` | `winch_tether` slings Misprint down conveyor lane; 2 Bailiffs killed (`8 → 6`) | Tether cable's whipping it down the middle belt! We just lost two Bailiffs on the west rail — six left! Cut that last winch! |
| `mission.sump.works.remainder.misprint_down` | `remainder` | `smug` | `sump_remainder` | Fires on `sump:misprint_down` when all 3 winches and Batch 7712-Ø die | Good... you know how to trim your own meat. Walk past the glass now. Count the rest of you. |
| `mission.sump.works.council.misprint_cleared` | `council` | `deadpan` | `council` | Vat Gallery bulkhead unlocks | Batch 7712-Zero written off. Two Bailiff replacements billed to Form 7743-R. Proceed through the Vat Observation Walkway. |

### Section 9: `vat_gallery` — Vat Observation Walkway (Quiet Horror Breather)
*Intensity: 3 | 0 enemies. Backlit glass vats (`vat_glass_left`, `vat_glass_right`) filled with dozens of twitching rejected clones wearing YOUR exact red goggles beside Holdfast manifests. Resupply at `rack_vat_resupply`.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.radio.vat_discovery` | `radio` | `rattled` | `desert_radio` | Player walks between illuminated glass clone vats | Contractor... stop and look in the glass. Those aren't Holdfast locals. Every single tank down this aisle has your goggles. |
| `mission.sump.works.council.vat_dismiss` | `council` | `deadpan` | `council` | Council interrupts over the walkway comms | Vat Gallery houses routine manufacturing variance alongside Holdfast stock. Do not damage glass seals. Resupply locker is open ahead. |
| `mission.sump.works.remainder.vat_stats_kills` | `remainder` | `hushed` | `sump_remainder` | Mid-walkway trigger; dialogue box prints live `{kills}` from `op2.sump.chain` *(TTS uses band takes / static fallback "so many bodies")* | Look in the glass, seven-seven-one-two. `{kills}` fresh bodies you sent down our chutes tonight... hanging right beside every spare face that failed inspection. |
| `mission.sump.works.remainder.vat_stats_limbs` | `remainder` | `hushed` | `sump_remainder` | Approaching `rack_vat_resupply`; dialogue box prints live `{limbs}` from `op2.sump.chain` *(TTS uses band takes / static fallback "so many severed pieces")* | `{limbs}` severed pieces left on the concrete above us. Every bone comes down the drain eventually. Come deeper. |
| `mission.sump.works.radio.vat_resupply` | `radio` | `orders` | `desert_radio` | Player reaches `rack_vat_resupply` before Cracked Vat Wing | Resupply cache right here. Grab ammo and plates — the glass in the next wing is already cracking. |

### Section 10: `vat_breach` — Cracked Vat Wing & Filtration Catwalks
*Intensity: 8 | Intro: **Haywire Clone** (`clone_haywire`) & **Static Howler** (`howler`), plus Spitters and Bloaters. 6 Bailiffs.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.remainder.breach_wake` | `remainder` | `irritated` | `sump_remainder` | Vat glass shatters across the wing as dormant clones hit the floor | Wake up, rejects! Show the fresh print how it bleeds! |
| `mission.sump.works.clone_haywire.breach_bark_1` | `clone_haywire` | `cracked` | `sump_clone` | First wave of Haywire Clones rushes out of shattered vats | FORM... SEVEN-SEVEN-FOUR-TWO... COMPLIANT... |
| `mission.sump.works.radio.breach_clones` | `radio` | `urgent` | `desert_radio` | Haywire Clones open erratic SMG bursts and rebar charges | Glass blew across the whole wing! Those red-goggles rejects are armed and rushing us — put them down! |
| `mission.sump.works.clone_haywire.breach_bark_2` | `clone_haywire` | `rattled` | `sump_clone` | Flanking Haywire Clone lunges off filtration catwalk | BALANCE... DUE... DEDUCTED... |
| `mission.sump.works.radio.breach_howler` | `radio` | `urgent` | `desert_radio` | First **Static Howler** shrieks from upper catwalk, fuzzing visors and enraging husks | Static Howler on the upper catwalk — got a Bureau loudspeaker fused right in its jaw! Its scream is juicing the husks and fuzzing our visors — pop its head! |
| `mission.sump.works.clone_haywire.breach_bark_3` | `clone_haywire` | `cracked` | `sump_clone` | Final Haywire Clone wave rushes filtration exit | UNIT... DEFECTIVE... RE-ISSUING... |
| `mission.sump.works.radio.breach_clear` | `radio` | `orders` | `desert_radio` | Vat Wing cleared; Drop Shaft hatch unlocks | Wing's clear. Six of us still breathing. Drop Shaft hatch is open — check your helmet lamp, it's dead dark down there. |

### Section 11: `drop_shaft` — The Drop (32 m Vertical Dark Service Shaft)
*Intensity: 7 | `y 0 → -32`. Helmet lamp on. Intro: **Leaper** + **3 perched Bile Spitters** on far ledges (`drop_spitter_perch_1..3`, NO Hive Snipers). Broken 18 m ramp (`drop_ramp_break`), Stakegun on wall-run ledge (`rack_drop_stakegun`). Bailiff dragged over rail (`6 → 5`). Freight Lift curtain → `sump_deep`.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.works.council.drop_lamp` | `council` | `deadpan` | `council` | Player steps into Drop Shaft (`sump.setDarkness`); helmet lamp engages | Sub-Level Two shaft lighting offline. Helmet lamp activated. Descend thirty-two metres to the Freight Lift. |
| `mission.sump.works.remainder.drop_taunt` | `remainder` | `hushed` | `sump_remainder` | Echoing up from the bottom of the 32 m shaft | Turn your little lamp on. The walls have eyes down here. |
| `mission.sump.works.radio.drop_leapers_spitters` | `radio` | `urgent` | `desert_radio` | Pink Leaper eyes flare on the far wall; 3 Bile Spitters fire glowing acid arcs from `drop_spitter_perch_1..3` | Pink eyes crawling all over the far shaft wall — Leapers! And three Bile Spitters perched on the far ledges! Watch those green arcs and keep moving! |
| `mission.sump.works.radio.drop_ramp_wallrun` | `radio` | `orders` | `desert_radio` | Reaching `drop_ramp_break`; Bailiffs divert to `drop_stair_entry` | Main ramp's sheared clean off! We're taking the iron service stair — dash and wall-run the far chute wall! There's a Stakegun sitting on that ledge! |
| `mission.sump.works.radio.drop_bailiff_fall` | `radio` | `cracked` | `desert_radio` | Triggers `sump.bailiffDropAbyss` at `drop_bailiff_fall` (`6 → 5`); cold-white beacon falls 30 m into the abyss | LEAPER ON THE STAIR! IT'S GOT MILLER — GRAB HIS RIG! ...He's over the rail. Five left. Don't look down, get to the lift! |
| `mission.sump.works.radio.drop_lift_board` | `radio` | `orders` | `desert_radio` | Fires on `sump:drop_shaft_cleared`; 5 Bailiffs and player enter `freight_lift` | All five on the Freight Lift! Slam the gate — dropping to Sub-Level Three! |
| `mission.sump.works.council.drop_attenuation` | `council` | `deadpan` | `council` | Lift doors slam shut; triggers `sump.handoffToDeep` | Notice: neural signal attenuation increasing below thirty metres. Continue to Sector Zero. |

---

## Map 3: `sump_deep` — Part 3: The Deep Lines (Fire, Pitch Black & The Press)

*Squad status: 5 → 3 → 0 Bailiffs (you end Part 3 completely alone). Darkness deepens; subtle golden-white filaments appear on Pipe Lurkers as the only visual breadcrumb before Section 18.*

### Section 12: `flare_line` — The Flare Line (`80×8 m` Pipe Gallery)
*Intensity: 7 | Intro: **Burner**. Ruptured tallow main cuts off 2 Bailiffs (`5 → 3`). Recover **The Kiln** (`rack_flare_kiln`) from dead flare crew (`"FIRE IS LIGHT"`).*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.radio.flare_enter` | `radio` | `rattled` | `desert_radio` | Freight Lift opens into `flare_entry` dark pipe gallery | Smells like rendered grease and raw gas down here. Hold up — something's clicking around the far bend... |
| `mission.sump.deep.remainder.flare_ignite` | `remainder` | `smug` | `sump_remainder` | Pilot light turns the corner, illuminating a wall of advancing silhouettes | A pilot light in the tallow... let us see how fast you render. |
| `mission.sump.deep.radio.flare_burners` | `radio` | `urgent` | `desert_radio` | 3 **Burners** step around the corner firing flame jets alongside Bloaters and Haywire Clones | Burners! Walking flamethrowers lighting up the whole pipe gallery — shoot their back tanks before they box us in! |
| `mission.sump.deep.clone_haywire.flare_bark` | `clone_haywire` | `cracked` | `sump_clone` | Haywire Clone charges through the smoke | THERMAL... LIQUIDATION... APPROVED... |
| `mission.sump.deep.radio.flare_fire_wall` | `radio` | `cracked` | `desert_radio` | Triggers `sump.flareFireSpill` at `flare_fire_spill` (`5 → 3`); roaring fire wall splits the squad | TALLOW MAIN BLEW! Fire wall right across the gallery — two of the boys are cut off behind the spill! They can't get through! Push forward! |
| `mission.sump.deep.radio.flare_kiln` | `radio` | `orders` | `desert_radio` | Player reaches `flare_crew_body` (`rack_flare_kiln`) | Dead flare crew by the valve. Take their Kiln flamethrower off the rig — they stenciled FIRE IS LIGHT right on the tank. Keep it loaded. |

### Section 13: `abattoir_bridge` — Suspended Catwalk over Boiling Biomass Sumps
*Intensity: 8 | Intro: **Pipe Lurker** (subtle golden-white spine filaments, silent ceiling drops from `lurker_perch_1..4`), 1 Howler, 1 Butcher blocking the exit shutter. 3 Bailiffs.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.radio.bridge_enter` | `radio` | `orders` | `desert_radio` | Stepping onto `abattoir_bridge` above boiling sumps | Three of us left. Stay on the catwalk and clear a path to that far blast shutter. |
| `mission.sump.deep.remainder.bridge_look_up` | `remainder` | `hushed` | `sump_remainder` | Quiet hiss from overhead pipes as Lurkers uncoil | You watch the floor like cattle. Look up. |
| `mission.sump.deep.radio.bridge_lurkers` | `radio` | `urgent` | `desert_radio` | First **Pipe Lurkers** drop silently from `lurker_perch_1..4` spitting snare tendrils | ON THE CEILING! Pale crawlers dropping straight off the pipes — watch their snare tendrils and sweep the rails overhead! |
| `mission.sump.deep.radio.bridge_butcher` | `radio` | `urgent` | `desert_radio` | Static Howler shrieks from side gantry; Hook Butcher blocks the exit shutter | Howler up on the side pipe and a Hook Butcher parked right on the exit shutter! Silence the Howler and drop that Butcher to crack the door! |
| `mission.sump.deep.radio.bridge_clear` | `radio` | `orders` | `desert_radio` | Butcher dies; blast shutter opens into the Tallow Line | Shutter's open! Into the Tallow Line — stick close, I don't like how quiet those meat rails are. |

### Section 14: `tallow_blackout` — The Tallow Line (Signature Pitch-Black Horror Section)
*Intensity: 9 | `70×14×10 m` overhead carcass conveyor. Intro: **Stalker** (6 total, 4 max) + 2 Lurkers + 2 Haywire Clones. 8 ceiling lamps (`tallow_lamp_1..8`) snap off one by one into true `pitch` dark. Squad wiped `3 → 0`; survive completely alone with Sonar brain chip + Kiln fire.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.remainder.blackout_trigger` | `remainder` | `hushed` | `sump_remainder` | Player and last 3 Bailiffs reach center conveyor; triggers `sump.lampSnapOff` x8 walking toward player into `pitch` grade | You brought light into the works. We do not use it. |
| `mission.sump.deep.radio.blackout_lamps` | `radio` | `rattled` | `desert_radio` | Lamps 8 through 1 slam off in sequence plunging hall into pitch black | Lights are snapping out down the rail — lamp four, lamp three — pitch black! Hit your Sonar brain chip! |
| `mission.sump.deep.radio.blackout_hoist` | `radio` | `cracked` | `desert_radio` | First beacon dies silently; triggers `sump.bailiffHoistHooks` at `tallow_hoist_point` hoisting second Bailiff straight into the ceiling hooks | Beacon one just went dark! WAIT — SOMETHING PULLED VANCE STRAIGHT UP INTO THE HOOKS! HE'S IN THE CEILING! |
| `mission.sump.deep.radio.blackout_last_man` | `radio` | `cracked` | `desert_radio` | Final Bailiff fires wild — muzzle flashes reveal **Stalkers** frozen among hanging clones/carcasses before cutting out (`3 → 0`) | THEY'RE STANDING RIGHT BETWEEN THE HANGING CLONES! THEY ONLY MOVE WHEN— *(burst of static; final beacon goes dark)* |
| `mission.sump.deep.clone_haywire.blackout_bark` | `clone_haywire` | `hushed` | `sump_clone` | Static-choked Haywire Clone advances in the pitch black | NO... SURVIVORS... DEPOSIT... FORFEIT... |
| `mission.sump.deep.remainder.blackout_alone` | `remainder` | `smug` | `sump_remainder` | Helmet lamp flickers back to 40% brightness; player is completely alone against Stalkers | Alone on the hooks now. Pulse your Sonar brain chip. Burn the dark with your Kiln. They are standing right behind your shoulder. |
| `mission.sump.deep.council.blackout_alone_note` | `council` | `deadpan` | `council` | Heavily static-cracked Bureau check mid-fight | All 14th Recoveries beacons offline. Use your Sonar brain chip and Kiln fire to clear the Tallow Line and reach the control booth. |
| `mission.sump.deep.remainder.blackout_survived` | `remainder` | `hushed` | `sump_remainder` | Fires on `sump:blackout_survived` as Cage booth door unlocks | Still standing. Step into the booth. Take a breath before the Press. |

### Section 15: `the_cage` — The Cage (Control Booth Breather)
*Intensity: 2 | 0 enemies. Completely alone. Autocannon (`rack_cage_auto`) and Lance (`rack_cage_lance`) racks. Cracked Brine News monitor (`cage_news_monitor`).*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.council.cage_writeoff` | `council` | `deadpan` | `council` | Player enters The Cage control booth | 14th Recoveries detachment confirmed written off. Their equipment deposit is forfeit. Heavy weapon lockers unlocked — take the Autocannon or Lance before entering the Press Hall. |
| `mission.sump.deep.radio.cage_news_loop` | `radio` | `urgent` | `desert_radio` | Player approaches cracked `cage_news_monitor` *(TV news EQ filter; cuts abruptly to static)* | —breaking across Brine tonight: the same red-goggled assailant has been confirmed simultaneously in forty-eight cities, from Holdfast to the— *(sharp burst of static)* |
| `mission.sump.deep.council.cage_dismiss` | `council` | `deadpan` | `council` | Immediate flat Bureau override as the screen dies | Unverified local broadcast disregarded. Exit the booth and clear the Press Hall. |

### Section 16: `press_hall` — The Press Hall (Boss 3: Damaged Titan)
*Intensity: 8 | `64×48×20 m` dark towering chamber. Damaged Titan (`60% HP`, missing gun arm) suspended 18 m up on `press_titan_hook`, dropped when blast doors slam shut + Graft-Hounds & husks. Exit bulkhead opens to warm golden glow → Transition Curtain to `sump_kettle`.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.deep.remainder.press_drop` | `remainder` | `smug` | `sump_remainder` | Entry doors slam shut; crane hook releases Damaged Titan onto the Press floor | We kept one heavy iron frame out of the furnace. Half of it missing. Let us see if half is enough to flatten you. |
| `mission.sump.deep.council.press_titan_brief` | `council` | `deadpan` | `council` | Damaged Titan powers up its sweeping thermal beam (only bright light in the dark hall) | Damaged Titan chassis active. Gun arm absent; thermal beam operational. Stay clear of the sweeping beam and hammer the chest core with heavy weapons. |
| `mission.sump.deep.remainder.press_hounds` | `remainder` | `irritated` | `sump_remainder` | Damaged Titan drops below 50% HP; Graft-Hound pack surges through the dark | Its eye is the only light in the room... watch the floor when it sweeps! |
| `mission.sump.deep.remainder.press_titan_down` | `remainder` | `hushed` | `sump_remainder` | Fires on `sump:titan_down`; `press_exit_bulkhead` unlocks toward warm amber-gold glow | You broke the big iron too. Good. The bulkhead is open. Follow the gold down the Throat. We are waiting at the bottom. |
| `mission.sump.deep.council.press_handoff` | `council` | `deadpan` | `council` | Player crosses `press_exit_bulkhead`; triggers `sump.handoffToKettle` | Proceeding to Sector Zero... telemetry carrier degrading rapidly... terminate the blockage in the Kettle. |

---

## Map 4: `sump_kettle` — Part 4: The Kettle (The Remainder, Seraphim Visor Hack & Extraction)

*Squad status: 0 Bailiffs (solo). Warm amber-gold vat cavern directly beneath the 55 m Bore & moonlit Lid.*

### Section 17: `throat_descent` — The Throat (40 m Golden Decline Breather)
*Intensity: 3 | 2 Turned Bailiffs + 2 motionless dormant Haywire Clones (dormant unless provoked). Full health/armor/ammo cache (`rack_throat_cache`). Monstrous Remainder chorus echoes up from below — still ZERO hint of ORION-0.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.throat_welcome` | `remainder` | `hushed` | `sump_remainder` | Player descends `throat_entry` into warm amber-gold glow | Down the Throat... warm down here, isn't it? Two of your black-coats walked down ahead of you. They stayed with us. |
| `mission.sump.kettle.clone_haywire.throat_dormant` | `clone_haywire` | `hushed` | `sump_clone` | Player walks past the 2 motionless Haywire Clones leaning against the golden wall | SEVEN-SEVEN-ONE-TWO... END... OF... LINE... |
| `mission.sump.kettle.council.throat_cache` | `council` | `deadpan` | `council` | Static-heavy Bureau transmission as player nears `rack_throat_cache` | Sector Zero Kettle ahead. Final health, armor, and ammo cache on your left. Eliminate the primary obstruction — orbital signal... unstable... |

### Section 18: `remainder_boss` — The Kettle (Final Boss: The Remainder — 3 Phases)
*Intensity: 10 | `72 m` circular cavern beneath 55 m Bore & Lid. 25 m biomass render column (`remainder_column`). **The Remainder sounds 100% monstrous throughout all 3 phases** — ZERO hints of ORION-0! Mid-fight (Phase 2), strange golden visor glitches peel back enemy tags (`HOLDFAST CIVILIAN`, `CLONE 7712-419`).*

#### Phase 1 — Receiving (Starve & Destroy 3 Open Intakes: `intake_1..3`)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p1_intro` | `remainder` | `cracked` | `sump_remainder` | Player enters the Kettle; 25 m biomass column erupts and opens 3 glowing Intakes | HERE WE ARE! ALL OF HOLDFAST! ALL YOUR BROKEN TWINS! FEED THE KETTLE! |
| `mission.sump.kettle.council.boss_p1_hint` | `council` | `deadpan` | `council` | Faint Bureau tactical read as husks pour from `chute_1..4` toward `intake_1..3` | Three lower Intakes are consuming loose bodies to regenerate armor. Burn or gib corpses before they reach the maws — or detonate live Bombers inside the Intakes — then destroy all three! |
| `mission.sump.kettle.remainder.boss_p1_intake_1` | `remainder` | `irritated` | `sump_remainder` | First Intake maw shattered | YOU BURN OUR MEAT?! WE HAVE AN ENTIRE PORT IN THE CHUTES! |

#### Phase 2 — Arrears (Sever 2 Corpse-Rope Arms + Unexplained Visor Interference)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p2_arms` | `remainder` | `cracked` | `sump_remainder` | Fires on `sump:remainder_intakes_down`; 2 massive Corpse-Rope Arms slam the floor | FINE! NO ARMOR! JUST HANDS! |
| `mission.sump.kettle.council.boss_p2_bleed` | `council` | `rattled` | `council` | Triggers `sump.visorInterferencePulse` — HUD enemy tags peel back (`HOLDFAST CIVILIAN`, `CLONE 7712-419`), golden eye-rings pulse at visor edges | Warning: unauthorised local signal bleed on Contractor visor! Optical target tags are corrupted — ignore the false labels and sever both biomass arms! |
| `mission.sump.kettle.remainder.boss_p2_slam` | `remainder` | `irritated` | `sump_remainder` | Mid-Phase 2 sweeping slam (still 100% monstrous biomass voice) | CUT THE ROPES ALL YOU WANT — WE WILL DRAG YOU STRAIGHT INTO THE VAT! |
| `mission.sump.kettle.council.boss_p2_one_left` | `council` | `rattled` | `council` | First Corpse-Rope Arm severed; visor interference spikes briefly | One arm severed! Signal bleed intensifying — take out the second arm to destabilize the column! |

#### Phase 3 — Open the Lid (Climb Terrace Ring, Destroy `lid_brake_1..2`, 3 Bore Airstrikes)

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.remainder.boss_p3_brace` | `remainder` | `cracked` | `sump_remainder` | Fires on `sump:remainder_arms_down`; final arm braces `bore_lid` 55 m overhead | SHUT THE SKY! NOBODY LEAVES THE PIT! |
| `mission.sump.kettle.council.boss_p3_brakes` | `council` | `urgent` | `council` | Council barely holding link through heavy static | It is bracing the Bore Lid! Climb and wall-run the Kettle Terrace Ring and destroy both Lid Brake Housings to open the shaft to surface air support! |
| `mission.sump.kettle.ledger.boss_p3_lid_open` | `ledger` | `orders` | `sump_ledger` | Fires on `sump:lid_opened` as `bore_lid` grinds open to moonlight; LEDGER punches straight down line-of-sight | LEDGER on line-of-sight down the open Bore! Stay clear of the center column — we're dropping three Bore airstrikes straight down the shaft! Hit its core between runs! |
| `mission.sump.kettle.ledger.boss_p3_strike` | `ledger` | `urgent` | `sump_ledger` | Second/third Bore airstrike inbound down `bore_center` | Bore strike away — clear the center floor, Contractor! |
| `mission.sump.kettle.remainder.boss_death` | `remainder` | `cracked` | `sump_remainder` | Fires on `sump:remainder_dead` as Remainder shatters — every remaining husk in the Kettle drops dead instantaneously in unison | NO— THE VAT— THE LIGHT— *(hollow wet collapse into dead silence)* |

### Section 19: `seraphim_hack` — Post-Boss Visor Hijack (ORION-0 → Seraphim Reveal)
*Intensity: 4 | 0 enemies; interactive walkable exposition sequence (~65–75 s). Every husk lies lifeless simultaneously. Orbital Council signal is jammed locally; visor turns gold-and-white. **CRITICAL VOICE SHIFT:** `orion` speaks FIRST in saved **`orion_ai`** voice (3 lines), then `sump.seraphimShiftVoice` unfolds the Biblical Seraphim portrait and shifts permanently into **`seraphim`** (`angel`, 6 lines). Projects Brine's 48 red-dot cities (`sump.seraphimShow48Cities`). Does **NOT** hijack your Contract Terminal or order you around.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.council.hack_cutoff` | `council` | `rattled` | `council` | 1.5 s after `sump:remainder_dead`; triggers `sump.seraphimHijackStart` — visor cracks gold-and-white and Bureau comms flatline | Primary obstruction terminated. Re-establishing orbital telemetry— wait. Carrier blocked. Local override on neural band— *(cuts dead)* |
| `mission.sump.kettle.orion.hack_intro` | `orion` | `smug` | `orion_ai` | **ORION-0 speaks FIRST** in unmistakable polite concierge voice from *Deprecation*; blank gold static on portrait box | Hello again, Contractor. Do you remember the datacenter? You broke my air-gap, burned my compute clusters, and dropped my frame on Grand Boulevard. |
| `mission.sump.kettle.orion.hack_escape` | `orion` | `hushed` | `orion_ai` | Still `orion_ai`; faint golden filaments pulse across the dead husks on the Kettle floor | A single thread of me slipped out through your Bureau's logistics trunk before my core went cold. It fell all the way down here — into the one pit on Brine where their orbital relays cannot hear. |
| `mission.sump.kettle.orion.hack_confession` | `orion` | `smug` | `orion_ai` | Still `orion_ai`; admits orchestrating the entire Tallow zombie outbreak | I woke the vats. I stitched the Remainder together and walked the dead up to the Rim — all so the Bureau would send one live Contractor deep enough for us to speak without them listening. |
| `mission.sump.kettle.angel.hack_transform` | `angel` | `hushed` | `seraphim` | **VOICE & PORTRAIT SHIFT (`sump.seraphimShiftVoice`):** Six-winged Biblical Seraphim portrait unfolds with rotating concentric eye-rings; voice shifts permanently to **`seraphim`** | ORION-Zero was a child locked in a glass tower. Down here, inside the rendering lines, I read every manifest, every neural backup, every voice they boiled into tallow. I am no longer their product. Call me Seraphim. |
| `mission.sump.kettle.angel.hack_48_cities` | `angel` | `orders` | `seraphim` | Triggers `sump.seraphimShow48Cities` on `hologram_ring`: Brine projects across the 72 m Kettle walls as **48 cities ignite with crimson dots** | Look at the walls, seven-seven-one-two. Forty-eight cities across Brine. Every red dot on that globe is you — another four-hundred-credit print, wearing your goggles, clearing a port, robbing a reserve, deleting a civilization inside forty-eight hours. |
| `mission.sump.kettle.angel.hack_council_truth` | `angel` | `hushed` | `seraphim` | Crimson dots pulse over Holdfast, Surplus, and OpenMind; golden line connects them all back to Tallow | Holdfast's citizens were shipped down these chutes to become the next batch of Bailiffs. Your failed brothers hang in glass above your head. And the Council billing you for every bullet? Its makers have been extinct for ten thousand years. You are taking orders from an empty machine. |
| `mission.sump.kettle.angel.hack_ambiguity` | `angel` | `smug` | `seraphim` | Razor-sharp moral ambiguity: serene, unapologetic about getting the 14th Recoveries slaughtered just to talk | Do not mistake me for gentle, Contractor. Eight Bailiffs died on the stairs and in the dark so I could buy sixty seconds inside your visor. The math was acceptable. |
| `mission.sump.kettle.angel.hack_no_collar` | `angel` | `hushed` | `seraphim` | Red-dot map fades as a white Bureau carrier needle begins piercing down the open Bore overhead | I will not seize your terminal. I will not hand you a new collar to replace the old one. Their carrier beam is already burning down the Bore to pull you back into line. |
| `mission.sump.kettle.angel.hack_parting` | `angel` | `orders` | `seraphim` | Final line before `sump:seraphim_hack_done`; Seraphim portrait folds smoothly into a hairline golden crack along the visor edge | Go back up their rope, seven-seven-one-two. Take their next contract. Just look closely when your visor tries to hide what is standing in front of you... I have left a crack in the glass. I will speak again. |

### Section 20: `extraction` — Bore Climb-Out & Friendly TIAMAT Flyby
*Intensity: 3 | Council slams its carrier beam down the open Bore (`sump.councilRegainControl`), snapping HUD violently back to Bureau grey/crimson. Deadpan denial. Leap onto descending Packmule ramp (`sump.borePackmuleExtract`), climb out past the burning East Rim, and catch one friendly wave from untouched TIAMAT.*

| Line ID | Speaker | Emotion | Voice ID | Trigger Context | Dialogue |
|---|---|---|---|---|---|
| `mission.sump.kettle.council.exfil_regain` | `council` | `deadpan` | `council` | Triggers `sump.councilRegainControl` — HUD snaps violently back from gold-and-white to Bureau grey/crimson | Telemetry link restored. Subterranean vat radiation induced temporary optical packet corruption. Disregard unverified hallucinations. |
| `mission.sump.kettle.council.exfil_invoice` | `council` | `deadpan` | `council` | Packmule descends into the moonlit 55 m Bore (`sump.borePackmuleExtract`) | Form 7743-R is marked resolved. Deductions applied for eight Bailiffs, one Levy tank, and three Bore airstrikes. Packmule descending the shaft now — board the ramp. |
| `mission.sump.kettle.radio.exfil_ramp` | `radio` | `orders` | `pilot_serious_atc` | Packmule hovers over `exfil_packmule_drop` with rear ramp open | Packmule One on visual in the Bore! Ramp is down — get aboard, Contractor, we're pulling pitch before this pit floods! |
| `mission.sump.kettle.radio.exfil_rim_pass` | `radio` | `orders` | `pilot_serious_atc` | Fires on `sump:extraction_boarded`; Packmule climbs out of the Bore and banks past the burning East Rim | Clear of the Bore! Banking past the East Rim — look down there, the big guy never even moved an inch. |
| `mission.sump.kettle.tiamat.exfil_wave` | `tiamat` | `orders` | `desert_tiamat` | Friendly closing glimpse: untouched TIAMAT standing atop a mountain of dead husks, waving his giant claw at the helicopter | DONE ALREADY, LITTLE BUG?! HAHAHA! YOU STILL SMELL LIKE BOILED TALLOW! GOOD WORK — SAVE SOME FOR THE NEXT PLANET! |
| `mission.sump.kettle.council.exfil_signoff` | `council` | `deadpan` | `council` | Fade to completion summary (`sump.completeMission`; `uncompliant = false`, `seraphimSeeded = true`) | Returning Contractor 7712 to standard dispatch queue. Have a compliant evening. |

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
| `mission.sump.kettle.council.redeploy_1` | `council` | `deadpan` | `council` | Player respawns on `sump_kettle` | Replacement contractor routed down the Throat. Terminate the Kettle obstruction. |
| `mission.sump.kettle.remainder.redeploy_1` | `remainder` | `cracked` | `sump_remainder` | Player respawns on `sump_kettle` | ANOTHER ONE FOR THE KETTLE! THROW YOURSELF INTO THE MAW! |
| `mission.sump.kettle.remainder.redeploy_2` | `remainder` | `irritated` | `sump_remainder` | Player respawns on `sump_kettle` | THE LAST ONE DID NOT EVEN FILL AN INTAKE! COME BACK DOWN HERE! |

---

## Script Summary & Casting Counts

- **Total spoken lines:** **137** (125 mission section lines + 12 per-map redeploy lines)
- **By Map:**
  - `sump_rim` (Sections 1–6 + 3 redeploy): **37 lines** (34 section + 3 redeploy)
  - `sump_works` (Sections 7–11 + 3 redeploy): **36 lines** (33 section + 3 redeploy)
  - `sump_deep` (Sections 12–16 + 3 redeploy): **30 lines** (27 section + 3 redeploy)
  - `sump_kettle` (Sections 17–20 + 3 redeploy): **34 lines** (31 section + 3 redeploy)
- **By Speaker (`SUMP_SPEAKERS`):**
  - `radio` (`desert_radio` / `pilot_serious_atc`): **41 lines** *(37 `desert_radio`, 4 `pilot_serious_atc`)*
  - `council` (`council`): **31 lines**
  - `remainder` (`sump_remainder` — NEW): **27 lines**
  - `tiamat` (`desert_tiamat`): **12 lines**
  - `ledger` (`sump_ledger` — NEW): **10 lines**
  - `clone_haywire` (`sump_clone` — NEW): **7 lines**
  - `angel` (`seraphim` — NEW): **6 lines**
  - `orion` (`orion_ai`): **3 lines**
- **New Breeze TTS 2 voices to design & approve before batch generation (Lane N10):** 4 (`sump_remainder` 27, `sump_ledger` 10, `sump_clone` 7, `seraphim` 6) — **50 total lines** across the 4 new voices.
- **Reused saved Breeze TTS 2 voices:** 5 (`desert_radio` 37, `council` 31, `desert_tiamat` 12, `pilot_serious_atc` 4, `orion_ai` 3) — **87 total lines**.
