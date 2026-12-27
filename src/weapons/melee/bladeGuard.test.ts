/** The player against another sword (docs/notes/duelists.md): the real weapons on the test range, the blows by hand. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Bladework } from '../../enemies/bladework';
import { bladesOut } from '../../enemies/bladework';
import { BLOWS, GUARD } from '../../enemies/outpost/overtime/bosses/duel/numbers';
import { swingOf } from '../../enemies/outpost/overtime/bosses/duel/duelists';
import { makeRange, type Range } from '../testkit';

const AHEAD = new THREE.Vector3(0, 0, -2);
const BEHIND = new THREE.Vector3(0, 0, 2);
const { duel_retainer_cut: cut, duel_incumbent_sweep: sweep, duel_incumbent_over: over } = BLOWS;

describe('a sword on the guard', () => {
  let r: Range;
  /** Up, and up long enough that the press itself no longer turns anything. */
  const guard = () => {
    r.input.simulate('aim', true);
    for (let i = 0; i < 60 && (!r.weapons.guarding || r.weapons.turning); i++) r.run(1 / 60);
    expect(r.weapons.guarding).toBe(true);
  };
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.weapons.katanaSheath.state = 'drawn';
    r.run(0.5);
  });

  it('nothing up, nothing met; a guard meets what comes from the front and not from behind', () => {
    expect(r.weapons.meetBlow(AHEAD, cut)).toBeNull();
    guard();
    expect(r.weapons.meetBlow(AHEAD, cut)).toBe('block');
    expect(r.weapons.bladeGuard.strain).toBeGreaterThan(0);
    expect(r.weapons.meetBlow(BEHIND, cut)).toBeNull();
  });

  it('a click in the guard turns anything, even what no guard will hold', () => {
    guard();
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    expect(r.weapons.parrying).toBe(true);
    expect(r.weapons.meetBlow(AHEAD, over)).toBe('parry');
    expect(r.weapons.bladeGuard.broken).toBe(0);
  });

  it('a quick tap turns a blow too', () => {
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    expect(r.weapons.meetBlow(AHEAD, sweep)).toBe('parry');
  });

  it('it is the press that turns it, however long the button is then held', () => {
    for (const held of [0.05, 0.13, 0.15, 0.2, 0.28]) {
      r.input.simulate('aim', true);
      r.run(held);
      expect(r.weapons.meetBlow(AHEAD, sweep), `held ${held}`).toBe('parry');
      r.input.simulate('aim', false);
      r.run(0.6);
    }
    r.input.simulate('aim', true);
    r.run(GUARD.parry + 0.05);
    expect(r.weapons.meetBlow(AHEAD, cut)).toBe('block');
  });

  it('a sword still in its sheath comes out into his, and is ready to answer', () => {
    r.weapons.katanaSheath.state = 'sheathed';
    expect(r.weapons.meetBlow(AHEAD, sweep)).toBeNull();
    r.input.simulate('aim', true);
    r.run(0.1);
    expect(r.weapons.katanaSheath.state).not.toBe('drawn');
    expect(r.weapons.meetBlow(AHEAD, sweep)).toBe('parry');
    r.input.simulate('aim', false);
    expect(r.weapons.katanaSheath.state).toBe('drawn');
    r.run(0.1);
    const e = r.enemies.add(0, -1.8, 1e5);
    r.tap('fire');
    r.run(0.4);
    expect(e.hits.length).toBeGreaterThan(0);
  });

  it('a press in the middle of a swing turns it too', () => {
    r.tap('fire');
    r.run(0.05);
    r.tap('aim');
    r.run(0.05);
    expect(r.weapons.meetBlow(AHEAD, cut)).toBe('parry');
  });

  it('a parry is gold and a block is not', () => {
    const said: [string, string | undefined][] = [];
    r.ctx.hud.callout = (text, tone) => { said.push([text, tone]); };
    r.tap('aim');
    r.weapons.meetBlow(AHEAD, cut);
    r.run(0.6);
    guard();
    r.weapons.meetBlow(AHEAD, cut);
    expect(said).toEqual([['PARRY', 'gold'], ['BLOCKED', undefined]]);
  });

  it('smacked enough it breaks, stays down a while, and comes back', () => {
    guard();
    let n = 0;
    while (r.weapons.meetBlow(AHEAD, sweep) === 'block') n++;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(3);
    expect(r.weapons.guarding).toBe(false);
    r.run(0.3);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.meetBlow(AHEAD, cut)).toBeNull();
    r.input.simulate('aim', false);
    r.run(1.3);
    guard();
    expect(r.weapons.meetBlow(AHEAD, cut)).toBe('block');
  });

  it('strain drains when the guard is left alone', () => {
    guard();
    r.weapons.meetBlow(AHEAD, sweep);
    const was = r.weapons.bladeGuard.strain;
    r.run(4);
    expect(r.weapons.bladeGuard.strain).toBeLessThan(was * 0.5);
  });

  it('a swing of his that was turned stops where it is, and another cannot start at once', () => {
    const e = r.enemies.add(0, -1.8, 1e5);
    r.tap('fire');
    r.run(1 / 60);
    r.weapons.bladeMet('parry');
    r.run(0.3);
    expect(e.hits).toHaveLength(0);
    r.run(0.3);
    r.tap('fire');
    r.run(0.4);
    expect(e.hits.length).toBeGreaterThan(0);
  });
});

describe('what a swing is', () => {
  const s = (source: string, amount: number, type = 'slash', trick?: string) => swingOf({ source, amount, type, trick } as never);
  it('tells a tap from a loaded blow, a thrust, a boot and a bullet', () => {
    expect(s('sword', 75)).toBe('light');
    expect(s('sword', 160)).toBe('heavy');
    expect(s('greatsword', 135)).toBe('light');
    expect(s('greatsword', 260)).toBe('heavy');
    expect(s('sword_wave', 100)).toBe('heavy');
    expect(s('sword_stab', 80)).toBe('thrust');
    expect(s('sword', 80, 'slash', 'thrust')).toBe('thrust');
    expect(s('kick', 40, 'melee')).toBe('kick');
    expect(s('kickKnee', 40, 'melee')).toBe('kick');
    expect(s('fists', 30, 'melee')).toBe('blunt');
    expect(s('smg', 22, 'bullet')).toBeNull();
    expect(s('rocket', 100, 'explosive')).toBeNull();
  });
});

describe('a rocket and a blade', () => {
  const rocket = (r: Range, z = -1) => r.combat.spawnProjectile({
    origin: new THREE.Vector3(0, 1, z), velocity: new THREE.Vector3(0, 0, -40), kind: 'rocket', team: 'player', damage: 100, source: 'rocket',
    explosion: { radius: 4, damage: 100, kind: 'rocket' }, lifetime: 5,
  });
  const blade = (way: 'back' | 'wide' | null, asked: number[]): Bladework => ({
    meet: () => null, turn: () => { asked.push(1); return way; }, blastThrough: 0.5, kneeling: false, taken: () => {},
  });

  it('turned, it never goes off on him, and it is the player\'s to worry about', async () => {
    const r = await makeRange();
    r.reset();
    const e = r.enemies.add(0, -12, 1e5) as ReturnType<Range['enemies']['add']> & { blade?: Bladework };
    const asked: number[] = [];
    e.blade = blade('back', asked);
    bladesOut.n = 1;
    try {
      rocket(r);
      r.run(0.5);
      expect(asked).toHaveLength(1);
      expect(e.hits).toHaveLength(0);
      r.run(1);
      expect(r.player.damage.length).toBeGreaterThan(0);
    } finally { bladesOut.n = 0; }
  });

  it('not turned, it does what a rocket does, and he is asked only once', async () => {
    const r = await makeRange();
    r.reset();
    const e = r.enemies.add(0, -12, 1e5) as ReturnType<Range['enemies']['add']> & { blade?: Bladework };
    const asked: number[] = [];
    e.blade = blade(null, asked);
    bladesOut.n = 1;
    try {
      rocket(r);
      r.run(0.6);
      expect(asked).toHaveLength(1);
      expect(e.hits.length).toBeGreaterThan(0);
    } finally { bladesOut.n = 0; }
  });
});
