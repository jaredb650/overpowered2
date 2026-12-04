// The Trommel's sound in the real game, on the Test Range: every round's dry shot where it lands on the audio clock, the wet
// last round, the spin set loaded from the owner's files, and the door gun still on its barrage loop.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/trommel-sounds.mjs --wait 500 --timeout 240 \
//     --out tools/out/trommel-sounds/probe.png
//
// TS_FPS=30,144 the frame rates to run at (each a rAF stand-in: every Nth display frame for 30, a timer for 144).
// TS_RATES=1,2   the fire rates (1: 25 a second; 2: forced 2x, 50 a second).
// TS_DOOR=0      skips the door gun.
export function before(page) {
  return page.addInitScript(() => {
    // A frame-rate stand-in the probe sets per run (0: the display's own). One ticker hands every queued callback the same
    // frame, as the browser does: under 60 from every Nth display frame, over 60 from a timer.
    window.__fps = 0;
    const raf = window.requestAnimationFrame.bind(window);
    let queue = [];
    let deadline = 0;
    let ticking = false;
    const flush = now => {
      const q = queue;
      queue = [];
      for (const cb of q) cb(now);
    };
    const tick = now => {
      const fps = window.__fps;
      if (fps > 60) {
        flush(performance.now());
        setTimeout(() => tick(performance.now()), 1000 / fps);
        return;
      }
      if (fps <= 0 || now >= deadline) {
        if (fps > 0) deadline = Math.max(deadline + 1000 / fps, now - 4);
        flush(now);
      }
      raf(tick);
    };
    window.requestAnimationFrame = cb => {
      queue.push(cb);
      if (!ticking) {
        ticking = true;
        raf(tick);
      }
      return queue.length;
    };
  });
}

const env = (k, d) => (process.env[k] ?? d).split(',').filter(Boolean);

export default async function trommelSounds(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  console.log('[ts] ready', await page.evaluate(() => window.__op2?.game?.state));
  // A real click: pointer lock and the audio context's user gesture.
  await page.mouse.click(400, 500);
  await h.sleep(800);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const audio = ctx.audio;
    const log = [];
    window.__heard = log;
    const ac = () => audio.context;
    const play = audio.play.bind(audio);
    audio.play = (id, o) => {
      const now = ac()?.currentTime ?? 0;
      log.push({ id, at: now + (o?.delay ?? 0), now, pitch: o?.pitch ?? 1, volume: o?.volume ?? 1, offset: o?.offset ?? 0, frame: ctx.time.frame });
      return play(id, o);
    };
    const loop = audio.startLoop.bind(audio);
    audio.startLoop = (id, o) => {
      log.push({ id, loop: true, at: ac()?.currentTime ?? 0, frame: ctx.time.frame });
      return loop(id, o);
    };
    window.frame = () => new Promise(r => requestAnimationFrame(r));
    window.real = async seconds => {
      const end = performance.now() + seconds * 1000;
      while (performance.now() < end) await window.frame();
    };
    // Forced fire rate: the perks rewrite `fireRate` every frame, so the probe pins it.
    window.pinRate = rate => {
      const m = ctx.weapons.modifiers;
      Object.defineProperty(m, 'fireRate', { configurable: true, get: () => rate, set: () => {} });
    };
  });
  const loaded = await page.evaluate(() => {
    const sounds = window.__op2.ctx.audio.sounds;
    const out = {};
    for (const id of ['trommel_shot', 'trommel_shot_last', 'minigun_spinup', 'minigun_spin_loop', 'minigun_spindown']) {
      const s = sounds.get(id);
      const b = s?.buffers?.[0];
      out[id] = b ? { samples: b.length, seconds: Number(b.duration.toFixed(4)), channels: b.numberOfChannels, rate: b.sampleRate } : null;
    }
    return { state: window.__op2.ctx.audio.context?.state, out };
  });
  const result = { loaded, runs: [] };
  console.log('[ts] loaded', JSON.stringify(loaded));

  for (const fps of env('TS_FPS', '30,144').map(Number)) {
    for (const rate of env('TS_RATES', '1,2').map(Number)) {
      const run = await page.evaluate(async ([fps, rate]) => {
        const { ctx } = window.__op2;
        window.__fps = fps;
        window.pinRate(rate);
        window.__lab.draw('buzzsaw');
        ctx.weapons.refillMagazines();
        ctx.weapons.ammo('buzzsaw').mag = 120;
        await window.real(1);
        const log = window.__heard;
        log.length = 0;
        const frames = [];
        let last = performance.now();
        let on = true;
        const meter = now => { if (!on) return; frames.push(now - last); last = now; requestAnimationFrame(meter); };
        requestAnimationFrame(meter);
        ctx.input.simulate('fire', true);
        // The spin-up (0.56 s to the first round, full rate by 0.7 s), then a 2 s burst.
        await window.real(2.7);
        ctx.input.simulate('fire', false);
        await window.real(1.6);
        on = false;
        const fired = 120 - ctx.weapons.ammo('buzzsaw').mag;
        const rounds = log.filter(e => e.id === 'trommel_shot');
        const t0 = rounds[0]?.at ?? 0;
        // Full rate from 0.2 s after the first round (the rate climbs over 0.14 s of spin).
        const steady = rounds.filter(e => e.at - t0 > 0.25);
        const gaps = steady.slice(1).map((e, i) => e.at - steady[i].at);
        const sorted = [...gaps].sort((a, b) => a - b);
        const q = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
        const mean = gaps.reduce((s, g) => s + g, 0) / Math.max(1, gaps.length);
        const perFrame = {};
        for (const e of rounds) perFrame[e.frame] = (perFrame[e.frame] ?? 0) + 1;
        const lastShot = log.filter(e => e.id === 'trommel_shot_last');
        const fs = [...frames].sort((a, b) => a - b);
        Object.defineProperty(ctx.weapons.modifiers, 'fireRate', { configurable: true, writable: true, value: 1 });
        window.__fps = 0;
        return {
          fps, rate,
          measuredFps: Number((1000 / fs[Math.floor(fs.length / 2)]).toFixed(1)),
          fired, dryRounds: rounds.length,
          expectedGap: Number((0.04 / rate).toFixed(5)),
          steadyGaps: gaps.length,
          gapMean: Number(mean.toFixed(5)), gapMin: Number(sorted[0]?.toFixed(5)), gapP05: Number(q(0.05)?.toFixed(5)),
          gapP95: Number(q(0.95)?.toFixed(5)), gapMax: Number(sorted.at(-1)?.toFixed(5)),
          maxRoundsInOneFrame: Math.max(...Object.values(perFrame)),
          maxDelayMs: Number((Math.max(...rounds.map(e => e.at - e.now)) * 1000).toFixed(1)),
          wetLast: lastShot.length, wetAfterLastDryMs: lastShot[0] && rounds.length ? Number(((lastShot[0].at - rounds.at(-1).at) * 1000).toFixed(1)) : null,
          pitches: [Number(Math.min(...rounds.map(e => e.pitch)).toFixed(3)), Number(Math.max(...rounds.map(e => e.pitch)).toFixed(3))],
          otherIds: [...new Set(log.filter(e => !e.id.startsWith('trommel_')).map(e => e.id + (e.loop ? ' (loop)' : '')))],
          spindownOffset: log.find(e => e.id === 'minigun_spindown')?.offset ?? null,
        };
      }, [fps, rate]);
      result.runs.push(run);
      console.log(JSON.stringify(run));
    }
  }

  if ((process.env.TS_DOOR ?? '1') !== '0') {
    await page.evaluate(() => { window.__heard.length = 0; window.__op2.ctx.progression.boardCallIn('doorGunner'); });
    await page.waitForFunction(() => window.__op2.ctx.progression.callInsManager.seats.seat?.stage === 'seated', null, { timeout: 40000 });
    await h.sleep(600);
    await page.evaluate(() => { window.__heard.length = 0; });
    await page.mouse.down();
    await h.sleep(2500);
    await page.mouse.up();
    await h.sleep(1500);
    result.door = await page.evaluate(() => {
      const log = window.__heard;
      const count = {};
      for (const e of log) { const k = e.id + (e.loop ? ' (loop)' : ''); count[k] = (count[k] ?? 0) + 1; }
      const sounds = window.__op2.ctx.audio.sounds;
      return { heard: count, spinFromFile: ['minigun_spinup', 'minigun_spin_loop', 'minigun_spindown'].every(id => !!sounds.get(id)?.buffers), spindownOffset: log.find(e => e.id === 'minigun_spindown')?.offset ?? null };
    });
    console.log(JSON.stringify(result.door));
  }
  await h.shot('end');
  return result;
}
