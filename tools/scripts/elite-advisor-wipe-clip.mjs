// The end of an Advisor team with sound (tools/clip.mjs): three are already dead when the recording starts, the last one
// says so, is shot, and the three beats play.
//
//   node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --until "window.__op2?.game?.state==='playing' && !!window.__lab" \
//     --script tools/scripts/elite-advisor-wipe-clip.mjs --seconds 18 --w 1440 --h 900 --dpr 2 --out <file.mp4>
export default async function (page, { sleep }) {
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(3000);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
    ctx.enemies.killAll('lab');
    document.head.insertAdjacentHTML('beforeend', '<style>.lab-hint,.lab-panel,.lab-aim,.np,.cmd,.col-right,.callout{display:none!important}</style>');
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const p = ctx.player.position.clone();
    const facing = Math.atan2(ctx.player.forward.x, ctx.player.forward.z);
    const spot = (r, a) => {
      const q = new V(p.x + Math.sin(facing + a) * r, p.y, p.z + Math.cos(facing + a) * r);
      nav.nearest(q, 8, q);
      return q;
    };
    // Garrison and Elites out of the way but alive, so there is a side to react.
    const still = list => { for (const e of list) { e.attacks = []; e.speedMul = 0; } };
    still([0, 1, 2].map(i => window.__lab.spawner.place('trooper', spot(26, 2.4 + i * 0.3), 'on')).filter(Boolean));
    still(o.elite.deploy('blitz', [0, 1, 2, 3, 4].map(i => spot(34, -2.3 - i * 0.15))));
    const men = o.elite.deploy('advisors', [0, 1, 2, 3].map(i => spot(9, -0.3 + i * 0.2)));
    still(men);
    for (const e of men) {
      const st = o.soldierOf(e).elite.advisor;
      st.kickAt = st.diveAt = st.dodgeAt = st.jumpAt = st.patchAt = 1e9;
      st.smokes = 0;
    }
    window.__kill = i => {
      const e = men[i];
      for (let n = 0; e.alive && n < 60; n++) {
        ctx.enemies.applyDamage(e, { amount: 120, type: 'bullet', point: e.center.clone(), dir: e.center.clone().sub(ctx.player.eye).setY(0).normalize(), force: 20, source: 'harrow', region: 'chest' });
      }
      const d = e.center.clone().sub(ctx.player.eye);
      ctx.player.teleport(ctx.player.position.clone(), Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)) - 0.05);
    };
  });
  await sleep(1500);
  for (const i of [0, 1, 2]) {
    await page.evaluate(i => window.__kill(i), i);
    await sleep(500);
  }
}

export async function during(page) {
  // A moment for the last man's line, then he goes.
  await page.evaluate(() => { window.setTimeout(() => window.__kill(3), 3800); });
}
