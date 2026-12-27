import { describe, expect, it } from 'vitest';
import { Fencer, type Orders, type Sense } from './brain';
import { actOf, ACTS, BLOWS, BODY, DUEL_EVERY, DUEL_FROM, duelAt, DUELISTS, EYE, GUARD, LEAD, SHEETS, type ActName, type DuelistId, type Strike } from './numbers';
import { CLIPS } from './clips';
import { BladeGuard } from '../../../../../weapons/melee/bladeGuard';

/** The same numbers every time, spread evenly. */
function rolls(seed = 1): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

interface Heard { played: string[]; strikes: Strike[]; launched: string[]; tells: boolean[]; opened: boolean[]; kindled: number; dashes: number; leaps: number }
function fencer(id: DuelistId, seed = 1, onStrike?: (f: Fencer, s: Strike) => void): { f: Fencer; heard: Heard } {
  const heard: Heard = { played: [], strikes: [], launched: [], tells: [], opened: [], kindled: 0, dashes: 0, leaps: 0 };
  const orders: Orders = {
    play: c => { heard.played.push(c); }, gesture: c => { heard.played.push(c); },
    strike: s => { heard.strikes.push(s); onStrike?.(f, s); }, launch: w => { heard.launched.push(w); }, tell: c => { heard.tells.push(c); },
    dash: () => { heard.dashes++; }, leap: () => { heard.leaps++; }, said: () => {}, opened: y => { heard.opened.push(y); }, kindled: () => { heard.kindled++; },
  };
  const f: Fencer = new Fencer(id, orders, rolls(seed));
  return { f, heard };
}
const near = (o: Partial<Sense> = {}): Sense => ({ dist: 2.6, rise: 0, ahead: 1, sees: true, open: true, guarding: false, gun: false, aimed: 0, alive: true, wait: false, ...o });
const run = (f: Fencer, seconds: number, s: Sense, dt = 1 / 60): void => { for (let t = 0; t < seconds; t += dt) f.step(dt, s); };

describe('the tables', () => {
  it('every act has its clip, and is over before the clip is', () => {
    for (const id of DUELISTS) {
      for (const name of Object.keys(ACTS[id]) as ActName[]) {
        const clip = CLIPS[BODY[id]][name];
        expect(clip, `${id} ${name}`).toBeTruthy();
        const length = clip!.keys[clip!.keys.length - 1]!.t, a = actOf(id, name);
        if (!clip!.loop) expect(a.free, `${id} ${name}`).toBeLessThanOrEqual(length + 1e-6);
        for (const s of a.strikes) expect(s.at, `${id} ${name}`).toBeLessThan(a.link ?? a.free);
        // Whatever he does, the player has time to see it: nothing lands sooner than the warning needs.
        for (const s of a.strikes) expect(s.at, `${id} ${name}`).toBeGreaterThanOrEqual(LEAD);
      }
    }
  });

  it('the samurai is quicker, hits softer and wears less; the knight is the heavy', () => {
    const { retainer: r, incumbent: k } = SHEETS;
    expect(r.pace.run).toBeGreaterThan(k.pace.run * 1.5);
    expect(k.health).toBeGreaterThan(r.health * 2);
    expect(BLOWS.duel_incumbent_sweep.damage).toBeGreaterThan(BLOWS.duel_retainer_cut.damage * 2);
    expect(BLOWS.duel_incumbent_over.damage).toBeGreaterThan(BLOWS.duel_retainer_over.damage);
    expect(k.composure.most).toBeGreaterThan(r.composure.most);
  });

  it('comes on rounds of his own: 15, 21, then both every sixth', () => {
    expect(duelAt(DUEL_FROM)).toEqual(['retainer']);
    expect(duelAt(DUEL_FROM + DUEL_EVERY)).toEqual(['incumbent']);
    for (const n of [27, 33, 39, 63]) expect(duelAt(n)).toEqual(['retainer', 'incumbent']);
    for (const n of [11, 14, 16, 18, 20, 22, 24, 29, 30]) expect(duelAt(n)).toBeNull();
  });
});

describe('parrying him', () => {
  it('staggers him every time, and six to nine alone put the samurai on his knees, fewer with cuts between; the knight takes more', () => {
    const count = (id: DuelistId): number => {
      let parries = 0;
      const { f, heard } = fencer(id, 3, (me, s) => { parries++; me.met('parry', BLOWS[s.blow]); });
      f.state = 'stalk';
      for (let t = 0; t < 60 && !heard.opened.length; t += 1 / 60) {
        // Two quick cuts into every opening.
        if ((f.state as string) === 'reel' && (Math.abs(f.t - 0.3) < 0.009 || Math.abs(f.t - 0.6) < 0.009)) f.swung('light', 1);
        f.step(1 / 60, near());
      }
      expect(heard.opened[0]).toBe(true);
      expect(f.kneeling).toBe(true);
      return parries;
    };
    const r = count('retainer'), k = count('incumbent');
    expect(r).toBeGreaterThanOrEqual(5);
    expect(r).toBeLessThanOrEqual(9);
    expect(k).toBeGreaterThanOrEqual(r);
    expect(k).toBeLessThanOrEqual(11);
  });

  it('leaves him open long enough to be seen, reached and cut', () => {
    for (const id of DUELISTS) {
      const { f, heard } = fencer(id);
      f.state = 'stalk';
      f.met('parry', BLOWS.duel_retainer_cut);
      expect(heard.played.at(-1)).toBe('reel');
      let open = 0;
      for (; f.open && open < 5; open += 1 / 60) f.step(1 / 60, near());
      expect(open, id).toBeGreaterThan(1.4);
      const clip = CLIPS[BODY[id]].reel!;
      expect(clip.keys.at(-1)!.t, id).toBeGreaterThanOrEqual(SHEETS[id].reel);
    }
  });

  it('breaks him outright when he is nearly dead', () => {
    const { f } = fencer('incumbent');
    f.state = 'stalk';
    f.hurt(SHEETS.incumbent.health * 0.2);
    f.met('parry', BLOWS.duel_incumbent_pommel);
    expect(f.kneeling).toBe(true);
  });

  it('a kneeling man gets up again if nobody finishes him, with his nerve back', () => {
    const { f, heard } = fencer('retainer');
    f.state = 'stalk';
    f.unsettle(1000);
    expect(f.kneeling).toBe(true);
    run(f, SHEETS.retainer.broken + 0.1, near());
    expect(f.kneeling).toBe(false);
    expect(heard.opened).toEqual([true, false]);
    expect(f.composure).toBe(0);
  });
});

describe('swinging at him', () => {
  it('meets every light swing from the front while he is on guard, and turns more of them the more you mash', () => {
    let block = 0, first = 0, later = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { f } = fencer('retainer', seed);
      f.state = 'stalk';
      let turned = -1;
      for (let i = 0; i < 6 && turned < 0; i++) {
        const m = f.swung('light', 1);
        expect(m).not.toBeNull();
        if (m === 'parry') turned = i;
        else block++;
        f.state = 'stalk';
        f.act = null;
      }
      if (turned === 0) first++;
      if (turned >= 0 && turned < 4) later++;
    }
    expect(block).toBeGreaterThan(0);
    expect(first).toBeGreaterThan(20);
    expect(first).toBeLessThan(80);
    expect(later).toBeGreaterThan(150);
  });

  it('lets a cut in from behind, while he is committed to his own, and while he reels', () => {
    const { f } = fencer('retainer');
    f.state = 'stalk';
    expect(f.swung('light', -0.8)).toBeNull();
    f.met('parry', BLOWS.duel_retainer_cut);
    expect(f.open).toBe(true);
    expect(f.swung('light', 1)).toBeNull();
    const { f: g } = fencer('retainer', 5);
    g.state = 'stalk';
    run(g, 6, near());
    for (let i = 0; i < 400 && !((g.state as string) === 'act' && (g.data?.strikes.length ?? 0) > 0); i++) g.step(1 / 60, near());
    expect(g.swung('light', 1)).toBeNull();
  });

  it('holds a heavy but never flicks it aside, and it costs him', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { f } = fencer('retainer', seed);
      f.state = 'stalk';
      expect(f.swung('heavy', 1, true)).toBe('block');
      expect(f.composure).toBeGreaterThan(SHEETS.retainer.composure.block * 3);
    }
  });

  it('is rocked by a boot, once in a while', () => {
    const { f } = fencer('retainer');
    f.state = 'stalk';
    expect(f.swung('kick', 1)).toBeNull();
    expect(f.state).toBe('reel');
    f.state = 'stalk';
    expect(f.swung('kick', 1)).toBe('block');
  });

  it('answers a turned blade at once', () => {
    const { f, heard } = fencer('retainer');
    f.state = 'stalk';
    f.riposte();
    run(f, LEAD + 0.03, near());
    expect(heard.tells).toEqual([false]);
    expect(heard.strikes.map(s => s.blow)).toEqual(['duel_retainer_cut']);
  });
});

describe('shooting him', () => {
  /** Share of a steady stream of fire that he cuts, once he has warmed up. */
  const share = (damage: number, perSecond: number, o: { pellet?: boolean; ahead?: number } = {}): number => {
    const { f } = fencer('retainer', 9);
    f.state = 'stalk';
    let cut = 0, fired = 0, due = 0;
    for (let t = 0; t < 20; t += 1 / 60) {
      f.composure = 0;
      f.state = 'stalk';
      f.act = null;
      f.gesturing = 0;
      f.step(1 / 60, near({ dist: 12, gun: true, wait: true }));
      f.state = 'stalk';
      for (due += perSecond / 60; due >= 1; due--) { fired++; if (f.shot(damage, o.ahead ?? 1, { pellet: o.pellet })) cut++; }
    }
    return cut / fired;
  };

  it('some get cut and some always get through', () => {
    for (const [damage, rate] of [[22, 14], [40, 9], [90, 2]] as const) {
      const s = share(damage, rate);
      expect(s, `${damage} at ${rate}`).toBeGreaterThan(0.35);
      expect(s, `${damage} at ${rate}`).toBeLessThan(0.97);
    }
    // The faster it comes, the less of it he can follow.
    expect(share(22, 25)).toBeLessThan(share(22, 8));
  });

  it('never from behind, never while he reels, and never the knight', () => {
    expect(share(22, 14, { ahead: -0.5 })).toBe(0);
    const { f } = fencer('retainer');
    f.state = 'stalk';
    f.met('parry', BLOWS.duel_retainer_cut);
    for (let i = 0; i < 50; i++) expect(f.shot(20, 1)).toBe(false);
    const { f: k } = fencer('incumbent');
    k.state = 'stalk';
    for (let i = 0; i < 50; i++) expect(k.shot(20, 1)).toBe(false);
  });

  it('a shell too big to part walks him back, and the next goes through', () => {
    const { f } = fencer('retainer');
    f.state = 'stalk';
    expect(f.shot(EYE.big, 1)).toBe(true);
    expect(f.state).toBe('reel');
    f.state = 'stalk';
    expect(f.shot(EYE.big, 1)).toBe(false);
  });
});

describe('blowing him up', () => {
  it('both turn a rocket from in front, not two at once, not from behind', () => {
    for (const id of DUELISTS) {
      const { f } = fencer(id);
      f.state = 'stalk';
      expect(f.turns(-0.9)).toBeNull();
      expect(f.turns(1)).not.toBeNull();
      expect(f.turns(1)).toBeNull();
      run(f, 1.3, near({ dist: 20, wait: true }));
      f.state = 'stalk';
      f.act = null;
      expect(f.turns(1)).not.toBeNull();
    }
  });

  it('a blast beside him shakes him, and enough of them bring him down', () => {
    for (const id of DUELISTS) {
      const { f } = fencer(id);
      f.state = 'stalk';
      let n = 0;
      while (!f.kneeling && n < 30) { f.blast(60); n++; f.state = f.kneeling ? 'broken' : 'stalk'; }
      expect(n, id).toBeGreaterThanOrEqual(3);
      expect(n, id).toBeLessThanOrEqual(8);
    }
  });
});

describe('what he does', () => {
  it('waits his turn while the other one is busy', () => {
    const { f, heard } = fencer('incumbent', 4);
    f.state = 'stalk';
    run(f, 8, near({ wait: true }));
    expect(heard.strikes).toHaveLength(0);
    run(f, 4, near());
    expect(heard.strikes.length).toBeGreaterThan(0);
  });

  it('closes on a gunner: the samurai draws or leaps across the gap, the knight charges or splits the floor', () => {
    const { f: r, heard: hr } = fencer('retainer', 7);
    r.state = 'stalk';
    run(r, 15, near({ dist: 8.5, gun: true }));
    expect(hr.dashes + hr.leaps).toBeGreaterThan(1);
    const { f: k, heard: hk } = fencer('incumbent', 7);
    k.state = 'stalk';
    run(k, 15, near({ dist: 9, gun: true }));
    expect(hk.played.filter(c => c === 'charge').length + hk.launched.length).toBeGreaterThan(1);
  });

  it('the warning comes the same time before every blow, so it is learnt once', () => {
    for (const id of DUELISTS) {
      const { f, heard } = fencer(id, 23);
      f.state = 'stalk';
      f.second = true;
      const leads: number[] = [];
      let toldAt = 0;
      for (let t = 0; t < 90; t += 1 / 120) {
        const n = heard.strikes.length, told = heard.tells.length;
        f.step(1 / 120, near());
        if (heard.tells.length > told) toldAt = t;
        if (heard.strikes.length > n) leads.push(t - toldAt);
      }
      expect(leads.length, id).toBeGreaterThan(20);
      for (const l of leads) expect(Math.abs(l - LEAD), id).toBeLessThan(0.02);
    }
  });

  it('and before the dash out of the sheath, however long he waits over it', () => {
    let seen = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { f, heard } = fencer('retainer', seed);
      f.state = 'stalk';
      let told = 0, dashed = 0;
      const drawing = (): boolean => f.state === 'draw';
      for (let t = 0; t < 12 && !dashed; t += 1 / 120) {
        const n = heard.tells.length;
        f.step(1 / 120, near({ dist: 9, gun: true }));
        if (drawing() && heard.tells.length > n) told = t;
        if (heard.dashes) dashed = t;
      }
      if (!dashed) continue;
      seen++;
      expect(dashed - told).toBeGreaterThan(LEAD - 0.1);
      expect(dashed - told).toBeLessThan(LEAD);
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('shows red before every blow a guard will not hold', () => {
    for (const id of DUELISTS) {
      const { f, heard } = fencer(id, 11);
      f.state = 'stalk';
      f.second = true;
      let told = 0;
      for (let t = 0; t < 60; t += 1 / 60) {
        const n = heard.strikes.length;
        f.step(1 / 60, near());
        if (heard.strikes.length > n) {
          const blow = BLOWS[heard.strikes[n]!.blow];
          if ('crush' in blow && blow.crush) {
            told++;
            expect(heard.tells[heard.tells.length - 1]).toBe(true);
          }
        }
      }
      expect(told, id).toBeGreaterThan(0);
    }
  });

  it('has a second wind once he is hurt enough, and only one', () => {
    for (const id of DUELISTS) {
      const { f, heard } = fencer(id);
      f.state = 'stalk';
      f.hurt(SHEETS[id].health * SHEETS[id].second - 1);
      run(f, 10, near());
      f.hurt(SHEETS[id].health * 0.3);
      run(f, 10, near());
      expect(heard.kindled, id).toBe(1);
      expect(f.second).toBe(true);
    }
  });

  it('stands down when the player is dead', () => {
    const { f, heard } = fencer('retainer');
    f.state = 'stalk';
    run(f, 6, near({ alive: false }));
    expect(heard.strikes).toHaveLength(0);
  });

  it('a charge into a wall leaves him open', () => {
    const { f } = fencer('incumbent');
    f.state = 'charge';
    f.impact('wall');
    expect(f.open).toBe(true);
    expect(f.kneeling).toBe(false);
  });
});

describe("the player's guard", () => {
  it('holds a few cuts, breaks under more, and under any crushing blow', () => {
    const g = new BladeGuard();
    expect(g.take(BLOWS.duel_retainer_cut, false)).toBe('block');
    expect(g.take(BLOWS.duel_retainer_cut, false)).toBe('block');
    expect(g.take(BLOWS.duel_retainer_cut, false)).toBe('block');
    expect(g.take(BLOWS.duel_retainer_cut, false)).toBe('broken');
    const h = new BladeGuard();
    expect(h.take(BLOWS.duel_incumbent_over, false)).toBe('broken');
    expect(h.broken).toBeGreaterThan(1);
    h.tick(GUARD.brokenFor + 0.01);
    expect(h.broken).toBe(0);
    expect(h.strain).toBe(0);
  });

  it('a parry turns anything and gives some back; the strain drains when left alone', () => {
    const g = new BladeGuard();
    g.take(BLOWS.duel_incumbent_sweep, false);
    const strain = g.strain;
    expect(g.take(BLOWS.duel_incumbent_over, true)).toBe('parry');
    expect(g.strain).toBeLessThan(strain);
    for (let i = 0; i < 600; i++) g.tick(1 / 60);
    expect(g.strain).toBe(0);
  });

  it('a press is good for a moment, a held button for no longer, and mashing for less and less', () => {
    const g = new BladeGuard();
    expect(g.turning).toBe(false);
    /** Seconds one press is good for. */
    const good = (): number => { g.press(); let s = 0; while (g.turning) { g.tick(1 / 240); s += 1 / 240; } return s; };
    const first = good();
    expect(first).toBeCloseTo(GUARD.parry, 1);
    const second = good();
    expect(second).toBeLessThan(first * 0.6);
    expect(good()).toBeLessThan(second * 0.7);
    for (let i = 0; i < 120; i++) g.tick(1 / 120);
    expect(good()).toBeCloseTo(first, 1);
    // Hammered, it is open for a third of the time at best.
    let open = 0, n = 0;
    for (let i = 0; i < 240 * 6; i++) {
      if (i % 38 === 0) g.press();
      g.tick(1 / 240);
      if (i > 240) { n++; if (g.turning) open++; expect(g.composed).toBe(false); }
    }
    expect(open / n).toBeLessThan(0.34);
    for (let i = 0; i < 120; i++) g.tick(1 / 120);
    // One that turned something leaves the next one whole.
    g.press();
    g.take(BLOWS.duel_retainer_cut, true);
    for (let i = 0; i < 40; i++) g.tick(1 / 120);
    expect(good()).toBeCloseTo(first, 1);
    // And with the guard knocked down there is none.
    g.take(BLOWS.duel_incumbent_over, false);
    g.press();
    expect(g.turning).toBe(false);
  });

  it('a greatsword stands more than a katana', () => {
    const light = new BladeGuard(), big = new BladeGuard();
    light.take(BLOWS.duel_incumbent_sweep, false);
    big.take(BLOWS.duel_incumbent_sweep, false, 0.7);
    expect(big.strain).toBeLessThan(light.strain);
  });
});
