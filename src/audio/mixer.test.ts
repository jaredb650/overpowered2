import { expect, it } from 'vitest';
import { Mixer } from './mixer';

/** Synchronous automation targets for checking the mix independently of a browser's audio clock. */
function createMixer(): Mixer {
  const param = () => ({
    value: 1,
    setTargetAtTime(value: number) { this.value = value; },
  });
  const node = () => ({ connect() {} });
  return new Mixer({
    currentTime: 0,
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createDynamicsCompressor: () => ({
      ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    }),
    createWaveShaper: node,
  } as unknown as AudioContext);
}

it('lets the music slider reach unity and mute independently of effects and master', () => {
  const mixer = createMixer();
  for (const music of [1, 0.7, 0]) {
    mixer.setVolumes(0.8, 0.6, music);
    expect(mixer['musicLevel'].gain.value).toBe(music);
    expect(mixer['sfxLevel'].gain.value).toBe(0.6);
    expect(mixer['master'].gain.value).toBe(0.8);
  }
});

it('releases a deep dip while a softer effect keeps refreshing, then recovers fully', () => {
  const mixer = createMixer();
  mixer.duck(0.9, 0.3);
  for (let i = 0; i < 250; i++) {
    mixer.duck(0.2, 0.5);
    mixer.update(1 / 60, 1, 0);
    if (i === 12) expect(mixer.duckValue).toBeCloseTo(0.9, 2);
  }
  expect(mixer.duckValue).toBeCloseTo(0.2, 2);
  for (let i = 0; i < 250; i++) mixer.update(1 / 60, 1, 0);
  expect(mixer.duckValue).toBeCloseTo(0, 2);
});
