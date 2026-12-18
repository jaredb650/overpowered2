import type { CampaignHud } from '../campaign/hud';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe.each([
  '?contract=crucible&starter=gimlet', '?contract=outpost&starter=smg', '?contract=crucible&starter=harrow',
  '?contract=crucible', '?contract=outpost', '?contract=outpost&families=0', '?contract=crucible&slot4=old', '?map=range',
  '?contract=defense', '?contract=campaign', '?contract=foreclosure', '?map=killhouse',
])('runtime start on %s', search => {
  it('equips and resets the issued kit with one item per key plus bare hands', async () => {
    vi.stubGlobal('location', { search });
    const { makeRange } = await import('../weapons/testkit');
    const { ACTIVE } = await import('./select');
    const { survivalLoadout } = await import('./loadouts');
    const { WEAPONS } = await import('../weapons/data');
    const { WEAPON_WARES } = await import('./shop/data');
    const { listedWeapons, issued } = await import('./shop/rules');
    const start = survivalLoadout(ACTIVE.def.id);
    const range = await makeRange();
    expect([...range.weapons.owned]).toEqual([...start, 'fists']);
    expect(range.weapons.current).toBe(start[0]);
    if (start.includes('gimlet')) expect([...range.weapons.fitted]).toEqual(expect.arrayContaining(['gimletAcog', 'gimletCan']));
    expect([...range.weapons.fitted]).toContain('smgLight');
    expect(new Set(start.map(id => WEAPONS[id].slot)).size).toBe(start.length);
    expect(listedWeapons().filter(id => issued(WEAPON_WARES[id]!)).sort()).toEqual([...start].sort());
    range.tap('weapon1');
    range.run(0.4);
    range.tap('weapon1');
    expect(range.weapons.current).toBe(start[0]);
    if (start.includes('gimlet')) expect([...range.weapons.fitted]).toEqual(expect.arrayContaining(['gimletAcog', 'gimletCan']));
    expect([...range.weapons.fitted]).toContain('smgLight');
    // A campaign checkpoint swaps the guns, never the mods.
    range.weapons.setLoadout(['smg', 'shotgun'], 0);
    expect([...range.weapons.fitted]).toContain('smgLight');
    range.weapons.give('quiver');
    range.reset();
    expect([...range.weapons.owned]).toEqual([...start, 'fists']);
    expect(range.weapons.current).toBe(start[0]);
    if (start.includes('gimlet')) expect([...range.weapons.fitted]).toEqual(expect.arrayContaining(['gimletAcog', 'gimletCan']));
    expect([...range.weapons.fitted]).toContain('smgLight');
  });
});

it('keeps the cheat panel Give all weapons action unrestricted', async () => {
  const { Lab } = await import('../lab');
  const { makeRange } = await import('../weapons/testkit');
  const { WEAPON_ORDER } = await import('../weapons/data');
  const { inPlay } = await import('../weapons/families');
  const range = await makeRange();
  const lab = Object.assign(Object.create(Lab.prototype), { ctx: range.ctx }) as InstanceType<typeof Lab>;
  lab.giveAll();
  expect([...range.weapons.owned].sort()).toEqual(WEAPON_ORDER.filter(inPlay).sort());
});

it.each(['harrow', 'custom:harrow,harrowMag', ''])('keeps authored first-run gear despite saved gear and starter=%s', async starter => {
  vi.stubGlobal('location', { search: `?contract=campaign&starter=${starter}` });
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'op2_starter' ? 'harrow' : null });
  const { missionForDeployment } = await import('../campaign/starter');
  const { OUTPOST } = await import('../campaign/missions/outpost');
  expect((await import('./select')).CUSTOM_STARTER).toBeNull();
  expect(missionForDeployment(OUTPOST)).toBe(OUTPOST);
  expect(missionForDeployment(OUTPOST, true).loadout.weapons[0]).toBe('harrow');
});

it('keeps a clear across a replay reload in the same tab when permanent storage is blocked', async () => {
  const tab = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => tab.set(k, v) });
  const { recordMissionWin } = await import('./unlocks');
  recordMissionWin('campaign');
  vi.resetModules();
  vi.stubGlobal('location', { search: '?contract=campaign&starter=custom:harrow' });
  expect((await import('./select')).CUSTOM_STARTER).toBe('custom:harrow');
  expect((await import('./unlocks')).customLoadoutUnlocked('foreclosure')).toBe(false);
});

it('keeps the default replay separate from saved starter mods', async () => {
  vi.stubGlobal('location', { search: '?contract=campaign' });
  vi.stubGlobal('localStorage', { getItem: (key: string) => ({
    op2_mission_wins: '{"campaign":5}', op2_starter: 'gimlet', op2_starter_mods: '{"gimlet":["gimletDot"]}',
  })[key] ?? null });
  const { missionForDeployment } = await import('../campaign/starter');
  const { OUTPOST } = await import('../campaign/missions/outpost');
  expect(missionForDeployment(OUTPOST)).toBe(OUTPOST);
});

it('deploys a custom campaign kit with its exact attachments and cycles shared keys', async () => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => k === 'op2_mission_wins' ? '{"campaign":1}' : null });
  vi.stubGlobal('location', { search: '?contract=campaign&starter=custom:harrow,harrowMag,harrowHolo:flail,flailBox:knife:greatsword' });
  const { makeRange } = await import('../weapons/testkit');
  const { familyOfSlot } = await import('../weapons/families');
  expect(familyOfSlot(5)).toEqual(['fists', 'sword', 'greatsword']);
  const { missionForDeployment } = await import('../campaign/starter');
  const { OUTPOST } = await import('../campaign/missions/outpost');
  const { GameHost } = await import('../campaign/host');
  const range = await makeRange();
  const mission = missionForDeployment(OUTPOST);
  const host = new GameHost(range.ctx, {} as CampaignHud);
  host.deploy(null, mission.loadout);
  expect([...range.weapons.owned]).toEqual(['harrow', 'flail', 'greatsword', 'fists']);
  expect(range.weapons.fitted).toEqual(new Set(['harrowMag', 'harrowHolo', 'flailBox']));
  expect(range.weapons.current).toBe('harrow');
  range.tap('weapon1');
  range.run(0.6);
  expect(range.weapons.current).toBe('flail');
  range.tap('weapon5');
  range.run(0.6);
  expect(range.weapons.current).toBe('fists');
  range.tap('weapon5');
  range.run(0.6);
  expect(range.weapons.current).toBe('greatsword');
});
