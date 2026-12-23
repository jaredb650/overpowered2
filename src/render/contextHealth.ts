// Restoration creates a new set of GL objects. The world, depth targets and procedural
// textures belong to the old set. Only a fresh renderer can use the restored context.
const failed = new WeakSet<WebGLRenderingContext>();

export function watchContext(gl: WebGLRenderingContext): void {
  gl.canvas.addEventListener('webglcontextlost', () => failed.add(gl), { once: true });
}

export function contextLost(gl: WebGLRenderingContext): boolean {
  if (failed.has(gl)) return true;
  if (!gl.isContextLost()) return false;
  // WebGL calls can report loss before the browser delivers webglcontextlost.
  failed.add(gl);
  return true;
}

export function requireContext(gl: WebGLRenderingContext): void {
  if (contextLost(gl)) throw new Error('WebGL context lost');
}

export function shaderFailureStage(gl: WebGLRenderingContext, vertex: WebGLShader, fragment: WebGLShader) {
  requireContext(gl);
  const v = gl.getShaderParameter(vertex, gl.COMPILE_STATUS);
  const f = gl.getShaderParameter(fragment, gl.COMPILE_STATUS);
  requireContext(gl);
  return v === false ? 'vertex' : f === false ? 'fragment' : 'link';
}

/** Yield to loading UI while waiting for already submitted draws. Never wait on a restored context. */
export async function waitForGpu(gl: WebGL2RenderingContext): Promise<void> {
  requireContext(gl);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return requireContext(gl);
  try {
    gl.flush();
    while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
      await new Promise<void>(resolve => setTimeout(resolve, 8));
      requireContext(gl);
    }
    requireContext(gl);
  } finally {
    if (!contextLost(gl)) gl.deleteSync(fence);
  }
}
