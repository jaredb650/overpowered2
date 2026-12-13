# Foreclosure

Mission 2 takes the 14th Recoveries from an airborne landing to a mech duel on the salt flats.
The contract is Form 7742-F. See [Holdfast](../notes/holdfast.md) for the district plan, traversal
routes, destruction setup and camera views. The original [mission proposal](../proposals/mission-2-plan.md)
includes an earlier version of the ending.

## Play and replay

Use `/?contract=foreclosure&autostart=1` on a development build. Add `&beat=stacks` or another ID
from the table to start at that checkpoint. The campaign menu opens Foreclosure after the Outpost.
The runner loads the deployment kit, any previous pickups and the squad required for the current fight.
The loading screen prepares the player kit, militia, Bailiffs and optional weapon cases.

| Beat | Checkpoint | What moves the mission forward |
|---|---|---|
| `briefing` | Opening film | Fly over the port, quay, market and landing zone as the Council serves notice. Play or skip the film. |
| `overwatch` | LZ | Cover the two landing squads in the gunship. Leave the seat or stay until the lease ends. |
| `landing` | LZ | Clear the shacks, sniper and both patrol vehicles. The patrols carry over from overwatch. |
| `wall` | Shanties | Silence both wall gunners and open any panel or gate along the front wall. Previous destruction counts. A Bailiff brings a charge if needed. |
| `market` | Gate | Clear the lanes and three roof posts. An early move onto Crane Street brings up Grandad. |
| `courier` | Square | The camera follows the Packmule into the Slip and reveals the tank under the hoist. A skip releases control immediately. |
| `stacks` | Square | Defeat Grandad, the aisle defenders and both snipers. The hanging freight can crush the tank. |
| `quay` | Quay deck | Take the lit stairs up from the apron and collect the Thresher. The deck and stairs survive a crane collapse. |
| `slip` | Slip floor | Start the Frame. Defend it through infantry, truck and air assaults. Clearing each wave speeds up diagnostics. |
| `mount` | Slip floor | Board the kneeling Frame and rise into the cockpit. |
| `foreclosure` | Frame pad | Demolish the marked sites and clear the counterattack. A persistent marker counts down the surviving sites. |
| `flak` | Harbour | Install the upgrade at the gold pod and collapse the tower. Taking out roof guns silences them. The piers carry the structure. |
| `pans` | Harbour | Cross the West Wall through a breach or the gate. Defeat the three convoy trucks and two tanks. |
| `mother` | Pans | Break the crawler's tracks, strip its guns and launcher, and destroy the exposed stern engine. |
| `deck` | Pans | Fight the Harbourmaster in her Ironclad. After the ejection, dismount to detain the pilot or eliminate her. |
| `ending` | Pans | Confirm the final strike on foot or in the cockpit. The closing film follows the live effects and Council readout. |

## What keeps the player on course

- `holdfast/route.ts` chooses the next turn from the player's current position. Falling off the quay deck
  restores the stair marker. Taking the road around the stacks works in both directions.
- `holdfast/encounters.ts` bounds the infantry needed for progress. A demolished roof can drop a guard
  to street level. Stragglers get live markers, and crossing outside a fight early reveals a survivor.
  A defender lost outside the playable district exits without a kill award.
- The first two wall guns are crewed by militia. A breach made from the gunship counts. The charge
  team starts on approach or after 30 seconds and needs ten seconds at the wall.
- The player's own Bailiffs follow squad orders. Detached Bureau squads hold their fronts and receive
  counterattacks. The war director takes over distant fighting, then returns the militia to their normal
  combat behaviour within 32 metres. A front has a seven-second radio interval and the overall gap is
  2.6 seconds, with casualties taking priority.
- A single `grandad` booking covers the early trigger, film and Stacks checkpoint. A kill before the
  film stays credited. The crossing uses the aircraft's simulation clock and timed flight legs.
  The hit comes at 10.9 seconds, after the recorded delivery fees. The aircraft finishes its descent
  even when the player skips. Once the physics wreck leaves the scene, the damaged Packmule cabin
  and its cover collider take over beside a usable door gun.
- The market, cannery, freight stacks, fuel tanks and cranes use connected supports. The orange sling
  above the aisle has its own release and deals damage on impact. A lost gantry moves the uncollected
  Sabot case to the open aisle. The garrison stops reinforcing a district when its barracks fall.
- The Slip charge lasts up to 85 seconds. Cleared waves advance the clock at triple speed, with
  thresholds at 24 and 50 seconds of charge. A queued arrival still counts as part of the wave.
- Demolition targets include the cannery, two market halls, the gantry and three barracks. Prior
  collapses count. A 14-metre preference for the current marker reduces flicker between nearby sites.
  The nearby pod interaction takes priority over leaving or reboarding a Frame.
- Crossing the West Wall starts the convoy even while jetting. Once engaged, the convoy can be
  finished from either side of the wall. Losing the Frame during a fight brings a replacement after
  six seconds. The pilot can stay on foot, and the boss keeps the damage already dealt.

## The last two fights

Old Mother's tracked parts and stern markers move with the crawler. The cockpit stays available
through the engine kill. The campaign retains the `deck` ID for saved checkpoints and developer links.
The Ironclad launches out of the crawler wreck on a continuous run. A direct restart stages it on the flats.

Each amber arm joint can break independently, removing that attack. Jet slams join at 68% health.
Overdrive begins at 34%. The lane, landing warning and HUD track the attack clock. The visor flashes
during recovery, when cockpit hits get an extra 1.75× multiplier. Damage remains possible through all
three stages. Holding the interaction key on the surrendered pilot awards the $5,000 capture bonus.
Questioning and then releasing her forfeits the bonus. The strike prompt uses the player's actual binding.

## Verification

Run `npx vitest run --no-fs-module-cache src/campaign/holdfast src/campaign/missions/foreclosure.test.ts src/campaign/war.test.ts src/world/map/holdfast src/enemies/vehicles`.
The mission tests exercise every restart, early and late tank kills, film skips, timed flight framing,
the rampage, the tower and the convoy. The map tests check floor placement, route widths, material
failure, falling cargo against vehicle colliders and access to the quay pickup after collapse.

For a live check, rush the north edge of the market, skip the film on a second run, and compare the
tank count. Shoot the orange load, climb the quay, then inspect the Slip from the open door of the wreck.
Finish the upgrade without leaving the cockpit. In the duel, try taking off an arm, dodging a marked
rush, destroying the player's own Frame, cuffing after dismount and confirming the strike on foot.
Scripted damage and teleportation can verify transitions but cannot measure human difficulty.
