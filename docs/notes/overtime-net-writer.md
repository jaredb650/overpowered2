# Endless Humans: Overtime — Single Consolidated Net Writer (2D + 3W–7W)

Consolidated ingestion and wiring of Overtime radio/shout lines, speaker bubble styles, and `OvertimeNet` / `OutpostNetVoice` triggers on branch `ot-net-writer` (from `9a8a10211`).

All newly appended Overtime lines ship as **text and bubbles only** (no ElevenLabs clips generated or touched). Rounds 1–10 chatter behavior and pre-existing rows `0..3386` of `src/enemies/outpost/chatter/lines.json` are untouched byte-for-byte.

---

## 1. Strictly Append-Only `lines.json` Ingestion

- **Base (`9a8a10211`):** `3,387` rows (indices `0..3386`, already including the `189` Stage 1D rows from `tools/voice/overtime-rows.json` at `3198..3386`).
- **Appended:** `619` new rows (indices `3387..4005`).
- **New total:** `4,006` rows.
- **Concepts registered:** `29` new `CommsKind` concepts in `src/enemies/outpost/events.ts` and classified in `src/enemies/outpost/chatter/condition.ts` (`59` Overtime concepts total).
- **Normalizations during ingestion** (preserving all existing chatter audit invariants without modifying any `chatter/*.test.ts` file):
  - Replaced two catalogue-banned words in `notice.test.ts` (`bellows` → `blower`, `left spade` → `left leg`).
  - Trimmed one 110-char line to 99 chars (`review.test.ts` `< 110` char ceiling).
  - Normalized Provost Marshal `criteria.dying` → `criteria.bossDying` (`condition.ts` reserves `dying` for `B.dying`).
  - Kept all `wiseguy` rows free of `joke: false` (`review.test.ts` exact count invariant).

### Per-Piece Row Breakdown (`+619` rows)

| Piece | Concepts | Rows | Notes |
| --- | --- | ---: | --- |
| **2D — Tactics on the Net** | `otPlatoonOrder` (78), `otPlatoonAck` (16), `otPlatoonLeaderDown` (8), `otPlatoonSergeantUp` (8), `otHabitCall` (44) | **154** | All schemes & tasks (plain + `{place}`-aware), squad acks, leader-down & sergeant-succession, and every habit call (`wallShooting`, `swordRush`, `flamethrower`, `explosives`, `campRoom`/`camping`, `sonarShift`/`sonar`, `rangeClose`, `rangeLong`, `headshots`) in all 4 trooper personalities (`veteran`, `stickler`, `rookie`, `wiseguy`). |
| **3W — Batch 1 Troops** | `otFlamerOwn` (14), `otFlamerSquad` (10), `otMoraleReg` (28), `otMoraleSquad` (12), `otOpticCall` (39), `otOpticSquad` (11), `otLinkedCall` (34), `otLinkedSquad` (10), `otGunTeamCall` (19), `otGunTeamSquad` (10), `otItem9Squad` (16), `otTroopNet` (67) | **270** | Ingested from `tools/voice/ot-3a` through `ot-3f` (Flame Trooper, Morale Officer, Optic, Linked Pair, Weapons Team, Item 9). |
| **4W — Bosses** | `otFrameBoss` (32), `otFrameSquad` (14), `otProvostBoss` (20), `otProvostSquad` (10), `otBossNet` (20) | **96** | Ingested from `tools/voice/ot-4a-frame-lines.json` (W.O. Rook) and `tools/voice/ot-4b-provost-lines.json` (Provost Marshal). |
| **5W — Strikes & Air Liaison** | `otLiaisonCall` (18), `otStrikeWarn` (10), `otStrikeNet` (11) | **39** | Ingested from `tools/voice/ot-5a-strikes-lines.json` (shelling, strafe, rocket, bombs, blind cancellation). |
| **6W — Machine Rounds** | `otMachineCall` (34), `otMachineNet` (10) | **44** | Ingested from `tools/voice/ot-6a-machines-lines.json` (Attack Helicopter `tchief`, Strike Flight `pvet`, General `gwhit`). |
| **7W — Tank Drop** | `otTankDropCall` (9), `otTankDropNet` (7) | **16** | Ingested from `tools/voice/ot-7a-tank-drop-lines.json` (General `gwhit`, Tank Commander `tsgt`, canopy shots 1–3, squad reactions). |

---

## 2. `OvertimeNet` & `OutpostNetVoice` Wiring

- **`src/enemies/outpost/overtime/netTalk.ts`**:
  - Extended `OtConcept` with all 29 new Overtime concepts.
  - Enforced strict **Rounds 1–10 gating** via `isActive()`, `round < FIRST_OT_ROUND` guards on `flags()` / `roundStarts()`, and zero emission prior to Round 11.
  - Added optional `NetVoice.special?()` for named Overtime radio speakers (`Platoon Leader` / `Platoon Sergeant`, `W.O. Rook`, `Provost Marshal`, `Air Liaison`, `Gunship Crew` / `tchief`, `Strike Flight` / `pvet`, `Tank Commander` / `tsgt`).
  - Wired event listeners for:
    - `overtime:order` → `otPlatoonOrder` (`bubble: 'rank'`) followed by `otPlatoonAck`.
    - `overtime:scheme` & habit `overtime:fact` → `otHabitCall` with cooldown and busy-radio retry.
    - `overtime:fact` (`platoonLeaderDown` on/off) → `otPlatoonLeaderDown` and `otPlatoonSergeantUp` (`bubble: 'rank'`).
    - `overtime:boss` → `otFrameBoss` / `otFrameSquad` and `otProvostBoss` / `otProvostSquad`.
    - `overtime:strike` & `overtime:strikeCancelled` → `otLiaisonCall` followed by `otStrikeWarn`.
    - `overtime:machine` → `otMachineCall` (Whitcombe `gwhit` + `tchief`/`pvet` crew replies).
    - `overtime:tankDrop` & `overtime:canopy` → `otTankDropNet` (Whitcombe `gwhit` + Tank Commander `tsgt` multi-turn exchanges) and `otTankDropCall` (canopy shots 1–3 + squad reactions).
- **`src/enemies/outpost/overtime/netVoice.ts`**:
  - Implemented `special()` and `pickByVoice()` (sharing `ChatterMemory.lastAt` / `said` and honoring `r.once` and row cooldowns across mixed-voice concepts).
  - Registered urgent scripted Overtime replies/warnings (`otPlatoonAck`, `otPlatoonLeaderDown`, `otStrikeWarn`, `otFrameSquad`, `otProvostSquad`, `otTankDropCall`) in `OT_REPLIES` so they bypass radio gaps on cue.
- **`src/enemies/outpost/overtime/item9Talk.ts`**:
  - Tagged Item 9 lines with `bubble: 'stockLabel'` and cleared `bubble` on Theatre Command replies.

---

## 3. Speaker Bubble Styles (`bubbles.ts` + `hud.css`)

Added `CommsBubbleStyle` (`'stockLabel' | 'rank' | 'capitals' | 'brackets' | 'floating'`) to `CommsLine` (`src/enemies/outpost/events.ts`), exported `bubbleStyleOf(line)` in `src/ui/hud/bubbles.ts`, and styled all five variants in `src/ui/css/hud.css` (all classes cleanly removed on bubble pool recycle in `drop()`):

| Style | CSS Class | Intended Speakers / Auto-Detection |
| --- | --- | --- |
| `stockLabel` | `.bb.stock-label` | Item 9 (`voice === VOICE_INDEX.i9` or `bubble: 'stockLabel'`) — clipped stencil stock-tag frame & monospace styling. |
| `rank` | `.bb.rank` | Platoon Leader / Platoon Sergeant (`otPlatoonOrder`, `otPlatoonSergeantUp`) — brass-chevron accent bar & sharper border. |
| `capitals` | `.bb.megaphone` | Morale Officer (`otMoraleReg`) — uppercase high-contrast megaphone treatment. |
| `brackets` | `.bb.quiet` | Quiet / hand-signal callouts (`bubble: 'brackets'`) — subdued italic style with automatic `[ ... ]` wrapping. |
| `floating` | `.bb.floating` | Off-body / floating announcements (`bubble: 'floating'`). |

---

## 4. Verification

- **`./node_modules/.bin/tsc --noEmit`**: `0` errors.
- **`./node_modules/.bin/vitest run src/enemies/outpost/ src/ui/`**: **63 / 63 test files passed (795 / 795 tests)**, including:
  - All 16 pre-existing `src/enemies/outpost/chatter/*.test.ts` suites (`chatterAudit.test.ts`, `review.test.ts`, `notice.test.ts`, `chatter.test.ts`, `condition.test.ts`, `conversations.test.ts`, `quiet.test.ts`, `talk.test.ts`, `talk2.test.ts`, `arrivals.test.ts`, `fire.test.ts`, `witness.test.ts`, `heard.test.ts`, `burnLines.test.ts`, `hitCut.test.ts`, `review56.test.ts`) unmodified.
  - `src/enemies/outpost/overtime/overtimeChatter.test.ts` (8 tests): byte-for-byte prefix check of rows `0..3386` against `git show 9a8a10211:src/enemies/outpost/chatter/lines.json`, schema & length audit of all 619 new rows, Stage 2D task + 4-voice habit coverage, Stage 3W–7W rule resolution, Rounds 1–10 silence gating, and a full simulated Overtime net log across 1D + 2D + 3W–7W with zero unresolved `{...}` slots.
  - `src/enemies/outpost/overtime/wiring.test.ts` (7 tests), `netTalk.test.ts` (8 tests), `item9Talk.test.ts` (5 tests).
  - `src/ui/hud/bubbles.test.ts` (8 tests) verifying all 5 bubble styles, `[...]` quiet wrapping, and class reset on pool drop.
