import type { Ctx } from '../core/contracts';
import type { WetContacts } from './wetContact';

/** Physics owns the contact space. Resolve the optional cosmetic field
 * without importing gore or retaining a previous map from a world object. */
export const wetFields = new WeakMap<Ctx['physics'], WetContacts>();
