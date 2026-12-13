import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Ally } from '../../allies/ally';
import type { Ctx, Structure } from '../../core/contracts';
import { FORECLOSURE } from '../missions/foreclosure';
import { MARKS, ZONES } from '../missions/foreclosure.places';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { CHARGE, War } from '../war';
import { marketEntry, portTurn } from './route';

const bay = MARKS.breach!;
function assault(...squadMen: Ally[]) {
  const time = { elapsed: 0 };
  const off = vi.fn();
  const follow = vi.fn(() => off);
  const play = vi.fn(), explode = vi.fn(), signal = vi.fn(), cue = vi.fn();
  let change: (stage: string) => void;
  const wall = {
    kind: 'wall', spec: { x: 55, z: 50 }, stage: 'intact',
    onStageChange(fn: typeof change) { change = fn; return () => {}; },
  };
  const open = vi.fn(() => change('breached'));
  const ctx = {
    time, player: { position: new THREE.Vector3(...MARKS.shanties!.at) },
    audio: { play }, hud: { follow }, combat: { explode }, events: { on() {} },
    world: { objects: { structures: [wall], damageExplosivesInRadius: open } },
  };
  const war = new War(ctx as unknown as Ctx, { squadMen, signal, cue, release() {}, tagOf: () => undefined }, [], {});
  war.watch(ZONES.frontWall!);
  war.breach(bay);
  const tick = (at: number) => { time.elapsed = at; war.update(1 / 60); };
  return { war, tick, follow, off, play, explode, open, signal, cue };
}

describe('Holdfast south wall', () => {
  it('directs an early runner back to the unfinished part of the landing', () => {
    const host = new FakeHost();
    const run = new MissionRunner(FORECLOSURE, host);
    run.start('landing');
    host.feet = { x: bay.at[0], y: 0, z: bay.at[2] };
    run.update(1 / 30);
    expect(portTurn('shanties', host.feet)?.label).toBe('SHANTIES');
    expect(host.log.some(line => line.includes('flats secured'))).toBe(true);
    for (const tag of ['shacks', 'sniper']) for (let n = run.left(tag); n > 0; n--) run.unitGone(tag, true, 'smg');
    run.update(1 / 30);
    const patrols = run.objectives.find(o => o.id === 'shanties');
    expect(patrols?.text).toContain('patrol');
    expect(patrols?.at).toBeNull();
  });

  it('starts the run while the player hangs back, then only asks for the surviving gunners', () => {
    const host = new FakeHost();
    const run = new MissionRunner(FORECLOSURE, host);
    run.start('wall');
    expect(host.rackGuns).toContain('rocket');
    for (let i = 0; i < 180; i++) run.update(1 / 30);
    expect(host.calls.filter(([name]) => name === 'charge')).toEqual([['charge', 'breach']]);
    run.signal('war:breached');
    run.update(1 / 30);
    expect(run.objectives.find(o => o.id === 'wall')?.at).toBeNull();
    run.unitGone('wallGun.west', true, 'rocket');
    run.update(1 / 30);
    expect(run.beat?.id).toBe('wall');
    run.unitGone('wallGun.east', true, 'rocket');
    run.update(1 / 30);
    expect(run.beat?.id).toBe('market');
  });

  it('skips the charge when overwatch has already opened the wall', () => {
    const host = new FakeHost();
    const run = new MissionRunner(FORECLOSURE, host);
    run.start('wall');
    run.signal('war:breached');
    for (let i = 0; i < 180; i++) run.update(1 / 30);
    expect(host.calls.some(([name]) => name === 'charge')).toBe(false);
    expect(run.objectives.find(o => o.id === 'wall')?.at).toBeNull();
  });

  it('retains a collected satchel on a landing restart', () => {
    const host = new FakeHost();
    const run = new MissionRunner(FORECLOSURE, host);
    run.start('landing');
    host.racks[host.rackGuns.indexOf('satchel')]!();
    run.down();
    run.redeploy();
    expect(host.deployed?.weapons.split(',')).toContain('satchel');
  });

  it('marks a real squadmate, counts down once per second and hands him back after the breach', () => {
    const a = new Ally();
    a.order = 'follow';
    a.body.position.set(...MARKS.shanties!.at);
    const h = assault(a);
    h.tick(0);
    expect(h.follow).toHaveBeenCalledWith(a.body.center, expect.stringContaining('BAILIFF'), expect.any(String), false, true);
    expect(a.scriptedGoal?.toArray()).toEqual(bay.at);
    expect(h.war.planting).toBe(false);
    a.body.position.set(...bay.at);
    h.tick(1);
    expect(h.war.planting).toBe(true);
    for (let i = 1; i <= (CHARGE.seconds + 1) * 60; i++) h.tick(1 + i / 60);
    expect(h.play.mock.calls.filter(([name]) => name === 'bomber_beep')).toHaveLength(CHARGE.seconds);
    expect(h.open).toHaveBeenCalledOnce();
    expect(h.explode).toHaveBeenCalledOnce();
    expect(h.signal).toHaveBeenCalledWith('war:breached');
    expect(h.war.planting).toBe(false);
    expect(h.off).toHaveBeenCalledTimes(h.follow.mock.calls.length);
    expect(a.scriptedGoal).toBeNull();
    expect(a.order).toBe('follow');
  });

  it('reassigns after a stalled approach and cancels the countdown if the player opens the wall early', () => {
    const a = new Ally(), b = new Ally();
    a.body.position.set(...MARKS.shanties!.at);
    b.body.position.set(...MARKS.lz!.at);
    const h = assault(a, b);
    h.tick(0);
    expect(a.scriptedGoal).not.toBeNull();
    h.tick(7);
    expect(a.scriptedGoal).toBeNull();
    h.tick(7 + CHARGE.retry);
    expect(b.scriptedGoal?.toArray()).toEqual(bay.at);
    b.body.position.set(...bay.at);
    h.tick(8 + CHARGE.retry);
    expect(h.war.planting).toBe(true);
    h.open();
    h.tick(40);
    expect(h.explode).not.toHaveBeenCalled();
    expect(h.war.planting).toBe(false);
    expect(b.scriptedGoal).toBeNull();
    expect(h.cue).toHaveBeenLastCalledWith('charge', bay.at, -1);
  });

  it('warns only once if the squad is down and retries after a revival', () => {
    const a = new Ally();
    a.state = 'down';
    a.body.position.set(...bay.at);
    const h = assault(a);
    h.tick(0);
    h.tick(CHARGE.retry);
    expect(h.signal.mock.calls).toEqual([['war:noBreacher']]);
    a.state = 'up';
    h.tick(2 * CHARGE.retry);
    expect(h.war.planting).toBe(true);
    h.war.clear();
    expect(a.scriptedGoal).toBeNull();
    expect(h.war.planting).toBe(false);
  });

  it('mirrors the moving Bailiff and the countdown on a guest without running another charge', () => {
    const h = assault();
    h.war.clear();
    const point = new THREE.Vector3(...bay.at);
    h.war.showCharge(point, -2);
    expect(h.war.planting).toBe(false);
    h.war.showCharge(point, 3);
    expect(h.war.planting).toBe(true);
    expect(h.follow).toHaveBeenLastCalledWith(expect.anything(), expect.stringContaining('STAND CLEAR'), expect.any(String), false, true);
    h.war.showCharge(point, -1);
    expect(h.war.planting).toBe(false);
    expect(h.off).toHaveBeenCalledTimes(2);
    expect(h.explode).not.toHaveBeenCalled();
  });

  it('points at the painted bay first, then takes the nearest actual opening on this wall', () => {
    const piece = (x: number, z = 50, stage = 'breached') => ({ kind: 'wall', spec: { x, z }, stage }) as unknown as Structure;
    const pieces = [piece(55, 50, 'intact'), piece(56, 45), piece(45), piece(100)];
    expect(portTurn('wall', new THREE.Vector3())?.at[0]).toBe(bay.at[0]);
    expect(marketEntry(55, pieces).at[0]).toBe(45);
    expect(marketEntry(56, pieces)).toBe(marketEntry(55, pieces));
    expect(marketEntry(92, pieces).at[0]).toBe(100);
  });
});
