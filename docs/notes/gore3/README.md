# Gore 3 playtest log

## 0. Original build

Restore point `3e82c73b50ffd35f79d9eae9c57fe6b264460312` is the published dev source at the start. Every checkpoint is a separate commit on `feat/gore3-1212`. Rebuild any checkpoint in a clean checkout with the locked dependencies. Keep the owner's working copy and deployment separate.

The comparison uses the range with the Outpost contract, a Trooper at five metres with triple health, three hits toward his left shoulder, seed 7. Frames 0, 1, 2, 4, 7, 12, 18 and 24 at 60 Hz. Each hit dealt 25, the Trooper was down but alive at the end. The first run had missing UI fonts on the isolated server. The crops show the character. Fixed stepping measures poses, never use the reported FPS as hardware performance.

![Original burst](before.webp)

Reproduce with a private port and a fresh output folder.

```sh
HIT_FRAMES=0,1,2,4,7,12,18,24 HIT=smg:trooper:chest:5:oL:x3:hp3 node tools/shot.mjs --port 57391 --url '/?map=range&contract=outpost' --w 1440 --h 900 --wait 500 --timeout 300 --script tools/scripts/hit-seq.mjs --out tools/out/gore3-pass/range.png
```

Keep the existing damage decisions, co-op packets, scene scripts, frame hooks, and handoff to a single physics owner. Compare execution contact and release on the same scene and state. Reject changes that mask the target or interfere with control. Measure frame times separately on real hardware.

## 1. First frame

The feature branch enables the changes. Add `?gore3=0` (or `&gore3=0` after other parameters) for original behaviour. Individual comparisons use `compression=0` and `impactTiming=0`.

Precise non-head skin hits compress by up to 18 mm on contact and return to the existing peak at 40 ms. The shoulder leads the hips, wrist and forearm during the first 36 ms. Bones still move through springs. No additional simulation bodies, wound slots or render passes.

The original suite passed 3,218 tests with one skipped across 216 files. The standing pistol baseline killed once at 0.70 seconds with a 0.504 cm handoff jump. The four impact suites passed 73 tests after the change. A matched idle phase test checks more than 15% additional first-frame torso turn with unchanged hip travel. Independent live runs vary in armour and knockdown even with the switch off. All three dealt 25 per hit. Use the pose test for timing.

![Range reaction](impact.webp)

The second baseline below is the actual Harrow trigger in Transit Hall. Frames 1, 2, 3, 4, 6, 9, 14, 24 at 2.5 m, with no font errors.

![Original contact](contact.webp)

## 2. Liquid sheets

`liquidSheets=0` switches off this pass. The first splash now forms a thin irregular sheet with thicker edges. Thin parts break first and leave beads. The broad impact sends two lobes out sideways. Smaller satellite splashes take less screen space. The first prototype covered the torso for too long. Tightening the film and reducing mist preserves more of the reaction. The effect uses the same blood ring and existing noise samples. No new draw or simulation pass. All 12 blood layer tests passed, including a check on instance counts and random draws. Scripted limb effects keep their original web.

Same capture settings as the second baseline. Run `tools/scripts/blood-puff-shots.mjs` with `BP_DIST=2.5 BP_GUNS=harrow,shotgun BP_CELL=432` at 1440 by 900 and DPR 1, setting BP_DIR to a fresh output folder. These real trigger pulls vary in pellet placement. No console errors in the final run.

![Harrow after](liquid-harrow.webp)
![Wide burst before](before-shotgun.webp)
![Wide burst after](liquid-shotgun.webp)

## 3. Repeated damage

With `woundGrowth=0` every precise mark stays its original size. With growth enabled the new opening grows deeper and rougher in a cluster, within its part's radius limit. It reads at most 32 existing slots, never changes older centres, and needs no additional per-frame search. Opposing faces, unrelated regions, head damage, slots for blade cuts, and paint are excluded. The mark follows the existing skin, interior and corpse data. This is visual wear, with no new gameplay promotion or damage multiplier.

The renderer probe `tools/scripts/gore3-wear.mjs` places five identical marks at the same point on a posed Trooper. It deliberately bypasses combat rolls, spray and movement. The ray met the raised forearm. Marks 1, 3 and 5 measured 14, 23.45 and 32.9 mm in radius. The fourth exposed a crater. Four suites passed 40 tests covering contacts, handoff of stored wounds, region boundaries and recycling.

![One, three and five marks at the same location](wear.webp)

## 4. Bracing a fall

`wallBrace=0` disables the reach. Early in a living fall each eligible shoulder checks the direction of motion on the existing 100 ms floor probe cadence. A near wall can attract that arm's muscle target. Guard, seizure, unconsciousness and death take precedence. No physical pin or extra solver. A stale target expires within 160 ms. At most two extra short rays per check on a human.

40 knockdown tests passed, including a real Rapier wall beside just the left shoulder. The side capture shows the change is subtle when the arms already start extended. The hand slides down and releases. The carried prop still passes through the thin pillar in both runs. This is a muscle target, not exact palm or prop collision.

Animation Studio sheet with `tools/scripts/gore3-wall.mjs` on the Outpost range, 10 samples every 64 ms. Top row is disabled, bottom enabled. Times 64, 128, 192, 256 and 512 ms.

![Pillar comparison](wall.webp)

## 5. Blood transfer

`wetTransfer=0` disables pickup from body smears and drag marks. A long drag now wets a narrow strip following its projected decal, so stepping across the far end can leave tracks. A ragdoll or crawler smear wets a smaller patch. These dry after 31.5 and 16.5 seconds respectively at the default tuning. Existing footprints and player slides cannot replenish themselves. A separate 16-entry ring preserves all 32 existing wet pool slots. No extra rays.

The 82 blood, tracks and persistent mess tests passed. New checks cover expiry, height separation, sideways misses, clearing and avoiding self-replenishment. Wetness follows a decal projection, so it can overestimate coverage near a ledge. This is floor transfer, not a general liquid solver.

## 6. Close feedback and sound

`impactMix=0` restores the original audio mix. Successive hits on one character lower the local thump and soften the centred confirmation until a 180 ms gap. Pellets on the same body deepen one impact together. The mixer requests no additional voices. Armour, headshot and machine sounds keep their priority.

`closeSpatter=0` disables the new light coat on a surviving close hit. It requires a measured skin contact within 3.1 m, uses its own random stream and is limited to one application per 120 ms. It skips blocked hits, other players, machines, predicted kills and execution-owned hands. Existing blade and kill rules still run. Fixed a TypeScript guard on drag decals during this check.

All 88 targeted tests passed and type checking passed. The four-second three-Trooper clip at 960 by 600 recorded 238 desktop frames with a longest gap of 50 ms. The script measured 0.506 final coat intensity. This includes kill effects. The earlier isolated single-survivor run reached 0.094. The audio track was captured and checked for signal. Mix preference still needs listening in game.

```sh
node tools/clip.mjs --port 57391 --url '/?map=range' --until 'window.__lab&&window.__op2?.game.state==="playing"' --script tools/scripts/gore3-contact.mjs --seconds 4 --w 960 --h 600 --out tools/out/gore3-pass/range.mp4
```

![Three close contacts](close.webp)

## 7. Execution checks

The rig comparison in `tools/scripts/gore3-arms.ts` runs the same seed and stand-in through each registered scene twice. It compares every field of the arm reports at 120 Hz, including wrist poses and reach warnings. All 53 scenes, 103 variants and 20,155 samples per pass matched. The existing reach warnings are floorKnife on a prone target, whipSnap on a prone target, and the back approach to takedownBrute. This test exercises the authored motion. It does not test every live enemy, map, camera or physics outcome.

The live standing pistol check used `tools/scripts/exec-measure.mjs`. Before and after, there was one kill at 0.70 s, a 0.504 cm handoff jump, no player damage and no wall penetration in the scene. The roll reading varied by about 0.021. The two views below show 64, 192, 320 and 512 ms after the half-second start. The first-person capture uses the development build and the side view uses the production bundle.

![Execution contact and release in first person and from the side](handoff.webp)

Run the pose comparison in the game checkout. Run the second command in a checkout with Animation Studio, targeting the game on a private port. Repeat with `--cam side` and a new output path.

```sh
npx tsx tools/scripts/gore3-arms.ts
EXEC_FROM=0.5 npm run anim -- scene pistol --state stand --cam fp --port 57391 --frames 10 --every 64 --out tools/out/gore3-pass/pistol-fp
```

### Performance and scope

Type checking and the production demo build passed. Vite warned about large bundles. The full run on the final game code passed 10,262 tests across 762 files, with 6 tests skipped and 1 todo. An earlier run caught the build ID changing during a commit. The repeat held the commit fixed.

On Linux with a desktop RTX 4090, a 20-enemy range run with 151 fixed physics steps measured a 90th percentile of 1.6 ms both ways. Median step time was 1.0 ms with the changes off and 0.9 ms on. Maximum rose from 2.3 to 3.2 ms. Peak body counts were 12 and 13. This measures the physics step alone.

In a separate 1280 × 800 production test with GPU synchronisation, the first simulated hit call took 38.9 ms off and 53.5 ms on. The next four calls took 1.5–3.2 ms off and 1.3–2.8 ms on. Both versions can hitch on first use. One cold sample per version on a shared machine cannot establish how much of that difference came from the effects. GPU synchronisation changes frame pacing. Check cold hits and sustained frame times on a MacBook Air before release.

```sh
npm run typecheck
npx vitest run --no-fs-module-cache
HIT_CROWD=20 node tools/shot.mjs --port 57391 --url '/?map=range&contract=outpost&gore3=1' --script tools/scripts/hit-seq.mjs --out tools/out/gore3-pass/crowd.png
BB_REPS=5 BB_EVENTS=hit BB_SYNC=1 node tools/shot.mjs --port 57391 --url '/?autostart=1&dev=1&gore3=1' --w 1280 --h 800 --wait 500 --timeout 180 --script tools/scripts/blood-bench.mjs
```

Repeat both probes with `gore3=0` and a fresh output path. The pass changes presentation and fall reactions. It leaves authored execution timing, combat balance and the network protocol in place. Wetness and liquid sheets use local approximations with fixed budgets.

## 8. Co-op and rollout

A production demo build ran on localhost with three browser pages in a Crucible lobby. The original sword fixture expected a full-health target to die. Its remaining health was 23 on all three pages for both shooters, including a repeat with all eight features disabled before boot. The harness now checks that original contact as a survival case and separately tests a kill with a 30-health fixture. The game still decides all damage.

All 341 checks passed across nine cases. In all six bullet cases, the guest drew first blood on the same frame as firing. The host and guest both received one kill in the lethal sword case. There were no page exceptions. The outer browser log recorded three cancelled asset requests across lobby navigation. All three assets returned HTTP 200 on direct verification. This uses local loopback with audio suspended and sparse drawing. It checks sound events and timing, not the audible mix or real internet latency.

```sh
node tools/shot.mjs --port 57392 --w 960 --h 600 --wait 500 --timeout 440 --quiet --script tools/scripts/coop-gore-shots.mjs --out tools/out/gore3-pass/party/shots.png
```

### How to try it

On a normal checkout of `feat/gore3-1212` with the locked dependencies, run `npm run dev -- --port 57391 --strictPort`. Open the range at `http://127.0.0.1:57391/?map=range&gore3=1`. Reload the same scene with `gore3=0` for the old behaviour. For a normal game use `http://127.0.0.1:57391/`. Query switches apply on page load. A full source rollback uses the original commit listed at the top. No deployment or changes to the development branch were made.

| Checkpoint | Commit |
| --- | --- |
| Original capture | `55d66e211` |
| First frame | `2ae47af3f` |
| Liquid sheets | `ef35137ce` |
| Repeated damage | `3c2c32f1b` |
| Bracing | `93ca680b6` |
| Transfer | `b205a2b5b` |
| Contact and audio, final game code | `9ccbc5850` |
| Execution checks | `285e6c3af` |

The transfer checkpoint alone had a type-check error in a guard. Use the contact and audio checkpoint or later for a clean build.
