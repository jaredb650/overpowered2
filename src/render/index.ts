import { diagnostics } from '../core/diagnostics';
import { Renderer } from './Renderer';
import type { RenderSystem } from '../core/contracts';

export { Renderer };
export type { QualityPreset } from './quality';

/** Builds the renderer, shaders, procedural materials and sky. Resolves when the first frame can be drawn. */
export async function createRenderSystem(canvas: HTMLCanvasElement): Promise<RenderSystem> {
  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch (error) {
    // Three probes the default context after a rejected GPU preference and throws
    // even if that probe succeeds. Reuse it, or give a restarting GPU one retry.
    // Only retry context creation, before any game resources have been uploaded.
    if (!(error instanceof Error) || !error.message.includes('Error creating WebGL context')) throw error;
    diagnostics?.warn('webgl-retry');
    if (!error.message.includes('selected attributes')) await new Promise(resolve => setTimeout(resolve, 500));
    renderer = new Renderer(canvas, 'default');
  }
  await renderer.ready();
  return renderer;
}
