# Older openings at the wound limit

The same front cut is visible when the last live slot fills, after it retires, at low detail and after the character returns from storage. The light-coloured frayed edge and moving fibres belong to the live version. The long slit and its backing stay with the character.

![Upper row, last live slot and retired opening. Lower row, low detail and return to full detail after save and restore.](history.webp)

## What survives

[SurfaceWoundBook](../../../src/characters/surfaceWounds.ts) reads a qualifying edge cut just before a packed removal moves the last record into its slot. A duplicate under a fresher line can retire without making another mark. The [history](../../../src/characters/anatomy/cutHistory.ts) preserves up to ten finite cuts in addition to the 32 live records. Each retains its centre, reach, half vector, radius, inward depth vector, bone and body region. Reverse retraces can widen or deepen an opening. If it fills up, larger lines win and ties let older lines go first.

The skin, backing and interior use a common tapered shape. The fitted moving lip, hard-layer groove and individual strands can retire. A distant batch uses a vertex approximation and a detached part copies only its chain. Returning to close detail and waking a stored body restore the saved shape without applying another impulse. A pool reset releases the slots. [Older round openings](punctures.md) now share the remaining tail, with blade lines taking priority.

## Cost and limits

All 44 supported humanoid models have 17 driven bones plus 28 cap matrices. Their 32 × 32 texture has 36 spare texels after all other fields. Two hold bounds, region bits and count. Three per line grow backwards into the space shared with intersecting pressure planes. With no stored lines, 34 texels remain for secondary planes. With ten stored lines, four remain. A live overlap repacks the planes at the original upload time. Extra cells fall back to drawing the first division while the CPU keeps the complete cut. No texture size, sampler, rendering pass or draw-call increase. A snapshot needs up to 480 extra bytes of typed array data when saturated.

The shader skips the history below 32 live marks. On a full character, bounds and region checks reject unrelated fragments before the loop. A compact CPU record or a skeleton with too little spare space bypasses the extension. Use `history6=0` to switch it off. `cutting6=0` and `gore6=0` also disable it.

## Verification

The [range script](../../../tools/scripts/gore6-history.mjs) uses a fixed pose with a front slash and 32 larger slashes on the back. This deliberately stresses the renderer. It bypasses weapon cadence and health. With the front record retired, zeroing only its history count changed 79,163 pixels by over 20 levels in at least one RGB channel at 1152 × 648 with the player lamp off. The restored image differed from the original retired frame by 25 such pixels. With the lamp on those counts were 71,085 and 72. The captures include the live check, a muted control, a return at the same clock, detail switching and a pool reset.

Run from the game checkout with a private development port and a new scratch folder.

```sh
./node_modules/.bin/tsx tools/scripts/gore6-extents.ts
npx vitest run --no-fs-module-cache src/characters/anatomy/cutHistory.test.ts src/characters/anatomy/cutField.test.ts
node tools/shot.mjs --port "$port" --url "http://127.0.0.1:$port/?map=range&noLamp=1" \
  --w 1152 --h 648 --dpr 1 --script tools/scripts/gore6-history.mjs --out "$scratch/end.png"
```
