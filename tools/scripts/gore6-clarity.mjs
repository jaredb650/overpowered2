// Reuse the visibility range input and its strict pose, RNG and render checks.
// With --port, capture into a new folder. Without it, audit existing frames.
import { deepStrictEqual, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';

const trigger = fileURLToPath(new URL('./gore6-visibility.mjs', import.meta.url));
const twin = { VIS_ITEM: 'shotgun', VIS_TWIN: 0.275, VIS_PITCH: -0.101, VIS_DISTANCE: 2.92, VIS_STOCK: 1 };
const spread = { VIS_ITEM: 'shotgun', VIS_PITCH: -0.128, VIS_DISTANCE: 2.39, VIS_TARGETS: 3 };
const low = { VIS_Q: 0, VIS_PITCH: -0.34, VIS_N: 20 };
const cases = {
  twin, twinlow: { ...twin, VIS_Q: 0 }, spread, arm: { VIS_ITEM: 'shotgun', VIS_PITCH: -0.34 },
  smg: { VIS_N: 20 }, low, drs: { ...low, VIS_N: 21, VIS_DRS: 5, VIS_GAP: 3 },
  twindrs: { ...twin, VIS_Q: 0, VIS_N: 12, VIS_DRS: 5, VIS_GAP: 3 },
  combat: { VIS_N: 60, VIS_HOLD: 50, VIS_PITCH: -0.26, VIS_DISTANCE: 2.1, VIS_TARGETS: 3 },
  play: { VIS_N: 24, VIS_HOLD: 26, VIS_PITCH: -0.13, VIS_DISTANCE: 2.36, VIS_STOCK: 1, VIS_TARGETS: 3 },
  excess: { ...spread, VIS_GORE: 2, VIS_PUFF: 7 },
};
const passes = ['off', 'on', 'ref'];

function capture(folder, scene, port) {
  ok(Number.isInteger(port) && port > 0 && port <= 65535 && port !== 5173, 'Use a private server port');
  ok(!existsSync(folder), 'Choose a new output folder for ' + scene);
  mkdirSync(folder, { recursive: true });
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VIS_')));
  for (const pass of passes) {
    // Only the reference suppresses transient materials. Both playback passes use every layer.
    const query = pass === 'off' ? '&clarity6=0' : '';
    const shot = execFileSync(process.execPath, [
      'tools/shot.mjs', '--port', String(port), '--url', '/?map=range' + query,
      '--w', '1440', '--h', '900', '--dpr', '2', '--wait', '500', '--timeout', '420', '--quiet',
      '--script', trigger, '--out', join(folder, pass, 'last.png'),
    ], { env: { ...env, VIS_PROBE: 1, VIS_HUD: 1, VIS_N: 10, ...cases[scene], VIS_HIDE: pass === 'ref' ? 'fx' : '' } });
    deepStrictEqual(JSON.parse(shot).errors, []);
  }
}

// Rough screen coverage checks, in addition to the entry-disc test. Amber and
// red overlap when the flash lights the spray. Neither mask counts particles.
function coverage(folder, result) {
  const dirs = passes.map(pass => join(folder, pass));
  const [off, on, ref] = dirs.map(dir => JSON.parse(readFileSync(join(dir, 'run.json'))));
  deepStrictEqual([off.hide, on.hide, ref.hide], [[], [], ['fx']]);
  for (const run of [off, ref]) {
    deepStrictEqual(run.puffs, on.puffs);
    deepStrictEqual(run.samples.map(s => s.contact), on.samples.map(s => s.contact));
  }
  const hot = [0, 0], spray = [0, 0], outside = [0, 0];
  const size = on.captureSize;
  const red = (r, g, b) => r >= 45 && r > g * 1.45 && r > b * 1.25 && Math.abs(g - b) < r * 0.33;
  for (const { n } of result.frames) {
    const images = dirs.map(dir => PNG.sync.read(readFileSync(join(dir, String(n + 4).padStart(4, '0') + '.png'))).data);
    const base = images[2];
    for (let p = 0; p < base.length; p += 4) {
      const x = p / 4 % size + 0.5 - size / 2, y = Math.floor(p / (4 * size)) + 0.5 - size / 2;
      for (let i = 0; i < 2; i++) {
        const image = images[i], r = image[p], g = image[p + 1], b = image[p + 2];
        if (r > 220 && g > 150 && base[p + 1] < 150) {
          hot[i]++;
          if (x * x + y * y > (0.10 * on.height) ** 2) outside[i]++;
        }
        if (red(r, g, b) && !red(base[p], base[p + 1], base[p + 2])) spray[i]++;
      }
    }
  }
  return { hot, outside, spray };
}

const { values, positionals: [root, ...names] } = parseArgs({
  options: { port: { type: 'string' } }, allowPositionals: true,
});
ok(root, 'Usage: node tools/scripts/gore6-clarity.mjs [--port PORT] OUTPUT [twin twinlow spread ...]');
const audit = {};
for (const name of names.length ? names : Object.keys(cases)) {
  ok(Object.hasOwn(cases, name), 'Unknown replay ' + name);
  const folder = resolve(root, name);
  if (values.port !== undefined) capture(folder, name, Number(values.port));
  const [{ prefix, ...result }] = JSON.parse(execFileSync(process.execPath, [trigger, folder + sep]));
  audit[name] = { ...result, coverage: coverage(folder, result) };
}
console.log(JSON.stringify(audit, null, 2));
