---
name: build-weapon
description: End-to-end playbook for building a complete new weapon in overpowered2 — from spec and multi-agent worktree orchestration through weapon rows, mods, 3D viewmodel + studio geometry, motion contact sheets, co-op parity, autonomous ElevenLabs + Earshot SFX generation, live audio+video clip verification, and pre-push checks. Use whenever the user asks to design, add, overhaul, or finish a weapon (or generate/replace weapon sound effects).
---

# Build a Weapon in `overpowered2`

Start-to-finish workflow proven on the **FURROW** bolt-action rifle (data, 7 mods, bayonet stab/charge/pin, 3D viewmodel & studio model, co-op proofs, and 9 autonomous ElevenLabs + Earshot foley sounds).

> Always honor `CLAUDE.md` first: no spread on bullet weapons (shotguns keep spread; SPRIG Auto Sear full-auto cone stays), no sprint (Shift = dash), no ADS sway, every mod unlocks before wave 10 in Endless Humans (`lockWave`), commit locally unless the owner explicitly says "push".

---

## Phase 0 — Spec & Multi-Agent Split

1. **Write a crisp spec** in `docs/proposals/<weapon>.md` before coding:
   - Role, slot/key, `base` weapon, damage/mag/reload/cycle/draw/ADS/penetration/recoil numbers.
   - Mod list (slots, mutual exclusions, visual deltas, wave unlocks — verify `lockWave < 10` in Endless Humans).
   - Special mechanics (e.g., dual reload paths, bayonet/alt-fire, charge, brace).
   - Full sound list with exact animation cue timestamps (`cycleFoley`, `reloadFoley`, `shellReload`, `drawSound`, special cues).
2. **Split into collision-free parallel pieces** (each in its own isolated git worktree) when building a full weapon:
   - **Piece 1 — Rows, Mods & Progression:** `src/core/gameplay.ts`, `src/weapons/data.ts`, `src/weapons/mods.ts`, `src/contracts/shop/data.ts`, `src/contracts/defense/data.ts`, `src/progression/data.ts`, `src/lab/mods.ts`, `src/ui/data.ts`, `src/gore/surface.ts`, `src/world/destructionMaterials.ts`, `src/weapons/<weapon>.test.ts`.
   - **Piece 2 — 3D Viewmodel, Studio Model & Animations:** `src/weapons/viewmodels/models/<weapon>.ts`, `src/weapons/viewmodels/models/index.ts`, mod attachments, reload/cycle/draw/ADS/melee clips, visual stills & motion contact sheets (`tools/shot.mjs`, `tools/sheet.mjs`).
   - **Piece 3 — Special Mechanic (if any):** dedicated module (e.g. `src/weapons/bayonet.ts`), hook into `src/weapons/Weapons.ts`, dedicated unit tests + Test Range probe script.
   - **Piece 4 — Join, Co-op Parity & Regression:** merge pieces cleanly, add `REMOTE_FX` + `REMOTE_MODS` (`src/weapons/watch.ts`), `src/net/pvpWire.ts`, `src/net/remote.ts`, `src/net/world/pack.ts`, `tools/scripts/coop-fx-matrix.mjs`, run `coop-all.mjs --only <weapon>` and full Vitest suite.
   - **Piece 5 — Sound Effects (Phase 4 below):** generate, score with Earshot, audition, wire, and verify via `tools/clip.mjs`.
3. **Model selection rule (from `CLAUDE.md`):**
   - Scale model & effort to the job.
   - **Never assign visual / 3D gun-model / hand-pose work to ChatGPT/Codex.** Use Neon (`gemini-4-neon`) or Claude for viewmodels, animations, and visual checks.

---

## Phase 1 — Weapon Data, Shop, Lab & Mechanics

Every new weapon and mod must wire all of these touchpoints (verify with `npx tsc --noEmit`):
- `src/core/gameplay.ts`: add `WeaponId` and all `ModId` union members.
- `src/weapons/data.ts`: add `WEAPONS.<id>` row (slot, `base`, stats, `cycleFoley`, `reloadFoley`, `shellReload`, `drawSound`, `ads`, recoil/kick/shake/fovPunch).
- `src/weapons/mods.ts`: mod definitions, slot exclusions, stat transforms, `AMMO_GUNS` if it takes AP/HP/+P.
- `src/contracts/shop/data.ts` & `src/contracts/defense/data.ts`: price, wave lock (`lockWave < 10` in Endless Humans!), deadpan Council catalogue lore.
- `src/lab/mods.ts`: cheat/Test Range panel rows.
- `src/progression/data.ts`: add to `CACHE_ORDER`.
- `src/ui/data.ts`: weapon card name, key, role, note.
- `src/gore/surface.ts` & `src/world/destructionMaterials.ts`: crater/lead set and heavy breakable class if applicable.
- `src/weapons/families.test.ts` & `src/weapons/ads.test.ts` (and any weapon-order assertions in neighbor tests): update expected slot lists.
- `src/weapons/<weapon>.test.ts`: test stats, every mod and interaction, reload timings & foley cue sequences, and special mechanics.

---

## Phase 2 — 3D Viewmodel, Shop Studio Model & Motion Proof

- **Geometry bar:** real sculpted silhouettes — never primitive boxes. Use bevelled 2D profiles (`THREE.Shape` + `ExtrudeGeometry` with bevel), chamfers, cut-outs, 2–3 contrasting materials, thin inset glow accents only where fitting, no real-world logos.
- **Hands & animation:** keep proper grips (`model.hand`, `model.pistolSupport` in `src/weapons/viewmodels/kit/model.ts`); no rolling or twisting in gun animations. The shop studio turntable (`src/ui/backdrop/gunstage.ts`) renders the same model parts.
- **Linux headless rule:** always pass `TMPDIR=/tmp` for Chromium/Playwright (`tools/shot.mjs`, `tools/sheet.mjs`, `tools/clip.mjs`) and always pass a dedicated `--port` (never `5173`, which is the owner's).
- **Mandatory visual proofs** (save under `tools/out/review/<weapon>/`):
  - Close-ups at `--dpr 2 --w 1440 --h 900`: base hip, ADS, each visual mod, and shop studio turntable.
  - Motion contact sheets + videos via `tools/sheet.mjs --video` (plus 4× slow-mo for complex bolts/reloads/melee) for every moving sequence: draw, fire + cycle, partial reload, empty reload, ADS transition, special/melee.
  - Inspect every still and sheet directly before declaring Piece 2 done.

---

## Phase 3 — Co-op Parity

- Add weapon row in `REMOTE_FX` and mod rows in `REMOTE_MODS` (`src/weapons/watch.ts`).
- Register weapon id in `src/net/pvpWire.ts`, `src/net/world/pack.ts`, and pose mapping in `src/net/remote.ts`.
- Any custom visual/attack not routed through `Combat.fireRay` or `Combat.spawnProjectile` needs a `FireNote` kind + `Watcher` branch (`docs/notes/coop.md`, "Weapons on other screens").
- Add a matrix case in `tools/scripts/coop-fx-matrix.mjs` and run:
  ```bash
  TMPDIR=/tmp node tools/scripts/coop-all.mjs --port <yours> --only <weapon>
  ```
  Inspect the host/guest screenshot pair before continuing.

---

## Phase 4 — Autonomous Sound Effects (ElevenLabs + Earshot + Live Clip)

You can generate, vet, mix, and verify tactical, realistic weapon foley (and firing reports when requested) autonomously.

### 1. Prerequisites
- **ElevenLabs key:** `~/.config/op2/elevenlabs.key` (must start with `sk_` and have `sound_generation` permission). **Never print, log, echo, or commit the key.** If missing or missing permissions, tell the owner plainly or call `request_secret` (`delivery: "file"`).
- **Earshot CLI:** verify `/home/jared/.local/bin/earshot doctor` (`problems: []`; CLAP + AST + realness models cached locally).
- **Firing report policy:** if the owner already supplied a shot recording (or asked not to generate alternate shot configs yet), keep their shot sound untouched and generate only the handling/reload/melee cues.

### 2. Design the Cue Spec JSON
Match every cue's `max_trim` to its real animation window in `src/weapons/data.ts` and `docs/notes/viewmodels.md`!

**Prompting rules that produce realistic tactical foley (and avoid cartoon/synth artifacts):**
- **One mechanical event per file.** Never cram two unrelated beats into one prompt.
- **Anchor acoustic perspective:** `"close-up first-person weapons foley, dry studio recording"`.
- **Name exact physical materials & action:** e.g., `"oiled steel-on-steel"`, `"walnut stock"`, `"stamped-steel stripper clip"`, `"brass rifle cartridges"`, `"gloved-hand slap"`.
- **Include crisp negative constraints:** `"no gunshot, no background noise, no reverb"`, `"no sword chime"`, `"no gun click, no bolt noise"` (avoid mentioning a secondary metal clink on a cloth/wood draw cue — ElevenLabs will latch onto the metal noun and make a click!).
- **API parameters:** `duration_seconds: 0.5–0.7` for handling/reload/melee cues (`1.5–2.5` for gunshots), `prompt_influence: 0.55`, **4 takes per sound** (~6–8 credits/take; ~250–320 credits for a full 9-cue weapon set).

Create a specs JSON file (e.g. in scratch or `tools/out/review/<weapon>/sfx_specs.json`):
```json
[
  {
    "id": "mygun_bolt_open",
    "dur": 0.6,
    "influence": 0.55,
    "max_trim": 0.42,
    "prompt": "Single crisp mechanical steel bolt-action rifle bolt unlocking upward and pulling briskly backward, close-up first-person weapons foley, dry studio recording. Heavy oiled steel-on-steel clack and fast metallic slide against a wooden stock, tight and solid, no gunshot, no background noise.",
    "query": "mechanical steel rifle bolt unlocking and sliding open"
  }
]
```

### 3. Batch Generate, Post-Process & Score with Earshot
Run the bundled helper script:
```bash
PATH="/home/jared/.local/bin:$PATH" python3 .claude/skills/build-weapon/scripts/gen_sfx_batch.py \
  --key ~/.config/op2/elevenlabs.key \
  --specs <specs.json> \
  --out tools/out/review/<weapon>/sfx-takes \
  --takes 4
```
What the script automatically handles for every take:
- Calls ElevenLabs `POST /v1/sound-generation?output_format=mp3_44100_192` (falls back to `128` if needed; caches existing `raw_*.mp3` so re-runs are free).
- Checks stereo L/R correlation: if `< 0.85`, picks the stronger single channel instead of summing `L+R` (prevents 2–3 dB high-frequency phase cancellation).
- Auto-trims dead air to **0 ms lead-in** (first sample `> 2%` peak minus 2 ms; tail `> 1%` peak + 25 ms, capped at `max_trim`).
- Peak-normalizes to `0.82` (~`-1.7 dBFS`), applies 2 ms fade-in + short tail fade-out, encodes mono 44.1 kHz 160 kbit/s MP3.
- Measures exact post-MP3 `loudness()` matching `src/audio/analyze.ts` (90 Hz 2-pole HPF + 1800 Hz shelf + loudest 50 ms RMS).
- Runs `earshot rank --json <query>` and `earshot realness --json` across all takes and writes `manifest.json`.

### 4. Audition & Pass-2 Refinement Gate
Never pick blindly from one number — combine **Earshot + your own ears**:
1. **Quality bar:** target `p_real >= 0.85` ("real or pro-produced") AND `z >= 2.7` (`plausible`/`strong`, ideally `>= 3.2 strong`).
2. **Check `sounds_most_like`:** if all 4 takes score `weak` / `no match` or read as the wrong object (e.g. `"keyboard key press"`, `"snare hit"`, `"hi-hats"`), do a targeted **Pass 2** (4 takes on just the weak cues, ~28 credits each) after stripping whatever misleading noun triggered the wrong texture.
3. **Listen directly** (e.g. via `view_file` on top 1–2 MP3s per cue) to confirm mechanical cadence, timbre cohesion across the weapon set, and zero stray clicks/tails.

### 5. Wire into Catalog, Weapon, Tests & Docs
1. Copy winning MP3s into `public/audio/sfx/guns/<id>.mp3`.
2. Register in `src/audio/catalog.ts` using `shot(id, 'guns/<id>.mp3', mix, level, loud, over)`:
   - `loud` = exact measured post-MP3 `loudness()` from the script.
   - Standard mix levels:
     - Gunshots: `'gun'` / `'gunHeavy'`, `level: 0.37–0.42`, `{ send: 0.20–0.30 }`.
     - Bolts / heavy racks / mag & clip pushes: `'foley'`, `level: 0.125–0.13`.
     - Draw / clip seat / tactical ready click: `'foley'`, `level: 0.12–0.125`.
     - Single shell/round insertion: `'foley'`, `level: 0.115–0.125`, `{ pitchJitter: 0.05 }`.
     - Restrained metallic pings/ejects: `'foley'`, `level: 0.10–0.105`.
     - Melee/bayonet thrusts: `'player'`, `level: 0.16`.
   - Remove any temporary stand-in `stack(...)` entries replaced by real samples.
3. Wire IDs in `src/weapons/data.ts` (and any special module like `bayonet.ts`) and update unit test expectations in `src/weapons/<weapon>.test.ts`.
4. **Update docs (enforced by tests!):**
   - `docs/notes/audio.md`: every catalog ID MUST be documented (`src/audio/audio.test.ts` fails if catalog and `audio.md` drift).
   - `docs/CREDITS.md`: credit ElevenLabs-generated files under the owner's account (and any owner-supplied recordings separately).
   - `docs/notes/weapons.md` and `docs/notes/viewmodels.md`: keep stats, mods, and animation timings current.
5. Run `npx tsc --noEmit && npx vitest run src/audio/audio.test.ts src/weapons/<weapon>.test.ts`.

### 6. Live In-Game Audio + Video Verification (`tools/clip.mjs`)
Always verify the real in-game mix and animation sync with a 60 fps audio+video clip on the Test Range (`/?map=range`):
1. Write a short trigger script (modeled on `tools/scripts/clip-range.mjs`) that sequences **draw → fire + cycle → partial reload → empty reload → melee/special** with music muted (`ctx.audio.setVolumes(0.8, 1, 0)`).
2. Start a private Vite server (`OP2_NO_HMR=1 npx vite --port <yours> --strictPort`, never `5173`), run:
   ```bash
   TMPDIR=/tmp node tools/clip.mjs \
     --port <yours> --url "/?map=range" --script <clip_script.mjs> \
     --seconds <len> --lead 250 --fps 60 --w 1280 --h 720 --keep \
     --out tools/out/review/<weapon>/<weapon>-showcase.mp4
   ```
   and tear down Vite right after.
3. **Listen to `<out>-frames/sound.wav` AND inspect the MP4** to verify:
   - Peak headroom (`peakDb` under `0 dB`, no clipping, no silent tracks).
   - Every foley cue sits naturally against the firing report (audible without poking out louder than the shot).
   - Each sound lands on its matching viewmodel beat (if off by >40 ms, adjust cue fraction in `data.ts` or trim lead-in).
4. Remove the temporary `-frames/` folder once verified and embed the final `.mp4` in your report to the owner.

---

## Phase 5 — Final Verification & Shipping

Before committing or pushing:
1. Run `npx tsc --noEmit` and the full `npx vitest run` suite (if slow integration tests hit 5 s parallel CPU contention, re-run those files with `--testTimeout 20000` to confirm zero real failures).
2. Commit cleanly on your branch. **Never push until the owner says "push".**
3. **When the owner asks to push to `dev` (live site `https://jaredb650.github.io/overpowered2/`):**
   - Merge `origin/dev` into your branch and verify `git merge-base --is-ancestor origin/dev <sha>`.
   - Run `npx tsc --noEmit`, `npm run build`, and full `npx vitest run`.
   - Audit `dist/`: `dist/audio/music/` contains ONLY `manifest.json`; zero secrets/keys; no file over 5 MB.
   - `git push origin <sha>:dev`, wait for `.github/workflows/pages.yml` (`gh run list --workflow pages.yml`), and grep a live JS chunk on `https://jaredb650.github.io/overpowered2/` for a symbol/id from the new weapon to prove it shipped.
