// The part of tools/clip.mjs that runs inside tools/shot.mjs (same browser, GPU flags and machine-wide browser slot): records
// the page's frames (Chromium's screencast, real time, each frame with the time it was drawn) and its sound (audio-tap.mjs),
// then hands both to clip.mjs, which writes the video. Not for direct use: run tools/clip.mjs. Settings arrive as JSON in
// OP2_CLIP.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as tap from './audio-tap.mjs';

const cfg = JSON.parse(process.env.OP2_CLIP ?? '{}');
const user = cfg.script ? await import(pathToFileURL(cfg.script).href) : null;

export async function before(page, h) {
  await tap.install(page);
  if (!cfg.commander) await tap.muteCommanderVoice(page);
  await user?.before?.(page, h);
}

export default async function (page, h) {
  // Ready, then the script's setup (not recorded), then a wake-up for the sound: browsers keep a context suspended until a
  // gesture, and the game unlocks its sound on the first pointerdown or keydown.
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && !(await page.evaluate(cfg.until).catch(() => false))) await h.sleep(200);
  await h.sleep(cfg.wait);
  const setup = user?.default ? await user.default(page, h) : undefined;
  if (cfg.click) {
    await page.mouse.click(Math.round(page.viewportSize().width / 2), Math.round(page.viewportSize().height / 2));
    await h.sleep(200);
  }

  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const name = `f-${String(n++).padStart(5, '0')}.jpg`;
    writeFileSync(join(cfg.dir, name), Buffer.from(data, 'base64'));
    frames.push({ name, t: metadata.timestamp * 1000 });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const contexts = await tap.start(page);
  const view = page.viewportSize();
  await cdp.send('Page.startScreencast', {
    format: 'jpeg', quality: cfg.quality, everyNthFrame: 1,
    maxWidth: Math.round(view.width * cfg.scale), maxHeight: Math.round(view.height * cfg.scale),
  });
  const startWall = await page.evaluate(() => performance.timeOrigin + performance.now());

  // The trigger, cfg.lead ms in, while recording.
  await h.sleep(cfg.lead);
  const triggerWall = await page.evaluate(() => performance.timeOrigin + performance.now());
  const during = user?.during ? await user.during(page, h) : undefined;
  const evalResult = cfg.eval ? await page.evaluate(cfg.eval) : undefined;
  // Date.now() and performance.timeOrigin + now() are both wall clock: the difference is the time used so far.
  const left = cfg.seconds * 1000 - (Date.now() - startWall);
  if (left > 0) await h.sleep(left);

  await cdp.send('Page.stopScreencast').catch(() => {});
  const stopWall = await page.evaluate(() => performance.timeOrigin + performance.now());
  const audio = await tap.stop(page);
  await cdp.detach().catch(() => {});
  writeFileSync(join(cfg.dir, 'audio.json'), JSON.stringify(audio));
  writeFileSync(join(cfg.dir, 'frames.json'), JSON.stringify(frames));
  return {
    frames: frames.length, contexts, startWall, triggerWall, stopWall,
    audioTracks: audio.tracks.map(t => ({ sampleRate: t.sampleRate, seconds: +(t.frames / t.sampleRate).toFixed(3), peak: +t.peak.toFixed(4), stamps: t.stamps.length, outputLatency: t.outputLatency, baseLatency: t.baseLatency })),
    setup, during, evalResult,
  };
}
