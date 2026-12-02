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
| Squad trooper chatter (`src/enemies/outpost/chatter/lines.json`) | `public/audio/chatter/<key>.{t2,t3}.mp3` | 32 kbps mono 24 kHz (`libmp3lame`) | `public/audio/chatter/manifest.json`: `{ "ext": "mp3", "clips": ["key.t2", "key.t3", ...] }` (sorted, no `.mp3`) |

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
