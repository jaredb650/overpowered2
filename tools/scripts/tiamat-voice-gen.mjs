// Voices the TIAMAT lines that have no clip yet (every line in src/allies/tiamat/lines.ts missing from
// public/audio/voice/manifest.json) with Breeze TTS 2 (saved voice desert_tiamat), then trims, levels, checks and adds them.
//
//   node tools/scripts/tiamat-voice-gen.mjs --dry-run        list what would be voiced; touches nothing, needs no server
//   node tools/scripts/tiamat-voice-gen.mjs                  voice them (Breeze must be running on 127.0.0.1:8080; ask the owner first)
//   node tools/scripts/tiamat-voice-gen.mjs --only rage      only ids containing the text
//   node tools/scripts/tiamat-voice-gen.mjs --force          also redo lines that were already staged in the work folder
//
// Needs Node 22 (reads lines.ts directly) and ffmpeg/ffprobe. Work files go to tools/out/tiamat-voice/ (git-ignored).
// After a real run: delete `textOnly: true` for the voiced lines (the `textOnly(...)` wrapper in lines.ts), delete their rows from
// docs/notes/tiamat-pending-voice.md, and run `npx vitest run src/allies/tiamat`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { TIAMAT_LINES, tiamatSpoken } from '../../src/allies/tiamat/lines.ts';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const WORK = path.join(REPO, 'tools/out/tiamat-voice');
const VOICE_DIR = path.join(REPO, 'public/audio/voice');
const MANIFEST = path.join(VOICE_DIR, 'manifest.json');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const force = args.includes('--force');
const dry = args.includes('--dry-run');
const TARGET_LUFS = -16;
const LIMIT = 0.84; // -1.5 dBFS
const CONC = 4;
const TRIM = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04';

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const have = new Set(manifest.clips);
const todo = TIAMAT_LINES
  .filter(l => !have.has(l.id) && (!only || l.id.includes(only)))
  .map(l => ({ id: l.id, kind: l.kind, say: tiamatSpoken(l.text), cue: l.cue }));

if (dry) {
  const byKind = new Map();
  for (const l of todo) byKind.set(l.kind, (byKind.get(l.kind) ?? 0) + 1);
  for (const l of todo) console.log(`${l.id}\t${l.say}\t[${l.cue}]`);
  console.log(`\n${todo.length} lines would be voiced (${TIAMAT_LINES.length - todo.length} of ${TIAMAT_LINES.length} already have clips)`);
  for (const [k, n] of byKind) console.log(`  ${k}: ${n}`);
  process.exit(0);
}

for (const d of ['mp3', 'raw']) fs.mkdirSync(path.join(WORK, d), { recursive: true });

function run(cmd, a) { const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 24 }); return (r.stderr || '') + (r.stdout || ''); }
function sh(cmd, a) { return execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 24 }); }

function loudness(file) {
  const out = run('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const tail = out.slice(out.lastIndexOf('Summary'));
  const I = /I:\s+(-?[\d.]+) LUFS/.exec(tail);
  const P = /Peak:\s+(-?[\d.inf]+) dBFS/.exec(tail);
  return { I: I ? Number(I[1]) : -70, peak: P ? Number(P[1]) : -99 };
}
function duration(file) { return Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).trim()); }

/** Raw PCM in -> trimmed, levelled mp3 out (-16 LUFS, peak limit -1.5 dBFS, mono 24 kHz 64 kbps). */
function master(input, inArgs, out) {
  const tmp = out + '.trim.wav';
  run('ffmpeg', ['-v', 'error', '-y', ...inArgs, '-i', input, '-af', `${TRIM},areverse,${TRIM},areverse,apad=pad_dur=0.06`, '-ac', '1', '-ar', '24000', tmp]);
  const { I } = loudness(tmp);
  const gain = Math.max(-12, Math.min(18, TARGET_LUFS - I));
  run('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${LIMIT}:attack=2:release=40:level=disabled`, '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '64k', out]);
  fs.unlinkSync(tmp);
}

function check(line, file) {
  const d = duration(file);
  const { I, peak } = loudness(file);
  const words = line.say.split(/\s+/).filter(Boolean).length;
  const maxD = words * 0.62 + 1.6;
  const minD = Math.max(0.35, words * 0.16);
  const problems = [];
  if (d > maxD) problems.push(`long ${d.toFixed(2)}s > ${maxD.toFixed(2)}`);
  if (d < minD) problems.push(`short ${d.toFixed(2)}s < ${minD.toFixed(2)}`);
  if (I < -24) problems.push(`quiet ${I}`);
  if (peak > -0.9) problems.push(`peak ${peak}`);
  return { d, I, peak, problems };
}

async function tts(line, outPcm) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const fd = new FormData();
    fd.set('voice_id', 'desert_tiamat');
    fd.set('text', line.say);
    fd.set('instruction', line.cue);
    fd.set('cfg_scale', '2.4');
    const r = await fetch('http://127.0.0.1:8080/v1/audio/speech', { method: 'POST', body: fd });
    if (r.status === 409) { await new Promise(res => setTimeout(res, 300 + Math.random() * 500)); continue; }
    if (!r.ok) throw new Error(`${line.id}: HTTP ${r.status} ${await r.text()}`);
    fs.writeFileSync(outPcm, Buffer.from(await r.arrayBuffer()));
    return;
  }
  throw new Error(`${line.id}: busy`);
}

const report = [];
let next = 0;
async function worker() {
  while (next < todo.length) {
    const line = todo[next++];
    const staged = path.join(WORK, 'mp3', `${line.id}.mp3`);
    if (fs.existsSync(staged) && !force) { report.push({ id: line.id, ...check(line, staged), kept: true }); continue; }
    let res;
    for (let take = 1; take <= 3; take++) {
      const pcm = path.join(WORK, 'raw', `${line.id}.t${take}.pcm`);
      await tts(line, pcm);
      master(pcm, ['-f', 's16le', '-ar', '24000', '-ac', '1'], staged);
      res = { ...check(line, staged), take };
      if (res.problems.length === 0) break;
    }
    report.push({ id: line.id, ...res });
    process.stdout.write(`${report.length}/${todo.length} ${line.id} ${res.d.toFixed(2)}s ${res.I} LUFS ${res.peak} dB ${res.problems.join(',')}\n`);
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
fs.writeFileSync(path.join(WORK, 'report.json'), JSON.stringify(report, null, 1));

// Ship the clean ones: copy into public/audio/voice and add to the manifest (flagged ones stay staged for a listen).
const good = report.filter(r => r.problems.length === 0);
for (const r of good) fs.copyFileSync(path.join(WORK, 'mp3', `${r.id}.mp3`), path.join(VOICE_DIR, `${r.id}.mp3`));
manifest.clips = [...new Set([...manifest.clips, ...good.map(r => r.id)])].sort();
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
const bad = report.filter(r => r.problems.length);
console.log(`done ${report.length}, added ${good.length}, flagged ${bad.length}`);
for (const b of bad) console.log('FLAG', b.id, b.problems.join(','));
