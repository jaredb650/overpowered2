// Run via tools/shot.mjs in ?map=range. Only tears.ts changes in this
// one loaded game. Use the same grid, contacts and timing as the original
// allocation study. Profiling and byte comparisons stay outside the timings.
import { ok } from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareTears, setup, match, summary, replay } from './gore6-performance.mjs';

const previous = '010b533b99f2a7cfb1b7f2b3bfa778ac7f53d47a';
const frames = 216, rounds = 4;
const modes = ['near', 'mixed'];

export async function before(page) {
  await compareTears(page, previous);
}

// Count each sampled stack once per inclusive category. A fold can
// itself request a ray, so these counts shouldn't be added together.
function breakdown(profile) {
  const nodes = new Map(profile.nodes.map(n => [n.id, n]));
  const samples = { wound: 0, geometry: 0, fitting: 0, nearby: 0, strata: 0, motion: 0 };
  function walk(id, active) {
    const node = nodes.get(id), frame = node.callFrame;
    const name = frame.url.split('/').at(-1).split('?')[0] + '.' + frame.functionName;
    const category = {
      'Character.ts.wound': 'wound', 'tears.ts.tearGeometry': 'geometry',
      'tears.ts.nearby': 'fitting', 'tears.ts.rootAt': 'fitting', 'tears.ts.rimAt': 'fitting',
      'bindPatches.ts.nearbyTriangles': 'nearby', 'strata.ts.layStrata': 'strata',
      'looseMaterial.ts.bindEdges': 'motion',
    }[name];
    if (category && !active.includes(category)) active = [...active, category];
    if (active.includes('wound')) for (const key of active) samples[key] += node.hitCount;
    for (const child of node.children ?? []) walk(child, active);
  }
  walk(1, []);
  ok(samples.wound && samples.fitting);
  return samples;
}

export default async function run(page, helpers) {
  if (process.env.VIS_N) return replay(page, helpers);
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const meta = await page.evaluate(setup);
  const trial = opts => page.evaluate(o => window.bench(o), { count: frames, ...opts });
  const checks = {}, runs = [], stats = {};
  await trial({ mode: 'near', old: true, count: 84 });
  for (const mode of modes) {
    const a = await trial({ mode, old: true, check: 'all' });
    const b = await trial({ mode, old: false, check: 'all' });
    match(a, b);
    ok(a.checked.meshes);
    checks[mode] = a.checked;
  }
  for (let i = 0; i < rounds; i++) {
    for (const mode of i % 2 ? ['mixed', 'near'] : modes) {
      const a = await trial({ mode, old: !(i % 2), timed: true });
      const b = await trial({ mode, old: !!(i % 2), timed: true });
      match(a, b);
      runs.push(a, b);
    }
    console.error('[crowdcost] completed timing round ' + (i + 1));
  }
  for (const mode of modes) {
    const pick = old => summary(runs.filter(r => r.mode === mode && r.old === old));
    stats[mode] = { previous: pick(true), current: pick(false) };
  }
  writeFileSync(join(helpers.outDir, 'timings.json'), JSON.stringify(runs));
  const session = await page.context().newCDPSession(page);
  await session.send('Profiler.enable');
  await session.send('Profiler.setSamplingInterval', { interval: 100 });
  const profile = {};
  for (const old of [true, false]) {
    await session.send('Profiler.start');
    await trial({ mode: 'near', old });
    const result = await session.send('Profiler.stop');
    profile[old ? 'previous' : 'current'] = breakdown(result.profile);
  }
  await session.detach();
  const report = { previous, meta, frames, rounds, checks, stats, profile };
  writeFileSync(join(helpers.outDir, 'summary.json'), JSON.stringify(report, null, 2));
  return { meta, checks, profile, near: [stats.near.previous.hits.mark, stats.near.current.hits.mark],
    mixed: [stats.mixed.previous.hits.mark, stats.mixed.current.hits.mark] };
}
