// A living Graft-Hound knocked flat and getting up again (/?sandbox=hound&manual): a picture every HOUND_EVERY frames, and its state.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 1 });

export default async function (page, { outDir }) {
  await steady.ready(page, { until: '!!window.__hound', timeout: 90000 });
  await steady.frames(page, 20);
  await page.evaluate(() => {
    const h = window.__hound;
    h.play('houndStomp', 'side');
  });
  const rows = [], every = Number(process.env.HOUND_EVERY ?? 12);
  for (let i = 0; i < 28; i++) {
    await steady.frames(page, every);
    rows.push(await page.evaluate(() => {
      const { e, ctx } = window.__hound, d = ctx.gore.downed(e.char);
      return [e.downed, d?.landed, +e.rising.toFixed(2), +e.position.y.toFixed(2), +e.char.bones[0].getWorldPosition(e.center.clone()).y.toFixed(2), e.attack?.name ?? ''].join(' ');
    }));
    await page.screenshot({ path: `${outDir}/down-side-${String(i * every * 16 + 1000).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
  }
  return rows;
}
