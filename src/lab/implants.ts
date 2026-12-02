/**
 * The lab's implant rows (docs/proposals/implants.md): hand an implant over, and fit or take it off, anywhere and at any time, so
 * an implant is tried without the shop. Fitting opens every slot first: the panel ignores slots, but not the one-a-class rule.
 */
import { IMPLANTS, type ImplantId, type Loadout } from '../progression/implants';

export type ImplantCheat = 'grant' | 'fit' | 'upgrade';

/** `grant` hands it over unfitted; `fit` fits it (opening every slot of its family first), or takes it off when on; `upgrade` bumps Mk tier. */
export function implantCheat(l: Loadout, id: ImplantId, act: ImplantCheat): void {
  if (act === 'grant') {
    l.grant(id);
    return;
  }
  if (act === 'upgrade') {
    l.grant(id);
    l.upgrade(id);
    return;
  }
  if (l.fitted.has(id)) {
    l.fit(id, false);
    return;
  }
  const fam = IMPLANTS[id].family;
  while (l.openSlot(fam)) { /* opened */ }
  l.fit(id, true);
}
