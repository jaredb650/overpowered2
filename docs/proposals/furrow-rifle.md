# The Furrow: an old service rifle with a bayonet (spec and build plan)

Status: plan, 2026-12-04. Nothing is built. Written against `origin/dev` at `8202badf`. Branch `bolt-rifle`.

**In short.** A second bolt-action rifle on key 4, after the Awl: wood and blued steel, iron sights, five rounds loaded from the
top. It hits harder and slower than the Awl and kills with a body shot where the Awl wants the head. Four mods from the owner
(bayonet, cut-down, long barrel, scope) and the usual three kinds of rounds. The bayonet takes over the melee key on this gun:
tap F stabs, hold F winds up a charge, let go and the player lunges and runs a man through. Executions, when they merge, take
the hold whenever their prompt is showing; one function in `Weapons.ts` decides it (section 4). Four build pieces, three
builders, every piece checked by someone who did not build it (section 8).

Contents: 1 owner's decisions · 2 the gun · 3 the mods · 4 the bayonet · 5 co-op · 6 the model · 7 sounds · 8 team, order and
files · 9 fixed views · 10 finish lines · 11 do not · 12 briefs · 13 open questions.

## 1. The owner's decisions (fixed)

1. It arrives with iron sights. The scope is a mod: old style, long, low power.
2. Key 4 becomes Sabot, Awl, Furrow, Autocannon.
3. No concept art. Straight to the model.
4. The bayonet mod changes F on this gun: tap stabs (in place of the kick), hold and release charges. When the execution prompt
   is showing, a hold executes and the charge is ignored. It must work on `origin/dev` today.
5. Working name FURROW. The id in code is `furrow` and stays `furrow` if the owner renames it (as `buzzsaw` is the Trommel).
   The name shown to the player lives in two strings only: `WEAPONS.furrow.name` (`src/weapons/data.ts`) and its `name` in
   `src/ui/data.ts`. Catalogue lines and callouts say "the rifle", never the name.

## 2. The gun

### What it is beside the Awl

| | Awl (`src/weapons/data.ts`) | Furrow |
|---|---|---|
| Job | The head, from far off, through an 8x scope | The body, at any range, over iron sights |
| Damage, head | 180, x3 = 540 | **260**, x2 = 520 |
| A body shot kills | Trooper 70, Gunner 90, Riot 130, Burner 140 early on; not past the middle waves | The same four at every wave up to 10 (Burner is 247 there); a Warden (160) up to wave 8 |
| Bolt (refire) | 0.65 s, 92 a minute | **0.80 s**, 75 a minute |
| Through things | 0.8 m, a plate stops it (`medium`) | **1.2 m** (three men in line), half gets past a plate (`heavy`) |
| Push on a body | 36 | **95**: a hit man goes down |
| Magazine, reserve | 5, box magazine, 50 / 100 | 5, loaded from the top, **40 / 80** |
| Reload | 1.65 s empty, 1.19 s with a round left | **1.9 s for five from a strip when empty; single rounds when not** (below) |
| Draw | 0.22 s | **0.30 s** |
| Aim | Scope, 8x, full screen | Irons: zoom 0.30, 0.24 s to the eye |
| Kick, shake, FOV punch | 0.014, 0.014, 1.1 | 0.024, 0.022, 1.9 |

Health is `src/enemies/data.ts`; the wave scale is `waveScale` there (x1.77 at wave 10). **Bullets have no spread** (game rule):
no `spread`, no falloff on the plain gun.

Why this way: the Awl already owns "light, quick, scoped, headshots". Making the Furrow the heavy one gives a reason to hold both:
it drops a man with one round anywhere, shoves him over, and goes through him into the next, but every miss costs 0.8 s and
five rounds go quickly.

### The row (builder copies these; all in `src/weapons/data.ts`)

```ts
furrow: {
  ...BASE, id: 'furrow', name: 'FURROW', slot: 4, base: 'sabot', mode: 'semi',
  magSize: 5, reserve: 40, maxReserve: 80, reloadTime: 1.9, drawTime: 0.30,
  interval: 0.8, damage: 260, severMult: 2.6, force: 95, headshotMult: 2, armour: 'heavy',
  penetration: 1.2, muzzle: 'rifle', tracer: 'scout', casing: 'rifle',
  ads: { zoom: 0.3, time: 0.24 },
  sounds: [{ id: 'furrow_shot', pitchJitter: 0.02 }],
  cycleTime: 0.8, cycleEject: 1,
  cycleFoley: [[0.085, 'awl_bolt_open'], [0.255, ''], [0.44, 'awl_bolt_close']],
  // The strip, from empty: bolt open, strip seated, five thumbed down, bolt shut and the strip thrown clear.
  reloadFoley: [[0.05, 'awl_bolt_open'], [0.39, 'furrow_clip_seat'], [0.5, 'furrow_clip_strip'], [0.79, 'awl_bolt_close'], [0.8, 'furrow_clip_ping']],
  shellReload: {
    start: 0.4, perShell: 0.36, end: 0.4, emptyRack: 0.4, interrupt: 0.3, shellSound: 'reload_shell_in',
    rackCues: [[0.45, 'awl_bolt_close']],
    clipWhenEmpty: true, startCues: [[0.25, 'awl_bolt_open']], endCues: [[0.45, 'awl_bolt_close']],
  },
  drawSound: 'weapon_draw_heavy',
  recoil: 1.35, kick: 0.024, shake: 0.022, fovPunch: 1.9, impactScale: 1.5,
},
```

Its place in `WEAPON_ORDER` is right after `awl`, so key 4 steps Sabot, Awl, Furrow, Autocannon (`src/weapons/families.ts`
reads the order; `families.test.ts` line 17 is updated to match).

**The bolt** (seconds after the shot; the Awl's cues times 1.23): lift 0.085–0.20, pull 0.20–0.34 with the case out at 0.255,
push 0.47–0.62, lock 0.66–0.76, hand back on the wrist at 0.80. The model's `boltPose` runs on the same clock.

**Aiming and the bolt: as the code does it today, no change.** `docs/notes/weapons.md` says the Awl's scope comes back by
itself; that note is out of date. In the code (`Weapons.shouldHoldBolt`, `boltPending`, `beginDeferredCycle`) a bolt gun fired
while aimed **stays aimed with the bolt held**, so the shooter watches the hit, and the bolt runs when they stop aiming. It is
keyed on `cycleTime` plus `ads` or `scope`, so the Furrow gets it for free, irons or scope. Do not touch that code.

**The reload.** Two ways, picked by the game, never by the player:

- **Empty, with five or more in reserve: the strip.** 1.9 s for all five. The row's own `reloadTime` and `reloadFoley`.
- **Anything else: single rounds**, thumbed in one at a time through the open action: 0.4 s to open the bolt, 0.36 s a round,
  0.4 s to shut it. One round is 1.16 s, two 1.52, three 1.88, four 2.24. Firing cuts it short after the round in hand
  (`interrupt` 0.3 s), as the pump's shells do.

So topping up one or two rounds is quick, and shooting it dry earns the fast strip. Three small additions make this work, all
optional fields that leave the Billhook's and the Mattock's reloads exactly as they are:

- `shellReload.clipWhenEmpty`: in `Weapons.startReload` (`src/weapons/Weapons.ts`, line 1416), when it is set, the magazine is
  empty and the reserve holds a full magazine, the shell-by-shell branch is skipped and the plain timed reload runs.
- `shellReload.startCues` and `endCues` (fractions of `start` and `end`): `shellReloadPlan` (`data.ts`) adds them to the cues,
  because today a shell-by-shell reload has no sound for opening the action and none for shutting it unless it began empty.
  `endCues` play only when the reload did not begin empty; `rackCues` already cover the one that did.
  `src/weapons/watch.ts` uses the same plan, so other players hear the same.

### Where it is sold

- Procurement (`WEAPON_CATALOGUE`, `src/contracts/shop/data.ts`): **1,100 credits, wave 3** (Awl: 950, wave 2). In Endless
  Humans `lockWave` makes that the break after wave 2. Line: *"A service rifle from a war the Council no longer holds the
  paperwork for. Five rounds, a bolt and a wooden stock. Reissued on the grounds that it was already paid for."*
- Its own weapon cache: `furrow` appended at the very end of `CACHE_ORDER` (`src/progression/data.ts`), so no cache before it moves.
- Outpost Defense (`WEAPON_PRICES`, `src/contracts/defense/data.ts`): 1,100, `primary`, `basic` ammo, 120 a box.
- Not in PvP in this build: no loadout row, no pickup row. Only what `tsc` and the wire tables force (`WIRE_WEAPONS` and the
  packed `WORDS`, both append-only).

## 3. The mods

Same-slot mods exclude each other. Every lock is 18 or under, so in Endless Humans all are on sale by the break after wave 9
(`lockWave` = `min(9, ceil(wave / 2))`). Nothing is sold before the rifle (wave 3).

| Id | Name | Slot | Price | Wave (Endless Humans) | What it does |
|---|---|---|---:|---|---|
| `furrowBayonet` | Bayonet | `muzzle` | 600 | 3 (2) | F becomes the bayonet (section 4). Nothing in the row changes |
| `furrowScope` | Trench scope | `sight` | 650 | 4 (2) | 3x, aimed through the tube: `ads` zoom 0.59, 0.30 s. The irons stay on the gun |
| `furrowSawn` | Cut-down | `barrel` | 700 | 5 (3) | Draw 0.30 → 0.18 s, aim 0.24 → 0.17 s. Damage holds to 18 m then falls to half at 45 m. Penetration 1.2 → 0.6 m. Kick x1.6, shake x1.7, FOV punch x1.8, the short-barrel flash (`carbineShort`). **Shuts the `muzzle` slot** (`excludes`): no lug, so no bayonet |
| `furrowLong` | Long barrel | `barrel` | 950 | 6 (3) | Damage x1.15 (299; with any rounds). Penetration +0.4 m (`AWL_BARREL`). The fast round's wake (`scoutLong`). Draw and aim +0.04 s. The bayonet sits 16 cm further out: +0.16 m reach on stab and charge |
| `furrowAp` | AP rounds | `ammo` | 450 | 3 (2) | The shared `rounds()` helper: 208 damage, 1.6 m, 75% through a plate |
| `furrowHp` | HP rounds | `ammo` | 450 | 3 (2) | 390 damage, stays in the first body, any plate stops it |
| `furrowPlusP` | +P rounds | `ammo` | 400 | 3 (2) | 312 damage, ball rules |

Catalogue lines (`MOD_CATALOGUE`), in the house voice:

- Bayonet: *"Forty centimetres of steel for the end of the rifle. Converts a shortage of ammunition into a personal visit. Tap
  the melee key to stab. Hold it and let go to deliver the visit at a run."* (shop lines are fixed text, so it names the key's
  job, not a letter that a rebind would make wrong)
- Trench scope: *"A long tube, two lenses and a post. Three-power. Mounted to one side so the rifle still loads from the top,
  as its designers, now deceased, intended."*
- Cut-down: *"The same rifle with most of it removed by hand. Quicker out, quicker up, louder about it, and shorter of breath
  past eighteen metres. The offcuts have been reclassified as kindling."*
- Long barrel: *"More barrel than the stock was built for. The round leaves faster and keeps its appointments further down the queue."*
- AP: *"Hardened cores. Less for the man, more for whatever he is standing behind."*
- HP: *"Soft noses. Everything stays with the first recipient."*
- +P: *"The same cartridge, overfilled. The rifle is older than the regulation against this."*

**Rounds: yes.** They cost three rows through the existing `rounds()` helper (`furrow` joins `AMMO_GUNS`), need no model work
and use the shared coloured tracers. **Suppressor: no.** The muzzle belongs to the bayonet, the Awl is already the quiet bolt
gun, and a can on this rifle breaks the trench picture. **Weapon light and laser: no** (it has no rail; `LIGHT_GUNS` and
`LAM_GUNS` stay as they are). **Greased bolt: no** (the Awl's).

Legal fits: bayonet with the plain or long barrel; scope with anything; one kind of round; cut-down never with the bayonet.
`modsClash` already handles all of it from `slot` and `excludes`.

## 4. The bayonet

### What the kick does today, and where the bayonet branches off

`F` is read in one line of `Weapons.frame` (`src/weapons/Weapons.ts`, line 1202):
`if (c.input.pressed('melee') && this.kicker.canStart && !this.sword.committed) { this.startKick(); return; }`.
`startKick` (line 3730) clears what the gun was doing (`flushBoltPending`, `cancelReload`, `clearScope`, the charge) and calls
`Kick.start` (`src/weapons/melee/Kick.ts`), which picks a move from how the player is moving: head stomp on a man on the floor,
wall kick, slide tackle, dive kick or tornado kick in the air, roundhouse, back kick, or the plain forward kick (35 damage,
190 push, breaks shields, punts live grenades). While a kick runs, `frame` does nothing else.

The bayonet branches at that one line and nowhere else. **`Kick.ts` is not edited.** On every other gun, and on the Furrow
without the mod, F is exactly today's kick.

### The one hook, and the executions contract

`Weapons.ts` gets two small functions. Whichever of the two jobs (bayonet, executions) lands second keeps this shape.

```ts
/** The ONE place F is decided. Order: executions, bayonet, kick. */
private meleePress(): void {
  // 1. EXECUTIONS (branch exec-a-core, not merged): a target in focus owns this press.
  //    if (this.meleeHold?.offer()) { <start the 0.45 s execution hold>; return; }
  // 2. The bayonet, when the gun in hand has it fitted.
  if (this.bayonet.fitted) { this.bayonet.press(); return; }
  // 3. Everything else: today's kick.
  this.startKick();
}
/** What a tap does, for any code that has decided "this was a tap": the stab with the bayonet fitted, else the kick. */
quickMelee(): void {
  if (this.bayonet.fitted) this.bayonet.stabNow(); else this.startKick();
}
```

The rules, for both jobs:

1. **Order is executions, bayonet, kick.** `offer()` is read once, on the press. Who owns that press owns it until release.
2. **Executions own the press** (their prompt is showing): tap under 0.20 s calls **`quickMelee()`**, never `startKick()`
   directly, so with the bayonet on, a tap beside a kneeling man is a stab. A hold to 0.45 s executes. The bayonet shows no
   wind-up, no ring, and never charges.
3. **The bayonet owns the press** (no prompt at the press): a man coming into execution reach during the hold does not take
   it. The prompt may appear; letting go still lunges. (Decided here for simplicity: say if you want the hold to hand over.)
4. `bayonet.cancel()` is called wherever the player is parked or the gun leaves the hand: an execution's `begin()`, a weapon
   switch, the holster, a seat, death. It ends a hold with no stab.
5. Co-op: `offer()` is always false there (executions spec, section 9), so in co-op the bayonet always has F on this gun.
6. Only one hold runs at a time, so `hud.hold` (the ring) never shows two.

If the bayonet lands first (expected): it adds both functions with step 1 as the comment above; executions stage A replaces
the comment with its gate and uses `quickMelee()` in its tap branch. If executions land first: their gate sits inline at line
1202 with `startKick()` in the tap branch; the bayonet builder moves it into `meleePress()` unchanged and swaps that one
`startKick()` for `quickMelee()`. **The main agent adds one line to stage A's brief in `executions-build.md` pointing here.**

### The numbers (`src/weapons/bayonetData.ts`, pure constants, read by the model and the logic)

```ts
export const BAYONET = {
  /** Seconds of F held at which the charge is armed. Let go sooner and it is a stab. */
  armAt: 0.35,
  /** The ring fills from here to armAt, so a tap never flashes it. */
  ringFrom: 0.12,
  stab:  { seconds: 0.34, impactAt: 0.06, liveEnd: 0.14, cooldown: 0.08, reach: 2.1, cone: 0.30, width: 0.25,
           damage: 150, force: 120, hitStop: 0.05, killStop: 0.08, shake: 0.30 },
  /** A tap on a man on the floor: the stomp's kill, done with the blade. */
  floor: { seconds: 0.42, impactAt: 0.14, damage: 1000, force: 150 },
  lunge: { speed: 24, lockSpeed: 28, seconds: 0.22, lockRange: 7, lockCone: 0.9, stop: 1.2, keep: 12.5,
           reach: 2.3, cone: 0.35, width: 0.30, damage: 600, force: 300, liveAfter: 0.06,
           hitRecover: 0.20, missRecover: 0.30, hitStop: 0.09, shake: 0.5, fov: 7 },
  carry: { seconds: 0.35, ahead: 0.55, throwSpeed: 6, pinWall: 1.2 },
  /** Extra reach of both with the long barrel fitted. */
  longReach: 0.16,
} as const;
```

### Tap: the stab

- The press starts a hold and the rifle starts to draw back at once. **Let go before 0.35 s and it stabs on the release**:
  the blade lands 0.06 s later. A normal tap is about 0.1 s, so the blow lands about 0.16 s after the press (the kick lands at
  0.04 s). That delay is the price of one key doing two things; the draw-back hides it as the stab's own wind-up.
- One man: the nearest in a narrow cone (0.30 rad) within 2.1 m of the eye to his front, in sight. 150 damage, 120 push, type
  `slash`, no limb taken (`severMult` 0), a head hit is a body hit. 0.34 s long with 0.08 s before the next: about two a second.
- 150 kills a Trooper, Gunner, Riot or Burner at their base health. A plate takes it as a heavy round does (half through, the
  plate worn): that is the damage model's own rule for 150 damage, nothing new. A riot shield blocks it.
- A man on the floor (the stomp's own target test, `Kick.findStompTarget` rules copied, not called): the tap is a **downward
  stab** with the stomp's numbers (1,000, kills any man who is not a boss).
- A live grenade in punt reach is still batted away (`combat.batGrenade`, as the kick does): losing that would get players killed.
- Miss into a wall inside reach: sparks, `sword_hit2`, a slash decal. Nothing else.
- Works standing, sliding, in the air and on a wall run: it is always the stab. This gun has no dive kick, wall kick or slide
  tackle while the bayonet is on (open question 1).

### Hold: the charge

- **Wind-up.** Hold F. Over 0.35 s the rifle comes back 9 cm and levels at the hip, the ring fills (`hud.hold`), and at 0.35 s
  a click (`fire_select`) and a 3-degree widening of the view say it is armed. Keep holding as long as you like: you run at
  full speed with the blade levelled and can dash, jump, slide and wall run with it held. You cannot fire, aim or reload.
  The press does to the gun what `startKick` does today (pending bolt paid for, reload cancelled, scope and aim dropped).
- **Release: the lunge.** The player is thrown forward at 24 m/s for up to 0.22 s: about 5.3 m, further than a dash (26 m/s
  for 0.12 s, 3.1 m). If a man stands within 7 m of the eye inside a 26-degree cone and in sight, the lunge steers at him at
  28 m/s and ends 1.2 m from his front (the katana's `lock`, same shape). On the ground the direction is level; in the air it
  follows the look (down onto a man from a jump; no more than 15 degrees up). One air lunge per time off the ground, reset by
  landing or a wall run. The speed is written to the player's velocity every frame of the lunge, as the katana's pull is
  (`Melee.holdLunge`): one shove is eaten by ground friction within a metre, and `player.launch` would lift the player off
  the floor and end a slide. Afterwards the player keeps run speed (12.5 m/s), so it flows into a run.
- **The blow.** Live for the whole lunge and 0.06 s after: the first body the blade meets (2.3 m reach, narrow cone) takes
  **600**, 300 push, type `slash`, through plates and a carried shield (`pierces`). The lunge ends there. One target a charge.
- **A dash or a jump pressed during the lunge ends it** (the dash wins, the jump keeps run speed). Starting a slide keeps it.

### "Runs a man through"

For a man-sized enemy the blow kills (not a boss, a Brute, a machine or anything in a vehicle):

1. Hit-stop 0.09 s (single player only: hit-stop does nothing in co-op), shake 0.5, the view punched out 7 degrees and back,
   blood out of his chest and a jet out of his back along the blade, the callout `RUN THROUGH`.
2. **He is carried on the blade** for the rest of the lunge, up to 0.35 s: his body held 0.55 m ahead of the muzzle by its
   chest (`gore.carry`, the Bellows' call, on the corpse the kill made; found as the Gaff finds its skewered bodies,
   `harpoon.ts captureCorpse`, with a retry for a few frames).
3. Then one of two endings. **A wall within 1.2 m ahead: he is pinned to it** (`gore.pin`, the Stakegun's call) and the callout
   is `PINNED`. **Otherwise he is thrown off the blade**, forward and down at 6 m/s (`gore.fling`), as the rifle is wrenched back.
4. The blade and gloves take blood by the existing rules (`src/weapons/viewmodels/blood.ts`: more toward the blade's point).

A survivor (Brute, boss, machine): he takes the 600, the lunge stops dead on him, sparks on a machine, the player keeps no
speed, and the rifle is pulled back over 0.20 s. Bosses take 600 as 600: `bossHit` only changes instakills.

**A miss.** The lunge runs its 5.3 m and ends with 0.30 s in which F and the trigger do nothing. Into a wall: sparks, the
clang, a slash decal, the same 0.30 s. That lockout is the charge's cost. There is no cooldown beyond it: the 0.35 s wind-up
is the gate.

**Damage multipliers** as the kicks use them: `extraDamage(modifiers.damage, modifiers.meleeDamage)`.

**What ends a hold with nothing:** a weapon switch, the holster, a grenade, a stim, a call-in, a seat, death, an execution.

**What the bayonet's blow is to the rest of the game.** Source `furrow`, type `slash` (the Bellows' precedent: the gun's id
with a type that is not a bullet). Each stab and each lunge emits `weapon:fired` with a `FireNote` of kind `swing`, as a sword
swing does. The builder checks every listener of `weapon:fired` that treats the event as a gunshot (`outpost/index.ts onFired`,
the chatter's `notice`, `witness` and `quiet`, `commander/index.ts`, `progression/hardware.ts`, `streaksV2.ts`,
`ui/runreport.ts`): **a stab is not a shot** and must not wake a camp or count as one.

### What it shows in first person

Driven through the rig's existing calls, so `rig.ts` needs no change: `viewmodel.setCharge(0..1)` is the wind-up,
`viewmodel.swing('stab', 0.34)` the stab, `swing('heavy', seconds)` the lunge and its pull-back, `swing('cleave', 0.42)` the
downward stab. The Furrow's clip reads `anim.charge`, `anim.swing` and `anim.swingP` and moves the rifle **along its length
and in pitch only**: no roll, no twist (`gunR.y` and `gunR.z` stay 0, checked by a test, as the autocannon's is).

## 5. Co-op

Host-authoritative, as everything (`src/net/authority.ts`). Nothing new on the wire.

- **`REMOTE_FX.furrow`**: `{ kind: 'rounds', sees: 'the round and its wake, through bodies and cover; a bayonet stab or charge
  as a swing on their body with its sound, and the charge\'s dash streaks' }`.
- **`REMOTE_MODS`**: `furrowBayonet` `{ look: 'blade', sees: 'their stab and their charge: the swing on their body, its sound,
  the dash streaks' }`; `furrowScope` `none` (a sight); `furrowSawn` `{ look: 'report', sees: 'the short barrel\'s bigger flash
  and louder report' }`; `furrowLong` `{ look: 'round', sees: 'the fast round\'s wake' }`; the three rounds `{ look: 'round',
  sees: AP }`.
- **The stab and the charge on other screens.** The `weapon:fired` with kind `swing` goes out as the existing `fire` event
  (`k: 'swing'`, with `snd` and `p`); the watcher's `swing()` plays the swing on the friend's body and its sound from them
  (`heavy: true` for the lunge). The lunge also sends the katana dash's two `mfx` rows through a `MeleeShow`
  (`src/weapons/melee/show.ts`): the streaks and the `blade_dash` sound. The dash itself is the friend's pose, 20 times a
  second. **No new `FireNote` kind and no new `Watcher` branch are needed.**
- **A guest's hit** is an ordinary `hit` claim: source `furrow`, type `slash`. The host classes it as that gun's
  (`claimClass` → `gun`): it needs a shot (the swing's `weapon:fired` is one), the cap is the gun's round times 64 (far over
  600), and the sight test is skipped inside 6 m. The claim carries `pierces` and `armorPiercing` (`claims.ts claimedDamage`
  keeps both), so a guest's charge goes through a plate on the host as it does alone. The lunge moves the player no faster
  than a dash, which the claim's position allowance already covers.
- **The kill** reaches every screen by the host's `kill`. **Carrying and pinning are the lunger's own screen only**, like the
  Gaff's skewered bodies: bodies on the floor are each screen's own. On other screens the man is thrown back by the hit.
  On a guest the corpse arrives a moment after the blow, so the carry waits for it (the retry above) and is skipped if it
  does not come in 0.25 s.
- **Known limits, to write in the note:** the wind-up pose is not shown on the friend's body; the bayonet is not on the
  third-person rifle prop (`net/remote.ts propFor`: add `furrow` to the long-rifle group).
- **Reload on other screens**: the existing `reload` event; the watcher reads the same `shellReloadPlan`, so the strip and the
  single rounds are heard as the shooter hears them.
- **Proof**: cases in `tools/scripts/coop-fx-matrix.mjs`: `furrow` (a shot), `furrow-long` (`furrowLong`: the long wake),
  `furrow-reload-strip` (magazine 0) and `furrow-reload-rounds` (magazine 3), `furrow-stab` and `furrow-charge`
  (`furrowBayonet`: at least one swing, its sound, and for the charge at least one streak row, on both watchers, host firing
  and guest firing). Then `node tools/scripts/coop-all.mjs --only furrow`.

## 6. The model

**Never name a real gun** in code comments, notes, briefs or commit messages. Describe parts.

**The look.** A long infantry rifle of the world-war era, well used. A one-piece walnut stock from the butt to a steel nose cap
near the muzzle, a walnut upper handguard over the barrel, two steel bands, a slim straight-ish wrist with a slight swell, a
steel butt plate. A blued receiver, open on top, with a clip guide; a bright steel bolt with a turned-down handle and a round
knob; the magazine hidden in the stock behind a flush steel floor plate; a steel trigger guard. A tall leaf rear sight on the
barrel ahead of the receiver; a post front sight under a round hood; sling swivels under the lower band and the butt; a lug
under the nose cap for the bayonet.

**Colour: warm walnut, on purpose.** `docs/DESIGN.md` section 3 keeps warm colour for what the player does, and the gun is the
player's. The game already has walnut on player guns (`F.walnut` in `kit/finishes.ts`: the autocannon's grips, the Mattock's
stock). Three finishes: walnut (`F.walnut`, darker `F.walnutDark` in the grooves and under the bands), blued steel (`F.blued`)
for receiver, barrel, bands and guard, bright brushed steel (`F.steel`) for the bolt and the wear on the butt plate. Brass
(`F.brass`) only as the cartridges on the strip and one drum on the scope. **No glow anywhere on this gun.**

**Frame.** Origin at the top of the wrist where the right hand closes, −Z forward, metres, as `models/awl.ts`. Bore line
`BORE = 0.042` above the origin.

### Sizes and placement (start values; the finish line holds lengths to ±10 mm)

| Part | Where and how big |
|---|---|
| Overall | Butt plate at z +0.330, muzzle at z −0.780: **1,110 mm** |
| Barrel | Ø 17 mm at the muzzle, stepped up to 28 mm at the chamber; chamber starts z −0.18. Bare for the last 120 mm |
| Stock, fore part | To the nose cap at z −0.660; 38 mm wide; a long shallow finger groove each side, z −0.33 to −0.18 |
| Upper handguard | Walnut, z −0.26 to −0.56, held by the two bands |
| Bands | Lower at z −0.42 (swivel under it). Nose cap z −0.645 to −0.660, the bayonet lug under it, z −0.66 to −0.70 |
| Front sight | Post under a round hood at z −0.755; post tip at y BORE + 0.022 |
| Rear sight | Leaf, folded down, at z −0.235; notch at y BORE + 0.021; a slider and range marks as plain cut lines, no numerals |
| Receiver | z −0.19 to +0.03, 30 mm wide, open top; clip guide (a slotted bridge) at z −0.02 to +0.01 |
| Bolt (part `bolt`) | Body Ø 18 mm. Handle root on the right at z +0.005, turned down, knob Ø 22 mm at about [0.046, BORE − 0.022, 0.012]. Lifts 1.05 rad, runs back 108 mm. Cocking piece at the rear |
| Floor plate, guard | Plate flush under the stock z −0.11 to −0.04. Steel trigger guard z −0.045 to +0.02. Part `trigger` |
| Wrist | 44 mm tall, 36 mm wide where the hand closes |
| Butt | 125 mm tall and 42 mm thick at the plate; steel plate 3 mm with a worn edge; swivel under it at z +0.24 |
| Rounds, strip | Part `strip` (a steel strip with five brass cartridges, 62 mm tall as loaded) and part `rounds` (the five as they go down). Hidden except in the reload. Part `round` for a single cartridge in the fingers |

### Mods on the gun (each a part hidden until fitted; the shop's studio shows the same parts through `dressModel`)

| Mod | Parts | Sizes |
|---|---|---|
| `furrowBayonet` | `bayonet` | A ring Ø 16 mm round the barrel at z −0.765, a slotted pommel on the lug, a grip 110 mm long under the barrel (walnut scales, steel pommel), a crossguard at z −0.765, a blade from z −0.775 to **−1.175 (400 mm)**, 24 mm tall, 5 mm thick, one edge, a fuller, a clipped point, lying under the bore at y BORE − 0.028. Bright steel with a blued guard. Rifle and blade: 1,505 mm |
| `furrowLong` | `longBarrel`, hides `barrelTip` (the bare 120 mm and the front sight) | Barrel to z **−0.940** (+160 mm, 1,270 mm overall), its own hooded front sight at z −0.915, a steel collar with a lug at z −0.80 to −0.84. `moves: { part: 'bayonet', z: -0.16 }`. Socket `muzzleLong` |
| `furrowSawn` | `sawn`, hides `barrelStd`, `foreStd`, `buttStd`, `frontSight` | Barrel sawn at z **−0.36**, fore-end sawn at z −0.33, handguard a stub, the butt cut off behind the wrist and the wrist rounded into a stub grip ending near z +0.11. **Rough sawn ends**: flat faces with saw lines, lighter raw wood (a fourth finish, pale, no varnish) and bright bare steel on the barrel's cut. Cloth tape on the stub grip (`F.fabricDark`). A filed bead at z −0.345 for a front sight. About **470 mm** overall. Socket `muzzleSawn`. Hand sockets `gripRSawn`, `gripLSawn` |
| `furrowScope` | `scope` (and `scopeFront`, hidden once aimed) | A steel plate on the receiver's **left** flank, z −0.17 to −0.01, two ring bases, a tube Ø 19 mm and 270 mm long from z −0.21 (a slight bell, Ø 24) to z +0.06 (eyepiece Ø 26, a short eyecup), axis 24 mm left of the bore and 52 mm above it. A knurled brass elevation drum on top. Blued tube. The strip (15 mm wide) clears the tube by 7 mm, and the bolt handle on the right is free. Reticle: a pointed post from below and a thin bar each side. Built on the pattern of `acog()` in `models/optics.ts`: it returns `{ part, inner, rear: null, eye, sight, relief }`, the eyepiece's clear radius is 17 mm (wider than a real one, as the ACOG's is, so the picture reads), and `eyepieceShade` darkens its rim |
| Rounds | none | Coloured tracers only |

### Aim

`sight` and `rear` on the `ViewDef` put the front post in the rear notch on the eye line (`docs/notes/viewmodels.md`, "Aim
down sights"). Start values: plain `sight [0, BORE + 0.022, -0.755]`, `rear [0, BORE + 0.021, -0.235]`, `relief 0.90`; long
barrel `sight z -0.915`, `relief 1.06`; cut-down `sight z -0.345`, `relief 0.50`; the scope's own `sight` at its reticle, 24 mm
left, so the rifle shifts right as the eye goes to the tube. The rear notch sits far from the eye, as on rifles of that time:
a small notch and a hooded post is the right picture.

### Hands

- Right: `model.hand('gripR', …)` round the wrist, index finger to the trigger (`pullTrigger` from `models/common.ts`).
- Left: `model.support('gripL', …)` under the fore-end at about z −0.30, where the finger grooves are.
- `boltHold` on the knob (rides part `bolt`), `stripHold` on the strip's top, `roundHold` on a single round, `pouchL` as the
  Awl's clip uses it.
- **One hand is on the rifle in every frame of every clip.**

### What moves

All on the clocks of section 2 and `BAYONET`. **No roll, no twist of the rifle in any clip.** The bolt turning on its own axis
is the bolt's part, and is fine.

- **Bolt cycle (0.80 s).** Right hand to the knob, lift 1.05 rad, back 108 mm, the case out, forward, down, hand back. The
  rifle dips a little and comes back (position and pitch only).
- **Strip reload (1.9 s; fractions of it).** 0–0.16 the right hand opens the bolt and is back on the wrist by 0.18. 0.20–0.36
  the left hand goes to the pouch and brings the strip; the rifle is lowered and pitched so the open action shows. 0.39 the
  strip seats in the guide. 0.44–0.60 the thumb pushes the five rounds down (`rounds` sinks 50 mm, the strip stays). 0.60–0.70
  the left hand is back on the fore-end. 0.72–0.86 the right hand shoves the bolt forward and down; at 0.80 the empty strip is
  knocked out and spins away up and right (the part animated 12 cm and hidden by 0.9). 0.86–1.0 the hand is back on the wrist.
- **Single rounds.** Bolt open over the first 0.4 s; each 0.36 s the left hand brings one cartridge and presses it in, its
  sound at 0.72 of the step; bolt shut over the last 0.4 s. Read `anim.reloadShells`, `reloadStart`, `reloadStep` as the
  Mattock's clip does.
- **Bayonet.** Wind-up (`anim.charge`): back 9 cm, down 3 cm, levelled. Stab (`'stab'`): forward 22 cm by 0.18 of the move,
  held to 0.4, back by 1.0. Lunge (`'heavy'`): forward 30 cm and up 2 cm in the first 0.08 s, held, then wrenched back 12 cm
  and to rest. Downward stab (`'cleave'`): pitched down 0.5 rad and driven 20 cm along its length. With no bayonet fitted the
  clip ignores all four.
- **Draw (0.30 s).** Up from below, position and pitch.

### Budget

At most 60,000 triangles for everything built and 20 draw calls; at most 30,000 drawn as issued (the Awl: 66,680 built).

### The shop studio

`src/ui/backdrop/gunstage.ts` shows the same model through `dressModel` (`viewmodels/rest.ts`), so every mod's part shows
there with no extra work. The strip, the loose rounds and the single round are hidden at rest. With `furrowSawn` the studio
frames the short gun (it fits by visible size already).

## 7. Sounds

Reused as they are: `awl_bolt_open`, `awl_bolt_close` (bolt), `reload_shell_in` (a single round), `weapon_draw_heavy`,
`katana_stab` (the stab and the lunge through the air), `knife_flesh` and `stake_hit_flesh` (blade into a man), `impact_armor`
(a plate), `sword_hit2` (a wall), `blade_dash` (the lunge), `fire_select` (armed), `kick_hit` (a batted grenade).

New ids, each a stand-in built from catalog samples with `stack()` in `src/audio/catalog.ts` until the owner supplies
recordings (open question 4): `furrow_shot` (from `awl_shot`, pitched down to about 0.85 and a little louder: a deeper, older
crack), `furrow_clip_seat` (from `awl_mag_in`, pitched up), `furrow_clip_strip` (from `reload_shell_in`, three quick ones),
`furrow_clip_ping` (from `metal_clang`, short and high). Listed in `docs/notes/audio.md`; `src/audio/audio.test.ts` run.
Sound effects ship mono and small, never stereo.

## 8. The team, the order, the files

A visual team (CLAUDE.md, "Team designs"). Four pieces. No file is ever held by two agents at once.

| Piece | What | Builder | Starts when |
|---|---|---|---|
| **1 Rows** | Ids, the weapon row, the seven mod rows, every table that names a weapon or a mod, the reload additions, shop, lab, UI, the co-op tables and gun cases, the sound stand-ins, `bayonetData.ts`, a stand-in model so the game runs, tests, the weapons note | **Opus, medium** | Now |
| **2 Model** | The rifle, its mods' parts, every clip of section 6, the studio, the picture scripts, the viewmodels note | **Neon, `thinking_level: high`** (hero work), one agent from first shape to polish | Piece 1 passed its code check |
| **3 Bayonet** | `bayonet.ts`, the hook in `Weapons.ts`, the blow, the lunge, the carry and pin, the co-op cases, its probe scripts, the notes | **Opus, high** | Piece 1 passed. Runs beside piece 2 (no shared file) |
| **4 Join** | The main agent merges 2 and 3; the piece 3 builder films the stab and the charge on the real model and fixes the logic side only (one pass) | **Opus, high** (same agent as 3 if still alive, else a fresh one with the piece 3 brief) | 2 and 3 both passed |

Checkers: **ChatGPT Sol** (`gpt-6.2-sol`) checks the code of every piece and is the watchdog for the whole job. **The look is
judged by a Claude model that did not build it: Fable** (hero work; a fresh agent that gets only the checker brief) for piece
2's stills and sheets and piece 4's sheets. Sol never judges the look. The main agent looks last, then the owner plays it.

If Neon's three passes miss the look, the fallback is Fable as the builder of piece 2. That needs the owner's OK at that
point; it is not assumed here.

**Branches.** Everything is cut from the plan branch `bolt-rifle` (= `origin/dev` plus this file; a local branch, never
pushed). Each agent works on branch `furrow-<piece>` (`rows`, `model`, `bayonet`, `join`) in its own worktree, commits there,
and never pushes or merges. The main agent merges a piece into `bolt-rifle` when both its checks pass, and cuts the next
piece's branch from there. Nothing reaches `dev` without the owner. Claude and ChatGPT agents: worktrees
`/home/jared/jared/op2-wt/furrow-<piece>` (check `df` first). Neon: `delegate_task` with `isolation: "worktree"`, then
`git reset --hard bolt-rifle` inside it (Neon cannot reach folders outside its workspace; it reaches branches by name).

**Ports:** rows 5290, model 5291, bayonet 5292, join 5293, code checker 5294, look checker 5295.

### Files and who owns them

| Files | Owner |
|---|---|
| `src/core/gameplay.ts` (`WeaponId`, `ModId`), `src/weapons/data.ts` (row, `WEAPON_ORDER`, `shellReload` fields, `shellReloadPlan`), `src/weapons/mods.ts` (`MODS`, `MOD_ORDER`, `AMMO_GUNS`), `src/weapons/Weapons.ts` (**only** the `clipWhenEmpty` branch in `startReload`), `src/weapons/watch.ts` (`REMOTE_FX`, `REMOTE_MODS`), `src/weapons/bayonetData.ts` (new), `src/weapons/furrow.test.ts` (new), `src/weapons/families.test.ts` and any other test a new id breaks | 1 |
| `src/contracts/shop/data.ts`, `src/contracts/defense/data.ts`, `src/progression/data.ts` (`CACHE_ORDER`), `src/lab/` rows, `src/ui/data.ts`, `src/ui/icons.ts`, `src/ui/hud/crosshair.ts`, `src/gore/cavitation.ts` (`CAVITY.furrow` 1.9), `src/gore/wounds.ts` (`BITES.furrow`: entry 0.034, exit 0.085, limbExit 0.06, depth 0.15, ragged 0.9, breaks 1.1), `src/world/destructionMaterials.ts` (beside `awl`), `src/net/pvpWire.ts`, `src/net/world/pack.ts` (both append-only), `src/net/remote.ts` (`propFor`), `src/audio/catalog.ts` (the four stand-ins), `docs/notes/audio.md`, `docs/notes/weapons.md` ("The Furrow"), `tools/scripts/coop-fx-matrix.mjs` (the gun and reload cases) | 1 |
| `src/weapons/viewmodels/models/furrow.ts`: piece 1 makes it as a 15-line stand-in (`{ ...awlDef(kit), id: 'furrow', mods: {} }`) and adds the line in `models/index.ts`; **piece 2 owns `furrow.ts` from then on** | 1, then 2 |
| `src/weapons/viewmodels/models/furrow.test.ts` (new), `tools/scripts/furrow-vm.mjs`, `tools/scripts/furrow-sheets.mjs` (new), `docs/notes/viewmodels.md` ("The Furrow") | 2 |
| `src/weapons/bayonet.ts`, `src/weapons/bayonet.test.ts` (new), `src/weapons/Weapons.ts` (the bayonet field, `meleePress`, `quickMelee`, the branch in `frame`, `cancel` calls, the aim block), the `weapon:fired` listeners that need the "a stab is not a shot" guard, `tools/scripts/coop-fx-matrix.mjs` (the stab and charge cases), `tools/scripts/furrow-bayonet.mjs` (new), `docs/notes/weapons.md` (the bayonet part), `docs/notes/coop.md` (one paragraph) | 3 (after 1 is merged) |
| Nobody: `src/weapons/melee/Kick.ts`, `src/weapons/viewmodels/rig.ts`, `kit/`, `models/awl.ts`, anything of executions | |

A needed change outside your files: write `NEED: <file>: <what>` in the progress file and carry on. Do not make it.

## 9. The fixed views

Every builder and checker takes exactly these, with our tools, at **dpr 2, 1440x900**, into `tools/out/furrow/<piece>/`.
`P` is your port. The clock is frozen and the dice seeded, so the same command gives the same picture.

**Stills** (piece 2; one `tools/shot.mjs` run of `tools/scripts/furrow-vm.mjs`, written on the pattern of
`tools/scripts/mattock-vm.mjs`, on `/?sandbox=viewmodels&manual=1&engine=1&weapon=furrow`; it writes each still and lays them
all on one contact sheet, `sheet-model.png`):

| # | View | Mods |
|---|---|---|
| S1 | First person, hip | none |
| S2 | First person, aimed over the irons, a green cross at screen centre | none |
| S3 | Inspect, left side, whole rifle (`view=inspect&yaw=90`) | none |
| S4 | Inspect, right side (the bolt) | none |
| S5 | Inspect, from above, the receiver close: clip guide, bolt, rear sight | none |
| S6 | Inspect, three-quarter front: muzzle, hooded sight, nose cap, lug | none |
| S7 | Close on the right hand at the wrist and trigger, arms shown | none |
| S8 | Close on the left hand under the fore-end, arms shown | none |
| S9, S10 | First person hip; inspect left | `furrowBayonet` |
| S11, S12 | First person hip; inspect left | `furrowLong` + `furrowBayonet` |
| S13, S14, S15 | First person hip; aimed; inspect left, with both hands' close-ups in one frame | `furrowSawn` |
| S16, S17, S18 | First person hip; aimed through the tube; inspect left-rear (the mount and the clip guide's clearance) | `furrowScope` |
| S19 | Inspect left | `furrowSawn` + `furrowScope` |
| S20–S23 | The shop's studio turntable, side on | none; `furrowBayonet`; `furrowSawn`; `furrowLong` + `furrowScope` + `furrowBayonet` |

**Motion** (`tools/sheet.mjs`, each also with `--video <same name>.mp4 --frames 150 --every 16 --pick 12`, and `--slow 4` for
M1, M4 and M5; triggers in `tools/scripts/furrow-sheets.mjs`, picked by `FS_DO`):

| # | What | Trigger | By |
|---|---|---|---|
| M1 | Bolt cycle after a shot, first person | `rig.fire(1)` | 2 |
| M2 | Strip reload from empty | magazine 0, `rig.reload(1.9, { fromEmpty: true })` | 2 |
| M3 | Single rounds, three of them | magazine 2, `rig.reload(1.88, { shells: 3, … })` | 2 |
| M4 | Wind-up then stab | `setCharge` ramped over 0.1 s, then `swing('stab', 0.34)`, `furrowBayonet` on | 2 |
| M5 | Wind-up, hold, lunge thrust and pull-back | `setCharge` to 1 over 0.35 s, then `swing('heavy', 0.42)` | 2 |
| M6 | Draw | `rig.equip('furrow', 0.30)` | 2 |
| M7 | The real stab on a Trooper in the range (`/?map=range`), first person | `tools/scripts/furrow-bayonet.mjs`, `FB_DO=stab` | 3, again in 4 |
| M8 | The real charge: 6 m run-up, lunge, carry, throw-off | `FB_DO=charge` | 3, again in 4 |
| M9 | The charge with a wall 1 m behind him: the pin | `FB_DO=pin` | 3, again in 4 |
| M10 | The charge that misses, into open ground | `FB_DO=miss` | 3 |

Piece 1 has no pictures of its own beyond the co-op matrix's screenshot pairs. For the owner, M2, M5, M8 and M9 as videos go
in `tools/out/review/furrow/` and into the report; the folder is deleted once the owner gives a verdict.

## 10. Finish lines

### Piece 1, rows

1. `npx tsc --noEmit` clean. The whole suite passes (`npx vitest run --testTimeout=60000`).
2. `familyOfSlot(4)` is `['sabot', 'awl', 'furrow', 'autocannon']`.
3. `furrow.test.ts` holds every number of the row in section 2 and every mod effect in section 3 (AP 208, HP 390, +P 312,
   long 299 and 1.6 m, long + HP 448.5 and 0 m, cut-down falloff 18 / 45 / 0.5), and that `furrowSawn` and `furrowBayonet` clash.
4. `lockWave('outpost', wave)` is 9 or less for the rifle and all seven mods; no mod's lock is under the rifle's.
5. Reload plans: empty with 5 or more in reserve is 1.9 s with the five strip cues; empty with 3 in reserve is single rounds;
   1, 2, 3 and 4 missing are 1.16, 1.52, 1.88 and 2.24 s, each with an open cue and a shut cue. **The Billhook's and the
   Mattock's plans are identical to before** (a test compares them for every shell count, empty and not).
6. The Awl's row, mods and tests are untouched (`git diff` shows no change to `awl` lines).
7. In the range (`/?map=range`) the rifle can be given, drawn with key 4 after the Awl, fired, cycled and reloaded both ways
   with the stand-in model, with no error in the console.
8. `coop-fx-matrix.mjs` cases `furrow`, `furrow-long`, `furrow-reload-strip`, `furrow-reload-rounds` pass, host firing and
   guest firing.
9. Shop rows show with their lines; lab rows give and fit all seven mods; `docs/notes/weapons.md` and `audio.md` updated.

### Piece 2, model

1. Lengths within ±10 mm of section 6: 1,110 plain, 1,270 long, 470 cut-down, blade 400. The test measures them from the
   model's bounding boxes.
2. Aimed (S2, S14, S17): the front post's tip, or the scope's post tip, within **3 px of screen centre (720, 450)**, the post
   inside the rear notch, nothing of the rifle or hands covering the centre.
3. Hands (S7, S8, S15): palm on the surface with a gap of 4 mm or less, no finger through wood or steel, the index finger on
   the trigger. In every frame of M1 to M6 at least one hand is on the rifle.
4. **No roll or twist:** a test steps every clip (cycle, both reloads, draw, wind-up, stab, lunge, downward stab) and checks
   `gunR.y` and `gunR.z` stay 0.
5. Clocks: the bolt's lift, pull, push and lock land within 16 ms of section 2's times; the strip seats at 0.39 and the bolt
   shuts at 0.79 of the reload; the stab's forward peak is at 0.06 s; `BAYONET` is imported, not copied.
6. Form (the quality bar): every large piece is a bevelled profile, not a box; chamfered edges; cut-outs where they belong
   (the open receiver top, the clip guide's slot, the sight hood, the fuller); three finishes that contrast; no glow; no logo,
   no maker's mark, no numerals.
7. Each mod reads at a glance in its hip still and its side still, and matches in the studio (S20–S23). The cut-down's sawn
   ends are flat, pale and rough. The scope clears the strip and the bolt in M1 and M2 run with `furrowScope` on.
8. Budget: 60,000 triangles built, 30,000 drawn as issued, 20 draws at most (the test counts).
9. `npx tsc --noEmit` clean, the whole suite passes, `docs/notes/viewmodels.md` has the section.

### Piece 3, bayonet

1. `bayonet.test.ts`: released at 0.10 s stabs; at 0.34 s stabs; at 0.35 s and at 2 s lunges; no bayonet fitted or another
   gun in hand: `startKick` is called on the press exactly as before (a spy), `Kick.ts` unchanged in `git diff`.
2. Stab: 150 to one man within 2.1 m, none at 2.4 m; +0.16 m with `furrowLong`. Floor stab kills a floored Trooper. A live
   grenade in reach is batted.
3. Lunge, measured in the range by the probe: free distance **5.0 to 5.6 m** on flat ground; at a man 6 m away it ends 1.0 to
   1.4 m from his front; the blow is 600; the player is at 11 to 14 m/s 0.1 s after it ends. One air lunge per airtime.
4. Run through: on a Trooper killed by the charge the body is within 0.8 m of the muzzle for at least 0.15 s (carried), then
   either pinned (wall within 1.2 m: the corpse's chest stays within 0.3 m of the wall for 2 s) or thrown 1.5 to 4 m on.
   A Brute and a boss take 600 and are not carried.
5. A miss locks F and the trigger for 0.30 s (±1 frame); a hit for 0.20 s.
6. Contract of section 4: `meleePress` and `quickMelee` exist with the order and the comment as written. A test with a fake
   `meleeHold` whose `offer()` is true shows the bayonet does not take that press, and `quickMelee()` stabs.
7. A stab and a lunge do not count as gunshots: a test that the Outpost's `onFired` alert, the run report's shot count and the
   others listed in section 4 are not moved by them.
8. Co-op: matrix cases `furrow-stab` and `furrow-charge` pass both ways. A two-page proof (`coop-kit.mjs`, loopback): a
   **guest's** charge kills a Trooper on the host and takes a plated Warden's health down by what it does alone (±5%).
   `node tools/scripts/coop-all.mjs --only furrow` green.
9. Single player unchanged elsewhere: `node tools/solo-parity.mjs` against `bolt-rifle` shows no scenario changed that does
   not hold the Furrow.
10. `npx tsc --noEmit` clean, the whole suite passes, notes updated. No allocation per frame in `bayonet.ts` (vectors reused).

### Piece 4, join

M7 to M9 on the real model: the blade's point is within 0.15 m of the struck man's chest at the blow; the hands stay on the
rifle; nothing rolls; the carried body does not pass through the camera. Whole suite and `coop-all --only furrow` again.

## 11. Do not

- **No spread** on this rifle, ever, and no spread used as a balance lever. Do not touch any shotgun's spread.
- **No real gun's name, maker, model number, marking or logo**, in the model, the code, the notes, a brief or a commit message.
- Do not edit `Kick.ts`. Do not change what F does on any other gun, or on the Furrow without the bayonet.
- Do not break or retune the Awl: its row, mods, model, sounds and tests stay as they are.
- Do not touch the bolt-hold code (`shouldHoldBolt`, `boltPending`, `beginDeferredCycle`).
- Do not touch anything of executions (branches `exec-a-core`, `executions-spec`, `src/enemies/outpost/executions/`).
- Do not change `rig.ts`, the kit, or another gun's model. No roll and no twist in any clip.
- No glow on this gun. No suppressor, light or laser for it.
- No slow motion. No hit-stop in co-op (it already does nothing there: keep it so).
- No new runtime dependency. No `performance.now()` or `setTimeout` in gameplay: `ctx.time` only (`playerDt` for the player
  and the gun). No allocation in a hot path.
- Never port 5173. Never the owner's Chrome. Never `git add -A`, `git add .`, `git commit -a`, `git stash`. Never push.
- Never commit anything under `public/audio/music/` but `manifest.json`. No voice generation. No key printed or logged.
- Do not say a thing is done when part of it is built.

## 12. Briefs

Each brief stands alone with this file. `<this file>` is `docs/proposals/furrow-rifle.md` on branch `bolt-rifle`.

### 12.0 Rules for every agent (each brief points here)

1. Read `CLAUDE.md` first, then `<this file>`: your piece in section 8, your finish line in section 10, section 11.
2. Node 22 in every shell: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`. `npm ci` once in your worktree.
3. Your own Vite on your own port, HMR off: `OP2_NO_HMR=1 npx vite --port <port> --strictPort`. **Never 5173.** Restart it
   after editing `src/` and before any picture (it serves stale code otherwise). Stop it when done: kill the listener on your
   port, never `pkill -f`. Kill only what you started.
4. Pictures with our tools only (`tools/shot.mjs`, `tools/sheet.mjs`, `tools/diff.mjs`), always `--port <yours>`, dpr 2,
   1440x900. Never your own browser. Take exactly the views of section 9 that are yours.
5. Progress file `tools/out/furrow/<piece>/PROGRESS.md`: plain running notes of what you are doing right now, written as you
   go. The main agent and the watchdog read it.
6. **At most 3 refine passes.** A pass: take your views, compare with your finish line, fix. After the third, stop, keep the
   best version and list what is still wrong.
7. **Stuck rule:** the same error 3 times, or 20 minutes on one thing with no progress: write `STUCK: <why>` in the progress
   file and finish with a report.
8. Touch only the files section 8 gives your piece. Anything else: `NEED: <file>: <what>` in the progress file, and carry on.
9. One test file while iterating; before you finish, `npx tsc --noEmit` and the whole suite. No test is known to fail.
10. Git: you are in your own worktree with its own index. `git add` your files **by name**, check that
    `git diff --cached --name-only` lists only your files, then `git commit`. Never `git add -A`, `git add .`,
    `git commit -a` or `git stash`. If you ever have to commit in the shared checkout, use CLAUDE.md's private-index steps.
    Message: one plain sentence of what changed and why, then `Co-Authored-By: <the model that did the work> <its noreply address>`.
    No push, no merge.
11. Final report: commit hash, what was built with numbers, each finish-line row as pass or fail with the measured number,
    test results, picture paths, anything not done or not checked.
12. Ignore time estimates in any doc.

### 12.1 Piece 1 builder, rows (Opus, medium)

> You are building piece 1 ("rows") of a new weapon for OVERPOWERED 2, a browser FPS in TypeScript. Worktree
> `/home/jared/jared/op2-wt/furrow-rows`, branch `furrow-rows` cut from `bolt-rifle` (`git worktree add -b furrow-rows
> /home/jared/jared/op2-wt/furrow-rows bolt-rifle`; check `df -h` first). Port 5290. Progress file
> `tools/out/furrow/rows/PROGRESS.md`.
>
> Read `CLAUDE.md`, then `docs/proposals/furrow-rifle.md`: sections 2, 3, 5, 7, the piece 1 rows of the file table in
> section 8, finish line "Piece 1" in section 10, section 11, and the rules in 12.0, which bind you.
>
> Build, in this order: (1) the ids in `src/core/gameplay.ts`; (2) the weapon row exactly as written in section 2, placed in
> `WEAPON_ORDER` right after `awl`; (3) the three optional `shellReload` fields, `shellReloadPlan`'s use of the two cue
> lists, and the one `clipWhenEmpty` branch in `Weapons.startReload`, with a test that the Billhook's and Mattock's plans do
> not change; (4) the seven mods in `mods.ts` with the numbers of section 3 (`furrowSawn` has `excludes: ['muzzle']`); (5)
> every table `tsc` then asks for, using the Tacker's commit as the checklist (`git show --stat 5286ef49`) and the values in
> section 8's file table; (6) shop rows with the catalogue lines of sections 2 and 3 word for word, the cache, Outpost Defense,
> lab rows, the UI rows, an icon in the house style, a hip crosshair; (7) the four sound stand-ins with `stack()` and their
> lines in `docs/notes/audio.md`; (8) `src/weapons/bayonetData.ts` exactly as in section 4; (9) the stand-in
> `models/furrow.ts` and its line in `models/index.ts`; (10) `src/weapons/furrow.test.ts`; (11) the four co-op matrix cases;
> (12) "The Furrow" in `docs/notes/weapons.md`.
>
> In `Weapons.ts` you change only `startReload`. You do not touch the melee line, `Kick.ts`, the Awl, or the bolt-hold code.
> Never name a real gun anywhere. Bullets have no spread. Stop after at most 3 refine passes; obey the stuck rule; commit as
> rule 10 says; do not push. Report as rule 11 says.

### 12.2 Piece 2 builder, model (Neon, `thinking_level: high`; `delegate_task` with `isolation: "worktree"`)

> You are building the first-person model and animations of a new rifle for OVERPOWERED 2, a browser FPS (TypeScript,
> three.js). You own one model from first shape to polish. You may start sub-agents only for the picture scripts; scale
> their effort to that.
>
> Setup, first thing: `git fetch origin && git checkout -B furrow-model bolt-rifle && git reset --hard bolt-rifle` (if the
> ref `bolt-rifle` is missing, write `STUCK: no bolt-rifle ref` and stop). Then Node 22
> (`export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 22`) and `npm ci`. Your Vite: `OP2_NO_HMR=1 npx vite --port 5291
> --strictPort`; restart it after every edit to `src/` before taking a picture. Never port 5173. Progress file
> `tools/out/furrow/model/PROGRESS.md`: write what you are doing as you go.
>
> Read `CLAUDE.md` (the "Model quality bar" above all), then `docs/proposals/furrow-rifle.md`: section 6 is your
> specification, section 9 your views, "Piece 2" in section 10 your finish line, section 11 and the rules in 12.0 bind you.
> Read `src/weapons/viewmodels/models/awl.ts` as the closest example of a bolt rifle in this kit, `models/mattock.ts` for a
> shell-by-shell reload clip and iron sights with barrel mods, `models/optics.ts` `acog()` for how a magnified sight is
> built, and `docs/notes/viewmodels.md` ("Adding a weapon", "Aim down sights", "Hand frames and contact").
>
> Your files, and no others: `src/weapons/viewmodels/models/furrow.ts` (replace the stand-in), `models/furrow.test.ts`,
> `tools/scripts/furrow-vm.mjs`, `tools/scripts/furrow-sheets.mjs`, and a section "The Furrow" in `docs/notes/viewmodels.md`.
> The mod ids, the weapon row and `src/weapons/bayonetData.ts` already exist: import them, do not edit them.
>
> The look, in plain words: a long infantry rifle of the world-war era. A one-piece walnut stock from a steel butt plate to
> a steel nose cap near the muzzle, a walnut upper handguard, two steel bands, a slim wrist. A blued receiver open on top
> with a clip guide; a bright bolt with a turned-down handle and a round knob; the magazine inside the stock behind a flush
> floor plate; a tall leaf rear sight ahead of the receiver; a post front sight under a round hood; sling swivels; a lug
> under the nose cap. **It must be our own rifle: copy no real gun, name none, and put no marking, logo or numeral on it.**
> Real, bevelled forms, never boxes. Walnut, blued steel, bright steel; no glow.
>
> Build the rifle, then the four mods' parts (bayonet, long barrel, cut-down with rough sawn ends, the side-mounted scope),
> then the clips: bolt cycle, strip reload, single rounds, draw, and the four bayonet poses driven by `anim.charge` and
> `anim.swing`. **No roll and no twist of the rifle in any clip: your test checks `gunR.y` and `gunR.z` stay 0.** One hand is
> on the rifle in every frame.
>
> Pictures with our tools only (`tools/shot.mjs`, `tools/sheet.mjs`), at dpr 2 and 1440x900, into `tools/out/furrow/model/`:
> stills S1 to S23 on one contact sheet and sheets M1 to M6 with their videos. Never your own browser.
>
> **At most 3 refine passes** (take the views, compare with the finish line, fix), then stop, keep the best version and list
> what is still wrong. **Stuck rule:** the same error 3 times, or 20 minutes on one thing without progress: write
> `STUCK: <why>` in the progress file and finish with a report. Need a change in a file that is not yours: write
> `NEED: <file>: <what>` and carry on.
>
> Before you finish: `npx tsc --noEmit` and `npx vitest run --testTimeout=60000`. Commit only your files, added by name
> (never `git add -A`, never `git stash`), one plain sentence and the trailer `Co-Authored-By: Gemini 4 Neon
> <noreply@google.com>`. Do not push. Report: commit hash, each finish-line row as pass or fail with the measured number,
> picture paths, what is not done.

### 12.3 Piece 3 builder, bayonet (Opus, high)

> You are building piece 3 ("bayonet") of a new weapon for OVERPOWERED 2. Worktree
> `/home/jared/jared/op2-wt/furrow-bayonet`, branch `furrow-bayonet` cut from `bolt-rifle` after piece 1 is merged into it.
> Port 5292. Progress file `tools/out/furrow/bayonet/PROGRESS.md`.
>
> Read `CLAUDE.md`, then `docs/proposals/furrow-rifle.md`: section 4 is your specification (the hook and its six rules are a
> contract with another team: build them exactly), section 5 the co-op side, views M7 to M10 in section 9, "Piece 3" in
> section 10, section 11 and the rules in 12.0. Read `src/weapons/melee/Kick.ts` (what F does today; you do not edit it),
> `Weapons.frame` and `startKick` in `src/weapons/Weapons.ts`, `src/weapons/melee/Melee.ts` (`pull`, `holdLunge`, `lockOn`,
> `emitFired`), `src/weapons/melee/sweep.ts` and `show.ts`, `src/weapons/harpoon.ts` (`captureCorpse`, `pinSkeweredToWall`),
> the gore calls `carry`, `fling` and `pin` in `src/core/contracts.ts`, and `docs/notes/coop.md`, "Weapons on other screens"
> and "Claims".
>
> Your files: `src/weapons/bayonet.ts` and its test (new), `src/weapons/Weapons.ts` (the bayonet field, `meleePress`,
> `quickMelee`, the branch in `frame` beside the kick's, the `cancel` calls, the aim block), the `weapon:fired` listeners
> that need the "a stab is not a shot" guard, the two co-op matrix cases, `tools/scripts/furrow-bayonet.mjs`, and the notes.
> The numbers are `BAYONET` in `src/weapons/bayonetData.ts`: read them, never copy them. The model is being built by another
> agent at the same time in `models/furrow.ts`: do not open it for writing. You drive it only through
> `viewmodel.setCharge`, `viewmodel.swing('stab' | 'heavy' | 'cleave', seconds)`; until it lands the stand-in will not move,
> which is expected. Judge feel by the probe's numbers, not by the picture.
>
> Rules of the game that bind you: clocks from `ctx.time` only (`playerDt`); no allocation per frame; no slow motion;
> hit-stop only where it already works (it does nothing in co-op); the lunge writes velocity every frame as
> `Melee.holdLunge` does; F on every other gun is untouched. Never name a real gun.
>
> At most 3 refine passes; the stuck rule; `NEED:` for anything outside your files; commit as rule 10 with the trailer
> `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; no push. Report as rule 11.

### 12.4 Piece 4, join (the piece 3 builder, one pass)

> Pieces 2 and 3 are merged on `bolt-rifle`. In worktree `/home/jared/jared/op2-wt/furrow-join`, branch `furrow-join`, port
> 5293, progress file `tools/out/furrow/join/PROGRESS.md`: take M7, M8 and M9 (section 9) with videos, check them against
> "Piece 4" in section 10, and fix what is wrong **on the logic side only** (`bayonet.ts`, `bayonetData.ts` with the main
> agent's OK for a number). A fault in the model or its clips: write it up with the frame it shows in; do not edit
> `models/furrow.ts`. One pass, then the whole suite and `node tools/scripts/coop-all.mjs --port 5293 --only furrow`. Copy
> M2, M5, M8 and M9's videos to `tools/out/review/furrow/`. Commit, no push, report as rule 11.

### 12.5 Code checker (ChatGPT Sol, `gpt-6.2-sol`), one run per piece

> You are checking one piece of a new weapon for OVERPOWERED 2. **You read and run; you edit nothing and commit nothing.**
> Worktree: `<the piece's worktree>` at commit `<hash>`. Port 5294 if you need a browser proof. Read `CLAUDE.md`, then
> `docs/proposals/furrow-rifle.md`: the piece's rows in section 8, its finish line in section 10, section 11.
>
> Do: (1) `git diff bolt-rifle...<hash> --stat` and check every changed file is one section 8 gives this piece; (2)
> `npx tsc --noEmit`; (3) the whole suite, `npx vitest run --testTimeout=60000`; (4) each numbered row of the piece's finish
> line: run the test or the probe that proves it and write pass or fail with the number you measured; (5) every item of
> section 11 against the diff (search the diff for real gun names and for `spread`); (6) for pieces 1 and 3 the co-op rows of
> section 5 and `node tools/scripts/coop-all.mjs --port 5294 --only furrow`; (7) for piece 3 the six rules of the hook in
> section 4, read against the code line by line.
>
> You do not judge how anything looks. The stuck rule applies to you: the same error 3 times or 20 minutes without progress,
> stop and say why. Report: a table of finish-line rows with pass or fail and the number, then a list of what fails, each
> with the file and line. No praise, no summary of what works.

### 12.6 Look checker (Fable: a fresh agent given only this brief)

> You are judging the look of a new rifle for OVERPOWERED 2 from pictures. You did not build it. **You edit nothing.**
> Read `CLAUDE.md` ("Model quality bar" and the art direction line), then in `docs/proposals/furrow-rifle.md` section 6 (what
> it should be), section 9 (the views) and the "Piece 2" (or "Piece 4") finish line in section 10.
>
> Look at every still on `tools/out/furrow/model/sheet-model.png` and each still on its own at full size, and at sheets M1
> to M6 (or M7 to M9 for piece 4) in `<the builder's worktree>/tools/out/furrow/<piece>/`. If a picture is missing, take it
> yourself with the builder's script on port 5295, with our tools only, at dpr 2 and 1440x900.
>
> Judge, row by row: real bevelled form or boxes; silhouette (does it read as a long old infantry rifle at a glance, and as
> its own, not a copy of a real one); the three finishes and their contrast; the wood (grain direction along the stock, no
> plastic shine); each mod readable at the hip and from the side, the sawn ends rough and pale; the sight picture clean and
> centred; hands closed on the rifle with no fingers through it; every clip free of roll and twist, one hand always on the
> rifle, nothing passing through the camera; the strip reload readable as "five rounds pushed down from a strip"; the stab
> and the lunge reading as a thrust along the rifle's length. Any marking, logo, numeral or glow is a fail.
>
> Report: each finish-line row that is about the look as pass or fail with the still or frame that shows it, then the faults
> in order of how much they hurt, each one sentence. No praise. Do not suggest redesigns: say what fails the finish line.

### 12.7 Watchdog (ChatGPT Sol), for the life of the job

> You are the watchdog for a team building a rifle for OVERPOWERED 2. **Read-only: you edit nothing and message no builder.**
> You report only to the main agent. Above all you never message a Neon agent: for Neon the main agent decides.
>
> The pieces, their worktrees and progress files: `<filled in by the main agent at launch: piece, model, worktree path,
> tools/out/furrow/<piece>/PROGRESS.md>`. The plan is `docs/proposals/furrow-rifle.md` on branch `bolt-rifle`.
>
> Every 10 minutes, for each running piece: read its progress file, `git -C <worktree> status --short` and
> `git -C <worktree> log --oneline -3`. Report to the main agent, in three lines at most, when you see any of: `STUCK:` or
> `NEED:` in a progress file; no change to the progress file or any file for 25 minutes; the same command or error three
> times in the notes; a fourth refine pass begun; a file changed that section 8 does not give that piece (name it); a real
> gun's name in a diff; work on something the finish line does not ask for. Say what you saw and what you would do (stop and
> restart with what change to the brief, answer a `NEED`, or leave it). When all is quiet, say nothing.

The simple stall check is a script, not a model. The main agent runs it on a timer beside the watchdog:

```sh
# usage: stall.sh <worktree> <piece> [minutes]   -> prints STALLED when nothing changed for that long
wt=$1; piece=$2; mins=${3:-25}
new=$(find "$wt/src" "$wt/tools/scripts" "$wt/docs" "$wt/tools/out/furrow/$piece" -type f -newermt "-$mins minutes" 2>/dev/null | head -1)
[ -z "$new" ] && echo "STALLED $piece: no file changed in $mins min"
```

## 13. Open questions for the owner

Each has a default. The build goes ahead on the defaults unless the owner says otherwise.

1. **With the bayonet on, does F stop being every kick, or only the standing kick?** Default: **F is always the bayonet on
   this gun.** A tap on a man on the floor is a downward stab that kills as the stomp does. In the air and on a wall it is the
   stab, and the held charge is this gun's air lunge in place of the dive kick. The grenade punt is kept. (The other way,
   keeping the stomp, slide tackle, dive kick and wall kick, means the stab only ever shows when standing still.)
2. **"Runs a man through": carried on the blade, then thrown off, and pinned to a wall if one is right behind him.** Default:
   yes, as section 4. (Cheaper: he is only thrown back by the hit. Say so if the carry is more than you want.)
3. **The scope: looked through on the gun at 3x, mounted to the left so the strip still loads, or full screen like the
   Awl's?** Default: through the tube on the gun, 3x.
4. **Sounds: do you have recordings for the shot, the strip going in and its ping, and the bayonet?** Default: build now with
   the stand-ins of section 7 and swap yours in when you send them.
5. **The extras: AP, HP and +P rounds yes; no suppressor, light or laser; the cut-down cannot take the bayonet (no lug).**
   Default: as written.
