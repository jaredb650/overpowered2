/** Every Bailiff the Sump takes dies on his feet, once, and the script always hears of it. */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Ally } from '../../allies/ally';
import type { AllyType } from '../../allies/data';
import type { Ctx } from '../../core/contracts';
import { SUMP_SIGNALS as SIG } from './ids';
import { Losses } from './losses';
import type { SumpSfx } from './sfx';

const anything: unknown = new Proxy(() => anything, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : anything), apply: () => anything });
let squad: Ally[], heard: string[], killed: string[], losses: Losses;

function man(type: AllyType): Ally {
  const at = new THREE.Vector3();
  return { type, state: 'up', order: 'follow', post: new THREE.Vector3(), dest: new THREE.Vector3(), body: { position: at, center: at, char: { setBurn: vi.fn() } } } as unknown as Ally;
}

beforeEach(() => {
  heard = [];
  killed = [];
  squad = (['rifleman', 'rifleman', 'gunner', 'shotgunner', 'medic'] as const).map(man);
  const drop = (a: Ally) => {
    killed.push(a.type);
    squad.splice(squad.indexOf(a), 1);
  };
  const ctx = {
    player: { position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), forward: new THREE.Vector3(0, 0, -1) },
    physics: { raycast: () => null }, render: { scene: new THREE.Scene(), lights: anything }, fx: anything, audio: anything, gore: anything,
    allies: { bringUp: (a: Ally) => !!a.body.position.set(4, 0, 0), kill: drop, lose: drop, shootAt: vi.fn(), setOrder: (a: Ally, o: Ally['order']) => { a.order = o; } },
  } as unknown as Ctx;
  losses = new Losses(ctx, squad, s => heard.push(s), anything as SumpSfx);
});

const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) losses.update(0.05); };

it('keeps the 14th in their trench until the player gets there', () => {
  for (const a of squad) a.post.set(3, 0, 60);
  losses.holdTrench();
  expect(squad.every(a => a.detached && a.order === 'post' && a.post.z === 60)).toBe(true);
  losses.stand();
  expect(squad.every(a => !a.detached && a.order === 'follow')).toBe(true);
});

it('takes the two on the west rail with one cable, and says so after the second', () => {
  losses.sendToRail();
  losses.cable(new THREE.Vector3(-20, 9, 0), 2);
  expect(killed).toEqual([]);
  run(4);
  expect(killed).toHaveLength(2);
  expect(heard).toEqual([SIG.westRailLost]);
  expect(squad.some(a => a.detached)).toBe(false);
});

it('burns the two behind the fire, who stay up long enough to be seen', () => {
  losses.sendToRear();
  losses.fire(new THREE.Vector3(-24, 0, 10));
  run(3);
  expect(killed).toEqual([]);
  run(14);
  expect(killed).toHaveLength(2);
  expect(heard).toEqual([SIG.fireLost]);
});

it('does not keep a player who has run on waiting for the two behind the fire', () => {
  losses.sendToRear();
  losses.fire(new THREE.Vector3(-60, 0, 0));
  run(6);
  expect(heard).toEqual([SIG.fireLost]);
});

it('takes the last three one at a time in the dark', () => {
  squad.splice(3);
  losses.sendDownLine();
  losses.snuff();
  run(3);
  expect([killed.length, heard]).toEqual([1, [SIG.beaconOneLost]]);
  const second = losses.hooked()!;
  squad.splice(squad.indexOf(second), 1);
  losses.lastStand();
  run(5);
  expect(squad).toHaveLength(1);
  losses.takeLast();
  expect([squad.length, heard.at(-1)]).toEqual([0, SIG.lastBeaconLost]);
});

it('takes them beside a player who has run on down the line', () => {
  squad.splice(3);
  losses.sendDownLine();
  for (const a of squad) (a.body as { position: THREE.Vector3 }).position = new THREE.Vector3(60, 0, 0);
  losses.snuff();
  losses.lastStand();
  expect(squad.filter(a => a.body.position.x < 20)).toHaveLength(2);
});

it('never leaves the script waiting for a man who is not there', () => {
  squad.length = 0;
  losses.cable(new THREE.Vector3(), 2);
  losses.stair();
  losses.fire(new THREE.Vector3());
  losses.snuff();
  losses.lastStand();
  losses.takeLast();
  expect(heard).toEqual([SIG.westRailLost, SIG.millerCaught, SIG.millerLost, SIG.fireLost, SIG.beaconOneLost, SIG.lastBeaconLost]);
});

it('sends anyone still waiting for a scene back to following', () => {
  losses.sendToRail();
  expect(squad.filter(a => a.detached)).toHaveLength(2);
  losses.stand();
  expect(squad.every(a => !a.detached && a.order === 'follow')).toBe(true);
});
