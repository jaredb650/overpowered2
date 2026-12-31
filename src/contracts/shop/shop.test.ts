/** The Crucible's shop (weapons-update plan section 10): what kills pay, what each wave lets out, and what buying hands over. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { Character } from '../../characters/Character';
import { dressBody, undressBody } from '../../characters/implants';
import { HumanoidBone } from '../../characters/rig';
import type { EnemyInstance, KillEvent, ModId, WavePhase, WeaponId } from '../../core/gameplay';
import { Capture, CUFFING_SECONDS } from '../../enemies/outpost/capture';
import type { Soldier } from '../../enemies/outpost/soldier';
import { CACHE_ORDER } from '../../progression/data';
import { STARTING_WEAPONS, WEAPONS, WEAPON_ORDER } from '../../weapons/data';
import { inPlay } from '../../weapons/families';
import { AMMO_GUNS, API_GUNS, FLECHETTE_GUNS, MODS, MOD_ORDER } from '../../weapons/mods';
import { CONTRACTS } from '../data';
import { ACTIVE, pickContract } from '../select';
import { implantCheat } from '../../lab/implants';
import { makeRange, type Range } from '../../weapons/testkit';
import { BOUNTY, ECONOMY, killPay, wavePay } from '../defense/data';
import { DEFAULT_BINDINGS } from '../../input/bindings';
import { BOSS_PAY, MOD_WARES, priceOf, SHOP_CONTRACTS, SHOP_FREE, shopFreeFor, SUPPLY_ARMOR, SUPPLY_BREAK, SUPPLY_WARES, WEAPON_WARES } from './data';
import { MOVE } from '../../player/tuning';
import { CrucibleShop } from '.';
import { chipOffers, hardwareOffers, implantOffers, issued, listedWeapons, modOffers, supplyOffers, weaponOffers, type ShopView } from './rules';
import { IMPLANTS, Loadout, upgradePrice } from '../../progression/implants';

let r: Range;
let shop: CrucibleShop;
const waves = { wave: 0, phase: 'intermission' as WavePhase, nextWaveIn: 10 };

beforeEach(async () => {
  r = await makeRange();
  r.reset();
  const ctx = r.ctx as Ctx & { waves: unknown };
  ctx.waves = waves as unknown as Ctx['waves'];
  // The shop's view reads progression's implant loadout.
  ctx.progression = { loadout: new Loadout() } as unknown as Ctx['progression'];
  waves.wave = 0;
  waves.phase = 'intermission';
  shop = new CrucibleShop(ctx);
  shop.init();
});

const kill = (headshot: boolean, source = 'smg', boss = false): void => {
  const enemy = { isBoss: boss } as EnemyInstance;
  r.ctx.events.emit('enemy:killed', { enemy, headshot, damage: { source } } as unknown as KillEvent);
};

/** A break after `cleared` waves, with money to spend. */
function breakAfter(cleared: number, credits = 100_000): void {
  waves.wave = cleared;
  waves.phase = 'intermission';
  shop.credits = credits;
}

const view = (over: Partial<ShopView> = {}): ShopView => ({
  credits: 100_000, inBreak: true, cleared: 0, owned: new Set(STARTING_WEAPONS), mods: new Set(), fitted: new Set(),
  implants: new Set(['bloodthirst']), implantsFitted: new Set(['bloodthirst']), slots: 1,
  chips: new Set(['sonar']), chipsFitted: ['sonar'], chipSlots: 1, ...over,
});

describe('credits', () => {
  it('pays a kill as Outpost Defense does, a headshot more, a boss a wave\'s work, an ally nothing', () => {
    kill(false);
    expect(shop.credits).toBe(ECONOMY.kill);
    kill(true);
    expect(shop.credits).toBe(ECONOMY.kill + killPay(true));
    expect(killPay(true)).toBeGreaterThan(killPay(false));
    kill(false, 'ally_rifle');
    expect(shop.credits).toBe(ECONOMY.kill + killPay(true));
    shop.credits = 0;
    kill(false, 'lance', true);
    expect(shop.credits).toBe(killPay(false) + BOSS_PAY);
  });

  it('pays a wave cleared, and a new run starts with nothing', () => {
    r.ctx.events.emit('wave:clear', { wave: 3, bonus: 0 });
    expect(shop.credits).toBe(wavePay(3));
    shop.reset();
    expect(shop.credits).toBe(0);
  });

  it('affords the first new gun by wave 3: two waves of the Crucible, all killed, a fifth to the head', () => {
    // The standard wave: (10 + 2 x wave) x 2 (enemies/waves.ts composeWave).
    let credits = 0;
    for (const w of [1, 2]) {
      const n = (10 + 2 * w) * 2;
      credits += Math.round(n * 0.8) * killPay(false) + Math.round(n * 0.2) * killPay(true) + wavePay(w);
    }
    const forSale = listedWeapons().filter(id => !issued(WEAPON_WARES[id]!));
    const cheapest = Math.min(...forSale.filter(id => WEAPON_WARES[id]!.wave <= 2).map(id => WEAPON_WARES[id]!.price));
    expect(credits).toBeGreaterThanOrEqual(cheapest);
    expect(credits).toBeGreaterThanOrEqual(WEAPON_WARES.judge!.price);
    // and not the whole catalogue.
    expect(credits).toBeLessThan(WEAPON_WARES.autocannon!.price);
  });

  it('takes a prisoner\'s bounty: the Crucible\'s purse is a capture\'s wallet', () => {
    const c = new Capture({} as Soldier);
    c.step(CUFFING_SECONDS + 0.01);
    c.drone = true;
    c.hook();
    expect(c.secure(shop, BOUNTY.regular)).toBe(BOUNTY.regular);
    expect(shop.credits).toBe(BOUNTY.regular);
  });
});

describe('the break', () => {
  it('is stretched to the supply break once a wave is cleared, and L calls the next wave in', () => {
    waves.phase = 'clearing';
    r.ctx.events.emit('wave:clear', { wave: 3, bonus: 0 });
    waves.phase = 'intermission';
    waves.nextWaveIn = 8;
    shop.update();
    expect(waves.nextWaveIn).toBe(SUPPLY_BREAK);
    // Once only: the break then runs down.
    waves.nextWaveIn = 10;
    shop.update();
    expect(waves.nextWaveIn).toBe(10);
    r.input.simulate('nextWave', true);
    shop.update();
    r.input.simulate('nextWave', false);
    expect(waves.nextWaveIn).toBe(3);
  });

  it('has no key of its own: the shop opens only at a supply pod (progression/pickups/pods.test.ts)', () => {
    expect(Object.keys(DEFAULT_BINDINGS)).not.toContain('shop');
    let opened = 0;
    r.ctx.events.on('shop:open', () => opened++);
    for (const code of ['interact', 'nextWave', 'reload'] as const) {
      r.input.simulate(code, true);
      shop.update();
      r.input.simulate(code, false);
    }
    expect(opened).toBe(0);
  });
});

describe('locks', () => {
  it('opens in every endless survival game but Outpost Defense and Dogfight, which have their own shops', () => {
    // Dogfight sells from its own Carrier Defense terminal for combat credits (src/enemies/dogfight/terminalUi.ts).
    const endless = CONTRACTS.filter(c => !c.mission && !c.economy && c.id !== 'dogfight').map(c => c.id);
    expect([...SHOP_CONTRACTS].sort()).toEqual(endless.sort());
    expect(SHOP_CONTRACTS).toContain('outpost');
    expect(SHOP_CONTRACTS).not.toContain('defense');
    expect(SHOP_CONTRACTS).not.toContain('dogfight');
  });

  it('lists every weapon except bare hands: the caches\' guns for sale, the issued ones as issued, each with a price, a wave and a line', () => {
    expect(new Set(listedWeapons())).toEqual(new Set(WEAPON_ORDER.filter(id => id !== 'fists' && inPlay(id))));
    expect(listedWeapons()).toContain('piledriver');
    expect(listedWeapons()).toContain('kiln');
    for (const id of CACHE_ORDER.filter(id => !STARTING_WEAPONS.includes(id))) expect(issued(WEAPON_WARES[id]!)).toBe(false);
    for (const id of STARTING_WEAPONS) expect(issued(WEAPON_WARES[id]!)).toBe(true);
    for (const id of Object.keys(WEAPON_WARES) as WeaponId[]) expect(WEAPON_WARES[id]!.lore.length).toBeGreaterThan(40);
    // Every mod for sale has its line, the AP and HP rounds among them.
    for (const id of MOD_ORDER) expect(MOD_WARES[id].lore.length, id).toBeGreaterThan(40);
    expect(modOffers(view({})).filter(o => MODS[o.act.id as ModId].slot === 'ammo').length)
      // ...the Rocket's five special warheads (WP, thermobaric, tandem, bunker buster, tripwire), which share the launcher's ammo
      // slot, the Quiver's ten warheads and the Kiln's two fuels.
      // ...and the Mattock's slug, rubber round, flash shell and dragon's breath, the Tacker's shredder needles, and the AUGER's
      // six loads, and the Sabot's Raufoss, pyrophoric and steering darts.
      // ...and the satchel's six charges, and the Trommel's AP.
      .toBe(AMMO_GUNS.length * 3 + FLECHETTE_GUNS.length + API_GUNS.length + 2 + 2 + 5 + 10 + 2 + 4 + 1 + 6 + 3 + 6 + 1);
    const rows = weaponOffers(view({ cleared: 0, credits: 0 }));
    expect(rows.find(o => o.act.id === 'smg')!.why).toBe('Issued');
    expect(rows.find(o => o.act.id === 'piledriver')!.why).toBe(`Released after wave ${WEAPON_WARES.piledriver!.wave}`);
    expect(rows.find(o => o.act.id === 'kiln')!.locked).toBe(true);
  });

  it('holds each gun back until its wave is cleared: the Deuce 6, the Ultramag 4, the Lance last', () => {
    expect(WEAPON_WARES.deuce!.wave).toBe(6);
    expect(WEAPON_WARES.ultramag!.wave).toBe(4);
    expect(Math.max(...listedWeapons().map(id => WEAPON_WARES[id]!.wave))).toBe(WEAPON_WARES.lance!.wave);
    const at = (cleared: number, id: WeaponId) => weaponOffers(view({ cleared })).find(o => o.act.id === id)!;
    expect(at(5, 'deuce').locked).toBe(true);
    expect(at(5, 'deuce').why).toBe('Released after wave 6');
    expect(at(6, 'deuce').locked).toBe(false);
    expect(at(6, 'deuce').why).toBeNull();
    expect(at(3, 'ultramag').locked).toBe(true);
    expect(at(4, 'ultramag').why).toBeNull();
  });

  it('the Raufoss rounds wait for their wave too, and every mod for its gun', () => {
    const owned = new Set<WeaponId>([...STARTING_WEAPONS, 'sabot']);
    expect(modOffers(view({ owned, cleared: MOD_WARES.raufoss.wave - 1 })).find(o => o.act.id === 'raufoss')!.locked).toBe(true);
    expect(modOffers(view({ owned, cleared: MOD_WARES.raufoss.wave })).find(o => o.act.id === 'raufoss')!.why).toBeNull();
    expect(modOffers(view({ owned: new Set<WeaponId>(['harrow']) })).find(o => o.act.id === 'suppressor')!.why).toBe('Needs its gun');
  });
});

describe('buying', () => {
  it('hands over exactly the gun bought, and its price', () => {
    breakAfter(6, 5000);
    const before = new Set(r.weapons.owned);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBeNull();
    const now = [...r.weapons.owned].filter(id => !before.has(id));
    expect(now).toEqual(['deuce']);
    expect(shop.credits).toBe(5000 - WEAPON_WARES.deuce!.price);
    expect(r.weapons.ammo('deuce').mag).toBe(WEAPONS.deuce.magSize);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBe('Owned');
  });

  it('refuses a locked gun, one not afforded, and anything during a wave', () => {
    breakAfter(5);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBe('Released after wave 6');
    breakAfter(6, 100);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBe(`Need ${WEAPON_WARES.deuce!.price - 100} more`);
    breakAfter(6);
    waves.phase = 'spawning';
    waves.wave = 7;
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBe('Between waves only');
    expect(r.weapons.owned.has('deuce')).toBe(false);
  });

  it('keeps the Meridian AP lesson affordable after an unrelated purchase without leaving the pod', () => {
    const previous = { ...ACTIVE };
    try {
      Object.assign(ACTIVE, pickContract('retraining', 'annex'));
      breakAfter(2, MOD_WARES.suppressor.price);
      expect(shop.buy({ kind: 'mod', id: 'suppressor' })).toBeNull();
      expect(shop.credits).toBeGreaterThanOrEqual(MOD_WARES.smgAp.price);
      expect(shop.buy({ kind: 'mod', id: 'smgAp' })).toBeNull();
      expect(r.weapons.fitted.has('smgAp')).toBe(true);
    } finally {
      Object.assign(ACTIVE, previous);
    }
  });

  it('buys a mod fitted, then fits and takes it off free, and never mid-wave', () => {
    breakAfter(1, 2000);
    expect(shop.buy({ kind: 'mod', id: 'suppressor' })).toBeNull();
    expect(shop.credits).toBe(2000 - MOD_WARES.suppressor.price);
    expect(r.weapons.fitted.has('suppressor')).toBe(true);
    expect(shop.buy({ kind: 'mod', id: 'suppressor' })).toBeNull();
    expect(r.weapons.fitted.has('suppressor')).toBe(false);
    expect(shop.credits).toBe(2000 - MOD_WARES.suppressor.price);
    waves.phase = 'clearing';
    waves.wave = 2;
    expect(shop.buy({ kind: 'mod', id: 'suppressor' })).toBe('Between waves only');
    expect(r.weapons.fitted.has('suppressor')).toBe(false);
  });
});

describe('resupply', () => {
  /** The stand-in player, with health and armour capped as Player's are. */
  const body = (health: number, armor = 0) => Object.assign(r.player, {
    health, maxHealth: 100, armor, armorCap: MOVE.maxArmor as number,
    heal(n: number) { this.health = Math.min(this.maxHealth, this.health + n); },
    addArmor(n: number) { this.armor = Math.min(this.armorCap, this.armor + n); },
  });

  it('sells armour beyond the base cap when hardware increases it', () => {
    const p = body(100, MOVE.maxArmor);
    p.armorCap = MOVE.maxArmor + 50;
    breakAfter(3);
    expect(shop.buy({ kind: 'supply', id: 'armor' })).toBeNull();
    expect(p.armor).toBe(p.armorCap);
    expect(shop.buy({ kind: 'supply', id: 'armor' })).toBe('Full');
  });

  it('heals to full, plates up to the most armour, and fills every reserve, as often as bought, and refuses each while full', () => {
    const p = body(40);
    breakAfter(3, 10_000);
    expect(shop.buy({ kind: 'supply', id: 'heal' })).toBeNull();
    expect(p.health).toBe(100);
    expect(shop.buy({ kind: 'supply', id: 'heal' })).toBe('Full');
    expect(shop.credits).toBe(10_000 - SUPPLY_WARES.heal.price);
    p.health = 70;
    expect(shop.buy({ kind: 'supply', id: 'heal' })).toBeNull();
    expect(p.health).toBe(100);

    shop.credits = 10_000;
    expect(shop.buy({ kind: 'supply', id: 'armor' })).toBeNull();
    expect(p.armor).toBe(SUPPLY_ARMOR);
    expect(shop.buy({ kind: 'supply', id: 'armor' })).toBeNull();
    expect(p.armor).toBe(MOVE.maxArmor);
    expect(shop.buy({ kind: 'supply', id: 'armor' })).toBe('Full');
    expect(shop.credits).toBe(10_000 - 2 * SUPPLY_WARES.armor.price);

    shop.credits = 10_000;
    const guns = [...r.weapons.owned].filter(id => r.weapons.ammo(id).maxReserve > 0);
    for (const id of guns) r.weapons.ammo(id).reserve = 0;
    expect(shop.buy({ kind: 'supply', id: 'ammo' })).toBeNull();
    for (const id of guns) expect(r.weapons.ammo(id).reserve, id).toBe(r.weapons.ammo(id).maxReserve);
    expect(shop.buy({ kind: 'supply', id: 'ammo' })).toBe('Full');
    expect(shop.credits).toBe(10_000 - SUPPLY_WARES.ammo.price);
  });

  it('sells nothing mid-wave or unpaid, and shows Full on the row', () => {
    const p = body(40);
    breakAfter(3, 100);
    expect(shop.buy({ kind: 'supply', id: 'heal' })).toBe(`Need ${SUPPLY_WARES.heal.price - 100} more`);
    breakAfter(3);
    waves.phase = 'spawning';
    expect(shop.buy({ kind: 'supply', id: 'heal' })).toBe('Between waves only');
    expect(p.health).toBe(40);
    const rows = supplyOffers(view({ full: new Set(['heal']) }));
    expect(rows.map(o => o.why)).toEqual([null, 'Full', null]);
    for (const o of rows) expect(o.ware.lore.length).toBeGreaterThan(40);
  });
});

describe('the free shop (The Sandbox)', () => {
  it('is free on proving_ground only; every other contract charges', () => {
    expect(shopFreeFor('proving_ground')).toBe(true);
    for (const c of CONTRACTS) if (c.id !== 'proving_ground') expect(shopFreeFor(c.id)).toBe(false);
    // This test page is the Crucible's.
    expect(SHOP_FREE).toBe(false);
    expect(priceOf(WEAPON_WARES.deuce!)).toBe(WEAPON_WARES.deuce!.price);
    expect(priceOf(WEAPON_WARES.deuce!, true)).toBe(0);
  });

  it('with 0 credits buys three different things, keeps them, and charges nothing; the price data is untouched', () => {
    const free = new CrucibleShop(r.ctx, undefined, true);
    free.init();
    breakAfter(6, 0);
    free.credits = 0;
    const deuce = WEAPON_WARES.deuce!.price;
    expect(free.buy({ kind: 'weapon', id: 'deuce' })).toBeNull();
    expect(free.buy({ kind: 'mod', id: 'suppressor' })).toBeNull();
    expect(free.buy({ kind: 'implant', id: 'hellfire' })).toBeNull();
    expect(free.credits).toBe(0);
    expect(r.weapons.owned.has('deuce')).toBe(true);
    expect(r.weapons.mods.has('suppressor')).toBe(true);
    expect(free.loadout.owned.has('hellfire')).toBe(true);
    expect(WEAPON_WARES.deuce!.price).toBe(deuce);
    // Every row reads as affordable, and selling pays nothing back (no credits from a free gun).
    const v = free.view();
    expect(v.free).toBe(true);
    expect(weaponOffers(v).filter(o => o.why?.startsWith('Need'))).toEqual([]);
    expect(weaponOffers(v).find(o => o.act.id === 'deuce')!.refund).toBe(0);
  });

  it('charges as before when not free', () => {
    breakAfter(6, 0);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBe(`Need ${WEAPON_WARES.deuce!.price} more`);
    breakAfter(6, 5000);
    expect(shop.buy({ kind: 'weapon', id: 'deuce' })).toBeNull();
    expect(shop.credits).toBe(5000 - WEAPON_WARES.deuce!.price);
  });
});

describe('implants', () => {
  const implant = (v: ShopView, id: string) => implantOffers(v).find(o => o.act.kind === 'implant' && o.act.id === id)!;
  const slot = (v: ShopView, n: number) => implantOffers(v).find(o => o.act.kind === 'slot' && o.act.id === n)!;

  it('sells each implant from its wave, at its price; one of a fitted class replaces it, a new class needs a slot', () => {
    expect(implant(view(), 'hellfire').why).toBe('Released after wave 4');
    const v = view({ cleared: 4 });
    expect(implant(v, 'hellfire').why).toBeNull();
    expect(implant(v, 'hellfire').replaces).toBe('bloodthirst');
    expect(implant(v, 'hellfire').ware.price).toBe(IMPLANTS.hellfire.price);
    expect(implant(v, 'skyfall').why).toBe('No free slot');
    expect(implant(view({ cleared: 4, slots: 2 }), 'skyfall').why).toBeNull();
    expect(implant(view({ cleared: 4, credits: 100 }), 'hellfire').why).toBe('Need 1500 more');
    expect(implant(view({ cleared: 4, inBreak: false }), 'hellfire').why).toBe('Between waves only');
  });

  it('buys, fits, upgrades and dresses the new gear, then takes it off for free', () => {
    const root = new THREE.Group();
    const body = {
      a: { bindPositions: Array.from({ length: 128 }, (_, i) => new THREE.Vector3(0, i * 0.25, 0)) },
      attachProp: (_bone: number, part: THREE.Object3D) => root.add(part),
    } as unknown as Character;
    breakAfter(20);
    try {
      for (const id of ['coldFront', 'switchback', 'liveWire', 'repoMan', 'dashLoader', 'salvageCoil', 'springHeels', 'bloodDrive', 'bountyLens'] as const) {
        const act = { kind: 'implant', id } as const;
        let credits = shop.credits - IMPLANTS[id].price;
        expect(shop.buy(act), id).toBeNull();
        expect(shop.loadout.fitted.has(id)).toBe(true);
        dressBody(body, shop.loadout.fitted);
        const part = root.getObjectByName(`implant:${id}`)!;
        expect(part.visible).toBe(true);
        const bounds = new THREE.Box3().setFromObject(part);
        expect(bounds.isEmpty(), id).toBe(false);
        expect(Number.isFinite(bounds.max.length()), id).toBe(true);
        if (IMPLANTS[id].family === 'streak') {
          for (const tier of [2, 3] as const) {
            credits -= upgradePrice(id, tier);
            expect(shop.buy({ kind: 'upgrade', id })).toBeNull();
            expect(shop.loadout.tierOf(id)).toBe(tier);
          }
        }
        expect(shop.buy(act)).toBeNull();
        expect(shop.loadout.fitted.has(id)).toBe(false);
        expect(shop.credits).toBe(credits);
      }
    } finally {
      undressBody(body);
    }
  });

  it('lists and sells Glare Shutters after round one of Endless Humans, and fits them through the lab', () => {
    const previous = { ...ACTIVE };
    try {
      Object.assign(ACTIVE, pickContract('outpost', 'office'));
      const offer = (v: ShopView) => hardwareOffers(v).find(o => o.act.kind === 'implant' && o.act.id === 'glareShutters');
      expect(offer(view())).toMatchObject({
        ware: { price: 550, wave: 1, lore: expect.stringContaining('annual review') },
        locked: true,
      });
      expect(offer(view({ cleared: 1 }))).toMatchObject({ locked: false, why: null });
      const act = { kind: 'implant', id: 'glareShutters' } as const;
      breakAfter(0, 550);
      expect(shop.buy(act)).toBe('Released after wave 1');
      breakAfter(1, 550);
      expect(shop.buy(act)).toBeNull();
      expect(shop.credits).toBe(0);
      expect(shop.loadout.fitted.has('glareShutters')).toBe(true);
      const head = new THREE.Group();
      const chest = new THREE.Group();
      const body = {
        a: { bindPositions: [] },
        attachProp: (bone: number, part: THREE.Object3D) => (bone === HumanoidBone.head ? head : chest).add(part),
      } as unknown as Character;
      try {
        dressBody(body, ['glareShutters']);
        const shutters = head.getObjectByName('implant:glareShutters');
        expect(shutters?.children.length).toBeGreaterThan(0);
        expect(shutters?.visible).toBe(true);
      } finally {
        undressBody(body);
      }
      const lab = new Loadout();
      implantCheat(lab, 'glareShutters', 'grant');
      implantCheat(lab, 'glareShutters', 'fit');
      expect(lab.fitted.has('glareShutters')).toBe(true);
    } finally {
      Object.assign(ACTIVE, previous);
    }
  });

  it('sells streak slot 3 after wave 4 and slot 4 after wave 10, in order', () => {
    const sSlot = (v: ShopView, id: number) => implantOffers(v).find(o => o.act.kind === 'slot' && o.act.family === 'streak' && o.act.id === id)!;
    const hSlot = (v: ShopView, id: number) => implantOffers(v).find(o => o.act.kind === 'slot' && o.act.family === 'hardware' && o.act.id === id)!;
    expect(sSlot(view({ cleared: 3, slots: 2 }), 3).why).toBe('Released after wave 4');
    expect(sSlot(view({ cleared: 4, slots: 2 }), 3).why).toBeNull();
    expect(sSlot(view({ cleared: 10, slots: 2 }), 4).why).toBe('Open slot 3 first');
    expect(sSlot(view({ cleared: 10, slots: 3 }), 4).why).toBeNull();
    expect(sSlot(view({ cleared: 10, slots: 3 }), 3).owned).toBe(true);
    expect(hSlot(view({ cleared: 2, hardwareSlots: 1 }), 2).why).toBe('Released after wave 3');
    expect(hSlot(view({ cleared: 3, hardwareSlots: 1 }), 2).why).toBeNull();
  });

  it('buys, fits, and upgrades Streak implants and opens slots through the loadout', () => {
    const loadout = shop.loadout;
    breakAfter(7, 20_000);
    expect(shop.buy({ kind: 'implant', id: 'berserk' })).toBeNull();
    expect([...loadout.fitted]).toEqual(['berserk']);
    expect(shop.credits).toBe(20_000 - IMPLANTS.berserk.price);
    expect(shop.buy({ kind: 'implant', id: 'bloodthirst' })).toBeNull();
    expect([...loadout.fitted]).toEqual(['bloodthirst']);
    expect(shop.credits).toBe(20_000 - IMPLANTS.berserk.price);
    // Slot 2 is already open in v2, so butcher fits right away; a 3rd streak needs slot 3.
    expect(shop.buy({ kind: 'implant', id: 'butcher' })).toBeNull();
    expect(new Set(loadout.fitted)).toEqual(new Set(['bloodthirst', 'butcher']));
    expect(shop.buy({ kind: 'implant', id: 'skyfall' })).toBe('No free slot');
    expect(shop.buy({ kind: 'slot', family: 'streak', id: 3 })).toBeNull();
    expect(loadout.streakSlots).toBe(3);
    expect(shop.buy({ kind: 'implant', id: 'skyfall' })).toBeNull();
    expect(new Set(loadout.fitted)).toEqual(new Set(['bloodthirst', 'butcher', 'skyfall']));
    // Mk II upgrade on owned streak implant.
    expect(shop.buy({ kind: 'upgrade', id: 'bloodthirst' })).toBeNull();
    expect(loadout.tierOf('bloodthirst')).toBe(2);
  });
});

describe('cheat actions', () => {
  it('lifts every wave lock (mod, implant, brain chip, upgrade, slots) with the cheat on, and is off by default', () => {
    const base = view({ cleared: 0, implants: new Set(['bloodthirst']), implantsFitted: new Set(['bloodthirst']) });
    const all = (v: ShopView) => [...modOffers(v), ...implantOffers(v), ...chipOffers(v), ...hardwareOffers(v)];
    expect(shop.wavesUnlocked).toBe(false);
    expect(base.wavesUnlocked).toBeUndefined();
    const before = all(base);
    for (const k of ['mod', 'implant', 'chip', 'upgrade', 'slot', 'chipSlot'] as const) {
      expect(before.some(o => o.act.kind === k && o.locked), k).toBe(true);
    }
    const after = all({ ...base, wavesUnlocked: true });
    expect(after.filter(o => o.locked)).toEqual([]);
    // Prices and the slot order still hold.
    expect(after.find(o => o.act.kind === 'chipSlot' && o.act.id === 4)!.why).toBe('Open slot 3 first');
    expect(modOffers({ ...base, wavesUnlocked: true, credits: 0 }).find(o => o.why === 'Needs its gun') ?? null).not.toBeNull();
    expect(after.every(o => !o.why?.startsWith('Released after wave'))).toBe(true);
    expect(before.some(o => o.why?.startsWith('Released after wave'))).toBe(true);
  });

  it('unlocks every weapon in the shop regardless of wave cleared, resets on a new run, and still charges credits', () => {
    breakAfter(0, 5000);
    expect(shop.buy({ kind: 'weapon', id: 'lance' })).toBe(`Released after wave ${WEAPON_WARES.lance!.wave}`);
    shop.setWavesUnlocked(true);
    expect(shop.weaponOffers().every(o => !o.locked)).toBe(true);
    expect(shop.buy({ kind: 'weapon', id: 'lance' })).toBeNull();
    expect(r.weapons.owned.has('lance')).toBe(true);
    expect(shop.credits).toBe(5000 - WEAPON_WARES.lance!.price);
    // Reset puts wave locks back.
    shop.reset();
    expect(shop.wavesUnlocked).toBe(false);
    expect(shop.weaponOffers().find(o => o.act.id === 'piledriver')!.locked).toBe(true);
  });

  it('adds 1000 credits and unlocks shop weapons through Lab, emitting shop:refresh', async () => {
    const { Lab } = await import('../../lab');
    const ctx = r.ctx as Ctx & { contracts: { shop: CrucibleShop; wallet: CrucibleShop } };
    ctx.contracts = { ...ctx.contracts, shop, wallet: shop } as typeof ctx.contracts;
    const lab = Object.assign(Object.create(Lab.prototype), { ctx }) as InstanceType<typeof Lab>;
    let refreshes = 0;
    ctx.events.on('shop:refresh', () => refreshes++);
    breakAfter(0, 0);
    lab.addCredits(1000);
    expect(shop.credits).toBe(1000);
    expect(refreshes).toBe(1);
    lab.unlockShopWaves();
    expect(shop.wavesUnlocked).toBe(true);
    expect(refreshes).toBe(2);
    expect(shop.weaponOffers().every(o => !o.locked)).toBe(true);
  });
});
