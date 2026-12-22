import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sampleDefs } from '../../src/audio/catalog.ts';
import type { SoundPack } from '../../src/audio/sampleData.ts';

// Pages rejects individual files over 5 MB. Keep the original files for the lab and as a fallback.
// Pack only catalogued effects, in playback priority order. A changed recording invalidates its own pack.
// The Sump creatures get packs of their own, which the Sump maps fetch early.
export function packSounds(dir: string, sounds = sampleDefs(), limit = 4_800_000): void {
  const packs: SoundPack[] = [];
  const seen = new Set<string>();
  let files: SoundPack['files'] = {};
  let parts: Buffer[] = [];
  let size = 0;
  let sump = false;
  function flush() {
    if (!size) return;
    const bytes = Buffer.concat(parts);
    const name = 'sfx-' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin';
    writeFileSync(join(dir, name), bytes);
    packs.push({ name, files, size });
    files = {};
    parts = [];
    size = 0;
  }
  for (const def of sounds) for (const file of def.files ?? [def.file!]) {
    if (seen.has(file)) continue;
    seen.add(file);
    const bytes = readFileSync(join(dir, file));
    if (bytes.length > limit) continue;
    if (size + bytes.length > limit || file.startsWith('sump/') !== sump) flush();
    sump = file.startsWith('sump/');
    files[file] = [size, bytes.length];
    parts.push(bytes);
    size += bytes.length;
  }
  flush();
  writeFileSync(join(dir, 'packs.json'), JSON.stringify(packs));
}
