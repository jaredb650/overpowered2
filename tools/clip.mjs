#!/usr/bin/env node
// A short video of the game WITH its sound, so a new sound can be judged from a clip instead of from the game. Records in real
// time (frames from Chromium's screencast, sound tapped off the page's audio output) and writes an mp4 (H.264 + AAC) with the
// two in step. Runs through tools/shot.mjs (same browser, GPU flags, machine-wide browser slot, private Vite when nothing
// answers on the port). For silent motion that must be exactly repeatable, tools/sheet.mjs --video is still the tool.
//
//   node tools/clip.mjs --port <yours> --url "/?map=range" --script tools/scripts/clip-range.mjs --seconds 3 \
//     --out tools/out/<you>/smg.mp4                       (CLIP_DO=fire or reload; see that script)
//   node tools/clip.mjs --port <yours> --url "/?map=range" --eval "window.__op2.ctx.input.simulate('reload', true)" ...
//
// Order: page ready (--until), --wait, the --script's default export (setup, not recorded), a click in the middle of the page
// (the game unlocks its sound on a gesture; --no-click skips it), recording starts, --lead ms later the trigger runs (the
// script's `during(page, h)` export, then --eval), and recording stops --seconds after it started.
//
// How it stays in step: the sound is recorded by an AudioWorklet fed from the same nodes that feed the speakers
// (tools/scripts/lib/audio-tap.mjs; no game code involved, nothing the player hears changes), and each sample is placed at the
// moment the context says it reaches the speakers (getOutputTimestamp). Each screencast frame carries the time it was drawn.
// Both are wall-clock times, so the sound is laid under the frames by time, then shifted by --offset. Measured on the SMG
// (2026-12-04, Linux, RTX 4090): see docs/notes/devtools.md, "Video with sound".
//
// Options:
//   --url <path|url>     page (default "/")
//   --port <n>           dev server port: ALWAYS pass your own (default 5173 is the owner's)
//   --out <file.mp4>     the video (default tools/out/clip.mp4)
//   --seconds <s>        length of the recording (default 3)
//   --lead <ms>          recording before the trigger (default 300)
//   --fps <n>            frame rate of the video (default 60); each video frame shows the captured frame drawn nearest its
//                        time, so a page drawing slower than this repeats frames
//   --scale <x>          frame size as a share of the viewport in CSS pixels (default 1: 1440x900 for --w 1440 --h 900, at
//                        any --dpr). 2 with --dpr 2 keeps every device pixel (larger, slower)
//   --quality <n>        JPEG quality of the captured frames, 1-100 (default 90)
//   --offset <ms>        moves the sound later (+) or earlier (-) against the picture (default 0)
//   --w/--h/--dpr        viewport, as shot.mjs (default 1280x720 at 1)
//   --wait <ms>          real time after the page is ready, before the setup (default 1000)
//   --until <js>         expression that is true when the page is ready (default "!!window.__op2")
//   --script <file>      shot.mjs-style script: default export = setup, `during` export = trigger, `before` honoured
//   --eval <js>          JS run in the page as the trigger, after the script's `during`
//   --no-click           no click before recording
//   --commander          keep the Commander / Council / Intercept / Overtime voice box (muted by default so it never talks
//                        over test clips or ducks other sounds)
//   --keep               keep the captured frames, their times and the sound alone as sound.wav (in <out>-frames/)
//   --timeout <s>        as shot.mjs (default 240)
// Prints one JSON object: { video, seconds, frames, fps, drawnFps, longestGapMs, audio: { peakDb, meanDb }, errors, ... };
// a clip with no sound, or a silent one, is still written and says so under errors.
// Exit code 1 when no video was made.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixdown, wav } from './scripts/lib/audio-tap.mjs';

const argv = process.argv.slice(2);
const opt = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const next = argv[i + 1];
  if (next === undefined || next.startsWith('--')) opt[a.slice(2)] = true;
  else { opt[a.slice(2)] = next; i++; }
}

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(String(opt.out ?? 'tools/out/clip.mp4'));
const dir = join(dirname(out), `${basename(out, extname(out))}-frames`);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const fps = Number(opt.fps ?? 60);
const offset = Number(opt.offset ?? 0);
const config = {
  dir,
  seconds: Number(opt.seconds ?? 3),
  lead: Number(opt.lead ?? 300),
  scale: Number(opt.scale ?? 1),
  quality: Number(opt.quality ?? 90),
  wait: Number(opt.wait ?? 1000),
  until: String(opt.until ?? '!!window.__op2'),
  script: opt.script ? resolve(String(opt.script)) : null,
  eval: opt.eval ? String(opt.eval) : null,
  click: !opt['no-click'],
  commander: Boolean(opt.commander),
};

const ffmpegHere = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (ffmpegHere.error?.code === 'ENOENT') {
  console.error('[clip] ffmpeg is not installed (Linux: apt install ffmpeg; Mac: brew install ffmpeg).');
  process.exit(1);
}

const args = [join(here, 'shot.mjs'), '--url', String(opt.url ?? '/'), '--script', join(here, 'scripts/lib/clip-capture.mjs'),
  '--wait', '0', '--timeout', String(opt.timeout ?? 240)];
for (const k of ['port', 'w', 'h', 'dpr']) if (opt[k] !== undefined) args.push(`--${k}`, String(opt[k]));

const child = spawn(process.execPath, args, { env: { ...process.env, OP2_CLIP: JSON.stringify(config) }, stdio: ['ignore', 'pipe', 'inherit'] });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { child.kill(sig); });
let text = '';
child.stdout.on('data', d => { text += d; });
const code = await new Promise(done => child.on('close', done));

let report = null;
try { report = JSON.parse(text); } catch { /* shot.mjs died before its report */ }
const result = report?.scriptResult ?? null;
const summary = { video: null, wav: null, seconds: 0, frames: 0, fps, offsetMs: offset, audio: null, capture: result, errors: report?.errors ?? [`shot.mjs exited with code ${code} and no report`] };

const framesFile = join(dir, 'frames.json');
const audioFile = join(dir, 'audio.json');
if (result && existsSync(framesFile) && existsSync(audioFile)) {
  const frames = JSON.parse(readFileSync(framesFile, 'utf8'));
  const rec = JSON.parse(readFileSync(audioFile, 'utf8'));
  if (frames.length < 2) summary.errors.push('[clip] fewer than 2 frames came from the screencast');
  else {
    // The picture's timeline: video frame k (at k / fps from the first captured frame) shows the captured frame drawn
    // nearest that time. Snapping here, not with ffmpeg's fps filter, matters: screencast times jitter by a fraction of a
    // millisecond around the 60 Hz grid, and the filter then drops one frame and doubles the next, all through the clip.
    const t0 = frames[0].t;
    const step = 1000 / fps;
    const count = Math.max(2, Math.round((frames.at(-1).t - t0) / step) + 1);
    const end = t0 + count * step;
    for (let k = 0, j = 0; k < count; k++) {
      const at = t0 + k * step;
      while (j + 1 < frames.length && Math.abs(frames[j + 1].t - at) <= Math.abs(frames[j].t - at)) j++;
      linkSync(join(dir, frames[j].name), join(dir, `v-${String(k).padStart(5, '0')}.jpg`));
    }

    const sound = rec.tracks.length ? mixdown(rec, t0, end - t0, offset) : null;
    const wavPath = join(dir, 'sound.wav');
    if (sound) writeFileSync(wavPath, wav(sound));
    else summary.errors.push('[clip] the page played no sound into any AudioContext (none was made, or none was connected to the speakers)');

    mkdirSync(dirname(out), { recursive: true });
    const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, 'v-%05d.jpg'),
      ...(sound ? ['-i', wavPath] : []),
      '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18',
      ...(sound ? ['-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart', out], { encoding: 'utf8' });
    if (made.status !== 0) summary.errors.push(`[clip] ffmpeg failed: ${(made.stderr || made.error?.message || '').trim()}`);
    else {
      summary.video = out;
      summary.wav = sound && opt.keep ? wavPath : null;
      summary.seconds = +((end - t0) / 1000).toFixed(3);
      summary.frames = count;
      summary.drawnFrames = frames.length;
      const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t);
      summary.drawnFps = +((frames.length - 1) / ((frames.at(-1).t - t0) / 1000)).toFixed(1);
      summary.longestGapMs = +Math.max(...gaps).toFixed(1);
      if (sound) {
        // Loudness of the clip's sound, so a silent recording is caught here rather than by the owner.
        const vd = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wavPath, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
        const num = re => Number(re.exec(vd.stderr ?? '')?.[1] ?? NaN);
        summary.audio = { peakDb: num(/max_volume: (-?[\d.]+) dB/), meanDb: num(/mean_volume: (-?[\d.]+) dB/), sampleRate: sound.sampleRate, tracks: rec.tracks.length };
        if (!(summary.audio.peakDb > -60)) summary.errors.push(`[clip] the sound is silent (peak ${summary.audio.peakDb} dB)`);
      }
    }
  }
}
if (!opt.keep) rmSync(dir, { recursive: true, force: true });
else summary.framesDir = dir;
process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
process.exit(summary.video ? 0 : 1);
