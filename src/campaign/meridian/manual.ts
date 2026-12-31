/** Optional trials. Pull names, numbers and availability from the same catalogues used by Procurement and the Garage. */
import { CHIPS, CHIP_ORDER, type ChipId } from '../../contracts/chips';
import type { CallInId, PerkId, PowerupId, WeaponId } from '../../core/gameplay';
import { FRAME_PARTS, FRAME_PRESETS, loadFrameLoadout, type FrameLoadout } from '../../frame/loadout';
import { IMPLANTS, IMPLANT_ORDER, isStreakImplant, MAKERS, MAKER_ORDER, type ImplantId } from '../../progression/implants';
import { CALLINS, CALLIN_ORDER, ENEMY_GUIDE, ENEMY_NAMES, PERKS, PICKUP_GUIDE, POWERUPS, WEAPON_ORDER, WEAPONS } from '../../ui/data';
import { familyOf, inPlay } from '../../weapons/families';
import { MODS, MOD_ORDER } from '../../weapons/mods';
import { lesson, type Drill, type DrillId } from './course';

export interface Trial {
  section: string;
  title: string;
  action: string;
  tip: string;
  weapon?: WeaponId;
  chip?: ChipId;
  implant?: ImplantId;
  support?: CallInId;
  power?: PowerupId;
  perk?: PerkId;
  frame?: FrameLoadout;
  /** A reading card links to a related course exercise instead of changing the loadout. */
  related?: DrillId;
}

const briefing: Trial[] = [
  { section: 'Field manual', title: 'Reading the HUD', related: 'intake',
    action: 'Look low left for health, armour, stims and the selected chip. The lower dial shows speed and dash charges. Ammunition and the weapon bar sit on the right.',
    tip: 'Check the compass for the heading and distance of a marker. Use {showMarkers} to reveal objectives. Hold {scoreboard} for the scoreboard in team games.' },
  { section: 'Field manual', title: 'Campaign and orders', related: 'field',
    action: 'Begin at The Outpost. Check the objective list and follow the marked route. Your checkpoint restores the kit for the current section.',
    tip: 'In missions with allies, face a nearby ally. Tap {interact} to order them to follow or return to post. Hold for the squad. A downed ally gets priority for a revive.' },
  { section: 'Field manual', title: 'Co-op and revives', related: 'field',
    action: 'Use {ping} to mark a position for everyone. Give a spare gun to a teammate with {dropWeapon}. Split vehicle seats with {melee}.',
    tip: 'Crawl toward cover if downed. To revive a teammate, stay beside them and hold {interact}. The world keeps moving in co-op menus. Use {nextWave} to vote during breaks.' },
  { section: 'Field manual', title: 'Survival and Procurement', related: 'shop',
    action: 'Clear a wave, find the shop pod (the money bag on your map) and use {interact}. In Weapons buy a gun or resupply. Try Mods for compatible upgrades. Watch the break timer.',
    tip: 'The Crucible unlocks equipment as waves pass. Gear purchases last one run. When the squad is ready, {nextWave} ends the break early. The Sandbox has a free terminal for experiments.' },
  { section: 'Field manual', title: 'Combos and upgrades', related: 'field',
    action: 'Keep the combo timer alive with quick eliminations. Speed raises the score multiplier. The support ladder and fitted Streaks track your actions.',
    tip: 'Buy a Streak and upgrade it through Mk II and Mk III. Hardware is always active while fitted. Brain chips share {sonar}. Each family has its own slots. Check the maker bonuses when combining pieces.' },
  { section: 'Field manual', title: 'Defense and emplacements', related: 'mount',
    action: 'In Outpost Defense spend credits during breaks on your loadout, the fort and support. Keep the enemy away from the objective and repair between assaults.',
    tip: 'Man a tripod with {interact}. Watch the heat bar and dismount to cover another approach. Call the next wave with {nextWave}.' },
  { section: 'Field manual', title: 'Vehicles and hijacking', related: 'jackal',
    action: 'Use a motor pool terminal to replace a vehicle. In modes that allow hijacking, watch for the prompt near a crewed machine. Tap {interact} at a light vehicle or hold for armour.',
    tip: 'The seat legend lists the current controls. Switch with {melee} or a seat number. Air and ground vehicles use different camera and vision shortcuts. A vehicle can still coast after you get out.' },
  { section: 'Field manual', title: 'Flight and Dogfight', related: 'flight',
    action: 'Check speed, altitude and the horizon. Use the lead marker, watch for lock warnings and give the aircraft room to turn. The carrier is your point of return in Dogfight.',
    tip: 'Use {stim} for the aircraft’s special action. {dash} boosts. Where available, {aim} operates the secondary system. Try the flight deck exercises to learn each cockpit.' },
  { section: 'Field manual', title: 'Frame assembly', related: 'frame',
    action: 'Open Mech loadout in the pause menu. Choose the arms independently. The cockpit determines the shoulder slots. Check leg movement, engine capacity, sensors and the expansion.',
    tip: 'Use the Frame trials to fly your saved design or one of the presets. The main course always issues the standard chassis so every control matches the lesson.' },
  { section: 'Operations', title: 'Human squads and Overtime', related: 'surrender',
    action: 'Wounded troops can crawl, recover or surrender. Use Sonar to check who is still alive. Watch for a false surrender, a hidden sidearm or a medic bringing someone back.',
    tip: 'In Endless Humans, the Overtime offer extends the fight beyond round ten. Read the round warnings before leaving the shop pod. The opposition changes tactics and brings in specialists and bosses.' },
  { section: 'Operations', title: 'Rooftop and Badlands', related: 'wallrun',
    action: 'On Rooftop chain wall runs, double jumps and dashes between towers. Keep one charge in reserve for a short landing. Expect gunships and armoured arrivals every fifth wave.',
    tip: 'In Badlands, return to the concrete staging pad. Use the Motor Pool & Frame Terminal for another vehicle or a fresh copy of the Frame you configured.' },
  { section: 'Operations', title: 'Endless War', related: 'aegis',
    action: 'Protect the Command Core at FOB Vanguard. Cross the bridges with allied forces and sabotage enemy facilities to weaken reinforcements, earn credits and trigger Momentum Surges.',
    tip: 'Use {interact} at the base command console or O for the field radio. Order armour, airborne troops, air support or artillery. Pick up a vehicle at the base after respawning.' },
  { section: 'Operations', title: 'Carrier defense', related: 'hornet',
    action: 'Use the Flight Deck Hangar to choose a Dogfight aircraft. Return to the deck for repair or a different airframe. Protect the carrier hull to keep the contract alive.',
    tip: 'Spend credits at Carrier Defense for automated defenses, hull repair and wingmen. Check your altitude when returning for a landing.' },
  { section: 'Operations', title: 'PvP Arbitration', related: 'field',
    action: 'Choose Multiplayer → PvP and set your loadout in the server browser. Check the match objective, team size and server rules before joining. Quick Host lets you choose a map, mode and bots.',
    tip: 'Check the PvP stats on the loadout form. Some abilities change for competitive play and Focus is unavailable. Hold {scoreboard} to see the standings.' },
  { section: 'Operations', title: 'Where to practise', related: 'kick',
    action: 'Choose an item below to test it in a separate exercise. Targets return and ammunition is topped up. Pause and choose Return to course to resume from your saved drill.',
    tip: 'Use Guide for controls, enemies, perks and temporary powers. Singleplayer → Sandbox has a free shop, movement challenges and a larger range. Multiplayer has its own match rules and loadouts.' },
];

function chassis(title: string, frame: FrameLoadout): Trial {
  const arms = [FRAME_PARTS[frame.leftArm], FRAME_PARTS[frame.rightArm]];
  return { section: 'Frame trials', title, frame,
    action: '{interact} to board. {fire} ' + arms[0]!.name + '  /  {aim} ' + arms[1]!.name + '  /  {stim} ' + FRAME_PARTS[frame.expansion].name,
    tip: [frame.legs, frame.engine, frame.head, ...frame.shoulders].map(id => FRAME_PARTS[id].name).join('  ·  ') };
}

/** Resolve the owner's latest Garage choice each time the list opens. */
export function trials(): Trial[] {
  const implants = new Set<string>(IMPLANT_ORDER);
  return [
    ...briefing,
    ...WEAPON_ORDER.filter(inPlay).map((weapon): Trial => {
      const gun = WEAPONS[weapon];
      const mods = MOD_ORDER.filter(id => MODS[id].weapon === weapon).map(id => MODS[id].name);
      const action = weapon === 'gaff' ? 'Hold {reload} to change between spear and hook. With the hook, hold {fire} to reel and release to swing. {reload} cuts the line. Reel in a person and see.'
        : weapon === 'sword' ? 'Tap {fire} to draw and cut. Hold for a heavy. Tap {aim} to parry or hold to guard. {reload} cleans and sheathes.'
        : gun.note.replace(/right click/gi, '{aim}').replace(/left click/gi, '{fire}').replace(/\bR\b/g, '{reload}')
          .replace(/\bShift\b/g, '{dash}').replace(/\b(press|tap) (\d)\b/gi, '$1 {weapon$2}');
      return { section: 'Weapon trials', title: gun.name, weapon, action,
        tip: gun.role + (mods.length ? '  /  Available mods · ' + mods.join(', ') : '') };
    }),
    ...CHIP_ORDER.map((chip): Trial => {
      const c = CHIPS[chip];
      return { section: 'Brain chip trials', title: c.name, chip,
        action: '{sonar}  /  ' + c.does.replace(/\bT\b/g, '{sonar}'), tip: c.recharge };
    }),
    ...IMPLANT_ORDER.map((implant): Trial => {
      const i = IMPLANTS[implant];
      return { section: i.family === 'streak' ? 'Streak trials' : 'Hardware trials', title: i.name, implant,
        perk: isStreakImplant(implant) ? implant : undefined,
        action: i.family === 'streak' ? 'Active for practice  /  ' + i.does : i.trigger + '  /  ' + i.does,
        tip: i.family === 'streak' ? 'Field trigger  /  ' + i.trigger + '. The effect repeats during practice.'
          : [i.part, i.costNote, i.lore].filter(Boolean).join('  ·  ') };
    }),
    ...MAKER_ORDER.map((id): Trial => {
      const maker = MAKERS[id];
      return { section: 'Maker sets', title: maker.name, related: 'shop',
        action: 'Two matching pieces  /  ' + maker.bonus2, tip: 'Three matching pieces  /  ' + maker.bonus3 };
    }),
    ...CALLIN_ORDER.map((support): Trial => {
      const c = CALLINS[support];
      return { section: 'Support trials', title: c.name, support,
        action: '{' + c.action + '}  /  ' + c.note.replace(/\bE\b/g, '{interact}'),
        tip: 'Combo ' + c.combo + ' in the field. For a targeted call, aim and use {fire} to confirm or {aim} to cancel.' };
    }),
    chassis('My Garage loadout', loadFrameLoadout()),
    ...FRAME_PRESETS.map(preset => chassis(preset.name, preset.loadout)),
    ...(Object.keys(POWERUPS) as PowerupId[]).map((power): Trial => ({
      section: 'Power-up trials', title: POWERUPS[power].name, power,
      action: 'Walk through the marked capsule. ' + POWERUPS[power].note + '.',
      tip: 'Watch the effect indicator. The capsule returns after use. Collecting another timed power replaces the current one.',
    })),
    ...(Object.keys(PERKS) as PerkId[]).filter(id => !implants.has(id)).map((perk): Trial => ({
      section: 'Perk trials', title: PERKS[perk].name, perk,
      action: 'Active for practice  /  ' + PERKS[perk].reward,
      tip: 'Field trigger  /  ' + PERKS[perk].trigger + '. The instructor repeats this effect during the trial.',
    })),
    ...PICKUP_GUIDE.map((p): Trial => ({
      section: 'Supplies', title: p.name, action: p.note, related: p.name === 'Stim' ? 'stim' : 'pickup',
      tip: 'Check your health, armour and reserves before spending credits on supplies.',
    })),
    ...ENEMY_GUIDE.map((e): Trial => ({
      section: 'Threat recognition', title: ENEMY_NAMES[e.id], related: 'field',
      action: e.role + '  /  ' + e.tip, tip: 'Survival field notes. The practice courtyard uses a human patrol.',
    })),
  ];
}

export function trialSite(t: Trial): Drill {
  const base = lesson(t.frame ? 'frame' : 'field')!;
  const kit = { ...base.kit };
  if (t.weapon) kit.weapons = [...new Set([t.weapon, ...familyOf(t.weapon), ...kit.weapons])];
  if (t.chip === 'kata') Object.assign(kit, lesson('kata')!.kit);
  return { ...base, title: t.title, instruction: t.action, tip: t.tip, kit, goal: t.power ? [0, 0, -285] : undefined };
}
