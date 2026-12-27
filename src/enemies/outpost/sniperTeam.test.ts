/** Sniper teams: always two, the beam, the places worth climbing to and the glint (docs/notes/troop-variants.md, "Sniper teams"). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { planWave } from '../../contracts/defense/waves';
import type { EnemyId } from '../../core/gameplay';
import type { AiWorld } from '../aiWorld';
import { plansFor, refit } from '../commander/director';
import { composeRooftopWave } from '../rooftop/waves';
import { glintOf } from '../scopeGlint';
import type { Enemy } from '../Enemy';
import { composeOutpostWave } from './doctrine';
import { composeOvertimeRound } from './overtime/compose';
import { overtimeRound } from './overtime/plan';
import { covered, TEAM, worth } from './sniperTeam';
import { enlist, Soldier } from './soldier';
import { VARIANT_GUNS } from './variants/plan';
import { isSniperPair, pairSnipers } from './variants/roster';
import { marksman } from './weapons';

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const paired = (squads: readonly (readonly EnemyId[])[]): number => {
  let n = 0;
  for (const s of squads) if (s.includes('sniper')) {
    expect(isSniperPair(s), s.join()).toBe(true);
    n++;
  }
  return n;
};

describe('a sniper is never alone', () => {
  it('comes with his Spotter in every mode that sends squads', () => {
    const roll = dice(11);
    const seen = { humans: 0, roof: 0, defense: 0, overtime: 0 };
    for (let i = 0; i < 60; i++) for (let wave = 1; wave <= 20; wave++) {
      const squads = composeOutpostWave(wave, roll);
      const pairs = paired(squads);
      expect(pairs).toBeLessThanOrEqual(2);
      expect(isSniperPair(squads[0]!)).toBe(false);
      refit(squads, new Set(['shotguns']), wave);
      paired(squads);
      seen.humans += pairs;
      seen.roof += paired(composeRooftopWave(wave, roll));
      seen.defense += paired(planWave(wave, roll).squads);
      const round = overtimeRound(10 + wave);
      const ot = composeOvertimeRound(round, { roll, have: new Set(i % 2 ? ['snipers', 'smoke'] : []) });
      expect(ot.men).toBe(round.men);
      seen.overtime += paired(ot.squads.map(s => s.members));
    }
    for (const [mode, n] of Object.entries(seen)) expect(n, mode).toBeGreaterThan(20);
    paired(plansFor(5, new Set(['snipers', 'smoke']), new Set()).map(p => p.members));
  });

  it('takes a man from the squad for him and loses nobody', () => {
    const out = pairSnipers([['trooper', 'sniper', 'brute', 'trooper', 'trooper'], ['sniper', 'trooper', 'gunner'], ['trooper', 'gunner', 'trooper']], 6);
    expect(out.flat().length).toBe(11);
    expect(paired(out)).toBe(2);
    for (const s of out) if (!isSniperPair(s)) expect(s.length).toBeGreaterThanOrEqual(3);
    // Nobody to go with him: he comes as a rifleman.
    expect(pairSnipers([['sniper']], 6)).toEqual([['trooper']]);
  });
});

/** A sniper aiming at a man 40 m off, with or without his Spotter beside him. */
function aiming(guard: 'near' | 'far' | 'dead' | 'none') {
  const squad = { members: [] as Soldier[], sniperTeam: true, outpost: { soldiers: [] as Soldier[], track: { velocity: new THREE.Vector3() }, stillFor: 0, comms: { say: () => 0 } } };
  const man = (role: Soldier['role'], x: number): Soldier => {
    const s = new Soldier();
    s.role = role;
    s.squad = squad as never;
    s.sees = true;
    s.e = { uid: x, alive: true, position: new THREE.Vector3(x, 0, 0), center: new THREE.Vector3(x, 1, 0), aimPoint: new THREE.Vector3(), laser: -1, maim: { gunArm: false }, char: { bones: [] }, def: {}, attackStage: 0 } as unknown as Enemy;
    enlist(s.e, s);
    squad.members.push(s);
    squad.outpost.soldiers.push(s);
    return s;
  };
  const sniper = man('marksman', 0);
  if (guard !== 'none') man('rifle', guard === 'far' ? 20 : 1.5).e.alive = guard !== 'dead';
  const lit: number[] = [];
  let on = false;
  const w = {
    now: 0, player: { chest: new THREE.Vector3(0, 1, 40), position: new THREE.Vector3(0, 0, 40), velocity: new THREE.Vector3() }, ctx: { audio: { play: () => {}, startLoop: () => null } },
    telegraphs: { acquireLaser: () => { on = true; return 0; }, releaseLaser: () => { on = false; }, setLaserStrength: () => {}, aimLaser: () => {} },
  } as unknown as AiWorld;
  const shot = marksman({ damage: 1, still: 1, aim: 1.4, lock: 0.28, cooldown: [1, 1] }), e = sniper.e;
  Object.assign(e, { attackWindup: 1.4, attackClock: 0 });
  shot.begin(e, w);
  for (let t = 0; t < 1.4; t += 0.02) {
    e.attackClock = t;
    shot.windupTick!(e, w, 0.02);
    if (on) lit.push(1.4 - t);
  }
  return { up: lit.length > 0 ? Math.max(...lit) : 0, covered: covered(e) };
}

describe('the beam', () => {
  it('comes on only just before the shot while his Spotter is with him, and all the way through without', () => {
    const with0 = aiming('near');
    expect(with0.covered).toBe(true);
    expect(with0.up).toBeGreaterThan(0.4);
    expect(with0.up).toBeLessThanOrEqual(TEAM.beam + 0.03);
    for (const g of ['far', 'dead', 'none'] as const) expect(aiming(g).up, g).toBeGreaterThan(1.3);
  });

  it('always shows for longer than the last of the aim, so there is something to dodge by', () => {
    for (const g of [VARIANT_GUNS.deadeye, VARIANT_GUNS.bigRifle]) {
      expect(TEAM.beam).toBeGreaterThan(g.lock + 0.1);
      expect(g.still).toBeGreaterThan(g.damage);
      expect(g.still).toBeLessThan(100);
    }
  });
});

describe('where they go', () => {
  const player = new THREE.Vector3(0, 1, 0), gate = new THREE.Vector3(-60, 0, 0);
  const at = (x: number, y: number) => new THREE.Vector3(x, y, 0);
  it('would rather be up a tower than behind a wall, and rather look at the player than not', () => {
    expect(worth({ open: 0.5 }, at(-40, 22), player, gate, false)).toBeGreaterThan(worth({ open: 0.5 }, at(-40, 0), player, gate, true));
    expect(worth({ open: 0.5 }, at(-40, 22), player, gate, true)).toBeGreaterThan(worth({ open: 0.5 }, at(-40, 22), player, gate, false) + 20);
  });
  it('does not climb past the height that helps', () => {
    expect(worth({ open: 0.5 }, at(-40, 24), player, gate, true)).toBeGreaterThan(worth({ open: 0.5 }, at(-40, 52), player, gate, true));
  });
});

describe('the glint', () => {
  it('shows from far off when the scope is on you, and not from the side or at arm\'s length', () => {
    expect(glintOf(1, 90)).toBe(1);
    expect(glintOf(1, 25)).toBe(1);
    expect(glintOf(0.8, 60)).toBe(0);
    expect(glintOf(1, 5)).toBe(0);
  });
});
