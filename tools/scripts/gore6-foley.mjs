// Measure the heavy fall in a fresh range page. Use FOLEY_BANK=loaded to wait for all samples.
// The bilateral probe owns time, the two hits, and the ordered shared RNG trace.
import bilateral, { before } from './gore6-bilateral.mjs';
import * as steady from './lib/steady.mjs';
export { before };

export default async function foley(page, helpers) {
  Object.assign(process.env, {
    BILATERAL_TAKE: 'stagger', BILATERAL_HZ: '60', BILATERAL_SEED: '33',
    BILATERAL_AUDIT: '1', BILATERAL_ANGLE: '0.42', BILATERAL_CLOSE: '0',
  });
  await steady.ready(page, { until: 'window.__op2?.ctx.audio?.reactions?.ragdoll' });
  if (process.env.FOLEY_BANK === 'loaded') {
    await steady.ready(page, { until: 'window.__op2.game.state === "playing"' });
    // The frozen clock never reaches most idle deadlines. Give the real bank idle
    // time to decode all its takes and render its synths before starting this pair.
    for (let i = 0; i < 5000; i++) {
      if (await page.evaluate(() => {
        const { audio } = window.__op2.ctx;
        if (!audio.loaded) audio.bank.pump({ timeRemaining: () => 16 });
        return audio.loaded;
      })) break;
      await page.waitForTimeout(5);
    }
    if (!await page.evaluate(() => window.__op2.ctx.audio.loaded)) throw Error('Sound bank still loading');
  }
  await page.evaluate(() => {
    const { game, ctx } = window.__op2;
    const { audio, render, time } = ctx;
    const rag = audio.reactions.ragdoll;
    const frames = [], requests = [];
    const frame = game.frame.bind(game);
    game.frame = (...args) => {
      const result = frame(...args);
      frames.push({
        frame: time.frame, ready: audio.loaded, camera: render.camera.position.toArray(), fov: render.camera.fov,
      });
      return result;
    };
    let current;
    for (const name of ['play', 'startScrape']) {
      const send = rag[name].bind(rag);
      rag[name] = (...args) => {
        const [id, position, volume = 1, pitch = 1, delay = 0, duration, contact] = args;
        current = { frame: time.frame, id, position: position.toArray(), volume, pitch, delay, duration,
          contact: contact && { ...contact }, ready: audio.loaded };
        requests.push(current);
        try { return send(...args); }
        finally { current = undefined; }
      };
    }
    const start = audio.startVoice.bind(audio);
    audio.startVoice = (sound, opts, ...args) => {
      const voice = start(sound, opts, ...args);
      if (current) Object.assign(current, {
        pack: sound.def.id, takes: sound.buffers?.length ?? 0, take: sound.lastPick, local: !!opts.localVariation,
        jitter: opts.pitchJitter ?? sound.def.pitchJitter, started: !!voice, rate: voice?.pitch,
      });
      return voice;
    };
    window.foleyReport = ticks => {
      const sample = frames.slice(-ticks);
      const first = sample[0].frame;
      return {
        audio: audio.stats(), frames: sample,
        requests: requests.filter(r => r.frame >= first).map(r => ({ ...r, n: r.frame - first })),
      };
    };
  });
  const result = await bilateral(page, helpers);
  return { ...result, ...await page.evaluate(ticks => window.foleyReport(ticks), result.trace.length) };
}
