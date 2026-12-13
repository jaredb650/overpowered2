declare const __DEMO__: boolean | undefined;
const key = 'op2.performance.enabled';
export const performanceSite = typeof __DEMO__ !== 'undefined' && __DEMO__ && typeof location !== 'undefined'
  && ['https://overpowered2.com', 'https://www.overpowered2.com'].includes(location.origin)
  && !new URLSearchParams(location.search).has('sandbox');

function initialChoice() {
  try {
    const choice = localStorage.getItem(key);
    if (choice !== null) return choice === '1';
    return localStorage.getItem('op2.reports.disabled') !== '1' && navigator.doNotTrack !== '1'
      && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
  } catch { return false; }
}

let enabled = performanceSite && initialChoice();
const changes = new Set<() => void>();
export const performancePrivacy = {
  enabled: () => enabled,
  onChange(fn: () => void) { changes.add(fn); },
  set(value: boolean) {
    enabled = value;
    try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* session only */ }
    for (const fn of changes) fn();
  },
};
