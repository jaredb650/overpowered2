import { describe, expect, it } from 'vitest';
import { UNDO_TRANSIENT_S, lookup } from '../../audio/catalog';
import type { AudioPlayHandle, AudioSystem, Ctx, PlayOptions } from '../../core/contracts';
import { makeCtx } from '../../sandbox/harness';
import {
  KNEE_COOLDOWN_S, KNEE_COOP_UNDO_AT_S, KNEE_HOLD_S, KNEE_SLOW_SCALE, KNEE_UNDO_AT_S, KneeBeat,
} from './kneeBeat';

interface PlayRec {
  id: string;
  at: number;
  options: PlayOptions;
  tracked: boolean;
  stopped: boolean;
}

function makeRig(opts: { coop?: boolean; audioClock?: boolean } = {}) {
  let audioNow = 10;
  const plays: PlayRec[] = [];
  const audio: Partial<AudioSystem> = {
    play: (id: string, options: PlayOptions = {}) => {
      plays.push({ id, at: audioNow, options, tracked: false, stopped: false });
    },
  };
  if (opts.audioClock !== false) {
    audio.clock = () => audioNow;
    audio.playTracked = (id: string, options: PlayOptions = {}): AudioPlayHandle => {
      const rec: PlayRec = { id, at: audioNow, options, tracked: true, stopped: false };
      plays.push(rec);
      return {
        startedAt: audioNow + (options.delay ?? 0),
        stop: () => { rec.stopped = true; },
      };
    };
  }
  const player = { alive: true, parked: false };
  const ctx = makeCtx({
    audio: audio as AudioSystem,
    player: player as unknown as Ctx['player'],
    coop: opts.coop ? ({ hosting: true } as unknown as Ctx['coop']) : undefined,
  });
  const beat = new KneeBeat(ctx);
  let realT = 0;
  const step = (dt = 1 / 60) => {
    realT += dt;
    audioNow += dt;
    ctx.time.tick(dt);
    beat.update(ctx.time.realDt);
  };
  return {
    ctx,
    player,
    beat,
    plays,
    step,
    get realT() { return realT; },
    get audioNow() { return audioNow; },
    setAudioNow(v: number) { audioNow = v; },
  };
}

describe('flying-knee slow-motion beat (KneeBeat)', () => {
  it('snaps world scale and playerDt to 0.01 within one frame on contact and plays knee_first_hit 2D exempt', () => {
    expect(KNEE_SLOW_SCALE).toBe(0.01);
    const r = makeRig();
    r.step(1 / 60);
    expect(r.ctx.time.scale).toBe(1);

    const replacedHitStop = r.beat.onContact();
    expect(replacedHitStop).toBe(true);
    // Snaps immediately on the contact frame (0 frames of lag) and stays 0.01 on the next tick.
    expect(r.ctx.time.scale).toBeCloseTo(0.01, 6);
    expect(r.ctx.time.slowmo).toBeCloseTo(0.01, 6);
    expect(r.ctx.time.dt).toBeCloseTo((1 / 60) * 0.01, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo((1 / 60) * 0.01, 6);

    r.step(1 / 60);
    expect(r.ctx.time.scale).toBeCloseTo(0.01, 6);
    expect(r.ctx.time.slowmo).toBeCloseTo(0.01, 6);
    expect(r.ctx.time.dt).toBeCloseTo((1 / 60) * 0.01, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo((1 / 60) * 0.01, 6);

    expect(r.plays).toHaveLength(1);
    expect(r.plays[0]!.id).toBe('knee_first_hit');
    expect(r.plays[0]!.options.position).toBeUndefined();
    expect(r.plays[0]!.options.unaffectedByTime).toBe(true);
    expect(lookup('knee_first_hit')?.exempt).toBe(true);
    expect(lookup('knee_slowmo_undo')?.exempt).toBe(true);
    expect(lookup('knee_land')?.id).toBe('knee_first_hit');
  });

  it('holds world and player at 0.01x, starts knee_slowmo_undo at 1.5 - UNDO_TRANSIENT_S, and snaps to 1.0 at 1.5 s ± 1 frame (AudioContext clock)', () => {
    const r = makeRig({ audioClock: true });
    const dt = 1 / 60;
    r.step(dt);
    const contactT = r.realT;
    const elapsedAtContact = r.ctx.time.elapsed;
    const playerElapsedAtContact = r.ctx.time.playerElapsed;
    r.beat.onContact();

    let undoAt = -1;
    let releaseAt = -1;
    let heldFrames = 0;
    for (let i = 0; i < 150; i++) {
      r.step(dt);
      const t = r.realT - contactT;
      if (undoAt < 0 && r.plays.some(p => p.id === 'knee_slowmo_undo')) undoAt = t;
      if (releaseAt < 0) {
        if (r.ctx.time.scale >= 0.999) {
          releaseAt = t;
          // On the release frame, both world and player snap directly to 1.0 (no ramp).
          expect(r.ctx.time.scale).toBe(1);
          expect(r.ctx.time.slowmo).toBe(1);
          expect(r.ctx.time.dt).toBeCloseTo(dt, 6);
          expect(r.ctx.time.playerDt).toBeCloseTo(dt, 6);
        } else {
          // Every frame during the hold runs world and player at 0.01x.
          heldFrames++;
          expect(r.ctx.time.scale).toBeCloseTo(0.01, 6);
          expect(r.ctx.time.slowmo).toBeCloseTo(0.01, 6);
          expect(r.ctx.time.dt).toBeCloseTo(dt * 0.01, 6);
          expect(r.ctx.time.playerDt).toBeCloseTo(dt * 0.01, 6);
        }
      }
    }

    expect(heldFrames).toBeGreaterThanOrEqual(88);
    expect(undoAt).toBeGreaterThanOrEqual(KNEE_UNDO_AT_S - 1e-6);
    expect(undoAt).toBeLessThanOrEqual(KNEE_UNDO_AT_S + dt + 1e-6);
    expect(Math.abs(releaseAt - KNEE_HOLD_S)).toBeLessThanOrEqual(dt + 1e-6);
    // Elapsed world & player time during the hold is ~1% of real time, then normal 1.0x after release.
    const postReleaseFrames = 150 - heldFrames - 1;
    const expectedWorldAdvance = (heldFrames + 1) * dt * 0.01 + postReleaseFrames * dt;
    expect(r.ctx.time.elapsed - elapsedAtContact).toBeCloseTo(expectedWorldAdvance, 4);
    expect(r.ctx.time.playerElapsed - playerElapsedAtContact).toBeCloseTo(expectedWorldAdvance, 4);
    // Audio clock driven: undo sound started via playTracked and released on startedAt + UNDO_TRANSIENT_S.
    const undo = r.plays.find(p => p.id === 'knee_slowmo_undo')!;
    expect(undo.tracked).toBe(true);
    expect(r.ctx.time.scale).toBe(1);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt, 6);
  });

  it('times release accurately from the audio clock even when AudioContext drifts vs frame count', () => {
    const r = makeRig({ audioClock: true });
    const dt = 1 / 60;
    r.step(dt);
    r.beat.onContact();
    // Advance until undo starts.
    while (!r.plays.some(p => p.id === 'knee_slowmo_undo')) r.step(dt);
    const undo = r.plays.find(p => p.id === 'knee_slowmo_undo')!;
    const targetAudio = undo.at + UNDO_TRANSIENT_S;

    // Hold audio clock 25 ms before transient: even after extra frames, release waits for the audio clock.
    r.setAudioNow(targetAudio - 0.025);
    r.ctx.time.tick(dt);
    r.beat.update(dt);
    expect(r.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);

    // Jump audio clock to the exact transient: releases immediately on that frame!
    r.setAudioNow(targetAudio);
    r.ctx.time.tick(dt);
    r.beat.update(dt);
    expect(r.ctx.time.scale).toBe(1);
  });

  it('also lands within ±1 frame on realDt fallback when no Web Audio clock is available', () => {
    const r = makeRig({ audioClock: false });
    const dt = 1 / 60;
    r.step(dt);
    const contactT = r.realT;
    r.beat.onContact();

    let undoAt = -1;
    let releaseAt = -1;
    for (let i = 0; i < 150; i++) {
      r.step(dt);
      const t = r.realT - contactT;
      if (undoAt < 0 && r.plays.some(p => p.id === 'knee_slowmo_undo')) undoAt = t;
      if (releaseAt < 0 && r.ctx.time.scale >= 0.999) releaseAt = t;
    }

    expect(undoAt).toBeGreaterThanOrEqual(KNEE_UNDO_AT_S - 1e-6);
    expect(undoAt).toBeLessThanOrEqual(KNEE_UNDO_AT_S + dt + 1e-6);
    expect(Math.abs(releaseAt - KNEE_HOLD_S)).toBeLessThanOrEqual(dt + 1e-6);
  });

  it('does not trigger slow-mo in co-op, and plays knee_first_hit + delayed knee_slowmo_undo for the kicker', () => {
    const r = makeRig({ coop: true });
    const dt = 1 / 60;
    r.step(dt);
    const replaced = r.beat.onContact();
    expect(replaced).toBe(false);
    expect(r.beat.active).toBe(false);
    expect(r.ctx.time.scale).toBe(1);
    r.step(dt);
    expect(r.ctx.time.scale).toBe(1);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt, 6);

    expect(r.plays.map(p => p.id)).toEqual(['knee_first_hit', 'knee_slowmo_undo']);
    expect(r.plays[1]!.options.delay).toBeCloseTo(KNEE_COOP_UNDO_AT_S - UNDO_TRANSIENT_S, 6);
  });

  it('does not re-trigger during the hold or within 0.3 s after release, then allows a new beat after 0.3 s', () => {
    const r = makeRig();
    const dt = 1 / 60;
    r.step(dt);
    r.beat.onContact();
    expect(r.plays.filter(p => p.id === 'knee_first_hit')).toHaveLength(1);

    // Mid-hold re-hit at 0.5 s: ignored, does not restart hold or replay knee_first_hit.
    for (let i = 0; i < 30; i++) r.step(dt);
    r.beat.onContact();
    expect(r.plays.filter(p => p.id === 'knee_first_hit')).toHaveLength(1);

    // Finish original hold (~1.0 s more).
    for (let i = 0; i < 62; i++) r.step(dt);
    expect(r.beat.active).toBe(false);
    expect(r.ctx.time.scale).toBe(1);

    // Hit 0.15 s after release (inside 0.3 s cooldown): ignored.
    for (let i = 0; i < 9; i++) r.step(dt);
    expect(r.beat.onContact()).toBe(false);
    expect(r.beat.active).toBe(false);
    expect(r.ctx.time.scale).toBe(1);
    expect(r.plays.filter(p => p.id === 'knee_first_hit')).toHaveLength(1);

    // Wait past the 0.3 s cooldown: next flying knee starts a fresh beat.
    for (let i = 0; i < Math.ceil(KNEE_COOLDOWN_S * 60); i++) r.step(dt);
    expect(r.beat.onContact()).toBe(true);
    expect(r.beat.active).toBe(true);
    expect(r.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);
    expect(r.plays.filter(p => p.id === 'knee_first_hit')).toHaveLength(2);
  });

  it('snaps time back to 1.0 immediately and stops knee_slowmo_undo on player death or cutscene start', () => {
    // 1. Death during the undoing phase (while knee_slowmo_undo is playing).
    const r1 = makeRig();
    const dt = 1 / 60;
    r1.step(dt);
    r1.beat.onContact();
    while (!r1.plays.some(p => p.id === 'knee_slowmo_undo')) r1.step(dt);
    expect(r1.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);
    const undo1 = r1.plays.find(p => p.id === 'knee_slowmo_undo')!;
    expect(undo1.stopped).toBe(false);

    r1.player.alive = false;
    r1.ctx.events.emit('player:died', { source: 'enemy' });
    expect(r1.beat.active).toBe(false);
    expect(r1.ctx.time.scale).toBe(1);
    expect(undo1.stopped).toBe(true);
    r1.step(dt);
    expect(r1.ctx.time.scale).toBe(1);

    // 2. Cutscene starts during the hold (player parked).
    const r2 = makeRig();
    r2.step(dt);
    r2.beat.onContact();
    while (!r2.plays.some(p => p.id === 'knee_slowmo_undo')) r2.step(dt);
    const undo2 = r2.plays.find(p => p.id === 'knee_slowmo_undo')!;
    r2.player.parked = true;
    r2.step(dt);
    expect(r2.beat.active).toBe(false);
    expect(r2.ctx.time.scale).toBe(1);
    expect(undo2.stopped).toBe(true);
  });

  it('takes over while Focus is active and hands cleanly back to Focus scale afterwards', () => {
    const r = makeRig();
    const dt = 1 / 60;
    // Focus brain chip is active at 0.35x (world slowed, playerDt stays full speed).
    r.ctx.time.pushScale('focus', 0.35, 0, 0.25);
    r.step(dt);
    expect(r.ctx.time.scale).toBeCloseTo(0.35, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt, 6);

    // Flying knee lands: snaps BOTH world and playerDt to 0.01x.
    r.beat.onContact();
    expect(r.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt * KNEE_SLOW_SCALE, 6);
    r.step(dt);
    expect(r.ctx.time.scale).toBeCloseTo(KNEE_SLOW_SCALE, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt * KNEE_SLOW_SCALE, 6);

    // Run through the full 1.5 s beat until release: Focus (0.35x world, 1.0x playerDt) is restored!
    for (let i = 0; i < 100; i++) r.step(dt);
    expect(r.beat.active).toBe(false);
    expect(r.ctx.time.scale).toBeCloseTo(0.35, 6);
    expect(r.ctx.time.slowmo).toBeCloseTo(0.35, 6);
    expect(r.ctx.time.playerDt).toBeCloseTo(dt, 6);

    // When Focus later ends, scale returns to 1.0.
    r.ctx.time.popScale('focus');
    for (let i = 0; i < 30; i++) r.step(dt);
    expect(r.ctx.time.scale).toBe(1);
  });
});
