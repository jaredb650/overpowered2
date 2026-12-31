// The grounded-Elite executions from different falls: FALLS=6 EXEC=eliteSmash node tools/shot.mjs ... --script this. Each fall is thrown a
// different way before the scene starts; a row of pictures a fall, and how he lay and how long the turning over took.
import { dirname, join } from 'node:path';
import * as steady from './lib/steady.mjs';
export const before = page => steady.install(page);
export default async function (page) {
  const dir = dirname(process.env.OUT ?? '.');
  const url = new URL(page.url()); url.searchParams.set('exec', process.env.EXEC ?? 'eliteSmash');
  const at = (process.env.AT ?? '1,7,13,20,28,36,48').split(',').map(Number);
  for (let n = 0; n < Number(process.env.FALLS ?? 6); n++) {
    await page.goto(url.href, { waitUntil: 'load' });
    await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
    await page.evaluate(n => {
      const x = window.__exec, e = x.victim(), a = n * 2.4;
      const b = (i, y, k) => ({ bone: i, rate: 0, max: 0, hold: 0, add: { x: Math.cos(a + i) * k, y, z: Math.sin(a + i) * k, isVector3: true } });
      x.ctx.gore.grapple(e.char, [b(4, 3.4, 2.2), b(0, 3.2, 1.6), b(5, 2.4 + n % 3, 3.4), b(8, 1 + n % 2 * 3, 3), b(12, 3, 2.6), b(15, 1.5, 2.8)].map(g => ({ ...g, add: Object.assign(e.position.clone(), g.add) })), 1 / 60);
    }, n);
    await steady.frames(page, 130);
    const lies = await page.evaluate(() => { const c = window.__exec.victim().char, m = c.bones[2].matrixWorld.elements; return +m[9].toFixed(2); });
    await page.evaluate(() => window.__exec.play());
    let f = 0;
    for (const t of at) {
      await steady.frames(page, t - f); f = t;
      await page.screenshot({ path: join(dir, `f${n}-${String(t).padStart(3, '0')}.png`) });
    }
    const r = await page.evaluate(() => { const c = window.__exec.victim().char, b = c.bones, p = i => [12, 13, 14].map(k => b[i].matrixWorld.elements[k]), d = (i, j) => p(i).map((v, k) => v - p(j)[k]); const flat = v => { const l = Math.hypot(v[0], v[2]); return [v[0] / l, v[2] / l]; }; const h = flat(d(4, 0)); const s = [6, 9, 12, 15].map(i => { const v = d(i, i < 10 ? 2 : 0); return +(v[0] * -h[1] + v[2] * h[0]).toFixed(2); }); return { frontY: +b[2].matrixWorld.elements[9].toFixed(2), sideways: s, along: [12, 15].map(i => { const v = d(i, 0); return +(v[0] * h[0] + v[2] * h[1]).toFixed(2); }) }; });
    console.log('FALL', n, 'chest front y before', lies, 'after', JSON.stringify(r));
  }
}
