import type { Mesh } from 'three';

/** Where the Gaff's hook is in a man an execution took off the line (hook.ts): scenes/gaff.ts takes it out of him. By his character. */
export const HOOK_IN = new WeakMap<object, { mesh: Mesh; bone: number }>();
