import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { makeUniforms } from './shared';
import { ShimmerLayer } from './shimmer';

describe('ShimmerLayer framebuffer copy format parity', () => {
  it('allocates FramebufferTexture matching an R11F_G11F_B10F hdrTarget and clamps uGrabEdge to the active viewport', () => {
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
    expect(grab.image.width).toBe(1280);
    expect(grab.image.height).toBe(720);
    expect(mat.uniforms.uHasGrab!.value).toBe(1);
    const edge = mat.uniforms.uGrabEdge!.value as THREE.Vector2;
    expect(edge.x).toBeCloseTo((960 - 0.5) / 1280, 5);
    expect(edge.y).toBeCloseTo((540 - 0.5) / 720, 5);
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
