/**
 * The Furrow's first-person model (docs/proposals/furrow-rifle.md section 6).
 *
 * STAND-IN (piece 1): the Awl's model under the Furrow's id, with no mod parts, so the rifle can be given, drawn, fired,
 * cycled and reloaded before its own model exists. Piece 2 replaces this file with the real rifle: a long wooden service rifle
 * with iron sights, a strip-loaded action, and the bayonet, cut-down, long barrel and trench scope as parts.
 */
import type { Kit } from '../kit/kit';
import type { ViewDef } from '../def';
import { awlDef } from './awl';

export function furrowDef(kit: Kit): ViewDef {
  return { ...awlDef(kit), id: 'furrow', mods: {} };
}
