import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ally } from '../../../../allies/ally';
import type { Ctx, DamageInfo } from '../../../../core/contracts';
import type { Enemy } from '../../../../enemies/Enemy';
import { CutscenePlayer } from '../../../cutscene';
import { MissionRunner } from '../../../runner';
import { FakeHost } from '../../../testkit';
import { SUMP_CALLS, SUMP_EXTRA_CALLS, SUMP_SECTIONS as S, SUMP_SIGNALS as SIG } from '../../ids';
import { sumpRimMission } from '../../missions/rim';
import type { SumpTiamatSector } from '../../tiamatSector';
import { LIP, LIP_CUES, LipFilm } from './film';
import type { LipBossRig } from './live';

const RIP = SUMP_CALLS.tiamatLeapRipJugg;
const film = sumpRimMission.cutscenes.lipDrop!;
const FILM_SECONDS = film.shots.reduce((sum, s) => sum + s.seconds, 0);

/** The script on its own: walks to the Lip and ticks until the film is asked for. */
function script() {
  const host = new FakeHost();
  host.feet = { x: -14, y: 0, z: 34 };
  const runner = new MissionRunner(sumpRimMission, host);
  const tick = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.05) runner.update(0.05);
  };
  const films = () => host.calls.filter(([name]) => name === RIP).length;
  const step = () => {
    host.feet = { x: 12, y: 0, z: 17 };
    tick(0.05);
  };
  runner.start(S.lipJuggernaut);
  return { host, runner, tick, films, step };
}

function body(uid: number, id: string, x: number, z: number): Enemy {
  const root = new THREE.Object3D();
  return {
    uid, id, alive: true, health: 2600, maxHealth: 2600, limbHp: new Map([['legL', 400]]), position: new THREE.Vector3(x, 0, z),
    velocity: new THREE.Vector3(), push: new THREE.Vector3(), moveTarget: new THREE.Vector3(), groundSampleAt: new THREE.Vector2(),
    attack: null, mode: 'flow', scriptedNpc: false, nonHostile: false, damageFilter: null, yaw: 0,
    char: { root, anim: { play: vi.fn() } },
  } as unknown as Enemy;
}

/** The actors, with a TIAMAT who only has to be asked. */
function yard() {
  const borer = body(1, 'juggernaut', 6, 12), doomed = body(2, 'juggernaut', 9, 14), husk = body(3, 'husk', 9, 15);
  const alive = [borer, doomed, husk];
  const player = { position: new THREE.Vector3(30, 0, 40), secondHeartHook: null as (() => boolean) | null, health: 30, maxHealth: 100, heal(n: number) { this.health = Math.min(this.maxHealth, this.health + n); } };
  const rig = { stage: vi.fn(), resume: vi.fn(), update: vi.fn(), dispose: vi.fn() } satisfies LipBossRig;
  const kill = (e: Enemy) => {
    e.alive = false;
    alive.splice(alive.indexOf(e), 1);
  };
  const tiamat = {
    position: new THREE.Vector3(), yaw: 0, radio: Object.create({ bark: () => 'said' }) as { bark(): string | null },
    dismiss: vi.fn(), triggerTaunt: vi.fn(), triggerJuggernautRip: vi.fn((e: Enemy) => kill(e)),
  };
  const sector = { tiamat, dropFromOrbit: vi.fn(), face: vi.fn(), startWatchStandoff: vi.fn() };
  const applyDamage = vi.fn((e: Enemy, d: DamageInfo) => {
    expect(e.damageFilter!(d)).toBe(true);
    kill(e);
  });
  const ctx = {
    player, gore: {}, world: { nav: { groundHeight: () => 0 } },
    enemies: { alive, w: { now: 10 }, applyDamage, spawn: vi.fn() },
  } as unknown as Ctx;
  const man = { state: 'up', inTransit: false, body: { position: new THREE.Vector3(), velocity: new THREE.Vector3(), yaw: 0 } } as unknown as Ally;
  const heard: string[] = [];
  let speaking = false;
  const it = new LipFilm(ctx, {
    sector: () => sector as unknown as SumpTiamatSector, borer: () => ({ enemy: borer, rig }), squad: () => [man], signal: s => heard.push(s), speaking: () => speaking,
  });
  it.guard(borer);
  it.guard(doomed);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.05) it.update(0.05);
  };
  const scene = () => ({
    borer: [borer.position.toArray(), borer.yaw, borer.damageFilter, borer.nonHostile], doomed: doomed.alive,
    husk: [husk.scriptedNpc, husk.nonHostile], tiamat: [tiamat.position.toArray(), tiamat.yaw, tiamat.radio.bark()], man: man.inTransit, health: player.health,
  });
  return { film: it, borer, doomed, husk, player, rig, tiamat, sector, man, heard, run, scene, say: (on: boolean) => { speaking = on; } };
}

const hit = (over: Partial<DamageInfo> = {}) => ({ amount: 20, type: 'bullet', source: 'harrow', ...over }) as DamageInfo;

describe('The Lip: the script round the film', () => {
  it('gives the player both Juggernauts for a moment, then plays the film once', () => {
    const { runner, host, tick, films, step } = script();
    expect(runner.spawned('lip_jugg_1') + runner.spawned('lip_jugg_2')).toBe(2);
    tick(3);
    step();
    tick(3);
    expect(films()).toBe(0);
    tick(0.5);
    expect(films()).toBe(1);
    expect(host.cutsceneDone).not.toBeNull();
    host.film.end(false);
    tick(3);
    expect(runner.beat?.id).toBe(S.lipDuel);
    expect(films()).toBe(1);
  });

  it('comes sooner once the player lands a hit, but never in the first second', () => {
    const { runner, tick, films, step } = script();
    step();
    runner.signal(SIG.lipHit);
    tick(1);
    expect(films()).toBe(0);
    tick(0.4);
    expect(films()).toBe(1);
  });

  it('plays at once on a hit that would have killed the player', () => {
    const { runner, tick, films, step } = script();
    step();
    runner.signal(SIG.lipSaved);
    tick(0.05);
    expect(films()).toBe(1);
  });

  it.each([true, false])('lays a rocket launcher for the duel only if the player has none (has one: %s)', has => {
    const { runner, host, tick } = script();
    host.ammo = has ? 4 : Infinity;
    runner.start(S.lipDuel);
    tick(0.5);
    expect(host.taken('rocket')).toBe(!has);
  });

  it.each([false, true])('restarts at the duel after a death, with no film and no second Juggernaut (skipped: %s)', skipped => {
    const { runner, host, tick, films, step } = script();
    step();
    tick(3.6);
    if (!skipped) runner.unitGone('lip_jugg_2', true, 'ally_tiamat_rip');
    host.film.end(skipped);
    tick(1);
    runner.down();
    host.calls.length = host.log.length = 0;
    runner.redeploy();
    tick(5);
    expect(runner.beat?.id).toBe(S.lipDuel);
    expect(films()).toBe(0);
    expect(host.cutsceneDone).toBeNull();
    expect(host.calls.map(([name]) => name)).toContain(SUMP_EXTRA_CALLS.lipDuel);
    expect(host.log).toContain('squad lip_jugg_1 1');
    expect(host.log.join()).not.toContain('lip_jugg_2');
    expect(runner.left('lip_jugg_1')).toBe(1);
  });

  it('starts at the duel when asked for by name', () => {
    const { runner, tick } = script();
    runner.start(S.lipDuel);
    tick(0.5);
    expect(runner.objectives.map(o => o.id)).toEqual(['kill_jugg_1']);
    runner.unitGone('lip_jugg_1', true, 'harrow');
    tick(0.1);
    expect(runner.objectives).toEqual([]);
  });
});

describe('The Lip: the actors', () => {
  it('holds both until the player is on the Lip, then lets them come', () => {
    const { film, borer, doomed, player, rig, run } = yard();
    run(1);
    expect([doomed.scriptedNpc, doomed.nonHostile, borer.nonHostile]).toEqual([true, true, true]);
    player.position.set(11, 0, 18);
    run(0.05);
    expect([doomed.scriptedNpc, doomed.nonHostile, borer.nonHostile]).toEqual([false, false, false]);
    expect(rig.resume).toHaveBeenCalledOnce();
    expect(film.running).toBe(false);
  });

  it('lets no weapon kill or maim either of them before the film', () => {
    const { borer, doomed, player, run, heard } = yard();
    player.position.set(11, 0, 18);
    run(0.05);
    for (const e of [borer, doomed]) {
      e.limbHp.set('legL', 12);
      expect(e.damageFilter!(hit())).toBe(true);
      expect(e.limbHp.get('legL')).toBe(400);
      expect(e.damageFilter!(hit({ type: 'explosive', source: 'rocket', amount: 900 }))).toBe(false);
      expect(e.damageFilter!(hit({ amount: 9999 }))).toBe(false);
      expect(e.damageFilter!(hit({ type: 'slash', source: 'sword' }))).toBe(false);
      e.health = e.maxHealth * 0.69;
      expect(e.damageFilter!(hit())).toBe(false);
    }
    expect(heard).toContain(SIG.lipHit);
  });

  it('turns the hit that would kill the player into the film, and only between the two', () => {
    const { film, player, run, heard } = yard();
    const secondHeart = vi.fn(() => false);
    player.secondHeartHook = secondHeart;
    run(1);
    expect(player.secondHeartHook()).toBe(false);
    player.position.set(11, 0, 18);
    run(0.05);
    expect(heard).toEqual([]);
    expect(player.secondHeartHook()).toBe(true);
    expect(heard).toEqual([SIG.lipSaved]);
    expect(secondHeart).toHaveBeenCalledOnce();
    film.start();
    film.settle();
    expect(player.secondHeartHook).toBe(secondHeart);
  });

  it('gives the hook back when the run is cleared before the film', () => {
    const { film, player, run } = yard();
    player.position.set(11, 0, 18);
    run(0.05);
    expect(player.secondHeartHook!()).toBe(true);
    film.clear();
    expect(player.secondHeartHook).toBeNull();
  });

  it('does not count the squad\'s fire as the player\'s', () => {
    const { borer, player, run, heard } = yard();
    player.position.set(11, 0, 18);
    run(0.05);
    borer.damageFilter!(hit({ source: 'ally_rifle' }));
    expect(heard).toEqual([]);
  });

  it('plays the drop, the tear and the turn once each, on the lines', () => {
    const { film, sector, tiamat, heard, run, husk, man } = yard();
    film.start();
    expect([husk.nonHostile, man.inTransit]).toEqual([true, true]);
    run(FILM_SECONDS);
    expect(sector.dropFromOrbit).toHaveBeenCalledOnce();
    expect(tiamat.triggerJuggernautRip).toHaveBeenCalledOnce();
    expect(heard).toEqual([SIG.lipDrop, SIG.tiamatRipDone]);
    expect(FILM_SECONDS).toBeGreaterThan(LIP_CUES.watch);
  });

  it('keeps TIAMAT in front of the camera until his line is over, whatever its recording runs to', () => {
    const { film, tiamat, run, say } = yard();
    film.start();
    say(true);
    run(LIP_CUES.watch + 2);
    expect(tiamat.position.toArray()).not.toEqual(LIP.watch.toArray());
    say(false);
    run(0.1);
    expect(tiamat.position.toArray()).toEqual(LIP.watch.toArray());
  });

  it('holds the shot he says it in until then, and not for ever', () => {
    const shots = sumpRimMission.cutscenes.lipDrop!.shots;
    const turn = shots.findIndex(shot => shot.untilSpoken);
    expect(turn).toBe(shots.length - 2);
    const until = shots.slice(0, turn + 1).reduce((sum, shot) => sum + shot.seconds, 0);
    let speaking = true;
    const nothing = () => {};
    const player = new CutscenePlayer({
      time: { dt: 0.05 }, input: { pressed: () => false }, events: { emit: nothing }, render: {}, hud: { seat: nothing },
      player: { park: nothing, unpark: nothing, position: new THREE.Vector3() }, weapons: { setHolstered: nothing },
      camera: { setSeat: nothing, setZoom: nothing, syncSeat: nothing },
    } as unknown as Ctx, { caption: nothing, curtain: nothing, lift: nothing, votes: nothing, isSpeaking: () => speaking } as never);
    const done = vi.fn();
    const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) player.update(0.05); };
    player.play(sumpRimMission.cutscenes.lipDrop!, done);
    run(until + 3);
    expect(done).not.toHaveBeenCalled();
    speaking = false;
    run(shots.at(-1)!.seconds - 0.2);
    expect(done).not.toHaveBeenCalled();
    run(0.4);
    expect(done).toHaveBeenCalledWith(false);
    speaking = true;
    player.play(sumpRimMission.cutscenes.lipDrop!, done);
    run(FILM_SECONDS + 5.5);
    expect(done).toHaveBeenCalledTimes(2);
  });

  it('leaves the same scene whether it ran out or was skipped at any point', () => {
    const whole = yard();
    whole.film.start();
    whole.run(FILM_SECONDS);
    whole.film.settle();
    const end = whole.scene();
    expect(end).toMatchObject({ doomed: false, husk: [false, false], man: false, health: 100 });
    expect(end.borer[0]).toEqual(LIP.borerAt.toArray());
    // He keeps his own barks to himself until the duel is over.
    expect(end.tiamat[2]).toBeNull();
    whole.film.unmute();
    expect(whole.tiamat.radio.bark()).toBe('said');
    for (const at of [0, 1, 3, 5.6, 8, 14]) {
      const cut = yard();
      cut.film.start();
      cut.run(at);
      cut.film.settle();
      expect(cut.scene(), `skipped at ${at}`).toEqual(end);
    }
  });
});
