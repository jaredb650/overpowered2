# Viewmodels

First-person weapons, arms and off-hand items. `src/weapons/viewmodels/**`, sandbox at `/?sandbox=viewmodels`. `createViewmodels(ctx)` from `src/weapons/viewmodels/index.ts` returns the `Rig`, which implements `ViewmodelRig`. It never changes game state.

## Gimlet receiver and upgrades

`models/gimletReceiver.ts` builds the upper and lower, grip, controls and both stocks. The carrier moves behind a pocket in the right wall. The ejection socket uses the same port centre. The charging handle stays home on fire and the empty reload uses the bolt catch. The rail profile continues onto both skeleton handguards. `models/gimlet.ts` owns the magazine, finger pose, sights, attachments and reload pivots.

- **Carry handle (`gimletCarry`):** Detachable AR-15/M16A2 carry handle (`carryHandle`, matte `CARRY_MATTE` finish) with sloped top rib, windage drum, elevation wheel, widened peep aperture, thumbscrews, and rear receiver-rail clamp. Hides stock flip-up irons (`irons`) and swaps the active gas block (`gasBlockStd`/`gasBlockLong`/`gasBlockHs*`) for a matching A2 triangular front sight tower (`fspStd`/`fspLong`/`fspHs*`, machined matte steel post with satin crown dot so the ACOG `uScope` mask stays clear). When any Gimlet optic (`gimletAcog`, `gimletDot`, `gimletHolo`) is equipped alongside `gimletCarry`, `carryMount*` adds a top gooseneck Picatinny adapter with under-arch thumbnut and shifts the optic group upward via `ModLook.alsoMoves`, while `movedSight()` in `def.ts` (`rig.ts`) shifts the active ADS `sight` point by the matching offset.
- **Heat Shield (`gimletHeatShield`)** replaces `stdHandguard` or `longHandguard` with a narrow slotted crown, sloping sides and a rounded lower edge that steps up at the front. Each side has two staggered rows of six holes on `hsRegular` and `hsLong`, four per row on `hsShort`, and a short tapered rib. The Carry Handle adds a folded leaf over the raised front pad. The light and laser shift to the wider sides. Each length gets its own ambient occlusion pass so hidden rails cannot shade the cover.
- **Polymer stock (`gimletStock`)** replaces the adjustable stock and exposed tube (`stockStd`) with a fixed triangular stock (`stockPoly`) with a QD sling cup and toe swivel. Both use a ribbed rubber pad. Separate occlusion passes keep the fixed stock from shading the open frame.

## SHEAR & Bodkin OICW Viewmodels

- **SHEAR (`models/shear.ts`, `shearParts.ts`, `shearBody.ts`, `shearFront.ts`, `shearMags.ts`):** rebuilt 2026-12-27 from side photographs of the AN-94 (owner: it "looks like shit" beside the Gimlet and Harrow), its proportions taken off the pictures. Graphite polymer frame under a dark steel cover that slopes off into a hump, a finned two-piece handguard with a deep ribbed belly, a plain solid stock on a folding hinge, a red-brown curved magazine leaning 14° right (`magStd`; `magExt` is the waffled 60). The rear sight is the real one's star wheel: five peeps on a hub tilted 45°, the one in use upright on the sight line (`SIGHT_Y` 0.098), in a winged saddle (`irons`). The muzzle brake (`muzzleStd`) is a figure of eight seen **from the side**: two round chambers one behind the other.
  - **What moves:** `carriage` (barrel, front sight, muzzle device) slides back 34 mm over the guide tube on every shot; the bare-steel guide tube and its lug are fixed, and each barrel has its own (`guideStd`, `guideLong`, `guideShort`, swapped by the barrel mods with `also` and `hides`). Barrel mods move `muzzleMount`, so every muzzle device follows.
  - **Mod parts that show only when fitted:** the optic's bracket off the left sight rail (`mountDot`, `mountAcog`), a rail pad under the light and the laser (`padLight`, `padLam`), `fastSear` in the selector's place, `burst3`'s brass pulleys, `magwell`.
  - Shaded as issued (`bakeAo` over `STANDARD`), then each mod alone (`bakeModAo`), so hidden parts never darken the bare gun. About 40,600 triangles in the studio as issued, no paint chips (`wear: 0`). Two liberties: the trigger sits 3 cm further ahead of the grip than on the real one, where this game's finger is, and a left-hand charging knob. Reload clips are unchanged.
  - Look at any gun from set angles, with any mods: `tools/scripts/gun-views.mjs`.
- **Bodkin (`models/bodkin.ts`, `bodkinParts.ts`, `bodkinBody.ts`, `bodkinTop.ts`, `bodkinMag.ts`):** shape rebuilt 2026-12-28 (owner: ours, not a copy of the real dart rifle; "sleeker ... better proportions, more balance"), finish, feed and launcher redone 2026-12-30 (owner on the white and blue: "corny ... looks like a cartoon gun ... grittier, cooler"; he liked the shapes). One lofted shell (`SHELL`: crown, belly and half width along z; the butt raked) in a dull worn grey-green coat, with a guard swept out of the fore-end down to the foot of the grip (`sweep`); black oxide receiver plates, magazine well and rib with two windows; a long black scope in split rings with capped turrets; rubber where a cheek or shoulder goes. **No stripes, no bright paint.** Panels, ribs and vents are laid on the shell's curve with `inlay`, four corners in side view; `slots` gives vents real depth. The only paint is the rust-coloured follower.
  - **Finish:** `Kind.worn` (kit/mesher.ts, shader in kit/materials.ts): a mottled, oil-stained coat, rubbed thin toward steel along tagged edges in soft patches, never in white flecks. `loft` takes an `edge` tag for it. `Mesher.smokeGlass` is the smoked amber plastic of the magazines.
  - **What moves (owner: "you should be able to see the rounds feeding in one by one"):** the rounds always stand against the top of a magazine with the follower under them, and each shot lifts the whole stack by one. Darts: `feed` places blocks of 1, 2, 4, 8, 16 and 32 (`dartStd16`...), so any count is at most six draws; the top of the stack stands inside the stock behind a cut-out in the left flank (`FEED`). Because the HUD covers most of that one from the hip, four more darts (`riser0` to `riser3` in `chamber`) step up in the window by the barrel (`BREECH`), and the last ones leave it empty.
  - **Scope (`ribOptic`):** the tube (`scopeFront`) is hidden by the clip past 0.85 of the aim, as the ACOG's body is, so the player looks through a thin ring. Sight line `RIB_AXIS` 0.1175.
  - **Mod parts that show only when fitted:** `ribRail` under the 4x optic, `padLight`, `padLam`; `burstCam` and `autoSear` take the `selector`'s place; the launcher takes `ribPlug`'s. The shared optic, light and laser are built here without their paint chips (`unworn`).
  - Shaded as issued, then each mod alone (`bakeModAo`). About 50,000 triangles in the studio as issued.
- **The Bodkin's 20 mm launcher (`oicw`, mod `bodkinOicw`), entirely ours:** its barrel (`oicwBarrel`) runs through the rib, seen in the windows, and slides back 20 mm on a shot; a yoke ties it to the rifle's muzzle; `muzzle1` is above `muzzle`. **The rounds are life size:** 22 mm across and 85 mm long (`nade`; they were 13 by 54, owner: "half as big as it's supposed to be"), brass, olive and a yellow ring. Five of them stand in a tall clear magazine down the gun's **left** flank (`oicwMag`, leaning out along `MAG20_OUT`), read through its outer face and the slot in its back; a housing at the top takes the first one across to the barrel. `feed20` climbs the stack by a whole round after each shot and shows the one going in. Rangefinder on the right of the rib.
  - **The count is the launcher's own:** `Anim.altMag` (rig.ts), because `Anim.mag` stays the rifle's while a launcher is up. Before 2026-12-30 the clip read `mag` and the box always looked full. Each weapon keeps its own count on show while the other is up.
  - **Its reload (`reload20`), redone 2026-12-28** (owner: "fix all the grenade reload animations"): the hand closes on the magazine's outer face (`oicwMagHold`, `HANDS.ball`), pulls it down out of the housing, takes it to the pouch, brings a full one up, seats it on the sound at 0.55, draws the handle in the rib's rear window and lets it fly at 0.84. With a round still up (`PART20`) the new one seats at 0.62 and no handle is drawn; same 1.9 s, its own cues (`OICW_LAUNCHER.tacticalReload`). `wishlist-bodkin.test.ts` fails if the magazine is ever off the gun, in view and not in the hand.
  - The rifle's own reload keeps its timing; the gun comes up more (`reloadDarts`) so the magazine behind the grip is in view, and the stock's window empties and fills with it.

## Weapons Wishlist Viewmodels (2026-11-22)

- **Hero new viewmodels:**
  - **Bodkin:** rebuilt 2026-12-28 and 12-30, above.
  - **Billhook (`models/billhook.ts`):** SPAS-12-inspired combat shotgun with perforated top-folding skeleton stock and curved arm-brace hook, ventilated flat barrel heat shield, side shell-counter screen, and mod parts (`billhookTube`, `billhookDot`, `billhookLight`, `billhookLam`, ammo colour coding).
  - **Bellows (`models/autoclave.ts`, the id is the old Autoclave's; reworked 2026-12-02):** a two-way pressure instrument. The dark-steel and off-white enamel compressor body, finned cooling arrays, copper pressure lines, analog pressure gauge and underslung cell are the Autoclave's; the microwave parts are gone (the dish's dipole rings, the feed probe and its coil, the induction coils, the porcelain standoffs, the reload's cell swap and bolt). In their place: a small enamel **reservoir tank** on the deck between the carry rails; a five-pleat rubber **bellows boot** (part `boot`) between the receiver's collar and the horn; the **horn** (part `horn`, its neck at the boot's front) with a dark **driver cone** seated in its mouth (part `cone`: surround, two copper stiffening rings, enamel dust cap); and a steel **hoop** standing off the mouth on three struts. The clip: a shockwave throws the horn 22 mm forward and rings it home (the boot's `scale.z` follows the travel), the cone punches out 13 mm, the gauge empties and climbs back over 0.55 s; while it carries (`setCharge(1)`) the horn is drawn back 11 mm and trembles, the cone is sucked in and flutters, the gauge is pinned high. Light is warm and thin only: a line round the cone's lip (`coil`), a line inside the hoop (`hoop`), and the vents, all dark at rest. Recoil is straight back with a little lift: no yaw, no roll. The readout says `OUTWARD STROKE / READY` or `INWARD STROKE / LOAD HELD`. The muzzle socket is the hoop. No reload, so no reload hands. The shop's studio shows the same model (`gunstage.ts` clones it).
  - **Gaff (`models/gaff.ts`):** Shoulder-fired harpoon cannon with dark parkerized body, machined steel twin-rail launch trough, oversized barbed spear (hidden while in flight), weathered brass underslung cable winch drum, and exposed chrome recoil buffer springs.
- **Faithful pistol remodels (zero logos/trademarks):**
  - **Autoraffica (`models/autoraffica.ts`):** Rebuilt in all-black matte / dark blued steel / charcoal finishes matching the 1987 film machine-pistol silhouette (open-top slide, exposed ring hammer, tucked folding foregrip, vented casket compensator shroud, raised tall sights, zero cyan stripes or LCD).
  - **Rivet (`models/rivet.ts`):** Rebuilt matching the Beretta 92FS open-top slide silhouette with full mod suite (compensator, suppressor, low-deck `openReflex`, underbarrel LAM, flared magwell, extended mag).
  - **Shared `openReflex` (`models/optics.ts`):** Ultra-low-deck open reflex hood used on Ultramag, Rivet, and Billhook.
- **Weapon mod viewmodels added across existing guns:**
  - **Rifles:** `gimlet.ts` (long DMR free-float barrel/rail, flared magwell), `harrow.ts` (short barrel, 3-chamber brake, 40-round extended mag, flared magwell), `flail.ts` (MG42-inspired Heavy silhouette, open-frame enhanced stock, articulated belt).
  - **Shotguns:** `shotgun.ts` (sawed-off barrel, suppressor, choke, greased pump bolt), `deuce.ts` (long barrel extensions for both dual and quad configurations).
  - **Launchers:** `rocket.ts` (extended launch tube, WP canister + white warhead nose, laser designator pod), `mgl.ts` (RGL long barrel, match trigger, zero-roll crane-swing cylinder reload), `howitzer.ts` (automatic side ejection on fire, hand-opened door, swing-out chamber and visible hydraulic ram on reload, fixed shoulder arch and twin exhausts, offset ring sight, overhead recoil piston, cluster fuze kit).
  - **Key 4 & Pistols:** `autocannon.ts` (fluted long barrel with a seven-port flat brake, recoiling with the barrel, `muzzleLong`), `ultramag.ts` (low-deck `openReflex` + sculpted magwell), `judge.ts` (extended barrel & compensator), plus the shared ballistic **Riot Shield (`models/shield.ts`)** mounted on all four pistols and raised via RMB behind a narrow armoured viewing slit.

## Flail viewmodel

`models/flail.ts` builds the common body, both stocks, the lid, optic mounts, box variants and linked belt. The same model
appears in the hands, in Procurement and on the ground. The other player in co-op still holds the shared rifle prop.
`flailDesign.ts` contains the palette and two fronts. The standard one has upright slots. The Heavy has a long steel jacket
with a row of oval windows and a flared end. Both use the same front post, hidden with the rear ring when an optic is fitted.
The red dot, holo and ACOG ride on the lid with their matching trim. The standard stock is walnut, the enhanced one a
steel frame with a strapped leather pad. Only the optics and laser use emissive materials. The full model has 57,836
triangles including hidden variants, under the 60,000 cap in `flail.test.ts`.

`flailMotion.ts` samples the rig clocks directly. The remaining count indexes eleven individual links along `BELT_PATH`.
This keeps the marked links moving in the same direction even when a frame skips a shot. The narrow brass indicators on
the pouch and case shrink as the count falls. Four more links move and disappear individually in the case window.
The 200-round case grows sideways and has its own outer grip (`boxHoldExt`).

A partial reload takes the loose belt away with the box. An empty reload goes straight to the box. On the return the
`beltHold` socket follows the leading link up and over the tray. The incoming belt uses the available reserve until the
inventory changes at completion. The lid contact follows the hinge without rotating the wrist through the full arc.
The left glove braces the handguard at `gripL`. The gun stays in the same lateral position while the right glove hooks
`chargeHold` and pulls it back 10.8 cm. At the rear stop the wrist switches to `chargeRelease`, fixed to the receiver.
The fingers open and the glove moves clear. The handle accelerates home from 87.9% to 89.7% of the reload, with a
brief forward jolt as it stops. Both box sizes use the same fractions.
For captures see `tools/scripts/flail-shots.mjs`,
`flail-box-shots.mjs` (set `FLAIL_RELOAD=1` for the box hold), `flail-feel.mjs` and `flail-live.mjs`.

## Awl scout viewmodel

`models/awl.ts`, remodelled 2026-11-16 after the owner called the first one terrible (flat boxes, no silhouette). Our own
take on the Steyr Scout, no logos. What it keeps from the Scout: a slim synthetic stock with a dead-straight comb; a spare
magazine carried in the butt; bipod legs folded into the fore-end as its lower half; a short barrel; a rail running from
the receiver tang forward past the action, so a long-eye-relief scope sits out over the barrel; a roller safety on the tang
and a flush polymer box magazine ahead of a big moulded guard. What it adds: a skeletal butt whose window holds that spare
magazine (top round showing), a fluted barrel with a ported cap, long windows through the fore-end under the barrel channel,
and the legs sweeping up to a raked nose.

- **Form.** Every big piece is a bevelled side profile (`Mesher.side`, the kit's extruder; a `THREE.ExtrudeGeometry` with
  bevel in effect): fore-end, butt, grip, guard, legs, scope rings. Receiver sections are `front` profiles (flat flanks,
  chamfered shoulders, flat crown), the port an open C so the bolt shows. The scope is one turned body, eyecup to objective
  bell, with a faceted saddle, knurled turrets and coated lenses under glass. Barrel and bolt are fluted outlines.
- **A trap found here:** a profile corner whose radius is under the prism's bevel folds the inset cap over itself, and the
  triangulation then fills any hole (the butt window rendered solid). Keep every convex corner's radius at or above the bevel.
- **Materials.** Sage polymer stock (`0x5a604e`, barely any wear: polymer does not chip to bare metal), stippled grip panels
  in the same colour, dark gunmetal action, rail, scope and can, the barrel's own brushed finish, a bright brushed-steel bolt,
  rubber pad and feet. One amber glow (`accent`): an inset line down each flank of the front ring and the elevation cap's index.
- **Parts and sockets.** `bolt` (pivot on the bore, lifts 1.12 rad, runs 95 mm), `trigger`, `mag`, `bipod`, `scoutScope`
  (also the row's `irons`, so the shop's studio drops it with the ACOG on, as the gun does), `acog` and `can` from
  `optics.ts`. Hands: `gripR`, `gripL` by the shared `model.support` frame under the legs, `boltHold` on the bolt's knob,
  `magHold`. The bolt runs on `boltPose`, the row's 0.65 s cycle (lift 0.068–0.164 s, pull to 0.274 with the case out at
  0.205, push 0.383–0.506, lock 0.534–0.616).
- **Cost.** 29,402 triangles and 17 draws as originally remodelled (about 22,700 drawn as issued); after adding the extended
  barrel, greased bolt, weapon light/LAM, and the full `.50 Cal` anti-materiel conversion, the whole baked model is 66,680
  triangles (34,932 drawn with `awl50` active; `awl.test.ts` caps it at 70,000).
- **`.50 Cal` conversion (`awl50`, 2026-12-03).** Swaps the slim Scout silhouette for a true heavy anti-materiel bolt-action
  rifle (~1.5× cross-section) by hiding `scoutBody`, `bipod`, `crownStd`, `longBarrelStd`, `boltStdTrim`, and `magStd` and
  showing `cal50Kit`, `cal50BrakeStd` (on `crown`), `cal50Long` (on `longBarrel`), `cal50Bolt` (on `bolt`), `cal50Mag` (on
  `mag`), and `cal50CanCollar` (on `can`):
  - *Receiver, chassis & stock:* 48 mm wide × 62 mm tall slab-sided billet receiver (`REC50_W = 0.024`) with a monolithic
    39-lug top rail (`z = 0.112 .. -0.340`), 54 mm wide armored fore-end (`FORE50_W = 0.027`, belly `-26 mm`, tip `-455 mm`)
    in muted olive-drab polymer (`CHASSIS50: 0x525a48`) paired with cold dark gunmetal (`GUNMETAL`) and machined dark steel
    (`STEEL50: 0x454c56`), 34 mm bevelled pistol grip, winter trigger guard, heavy folding hinge knuckle, squared adjustable
    skeleton stock (`48 mm` wide, rear monopod screw post, elevated cheek riser starting at `z = 0.252` with twin knurled
    steel thumbwheels so the 95 mm bolt pull clears cleanly, vented rubber recoil pad).
  - *Barrel, statement brake & bipod:* 36.4 mm OD deeply 6-fluted bull barrel (`BARREL50_R = 0.0182`, `4.4 mm` flutes with
    dark shadow troughs, brushed steel `BARREL50`), capped by a huge `82 × 48 × 108 mm` twin-port octagonal-winged muzzle
    brake (`MUZZLE_50 = -0.840`, extended `awlBarrel` `LONG_50 = -1.030`); heavy telescoping bipod folded forward under the
    fore-end nose (`245 mm` steel legs, 7-turn tension coils, knurled collars, curved sled feet).
  - *Bolt, magazine & accessories:* Stepped octagonal bolt shroud with red cocking pin, forged swept handle, and 29 mm knurled
    tactical knob (`cal50Bolt`); protruding `44 × 104 mm` ribbed stamped-steel box magazine with brass witness dots and a
    `.50 BMG` top round (`cal50Mag`). Shared `applyCal50Layout()` runs in both `clip()` and `def.dress()` (shop turntable
    parity) to hide `cal50BrakeStdHead` / `cal50BrakeLongHead` and seat `can` + `cal50CanCollar` flush on the `.50` barrel
    shoulder when `awlCan` is fitted. `alsoMoves` shifts `light` and `lam` outward (`±9 mm X, +4 mm Y, -45 mm Z`). Dedicated
    sockets (`gripR50`, `gripL50`, `boltHold50`, `magHold50`) seat the hands cleanly, and `accent` glow dims to 0 during ACOG
    ADS so the sight picture stays unobstructed.

Captures at port 5277, DPR 2, 1440×900, into `tools/out/awl2/` (Scout) and port 5281 into `tools/out/awl50-beef/` (`.50 Cal`
before/after FP hip, ADS, `awlBarrel`, `awlCan`, studio turntable, hand close-ups, and `reload-sheet.png` contact sheet).
The sandbox set is `tools/scripts/awl-shots.mjs` on `?sandbox=viewmodels&manual=1&engine=1&weapon=awl`; the live set is
`tools/scripts/scout-capture.mjs` on `?map=range`. Run the dev server with `OP2_NO_HMR=1` when other agents are editing, or
their saves reload the page mid-capture. These are scripted stills, not a human playtest.

| File | What it is |
|---|---|
| `rig.ts` | The frame: motion sampling, springs, the gun's pose layers, arm solve, light on the gun, wrist readout, `muzzle()`, `ejectPort()` |
| `def.ts` | `ViewDef` (one per weapon), `Anim` (per-frame state a clip reads), `HandCtl` (where a hand wants to be) |
| `arms.ts` | One skinned mesh per arm: sleeve, bracer, glove, 19 bones, two-bone IK |
| `offhand.ts` | Left hand's own life: grenade, walkie, designator, sonar tap, stim injection |
| `legs.ts` | First-person legs: three rigid pieces a leg (meshes, `place()`), the slide and vault poses, and the kick driver (builds each kick's `KickFrame`, calls its pose, places the legs, takes the gun's `dip`) |
| `kicks/` | Every kick's pose, cues and law spec, one file a family (kicks-and-parkour plan 4.2): `ground.ts` (Sparta, ground side kick, ground knee, axe kick, spinning back kick, back kick, roundhouse, slide tackle, sweep, hop, stomp), `air.ts` (dive, side kick, flying knee, tornado, boost kick, spring-off), `parkour.ts` (wall kick, dash, vault and ledge kicks). `types.ts` (`LegPose`, `KickFrame`, `KickOut`, `Cue`, `KickDef`), `solve.ts` (`kneeOf`, `hipOf`, curve helpers), `index.ts` (`KICK_DEFS`), `metrics.ts` and `laws.test.ts` (the nine laws, measured). No mesh, `Kit` or rig import in the folder |
| `poses.ts`, `curves.ts`, `spring.ts` | Finger poses, timing curves, exact closed-form springs |
| `kit/mesher.ts` | Procedural hard-surface builder. A part's whole surface is one buffer. Normals go through the inverse transpose, so `sheared(zPerY)` (a leaning prism with a straight Z bore) shades true |
| `kit/materials.ts` | The one shader for every opaque surface, the decal atlas, perk looks, light band |
| `blood.ts` | Blood on the weapon and the gloves: what throws it, a coat's three layers, the field its drops come from. No three.js |
| `kit/model.ts`, `kit/ao.ts` | Runtime model (parts, sockets, glows, screens) and per-vertex AO baked at load |
| `models/*.ts` | One file per weapon: geometry, sockets, and its clip |

## Using it

`Weapons.ts` and `melee/Melee.ts` already drive everything. Nothing outside them should need more than the `ViewmodelRig` interface.

```ts
viewmodel.equip('lance', 0.3);       // seconds <= 0.03 skips the draw, for a quick melee
viewmodel.fire(strength, left);      // strength scales the weapon's own RecoilSpec
viewmodel.reload(seconds);           // the clip stretches to whatever it is given
viewmodel.swing('light2', seconds);  // 'block' is an overlay on the guard, not a move
viewmodel.setCharge(0..1);           // Lance capacitors, the rotary cannon's spin, sword wind-up
```

The `sonar:tap` event raises the left hand to the helmet. Its fingers land `SONAR.tapLead` later, when the ping goes out. The `stim:inject` event plays the stim (`Offhand.updateStim`, model `buildStim` in `models/devices.ts`): the autoinjector comes up in a fist with its green dose window below the hand, the thumb flicks the red cap off, the fist swings to the lower-left corner toward the neck, shoves in at `STIM.injectAt` (needle out, dose goes dark) and drops away by `STIM.seconds`. It takes the hand from a sonar tap or a grenade.

Inputs the rig polls rather than being told, all public state: `weapons.grenades` falling starts a cook and `input.isDown('grenade')` going false throws it. `progression.targeting` picks the device, and the `callin:used` event presses its key. `weapons.ammo(id)`, `weapons.reloading`. `perk:start` and `perk:end` for `hellfire`, `berserk`, `frostNova`.

## Adding a weapon

Write `models/<id>.ts` exporting a `ViewDef`, and add it to `buildDefs` in `models/index.ts`. The contract is:

A family member (`docs/notes/weapons.md`) is the same one line. The Harrow and the Rivet are files of their own.

**Key 4** (`models/autocannon.ts`) is two guns in one file that share only the grip and trigger group (`lower`) and the readout panel, so the right hand sits the same; they were one cannon with two belts until 2026-11-14.

- *The autocannon* is a shoulder-fired 20 mm-class cannon-rifle, reworked on 2026-12-03 to read as a massive weapon and not a big sniper rifle (owner): 1.92 m from muzzle to butt pad, 2.20 m with the long barrel. **Receiver and stock:** a long slab-sided box 14 cm wide and 17 tall, square at the nose, with a plate riveted down each flank (12 rivets along its top edge and 12 along its bottom, a bolted strap on the belly line; the right plate is cut for the ejection port, the left for the charging handle's run), a screwed top cover ahead of the clip well, and a walnut pistol grip and fore grip (`lower(m, F.walnut)`). It runs straight back into a flat skeleton stock (`cannonStock`): a back plate, a 3.4 cm plate 27 cm long with two windows, its top in line with the receiver's, a cheek flange with a leather pad, a steel butt plate and a rubber pad ending 56 cm behind the grip. **Feed:** unchanged, a Bofors-style clip (part `clip`) standing in a well in the top plate: three big rounds (`r0` bottom to `r2`) lying fore and aft, stacked upright in a charger with windowed cheeks and a red lifting bar, the noses out in front. Round `i` is drawn while `i < mag`; on a shot the bottom one feeds and the rest are drawn one pitch up and drop into place over 0.07 to 0.16 s. **Sight:** a telescopic sight on a side bracket off the **left** flank (`cannonSight`; the right until 2026-11-16), so it clears the clip and the barrel's run: a 22 cm plate bolted to the flank with four bolts, two arms out and up that each end in a ring, and a 34 cm scope (38 mm tube, 62 mm objective bell with a hood, knurled eyepiece, rubber eyecup, elevation drum on top and windage drum outboard) on an axis 12.4 cm left of the bore line and 17 cm above the grip. `scopeEye` is its eyepiece, `[-0.124, 0.17, 0.195]` (`SIGHT_X`, `SIGHT_Y`, `SIGHT_EYE`): as the scope comes up the rig brings that, not the gun's middle, onto the eye line (`composeGun`, any `ViewDef` with a `scopeEye`), so the overlay takes over from a view through the sight. Move the sight and the eye point moves with it. **Barrel jacket** (`cannonJacket`, fixed): an octagonal trunnion block 13.8 cm across the flats on the receiver's face, then turned collars stepping down over 13 cm: 13.6 cm, 12.4, a knurled steel band of 13.0, 11.6, a copper ring of 12.2, and a mouth of 10.9 with an 11.6 lip that the spring runs into. Its sleeves do not take the barrel's heat glow (`JACKET`). **Barrel** (part `barrel`): 7.6 cm across at its collar and 7.2 at the joint (it was 6.4 and 5.8), with a 26 cm coil spring 9.2 cm across (part `spring`, pivoted at the jacket's mouth and squashed along Z) between the jacket and a collar, a jam nut ahead of the collar, a white paint band on the run, and a chrome buffer rod off the collar's lug into a cylinder under the jacket. **Cradle** (`cannonCradle`, fixed): two slotted rails 50 cm out from the receiver with a slotted tray between them, a yoke with a chrome bush that the barrel slides through 49 cm ahead of the receiver's face, and a bipod folded back under the rails (hinge block behind the yoke, two 34 cm legs with lock collars and spade feet). **Brake** (`boxBrake`, part `stdBrake`): a flat slotted brick 18 cm wide, 9 tall and 19 long with its corners cut off, five rectangular ports 1.9 by 4.6 cm through it from side to side at 3.4 cm pitch, a riveted cover plate with a rib over its top and bottom, a clamp collar with a steel jam ring behind and a short crown in front; the muzzle is 1.36 m ahead of the grip. The `autocannonBarrel` mod (part `longBarrel`, hides `stdBrake`, muzzle socket `muzzleLong` 27.8 cm further out) is an octagonal locking collar at the joint (`Z_SPLIT`, 82 cm ahead of the receiver's face), a run with eight deep flutes, a clamped sleeve at its middle and the same brake with seven ports, 26 cm long. Both ride in `barrel`; the joint is ahead of the yoke by more than the barrel's travel, so neither meets the cradle. **Recoil** (2026-12-03, a cannon going off at the shoulder, with the refire slowed from 0.3 to 0.45 s). The barrel (`cannonSlam`, 0 home to 1 right back) is driven 23 cm back (`SLAM`; it was 15) in 0.014 s, inside the first frame (it was 0.02), which squashes the spring to 3 cm, rebounds 9 % off the buffer (was 7) and hangs there to 0.1 s, then the spring runs it home ever faster (cubic, was quadratic) to hit battery at 0.27 s, where it overshoots 6 % (1.4 cm) forward, bounces once and is still by 0.36 s. The whole gun (`cannonAnim`, on top of the rig's spring): `cannonHit`, full inside 0.012 s and falling as e^(-16 t), shoves it 3 cm more into the shoulder, 1 cm up and 0.05 rad of muzzle climb; `cannonShudder`, a 22 Hz judder dying as e^(-20 t) and gone by 0.24 s, adds 1 cm up-down and 0.018 rad of pitch, with a 27 Hz 5 mm side judder; it takes the buffer stop (1.8 cm back, was 1.2) and battery (1.4 cm forward, was 0.8, with a 0.012 rad dip, was 0.006, and a 26 Hz 4 mm tremor to 0.4 s). Only shoves, climbs and judders: nothing in the model's motion rolls or twists the gun (the test checks `gunR.y` and `gunR.z` stay 0). The rig's spring (`recoil`) went from back 0.21, lift 0.016, pitch 0.06, roll 0.07, omega 24, zeta 0.48 to back 0.25, lift 0.028, pitch 0.1, roll 0.03 (less twist), omega 26, zeta 0.5; yaw 0.022 kept. The weapon row's camera went from kick 0.045, shake 0.06, FOV punch 4 to kick 0.065, shake 0.085, punch 5.5. Measured in the real Crucible (`tools/scripts/autocannon-v3-probe.mjs`): the camera's pitch over the aim peaks at 87 mrad at the hip and 54 mrad in the scope (20 degrees), with the shake's judder, and is back to 0 by 0.33 s; shots held down land 0.45 s apart. Everything is home before the next shot. The hands ride their sockets, so they stay on the grips (`AC_VIEW=side AC_ARMS=1` on the recoil sheet). **Reload:** unchanged: the gun rolls its top toward the eye, the left hand takes the clip's bar (`clipHold`), lifts it up and out to the right, a full one comes back down the same way at 0.36 to 0.56 and is slapped home, then the charging handle on the left flank is racked (`chargeHold`) at 0.72 to 0.88, the barrel and spring giving 3 cm with it. The model is 48.9k triangles in 18 draws with every part counted (33.7k before); only one barrel and one set of rounds is drawn at a time. Tests: `models/autocannon.test.ts`. Proof scripts: `tools/scripts/autocannon-v2-shots.mjs` (stills) and `tools/scripts/autocannon-v2-recoil.mjs` (a `tools/sheet.mjs` trigger; `AC_VIEW=side` for the barrel's travel).
- *The Sabot* was rebuilt from nothing on 2026-12-31 (owner: "a skinny, futuristic, Barrett-inspired rifle that has a side-loading clip ... redesign it from the ground up"). Files: `sabot.ts` (assembly, clip, `ViewDef`), `sabotParts.ts` (stations, finishes, the dart), `sabotBody.ts`, `sabotFront.ts`, `sabotClip.ts`, `sabotScopes.ts`. 1.48 m from brake to pad and 4.2 cm across. **Body:** one straight upper from the butt to the shroud, a housing under it that thins to nothing ahead of the trigger, an open bent butt. Worn dark earth coat (`COAT`) over black oxide; the only warm colour is on the ammunition. **Shroud and barrel:** two side plates with six raked windows between two folded caps, open air inside, so the fluted barrel and its spring are really seen; on a shot the whole barrel runs 4.2 cm back into it (`barrelBack`), the spring squashes, the bolt slams 8.8 cm along its window with its knob (`boltBack`), and after the last dart it stays back until the reload. **Clip:** an open steel frame hung off the left flank and leaning out 0.34 rad, so the stack fans at the player's eye: brass case, amber petals with an air scoop, black tungsten needle, at the size of a real 14.5 mm round. `stack()` draws exactly `mag` darts and moves them up one place a shot; the nine-dart clip is a second frame (`clipBig`). **Mods:** two- and three-wing arrowhead brakes (`brakeStd`, `brakeBig`), a flat-sided can with a cloth wrap, three wound copper stages whose ring lights run up the barrel with the dart (`coils`, glows `coil0..2`), drilled bipod legs that swing down as the brace comes on (`Anim.charge`), a red flat trigger and its timer (`triggerTwo`, `timer`), three sights in place of `scopeStd`, and a sleeve on every dart for each load (`LOADS`). **Reload** (1.45 s dry, 1.04 s with darts left): gate up, clip out along its lean, a full one up and home, gate down, and after a dry one the bolt let fly (`SABOT_EMPTY`, `SABOT_PARTIAL`; the sounds in `weapons/data.ts` are those marks less each file's own lead). Every hold of the left hand comes from behind and outside, so the arm never lies across the gun; no roll beyond what shows the flank. Shading: `bakeAo` as issued, `bakeModAo` a mod at a time. Tests: `models/sabot.test.ts`. Films: `tools/scripts/sabot-film.mjs`.

The Sabot's recoil since 2026-12-31 is harder: back 0.21, lift 0.014, pitch 0.062, omega 32, zeta 0.52, still straight back.

The Thresher (`models/thresher.ts`) and the Quiver (`models/quiver.ts`) are files of their own. The Thresher is grey polymer where the pump is walnut: an in-line stock, a carry handle with the sights, a slotted shroud, a ported brake and a steel drum on a latch (part `drum`), which tips out and drops on the reload and comes back with a slap, then the handle is racked. The drum's axle runs along the bore and its winding face, key and rivets face the shooter (2026-11-16: it faced left, a fix asked for by the owner); the reload hand `drumHold` takes it by the left of its rim, palm in, fingers forward round it. The Quiver is a bank of four carbon tubes between ceramic yokes with slotted grey side plates, a painter unit on the left flank and a folding fore grip. **More than one barrel:** a model gives each its own socket, `muzzle`, `muzzle1`..`muzzle5` (`rig.ts` `BARRELS`), and `Rig.muzzle(out, left, barrel)` answers the one asked for, or `muzzle` on a gun that has one. The Quiver's tubes empty in firing order, so tube `i` is drawn loaded while `i >= magSize - mag`; each shot kicks the block toward the side of the tube that fired. Its painter shows the marks: four lamps (glows `lamp0`..`lamp3`) lit by `a.charge`, which `Weapons` sets to marks over salvo size through `setCharge`, and a screen with the count and tube indicators (4 dots on box, 6 on Six-tube, `SWM` + count on Micro, `SAM` on SAM). It loads from the front: the block is presented, and each round (parts `round0`..`round3`, hand sockets `load0`..`load3` on their tails) comes up from the waist and is pushed into its tube at 0.24, 0.4, 0.56 and 0.72 of the reload, on the four `quiver_seat_*` cues.

**The Quiver's second batch** (17 mods, 2026-12-22) is `models/quiverParts2.ts`: ten warheads now have a nose and a left-flank module, and five parts (`ring`, `line`, `ram`, `scorch`, `kicker`) are built once a pod by `pod2`. The vents' sleeve runs back through the Ram or Sprint breech, so both fit at once. The Loader's assistant sits on `feedMount`, the right flank. The whole model is about 160k triangles, but only what is fitted is drawn: `quiver.test.ts` holds any full fit under 42,000. A lathe's outer face needs its points from +Z to -Z (the other way is the inside of a tube, and invisible from outside).

**The Quiver's first 16 mods on the gun** live in `models/quiver.ts`, `models/quiverSpec.ts` and `models/quiverParts.ts`.
The shop and first-person rig share the parts. The six-tube pod defaults to two triple banks and supports
`?six=twin|comb|ring`. The Micro cassette has six columns and four rows, drawn in six groups. The SAM has a
single carbon tube with pale armour, red locks, a flared nozzle and its own seeker. Its missile clears the mouth
before it turns during the lift. Each pod moves the deck hardware and sight to its own mounting points.

Cluster, Tandem, Delayed fuse and Flechette change the ordnance bay and tips. MIRV adds a rear separation collar.
Wide and Spotter dress the painter. Sprint adds a finned frame, Loiter raises an antenna and Top attack adds a
guidance fairing. The five Overcharge segments light as charge builds. Braid wraps the front in copper coils
and Air burst fits a proximity sensor. The model tests check all layouts against the 90,000 triangle budget,
including hidden parts, and check that all 24 Micro cells fit inside the bezel.

Key 8 is two files. **The Trommel** (`models/trommel.ts`, registered under the id `buzzsaw`) replaced the Buzzsaw's model: six barrels 3 cm across where the old ones were 1.7, on a circle 8 cm wide where the old one was 5, each with a 20 mm bore and a heavy collar at the muzzle, held in a plain steel muzzle ring where the red toothed disc was. The housing is half as wide again and taller, with a fatter motor in its flank, a thicker carry handle and a bigger can of 7.62 mm on a chute of wider links. Nothing on it is toothed or red. `spinMax` is 24 rad/s. Its clip hammers the whole gun about while rounds leave: six sines at rates that share no factor, on position and rotation, held for 0.09 s after a round and faded over 0.16, with the can swinging on its latch and the chute whipping; the recoil spring under it has three times the old travel on a slower spring (`omega` 58), so at 25 rounds a second the gun never comes home between two. The reload is the Buzzsaw's: can off, new can on, one throw of the feed lever. `models/buzzsaw.ts` is kept, and `?slot8=old` builds it in the Trommel's place. **The 12 mm rechamber** (mod `trommel12`, 2026-11-16, after the three-barrel .50 miniguns, the GAU-19 above all) is part `rechamber`: a 12.7x99 data plate on the left flank and, inside it, `barrels3`, which turns with the spin as `barrels` does. `ModLook.hides` takes the six-barrel cluster off while it is fitted (the rig's `dressMods` and the shop's `GunStage.show`). Three heavy barrels 5.2 cm across (a third again the first cut's, the owner's) on a circle 6.5 cm wide, two above and one below at rest with a flat on top as the GAU-19 sits, each with a fat breech, a brass witness ring and a crowned muzzle; a round rotor in the old bearing; a rounded-triangle barrel clamp 0.4 m out, riveted through each flat; and the GAU-19's flash hider (2026-11-16, after the owner saw a round shroud and then a pointed block): a hollow sleeve 10.5 cm deep, a rounded triangle with big corner radii about 7 mm clear of the barrels, a bright lip at its mouth, the muzzles 3.5 cm back inside on a bulkhead with three thin fins between them, and a thin amber line (glow `status`) across each flat near its back. Rounds leave from `muzzle3`, at the top right barrel's mouth.

**The Trommel's three new mods** (`models/trommel.ts`, `def.ts`, `rig.ts`, `rest.ts`, 2026-12-04; all four Trommel mods stack cleanly in first person and on the shop turntable, 61.4k tris / 23 draws total across all built-in parts):
- *Ammo backpack (`trommelPack`, part `packFeed` hiding `can` and `chute`, plus `studioOnly: 'packDrum'`):* An orthonormal twisted-ribbon metallic ammo belt with 24 windowed links and brass/copper rounds tucked inside twin curved guide rails sweeping underneath the motor housing from behind/below into the left feed port (`packFeed` in both first person and shop). `ModLook.studioOnly` shows the olive-drab rotary backpack drum and shoulder-frame harness (`packDrum`) beside the gun in the shop studio (`rest.ts` `dressModel`) while keeping it hidden in first person (`rig.ts` `dressMods`). Both `rig.ts` (`readAmmo`, setting `a.mods` before reading) and `rest.ts` (`drawRestScreen`) feed the gun's ammo readout from `reserve` when `trommelPack` is fitted.
- *Overdrive motor (`trommelMotor`, part `motorOverdrive` hiding `motorStd`, `spinScale: 1.28`):* Swaps the stock side motor housing for a larger ribbed gunmetal overdrive housing with 10 radial cooling fins, copper bus bars, bolted steel flange, rear vent shroud, and thin inset amber thermal strips along the ribs. `ModLook.spinScale` (`def.ts`, `rig.ts` `stepTimers`) speeds the visible barrel cluster rotation by 1.28× when fitted.
- *Spiderweb sight (`trommelSight`, part `spiderSight`, `sight: [0, 0.256, -0.34]`, `rear: [0, 0.256, 0.14]`, `relief: 0.30`):* Anti-aircraft cartwheel ring sight mounted on a chamfered twin-wing front stanchion above the barrel cluster (`y = 0.256`, `z = -0.34`): three concentric thin-wire lead rings (`R = 0.044, 0.029, 0.0155`), eight radial wire spokes, a central zero-deflection ring (`R = 0.0052`) with a crisp amber centre pip, and a slimmed rear peep ring (`z = 0.14`) with a knurled brass windage drum on the rear receiver deck. In ADS both the front pip and rear peep project straight onto screen centre `[720, 450]` at 1440×900; both hands stay locked on `gripR` and `gripL` (`carry` handle) with zero roll/yaw twist. Stills and motion contact sheets (`sheet-ads.png`, `sheet-spin.png`): `tools/out/trommel-mods/`.

**The Piledriver** (`models/piledriver.ts`, `models/piledriverMotion.ts`). The riveted receiver carries a fixed optic rail
and a narrow M1919A4-style sight leaf with a sliding peep and a single front blade. An optic hides both irons. Eight pierced jacket panels surround a fluted barrel.
The barrel extends 58 cm past the jacket and ends in a compact 58 mm wide brake with three recessed windows per side.
The crown socket follows all 22 mm of barrel recoil. The bolt travels 82 mm and the feed pawl indexes the belt on return.
The recoil spring pushes straight back 75 mm with 0.006 rad of pitch.

The olive boxes share a feed mouth. Nine individual links follow a curved path indexed by remaining rounds.
The extended box displays the next five case heads. The left hand opens the lid and gathers any remaining belt before
taking the can off its hanger. It seats the new box, pulls the leader over the tray, closes the cover, draws the handle
98 mm and lets it spring forward. The wrist follows the latch position independently of the lid angle.
The gun and can follow separate cubic paths. The old box sweeps back and out, the replacement comes up from ahead,
and the firing hand follows the lid down past contact. The belt bends link by link from the lip of the can.
The three-second contacts and the brake port positions live in `weapons/piledriver.ts`. The shop and ground models
use the same assembly at rest.

**The Deuce** (`models/deuce.ts`, key 2) is a side-by-side double: a blued boxlock with bronze-edged side plates and fences round each breech, two 3.3 cm barrels to 0.46 m on a monoblock with a bright flat rib between them and a bead, a walnut beavertail, and a lower-combed walnut stock (`walnut` in `shotgunParts.ts`). Two muzzle sockets, `muzzle` (right barrel) and `muzzle1` (left); `Weapons` asks for the loaded one, and for both on a right click. It breaks open on a hinge pin under the front of the action: the barrels are one part (`barrels`, pivot at the pin) that drops 0.6 rad, with the top lever (`lever`) thumbed over first. Inside the barrels' frame are the two chambered shells (`shell0`, `shell1`) and the one in the hand (`shellIn`), so a shell lands in its chamber however far the barrels hang. Reload: lever and drop by 0.15, the ejectors throw both empties up and back over 0.16 to 0.26, a shell from the belt into the right chamber at 0.42 and the left at 0.58 on the two `reload_shell_in` cues, the stock lifted to shut it at 0.68 to 0.76 and a thud on `revolver_close`. Both barrels at once (`a.strength` over 1.5) adds a rock of the whole gun to the spring's kick. A hand-held shell's path is written in the hanging barrels' frame, so "down" there is down and back in the view: the first cut brought the shell and the left forearm into the camera. *Its mods* (2026-11-16): the quad barrels are part `quad` inside `barrels` (the upper pair on its own monoblock, a dark core and bright side ribs where the rows meet, the rib and bead moved up, a band round all four, chambered `shell2` and `shell3`), with `quadTop` on the action (a standing breech as tall as the upper pair, rounded over the shoulders, fenced, and a fairing down to the wrist, carrying its own lever `leverQ`) shown beside it through `ModLook.also`; the plain gun's tang, safety and lever are part `top`, hidden while the quad is fitted (`hides`). The speed loader shows as a leather cuff with two pairs of shells in webbing on the left (`carrier`); in the reload the hand brings one clip (`clipIn`, hand socket `clipHold`, its shells `clipShells`) onto a pair of chambers, both shells go home together and the bare plate pulls away. The clip times itself in seconds from `BREAK` in `weapons/data.ts`, the same numbers as the row's reload and cues: open by 0.39 s, a hand in every 0.24 s, closing from 0.15 s after the last. Upper pair firing sockets `muzzle2` and `muzzle3`.

**The Ultramag** (key 6; rebuilt 2026-12-30 from side photographs of the Czech long-range pistol it is based on: the owner found it low-poly and its animations janky). The stations, the sight line and the hand sockets are the old ones, so every mod and both pistol executions fit; the dust cover is 6 mm deeper. Files: `models/ultramag.ts` (build, shading, clip, definition), `ultramagParts.ts` (stations, finishes, `frameRing`, `flute`), `ultramagFrame.ts` (frame, guard, grip, levers, hammer, trigger), `ultramagSlide.ts` (both slides, barrels), `ultramagMag.ts`, `ultramagMuzzle.ts` (can, stock compensator, laser), `ultramagHyper.ts` (the Twin Tail). Authored a tenth large and scaled by `S` = 0.9.

- *The frame* is one loft from muzzle to beavertail. `flute()` is how deep the channel down each flank is at (z, y), `scallop()` how far the flank is thumbed out over the trigger. The guard is a `sweep` that leaves the belly wide and runs into the front strap, with a spur at its foot. The counterweight rod (`weight`) rides in the flute; the red line behind it (glow `accent`) is nearly dark at rest and lit by the shot.
- *The grip:* `gripAt(t, a, out)` is any point of it (`t` down it, `a` round it, `out` off its skin; past `t` = 1 the lines run straight on for base pads, the extended magazine and the magwell). Oxblood panels wrap to the back strap, a flat-shaded lozenge on every crossing of the chequering, spaced by length round the grip (`around`), or they stretch.
- *The slide:* a matt core with polished flats let on to the flanks (1.2 mm proud), grooves milled between them, a rolled nose, a swept hump behind the port (it is low there so the eye sees the next round), a long extractor on the right, a black ladder plate on the tail.
- *Finishes:* `Kind.satin` for every metal face. The kit's plain and `worn` metals read as leather or cracked plaster on faces this big and this close. `wear` 0 throughout.
- *Shading* is `bakeModAo` in passes. The kit's one bake counted the hidden mods too and turned the bare frame black.
- *The shot:* back by 36 ms, hangs to 125 (the next round climbs), then the spring takes it home faster and faster and it stops dead at 215 with a small dip of the muzzle. The hammer drops and is ridden back. The kick has a round top (`(1 + x)e^-x`), not a spike.
- *Reloads:* `EMPTY` and `TACTICAL` in `ultramag.ts` are the beats, as shares of the reload, tied to the owner's recordings. The gun comes up high and toward the middle so the well is on the screen (`presentWell`; it used to happen under the bottom edge), the old magazine falls free, the new one swings in from the belt with its rounds showing and is driven home (`swapMagazine`). From empty the left hand goes back to its grip and its thumb trips the slide stop (`slideReleaseHold` is a `pistolSupport`, a little high).

About 51,000 triangles as issued. Stills: `gun-views.mjs`; films: `tools/clip.mjs`.

**The Ultramag's mods on the gun** (`models/ultramag.ts`; the numbers are in docs/notes/weapons.md). Each is a part of the model,
hidden until its mod is fitted (`ViewDef.mods`), and the shop's studio and a dropped gun show the same parts (`rest.ts`
`dressModel`).

- *Lightened slide* (`ultramagSlide`: parts `slideLight` and `barrelLight` in place of `slideStd` and `barrelStd`): a darker
  slide milled through, four raked windows down each flank and three across the top, over a gold fluted barrel and a stainless
  guide rod; a fibre front sight; a red bar under the windows. It runs back and home in 0.56 of the stock time.
- *Hair trigger* (`ultramagTrigger`: `triggerRace` in place of `triggerStd`): a flat red blade with three holes through it and
  a steel face, and a shorter, lighter pull (`pullTrigger`).
- *Hyper Mag Rebarrel* (`ultramagHyper`: `hyperShroud` and `slideHyper` in place of `slideStd` and `barrelStd`). **The Twin
  Tail** (2026-12-02), built from the concept the owner picked (AB·3: the Delta slide on the Underbite front; "it just looks
  gnarly"). Brushed stainless slabs with dark inlaid plates, sights and barrel, and nothing on it round but the bore.
  - *The block* (`hyperShroud`, fixed): three stacked slabs, each shorter than the one under it. A **jaw** 59 mm wide (the
    stock slide is 35) wraps the whole frame and runs on 25 mm past the muzzle, an underbite; a window cut right through each
    flank shows the frame's flute, its counterweight rod and its red line. On it the **middle slab**, 54 mm wide: its front
    face is the muzzle (35 mm past the stock one) with the barrel's end standing out of it as eight dark flats, two raked
    ports and a dark name plate (HYPER MAG) let into each flank, and a thin line of light under the plate. On that the **rib**,
    23 mm wide, slotted seven times each side, split down the middle by the sighting trench, the front sight's dark blade
    standing in the trench. Side on the block is 116 mm tall where the stock upper is 38.
  - *The slide* (`slideHyper`): upright flanks to a shoulder, then a roof that slopes in to twin crests with a V trench between
    them, the same trench as the rib's, so one channel runs from the hammer to the front sight. A ring round the barrel's hood
    at its front; the port behind it, the whole roof cut away down to a rail each side, the dark hood and a brass band showing
    in it; four raked cuts in each roof slope. At the back the crests climb 11 mm into two raked **fins**, the trench squares
    off into a channel between them, and the rear sight (a dark block, an ear each side of a square notch) sits down in the
    channel, so the eye looks along the trench. The back is one raked face, top forward, with a wing swept forward each side
    and a dark plate over the firing pin. Where the roof slope meets the block it fades out as a facet on the slab and one on
    the rib. It travels 1.18 of the stock stroke on a cycle 1.28 as long and locks back clear of the hood, which stays.
  - *Light* is thin inset lines only (glow `hyper`): one up each fin's trailing edge, one along the trench's floor, one low on
    each flank of the slide, one under each name plate, one on the hood. A dim ember at rest (0.9 of the glow's 1.2) and flared by the shot. The three sight
    bars are the gun's orange (glows `sight` and `hyperRear`), dark under a fitted reflex sight.
  - *Finishes:* `HYPER_STEEL` (brushed stainless, a bright silver against the stock slide's grey nitride), `HYPER_DARK`
    (sights, barrel, hood, cradle) and `HYPER_PLATE`, the same gunmetal a shade paler (the inlaid plates). The stainless is the kit's `Kind.satin`, added for it: brushed along the barrel with next
    to none of the cast pitting and scratches the other finishes carry, which on a bright flat face read as plaster.
  - **Its surfaces were redone 2026-12-30** ("pimp out the Hyper Mag upgrade as well"); the silhouette above is untouched. The
    jaw is a black core with steel plates bolted over it, a dark channel between each and the next, a bevelled frame round the
    window and a solid nose with a barred grille in its face. Bolts on every plate. Every chamfer is `HYPER_EDGE`, a shade
    brighter than the faces (`Solid.build` takes the edges' finish as its last argument); brighter than that it looked drawn on.
    The steel is darker than it was (`HYPER_STEEL`), because the old silver went chalky in daylight.
  - *Heat* (glow `vent`): the floors of the rib's slots, the slab's raked ports, the slide's four cuts, the jaw's grille, the
    compensator's chambers and a well behind each name plate are black at rest, go orange with the shot and cool in half a
    second; held fire keeps them lit. A louvred **shutter** hinged over each well (`flapR`, `flapL`) is kicked open by the shot
    and falls shut by 0.33 s.
  - The raked back the player aims over holds a matt black tray with the firing pin's stop and a ladder of ribs: bare, it flared
    white under the sights.
  - The kick is straight up and back: no roll, no twist. The frame, grip, trigger, hammer and both hand sockets are the stock gun's.
- *Its compensator* (`compHyper` in place of `compStd`, both inside `comp` on the one barrel stub: shown when the Hyper Mag and
  `ultramagComp` are both fitted). The block's stacked slabs carried on. An upper block the middle slab's section (55 mm wide,
  65 mm long) bolts to the slab's face and sits on the jaw's step: three walls round the bore and two chambers between them,
  each open through the top (23 mm wide) and through both flanks (15 mm tall), the rear chamber 23 mm long and the front
  one 18, joined only by a floor and a rail along each top corner, a thin line of light on each sill. Under it a chin the jaw's width hangs in front of the jaw's nose and
  sticks out 7 mm past the upper block, two raked slots cut through it. The whole is the stock one's length, so the one muzzle
  socket (`muzzleComp`) is at both faces. The fire leaves through the ports (`hypercomp`).
- *The rest on the Twin Tail.* The **suppressor** is the stock one, untouched: it butts against the jaw's nose (a millimetre
  off it), and a barrel stub of its own (`canHyper`, inside `can`, shown with the Hyper Mag) runs back over the jaw's step to
  the muzzle face. Its top is under the sight line. The **reflex sight** moves 34 mm forward and 6 mm up on to a dark cradle
  (`rmrHyper`, inside `rmr`, shown with the Hyper Mag) that sits across both crests just ahead of the fins, an ear clamped
  down each roof slope, the trench running on under it as a tunnel. The dot is 3 mm over the fins' tips; aimed, the fins
  stand either side of the sight's body and the rear sight's ears fall under the window's bottom edge, so the glass is clear.
  The **laser** hangs under the jaw (7 mm lower than on the stock gun), its beam's socket on its own part so the beam goes
  with it. The **light** clamps to the jaw's left flank under the window. `ultramag.test.ts` holds each of these.

What the Twin Tail is built from and what a later change has to keep, in `models/ultramagHyper.ts` and `models/ultramagParts.ts` unless said (authored
metres; the built gun is `S` = 0.9 of them):

- *Faceted solids* (`kit/solid.ts`, new with this build). A prism cannot make a crest that climbs into a fin or a roof that
  fades into a block, so the slide, the middle slab and the rib are each a `Solid`: a closed shell of flat faces given as
  loops of points (`face`, with a rough outward direction that sets the winding; `both()` in `ultramagHyper.ts` adds a face and
  its mirror image), welded where points fall together. `build(m, finish, chamfer)` moves every edge between two faces more
  than 3 degrees apart in by `chamfer` (`HC`, 0.8 mm) and lays a flat strip along it and a small flat at each corner: hard
  chamfers, never arcs. A face may carry `Pocket`s: flat-floored cuts with a chamfered rim and a floor in another finish or
  a glow, which is how the raked cuts, the ports, the slots, the inlaid plates and every line of light are made. Every edge
  of a face must be matched by the same edge of its neighbour (a corner that lies along a neighbour's edge has to be a
  corner of that neighbour too), or the strips leave a gap. `Mesher.tris` is the flat triangles it emits; `cut()` is the
  matching outline helper for prisms, each corner cut back the same distance along both its edges. The Twin Tail is written
  in millimetres wherever a shape is a list of corners (`P`, `O`).
- *Its sizes:* `HYPER_MUZZLE` -0.374 (the middle slab's face; the stock `MUZZLE` is -0.335), `HYPER_NOSE` -0.402 (the jaw's),
  `HYPER_SEAM` -0.084 (where the slide starts), `HW` 0.03 and `JAW_W` 0.033 (half widths), `JAW_TOP` 0.019, `JAW_BOT` -0.042,
  `MID_TOP` 0.058, `SHOULDER` 0.034, `CREST` 0.078 at `CREST_X` 0.01, `TRENCH` 0.069, `FIN` 0.09. The slide's back face is
  at 0.106 at its foot, as the stock slide's is, so the hammer is where it was.
- *The muzzle point:* socket `muzzleHyper` at `[0, BORE, HYPER_MUZZLE - 0.004]`. `BORE` (0.0475) is also the chamber's and the
  feed's height, so the bore stays there unless the cycle is redone. The port is 28 mm further forward than the stock one,
  so at rest the round's seat is under the roof; with the slide back the port is over the magazine and the round shows.
- *The compensator's anchor:* part `comp`, pivot `[0, BORE, MUZZLE]`, moved forward by `(HYPER_MUZZLE - MUZZLE) * S` while the
  Hyper Mag is fitted (`alsoMoves`). Its two bodies are `compStd` and `compHyper` (`hyperCompBody()`, y from the frame, z
  from the muzzle face); the Hyper Mag's look hides the one and shows the other. The one socket `muzzleComp` is `COMP_LEN`
  (0.08) ahead of the face: a body of another length needs its own socket and `muzzle` entry. Where its fire leaves is
  `HYPER_FLASH.jet` in `src/fx/recipes/muzzle.ts` (`back`, `half`, `deck`, in built metres from the muzzle point): move those
  with the ports. `ultramag.test.ts` checks them against the body.
- *The suppressor's mount:* part `can`, the same pivot, moved to `HYPER_CAN_GAP` (4.5 mm) behind the jaw's nose, which puts
  its rear collar's flat face a millimetre ahead of the nose. Only its stub and shoulder stand over the jaw's step.
- *The optic's mount, and a sight that moves with its part.* Part `rmr` is built on `slide` at `[0, SY1, RMR_Z]` and its look
  gives a fixed `sight` there. The Hyper Mag moves the part (`alsoMoves`) to `HYPER_RMR_Y`, `HYPER_RMR_Z`, and the rig now
  moves a fitted sight's aim point with its part: `movedSight()` in `def.ts` adds up every fitted mod's `moves` and
  `alsoMoves` on the sight's part, and `rig.ts` `composeGun` aims by that (kept beside the cached look). So any mod can
  raise or shift another mod's optic and the eye still comes up behind the dot. `openReflex` takes `extra`, built inside
  the sight's part, for a mount another mod shows (the cradle). The irons are the Hyper Mag's own `sight`, `rear` and
  `relief`: the bars are on `HYPER_SIGHT_Y` 0.0835, 11 mm over the stock line.
- *The rail mods:* the laser `lam` moves down by `(JAW_BOT - YB) * S`; the light moves out by `(JAW_W - FW) * S` and down 16 mm.
- *The frame is the stock gun's and is not swapped:* frame, trigger guard, grip, hammer and trigger are built straight into
  the root or their moving part. The jaw is cut back under the slide stop so the lever shows.
- *The tests that hold this look:* in `ultramag.test.ts`, "swaps the upper", "raises two fins" (the fins, the open sight
  line down the trench, the four cuts), "wears its own compensator", "cuts the Twin Tail's window, bore, ports and slots"
  (positions written out), "seats the compensator ... and the suppressor", and "carries the reflex sight on the Twin Tail"
  (the dot where the rig aims, the window clear, the fins outside it); the budget is 58 draws and 125,000 triangles with every mod's parts, 52,000 as issued.

Stills and close-ups: `tools/scripts/ultramag-hyper-shots.mjs` (first person at the hip and aimed, the close cameras round
the upper and the tail, the slide locked back, and the shop's studio from the side, from behind and three-quarter, for the
Hyper Mag alone and with each fit).

**The Autoraffica** (`models/autoraffica.ts`, key 6; slimmed and its sights redone 2026-11-16, then rebuilt the same day at the owner's word as the film cop's machine pistol in our own design) is a burst-fire service pistol behind a casket shroud, 42 cm long. Behind, in bright brushed steel over a black frame: the service pistol's open-top slide (`slide`, 2.4 cm wide) with a full-height tail, raked serrations and a safety lever each side, cut down ahead of the tail to two thin walls either side of the barrel; an exposed round spur hammer with a hole through it; a beavertail swept up from the frame; the grip with a straight raked front strap, a back strap curving into the beavertail and tall rounded panels; a trigger guard hooked at the front; the burst pistol's foregrip folded forward under the shroud's heel on its hinge; slide stop, takedown lever and a fire selector with a red dot; a long magazine. In front, the shroud (`can()`), 3.4 cm wide, its top flush with the slide's: a squared upper band round the barrel with three big ports near the nose and three slanted slots behind them, all cut through so the barrel shows in each; under it a deep wedge, 2.5 cm wide, hanging 6.7 cm below the barrel line at its heel just ahead of the guard and tapering to its nose (the whole shroud 8 cm deep at the heel, 4.5 cm at the nose), its heel swept up and back clear of the guard; six full-width fins down the wedge's sides, each running from the heel out along the keel's slope, so they step back as they go down; a chamfered keel; a stepped nose, the band standing 1.4 cm proud of the wedge with a squared muzzle block on it; three vents across the top; a red sensor eye (glow `eye`) low on the wedge's nose; a thin cyan line inset along the band's foot (glow `accent`); the count (`screen` `count`) on the band's left, the AUTORAFFICA stencil set between two fins. Steel `SILVER` for the band, fins, keel and slide, `SILVER_DARK` for the wedge's core between the fins, black for the frame. **The extended magazine** (`autorafficaMag`, part `magExt`, shown while fitted, here and on the shop's turntable): a sleeve 5.6 cm on below the floorplate with witness holes, a cyan line and a heavier pad. **Sights:** raised on the shroud as the film gun's are: a three-dot notch and post on a sight line (`SIGHT_Y` 0.066) 1.75 cm over the shroud's top and 1.85 cm over the slide's: an enlarged rear block across the slide's tail (2.3 cm wide, its sides drawn in, cycling with the slide) with its top on the line, a 4.4 mm notch 4.5 mm deep and a green dot either side; a thin blued post 3.2 mm wide on a tall ramp off the band's nose, its top on the line, a green dot under it. `sight` and `rear` both sit at `SIGHT_Y`, so aimed the gun is level, the post stands in the notch flush with the block and the dots line up; the point of aim is the post's top, at the screen's centre. `relief` 0.62. The slide runs 3 cm: back in 12 ms, home by 40, inside the 50 ms between the rounds of a burst; it locks open on an empty magazine until 0.82 of the reload. The left hand is `model.pistolSupport` (2a34244). Smart aim: the rig's `readSmart` eases `weapons.smartAim` into `Anim.smart`, `lock`, `lockYaw`, `lockPitch`, held at 0 while aimed down the sights; the clip cants the gun 0.07 rad while on and 0.23 while locked, turns it by the head's bearing and lights the eye. Stills: `tools/out/autoraffica/`, `tools/out/autoraffica2/`, `tools/out/autoraffica3/`.

- Origin at the top of the grip, `-Z` forward, `+Y` up. Sockets `muzzle` and `eject`, and hand sockets from `model.hand(name, contact, side, fingers, part?)`. `contact` is where the palm presses, **relative to `part` when one is given**. That is the easiest mistake here. It left the SMG's rack hand floating near the camera.
- `animate(a)` runs every frame after `resetParts()`, so it writes offsets with `+=` and adds to `a.gunP` and `a.gunR`. Hands take `a.left.to(socket, weight)` in sequence, later wins.
- Keep the hand off anything that swings past the camera. Riding the Mule's cover or the Buzzsaw's crank through a full turn dragged the whole arm across the eye. Hands crack a latch and let go.

## How things work

### Hand frames and contact

The procedural glove's palm faces **-Y**, its armoured back is **+Y**, and its fingers run along **-Z**. **+X is the right hand's pinky side but the left hand's thumb side.** The mesh and finger rotations mirror across X; sockets are proper rotations, never reflected scene nodes. Positive thumb opposition turns into the palm, negative thumb flex spreads the thumb away from the index finger, and positive finger spread yaws a finger toward the little finger, on either hand.

`model.hand(name, contact, side, fingers)` takes the hand's +X. `model.grasp(name, contact, palm, fingers)` takes the way the palm faces instead, which is easier to get right: +X is `palm x fingers` for either hand. A grip is three things that have to agree, and the first two rounds of hand fixes each got one of them wrong:

- **The hand's frame on the gun**, the socket. Point the fingers where a real hand's knuckles point, not straight across the gun: the wrist has to follow them.
- **The finger pose**, `poses.ts`. Fingers curl in the plane of the fingers and the palm normal, so a hand set diagonally to a handguard curls diagonally through it unless the spread yaws the fingers round it.
- **The forearm**, the arm solve. See *Wrist relief* below.

**Handguards** (`model.support(name, undersideContact, part?)`, `HANDS.support`): the palm under the guard, 4 mm left of and below the middle of its underside, facing up and 15 degrees right; the fingers leave 60 degrees off the bore toward the right, yaw further round (spread 0.45 on the index to 0.15 on the little finger), and curl up the far side with their tips over the top; the thumb lies forward along the near side at half height. The frame and curls came out of a grid search against a 4 cm by 4.5 cm box, scoring joints inside it and tips away from it; the index finger went through the guard's lower corner in every hand-set version. The SMG, Gimlet (and `glHold`), Harrow, pump, Thresher, Deuce, Awl, Sabot, Kiln and Stakegun use it; the pump and Deuce keep their moving-part parents. 7ee1b83 had the fingers straight across the gun and the palm straight up, which with the forearm coming up from below bent the wrist back 67 degrees and 55 sideways: a waiter's tray with the gun on it.

**The pump's choke and the Judge's mods** (2026-11-16). The pump's choke (`shotgunChoke`) is part `choke`: a tapered steel tube where the breaching choke was (part `breacher`, hidden while it is fitted), a knurled collar, a bronze ring and a bore that steps down inside the crown; the flash leaves `muzzleChoke`, 5.4 cm further out. The Judge's extended hammer (`judgeHammer`) is `spurLong` in place of `spur`, both inside `hammer`, so it cocks and falls as before: the spur run back and up into a wide checkered pad. Its comfort grip (`judgeGrip`) is `gripComfort` in place of `gripStd`: black rubber with three finger grooves and ribs, a palm swell, a base 1.2 cm lower, stippled panels and a stainless cap. It is 3 mm wider than the walnut, so the hand sockets stay where they were.

**The Kiln's mods on the gun** (`models/kiln.ts`, shown both in first person and on the shop turntable via `dressModel`). The stock bell nozzle and pilot spur live in part `stockNozzle`; both under-barrel tanks and their copper feed pipe live in `tankRig` (with `tank` nested inside so the stock reload keeps animating the main cylinder).

- *High-pressure nozzle* (`kilnNozzle`, part `hpNozzle`, hides `stockNozzle`, muzzle socket `muzzleHp`, moves `pilot` forward 12 cm): an extended converging Venturi accelerator lance with a brass hex lock nut, three radial cooling fins, a brass collar, a left-side copper bypass line and an extended pilot spur.
- *Gel thickener* (`kilnGel`, part `gelMixer`): an upper-left clear glass sight-chamber filled with dark-amber gel behind steel cage rods, brass end caps, thin inset `gelGlow` lines, a brass dosing turret and twin copper mixer feed pipes into the manifold; fits with both the stock tanks and the backpack hose.
- *Thermite additive* (`kilnThermite`, part `thermiteFeed`): an octagonal brushed-steel powder hopper on the upper-left breech with a hazard-yellow collar, bolted lid, armored auger feed tube along the shroud, thin inset white-gold `thermiteGlow` line and forward magnesium arc igniter electrodes.
- *Backpack tank* (`kilnTank`, part `packHose`, hides `tankRig`): replaces both under-barrel tanks with a machined left-saddle quick-disconnect manifold, right blanking cap, and a ribbed rubber umbilical hose + parallel copper equalizer line with brass crimp ferrules sweeping back off the gun toward the player's pack; the pressure gauge needle pegs high in `clip()`.

**Pistols** (`model.pistolSupport(name, contact, part?)`, `HANDS.pistolSupport`): a thumbs-forward two-handed grip. `contact` is the middle of the left palm, about 1 cm out from the left grip panel at the firing hand's height (the Judge and Rivet use `[-0.03, -0.07, 0.062]`, the wider Ultramag `[-0.034, -0.072, 0.07]`, the Autoraffica `[-0.031, -0.072, 0.062]`). The palm faces right onto the panel and the firing hand's fingers, the fingers go forward and down at 27 degrees and wrap the firing hand's fingers under the trigger guard, the thumb lies straight forward along the frame under the slide. The old pistol socket was a teacup: palm up under the butt, fingers across under the grip, wrist bent 66 degrees back. The firing hand keeps `gripR` and `HANDS.grip` on every gun.

**Vertical fore grips** (`model.foregrip(name, nearSideContact, part?)`, `HANDS.foregrip`): thumb up (+Y in gun space), fingers forward (-Z), palm into the grip (+X). The Autocannon, Trommel, original Buzzsaw, Piledriver, rockets, Quiver and Lance share it.

**Ground kick chain.** The axe kick in `kicks/ground.ts` raises the extended right leg and drops the back
of the heel. The motion checks measure extension at the top, heel drop, angle at impact and follow-through.
The spinning back kick in `kicks/drive.ts` enters from the right and chambers left of the crosshair with
the knee tucked inside the heel. The heel draws back 15 cm and rises 7 cm as the spin slows. The boot turns with
the shin as the leg opens and folds back up.
The camera eases 30° past a full left spin at the end of the chamber, then snaps right over the
50 ms extension. The return is fastest two thirds of the way through the stroke and settles at
impact, with the ankle 1.57 m in front of the camera.

**Fists** (`models/fists.ts`) use two moving wrist sockets. Every tap throws a left jab.
The lead wrist rests 16.6 cm left of centre and the rear wrist 15.1 cm right.
A jab leaves guard directly. Held punches draw the striking wrist back while the opposite glove
reaches 8.2 cm beyond guard. On release the striking shoulder reaches full lift halfway to contact.
The wrist accelerates through the last half as the free forearm rolls in to cover the cheek.
On a miss the glove keeps its incoming speed and direction through the damage frame. A body hit
folds the elbow over 28 ms. On a charged hit the glove gives 10.4 cm before the shoulder
drives it back into the target. Plate and wall hits stop
the turn where contact occurred.

The shoulder draws back first, then the forearm folds and the wrist arcs home. The wrist starts
returning 12% of the way from impact to clip end on a jab, 21% on hooks, 30% on the cross, 27% on the
uppercut and 32% on the overhand to finish its downward cut. The return eases all the way to clip end.
Depth weighting
keeps the glove's projected travel smooth as it gets closer to the camera. The free glove holds
cover a little longer and settles just before the striking hand. These movements use only the
wrist sockets and sleeve anchors.

`HandCtl.shoulderLift` raises the sleeve anchor in metres. `alignForearm` blends the elbow onto the
knuckle line using `Arm.solve`'s forearm direction. The hook brings the elbow level with the glove,
the overhand comes down from above and the uppercut drives up from below. Each new action starts from
the visible wrist and arm settings, including a short load released into a jab or a punch interrupted by guard.
A block recoils over the held guard.

**The sword**: both palms press the same side of the hilt and both thumbs point at the blade, so the two hands wrap it in opposite senses; the left socket had been the right one mirrored across the hilt, palms on opposite sides, which put the left forearm on the right of the hand.

**Wrist relief** (`Arm.solve`, `WRIST_RELIEF`, `MIN_RISE`). The shoulders sit far below the view (see *Arms*), so the plain two-bone solve brings each forearm up nearly vertical into a hand that points forward, and every grip bent its wrist 50 to 70 degrees whatever the socket said. After the solve the forearm is turned 60% of the way onto the hand's own line, unless the hand points back down the arm, and never so far that the forearm stops rising into the wrist (the elbow would come up and the sleeve cross the view). The rig gives the full relief only while the hand holds its own grip socket: `Rig.resolveHand` measures how much of the hand's target is its grip (`held`) against a clip's reach for a magazine or a lever, and the off-hand device and the move layer take it away. Reloads, devices, the sonar tap and wall hands solve exactly as before. At rest the wrists now bend 10 to 35 degrees where they bent 50 to 70.

Measure a grip with `tools/scripts/hands-grips.mjs`: per gun the hip and ADS views, close-ups of both hands, and each wrist's bend (`ext`, back of the hand toward the forearm; `dev`, toward the hand's +X) in the report. A relaxed grip is within about 25 degrees each way; past 40 it reads as broken from any side camera.

The sonar tap uses that same left-hand convention: its +X thumb side points screen-left, -Y palm toward the face, and -Z fingers up toward the visor. The thumb rests outward to the left instead of folding across the palm. Its timing, finger contact and device-interruption rules are unchanged.

Third-person hands use a different bind frame: fingers continue the elbow-to-wrist direction and the thumb is forward (+Z in character space), as baked by `tools/bake/parts/body.ts`. `Limb.setHand` transfers the twist component around the forearm axis to the forearm before setting the hand's remaining swing, without changing the wrist target or held-object orientation. This is used by the menu cigar pose and the gameplay animator's gun/shield hands; `setEnd` remains unchanged for feet. The helicopter also had backward scene-specific hand rotations: the cigar's rest/lip roll hints and the right thigh-rest pitch now keep the fingers aligned with the forearm. No character rebake, bone-axis changes or implant attachment changes are required.

**Arms.** Shoulders are deliberately far under the frustum and out to the sides (`SHOULDER_R`, `SHOULDER_L`), not where a body would have them. The arms are shorter than most poses ask for, and a true shoulder slides the limb up past the eye as a huge sleeve. The IK also had a scratch-vector bug where the shoulder was overwritten by the hand's up vector. That was the source of the fat stump in early shots.

**The body layer.** `ctx.player.moveAnim` (`MovePose`, from `src/player/moveAnim.ts`, described in docs/notes/player.md) says what a move does to the weapon, the left hand and the legs. The rig only applies it, so it works for any weapon and no model file knows about it:

- `composeGun` adds `gun*` after the pose layers, and `composeLeftGun` adds it mirrored. Both scale it by `moveCalm`, which drops to 0.2 (`MOVE_CALM`) while the gun fires, reloads, swings or draws, so a shot never leaves a dipped gun. That has to hold for the first shot of a burst too, and the weapon system reads `muzzle()` before it calls `fire()`. So `fire()` sets `moveCalm` to 0.2 at once instead of easing to it, and `muzzle()` goes through `settleMuzzle`, which answers from where that puts the gun: it takes the socket back into the gun's frame and rebuilds the gun's transform with the move's share removed, from the rotation `composeGun` saved in `gunRot`. Measured live half way up a climb with the shotgun: the muzzle the shot was given is 2 cm from its place at rest, where it was 20 cm low.
- `solveArms` blends the left wrist to `hand*` by `handW`, last, after the off-hand. `handFree` holds the hand on the weapon through a reload, a swing, akimbo and a draw. Fingers blend to `HANDS.open`. When `handSide` is +1 the same channels drive the right arm instead, mirrored (x, yaw and roll negated), and the right hand is the only time it leaves the weapon.
- **The hand-off** (`swap`, for a wall on the right). `composeGun` mirrors the gun's pose across the middle of the view by `m = 1 - 2 * swap`: after the bob, run, sprint and slide layers it multiplies x, yaw and roll by `m`, and the body layer, the clip's own motion, the draw roll and the scope's centring are added with `m` too. The look-lag, body-inertia and recoil springs are not, because they answer the body and not the hand. On the way across the gun dips under the view (`sin(pi * swap)`: 3 cm down, 2 cm back, 0.18 rad of muzzle drop). The model is never reflected, so the eye sees its other side: on the autocannon the clip and the bare right flank face the camera, the sight on the far side. `settleMuzzle` takes `m` as the gun's side, so the first shot of a burst mid-hand-off leaves from the gun as drawn.
- **The left-hand grip is the right hand's, mirrored** (`mirrorGrip`): the right wrist's resolved target, clip steps and all, is taken into the gun's frame, reflected across its centre plane (position x negated, quaternion y and z negated, which with the left arm being a reflection of the right is the right hand's grip in mirror), and put back. The left hand blends onto it by `smoothstep(0.15, 0.6, swap)`, its fingers to the right hand's pose and its trigger finger with them. A one-handed weapon has no left hand to start from, so it comes up from the `pouchL` anchor. `LEFT_GRIP` in `rig.ts` is the per-weapon nudge for a weapon where the mirror lands badly; it is empty, since all twenty looked right on a wall run.
- **`swapFree`** takes the gun back to the right hand for a reload, a swing (fast, rate 40), a draw, akimbo, or the off-hand holding anything. So a melee blow on a right-side wall run is always struck from the right hand: the blade comes back across in the wind-up and goes over again after. Firing never takes it back.
- `Legs.update` draws the legs while `legsW` is up. They are written in the body's frame and turn against the look's pitch, so level eyes see boot tips in a slide and looking down shows the legs. They rise from under the view; there is no fade.
- A stand-in player answers every read with a proxy, so the rig takes the layer only when `handW` is a number.

**Light on the gun.** The baked light is too wide for something that fills a quarter of the screen. It runs from near black in the scrapyard to a trapped glare in the sump. Three things hold it together, all in `rig.ts` and `kit/materials.ts`:

- `LIGHT_BAND` squeezes indirect light: soft ceiling, plus a floor that keeps the local hue, so the gun goes dim orange in the foundry instead of black.
- The view moon was never shadowed, because view meshes do not receive shadows. It lit the gun at full strength in sealed corridors. `updateMoon` casts one ray toward the moon every 50 ms from four points around the eye and scales the moon by the result. Per-pixel PCF would cost far more and shows nothing on a rigid gun.
- `fill`, one directional light fixed to the view. It stays on in moonlight, because the moon is often in front of the player, lighting faces nobody can see.

**Muzzle flash light.** Inverse-square from a few centimetres burnt the gun to flat colour. `POINT_LIMITED` is a copy of three's `lights_pars_begin` with a soft limit on each point light before it meets the surface. Limiting after the surface would flatten albedo. That was half of the blown-out Hellfire shot. The other half was the heat ramp.

**Perk looks.** Emission lives in thin veins, in patches, on hard surfaces only, plus broken edge lines. Everything between keeps its albedo and wear. Do not widen `vmVein` or drop `vmVeinMask`: at full coverage the gun turns into marble. Sustained-fire heat is squared so one shot leaves a barrel dark.

**Sword.** Timings are the first game's. No cut is keyed by hand: each one is an arc in a cutting plane, swung from a
pivot, worked out by the cut solver (`models/swordCut.ts`), because two keyed versions in a row turned the sword about
hands that stood still ("twisting his wrists from the middle") and let the flat lead.

- **The solver.** A cut is `{ pivot, lever, sweep, from, to, reach, wrist }`: the hilt is `pivot + reach * lever(angle)`,
  so the hands ride the arc and cross the screen; the blade is the lever turned on by the wrists, in the plane; the edge
  is `normal x blade`. The only rotation is about the plane's normal: the blade cannot leave its plane or turn about its
  own length inside a cut, and the flat can never lead. One number, the lever's angle (0 as the blow lands), gives the
  whole pose (`cutPose`); `leverPose` takes the wrist's angle as well.
- **Cutting planes go out through the target** (`cutThrough`, 2026-12-05; the first build tipped each plane 47 degrees
  toward the camera, which showed the blade's flat but stood it up and wiped it across the screen with its edge to the
  side: "how are you going to cut anyone like that?"). A plane now holds the side the cut comes from and the line from
  beside the eye (`off`, 0.22 to 0.24 m) to the point on the line of sight where the target is cut (`aim`, 1.25 to
  1.65 m). A cut is authored by what is seen: the hilt's place and the blade's direction wound up, as the blow lands and
  at the end (`hilt`, `blade`, in the plane). `blade` is degrees from the line to the target toward the wind-up side:
  above 0 the blade has yet to pass the target and its edge faces into the scene (by the sine of the angle).
- **Why 0.23 m off the eye.** A plane through the eye is seen exactly edge on: the cut is one line through the crosshair
  and the blade a needle seen from its back. At 0.23 m the cut is seen about 14 degrees from one side, the blade shows a
  quarter of its flat and its back, and it passes 7 to 13 % of the screen's height from the crosshair, not over it. More
  than that and it is upright again. This is the trade the three cuts sit on.
- **Hands lead, blade trails, edge on the target.** The blade is carried in already set: 69 to 76 degrees off the line
  to the target at the end of the wind-up (edge within 25 degrees of straight at the enemy), 55 to 62 as it lands (edge
  into the scene 0.8 to 0.87), turning 14 degrees in the whole strike. So it is a drawn cut: until the blow the blade's
  middle travels 50 to 60 degrees off the way the edge faces, the rest along its own length, never across the flat. As
  the blow lands the wrists let go (`LET_GO`, `whip`): the blade whips through to the far side of the target over the
  follow-through, on the clock, 50 to 70 degrees a frame at its fastest, while the hands brake. An edge within 20
  degrees of the travel with the hands crossing the screen would be an edge facing sideways: the thing rejected.
- **The three cuts** (`CUT1..3`, `SWINGS`): swing 1 down and to the left in a plane 28 degrees from level (at 38 the
  blade stood 35 degrees above level at contact and read as pointing up; at 28 it is 29); swing 2 rising up and to the
  right at 38 degrees, the blade low and reaching out, edge up; swing 3 flat right to left, the blade within 5 degrees of
  level all the way (the plane tips 8 degrees up toward the target). Hands travel 79 / 58 / 86 % of the screen's width.
  The pivot is 0.4 m behind the eye and the hilt 0.56 to 0.7 m ahead, so the arc is flat enough to cross the 58 degree
  view and the gloves stay small.
- **What cannot hold at once** (the owner's rules against each other, measured): hands low on the screen with the blade
  reaching out means the tip is always higher on the screen than the hilt, level blade or not; an edge that faces into
  the scene means the blade has not yet passed the target, so on swing 1 it still points forward and up (29 degrees
  above level) as it lands and only points forward, down and left in the follow-through; and the blade turning 14
  degrees in the strike means it is not turning fast as it lands (12 degrees a frame), it is travelling fast (26 to
  42 m/s at its middle) and turns after.
- **Timing and transitions.** The three lights use 32, 32 and 52 ms of nominal wind-up. In `swordMotion.ts`,
  `carryPose` moves the grip on a shallow arc, with the wrist rotation following a little later. The arc gets smaller
  when the previous move has already put the hands near their destination. The constrained strike still uses
  `swingAngle` and `swingPose`. The hands brake after contact and the point carries on. The next wind-up starts at
  158, 181 or 211 ms, respectively. An interruption takes its starting pose from the last frame.
- **The bite** (`bite`). Weapons update before the viewmodel, so the rig's swing clock is one frame ahead of Melee's and
  the blow lands one or two frames after a straight-played blade has passed the crosshair. A move with a hit time is
  allowed a short lead for the first frame of anticipation. It falls one frame behind the rig by impact and reaches
  its contact pose on the frame `a.contact` starts (the
  single-player hit-stop then freezes that picture), and gives the time back over 120 ms after the rig's drag. A blade
  that meets a body late in the cut (a lunge arriving) is left where it is.
- **Cleave, flying slash, tornado** are on the solver too (rebuilt 2026-12-05, plan `docs/proposals/katana-combo-moves.md`):
  - **Cleave** (`CLEAVE_CUT`, `SWINGS.cleave`, 500 ms): upright cutting plane (`cutThrough`: `side 90`, `off 0.54`, `aim 1.2`, `pivot [0,0]`, `hilt [[0.56,0.022],[0.6,-0.14],[0.6,-0.155]]`, `blade [97,-27,-28]`). `hilt[0]` sits at `0.022` (lowered four 2 % steps from `0.07` so the open left-sleeve cuff exits cleanly off the bottom edge at HIGH). Beats: HIGH by 80 ms (`cock 0.16`), creeps back 2° to 128 ms (`load 0.256`), slams to PLANTED at 180 ms (`hit 0.36`, `stop 0.38`, `settle 0.41`), shudders (`0.014`, fading out 0.56–0.64) while held stuck, then pulls straight back 0.12 m along `-blade` with no turn from 0.8 to 1.0 (400–500 ms) so the floor's wet ring holds still on screen. Click adds a 0.7° upward `lean` (`[0.012,0,0]`).
  - **Tornado** (`SPIN_TURN`, `SPIN_RAISED`, `SPIN_RAISED_OVER`, `spinPose`, 500 ms): swing 3's lever carried twice round (720°), three level front crossings at 60, 160 and 260 ms (`SPIN_LAST = 260`, `SPIN_LAST_STOP = 308`; blow still at 60 ms, `impact 0.12`), blade trailing the hands with its edge leading and let go to whip through only after the third pass (260–308 ms). From 308 to 380 ms `carryPose` stands the blade up about the edge's axis to `SPIN_RAISED` (`[-0.185,-0.219,-0.58,1.328,0.307,-2.208]`, flat to the eye on the left), overshoots 3° to `SPIN_RAISED_OVER` and settles 380–420 ms, held to 500 ms. Steel smear runs on the three front crossings (34–96, 137–196, 237–308 ms).
  - **Flying slash** (`WAVE_CUT`, `SWINGS.wave`, 420 ms): swing 3's plane (`cutThrough`: `side 0`, `off 0.24`, `aim 1.65`, `pivot [-0.4,0]` (`PIVOT`), `hilt [[0.56,0.18],[0.7,-0.35],[0.69,-0.39]]`, `blade [78,56,42]`). Hit share moved from 0.12 (50 ms) to `0.4` (168 ms): gathers low right by 40 ms (`cock 40/420`), creeps back 1.45° to 120 ms (`load 120/420`) while blade heat rises 0→1, snaps across to RELEASE at 168 ms, brakes at HELD (`42°`, `stop 200/420`, `settle 230/420`) instead of whipping through, with a 1 cm shudder (200–280 ms) as heat falls 1→0.2 by 250 ms and 0 by 420 ms.
- **The stab** is a thrust, not a cut: the hilt only moves along one line (`STAB_HILT` to `STAB_AIM`), which ends on the
  crosshair. The move is 0.4 s (katana-all, 2026-12-05: 0.26 s could not hold a killed body on the blade long enough to
  read). Its beats (`STAB`, shares of the 400 ms move): drawn back 0.6 m down the line by 34 ms (`cock` 0.085; owner,
  2026-12-05: twice the first build's 0.3, "pull it back way further"): the hands leave the bottom right of the view and
  only the blade shows, levelled at the crosshair. Still to 52 ms (`load` 0.13), then the lunge: the tip arrives at 80 ms
  (`hit` 0.2, the melee row's `impact` 0.2), buried by 128 ms (`in` 0.32), held to 330 ms (`hold` 0.825), ripped out by
  374 ms (`out` 0.935); the wrench runs 168 to 220 ms (`wrench` 0.42 to 0.55). The game's own sink (`STAB_SINK` in
  `melee/stabSink.ts`) uses the same shares: in over 0.12 from contact, held to 0.825, out by 0.935. From there **the hands follow the steel**: the hilt drives on by the share
  of `STAB.bury` (30 cm) that `a.sink` is of 0.6 m, and comes back by the share that has come out (46 cm in all), so
  hands and the buried length are in step whatever clock or curve `melee/stabSink.ts` uses. Buried, the hilt is 0.8 m
  ahead of the eye, the arms thrown straight out (0.65 m at the air, where it drives on 15 cm, holds, and draws back on
  the clock: `in`, `hold`, `out`). The rig's arms were already at their full length there (its shoulders slide to keep
  them so); the longer thrust is what brings the straight forearms into view. While buried the hilt is levered 3.6 cm
  about the wound (the wrench: the blade turns in him, never about its length).
- **Blade contact outside executions** uses both the body depth mask and a local cut at `bladeTip + sink`.
  The mask hides parts behind the body. The cut hides the buried length even when the whole viewmodel is
  closer to the camera than the enemy. It applies to the entire blade, including the fuller and bevels.
  Energy blades shorten their beam and halo together. On a direct melee hit the cut starts at impact,
  before hitstop, and the rig follows the wound on its bone with a limited correction as the target moves.
  While the blade is buried, `StabPivot` measures how the original contact moves in camera space as the
  player strafes or turns. It rotates the grip up to 9° around the exposed blade end before the rig solves
  the wrists. The turn fades with the hidden length and resets for each new jab.
- **The flurry** (`FLURRY_LINES`, `FLURRY`, 550 ms) is six alternating thrusts on lines of their own around the crosshair:
  stab 1 reaches "out" at 25 ms (`from`→`outPose`), stabs 2 to 6 reach "out" at 92, 183, 275, 367 and 458 ms (`thrust` 30 ms,
  `stick` 14 ms, then `carryPose` to the next back pose), alternating sides (right for 1, 3, 5, 6; left for 2, 4). Stab 6
  drives 0.15 m deeper by 490 ms (`driveTo`) with a 6 mm shudder, and pulls back by `_stab.peak - a.sink` as the game
  withdraws a buried blade so the steel in view never grows while the hands stand still. Its timings are exported as
  `FLURRY_STABS` (each stab's `out` share, `thrust`, `stick`, `back`) for the game's sink: since 2026-12-06 each of stabs
  1 to 5 that meets a man hides 0.2 m of blade (0.24 m in one it killed or holds; `FLURRY_SINK` in `melee/stabSink.ts`,
  `flurrySinkDepth`), in over the last half of the thrust, held through the 14 ms stick, out as the hands cross back
  0.22 m to the next; stab 6 keeps `SINK` (0.3, a kill 0.45) and its pull-out at 0.9. Measured on the Test Range: five
  short sinks to 0.2 each out to 0 before the next, then 0.3.
- Hard contact (`a.contactKind === 'hard'`) adds a damped shudder that starts and ends at zero over 160 ms on top of the rig's drag. The blade
  shader reads the wear tag as position across the blade, which is how the temper line follows the curve.
- **Measured, not judged by eye alone.** `swordCut.test.ts` holds the rules as numbers on the clip itself: hand travel,
  the flat never leading, in plane, no roll, the edge within 25 degrees of straight at the target wound up and turning
  under 15 to contact, the blade 30 to 70 degrees off the line of sight as it lands, 40 % of the screen's width long,
  level on the flat cut (under 15 degrees on screen, under 20 all through the strike) and 25 to 60 on the other two,
  speeds, the bite, the stab's line and its hands against a buried length on any clock, plus all four combo moves (cleave
  HIGH/PLANTED/pull-out, tornado 3 passes + RAISED edge-axis stand-up, wave GATHER/RELEASE/HELD/no whip-through, flurry
  6 tips/sides/travel/sink pull-out). `KAT_LOG=1` on either proof
  script prints the sword's pose each frame and `node tools/scripts/katana-measure.mjs <sheet>.json` turns that into the
  same numbers from the page or the game. `KAT=poses KAT_POSES=<file.json>` on `katana-sheets.mjs` shows given poses as
  stills (the clip's `clipProbe`), for judging a pose before it is in a move.

**Sword files and hooks** (katana makeover; plan `docs/proposals/katana-animation.md`, hook names fixed in
`docs/proposals/katana-animation-neon-briefs.md`, "The hooks"). `models/sword.ts` holds the model and `swordDef`;
`swordCut.ts` the cut solver; `swordClip.ts` every move (rest, the three cuts, stab, flurry, spin, wave, cleave, the
draw) and `KATANA_POSES` (`rest`, `guard`, and `load`/`contact`/`end` for each cut, stab, spin (plus `raised`), wave and cleave, worked out
from the arcs: execution scenes start from these, they do not copy them); `swordGuard.ts` the centred guard stance (`windup`, `COCK`, seven whole-arm guard positions) and the anime deflect/parry reaction (`a.deflect`, legacy `a.parry` fallback, `PARRY`);
`swordSmear.ts` the trail behind the blade (`follow(look)`: the energy blade's blue trail unchanged, `ENERGY_TRAIL`; the
steel blade's warm-white ribbon `STEEL_TRAIL`, `#fff9ee`→`#c9d8e8`, off the outer half of the blade only and 50 ms long
(the whole blade's width filled the screen once the cuts carried the sword across it), speed-gated (fading in from 5 m/s of tip
speed) and suppressed on loads/holds/sets/idle via `setSteelSmear`, subdivided into curved arc chords and synced in `scene.onBeforeRender` so it
never lags a frame behind the blade), deflect fans (`fan`, pool of 4), glints (`glint`, pool of 4) and `where` (the blade's
root and tip as last drawn).

**Claymore greatsword viewmodel** (`models/greatsword.ts`, `models/greatswordClip.ts`): isolated procedural 1.56 m Scottish Highland Claymore (1.14 m broad straight double-edged diamond-section forged steel blade with darkened central fuller and bright honed bevels, ricasso with riveted langets, forward-sloping V-shaped crossguard with quatrefoil finials, ribbed oxblood leather two-handed grip with spaced `gripR`/`gripL` sockets, wheel pommel) and dedicated heavier two-handed chop/thrust/load/guard/flurry clip sharing `swordCut.ts` and `SwordSmear`.

`models/claymoreMotion.ts` interpolates the hilt and blade rotation from the last two rendered poses. The light chain loops low left, high right and over the top. The same handoff works on early taps, charge previews and Whirlwind. A fully charged heavy travels another 0.30 rad after impact. The Claymore sleeve stays anchored off screen on high reaches. During the half-second R twirl, the left hand slips away and the right stays closed on `gripR` as the tip circles once. The rig clock synchronizes the wet slide and spray with the outward turn. See `models/greatswordClip.test.ts`.

The hooks, each a no-op until something calls it:

- `rig.swing(move, seconds, impact = 0)` sets `a.impact`, the share of the move before the blow lands.
- `rig.contact('flesh' | 'kill' | 'hard')` sets `a.contact` (seconds since, else -1) and `a.contactKind`, and drags
  `a.swingP` by `ViewDef.drag[kind]` = [share of speed, ms]: the move's own clock runs on, so it still ends on time (light3
  with a kill: ends at 0.433 s with or without). Sword: flesh [0.33, 40], kill [0.33, 55], hard [0.25, 70]. Animation only,
  no time scaling.
- `rig.deflect(x, y, z, parry)` bumps `a.deflect.n` and stores the cut point (view space, metres) and plays the block
  reaction as `swing('block', 0.16)` does (still works on its own).
- `rig.setSink(metres)` sets `a.sink`. The shader clips every blade surface past `ViewDef.bladeTip + sink`
  on the model's Z axis. Polished steel gets a wet band at that edge. Gloves and shop previews use their own
  disabled `uSink` uniform. Equipping resets the sink to zero.
- `SWORD.chain` (`src/weapons/data.ts`) and `KATANA` (`src/weapons/melee/data.ts`) carry the katana's `impact` shares
  (`light1` 0.28, `light2` 0.23, `light3` 0.29, `stab` 0.2 of its 0.4 s, `cleave` 0.36, `tornado` 0.12, `wave` 0.4), `lean` during the load (including `cleave` `[0.012, 0, 0]`), and `kick` on the cut.
  `Melee.ts` passes `impact` and calls the remaining hooks in the game-side job (K2).

**Katana guard and deflect** (`swordGuard.ts`). Holding right click past the stab raises into `COCK` (`HOME`), a centred
two-handed guard (`guard` ~`(53%, 78%)`, `tip` ~`(37%, 15%)`, leaning ~23 deg left of upright, flat toward the eye, passing
~4% left of the crosshair with forearms meeting from the bottom corners) with a 3 s, ~0.5 cm tip breath. Raise takes
140 ms (fast into a 3 deg overshoot at 100 ms, settling over 100..140 ms with a traveling mid-to-tip `smear.glint`);
release eases back to `rest` in 160 ms (a left-click swing interrupts it cleanly). On every `a.deflect.n` increment (or a
new legacy `a.parry >= 0`, mapped to `(0, -0.05, -0.60)`), both hands stay locked to `gripR`/`gripL` while the whole arms
and blade move into one of seven distinct guard positions (`GUARD_POSITIONS`: `HOME` `(53, 78)->(37, 15)`,
`HIGH` `(55, 34)->(15, 22)` edge up, `HANGING` `(34, 44)->(66, 88)` tip down across body, `LOW` `(42, 93)->(85, 78)`,
`LEFT` `(30, 70)->(24, 10)`, `RIGHT` `(76, 72)->(84, 12)`, `CROSS` `(36, 60)->(82, 18)`). Selection is deterministic (no
`Math.random`), mapping cut-point region to the covering guard (high → `HIGH`/`HANGING`, left → `LEFT`/`CROSS`,
right → `RIGHT`, anything else → any of the seven), judged against the game's cut spot and box (`CUT` in
`melee/deflect.ts`: 0.6 m ahead, 0.1 m down; high or to the side means past 40 % of the box). There is no low region: a
shot at the body crosses under the spot and is held at the box's floor, the same point for the chest or the legs; with
one, real fire on the range (six shots from ahead at the chest, all cut at `(0.0, -0.18, -0.61)`) only ever went `LOW` and
back. Now the same six give six different positions (hanging, right, left, high, low, home). Never repeating twice in a row, preferring side swaps and >= 18% hilt travel across the
screen. The flash starts immediately. The arms catch up over 32 ms from the last rendered pose, followed by
an 11 Hz recoil that fades by 90 ms. The hands reach `HOME` again by 225 ms. Every third block carries on into a
32 ms edge-leading swipe, then returns by 250 ms. A parry draws a single 150° golden crescent and a star at the cut
point. Its 120 ms catch and settle lead into a 160 ms recovery. The katana's `SwordSmear` samples the full blade
along a curved sweep and feathers the rim. Both steel and energy ribbons subdivide fast turns between frames.

**Katana combat animations** (`swordClip.ts`, `swordGuard.ts`, `rig.ts`, `def.ts`, `gameplay.ts`; plan `docs/proposals/katana-combat-neon-guide.md`):
- **3-hit light stab chain (`stab1`, `stab2`, `stab3`):** Three distinct two-handed thrust lines on the `thrustPose` / `stabAlong` engine (right-low 220 ms `stab1`, high-left 240 ms `stab2`, deep low-centre 300 ms `stab3` with target wrench), each chaining cleanly into the next draw-back pose (and `stab3` back to `REST`) with zero roll and full `a.sink` bury support.
- **5 directional heavy loads and strikes (`rig.load(dir)` + `heavyUp`, `heavyOverhead`, `heavyLeft`, `heavyRight`, `heavyThrust`):** `rig.load('up' | 'overhead' | 'left' | 'right' | 'thrust' | null)` enters `a.swing = 'load'` / `a.load = dir` (160 ms ease onto the cut's or thrust's own path, slow creep over 0.16..0.90 s, subtle tension tremor from 0.50 s, traveling blade glint at `a.charge >= 1`, and 160 ms ease back to `REST` on `rig.load(null)`). Releasing into the matching `heavy*` move continues on the same arc with no pop (`heavyRight`/`heavyLeft` 560 ms full-screen sweeps; v2 `heavyUp` 520 ms 33°-angled rising slash with blade in view through hold/coil and no sleeve ends; v2 `heavyOverhead` 600 ms dead-centred `x = 0` shoulder-pivoted chop with 182..300 ms stop shudder and 300..330 ms dead hold; v2 `heavyThrust` 620 ms full-extension lunge sliding along `[0, 0, -1]` with `slide` field, 0.26 m load creep, 0.45 m pull-back, 0.99 m air / 1.09 m buried stroke, tip locked on crosshair, and wrench).
- **Quick parry.** `blockOverlay` handles parries from rest and the raised guard. A second parry during the first
  moves to a new guard with a gold flash. `parryWhiff` reaches `CHECK` at 50 ms, gives slightly at the wrist until
  110 ms and returns to rest by 220 ms.
- **Co-op.** A remote player holding `sword` uses a shared two-hand pose in `HumanoidAnimator.computeKatana`.
  The existing light gesture alternates the direction of the cut. The heavy gesture lifts overhead. Both keep
  the right hand at the guard and the left hand on the lower grip. The existing guard signal raises the same hilt.

Proof scripts: `tools/scripts/katana-sheets.mjs` (test page scenes for `sheet.mjs`: `KAT=chain|light1|light2|light3|stab|
cleave|spin|wave|flurry|combo-cleave|combo-spin|combo-wave|combo-flurry|guard|stream|energy|sink|poses|stabs|stab1|stab2|stab3|heavyUp|heavyOverhead|heavyLeft|heavyRight|heavyThrust|heavy-quick|heavy-switch|heavy-cancel|heavy-noload|parry-hit|parry-whiff|parry`, `KAT_CONTACT`, `KAT_IMPACT`, `KAT_BURY=hit|kill` hides the stab's blade
as the game does, `KAT_LOG=1` prints ends, contacts, deflect counts and the sword's pose each frame in the sheet's
`errors`), `tools/scripts/katana-range.mjs` (the Test Range, `KAT=chain|stab|guard|air|cleave|tornado|wave|flurry`, `KAT_LOG=1`) and
`tools/scripts/katana-measure.mjs` (a logged sheet's JSON into the cut's, heavy's, stab's, load's, parry's, and combo moves' numbers). Header comments give the commands.

The sword missing for one frame in a test-page sheet is the capture, not the game: the frame moves from run to run under
the frozen, seeded clock (about one chain sheet in four, run several at once), and a log inside the page showed the sword
drawn exactly once on every frame, the flicker frames included. Take that sheet again.

**Key 5's other four.** The Shiv (`knife.ts`), Prybar (`crowbar.ts`), Spade (`shovel.ts`) and Cosh (`baton.ts`) are one file each and share one clip, `models/melee.ts`: a move is three poses, start, middle and end, run as one curve, and a move whose row in `MELEE` has an `impact` share first winds up to its start pose over that share, so the model and the blow agree. Moves are `light1`..`light3` and `heavy` (`SwordMove`), each model reading them as its own. The arcs follow the sword's rule: the hand stays low and the head of the weapon crosses the view. A backhand keeps the hand's roll on the forehand side (Z near -1.5); rolled the other way the forearm turned into the view and the weapon pointed at the camera. The Shiv, Prybar and Cosh are one-handed (`left: null`); the Spade has the left hand on its D grip. The Cosh opens on the draw: its two outer tubes are parts (`tube1`, `tube2`) that slide out over the first half of it.

**Blood on the weapon and the hands** (`blood.ts`, the gore update's step B3, 2026-11-19). A close kill or a blow of a blade
throws blood back at the player, and it lands on the gun in the hands and on both gloves: wet and bright, dry and dark a minute
later, worn off a few minutes after that.

- **Fountain rinse.** Water starts a 1.15-second rinse on each existing layer. Drops slide down and thin into trails
  even if the player runs straight through. New hits after exit stay separate. Gameplay counts the coat as clean on
  contact, and a new run still clears it instantly.
- **What throws it.** The rig listens to `enemy:killed` and `enemy:hit`. A kill gives `killBlood` (a gib 1, a sliced body 0.95,
  a blast 0.85, a shotgun 0.75, a bullet 0.42, a quarter more for a head; nothing for fire, shock, a vaporized body or a
  machine) times `closeness`: all of it inside 1.3 m of the eye, none past 5 m. Every blow of the blade in the hands that lands
  adds 0.55 to the blade, kill or not. The gloves get 0.6 of what the gun gets (0.75 from a blade).
- **A coat** (`BloodCoat`) is one surface's blood: three layers, each a spatter with a direction, an amount, the time it
  landed and a seed. Blood inside 1.2 s of the last lot joins that layer; later blood is a new layer, so fresh red lies over
  dry; with all three in use the two oldest fold into one (capped at 0.85). Each gun keeps its own coat while it is put
  away (`Rig.coats`, by weapon id; an akimbo twin shares its gun's), and each glove has one, so a clean pistol drawn after a
  shotgun kill is held in bloody hands. `run:start` cleans everything.
- **Direction.** The way from the eye to the body is turned into the view, tipped 0.32 toward straight up (blood falls), and
  then into the gun's own frame and each hand bone's frame, where it is kept: blood stays where it landed however the gun
  and the fingers move after. A blade's layer points along the blade and is marked `through`: it was in the body, so every
  side of it is wet.
- **The shader** (`kit/materials.ts`, in `vm-hard`). Drops come from `makeSpatter`: a 128 cubed block of space (one byte a
  voxel, 2 MB, built in about 80 ms at load) with 560 blobs in it, tiling every 15 cm, read once at that size and once 3.7
  times finer for the small drops. A blob shows where its value is over `1 - cover`, and each carries its own moment, so more
  blood is more and bigger drops and never a tint: the whole block at an amount of 1 is 35% blood. Because the drops are
  cut out of space and not projected, a drop runs unbroken over an edge, round a barrel and across a rail's teeth. The block
  is squeezed to 0.3 along the layer's direction, so a surface square to it cuts round drops and one the blood came in low
  over cuts streaks. `cover` is the layer's amount, shaded by how the surface faced it (0.42 to 1; a blade ignores this) and
  by the vertex's place along the weapon (0.5 at the butt to 1 at the muzzle or the point, less of that for a blade). Wet
  blood is `(0.46, 0.005, 0.007)` thinning to `(0.13, ...)` where it stands thick, roughness 0.13, raised by a bump from
  screen derivatives so it glints; dry is `(0.15, 0.022, 0.013)`, roughness 0.74, drawn in a little. Cloth (the sleeve) takes
  a soft dark stain in its own weave. Hot steel cooks it off (`vmHot`). `BLOOD_LIGHT` gives it the brightness of the light
  with its own hue, as the floor stains have, or it would be black under cyan.
- **Where it may land: `aBlood`,** two bytes a vertex, written at load by `bakeReach` (rig.ts) with the parts at rest. `x` is
  the place along the weapon, 1 to 255. `y` is 0 within 2.8 cm of any point the gun is aimed by (its `sight`, `rear`,
  `scopeEye` and every sight mod's) and fades to 255 over the next 2 cm: **blood never lands on a sight.** Glow lines,
  lenses, screens and stencils are other materials and are never touched. A mesh with no `aBlood` reads 0 and stays clean:
  the legs and whatever the left hand holds.
- **Materials.** `VmMaterials.hard` is the guns' (uniforms `blood.gun`), `handR` and `handL` are the same surface for each
  arm with its own blood, and `clean` is the same with none: `restingModel` swaps a copy onto it (`hard.userData.clean`),
  so the shop's turntable and a gun dropped on the floor never wear the blood of the gun in the hands. All four are one
  program.
- **Switch:** `?vmblood=0`, or the lab's "Blood on the weapon" row (`DevFlags.vmBlood`).
- **Cost.** None measurable: the view scene at 1440x900, dpr 2, with a GPU sync a frame, clean against three full layers,
  differed by under 0.05 ms either way on three weapons (`tools/scripts/vm-blood-cost.mjs`, RTX 4090). Up to six lookups
  into the block a pixel while a gun is bloody, one skipped branch while it is clean.
- **Co-op.** Own screen only, nothing sent. A guest's own kills tell its game through `enemy:killed` (net/world/hits.ts); a
  friend's kill beside a guest does not reach that guest's gun, because no event of it is raised there.
- **Looking at it.** `tools/scripts/vm-blood.mjs` (sandbox, any weapons: clean, one kill, dried, four kills, aimed) and
  `tools/scripts/vm-blood-live.mjs` (the Test Range: real kills, the katana through a line, a gun keeping its blood while
  away, a far kill leaving none, the switch). Tests: `blood.test.ts`.
- **Not done.** Blood does not run or drip off the gun, and a reload does not bring a clean magazine. An akimbo pair shows
  the same drops on both guns. Shots into a body that do not kill leave nothing (a blade's do).

**Weapon mods** (`src/weapons/mods.ts`). A `ViewDef`'s `mods` says what each mod looks like on the gun while `weapons.fitted` has it:
its `part` (hidden otherwise; `Rig.dressMods` sets it after `resetParts`, which shows every part, on both akimbo SMGs), and the `sight`,
`rear` and `relief` or the `muzzle` socket it puts in place of the gun's own (`Rig.look`). The SMG's suppressor (part `suppressor`) is a
matte can 21 cm long and 3.8 cm across, threaded over the flash hider with a knurled collar and three bands; while it is on, the
flash and tracers leave from `muzzleCan`, at its mouth. The Harrow's red dot (part `reddot`) is a micro tube optic on a riser clamped to
the dust cover, rubber at both ends, two turrets, a tinted front lens and a 1.1 mm red dot (glow `dot`) on it; fitted, ADS puts the
dot on the eye line level (`rear: null`) at `relief` 0.26, and the irons sit under the dot at the bottom of the tube. The Crucible's shop
shows the same parts on its turning clone of the model. Stills: `tools/out/shop/`.

A mod that stands in for part of the gun names it in `hides` (hidden while fitted, in the rig and the shop's studio), and one that
shifts another mod's part names it in `moves` (`{ part, z }`, added along the bore while fitted; the studio keeps the rest position
in `userData.restZ`). **Extended magazines** (2026-11-16): the SMG's, the Rivet's and the Piledriver's box are a second body inside the
`mag` (`box`) part, `magExt` (`boxExt`) beside `magStd` (`boxStd`), so the reload carries whichever is fitted with no change to
the clip. The SMG's 45 runs 6.5 cm further down, a grey sleeve with three anodized bands and a flared bumper pad under the stock
witness window (its own follower, `followerExt`); the Rivet's 22 stands 4 cm out of the grip in a ribbed sleeve with a brass
witness slot and a flared base; the Piledriver's box keeps its lid at the same height, so the belt climbs out the same way, and is
twice the volume, deeper and longer forward, with a window down its face onto the folded belt and a lid latch. **The Gimlet's
short barrel** (`shortBarrel`, hides `barrel`): the pencil barrel from the gas block forward is a part, and the short one ends at
the launcher's mouth with a burnt-orange jam nut and a stubby four-prong hider; its `moves` brings the `can` back 8.2 cm onto it,
and `muzzleCan` is a socket on the can, so the flash leaves the can's mouth wherever it is. Stills: `tools/out/mods-b/`
(`tools/scripts/mags-b-shots.mjs`).

**Optics** (`models/optics.ts`, 2026-11-15). The red dot and the ACOG are built onto any gun's rail with one call (`redDot(m, at)`,
`acog(m, at)`, `at` the top of the rail under the clamp), each a part of its own, and return the `ModLook` (sight, `rear: null`, relief)
the gun lists in its `mods`; `OPTIC_GLOWS` goes in the model's glows and `acogShade(model)` after the model is built. The Harrow takes
both, the Gimlet both. A gun takes several mods at once now: `Rig.look(def, 'sight' | 'muzzle')` reads the fitted mod that sets that
field, so the Gimlet's ACOG and can work together. A gun's `irons` part (the Gimlet's flip-ups) shows only while no optic is fitted
(`ironsUp`, in the rig and the shop's turntable). **The ACOG** is a 4x32 on its own mount: a forged body, a short wide eyepiece with a
rubber cup, a flared objective bell, two capped turrets, and a red chevron (glow `chevron`) on a black post with four drop bars (glow
`stadia`, unlit black). Its magnification is the camera's: the row's `ads.zoom` 0.69 (mods.ts), 90 to 28 degrees, four times the hip
view. Aimed past 0.85 (`INNER_AT`), the body ahead of the eyepiece (`acogFront`, the look's `inner`) is hidden and the gun's own
surfaces behind the eyepiece inside its clear circle are not drawn: `Rig.maskScope` projects the eyepiece socket (`acogEye`) and its
radius into `VmUniforms.uScope`, and the `vm-hard` shader discards a fragment deeper than it inside the circle. So the eyepiece shows
the zoomed world, the reticle and the rim `acogShade` darkens, the ring round it stays solid, and the world is seen round the ring.
The clear circle is about 45 percent of the screen's height at `EYE_RELIEF` 0.06 m. **The Gimlet** (`models/gimlet.ts`): a flat-top
carbine, the rail the length of the upper and the handguard, a curved stamped-aluminium STANAG magazine, collapsible stock, A2 birdcage; parts `can`
(muzzle `muzzleCan`), `gl` (the launcher, its barrel `glTube` sliding forward on its reload, `glRound` in the hand, muzzle socket
`muzzle1`), `irons`, `reddot`, `acog`. `Anim.alt` is the launcher up (`weapons.launcherUp`): the clip rolls the gun onto its side and
lifts the muzzle. With the Heat Shield, `glLeaf` pivots up and `launcherSight` centers the lower red index for ADS.
The support hand rides `glTube` on opening and closing. During the 1.6 s reload the case clears at 11.5%, the fresh
round seats at 59% and the latch closes at 83.5%. The foley starts slightly ahead of each contact.
Both rifle reloads tuck the stock 32 mm back and 32 mm down. The Gimlet pivots around the fitted stock's pad, pitching up
14° and tilting 27° to the right. The front settles 1.4° during the swap and takes the contact without moving the pad.
Stills: `tools/out/carbine/`.

**Scope.** The gun lifts and hides past `scopeW` 0.9. The overlay arrives before that, so the gun can be seen inside it for about 100 ms. The reticle in the overlay is per gun (`RETICLES` in `src/ui/hud/overlays.ts`, see `docs/notes/weapons.md`); the small glowing one in each model's eyepiece is drawn to match it.

**Sight glass** (owner, 2026-12-22: the blue tint made sights feel less clear). Panes you aim through use `Mesher.sightGlass` (material `vm-sight-glass`: grey, not metal, opacity 0.025), so the world keeps its own colour: red dot, holo, ACOG and open reflex, the SMG, MGL, LANCE collimator, HARROW, AUGER, FURROW, Bodkin, Rocket and Howitzer sights. `Mesher.glass` (`vm-glass`, blue, 0.22) is for everything else: ammo windows, capacitor sleeves, chambers, gauges, the shield, lenses seen from outside. A new sight pane uses `sightGlass`.

**Aim down sights.** `Weapons` sets the eased weight through `setAim`. A `ViewDef` with `sight` (the point of the sight in the model's frame: the post's tip, the reflex dot, the optic's reticle) is posed by `composeGun` so that point sits on the eye line `relief` metres out, square to the view; with `rear` too the gun is pitched so the rear sight lines up (`atan2` of the two, a few hundredths of a radian; the Piledriver's peep and blade are level). The x goes in before the hand-off's mirror, multiplied by the gun's side, so on a right-side wall run the gun is aimed centred from the left hand. Breathing, bob, wall lean, look lag and body inertia fall to `ADS_SWAY` (0.2); the body layer and recoil springs do not (the weapon system already scales recoil). The Judge's notch is painted, not cut, so its insert sits on the blade. The Rocket's optic body is hollow along its bore (it was solid, with a black disc in the eyepiece) so it can be aimed through: a hole wider than the cap's bevel allows makes `prism` fail to cut it, which is why the bore is 16 mm. Contact sheet: `tools/scripts/ads-vm.mjs` on `/?sandbox=viewmodels&manual=1&engine=1` (a red cross marks the centre; `ADS_SIGHT` overrides a sight live), `&pose=ads` for one gun.

**Tuning, 2026-11-15** (weapons-update plan section 2). The SMG's reflex reticle is one 0.76 mm dot, where it was a 1.8 mm dot inside three ticks reaching 7.5 mm, which covered a man at range. The pump shotgun's rack is slower to match its 0.55 s refire: back over 0.13 to 0.27 s after the shot, home over 0.31 to 0.47 s, with `pump_rack_back` and `pump_rack_forward` on those ends. The autocannon's barrel slams 15 cm (was 12), holds to 0.06 s and runs home by 0.32 s, and the gun's recoil spring throws it 0.21 back (was 0.13). The Trommel's barrels are 0.74 m from the housing (were 0.46), with a third support plate. The Piledriver recoils straight back (`back` 0.075, `lift` 0, `pitch` 0.006, where it tipped up at 0.052). Stills: `tools/out/tuning/`.

**The Lance's charge and mods** (`models/lance.ts`). `Weapons` sets `a.charge` through `setCharge`, and the clip reads `LANCE_LOOK` (`ball`, `beam`, `overcharge`, `stored`, `vent`) plus `MARKS` (`src/weapons/lance.ts`). Three of the four capacitors fill on the way to the stages and burn once theirs is reached; the fourth lights and flickers at full charge. A stage landing flares its capacitor white and jolts the gun for `STAGE_POP` (0.16 s). The hum in the hands steps up with each stage to a real shake at full and during overcharge, and the arms draw the gun in 18 mm. The tilted charge screen shows `BEAM` / `BALL` alongside `%`, `MAX`, `OVER` (magenta overcharge), `HOLD` (banked Storage Cell), or `VENT` (amber thermal lockout), while the capacitor and rail glows shift colour to match. All nine shop mods appear on both the first-person model and `GunStage`: `lanceScope` mounts a 4x ACOG (`acog` / `acogShade`) on the shoulder rail and hides the stock `collimator`; `lanceOvercharge` adds a heavy triple-can right-shoulder booster bank, left ceramic shroud, and copper crossover bus; `lanceQuickCap` replaces `capsStock` with a low-profile copper-finned fast-cycle bank; `lancePrism` bolts a triple-crystal splitter yoke ahead of the muzzle block; `lanceStorage` clamps a canted under-rail reserve cell ahead of the foregrip; `lanceRapid` wraps a triple-ring copper induction collar around the forward rails; `lanceSticky` adds mirrored emerald gel vials and cheek nozzles; `lanceArc` mounts twin ribbed-ceramic Tesla discharge prongs; and `lanceImplosion` rings the muzzle with a gimballed halo whose inner `implodeGyro` ring spins continuously.

## Tuning

| Want | Change |
|---|---|
| Recoil, per weapon | `recoil` in the `ViewDef`. `omega` is how snappy, `zeta` how much it rings |
| Gun placement | `pos`, `rot` in the `ViewDef`. Sword: `REST` |
| Bob, sway, sprint pose | `sampleMotion` and `composeGun` in `rig.ts`. Mirror changes in `composeLeftGun` |
| What a move does to gun and hand | `ANIM` and the targets in `src/player/moveAnim.ts`. Hand targets are view space, compressed to what the 58 degree view shows at arm's length: about 23 cm tall at 42 cm out |
| Leg poses | Slide and vault: `LEG_POSES` in `legs.ts`, body frame, eye at the origin. Kicks: `POSES` and the move's `anim` in `kicks/ground.ts`, `air.ts` or `parkour.ts`, view space (`space: 'body'` turns a move with the look's pitch) |
| A kick's camera, FOV, shake and swing sound | its `cues` in the same family file; `Kick.ts` plays them (`docs/notes/weapons.md`, "Kick cues") |
| Is a kick right? | `KICK_LAWS_PRINT=<move> npx vitest run src/weapons/viewmodels/kicks/laws.test.ts --silent=false` prints its numbers against the nine laws; a move in its file's `DONE` list must pass. Pictures: `tools/scripts/kick-sheet.mjs` |
| Sword arcs | `CUT1..3` (each `cutThrough({ side, off, aim, pivot, hilt, blade })`), `CLEAVE_CUT` (arcs), `SWINGS` (times), `PIVOT`, `LET_GO`, `STAB`, `SPIN_TURN` in `models/swordClip.ts`; the solver in `models/swordCut.ts`; `STEEL_TRAIL` in `models/swordSmear.ts`; `COCK`, `PARRY` in `models/swordGuard.ts`. Euler X, Y, Z: at X near 1.5 the blade stands up and Y leans it across the screen |
| Key 5's other four | `REST` and `moves` in `models/knife.ts`, `crowbar.ts`, `shovel.ts`, `baton.ts`; the clip they share is `models/melee.ts` |
| Dark or bright gun | `FILL_*`, `MOON_FLOOR` in `rig.ts`, the two floors in `LIGHT_BAND` |
| Flash on the gun | The `0.4` in `POINT_LIMITED`. Lower is brighter |
| Perk strength | The `vmEmis` lines in `FRAG_SURFACE` |
| Finishes | `kit/finishes.ts` |

## Measured

Triangles and draw calls per weapon, as shipped. Only the held weapon draws.

| Model | Triangles | Draws | | Model | Triangles | Draws |
|---|---|---|---|---|---|---|
| SMG, each | 22.8k | 12 | | Lance | 34.7k | 17 |
| Shotgun | 18.5k | 8 | | Trommel (the Buzzsaw's model, with `?slot8=old`: 19.9k, 10) | 19.2k | 10 |
| Rocket | 20.4k | 9 | | Kiln | 15.3k | 10 |
| Autocannon (2026-12-03) | 48.9k | 18 | | Stakegun | 20.3k | 12 |
| Sword | 6.0k | 1 | | Grenade | 4.9k | 3 |
| Judge | 13.4k | 10 | | Walkie, designator | 3.5k, 3.2k | 4, 5 |
| Harrow | 70.0k (all mods; ~20k dressed) | 44 (11 dressed) | | Rivet | 5.2k | 7 |
| Sabot | 26.1k | 14 | | Thresher | 9.4k | 11 |
| Quiver | 11.4k | 18 | | Piledriver | 56.5k (all mods, 44.7k with extended box) | 44 (29 with extended box) |

The sword and Judge are under the brief's 15k floor. They look finished at that count, so I left the budget unspent.

GPU cost of the view scene at 1920x1080, by timed `render()` with the rig on and off, best of four rounds of eight, on a shared machine: SMG 0.69 ms, Lance 0.46, autocannon 0.63, sword 0.45, against a frame of about 11 ms. Treat those as roughly 0.5 to 0.7 ms.

Distance from where `muzzle()` and `ejectPort()` land to the drawn gun, 1280x720, `VM_STEPS=align`, median px across all nine guns:

| Motion | Muzzle | Eject |
|---|---|---|
| Still | 0 to 0.1 | 0 to 0.2 |
| Running, 12.5 m/s | 1.2 to 2.2 | 2.7 to 3.9 (rocket 7.4, unused) |
| Strafing through a flick | 3.5 to 5.8 | 2.9 to 7.4 (rocket 68, unused) |

Maximums in the flick with the trigger held reach 44 to 106 px on the semi-autos, and 8 to 10 on the SMG and Buzzsaw. That is one sample per shot: `muzzle()` is read before `fire()` adds recoil, so the tracer leaves from where the gun was. With the trigger up, the same flick peaks at 7.5 to 8.2 px on the Judge, autocannon and shotgun. The bullet leaves first in life too, so I left it. The rocket has no casing, so its eject socket is never used.

## Testing

```
/?sandbox=viewmodels&weapon=judge&pose=reload     # first person. pose: idle, fire, reload, draw. &engine=1 for the real renderer
/?sandbox=viewmodels&view=inspect&weapon=lance    # turntable. &yaw= &pitch= &dist= &fx= &fy= &fz=
/?sandbox=viewmodels&manual=1                     # stepped clock, window.__vm.step(seconds)

VM_IDS=shotgun,judge VM_MODE=reload node tools/shot.mjs --url "/?sandbox=viewmodels&manual=1" \
  --script tools/scripts/viewmodel-anim.mjs --out tools/out/vm/a.png      # reload, fire, draw, sword: exact frames
MELEE_IDS=knife,crowbar node tools/shot.mjs --url "/?sandbox=viewmodels&manual=1" \
  --script tools/scripts/melee-vm.mjs --wait 1500 --dpr 2 --w 1440 --h 900 --out tools/out/melee/vm.png   # key 5: rest, draw, every swing
VM_IDS=lance node tools/shot.mjs --url "/?sandbox=viewmodels&view=inspect" \
  --script tools/scripts/viewmodel-inspect.mjs --out tools/out/vm/i.png   # turntable, one page load for the arsenal
VM_SPOTS=bright,dark node tools/shot.mjs --url "/?sandbox=range&live=1&load=husk" \
  --script tools/scripts/viewmodel-gallery.mjs --w 1920 --h 1080 --out tools/out/vm/g.png   # all ten in the real game
VM_STEPS=perks,callins node tools/shot.mjs --url "/?sandbox=range&live=1&load=husk" \
  --script tools/scripts/viewmodel-live.mjs --w 1920 --h 1080 --out tools/out/vm/l.png      # see the header for the steps
```

`VM_AT` moves the camera, as JSON. Useful spots: foundry `0,0,-80` is the orange one, scrapyard `-66,0,80` is the darkest, `112,0,8` is cyan, the sump `112,-6,112` is the over-bright one.

## Known limitations

- **Key 5's four were checked as stills only**: rest, four draw frames and six frames of every swing on the stepped clock (`tools/scripts/melee-vm.mjs`), and stills in the real game. The Shiv's backhand ends with its blade behind the fist; the Prybar's and Spade's overheads bring the hand large into the top of the view while they wind up. Triangle counts and GPU cost were not measured.
- **The Thresher was checked as stills only** on the turntable, through seven fire and nine reload frames and in the real game.
- **The Harrow and the Rivet are lighter models than the first ten**, 9.6k and 5.2k triangles. They read correctly in the hand and on the turntable, but nobody has put them beside the SMG and the Judge for finish. Their reloads were checked as nine stills each, not in motion: on the Rivet the magazine goes in low on the screen and the gun is lifted to show it.

- **The legs are simple.** Lofted cloth limbs with pads and a boxed boot, 7.2k triangles and six draws while shown. They read as legs in a slide. In a vault they pass on the gun's side, so at level eyes the weapon covers most of them and they show when looking down. Judged from stills only. `?legs=0` hides them.
- **A planted hand is placed for the screen, not the world.** The true spot is below the view at level eyes, so the hand is lifted into the bottom of the frame and its travel compressed. It does not track the real ledge or wall surface.
- **Nobody has played this with hands.** Every result is a script, a bot or a frame I read. Recoil weight and sword timing need a human.
- **The sump is still bright.** Its baked light is high and the band only softens it, so the gun looks lit in a room that reads dark. The cause is the volume there, not the gun.
- **Weapon swap has no holster-out.** The old gun disappears and the new one rises. The draw is 0.14 to 0.34 s, so I judged it a snap, but it is one frame of pop.
- **Left SMG is a plain copy, not a mirror image.** Its readout is on the far side, and its port faces inward. Decals would need flipped UVs to reflect the model.
- **The Lance's rails are hard to see from the eye.** They glow, but the capacitors on the near flank carry most of the charge read.
- **The Lance's charge was checked as four stills**, one at each stage in the real game, with the charge held still for each. The capacitors and the screen read; whether the stage jolt and the shake at full read in motion is unjudged. With `?lance=old` the old gun keeps this clip, so its capacitors fill at the new stages' thresholds and not in quarters.
- **Parry and guard share a pose family.** `melee/Melee.ts` has one state for wind-up and guard, so held guard looks like the wind-up, and only a blocked shot snaps across the body.
- **The Trommel's spin rate is tuned for 60 fps.** At 24 rad/s it advances a little over a third of a barrel a frame, so it reads as turning. At other refresh rates it can stroboscope. The Buzzsaw's 30 was half a barrel a frame.
- **The Trommel was checked as stills only** on the original heavy pass (`tools/out/heavy/i-*.png`). The Piledriver's new reload and firing cycle were captured on the Test Range with sound. Both guns sit low and right and hide the hands at the hip: the left hand is behind the can or the belt box.
- **The hand-off was judged from stills only** (`tools/out/handoff/sheet.png`): every weapon in the left hand, the hand-off both ways at half way, a burst, a sword swing and the cling. The light in the range's corridor is dark, so how the left hand sits on the darker guns is hard to read. Nobody has seen it in motion. The wall hand is placed for the screen, as on the left.
- **The Berserk sleeve still occupies much of the SMG's lower-left view.** With the wrist relief the left forearm runs up from the lower left corner to the handguard instead of standing up under it. Grip changes retain the forearm twist bone and hand bone used by all three Gun implants; they do not resize or redesign the sleeve.
- Grenade and call-in models live on the left hand only. Throwing during a reload borrows the hand and the clip keeps running.

## Rocket Launcher (2026-12-18)

The Mule in `models/rocket.ts` has a 550 mm open bed. Its optic and the selected payload module rise with the
armoured hood. The hand lifts the complete round to the left of the bed, squares it over the bore, lowers it
between the collars and feeds it forward 282 mm. The hood closes at 78% of the reload. The round stays rigid.
`rocket.test.ts` measures the vertices of every motor, fin and nose in both channels at the start of the push.

Twin adds a parallel bore 132 mm to the right and moves the hinge to its outer edge. Two loose rounds arrive
together on a removable clip and seat in succession. A partial reload keeps the far tube loaded. With one spare
and an empty rack the hand fills the far tube, the next to fire at one round. The long tube moves both muzzle
sockets and extends both shrouds. Booster adds the rear thrust bell and Airburst adds a range dial and readout.

All five ammo mods change the nose on both rounds and the hardware on the hood. White phosphorus has a white
pressure bottle, Thermobaric has amber vanes, Tandem has paired red cells, Bunker has a ribbed impact block
and Tripwire has two programming discs. These stay visible when the extension covers the nose.

## Shotgun furniture and sights

The Breacher keeps its twelve curved heat-shield slats, grooved walnut slide and three-dot ghost ring.
The short barrel changes the front bead and aim point. Only `shotgunDot` hides the rear sight.
The suppressor tapers below the line of sight even when the choke carries it farther forward.

The Thresher carries its ring on the handle. The Billhook seats its guarded aperture on the receiver
just ahead of the folding stock pivot. The front post is visible through each aperture. Tests in
`wishlist-shotguns.test.ts` sample the centre of each support and check the pump with all three muzzle lengths.

`models/shotgunParts.ts` shares the shaped stock sections, lamp and laser mounts, optic shoe and shell bands.
The Breacher and Deuce mark both spare shells and reload shells. The Billhook shows the load through its left
window and on the shell in hand. The Thresher carries the load markings on the removable drum.

## The Mattock (`models/mattock.ts`, 2026-12-02)

The Mattock follows the KS-23M silhouette with an oversized barrel (22.2 mm outer radius), an 18.5 mm magazine tube
and a 60 mm wide blued receiver. The roof rolls down into the curved grip. The two left windows and the right load window
expose the brass, and the right ejection port shows the moving bolt. Keep the wall bevel smaller than the corner radii
so the cap triangulation leaves the openings clear. The model tests check those openings with rays.

Both stocks seat on the pressed ferrule. The standard grip and pump share a dark plum finish. Fitting the walnut
stock hides the rod, grip and curved heel and moves the firing hand socket 0.02 up and 0.012 back onto the wrist.
The walnut loft uses millimetre sections from the wrist to the toe. Its spacer and pad follow the same rake.

- **Forends.** The standard pump has twelve moulded ribs per side and a smooth nose. The steel replacement wraps
  fourteen ribs under the palm. The short polymer replacement has a flared stop and two thumb hollows. Both follow
  `pump` along with the greased action bars and bronze bushing. The polished bolt rides with `bolt`.
- **Loads.** `shell23` draws a brass case with a copper primer. Each load has a matching mouth card, seal and
  identification stripe, with black on yellow for flash and plain brass for buckshot. The mods select the visible
  `window_<load>` and the reload clip selects `shell_<load>`.
- **Barrels and magazine.** `barrelRun` ends at z −0.75, −0.668 or −1.07. All three use the same sling band,
  light and laser. The extension replaces `tubeStd`. The sawn-off removes `tubeLink` and moves `tubeCap` back by
  82 mm so the six-shell upgrade has a visible cap just behind the short muzzle.
- **Sights.** The compact rear blade has a 2 mm notch. The barrel mods move `notchL` and `notchR` to leave
  similar clearance either side of the 9 mm front sight when projected at each eye relief. Only the reflex sight
  replaces `rearSight`. Its saddle belongs to `rmrBase`.
- **Muzzles.** The brake, duckbill and Pound of Flesh replace `crown`, `sawnCrown` or `longChoke` and move
  with the selected barrel. All three share a blued collar. The brake has open side ports between circular baffles.
  The duckbill loft runs towards −Z with reversed outer winding and a rolled lip. The full choke tapers into a brass
  index band and a flared steel tip. Each device carries its own muzzle socket just beyond its lip.
- **Clip:** no roll, no yaw anywhere (recoil spring `roll: 0, yaw: 0`). The forend and bolt run 0.11 m on `PUMP` (back 0.30 to
  0.42 s, home 0.46 to 0.62 s; x`MATTOCK_GREASE` greased), the gun dipping 0.02 rad. A reload tips the muzzle up 0.22 rad to show
  the loading port underneath; each shell comes up from the belt in the left hand's pinch and seats at 0.72 of its step, when the
  owner's recording lands its clunk; from empty the rack runs on `EMPTY_RACK` (back 0.2 s, home 0.45 s into the 0.6 s).
- **Hands:** `gripR` on the pistol grip; `pumpL` on the forend's near flank, forward of its middle (`[-0.016, -0.033, -0.04]`), so
  the hand shows round the deep forend at the hip.
- **Heat:** `heatPerShot` 0.05 (times the 1.8 recoil: about the pump's 0.09 a shot). 0.14 turned the whole barrel red in one shot.
- **Sandbox:** `?sandbox=viewmodels&view=inspect` now dresses the model as it rests (its clip at rest, only `&mods=a,b` fitted;
  `&raw=1` shows every part at once as before), so a stray mod part or a hand's shell no longer shows on a bare gun.

## The Tacker (`models/tacker.ts`, 2026-12-03)

Compact futuristic raw metal-and-polymer machine pistol (~37.3k visible tris / ~52.7k total with mods, 29 draws) matched to `tools/out/machine-pistol/concepts-v3/hero-bare-left.jpg`: gleaming brushed steel (`SILVER` `0x8e96a0`, `rough: 0.22, metal: 0.92, Kind.brushed` + darker `SILVER_CHEEK` `0x7a828c` for machined panel contrast — rich reflections without blowing out near-white in the shop studio), matte black polymer (`POLYMER`, `GRIP_STIPPLE`), and dark machined steel small parts (`STEEL_DARK`). Zero blue/cyan accents, zero bare-gun emissives, and zero digital round counter.

- **Receiver, carry handle & hook charger:** beveled extruded brushed-steel upper receiver with raised stepped rear cheek armor, recessed machined seams, hex pins, a chamfered nose block with an exposed short dark threaded barrel (`MUZZLE_BARREL = -0.205`), and a 2x2 slotted matte-black handguard with front top picatinny strip. The thick beveled carry handle has rounded outer corners, a large smooth elongated window, smooth concave fillets at both ends, a flush dark anti-glare inlay on its rear slope (eliminating ADS skylight bloom while invisible from the side), and ultra-low-profile raw machined iron sights (hidden when `tackerDot` is fitted). Inside the carry-handle window sits ONLY the dark curved hook-shaped charging lever (`charge`, no T-shaped part) pulled straight back on empty reloads.
- **Chunky contoured grip, trigger guard & mags:** shorter, thicker organically lofted 3D pistol grip (`GRIP_RAKE = 0.34`, ~19.5 deg rearward sweep, ~60 mm deep palm swell) with pronounced front finger undercut, concave rear beavertail, smooth front/back straps, and raised framed stippled side panels with a real 3D tactile grid of molded stipple studs that read at a glance, paired with a generously radiused U-profile trigger guard. Grip-fed magazines sit strictly inside the contoured grip (`[-GRIP_RAKE, 0, 0]`): near-flush 30-rd baseplate (`magStd`), clearly longer 45-rd stick magazine with brass witness slots (`magExt`), plus color-coded ammo collars (`ammoAp`/`ammoHp`/`ammoPlusP`), a deeper polished-steel needle cassette (`ammoNeedle`, `tackerNeedle`: three bright steel darts, points forward, in a black window on each flank; reads with both magazines), flared magwell (`magwell`), custom angular vented suppressor (`can`, `muzzleCan`), twin-chamber compensator (`comp`, `muzzleComp`), low-profile open reflex sight (`dot`), side-rail weapon light (`light`), under-rail laser module (`lam`), and shared ballistic riot shield (`tackerShield`).
- **Always-fitted collapsed stock & Extending stock mod (`tackerStock`):** the twin-rail skeletal stock (`stock` -> `stockMount` + `stockSlide`) is ALWAYS fitted and visible on every gun (base first person, left akimbo twin, and shop studio), driven identically in `dressTacker` and `clip`. Its look is the one the owner picked (commit 6c510fe5): a silver yoke tying the rails together, a skeletal silver leg and a dark six-rib rubber butt plate (`z ≈ +0.127`, `y = -0.044..+0.042`) standing just behind the receiver.
  - **Collapsed (no stock mod):** rails (`z = -0.116..+0.116`, `x = ±0.0213`, `y = 0.036`) lie along the receiver sides and the butt plate stands behind the rear of the receiver, 28 mm from the grip hand at its nearest in every one-handed hold, through a full-auto burst and both reloads. The only contact anywhere is the off hand's fingers resting about 1.5 mm onto the side rails while it grips over the receiver for the empty-reload charging pull, as deep as they press into the receiver itself.
  - **Extended** (`tackerStock`, on every gun: alone, both akimbo guns, and with the shield): the rails and butt plate slide 21.8 cm rearward (`STOCK_EXTEND = 0.218`; the rail fronts stay 1.4 cm inside the `stockMount` guide blocks). With akimbo or the shield the extended stocks run back under the forearms and out of frame.
- **Holds (owner, 2026-12-03: no two-handed "teacup" support):** `def.left` is `null`, the rig's one-handed mechanism (as melee), so no off hand is drawn unless the clip asks for one.
  - **One-handed (no stock mod, no akimbo, no shield):** the right hand on the grip exactly as the right akimbo gun, and the gun in the right akimbo gun's place (`AKIMBO_X = 0.045`, `AKIMBO_Y = -0.015`, `AKIMBO_YAW = -0.1`, the rig's akimbo push in `composeGun`), faded out as the sights come up so ADS stays centred. The off hand is out of view at the hip and aimed.
  - **Rifle hold (stock mod, no akimbo, no shield):** stock at the shoulder, support hand wrapped under the slotted handguard like a rifle (`forendL`, `model.support` at `[0, -0.014, -0.102]`, `HANDS.support`). The old fold-down front grip is removed.
  - **Akimbo:** the shared one-handed grip on each gun, unchanged. **Riot shield:** the off arm carries the shield (`animateRiotShield`), the Tacker one-handed in the standard pistol place.
  - **Grip hand:** `gripR` contact `[0.0205, -0.052, 0.060]`, side `[0, -0.943, 0.333]` (the grip's 19.5 degree rake), fingers `[-0.3, -0.25, -0.92]`, the shared pistol-grip wrap.
- **Clip:** zero roll recoil (`roll: 0`); magazines drop and seat straight along the raked grip axis, and an empty reload reaches the left hand up into the carry-handle window to pull the dark curved hook charging lever straight back (`chargeHold`), in the one-handed holds the off hand starts and ends at the off-screen `pouchL` anchor (in view only for the magazine and the charger); in the rifle hold it returns to `forendL`.

## Harrow 2.0 (`models/harrow.ts`, 2026-12-03)

Complete Spine v2 rebuild of the Harrow battle rifle. Replaces the earlier 9.6k placeholder with polished deep blued steel (`BLUED`: `0x202736`, rough 0.17, metal 0.96, wear 0.16), and walnut furniture. The Furniture slot (`harrowGreen` or `harrowBlack`) changes the grip, standard stock panels and standard, short or long handguard to polymer. The SD handguard always stays black polymer.

- **Silhouette & receiver:** Welded stamped receiver with stepped side ribs, one-window riveted sheet-steel carry handle with top optic channel and rear peep aperture + windage drum, hooded ring front sight with tritium bead, left-side forward G3 cocking tube and non-reciprocating charging handle, walnut pistol grip, one-piece walnut stock (`stockStd`, `walnutStock` in `models/harrowStocks.ts`: a high comb falling gently to the heel, a slim wrist, a belly sweeping to a deep toe; only the butt plate and sling loop are metal, in `stockStdMetal`; until 2026-12-27 it had a steel frame, which the owner took for half a folding stock), flat slab-sided Galil-style walnut handguard (`barrelStd`), straight 24-round ribbed box mag (`magStd`), and Vietnam M16A1 open three-prong flash hider (`muzzleStd`).
- **Carry-handle optics:** `reddot`, `harrowHolo`, and `harrowAcog` mount directly in the carry handle's top channel (`OPTIC_AT`) and are listed before barrels in `def.mods` so optic ADS height overrides barrel iron sights; front sight tritium glow turns off whenever any optic is fitted.
- **Mod builds (first person + shop studio via `dressModel`):**
  - *Short barrel* (`harrowShort`): sculpted MP5 Navy wide walnut handguard (`shortNavy`) with upward belly taper, upper finger groove, flared hand-stop chin, front pin boss, chunky barrel, and heavy trunnion.
  - *Short barrel + suppressor* (`harrowShort` + `harrowCan`): since 2026-12-03 the short Navy forend stays and the regular can (`canRegular`) sits on the short barrel's muzzle (the muzzle mount moves back `SHORT_SHIFT`); there is no automatic MP5SD swap any more.
  - *SD barrel* (`harrowSd`, `barrelSd`, its own barrel-slot mod since 2026-12-03): a slim 14-rib cylindrical **black** polymer shroud (`SD_POLY` `0x1f2124`, stipple ribs, `SD_DARK` grooves) with a fat integral dark-steel can out of the front, from `SD_START` -0.358 to `SD_END` -0.563: 0.19 m past the shroud's bezel where the first MP5SD can ran 0.271 m (30% shorter). It hides `barrelStd` and the whole `muzzleMount` (it takes no muzzle device), aims and moves the charging track, light and laser as the short barrel, and fires from `muzzleSd`.
  - *Long barrel* (`harrowLong`, `barrelLong`): slotted walnut upper shroud (4 horizontal slots + 4 slanted front gills), ribbed lower handguard, bottom rail, long cocking tube, and shifted light/laser mounts (`z -0.14`).
  - *Suppressor* (`harrowCan`, `canRegular`): blued-steel suppressor with octagonal mounting collar (`muzzleCan`, shifting automatically with `barrelLong`).
  - *Muzzle brake* (`harrowBrake`, `brake`): Spine v2 ported tank-style brake (`muzzleBrake`).
  - *Extended mag* (`harrowMag`, `magExt`): longer 40-round ribbed steel mag, straight for its upper half and bent 15 degrees toward the foot (never a full banana: owner, 2026-12-27).
  - *Folding stock* (`harrowStock`, `stockFold`): unfolded Swedish AK5 tubular steel skeleton stock with folding hinge knuckle and ribbed buttpad.
  - *Polymer stock* (`harrowPoly`, `stockPoly`, `polymerStock` in `models/harrowStocks.ts`; 2026-12-03, from the owner's reference picture; since 2026-12-27 it brings the receiver's end cap, see below): a matte black moulded body (`POLY_STOCK` `0x18191c`) whose top carries the end cap's shoulder down in one curve to a long flat comb (y 0.0435, level from z 0.206) and whose underside runs level under the cap's steel tongues, then down at an angle to the butt, a separate wider rubber butt pad (0.038 wide against the body's 0.035) with 26 grooves across its raked rear face, two recessed bolt heads a side near the butt and a sling loop on the right. Runs z 0.154 to 0.4215 behind its cap, as long as the walnut stock. Hides `stockStd`.
  - *Integrated sight* (`harrowIsight`, part `isight`, `integratedSight` + `isightLens`; 2026-12-03, reshaped the same day from a full-length tube on the handle to the owner's reference pictures): a compact 3x scope housed at the carry handle's back, looking forward through a round hole in the handle's front post. The line of sight (`IS_Y` 0.096) runs at the height of the handle's window, so it crosses the open window and the post's hole (radius `IS_HOLE_R` 6.2 mm, chamfered rim). The handle is the plain arch (same profile) with its front post cut around the line of sight and a slanted boss set in the cut, 1 mm proud all round; the boss is a front prism inside `Mesher.sheared` (Z moves with Y), so it leans with the post while its bore runs straight along Z. At the back a steel housing in the receiver's brushed `NITRIDE` (42 mm wide, deck to y 0.1235, 9 mm over the handle's top; z 0.034 to 0.086) with a chamfer across its top front, raised side panels (darker `COMP_NITRIDE`) and screws; the handle's top bar runs forward out of its front face. Its front face holds the blue-tinted objective (black bezel) on the line of sight; on the chamfer above sits a small round window with dark red glass and a thin red-orange glint (glow `isightGlint`, dark once `a.aim` > 0.6: glows are not masked inside the eyepiece's circle and it would show through the 3x picture). Behind the housing a cradle holds the short scope tube (cradle and tube in `COMP_NITRIDE`, so the unit reads apart from the receiver) with two raised flats, a five-rib cap, a small rubber eyecup (outer 17 mm) and the eyepiece glass at z 0.117. Steel, not black (owner, 2026-12-03; the first build was matte black polymer): it matches the handle and receiver; the darker steel of the cradle, panels and tube and the black objective bezel keep it from melting into the receiver. Eyecup stays rubber. Fitted, it hides the plain arch (`handleArch`), the handle's optic rail (`handleRail`) and the whole rear sight, tower, drums, ears and peep (`rearSight`): no iron sights with it. It also hides every barrel's front sight pedestal, hood, post and tritium dot (parts `frontSightStd`, `frontSightShort`, `frontSightSd`, `frontSightLong`, nested in each barrel; owner, 2026-12-03: they stood in its line of sight); the clamp block, web and cocking-tube sleeve under them stay. Heat glow: only the barrels and muzzle pieces carry the heat tag (`BARREL_STEEL`); the cocking tube above uses `TUBE_STEEL`, the same steel without it, since a roller-delayed gun runs no hot gas there (owner, 2026-12-03). ADS: eyepiece glass at z 0.117, clear radius 13.5 mm, eye 54 mm behind the glass: the same angle as the ACOG's, so the circle fills the same share of the screen. `eyepieceShade` (optics.ts, shared with the ACOG) puts the dark rim on the glass and the `isightEye` socket for the mask. The reticle is a 1024 px canvas (`reticle.ts`, `holdoverReticle`) on a disc 4.5 mm ahead of the glass, sized so its edge meets the eyepiece's: a red inner cross to 16 with ticks and numbers every 4, black outer arms to 24, a thin black line up to the rim, and five rows of holdover dots under the centre, each wider than the one above. Numbers only. The front sight's tritium goes dark under it (`clip`). `harrowStockSight.test.ts` casts rays along the line of sight (axis and a 4 mm ring) to prove the hole is clear and the plain post is solid there.
  - *Flat Top* (`harrowFlatTop`, part `flatTop`; 2026-12-27): the handle goes whole (`handleFeet`, `handleArch`, `handleRail`, `rearSight`) and so does every barrel's tall front post (`frontSight*`), whatever is fitted. In their place a low chamfered `NITRIDE` plate on the deck with a rail on it, its top at y 0.0846 against the handle's 0.1145. `alsoMoves` drops the red dot, the holo and the ACOG by `FLAT_OPTIC_DY` (33.3 mm), aim and all (`movedSight`). Bare, it aims through its own flip-up irons on one line at `FLAT_SIGHT_Y` 0.107 (the handle's is 0.1245): a round peep leaf on a rail clamp (`flatRearSight`) and, on the front collar of whichever barrel is on, a leaf of two wings round a post with the tritium dot (`flatFrontStd`, `Short`, `Sd`, `Long`). Those irons sit inside parts the mod shows (`flatRear`, `frontFlat*`) and each optic hides them (`FLAT_IRONS`), so no hook is needed. Its look stands after the optics and before the barrels in `def.mods`, so its line wins over the barrels'. Pictures: `tools/scripts/harrow-live.mjs` (range), `harrow-shop.mjs` (Procurement), `harrow-flat-top.mjs` (sandbox; it sometimes shoots before every part is drawn, so trust the range).
  - *Conversions, vented forend and stocks* (`models/harrowKits.ts`, `harrowSlim.ts`, `harrowStocks.ts`; stations and finishes shared through `models/harrowParts.ts`; 2026-12-27, reshaped the same day from reference pictures after the owner played it). The receiver is a part, `recvStd`, and each conversion brings its own on the same stations (deck, port, trunnion, end cap, trigger, well centre), so every handle, barrel and stock fits all three:
    - `recv9`: near-black pressed steel (`GUNMETAL`), as tall as the handguard before it and stepped in three (narrow rounded top, a ledge with a long channel, a flat lower wall), a short well with an embossed panel tight against a deep one-piece trigger housing. The first try was a bare round tube with gaps either side of the well: too thin, and it read as another gun.
    - `recv556`: one soft-edged dark polymer moulding with ribbed panels, the well moulded in, a deep guard.
    - **`dressHarrow` (`ViewDef.dress`, the `DRESS` table) picks what depends on the calibre or the stock:** the top's finish (`shells()`: `<name>Steel`, `Dark`, `Poly`), the sights' and steel stocks' (`bright()`: `<name>Bright`, `Dark`), big or slim metal (`<name>Big`, `Slim`: collars, barrels, brake, can), the handguard's size (`<name>762`, `9`) and the receiver's end cap. Two mods cannot each show one shared part through `also` (the one that is off hides it again), hence the table.
    - Slim metal (`harrowSlim.ts`) goes with both conversions: barrels 17 mm across for 20 to 26, slim collars, prongs on the 5.56, a bare three-lug muzzle on the 9 mm. The 9 mm also has its own handguard for every barrel (`stdOwn9` slab, `shortOwn9` sculpted, `longOwn9` slotted, `sd9` shroud and can), each drawn for the size and in every furniture finish, and brings the light and laser in 6 mm.
    - Magazines sit inside `magStd` and `magExt` by calibre (`magStd762`, `magStd9`, `magStd556`...), so the extended magazine and the conversions never need to know of each other. The 9 mm's is a slim steel curve; the 5.56's is clear, its rounds in parts of five that go as the gun fires and come back with the new magazine (`showClearRounds`). Rounds and floorplates lie square to the curve (`rake`).
    - `ventedForend`: `forend<Std|Short|Long>` each inside its barrel, in place of that barrel's handguard, cocking tube and front collar, in `762` and `9`. A tall slab creased along the middle (`CREASE_Y`), flanks leaning in to a flat roof the sights stand on, a row of small slots under the roof, a face raked `FACE_RAKE`, a foot rail, and a seam that runs back over the receiver. Only the barrel comes out of it. The left flank is open along the cocking handle's travel; `foldHandle` lays the handle flat in there and swings it out for the hand in the empty reload. Black, or green with the green furniture.
    - **One hole to a panel:** a flat panel with a long row of slots on one line comes out of `Mesher.side` with most of them filled by a sliver of a triangle (earcut). `ventedForend` cuts its flanks in bays, and `harrowConversions.test.ts` counts the open slots with rays.
    - The pistol grip (`pistolGrip`, `models/harrowGrip.ts`, on every Harrow since 2026-12-27; the owner found the flat ribbed slab "a little silly"): one lofted moulding, a tang under the receiver, a hollow for the web of the hand, a neck, a body leaning back about 25 degrees, a lip round a foot cut square to the lean, a screw through each side. Smooth walnut on a steel foot, or stippled polymer with its own lip. The front edge stayed where the fingers close, so `gripR` did not move.
    - The 9 mm's own irons on the Flat Top (`models/harrowSights.ts`, parts `flatRearSightDrum` and `flatFront<barrel>Drum`, picked by `DRESS`; the owner's picture, 2026-12-27: with the 9 mm and the Flat Top, nothing else): a hollow checkered drum leaning forward between the base's two raised walls, an open channel behind it, a 4.4 mm-radius peep hole through its wall, and a deep double-ribbed tunnel round the front post. Same sight line as the flip-up irons the 7.62 and the 5.56 keep (`flatRearSightBright`, `Dark`).
    - Stocks with their own end cap: `stockPoly` (a dark steel cap, two pins, a steel tongue back along each lower flank, the moulding taking over half way down the shoulder) and `stockSkeleton` (polymer cap, a hinge down the right, an open frame with a small and a big window, a lower arm sweeping to a deep toe). The cap is a sleeve over the back of the receiver from z 0.1165; (the conversions' own caps, `rearCap`, close to a collar round the neck of the walnut and folding stocks); behind it every section comes from one smooth curve (`fall`), so the top line drops ONCE from the receiver to the comb with no level neck between (the owner sent a photo: a cap and a neck that each fell made "a double hump"; a test counts the falls); the receiver's own (`cap762`, `cap9`, `cap556`) comes off.
    - The bare sandbox page can drop whole parts from one frame to the next in headless Chromium at large sizes. The game does not: 12 stills of a frozen moment were identical (`FLAT_REPEAT` in `tools/scripts/harrow-live.mjs`). Shop pictures: `SHOP_BUILDS` in `tools/scripts/harrow-shop.mjs`.
  - *Tuned bolt* (`harrowBolt`): gleaming fluted chrome bolt carrier (`boltTuned`) visible in the right ejection port, oversized knurled stainless left charging handle (`chargeTuned`), and stainless deflector/takedown hardware (`boltHardware`).
- **Animations (`clip`):** Draw and firing keep zero roll and yaw. Both reloads pitch up around the firing palm and ease into a 16° right roll with zero yaw, returning level before the front settles. Empty reload (1.35 s) runs the full MP5/G3 sequence: pinch & pull forward charging handle back, flick up into the HK lock notch (`chargePivot`), swap magazine, turn the glove edge-on (`chargeSlapReady`), then sweep through `chargeSlapHit` at peak speed. The fingers stay together through `chargeSlapThrough` as the wrist arcs down and out before returning to `gripL`. Tactical reload (1.053 s) runs a clean brisk mag swap. Unsuppressed `harrowShort` adds a punchy straight-back/pitch concussive jolt without roll (none with the can or the SD barrel).
- **Proof captures:** `tools/out/harrow2/` (30 dpr-2 1440×900 FP/ADS/studio/inspect stills + 4 motion sheets: `sheet-reload-empty.png`, `sheet-reload-tac.png`, `sheet-fire-base.png`, `sheet-fire-short.png`, plus `coop-fx/`).

## The Furrow (`models/furrow.ts`, 2026-12-04)

A long infantry bolt rifle of the world-war era, our own design, key 4. Frame as the Awl's: origin at the top of the wrist where
the right hand closes, −Z forward, bore `BORE` 0.042 above it. Spec and finish line: `docs/proposals/furrow-rifle.md` (sections 6,
9, 10).

- **Form.** One-piece walnut stock lofted from cross-section rings (`stockRing`: oval at the wrist and butt, flat shoulders under
  the action, a shallow finger groove each side from z −0.33 to −0.18), a walnut upper handguard arched over the barrel
  (z −0.26 to −0.56), two blued bands (lower with its sling swivel at −0.42), a blued nose cap (−0.645 to −0.66) with a T-section
  lug under it, a steel butt plate with a bright worn rim and a heel tang. Receiver: a turned front ring, open top between a
  scalloped left wall and a lower right wall, the bolt riding through it, a rear bridge with a slotted clip guide (ears top at
  y 0.0596, under the sight line), floor plate, trigger guard with its bow cut out. Lathe barrel stepped from Ø 28 to Ø 17 mm.
  Battle-zero tangent irons: a folded horizontal leaf resting flat along its curved ramp at z −0.258..−0.231 with a central
  slider slot, plain range ticks (no numerals), front hinge pin, and knurled range slider near the hinge; across its rear end
  (z −0.235) sits a compact 22 mm notch head of two convex ears whose flat tops sit on the sight line (`SIGHT_H` 25 mm over the
  bore) round a 4.0 mm U-notch (a concave notch outline's cap fills the notch, as the Mattock found). Compact front post 2.6 mm
  at the tip (`POST_H` 26 mm) on a low sculpted ramp under a round hood at z −0.755; the cut-down's low brazed block and bright
  bead stand to the same line. Bright bolt, handle turned well down,
  Ø 22 mm knob at `BORE` − 29 mm; the cocking piece is dark steel so it does not flare under the eye when aimed.
- **Finishes.** Walnut `0x85522f` (rough 0.6, `Kind.wood` grain along the stock), darker walnut in the grooves, blued steel,
  bright brushed steel, dark steel for screws and swivels; brass only on cartridges and the scope drum; pale raw wood and bare
  steel on the cut-down's sawn ends; cloth tape on its stub grip. No glow: the scope reticle uses a black `stadia` material.
- **Parts.** `foreStd`, `buttStd`, `barrelStd`, `barrelTip`, `bolt` (lifts 1.05 rad, runs 108 mm), `trigger`, `strip` with
  `rounds` inside it, `round`; mods `bayonet` (`furrowBayonet`, blade −0.775 to −1.175), `longBarrel` (`furrowLong`, hides
  `barrelTip`, moves the bayonet −0.16), `sawn` (`furrowSawn`, hides the standard fore-end, butt and barrels), `scope` with
  `scopeFront` (`furrowScope`, 24 mm left of the bore and 52 above, so the strip still loads; built on `acog()`'s pattern).
  Lengths from the visible bounds: 1,110 mm plain, 1,270 long, 471 cut-down, 1,505 with the bayonet, blade 400.
- **Aim.** `sight` the post tip `[0, BORE + POST_H, −0.755]`, `rear` the notch `[0, BORE + SIGHT_H, −0.235]`; every barrel's
  `relief` is `EYE_Z` (0.22, cheek weld on the comb) minus its post's z: 0.975 plain, 1.135 long, 0.565 cut-down. The scope
  has its own `sight` and `relief`. Keeping the folded tangent leaf at 25 mm over the bore (`POST_H` 26 mm) clears the clip
  guide ears and action cleanly with the bolt handle turned down and cocking piece darkened, while `EYE_Z` 0.22 keeps the 4.0 mm
  U-notch and hooded post large and crisp in ADS without turning the rear sight into a vertical ladder.
- **Hands.** `gripR` round the wrist (`pullTrigger`); `gripL` is the shared `model.support` under the fore-end at z −0.32
  (`HANDS.support`; the first build's own support pose stood the thumb straight up; forward of the rear sight so its fingers
  stay under the notch when aimed). Cut-down: `gripLSawn` at z −0.26, `gripRSawn` on the taped stub. `boltHold` on the knob
  (rides `bolt`, the Awl's frame). `stripHold` and `roundHold` hold the strip and a round from their left side, palm toward them
  and fingers up and forward (`model.grasp`), so the forearm comes in from below and the brass faces the eye; `stripPush` rides
  `rounds` down.
- **Clip.** Rifle handling uses position and pitch only. Bolt cycle on `boltPose` (lift
  0.085–0.20, pull to 0.34, push 0.47–0.62, lock 0.66–0.76 s). Strip reload: bolt open by 0.14 and the hand back by 0.18; left
  hand to the pouch 0.20–0.245 and on the strip by 0.27, carried in to seat at 0.39; rounds down 50 mm 0.44–0.60; bolt shut at
  0.79, the empty strip knocked up and right and hidden by 0.90. Both reloads carry the rifle 10 cm toward the middle, 4.5 cm
  down, 5 cm nearer and 0.22 rad muzzle-down (`LOAD_*`), so the eye looks down into the open action. Single rounds read
  `reloadShells`, `reloadStart`, `reloadStep`; each round shows only once it is in the fingers and is carried nose-up so its
  length shows.
- **Bayonet.** `models/furrowBlade.ts` uses the forward-facing silhouettes in the owner's December 12 references.
  The rig blends `Anim.bayonet` from `Weapons.bayonetUp` over 0.22 s in either direction. The left glove changes between
  `gripL` and `gripLBlade` while the right stays on `gripR`. The sleeve stays anchored through the high parry.
  Guard, parry and thrust poses add no yaw or roll. In guard the rig amplifies the pitch and yaw springs on turns.
  This extra lag fades out before contact and returns during recovery. The three stabs use `stab`, `stab2`
  and `heavyThrust`. The second jab comes in high and the drive starts low. Strafe presses load a mirrored
  cut from the selected side. The heavy cuts carry the tip farther through contact and spend less time
  on the initial pickup when already wound up. Both cuts and the floor chop use `swordCut.ts`
  to keep the edge leading. The hands slow first while the tip carries through for another 49 ms on the hook
  and 67 ms on the chop. The fore-end turns in the support palm during the hook. The blade rests
  above and right of the reticle and crosses it on live frames. On a body hit, the victim's depth pass preserves
  its screen silhouette while bringing distant contacts into blade reach. The mask returns to true depth as the
  hands pull away.
  The first part of the draw happens during the press, including a short tap. The jab and drive build speed
  into the contact frame. A miss coasts past it, a hard hit kicks back and a body hit takes over the
  remaining travel. The grip starts back before the tip lifts. Keep the original contact times when adjusting these curves.
  Review the combo with `FS_DO=blade` and `--frames 118 --every 16` using the motion-sheet script below.
  The opening tap starts 60 ms before the first swing. Use `--frames 130 --every 32` for the full sequence
  and add `FS_MODS=furrowScope,furrowLong` to check the longer silhouette.
- **A trap found here:** the rig calls the def's `dress` on the live model every frame after the clip. The first build's `dress`
  hid the strip and rounds, so no reload ever showed them. `dress` now leaves the live root alone (only the shop's and dropped
  copies hide them), and `furrow.test.ts` steps the clip the way the rig does, `dress` after `animate`.
- **Cost.** 30,550 triangles built, 18 draws; drawn as issued 14,206 plain, 17,562 with the bayonet, 11,852 cut-down, 19,370
  scoped, 23,518 long + scope + bayonet.
- **Pictures.** `tools/scripts/furrow-vm.mjs` (stills S1–S23 and the contact sheet `sheet-model.png`, aimed offsets in its
  result) on `/?sandbox=viewmodels&manual=1&engine=1&weapon=furrow`; `tools/scripts/furrow-sheets.mjs` (`FS_DO=m1..m6`,
  `FS_MODS`) for `tools/sheet.mjs`. M1 calls `rig.cycle()` before `rig.fire()`, as `Weapons.ts` does for a bolt gun; M6 equips
  another gun first and wants a short window (`--frames 40`), the draw being 0.30 s.
## Auger viewmodel (`models/auger.ts`, 2026-12-04)

The AUGER is a real gun copied from photographs, the 20 mm Solothurn S-18/1000 anti-tank rifle, under another name (owner:
"model it to look exactly like the real rifle"). No markings, stamps or maker's name on it, and **no glow lines**: the real
one has none, so this is the one gun that leaves the house style there on purpose. The only lit thing is the telescope's
reticle, and that is unlit black. Plan and finish line: `docs/proposals/auger.md` section 6.

- **Size.** 2.05 m from the brake's face to the butt pad's tip (0.93 of the real 2.2 m): muzzle at z -1.569, butt at +0.480.
  The grip, guard and trigger are drawn at the model's origin with the grip's front 22 mm behind it, as on the other key 4
  guns, so the right hand sits the same. Everything else is measured from the photographs' datum and drawn under one shift
  (`Z0`, 16 mm): a point given to the rig (a socket, a sight) adds it. Change a station along the gun in datum numbers.
- **Muzzle to butt** (datum z): a plain cylinder of a brake 11.5 cm long and 3.3 cm across with five round holes drilled clean
  through it from flank to flank (one sees through them: the flanks are patches fitted round each hole, the top and bottom
  turned arcs, each hole has its own wall; `brake()`), behind a collar flared forward to a 4.6 cm rim; 72.5 cm of bare barrel
  (35 % of the gun), tapering from 4.2 cm to 2.9; the stepped mouth, a groove, a plain ring, the knurled collar, a flange and
  a plain ring (-0.682 to -0.516); the sleeve with the bipod's clamp at -0.464 (0.54 of the length from the muzzle); an
  octagonal front housing 8 cm tall (-0.389 to -0.150) with the latch lever on its top left; the rear box, 12.7 cm tall and
  6.8 wide with a wide chamfer along each top edge, to +0.378, the bore 4.5 cm above its underside; a riveted strip along the
  belly (30 on the right); the steel butt plate, the heel block with two lightening slots a side, and the black rubber pad,
  a beak hooked back and up, hollow down its back.
- **Right flank:** a long shallow recess with the ratchet's cover plate, the ejection window (-0.138 to +0.094) with its dust
  cover standing open flat out from the top edge, the cocking piece in it (part `bolt`), and the crank: a round hub at
  +0.308, a flat arm lying forward 11.9 cm, a black mushroom knob (part `crank`, bodies `crankStd` and `crankGeared`). A
  knurled cup on the hinge pin at the box's top front corner.
- **Left flank:** the well block standing 2.2 cm out and hanging 2.8 cm below the belly, the magazine catch and its spring
  behind it, and the optical sight: a faceted body flush with the box's top over the magazine, the objective tube out of its
  front with a flip-up ring on a hinge, a black-painted eyepiece cone behind (part `eyepiece`). Along its top the open
  sights' furniture: a latch bar, the range drum, the elevation knob with a small aged-brass cap, the slide and scale, the
  rack. **The eyepiece is hidden once the gun is aimed through the open sights** (the clip, from `a.aim` at 0.85, where the
  rig hides a scope's tube): it sits 4 cm under the sight line a hand's width from the eye, and drawn it was a black dome
  over the bottom of the screen. With the telescope fitted it stays (the eyecup is on it). Do not move the eye back
  instead: at a longer `relief` the whole cone and the magazine come into the picture.
- **Magazine** (part `mag`): a flat steel box out of the left flank, 23.5 cm along the bore, reaching 20 cm from the gun's
  middle, ten pressed ribs across its top and underside, its outer end raked and its back edge slanted. Its inner end,
  inside the gun until it is out, is open between two lips with two rounds showing (`r0`, `r1`: long belted brass cases).
  Round `r0` is drawn while the magazine in view has one round, `r1` while it has two: the gun's count, or the fresh
  magazine's once that is the one in view (`min(magSize, mag + reserve)`). Each round carries its own bullets (`tipStd`,
  `tipTungsten`, `tipScab` on `r0`; the same names with a `1` on `r1`), so a hidden round takes its bullet with it. The
  rounds are inside the gun while the magazine is, so a special load also shows as a thin band of its colour along the top
  lip of the magazine's outer end, over the edge (parts `bandTungsten`, blue, and `bandScab`, yellow; main agent's ruling,
  2026-12-04: an ammunition cue, not a marking). It reads from above in the hands and from the flank in the shop.
- **Under it:** the trigger plate (a strip raked down from a pin under the front housing into a deep wedge), a thin stamped
  guard, a walnut-brown composition grip grooved all round (sixteen grooves, raked back 15 degrees, 10.4 cm below the belly:
  0.8 of the rear box's height, as the levelled right-side photograph measures; a slight flare at the heel), the monopod
  (part `monopod`: a clevis, a screw post with a knurled sleeve, a dish foot 18.7 cm below the belly).
- **Bipod** (part `bipod`, legs `legL` and `legR`, feet the size of a saucer on ball joints): at rest it is folded **forward**
  under the collars with the legs together; `a.charge` (the brace, mod `augerBipod`) swings it down a quarter turn and
  spreads the legs 0.5 rad. The spade feet are parts `spades` and `spadesR`, one under each dish. Forward, not back along
  the body as the plan first had it: back, the legs would lie through the trigger plate and the left hand.
- **Sights.** Open: the post in the flip-up ring (`frontPost`) seen through a thin ring leaf at the back of the rack
  (`rearLeaf`), 28.8 cm apart on a level line 7.75 cm left of the bore and 2.5 cm over the box's top; `relief` 0.4. The
  telescope (mod `augerScope`) is the sight body the gun always wears, fitted out: part `scope` adds a rubber eyecup over the
  cone with the eye lens and a three-post reticle, and `scopeInner` a hood on the objective (hidden once aimed). The socket
  `scopeEye` and the eyepiece's dark rim come from `eyepieceShade`. Fitted, `def.dress` folds the ring leaf forward, in the
  hands and on a resting copy.
- **Finishes** (redone 2026-12-04 after the look check: the first set read as flat violet in the game's cold light and as a
  dark shape in the shop). The body is a neutral near-black steel (`BLUE`, 0x4b4b4f, low metalness so the studio's lights
  land on it, the kit's `satin` kind so flat faces do not read as cast) with next to no edge wear (0.1: at more, every edge
  drew a pale line like an outline). The polished plates carry a faint brown-plum patina (`BLUE_BRIGHT`); keep it faint, at
  more they read as brown rectangles stuck on. Along each top chamfer the bluing is worn to grey steel (`EDGE_STEEL`, matte:
  it is the surface most seen in first person and a bright one reads as chrome). The barrel is the glossiest part and a
  step brighter than the body (`BARREL`); a bright ring behind the brake (`RING`); the knurled collar a light matte grey
  (`KNURL`); small parts `WORN` and `WORN_DARK`; a dull grey phosphate on the magazine; walnut-brown composition; black
  knobs and rubber. Brass on the rounds; aged brass (`AGED_BRASS`) on the oiler cap and the elevation knob's small cap. In
  the shop's studio (side on, zoom 1.5) the band round the gun now averages 13.1 against the Sabot's 13.0 and the
  Autocannon's 15.6, its brightest pixel 253 (it was 12.2 and 193).
- **Hands.** Right on the grip (`gripR`), finger on the trigger. Left under the front housing just behind the sleeve
  (`gripL`, the shared `model.support` frame), palm up, thumb up the left side: ahead of the magazine, which fills the left
  flank at the grip, and between the trigger plate's tip and the bipod's lug. `magHold` is under the magazine's outer half;
  `crankHold` is on `crankGrip`, the knob's own frame, which the clip turns back by the crank's angle so a hand on the knob
  keeps its wrist while the arm swings; the hand takes the knob from above and outboard, as a door knob is taken, closed
  round it (`HANDS.crank`, added for it).
- **Shot** (0.7 s apart; `augerBarrel`, `augerBolt`, `augerHit`). Part `barrel` (the bare run, the flared collar and the
  brake; the stepped collars stay, as a short-recoil barrel slides in its sleeve) runs 6 cm back into the collar's mouth
  inside 0.02 s, holds to 0.08, is home by 0.26 and overshoots a touch to 0.32. The bolt runs 12 cm back and forward in the
  window between 0.04 and 0.26 s. The gun is shoved 1.2 cm more into the shoulder with 0.012 rad of climb on top of the
  rig's spring (back 0.2, lift 0.02, pitch 0.09, omega 24, zeta 0.5, **no roll and no yaw**), and takes the barrel's two
  stops. Everything is home by 0.45 s. A shot barely heats the barrel (`heatPerShot` 0.04): it must not glow.
- **Reload** (`AUGER_RELOAD`, fractions of the reload, matched to the row's sounds). *From empty, 2.6 s:* the muzzle tips up
  0.12 rad and the gun comes a little right; the left hand takes the magazine straight out to the left and down out of view
  (0.12 to 0.30, the sound at 0.14); a full one comes up the same way and in, seated at 0.54 with a knock (sound 0.52); the
  left hand is back under the gun by 0.62 and the right goes to the knob; the gun is drawn 15 cm left across the body, 16 cm
  forward and 5 cm up so the fist on the knob is in the picture; three strokes (0.64 to 0.70, 0.72 to 0.78, 0.80 to 0.86,
  the clicks at 0.66, 0.74, 0.82), each swinging the knob 1.4 rad up and back over the hub and down again and drawing the
  bolt a third of its run;
  the bolt is let go at 0.88 and is home by 0.93 (the slap at 0.9); the right hand is back on the grip by 1.0. *With a round
  chambered, 1.87 s:* the magazine only (out 0.17, in 0.74; sounds 0.19, 0.72), no crank, the right hand never leaves the
  grip. *Geared crank (mod `augerCrank`), 2.0 s:* magazine out 0.16, in 0.68, one stroke 0.74 to 0.84 that draws the whole
  bolt. Shoves and tips only: `gunR.y` and `gunR.z` stay 0 in all three.
- **Draw** (0.4 s): up from low right, the muzzle last.
- **Cost.** 45,152 triangles and 30 draws with every part built; 39,144 and 17 draws as issued; 42,716 and 24 with the
  telescope, the spades, the tungsten rounds and the geared crank all fitted. The test caps them at 60,000 built, 40,000 and
  22 draws as issued.
- **Tests:** `models/auger.test.ts` (the names the gameplay code is promised, the size and layout, the budget, the shot, the
  three reloads against the row's sounds, the rounds by the count, the eyepiece hidden when aimed, the ammunition bands).
- **Proof scripts:** `tools/scripts/auger-shots.mjs` (the ten fixed views and their contact sheet, hand and part close-ups;
  `AUGER_MODS` fits mods), `auger-recoil.mjs` and `auger-reload.mjs` (triggers for `tools/sheet.mjs`; `AUGER_RELOAD=empty|mag|geared`).
  The turntable stills are read off the canvas after compiling the scene's shaders: on the sandbox's own studio page a
  plain screenshot now and then shows a frame with whole parts missing.

## The Sprig (`models/sprig.ts`, 2026-12-04)

The plain service pistol on key 6: a faithful copy of the Glock 17 (third generation frame) by the owner's order, under another
name. Shape only: no logo, no maker's name, no markings, **no glow lines** (the one gun in the arsenal without them: the only
light on it is the sights' white paint, the reflex sight's dot, the laser and the lamp). Plan and finish line:
`docs/proposals/sprig.md`, section 6.

- **Traced, not designed.** Every outline is authored in real millimetres read off a side photograph (`mm(back, down)`: back from
  the slide's rear face, down from its top) and built at `K` = 0.00118 m a millimetre, 1.18 of life size like the Rivet. Built:
  0.245 muzzle to grip heel (real 202 mm, so 0.238), slide 0.220 (186 mm), 0.163 sights to floor plate (139 mm), slide 0.030
  wide, 0.037 across the grip, barrel 0.133, sight radius 0.197, front strap raked 21.8 degrees (`RAKE` 0.4). `sprig.test.ts`
  holds each within 3%.
- **Slide.** A core section (`core()`) in three lengths: the nose (open at the port's end, a plate just inside it is the port's
  front wall), the port (two open walls, no floor: the magazine's top round shows through it when the slide is back), and the rear
  (open at the breech, the breech face is its own plate). Open ends with a plate behind them keep the top one seamless plane. The
  flanks are plates standing `T` (1 mm) proud of the core, their top edge bevelled into the slide's chamfer; the right plate is cut
  for the port; the **seven rear grooves are real**, the ribs between them are six short plates and the groove floor is the core.
- **Barrel** (part `barrel`, pivot under its front): the tube, the chamber block and the steel hood that fills the port. The
  compensator and the suppressor are its children (`comp`, `can`), and so are the three muzzle sockets, so they stay still while
  the slide runs and tip with the barrel.
- **Frame.** The dust cover is a channel open at the top (`dustSection`) with the rail's groove down each flank and one cross slot
  (a shallower middle length); the recoil spring on its guide rod lies in it and shows from above when the slide is back. Behind it
  one `side` prism of the whole outline (`frameOutline`: beavertail, back strap, heel, toe, three finger grooves) at the frame's
  width, and a second, thicker one from the thumb rests down, which is the grip. Stipple panels, ribs across both straps, a lanyard
  hole through both. The trigger guard is its own narrower prism with a real opening.
- **Parts that move:** `slide`, `barrel`, `trigger` with `triggerBlade` in it (the safety blade stands proud and presses flush),
  `slideStop`, `magRelease`, `takedown`, `mag` (`magStd` and `magExt` are the two floor plates and the extension; `magRound` the
  round at its lips), `feedRound` (the round seen through the open port), `coverPlate` and `sear` on the slide's rear face.
- **Mods:** `sprigMag` (`magExt`, hides `magStd`; ~115 mm satin-polymer stick tube along the grip rake with twin-column witness holes and a compact floorplate square to the tube, ~0.126 m lower than the 17-round floor), `sprigCan`, `sprigComp`
  (`flip` 0.65), `sprigDot` (`openReflex` on the slide ahead of the rear sight, part `dot`), `sprigLam` (under the rail, clamped in
  its grooves), `sprigLight` (the shared lamp on the dust cover's left), `sprigMagwell`, `sprigSear` (a bare steel block 12 mm proud
  of the rear face with a selector pin and a slotted knob, **in place of** `coverPlate`), the shield (`buildRiotShield`, listed
  first), and a thin coloured band round the floor plate for each of `sprigAp`, `sprigHp`, `sprigPlusP`.
- **Budget:** 28,784 triangles with every part built (cap 30,000); as issued 11,412 (cap 16,000) in 14 draws (one glow layer,
  `sights`).
- **Hands:** `gripR` at `[0.0191, -0.064, 0.064]`, its side axis down the rake (`[0, -0.927, 0.375]`); `gripL`
  (`pistolSupport`) at `[-0.0295, -0.058, 0.058]`, a centimetre higher than the Rivet's so the support thumb lies along the frame
  over the trigger guard and under the slide stop; `magHold` (standard floor cup) and `magHoldExt` (lower-shaft stick grasp) on `mag`; `slideRackHold` on `slide` and its frame twin `slideRackLet` (slingshot pinch from behind the
  slide's tail: first finger on the left grooves, thumb on the right, nothing over the top).
- **Clip** (`clip`, `sprigSlide`, `SPRIG_VIEW`). As issued, never rolls and only yaws for the empty-reload rack staging and full-auto spasm.
  - *Auto Sear gangsta hold* (`sprigSear` without `sprigShield`): held one-handed (`a.left.base = null`) canted 45 degrees inward (`GANGSTA_ROLL = Math.PI / 4`, mirrored `-Math.PI / 4` on the akimbo left twin so both tilt inward symmetrically), lifted slightly in hipfire and sight-compensated in ADS so both the iron front dot and `sprigDot` stay centered on the eye line. Smoothly un-cants to level during reloads while the left hand rises from and returns to `pouchL`.
  - *Shot:* the slide is a function of `sinceFire`: full travel (0.052) by 10 ms, held to 14, home at 40. The barrel comes back
    4 mm and tips 2 degrees as the slide leaves it; the trigger and its blade press and reset; the muzzle flips 0.06 rad by 18 ms
    and is level by 0.14 s. Recoil spring `{ back 0.022, lift 0.008, pitch 0.11, yaw 0.012, roll 0, omega 40, zeta 0.55 }`.
  - *Empty:* the slide stops on the lock (0.047), the slide stop up 1.8 mm, the port open with no round under it; through a draw too.
  - *Full auto* (`Anim.frenzy` over 0, the Auto Sear's level): the return runs to 48 ms and stops 15% short until 60 ms after the
    last round, each round's stroke 90 to 100% by a hash of `a.shots`, so the slide is a blur that never sits still. Each round
    throws the gun somewhere new by the same hash (sideways up to 6 mm, up or down 5, back 4 to 10, pitch up to 0.07 more, yaw up
    to 0.035 either way, all scaled by the level), the whole gun rides 2 cm up over a burst, the wrists lag the gun by a frame
    (`HandCtl.nudge`), the support hand slips up to 4 mm and re-grips, the fingers clamp. Aimed, halved. The akimbo twin
    (`a.right.base === null`) draws other numbers, so the two guns never move together. No `Math.random`: a clip repeats.
  - *Reload from empty* (1.15 s), timed to the owner's recordings: release pressed 0.03, the magazine falls clear 0.07 to 0.22, the
    left hand brings a full one up 0.22 to 0.40, it seats at 0.50; the hand sweeps behind the heel and pinches the slide's rear
    grooves slingshot-style at 0.69 (`PINCH`), pulls the slide the last 5 mm from 0.74 to its stop at 0.764 and lets go
    (`slideRackLet`, fingers flung open into `SPRUNG`); the slide runs 55 mm from 0.776 and **slams home at 0.80** in plain view,
    the gun nods forward and rings twice to settle, hands home by 1.0. **The slide stop is never thumbed** (owner).
  - *Staging* (`present`): for the magazine the gun comes up and in with the muzzle high, so the well shows; for the rack (`RACK`)
    it stays up in front of the chest, closer, pitch +0.16 and yaw +0.62 (muzzle left, three-quarter profile, zero roll) so the
    slide's full run reads clearly above the pinching hand at its tail.
  - *Reload with a round in* (0.9 s): the magazine swap alone (release 0.035, in at 0.50, seated 0.63); the slide never moves.
  - *Extended 33-round stick reload* (`sprigMag`): both reloads lift and turn the pistol slightly 3/4 left (`present`) while the left hand grips around the long stick shaft (`magHoldExt`, `EXT_MAG_GRIP`), guiding it in from further out (`0.072 m` slide-in stroke) and driving it straight up into the well.
  - *Draw* (0.14 s): up from low on the right, held in close, punched out straight; a small settle.
- **Checks:** `tools/scripts/sprig-shots.mjs` (the twelve fixed views on one sheet; `SPRIG_SHEET=mods` the mod views;
  `SPRIG_SHEET=model` the model alone) and `tools/scripts/sprig-motion.mjs` (`SPRIG_SET=slide` the cycle in 4 ms steps; `rack` the empty reload's second half at 16 fixed fractions; `burst`,
  `akimbo`, `shot`, `lock`, `reload`, `swap`, `draw` as triggers for `tools/sheet.mjs`). Both use the game's renderer
  (`engine=1`) with the viewmodel's lights turned up for the look-checks: the sandbox's own lit studio left parts of this model
  undrawn at some camera angles, and one page load a model view is the safe way to turn the camera.

## The kicks' animations (kicks-and-parkour, 2026-12-05 and 06)

Every kick's leg pose is a pure function of its `KickFrame` in `kicks/ground.ts`, `air.ts` or `parkour.ts` (layout above), drawn by
`legs.ts`, with its camera and sounds as `cues` beside it. The nine laws of a kick (chamber seen, hold, snap, reach at
`impactAt`, hit load, no pop, gun clear, camera within its caps, limbs clear of the eye) are measured from the pose function by
`metrics.ts`; `laws.test.ts` holds every move in its family's `DONE` list to all nine. Today 21 moves are in `DONE` with 0
breaks; the stomp (kept as approved) and the dive kick (restored to its pre-job animation by the owner's choice) are not.

- **Ground** (Neon, `e91b36f46`, `37b8084a1`): the Sparta kick, ground knee, back kick, roundhouses, slide tackle, hop, and grounded
  side kick (`groundSideKick`, W + F) chamber, hold, snap out and take a hit load. `groundSideKick` shares the chambered side-kick
  animation (`sideKickAnim` in `air.ts`) with the support leg hidden and a slightly lower thrust target (`[0.00, -0.16, -1.24]`,
  50.0% across / 56.5% down). The leg sweep is its own `legSweepAnim`: drop and fold under the body (0 to 0.07 s), hold,
  shoot the leg out flat along the floor past 1.4 m from the hips (0.09 to 0.14), sweep it across 85 % of the screen with the sole
  skimming the floor (0.14 to 0.26), carry off the far lower corner and recover (to 0.32). Its camera is one held turn
  (`SWEEP_CAM`, `camTurn`: 25 degrees with the boot, 10 down) under its own law-8 caps.
- **Air** (Neon, `f99fa20db`, `d17704c98`): the flying side kick (blade of the foot leading), tornado, boost kick (heel first)
  and spring-off. **Chambered side kick (2026-12-10):** `flyingSideKick` (and `groundSideKick` in `ground.ts`) now run a 0.62 s
  timeline via `sideKickAnim`: LOAD 0.000–0.140 s (ease-out rise into a tight folded chamber: fold <= 0.40 m, knee angle <= 60°,
  sole/blade turned forward), COIL 0.140–0.200 s (knee rises ~1.8 cm while foot draws back ~2.5 cm), THRUST 0.200–0.245 s
  (dead-straight ease-in drive to full extension at `impactAt = 0.245 s` with zero foot roll and `kick_swing` at 0.200 s;
  `POSES.sideKick.thrust` `[0.04, -0.09, -1.30]` unchanged), hit recoil/hold (~0.37 s) or miss hold (~0.06 s), then re-chamber
  and drop out by 0.62 s; zero camera roll with a ~2° sink during load/coil. Uses `LawSpec.slow` marks and passes all 9 laws and
  60/144 fps smoothness (`air.test.ts`, `smooth.test.ts`, `laws.test.ts`). The flying knee is the owner's switch knee (`docs/proposals/flying-knee-sheet.md`): the left knee leads up, a
  quick switch, the higher right knee strikes with the shin turned out and the calf seen, a heavy dead stop, then a clean drop.
  Law 1 is read on the striking leg for it (`LawSpec.chamberLeg`); its 13 sheet checks are in `air.test.ts`.
  **Slowed (owner, 2026-12-06: "way too fast, you can't even see it", "like a stop-motion picture").** The live knee was 0.38 s
  long and hit at 0.08 s; each key pose got one or two frames at 60 fps, with frozen holds between (up to 38 % of the picture's
  height in one frame, right beside a still frame), and its camera cues were `cam` kicks (6 and 10 degrees landing in one
  frame). Now (`KNEE_TIMES`, `FLYING_KNEE`): the left knee rises from just under the picture to (35 %, 80 %) by 0.18 s, easing
  out, and floats up 2 % to 0.24; the switch (0.24 to 0.38) sweeps the left leg down and out of the bottom while the right knee
  drives up the last 0.22 m of its line from just under the bottom middle to (50 %, 64 %), its height easing in (`u ** 2.5`),
  in the picture for the last 70 ms and fastest at the hit (0.38). A hit knocks it back 0.05 m over 34 ms and holds it dead to
  0.52; a miss carries it about 3 % up the picture (an arc round the drive's start, so its reach does not grow) by 0.50. Then it
  goes back down its line out of the bottom by 0.695; the move is 0.70 s. The drive and the drop are set by their height on the
  picture and solved onto their 3D line (`onLineAtDown`), so their on-screen speed is what is written. The camera turns
  instead of kicking: 5 degrees down by 0.18 (`camTurn`), 8 up by the hit. The knee's own law marks (`LawSpec.slow`): hold up
  to 0.12 s, extension up to 0.13 s, path 0.18 m and peak speed 3.5 m/s at least, recoil within 0.22 s of the hit.
  `kicks/smooth.ts` measures any kick frame by frame on the 1440x900 picture (`smooth.test.ts`; `KICK_SMOOTH_PRINT=1` prints all):
  the knee's biggest frame outside its strike is 5.5 % at 60 fps and 2.3 % at 144, it moves every frame of every transition,
  and no frame is still beside a jump. Every other kick still snaps (15 to 54 % in a frame at 60 fps): that comes from each
  move's own hold-then-snap keys, which laws 2 and 3 ask for, not from `legs.ts`, `rig.ts` or `solve.ts` (sampled every frame).
  **Then 25 % faster (owner, 2026-12-06: "it's twice as slow now, it should be 25% faster").** Every time above divided by
  1.25, same poses and order: 0.56 s long, the left knee up by 0.144 and floating to the switch at 0.192, the switch 0.192 to
  0.304 (the right knee in the picture for its last 64 ms), the hit at 0.304, live to 0.448; a hit knocked back over 27 ms and
  held to 0.416, a miss carried on by 0.40; out of the bottom by 0.556. The camera turns are there by 0.144 and by the hit. The
  left knee's rise now eases out as `1 - (1 - r) ** 1.5` (was a square), so it comes into the picture at 5.5 % a frame at 60 fps
  instead of 6.7. The miss's drop moves 6.8 % a frame at 60 fps (2.8 at 144); only a drop that starts at full speed out of the
  hold could get under 6, so it keeps its ease-in and `smooth.test.ts` allows the knee 6.85. The law marks (`LawSpec.slow`) are
  unchanged and still pass.
- **Wall and parkour** (Neon, `a442b9e03`): the wall kick (`wallKickL` left leg with the wall on the right, `wallKickR` its mirror
  to under 1 mm) is a straight side kick to 1.09 m on the open side, a dead hold with the hit load, then a downward chopping
  sweep across the screen and off the far bottom corner. Its chop's camera turns 18.6 degrees with the sweep and 5.7 down
  (`WALL_CAM`, a held `camTurn`, under its own caps `WALL_CAPS`, 2026-12-06). Off a climb or a cling the legs stay tucked off the
  wall until 0.13 s. The dash kick, the vault kick (both feet over y -0.30 while within 0.7 m ahead) and the ledge kick (a low
  ankle hook at y -0.36, or a front push further in) close the family.
- **Where each man is struck** follows the drawn boot: the leg sweep, roundhouse and tornado build a bearing table from the pose
  function itself (`weapons/melee/kickArc.ts`, made the first time it is asked for, so a new animation changes it with nothing
  cached), and each man is struck when the boot crosses him (docs/notes/weapons.md).

The reel of every kick on the Test Range is `tools/scripts/kick-reel.mjs` (a `tools/clip.mjs` script, `REEL=1..4`, a chapter a
run, title cards and a camera that follows the kicked man drawn by the script, not the game).

## The execution katana (`execution.ts`, `katanaKit.ts`, `models/sword.ts`, `models/saya.ts`, 2026-12-05)

Piece E2 of the katana executions (`docs/proposals/katana-executions.md`, sections 4 and 5). The execution scenes' hand layer
(`ExecHands`) now holds a second Tachi (prop `katana`) and its sheath (prop `sheath`); `katanaKit.ts` is the maths a scene
uses to place them. The player's own katana is untouched: a still and an energy-blade swing of `/?sandbox=viewmodels&weapon=sword`
are pixel-identical before and after (0 pixels differ; the swing with `Math.random` re-seeded right before it, because every
object three.js creates draws a random id and the new props shift the seeded sequence the beam's flicker reads).

**New sockets on the Tachi** (empty transforms, on the player's model too, where nothing reads them):

| Socket | What |
|---|---|
| `gripRrev` | `gripR` turned end for end about the palm on the same 4 cm of hilt: the little finger at the guard, the blade leaving that side of the fist |
| `gripRturn` | `gripR` turned half a turn about the hilt's line (x and y negated): the palm on the hilt's other flat, the fingers wrapping toward the back. Holds an edge-down blade (2026-12-05, branch `katana/grips`) |
| `gripLturn` | `gripL` turned the same way, the fingers toward the edge as `gripR`'s are. Holds an edge-up blade; seen from `gripR` it is exactly the rise scene's old `LEFT_FROM_RIGHT` |
| `pommelL` | a left palm flat on the pommel's end (`KATANA.pommelEnd` + 3 mm), facing down the blade, fingers folding over the far side (`katanaKit.POMMEL_PALM`) |
| `guard` | the guard's centre; -Z points straight from the guard at the point (turned 2.2 degrees up about X: `KATANA.chordTilt`), -Y is the edge |
| `tip` | the point, same turn |
| `mono` | the cutting part, 20 cm back from the point, along the blade's own line there |

**The hand layer** (`ExecHands`): every prop now hangs from any of its sockets (`setProp(id, hand, show, socket?)`; at load
`gripR` for the guns and the katana, `hold` for the frag, `mouth` for the sheath, and `own()` puts them back). `placeProp(id,
socket, p, q)` moves the prop's hand so that socket lands on the frame; `gripTarget(id, socket, p, q)` gives a socket's frame
from the hand target as it stands (the other hand's wrist frame, or the guard, or the sheath's line). `setKatana({ energy })`,
`clipBlade(m | null)`, `trail(on, life?)`, `bladeBlood(0..1)`, `beam(0..1)` drive `katana` (`models/sword.ts` `katanaProp`).
`solve(now?)`: `now` is the player clock (`ctx.time.playerElapsed`) the ribbon ages on; without it the ribbon steps 1/60 s a
solve. `own()` resets the blade each scene: steel, whole, clean, lit, no ribbon; so the executions core calls `setKatana` after
`own(true)`, or an energy blade's scene drew the steel prop (fixed on `katana/engine-fix`). **The player's own sword through a
katana execution:** while `ExecHands.owns` and the weapon out is the sword, `Rig.spatterView` lays nothing on the sword's coat
(the scene's kill is close and used to bloody it under the prop, so it was drawn back wet at the scene's end); the gloves still
take their share (`execBlood.test.ts`). Other guns' executions keep the old rule.

**The prop's blade** (`katanaProp`): its own copy of the gun surface (`vm-hard-exec`, the engine-patched `vm-hard` hook run
first, then its own lines), its own glow materials and halo, so nothing reaches the player's sword or the arms.
- *Clip:* a world-space plane uniform (`uExecClip`), square to the guard's line `clipAt` metres out, discards in all of them
  (steel, beam core, halo). The renderer has no `localClippingEnabled`, so three.js clipping planes are not used. The mesh is
  never edited. `clipPlane` and `keptByClip` exist for tests.
- *Blood:* `uExecBlood` 0..1 lays dark saturated red (linear 0.30, 0.012, 0.010), roughness 0.1, over the last third of the
  steel blade, reaching `0.34 x amount` of its length back from the point with a ragged, run-along edge and a few drops ahead
  of it. The energy blade takes none (the owner's call: sparks and a scorch line instead, E3).
- *Beam:* `beam(a)` scales part `beam` along its length; at 0 it is hidden. The flicker is the player's without the dice.
- *Ribbon:* the player's `bladeTrail`, made general (an object, its root and tip points, a life, on or off): the prop's follows
  the steel blade's centre line (pale, linear 0.55, 0.62, 0.72; 0.18 s a point) or the beam (cyan; 0.24 s), up to 48 points.
  It is hidden outside a scene. The player's own is the same code with the same numbers (0.11 s, 18 points).

**The sheath** (`models/saya.ts`, `buildSheath`): 0.90 m along a curve, an oval section 3.6 by 2.4 cm (squareness 2.4, so the
sides read flat and bevelled), swelling to 3.92 by 2.56 cm over the 2.4 cm behind the collar to take the blade's 3.7 cm collar
(habaki), easing back by 7 cm from the mouth. Steel collar 1.2 cm at the mouth (0.9 mm proud), steel cap 3 cm with a rounded
end, a lacquer cord knob 14 cm from the mouth with its cord through it, twice round the sheath and two knotted tails. Three
materials: polished black lacquer (`Kind.satin`, roughness 0.12: the default finish's pitting read as crinkled hide), dark
brushed steel (0x5b6069), dark red cord. No glow, no mark. Its space is the seated katana's with the guard at the origin; its
centre line is a circle of `KATANA.bow` = 16.67 m, which is the blade's own curve to within 0.02 mm. Sockets `line` (where a
seated katana's `guard` socket sits) and `mouth` (a left hand ringed round it 5 cm in, thumb toward the mouth).

**`katanaKit.ts`** (pure, no allocation per call):
- `poseKatana(hands, guard, dir, edge, grip, turn?)`: grips `two` (left on `gripL` or `gripLturn`), `one` (right on
  `gripR` or `gripRturn`), `reverse` (hung from `gripRrev`), `reversePommel` (left on `pommelL`). Sets the hands shown and
  their finger poses (`HANDS.hilt`, `POMMEL_PALM`). In `one` and `two` each hand takes the hilt whichever way round bends its
  wrist less: the arm is solved both ways (`ExecHands.trialBend(side)`, the same reading as `executions/index.ts
  wristBend`) and the straighter kept, so a scene never places a hand on the hilt itself. The katana is placed by its guard
  either way, so the left pick does not depend on the right. `turn` (`{ R?, L? }`, true = turned; also on
  `api.katana.pose`/`poseOn`) fixes a hand's hold: the pick can flip mid-swing as a blade passes side-on, which turns the
  hand half a turn about the hilt in one frame, so a scene that wants one hold for a whole move fixes it.
- `bladeArc(out, pivot, normal, radius, a0, a1, u)`: the guard on a circle round `pivot` in the plane square to `normal`, the
  blade pointing straight out, the edge leading the way it moves. Angle 0 is `normal x` view up (view forward if `normal` is
  vertical), angles turn right-handed about `normal`.
- `sheathLine(out, lineP, lineQ, drawn)`: the katana `drawn` metres out of the sheath, turned about the bow's centre, so
  the blade slides along the sheath's own curve. 0 is seated.
- `guardFrame(dir, edge, q)`: the frame a guard (or the sheath's `line`) wants.

**Measured** (`katanaKit.test.ts`): the guard lands within 1 mm, the guard-to-point line within 0.5 degree and the edge within
1 degree in all four grips; palms on their sockets within 2 mm (exact by construction). Wrist bend, read as
`executions/index.ts wristBend` does, in the six still poses (`STILLS` in the test): two 20.0 / 18.9, one 0.2, reverse 1.1,
reversePommel 14.2 / 14.0, clipped 0.2, sheathed 11.5 / 11.6 degrees. **A cut is harder:** the same sockets and `Arm.solve`
put the player's own rest hold at 34 / 14 degrees, and a search of 30,000 100-degree two-handed arcs found none under 46
degrees at its worst pose: `Arm.solve` gives no wrist relief when the hand's long axis points down (`MIN_RISE`), and `gripR`'s
fingers run toward the edge. Scenes should expect 30 to 60 degree wrists at the ends of big two-handed cuts.
**The turned holds** (`katanaKit.test.ts`, "the turned holds"): an edge-up two-handed blade bent the left wrist 161 degrees
on `gripL` and 21.6 on `gripLturn` (right 10.2 on `gripR`); an edge-down one-handed blade bent the right wrist 170.4 on
`gripR` and 6.8 on `gripRturn`. Over 300 random blade poses, each one- and two-handed, the worst wrist went from 180 degrees
(plain holds) to 75 (picked), and the pick is never more than 15 degrees worse than the best of the four combinations. The
six stills keep their numbers above (none of them flips). The player's sword still is pixel-identical with the two new
sockets (0 of 5,184,000 pixels at dpr 2). With
`clipBlade(x)` nothing in front of the guard is drawn further than `x` + 2 mm from it, steel or beam. A blade slid along
`sheathLine` from seated to fully out stays inside the sheath's wall less 0.5 mm at every vertex.

**A katana in its sheath has no loose blade** (2026-12-08): `Rig.composeGun` hides the sword rig while the iaido view's state is
`sheathed`, and `holster(0)` puts the gun away at once (the hilt bash execution, whose start and end are the sheathed carry).

## Sheathed katana parkour & off-hand hands (`katanaIaido.ts`, `models/saya.ts`, `models/sword.ts`, `execution.ts`, `rig.ts`, 2026-12-08)

While `katanaSheath.state === 'sheathed'`, `Rig` passes a zero-allocation `KatanaMotion` snapshot (living motion, `MoveAnim`,
`Offhand`) into `applyKatanaIaido`. Two-handed hip idle keeps the Iaido ready stance (`sheath.mouth` + `katana.gripR`) with
living rig motion around the holding pivot. Whenever either hand leaves for parkour (`MoveAnim`: wall-run left/right, mantle,
vault, climb, cling, slide brace, slam plant, big slam fists) or an off-hand device (`Offhand`: frag, radio, laser designator,
stim, sonar tap), the opposite hand grips the middle of the sheath (`saya.ts` `SAYA.carry = 0.30`, sockets `carryR` and exact
X-mirror `carryL`, thumbs toward the hilt) with the hilt pointing upwards (`CARRY_R` / `CARRY_L`). `ExecHands.placePropDirect`
locks both `sheath.line` and `katana.guard` directly to the shared view-space line during hand slides and hand-offs so the
blade and sheath stay flush (< 0.5 mm) on every frame; for right-side wall-runs/clings, the left hand completes its regrip
onto `carryL` before `MoveAnim` pulls the right hand to the wall. With `swordEnergy` fitted (no sheath), the unlit emitter
hilt is carried upright in one hand on `katana.gripR` or its exact X-mirror `katana.gripLtop` (`ENERGY_CARRY_R` /
`ENERGY_CARRY_L`). Verified in `katanaIaido.test.ts` (socket geometry, zero sheath-katana drift, wrist bend < 35 deg,
hidden sleeve ends, framing, right-wall hand-off ordering, all `MoveAnim`/`Offhand` actions, energy blade, and draw-slash
exit) and visual captures (`tools/scripts/katana-sheath-hands.mjs`).

The normal draw reaches contact at 110 ms. Dash and boost clear the sheath at 40 ms, with different recovery
durations. `Rig` provides the live guard socket to `applyKatanaIaido` so the return and the next flick or sheath
match the current stance. The support hand releases independently of the rising hilt. During a reversal, the pose
driver keeps the last grip positions, sheath frame, extension along the blade curve and energy beam length.
A click early in the flick blends back into the ordinary attack during its wind-up. `carryBlade` in `katanaKit.ts`
handles free movement between the constrained poses in both play and the execution scenes.

## The Rocket's siege rocket (2026-12-22)

`rocketSiege` in `models/rocket.ts`. `siegeKit` (recoil buffers, shoulder counterweights) stays with the gun; `siegeCradle` (lock
ring, three sprung claws, the guidance laser moved out to `lamSiege`) and `siegeLoad` (the round) sit at the muzzle and move 0.268 m
forward with the longer tube (`alsoMoves`). The plain round is under `plainLoad`, hidden while it is fitted. The round has one nose a
warhead, each with its colour ringed on the tail cone, which is the part the shooter sees.

Reload (`siegeClip`, 3.3 s): gun back and nose up by 0.17; the round comes up on the left from 0.17, is in line by 0.5, goes in
from 0.52 and seats at 0.655; claws close by 0.67; the left hand turns the ring 0.7 to 0.785; back on the grip by 0.95. The round's
motor uses `steelDark`, not `barrel`: a barrel finish glows with the gun's heat, and a fresh round is cold.
