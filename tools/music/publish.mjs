// Only scan these two private folders. Never upload the owner's local placeholder library or any game assets.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = join(root, 'soundtrack');
const output = join(root, 'tools/out/music-publish');
const mode = process.argv[2] ?? '--prepare';
if (!['--prepare', '--local', '--remote'].includes(mode)) throw Error('Choose --prepare, --local or --remote');
const local = {}, remote = {};
const uploads = new Map();

for (const state of ['outpost', 'commander']) {
  local[state] = [];
  remote[state] = [];
  const folder = join(source, state);
  const files = readdirSync(folder, { withFileTypes: true }).filter(e => e.isFile() && /\.mp3$/i.test(e.name));
  if (!files.length || (state === 'commander' && files.length !== 1)) throw Error('Expected level MP3s and exactly one Commander MP3');
  for (const name of files.map(e => e.name).sort()) {
    if (!/^[a-zA-Z0-9_-]+\.mp3$/.test(name)) throw Error('Use a simple filename like level-1.mp3: ' + name);
    const path = join(folder, name);
    const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
    const file = digest + '.mp3';
    if (uploads.has(file)) throw Error('Duplicate audio: ' + name);
    const title = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=title', '-of', 'default=nw=1:nk=1', path], { encoding: 'utf8' }).trim() || name.slice(0, -4);
    local[state].push({ file: state + '/' + name, title });
    remote[state].push({ file, title });
    uploads.set(file, path);
  }
}

writeFileSync(join(source, 'manifest.json'), JSON.stringify(local, null, 2) + '\n');
console.log(`Prepared ${uploads.size} local tracks.`);
if (mode !== '--prepare') {
  mkdirSync(output, { recursive: true });
  const manifest = join(output, 'manifest.json');
  writeFileSync(manifest, JSON.stringify(remote));
  // Keep credentials outside the project and pass them only to remote Wrangler commands.
  const credentials = join(homedir(), '.config/op2/music-cloudflare.json');
  const env = { ...process.env };
  if (mode === '--remote' && !env.CLOUDFLARE_API_TOKEN && !env.CLOUDFLARE_ACCOUNT_ID && existsSync(credentials)) {
    const saved = JSON.parse(readFileSync(credentials, 'utf8'));
    env.CLOUDFLARE_API_TOKEN = saved.CLOUDFLARE_API_TOKEN;
    env.CLOUDFLARE_ACCOUNT_ID = saved.CLOUDFLARE_ACCOUNT_ID;
  }
  const put = (key, path, type) => execFileSync('npx', [
    '--yes', 'wrangler@4.173.1', 'r2', 'object', 'put', 'op2-music/' + key, mode, '--file', path,
    '--content-type', type, '--config', 'tools/music/worker/wrangler.jsonc',
  ], { cwd: root, env, stdio: 'inherit' });
  for (const [file, path] of uploads) put('tracks/' + file, path, 'audio/mpeg');
  // Last, so a failed upload leaves the previous playlist playable.
  put('manifest.json', manifest, 'application/json');
}
