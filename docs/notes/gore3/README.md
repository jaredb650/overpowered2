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
