# Overtime — Stage 3D: Linked Pair

Implements `TROOPS.linkedPair` (`docs/proposals/endless-humans-overtime.md` §§3C #24, 5; contracts in `src/enemies/outpost/overtime/plan.ts`).

## Files

- `src/enemies/outpost/overtime/troops/linkedPair.ts` — `LinkedPairSystem`, procedural ear-plate / neck-strip gear (`attachLinkedGear`), split-sentence callout driver, and `registerTroop({ id: 'linkedPair', ... })`.
- `src/enemies/outpost/overtime/troops/linkedPair.test.ts` — unit & behavior tests covering sympathetic stagger, partner death berserk + 10 s collapse, `CLEAN DISCONNECT` bonus window, split-sentence turn alternation + slow solo finish, rounds 1–10 untouched, pool reuse, and Stage 3W line sheet validation.
- `src/enemies/EnemyManager.ts` — owns and ticks `LinkedPairSystem` (`update(dt)`, `reset()`, `setActiveLinkedPairSystem`).
- `src/enemies/outpost/overtime/loop.ts` — side-effect import of `./troops/linkedPair` so Overtime wave composition seats Linked Pairs from round 16+ (1 pair alive, 2 from round 20, elite class, 2 men per unit, never rounds 1–10) without altering `troops.ts` or `loop.test.ts`.
- `src/lab/` (`panel.ts`, `spawn.ts`, `tips.ts`, `index.ts`) — adds the **Linked Pair** Test Range spawn button (`window.__lab.linkedPair()`).
- `tools/voice/ot-3d-linked-lines.json` — Stage 3W Net Writer staging sheet (14 split-sentence callouts with >= 3 alternating turns + slow solo finishes, 10 squad lines about them, 5 Whitcombe / platoon-leader exchanges, 3 cut-off lines). `chatter/lines.json` is untouched.

## Mechanics & Numbers

All thresholds are read directly from `TROOPS.linkedPair.numbers`:

- **Shared nerve stagger (`staggerWithin: 0.2 s`):** A non-fatal hit on one twin schedules a sympathetic stagger on the live partner after `0.06 s` (`LINKED_STAGGER_DELAY`, cooldown-guarded at `0.22 s` so rapid SMG hits do not ping-pong or permanently lock).
- **Partner death → Berserk → Collapse (`berserkSpeed: 1.4`, `berserkSeconds: 10`):** When one twin dies, the survivor is set fearless (`holdout = true`, `morale = baseMorale`, `state = 'steady'`, immune to break/surrender), accelerated to `1.4x` speed (both `enemy.speedMul` and `soldier.baseSpeed` so `WoundSystem` preserves the multiplier), switches its gear pulse to frantic crimson (`5.6 Hz`), and collapses/dies automatically when the `10 s` timer expires (`source: 'linkedPairCollapse'`, `type: 'true'`).
- **Clean Disconnect (`cleanWithin: 3 s`):** Killing both twins within `3 s` emits `overtime:disconnect` (`{ id, clean: true }`), awards `500` pts (`CLEAN DISCONNECT`) via `ctx.progression.award`, posts to `ctx.hud.feed` and `ctx.hud.floatText`, and plays `style_bonus`. The first death emits `{ id, clean: false }`.
- **Split-sentence callouts (`splitTurnsMin: 3`):** While both live, the pair emits `comms:line` alternating `A -> B -> A` (3–4 turns per sentence). If one dies, the survivor pauses briefly and delivers the slow solo-finish variant (`why: 'linkedPair:soloFinish'`). Hits interrupt active speech with `comms:cut`.
- **Chatter fact & troop events:** Maintains `overtime:fact` (`fact: 'twinsUp'`, `on: true/false`) while any pair is alive, and emits `overtime:troop` (`arrived` / `dead` / `captured`).

## Visual Silhouette & Proof

- **Gear:** Brushed-steel bilateral mastoid plates behind the ears with beveled flanges, corner rivets, recessed glowing diagnostic slits, a left-side sync aerial stub, and an occipital steel bridge (`HumanoidBone.Head`), paired with continuous thin glowing neck light strips routed cleanly outside the trooper scarf down both sides and rear nape into the collar ring and clavicle/dorsal yoke (`HumanoidBone.UpperChest`), attached with `untilReset = true` so pool reuse leaves no leaked meshes.
- **Sync lighting:** Both twins sample the same `pair.pulsePhase` (`1.25 Hz` synchronized cyan-ice double heartbeat when linked, `5.6 Hz` frantic crimson strobe when berserk, dark `#11161b` / intensity `0` on death).
- **Contact sheet (`tools/out/review/ot-3d/`):** Inspected 10 shots (front, 3/4 left, side, back, 3/4 above, 2x DPR ear-plate + neck-strip close-up, pair beside plain trooper for scale, dead + berserk red state with live solo-finish line, and Kill House ground yard at 9.0 m and 25.4 m). Both ear plates and synchronized neck strips remain clearly distinguishable from a plain trooper at 25 m in Kill House yard light.
