import { describe, expect, it, vi } from 'vitest';
import { makeRange } from '../../weapons/testkit';
import { PvpBridge } from '../bridge';
import { defaultPvpLoadout, loadoutWeapons } from '../loadout';

async function swap() {
  const { ctx, weapons } = await makeRange();
  const worn = defaultPvpLoadout();
  weapons.setLoadout(loadoutWeapons(worn));
  const bridge: PvpBridge = Object.assign(Object.create(PvpBridge.prototype), {
    ctx, session: { worn, carried: new Set(['quiver']) },
  });
  const engine = bridge['makeEngine']();
  engine.grantWeapon('quiver', 4);
  engine.grantWeapon('rocket', 3);
  return { engine, weapons, worn };
}

describe('PvP power weapon swaps', () => {
  it('parts the held pickup once, draws the rifle and prevents reselecting the dropped gun', async () => {
    const { engine, weapons, worn } = await swap();
    expect(weapons.current).toBe('rocket');
    const part = vi.spyOn(weapons, 'part');
    engine.revokeWeapon('rocket');
    engine.revokeWeapon('rocket');
    expect(part).toHaveBeenCalledTimes(1);
    expect(weapons.owned.has('rocket')).toBe(false);
    weapons.switchTo('rocket');
    expect(weapons.current).toBe(worn.rifle);
    engine.grantWeapon('rocket', 2);
    expect(weapons.current).toBe('rocket');
    const { mag, reserve } = weapons.ammo('rocket');
    expect(mag + reserve).toBe(2);
  });

  it('removes a stowed pickup without disturbing the other hand, starters or hidden guns', async () => {
    const { engine, weapons, worn } = await swap();
    weapons.give('furrow');
    weapons.switchTo('quiver');
    const kept = [...loadoutWeapons(worn), 'furrow', 'quiver'] as const;
    const ammo = kept.map(id => ({ ...weapons.ammo(id) }));
    for (const id of kept) engine.revokeWeapon(id);
    engine.revokeWeapon('rocket');
    expect(weapons.owned).toEqual(new Set(kept));
    expect(weapons.current).toBe('quiver');
    expect(kept.map(id => weapons.ammo(id))).toEqual(ammo);
  });
});
