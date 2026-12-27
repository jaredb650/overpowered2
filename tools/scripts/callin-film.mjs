// Calls in a strike on a chosen spot and leaves the player watching it, for tools/sheet.mjs and tools/shot.mjs: the Orbital Lance
// drawing in and going off, the nuke going through a roof.
//
//   CALLIN=orbital FILM_MEN=10 node tools/sheet.mjs --port <yours> --url "/?map=range&autostart=1&dev=1" --frames 100 --every 96 --pick 30 \
//     --script tools/scripts/callin-film.mjs --out tools/out/<you>/lance.png --video tools/out/<you>/lance.mp4
//
// FILM_FROM=x,y,z   where the player stands      FILM_AT=x,y,z   the mark, which may be a roof
// FILM_LOOK=<m>     metres over the mark to look at (default 4)
// FILM_MEN=<n>      troopers stood round the mark, over FILM_SPREAD metres (default 12)
// FILM_SKIP=<s>     seconds let by before the first frame      FILM_HUD=0   no HUD
export default async function film(page, h) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  const nums = (name, or) => (process.env[name] ?? or).split(',').map(Number);
  await page.evaluate(async ([id, from, at, look, men, spread, hud]) => {
    const { ctx } = window.__op2, p = ctx.player, V = p.position.constructor;
    p.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.nextWaveIn = 1e9; ctx.waves.enabled = false; }
    for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 99999, type: 'true', source: 'test', point: e.center.clone(), dir: new V(0, 0, 1), force: 0 });
    const [x, y, z] = from, dx = at[0] - x, dz = at[2] - z;
    p.teleport(new V(x, y + 0.05, z), Math.atan2(-dx, -dz));
    p.pitch = Math.atan2(at[1] + look - y - 1.7, Math.hypot(dx, dz));
    for (let i = 0; i < men; i++) {
      const a = i * 2.4, r = spread * Math.sqrt((i + 0.5) / men);
      ctx.enemies.spawn('trooper', new V(at[0] + Math.cos(a) * r, 0.05, at[2] + Math.sin(a) * r));
    }
    if (!hud) { const c = ctx.render.renderer?.domElement ?? document.querySelector('canvas'); const s = document.createElement('style'); s.textContent = 'body * { visibility: hidden !important } canvas.film { visibility: visible !important }'; c.classList.add('film'); document.head.append(s); }
    window.__film = { men: () => ctx.enemies.alive.length };
    const m = ctx.progression.callInsManager;
    m.mark.point.set(...at);
    m.mark.heading.set(1, 0, 0);
    // The beam stays on its mark: nobody is steering.
    m.targeting.solve = out => (out.set(...at), true);
    window.__call = () => m.fly(id);
  }, [process.env.CALLIN ?? 'orbital', nums('FILM_FROM', '0,0,30'), nums('FILM_AT', '0,0,0'), Number(process.env.FILM_LOOK ?? 4),
    Number(process.env.FILM_MEN ?? 0), Number(process.env.FILM_SPREAD ?? 12), process.env.FILM_HUD !== '0']);
  await h.sleep(700);
  await page.evaluate(() => window.__call());
  await h.sleep(Number(process.env.FILM_SKIP ?? 0) * 1000);
}
