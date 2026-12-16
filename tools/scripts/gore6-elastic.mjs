// Two functions in the same live Vite module, sharing all dependencies.
// Load the original loop through git only in the local shot harness.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transformWithOxc } from 'vite';

const path = 'src/characters/anatomy/volumeField.ts';
const revision = 'ca2a0bf8d62b2e5355968f92fa96e8f577343c78';

export async function before(page) {
  const old = execFileSync('git', ['show', revision + ':' + path], { encoding: 'utf8' });
  const source = old.slice(old.indexOf('function solve('), old.indexOf('function trim('));
  const { code } = await transformWithOxc(source.replace('function solve(', 'export function reference('),
    path, { target: 'esnext' });
  await page.route('**/volumeField.ts?elastic', async route => {
    const response = await route.fetch();
    const current = (await response.text()).split('//# sourceMappingURL=')[0];
    await route.fulfill({ contentType: 'text/javascript', body: current + '\n' + code + '\nexport { solve };' });
  });
}

export default async function compare(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing');
  const result = await page.evaluate(async () => {
    const { reference, solve } = await import('/src/characters/anatomy/volumeField.ts?elastic');
    const { game, ctx } = window.__op2;
    game.frame = ctx.time.tick = () => {};
    let seed = 832, comparisons = 0, components = 0;
    const rnd = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const rigs = ['trooper', 'husk'].map(id => ctx.characters.spawn(id));
    function pose(actor) {
      for (const bone of actor.bones) bone.rotation.set(rnd() - .5, rnd() - .5, rnd() - .5);
      actor.root.updateMatrixWorld(true);
    }

    function fixture(s, damaged) {
      const length = s.anchoring.length * 4;
      const u = new Float32Array(length), v = new Float32Array(length), release = new Float32Array(length);
      for (let j = 0; j < length; j += 4) {
        for (let d = j; d < j + 3; d++) {
          u[d] = (.5 - rnd()) * .017;
          v[d] = (.5 - rnd()) * .009;
          release[d] = (.5 - rnd()) * .005;
        }
        u[j + 3] = damaged ? (rnd() < .14 ? 0 : rnd() < .25 ? rnd() : 1) : (rnd() < .15 ? rnd() * .13 + .87 : 1);
        release[j + 3] = 1 + Math.floor(rnd() * 4);
      }
      const m = { region: s.region, u, v, release, charged: true };
      const cuts = {
        region: s.region,
        edge: Uint8Array.from({ length: s.links.length / 2 }, () => rnd() > .7 ? rnd() * 256 : 0),
        pressure: Uint8Array.from({ length: s.corners.length / 32 }, () => rnd() > .8 ? (damaged ? 255 : 151) : 0),
      };
      return { m, cuts };
    }

    function same(a, b, label) {
      if (!a && !b) return;
      if (!a || !b || a.length !== b.length) throw Error(label + ' shape');
      for (let i = 0; i < a.length; i++) {
        if (!Object.is(a[i], b[i])) throw Error(label + ' component ' + i);
      }
      components += a.length;
    }

    function run(damaged) {
      const fixtures = [];
      for (const actor of rigs) for (const s of actor.a.volumes) {
        const initial = fixture(s, damaged);
        fixtures.push({ s, bones: actor.bones, ...initial });
        const a = structuredClone(initial), b = structuredClone(initial);
        for (let k = 0; k < 32; k++) {
          if (k % 4 === 0) pose(actor);
          const bones = k % 5 === 2 ? undefined : actor.bones;
          const free = k % 8 === 1;
          const before = reference(s, a.m, free ? undefined : a.cuts, bones);
          const after = solve(s, b.m, free ? undefined : b.cuts, bones);
          const label = s.region + ' step ' + k + ' ';
          if (before !== after || a.m.charged !== b.m.charged) throw Error(label + 'flags');
          for (const field of ['u', 'v', 'release']) same(a.m[field], b.m[field], label + field);
          for (const field of ['edge', 'pressure', 'rest']) same(a.cuts[field], b.cuts[field], label + field);
          comparisons++;
        }
      }
      if (fixtures.length !== 12) throw Error('Missing anatomical grids');
      const copy = () => fixtures.map(({ s, m, cuts, bones }) => ({ s, bones, ...structuredClone({ m, cuts }) }));
      const original = copy(), current = copy();
      function batch(fn, list, count) {
        const start = performance.now();
        for (let k = 0; k < count; k++) for (const { s, m, cuts, bones } of list) {
          if (k % 8 === 0) m.v[1] = .008;
          fn(s, m, s.region % 3 ? cuts : undefined, bones);
        }
        return performance.now() - start;
      }
      batch(reference, original, 200);
      batch(solve, current, 200);
      const times = [];
      for (let r = 0; r < 24; r++) {
        const t = [];
        if (r % 2) t[1] = batch(solve, current, 240);
        t[0] = batch(reference, original, 240);
        if (!(r % 2)) t[1] = batch(solve, current, 240);
        times.push(t);
      }
      const median = [0, 1].map(i => {
        const a = times.map(t => t[i]).sort((a, b) => a - b);
        return (a[11] + a[12]) / 2;
      });
      for (let i = 0; i < current.length; i++) {
        same(original[i].m.u, current[i].m.u, 'end u');
        same(original[i].m.v, current[i].m.v, 'end v');
      }
      return { median, times };
    }
    const supported = run(false), removed = run(true);
    return { comparisons, components, supported, removed };
  });
  writeFileSync(join(outDir, 'elastic.json'), JSON.stringify({ revision, ...result }));
  return { steps: result.comparisons, components: result.components,
    supported: result.supported.median, removed: result.removed.median };
}
