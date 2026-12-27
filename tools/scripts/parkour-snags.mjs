/** Runs `parkour-snags.ts` (or with `--roof`, `parkour-roof.ts`) through Vite's module loader, so `import.meta.env` and the asset imports in the maps resolve. */
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
const roof = process.argv[2] === '--roof';
try { await (await server.ssrLoadModule(`/tools/scripts/${roof ? 'parkour-roof' : 'parkour-snags'}.ts`)).main(process.argv.slice(roof ? 3 : 2)); } catch (e) { console.error(e); process.exitCode = 1; }
await server.close();
process.exit();
