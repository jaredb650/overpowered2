/**
 * The Tacker's recorded magazine sounds (owner, 2026-12-04): which sounds a reload plays, in what order and when, on the bare
 * gun, akimbo and behind the riot shield. The charging handle stays `gimlet_rack_bolt`.
 */
import { describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { lookup } from '../audio/catalog';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

const MAG = ['tacker_mag_out', 'tacker_mag_insert', 'tacker_mag_in'];
const EMPTY = [...MAG, 'gimlet_rack_bolt'];
const TACTICAL = MAG;

/** Reloads the drawn Tacker and returns each sound with the seconds since R was pressed. */
function reload(r: Range, empty: boolean): { id: string; at: number }[] {
  r.weapons.ammo('tacker').mag = empty ? 0 : 3;
  r.record.sounds.length = 0;
  const heard: { id: string; at: number }[] = [];
  const dt = 1 / 240;
  r.tap('reload');
  let t = 2 / 60;
  for (const id of r.record.sounds) heard.push({ id, at: t });
  for (let i = 0; i < 4 / dt && r.weapons.reloading; i++) {
    const before = r.record.sounds.length;
    r.run(dt, 240);
    t += dt;
    for (const id of r.record.sounds.slice(before)) heard.push({ id, at: t });
  }
  return heard;
}

async function drawn(mods: ModId[] = []): Promise<Range> {
  const r = await makeRange();
  r.reset();
  r.weapons.give('tacker');
  for (const id of mods) {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, true);
  }
  r.weapons.switchTo('tacker');
  r.run(0.5);
  return r;
}

describe('Tacker reload foley', () => {
  it('has every recorded magazine sound in the catalog and no shared synth reload sound', () => {
    for (const id of MAG) {
      const def = lookup(id);
      expect(def, id).toBeDefined();
      expect(def!.kind, id).toBe('sample');
      expect(def!.file, id).toBe(`guns/${id}.mp3`);
    }
    expect(WEAPONS.tacker.reloadFoley.some(([, id]) => id.startsWith('reload_'))).toBe(false);
  });

  it('plays out, slide-in and seat clunk, then the charging handle, from empty, on the clip\'s moments', async () => {
    const r = await drawn();
    const heard = reload(r, true);
    expect(heard.map(h => h.id)).toEqual(EMPTY);
    // viewmodels/models/tacker.ts (1.0 s): the mag starts down at 0.05, enters the grip at 0.34 and seats at 0.48. The slide-in's
    // first knock is 52 ms into its file, the clunk 5 ms into its own.
    const T = WEAPONS.tacker.reloadTime;
    const at = Object.fromEntries(heard.map(h => [h.id, h.at / T]));
    expect(at.tacker_mag_out).toBeCloseTo(0.05, 1);
    expect(at.tacker_mag_insert! + 0.052 / T).toBeCloseTo(0.34, 1);
    expect(at.tacker_mag_in! + 0.005 / T).toBeCloseTo(0.48, 1);
    expect(at.gimlet_rack_bolt).toBeCloseTo(0.76, 1);
  });

  it('skips the charging handle on a tactical reload', async () => {
    const r = await drawn();
    expect(reload(r, false).map(h => h.id)).toEqual(TACTICAL);
  });

  it('plays the same sounds akimbo and behind the riot shield', async () => {
    for (const mod of ['tackerAkimbo', 'tackerShield'] as ModId[]) {
      const r = await drawn([mod]);
      expect(reload(r, true).map(h => h.id), mod).toEqual(EMPTY);
      expect(reload(r, false).map(h => h.id), mod).toEqual(TACTICAL);
    }
  });
});
