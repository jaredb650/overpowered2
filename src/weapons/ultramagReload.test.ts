/**
 * The Ultramag's recorded reload foley (owner, 2026-12-01): which sounds a reload plays, in what order and when, on the bare
 * gun, akimbo and behind the riot shield.
 */
import { describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { lookup } from '../audio/catalog';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

const EMPTY = ['ultramag_mag_release', 'ultramag_mag_out', 'ultramag_mag_insert', 'ultramag_mag_in', 'ultramag_slide_drop'];
const TACTICAL = EMPTY.slice(0, 4);

/** Reloads the drawn Ultramag and returns each sound with the seconds since R was pressed. */
function reload(r: Range, empty: boolean): { id: string; at: number }[] {
  if (empty) r.weapons.ammo('ultramag').mag = 0;
  else r.weapons.ammo('ultramag').mag = 3;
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
  r.weapons.give('ultramag');
  for (const id of mods) {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, true);
  }
  r.weapons.switchTo('ultramag');
  r.run(0.5);
  return r;
}

describe('Ultramag reload foley', () => {
  it('has every recorded sound in the catalog, on the foley mix', () => {
    for (const id of EMPTY) {
      const def = lookup(id);
      expect(def, id).toBeDefined();
      expect(def!.kind, id).toBe('sample');
      expect(def!.file, id).toBe(`guns/${id}.mp3`);
    }
  });

  it('plays release, out, insert and click-in, then the slide drop, from empty; no generic reload sound', async () => {
    const r = await drawn();
    const heard = reload(r, true);
    expect(heard.map(h => h.id)).toEqual(EMPTY);
    // At the clip's moments (viewmodels/models/ultramag.ts, 1.3 s): the mag starts down at 0.05, seats at 0.505, the slide runs
    // home from 0.80. The click-in's loud part is 50 to 90 ms into its file; the slide drop's click is at its start.
    const at = Object.fromEntries(heard.map(h => [h.id, h.at / WEAPONS.ultramag.reloadTime]));
    expect(at.ultramag_mag_out).toBeCloseTo(0.05, 1);
    expect(at.ultramag_mag_in! + 0.07 / WEAPONS.ultramag.reloadTime).toBeCloseTo(0.505, 1);
    expect(at.ultramag_slide_drop).toBeCloseTo(0.8, 1);
  });

  it('keeps the slide closed on a tactical reload: no slide drop', async () => {
    const r = await drawn();
    expect(reload(r, false).map(h => h.id)).toEqual(TACTICAL);
  });

  it('plays the same sounds akimbo and behind the riot shield', async () => {
    for (const mod of ['ultramagAkimbo', 'ultramagShield'] as ModId[]) {
      const r = await drawn([mod]);
      expect(reload(r, true).map(h => h.id), mod).toEqual(EMPTY);
      expect(reload(r, false).map(h => h.id), mod).toEqual(TACTICAL);
    }
  });
});
