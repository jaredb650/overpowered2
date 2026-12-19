/**
 * Verifies every new parkour sound cue and seamless friction loop in MovementFeedback:
 * - Each move plays its dedicated parkour sound once per event/step (never every frame) and replaces borrowed synths.
 * - Body-layer cues obey `?moveanim=0` (`ANIM.enabled = false`).
 * - Both seamless loops (`parkour_wall_cling_loop`, `parkour_pipe_slide_loop`) stop on move end, death, menu/gameover, and reset.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG, lookup } from '../audio/catalog';
import type { AudioSystem, Ctx, LoopHandle, LoopOptions, PlayOptions, SurfaceKind } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { ANIM } from './moveAnim';
import { MovementFeedback } from './feedback';
import type { Player } from './Player';
import { MOVE } from './tuning';

interface RecordedPlay {
  id: string;
  options?: PlayOptions;
}

interface RecordedLoop {
  id: string;
  options?: LoopOptions;
  stopped: boolean;
  stopCalls: number;
  volumes: number[];
  pitches: number[];
  handle: LoopHandle;
}

function makeFakeAudio() {
  const plays: RecordedPlay[] = [];
  const loops: RecordedLoop[] = [];
  const audio: AudioSystem = {
    unlock() {},
    play(id: string, options?: PlayOptions) {
      plays.push({ id, options: options ? { ...options } : undefined });
    },
    playOneOf(ids: readonly string[], options?: PlayOptions) {
      if (ids.length > 0) plays.push({ id: ids[0]!, options: options ? { ...options } : undefined });
    },
    startLoop(id: string, options?: LoopOptions): LoopHandle {
      const rec: RecordedLoop = {
        id,
        options: options ? { ...options } : undefined,
        stopped: false,
        stopCalls: 0,
        volumes: options?.volume !== undefined ? [options.volume] : [],
        pitches: options?.pitch !== undefined ? [options.pitch] : [],
        handle: null as unknown as LoopHandle,
      };
      const handle: LoopHandle = {
        get alive() { return !rec.stopped; },
        setVolume(v: number) { rec.volumes.push(v); },
        setPitch(p: number) { rec.pitches.push(p); },
        setPosition() {},
        stop() {
          rec.stopped = true;
          rec.stopCalls++;
        },
      };
      rec.handle = handle;
      loops.push(rec);
      return handle;
    },
    setListener() {},
    music() {},
    setVolumes() {},
    layer() {},
    duck() {},
    has(id: string) { return lookup(id) !== undefined; },
    update() {},
    reset() {},
  };
  return { audio, plays, loops };
}

function makeFakePlayer() {
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const eye = new THREE.Vector3(0, 1.65, 0);
  const wallNormal = new THREE.Vector3(0, 0, 1);
  const pipeNormal = new THREE.Vector3(1, 0, 0);
  const player = {
    position: pos,
    velocity: vel,
    eye,
    yaw: 0,
    health: 100,
    maxHealth: 100,
    alive: true,
    grounded: true,
    sliding: false,
    crouched: false,
    wallRunning: false,
    wallSide: 0,
    wallFatigue: 0,
    wallSurface: 'metal',
    wallNormal,
    groundSurface: 'concrete' as SurfaceKind,
    stridePhase: 0,
    speed: 0,
    mantling: false,
    vaulting: false,
    dashing: false,
    boosting: false,
    jetting: false,
    jetFuel: 1,
    climbing: false,
    climbProgress: 0,
    clinging: false,
    hanging: false,
    peekAmount: 0,
    hangShimmy: 0,
    pipeClimbing: false,
    pipeVy: 0,
    pipeNormal,
    parked: false,
    dropAssassinating: false,
    dropKind: 'slam' as 'blade' | 'slam',
  };
  return player;
}

function makeHarness() {
  const ctx: Ctx = makeCtx();
  const fakeAudio = makeFakeAudio();
  ctx.audio = fakeAudio.audio;
  const player = makeFakePlayer();
  const fb = new MovementFeedback(ctx, player as unknown as Player);
  fb.init();
  const step = (n = 1, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) fb.update(dt);
  };
  const clear = () => {
    fakeAudio.plays.length = 0;
  };
  return { ctx, player, fb, step, clear, ...fakeAudio };
}

describe('parkour sounds', () => {
  it('lets wet soles lift in pitch and fade after a pool, without overlapping the authored action', () => {
    const { ctx, player, plays } = makeHarness();
    const emit = (load: number, inPool = false, sliding = false) => {
      ctx.events.emit('player:wetStep', { load, inPool, left: false, sliding });
    };
    ctx.time.elapsed = 0;
    emit(1, true);
    player.speed = MOVE.runSpeed;
    player.wallRunning = true;
    emit(1, true);
    player.wallRunning = false;
    const action = { enemy: {} as never, kind: 'test' };
    ctx.events.emit('execution:start', action);
    emit(1, true);
    ctx.events.emit('execution:end', { ...action, aborted: true });
    expect(plays).toHaveLength(0);
    emit(1, true);
    emit(1);
    ctx.time.elapsed = 0.28;
    emit(0.5);
    ctx.time.elapsed = 0.58;
    emit(1, true, true);
    expect(plays.map(p => p.id)).toEqual(['wet_squelch', 'wet_squelch', 'wet_squelch']);
    const [pool, tread, slide] = plays.map(p => p.options!);
    expect(pool!.volume).toBeGreaterThan(tread!.volume!);
    expect(pool!.pitch).toBeLessThan(tread!.pitch!);
    expect(slide!.duration).toBeGreaterThan(pool!.duration!);
    expect(tread).toMatchObject({ pitchJitter: 0, variant: 2 });
  });
  it('registers all 16 parkour cues, rotating groups, and files on disk', () => {
    const ids = [
      'parkour_wall_climb', 'parkour_wall_cling_loop',
      'parkour_ledge_grab', 'parkour_ledge_shimmy', 'parkour_ledge_peek', 'parkour_ledge_release', 'parkour_ledge_leap',
      'parkour_pipe_grab', 'parkour_pipe_climb', 'parkour_pipe_slide_loop', 'parkour_pipe_slide_stop', 'parkour_pipe_kickoff',
      'parkour_springboard',
      'parkour_drop_dive', 'parkour_drop_blade', 'parkour_drop_slam',
    ];
    for (const id of ids) {
      expect(lookup(id), id).toBeDefined();
    }
    for (const grp of ['parkour_wall_climb', 'parkour_ledge_shimmy', 'parkour_pipe_climb']) {
      const def = CATALOG.get(grp)!;
      expect(def.kind).toBe('group');
      expect(def.rotate).toBe(true);
      expect(def.members?.length).toBe(3);
      for (const m of def.members!) {
        const md = CATALOG.get(m)!;
        expect(md.file).toBeTruthy();
        expect(statSync(join(__dirname, '../../public/audio/sfx', md.file!)).size).toBeGreaterThan(1000);
      }
    }
    for (const lp of ['parkour_wall_cling_loop', 'parkour_pipe_slide_loop']) {
      const def = CATALOG.get(lp)!;
      expect(def.loop).toBe(true);
      expect(statSync(join(__dirname, '../../public/audio/sfx', def.file!)).size).toBeGreaterThan(1000);
    }
  });

  it('sounds the trailing hand on either wall, warns once, and cancels a cut-short plant', () => {
    const { ctx, player, step, plays, clear } = makeHarness();
    player.grounded = false;
    for (const side of [-1, 1]) {
      player.wallRunning = true;
      player.wallSide = side;
      player.wallFatigue = 0;
      ctx.events.emit('player:wallrun', { active: true });
      step(3);
      expect(plays.map(p => p.id)).toEqual(['wallrun_start']);
      step(8);
      player.stridePhase++;
      player.wallFatigue = 0.5;
      step(20);
      expect(plays.map(p => p.id)).toEqual(['wallrun_start', 'hand_plant_synth', 'footstep_metal_synth', 'wallrun_slip']);
      clear();
    }
    ctx.events.emit('player:wallrun', { active: true });
    ctx.events.emit('player:wallrun', { active: false });
    player.wallRunning = false;
    step(15);
    expect(plays.map(p => p.id)).toEqual(['wallrun_start']);
  });

  it('keeps the wall kick and its scuff distinct from recorded ground steps', () => {
    const { ctx, player, step, plays } = makeHarness();
    ctx.events.emit('player:jumped', { double: false, wall: true });
    player.grounded = true;
    player.groundSurface = 'metal';
    player.stridePhase++;
    step(1);
    expect(plays.map(p => p.id)).toEqual(['wall_kick', 'boot_scuff_synth', 'footstep_metal']);
  });

  it('keeps the slide jump distinct and leaves the slam impact to its own sound', () => {
    const { ctx, step, plays, player } = makeHarness();
    ctx.events.emit('player:slide', { active: false });
    player.grounded = false;
    ctx.events.emit('player:jumped', { double: false });
    step(2);
    ctx.events.emit('player:landed', { impact: 45, slam: true });
    expect(plays.map(o => o.id)).toEqual(['slide_jump']);
    expect(lookup('slide_jump')?.kind).toBe('sample');
  });

  it('plays wall climb once per pull step (3 pulls, not every frame)', () => {
    const { player, step, plays } = makeHarness();
    player.grounded = false;
    player.climbing = true;
    const steps = 30;
    for (let i = 0; i < steps; i++) {
      player.climbProgress = i / (steps - 1);
      step(1, MOVE.climbTime / steps);
    }
    const climbPlays = plays.filter(p => p.id === 'parkour_wall_climb');
    expect(climbPlays.length).toBe(MOVE.climbSteps);
    expect(climbPlays[0]!.options!.pitch!).toBeLessThan(climbPlays[2]!.options!.pitch!);
  });

  it('plays ledge grab, shimmy, peek up/duck, release, and leaps once each without borrowed synths', () => {
    const { ctx, player, step, clear, plays } = makeHarness();
    player.grounded = false;

    // Ledge grab: fires once across multiple hanging frames.
    player.hanging = true;
    step(10);
    expect(plays.filter(p => p.id === 'parkour_ledge_grab')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'hand_plant')).toHaveLength(0);
    clear();

    // Ledge shimmy: 1.2 m shimmied -> fires twice (every 0.55 m), not every frame.
    player.hangShimmy = 3.2;
    step(23, 1 / 60); // 3.2 * 23/60 = 1.227 m -> 2 steps
    expect(plays.filter(p => p.id === 'parkour_ledge_shimmy')).toHaveLength(2);
    expect(plays.filter(p => p.id === 'boot_scuff')).toHaveLength(0);
    player.hangShimmy = 0;
    clear();

    // Ledge peek up and duck: once up, once down, never while held.
    player.peekAmount = 0.6;
    step(10);
    expect(plays.filter(p => p.id === 'parkour_ledge_peek')).toHaveLength(1);
    const upPitch = plays[0]!.options!.pitch!;
    player.peekAmount = 0.1;
    step(10);
    const peekPlays = plays.filter(p => p.id === 'parkour_ledge_peek');
    expect(peekPlays).toHaveLength(2);
    expect(peekPlays[1]!.options!.pitch!).toBeLessThan(upPitch);
    clear();

    // Plain release: fires once.
    player.hanging = false;
    step(5);
    expect(plays.filter(p => p.id === 'parkour_ledge_release')).toHaveLength(1);
    clear();

    // Re-grab then leap off ledge: plays parkour_ledge_leap, no wall_kick/boot_scuff, no double release.
    player.hanging = true;
    step(2);
    clear();
    player.hanging = false;
    ctx.events.emit('player:jumped', { double: false, wall: true, ledge: 'up' });
    step(2);
    expect(plays.filter(p => p.id === 'parkour_ledge_leap')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'parkour_ledge_release')).toHaveLength(0);
    expect(plays.filter(p => p.id === 'wall_kick' || p.id === 'boot_scuff')).toHaveLength(0);
  });

  it('plays pipe grab, climb pulls, orbit shifts, slide loop + stop, and kick-off once each', () => {
    const { ctx, player, step, clear, plays, loops } = makeHarness();
    player.grounded = false;

    // Pipe grab
    player.pipeClimbing = true;
    step(8);
    expect(plays.filter(p => p.id === 'parkour_pipe_grab')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'hand_plant')).toHaveLength(0);
    clear();

    // Pipe climb upward: ~1.2 m -> 2 pulls, no boot_scuff.
    player.pipeVy = MOVE.pipeClimbSpeed; // 5 m/s
    step(15, 1 / 60); // 1.25 m -> 2 pulls
    expect(plays.filter(p => p.id === 'parkour_pipe_climb')).toHaveLength(2);
    expect(plays.filter(p => p.id === 'boot_scuff')).toHaveLength(0);
    player.pipeVy = 0;
    clear();

    // Pipe orbit: rotate pipeNormal by ~1.5 rad -> 1 subtle grip sound.
    for (let i = 1; i <= 15; i++) {
      const a = (i / 15) * 1.5;
      player.pipeNormal.set(Math.cos(a), 0, Math.sin(a));
      step(1);
    }
    expect(plays.filter(p => p.id === 'parkour_pipe_climb')).toHaveLength(1);
    clear();

    // Pipe slide (S slow -> Crouch fast): starts ONE loop, raises volume/pitch, stops + plays stop sound on brake.
    player.pipeVy = -MOVE.pipeSlideSpeed;
    step(10, 1 / 60);
    expect(loops.filter(l => l.id === 'parkour_pipe_slide_loop')).toHaveLength(1);
    const slideLoop = loops[0]!;
    expect(slideLoop.stopped).toBe(false);
    const slowVol = slideLoop.volumes[slideLoop.volumes.length - 1]!;
    const slowPitch = slideLoop.pitches[slideLoop.pitches.length - 1]!;

    player.pipeVy = -MOVE.pipeFastSlide;
    step(5, 1 / 60);
    expect(loops.filter(l => l.id === 'parkour_pipe_slide_loop')).toHaveLength(1);
    expect(slideLoop.volumes[slideLoop.volumes.length - 1]!).toBeGreaterThan(slowVol);
    expect(slideLoop.pitches[slideLoop.pitches.length - 1]!).toBeGreaterThan(slowPitch);
    expect(plays.filter(p => p.id === 'gear_rustle')).toHaveLength(0);

    // Brake on pipe -> loop stops, parkour_pipe_slide_stop plays once.
    player.pipeVy = 0;
    step(5, 1 / 60);
    expect(slideLoop.stopped).toBe(true);
    expect(plays.filter(p => p.id === 'parkour_pipe_slide_stop')).toHaveLength(1);
    clear();

    // Pipe kick-off jump -> parkour_pipe_kickoff once, no wall_kick/boot_scuff.
    player.pipeClimbing = false;
    ctx.events.emit('player:jumped', { double: false, wall: true, pipe: true });
    step(2);
    expect(plays.filter(p => p.id === 'parkour_pipe_kickoff')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'wall_kick' || p.id === 'boot_scuff')).toHaveLength(0);
  });

  it('plays springboard and air assassination dive + blade/slam finishers replacing borrowed sounds', () => {
    const { ctx, player, step, clear, plays } = makeHarness();

    // Springboard
    ctx.events.emit('player:jumped', { double: false, spring: true });
    expect(plays.filter(p => p.id === 'parkour_springboard')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'player_jump' || p.id === 'boot_scuff')).toHaveLength(0);
    clear();

    // Air assassination dive: replaces slam_start and gear_rustle with parkour_drop_dive once.
    player.dropAssassinating = true;
    ctx.events.emit('player:slamstart', { position: player.position });
    step(8);
    expect(plays.filter(p => p.id === 'parkour_drop_dive')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'slam_start' || p.id === 'gear_rustle')).toHaveLength(0);
    player.dropAssassinating = false;
    step(1);
    clear();

    // Normal ground slam still plays slam_start.
    ctx.events.emit('player:slamstart', { position: player.position });
    expect(plays.filter(p => p.id === 'slam_start')).toHaveLength(1);
    clear();

    // Blade finisher
    ctx.events.emit('player:dropkill', { kind: 'blade', position: new THREE.Vector3(1, 0, 2), fall: 6, targetUid: 1 });
    expect(plays.filter(p => p.id === 'parkour_drop_blade')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'sword_hit2' || p.id === 'wet_squelch' || p.id === 'land_hard' || p.id === 'hand_plant')).toHaveLength(0);
    clear();

    // Slam finisher
    ctx.events.emit('player:dropkill', { kind: 'slam', position: new THREE.Vector3(1, 0, 2), fall: 6, targetUid: 2 });
    expect(plays.filter(p => p.id === 'parkour_drop_slam')).toHaveLength(1);
    expect(plays.filter(p => p.id === 'slam_impact' || p.id === 'land_hard' || p.id === 'hand_plant')).toHaveLength(0);
  });

  it('leaves the impact sounds to the aerial scene during the pin', () => {
    const { ctx, player, plays } = makeHarness();
    player.parked = true;
    for (const kind of ['blade', 'slam'] as const) {
      ctx.events.emit('player:dropkill', { kind, position: player.position, fall: 6, targetUid: 1 });
    }
    expect(plays).toEqual([]);
  });

  it('respects ?moveanim=0 (ANIM.enabled = false) for body-layer parkour sounds', () => {
    const { player, step, plays } = makeHarness();
    const prev = ANIM.enabled;
    ANIM.enabled = false;
    try {
      player.grounded = false;
      player.climbing = true;
      player.climbProgress = 0.5;
      step(2);
      player.climbing = false;
      player.hanging = true;
      player.peekAmount = 0.8;
      player.hangShimmy = 4;
      step(20);
      player.hanging = false;
      step(2);
      player.pipeClimbing = true;
      player.pipeVy = 5;
      step(20);
      expect(plays.filter(p => p.id.startsWith('parkour_'))).toHaveLength(0);
    } finally {
      ANIM.enabled = prev;
    }
  });

  it('stops both wall-cling and pipe-slide loops on move end, death, reset, and menu', () => {
    // 1. Move end
    {
      const { player, step, loops } = makeHarness();
      player.clinging = true;
      player.velocity.y = -2;
      step(4);
      expect(loops.filter(l => l.id === 'parkour_wall_cling_loop')).toHaveLength(1);
      expect(loops[0]!.stopped).toBe(false);
      player.clinging = false;
      step(1);
      expect(loops[0]!.stopped).toBe(true);
    }

    // 2. Death (player:died event + !alive)
    {
      const { ctx, player, step, loops } = makeHarness();
      player.clinging = true;
      player.velocity.y = -2.5;
      player.pipeClimbing = true;
      player.pipeVy = -MOVE.pipeFastSlide;
      step(4);
      expect(loops).toHaveLength(2);
      expect(loops.every(l => !l.stopped)).toBe(true);
      player.alive = false;
      ctx.events.emit('player:died', { source: 'test' });
      expect(loops.every(l => l.stopped)).toBe(true);
      step(4);
      expect(loops).toHaveLength(2); // never restarted while dead
    }

    // 3. Reset
    {
      const { player, fb, step, loops } = makeHarness();
      player.clinging = true;
      player.velocity.y = -2.5;
      player.pipeClimbing = true;
      player.pipeVy = -MOVE.pipeSlideSpeed;
      step(4);
      expect(loops.every(l => !l.stopped)).toBe(true);
      fb.reset();
      expect(loops.every(l => l.stopped)).toBe(true);
    }

    // 4. Menu / gameover state transition
    {
      const { ctx, player, step, loops } = makeHarness();
      player.clinging = true;
      player.velocity.y = -2.5;
      player.pipeClimbing = true;
      player.pipeVy = -MOVE.pipeFastSlide;
      step(4);
      expect(loops.every(l => !l.stopped)).toBe(true);
      ctx.events.emit('game:state', { from: 'playing', to: 'menu' });
      expect(loops.every(l => l.stopped)).toBe(true);
    }
  });
});
