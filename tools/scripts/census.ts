#!/usr/bin/env npx tsx
/**
 * What the human soldiers really do in a fight, counted on the real maps with a scripted player (docs/proposals/soldier-ai-2.md).
 *
 *   npx tsx tools/scripts/census.ts --map killhouse --bot strafe --seed 1 --from 1 --to 10 --duration 1800 --cont 1 --out f.json
 *
 * --cont 1 plays on from round --from to round --to; --cont 0 plays the one round.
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
      __BUILD__: JSON.stringify('census'),
      __DEMO__: JSON.stringify(false),
    },
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const cli = (await server.ssrLoadModule(resolve(__dir, 'tactics/census.ts'))) as {
      census: (argv: string[]) => Promise<void>;
    };
    await cli.census(process.argv.slice(2));
  } finally {
    await server.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
