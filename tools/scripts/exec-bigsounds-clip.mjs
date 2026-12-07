// A trigger for tools/clip.mjs on the executions test page, to hear and measure a scene's killing-blow sound: every sound file
// loaded first, music off, kill drops off, then the scene the URL names, with a log of every sound it asks for (wall-clock
// time, so it lines up with the clip's own frames and sound). EXEC_BIG=none plays no killing-blow sound at all, EXEC_BIG=solo only it; EXEC_BIG=0 plays the scene as it was before the big kill sounds
// (`katana_split_full` heard as the old `katana_slice_half`, or nothing on the quiet draw; `katana_twist_full` as the old
// `katana_exec_stab_twist`), for an A/B take. EXEC_HOLD is how long `during` waits for the scene, in seconds (default 2.6).
//
//   EXEC_BIG=1 node tools/clip.mjs --port <yours> --url "/?sandbox=executions&exec=katanaRise&state=stand&weapon=sword&cam=fp" \
//     --until "window.__exec&&window.__exec.ready" --script tools/scripts/exec-bigsounds-clip.mjs --seconds 3.2 --keep \
//     --w 1440 --h 900 --dpr 2 --out tools/out/<you>/rise.mp4
/** '1' the scene as built, '0' the old sound in its place, 'none' no killing-blow sound at all (the rest of the mix alone). */
const BIG = process.env.EXEC_BIG ?? '1';
/** EXEC_NOBED=1 silences the map's ambience bed (`amb_*`), to measure the scene's own sounds alone. */
const NOBED = process.env.EXEC_NOBED === '1';
const HOLD = Number(process.env.EXEC_HOLD ?? 2.6);

export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    const ms = await page.evaluate(() => window.__exec?.ctx.audio.bank?.stats.loadMs ?? 0).catch(() => 0);
    if (ms > 0) break;
    await h.sleep(250);
  }
  try {
    await page.evaluate(async () => {
      const data = await import('/src/progression/data.ts');
      for (const table of Object.values(data)) if (table && typeof table === 'object' && 'dropChance' in table) table.dropChance = 0;
    });
  } catch { /* a production build */ }
  return page.evaluate(([big, nobed]) => {
    const A = window.__exec.ctx.audio;
    A.setVolumes?.(0.8, 1, 0);
    const exec = new URLSearchParams(location.search).get('exec');
    const KILLS = ['katana_split_full', 'katana_twist_full', 'katana_behead_full'];
    const OLD = { katana_split_full: exec === 'katanaDraw' ? null : 'katana_slice_half', katana_twist_full: 'katana_exec_stab_twist', katana_behead_full: 'katana_slice_half' };
    if (nobed) {
      const startLoop = A.startLoop.bind(A);
      A.startLoop = (id, o) => startLoop(id.startsWith('amb_') ? '__none__' : id, o);
      for (const v of A.pool2d.all) if (v.soundId?.startsWith('amb_')) v.cut();
    }
    const log = (window.__bigLog = []);
    const play = A.play.bind(A);
    A.play = (id, o) => {
      let use = id;
      if (big === '0' && id in OLD) use = OLD[id];
      if (big === 'none' && KILLS.includes(id)) use = null;
      if (big === 'solo' && !KILLS.includes(id)) use = null;
      log.push({ id, use, wall: performance.timeOrigin + performance.now() });
      if (use) play(use, o);
    };
    return { big, nobed, exec };
  }, [BIG, NOBED]);
}

export async function during(page, h) {
  const playWall = await page.evaluate(() => {
    window.__exec.play();
    return performance.timeOrigin + performance.now();
  });
  await h.sleep(HOLD * 1000);
  const log = await page.evaluate(() => window.__bigLog);
  return { big: BIG, playWall, log };
}
