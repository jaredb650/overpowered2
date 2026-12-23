import type { ShaderReport } from './shaderReport';
import type { ErrorCode } from './errors';
import type { createDiagnostics } from './earlyDiagnostics';

declare global {
  interface Window { op2Diagnostics?: ReturnType<typeof createDiagnostics> }
}
export const diagnostics = typeof window === 'undefined' ? undefined : window.op2Diagnostics;

export function recordError(code: ErrorCode, detail: { stage?: string; error?: unknown; shader?: ShaderReport } = {}) {
  try { diagnostics?.error(code, detail.stage ?? '', detail.error, detail.shader); } catch { /* never interrupt recovery */ }
}
