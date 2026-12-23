import { startup, startupHelp } from '../../admin/startup.js';
import { readRows } from './report.mjs';
import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const cache = new Map();
export function translate(frame, root = process.env.OP2_MAPS) {
  if (!root || !/^[\w.-]+\.js:\d+:\d+$/.test(frame)) return frame;
  const [file, line, column] = frame.split(':');
  const path = join(root, file + '.map');
  if (!cache.has(path)) {
    try { cache.set(path, new SourceMap(JSON.parse(readFileSync(path, 'utf8')))); }
    catch { cache.set(path, null); }
  }
  const entry = cache.get(path)?.findEntry(Number(line)-1, Number(column)-1);
  return entry?.originalSource ? entry.originalSource.replace(/^(\.\.\/)+/, '') + ':' + (entry.originalLine+1) + ':' + (entry.originalColumn+1) : frame;
}

// No control sequences, forged log lines or bidi overrides in terminal output.
const line = text => String(text).replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ');
const milestone = e => e.trail.findLast(([,stage]) => !/^(warn|error):/.test(stage))?.[1];
const operation = e => [e.stage, milestone(e)]
  .filter(Boolean).join(' at ') || 'unknown';
function shaderExample(signature, group) {
  // Pick a real example with compiler output in preference to an empty driver log.
  const e = group.find(r => r.shader?.vertex || r.shader?.fragment || r.shader?.program)
    ?? group.find(r => r.frames.length) ?? group[0];
  const s = e.shader;
  const status = ok => ok == null ? 'unknown' : ok ? 'OK' : 'failed';
  const details = [signature, 'Operations: ' + [...new Set(group.map(operation))].join(', '),
    'Example: ' + e.session.slice(0,8) + ' · ' + operation(e) + ' · ' + e.os + ' / ' + e.gpu];
  if (s) {
    details.push('Vertex: ' + status(s.vertexOK) + ' · Fragment: ' + status(s.fragmentOK) +
      ' · Link: ' + status(s.linked) + ' · Context lost: ' + s.lost);
    for (const key of ['vertex', 'fragment', 'program']) if (s[key]) details.push(key + ' log: ' + s[key]);
  }
  for (const frame of e.frames) details.push('  ' + translate(frame));
  return details.map(line).join('\n');
}

export function analyze(input, now = Date.now()) {
  // A retry after an ambiguous network failure can duplicate a fatal. Collapse by event, then count visits.
  const unique = new Map();
  for (const r of input) {
    if (!unique.has(r.id) || r.at > unique.get(r.id).at) unique.set(r.id, r);
  }
  const rows = [...unique.values()].sort((a,b) => b.at-a.at);
  const sessions = Map.groupBy(rows, r => r.session);
  const builds = [], issues = [], starts = [], incomplete = [], shaders = [];
  const outcomes = new Map();
  for (const [build, visits] of Map.groupBy([...sessions.values()], v => v[0].build)) {
    const count = (kind, test = () => true) => visits.filter(v => v.some(e => e.kind === kind && test(e))).length;
    const launched = visits.filter(v => v.some(e => e.kind === 'launch'));
    const clean = launched.filter(v => !v.some(e => e.kind === 'fatal')).length;
    builds.push({ build, launches: launched.length, ready: count('ready'), playing: count('checkpoint', e => e.trail.at(-1)?.[1] === 'playing'),
      fatal: count('fatal'), interrupted: count('interrupted'), safeReady: count('ready', e => e.safe),
      noFatalRecorded: launched.length ? (100*clean/launched.length).toFixed(1)+'%' : '—' });
    const counts = { build, loaded: 0, fatal: 0, error: 0, exit: 0, interrupted: 0, stall: 0, recent: 0, unconfirmed: 0, incomplete: 0 };
    const stages = new Map();
    for (const events of visits) {
      const { outcome, stage } = startup(events, now);
      const id = events[0].session;
      outcomes.set(id, stage ? outcome + ' at ' + stage : outcome);
      counts[outcome]++;
      if (outcome !== 'incomplete') continue;
      if (!stages.has(stage)) stages.set(stage, { build, stage, visits: 0, example: id.slice(0,8) });
      stages.get(stage).visits++;
    }
    starts.push(counts);
    incomplete.push(...stages.values());
  }
  incomplete.sort((a,b) => b.visits-a.visits);
  const incidents = rows.filter(r => ['error','fatal','stall','interrupted','feedback'].includes(r.kind));
  const key = r => r.code === 'SHADER_COMPILE' && r.shader?.id
    ? [r.build, r.code, r.shader.id].join(' · ')
    : [r.build, r.code || r.kind, r.exception, r.stage || milestone(r), r.asset || translate(r.frames[0] || '')].filter(Boolean).join(' · ');
  for (const [signature, group] of Map.groupBy(incidents, key)) {
    const affected = new Set(group.map(e => e.session));
    const platforms = [...new Set(group.map(e => e.os + ' / ' + e.gpu))];
    issues.push({ signature, visits: affected.size, fatal: new Set(group.filter(e => e.kind === 'fatal').map(e => e.session)).size,
      platforms: platforms.join(', '), example: group[0].session.slice(0,8) });
    if (group[0].code === 'SHADER_COMPILE') shaders.push(shaderExample(signature, group));
  }
  issues.sort((a,b) => b.fatal-a.fatal || b.visits-a.visits);
  return { builds, issues, sessions, starts, incomplete, outcomes, shaders };
}
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function table(rows) {
  if (!rows.length) return '<p>No reports</p>';
  return '<table><thead><tr>' + Object.keys(rows[0]).map(k => '<th>'+escape(k)+'</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>'+Object.values(r).map(v => '<td>'+escape(v)+'</td>').join('')+'</tr>').join('') + '</tbody></table>';
}
export function dashboard({ builds, issues, sessions, starts, incomplete, outcomes, shaders }, hours) {
  const visits = [...sessions].map(([id, events]) => {
    const latest = events[0];
    const tags = [...new Set(events.map(e => e.code || e.kind))].join(' · ');
    const summary = [id.slice(0,8), new Date(latest.at).toISOString(), latest.build, latest.os, latest.browser, latest.gpu,
      latest.map, latest.safe ? 'Safe mode' : '', outcomes.get(id), tags].filter(Boolean).join(' / ');
    const body = events.toSorted((a,b) => a.ms-b.ms).map(event => {
      const { image, frames, ...data } = event;
      return '<pre>'+escape(JSON.stringify({...data, frames:frames.map(f => translate(f))},null,2))+'</pre>' +
        (event.kind === 'feedback' && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(image)
          ? '<img loading="lazy" alt="Submitted game frame" src="'+escape(image)+'">' : '');
    }).join('');
    return '<details><summary>'+escape(summary)+'</summary>'+body+'</details>';
  }).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
  <title>OP2 playtest diagnostics</title><style>
  body{background:#0e161b;color:#ebf3f6;max-width:1240px;margin:4vh auto;padding:0 20px;font:15px/1.5 system-ui}
  h2,th{color:#ffb362}table{border-collapse:collapse;width:100%}td,th,summary{padding:10px;text-align:left;border-bottom:1px solid #345}
  pre{white-space:pre-wrap;background:#17242c;padding:14px}summary{cursor:pointer}input{padding:12px;width:60%;font:inherit}
  img{max-width:100%}td,pre,summary{overflow-wrap:anywhere}</style>
  <h1>OP2 · Playtest diagnostics</h1><p>Last ${escape(hours)} hours · UTC · Anonymous visits</p>
  <p>Interruptions are unconfirmed. Missing uploads can affect every count. Keep this file private.</p>
  <h2>Builds</h2>${table(builds)}
  <h2>Startup outcomes</h2><p>${startupHelp}</p>${table(starts)}
  <h2>Likely incomplete starts by last milestone</h2>${table(incomplete)}
  <h2>Issues</h2>${table(issues)}
  ${shaders.length ? '<h2>Shader diagnostics</h2>' + shaders.map(s => '<pre>'+escape(s)+'</pre>').join('') : ''}
  <h2>Visit timelines</h2><input aria-label="Filter visits" placeholder="Search by visit ID, build, map, GPU, error or note">
  ${visits}<script>document.querySelector('input').oninput = e => {
    for (const item of document.querySelectorAll('details')) item.hidden = !item.textContent.toLowerCase().includes(e.target.value.toLowerCase());
  }</script>`;
}

export function printReport(result, hours, output = console) {
  output.log('Last '+hours+'h · '+result.sessions.size+' visits');
  output.table(result.builds);
  output.log('Startup outcomes. ' + startupHelp);
  output.table(result.starts);
  output.log('Likely incomplete starts by last milestone');
  output.table(result.incomplete);
  output.log('Issues');
  output.table(result.issues.map(r => ({ ...r, signature: line(r.signature) })));
  for (const example of result.shaders) output.log('%s', example);
  for (const [id, events] of result.sessions) for (const e of events) {
    if (e.note) output.log(id.slice(0,8), line(JSON.stringify(e.note)));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const {rows, hours} = await readRows(args, 'diagnostics');
  const result = analyze(rows);
  if (args.includes('--html')) console.log(dashboard(result, hours));
  else if (args.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  else printReport(result, hours);
}
