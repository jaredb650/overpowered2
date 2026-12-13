# Contact timing

The earlier skin pulse compressed for 12 ms before expanding to its peak at 40 ms. It missed merged events and could already be expanding on the next 60 Hz frame. Set `contact4=0` to compare on the same build.

The new fold starts at contact. Cloth draws toward a recessed centre and lifts just outside it. The load spreads until 28 ms and crosses rest at 43 ms. The existing outward swell reaches its full amplitude at 67 ms and rejoins the original spring at 132 ms. Damage, aim, input, sound, wound placement and body ownership retain their timing. The pause and slow motion clock also drives the fold.

## What changed on screen

![The same contact at five times on the previous and revised envelopes](contact.webp)

The matched close-ups use a fixed Trooper pose and one measured surface contact. The simulation clock advances to 0, 17, 33, 67 and 100 ms. The samples below give the signed pulse input in millimetres at default settings. Negative values drive local compression. Positive values feed the existing capped swell, so they can exceed the movement of any one vertex.

| Case | 0 ms | 17 ms | 33 ms | 67 ms | 100 ms |
|---|---:|---:|---:|---:|---:|
| Rapid, prior | −8.45 | 4.23 | 12.19 | 11.82 | 8.35 |
| Rapid, loaded | −25.84 | −32.04 | −15.34 | 13.00 | 9.89 |
| Heavy, prior | −18.00 | 47.28 | 136.27 | 132.14 | 93.36 |
| Heavy, loaded | −34.18 | −45.21 | −22.31 | 145.35 | 110.57 |

The wider moving fold helped where a deep narrow dimple disappeared behind the sight. A first attempt left evenly spaced creases and let the inner wall poke out at peak load. Varying the crease width and carrying the nearby inner mesh with the same displacement kept the exposed edge legible. The skin, back face and interior use the same bind-space position.

The player-camera recording uses real range input at 2.05 m, a stationary Trooper with extra health, a 16-frame hold and 28 samples at 60 Hz. Both first frames reported one hit and 2,981.25 remaining health from 3,000. The comparison repeats four times at normal speed. The outline and dark recess are visible around the sight. The flash, spray, crosshair and rigid attachments can still hide the centre. The isolated captures bypass gameplay damage rolls, hold the pose and hide the viewmodel. Their lighting differs between the rapid and heavy loadouts, so compare each row with its own control.

The local handoff at `tools/out/gore4-1213/contact/` includes `timing.webp`, `timing.json`, `range.mp4` and `tests.log`. The JSON compares the envelope calculation with the first actual channel on the rendered actor. The tests sample all five times on a real Character.

## Limits and controls

- The feature applies to existing precise body pulses and merged clusters. Each cluster uses its weighted centre. Unlocated hits, head and neck pulses, equipment, hidden bones, authored swells and distant bodies keep their previous paths. `compression=0` or `cavitation=0` disables the fold.
- Three existing slots per body. Each slot still uses three texels. The old flag stores the negative radius during contact. A weighted blend shares displacement across overlapping cups. The earlier broad swell can still overlap the next local load. A fourth hit reuses the weakest pulse.
- No new random draws, textures, simulation jobs, calls to the renderer or body snapshots. Nearby skin uses a fourth component of its existing tilt varying for tension. The interior vertex shader checks up to three pulse headers near wounds and follows only an active indentation. There is no cloth collision solver. Very thin surfaces and overlapping attachments remain approximate.
- This is a visual response. A simulation jump beyond 43 ms can skip the compressed state. Ordinary head release and the 500 ms body lifetime remain unchanged. The range test checks a development game with fixed stepping. It does not measure hardware frame rate.

## Reproduce

Run from the feature checkout.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/characters/cavitate.test.ts src/gore/cavitation.test.ts src/gore/pelletSwell.test.ts src/gore/headBurstSwell.test.ts src/gore/contact.test.ts
```

With that game running on a private port, run the following from a checkout with Animation Studio. Set `GAME` to the feature checkout and `PORT` to its private port. Use a fresh output folder for each pass. Switch `contact4` between 0 and 1, and use `CONTACT_SOURCE=harrow` for the stronger isolated event.

```sh
CONTACT_SOURCE=smg npm run anim -- sheet --port "$PORT" --url '/?map=range&contract=outpost&contact4=1' --script "$GAME/tools/scripts/gore4-contact.mjs" --frames 8 --every 16 --out "$GAME/tools/out/contact-check/isolated"
CONTACT_PLAY=1 npm run anim -- sheet --port "$PORT" --url '/?map=range&contract=outpost&contact4=1' --script "$GAME/tools/scripts/gore4-contact.mjs" --frames 28 --every 16 --out "$GAME/tools/out/contact-check/player"
```

The studio labels browser ticks at 16 ms. The isolated trigger sets the game clock to rounded 60 Hz timestamps, so use indices 0, 1, 2, 4 and 6. The player trigger instead steps the normal game clock at 60 Hz, including hit stop.
