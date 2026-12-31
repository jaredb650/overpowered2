# OVERPOWERED 2 — agent guide

Read this first, then `docs/HANDOFF.md` (current state, pending work, open questions). `docs/DESIGN.md` is the source of truth for
what the game is; `docs/notes/<area>.md` documents each system as built.

## What it is

OVERPOWERED 2: OVERDRIVE is a fast browser FPS, a ground-up sequel to the owner's first game. Momentum movement (dash, slide, wall
run, bunny hop), dismemberment and real ragdolls, escalating streaks and call-ins (airstrike, Warthog, AC-130, nuke), a shop
("Procurement") with weapons, mods, implants and brain chips. Modes are "contracts" (`src/contracts/data.ts`): campaign missions
(The Outpost, Foreclosure), The Crucible (zombies, truly endless), Endless Humans (id `outpost`: the Commander dies on round 10, then optional endless Overtime), Outpost
Defense, and Retraining (the optional tutorial). Co-op for up to 4 over WebRTC. Everything is procedural: no
third-party art. A deadpan bureaucratic voice ("Galactic Council / Office of Societal Compliance") runs through the UI copy.

**Stack:** TypeScript (tsc 7), Vite 8, three.js r187 (WebGL2), Rapier 3D compat 0.21, trystero 0.27 (WebRTC over Nostr), Vitest 5,
playwright-core (screenshots). No other runtime deps without a strong reason. Dev-only: pixelmatch, pngjs, fast-check, webgl-memory
(`docs/notes/devtools.md`); never imported by game code.

## Setup on a fresh machine

- **Node 22** (the Pages CI uses 22). `npm ci`. On the Linux dev machine Node 22 comes from nvm; non-interactive shells need
  `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22` first (the system node is 18).
- Dev server: `npm run dev` (Vite, 127.0.0.1, port 5173, `strictPort: false`). Agents use their own port, see Safety.
- Build: `npm run build` (= `tsc --noEmit && vite build`). Typecheck alone: `npx tsc --noEmit`.
- Tests: run the **whole suite** (`npm test`, at low priority on up to 8 workers, set in
  `vite.config.ts`, because the machine is shared), or one file while
  iterating (`npx vitest run src/weapons/flail.test.ts`). No test is known to fail. `Math.random` is seeded per test
  (`tools/test-setup.ts`), so a run is the same every time; `OP2_TEST_SEED=<n>` draws other numbers (six gore tests have bounds
  tighter than the game's real spread and fail for some seeds: `docs/notes/devtools.md`, "The test suite"). Judge a failure in
  a clean worktree (`git worktree add <scratch>/wt-x HEAD`, `npm ci`, apply your diff) before blaming your change.
- Screenshots: `npx playwright-core install chromium` once, then `tools/shot.mjs` (see Tools).
- **Music:** `public/audio/music/` (the owner's placeholder songs, commercial releases, ~360 MB) is git-ignored and absent in a
  clone. Only its `manifest.json` is tracked. The game runs fine without it. **Never commit or ship those files.** The game's own
  tracks live in `public/audio/ost/` (tracked). The public site plays no music at all.
  `OP2_DEMO_BUILD=1 npm run build` skips both music folders and emits empty playlists in the build output. See `docs/notes/audio.md`, "Music".
- URLs: `/` is the game; `/?sandbox=<name>` loads `src/sandbox/<name>.ts` (one isolated test page per system).

## The owner

- The game's designer (GitHub `jaredb650`, repo `overpowered2`, branch `dev`). Tests by playing.
  **Trust their playtest reports.**
- Talks by **voice dictation**: expect typos and misheard words ("core system" = gore system, "cat" = capture). Read intent, not
  letters; ask only if two readings lead to different work.
- Wants **plain words, short reports, no jargon**. Report: commit hash, what changed with numbers, test results, screenshot paths,
  anything not done or not checked. Never say something is done when only part is built.
- **Orchestrator mode:** the main agent does not do the work itself, not even one-liners, unless the owner asks it to. Every request
  goes to a background agent with a tight brief (files it may touch, these rules); the main agent briefs, reviews diffs, tests and
  screenshots, then reports. The owner fires off small tweaks mid-play; never make a new request wait on a long job. Don't run
  two agents on the same files at once: queue, or route the request to the agent already working there.
- **Pick the model and effort per job** (owner, 2026-12-02; replaces "Fable for every agent"): in orchestrator mode, give each
  agent the most reasonable model and reasoning effort for its task, not the strongest by default. Usage matters. **Fable 5.2**
  is for the most complex jobs, such as hard modelling work; it is not a default. Tell the owner which model and effort each
  agent gets when you launch it. Other providers are available through `delegate_task` and are worth using:
  **Neon** (Google Gemini 4 Neon: provider `antigravity`, model `gemini-4-neon`, `thinking_level` low to xhigh) is trusted for
  big overhauls, visuals included, and Neon can orchestrate its own sub-agents (tell it to scale their effort to each task);
  **ChatGPT/Codex** is good for research, specs, reviews, networking and logic, but **never visual work** (gun models, hand
  poses): it was rejected twice. Ignore time estimates in agent-written docs: they run long.
- **Finish what the owner asked for** (owner, 2026-12-21: agents stop to ask too often). Carry on past small side effects and list
  them in the report. Treat a warning from another agent, a note or your own earlier plan as something to check, not a rule. Ask
  first only when a step could do serious harm the owner may not know about, such as losing work, or when two readings lead to
  different work. This loosens no rule in this file: pushing, voice generation, mission scripts, the safety rules and other
  agents' uncommitted work still need what they say.
- **Co-op overhaul in progress** on branch `coop-overhaul` (never pushed to `dev` until the owner merges): plan, rules and log in
  `docs/notes/coop-overhaul.md`.
- Missions: the owner loved mission 1 and hated Foreclosure v1 ("incoherent"). Wants a villain who controls the level and reacts,
  set pieces that force a way of playing, clear dialogue, a clear gated route through distinct places, enough enemies for the big
  tools. Write scripts plainly, villain-first; get the owner's OK on a script before building. Say "sections", not "beats".
  **Mission voices:** if a mission has an NPC without a saved Breeze TTS 2 voice (`docs/notes/voices.md`), ask the owner *"Do you
  have a voice sample for `<NPC>` yet?"* If no, leave their lines unvoiced (subtitles only) for later; if yes, train/save the voice
  in Breeze TTS 2 from their sample and generate the NPC's lines with it.

### Pushing (deploys the public site)

**Push only when the owner says "push".** Every push to `dev` rebuilds and publishes the friends' site
https://jaredb650.github.io/overpowered2/ (GitHub Pages, `.github/workflows/pages.yml`). Commit locally otherwise. Procedure:
1. Pin the exact SHA to push; check it fast-forwards `origin/dev` (`git merge-base --is-ancestor origin/dev <sha>`).
2. In a clean worktree at that SHA: `npx tsc --noEmit`, `npm run build`, and the whole Vitest suite.
3. Audit `dist/`: under `audio/music` only `manifest.json`; no secrets or keys; no file over 5 MB.
4. `git push origin <sha>:dev`; wait for the Pages run to finish (`gh run list --workflow pages.yml`).
5. Grep the live JS chunk for a string from the change to prove it shipped.

## Game facts — never get these wrong

- **There is no sprint. Shift = DASH.** There is **no ADS sway**. Holding Shift while aiming down sights = "focus" zoom only,
  capped at 3.5 s with a cooldown (hold-breath style; `src/weapons/adsZoom.ts`). **Exception: the Steady Hand hardware implant
  doubles it to 7 s** (cooldown −25%; owner-approved by name, 2026-12-02; `src/progression/hardware.ts`). Don't "fix" it back.
- **Bullet weapons have no spread** (owner's design; bullets go where the crosshair is). Never add spread or use it as a balance lever.
- **Shotguns are the exception: they keep pellet spread** (pump, Thresher, Deuce, any pellet gun). Never zero, flatten or "fix"
  shotgun spread, and never touch a shotgun spread value unless asked. The Thresher's slightly tightened spread stays.
- **One more exception, by the owner's order (2026-12-04): the SPRIG with its Auto Sear mod, in full auto only.** Its
  rounds land inside a circle drawn on the crosshair that opens as it fires (`src/weapons/sprig.ts`). Semi mode and the
  SPRIG without the sear are dead accurate. It is a deliberate meme upgrade: never remove the cone, never tighten it to
  nothing, and never copy it to another gun or mod.
- **And the Trommel's Improved gear ratio mod (owner, 2026-12-31):** it alone opens the gun's small cone, three times (0.012 to
  0.036 rad), for 25% more rate. The stock gun keeps its 0.012; its other mods never touch it.
- **Endless Humans has two parts. Rounds 1 to 10 are the Commander's: he comes down himself on round 10
  (`FINAL_WAVE = 10`, `src/enemies/commander/adaptations.ts`) and killing him fulfils the contract. The player is then
  offered **Overtime** once (accept, or clock out with the win). From round 11 General Whitcombe of Theatre Command runs
  the humans and the mode is truly endless (`src/enemies/outpost/overtime/`, `docs/notes/overtime.md`); **after accepting,
  death is the only way out.** **Every unlock must still land by the break after wave 9:** `lockWave()` in
  `src/contracts/shop/data.ts` maps a ware's wave to `min(FINAL_WAVE - 1, ceil(wave / 2))` for contract `outpost`, nothing
  may be locked behind an Overtime round, and call-ins are never sold. **Overtime never makes men tougher or better shots:**
  it gets harder by numbers, training, tactics, new troop types, ways in and the sky, and nobody arrives out of thin air
  (gate, rope or parachute). **Whitcombe uses no traps or tricks and never jokes;** the Commander's gadgets all retire with
  him. **In Overtime the radio never lies:** an order the player overhears always happens. Crucible ("Crucible mode" in UI)
  is truly endless with slower unlocks.
- **Overtime's two bosses are people:** a pilot in a captured Distraint Frame (W.O. Rook, round 18 and every twelfth
  after), and the Provost Marshal (round 24 and every twelfth after), who arrests the player with cuffs and a snatch drone.
  Neither may be rebuilt from the Juggernaut, the Titan or TIAMAT. Item 9, the cyborg, is not a boss: a chance each wave
  from round 15, no health bar, no slow motion.
- **Overtime's two swordsmen** (`docs/notes/duelists.md`): the Retainer (cyber samurai, light: fast, cuts bullets) on round 15, the Incumbent
  (cyber knight, heavy: 26 plates, never cuts bullets) on 21, both together on 27 and every sixth after. Both turn rockets. Parrying is
  how they are beaten; a kneeling one is executed with [F]. **Each blow is shown 0.42 s ahead, amber (a guard holds it) or red (only a
  parry does), never white, and the press alone parries it, tapped or held;** a parry always staggers him. No capes, no gilding. While a duel
  is on, soldiers hold fire on a player with a blade out and strikes wait.
- **Prisoner capture stays as designed:** 0.4 s hold to capture, released by a second tap. Prompt: "Tap [E] to question · Hold [E]
  to capture" with a fill ring. Questioning reveals nearby enemies. Capture pays about 300 in Endless Humans.
- Player text says **"brain chip"**, never just "chip". Brain chips (key T): Sonar, Thermal, Focus, Gun Kata (`src/contracts/chips.ts`).
- **Enemies never despawn** (flee rework: cornered enemies surrender, fight, fake-surrender with a grenade, cower, taunt, rarely
  suicide). Released prisoners may walk off and vanish; that's fine.
- **Slow-mo in co-op is the team's: one player slows everyone, and every screen says who** ("KESTREL used Focus", owner's decision,
  2026-11-18). The Focus brain chip, the SLOWMO perk, a Time Warp capsule and a boss's death slow the host's world for all players;
  each player keeps full speed (`playerDt`), as alone. **No slow-mo may start on any screen without that notice.** The team can hold
  the world slow for 12 s in a row; a downed or dead player cannot. Hit-stop, the Judge's fan slow-mo and the death beat do nothing
  in co-op. Rules and code: `docs/notes/coop.md`, "Time: the team's slow motion" (`src/net/world/slow.ts`, `clock.ts`).
- Mods are bought and fitted in the shop, never swapped mid-fight. Same-slot mods exclude each other; different slots stack.
- Original content only: no recreations of existing games, characters or levels; no real-world logos or brands. Real guns and
  other games are inspiration only.

## Hard safety rules

- **Music:** never commit, stage or ship anything under `public/audio/music/` except `manifest.json` (`src/audio/music.test.ts`
  checks git). Never `git add -A` (see Git).
- **Secrets:** the ElevenLabs voice key is kept outside the repo on the owner's Mac. Never print, log, copy or commit any key. No
  voice generation without the owner's approval. `.env*` is git-ignored; keep it that way.
- Never put the owner's email or personal details into any external service, request or commit body.
- **Port 5173 is the owner's dev server.** Never start, stop or reload anything on it. Run your own Vite on your own port with
  `OP2_NO_HMR=1` (turns HMR off so you never reload the owner's game), e.g. `OP2_NO_HMR=1 npx vite --port 5270 --strictPort`,
  and stop it when done. Kill only processes you started.
- **Browser:** never drive the owner's Google Chrome app: Playwright `channel: 'chromium'` only (shot.mjs does this). If a
  headless Chrome ever hijacks the owner's Chrome, kill only processes whose command line has `--headless`. Look-checks the owner
  will see render at **dpr 2, 1440x900** (the owner's Retina screen); functional proofs may use any size that is fast.
- **Compute (owner, 2026-11-18):** development is on a 32-core, 62 GB, RTX 4090 Linux machine. Every rule that existed to spare the
  old 8 GB Mac is lifted: run the whole test suite, run several browsers and Vite servers at once (each agent on its own port),
  no frame-rate caps unless a test is about low frame rate. The one limit: `tools/shot.mjs` queues runs on 3 machine-wide
  browser slots (`OP2_SHOT_SLOTS`), because 25 runs at once filled the memory. Kill what you started when you are done with it.
- Screenshots and probe output go to `tools/out/<your-folder>/` (git-ignored, not linkable from the repo).

## Git: several agents share one checkout

- Commit on `dev` directly. **Never** `git add -A`, `git add .`, `git commit -a`, `git stash`, `git checkout -- <file>` on shared
  files, or anything that rewrites others' uncommitted work.
- Other agents' uncommitted edits sit in the same files. Stage only your own hunks through a **private index**:
  ```sh
  export GIT_INDEX_FILE=<scratch>/idx-<you>       # a scratch folder outside the repo
  OLD=$(git rev-parse refs/heads/dev)              # the HEAD you build on
  git read-tree "$OLD"                             # right before staging, never earlier
  git apply --cached my-hunks.patch                # or: git update-index --add <your new file>
  git diff --cached "$OLD" --name-only             # must list ONLY your files
  git diff --cached "$OLD"                         # must show ONLY your lines
  TREE=$(git write-tree)
  [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ] && { echo "empty commit, stop"; exit 1; }
  NEW=$(git commit-tree "$TREE" -p "$OLD" -F msg.txt)
  git update-ref refs/heads/dev "$NEW" "$OLD"      # compare-and-swap: fails if a peer moved dev
  unset GIT_INDEX_FILE; git reset -q -- <your paths>   # resync the shared index
  ```
  Plain `git commit` with a stale index can silently revert a peer's commit; it has happened more than once. If `update-ref` fails,
  redo from `OLD=` on the new HEAD.
- zsh does not word-split unquoted `$FILES`: pass paths as separate words or an array, and keep the empty-tree guard above.
- **Leftovers on the owner's Mac** (not in a clone): uncommitted edits in `docs/notes/viewmodels.md`, `docs/notes/weapons.md`,
  `src/core/gameplay.ts`, `src/weapons/Weapons.ts`, `src/weapons/mods.ts` and an old stash. The owner hasn't decided; never stage them.
- Commit message: one plain sentence of what changed and why, then the trailer
  `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` (use the model that actually did the work). Do not push (see Pushing).

## Codebase map

Systems talk through `Ctx` (`src/core/contracts.ts`) and events; only `core/Game.ts` and sandboxes import concrete classes.
Clocks: `ctx.time` only (`dt` world, `playerDt` player and weapons, `realDt` UI); no `performance.now()`/`setTimeout` in gameplay.
No allocation in hot paths; pool everything with hard caps. Frame order and budgets: `docs/DESIGN.md` section 4.

| Path | What | Notes |
|---|---|---|
| `src/main.ts` | Entry: error capture, chunk-load retry, one-tab lock, sandbox routing, boot | `docs/notes/ui.md` |
| `src/core/` | `Game.ts` composition root and uncapped rAF loop; `contracts.ts` (Ctx); `gameplay.ts` (WeaponId, ModId); `cheats.ts`; `errors.ts`/`report.ts` (error reports); `oneTab.ts` (`claimTab`) | `docs/DESIGN.md` |
| `src/player/` | Movement (dash, slide, wall run, climb, vault, jump jet), camera rig, `tuning.ts` | `docs/notes/player.md` |
| `src/input/` | Bindings, input | `docs/notes/player.md` |
| `src/weapons/` | `data.ts` (TUNING, `bossHit`), `Weapons.ts`, `mods.ts`, one file per special (lance, kata, flak, helix, raufoss, smartaim...), `melee/`, `viewmodels/` (`models/<gun>.ts`, `kit/model.ts`, `poses.ts`, `rig.ts`) | `docs/notes/weapons.md`, `docs/notes/viewmodels.md`, `docs/proposals/weapons-update.md` |
| `src/enemies/` | Enemy data, AI, damage, armour, waves, bosses; `outpost/` human soldiers (squads, cover, morale, capture, prisoners); `outpost/overtime/` (rounds 11 on: the wave loop, the troop table, the bosses, strikes, the tank drop); `outpost/platoon/` (the platoon leader); `commander/` the villain director (`FINAL_WAVE`); `vehicles/` | `docs/notes/enemies.md`, `outpost.md`, `overtime.md`, `commander.md`, `vehicles.md` |
| `src/characters/` | SDF-baked models, rig, animation, anatomy, implants on the body | `docs/notes/characters.md` |
| `src/gore/` | Ragdolls (Rapier), severing, slicing, gibs, blood, wounds, muscles | `docs/notes/gore.md`, `wounds.md`, `docs/proposals/gore-ragdoll-proposals.md` |
| `src/fx/` | GPU particles, layers, recipes, stains | `docs/notes/fx.md` |
| `src/render/` | Renderer, post, materials, light volume, decals, dynamic lights, quality | `docs/notes/render.md` |
| `src/world/` | Maps (`map/`: `annex/` = Retraining, `fort/` = Defense, Holdfast = Foreclosure), kit, nav, breakables | `docs/notes/world.md`, `holdfast.md` |
| `src/contracts/` | Modes (`data.ts`), `shop/` (Procurement: `data.ts` wares, `lockWave`), `chips.ts` brain chips, loadouts, starters, `firstLaunch.ts`, `defense/` (Outpost Defense) | `docs/notes/contracts.md`, `fort.md` (Defense map) |
| `src/progression/` | Streaks, perks, `implants.ts`, stims, score, `callins/` (airstrike, Warthog, AC-130, choppers, nuke), `pickups/` (`pods.ts` supply pods) | `docs/notes/progression.md`, `docs/proposals/implants.md`, `air-support.md` |
| `src/campaign/` | Mission runner, cutscenes, parkour, `missions/` (outpost, foreclosure, retraining + `.lines.ts` dialogue) | `docs/campaign/*.md`, `docs/design/tutorial.md`, `docs/notes/voices.md` |
| `src/allies/`, `src/frame/`, `src/vehicles/` | Squad allies; the Distraint Frame (mech); flyable/gunner vehicles | `docs/notes/allies.md`, `frame.md`, `vehicles.md` |
| `src/net/` | Co-op: lobby, session, `authority.ts` (host validates guest hit claims), `world.ts`/`worldProtocol.ts` (snapshots), `pose.ts`, `turn.ts` (TURN relay URL, empty) | `docs/notes/coop.md`, `coop-audit.md`, `docs/research/coop-netcode.md` |
| `src/audio/` | Engine, `catalog.ts` (every sound id), music playlist, synth, voices | `docs/notes/audio.md`, `docs/notes/voices.md`, `docs/CREDITS.md` |
| `src/ui/` | HUD, menus (DOM + CSS), settings, `backdrop/gunstage.ts` (shop studio turntable), commander UI, error report | `docs/notes/ui.md` |
| `src/lab/` | Test Range and dev/cheat panel (`/?map=range`, `?dev=1`): mod rows (`mods.ts`), implants, spawn, settings; flags in `src/core/devflags.ts` | `docs/notes/lab.md` |
| `src/sandbox/` | `/?sandbox=<name>` test pages | |
| `tools/shot.mjs` | Headless screenshot harness (Playwright chromium) | header comment lists options |
| `tools/diff.mjs`, `tools/sheet.mjs`, `tools/lib/` | Picture difference; motion contact sheet; their pure maths | `docs/notes/devtools.md` |
| `tools/scripts/` | ~160 probe/bot scripts for shot.mjs; `coop-kit.mjs` (`startParty`, 2 to 4 page co-op proofs, loopback or WebRTC) | |
| `tools/bake/` | Offline character model bake (`npm run bake`) → `public/assets/` | `docs/notes/characters.md` |
| `tools/music/`, `tools/turn-worker/` | Soundtrack renderer; Cloudflare Worker for TURN relay + error log (not deployed) | `docs/notes/audio.md`, `docs/notes/coop.md` |
| `docs/` | `DESIGN.md`, `NEXT.md` (older playtest brain dump), `HANDOFF.md`, `notes/`, `proposals/`, `research/`, `campaign/`, `original/` (spec of game 1), `voice/` | |

Global co-op model: host-authoritative. Guests send hit claims; the host validates (`src/net/authority.ts`) and sends hit/sever/kill
events; guests run their own cosmetic gore. World snapshots every 100 ms (frame-gated, so fewer at low host fps), poses 20 Hz.
`bossHit()` turns an instakill (≥ 9999) on a boss into a 900 hit, for host and guest alike. Same-Wi-Fi routers can block peers; the
game tells the player. One game tab per browser (`claimTab`).

## Conventions

**Cheats:** open with the password `imalittlecheater` (`src/core/cheats.ts`; case, spaces and apostrophes ignored).

**Adding a weapon mod / weapon / brain chip / implant** — for a full new weapon (spec, multi-agent split, viewmodel + motion sheets, co-op parity, autonomous ElevenLabs + Earshot SFX, and live `clip.mjs` check), follow `.claude/skills/build-weapon/SKILL.md`. Every one needs all of:
1. A shop row in `src/contracts/shop/data.ts` (price, wave lock, a deadpan catalogue line in the existing voice). Check the lock
   via `lockWave`: it must unlock **before round 10 in Endless Humans** (incl. the Office variant). Crucible may be slower.
2. A cheat-panel (lab) row (`src/lab/mods.ts`, `src/lab/implants.ts`, or the matching panel list).
3. A Vitest test next to the code (see `src/weapons/*mods.test.ts`, `src/contracts/chips.test.ts`, `src/progression/implants.test.ts`).
4. Visuals on the first-person viewmodel **and** the shop studio model (`src/ui/backdrop/gunstage.ts` shows the same model parts).
5. Notes updated in `docs/notes/weapons.md` / `viewmodels.md` / `progression.md`.
6. Co-op: other players must see and hear it. A weapon needs its row in `REMOTE_FX` and a mod its row in `REMOTE_MODS`
   (`src/weapons/watch.ts`; `tsc` refuses without them), and anything it draws that is not a ray through `Combat.fireRay` or a
   projectile through `Combat.spawnProjectile` needs a `FireNote` kind and a `Watcher` branch. Add a case to
   `tools/scripts/coop-fx-matrix.mjs` and look at its screenshot pair. See `docs/notes/coop.md`, "Weapons on other screens".

**Adding a human troop type:** a sheet in the troop table (`src/enemies/outpost/overtime/`), a lab spawn button, a Vitest
test, its look on the body, its three layers of talk (his own lines, the squads' lines about him, exchanges with Whitcombe
or the platoon leader; rows appended to `chatter/lines.json`), a co-op proof row, and its section in `docs/notes/overtime.md`.

**Model quality bar (any geometry):** real form, never boxes. Bevelled 2D profiles (house mesher or `THREE.Shape` +
`ExtrudeGeometry` with bevel), chamfers, cut-outs, 2–3 contrasting materials, glow only as thin inset lines. No real logos.
No rolling or twisting in gun animations. Keep hand grips correct (`model.hand`, `model.pistolSupport` in
`src/weapons/viewmodels/kit/model.ts`); check close-ups at dpr 2. Art direction: cold blue world, warm colour only for what the
player does; blood saturated red (`docs/DESIGN.md` section 3).

**Sounds:** every catalog id is listed in `docs/notes/audio.md`. Owner-supplied files are **copied, never moved** from their
Downloads; they may be WAV inside `.mp3`. Trim the lead-in, level by measured loudness, credit in `docs/CREDITS.md`, re-render the
audio report if the catalog changes, run `src/audio/audio.test.ts`.

**Docs:** each system's note in `docs/notes/` is kept current with what was built (numbers, file names). Proposals go in
`docs/proposals/`, outside research in `docs/research/`. Never link scratch paths or `tools/out/` from docs as if they persist.

## Tools

- `node tools/shot.mjs --port <your port> --url "/?sandbox=gore" --out tools/out/<you>/x.png --dpr 2 --w 1440 --h 900 [--script tools/scripts/foo.mjs] [--eval "<js>"]`.
  **Always pass `--port`:** the default is 5173 (the owner's). If nothing answers on the port, it starts a private Vite on 5199
  with HMR off and closes it after.
- **Co-op regression suite:** `node tools/scripts/coop-all.mjs --port <yours> [--suite clean,bad,rtc,four,guest] [--lane <names>] [--only <text>] [--jobs 2]`
  runs every co-op browser proof with its parameters through `shot.mjs`, starts and stops its own Vite, retries a run that failed
  for a harness reason, skips what already passed on the same game, and writes `tools/out/coop/all/results.md`. Run it after any
  change to co-op; add a new proof as one line in its `PROOFS`. `docs/notes/coop.md`, "Testing".
- `tools/scripts/coop-kit.mjs`: the co-op test kit. `startParty(host, { transport: 'loop' | 'rtc', players: 2..4, mode, map, net, fps })`,
  `live`, `measure` and the rest; loopback (`?net=loop`, no WebRTC, no relays) is the default, `COOP_NET=rtc` is real WebRTC. Works
  on a fresh profile. `docs/notes/coop.md`, "Testing".
- Page hooks: `window.__op2.game` (state, setState) for scripts.
- **Dev-only helpers** (all in `docs/notes/devtools.md`; they run through `shot.mjs`, so pass your own `--port`):
  - `node tools/diff.mjs before.png after.png --out tools/out/<you>/diff.png`: changed pixels, percent and the box around the
    change as one JSON line, plus a difference picture, a before | after | difference strip and a zoom. `--max <percent>` fails.
  - `node tools/sheet.mjs --port <yours> --url "/?sandbox=viewmodels&weapon=smg" --eval "window.__vm.rig.reload(1)" --out tools/out/<you>/reload.png`:
    24 frames of motion on one image with the time under each (`--crop`, `--video out.mp4`, `--live` for co-op and menus).
    **Use it for anything that moves** (reloads, recoil, ragdolls, blood): a single screenshot cannot show it.
  - Repeatable pictures: `--wait 0 --script tools/scripts/steady-shot.mjs` (or `tools/scripts/lib/steady.mjs` in your own script)
    freezes the page clock and seeds `Math.random`; two runs are pixel-identical (on the gun: within 7 levels on 0.05 % of pixels,
    0 at the default threshold). Single player only. A `shot.mjs` script may
    export `before(page)`, run before the page loads.
  - **`node tools/solo-parity.mjs --old <port> --new <port>`: did this branch change single player?** Every mode, weapon,
    brain chip, call-in and menu played by a bot on two builds (the old one is a second worktree with its own Vite) and
    compared frame by frame; one line a scenario. Run it before merging anything that should leave single player alone.
  - `tools/scripts/soak-memory.mjs` (leak soak over Crucible waves; `SOAK_MODE=fixed` tells a leak from a pool filling) and
    `tools/scripts/perf-trace.mjs` (slowest frames and the functions in them).
  - `fast-check` for property tests (`src/net/pose.property.test.ts` is the pattern).

## Current state

See `docs/HANDOFF.md`: what's live vs local-only, pending batches, open owner questions, known broken things.
