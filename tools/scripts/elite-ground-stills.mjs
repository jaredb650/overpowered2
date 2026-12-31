// Stills of a ground execution at given seconds: STILLS="eliteSmash:1.08,1.9;elitePress:5.2" node tools/shot.mjs ... --script this
import { dirname, join } from 'node:path';
import * as steady from './lib/steady.mjs';
export const before = page => steady.install(page);
export default async function (page, { outDir }) {
  const dir = outDir ?? dirname(process.env.OUT ?? '.');
  const base = new URL(page.url());
  for (const part of process.env.STILLS.split(';')) {
    const [id, ts] = part.split(':');
    const url = new URL(base); url.searchParams.set('exec', id);
    await page.goto(url.href, { waitUntil: 'load' });
    await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
    await page.evaluate(() => window.__exec.play());
    let at = 0;
    for (const t of ts.split(',').map(Number)) {
      await steady.frames(page, Math.round((t - at) / (steady.FRAME_MS / 1000))); at = t;
      await page.screenshot({ path: join(dir, `s-${id}-${t.toFixed(2)}.png`) });
    }
  }
}
