// node tools/scripts/gore6-cooperative-film.mjs result.mp4 <motion dir> [<door dir>]
// Sample the nearest rendered frame at each 30 Hz time. No slowing, tweening or overlays.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [output, ...sources] = process.argv.slice(2);
assert.ok(output?.endsWith('.mp4') && !existsSync(output) && sources.length > 0, 'Choose a new .mp4 and one or more capture folders');
const frameList = output.replace(/\.mp4$/, '.frames.json');
assert.ok(!existsSync(frameList), 'Choose a new frame list');
const sequence = [], hz = 30, cuts = [], frames = [];
for (const dir of sources) {
  const stamps = JSON.parse(readFileSync(join(dir, 'stamps.json'), 'utf8'));
  const scene = ['motion', 'door'].find(key => existsSync(join(dir, key + '.json')));
  assert.ok(scene && JSON.parse(readFileSync(join(dir, scene + '.json'), 'utf8')).pass, 'Encode a passing take');
  const first = sequence.length;
  let index = 0, repeated = 0, largestGap = 0;
  const start = stamps[0].t, duration = stamps.at(-1).t - start;
  for (let j = 1; j < stamps.length; j++) largestGap = Math.max(largestGap, stamps[j].t - stamps[j - 1].t);
  for (let frame = 0; frame <= Math.round(duration * hz / 1000); frame++) {
    const t = start + frame * 1000 / hz;
    while (index + 1 < stamps.length && t >= (stamps[index].t + stamps[index + 1].t) / 2) index++;
    const path = join(dir, 'frames', index + '.jpg');
    assert.ok(existsSync(path));
    if (path === sequence.at(-1)) repeated++;
    sequence.push(path);
    frames.push({ outputFrame: frames.length, scene, picture: index, gameFrame: stamps[index].frame, sourceMs: +(stamps[index].t - start).toFixed(3) });
  }
  cuts.push({ scene, startSeconds: first / hz, first, last: sequence.length - 1, pictures: stamps.length, seconds: duration / 1000, largestGapMs: largestGap, repeated });
  console.log(JSON.stringify(cuts.at(-1)));
}

const ffmpeg = spawn('ffmpeg', [
  '-nostdin', '-hide_banner', '-loglevel', 'error', '-n', '-f', 'image2pipe', '-framerate', String(hz),
  '-vcodec', 'mjpeg', '-i', 'pipe:0', '-an', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
  '-c:v', 'libx264', '-threads', '3', '-preset', 'medium', '-crf', '16', '-colorspace', 'bt709', '-color_trc', 'bt709',
  '-color_primaries', 'bt709', '-movflags', '+faststart', output,
], { stdio: ['pipe', 'ignore', 'inherit'] });
const closed = once(ffmpeg, 'close');
for (const path of sequence) {
  if (!ffmpeg.stdin.write(readFileSync(path))) await once(ffmpeg.stdin, 'drain');
}
ffmpeg.stdin.end();
assert.equal((await closed)[0], 0, 'ffmpeg failed');
writeFileSync(frameList, JSON.stringify({ hz, playbackSpeed: 1, seconds: sequence.length / hz, cuts, frames }, null, 2));
console.log(JSON.stringify({ frames: sequence.length, hz, seconds: sequence.length / hz }));
