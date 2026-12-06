/** A teammate's katana guard as the host decides shots from it: the newest pose heard, not the one drawn 100 ms behind. */
import { describe, expect, it } from 'vitest';
import { DOING, INTERPOLATION_MS, PoseBuffer, type Pose } from './pose';
import { RemotePlayer } from './remote';

const pose = (seq: number, flags = 0): Pose => ({ seq, position: [0, 0, 0], velocity: [0, 0, 0], yaw: 0, pitch: 0, move: 'walk', weapon: 'sword', ...(flags ? { flags } : {}) });
const guardUp = (buffer: PoseBuffer): boolean => Object.getOwnPropertyDescriptor(RemotePlayer.prototype, 'guardUp')!.get!.call({ buffer }) as boolean;

describe('RemotePlayer.guardUp', () => {
  it('is up the moment a pose with the guard bit arrives, while the drawn pose is still the one before it', () => {
    const buffer = new PoseBuffer();
    buffer.push(pose(1), 1000);
    expect(guardUp(buffer)).toBe(false);
    buffer.push(pose(2, DOING.guard), 1010);
    // Drawn 100 ms behind, the body has not raised it yet; the host's cut decision already has.
    expect((buffer.sample(1010)!.flags ?? 0) & DOING.guard).toBe(0);
    expect(guardUp(buffer)).toBe(true);
    expect(INTERPOLATION_MS).toBeGreaterThan(0);
    buffer.push(pose(3), 1060);
    expect(guardUp(buffer)).toBe(false);
  });
});
