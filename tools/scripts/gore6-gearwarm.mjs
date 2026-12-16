// Compare two gore6-cold or gore6-cold-audit runs. Vary gearWarm6 or just warm6.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { compare } from './gore6-executions.mjs';

const dirs = process.argv.slice(2);
equal(dirs.length, 2, 'Pass the switch-off directory followed by the default directory');
const visual = existsSync(join(dirs[0], 'trace.json.gz'));
const load = file => {
  const bytes = readFileSync(file);
  return JSON.parse(file.endsWith('.gz') ? gunzipSync(bytes) : bytes);
};
const [before, after] = dirs.map(dir => load(dir.endsWith('.json.gz') ? dir : join(dir, visual ? 'trace.json.gz' : 'cold.json')));
const query = new URLSearchParams(before.query);
const view = query.has('warm6') && !query.has('gearWarm6');
const flag = view ? 'warm6' : 'gearWarm6';
equal(query.get(flag), '0');
query.delete(flag);
before.query = '?' + query;
equal(before.query, after.query);

if (visual) {
  const [a, b] = dirs.map(dir => load(join(dir, 'hash.json')));
  const changed = b.flatMap((h, i) => a[i] === h ? [] : [i]);
  const report = before.kind === 'stab' ? { kind: 'stab', samples: before.frames.length } : compare(before, after);
  console.log(JSON.stringify({ ...report, changedPixelsAt: changed }, null, 2));
  if (before.kind === 'stab') deepEqual(before, after);
  else ok(report.eventsMatch && report.recovered && !Object.keys(report.changed).length, 'Gameplay changed');
  equal(a.length, report.samples);
  equal(b.length, report.samples);
  equal(changed.length, 0, 'Full RGBA frames changed');
} else {
  for (const field of ['fixed', 'sync', 'detail', 'quality', 'size', 'gpu', 'parallel']) deepEqual(before[field], after[field]);
  for (const trace of [before, after]) ok(trace.done && trace.detail && !trace.error && !trace.glError && !trace.disjoint);
  const kind = query.get('exec') ?? 'smg';
  const split = kind === 'katanaYSplit';
  const contact = t => t.frames.find(f => split ? f.marks >= 3 : f.marks || f.wound != null);
  const programs = t => [...t.initialPrograms, ...t.programs];
  const mark = contact(before).i;
  if (view) equal(kind, 'smg', 'Use the close Range shot for the view return');
  const chosen = view ? before.programs.filter(p => after.initialPrograms.some(a => a.key === p.key)) :
    before.programs.filter(p => p.key.endsWith('op2-gear-blood') ||
    (split && p.i >= mark && p.pass === 'opaque' && p.key.endsWith('onBeforeCompile() {}')));
  const moved = chosen.map(p => {
    const resident = after.initialPrograms.find(a => a.key === p.key);
    const linked = after.programs.find(a => a.key === p.key);
    return { from: [p.i, p.pass], to: resident ? ['initial', resident.i] : [linked?.i, linked?.pass] };
  });
  const summarize = t => {
    const f = contact(t), during = t.frames.filter(f => kind === 'smg' ? f.i >= 0 : f.active);
    const lead = t.frames.filter(f => f.i < (kind === 'smg' ? 0 : 12));
    const max = (frames, key) => Math.max(...frames.map(f => f[key] ?? 0));
    return {
      ready: t.ready, initial: t.initial, links: t.links.length, final: t.frames.at(-1).programs,
      initialMemory: t.initialMemory, finalMemory: t.finalMemory,
      contact: { i: f.i, total: f.total, render: f.render, update: f.update, wait: f.wait },
      worstActive: max(during, 'total'), worstActiveInterval: max(during, 'interval'),
      worstBeforeInput: max(lead, 'total'), worstBeforeInputInterval: max(lead, 'interval'),
    };
  };
  const keys = t => programs(t).map(p => p.key).sort();
  console.log(JSON.stringify({ kind, quality: after.quality, moved, off: summarize(before), on: summarize(after) },
    (_, v) => typeof v === 'number' ? +v.toFixed(1) : v, 2));
  if (view) {
    const expected = after.parallel ? (after.quality === 0 ? 1 : 2) : 0;
    equal(chosen.length, expected);
    equal(after.initialPrograms.length - before.initialPrograms.length, expected);
    deepEqual(keys(before), keys(after));
    // The beads arrive first. A connected film can follow several ticks later.
    if (expected) equal(Math.min(...chosen.map(p => p.i)), mark, 'Expected first use on contact');
  } else if (split || kind === 'headRip') {
    equal(chosen.length, split ? 5 : 2);
    deepEqual(keys(before), keys(after));
    if (after.parallel) {
      for (const { to: [at] } of moved) ok(at === 'initial' || at < contact(after).i, 'Late link');
    } else for (const { to, from } of moved) {
      equal(to[1], from[1], 'Unexpected precompile');
      if (after.fixed) equal(to[0], from[0], 'First use moved without parallel compilation');
    }
  } else if (kind === 'smg') {
    const plain = t => keys(t).filter(key => !key.endsWith('op2-gear-blood'));
    deepEqual(plain(before), plain(after));
    const wet = after.initialPrograms.filter(p => p.key.endsWith('op2-gear-blood'));
    equal(wet.length, after.parallel ? 2 : 0);
  }
}
