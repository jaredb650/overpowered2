/** One row is a self-contained start, a player action, and the extra coaching shown on a retry or in the field manual. */
import type { DriveVehicleId } from '../../vehicles/drive/types';
import type { Loadout } from '../types';

export const CHAPTERS = ['Intake', 'Free running', 'Vertical access', 'Impact', 'Blades', 'The Gallery', 'Field kit',
  'Neural link', 'Custody', 'Live exercise', 'Motor pool', 'Flight deck', 'Distraint IV', 'Clearance'] as const;
type XYZ = [number, number, number];
export interface Lesson {
  id: string;
  chapter: number;
  title: string;
  instruction: string;
  tip: string;
  start: XYZ;
  goal?: XYZ;
  kit: Loadout;
  ride?: DriveVehicleId;
}
const standard: Loadout = { weapons: ['smg', 'sword'], grenades: 0, exclusiveMods: true };
const rocket: Loadout = { ...standard, weapons: ['rocket', 'smg', 'sword'] };
const steel: Loadout = { ...standard, weapons: ['sword', 'smg'] };
const hp: Loadout = { ...standard, mods: ['smgHp'] };
const ap: Loadout = { ...standard, mods: ['smgAp'], grenades: 2 };
const field: Loadout = { ...standard, weapons: ['smg', 'shotgun', 'rivet', 'sword', 'rocket'], grenades: 2 };
const dojo: XYZ = [0, 0, -173];
const line: XYZ = [0, 0, -208];
const court: XYZ = [0, 0, -281];
const runway: XYZ = [88, 0, -12];
const apron: XYZ = [88, 0, -190];

function drill<Id extends string>(id: Id, chapter: number, start: XYZ, title: string, instruction: string, tip: string,
  goal?: XYZ, kit: Loadout = standard, ride?: DriveVehicleId): Lesson & { id: Id } {
  return { id, chapter, start, title, instruction, tip, goal, kit, ride };
}

export const COURSE = [
  drill('intake', 0, [0, 0, 11], 'Cross the blue line', 'Look with the mouse. Move with {forward} {left} {back} {right}. Follow the blue arrows.',
    'The white door behind you exits. Open {pause} for the course index, retries and skips. {showMarkers} reveals mission markers.', [0, 0, -1]),
  drill('crouch', 1, [0, 0, -1], 'Duck under the scanner', 'Slow down and hold {slide} as you walk under the orange beam.',
    'Stand still before crouching. Keep holding until the beam is behind you. Running already uses full speed.', [0, 0, -10]),
  drill('vault', 1, [0, 0, -11], 'Vault the rail', 'Run at the yellow rail. Tap {jump} just as you reach it.',
    'Jump at arm’s length. Another {jump} or {dash} during the vault launches you from the far side.', [0, 1, -17]),
  drill('slide', 1, [0, 0, -21], 'Slide through the gate', 'Run to the stripes, then hold {slide} to slide under the gate.',
    'Build speed first. Jump out of a slide to carry speed. Jump again as you land to keep hopping.', [0, 0, -35]),
  drill('mantle', 1, [0, 0, -36], 'Mantle the blue lip', 'Jump into the high step and keep holding {forward} to pull up.',
    'Face it squarely. Steer over the top or hold {slide} while pulling up to slide out.', [0, 2.8, -45]),
  drill('dash', 1, [0, 2.8, -46], 'Double jump and dash', 'At the edge press {jump}, press again near the top, then {dash} across.',
    'Two dash charges refill over time. Dash along your movement keys. In the air, turn and strafe the same way to gain speed.', [0, 2.8, -70]),
  drill('wallrun', 1, [-1.85, 2.8, -73], 'Run along the light strip', 'Run toward the left strip. Jump a step before the edge, angle into the wall, then look along it.',
    'From reset, hold {forward} and press {jump} two strides in. As the wall carries you, turn straight ahead, then jump and dash. A head-on approach starts a climb.', [-3, 2.8, -98]),
  drill('chimney', 2, [0, 2.8, -100], 'Climb and kick off', 'Jump straight into the end wall. Hold {forward} to climb. Press {jump} again on the wall to kick off.',
    'Turn toward the next wall and climb again. You keep your air jump. Steer sideways after the first pull to start a wall run instead.', [0, 9, -112]),
  drill('slam', 2, [0, 9, -113], 'Slam the landing pad', 'Jump off the high deck. Tap {slide} in open air above the rings.',
    'Six metres makes a big slam. Tap {slide} just before you touch down instead and you roll out of the fall at speed.', [0, 0, -122]),
  drill('rocket', 2, [0, 0, -128], 'Rocket jump', 'Look straight down. Press {jump} and {fire} together, then steer forward onto the shelf.',
    'Use {weapon3} for the loan launcher. Double jump near the top of the blast. Ammunition is replaced here.', [0, 6, -136], rocket),
  drill('jet', 2, [0, 6, -137], 'Burn the Jump Jet', 'Hold {jump} to lift onto the upper deck. This hardware replaces the double jump.',
    'Wait on the ground for a full fuel gauge. Start close to the wall and keep {forward} down. Airborne {melee} while burning gives a boost kick.', [0, 12, -148]),
  drill('hang', 2, [-30, 0, -65], 'Catch the ledge', 'Hold {slide} before you move. Jump at the orange lip while still crouching to hang.',
    'Shimmy with {left} or {right} and look up to peek. Release crouch and push forward to climb. Jump up, sideways or away to leap.', [-30, 2.9, -70]),
  drill('pipe', 2, [-30, 0, -88], 'Scale the mast', 'Jump at the yellow post. Keep holding {forward} to climb above the band.',
    'Keep going to climb over onto the top. Hold a strafe to spin and {jump} to fling off. {slide} slides down.', [-30, 3, -94]),

  drill('grapple', 2, [-26, 0, -81], 'Ride the Gaff cable', 'Aim at the orange ring. Hold {fire} to throw the hook and reel yourself in.',
    'Release to swing. Steer with movement keys and press {reload} to cut loose. Hold {reload} with no line out to load the spear instead.', [-26, 6, -103], { ...standard, weapons: ['gaff', 'smg', 'sword'] }),

  drill('spring', 3, [0, 0, -155], 'Spring off a shoulder', 'Run close to the subject and tap {jump} as you reach them.',
    'Jump within one step. Springboards keep your double jump available. Chain them across a crowd.', [0, 0, -161]),
  drill('plunge', 3, [-30, 6, -113], 'Land an air assassination', 'Walk off above the subject. Look down and tap {slide} directly over them.',
    'Use a gun for a grab or draw a blade for a plunge. {dash} cancels a dive. With nobody underneath, you slam instead.', [-30, 0, -117]),
  drill('kick', 3, dojo, 'Land a kick', 'Get within a step, face the subject and tap {melee}. Try {left} or {right} with it.',
    'No direction gives a Sparta kick. Move forward for a side kick. On contact, {jump} springs away and your moves recharge.'),
  drill('roundhouse', 3, [0, 0, -179], 'Turn a roundhouse', 'Stand up. Press {left} or {right} together with {melee} to swing across the subject.',
    'Keep the subject in front of you. A roundhouse can catch several targets. If they hit another body, both take damage.'),
  drill('sweep', 3, [0, 0, -179.5], 'Sweep the legs', 'Hold {slide} while stationary. From a crouch press {left} or {right} with {melee}.',
    'Let the camera drop before you strike. The low sweep works from either side. A running slide gives a tackle instead.'),
  drill('knee', 3, [0, 0, -179.5], 'Launch with a knee', 'Press {back} and {melee} together at close range. Keep holding {back} and tap {melee} again on contact for an axe kick.',
    'When the heel lands, press {forward} and {melee} for a spinning back kick. You can also follow the knee with a straight kick or roundhouse.'),
  drill('tackle', 3, dojo, 'Slide tackle', 'Run, slide with {slide}, then tap {melee} during the slide.',
    'Start the slide before you reach them. Kicking during a vault, mantle or wall run also changes the strike.'),
  drill('airkick', 3, dojo, 'Throw an air kick', 'Jump and tap {melee} midair. Add {back} for a flying knee or strafe for a spin.',
    'No direction dives, forward gives a side kick. With a katana, press {melee} again in the flying knee slowdown for Knee Flurry.'),
  drill('dashkick', 3, dojo, 'Drive a dash kick', 'Hold {forward}, tap {dash} and immediately press {melee}.',
    'A backward dash kicks you away. A forward dash can hop a stunned enemy. Speed increases impact and lets you bowl a crowd.'),
  drill('blade', 4, dojo, 'Draw the katana', 'Tap {weapon5} until you reach the katana. Move close and press {fire} to cut as you draw.',
    'Click again to chain cuts. Hold and release to load a heavy attack. Your direction changes the cut.', undefined, standard),
  drill('guard', 4, dojo, 'Raise your guard', 'Hold {aim} with the katana out. Keep facing the incoming fire.',
    'Tap {aim} to parry or click {fire} from guard. Watch for Instinct prompts during guard. A perfect parry primes a fast heavy.', undefined, steel),
  drill('parry', 4, dojo, 'Open a parry window', 'Release guard, then tap {aim} as a shot approaches. Or tap {fire} while guarding.',
    'A short tap works with the blade drawn. A missed parry has a recovery. Keep the shooter in front of you.', undefined, steel),
  drill('iaido', 4, dojo, 'Dash Slash', 'Sheathe with {reload} if drawn. Press {dash} and {fire} together from the sheath.',
    'Wait for the blade to slide home. A bloody blade needs the flick first. With Jump Jet this becomes a three-dimensional Boost Slash.', undefined, steel),
  drill('claymore', 4, dojo, 'Swing the Claymore', 'Tap {weapon5} again to cycle blades. Try a heavy swing by holding {fire} and releasing.',
    'Repeated slot presses cycle the family. The Claymore has a wide arc and a longer recovery. Try guard and parry with it too.', undefined, steel),
  drill('energy', 4, dojo, 'Cut through armour', 'Energy blade fitted. Step in and use {fire} to hit the plated subject.',
    'Procurement sells this upgrade. Try a charged cut. The energy edge reaches further and cuts through plates.', undefined, { ...steel, mods: ['swordEnergy'] }),

  drill('lane', 5, line, 'Aim down sights', 'Use {aim} first. Once the sights are up, hold {dash} to zoom in.',
    'Settings lets you choose toggle or hold for aim. Release focus between shots to recover your breath.', undefined, hp),
  drill('fire', 5, line, 'Hit the marked subject', 'Use {fire} to hit the marked subject with the SMG. Aim again to leave the sights.',
    'Most bullets follow the reticle. Moving fast builds score. Watch the hit marker and check your ammunition.', undefined, hp),
  drill('reload', 5, line, 'Reload a magazine', 'Use {reload} and let the reload finish. You can switch weapons in a pinch.',
    'Use {weaponNext} or {weaponPrev} to switch. Number keys select families. {dropWeapon} drops a spare gun for another player.', undefined, hp),
  drill('switch', 5, line, 'Switch to a shotgun', 'Select {weapon2}. Close the distance and hit the subject with {fire}.',
    'To switch between two guns on the same key, press it again. Some guns change modes when you hold {reload}. Open Field manual & trials to try each family.', undefined, field),
  drill('armour', 5, line, 'Test hollow points', 'Fire the SMG into the chest plate. Watch for the armour marker.',
    'Hollow points trade armour penetration for damage to exposed areas. Try the centre of the vest.', undefined, hp),
  drill('shop', 5, line, 'Fit SMG armour piercing', 'Go to the shop pod. {interact} opens Procurement. Choose Mods → SMG → AP rounds and fit them.',
    'Use the buy or fit button, then close the shop. This drill restores your budget. Hardware changes movement, streaks reward chains, and chips add active abilities.', [6, 0, -213], hp),
  drill('ap', 5, line, 'Test the new rounds', 'Use {weapon1} and {fire} on the new plate. Watch the difference from hollow points.',
    'Mods sharing a mount replace each other. Try the other ammunition, sights, lights, shields and underbarrel options at a pod.', undefined, ap),
  drill('grenade', 6, line, 'Throw into the trench', 'Hold {grenade} briefly and release to throw over the low wall.',
    'The fuse runs while held. {grenade} near an incoming grenade throws it back. Kicks, blades and shots can also return it.', [0, 0, -230], ap),
  drill('stim', 6, line, 'Recover with a stim', 'Press {stim} to inject. You cannot shoot until the injector is clear.',
    'Health pickups stock your belt. Break line of sight to regenerate. Armour absorbs part of incoming damage.'),
  drill('pickup', 6, line, 'Collect armour', 'Walk through the marked armour pickup. Look for ammo and temporary power-ups after fights.',
    'The armour bar sits beside health. Some drops are traps. Check the surroundings before rushing in.', [-5, 0, -214]),
  drill('sonar', 7, [0, 0, -240], 'Scan the partition', 'Tap {sonar} to send a pulse. Find the bodies through the wall.',
    'Cyan is standing, red is down but alive, grey is dead. Kills while revealed speed up recharge.'),
  drill('thermal', 7, [0, 0, -240], 'Switch to Thermal', 'Hold {sonar} to cycle to Thermal. Release, then tap it to toggle the overlay.',
    'Look at the active chip badge before tapping. Brain chips share a key. A hold changes the selected chip when several are fitted.'),
  drill('blink', 7, [0, 0, -249], 'Blink across the lab', 'Blink fitted. Look toward the far end of the lab and tap {sonar} to warp.',
    'Blink preserves momentum and stops at solid walls. It carries two charges. Check the chip badge before chaining another jump.', [0, 0, -265]),
  drill('focus', 7, [0, 0, -240], 'Slow the clock', 'Focus selected. Tap {sonar} to slow time, then hit a target during Focus.',
    'Tap again to stop. The meter refills after a rest. Matching actions such as headshots recharge your chips sooner.', undefined, field),
  drill('kata', 7, [0, 0, -261], 'Trigger Gun Kata', 'Akimbo Rivets issued. Hold {sonar} through the full charge while surrounded.',
    'Gun Kata uses two pistols. A short tap can cycle away. Stay in the circle and let the burst finish.', undefined, { ...standard, weapons: ['rivet', 'smg', 'sword'], mods: ['rivetAkimbo'] }),

  drill('surrender', 8, court, 'Break a patrol', 'Defeat one of the pair and stop firing. The last one will kneel.',
    'Losses, isolation and wounds affect morale. In the field, troops can also flee, play dead, fake surrender or rearm.'),
  drill('question', 8, court, 'Question the witness', 'Move close and look at the kneeling witness. Tap {interact} briefly to question.',
    'A tap ends when you release the key. Holding starts a capture. Answers can reveal squads through walls, but some prisoners lie.'),
  drill('release', 8, court, 'Release the witness', 'Face the questioned witness and tap {interact} once more to release.',
    'A released prisoner can improve surrender odds. Lost witnesses are replaced at this step, already questioned.'),
  drill('capture', 8, court, 'Secure a bounty', 'Look at the new prisoner. Hold {interact} until the cuffs close. Watch for the skyhook.',
    'Stay close through the hold. Bounties pay on collection. A roof can force an extraction on foot.'),
  drill('execution', 8, court, 'Perform a finisher', 'Approach the marked subject. Press {melee} when the Execute prompt appears.',
    'Away from this prompt a tap kicks. From behind an unaware standing enemy, tap at the takedown prompt. Position, equipment and enemy state change the result.'),
  drill('field', 9, court, 'Clear the courtyard', 'Use your full kit on the patrol. Defeat them or break their morale.',
    'Ping with {sonar}, switch to {weapon2} up close, or use the side cover. Chain kills before the combo timer empties to earn perks and support.', undefined, field),
  drill('mount', 9, [0, 0, -312], 'Man the emplacement', 'Approach the tripod and tap {interact}. Use {aim} to zoom and {fire} for a burst.',
    'Take your finger off the trigger to cool it. {interact} leaves the emplacement.', [0, 0, -316], field),
  drill('unmount', 9, [0, 0, -312], 'Leave the tripod', 'Tap {interact} to return to your own kit.',
    'Mounted weapons cover a limited arc. In Defense, spend credits during breaks and call the next wave with {nextWave}.', [0, 0, -316], field),

  drill('jackal', 10, runway, 'Board the Jackal', 'Walk up to the technical and press {interact} to take the wheel.',
    'In supported modes you can also seize an enemy vehicle. Tap at light vehicles, hold at armour. Motor pool terminals issue replacements.', undefined, field, 'jackal'),
  drill('drive', 10, runway, 'Drive down the runway', 'Drive with {forward} and {back}, steer with {left} and {right}. Pass the first orange gantry.',
    '{dash} boosts. {jump} drifts. {stim} toggles the auto-turret. Try the camera switch with {slide}.', [88, 0, -65], field, 'jackal'),
  drill('gunner', 10, runway, 'Fire from the roof', 'Press {melee} for the gunner seat. Use {fire} from the turret.',
    'Number keys also select available seats. Return to the driver to steer. In co-op a teammate can take the other seat.', undefined, field, 'jackal'),
  drill('bail', 10, runway, 'Leave the vehicle', 'Press {interact} to dismount. Empty vehicles keep moving.',
    'On a motorcycle or quad, equip a pistol on {weapon6} and fire from the saddle. A second rider can cover you.', undefined, field, 'jackal'),
  drill('quad', 10, runway, 'Fire from the Nomad', 'Board the quad with {interact}. Use {fire} to shoot your Rivet from the saddle.',
    'The driver can use pistols in either camera. Passengers can draw their whole kit. {stim} triggers a turbo hop.', undefined, field, 'quad'),
  drill('moto', 10, runway, 'Pop a Razor wheelie', 'Board the bike with {interact}. Tap {stim} with both wheels on the deck.',
    'A wheelie restores boost. Use {dash} to spend it, and {jump} to drift through a tight turn.', undefined, field, 'moto'),
  drill('bastion', 10, runway, 'Deploy the Bastion', 'Board with {interact}. Stop and press {stim} to deploy the guntruck.',
    'Deployed, it takes less damage and resupplies the squad. Press again to drive away. Change seats to operate its other stations.', undefined, field, 'bastion'),
  drill('aegis', 10, runway, 'Fire the Aegis cannon', 'Board with {interact}. Turn the turret with the mouse. Use {fire} on the far targets.',
    'Switch rounds with {reload}. {stim} deploys smoke. Tracks pivot in place and can crush lighter vehicles.', undefined, field, 'aegis'),
  drill('viper', 10, runway, 'Hop the hover tank', 'Board with {interact}. Press {jump} to hop while hovering.',
    'The Viper strafes. Hold {fire} for the lance and use {stim} for overcharge. The Bastion trades mobility for heavy support.', undefined, field, 'viper'),
  drill('rotor', 11, runway, 'Lift the Kestrel', 'Board with {interact}. Hold {jump} to climb above the deck lights.',
    '{slide} descends. Steer with the mouse, use the movement keys to translate and {stim} for flares. The Valkyrie also carries crew.', undefined, field, 'kestrel'),
  drill('valkyrie', 11, runway, 'Take the door gun', 'Board with {interact}. Change seats with {melee} and fire the left door gun with {fire}.',
    'The pilot flies and the side gunner covers the flank. In solo play the aircraft holds position while you crew the gun.', undefined, field, 'valkyrie'),
  drill('flight', 11, runway, 'Launch the Harrier', 'Board with {interact}. Hold {jump} for vertical lift, then fly forward with {forward}.',
    'Use {stim} to change flight mode, {dash} for afterburner and {reload} for ordnance. C changes the camera. Keep the horizon level.', undefined, field, 'harrier'),
  drill('egress', 11, runway, 'Eject over the runway', 'Press {interact} to bail out. The next transfer takes you to the fast jets.',
    'Runway jets need speed before lifting. In Dogfight use the carrier to rearm. Watch altitude, speed and the lock warning.', undefined, field, 'harrier'),

  drill('warthog', 11, runway, 'Transition to jet flight', 'Board the Warthog with {interact}. Tap {stim} to switch from hover to forward thrust.',
    'Watch the mode indicator. At low speed, switch back to hover to slow down and land. A lock warning changes the priority of the special key.', undefined, field, 'warthog'),
  drill('hornet', 11, runway, 'Release countermeasures', 'Board the Hornet with {interact}. Press {stim} to send out flares.',
    'The HUD shows when countermeasures are ready again. Try {aim} for the secondary system. {reload} changes compatible rounds.', undefined, field, 'hornet'),
  drill('raptor', 11, runway, 'Try the Cobra', 'Board the Raptor with {interact}. Tap {stim} to pitch up into a Cobra.',
    'The move trades speed for a sudden change of direction. {grenade} toggles manoeuvre mode. Use the horizon to recover.', undefined, field, 'raptor'),
  drill('lancer', 11, runway, 'Light the Lancer wake', 'Board the Lancer with {interact}. Use {stim} for Dump and Burn.',
    'The bomber leaves a burning wake and recovers boost. In the air, watch the release indicator and allow room to turn.', undefined, field, 'lancer'),

  drill('frame', 12, apron, 'Board Distraint IV', 'Walk to the parked Frame and press {interact} to board.',
    'The Mech Garage edits your call-in loadout. {callinFrame} lands it ahead of you when earned. Here you have a standard training chassis.'),
  drill('boost', 12, apron, 'Boost the chassis', 'Move with {forward} {left} {back} {right} and press {dash} to boost.',
    'Counter-steer to brake. {streak} changes camera. In chase view {callinWarthog} or {callinChopper} swaps shoulders.'),
  drill('stomp', 12, apron, 'Jet and stomp', 'Hold {jump} for lift, then press {slide} in the air to stomp.',
    'Hold to hover. Fuel refills on the ground. A drop of four metres makes a wider shockwave.'),
  drill('fists', 12, apron, 'Chain a Frame strike', 'Hold {melee} for a hook, cross and hammer. During an assault boost it becomes a kick.',
    'Use {sonar} to track a visible target. Flick away or tap again to release. The wheel changes zoom.'),
  drill('arms', 12, apron, 'Fire both arms', 'Hold {fire} to spin the left arm and use {aim} to fire the right. Try both.',
    '{weapon1} and {weapon2} cycle each arm’s mode. {reload} reloads magazines. Ease off a hot rotary to let it cool.'),
  drill('pod', 12, apron, 'Launch the shoulder pod', 'Hold {grenade} to paint the group, then release to launch.',
    'More shoulder mounts use {callinOrbital} and {callinBlackSun}. Cycle compatible shoulder rounds with {weapon3}, {weapon4} and {weapon5}.'),
  drill('smoke', 12, apron, 'Trigger the expansion', 'Press {stim} to deploy the standard smoke and countermeasures.',
    'Expansions share this key. Try different drive, legs, cockpit, engine, head and weapon combinations in the Garage.'),
  drill('park', 12, apron, 'Park the Frame', 'Press {interact} to climb out. The Frame remains where you leave it.',
    'Board again in the field to keep using the same chassis and remaining armour.'),
  drill('airstrike', 13, [88, 0, -230], 'Designate an airstrike', 'Press {streak}, aim down the runway, then confirm with {fire}. {aim} cancels.',
    'Kills in quick succession earn support. Aircraft keys can be tapped to operate a seat or held for AI support. The Guide lists the full ladder.', [88, 0, -294], field),
  drill('nuke', 13, [0, 6, -338], 'Authorise the final test', 'Press {callinNuke}, point at the square below and confirm with {fire}.',
    'Use {aim} to cancel and try again. Keep the painted district in view.', [0, 0, -373], field),
  drill('after', 13, [0, 0, 7], 'Exit through the white door', 'Walk through the white exit to return to the menu. The Outpost is your first campaign assignment.',
    'Return to Training to practise any drill. Choose Sandbox for free practice, Survival to build a loadout or Multiplayer for a squad.', [0, 0, 18]),
] as const;
export type DrillId = typeof COURSE[number]['id'];
export type Drill = typeof COURSE[number];
export const lesson = (id: string): Drill | undefined => COURSE.find(row => row.id === id);
