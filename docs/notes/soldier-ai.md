# Soldier AI 2: squads that decide together

Being built on branch `soldier-ai-2` from `docs/proposals/soldier-ai-2.md`, with the owner's answers of 2026-12-27. This file is both the
plan and, once a part is done, the note on how it works.

## The owner's rules for this work

- On-the-ground AI only. **No Commander changes** (that system gets its own redesign), except that "nobody surrenders" and "radio
  silence" wear off after two rounds. **No looks**: bodies, helmets and new troop types belong to the `troop-variants` branch.
- Smarter from round 3 on, a bit more each round. Never more health, better aim or more men firing at once. Regulars stay below Elites.
- **Nobody ever turns on an Elite.**
- Aiming at a man sends him behind cover; holding the aim without firing does not keep him there.
- Machine guns: a man may take over a dropped belt gun (the `flail` machine gunner from `troop-variants`), never a brute's arm gun.
- Men who still have their nerve do something about friends who are losing it, where the player can see it, and nerve really comes back.
- The last two or three men of a wave stand together and fight, or the last one charges, more than half the time. Next most often the
  last one shoots himself with his last words on the radio. Hunting a hidden runaway is about one wave in five.
- A friend brought back on his feet lifts everyone near. Medics come with `troop-variants`: do not add more rescues here.

## Parts

| Part | Where | State |
|---|---|---|
