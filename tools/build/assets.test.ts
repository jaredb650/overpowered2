import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { MODEL_MAGIC, MODEL_VERSION } from '../../src/characters/format';
import { copyPagesAssets, indexCharacters } from './assets';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'op2-build-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('publishes silent playlists without copying tracks or changing local music', () => {
  const source = join(dir, 'public');
  const out = join(dir, 'dist');
  const lists = ['audio/music', 'audio/ost'];
  for (const list of lists) {
    mkdirSync(join(source, list, 'menu'), { recursive: true });
    writeFileSync(join(source, list, 'manifest.json'), 'local playlist');
    writeFileSync(join(source, list, 'menu/song.mp3'), 'private');
  }
  writeFileSync(join(source, 'audio/effect.mp3'), 'effect');
  copyPagesAssets(source, out);
  expect(readFileSync(join(out, 'audio/effect.mp3'), 'utf8')).toBe('effect');
  for (const list of lists) {
    expect(readdirSync(join(out, list))).toEqual(['manifest.json']);
    expect(JSON.parse(readFileSync(join(out, list, 'manifest.json'), 'utf8'))).toEqual({ menu: [], easy: [], hard: [] });
    expect(readFileSync(join(source, list, 'manifest.json'), 'utf8')).toBe('local playlist');
    expect(readFileSync(join(source, list, 'menu/song.mp3'), 'utf8')).toBe('private');
  }
  writeFileSync(join(out, 'audio/music/stale.mp3'), 'old');
  expect(() => copyPagesAssets(source, out)).toThrow(/Stale music/);
});

it('versions files independently and checks atlas paths relative to the model', () => {
  const header = Buffer.from(JSON.stringify({ atlas: { albedo: 'a.png', normal: 'n.png' } }));
  const model = Buffer.alloc(12 + header.length);
  model.writeUInt32LE(MODEL_MAGIC);
  model.writeUInt32LE(MODEL_VERSION, 4);
  model.writeUInt32LE(header.length, 8);
  header.copy(model, 12);
  const manifest = join(dir, 'manifest.json');
  writeFileSync(manifest, JSON.stringify({ version: MODEL_VERSION, models: { test: { file: 'militia/test.bin', bytes: model.length } } }));
  mkdirSync(join(dir, 'militia'));
  writeFileSync(join(dir, 'militia/test.bin'), model);
  writeFileSync(join(dir, 'militia/a.png'), 'first');
  writeFileSync(join(dir, 'n.png'), 'wrong folder');
  expect(() => indexCharacters(dir)).toThrow('militia/n.png');
  writeFileSync(join(dir, 'militia/n.png'), 'normal');
  const hashes = () => {
    indexCharacters(dir);
    return JSON.parse(readFileSync(manifest, 'utf8')).hashes;
  };
  const first = hashes();
  expect(hashes()).toEqual(first);
  writeFileSync(join(dir, 'militia/a.png'), 'other');
  const next = hashes();
  expect(next['militia/a.png']).not.toBe(first['militia/a.png']);
  expect(next).toEqual({ ...first, 'militia/a.png': next['militia/a.png'] });
  rmSync(join(dir, 'militia/test.bin'));
  expect(hashes).toThrow('militia/test.bin');
});
