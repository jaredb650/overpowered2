import { afterEach, expect, it, vi } from 'vitest';
import { createRenderSystem } from './index';
import { Renderer } from './Renderer';

vi.mock('./Renderer', () => ({ Renderer: vi.fn() }));
const canvas = {} as HTMLCanvasElement;
const ctor = vi.mocked(Renderer);

afterEach(() => {
  ctor.mockReset();
  vi.useRealTimers();
});

it('keeps the normal GPU selection on a successful start', async () => {
  const ready = vi.fn();
  ctor.mockImplementation(function () { return { ready } as unknown as Renderer; });
  await createRenderSystem(canvas);
  expect(ctor.mock.calls).toEqual([[canvas]]);
  expect(ready).toHaveBeenCalledOnce();
});

it.each(['.', ' with your selected attributes.'])('recovers a rejected context%s', async suffix => {
  vi.useFakeTimers();
  const ready = vi.fn();
  ctor.mockImplementationOnce(function () { throw new Error('THREE.WebGLRenderer: Error creating WebGL context' + suffix); })
    .mockImplementationOnce(function () { return { ready } as unknown as Renderer; });
  const boot = createRenderSystem(canvas);
  await vi.runAllTimersAsync();
  await boot;
  expect(ctor.mock.calls).toEqual([[canvas], [canvas, 'default']]);
  expect(ready).toHaveBeenCalledOnce();
});

it('propagates permanent context failure after one retry and never retries unrelated errors', async () => {
  vi.useFakeTimers();
  ctor.mockImplementation(function () { throw new Error('Error creating WebGL context.'); });
  const failed = expect(createRenderSystem(canvas)).rejects.toThrow('Error creating WebGL context.');
  await vi.runAllTimersAsync();
  await failed;
  expect(ctor).toHaveBeenCalledTimes(2);
  ctor.mockClear().mockImplementation(function () { throw new Error('out of memory'); });
  await expect(createRenderSystem(canvas)).rejects.toThrow('out of memory');
  expect(ctor).toHaveBeenCalledOnce();
});
