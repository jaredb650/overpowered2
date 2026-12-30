import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { cleanAir, cleanChoice, cleanDrop, cleanJoin, cleanRound, OvertimeAir } from './overtime';
import { Router } from './router';
import type { WorldContext } from './context';
import type { Replicas } from './replicas';

const drop = { id: 3, from: { x: -172, y: 46, z: 10 }, to: { x: 178, y: 46, z: 10 },
  seed: 0xbaadf00d, canopies: ['open', 'shot', 'cut', 'collapsed'] } as const;
const packet = (age = 0) => ({ t: 'otair', op: 'drop', drop, age, uids: [11, 12, 13, 14] } as const);

describe('Overtime wire formats', () => {
  it('round-trips the choice, wave start, and late-join state as JSON', () => {
    const choices = [{ answer: 'accept', by: 'host' }, { answer: 'clockOut', by: 'host' }];
    for (const c of choices) expect(cleanChoice(JSON.parse(JSON.stringify(c)))).toEqual(c);
    const wave = { round: 21, overtime: true, waveStart: 337.027 };
    expect(cleanRound(JSON.parse(JSON.stringify(wave)))).toEqual(wave);
    const join = { round: 12, command: 'Whitcombe', retired: ['sappers', 'mortars'] };
    expect(cleanJoin(JSON.parse(JSON.stringify(join)))).toEqual(join);
    expect(cleanJoin({ ...join, round: 10 })).toMatchObject({ round: 10 });
  });

  it.each([null, 42, 'accept', { answer: 'stop', by: 'host' }, { answer: 'accept', by: '' },
    { answer: 'accept', by: 'a'.repeat(100) }])('rejects a malformed choice %j', value => {
    expect(cleanChoice(value)).toBeNull();
  });

  it('rejects an early wave, bad clocks, and join state for the wrong speaker or inventions', () => {
    for (const wave of [10, 12.5, -1, Infinity]) expect(cleanRound({ round: wave, overtime: true, waveStart: 10 })).toBeNull();
    for (const waveStart of [NaN, -1, '10']) expect(cleanRound({ round: 12, overtime: true, waveStart })).toBeNull();
    expect(cleanRound({ round: 12, overtime: false, waveStart: 10 })).toBeNull();
    for (const retired of [null, ['unknown'], ['snipers'], Array(30).fill('sappers')]) {
      expect(cleanJoin({ round: 12, command: 'Whitcombe', retired })).toBeNull();
    }
    expect(cleanJoin({ round: 12, command: 'Commander', retired: [] })).toBeNull();
    expect(cleanJoin({ round: 12, command: 'Whitcombe', retired: ['sappers', 'sappers'] })?.retired).toEqual(['sappers']);
  });

  it('round-trips all four canopy states in the initial drop and canopy change formats', () => {
    expect(cleanDrop(JSON.parse(JSON.stringify(drop)))).toEqual(drop);
    expect(cleanAir(JSON.parse(JSON.stringify(packet(1.25))))).toEqual(packet(1.25));
    for (const [i, state] of drop.canopies.entries()) {
      const change = { t: 'otair', op: 'canopy', drop: 3, i, uid: i + 1, state };
      expect(cleanAir(JSON.parse(JSON.stringify(change)))).toEqual(change);
    }
  });

  it('rejects invalid paths, seed, canopy roster, and follow-up states', () => {
    for (const field of [{ id: 0 }, { from: { x: Infinity, y: 0, z: 0 } }, { to: false },
      { seed: -1 }, { canopies: [] }, { canopies: ['unknown'] }, { canopies: Array(11).fill('open') }]) {
      expect(cleanDrop({ ...drop, ...field })).toBeNull();
    }
    for (const field of [{ uids: [1, 2, 3] }, { uids: [1, 1, 3, 4] }, { uids: [1, 2, 3.4, 4] }, { age: -1 }]) {
      expect(cleanAir({ ...packet(), ...field })).toBeNull();
    }
    expect(cleanAir({ t: 'otair', op: 'canopy', drop: 3, i: 10, uid: 1, state: 'open' })).toBeNull();
    expect(cleanAir({ t: 'otair', op: 'canopy', drop: 3, i: 1, uid: 1, state: 'bad' })).toBeNull();
    expect(cleanAir(null)).toBeNull();
  });
});

describe('Overtime aircraft replicas', () => {
  it('takes a late catch-up, follows the existing soldier and folds when the host says', () => {
    const scene = new THREE.Scene();
    const router = new Router();
    const soldier = { alive: true, position: new THREE.Vector3(0, 29, 10) };
    const replicas = { enemy: (uid: number) => uid === 11 ? soldier : undefined } as unknown as Replicas;
    const w = { router, hosting: false, session: { match: { mode: 'outpost' } }, ctx: {
      render: { scene }, time: { elapsed: 5 }, audio: { play: vi.fn() }, events: { emit: vi.fn() },
    } } as unknown as WorldContext;
    const air = new OvertimeAir(w, replicas);
    const open: number[] = [];
    const take = (event: Parameters<Router['dispatch']>[0]) => router.dispatch(event, 'host', false, 0);
    const late = packet(4.5);
    take(late);
    take(late);
    air.animate(0.1);
    air.eachCanopy((uid, mesh) => { open.push(uid); expect(mesh.position).toEqual(soldier.position); });
    expect(open).toEqual([11]);
    expect(scene.children).toHaveLength(1);
    soldier.position.y = 23;
    air.animate(0.1);
    air.eachCanopy((_, mesh) => expect(mesh.position.y).toBe(23));
    take({ t: 'otair', op: 'canopy', drop: 3, i: 0, uid: 11, state: 'collapsed' });
    air.animate(0.6);
    expect(scene.children).toHaveLength(0);
    air.dispose();
  });
});
