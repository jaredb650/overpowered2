# Proposal: Implants v2 — Three Families, Brain Chips, Hardware, Maker Sets & Off-Label Gear

Status: owner-approved design (2026-12-02). This document is the buildable engineering specification for Implants v2, superseding v1 (`docs/proposals/implants.md`, built 2026-11-15).

Every item below carries a stable `id`, exact numbers, price, wave lock (all landing by wave 9 in Endless Humans via `lockWave(contract, wave) = Math.min(9, Math.ceil(wave / 2))`), maker affiliation, and deadpan Galactic Council catalogue copy.

---

## 1. Architecture: Three Families & Slot Layout

Implants v1 lumped streak perks and Jump Jet together into three slots (Gun / Kill / Move) with brain chips bolted underneath. Implants v2 separates contractor augmentations into **three distinct families**, each with its own slot track and Procurement tab/sub-view:

| Family | Key / Trigger | Role | Starting Slots | Max Slots | Slot Unlocks (Price / Crucible Wave / Endless Humans Wave) |
|---|---|---|---:|---:|---|
| **(A) Streak Implants** (`streak`) | Automatic on combat trigger | Earned temporary boosts; HUD shows live progress (`BUTCHER 3/5`); upgradeable Mk I → Mk II → Mk III | **2** | **4** | Slot 3: 1,400 cr / wave 4 (EH w2)<br>Slot 4: 2,600 cr / wave 10 (EH w5) |
| **(B) Hardware** (`hardware`) | Passive, always on | Permanent physical/cybernetic chassis mods (Jump Jet moves here); includes 3 Off-Label high-risk units | **1** | **4** | Slot 2: 1,200 cr / wave 3 (EH w2)<br>Slot 3: 2,200 cr / wave 8 (EH w4)<br>Slot 4: 3,400 cr / wave 14 (EH w7) |
| **(C) Brain Chips** (`chip`) | Key `T` (tap to use, hold `0.32 s` to cycle when ≥ 2 fitted) | Active tactical/analytical abilities; recharge accelerated by playstyle triggers | **2** | **4** | Slot 3: 1,600 cr / wave 6 (EH w3)<br>Slot 4: 2,800 cr / wave 12 (EH w6) |

### 1.1 Default New-Run Loadout
- **Always-on Core (`CORE`):** `adrenaline` (3 melee/sword kills in 3 s → speed stacks) and `geneva` (prisoner executions → damage/fire-rate stacks). **`slowmo` is removed from `CORE`** so Crucible players are not forced into headshot slow-mo; `slowmo` is issued free (`price: 0`, owned) as a fittable Streak Implant and starts **unfitted** so players opt in explicitly.
- **Streak Slots (2 open):** Slot 1 = `bloodthirst` (issued, fitted); Slot 2 = Empty. `slowmo` is owned and unfitted.
- **Hardware Slots (1 open):** Slot 1 = Empty.
- **Brain Chip Slots (2 open):** Slot 1 = `sonar` (issued, fitted); Slot 2 = Empty.
- **Exclusivity Rules (anti-lag & sanity):**
  - Primary Gun-multiplier streaks (`bloodthirst`, `hellfire`, `berserk`) share `exclusiveGroup: 'gun'`: at most **one** may be fitted at once, preserving v1's guarantee against the 200-blasts/s stack.
  - `heavyFrame` (Off-Label, disables dash) and `longDash` (replaces dash) share `exclusiveGroup: 'dash'` and cannot be fitted simultaneously.
  - Every other implant, hardware unit, and brain chip stacks freely within its family's open slots.

### 1.2 Streak Implant Tiers (Mk I / Mk II / Mk III)
Any owned Streak Implant can be upgraded in Procurement (between waves) from Mk I → Mk II → Mk III:

| Tier | Upgrade Cost | Wave Lock | Duration Bonus | Rearm Cooldown | Effect Magnitude Bonus |
|---|---|---|---|---|---|
| **Mk I** | Base price | Base wave | +0% | 30 s (`CAPS.rearm`) | 1.00× |
| **Mk II** | `max(500, round(base * 0.75))` (Blood Thirst / SLOWMO: 600) | `min(16, baseWave + 3)` | +25% | 25 s | +15% (clamped to global `CAPS`) |
| **Mk III** | `max(900, round(base * 1.25))` (Blood Thirst / SLOWMO: 1,100) | `min(18, baseWave + 6)` | +50% | 20 s | +30% (clamped to global `CAPS`) |

### 1.3 Streak Trigger Progress on HUD
Every fitted Streak Implant with a countable trigger reports a `StreakProgress` entry `{ id, label, color, current, need, rearming }` to `HudState`. When `current > 0` (and the perk is not already active) or when `rearming > 0`, a compact progress pill renders above/beside the active perk stack (e.g., `BUTCHER 3/5`, `DEADEYE 2/3`, `BLOOD THIRST 2/4`, `HELLFIRE 7/10`, `SKYFALL 2/4`). Zero-progress streaks stay hidden so the HUD stays clean.

### 1.4 Brain Chip Play-Based Recharge
Every Brain Chip with a cooldown or meter defines an optional `chargeByPlay` rule. Performing the matching combat action trims remaining cooldown (or adds meter) immediately and flashes a subtle charge tick on the `T` chip badge.

---

## 2. Catalogue: Brain Chips (`family: 'chip'`)

All **15** Brain Chips below live in `src/contracts/chips.ts`. **Thermal** (`thermal`) is **kept and redesigned** (per owner override) as a toggleable "superior Sonar" reusing `src/vehicles/vision.ts` outlines + target brackets + dead-or-alive readout, with the AC-130 black-hot full-screen grade dropped. Every wave lock ≤ 16 (≤ wave 8 in Endless Humans).

| ID | Name | Maker | Price | Wave (EH) | Cooldown / Duration | Play Recharge | Mechanics & Visuals | Deadpan Council Catalogue Line |
|---|---|---|---:|---:|---|---|---|---|
| `sonar` | **Sonar** | Concordat | 0 (Issued) | 0 (0) | 8 s CD (3 s if ≤3 left) / 4 s reveal | −1.5 s per kill on a revealed enemy | Existing sweep + **Dead-or-Alive Readout**: standing living enemies highlight cyan (`#39e0ff`); knocked-down/ragdolled living or rising enemies (`downed \|\| rising > 0`) highlight **RED** (`#ff2e3a`); dead corpses highlight **GREY** (`#8b96a3`). | *Issued. A tap on the helmet and the whole site answers, sorted into standing, pretending, and paperwork.* |
| `thermal` | **Thermal** | Vernier | 1,900 | 5 (3) | Toggle on / off (no cooldown) | Toggle — no cooldown | **Superior Sonar that stays on while toggled.** Tap `T` to toggle continuous through-wall enemy outlines + screen-space corner brackets (reusing `src/vehicles/vision.ts` `highlightEnemyVision` + `EnemyBracketPool` / `.gn-tag`) with **zero black-hot full-screen grade**. Uses Sonar's dead-or-alive readout: amber standing (`#ffaa28`), **RED** ragdolled alive/rising (`#ff2838` + `ALIVE` tag), **GREY** dead corpses (`#707a88`). Also highlights mission `ThermalSources` (bulbs/cameras/breakers) and pauses automatically when seated in vehicles. | *Superior Sonar that never clocks out. Outlines every warm body behind concrete and sorts the standing from the pretending from the invoice-ready.* |
| `tag` | **Tag** | Vernier | 900 | 1 (1) | 18 s CD / 15 s window | −2.5 s per headshot | Tap `T` to open a 15 s tagging visor window. Holding crosshair within 4° of an enemy fills a 0.5 s reticle ring; on lock, enemy is **Tagged until death**. Shows through walls: HP bar, intact armour plate count/locations, and glowing weak-spot/vital markers (head/heart/back vent). Tagged enemies are shared with teammates and pay **+50% credits** on kill. | *Point at the problem for half a second and the Council files a full anatomical audit—health, plates, and where to invoice next.* |
| `focus` | **Focus** | Vernier | 2,200 | 6 (3) | 4 s meter / 18 s refill | +10% meter per headshot kill | Existing on-demand 0.35× world slow-mo (`playerDt` full speed). Obeys co-op team slow-mo board + notice. | *A brain chip that makes everyone else slow. It cannot make them stupid; the Council sells that separately, to the other side.* |
| `kata` | **Gun Kata** | Kinesis | 2,600 | 10 (5) | 18 s CD / 1.0 s hold charge | −1.5 s per akimbo kill | Existing akimbo hold-T lock & headshot burst within 22 m. | *Statistical analysis of ten thousand firefights, written behind the eyes. Requires two guns. The Council requires two signatures.* |
| `scramble` | **Scramble** | Compliance | 1,800 | 5 (3) | 20 s CD / instant cast (45 m ray) | −5 s per prisoner execution | Overloads target's neural link with a **RANDOM unpredictable result** (host-authoritative in co-op). **Infantry (4 rolls):** (1) pulls live grenade, screams, detonates after 2.2 s; (2) draws sidearm and shoots self; (3) goes berserk and fires on own squad for 12 s; (4) drops weapon and sprints screaming in circles for 8 s. **Tank (2 rolls):** (1) turns allied and fires on enemies for 14 s; (2) crew bails out and fights madly on foot. **Jet/Aircraft (2 rolls):** (1) turns allied for 15 s; (2) kamikazes into nearest enemy tank/cluster. **Visual tell:** crackling magenta-violet cranial arcs, glitch halo ring over head, `SCRAMBLED` world tag, unhinged **subtitle-only** barks (no TTS audio). Emits `scramble:triggered` hook for future squad radio reactions. Scrambled targets also count as **Tagged**. | *Transmits an unapproved firmware patch directly into the target's brainstem. The warranty covers none of the six known outcomes.* |
| `decoy` | **Decoy** | Nullform | 1,100 | 2 (1) | 16 s CD / 10 s holo | −2.0 s per dash within 5 m of an enemy | Projects a shimmering cyan-wireframe contractor hologram 4 m ahead (runs forward 3 m then holds/strafes). Draws enemy fire and aggro within 24 m (180 decoy HP). **Interaction:** if **Blast Boots** (or Blast Lining) is fitted, explodes on death/expiry (160 dmg, 7 m). | *A light-field intern who draws fire, holds the lane, and never files a workers' compensation claim.* |
| `bloodhound` | **Bloodhound** | Abattoir | 1,200 | 3 (2) | 18 s CD / 14 s active | −1.5 s per limb severed | Highlights all wounded enemies (<95% HP) with pulsing crimson trails on the floor and amplifies their bleed-out rate by **2.5×** (+6 HP/s baseline bleed on any wounded target). | *Maps every open artery in the building and encourages gravity to finish the sentence.* |
| `cookOff` | **Cook Off** | Kiln | 1,900 | 6 (3) | 22 s CD / instant (22 m radius) | −2.5 s per explosive kill | Deterministic RF detonation of every enemy grenade and ammo pouch within 22 m (cap: 12 blasts/cast, staggered over 0.25 s). Deals 110 explosive damage (3.5 m blast) per afflicted carrier; always the same reliable result, unlike Scramble. Counts toward Chain Reaction. | *Sends a polite induction pulse to every fuse and magazine in the room. Results are uniform, reproducible, and loud.* |
| `dread` | **Dread** | Compliance | 1,500 | 4 (2) | 22 s CD / 7 s panic (26 m radius) | −2.0 s per brutal kill (gib/slice/exec) | Broadcasts a sub-audible compliance horror tone on the enemy tactical net. Drops morale by **−55** and spikes Dread by **+35** for every enemy within 26 m via `src/enemies/outpost/morale.ts`: human soldiers panic, flee, freeze, or surrender immediately; swarm units flinch/scatter for 3.5 s. | *Plays thirty seconds of the Council's quarterly audit over the enemy squad frequency. Morale collapses on contact.* |
| `strafingRun` | **Strafing Run** | Aetherlift | 2,100 | 8 (4) | 24 s CD / 7 s active | −2.0 s per airborne kill | While active, every bullet/pellet hit you land while airborne spawns a 2.8 m / 55 dmg air-ground explosion at impact (respects global 6 blasts/frame cap). | *Authorises close air support from whichever altitude you happen to be jumping from.* |
| `phase` | **Phase** | Nullform | 2,000 | 7 (4) | 20 s CD / 4 s cloak | −2.5 s per unseen kill | Renders you invisible for 4 s (enemies lose sight & aggro; faint refractive shimmer to teammates). Your **first shot** out of Phase deals **3× damage** (respects global 6× damage cap) and breaks cloak. | *Steps you four seconds out of optical compliance. The first round back into reality arrives with accrued interest.* |
| `bulwark` | **Bulwark** | Rampart | 1,400 | 4 (2) | 20 s CD / 12 s wall (600 HP) | −1.0 s per 40 dmg absorbed/taken | Deploys a 3.6 m wide × 2.3 m tall bevelled holographic-framed ballistic barrier 2.8 m ahead. Blocks enemy bullets, pellets, and rockets while **letting player/teammate shots pass through cleanly**. Max 1 active per player (max 4 in co-op). | *One-way ballistic compliance glass. Their arguments stop on the front; yours proceed unopposed.* |
| `blink` | **Blink** | Kinesis | 1,700 | 5 (3) | 6 s CD (2 charges) / instant | −1.5 s per kill at >18 m/s | Instant teleport up to **16 m** along aim ray (stops safely 0.6 m before walls/floors via capsule sweep, clears collision cleanly). Preserves momentum; with **Momentum** streak active, adds +4 m/s forward impulse. | *Removes the corridor between where you are and where you would rather be. Billing continues during transit.* |
| `uplink` | **Uplink** | Concordat | 1,300 | 3 (2) | 14 s CD / passive share + active boost | −2.0 s per teammate assist/kill near you | **Co-op specialist.** Passively shares your Sonar dead/alive readout AND all your Tags (with full HP/armour/vitals) onto every teammate's screen. Tapping `T` fires a 24 m tactical sync pulse that restores **+25% brain chip charge** to all nearby teammates (and marks nearest 3 enemies in solo). | *Shares your visor feed with the rest of the team, so everyone can make the same mistake at the same time.* |

---

## 3. Catalogue: Hardware (`family: 'hardware'`, passive always on)

Jump Jet moves here out of v1's Move streak slot. 16 standard Hardware units + 3 Off-Label Hardware units = 19 total (Glare Shutters added 2026-12-04). Every wave lock ≤ 16 (≤ wave 8 in Endless Humans).

| ID | Name | Maker | Price | Wave (EH) | Body Region | Exact Numbers & Behaviour | Deadpan Council Catalogue Line |
|---|---|---|---:|---:|---|---|---|
| `jumpJet` | **Jump Jet** | Aetherlift | 1,800 | 6 (3) | Back | Existing twin-cell thruster pack (`MOVE.jet*`): 3 s fuel, climb/hover, replaces double jump. | *Two fuel cells on your back and a nozzle under each. The Council's position is that the stairs are still available.* |
| `blastBoots` | **Blast Boots** | Kiln | 1,300 | 3 (2) | Shins | Ground slams and falls >3.5 m emit a shockwave (6–13 m, 95–210 dmg, knockdown). **Rocket jumps deal 0 self-damage**. Dashing within 1.8 m of an enemy has a 75% chance to knock him flat (ragdoll knockdown). **Interaction:** Decoys explode on expiry/death. | *Reinforced soles with shaped discharge vents. The floor has lodged three separate complaints.* |
| `dermalPlating` | **Dermal Plating** | Rampart | 1,100 | 2 (1) | Chest | Max armour +50 (200 → 250); armour absorbs **78%** of incoming damage (was 66.7%); armour takes 20% less wear per hit. | *Sub-dermal ceramic tiles, riveted politely beneath the uniform. Expect to set off every archway between here and retirement.* |
| `secondHeart` | **Second Heart** | Rampart | 2,400 | 8 (4) | Chest | **Once per wave/round:** lethal damage leaves you at 1 HP, triggers a 1.5 s invulnerable defibrillation surge, restores **60 HP**, and fires an 8 m radial knockback pulse (staggering/knocking back enemies). Resets on `wave:clear`. | *A redundant cardiac pump held in escrow. Activates once per billing cycle; further fatalities are on your own time.* |
| `magBoots` | **Mag Boots** | Kinesis | 900 | 2 (1) | Shins | Wall run gravity-free hold **2.5×** (`0.9 s → 2.25 s`), max wall run **2.5×** (`1.8 s → 4.5 s`), wall run speed +20% (`15 → 18 m/s`). | *Electromagnetic treads that treat vertical surfaces as merely uncooperative floors.* |
| `longDash` | **Surge Thruster** | Kinesis | 1,500 | 4 (2) | Back | Replaces the 2 quick dashes with a **held, steerable long dash** on Shift (still NO sprint): hold Shift up to **0.75 s** at `22 m/s`, smoothly steerable by look/WASD (`4.5 rad/s`), exits at `16 m/s`, recharges over `2.2 s` proportional to burn used. Exclusive with `heavyFrame`. | *Replaces two brief impulses with one sustained, steerable argument with momentum. Still not a sprint; the Council does not recognise running.* |
| `recoilThrusters` | **Recoil Thrusters** | Aetherlift | 1,000 | 2 (1) | Left Arm | Firing while airborne applies backwards velocity impulse proportional to weapon recoil/pellets (`clamp(damage*pellets/28, 2.5, 11.5) m/s` — e.g. Deuce/Pump shotgun jump gives ~9–11 m/s lift!). | *Channels muzzle energy straight back into your frame. Aim at the floor to revise your altitude.* |
| `hydraulicArm` | **Hydraulic Arm** | Abattoir | 1,400 | 4 (2) | Left Arm | Melee hits launch enemies & ragdolls **2.4×** further (`+18 m/s` fling impulse). Pressing melee/interact on a severed limb (or holding melee after sever) **rips/grabs a loose limb and hurls it** at `34 m/s` for `140` blunt impact damage + knockdown. | *Industrial servo-actuators for the left arm. Rated for heavy lifting, structural demolition, and returning limbs to their colleagues.* |
| `blastLining` | **Blast Lining** | Kiln | 1,200 | 3 (2) | Chest | Your own explosions deal **65% less self-damage** and launch you **1.6×** further (huge rocket/satchel jump arcs). | *Blast-baffled vest lining. Converts self-inflicted negligence into rapid lateral travel.* |
| `steadyHand` | **Steady Hand** | Vernier | 850 | 1 (1) | Left Arm | Doubles ADS focus-zoom breath cap from **3.5 s → 7.0 s** (`src/weapons/adsZoom.ts`) and trims breath cooldown by 25%. | *Gyro-stabilised wrist dampers. Double the time to hold your breath; the Council does not bill for oxygen.* |
| `glareShutters` | **Glare Shutters** | Vernier | 900 | 2 (1) | Head | Flashbangs blind **60% less** (strength ×0.4) and for **half as long** (seconds ×0.5): dead ahead at 3 m, 0.96 for 5.3 s becomes 0.38 for 1.2 s (`GLARE_SHUTTERS`, `src/enemies/outpost/suppression.ts`). | *Photochromic eyelids that shut before you have formed an opinion about the light. Rated for flashbangs, arc welding and the annual review.* |
| `kineticPlating` | **Kinetic Plating** | Rampart | 1,600 | 5 (3) | Chest | Incoming damage charges a capacitor (`0..100`, +1.25 charge per 1 HP/armour lost). At **100**, automatically discharges a **9 m / 180 dmg** shockwave that knocks down nearby enemies and resets to 0. | *Stores every complaint filed against your torso and issues a single, forceful refund.* |
| `cloakWeave` | **Cloak Weave** | Nullform | 1,500 | 5 (3) | Chest | Standing still (`<1.2 m/s`) or crouching for **0.8 s** drops visual detection radius by **85%** (nearly invisible to AI perception past 4.5 m; breaks for 1.5 s on firing). | *Active-baffle fabric that edits you out of the room whenever you stop moving. Moving remains your own responsibility.* |
| `slideSpikes` | **Slide Spikes** | Kinesis | 950 | 2 (1) | Shins | Sliding into enemies within 1.35 m deals `65` impact damage (scales up to `115` at >18 m/s) and knocks them flat on their backs (0.6 s per-target cooldown). | *Tungsten shin spurs deployed on slide. Turns every low approach into an orthopaedic referral.* |
| `voiceBox` | **Voice Box** | Compliance | 1,350 | 4 (2) | Head | Surrendered human enemies (`kneeling`/`surrendered`) within 14 m can be commandeered (or auto-enlist when questioned): they stand, follow you, and **fight for you for 18 s** (max 3 active recruits) before collapsing/fleeing. | *Synthesises senior management's exact tone of voice. Surrendered staff promptly pick their rifles back up and shoot the other side.* |
| `fieldMedic` | **Field Medic** | Concordat | 1,200 | 3 (2) | Back | **Co-op:** revives downed teammates **3× faster** (`0.33×` hold time) and grants the revived teammate **+75 armour** immediately. (Solo fallback: stim injection takes 0.5 s instead of 1.0 s and adds +20 armour.) | *Trauma injector pack calibrated for team continuity. Gets colleagues upright before payroll notices they were horizontal.* |

### 3.1 Off-Label Hardware (`offLabel: true`, `maker: null`)
Fits in any open Hardware slot. Marked with a hazard-amber **OFF-LABEL · UNINSURED** badge in Procurement. Gives no Maker Set points.

| ID | Name | Price | Wave (EH) | Body Region | Benefit | Real Cost | Deadpan Council Catalogue Line |
|---|---|---:|---:|---|---|---|---|
| `glassJaw` | **Glass Jaw** | 1,600 | 4 (2) | Head | **2.0× outgoing weapon damage** (still clamped by global 6× cap). | **0.5× max health** (`100 → 50 HP` cap; overheal capped at `100`). | *OFF-LABEL. Removes all pain limiters and half the skull's structural margin. Twice the output, half the contractor.* |
| `bleeder` | **Bleeder** | 1,500 | 4 (2) | Left Arm | **Kills restore +22 HP** (works on every kill, not just vampire capsule) and grant +15% move speed. | **Constant −4 HP/s health drain** down to 1 HP (pauses between waves). | *OFF-LABEL. An open-loop adrenaline shunt that empties you onto the floor unless you keep refilling it from other people.* |
| `heavyFrame` | **Heavy Frame** | 1,800 | 5 (3) | Chest | **40% less damage taken** (`0.6×` incoming) and **85% less knockback taken**. | **Dash completely disabled** (exclusive with `longDash`); −12% base run speed. | *OFF-LABEL. Welds forty kilos of ballast straight onto your pelvis. Nothing moves you, including you.* |

---

## 4. Catalogue: Streak Implants (`family: 'streak'`)

8 existing v1 streaks + 12 new streaks = **20 total**. Every wave lock ≤ 14 (≤ wave 7 in Endless Humans).

### 4.1 Existing v1 Streak Implants (Kept, Assigned Makers, Now Upgradeable Mk II/III)

| ID | Name | Maker | Exclusive | Price | Wave (EH) | Trigger | Effect (Mk I) |
|---|---|---|---|---:|---:|---|---|
| `bloodthirst` | **Blood Thirst** | Abattoir | `gun` | 0 (Issued) | 0 (0) | 4 kills in 5 s | 2× dmg, bottomless mag, 2× shotgun pellets, refill mags. 10 s. |
| `hellfire` | **Hellfire** | Kiln | `gun` | 1,600 | 4 (2) | 10 kills in 10 s | Exploding bullets (6/frame cap); rockets 2.5× radius & instakill. 5 s. |
| `berserk` | **Berserk** | Rampart | `gun` | 2,400 | 6 (3) | Combo 15, +15 | Invulnerable, dual SMGs, 2× dmg, 1.5× rate, 1.4× speed, bottomless. 10 s. |
| `butcher` | **Butcher** | Abattoir | — | 600 | 1 (1) | Limbs off 5 enemies in 4 s | Every hit severs a limb. 8 s. |
| `chainReaction` | **Chain Reaction** | Kiln | — | 1,200 | 3 (2) | 4 kills from 1 explosion | Every corpse explodes (7 m, 150 dmg). 6 s. |
| `chainStorm` | **Chain Storm** | Kinesis | — | 2,800 | 10 (5) | Combo 30, +30 | Every kill throws 3 lightning arcs (80 dmg, 3 hops). 12 s. |
| `skyfall` | **Skyfall** | Aetherlift | — | 800 | 2 (1) | 4 airborne kills in 6 s | Unlimited air dash; ground slam detonates (7–16 m, 220 dmg). 8 s. |
| `overdrive` | **Overdrive** | Kinesis | — | 1,000 | 3 (2) | 5 kills in 10 s at >18 m/s | Damage scales with speed up to 3×. 10 s. |

### 4.2 New v2 Streak Implants (12)

| ID | Name | Maker | Price | Wave (EH) | Trigger | Effect (Mk I) | Deadpan Council Catalogue Line |
|---|---|---|---:|---:|---|---|---|
| `slowmo` | **SLOWMO** | Vernier | 0 (Issued, unfitted) | 0 (0) | 3 headshots in 3 s | World at 0.25× speed, player at full speed for 5 s. Co-op team slow-mo rules apply. | *Moved out of standard issue by popular request. Fit it when you want time to crawl; leave it in the drawer when you have places to be.* |
| `interrogator` | **Interrogator** | Compliance | 750 | 1 (1) | Question or capture a prisoner | In addition to intel/credits, grants a burst of **whatever you are lowest on**: +35% reserve ammo, +45 armour, or +40 HP (chosen by lowest current fraction). Capture rules stay unchanged (0.4 s hold). | *Extracts not just grid references, but whichever consumable your department is presently short of.* |
| `diveBomber` | **Dive Bomber** | Aetherlift | 950 | 2 (1) | 2 airborne kills in 5 s (or each airborne kill while active) | Active 8 s (and instant burst on trigger): every airborne kill refills **45% Jump Jet fuel** and **+1 air dash charge** immediately. | *Rewards firing from above with enough propellant to avoid coming back down.* |
| `frenzy` | **Frenzy** | Abattoir | 1,100 | 3 (2) | Sword/melee kills (1st heals; chain 5 in 8 s triggers burst) | Every sword/melee kill heals **+12 HP**; chaining **5 melee kills** activates a **6 s Frenzy Charge** (+35% swing speed, forward lunge boost on slash, +40% melee damage). | *Closes the gap between blade work and first aid. At five in a row the arm stops waiting for permission.* |
| `demolitions` | **Demolitions** | Kiln | 1,050 | 3 (2) | 3 explosive kills in 8 s | Active 10 s: every explosive kill restores **+1 grenade** (up to max) and increases blast damage +20%. | *Recycles shrapnel receipts directly into fresh grenades. Procurement calls it a circular economy.* |
| `executioner` | **Executioner** | Vernier | 1,150 | 3 (2) | Kill a Tagged enemy | Killing any Tagged enemy immediately **transfers the Tag to the nearest untagged living enemy** within 24 m and grants +15% fire rate for 5 s. | *The moment one file is closed, the cursor advances automatically to the next closest name.* |
| `deadeye` | **Deadeye** | Vernier | 1,350 | 4 (2) | 3 headshots in a row (no non-headshot enemy hits between) | Arms **1 Deadeye round** (lasts 10 s until fired): next bullet shot **pierces every body in a line** (`pierce: 12`, `bodyCost: 0`, `armorPiercing: true`, `1.6×` dmg) with a bright gold-cyan rail tracer. | *Three clean headshots earn one round that declines to stop at the first ribcage it meets.* |
| `reputation` | **Reputation** | Compliance | 900 | 2 (1) | 2 brutal kills (sever, gib, slice, or execution) in 6 s | Active 10 s: brutal kills deal **2.2× morale shock** to witnesses within 18 m, doubling surrender/flee/freeze chance in `src/enemies/outpost/`. | *Ensures the witnesses draw the correct administrative conclusion from what just happened to their sergeant.* |
| `rampage` | **Rampage** | Rampart | 1,250 | 4 (2) | Take ≥35 damage within 4 s (or drop below 55% HP) | Active 10 s: outgoing damage scales inversely with missing health, from **1.15× at 80% HP up to 2.0× at ≤20% HP** (capped by global 6×). | *Converts personal injury directly into muzzle energy. HR asks that you not read the calibration chart.* |
| `unseen` | **Unseen** | Nullform | 1,200 | 4 (2) | Kill an enemy who never spotted you (`!hasLos \|\| losAt === 0` or while cloaked/Phased) | Extends active Cloak/Phase by **+1.5 s**, refills **+40% current magazine**, and grants +25% move speed for 5 s. | *Penalises targets for failing to notice you by returning your ammunition and extending your invisibility.* |
| `momentum` | **Momentum** | Kinesis | 1,100 | 3 (2) | 3 kills in 7 s while moving >15 m/s | Active 10 s: **zero speed loss on landing** (no `landWeightSlow`, no `overspeedDecel` cap) and **sliding never loses exit speed** (`slideEndSpeed` preserves peak speed). | *Suspends friction for ten seconds. Where you end up is between you and the far wall.* |
| `squadLeader` | **Squad Leader** | Concordat | 1,300 | 4 (2) | **Co-op:** 3 team kills within 5 s (within 20 m) | Active 10 s: every kill by you or a nearby teammate charges **every teammate's active Brain Chip by +15%** (solo: 3 rapid kills in 4 s charges your own chip +20%). | *Turns coordinated fire into shared neural bandwidth. The Council counts this as a team-building exercise.* |

---

## 5. Maker Sets (9 Council Suppliers)

Fitting **2** or **3** items (across Streak Implants, Hardware, and Brain Chips combined) from the same Maker grants passive set bonuses. Displayed in Procurement's header strip and on item cards.

| Maker ID | Supplier Name | Build Archetype | Members | 2-Piece Bonus | 3-Piece Bonus |
|---|---|---|---|---|---|
| `aetherlift` | **Aetherlift Dynamics** | Air | `jumpJet`, `skyfall`, `diveBomber`, `recoilThrusters`, `strafingRun` | +25% airborne control & +0.75 s Jump Jet fuel | **Zero fall stagger** + airborne kills deal +25% damage |
| `abattoir` | **Abattoir Works** | Butcher | `bloodthirst`, `butcher`, `frenzy`, `hydraulicArm`, `bloodhound` | +30% limb sever chance & +15% melee speed | Severing a limb heals **+8 HP** and extends active Abattoir streaks by +1.5 s |
| `kiln` | **Kiln Industries** | Demolition | `hellfire`, `chainReaction`, `demolitions`, `blastBoots`, `blastLining`, `cookOff` | +20% explosion radius (player blasts) | **Complete immunity to your own explosions** (`selfDamage = 0`) |
| `vernier` | **Vernier Optics** | Marksman | `slowmo`, `deadeye`, `executioner`, `steadyHand`, `tag`, `focus` | +20% headshot damage & 0.3 s faster Tag lock | Headshots recharge Vernier Brain Chips 50% faster & extend Tagged bonus to **+25% damage** |
| `compliance` | **Compliance Acoustics** | Terror | `reputation`, `interrogator`, `voiceBox`, `scramble`, `dread` | +30% radius on Dread/Reputation/Voice Box | Panicked or Scrambled enemies take **+35% damage** from all sources |
| `rampart` | **Rampart Foundry** | Juggernaut | `berserk`, `rampage`, `dermalPlating`, `secondHeart`, `kineticPlating`, `bulwark` | +30 max armour & +25% Bulwark HP | **−15% incoming damage** from all sources while armour > 0 |
| `nullform` | **Nullform Systems** | Ghost | `unseen`, `cloakWeave`, `phase`, `decoy`, `blink` | Cloak Weave engages in 0.4 s & Phase lasts +1 s | First shot from Cloak/Phase/Unseen suppresses noise & deals **+50% bonus damage** |
| `kinesis` | **Kinesis Corp** | Speed | `overdrive`, `chainStorm`, `momentum`, `magBoots`, `longDash`, `slideSpikes`, `kata` | +12% movement speed & +20% dash recharge | Kills above 16 m/s instantly refund **35% dash charge** |
| `concordat` | **Concordat Relay** | Co-op | `squadLeader`, `fieldMedic`, `uplink`, `sonar` | +35% Sonar & Uplink range; −2 s Sonar cooldown | Teammates within 22 m gain **+15% damage & +15% chip recharge** |

---

## 6. Cross-Item Interactions (Synergies)

Built explicitly in `src/progression/synergies.ts` (pure helper queries + runtime hooks):

1. **Scrambled ⇒ Tagged:** Any enemy affected by `scramble` is automatically marked Tagged (visible through walls with HP/plates/vitals, triggers `executioner` transfer on death, pays +50% Tagged kill bonus).
2. **Tagged Kill Bounty:** Killing any Tagged enemy pays **+50% credits** in Procurement/Defense shops and emits a `TAGGED KILL` feed/float notice.
3. **Volatile Decoy (`decoy` + `blastBoots` or `blastLining`):** When a Decoy expires or is destroyed by enemy fire, it detonates (`160` dmg, `7 m` radius, zero self-damage).
4. **Arterial Harvest (`bloodhound` + `butcher` or `frenzy`):** Severing a limb while Bloodhound is active doubles bleed damage and heals +5 HP when a bleeding target dies.
5. **Chain Cook-Off (`cookOff` + `chainReaction`):** Kills from Cook Off count as valid non-Hellfire explosion kills toward Chain Reaction.
6. **Mass Defection (`dread` + `voiceBox`):** Enemies panicked by Dread have +35% surrender chance, creating immediate Voice Box recruits.
7. **Ghost Loop (`phase` + `unseen`):** Any kill made while breaking Phase triggers Unseen (+1.5 s Phase extension, +40% mag refill).
8. **Warp Momentum (`blink` + `momentum`):** Blinking while Momentum is active preserves full horizontal velocity and adds +4 m/s along exit heading.
9. **Aerial Refuel (`jumpJet` + `diveBomber`):** Airborne kills refill 45% jet fuel and 1 dash charge directly.
10. **Tactical Net (`uplink` + `sonar` + `tag`):** All Sonar red/grey ragdoll highlights and all Tag overlays replicate across every co-op screen.

---

## 7. Migration from v1

1. **`localStorage` (`op2.implants.worn`):** `lastWorn()` filters through `migrateImplantId(id)`. All 9 v1 IDs (`bloodthirst`, `hellfire`, `berserk`, `butcher`, `chainReaction`, `chainStorm`, `skyfall`, `overdrive`, `jumpJet`) keep identical IDs, with `jumpJet` transparently placed into the Hardware family slot!
2. **Thermal Kept & Redesigned — No Save Migration Needed:** Per owner override, `'thermal'` stays a first-class v2 `ChipId` (`CHIPS.thermal`, `CHIP_ORDER`, `REMOTE_CHIPS.thermal`), so **no save migration is needed for Thermal**:
   - Existing saves, co-op kits (`cleanKit`), and campaign missions (`src/campaign/missions/desertRaid.ts`, `quietTitle.ts`) referencing `'thermal'` keep `'thermal'` intact (`migrateChipId('thermal') === 'thermal'`).
   - `src/campaign/host.ts` `case 'chip'` fits AND selects `'thermal'` into hand (`chips.select(id)`) so Desert Raid's tunnel prompt (*"Press [T] for your Thermal Vision brain chip"*) activates Thermal on the very first tap.
   - `GradeName = 'thermal'` stays untouched for AC-130, Attack Chopper, and vehicles; PVP's separate `PvpBrainChipId` is untouched; on-foot Thermal no longer applies the black-hot screen grade.
3. **SLOWMO Removal from Core:** `CORE` becomes `['adrenaline', 'geneva']`. `slowmo` is added to `IMPLANTS` (`family: 'streak'`, `price: 0`, `wave: 0`), granted in `Loadout.reset()` as **owned but unfitted** so Crucible players no longer suffer unwanted slow-mo, while any player who wants it can fit it for 0 credits in Procurement or the Lab.
4. **Backward Compatibility for `?implants=0`:** Keeps all v1 perks earnable without slot gates for A/B comparison.

---

## 8. Co-op Rules & Host Authority

Per `CLAUDE.md` and `docs/notes/coop.md`:
1. **Team Slow-Mo (`slowmo`, `focus`):** Unchanged host-authoritative `SlowBoard` (`src/net/world/slow.ts`, `clock.ts`). Any player triggering `slowmo` (if fitted) or `focus` slows the world for all players and displays **"X used Focus" / "X earned SLOWMO"** on every screen. Never starts without that notice; respects the 12 s team budget.
2. **Host Authority for Enemy-Affecting Chips/Hardware:**
   - Guests send compact wire events (`chipAct` in `src/net/world/implants.ts` or extended `sonar.ts` / `worldProtocol.ts`) for `tag`, `scramble`, `cookOff`, `dread`, `decoy`, `bulwark`, `blink`, `phase`, `uplink`, `kineticPulse`, `blastBootSlam`.
   - The **host** validates range/line-of-sight/rate-limit, rolls the random Scramble outcome (so all clients agree on the exact outcome!), applies damage/morale/tagging, and broadcasts the authoritative visual/audio event (`tagState`, `scrambleFx`, `decoySpawn`, `bulwarkSpawn`, `chipFx`) to every peer.
3. **What Others See & Hear (`REMOTE_IMPLANTS` / `REMOTE_CHIPS` in `src/net/world/implants.ts`):**
   - Every new Brain Chip and visible Hardware/Streak has a declarative remote visibility row (`REMOTE_CHIPS`, `REMOTE_IMPLANTS`), mirrored on remote player bodies and world FX:
     - **Sonar / Uplink:** sweep ring + shared red/grey ragdoll readout + shared Tag overlays (`Uplink` or baseline Tag sharing).
     - **Thermal:** private continuous through-wall visor overlay + VehicleVision target brackets + red-alive / grey-dead readout (local `thermal_activate` audio; remote helmet-tap gesture).
     - **Tag:** tagged enemy marker + shared HUD reticle/bars for teammates.
     - **Scramble:** violet cranial lightning arcs + subtitle feed line + enemy friendly-fire/grenade/bailout state.
     - **Decoy:** hologram mesh visible to all players, draws host AI aggro.
     - **Bulwark:** one-way shield wall mesh visible to all; blocks host enemy projectiles.
     - **Phase / Cloak Weave:** remote player mesh shifts to translucent refractive shimmer.
     - **Blink:** start/end cyan distortion burst + teleport sound.
     - **Cook Off / Strafing Run / Blast Boots / Kinetic Plating:** host-authoritative blasts broadcast via existing `boom` / explosion path.
     - **Field Medic / Squad Leader:** faster revive hold ring on host & guest, +75 armour burst, team chip-charge pulse notice.

---

## 9. Performance Caps & Safety Budgets

- **Global Stacking Caps (`CAPS` in `src/progression/implants.ts`):**
  - Damage multiplier: `6×` (applies after Glass Jaw, Phase 3×, Rampage, Overdrive, Blood Thirst, Berserk, Quad, Mk III).
  - Fire rate multiplier: `2×` (akimbo counted as 2×).
  - Pellet multiplier: `2×`.
  - Exploding-bullet blasts per frame: `6` (shared by Hellfire AND Strafing Run).
  - Cook Off blasts per cast: max `12`, staggered `0.02 s` apart so never >2 per frame.
- **Active Entity Caps (pooled, zero hot-path allocation):**
  - Tagged enemies tracked simultaneously: max `32` (ring-evict oldest).
  - Active Scrambled enemies: max `8` per match (prevents AI thrash).
  - Active Decoys: max `1` per player (`4` in co-op).
  - Active Bulwark shields: max `1` per player (`4` in co-op).
  - Bloodhound glowing trails: max `16` enemies, sampled every `0.25 s` into existing decal/FX ring buffer.
  - Voice Box recruits: max `3` simultaneously.
  - Sonar & Thermal corpse memory: max `32` recent corpses (shared ring buffer, cleared on `reset()`).
  - Thermal / VehicleVision target brackets: pooled `MAX_ENEMY_BRACKETS = 48` (`EnemyBracketPool`).

---

## 10. Phased Build Order & Status Log

Built in clean, independently verified, individually committed phases on `dev`:

- **Step 1 (Spec):** `docs/proposals/implants-v2.md` — **BUILT** (`4577a6be`).
- **Phase 1 (Framework):** — **BUILT** (`e0db14fb`).
  - Three families (`streak`, `hardware`, `chip`) + 2→4 slot tracks (`STREAK_SLOT_WARES`, `HARDWARE_SLOT_WARES`, `CHIP_SLOT_WARES`) + `Loadout` & `ChipRack` v2 + Mk I/II/III streak upgrades.
  - Moved `slowmo` out of `CORE` into a 0-credit Streak Implant (owned by default, unfitted).
  - Maker Sets (`MAKERS`, 9 suppliers, 2pc/3pc resolver in `src/progression/synergies.ts`), Off-Label flag, play-based chip recharge hooks, HUD streak trigger progress (`HudState.streakProgress`).
  - Updated Procurement (`streaks`, `hardware`, `chips` pages + Maker Set strip + Mk II/III upgrade rows + Off-Label badges), Outpost Defense Infirmary compatibility, Lab cheat panel rows for all 3 families + Mk upgrades.
  - `src/characters/implants.ts` anatomical parts & `BodyStage` views for all new families/items.
- **Phase 2 (Priority Brain Chips — Sonar Dead/Alive, Tag, Scramble):** — **BUILT** (`285498c7`, refined in Phase 6).
  - Sonar 3-bucket dead-or-alive readout: **CYAN** standing, **RED** downed/ragdolled alive/rising, **GREY** dead corpses (capped at 32).
  - Tag brain chip: 15 s visor, 0.5 s crosshair lock ring (0.2 s with Vernier 2pc), persistent wall-penetrating HP / live armour-plate (`p.hp > 0`) / weak-spot (`HEAD`, `VITALS`, `FUEL TANK`, vehicle weak zones) overlay, +50% kill credits, shared in co-op, headshot recharge.
  - Scramble brain chip: random unpredictable infantry/tank/aircraft outcomes, crackling violet cranial halo + magenta highlight, unhinged subtitle-only lines (no TTS audio generated), `scramble:triggered` squad-radio hook, auto-Tags victim, execution recharge.
- **Phase 3 (Remaining Brain Chips — 9 chips):** — **BUILT** (`8c12422c`).
  - Decoy (+ Blast Boots Volatile Hologram synergy), Bloodhound, Cook Off (staggered max 12/cast), Dread (Outpost morale/surrender integration), Strafing Run (shares 6/frame bullet-blast cap with Hellfire), Phase (4 s cloak + 3× first shot), Bulwark (one-way deployable shield wall), Blink (16 m safe-clearance warp), Uplink (co-op share + 24 m +25% team chip-charge pulse).
- **Phase 4 (Hardware & Off-Label — 18 units):** — **BUILT** (`0010af33`).
  - Jump Jet moved to Hardware; Blast Boots, Dermal Plating, Second Heart, Mag Boots, Surge Thruster (`longDash`), Recoil Thrusters, Hydraulic Arm (fling + limb rip/throw), Blast Lining, Steady Hand (`adsZoom.ts` 3.5→7 s), Kinetic Plating, Cloak Weave, Slide Spikes, Voice Box, Field Medic; Off-Label: Glass Jaw, Bleeder, Heavy Frame.
- **Phase 5 (New Streak Implants — 12 streaks + Maker Set Runtime + Synergies):** — **BUILT** (`6eaadd9c`).
  - SLOWMO, Interrogator, Dive Bomber, Frenzy, Demolitions, Executioner, Deadeye, Reputation, Rampage, Unseen, Momentum, Squad Leader; runtime execution of all 9 Maker Set 2pc/3pc bonuses and all 10 cross-item synergies; HUD trigger progress pills (`src/progression/streaksV2.ts`).
- **Phase 6 (Co-op Wire, Docs, Visual Proof & Final Verification):** — **BUILT** (`5966aa35`).
  - Co-op wire (`src/net/world/implants.ts`, `REMOTE_CHIPS`, `REMOTE_IMPLANTS`, `IMPLANT_WIRE = { implant: 'fact' }`, host 120 ms rate-limiting & payload validation, no-echo `shared=true` Tag relay, Scramble outcome/subtitle relay, Decoy/Bulwark/Blink/Uplink/Squad Leader relay; `src/net/world/implants.test.ts` co-op proof tests).
  - Updated `docs/notes/progression.md` with Implants v2 documentation.
  - Captured and inspected dpr-2 1440×900 Playwright screenshots in `tools/out/implants-v2/`.
- **Phase 7 (Thermal Redesign — Owner Override):** — **BUILT** (this commit).
  - Kept id `'thermal'` and name `'Thermal'` (15 Brain Chips total; no save migration needed; Vernier Optics, 1,900 cr, wave 5).
  - Extracted shared `highlightEnemyVision` and `EnemyBracketPool` (`.gn-tags` / `.gn-tag`) into `src/vehicles/vision.ts` and wired `GunnerSeat.mark()`, `GunnerHud.tagEnemies()`, `Chips` (on-foot Thermal), and `TagHud` to share the exact same highlight & bracket implementation.
  - Dropped the AC-130 black-hot full-screen grade on on-foot Thermal; added Sonar's red-alive (`ALIVE` red bracket + crimson outline) / grey-dead (compact grey bracket + slate outline) readout and `ThermalSources` support; fixed `src/campaign/host.ts` `case 'chip'` to select Thermal into hand so Desert Raid's storm-sewer tunnel prompt works on the first T press.
  - Updated Procurement `Timing` display, Lab row (via `CHIP_ORDER`), co-op `REMOTE_CHIPS`, unit tests (`thermal.test.ts`, `chips.test.ts`, `net/team.test.ts`, `net/world/implants.test.ts`), docs, and dpr-2 Playwright visual proof (`thermal-active.png`, `shop-chips-thermal.png`).
  - **Honest caveats / future follow-ups:**
    - Scramble lines are intentionally subtitle-only (HUD feed + world overhead bubble); no TTS voices were generated pending owner approval.
    - Squad radio chatter reacting to `scramble:triggered` is hooked via the event bus (`uid`, `targetKind`, `outcome`, `position`, `line`, `squadId?`) ready for the voice/radio system to subscribe.
    - Co-op replication is verified via unit & multi-peer wire simulation tests (`src/net/world/implants.test.ts`); live two-tab WebRTC visual soaking can be added to the co-op matrix later.

- **Phase 8 (Finish: the pieces the review left unbuilt, 2026-12-02):** — **BUILT** (`026f8362`, `3eeeb537`, `ebdfb8a1`, `bab5f54b`, `df95b26a`, `52131860`).
  - **Decoy draws fire:** every enemy within 22 m of a hologram (180 HP, 10 s) senses, chases, aims at and shoots or claws it instead of the player (base enemies, outpost soldiers, ground vehicles); rounds and blasts that meet it hurt it. Registry `ctx.decoys` (`src/core/targets.ts`). Proof: four Endless Humans soldiers took it as their target, player hits 0 (7 hits / 73 damage without it).
  - **Bulwark stops projectiles:** enemy rockets, shells, grenades, bullets and rays crossing a wall from its front stop 0.12 m before the face and the wall pays their damage; enemy blasts through it are absorbed. The player's and teammates' fire passes. Proof: 3 rockets took the wall 600 → 381 HP, player hits 0.
  - **Scramble:** scrambled men walk the nav route through the normal movement step (never through walls); an allied tank, gunship or door gun fires its own weapons for the player's side at enemy men and machines for 12 s and never at the player, teammates or allies; a berserk man shoots only his own side.
  - **Hydraulic Arm:** a melee hit knocks a living man flat through the real gore knockdown (18 m/s along the strike) and he gets back up (~7 s); a corpse is thrown. The shared hardware knockdown (Blast Boots dash, Second Heart, Kinetic Plating, Slide Spikes, hurled limb) uses the same path.
  - **Voice Box recruits** follow the player over the nav (walk past 8 m, plant inside 5 m, break off a fight past 14 m) and shoot enemies they can see within 28 m (24 damage per 0.65 s), never the player.
  - **Concordat Relay 2pc** now really gives Sonar +35% reach and −2 s cooldown (1 s floor) and Uplink +35% radius.
  - **SLOWMO Mk II/III in co-op:** the team slow-mo lasts the perk's length (5 / 6.25 / 7.5 s + 0.25 s); the host clamps requests to 7.75 s; notice and 12 s team cap unchanged. Proof `time-mk3` in `coop-all.mjs`.
  - **Steady Hand** keeps its 7 s focus zoom (owner-approved); `CLAUDE.md` names it as the exception to the 3.5 s cap.
  - **Co-op Dread, Decoy, Bulwark:** a guest's cast runs on the host as that guest's (place within 16 m / 10 m of the guest, 1.5 s rate limit, HP and time clamped); the hologram and wall show on every screen and vanish everywhere when they break; a hologram draws the host's melee, aim and steering. Proof `chips-host` in `coop-all.mjs` (guest's hologram 180 → 82 HP on the host, guest hit 0 times).
  - **Still open:** a guest's tracers do not visibly end at a teammate's wall (the damage does stop); a guest's Bulwark cooldown is not shortened by what the wall absorbs on the host; a shell or rocket from a guest's allied machine is credited to the host once in flight; other enemies do not shoot back at Voice Box recruits; the host cannot tell a Mk I guest's SLOWMO request from a Mk III one.
