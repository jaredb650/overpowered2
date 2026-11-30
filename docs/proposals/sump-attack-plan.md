# The Sump: attack plan (who builds what, in what order)

Status: **Locked plan**, updated 2026-11-30 with all owner decisions resolved. Nothing is started yet. The design is `docs/proposals/sump-plan.md` (4 chained maps, 20 sections, 7 new enemies, 2 new bosses); this file is how it gets built.

## 1. The split

| Side | Model and settings | Owns |
|---|---|---|
| **Fable** | `claudeAgent` / `claude-fable-5-2`, effort high | Every new **map** (plans, greybox, Tallow kit, art & lighting), every new **3D model/rig** (7 enemies, 2 bosses, vehicles & set dressing), **boss animations** (The Misprint & The Remainder), **2D art** (Seraphim portrait, 48-city red-dot picture, map cards), and visual look-checks |
| **Neon** | `antigravity` / `gemini-4-neon` | **Everything else**: mission scripts, enemy & boss behaviour, **regular enemy animations** (the 7 non-boss enemies), chain plumbing, dark & helmet-lamp systems, visor effects, SFX, **Breeze TTS 2 voice creation & generation**, lab/data rows, tests, balance, bot playthrough, notes |

A **Neon lead** runs the job. It starts Neon agents for Neon lanes and Fable agents (through `delegate_task`, settings above) for Fable lanes. Neon sets each of its own agents' effort to fit: low for data rows, medium for ordinary work, high for hard systems. Fable lanes are always high.

Resolved ownership boundaries:

1. **Boss animations = Fable; regular enemy animations = Neon.** Fable owns full bespoke motion for **The Misprint** and **The Remainder** (winch slings, collapse/haul, corpse-eating intakes, rope-arm slams). For the 7 regular enemies (`spitter`, `hound`, `butcher`, `bloater`, `clone_haywire`, `howler`, `lurker`), Fable delivers the rigged models and model sheets; Neon animates their locomotion, attacks, flinches, and deaths alongside their AI brains (with a Fable look-check in Stage 3).
2. **Lighting inside a map is Fable** (lamp placement, colour, fog look). The **systems** that switch lamps, run the helmet lamp and set darkness are Neon.
3. **2D art is Fable:** the Seraphim portrait (six wings + concentric rotating eye-rings), the 48-city red-dot picture, and map loading cards.
4. **Effects are Neon** (acid pools, shriek wave, fire wall, visor glitch). Fable looks at each one before it is accepted.
5. **Nothing visual from Neon ships without a Fable look-check** at dpr 2, 1440×900.
6. **Solo campaign first — no co-op lane in this build.** Co-op sync is deferred to a later pass.

## 2. How the two sides meet: three handshake files

The sides never edit each other's files. They meet at three things, written first.

1. **Name sheet** `src/campaign/sump/ids.ts` (Neon writes, both read). Every contract, map, section, enemy, boss, speaker and weapon-rack id, as constants. No id is typed by hand anywhere else.
2. **Map plan** `src/world/map/<map>/plan.ts` (Fable writes, Neon reads). The map on paper, as existing maps do it (`src/world/map/abattoir/plan.ts`): bounds, floor heights, and **named places**: spawn points, doors and gates, cover lines, trigger boxes, set-piece anchors (winch 1 to 3, intake 1 to 3, lid brake 1 and 2, the 8 blackout lamps, Packmule path points, Spitter perches in Drop Shaft). Neon's mission code uses these names only, never raw coordinates.
3. **Model sheet** `docs/notes/sump-models.md` (Fable writes, Neon reads). One row per model: size, bone/rig conventions, hit zones, parts that can be cut off, weak points by name (`sac`, `speaker`, `cleaverArm`), attach points, and for bosses the list of named animation moves Fable implements.

Because of these, both sides work at once: Neon builds behaviour and stand-in animations on **stand-in bodies** (an existing husk scaled to size) in **greybox maps**, and the real models and art drop in later cleanly.

## 3. Ground rules for every lane

- Read `CLAUDE.md` first. Own Vite port per agent, never 5173. Pictures to `tools/out/sump-<lane>/`.
- **Where the work lives:** one branch `sump`, cut from the pushed `dev`. Each lane works in its own worktree and branch (`sump/<lane>`), and the Neon lead merges lanes into `sump` in order. The shared checkout's local `dev` is behind the pushed one and full of uncommitted work, so nobody builds there. Nothing goes to `dev` until the owner says "push".
- **Shared files have one editor each** (section 7). Everyone else sends that lane a note. No lane commits a whole shared file from an old copy: the last TIAMAT push deleted two sound rows that way.
- Each lane ends with: its tests passing, `npx tsc --noEmit` clean, a contact sheet or screenshots, its note in `docs/notes/` updated, and a short plain report of what is not done.
- Say "sections", not "beats". No recreations of other games' creatures. Models meet the model quality bar in `CLAUDE.md`.

## 4. Voices plan (Breeze TTS 2 — Lane N10)

Every speaking character in The Sump gets full voiced audio via local **Breeze TTS 2** (`docs/notes/voices.md`). New voices are designed and saved directly in Breeze TTS 2 (short preview clips approved by the owner before batch generation):

| Character | Speaker ID | Voice Strategy | Delivery & Story Rules |
|---|---|---|---|
| **The Council** | `council` | Existing saved `council` | Deadpan Bureau billing voice; 400-credit amortization; post-Kettle dismissal of the visor hack as "optical packet corruption." |
| **TIAMAT** | `tiamat` | Existing saved `desert_tiamat` | Booming grandiose warlord trash-talk on East Rim, Juggernaut rip flex, and friendly closing wave. |
| **Packmule / Air Wing** | `radio` | Existing saved `pilot_serious_atc` / `desert_radio` | Door-gunner insertion, Warrant/Audit air wing callouts, Bore extraction. |
| **ORION-0 → Seraphim** | `orion` → `angel` | Existing `orion_ai` **then NEW Breeze voice `seraphim`** | **Crucial reveal transition:** in `seraphim_hack`, it **first speaks as ORION-0** (`orion_ai`) to introduce itself, then reveals what it has become (**Seraphim**) and shifts seamlessly into the **brand-new `seraphim` voice** (serene, resonant, uncanny cosmic authority — distinct from ORION-0's customer-support cadence). |
| **The Remainder** | `remainder` | **NEW Breeze voice `sump_remainder`** | **Totally unrecognizable monstrous / zombified voice** (+ heavy wet guttural/choral DSP pass). **Zero hints of ORION-0** during the descent or boss fight so the post-boss reveal hits cold. |
| **LEDGER** | `ledger` | **NEW Breeze voice `sump_ledger`** | Crisp, clipped tactical strike controller calling in Warthog runs and amber-marked airstrikes on the surface (real voiced radio callouts alongside HUD stamps). |
| **Haywire Clones** | `clone_haywire` | **NEW Breeze voice `sump_clone`** | Glitched, cracked, half-drowned contractor barks (*"FORM 7742..."*, *"COMPLIANT..."*, *"DEDUCTED..."*) with radio-static stutter. |

## 5. Stages and lanes

Lane ids: **F** = Fable, **N** = Neon. Lanes in one stage run at the same time unless "needs" says otherwise.

### Stage 0: paper (owner signs off before anything is built)

| Lane | Side | Makes | Done when |
|---|---|---|---|
| N0 | Neon lead | Branch `sump` off pushed `dev`; verify reused systems (`crossfire/chain`, TIAMAT, Bailiffs, swarm cast, Kiln, Stakegun, Packmule); write `src/campaign/sump/ids.ts` | Branch builds, name sheet committed, missing pieces listed |
| N1 | Neon | **The full script**: every line for all 20 sections (including the ORION-0 → Seraphim voice shift, monstrous Remainder lines, and LEDGER callouts) in `docs/campaign/sump-script.md` | **Owner OKs the script** |
| F0 | Fable | **Four map plans**: `plan.ts` for each map (`sump_rim`, `sump_works`, `sump_deep`, `sump_kettle`) plus one top-down route picture each, showing the gated route, every section, and Spitter perches in Drop Shaft | **Owner OKs the four routes** |
| F0b | Fable | **Model line-up**: one page of silhouettes for the **7 new enemies** (Spitter, Graft-Hound, Hook Butcher, Vat Bloater, Haywire Clone, Static Howler, Pipe Lurker) and **2 bosses** (The Misprint, The Remainder), to scale beside the player and TIAMAT | **Owner OKs the silhouettes** |

### Stage 1: greybox, stand-ins & core systems (playable, ugly)

| Lane | Side | Makes | Needs |
|---|---|---|---|
| F1 to F4 | Fable, one per map | Greybox of `sump_rim`, `sump_works`, `sump_deep`, `sump_kettle`: floors, walls, collision, nav, doors, every named place (no art). Each opens alone by URL | F0 |
| F5 | Fable | **Tallow kit**: shared modular parts all four maps use (pipes, glass vats, hooks, conveyors, catwalks, sodium lamps, blast doors) so four agents build one cohesive look | F0 |
| N2 | Neon | Multi-map chain: `src/campaign/sump/chain.ts`, the 3 diegetic transition curtains, 4 contracts registered, `seraphimSeeded` persistence flag | N0 |
| N3 | Neon | Depth & dark: per-map `BOTTOM_Y` / `FELL_OUT_Y`, true pitch-black `pitch` grade, `DynamicLights.hold()` helmet lamp, lamps that snap off on command | N0 |
| N4 | Neon | Purely friendly TIAMAT for Part 1: East Rim `sectorAnchor` leash + scripted cue `"leap over the player and rip Juggernaut #2"`. Touches `controller.ts` only, never `model.ts` or `anim.ts` | N0 |
| N5a | Neon | Brains & regular enemy animations: **Bile Spitter** (arcing acid pools + back-sac pop; also used on Drop Shaft ledges) & **Vat Bloater** (bursts into 3–4 Skitters unless headshot/gibbed/burned) | N0 |
| N5b | Neon | Brains & regular enemy animations: **Graft-Hound** (4-legged pack rush) & **Pipe Lurker** (ceiling perches, silent drop, snare tendrils) | N0 |
| N5c | Neon | Brains & regular enemy animations: **Hook Butcher** (chained meat-hook pull, severable cleaver arm) & **Static Howler** (enraging shriek wave + visor fuzz until head popped) | N0 |
| N5d | Neon | Brains & regular enemy animations: **Haywire Clone** (red-goggles erratic charger/burst), plus variants of existing enemies: **Turned Bailiff**, **Damaged Titan** (60% HP, no gun arm) | N0 |
| N6a | Neon | Boss logic: **The Misprint (`Batch 7712-Ø`)** on 3 crane winches (`FEED`, `REPAIR`, `TETHER`) | N0 |
| N6b | Neon | Boss logic: **The Remainder** (3 corpse-eating Intakes, 2 Corpse-Rope Arms, 2 Lid Brake Housings, 3 Bore airstrikes) | N0 |

End of Stage 1: the owner can walk all four greybox maps start to end with stand-in enemies. **Owner check: do route, scale, and darkness feel right?** Cheap to change now, expensive later.

### Stage 2: real models & art (Fable) beside real missions, animations & voices (Neon)

| Lane | Side | Makes | Needs |
|---|---|---|---|
| F6 | Fable | Rigged models & model sheets: **Bile Spitter**, **Vat Bloater** | F0b |
| F7 | Fable | Rigged models & model sheets: **Graft-Hound** (quadruped rig), **Pipe Lurker** | F0b |
| F8 | Fable | Rigged models & model sheets: **Hook Butcher**, **Static Howler** | F0b |
| F9 | Fable | Rigged models & model sheets: **Haywire Clone**, hanging glass-vat clones, **Turned Bailiff**, **Damaged Titan** | F0b |
| F10 | Fable | **The Misprint (`Batch 7712-Ø`)** model, 3 crane winches, **and full boss animations** | F0b |
| F11 | Fable | **The Remainder** (25 m render column, intakes, rope arms, phase damage states) **and full boss animations** | F0b |
| F12 | Fable | **Seraphim portrait** (six golden wings + rotating eye-rings), **48-city red-dot Brine graphic**, map loading cards | N1 |
| F13 | Fable | Vehicles & set dressing: Levy tank & Docket carrier (re-dressed from existing vehicles), Bore Lid & brake housings, Freight Lift, Blast Gate | F5 |
| F1 to F4 | Fable | **Art & lighting pass** on all four maps using the Tallow kit | Stage 1 owner check |
| N7a to N7d | Neon, one per map | Four mission scripts (`sumpRim`, `sumpWorks`, `sumpDeep`, `sumpKettle`) with `.lines.ts`, `.places.ts`, and tests (matching `deprecation.*` pattern) | N1 OK, greybox, N2–N6 |
| N8 | Neon | **Seraphim visor system**: Phase 2 tag-peeling & golden eye-ring edge glitches, post-boss visor hijack (ORION-0 intro → Seraphim reveal + 48-city projection), Council hard-snap back to Bureau grey/red | N1 OK |
| N9 | Neon | **Sounds**: every new enemy, boss, acid pool, shriek wave, blackout lamp snap, and set piece (`src/audio/catalog.ts`, `docs/notes/audio.md`) | N5, N6 |
| N10 | Neon | **Breeze TTS 2 voices**: create & save 4 new voices (`seraphim`, `sump_remainder`, `sump_ledger`, `sump_clone`), get owner approval on short test clips, then generate all mission voice lines (plus reused `council`, `desert_tiamat`, `orion_ai`, pilot voices) | N1 OK |
| N11 | Neon | **Regular enemy animation polish** onto Fable's finished rigs (`F6`–`F9`), lab spawner rows, `enemies/data.ts` registration, notes | F6–F9, N5, N6 |

### Stage 3: join up and finish (solo first — no co-op)

| Lane | Side | Makes |
|---|---|---|
| N12 | Neon lead | Swap every stand-in for its real model using `docs/notes/sump-models.md`; verify Neon regular-enemy anims & Fable boss anims; merge all lanes into `sump` |
| N13 | Neon | Balance pass per map: enemy counts for big tools, squad thinning `8 → 6 → 5 → 3 → 0` on cue, ammo/weapon pickups, each boss's pacing |
| N14 | Neon | End-to-end bot playthrough across all 4 chained maps; frame-time & memory checks per map; `tools/solo-parity.mjs` proving the rest of the game is untouched |
| F14 | Fable | Final visual look-check of every model, regular-enemy animation, boss animation, map, and effect in the real mission; fixes route back to the owning lane |
| N15 | Neon lead | Update `docs/HANDOFF.md`, `docs/campaign/MISSION.md`, and notes; final handoff report to the owner |

Then the owner plays it, and nothing is pushed to `dev` until the owner says "push".

## 6. Owner check-points

1. **Stage 0 sign-off:** Script (`N1`), 4 route plans (`F0`), silhouettes (`F0b`) — before any building starts.
2. **Stage 1 sign-off:** Greybox walk across all 4 maps (route, scale, pitch-black playability).
3. **Early Stage 2 sign-off:** First finished enemy, first finished map (`sump_rim`), and **short Breeze voice test clips** for `seraphim`, `sump_remainder`, `sump_ledger`, and `sump_clone`.
4. **Stage 3 sign-off:** Full solo playthrough across all 4 maps.

## 7. Shared files: one editor each

| File | Only edited by |
|---|---|
| `src/campaign/sump/ids.ts` | N0 |
| `src/enemies/data.ts`, enemy registration | N5 lanes send rows to N11 |
| `src/contracts/data.ts`, `src/world/map/maps.ts` | N2 |
| `src/audio/catalog.ts`, `docs/notes/audio.md` | N9 |
| `public/audio/voice/manifest.json`, `docs/notes/voices.md` | N10 |
| `src/characters/archetypes.ts`, `public/assets/characters/manifest.json`, `tools/bake/archetypes/*` | Fable lanes, merged one at a time by the Neon lead |
| `src/allies/tiamat/controller.ts` | N4 |
| `docs/notes/sump-models.md` | Fable lanes |

## 8. Known risks

- **Graft-Hound and Pipe Lurker** need movement the game may not have (four legs, ceilings). If nav cannot do ceilings, the Lurker drops from fixed perches named in the map plan instead of roaming.
- **The Remainder is 25 m tall.** Its model, hit zones and camera framing in a 72 m room need an early greybox test before art.
- **Pitch black** must stay playable: helmet lamp, Sonar and Kiln fire are tested in Stage 1 greybox, not at the end.
- **Four maps of art is the long pole.** The Tallow kit (`F5`) exists so all four Fable map agents can run in parallel.
- **8 pre-existing failing tests on pushed `dev`** (outside Sump) should be checked in `N0` so new regressions stand out cleanly.
