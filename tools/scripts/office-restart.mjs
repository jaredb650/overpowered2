// A wave played out on the Office's ruins, then a restart: the building is flattened with the first wave under way, a bot holds
// the ruins with a real gun until the wave is over, and a new run must find everything whole again.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 --wait 0 \
//     --timeout 200 --script tools/scripts/office-restart.mjs --out tools/out/<you>/ruins.png      (contract=outpost: Endless Humans)
//
// `cleared` false means the bot ran out of time (RUINS_SECONDS, default 70) and the rest of the wave was removed. `whole` lists
// what the restart did not put back: it must be empty.
const VIEWS = [['lobby', [5, 1.6, 15], [5, 1.7, 5]], ['open', [11, 6, 16.9], [11, 5.9, 4.8]], ['front', [14, 3, 44], [0, 5, 10]]];

const state = () => {
  const { ctx } = window.__op2, o = ctx.world.objects;
  return {
    members: o.destruction.getCluster('office').nodes.filter(n => n.state !== 'intact').length,
    parts: o.props.parts.parts.filter(p => p.state !== 0).length,
    props: o.props.props.filter(p => !p.alive || p.body).length,
    chips: o.facing.stats.tiles,
    light: Math.round(o.props.parts.lamps.reduce((n, l) => n + l.light.intensity, 0)),
  };
};

export default async function ruins(page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 120000 });
  const before = await page.evaluate(state);
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, V = p.position;
    p.modifiers.invulnerable = true;
    ctx.weapons.modifiers.bottomlessMag = true;
    ctx.weapons.give('gimlet'); ctx.weapons.switchTo('gimlet');
    p.teleport(V.clone().set(-30, 0.1, 44), 0);
    ctx.world.objects.nukeSweep(V.clone().set(0, 2, 0), 340);
  });
  await h.sleep(9000);
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player;
    const top = ctx.physics.raycast(p.position.clone().set(2, 12, 2), p.position.clone().set(0, -1, 0), 20);
    p.teleport(p.position.clone().set(2, (top ? 12 - top.distance : 1) + 0.2, 2), 0);
    const bot = window.__bot = { wave: 0, cleared: false, killed: 0, maxAlive: 0, closest: 99, fell: 0, on: true };
    ctx.events.on('enemy:killed', () => bot.killed++);
    const step = () => {
      if (!bot.on) return ctx.input.simulate('fire', false);
      requestAnimationFrame(step);
      const alive = ctx.enemies.alive;
      if (alive.length) bot.wave = Math.max(bot.wave, ctx.waves.wave);
      if (bot.wave && ctx.waves.phase === 'intermission') { bot.cleared = true; bot.on = false; }
      bot.maxAlive = Math.max(bot.maxAlive, alive.length);
      let best = null, near = Infinity;
      for (const e of alive) { const d = e.position.distanceTo(p.position); if (e.position.y < -1) bot.fell++; if (d < near) { near = d; best = e; } }
      if (best) {
        bot.closest = Math.min(bot.closest, Math.round(near * 10) / 10);
        const x = best.position.x - p.eye.x, y = best.position.y + 1.1 - p.eye.y, z = best.position.z - p.eye.z;
        p.yaw = Math.atan2(-x, -z); p.pitch = Math.atan2(y, Math.hypot(x, z));
      }
      ctx.input.simulate('fire', !!best && near < 45);
    };
    step();
  });
  const t0 = Date.now(), limit = Number(process.env.RUINS_SECONDS ?? 70) * 1000;
  let shots = 0;
  while (Date.now() - t0 < limit && await page.evaluate(() => window.__bot.on)) {
    if (shots < 2 && await page.evaluate(() => window.__bot.closest) < (shots ? 7 : 25)) await h.shot(`fight-${shots++}`);
    await h.sleep(500);
  }
  const fight = await page.evaluate(() => {
    const { ctx } = window.__op2, left = ctx.enemies.alive.map(e => [e.kind ?? e.type?.id, ...e.position.toArray().map(Math.round)].join(' '));
    window.__bot.on = false;
    return { ...window.__bot, seconds: 0, phase: ctx.waves.phase, left };
  });
  fight.seconds = Math.round((Date.now() - t0) / 1000);
  const ruined = await page.evaluate(state);
  await page.evaluate(() => window.__op2.game.newRun());
  await h.sleep(4000);
  const after = await page.evaluate(state);
  await page.evaluate(() => {
    const { ctx } = window.__op2, c = ctx.render.camera, draw = ctx.render.render.bind(ctx.render);
    ctx.render.render = () => { const [a, b] = window.__cam; c.position.set(...a); c.lookAt(...b); c.updateMatrixWorld(true); ctx.viewmodel.root.visible = false; draw(); };
    window.__cam = [[0, 2, 30], [0, 2, 0]];
  });
  for (const [name, eye, look] of VIEWS) {
    await page.evaluate(v => { window.__cam = v; }, [eye, look]);
    await h.sleep(500);
    await h.shot(`again-${name}`);
  }
  return { fight, before, ruined, after, whole: Object.keys(before).filter(k => before[k] !== after[k]) };
}
