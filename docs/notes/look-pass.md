# Visual and interaction audit · 12 December 2026

The pass covered the shared renderer, first-person landings, effects, breakable props and structural fragments. In-game checks used the Range, the effects sandbox and the Office, including two local Office clients. The campaign, individual assets, low-end devices and a remote WebRTC session still need separate visual checks.

## Changes players can see

| Area | Finding | Change |
| --- | --- | --- |
| Visibility | The unlit side of cover lost detail. Lens fringing softened the edges even at rest. | The default grade lifts dark surfaces slightly, reduces grain and eases the vignette. Colour separation follows active pulses. |
| Impact marks | Concrete was hard to see in shadow. A hit up to 90 cm away could shift another mark by several centimetres. | Concrete chips, metal dents, glass fractures and soil divots have separate profiles. Dust shares the larger radius. Marks stay centered unless hits overlap within 5.5 cm. |
| Explosions | Dust ended in a straight line at the floor. Overlapping blasts spent full detail on each cloud. | Dust rolls out at varied heights. Fire opens in staggered lobes, lights the smoke briefly and throws glowing fragments. Simultaneous blasts share secondary effects. |
| Glass | Rotated panes released pieces along world axes. The removed surface still generated crack decals. | Small shards fan out over the pane in its local coordinates. Larger triangles tumble under physics. A single frame can add up to 240 GPU shards across all panes. |
| Movement | The hands kept dropping well into camera recovery after a hard landing. Chairs stopped a run. | A landing starts the downward spring impulse on contact. A run can tumble a chair. Fast dashes and slides can break glass, monitors and plants on direct contact. The player sweeps the remaining movement again. |
| Destruction | Small fragments bounced off a fixed height. Debris overflow could freeze in midair. | Swept contacts follow walls and raised floors. Hinges shake as strain builds. Resting pieces respond to footsteps, slides, landings, impacts and blasts. Airborne overflow retires oldest first. |

Ordinary jumps retain their previous landing threshold. Normal running still stops at intact glass. Small fragments use up to 12 sweeps per simulation update, so a crowded collapse can show a delayed bounce. Each debris pool wakes up to three light pieces per update from footsteps or impacts and reserves eight body slots for destruction.

In co-op, guests can push chairs and break fragile props on contact. The game responds immediately on the guest's screen and the host confirms the result. A correction restores a rejected prop or pane and its collider. Glass in structural clusters also responds to direct hits and blasts. Guests joining late see the openings without replaying the break. Each machine uses teammates' existing movement updates to stir its own debris on runs, slides and hard landings.

## Measurements

The GPU comparison alternated the old and updated final composite on identical 1920 × 1080 HDR and bloom inputs with edge antialiasing enabled. Chromium used ANGLE on an RTX 4090. Each of three runs took 30 timer queries per version per condition, with 24 draws per query. Times are the median of the three run medians per draw. They exclude the rest of the frame. Idle results varied with GPU clock state.

| Final composite | Before | Updated |
| --- | ---: | ---: |
| Moving | 0.0835 ms | 0.0668 ms |
| Dashing | 0.1115 ms | 0.0909 ms |
| Suppression with two directional indicators | 0.2292 ms | 0.2118 ms |

The seeded 1120 × 630 effects sandbox ran four two-second `stress` samples per build. The scene fires three simultaneous blasts and attaches emitters to the dummies. The counter samples live particles every 20 frames. After the first warm-up run, the median sampled peak fell from 1,940 to 1,394. Both configurations ended at 52 draw calls. Frame intervals were 16.65 and 16.64 ms. Median CPU time in the effect update rose from 0.082 to 0.104 ms, and CPU time inside the render call rose from 0.79 to 1.16 ms. Those short runs were presentation-limited and do not establish a whole-game FPS gain.

A separate 4,800-frame synthetic trace emitted nine puffs per frame into a 2,000-slot ring with varying lifetimes. Stable compaction cut average submitted instances from 1,421 to 408. Copying the survivors costs a small amount of CPU time. The opaque particle path skips expiry scans until a particle can actually expire. Broken prop meshes submit only the remaining instances, with stable world IDs.

## Verification

- The Animation Studio captured 22 gameplay frames every 48 ms for a six-metre Range drop. The first contact sample stayed at 336 ms. The left hand reached its low point at 432 ms, previously 480 ms. Peak right wrist bend decreased from 53.5° to 50.4°. Frame spacing limits timing precision.
- The Office vending-machine sequence recorded two broken props and two chained events. In a separate comparison of the first and final glass revisions, all 11 partition panes broke. The final view went from 423,756 to 397,688 submitted triangles and 115 to 114 draws. Office captures are real-time and can differ in timing.
- In a two-client Office loopback match, the guest originally stopped at the chair, partition and plant. With the changes, both screens agreed on the resting chair and broken objects. All seven gameplay checks passed with full rendering and audio, 120 ms of simulated lag, 35 ms of jitter and 5% loss. The guest crossed both an existing partition and a structural test pane added to the Office. Both clients recorded one glass event per opening.
- Headless tests cover co-op contacts, rejected predictions, late joins, repeated hits, overlapping blasts, glass on tilting structures, upper-floor debris contacts, particle ordering, impact reset and landing response at 30–240 Hz.
- `npm run typecheck`, `npm test` and the production build passed. The suite reported 9,999 passing, six skipped and one todo. Vite flagged the Rapier chunk at 4,332.85 kB before gzip.

Local comparison frames, timing logs, capture scripts and the offline viewer are under `tools/out/look-pass/`. Two-client checks are under `tools/out/look-wiring/`. The animation and capture tools stay outside the game bundle.
