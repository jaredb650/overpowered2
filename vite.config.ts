import { buildSync } from 'esbuild';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitId } from './server/buildId.ts';
import { availableParallelism, setPriority } from 'node:os';
import { copyPagesAssets, indexCharacters } from './tools/build/assets.ts';
import { tsImport } from 'tsx/esm/api';
import { publicReleases } from './tools/build/releases.ts';
import { stripeTipUrl } from './tools/build/stripe.ts';
import { publicPages } from './tools/build/pages.ts';

const root = dirname(fileURLToPath(import.meta.url));
const pages = process.env.OP2_DEMO_BUILD === '1' || process.env.GITHUB_ACTIONS === 'true';
const releases = publicReleases(root);

// Tests run at the lowest priority with a bounded number of workers: the dev machine is shared, and a full-suite run on
// every core at normal priority from several agents at once starved everyone else. OP2_TEST_WORKERS overrides the bound.
if (process.env.VITEST) {
  try { setPriority(0, 19); } catch { /* not allowed here: run at the normal priority */ }
}

export default defineConfig(({ command, mode }) => ({
  base: './',
  define: {
    'import.meta.env.VITE_OP2_TIP_URL': JSON.stringify(stripeTipUrl(
      loadEnv(mode, root, 'VITE_OP2_TIP_URL').VITE_OP2_TIP_URL, command,
    )),
    __BUILD__: JSON.stringify(commitId()),
    __DEMO__: JSON.stringify(pages),
    __PUBLIC_VERSION__: JSON.stringify(releases[0].version),
    __CHANGELOG__: JSON.stringify(releases),
  },
  resolve: { alias: { '@': resolve(root, 'src') } },
  server: {
    port: 5173, strictPort: false, host: '127.0.0.1', hmr: process.env.OP2_NO_HMR ? false : undefined,
    // Scratch checkouts can exhaust the OS file watcher limit before Vite reaches the game.
    watch: { ignored: ['**/tools/out/**'] },
  },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: pages ? (process.env.OP2_PRIVATE_MAPS === '1' ? 'hidden' : false) : true, copyPublicDir: !pages,
    rolldownOptions: {
      input: [resolve(root, 'index.html'), resolve(root, 'landing/index.html'), resolve(root, 'admin/index.html')],
      // Rapier includes the complete WASM binary. Keep its cache key independent of edits to Physics.ts.
      output: { codeSplitting: { groups: [{ name: 'rapier', test: /@dimforge[/\\]rapier3d-compat/ }] } },
    },
  },
  plugins: [pages && publicPages(), {
    name: 'op2-early-diagnostics',
    apply: 'build',
    transformIndexHtml(_html, context) {
      if (!pages || context.filename !== resolve(root, 'index.html')) return [];
      const script = buildSync({ entryPoints: [resolve(root, 'src/core/earlyDiagnostics.ts')], write: false,
        bundle: true, minify: true, target: 'es2022', define: { __BUILD__: JSON.stringify(commitId()), __DEMO__: 'true' } });
      return [{ tag: 'script', children: script.outputFiles[0]!.text, injectTo: 'head-prepend' }];
    },
  }, {
    name: 'op2-assets',
    apply: 'build',
    async writeBundle({ dir }) {
      if (!dir) throw new Error('Expected a build output directory');
      if (pages) copyPagesAssets(resolve(root, 'public'), dir);
      indexCharacters(resolve(dir, 'assets/characters'));
      // Only production builds need the catalog and its game-side TypeScript imports.
      const { packSounds } = await tsImport('./tools/build/soundPacks.ts', import.meta.url);
      packSounds(resolve(dir, 'audio/sfx'));
    },
  }],
  optimizeDeps: { entries: ['index.html'], exclude: ['@dimforge/rapier3d-compat'] },
  // tools/out is scratch: bots and probes leave test files and whole copies of src there.
  // setupFiles: Math.random is seeded per test (tools/test-setup.ts), so a test of real ragdolls checks the same case every
  // run. hookTimeout: a `beforeAll` that builds every gun model or a physics world takes a second alone and has taken over
  // the default 10 s on a busy machine at this priority. Use the same allowance for tests and hooks.
  test: {
    // Repeated agent runs grew the persistent transform cache to 13 GB on the shared disk.
    fsModuleCache: false,
    exclude: ['**/node_modules/**', 'tools/out/**'], maxWorkers: Number(process.env.OP2_TEST_WORKERS ?? Math.min(8, availableParallelism())),
    setupFiles: ['tools/test-setup.ts'], testTimeout: 60000, hookTimeout: 60000,
  },
}));
