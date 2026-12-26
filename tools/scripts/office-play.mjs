// The Office in a real run: HUD, gun and four men ahead of the player. Ten places, by night or by day.
//
//   for t in night day; do node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1&time=$t" \
//     --dpr 2 --w 1440 --h 900 --wait 0 --timeout 280 --script tools/scripts/office-play.mjs --out tools/out/<you>/x.png & done; wait
//
// Writes <place>.png beside --out. OP2_PLACES=alley-night shoots only those. OP2_STALL=<seconds> stands in each place instead,
// with nothing captured, and reports the frame times and the game's own verdict (the "Frame stalls" notice).
import { join } from 'node:path';

// place, player x y z, looking at x y z, how far ahead the men stand
const PLACES = {
  night: [
    ['alley-night', 34, 0, 9, 34, 2.2, -11, 6], ['break-night', -25, 0, 15, -19, 1.4, 6, 6], ['garage-night', 43, 0, 16, 59, 1.5, 0, 7],
    ['lobby-night', 5, 0, 16.5, 5, 1.6, 5, 6], ['meeting-night', -5.4, 4.4, 6.6, -9.7, 5.7, 2.9, 4], ['server-night', -16, 0, -7.2, -23, 1.4, -8.6, 5],
  ],
  day: [
    ['alley-day', 34, 0, 12, 33.6, 2.6, -10, 7], ['garage-day', 46, 0, 18, 59, 1.6, 8, 9],
    ['open-office-day', 25, 4.4, 15, 11, 5.8, 6, 8], ['plaza-day', 17, 0, 38, 3, 2.6, 22, 7],
  ],
};

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
}

export default async function play(page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  const day = new URL(page.url()).searchParams.get('time') === 'day';
  const only = process.env.OP2_PLACES?.split(','), stall = Number(process.env.OP2_STALL ?? 0), out = {};
  await page.evaluate(() => { const { ctx } = window.__op2; ctx.player.modifiers.invulnerable = true; ctx.waves.update = () => {}; });
  for (const [name, x, y, z, tx, ty, tz, far] of PLACES[day ? 'day' : 'night']) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(([x, y, z, tx, ty, tz, far]) => {
      const { ctx } = window.__op2, p = ctx.player, v = p.position.clone();
      for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
      p.teleport(v.set(x, y + 0.1, z), Math.atan2(x - tx, z - tz));
      p.pitch = Math.atan2(ty - y - 1.6, Math.hypot(tx - x, tz - z));
      const d = Math.hypot(tx - x, tz - z), dx = (tx - x) / d, dz = (tz - z) / d;
      ['trooper', 'riot', 'gunner', 'trooper'].forEach((id, i) => {
        const at = v.clone().set(x + dx * (far + i % 2 * 2) - dz * (i - 1.5) * 1.3, y, z + dz * (far + i % 2 * 2) + dx * (i - 1.5) * 1.3);
        ctx.world.nav.nearest(at, 3, at);
        ctx.enemies.spawn(id, at);
      });
    }, [x, y, z, tx, ty, tz, far]);
    if (stall) {
      out[name] = await page.evaluate(async seconds => {
        const dts = [];
        await new Promise(done => {
          let last = performance.now(); const end = last + seconds * 1000;
          const step = now => { dts.push(now - last); last = now; now < end ? requestAnimationFrame(step) : done(); };
          requestAnimationFrame(step);
        });
        const s = dts.slice(5).sort((a, b) => a - b), at = q => Math.round(s[Math.floor(s.length * q)] * 10) / 10;
        return { frames: s.length, median: at(0.5), p99: at(0.99), worst: at(0.9999), over50: s.filter(d => d > 50).length, notice: /Frame stalls|Low frame rate/.exec(document.body.innerText)?.[0] ?? '' };
      }, stall);
      continue;
    }
    await sleep(900);
    await page.screenshot({ path: join(outDir, `${name}.png`) });
    out[name] = true;
  }
  return out;
}
