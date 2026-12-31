/**
 * Display names, colours, and the copy behind the guide. Anything a tuning table already knows is read from that table,
 * so the guide cannot drift from the game.
 */
import { SONAR } from '../contracts/data';
import type { Action } from '../core/contracts';
import type { CallInId, EnemyId, PerkId, PowerupId, WeaponId } from '../core/gameplay';
import { MOVE } from '../player/tuning';
import { IMPLANTS, type StreakImplantId } from '../progression/implants';
import {
  CACHE_ORDER, CALLINS as CALLIN_DEFS, CHAIN_REACTION_KILLS, COMBO_PERKS, DROP_POD, EFFECTS, MEGA, OVERDRIVE_MIN_SPEED, PICKUP, SCORE, STACK, STIM, STYLE_GATE, WINDOWS,
} from '../progression/data';
import { LANCE_OLD, PENETRATION, SLOT4_OLD, SWORD, TUNING, WEAPONS as WEAPON_DEFS, WEAPON_ORDER as WEAPON_SEQUENCE } from '../weapons/data';
import { BLADE_OLD, KATANA, MELEE, type MeleeId } from '../weapons/melee/data';
import { MELEE_FOUR_ON } from '../weapons/families';

/** The game's own order: number keys, and inside a key the order it steps through its family. */
export const WEAPON_ORDER: readonly WeaponId[] = WEAPON_SEQUENCE;

export interface WeaponInfo {
  name: string;
  key: string;
  role: string;
  note: string;
}

const def = WEAPON_DEFS;

/** Meters to the front of a body a weapon's longest swing reaches, with its step: what the guide calls its reach. */
function reachOf(id: MeleeId): string {
  const m = MELEE[id];
  return (Math.max(...m.chain.map(s => s.reach)) + m.step).toFixed(1);
}
const swordReach = (): string => reachOf('sword');

export const WEAPONS: Record<WeaponId, WeaponInfo> = {
  smg: {
    name: 'SMG', key: '1',
    role: `${def.smg.damage} damage, ${def.smg.magSize} rounds, ${Math.round(1 / def.smg.interval)} a second, dead accurate`,
    note: `Akimbo during Berserk: both guns fire.${def.smg.falloff ? ` Fades past ${def.smg.falloff.from} m.` : ''}`,
  },
  gimlet: {
    name: 'Gimlet', key: '1',
    role: `Carbine. ${def.gimlet.damage} damage, ${def.gimlet.magSize} rounds, ${Math.round(1 / def.gimlet.interval)} a second, a 4x ACOG`,
    note: `Press 1 again to step to it. Keeps ${def.gimlet.falloff!.floor * 100}% of its round past ${def.gimlet.falloff!.to} m. Hold R: auto, bursts of three, semi; with the launcher fitted, the launcher (the rifle on auto). Tap R reloads.`,
  },
  harrow: {
    name: 'Harrow', key: '1',
    role: `Battle rifle. ${def.harrow.damage} damage, ${def.harrow.magSize} rounds, ${Math.round(1 / def.harrow.interval)} a second`,
    note: 'Press 1 again to swap with the SMG. Full damage at any range. Goes through one body or a sheet of cover, and takes limbs off. Hold R: auto or semi.',
  },
  shear: {
    name: 'SHEAR', key: '1',
    role: `Hyperburst rifle. ${def.shear.damage} damage, ${def.shear.magSize} rounds, 2-round 1,800 RPM hyperburst into 600 RPM auto`,
    note: `Press 1 again to step to it. First two rounds of every trigger pull land on the same point with zero climb before settling into full auto. Keeps ${def.shear.falloff!.floor * 100}% past ${def.shear.falloff!.to} m. Hold R: hyperburst auto, 2-round burst, semi. Tap R reloads.`,
  },
  flail: {
    name: 'Flail', key: '1',
    role: `Light machine gun. ${def.flail.damage} damage, a box of ${def.flail.magSize}, ${Math.round(1 / def.flail.interval)} a second`,
    note: `Press 1 again to step to it. Goes through a sheet of cover; keeps ${def.flail.falloff!.floor * 100}% of its round past ${def.flail.falloff!.to} m. Slow to raise, slower to reload.`,
  },
  shotgun: {
    name: 'Shotgun', key: '2',
    role: `${def.shotgun.pellets} pellets of ${def.shotgun.damage}, semi-auto`,
    note: `Inside ${TUNING.shotgun.pointBlank} m the pellets take limbs off.`,
  },
  thresher: {
    name: 'Thresher', key: '2',
    role: `Drum shotgun. ${def.thresher.pellets} pellets of ${def.thresher.damage}, ${def.thresher.magSize} shells, ${Math.round(1 / def.thresher.interval)} a second held`,
    note: 'Press 2 again to swap with the pump. It climbs as it fires: hold it down. The pump is still the harder single hit.',
  },
  deuce: {
    name: 'Deuce', key: '2',
    role: `Double-barrel shotgun. ${def.deuce.pellets} pellets of ${def.deuce.damage} a barrel, ${def.deuce.magSize} shells`,
    note: `Press 2 again to step to it. Right click fires both barrels at once: twice the pellets, and it shoves you back. Weak past ${def.deuce.falloff!.from} m.`,
  },
  rocket: {
    name: 'Rocket', key: '3',
    role: `${def.rocket.damage} damage, ${TUNING.rocket.radius} m blast, one in the tube`,
    note: 'Direct hits gib. Right click: a laser sight, and rockets in flight follow the crosshair while it is on. Fire at your feet to rocket jump, for very little health.',
  },
  quiver: {
    name: 'Quiver', key: '3',
    role: `Four tubes. Hold to paint up to ${TUNING.quiver.marks} targets, let go and the missiles home on them`,
    note: `Press 3 again to swap with the rocket. A tap fires all four straight; right click braids all four in a helix onto the aim point, and what they do there depends on the warhead and the helix charge fitted. Each blast is ${TUNING.quiver.radius} m; all four on one target is a lot.`,
  },
  mgl: {
    name: 'RGL', key: '3',
    role: `Revolving 40 mm grenade launcher. ${def.mgl.magSize}-round drum, ${def.mgl.grenade!.blast} blast damage in ${def.mgl.grenade!.radius} m`,
    note: 'Press 3 again to cycle to it. Rapid semi-auto 40 mm HE grenades. Fit Sticky Bomb in Procurement: hold R to toggle HE or STICKY, and right-click to detonate every planted sticky at once.',
  },
  satchel: {
    name: 'Satchel Charge', key: '3',
    role: `Satchel charges. ${def.satchel.grenade!.blast} blast in ${def.satchel.grenade!.radius} m, always sticky, ${def.satchel.magSize} to a pack`,
    note: 'Press 3 again to cycle to it. Left click tosses a heavy sticky charge onto walls, vehicles, or enemies. Right click squeezes the remote clacker to detonate every planted charge at once. Hard on people, easy on walls: fit the Demolition charge in Procurement for buildings, or turn the pack into mines, claymores or shaped charges.',
  },
  howitzer: {
    name: '105mm Howitzer', key: '3',
    role: `Shoulder-fired 105 mm recoilless artillery. ${def.howitzer.damage} direct, ${TUNING.howitzer.blast} blast in ${TUNING.howitzer.radius} m, one in the breech`,
    note: 'Press 3 again to cycle to it. Fires a supersonic 105 mm shell that breaches Tier-3 reinforced concrete and tears through heavy armour. Right click raises the side artillery optic; brace for backblast and recoil.',
  },
  awl: {
    name: 'Awl', key: '4',
    role: `Bolt-action scout. ${def.awl.damage} damage, ${def.awl.magSize} rounds, triple damage to the head`,
    note: 'Key 4 beside the Sabot. Right click: 8x scout scope. Every shot needs the bolt closed before another. ACOG, suppressor, extended barrel, .50 Cal conversion and AP/HP in Procurement.',
  },
  furrow: {
    name: 'Furrow', key: '4',
    role: `Bolt-action service rifle. ${def.furrow.damage} damage, ${def.furrow.magSize} rounds, a body shot kills`,
    note: 'Key 4 after the Awl. Right click aims over the iron sights. Every shot needs the bolt worked. Shot dry, five go in from a strip; otherwise one round at a time. With the bayonet fitted, hold R to switch stances. Tap fire to chain stabs. Strafe left or right to slash from that side. Hold and release for a charge or heavy slash. Right-click to parry, then tap fire for an instant heavy. F still kicks.',
  },
  auger: {
    name: 'Auger', key: '4',
    role: `20 mm shells that go in and then go off. ${def.auger.damage} damage, ${def.auger.magSize} rounds, a ${def.auger.he!.radius} m blast, through ${def.auger.penetration} m of cover`,
    note: 'Key 4 beside the Sabot, the Awl and the Furrow. Every body and wall the round leaves throws a cone of fragments into whoever is behind it: shoot the cover, not the man. Telescope, bipod, tungsten core, scab rounds and a geared crank in Procurement.',
  },
  sabot: {
    name: 'Sabot', key: '4',
    role: `Sharpshooter\'s rifle firing tungsten needles. ${def.sabot.damage} damage, ${def.sabot.headshotMult}x to the head, straight through armour`,
    note: `${SLOT4_OLD ? 'Press 4 again to swap with the autocannon. ' : ''}Right click scopes; the hairs close on the point when the next dart is ready. Goes through walls up to ${PENETRATION.maxWall} m thick, ${def.sabot.penetration} m of them in all, and everyone in line, and breaks riot shields. The clip on its side shows what is left. In Procurement: three sights, burning and steering darts, an accelerator, a nine-dart clip.`,
  },
  autocannon: {
    name: 'Autocannon', key: '4',
    role: `${SLOT4_OLD ? '' : 'The upgrade: '}20 mm shell kills everything within ${TUNING.autocannon.radius} m, clips of ${def.autocannon.magSize}`,
    note: `${SLOT4_OLD ? '' : 'Comes in a weapon cache. Press 4 again to swap with the Sabot. '}Right click scopes. Bosses take ${TUNING.autocannon.bossDamage} a shell.`,
  },
  fists: {
    name: 'Fists', key: '5',
    role: 'Tap for a left jab. Hold and release for a power cross.',
    note: 'Hold with A or D for hooks, W for an overhand right, S for an uppercut. Right click guards melee. Time it to parry. Bullets get through.',
  },
  sword: {
    name: 'Sword', key: '5',
    role: BLADE_OLD
      ? `Hold left click for a three-swing chain that lunges up to ${SWORD.lunge.range} m`
      : `Hold left click for a three-swing chain that reaches about ${swordReach()} m. Running at someone, it dashes up to ${KATANA.dash.range} m`,
    note: `Right click stabs, further than a slash; in a chain it dashes at someone just out of reach. Hold it to block bullets. Combos: slash slash stab CLEAVE, slash slash slash stab TORNADO, stab stab slash FLYING SLASH, slash stab stab FLURRY. Press 5 again for the Claymore${MELEE_FOUR_ON ? ' and the other blades and clubs' : ''}.`,
  },
  greatsword: {
    name: 'Claymore', key: '5',
    role: 'Giant two-handed greatsword: slower, wider chopping arcs, heavy armour-cleaving damage, and instant bisection on contact',
    note: 'Tap left click to chain three looping chops (S + tap to thrust). Press R for a quick one-handed twirl to shake off blood. Hold left click to charge a directional heavy chop. Tap right click to parry or hold to raise a heavy guard. Combos: slash slash stab CLEAVE, slash slash slash stab WHIRLWIND, stab stab slash CLEAVE WAVE, slash stab stab IMPALE RUSH.',
  },
  knife: {
    name: 'Shiv', key: '5',
    role: `Knife. ${def.knife.damage} a cut, out in a blink, about ${reachOf('knife')} m`,
    note: `Times ${MELEE.knife.bonus!.mult} from behind, or on anyone reeling, falling or down. Right click thrusts.`,
  },
  crowbar: {
    name: 'Prybar', key: '5',
    role: `Crowbar. ${def.crowbar.damage} a blow: breaks the arm or leg it lands on, and staggers`,
    note: `Right click is an overhead blow. Goes through plate for ${MELEE.crowbar.armour!.direct} times the blow. Takes no limbs off.`,
  },
  shovel: {
    name: 'Spade', key: '5',
    role: `Shovel. Slow and wide, ${def.shovel.damage} with the face, which throws what it kills`,
    note: 'Right click swings the edge: a cut, and on the head it takes the head off.',
  },
  baton: {
    name: 'Cosh', key: '5',
    role: `Baton. ${def.baton.damage} a blow, three to a chain: it knocks people down rather than killing them`,
    note: 'Two body blows put most on the floor, one to the head does. Right click jabs.',
  },
  judge: {
    name: 'Judge', key: '6',
    role: `Revolver, ${def.judge.damage} damage, ${def.judge.magSize} shots`,
    note: 'Hold right click to charge up to three rounds and sweep the crosshair over heads to lock them (hold on one for more). Let go: it fans a headshot at each lock, the rest where you aim.',
  },
  rivet: {
    name: 'Rivet', key: '6',
    role: `Pistol. ${def.rivet.damage} damage, ${def.rivet.magSize} rounds, as fast as you can click`,
    note: `Press 6 again to swap with the Judge. Out in a blink, headshots count triple, weak past ${def.rivet.falloff!.from} m. Right click aims.`,
  },
  ultramag: {
    name: 'Ultramag', key: '6',
    role: `Heavy pistol. ${def.ultramag.damage} damage, ${def.ultramag.magSize} rounds, the hardest-hitting pistol there is`,
    note: 'Press 6 again to step to it. Every hit shoves the man it lands on, and a kill is thrown. Right click aims.',
  },
  autoraffica: {
    name: 'Autoraffica', key: '6',
    role: `Machine pistol. Three rounds of ${def.autoraffica.damage} a pull, ${def.autoraffica.magSize} in the magazine`,
    note: 'Press 6 again to step to it. Hold R to switch between burst and smart fire. In smart mode, hold left click to paint up to six heads in the cone and snap an automatic burst through each; letting go at any point cancels. Tap R reloads. Right click aims.',
  },
  sprig: {
    name: 'SPRIG', key: '6',
    role: `Service pistol. ${def.sprig.damage} damage, ${def.sprig.magSize} rounds, as fast as the finger`,
    note: 'Press 6 again to step to it. Dead accurate. The Auto Sear makes it full auto at 1,200 a minute inside a circle that opens as it fires; hold R to switch back to semi.',
  },
  tacker: {
    name: 'Tacker', key: '6',
    role: `Machine pistol. ${def.tacker.damage} damage, ${def.tacker.magSize} rounds at 1,250 rpm full auto`,
    note: `Press 6 again to step to it. Faster than the SMG up close, falls off hard past ${def.tacker.falloff!.from} m, and climbs in one hand. Fit the retracting stock to shoulder it two-handed or keep it collapsed with akimbo or a shield.`,
  },
  lance: {
    name: 'Lance', key: '7',
    role: LANCE_OLD ? 'Railgun. Hold to charge, release to fire' : 'Railgun. Tap to fire, hold for a full charge. Hold R: beam or ball',
    note: LANCE_OLD
      ? 'Pierces everything in line and severs what it touches.'
      : `Hold R to switch between beam and ball; tap R reloads. Beam: a tap goes through everyone in line and ${TUNING.lance.walls} walls, a plasma burst at each body; a full charge is two seconds of beam that vaporizes what it touches. Ball: a tap is a plasma ball, a full charge a giant one that bursts on whatever it meets. Hit any flying plasma ball with a Lance beam to detonate it in a massive combo nova.`,
  },
  buzzsaw: {
    name: def.buzzsaw.name.charAt(0) + def.buzzsaw.name.slice(1).toLowerCase(), key: '8',
    role: def.buzzsaw.burst
      ? `7.62 mm rotary cannon. Spins up to ${Math.round(1 / def.buzzsaw.interval)} rounds a second, ${def.buzzsaw.damage} damage each, and every round bursts where it lands`
      : `Minigun, spins up to ${Math.round(1 / def.buzzsaw.interval)} rounds a second`,
    note: def.buzzsaw.burst
      ? 'Right click spins it up early. You walk while it fires. Takes limbs off, and goes through nothing: for walls, press 8 again.'
      : 'Slows you while it fires. Shreds limbs one by one.',
  },
  piledriver: {
    name: 'Piledriver', key: '8',
    role: `Heavy machine gun. ${def.piledriver.damage} damage, ${def.piledriver.magSize} on the belt, ${Math.round(1 / def.piledriver.interval)} a second`,
    note: `Press 8 again to swap with the ${def.buzzsaw.name.charAt(0) + def.buzzsaw.name.slice(1).toLowerCase()}. Goes through walls, ${def.piledriver.penetration} m of them in all, and everyone in line. Takes limbs off and can burst what it kills. It kicks, and it slows you a little. Hold R for Raufoss rounds, and again for ball: each bursts where it hits and throws a cone of fragments out of the far side, through cover or through the man it hit. Tap R reloads. Right click aims.`,
  },
  metalstorm: {
    name: 'Iron Storm', key: '8',
    role: `36-barrel stacked-projectile volley gun. ${def.metalstorm.magSize} caseless rounds, electronic ignition from 600 to 1,000,000 RPM`,
    note: 'Press 8 again to cycle to it. Hold R to step the electronic fire rate: 600 RPM, 3.6K RPM, 60K RPM, or a 1M RPM hyper-volley that dumps up to 36 stacked rounds in one roar. Tap R reloads. Fit the 40mm FireStorm mod to convert the matrix to stacked 40 mm HE grenades.',
  },
  kiln: {
    name: 'Kiln', key: '9',
    role: 'Flamethrower, short range',
    note: 'Burning enemies panic and spread fire.',
  },
  stakegun: {
    name: 'Stakegun', key: '0',
    role: `Rebar stakes, ${def.stakegun.damage} damage`,
    note: 'Pins bodies and limbs to walls. Right click loads exploding bolts: one sticks in a wall or a man, beeps for a second and goes off.',
  },
  bodkin: {
    name: 'Bodkin', key: '1',
    role: `Flechette bullpup. ${def.bodkin.damage} a dart, ${def.bodkin.magSize} rounds, 3-round burst at 1,200 RPM`,
    note: 'Press 1 again to step to it. Steel darts ignore plates and riot shields, punch through cover and bleed flesh, with full damage at any range. Hold R toggles burst and semi, or switches to the over-barrel 20 mm smart airburst launcher when fitted (tap Shift while aimed to lase airburst range).',
  },
  billhook: {
    name: 'Billhook', key: '2',
    role: `Semi-auto combat shotgun. ${def.billhook.pellets} pellets of ${def.billhook.damage}, ${def.billhook.magSize}-shell tube`,
    note: 'Press 2 again to step to it. Pump damage without the pump cycle. Takes reflex, laser, extended tube, flechettes, dragon\'s breath or heavy slugs in Procurement.',
  },
  mattock: {
    name: 'Mattock', key: '2',
    role: `Giga pump shotgun. ${def.mattock.pellets} pellets of ${def.mattock.damage}, ${def.mattock.magSize}-shell tube, a slow heavy pump`,
    note: 'Press 2 again to step to it. Throws and spins men up close, a pump\'s push at range. Firing never shoves you back: it bleeds your speed and puts it into the throw. Takes slugs, rubber bullets, flash shells, dragon\'s breath, flechettes, two barrels, two forends, a walnut stock and more in Procurement.',
  },
  autoclave: {
    name: 'Bellows', key: '7',
    role: `Pressure instrument, no ammunition. A ${def.autoclave.damage}-damage shockwave that throws a room; a draw that lifts one body and carries it`,
    note: 'Press 7 again to swap with the Lance. Left click blasts everything in a short cone off its feet. Hold right click on a body, living or dead, to lift it and carry it on the crosshair; the wheel moves it nearer or further; left click throws it. Bosses, machines and Brutes are too heavy to lift.',
  },
  gaff: {
    name: 'Gaff', key: '0',
    role: `Shoulder-fired harpoon cannon. ${def.gaff.damage} damage, steel tether winch`,
    note: 'Press 0 again to swap with the Stakegun. The spear skewers a whole line of enemies to the far wall. Hold R for the grapple hook: hold left click to reel yourself to a wall or a soldier to you, release to swing, R cuts the cable. A hooked man is finished as he arrives. Shields and heavy armour are torn off a piece at a time. Reel all the way to a ledge to climb it, or to a vehicle to hijack it. Right click aims.',
  },
};

export const GRENADE_NOTE = `${TUNING.grenade.start} frags, up to ${TUNING.grenade.max}. Ammo pickups restock them. Hold to cook. Shoot one out of the air to set it off.`;

export const WEAPONS_NOTE =
  `Some keys hold more than one weapon: press the key again for the next, and each gun has its own ammo. The second comes with the first${SLOT4_OLD ? '' : ', except the autocannon, which is an upgrade in a cache'}. ` +
  `Five keys are loaded from the start. A weapon cache drops every ${DROP_POD.everyWaves === 2 ? 'second' : `${DROP_POD.everyWaves}th`} wave, marked on your HUD, ` +
  `with the next of ${CACHE_ORDER.map(id => WEAPONS[id].name).join(', ')}. A gun that runs dry hands over to the other gun on its key, or else the next one with ammo, and kills with anything on key 5 refill your last gun.`;

export interface CallInInfo {
  name: string;
  /** The input action that calls it, so the chip shows the player's own binding. */
  action: Action;
  combo: number;
  color: string;
  radius: number;
  note: string;
}

export const CALLIN_ORDER: readonly CallInId[] = ['airstrike', 'warthog', 'doorGunner', 'sentry', 'attackChopper', 'orbital', 'ac130', 'frame', 'blackSun', 'nuke'];

const callIn = (id: CallInId, name: string, action: Action, note: string): CallInInfo => ({
  name, action, note, combo: CALLIN_DEFS[id].combo, color: CALLIN_DEFS[id].color, radius: CALLIN_DEFS[id].radius,
});

export const CALLINS: Record<CallInId, CallInInfo> = {
  airstrike: callIn('airstrike', 'Airstrike', 'streak', 'A bomber walks 24 bombs across the mark, then drops one big one.'),
  warthog: callIn('warthog', 'Warthog', 'callinWarthog', '50 shells along a line. Hold the click and drag to set its heading.'),
  doorGunner: callIn('doorGunner', 'Door Gunner', 'callinDoorGunner', 'No mark needed. You take the 20 mm gun in the door of a circling helicopter until the belt or the time runs out. Its rounds burst where they land and go through roofs and walls.'),
  sentry: callIn('sentry', 'AA Sentry', 'callinSentry', 'A twin 20 mm on a drop pod. It locks onto drones and missiles and shoots them down, and leaves the ground to you. A minute on station.'),
  attackChopper: callIn('attackChopper', 'Attack Chopper', 'callinChopper', 'No mark needed. You take the gunner seat, the pilot finds the fight, and you have a cannon and rockets until they run out.'),
  orbital: callIn('orbital', 'Orbital Lance', 'callinOrbital', 'A burning beam you steer. It narrows until it vaporizes, then detonates.'),
  ac130: callIn('ac130', 'AC-130', 'callinAc130', 'A gunship circles the mark for two minutes and shells it while you fight.'),
  frame: callIn('frame', 'Distraint Frame', 'callinFrame', 'No mark needed. A heavy Bureau walker drops beside you and stays on the field until destroyed (4000 HP). E enters and exits at any time; rotary, 40 mm, lock-on pod, jump jets, stomp, and wide melee sweeps.'),
  blackSun: callIn('blackSun', 'Black Sun', 'callinBlackSun', 'Drags enemies and corpses in, then implodes.'),
  nuke: callIn('nuke', 'Tactical Nuke', 'callinNuke', 'Six seconds of siren, then it whites out the map.'),
};

export const CALLIN_NOTE = 'Your combo earns each one and is not spent. Press its key to aim, click to confirm, right click to cancel. The ring on the floor is the true blast.';

export interface PerkInfo {
  name: string;
  color: string;
  trigger: string;
  reward: string;
}

const perk = (id: PerkId, name: string, trigger: string, reward: string): PerkInfo =>
  ({ name, trigger, reward: `${EFFECTS[id].seconds} s. ${reward}`, color: EFFECTS[id].color });

/** A v2 streak implant's row, read off its card; the card's text already says how long it lasts. */
const implantPerk = (id: StreakImplantId & PerkId): PerkInfo =>
  ({ name: IMPLANTS[id].name, trigger: IMPLANTS[id].trigger, reward: IMPLANTS[id].does, color: IMPLANTS[id].color });

const within = (w: { need: number; span: number }, what: string) => `${w.need} ${what} in ${w.span} s`;
const comboAt = (id: PerkId) => {
  const rung = COMBO_PERKS.find(p => p.perk === id);
  return rung ? `Combo ${rung.at}` : 'Off';
};

export const PERKS: Record<PerkId, PerkInfo> = {
  bloodthirst: perk('bloodthirst', 'Blood Thirst', within(WINDOWS.bloodthirst, 'kills'), `${STACK.damage.bloodthirst}x damage, bottomless mags, double pellets`),
  hellfire: perk('hellfire', 'Hellfire', within(WINDOWS.hellfire, 'kills'), 'Explosive rounds, huge instakill rockets'),
  berserk: perk('berserk', 'Berserk', comboAt('berserk'), `${STACK.damage.berserk}x damage, ${STACK.fireRate.berserk}x fire rate, ${STACK.speed.berserk}x speed, akimbo, no damage taken`),
  chainStorm: perk('chainStorm', 'Chain Storm', comboAt('chainStorm'), 'Every kill arcs lightning'),
  adrenaline: perk('adrenaline', 'Adrenaline', within(WINDOWS.adrenaline, 'melee kills'), `+${STACK.adrenalinePerStack * 100}% speed, stacks to 3`),
  slowmo: perk('slowmo', 'Slowmo', within(WINDOWS.slowmo, 'headshots'), 'The world at quarter speed, you at full speed'),
  butcher: implantPerk('butcher'),
  skyfall: perk('skyfall', 'Skyfall', `${within(WINDOWS.skyfall, 'kills')}, off the ground for ${STYLE_GATE.hangTime} s or more`, 'Unlimited air dashes, explosive slam'),
  chainReaction: perk('chainReaction', 'Chain Reaction', `${CHAIN_REACTION_KILLS} kills from one blast, not under Hellfire`, 'Enemies explode when they die'),
  overdrive: perk('overdrive', 'Overdrive', `${within(WINDOWS.overdrive, 'kills')} above ${OVERDRIVE_MIN_SPEED} m/s`, `Damage rises with speed, up to ${STACK.overdriveMaxDamage}x`),
  geneva: perk('geneva', 'Geneva Suggestion', 'The Outpost: kill someone who surrendered', `+${STACK.genevaDamagePerStack * 100}% damage and +${STACK.genevaFireRatePerStack * 100}% fire rate a stack, up to ${EFFECTS.geneva.maxStacks}`),
  // Implants v2 streak implants: name, trigger and effect come from their implant card (progression/implants.ts).
  interrogator: implantPerk('interrogator'),
  diveBomber: implantPerk('diveBomber'),
  frenzy: implantPerk('frenzy'),
  demolitions: implantPerk('demolitions'),
  executioner: implantPerk('executioner'),
  deadeye: implantPerk('deadeye'),
  reputation: implantPerk('reputation'),
  rampage: implantPerk('rampage'),
  unseen: implantPerk('unseen'),
  momentum: implantPerk('momentum'),
  squadLeader: implantPerk('squadLeader'),
  coldFront: implantPerk('coldFront'),
  switchback: implantPerk('switchback'),
  repoMan: implantPerk('repoMan'),
  liveWire: implantPerk('liveWire'),
};

export const PERK_NOTE = `Butcher, Skyfall, Chain Reaction and Overdrive are style perks. Their starts are spaced ${STYLE_GATE.spacing} s apart. Each rearms in ${STYLE_GATE.rearm} s at Mk I, 25 s at Mk II and 20 s at Mk III.`;

const power = (id: PowerupId, name: string, note: string) => ({ name, note, color: EFFECTS[id].color });

export const POWERUPS: Record<PowerupId, { name: string; color: string; note: string }> = {
  quad: power('quad', 'Quad', `${STACK.damage.quad}x damage`),
  haste: power('haste', 'Haste', `${STACK.speed.haste}x speed and fire rate`),
  vampire: power('vampire', 'Vampire', 'Kills heal you'),
  ricochet: power('ricochet', 'Ricochet', 'Bullets bounce'),
  shock: power('shock', 'Shock Rounds', 'Hits arc between enemies'),
  ghost: power('ghost', 'Ghost', 'Enemies lose you past 15 m'),
  magnet: power('magnet', 'Magnet', 'Pickups fly to you'),
  regen: power('regen', 'Regen', 'Fast health and ammo'),
  frostNova: power('frostNova', 'Frost Nova', 'One use. Freezes enemies, and frozen bodies shatter'),
  timeWarp: power('timeWarp', 'Time Warp', `One use. ${EFFECTS.timeWarp.seconds} s of slow-mo`),
};

export const POWERUP_NOTE = 'Capsules appear on a schedule, marked on your HUD, and last 15 s once taken.';

export const PICKUP_GUIDE: readonly { name: string; note: string }[] = [
  { name: 'Stim', note: `One more stim to carry, up to ${STIM.max}. Kills drop these. Each heals ${STIM.heal} and takes a second to inject; health also regenerates after ${MOVE.regenDelay} s without a hit` },
  { name: 'Armor', note: `+${PICKUP.armor}. Takes two thirds of every hit` },
  { name: 'Ammo', note: `${PICKUP.ammo * 100}% of every reserve and a grenade` },
  { name: 'Mega Health', note: `+${MEGA.heal}, past your maximum. Respawns on the map` },
  { name: 'Heavy Armor', note: `+${PICKUP.heavyArmor}. Respawns on the map` },
];

/** Combo rewards in ladder order, for the "next" line under the combo counter. */
export const LADDER: readonly { combo: number; name: string; color: string }[] = [
  { combo: 8, name: 'Airstrike', color: CALLINS.airstrike.color },
  { combo: 12, name: 'Warthog', color: CALLINS.warthog.color },
  { combo: 15, name: 'Berserk', color: PERKS.berserk.color },
  { combo: 18, name: 'Door Gunner', color: CALLINS.doorGunner.color },
  { combo: 20, name: 'AA Sentry', color: CALLINS.sentry.color },
  { combo: 22, name: 'Attack Chopper', color: CALLINS.attackChopper.color },
  { combo: 25, name: 'Orbital Lance', color: CALLINS.orbital.color },
  { combo: 28, name: 'AC-130', color: CALLINS.ac130.color },
  { combo: 30, name: 'Chain Storm', color: PERKS.chainStorm.color },
  { combo: 35, name: 'Distraint Frame', color: CALLINS.frame.color },
  { combo: 40, name: 'Black Sun', color: CALLINS.blackSun.color },
  { combo: 50, name: 'Tactical Nuke', color: CALLINS.nuke.color },
];

export const ENEMY_NAMES: Record<EnemyId, string> = {
  husk: 'Husk', trooper: 'Trooper', gunner: 'Gunner', brute: 'Brute', stalker: 'Stalker', rocketeer: 'Rocketeer',
  sniper: 'Sniper', riot: 'Riot', leaper: 'Leaper', bomber: 'Bomber', burner: 'Burner', warden: 'Warden',
  skitter: 'Skitter', drone: 'Drone', juggernaut: 'Juggernaut', titan: 'Titan',
  spitter: 'Bile Spitter', hound: 'Slag Hound', butcher: 'Hook Butcher', bloater: 'Vat Bloater',
  clone_haywire: 'Haywire Clone', howler: 'Static Howler', lurker: 'Pipe Lurker',
  turned_bailiff: 'Turned Bailiff', damaged_titan: 'Damaged Titan', misprint: 'The Misprint', remainder: 'The Remainder',
  elite_trooper: 'Elite Rifleman', elite_gunner: 'Elite Breacher', elite_smg: 'Elite SMG Trooper', elite_lmg: 'Elite Machine Gunner',
  elite_brute: 'Elite Heavy Gunner', elite_rocketeer: 'Elite Ordnance', elite_sniper: 'Elite Marksman', elite_riot: 'Elite Bulwark',
  elite_warden: 'Elite Corpsman', elite_flamer: 'Elite Pyrotech', elite_advisor: 'Advisor',
};

/**
 * In order of arrival. `wave` is the first wave each one appears in on the standard rules, from ROSTER in enemies/rules.ts.
 * The Guide documents the standard, ranked game; the Crucible rules screen shows a custom one.
 */
export const ENEMY_GUIDE: readonly { id: EnemyId; wave: number; role: string; tip: string }[] = [
  { id: 'husk', wave: 1, role: 'Melee swarm', tip: 'Slow. The danger is the crowd. Herd them into a line and blow them up.' },
  { id: 'trooper', wave: 1, role: 'Ranged', tip: 'Bursts inside 30 m and backs away under 13. Keep moving and it misses.' },
  { id: 'gunner', wave: 2, role: 'Close ranged', tip: 'Shotgun inside 13 m. Kill it on the way in.' },
  { id: 'bomber', wave: 3, role: 'Suicide', tip: 'Runs at you with a fuel tank. Shoot the tank and it takes the pack with it.' },
  { id: 'turned_bailiff', wave: 3, role: 'Ranged', tip: 'A Bailiff from Tallow the rot got to. Still fires bursts and still takes cover.' },
  { id: 'brute', wave: 4, role: 'Heavy', tip: 'Minigun and armour plates. Shoot the plates off. Running into one stops you dead.' },
  { id: 'juggernaut', wave: 5, role: 'Mini-boss', tip: 'Charges and slams. Armour comes off in stages. Dodge the charge.' },
  { id: 'hound', wave: 5, role: 'Fast melee', tip: 'Low, quick, in packs. Pounces from 9 m. Aim low.' },
  { id: 'stalker', wave: 6, role: 'Elite', tip: 'The one fast enemy. Dodges sideways when aimed at. Use blast or the sword.' },
  { id: 'spitter', wave: 6, role: 'Artillery', tip: 'Lobs acid that keeps burning on the floor. Keep moving. The sac on its back bursts.' },
  { id: 'rocketeer', wave: 7, role: 'Area denial', tip: 'Rockets from 56 m. Shoot the backpack.' },
  { id: 'skitter', wave: 8, role: 'Machine swarm', tip: 'Spider mine. Pop it at range.' },
  { id: 'bloater', wave: 8, role: 'Heavy', tip: 'Slow, and its belly bursts when it dies. Kill it away from you, close to its friends.' },
  { id: 'leaper', wave: 9, role: 'Ambush', tip: 'Clings to walls and pounces. Look up.' },
  { id: 'titan', wave: 10, role: 'Boss', tip: 'Every 10 waves. Shoot off the arms to stop attacks, the legs to drop it.' },
  { id: 'lurker', wave: 10, role: 'Ambush', tip: 'Climbs the walls and drops on you, as the Leaper does. Shoot it off the wall.' },
  { id: 'riot', wave: 11, role: 'Frontal shield', tip: 'Flank it, or shoot off the shield arm.' },
  { id: 'sniper', wave: 12, role: 'Long range', tip: 'The laser shows the shot charging. Break the line.' },
  { id: 'howler', wave: 12, role: 'Support', tip: 'Shields the crowd around it and hangs back. Its head bursts. Kill it first.' },
  { id: 'drone', wave: 13, role: 'Flyer', tip: 'Hovering gun. It falls and crashes when shot.' },
  { id: 'burner', wave: 14, role: 'Zone', tip: 'Flamethrower inside 10 m. Its tank explodes.' },
  { id: 'butcher', wave: 14, role: 'Heavy', tip: 'Hook and cleaver. Lunges in from 16 m and knocks you back. Its chest bursts.' },
  { id: 'warden', wave: 15, role: 'Support', tip: 'A shield technician. Throws bubbles over whoever stands beside him. Kill him first and they all go down.' },
];

export const ENEMY_NOTE = 'Bumping a body costs nothing: every hit you take is a telegraphed attack. Maimed enemies keep coming, so finish them. With three left in a wave they all show on your HUD. ' +
  `The sonar ping shows every enemy through walls for ${SONAR.reveal} s, every ${SONAR.cooldown} s, or every ${SONAR.lastCooldown} s with ${SONAR.lastEnemies} or fewer left. Sonar is the issued brain chip on its key; the shop sells Thermal, Focus and a second brain chip slot (hold the key to change brain chips).`;

/** `action` shows the player's own key. `keys` is for anything that is not one key. */
export const MOVEMENT_GUIDE: readonly { action?: Action; keys?: string; name: string; body: string }[] = [
  { keys: 'WASD', name: 'Run', body: `No sprint key. You run at ${MOVE.runSpeed} m/s, planted and precise.` },
  { action: 'jump', name: 'Bunny hop', body: 'Time a jump to the landing and you keep your speed. Miss it and you stumble. Settings has a hold-to-hop option.' },
  { keys: 'W + A or D', name: 'Air strafe', body: 'In the air, strafe and turn the mouse the same way to gain speed, up to about 27 m/s.' },
  { action: 'jump', name: 'Double jump', body: 'Jump again in the air. Your speed swings toward the keys you hold.' },
  { action: 'dash', name: 'Dash', body: `${MOVE.dashCharges} charges, ${MOVE.dashRecharge} s each. A burst in the direction of your keys that also stops a fall. Jump out of it to keep more speed.` },
  { action: 'melee', name: 'Kick chain', body: 'When a kick lands, kick again. A different kick each time hits harder. At a man you sent flying, it runs him down.' },
  { action: 'melee', name: 'Keep him up', body: 'Hold back and kick to pop him up. Kick with left and right in turn to keep him there, then let go of the keys and kick to send him.' },
  { action: 'melee', name: 'Heel drop', body: 'Hold back and kick twice to pop him up and spike him down. Hold forward and kick for the spinning back kick. It also comes third in any chain.' },
  { action: 'melee', name: 'Chained knee', body: 'Pop him up, jump, then hold back and kick. In a chain the flying knee slows time and sends him much further. With the katana out, kick again to cut him.' },
  { action: 'slide', name: 'Slide', body: 'Boosts on entry and runs faster downhill. Jump out and keep the speed.' },
  { action: 'slide', name: 'Landing roll', body: 'Tap as your feet touch down to roll through it and come up faster. The harder the fall, the more speed. Hold to slide instead.' },
  { action: 'slide', name: 'Ground slam', body: 'Drop hard in midair. Jump on a short slam to bounce. After a big drop, dash to stand up early.' },
  { action: 'jump', name: 'Vault', body: 'Run at low cover and jump close to it. Tap jump or dash on the way over to launch from the far side.' },
  { action: 'forward', name: 'Mantle', body: 'Jump toward a ledge and hold forward. Steer as you crest, or hold slide on the way up to slide out.' },
  { action: 'forward', name: 'Wall run', body: 'Jump diagonally into a long wall. Hold forward and steer into it. Look up to climb as you run. Keep strafing into the wall to follow it round a corner. Jump off when your boots slip.' },
  { action: 'forward', name: 'Wall climb', body: 'Jump straight at a wall. Hold forward to climb and cling. Add a strafe after the first step to run along it.' },
  { action: 'jump', name: 'Wall kick', body: 'Jump off the wall to push away. Chain between opposing walls and keep your double jump.' },
  { action: 'slide', name: 'Ledge grab', body: 'Hold near a lip to hang. Strafe to shimmy, look up to peek, or release and move forward to climb over.' },
  { action: 'jump', name: 'Ledge leap', body: 'Look high to leap up, strafe to leap across, or face away to jump out. Tap crouch again to let go.' },
  { action: 'forward', name: 'Pipe climb', body: 'Jump at a narrow post. Move forward to pull up and over onto the top of it. Crouch to slide down, jump to kick off.' },
  { keys: 'A or D', name: 'Pole spin', body: 'Hold a strafe on a post to swing round it and pick up speed. Jump to fling off the way you are going.' },
  { action: 'jump', name: 'Perch', body: 'On top of a post you stay put and can shoot all round. Jump to leap where you look, crouch to slide back down.' },
  { action: 'jump', name: 'Springboard', body: 'Jump as you reach an enemy to spring over them. Chain across a crowd without spending your air jump.' },
];

/** Readable names for damage sources that are not a weapon or an enemy. */
const SOURCE_NAMES: Readonly<Record<string, string>> = {
  // The swordsmen's blows (enemies/outpost/overtime/bosses/duel/numbers.ts).
  duel_retainer_cut: 'The Retainer', duel_retainer_thrust: 'The Retainer', duel_retainer_over: 'The Retainer', duel_retainer_draw: 'The Retainer',
  duel_retainer_leap: 'The Retainer', duel_retainer_wave: 'The Retainer', duel_incumbent_sweep: 'The Incumbent', duel_incumbent_over: 'The Incumbent',
  duel_incumbent_thrust: 'The Incumbent', duel_incumbent_charge: 'The Incumbent', duel_incumbent_boot: 'The Incumbent',
  duel_incumbent_pommel: 'The Incumbent', duel_incumbent_quake: 'The Incumbent', duel_turned: 'Your own rocket, returned',
  airstrike: 'Airstrike', warthog: 'Warthog', orbital: 'Orbital Lance', black_sun: 'Black Sun', nuke: 'Tactical Nuke',
  ac130_25mm: 'AC-130 25mm', ac130_40mm: 'AC-130 40mm', ac130_105mm: 'AC-130 105mm', ac130_hellfire: 'AC-130 Hellfire',
  sentry: 'AA Sentry', chain_storm: 'Chain Storm', chain_reaction: 'Chain Reaction', skyfall: 'Skyfall', slam: 'Ground slam',
  kickKnee: 'Ground knee', kickAxe: 'Axe kick', kickSpin: 'Spinning back kick', kickLift: 'Roundhouse', kneeSolo: 'Flying knee',
  satchel_mine: 'Anti-personnel mine', satchel_claymore: 'Claymore mine', satchel_shaped: 'Shaped charge', satchel_tankmine: 'Anti-tank mine', satchel_ied: 'IED',
  grenade: 'Frag', sword_finisher: 'Sword finisher', sword_deflect: 'Deflected shot', sword_ricochet: 'Ricocheted shot', sword_parry: 'Parried shot', drop_pod: 'Drop pod',
  sword_stab: 'Sword stab', sword_heavy: 'Heavy slash', sword_cleave: 'Cleave', sword_tornado: 'Tornado', sword_wave: 'Flying slash', sword_flurry: 'Flurry',
  greatsword_stab: 'Claymore thrust', greatsword_heavy: 'Claymore chop', greatsword_cleave: 'Executioner cleave', greatsword_tornado: 'Whirlwind', greatsword_wave: 'Cleave wave', greatsword_flurry: 'Impale rush',
  greatsword_deflect: 'Deflected shot', greatsword_ricochet: 'Ricocheted shot', greatsword_parry: 'Parried shot',
  barrel: 'Barrel', tank: 'Tank', lava: 'Lava', crusher: 'Crusher', electric: 'Electric floor',
  carrier_destroyed: 'USS Sovereign Sunk', enemy_aam: 'Bandit Air-to-Air Missile', enemy_jet_gun: 'Bandit Cannon',
  carrier_ciws: 'Carrier CIWS', carrier_sam: 'Carrier SeaRAM SAM',
};

export function sourceName(source: string): string {
  return WEAPONS[source as WeaponId]?.name ?? ENEMY_NAMES[source as EnemyId] ?? SOURCE_NAMES[source] ?? source.replace(/_/g, ' ');
}

export const CONTROLS_NOTE =
  `Speed pays: your score multiplier steps up at ${SCORE.speedTiers.slice(1).map(t => t[0]).join(', ')} m/s, ` +
  `and ${WINDOWS.overdrive.need} kills in ${WINDOWS.overdrive.span} s above ${OVERDRIVE_MIN_SPEED} m/s set off Overdrive.`;

export const SLIDE_NOTE = 'Use C to slide. On Windows and Linux Ctrl+W closes the tab and no page can stop it, so Ctrl is risky while you hold W.';

/** Rebindable actions, in the groups the settings screen and the guide show them. */
export const KEY_GROUPS: readonly { title: string; rows: readonly [Action, string][] }[] = [
  {
    title: 'Move',
    rows: [
      ['forward', 'Forward'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'],
      ['jump', 'Jump'], ['dash', 'Dash'], ['slide', 'Slide and slam'],
    ],
  },
  {
    title: 'Fight',
    rows: [
      ['fire', 'Fire'], ['aim', 'Aim and alt fire'], ['reload', 'Reload'], ['melee', 'Kick / Head stomp'],
      ['grenade', 'Grenade'], ['stim', 'Use stim'], ['sonar', 'Brain chip (hold: next)'], ['weaponLast', 'Last weapon'], ['weaponNext', 'Next weapon'], ['weaponPrev', 'Previous weapon'],
      ['dropWeapon', 'Drop weapon (a friend takes it with E)'],
    ],
  },
  {
    title: 'Call in',
    rows: [
      ['streak', 'Airstrike'], ['callinWarthog', 'Warthog'], ['callinDoorGunner', 'Door Gunner'], ['callinChopper', 'Attack Chopper'], ['callinOrbital', 'Orbital Lance'],
      ['callinAc130', 'AC-130'], ['callinBlackSun', 'Black Sun'], ['callinNuke', 'Tactical Nuke'],
      ['callinSentry', 'AA Sentry'], ['callinFrame', 'Distraint Frame'], ['scoreboard', 'Run stats'],
      ['showMarkers', 'Show objective markers (tap or hold)'],
      ['vehicleVision', 'Vehicle enemy vision (default: V, or I in Frame)'],
      ['nextWave', 'Next wave now (Defense, Crucible shop; co-op: ready up)'],
      ['ping', 'Co-op only: mark a spot for the team'],
    ],
  },
];

/** From docs/CREDITS.md. CC BY 3.0 asks for the author, the licence and word of the changes wherever the game goes. */
export const CREDITS: readonly { who: string; what: string; licence: string }[] = [
  { who: 'Mike Koenig', what: 'Gore, blood and body sounds, through SoundBible', licence: 'CC BY 3.0' },
  { who: 'Kenney', what: 'Impact Sounds: footsteps and impacts', licence: 'CC0 1.0' },
  { who: 'AngryFlash, Ploor, SoundMaster13, Vladimir', what: 'Further sounds, through SoundBible', licence: 'Public domain' },
];

export const CREDITS_NOTE = 'All of these sounds were changed: cut, pitched, layered, filtered and re-encoded. CC BY 3.0 is at creativecommons.org/licenses/by/3.0. Everything else is original to the game or synthesized at load.';
