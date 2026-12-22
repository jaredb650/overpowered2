/**
 * The steel curtain between two of The Sump's maps: its copy and its panel. The curtain itself (`chain.ts`), the loading
 * screen of the map it leads to and that map's splash all show the same panel, so three page states read as one descent.
 *
 * The loading screen uses this file, so it must stay free of imports that reach three.js or the input system.
 */
import { SUMP_CHAIN_KEY, SUMP_CONTRACTS, SUMP_FORM_REF } from './ids';

export const SUMP_INITIAL_BAILIFFS = 8;

export const CURTAIN_STEEL =
  'radial-gradient(ellipse at 50% 42%, rgba(28, 30, 34, 0.97) 0%, rgba(7, 8, 10, 0.99) 76%), '
  + 'repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 1px, transparent 3px)';

export interface SumpCurtainCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly sublevelLabel: string;
}

/** Default diegetic transition curtain copy for the three underground handoffs. */
export const SUMP_HANDOFF_CURTAINS: Readonly<Record<1 | 2 | 3, SumpCurtainCopy>> = {
  1: {
    title: 'BLAST GATE SEALED — ENTERING SUB-LEVEL 01',
    subtitle: 'SURFACE AIR SUPPORT OFFLINE · 14TH RECOVERIES DESCENDING INTO RENDERING WORKS',
    sublevelLabel: 'SUB-LEVEL 01 // THE RENDERING WORKS',
  },
  2: {
    title: 'FREIGHT LIFT DESCENDING — SUB-LEVEL 03',
    subtitle: 'NEURAL SIGNAL ATTENUATION DETECTED BELOW 30M · PROCEED TO DEEP LINES',
    sublevelLabel: 'SUB-LEVEL 03 // THE DEEP LINES',
  },
  3: {
    title: 'PRESS BULKHEAD UNLOCKED — SECTOR ZERO',
    subtitle: '14TH RECOVERIES WRITTEN OFF · TELEMETRY CARRIER DEGRADING · TERMINATE OBSTRUCTION',
    sublevelLabel: 'SECTOR 0 // THE KETTLE',
  },
};

/** What the panel's bottom row reads from the chain. */
interface CurtainLedger {
  readonly bailiffsAlive: number;
  readonly kills: number;
  readonly limbsSevered: number;
}

/** The riveted panel. `slot` sits where the curtain's progress bar goes. */
export function sumpPanel(copy: SumpCurtainCopy, partNum: number, state: CurtainLedger | null, slot: HTMLElement): HTMLElement {
  const panel = document.createElement('div');
  Object.assign(panel.style, {
    width: 'min(760px, 92vw)',
    border: '1px solid rgba(201, 42, 42, 0.45)',
    borderTop: '3px solid #c92a2a',
    background: 'rgba(13, 15, 18, 0.93)',
    boxShadow: '0 24px 80px rgba(0, 0, 0, 0.78), inset 0 0 32px rgba(201, 42, 42, 0.08)',
    padding: '28px 32px',
  });

  const kicker = document.createElement('div');
  kicker.setAttribute('data-sump-curtain', 'kicker');
  kicker.textContent = `BUREAU BIOMASS RECLAMATION // ${SUMP_FORM_REF} // PART 0${partNum} OF 04`;
  Object.assign(kicker.style, {
    fontSize: '11px',
    color: '#e03131',
    letterSpacing: '0.18em',
    marginBottom: '10px',
    textTransform: 'uppercase',
  });

  const sublevelStamp = document.createElement('div');
  sublevelStamp.setAttribute('data-sump-curtain', 'sublevel');
  sublevelStamp.textContent = copy.sublevelLabel;
  Object.assign(sublevelStamp.style, {
    display: 'inline-block',
    fontSize: '10px',
    fontWeight: '700',
    color: '#f1f3f5',
    background: 'rgba(201, 42, 42, 0.22)',
    border: '1px solid rgba(201, 42, 42, 0.55)',
    padding: '3px 8px',
    letterSpacing: '0.16em',
    marginBottom: '14px',
    textTransform: 'uppercase',
  });

  const headline = document.createElement('div');
  headline.setAttribute('data-sump-curtain', 'title');
  headline.textContent = copy.title;
  Object.assign(headline.style, {
    fontSize: 'clamp(16px, 2.2vw, 22px)',
    fontWeight: '700',
    color: '#ffffff',
    lineHeight: '1.35',
    marginBottom: '10px',
    textTransform: 'uppercase',
  });

  const sub = document.createElement('div');
  sub.setAttribute('data-sump-curtain', 'subtitle');
  sub.textContent = copy.subtitle;
  Object.assign(sub.style, {
    fontSize: '12px',
    color: '#9aa4b0',
    marginBottom: '22px',
  });

  panel.appendChild(kicker);
  panel.appendChild(sublevelStamp);
  panel.appendChild(headline);
  panel.appendChild(sub);
  panel.appendChild(slot);

  if (state) {
    slot.style.marginBottom = '18px';
    const telemetry = document.createElement('div');
    telemetry.setAttribute('data-sump-curtain', 'telemetry');
    Object.assign(telemetry.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      gap: '12px',
      fontSize: '11px',
      color: '#b4bcc6',
      borderTop: '1px solid rgba(255, 255, 255, 0.1)',
      paddingTop: '14px',
    });

    const cells: readonly [string, string][] = [
      ['14TH RECOVERIES', `${state.bailiffsAlive} / ${SUMP_INITIAL_BAILIFFS} BAILIFFS`],
      ['BIOMASS LEDGER', `${state.kills} KIA · ${state.limbsSevered} LIMBS`],
      ['COMPLIANCE STATUS', `ACTIVE · ${SUMP_FORM_REF}`],
    ];
    for (const [k, v] of cells) {
      const cell = document.createElement('div');
      const lbl = document.createElement('div');
      lbl.textContent = k;
      Object.assign(lbl.style, { fontSize: '10px', color: '#78828e', marginBottom: '4px' });
      const val = document.createElement('div');
      val.textContent = v;
      Object.assign(val.style, { color: '#e6eaef', fontWeight: '600' });
      cell.appendChild(lbl);
      cell.appendChild(val);
      telemetry.appendChild(cell);
    }
    panel.appendChild(telemetry);
  }
  return panel;
}

export interface SumpDescent {
  readonly copy: SumpCurtainCopy;
  readonly part: 1 | 2 | 3;
  readonly ledger: CurtainLedger;
}

/** The descent this page load is the far end of, or null on any other load: a menu launch, a refresh, another contract. */
export function readDescent(search: string, stored: string | null): SumpDescent | null {
  const query = new URLSearchParams(search);
  if (query.get('deploy') !== '1' || !stored) return null;
  const part = ([SUMP_CONTRACTS.rim, SUMP_CONTRACTS.works, SUMP_CONTRACTS.deep, SUMP_CONTRACTS.kettle] as readonly (string | null)[]).indexOf(query.get('contract'));
  if (part !== 1 && part !== 2 && part !== 3) return null;
  try {
    const s = JSON.parse(stored) as Record<string, unknown>;
    const { bailiffsAlive, kills, limbsSevered } = s;
    if (s.active !== true || s.partIndex !== part) return null;
    if (typeof bailiffsAlive !== 'number' || typeof kills !== 'number' || typeof limbsSevered !== 'number') return null;
    return { copy: SUMP_HANDOFF_CURTAINS[part], part, ledger: { bailiffsAlive, kills, limbsSevered } };
  } catch {
    return null;
  }
}

function storedChain(): string | null {
  try {
    return sessionStorage.getItem(SUMP_CHAIN_KEY);
  } catch {
    return null;
  }
}

/** Read once, before the splash takes `deploy` out of the URL. */
export const DESCENT: SumpDescent | null = typeof location === 'undefined' ? null : readDescent(location.search, storedChain());

/** The panel for a screen of this page load, over the curtain's steel. */
export function dressDescent(el: HTMLElement, descent: SumpDescent, slot: HTMLElement): void {
  el.classList.add('scr-descent');
  el.style.background = CURTAIN_STEEL;
  const panel = sumpPanel(descent.copy, descent.part + 1, descent.ledger, slot);
  Object.assign(panel.style, { fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace', letterSpacing: '0.08em' });
  el.replaceChildren(panel);
}
