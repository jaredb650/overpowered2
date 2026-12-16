// Use the same input, projected marks and 60 Hz clock as the visibility replay.
// Run directly with paired folder prefixes to compare lossless screen samples.
import { deepStrictEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import visibility from './gore6-visibility.mjs';
export { before } from './gore6-visibility.mjs';

export default async function readability(page, helpers) {
  if (!process.env.READ_ACTOR && !process.env.READ_LAMP) return visibility(page, helpers);
  for (let i = 0; i < 240; ++i) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await helpers.sleep(96);
  }
  await page.evaluate(async ({ actor, lamp }) => {
    const { ctx } = window.__op2;
    if (actor) {
      if (actor.startsWith('elite_')) await ctx.enemies.preloadElite();
      const s = window.__lab.spawner, place = s.place.bind(s);
      s.place = (_, point, ai) => place(actor, point, ai);
    }
    if (lamp === 'off' || lamp === 'wide') ctx.weapons.fitMod('smgLight', false);
    if (lamp === 'wide') {
      const rack = ctx.contracts.chips.rack;
      rack.grant('headlamp');
      rack.fit('headlamp', true);
    }
    // Diagnostic only. Keep the fitted part and all other lights.
    if (lamp === 'mute' || lamp === 'dim') {
      ctx.render.beforeDraw.add(() => { ctx.viewmodel.torch.intensity = lamp === 'mute' ? 0 : 1; });
    }
  }, { actor: process.env.READ_ACTOR, lamp: process.env.READ_LAMP });
  const run = await visibility(page, helpers);
  if (process.env.READ_LAMP === 'wide') ok(await page.evaluate(() => window.__op2.ctx.contracts.headlamp.active));
  return run;
}

// A small neighbourhood of each precise entry in its first six 60 Hz frames.
// Include the cloth surrounding the recess. Count shared pixels just once.
function audit(prefix) {
  const mute = process.env.READ_LAMP === 'mute';
  const paths = ['off', mute ? 'mute' : 'on'].map(k => prefix + k);
  const [a, b] = paths.map(p => JSON.parse(readFileSync(join(p, 'run.json'))));
  const { captureSize: size, marks, width, height } = a;
  const difference = field => {
    let peak = 0;
    for (const [i, sample] of a.samples.entries()) {
      const x = [sample[field]].flat(2), y = [b.samples[i][field]].flat(2);
      deepStrictEqual(x.length, y.length);
      for (let j = 0; j < x.length; ++j) peak = Math.max(peak, Math.abs(x[j] - y[j]));
    }
    return peak;
  };
  const drift = { light: difference('light'), screen: difference('screen'), contact: difference('contact'), triangles: difference('triangles') };
  ok(drift.light <= 1e-6 && drift.screen < 0.001 && drift.contact < 0.001, 'Lights or projected marks moved');
  if (mute) ok(a.samples.every(s => s.torch > 0) && b.samples.every(s => s.torch === 0));
  const stable = ({ samples, ...run }) => ({ ...run,
    samples: samples.map(({ ms, light, screen, contact, triangles, torch, ...sample }) => mute ? sample : { ...sample, torch }),
  });
  deepStrictEqual(stable(a), stable(b));
  ok(!a.errors.length && a.probe);
  const group = () => ({ pixels: 0, maximum: 0, white: [0, 0], red: [0, 0], blue: [0, 0] });
  const first = group(), window = group(), repeat = group();
  let changed = 0, maximum = 0;
  for (const { n, screen } of a.samples) {
    const [before, after] = paths.map(p => PNG.sync.read(readFileSync(join(p, String(n + 4).padStart(4, '0') + '.png'))).data);
    const mask = new Uint8Array(size * size);
    let fresh = false;
    for (const [index, [cx, cy, radius]] of screen.entries()) {
      const m = marks[index];
      if (!m.surface || ![0, 2].includes(m.kind) || n - m.n >= 6) continue;
      const x = cx - (width - size) / 2, y = cy - (height - size) / 2;
      const r = Math.max(4, Math.min(5 * radius, height * 0.085));
      if (n - m.n < a.gap) fresh = true;
      for (let j = Math.max(0, Math.floor(y - r)); j < Math.min(size, y + r); ++j) {
        for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(size, x + r); ++i) {
          if ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 <= r * r) mask[j * size + i] = 1;
        }
      }
    }
    const totals = [window];
    if (fresh) totals.push(first);
    if (n >= 19) totals.push(repeat);
    for (let i = 0; i < mask.length; ++i) {
      const p = i * 4;
      const delta = Math.max(Math.abs(after[p] - before[p]), Math.abs(after[p+1] - before[p+1]), Math.abs(after[p+2] - before[p+2]));
      if (delta > 0) ++changed;
      maximum = Math.max(delta, maximum);
      if (!mask[i]) continue;
      for (const t of totals) {
        ++t.pixels;
        t.maximum = Math.max(t.maximum, delta);
        for (let k = 0; k < 2; ++k) {
          const data = k ? after : before, r = data[p], g = data[p+1], b = data[p+2];
          if (Math.min(r, g, b) >= 230) ++t.white[k];
          if (r >= 45 && r > 1.45 * g && r > 1.25 * b) ++t.red[k];
          if (b >= 45 && b > 1.25 * r && b > 1.1 * g) ++t.blue[k];
        }
      }
    }
  }
  const percentages = t => {
    const percent = values => values.map(n => +(n * 100 / t.pixels).toFixed(2));
    return !t.pixels ? null : { pixels: t.pixels, maximum: t.maximum, white: percent(t.white), red: percent(t.red), blue: percent(t.blue) };
  };
  return { prefix, width, height, viewport: a.viewport, frames: a.samples.length, hits: a.hits.length, marks: marks.length,
    lamp: [a.samples[0].torch, b.samples[0].torch], drift, changed, maximum, first: percentages(first), window: percentages(window), repeat: percentages(repeat) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(process.argv.slice(2).map(audit), null, 2));
}
