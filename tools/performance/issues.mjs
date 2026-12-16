import { readRows } from './report.mjs';
import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const cache = new Map();
export function translate(frame, root = process.env.OP2_MAPS) {
  if (!root || !/^[\w.-]+\.js:\d+:\d+$/.test(frame)) return frame;
  const [file, line, column] = frame.split(':');
  if (!cache.has(file)) {
    try { cache.set(file, new SourceMap(JSON.parse(readFileSync(join(root, file + '.map'), 'utf8')))); }
    catch { cache.set(file, null); }
  }
  const entry = cache.get(file)?.findEntry(Number(line)-1, Number(column)-1);
  return entry?.originalSource ? entry.originalSource.replace(/^(\.\.\/)+/, '') + ':' + (entry.originalLine+1) + ':' + (entry.originalColumn+1) : frame;
}

export function analyze(input) {
  // A retry after an ambiguous network failure can duplicate a fatal. Collapse by event, then count visits.
  const rows = [...new Map(input.map(r => [r.id, r])).values()].sort((a,b) => b.at-a.at);
  const sessions = Map.groupBy(rows, r => r.session);
  const builds = [], issues = [];
  for (const [build, visits] of Map.groupBy([...sessions.values()], v => v[0].build)) {
    const count = (kind, test = () => true) => visits.filter(v => v.some(e => e.kind === kind && test(e))).length;
    const launched = visits.filter(v => v.some(e => e.kind === 'launch'));
    const clean = launched.filter(v => !v.some(e => e.kind === 'fatal')).length;
    builds.push({ build, launches: launched.length, ready: count('ready'), playing: count('checkpoint', e => e.trail.at(-1)?.[1] === 'playing'),
      fatal: count('fatal'), interrupted: count('interrupted'), safeReady: count('ready', e => e.safe),
      noFatalRecorded: launched.length ? (100*clean/launched.length).toFixed(1)+'%' : '—' });
  }
  const incidents = rows.filter(r => ['error','fatal','stall','interrupted','feedback'].includes(r.kind));
  const key = r => [r.build, r.code || r.kind, r.exception, r.stage || r.trail.at(-1)?.[1], r.asset || translate(r.frames[0] || '')].filter(Boolean).join(' · ');
  for (const [signature, group] of Map.groupBy(incidents, key)) {
    const affected = new Set(group.map(e => e.session));
    const platforms = [...new Set(group.map(e => e.os + ' / ' + e.gpu))];
    issues.push({ signature, visits: affected.size, fatal: new Set(group.filter(e => e.kind === 'fatal').map(e => e.session)).size,
      platforms: platforms.join(', '), example: group[0].session.slice(0,8) });
  }
  issues.sort((a,b) => b.fatal-a.fatal || b.visits-a.visits);
  return { builds, issues, sessions };
}
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function table(rows) {
  if (!rows.length) return '<p>No reports</p>';
  return '<table><thead><tr>' + Object.keys(rows[0]).map(k => '<th>'+escape(k)+'</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>'+Object.values(r).map(v => '<td>'+escape(v)+'</td>').join('')+'</tr>').join('') + '</tbody></table>';
}
export function dashboard({ builds, issues, sessions }, hours) {
  const visits = [...sessions].map(([id, events]) => {
    const latest = events[0];
    const tags = [...new Set(events.map(e => e.code || e.kind))].join(' · ');
    const summary = [id.slice(0,8), new Date(latest.at).toISOString(), latest.build, latest.os, latest.browser, latest.gpu,
      latest.map, latest.safe ? 'Safe mode' : '', tags].filter(Boolean).join(' / ');
    const body = events.toSorted((a,b) => a.ms-b.ms).map(event => {
      const { image, frames, ...data } = event;
      return '<pre>'+escape(JSON.stringify({...data, frames:frames.map(f => translate(f))},null,2))+'</pre>' +
        (image ? '<img loading="lazy" alt="Submitted game frame" src="'+escape(image)+'">' : '');
    }).join('');
    return '<details><summary>'+escape(summary)+'</summary>'+body+'</details>';
  }).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
  <title>OP2 playtest diagnostics</title><style>
  body{background:#0e161b;color:#ebf3f6;max-width:1240px;margin:4vh auto;padding:0 20px;font:15px/1.5 system-ui}
  h2,th{color:#ffb362}table{border-collapse:collapse;width:100%}td,th,summary{padding:10px;text-align:left;border-bottom:1px solid #345}
  pre{white-space:pre-wrap;background:#17242c;padding:14px}summary{cursor:pointer}input{padding:12px;width:60%;font:inherit}
  img{max-width:100%}td{overflow-wrap:anywhere}</style>
  <h1>OP2 · Playtest diagnostics</h1><p>Last ${escape(hours)} hours · UTC · Anonymous visits</p>
  <p>Interruptions are unconfirmed. Missing uploads can affect every count. Keep this file private.</p>
  <h2>Builds</h2>${table(builds)}<h2>Issues</h2>${table(issues)}
  <h2>Visit timelines</h2><input aria-label="Filter visits" placeholder="Search by visit ID, build, map, GPU, error or note">
  ${visits}<script>document.querySelector('input').oninput = e => {
    for (const item of document.querySelectorAll('details')) item.hidden = !item.textContent.toLowerCase().includes(e.target.value.toLowerCase());
  }</script>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const {rows, hours} = await readRows(args, 'diagnostics');
  const result = analyze(rows);
  if (args.includes('--html')) console.log(dashboard(result, hours));
  else if (args.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  else {
    console.log('Last '+hours+'h · '+result.sessions.size+' visits');
    console.table(result.builds);
    console.table(result.issues);
    for (const [id, events] of result.sessions) for (const e of events) {
      if (e.note) console.log(id.slice(0,8), JSON.stringify(e.note));
    }
  }
}
