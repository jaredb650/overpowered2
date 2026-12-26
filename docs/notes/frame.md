# The Distraint Frame

Persistent Bureau heavy walker (`4000 HP`, no time limit) with sculpted bevelled armor, first-person cockpit with progressive canopy cracks,
and a folding rear hatch for boarding and launch (`E`). The implementation lives in `src/frame/`.

**Try it:** `/?map=range&frame=1`. Every run starts in a Frame at the player's spawn. Add `&frameturn=limited` for the original 80° traverse.

For a live duel, open `/?map=range&duel=1` and click into the game. You start in your equipped Frame.
Rook spawns across the range. This drill turns off invulnerability for the run and leaves the saved preference alone.

### Fighting another Frame

- Tap **T** to track a visible suit. The amber segments above the sight show enemy strain. Keep connecting hits to fill them.
  Heavy impacts can cut off a burst or a cannon windup. The cyan countdown marks the opening. Hit Rook's canopy or Ironclad's visor.
- Check your own strain under **HULL**. Break contact to recover. A full bar drops tracking and interrupts your weapons and drive
  for 0.56 seconds. You can still look and use your expansion. Both pilots get a short recovery period before they can stagger again.
- Press **Shift** with only **A** or **D** as a shot arrives. The first 170 ms of the lateral boost can turn one crossing round
  into a glancing hit. Jet over a ground shockwave. Against Ironclad, catch a moving ram with a boost kick or charged Stake Blaster.
- On destruction the chassis folds, weapons and plates tumble loose, and hot fragments cook off. Scrap is cosmetic and stays
  until reset or replacement by newer debris. The player can leave two full loads of debris. Boss ejections still lead into their mission objectives.

PvP uses its own health and weapon tuning. Both hosts support lateral boosts, directional armor and a brief weapon interruption.
Face incoming fire with the front plate and maneuver for a shot at the enemy's rear.

| Key | Does |
|---|---|
| WASD | Move relative to the sight. Standard legs reach 7 m/s forward in 0.24 s, strafe at 6.3 m/s and reverse at 5.6 m/s. Release to stop in 0.15 s from full forward speed. |
| Mouse | Look freely. The torso follows the mouse while the legs turn under it. |
| T | Toggle tracking on the visible contact closest to the reticle. Tap again or flick away to release. Cover, death or leaving range breaks tracking. |
| X / F5 | Swap cockpit and chase views. In chase view, Z or H swaps shoulders. |
| Space | Jets: up about 7 m in 0.8 s, hold to hover up to 1.5 s. Fuel fills in 3 s on the ground. A launch with WASD held is thrown that way at 3 m/s, and the jets steer at full control while lit (86% with them off on standard legs) |
| Crouch (Ctrl, C) in the air | Stomp: down at 32 m/s. From 4 m or more, the big slam (16 m ring, 240..60 damage, 12 m knockdown) |
| Shift | Boost along WASD or straight ahead. Counter-steer after 120 ms to brake a standard, Overcharge or Redline rush. The standard drive carries two 13.5 m boosts. Each starts at 28.8 m/s and tapers to 7.2 m/s over 0.75 s. One charge refills every 3.5 s. |
| F | Press A or D with F to spin into a backfist, or S with F for a rising uppercut. Tap F alone for a left hook. Tap again for a right cross and a two-arm hammer, or hold to chain them. The final 220 ms of recovery accepts one queued tap. Press during a boost to kick along the sight. With the Rotor Engine, hold Shift and tap F while hovering. |
| LMB | Left arm weapon (default: 20 mm six-barrel Vulcan rotary cannon) |
| RMB | Right arm weapon (default: 40 mm autocannon) |
| 1 / 2 | Tap to cycle ammo/fire mode for the left arm (`1`) or right arm (`2`) independently |
| R | Manual reload for magazine/tube arm weapons (no longer cycles ammo) |
| G / V / B | Shoulder weapons 1 (`G`), 2 (`V`), and 3 (`B`, unlocked by Twin-Mount / Open Frame cockpits) |
| 3 / 4 / 5 | Tap to cycle shoulder ammo (e.g. Mortar Rack HE / WP / Cluster; `3` falls back to the first cycleable shoulder) |
| Q | Activate the fitted expansion. The default releases smoke, flares and a close pulse. |
| E | Launch up and back, leaving the Frame parked with its current HP. Press again within 5.2 m to climb in from any side. |
| Wheel | Zoom x2 |

**As a call-in** (key K, combo 35, `progression/callins/frameDrop.ts`): it lands on its jets 9 m ahead of the player and calls
`Frame.deploy(feet, yaw)`. There is no call-in timer and no despawn timer: it remains parked with a HUD marker (`DISTRAINT 4 · XX%`)
and `[E] BOARD` prompt until destroyed (`0 HP` triggers an explosion and safely ejects the pilot if inside).

## Rear hatch

Try the full loop on the range. Press **E** and leave the mouse still to see the plates open below you. After you land,
press **E** again. To test a front approach, walk around to the visor first. **X** still selects chase view after the climb.

- `models/hatch.ts` builds the interlocking back plates, lift rams, tread, rails and lit jambs in torso space.
  The Open Frame uses folding tubes on the same pins. The upper lift carries the engine block forward and up.
- **The cab behind the opening** (`models/cabin.ts`) is 3 m deep: a tunnel of hoop frames with looms and switchgear, a chair on a
  slewing ring, the consoles, and the very cage buffers of the equipped chassis (`Cabin.fit`). Nothing is running yet, so the
  windscreen and every screen are black glass that only mirrors the lamps behind the pilot; the light is a cold roof trough, amber
  floor strips and the doorway, and comes up from the door forward as the plates part.
  The solid hull starts 7 cm behind the hatch, so the cab is real geometry drawn *through* the opening: `CabinOptics` squeezes
  its depth into those 7 cm (`SQUEEZE`, 2 %) and drops every pixel whose line of sight does not pass the opening. A parallax-mapped
  picture was the other option. It stretches at grazing angles, cannot be walked into and has to be downloaded; this holds
  at any angle and up to the lens, weighs nothing and costs 9 draws, 11 300 triangles and about 0.1 ms, only while a hatch is
  open. `StandIn.enterCabin(true)` hides the hull and gives the cab its own depth once the pilot's eye is through.
  The Open Frame has no cab: its gate shows the real cage and the reactor behind the seat.
- `HatchDrive` in `hatch.ts` opens the armour in 0.70 s on landing or parking. Latches pop, shoulder plates separate, the crown
  lifts and the tread drops. The plates settle and stay open while empty. During entry they close in reverse over 0.23 s.
- `Frame.enter()` starts a first-person climb. Allow 1.38 s from the rear and up to 1.52 s from the front. The pilot's hands
  grip the tread and reach for the rail; then the pilot steps over the sill, passes the chair on its right and drops into it as
  it swings round. The hatch shuts behind (0.9 s after the approach) and takes the light with it, so the last thing in view
  is dead glass and a few standby lamps, and the ignition starts from that dark. `seat.test.ts` keeps the eye 12 cm off the chair.
  Capsule sweeps check the camera path as far as the sill. With no safe route the view stays in place for a 0.45 s
  transition. The Open Frame's climb ends in the gate (1.11 s), because the reactor stands in the way of its seat. The
  cockpit ignition clock starts once seated. A kneeling mission calls `done()` then.
- Call-ins, Badlands and Endless War pads and terminals, mission kneels and replacements, and the initial Meridian Frame
  drill use this entry. Scripted `board()` starts, including range and duel starts, begin seated with the hatch shut.
- `FrameLaunch` in `launch.ts` previews the arc, then hands velocity to the ordinary player controller. A clear launch rises
  about 3.45 m above cockpit eye level and lands 4.5 m behind a stationary Frame. Airborne exits inherit walker velocity.
  Mouse input immediately ends automatic pitch. Low or angled arcs and the side exit cover tight spaces.
  The plates burst open in 0.60 s. Hull failure and the scripted `ejectTo()` retain their own sequences.
- Quick Host and dedicated PvP use the same climb, folding assembly and local launch. PvP resumes its existing chase
  camera with boot audio. The campaign cockpit instruments belong to the separate gunner seat. Remote PvP pilots
  animate from replicated crew changes, on the rear climb's times (`REMOTE_CLIMB`). The host still owns the seat and resolves hits during that transition.

- Pictures: `tools/scripts/frame-boarding.mjs` takes stills of the open hatch and films the climb and the startup, on any chassis.

## Loadout and part catalogue

The Bureau Hangar Garage offers 94 part IDs across nine categories and nine presets. Select **Test gait** to walk the fitted rig in place while orbiting or zooming. All parts are free. The garage stores changes under `op2.frame.loadout.v1`.

| Preset | What to try |
|---|---|
| Breakwater | Strafe with the Rampart Spider. The front and rear pads take weight in diagonal pairs. Press crouch to sweep outward. |
| Night Shift | Chain sideways boosts with Hound legs and the Blink-Step drive. Press Q after spending a charge. |
| High Vigil | Hold Space after takeoff to extend the Aero-Quad pads and glide. Check the fuel gauge before using Q. |

The walker, Sprinter, Pile-Driver, Hound and both quadrupeds share a two-link knee solver in `models/struts.ts`. Stance follows movement in leg space. Each half stride changes the supporting side or diagonal pair. Footfalls, suspension compression and dust follow each change of support. Crush damage still runs once per full stride. The pads share the controller's ground plane. Individual feet do not sample terrain.

**The default** (`DEFAULT_FRAME_LOADOUT`) remains the original Distraint Frame: 20 mm Rotary left, 40 mm Autocannon right, Six-tube Missile Pod, Standard Legs, Standard Cockpit, Standard Visor Head, Standard Engine, Tactical Smoke, Bureau Standard paint (`frameStats` multipliers all `1`). Campaign story beats (`board`, `kneel`) still build the default Frame; Foreclosure's `installWeapon('howitzer105')` swaps only the right arm. Call-ins (`frameDrop.ts`) and `/?map=range&frame=1` wear the saved loadout.

### Arm Weapons (`LMB` left / `RMB` right · tap `1` left ammo / tap `2` right ammo · `R` reload) — 14 Weapons

| Id | Name | Numbers & Behavior |
|---|---|---|
| `rotaryL/R` | **20 mm Vulcan Rotary** | 6 barrels; 0.25 s spin-up; 24 rds/s STD (`68` dmg, 0.7 m burst) / 16 rds/s AIRBURST (tap `1`/`2`); ~6.7 s to overheat, 2.2 s vent. |
| `cannonL/R` | **40 mm Autocannon** | 10-shell mag, 0.28 s cadence, 3.8 s reload; HE / AP / FLAK cycled on tap `1`/`2` independently per arm. |
| `howitzerL/R` | **105 mm Howitzer** | 1-shell breech, 2.1 s auto-reload; monolithic shell with 22 m shockwave knockdown. |
| `vulcan30L/R` | **30 mm Rotary Cannon** | 3 barrels in rounded triangle; 0.35 s spin-up, 24.5 rds/s; ~5.0 s continuous fire to overheat, 2.5 s vent; HE / AP / FLAK cycled on tap `1`/`2`. |
| `beamL/R` | **Red Beam** | Hold 1.6 s to charge (walk ×0.6); release fires 2.0 s continuous 4.2 m beam to 180 m piercing 3 walls, 900 dmg to bosses, 9.0 s cooldown. |
| `clusterL/R` | **Bomblet Cannon** | 1-shell breech, 3.6 s reload; bursts 7 m short of first enemy/wall, throwing 28 wall-bouncing bomblets across ~14 m × 9 m. |
| `shotgunL/R` | **Mech Shotgun** | 6-shell tube, 0.42 s semi-auto, 26 heavy pellets in 5.5° cone, 85 dmg/pellet to 25 m, interruptible shell-by-shell reload. |
| `grenadeL/R` | **60 mm Grenade Launcher** | 6-round rotary drum, 0.52 s cadence, 2.9 s reload. Tap `1`/`2` switches **HE** (7.5 m, 290 dmg + concussive impulse) and **NAPALM** (8.5 m burning zone for 10 s + 42 DPS + 150 direct impact). |
| `swordL/R` | **Plasma Energy Sword** | Tap for 340, 380 and 520 damage. Hold 0.45 s for Wave Cleave (28 m) or Impale Lunge (18 m). Switch modes with the corresponding arm key. |
| `bunkerL/R` | **Stake Blaster** | Tap for a 260 damage jab with 0.65 s recovery. Hold 0.5 s and release to lunge up to 6.4 m. First contact fires a 9.9 m steel stake through the target (920 damage, 1,840 against vehicles before armor). Vents for 2.2 s. |
| `shieldL/R` | **Armored Energy Shield** | Hold to guard. Press R or the arm mode key while guarding to bash. Tap the arm mode key while idle to switch between Standard and Buckler. |
| `flamerL/R` | **Thermite Flamethrower** | Continuous pressurized stream to 24 m; 100-unit fuel tank; ignites enemies & leaves 6 s burning puddles; ignores armor. |
| `plasmaL/R` | **Plasma Rifle** | Semi-auto bolt (3.2/s, 4.5 m plasma bubble, 130 dmg + stagger). Hold 0.9 s for **Supercharge** (10 m plasma sphere, 480 dmg + 3 s plasma DoT). |
| `railL/R` | **Linear Rail Rifle** | Precision electromagnetics (14-rd mag). Tap = 180 dmg hitscan (2.8/s); hold 0.8 s = 620 dmg hyper-velocity slug piercing 5 targets + 1 wall. |

**The 30 mm model** (`models/vulcan30.ts`): the barrels run 2.52 m from the drive plate to the shroud's mouth (they were 1.9 m), held by
three clamps. `MOUTH` places the shroud, the bores and the muzzle point together; the case leaves from the receiver's front collar
(`arms/vulcan30.ts`, 1.97 m behind the muzzle). Aimed hard down (-1.28 rad) the mouth is 0.6 m clear of the ground.

**The 105 mm model** (`models/howitzer105.ts`): a magazine house over the wrist, an open loading bay, a gun shield the barrel slides
through, two recuperators over it, a buffer under it, two slotted rails that carry the cradle 1 m on ahead of the shield to a yoke,
a slim barrel that tapers to a compact brake 3.1 m ahead of the shield (5.4 m from the pivot; the owner wants the barrel
noticeable, so keep it long and thin), and two ready shells on the pilot's side. `poseHowitzer`
(`arms/howitzer105.ts`) plays the 2.1 s reload from one number, the share of it done, for the pilot and for the co-op copy
(`puppet.ts` keeps its own clock from the `shell` note):

| Share of the reload | What happens |
|---|---|
| 0 to 0.3 | The barrel is driven back 0.8 m in 50 ms (`HOWITZER_STROKE`) and drawn out again by 0.62 s; seams in the brake glow and cool |
| 0.24 | The breech block slides toward the pilot, the empty case drops away from the cab (`howitzer_eject`) |
| 0.36 to 0.54 | The next shell comes out of the house onto the tray |
| 0.6 to 0.7 | The rammer drives it home (`reload_shell_in`, 0.44 s long at this pitch) and draws back by 0.84 |
| 0.84 to 1 | The breech shuts; `metal_clang` falls on the frame the gun is ready |

The gun is longer than the arm is high, so when the pilot aims at something nearer than 7.5 m (`NEAR`) `clearGround` keeps the
muzzle at least 0.45 m over the feet, and the shell goes down the bore. Nothing on the barrel between the shield and the brake may be wider than the shield's bore (tested). The handheld 105 mm
(`TUNING.howitzer`) shares none of this. PvP has no reload of its own for this arm: every heavy arm there is `frame_heavy` at 40
rounds a minute, one shot each 1.5 s, in `src/pvp/balance.ts`, which the server and the peer-to-peer host both read.
`tools/scripts/mech-guns.mjs` takes the close-ups of any arm pair, `coop-howitzer.mjs` is the co-op proof.

### Shoulder Weapons (`G` slot 1 / `V` slot 2 / `B` slot 3 · tap `3`/`4`/`5` cycle round) — 13 Weapons

| Id | Name | Numbers & Behavior |
|---|---|---|
| `pod6` | **Six-tube Missile Pod** | Hold to paint up to 6 targets (0.11 s/mark to 200 m), release fires 6 homing missiles (145 direct, 115 in 4.2 m); 8.5 s reload. |
| `stormPod` | **Metal Storm Pod** | Hold to paint up to 8 targets + 0.7 s charge; release snaps 120 rds × 30 dmg across painted targets, 7.5 s reload. |
| `mirv` | **MIRV Launcher** | Hold to place ground marker; launches to +70 m, dives, splits at 25 m into 8 homing sub-missiles (5 m, 220 dmg each), 11 s reload. |
| `wireBomb` | **Guided Heavy Missile** | Slow 16 m/s agile missile steered live to crosshair, detonates via `megaBlast` with `heavy: true` (26 m kill radius, 70 m shockwave; its look is `recipes/heavyBlast.ts`, `fx.md` "The heavy missile"), 28 s reload. In co-op the pilot sends the launch, its place and heading every 0.15 s and the blast; `MissileCopies` in `wire.ts` flies the same missile, trail and motor sound on the other screens (3 at most, dropped after 1.5 s of silence) and takes it down at the blast. |
| `mortarRack` | **Mortar Rack** | 6 barrages of 6 shells (0.09 s apart, 0.25 s between barrages), high arc to 25–180 m, 6.5 s reload from the last shell. First shell on the mark, the rest within 4 m; the circle shows the whole reach (HE 10 m, WP and Cluster 13 m). Tap `3`/`4`/`5` cycles **HE** (6 m, 260 dmg a shell), **WP** (90 dmg a shell, one patch a barrage growing 9 to 13 m, 14 s), and **Cluster** (24 bomblets a shell, 144 a barrage, 70 dmg each). Mark and round are fixed at release. Leaving, a stagger, a wreck or a lost mount stops the shells still in the tubes; the barrage is spent. Co-op: one `mortar` note a barrage with a seed, and a second if it is cut short. |
| `fpvHive` | **FPV Drone Hive** | 4-drone stock (rebuilds 1 every 4 s); 28 m/s autonomous seekers, 4 m / 200 dmg blast, 20 HP shootable. |
| `pointDefence` | **Point Defence** | Passive APS turret: intercepts enemy rockets/grenades/mortars within 15 m + clips infantry within 6 m. |
| `flareRack` | **Countermeasure Rack** | Passive upgrade to `Q`: double charges, half refill, 1.5× smoke wall + auto-flares on incoming missile lock. |
| `twinGrenade` | **Twin Shoulder Grenade Cannon** | Twin-barrel dual-arc mortar barrage; 2-shell burst (HE or Napalm cycled via `3`/`4`/`5`), 7.0 m splash, 4.5 s reload. |
| `laserOrbit` | **Laser Orbit Drones** | Deploys 2 glowing orbit pods circling the chassis for 14 s, auto-zapping nearest enemies within 35 m with crimson beams (55 dmg / 0.45 s), 12 s cd. |
| `arcNeedle` | **Arc Stun Needle** | Instant rail-dart (340 dmg + 6 m chain lightning stunning 4 nearby enemies for 2.5 s + boss weakspot bonus), 4.0 s cd. |
| `plasmaMissiles` | **Vertical Plasma VLS** | Fires 6 vertical plasma missiles arching down onto painted targets; creates overlapping 7 m plasma DoT fields (160 impact + 35 DPS for 4 s), 9.5 s reload. |
| `shoulderGatling` | **Shoulder Gatling** | Autonomous 18 rds/s 20 mm suppression rotary firing toward crosshair while tapped/held; shares own heat gauge (3.8 s continuous, 2.0 s vent). |

The 11 ranged arms and 10 shoulder guns and launchers share the same meshes in the garage and in play. `models/ordnance.ts` builds hollow muzzle sleeves with a beveled lip and a recessed dark back. Keep solid jackets behind the sleeve and leave the opening clear when adding clamps or brake plates. `models/ordnance.test.ts` checks the assembled barrels with rays through the center and around the inside edge.

### Full-Body Chassis (`src/frame/models/chassis/` & `cockpit-*.ts`) — 10 Silhouettes

| Id | Name | Shoulders | Numbers & Silhouette |
|---|---|---|---|
| `cockpitStandard` | **Standard Bureau** | 1 | Baseline chamfered Bureau obsidian/slate hull (`×1.0`). |
| `cockpitTwin` | **Twin-Mount** | 2 | Twin shoulder yoke unlocking Shoulder 2 (`V`); canopy cracks at ×0.7. |
| `cockpitOpen` | **Open Frame** | 3 | Roll-cage exoskeleton unlocking Shoulders 2 (`V`) & 3 (`B`); front/top seat hits pass to pilot (`openSeat.ts`), hull ×0.9. |
| `cockpitSensor` | **Sensor Recon** | 1 | Thermal brain chip wall-seeing enemy outlines to 70 m (`cockpitSensor.ts`); hull ×0.9. |
| `chassisKestrel` | **Kestrel Aero-Core** | 2 | Hull ×0.78, canopy ×0.8, walk ×1.12, dash ×1.15. |
| `chassisBastion` | **Bastion Siege-Core** | 2 | Hull ×1.45, canopy ×1.5, walk ×0.9, view recoil ×0.6. |
| `chassisValkyrie` | **Valkyrie Wing-Core** | 2 | Energy charge and cooling ×1.2. |
| `chassisChitin` | **Chitin Bio-Core** | 2 | Fuel recovery ×1.35, hull ×0.9. |
| `chassisArbiter` | **Arbiter Carrier** | 3 | Enclosed triple rack, hull ×1.12, canopy ×1.2, walk ×0.82. |
| `chassisShrike` | **Shrike Pursuit** | 1 | Swept stabilisers, walk ×1.18, fuel recovery ×1.45, hull ×0.8. |

### Heads

| ID | Head | Effect |
|---|---|---|
| `headStandard` | Flush Visor | Baseline |
| `headDuelist` | V-Crest Duelist | Arm tracking ×1.15 |
| `headCyclops` | Cyclops Recon Dome | 70 m thermal scan |
| `headStealth` | Flat Arrowhead Hood | Lock range ×1.25 |
| `headBunker` | Demolition Cage | Canopy durability ×1.35 |
| `headHalo` | Seraph Crown | Crack wear ×0.8, arm tracking ×1.08 |
| `headParallax` | Parallax Array | 36 m thermal scan, arm tracking ×1.12 |

### Legs (`src/frame/move/gait/`) — 9 Locomotion Systems

| Id | Name | Numbers & Behavior |
|---|---|---|
| `legsStandard` | **Standard Legs** | Baseline 7 m/s walker (`×1.0` all stats). |
| `legsSprinter` | **Sprinter Legs** | Reverse-jointed light gait: walk ×1.30, jet launch ×1.6, stomp ×0.6, leg armour ×0.7. |
| `legsHeavy` | **Pile-Driver Legs** | Heavy slow gait: walk ×0.75, jet launch ×0.5, stomp ring ×1.5 with damage/push ×2.2, aimed mid-air slam, leg armour ×1.6, knockback-immune. |
| `legsTreads` | **Treads** | Tank base: flat ×1.25, slopes/rubble ×0.6, hull turn ×0.5, no hop, no aim sway, crushes enemies driven over (300 dmg), hull armour ×1.2. |
| `legsSpider` | **Rampart Spider** | Strafe ×1.4, climbs 45° slopes and 2.2 m ledges, zero view recoil, 5 m sweep. |
| `legsHover` | **Mag-Skiff Hover Hull** | Floats 0.65 m above ground, walk and strafe ×1.3, 10 m repulsor pulse. |
| `legsWheels` | **Drift-Wheel Rig** | Walk ×1.6, drift and drive crush, hull ×0.85. |
| `legsAeroQuad` | **Aero-Quad Legs** | Walk ×1.15, glide at 14 m/s with half fuel drain, leg armour ×0.75. |
| `legsHound` | **Hound Reverse Joint** | Strafe ×1.5, turn ×1.3, jump ×1.25, leg armour ×0.8, 1.8 m ledges. |

**Pile-Driver model (`models/legs-heavy.ts`).** The 1.42 m thigh and 2.05 m shin total 3.47 m over a hip 3.5 m up, so the
legs stand with bent knees and have reach to spare. The greaves flare round a 0.62 m thick pile ram, its brass striker
sleeve and the recoil stack at the ankle. Two hammer cylinders drive the same collar from behind the calf. Each foot has a
steel plough edge, two hooked side claws and two heel spades, all flush with the ground (`gaits.test.ts` checks the soles
through a stride). The rams are fixed to their own link and do not telescope. The set is 6,428 triangles in 10 draws. The
other leg sets run from 2,820 to 8,128 triangles and 7 to 25 draws.

### Engines (`src/frame/move/drive/`) — 9 Propulsion Drives

| Id | Name | Drive | Numbers & Behavior |
|---|---|---|---|
| `engineStandard` | **Standard Engine** | `jets` | 7 m hop, 1.5 s hover, 2.3 s fuel, 2 × 13.5 m Shift charges (3.5 s refill). |
| `engineJet` | **Jump-Jet Engine** | `flight` | Walk ×1.2, unlimited-ceiling Space flight (14 m/s air), Shift 32 m/s jet blast, 4 s fuel. |
| `engineRotor` | **Rotor Engine** | `hover` | Walk ×0.9, Space climbs up to 14 m and hovers indefinitely at zero fuel cost (9 m/s strafe), ×1.25 hull dmg airborne. |
| `engineAfterburner` | **Afterburner** | `afterburner` | Shift airborne enters 48 m/s jet mode (7 s fuel, arms locked forward, crouch = ×1.5 dive-bomb stomp). |
| `engineOvercharge` | **Overcharge Engine** | `overcharge` | Walk ×1.45, 3 × 26 m/s Shift charges (2.5 s refill), weak hop (×0.5 fuel). |
| `engineDiesel` | **Long-Haul Engine** | `diesel` | Hold Shift for steady 11 m/s sustained run up to 12 s (tramples small enemies), ×1.3 hop fuel. |
| `engineBlink` | **Blink-Step Booster** | `blink` | Three omnidirectional 42 m/s charges, 1.1 s refill. |
| `engineRedline` | **Redline Surge Reactor** | `redline` | Running dry triggers a 0.35 s stall, then restores 75% fuel and boosts energy weapons for 4.5 s. |
| `engineAssault` | **Assault-Ram Drive** | `assault` | Hold Shift for a 28 m/s rush and 30% frontal damage reduction. |

### Core expansions

| ID | System | Effect |
|---|---|---|
| `expSmoke` | Smoke & Flares | Smoke wall, flares and 6.5 m pulse. Three charges, 14 s refill. |
| `expNova` | Breacher Nova | 16 m shockwave. Two charges, 20 s refill. |
| `expAegis` | Aegis Barrier | 1,800 HP mobile shield for 8 s. Two charges, 24 s refill. |
| `expDome` | Bunker Dome | 11 m stationary dome with 3,200 HP for 14 s. Two charges, 26 s refill. |
| `expTerminal` | Last-Stand Fuse | Automatically survives a lethal hit with 1 HP and a 2,500 HP shield for 5.5 s. Recharges in 45 s. |
| `expReserve` | Reserve Capacitor | Restores half a tank and one discrete dash charge. Recharges in 18 s. Activates only when it can restore a resource. |

### Paint and replication

The twelve liveries in `models/palette.ts` include Kiln Black and Dry Dock. The garage can override primary, secondary, accent and glow colours locally. Co-op uses the livery ID.

Keep `FRAME_PART_ORDER` append-only. The new IDs occupy indices 87 through 93. The co-op kit still uses eleven numbers, with up to three shoulder mounts. `kitFrom` accepts the older seven- and eight-number kits. The remote puppet uses the existing sweep event and expansion event (subtype 5 for Reserve).

## Files

| File | Holds |
|---|---|
| `motion.ts`, `strike.ts`, `melee.ts`, `arms/motion.ts`, `kick.ts` | Locomotion, full-body strike poses, combo timing, equipped melee arms and the kick volume |
| `data.ts` | Core constants (`FRAME`), `FRAME.hull`, `framePlan`, URL flags |
| `loadout.ts` | Full 94-part catalogue (`FRAME_PART_ORDER`, `FRAME_PARTS`), 9 presets (`FRAME_PRESETS`), `MAX_SHOULDERS = 3`, `frameStats`, 11-id `kitIds`/`kitFrom`, storage |
| `arms/` | Arm weapon plug-in registry (`registry.ts`, `types.ts`, `shared.ts`) + 14 arm plug-ins (`rotary`, `cannon40`, `howitzer105`, `vulcan30`, `beam`, `cluster`, `shotgun`, `grenade`, `sword`, `bunker`, `shield`, `flamer`, `plasma`, `rail`) |
| `shoulders/` | Shoulder weapon plug-in registry (`registry.ts`, `types.ts`) + 13 shoulder plug-ins (`pod6`, `storm`, `mirv`, `wire`, `mortar`, `fpv`, `pointdef`, `flares`, `twinGrenade`, `laserOrbit`, `arcNeedle`, `plasmaMissiles`, `shoulderGatling`) |
| `move/` | Movement plug-in registry (`registry.ts`), 9 leg gaits including Hound (registered alongside Walker in `registry.ts`) and the original eight (`gait/{walker,sprinter,heavy,treads,spider,hover,wheels,aeroQuad}.ts`), 9 engine drives (`drive/{jets,flight,hover,afterburner,overcharge,diesel,blink,redline,assault}.ts`) |
| `hatch.ts`, `models/hatch.ts`, `models/cabin.ts` | The climb in, the hatch plates and their drive, the cab seen through the opening |
| `ignition.ts`, `windshield.ts`, `models/selfTest.ts` | The startup's timetable and sounds, the windscreen and the cab's lights, the text on the glass |
| `expansions/` | Core Expansion plug-ins (`nova.ts`, `aegis.ts`, `dome.ts`, `terminal.ts`, `reserve.ts`, `visuals.ts`) |
| `models/` | Palette resolver (`palette.ts`), shared beveled primitives (`shared.ts`), 10 chassis (`chassis/` + `cockpit-*.ts`), 7 heads (`heads/`), all arm/shoulder/leg/engine 3D builders |
| `bomblets.ts` | Shared pooled wall-bouncing `bombletCarpet` used by Bomblet Cannon and Mortar Cluster |
| `pilotSight.ts`, `portrait.ts`, `src/vehicles/frameSight.ts`, `sightShapes.ts` | What the sight is told, the picture on the armour screen, the sight and its shapes |
| `cockpitSensor.ts`, `openSeat.ts` | Sensor Cockpit & Chitin Bio-Core Thermal outlines and Open Frame exposed seat hit routing |
| `controller.ts`, `seat.ts`, `weapons.ts`, `parts.ts`, `arms.ts`, `cockpit.ts`, `puppet.ts` | Walker physics, persistent Frame vehicle, 1P/3P camera (`X`/`Z`), weapon & expansion coordinator, locational armour, model assembly, co-op puppet |
| `src/fx/recipes/megaBlast.ts`, `megaBlastWave.ts`, `redBeam.ts` | Wave-timed 4-stage `megaBlast` explosion and pooled Red Beam FX |
| `src/ui/screens/frameLoadout.ts`, `framePreview.ts`, `src/ui/css/frameGarage.css` | 3-column Bureau Hangar Garage with 9-slot selector, 9 presets, live stat bars, custom 4-color paint picker, and interactive orbit/zoom 3D turntable |

Outside `src/frame/`: the `frame` tone and Hull Integrity bar in `src/vehicles/hud.ts` and `gunner.css`, fields on `GunnerSeat`
(`legs`, `marks`, `hull`, `hullText`), `Heat`, `player.carry(feet)`, and `callIns.frame` / `progression.frame`.

## How it works

**Cockpit startup** (3.1 s from the shut hatch). `ignition.ts` holds every moment: the switch shares (`CIRCUITS`), the same in seconds
(`RELAYS`, `ONLINE_SECONDS`), the sounds (`CUES`, all from the catalogue, re-pitched) and the cage's knocks (`shudder`).

| Seconds | What happens |
|---|---|
| 0 to 0.15 | Dark. The first of two red heartbeats of standby light (0.12, 0.36) |
| 0.15 to 0.7 | The windscreen strikes as a bright line, tears, loses the signal once, locks and snaps sharp. The world shows by 0.7 |
| 0.36 on | Two columns of text type down the sides of the glass: the circuits with their readings, and a memory check with one line WAIVED |
| 0.99, 1.32, 1.68, 2.02, 2.33 | The five relays. Each knocks the cage and sends an amber light up one side of the cab, left and right in turn |
| 1.32 | The glare shields drop off their latches and are thrown up |
| 1.68 to 2.5 | The reactor winds up with a rising tremor and drops onto its mounts |
| 2.64 to 3.07 | The columns go out; ONLINE / AUTHORITY GRANTED warms up from a line and collapses to one |

Everything on the glass is one depth-tested pane in `windshield.ts`, behind the pillars, shields and switches, and clear of the sight. It is
drawn as an old projection tube: the instruments' green with amber warnings, scanlines, a little colour fringing, a glow, and phosphor
that is bright as it is written and then settles. Smoked glass behind the text keeps it readable against a bright sky. The pane is gone at
3.1 s; nothing stays over the world. `models/selfTest.ts` paints the text once (1.9 ms, in the dark of the first startup) with the moment each
character is written in the blue channel, so the shader only runs a clock. The pane costs one draw and no time that could be measured,
with two small lamps in the cage while it runs; `windshield.spill` passes their light to the instrument rack.

"Reduce screen flashes" opens the picture once, without the signal loss, at under half the light. `prefers-reduced-motion` also
drops the tearing, the typing, the calibration grid, the shaking and the bounce: the picture and the text just fade in and out.
Open seats and the chase view have no windscreen. **From outside** (chase view, co-op and PvP) the machine wakes in 1.1 s: it stands up out
of its parked crouch (`crouch`), its visor opens from the middle after 0.45 s, and its vents blow at 0.9 s (`HatchDrive.exhale`).
`StandIn.awake` counts from the last parked pose, so a puppet needs no message for it.
The extra switches retract once online. Movement and firing stay live throughout. The scripted kneeling rise and Foreclosure damage grace
use a separate clock.
In first person, `instruments.ts` mounts the 3D rack in the view scene. `instrumentGlass.ts` paints one shared
texture for the weapon list, the Frame's picture, the gauges, lamps and key strip.
The gauges and switches move independently. Third person hides the whole rack and shows flat ammunition and
hull readouts. Range beside the reticle starts at the gun sight plane, so camera pullback adds no extra metres.

The two sides are different on purpose (owner, 2026-12-26: "NEW left side, OLD right side"). **Left:** one small screen on the pillar
with every trigger on it, arms large: 200 by 214 mm of glass (of a 900 mm high window) at 0.91 scale, its middle 4 mm under eye height
(`MONITOR_Y`), high enough to leave the whole left gun in view. **Right:** the heavy desk on its pedestal, with the speed dial and its
real needle, two knobs, the fuel strip and the armour screen (225 by 128 mm), and the drive gauge on the pillar above it. The desk stands
where it always has (`DESK_Y`) and covers the back half of the right gun; do not shrink it. The key strip is along the sill. The radio
log in a Frame sits on the sill and keeps its three newest lines: up to 35.5 rem wide, in the cab no wider than the key strip leaves
room for; in the chase view it stands above the hull bar. Its rules, and those of co-op's chat box and kill list, are at the foot of
`frameConsole.css`.

**The picture on the armour screen** is this Frame as it is fitted out, from the front (`portrait.ts`). `FramePortrait.take` draws the
live models once into a 512 px target when the loadout or an arm changes and the Frame stands, arms swung out to the sides so the
guns show, and reads it back; `develop` crops it and turns it round, so the left arm is on the left. After that it is only coloured
again when the hull, a leg or the right shoulder goes under 55 % (amber) or 25 % (red). Every new part shows up in it by itself.

**The sight** (`vehicles/frameSight.ts`, shapes in `vehicles/sightShapes.ts`) is one canvas of 500 by 410 units round the aim point, a
unit being a CSS pixel at 1440x900. It is 88 strokes on springs, and a state only sets where they go, so every sight turns into the
next: a slow broken ring at rest, an arc a side for each arm (what is left, amber through its reload, thrown out by each shot), a shape
of its own for each of the 13 shoulder weapons while its key is held, the T lock's brackets that fly in and break up, crosses for a hit
and a kill (`SeatPanel.hit`; the on-foot marker stays quiet), everything red and out of place in a stagger. On boarding it comes together
on the start-up clock. The pip in the middle is painted last and never moves, and no stroke comes within 10 units of it.

What it shows comes from `pilotSight.ts`, filled at the end of `FrameGuns.update`: nothing there is made up. A shoulder weapon tells it
what it is doing in `fillCue` (count, charge, range, seconds, whether letting go is good). A new arm or shoulder needs its two short
words in `GLASS_NAMES`, and a shoulder a shape in `SHAPES`; `tsc` refuses without them.

**What is not ready** is listed under the sight in both views while it lasts: key, name, twelve cells, the word and the seconds, then
READY for 0.55 s. The seconds come from how fast the weapon's own clock moves. A pull on it too soon turns the line red and shakes it for
0.4 s. Waits under a second show no READY, a shot-off mount only answers a pull (OFFLINE), and weapons that can fire show nothing.
The setting "Weapons & ammo" off hides this list and the ammunition notice.

**The tube.** Everything on the glass looks like one: red and blue a hair out of true, scan lines, a trail from a second canvas a third
of the size, and a slip of the lines when a sight switches on, the hull is hit (once in 0.7 s at most) or the Frame is staggered. The
screens do the same in their shader (`TUBE`, `instrumentGlass.ts`) and slip with it. The chase view has about half of it. "Reduce screen
flashes" and the system's reduced motion stop the slips, the turning, the springs' swing, the trail and the typing. The page's own marks
get theirs from still CSS (`--tube`, `--scan`).

**Locks and missiles.** `threats.ts` asks once a frame, with the event `frame:threats`, who has a guided weapon on this screen's pilot;
each source answers with the attacker's or the missile's true position, and nothing is kept, so a mark ends with its lock.
`vehicles/threatMarks.ts` draws up to six, missiles first and then the nearest: an amber bracket marked LOCK or a red one with the
missile's distance on what is in the picture, and a chevron on a ring round the sight, outside all it shows (0.34 of the window's height), for the rest
(straight behind is the foot of the ring). The same in both views.

| Source | Lock | Missile | Warning sound |
|---|---|---|---|
| `callins/antiAir.ts`: rocketeer, Juggernaut, Titan | yes | until smoke draws it off | its own `aa_lock`, `aa_launch` |
| Rocketeer's `rocket`, Juggernaut's `salvo` (`enemies/attacks.ts`) | wind-up | yes | one `aa_lock`, one `aa_launch` |
| Rook's captured Frame, Ironclad, ORION-0 | salvo wind-up | yes | their `missile_incoming`, one `aa_launch` |
| The crawler | no lock to show | yes | one `aa_launch` |
| Enemy jets (Badlands, the air wings) and SAM sites | over 8 % | until flares | one `aa_lock`, one `aa_launch` |

Not guided, so never marked: human rocketeers' own rockets, tank shells, chopper rockets. The Commander's `aaLock` never picks the
Frame. A new guided weapon answers `frame:threats` (or `frameThreats` on a vehicle extra). In co-op each pilot's own machine runs the
anti-air hunt on their Frame, so a guest needs no message; the host's other homing missiles steer at the host alone and are marked there.

**Change of ammunition.** `FrameGuns.update` compares a weapon's selector before and after its cycle key and sets `loaded` for 1.2 s,
which the sight types out under itself (`> R.SHOULDER // ROTARY POD`, `LOAD: INCENDIARY`) in both views. A weapon with one kind says nothing, and
fitting, boarding or resetting never sets it. A new weapon keeps its selector as `mode`, `clock.mode` or `clock.round` to be noticed.

**The walker** (`controller.ts`). The body is a capsule (radius 1.5) from a step's height (1.2 m) over the feet to the hull's top
(6.2 m), so anything lower than a step is under it, not in its way. Walls stop the capsule and it slides along them; a contact on the
round of the capsule's end pushes straight out from the axis, so a wall just over step height is a wall. The ground is five rays,
under the middle and under four feet 0.95 m out, turned with the legs; the Frame stands on the highest walkable one. Each ray starts a
step over the feet, which is over where the feet were a tick before, so no fall at any speed passes a floor.

**Pilot controls.** Mouse yaw goes straight to the sight, even on a 180° turn. Each gait controls how fast the legs follow.
The optional limited mode keeps the old 80° arc and 140°/s traverse. Articulated legs push hardest at the start
of a stride from rest and brake against the previous heading during a cut. The standard walker reaches 4.1 m/s
in 100 ms and tops out at 7 m/s. At the end of a standard boost, held input carries through at walking speed.
The chase camera follows the hull into a bank, drops during a ground boost and retracts at walls before gliding back out.
The cockpit rack responds to the same bank and suspension travel while the sight stays on the pilot’s aim.
The right-hand cockpit instruments show speed, fuel, charges and time to the next charge, or the active drive’s special resource.

- Standard jump jets accept Space up to 140 ms before landing and 100 ms after walking off a ledge.
- Charge-based drives remember one Shift press and its direction for 140 ms. A melee lunge takes over the rush.
- The cannon, howitzer, shotgun, grenade and cluster arms accept one tap during the last 115 ms before they can fire again.
- T uses the sonar binding while seated. Tracking selects a visible contact within 155 m and drops beyond 180 m, scaled by optics.
  It never fires either arm or switches contacts. Steering the mouse lets the pilot lead a moving target.

**Animation.** `FrameMotion` reads velocity, stride, turn rate and drive state. It blends launch, flight, descent, braking and landing. The pilot and co-op puppet aim the arms, then apply the current `StrikePose` to the torso and both shoulders before `finishGear` poses the hips, feet and engines. The weapon tracker keeps its own aim. A boost kick chambers the right leg, tucks the other pads and swings the heel through the sight. Treads, wheels and the hover hull bank and sweep their leading edge around. The short hop and spin are visual. The cockpit stays on target and the arms brace at the canopy edges.

**Armor and impact.** The Stake Blaster keeps the existing inventory and network IDs. Its 4 m stroke leaves
54 cm of steel behind the rear guide at full extension. The cartridge fires against the first surface
encountered during the lunge. A miss has no blast. The contact flash has no splash damage. Surviving armor carries
a crushed lip and torn exit on the moving panels. Ordinary hits strip paint and crease the plate by at most 18 cm.
A fresh deployment restores the original geometry. Light punches slide Ironclad 0.85 m, heavy strikes 2.8 m,
boost kicks 4.8 m and charged stakes 6.4 m on open ground. Rook and ORION resist more of the shove.
Walls and arena edges stop a skid. Committed jet attacks retain their marked landing points.

**The seat & hull** (`seat.ts`). A `GunnerSeat` with plan `framePlan()`: tone `frame`, `exposed`, `noWayOut: false`, `seconds: Infinity`,
`aimZooms: false`. `player.interceptor` routes every hit while piloted into `Frame.health` (`4000 HP`): small arms take `0.18x`,
snipers `0.45x`, heavy ordnance `1.0x`, and rear shots into the dorsal reactor slats take `1.5x`. Canopy cracks progress at 70%, 45%,
and 20% HP; at 0 HP `destroy()` explodes the Frame (12 m, 320 damage to nearby enemies) and safely ejects the pilot with 1.5 s grace.
Pressing `E` launches the pilot and parks the Frame in a standby crouch with an amber visor. Weapons continue cooling and reloading.

**The weapons** (`weapons.ts`). Each gun has its own clock, so the juggle is the game, as in the gunship.

| Gun | From | Numbers |
|---|---|---|
| Rotary, left arm | 20 mm Vulcan (`68` damage, `0.7 m` burst of `22`, through `1.5 m` of wall), `Heat` | 24 a second after 0.25 s spin; 160 rounds (~6.7 s) to `OVERHEAT`, 2.2 s to vent |
| 40 mm, right arm | `Magazine` and `Ac130Rounds`, brass casing ejection | 10 a magazine, 0.28 s apart, 3.8 s reload. HE / AP / FLAK at 145 m/s |
| Pod, right shoulder | `Painter` and missiles | Six tubes. Hold G: a mark every 0.11 s in a 0.26 rad cone to 200 m. Release: all six fire 0.08 s apart (145 direct, 115 in 4.2 m). 8.5 s reload |
| Smoke, Q | Flares, smoke wall, and close concussive pulse | 3 charges, 2.5 s lockout, 14 s per-charge recharge; clears enemies within 6.5 m (45 dmg, 620 force) |

**The blows.** All `crush` damage on `enemies.applyDamage`.

| Blow | What |
|---|---|
| Stomp from 4 m or more | 16 m ring, 240 at center falling to 60; everyone inside 12 m knocked off their feet (850 force) |
| Stomp from lower | 0.55x ring, damage, and push |
| Charge | Anyone within 3.2 m of front/hull, once per charge: 240, flung at 1150 |
| Gauntlets (F) | Left hook, right cross and two-arm hammer. The first two deal 340 damage, the hammer deals 510. Each covers 190° to 7.2 m and clears a 4 m circle around the legs. |
| Boost Kick (F during boost) | A flying roundhouse connects at 160 ms in a 650 ms turn. The 16 m forward semicircle deals 550 damage to troops and 420 to enemy vehicles. It throws bodies, vehicles, wrecks and empty driveables. The sweep follows sight yaw and excludes centres behind the pilot. Hits check the spin briefly. Misses carry straight through. |
| Foot / walking | Planted foot crushes within 2.0 m (450, gib); walking continuously tramples within 1.85 m (160 every 0.45 s) |

## Co-op: the Frame on other screens

A player in a Frame is drawn on every other screen as a **puppet** of it (`src/frame/puppet.ts` `FramePuppet`): the same `StandIn`
body and the two arm `Gun`s, seen from outside. When a pilot disembarks, `MECH_PARKED` keeps the puppet standing in its parked pose
while the remote pilot flies out. The pilot stays visible through the climb via the existing mantle pose and carried feet
coordinates. `MECH_CLOSING` and `MECH_KNEEL` extend the flags in place. Older peers can still read the parked bit.
Sending `null` clears the puppet on destruction.

- its **pose** ten times a second (`MechPose`, 13 numbers: feet, leg yaw, view yaw, stride, walk, the hull's sink and sway, the
  spot the guns are on, and flags for the rotary firing and the jets lit), and `null` as the player leaves it;
- a word for each **40 mm shell** (round, muzzle, the exact spot it flies to, seconds), each **pod missile** (from, velocity), the
  **stomp** (height), the **smoke**, gauntlet swings, equipped arms and the start of a boost kick. The pose flags also carry airborne, boost, stomp and Redline state.

The puppet eases onto each pose, plants its feet with dust and a footfall sound, turns its arms onto the pilot's sight, draws the
rotary's tracers at the gun's rate, flies the shells and missiles and bursts them for the look (`shellImpact`, `smokeScreen` and
`podMissile` in `weapons.ts` are shared with the real one), and hurts nothing: it is built on the call-ins' ghost context. Four
seconds without a pose and it is taken for empty. The pilot's own body (which rides in the cockpit) is not drawn while they are in
it (`RemotePlayer.hidden`). On the wire it is the `mech` event (`src/net/world/callins.ts`): about 95 bytes ten times a second.

For another system that needs to know where a teammate's Frame is: `ctx.progression.callinLink.mirror.frameOf(slot)` (its
`position`, `occupied`), and `inFrame(slot)`.

## Stage 4 & Stage 5: body, damage, destruction, and mission hooks (built)

- **Bevelled body & cockpit (`cockpit.ts`):** chamfered Bureau obsidian/slate hull with crimson stripes, reverse-joint legs with
  hydraulics, dual-state visor slit (crimson active / amber standby), dorsal jump-jet thruster cones, kneeling & collapse poses
  (`setPoseState`), slumping right-shoulder pod on damage, and a three-stage canopy crack overlay (`crackStage` 0–3) inside the cockpit.
- **Persistent Frame & locational armour (`parts.ts`, `parts.test.ts`, `seat.ts`):** persistent 4,000 HP vehicle you can exit and
  re-enter with `E` (preserving health, parts, and position), exploding with a safe emergency eject at 0 HP. Light small arms (`< 34`
  bullet) bounce harmlessly off the plate; heavy bullets chip armour (`0.18×`), snipers crack the canopy (`0.45×`), and directional
  routing resolves heavy ordnance onto `leftLeg` / `rightLeg` (900 HP each → `0.62×` speed + limp roll; both crippled → `0.42×`), `pod`
  (500 HP → shoulder rocket pod knocked offline), `canopy` (3 crack stages), and rear `reactor` (`1.5×` bonus damage). Live status
  appears on the right cockpit screen (`src/frame/instrumentGlass.ts`).
- **Destruction & blows:** Frame stomp, charge, three-hit melee combo, and foot crush smash Holdfast's destructible `'stall'`
  structures (`src/world/structures.ts`), stagger ground vehicles (`GroundVehicle.stagger`), toss vehicle wrecks (`Wreck.toss`), and
  stop charges against heavy tanks (`Walker.stopCharge`).
- **Kneel, board, eject, sappers & anti-air (`seat.ts`, `callins/antiAir.ts`):** `kneel(feet, yaw, done)` poses the crouching Frame for
  interactive `[E]` boarding with hydraulic rise + cockpit boot diagnostics; `ejectTo(dest, done)` launches a 25 m slow-motion apex arc
  onto Old Mother's deck; `attachSapper(5)` arms a beeping leg satchel cleared by stomp or backhand; `asAircraft()` lets enemy anti-air
  hunters lock the Frame with top-attack missiles broken by `Q` smoke/flares.
- **Standing dread (`enemies/outpost/index.ts`):** enemy morale reads the standing Frame's position and accelerates rout/surrender
  among nearby Holdfast militia.

## Historical measurements before the controls update

Recorded on 2026-11-14. Browser runs at dpr 2, 1440 x 900, through `tools/shot.mjs`:
`node tools/shot.mjs --url "/?map=range&frame=1" --script tools/scripts/frame-live.mjs --wait 500 --timeout 300 --dpr 2 --w 1440 --h 900 --out tools/out/frame/y.png`
(`FRAME_STEP=turn` for the turn check, add `&frameturn=limited` to compare; `FRAME_STEP=stomp` for the knockdown count).

The cab, the sight and its readouts: `tools/scripts/frame-sight.mjs` (its header lists the scenes; a frozen clock, so a flash can be caught).
The radio log and the missile marks: `tools/scripts/frame-hud.mjs`.

| Target | Result |
|---|---|
| 60 fps on the range with 18 enemies | 60 in all 24 samples over 12 s, 18 men fighting (AI on) round a Frame walking, turning and firing the rotary. CPU 2.5 to 4.4 ms a frame, 125 draws at most, 365k triangles |
| No fall through any floor in 300 s of random driving | `controller.test.ts`: 300 s at 60 Hz in a walled yard of 30 blocks 0.3 to 5.2 m tall, a 0.25 m deck on legs at 3 m (landed on, flown to every 20 s) and a ramp, with random keys, jets, stomps and charges. Never under the floor, never inside a block or the deck, never lost |
| A jet onto a 2.6 m container, 10 of 10 | `controller.test.ts`: 10 of 10, from ten starts 3 to 9 m back at up to 25 degrees off square, flown as a player would (jets and W until a foot is over the edge, then off W and hold the jets to brake) |
| A stomp from 4 m knocks everyone in 10 m down | Browser, `FRAME_STEP=stomp`: three stomps from 4.2 to 4.4 m into 12 men on a ring 2.5 to 9.6 m, at 4000 health so the knock and not the kill is counted: 12 of 12 down every time within a second (9 to 10 at 0.45 s; the rest were in the stagger that leads into a fall). Gore holds 12 living bodies down at once (`GoreTuning.maxKnockdowns`), so a stomp into more than that leaves the rest staggered |
| `?frameturn=free` works | `controller.test.ts` and the browser: a hard sweep took the legs 110 degrees round with the view held 80 degrees past them; with `free` the view went where the mouse put it and the legs trailed it by about 33 degrees at that sweep |

Screenshots: `tools/out/frame/y-*.png` (cockpit, walk, feet, rotary,
cannon, paint, pod, jet, stomp, charge, backhand, smoke, fight), `turn-turn.png`, `stomp-stomp4.png`.

## Rough

- Enemies aim at the cockpit (the carried body) and lead it as if it stood still: `player.velocity` is not the Frame's.
- From the cockpit the legs are under and behind the eye, so looking down shows the ground at the feet and not the feet.
- Score: the range runs with progression off, so kills there pay nothing; the sources are the player's elsewhere.
