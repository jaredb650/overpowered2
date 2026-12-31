/**
 * The Crucible's shop (docs/proposals/weapons-update.md, section 10): every number and every line of its copy. No three.js, so
 * the tests and the menu read it as the runtime does. The Crucible pays Outpost Defense's kill and wave rates (defense/data.ts);
 * Endless Humans pays its own (`ENDLESS_PAY`). Both keep Outpost Defense's rule on whose kills pay.
 *
 * In every endless survival game but Outpost Defense (`SHOP_CONTRACTS`) the weapon caches stop: the guns they brought are sold here
 * instead, each from a wave on, roughly where its cache used to land (progression's CACHE_ORDER, one every second wave), and the
 * Lance last. Every other player weapon is listed too, so the catalogue is the whole arsenal: the issued guns as issued.
 */
import { MISSION_ID } from '../../campaign/select';
import { ON_RANGE } from '../../core/devflags';
import type { ModId, WeaponId } from '../../core/gameplay';
import type { ContractId } from '../data';
import { FINAL_WAVE } from '../../enemies/commander/adaptations';
import { OT_KILL_CREDITS } from '../../enemies/outpost/overtime/plan';
import { isOvertimeRound } from '../../progression/overtime';
import { ACTIVE } from '../select';
import { killPay, wavePay } from '../defense/data';
import { survivalLoadout } from '../loadouts';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

/**
 * The endless survival games that sell their guns from a supply pod: the Crucible and Endless Humans. Outpost Defense
 * (`defense`) has its own shops, and the Campaign and Foreclosure are missions.
 */
export const SHOP_CONTRACTS: readonly ContractId[] = ['crucible', 'outpost', 'rooftop', 'badlands', 'endless_war', 'proving_ground'];

/**
 * This page sells its guns: one of `SHOP_CONTRACTS`' own games, not a mission, the range or a sandbox. `?shop=0` brings the
 * weapon caches back.
 */
export const SHOP_ON: boolean =
  query !== null && ((SHOP_CONTRACTS.includes(ACTIVE.def.id) && MISSION_ID === null) || ACTIVE.def.training === true) && !ON_RANGE
  && !query.has('sandbox') && query.get('shop') !== '0';

/** Retraining's shop, Endless War's FOB Procurement Pod, and The Sandbox: open anytime with every row released. */
export const SHOP_ANYTIME: boolean =
  ACTIVE.def.training === true || ACTIVE.def.id === 'endless_war' || ACTIVE.def.id === 'proving_ground';

/**
 * The free shop: every price reads 0 and nothing is charged (the price data itself is never changed). Only The Sandbox, where the
 * shop is terminal 1 at the hub and no supply pod drops (docs/notes/proving-ground.md). One switch, read by the price display
 * (`priceOf`), the afford check (rules.ts) and the deduction (index.ts).
 */
export const shopFreeFor = (contract: ContractId): boolean => contract === 'proving_ground';
export const SHOP_FREE: boolean = shopFreeFor(ACTIVE.def.id);

/** What a ware costs on this page: its price, or 0 in the free shop. */
export const priceOf = (w: Ware, free = SHOP_FREE): number => (free ? 0 : w.price);

/**
 * Seconds of a break with the shop on, at least: the supply pod takes about 6 s to land and open (progression's DROP_POD), and then
 * there has to be time to run to it, up to 110 m (`SUPPLY.far`), and shop. The Crucible's own 8 s break would never reach it. L ends a
 * break early, as in Outpost Defense.
 */
export const SUPPLY_BREAK = 25;

/** A boss's kill on top of the ordinary pay: a Juggernaut or a Titan is a wave's work. */
export const BOSS_PAY = 300;

/**
 * Endless Humans' pay. Ten waves of men who shoot back, against the Crucible's thirty-odd bodies a wave, and every lock lands by
 * the ninth break, so a man pays double and a cleared wave pays `wave` times its number: poor for the first breaks, a gun of
 * choice by the fifth, the Lance within reach by the ninth (economy.test.ts walks the curve for a decent and a weak player).
 */
export const ENDLESS_PAY = { kill: 20, headshot: 10, wave: 160 } as const;

/**
 * Credits for one kill in `contract`, in `wave`. Endless Humans' Overtime (past `FINAL_WAVE`) pays a kill `OT_KILL_CREDITS`
 * (section 2.8 of docs/proposals/endless-humans-overtime.md); the headshot's extra is unchanged.
 */
export const killPayIn = (contract: ContractId, headshot: boolean, wave = 0): number =>
  contract === 'outpost' || contract === 'rooftop' || contract === 'endless_war'
    ? (isOvertimeRound(contract, wave) ? OT_KILL_CREDITS : ENDLESS_PAY.kill) + (headshot ? ENDLESS_PAY.headshot : 0)
    : killPay(headshot);
/** Credits for clearing `wave` in `contract`. Endless Humans' round pay stops growing at round 10's 1,600 (Overtime is flat). */
export const wavePayIn = (contract: ContractId, wave: number): number =>
  contract === 'outpost' || contract === 'rooftop' || contract === 'endless_war'
    ? ENDLESS_PAY.wave * (contract === 'outpost' ? Math.min(wave, FINAL_WAVE) : wave)
    : wavePay(wave);

/**
 * The wave a ware's catalogue lock lands on in `contract`. The Crucible is endless and keeps the catalogue's locks. Endless Humans
 * ends at `FINAL_WAVE` (the Commander comes down himself), so the last break to shop in is after the wave before it: every lock is
 * halved, rounded up, and capped there. Every shop ware (weapon, mod, implant, slot, chip) reads its lock through this.
 */
export const lockWave = (contract: ContractId, wave: number): number =>
  contract === 'outpost' ? Math.min(FINAL_WAVE - 1, Math.ceil(wave / 2)) : wave;

export interface Ware {
  /** Credits. 0: issued, never sold. */
  price: number;
  /** The wave that has to be cleared before it is sold. 0: from the start. */
  wave: number;
  /** The catalogue's line. */
  lore: string;
}

/**
 * Every player weapon, in the menu's order: for sale by the wave it waits for, then the run's starting guns, which are issued (price
 * 0, never sold). The Shiv, Cosh, Prybar and Spade are listed only where they are in play (`?melee=four`, weapons/families.ts).
 */
const WEAPON_CATALOGUE: Readonly<Partial<Record<WeaponId, Ware>>> = {
  knife: {
    price: 250, wave: 1,
    lore: 'A short knife for the contractor who likes to be close enough to apologise. Works best from behind, like most Council policy.',
  },
  gimlet: {
    price: 450, wave: 1,
    lore: 'A carbine with a four-power sight, so you can read the name tag before you file it. Supplied suppressed: the Council prefers its incidents quiet.',
  },
  rivet: {
    price: 350, wave: 2,
    lore: 'Compact, semi-automatic and inexpensive, like the contractor. It does nothing else, which is also like the contractor.',
  },
  judge: {
    price: 600, wave: 2,
    lore: 'Six chambers, one opinion. The Judge has never been overturned on appeal, chiefly because nobody has survived to file one.',
  },
  baton: {
    price: 300, wave: 3,
    lore: 'Puts people on the floor without quite finishing them, which makes them a bounty rather than a statistic. The Council accepts both.',
  },
  autocannon: {
    price: 1800, wave: 4,
    lore: 'Twenty millimetres of shoulder-fired dispute resolution. The recoil is a feature. Please brace against something the Council does not own.',
  },
  crowbar: {
    price: 450, wave: 5,
    lore: 'Opens crates, doors and kneecaps. For the purposes of this tool, plate armour is a door.',
  },
  deuce: {
    price: 1400, wave: 6,
    lore: 'Two barrels, because one was occasionally not enough and three failed the fire inspection. Reloading is left as an exercise for the contractor.',
  },
  shovel: {
    price: 500, wave: 7,
    lore: 'For the work and for afterwards. The edge takes heads off, and the face throws what it kills, which saves on digging.',
  },
  buzzsaw: {
    price: 2600, wave: 8,
    lore: 'Six barrels and an electric motor. Ammunition is billed by the second, and the motor resents being let go.',
  },
  kiln: {
    price: 2200, wave: 10,
    lore: 'Napalm by the hose, for areas the Council has already written off. Do not point it at assets. Everything is an asset until it is on fire.',
  },
  stakegun: {
    price: 2000, wave: 12,
    lore: 'Fires a steel stake, which stays in. The exploding kind also stays in, briefly. Not for use near anything you would miss.',
  },
  autoraffica: {
    price: 2100, wave: 12,
    lore: 'Three-round bursts through a shrouded, weighted barrel built for urban compliance. Hold R for smart mode, hold the trigger to paint every head in the ring, and let the pistol work its way through the list.',
  },
  tacker: {
    price: 950, wave: 4,
    lore: 'Thirty rounds in the grip at twelve hundred and fifty a minute, shipped with its twin-rod stock pinned shut so you can run it one-handed. A bullet hose for hallways; past twenty metres, Procurement advises sending a letter instead.',
  },
  sprig: {
    price: 700, wave: 3,
    lore: 'A plain polymer service pistol. Seventeen rounds, no safety catch to forget and no opinions. The Council has issued four million of them and received no complaints from either end.',
  },
  ultramag: {
    price: 1200, wave: 4,
    lore: 'The hardest-hitting pistol in the catalogue, for when the argument has to end in one sentence. The slide is polished so the last thing they see is themselves.',
  },
  piledriver: {
    price: 3200, wave: 16,
    lore: 'A heavy machine gun for carrying, by people who stopped asking whether they should. Each round is about the size of a decision you cannot take back.',
  },
  lance: {
    price: 4500, wave: 18,
    lore: 'Directed energy for the senior contractor. Targets are not so much killed as removed from the records, the floor and the air.',
  },
  smg: {
    price: 350, wave: 1,
    lore: 'A submachine gun, paperwork and life insurance are available separately. Only the submachine gun is guaranteed to work.',
  },
  harrow: {
    price: 700, wave: 2,
    lore: 'A battle rifle with no respect for cover. The Council considers a fair chance an optional expense.',
  },
  shotgun: {
    price: 600, wave: 1,
    lore: 'Several opinions per pull, all delivered at once and at conversational range. The pump is the pause for reflection.',
  },
  thresher: {
    price: 1000, wave: 3,
    lore: 'A drum-fed shotgun for contractors who found the pump too contemplative. It climbs as it fires. So does the invoice.',
  },
  rocket: {
    price: 1500, wave: 4,
    lore: 'The Council\'s insurers asked that it be listed as a last resort. It is listed here as a first one.',
  },
  quiver: {
    price: 2400, wave: 8,
    lore: 'Four missiles that find their own way to the target, which is more than the Council expects of its contractors.',
  },
  mgl: {
    price: 1900, wave: 6,
    lore: 'A six-chamber revolving 40 mm grenade launcher. Six hollow thoomps in quick succession, after which whatever was behind the wall is mostly on the ceiling.',
  },
  satchel: {
    price: 1400, wave: 3,
    lore: 'Canvas-wrapped demolition charges with a handheld clacker. Toss, stick, step back, and let the Council bill the structural repairs to the previous tenant.',
  },
  howitzer: {
    price: 2800, wave: 8,
    lore: 'A 105 mm field piece cut down until one contractor can shoulder it, provided they do not stand behind anyone they like. Breaches reinforced concrete, heavy armour, and most municipal zoning bylaws.',
  },
  flail: {
    price: 1600, wave: 7,
    lore: 'A light machine gun, light in the sense that one contractor can carry it and nobody else will. A hundred rounds a box. The Council bills the suppression separately.',
  },
  awl: {
    price: 950, wave: 2,
    lore: 'Five rounds and a bolt you operate yourself. The Council has identified the missing automation as a saving.',
  },
  furrow: {
    price: 1100, wave: 3,
    lore: 'A service rifle from a war the Council no longer holds the paperwork for. Five rounds, a bolt and a wooden stock. Reissued on the grounds that it was already paid for.',
  },
  auger: {
    price: 2600, wave: 8,
    lore: 'An anti-tank rifle from a war the Council did not attend. It weighs as much as a clerk and files fewer complaints. Each shell enters the premises first and goes off second, in accordance with the order of business.',
  },
  sabot: {
    price: 1800, wave: 6,
    lore: 'Darts through armour, through walls and through whatever the walls were for. Supplied with the Council\'s condolences to the walls.',
  },
  metalstorm: {
    price: 2600, wave: 12,
    lore: 'Thirty-six stacked barrels, zero moving parts, and a dial that goes to a million rounds a minute. The Council bills the ammunition by the cubic metre.',
  },
  sword: {
    price: 250, wave: 0,
    lore: 'Issued because the blade, unlike the ammunition, is not billed. It stops bullets, which the Council regards as a perk rather than a benefit.',
  },
  greatsword: {
    price: 900, wave: 4,
    lore: 'A five-foot highland claymore issued for corridors where surgical precision is an administrative delay. Swings wide, cleaves straight through plate, and separates occupants on contact without ceremony.',
  },
  shear: {
    price: 1150, wave: 5,
    lore: 'A delayed-blowback hyperburst rifle with a canted magazine and a pulley inside the receiver. Two rounds leave at eighteen hundred a minute before the recoil arrives; Procurement has classified the second round as complimentary.',
  },
  bodkin: {
    price: 1500, wave: 8,
    lore: 'A bullpup flechette rifle firing steel darts in three-round bursts at twelve hundred a minute. Plates and riot shields do not slow it down, and neither does the man behind them.',
  },
  billhook: {
    price: 1800, wave: 9,
    lore: 'Semi-automatic twelve-gauge with an eight-shell tube and a folding hook stock. All of the pump\'s persuasion, none of the pause for reflection.',
  },
  mattock: {
    price: 2000, wave: 8,
    lore: 'Built from anti-aircraft barrels the Council declined to accept, on the grounds that they were too large. Each shell is forty pellets wide and addresses a crowd the way a memo addresses a department: all at once, and nobody is spared on account of standing at the back. The pump is a pause for recovery.',
  },
  autoclave: {
    price: 3400, wave: 14,
    lore: 'A two-way pressure instrument. The outward stroke relocates occupants, fittings and remains across the premises; the inward stroke holds one of them at arm\'s length until the contractor decides where it is to be filed. Takes no ammunition. Classed as office equipment pending review.',
  },
  gaff: {
    price: 2600, wave: 13,
    lore: 'A shoulder-fired harpoon cannon. The spear pins everyone standing in a line to the far wall. Hold R for the grapple hook, which is on a winch: hold fire to reel the contractor to a wall, or a person to the contractor. Shields and armour plate come away separately and are not refundable.',
  },
};

export function weaponWares(contract: ContractId): Readonly<Partial<Record<WeaponId, Ware>>> {
  const starting = new Set(survivalLoadout(contract));
  return Object.fromEntries(Object.entries(WEAPON_CATALOGUE).map(([id, ware]) =>
    [id, starting.has(id as WeaponId) ? { ...ware, price: 0, wave: 0 } : { ...ware, wave: lockWave(contract, ware.wave) }]));
}

export const WEAPON_WARES = weaponWares(ACTIVE.def.id);
export const WEAPON_WARE_ORDER = Object.keys(WEAPON_CATALOGUE) as WeaponId[];

/**
 * Resupply at the pod, bought as often as it is wanted and shut while it would do nothing: every carried gun's reserve to full,
 * health to full, or `SUPPLY_ARMOR` more armour up to the player's current hardware limit.
 */
export type SupplyId = 'ammo' | 'heal' | 'armor';
export const SUPPLY_ARMOR = 100;
export const SUPPLY_ORDER: readonly SupplyId[] = ['ammo', 'heal', 'armor'];
export const SUPPLY_WARES: Readonly<Record<SupplyId, Ware & { name: string; does: string }>> = {
  ammo: {
    price: 250, wave: 0, name: 'Ammunition', does: 'Every gun you carry, reserve to full',
    lore: 'A full reserve for everything you carry. The Council bills by the crate and not by the round, so please do try to hit something.',
  },
  heal: {
    price: 150, wave: 0, name: 'Field dressing', does: 'Health to full',
    lore: 'Gauze, staples and a form confirming you were fine all along. It works faster than waiting, which is all the Council will say for it.',
  },
  armor: {
    price: 300, wave: 0, name: 'Armour plate', does: `${SUPPLY_ARMOR} armour, up to your fitted limit. Absorbs incoming damage`,
    lore: 'A plate for the vest. It takes your share of the punishment until it has had enough, which the Council considers a fair deal.',
  },
};

/** The mods for sale (src/weapons/mods.ts). Bought once, then fitted or taken off here, free, in any break. */
const MOD_CATALOGUE: Readonly<Record<ModId, Ware>> = {
  awlAcog: { price: 600, wave: 2, lore: 'Four-power glass instead of the scout scope. Less tunnel. The same end of it.' },
  awlAp: { price: 450, wave: 2, lore: 'Less to the man, more through his plate. Procurement calls this targeting.' },
  awlHp: { price: 450, wave: 2, lore: 'More to the man, nothing through his plate. Please read the dress code.' },
  awlCan: { price: 500, wave: 2, lore: 'For sending a personal message without notifying the entire department.' },
  awlBarrel: {
    price: 950, wave: 6,
    lore: 'A longer barrel for the Awl. The round leaves faster, goes further into the queue, and treats armour as a suggestion. With AP, as a rumour.',
  },
  awlBolt: {
    price: 700, wave: 4,
    lore: 'The same bolt, greased. It runs a quarter sooner, which the Council has costed as a quarter more Awl for the price of a tin.',
  },
  // The Furrow's (docs/proposals/furrow-rifle.md section 3). None before the rifle (wave 3).
  furrowBayonet: {
    price: 600, wave: 3,
    lore: 'Forty centimetres of steel for the end of the rifle. Converts a shortage of ammunition into a personal visit. Hold R to switch stances. Tap fire for three stabs. Strafe left or right to slash from that side. Hold and release for a charge or heavy slash. Right-click to parry and prime a heavy. Tap F at the prompt to finish an enemy in either stance.',
  },
  furrowScope: {
    price: 650, wave: 4,
    lore: 'A long tube, two lenses and a post. Three-power. Mounted to one side so the rifle still loads from the top, as its designers, now deceased, intended.',
  },
  furrowSawn: {
    price: 700, wave: 5,
    lore: 'The same rifle with most of it removed by hand. Quicker out, quicker up, louder about it, and shorter of breath past eighteen metres. The offcuts have been reclassified as kindling.',
  },
  furrowLong: {
    price: 950, wave: 6,
    lore: 'More barrel than the stock was built for. The round leaves faster and keeps its appointments further down the queue.',
  },
  furrowAp: { price: 450, wave: 3, lore: 'Hardened cores. Less for the man, more for whatever he is standing behind.' },
  furrowHp: { price: 450, wave: 3, lore: 'Soft noses. Everything stays with the first recipient.' },
  furrowPlusP: { price: 400, wave: 3, lore: 'The same cartridge, overfilled. The rifle is older than the regulation against this.' },
  suppressor: {
    price: 900, wave: 0,
    lore: 'Quieter, faster and a tenth more lethal: the Council\'s working definition of good manners. Complaints about the noise will not be received.',
  },
  reddot: {
    price: 500, wave: 0,
    lore: 'A red dot on the Harrow, so you always know where the round is going. The Council regrets it cannot offer its contractors the same.',
  },
  harrowAcog: {
    price: 700, wave: 2,
    lore: 'Four-power magnification for the Harrow. The target appears four times larger, and in the Council\'s experience so does the paperwork.',
  },
  harrowIsight: {
    price: 800, wave: 4,
    lore: 'A three-power sight built into the back of the Harrow\'s carry handle, looking out through a hole drilled in the front post. It cannot be knocked off zero, unscrewed or left on a bench, which the Office counts as three improvements on the contractor.',
  },
  // Free (the owner's call, 2026-12-27): one press takes it, and it comes off and goes back on like any other mod.
  harrowFlatTop: {
    price: 0, wave: 0,
    lore: 'The Harrow without its carry handle. Optics sit low on the receiver, and a pair of folding irons stands in when there is none. There is no charge: the Office is not adding anything, and cannot find the form for selling you less.',
  },
  harrow9mm: {
    price: 600, wave: 3,
    lore: 'The Harrow, taught to eat pistol ammunition: a rounder steel receiver, a slim curved thirty-round magazine and a third more shots a minute. Each one does less, but it does it to exactly where it was sent. The Council calls this delegation.',
  },
  harrow556: {
    price: 700, wave: 4,
    lore: 'A black polymer receiver and a see-through thirty-round magazine in a smaller calibre. Quicker, lighter and politer to the shoulder. The magazine is clear so that the contractor can watch the Office\'s money leave.',
  },
  harrowSkeleton: {
    price: 350, wave: 2,
    lore: 'A black hinged stock with most of the middle left out. It handles exactly as the walnut did and weighs less on the inventory. The Council admires any part that is largely an absence.',
  },
  harrowForend: {
    price: 300, wave: 2,
    lore: 'A tall polymer handguard with a row of vents, cut in three lengths to suit the short, standard and long barrels. It covers the parts that get hot, which the Office had previously covered with a warning.',
  },
  // Extended magazines and the Gimlet's short barrel (weapons/mods.ts): a mag slot and a barrel slot, beside the optic and the round.
  // The SMG's three cheap ones (weapons/mods.ts): the starter is kitted out in the first breaks. Mag and tape stack.
  smgMag: {
    price: 300, wave: 1,
    lore: 'Fifty rounds where there were thirty. The Council found that most contractors reload at the worst possible moment and has moved that moment back.',
  },
  smgTape: {
    price: 200, wave: 0,
    lore: 'Cloth tape round the SMG\'s magazine, with a tab to pull it by. The new one is in before the Gimlet\'s owner has found his. Procurement has filed it under stationery.',
  },
  smgStock: {
    price: 350, wave: 1,
    lore: 'A proper stock for the SMG, with a cheek rest. Aimed, you can now hold your breath sixty percent longer and have it back sooner. The Council notes that contractors who are not breathing raise fewer concerns.',
  },
  rivetMag: {
    price: 300, wave: 2,
    lore: 'Twenty-two rounds for the Rivet, seven more chances to make the first one count. The magazine now leaves the grip by a hand\'s width, like the contractor\'s confidence.',
  },
  piledriverBox: {
    price: 1800, wave: 16,
    lore: 'A box twice the size: a hundred rounds of belt before you stop. The Council has not been able to find a reason to stop. It has stopped looking.',
  },
  gimletShort: {
    price: 800, wave: 3,
    lore: 'Ten centimetres off the Gimlet\'s barrel and fifteen percent on its rate of fire. The can screws back onto the stub and the launcher still fits under it. Procurement searched for a catch and has filed none.',
  },
  // The Gimlet's ACOG and suppressor are issued fitted (weapons/mods.ts ISSUED): price 0, listed so they can be taken off.
  gimletAcog: {
    price: 0, wave: 0,
    lore: 'Issued with the Gimlet. Four-power, for confirming at a distance what you already suspected up close.',
  },
  gimletDot: {
    price: 250, wave: 0,
    lore: 'A red dot in the ACOG\'s place, for contractors who would rather see the room than the man across it. The ACOG is kept on file.',
  },
  gimletCan: {
    price: 0, wave: 0,
    lore: 'Issued with the Gimlet. Take it off and everyone hears you, which some contractors mistake for leadership.',
  },
  gimletGl: {
    price: 1200, wave: 4,
    lore: 'A 40 mm launcher under the barrel. Hold R to bring it to bear. One round, then a reload, then usually a silence.',
  },
  sabotBrake: {
    price: 900, wave: 4,
    lore: 'A brake on the Sabot\'s muzzle, so the gun stops arguing with your shoulder sooner and the next dart goes a quarter earlier. The shoulder was not consulted.',
  },
  // The rest of the Sabot's (weapons/sabot.ts). The gun is sold after wave 6, so nothing of its own is locked before that, and through
  // `lockWave` every one is on sale in Endless Humans by the break after wave 7.
  sabotHolo: {
    price: 500, wave: 6,
    lore: 'A window with a ring in it, where the telescope was. For contractors who bought an anti-armour rifle and then went indoors.',
  },
  sabotLong: {
    price: 1100, wave: 7,
    lore: 'Twelve, twenty-four and forty power, with an analyst in a box on its side. It names the man, counts the men standing behind him, and states, in darts, what it would cost to be rid of them all.',
  },
  sabotReader: {
    price: 2200, wave: 10,
    lore: 'Lights every man in the glass the dart will reach, in front of the wall or behind it. The rest are left in blue, as a kindness. Walls have asked for representation.',
  },
  sabotPyro: {
    price: 1900, wave: 9,
    lore: 'A core that burns when scraped. Everyone it passes through is alight, and so is the far side of whatever they were behind. Half as much again on armour. Do not lick.',
  },
  sabotFins: {
    price: 2600, wave: 12,
    lore: 'Vanes that unfold inside the first recipient. The dart leaves by the back and calls on up to three more, provided they were standing close enough to be considered together. The route is shown in advance, to you.',
  },
  sabotCoil: {
    price: 3000, wave: 13,
    lore: 'Three copper stages on the barrel. The dart arrives before the paperwork, and leaves by the far side of twelve metres of wall. Slower to fire. The barrel hums afterwards and will not say why.',
  },
  sabotCan: {
    price: 900, wave: 7,
    lore: 'A drainpipe of a suppressor. The report becomes a cough. The dart is still supersonic and still says so, but by then it is somebody else\'s conversation.',
  },
  sabotMag: {
    price: 1200, wave: 8,
    lore: 'Nine darts on the side where there were five. The gun leans to the left now. So does the balance of the argument.',
  },
  sabotBinary: {
    price: 1700, wave: 11,
    lore: 'One dart when you pull the trigger, another when you let it go. Changing your mind is now also a shot.',
  },
  sabotBipod: {
    price: 1000, wave: 8,
    lore: 'Two drilled legs. Stand still and they come down, the kick halves and the rate nearly doubles. Move and they fold themselves away, quietly disappointed.',
  },
  trommel12: {
    price: 3000, wave: 12,
    lore: 'The Trommel rebarrelled for heavy machine-gun rounds: three barrels, the Piledriver\'s round, the Trommel\'s appetite. Walls are now a formality.',
  },
  // Endless Humans: lockWave(9) = 5, lockWave(11) = 6, lockWave(12) = 6 — all unlocked after the Trommel (4) and before wave 10.
  trommelPack: {
    price: 2200, wave: 12,
    lore: 'A belt from the Trommel to a rotary drum on your back, in place of the gun\'s drum. Draws straight from the whole reserve with no reloading, at a modest cost to your pace while the gun is in hand. The Council notes that your spine is a contractor-supplied asset.',
  },
  trommelMotor: {
    price: 1800, wave: 11,
    lore: 'An overwound drive motor for the Trommel. The barrels come up to speed in under half a second and run at thirty-two rounds a second instead of twenty-five. The warranty expires at the first trigger pull.',
  },
  trommelSight: {
    price: 900, wave: 9,
    lore: 'A wire-ring anti-aircraft sight over the Trommel\'s barrels, with a rear peep to line it up. Right click brings the web to your eye and spins the cluster up at once. Intended for fast-moving aircraft; the Council has no objection to closer work.',
  },
  trommelHolo: {
    price: 1100, wave: 10,
    lore: 'A holographic sight the size of a fist, made for guns that are usually bolted to something. The window is larger than some of the Council\'s offices. Right click brings it up and spins the barrels.',
  },
  // Endless Humans: lockWave(10) = 5, lockWave(8) = 4, lockWave(11) = 6 and lockWave(15) = 8, all after the Trommel (4) and before wave 10.
  trommelGear: {
    price: 1600, wave: 10,
    lore: 'A shorter gear train between the Trommel\'s motor and its barrels. A quarter more rounds a second, and the barrels no longer agree on where the middle is. Accuracy has been reclassified as an average.',
  },
  trommelTracer: {
    price: 700, wave: 8,
    lore: 'Every fifth round on the belt burns the whole way there, so you can see where the other four went. So can everyone else.',
  },
  trommelAp: {
    price: 1400, wave: 11,
    lore: 'Armour-piercing rounds for the Trommel, by the belt. A little less to the man, a great deal more to whatever he was hiding behind, and then to whoever was hiding behind him.',
  },
  trommelTwin: {
    price: 5500, wave: 15,
    lore: 'A second Trommel, geared to the first and hung off the same grip. Twice the barrels, twice the belt, twice the rounds a second, still one hand. The form asked for a reason. It was left blank and approved.',
  },
  raufoss: {
    price: 2400, wave: 10,
    lore: 'Every dart now bursts where it lands and sends what is left out of the far side. Cover has been reclassified as a suggestion.',
  },
  autocannonFlak: {
    price: 2200, wave: 8,
    lore: 'Proximity-fused shells for the autocannon. They go off a few metres short of whoever they were meant for and carry on as a cone of steel. Aim at the man and the man is the part that is missing. Crowds are now a single line item.',
  },
  piledriverDot: {
    price: 600, wave: 16,
    lore: 'A red dot on the Piledriver, on a rail behind the feed cover; the ladder folds away. Procurement asked what a sight adds to a gun that removes walls. The dot was the answer.',
  },
  piledriverAcog: {
    price: 1000, wave: 17,
    lore: 'Four-power glass on the Piledriver. You may now watch at four times the size the thing you are doing to the building. The Council has no comment on the building.',
  },  // AP, HP and +P rounds (weapons/mods.ts, AMMO in weapons/data.ts): one ammo mod to a gun, or ball with none.
  smgAp: {
    price: 400, wave: 2,
    lore: 'Steel-cored rounds for the SMG. They go through the plate and arrive a little tired. The Council can relate.',
  },
  smgHp: {
    price: 400, wave: 0,
    lore: 'Hollow-points for the SMG. Ruinous to a man in a shirt, polite to a man in a plate. Find out which before you commit.',
  },
  gimletAp: {
    price: 500, wave: 2,
    lore: 'Armour-piercing rounds for the Gimlet. A helmet is now a hat. The man under it is still a man, for slightly less time.',
  },
  gimletHp: {
    price: 500, wave: 0,
    lore: 'Hollow-points for the Gimlet: half again as bad for the body and no use at all against a plate. Know your audience.',
  },
  harrowAp: {
    price: 600, wave: 2,
    lore: 'The Harrow already breaks plates. These go through them without stopping to break anything, and then through the next man as well.',
  },
  harrowHp: {
    price: 600, wave: 0,
    lore: 'Hollow-points for the Harrow. Each round stays in the first man it meets, who will not be writing to thank you.',
  },
  rivetAp: {
    price: 300, wave: 2,
    lore: 'Armour-piercing rounds for the Rivet. Fifteen small arguments a plate cannot win, only lose slowly.',
  },
  rivetHp: {
    price: 300, wave: 0,
    lore: 'Hollow-points for the Rivet. At the range it is any good at, nobody is wearing enough.',
  },
  ultramagAp: {
    price: 700, wave: 2,
    lore: 'A penetrator for the Ultramag. The plate is a formality. The man behind it is a second formality.',
  },
  ultramagHp: {
    price: 700, wave: 0,
    lore: 'The largest hollow-point the Council would sign for. Against flesh, a closing statement. Against a plate, a loud knock.',
  },
  ultramagCan: {
    price: 600, wave: 0,
    lore: 'A square suppressor for the Ultramag, because round ones were felt to be a little forgiving. It is quieter. Nobody said quiet.',
  },
  ultramagDot: {
    price: 500, wave: 0,
    lore: 'A reflex sight on the slide. Put the dot on the problem and the problem is resolved. Procurement prefers the word resolved.',
  },
  ultramagLam: {
    price: 900, wave: 4,
    lore: 'A laser module. The Council cannot explain why it makes the gun fire faster, and has stopped asking, as the numbers are good.',
  },
  ultramagMag: {
    price: 500, wave: 0,
    lore: 'Eleven rounds where there were seven. The extra four are for the people who heard the first seven.',
  },
  ultramagComp: {
    price: 850, wave: 6,
    lore: 'A compensator for the Ultramag. The gas leaves through the top, so the muzzle stays down and the next round leaves sooner. Procurement asked where the gas goes. Up, it was told, and filed it.',
  },
  ultramagSlide: {
    price: 800, wave: 4,
    lore: 'A competition-milled Ultramag slide with angled lightning cuts over a fluted match barrel. Reciprocates in nearly half the time so your trigger finger sets the ceiling. Incompatible with the Hyper Mag Rebarrel.',
  },
  ultramagTrigger: {
    price: 650, wave: 3,
    lore: 'A flat skeletonized race trigger with a razor-short reset for the Ultramag. Stacks with the lightened slide, laser module and compensator to turn a heavy magnum into a hair-trigger competition gun.',
  },
  ultramagHyper: {
    price: 1750, wave: 8,
    lore: 'Rebuilds the Ultramag\'s entire upper into a brutalist cyber-magnum hand cannon firing overpressure .50-class thunderclaps through an expanding fire ring. Slower to cycle, violent in the wrist, and sends bodies cartwheeling across the room.',
  },
  // The katana's energy blade (weapons/melee/data.ts ENERGY): late, dear, and the katana is issued, so everyone can fit it.
  swordEnergy: {
    price: 2200, wave: 12,
    lore: 'The katana\'s blade, replaced with light. It weighs nothing, so it swings faster, reaches further and cuts a man in two, after which neither half is a filing matter. The Council has stopped asking where the bodies go.',
  },
  judgeAp: {
    price: 600, wave: 2,
    lore: 'Armour-piercing slugs for the Judge. The verdict goes straight through the appeal.',
  },
  judgeHp: {
    price: 600, wave: 0,
    lore: 'Hollow-point slugs for the Judge: the harshest sentence in the catalogue, unless the accused is wearing a plate, in which case it is a warning.',
  },
  // The Deuce's quad barrels and speed loader (they stack), the pump's choke, the Judge's hammer and grip (they stack).
  deuceQuad: {
    price: 1600, wave: 8,
    lore: 'Two more barrels on top of the first two. The fire inspection that failed three has not been told about four. Right click fires all of them, which the manual calls optimism.',
  },
  deuceLoader: {
    price: 600, wave: 6,
    lore: 'A clip that puts two shells in at once. The hand still goes in, it just spends less time there reconsidering.',
  },
  shotgunChoke: {
    price: 400, wave: 1,
    lore: 'A tube that narrows the end of the pump\'s barrel, so the pellets arrive together and further away. The Council admires a group that stays on message.',
  },
  judgeHammer: {
    price: 500, wave: 2,
    lore: 'A longer hammer spur, quicker under the palm. The Judge now reaches its verdict in less time, which the Council has welcomed as reform.',
  },
  judgeGrip: {
    price: 900, wave: 4,
    lore: 'A fuller grip, so the hand stays on through all six chambers. Six verdicts in one sitting. Appeals will be heard by nobody.',
  },
  autorafficaAp: {
    price: 500, wave: 2,
    lore: 'Armour-piercing rounds for the Autoraffica. The gun already picks the head; these see that the helmet does not object.',
  },
  autorafficaMag: {
    price: 800, wave: 4,
    lore: 'Thirty rounds where there were twenty-one, for contractors whose smart aim finds more heads than they brought bullets. The extra length is load-bearing.',
  },
  autorafficaHp: {
    price: 500, wave: 0,
    lore: 'Hollow-points for the Autoraffica, three at a time, all in the same place. The Council calls this efficiency. The coroner calls it one hole.',
  },
  smgPlusP: { price: 350, wave: 0, lore: 'Twenty percent more damage from the SMG. The Council has raised the pressure without raising the salary.' },
  gimletPlusP: { price: 450, wave: 0, lore: 'Overpressure rounds for the Gimlet. A general increase in damage, filed under routine maintenance.' },
  harrowPlusP: { price: 550, wave: 0, lore: 'The Harrow, with twenty percent more round. Procurement has declined to call it a promotion.' },
  rivetPlusP: { price: 250, wave: 0, lore: 'More pressure in the Rivet. The same fifteen complaints, submitted with greater force.' },
  ultramagPlusP: { price: 650, wave: 0, lore: 'Overpressure for the Ultramag. The Council reviewed the existing damage and found room for growth.' },
  judgePlusP: { price: 550, wave: 0, lore: 'The same verdict, twenty percent harder. Sentencing guidelines have been updated accordingly.' },
  autorafficaPlusP: { price: 450, wave: 0, lore: 'More damage from every Autoraffica round. The automation budget has been redirected into pressure.' },
  awlPlusP: { price: 400, wave: 0, lore: 'Overpressure rounds for the Awl. Five rounds still. Procurement insists this counts as doing more with less.' },
  // The weapon light (weapons/mods.ts LIGHT_GUNS): one a gun, cheap and sold from the start. Always on; there is no switch.
  // Issued fitted (weapons/mods.ts ISSUED): price 0, listed so it can be taken off.
  smgLight: { price: 0, wave: 0, lore: 'Issued with the SMG: a light under it, always on. The dark corners of the building are now just corners, and so is everyone standing in them.' },
  gimletLight: { price: 150, wave: 0, lore: 'A light on the Gimlet\'s left rail, where the launcher cannot argue with it. It does not switch off. Neither, the Council notes, does the contractor.' },
  harrowLight: { price: 150, wave: 0, lore: 'The Harrow already goes through walls. This lets you see the wall first, as a courtesy.' },
  awlLight: { price: 150, wave: 0, lore: 'A light on the Awl, for the scout who has run out of daylight. Five rounds, one beam, no excuses.' },
  shotgunLight: { price: 150, wave: 0, lore: 'A light under the pump, so the opinion reaches the right face. Always on: the Council did not budget for a switch.' },
  thresherLight: { price: 150, wave: 0, lore: 'Lights whatever the Thresher is about to rearrange. Procurement files it as before-and-after documentation.' },
  deuceLight: { price: 150, wave: 0, lore: 'A light on the Deuce, for confirming in the dark that both barrels were necessary. They were.' },
  judgeLight: { price: 150, wave: 0, lore: 'A light under the Judge. The court now sees the accused before sentencing, a reform long requested by nobody.' },
  rivetLight: { price: 150, wave: 0, lore: 'The cheapest light in the catalogue on the cheapest pistol in it. The dark is not defeated, only reduced.' },
  ultramagLight: { price: 150, wave: 0, lore: 'A light for the Ultramag that shares the rail with the laser, if you bought both. The polished slide makes it look twice the price.' },
  autorafficaLight: { price: 150, wave: 0, lore: 'A light on the Autoraffica. The smart aim already finds heads in the dark. This is so you can watch.' },
  tackerLight: { price: 150, wave: 0, lore: 'A side-rail lamp for the Tacker. Illuminates the hallway just long enough to empty thirty rounds into it.' },
  // Flechettes for the shotguns and API for the Harrow (weapons/mods.ts): ammo mods, one to a gun like AP, HP and +P.
  shotgunFlechette: {
    price: 700, wave: 3,
    lore: 'Twenty-one steel darts a shell where there were six pellets. None of them is much on its own and none of them stops at the plate. The Council calls this distributed accountability.',
  },
  thresherFlechette: {
    price: 900, wave: 4,
    lore: 'Flechettes for the Thresher: fourteen darts a shell, five shells a second. The Council did the arithmetic once and has asked not to be shown it again.',
  },
  deuceFlechette: {
    price: 900, wave: 5,
    lore: 'Twenty-eight darts a barrel. Each leaves a small hole that goes on working after you have moved on. Procurement admires the follow-through.',
  },
  flailApi: {
    price: 800, wave: 7,
    lore: 'Incendiary rounds for the Flail, traced red, a hundred to the box. About one man in eight catches. Over a full box the Council expects this to be most of them.',
  },
  harrowApi: {
    price: 900, wave: 4,
    lore: 'Armour-piercing incendiary for the Harrow, traced in red. It goes through the plate and, about one time in eight, sets the man alight. The Council has filed this under initiative.',
  },
  // Akimbo (weapons/mods.ts AKIMBO_GUNS): a second gun, twice the rate and the rounds, twice the reload, no sights. Mid to late.
  // The Flail's (weapons/mods.ts): one sight of two, the large box, and the rifles' rounds.
  flailDot: { price: 400, wave: 7, lore: 'A red dot on the Flail\'s feed cover. It shows where the next hundred rounds are going, give or take the first one.' },
  flailAcog: { price: 700, wave: 7, lore: 'Four-power glass for a machine gun, so the contractor can watch the cover he is removing at four times the size.' },
  flailBox: {
    price: 1200, wave: 9,
    lore: 'Two hundred rounds in a box the size of a small filing cabinet. The reload is a little longer. The Council has noted that there is less of it.',
  },
  flailAp: { price: 600, wave: 7, lore: 'Armour-piercing rounds for the Flail. A hundred of them, so the plate gets the message even if it was not listening.' },
  flailHp: { price: 600, wave: 7, lore: 'Hollow-points for the Flail: a hundred small objections to the unarmoured. To a plate, a hundred knocks at the door.' },
  flailPlusP: { price: 550, wave: 0, lore: 'Overpressure rounds for the Flail. Twenty percent more per round, a hundred rounds a box. Procurement did not do the sum.' },
  smgAkimbo: { price: 1500, wave: 8, lore: 'A second SMG for the other hand. Twice the rounds, twice the noise, half the aim. The Council has never once asked for aim.' },
  rivetAkimbo: { price: 900, wave: 6, lore: 'Two Rivets, one for each hand and neither for the sights. Thirty small complaints a magazine change, filed in alternation.' },
  ultramagAkimbo: { price: 2000, wave: 10, lore: 'A second Ultramag. The reflex sights stay on both slides, aimed at nothing. Procurement lists them under morale.' },
  judgeAkimbo: { price: 1400, wave: 8, lore: 'Two Judges. The off hand is busy, so there is no fanning, only a second opinion every time the first one finishes.' },
  autorafficaAkimbo: { price: 2400, wave: 14, lore: 'Two Autorafficas, two smart aims, each finding a head of its own. The Council asked whether this was necessary and was shown the results.' },
  metalstorm40mm: {
    price: 1800, wave: 15,
    lore: 'Converts Iron Storm\'s thirty-six stacked barrels into a 40 mm high-explosive grenade matrix. Retains the million-RPM electronic volley switch, against the strenuous advice of the Council\'s structural engineers.',
  },
  awl50: {
    price: 1650, wave: 8,
    lore: 'Rechambers the Awl to anti-materiel .50 Cal with a reinforced receiver, bull barrel, and rectangular tank brake. Stacks with the extended barrel; the Council recommends standing behind something heavier than concrete.',
  },
  mglSticky: {
    price: 1100, wave: 7,
    lore: 'Magnetic 40 mm sticky charges for the RGL. Hold R to switch between HE and Sticky; right-click to detonate every planted charge at once. Procurement considers this a controlled demolition.',
  },
  // The Kiln's (weapons/kilnMods.ts). None is sold before the Kiln itself (wave 10), and every lock lands by round 7 of Endless
  // Humans through `lockWave`.
  kilnNozzle: {
    price: 1200, wave: 11,
    lore: 'A narrower throat for the Kiln. The same fuel leaves a third faster and arrives half as far again, about thirty metres on a lob. The Council reminds contractors that distance from a fire is a courtesy, not a defence.',
  },
  kilnGel: {
    price: 1400, wave: 12,
    lore: 'A thickening agent for the Kiln\'s fuel. The stream stops drifting and drops where it is put, in wider pools that burn nearly twice as long, and it does not come off a recipient. Procurement tested it on a form. The form is still burning.',
  },
  kilnThermite: {
    price: 2600, wave: 14,
    lore: 'A metal additive for the Kiln\'s fuel. The stream spits sparks, burns straight through armoured hulls and vehicles, and recipients burn six times as fast, which the Council has agreed to call efficient. Takes the place of the gel thickener: the tank holds one opinion at a time.',
  },
  kilnTank: {
    price: 2400, wave: 13,
    lore: 'A hose from the Kiln to a tank on your back, in place of the one on the gun. Draws directly from your entire fuel reserve with no reloading until the tank runs dry. The Council still bills by the litre; it simply stopped pausing between invoices.',
  },
  // Wishlist mods: rifles, shotguns, launchers, key 4, pistols, riot shields, flared magwells, and new weapons (billhook, bodkin).
  gimletLong: {
    price: 900, wave: 5,
    lore: 'A longer barrel and full-length rail handguard for the Gimlet. Slightly slower, noticeably harder, and with AP rounds fitted it treats body armour as a filing error.',
  },
  gimletCarry: {
    price: 300, wave: 1,
    lore: 'A forged carry handle with fixed aperture irons and a pinned front sight post. Optics mount atop the arch for an upright sightline, faster draw and quicker aim.',
  },
  gimletHeatShield: {
    price: 450, wave: 2,
    lore: 'A perforated barrel shroud tailored to every Gimlet barrel length. Keeps the fore-end planted under sustained automatic fire while leaving full clearance for the launcher.',
  },
  gimletStock: {
    price: 350, wave: 1,
    lore: 'A plain fixed polymer rifle stock for the Gimlet. Holds focus zoom sixty percent longer, recovers sooner and tames recoil; the Council appreciates a solid cheek weld.',
  },
  harrowShort: {
    price: 850, wave: 4,
    lore: 'A cut-down barrel for the Harrow that brings the cycle up fifteen percent. Still goes through walls; it now does so before the wall has finished introducing itself.',
  },
  // Endless Humans: lockWave(6) = round 3.
  harrowSd: {
    price: 1100, wave: 6,
    lore: 'A short barrel for the Harrow with the suppressor built in, under a black ribbed shroud. Cycles as quickly as the short barrel and reports as quietly as the can. Nothing fits on the front: the Office has reviewed the muzzle and found it surplus to requirements.',
  },
  harrowBrake: {
    price: 500, wave: 3,
    lore: 'A slotted muzzle brake for the Harrow, venting sideways so the rifle recovers five percent sooner. Stacks with the short barrel; please keep colleagues out of the side lanes.',
  },
  harrowLong: {
    price: 950, wave: 5,
    lore: 'An elongated marksman barrel and slotted handguard for the Harrow. Cycles a hair slower, hits twenty percent harder, punches deeper through walls, and with AP or API fitted treats body armour as a rounding error.',
  },
  harrowCan: {
    price: 600, wave: 4,
    lore: 'A heavy blued suppressor with an octagonal collar for the Harrow. Threads onto any of its barrels, the short one included. Keeps a battle rifle discreet enough that the next room only hears the bodies drop.',
  },
  harrowGreen: {
    price: 350, wave: 2,
    lore: 'Replaces the Harrow’s walnut grip, stock panels and handguard with sage green polymer. The SD handguard stays black.',
  },
  harrowBlack: {
    price: 350, wave: 2,
    lore: 'Replaces the Harrow’s walnut grip, stock panels and handguard with black polymer to match the SD handguard.',
  },
  harrowPoly: {
    price: 350, wave: 2,
    lore: 'A black polymer fixed stock with a rubber butt pad, in place of the walnut. It handles exactly as the walnut did. The Council\'s forestry division thanks you for your restraint.',
  },
  harrowStock: {
    price: 400, wave: 3,
    lore: 'A lightweight steel folding stock in place of the walnut furniture. Comes up out of the holster and onto the eye faster; the shoulder absorbs the difference in opinion.',
  },
  harrowBolt: {
    price: 900, wave: 6,
    lore: 'A lightened, polished bolt carrier and tuned buffer for the Harrow, raising its cyclic rate fifteen percent. Stacks with the short barrel and the muzzle brake; Procurement advises billing ammunition by the pallet.',
  },
  harrowMag: {
    price: 450, wave: 3,
    lore: 'Forty rounds in a long curved Harrow magazine where there were twenty-four. Sixteen more opinions on whatever cover the target chose.',
  },
  flailHeavy: {
    price: 1400, wave: 10,
    lore: 'A slotted heavy shroud and fluted barrel for the Flail. Faster, harder and punching through cover like a battle rifle; Procurement declined to weigh it.',
  },
  flailStock: {
    price: 400, wave: 7,
    lore: 'An enhanced cheek-rest stock for the Flail, extending held-breath focus by sixty percent and shortening recovery. The Council approves of steady breathing while removing walls.',
  },
  flailBolt: {
    price: 1150, wave: 10,
    lore: 'A skeletonized titanium bolt carrier milled down to the bare minimum. Pushes the Flail to a blistering 1,200 rounds a minute — Procurement politely described the sound as tearing canvas.',
  },
  flailHolo: {
    price: 550, wave: 7,
    lore: 'An armored EOTech-pattern holographic sight for the Flail: a crisp 65-MOA outer ring around a razor-fine center dot for superior precision under sustained fire.',
  },
  gimletHolo: {
    price: 500, wave: 3,
    lore: 'An armored holographic weapon sight for the Gimlet. Wide rectangular glass, outer donut ring, and a finer center dot than the standard tube red dot.',
  },
  harrowHolo: {
    price: 500, wave: 2,
    lore: 'An armored holographic weapon sight for the Harrow. Wide panoramic window with a donut reticle and a finer center dot for cleaner long-range holds.',
  },
  piledriverHolo: {
    price: 600, wave: 11,
    lore: 'An armored holographic sight rated for .50 BMG recoil. The fine center dot lets the contractor pick which hinge on the doorway goes first.',
  },
  shotgunSawedOff: {
    price: 500, wave: 2,
    lore: 'Four shells, a brutal wide cone and thirty-four damage a pellet up close, polite at distance. Nothing left at the muzzle to screw a choke into.',
  },
  shotgunBolt: {
    price: 500, wave: 3,
    lore: 'Greased action bars for the pump shotgun, cutting a quarter off the rack without turning it into an automatic. Procurement billed it as preventive maintenance.',
  },
  shotgunCan: {
    price: 650, wave: 3,
    lore: 'An absurdly large twelve-gauge baffle brick that turns a hallway-clearing boom into a heavy pneumatic thump. Threads cleanly onto the full barrel or the sawn-off stub.',
  },
  thresherDragon: {
    price: 1000, wave: 5,
    lore: 'Magnesium incendiary shells for the Thresher. Sprays a twenty-metre shower of burning sparks that sets targets alight and illuminates the room for the after-action report.',
  },
  deuceLong: {
    price: 700, wave: 7,
    lore: 'Full-length sporting barrels for the Deuce, tightening the pattern to the pump\'s cone and holding damage out to fourteen metres. Fits both double and quad setups.',
  },
  rocketTube: {
    price: 900, wave: 6,
    lore: 'An extended launch tube that boosts rocket velocity to fifty-six metres a second and lifts warhead yield to one hundred thirty, with matching laser steering.',
  },
  rocketWp: {
    price: 1600, wave: 9,
    lore: 'White phosphorus warheads replacing standard rockets while fitted. Detonation leaves a six-metre burning cloud for twelve seconds that ignites anyone inside.',
  },
  rocketThermo: {
    price: 1400, wave: 8,
    lore: 'Fuel-air warheads replacing standard rockets while fitted. Nine-tenths of the damage across thirteen metres, delivered as a fast wall of air that relocates personnel without consulting them.',
  },
  rocketTandem: {
    price: 1200, wave: 6,
    lore: 'Dual-stage tandem warheads replacing standard rockets while fitted. A forward precursor charge strips riot shields and heavy plate before the main charge arrives, and a direct hit settles a main battle tank in one filing.',
  },
  rocketAirburst: {
    price: 1100, wave: 7,
    lore: 'An inductive time-of-flight fuze setter for the Rocket Launcher. Hold fire to dial the range on the sight, release to burst above the wall and address personnel who thought cover was a contract clause.',
  },
  rocketTwin: {
    price: 1350, wave: 8,
    lore: 'A clamped parallel launch tube giving the Mule two ready rockets at a rapid follow-up cadence. Reloading both tubes takes longer; Procurement expects the first two rounds to buy the time.',
  },
  rocketSiege: {
    price: 1900, wave: 9,
    lore: 'A cradle for one very large rocket, assembled from the price of three. It is slow, it can be steered, and it clears eighteen metres of whatever was there. Procurement suggests addressing it to a courtyard rather than a person.',
  },
  // The satchel's charges (weapons/charges.ts). None before the satchel itself (wave 3), all by round 9 of Endless Humans (`lockWave`).
  satchelDemo: {
    price: 1000, wave: 6,
    lore: 'The satchel as the demolition trade knows it: four times the filling, for walls, columns and the buildings they were holding up. The Council recommends being outside, and says so in writing.',
  },
  satchelMine: {
    price: 800, wave: 4,
    lore: 'A pressure plate over a modest charge. Lay it where people walk. It does not require a contractor\'s attention, only somebody else\'s foot.',
  },
  satchelClaymore: {
    price: 1000, wave: 5,
    lore: 'A curved plate on two pairs of legs, and several hundred steel balls that all leave in one direction. The front is marked. Procurement has stopped accepting returns from contractors who did not read it.',
  },
  satchelShaped: {
    price: 1300, wave: 7,
    lore: 'A dish of copper that arrives as a spear. Sticks to a wall, watches a line, and sends one jet down it through personnel, plate and the vehicle they came in. There is very little explosion. There is very little of anything afterwards.',
  },
  satchelIed: {
    price: 1600, wave: 9,
    lore: 'Two artillery shells, a battery and a prepaid telephone. It cannot be thrown and should not be dropped. Plant it, step away, extend the aerial and place the call. The Council does not accept the charges.',
  },
  satchelTankMine: {
    price: 1100, wave: 7,
    lore: 'Nine kilos of patience. It ignores pedestrians, whom the Council considers a separate line item, and settles any vehicle that drives across it.',
  },
  rocketBunker: {
    price: 1300, wave: 7,
    lore: 'Hardened delay-fuzed penetrator warheads replacing standard rockets while fitted. Punches cleanly through one wall or barricade and detonates on the far side with a tight interior blast.',
  },
  rocketBooster: {
    price: 1000, wave: 5,
    lore: 'A flared recoilless venturi that counter-vents launch backblast behind the shoulder, cancelling the launcher\'s backward kick on every shot. Filed under posture compliance.',
  },
  rocketTripwire: {
    price: 1250, wave: 7,
    lore: 'Magnetic anchor warheads with an optical trip beam replacing standard rockets while fitted. Sticks where it lands, arms a thin beam across the lane, and retires the oldest mine past six.',
  },
  mglLong: {
    price: 800, wave: 8,
    lore: 'An extended 40 mm barrel for the RGL, flattening the grenade arc to seventy metres a second and boosting direct impact damage to one hundred five.',
  },
  mglTrigger: {
    price: 700, wave: 7,
    lore: 'A tuned double-action trigger group for the RGL, cycling the six-chamber drum a quarter faster so all six grenades arrive before the first echo settles.',
  },
  howitzerCluster: {
    price: 2000, wave: 11,
    lore: 'Standoff cluster munitions for the 105 mm Howitzer. Hold R to switch shells; bursts short of the target to carpet the zone with eighteen rippling bomblets.',
  },
  // The Quiver's (weapons/quiverMods.ts). None is sold before the launcher itself (wave 8), and every lock lands by round 9 of
  // Endless Humans through `lockWave`.
  quiverCluster: {
    price: 1500, wave: 9,
    lore: 'Cluster heads for the Quiver. Each missile opens five metres short and files seven bomblets across the area, which then go off in sequence. The Council asks that crowds be addressed collectively.',
  },
  quiverTandem: {
    price: 1700, wave: 10,
    lore: 'A tandem penetrator. A small charge knocks, a copper jet enters, and any armoured tank or APC it meets directly is concluded in one. Small blast. Plates, hulls and senior management are not considered obstacles.',
  },
  quiverFuse: {
    price: 1600, wave: 10,
    lore: 'A delayed fuse. The missile arrives, stays in the recipient with its motor still burning for one second, and then completes the delivery. The Council regrets any distance travelled in the meantime.',
  },
  quiverFlechette: {
    price: 1500, wave: 9,
    lore: 'Flechette heads. No fireball: six metres out the warhead opens and eighteen steel darts continue down the line on their own recognisance. Recommended for personnel. Not recommended for personnel.',
  },
  quiverSix: {
    price: 1800, wave: 10,
    lore: 'A six-tube pod. Six marks, six missiles, and a reload long enough to reflect on them. Procurement notes that the launcher was already called a Quiver and declines to rename it.',
  },
  quiverMicro: {
    price: 2100, wave: 12,
    lore: 'A pod of twenty-four micro-missiles, fired for as long as the trigger is held, each making its own small decision about whoever is nearest the crosshair. With a MIRV bus each one divides into tiny sparkling nano rockets; with Overcharge, holding the trigger heats the stream up to full output.',
  },
  quiverSam: {
    price: 2200, wave: 10,
    lore: 'Trade four tubes for one heavy interceptor. Its standard warhead hits for 900 plus a 780-damage blast out to fifteen metres, and any other warhead fitted becomes the jumbo version of itself. Locks aircraft first and detonates within nine metres of them. Fits every other slot, including MIRV for a spread of smaller interceptors.',
  },
  quiverMirv: {
    price: 2600, wave: 14,
    lore: 'A MIRV bus. Sixteen metres short of the mark each missile divides into three (five overcharged), which spread out and then agree on the same target a moment apart; on a Micro pod they divide into tiny sparkling nano rockets, and on a SAM into multi-target mini-SAM interceptors. The Council calls this delegation.',
  },
  quiverWide: {
    price: 800, wave: 8,
    lore: 'A wide seeker head. Nearly twice the lock cone and a mark every eighth of a second, for the contractor who does not wish to look directly at the problem.',
  },
  quiverSpotter: {
    price: 1100, wave: 9,
    lore: 'Spotter paint. A marked target shows through walls for five seconds and takes a quarter more from every source, including colleagues. The Council regards this as sharing.',
  },
  quiverSprint: {
    price: 900, wave: 8,
    lore: 'A sprint motor. Twice the acceleration, half again the speed, tighter turns and very little weaving. It has somewhere to be.',
  },
  quiverLoiter: {
    price: 1300, wave: 11,
    lore: 'A loiter motor. A missile with nobody to visit climbs to twenty metres and circles for six seconds, then dives on the first person who steps outside. It bills by the lap.',
  },
  quiverTop: {
    price: 1500, wave: 10,
    lore: 'Top attack. Missiles climb, then come straight down onto their marks, on the understanding that cover is rarely filed overhead. Also climbs for ground armour when fitted with a SAM, while leaving aircraft to direct lead pursuit. Indoors they take the direct route like everyone else.',
  },
  quiverOvercharge: {
    price: 1800, wave: 13,
    lore: 'An overcharge trigger. Keep holding after the locks (or hold fire on a Micro pod) and the warheads charge for a little over a second: more bomblets, more darts, faster micro cadence, a longer jet, a longer ride, more children, or simply a larger apology.',
  },
  quiverBraid: {
    price: 1500, wave: 9,
    lore: 'A braid charge for the helix salvo. The four meet at the aim point as one shaped blast that goes through the wall and continues on the far side, as whatever the warhead is: one long copper jet, a corridor of fire, a drill. Doors are a courtesy.',
  },
  quiverAirburst: {
    price: 1500, wave: 11,
    lore: 'An air burst for the helix salvo. It goes off seven metres over the aim point and sends whatever is in the warhead straight down, where the people behind the cover had filed themselves. Tandem heads fire their jets through the roof; flechettes simply rain.',
  },
  quiverThermo: {
    price: 2000, wave: 12,
    lore: 'Thermobaric heads. The blast sends a wall of air across the room on impact. On a SAM it hits through cover out to twenty-five metres. The Council recommends not being on the same map.',
  },
  quiverNapalm: {
    price: 1700, wave: 10,
    lore: 'Napalm heads. A small burst and three burning pools, which stay to discuss the matter. Personnel within three metres are included in the discussion.',
  },
  quiverArc: {
    price: 1900, wave: 11,
    lore: 'Arc heads. A capacitor on a rocket motor. The charge enters one employee and is passed along to the next four, each of whom sits down for a moment to think about it.',
  },
  quiverCryo: {
    price: 1800, wave: 11,
    lore: 'Cryo heads. Everyone within four metres stops what they are doing for three seconds. Anything that touches them in that time counts triple, and they do not go back together.',
  },
  quiverGravity: {
    price: 2300, wave: 14,
    lore: 'Gravity heads. For two thirds of a second the warhead is the most attractive thing in the room. Then it lets go of everyone at once.',
  },
  quiverAcid: {
    price: 1600, wave: 10,
    lore: 'Acid heads. Armour plate is rated for impact, not for chemistry. Leaves a pool on the floor for whoever comes to look.',
  },
  quiverRing: {
    price: 1700, wave: 12,
    lore: 'A cordon charge for the helix salvo. At the aim point the missiles open out into a ring, turn round, and go off inward together. Nobody inside has been singled out.',
  },
  quiverLine: {
    price: 1600, wave: 11,
    lore: 'A procession charge for the helix salvo. The first missile goes off at the aim point, the next one step further on, and so on down the corridor in good order. Along the wall, if there is a wall.',
  },
  quiverSkim: {
    price: 1300, wave: 9,
    lore: 'A ground runner. The missile drops to knee height, follows the floor, steps over what it can and comes up underneath its mark. Everything it does, it does upward.',
  },
  quiverRam: {
    price: 1500, wave: 12,
    lore: 'A ram motor. The missile goes through the first two people between it and its appointment and does not consider either of them the appointment.',
  },
  quiverWire: {
    price: 1400, wave: 9,
    lore: 'Wire guidance. A missile with no mark goes wherever you are looking, for as long as you keep looking there. This includes round corners, provided you go too.',
  },
  quiverRadar: {
    price: 1500, wave: 12,
    lore: 'Ground radar. Marks personnel through walls out to forty-five metres. What the missile then does about the wall is between it and its motor; Top attack is suggested.',
  },
  quiverChain: {
    price: 2400, wave: 15,
    lore: 'A chain bus. Having gone off, each missile sends a smaller one to the nearest survivor, who may in turn refer it on. The Council calls this a mailing list.',
  },
  quiverVolley: {
    price: 1200, wave: 10,
    lore: 'A salvo link. Every tube at once. A right click goes as two halves instead, the second arriving just as the first is being discussed; a micro pod fires in pairs.',
  },
  quiverFeed: {
    price: 1000, wave: 8,
    lore: 'A loader\'s assistant: powered rails that take the round out of your hand halfway. Over a third off the reload of whatever pod is fitted. It has asked not to be named.',
  },
  quiverScorch: {
    price: 1100, wave: 9,
    lore: 'A scorch vent. The motor\'s exhaust is collected and sent back the other way as six metres of flame. The person behind you had been about to say something.',
  },
  quiverKicker: {
    price: 1200, wave: 8,
    lore: 'A kicker vent. The recoil is no longer absorbed. Aim down and go up; aim forward and leave. Procurement accepts no responsibility for ceilings.',
  },
  autocannonBarrel: {
    price: 1200, wave: 7,
    lore: 'A lengthened 20 mm barrel that accelerates shells to two hundred eighty metres a second and raises direct-hit damage against bosses, vehicles and frames to eleven fifty.',
  },
  judgeLong: {
    price: 700, wave: 4,
    lore: 'An extended heavy barrel for the Judge, pushing every chamber to one hundred fifty damage. The extra steel at the muzzle leaves no room for appeal.',
  },
  judgeComp: {
    price: 700, wave: 5,
    lore: 'A ported muzzle compensator for the Judge that cuts climb and charges the fan twenty percent faster. Stacks with the extended hammer for rapid multi-head verdicts.',
  },
  rivetCan: {
    price: 550, wave: 2,
    lore: 'A slim threaded suppressor for the Rivet. Turns fifteen brisk arguments into fifteen polite whispers; Procurement recommends it for indoor compliance work.',
  },
  rivetDot: {
    price: 400, wave: 2,
    lore: 'A low-profile open reflex sight milled onto the Rivet\'s slide. Clear glass, crisp red dot, and zero bulk in the sight picture.',
  },
  rivetLam: {
    price: 600, wave: 3,
    lore: 'An underbarrel laser module for the Rivet that projects a centre-aligned beam and speeds the trigger cycle by a quarter.',
  },
  rivetComp: {
    price: 550, wave: 3,
    lore: 'A ported slide compensator for the Rivet, cutting muzzle flip by more than half and raising its semi-auto cadence by fifteen percent.',
  },
  harrowMagwell: {
    price: 300, wave: 2,
    lore: 'A machined flared magwell bolted to the Harrow\'s receiver, guiding fresh magazines home fifteen percent faster even under heavy fire.',
  },
  gimletMagwell: {
    price: 300, wave: 2,
    lore: 'A bevelled alloy funnel on the Gimlet\'s magazine well, trimming fifteen percent off every reload without adding bulk to the carbine.',
  },
  ultramagMagwell: {
    price: 300, wave: 2,
    lore: 'A wide steel magwell funnel at the base of the Ultramag\'s grip, seating eleven-round magazines fifteen percent faster in single or akimbo carry.',
  },
  rivetMagwell: {
    price: 300, wave: 2,
    lore: 'A flared competition magwell fitted to the Rivet\'s grip frame, shaving fifteen percent off reload time whether carried singly or in pairs.',
  },
  bodkinMagwell: {
    price: 300, wave: 2,
    lore: 'A funnelled rear magazine housing for the Bodkin bullpup, guiding the clear flechette magazine straight into the catch fifteen percent faster.',
  },
  tackerMag: {
    price: 450, wave: 4,
    lore: 'Forty-five rounds in one stick for the Tacker. At twelve hundred and fifty a minute, that buys you an extra three quarters of a second before the click.',
  },
  tackerCan: {
    price: 550, wave: 6,
    lore: 'An angular carbon-and-steel suppressor milled to match the Tacker\'s upper. Reduces a twelve-hundred-round-a-minute riot to an urgent sewing machine.',
  },
  tackerComp: {
    price: 500, wave: 4,
    lore: 'A twin-chamber brushed-steel compensator that vents gas straight up, taking thirty-five percent of the climb and kick out of a full-auto grip.',
  },
  tackerDot: {
    price: 400, wave: 2,
    lore: 'A micro open reflex sight perched atop the baby carry handle. Gives the Tacker a crisp red dot to watch while the muzzle tries to climb past it.',
  },
  tackerLam: {
    price: 450, wave: 4,
    lore: 'A side-rail red laser module for the Tacker. Projects a centre-aligned beam and brings the sights up thirty percent quicker; nobody asked it to fire any faster.',
  },
  tackerStock: {
    price: 650, wave: 6,
    lore: 'Unlocks the Tacker\'s pinned twin-rod stock so it extends to the shoulder, cutting climb and kick by forty percent. With the off hand free it rides on the forend like a carbine; with akimbo or a shield it extends anyway and nobody has asked why.',
  },
  tackerMagwell: {
    price: 350, wave: 4,
    lore: 'A flared silver-steel magwell bolted to the Tacker\'s grip. Fifteen percent quicker back into the hose, one hand or two.',
  },
  tackerAp: {
    price: 400, wave: 4,
    lore: 'Armour-piercing rounds for the Tacker. Thirty high-velocity needles a magazine, because plate only lasts so long against a stapler.',
  },
  tackerHp: {
    price: 400, wave: 2,
    lore: 'Hollow-points for the Tacker. Twenty rounds a second at hallway distance; Procurement has stopped issuing brooms to the janitorial wing.',
  },
  tackerPlusP: {
    price: 350, wave: 0,
    lore: 'Overpressure loads for the Tacker. Twenty percent hotter per round in a receiver already running as fast as the spring can follow.',
  },
  tackerNeedle: {
    price: 550, wave: 6,
    lore: 'Shredder needles for the Tacker: lighter darts, five hundred more a minute, and a small hole for each one. Plate shrugs them off; everything under it files a complaint about the bleeding.',
  },
  tackerAkimbo: {
    price: 1500, wave: 8,
    lore: 'A second Tacker for the left hand. Sixty rounds on tap, ninety with the long sticks, and both stocks folded neatly out of your teeth.',
  },
  sprigMag: {
    price: 400, wave: 3,
    lore: 'Thirty-three rounds in a magazine that leaves the grip by a hand and a half. Holsters have lodged an objection. With the sear fitted it is one and two-thirds seconds of consequences.',
  },
  sprigCan: {
    price: 550, wave: 3,
    lore: 'A plain black tube for the Sprig. Seventeen small announcements, made in an indoor voice.',
  },
  sprigComp: {
    price: 500, wave: 4,
    lore: 'A ported block that sends the gas up and the muzzle down. Less flip. With the Auto Sear, a slightly smaller area of regret.',
  },
  sprigDot: {
    price: 400, wave: 3,
    lore: 'A small open sight milled into the slide. A red dot to look at while the rest of the pistol is busy.',
  },
  sprigLam: {
    price: 450, wave: 4,
    lore: 'A rail laser for the Sprig. The sights come up thirty percent sooner, the dot having already told everyone where you were looking.',
  },
  sprigAp: {
    price: 300, wave: 4,
    lore: 'Armour-piercing rounds for the Sprig. Seventeen polite requests that a plate reconsider.',
  },
  sprigHp: {
    price: 300, wave: 3,
    lore: 'Hollow-points for the Sprig. They stop in the first person they meet, which is the idea.',
  },
  sprigPlusP: {
    price: 250, wave: 0,
    lore: 'More pressure in the same case. The Sprig does not mind. The Sprig does not mind anything.',
  },
  sprigLight: {
    price: 150, wave: 0,
    lore: 'A lamp on the rail. The Sprig was already the most common thing in the dark; now it is also the brightest.',
  },
  sprigAkimbo: {
    price: 1200, wave: 7,
    lore: 'A second Sprig for the left hand. Thirty-four rounds between reloads and nobody steering. The Auto Sear fits both. The Council asks that you not.',
  },
  sprigShield: {
    price: 1200, wave: 6,
    lore: 'A ballistic shield on the off arm, the Sprig fired round its edge. Hold right click to stand behind the slit. With the sear, the shield is the only part of you holding still.',
  },
  sprigMagwell: {
    price: 300, wave: 3,
    lore: 'A funnel at the foot of the grip. Fifteen percent sooner back to work, in one hand or two.',
  },
  sprigSear: {
    price: 1600, wave: 8,
    lore: 'A small steel block that replaces the slide\'s rear plate and the pistol\'s better judgement. Twelve hundred rounds a minute, in the general direction of the allegation. Hold R to resume being reasonable. Procurement did not sell you this.',
  },
  tackerShield: {
    price: 1200, wave: 6,
    lore: 'A ballistic riot shield on the off-arm, leaving the Tacker one-handed with its stock retracted. Hold right click to stand behind the slit and hose whatever walks up to it.',
  },
  rivetShield: {
    price: 1200, wave: 6,
    lore: 'A ballistic riot shield carried on the off-arm. Hold right click to raise it and peer through the armoured slit, stopping frontal fire until arm fatigue forces a drop while the Rivet fires past its edge.',
  },
  ultramagShield: {
    price: 1400, wave: 7,
    lore: 'A ballistic riot shield paired with the Ultramag. Hold right click to raise the narrow armoured viewport and stop frontal fire until fatigue builds, firing heavy rounds round the steel rim.',
  },
  judgeShield: {
    price: 1300, wave: 6,
    lore: 'A ballistic riot shield carried beside the Judge. Trades fanning and aiming for a right-click shield raise that stops frontal fire until the arm gives out.',
  },
  autorafficaShield: {
    price: 1600, wave: 10,
    lore: 'A ballistic riot shield paired with the Autoraffica. Hold right click to raise the steel face and hold off frontal gunfire through the armoured slit while the machine pistol paints heads round the rim.',
  },
  billhookDot: {
    price: 450, wave: 9,
    lore: 'A low-profile reflex sight mounted on the Billhook\'s top rail, giving a clean red dot over the slotted heat shield when aimed.',
  },
  shotgunDot: {
    price: 350, wave: 1,
    lore: 'A low-profile open reflex sight clamped onto the Breacher\'s receiver rail, replacing the ghost ring with a crisp red dot for fast room work.',
  },
  thresherDot: {
    price: 400, wave: 4,
    lore: 'A low-profile open reflex sight perched atop the Thresher\'s carry handle, clearing the rear aperture for a bright red dot through drum dumps.',
  },
  deuceDot: {
    price: 400, wave: 5,
    lore: 'A low-profile open reflex sight bridged onto the Deuce\'s rib, painting a bright aiming point over both barrels and tightening the pattern.',
  },
  billhookLam: {
    price: 700, wave: 9,
    lore: 'A rail laser sight under the Billhook\'s tube, projecting a steady red point and bringing the shotgun to the eye thirty percent faster.',
  },
  billhookLight: {
    price: 150, wave: 0,
    lore: 'A weapon light clamped beside the Billhook\'s magazine tube, always on so dark hallways stay lit through all eight semi-auto shells.',
  },
  billhookTube: {
    price: 650, wave: 10,
    lore: 'An extended magazine tube for the Billhook, raising capacity from eight shells to eleven for sustained semi-auto room clearance.',
  },
  billhookFlechette: {
    price: 900, wave: 9,
    lore: 'Twenty-one steel flechette darts per Billhook shell. Goes straight through body armour at semi-auto speed and leaves every target bleeding.',
  },
  billhookDragon: {
    price: 1100, wave: 10,
    lore: 'Dragon\'s breath incendiary shells for the Billhook. Turns every pull into a scorching tongue of fire and bouncing sparks that sets rooms alight.',
  },
  billhookSlug: {
    price: 850, wave: 10,
    lore: 'Heavy twelve-gauge slugs for the Billhook: one true-flying projectile dealing two hundred damage and shattering armour plates on impact.',
  },
  // The Mattock's (docs/proposals/mattock.md). Every lock lands by wave 5 in Endless Humans (`lockWave`), after the gun's 4.
  mattockSlug: {
    price: 900, wave: 8,
    lore: 'A 23 mm lead slug for the Mattock, a cannonball in all but paperwork. It passes through the man in front and the four queuing behind him, and stops at the first wall, which the Office has been assured will hold. Personnel are reminded to form single file only when instructed.',
  },
  mattockRubber: {
    price: 500, wave: 8,
    lore: 'Rubber bullets for the Mattock: one heavy rubber round a shell. It does not wound, it does not bleed, and it does not leave a mark the Council would have to explain. The recipient lies down and reconsiders his position for some time.',
  },
  mattockFlash: {
    price: 700, wave: 8,
    lore: 'A flash shell. It bursts where it lands with a white light and a sharp report, and everyone within six metres forgets what they were doing. No damage is billed. Attention is billed separately.',
  },
  mattockDragon: {
    price: 1100, wave: 10,
    lore: 'Dragon\'s breath in a twenty-three millimetre hull: a yard of magnesium fire per pull. The Mattock was already too much. Procurement has stopped asking what too much is for.',
  },
  mattockFlechette: {
    price: 900, wave: 9,
    lore: 'Forty-four steel darts to a Mattock shell. They go through plates, they go through the man, and they stay in whatever is behind him as a record of the visit.',
  },
  mattockSawn: {
    price: 500, wave: 8,
    lore: 'The Mattock\'s barrel, shortened by someone in a hurry. A wider pattern, a shorter reach, and a gun that leaves the holster a tenth of a second sooner. Do not ask who shortened it.',
  },
  mattockLong: {
    price: 600, wave: 9,
    lore: 'A long barrel with a choke for the Mattock. The pattern stays together to twenty-two metres, which the Council considers a reasonable distance at which to begin a conversation.',
  },
  mattockTube: {
    price: 650, wave: 10,
    lore: 'An extended magazine tube: six shells where there were four. The tube is nearly as thick as the barrel and adds a weight the Office describes as reassuring.',
  },
  mattockBrake: {
    price: 700, wave: 9,
    lore: 'A ported muzzle brake. The gas goes out of the sides instead of into your shoulder, which halves the kick and the shake. The people standing beside you are not covered.',
  },
  mattockDuckbill: {
    price: 800, wave: 10,
    lore: 'A duckbill choke: the Mattock\'s muzzle, flattened by hydraulic press into a slot. The shot leaves in a line instead of a circle and is distributed across the crowd the way the Council distributes blame: evenly, sideways, and never upward.',
  },
  mattockPound: {
    price: 900, wave: 10,
    lore: 'The Pound of Flesh: a long full choke. Every pellet in the shell is delivered to one recipient, in full, in a single payment. Designed by the Office\'s Collections division for debts that cannot be split between members of the household.',
  },
  mattockGrease: {
    price: 700, wave: 10,
    lore: 'The Mattock\'s action bars, polished and greased. The pump closes a quarter of a second sooner. It is still a pump: one pull, one shell, one form signed in triplicate.',
  },
  mattockWalnut: {
    price: 450, wave: 8,
    lore: 'A walnut stock with a proper wrist and a thick rubber pad, in place of the steel rod and the pistol grip. The muzzle climbs less and the shoulder complains less. It is slower out of the holster, being furniture.',
  },
  mattockRibbed: {
    price: 400, wave: 9,
    lore: 'A heavy ribbed steel forend. The gun stays steadier through the blast and kicks a little less, and takes longer to raise, as anything this sincere would.',
  },
  mattockSlick: {
    price: 400, wave: 9,
    lore: 'A short, slick polymer forend. The Mattock comes out of the holster and up to the eye noticeably sooner. Nothing else about it is light.',
  },
  mattockDot: {
    price: 400, wave: 8,
    lore: 'A low reflex sight on the Mattock\'s receiver rail: a clean dot over a barrel the width of a cup.',
  },
  mattockLight: {
    price: 150, wave: 0,
    lore: 'A weapon light clamped to the Mattock\'s barrel band, always on, so the four shells are spent on what was actually there.',
  },
  mattockLam: {
    price: 450, wave: 8,
    lore: 'A rail laser sight for the Mattock, projecting a steady red point and bringing the gun to the eye thirty percent faster. The point is mostly a courtesy at this calibre.',
  },
  // The AUGER's (docs/proposals/auger.md section 3). Every lock lands by wave 6 in Endless Humans (`lockWave`), the gun's at 4.
  gaffScope: {
    price: 700, wave: 13,
    lore: 'Four-power glass for a cannon that throws anchors. The contractor may now read the name tape on an employee before requesting a meeting.',
  },
  augerScope: {
    price: 700, wave: 8,
    lore: 'A tank gunner\'s telescope, moved to the middle of the rifle after eighty years of complaints. Six times closer to a decision you have already made. The dial reports how far away it was.',
  },
  augerBipod: {
    price: 900, wave: 9,
    lore: 'The legs were always there. This form authorises you to put them down. Stand still and the rifle stops arguing.',
  },
  augerTungsten: {
    price: 1600, wave: 10,
    lore: 'A harder core for the same round. It goes further into the problem and makes less of a scene on the way out. The Sabot\'s legal team has been notified.',
  },
  augerScab: {
    price: 1800, wave: 11,
    lore: 'A soft nose that flattens on arrival. The round stays on your side of the wall. The wall does not. Occupants are advised that cover is now a delivery method.',
  },
  augerDirector: {
    price: 1100, wave: 10,
    lore: 'Glass that lights up everyone the next shell will involve. Those not lit are asked to stand closer together.',
  },
  augerHeavy: {
    price: 2200, wave: 13,
    lore: 'Less shell, more charge. It no longer passes through anything. Nothing it meets is left to be passed through.',
  },
  augerNear: {
    price: 1900, wave: 12,
    lore: 'A fuze that accepts near enough. The first shell in Council service to grade on a curve. Cover has been notified, and is upset.',
  },
  augerFire: {
    price: 1700, wave: 11,
    lore: 'The charge is thermite. It continues to make its point after the shell has finished. Occupants may leave by any exit that is not on fire.',
  },
  augerLate: {
    price: 2000, wave: 14,
    lore: 'The shell arrives on time and goes off one second late. During that second the recipient is Council property and should be kept away from friends.',
  },
  augerBrake: {
    price: 1200, wave: 10,
    lore: 'Taken from a tank, which did not object. It turns the kick sideways, into anyone standing beside you who should not be. Fires a quarter faster.',
  },
  augerLong: {
    price: 1500, wave: 12,
    lore: 'Another foot of barrel, on the principle that the shell should be given time to think about what it is about to do.',
  },
  augerShort: {
    price: 1300, wave: 11,
    lore: 'The barrel, less most of the barrel. Quick to the shoulder. The recoil is now a means of transport, for which a travel allowance is not payable.',
  },
  augerTray: {
    price: 1500, wave: 13,
    lore: 'A second deck under the first. When the top one is empty the lower one comes up and carries on, which is more than can be said for the department.',
  },
  augerMotor: {
    price: 2400, wave: 15,
    lore: 'An electric motor on the cocking gear. The rifle now fires for as long as you hold the trigger. The manufacturer described this as a misunderstanding.',
  },
  augerShield: {
    price: 1600, wave: 12,
    lore: 'Two sheets of armour with a slot to look through, as fitted to larger guns and smaller men. Stops most of what comes from the front. The back remains your own affair.',
  },
  augerCrank: {
    price: 600, wave: 9,
    lore: 'A longer handle and a kinder ratio. One turn where the manufacturer asked for three. The manufacturer was not consulted, on the grounds that he is a museum.',
  },
  bodkinAcog: {
    price: 700, wave: 8,
    lore: 'A four-power optic replacing the Bodkin\'s low-power rib sight, turning the zero-spread flechette bursts into long-range armour surgery.',
  },
  bodkinMag: {
    price: 550, wave: 9,
    lore: 'An extended thirty-six-round clear polymer magazine for the Bodkin, giving twelve three-round flechette bursts before a reload.',
  },
  bodkinBurst5: {
    price: 800, wave: 9,
    lore: 'A five-round burst cam for the Bodkin, firing five darts at twelve hundred rounds a minute per pull with a slightly longer recovery pause.',
  },
  bodkinAuto: {
    price: 1100, wave: 9,
    lore: 'A machined full-auto sear replacing the Bodkin\'s burst ratchet, letting the flechette rifle run continuous twelve-hundred-RPM streams while the trigger stays down.',
  },
  bodkinTungsten: {
    price: 950, wave: 10,
    lore: 'Dense tungsten-core flechettes for the Bodkin, doubling wall penetration to over three metres and dealing heightened damage to bosses and vehicles.',
  },
  bodkinLight: {
    price: 150, wave: 0,
    lore: 'A compact weapon light tucked into the Bodkin\'s pale polymer fore-end, always on so the dart bursts find every dark corner.',
  },
  // Tactical rail laser sights (weapons/mods.ts LAM_GUNS; billhookLam above): every rifle and shotgun.
  shotgunLam: {
    price: 450, wave: 1,
    lore: 'A barrel-clamp laser sight on the pump\'s right side, painting a red point downrange and bringing the bead to the eye thirty percent faster.',
  },
  gimletLam: {
    price: 500, wave: 1,
    lore: 'A rail-mounted laser aiming module on the Gimlet\'s right handguard, clear of the launcher and cutting aim time by thirty percent.',
  },
  harrowLam: {
    price: 550, wave: 2,
    lore: 'A side-rail laser sight on the Harrow\'s fore-end. Marks the target before the round introduces itself to the wall behind them, and aims thirty percent faster.',
  },
  awlLam: {
    price: 550, wave: 2,
    lore: 'A long-reach laser module on the Awl\'s right fore-end tip for quick hip work between scope shots, speeding ACOG sight acquisition by thirty percent.',
  },
  thresherLam: {
    price: 600, wave: 3,
    lore: 'A right-flank laser sight on the Thresher\'s handguard, holding a bright red reference while the drum climbs and raising the sights thirty percent faster.',
  },
  deuceLam: {
    price: 600, wave: 6,
    lore: 'A barrel-mounted laser sight on the Deuce\'s right tube, tilting open with the action and marking the centre of the blast before both barrels answer.',
  },
  sabotLam: {
    price: 650, wave: 6,
    lore: 'A long-reach tactical laser clamped to the Sabot\'s free-float handguard, letting contractors line up hip-fired anti-armour darts without waiting on the scope.',
  },
  flailLam: {
    price: 650, wave: 7,
    lore: 'A rail laser sight on the Flail\'s right flank, keeping the first round of a hundred-round belt on target and bringing the sights up thirty percent sooner.',
  },
  bodkinLam: {
    price: 650, wave: 8,
    lore: 'A low-profile laser sight tucked on the Bodkin\'s right fore-end opposite the light, marking zero-spread flechette bursts and aiming thirty percent faster.',
  },
  bodkinOicw: {
    price: 1500, wave: 10,
    lore: 'An over-barrel semi-auto 20 mm smart grenade launcher with five-round cassette mags and a laser rangefinder. Hold R to switch tubes; aim and tap Shift to lase a wall or ledge and program every shell to airburst a metre and a half behind it.',
  },
  // SHEAR hyperburst assault rifle mods: optics, hyperburst internals, magazines, barrels, muzzle devices, rounds, magwell, light & LAM.
  shearDot: {
    price: 350, wave: 5,
    lore: 'A side-dovetail reflex sight clamped clear of the SHEAR\'s reciprocating carriage, giving a clean red dot for two-round double-taps.',
  },
  shearAcog: {
    price: 700, wave: 6,
    lore: 'Four-power glass on the SHEAR\'s side bridge, turning the zero-climb hyperburst into a mid-range pair of identical holes.',
  },
  shearBurst3: {
    price: 950, wave: 8,
    lore: 'A twin-pulley cam upgrade that lifts the SHEAR\'s delayed-blowback hyperburst from two rounds at eighteen hundred RPM to three rounds at twenty-one hundred RPM before the recoil catches up.',
  },
  shearFast: {
    price: 750, wave: 7,
    lore: 'A lightened sustained-auto sear that raises the SHEAR\'s follow-on automatic rate from six hundred to eight hundred RPM once the hyperburst finishes.',
  },
  shearMag: {
    price: 600, wave: 6,
    lore: 'A quad-stack sixty-round canted casket magazine for the SHEAR. Doubles the capacity on the same angled well; Procurement notes that thirty hyperbursts is considered a thorough conversation.',
  },
  shearLong: {
    price: 850, wave: 7,
    lore: 'An extended heavy carriage barrel for the SHEAR, pushing damage to fifty-two, punching deeper through cover, and holding full damage at any range.',
  },
  shearShort: {
    price: 800, wave: 6,
    lore: 'A cut-down carbine carriage for the SHEAR that lifts sustained fire rate by fifteen percent, cuts burst recovery, and speeds draw and sight acquisition.',
  },
  shearCan: {
    price: 650, wave: 5,
    lore: 'A high-pressure suppressor threaded onto the SHEAR\'s reciprocating barrel, keeping both hyperburst rounds quiet enough to share one complaint form.',
  },
  shearBrake: {
    price: 500, wave: 5,
    lore: 'A tuned twin-chamber compensator replacing the factory figure-8 brake, cutting sustained-auto climb by forty-five percent, kick by a third, and burst recovery by fifteen percent.',
  },
  shearAp: {
    price: 550, wave: 5,
    lore: 'Steel-cored armour-piercing rounds for the SHEAR. Two hyperburst darts on the exact same spot persuade most plates on the first pull.',
  },
  shearHp: {
    price: 550, wave: 5,
    lore: 'Hollow-point rounds for the SHEAR: ruinous two-round clusters against unarmoured targets, polite against ballistic plate.',
  },
  shearPlusP: {
    price: 500, wave: 0,
    lore: 'Overpressure loads for the SHEAR: twenty percent more damage per round across both the hyperburst and sustained auto.',
  },
  shearMagwell: {
    price: 300, wave: 5,
    lore: 'A canted CNC-flared magazine funnel bolted to the SHEAR\'s angled well, seating thirty- and sixty-round magazines fifteen percent faster.',
  },
  shearLight: {
    price: 150, wave: 0,
    lore: 'A compact weapon light clamped under the SHEAR\'s guide rod, always on so the hyperburst lands in the dark as cleanly as in daylight.',
  },
  shearLam: {
    price: 550, wave: 5,
    lore: 'A right-flank laser aiming module mounted on the SHEAR\'s outer chassis, clear of the moving barrel and cutting sight-raise time by thirty percent.',
  },
  // The Lance's nine mods (weapons/lanceMods.ts). Every lock lands at wave 8 or 9 of Endless Humans (including Office) through `lockWave`.
  lanceScope: {
    price: 1400, wave: 16,
    lore: 'A four-power railgun optic mounted on the Lance\'s upper bridge. Right-click aims down the glass, Shift holds your breath, and any Prism fan narrows cleanly down the sightline; Procurement notes that the beam still does not bend around corners.',
  },
  lanceOvercharge: {
    price: 2500, wave: 18,
    lore: 'Twin dorsal over-voltage banks that push a full beam or giant plasma ball into an orbital-class third stage. Holding it past capacity triggers an automatic thermal vent and a brief lockout so the operator remains countable.',
  },
  lanceQuickCap: {
    price: 1800, wave: 16,
    lore: 'Low-impedance charging rails that cut full charge from 1.3 seconds to 0.8 in both Beam and Ball modes, at the cost of one fewer wall on a rail shot. Procurement advises choosing rooms with thinner walls.',
  },
  lancePrism: {
    price: 2400, wave: 18,
    lore: 'A precision beryllium beam splitter bolted across the emitter. A full charge leaves as three beams—or three giant plasma orbs—in a fixed fan, tripling the paperwork per corridor.',
  },
  lanceStorage: {
    price: 1700, wave: 17,
    lore: 'A side-mounted capacitive storage cell. Reach full charge, release to bank it for six seconds while you dash, slide, wall-run, or toggle Beam and Ball modes, and press the trigger whenever the angle improves.',
  },
  lanceRapid: {
    price: 1600, wave: 16,
    lore: 'A high-frequency plasma injector that cycles ball shots at roughly twice the issued rate and trims post-shot recovery across every mode. Stacks with any ball payload; the Council bills the extra cells automatically.',
  },
  lanceSticky: {
    price: 1900, wave: 17,
    lore: 'Adhesive containment shells for the Lance\'s plasma balls. Each ball—giant ones included—latches onto whatever it meets, pops a second later, or shatters into a radial sticky cluster when struck by a beam.',
  },
  lanceArc: {
    price: 2000, wave: 17,
    lore: 'Unshielded magnetic plasma balls that discharge arcs of lightning into every nearby recipient as they pass, or open a hovering lightning supercell when struck mid-flight by a beam. Not recommended near sensitive electronics.',
  },
  lanceImplosion: {
    price: 2200, wave: 18,
    lore: 'Collapsed-field plasma balls that open a brief gravity vortex on impact—or a room-wide super-singularity if detonated mid-flight by a beam—gathering nearby personnel and loose remains into one tidy pile before popping them back out. Procurement has requested video.',
  },
};

export const modWares = (contract: ContractId): Readonly<Record<ModId, Ware>> =>
  Object.fromEntries(Object.entries(MOD_CATALOGUE).map(([id, ware]) => [id, { ...ware, wave: lockWave(contract, ware.wave) }])) as Record<ModId, Ware>;
export const MOD_WARES = modWares(ACTIVE.def.id);

/** The menu's heading and its small print. */
export const SHOP_COPY = {
  title: 'Procurement',
  form: 'Form 7742-P',
  terms: 'Purchases are no longer final. The Council buys back at half price, which is more than it offers for the purchaser.',
} as const;
