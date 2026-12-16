/** Deployed public builds (GitHub Pages / OP2_DEMO_BUILD=1) show the same version on every screen. */
import { div, span } from './dom';

declare const __DEMO__: boolean | undefined;
declare const __PUBLIC_VERSION__: string | undefined;

function detectDemo(): boolean {
  if (typeof __DEMO__ === 'boolean' && __DEMO__) return true;
  if (typeof location !== 'undefined') {
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1') return true;
    const host = location.hostname;
    if (host === 'overpowered2.com' || host === 'www.overpowered2.com' || host.endsWith('.github.io')) return true;
  }
  return false;
}

export const IS_DEMO: boolean = detectDemo();
export const PUBLIC_VERSION = typeof __PUBLIC_VERSION__ === 'string' ? __PUBLIC_VERSION__ : 'dev';

/** The early loading screen has no menu controls yet. */
export function makeDemoSticker(): HTMLElement | null {
  if (!IS_DEMO) return null;
  return div('demo-sticker', span('demo-sticker-text', PUBLIC_VERSION));
}
