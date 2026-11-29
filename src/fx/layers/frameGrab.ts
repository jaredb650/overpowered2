import * as THREE from 'three';

export interface FrameGrabResult {
  readonly texture: THREE.Texture;
  readonly width: number;
  readonly height: number;
  readonly viewWidth: number;
  readonly viewHeight: number;
}

interface TargetProps {
  __webglFramebuffer?: WebGLFramebuffer | WebGLFramebuffer[];
}

/**
 * Mid-pass colour-buffer snapshot for screen-space distortion layers (`ShimmerLayer`, `MegaBlastVisualPool`).
 *
 * Uses a format-matched `WebGLRenderTarget` + `gl.blitFramebuffer` whenever the active target is a
 * single-sampled WebGL2 FBO (such as `Renderer`'s `R11F_G11F_B10F` `hdrTarget`). That routes through
 * hardware blit/copy instead of `gl.copyTexSubImage2D` — avoiding ANGLE Metal's `TextureMtl`
 * `copySubImageWithDraw` black-texture bugs on macOS — and copies only the active dynamic-resolution
 * viewport `(0, 0, vw, vh)`. Falls back to `FramebufferTexture` + `copyFramebufferToTexture` only when
 * blitting is unavailable (e.g. default canvas or mock test renderers), and returns `null` if the copy
 * ever fails so callers discard cleanly instead of painting a solid black disc over the scene.
 */
export class FrameGrab {
  private target: THREE.WebGLRenderTarget | null = null;
  private targetVerified = false;
  private targetFailed = false;
  private fallbackTex: THREE.FramebufferTexture | null = null;
  private fallbackVerified = false;
  private fallbackFailed = false;
  private readonly out: FrameGrabResult = {
    texture: null as unknown as THREE.Texture,
    width: 1,
    height: 1,
    viewWidth: 1,
    viewHeight: 1,
  };

  capture(renderer: THREE.WebGLRenderer, fallbackW = 0, fallbackH = 0): FrameGrabResult | null {
    const rt = renderer.getRenderTarget();
    // Never copy mid-pass from a multisampled FBO without an explicit resolve target.
    if (rt && rt.samples > 0) return null;

    const w = rt ? rt.width : (renderer.domElement?.width || fallbackW);
    const h = rt ? rt.height : (renderer.domElement?.height || fallbackH);
    if (w <= 0 || h <= 0) return null;

    const vw = rt && rt.viewport.z > 0 ? Math.min(w, Math.round(rt.viewport.z)) : w;
    const vh = rt && rt.viewport.w > 0 ? Math.min(h, Math.round(rt.viewport.w)) : h;
    if (vw <= 0 || vh <= 0) return null;

    const format = rt ? rt.texture.format : THREE.RGBAFormat;
    const type = rt ? rt.texture.type : THREE.UnsignedByteType;

    // Primary WebGL2 path: direct FBO-to-FBO blit into a format-matched WebGLRenderTarget.
    const gl = typeof renderer.getContext === 'function'
      ? (renderer.getContext() as WebGL2RenderingContext | null)
      : null;
    if (
      rt &&
      gl &&
      typeof gl.blitFramebuffer === 'function' &&
      typeof renderer.initRenderTarget === 'function' &&
      renderer.properties
    ) {
      return this.captureBlit(renderer, gl, rt, w, h, vw, vh, format, type);
    }

    // Fallback path: default canvas or mock test renderer without a WebGL2 context.
    if (typeof renderer.copyFramebufferToTexture !== 'function') return null;
    return this.captureCopyTex(renderer, gl, w, h, vw, vh, format, type);
  }

  private captureBlit(
    renderer: THREE.WebGLRenderer,
    gl: WebGL2RenderingContext,
    rt: THREE.WebGLRenderTarget,
    w: number,
    h: number,
    vw: number,
    vh: number,
    format: THREE.AnyPixelFormat,
    type: THREE.TextureDataType,
  ): FrameGrabResult | null {
    if (
      !this.target ||
      this.target.width !== w ||
      this.target.height !== h ||
      this.target.texture.format !== format ||
      this.target.texture.type !== type
    ) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(w, h, {
        format: format as THREE.PixelFormat,
        type,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
        depthBuffer: false,
        stencilBuffer: false,
      });
      renderer.initRenderTarget(this.target);
      // initRenderTarget binds/unbinds the new FBO internally; restore the active pass target.
      renderer.setRenderTarget(rt);
      this.targetVerified = false;
      this.targetFailed = false;
    }
    if (this.targetFailed) return null;

    const srcProps = renderer.properties.get(rt) as TargetProps | undefined;
    const dstProps = renderer.properties.get(this.target) as TargetProps | undefined;
    const srcFbo = srcProps?.__webglFramebuffer;
    const dstFbo = dstProps?.__webglFramebuffer;
    if (!srcFbo || !dstFbo || Array.isArray(srcFbo) || Array.isArray(dstFbo)) return null;

    const disableScissor = rt.scissorTest;
    if (disableScissor) gl.disable(gl.SCISSOR_TEST);

    if (!this.targetVerified) {
      // Drain pre-existing errors once per target allocation before checking this blit's health.
      for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) { /* drain */ }
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);

    let ok = true;
    if (!this.targetVerified) {
      const drawStatus = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER);
      const readStatus = gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER);
      if (drawStatus !== gl.FRAMEBUFFER_COMPLETE || readStatus !== gl.FRAMEBUFFER_COMPLETE) {
        ok = false;
      }
    }

    if (ok) {
      gl.blitFramebuffer(0, 0, vw, vh, 0, 0, vw, vh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (!this.targetVerified) {
        ok = gl.getError() === gl.NO_ERROR;
        this.targetVerified = true;
        this.targetFailed = !ok;
      }
    } else {
      this.targetVerified = true;
      this.targetFailed = true;
    }

    // Restore both READ_FRAMEBUFFER and DRAW_FRAMEBUFFER to the active pass target so WebGLState stays in sync.
    gl.bindFramebuffer(gl.FRAMEBUFFER, srcFbo);
    if (disableScissor) gl.enable(gl.SCISSOR_TEST);

    if (!ok) return null;
    const out = this.out as { texture: THREE.Texture; width: number; height: number; viewWidth: number; viewHeight: number };
    out.texture = this.target.texture;
    out.width = w;
    out.height = h;
    out.viewWidth = vw;
    out.viewHeight = vh;
    return this.out;
  }

  private captureCopyTex(
    renderer: THREE.WebGLRenderer,
    gl: WebGL2RenderingContext | null,
    w: number,
    h: number,
    vw: number,
    vh: number,
    format: THREE.AnyPixelFormat,
    type: THREE.TextureDataType,
  ): FrameGrabResult | null {
    if (
      !this.fallbackTex ||
      this.fallbackTex.image.width !== w ||
      this.fallbackTex.image.height !== h ||
      this.fallbackTex.format !== format ||
      this.fallbackTex.type !== type
    ) {
      this.fallbackTex?.dispose();
      const tex = new THREE.FramebufferTexture(w, h);
      tex.format = format as THREE.PixelFormat;
      tex.type = type;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      this.fallbackTex = tex;
      this.fallbackVerified = false;
      this.fallbackFailed = false;
    }
    if (this.fallbackFailed) return null;

    if (gl && !this.fallbackVerified) {
      for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) { /* drain */ }
    }
    renderer.copyFramebufferToTexture(this.fallbackTex);
    if (gl && !this.fallbackVerified) {
      const ok = gl.getError() === gl.NO_ERROR;
      this.fallbackVerified = true;
      this.fallbackFailed = !ok;
      if (!ok) return null;
    }

    const out = this.out as { texture: THREE.Texture; width: number; height: number; viewWidth: number; viewHeight: number };
    out.texture = this.fallbackTex;
    out.width = w;
    out.height = h;
    out.viewWidth = vw;
    out.viewHeight = vh;
    return this.out;
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.targetVerified = false;
    this.targetFailed = false;
    this.fallbackTex?.dispose();
    this.fallbackTex = null;
    this.fallbackVerified = false;
    this.fallbackFailed = false;
  }
}
