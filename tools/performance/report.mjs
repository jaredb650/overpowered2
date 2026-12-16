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

// Aggregate raw counts, keeping differences in build, scene and graphics settings visible.
export function systems(rows) {
  const groups = Map.groupBy(rows.filter(r => r.kind === 'play'), r =>
    [r.build, r.os, r.browser, r.major, r.gpu, r.cores, r.ram, r.role, r.contract, r.map, r.quality].join('|'));
  return Array.from(groups.values(), windows => {
    const r = windows[0];
    const sum = f => windows.reduce((n, w) => n + f(w), 0);
    const ms = sum(w => w.durationMs);
    const frames = sum(w => w.frames);
    const round = n => Math.round(n * 10) / 10;
    return {
      build: r.build, system: [r.os, r.browser, r.major].join(' '), gpu: r.gpu, threads: r.cores || '?', 'GB~': r.ram || '?',
      map: r.map, mode: r.role + '/' + r.contract, preset: quality[r.quality],
      visits: new Set(windows.map(w => w.session)).size, seconds: Math.round(ms / 1000),
      avgMP: round(sum(w => w.width * w.height * w.durationMs) / ms / 1e6),
      fps: round(frames * 1000 / ms), worstLow: Math.min(...windows.map(w => w.low)),
      hitchesPerMin: round(sum(w => w.spikes) * 60000 / ms), cpuMs: round(sum(w => w.cpuMs * w.frames) / frames),
    };
  }).sort((a,b) => a.fps - b.fps);
}

export async function readRows(args, path = 'reports') {
  const hours = args.find(x => !x.startsWith('--')) ?? '24';
  if (!(Number(hours) > 0 && Number(hours) <= 720)) throw Error('Usage: npm run perf:report -- [hours up to 720] [--json]');
  const since = Date.now() - Number(hours) * 3600000;
  const key = (await readFile(join(homedir(), '.config/op2/performance.key'), 'utf8')).trim();
  const rows = [];
  let cursor;
  do {
    const url = new URL('https://op2-performance.jaredb650.workers.dev/' + path);
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!response.ok) throw Error('Performance service returned ' + response.status);
    const page = await response.json();
    rows.push(...page.rows.filter(r => r.at >= since));
    cursor = page.rows.some(r => r.at < since - 60000) ? null : page.cursor;
  } while (cursor);
  return { hours, rows };
}

async function main(args) {
  const { hours, rows: all } = await readRows(args);
  const visit = args.find(a => a.startsWith('--visit='))?.slice(8).toLowerCase();
  if (visit !== undefined && !/^[0-9a-f]{8}$/.test(visit)) throw Error('Use the eight-character visit ID from Settings → Performance.');
  const rows = visit ? all.filter(r => r.session.startsWith(visit)) : all;
  if (args.includes('--json')) return console.log(JSON.stringify(rows, null, 2));
  if (args.includes('--systems')) return console.table(systems(rows));
  const list = summarize(rows);
  console.log('Last ' + hours + 'h · ' + list.length + ' page visits · ' +
    list.filter(r => r.avgFPS !== '-').length + ' with gameplay · ' + rows.filter(r => r.kind === 'play').length + ' gameplay windows');
  if (!list.length) return;
  if (visit || args.includes('--windows')) {
    console.table(rows.filter(r => r.kind === 'play').sort((a,b) => a.at - b.at).map(r => ({
      visit: r.session.slice(0,8), AST: stamp(r.at), window: r.sample, map: r.map, beat: r.beat, preset: quality[r.quality],
      fps: r.fps, low: r.low, p50: r.p50Ms, p95: r.p95Ms, p99: r.p99Ms, peakCPU: r.peakCpuMs,
      triangles: r.triangles, textures: r.textures, geometries: r.geometries, minScalePct: r.minScalePct,
    })));
  }
  console.table(list.map(({ visit, AST, build, system, GPU, threads, 'GB~': GB, screen }) => ({ visit, AST, build, system, GPU, threads, 'GB~': GB, screen })));
  console.log('Average FPS covers the visit. Other stats show its slowest window by average FPS. Dashes mean unavailable.');
  console.table(list.map(({ AST, build, system, GPU, threads, 'GB~': GB, screen, ...play }) => play));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
