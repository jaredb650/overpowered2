import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { TextureBaker } from './TextureBaker';

function harness() {
  const previous = new THREE.WebGLRenderTarget(1, 1);
  let current: THREE.WebGLRenderTarget | null = previous;
  const compileAsync = vi.fn(async () => {});
  const render = vi.fn();
  const renderer = {
    getRenderTarget: () => current,
    setRenderTarget: (target: THREE.WebGLRenderTarget | null) => { current = target; },
    getContext: () => ({ isContextLost: () => false, invalidateFramebuffer() {} }),
    compileAsync, render,
  };
  return { previous, renderer, baker: new TextureBaker(renderer as unknown as THREE.WebGLRenderer, 1) };
}

describe('world texture batch', () => {
  const batch = () => [
    { name: 'dirt', size: 8, strength: 3, mode: 0 as const },
    { name: 'grate', size: 16, strength: 2, mode: 1 as const },
  ];

  it('queues all programs before drawing, preserves the target and keeps output dimensions', async () => {
    const { baker, renderer, previous } = harness();
    const save = vi.fn();
    const done = baker.bakeBatch(batch(), save);
    expect(renderer.compileAsync).toHaveBeenCalledTimes(2);
    expect(renderer.render).not.toHaveBeenCalled();
    expect(renderer.getRenderTarget()).toBe(previous);
    await done;
    expect(renderer.getRenderTarget()).toBe(previous);
    expect(renderer.render).toHaveBeenCalledTimes(4);
    expect(save.mock.calls.map(([name, result]) => [name, result.albedo.image.width, result.surface.image.height]))
      .toEqual([['grate', 16, 16], ['dirt', 8, 8]]);
  });

  it('restores the target without saving partial textures if compilation fails', async () => {
    const { baker, renderer, previous } = harness();
    renderer.compileAsync.mockRejectedValueOnce(new Error('compile failed'));
    const save = vi.fn();
    await expect(baker.bakeBatch(batch(), save)).rejects.toThrow('compile failed');
    expect(save).not.toHaveBeenCalled();
    expect(renderer.getRenderTarget()).toBe(previous);
  });
});
