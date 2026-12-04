# The Mattock: the giga pump shotgun (KS-23 inspired)

Planned on `origin/dev` `80f0b673`, built on branch `mattock` (2026-12-02). This file was the plan; it is now what was built,
with the owner's decisions of 2026-12-02 in place of the plan's open questions. Code: `src/weapons/mattock.ts` (every rule and
number), `src/weapons/mattockFire.ts` (the shot as the player fires it), `src/weapons/data.ts` (`WEAPONS.mattock`),
`src/weapons/mods.ts` (the mods), `src/weapons/viewmodels/models/mattock.ts` (the model), tests `src/weapons/mattock.test.ts`.

## 1. The owner's decisions

- **Name** MATTOCK, id `mattock`, key 2, last in the shotgun family (after the Billhook). **4 shells.**
- **The fling scales with distance**, full up close, falling smoothly to nothing at range; spin once a body a pull; never a
  throw from one stray pellet at range.
- **Kick and shake strong** on the base gun; the muzzle brake halves them and looks brutal.
- **No shove on the player.** Firing bleeds momentum: on the ground a short moment of slowed forward movement, in the air part
  of the velocity along the aim is taken, and what was taken goes into the fling. No slow-down field on other guns.
- **Look:** bulky, **solid brass shells** (the real gun's), and the KS-23's own stock as the base stock, to the owner's reference
  photo (configuration 2): a separate raked pistol grip, and one straight steel rod running back nearly level to a big separate
  rubber butt pad. The walnut stock is a mod only, shaped as the photo's configurations 1 and 3: a classic wooden stock with its
  own wrist, which takes the pistol grip's place.
- **Sounds:** the owner's own shot, rack back, rack forward and shell-in recordings.
- **Not built (owner):** a recoil-jump stock, slam-fire, tear gas, doors, co-op ragdoll spin sync (later).

## 2. The base gun

| | Pump | **Mattock** |
|---|---|---|
| Pellets x damage | 6 x 26 = 156 | **13 x 32 = 416** (a wall of buckshot; it was 8 x 42 = 336) |
| Cone (half-angle) | 0.05 | **0.06** (its own; no other shotgun's spread was touched) |
| Range falloff | none | **full to 14 m, 40% by 34 m** |
| Pump (time between shots) | 0.55 s | **0.95 s** |
| Shells / reserve / max | 6 / 36 / 72 | **4 / 20 / 40** |
| Reload | 0.28 s a shell | **shell by shell: 0.25 s start, 0.45 s a shell, 0.2 s end, 0.6 s rack from empty: 2.65 s empty to full** |
| Draw / aim | 0.2 s / zoom 0.34, 0.2 s | **0.34 s / zoom 0.32, 0.28 s** |
| Push a pellet | 20 (x6.6 under 6 m) | **30, times 1 to 15 by distance** (below) |
| Sever | 2.4 | **3.0**; point-blank waist tear **20%** (`BLAST.pointBlankWaistBy`, pump 5%), burst-body chance **8%** a point-blank killing pellet |
| Kick / shake / FOV punch / gun recoil | 0.014 / 0.02 / 1.6 / 1 | **0.064 / 0.095 / 5.6 / 1.9, and a low rumble** (was 0.046 / 0.06 / 4.0 / 1.8) (viewmodel spring: back 0.092, lift 0.02, pitch 0.17, no roll, no yaw) |
| Casing | red 12-gauge | **brass, the fx's big `cannon` case** (ejected as the forend comes back) |
| Price / wave | issued | **2000, catalogue wave 8: Endless Humans wave 4 (`lockWave`), Crucible wave 8**. Outpost Defense 1900, box 110 |

PvP: a tier-1 pickup (8 x 24, 63 rpm, 4 shells, 8 rounds on pickup), so every weapon has a place there.

### The distance fling (`FLING`, `flingAt`, `flingForce`, `flingTorque`)

Each pull, before the pellets fly, `MattockFire.plan` draws every pellet's direction (in the order the co-op seed gives them, so
watchers draw the same) and traces it: which living body it meets first (if no wall is nearer) and how far, or how far to a
corpse or a wall. Then, pellet by pellet:

- **Fling** `f(d) = 1 - smoothstep(3 m, 22 m, d)`: 1 to 3 m, 0.93 at 6 m, 0.69 at 10 m, 0.31 at 15 m, 0.03 at 20 m, 0 past 22 m.
- **Push** a pellet: `30 x lerp(1, 15, f)`: 450 N·s up close, 30 at range (the pump's is 20).
- **Spin** (`ragdollTorque`, the Hyper Mag's path in gore): `3.8 x f` (was 2.4) plus the bled-momentum bonus, on the **first pellet that
  reaches each body**, and only if **35% of the pull's pellets, at least 3** reach it (5 of 13, 10 of 28 flechettes; it was 3 of 8) (a one-round load always qualifies), and only if
  `f >= 0.15` (about 17 m). Every other pellet pushes and never spins.
- The shared point-blank probe still triples sever under 6 m; its flat x6.6 push is replaced by the curve.
- Measured on the Test Range (`tools/scripts/mattock-live.mjs`, a Trooper, mean of 3): thrown 5.9 m at 2 m, 8.3 m at 5 m,
  3.3 m at 10 m, 1.0 m at 15 m, untouched at 25 m; the pump throws 2.4 m at 2 m. A Brute at 3 m lives (92 of 260 left) and is
  thrown 5.8 m.

### The momentum bleed (`BLEED`, `MattockFire.bleed` and `hold`)

- **On the ground** (not in a dash, slide, wall run, mantle, vault or slam): forward speed along the level aim over
  **45% of run speed** is taken at the shot, then held under a cap that eases back from 45% to 100% over **0.35 s**. Sideways
  and backward speed are left alone. Measured: 12.5 m/s running, 5.4 right after the shot, 9.7 at 0.2 s, 12.5 at 0.5 s.
- **In the air** (not dashing, wall running or mantling): **30%** of the velocity along the aim is taken, if the player is moving
  toward the aim. Measured: 14 m/s forward becomes 9.8.
- **Standing still: nothing moves.** The gun never shoves.
- **Into the shot:** each m/s taken adds **0.1** spin (at most **+0.8**) and **6%** push (at most **x1.5**). Above the Hyper
  Mag's 2.4 the spin also lifts the top throw speed (`throwShare` in `src/gore/rag.ts`: up to 1.4 of the blast cap, 12 m/s);
  the Hyper Mag itself is unchanged.

## 3. The mods

Same slot = one at a time. Every lock lands by the break after wave 5 in Endless Humans.

| Mod | Slot | What | Price | Wave (EH) |
|---|---|---|---|---|
| Slugs `mattockSlug` | ammo | 1 round, no spread, 520, heavy armour class, through one body (0.5), sever 3.2, gib 10%, falloff 30 to 70 m to 60%, push 40 x the curve, spins | 900 | 8 (4) |
| Rubber bullets `mattockRubber` | ammo | rubber: 1 round, 10 damage, cannot sever, blunt (no blood, no wound, no bore, no head burst), knocks the man flat at 9 m/s up close to 3.5 at range, then concussed 2.6 s (4 s on a head hit); a higher, softer report | 500 | 8 (4) |
| Flash shell `mattockFlash` | ammo | 1 harmless round; where it stops: a white flash, the flashbang's crack, ring, sparks and smoke, and every man within 6 m concussed 3 s | 700 | 8 (4) |
| Dragon's breath `mattockDragon` | ammo | joins `DRAGON_GUNS` | 1100 | 10 (5) |
| Flechettes `mattockFlechette` | ammo | joins `FLECHETTE_GUNS`: 28 darts of 10.5 | 900 | 9 (5) |
| Sawn-off barrel `mattockSawn` | barrel | cone 0.085, falloff 8 to 22 m to 30%, draw 0.24 s, aim 0.2 s | 500 | 8 (4) |
| Long barrel with choke `mattockLong` | barrel | cone 0.04, falloff 22 to 45 m to 40%, aim +0.03 s | 600 | 9 (5) |
| Extended tube `mattockTube` | mag | 6 shells | 650 | 10 (5) |
| Muzzle brake `mattockBrake` | muzzle | kick and shake x0.5, FOV punch x0.6, gun recoil x0.7; the flash leaves sideways out of 3 ports a flank (`mattockBrake` muzzle kind); a sharper crack layered on the report | 700 | 9 (5) |
| Greased pump `mattockGrease` | none | pump 0.95 to 0.7 s, the forend and both rack sounds with it; still one shot a pull | 700 | 10 (5) |
| Walnut stock `mattockWalnut` | stock | in the rod stock's and pistol grip's place: kick x0.72, gun recoil x0.8, draw +0.05 s | 450 | 8 (4) |
| Ribbed forend `mattockRibbed` | forend | heavy steel: shake x0.72, kick x0.88, aim +0.07 s | 400 | 9 (5) |
| Slick forend `mattockSlick` | forend | short polymer: draw x0.72, aim x0.68 | 400 | 9 (5) |
| Reflex sight `mattockDot`, weapon light `mattockLight`, laser sight `mattockLam` | sight / none / none | as the other shotguns'; the light is open from the start (150), the laser 450, the sight 400 | | 8 (4) |

**The flash shell was built**: enemies already have a concussion (outpost soldiers' `injuries.concussedUntil`: no orders, aim
down, stumbling, no shooting; the enemy flashbang already concusses its own men) and a flash burst already exists (the
flashbang's light and pitched blast sound). It reuses both, through a new `daze` kind of `enemies.afflict` (bosses and machines
shrug it off; anything not a soldier gets the daze sway and a stagger). Measured: three men within 6 m dazed, one 10 m off untouched.

**Breakables:** the destruction system scales damage by the source's class (`SHOTGUNS` in `world/destructionMaterials.ts`), not
by the load, so the slug has no extra multiplier against structures beyond its 520 damage. No doors were built.

## 4. The look (`models/mattock.ts`)

A fat 23 mm barrel (outer radius 0.022 against the pump's 0.0145) with seven cooling fins at the breech and a plain chamfered
crown, in three clearly different lengths (owner, 2026-12-02): the plain barrel runs 0.56 m out of the receiver (muzzle at
z -0.75); the sawn-off is cut back to 0.48 m (z -0.668, the length the gun was first built with); the long barrel runs 0.88 m
(z -1.07, half as long again as the plain one) with a steel ring half way out, its front post set back behind the tip and its
choke a short knurled sleeve with a brass ring at the tip. Each barrel has its own crown and post and its own sight picture;
the brake takes the place of whichever crown or choke is fitted and moves with the barrel; the light and laser stay on the band; a magazine tube nearly as thick (0.0185) tied by a bevelled barrel band with a sling loop; a tall parkerized slab
receiver with brushed steel side plates, two milled windows on the left and an ejection port on the right the bolt shows through;
a deep forend of ten stippled-polymer ribs on twin action bars; a raked, finger-grooved stippled pistol grip; and the base
**rod stock** (`rodStock`): a bevelled steel mount block on the grip's back with a lock screw and a collar, one straight 11.6 mm
steel rod running back 0.26 m, tilted down only 2.4 degrees (from y -0.047 to -0.058, a little under the receiver's bottom line),
a steel flange where it meets the pad, and the pad itself: thick dark rubber, 0.18 m tall (taller than the 0.114 m receiver),
0.05 m wide, a rounded crescent in side view (convex toward the gun, concave on the shoulder side), with a steel insert and
three grip ribs. Shells are **solid brass** (`shell23`), rim, extractor groove and primer; a load
wears a coloured band and card at the mouth (slug steel, rubber blue, dragon red, flechette white, flash yellow; buckshot plain).
The magazine's shells show through the two left windows and a small window low on the right plate (so the shop's turntable, which
shows the right side, shows the load). Every mod is a part: the walnut stock (a classic wooden stock: the comb dips to a slim checkered wrist with a swell for the
hand, the butt grows to a ventilated rubber pad; it hides the rod stock and the pistol grip, and moves the firing hand onto its
wrist), ribbed and slick forends, greased chrome bars and bolt,
slab brake with ports and teeth, sawn-off barrel and short tube, choke tube, extended tube with a second band, reflex sight, light
and laser on the band (moving back with the sawn-off).

The clip never rolls or twists: the forend runs 0.11 m straight back along the tube (`PUMP`: starts back 0.30 s after the shot,
stops back 0.42, turns 0.46, home 0.62; x0.737 greased), the gun dips 0.02 rad with it; a reload tips the muzzle up 0.22 rad and
lifts the gun to show the loading port underneath, shells fed up into it from below, each seating at 0.72 of its 0.45 s step.

## 5. Sounds

The owner's four recordings, copied (never moved) from the attachments, processed as every gun file: averaged to mono, 44.1 kHz,
lead-in cut, faded, peak about -2 dB, 160 kbit/s MP3 in `public/audio/sfx/guns/`. Levelled by measured loudness
(`src/audio/analyze.ts` `loudness`, the catalog's `loud`):

| Id | Source | Length | Lands on the model at | `loud` | Level |
|---|---|---|---|---|---|
| `mattock_shot` | the KS-23 shot (WAV in `.mp3`, 40 kHz stereo) | 1.86 s (faded 1.445 to 1.845 s) | 6 ms | 0.306 | `gunHeavy` 0.44 (pump 0.41, Hyper Mag 0.46) |
| `mattock_rack_back` | `ks23OpenBreech.wav` | 0.334 s | a rattle 10 to 120 ms | 0.243 | `foley` 0.097 (a fifth over the pump's 0.081 heard) |
| `mattock_rack_forward` | `ks23CloseBreech.mp3` (WAV inside) | 0.45 s (cut from 0.87, faded 0.30 to 0.45) | 65 ms | 0.249 | `foley` 0.094 (pump 0.078) |
| `mattock_shell_in` | `ks23InsertShell.wav` | 0.30 s (cut from 0.76, faded 0.22 to 0.30) | 108 ms | 0.177 | `foley` 0.125 (pump shell 0.115) |

Timing (`SOUND_PEAK`, `pumpCues`, `emptyRackCues`, `shellLead`): each cue starts its sound early by the time to its loudest
moment, so the clack lands on the forend's stop and the clunk on the shell seating: rack back at 0.32 s and forward at 0.55 s
after the shot (greased 0.209 and 0.387); on a reload from empty, back at 0.167 and forward at 0.633 of the 0.6 s rack; each shell
0.11 s before it seats. The open-breech recording is a 0.12 s rattle from 10 ms in, so it covers the forend's 0.12 s pull and ends on
the stop; the slam (90% of its peak 65 ms in) and the clunk (108 ms in) are the engine's own measures (audio report). The shell's 0.30 s fits inside its 0.45 s step.

## 6. Co-op

`REMOTE_FX.mattock` (`pellets`) and a `REMOTE_MODS` row for every mod. Watchers draw every pellet from the shooter's seed, the
brass case, the pump's sounds, the brake's side flash, and the flash shell's burst where it stopped (`watch.ts`, `flashBurst`).
The rubber round's and flash shell's daze reach the host as a `daze` status claim (cap 5 s); `rubber` and `flash` loads travel on
the hit wire (appended to `LOADS` in `hitWire.ts`, `claims.ts`, `authority.ts`). **Not synced (owner: later):** the fling's spin
on other screens, and a guest's rubber-round knockdown (the host's `knockdown` is host-only; a guest's rubber hit still staggers
and dazes through the host).

## 7. Round 4 (owner, 2026-12-02): louder, harder, a wall of buckshot

- **Shot:** the owner's `ks23ImprovedShot.wav` (a real WAV, 44.1 kHz stereo, 1.51 s, peaking at 0 dB with 9 clipped samples). Mono,
  4 ms lead-in cut, a fade 1.146 to 1.416 s over the hard cut at 1.43 s, then a tanh soft-clip with 8 dB of drive and back to a
  -1.3 dB peak: its body was noise with a 7.6 dB crest, and the master limiter (-4 dB, ratio 20) let it through quieter than the
  pump whatever its level; saturated, its crest is 4.1 dB, the pump's. Measured loudness 0.476, on the ladder at **0.72**.
- **How loud, as heard** (`tools/scripts/mattock-audio-peak.mjs`: each shot alone through the real mixer, the loudest 400 ms out
  of the limiter): pump -7.8 dB, Thresher -11.6, Deuce -10.8, Billhook -10.2, suppressed pump -16.5, Hyper Mag -8.7, the Mattock
  **-6.4** (was -11.1). By the catalog's measure (loudness x level, as `shot()` levels guns): pump, Deuce, Billhook 0.41, Thresher
  0.37, Hyper Mag 0.46, the Mattock **0.72** (was 0.44), +4.9 dB over the pump. Out of the limiter it peaks at -0.7 dB, as every
  other gun does. The limiter is the ceiling: over a 46 ms window no gun gets past about -4 dB RMS, and the pump is already
  there; more level buys a fraction of a dB and a deeper dip.
- **Shake:** kick 0.046 to **0.064**, shake 0.06 to **0.095**, FOV punch 4.0 to **5.6**, gun recoil 1.8 to 1.9, and a rumble
  (`RUMBLE`: a 13 Hz pitch wobble of 0.0075 rad dying over 0.38 s, on the camera's kick spring). The brake halves kick, shake and
  rumble (FOV punch x0.6). Everything settles inside 0.4 s: the kick spring in about 0.15 s, the shake's trauma (0.73) in 0.3 s.
- **Muzzle blast** (`fx/recipes/muzzle.ts` `MATTOCK_BLAST`, on every screen through the shared muzzle flash): a bigger star
  (0.78 m), four tongues, a whiter second star a frame later, a ring of fire, a burst of smoke with fire in it down the shot,
  a light of power 22 for 0.09 s. Per barrel: `mattockSawn` the fattest fireball (1.02 m star, five short tongues, 0.3 m ring),
  `mattockLong` a long jet (two 2.6 m tongues), `mattockBrake` side jets out of the ports (0.62 m) with the smoke thrown sideways.
- **Pellets:** 13 x 32 = 416 a blast (was 8 x 42), the same 0.06 cone. Impact 1.0 a pellet (was 1.4: thirteen big puffs hid the
  man for half a second). Flechettes stay 28 darts (the shared rule would make 46), each 13 (364 a blast). Dragon's breath fires
  13 burning pellets. Plates strip faster (the plate rule counts the blast's pellets). The co-op note carries the count (up to 256).
- **Fling:** a pellet's push 30 to **42** (+40%); spin 2.4 to **3.8** at full fling, which lifts the top throw speed from 10 to
  13.5 m/s (`throwShare` now runs to 2, 15 m/s, with a bled jump behind it); the Hyper Mag is unchanged. Measured on the range
  (a Trooper, mean of 3, metres thrown): 2 m **11.0** (was 5.9), 5 m **11.4** (8.3), 10 m **4.4** (3.3), 15 m **1.1** (1.0),
  25 m **0** (0). A Brute at 3 m now dies and is thrown 7.8 m (it lived, thrown 5.8). Distance grows with the square of speed,
  so +35 to 40% speed is the +37 to 87% here.
- **Not changed:** the PvP pickup row (still 8 pellets there), slugs and rubber bullets (one round), the cone, any other shotgun.

**Round 5 (owner, 2026-12-02: "almost too loud, but it's good"; the crunch is what made it strong).** The saturated file stays; only
its level comes down, 0.72 to **0.42** on the ladder, and the brake's crack layer with it (`billhook_shot` 0.45 to **0.26**). Heard
through the real mixer (400 ms after the limiter): the Mattock **-7.5 dB**, the pump -7.7 to -7.9, the Mattock with the brake
-8.0 (level with the pump within the measure's 0.2 dB run-to-run spread), the Hyper Mag -8.6. The other shotguns and the limiter are
untouched.

## 8. The crowd-clearer (owner, 2026-12-03)

Every shotgun here already kills a man with one shell, so 13 x 32 in a 0.06 cone was only "the pump, flinging further". The
owner's new identity: **the crowd-clearer**, a wall of shot that takes a big piece out of a bunched Crucible horde in one blast,
and still the brutal close-range gun on one man. The owner authorised changing the Mattock's pellets and spread; no other
shotgun's pellets or spread moved.

- **Row:** **40 pellets x 34** (was 13 x 32) in a **0.14 rad** cone (was 0.06; `spread` is the half-angle, drawn by
  `randomInCone`, denser toward the middle). The pattern is 2.8 m across at 10 m, 1.7 m at 6 m. Push stays **42** a pellet: a body
  is launched by the one pellet that kills him, and 16 halved the point-blank throw (5.3 m against 11.7). Impact 0.7 a pellet
  (was 1.0), so forty puffs do not hide the crowd.
- **One body's cap** (`mattock.ts` `PULL_CAP` 520, the slug's; `MattockFire.aim`): the planned trace already knows how many of a
  pull's pellets each body takes; a body taking more than 520 of the row's damage has each of those pellets cut to its share. A
  crowd's men take three to six pellets (no cut); one man or a boss up close takes 520, not 1,360. A perk's multiplier still
  multiplies what is left.
- **Spin threshold** (`FLING.minShare` 0.35 to **0.1**: `spinNeeds(40)` = 4, flechettes 5): each man of the crowd the wall
  reaches is thrown and spun, a stray pellet or two never.
- **Fresh-corpse budget** (`mattockFire.ts` `FRESH_CORPSE_PELLETS` 12): at most 12 of a pull's pellets mark a body the same pull
  just killed (blood soak, wounds, pushes: a quarter of a crowd blast's cost); the rest pass his corpse and go on to whoever
  stands behind. 12 is the most the old 13 pellets could put into a fresh corpse. `fillShot` now clears `skipCorpses`.
- **Mods:** flechettes **44 darts x 27** (1,188, 0.87 of the buckshot: the shared rule would make 140), under the same cap. On
  this gun the darts buy their bleed, not plates: forty buckshot pellets wreck four plates with eight of them. Sawn-off **0.2**
  (was 0.085), long barrel with choke **0.1** (was 0.04), both about the new cone. Dragon's breath fires 40 burning pellets:
  each man of the crowd it reaches burns (one burn a body). Slug, rubber and flash are one round and unchanged.
- **Not changed:** the PvP pickup row (still 8 pellets there, its own row), every other shotgun, cavitation (`PELLET_CAVITY` 0.13;
  a blast's swell on one body is capped by `PELLET_MAX`).

Measured on the Test Range (`tools/scripts/mattock-crowd.mjs`: 28 husks, 7 wide and 4 deep, shoulder to shoulder, AI off, one
blast at the front row's chests; kills a blast, mean of 8, after a blast that is not counted):

| | 6 m | 10 m |
|---|---|---|
| pump (6 x 26) | 1.5 | 1.3 |
| Mattock before (13 x 32, 0.06) | 3.7 | 4.3 |
| **Mattock now** | **8.0** | **9.1** |
| Mattock before, husks at 88 hp (Crucible wave 10) | 2.0 | 2.5 |
| Mattock now, husks at 88 hp | 5.5 | 5.5 |

One Trooper (`tools/scripts/mattock-solo-throw.mjs`, 5 blasts, metres thrown / peak m/s): 3 m **12.9 / 21** (was 11.7 / 17.9),
6 m 4.8 (was 6.0), 10 m 5.1 (was 5.1), killed 5/5 at 3 and 6 m, 4/5 at 10 m (was 5/5: a lone man at 10 m catches less of the
wider cone). A crowd's dead at 8 m are thrown at about 9 m/s.

Cost (this Linux machine, one blast into the crowd, median): the pull's own work **21 ms** (was 14; the pump's 8), the slowest
frame in the second after it **about 40 ms** (was 32; the pump's 26). What is left is the gore of hitting and killing nine
bodies at once (wounds, soak, severs, ragdolls), spread over many systems with no single hot spot (`tools/scripts/mattock-crowd-profile.mjs`).

Co-op: the shooter's note carries the pellet count and the cone (`note.rays`, `note.cone`, the seed), so watchers draw the
same 40 pellets in the same wider cone from the same seed. The host's per-shot hit limit is `max(256, pellets x 64)`, each
claim is capped at the gun's largest round (the slug's 520), so a guest's wall passes.
