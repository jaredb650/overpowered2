# Wet contact between moving surfaces

The left column uses `transfer6=0`. The right column uses the default settings. Each pair shows the same game frame, cropped around the contact.

![Plywood and concrete slide through pools, the Office double doors wipe arcs across the threshold, and a coasting quad leaves separated tread marks.](transfer.webp)

| Scene | Still at 60 Hz | Recorded exchange | Last check |
| --- | ---: | --- | --- |
| Range debris | 20 | 4 pickups across two pieces, 19 sliding impressions | Still 19 at frame 36 |
| Office doors | 15 | 2 pickups, 18 impressions following the two leaves | Still 18 at frame 25 |
| Range quad | 72 | 22 wheel samples took ink, 25 paired tread impressions | Still 25 at frame 108 |

The trigger creates two real pools and launches the game objects. The game handles collisions, wheel motion and hinge motion. Each run recorded five samples. In all 15 comparisons the measured piece positions, door swing or vehicle position and spin matched exactly, as did draw counts. WebGL reported no error. Pool silhouettes can vary with startup timing. The clips use the live animation clock.

## What travels

- A loaded Rapier contact can pick up from the interior of the polygon between its contact points. The wet patch follows that face. Sliding distance is measured on the receiving surface, so two objects moving together cannot keep stamping one another. Tumbling brings the same face back into play.
- Debris and movable furniture publish the rendered pose for the drawing while the solver uses the physics pose. The picture follows parked debris through sleep, wake and removal. Office leaves share a short swept hinge history with body support. Their lower edges check surviving timber and actual floor clearance at each wipe.
- Each wheel remembers the angular sector that touched the spill. A stained tread rotates up with the wheel and prints on its return. A locked wheel or a track draws along the skid. The vehicle must be grounded and each active tire must find road.
- Primary pools, hand and body contacts, boot soles, wet impressions and liquid landings share pickup. A growing runoff spot publishes the same remaining dose to each consumer. Every onward transfer loses ink. A second-hand boot print ends the chain. The existing footprint and splash timers can outlast transferable wetness.
- Moving impressions and floor wipes use the existing decal batches. Contact reads leave collision filters, impulses and controls alone. Some collision groups never meet in play. A general moving surface needs an actual loaded contact. Only the Office leaves use the extra hinge sweep.

## Limits and checks

One field holds 40 primary spots, 48 impressions, 32 shared liquid slots and up to 32 moving supports. Per step the world pass can search four wet regions, collect eight movers, read 16 pairs and spend six stamps. Doors share that stamp allowance and have six floor probes. Vehicles share eight road probes and 12 stamps. A paired tread uses two. The world and wheel passes stop propagating a film after four generations. Old or distant contacts can be skipped under load.

The targeted tests in `wetWorld.test.ts` and `wetTread.test.ts` cover real Rapier contacts, moving face to moving face to glove, shared runoff, spent boot pickup, debris reuse, moving doors with missing wood, wheel rotation, skids, gaps and resets.

Run a private game server on port 58437 and use a fresh output folder. For the other stills replace the query with `?map=range&wetCase=tires&wetProof=1` or `?contract=crucible&map=office&autostart=1&dev=1&wetCase=door&wetProof=1`. Append `&transfer6=0` for the left column.

```sh
node tools/shot.mjs --port 58437 --url '/?map=range&wetCase=debris&wetProof=1' \
  --script tools/scripts/gore6-wet.mjs --w 1440 --h 900 --dpr 2 --out tools/out/transfer-capture/debris.png

npm run anim -- sheet --port 58437 --url '/?map=range&wetCase=tires' \
  --script tools/scripts/gore6-wet.mjs --frames 48 --every 32 --video --out tools/out/transfer-capture/quad

npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/wetWorld.test.ts src/vehicles/drive/wetTread.test.ts
```
