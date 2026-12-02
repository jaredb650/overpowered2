// White phosphorus on bodies (gore overhaul 2, stage 3c): the trigger for tools/sheet.mjs, or a shot.mjs measure. On the Test Range.
//
//   node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/wp-burn.mjs --dpr 2 --w 1440 --h 900 \
//     --frames 24 --every 250 --out tools/out/<you>/wp-squad.png            (add &wpburn=0 to the url for the game before)
//
// Env WPB_CASE:
//   squad    (default) four Troopers walk toward the player through a white phosphorus rocket's cloud
//   close    one Trooper 3 m away set alight with white phosphorus (as if he had walked out of a cloud), close up
//   husk     two Husks walk through a cloud toward the player
//   contrast two Troopers side by side, napalm on the left man, white phosphorus on the right
//   measure  WPB_N Troopers (default 6) alight with WPB_KIND (wp | napalm | none) at once, live clock: prints particles,
//            fire stats and frame times over 3 s (use with shot.mjs --wait 0 and no frozen clock)
const CASE = process.env.WPB_CASE ?? 'squad';
const N = Number(process.env.WPB_N ?? 6);
const KIND = process.env.WPB_KIND ?? 'wp';

export default async function wpBurn(page, h) {
  await page.waitForFunction(() => window.__op2?.ctx && window.__lab, null, { timeout: 360000 });
  await h.sleep(600);
  const out = await page.evaluate(([CASE, N, KIND]) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const r = ctx.render;
    r.dynamicResolution.enabled = false;
    lab.settings.overlay = false;
    r.viewScene.visible = false;
    const css = document.createElement('style');
    css.textContent = '.lab-hint, .hud, #hud, .crosshair { visibility: hidden !important; }';
    document.head.appendChild(css);
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    p.teleport(p.position.clone(), p.yaw + 2.2);
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const side = new V(-f.z, 0, f.x);
    const ahead = (d, s = 0) => { const a = p.position.clone().addScaledVector(f, d).addScaledVector(side, s); a.y = 0; return a; };
    const walk = (e, to, pace = 0.55) => { e.dummy = false; e.mode = 'point'; e.face = 'move'; e.pace = pace; e.moveTarget.copy(to); };
    const wp = e => { ctx.enemies.afflict(e, 'burn', 6, 'sticky'); e.burnKind = 'wp'; };
    const men = [];
    if (CASE === 'squad' || CASE === 'husk') {
      p.pitch = -0.12;
      const id = CASE === 'husk' ? 'husk' : 'trooper';
      // They walk toward the player; the round bursts just behind them, so the near edge of its cloud has them where the
      // camera sees them, and not deep in its smoke. A Husk walks on through it.
      const offs = CASE === 'husk' ? [-0.9, 0.9] : [-2.1, -0.7, 0.7, 2.1];
      for (const s of offs) {
        // A Husk on its own mind comes for the player (who cannot be hurt here); a Trooper is walked toward him.
        const e = lab.spawner.place(id, ahead(CASE === 'husk' ? 12.5 : 12 + Math.abs(s) * 0.3, s), CASE === 'husk' ? 'on' : 'off');
        if (CASE !== 'husk') walk(e, ahead(1.5, s * 0.3), 0.45);
        men.push(e);
      }
      const c = ahead(CASE === 'husk' ? 14.5 : 14.2); c.y = 0.6;
      ctx.combat.projectiles.wp.spawn(c, 'rocket_wp');
    } else if (CASE === 'close') {
      p.pitch = -0.16;
      const e = lab.spawner.place('trooper', ahead(3.2, 0.15), 'off');
      e.mode = 'hold';
      wp(e);
      men.push(e);
    } else if (CASE === 'contrast') {
      p.pitch = -0.14;
      const a = lab.spawner.place('trooper', ahead(5.5, -1.1), 'off');
      const b = lab.spawner.place('trooper', ahead(5.5, 1.1), 'off');
      ctx.enemies.afflict(a, 'burn', 6, 'sticky');
      wp(b);
      men.push(a, b);
    } else if (CASE === 'measure') {
      p.pitch = -0.1;
      for (let i = 0; i < N; i++) {
        const e = lab.spawner.place('trooper', ahead(9 + Math.floor(i / 6) * 2.5, ((i % 6) - 2.5) * 1.3), 'off');
        if (KIND === 'wp') wp(e);
        else if (KIND === 'napalm') ctx.enemies.afflict(e, 'burn', 6, 'sticky');
        men.push(e);
      }
    }
    const start = ctx.time.elapsed;
    const log = [];
    window.__wpb = { men, log, start };
    ctx.events.on('enemy:killed', ev => {
      const e = ev.enemy ?? ev.target;
      const i = men.indexOf(e);
      if (i >= 0) log.push({ man: i, dead: +(ctx.time.elapsed - start).toFixed(2) });
    });
    return { case: CASE, men: men.map(e => ({ uid: e.uid, id: e.def.id })) };
  }, [CASE, N, KIND]);
  if (CASE === 'measure') {
    // Live clock: 3 s of frames, the particles and the fires at the end of each second.
    const m = await page.evaluate(async () => {
      const { ctx } = window.__op2;
      const times = [];
      const samples = [];
      let last = performance.now();
      const t0 = last;
      await new Promise(done => {
        const step = now => {
          // The game's own work in the frame (Game.ts cpuMs: update and the render call), not the frame interval, which
          // the display's refresh holds at 16.7 ms.
          times.push(window.__op2.game.cpuMs ?? now - last);
          last = now;
          if (samples.length < Math.floor((now - t0) / 1000)) samples.push({ particles: ctx.fx.stats().particles, fire: ctx.gore.fire.stats(), alive: window.__wpb.men.filter(e => e.alive).length });
          if (now - t0 < 3000) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      times.shift();
      const sorted = [...times].sort((a, b) => a - b);
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      return { frames: times.length, cpuMeanMs: +mean.toFixed(2), cpuP95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2), cpuMaxMs: +sorted.at(-1).toFixed(2), samples };
    });
    Object.assign(out, m);
  }
  console.error('[wp-burn]', JSON.stringify(out));
  return out;
}
