import { expect, it } from 'vitest';
import { softwareRendering } from './perfDevice';

it('recognizes software GL and preserves defaults for hardware and private contexts', () => {
  const context = (name: string, reveal = true) => ({
    RENDERER: 1,
    getExtension: () => reveal ? { UNMASKED_RENDERER_WEBGL: 2 } : null,
    getParameter: (id: number) => id === 2 ? name : 'WebKit WebGL',
  }) as unknown as WebGLRenderingContext;
  for (const gpu of ['ANGLE (Google, SwiftShader Device)', 'llvmpipe, or similar', 'Microsoft Basic Render Driver']) {
    expect(softwareRendering(context(gpu))).toBe(true);
  }
  for (const gpu of ['Apple GPU', 'Intel HD Graphics', 'ANGLE (NVIDIA RTX 3060)', 'Mesa AMD Radeon']) {
    expect(softwareRendering(context(gpu))).toBe(false);
  }
  expect(softwareRendering(context('llvmpipe', false))).toBe(false);
  expect(softwareRendering({} as WebGLRenderingContext)).toBe(false);
});
