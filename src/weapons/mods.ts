/**
 * Weapon mods (docs/proposals/weapons-update.md, section 10): bought and fitted at the Crucible's shop between waves, never
 * switched in a fight. Each one belongs to one gun and is a patch over that gun's row in WEAPONS: `Weapons.fitMod` swaps the
 * slot's row for the patched copy, so everything that fires reads it with no branch of its own. What a mod looks like on the
 * gun (a part, a sight, a muzzle) is the gun's ViewDef's `mods` entry (src/weapons/viewmodels).
 */
import type { AmmoLoad } from '../core/contracts';
import type { ChargeKind, ModId, WeaponId } from '../core/gameplay';
import { ADS_ZOOM } from './adsZoom';
import { AMMO, TUNING, WEAPONS, breakLoad, quiverFoley, type SoundLayer, type WeaponDef } from './data';
import { KILN_MODS, type KilnFit } from './kilnMods';
import { QUIVER_MODS, quiverResolved, type QuiverFit } from './quiverMods';
import { LANCE_MODS, type LanceFit } from './lanceMods';
import { CHARGES } from './chargeData';
import { SLUG, pumpCues } from './mattock';
import { AUGER_BRACE, AUGER_GUARD, AUGER_HE, AUGER_PARTS, AUGER_SCAB_SPALL, AUGER_SWEEP, AUGER_TUNGSTEN_SPALL } from './auger';
import { SPRIG } from './sprig';
import { SABOT_BRACE, SABOT_BRACE_RATE, SABOT_COIL, SABOT_FINS, SABOT_MAG, SABOT_RELEASE, SABOT_ZOOMS } from './sabot';

export interface ModDef {
  id: ModId;
  /** The gun it fits. */
  weapon: WeaponId;
  name: string;
  /** What it changes in the gun's row. */
  patch: Partial<WeaponDef>;
  /** A gun takes one of each: an optic, and a kind of round. Fitting one takes off any other of its slot on the same gun. */
  slot?: 'sight' | 'handle' | 'chamber' | 'ammo' | 'mag' | 'barrel' | 'length' | 'trigger' | 'choke' | 'hammer' | 'grip' | 'loader' | 'muzzle' | 'motor' | 'bus' | 'helix' | 'capacitor' | 'ball' | 'stock' | 'furniture' | 'forend' | 'shield';
  /** What it changes worked out from the row as every fitted mod's `patch` left it: a mod that stacks with another on the same part. */
  adjust?: (def: WeaponDef) => Partial<WeaponDef>;
  /**
   * Other slots this mod shuts on its gun (the Harrow's SD barrel is its own suppressor, so it takes no muzzle device): fitting it
   * takes off whatever sits there, and fitting a mod there takes it off, as two mods of one slot do. See `modsClash`.
   */
  excludes?: readonly NonNullable<ModDef['slot']>[];
  /**
   * A calibre conversion: `row` is laid over the gun's own before anything else, and every other mod works on that. A mod's
   * damage, penetration and rate, written against the gun as it left the factory, keep their share of the new round's
   * (`moddedDef`). `quiet` is the report through a can.
   */
  chambering?: { readonly row: Partial<WeaponDef>; readonly quiet: readonly SoundLayer[] };
}

const smg = WEAPONS.smg;
/**
 * The Ultramag's compensator: 15% more shots a minute, and its ports throw the gas up and the muzzle down, so it climbs under half
 * as far (the camera's kick, the rig's recoil spring and the clip's own flip, viewmodels/models/ultramag.ts). The slide's travel
 * is untouched.
 */
export const COMP = { rate: 1.15, flip: 0.45 } as const;
/** The Ultramag's race-gun slide and hair trigger: 28% and 25% faster semi-auto cadence, with a snappier 56% slide cycle. */
export const ULTRAMAG_SLIDE = { rate: 1.28, cycle: 0.56 } as const;
export const ULTRAMAG_TRIGGER = { rate: 1.25 } as const;
const hmg = WEAPONS.piledriver;
/**
 * The Trommel's improved gear ratio (owner, 2026-12-31): a quarter more rounds a second on whatever the motor gives it, and
 * the cone three times as wide (0.012 to 0.036 rad, 2.1 degrees: a circle 0.72 m across at 10 m). The owner's own exception
 * to "bullets go where the crosshair is"; the gun without it keeps its 0.012.
 */
export const TROMMEL_GEAR = { rate: 1.25, spread: 3 } as const;
/** Either Trommel sight's: what is drawn of the flash while aimed, or the barrage fills the sight picture with fire. */
const TROMMEL_AIM_FLASH = 0.32;
/** The Trommel's tracer belt: one round in this many burns. */
export const TROMMEL_TRACER_EVERY = 5;
/**
 * The twin Trommel: a second cluster geared to the first, so twice the rounds a second on top of every other mod, and the
 * second gun's own can (magazine, reserve and cap doubled). `feel`: each round's share of the kick, shake and punch, or
 * eighty a second would shake the picture to pieces.
 */
export const TROMMEL_TWIN = { rate: 2, ammo: 2, feel: 0.6 } as const;
const awl = WEAPONS.awl;
/**
 * The Awl's extended barrel: more of the powder burns in the bore, so the round leaves faster. `penetration` m more budget (one
 * more body), plates met as a heavy round (half of it gets past instead of none), and a longer, brighter vapor wake ('scoutLong').
 * With AP it goes through plates as the Sabot's dart does: the piece it passes is torn off and the round lands in full.
 */
export const AWL_BARREL = { penetration: 0.4 } as const;
/** The Awl's greased bolt: the whole cycle, every cue and the model's bolt with it, at this share: 0.65 s to 0.49 (92 to 123 a minute). */
export const GREASE = 0.75;
/**
 * The Mattock's mods (docs/proposals/mattock.md). `MATTOCK_GREASE`: the greased pump's share of the pump (0.95 s to 0.7), the
 * cues and the model's forend with it. `MATTOCK_BRAKE`: what the muzzle brake leaves of the kick, shake and FOV punch and of the
 * gun's recoil. The stock and the forends: `MATTOCK_STOCK`, `MATTOCK_RIBBED`, `MATTOCK_SLICK`.
 */
export const MATTOCK_GREASE = 0.7 / 0.95;
export const MATTOCK_BRAKE = { kick: 0.5, shake: 0.5, fovPunch: 0.6, recoil: 0.7 } as const;
/**
 * The duckbill choke's flat fan (owner, 2026-12-03): the pattern `x` times as wide across and `y` times as tall as the round
 * cone (core/math.ts `randomInSpread`), in the muzzle slot, so it and the brake exclude each other.
 */
export const MATTOCK_DUCKBILL = { x: 1.8, y: 0.35 } as const;
/**
 * The Pound of Flesh choke (owner, 2026-12-04: the duckbill's opposite, "a pound of flesh" into one man): the cone `spread`
 * times as wide (0.14 to 0.0168, a disc 0.34 m across at 10 m; 0.012 behind the long barrel, the multipliers stacking), the
 * falloff's start and end `reach` times as far out and its floor at least `floor`, and the cap on one body lifted
 * (`pullCap`: none on a man, a boss at mattock.ts `BOSS_PULL_CAP`). In the muzzle slot: brake, duckbill or this.
 */
export const MATTOCK_POUND = { spread: 0.12, reach: 1.5, floor: 0.55 } as const;
export const MATTOCK_STOCK = { kick: 0.72, recoil: 0.8, draw: 0.05 } as const;
export const MATTOCK_RIBBED = { shake: 0.72, kick: 0.88, ads: 0.07 } as const;
export const MATTOCK_SLICK = { draw: 0.72, ads: 0.68 } as const;
/** The Harrow's AK5-style folding stock: lighter handling (faster draw & ADS) for a modest bump in visual kick/recoil. */
export const HARROW_STOCK = { draw: 0.82, ads: 0.85, kick: 1.18, recoil: 1.12 } as const;
/**
 * The Harrow's 9 mm conversion: the SMG's rate and a touch more than its round (27 to 25; owner, 2026-12-27: "slightly more
 * damaging than an SMG"), next to no kick, quicker to the shoulder, and past 40 m it fades. Walls stop it. Reads as the SMG's round to a wound or a wall (`chamber`).
 */
export const HARROW_9MM = {
  chamber: '9mm', magSize: 30, maxReserve: 360, reloadTime: 1.2, drawTime: 0.18,
  interval: 60 / 800, damage: 27, severMult: 1, force: 6, armour: 'light', penetration: 0,
  falloff: { from: 40, to: 90, floor: 0.5 },
  muzzle: 'smg', tracer: 'bullet', casing: 'pistol',
  sounds: [{ id: 'smg_shot', pitch: 0.94, pitchJitter: 0.03 }],
  recoil: 0.75, kick: 0.0018, shake: 0.0048, fovPunch: 0.1, impactScale: 1,
  ads: { zoom: 0.4, time: 0.16 },
} as const satisfies Partial<WeaponDef>;
/**
 * The Harrow's 5.56 conversion: the Gimlet's round and a touch more (42 to 40, at 750 a minute to 800; owner, 2026-12-27: "around
 * the Gimlet, if not just a touch more"), most of it out to 160 m, on through the thinnest cover. Plates stop it as they stop the Gimlet's.
 */
export const HARROW_556 = {
  chamber: '556', magSize: 30, maxReserve: 360, reloadTime: 1.25, drawTime: 0.2,
  interval: 60 / 750, damage: 42, severMult: 1.4, force: 17, armour: 'light', penetration: 0.15,
  falloff: { from: 75, to: 160, floor: 0.8 },
  muzzle: 'rifle', tracer: 'carbine', casing: 'rifle',
  sounds: [{ id: 'gimlet_shot', pitch: 0.95, pitchJitter: 0.03 }],
  recoil: 0.85, kick: 0.0036, shake: 0.0075, fovPunch: 0.32, impactScale: 1.15,
  ads: { zoom: 0.4, time: 0.18 },
} as const satisfies Partial<WeaponDef>;
/** An ACOG's view: four times the hip view's magnification (90 to 28 degrees), twice the red dot's. See docs/notes/weapons.md. */
const ACOG = { zoom: 0.69, time: 0.24 } as const;
const DOT = { zoom: 0.4, time: 0.2 } as const;
const HOLO = { zoom: 0.42, time: 0.19 } as const;
/**
 * The Harrow's integrated sight: three times the hip view's magnification (90 to 36.9 degrees: tan 45 / 3 = tan 18.4), between
 * the holo's 2x and the ACOG's 4x, and up a shade quicker than the ACOG (0.22 s to its 0.24): it sits lower, in the handle.
 */
export const HARROW_ISIGHT = { zoom: 0.59, time: 0.22 } as const;
/**
 * The Furrow's mods (docs/proposals/furrow-rifle.md section 3). `FURROW_SCOPE`: the trench scope's view, three-power as the
 * Harrow's integrated sight (zoom 0.59), a touch slower to the eye than the irons (0.30 s to 0.24). `FURROW_SAWN`: the
 * cut-down's draw, its share of the aim time (0.24 to 0.17 s), its falloff (full to 18 m, half from 45 m), the share of the
 * penetration it keeps (1.2 to 0.6 m) and its louder, jumpier shot. `FURROW_LONG`: the long barrel's damage, its extra
 * penetration (`AWL_BARREL`'s), and the seconds it adds to the draw and the aim.
 */
export const FURROW_SCOPE = { zoom: 0.59, time: 0.3 } as const;
export const FURROW_SAWN = {
  draw: 0.18, ads: 0.17 / 0.24, falloff: { from: 18, to: 45, floor: 0.5 }, penetration: 0.5,
  kick: 1.6, shake: 1.7, fovPunch: 1.8,
} as const;
export const FURROW_LONG = { damage: 1.15, penetration: AWL_BARREL.penetration, draw: 0.04, ads: 0.04 } as const;

/** Shredder needles' rate: `AMMO.needle.rpm` more rounds a minute on whatever interval the gun has by then. */
export const needleInterval = (interval: number): number => 60 / (60 / interval + AMMO.needle.rpm);

/** The guns that take AP, HP and +P rounds: the SMG, the rifles and the four pistols. */
export const AMMO_GUNS: readonly WeaponId[] = ['smg', 'gimlet', 'harrow', 'shear', 'rivet', 'ultramag', 'autoraffica', 'tacker', 'sprig', 'judge', 'awl', 'flail', 'furrow'];

/** AP and HP specialise in plates and flesh; +P multiplies damage and keeps ball penetration and plate rules. */
function rounds(gun: WeaponId, load: Exclude<AmmoLoad, 'flechette' | 'api' | 'dragon' | 'rubber' | 'flash' | 'pyro'>): ModDef {
  const row = WEAPONS[gun];
  const ap = load === 'ap';
  return {
    id: `${gun}${ap ? 'Ap' : load === 'hp' ? 'Hp' : 'PlusP'}` as ModId, weapon: gun,
    name: load === 'plusP' ? '+P rounds' : `${load.toUpperCase()} rounds`, slot: 'ammo',
    patch: {
      load, tracer: load, damage: row.damage * AMMO[load].flesh,
      penetration: load === 'hp' ? 0 : row.penetration + (ap ? AMMO.ap.penetration : 0),
    },
  };
}

/**
 * The guns that take a weapon light: every rifle, shotgun and pistol, not the heavies or the Sabot. Always on while fitted (no key
 * for it), it is the rig's one spotlight (viewmodels/rig.ts `updateLight`) and changes nothing in the row.
 */
export const LIGHT_GUNS = [
  'smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'awl', 'shotgun', 'thresher', 'deuce', 'billhook', 'judge', 'rivet', 'ultramag', 'autoraffica', 'tacker',
  'mattock', 'sprig',
] as const satisfies readonly WeaponId[];
export const lightOf = (gun: (typeof LIGHT_GUNS)[number]): ModId => `${gun}Light`;
const light = (gun: (typeof LIGHT_GUNS)[number]): ModDef => ({ id: lightOf(gun), weapon: gun, name: 'Weapon light', patch: {} });

/**
 * The guns that take a tactical rail laser sight: every rifle and shotgun. Projects a crosshair-aligned red beam and dot
 * (viewmodels/lam.ts) and, where the gun aims down sights, brings it to the eye 30% faster (matching `billhookLam`).
 */
export const LAM_GUNS = [
  'gimlet', 'harrow', 'shear', 'bodkin', 'flail', 'awl', 'sabot', 'shotgun', 'thresher', 'deuce', 'billhook', 'mattock',
] as const satisfies readonly WeaponId[];
export const lamOf = (gun: (typeof LAM_GUNS)[number]): ModId => `${gun}Lam`;
const laserSight = (gun: (typeof LAM_GUNS)[number]): ModDef => ({
  id: lamOf(gun), weapon: gun, name: 'Laser sight', patch: {},
  adjust: d => (d.ads ? { ads: { ...d.ads, time: d.ads.time * 0.7 } } : {}),
});

/** The guns that take flechettes: every one that fires pellets. The Judge fires one slug, so it does not. */
export const FLECHETTE_GUNS = ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock'] as const satisfies readonly WeaponId[];
export const flechetteOf = (gun: (typeof FLECHETTE_GUNS)[number]): ModId => `${gun}Flechette`;
/**
 * Flechettes, the shotguns' AP (AMMO.flechette): 3.5 times the pellets, each a quarter of one, in the gun's own cone, with a
 * needle of a tracer each, smaller marks on the wall, and a hiss over the report. The plate and bleed rules are enemies/damage.ts.
 */
function flechette(gun: (typeof FLECHETTE_GUNS)[number]): ModDef {
  const row = WEAPONS[gun];
  return {
    id: flechetteOf(gun), weapon: gun, name: 'Flechettes', slot: 'ammo',
    patch: {
      load: 'flechette', tracer: 'flechette', pellets: Math.round(row.pellets * AMMO.flechette.pellets),
      damage: row.damage * AMMO.flechette.flesh, impactScale: 0.4,
    },
    adjust: d => ({
      sounds: [...d.sounds, { id: 'bullet_flyby', volume: 0.55, pitch: 1.45, pitchJitter: 0.08 }],
    }),
  };
}

/** The guns that take Dragon's breath: the Thresher, the Billhook (Q9 default) and the Mattock. */
export const DRAGON_GUNS = ['thresher', 'billhook', 'mattock'] as const satisfies readonly WeaponId[];
export const dragonOf = (gun: (typeof DRAGON_GUNS)[number]): ModId => `${gun}Dragon`;
function dragon(gun: (typeof DRAGON_GUNS)[number]): ModDef {
  return {
    id: dragonOf(gun), weapon: gun, name: "Dragon's breath", slot: 'ammo',
    patch: { load: 'dragon', tracer: gun === 'mattock' ? 'mattockDragon' : 'dragon' },
  };
}

/** The guns that take API rounds: the Harrow and the Flail. Another gun takes them by joining this list (and ModId). */
export const API_GUNS = ['harrow', 'flail'] as const satisfies readonly WeaponId[];
export const apiOf = (gun: (typeof API_GUNS)[number]): ModId => `${gun}Api`;
/** API, armour-piercing incendiary: the gun's AP round (`rounds`), traced red, that sometimes sets the man alight (AMMO.api). */
function incendiary(gun: (typeof API_GUNS)[number]): ModDef {
  const ap = rounds(gun, 'ap');
  return { ...ap, id: apiOf(gun), name: 'API rounds', patch: { ...ap.patch, load: 'api', tracer: 'api' } };
}

/**
 * Flared magwell: 15% faster reload (`adjust` runs last, so it stacks with extended magazines and with akimbo's doubled reload).
 * Another gun joins by adding its id here (and ModId).
 */
export const MAGWELL_GUNS = ['harrow', 'gimlet', 'shear', 'ultramag', 'rivet', 'tacker', 'bodkin', 'sprig'] as const satisfies readonly WeaponId[];
export const magwellOf = (gun: (typeof MAGWELL_GUNS)[number]): ModId => `${gun}Magwell`;
export const MAGWELL_SCALE = 0.85;
const magwell = (gun: (typeof MAGWELL_GUNS)[number]): ModDef => ({
  id: magwellOf(gun), weapon: gun, name: 'Flared magwell', slot: 'loader', patch: {},
  adjust: d => ({ reloadTime: d.reloadTime * MAGWELL_SCALE }),
});

/**
 * The guns that take akimbo: the SMG and the four pistols. A second one in the left hand (viewmodels/models/index.ts `leftOf`), the
 * two fired in turn on a left click (Weapons.ts): twice the rate, two magazines, twice the reload. With no sights to look down,
 * right click is a zoom on the crosshair (`AKIMBO_ADS`, the viewmodel stays at the hip), so it takes the optic's slot. The
 * Ultramag's reflex sight has no slot and stays on, on both guns, for the look: nothing aims through it. It takes the Judge's fan away; the Autoraffica's smart aim goes dual, a lock a
 * gun (Weapons.ts `smartL`).
 * The magazine and the reload are worked out last (`adjust`), so an extended magazine or mag tape doubles with them.
 */
export const AKIMBO_GUNS = ['smg', 'rivet', 'ultramag', 'judge', 'autoraffica', 'tacker', 'sprig'] as const satisfies readonly WeaponId[];
export const akimboOf = (gun: (typeof AKIMBO_GUNS)[number]): ModId => `${gun}Akimbo`;
/** Akimbo's right click: the view narrows by this share, as irons do, and the guns stay where they are. */
export const AKIMBO_ADS = { zoom: 0.3, time: 0.15 } as const;
const akimbo = (gun: (typeof AKIMBO_GUNS)[number]): ModDef => ({
  id: akimboOf(gun), weapon: gun, name: 'Akimbo', slot: 'sight', patch: { akimbo: true, ads: AKIMBO_ADS },
  adjust: d => ({ magSize: d.magSize * 2, reloadTime: d.reloadTime * 2 }),
});

/**
 * Riot shield: fits any of the four pistols in the `sight` slot (excludes akimbo). Carried on the off-arm;
 * replaces ADS (and the Judge's fan) with raising the shield on right click.
 */
export const SHIELD_GUNS = ['rivet', 'ultramag', 'judge', 'autoraffica', 'tacker', 'sprig'] as const satisfies readonly WeaponId[];
export const shieldOf = (gun: (typeof SHIELD_GUNS)[number]): ModId => `${gun}Shield`;
const shield = (gun: (typeof SHIELD_GUNS)[number]): ModDef => ({
  id: shieldOf(gun), weapon: gun, name: 'Riot shield', slot: 'sight',
  patch: { shield: true, ads: undefined, altFan: undefined },
});

/**
 * A Kiln mod (kilnMods.ts has every number): it sets one part of the gun's fit, `WeaponDef.kiln`, which `Weapons.ts` fires by,
 * `Flames.ts` flies and `watch.ts` draws for the other players. Worked out in `adjust`, so the nozzle stacks with a fuel.
 */
function kilnMod(id: ModId, name: string, slot: NonNullable<ModDef['slot']>, part: KilnFit, patch: Partial<WeaponDef> = {}): ModDef {
  return { id, weapon: 'kiln', name, slot, patch, adjust: d => ({ kiln: { ...d.kiln, ...part } }) };
}

/** The AUGER's rate, on its legs or off them, times `k`. */
function augerRate(d: WeaponDef, k: number): Partial<WeaponDef> {
  return { interval: d.interval * k, ...(d.brace ? { brace: { ...d.brace, interval: d.brace.interval * k } } : {}) };
}

/**
 * A Quiver mod (quiverMods.ts): it sets one part of the launcher's fit, `WeaponDef.quiver`, which `Weapons.ts` paints and fires
 * by and `quiverRounds.ts` flies. Worked out in `adjust`, so the parts stack; `patch` is what the part changes of the row itself.
 */
function quiverMod(
  id: ModId, name: string, slot: NonNullable<ModDef['slot']>, part: QuiverFit, patch: Partial<WeaponDef> = {},
): ModDef {
  return { id, weapon: 'quiver', name, slot, patch, adjust: d => ({ quiver: quiverResolved({ ...d.quiver, ...part }) }) };
}
/**
 * A Lance mod (lanceMods.ts has every number): sets one part of `WeaponDef.lance` in `adjust` so independent slots
 * (sight, capacitor, barrel, mag, trigger, ball) stack cleanly on the same gun.
 */
function lanceMod(id: ModId, name: string, slot: NonNullable<ModDef['slot']>, part: LanceFit, patch: Partial<WeaponDef> = {}): ModDef {
  return { id, weapon: 'lance', name, slot, patch, adjust: d => ({ lance: { ...d.lance, ...part } }) };
}
const QM = QUIVER_MODS;
/** A satchel charge with a small blast of its own: the rest of what it does is in weapons/charges.ts. */
function charge(id: ModId, name: string, kind: Exclude<ChargeKind, 'demo' | 'ied'>): ModDef {
  const { radius, blast } = CHARGES[kind];
  return { id, weapon: 'satchel', name, slot: 'ammo', patch: { charge: kind, grenade: { ...WEAPONS.satchel.grenade!, radius, blast } } };
}

export const MODS: Readonly<Record<ModId, ModDef>> = {
  awlAcog: { id: 'awlAcog', weapon: 'awl', name: 'ACOG', slot: 'sight', patch: { scope: false, ads: ACOG } },
  awlAp: rounds('awl', 'ap'), awlHp: rounds('awl', 'hp'),
  awlCan: { id: 'awlCan', weapon: 'awl', name: 'Suppressor', patch: { muzzle: 'suppressed', sounds: [{ id: 'awl_suppressed_shot', pitchJitter: 0.02 }] } },
  // After the rounds in MOD_ORDER, so its wake shows over AP's streak and its budget adds to theirs (HP still stops in the first
  // body). The can goes on over its brake, so the two stack.
  awlBarrel: {
    id: 'awlBarrel', weapon: 'awl', name: 'Extended barrel', slot: 'barrel', patch: { armour: 'heavy', tracer: 'scoutLong' },
    adjust: d => ({
      muzzlePattern: d.muzzlePattern ?? 'brake',
      penetration: d.penetration > 0 ? d.penetration + AWL_BARREL.penetration : 0,
      ...(d.load === 'ap' ? { armorPiercing: true } : {}),
    }),
  },
  // The Furrow's (FURROW_* above). The bayonet changes nothing in the row: hold R switches the rifle to melee
  // (weapons/bayonetData.ts). The cut-down has no lug, so it shuts the muzzle slot and the bayonet with it.
  furrowBayonet: { id: 'furrowBayonet', weapon: 'furrow', name: 'Bayonet', slot: 'muzzle', patch: {} },
  furrowScope: { id: 'furrowScope', weapon: 'furrow', name: 'Trench scope', slot: 'sight', patch: { ads: FURROW_SCOPE } },
  furrowAp: rounds('furrow', 'ap'), furrowHp: rounds('furrow', 'hp'), furrowPlusP: rounds('furrow', 'plusP'),
  // After the sight and the rounds in MOD_ORDER, so it scales the aim the sight left and the penetration the rounds left.
  furrowSawn: {
    id: 'furrowSawn', weapon: 'furrow', name: 'Cut-down', slot: 'barrel', excludes: ['muzzle'],
    patch: {
      drawTime: FURROW_SAWN.draw, falloff: FURROW_SAWN.falloff, muzzle: 'carbineShort',
      // Louder about it: the same crack a touch higher and harder, as the Harrow's short barrel does.
      sounds: [{ id: 'furrow_shot', pitch: 1.07, volume: 1.2, pitchJitter: 0.03 }],
    },
    adjust: d => ({
      penetration: d.penetration * FURROW_SAWN.penetration,
      kick: d.kick * FURROW_SAWN.kick, shake: d.shake * FURROW_SAWN.shake, fovPunch: d.fovPunch * FURROW_SAWN.fovPunch,
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time * FURROW_SAWN.ads } } : {}),
    }),
  },
  // With any rounds: x1.15 on what they left (AP 239, HP 448.5, +P 359). HP still stops in the first body.
  furrowLong: {
    id: 'furrowLong', weapon: 'furrow', name: 'Long barrel', slot: 'barrel', patch: { tracer: 'scoutLong' },
    adjust: d => ({
      damage: d.damage * FURROW_LONG.damage,
      penetration: d.load === 'hp' ? 0 : d.penetration + FURROW_LONG.penetration,
      drawTime: d.drawTime + FURROW_LONG.draw,
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time + FURROW_LONG.ads } } : {}),
    }),
  },
  awlBolt: {
    id: 'awlBolt', weapon: 'awl', name: 'Greased bolt',
    patch: {
      interval: awl.interval * GREASE, cycleTime: awl.cycleTime! * GREASE,
      cycleFoley: awl.cycleFoley!.map(([at, id]) => [at * GREASE, id] as const),
    },
  },
  // +100 rounds a minute (800 to 900) and a tenth more a round; its own quieter report and a small dim flash.
  suppressor: {
    id: 'suppressor', weapon: 'smg', name: 'Suppressor',
    patch: { interval: 60 / (60 / smg.interval + 100), damage: smg.damage * 1.1, muzzle: 'suppressed', sounds: [{ id: 'smg_suppressed_shot', pitchJitter: 0.03 }] },
  },
  // A sight, not a number: the optic on the dust cover and its dot in the ADS picture (viewmodels/models/harrow.ts).
  reddot: { id: 'reddot', weapon: 'harrow', name: 'Red dot sight', patch: {}, slot: 'sight' },
  harrowHolo: { id: 'harrowHolo', weapon: 'harrow', name: 'Holo sight', patch: { ads: HOLO }, slot: 'sight' },
  // The ACOG (viewmodels/models/optics.ts), the Gimlet's own, for the Harrow: the view narrows to it.
  harrowAcog: { id: 'harrowAcog', weapon: 'harrow', name: 'ACOG', patch: { ads: ACOG }, slot: 'sight' },
  // A 3x sight built into the carry handle (viewmodels/models/harrow.ts `integratedSight`): takes the optic slot, so it and the
  // red dot, holo and ACOG exclude each other, and with no handle there is nothing to build it into: it shuts the handle slot.
  harrowIsight: { id: 'harrowIsight', weapon: 'harrow', name: 'Integrated sight', patch: { ads: HARROW_ISIGHT }, slot: 'sight', excludes: ['handle'] },
  // The carry handle off (free, the look only): the optics sit low on a rail on the receiver, and bare it brings its own flip-up
  // irons. The integrated sight is part of the handle, so the two take each other off (`excludes`).
  harrowFlatTop: { id: 'harrowFlatTop', weapon: 'harrow', name: 'Flat Top', patch: {}, slot: 'handle' },
  // The calibre conversions (owner, 2026-12-27): attachments that turn the Harrow into other guns. A slot of their own, so one or
  // neither; each brings its receiver, its magazines (30 and, extended, 40) and its round.
  harrow9mm: { id: 'harrow9mm', weapon: 'harrow', name: '9 mm conversion', slot: 'chamber', patch: {}, chambering: { row: HARROW_9MM, quiet: [{ id: 'smg_suppressed_shot', pitch: 0.95, pitchJitter: 0.03 }] } },
  harrow556: { id: 'harrow556', weapon: 'harrow', name: '5.56 conversion', slot: 'chamber', patch: {}, chambering: { row: HARROW_556, quiet: [{ id: 'gimlet_suppressed_shot', pitch: 0.96, pitchJitter: 0.03 }] } },
  // A slab-sided vented polymer handguard over the barrel and cocking tube, a length for the short, standard and long barrel. The
  // look only. The SD barrel is its own handguard, so the two take each other off.
  harrowForend: { id: 'harrowForend', weapon: 'harrow', name: 'Vented forend', slot: 'forend', patch: {} },
  // Harrow 2.0 mods: short barrel (+15% rate, 600→690 rpm; unsuppressed adds concussive visual/audio blast only, no aim change),
  // long marksman barrel (600→570 rpm, 60→72 dmg scaling ammo mods, +0.4 m penetration, heavy armour class, AP/API pierce plates),
  // suppressor (deep suppressed shot; on the short barrel it sits on the short barrel's muzzle), SD barrel (the short barrel's rate
  // with its own integral suppressor: exactly short barrel + suppressor, and no muzzle device fits it), muzzle brake (+5% rate), 40-round curved magazine,
  // AK5-style folding stock (quicker draw/ADS for a touch more visual kick), and tuned bolt (+15% rate, stacking to ~833 rpm).
  harrowShort: {
    id: 'harrowShort', weapon: 'harrow', name: 'Short barrel', slot: 'barrel',
    patch: { interval: WEAPONS.harrow.interval / 1.15 },
    adjust: d => (d.muzzle === 'suppressed'
      ? { recoil: d.recoil * 1.12 }
      // A 9 mm burns its powder in a short barrel: no blast, a touch sharper.
      : d.chamber === '9mm' ? { recoil: d.recoil * 1.12, sounds: [{ ...d.sounds[0]!, pitch: 1.02 }] }
      : d.chamber === '556' ? {
          muzzle: 'carbineShort', recoil: d.recoil * 1.3, kick: d.kick * 1.3, shake: d.shake * 1.5, fovPunch: d.fovPunch * 1.7,
          sounds: [{ ...d.sounds[0]!, pitch: 1.04, volume: 1.1 }],
        }
      : {
          muzzle: 'carbineShort',
          recoil: d.recoil * 1.48,
          kick: d.kick * 1.45,
          shake: d.shake * 1.85,
          fovPunch: d.fovPunch * 2.2,
          sounds: [{ id: 'harrow2_shot', pitch: 1.09, volume: 1.15, pitchJitter: 0.035 }],
        }),
  },
  // The SD barrel: what short barrel + suppressor give, in one part (690 rpm, the suppressed shot and flash, recoil x1.12), and it
  // shuts the muzzle slot. `harrow2.test.ts` holds it equal to that pair with every other Harrow mod.
  harrowSd: {
    id: 'harrowSd', weapon: 'harrow', name: 'SD barrel', slot: 'barrel', excludes: ['muzzle', 'forend'],
    patch: { interval: WEAPONS.harrow.interval / 1.15, muzzle: 'suppressed', sounds: [{ id: 'harrow2_suppressed_shot', pitchJitter: 0.03 }] },
    adjust: d => ({ recoil: d.recoil * 1.12 }),
  },
  harrowLong: {
    id: 'harrowLong', weapon: 'harrow', name: 'Long barrel', slot: 'barrel',
    patch: { interval: 60 / 570, armour: 'heavy', tracer: 'scoutLong' },
    adjust: d => ({
      damage: d.damage * (72 / WEAPONS.harrow.damage),
      penetration: d.load === 'hp' ? 0 : d.penetration + AWL_BARREL.penetration,
      ...((d.load === 'ap' || d.load === 'api') && d.chamber !== '9mm' ? { armorPiercing: true } : {}),
      // A lighter round gains reach from the barrel; a heavy rifle's bite on plates it never has.
      ...(d.chamber ? { armour: 'medium' } : {}),
      ...(d.falloff ? { falloff: { ...d.falloff, from: d.falloff.from * 1.3, to: d.falloff.to * 1.3 } } : {}),
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time + 0.03 } } : {}),
    }),
  },
  harrowCan: {
    id: 'harrowCan', weapon: 'harrow', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'harrow2_suppressed_shot', pitchJitter: 0.03 }] },
  },
  harrowBrake: { id: 'harrowBrake', weapon: 'harrow', name: 'Muzzle brake', slot: 'muzzle', patch: { muzzlePattern: 'brake' }, adjust: d => ({ interval: d.interval / 1.05 }) },
  harrowMag: { id: 'harrowMag', weapon: 'harrow', name: 'Extended magazine', slot: 'mag', patch: { magSize: 40 } },
  harrowStock: {
    id: 'harrowStock', weapon: 'harrow', name: 'Folding stock', slot: 'stock', patch: {},
    adjust: d => ({
      drawTime: d.drawTime * HARROW_STOCK.draw,
      kick: d.kick * HARROW_STOCK.kick,
      recoil: d.recoil * HARROW_STOCK.recoil,
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time * HARROW_STOCK.ads } } : {}),
    }),
  },
  // A black polymer fixed stock: the look only, handling as the walnut stock it replaces. Same slot as the folding stock.
  harrowGreen: { id: 'harrowGreen', weapon: 'harrow', name: 'Green polymer', slot: 'furniture', patch: {} },
  harrowBlack: { id: 'harrowBlack', weapon: 'harrow', name: 'Black polymer', slot: 'furniture', patch: {} },
  harrowPoly: { id: 'harrowPoly', weapon: 'harrow', name: 'Polymer stock', slot: 'stock', patch: {} },
  // A black hollow stock hinged on its own end cap: the look only, as the polymer one.
  harrowSkeleton: { id: 'harrowSkeleton', weapon: 'harrow', name: 'Skeleton stock', slot: 'stock', patch: {} },
  harrowBolt: {
    id: 'harrowBolt', weapon: 'harrow', name: 'Tuned bolt', slot: 'trigger', patch: {},
    adjust: d => ({ interval: d.interval / 1.15 }),
  },
  // Every dart is a Raufoss round (raufoss.ts), as the Piledriver's held R loads. The Sabot's right click stays its scope.
  raufoss: { id: 'raufoss', weapon: 'sabot', name: 'Raufoss rounds', slot: 'ammo', patch: { raufoss: true } },
  // A T-shaped brake on the dart's barrel: less kick to wait out, so the next dart is a quarter sooner (0.45 to 0.36 s).
  sabotBrake: { id: 'sabotBrake', weapon: 'sabot', name: 'Muzzle brake', slot: 'muzzle', patch: { muzzlePattern: 'sabotBrake', interval: WEAPONS.sabot.interval / 1.25 } },
  // The rest of the Sabot's (weapons/sabot.ts has the numbers and what each does). Three sights: a close one that aims down the gun, a
  // twelve-power that prices what it looks at, and one that sees through as much wall as a dart does.
  sabotHolo: { id: 'sabotHolo', weapon: 'sabot', name: 'Holographic sight', slot: 'sight', patch: { scope: false, ads: { zoom: 0.3, time: 0.2 } } },
  sabotLong: { id: 'sabotLong', weapon: 'sabot', name: 'Analyser scope', slot: 'sight', patch: { scopeFov: 2 * Math.atan(1 / SABOT_ZOOMS[0]) * 180 / Math.PI, zooms: SABOT_ZOOMS } },
  sabotReader: { id: 'sabotReader', weapon: 'sabot', name: 'Wall reader', slot: 'sight', patch: { scopeFov: 20, reader: true } },
  // Everyone the dart goes through burns, and so does what stood behind the wall. Half as hard again on armour.
  sabotPyro: { id: 'sabotPyro', weapon: 'sabot', name: 'Pyrophoric darts', slot: 'ammo', patch: { load: 'pyro', tracer: 'dartPyro', bossDamage: 900 } },
  sabotFins: { id: 'sabotFins', weapon: 'sabot', name: 'Seeker fins', slot: 'ammo', patch: { fins: SABOT_FINS } },
  // Faster still: deeper, harder, a man costs it next to nothing. Nothing else happens to anyone (owner: no shoving people about).
  sabotCoil: {
    id: 'sabotCoil', weapon: 'sabot', name: 'Accelerator coils', slot: 'barrel',
    patch: { damage: SABOT_COIL.damage, penetration: SABOT_COIL.penetration, bodyCost: SABOT_COIL.bodyCost },
    adjust: d => ({
      interval: d.interval * SABOT_COIL.interval,
      ...(d.bossDamage ? { bossDamage: d.bossDamage * SABOT_COIL.damage / WEAPONS.sabot.damage } : {}),
      ...(d.tracer === 'dart' ? { tracer: 'dartFast' } : {}),
      sounds: [...d.sounds, { id: 'sabot_coil', pitchJitter: 0.02 }],
    }),
  },
  sabotCan: {
    id: 'sabotCan', weapon: 'sabot', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', muzzlePattern: undefined, sounds: [{ id: 'sabot_quiet', pitchJitter: 0.02 }] },
  },
  sabotMag: {
    id: 'sabotMag', weapon: 'sabot', name: 'Nine-dart clip', slot: 'mag', patch: { magSize: SABOT_MAG.size },
    adjust: d => ({ reloadTime: d.reloadTime * SABOT_MAG.reload }),
  },
  sabotBinary: { id: 'sabotBinary', weapon: 'sabot', name: 'Two-way trigger', slot: 'trigger', patch: { release: SABOT_RELEASE } },
  // Its rate goes by the gun it is on, so it is worked out after the brake and the coils.
  sabotBipod: {
    id: 'sabotBipod', weapon: 'sabot', name: 'Bipod', slot: 'forend', patch: {},
    adjust: d => ({ brace: { ...SABOT_BRACE, interval: d.interval * SABOT_BRACE_RATE } }),
  },
  // Three heavy barrels where there were six: the Piledriver's round at the Trommel's rate. Spin-up, cone and slow are the
  // Trommel's; the round no longer bursts. The barrage is heard a step lower (`loopPitch`).
  trommel12: {
    id: 'trommel12', weapon: 'buzzsaw', name: '12 mm rechamber',
    patch: {
      muzzlePattern: 'trommel12', bigBore: true,
      damage: hmg.damage, severMult: hmg.severMult, force: hmg.force, headshotMult: hmg.headshotMult, penetration: hmg.penetration,
      bodyCost: hmg.bodyCost, gib: hmg.gib, killStop: hmg.killStop, impactScale: hmg.impactScale, burst: undefined, loopPitch: 0.8,
    },
  },
  // Belt-fed directly from a rotary drum on the player's back: magazine folded into one reserve pool, no reloading, and
  // an 8% carry-speed penalty while the Trommel is in hand, stacked on spin and firing slowdowns.
  trommelPack: {
    id: 'trommelPack', weapon: 'buzzsaw', name: 'Ammo backpack', slot: 'mag',
    patch: {
      packFed: true,
      carrySpeed: 0.92,
      reserve: WEAPONS.buzzsaw.reserve + WEAPONS.buzzsaw.magSize,
      maxReserve: WEAPONS.buzzsaw.maxReserve + WEAPONS.buzzsaw.magSize,
    },
  },
  // Overwound drive motor: 25 -> 32 rounds/s, 0.7 -> 0.45 s spin-up, and a higher drive pitch, for this gun only.
  trommelMotor: {
    id: 'trommelMotor', weapon: 'buzzsaw', name: 'Overdrive motor', slot: 'motor',
    patch: {
      interval: 1 / 32,
      spin: { spinUp: 0.45, pitch: 1.22 },
    },
  },
  // Anti-aircraft cartwheel ring sight: gives the Trommel iron-sight ADS on right click while still spinning the barrels up.
  trommelSight: {
    id: 'trommelSight', weapon: 'buzzsaw', name: 'Spiderweb sight', slot: 'sight',
    patch: {
      ads: { zoom: 0.3, time: 0.28 },
      aimFlash: TROMMEL_AIM_FLASH,
    },
  },
  // A holographic sight the size of a fist: the spiderweb's place, twice its view, and the barrels spin up as it does.
  trommelHolo: {
    id: 'trommelHolo', weapon: 'buzzsaw', name: 'Oversized holo sight', slot: 'sight',
    patch: { ads: { zoom: HOLO.zoom, time: 0.26 }, aimFlash: TROMMEL_AIM_FLASH },
  },
  // The next three take no slot: they stack with everything else on the gun, the motor's rate included.
  trommelGear: {
    id: 'trommelGear', weapon: 'buzzsaw', name: 'Improved gear ratio', patch: {},
    adjust: d => ({ interval: d.interval / TROMMEL_GEAR.rate, spread: d.spread * TROMMEL_GEAR.spread }),
  },
  trommelTracer: { id: 'trommelTracer', weapon: 'buzzsaw', name: 'Tracer belt', patch: { tracerEvery: TROMMEL_TRACER_EVERY } },
  // Armour-piercing by the rules every gun's AP goes by (AMMO.ap), worked out from the row as the 12 mm rechamber leaves it, so
  // it stacks with that. A 7.62 mm round still bursts, on the first thing it strikes.
  trommelAp: {
    id: 'trommelAp', weapon: 'buzzsaw', name: 'AP rounds', slot: 'ammo', patch: { load: 'ap', tracer: 'ap' },
    adjust: d => ({ damage: d.damage * AMMO.ap.flesh, penetration: d.penetration + AMMO.ap.penetration }),
  },
  trommelTwin: {
    id: 'trommelTwin', weapon: 'buzzsaw', name: 'Twin Trommel', patch: { twinCluster: true },
    adjust: d => ({
      interval: d.interval / TROMMEL_TWIN.rate,
      magSize: d.magSize * TROMMEL_TWIN.ammo, reserve: d.reserve * TROMMEL_TWIN.ammo, maxReserve: d.maxReserve * TROMMEL_TWIN.ammo,
      recoil: d.recoil * TROMMEL_TWIN.feel, kick: d.kick * TROMMEL_TWIN.feel, shake: d.shake * TROMMEL_TWIN.feel, fovPunch: d.fovPunch * TROMMEL_TWIN.feel,
    }),
  },
  // Every shell a proximity-fused air burst that throws a cone of shrapnel down its line (flak.ts), in place of the 5 m instakill.
  // The autocannon's one round, so no slot, as the Sabot's Raufoss.
  autocannonFlak: { id: 'autocannonFlak', weapon: 'autocannon', name: 'Flak shells', patch: { flak: true } },
  // Autocannon longer barrel: 200→280 m/s shell velocity, and 900→1150 direct damage on bosses, vehicles and the mech.
  autocannonBarrel: {
    id: 'autocannonBarrel', weapon: 'autocannon', name: 'Longer barrel', slot: 'barrel',
    patch: { muzzlePattern: 'longBrake', shell: { speed: 280, bossDamage: 1150 } },
  },
  // Optics on a short rail behind the Piledriver's feed cover; the ladder folds. The view narrows as the other guns' do.
  piledriverDot: { id: 'piledriverDot', weapon: 'piledriver', name: 'Red dot sight', slot: 'sight', patch: { ads: DOT } },
  piledriverHolo: { id: 'piledriverHolo', weapon: 'piledriver', name: 'Holo sight', slot: 'sight', patch: { ads: HOLO } },
  piledriverAcog: { id: 'piledriverAcog', weapon: 'piledriver', name: 'ACOG', slot: 'sight', patch: { ads: ACOG } },
  // The Gimlet's. It is issued with the ACOG and the can on (`ISSUED`); the red dot swaps for the ACOG.
  gimletAcog: { id: 'gimletAcog', weapon: 'gimlet', name: 'ACOG', patch: { ads: ACOG }, slot: 'sight' },
  gimletDot: { id: 'gimletDot', weapon: 'gimlet', name: 'Red dot sight', patch: { ads: DOT }, slot: 'sight' },
  gimletHolo: { id: 'gimletHolo', weapon: 'gimlet', name: 'Holo sight', patch: { ads: HOLO }, slot: 'sight' },
  // Its own suppressed shot (the owner's) and the small dim flash. Nothing else changes.
  gimletCan: {
    id: 'gimletCan', weapon: 'gimlet', name: 'Suppressor',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'gimlet_suppressed_shot', pitchJitter: 0.03 }] },
  },
  // The M203: hold R raises it (Weapons.select), and it fires LAUNCHER's grenade.
  gimletGl: { id: 'gimletGl', weapon: 'gimlet', name: 'Grenade launcher', patch: { launcher: true } },
  // A short barrel cut back to the launcher's mouth: the gas port nearer the muzzle cycles it 15% faster (800 to 920 a minute,
  // a short carbine's real gain). The can screws onto it and the launcher still fits, so it stacks with both.
  gimletShort: { id: 'gimletShort', weapon: 'gimlet', name: 'Short barrel', slot: 'barrel', patch: { interval: WEAPONS.gimlet.interval / 1.15 } },
  // Gimlet long barrel: 800→760 rpm, 40→48 damage (scales ammo mods), +0.4 m penetration, full damage to 90 m, breaks plates;
  // with AP rounds fitted, ignores armour plates entirely like the Awl's extended barrel.
  gimletLong: {
    id: 'gimletLong', weapon: 'gimlet', name: 'Long barrel', slot: 'barrel',
    patch: { interval: 60 / 760, armour: 'medium', falloff: { from: 90, to: 140, floor: 0.75 }, tracer: 'scoutLong' },
    adjust: d => ({
      damage: d.damage * (48 / WEAPONS.gimlet.damage),
      penetration: d.load === 'hp' ? 0 : d.penetration + AWL_BARREL.penetration,
      ...(d.load === 'ap' ? { armorPiercing: true } : {}),
    }),
  },
  // Classic detachable AR-15 carry handle + A2 front sight post: heads-up sightline mounts any fitted optic atop the arch,
  // snapping the carbine to the shoulder 25% faster and cutting ADS time by 18% across irons and all optics.
  gimletCarry: {
    id: 'gimletCarry', weapon: 'gimlet', name: 'Carry handle',
    patch: { drawTime: WEAPONS.gimlet.drawTime * 0.75 },
    adjust: d => (d.ads ? { ads: { ...d.ads, time: d.ads.time * 0.82 } } : {}),
  },
  // Perforated M203-style barrel shroud tailored to short, regular, and long barrels: sheds heat and weights the fore-end,
  // cutting recoil kick, shake, and sustained-fire muzzle climb by 35%.
  gimletHeatShield: {
    id: 'gimletHeatShield', weapon: 'gimlet', name: 'Heat Shield',
    patch: {},
    adjust: d => ({
      kick: d.kick * 0.65,
      recoil: d.recoil * 0.75,
      shake: d.shake * 0.75,
      climb: d.climb ? { pitch: d.climb.pitch * 0.65, yaw: d.climb.yaw * 0.65 } : undefined,
    }),
  },
  // Plain fixed M16 polymer rifle stock: extends held-breath focus zoom 60% longer with 30% faster recovery, and trims kick & climb 15%.
  gimletStock: {
    id: 'gimletStock', weapon: 'gimlet', name: 'Polymer stock',
    patch: { breath: { hold: ADS_ZOOM.hold * 1.6, cooldown: ADS_ZOOM.cooldown * 0.7 } },
    adjust: d => ({
      kick: d.kick * 0.85,
      recoil: d.recoil * 0.88,
      climb: d.climb ? { pitch: d.climb.pitch * 0.85, yaw: d.climb.yaw * 0.85 } : undefined,
    }),
  },
  // Extended magazines: more rounds and nothing else. The Piledriver's is a box twice the size, 100 rounds of belt where it was 50;
  // the SMG's a 50-round stick where it was 30.
  smgMag: { id: 'smgMag', weapon: 'smg', name: 'Extended magazine', slot: 'mag', patch: { magSize: 50 } },
  // Cloth tape round the SMG's magazine with a pull tab: the hand finds it first time, and a reload is 30% quicker (1.0 to 0.7 s),
  // well inside the Gimlet's 1.02 s. Its own slot, so it stacks with the long magazine.
  smgTape: { id: 'smgTape', weapon: 'smg', name: 'Mag tape', slot: 'loader', patch: {}, adjust: d => ({ reloadTime: d.reloadTime * 0.7 }) },
  // A full stock with a cheek rest: the held-breath zoom (adsZoom.ts) holds 60% longer (3.5 to 5.6 s) and cools 30% sooner (2.5 to 1.75 s).
  // The katana's: a blade of light on an emitter hilt (melee/data.ts ENERGY). Melee.ts reads it off the fitted set; the row is the katana's.
  swordEnergy: { id: 'swordEnergy', weapon: 'sword', name: 'Energy blade', patch: { drawSound: 'katana_energy_ignite' } },
  smgStock: { id: 'smgStock', weapon: 'smg', name: 'Stock', patch: { breath: { hold: ADS_ZOOM.hold * 1.6, cooldown: ADS_ZOOM.cooldown * 0.7 } } },
  rivetMag: { id: 'rivetMag', weapon: 'rivet', name: 'Extended magazine', slot: 'mag', patch: { magSize: 22 } },
  // Rivet's new mods (mirroring the Ultramag's): suppressor, compensator, reflex sight, laser module.
  rivetCan: {
    id: 'rivetCan', weapon: 'rivet', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'rivet_suppressed_shot', pitchJitter: 0.04 }] },
  },
  rivetDot: { id: 'rivetDot', weapon: 'rivet', name: 'Reflex sight', patch: {} },
  rivetLam: { id: 'rivetLam', weapon: 'rivet', name: 'Laser module', patch: { interval: WEAPONS.rivet.interval / 1.25 } },
  rivetComp: {
    id: 'rivetComp', weapon: 'rivet', name: 'Compensator', slot: 'muzzle', patch: { muzzlePattern: 'comp' },
    adjust: d => ({ interval: d.interval / COMP.rate, kick: d.kick * COMP.flip }),
  },
  // Tacker's dedicated mods: 45-rd mag, custom angular suppressor, compensator (less climb & kick without pushing 1,250 rpm
  // further), micro reflex sight (no slot so it stays on with akimbo for the look), laser module (30% faster ADS snap like
  // rifle/shotgun lasers instead of raising 1,250 rpm), and retracting stock (40% less climb & kick, SMG-style longer breath
  // focus zoom, slightly slower draw; own `stock` slot so it stacks with both akimbo and riot shield).
  tackerMag: { id: 'tackerMag', weapon: 'tacker', name: 'Extended magazine', slot: 'mag', patch: { magSize: 45 } },
  tackerCan: {
    id: 'tackerCan', weapon: 'tacker', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'tacker_suppressed_shot' }] },
  },
  tackerComp: {
    id: 'tackerComp', weapon: 'tacker', name: 'Compensator', slot: 'muzzle', patch: { muzzlePattern: 'comp' },
    adjust: d => ({
      kick: d.kick * 0.65,
      recoil: d.recoil * 0.82,
      ...(d.climb ? { climb: { pitch: d.climb.pitch * 0.65, yaw: d.climb.yaw * 0.65 } } : {}),
    }),
  },
  tackerDot: { id: 'tackerDot', weapon: 'tacker', name: 'Reflex sight', patch: {} },
  tackerLam: {
    id: 'tackerLam', weapon: 'tacker', name: 'Laser module', patch: {},
    adjust: d => (d.ads ? { ads: { ...d.ads, time: d.ads.time * 0.7 } } : {}),
  },
  tackerStock: {
    id: 'tackerStock', weapon: 'tacker', name: 'Extending stock', slot: 'stock',
    patch: { breath: { hold: ADS_ZOOM.hold * 1.6, cooldown: ADS_ZOOM.cooldown * 0.7 } },
    adjust: d => ({
      kick: d.kick * 0.6,
      recoil: d.recoil * 0.68,
      drawTime: d.drawTime + 0.04,
      ...(d.climb ? { climb: { pitch: d.climb.pitch * 0.6, yaw: d.climb.yaw * 0.6 } } : {}),
    }),
  },
  tackerAp: rounds('tacker', 'ap'), tackerHp: rounds('tacker', 'hp'), tackerPlusP: rounds('tacker', 'plusP'),
  // The SPRIG's own mods (docs/proposals/sprig.md, section 3). The compensator takes kick down, and with the Auto Sear its climb
  // and each round's growth of the cone (`adjust` runs after every patch, so it sees the sear's). The laser brings the sights up
  // sooner and never raises the rate. The reflex sight has no slot, so it stays on with akimbo for the look.
  sprigMag: {
    id: 'sprigMag', weapon: 'sprig', name: 'Extended magazine', slot: 'mag', patch: { magSize: 33, reloadTime: 1.25 },
  },
  sprigCan: {
    id: 'sprigCan', weapon: 'sprig', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'sprig_suppressed_shot', pitchJitter: 0.03 }] },
  },
  sprigComp: {
    id: 'sprigComp', weapon: 'sprig', name: 'Compensator', slot: 'muzzle', patch: { muzzlePattern: 'comp' },
    adjust: d => ({
      kick: d.kick * 0.65,
      ...(d.sear ? {
        sear: {
          ...d.sear,
          climb: { pitch: d.sear.climb.pitch * SPRIG.compClimb, yaw: d.sear.climb.yaw * SPRIG.compClimb },
          cone: { ...d.sear.cone, perShot: d.sear.cone.perShot * SPRIG.compCone },
        },
      } : {}),
    }),
  },
  sprigDot: { id: 'sprigDot', weapon: 'sprig', name: 'Reflex sight', patch: {} },
  sprigLam: {
    id: 'sprigLam', weapon: 'sprig', name: 'Laser module', patch: {},
    adjust: d => (d.ads ? { ads: { ...d.ads, time: d.ads.time * 0.7 } } : {}),
  },
  sprigAp: rounds('sprig', 'ap'), sprigHp: rounds('sprig', 'hp'), sprigPlusP: rounds('sprig', 'plusP'),
  // The Auto Sear: full auto at 1,200 a minute in a cone that opens as it fires (sprig.ts). Hold R for semi, the gun as issued.
  sprigSear: {
    id: 'sprigSear', weapon: 'sprig', name: 'Auto Sear', slot: 'trigger',
    patch: { mode: 'auto', select: { hold: SPRIG.sear.hold, modes: ['auto', 'semi'] }, sear: SPRIG.sear },
  },
  // Shredder needles (AMMO.needle): an ammo-slot round, so it takes off AP, HP and +P. Lighter darts at 500 more rounds a minute
  // (1,250 to 1,750), each a dart that bleeds and opens its own wound (core/contracts.ts `isDart`), a flatter falloff, the thin
  // fast 'needle' tracer, and a sharper report: the gun's own a touch higher with the flechette rifle's crack under it (or, behind
  // a suppressor, the dart's hiss). The rate is worked out last (`adjust`), as rounds a minute, so akimbo's turn-taking doubles it.
  tackerNeedle: {
    id: 'tackerNeedle', weapon: 'tacker', name: 'Shredder needles', slot: 'ammo',
    patch: {
      load: 'needle', tracer: 'needle', damage: WEAPONS.tacker.damage * AMMO.needle.flesh, impactScale: 1,
      falloff: AMMO.needle.falloff,
    },
    adjust: d => ({
      interval: needleInterval(d.interval),
      sounds: [
        ...d.sounds.map(l => ({ ...l, pitch: (l.pitch ?? 1) * 1.06 })),
        d.muzzle === 'suppressed'
          ? { id: 'bullet_flyby', volume: 0.5, pitch: 1.6, pitchJitter: 0.08 }
          : { id: 'bodkin_shot', volume: 0.42, pitch: 1.35, pitchJitter: 0.05 },
      ],
    }),
  },
  piledriverBox: { id: 'piledriverBox', weapon: 'piledriver', name: 'Extended box', slot: 'mag', patch: { magSize: 100 } },
  smgAp: rounds('smg', 'ap'), smgHp: rounds('smg', 'hp'),
  gimletAp: rounds('gimlet', 'ap'), gimletHp: rounds('gimlet', 'hp'),
  harrowAp: rounds('harrow', 'ap'), harrowHp: rounds('harrow', 'hp'),
  rivetAp: rounds('rivet', 'ap'), rivetHp: rounds('rivet', 'hp'),
  ultramagAp: rounds('ultramag', 'ap'), ultramagHp: rounds('ultramag', 'hp'),
  // The Ultramag's: a square can with its own quieter report; a reflex sight on the slide (the look is the sight); a laser module
  // that has it fire a quarter faster (0.36 s to 0.288 s between shots, inside the slide's 0.245 s cycle); 11 rounds, not 7.
  ultramagCan: { id: 'ultramagCan', weapon: 'ultramag', name: 'Suppressor', slot: 'muzzle', patch: { muzzle: 'suppressed', sounds: [{ id: 'ultramag_suppressed_shot', pitchJitter: 0.02 }] } },
  // No slot: it changes nothing in the row, so it stays on with akimbo, on both slides, for the look alone.
  ultramagDot: { id: 'ultramagDot', weapon: 'ultramag', name: 'Reflex sight', patch: {} },
  ultramagLam: { id: 'ultramagLam', weapon: 'ultramag', name: 'Laser module', patch: { interval: WEAPONS.ultramag.interval / 1.25 } },
  ultramagMag: { id: 'ultramagMag', weapon: 'ultramag', name: 'Extended magazine', patch: { magSize: 11, reloadTime: 1.4 } },
  // A race-gun compensator in the can's place (the muzzle slot): its ports throw the gas up, so it fires faster with less flip
  // (`COMP`). Worked out last, so it stacks with the laser's quarter: 0.36 s to 0.313, both 0.25, past the slide's 0.245 s cycle.
  // On the Hyper Mag Rebarrel it is that upper's own ported block (ultramag.ts `compHyper`), and the fire ring gives way to
  // fire out of its ports (`hypercomp`, fx/recipes/muzzle.ts); the Heat Slug's wake leaves those ports as a V (`heatSlugComp`).
  ultramagComp: {
    id: 'ultramagComp', weapon: 'ultramag', name: 'Compensator', slot: 'muzzle', patch: { muzzlePattern: 'comp' },
    adjust: d => ({
      interval: d.interval / COMP.rate, kick: d.kick * COMP.flip,
      ...(d.muzzle === 'hypermag' ? { muzzle: 'hypercomp' as const, tracer: 'heatSlugComp' as const } : {}),
    }),
  },
  // Competition-milled lightened slide (`barrel` slot, mutually exclusive with Hyper Mag Rebarrel): faster click cadence + 56% slide cycle.
  ultramagSlide: {
    id: 'ultramagSlide', weapon: 'ultramag', name: 'Lightened slide', slot: 'barrel', patch: {},
    adjust: d => ({ interval: d.interval / ULTRAMAG_SLIDE.rate }),
  },
  // Competition flat hair trigger (`trigger` slot): stacks freely with Lightened slide, LAM, and Compensator for full race-gun speed.
  ultramagTrigger: {
    id: 'ultramagTrigger', weapon: 'ultramag', name: 'Hair trigger', slot: 'trigger', patch: {},
    adjust: d => ({ interval: d.interval / ULTRAMAG_TRIGGER.rate }),
  },
  // Hyper Mag Rebarrel (`barrel` slot, excludes Lightened slide): a slab-sided hand-cannon upper with a slower fire rate, a small
  // fire-ring muzzle flash, its own .50-class report, heavy recoil and climb, and a big ragdoll throw and twist. Every other
  // Ultramag mod fits with it: the suppressor (its flash and report win), the compensator (its own block, fire out of the ports),
  // the sight, laser, light, magazines, magwell, hair trigger, rounds, shield and the second gun.
  // Its round is the Heat Slug (fx/recipes/heatSlug.ts): a short white-hot slug and the air it bends, whatever is loaded (the
  // load still decides the hit). Through the suppressor it is the ghost round: the air alone (`heatGhost`). `adjust`, because
  // the rounds' own patches set a tracer and the can's flash is known only once every patch is on.
  ultramagHyper: {
    id: 'ultramagHyper', weapon: 'ultramag', name: 'Hyper Mag Rebarrel', slot: 'barrel',
    patch: {
      armour: 'heavy',
      casing: 'cannon',
      muzzle: 'hypermag',
      sounds: [{ id: 'ultramag_hyper_shot', pitchJitter: 0.02 }],
      force: 560,
      ragdollTorque: 2.4,
      severMult: 3.2,
      gib: 0.08,
      impactScale: 2.3,
      recoil: 2.15,
      kick: 0.072,
      shake: 0.068,
      fovPunch: 4.8,
      climb: { pitch: 0.042, yaw: 0.008 },
    },
    adjust: d => ({
      damage: Math.round(d.damage * 1.55),
      penetration: d.load === 'hp' ? 0 : d.penetration + 0.5,
      interval: +(d.interval * 1.45).toFixed(3),
      tracer: d.muzzle === 'suppressed' ? 'heatGhost' as const : 'heatSlug' as const,
    }),
  },
  judgeAp: rounds('judge', 'ap'), judgeHp: rounds('judge', 'hp'),
  autorafficaAp: rounds('autoraffica', 'ap'), autorafficaHp: rounds('autoraffica', 'hp'),
  smgPlusP: rounds('smg', 'plusP'), gimletPlusP: rounds('gimlet', 'plusP'), harrowPlusP: rounds('harrow', 'plusP'),
  rivetPlusP: rounds('rivet', 'plusP'), ultramagPlusP: rounds('ultramag', 'plusP'), judgePlusP: rounds('judge', 'plusP'),
  autorafficaPlusP: rounds('autoraffica', 'plusP'), awlPlusP: rounds('awl', 'plusP'),
  // A longer magazine out of the grip: 30 where it was 21, and a beat longer to change.
  autorafficaMag: { id: 'autorafficaMag', weapon: 'autoraffica', name: 'Extended magazine', patch: { magSize: 30, reloadTime: 1.25 } },
  // The Deuce's: two more barrels over the first two, so four shells, a barrel a left click and every loaded one on a right
  // click; each barrel past the first adds `kick` - 1 to the recoil and `push` to the shove. Loaded a shell at a time, 1.98 s.
  deuceQuad: {
    id: 'deuceQuad', weapon: 'deuce', name: 'Quad barrels', slot: 'barrel',
    patch: { magSize: 4, ...breakLoad(4), altBoth: { ...WEAPONS.deuce.altBoth!, kick: 1.4, push: 3.5 } },
  },
  // Deuce long barrel: stacks with Quad barrels (`length` slot); tightens spread 0.075→0.05 and holds damage out to 14 m.
  deuceLong: {
    id: 'deuceLong', weapon: 'deuce', name: 'Long barrel', slot: 'length',
    patch: { spread: 0.05, falloff: { from: 14, to: 30, floor: 0.3 } },
  },
  // Two shells a hand: the double loads in one go (1.26 s), the quad in two (1.5 s, the plain double's time).
  deuceLoader: { id: 'deuceLoader', weapon: 'deuce', name: 'Speed loader', slot: 'loader', patch: {}, adjust: d => breakLoad(d.magSize / 2) },
  // The pump's: a tighter cone, 0.05 to 0.03, so the pellets stay together further out. Excludes Sawed-off (`barrel` slot).
  shotgunChoke: { id: 'shotgunChoke', weapon: 'shotgun', name: 'Choke', slot: 'barrel', patch: { spread: 0.03 } },
  // Sawed-off barrel: 4 shells, wide 0.085 spread, 34 damage a pellet, Deuce's short reach. Excludes Choke.
  shotgunSawedOff: {
    id: 'shotgunSawedOff', weapon: 'shotgun', name: 'Sawed-off barrel', slot: 'barrel',
    patch: { magSize: 4, spread: 0.085, falloff: { from: 9, to: 26, floor: 0.3 } },
    adjust: d => ({ damage: d.damage * (34 / WEAPONS.shotgun.damage) }),
  },
  // Pump greased bolt: 75% cycle time (0.55 → 0.4125 s), matching Awl's GREASE.
  shotgunBolt: {
    id: 'shotgunBolt', weapon: 'shotgun', name: 'Greased bolt',
    patch: {
      interval: WEAPONS.shotgun.interval * GREASE,
      cycleFoley: WEAPONS.shotgun.cycleFoley!.map(([at, id]) => [at * GREASE, id] as const),
    },
  },
  // Oversized 12-gauge suppressor (`muzzle` slot): suppresses report and flash; stacks freely with `shotgunSawedOff` and `shotgunChoke`.
  shotgunCan: {
    id: 'shotgunCan', weapon: 'shotgun', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'pump_shotgun_suppressed_shot', pitchJitter: 0.025 }] },
  },
  // The Judge's fanning: a bar every 0.28 s where it was 0.4, and up to six bars, a chamber each, where it was three.
  judgeHammer: {
    id: 'judgeHammer', weapon: 'judge', name: 'Extended hammer', slot: 'hammer', patch: {},
    adjust: d => (d.altFan ? { altFan: { ...d.altFan, perBar: 0.28 } } : {}),
  },
  judgeGrip: {
    id: 'judgeGrip', weapon: 'judge', name: 'Comfort grip', slot: 'grip', patch: {},
    adjust: d => (d.altFan ? { altFan: { ...d.altFan, bars: 6 } } : {}),
  },
  // Judge extended barrel (120→150 damage) and compensator (fan charge 20% faster, stacks with hammer; 30% less kick).
  judgeLong: {
    id: 'judgeLong', weapon: 'judge', name: 'Extended barrel', slot: 'barrel', patch: {},
    adjust: d => ({ damage: d.damage * (150 / WEAPONS.judge.damage) }),
  },
  judgeComp: {
    id: 'judgeComp', weapon: 'judge', name: 'Compensator', slot: 'muzzle', patch: { muzzlePattern: 'comp' },
    adjust: d => ({ kick: d.kick * 0.7, ...(d.altFan ? { altFan: { ...d.altFan, perBar: d.altFan.perBar * 0.8 } } : {}) }),
  },
  // Launchers wishlist: Rocket longer tube & WP rockets; MGL long barrel & enhanced trigger; Howitzer cluster shell.
  rocketTube: {
    id: 'rocketTube', weapon: 'rocket', name: 'Longer tube', slot: 'barrel',
    patch: { damage: 130, rocket: { speed: 56, laserTurn: TUNING.rocket.laserTurn * (56 / TUNING.rocket.speed) } },
  },
  rocketWp: {
    id: 'rocketWp', weapon: 'rocket', name: 'WP rockets', slot: 'ammo',
    patch: { wp: true },
  },
  // Thermobaric rockets: replaces standard HE while fitted. 90% of the rocket's damage over 13 m where the rocket has 8,
  // and a sonic pressure wave that throws every body it reaches (TUNING.rocketThermo, EXPLOSIONS.thermoRocket).
  rocketThermo: {
    id: 'rocketThermo', weapon: 'rocket', name: 'Thermobaric rockets', slot: 'ammo',
    patch: { thermo: true },
  },
  // Tandem warhead (ammo slot): replaces standard HE while fitted; precursor strips shields/plates before main charge and one-shots tanks.
  rocketTandem: {
    id: 'rocketTandem', weapon: 'rocket', name: 'Tandem warhead', slot: 'ammo',
    patch: { tandem: true },
  },
  // Airburst fuze (trigger slot): hold fire to dial range on the HUD, release to burst overhead and shred cover from above.
  rocketAirburst: {
    id: 'rocketAirburst', weapon: 'rocket', name: 'Airburst fuze', slot: 'trigger',
    patch: { airburstFuze: true },
  },
  // Twin-tube rack (mag slot): two rockets loaded in parallel tubes, fire twice quickly, longer two-tube reload.
  rocketTwin: {
    id: 'rocketTwin', weapon: 'rocket', name: 'Twin-tube rack', slot: 'mag',
    patch: {
      magSize: TUNING.rocketTwin.magSize,
      interval: TUNING.rocketTwin.interval,
      reloadTime: TUNING.rocketTwin.reloadTime,
      twinTube: true,
      reloadFoley: [[0.06, 'rocket_open'], [0.45, 'rocket_slide'], [0.575, 'rocket_slide'], [0.78, 'rocket_lock']],
    },
    adjust: d => ({
      sounds: [...d.sounds, { id: 'quiver_tube', volume: 0.48, pitch: 0.92, pitchJitter: 0.04 }],
    }),
  },
  // Siege rocket (mag slot, so it and the twin rack exclude each other): one oversize rocket for three plain ones, slow and
  // steerable, over 18 m. Every warhead, the longer tube, the airburst fuze and the booster all work with it.
  rocketSiege: {
    id: 'rocketSiege', weapon: 'rocket', name: 'Siege rocket', slot: 'mag',
    patch: {
      siege: true, ammoUnit: TUNING.rocketSiege.ammo, magSize: 1,
      reserve: TUNING.rocketSiege.reserve, maxReserve: TUNING.rocketSiege.maxReserve,
      reloadTime: TUNING.rocketSiege.reloadTime, interval: TUNING.rocketSiege.interval,
      recoil: 1.9, kick: 0.062, shake: 0.12, fovPunch: 5, slow: 0.72,
      reloadFoley: [[0.1, 'howitzer_open'], [0.52, 'howitzer_insert'], [0.66, 'howitzer_ram'], [0.76, 'rocket_lock'], [0.86, 'howitzer_lock']],
    },
    adjust: d => {
      const r = d.rocket ?? { speed: TUNING.rocket.speed, laserTurn: TUNING.rocket.laserTurn };
      return {
        rocket: { speed: r.speed * TUNING.rocketSiege.speed, laserTurn: r.laserTurn * TUNING.rocketSiege.turn },
        sounds: [
          ...d.sounds.map(l => l.id === 'mule_launch' ? { ...l, pitch: 0.72 } : l),
          { id: 'howitzer_shot', volume: 0.55, pitch: 0.7 },
        ],
      };
    },
  },
  // Bunker buster (ammo slot): replaces standard HE while fitted; penetrates one wall and detonates on the far side.
  rocketBunker: {
    id: 'rocketBunker', weapon: 'rocket', name: 'Bunker buster', slot: 'ammo',
    patch: { bunker: true },
  },
  // Recoilless booster (grip/rear slot): counter-vents launch backblast behind the shoulder, cancelling firing knockback.
  rocketBooster: {
    id: 'rocketBooster', weapon: 'rocket', name: 'Recoilless booster', slot: 'grip',
    patch: { booster: true },
    adjust: d => ({
      sounds: [
        ...d.sounds,
        { id: 'dash', volume: 0.72, pitch: 0.72, pitchJitter: 0.04 },
        { id: 'jump_pad', volume: 0.42, pitch: 0.85, pitchJitter: 0.04 },
      ],
    }),
  },
  // Tripwire rockets (ammo slot): replaces standard HE while fitted; sticks to surfaces and arms a thin laser tripwire.
  rocketTripwire: {
    id: 'rocketTripwire', weapon: 'rocket', name: 'Tripwire rockets', slot: 'ammo',
    patch: { tripwire: true },
  },
  // The satchel's charges (weapons/charges.ts), one at a time: what the pack is. The plain one is a big blast that is little to a wall.
  satchelDemo: {
    id: 'satchelDemo', weapon: 'satchel', name: 'Demolition charge', slot: 'ammo',
    patch: { charge: 'demo' },
  },
  satchelMine: charge('satchelMine', 'Anti-personnel mine', 'mine'),
  satchelClaymore: charge('satchelClaymore', 'Claymore mine', 'claymore'),
  satchelShaped: charge('satchelShaped', 'Shaped charge', 'shaped'),
  satchelTankMine: charge('satchelTankMine', 'Anti-tank mine', 'tankmine'),
  // Two at most, planted by hand and rung (Weapons `updateIed`). One is made of four satchels, as the bag counts it.
  satchelIed: {
    id: 'satchelIed', weapon: 'satchel', name: 'IED', slot: 'ammo',
    patch: {
      charge: 'ied', ammoUnit: CHARGES.ied.unit, magSize: 2, reserve: 1, maxReserve: 4, slow: CHARGES.ied.slow,
      grenade: { ...WEAPONS.satchel.grenade!, radius: CHARGES.ied.radius, blast: CHARGES.ied.blast },
    },
  },
  mglLong: {
    id: 'mglLong', weapon: 'mgl', name: 'Long barrel', slot: 'barrel',
    patch: { damage: 105, grenade: { ...WEAPONS.mgl.grenade!, speed: 70 } },
  },
  mglTrigger: {
    id: 'mglTrigger', weapon: 'mgl', name: 'Enhanced trigger', slot: 'trigger',
    patch: { interval: 0.27 },
  },
  howitzerCluster: {
    id: 'howitzerCluster', weapon: 'howitzer', name: 'Cluster shell',
    patch: { cluster: true, altAmmo: { label: 'CLUSTER', hold: 0.3 } },
  },
  smgLight: light('smg'), gimletLight: light('gimlet'), harrowLight: light('harrow'), shearLight: light('shear'), bodkinLight: light('bodkin'), awlLight: light('awl'),
  shotgunLight: light('shotgun'), thresherLight: light('thresher'), deuceLight: light('deuce'), billhookLight: light('billhook'),
  judgeLight: light('judge'), rivetLight: light('rivet'), ultramagLight: light('ultramag'), autorafficaLight: light('autoraffica'), tackerLight: light('tacker'), sprigLight: light('sprig'),
  // The Flail's: a red dot or an ACOG on the feed cover's rail, one or the other; a box of 200 where it was 100, a beat longer to
  // swap; heavy M60/MG42-inspired barrel (880 rpm, 44 dmg, Harrow penetration/armour); enhanced stock; and the rifles' rounds.
  flailDot: { id: 'flailDot', weapon: 'flail', name: 'Red dot sight', slot: 'sight', patch: { ads: DOT } },
  flailHolo: { id: 'flailHolo', weapon: 'flail', name: 'Holo sight', slot: 'sight', patch: { ads: HOLO } },
  flailAcog: { id: 'flailAcog', weapon: 'flail', name: 'ACOG', slot: 'sight', patch: { ads: ACOG } },
  flailBox: { id: 'flailBox', weapon: 'flail', name: 'Large box', slot: 'mag', patch: { magSize: 200, reloadTime: 3.1 } },
  flailHeavy: {
    id: 'flailHeavy', weapon: 'flail', name: 'Heavy barrel', slot: 'barrel',
    patch: { interval: 60 / 880, armour: 'medium' },
    adjust: d => ({
      damage: d.damage * (44 / WEAPONS.flail.damage),
      penetration: d.load === 'hp' ? 0 : d.penetration + 0.3,
    }),
  },
  flailBolt: {
    id: 'flailBolt', weapon: 'flail', name: 'Lightened bolt',
    patch: {},
    adjust: () => ({ interval: 60 / 1200 }),
  },
  flailStock: {
    id: 'flailStock', weapon: 'flail', name: 'Enhanced stock',
    patch: { breath: { hold: ADS_ZOOM.hold * 1.6, cooldown: ADS_ZOOM.cooldown * 0.7 } },
  },
  flailAp: rounds('flail', 'ap'), flailHp: rounds('flail', 'hp'), flailPlusP: rounds('flail', 'plusP'),
  // Billhook & shotgun reflex sights: low-profile pistol reflex optic available across every shotgun.
  billhookDot: { id: 'billhookDot', weapon: 'billhook', name: 'Reflex sight', slot: 'sight', patch: { ads: DOT } },
  shotgunDot: { id: 'shotgunDot', weapon: 'shotgun', name: 'Reflex sight', slot: 'sight', patch: { ads: DOT } },
  thresherDot: { id: 'thresherDot', weapon: 'thresher', name: 'Reflex sight', slot: 'sight', patch: { ads: DOT } },
  // Deuce keeps RMB for firing both barrels (`altBoth`), so its reflex sight tightens pattern spread without overriding RMB.
  deuceDot: { id: 'deuceDot', weapon: 'deuce', name: 'Reflex sight', slot: 'sight', patch: {}, adjust: d => ({ spread: d.spread * 0.88 }) },
  billhookLam: laserSight('billhook'),
  gimletLam: laserSight('gimlet'), harrowLam: laserSight('harrow'), shearLam: laserSight('shear'), bodkinLam: laserSight('bodkin'), flailLam: laserSight('flail'),
  awlLam: laserSight('awl'), sabotLam: laserSight('sabot'), shotgunLam: laserSight('shotgun'), thresherLam: laserSight('thresher'), deuceLam: laserSight('deuce'),
  billhookTube: { id: 'billhookTube', weapon: 'billhook', name: 'Extended tube', slot: 'mag', patch: { magSize: 11 } },
  billhookSlug: {
    id: 'billhookSlug', weapon: 'billhook', name: 'Slugs', slot: 'ammo',
    patch: { pellets: 1, spread: 0, damage: 200, armour: 'medium', severMult: 2.8, force: 55, tracer: 'heavy', impactScale: 1.5 },
  },
  // The Mattock's (docs/proposals/mattock.md). Ammo: one of the slug, the rubber round, dragon's breath, flechettes (below, with
  // the other shotguns') and the flash shell. Each fires one round down the crosshair with no spread, as bullets do.
  mattockSlug: {
    id: 'mattockSlug', weapon: 'mattock', name: 'Slugs', slot: 'ammo',
    patch: {
      // A cannonball (mattock.ts SLUG): it skewers five men, losing 12% at each, and never goes through cover; the wave, the
      // bowling and the push back go by `slug`. Force 75 a hit (buckshot's killing pellet 42): the dead are thrown further.
      pellets: 1, spread: 0, damage: 520, armour: 'heavy', penetration: 0, pierce: SLUG.pierce, pierceKeep: SLUG.keep, slug: true, impactFx: 'slug',
      severMult: 3.2, force: 75, gib: 0.1,
      tracer: 'mattockSlug', impactScale: 2.2, falloff: { from: 30, to: 70, floor: 0.6 },
    },
  },
  // Blunt: no blood, no cut, nothing severed (`load: 'rubber'`, weapons/mattock.ts RUBBER). It knocks a man flat and leaves him
  // concussed, and barely hurts him. The shot is heard a little higher and softer.
  mattockRubber: {
    id: 'mattockRubber', weapon: 'mattock', name: 'Rubber bullets', slot: 'ammo',
    patch: {
      pellets: 1, spread: 0, damage: 10, load: 'rubber', canSever: false, severMult: 0, force: 30, headshotMult: 2,
      tracer: 'mattockRubber', impactScale: 0.5, falloff: undefined, sounds: [{ id: 'mattock_shot', pitch: 1.14, volume: 0.8, pitchJitter: 0.03 }],
    },
  },
  // No damage: it bursts where it lands, a white flash and a crack, and every man within FLASH.radius stands concussed.
  mattockFlash: {
    id: 'mattockFlash', weapon: 'mattock', name: 'Flash shell', slot: 'ammo',
    patch: {
      pellets: 1, spread: 0, damage: 1, load: 'flash', canSever: false, severMult: 0, force: 5, tracer: 'mattockFlash', impactScale: 0.3,
      falloff: undefined, sounds: [{ id: 'mattock_shot', pitch: 1.08, volume: 0.85, pitchJitter: 0.03 }],
    },
  },
  // Barrels, one or the other. A one-round load (slug, rubber, flash) keeps no spread under either.
  mattockSawn: {
    id: 'mattockSawn', weapon: 'mattock', name: 'Sawn-off barrel', slot: 'barrel',
    patch: { falloff: { from: 8, to: 22, floor: 0.3 }, drawTime: 0.24, muzzle: 'mattockSawn' },
    adjust: d => ({ spread: d.spread > 0 ? 0.2 : 0, ...(d.ads ? { ads: { ...d.ads, time: d.ads.time - 0.08 } } : {}) }),
  },
  mattockLong: {
    id: 'mattockLong', weapon: 'mattock', name: 'Long barrel with choke', slot: 'barrel',
    patch: { falloff: { from: 22, to: 45, floor: 0.4 }, muzzle: 'mattockLong' },
    adjust: d => ({ spread: d.spread > 0 ? 0.1 : 0, ...(d.ads ? { ads: { ...d.ads, time: d.ads.time + 0.03 } } : {}) }),
  },
  mattockTube: { id: 'mattockTube', weapon: 'mattock', name: 'Extended tube', slot: 'mag', patch: { magSize: 6 } },
  // A ported brake: the gas goes out of the flanks, so half the kick and shake, and the flash leaves sideways out of the ports.
  mattockBrake: {
    id: 'mattockBrake', weapon: 'mattock', name: 'Muzzle brake', slot: 'muzzle', patch: { muzzle: 'mattockBrake' },
    adjust: d => ({
      kick: d.kick * MATTOCK_BRAKE.kick, shake: d.shake * MATTOCK_BRAKE.shake, fovPunch: d.fovPunch * MATTOCK_BRAKE.fovPunch,
      recoil: d.recoil * MATTOCK_BRAKE.recoil,
      // The crack scaled with the shot (owner, 2026-12-02: the shot down to 0.42): heard level with the pump through the mixer.
      sounds: [...d.sounds, { id: 'billhook_shot', volume: 0.26, pitch: 1.25, pitchJitter: 0.04 }],
    }),
  },
  // A duckbill choke: the mouth flattened to a wide slot, so the shot leaves as a flat fan across a crowd (MATTOCK_DUCKBILL), the
  // flash a fan with it. In the muzzle slot: the brake or the duckbill. A one-round load keeps no spread under it.
  mattockDuckbill: {
    id: 'mattockDuckbill', weapon: 'mattock', name: 'Duckbill choke', slot: 'muzzle',
    patch: { muzzle: 'mattockDuckbill', ellipse: MATTOCK_DUCKBILL },
  },
  // The Pound of Flesh choke: a long full choke squeezing the pattern to a beam (MATTOCK_POUND), the whole pull into one man
  // at range, uncapped on him; the flash a long narrow jet. In the muzzle slot. Runs after the barrels (MOD_ORDER), so it
  // tightens the long barrel's cone and pushes out its reach in turn.
  mattockPound: {
    id: 'mattockPound', weapon: 'mattock', name: 'Pound of Flesh choke', slot: 'muzzle',
    patch: { muzzle: 'mattockPound', pullCap: Infinity },
    adjust: d => ({
      spread: d.spread * MATTOCK_POUND.spread,
      ...(d.falloff ? {
        falloff: { from: d.falloff.from * MATTOCK_POUND.reach, to: d.falloff.to * MATTOCK_POUND.reach, floor: Math.max(d.falloff.floor, MATTOCK_POUND.floor) },
      } : {}),
    }),
  },
  // The pump at MATTOCK_GREASE: 0.95 s to 0.7 s between shots, the rack sounds and the forend with it. Still one shot a pull.
  mattockGrease: {
    id: 'mattockGrease', weapon: 'mattock', name: 'Greased pump', patch: {},
    adjust: d => ({ interval: +(d.interval * MATTOCK_GREASE).toFixed(3), cycleFoley: pumpCues(MATTOCK_GREASE) }),
  },
  // In the rod stock's and the pistol grip's place: a walnut stock with its own wrist and a thick pad. Less muzzle climb, a gentler shove into the shoulder, and a
  // twentieth of a second slower out of the holster.
  mattockWalnut: {
    id: 'mattockWalnut', weapon: 'mattock', name: 'Walnut stock', slot: 'stock', patch: {},
    adjust: d => ({ kick: d.kick * MATTOCK_STOCK.kick, recoil: d.recoil * MATTOCK_STOCK.recoil, drawTime: d.drawTime + MATTOCK_STOCK.draw }),
  },
  // Forends, one or the other. Ribbed: heavy steel, the gun shakes less and kicks a little less, and comes up to the eye slower.
  mattockRibbed: {
    id: 'mattockRibbed', weapon: 'mattock', name: 'Ribbed forend', slot: 'forend', patch: {},
    adjust: d => ({
      shake: d.shake * MATTOCK_RIBBED.shake, kick: d.kick * MATTOCK_RIBBED.kick,
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time + MATTOCK_RIBBED.ads } } : {}),
    }),
  },
  // Slick: short and light polymer, out of the holster and up to the eye faster.
  mattockSlick: {
    id: 'mattockSlick', weapon: 'mattock', name: 'Slick forend', slot: 'forend', patch: {},
    adjust: d => ({ drawTime: d.drawTime * MATTOCK_SLICK.draw, ...(d.ads ? { ads: { ...d.ads, time: d.ads.time * MATTOCK_SLICK.ads } } : {}) }),
  },
  mattockDot: { id: 'mattockDot', weapon: 'mattock', name: 'Reflex sight', slot: 'sight', patch: { ads: DOT } },
  mattockLight: light('mattock'), mattockLam: laserSight('mattock'),
  // The AUGER's (docs/proposals/auger.md section 3; the numbers are weapons/auger.ts). One sight, one fore-end, one kind of
  // round, one loader.
  // The Gaff's one: glass for the spear, and for picking whom the hook brings back.
  gaffScope: { id: 'gaffScope', weapon: 'gaff', name: 'Line-of-sight scope', slot: 'sight', patch: { ads: ACOG } },
  augerScope: { id: 'augerScope', weapon: 'auger', name: 'Telescopic sight', slot: 'sight', patch: { ads: undefined, scope: true, scopeFov: 2 * Math.atan(1 / 6) * 180 / Math.PI } },
  // Stand still 0.25 s and the legs come down: 0.5 s between shots, half the kick and shake, no shove (Weapons.ts `updateBrace`).
  augerBipod: { id: 'augerBipod', weapon: 'auger', name: 'Bipod spades', slot: 'forend', patch: { brace: AUGER_BRACE } },
  augerTungsten: {
    id: 'augerTungsten', weapon: 'auger', name: 'Tungsten core', slot: 'ammo',
    // The tank round: no charge in it. Everything goes into the hole: 1600 on armour, twice the wall, six bodies, half the fragments, a
    // clean 5 cm bore (gore/openings.ts, told by force).
    patch: { he: undefined, penetration: 2.4, bodyCost: 0.4, bossDamage: 1600, damage: 1000, force: 200, tracer: 'sabot', spall: AUGER_TUNGSTEN_SPALL },
  },
  // Through nothing: it goes off on the face of the wall, and the far face of one up to 0.6 m bursts off in a wide spray.
  augerScab: {
    id: 'augerScab', weapon: 'auger', name: 'Scab rounds', slot: 'ammo',
    patch: { he: AUGER_HE.scab, penetration: 0, force: 380, gib: 0.25, spall: AUGER_SCAB_SPALL },
  },
  // Four more shells: a bigger charge that stops where it lands, a proximity fuze, burning metal, and one that takes its time.
  augerHeavy: { id: 'augerHeavy', weapon: 'auger', name: 'Heavy charge', slot: 'ammo', patch: { he: AUGER_HE.heavy, damage: AUGER_PARTS.heavy.damage, penetration: 0, gib: 0.5 } },
  augerNear: { id: 'augerNear', weapon: 'auger', name: 'Proximity fuze', slot: 'ammo', patch: { he: AUGER_HE.near } },
  augerFire: { id: 'augerFire', weapon: 'auger', name: 'Thermite shells', slot: 'ammo', patch: { he: AUGER_HE.fire } },
  augerLate: { id: 'augerLate', weapon: 'auger', name: 'Overdue shells', slot: 'ammo', patch: {
    he: AUGER_HE.late, damage: AUGER_PARTS.late.damage, force: AUGER_PARTS.late.force, severMult: AUGER_PARTS.late.sever, headshotMult: AUGER_PARTS.late.head, penetration: 0,
  } },
  // Glass that lights whoever the next blast would take, at four power.
  augerDirector: {
    id: 'augerDirector', weapon: 'auger', name: 'Fuze director', slot: 'sight',
    patch: { ads: undefined, scope: true, scopeFov: 2 * Math.atan(1 / 4) * 180 / Math.PI, director: true },
  },
  augerBrake: { id: 'augerBrake', weapon: 'auger', name: 'Tank brake', slot: 'muzzle', patch: { sweep: AUGER_SWEEP }, adjust: d => augerRate(d, AUGER_PARTS.brake.interval) },
  augerLong: {
    id: 'augerLong', weapon: 'auger', name: 'Long barrel', slot: 'barrel', patch: {},
    adjust: d => ({
      ...augerRate(d, AUGER_PARTS.long.interval), damage: d.damage * AUGER_PARTS.long.damage, bossDamage: d.bossDamage! * AUGER_PARTS.long.damage,
      ...(d.penetration > 0 ? { penetration: d.penetration + AUGER_PARTS.long.wall } : {}), drawTime: d.drawTime * AUGER_PARTS.long.draw,
    }),
  },
  // Half a barrel: quick to the hand and the eye, and it kicks its shooter across the room.
  augerShort: {
    id: 'augerShort', weapon: 'auger', name: 'Cut-down barrel', slot: 'barrel', patch: { shove: AUGER_PARTS.short.shove },
    adjust: d => ({
      damage: d.damage * AUGER_PARTS.short.damage, bossDamage: d.bossDamage! * AUGER_PARTS.short.damage, drawTime: d.drawTime * AUGER_PARTS.short.draw,
      reloadTime: d.reloadTime * AUGER_PARTS.short.reload, ...(d.ads ? { ads: { ...d.ads, time: d.ads.time * AUGER_PARTS.short.ads } } : {}),
    }),
  },
  augerTray: {
    id: 'augerTray', weapon: 'auger', name: 'Two-deck tray', slot: 'mag', patch: { magSize: AUGER_PARTS.tray.size },
    adjust: d => ({ reloadTime: d.reloadTime * AUGER_PARTS.tray.reload }),
  },
  augerMotor: { id: 'augerMotor', weapon: 'auger', name: 'Motor drive', slot: 'trigger', patch: { mode: 'auto' }, adjust: d => augerRate(d, AUGER_PARTS.motor.interval) },
  augerShield: { id: 'augerShield', weapon: 'auger', name: 'Gun shield', slot: 'shield', patch: { guard: AUGER_GUARD, carrySpeed: AUGER_PARTS.shield.carry } },
  augerCrank: {
    id: 'augerCrank', weapon: 'auger', name: 'Geared crank', slot: 'loader', patch: {},
    adjust: d => ({
      reloadTime: 2.0,
      reloadFoley: [[0.18, 'harrow2_mag_out'], [0.66, 'harrow2_mag_in'], [0.8, 'fire_select'], [0.9, 'harrow2_bolt_slap']],
      tacticalReload: { scale: 0.935, foley: d.tacticalReload!.foley },
    }),
  },
  // Bodkin mods: 4x optic, 36-round clear mag, 5-round burst or full-auto trigger pack, tungsten darts, 20mm OICW airburst launcher.
  bodkinAcog: { id: 'bodkinAcog', weapon: 'bodkin', name: '4x optic', slot: 'sight', patch: { ads: ACOG } },
  bodkinMag: { id: 'bodkinMag', weapon: 'bodkin', name: 'Extended magazine', slot: 'mag', patch: { magSize: 36 } },
  bodkinBurst5: {
    id: 'bodkinBurst5', weapon: 'bodkin', name: '5-round burst', slot: 'trigger',
    patch: { select: { hold: 0.3, modes: ['burst', 'semi'], burst: { rounds: 5, recover: 0.38 } } },
  },
  bodkinAuto: {
    id: 'bodkinAuto', weapon: 'bodkin', name: 'Full-auto sear', slot: 'trigger',
    patch: { select: { hold: 0.3, modes: ['auto', 'semi'] } },
  },
  bodkinTungsten: {
    id: 'bodkinTungsten', weapon: 'bodkin', name: 'Tungsten darts', slot: 'ammo',
    patch: { penetration: 3.2, bossDamage: 65, tracer: 'sabot' },
  },
  // OICW-inspired over-barrel 20 mm smart airburst launcher: Hold R toggles flechette rifle <-> 20mm launcher;
  // ADS shows live laser rangefinder, tap Shift while ADS to lock airburst at distance + 1.5 m.
  bodkinOicw: {
    id: 'bodkinOicw', weapon: 'bodkin', name: '20mm Airburst Launcher',
    patch: { launcher: true },
  },
  // Shear (AN-94-inspired hyperburst rifle) mods: 3-round 2,100 RPM pulley pack, 800 RPM overdrive sear, 60-rd canted casket mag,
  // long/short reciprocating barrels, suppressor, tuned figure-8 brake, red dot/ACOG, and standard AP/HP/+P rounds.
  shearDot: { id: 'shearDot', weapon: 'shear', name: 'Red dot sight', slot: 'sight', patch: { ads: DOT } },
  shearAcog: { id: 'shearAcog', weapon: 'shear', name: 'ACOG', slot: 'sight', patch: { ads: ACOG } },
  shearBurst3: {
    id: 'shearBurst3', weapon: 'shear', name: '3-round hyperburst', slot: 'trigger',
    patch: {
      hyperBurst: { rounds: 3, interval: 60 / 2100, reset: 0.18, recover: 0.23 },
      select: { hold: 0.3, modes: ['auto', 'burst', 'semi'], burst: { rounds: 3, recover: 0.23 } },
    },
  },
  shearFast: {
    id: 'shearFast', weapon: 'shear', name: 'Overdrive sear', slot: 'trigger',
    patch: { interval: 60 / 800 },
  },
  shearMag: { id: 'shearMag', weapon: 'shear', name: '60-round casket mag', slot: 'mag', patch: { magSize: 60, reloadTime: 1.32 } },
  shearLong: {
    id: 'shearLong', weapon: 'shear', name: 'Long barrel', slot: 'barrel',
    patch: { falloff: undefined, tracer: 'scoutLong' },
    adjust: d => ({
      damage: d.damage * (52 / WEAPONS.shear.damage),
      penetration: d.load === 'hp' ? 0 : d.penetration + AWL_BARREL.penetration,
      ...(d.load === 'ap' ? { armorPiercing: true } : {}),
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time + 0.03 } } : {}),
    }),
  },
  shearShort: {
    id: 'shearShort', weapon: 'shear', name: 'Short barrel', slot: 'barrel',
    patch: { drawTime: 0.15 },
    adjust: d => ({
      interval: d.interval / 1.15,
      ...(d.ads ? { ads: { ...d.ads, time: d.ads.time * 0.75 } } : {}),
      ...(d.hyperBurst ? { hyperBurst: { ...d.hyperBurst, recover: d.hyperBurst.recover * 0.75 } } : {}),
      ...(d.select?.burst ? { select: { ...d.select, burst: { ...d.select.burst, recover: d.select.burst.recover * 0.75 } } } : {}),
    }),
  },
  shearCan: {
    id: 'shearCan', weapon: 'shear', name: 'Suppressor', slot: 'muzzle',
    patch: { muzzle: 'suppressed', sounds: [{ id: 'gimlet_suppressed_shot', pitch: 1.08, pitchJitter: 0.03 }] },
  },
  shearBrake: {
    id: 'shearBrake', weapon: 'shear', name: 'Tuned figure-8 brake', slot: 'muzzle', patch: { muzzlePattern: 'figure8' },
    adjust: d => ({
      ...(d.climb ? { climb: { pitch: d.climb.pitch * 0.55, yaw: d.climb.yaw * 0.55 } } : {}),
      kick: d.kick * 0.65,
      ...(d.hyperBurst ? { hyperBurst: { ...d.hyperBurst, recover: d.hyperBurst.recover * 0.85 } } : {}),
      ...(d.select?.burst ? { select: { ...d.select, burst: { ...d.select.burst, recover: d.select.burst.recover * 0.85 } } } : {}),
    }),
  },
  shearAp: rounds('shear', 'ap'), shearHp: rounds('shear', 'hp'), shearPlusP: rounds('shear', 'plusP'),
  smgAkimbo: akimbo('smg'), rivetAkimbo: akimbo('rivet'), ultramagAkimbo: akimbo('ultramag'), judgeAkimbo: akimbo('judge'),
  autorafficaAkimbo: akimbo('autoraffica'), tackerAkimbo: akimbo('tacker'), sprigAkimbo: akimbo('sprig'),
  rivetShield: shield('rivet'), ultramagShield: shield('ultramag'), judgeShield: shield('judge'), autorafficaShield: shield('autoraffica'), tackerShield: shield('tacker'), sprigShield: shield('sprig'),
  harrowMagwell: magwell('harrow'), gimletMagwell: magwell('gimlet'), shearMagwell: magwell('shear'), ultramagMagwell: magwell('ultramag'),
  rivetMagwell: magwell('rivet'), tackerMagwell: magwell('tacker'), bodkinMagwell: magwell('bodkin'), sprigMagwell: magwell('sprig'),
  shotgunFlechette: flechette('shotgun'), thresherFlechette: flechette('thresher'), deuceFlechette: flechette('deuce'), billhookFlechette: flechette('billhook'),
  // The Mattock's darts by the shared rule (owner, 2026-12-04: "to the extreme"; it was pinned at 44 of 27): 140 darts of 8.5,
  // 1,190 a blast (0.875 of its buckshot's 1,360), under the same cap on one body (mattock.ts PULL_CAP).
  // Its own finer, faster needle of a tracer (fx/recipes/muzzle.ts `mattockDart`): 140 of the shared one glare.
  mattockFlechette: { ...flechette('mattock'), patch: { ...flechette('mattock').patch, tracer: 'mattockDart' } },
  thresherDragon: dragon('thresher'), billhookDragon: dragon('billhook'), mattockDragon: dragon('mattock'),
  harrowApi: incendiary('harrow'), flailApi: incendiary('flail'),
  // 40mm FireStorm: swaps Metal Storm's 36-barrel small-bore block for a stacked 40mm HE grenade matrix.
  metalstorm40mm: {
    id: 'metalstorm40mm', weapon: 'metalstorm', name: '40mm FireStorm', slot: 'barrel',
    patch: {
      round: 'grenade',
      magSize: 36, reserve: 72, maxReserve: 108, reloadTime: 2.8,
      damage: 55, spread: 0.032, force: 55,
      muzzle: 'rotary',
      sounds: [{ id: 'launcher_thump', pitchJitter: 0.06 }],
      recoil: 1.1, kick: 0.014, shake: 0.032, fovPunch: 0.75,
      grenade: { speed: 52, gravity: 11.5, life: 7, radius: 5.0, blast: 135 },
    },
  },
  // Awl .50 Cal conversion: heavy anti-materiel chambering, massive damage/penetration/overkill jump, tank-brake boom.
  // No slot so it stacks freely with awlBarrel (Extended barrel), awlCan, awlBolt, optics, and ammo mods.
  awl50: {
    id: 'awl50', weapon: 'awl', name: '.50 Cal conversion',
    patch: {
      muzzlePattern: 'awl50', bigBore: true,
      armour: 'heavy',
      casing: 'cannon',
      muzzle: 'sabot',
      sounds: [{ id: 'awl50_shot', pitchJitter: 0.02 }],
      // The Hyper Mag's throw and a touch more (owner, 2026-12-03): the spin (`ragdollTorque`) lifts the body's top throw
      // speed past the Hyper Mag's 10 m/s to 10.5 (gore/rag.ts `throwShare`) and twists it a little harder.
      force: 620,
      ragdollTorque: 2.6,
      severMult: 3.5,
      gib: 0.05,
      killStop: 0.05,
      impactScale: 1.9,
      kick: 0.028,
      shake: 0.028,
      fovPunch: 2.4,
      recoil: 1.45,
      magSize: 4,
    },
    adjust: d => ({
      damage: Math.round(d.damage * 1.75),
      penetration: d.penetration > 0 ? d.penetration + 0.8 : 0,
      bodyCost: 0.16,
      ...(d.load !== 'hp' ? { armorPiercing: true } : {}),
      ...(d.muzzle === 'suppressed' ? { sounds: [{ id: 'awl50_suppressed_shot', pitchJitter: 0.02 }] } : {}),
      interval: +(d.interval * 1.15).toFixed(3),
      cycleTime: d.cycleTime ? +(d.cycleTime * 1.15).toFixed(3) : undefined,
      cycleFoley: d.cycleFoley?.map(([at, id]) => [+(at * 1.15).toFixed(3), id] as const),
    }),
  },
  // Milkor MGL Sticky Bomb conversion: hold R to toggle between HE and STICKY 40mm grenades; RMB detonates all planted stickies.
  mglSticky: {
    id: 'mglSticky', weapon: 'mgl', name: 'Sticky Bomb',
    patch: { altAmmo: { label: 'STICKY', hold: 0.3 } },
  },
  // The Kiln's (kilnMods.ts). The nozzle is the muzzle; gel and thermite are both the fuel, so one takes the other off; the
  // backpack tank is the magazine. Thermite's glob bites harder, which is the row's damage.
  kilnNozzle: kilnMod('kilnNozzle', 'High-pressure nozzle', 'muzzle', { nozzle: true }),
  kilnGel: kilnMod('kilnGel', 'Gel thickener', 'ammo', { fuel: 'gel' }),
  kilnThermite: kilnMod('kilnThermite', 'Thermite additive', 'ammo', { fuel: 'thermite' }, { damage: WEAPONS.kiln.damage * KILN_MODS.thermite.damage }),
  kilnTank: kilnMod('kilnTank', 'Backpack tank', 'mag', { tank: true }, {
    packFed: true,
    reserve: WEAPONS.kiln.reserve + WEAPONS.kiln.magSize,
    maxReserve: WEAPONS.kiln.maxReserve + WEAPONS.kiln.magSize,
  }),
  // The Quiver's (quiverMods.ts has every number). Warheads: what a missile does where it lands.
  quiverCluster: quiverMod('quiverCluster', 'Cluster heads', 'ammo', { warhead: 'cluster' }),
  quiverTandem: quiverMod('quiverTandem', 'Tandem penetrator', 'ammo', { warhead: 'tandem' }),
  quiverFuse: quiverMod('quiverFuse', 'Delayed fuse', 'ammo', { warhead: 'fuse' }),
  quiverFlechette: quiverMod('quiverFlechette', 'Flechette heads', 'ammo', { warhead: 'flechette' }),
  // Pods: six tubes and six marks; a box of micro-missiles fired full auto; one big anti-aircraft missile.
  quiverSix: quiverMod('quiverSix', 'Six-tube pod', 'loader', { pod: 'six' }, {
    magSize: QM.six.tubes, reloadTime: QM.six.reload, reserve: QM.six.reserve, maxReserve: QM.six.maxReserve, reloadFoley: quiverFoley('six'),
  }),
  quiverMicro: quiverMod('quiverMicro', 'Micro-missile pod', 'loader', { pod: 'micro' }, {
    magSize: QM.micro.tubes, reloadTime: QM.micro.reload, reserve: QM.micro.reserve, maxReserve: QM.micro.maxReserve,
    interval: QM.micro.interval, damage: QM.micro.damage, reloadFoley: [[0.1, 'quiver_release'], [0.28, 'reload_mag_out'], [0.56, 'quiver_seat_4'], [0.86, 'quiver_latch']],
    recoil: 0.3, kick: 0.006, shake: 0.011, fovPunch: 0.4,
    sounds: [{ id: 'quiver_launch', volume: 0.7, pitch: 1.45, pitchJitter: 0.08 }],
  }),
  quiverMirv: quiverMod('quiverMirv', 'MIRV bus', 'bus', { mirv: true }),
  quiverWide: quiverMod('quiverWide', 'Wide seeker', 'sight', { seeker: 'wide' }),
  quiverSpotter: quiverMod('quiverSpotter', 'Spotter paint', 'sight', { seeker: 'spotter' }),
  quiverSprint: quiverMod('quiverSprint', 'Sprint motor', 'motor', { motor: 'sprint' }),
  quiverLoiter: quiverMod('quiverLoiter', 'Loiter', 'motor', { motor: 'loiter' }),
  quiverTop: quiverMod('quiverTop', 'Top attack', 'motor', { motor: 'top' }),
  quiverOvercharge: quiverMod('quiverOvercharge', 'Overcharge', 'trigger', { overcharge: true }),
  quiverBraid: quiverMod('quiverBraid', 'Braid charge', 'helix', { helix: 'braid' }),
  quiverAirburst: quiverMod('quiverAirburst', 'Air burst', 'helix', { helix: 'airburst' }),
  // Last of the Quiver's in MOD_ORDER, so what it overrides (the bus, the helix charges) is settled after they are read.
  quiverThermo: quiverMod('quiverThermo', 'Thermobaric heads', 'ammo', { warhead: 'thermo' }),
  quiverNapalm: quiverMod('quiverNapalm', 'Napalm heads', 'ammo', { warhead: 'napalm' }),
  quiverArc: quiverMod('quiverArc', 'Arc heads', 'ammo', { warhead: 'arc' }),
  quiverCryo: quiverMod('quiverCryo', 'Cryo heads', 'ammo', { warhead: 'cryo' }),
  quiverGravity: quiverMod('quiverGravity', 'Gravity heads', 'ammo', { warhead: 'gravity' }),
  quiverAcid: quiverMod('quiverAcid', 'Acid heads', 'ammo', { warhead: 'acid' }),
  quiverSkim: quiverMod('quiverSkim', 'Ground runner', 'motor', { motor: 'skim' }),
  quiverRam: quiverMod('quiverRam', 'Ram motor', 'motor', { motor: 'ram' }),
  quiverWire: quiverMod('quiverWire', 'Wire guidance', 'sight', { seeker: 'wire' }),
  quiverRadar: quiverMod('quiverRadar', 'Ground radar', 'sight', { seeker: 'radar' }),
  quiverRing: quiverMod('quiverRing', 'Cordon charge', 'helix', { helix: 'ring' }),
  quiverLine: quiverMod('quiverLine', 'Procession charge', 'helix', { helix: 'line' }),
  quiverChain: quiverMod('quiverChain', 'Chain bus', 'bus', { chain: true }),
  quiverVolley: quiverMod('quiverVolley', 'Salvo link', 'trigger', { volley: true }),
  // Its share comes off whatever reload the fitted pod has, so it is worked out in `adjust`.
  quiverFeed: {
    id: 'quiverFeed', weapon: 'quiver', name: 'Loader\'s assistant', slot: 'mag', patch: {},
    adjust: d => ({ quiver: quiverResolved({ ...d.quiver, feed: true }), reloadTime: d.reloadTime * QM.feed.reload }),
  },
  quiverScorch: quiverMod('quiverScorch', 'Scorch vent', 'stock', { vent: 'scorch' }),
  quiverKicker: quiverMod('quiverKicker', 'Kicker vent', 'stock', { vent: 'kicker' }),
  quiverSam: quiverMod('quiverSam', 'SAM conversion', 'loader', { pod: 'sam' }, {
    magSize: QM.sam.tubes, reloadTime: QM.sam.reload, reserve: QM.sam.reserve, maxReserve: QM.sam.maxReserve, damage: QM.sam.direct,
    reloadFoley: [[0.1, 'quiver_release'], [0.535, 'rocket_slide'], [0.62, 'quiver_seat_1'], [0.82, 'quiver_latch']],
    recoil: 1.1, kick: 0.022, shake: 0.04, fovPunch: 2,
    sounds: [{ id: 'sam_launch', pitchJitter: 0.03 }],
  }),
  // The Lance's nine mods (lanceMods.ts). Sight, capacitor (overcharge vs quick), barrel (prism), mag (storage),
  // trigger (rapid cycler), and ball payload (sticky vs arc vs implosion) all stack across separate slots.
  lanceScope: lanceMod('lanceScope', 'Scope', 'sight', { scope: true }, { ads: ACOG }),
  lanceOvercharge: lanceMod('lanceOvercharge', 'Overcharge capacitor', 'capacitor', { capacitor: 'overcharge' }),
  lanceQuickCap: lanceMod('lanceQuickCap', 'Quick capacitor', 'capacitor', { capacitor: 'quick' }),
  lancePrism: lanceMod('lancePrism', 'Prism splitter', 'barrel', { prism: true }),
  lanceStorage: lanceMod('lanceStorage', 'Storage cell', 'mag', { storage: true }),
  lanceRapid: lanceMod('lanceRapid', 'Rapid cycler', 'trigger', { rapid: true }, { interval: LANCE_MODS.rapid.interval }),
  lanceSticky: lanceMod('lanceSticky', 'Sticky plasma', 'ball', { ball: 'sticky' }),
  lanceArc: lanceMod('lanceArc', 'Arc ball', 'ball', { ball: 'arc' }),
  lanceImplosion: lanceMod('lanceImplosion', 'Implosion ball', 'ball', { ball: 'implosion' }),
};

export const MOD_ORDER: readonly ModId[] = [
  'awlAcog', 'awl50', 'awlCan', 'awlAp', 'awlHp', 'awlPlusP', 'awlBarrel', 'awlBolt',
  'furrowScope', 'furrowAp', 'furrowHp', 'furrowPlusP', 'furrowSawn', 'furrowLong', 'furrowBayonet',
  'suppressor', 'smgAp', 'smgHp', 'smgPlusP', 'gimletAcog', 'gimletDot', 'gimletHolo', 'gimletCan', 'gimletGl', 'gimletAp', 'gimletHp', 'gimletPlusP', 'gimletLong', 'gimletCarry', 'gimletHeatShield', 'gimletStock',
  'reddot', 'harrowHolo', 'harrowAcog', 'harrowIsight', 'harrowFlatTop', 'harrow9mm', 'harrow556', 'harrowForend', 'harrowAp', 'harrowHp', 'harrowPlusP', 'harrowCan', 'harrowShort', 'harrowSd', 'harrowLong', 'harrowBrake', 'harrowBolt', 'harrowStock', 'harrowPoly', 'harrowSkeleton', 'harrowGreen', 'harrowBlack', 'harrowMag',
  'shearDot', 'shearAcog', 'shearBurst3', 'shearFast', 'shearMag', 'shearAp', 'shearHp', 'shearPlusP', 'shearLong', 'shearShort', 'shearCan', 'shearBrake',
  'bodkinAcog', 'bodkinMag', 'bodkinBurst5', 'bodkinAuto', 'bodkinTungsten', 'bodkinOicw',
  'raufoss', 'rivetAp', 'rivetHp', 'rivetPlusP', 'ultramagAp', 'ultramagHp', 'ultramagPlusP', 'judgeAp', 'judgeHp', 'judgePlusP',
  'autorafficaAp', 'autorafficaHp', 'autorafficaPlusP', 'autorafficaMag',
  'sabotHolo', 'sabotLong', 'sabotReader', 'sabotPyro', 'sabotFins', 'sabotCan', 'sabotBrake', 'sabotCoil', 'sabotMag', 'sabotBinary', 'sabotBipod', 'trommel12', 'trommelPack', 'trommelMotor', 'trommelSight', 'trommelHolo', 'trommelGear', 'trommelTracer', 'trommelAp', 'trommelTwin', 'autocannonFlak', 'autocannonBarrel', 'piledriverDot', 'piledriverHolo', 'piledriverAcog',
  'ultramagHyper', 'ultramagCan', 'ultramagDot', 'ultramagLam', 'ultramagMag', 'ultramagComp', 'ultramagSlide', 'ultramagTrigger',
  'rivetCan', 'rivetDot', 'rivetLam', 'rivetComp',
  'tackerAp', 'tackerHp', 'tackerPlusP', 'tackerNeedle', 'tackerMag', 'tackerCan', 'tackerComp', 'tackerDot', 'tackerLam', 'tackerStock',
  'sprigAp', 'sprigHp', 'sprigPlusP', 'sprigMag', 'sprigCan', 'sprigComp', 'sprigDot', 'sprigLam', 'sprigSear',
  'smgMag', 'smgTape', 'smgStock', 'swordEnergy', 'gimletShort', 'rivetMag', 'piledriverBox',
  'deuceQuad', 'deuceLong', 'deuceLoader', 'deuceDot', 'shotgunChoke', 'shotgunSawedOff', 'shotgunBolt', 'shotgunCan', 'shotgunDot', 'thresherDot',
  'billhookDot', 'billhookTube', 'billhookSlug',
  'mattockDot', 'mattockSlug', 'mattockRubber', 'mattockFlash', 'mattockSawn', 'mattockLong', 'mattockTube', 'mattockBrake', 'mattockDuckbill', 'mattockPound',
  'mattockGrease', 'mattockWalnut', 'mattockRibbed', 'mattockSlick',
  'augerScope', 'augerBipod', 'augerTungsten', 'augerScab', 'augerCrank',
  'augerDirector', 'augerHeavy', 'augerNear', 'augerFire', 'augerLate', 'augerBrake', 'augerLong', 'augerShort', 'augerTray', 'augerMotor', 'augerShield', 'gaffScope',
  'judgeHammer', 'judgeGrip', 'judgeLong', 'judgeComp',
  'rocketTube', 'rocketWp', 'rocketThermo', 'rocketTandem', 'rocketAirburst', 'rocketTwin', 'rocketBunker', 'rocketBooster', 'rocketTripwire', 'rocketSiege',
  'satchelDemo', 'satchelMine', 'satchelClaymore', 'satchelShaped', 'satchelTankMine', 'satchelIed', 'mglLong', 'mglTrigger', 'howitzerCluster',
  'flailDot', 'flailHolo', 'flailAcog', 'flailBox', 'flailAp', 'flailHp', 'flailPlusP', 'flailHeavy', 'flailBolt', 'flailStock',
  'metalstorm40mm', 'mglSticky',
  'kilnNozzle', 'kilnGel', 'kilnThermite', 'kilnTank',
  'quiverCluster', 'quiverTandem', 'quiverFuse', 'quiverFlechette', 'quiverSix', 'quiverMicro', 'quiverMirv', 'quiverWide', 'quiverSpotter',
  'quiverSprint', 'quiverLoiter', 'quiverTop', 'quiverOvercharge', 'quiverBraid', 'quiverAirburst', 'quiverSam',
  'quiverThermo', 'quiverNapalm', 'quiverArc', 'quiverCryo', 'quiverGravity', 'quiverAcid', 'quiverRing', 'quiverLine', 'quiverSkim', 'quiverRam',
  'quiverWire', 'quiverRadar', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverScorch', 'quiverKicker',
  'lanceScope', 'lanceOvercharge', 'lanceQuickCap', 'lancePrism', 'lanceStorage', 'lanceRapid', 'lanceSticky', 'lanceArc', 'lanceImplosion',
  ...LIGHT_GUNS.map(lightOf),
  ...LAM_GUNS.map(lamOf),
  ...AKIMBO_GUNS.map(akimboOf),
  ...SHIELD_GUNS.map(shieldOf),
  ...MAGWELL_GUNS.map(magwellOf),
  ...FLECHETTE_GUNS.map(flechetteOf),
  ...DRAGON_GUNS.map(dragonOf),
  ...API_GUNS.map(apiOf),
];

/** The mods that shut another slot (`ModDef.excludes`). */
const EXCLUDERS: readonly ModId[] = MOD_ORDER.filter(m => MODS[m].excludes?.length);

/** The calibre conversions (`ModDef.chambering`). */
export const CHAMBERINGS: readonly ModId[] = MOD_ORDER.filter(m => MODS[m].chambering);

/** Held and fitted at the start of every run: the Gimlet's ACOG and suppressor, the SMG's light. The shop takes them off and puts them back. */
export const ISSUED: readonly ModId[] = ['gimletAcog', 'gimletCan', 'smgLight'];

/**
 * Whether two mods cannot be fitted together: the same gun and the same slot, or one shuts the other's slot (`excludes`).
 * Every place that fits or previews a mod takes off what clashes with it (`Weapons.fitMod`, the shop's preview, starter and
 * PvP loadouts).
 */
export function modsClash(a: ModId, b: ModId): boolean {
  if (a === b) return false;
  const x = MODS[a], y = MODS[b];
  if (!x || !y || x.weapon !== y.weapon) return false;
  if (x.slot && x.slot === y.slot) return true;
  return Boolean((y.slot && x.excludes?.includes(y.slot)) || (x.slot && y.excludes?.includes(x.slot)));
}

/**
 * A mod that a fitted mod's `excludes` shuts out, so it counts for nothing: a list saved by an older build (or a peer's) that
 * holds the SD barrel and a muzzle device fires and looks as the SD barrel alone. No allocation when nothing is shut out.
 */
export function modShutOut(m: ModId, fitted: ReadonlySet<ModId>): boolean {
  const slot = MODS[m]?.slot;
  if (!slot) return false;
  for (const n of EXCLUDERS) if (n !== m && fitted.has(n) && MODS[n].weapon === MODS[m].weapon && MODS[n].excludes!.includes(slot)) return true;
  return false;
}

/** `id`'s row with every fitted mod of its own patched over it, or the row itself when none is. */
export function moddedDef(id: WeaponId, fitted: ReadonlySet<ModId>): WeaponDef {
  const own = WEAPONS[id];
  const cal = CHAMBERINGS.find(m => MODS[m].weapon === id && fitted.has(m));
  const ch = cal ? MODS[cal].chambering! : null;
  const row: WeaponDef = ch ? { ...own, ...ch.row } : own;
  let def = row;
  for (const m of MOD_ORDER) if (fitted.has(m) && MODS[m].weapon === id && !modShutOut(m, fitted)) {
    let patch = MODS[m].patch;
    if (ch) {
      patch = { ...patch };
      if (patch.damage !== undefined) patch.damage *= row.damage / own.damage;
      if (patch.interval !== undefined) patch.interval *= row.interval / own.interval;
      if (patch.penetration) patch.penetration = Math.max(0, patch.penetration + row.penetration - own.penetration);
    }
    // +P multiplies the fitted gun's damage, including the SMG suppressor's boost in its separate slot.
    const damage = patch.load === 'plusP' ? def.damage * AMMO.plusP.flesh : patch.damage ?? def.damage;
    def = { ...def, ...patch, damage };
  }
  for (const m of MOD_ORDER) if (fitted.has(m) && MODS[m].weapon === id && MODS[m].adjust && !modShutOut(m, fitted)) def = { ...def, ...MODS[m].adjust!(def) };
  if (ch && def.muzzle === 'suppressed') def = { ...def, sounds: ch.quiet };
  return def;
}
