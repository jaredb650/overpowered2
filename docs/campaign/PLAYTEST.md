# The Outpost playtest

Play once from Campaign with normal health and no prior route knowledge. Record the first place you stop to ask where to go, what drew your eye and what you tried. When a fight goes wrong, note the last warning you could see or hear.

## Jump to a section

Use a development build. Starting at a checkpoint supplies its kit and reconstructs earlier doors. For an unlock test, play from the beginning without a beat override.

```
/?contract=campaign&autostart=1&beat=insertion
/?contract=campaign&autostart=1&beat=commander
/?contract=campaign&autostart=1&beat=rooftop
```

## From the briefing to the gate

1. **Briefing and insertion** (`briefing`, `insertion`). Watch the briefing once, then skip it on a second run. Identify the gate, the Commander's window and the previous contractor's wreck. Try both a clean sweep and a pass without firing. The turn should begin by about 46 seconds. Check that a fast sweep skips the wait and that the gun feels responsive while the aircraft banks. Listen for the warning at launch and “We’re hit” only after the impact flash. Check for stray Endless radio traffic throughout the mission.
2. **Missile and crash** (`insertion`, `lockout`). Hold aim through the lock. Look for the missile leaving the roof, listen for the pilot's call at impact and follow the descent into the cut. Check for a snapped camera, a frozen timer, overlapping voices, a second flash or lost input after the crash. Find the striped climb without sonar.
3. **Convoys** (`softskins`, `breather`). Approach the Guardhouse from both sides. Check the shotgun pickup, the switch from east to west and the two remaining opponents. Try to use the resupply window without standing in the wreck fires.
4. **Counterattack** (`heavy`, `wreck`, `turn`). Check that the wreck stays off the HUD and minimap until the Council finishes naming the rocket launcher. Try arriving early and restarting during the call. Take the launcher mid-story on one run and let the Commander finish on another. Find the top of the wreck and the route back to the gate. Run low on ammunition and check whether the resupply points are easy to identify.

## Through the citadel

5. **Gate Yard** (`breach`). Vault the wreck. Deliberately miss the closing shutter, wait for a second opening and slide through. Restart here and check the wreck again.
6. **Blackout** (`barracks`). Try different bunks and backtrack through a door. The marker should lead to the next opening in that room. Run past the last defender and make sure the coolant platform still advances the mission.
7. **Crossings** (`coolant`, `gallery`). Cross during the Commander’s boast, during the Council’s reminder and after both have finished. Check for different replies and make sure the jump prompt disappears on landing. Then fall on purpose. Follow the return stairs, check the change to the run-up marker and retry. The lit gallery wall should be obvious from the near deck.
8. **Kitchen and mess** (`mess`). Try each kitchen exit. Listen for the order, find cover as the first group stands and watch for the two flanks. Check if the final two enemies are findable without giving away the ambush.
9. **Resupply and Plate Hall** (`armoury`, `plates`). Pick up the autocannon while the Commander is speaking. Find the opening shutter, use the offset cover and check the timing of the Guard Room flank.

## The Commander

10. **The Stack** (`stack`). Test both stairs, the central well and the kick shaft. On the east route, walk around the upper balcony. The reveal should begin only when you reach the north landing in front of the glass.
11. **War Room** (`commander`). Keep the light pointed at the officer. Watch him climb into the suit and break the glass. Pause downstairs for several seconds before following him through the left bay. You should have time to see where he went.
12. **Comms Roof** (`rooftop`). Check the health and shield displays separately. Evade a burst, use the recovery window, bait a charge into a housing and watch for reinforcements at the east dish. At low health, lure him into a strike and jump a stomp. Record the time to victory, how many attacks you recognised and which one was hardest to read.
13. **Retry and finish** (`rooftop`, `ending`). Die on the roof. The retry should give you the full kit at the roof entrance without replaying the glass sequence. Win while a strike is pending. Check that damage stops, the bar clears and the pilot is airborne before the blast. Wait for his pleas, then try a close execution and a ranged kill on separate runs. His speech should stop immediately and the film should wait for control to return. Check results with and without skipping the film.

Repeat the indoor turns and the roof checkpoint in co-op with players on different floors. Test with a narrow window and remapped movement keys as well.

## Try to break progression

After the blind run, try these at the checkpoints above. If you get stuck, record the objective text, where you were standing and what the last remaining marker pointed at.

- Sprint along the outside wall and dash into the closing main gate. You should still be on the apron when the convoy arrives.
- Stop a convoy as soon as it appears. Chase the last crew member toward either end of the road. You should be able to reach them without crossing an invisible wall.
- Stay low on rockets for several resupply cycles. Leave one box untouched and collect another twice. Each station should hold one box and refill after collection.
- Wait in front of the wreck for 30 seconds before entering the yard. Miss two shutter openings, slide through the third and immediately try to dash back outside. You should still be able to reach the bunks.
- Fall back into each pit after reaching the far side. Follow the return markers and check that the checkpoint stays earned.
- Rush the mess hall, then back into the kitchen. Try the Guard Room shortcut before taking the autocannon and again once Plate Hall opens. The flanking route should open with Plate Hall. Try drawing the last defender into the Stack or back into Sally Hall.

## What the automation covers

The campaign tests exercise beat order, dialogue, checkpoints, doors and encounter logic. The Outpost map tests check geometry limits, navigation, collisions and traversal. The Chromium scripts cover different parts of the experience.

- `tools/scripts/mission-live.mjs` drives selected beats with `MISSION_STEP`. It can teleport, remove enemies and prevent damage to isolate transitions.
- `tools/scripts/mission-play.mjs` drives movement and firing with `PLAY`. Check its report for forced moves and incoming damage. The bot's aim and health assistance make its completion times unsuitable for balancing a first playthrough.
