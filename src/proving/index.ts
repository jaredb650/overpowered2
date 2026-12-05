/**
 * The Sandbox's terminals (`proving_ground` only; docs/notes/proving-ground.md, "Terminals"). Progression loads this module with a
 * dynamic import on that map alone, so no other game carries it, and updates it at the end of its own frame.
 */
import type { Ctx } from '../core/contracts';
import { ProvingTerminals } from './controller';
import { rangeFor } from './range/range';

export { registerTerminalPage, pagesFor, hasOwnPages, PENDING_LINE, type TerminalPage, type TerminalApi } from './registry';
export { ProvingTerminals } from './controller';

export function createProvingTerminals(ctx: Ctx): ProvingTerminals {
  const terminals = new ProvingTerminals(ctx);
  // Start recording hits as soon as the Sandbox terminals are ready.
  rangeFor(ctx);
  if (typeof window !== 'undefined') {
    (window as unknown as { __proving: ProvingTerminals }).__proving = terminals;
    window.__parkour = terminals.sandbox.parkour;
  }
  return terminals;
}
