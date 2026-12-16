// Observe the existing player replay without injecting contacts. The capture
// hook makes a copy of each active pose, so this is not a timing benchmark.
import * as steady from './lib/steady.mjs';
import traverse, { before as sweep } from './gore6-traverse.mjs';
import visibility, { before as range } from './gore6-visibility.mjs';
export async function before(page) {
  if (process.env.SWEEP) return sweep(page);
  await steady.install(page, { seed: 221 });
  await range(page);
}
export default async function test(page, helpers) {
  await steady.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'", grace: 18 });
  await page.evaluate(async probe => {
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
          solids: probe ? poses.flatMap(p => p.solid ? [[p.solid.outer, p.solid.inner, p.solid.points.length / 9]] : []) : undefined,
          count: poses.length, joins: poses.flatMap(p => p.seams ? [Array.from(p.seams)] : []) };
      });
      steps.push(samples);
    };
  }, !!process.env.SOLID);
  const result = await (process.env.SWEEP ? traverse : visibility)(page, helpers);
  return { ...result, output: await page.evaluate(() => window.__observed) };
}
