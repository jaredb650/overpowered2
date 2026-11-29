import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { makeUniforms } from './shared';
import { ShimmerLayer } from './shimmer';

describe('ShimmerLayer framebuffer grab', () => {
  it('blits an R11F_G11F_B10F hdrTarget via WebGL2 blitFramebuffer (bypassing copyTexSubImage2D) and clamps uGrabEdge', () => {
    const scene = new THREE.Scene();
    const uniforms = makeUniforms();
    const layer = new ShimmerLayer(scene, uniforms);
    const mesh = layer.ring.object as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    const hdrTarget = new THREE.WebGLRenderTarget(1280, 720, {
      format: THREE.RGBFormat,
      type: THREE.UnsignedInt101111Type,
      samples: 0,
    });
    hdrTarget.viewport.set(0, 0, 960, 540);

    const srcFbo = { tag: 'srcFbo' } as unknown as WebGLFramebuffer;
    const dstFbo = { tag: 'dstFbo' } as unknown as WebGLFramebuffer;
    const props = new WeakMap<object, { __webglFramebuffer?: WebGLFramebuffer }>();
    props.set(hdrTarget, { __webglFramebuffer: srcFbo });

    const gl = {
      NO_ERROR: 0,
      FRAMEBUFFER: 0x8d40,
      READ_FRAMEBUFFER: 0x8ca8,
      DRAW_FRAMEBUFFER: 0x8ca9,
      FRAMEBUFFER_COMPLETE: 0x8cd5,
      COLOR_BUFFER_BIT: 0x4000,
      NEAREST: 0x2600,
      SCISSOR_TEST: 0x0c11,
      bindFramebuffer: vi.fn(),
      checkFramebufferStatus: vi.fn(() => 0x8cd5),
      blitFramebuffer: vi.fn(),
      getError: vi.fn(() => 0),
      disable: vi.fn(),
      enable: vi.fn(),
    };

    const setRenderTarget = vi.fn();
    let initializedTarget: THREE.WebGLRenderTarget | null = null;
    const fakeRenderer = {
      getRenderTarget: () => hdrTarget,
      setRenderTarget,
      getContext: () => gl,
      initRenderTarget: vi.fn((rt: THREE.WebGLRenderTarget) => {
        initializedTarget = rt;
        props.set(rt, { __webglFramebuffer: dstFbo });
      }),
      properties: { get: (o: object) => props.get(o) ?? {} },
      copyFramebufferToTexture: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    mesh.onBeforeRender(fakeRenderer, scene, new THREE.PerspectiveCamera(), mesh.geometry, mat, new THREE.Group());

    expect(initializedTarget).not.toBeNull();
    expect(initializedTarget!.texture.format).toBe(THREE.RGBFormat);
    expect(initializedTarget!.texture.type).toBe(THREE.UnsignedInt101111Type);
    expect(setRenderTarget).toHaveBeenCalledWith(hdrTarget);
    expect(gl.blitFramebuffer).toHaveBeenCalledWith(0, 0, 960, 540, 0, 0, 960, 540, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    expect(gl.bindFramebuffer).toHaveBeenLastCalledWith(gl.FRAMEBUFFER, srcFbo);
    expect(fakeRenderer.copyFramebufferToTexture).not.toHaveBeenCalled();
    expect(mat.uniforms.uHasGrab!.value).toBe(1);
    const edge = mat.uniforms.uGrabEdge!.value as THREE.Vector2;
    expect(edge.x).toBeCloseTo((960 - 0.5) / 1280, 5);
    expect(edge.y).toBeCloseTo((540 - 0.5) / 720, 5);
  });

  it('disables uHasGrab instead of drawing black when blitFramebuffer reports a GL error', () => {
    const scene = new THREE.Scene();
    const uniforms = makeUniforms();
    const layer = new ShimmerLayer(scene, uniforms);
    const mesh = layer.ring.object as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    const hdrTarget = new THREE.WebGLRenderTarget(1280, 720, {
      format: THREE.RGBFormat,
      type: THREE.UnsignedInt101111Type,
      samples: 0,
    });
    const srcFbo = { tag: 'srcFbo' } as unknown as WebGLFramebuffer;
    const dstFbo = { tag: 'dstFbo' } as unknown as WebGLFramebuffer;
    const props = new WeakMap<object, { __webglFramebuffer?: WebGLFramebuffer }>();
    props.set(hdrTarget, { __webglFramebuffer: srcFbo });

    let blitCalled = false;
    const gl = {
      NO_ERROR: 0,
      FRAMEBUFFER: 0x8d40,
      READ_FRAMEBUFFER: 0x8ca8,
      DRAW_FRAMEBUFFER: 0x8ca9,
      FRAMEBUFFER_COMPLETE: 0x8cd5,
      COLOR_BUFFER_BIT: 0x4000,
      NEAREST: 0x2600,
      bindFramebuffer: vi.fn(),
      checkFramebufferStatus: vi.fn(() => 0x8cd5),
      blitFramebuffer: vi.fn(() => { blitCalled = true; }),
      getError: vi.fn(() => (blitCalled ? 0x0502 : 0)),
    };

    const fakeRenderer = {
      getRenderTarget: () => hdrTarget,
      setRenderTarget: vi.fn(),
      getContext: () => gl,
      initRenderTarget: vi.fn((rt: THREE.WebGLRenderTarget) => props.set(rt, { __webglFramebuffer: dstFbo })),
      properties: { get: (o: object) => props.get(o) ?? {} },
    } as unknown as THREE.WebGLRenderer;

    mesh.onBeforeRender(fakeRenderer, scene, new THREE.PerspectiveCamera(), mesh.geometry, mat, new THREE.Group());

    expect(mat.uniforms.uHasGrab!.value).toBe(0);
  });

  it('falls back to format-matched FramebufferTexture when no WebGL2 blit context is present', () => {
    const scene = new THREE.Scene();
    const uniforms = makeUniforms();
    const layer = new ShimmerLayer(scene, uniforms);
    const mesh = layer.ring.object as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    const hdrTarget = new THREE.WebGLRenderTarget(1280, 720, {
      format: THREE.RGBFormat,
      type: THREE.UnsignedInt101111Type,
      samples: 0,
    });
    hdrTarget.viewport.set(0, 0, 960, 540);

    const copied: THREE.FramebufferTexture[] = [];
    const fakeRenderer = {
      getRenderTarget: () => hdrTarget,
      copyFramebufferToTexture: vi.fn((tex: THREE.FramebufferTexture) => {
        copied.push(tex);
      }),
    } as unknown as THREE.WebGLRenderer;

    mesh.onBeforeRender(fakeRenderer, scene, new THREE.PerspectiveCamera(), mesh.geometry, mat, new THREE.Group());

    expect(copied.length).toBe(1);
    const grab = copied[0]!;
    expect(grab.format).toBe(THREE.RGBFormat);
    expect(grab.type).toBe(THREE.UnsignedInt101111Type);
    expect(mat.uniforms.uHasGrab!.value).toBe(1);
  });

  it('skips copying and disables uHasGrab on multisampled render targets instead of sampling black', () => {
    const scene = new THREE.Scene();
    const uniforms = makeUniforms();
    const layer = new ShimmerLayer(scene, uniforms);
    const mesh = layer.ring.object as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;

    const msaaTarget = new THREE.WebGLRenderTarget(1280, 720, {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const copySpy = vi.fn();
    const fakeRenderer = {
      getRenderTarget: () => msaaTarget,
      copyFramebufferToTexture: copySpy,
    } as unknown as THREE.WebGLRenderer;

    mesh.onBeforeRender(fakeRenderer, scene, new THREE.PerspectiveCamera(), mesh.geometry, mat, new THREE.Group());

    expect(copySpy).not.toHaveBeenCalled();
    expect(mat.uniforms.uHasGrab!.value).toBe(0);
  });
});
