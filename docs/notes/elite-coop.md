# Elite Troops in co-op (as built, 2026-12-08)

What a guest sees and hears of the Elites, and how a guest's own actions count. The host still decides everything. Base:
`docs/notes/coop.md`; the faction: `elite-foundation.md`, `elite-tactics.md`, `elite-survival.md`, `elite-looks.md`.

## Already crossing before this work

Every Elite id (a guest builds the same body, plates and shield), shield folding (each screen folds from its own walls),
every attack by name with the host's aim, projectiles and muzzle flashes, smoke clouds, the shield shattering, named
postures (crouch, cover, kneel, revive, burning, hands up), radio lines with their voice, deaths, gore, kill credit, pay.

## Files

| File | What |
|---|---|
| `enemies/outpost/elite/coop.ts` | Host side of the data: `readGear`, `readPose`, `eachPose`; guest side `applyGear` |
| `enemies/outpost/elite/coopPuppet.ts` | A guest's copy playing a motion, with its sounds and jet; `guestShots` (mercy and execution on a copy) |
| `enemies/outpost/elite/survivalFx.ts` | The survival sounds and puffs, one function each, run by the host and by a guest alike |
| `net/world/elite.ts` | The wire (`EliteNet`) |

## The wire

| Event | Way | When | Class |
|---|---|---|---|
| `egear` `[uid, bits]` | host to each guest | a man's added gear changes (coated suit 1, extinguisher 2, shutter 4, bolt-on visor 8, taken medic pack 16), looked at 5 times a second, 24 men a batch; again to a returning player | fact |
| `epose` `{uid, p, s, o, ht}` | host to all | a motion starts, changes or ends (`p` indexes `POSES`, add at the end only); resent on catch-up | fact |
| `erel` `{uid, s}` | host to all | an Elite starts a reload (`s` seconds) or it is called off (0) | cosmetic |
| `edes` `{uid, o, k}` | host to all | deserter: `warn`, `comply`, `shot`, `saved` | fact |
| `emercy` | host to all | the mercy shot lands (its blood) | cosmetic |
| `efrag` `{slot, tag}` | host to all | an Elite picked up that player's frag: it leaves every screen | fact |
| `eflash` `{at}` | guest to host | my flash shell burst; the host checks who, where (shell range + 20 m), 4 a second, and uses the shell's own radius | fact |

Measured in the proof: about **10 bytes a second** per guest in a busy staged fight (the Overtime budget is 1,500).

## What shows on a guest now

- Stop, drop and roll (the body turns on the floor, thud, smothering puff), holding still for foam, the extinguisher with
  nozzle, hose, white jet and hiss, screening, one-handed drag (scrapes), treating (injector hiss, red light), the mercy
  shot's pose and blood, the deserter warning (red line on the man's head, the jab), pointing him back, the warned man's
  cringe, taking a dead Corpsman's kit, the tourniquet.
- Coated suits, hip extinguishers, shuttered visors, bolt-on visor plates (a real plate: shot off on every screen), the
  taken medic pack.
- Reloads (animation and sound).
- A man who turns back is not shot on the guest's screen (the verdict goes before the shot in the same batch).
- Radio lines read "Elite <squad>" as on the host (they read "Lt").
- Minigun, flamer and bursts aim at the player the host named: a copy's soldier has no senses, and aimed at his own spawn
  point before this.

## A guest's actions count

- A guest's flash shell is dazed down by shutters (their copy carries `flashScale`), counts toward the flash adaptation and
  stops an execution.
- Stopping an execution (shot, kill, flash) pays INTERVENED to the player who did it (`CoopWorld.rewardActing`).
- A guest's frag can be taken and thrown back; it is thrown at whoever is nearest where it lay.
- Habits count any player: air support (`coop:callin`), height and camping (each player watched), the door anyone last
  used, reload rushes (`coop:reload`), plus kills, head shots, flashes, fire and piercing hits, which already did.
- VIP escorts measure to the nearest player; a man's line of fire is checked against his own target (`Enemy.quarry`).
- A guest down is answered with the Elites' kill line.

## Proof

`tools/scripts/coop-elites.mjs` (in `coop-all.mjs` as `overtime-elites`): round 11's team arrives; then the shield team, the
minigun, extinguisher, roll, reload, three deserters (executed, turned back, saved by the guest), adaptation gear, the
guest's flash, a guest's kill and pay, a guest's frag, two teams on two players, and the bytes. Pictures of both screens from
one camera. `ELITES_ONLY=<parts>` runs some of it. Unit tests: `src/net/world/elite.test.ts`.

```sh
node tools/scripts/coop-all.mjs --port <yours> --only overtime-elites
```

## Limits

- A motion joined late skips effects whose moment has passed.
- The mercy shot's red line and aim are the host's line at its start; they do not follow the head after that.
- Whether a guest's copy of a surrendering garrison man drops his gun is as it was for any prisoner (not new here).
- A frag taken within the last ~0.2 s of its fuse may already be gone on its thrower's screen (the copy's fuse is read short
  by that much to allow for the way).
