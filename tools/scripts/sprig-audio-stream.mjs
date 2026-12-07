// The SPRIG's full auto as heard, through the real mixer (docs/proposals/sprig.md, section 2.6): a stream of rounds played the
// way Weapons.ts plays a held trigger (one `engine.play` a round at the row's interval, with its volume and pitch jitter), against
// the Tacker held down. For each: the loudest 400 ms and 46 ms heard out of the limiter, the peak into and out of the limiter,
// the most and the mean gain the limiter took off while the stream ran (pumping), and how much the 46 ms level swings in the
// stream's steady part (a combing or pumping stream swings more).
//   node tools/shot.mjs --port 5321 --url "/?sandbox=audio&mode=idle" --script tools/scripts/sprig-audio-stream.mjs --wait 500 \
//     --timeout 240 --out tools/out/sprig/audio-stream.png
const GAIN = Number(process.env.SA_GAIN ?? 1);
const STREAMS = [
  { name: 'tacker held (30 at 0.048)', id: 'tacker_shot', n: 30, every: 0.048, vol: 1, jitter: 0 },
  { name: 'sprig semi (17 at 0.1)', id: 'sprig_shot', n: 17, every: 0.1, vol: 1, jitter: 0.03, pitch: 1 },
    { name: 'sprig sear, auto cut (33 at 0.05)', id: 'sprig_shot_auto', n: 33, every: 0.05, vol: 0.8, jitter: 0.06 },
    { name: 'sprig sear akimbo, auto cut (66 at 0.025)', id: 'sprig_shot_auto', n: 66, every: 0.025, vol: 0.8, jitter: 0.06 },
  { name: 'tacker can held (30 at 0.048)', id: 'tacker_suppressed_shot', n: 30, every: 0.048, vol: 1, jitter: 0 },
  { name: 'sprig sear can (33 at 0.05)', id: 'sprig_suppressed_shot', n: 33, every: 0.05, vol: 0.8, jitter: 0.06 },
  { name: 'ultramag one shot', id: 'ultramag_shot', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'sprig one shot', id: 'sprig_shot', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'rivet one shot', id: 'pistol_shot', n: 1, every: 0.1, vol: 1, jitter: 0, pitch: 1.0 },
  { name: 'rivet can one shot', id: 'rivet_suppressed_shot', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'sprig can one shot', id: 'sprig_suppressed_shot', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'sprig mag out', id: 'sprig_mag_out', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'ultramag mag out', id: 'ultramag_mag_out', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'sprig rack', id: 'sprig_slide_rack', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'ultramag slide drop', id: 'ultramag_slide_drop', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'sprig mag in', id: 'sprig_mag_in', n: 1, every: 0.1, vol: 1, jitter: 0 },
  { name: 'ultramag mag in', id: 'ultramag_mag_in', n: 1, every: 0.1, vol: 1, jitter: 0 },
];

export default async function stream(page, h) {
  void GAIN;
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!window.__audio)) break;
    await h.sleep(250);
  }
  await h.sleep(2500);
  const out = {};
  for (const s of STREAMS) {
    out[s.name] = await page.evaluate(async s => {
      const { engine } = window.__audio;
      const mixer = engine.mixerForTests;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      await wait(900);
      mixer.peakPre = 0;
      mixer.peakPost = 0;
      if (!window.__heardTap) {
        const a = mixer.ac.createAnalyser();
        a.fftSize = 2048;
        mixer.clipper.connect(a);
        window.__heardTap = { a, buf: new Float32Array(2048) };
      }
      const tap = window.__heardTap;
      const polls = [];
      let reduction = 0, redSum = 0, redN = 0;
      const t0 = performance.now();
      let fired = 0;
      const dur = s.n * s.every * 1000;
      while (performance.now() - t0 < dur + 600) {
        const t = performance.now() - t0;
        while (fired < s.n && fired * s.every * 1000 <= t) {
          engine.play(s.id, { volume: s.vol * (s.id.startsWith('sprig') ? s.GAIN : 1), pitchJitter: s.jitter, pitch: s.pitch ?? 1 });
          fired++;
        }
        const r = mixer.filters.gainReduction;
        reduction = Math.min(reduction, r);
        if (t < dur) { redSum += r; redN++; }
        tap.a.getFloatTimeDomainData(tap.buf);
        let sum = 0;
        for (let i = 0; i < tap.buf.length; i++) sum += tap.buf[i] * tap.buf[i];
        polls.push([t, sum / tap.buf.length]);
        await wait(4);
      }
      const db = v => +(20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
      let ms400 = 0, rms = 0;
      for (let i = 0; i < polls.length; i++) {
        rms = Math.max(rms, polls[i][1]);
        let sum = 0, n = 0;
        for (let k = i; k < polls.length && polls[k][0] - polls[i][0] <= 400; k++) { sum += polls[k][1]; n++; }
        if (n && polls[i][0] + 400 <= dur + 600) ms400 = Math.max(ms400, sum / n);
      }
      // The steady part: from a quarter of the stream to its end, the spread of the 46 ms level in dB.
      const steady = polls.filter(p => p[0] > dur * 0.25 && p[0] < dur).map(p => 10 * Math.log10(Math.max(p[1], 1e-12)));
      const mean = steady.reduce((a, b) => a + b, 0) / Math.max(1, steady.length);
      const sd = Math.sqrt(steady.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, steady.length));
      return {
        heard400msDb: db(Math.sqrt(ms400)), heard46msDb: db(Math.sqrt(rms)), intoLimiterDb: db(mixer.peakPre),
        outOfLimiterDb: db(mixer.peakPost), limiterMaxDb: +reduction.toFixed(1), limiterMeanDb: +(redN ? redSum / redN : 0).toFixed(2),
        steadySwingDb: s.n > 4 ? +sd.toFixed(2) : null,
      };
    }, { ...s, GAIN });
  }
  for (const [k, v] of Object.entries(out)) console.log('STREAM', JSON.stringify({ stream: k, ...v }));
}
