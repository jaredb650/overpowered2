import { describe, expect, it } from 'vitest';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

/** A click that begins and ends between two frames still has a pressed edge. */
function click(r: Range): void {
  r.input.simulate('fire', true);
  r.input.simulate('fire', false);
}

async function ready(id: 'smg' | 'metalstorm' | 'shear') {
  const r = await makeRange();
  r.reset();
  r.weapons.give(id);
  r.weapons.switchTo(id);
  r.run(0.6);
  return r;
}

describe('short trigger pulls', () => {
  for (const id of ['smg', 'metalstorm'] as const) {
    it(`${id} delivers a between-frame click once, on the next frame`, async () => {
      const r = await ready(id);
      const target = r.enemies.add(0, -4);
      click(r);
      r.run(1 / 30, 30);
      expect(target.hits).toHaveLength(1);
      r.run(0.35);
      expect(r.weapons.ammo().mag).toBe(WEAPONS[id].magSize - 1);
    });

    it(`${id} keeps a second tap through cooldown without repeating it`, async () => {
      const r = await ready(id);
      r.tap('fire');
      click(r);
      r.run(1 / 60);
      expect(r.weapons.ammo().mag).toBe(WEAPONS[id].magSize - 1);
      r.run(0.2);
      expect(r.weapons.ammo().mag).toBe(WEAPONS[id].magSize - 2);
    });
  }

  it('a release after held fire leaves no shot queued', async () => {
    const r = await ready('smg');
    r.input.simulate('fire', true);
    r.run(0.5);
    const mag = r.weapons.ammo().mag;
    expect(mag).toBe(WEAPONS.smg.magSize - 7);
    r.input.simulate('fire', false);
    r.run(0.3);
    expect(r.weapons.ammo().mag).toBe(mag);
  });

  it('cancels a buffered tap when a scene takes control of the hands', async () => {
    const r = await ready('smg');
    r.tap('fire');
    click(r);
    r.run(1 / 60);
    r.weapons.meleeHold = { offer: () => false, begin: () => false, locked: () => true };
    r.run(0.5);
    r.weapons.meleeHold = null;
    r.run(0.2);
    expect(r.weapons.ammo().mag).toBe(WEAPONS.smg.magSize - 1);
  });

  it('keeps a tap at the end of a draw, but switching away cancels it', async () => {
    const r = await ready('smg');
    r.weapons.give('judge');
    r.weapons.switchTo('judge');
    r.run(WEAPONS.judge.drawTime - 0.06);
    click(r);
    r.run(1 / 60);
    expect(r.weapons.ammo().mag).toBe(WEAPONS.judge.magSize);
    r.run(0.18);
    expect(r.weapons.ammo().mag).toBe(WEAPONS.judge.magSize - 1);
    click(r);
    r.run(1 / 60);
    r.weapons.switchTo('smg');
    r.run(0.5);
    expect(r.weapons.ammo().mag).toBe(WEAPONS.smg.magSize);
  });

  it('a tap on the Shear still commits exactly its opening pair', async () => {
    const r = await ready('shear');
    click(r);
    r.run(0.4);
    expect(r.weapons.ammo().mag).toBe(WEAPONS.shear.magSize - 2);
  });
});
