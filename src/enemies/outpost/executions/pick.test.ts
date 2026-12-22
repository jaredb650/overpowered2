import { describe, expect, it } from 'vitest';
import { placeholder } from './placeholder';
import { allowedScenes, bodyOffered, pickScene } from './pick';
import { SCENES } from './registry';
import type { ExecId, ExecScene, PickFacts } from './scene';

const real = (id: ExecId, o: Partial<ExecScene> = {}): ExecScene => ({ ...placeholder(id), placeholder: false, ...o });
const facts = (o: Partial<PickFacts> = {}): PickFacts => ({
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper', ...o,
});

describe('which execution (spec section 4)', () => {
  it('a body is offered only when some scene lists it: the floor placeholders list none', () => {
    const all = (['pistol', 'knife', 'grenade', 'headRip', 'floorPistol', 'floorKnife'] as const).map(placeholder);
    expect(bodyOffered(all, 'stand')).toBe(true);
    expect(bodyOffered(all, 'kneel')).toBe(true);
    expect(bodyOffered(all, 'floor')).toBe(false);
  });
  it('placeholders weigh 0 once any real scene is allowed', () => {
    const list = [placeholder('knife'), real('pistol'), placeholder('headRip')];
    for (let i = 0; i < 50; i++) expect(pickScene(list, facts(), [], null, i / 50)!.id).toBe('pistol');
  });
  it('a scene\'s own condition rules it out (head whole for the pistol)', () => {
    const list = [real('pistol', { allowed: f => f.headWhole }), real('knife')];
    expect(allowedScenes(list, facts({ headWhole: false })).map(s => s.id)).toEqual(['knife']);
  });
  it('a pistol in hand makes the pistol three times as likely', () => {
    const list = [real('pistol'), real('knife')];
    let pistol = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) if (pickScene(list, facts({ weapon: 'ultramag' }), [], null, (i + 0.5) / n)!.id === 'pistol') pistol++;
    expect(pistol / n).toBeCloseTo(0.75, 2);
  });
  it('never the same one three times running, over 1,000 seeded picks', () => {
    const list = [real('pistol'), real('knife'), real('grenade'), real('headRip')];
    const recent: ExecId[] = [];
    const seq: ExecId[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = pickScene(list, facts({ weapon: 'ultramag' }), recent)!;
      seq.push(s.id);
      recent.push(s.id);
      if (recent.length > 2) recent.shift();
    }
    for (let i = 2; i < seq.length; i++) expect(seq[i] === seq[i - 1] && seq[i] === seq[i - 2]).toBe(false);
  });
  it('the lab can force a kind, when it is allowed', () => {
    const list = [real('pistol'), placeholder('headRip')];
    expect(pickScene(list, facts(), [], 'headRip')!.id).toBe('headRip');
    expect(pickScene(list, facts(), [], 'knife')!.id).toBe('pistol');
  });
});

describe('weapon sets: the katana owns its scenes (katana plan section 3, C1, C2)', () => {
  const ordinary = (['pistol', 'knife', 'grenade', 'headRip'] as const).map(id => real(id));
  const katana = (['katanaDraw', 'katanaSkewer', 'katanaCuts', 'katanaRise', 'katanaSpin'] as const).map(id => real(id, { weapons: ['sword'] }));
  const all = [...ordinary, ...katana];

  it('with the katana and a katana scene allowed, no other scene is picked in 1,000 draws', () => {
    const f = facts({ weapon: 'sword' });
    const allowed = allowedScenes(all, f);
    const recent: ExecId[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = pickScene(allowed, f, recent)!;
      expect(s.weapons).toContain('sword');
      recent.push(s.id);
      if (recent.length > 2) recent.shift();
    }
  });

  it('with any other weapon no katana scene is allowed or picked, in 1,000 draws', () => {
    for (const weapon of ['smg', 'knife', 'ultramag', 'crowbar'] as const) {
      const f = facts({ weapon });
      const allowed = allowedScenes(all, f);
      expect(allowed.some(s => s.weapons)).toBe(false);
      for (let i = 0; i < 250; i++) expect(pickScene(allowed, f, [], null, (i + 0.5) / 250)!.weapons).toBeUndefined();
    }
  });

  it('with no katana scene that fits him, the ordinary set plays', () => {
    // A kneeling man and only standing katana scenes; a gunless man and only the disarm.
    const f = facts({ weapon: 'sword', body: 'kneel', state: 'surrendered' });
    const standOnly = [...ordinary, real('katanaDraw', { weapons: ['sword'], bodies: ['stand'] })];
    const allowed = allowedScenes(standOnly, f);
    expect(allowed.map(s => s.id)).toEqual(['pistol', 'knife', 'grenade', 'headRip']);
    for (let i = 0; i < 1000; i++) expect(pickScene(allowed, f, [], null, (i + 0.5) / 1000)!.weapons).toBeUndefined();
    const disarm = real('katanaDisarm', { weapons: ['sword'], allowed: g => g.armed === true });
    expect(allowedScenes([...ordinary, disarm], facts({ weapon: 'sword', armed: false })).some(s => s.id === 'katanaDisarm')).toBe(false);
    expect(allowedScenes([...ordinary, disarm], facts({ weapon: 'sword', armed: true })).some(s => s.id === 'katanaDisarm')).toBe(true);
  });

  it('the last katana scene weighs 0 when another is allowed: no pair running in 1,000 draws', () => {
    const f = facts({ weapon: 'sword' });
    const allowed = allowedScenes(all, f);
    const recent: ExecId[] = [];
    let prev: ExecId | null = null;
    for (let i = 0; i < 1000; i++) {
      const s = pickScene(allowed, f, recent)!;
      expect(s.id).not.toBe(prev);
      prev = s.id;
      recent.push(s.id);
      if (recent.length > 2) recent.shift();
    }
    // Two scenes: they alternate. One scene: it repeats (the stab on a lying man, as the stomp does).
    const two = allowed.filter(s => s.weapons).slice(0, 2);
    expect(pickScene(two, f, [two[0]!.id], null, 0)!.id).toBe(two[1]!.id);
    expect(pickScene(two, f, [two[0]!.id], null, 0.999)!.id).toBe(two[1]!.id);
    const stab = [real('katanaStab', { weapons: ['sword'], bodies: ['floor'] })];
    expect(pickScene(stab, facts({ weapon: 'sword', body: 'floor', state: 'floor' }), ['katanaStab', 'katanaStab'])!.id).toBe('katanaStab');
  });

  it('the one before the last weighs 0.3 among a weapon\'s own', () => {
    const f = facts({ weapon: 'sword' });
    const three = allowedScenes(all, f).filter(s => s.weapons).slice(0, 3);
    const [a, b, c] = three as [ExecScene, ExecScene, ExecScene];
    // Last a (0), before b (0.3), c (1): b is picked 0.3 / 1.3 of the time.
    let nb = 0;
    const n = 5200;
    for (let i = 0; i < n; i++) if (pickScene(three, f, [b.id, a.id], null, (i + 0.5) / n)!.id === b.id) nb++;
    expect(nb / n).toBeCloseTo(0.3 / 1.3, 2);
    expect(c.id).not.toBe(a.id);
  });

  it('a body is offered with a weapon only by scenes that weapon may use', () => {
    const stab = real('katanaStab', { weapons: ['sword'], bodies: ['floor'] });
    expect(bodyOffered([stab], 'floor', 'smg')).toBe(false);
    expect(bodyOffered([stab], 'floor', 'sword')).toBe(true);
    expect(bodyOffered([stab], 'floor')).toBe(true);
  });
});

describe('approach-aware standing picks', () => {
  it('uses the flank when possible and honors forced scenes', () => {
    const pool = [real('grenade'), real('pistol'), real('knife')];
    const side = facts({ approachAngle: Math.PI / 2 });
    expect(pickScene(pool, side, [], null, 0)?.id).toBe('pistol');
    expect(pickScene(pool, side, [], 'grenade')?.id).toBe('grenade');
    expect(pickScene(pool, facts({ approachAngle: 0 }), [], null, 0)?.id).toBe('grenade');
    expect(pickScene(pool.slice(0, 1), side, [])?.id).toBe('grenade');
  });

  it('keeps weapon priority and offers a different stroke on the next pick', () => {
    const rear = facts({ approachAngle: -Math.PI, weapon: 'sword' });
    const pool = [real('pistol'), real('katanaSpin', { weapons: ['sword'] }), real('katanaCuts', { weapons: ['sword'] })];
    expect(pickScene(pool, rear, [], null, 0)?.id).toBe('katanaCuts');
    expect(pickScene(pool, rear, ['katanaCuts'], null, 0.99)?.id).toBe('katanaSpin');
  });
});

describe('Dismissed and the three gags in the shared pool', () => {
  for (const weapon of ['smg', 'shotgun', 'ultramag', 'knife', 'fists', 'sword'] as const) {
    it(`draws from the right pool with ${weapon} in hand`, () => {
      for (const body of ['stand', 'kneel'] as const) {
        const f = facts({ weapon, body, state: body === 'stand' ? 'mortal' : 'surrendered' });
        const allowed = allowedScenes(SCENES, f);
        // Exercise the normal weighted draw, without a sandbox override.
        const drawn = new Set(Array.from({ length: 128 }, (_, i) => pickScene(allowed, f, [], null, i / 128)?.id));
        for (const id of ['backhand', 'fingerGun', 'handshake'] as const) expect(drawn.has(id), id).toBe(weapon !== 'sword');
        // Self Starter is the rare one (owner, 2026-12-22): there, but no more than one draw in forty.
        const rolls = Array.from({ length: 4000 }, (_, i) => pickScene(allowed, f, [], null, i / 4000)?.id);
        const share = rolls.filter(id => id === 'pullStart').length / rolls.length;
        if (weapon === 'sword') expect(share).toBe(0);
        else {
          expect(share).toBeGreaterThan(0.002);
          expect(share).toBeLessThan(1 / 40);
        }
      }
    });
  }
});
