/**
 * The AUGER's viewmodel (docs/proposals/auger.md section 6). Placeholder: the Sabot's model under the AUGER's id until the model
 * builder's file replaces this one whole.
 */
import type { Kit } from '../kit/kit';
import type { ViewDef } from '../def';
import { sabotDef } from './autocannon';

export const augerDef = (kit: Kit): ViewDef => ({ ...sabotDef(kit), id: 'auger' });
