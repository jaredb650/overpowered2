/**
 * What each cheat-panel control says when the mouse rests on it (tip.ts shows it). Fixed controls are written out here, keyed
 * by their label; the long generated lists (guns, mods, implants, brain chips, perks) are built from the game's own data, so a
 * new one gets its catalogue line with no work here. A control with no entry still shows its full label.
 */
import { CHIPS, type ChipId } from '../contracts/chips';
import { MOD_WARES, WEAPON_WARES } from '../contracts/shop/data';
import type { ModId, WeaponId } from '../core/gameplay';
import { EFFECTS } from '../progression/data';
import { IMPLANTS, type ImplantId } from '../progression/implants';
import { MODS } from '../weapons/mods';
import { WEAPONS } from '../weapons/data';
import type { PerkId, PowerupId } from '../core/gameplay';

const SELECTED = 'The enemy type picked above, ';

/** Fixed controls, by label. */
export const FIXED_TIPS: Readonly<Record<string, string>> = {
  // Spawn
  'AI off': 'Enemies you spawn stand still and do nothing, so you can look at them or shoot them in peace.',
  'Walking': 'Enemies you spawn walk about without attacking you.',
  'AI on': 'Enemies you spawn fight you as normal.',
  'Spawn one': `${SELECTED}placed once where your crosshair points.`,
  'Row size': 'How many enemies "Spawn row" places side by side, from 2 to 12.',
  'HUMVEE': 'Places a Humvee at the crosshair. You can get in and drive it.',
  'TRUCK': 'Places a truck at the crosshair.',
  'TANK': 'Places a tank at the crosshair.',
  'CHOPPER': 'Places a helicopter at the crosshair.',
  'Spawn TIAMAT': 'Drops TIAMAT, the robot ally boss that fights on its own, at the crosshair. Press again to redeploy it.',
  'Flame Trooper': 'Overtime troop (round 13+): walks in behind a shield man and hoses rooms out to 10 m; hit his back tanks from behind to burst them (6 m fire blast).',
  'Morale Officer': 'Spawns an Overtime Morale Officer (peaked cap, clipboard, square megaphone, 14 m anti-break aura, 900 cr capture bounty) at the crosshair.',
  'Spawn Optic': 'Places an Overtime Optic cybernetic spotter at the crosshair: half-shaved head, jar-lid steel lens, telemetry pack, and 40 m through-wall white eye glow.',
  'Linked Pair': 'Spawns two matching troopers linked on one nerve circuit at the crosshair: hit one to stagger both, kill both within 3 s for Clean Disconnect.',
  'Spawn Weapons Team': 'Places an Overtime two-man Weapons Team at the crosshair: Gunner carrying a heavy .50 barrel/receiver across his shoulders and Loader with folded steel tripod, shield plate, and ammo boxes.',
  'Spotter drone': 'Sends up the garrison\'s small search drone from a radio man on the field, whatever the round. It finds you and tells the squads; shoot it, or him, and they are blind. Humans maps only.',
  'Air Liaison': 'Overtime observer (round 12+): carries a radio pack, 2 m whip aerial with red pennant, and laser designator; kill him to make incoming strikes scatter wide and cancel every third.',
  'Item 9': 'Spawns Item 9, the Overtime cyborg: five independent parts with body-mounted status lights, frontal pulse shield, arm cannon, 12 m leap, and armoured back core.',
  'Captured Frame': 'Spawns an Overtime Captured Frame boss (6.2 m army-grey Distraint Frame with Warrant Officer Rook inside, 6 breakable parts, and on-foot pilot phase) at the crosshair.',
  'The Retainer (samurai)': 'Spawns the light swordsman at the crosshair. Cuts bullets and bats rockets away. Parry him with a blade, then press F when he kneels.',
  'The Incumbent (knight)': 'Spawns the heavy swordsman at the crosshair: 26 plates, each shot off by itself. Parry him with a blade, then press F when he kneels.',
  'Provost Marshal': 'Spawns Overtime Boss 2, the Provost Marshal, with his MP shield detail at the crosshair.',
  'Mounted gun': 'Puts a mounted gun at the crosshair. Press it on a gun that is already there to level it up.',
  'Wall segment': 'Builds a wall you can break, across the crosshair.',
  'Kill all': 'Kills every enemy alive right now (same as key K).',
  'Break nerve': 'Endless Humans only: drains every soldier\'s morale so they panic and run on the next check.',
  'Clear bodies': 'Removes every corpse and loose body part from the level (same as key L).',
  'Reset destruction': 'Puts the whole map back as it was built and keeps the run: wave, score, credits, weapons and enemies.',
  'Fold all': 'Collapses every open section in the cheat panel.',
  // Player
  'Every weapon, infinite ammo': 'Gives you every gun and never runs the magazine dry.',
  'Infinite reserves, mags still reload': 'Spare ammo never runs out. You still have to reload each magazine.',
  'Give all weapons': 'Hands you every weapon in play, as an arsenal box would. Does not turn on infinite ammo.',
  'Refill reserves': 'Fills every gun\'s spare ammo to its maximum. Magazines are left as they are.',
  'Max grenades': 'Fills your grenades to the most you can carry.',
  '+1000 credits': 'Adds 1000 credits to the shop wallet, to try buying things. Does nothing where there is no shop.',
  'Unlock shop wave locks': 'Opens every shop item that is waiting on a later wave: weapons, mods, implants, brain chips, slots and upgrades.',
  'God mode': 'You cannot be hurt or killed.',
  'Quiver: draw it, five targets ahead to paint': 'Draws the Quiver and stands five of the selected enemy in a loose arc ahead, to shoot.',
  'Melee reach: five at 1.5 to 8 m': 'Stands five of the selected enemy at 1.5, 2.5, 3.5, 5 and 8 m ahead, to see how far your melee weapon reaches. Hold the weapon yourself.',
  'Backs turned': 'The same five enemies, facing away from you, for backstab tests.',
  'Lance: draw it, a column of 8 to shoot through': 'Draws the Lance with a full cell and lines eight of the selected enemy up in front of you, to shoot through.',
  'Column of 20': 'The same, with twenty in the line.',
  'Door gun: board it now': 'Puts you straight into the helicopter\'s door gun.',
  'Piercing gallery: stand me there, fill the bays': 'Range only: moves you to the piercing gallery and puts one enemy behind every wall, to test bullets that pass through cover.',
  // Movement
  'Move animations': 'Body animation for dashes, slides, vaults and wall runs.',
  'Camera roll and settle on moves': 'The camera tilt and settle during those moves.',
  'Head goes right over in a landing roll': 'Turns the view all the way round in a roll. Off, it only dips and nods.',
  'Your own legs on moves': 'Shows your own legs in first person: slides, vaults, rolls, and your boots on the wall when you look down.',
  'Vault cover without a key, from a run': 'Running into low cover vaults over it on its own, with no key press.',
  'Parkour strip: stand me at the start': 'Range only: moves you to the start of the parkour course.',
  // Time
  'Pause': 'Freezes the world so you can look around. The same button says Resume once paused (key P).',
  'Resume': 'Lets the world run again (key P).',
  'Step 1': 'While paused: runs the world one frame forward (key . ).',
  'Step 10': 'While paused: runs the world ten frames forward.',
  'World speed': 'How fast the world runs, from 5% to normal. You keep moving at normal speed.',
  'Flurry speed': 'Katana and hand playback speed during Knee Flurry slow-mo.',
  'Flurry blink': 'Horizontal blink distance (m) from the kneed man\'s chest when triggering Knee Flurry.',
  // Bodies
  'Gibbing': 'Bodies can be torn into pieces. Off: they stay whole.',
  'Explosive deaths': 'Blasts and heavy shells throw and maim bodies. Off: they just leave a body behind.',
  'Combos and perks': 'Hits, kills and severed limbs earn combo, perks, call-ins and drops. Off: they earn nothing.',
  'Muscles': 'New ragdolls get a muscle layer. Off: they run on hard joint limits only.',
  'Hits: every hit shows': 'Every hit visibly shows on the body. Off: only the small nod from before the gore update.',
  'Hits: hand to the wound': 'A hit enemy puts a hand to the wound and hunches, even on a plain flinch.',
  'Hits: struck part physical': 'The part you hit goes loose onto physics.',
  'Hits: spoil his aim': 'A hit spoils the enemy\'s aim for a moment.',
  'Hits: dying carries shots': 'More enemies die on their feet at once, and a kill keeps the motion of a body on its muscles.',
  'Today': 'After a hit: held to his animation, and back on it in under half a second.',
  'In-between': 'After a hit: he lets go, sags and takes his pose up again slowly. Slower and shakier the worse he is hurt or concussed. Never in co-op.',
  'Old self-balancing': 'After a hit: the self-balancing ragdoll from November.',
  'Gibs thrown out of the blast': 'A burst body\'s pieces fly out of the blast. Off: they leave it slower and lower, as before.',
  'Blood on the weapon': 'Your weapon in first person gets bloody.',
  'Wear on limbs': 'Skin shows how much damage each limb has taken. Off: it looks unmarked.',
  'Flesh dries': 'Torn flesh and blood on bodies dry and darken over time. Off: it stays wet and bright.',
  'Physics: one step a 60 Hz frame': 'A frame up to 6% over 1/60 s counts as one physics step, not two. Off by default; it changes how physics feels, so compare by playing.',
  'Blood: big stains on a kill': 'A kill leaves a large stain.',
  'Blood: a mark from every round': 'Every round that hits flesh leaves a mark.',
  'New fire': 'The newer fire. Off: fire as it was before (a timer, one flame on the chest, out at death).',
  'Corpses heap': 'Bodies come to rest on top of each other in a heap.',
  'Corpses are pushed aside': 'New bodies shove old ones out of the way.',
  'Blood: old stains kept on floors': 'Dried blood is kept in the floor tiles. Off: it goes when its decal is overwritten.',
  'Far corpses baked': 'Far-away bodies are baked into the scene to save work.',
  'Aim readout': 'Shows text near the crosshair about what you are aiming at.',
  'Physical bodies': 'How many of the nearest enemies always use their full physical (ragdoll) body. Off, 1, 2... pick a count.',
  'Ragdoll force': 'How hard hits shove bodies. 1x is normal; 0 is none; 3x is a lot.',
  'Force back to 1x': 'Sets Ragdoll force back to normal.',
};

export const SPEED_TIP = 'Sets the world speed. You keep moving at normal speed.';
export const COMBO_TIP = 'Sets your kill combo to this number, to try what unlocks there. 5, 15, 20, 30 and 50 are the steps where things pay out.';

/** A tip for a label that has none of its own written: the fixed table, then the patterns for numbered buttons. */
export function fixedTip(label: string): string {
  const known = FIXED_TIPS[label];
  if (known) return known;
  if (/^[\d.]+x$/.test(label)) return SPEED_TIP;
  if (label === 'Clear') return 'Sets your kill combo back to zero.';
  if (/^Spawn row of /.test(label)) return `${SELECTED}placed in a row at the crosshair. Change the size with Row size.`;
  if (/^(Open )?[Cc]hip slots? /.test(label)) return 'Opens the next brain chip slot, one a press, up to four. Lit when all four are open.';
  return '';
}

export const PHYSICAL_TIP = 'Sets how many of the nearest enemies always use their full physical (ragdoll) body. Off, or a count.';

export function vehicleTip(name: string): string {
  return `Places a ${name.toLowerCase()} at the crosshair that you can get into and drive.`;
}

export function enemyTip(name: string): string {
  return `Picks ${name} as the enemy the spawn, row, column and range buttons use.`;
}

export function missionBeatTip(mission: string, title: string): string {
  return `Reloads the page and starts "${mission}" from the section "${title}".`;
}

export function weaponTip(id: WeaponId): string {
  const w = WEAPONS[id];
  const lore = WEAPON_WARES[id]?.lore ?? '';
  return `Puts the ${w.name} in your hands (weapon key ${w.slot}) and adds it to your guns. ${lore}`.trim();
}

export function modTip(id: ModId): string {
  const mod = MODS[id];
  const gun = WEAPONS[mod.weapon].name;
  return `Gives you the ${mod.name} for the ${gun}, not yet fitted (lit while you hold it). Use the Fit button to put it on. ${MOD_WARES[id]?.lore ?? ''}`.trim();
}

/** The second button of a mod, implant or brain chip row: it says Fit, or Remove once fitted. */
export const FIT_TIP = 'Fits it, or takes it off again if it is already fitted. Gives it to you first if you do not have it. Lit while fitted.';
const FIT_IMPLANT_TIP = 'Fits it, or takes it off again if it is already fitted. Gives it to you first, opens every slot, and replaces any implant of the same class. Lit while fitted.';
const FIT_CHIP_TIP = 'Fits it into a free brain chip slot (or in place of the last chip if all are full), or takes it out again. Lit while fitted.';
export const MK_TIP = 'Raises this implant one upgrade step each press: Mk I, Mk II, Mk III. Gives it to you first if you do not have it.';

export function implantTip(id: ImplantId, offLabel: boolean): string {
  const i = IMPLANTS[id];
  const kind = offLabel ? 'an off-label implant' : 'an implant';
  return `Gives you ${i.name}, ${kind}, not yet fitted (lit while you own it). Use Fit to put it on. ${i.does} ${i.lore}`.replace(/\s+/g, ' ').trim();
}

export const IMPLANT_FIT_TIP = FIT_IMPLANT_TIP;

export function chipTip(id: ChipId): string {
  const c = CHIPS[id];
  return `Gives you the ${c.name} brain chip, not yet fitted (lit while you own it). Use Fit to put it in. ${c.does} ${c.lore}`.replace(/\s+/g, ' ').trim();
}

export const CHIP_FIT_TIP = FIT_CHIP_TIP;

export function perkTip(id: PerkId | PowerupId): string {
  const e = EFFECTS[id];
  return `Starts ${e.label} now for ${e.seconds} s: ${e.tagline.toLowerCase()}.`;
}

export function callInTip(name: string, combo: number, key: string): string {
  return `Puts a ${name} in your inventory, ready to use (key ${key}), as if you had earned it at a combo of ${combo}.`;
}
