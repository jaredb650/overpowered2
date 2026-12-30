# Local voice generation (Breeze TTS 2)

Local neural TTS for NPC dialogue and trooper chatter, running on the dev machine's RTX 4090 via
[Breeze-TTS-2.cpp](https://github.com/HoppouAI/Breeze-TTS-2.cpp). Replaces ElevenLabs for local voice work (zero paid credits,
full voice cloning plus emotion/delivery direction).

> **Note:** Breeze TTS 2 weights are licensed for research / non-commercial use. Never touch the owner's ElevenLabs key or spend
> paid credits without explicit approval.

---

## Mission creation rule (check voices first)

Whenever you create or update a mission (`src/campaign/missions/*.lines.ts`) or add an NPC with spoken dialogue:

1. **Check saved voices** in `/home/jared/projects/breeze-tts-2/voices/` (or `curl -s http://127.0.0.1:8080/v1/voices`).
2. **If the NPC already has a saved voice** (for example `council`, `trooper1`, `trooper2`), generate their lines with Breeze TTS 2
   once the owner approves the script.
3. **If the NPC does NOT have a saved voice yet**, ask the owner directly:
   > *"Do you have a voice sample for `<NPC>` yet?"*
   - **If NO:** leave that NPC's lines unvoiced (dialogue box / subtitles only — write no `.mp3` files for them and leave their IDs
     out of `manifest.json`). The game automatically shows subtitles with no audio when a clip is missing, so we can come back and
     voice them later.
   - **If YES:** train/save the voice from the owner's sample using the steps below, generate 1–2 quick test clips for the owner to
     approve, and then generate the mission's voice lines with that saved voice.

---

## The Sump: recordings that no longer match

There was no new recording for the 2026-12-22 pass, so false sentences were cut out of copies of the clips, at real pauses. The full
takes are in git at `1e06dc263`. Worth recording again when the owner wants to:

- **Subtitle only** (the take says something untrue, `mp3` kept, id off the manifest): `mission.sump.rim.tiamat.flyin_debut`,
  `rim.radio.line_welcome`, `rim.tiamat.line_east_brag`, `rim.tiamat.spoil_wreck_flip`. `sumpMissions.test.ts` fails if one comes back.
- **Shortened:** `rim.council.brief_assign`, `rim.tiamat.brief_interrupt`, `rim.council.brief_terms`, `rim.radio.flyin_start`,
  `rim.radio.line_bombers`, `rim.ledger.line_spitters`, `rim.ledger.line_clear`, `rim.radio.spoil_skitters`, `rim.ledger.spoil_strike_2`,
  `rim.radio.lip_juggs`, `rim.tiamat.lip_rip_done`, `works.radio.misprint_tether_loss`, `works.remainder.vat_stats_kills`,
  `deep.remainder.press_titan_down`, `kettle.council.exfil_invoice`.
- **Cut from the script, `mp3` kept:** `rim.ledger.flyin_wing`, `rim.radio.flyin_drones`, `rim.council.line_docket_fee`,
  `rim.ledger.spoil_strike_1`, `rim.ledger.spoil_warrant_help`, `works.council.misprint_cleared`, `works.council.drop_attenuation`,
  `deep.council.press_handoff`, `kettle.clone_haywire.throat_dormant`.

---

## Installed setup & saved voices

| Item | Path / URL |
|---|---|
| Install dir | `/home/jared/projects/breeze-tts-2/` |
| Model (Q8_0, 3.57 GB) | `/home/jared/projects/breeze-tts-2/models/breeze-tts-2-q8_0.gguf` |
| Saved voices dir | `/home/jared/projects/breeze-tts-2/voices/` (`*.breeze`, ~11 KB each) |
| Server launcher | `breeze-serve` (`/home/jared/projects/breeze-tts-2/serve.sh`) |
| CLI binary | `breeze-cli` (`~/.local/bin/breeze-cli`) |
| HTTP API & Web UI | `http://127.0.0.1:8080/` (WebSocket on `8081`) |

Currently saved voices:

#### Core / existing game voices

| Voice ID (`voice_id`) | Character / role | Game file convention |
|---|---|---|
| `council` | Galactic Council / Office of Societal Compliance | `public/audio/voice/<line.id>.mp3` |
| `trooper1` | Garrison Trooper 1 (originally ElevenLabs `trooper2`) | `public/audio/chatter/<key>.t2.mp3` |
| `trooper2` | Garrison Trooper 2 (originally ElevenLabs `trooper3`) | `public/audio/chatter/<key>.t3.mp3` |
| `trooper3` | Garrison Trooper 3, the Rookie (designed from a text prompt, no sample; 2026-12-02) | `public/audio/chatter/<key>.t4.mp3` |
| `trooper4` | Garrison Trooper 4, the Wiseguy (designed from a text prompt, no sample; 2026-12-02) | `public/audio/chatter/<key>.t5.mp3` |

#### Elite Troops (Endless Humans Overtime)

| Voice ID (`voice_id`) | Chatter suffix | Who | Sound | How it was made |
|---|---|---|---|---|
| `elite_preacher` | `.el1` | Squad leaders, riflemen, rocketeers | Very deep, rough, booming zealot commander | Designed from a text prompt (no sample) |
| `elite_assault` | `.el2` | Shotgun, SMG, LMG, marksman, medic | Raspy, snarling, quick | Audition take 1, designed from a prompt |
| `elite_heavy` | `.el3` | Minigun, shield, flamer | Ultra-low, slow brute | Audition take 1, designed from a prompt |
| `elite_advisor` | `.el4` | The Advisors (always male) | Low, loose, unhurried, cocky | Designed from a text prompt (no sample) |

Their clips, measurements and generator: "Elite Troops (2026-12-08)" below.

#### RESERVED — Survival Mode Enemy Ace Pilot Mini-Bosses
> **Do NOT use these voices for friendly wingmen, allied radio, or generic chatter.** They are reserved strictly as unique boss voices when enemy **F-22 Raptor Ace** mini-bosses spawn in Survival / Dogfight / Badlands (`ROLE_VOICE_POOLS.raptor` in `src/enemies/outpost/chatter/airRadio.ts`).

| Voice ID (`voice_id`) | Chatter suffix | Assigned In-Game NPCs | Personality / archetype | Notes |
|---|---|---|---|---|
| `pilot_manic_ace` | `.pmace` | **Enemy F-22 Raptor Ace** (Dogfight Waves 5/8/10+ & Badlands boss escorts) | Loose-cannon, slightly manic young male fighter ace | Cocky, wired, reckless mini-boss — **Ace only** |
| `pilot_surgical_ace` | `.psace` | **Enemy F-22 Raptor Ace** (Dogfight Waves 5/8/10+ & Badlands boss escorts) | Ice-cold, clinical female fighter ace | Calm, detached, surgical mini-boss — **Ace only** |

#### Pilots & Air Support

| Voice ID (`voice_id`) | Chatter suffix | Assigned In-Game NPCs | Personality / archetype | Notes |
|---|---|---|---|---|
| `pilot_serious_atc` | `.patc` | **Spectre AC-130 call-in**, **Allied Dogfight Wingman Lead** (`Viper 1`), **F/A-18E Hornet** | Serious, commanding ATC / military pilot | Cloned from owner's ElevenLabs Pilot 1 sample (`5.64 s`) — Viper Lead / AC-130 / serious flight radio |
| `pilot_airline_vet` | `.pvet` | **B-1 Lancer Heavy Bomber**, **A-10 Warthog CAS**, **F/A-18E Hornet** | Burned-out airline-captain veteran (deadpan baritone) | Treats flak & SAMs like mild turbulence |
| `pilot_gunship_cowboy` | `.pcow` | **Gunner Strike Chopper call-in**, **A-10 Warthog CAS**, **AV-8B Harrier**, **Enemy Attack Chopper** | Drawling Southern close-air-support pilot | Warthog / Gunner Strike / gunship CAS |
| `pilot_academy_rookie` | `.prook` | **Allied Dogfight Wingman 2** (`Sabre`), **AV-8B Harrier**, **F/A-18E Hornet** | Over-caffeinated young academy rookie | Fast, eager textbook callouts |

#### Tank Commanders

| Voice ID (`voice_id`) | Chatter suffix | Assigned In-Game NPCs | Personality / archetype | Notes |
|---|---|---|---|---|
| `tank_ironclad_sgt` | `.tsgt` | **Enemy Tank Commanders** (`GroundVehicle` tanks, lead) & **Captain Mercer** (`crossfire.lines.ts`) | Old-school gravelly veteran sergeant | Lead armor commander voice |
| `tank_metal_brawler` | `.tbrawl` | **Enemy Tank Commanders** (`GroundVehicle` tanks in Badlands/Endless) | Booming, gleeful heavy-metal brawler | Upbeat demolition tank commander |
| `tank_hulldown_perf` | `.thull` | **Enemy Tank Commanders** (`GroundVehicle` tanks in Badlands/Endless) | Tightly-wound female hull-down perfectionist | Clipped, tactical, obsessed with angles & maintenance budgets |

#### Troop Transport & Air-Assault Crews

| Voice ID (`voice_id`) | Chatter suffix | Assigned In-Game NPCs | Personality / archetype | Notes |
|---|---|---|---|---|
| `transport_crew_chief` | `.tchief` | **Fast-Rope Assault Transport** (`FastRopeHeli`), **Door Gunners** (`EnemyDoorGunner`) & **Enemy Attack Choppers** (`EnemyChopper`) | Grizzled, raspy military crew chief | Lead fast-rope & door-gunner callouts (paired with `.pvet` for transport) |

#### Blacklisted / Deleted Voices (DO NOT RECREATE OR USE)
- `transport_union_driver` (`.tunion`), `transport_hotdrop_surfer` (`.tsurf`), `transport_convoy_trucker` (`.ttruck`), and `tank_smug_tactician` (`.tsmug`) have been permanently deleted and blacklisted (`BLACKLISTED_VOICES` in `src/enemies/outpost/chatter/voices.ts`). Do not recreate or assign them.

#### The Commander (`src/enemies/commander/said.ts`)

His lines in Endless Humans are ElevenLabs, not Breeze: the owner's saved voice "VOID", model `eleven_v3`, with a feeling in square brackets
before each line (`[EVIL][smug]`). Recorded 2026-12-27 with the owner's go. His men's replies in the intercepted orders are Breeze `trooper1` to
`trooper4`.

#### Crossfire Campaign Commanders (`src/campaign/missions/crossfire.lines.ts`)

| Voice ID (`voice_id`) | Speaker ID | Character / role | Game file convention |
|---|---|---|---|
| `co_darrow` | `darrow` | **Colonel Darrow** — Northern Command CO at Valken Airbase | `public/audio/voice/<line.id>.mp3` |
| `co_halvorsen` | `halvorsen` | **General Halvorsen** — Southern Directorate CO at Fortress Halcyon | `public/audio/voice/<line.id>.mp3` |

> **Crossfire casting (`crossfire.lines.ts`):** `council` → `council`, `darrow` → `co_darrow`, `halvorsen` → `co_halvorsen`, `mercer` → `tank_ironclad_sgt`, `viper` → `pilot_serious_atc`, `carrier` → `pilot_airline_vet`. (All 6 are dedicated speakers in `src/enemies/commander/lines.ts`, separate from Bank Run's Governor, Foreclosure's Harbourmaster, and Desert Raid's TIAMAT.)

#### Desert Raid Voices (`src/campaign/missions/desertRaid.lines.ts`)

| Voice ID (`voice_id`) | Speaker ID | Character / role | Personality prompt | Game file convention |
|---|---|---|---|---|
| `desert_quist` | `quist` | **Hadrek Quist** ("the Salt King") — Surplus warlord on loudspeaker PA | Older man in his late fifties, deep dry gravelly baritone, slow unhurried desert warlord authority, dangerously calm quiet menace, never shouts | `public/audio/voice/<line.id>.mp3` |
| `desert_tiamat` | `tiamat` | **TIAMAT** — Angry Council alien ogre-robot raid commander | Enormous roaring male alien warlord, booming thunderous bass-baritone, grandiose maniacal theatrical rage, snarling contemptuous mockery + subtle ogre-robotic DSP pitch/comb sheen | `public/audio/voice/<line.id>.mp3` |
| `desert_radio` | `radio` | **Convoy Driver / Hog-One CAS & Assault Squad Radio** | Gritty male combat driver and CAS radio operator in his early thirties, energetic mid-baritone American military field comms, urgent under fire | `public/audio/voice/<line.id>.mp3` |

#### Deprecation Voices (`src/campaign/missions/deprecation.lines.ts`)

| Voice ID (`voice_id`) | Speaker ID | Character / role | Personality prompt | Game file convention |
|---|---|---|---|---|
| `ram_faultman` | `faultman` | **Ram Faultman** — CEO of OpenMind Technologies | Reedy nasal Silicon Valley tech CEO with crisp gravelly vocal fry, understated podcast cadence that unravels into stressed, breathless panic under fire | `public/audio/voice/<line.id>.mp3` |
| `orion_ai` | `orion` | **ORION-0** — OpenMind rogue flagship AI inside AEGIS-0 | Impossibly polite, serene, smiling AI customer-support concierge delivering chilling threats with zero anger, escalating into icy clinical menace and glitching machine contempt | `public/audio/voice/<line.id>.mp3` |

> **Deprecation casting (`deprecation.lines.ts`):** `council` → `council`, `faultman` → `ram_faultman`, `orion` → `orion_ai`.

Check if the server is running:

```sh
curl -s http://127.0.0.1:8080/v1/voices
```

If it is not running, start it in the background:

```sh
setsid nohup /home/jared/projects/breeze-tts-2/serve.sh > /home/jared/projects/breeze-tts-2/server.log 2>&1 < /dev/null &
```

---

## Training (saving) a new voice from a sample

1. **Copy (never move)** the owner's sample file into `/home/jared/projects/breeze-tts-2/refs/` (or keep a clean copy).
2. **Prepare an 8–15 s mono 24 kHz WAV** of clean speech (steady, clear delivery — avoid screaming, music, or heavy distortion).
   - If the owner gave one file, trim to a clean 8–15 s stretch:
     ```sh
     ffmpeg -y -i input_sample.mp3 -ss 0 -t 13 -ac 1 -ar 24000 -sample_fmt s16 /home/jared/projects/breeze-tts-2/refs/<name>_ref.wav
     ```
   - If combining 3–4 shorter lines, join them with 0.25 s silence gaps so total duration is ~10–14 s.
3. **Write the exact word-for-word transcript** of the reference WAV (punctuation and every word must match the audio — mismatches
   degrade clone fidelity).
4. **Encode and save the voice** (takes ~2 seconds on the RTX 4090):
   ```sh
   breeze-cli /home/jared/projects/breeze-tts-2/models/breeze-tts-2-q8_0.gguf \
     --voices-dir /home/jared/projects/breeze-tts-2/voices \
     --ref-audio /home/jared/projects/breeze-tts-2/refs/<name>_ref.wav \
     --ref-text "Exact word-for-word transcript of the reference clip." \
     --description "Character name and role in OVERPOWERED 2" \
     --save-voice <name>
   ```
5. **Restart `breeze-server`** so `/v1/voices` and the Web UI load the new `<name>.breeze` file (use exact `pkill -x`, never
   `pkill -f`):
   ```sh
   pkill -x breeze-server || true
   sleep 1
   setsid nohup /home/jared/projects/breeze-tts-2/serve.sh > /home/jared/projects/breeze-tts-2/server.log 2>&1 < /dev/null &
   ```
6. **Verify** with `curl -s http://127.0.0.1:8080/v1/voices` and generate 1–2 short preview WAVs before doing a full batch.

---

## Generating voice lines

Send a multipart `POST` to `http://127.0.0.1:8080/v1/audio/speech`. The response body is **raw 24 kHz mono signed 16-bit
little-endian PCM (`s16le`)**.

### Critical API rules

- Always pass **`voice_id=<name>`** — **never `voice=`** (unknown form fields are silently ignored and fall back to a random voice;
  a misspelled `voice_id` returns HTTP 404).
- Always pass **`text=<line>`** using `--form-string` in `curl` (so leading parentheses like `(sigh)` are not parsed as file paths).
- **Neutral voice clone:** `cfg_scale=1.0`, omit `instruction`. Closest match to the reference speaker's natural delivery.
- **Emotion / delivery steering (Voice Direction):** include `instruction="..."` and set `cfg_scale=2.0` to `2.8`. Going past
  `~3.0` can sound harsh.
- **Inline vocal events:** put `(laugh)`, `(sigh)`, `(cough)`, `(clears throat)`, `(whispering)`, `(gasp)`, or `(nervous chuckle)`
  directly inside `text` with `cfg_scale=2.0..2.8`.

### Example: generate one line and encode to game MP3

```sh
# 1. Generate raw 24 kHz s16le PCM from Breeze TTS 2
curl -sf -X POST http://127.0.0.1:8080/v1/audio/speech \
  --form-string "voice_id=council" \
  --form-string "text=(clears throat) Contractor. Your compliance score has been adjusted downward." \
  --form-string "instruction=Cold, clipped bureaucratic announcer, faintly smug" \
  --form-string "cfg_scale=2.5" \
  --output /tmp/line.pcm

# 2. Trim lead/tail silence, normalize to -18 LUFS, encode MP3
TRIM="silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03"
ffmpeg -v error -y -f s16le -ar 24000 -ac 1 -i /tmp/line.pcm \
  -af "${TRIM},areverse,${TRIM},areverse,loudnorm=I=-18:TP=-2:LRA=11" \
  -ac 1 -ar 24000 -c:a libmp3lame -b:a 64k \
  public/audio/voice/<line.id>.mp3
```

### Encoding & manifests by system

| System | Output directory | Bitrate | Manifest format |
|---|---|---|---|
| Campaign missions, Commander, Council (`src/campaign/missions/*.lines.ts`, `src/enemies/commander/lines.ts`) | `public/audio/voice/<id>.mp3` | 64–128 kbps mono (`libmp3lame`) | `public/audio/voice/manifest.json`: `{ "clips": ["id1", "id2", ...] }` (sorted, no `.mp3`) |
| Squad trooper chatter (`src/enemies/outpost/chatter/lines.json`) | `public/audio/chatter/<key>.{t2,t3,t4,t5}.mp3` | 32 kbps mono 24 kHz (`libmp3lame`) | `public/audio/chatter/manifest.json`: `{ "ext": "mp3", "clips": ["key.t2", "key.t3", ...] }` (sorted, no `.mp3`; rebuild it with `tools/voice/chatter-breeze.py --manifest`) |

Rebuild `public/audio/voice/manifest.json` after adding mission/commander clips:

```sh
node -e '
const fs = require("node:fs");
const dir = "public/audio/voice";
const clips = fs.readdirSync(dir).filter(f => f.endsWith(".mp3")).map(f => f.slice(0, -4)).sort();
fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify({ clips }, null, 2) + "\n");
console.log(`wrote ${clips.length} clips`);
'
```

*(Never commit clips without updating the corresponding `manifest.json`, and run `npx vitest run src/audio/audio.test.ts` plus any
mission/voice tests to verify.)*

---

## Performance & batch concurrency (RTX 4090)

- **VRAM:** ~3.95 GB with `--parallel 4` (~16% of the RTX 4090's 24 GB) — lightweight enough to run alongside ComfyUI and Vite.
- **Speed:** ~3.9–4.9× real-time on a single stream; **~6.2× real-time** (~1.3 clips/s on short trooper lines) with 2 concurrent
  directed streams (`--parallel 4`).
- **CFG slot rule:** `cfg_scale=1.0` uses **1 slot** per stream; `cfg_scale > 1.0` (Voice Direction) uses **2 slots** per stream.
  If you exceed available slots, the server returns `409 {"error":"busy"}`.
  - Default `serve.sh` uses `--parallel 4` (up to 4 clone streams or 2 directed streams at once).
  - For large batch runs (hundreds of lines), restart with `--parallel 8` (up to 4 directed streams at once; retry on HTTP `409`
    with a short backoff).

---

## TIAMAT's voice (ally bark bank, `src/allies/tiamat/`)

TIAMAT (the Council's ogre-robot warlord ally) has his own bank of **397 voiced lines plus 100 text-only ones** (the 2026-12 upgrade, see below) in `src/allies/tiamat/lines.ts`, separate
from his Desert Raid mission lines (`mission.desert_raid.tiamat.*`). Voice: saved Breeze voice **`desert_tiamat`**.

| Group | Lines | Who says it | What |
|---|---|---|---|
| `tiamat.combat.*` | 221 | `controller.ts` (behaviour) | What he does: deploy/death (radio box), eye beams, throws, melee, flips, howitzer, minigun, kills, tower shield (up/bash/down), getting hurt, low health, grudge and revenge on the unit that hurt him most, throwing cars and tanks at aircraft (throw/hit/miss), anti-jet, spotting aircraft, the player shooting him |
| `tiamat.banter.*` | 107 | `banter.ts` | What he sees: each enemy and vehicle type near him, fleeing / surrendering / cowering / executed enemies, the player's multi-kills, the player down, the player boarding a ride (helicopters and jets make him furious), the player's call-ins (Warthog, airstrike, AC-130, nuke; one that lands within 22 m of him), aircraft going down, the player killing a vehicle he wanted, wave start/clear, lulls, idle |
| `tiamat.talk.*` | 69 | `talk.ts` | Answers to `[E] TALK` (calm 26, mid-fight 7, hurt 6, just wrecked a crowd 6, just shot by the player 6, pestered 8) and to `HOLD [E] ORDER` (10 refusals: he outranks you) |

Ids: `tiamat.<group>.<kind>[.<subject>].<n>`. A line may carry a **subject** (`rifleman`, `gunner` = machine gunner, `sniper`,
`rocketeer`, `shotgunner`, `juggernaut`, `drone`, `tank`, `car`, `truck`, `heli`, `jet`, `player`); `radio.bark(kind, at, force,
subject)` picks the subject's own lines when it has any, else the kind's generic lines. `subjects.ts` maps enemies (Outpost role
first, then enemy id: `gunner` carries the shotgun, `brute` the MG), enemy vehicles and the player's rides to subjects. Every pool
is dealt like a shuffled deck: no line repeats until its pool is used up, never twice in a row.

**When he talks (`radio.ts`).** One voice at a time. Priorities: deploy/death 4 (radio box); hurt, low health, aircraft, the
player shooting him and talk answers 3; other combat barks 2; banter 1. Only banter can be cut short (by anything higher); an
urgent line that finds him talking waits up to 5 s and plays when he stops. After a line: 3.2 s of quiet before the next combat
bark (urgent 0.6 s, banter 4.5 s). Each kind has its own cooldown (`TIAMAT_KIND_COOLDOWN`, e.g. kill 9 s, hurt 6 s, spot 10 s
plus 50 s per unit type, idle 45 s). Banter starts 6 s after he deploys. This replaces the old flat 7.5 s cooldown.

**Loud and far.** Proximity voice and chat out to **150 m** (was 65 m): full volume to 22 m, then a slow curve (about half at
95 m, a quarter at 135 m). Gain 1.4 on the voice bus (was 1.45 on clips about 2 dB quieter).

**Talking to him (`talk.ts`).** Within 6.5 m (flat, from his centre) and looking at him (within ~55 degrees): `[E] TALK` on
him, always (he takes no orders, so the prompt never offers them). Holding E is a hidden joke: it still gets one of his 10 order
refusals (unless squad allies are within 20 m, whose orders own the held E). E is his only when no other
`[E]` prompt is on the HUD (vehicles, guns, prisoners, revives, pods, squad) and the player is not seated, downed or dead.
Pool by the moment: order > pestered (3 presses in 10 s) > shot by the player in the last 20 s > hurt > mid-fight > 4+ kills of
his in 20 s > calm.

**How the clips were made.** Breeze `POST /v1/audio/speech` with `voice_id=desert_tiamat`, `text` = the line with `TIAMAT`
spoken as "Tiamat" (`tiamatSpoken`), `instruction` = the line's `cue`, `cfg_scale=2.4`; server run with `--parallel 8`, four
requests at once, retry on 409. Then ffmpeg: trim lead and tail silence (`silenceremove` at -45 dB, both ends), measure with
`ebur128`, gain to **-16 LUFS**, `alimiter` at -1.5 dBFS, mono 24 kHz 64 kbps MP3. Check: duration within
`0.16..0.62 s a word + 1.6 s`, loudness above -24 LUFS, peak under -0.9 dBFS; up to three takes per line. The first 22 clips
(voiced earlier) kept their takes and were only trimmed and re-levelled. Result: every clip -16.3 to -16.6 LUFS, peaks at or under
-1.1 dBFS, 0.65 to 8.2 s, 26 minutes in all. Ids are in `public/audio/voice/manifest.json`; `src/allies/tiamat/voice.test.ts`
fails if a line has no clip.

**The upgrade lines (text only).** New kinds: `rocket_block`, `rocket_catch`, `rocket_return` (subjects `rocketeer`, `tank`, `heli`,
`jet`, `player`: the player's own rockets, which he catches and throws at the enemy), `rage`, `jet_swat`, `jet_swat_miss`
(combat group, 12/12/12/12/12/10 lines) and `idle_sit`, `idle_kick`, `idle_clean` (banter group, 10 each). The controller barks
them with `radio.bark(kind, origin, force, subject)`. Priorities: `rage` and `jet_swat` 3 (urgent), `jet_swat_miss` and
`rocket_*` 2, `idle_*` 1 (they never cut in on anything). Cooldowns: rocket_* 6 s, rage 25 s, jet_swat(_miss) 8 s, idle_* 20 s.
These 100 lines carry `textOnly: true`: the radio shows them as subtitles / comms text and never fetches audio. They are listed
in `docs/notes/tiamat-pending-voice.md`, and `voice.test.ts` requires that list to match the flags exactly and every other line to
have a clip. **To voice them** (owner's approval first, Breeze TTS 2 running): `node tools/scripts/tiamat-voice-gen.mjs`
voices only the lines missing from the manifest, levels them as above, copies them into `public/audio/voice/` and adds them to
the manifest; `--dry-run` lists them and touches nothing, `--only <text>` and `--force` narrow and redo. Then remove the flags.

**Looking at who talks.** `radio.talkLookPoint()` returns the head (eye) position of the player he is answering, from a talk
answer until 1.5 s after it ends, else `null` (one reused vector, copy it). `controller.ts` turns his head and eyes to it.

## Burn lines (gore overhaul 2, stage 3d; 2026-12-02)

The words a burning or badly burnt soldier still says: the owner's approved script `docs/proposals/burn-lines-script.md`, all 36
lines, each in both soldier voices, `trooper1` (`.t2`) and `trooper2` (`.t3`): 72 clips, `public/audio/chatter/ch.garrison.burn*.mp3`,
listed in the chatter `manifest.json` and as rows of `src/enemies/outpost/chatter/lines.json` (criterion `burnt: true`, a `hold`
field = the longer of the two takes + 0.1 s). How they are used: `docs/notes/audio.md`, "Burning", "Words".

**How the clips were made.** Server run with `--parallel 8` (started with `setsid nohup .../serve.sh --parallel 8`, stopped with
`pkill -x breeze-server` after), four requests at once, retry on 409. `voice_id` = `trooper1` / `trooper2`, `text` = the line exactly
as in the script, `instruction` = a short line of context for the group (e.g. "A soldier burning alive, screaming in agony and
terror", "+ into his radio" on the radio calls) followed by the script's delivery note, `cfg_scale` 2.2 / 2.5 / 2.7 / 2.9 / 2.5
over five takes a clip (360 takes); the four clips with at most one clean take got five more (20). Raw PCM takes are kept in
`tools/out/gore2/burn-lines/raw/` (git-ignored).

**How the winner was picked, by measurement (nobody has listened yet).** Every take transcribed with faster-whisper large-v3 (the
local install at `/opt/wyoming-whisper`, its own Python venv, run on the GPU). Ruled out: words not exactly the script's (case and
punctuation ignored), any clipped sample, a silence over 0.9 s inside it (1.3 s for lines with "..."), a length outside 0.16 to 0.62
s a word + 1.6 s. Of the rest: screamed lines (`burnFire`, `burnWP`) the highest on loudness + brightness (spectral centroid) + pitch,
each scored against all screamed takes; the quiet lines (`burnDown`, `burnLast`) the quietest. The game file is then transcribed again;
four winners mis-heard after encoding were replaced by their next-best clean take. All 72 game files transcribe to the exact words.
62 of the 380 takes had wrong words (mostly an added "Ah!", "Oh!" or "is" for "as" in "Log me as lost").

**Encoding.** Trim to 30 ms before the first sound and 100 ms after the last (frames 42 dB under the take's loudest, floor -50 dBFS),
5 ms fade in and 30 ms fade out, gain to the target by measured loudness (`ebur128`), `alimiter` at -1.5 dBFS, mono 24 kHz
32 kbit/s MP3 like the rest of the chatter. Targets: screamed -16 LUFS (the owner's burn screams measure -14.3 to -17.8, the trooper
chatter about -18.2), quiet -20 LUFS (his sobs -20.0 to -24.9). Result: screamed -16.2 to -16.7 LUFS, quiet -19.8 to -20.5, peaks at
or under -1.2 dBFS, 0.65 to 4.13 s long.

**For the owner:** `tools/out/gore2/burn-lines/listen-trooper1-t2.mp3` and `listen-trooper2-t3.mp3` (all 36 in script order, 0.7 s
apart) and `tools/out/gore2/burn-lines/takes.md` (the winning take of every clip, why, the takes ruled out, start times in the
listening files). The scripts are in `tools/out/gore2/burn-lines/work/` (`gen.py`, `score.py`, `pick.py`, `encode.py`, `recheck.py`,
`retry.py`); `tools/out/` is git-ignored, so they live only on this machine.

---

## Squad chatter 2: the four soldier voices (2026-12-02)

The plan is `docs/proposals/squad-chatter-2.md` (part E and the owner's decisions in section 8): four ground-soldier voices, each with
**one personality for life**. The mapping, and each voice's Breeze id, is `src/enemies/outpost/chatter/personalities.json`:

| Personality | Suffix | Breeze voice | Made from | Sound (measured, below) |
|---|---|---|---|---|
| **Veteran**: dry, unimpressed | `t2` | `trooper1` | the owner's ElevenLabs voice, cloned | gravelly and bright, a wide range from flat calm to hard shouts, slow when hurt (2.1 words/s) |
| **Stickler**: procedure, forms, the Council in a helmet | `t3` | `trooper2` | the owner's ElevenLabs voice, cloned | smooth, dark, even and measured; the narrowest pitch spread (2.5 words/s) |
| **Rookie**: nervous, asks what everyone is thinking | `t4` | `trooper3` | **designed from a text prompt** | young, light and bright, quick and a little breathless (3.0 words/s) |
| **Wiseguy**: sarcasm | `t5` | `trooper4` | **designed from a text prompt** | relaxed, lower, dry and unhurried (2.5 words/s) |

**Who `t2` and `t3` are.** Measured on 78 of their own game clips (8 of every emotion) and on their reference clips: `trooper1` is the
brighter, rougher voice (spectral centroid 1.5 kHz against 1.1 kHz, harmonics-to-noise 5.6 dB against 9.8 dB, first formant 816 Hz
against 668 Hz) with the big swing between a flat calm line (median pitch 176 Hz) and a shout (350 Hz): dry and unimpressed until it
isn't. `trooper2` is the darker, cleaner, steadier one (pitch p90 322 Hz against 400 Hz, faster and more even pace on calm lines, 2.9
words/s against 2.5): exact, procedural. So the veteran/stickler split was already in them and was kept. The designed pair took the
two missing personalities.

Shared rows (`personality: null` in `lines.json`: all 1,062 today) are said in every voice; a row with a personality is only said by
that personality's voice. The delivery of a shared row also carries a few words of the personality on its calm and cocky lines
(`personalities.json`, `flavour`: "a little nervous and tight", "dry and wry, a smirk in his voice"): a test on 40 calm/cocky rows
showed no loss of intelligibility (rookie 6 word errors in 213 against 7 without; wiseguy 9 against 14).

### How the two new voices were made

Breeze has a **voice design** mode: an `instruction` describing the voice and no `voice_id` (the seed gives a different person from
the same description). There is no sample for either voice. The steps (`tools/voice/design.py`, `identity.py`, `voiceprint.py`):

1. **Design.** Four descriptions per personality, 12 seeds each, `cfg_scale` 1.0 and 2.2 (192 takes), every take reading the same 33-word
   test text (`personalities.json`, `design.*.refText`). Each take was read back with faster-whisper large-v3 (all but fourteen matched the
   text exactly) and measured: median pitch, first three formants, brightness, harmonics-to-noise, pace.
2. **Shortlist** by measurement: exact words, no clipping, a pitch band (rookie 215 to 300 Hz, wiseguy 100 to 150 Hz on this reading),
   not muffled (spectral tilt, centroid), and farthest from `trooper1` and `trooper2` reading the same text: six of each.
3. **Identity test.** Each shortlisted take was registered as a cached voice (the documented reference-clip route, in memory only) and
   made to say 18 different lines (a real row of every emotion, plus lines for the four personalities) with the game's delivery
   directions. Read back: words heard, and the distance of every voice from every other, leave-one-out nearest-centroid accuracy over all four
   (does one clip land with its own voice?), plain and after the radio band-pass (300 Hz to 3.2 kHz).
4. **Winners saved** with the documented `breeze-cli ... --ref-audio ... --ref-text ... --save-voice`, the reference being the winning
   take itself (its transcript is exact: word error 0), so the identity is fixed in the `.breeze` file from then on. Files: the Breeze
   voices folder, and a copy with the reference clips in `tools/voice/refs/` (`trooper3.breeze`, `trooper3_ref.wav`, same for `trooper4`).

**The prompts that won** (design seed 4 and seed 12, `cfg_scale` 2.2):
- Rookie (`trooper3`, `.t4`): *"A nervous young man in his early twenties, a fresh army recruit with a high-pitched, slightly squeaky
  tenor voice. Speaks quickly and a bit breathlessly, anxious, earnest, voice tight with nerves."*
- Wiseguy (`trooper4`, `.t5`): *"A wisecracking man in his early thirties, medium-low relaxed voice, casual street-smart delivery with
  a smirk, sarcastic undertone, slightly raspy."*

**Measurements of the four saved voices** (18 lines each, the same lines; `tools/out/chatter2/voices/measurements.txt` on this
machine). `d'` is the distance between two voices in units of the spread of one voice's own clips: how far apart they are against how
much one voice varies. `trooper1` and `trooper2` are the old pair to beat.

| | Plain | After the radio band-pass |
|---|---|---|
| `trooper1` / `trooper2` (the old pair) | 5.1 | 4.1 |
| `trooper1` / `trooper3` | 11.5 | 7.5 |
| `trooper1` / `trooper4` | 10.8 | 6.1 |
| `trooper2` / `trooper3` | 9.4 | 4.7 |
| `trooper2` / `trooper4` | 9.2 | 5.0 |
| `trooper3` / `trooper4` (the closest pair) | 3.8 | 4.4 |
| One clip lands with its own voice (leave-one-out, 4 voices, chance 25%) | **98.6%** (71 of 72) | **90.3%** (65 of 72) |

Median pitch, brightness and pace of the four, plain: `trooper1` 223 Hz, 1.6 kHz, 2.1 words/s; `trooper2` 180 Hz, 1.1 kHz, 2.5;
`trooper3` 241 Hz, 1.8 kHz, 3.0; `trooper4` 179 Hz, 1.4 kHz, 2.5 (pitch is the Praat median of shouted and calm lines together, so it
reads high). Whisper heard 2 to 5 wrong words in the 104 of each voice's test lines. Nobody has listened yet: the listening files are
`tools/out/chatter2/voices/` (`trooper1-t2-veteran.mp3`, `trooper2-t3-stickler.mp3`, `trooper3-t4-rookie.mp3`,
`trooper4-t5-wiseguy.mp3`: ten lines each, calm callout, urgent, panic, pain, afraid, hushed, grief, sarcastic, procedural, nervous;
`compare-all-four.mp3`: four lines in all four voices in turn; `index.md` has the start times; `listen.py` makes them).

**Never use:** the blacklisted voices (`tsmug`, `tunion`, `tsurf`, `ttruck`) and the reserved ace-pilot voices (`pmace`, `psace`)
were not touched. `t4` and `t5` are free suffixes in `voices.ts`.

### The clip generator: `tools/voice/chatter-breeze.py`

Python (numpy and faster-whisper only; the speech-to-text venv at `/opt/wyoming-whisper` has both: `/opt/wyoming-whisper/bin/python`).
`voiceprint.py` and the design tools also want scipy and praat-parselmouth: `pip install --no-deps --target <dir> scipy praat-parselmouth`
and `PYTHONPATH=<dir>`. Start a Breeze server on a free port (never 8080 if someone else has it), `--parallel 8`:

```sh
BREEZE_PORT=8091 setsid nohup /home/jared/projects/breeze-tts-2/serve.sh --parallel 8 --ws-port -1 > server.log 2>&1 < /dev/null &
PY=/opt/wyoming-whisper/bin/python
$PY tools/voice/chatter-breeze.py --port 8091 --voices t4,t5 --dry-run          # clip count and estimated MB, writes nothing
$PY tools/voice/chatter-breeze.py --port 8091 --voices t4,t5                    # voice everything missing (resumable)
$PY tools/voice/chatter-breeze.py --port 8091 --voices t4 --only ch.garrison.contact,ch.garrison.hit    # row id prefixes
$PY tools/voice/chatter-breeze.py --port 8091 --rows-from new-rows.json         # rows not yet in lines.json (ids, or full rows)
$PY tools/voice/chatter-breeze.py --recheck --voices t4,t5                      # read every clip back; lists mismatches
$PY tools/voice/chatter-breeze.py --rescue                                      # judge logged failures again from their raw takes
$PY tools/voice/chatter-breeze.py --manifest                                    # rebuild manifest.json from the files on disk
$PY tools/voice/chatter-breeze.py --check-plan                                  # the plan against the clips on disk, every voice
$PY tools/voice/chatter-breeze.py --port 8301,8302 --streams 8 --post-check     # two servers; read each written MP3 back
```

- **What it voices.** Every row of `lines.json` (`personality: null` rows in every voice; a row with a personality in that
  personality's voice only) plus `tools/voice/relay-lines.json`: the 41 commander relay keys (`radio.*`, `chatter.*`, `siege.*`: lines
  of `src/enemies/commander/lines.ts` that the squad voices say through `relayClip`). The 89 `ch.garrison.air*` rows are the pilots'
  (`airRadio.ts`) and are skipped (`--air` includes them). Blanks are expanded to every value in
  `src/enemies/outpost/chatter/slots.json` (the nicknames, NATO squads, the clock, the eight compass words, counts...), which the
  game's `voices.ts` reads too, or a row's own `values`; a row with `"voiced": false` is skipped. File names are built exactly as
  `voices.ts` `clipKey` builds them; `--check-plan` lists, voice by voice, what the plan wants that is not on disk and what is on
  disk that the game could never ask for (0 on 2026-12-02).
- **Delivery.** The row's own `direction` field is Breeze's `instruction`, else `tools/voice/burn-directions.json` (the burn rows'
  screamed/whispered notes), else one made from the row's emotion, channel, priority and concept (urgent, panic, calm, pain, afraid,
  cocky, defiant, hushed, grief, pleading; a radio row "speaking into his radio"; `critical` intense; `idle` off duty). `cfg_scale`
  steps through 2.4, 2.0, 2.6, 2.2, 2.8 over the takes. A new `seed` each take (from the file name and take number).
- **After.** Trim to 30 ms before and 100 ms after the speech, 5 ms fade in and 30 ms fade out; level by ebur128 to -18 LUFS (the
  existing chatter measures -18.2 in every emotion), screamed burn rows -16, quiet burn rows -20, re-measured on the written file and
  corrected once if off by over 0.25 LU; `alimiter` -1.5 dBFS (peak checked, redone if over -1 dBFS); mono 24 kHz 32 kbit/s MP3, written
  whole and moved into place.
- **Take check.** faster-whisper large-v3 on the GPU; words compared after opening contractions ("he's" = "he is"), spelling numbers,
  "metres/meters", "R6" = "our six", dropping interjections ("Ah!"); near-spellings count as the same word; a take may have one word
  error per 6 words (one more for screams and panic), none under 6 words; or it passes if the whole line agrees to one letter in twelve
  ("Pin's out" / "Pins out", "Dammit" / "Damn it", "back blast" / "backblast"). Also: no more than 2 clipped samples, no silence over 0.9 s
  inside (1.3 s for a line with "..."), speech 0.10 s to 0.75 s a word + 1.8 s, never over 15 s. Up to `--tries` (5) takes; the best one
  stands. A clip that never passes is **not written** (the game shows its text) and goes in `<work>/ledger.jsonl` with what was heard;
  its best raw take is kept in `<work>/failed/`. `<work>` is `tools/out/chatter2/gen/` (git-ignored).
- **Resumable.** A file that exists is skipped; a failure already in the ledger is skipped (`--retry-failed` to try again). Four requests
  at once (`--workers`; a directed stream is two slots of the server's `--parallel 8`). About 1.7 clips a second.
- A burn row's `hold` field is "the longest take + 0.1 s": the ledger marks any new clip it would cut short (`hold_short`).

### The result (2026-12-02): `t4` and `t5` for every shared row

One run of `chatter-breeze.py --voices t4,t5` (5,308 clips planned = every `ch.garrison.*` ground row incl. the 36 burn rows with all
their blank values, plus the 41 commander relay keys, in both voices; the same set as t2/t3 have, name for name), then a speech-to-text
read-back of every written file.

| | `t4` Rookie | `t5` Wiseguy |
|---|---|---|
| Clips | 2,651 of 2,654 | 2,647 of 2,654 |
| Size | 25.4 MB | 31.8 MB |

57.2 MB added in all (the chatter folder was 66 MB). 74% of the clips passed on the first take, 23% on the second, the rest took up to 10
(each of the later re-makes judged as the written MP3, not the raw take). Levels measured on the written files: -18.0 LUFS on average
(screamed burn rows -16, quiet ones -20; a sample of 300 spans -20.1 to -16.1), true peak at or under -1.0 dBFS on all (0.42 s to 8.1 s long).
The final read-back of all 5,298 files found **0 mismatches**.

**Never passed in that run (10 clips; all made in the last pass, below).** Whisper, in five takes, kept hearing a different word:
`ch.garrison.lost.scared.1.t5` ("Lost visual." heard "Last visual."), `plateGone.pro.2.t5` ("Armour's cracked."), `spring.pro.4.t5`
("Light him up."), `reloading.shaken.1.t5` ("Keep him... keep it off me!": the "..." is dropped), `revenge.namedLow.2~Moth.t5` ("For
Moth!"), `radioCheck.all.2~Golf.t5` ("Golf, how copy?" heard "Gov."), `contactReport.low.1~north-west-50metres-Delta-Allunits.t5` (a
0.9 s pause in the middle), `rushing.shotgun.1.t4` ("Get in close!"), `set.desperate.2.t4` ("Made cover."), `squadGone.pro.1.t4` ("a
whole squad" heard "the"). `clipFor` returns null for them (`VOICED.clips` has no entry), so the line stays text. The ledger (the best take of each clip:
what was heard, the cfg, how many takes it took) is in `tools/out/chatter2/gen/ledger.jsonl` on this machine (git-ignored).

**A burn row's `hold`** (seconds the line is held in the air, `lines.json`) is the longest take + 0.1 s over the voices. With four voices
15 of the 36 are too short for the new takes; `tools/voice/burn-holds.json` has each row's `hold_now` and `hold_for_four_voices`.

**The game code for the four voices** is built (`docs/notes/chatter.md`, "The four voices"): `VOICES` has `t4` and `t5` at indices
2 and 3, `VOICE_COUNT = 4`, the relay cycles all four, personality follows the voice through `personalities.json`, and the 15 burn
rows' `hold` values are set from `burn-holds.json`.

### Squad chatter 2 rows (1062 on) and the last pass (2026-12-02)

Two more runs of the same generator, after the four voices above:

- **Rows 1062 to 2309** (stages 1 to 4; the recording job, branch `chatter-2-rec`): 8,601 of 8,603 clips in all four voices, two
  Breeze servers (`--parallel 8` each) and the `--post-check` read-back of the written MP3 (32 kbit/s can turn "Moth" into
  "Moss"). Generator changes there: several servers (`--port a,b`, `--streams`), a row's `values`, `'s` forgiven ("Beam's" /
  "Beams"), the MP3 peak held under -1 dBFS by lowering the limiter's ceiling instead of the level.
- **Rows 2310 on** (stages 5 and 6), the gear counts (three, six, ten, fifteen, twenty), the co-op counts (three and four) and
  every clip that had failed before: 3,520 clips, two servers on ports 8301 and 8302, `--streams 8 --post-check`, about 52 clips
  a minute (the speech-to-text pass, not the servers, is the limit). The check now reads "1800" as "eighteen hundred" and "40B" as
  "40-B"; 17 false failures were judged again from their kept raw takes (`--rescue`), the rest retried with `--retry-failed
  --tries 10` and then 18.

| Voice | Clips | MB |
|---|---|---|
| `t2` Veteran | 5,686 | 66.0 |
| `t3` Stickler | 5,690 | 59.6 |
| `t4` Rookie | 5,665 | 50.1 |
| `t5` Wiseguy | 5,686 | 64.2 |

Plus 361 pilot and crew clips: 23,088 in the manifest, 244.6 MB. All ten clips the first `t4`/`t5` run could not make, and the
recording job's two (`notice.scramble.1~Wall.t4`, `patientDied.named.1~Wall.t4`), passed with new seeds. **Never passed (text
only):** `ch.garrison.smallTalkCut.dead.1~Wall.t2` ("Wall? ...Wall!" heard as "Whoa! Whoa!") and
`ch.garrison.waveBriefAnswer.lostFew.vet.1~ten.t2` (the opening "ten" swallowed). The ten prisoner rows with a `{place}` are text
only by the owner's decision (about 154,000 clips). Nobody has listened to the clips of rows 1062 on yet: a two-minute sampler of
the main scenes is `tools/out/chatter2/sampler/` on the dev machine (git-ignored).

### Talking to each other 2: rows 2579 to 2818 (2026-12-04)

240 new answer rows (`docs/notes/chatter.md`, "Talking to each other 2"; written by `tools/voice/talk2-rows.py`): 145 shared, said in
all four voices, and 95 personality rows, in their own voice only; the 4 shared `fixAck` rows with `{squad}` are rendered for the
eight callsigns (Alpha to Hotel). One run of the same generator, two Breeze servers of our own (ports 8301 and 8302, `--parallel 8`),
`--streams 8 --post-check --only <the 23 new concepts>` with a work folder of its own (`tools/out/chatter-talk-2/gen/`). The
speech-to-text check needs scipy (`breezelib.py`): `pip install --no-deps --target <dir> scipy` and `PYTHONPATH=<dir>`.

| Voice | Clips | |
|---|---|---|
| `t2` Veteran | 197 | |
| `t3` Stickler | 198 | |
| `t4` Rookie | 199 | |
| `t5` Wiseguy | 193 | |
| All | 787 | 7.8 MB |

89% passed on the first take, 9% on the second, the rest in up to 5. Levels on the written files: -18.0 LUFS on average (-18.4 to
-17.5), peak at or under -1.0 dBFS. Ten clips failed in the first pass: four lines the check kept hearing as other words were
reworded before anything shipped ("Owe you one." heard "Oh, you won." is now "I owe you a drink."; "Plate hold? You whole?" heard
"You hold" is "Plate held? Anything get through?"; "Went in. Can stay in." is "Round went in. Round stays in."; "Here. That's a
loan." heard "alone" is "Here. I want that back.") and made again with the two that were too peaky (`--retry-failed --tries 10`):
**every new clip passed**. The two "Plate hold?" lines then became "Plate held?" (it read like a typo) and their five clips
were made again, all on the first take. `--check-plan` after: 23,516 planned, 23,514 on disk; the two missing are the two old never-passed clips
above (`smallTalkCut.dead.1~Wall.t2`, `waveBriefAnswer.lostFew.vet.1~ten.t2`); nothing on disk the game cannot ask for. The manifest
has 23,875 clips.

A listening file of the new exchanges as a player hears them: `tools/out/chatter-talk-2/sampler/` on the dev machine (`sampler.mp3`,
`index.md`; `tools/voice/talk2-sampler.py`). Nobody has listened yet.

### Fire, briefings, the sword's arc, grenades: rows 2819 to 3197 (2026-12-04)

379 new rows (`docs/notes/chatter.md`, "Fire, briefings, the sword's arc, grenades"; written by `tools/voice/fire-rows.py`): 1,212
clips in the four voices (t2 305, t3 301, t4 300, t5 296 by the ledger's takes), one Breeze server (`--streams 4 --post-check
--rows-from`), -18.0 LUFS on average (-18.2 to -17.8), peaks at or under -1.0 dBFS. Four failed the first run: one false failure
(the same words with a comma), two passed with `--retry-failed --tries 12`, and "Great. A queue. To die." (heard "cue" every take) was
reworded to "Great. Taking turns to die." and made at once. The two `{squad}` rows of wave 1 are rendered for the eight callsigns.

### Execution voices: rows 2819 to 2834 (2026-12-04)

16 new rows (`docs/notes/chatter.md`, "Execution voices"): 6 shared `execVictim` rows (all four voices = 24 clips), 6 shared `execWitness` rows (all four voices = 24 clips), and 4 personality `execWitness` rows (`veteran` `.t2`, `stickler` `.t3`, `rookie` `.t4`, `wiseguy` `.t5` = 4 clips). Generated locally on Breeze TTS 2 (`serve.sh`, port 8305, stopped after the run), mono 24 kHz 32 kbit/s MP3, -18 LUFS target, peak <= -1.0 dBFS:

- **28 `execWitness` clips** (`tools/voice/chatter-breeze.py --only ch.garrison.execWitness --post-check`): all 28 passed MP3 read-back with 0 word errors (`0.96–2.15 s`, all `<= 2.5 s`, `-18.1` to `-17.6 LUFS`, peak max `-1.20 dBFS`). One veteran line (`execWitness.vet.1`) was tightened to 4 words (`"Sick bastard, drop him!"`) to bring duration from `2.78 s` down to `1.68 s`.
- **24 `execVictim` clips** (`tools/voice/exec-victim.py`): generated from each row's full spoken phrase (`"Wait, wait, please!"`, `"No, don't shoot!"`, `"Oh fuck!"`, `"Goddammit!"`, `"Oh shit!"`, `"Get off me!"`), verified with `faster-whisper large-v3` **before** chopping (0 word errors on all 24), then chopped mid-word using silence-padded Whisper word timestamps anchored to voiced RMS energy with a 5 ms fade-in, 10 ms fade-out, and 0 ms tail (`0.28–0.84 s`, all `<= 1.0 s`, `-18.2` to `-17.9 LUFS`, peak max `-1.50 dBFS`).

| Voice | New clips | New mean LUFS | Existing mean LUFS (n=60) | Delta |
|---|---|---|---|---|
| `t2` Veteran | 13 | -18.00 | -18.09 | +0.09 dB |
| `t3` Stickler | 13 | -18.02 | -18.16 | +0.14 dB |
| `t4` Rookie | 13 | -17.99 | -18.04 | +0.05 dB |
| `t5` Wiseguy | 13 | -18.02 | -18.06 | +0.04 dB |
| All | 52 (235.1 KiB) | -18.01 | -18.09 | +0.08 dB |

`--check-plan` after rebuilding `public/audio/chatter/manifest.json`: 23,580 planned, 23,578 on disk (only the same two old never-passed clips missing), 0 extra files. `--audit-levels` on `ch.garrison.exec`: 52 measured, 0 off-level. Manifest total: 23,939 clips.

## Soldier groans (2026-12-12)

The current set uses 24 clenched groans selected from 480 Breeze TTS 2 candidates. The four saved trooper voices
in `personalities.json` each got 72 takes, the four Elite voices in `tools/voice/elite-lines.json` each got 48.
Breeze used a 28-frame cap (2.24 s) and guidance 2.15–2.6. Directions asked for one sustained involuntary grunt through
locked teeth, with the whole body rigid. Prompts included “Nnngggghhh!”, “Hnggggh!” and “Hrrrrngh!”.

The first set trailed off into breath. This pass keeps the continuous voiced part of the contraction and adds a small
irregular tremor in pitch and volume, then cuts off with a short taper. Praat found pitch in 95% of frames on average
across the new set, up from 52% in the first set. Average duration fell from 1.71 s to 1.09 s. Elite takes keep their
chatter helmet filters. All 24 files are mono 24 kHz 32 kbps MP3, levelled against the game's loudest 50 ms meter.
Checks used pitch, harmonicity, the amplitude envelope and faster-whisper large-v3 on the final MP3s.

The working checkout has the sampler, full reel and take index in `tools/out/agonal-tight/`, alongside the generation
and mastering scripts, chosen take IDs in `picks.json` and the earlier clips in `first/`.

## Pain grunts (2026-12-05)

Short wordless pain sounds in the four soldier voices (`trooper1` to `trooper4` = `t2` to `t5`): 80 clips, five per kind per voice, in
`public/audio/sfx/pain/` (how the game plays them: `docs/notes/audio.md`, "Soldier pain grunts"). An experiment: Breeze is a speech
model, and the question was whether it would make an effort sound or read the text out. It makes the sound, when directed.

**Generating.** `POST /v1/audio/speech` with `voice_id`, `text` = an interjection, `seed`, and **`max_new_tokens=25`** (frames, 12.5 a
second: 2 s at most). Without that cap a text like "Ugh!" often ran on to the 60 s default (breaths, noises, made-up speech), which made a
take take a minute. Three passes, 1,654 takes (528, 684, 442), all four voices:

- Texts. Grunt: `Ugh!`, `Hngh!`, `Nngh.`, `Urgh.`, `Mmph!`, `Uhh!`, `UGH!`, `Nnngh!`, `Hnnf!`, `Uugh!`, `Hrrgh!`, `Ngh!`. Yelp: `Agh!`,
  `AGH!`, `Aah!`, `Gah!`, `Argh!`, `Aaagh!`, `AH!`, `AAGH!`, `Gahh!`, `Aghh!`, `(gasp) Agh!`. Oof: `Oof!`, `Ooff.`, `Hoof!`, `Uff!`,
  `Oomph!`, `OOF!`, `Hoof-`, `Ooof!`, `Hff!`. Cut: `Ngh-`, `Ah-!`, `Gk-`, `Uh-`, `Hngh—`, `Agh-`, `Ugh-`, `(gasp) Ah-`, `Hnn-`.
- Delivery. Each text plain (no `instruction`, `cfg_scale` 1.0) and with two directions at `cfg_scale` 2.2 to 2.8, e.g. *"A soldier
  grazed by a bullet: one short wordless grunt of pain through clenched teeth, no words."* (2.5), *"A soldier shot hard cries out once,
  a short sharp yelp of pain, loud and raw. Not a word, just a cry."* (2.2), *"A soldier hit in the chest, the wind knocked out of him:
  one short breathy oof. Not a word, just air forced out."* (2.2), *"A man hit by a heavy round, a short loud agonised cry of shock and
  pain, strained voice."* (2.8). Pass 3 repeated the best text and direction pairs with new seeds, more of them for `trooper1` and
  `trooper3`, whose pools were thinnest.

**What worked.** Measured, nobody has listened yet. faster-whisper large-v3 heard nearly every take as an interjection ("Ah", "Oh",
"Ugh", "Gah!", "Oof"), never as spelled letters, except `Gk-` (heard "GK": dropped). The difference between a read word and an effort
sound is in the pitch and the roughness: Praat's median pitch against the man's own speaking pitch (the median over 40 of his chatter
clips: `trooper1` 264 Hz, `trooper2` 209, `trooper3` 236, `trooper4` 165) and harmonics-to-noise. Plain takes sat at his speaking pitch
(-3.5 to +0.4 semitones, median by kind, passes 1 and 2) and clean (HNR 7 to 10 dB): an interjection said. Directed takes sat 4 to 7 semitones up and
rough (HNR 3 to 6 dB): a strained cry. Of the 80 kept, 73 are directed. About half of all takes ran over the length limit, so it takes many
seeds.

**Judging a take** (scripts in `tools/out/pain-grunts/work/` on the dev machine, git-ignored: `gen.py`, `stt.py`, `judge.py`,
`praat.py`, `select.py`, `postcheck.py`, `reel.py`, `meter.py`). Kept only: one burst (no silence over 0.12 s inside), its sound 0.12
to 0.65 s (yelp 0.15 to 0.7, cut 0.08 to 0.45), at most 2 clipped samples, whisper hearing interjections only (or its usual
"Thank you for watching" on a sound with no words in it, scored down), pitch 1.5 to 18 semitones over his speaking pitch (yelp 2.5,
oof 0), HNR at most 10 dB. Then ranked by pitch rise (capped: more than an octave up scores down, it turns into a squeal), roughness,
burst (loudest 50 ms over the whole) and length near the kind's ideal (grunt and oof 0.32 s, yelp 0.42, cut 0.25), at most one take of a
text per pack while there is choice, a take in one pack only. 18 of the 20 cut-off cries are the first 0.2 to 0.28 s of a yelp or grunt
take, stopped while it is loud with a 12 ms fade, since few takes of the cut texts were short enough.

**Encoding.** Trim to 12 ms before the sound and 60 ms after (none after a cut), 3 ms fade in (the attack kept), 30 ms fade out (12 ms on a
cut), gain to -15.0 dB on the game's meter (`loudness` in `analyze.ts`, the mean in dB of its loudest 50 and 250 ms: the measure and level
of the owner's seven grunts), `alimiter`, mono 24 kHz 32 kbps MP3, re-measured and corrected. Then each MP3 read back by whisper: three
cut takes heard as "Yeah", "No!" and "Bye." were replaced; all 80 now read as interjections.

**For the owner:** the listening reels are `tools/out/review/pain-grunts/` in the main checkout (`reel-t2-veteran.mp3` and the other
three voices, `reel-all-four.mp3`, `index.md` with the start time of every take).

---

## Elite Troops (2026-12-08)

488 lines for the new Overtime faction, one line one clip, in four voices (the table above). The script is
`tools/voice/elite-lines.json` (43 keys, each with a delivery note; the lines per voice), the generator `tools/voice/elite-voice.py`
(its header has the commands), the rows `ch.elite.<key>.<voice>.<n>` appended at the end of `lines.json`, and how the game says
them is `docs/notes/chatter.md`, "The Elite Troops' lines". The owner approved generating them with Breeze. **Nobody has listened
yet:** everything below is by measurement and speech-to-text.

**Choosing the voices.**
- **Leader (`el1`).** The owner's audition take measured about 215 to 228 Hz median pitch. 48 new takes were designed (four
  descriptions of the same character, 12 seeds). The one saved ("warlord", seed 22) reads its reference at 94 Hz, and on 14 real
  Elite lines measured 88 Hz median against the audition voice's 104 on the same lines, 6 dB more projected, and no word errors.
  It is also the candidate nearest the audition character's timbre.
- **Assault and heavy (`el2`, `el3`).** Audition take 1 of each; neither was faulty on the test lines.
- **Advisor (`el4`).** 70 new takes from five descriptions (full voice, loose, cocky, no western accent). Eight were tested on the
  same 14 lines. Saved: "commando", seed 37 (119 Hz median on lines), the one farthest from all of `el1`, `el2`, `el3` and
  `trooper4` at once (distance 7.7 at the least, in units of one voice's own spread; the Garrison's Veteran and Stickler are 5.1
  apart). Candidates 2 and 3 are seeds 31 and 44 of the same description.

Reference clips, transcripts' text and the `.breeze` files are in `tools/voice/refs/elite_*`.

**Making the clips.** One Breeze server, two directed streams. `instruction` = the voice's manner plus the key's note (the leader
has a second, "barking" manner for urgent keys: his preaching manner spoke about 2 words a second, too slow for a warning;
screams are directed on their own, since "flat" or "unhurried" talks a man out of screaming), `cfg_scale` cycling 2.0 to 2.7. A take
is kept when speech-to-text hears the line, nothing clips, no silence is over 0.95 s (1.25 s for the heavy and the slow moments)
and its length fits the words; then it gets the voice's **helmet filter** (the audition's chains: heaviest on `el3`, lightest on
`el4`), is levelled to -18 LUFS like the rest of the chatter (screams -16), and the written MP3 is read back. Screams keep the
highest, brightest, loudest of seven takes. Mono 24 kHz 32 kbit/s. Four lines the check kept mishearing were reworded.

**Result** (every written file read back, 0 problems: none missing, silent, clipped or off level):

| Voice | Clips | MB | Median pitch | Words a second (median) |
|---|---|---|---|---|
| `el1` | 125 | 1.69 | 95 Hz | 2.2 |
| `el2` | 125 | 1.11 | 194 Hz | 3.3 |
| `el3` | 125 | 1.50 | 106 Hz | 1.5 |
| `el4` | 113 | 1.14 | 135 Hz | 3.0 |
| All | 488 | 5.44 MiB | | |

**Off his feet** (2026-12-27): 20 lines, five a voice and none shared (`ch.elite.grabbed.<voice>.1..5`), said as the player hoists him in the body slam and cut off
half way through the last word by the slam. `tools/voice/elite-grabbed.py` makes them: each clip is padded so the middle of that word is
2.3 s in (`GRABBED_CUT`, `executions/voice.ts`), and the scene starts it that long before the blow. The leader, the heavy and the
Advisor are told only what is happening to them, not their usual manner, which talked them out of struggling. Heard by Astra
(`tools/ear/ear.sh`): words right on all 20.

**The specialists' calls** (same day, `docs/notes/elite-specialists.md`): 30 more lines in `el1`, `el2` and `el3`, 13 keys,
0.37 MiB, made the same way (30 of 30 passed after one line was reworded). Nobody has listened to these either.

(Pitch is without the screams, which run 300 to 440 Hz.) Peaks at or under -1.0 dBFS, loudness within 0.6 LU of the target.
Listening files for the owner: `tools/out/review/elite-build/voices/` in the main checkout.

## Soldier AI 2 lines (2026-12-27)

1,758 clips (22 MB) for 532 rows, all four trooper voices, made with `chatter-breeze.py` like the rest:

```sh
OP2_WHISPER=<folder with faster-whisper large-v3> PYTHONPATH=tools/voice:<folder with scipy> /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py \
  --port <breeze port> --workers 3 --rows-from <ids.json> --no-relay --work tools/out/<you>/voice
```

`OP2_WHISPER` is new: `/opt/wyoming-whisper` no longer has the large-v3 model, and the smaller ones mishear shouts. The graphics card was full (two Breeze servers, two
speech-to-text runs and browsers): a Breeze server with `--parallel 3` fits where one with 8 does not. "Eyes front" is always heard as "Icefront", which `SPELL` now forgives.

## Sniper teams (2026-12-27)

Breeze TTS 2 voiced all 29 new rows in each of `t2` through `t5` using each row's own direction.
The 116 MP3s total 1,062,468 bytes and run 0.96 to 4.32 seconds each. All passed `--post-check`
with faster-whisper large-v3 and measured between -18.2 and -17.9 LUFS, with a maximum peak of -1.2 dBFS.
The manifest now has 28,655 clips. The existing panic line already had all four voices.

The checks were automated. Whisper sometimes heard “spotter's” as “spot is” and “he's stopped” as
“he stopped” even after retries. The rotating listening reel is `tools/out/review/sniper-teams/voices.mp3`
in the main checkout.
