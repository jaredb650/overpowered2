import { PerspectiveCamera, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { makeCtx } from '../sandbox/harness';
import { AudioEngine } from './AudioEngine';
import { lookup } from './catalog';
import { Voice, VoiceHandle } from './voices';

// AudioParam uses Web IDL float, which also rejects doubles that overflow on conversion.
function param() {
  let value = 1;
  const write = (v: number) => {
    if (!Number.isFinite(Math.fround(v))) throw new TypeError('Non-finite AudioParam');
    value = Math.fround(v);
  };
  return { get value() { return value; }, set value(v: number) { write(v); }, setTargetAtTime: write, setValueAtTime: write };
}
function fixture() {
  const point = () => ({ positionX: param(), positionY: param(), positionZ: param() });
  const listener = { ...point(), forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param() };
  const ac = {
    currentTime: 1, sampleRate: 48000, state: 'running', listener,
    createGain: () => ({ gain: param(), connect() {} }),
    createBiquadFilter: () => ({ frequency: param(), Q: param(), gain: param(), detune: param(), connect() {} }),
    createPanner: () => ({ ...point(), orientationX: param(), orientationY: param(), orientationZ: param(), connect() {} }),
  } as unknown as AudioContext;
  const camera = new PerspectiveCamera();
  const ctx = makeCtx();
  ctx.render = { camera } as typeof ctx.render;
  const audio = new AudioEngine(ctx);
  const voice = new Voice(ac, {} as AudioNode, {} as AudioNode, true, false, () => {});
  const rate = param();
  voice.source = { playbackRate: rate } as unknown as AudioBufferSourceNode;
  voice.soundId = 'liftdrone_rotor_loop';
  voice.def = lookup(voice.soundId)!;
  voice.gain = 1;
  voice.place(20, 1, 2);
  voice.anchor();
  const update = vi.fn();
  Object.assign(audio, { ac, mixer: { update }, pool3d: { all: [voice] }, zoneTimer: 1 });
  ctx.time.realDt = 1 / 60;
  const handle = new VoiceHandle(voice, 1, 0.02);
  return { audio, camera, time: ctx.time, listener, voice, rate, handle, update };
}

const ahead = new Vector3(0, 0, -1), up = new Vector3(0, 1, 0);

it('keeps the last good listener through an invalid combat pose and a paused camera fallback', () => {
  const { audio, camera, time, listener, voice, update } = fixture();
  const eye = new Vector3(1, 1, 2);
  audio.setListener(eye, ahead, up);
  audio.update();
  const level = voice.loudness;
  expect(level).toBeGreaterThan(0);
  audio.setListener(new Vector3(NaN, 2, 3), ahead, up);
  audio.update();
  expect(voice.loudness).toBe(level);
  expect(listener.positionY.value).toBe(1);
  voice.useDoppler = true;
  time.paused = true;
  time.frame += 4;
  camera.matrixWorld.elements[12] = NaN;
  audio.update();
  expect(voice.doppler).toBe(1);
  expect(voice.loudness).toBe(level);
  time.paused = false;
  audio.setListener(eye, ahead, new Vector3(0, Infinity, 0));
  audio.setListener(new Vector3(1e100, 0, 0), ahead, up);
  expect(audio.stats().invalid).toBe(4);
  audio.setListener(new Vector3(20, 1, 2), ahead, up);
  audio.update();
  expect(listener.positionX.value).toBe(20);
  expect(voice.loudness).toBe(1);
  expect(update).toHaveBeenCalledTimes(4);
});

it('rejects invalid loop updates without corrupting pitch glides, distance or the end clock', () => {
  const { voice, rate, handle } = fixture();
  voice.endsAt = 3;
  voice.applyDistance(0.5, 5000, 0.2, 0);
  for (const bad of [NaN, Infinity, 1e100]) {
    handle.setPosition(new Vector3(bad, 0, 0));
    handle.setPitch(bad, 0.1);
    voice.stepPitch(1 / 60, 0, 0, 0);
    voice.setRate(1);
    voice.setRate(bad);
    voice.applyDistance(bad, 4500, 0.2, 0.06);
    voice.applyDistance(0.25, 4500, bad, 0.06);
    expect([voice.x, voice.pitch, rate.value, voice.endsAt, voice.loudness, voice.dist!.gain.value])
      .toEqual([20, 1, 1, 3, 0.5, 0.5]);
  }
  handle.setPitch(2);
  voice.stepPitch(1 / 60, 0, 0, 0);
  voice.setRate(1);
  expect(rate.value).toBe(2);
  expect(voice.endsAt).toBe(2);
  voice.applyDistance(0.25, 4500, 0.1, 0.06);
  expect(voice.dist!.gain.value).toBe(0.25);
});
