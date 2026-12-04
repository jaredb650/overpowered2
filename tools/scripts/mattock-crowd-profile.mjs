// CPU profile of the Mattock crowd blasts (tools/scripts/mattock-crowd.mjs, same settings): the functions under Combat.fireRay
// by inclusive and self time, summed over every blast. For finding what one pellet's hit costs.
import crowd from './mattock-crowd.mjs';

export default async function profile(page, h) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 50 });
  await cdp.send('Profiler.start');
  const rows = await crowd(page, h);
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i + 1] ?? 0) / 1000);
  const name = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/.*\/src\//, '').replace(/.*deps\//, '')}:${n.callFrame.lineNumber + 1}`;
  const incl = new Map(), self = new Map();
  let total = 0;
  for (const [id, ms] of dt) {
    // Walk up: only samples under fireRay count.
    const chain = [];
    let k = id, under = false;
    while (k !== undefined) {
      const n = byId.get(k);
      chain.push(name(n));
      if (n.callFrame.functionName === 'fireRay') { under = true; break; }
      k = parent.get(k);
    }
    if (!under) continue;
    total += ms;
    self.set(chain[0], (self.get(chain[0]) ?? 0) + ms);
    for (const f of new Set(chain)) incl.set(f, (incl.get(f) ?? 0) + ms);
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([f, ms]) => `${ms.toFixed(1).padStart(7)}  ${f}`);
  console.log(`under fireRay: ${total.toFixed(1)} ms\n-- inclusive --\n${top(incl, 45).join('\n')}\n-- self --\n${top(self, 25).join('\n')}`);
  return rows;
}
