/** The slide's scrape sounds only while the body touches the floor. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ctx, GameEvents } from '../core/contracts';
import { EventBus } from '../core/events';
import { MovementFeedback } from './feedback';
import type { Player } from './Player';

interface Voice { id: string; stopped: number | null }
let events: EventBus<GameEvents>;
let voices: Voice[];
let played: string[];
let p: Record<string, unknown> & { grounded: boolean; sliding: boolean; alive: boolean; dashing: boolean };
let fb: MovementFeedback;

const live = () => voices.filter(v => v.stopped === null && v.id === 'slide_ground').length;
const frames = (n: number) => { for (let i = 0; i < n; i++) fb.update(1 / 60); };
const startSlide = () => { p.sliding = true; events.emit('player:slide', { active: true }); };

beforeEach(() => {
  voices = [];
  played = [];
  events = new EventBus<GameEvents>();
  p = {
    grounded: true, sliding: false, alive: true, dashing: false, stridePhase: 0, health: 100, speed: 10, wallRunning: false,
    velocity: { length: () => 12 }, position: { x: 0, y: 0, z: 0 },
  } as never;
  const fn: unknown = new Proxy(function () {}, { get: () => fn, apply: () => undefined });
  const noop = fn;
  const audio = {
    play: (id: string) => { played.push(id); },
    playTracked: (id: string) => {
      const v: Voice = { id, stopped: null };
      voices.push(v);
      return { startedAt: 0, stop: (f = 0) => { v.stopped = f; } };
    },
    startLoop: () => ({ stop() {}, setPitch() {} }),
  };
  const ctx = { events, audio, render: noop, fx: noop, camera: noop, time: { elapsed: 0 }, contracts: undefined } as unknown as Ctx;
  fb = new MovementFeedback(ctx, p as unknown as Player);
  fb.init();
});

describe('slide sound', () => {
  it('a slide that stays on the ground plays once, and ends with the slide', () => {
    startSlide();
    frames(120);
    expect(voices).toHaveLength(1);
    expect(live()).toBe(1);
    p.sliding = false;
    events.emit('player:slide', { active: false });
    frames(2);
    expect(played).toContain('slide_stop');
    expect(live()).toBe(0); // standing up ends it: the recording outlasts the slide
  });

  it('a jump out of a slide fades the scrape and plays no skid', () => {
    startSlide();
    frames(10);
    p.sliding = false;
    events.emit('player:slide', { active: false }); // still grounded for this call
    p.grounded = false;
    events.emit('player:jumped', { double: false });
    frames(2);
    expect(live()).toBe(0);
    expect(voices[0]!.stopped).toBeGreaterThan(0);
    expect(played).not.toContain('slide_stop');
  });

  it('a dash out of a slide plays no skid either', () => {
    startSlide();
    frames(10);
    p.sliding = false;
    events.emit('player:slide', { active: false });
    p.dashing = true;
    frames(2);
    expect(played).not.toContain('slide_stop');
    expect(live()).toBe(0);
  });

  it('sliding off an edge stops the scrape, and landing in the same slide brings it back', () => {
    startSlide();
    frames(10);
    p.grounded = false;
    frames(2);
    expect(live()).toBe(1); // a bump or a stair: kept
    frames(10);
    expect(live()).toBe(0);
    p.grounded = true;
    frames(1);
    expect(live()).toBe(1);
    expect(voices).toHaveLength(2);
  });

  it('a one-frame loss of ground does not cut it', () => {
    startSlide();
    frames(5);
    p.grounded = false;
    frames(1);
    p.grounded = true;
    frames(30);
    expect(voices).toHaveLength(1);
    expect(live()).toBe(1);
  });

  it('the bracing hand sounds only if the feet are down', () => {
    startSlide();
    frames(10);
    expect(played).toContain('hand_plant');
    played.length = 0;
    startSlide();
    p.grounded = false;
    frames(12);
    expect(played).not.toContain('hand_plant');
  });

  it('death, reset and the menu stop it', () => {
    startSlide();
    frames(5);
    events.emit('player:died', { source: 'test' } as never);
    expect(live()).toBe(0);
    p.grounded = true;
    startSlide();
    expect(live()).toBe(1);
    fb.reset();
    expect(live()).toBe(0);
    startSlide();
    events.emit('game:state', { from: 'playing', to: 'menu' });
    expect(live()).toBe(0);
  });
});
