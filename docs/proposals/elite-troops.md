# Elite Troops — Design and Build Plan (v2)

**Mode:** Endless Humans Overtime (Round 11 onward, Kill House and The Office)  
**Base commit verified against:** `e225d8408` (`origin/dev`)  
**Status:** Revised design proposal incorporating owner feedback (plan only — no game code written)

## 0. Owner decisions after v2 (2026-12-08): these override anything below

- **Health 3x** the normal counterpart at round 10. **Armour plates stay at today's 1x size** (open question 1: answered).
- **Corpsman health = Rifleman (372)** (open question 2: answered). **Advisor health about 500.** One Advisor per Advisor team
  can patch teammates.
- **Shield about 2.2 m wide** (not 1.50 m), angular; the side wings **fold** to pass openings under 2.6 m (replaces the 40
  degree edge-cant). Three can shelter behind it.
- **Look:** angular slab armour, cyberpunk, all black, red glowing eyes and thin red accents, implants and tubes, not fully
  human, no clean skin. Advisors always male. The red enemy glow is an owner-approved exception to "warm colour only for
  the player".
- **Voices:** line Elites are villainous zealots, orc-like but tactical. Advisors are cocky untouchable badasses, **never
  whispering** (replaces section 10's "surgical whispers"). Nobody says "brother". Loyal to their own side. No franchise
  names or lore.
- Elites **never ignore a deserter**. Advisors ignore everyone who is not an Advisor.
- **They adapt to what the player leans on**, announced on the radio and visible: fire (coated suits, extinguishers), flash
  (shuttered visors), explosives (wider spacing, shield screens grenades, throw-backs), headshots and sniping (visor armour,
  smoke over long lanes, a counter-marksman), melee and rushing (more shotguns held tight), height (someone watches high, the
  marksman takes height), camping (flush and two-door breach), air support (disperse, get indoors, an extra rocket), shield
  piercing (shields angle and overlap).
- Elite versions of the built human specialists come in the last stage; Item 9 and the bosses are unchanged.

What is built of this so far, and the numbers as built: `docs/notes/elite-foundation.md`.

---

> **Note on ideas & code claims:** Everything in this document comes from the owner's original brief and v2 feedback unless explicitly tagged **(extra idea)**. Every claim about today's code cites a `file:line` opened on `origin/dev`; anything not opened is marked **not checked**.

---

## 1. Short Version

Past round 10 of Endless Humans, **Elite Troops** arrive alongside General Whitcombe's Garrison as a separate cybernetic faction. They look visibly not fully human: angular all-black slab armour, glowing red eyes and accents, and bloody-looking surgical implants, tubes, and hardware grafted into their bodies.

Every Elite has **3× the health** of its round-10 counterpart plus fire-resistant armour. The roster adds **Fast SMG Troopers**, **Light Machine Gunners** carrying the enemy Flail (800 RPM belt box), **Heavy Gunners** with a real long-barrelled rotary minigun that kills exposed players in under a second, and **Bulwarks** with a wide `1.50 m` angular shield sheltering up to three teammates. Every team includes a **Corpsman (Medic)**, and room-clearing teams bring **three shotgun Breachers**.

They hold tight formations, drag savable wounded under shield cover while leaving hopeless cases, and roll out ordinary fire until the third burn breaches their coating (bringing extinguishers if burned heavily, and shooting doomed burning allies). They ignore Dread, shrug off minor pain, and **never ignore a deserter**—even pausing the hunt during a gunfight to execute refusers once you break contact. On radio they sound like aggressive, villainous armoured zealots who are also sharp tactical operators.

The elite of the elite are **Advisor Teams**: 3–4 heavily cybernetic special-ops hunters teamed only with each other, ignoring all other troops while dropping smoke, vaulting cover, dive-shooting, and ambushing with flying kicks. Wiping an Advisor team is a major radio event.

---

## 2. What Exists Today (Verified on `origin/dev`)

`CLAUDE.md:89-103` already reflects Endless Humans Overtime. Rounds 1–10 belong to The Commander (`FINAL_WAVE = 10`, `src/enemies/outpost/overtime/plan.ts:70-77`); after round 10 the player accepts Overtime once under General Whitcombe, and **Overtime Stages 1–7 are already built** (`docs/notes/overtime.md`).

### Two Locked Owner Exceptions to Document Up Front
1. **Overtime "men stay men" rule (`CLAUDE.md:95-96`, `overtime/plan.ts:114`):** Normal Garrison soldiers stay locked at Round-10 stats (`statWave(n) = Math.min(n, 10)`). **Elite Troops** are a separate cybernetic faction with **3× Round-10 counterpart health**—not stat-inflated Garrison regulars.
2. **Art-direction warm-colour rule (`CLAUDE.md:226-227`, `docs/DESIGN.md:8,28-32`):** Normally the world stays cold blue and warm colour belongs only to player actions (Militia avoided red because red is Bureau/crosshair). **Owner-decided exception (v2 feedback):** Elite Troops intentionally wear **all-black angular cyber-armour with glowing red eyes and glowing red accents**. Future builders must preserve this exception and must not re-tint Elites back to cyan or blue.

### System-by-System Audit

| System | What Exists Today (`file:line`) | Action |
|---|---|---|
| **Human units, HP & plates** | 7 Outpost squad roles in `src/enemies/outpost/doctrine.ts:9,42-55` mapped from `src/enemies/data.ts:157-321`: `trooper` (70), `gunner` (90), `brute` (260, 6 plates `data.ts:204-211`), `rocketeer` (90), `sniper` (70), `riot` (130), `warden` (160). Plus `burner` (140, `data.ts:294-306`) and Overtime's `flameTrooper` (built on `trooper`, `overtime/troops/flameTrooper.ts:40-80`). Round-10 regular scaling: `waveScale(10).health = 1.765`, `damage = 1.45`, `speed = 1.054` (`data.ts:562-566`), `regular` toughness `1.0` (`rank.ts:42-47`, `outpost/index.ts:823`). Plates scale dynamically as `spec.hp * e.maxHealth` in `fitPlates` (`EnemyManager.ts:565`; definitions in `wounds/armour.ts:12-36`). | **Reuse** rigs, plates, and wound system; **Build new** 11 Elite unit profiles (`3×` W10 HP, no `RANKS` re-multiply). |
| **Player guns & armour damage rules** | Player `maxHealth = 100` (`src/player/tuning.ts:442`, `Player.ts:64-65`). `src/weapons/data.ts`: **SMG** (`smg`, lines `440-453`: `25` dmg, `0.075 s`, `30` mag, `2×` head, `light` armour class), **Harrow** (`harrow`, lines `476-492`: `60` dmg, `0.10 s`, `24` mag, `2×` head, `medium` class), **Pump Shotgun** (`shotgun`, lines `549-566`: `6 × 26 = 156` dmg, `0.55 s`, `6` mag), **FLAIL LMG** (`flail`, lines `529-548`, `docs/notes/weapons.md:439-464`: `100`-rd belt box, `0.075 s` / `800 RPM`, `36` dmg, `2.8 s` reload, `flail_shot`), **TROMMEL Minigun** (`trommel`, lines `986-995,1480-1486`: `0.04 s` / `1,500 RPM`, `0.7 s` spin-up, `1.1 s` spin-down, `120` mag). Armour damage (`src/enemies/damage.ts:486-526,1926-1938`, `wounds/rules.ts:152`): `HEAVY_ROUND = 60`; `light` deals `0.5×` plate wear (`0` bleed-through); `medium` (`>= 60` dmg) breaks any plate in 1 hit (`0` bleed-through); shotgun pellet 1 is `light`, pellet 2 is `medium` (breaks plate), pellets 3–6 bleed onto flesh. | **Use real numbers** for STK table, enemy Flail, and enemy Minigun parity. |
| **Enemy minigun & spin audio** | Outpost `machineGun` (`src/enemies/outpost/weapons.ts:218-222`) fires slowly at `gap: 0.085 s` (`~11.8 rps`), `damage: 4.2`, `windup: 0.55 s`, `traverse: 1.15 rad/s`, `loop: 'enemy_minigun_loop'`, with **no spin-up sound**. Swarm Brute (`src/enemies/attacks.ts:626,635`) fires at `rate: 12` and hacks `autocannon_zoom` (pitch `0.6`) for windup. **`enemy_minigun_loop`** (`src/audio/synth/recipes/enemies.ts:133-142`) **already exists in 3D (`loop3d`, `near: 10, far: 130`) at `0.04 s` (`25 rps`)**. Owner's real recordings `minigun_spinup` (`0.965 s`), `minigun_spin_loop` (`1.899 s`), `minigun_spindown` (`1.462 s`) exist (`src/audio/catalog.ts:758-760,956-958`) **only on 2D `MIX.loop2d`**—no 3D enemy spin sound exists yet. Existing `minigun` prop (`tools/bake/props.ts:102-127`) has short `0.62 m` barrels (`z = 0.30..0.92`) with magenta glow. | **Reuse** `enemy_minigun_loop` at `0.04 s`; **Add** 3D positional aliases (`enemy_minigun_spinup/spin_loop/spindown`) reusing existing `.mp3` files; **Build** long-barrelled rotary minigun prop. |
| **Shields & map clearances** | Current riot shield (`tools/bake/props.ts:177-198`, `src/enemies/armor.ts:833-841`) is a rounded shell only **`0.58–0.60 m` wide × `1.12–1.36 m` tall**. Counter table in `shieldRules.ts:44-200` (`facingCos = -0.35`, `strainThreshold = 100`, pierce/shatter/kick/3-katana/Gaff counters). Map openings: **Kill House** (`killhouse/plan.ts:21,35-38`): interior doors `4.0 m`, court `5.0 m`, decks `4.0 m`, gates `6.0 m`, waist cover `1.15 m` (`plan.ts:41`); **The Office** (`office/plan.ts:33-45,132-172`): interior doors **`2.0–2.4 m`**, main `3.0–6.0 m`, Stair A `3.0 m`, Roof Stair `2.8 m`, Fire Escape `2.4 m`, Skybridge `4.0 m`, Car Park ramps `6.0 m`. | **Keep** `shieldRules.ts` counters; **Build** `1.50 m × 1.75 m` angular Siege Shield + `40°` edge-cant passage rule for `< 2.6 m` Office doors/stairs. |
| **Squad, Platoon, stealth, smoke, leaps & routes** | `OutpostSquad` (`squad.ts:194-781`) has only 2 coarse fire teams (`squad.ts:298`). `PlatoonController` (`platoon/platoon.ts:48-250`) runs 7 schemes + 9 habits (`overtime/plan.ts:613-683`) on `RoomGraph` (`platoon/exits.ts:106-250`). **For Advisors:** `RouteFinder` (`routes.ts:1-75`) already prefers hidden out-of-LOS routes (`EXPOSED_COST = 5`, walking only—no jump links); `StealthDirector` (`stealth.ts:160-250`) and `perception.ts:192-211` already support crouch/quiet audio (`acoustics.ts:12,93-96`) and smoke vision blocking; `Commander.smoke` (`commander/smoke.ts:9-100`) provides co-op synced `6 m` / `13 s` smoke (`MAX_CLOUDS = 3`, pierced by Sonar brain chip `smoke.ts:3`); `leapTo(e, target, seconds, apex)` (`movement.ts:65-75`) and `dodge(impulse, cooldown, reactTime)` (`behaviours.ts:221-238`) already exist. **Enemy vaulting does NOT exist yet** (`rg "vault" src/enemies/` = 0 hits). Existing `AnimAction` (`core/contracts.ts:457-458`) and `PostureName` (`characters/animation/postures.ts:11-14`) lack dive-shoot, spinning kick, and vault animations. | **Reuse** `PlatoonController`, `RoomGraph`, `RouteFinder`, `Commander.smoke` (bump pool `3 → 5`), `leapTo`, `dodge`, `perception`; **Build** `elite/formation.ts`, `elite/advisors.ts`, enemy low-cover vault helper, and 5 Advisor animations. |
| **Wounded drag & rescue** | `assignAid` (`outpost/index.ts:2135-2184`) checks only `AID_DANGER = 5 m` (`index.ts:108,2141`) and indoor room flag (`2142`), ignoring LOS, active fire, and bleed clocks. `sendEscort` (`2171-2183`) sends 2 unshielded men straight to `hurt.e.position`; `aid` (`behaviours.ts:668-734`) has score `3` below `panic` (`4`), so taking fire aborts and `0.5 s` later another man runs into the same killbox. Drag `1.7 m/s` (`behaviours.ts:32`), treat `4.5 s` / `2.6 s` warden (`35-36`), revive `40%` HP (`37`). | **Reuse** `haul()` & `wounds.revive()`; **Build** Elite triage, shield-screen drag, and killbox lockout. |
| **Fire, pain, Dread & surrender** | `slowBurn.ts:29-60` & `EnemyManager.ts:1067-1242`: `30 s` burn, `ROLL_CHANCE = 0.35`, rolling out always forces non-combatant `burnSurvivor` (`EnemyManager.ts:1096-1112`). `burnt.ts:18,48-72` mutes radio on any burn. WP (`burnKind === 'wp'`) & thermite (`burnRate > 1`) cannot be rolled out (`slowBurn.ts:6-8`). `reactions.ts:20-62` (`FLESH`/`HEAVY` profiles) & `wounds/rules.ts:56-66` handle pain/screams. `morale.ts:13-26,115-179` & `outpost/index.ts:1627-1713` handle Dread & `collapse()`. `prisoners.ts:1-704` keeps `Tap [E]` question / `Hold [E] 0.4 s` capture. | **Change** burn/mute/morale/pain hooks for Elites; **Build** `thermalIntegrity`, combat roll, extinguishers, mercy shot, and remember-and-return deserter hunt. |
| **Built Overtime human specialists** | `overtime/plan.ts:933-1043`: `flameTrooper` (already covered as Elite Pyrotech), `moraleOfficer` (`976-990`, 14 m aura, 900 bounty), `airLiaison` (`949-960`, strike accuracy), `weaponsTeam` (`961-975`, 2-man capturable tripod gun), `optic` (`991-1005`, wall/smoke vision), `linkedPair` (`1006-1017`, 2-man nerve link + `CLEAN DISCONNECT`), plus `item9` (`1018-1042`, body `'new'`) and two bosses (`capturedFrame` R18/30/42, `provost` R24/36/48, `plan.ts:555-605`). | **Keep** Garrison versions & bosses/Item 9 unchanged; **Add** Elite versions of the 5 built human specialists in **Stage 8** (Sec. 11). |
| **Character pipeline & Bailiff contrast** | `docs/notes/characters.md:118-127,151-171,204-213`: offline SDF bake (`tools/bake/`), **12k–14k tris** per humanoid, two 1024 atlases per archetype (Atlas A sRGB albedo + metalness `<0.5` or emissive `>0.5`; Atlas B normal + roughness). **Bailiffs** (`characters.md:83-99`) are also black with small `#ff2a22` red stripes/slits, so Elite silhouettes must separate cleanly (angular jagged plates + exposed bloody cybernetic tubes/ports + bold twin/multi red glowing eyes vs Bailiff smooth glossy round helmets + clean cloth). | **Bake** angular cybernetic Elite archetypes within 12k–14k tri budget; test silhouette separation vs Bailiffs at 9 m and 25 m. |
| **Voices & chatter** | `VOICES` (`chatter/voices.ts:21-38`): indices `0..15` (`t2`–`t5` Garrison, pilots/crew, `14` Whitcombe, `15` Item 9). `Comms` (`comms.ts:36-78`) + `lines.json` (`0..4005`). Local **Breeze TTS 2** on RTX 4090 (`docs/notes/voices.md`); never use ElevenLabs without owner approval (`CLAUDE.md:63-65`). | **Append** `el1`–`el4` at indices `16..19`; add `ch.elite.*` + `advisorTeamWiped` rows. |

---

## 3. Roster, Look A, 3× Health & Weapons

### Visual Standard — Look A (Angular Black + Red Glow + Bloody Cybernetics)
- **Armour silhouette:** Sharp, faceted, chined **all-black** composite slab plates (matte carbon-black core with dark gunmetal bevels) — heavy angular pauldrons, geometric chest cuirass, jagged brow/jaw helmets. Adapted directly to OVERPOWERED 2's stylized readable proportions (`docs/notes/characters.md:118-127`, **12k–14k tris**, 2× 1024 atlases per archetype).
- **Red accents & eyes (recorded owner exception to `docs/DESIGN.md:8,28-32`):** Recessed **glowing crimson eyes** (twin optic slits on standard Elites; slit cyclops/visor bars on Bulwark and Heavy Gunner; multi-lens glowing red eye cluster on Advisors) plus crisp **glowing red trim accents** along pauldron edges, power-pack vents, and weapon coils (encoded in Atlas A emissive alpha `> 0.5`).
- **Bloody cybernetic enhancements (clearly not fully human):** Exposed dark-crimson surgical seams where armour bolts directly into flesh; thick ribbed power cables, respirator hoses, and translucent blood-dark fluid tubes running from skull/jaw mounts and collar rings into dorsal compute packs; riveted cranial data-ports and exposed hydraulic forearm/knee pistons.
- **Visual separation from friendly Bailiffs (`characters.md:83-99`):** Bailiffs are clean, smooth-helmeted, cloth-hooded police/security with a single thin sleeve stripe and zero exposed biology. Elites read immediately as jagged, hulking, red-eyed cybernetic monsters with hoses, grafts, and angular edge-glow.

### Complete Elite Roster (11 Units — 3× Wave-10 Counterpart Health)

Every Elite spawns at a single fixed `eliteFaction` tier (**never** multiplied again by `RANKS` in `rank.ts:42-47`), with **exact 3× the health of its Round-10 regular counterpart** (`baseHP × 1.765 × 3`). Bullet weapons keep **zero spread** (`CLAUDE.md:79`); only shotguns keep pellet spread.

| Elite Unit (`id`) | Normal Base (`W10 reg HP`) | Elite HP (`3× W10`) | Fitted Plates (`fitPlates` `spec.hp × maxHealth`) | Weapon & Key Stats | Visual & Cybernetic Signature | Formation / Combat Role |
|---|---|---|---|---|---|---|
| **Elite Rifleman** (`elite_trooper`) | `trooper` (`124`) | **372** | Carrier `0.50×` (`186`) + Helmet `0.30×` (`112`) = `298` | **Precision Burst Carbine** — 4-rd burst, `8` dmg/rd, `0.24 s` windup (normal rifle `0.26 s`, `weapons.ts:210`), `36` mag, zero spread + frags/smoke. | Angular black slab chest, twin glowing red eye-slits, jaw rebreather hose bolted into raw crimson collar seam, dorsal relay unit. | Wide flanker, door cutter, deserter enforcer, backup dragger. |
| **Elite SMG Trooper** (`elite_smg`) *(NEW)* | `trooper` (`124`) | **372** | Light Carrier `0.30×` (`112`) + Angular Visor `0.20×` (`74`) = `186` | **High-ROF Compact SMG** — `0.075 s` (`800 RPM`), `12`-rd burst, `4.5` dmg/rd, fast `0.20 s` windup, `36` mag, zero spread. Sprint `5.6 m/s`. | Lean angular plating, stripped-back thigh armour exposing hydraulic calf struts & crimson knee cables, compact black/red SMG with glowing mag strip. | Fast rusher, shield-wing sprinter, aggressive close flanker & cut-off. |
| **Elite Light Machine Gunner** (`elite_lmg`) *(NEW)* | `trooper` (`124`) | **372** | Carrier `0.50×` (`186`) + Helmet `0.30×` (`112`) = `298` | **Enemy FLAIL LMG** (`docs/notes/weapons.md:439-464`, `weapons/data.ts:529-548`) — `100`-rd belt box, **`0.075 s` (`800 RPM`)**, `24`-rd mobile bursts (`1.8 s`), `4.5` dmg/rd, `2.8 s` reload, `flail_shot` 3D audio. Move speed `4.5 m/s`. | Medium angular frame, right-shoulder ammo-feed brace, hanging red-lit `100`-rd belt box, articulated coolant tube from rib port to receiver. | Mobile base-of-fire; advances with squads & pours fast 800 RPM suppression between cover. |
| **Elite Breacher** (`elite_gunner`) | `gunner` (`159`) | **477** | Carrier `0.50×` (`239`) + Helmet `0.30×` (`143`) = `382` | **Combat Auto-Shotgun** — `9` pellets × `6` dmg, tight tactical spread, `8`-rd tube, `0.28 s` windup inside `12 m` + flashbang. | Heavy jagged shoulder pauldrons, red-trimmed buckshot chest rack, twin glowing crimson brow optics, exposed forearm servo-pistons. | Close-assault fan-out behind shield; **3×** in Breach & Flush room-clear teams. |
| **Elite Heavy Gunner** (`elite_brute`) | `brute` (`459`) | **1,377** | 6 Brute plates (`data.ts:204-211`): chest `207`, back `193`, abdomen `151`, arms `96×2`, head `110` = `853` | **Long-Barrelled 6-Barrel Rotary Minigun** — **`0.04 s` (`25 rps` / `1,500 RPM`)**, `4.5` effective dmg/rd (`112.5 DPS`), `60–75` rd burst, `0.95 s` spin-up, `0.85 rad/s` firing traverse, zero spread. | Hulking `1.12×` brute frame, massive chined black carapace, dorsal drum backpack + articulated feed chute, bloody chest/neck spinal cables, **long `1.1 m` 6-barrel rotary gun** with red-hot motor housing. | Anchor & lane shredder; kills exposed players in `< 1 s`, fires through gaps. |
| **Elite Ordnance** (`elite_rocketeer`) | `rocketeer` (`159`) | **477** | Carrier `0.50×` (`239`) + Helmet `0.30×` (`143`) = `382` + rear munition pack (`160` dmg / `5.5 m` burst) | **Tactical Launcher** — `50` dmg / `5 m` rocket (`1.1 s` lock tone + red laser) OR bounce-flush grenade **(extra idea)**. | Left-shoulder servo recoil brace bolted through collarbone, glowing crimson rangefinder eye, armoured rear pack with red vent weak point. | Back-line cover breaker & anti-camper flusher. |
| **Elite Marksman** (`elite_sniper`) | `sniper` (`124`) | **372** | Light Vest `0.30×` (`112`), **no helmet** | **Marksman Rifle** — `62` dmg / `88` dmg if still `>= 1 s` (`weapons.ts:35-38`), zero spread, thin crimson tracking laser `1.15 s` + chime `0.35 s`. | Hooded matte-black angular rig, grafted crimson multi-lens optic replacing right eye with cheek wires, long rifle. | Elevated overwatch (`22–45 m`), locks lanes & covers drags. |
| **Elite Bulwark** (`elite_riot`) | `riot` (`229`) | **687** | Helmet `0.30×` (`206`), no chest carrier (`ARMOUR.shield`, `armour.ts:27`) + **`1.50 m × 1.75 m` Angular Siege Shield** (`strainThreshold: 140`) | **Angular Siege Shield + Heavy Sidearm** — `3`-rd bursts `8` dmg/rd + servo shield bash `22` dmg (`weapons.ts:465` normal `16`). | Broad chined exo-torso, servo-locked left arm grafted into shield spine, recessed red visor slit, blood-dark hydraulic collar tubes. | Mobile wall sheltering **up to 3 Elites**, wounded-drag screen, VIP shield. |
| **Elite Corpsman** (`elite_warden`) | `warden` (`282`) | **846** | Carrier `0.50×` (`423`), **no helmet** (`ARMOUR.medic`, `armour.ts:28`) | **Tactical Carbine** (`3`-rd × `7.5` dmg) + surgical injector rig + adaptive foam extinguisher canister. | Black angular plates with stark glowing crimson cross accents, dorsal blood-red/clear plasma-injector tubes feeding shoulder nozzles, cranial triage optic. | **Present on EVERY non-Advisor team**; smart triage, fast `2.4 m/s` drag, `2.0 s` revive (`65%` HP), fire suppression. |
| **Elite Pyrotech** (`elite_flamer`) | `flameTrooper` (`124`)\* | **372** | Carrier `0.45×` (`167`) + Helmet `0.30×` (`112`) = `279` + rear tanks (`6 m` / `150` dmg burst) + ordinary-fire proof | **Pressurized Thermal Lance** — `11.5 m` reach, `4 s` floor/door denial patches, `0.55 s` igniter hiss. | Sealed black angular hazard suit, ribbed glowing red visor, twin black/red dorsal tanks bolted via umbilical tubes into chest harness. | Room-clear flusher alongside 3 Breachers behind Bulwark. |
| **Advisor** (`elite_advisor`) *(NEW)* | `trooper` (`124`) | **372** | Light Chest `0.35×` (`130`) + Cyber Mask `0.25×` (`93`) = `223` | **Suppressed Hunter Carbine** (`0.065 s`, `6` dmg/rd, zero spread) + dual dive-pistols + hydraulic spinning kick (`32` dmg) + smoke charges. | Lean all-black angular exo-weave, glowing multi-lens crimson eye array, raw bloody cranial/spinal ports & neck hoses, exposed carbon-piston jump legs. | Standalone **3–4 man special-ops hunt team**; ignores all non-Advisors (Sec. 5). |

*\*Note on Pyrotech base:* Overtime's active flamer is `flameTrooper` (`body: 'trooper'`, `124` W10 HP → **`372`** HP; `overtime/plan.ts:935`). If measured against Crucible's `burner` (`140` base / `247` W10), `3×` would be `741` HP; `372` HP matches Overtime's actual `flameTrooper` and keeps rear-tank counterplay crisp.

---

### Total Toughness & Shots-to-Kill Table (Real `src/weapons/data.ts` Numbers)

Computed with the real weapon & armour code on `origin/dev` (`src/weapons/data.ts:440-566`, `src/enemies/damage.ts:486-526,1926-1938`, `src/enemies/EnemyManager.ts:565`):
- **SMG (`smg`):** `25` body / `50` bare head (`0.075 s`, `30`-rd mag). Class **`light`** → deals `12.5` wear/shot to plates (`0` bleed-through until plate breaks).
- **Harrow (`harrow`):** `60` body / `120` bare head (`0.10 s`, `24`-rd mag). Class **`medium`** (`>= 60` `HEAVY_ROUND`) → **1 shot shatters any plate regardless of plate HP** (`0` bleed-through on the shattering shot).
- **Pump Shotgun (`shotgun`):** `6` pellets × `26` = `156` body / `312` bare head (`0.55 s`, `6`-rd tube), assuming all 6 pellets land. Per `damage.ts:1926-1936`, pellet 1 = `light`, pellet 2 = `medium` (shatters plate), pellets 3–6 hit flesh (`104` body / `208` head on blast 1; full `156` / `312` on subsequent blasts).

| Elite Unit | Base HP (`3× W10`) | Total Plate HP (Chest / Head) | Total Toughness (HP + All Plates) | SMG Shots (Body / Head) | Harrow Shots (Body / Head) | Pump Shotgun Blasts (Body / Head) |
|---|---:|---:|---:|---:|---:|---:|
| **Elite Rifleman** | 372 | 298 (`186` / `112`) | **670** | **30 / 17** | **8 / 5** | **3 / 2** |
| **Elite SMG Trooper** | 372 | 186 (`112` / `74`) | **558** | **24 / 14** | **8 / 5** | **3 / 2** |
| **Elite LMG (Flail)** | 372 | 298 (`186` / `112`) | **670** | **30 / 17** | **8 / 5** | **3 / 2** |
| **Elite Breacher** | 477 | 382 (`239` / `143`) | **859** | **40 / 22** | **9 / 5** | **4 / 2** |
| **Elite Heavy Gunner** | 1,377 | 853 (`207` chest / `110` head; 6 plates) | **2,230** | **73 / 37** | **24 / 13** | **10 / 5** |
| **Elite Ordnance** | 477 | 382 (`239` / `143`) | **859** | **40 / 22** | **9 / 5** | **4 / 2** |
| **Elite Marksman** | 372 | 112 (`112` / `0`) | **484** | **24 / 8** | **8 / 4** | **3 / 2** |
| **Elite Bulwark** *(past shield)* | 687 | 206 (`0` / `206`) | **893** *(+ shield)* | **28 / 31**\* | **12 / 7** | **5 / 3** |
| **Elite Corpsman** | 846 | 423 (`423` / `0`) | **1,269** | **68 / 17** | **16 / 8** | **6 / 3** |
| **Elite Pyrotech** | 372 | 279 (`167` / `112`) | **651** | **29 / 17** | **8 / 5** | **3 / 2** |
| **Advisor** | 372 | 223 (`130` / `93`) | **595** | **26 / 16** | **8 / 5** | **3 / 2** |

*\*Bulwark anomaly:* Because `ARMOUR.shield` (`armour.ts:27`) gives a helmet (`206` HP) and no chest plate, breaking the helmet takes `17` SMG rounds before headshots deal flesh damage—making SMG headshots (`31`) slower than bare-chest shots (`28`).

#### Sponginess Verdict & One Concrete Alternative (Keeping 3× HP Unchanged)
- **What comes out absurdly spongy:** Because `fitPlates` (`EnemyManager.ts:565`) multiplies plate HP by `e.maxHealth`, tripling HP **also triples every armour plate**. On top of that, `warden`'s high base (`282` W10) puts the Medic at `846` HP. Specifically:
  - **Elite Heavy Gunner (`1,377` HP / `2,230` total):** **73 SMG body shots** (2.43 magazines), **24 Harrow body shots** (an entire magazine), **10 Pump Shotgun blasts** (forces a mid-kill reload even at point-blank).
  - **Elite Corpsman (`846` HP / `1,269` total):** **68 SMG body shots** (34 rounds just to strip the chest plate!), **16 Harrow body shots**—he is tougher than the Bulwark shield-bearer (`687` HP) and appears on **every** Elite team.
  - **Elite Breacher & Ordnance (`477` HP / `859` total):** **40 SMG body shots** (1.33 magazines each—and Breach & Flush brings **three** Breachers at once).
  - **Elite Bulwark (`687` HP):** `206`-HP helmet punishes SMG headshots (`31`) versus bare chest (`28`).
- **One Alternative (does NOT alter the owner's 3× HP rule):** Keep every Elite at **exact 3× Wave-10 HP**, but **cap Elite plate HP at flat Wave-10 (`1×`) values** (`spec.hp × w10RegularHP` instead of `spec.hp × eliteMaxHealth`). Plates still absorb opening shots and reward medium/heavy rifles, without turning light guns into 30–70 round slogs:
  - Rifleman / LMG SMG body drops **`30 → 20`** (`head 17 → 11`); Breacher **`40 → 27`**; Heavy Gunner **`73 → 62`** (`head 37 → 31`); Bulwark SMG head fixes **`31 → 20`**; Corpsman **`68 → 46`**. (Harrow and Pump numbers stay nearly identical because medium rounds already shatter any plate in 1 hit.) See **Open Question #1** (and **#2** for Corpsman base HP).

---

### Deep Dive: Heavy Gunner's Real Rotary Minigun, Light Machine Gunner (Flail), Fast SMG & Wider Angular Shield

#### 1. Heavy Gunner — Real Long-Barrelled Minigun
- **Weapon model (fixes owner's complaint about the short minigun in `tools/bake/props.ts:102-127`):** Replace the `0.62 m` short-barrel prop with a **hulking long-barrelled 6-barrel rotary minigun** (`~1.10 m` barrel assembly, `~1.38 m` overall length, dual heat-clamp rings, underslung chainsaw/cradle grip, dorsal ammo drum with articulated brass/black feed chute, glowing red drive motor housing).
- **Rate of fire & damage:** Fires at true minigun cadence matching the player's **TROMMEL** (`0.04 s` = **`25 rps` / `1,500 RPM`**, `weapons/data.ts:988`), **`4.5` effective damage per round** (final post-scaling damage at Round 11+), zero bullet spread, `60–75` round bursts (`2.4–3.0 s` continuous stream), `2.2 s` cooldown/heat vent between bursts.
- **Time to kill the player (`maxHealth = 100`, `src/player/tuning.ts:442`):**
  - Full beam hit (stationary/caught in open): `23` rounds × `0.04 s` = **`0.88 s`** (`112.5 DPS`).
  - Moving/strafing player catching ~65% of the stream: **`~1.35 s`**.
  - Genuinely terrifying—stepping into an already-spun lane is near-instant death.
- **Tells (must be unmistakable before round 1 lands):**
  1. **`0.95 s` mandatory spin-up:** Barrels visibly blur into rotation, red drive motor flares bright crimson, barrel tips glint, and a loud positional 3D whine plays (`enemy_minigun_spinup`).
  2. **Voice tell:** Heavy Gunner roars on spin-up (*"Barrels hot! Grind him to paste!"* / *"Spinning up—clear the lane!"*).
  3. **Tracer wall:** Dense crimson-white tracer stream during fire (`enemy_minigun_loop`).
- **Counters:**
  - **Slow firing traverse (`0.85 rad/s`):** Dashing perpendicular (`Shift`) outruns his barrel swing cleanly.
  - **Rooted while firing (`0.12×` walk speed):** Breaking LOS around hard cover wastes his `2.4–3.0 s` burst.
  - **Predictable windows:** Punish during the `0.95 s` spin-up and `2.2 s` spin-down/vent cooldown; high-calibre headshots, explosives, katana/melee flanks, and rear dorsal pack stagger/cancel spin-up.
- **Audio status (verified):**
  - `enemy_minigun_loop` (`src/audio/synth/recipes/enemies.ts:133-142`) **already runs at `0.04 s` (`25 rps`) in 3D (`loop3d`)**—reuse directly!
  - `minigun_spinup` (`0.965 s`), `minigun_spin_loop` (`1.899 s`), `minigun_spindown` (`1.462 s`) exist in `src/audio/catalog.ts:758-760,956-958` **only on 2D `MIX.loop2d`**. Add 3D positional catalog aliases (`enemy_minigun_spinup`, `enemy_minigun_spin_loop`, `enemy_minigun_spindown`) pointing to the same `guns/minigun_spin*.mp3` files on `loop3d`/`enemyFx` (`near: 10, far: 130`), replacing the swarm Brute's `autocannon_zoom` hack (`attacks.ts:626`).

#### 2. Light Machine Gunner — Enemy FLAIL
- Carries the enemy counterpart of the player's **FLAIL** (`docs/notes/weapons.md:439-464`, `src/weapons/data.ts:529-548`): belt-fed **`100`-round box**, **`0.075 s` (`800 RPM`)**, `4.5` effective dmg/rd (`60 DPS`, `1.7 s` stationary TTK), `20–28` round bursts (`1.5–2.1 s`), zero spread, **`2.8 s` belt-box reload** after 4 bursts.
- Moves much faster than the Heavy Gunner (`4.5 m/s` vs `2.8 m/s`, `0.45×` walk speed while firing bursts) so he advances right behind Bulwarks or sprints into flanking lanes with Blitz teams, keeping relentless belt-fed pressure on cover while giving the player a crisp `2.8 s` reload punish window. Uses a 3D positional variant of `flail_shot` (`catalog.ts:928`).

#### 3. Fast SMG Troopers
- Fastest non-Advisor Elite (`5.6 m/s` sprint, `0.78×` strafe-fire speed), lighter angular plating (`186` plate HP vs Rifleman's `298`), carries a black-and-red compact `800 RPM` (`0.075 s`) SMG firing crisp `12`-round bursts (`4.5` dmg/rd, `0.20 s` windup, zero spread).
- Designed to exploit gaps: darts out alongside Breachers, cuts off retreating players through side doors, and punishes reloads before the player can reset.

#### 4. Bigger, Wider, More Angular Shield (Elite Bulwark)
- **Dimensions:** **`1.50 m` wide × `1.75 m` tall** (up from current riot shield's `0.58–0.60 m × 1.12–1.36 m` in `tools/bake/props.ts:177-198`, `armor.ts:833-841`).
  - Built as a sharp-faceted hexagonal/trapezoidal **Angular Siege Shield**: `0.90 m` central armoured slab flanked by two `0.35 m` bevelled side wings canted back `30°` (giving `1.50 m` effective frontal cover width) with a recessed glowing red optical slit and ground-skimming blast edge.
- **How many Elites fit behind it:** **Up to 3 Elites** in open ground—2 Breachers or Fast SMGs side-by-side at `(±0.45 m, -1.6 m)` plus 1 Corpsman or Rifleman centred at `(0, -2.6 m)`.
- **How it passes real doors and stairs:**
  - **Kill House** (`killhouse/plan.ts:21,35-38`): interior doors `4.0 m`, court doors `5.0 m`, catwalks `4.0 m`, perimeter gates `6.0 m` → `1.50 m` shield passes straight through square-on with `2.5+ m` clearance.
  - **The Office** (`office/plan.ts:33-45,132-172`): main doors `3.0–6.0 m`, Skybridge `4.0 m`, Car Park ramps `6.0 m`, Stair A `3.0 m`, Roof Stair `2.8 m` → straight through (`>= 1.3 m` margin).
  - **Tight Office interior doors (`2.0–2.4 m`) & Fire Escape (`2.4 m`):** Whenever the Bulwark's path enters an opening `< 2.6 m` wide (or turns on a stair landing), he automatically executes an **Edge-Cant ("fold-cant")** turning the shield `40°` edge-on, shrinking effective passage width from `1.50 m` to **`~1.05 m`** (`0.95 m` margin inside a `2.0 m` door). His navigation body radius stays `0.58 m` so `1 m` nav cells never wedge. The 2–3 sheltered teammates compress into single file through the doorway and fan back out into the `1.50 m` shield shadow immediately on exit.
- **Counters:** All `shieldRules.ts:44-200` counters stay intact (kick, Bellows, 3 quick katana swings, Auger/Sabot/Autocannon pierce, Lance full-charge, Mattock slug, Gaff pin, explosives behind wings, elevated shots from decks/F2), with `strainThreshold` raised from `100` to `140`.

---

## 4. Formations and Team Tactics

Normal Outpost squads only separate into a coarse `team 0` (base) and `team 1` (flank) (`squad.ts:298`). Elite Troops spawn as **named 5–6 man Fire Teams** with a live **Formation Anchor** and explicit metric slot offsets. **Every non-Advisor Elite team includes an Elite Corpsman (Medic)**, and the room-clearing team carries **three Breacher shotgunners**.

### Named Elite Team Types

| Team Name | Size | Composition *(Every Non-Advisor Team Has a Medic)* | Primary Mission |
|---|---|---|---|
| **Phalanx Team** *(core formation)* | 6 | 1 Bulwark (`1.50 m` wide shield), 1 Breacher, 1 Fast SMG Trooper, 1 Flail LMG *(or Heavy Gunner Minigun from R15+)*, 1 Rifleman, **1 Corpsman (Medic)** | Wide-shield frontal push sheltering 2–3 men + close fan-out + wide flank + gap-shooting suppression + medic sustain |
| **Breach & Flush Team** *(room clear)* | 6 | 1 Bulwark, **3 Breachers (shotgunners)**, 1 Pyrotech, **1 Corpsman (Medic)** | Brutal room-clearing breach: 3 shotguns + flame lance surging out from behind the `1.50 m` shield, backed by a dedicated medic |
| **Blitz Assault Team** *(NEW)* | 5 | 2 Fast SMG Troopers, 1 Flail LMG, 1 Rifleman, **1 Corpsman (Medic)** | High-speed flanking, multi-door cut-offs, and relentless 800 RPM mobile pressure |
| **Hammer & Anvil Team** | 6 | 1 Heavy Gunner (Minigun), 1 Ordnance, 1 Marksman, 1 Flail LMG, 1 Rifleman, **1 Corpsman (Medic)** | Long-lane minigun lockdown, cover destruction, elevated sniper overwatch, mobile LMG wing, medic sustain |
| **VIP Escort Detail** | 5 | 1 Bulwark, 1 Breacher, 1 Fast SMG Trooper, 1 Flail LMG, **1 Corpsman (Medic)** | Latches onto a living Morale Officer, Platoon Leader, or Boss (Provost / Rook) and shields them under fire |
| **Advisor Team** *(standalone — Sec. 5)* | 3–4 | **3–4 Advisors ONLY** *(never mixed, no Corpsman)* | Relentless acrobatic stealth/smoke hunt; completely ignores all other teams and Garrison troops |

### The Revised Phalanx Team — Top-Down Diagram (`1.50 m` Wide Angular Shield + Medic)

Axes are relative to the **Bulwark (Shield)** facing the player (`+Y` = toward player, `±X` = lateral left/right):

```text
                           [  PLAYER  ]
                                |
                                |  (contact: 12-22 m -> closing: <= 10 m)
                                v
                 <-- fan-out    |    fan-out -->
             (-2.8 m, +1.5 m)   |   (+2.8 m, +1.5 m)
                                |
                     /=====================\
                    /   [ BULWARK (1.50m) ] \      <-- Anchor (0, 0), canted side-wings
                     \_____________________/
                        |               |
         (-0.45 m, -1.6 m)             (+0.45 m, -1.6 m)
           [BREACHER]                    [FAST SMG]   <-- Both tucked cleanly inside 1.50 m shadow
                                |                         (plus room for Corpsman right behind!)
                          (0, -2.8 m)
                          [CORPSMAN]                  <-- Medic sheltered behind shield, ready to drag/heal

      (-9.5 m, -3.0 m)
      [RIFLEMAN]                                      <-- Wide flanker (60-90 deg off-axis)
             \
              \        (2.5 m firing gap)
               \      |                 |
                      | [FLAIL LMG /    |             <-- Hunkers back (+2.2 m, -7.5 m), threads
                      |  HEAVY MINIGUN] |                 800 RPM Flail or 1500 RPM Minigun through gap!
```

### Slot Positions & Behaviour by Phase

| Role | Slot Offset (vs Shield Anchor) | Approaching (`> 22 m`) | In Contact (`10–22 m`) | Closing (`<= 10 m` or Breach) |
|---|---|---|---|---|
| **Bulwark (`1.50 m` Shield)** | `(0, 0)` — point | Leads at `3.3 m/s`, edge-cants `40°` through `< 2.6 m` doors | Advances cover-to-cover at `2.5 m/s`, pauses `1.2 s` at corners so team snaps into shadow; offsets `1.2 m` off corridor centre to open an MG firing seam | Plants at `4–5 m`, threatens `22` dmg bash, roars *"Break out! Tear him apart!"* |
| **Breachers & Fast SMG** | `(±0.45 m, -1.6 m)` *(Breach & Flush: 2 at `-1.6 m`, 3rd at `(0, -2.5 m)`)* | File tight behind shield; single-file through `< 2.6 m` doors | Stay strictly inside the `1.50 m` shield shadow (`<= 2.6 m` back), peeking on player reloads | At `<= 10 m`, **sprint-fan (`5.6–5.8 m/s`) `2.5–4.0 m` wide left and right**, unloading shotgun blasts / 800 RPM SMG bursts from split angles |
| **Corpsman (Medic)** | `(0, -2.8 m)` — rear shield pocket | Rides mid-column behind shield | Tracks lowest-HP squadmate, preps smoke / extinguisher if carried | Stays `3–5 m` back; drags viable casualties under Bulwark's wide shield (Sec. 6) |
| **Flail LMG / Heavy Minigun** | `(±2.2 m, -7.5 m)` — offset rear base | Trails rear of column (`4.5 m/s` LMG / `2.8 m/s` Heavy) | Plants on cover `6–10 m` back, `1.8–2.5 m` off shield centreline; raycast verifies `>= 0.7 m` friendly clearance before firing through the gap | Pins retreat routes; Flail LMG repositions aggressively with Blitz teams while Heavy Gunner locks entire lanes |
| **Rifleman / Pyrotech / Ordnance / Marksman** | Rifleman `(±9 m, -3 m)`; Pyrotech `(0, -2.4 m)` on Breach; Ordnance `(0, -14 m)`; Marksman `22–45 m` high | Riflemen split to flank routes early | Riflemen flank `60–90°` off-axis; Pyrotech rides behind shield to flame rooms; Ordnance breaks camped cover; Marksman holds high decks | Riflemen seal far exits via `RoomGraph.exits` (`platoon/exits.ts:144-202`) |

### When a Member or the Shield Dies
- **Flanker / Breacher / LMG dies:** Remaining flankers tighten angle by `20°`; tactical recalc takes `0.4 s` (vs normal `1.4 s` `LEADERLESS_SECONDS`, `squad.ts:88`).
- **Corpsman dies:** Team loses `2.0 s` fast revive and falls back to slower Rifleman drag (`3.5 s` revive to `50%` HP); squad leader snaps a clipped warning (*"Medic's butchered! Hold your ground!"*).
- **Bulwark dies:** Instant call (*"Shield's shattered! Scatter to hard cover!"*); sheltered Breachers/SMGs scatter in `0.2 s` to nearest hard cover or pop flash/smoke; team shifts into **Bounding Crossfire** (LMG/Minigun pins while SMGs/Breachers/Riflemen bound cover-to-cover). If another Bulwark is within `18 m`, orphaned Breachers may re-anchor **(extra idea)**.

### Doors, Stairs, Corners & Creative Pursuit
- **Wide space (`>= 4.5 m`):** Full `1.50 m` shield spread with 2–3 men tucked behind + wide Rifleman/SMG wings + offset LMG/Minigun.
- **Medium choke (`2.8–4.4 m` — Kill House `4 m` doors/decks, Office `3 m` Stair A, `2.8 m` Roof Stair, `4 m` Skybridge):** Shield stays square-on; sheltered troops tighten to 2-deep file; Riflemen/SMGs peel to a **second door/stair** via `RoomGraph.exits`.
- **Tight doorway (`2.0–2.7 m` — Office `2.0–2.4 m` interior doors, `2.4 m` Fire Escape):** Bulwark edge-cants `40°` (`~1.05 m` width); **at most 2 Elites pass the same `2.0 m` doorway simultaneously** (Breach & Flush sends Bulwark + Pyrotech/1st Breacher first, 2nd & 3rd Breachers split to the second room door on `twoDoorWindow = 1.5 s`, `overtime/plan.ts:664`).
- **Creative pursuit:** Uses `PlatoonController` + `HabitTracker` (`overtime/plan.ts:631-683`) for far-exit cut-offs (Fast SMGs race ahead to seal exits), vertical deck/stair splits (Kill House `4 m` decks, Office Stair A/Roof/Skybridge + breakable glass `office/shell.ts:65`), and weapon-aware counters.

---

## 5. Advisors — The Elite of the Elite (Dedicated Special-Ops Teams)

**Concept:** Advisors are the Bureau's black-project cybernetic kill-teams—heavily augmented special-operations hunters who fight with lethal acrobatics, smoke, ambush stealth, and ruthless gunfighter precision. Every design detail below is original to OVERPOWERED 2 (no external game names, lines, or mechanics copied).

### Core Identity & Strict Team Isolation Rules
1. **Only ever teamed with other Advisors:** Advisors spawn exclusively in **3–4 man Advisor Teams** (`3` men at R16–21; `4` men at R22+). They never mix into Phalanx, Breach, Blitz, or Garrison squads, and they do **not** bring a Corpsman.
2. **Total disregard for all non-Advisors:**
   - They **ignore** Garrison troops, regular Elites, Morale Officers, Platoon Leaders, and Bosses.
   - They **never** rescue non-Advisors, never grant morale aura, never escort VIPs, and **never** chase or execute Garrison deserters.
   - Inside their own 3–4 man team, Advisors coordinate flanking pins, smoke timing, and simultaneous cross-dives—and they **never surrender**, even as the last hostile alive in the wave.
3. **Relentless aggressive hunt:** Once deployed, Advisors do not hold defensive lines or wait behind shields. They actively stalk the player across the entire map using out-of-LOS flanking paths (`RouteFinder`, `EXPOSED_COST = 5`, `routes.ts:1-75`), vaulting waist cover and cutting across balconies to close from blind angles at high tempo.
4. **Heavily cybernetic look (Look A pushed further):** Leaner and more stripped-back than armoured Elites—faceted black carbon-composite plates bolted directly over exposed dark surgical sinew and blood-wet conduit hoses along the neck, ribs, and spine; a **multi-lens glowing crimson ocular cluster** replacing the upper face; bare hydraulic jump-pistons and carbon blade-struts below the knees; compact suppressed weapons with red holographic emitters.
5. **No slow motion:** Advisor kicks, dives, and deaths **never** trigger slow motion, preserving the co-op slow-mo rule (`CLAUDE.md:109-113`).

### Stats & Loadout
- **Health & Plates (`3×` W10 Trooper):** **`372` HP** + Light Chest Plate (`0.35×` = `130` HP) + Cyber Mask (`0.25×` = `93` HP) = **`595` total toughness** (SMG `26/16`, Harrow `8/5`, Pump `3/2`; see Sec. 3 table).
- **Mobility:** `6.0 m/s` sprint (fastest human unit), `0.5×` footstep acoustic signature while stalking (`acoustics.ts:12,93-96`).
- **Weapons:**
  - **Suppressed Hunter Carbine:** `0.065 s` (`920 RPM`), `6` dmg/rd, `8–10` rd burst, zero bullet spread, muffled suppressed crack (`enemy_smg` pitched + low-pass, or new `advisor_shot`).
  - **Dual Dive-Pistols:** Fired mid-air during Acrobatic Dive-Shoots (`0.09 s` alternating, `6` dmg/rd, `8` shots across the `0.75 s` jump, zero spread).
  - **Hydraulic Combat Kick + Smoke Charges** (`2` smoke charges per Advisor, `14 s` cooldown).

### Advisor Move List (Numbers, Tells & Counters)

| Move | Exact Numbers & Trigger | Visible / Audible Tell | Player Counter |
|---|---|---|---|
| **1. Ambush Spinning / Flying Kick** | Triggers when an Advisor closes to `3.5–5.5 m` from smoke, cover, or outside the player's `90°` front cone (`cooldown: 9 s`). `0.55 s` coil + sprint burst (`7.2 m/s`), then `4.2 m` ballistic lunge (`leapTo`, `0.35 s`) delivering **`32` dmg + heavy stagger & `4.5 m` knockback** (never instant-kill, never locks player into a long cutscene). | Sharp **high-pitched hydraulic servo whine** (`0.55 s`) + **blinding crimson visor flare** + tucked mid-air spin silhouette. | Side-dash (`Shift`) during the `0.55 s` whine (he whiffs past into a `0.6 s` landing recovery); shotgun blast or player kick clashes/staggers him out of the lunge; turning to shoot his chest during coil cancels the lunge on stagger. |
| **2. Acrobatic Gunfighter Dive-Shoot** | Triggers when crossing a doorway, breaking from cover into LOS (`6–18 m`), or responding to player fire (`cooldown: 6.5 s`). Launches horizontally **`3.5–4.5 m`** sideways/diagonally (`0.75 s` airborne arc, `0.9 m` apex via `leapTo`), firing `8` accurate pistol/carbine shots mid-air, ending in a **`0.45 s` tuck-roll recovery** on landing. | `0.25 s` low coil + pressurized piston hiss + unmistakable **horizontal airborne dive silhouette** with twin crimson muzzle streaks. | Track the fixed ballistic arc (he cannot steer mid-air), or hold fire `0.3 s` and punish the vulnerable **`0.45 s` ground-roll recovery** where he cannot shoot or dodge. |
| **3. Cover Vault & Gap Leap** | Whenever a path crosses waist cover (`<= 1.25 m`, e.g., `KH.waist = 1.15 m`, `killhouse/plan.ts:41`) or a balcony/stair gap (`<= 5.5 m` horizontal, `<= 2.8 m` vertical) with a verified `world.nav` landing cell, Advisor vaults/leaps smoothly (`0.45–0.65 s` arc) instead of walking around (`cooldown: 2.5 s`). | Metallic hydraulic clack + crisp vault/spring arc over rails/cover. | Zero cover while mid-air—landing heavy rounds or shotgun pellets mid-vault knocks him down into `fall` state. |
| **4. Tactical Smoke Drop & Blind-Flank** | One Advisor per team triggers smoke when pinned or initiating a multi-angle pinch (`cooldown: 14 s` team-wide). Drops a **`6 m` radius, `13 s` smoke cloud** (`Commander.smoke`, `smoke.ts:9-100`, co-op synced via `SmokeLink`), then the team splits silently (`0.5×` footstep sound) around opposite edges of the cloud to ambush from behind. | Metallic canister clink + pressurized hiss + dark billowing cloud; Advisors' **glowing crimson eye clusters faintly pierce the outer `2 m` of smoke** if they step inside `7 m`. | **Sonar brain chip sees straight through smoke** (`smoke.ts:3`); toss grenades/fire into the cloud; dash backward out of the cloud's blind pinch rather than standing inside it. |
| **5. Crosshair Sidestep Dodge** | Reuses `dodge()` (`behaviours.ts:221-238`, `reactTime: 0.14 s`, `cooldown: 3.2 s`): if the player holds crosshair directly on an Advisor at `> 10 m` for `0.14 s` (e.g., sniper/Harrow bead), he snaps a `2.4 m` lateral combat roll. | Quick servo chirp + low sideways roll dust. | Follow up immediately inside the `3.2 s` cooldown (he cannot double-dodge), or use shotguns, explosives, or rapid-fire tracking. |

### Reusing Existing Systems vs New Work for Advisors
- **Reused directly:** `RouteFinder` hidden-route A* (`routes.ts:1-75`), `leapTo` ballistic arcs (`movement.ts:65-75`), `dodge` (`behaviours.ts:221-238`), `Commander.smoke` (`smoke.ts:1-100`, co-op `SmokeLink` internals in `net/world/villainProps.ts` **not checked**), `StealthDirector` / `perception.ts:192-211` / `acoustics.ts:12,93-96`.
- **Small engine changes needed:**
  1. Bump `Commander.smoke` `MAX_CLOUDS` from `3` to **`5`** (or give Advisors 2 dedicated slots) so Advisor smoke never starves Platoon smoke.
  2. Build **enemy cover-vault & gap-leap validator** (`elite/vault.ts`): casts a short height-profile check over waist walls (`<= 1.25 m`) and validates landing clearance on `world.nav` before calling `leapTo()` (no enemy vault exists today).
  3. Add **`elite/advisors.ts`** standalone squad brain (coordinates 3–4 Advisors on split `RouteFinder` ambush vectors, alternating smoke + dive + kick so two Advisors never dive-clip into the same spot).
  4. **5 new Advisor animations** (poses written out in plain words first before coding): `advisorDiveShoot`, `advisorSpinKick`, `advisorVault`, `advisorStalkRoll`, `advisorSmokeDrop` (added cleanly to `AnimAction` / `PostureName`).

### Arrival Schedule & Frequency
- **Debut:** **Round 16** (1 team of **3 Advisors**, arriving mid-wave via rope/flank gate so the player hears Whitcombe's sharp warning before contact).
- **Cadence:** Every **3rd non-boss round** thereafter (**R16, R19, R22, R25, R28, R31...**), scaling to **4 Advisors** from **Round 22+**.
- **Hard cap:** Never more than **1 active Advisor team** on the field at once (counts inside the `18`-Elite and `48`-total caps).

### Big Radio Event: Whole Advisor Team Wiped (`advisorTeamWiped`)
When the **last living Advisor** of an active Advisor team dies, `Comms` fires a high-priority, uninterruptible **3-beat cross-faction radio reaction** (`kind: 'command'`, interrupts routine chatter) plus a HUD feed banner **`ADVISOR TEAM ELIMINATED`** **(extra idea)**:
1. **Beat 1 (`t = 0.4 s`, General Whitcombe `gwhit` — stunned, ice-cold disbelief):**
   - *"Wait—confirm that telemetry. All four Advisor transponders just went dark... He butchered an entire black-ops section."*
   - *(Alt)* *"Signal loss across the whole Advisor detachment. That is... not a contingency I wrote down."*
2. **Beat 2 (`t = 3.2 s`, Garrison Regular `t2`–`t5` — panicked awe, causes `-12` Garrison morale dip within `25 m`):**
   - *"Did you hear that?! The Advisors are dead—all of 'em! What the hell are we fighting?!"*
   - *(Alt)* *"Those cyber-freaks didn't even last two minutes... we're dead, man, we're all dead!"*
3. **Beat 3 (`t = 6.2 s`, Surviving Elite Squad Leader `el1` — guttural zealot fury, rallying the iron):**
   - *"Shut your trembling mouth, regular! The Advisors bled—good! That leaves his skull for us! Crush him!"*
   - *(Alt)* *"All Advisors flatlined! Good! No more shadows—bring the heavy iron and grind this defiler down!"*

### Co-op Sync & Biggest Advisor Build Risks
- **Co-op sync:** Host owns all Advisor decisions, cooldowns, and hit resolution. Extend `ottroop` delta wire with an optional `arc: [kind, tx, ty, tz, dur]` event on dive/vault/kick start so guests play the exact parabolic `leapTo` curve smoothly at `60 fps` with `< 0.1 kB/s` bandwidth. Smoke uses existing `SmokeLink`.
- **Biggest build risks & mitigations:**
  1. **Vaulting/diving into walls or out of bounds:** Mitigate by validating every `leapTo` landing point against `world.nav` walkable cells AND raycasting waist-to-head clearance along the arc before launch; abort dive to normal sprint if clearance `< 1.2 m` (prevents Office `2.0 m` cubicle/glass clipping).
  2. **Unfair instant-stunlock from multiple kicks:** Mitigate with a team-wide **`4.5 s` shared kick lockout** (only 1 Advisor may kick at a time) and the loud `0.55 s` servo-whine + crimson flare tell.
  3. **Pathing confusion inside Office multi-floor stairs:** Advisors only vault/leap across single-floor waist cover or validated deck edges; between floors they take normal stairs/ramps via `RouteFinder`.

---

## 6. Wounded Rescue — Smart Triage, Wide-Shield Cover, No Body-Feeding

Normal Garrison rescue (`outpost/index.ts:2135-2184`, `behaviours.ts:668-734`) fails because it checks only `AID_DANGER = 5 m`, ignores LOS and bleed clocks, sends unshielded escorts onto the patient's position, and lets panic cancel the drag. Elite rescue replaces that with a **4-step triage protocol** (note: **Advisors never participate in rescuing non-Advisors**, and Advisor teams do not drag fallen teammates—they avenge them).

### 1. Hopeless Assessment (Before Anyone Moves)
Evaluated every `0.5 s`. Marked **HOPELESS (Do Not Rescue)** if **any** is true:
- **Bleed clock too short:** `bleedsOutAt - now < (walkTime + dragTime + treatTime + 2.0 s)` (e.g., carotid hit `gone: 3 s`, `wounds/rules.ts:64`).
- **Stage 3 lethal burn / WP / thermite:** Handled by Mercy Shot (Sec. 7), never rescue.
- **Unscreened killbox:** Casualty is in direct player LOS within `12 m` AND team has **neither** a living Bulwark within `14 m` **nor** a smoke grenade.
- **Prior failed attempt:** `rescueFailCount >= 1` within `12 s` killzone lockout (or `>= 2` ever).
- **Non-ambulant under fire:** Spine/pelvis paralysis (`wounds/rules.ts:65-66`) while player is within `18 m` with LOS.

Leader calls it cleanly (*"Brother Three is bled dry—leave the meat! Keep firing!"*) and nobody breaks formation.

### 2. Roles: Cover, Drag, Treat (Every Team Has a Corpsman!)
Max 1 active rescue per team:
1. **Coverer (assigned first):**
   - **Priority 1 — Bulwark (`1.50 m` Wide Shield):** Plants `1.5 m` in front of the casualty on the player vector (`coverRescue`, `score: 4.5`)—the wider `1.50 m` angular shield completely covers both the downed Elite and the crouching Corpsman!
   - **Priority 2 — Smoke + Flail/Rifle Suppression (if no Bulwark, e.g., Blitz/Hammer teams):** Corpsman pops smoke (`1.2 s` bloom) while Flail LMG / Heavy Gunner pins the player's lane for `3.5 s`.
2. **Dragger (moves only once Bulwark is within `3.5 m` OR smoke is active):**
   - **Priority 1 — Team's Elite Corpsman** (`dragSpeed = 2.4 m/s`, `revive = 2.0 s` to `65%` HP).
   - **Priority 2 — Nearest non-shield Rifleman/SMG** if Corpsman is dead (`dragSpeed = 1.9 m/s`, `revive = 3.5 s` to `50%` HP).
   - Hauls (`haul()`, `behaviours.ts:659-665`) to nearest hidden `CoverSpot` (`!intel.exposed`, `> 10 m` from player) while Bulwark walks backward keeping the wide shield between them and the player.

### 3. Abort, Resume & Anti-Body-Feeding
- **Abort triggers:** Bulwark dies/shatters in open LOS; dragger drops `< 35%` HP or takes leg cripple; player closes `< 6.0 m` or flanks past Bulwark's `-0.35` frontal arc.
- **On Abort:** Dragger releases patient and falls back firing; casualty gets `12 s` lockout and `rescueFailCount++`.
- **Resume:** Only if `rescueFailCount === 1`, lockout expired, player moved `> 16 m` away or broke LOS `>= 4 s`, and bleed clock still suffices. After `2` aborts, permanently hopeless.

---

## 7. Fire — Fixed Arithmetic, Fast Roll, Unified Extinguisher Rule & Mercy Shot

Normal humans (`slowBurn.ts:29-57`, `EnemyManager.ts:1096-1145`) panic immediately, scream immediately, and rolling out permanently cripples them into `burnSurvivor`. Elites wear **thermal-retardant composite armour** and drill combat fire discipline.

### Fixed Burn-Stage Arithmetic (`thermalIntegrity: 100 → 0`)

Every Elite starts at **`thermalIntegrity = 100`**. Every burn drain is explicitly defined so **the 1st and 2nd ordinary ignitions are rolled out while staying in the fight, and the 3rd ordinary ignition breaches the coating into Stage 2**:
- **Ordinary ignition rolled out by self:** drains **`30`** integrity (`100 → 70 → 40 → 10 → 0`).
- **Ordinary ignition put out by ally foam extinguisher (Stage 0 or 1 only):** drains **`15`** integrity (saves half the coating).
- **Sustained Kiln flamethrower hose:** drains **`12/s`** while held in stream (crosses Stage 1 at `3.3 s`, breaches Stage 2 at **`6.25 s`**, hits Stage 3 at `8.3 s`).
- **White Phosphorus (`burnKind === 'wp'`) & Thermite (`burnRate > 1`):** drains **`35/s`** and **cannot be rolled out or extinguished** (breaches Stage 2 in `~2.1 s`, Stage 3 in `~2.9 s`).

| Stage | `thermalIntegrity` Band | Ordinary-Burn Progression | Physical & Combat Behaviour | Audio / Voice (Detached Until Stage 3) |
|---|---|---|---|---|
| **Stage 0: Intact** | **`100..61`** | Start `100` → **1st burn rolled out = `70`** (stays intact!) | `burnCooked` rises at `0.25×` normal rate (`30%` burn tick HP dmg). **No panic.** After `0.6–1.1 s`, executes **Combat Stop-Drop-Roll** (`1.5 s` roll, smothers at `0.9 s`), rises in `0.7 s`, and **keeps fighting at 100% capability** (`burnSurvivor` NOT set). | Flat, detached, matter-of-fact (radio stays UNMUTED, overriding `burnt.ts:48`): *"Armour is alight. Smothering."* |
| **Stage 1: Degraded** | **`60..26`** | **2nd burn rolled out: `70 → 40`** (degraded, still fighting!) | Coating blisters/chars (`0.35–0.65`); `burnCooked` at `0.65×` rate (`65%` burn tick dmg). Still **no panic**: drops in `1.0–1.5 s`, rolls `1.9 s` (or ally sprays foam), rises at `0.85×` move speed and **keeps fighting**. | Still detached, clipped: *"Seal is blistering. Putting it out."* No screaming. |
| **Stage 2: Coating Breached** | **`25..1`** | **3rd burn: `40 → 10`** (coating **breached**!) OR Kiln held `6.25 s` | Thermal layer fails (`burnCooked` runs at full `1.0×` rate). **Unified Out-of-Combat Rule:** If put out (by self-roll before `burnCooked >= 0.75`), he **drops his weapon and enters the scorched shambling state (`burnSurvivor = true`, `behaviours.ts:387`), permanently out of combat**. | Neural dampener cracks; harsh strained gasps, voice distorting—last step before full screaming. |
| **Stage 3: Lethal / Beyond Saving** | **`0`** OR `burnCooked >= 0.75` OR `burnCollapseAt > 0` OR WP/thermite once `<= 50` | **4th burn (`10 → 0`)** OR sustained burn / WP / thermite | Catastrophic burn through joints; loses cohesion (`panic` / `searedKneel` / `burnMortal`). **Eligible for Ally Mercy Shot.** | **Full screaming begins here** — distorted, agonized cyber-human screams (`burnVoiceState = 'scream'`). |

*Note on `elite_flamer` (Pyrotech):* Fully `fireproof` against ordinary fire (`thermalIntegrity` never drains from ordinary flames), but **WP, thermite, and rear-tank rupture** jump directly to Stage 2/3.

### Adaptive Fire Extinguishers (Unified With Stage 2 — Zero Contradiction)
- **Trigger:** When the player causes **`>= 3` Elite ignitions OR `>= 2` fire kills** within a `90 s` rolling window (or brings the Kiln and sets `habits.has('flamethrower')`, `platoon/habits.ts:52,74-89`), Whitcombe announces an equipment issue, and every subsequent Elite squad equips compact hip-mounted **pressurized foam canisters** on its **Corpsman** and **1 Rifleman** (up to 2 per team, `3` charges each, `6 s` cooldown).
- **Strict Stage 0–1 Rule (consistent with Stage 2 above):**
  - Extinguishers **ONLY target living Elites (or VIPs) in Stage 0 or Stage 1 (`thermalIntegrity > 25`, NOT WP)** within `8 m`.
  - Carrier sprints to `2.5 m`, holsters weapon, and sprays a `1.2 s` pressurized white foam jet (`2.8 m` cone).
  - **Effect:** Immediately zeroes `burning` and `stickyBurn`, halts `burnCooked`, and halves that ignition's coating loss (costs **`15`** integrity instead of `30`), keeping the target standing and fighting without losing `2.2 s` to a ground roll.
  - **Once an ally is in Stage 2 (`<= 25`), allies do NOT spray him to keep him fighting**—the barrier is already breached (if he rolls out himself he shambles out of combat; if he crosses into Stage 3 they execute the Mercy Shot).
  - **WP reaction:** Carrier sprays for `0.6 s`, sees phosphorus reignite, snarls *"Phosphorus—foam's useless!"*, and switches to Mercy Shot once Stage 3 hits.
  - **Player counter:** Loud white foam hiss + visible red-banded canister; carrier cannot shoot for `1.2 s`. **(extra idea):** Shooting the hip canister bursts it in a `2.5 m` foam blast that blinds/staggers the carrier for `1.5 s`.

### Mercy Shot ("Put Them Out of Their Misery")
- Triggers **only** on friendly Elites (or Garrison allies within `10 m`) in **Stage 3 lethal fire** (`thermalIntegrity === 0`, `burnCooked >= 0.75`, `burnCollapseAt > 0`, or WP/thermite with `< 35%` HP) or collapsing doomed `burnSurvivor`s. Never fires on Stage 0/1/savable allies.
- Nearest Rifleman/Leader within `12 m` with LOS (`playerDistance > 5 m`) pauses `0.6 s`, speaks one blunt zealot/matter-of-fact line (*"He's cooked through. Grant him peace."*), and fires one lethal headshot.
- **Player kill-credit guarantee:** Preserves the player's last fire damage source so `paysFor(source)` (`contracts/defense/data.ts:46`) pays full kill credit, score, combo, and credits (downstream combo wiring in `src/contracts/defense/index.ts` is **not checked** and must be verified in Stage 4).

---

## 8. Effect on Normal Troops, Never-Ignore Deserters & VIP Escort

### Passive Morale Presence on Normal Garrison Troops
- Within **`16 m`** of any fighting non-Advisor Elite (distinct from Morale Officer's `14 m` hard aura, `moraleOfficer.ts:28`): Garrison incoming fear (`scare()`, `outpost/index.ts:1627`) drops **`-35%`**, recovery rate (`morale.ts:112`) rises **`+50%`**, morale ceiling (`morale.ts:115`) gains **`+15`**. Normal men can still break under heavy punishment—triggering the discipline loop below.

### Discipline Loop: Never Ignore a Deserter (Warn → 60% Comply / 40% Execute + Remember & Return)
Per the owner's v2 ruling, **Elites NEVER ignore a deserter**—the v1 `25 s` cooldown, `12 s` global gap, and `2`-per-wave execution cap are **removed**. Every fleeing or surrendering normal Garrison trooper spotted by a non-Advisor Elite is held to account (never targets another Elite, a cuffed prisoner, or a human shield; Advisors ignore all Garrison troops).

1. **Immediate Handling vs Remember & Return:**
   - **If an eligible Elite (Rifleman, Fast SMG, or Breacher — never the Bulwark anchor, Heavy Gunner mid-spin, or Corpsman mid-rescue) is NOT in direct close-range trade with the player (`playerDistance > 12 m` or no direct LOS):** He immediately steps toward the deserter (stopping `3–6 m` away) and begins **Stage A (The Warning)**.
   - **If every nearby Elite IS actively fighting the player:** The nearest eligible Elite **tags and remembers the deserter** (`rememberedDeserters` list on the team) and keeps fighting the player so he never turns his back mid-gunfight. **The instant player contact breaks** (player breaks LOS for `>= 2.0 s` OR moves `> 16 m` away), the assigned Elite immediately pivots back, tracks down the remembered deserter, and runs **Stage A → B** (or executes immediately if the deserter already fled `> 15 m` away from the fight).
2. **Anti-Stall & Readability Safeguards (So Waves Never Collapse Into Benny Hill Chases):**
   - Strictly **1 Elite assigned per deserter** (never pulls a whole squad off the player).
   - At most **`2` concurrent discipline chases** active across the map at one time; any additional deserters remain queued in team memory and are hunted one by one the moment a slot frees up—so **zero deserters are ever forgotten or forgiven**.
   - Once in range, execution completes in a single burst (`<= 2.5 s`) and the Elite snaps straight back to hunting the player.
3. **Stage A — The Warning (`1.8 s` Visible & Audible Telegraph):**
   - Elite levels his weapon at the deserter's head with a brief crimson aim-lock and roars a brutal threat (*"Turn around and die fighting, worm—or I'll pulp your skull myself!"*). Deserter freezes in terror for `1.8 s`.
4. **Stage B — The Roll (`t = 1.8 s`, if uninterrupted):**
   - **Deserter complies (`60%` base; `75%` if Morale Officer alive; `35%` if Dread `>= 70`):** Scrambles to grab his weapon (`reclaimWeapon()`, `outpost/index.ts:1887`), resets morale to `38` (`shaken`) with `6 s` break immunity, and returns to fighting.
   - **Deserter refuses (`40%` base):** Sobs or tries to bolt. The Elite executes him cleanly (`source: 'elite_discipline'`). Nearby Garrison troops within `10 m` take `-8` morale shock followed by `8 s` of terrified compliance (cannot choose `flee`).
5. **Player Interruption & Score Rules:**
   - Shooting, staggering, killing, flashbanging, or kicking the Elite during the `1.8 s` warning cancels the execution—the spared Garrison trooper drops to his knees permanently (`rearmCheckAt = Infinity`) for a clean `300–450` credit capture + **`INTERVENED +150`** feed callout **(extra idea)**.
   - Adding `'elite_discipline'` to `outpost/index.ts:2014` and `contracts/defense/data.ts:46` (`paysFor`) guarantees Elite executions never penalize the player for war crimes and pay `0` player credits.

### Protecting Morale Officers, Platoon Leaders & Bosses
Whenever a **Morale Officer**, **Platoon Leader**, **Provost Marshal**, or **Captured Frame / W.O. Rook** is alive (`overtime/plan.ts:554-605`), one living **VIP Escort Detail** (5 men: Bulwark + Breacher + Fast SMG + Flail LMG + Corpsman) latches into `escortVip` mode: Bulwark screens the VIP-to-player vector (`2.0–3.5 m`) with his `1.50 m` wide shield, Breacher/SMG orbit `4–6 m` to shred rushers, Flail LMG covers lanes, and if Rook ejects (`pilotOut`, `overtime/plan.ts:557,1267`), the detail immediately rallies to block his capture.

---

## 9. Elite Troops' Own Morale, Dread Immunity & Reduced Pain

- **No Surrender (One Exception, Never for Advisors):**
  - Standard Elites **never** enter `panicked` or `broken` while any other hostile unit is alive or queued in the wave.
  - **Last-of-Wave "Abandoned" Exception:** Only when `outpost.hostile === 1` AND `overtime.inbound === 0` (the literal last enemy alive) AND the standard Elite is `< 35%` HP, disarmed/crippled, or isolated in contact `>= 4 s`, he drops his gun and kneels (`abandonedSurrender`) with one grim line (*"All brothers dead. Command cut us loose. Take your trophy."*). **Advisors never surrender**, even alone.
  - **Prisoner Capture Controls Untouched (`CLAUDE.md:99`):** Uses `prisoners.ts` (`Tap [E]` question / `Hold [E] 0.4 s` capture), **`650` credits** bounty, zero fake-surrender grenades.
- **Complete Dread Immunity:** In `outpost/index.ts:1632-1709`, all Elites and Advisors bypass `DREAD_SPIKES` (`morale.ts:144-147`) and compute `moraleState(s.morale, 0)`. Against Berserk or Hellfire, Elites roar defiance and widen spacing `3 m` **(extra idea)**.
- **Reduced Pain (`ELITE_CYBER` Profile in `src/enemies/reactions.ts:42-62`):**
  - `pain: 0.2` (vs `FLESH: 1.0`, `HEAVY: 0.8`), `stagger: 1.05`, `fall: 2.3`, `thrown: 1.2`, `lie: [0.35, 0.8]`, `rise: 1.4`, `daze: 0.4`, `cooldown: 1.3`, aim-spoil `0.4×`.
  - Heavy rounds, shotguns, explosives, kicks, melee, and headshots still stagger, knock down, and dismember cleanly. Wound screams (`wounds/rules.ts:56-66`) are suppressed on non-lethal hits; Elites remain **detached and matter-of-fact about their own wounds and Stage 0–2 fire**.

---

## 10. Voice, Tone & Radio Chatter

### Tone Direction (Rewritten for v2 Feedback)
- **Outward voice (toward the player, combat, and deserters):** **Aggressive, villainous, guttural armoured zealots who are ALSO razor-sharp tactical operators.** Think hulking, fanatical, orc-like heavy shock-warriors fused with cold military discipline—booming vocal weight, harsh contempt for cowards and traitors, ferocious relish in crushing the target, yet every single callout still carries crisp, actionable battlefield precision (bearings, ranges, shield-splits, exit cut-offs). **100% original phrasing—zero copied names, titles, catchphrases, or lore from any external game or tabletop franchise.**
- **Inward voice (about their own wounds and Stage 0–2 fire):** Keeps the owner's core cybernetic contrast—**detached, matter-of-fact, unbothered** (*"Arm's torn off. Still shooting."*, *"Plate is burning. Smothering."*). Only Stage 3 lethal burning shatters the neural dampener into agonized screaming.
- **Advisors (`el4`):** Colder, tighter, predatory surgical whispers—almost no shouting, just chillingly calm coordinates and ambush cues.
- **Radio rules:** Reuse `Comms` (`comms.ts:36-78`), `lines.json` (`faction: "elite"`), `KIND_GAP`, and `comms:cut`. Harsh iron callsigns (`IRON-1`, `MAUL-2`, `CLEAVER-3`; Advisors use numbers only: `ZERO-ONE`..`ZERO-FOUR`).

### Sample Lines (Every Behaviour Covered)

| Behaviour / Trigger | Concept (`ch.elite.*`) | Sample Lines (Original Zealot-Tactical Voice) |
|---|---|---|
| **Arrival / Contact** | `contact` | *"Target sighted! Lock shields and grind him into the floor!"* / *"There's the defiler—advance in wedge, leave him no air!"* |
| **Holding Formation** | `formationHold` | *"Tighten on the iron! Keep two paces off the shield!"* / *"Hold the wall, brothers—break him on our steel!"* |
| **Shotgun / SMG Fan-Out** | `fanOut` | *"Ten metres! Breachers—spill wide and butcher him!"* / *"Shield's planted! Break left and right, rip him open!"* |
| **Flail LMG / Minigun Gap Fire** | `gapFire` | *"Clear the seam! Feeding the Flail through the gap!"* / *"Minigun spinning hot—clear the lane or get shredded!"* |
| **Wide Flank / Cut-Off** | `flank` / `cutOff` | *"The rat's running! Fast guns—seal the far door!"* / *"Swing wide on his flank! Pin him in the slaughter-box!"* |
| **Shield Destroyed** | `shieldDown` | *"Shield's cracked! Scatter to hard cover and keep bleeding him!"* / *"Bulwark's down—shift to bounding fire!"* |
| **Wounded — Viable Rescue** | `rescueGo` | *"Two's down, still breathing! Shield up—Corpsman, drag him behind cover!"* / *"He can still fight! Screen the lane and haul him back!"* |
| **Wounded — Hopeless** | `rescueHopeless` | *"Four's gutted—bleed clock's dead. Leave the meat and press!"* / *"No saving him. Step over him and kill the target!"* |
| **Wounded — Revived** | `rescueUp` | *"Stitches locked. Get on your boots and spill blood!"* / *"Seals held. Grab your iron and push!"* |
| **Own Wound (Detached)** | `painIgnore` | *"Shoulder's shredded. Compensating—still firing."* / *"Rib plate took a slug. Irrelevant."* |
| **Fire — Stage 0–1 (Detached)** | `burnClinical` | *"I am on fire. Dropping to smother."* / *"Chest plate is burning. Rolling out."* |
| **Fire — Stage 2 (Strained)** | `burnBreach` | *"Coating's cooked through—seals are gone—ghk—"* / *"Third burn... lining failed..."* |
| **Fire — Stage 3 (Screaming)** | `burnLethal` | *(Vocoder tearing apart)* *"My nerves—IT'S IN THE PORTS—AAAGGH—"* / *"MELTING—CUT THE LINK—GET IT OFF!"* |
| **Extinguisher Deploy** | `extinguish` | *"Hold still, brother—blasting foam!"* / *"Flame's dead. Back on the trigger!"* / *"Phosphorus—foam's useless!"* |
| **Mercy Shot (Stage 3)** | `mercyShot` | *"He's burned to the bone. Grant him iron peace."* / *"Beyond saving. Ending his noise."* |
| **Garrison Morale Aura** | `rallyGarrison` | *"Quit shaking, meat—stand behind our iron and shoot!"* / *"Hold your post, regular! Bleed with us or bleed for nothing!"* |
| **Threaten Deserter** | `disciplineWarn` | *"Pick up your rifle, worm! Two seconds before I paint the wall with you!"* / *"Running from the slaughter? Turn around or die on your knees!"* |
| **Deserter Complies** | `disciplineComply` | *"Better. Now get back in the dirt and fire."* / *"Good. Spend your blood on him, not me."* |
| **Execute Deserter** | `disciplineExec` | *"Traitor purged. Back on the target!"* / *"Cowardice cured. Advance!"* |
| **Remember & Return Hunt** | `disciplineHunt` | *"Target broke sight. Going back to finish that runaway!"* / *"I didn't forget you, deserter—found you!"* |
| **VIP Escort** | `vipEscort` | *"Wall up on the Officer! Gut anyone who crosses the line!"* / *"Form iron around the Provost—keep the defiler off him!"* |
| **Dread Immunity** | `dreadIgnore` | *"He's foaming on stims! Good—spread three metres and put him down!"* / *"Fire from the sky? Stand in it and keep shooting!"* |
| **Last of Wave ("Abandoned")** | `abandoned` | *"Every brother's cold. Command left me to rot. Dropping iron."* / *"Last man standing, no relief coming. Take your capture."* |
| **Advisor Ambush / Combat** | `advisorAct` | *"Zero-Two dropping smoke. Flanking his blind left."* / *"Closing—hydraulic kick live."* / *"Breaching high. Dive-fire on three."* |
| **Advisor Team Wiped** | `advisorTeamWiped` | *(See 3-beat Whitcombe / Garrison / Elite Leader sequence in Section 5.)* |

### New Voices Needed (`src/enemies/outpost/chatter/voices.ts:21-38`, `docs/notes/voices.md`)
Append **4 new voices** at indices `16..19` (never renumber `0..15`; never touch `pmace`/`psace` or blacklisted voices):
- `16` — **`el1`** (`elite_zealot_lead`): Booming, guttural, aggressive tactical baritone (Squad Leaders & Riflemen).
- `17` — **`el2`** (`elite_iron_troop`): Harsh, gravelly, disciplined fanatic mid-low (Breachers, Fast SMGs, Flail LMGs, Corpsmen, Marksmen).
- `18` — **`el3`** (`elite_heavy_roar`): Deep sub-bass vocoder snarl/growl (Heavy Gunner Minigun, Bulwark, Pyrotech).
- `19` — **`el4`** (`advisor_hunter`): Cold, clipped, whisper-sharp surgical cyber-baritone (Advisors only).

**Production rule:** Generate locally via **Breeze TTS 2** on the RTX 4090 + light offline DSP pass (metallic helmet/vocoder resonance). **Never generate audio or touch ElevenLabs until the owner approves the written script (`CLAUDE.md:63-65`).**

---

## 11. Arrival Schedule, Scaling, Later-Stage Elite Specialists & Counters

### Round-by-Round Rollout (Round 11 onward, Within `OT_MAX_ALIVE = 48`)

| Rounds | Elite Share | Team Types Allowed *(Every Non-Advisor Team Has a Corpsman)* | Team Size | Living Elite Cap (of `48`) | Mix & Narrative Beat |
|---|---|---|---|---|---|
| **11** | 1 team (~20%) | 1 **Phalanx Team** (Bulwark, Breacher, Fast SMG, Flail LMG, Rifleman, Corpsman) | 6 | **6** | Whitcombe commits them at R10→11 handover. Player immediately sees the wide `1.50 m` shield, Fast SMG, Flail LMG, and Corpsman sustain while Garrison is ~80% of the wave. |
| **12–13** | 1–2 teams (~25%) | Phalanx + **VIP Escort** (5) or **Blitz Assault** (5) | 5–6 | **10** | Escorting Morale Officer, never-ignore deserter hunts, fast SMG/Flail flanks, shield-covered drags. |
| **14** *(Heli)* | 1 team | 1 **VIP Escort** or **Blitz Assault** | 5 | **5** | Ground pressure under helicopter cover (`MINI_BOSS_MEN`). |
| **15** | 2 teams (~35%) | Adds **Breach & Flush** (3 Breachers + Pyrotech + Bulwark + Corpsman) & **Hammer & Anvil** (**Heavy Gunner Minigun** debuts!) | 5–6 | **12** | Full core roster active—first encounter with the terrifying `1,500 RPM` Heavy Gunner minigun and triple-shotgun room clears. |
| **16–17** | 2 teams + Advisors | All 5 core teams + **FIRST ADVISOR TEAM (3 Advisors at R16!)** | 5–6 / 3 | **15** | **R16 Advisor debut:** standalone 3-man black-ops hunt team drops smoke, vaults cover, dive-shoots, and triggers the big radio wipe reaction when killed. |
| **18** *(Boss: Rook)* | 1 VIP Escort | 1 **VIP Escort Detail** (5) | 5 | **5** | Screens Captured Frame / W.O. Rook and protects him on eject. |
| **19–21** | 2–3 teams | All 5 core teams + **Advisor Team (3)** at R19 + **Elite Specialists** (Stage 8, from R20+) | 5–6 / 3 | **16** | Multi-team pinches, adaptive fire extinguishers, and first Elite Specialist upgrades at R20. |
| **22–23** | 2–3 teams | All 5 core teams + **Advisor Team (4 Advisors)** at R22 + Elite Specialists | 5–6 / 4 | **18** | 4-man Advisor hunt teams; full combined arms. |
| **24** *(Boss: Provost)* | 1 VIP Escort | 1 **VIP Escort Detail** (5) | 5 | **5** | Screens Provost Marshal without crowding `OT_MAX_ALIVE`. |
| **25–29+** *(Cap)* | ~50% of squads | All 5 core teams + **Advisor Team (4)** every 3rd non-boss round (R25, R28, R31...) + Elite Specialists | 5–6 / 4 | **18** | Hard cap of **18 living Elites** (including any active Advisor team) inside `OT_MAX_ALIVE = 48`, preserving `>= 16` Garrison/specialist slots and `>= 14` prisoner/inbound slots. |

### Elite Versions of Already-Built Human Specialists (Later Stage — Stage 8)
Built Overtime human specialists (`src/enemies/outpost/overtime/plan.ts:933-1017`) keep their normal Garrison versions through Rounds 11–19, and from **Round 20 onward** can spawn in upgraded **Elite Specialist** form (all-black angular Look A, glowing crimson cybernetics, `3×` W10 Trooper HP = `372` HP, Dread-immune, thermal coating, zealot radio lines):
1. **Morale Officer** (`moraleOfficer`, `plan.ts:976`) → **Elite Doctrine Preacher:** Bolted crimson chest-vox loudspeaker & cyber-jaw amp; widens anti-break aura `14 m → 16 m` while preaching zealot iron doctrine; still yields `900` capture bounty (`+200` Elite bonus **(extra idea)**) and still triggers morale collapse on nearby Garrison when killed.
2. **Air Liaison** (`airLiaison`, `plan.ts:949`) → **Elite Strike Director:** Dorsal crimson-lit relay mast + grafted ocular laser designator; maintains tight sky-strike lock even through smoke (`optic`-grade sight); killing him still scatters strikes `12 m` wide and cancels every third strike.
3. **Weapons Team** (`weaponsTeam`, 2 men, `plan.ts:961`) → **Elite Heavy Emplacement Team:** 2-man black/red crew setting up an angular armoured tripod Flail-pattern heavy belt gun (`3.0 s` setup vs `4.0 s`, wider frontal gun shield); killing both still hands the player the capturable gun on `[E]`.
4. **Optic** (`optic`, `plan.ts:991`) → **Elite Panoptic:** Grafted triple-lens glowing crimson sensor cluster bolted across upper skull with spine cables; sees through 1 wall + smoke, visible as a glowing **crimson** wall-point (vs normal white point) out to `40 m`; killing him blinds enemy wall-tracking.
5. **Linked Pair** (`linkedPair`, 2 men, `plan.ts:1006`) → **Elite Neural Twins:** Exposed blood-crimson spine-to-neck glowing nerve conduits pulsing in sync; killing one triggers a ferocious `10 s` berserk surge (`1.45×` speed) on the other before flatline; killing both within `3 s` still awards **`CLEAN DISCONNECT`**.
6. *(Already covered in core roster: `flameTrooper` → **Elite Pyrotech** `elite_flamer`.)*
7. **Explicitly Unchanged (Do NOT make Elite copies):** **Item 9** (`item9`, `plan.ts:1018`, `body: 'new'`) and the two Overtime **Bosses** (**Captured Frame / W.O. Rook**, **Provost Marshal**, `plan.ts:555-605`) stay exactly as they are.

### Player Counter Summary (New v2 Threats)
- **Heavy Gunner Minigun (`0.88 s` TTK):** Hear `0.95 s` 3D spin-up whine + see red barrel flare → break LOS or dash perpendicular across his slow `0.85 rad/s` traverse → punish during `2.2 s` spin-down.
- **Flail LMG (`800 RPM`):** Track tracer line and rush/snipe during his `2.8 s` belt-box reload.
- **Fast SMG Troopers:** Watch side doors/flanks; lighter `186` plate HP makes them drop fastest to headshots and shotguns.
- **Wide `1.50 m` Shield + 3-Breacher Breach Team:** Crack shield with `shieldRules.ts` counters (kick, Bellows, 3 katana swings, pierce rifles, Gaff), bounce frags behind wings, or drop from elevation; focus the **Corpsman** behind the shield so he can't drag/revive fallen Breachers.
- **Advisors:** Listen for `0.55 s` hydraulic whine before kicks (side-dash), punish `0.45 s` post-dive roll recovery, use Sonar brain chip or explosives against smoke, and catch vaults mid-air.

---

## 12. Co-op, Performance Limits & Lab / Cheat Panel

- **Co-op (Host Authoritative):** Host runs all formations, wide-shield fold-cant, rescue triage, `thermalIntegrity`, extinguishers, remember-and-return deserter hunts, VIP escorts, and Advisor tactics. Extend `src/net/world/overtimeTroops.ts` (`ottroop` delta tuples, `10 Hz`, validator pattern `overtimeTroops.ts:151-206`) with packed Elite state (`role 0..10`, `thermalStage 0..3`, `hasCanister`, `spraying`, `shieldCant`, `disciplineWarn`, `rescueCover`) plus optional Advisor `arc: [kind, tx, ty, tz, dur]` tuple for smooth guest dive/vault/kick interpolation. Existing `SmokeLink` replicates Advisor smoke; `chatter` replicates voices `16..19` + `advisorTeamWiped`. Bandwidth stays **`< 0.55 kB/s`** per guest (well inside `< 1.5 kB/s`, `overtimeTroops.ts:10`). **Zero slow-mo** (`CLAUDE.md:109-113`).
- **Performance Limits:** Hard cap stays **`OT_MAX_ALIVE = 48`** (`overtime/plan.ts:79`), max **`18`** living Elites (including Advisors). Zero per-frame / `think()` allocations (pre-allocated `THREE.Vector3` scratch & pooled `EliteTeam`/`AdvisorTeam` records). Combined Platoon + Elite + Advisor think budget **`< 0.45 ms`** per tick. Never despawn Elites (`CLAUDE.md:107`).
- **Lab / Cheat Panel (`src/lab/panel.ts:90-118`; `src/lab/spawn.ts` `not checked`):** Add an **`ELITE TROOPS`** sub-section:
  1. **11 Individual Unit buttons:** `E. Rifle`, `E. SMG`, `E. Flail`, `E. Breach`, `E. Minigun`, `E. Rocket`, `E. Sniper`, `E. Bulwark`, `E. Medic`, `E. Pyro`, `Advisor`.
  2. **Team Spawn buttons:** `Phalanx (6)`, `Breach 3xSG (6)`, `Blitz SMG/LMG (5)`, `Hammer Minigun (6)`, `VIP + Escort (5)`, `Advisor Team (4)`.
  3. **Behaviour Test buttons:** `Test Rescue` (viable + hopeless), `Test Deserter Hunt` (2 broken Garrison + Elite + LOS break test), `Extinguishers ON/OFF`, `Trigger Advisor Wipe Radio`.

---

## 13. Staged Build Plan (Smallest Playable First)

### Builder Routing (`CLAUDE.md:50-57`)
- **Code, AI, data, networking, tests:** **Opus** (or **ChatGPT / Codex** for pure logic, wire codecs, tests, reviews — never visuals).
- **Models, procedural SDF armour kits, animations, audio/DSP:** **Gemini 4 Neon** (writing out **every pose, silhouette, and cybernetic detail in plain words first** before implementing geometry/animation; escalate to Fable 5.2 only if a hero rig hits a silhouette snag).

### Check Cost Reference (Grounded in `CLAUDE.md`)
- `npx tsc --noEmit`: **~3 s**
- Full Vitest suite (`npx vitest run --testTimeout=60000`): **~30 s** (single targeted spec file: **~5–8 s**)
- One Playwright browser screenshot (`tools/shot.mjs`): **1–2 min**
- Motion contact sheet or video (`tools/sheet.mjs`, `--video`): **~2 min**
- Headless multi-fight tactics probe / co-op smoke suite: **2–4 min** (run once at stage end)

### Stages (Behaviour-First on Black-and-Red Placeholders, Real SDF Models Later)

| Stage | Scope (Smallest Playable Increment) | Key Files (New / Edited) | Builder Kind | Finish Line (With Numbers) | Realistic Check Costs |
|---|---|---|---|---|---|
| **Stage 0: Contracts, 3× Stats & Data** | Define all 11 Elite unit sheets (`3×` W10 HP), enemy Flail & `0.04 s` Minigun weapon defs, `ELITE_CYBER` reaction profile, fixed thermal constants (`100→70→40→10→0`), 6 team templates (every non-Advisor team with Medic; Breach with 3 Breachers), and R11–30+ schedule hooks. Pure data. | *New:* `src/enemies/outpost/elite/plan.ts`<br>*Edit:* `src/core/gameplay.ts`, `src/enemies/outpost/overtime/plan.ts` | **Opus** or **ChatGPT** | All 11 units at exact `3×` W10 HP; zero bullet spread; every non-Advisor team includes Corpsman; Breach has 3 Breachers; `<= 48` alive & `<= 18` elites; R1–10 untouched. | `tsc --noEmit` (**~3 s**) + targeted Vitest contract suite (**~5 s**). |
| **Stage 1: Core Roster, Weapons (Flail / Minigun / SMG), Wide Shield & Morale** | First playable milestone on **black-and-red placeholder soldiers**! Spawn all 10 standard Elites in Lab & R11+, wire enemy Flail (`0.075 s`, `100` box), real `0.04 s` Minigun (`0.95 s` spin-up + 3D `enemy_minigun_spin*` aliases + `0.85 rad/s` traverse), Fast SMG, `1.50 m × 1.75 m` placeholder angular shield + `40°` edge-cant, Dread immunity, `ELITE_CYBER` pain, abandoned surrender (`650` bounty). | *New:* `src/enemies/outpost/elite/enlist.ts`<br>*Edit:* `src/enemies/outpost/weapons.ts`, `src/audio/catalog.ts`, `src/enemies/reactions.ts`, `src/enemies/outpost/index.ts`, `src/enemies/outpost/prisoners.ts`, `src/enemies/outpost/overtime/compose.ts`, `src/enemies/outpost/overtime/loop.ts`, `src/lab/panel.ts`, `src/lab/spawn.ts` | **Opus** (code) + **Gemini 4 Neon** (3D spin audio alias check) | All 10 standard Elites spawn in Lab & R11+; Minigun stationary TTK `0.85–0.95 s` with audible 3D `0.95 s` spin-up; `1.50 m` shield passes `2.0 m` Office doors with `0` snags; `0` Dread loss; `0%` surrender while `hostile > 1`. | `tsc` (**~3 s**) + targeted Vitest (**~6 s**) + 1 Playwright Lab screenshot (**1–2 min**). |
| **Stage 2: Strict Formations, 3-Breacher Breach & Team Tactics** | Slot-formation controller for Phalanx (2–3 men behind `1.50 m` shield + Medic), 3-Breacher Breach & Flush, Blitz (Fast SMG + Flail), Hammer & Anvil (Minigun), gap-shooting clearance raycast (`>= 0.7 m`), door/stair compression (`<= 2` per `2.0 m` door), shield-death scatter, `RoomGraph` cut-offs. | *New:* `src/enemies/outpost/elite/formation.ts`, `src/enemies/outpost/elite/teams.ts`<br>*Edit:* `src/enemies/outpost/squad.ts`, `src/enemies/outpost/behaviours.ts`, `src/enemies/outpost/platoon/platoon.ts` | **Opus** | Headless 20-fight run on Kill House & Office: sheltered troops hold `<= 2.6 m` behind `1.50 m` shield at `15 m` and fan out inside `10 m` in `>= 80%` of contacts; `0` friendly-fire MG blocks; `0%` `2.0 m` Office door deadlocks; think `< 0.45 ms`; all 22 existing Overtime `TACTICS_TARGETS` pass. | Targeted Vitest (**~8 s**) + full Vitest (**~30 s**) + headless Kill House/Office tactics probe (**2–4 min**, once at end). |
| **Stage 3: Smart Wounded Rescue & Never-Ignore Deserters / VIP Escort** | Smart rescue triage (hopeless skip, `1.50 m` Bulwark shield screen + Corpsman `2.4 m/s` drag, `12 s` lockout) + `16 m` Garrison aura + **never-ignore deserters** (`1.8 s` warn → `60/40`, **no wave cap/cooldown**, remember-and-return on player LOS break, 1 Elite/deserter, max 2 concurrent chases, player interruption → surrender) + 5-man VIP Escort. | *New:* `src/enemies/outpost/elite/rescue.ts`, `src/enemies/outpost/elite/discipline.ts`, `src/enemies/outpost/elite/escort.ts`<br>*Edit:* `src/enemies/outpost/index.ts`, `src/enemies/outpost/behaviours.ts`, `src/enemies/outpost/morale.ts`, `src/contracts/defense/data.ts` | **Opus** | `0%` rescues on hopeless casualties; `>= 90%` open rescues screened by Bulwark or smoke; `0%` ignored deserters (remembered deserter hunted within `3 s` of player breaking contact); `0` false `enemy:executed` player penalties; Escort Bulwark stays `<= 3.5 m` on VIP vector. | Targeted Vitest (**~8 s**) + Lab Playwright check (**1–2 min**). |
| **Stage 4: Fire Resistance, Unified Extinguishers & Mercy Shot** | `thermalIntegrity` (`100→70→40→10→0`), Stage 0–1 fast combat stop-drop-roll (keeps fighting), Stage 2 breach → `burnSurvivor` shamble, Stage 3 screaming gate, adaptive hip canisters (Stage 0–1 only, saves `15` integrity), Stage 3 Mercy Shot preserving player fire-kill credit (`contracts/defense/index.ts` verified here). | *New:* `src/enemies/outpost/elite/fire.ts`<br>*Edit:* `src/enemies/EnemyManager.ts`, `src/enemies/burnt.ts`, `src/enemies/wounds/index.ts`, `src/enemies/outpost/behaviours.ts`, `src/enemies/outpost/platoon/habits.ts` | **Opus** (code) + **Gemini 4 Neon** (foam spray VFX + fast combat-roll pose) | Burn 1 (`70`) & Burn 2 (`40`) roll out & keep fighting (`0%` shambling); Burn 3 (`10`) breaches into Stage 2; extinguishers spray only Stage 0–1 (`0` sprays on Stage 2+); Mercy Shot fires only on Stage 3 and pays `100%` player kill credit. | Targeted Vitest (**~6 s**) + motion sheet of roll & foam spray (**~2 min**). |
| **Stage 5: Advisors — Special-Ops Hunt Teams** | Standalone 3–4 man Advisor teams (R16+, every 3rd non-boss round, max 1 active, ignore all non-Advisors), `elite/vault.ts` cover-vault/gap-leap validator, bump `Commander.smoke` pool `3 → 5`, all 5 moves (Ambush Kick, Dive-Shoot, Vault/Leap, Smoke Blind-Flank, Sidestep Dodge), 5 new Advisor animations, **3-beat `advisorTeamWiped` radio event**, co-op `arc` sync. | *New:* `src/enemies/outpost/elite/advisors.ts`, `src/enemies/outpost/elite/vault.ts`<br>*Edit:* `src/enemies/commander/smoke.ts`, `src/core/contracts.ts`, `src/characters/animation/postures.ts`, `src/net/world/overtimeTroops.ts` | **Opus** (AI, vault math, net) + **Gemini 4 Neon** (5 Advisor poses/animations written out first) | Advisors never mix with or rescue non-Advisors; `0%` out-of-bounds vault/dive clips across 20 Kill House + 20 Office runs; team kick lockout `4.5 s` enforced; `0` slow-mo triggers; wiping last Advisor fires 3-beat radio sequence 100% of the time. | Targeted Vitest (**~8 s**) + Advisor motion sheet/video (**~2 min**) + headless vault/nav probe (**2–4 min**). |
| **Stage 6: Real Look A Cybernetic SDF Models, Long Minigun, Wide Shield & Co-op Parity** | Replace black-and-red placeholders with bespoke offline-baked SDF models (`tools/bake/`, 12k–14k tris): angular all-black slab armour, glowing red eyes & accents, bloody surgical implants/hoses/ports, long `1.1 m` 6-barrel minigun, `1.50 m` faceted angular Siege Shield, stripped-back cyber Advisor rig. Full host/guest visual & `ottroop` wire parity. | *New:* `tools/bake/elite.ts`, `src/enemies/outpost/elite/models.ts`<br>*Edit:* `tools/bake/props.ts`, `src/net/world/overtimeTroops.ts`, `src/net/world/overtimeTroopsStrikes.test.ts` | **Gemini 4 Neon** (SDF kits, shield, long minigun, cyber details) + **Opus/ChatGPT** (co-op wire tests) | All 11 units stay within 12k–14k tris; visually distinct from Garrison AND friendly Bailiffs at `9 m` and `25 m`; long minigun & `1.50 m` angular shield pass visual inspection; co-op wire `< 0.55 kB/s`; `npm run build` green. | Wire Vitest (**~6 s**) + full Vitest (**~30 s**) + Playwright visual gallery & Bailiff contrast shots (**1–2 min** each) + co-op smoke (**2–4 min**). |
| **Stage 7: Zealot-Tactical Voices & Radio Chatter** | Append `ch.elite.*` + `advisorTeamWiped` rows to `lines.json`; add `VOICES` `16..19` (`el1`–`el4`); generate clips locally on Breeze TTS 2 + cyber/vocoder DSP **ONLY after owner script approval**. | *New:* `tools/voice/elite-lines.json`<br>*Edit:* `src/enemies/outpost/chatter/lines.json`, `src/enemies/outpost/chatter/voices.ts` | **Gemini 4 Neon** (voice DSP) + **Opus** (chatter wiring) | All lines match aggressive zealot-tactical tone (detached on own wounds/fire); zero copied IP; `comms:cut` & co-op voice indices `16..19` verified. | `tsc` (**~3 s**) + chatter Vitest (**~5 s**) + owner audio listen check. |
| **Stage 8: Elite Versions of Built Human Specialists (Later Stage)** | Add R20+ Elite upgrades for the 5 built human Overtime specialists (`moraleOfficer`, `airLiaison`, `weaponsTeam`, `optic`, `linkedPair`) with Look A cyber kits, `372` HP, Dread immunity, and zealot lines; keep Item 9 and both Bosses untouched. | *New:* `src/enemies/outpost/elite/specialists.ts`<br>*Edit:* `src/enemies/outpost/overtime/plan.ts`, `src/enemies/outpost/overtime/compose.ts`, `src/lab/panel.ts` | **Opus** (code) + **Gemini 4 Neon** (specialist cyber props) | All 5 Elite Specialists spawn R20+ without exceeding `18` Elite / `48` alive caps; capture/weapon-steal/`CLEAN DISCONNECT` rules stay intact; Item 9 & bosses unchanged. | Full Vitest (**~30 s**) + Lab specialist screenshot (**1–2 min**). |

### "Do Not" List
- **Do not** touch Rounds 1–10 (`overtimeActive === false`) or alter Item 9 / Bosses.
- **Do not** override the owner's recorded red-eyes/red-accents exception back to cyan/blue.
- **Do not** use bullet spread as a difficulty lever (`CLAUDE.md:79`); do not alter `[E]` prisoner controls (`CLAUDE.md:99`); do not add slow motion (`CLAUDE.md:109-113`).
- **Do not** exceed `OT_MAX_ALIVE = 48` or `18` living Elites, and never allocate in hot paths.
- **Do not** generate voice audio or touch ElevenLabs without owner script approval (`CLAUDE.md:63-65`); never touch `pmace`, `psace`, or blacklisted voices.
- **Do not** copy franchise names, terms, catchphrases, or lore from external games.

---

## 14. Owner Request Checklist (v1 + v2 Feedback Mapped)

| # | Owner's Request (v1 + v2 Feedback) | Section | Status / Notes |
|---|---|---|---|
| 1 | New post-round-10 Endless Humans faction: **Elite Troops**, beefed-up counterparts of every human unit | Sec. 1, 2, 3, 11 | All 8 original counterparts + 3 new roles (11 total). |
| 2 | **3× current Wave-10 troop health** + toughness & shots-to-kill table (body/head, 3 real guns) + sponginess honesty & 1 alternative | Sec. 3 | Exact 3× HP kept untouched; real `weapons/data.ts` STK table; sponginess flagged + flat-plate alternative offered. |
| 3 | **Light Machine Gunner** — faster moving, carries enemy **FLAIL** (`800 RPM`, `100`-rd belt box) | Sec. 3, 4, 11 | New `elite_lmg` role (`4.5 m/s`, `0.075 s`, `2.8 s` reload). |
| 4 | **Heavy Gunner** — hulking brute-sized, **real long-barrelled rotary minigun** at true minigun rate (`0.04 s`), very scary & kills fast (not short minigun) | Sec. 2, 3, 11 | `1.1 m` 6-barrel prop, `25 rps`, `4.5` dmg/rd (`0.88 s` stationary TTK), `0.95 s` 3D spin-up tell + `0.85 rad/s` traverse counter; existing `loop2d` vs `loop3d` audio audited. |
| 5 | **Fast SMG Troopers** | Sec. 3, 4, 11 | New `elite_smg` role (`5.6 m/s`, `800 RPM` SMG, lighter plates). |
| 6 | **Bigger, wider, more angular shield** that several teammates hide behind + real door/stair passage | Sec. 3, 4 | `1.50 m × 1.75 m` canted-wing Siege Shield; shelters up to 3 Elites; `40°` edge-cant (`~1.05 m`) clears `2.0 m` Office doors & `2.4 m` Fire Escape. |
| 7 | **Room-clearing team gets more shotgunners** | Sec. 4, 11 | Breach & Flush upgraded to **3 Breachers** + Bulwark + Pyrotech + Corpsman. |
| 8 | **EVERY team has a medic** | Sec. 4, 6, 11 | Every non-Advisor Elite team (all 5 templates) includes an **Elite Corpsman**; all diagrams & arrival table updated. |
| 9 | **Never ignore deserters** (keep Warn → `60%` comply / `40%` execute; if busy fighting player, remember & hunt down deserter once contact breaks) | Sec. 8, 10 | Removed per-wave cap & cooldowns; added Remember & Return + 1-Elite/deserter & max-2-chase anti-stall rules. |
| 10 | **Voice & tone:** villainous, aggressive, orc-like armoured zealots who are also sharp tactical operators (detached on own wounds/fire; zero copied IP) | Sec. 10 | Rewritten voice direction, `VOICES` `16..19`, full original line sheet. |
| 11 | **Advisors** — elite-of-the-elite heavily cybernetic special-ops teams; ONLY teamed with Advisors; ignore all non-Advisors; aggressive hunt; acrobatics, dive-shoot, spinning/flying kick, vaults, smoke, stealth; **big radio deal when team is wiped**; no slow-mo | Sec. 5, 10, 11, 13 | Dedicated Sec. 5 with 5-move table (numbers/tells/counters), reuse vs new audit, R16+ schedule, 3-beat `advisorTeamWiped` radio script, co-op arc sync, Stage 5 build. |
| 12 | **Look A:** angular all-black armour, **red glowing eyes**, **red glowing accents**, **bloody cybernetic implants/tubes/computer hardware** (clearly not fully human), adapted to game style | Sec. 2, 3, 13 | Recorded owner art-direction exception vs `DESIGN.md`; 12k–14k tri budget; Bailiff contrast documented; all v1 charcoal/cyan/amber purged. |
| 13 | **Elite versions of built human specialists** in a later stage (Item 9 & bosses unchanged) | Sec. 11, 13 | 5 built specialists (`moraleOfficer`, `airLiaison`, `weaponsTeam`, `optic`, `linkedPair`) planned in Stage 8; Item 9 & bosses untouched. |
| 14 | Strict formations, Phalanx shield+shotgun fan-out+wide flank+gap-shooting, aggressive pursuit | Sec. 4 | Updated Phalanx diagram & metric slot controller. |
| 15 | Smart wounded rescue (shield covers drag; leave hopeless casualties; fix suicidal Garrison rescue) | Sec. 2, 6 | Triage + `1.50 m` shield screen + Corpsman drag + `12 s` lockout. |
| 16 | Fire resistance, fast combat stop-drop-roll (keeps fighting), 3rd burn breaches coating into shamble, Stage 3 screaming, adaptive extinguishers, Mercy Shot keeping player kill credit | Sec. 7 | **Fixed v1 audit bugs (a) & (b):** exact `100→70→40→10→0` math + unified rule (extinguishers only on Stage 0–1; Stage 2 breach = permanent shamble). |
| 17 | Dread immunity, reduced pain, no surrender except last-of-wave abandoned (never Advisors), Garrison morale aura & VIP escort | Sec. 8, 9 | Preserved cleanly; `[E]` prisoner controls untouched (`650` bounty). |
| 18 | Realistic check costs & staged behaviour-first plan | Sec. 13 | **Fixed v1 audit bug (d):** real `CLAUDE.md` timings (`3 s` tsc, `30 s` Vitest, `1–2 min` shot, `~2 min` sheet). |

---

## 15. Open Questions (Max 3 — Each With a Recommended Default)

1. **Armour Plate Scaling Under 3× Health:** Because `fitPlates` (`src/enemies/EnemyManager.ts:565`) scales plate HP by `maxHealth`, tripling HP also triples every plate—making Heavy Gunner take **73 SMG / 24 Harrow / 10 Pump** body shots, Corpsman **68 SMG**, and Bulwark's helmet worse for SMG headshots (`31`) than his bare chest (`28`). Should we keep `3×` plates too, OR keep exact **3× HP** while capping **plate HP at Wave-10 flat (`1×`) values**?
   - **Recommended default:** Keep exact **3× HP** as requested, and **cap plate HP at Wave-10 flat (`1×`) values** so light weapons crack plates cleanly without turning every firefight into a mag-dump slog.
2. **Elite Corpsman Health Base (Every Team Has a Medic):** At `3×` Warden HP (`282 × 3`), every Elite Corpsman has **846 HP**—tougher than the **687 HP** Bulwark shield-bearer—and now spawns in **every** non-Advisor team. Should Corpsman stay at **846 HP** (`3×` Warden), OR switch to **372 HP** (`3×` Trooper) so the team medic is sturdy without out-tanking the shield anchor?
   - **Recommended default:** Put Elite Corpsman on the **372 HP (`3×` Trooper)** base with standard Carrier plate so killing the medic first is a crisp, rewarding tactical play on every squad.
3. **Extinguisher Rollout & Advisor Cadence:** Should fire extinguishers stay **purely adaptive** (triggered only after `>= 3` Elite ignitions or `>= 2` fire kills in `90 s`, plus the Lab toggle) AND should **Advisor Teams** debut at **Round 16** (3 men R16–21, 4 men R22+, every 3rd non-boss round, max 1 active team)?
   - **Recommended default:** Yes—**pure adaptive extinguishers** and **Advisors debuting at Round 16 every 3rd non-boss round** (max 1 active team at once so every arrival feels like a dread spike).
