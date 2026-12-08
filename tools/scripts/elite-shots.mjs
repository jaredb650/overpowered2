// Several views of the Elite sandbox in one page load (src/sandbox/elites.ts):
//   ELITE_SHOTS="front:view=front;three:view=three" node tools/shot.mjs --port <yours> --url "/?sandbox=elites" \
//     --script tools/scripts/elite-shots.mjs --dpr 2 --w 1440 --h 900 --out tools/out/<you>/line.png
// Each shot is name:key=value,key=value. Keys: view, demo, steps (frames of 1/60 s to run first), adapt (+ separated).
export default async function eliteShots(page, { shot, sleep }) {
  await page.waitForFunction(() => !!window.__elite, null, { timeout: 90000 });
  await sleep(1200);
  await page.evaluate(() => window.__elite.pause());
  for (const entry of (process.env.ELITE_SHOTS ?? 'front:view=front').split(';').filter(Boolean)) {
    const [name, rest] = entry.split(':');
    const o = Object.fromEntries((rest ?? '').split(',').filter(Boolean).map(p => p.split('=')));
    await page.evaluate(opt => {
      const e = window.__elite;
      if (opt.adapt !== undefined) e.adapt(opt.adapt.split('+').filter(Boolean));
      if (opt.demo) e.demo(opt.demo);
      if (opt.view) e.view(opt.view);
      const n = Number(opt.steps ?? 3);
      for (let i = 0; i < n; i++) e.step(1 / 60);
    }, o);
    await sleep(350);
    await shot(name);
  }
}
