// The Brine Hauler from every side in its sandbox.
//   node tools/shot.mjs --port <yours> --url "/?sandbox=hauler" --script tools/scripts/desert-rig-look.mjs --out tools/out/you/rig.png --dpr 2
const VIEWS = {
  front: [Math.PI - 0.55, 0.12, 17], side: [Math.PI / 2, 0.1, 20], back: [0.6, 0.22, 19], top: [Math.PI - 0.8, 0.75, 21],
  nose: [Math.PI - 0.3, 0.1, 8.5, 0, 2, -3.5], gun: [Math.PI - 0.7, 0.3, 5.5, 0, 3.6, 0], tubes: [-Math.PI / 2 - 0.4, 0.15, 7, 0, 2.2, 5], wheel: [Math.PI / 2 + 0.3, 0.05, 6, 1, 1.2, -1.5],
};
export default async function rigLook(page, h) {
  await page.waitForFunction(() => window.__hauler, null, { timeout: 60000 });
  for (const [name, v] of Object.entries(VIEWS)) {
    await page.evaluate(a => window.__hauler.look(...a), v);
    await h.sleep(250);
    await h.shot(name);
  }
  return page.evaluate(() => window.__op2.stats());
}
