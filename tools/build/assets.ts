import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { MODEL_VERSION, readModelHeader, type Manifest } from '../../src/characters/format.ts';

const silent = new Set(['audio/music', 'audio/ost']);

/** Filter before copying. A local Pages build must never copy a private track, even temporarily. */
export function copyPagesAssets(source: string, output: string, dir = ''): void {
  const destination = join(output, dir);
  mkdirSync(destination, { recursive: true });
  if (silent.has(dir)) {
    if (readdirSync(destination).some(file => file !== 'manifest.json')) {
      throw new Error(`Stale music in ${destination}. Build into an empty directory.`);
    }
    writeFileSync(join(destination, 'manifest.json'), '{"menu":[],"easy":[],"hard":[]}\n');
    return;
  }
  for (const entry of readdirSync(join(source, dir), { withFileTypes: true })) {
    const file = posix.join(dir, entry.name);
    if (entry.isDirectory()) copyPagesAssets(source, output, file);
    else if (entry.isFile()) copyFileSync(join(source, file), join(output, file));
    else throw new Error(`Unexpected public asset: ${file}`);
  }
}

/** Only the built manifest is extended. One hash per file lets unchanged atlases survive a new game deploy. */
export function indexCharacters(dir: string): void {
  const path = join(dir, 'manifest.json');
  const manifest: Manifest = JSON.parse(readFileSync(path, 'utf8'));
  if (manifest.version !== MODEL_VERSION) throw new Error(`Re-bake characters: outdated ${path}`);
  const hashes: Record<string, string> = {};
  const sizes = new Map<string, number>();
  const required = new Set<string>();
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    if (!/\.(bin|png)$/.test(file)) continue;
    const name = file.replaceAll('\\', '/');
    const bytes = readFileSync(join(dir, file));
    hashes[name] = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    sizes.set(name, bytes.length);
    if (name.endsWith('.bin')) {
      const { atlas } = readModelHeader(bytes).meta;
      if (atlas) {
        required.add(posix.join(posix.dirname(name), atlas.albedo));
        required.add(posix.join(posix.dirname(name), atlas.normal));
      }
    }
  }
  for (const { file, bytes } of Object.values(manifest.models)) {
    if (sizes.get(file) !== bytes) throw new Error(`Missing or stale character model: ${file}`);
  }
  for (const file of required) {
    if (!sizes.get(file)) throw new Error(`Missing character atlas: ${file}`);
  }
  writeFileSync(path, JSON.stringify({ ...manifest, hashes }));
}
