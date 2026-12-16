import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CastOff } from './castOff';

function fixture() {
  const motion = new CastOff();
  const shed = vi.fn((_p: Vector3, _v: Vector3, _size: number) => true);
  const point = new Vector3(0, 1, 0);
  let now = 0;
  const step = (dx: number, bone = 1, dt = 1 / 60) => {
    point.x += dx;
    now += dt;
    motion.follow({ shed }, point, bone, 0, 1, now);
  };
  return { step, shed, motion };
}

describe('a moving wet surface', () => {
  it('releases on the braking tick with the old heading and a finite load', () => {
    const { step, shed, motion } = fixture();
    for (let i = 0; i < 16; i++) step(0.04);
    expect(shed).not.toHaveBeenCalled();
    step(-0.04);
    expect(shed).toHaveBeenCalledTimes(1);
    expect(shed.mock.calls[0]![1].x).toBeCloseTo(1.248);
    for (let i = 0; i < 24; i++) step(-0.04);
    step(0);
    expect(shed).toHaveBeenCalledTimes(1);
    motion.reset();
    step(0); step(0.04); step(0);
    expect(shed).toHaveBeenCalledTimes(2);
  });

  it('does not mistake a new anchor, a jump or a late update for a sharp stop', () => {
    const { step, shed } = fixture();
    step(0); step(0.05); step(0, 2);
    step(0, 1); step(0.05); step(0, 1, 0.2);
    step(0.05); step(0.7); step(0);
    expect(shed).not.toHaveBeenCalled();
  });
});
