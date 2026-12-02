/**
 * Squad chatter 2, stage 6 (docs/proposals/squad-chatter-2.md, part F): new lines first, remembered across sessions, and the
 * once-ever gags. The memory is row ids in storage; it fails safe with nothing stored, a storage that throws, or none at all.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES } from './lines';
import { ChatterMemory, rowsFor, score, type ChatterFacts } from './rules';
import { HEARD_CAP, HeardRows, heardRows, type HeardStorage } from './heard';

class Box implements HeardStorage {
  readonly data = new Map<string, string>();
  writes = 0;
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.writes++;
    this.data.set(k, v);
  }
}

class Broken implements HeardStorage {
  getItem(): string | null {
    throw new Error('SecurityError: storage is blocked');
  }
  setItem(): void {
    throw new Error('QuotaExceededError');
  }
}

const facts = (flags: Record<string, boolean> = {}): ChatterFacts => ({ faction: 'garrison', tier: 'high', role: 'rifle', flags, cond: 'fine' });

/** A concept with many plain rows that tie: 'contact' in the High tier. */
function ties(): number[] {
  const f = facts();
  const rows = rowsFor('contact', 'garrison');
  const best = Math.max(...rows.map(i => score(RULES[i]!, f)));
  return rows.filter(i => score(RULES[i]!, f) === best);
}

describe('new lines first', () => {
  it('prefers a row never heard on this profile over one heard in an earlier session, among rows that tie', () => {
    const tied = ties();
    expect(tied.length).toBeGreaterThanOrEqual(4);
    // An earlier session heard all but one of them.
    const box = new Box();
    const fresh = tied[tied.length - 1]!;
    box.setItem('op2.chatter.heard.v1', tied.filter(i => i !== fresh).map(i => RULES[i]!.id).join('\n'));
    const heard = new HeardRows(box);
    expect(heard.size).toBe(tied.length - 1);
    const m = new ChatterMemory(heard);
    expect(m.pick('contact', facts(), 0, () => 0.5)).toBe(fresh);
  });

  it('once all are heard, falls back to the old order: not said this run, then the longest ago', () => {
    const tied = ties();
    const box = new Box();
    box.setItem('op2.chatter.heard.v1', tied.map(i => RULES[i]!.id).join('\n'));
    const m = new ChatterMemory(new HeardRows(box));
    const said = new Set<number>();
    let t = 0;
    for (let k = 0; k < tied.length; k++) {
      const row = m.pick('contact', facts(), (t += 1000), () => 0.5);
      expect(said.has(row)).toBe(false);
      said.add(row);
    }
    expect(said.size).toBe(tied.length);
  });

  it('never overrides specificity, a cooldown or the speaker\'s condition', () => {
    const box = new Box();
    // Every row of the concept heard but the plain ones: the specific row still wins when its facts hold.
    const rows = rowsFor('contact', 'garrison');
    const specific = rows.filter(i => Object.keys(RULES[i]!.criteria).length > 0 && RULES[i]!.morale_tier.includes('high') && !RULES[i]!.personality);
    expect(specific.length).toBeGreaterThan(0);
    const row = specific[0]!;
    box.setItem('op2.chatter.heard.v1', RULES[row]!.id);
    const m = new ChatterMemory(new HeardRows(box));
    const picked = m.pick('contact', facts({ ...RULES[row]!.criteria }), 0, () => 0.5);
    expect(Object.keys(RULES[picked]!.criteria).length).toBeGreaterThanOrEqual(Object.keys(RULES[row]!.criteria).length);
    // A row on its cooldown stays shut, heard or not.
    const again = m.pick('contact', facts({ ...RULES[picked]!.criteria }), 0.1, () => 0.5);
    expect(again).not.toBe(picked);
  });

  it('remembers what was heard, writes no more than every few seconds, and reads it back next session', () => {
    const box = new Box();
    const a = new HeardRows(box);
    a.hear(3);
    a.hear(4);
    a.flush(0);
    a.hear(5);
    a.flush(1);
    expect(box.writes).toBe(1);
    a.flush(10);
    expect(box.writes).toBe(2);
    const b = new HeardRows(box);
    expect(b.size).toBe(3);
    expect(b.ever[4]).toBe(1);
    // Hearing a row twice stores it once; a bad index is ignored.
    b.hear(4);
    b.hear(-1);
    b.hear(1e9);
    expect(b.size).toBe(3);
  });

  it('stores only row ids, keeps at most the cap, and drops ids the table no longer has', () => {
    const box = new Box();
    box.setItem('op2.chatter.heard.v1', ['not.a.row', RULES[0]!.id, '', RULES[0]!.id, RULES[1]!.id].join('\n'));
    const h = new HeardRows(box);
    expect(h.size).toBe(2);
    for (let i = 0; i < RULES.length; i++) h.hear(i);
    h.flush(0, true);
    const stored = box.getItem('op2.chatter.heard.v1')!.split('\n');
    expect(stored.length).toBe(Math.min(RULES.length, HEARD_CAP));
    for (const id of stored) expect(id).toMatch(/^ch\.\w+\./);
  });

  it('fails safe: a storage that throws, none at all, or nothing stored', () => {
    const broken = new HeardRows(new Broken());
    broken.hear(2);
    expect(() => broken.flush(0, true)).not.toThrow();
    expect(broken.ever[2]).toBe(1);
    const none = new HeardRows(null);
    none.hear(2);
    expect(() => none.flush(0, true)).not.toThrow();
    // In the tests there is no localStorage: no shared memory, and the picker is as it was.
    expect(heardRows()).toBeNull();
    const plain = new ChatterMemory();
    expect(plain.pick('contact', facts(), 0, () => 0.5)).toBeGreaterThanOrEqual(0);
  });
});

describe('once a match, once ever', () => {
  it('gives `once` a meaning: "match" rows once a run, "ever" rows once a profile, and only a short list of them', () => {
    for (const r of RULES) if (r.once !== undefined) expect(['match', 'ever']).toContain(r.once);
    const ever = RULES.filter(r => r.once === 'ever');
    expect(ever.length).toBeGreaterThanOrEqual(5);
    expect(ever.length).toBeLessThanOrEqual(12);
    // Never the only row a moment has: the pool goes on without it.
    for (const r of ever) {
      const siblings = rowsFor(r.concept, 'garrison').filter(i => RULES[i] !== r && RULES[i]!.once !== 'ever' && JSON.stringify(RULES[i]!.criteria) === JSON.stringify(r.criteria));
      expect(siblings.length, r.id).toBeGreaterThan(0);
    }
  });

  it('an "ever" row is said once on a profile, then never again, even in a new match; without storage, once a match', () => {
    const row = RULES.findIndex(r => r.once === 'ever' && r.personality === null);
    expect(row).toBeGreaterThanOrEqual(0);
    const r = RULES[row]!;
    const f = facts({ ...r.criteria });
    f.tier = r.morale_tier[0]!;
    const box = new Box();
    const heard = new HeardRows(box);
    const m = new ChatterMemory(heard);
    // Never heard: it is first in line among its ties.
    expect(m.pick(r.concept, f, 0, () => 0.5)).toBe(row);
    heard.hear(row);
    heard.flush(0, true);
    // A new match on the same profile: never again.
    const next = new ChatterMemory(new HeardRows(box));
    for (let k = 0; k < 20; k++) expect(next.pick(r.concept, f, 1000 * (k + 1), () => 0.5)).not.toBe(row);
    // No storage: once this match only.
    const alone = new ChatterMemory();
    const first = [alone.pick(r.concept, f, 0, () => 0)];
    for (let k = 1; k < 20; k++) first.push(alone.pick(r.concept, f, 1000 * k, () => 0));
    expect(first.filter(x => x === row).length).toBeLessThanOrEqual(1);
  });
});

describe('the chatter setting', () => {
  it('a row is heard where it is presented: the HUD marks it only when it was shown or played (a line nobody can read or hear is not heard)', () => {
    // Comms no longer marks a row on its way out (review of stages 5 and 6, finding 7); review56.test.ts plays the helpers out.
    const comms = readFileSync('src/enemies/outpost/comms.ts', 'utf8');
    expect(comms).not.toMatch(/\.hear\(/);
    const hud = readFileSync('src/ui/Hud.ts', 'utf8');
    expect(hud).toContain('if (fresh && chatter !== CHATTER_OFF)');
    expect(hud).toContain('if (!isAlly && (shown || played)) presented(e.row);');
  });
});
