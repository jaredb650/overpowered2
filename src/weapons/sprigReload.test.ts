/**
 * The SPRIG's recorded reload (the owner's, 2026-12-04): which sounds a reload plays, in what order and when, on the bare gun,
 * akimbo and behind the riot shield. Each lands its own moment on the clip's (docs/proposals/sprig.md, section 2.6).
 */
import { describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { lookup } from '../audio/catalog';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

const EMPTY = ['sprig_mag_out', 'sprig_mag_in', 'sprig_mag_insert', 'sprig_slide_rack'];
const TACTICAL = ['sprig_mag_out', 'sprig_mag_in', 'sprig_mag_insert'];
/** Where each recording's own moment is, seconds into its file (measured on the shipped files at 48 kHz). */
const IN_FILE = { release: 0.015, meets: 0.020, seat: 0.157, pull: 0.084, slam: 0.154 } as const;

function reload(r: Range, empty: boolean): { id: string; at: number }[] {
  r.weapons.ammo('sprig').mag = empty ? 0 : 3;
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
  r.weapons.give('sprig');
  for (const id of mods) {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, true);
  }
  r.weapons.switchTo('sprig');
  r.run(0.5);
  return r;
}

describe('SPRIG reload foley', () => {
  it('has the owner\'s recordings in the catalog, no borrowed reload sound and the owner\'s shots', () => {
    for (const id of [...EMPTY, 'sprig_shot', 'sprig_shot_auto', 'sprig_suppressed_shot']) {
      const def = lookup(id);
      expect(def, id).toBeDefined();
      expect(def!.kind, id).toBe('sample');
      expect(def!.file, id).toBe(`guns/${id}.mp3`);
    }
    const all = [...WEAPONS.sprig.reloadFoley, ...WEAPONS.sprig.tacticalReload!.foley].map(([, id]) => id);
    expect(all.every(id => id.startsWith('sprig_'))).toBe(true);
    expect(WEAPONS.sprig.sounds[0]!.id).toBe('sprig_shot');
  });

  it('from empty: release, the mag meeting the well, the seat, the rack\'s pull and slam, on the clip\'s moments', async () => {
    const r = await drawn();
    const heard = reload(r, true);
    expect([...heard.map(h => h.id)]).toEqual(EMPTY);
    const T = WEAPONS.sprig.reloadTime;
    const at = Object.fromEntries(heard.map(h => [h.id, h.at / T]));
    // The harness hears the first sound a frame or so late; every cue is checked from the release click, which lands on 0.03.
    expect(at.sprig_mag_out! + IN_FILE.release / T).toBeCloseTo(0.03, 1);
    const from = (id: string, inFile: number, want: number) =>
      expect(Math.abs(at[id]! + inFile / T - (at.sprig_mag_out! + IN_FILE.release / T) - (want - 0.03)), id).toBeLessThan(0.006);
    from('sprig_mag_insert', IN_FILE.meets, 0.40);
    from('sprig_mag_in', IN_FILE.seat, 0.50);
    from('sprig_slide_rack', IN_FILE.pull, 0.74);
    from('sprig_slide_rack', IN_FILE.slam, 0.80);
  });

  it('a tactical reload: release 0.035, meets the well 0.50, seats 0.63, no rack', async () => {
    const r = await drawn();
    const heard = reload(r, false);
    expect(heard.map(h => h.id)).toEqual(TACTICAL);
    const T = WEAPONS.sprig.reloadTime * WEAPONS.sprig.tacticalReload!.scale;
    const at = Object.fromEntries(heard.map(h => [h.id, h.at / T]));
    expect(at.sprig_mag_out! + IN_FILE.release / T).toBeCloseTo(0.035, 1);
    const from = (id: string, inFile: number, want: number) =>
      expect(Math.abs(at[id]! + inFile / T - (at.sprig_mag_out! + IN_FILE.release / T) - (want - 0.035)), id).toBeLessThan(0.008);
    from('sprig_mag_insert', IN_FILE.meets, 0.50);
    from('sprig_mag_in', IN_FILE.seat, 0.63);
  });

  it('plays the same sounds akimbo and behind the riot shield', async () => {
    for (const mod of ['sprigAkimbo', 'sprigShield'] as ModId[]) {
      const r = await drawn([mod]);
      expect(reload(r, true).map(h => h.id), mod).toEqual(EMPTY);
      expect(reload(r, false).map(h => h.id), mod).toEqual(TACTICAL);
    }
  });
});
