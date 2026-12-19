/** An enemy ray's near miss: the whizz, or the sound the shot names, only for a round that passes close and misses. */
import * as THREE from 'three';
import { beforeEach, expect, it } from 'vitest';
import type { ShotSpec } from '../core/gameplay';
import { makeRange, type Range } from './testkit';

const DIR = new THREE.Vector3(0, 0, 1);
const fire = (x: number, o: Partial<ShotSpec> = {}) =>
  r.combat.fireRay(new THREE.Vector3(x, 1, -60), DIR, { damage: 10, source: 'test', team: 'enemy', maxDistance: 120, ...o });

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
});

it('a round 2 m past the player whizzes, or plays the sound the shot names', () => {
  fire(2);
  expect(r.record.sounds).toContain('bullet_whizz');
  r.record.sounds.length = 0;
  fire(2, { whizz: 'sniper_crack' });
  expect(r.record.sounds).toContain('sniper_crack');
  expect(r.record.sounds).not.toContain('bullet_whizz');
});

it('neither a hit nor a round 4 m off plays it', () => {
  fire(0, { whizz: 'sniper_crack' });
  expect(r.player.damage.length).toBe(1);
  fire(4, { whizz: 'sniper_crack' });
  expect(r.record.sounds).not.toContain('sniper_crack');
});

it('keeps a slow-motion pass directional and audible without stretching it a second time', () => {
  const calls: [string, import('../core/contracts').PlayOptions | undefined][] = [];
  r.ctx.audio.play = (id, opts) => { calls.push([id, opts]); };
  r.ctx.time.pushScale('slowmo', 0.25, 0, 0);
  fire(2);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject(['bullet_whizz', { position: { x: 2 }, pitch: 0.65, unaffectedByTime: true }]);
  fire(2, { whizz: 'sniper_crack' });
  expect(calls[1][0]).toBe('sniper_crack');
  expect(calls[1][1]?.unaffectedByTime).toBeUndefined();
});

it('plays one outgoing rush per slow-motion volley and spaces bursts in real time', () => {
  const shot: ShotSpec = { team: 'player', source: 'shotgun', damage: 1, type: 'pellet', tracer: 'bullet' };
  const shoot = (maxDistance = 20) => r.combat.fireRay(r.player.eye, r.player.forward, { ...shot, maxDistance });
  const count = () => r.record.sounds.filter(id => id === 'bullet_flyby').length;
  shoot();
  r.ctx.time.hitStop(0.04);
  r.ctx.time.tick(0.016);
  shoot();
  r.ctx.time.pushScale('slowmo', 0.25, 0, 0);
  shoot(2);
  expect(count()).toBe(0);
  for (let i = 0; i < 140; i++) shoot();
  r.run(0.08);
  shoot();
  expect(count()).toBe(1);
  r.run(0.08);
  shoot();
  expect(count()).toBe(2);
  r.ctx.time.popScale('slowmo');
  r.run(0.2);
  shoot();
  expect(count()).toBe(2);
});
