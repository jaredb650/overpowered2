import { diagnostics, recordError } from '../core/diagnostics';
import { compilerLog, type ShaderReport } from '../core/shaderReport';

// Chrome normally captures only ten calls, most of which can be Three internals.
// Increase the depth just for this synthetic stack and restore it synchronously.
function shaderStack(): Error {
  const previous = Error.stackTraceLimit;
  if (typeof previous !== 'number' || previous >= 32) return new Error();
  try {
    Error.stackTraceLimit = 32;
    return new Error();
  } finally { Error.stackTraceLimit = previous; }
}

// A stable identifier for this exact program variant, without uploading its source.
function programId(vertex: string, fragment: string): string {
  const type = fragment.match(/^#define SHADER_TYPE (\w{1,40})$/m)?.[1] ?? 'GLSL';
  let hash = 2166136261;
  for (const source of [vertex, fragment]) {
    for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  }
  return type + '-' + (hash >>> 0).toString(16).padStart(8, '0');
}

function inspect<T>(read: () => T): T | null {
  try { return read(); } catch { return null; }
}

export function reportShaderFailure(gl: WebGLRenderingContext, program: WebGLProgram, vertex: WebGLShader,
  fragment: WebGLShader, stage: string) {
  const linkLog = inspect(() => gl.getProgramInfoLog(program));
  const vertexLog = inspect(() => gl.getShaderInfoLog(vertex));
  const fragmentLog = inspect(() => gl.getShaderInfoLog(fragment));
  if (diagnostics?.enabled()) {
    try {
      const shader: ShaderReport = {
        id: programId(inspect(() => gl.getShaderSource(vertex)) ?? '', inspect(() => gl.getShaderSource(fragment)) ?? ''),
        program: compilerLog(linkLog), vertex: compilerLog(vertexLog), fragment: compilerLog(fragmentLog),
        vertexOK: inspect(() => gl.getShaderParameter(vertex, gl.COMPILE_STATUS)),
        fragmentOK: inspect(() => gl.getShaderParameter(fragment, gl.COMPILE_STATUS)),
        linked: inspect(() => gl.getProgramParameter(program, gl.LINK_STATUS)),
        lost: gl.isContextLost(),
      };
      recordError('SHADER_COMPILE', { stage, error: shaderStack(), shader });
    } catch { recordError('SHADER_COMPILE', { stage, error: new Error() }); }
  }
  console.error('Shader failure', linkLog, vertexLog, fragmentLog);
}
