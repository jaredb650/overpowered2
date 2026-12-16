// Observe the existing player replay without injecting contacts. The capture
// hook makes a copy of each active pose, so this is not a timing benchmark.
import visibility, { before } from './gore6-visibility.mjs';
export { before };
export default async function test(page, helpers) {
  for (let i = 0; i < 240; ++i) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await helpers.sleep(96);
  }
  await page.evaluate(async () => {
    const { captureEdges } = await import('/src/characters/anatomy/looseMaterial.ts');
    const { game } = window.__op2, spawner = window.__lab.spawner;
    const frame = game.frame.bind(game), place = spawner.place.bind(spawner);
    const chain = new Uint8Array(64).fill(1), actors = [], steps = window.__observed = [];
    spawner.place = (...args) => {
      const actor = place(...args);
      actors.push(actor);
      return actor;
    };
    game.frame = draw => {
      frame(draw);
      if (!draw || !actors.length) return;
      const samples = actors.map(a => {
        const c = a.char;
        const poses = captureEdges(c?.inside, chain) ?? [];
        return { hp: a.health, damage: c?.book.cells.map(p => [p.hits, p.loss, p.breaks, p.bone, p.radius]),
          count: poses.length, joins: poses.flatMap(p => p.seams ? [Array.from(p.seams)] : []) };
      });
      steps.push(samples);
    };
  });
  const result = await visibility(page, helpers);
  return { ...result, output: await page.evaluate(() => window.__observed) };
}
