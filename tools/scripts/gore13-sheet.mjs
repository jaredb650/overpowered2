// A contact sheet of one gore sandbox scenario at given frames: FRAMES=22,30,45 COLUMNS=3 (the sandbox's own __gore.sheet).
export default async function sheet(page, h) {
  await page.waitForFunction(() => !!window.__gore, null, { timeout: 120000 });
  await page.evaluate(([f, c]) => window.__gore.sheet(f, c), [(process.env.FRAMES ?? '22,30,45,90,150,240').split(',').map(Number), +(process.env.COLUMNS ?? 3)]);
  await h.sleep(600);
  return { ok: true };
}
