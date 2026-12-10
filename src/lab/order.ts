/**
 * The cheat panel's lists in alphabetical order of what their buttons say (owner, 2026-11-22). A label can be several parts,
 * compared one after another: a mod sorts by its gun's name and then its own, so one gun's mods sit together.
 */
const cmp = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

export function byLabel<T>(items: readonly T[], label: (item: T) => string | readonly string[]): T[] {
  const keyed = items.map((item, i) => {
    const l = label(item);
    return { item, parts: typeof l === 'string' ? [l] : l, i };
  });
  keyed.sort((a, b) => {
    for (let k = 0; k < Math.max(a.parts.length, b.parts.length); k++) {
      const c = cmp(a.parts[k] ?? '', b.parts[k] ?? '');
      if (c !== 0) return c;
    }
    return a.i - b.i;
  });
  return keyed.map(x => x.item);
}

/** Groups an already-ordered list into contiguous runs with the same key, preserving order. */
export function groupRuns<T, K>(items: readonly T[], key: (item: T) => K): { key: K; items: T[] }[] {
  const out: { key: K; items: T[] }[] = [];
  for (const item of items) {
    const k = key(item);
    const last = out[out.length - 1];
    if (last && last.key === k) last.items.push(item);
    else out.push({ key: k, items: [item] });
  }
  return out;
}

/** True when every whitespace-separated word of `query` appears in `haystack` (case-insensitive). */
export function matchesFilter(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const h = haystack.toLowerCase();
  for (const part of q.split(/\s+/)) if (!h.includes(part)) return false;
  return true;
}
