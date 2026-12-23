// Shared by the renderer and the intake Worker. Only WebGL compiler/linker diagnostics
// belong here. Never pass console arguments, shader source or exception messages.
export interface ShaderReport {
  id: string;
  program: string;
  vertex: string;
  fragment: string;
  vertexOK: boolean | null;
  fragmentOK: boolean | null;
  linked: boolean | null;
  lost: boolean;
}

export function compilerLog(raw: string | null): string {
  // Drivers sometimes include paths or generated source. Drop suspicious lines in full,
  // retaining line numbers, GLSL symbols and ordinary driver explanations.
  return (raw ?? '').slice(0, 8192).replace(/\r\n?/g, '\n').replace(/[^\x20-\x7e\n]/g, ' ')
    .split('\n').filter(line => !/[/\\@?#{}]|\b(?:password|token|credential|cookie|bearer|secret|lobby)\b|(?:\d+\.){3}\d+|::|(?:[a-f\d]{1,4}:){4}/i.test(line))
    .join('\n').trim().slice(0, 1536).trimEnd();
}
