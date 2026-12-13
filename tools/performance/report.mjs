import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const stamp = at => new Date(at - 4 * 3600000).toISOString().slice(5, 19).replace('T', ' ');
const quality = ['Low', 'Medium', 'High', 'Ultra'];

export function summarize(rows) {
  const groups = Map.groupBy(rows, r => r.session);
  const sessions = [];
  for (const [id, items] of groups) {
    const play = items.filter(r => r.kind === 'play');
    // Show a single real window per visit, keeping its settings and load together.
    const worst = play.sort((a, b) => a.fps - b.fps || a.low - b.low)[0];
    const r = worst || items[0];
    const sum = key => play.reduce((n, s) => n + s[key], 0);
    sessions.push({
      visit: id.slice(0, 8), AST: stamp(r.at), build: r.build, system: [r.os, r.browser, r.major || ''].join(' ').trim(),
      GPU: r.gpu, threads: r.cores || '?', 'GB~': r.ram || '?', screen: r.screenW + 'x' + r.screenH,
      render: r.width + 'x' + r.height, quality: quality[r.quality], mode: r.role + '/' + r.contract, map: r.map,
      seconds: Math.round(sum('durationMs') / 1000), avgFPS: worst ? +(sum('frames') * 1000 / sum('durationMs')).toFixed(1) : '-',
      slowFPS: worst?.fps ?? '-', '1%low': worst?.low ?? '-', cpuMs: worst?.cpuMs ?? '-', maxMs: worst?.worstMs ?? '-',
      '>=50ms': worst?.spikes ?? '-', enemies: worst?.enemies ?? '-', draws: worst?.draws ?? '-', pingMs: worst?.ping >= 0 ? worst.ping : '-',
    });
  }
  return sessions.sort((a, b) => (a.slowFPS === '-' ? Infinity : a.slowFPS) - (b.slowFPS === '-' ? Infinity : b.slowFPS));
}

async function main(args) {
  const hours = args.find(x => !x.startsWith('--')) ?? '24';
  if (!(Number(hours) > 0 && Number(hours) <= 720)) throw Error('Usage: npm run perf:report -- [hours up to 720] [--json]');
  const since = Date.now() - Number(hours) * 3600000;
  const key = (await readFile(join(homedir(), '.config/op2/performance.key'), 'utf8')).trim();
  const rows = [];
  let cursor;
  do {
    const url = new URL('https://op2-performance.jaredb650.workers.dev/reports');
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!response.ok) throw Error('Performance service returned ' + response.status);
    const page = await response.json();
    rows.push(...page.rows.filter(r => r.at >= since));
    cursor = page.rows.some(r => r.at < since - 60000) ? null : page.cursor;
  } while (cursor);
  if (args.includes('--json')) return console.log(JSON.stringify(rows, null, 2));
  const list = summarize(rows);
  console.log('Last ' + hours + 'h · Puerto Rico excluded · ' + list.length + ' page visits · ' +
    list.filter(r => r.avgFPS !== '-').length + ' with gameplay · ' + rows.filter(r => r.kind === 'play').length + ' gameplay windows');
  if (!list.length) return;
  console.table(list.map(({ visit, AST, build, system, GPU, threads, 'GB~': GB, screen }) => ({ visit, AST, build, system, GPU, threads, 'GB~': GB, screen })));
  console.log('Average FPS covers the visit. Other stats show its slowest window by average FPS. Dashes mean unavailable.');
  console.table(list.map(({ AST, build, system, GPU, threads, 'GB~': GB, screen, ...play }) => play));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
