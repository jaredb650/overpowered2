import { expect, it } from 'vitest';
import { crouch, CUES, IGNITION_SECONDS, ONLINE_SECONDS, RELAYS, shieldLift, shudder, SPOOL, STAND_SECONDS } from './ignition';

const samples = Array.from({ length: 400 }, (_, i) => i / 100);

it('keeps every sound and contact inside the startup, in order', () => {
  expect(CUES.every(c => c.at > 0 && c.at < IGNITION_SECONDS)).toBe(true);
  expect(RELAYS.every((at, i) => at > (RELAYS[i - 1] ?? 0.7))).toBe(true);
  expect(SPOOL.to).toBeLessThan(ONLINE_SECONDS);
});

it('knocks the cage by millimetres and leaves it at rest', () => {
  expect(Math.max(...samples.map(t => Math.abs(shudder(t))))).toBeLessThan(0.013);
  expect(shudder(0.7)).toBe(0);
  expect(Math.abs(shudder(IGNITION_SECONDS))).toBeLessThan(0.0005);
});

it('drops the glare shields off their latches, throws them up and stops them there', () => {
  expect(shieldLift(RELAYS[1]!)).toBe(0);
  expect(shieldLift(RELAYS[1]! + 0.06)).toBeLessThan(0);
  expect(Math.max(...samples.map(shieldLift))).toBeLessThan(1.25);
  expect(shieldLift(IGNITION_SECONDS)).toBeCloseTo(1);
});

it('stands the machine up from its crouch with one small overshoot', () => {
  expect(crouch(0)).toBe(1);
  expect(crouch(STAND_SECONDS)).toBe(0);
  expect(Math.min(...samples.map(crouch))).toBeGreaterThan(-0.2);
});
