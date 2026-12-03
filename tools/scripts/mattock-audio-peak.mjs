// Every shotgun's shot (and the Hyper Mag's) played alone through the real mixer, as the player hears their own gun: the peak
// into the limiter, the peak out of it (before the clipper) and the most gain the limiter took off, so a louder Mattock can be
// checked against the mix bus. docs/proposals/mattock.md, section 5.
//   node tools/shot.mjs --port 5281 --url "/?sandbox=audio&mode=idle" --script tools/scripts/mattock-audio-peak.mjs --wait 500 \
//     --timeout 200 --out tools/out/mattock/audio-peak.png
const IDS = (process.env.AP_IDS ?? 'pump_shotgun_shot,auto_shotgun_shot,dbshotgun_shot,billhook_shot,pump_shotgun_suppressed_shot,ultramag_hyper_shot,mattock_shot').split(',');
// An id may be a stack of layers, `a@vol@pitch+b@vol@pitch`, as a row's `sounds` play (the Mattock's brake).
// AP_VOL=1.5 plays each that much louder, to see what more level buys through the limiter.
const VOL = Number(process.env.AP_VOL ?? 1);

export default async function audioPeak(page, h) {
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!window.__audio)) break;
    await h.sleep(250);
  }
  await h.sleep(2500);
  const out = {};
  for (const id of IDS) {
    out[id] = await page.evaluate(async ([sound, vol]) => {
      const { engine } = window.__audio;
      const mixer = engine.mixerForTests;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      await wait(600);
      mixer.peakPre = 0;
      mixer.peakPost = 0;
      // What is heard: the loudest 46 ms RMS out of the limiter and clipper (a tap on the clipper, as the meters do).
      if (!window.__heardTap) {
        const a = mixer.ac.createAnalyser();
        a.fftSize = 2048;
        mixer.clipper.connect(a);
        window.__heardTap = { a, buf: new Float32Array(2048) };
      }
      const tap = window.__heardTap;
      let reduction = 0;
      let rms = 0;
      // And over 400 ms (short-term loudness, what the ear integrates): mean square of the polls in any 400 ms span.
      const polls = [];
      // A stack is several layers at once, `id@volume@pitch` joined by '+' (the brake's report: the shot and its crack).
      for (const layer of sound.split('+')) {
        const [lid, lv, lp] = layer.split('@');
        engine.play(lid, { volume: vol * Number(lv ?? 1), pitch: Number(lp ?? 1) });
      }
      const end = performance.now() + 1500;
      while (performance.now() < end) {
        reduction = Math.min(reduction, mixer.filters.gainReduction);
        tap.a.getFloatTimeDomainData(tap.buf);
        let sum = 0;
        for (let i = 0; i < tap.buf.length; i++) sum += tap.buf[i] * tap.buf[i];
        rms = Math.max(rms, Math.sqrt(sum / tap.buf.length));
        polls.push([performance.now(), sum / tap.buf.length]);
        await wait(8);
      }
      let ms400 = 0;
      for (let i = 0; i < polls.length; i++) {
        let sum = 0, n = 0;
        for (let k = i; k < polls.length && polls[k][0] - polls[i][0] <= 400; k++) { sum += polls[k][1]; n++; }
        if (n) ms400 = Math.max(ms400, sum / n);
      }
      const db = v => +(20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
      return { heard400msDb: db(Math.sqrt(ms400)), heardRmsDb: db(rms), intoLimiterDb: db(mixer.peakPre), outOfLimiterDb: db(mixer.peakPost), limiterTookDb: +reduction.toFixed(1) };
    }, [id, VOL]);
  }
  return out;
}
