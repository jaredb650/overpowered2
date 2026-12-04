// The rotary guns' spin loop as Chromium decodes it (at SEAM_RATE, default 48000, the game's context rate): its length against the file's own, and its seam when looped.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=audio&mode=idle" --script tools/scripts/trommel-loop-seam.mjs --wait 500
export default async function seam(page) {
  return page.evaluate(async RATE => {
    const out = {};
    for (const name of ['minigun_spin_loop', 'minigun_spinup', 'minigun_spindown', 'trommel_shot', 'trommel_shot_last']) {
      const bytes = await (await fetch(`audio/sfx/guns/${name}.mp3`)).arrayBuffer();
      const ac = new OfflineAudioContext(1, RATE, RATE);
      const b = await ac.decodeAudioData(bytes);
      const x = b.getChannelData(0);
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      const row = { samples: b.length, seconds: Number(b.duration.toFixed(4)), rate: b.sampleRate, peakDb: Number((20 * Math.log10(peak)).toFixed(2)) };
      if (name === 'minigun_spin_loop') {
        // The step across the seam against a typical step, as analyze.ts `seam` reads it.
        const steps = [];
        for (let i = 1; i < x.length; i++) steps.push(Math.abs(x[i] - x[i - 1]));
        steps.sort((a, c) => a - c);
        const typical = steps[Math.floor(steps.length / 2)];
        row.seamJump = Number((Math.abs(x[x.length - 1] - x[0]) / typical).toFixed(2));
        row.p99Jump = Number((steps[Math.floor(steps.length * 0.99)] / typical).toFixed(2));
        // Looped three times through a real source node, and the 2 ms level across each seam against the whole.
        const n = b.length * 3;
        const off = new OfflineAudioContext(1, n, RATE);
        const src = off.createBufferSource();
        src.buffer = b;
        src.loop = true;
        src.connect(off.destination);
        src.start();
        const y = (await off.startRendering()).getChannelData(0);
        const w = 88;
        const rms = (from) => { let s = 0; for (let i = from; i < from + w; i++) s += y[i] * y[i]; return Math.sqrt(s / w); };
        const all = [];
        for (let i = 0; i + w < n; i += w) all.push(rms(i));
        all.sort((a, c) => a - c);
        const seams = [1, 2].map(k => k * b.length);
        row.loopedSamples = y.length;
        row.seamWindowRms = seams.map(s => Number(Math.min(rms(s - w), rms(s), rms(s - w / 2)).toFixed(4)));
        row.windowRmsP05 = Number(all[Math.floor(all.length * 0.05)].toFixed(4));
        row.windowRmsMedian = Number(all[Math.floor(all.length / 2)].toFixed(4));
        // The looped render matches the buffer, sample for sample, across each seam.
        let worst = 0;
        for (const s of seams) for (let i = -50; i < 50; i++) worst = Math.max(worst, Math.abs(y[s + i] - x[(s + i) % b.length]));
        row.loopedMatchesBuffer = worst;
      }
      out[name] = row;
    }
    return out;
  }, Number(process.env.SEAM_RATE ?? 48000));
}
