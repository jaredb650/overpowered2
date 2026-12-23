import { describe, expect, it, vi } from 'vitest';
import { contextLost, requireContext, shaderFailureStage, waitForGpu, watchContext } from './contextHealth';
import { safeGraphicsUrl } from '../core/safeGraphics';

function context() {
  return {
    canvas: new EventTarget(), isContextLost: vi.fn(() => false),
    getShaderParameter: vi.fn(), COMPILE_STATUS: 1,
    fenceSync: () => ({}), flush() {}, TIMEOUT_EXPIRED: 2, clientWaitSync: vi.fn(), deleteSync: vi.fn(),
  };
}
const vertex = {} as WebGLShader, fragment = {} as WebGLShader;
describe('WebGL loss during boot', () => {
  it('latches loss across browser restoration so old depth targets are never reused', () => {
    const mock = context();
    const gl = mock as unknown as WebGL2RenderingContext;
    watchContext(gl);
    expect(contextLost(gl)).toBe(false);
    mock.canvas.dispatchEvent(new Event('webglcontextlost'));
    mock.canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(() => requireContext(gl)).toThrow('WebGL context lost');
    expect(mock.isContextLost()).toBe(false);
  });

  it('recognizes a reset during shader inspection before the loss event fires', () => {
    const mock = context();
    const gl = mock as unknown as WebGL2RenderingContext;
    mock.isContextLost.mockReturnValueOnce(false).mockReturnValueOnce(true);
    mock.getShaderParameter.mockReturnValue(null);
    expect(() => shaderFailureStage(gl, vertex, fragment)).toThrow('WebGL context lost');
    expect(contextLost(gl)).toBe(true);
  });

  it.each([[false, true, 'vertex'], [true, false, 'fragment'], [true, true, 'link']] as const)(
    'keeps valid shader diagnostics for %s / %s', (v, f, stage) => {
      const mock = context();
      mock.getShaderParameter.mockReturnValueOnce(v).mockReturnValueOnce(f);
      expect(shaderFailureStage(mock as unknown as WebGL2RenderingContext, vertex, fragment)).toBe(stage);
    },
  );

  it('stops polling a lost GPU without touching its old sync after restore', async () => {
    const mock = context();
    const gl = mock as unknown as WebGL2RenderingContext;
    watchContext(gl);
    mock.clientWaitSync.mockReturnValueOnce(mock.TIMEOUT_EXPIRED);
    const waiting = waitForGpu(gl);
    mock.canvas.dispatchEvent(new Event('webglcontextlost'));
    await expect(waiting).rejects.toThrow('WebGL context lost');
    expect(mock.clientWaitSync).toHaveBeenCalledOnce();
    expect(mock.deleteSync).not.toHaveBeenCalled();
  });

  it('keeps the selected game and fragment on a safe retry', () => {
    const href = 'https://example.test/play/?contract=crucible&safe=0#room';
    expect(safeGraphicsUrl(href)).toBe(href.replace('safe=0', 'safe=1'));
  });
});
