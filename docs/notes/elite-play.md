# Elite Troops: playing them (play check, 2026-12-08)

Tools that play real Overtime rounds against the faction, and what the first pass measured. The numbers come from a bot
(0.28 s reaction, 0.7 degrees of error, Harrow, Thresher, rocket, grenades, 50 armour a round); a person plays differently.

## Tools (`tools/scripts/`, all through `shot.mjs` or `clip.mjs` with your own `--port`)

| Script | What |
|---|---|
| `lib/elite-bot.mjs` | The fighting bot. It cannot die: a death is counted and it is put back on its feet. Styles lean on one habit (`headshot`, `explosive`, `melee`, `fire`, `camp`, `vertical`, `air`, `rounds`) |
| `elite-play.mjs` | Several rounds in a row: time, deaths and causes, shots, teams, what the Elites did, anyone jammed or off the floor, a round that will not end |
| `elite-closeups.mjs` | Close pictures of Elites mid-fight (walking, running, dragging, downed, specialists) |
| `elite-exec-check.mjs` | Every execution and takedown on Elite bodies beside the same on a trooper |
| `elite-perf.mjs` | Frame cost of 18 Elites and 14 Garrison against 32 Garrison on the same spots |
| `elite-soak.mjs` | Many rounds, GPU and heap after each; `SOAK_MODE=fixed` tells a leak from a pool filling |
| `elite-showcase.mjs`, `elite-moment.mjs` | Films with sound: a long fight; one rescue or deserter warning as it happens |

Restarting your Vite while a run is on reloads its page and loses the run.

## Measured

- Kill House and The Office, rounds 11 to 13, 16 to 18, 20 to 27: every round ends (the bot cannot kill a tank, so tank
  rounds were cleared by force). Rounds 11 to 13 take 2.5 to 4 minutes with 0 to 4 deaths; 21 to 27 take 4 to 8 minutes
  with 0 to 14. No console errors.
- All of it happens unprompted: teams, rescue, smoke, fire and rolling, extinguishers, mercy shot, deserters, Advisors,
  specialists, and the habits explosive, sniper, melee, camp, shield, fire and flash. Height and air support were not
  provoked in a run.
- Executions and takedowns on Elite bodies behave as on the ordinary ones.
