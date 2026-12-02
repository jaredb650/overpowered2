# OVERPOWERED 2: PVP Mode — Complete Design & Engineering Plan

> **Working Title:** **ARBITRATION** *(Galactic Council — Section 19: Jurisdictional Dispute Resolution)*
> **Status:** Proposal / Pre-Production Spec
> **Player Scale:** 2 to 32 players (Dedicated Server) · 2 to 8 players (Quick Peer-Hosted)

---

## 1. Vision & Core Pillars

OVERPOWERED 2 already has the hardest parts of an all-time great arena/combined-arms FPS built and tuned: 120 Hz momentum movement (`src/player/Player.ts`), pixel-accurate gunplay (`src/weapons/data.ts`), 30+ procedural weapons with mods (`src/weapons/mods.ts`), cyber implants & brain chips (`src/progression/implants.ts`, `src/contracts/chips.ts`), real dismemberment & Rapier ragdolls (`src/gore/`), 13 driveable/flyable ground & air vehicles (`src/vehicles/drive/data.ts`), a fully customizable Distraint Frame mech (`src/frame/loadout.ts`), and an escalating killstreak/call-in ladder (`src/progression/callins/`).

**PVP brings all of it together against human opponents** across three distinct combat theatres:
1. **Tight Tactical Lanes** *(Counter-Strike Dust 2 / Shoot-house DNA)* — clean angles, wallbangs, close-quarters gunfights, zero vehicles.
2. **Vertical Parkour Arenas** *(Titanfall 2 / Quake DNA)* — wall-run stacks, launch pads, jump jets, rocket jumps, high-speed momentum kills.
3. **Large-Scale Combined Arms** *(Halo Big Team Battle / Planetside 2 DNA)* — 16 to 32 players, multi-crew tanks & gunships, fighter jets, orbital Distraint Frame drops, and facility-linked conquest.

### Non-Negotiable OVERPOWERED 2 Carry-Overs
Every PVP rule respects `CLAUDE.md` and `docs/DESIGN.md`:
- **No sprint; Shift = DASH.** No ADS sway. Shift while ADS = Focus zoom (3.5 s cap).
- **Bullet weapons stay pixel-accurate (zero spread).** Balance rifles/pistols via damage, fire rate, falloff, mag size, reload, and penetration — never bloom.
- **Shotguns keep pellet spread** (`shotgun`, `thresher`, `deuce`, `billhook`).
- **Player-vs-player gore is full fidelity.** Head bursts, limb severing, torso blowouts, katana slices, Stakegun wall-pins, and real Rapier ragdolls happen on player kills.
- **Cold world, hot violence.** Maps stay cool concrete/steel/salt-slate so tracers, blasts, blood, and team rims pop cleanly at 100 m+.
- **Original content only.** Classic shooters inspire spatial flow and pacing, never copied layouts or logos.
- **UI copy always says "brain chip"**, never just "chip".

### Fiction & Team Readability
When two Council contractor syndicates file overlapping extermination notices on the same site, the Office of Societal Compliance declines to pay both and opens an **Arbitration Window**.
- **Team A — COMPLIANT (Blue):** Cyan/ice visor, shoulder stripes, and subtle Fresnel rim (`#39e0ff`).
- **Team B — LIQUIDATORS (Gold/Coral):** Warm gold/coral visor, shoulder stripes, and Fresnel rim (`#ffb33d` or `#ff4d8d` — configurable in colorblind settings so it never blends into blood or fire).
- **Free-For-All (Open Contract):** Every opponent carries a high-contrast hostile rim (`#ff5a36`) and nameplate on sightline.

---

## 2. Combat Tuning: Health, Armor, TTK & Movement

Raw PVE weapon numbers (e.g. `harrow` 60 dmg @ 10 rps, `smg` 25 dmg @ 20 rps) are balanced against 48-enemy swarms and 100 HP players. Dropping raw PVE numbers directly into PVP would produce ~0.12 s instadeath before a player can dash, slide, or wall-run.

### 2.1 Player Vitals in PVP
| Stat | PVP Value | Notes |
|---|---|---|
| **Base Health** | **150 HP** | Starts regenerating at 25 HP/s after **5.0 s** without taking damage |
| **Spawn Armor** | **0** (Infantry modes) / **25** (Large-Scale) | Armor absorbs **65%** of incoming non-AP damage until depleted |
| **Max Armor (Pickups)** | **100** | Light Armor pad (+50), Heavy Armor pad (+100) |
| **Overheal Cap (Mega Health)** | **250 HP** | Decays by 5 HP/s back to 150 HP |
| **Stim (`Q`)** | **+55 HP over 1.2 s** | 1 charge on spawn, 18 s cooldown (occupies off-hand like PVE) |
| **Grenades (`G`)** | **2 Frags** | Cookable, throwable back, shootable mid-air; restocked by ammo pads |
| **Downed State** | **Off** (Standard PVP) | Instant kill + full gore/ragdoll + 3 s death cam. (Optional revive in Elimination mode) |
| **Respawn Timer** | **3 s** (FFA/TDM) · **5–8 s** (Wave-synced in 5-CP/Conquest) | Wave-synced respawns create real team pushes like TF2/Battlefield |

### 2.2 PVP Damage Scaling (Dedicated `PVP_DAMAGE` Table)
PVE `WEAPONS` (`src/weapons/data.ts`) is **never mutated**. PVP reads a clean override table (`src/pvp/balance.ts`) targeting **~0.45–0.65 s body TTK** and **~0.25–0.38 s headshot TTK** for spawn guns, while **power weapon pickups stay authentically overpowered**:

| Class | Target Body TTK (150 HP) | Headshot Mult | Limb-Sever Feel |
|---|---|---|---|
| **Loadout Rifles (`smg`, `gimlet`, `harrow`, `bodkin`)** | 0.48 – 0.65 s | 1.8× – 2.0× | Lethal final hits still sever limbs/burst heads |
| **Loadout Shotguns (`shotgun`, `thresher`, `deuce`, `billhook`)** | 1–2 shots inside 8 m | 1.4× per pellet | Point-blank kills blow limbs/torsos apart |
| **Loadout Pistols (`rivet`, `judge`, `ultramag`, `autoraffica`)** | 0.45 – 0.65 s | 2.0× – 2.5× | Fast draw (`rivet` 0.1 s) for swaps & duels |
| **Katana (`sword`)** | 2 light swings (85 dmg) or 1 heavy/dash-slash (155 dmg) | — | RMB bullet block drains a 2.5 s guard meter (no infinite turtling) |
| **Tier 1–2 Power Pickups** (`awl`, `rocket`, `piledriver`, `kiln`, `stakegun`, `mgl`, `gaff`, `quiver`, `buzzsaw`, `autoclave`) | Instant (headshot/direct) or ~0.25 s | 2.5×+ | High gore / gib / wall-pin |
| **Tier 3 Overpowered Drops** (`sabot`, `autocannon`, `lance`, `howitzer`, `metalstorm`) | **Instant delete (1-shot)** | Any hit kills | Vaporize / full gib / multi-wall pierce |

---

## 3. Loadout System

Every player builds up to **5 saved Loadout Presets** (editable in the lobby, between matches, or via `[L]` while dead / inside a spawn room).

### 3.1 Spawn Weapons (Your Rule: 1 Rifle + 1 Shotgun + 1 Pistol + Standard Melee)

| Key | Slot | Choices (All from `src/weapons/data.ts`) | Role & Identity in PVP |
|---|---|---|---|
| **1** | **Rifle** *(Pick 1)* | **SMG** (`smg`) | 20 rps shredder, lightest handling, damage fades past 28 m |
| | | **Gimlet** (`gimlet`) | Versatile mid-range carbine, crisp recoil, fastest tactical reload |
| | | **Harrow** (`harrow`) | Heavy 24-rd battle rifle, full damage at long range, pierces thin cover (0.35 m concrete) |
| | | **Bodkin** (`bodkin`) | High-velocity flechette bullpup, shreds armor pickups & airborne/jumping targets |
| | | **Flail** (`flail`) | 100-rd belt-fed LMG for sustained lane suppression; heavier handling (-15% move speed while firing) |
| **2** | **Shotgun** *(Pick 1)* | **Pump Shotgun** (`shotgun`) | Classic reliable burst, strong 1-shot point-blank, shell-by-shell interruptible reload |
| | | **Thresher** (`thresher`) | Full-auto 20-rd drum, climbs under fire, dominates corridors & KOTH points |
| | | **Deuce** (`deuce`) | Double barrel: RMB fires both barrels for instant <7 m delete, punishing reload |
| | | **Billhook** (`billhook`) | Semi-auto combat shotgun, rapid follow-ups during slides & dashes |
| **3** *(or 6)* | **Pistol** *(Pick 1)* | **Rivet** (`rivet`) | 0.10 s draw speed, 2.5× headshot multiplier — premier finisher |
| | | **Judge** (`judge`) | 6-shot revolver; headshots ricochet to 1 enemy within 10 m for 60% damage |
| | | **Ultramag** (`ultramag`) | Heavy .50 hand cannon; 2-tap headshot monster at medium range |
| | | **Autoraffica** (`autoraffica`) | Machine pistol; PVP Smart Aim requires 0.45 s visible lock-on (audio warning to target) and fires body-shot bursts only (no free auto-headshots) |
| **5** | **Melee** *(Issued)* | **Katana** (`sword`) | Always equipped. Bullet block has a visible guard meter; dash-lunge capped at 5 m in PVP |
| **4 / 7 / 8 / 9 / 0** | **Power Pickup Slots** | **Map Pickups Only** | Empty on spawn; automatically populated when you pick up a Power Weapon (max **2** carried power weapons at once so one player can't vacuum the whole map) |

### 3.2 Weapon Mods in Loadouts (Unrestricted / Infinite Mod Slots — Owner Decision)
Reuses Overpowered 2's full mod library (`src/weapons/mods.ts`) and studio viewmodel rendering (`src/ui/backdrop/gunstage.ts`):
- **No mod budget or attachment cap:** Players can equip **as many mods as they want** across their chosen Rifle, Shotgun, and Pistol so loadouts can be customized completely freely.
- **Only physical same-slot exclusions apply** (already enforced by `src/weapons/mods.ts`, e.g. Red Dot vs ACOG, AP vs HP vs +P ammo, Short vs Long barrel). Different slots stack freely — build a suppressed, laser-sighted, extended-mag, flared-magwell, +P Harrow if you want.
- *(Server admins can optionally toggle a "Strict / Stock" mutator later if playtests want a competitive preset, but default PVP is wide open.)*

### 3.3 Cyber Implants (Pick up to 2 — Max 1 per Class)
Uses the 9 implants in `src/progression/implants.ts` (rendered visibly on the player's body via `src/characters/implants.ts` for silhouette readability!). Triggers and effects are retuned from PVE horde numbers to PVP human-kill numbers:

| Class (Body Slot) | Implant | PVP Trigger | PVP Effect (with 25 s re-arm) | Visual Counterplay |
|---|---|---|---|---|
| **Gun** *(Left Arm)* | **Bloodthirst** | 2 kills within 7 s | **7 s:** +30% damage, bottomless mag, instant refill | Glowing red forearm lines |
| | **Hellfire** | 4 kills in one life | **5 s:** Bullets detonate in 1.8 m splash (+20 blast dmg) | Orange heat-vent smoke on arm |
| | **Berserk** | 6 kills in one life | **8 s:** Dual SMGs, +35% speed, +100 temp overshield, 30% DR *(killable, NOT invulnerable)* | Heavy glowing rampart arm + red aura |
| **Kill** *(Visor/Head)* | **Butcher** | 2 kills inside 10 m | **8 s:** +30 HP heal on kill, shots inflict 15 bleed dmg, guaranteed limb sever | Bright slit visor glow |
| | **Chain Reaction** | 2 kills within 6 s | **8 s:** Killed players detonate 0.4 s later (115 dmg, 5 m radius — punishes stacked CPs) | Amber 5-lens visor flash |
| | **Chain Storm** | 5 kills in one life | **10 s:** Every kill arcs lightning (65 dmg) to up to 2 enemies within 9 m | Crackling violet temple coils |
| **Move** *(Legs/Back)* | **Jump Jet** | **Always on** | Replaces double jump with 2.0 s rechargeable thruster flight | Twin back pack + cyan jet plume & roar |
| | **Overdrive** | **Passive + Streak** | Moving >18 m/s grants up to +20% dmg; after 2 high-speed kills, climbs to +40% for 8 s | Glowing carbon calf blades + speed trail |
| | **Skyfall** | 2 airborne kills | **8 s:** Unlimited air dashes; ground slam explodes (120 dmg, 4.5 m radius) | Cyan calf thruster flares |

### 3.4 Brain Chips (Key `T` — Pick 1) & Zero Slow-Mo Rule (Owner Decision)
**All slow motion is completely disabled in PVP:** the **Focus** brain chip, the **SLOWMO** core perk (3 headshots), the **Time Warp** capsule, hit-stop, Judge fan slow-mo, and the death beat are all turned off in PVP so combat stays 100% real-time for every player.

Available PVP brain chips (`src/contracts/chips.ts`):
1. **Sonar (`sonar`)**: Emits an expanding 35 m pulse ring (not map-wide!). Reveals enemies through walls for **2.5 s** (18 s cooldown). *Counterplay:* Pinged players see a brief `"SONAR PINGED"` edge flash and hear the ping.
2. **Thermal (`thermal`)**: Toggle FLIR optics (`28 m` range). Sees cleanly through smoke, fog, darkness, and foliage, and highlights fresh heat trails & cooling corpses — does **not** xray through solid concrete walls in PVP.
3. **Gun Kata (`kata`)**: Hold `T` for 0.9 s (projects a visible red target cone & audible lock tone) to fire an automatic rapid dual-pistol burst at all visible enemies within 14 m in front of you (65 dmg per target, 25 s cooldown). Great for finishing wounded squads; counterable by dashing behind cover during the charge.
4. **NEW PVP Brain Chip — Signal Jammer (`jammer`)**: 7 s active cloak against electronics (20 s cooldown): immune to Sonar pings, hidden from minimap firing blips, breaks Quiver/vehicle missile locks, and fools AA Sentries.

### 3.5 Distraint Frame Loadout (Vehicle / Combined Arms Maps)
Players configure their personal **Distraint Frame** (`src/frame/loadout.ts` — arms, shoulder, legs, cockpit, head, engine, core expansion, paint) in the Frame tab of the Loadout screen. When they earn a Frame Drop streak or claim a Mech Bay pad, **their own custom mech** drops from orbit (with PVP armor/damage normalization so heavy builds are tough without being invincible).

---

## 4. Overpowered Weapons & Arena Pickups

Controlling map pickups creates natural focal points in every mode — just like Quake, Unreal, and Halo.

### 4.1 Power Weapon Tiers

| Tier | Respawn | Announcement | Weapons (Exact IDs) | Spawn Ammo |
|---|---|---|---|---|
| **Tier 1: Tactical Power** | **45 s** | Local pad ring + minimap icon | `awl` (Sniper), `mgl` (6-rd 40mm RGL), `satchel` (4 remote C4), `kiln` (Flamethrower), `stakegun` (Wall-pinner), `gaff` (Harpoon / **Vehicle Grapple!**) | 1.5 – 2 mags |
| **Tier 2: Heavy Power** | **75 s** | Nearby audio chime + icon | `rocket` (4 rockets, rocket-jumpable), `quiver` (2 salvos / 8 homing missiles — prime anti-vehicle/air!), `piledriver` (50-rd wall-piercing HMG), `buzzsaw` (Trommel 20mm explosive rotary, 80 rds), `autoclave` (Microwave gun), **Energy Blade Crate** (upgrades Katana for 1 life) | 1 mag / 4–8 shots |
| **Tier 3: OVERPOWERED Drop Pod** | **120 s** | **15 s map-wide orbital drop beacon + Council PA announcement!** | `sabot` (4 wall-piercing 30mm darts), `autocannon` (4 explosive instakill 30mm shells), `lance` (4 Kamehameha railgun beams), `howitzer` (2 shoulder 105mm artillery shells), `metalstorm` (1 massive volley block) | Strictly scarce (2–4 shots!) |

### 4.2 Pickup Rules
- **No free ammo refills:** Normal ammo crates refill your 3 loadout guns + 1 grenade only — never Power Weapons.
- **Drop on Death (`src/weapons/dropped.ts`):** Killing a Power Weapon carrier drops the weapon physically with its remaining ammo and a 20 s glowing beam.
- **Vital & Capsule Pads:**
  - **Health Pack** (+40 HP, 15 s) · **Mega Health** (+100 overheal, 60 s)
  - **Light Armor** (+50, 30 s) · **Heavy Armor** (+100, 60 s)
  - **Ammo Crate** (Refills loadout + 1 frag, 20 s)
  - **Powerup Capsules** *(Arena/FFA/TDM modes, 90 s center spawn, 15 s duration)*: **Quad Damage** (2.25× dmg in PVP), **Haste** (1.35× speed & ROF), **Vampire** (50% lifesteal), **Ricochet** (bullets bounce 2×), **Ghost** (near-invisible past 12 m). Carrier has an unmistakable glow & minimap halo.

---

## 5. Killstreaks / Scorestreaks & Call-Ins

Default mode uses **Scorestreaks** (so capturing points and destroying enemy tanks counts alongside kills; server admins can toggle **Pure Killstreaks**).
- Scoring: **Kill = 100** · **Headshot/Style = +25** · **Assist = 50** · **Point Capture = 200** · **Vehicle Kill = 250** · **Mech Kill = 350**.
- Players equip **3 Streaks** (1 Low, 1 Mid, 1 High) in their loadout, OR server enables the **Classic Full Escalating Ladder**.
- **Anti-Snowball Rule:** Kills earned *by* an active aerial streak award only **25 pts** toward your next streak (prevents infinite AFK looping).

| Score (Kills) | Call-In (`src/progression/callins/`) | PVP Behaviour & Counterplay | Indoor / Tight Map Rule |
|---|---|---|---|
| **300 (3)** | **Recon Pulse Drone** | Team-wide radar sweep for 12 s; physical hovering drone can be shot down (120 HP) | Allowed (interior ping) |
| **400 (4)** | **Procurement Pod** | Drops Heavy Armor + 1 random Tier 1/2 Power Weapon at marker; stealable by enemies! | Allowed (breaks through skylight or tele-pad) |
| **500 (5)** | **AA / Area Sentry (`sentry`)** | Twin 20mm automated turret (45 s, 500 HP): shoots enemy infantry <25 m AND intercepts enemy missiles/aircraft | Allowed |
| **600 (6)** | **Precision Airstrike (`airstrike`)** | Paint zone → 2.5 s red flare + siren → rocket carpet | Swapped to **Cluster Mortar** or disabled on roofed maps |
| **800 (8)** | **A-10 Warthog Strafe (`warthog`)** | Paint lane → iconic BRRRT gun run; shreds open points & tanks; roofs protect infantry | Open-sky maps only |
| **1000 (10)** | **Distraint Frame Drop (`frame`)** *(Vehicle maps)* / **Door Gunner (`doorGunner`)** *(Infantry open-sky)* | Drops your custom Mech from orbit (1800 HP, locational weak spots, hijackable/leg-sapperable) OR 30 s utility heli orbit (800 HP, shootable with Quiver/Awl/Lance) | Open-sky / Vehicle maps |
| **1200 (12)** | **Orbital Lance (`orbital`)** / **Attack Chopper (`attackChopper`)** | Steerable 6 s orbital beam (1.5 s lock warning on ground) OR 35 s Attack Chopper gunner run (1000 HP, counterable by AA/jets/Quiver) | Open-sky maps |
| **1500 (15)** | **AC-130 Gunship (`ac130`)** / **Black Sun (`blackSun`)** | 35 s circling gunship (25mm/40mm/105mm, counterable by Jets & 3 Quiver hits) OR Black Sun singularity (16 m pull + implosion, works indoors!) | `blackSun` works everywhere |
| **2500 (25)** | **Tactical Nuke (`nuke`)** | 10 s global siren + `"NOTICE OF SITE LIQUIDATION"` countdown → whites out the map & **wins the match immediately**! | Allowed everywhere |

---

## 6. Game Modes

All modes run on a clean server-side `PvpModeRules` interface (`server/modes/`), sharing one HUD objective channel so adding new modes never breaks networking.

| Mode | In-World Name | Players | Core Loop & Win Condition | Best Map Archetypes |
|---|---|---|---|---|
| **TDM** | *Dispute Resolution* | 4–32 | First team to 75 kills (small) / 150 kills (large) or 12 min. Dynamic anti-spawn-trap spawner. | All |
| **FFA** | *Open Contract* | 4–16 | Every contractor for themselves. First to 30 kills or 10 min. Heavy focus on power pads & capsules. | Tight, Parkour |
| **5-CP Push** *(TF2)* | *Hostile Takeover* | 8–24 | Symmetrical chain `A — B — C — D — E`. Only frontline pair unlocked. Capturing advances forward spawns; up to 3× cap speed with teammates; contested pauses bar; overtime while contested. Capture all 5 to win round (Bo3). | Tight, Parkour, Large |
| **Attack / Defend** *(TF2)* | *Foreclosure* | 8–32 | Multi-stage sectors (`1A→1B`, gate drops → `2A→2B` → `3A→3B`). Capturing adds +4 min. Teams swap sides; fastest/furthest push wins. | Tight, Large |
| **Lattice Conquest** *(Planetside / Halo)* | *Total Liquidation* | 12–32 | 5–7 non-linear Facilities connected by lattice lines. Holding facilities unlocks specific assets (**Motor Pool** → Tanks, **Airfield** → Jets/Choppers, **Mech Bay** → Distraint Frames, **Uplink** → +25% streak score). 500 tickets/team; majority hold causes ticket bleed. | Large Combined Arms |
| **King of the Hill** | *Priority Claim* | 6–16 | Single active zone (fixed Mid or rotating every 90 s). First team to 180 s uncontested hold wins. | Tight, Parkour |
| **Capture the Flag** | *Asset Recovery* | 8–24 | Halo-style vehicle CTF (flag carrier rides Nomad Quad / Jackal passenger seat shooting pistols!) + Parkour CTF (carrier loses Jump Jet & +15% weight so chasers can catch). First to 3 caps. | Parkour, Large |
| **Elimination / Demolish** *(CS-Style)* | *Summary Judgment* | 4–10 | 1 life per round, 2 sites (`A` & `B`), plant Satchel Charge (35 s fuse), no aerial streaks, first to 7 rounds. | Tight Tactical |

### Server Mutators (Admin Configurable)
- **Instagib:** `lance` or `sabot` only, 1-shot kills, no health regen, pure speed & aim.
- **Blades & Buckshot:** Katana + Shotguns only.
- **Air Superiority:** Pure Jet dogfight (`raptor`, `hornet`, `warthog`, `harrier`) on `dogfight` / `strait`.
- **No Killstreaks / Competitive Ruleset:** Pure gunplay + map pickups only.
- **Bot Backfill:** Fills empty slots up to a configurable floor (e.g. `minPlayers: 8`) using Overpowered 2's existing squad AI (`src/enemies/outpost/`) and nav graph; bots auto-evict as real humans connect!

---

## 7. Map Roster & Layouts

Every map is authored using the existing procedural `Kit` (`src/world/kit/kit.ts`) — meaning **the exact same map code builds client meshes AND server headless Rapier physics**.

### 7.1 Archetype 1: Tight Tactical / Force-Combat Maps (Non-Vehicle, 4v4 – 8v8)

#### New Map 1: `sandglass` — **"DOCKET 2"** (~95 × 95 m)
- **Inspiration:** Counter-Strike Dust 2's iconic 3-lane rhythm, sightlines, and rotation timing, rebuilt for OP2's fast vaults, slides, and wall-penetration.
- **Visuals:** Sun-baked salt-concrete loading complex with cold blue-grey shadows, tall brutalist blast walls, and crisp cyan/amber site markings.
- **Layout:**
```
           [ NORTH SPAWN (COMPLIANT) ]
          /             |             \
   [A-LONG RAMP]    [MID DOORS]     [B-TUNNELS]
        |             /    \             |
   [A-SITE DECK]--[CATWALK] [LOWER MID]--[B-VAULT]
        |               |                |
   [A-RAMP/PIT]----[MID CROSS]-----[B-WINDOW/DOORS]
          \             |             /
           [ SOUTH SPAWN (LIQUIDATORS) ]
```
- **Signature Mechanics:**
  - **Mid Doors & Thin Dividers:** `0.4 m` concrete panels specifically tuned so `harrow`, `awl`, `piledriver`, and `sabot` can wallbang crosses.
  - **Fast Rotation:** Slide-boost down A-Ramp or vault Catwalk rails to rotate between A and B in under 5 seconds.
  - **Pickups:** `awl` at Mid Upper, `mgl` in B-Tunnels, **Tier-3 `sabot`** drops in Mid Pit every 120 s.
  - **Sky-Cap:** Open sky over A/Mid (allows Airstrike/Warthog), roofed B-Vault (safe refuge).

#### New Map 2: `abattoir` — **"THE ABATTOIR"** (~65 × 65 m)
- **Inspiration:** Tight symmetrical kill-house arena for non-stop CQB.
- **Layout:** Open-top concrete courtyard with a sunken octagonal pit, 4 interconnected corner breach rooms, waist-high vault barriers, and an outer upper catwalk ring.
- **Pickups:** `kiln` and **Energy Katana** on opposing catwalks, Heavy Armor in pit, **Tier-3 `autocannon`** drops dead center.

#### Adapted Existing Maps (Ready Fast!)
- **`killhouse`** — Instant FFA / TDM / KOTH CQB map.
- **`office`** — Multi-floor indoor CQB (TDM / KOTH / Demolition, aerial streaks disabled).
- **`bank`** — Asymmetric Attack/Defend & TDM through the atrium skylight and vault.

---

### 7.2 Archetype 2: Vertical Parkour & Arena Maps (Titanfall / Quake DNA, 6v6 – 10v10)

#### New Map 3: `spindle` — **"THE SPINDLE"** (~140 × 140 m, **55 m vertical span**)
- **Inspiration:** Quake's The Longest Yard / Q3DM17 verticality meets Titanfall 2's wall-run gauntlets.
- **Visuals:** Hollow cylindrical cold-steel cooling tower with 4 stacked concentric ring decks, neon-cyan wall-run guide strips, angled launch pads, and a blazing reactor column at the base.
- **Signature Mechanics:**
  - **Wall-Run Chimneys:** Parallel 6 m wide vertical wall panels let skilled players chain wall-runs + wall-kicks from Deck 0 straight to Deck 3 without touching stairs.
  - **Launch Pad Arcs:** 8 perimeter jump pads fling players across the central shaft — prime territory for mid-air `awl` snipes, `rocket` air-shots, and `Skyfall` slams.
  - **Pickups:** `rocket` & `stakegun` on Deck 2 launch rings, **Quad Damage** capsule suspended in the exposed Deck 1 core, **Tier-3 `lance`** at the Deck 4 Skybridge Spire!

#### New Map 4: `skyline_pvp` — **"TITHE TOWERS"** (~170 × 130 m, **45 m vertical span**)
- **Inspiration:** High-altitude rooftop parkour duels.
- **Layout:** Symmetrical twin 3-story corporate roofs linked by 3 bridges (1 wide enclosed lower bridge, 1 open mid glass walkway, 1 high crane-boom parkour line), HVAC wall-run corridors, and lethal drop-offs (explosive knockback & ground slams can ring-out enemies!).
- **Pickups:** `awl` on crane booms, `quiver` on side helipads, **Tier-3 `metalstorm`** on central bridge.

#### Adapted Existing Maps
- **`rooftop`** — Vertical FFA / TDM / KOTH.
- **`crucible`** — Classic 12–16p Quake-scale Arena (Ring Road speed loop + Core jump pads + Foundry lava pit!).

---

### 7.3 Archetype 3: Large-Scale Combined Arms (Vehicles + Mechs + Air, 12–32 Players)

#### New Map 5: `faultline` — **"SALT FAULT"** (~650 × 450 m)
- **Inspiration:** Halo's Blood Gulch / Valhalla meets Planetside's infantry-safe base design.
- **Layout:**
```
               [ NORTH CITADEL (COMPLIANT) ]
               Motor Pool: Quads, Motos, Jackals, Aegis, Kestrel
                /            |             \
   [WEST RIDGE GARAGE]  [SHATTERED BRIDGE]  [EAST HELIPAD]
    (Spawns Bastion     [& SUNKEN MECH BAY]  (Spawns Harrier
     + Viper Skiff)     (Spawns Distraint     + AA Emplacement)
           |             Frame every 90s!)          |
           |          [UNDERGROUND INFANTRY]        |
           |          [  SERVICE TUNNELS   ]        |
                \            |             /
               [ SOUTH CITADEL (LIQUIDATORS) ]
               Motor Pool: Quads, Motos, Jackals, Aegis, Kestrel
```
- **Why Infantry Still Thrive:** Dedicated underground service tunnels & rocky boulder canyons link every node so infantry can flank, plant Satchels, or use `gaff` harpoons to board enemy vehicles without getting farmed in open fields.
- **Modes:** Halo-style Big Team CTF, 5-Node Conquest, 5-CP, Big Team TDM.

#### New Map 6: `frontline` — **"IRON FRONT"** (~900 × 700 m)
- **Inspiration:** Planetside 2 lattice warfare & Battlefield large-scale combined arms.
- **Layout:** 7-Facility Lattice under storm-overcast skies:
  - **2 Main Airbases** (runways for `raptor`, `hornet`, `warthog`, `valkyrie` troopship + automated base AA).
  - **2 Armored Depots** (`aegis` MBTs, `bastion` 6×6 guntrucks, `jackal` technicals).
  - **2 Infantry Bastions** (tight multi-story capture interiors physically walled off from vehicles — tanks shell the outer courtyard while infantry breach inside!).
  - **1 Central Foundry Citadel** (massive Mech Bay granting team Distraint Frame drops + **Tier-3 `howitzer`** & **`lance`** pods!).
- **Modes:** 32-player Lattice Conquest, 3-Sector Attack/Defend.

#### Adapted Existing Maps
- **`badlands`** — Medium combined-arms Conquest / CTF / TDM.
- **`endless_war`** — Massive 32-player warfront Conquest.
- **`holdfast`** — Asymmetric Mech & Siege Attack/Defend.
- **`dogfight`** — Pure Air-to-Air Jet TDM / FFA (`raptor`, `hornet`, `warthog`, `harrier`).

### 7.4 Vehicle & Mech PVP Balance Rules
All 13 vehicles in `src/vehicles/drive/data.ts` + the Distraint Frame (`src/frame/`) integrate cleanly with 4 PVP rules:
1. **Team-Locked Multi-Crew:** Teammates can hop into open gunner/passenger seats (`Jackal` roof turret, `Aegis` cupola, `Bastion` 3-seat, `Kestrel`/`Valkyrie` gunners, `Quad`/`Moto` hand-weapon pillion!). Enemies cannot casually seat-hop into an occupied vehicle.
2. **Hijack & Grapple Counterplay:** Using `Gaff` harpoon or close-range `E` hold (1.2 s on armored tanks/mechs, instant on open quads/motos) rips an enemy driver out!
3. **Directional Armor & Weakspots:** Existing front/side/rear armor multipliers (`DRIVE_VEHICLES[id].armor`) + Distraint Frame locational `FrameParts` (canopy cracks, leg damage slows mech) reward flanking with rockets/satchels/Autoclave!
4. **Vehicle Respawn Pads:** Destroyed map vehicles respawn at their owning facility pad after a clean timer (Quad/Moto 25 s, Jackal/Viper 40 s, Tank/Bastion/Chopper 75 s, Jets/Mech Bay 90 s).

---

## 8. Networking, Dedicated Servers & Scaling Beyond 4 Players

This is the core architectural shift required to support **16–32 players** and **spin-up servers** cleanly.

### 8.1 Why Current Co-op Caps at 4 Players
Inspecting `src/net/`:
1. `MAX_PLAYERS = 4` (`src/net/lobby.ts:155`) and `slot <= 3` (`src/net/pose.ts:35`).
2. `src/net/trystero.ts` creates a **full WebRTC P2P mesh** ($N(N-1)/2$ connections — 16 players = 120 peer connections, untenable on home networks).
3. A browser tab host throttles when unfocused, carries host-advantage in PVP, and cannot sustain 32-player simulation + rendering simultaneously.
4. `src/net/remote.ts` has no damage colliders on remote players, clones materials per player, and allocates 1 `THREE.SpotLight` per remote player.

### 8.2 Dual Hosting Architecture (Behind Existing `NetRoom` Seam!)

```mermaid
flowchart LR
  subgraph Clients["Browser Clients (2 to 32)"]
    C1["Player 1 (WebGL2)"]
    C2["Player 2 (WebGL2)"]
    CN["Player N (WebGL2)"]
  end

  subgraph Ded["Dedicated Server (Node 22 + Rapier WASM)"]
    WS["Binary WebSocket Gateway (ws, TCP_NODELAY)"]
    SIM["30/60 Hz Authoritative Sim + Lag Comp (500 ms history)"]
    MAP["Headless Map Loader (NullKit -> Rapier Colliders)"]
    MODES["Mode Rules + Pickups + Vehicles + Streaks + Bots"]
    WS --> SIM
    MAP --> SIM
    MODES --> SIM
  end

  subgraph Reg["Master Server List (Optional Worker / Self-Hosted)"]
    DIR["Heartbeat Registry (15 s TTL) + Direct Connect"]
  end

  C1 <-->|"Star Topology (1 conn/client)"| WS
  C2 <--> WS
  CN <--> WS
  Ded -.->|"Public Heartbeat"| DIR
  Clients -.->|"Fetch Server List"| DIR
```

#### Mode 1: Dedicated Server (`server/` — Primary, up to 32 Players)
- **Runtime:** Pure TypeScript on **Node 22** (already required by the repo!) using `ws` (binary WebSocket frames with `TCP_NODELAY`) + `@dimforge/rapier3d-compat` WASM.
- **Zero Map Duplication:** Create a headless `NullKit` implementing `Kit` (`src/world/kit/kit.ts`) that ignores meshes/materials/lights and feeds ONLY static colliders, triggers, jump pads, spawn points, capture volumes, and pickup pads straight into Node Rapier 3D! One map codebase powers both browser and server.
- **Practical Hosting Paths (Because GitHub Pages is HTTPS, remote servers need `wss://`):**
  1. **Zero-Cost Instant Host from Your Machine (`--tunnel`):** Run `npm run server -- --map faultline --mode conquest --max-players 24 --bots 6 --tunnel`. The CLI auto-spawns a free Cloudflare Quick Tunnel (`cloudflared`, no account or router port-forwarding needed) and prints a ready-to-paste `https://jaredb650.github.io/overpowered2/?server=wss://...` invite link!
  2. **24/7 Cloud Server (`Dockerfile` + `fly.toml`):** Deploy to **Fly.io** (gives automatic `wss://` TLS + scale-to-zero when empty, typically **$0–$5/mo**) or any cheap VPS (**Hetzner / DigitalOcean** + Caddy for automatic HTTPS).
  3. **LAN / Local Testing:** `ws://localhost:7777` works directly with zero TLS setup.
- **Config & Live Admin:**
  - `server.config.json` defines map rotation, mode rotation, max players, tick rate (`30` or `60`), password, mutators (`instagib`, `noStreaks`, `friendlyFire`, `minBots`), and `adminPassword`.
  - In-game chat commands for admins (`/login <pw>`, `/map sandglass`, `/mode 5cp`, `/bots 8`, `/kick`, `/scramble`, `/instagib on`).
- **Server Browser Discovery (Layered):**
  - **Day 1:** Direct Connect box + clickable `?server=wss://...` invite links (zero backend required).
  - **Public Server List:** Add ~40 lines (`/servers` heartbeat + list) to `tools/turn-worker/worker.js` so any server started with `--advertise` automatically appears in the in-game Server Browser (same Cloudflare Worker you already have for TURN).

#### Mode 2: Quick Peer-Hosted PVP (Fallback, up to 8 Players)
- Bump `src/net/lobby.ts` cap for PVP peer lobbies from 4 → **8 players** (4v4) over existing `trystero` so friends can still launch a zero-setup PVP match directly from GitHub Pages when nobody has a dedicated server running.

### 8.3 Protocol, Lag Compensation & Bandwidth Math (32 Players)

#### Wire Format Upgrade (`src/net/pose.ts` v3 + `src/net/pvpWire.ts`)
- Expand `slot` from `0..3` → **`uint8` (`0..63`)**.
- Replace UTF-8 weapon strings in poses with **`uint8` `weaponIndex`** (saves ~10 bytes/packet).
- **Compact Player Snapshot Record: 22 bytes/player** (`slot`, `team+flags`, `move`, `weaponIdx`, `hp`, `armor`, `pos 3×f32`, `yaw+pitch 2×i16`, `vel 3×i16`).
- **Bandwidth at 32 Players:**
  - Worst case (no culling, 30 Hz): `32 × 22 B = 704 B/tick` → **21.1 KB/s per client** (~675 KB/s total server egress).
  - With existing **Near/Far Rate Tiers** (reusing `src/net/world/replicas.ts` pattern: visible / <90 m at 30 Hz, far >90 m at 10 Hz): **~12–16 KB/s per client**!
  - Vehicles/Mechs add ~28 bytes each at 20 Hz (~3–5 KB/s on large maps).
  - **Total per client:** well under 25 KB/s — runs smoothly even on average Wi-Fi!

#### Authoritative Hit Validation & Lag Compensation (`server/sim/lagcomp.ts`)
1. **Client-Side Prediction:** Local player movement runs at 120 Hz as today; firing plays instant muzzle flash, recoil, tracer, and predicted blood puff (zero sluggish feel).
2. **Server Rewind:** Server maintains a **500 ms ring buffer** of every player's pose & bone-capsule transforms (15–30 ticks).
3. **Hit Check:** Client sends compact `FireCmd` (`tick`, `weaponIdx`, `origin`, `dir`, `pelletSeed`). Server rewinds targets to `tick - interpDelay` (**clamped at 250 ms max** so high-ping players cannot shoot around corners unfairly), raycasts against headless Rapier geometry (with penetration budgets!) and rewound bone capsules, checks ammo & fire-rate buckets (reusing `src/net/authority.ts` `limitsOf`), and broadcasts authoritative `pvp:hit` / `pvp:sever` / `pvp:kill`.
4. **Server-Authoritative Projectiles:** Rockets, grenades, stakes, MGL shells, and vehicle ordnance simulate on the server (clients spawn instant visual copies reconciled by `tag`), ensuring fair blasts and shootable mid-air grenades.

### 8.4 Client Performance Scaling (4 → 32 Players)
Four surgical client upgrades keep 32-player fights locked at 60+ FPS (`src/net/remote.ts` & `src/render/`):
1. **Shared Team Materials:** Replace per-player `material.clone()` with **2 shared team materials** (Blue / Gold) + instanced/uniform accent trim (saves 30+ shader clones and draw state switches).
2. **Pooled Weapon Spotlights:** Replace `friendTorches` (1 spotlight per player) with a **fixed pool of 4 dynamic spotlights** dynamically assigned to the 4 nearest visible players whose weapon light is active.
3. **Remote Bone-Capsule Hitboxes:** Attach the same lightweight ray-tested bone capsules used by `EnemyManager` to enemy `RemotePlayer` instances so headshots, limb severs, and shotgun pellets resolve identically on humans.
4. **Hard Gore Pools Unchanged:** Keep the existing 14-ragdoll / 40-corpse / 2048-decal / 30k-particle caps with oldest-out eviction — maximum carnage, fixed GPU/CPU ceiling.

---

## 9. UI, HUD & Match Flow

All screens follow Overpowered 2's monospace terminal aesthetic (`src/ui/css/`):

1. **Main Menu → `PLAY > MULTIPLAYER`:**
   - **Co-op** (existing)
   - **PVP — Server Browser** (live server table: Name, Map, Mode, Players `18/24`, Vehicles badge, Ping, Lock icon + Search/Filter + **Direct Connect** input + **Quick Match** + **Spin Up Server** guide/modal).
   - **PVP — Loadouts** (accessible right from Main Menu too, so you can tune kits before joining!).
2. **Loadout Screen (Pre-Match & Respawn `[L]`):**
   - Left column: 5 preset tabs + **Rifle / Shotgun / Pistol** pickers (unrestricted mods per gun; same-slot exclusions only) + **Implants (2)** + **Brain Chip (1: Sonar / Thermal / Gun Kata / Signal Jammer)** + **Streaks (3)**.
   - Center: Live 3D studio preview (`src/ui/backdrop/gunstage.ts` & `bodystage.ts`) showing your weapon with fitted mods and your contractor wearing the selected implants.
   - Top tab: **Distraint Frame** (reuses existing `src/ui/screens/frameLoadout.ts`!).
3. **In-Match PVP HUD (`src/pvp/hud.ts`):**
   - Top center: Team Scores, Match Timer, and Mode Bar (5-CP chain `[A][B][C][D][E]` with capture progress fill, KOTH countdown, Conquest ticket bars + facility icons, or CTF flag icons).
   - Diegetic Pickup Timers: World-space countdown rings on Power Weapon pads + top banner for Tier-3 Drop Pods (`"ORBITAL DROP: LANCE INBOUND — MID PIT (15s)"`).
   - Scoreboard (`Tab`): Two-column Team A vs Team B roster (`Name | K | D | A | OBJ | Streak | Ping`) + team-balance swap button.
   - Death Cam (3 s): Smooth orbit around your ragdoll + Killer Card (Callsign, Weapon + Mods, Killer HP left, Implants, Damage Breakdown, `[L] Edit Loadout`).
   - Post-Match Screen (15 s): Council Arbitration Ruling (`"CLAIM AWARDED TO COMPLIANT"`), MVP highlights (Top Kills, Top Objective, Most Limbs Severed, Fastest Speed Kill), and **3-Card Next Map/Mode Vote**.

---

## 10. File Layout & Codebase Integration

Zero disruption to single-player or co-op (verified via `tools/solo-parity.mjs`):

| Path | Ownership |
|---|---|
| `src/pvp/` | Client PVP session: `balance.ts` (PVP weapon/implant/vehicle tables), `loadout.ts` (presets, validation, storage), `client.ts` (connects to `WsRoom` or P2P, drives remote players, pickups, objectives, killcam), `hud.ts` (scoreboard, mode bars, killer card, map vote), `pickups.ts` (client pad models & countdown rings), `hitboxes.ts` (bone capsules on enemy `RemotePlayer`s) |
| `src/net/wsRoom.ts` | WebSocket implementation of `NetRoom` (`src/net/room.ts`) — binary frames, reconnect, ping measurement |
| `src/net/pvpWire.ts` | Compact binary codec for 64-slot poses, `FireCmd`, snapshots, objective/pickup/streak/vehicle states |
| `src/world/kit/nullKit.ts` | Headless `Kit` that builds pure Rapier static colliders + spawns + zones + pads with zero Three.js/DOM |
| `src/world/map/{sandglass,abattoir,spindle,skyline_pvp,faultline,frontline}/` | The 6 purpose-built PVP maps (using standard `author(kit, spec)` so client & server share 100% geometry) |
| `src/ui/screens/{pvpBrowser.ts,pvpLoadout.ts}` | Server Browser / Direct Connect + PVP Loadout & Mod customizer |
| `server/` | Standalone Node 22 dedicated server: `index.ts` (CLI + config + WS server + optional `--tunnel`), `sim/` (30/60 Hz loop, lagcomp, projectiles, pickups, vehicles, streaks, bots), `modes/` (`tdm.ts`, `ffa.ts`, `cp5.ts`, `attackDefend.ts`, `conquest.ts`, `koth.ts`, `ctf.ts`, `demolish.ts`), `admin.ts` (RCON/chat commands, map rotation/voting), `Dockerfile`, `fly.toml` |

---

## 11. Phased Implementation Plan

Each phase ends with a **runnable, playable milestone** backed by Vitest unit/property tests and Playwright multi-client browser proofs (reusing the `tools/scripts/coop-kit.mjs` multi-page harness pattern).

### Phase 0 — Networking Seam & Dedicated Server Skeleton
- Upgrade `src/net/pose.ts` to v3 (64 slots, `weaponIndex`, `team`, `implantFlags`) while preserving co-op compatibility.
- Implement `src/net/wsRoom.ts` behind `NetRoom` + `src/net/pvpWire.ts` binary protocol.
- Build headless `src/world/kit/nullKit.ts` and verify `killhouse` loads into Node 22 Rapier 3D with identical collider counts to the browser.
- Scaffold `server/` (CLI flags, `--tunnel` Cloudflare Quick Tunnel helper, `server.config.json`, `Dockerfile`, `fly.toml`, 30 Hz tick loop, room/lobby handshake, ping/heartbeat, `?server=` Direct Connect).
- **Exit Criteria:** 12 headless/browser clients connect to local Node server on `killhouse`, move around at 30 Hz, and see each other smoothly with <25 KB/s per client.

### Phase 1 — Core Infantry PVP Loop (TDM & FFA)
- Refactor `src/net/remote.ts` for shared team materials, 4-torch pool, team rims, and enemy bone-capsule hitboxes (`src/pvp/hitboxes.ts`).
- Build server-authoritative **Lag-Compensated Hit Validation** (`server/sim/lagcomp.ts`) + server-simulated projectiles + `src/pvp/balance.ts` (150 HP + PVP damage table).
- Hook full PVP death gore/ragdolls, 3 s death cam, killer card, dynamic spawn safety, Tab scoreboard, killfeed, and **TDM + FFA** rules on `killhouse` and `office`.
- Add optional **Bot Backfill** using existing nav graph & soldier logic so 1–2 players can playtest immediately.
- **Exit Criteria:** Complete playable TDM & FFA matches with 8+ players/bots, accurate hit reg at 100 ms simulated lag (`?netsim=`), headshots/dismemberment working cleanly, zero solo-parity regressions.

### Phase 2 — Loadouts, Implants, Brain Chips & Power Pickups
- Build `src/pvp/loadout.ts` & `src/ui/screens/pvpLoadout.ts` (5 presets, Rifle [incl. Flail] + Shotgun + Pistol, unlimited non-conflicting mods per starter gun, 2 Implants, 1 Brain Chip [no Focus/slow-mo], 3 Streaks, 3D studio preview, respawn `[L]` switching).
- Implement PVP-tuned **Implants** (9 implants + visible body hardware/auras) and **Brain Chips** (Sonar 35 m + ping alert, Thermal non-wallhack, PVP Gun Kata, Signal Jammer; zero slow-mo anywhere in PVP).
- Implement **Power Weapon Pads (Tier 1 & 2)**, **Orbital Tier-3 Drop Pods**, **Health/Armor/Ammo Pads**, **Powerup Capsules** (no Time Warp), and **Drop-on-Death** with limited ammo rules.
- **Exit Criteria:** Full loadout customization + mid-match weapon pickup control loop working end-to-end across clients.

### Phase 3 — Objective Modes & Tactical / Parkour Maps
- Build server mode engines & HUD widgets for **5-CP Push (TF2)**, **Attack/Defend**, **King of the Hill**, **Capture the Flag**, and **Elimination/Demolish** + post-match **Map/Mode Voting**.
- Author the 4 dedicated infantry & parkour maps:
  1. `sandglass` (**Docket 2** — tight 3-lane tactical)
  2. `abattoir` (**The Abattoir** — ultra-tight CQB)
  3. `spindle` (**The Spindle** — 55 m vertical wall-run/jump-pad arena)
  4. `skyline_pvp` (**Tithe Towers** — twin skyscraper parkour)
- Adapt `crucible`, `rooftop`, and `bank` with PVP spawn/objective overlays.
- **Exit Criteria:** Every infantry & parkour mode playable with full capture bars, forward spawns, overtime, and map rotation.

### Phase 4 — Killstreaks, Call-Ins & Server Browser
- Implement server-authoritative **Scorestreak/Killstreak tracker** and PVP call-ins: Recon Drone, Procurement Pod, AA/Area Sentry, Airstrike, Warthog, Door Gunner, Attack Chopper, Orbital Lance, AC-130, Black Sun, and Tactical Nuke (with sky-cap rules and counterplay HP/locks).
- Build **Server Browser UI** (`src/ui/screens/pvpBrowser.ts`), optional `/servers` heartbeat endpoint in `tools/turn-worker/worker.js`, admin chat commands (`/map`, `/mode`, `/bots`, `/kick`, `/instagib`), and **8-player P2P Quick-Host** fallback.
- **Exit Criteria:** Full streak escalation up to Nuke match-win + live server browser listing running servers.

### Phase 5 — Large-Scale Combined Arms (Vehicles, Mechs & 24–32p Conquest)
- Upgrade `src/net/world/driveables.ts` and `src/frame/puppet.ts` for PVP: server-authoritative vehicle pads, team-locked multi-crew boarding, enemy damage/weakspots, missile lock-on (`MissileTarget`), and `Gaff` / close-range **hijacking**.
- Wire personal **Distraint Frame** loadouts into PVP Frame Drops & Mech Bays.
- Implement **Lattice Conquest** (Facility-linked vehicle/air/mech unlocks + ticket bleed).
- Author the 2 massive combined-arms maps:
  1. `faultline` (**Salt Fault** — 650×450 m Halo/Planetside canyon with infantry tunnels)
  2. `frontline` (**Iron Front** — 900×700 m 7-facility lattice warfront with runways & infantry bastions)
- Adapt `badlands`, `endless_war`, `holdfast`, and `dogfight` for PVP.
- Run **32-player stress test** (bandwidth, server CPU tick time <10 ms, client 60 FPS GPU/draw-call audit).
- **Exit Criteria:** Stable 24–32 player combined-arms Conquest & Big Team CTF with tanks, jets, choppers, and Distraint Frames clashing smoothly.

---

## 12. Decisions Log

### Locked In (Owner Confirmed)
- **Starter weapon mods:** Unlimited / unrestricted mods on your chosen Rifle, Shotgun, and Pistol (only physical same-slot exclusions in `src/weapons/mods.ts` apply).
- **Slow-mo in PVP:** Completely disabled — Focus brain chip, SLOWMO perk, Time Warp capsule, hit-stop, Judge fan slow-mo, and death beat are all off in PVP.
- **Flail LMG:** Placed in the **Rifle** loadout slot (`smg`, `gimlet`, `harrow`, `shear`, `bodkin`, `flail`), not a map pickup.

### Defaults Ready to Go (Can Adjust Anytime)
- **Health / TTK:** 150 HP + map armor pickups (~0.55 s rifle TTK, 1-shot sniper/power pickups).
- **Streaks:** Scorestreaks by default (kills + captures + vehicle kills), with Pure Killstreaks as a server toggle.
- **Server Hosting:** Node 22 dedicated server (`server/`) with `--tunnel` one-command home hosting, `Dockerfile` + `fly.toml` for cheap 24/7 hosting, `?server=` Direct Connect, optional `/servers` list in `tools/turn-worker/worker.js`, and 8-player P2P Quick-Host fallback.
