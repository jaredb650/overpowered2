import { runTacticsSim } from './runner';
export async function census(argv: string[]): Promise<void> {
  const arg = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]!; };
  let S: any, now = 0; const seen = new Set<any>(); const hooked = new Set<any>(); const log = new Map<any, string[]>();
  (globalThis as any).__census = { continuous: true, lastRound: 9, attach(s: any) { S = s; }, tick(_: number, t: number) {
    now = t; const o = S.outpost;
    for (const q of o.squads) {
      if (!hooked.has(q)) { hooked.add(q); for (const n of ['join', 'leave']) { const f = q[n].bind(q); q[n] = (m: any) => { (log.get(m) ?? log.set(m, []).get(m)!).push(`${now.toFixed(1)} ${n} ${q.name} uid${m.e?.uid} ` + (new Error().stack ?? '').split('\n').slice(2, 6).map(l => /at (?:new )?([\w.<>]+)/.exec(l)?.[1]).join('<')); return f(m); }; } }
      for (const m of q.members) if (!o.soldiers.includes(m) && !seen.has(m)) { seen.add(m); console.log('GHOST', now.toFixed(1), q.name, m.e?.uid, m.e?.alive, m.fate, m.role, '\n   ' + (log.get(m) ?? []).slice(-6).join('\n   ')); }
    }
  } };
  await runTacticsSim({ map: arg('map', 'office') as any, round: 6, bot: arg('bot', 'snipe') as any, seed: Number(arg('seed', '1')), duration: Number(arg('duration', '240')) });
}
