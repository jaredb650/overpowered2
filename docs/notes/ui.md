# HUD and menus

`src/ui/**`, sandbox at `/?sandbox=ui`. `createHud(ctx)` from `src/ui/index.ts`. Everything is DOM and CSS except the minimap canvas.
`1rem` is 16 px at 1920x1080 and follows the smaller of width and height (`css/base.css`), so one layout serves 1280x720 to 4K.

## Public API

`HudSystem` from `core/gameplay.ts`: `banner`, `feed`, `hitMarker`, `floatText`, `marker`, `loading`, `showScreen`.

- `banner(text, sub, color)`: text starting `WAVE` takes the full-width band, anything else a stamp. Stamps stack three deep, and a
  repeat of the same text is dropped while it is up.
- `marker(pos, label, color)` returns a remover. Pool of 24, oldest out. A remover held past a reuse does nothing.
- `seat(panel)` puts up a `SeatPanel` and sets `.seated` on the HUD, which hides the on-foot widgets (the rule is in `src/vehicles/gunner.css`). Score, feeds, combo, banners, minimap and hit markers stay. `panel.update()` runs after the camera, so its brackets sit on this frame's picture. Null brings the HUD back. The panel lives inside the HUD, so pause hides it too.
- `Hud` adds `startRun()`, `resume()`, `pause()`, `quitToMenu()`, and reads the game through `window.__op2.game` (`GameHost`).

The HUD reads the game once a frame in `state.ts`, the only file that knows field names. It listens for `game:state`, `run:start`,
`player:damaged`, `player:died`, `weapon:fired`, `weapon:unlocked`, `wave:start`, `wave:clear`, `callin:ready`, `score:gain`,
`enemy:hit`, `enemy:killed`, `enemy:severed`, `perk:start`, `callin:used`, `combo:changed`, `comms:line`, `music:track`.

**Track name.** `hud/nowplaying.ts` shows the name of the track that has just started, top centre above the boss bar, for 7 s: `OST` and
the title for the game's own soundtrack, `LOCAL` for one of the owner's placeholder songs. It hangs on the UI root, after the screens,
so it shows over the menu as well as in a run, and it never takes a click. It rests at opacity 0 and one Web Animation is the only thing
that shows it, so nothing has to hide it again. Its CSS is `css/nowplaying.css`, imported by the widget. Audio decides what plays:
see "Music" in `docs/notes/audio.md`.

## Main menu

`ui/screens/mainmenu.ts`. A tree, one level on the left at a time, with the path above it (`Play / Survival / Kill House`):

```
Play          Campaign      1 The Outpost, 2 Foreclosure       (the contracts with a mission, in CONTRACTS order)
              Survival      Crucible     The Crucible  + Crucible rules
                            Kill House   Endless Humans
                            Outpost      Outpost Defense       ("Outpost" is the fort, map `fort`)
                            Office       The Crucible, Endless Humans   (both modes on map `office`: ContractDef.alsoOn)
              Multiplayer   the co-op lobby, its own screen (ui/screens/coop.ts, docs/notes/coop.md)
Frame         the Distraint Frame's loadout (screens/frameLoadout.ts, "The Frame's loadout" below)
Guide
Settings
```

Survival is map, then mode: `SURVIVAL_MAPS` lists the maps and `modesOn(map)` is every contract on that map, or also on it (`alsoOn`), without a
mission, so a second mode on a map shows up beside the first. A leaf is a contract on one map: its notice is that map's, and choosing it
loads that map. `mainmenu.test.ts` fails if a contract is reachable from nowhere: a survival contract on a new map
needs a row in `SURVIVAL_MAPS`. Each level ends in Back, and Esc or Backspace goes up a level too; coming back up lands on the item that led
down. A mission or mode shows its Council notice on the right while it has focus (keys, or the mouse moving over it), a map shows its first
mode's, and the levels above show none. Choosing a mission or mode plays it: at once on this page's contract, by a page load otherwise.
One still shut (Foreclosure, Endless Humans and Outpost Defense until the Outpost is won; `?unlock=0` shows that on the dev server) is
greyed, its notice says why, and choosing it only plays the error sound; a map whose modes are all shut is greyed too. The menu opens on
the root each time, except back from the Crucible rules, which lands on their button. The URL flags are untouched (`contracts/select.ts`).
`tools/scripts/menu-tree.mjs` walks every level by mouse and keys and screenshots each (`tools/out/menu/`).

## The shops: slot catalogue, order, hover, confirm (owner, 2026-11-22 & 2026-12-02)

Procurement (`screens/procurement.ts`, `screens/catalogue.ts`, `css/procurement.css`; The Crucible, Endless Humans, Retraining and
Endless War) and Outpost Defense's shops (`screens/shop.ts`).

- **Procurement Weapons page** (`groupWeaponsPage` in `screens/catalogue.ts`). Your owned guns come first under **Yours**, showing
  fitted mod count and real modded numbers (damage, rate, magazine, reload, etc. from `moddedDef` over the gun's fitted set) plus fitted
  mod chips. **Resupply** rows sit in their own group. Unowned guns follow grouped by kind (Rifles, Shotguns, Pistols, Precision,
  Explosives, Heavy, Special, Melee); their card lists their mod slots and mod count (`"N mods across M slots"`). Selling stays where it
  is. Enter on an owned gun with mods jumps straight to its Mods catalogue.
- **Procurement Mods page — slot catalogue** (`buildSlotColumns` in `screens/catalogue.ts`). Built from `MODS`, `ModDef.slot` and shop
  offers, never hard-coded. Left column lists **only guns you own that have at least one mod in this contract** (`railGuns`; the Satchel, melee tools and the like stay off) with weapon icons (`icons.ts`) and `railCounts`: `"4 fitted · 9 to buy"`, and a mod still locked until a later wave is counted apart as `"· 2 later"` (`"0 fitted · 1 later"` for the Sword; `"all bought"` when nothing is left). Right
  side shows one column per slot the selected gun uses (`"SIGHT · one of these"`) plus `"Always on · all of these stack"` for mods with
  no slot, wrapping onto two rows if a gun has more than seven columns so even 16-mod guns fit with no page scroll. The top row (floating gun left, mod card right, `.pc-cat-head`) takes **all the height the slot grid leaves** (at least 24.5 rem, at most 40 rem; about 40 rem tall at 1440x900 for the Quiver's four-deep columns, which still end 85 px above the key legend), so the gun gets the empty space under the grid rather than a fixed box. The card keeps its own height and shows the mod's description in full (no line clamp). Inside each slot the
  order is **fixed** (price ascending, then name) so tiles never jump after a purchase. Tile states: green edge + `Fitted`, `Bought ·
  fitting is free`, amber price, red price + `Need N more`, lock + `After wave N · price`, and a dashed `"comes off"` outline on the
  fitted mod that the hovered mod would replace.
- **Stacked preview, bars and gun framing** (`previewMods`, `compareBuildStats`, `describeModEffect`, `slotViewAngle` in
  `screens/catalogue.ts`; `backdrop/gunstage.ts`). Hovering a mod dresses the floating gun with the gun's whole fitted build with that
  mod swapped in (same-slot mods exclude each other; different slots and no-slot mods stack). Build chips under the gun list what comes
  off (struck through), `+ new`, fitted mods, and empty slots (`Barrel: stock`). Stat bars compare the build now against the build after
  Enter: green for gains, **red for losses**, showing changed stats or a one-line plain description when a mod moves no shown bar. The
  action line and `ConfirmBox` note say which fitted mod comes off. A mod taken off stays bought and refits free. `GunStage` frames the
  floating gun from the **build as dressed** (`visibleHalfExtents` of what is visible after `dressModel`: a long magazine, a shield or a
  twin gun count, so no gun runs into the chips or title), with room for the slot-view tilt and the nearest face's perspective. On
  the Mods page it may span 92 % of the box's width and 94 % of its height (`spanW`/`spanH` from `syncStageArea`; 64 %/78 % elsewhere).
  The camera distance eases when a hovered mod changes the fit and snaps on a gun change. It eases pitch/yaw (never rolling) to show
  the hovered slot, and otherwise gently drifts. `tools/scripts/shop-catalogue.mjs` measures the projected gun against its box for
  every tile of five guns (`SHOP_STEP=sweep`).
- **Keys in Procurement.** `Tab` switches pages (Weapons, Mods, Implants). On Mods, `[` and `]` change gun, Up/Down move within a slot,
  Left/Right move between slots (Left from the first slot moves to the gun list), Enter acts, and **Esc leaves the shop in one press**.
- **Implants page and Outpost Defense order** (`screens/order.ts`, tested in `order.test.ts`). Procurement's Implants page (untouched
  while implants are redesigned) and Outpost Defense's shops still group rows into **Available now**, **Insufficient funds** (`Need N
  more`) and **Not at this time** (greyed `.shut`). Outpost Defense keeps its sections in the economy's order.
- **Hover selects** (`screens/nav.ts`, `NavItem.hover`). On a shop row or mod tile the mouse moving over it selects it exactly as the
  arrow keys do: the card and the turning model (or the contractor) show what is under the mouse. A click lands on the row under it even
  if the keyboard's focus was elsewhere. Tabs and buttons keep the old rule: the mouse paints the focus but does not open them.
- **Confirm** (`screens/confirm.ts`, `ConfirmBox`). Enter or a click on anything that costs credits puts up "Form 7742-C · Confirmation
  of intent": "Are you sure you'd like to buy the Flail?", the price, an optional replacement line when a fitted mod will come off, and
  one line of the Office's small print. Enter, Space or Buy buys; Esc, Backspace, Cancel or a click outside the form drops it, and
  nothing is spent. While it is up it takes every key (a capture listener on the window), so E, X and the arrows do nothing under it.
  Fitting or taking off something bought, and an unavailable row, act at once with no form. The form closes if the screen closes or the
  page turns.

## The Frame's loadout

`screens/frameLoadout.ts`, the data in `src/frame/loadout.ts` (`docs/notes/frame.md`, "Loadout"). Reached from the main menu (Frame),
the pause menu (Frame loadout) and Procurement's fourth tab, Frame (or right arrow on the Implants page); Back or Esc returns to
whichever opened it (`Screens.back`, as the guide and settings). The six slots as boxes over the rows (left arm, right arm, the
shoulders, legs, cockpit, engine), then each slot's parts under a heading, the card for the part in focus. Enter or a click fits a
part, free (every part is issued), and saves at once (`op2.frame.loadout.v1`); the next Frame called in is built from it, one already
standing keeps its own. Hover selects as in the shops.

## Main menu background

`ui/backdrop/`. Behind the splash, the main menu, the guide and the settings: the contractor (the player, `contractor` in
`docs/notes/characters.md`) sitting in the open door of the Packmule at dusk with a cigar. The Crucible's rules keep the map
flythrough, because they are about that map. Pause and game over show the frozen run as before. `?menubg=map` puts the flythrough back
on every screen.

| File | Job |
|---|---|
| `MenuBackdrop.ts` | Lifecycle, camera, framing, the cabin sound. Owned by `Hud`, driven from `Hud.updateBackdrop` every frame |
| `rhythm.ts` | `backdropMode` (the switch) and `SmokeRhythm`: when he draws, how hot the tip is, the exhale, looks, weight shifts. No three.js, tested |
| `smoker.ts` | The pose, written on the bones with the characters' two-bone IK, and the cigar |
| `cabin.ts` | The real airframe (`UTILITY_AIRFRAME.build`) and M134, a bulkhead console, two swinging grab straps, the lights. Menu-only fittings that make the doorway an aircraft's: hazard stripes on the sill, a seal, rivets and a yellow grab handle on the forward post, a pedestal under the gun's pintle and an ammunition can at the end of its feed chute |
| `outside.ts` | Sky, cloud deck sliding aft at 46 m/s with town lights in its gaps, peaks at the horizon, and 76 soft billboards in one draw: cloud heads standing out of the deck and scraps of cloud passing close by. Four shader draws, no textures |
| `smoke.ts` | 160 soft points: the curl off the tip, pulled out of the door by the slipstream, and the exhales |

**What has to stay true.**

- **It is drawn instead of the world, not over it.** `Renderer.backdrop` (see `docs/notes/render.md`) skips shadows, the light volume, AO,
  fog, SSR and decals while it is set, so the menu costs 28 draws and 18k triangles instead of 110 to 190 draws and 300k to 550k.
- **Its materials are plain three.js.** Anything patched by `materials.patch` reads the map's light volume and the world camera, which this
  scene is not in. The body uses `characters.plainMaterial('contractor')`. There are no shadow maps: `sunThroughDoor` (in `cabin.ts`) gives the
  sun the doorway's shape analytically, so only what the low sun can reach through the door is lit by it. A new lit material in the cabin needs it.
- **Freed when a run starts, kept when hidden.** Leaving for the rules screen hides it and keeps it. `state === 'playing'` disposes all of it,
  the contractor's model included (`characters.unload`), and the next menu builds it again: the cabin at once, the body when its model has
  loaded, under a 1.4 s fade from black. A load that finishes after the run started is thrown away.
- **Framing is a lens shift, not an aim.** `framing()` in `MenuBackdrop.ts` puts the camera's aim between the end of the menu list
  (`FREE.left`, 20 rem) and the start of the notice (`FREE.right`, 53.4 rem), above the wordmark (`FREE.bottom`, 25 rem), from those rem
  numbers and the same `rem` rule as `css/base.css`. If the menu's layout moves, move those three numbers. On the splash the wordmark is
  centred, so `framing(w, h, 'splash')` raises the aim until his head, chest and resting cigar hand sit above it (`SPLASH_HALF`, 10.5 rem,
  from `screens.css`); on the click the view tilts down to the menu's framing over `SETTLE` (1.6 s), and cuts when still.
- **Still frame.** `?menubg=still` or `prefers-reduced-motion: reduce` freeze it on a held pose. It moves at every graphics quality, Low included (the owner asked for that). The renderer draws a still
  backdrop three times and then not at all until the window is resized, so the menu costs nothing.
- **Sound.** `heli_rotor_loop` at volume 0.07 and pitch 0.78, 2D, from the first click (the splash's click is what lets audio start) until the
  menu goes. Asked again each second until the synth has the loop ready.

## The weapon strip

One cell per number key, not per weapon. A key that holds a family (`src/weapons/families.ts`) shows the member the key draws now, from `weapons.slotMember(slot)`, and carries a pip per member in its corner: filled for the one in the cell, hollow outlines for the others, dim for one not owned. Under the weapon's name, `arm-family` lists the family's owned members with the one in hand lit and the key that steps through them; it is empty for a weapon alone on its key. `HudState.member` falls back to the family's first weapon when the weapon system cannot say.

## The charge bar

Under the crosshair, `xh-charge` in `hud/crosshair.ts`: the rotary cannon's spin and the Lance's charge, from `HudState.charge`. It is the only spin readout now: the cannon's reticle used to turn with the barrels (`spins`), which was a saw on the HUD, and is four fat blocks that every round throws wide. The Piledriver's is long bars to either side. For a weapon whose `mode` is `charge` (the Lance) it is staged, from `TUNING.lance.stages` (`docs/notes/weapons.md`, "The Lance"): a notch on the bar at each stage short of full, and the bar's own classes say what letting go fires. It is grey while that is only a plasma ball (`staged`), cyan from the first stage (`s1`, then `s2`), and white in an amber frame at full (`full`). One `Flag` a stage, so a class is written when a stage is crossed and not every frame. With `?lance=old` there are no stages and the bar is the plain one.

## Lock markers

`hud/locks.ts`, inside the crosshair. While the Quiver's trigger is held, `weapons.paint` (a `PaintView`) lists its marks, and each painted target gets a corner bracket sat on its `center` plus `aimLift`, projected through `render.camera` every frame, with `x2` to `x4` beside it when spares are stacked on it, and `LOCK n/4` under the crosshair. A bracket pops when it gains a mark. The brackets turn amber and the label with them when every mark is laid. Four pooled elements, positioned by `transform` only, nothing built while painting. A target behind the eye is hidden, one off screen is held at the edge. The crosshair itself is a seeker's box for the Quiver and four short bars for the Thresher (`RETICLES` in `hud/crosshair.ts`). Key 5's four wear the sword's arcs, drawn in for the Shiv (`gap` -9), the Prybar (-4) and the Cosh (-6, on a dot), out for the Spade (5); the guide's text for each reads its reach from `MELEE`. Measured live: four brackets and `LOCK 4/4` on a five-man arc, `x4` on a lone Juggernaut (`tools/out/swarm/live-paint-full.png`, `live-stack-juggernaut.png`).

## Flow

`core/Game.ts` knows states. `Hud.ts` owns the moves between them.

| From | Trigger | To | Notes |
|---|---|---|---|
| page load | | loading | `ui/boot.ts`, before anything heavy is fetched |
| loading | boot done | splash | The click is the audio gesture |
| splash | click, Enter, Space | menu | |
| menu | A mission or mode, on the page's contract | playing | `startRun`: run starts at once, the lock lands a moment later. Edges from the press are dropped, so it cannot jump or fire on frame one |
| menu | A mission or mode, on another contract | page load, then splash | The splash reads `Click to deploy` and that click goes straight into the run. See `docs/notes/contracts.md` |
| playing | Esc, or the lock going for any reason | paused | `updateLock` watches `input.locked`, so Alt-Tab and anything else counts, not only `pressed('pause')` |
| paused | Resume, Enter | playing | Stays paused until the lock is really back. Retries for 1.7 s to get past Chrome's refusal right after Esc |
| paused, a shop | Esc | playing, or the prompt | See "Esc" below. Never a menu left up with a "click" message |
| the prompt | a click or any key but Esc | playing | The click or key is the gesture Chrome wants; the lock is asked for in it |
| the prompt | Esc | paused | The pause menu again |
| playing | death | gameover | 1.5 s beat at 0.3x, `run:end`, then the report. Input is ignored for 0.8 s so a jump or a burst at the moment of death cannot hit Run again |
| gameover | Run again, Space | playing | Requests the lock, unlike the first game |
| gameover, paused | Menu, Esc, Quit | menu | `Game.clearRun` empties the map and resets post, so no frozen enemy or red vignette stands in the flythrough |

**Esc** (owner, 2026-11-22). In every menu Esc (or Backspace) goes back one level: a sub-menu to its parent, the guide, settings and the
Frame's loadout to whatever opened them, the pause menu and the shops back to the fight. Why it used to stop on "The browser wants a
click": Chrome ends pointer lock itself on the player's Esc, never counts Esc as a gesture, and after the player ended the lock it
gives it back only inside a gesture (a click or a key press). But it gives a lock back without one to a page that let it go itself,
and the shops (opened with E) let it go from the page. So `Input` remembers who ended the lock (`relockFree`: the page did, or the
page is in its own fullscreen), and `Hud.resume`:

- asks for the lock at once when there is a live gesture or `relockFree`: a shop's Esc goes straight back to the fight;
- otherwise (the pause menu after the player's own Esc) closes the menu anyway and shows one line over the frozen run, "Click or press
  any key to resume · Esc: pause menu" (`awaitTouch`, `.touch-hint`). The next click or key (Esc aside) asks for the lock inside that
  gesture; Esc opens the pause menu again. The prompt ignores the press that put it up, and lapses if anything else takes over.
  A refused request (Chrome's cooldown just after an Esc) lands on the same prompt, not on a menu with a hint.

The Keyboard Lock API (`navigator.keyboard.lock(['Escape'])`) only works in the page's own fullscreen, which the game never asks for
(F11 is the browser's fullscreen, not the page's). `Input` already locked Escape there; it now keeps it locked while paused in that
fullscreen, so a second Esc resumes instead of leaving fullscreen. Untested: nothing in the game enters page fullscreen.

If the first lock never lands, the run pauses with a hint. If a browser has never granted one, the second Resume plays on without it.
A lock that lands after the player paused is released at once, so a pause screen can never swallow the cursor.

## Loading

`Game.ts` imports `ui/boot.ts` first and keeps Physics and every system behind dynamic imports, so the screen's graph is a few small
files. `dom.ts` must stay free of anything that reaches three.js for that reason. First label at about 90 ms on a warm server.

`createCtx` and `Game.init` report through `BOOT` in `Game.ts`, sized from measured time so the bar moves steadily. The light bake
is two thirds of a boot and reports nothing, so it is a `Crawl`: a linear compositor transition toward the next checkpoint over
`LIGHT_SECONDS`, and the bar cannot pass it. Under load the bar reaches the limit and waits. The stripes never stop, because they
are a compositor animation and survive a blocked main thread. `performance.mark('boot:<label>')` gives the timeline in DevTools.

## Tuning knobs

| Want | Where |
|---|---|
| Boot bar pacing | `BOOT`, `LIGHT_SECONDS` in `core/Game.ts`. `CREEP` in `screens/loading.ts` |
| Flythrough | `CUTS` in `screens/flythrough.ts`, keyed by map id. `SHOT_SECONDS`, `FLY_FOV`. A map with no entry gets one dolly per zone |
| Menu render rate | One line in `Game.frame`: half rate on the menu, quarter behind pause and game over |
| Menu background: which screens | `HELI_SCREENS` in `Hud.ts` |
| Menu background: camera | `EYE`, `AIM`, `FOV`, `FREE` in `backdrop/MenuBackdrop.ts`. Drift and handheld amounts in `placeCamera` |
| Menu background: smoking | `DRAG`, `EVERY`, `LOOK`, `SHIFT`, `EMBER` in `backdrop/rhythm.ts`. The pose is `POSE` in `backdrop/smoker.ts` |
| Menu background: light and sky | `SKY`, `SUN_DIR`, `AIRSPEED` in `backdrop/outside.ts`. `SUN_LUX`, `FLICKER_HZ`, the gun's parking angle in `backdrop/cabin.ts` |
| Death beat, Run again guard | `DEATH_BEAT`, `GAME_OVER_HOLD` in `Hud.ts` |
| Lock retries | `LOCK_RETRY_FOR`, `LOCK_RETRY_EVERY` in `Hud.ts` |
| Score roll | `ROLL_RATE` in `hud/tally.ts` |
| Tach | `MAX_SPEED` in `hud/tach.ts`. Its marks read `MOVE.runSpeed`, `OVERDRIVE_MIN_SPEED` and the top of `SCORE.speedTiers` |
| Combo heat | `HEAT` in `hud/combo.ts` |
| Perk motion | One keyframe per id in `css/perks.css`. Slowmo is still on purpose |
| Enemy reveal | `REVEAL_AT` in `hud/stragglers.ts`, 3 |
| Comms feed | `CommsFeed` in `hud/feed.ts`: line cap and life. `COMMS_FEAR` in `Hud.ts`. In a Frame it is wider and keeps three lines: `vehicles/frameConsole.css` |
| Track name | `SHOWN` and `FRAMES` in `hud/nowplaying.ts`, `.np` in `css/nowplaying.css` |
| Stims | `.vit-stim`, `.st-*` in `css/hud.css`, built in `hud/vitals.ts`: the key, one pip per stim (`STIM.max`), and INJECT blinking under 35% health with a stim ready and none going. Pips dim while one goes in |
| Contract notice | Copy in `contracts/data.ts`, layout `.mm-brief` and `.nt-*` in `css/screens.css`. It has to end above the wordmark |
| Minimap | `NEAR_RANGE`, `FAR_RANGE`, `FAR_SPEED`, `REDRAW` in `hud/minimap.ts` |
| Map icons | `MAP_ICONS` (shapes) in `hud/mapIcons.ts`; sizes `PICKUP_SIZE`, `MARKER_SIZE`, `MACHINE_SIZE`, `PERSON_SIZE` in `hud/minimap.ts` |
| Gore levels | `GORE_TABLE` in `settings.ts` |
| What stays on the floor ("Mess": Low, Clear at wave break, Standard, Everything) | `MESS` in `gore/mess.ts`, written by `applyMess` in `settings.ts`; `docs/notes/gore.md`, "The mess that stays" |
| Guide copy | `data.ts`. Numbers come from `MOVE`, `WEAPONS`, `TUNING`, `EFFECTS`, `WINDOWS`, `STACK`, `SCORE`, so a retune updates the guide. Enemy first waves are copied from `ROSTER`, which is not exported |

## Settings

Stored in `op2.settings.v1`, sanitized on load. They apply and save the moment they change. Bindings live in `op2.bindings.v1`, owned by input.

| Setting | Goes to |
|---|---|
| Sensitivity | `player.sensitivity`, 0.002 x the slider |
| Field of view | `camera.setBaseFov`. Speed and zoom compose on top |
| Invert mouse, hold jump to hop | `player.invertY`, `player.holdToHop` |
| Volumes | `audio.setVolumes` |
| Quality | `render.setQuality`, 0 to 3. Recompiles shaders when the light count changes, so it hitches once |
| Gore | `GoreTuning`, `BloodTuning`, `ChunkTuning`, written live. See the limitation below |
| Hit text | `HitText.level` in `progression/data.ts`, read by `hitText()`. Full is `+700 HEADSHOT`, Points is `+700` and drops the words that pay nothing of their own (wound zones like FEMORAL, BACK SHOT, multi-kill names, vehicle callouts), Off floats none of them. Scoring, the feed, the style lane and sounds stay as they are. Ally orders, pickups, repair pay and the jump pad mark still float, since they are not hits |
| Keys | `input.rebind`, `captureNext`. Rows show every key on an action |

## Known limitations

- **Two settings, not one.** "Gore" is how violently a body comes apart (stump time, blood reaching the floor and its size, how soon a
  corpse loses a limb). "Mess" is how much of it stays (bodies, limbs, pieces, blood, and whether the floor is swept at a wave break).
  Before the gore update the Gore level set both.
- **Weapon keys 1 to 0 and the wheel's bindings are not all on the Keys page.** Next and previous are. Slots are listed as fixed in the guide.
- **The Esc changes of 2026-11-22 are proven headless only.** `tools/scripts/menu-update.mjs` ran every path (shop Esc back to the fight
  with the lock, the player's Esc to the pause menu, Esc to the prompt, Esc to the menu, W to the run) with real keys and clicks, but
  headless Chrome grants the lock without a gesture, so "the page let it go, so it comes back without a click" is Chrome's documented
  rule, not something this machine showed. The no-gesture state was forced by overriding `navigator.userActivation`.
- **Esc in real Chrome is unproven.** Headless Chrome does grant pointer lock, and everything else in the table ran on real clicks and keys, but
  headless delivers the Esc keydown to the page, where desktop Chrome swallows it and ends the lock itself. That path was exercised by
  `document.exitPointerLock()`, which goes through the same `pointerlockchange`. Chrome's cooldown of about 1.25 s after a real Esc does not
  happen headless, so the retry loop has only run with immediate success.
- **Hit markers fire on the frame of the call,** and the 0.15 to 0.36 s life is too short for a screenshot in the real game. Their look was checked in the
  sandbox with the decay stopped, and the calls were counted in the real game.
- **The flythrough's cuts are hand-framed for The Crucible** and will need another look if the map moves. The Kill House uses the zone fallback.
- **Fog is temporal,** so a hard cut may smear for a frame or two. Not seen in stills, not checked in motion.
- **A perk's grade fades out over a second or two after quitting to the menu.** `PerkRunner.clear` starts a timed release, which the renderer's
  instant reset does not cut short, and post runs on render calls, so at the menu's half rate it fades at half speed. Quit during Berserk and the first cut
  starts red.
- **The menu background has not been watched in motion by a person.** Drags, exhales, looks, the rotor flicker on the sun, the straps, the
  passing cloud and the smoke were checked by tests and held-pose stills, not by eye at speed. The cabin loop's level was read from the mixer, not heard.
- **The door gun is mostly behind the Play/Guide/Settings list at 16:10 and 16:9.** It shows whole only on wider screens. The main rotor is
  never in frame: from the cabin floor it is above the top of the door.
- **The menu background has no depth of field.** The pipeline has none; the cloud deck is drawn without its finest octave so the outside is soft.
- **His jaw and mouth are the bake's stock human head** under the helmet's visor. They read at menu size; close up they are plain.
- **The first few frames after load draw the map,** under the loading screen and the splash, before the helicopter takes over: the FX and
  character warm-ups need world frames (`BACKDROP_AFTER` in `render/Renderer.ts`).
- **Audio aborts show as `requestfailed` in the harness.** `audio/music/*.mp3` or `audio/ost/*.mp3` with `net::ERR_ABORTED` appears whenever a track is swapped while still
  streaming. It is the player dropping an element, not a console error.

## Testing

```
/?sandbox=ui&state=full|lowhealth|perks|boss|targeting|danger|scope|stragglers|long|clean
/?sandbox=ui&screen=loading|splash|menu|guide|settings|pause|gameover
```

Screen sizes tried: 1920x1080 and 1280x720.

The menu background on its own: `/?sandbox=backdrop`, with `&mode=still`, `&hand=1&look=0&exhale=0&ember=1&shift=0` to hold parts of
the pose, `&t=` to run the clock ahead. In the game, `tools/scripts/menu-backdrop.mjs` (`MB_STEPS=shots,time,trip,screens`, header has the
command) reaches the menu with a real click and takes screenshots, frame and GPU-synced render timings, and menu to run round trips with
three's memory counts. `src/ui/backdrop/backdrop.test.ts` covers the switch, the rhythm, the framing (menu and splash), the tilt between them,
the cigar at the lips and the cleanup. `&cam=close` (or `side`) and `&dist=` in the sandbox put a close camera on his head, for checking the helmet.

## Verified

All in real headless Chrome through `tools/shot.mjs`, zero console errors. Runs under battery saver held Chrome at 30 Hz, so frame numbers are not
meaningful here. The scripts lived in the session scratchpad, not in the repo.

| Thing | How | Result |
|---|---|---|
| Boot | Real load at 1920x1080 | First contentful paint 96 ms, down from 1740. 9 s to splash. Bar and number track within 3 points, 32% at 3 s, 85% at 8.6 s |
| Menu path | `page.mouse`, `page.keyboard`: splash, Play, Esc, Resume, Enter, death, Run again by Space and by click, Quit to menu, third run, Restart run | Every state, lock and screen as in the table above |
| Lock | Headless Chrome grants it | `pointerLockElement` is the canvas after a real click. `exitPointerLock` pauses. Mouse moved the view and W moved the player, 9.6 m in 0.8 s |
| Death mash | Space and a click in the first 0.3 s of game over | Ignored. Space after 0.8 s restarts |
| Real death | Stood at 1 HP in wave 1 | Killed by husk, report shown, Menu clears the map, 0 enemies alive |
| Dirty death | Scoped, in slow-mo, with perks, call-ins and a capsule | Second run: FOV back, scale 1, no perks, chips, markers, scope or feed, score 0, easy music playing |
| Settings | Slider drag, arrow keys, row clicks, the arrow glyph, key capture, then a page reload | Every value reached its system and came back after reload. Defaults and Reset keys restore. LMB capture no longer re-enters capture |
| Rebinding | Reload to T | Guide and Settings show T. Real fire then T reloads |
| HUD against state | Bot plus grants at both sizes, DOM read against ctx | Wave, left, score, health, ammo, combo, multiplier, perks with times, chips, boss, tach all agree |
| Reveal | 2 husks left in the real game | Tracked markers with distance, pulse on the minimap |
| Contract select, Sonar brain chip, comms feed | See `docs/notes/contracts.md` | |
| Menu background | `tools/scripts/menu-backdrop.mjs`, dpr 2, at 1440x900, 2100x900 and 1280x720, and `?menubg=map` and `?menubg=still` | Subject between the list and the notice at all three, and above the wordmark on the splash. With the helmet, cloud heads and fittings (2026-11-10): `render()` with the GPU's work 2.7 to 2.8 ms against 7.2 to 7.3 for the flythrough measured back to back, CPU per render 0.5 ms (p50) against 2.6, 28 draws and 18.5k triangles against 188 and 536k. Three round trips: menu 291/99/121 then 292/99/122 twice (geometries/textures/programs), run 275/95/110 each time, so nothing grows. Guide and settings keep the helicopter, the rules show the map. Only aborted mp3 requests in the console |
| Track name | `tools/scripts/music-live.mjs` at 1440x900, dpr 2: a real click on the splash, then the DOM and a screenshot | `OST Clerical Violence` top centre over the menu, opacity 1 two seconds after the track started. In a run (`?autostart=1`) it shows top centre at opacity 1, clear of the wave counter and minimap. Not looked at beside the boss bar |

## Map icons

Everything on the minimap and the compass that is not an enemy has its own shape (`src/ui/hud/mapIcons.ts`, 24x24 straight-segment
paths); enemies stay red squares and wedges. A man a medic has laid down out of the fight (`outOfIt`) is not drawn: he is off the count too. `hud.marker(...)` and `hud.follow(...)` take a last `icon` (`MapIcon`,
`core/gameplay.ts`). A marker without one is the objective's diamond. A followed thing is drawn on the minimap only if it has an
icon, held on the rim when off the map. A pickup under a marker of its own (pod, capsule) is drawn once, as the marker.

- The shop pod: a gold money bag, `shop`, at `MACHINE_SIZE` like the two machines.
- Allied TIAMAT: his own icon, green (`TIAMAT_MARK`, `allies/data.ts`), paler green for a moment when hit.
- The player's Distraint Frame: a mech, violet (`FRAME_MARK`, `frame/data.ts`), on the maps, the marker and the boarding prompt. The
  call-in's own red (`CALLINS.frame.color`) is unchanged elsewhere. Enemy Frames (Overtime's pilots, the Ironclad) use the same
  shape in their orange and red-orange.
