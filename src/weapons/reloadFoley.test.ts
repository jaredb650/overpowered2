import { expect, it } from 'vitest';
import { lookup } from '../audio/catalog';
import { makeRange } from './testkit';

it.each([
  ['quiver', false, ['release', 'guide', 'seat_1', 'guide', 'seat_2', 'guide', 'seat_3', 'guide', 'seat_4', 'latch']],
  ['rocket', false, ['open', 'slide', 'lock']],
  ['rocket', true, ['open', 'slide', 'slide', 'lock']],
  ['autocannon', false, ['out', 'seat', 'rack']],
  ['judge', false, ['open', 'brass', 'load', 'shut', 'cock']],
  ['kiln', false, ['vent', 'tank', 'valve']],
] as const)('%s reload plays its own samples in order (twin rack %s)', async (weapon, twin, actions) => {
  const r = await makeRange();
  r.reset();
  r.weapons.give(weapon);
  if (twin) {
    r.weapons.grantMod('rocketTwin');
    r.weapons.fitMod('rocketTwin', true);
  }
  r.weapons.switchTo(weapon);
  r.run(0.5);
  r.weapons.ammo(weapon).mag = 0;
  r.record.sounds.length = 0;
  r.tap('reload');
  r.run(weapon === 'quiver' ? 3 : 2.5);
  const expected = actions.map(action => `${weapon}_${action}`);
  expect(r.record.sounds).toEqual(expected);
  for (const id of expected) expect(lookup(id)).toMatchObject({ kind: 'sample', file: `guns/${id}.mp3` });
});

it.each([0, 8])('Piledriver reload with %i rounds plays only the recorded contacts', async mag => {
  const r = await makeRange();
  r.reset();
  r.weapons.give('piledriver');
  r.weapons.switchTo('piledriver');
  r.run(0.6);
  r.weapons.ammo('piledriver').mag = mag;
  r.record.sounds.length = 0;
  r.tap('reload');
  r.run(2.92);
  expect(r.weapons.reloading).toBe(true);
  r.run(0.12);
  expect(r.weapons.reloading).toBe(false);
  expect(r.record.sounds).toEqual([
    'piledriver_cover_open', ...(mag ? ['piledriver_belt_out'] : []),
    'piledriver_box_out', 'piledriver_box_lift', 'piledriver_box_in', 'piledriver_belt_in',
    'piledriver_cover_close', 'piledriver_charge_back', 'piledriver_charge_forward',
  ]);
  for (const id of r.record.sounds) expect(lookup(id)).toMatchObject({ kind: 'sample', file: `guns/${id}.mp3` });
});
