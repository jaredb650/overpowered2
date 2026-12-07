#!/usr/bin/env npx tsx
/**
 * Stage 2A Tactics Measuring Kit (`docs/proposals/endless-humans-overtime.md`, sections 2.4 & 5).
 *
 * Runs the 7 scripted player bots (`camp`, `run`, `strafe`, `sword`, `flamer`, `wallshoot`, `snipe`)
 * on the real headless World, Rapier physics, nav graph, EnemyManager, Outpost squads, and real
 * ballistics, measuring every metric in `TACTICS_TARGETS`.
 *
 * Usage:
 *   npx tsx tools/scripts/tactics-bench.ts --map killhouse --round 10 --bots all --seeds 5
 *   npx tsx tools/scripts/tactics-bench.ts --map both --round 10 --bots camp,strafe --seed 1 --json
 *
 * Uses Vite's SSR module loader in middleware mode so Vite-only transforms (`import.meta.glob` in
 * `src/enemies/outpost/chatter/personality.ts`) execute cleanly directly under `tsx`.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dir, '../..');

async function main(): Promise<void> {
  const server = await createServer({
    root: rootDir,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { alias: { '@': resolve(rootDir, 'src') } },
    define: {
      __BUILD__: JSON.stringify('tactics-bench'),
      __DEMO__: JSON.stringify(false),
    },
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const cli = (await server.ssrLoadModule(resolve(__dir, 'tactics/cli.ts'))) as {
      runCli: (argv: readonly string[]) => Promise<void>;
    };
    await cli.runCli(process.argv.slice(2));
  } finally {
    await server.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
