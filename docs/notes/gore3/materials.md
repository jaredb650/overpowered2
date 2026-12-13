# When adjacent openings meet

The top row shows the previous treatment and the bottom row shows the new one. The first four columns follow one, two, three and five contacts on a Trooper’s chest. The last column shows a three-hit burst on the sleeve.

![Matched chest and sleeve close-ups, with the earlier treatment above the new one](materials.webp)

The [range replay](../../../tools/scripts/gore3-materials.mjs) uses raised health and a camera following the first contact. After the first chest hit it replays two measured surface points to keep the group tight. The sleeve uses ordinary game input throughout. Each pair shares the same simulation step. The upper draw hides the fitted mesh and clears the tear stages. The next draw restores both. Use `?map=range&tornSurfaces=0` for the independent switch.

## What changes

Nearby precise openings on the same face can tear the narrow strip between them. Each intersecting neighbour releases another 4.5 mm of outer material, up to three steps. The check uses the surface region, angle and separation along the average normal. This keeps opposite faces and overlapping layers apart. Single contacts, head channels, exits, blade cuts and machine dents keep their existing treatment. Only drawing data changes.

At the nearest detail level the [mesh builder](../../../src/characters/anatomy/tears.ts) fits a recessed wall, lifted edges and short fabric threads to the actual triangles. Their colours and bone weights come from the surface. At most six distinct openings get geometry in a single extra draw. The extent of the folds depends on which edges have support. They follow the pose without a cloth simulation. A wider group can still have gaps at sharp silhouettes. Farther away the extra mesh is hidden.

## Reproduce

Run a private Vite server on port 57562 and choose a fresh output directory. The script writes paired WebP files beside the final screenshot.

```sh
node tools/shot.mjs --url 'http://127.0.0.1:57562/?map=range&gore3=1' \
  --wait 50 --w 1280 --h 800 --script tools/scripts/gore3-materials.mjs \
  --out "tools/out/.scratch/materials-$(date +%s)/end.png"
```

In a separate Chromium WebGL check with the switch off and on, the clean body used one draw either way. One opening used three. An overlapping pair went from three to four at the nearest level, adding 302 triangles. Medium and far stayed at three and one. The patch returned on restoring the body, followed the detached arm and cleared on pool reset. A forced refit of that pair measured 0.4 ms median and 0.5 ms at the 90th percentile over 100 warm CPU samples on Linux. The first combined hit and fit took 3.7 ms. These timings exclude drawing.
