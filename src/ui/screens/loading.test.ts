import { afterEach, expect, it, vi } from 'vitest';
import { FakeElement } from './__tests__/fakeDom';
import { LoadingScreen } from './loading';

afterEach(() => vi.unstubAllGlobals());

it('holds the text and the fill below 100% through a slow helicopter draw', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('document', { createElement: (tag: string) => new FakeElement(tag) });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  const screen = new LoadingScreen();
  screen.set(0.95, 'Preparing sound effects', { to: 0.98, seconds: 4 });
  screen.set(0.98, 'Boarding the helicopter', { to: 0.99, seconds: 1.5 });
  expect(frames).toHaveLength(1);
  frames.shift()!(performance.now() + 10000);
  expect(frames).toHaveLength(0);
  expect(screen.el.textContent).toContain('99%');
  expect(screen['fill'].style.transform).toContain('-1.00%');
  screen.set(1, 'Ready');
  expect(screen.el.textContent).toContain('100%');
  expect(screen['fill'].style.transform).toContain('0.00%');
});
