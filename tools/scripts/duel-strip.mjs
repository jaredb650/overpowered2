// Strips of the swordsmen's moves on the grey stage, for judging motion (docs/notes/duelists.md).
//   CLIPS=kesa,yoko N=12 node tools/shot.mjs --port <yours> --url "/?sandbox=duelists&only=ot_retainer&view=three" --w 420 --h 460 \
//     --script tools/scripts/duel-strip.mjs --out tools/out/<you>/x.png
// Writes <out folder>/strip-<clip>-<frame>.jpg; `python3` or ImageMagick puts them side by side. FROM/TO (seconds) narrow it.
import { join } from 'node:path';

export default async function (page, { outDir }) {
  const list = (process.env.CLIPS ?? 'kesa').split(','), n = Number(process.env.N ?? 12);
  await page.waitForFunction(() => window.__duel);
  await page.evaluate(() => window.__duel.pause());
  const tip = {};
  for (const name of list) {
    const len = await page.evaluate(c => { const d = window.__duel; d.clip(c); return d.length(c); }, name);
    const from = Number(process.env.FROM ?? 0), to = Math.min(len, Number(process.env.TO ?? len));
    let at = 0;
    for (let i = 0; i < n; i++) {
      const t = from + ((to - from) * i) / (n - 1);
      await page.evaluate(dt => { for (let left = dt; left > 1e-6; left -= 1 / 120) window.__duel.step(Math.min(left, 1 / 120)); }, t - at);
      at = t;
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: join(outDir, `strip-${name}-${String(i).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 86 });
    }
    tip[name] = len;
  }
  return tip;
}
