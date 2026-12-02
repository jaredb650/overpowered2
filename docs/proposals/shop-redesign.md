# Shop redesign: critique, three paths, a plan

Owner's words (2026-12-02): the shop is "too listy". Hovering a mod shows the gun with that mod alone, not stacked on what is
fitted. The mods are not organized. Asked for design paths and a plan for all the shop menus: weapons, mods, implants and the rest.

This proposal was adopted in part on 2026-12-02 (see Decisions below). Mockups are static pages in `docs/proposals/shop-redesign/`
(open them in a browser; they fetch nothing). They use the game's fonts, colours, real item names, prices and wave locks, and renders
of the real gun and body models.

## Decisions (2026-12-02)

- **Path B, slot catalogue**, chosen for Procurement's Mods page because it is faster to use, alongside stage 1 (stacked preview, red/green bars, replacement notices, larger gun angled to the hovered slot) and stage 3 (Weapons page grouped with owned guns first and real modded numbers).
- **Implants page and brain chips left untouched** while the implant system is being redesigned.
- **Outpost Defense shops and loadout (`shop.ts`, `loadout.ts`), starter screen, and Frame tab left untouched** for later.
- **No garage look:** keep the floating gun on the dark studio backdrop (`src/ui/backdrop/gunstage.ts`), not the Frame garage style.
- **Mods page lists only guns you own.** Unowned guns list their slots and mod count on their card on the Weapons page; their mods cannot be bought until you own the gun.
- **Fixed order inside each slot** (price ascending, then name) so nothing jumps after a purchase.
- **Keys:** `[` and `]` change gun, `Tab` changes page, Up/Down move within a slot, Left/Right move between slots (Left from the first slot goes to the gun list), Enter acts, **Esc still leaves the shop in one press**, hover selects like arrow keys, and every purchase still asks first. The page keeps the name **Mods**.

## 1. What exists

| Screen | File | What it is |
|---|---|---|
| Procurement (Crucible, Endless Humans, Retraining, Endless War) | `src/ui/screens/procurement.ts` | One list on the left, three pages (Weapons, Mods, Implants), a turning gun or the contractor on the right, a card under it. Fourth tab opens the Frame garage |
| Frame garage | `src/ui/screens/frameLoadout.ts`, `css/frameGarage.css` | Its own look: slot boxes over a big model, telemetry panel, presets |
| Outpost Defense shops | `src/ui/screens/shop.ts` | Armoury, Barracks, Infirmary: one long row list each, no model, no card |
| Outpost Defense loadout | `src/ui/screens/loadout.ts` | Primary and secondary columns of names and prices |
| Starter gun and its free mods | `src/ui/screens/starter.ts` (main menu, missions) | A two-column grid of mod buttons with slot tags, "REPLACES X" and a live stats line |
| Shop studio | `src/ui/backdrop/gunstage.ts`, `bodystage.ts` | The first-person gun model, cloned and turning; the contractor wearing implants |

The size of the job: **174 mods over 34 weapons**. The Harrow has 13, the Ultramag 15, the Quiver 16. Mods have 14 slot kinds
(`ModDef.slot` in `src/weapons/mods.ts`); mods with no slot (weapon light, laser sight, some suppressors and sights) always stack.

### Why the hover shows one mod alone

`src/ui/screens/procurement.ts:477`:

```ts
const fitted = new Set<ModId>(mod ? [mod] : [...(this.ctx.weapons.fitted ?? [])]);
this.stage.show(id, fitted);
```

On a mod row the set is the hovered mod and nothing else. On a gun row it is everything fitted, so the gun row already shows the
build. The stat bars do the same (`procurement.ts:483`): `this.bars(DEFS[id], mod ? moddedDef(id, new Set([mod])) : DEFS[id])`
compares stock with stock-plus-this-mod.

**What it takes to show the stack.** Small, and every piece exists:

- The rule for "same slot comes off" is in `Weapons.fitMod` (`src/weapons/Weapons.ts:614-616`): fitting a mod drops any other mod
  of the same gun with the same `slot`. No other exclusion exists. A pure helper, e.g. `previewMods(fitted, mod)` in
  `src/weapons/mods.ts`, gives: the gun's fitted mods, minus the one in the hovered mod's slot, plus the hovered mod. A hovered mod
  already fitted gives the build as it is.
- `GunStage.show(id, mods)` (`gunstage.ts`) already dresses the model with any set, akimbo twin included.
- `moddedDef(id, set)` already works out the stacked numbers.
- The bars (`procurement.ts:536`) only draw gains (`Math.max(0, to - from)`): a loss, such as AP rounds taking damage from 60 to 48,
  just shows a shorter white bar. They need a red part for losses.
- The row and the confirm form need to say what comes off. Implants and brain chips already do this (`replaces`,
  `replacesChip` in `src/contracts/shop/rules.ts`); mods do not. A `replacesMod` field on the mod offer gives "Replaces Red dot
  sight" on the row and "Buy and fit, replacing Red dot sight" on the card and the form.

## 2. Critique

Screenshots were taken in the real game (Endless Humans, break after wave 4, 2,650 credits; Harrow issued with Red dot, AP rounds,
Extended magazine and Laser sight fitted; Ultramag bought with Suppressor, Reflex sight, Extended magazine and Weapon light), the
Outpost Defense shops and loadout, and the main menu's starter screen. They are local working files, not kept in the repo. Shot
numbers below refer to that set.

### Why it feels "listy"

1. **The Mods page is one list of 167 rows** (shot 3). 18 rows show at a time; the list is 4,842 px tall in a 548 px box: about nine
   screens. 44 rows are "Available now", 123 are greyed "Not at this time".
2. **Mods for guns you do not own fill most of it.** Most of the 123 grey rows, many with a price in plain view (shots 7, 8). They read as
   things for sale that somehow are not.
3. **Rows carry the mod's name only.** "+P rounds" appears ten times, "Weapon light" fourteen. The only sign of which gun is a
   small silhouette icon. There is no heading per gun (shots 3, 5b).
4. **No slots anywhere in Procurement.** Nothing says "Holo sight and Red dot sight are both sights, you get one". The row for a
   same-slot mod shows a price, like any other (shot 5b: Compensator on an Ultramag that has a Suppressor fitted says "850",
   "Enter: Buy"; it will take the Suppressor off). Implants and brain chips do say "Replaces X"; mods do not.
5. **The order shuffles by money.** Rows are grouped Available / Insufficient funds / Not at this time (owner, 2026-11-22). That
   suits the Weapons page. On Mods it splits one gun's mods into three places, and a purchase moves rows around.
6. **The Weapons page mixes kinds.** 34 rows: resupply, then guns by name, then your own guns greyed at the bottom as "Owned" or
   "Issued" (shot 2c). The guns you carry look like the ones you cannot have. No grouping by kind (rifle, pistol, shotgun, heavy,
   explosive, melee) or by key.

### The stacking preview

7. **Hover shows the mod alone** (shot 4: Harrow with only a Muzzle brake; its Red dot, AP, magazine and laser are gone; shot 5b:
   Ultramag with only the Compensator). Cause and fix above.
8. **The numbers ignore the build too.** The mod card compares stock with stock-plus-this-mod. The gun row shows stock numbers even
   when mods are fitted: the Harrow with its Extended magazine fitted says "Magazine 24" (shot 2b). The line under the name ("60
   damage, 24 rounds") is stock text as well.
9. **Bars show gains only, and only four stats** (damage, rate, magazine, reload). Most mods change something else: aim time
   (sights, laser), penetration (AP), noise (suppressors), spread (chokes), reload (magwell). Hovering a Laser sight moves no bar.
10. **The model keeps turning between rows of the same gun.** The angle only resets when the gun changes (`gunstage.ts:77`), so
    moving through mods often catches the gun end on, with the part you are looking at hidden (shot 4).

### Wasted space and the model

11. The model sits in a big empty area with nothing pointing at the part being bought. On the gun row the whole build is shown
    but not named anywhere on screen.
12. The left column has about 18 visible rows; the right two thirds are mostly empty background.

### Keys, mouse, speed

13. **Getting to one mod is slow.** In a 25 s Endless Humans break (`SUPPLY_BREAK`) after running to the pod, buying a sight for
    the Ultramag means: right arrow to Mods, then about 35 presses of down (or a scroll and a hunt by icon), Enter, Enter. In co-op
    the clock runs under the shop and the shop shuts 0.75 s into the next wave (`SHUT_AFTER`).
14. Hover selects like the arrow keys, and every purchase asks first. Both work and should stay.

### Implants and brain chips

15. **The best page today.** The slot strip over the rows, "Replaces Blood Thirst" on rows, the contractor wearing the implant and
    the camera moving to the part (shot 9) all work. Keep them.
16. Implants with "No free slot" (Skyfall, Overdrive, Jump Jet with two slots full) sit grey with a price, the same as wave-locked
    ones (shot 9). The reason is only on the card. The row's price is hidden behind "Replaces X" on others.
17. Brain chips share the page under the implants; that is fine, but the chip slots and implant slots look identical.

### Frame tab

18. It is the closest thing the game has to a gunsmith bench already: slot boxes over a large model, a telemetry panel, presets
    (shot 12). It also has a third visual style, and its own key rules. It is fine as it is; it could be the model for the gun bench.

### Outpost Defense

19. **Armoury is one 46-row list** (guns, ammunition, mounted guns, call-ins) with no picture beyond the icon and no card: the
    detail column says "basic ammo" for every gun. Barracks 9 rows, Infirmary 13.
20. **Loadout screen:** the HUD (compass, speed dial, ammo count) shows through behind it; gun descriptions are cut short with "…";
    no pictures.

### Starter mods (main menu)

21. The starter mod grid (`starter.ts`) already has slot tags, "REPLACES X" and a live stats line for the whole build: the right
    logic. No model, a fourth look, and not grouped by slot (tags only).

### Keep

- Every purchase asks first (`confirm.ts`); hover selects; Esc backs out; E leaves.
- The turning model of the real first-person gun, the lit studio, the akimbo twin.
- Implants page: slot strip, "Replaces X", the body that wears what you pick.
- Locked rows with the lock icon and the wave; red for "need more"; green for fitted.
- The Office's catalogue lines (lore) on every item.

## 3. Three paths

Every path below shows the whole build when a mod is hovered, marks what would come off, and groups mods by slot (one per slot;
mods in different slots stack; "always on" mods all stack). All keep: confirm before buying, hover selects, Esc backs out, mods only
in the shop.

### Path A: the gunsmith bench

`docs/proposals/shop-redesign/a-gunsmith-bench.html`

**Idea:** one gun at a time on a bench, the model large in the middle, its slots laid out under it, the open slot's choices on the
right.

- **Looks like:** a top bar (Procurement, tabs Weapons, Gunsmith, Body, Frame, credits, break clock). Left rail: your guns only,
  each with a thumbnail and "3 fitted, 6 for sale now". Middle: the model with numbered pins on the parts, then a row of slot boxes
  (Sight, Ammo, Barrel, Muzzle, Magazine, Loader, Always on, Build total), each saying what is fitted, or Stock/Empty, or what is
  locked and when. Under that, the build's stats: now, with the hovered mod, and against stock, losses in red. Right: the open
  slot's options and the card ("Holo sight. Replaces the Red dot sight, which stays bought", price, "Enter: Buy and fit, replacing
  Red dot sight").
- **Solves:** listy (one gun, at most 16 mods, in 7 or so boxes); stacking (always the whole build, the swap shown struck through
  and in blue); organization (by gun, then slot); locks read per slot.
- **Keys:** left and right move between slots, up and down through a slot's options, a key changes gun (`[` `]` or the gun's
  number key), another changes page (Tab, or up from the top row to the tabs).
- **Reuses:** `GunStage`, `moddedDef`, `ConfirmBox`, `Nav`, the starter screen's slot logic, the Frame garage's layout idea.
- **Cost / risk: L.** A new screen. Pins need a point on each gun for each slot (the ViewDef mod parts give positions; a gun
  without them can go without pins). Slot names must read right per gun: the pistols' "sight" slot also holds Akimbo and Riot
  shield, so it needs a label like "Sight or off hand".

### Path B: the slot catalogue

`docs/proposals/shop-redesign/b-slot-catalogue.html`

**Idea:** keep today's left column and studio, but the Mods page becomes a grid: pick one of your guns on the left, its mods appear
in columns, one column per slot.

- **Looks like:** left column as now, with a "Mods for" list of your guns (and "+30 guns not owned: on their cards"). Top right:
  the model with the whole build, chips under it naming each fitted mod (the outgoing one struck through, the incoming one in
  blue), and the card with stats and price. Below: seven columns (Sight, Ammo, Barrel, Muzzle, Magazine, Loader, Always on), each
  headed "one of these" or "all of these stack", tiles inside. The fitted tile has the green edge; the one that would come off has
  a dashed blue border and says "comes off".
- **The Weapons page in this path:** cards with the model's picture, grouped by kind (rifles, pistols, shotguns, heavy, explosive,
  melee), your guns first, each card saying "3 of 13 mods fitted".
- **Solves:** listy (a gun's mods fit on one screen with no scrolling); stacking (as A); organization (slot columns make the rule
  visible without reading).
- **Reuses:** almost all of `procurement.ts`, `GunStage`, the card, the confirm form.
- **Cost / risk: M.** `Nav` is a one-way list today; a grid needs left/right inside the grid (`NavItem.adjust` exists and can do
  it), which means page turning moves to another key on this page. Quiver's 16 mods over 7 slots still fit.

### Path C: the requisition sheet

`docs/proposals/shop-redesign/c-requisition-sheet.html`

**Idea:** the shop opens on one page that shows your whole kit and a short list of what you can afford for it; the full catalogue is
one tab away.

- **Looks like:** left: "Arsenal" by key, each gun with its fitted mods as small chips tagged by slot (SIGHT Red dot, AMMO AP, MAG
  stock), Enter opens that gun's bench. Middle: the contractor with pins on the body: visor (kill implant), forearm (gun implant),
  legs (move implant), then the three implant slots and two brain chip slots as boxes. "Move: nothing fitted. Skyfall 800 needs a
  free slot: slot 3 after wave 6" says why in plain words. Right: "For what you carry, affordable now": ammunition, armour, the
  mods for your guns, a new gun, a brain chip. The hovered one shows its stacked preview in a small picture. A co-op strip says
  who is ready and that L readies up from here.
- **Solves:** listy (one page, at most about ten rows anywhere); speed (the common buys are one or two presses); stacking (the
  preview and the gun chips); implants get a body map.
- **Reuses:** `BodyStage`, `GunStage`, the order rules (`order.ts`) for the short list.
- **Cost / risk: L.** Needs a bench (A or B) behind it anyway. The short list must be predictable, not "smart": affordable now, for
  guns you own, cheapest first. Two models on one page (body and a small gun) need a second render view or a still picture.

## 4. Recommendation and plan

**Recommend: Path A for mods, with B's Weapons cards and C's body map for implants.** A answers both complaints directly and
matches the Frame garage, which already works. Stage 1 below fixes the stacking and the mess on today's screen first, cheaply, so
the owner can play it before the bigger build.

### Stage 1: stacked preview and slot grouping on today's screen (cheapest big win)

- Hovering a mod shows the gun with everything fitted plus the hovered mod, with the same-slot mod taken off.
- The card's bars compare "fitted now" with "after Enter", losses in red. The gun row shows the build's real numbers.
- Rows and the confirm form say "Replaces Red dot sight" when a mod would take another off.
- The Mods page lists **only guns you own**, each under a heading with the gun's name, mods under small slot headings (Sight, Ammo,
  ..., Always on). Mods of guns not owned go to one closed section at the bottom, "Guns not owned", until stage 3 puts them on each gun's card.
- The model eases to side on while a mod is in focus, so the part is visible.
- A key jumps to the next gun heading.
- **Files:** `src/ui/screens/procurement.ts`, `src/ui/screens/order.ts` (+ `order.test.ts`), `src/contracts/shop/rules.ts`
  (`replacesMod`, + `shop.test.ts`), `src/weapons/mods.ts` (`previewMods`, + a test), `src/ui/backdrop/gunstage.ts`,
  `src/ui/css/screens.css`, `docs/notes/ui.md`, `docs/notes/weapons.md`.
- **Tests:** `previewMods`: same slot swaps, no-slot mods stack, another gun's mods are ignored, a fitted mod gives the build as is,
  akimbo and riot shield on a pistol. `modOffers`: `replacesMod` set only when a same-slot mod is fitted. Order: one gun's mods
  together, slots in a fixed order.
- **Pictures to prove it** (dpr 2, 1440x900): Harrow with three mods fitted hovering Holo sight (model shows all, Red dot gone, row
  says Replaces); Ultramag hovering Compensator over its Suppressor; AP rounds showing the damage loss in red; the Mods page top with
  gun and slot headings.

### Stage 2: the gunsmith bench (Path A)

- The Mods tab becomes the bench: your guns down the left, model and slot boxes in the middle, options and card on the right.
- Enter on a gun you own on the Weapons page opens its bench.
- **Files:** new `src/ui/screens/gunsmith.ts` (or a page inside `procurement.ts`), `gunstage.ts` (pins: project slot parts to the
  screen), `src/weapons/viewmodels/` (a slot anchor per gun, read only), `screens.css`, `nav.ts` if a second axis is needed.
- **Tests:** slot box contents for every gun with mods (all 174 mods land in exactly one box), keyboard walk over every slot.
- **Pictures:** Harrow, Ultramag (akimbo), Quiver (16 mods), a shotgun, at dpr 2; `tools/sheet.mjs` for the model easing between
  slots.

### Stage 3: Weapons page

- Your guns first ("Yours"), then for sale grouped by kind; resupply as a fixed strip at the top. Cards with the model picture
  (Path B) or tidier rows: owner's choice.
- A gun not owned lists its mods on its card ("13 mods, from 150"), so nothing is lost by taking them off the Mods page.
- **Files:** `procurement.ts`, `order.ts`, `screens.css`, maybe `contracts/shop/data.ts` for a kind per gun.

### Stage 4: Body page (implants and brain chips)

- Keep today's page; add the body pins from Path C (visor, forearm, legs, head for brain chips) and say "Needs a free slot" on the
  row instead of a grey price.
- **Files:** `procurement.ts`, `bodystage.ts` (screen points for pins), `screens.css`.

### Stage 5 (optional): Outpost Defense and the rest

- Armoury: the card and the turning gun from Procurement; ammunition and call-ins in their own strips. Loadout: pictures, full
  descriptions, and hide the HUD behind it. Starter mods: share `previewMods` and the slot grouping.
- Path C's quick-buy front page, if the owner wants faster breaks after playing stages 1 to 3.

### Risks to watch at every stage

- **Co-op:** the shop shuts itself 0.75 s into a wave; any new page must close cleanly, confirm form included. Fitted mods already
  reach other players (`REMOTE_MODS` in `src/weapons/watch.ts`); nothing here changes the network. Run the co-op suite
  (`tools/scripts/coop-all.mjs`) on a guest opening the shop.
- **E mid-match:** the pod's E opens the shop and E closes it; Retraining and Endless War open it any time. No new key may be E.
- **Esc:** must still leave from any page in one press (today `nav.back = leave`), or the owner decides it backs out of the bench
  first.
- **Keys:** left and right turn pages today; the bench and grid need them for slots. Tab is the scoreboard in play (free in menus).
- **Hover selects:** pins and slot boxes must follow the same rule (hover selects, click acts), and a list scrolling under a still
  mouse must not jump the focus.
- **Locks:** Endless Humans ends at round 10; every lock must read as "After wave N" per slot box and per tile.
- **Cost of the model:** dressing the model on every hover is cheap (it shows and hides parts); keep it that way.

## 5. Questions for the owner

1. Which path: A (bench), B (slot grid) or the mix recommended above? Is Path C's one-page overview worth building later?
2. Mods for guns you do not own: take them off the Mods page and show them on the gun's card (recommended), or keep them greyed?
3. Inside one gun's slot, keep a fixed order (fitted marked green, so nothing jumps after a buy; recommended) instead of the
   Available / Insufficient / Not at this time order? The Weapons page keeps that order.
4. Keys: which key changes gun on the bench (`[` `]`, the gun's number key, or both), and which changes page (Tab, or up to the
   tabs)? Should Esc leave the shop from the bench in one press, as now?
5. Name of the mods page: "Gunsmith", "Mods", or a form name in the Office's voice (for example "Form 7742-M, Modification")?
6. Should the Frame garage's look become the house style for all shop pages, or should the garage come into line with Procurement?
7. Outpost Defense: redo its shops in the same style now, or later?
