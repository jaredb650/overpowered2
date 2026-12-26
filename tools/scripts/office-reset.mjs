// "Reset destruction" in a live wave: the Office is flattened with the nuke, the player and the wave are let into the ruins, the
// pause menu's own button is pressed, and the map must be the one it was, with nobody inside it and the run untouched. Twice.
//
//   OP2_SHOT_SLOTS=3 node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --wait 0 --timeout 240 --script tools/scripts/office-reset.mjs --out tools/out/<you>/reset.png
//
// `took` is the long frame behind the curtain, ms. `wrong` lists what is not as it was, `inside` who is in a wall, and `still` who has not
// moved on 8 s later and is not at the player: all three empty.
// Then `node tools/diff.mjs reset-<view>-0.png reset-<view>-2.png` for the pictures.
const VIEWS = [['front', [14, 6, 46], [0, 5, 0]], ['lobby', [5, 1.6, 15], [5, 1.7, 5]], ['open', [11, 6, 16.9], [11, 5.9, 4.8]], ['park', [36, 6, 34], [55, 3, 0]], ['back', [-40, 9, -30], [0, 4, 0]]];

const state = () => {
  const { ctx } = window.__op2, o = ctx.world.objects, d = o.destruction;
  let colliders = 0;
  ctx.physics.world.forEachCollider(c => { if (!c.parent() && c.collisionGroups() >>> 16 & 1) colliders++; });
  return {
    pieces: d.getCluster('office').nodes.length, down: d.getCluster('office').nodes.filter(n => n.state !== 'intact').length,
    nav: ctx.world.navGraph.nodeCount, colliders, props: o.props.props.filter(p => !p.alive || p.body).length,
    spawns: ctx.world.spawnPoints.map(s => s.position.toArray().map(v => Math.round(v * 100)).join()).join(' '),
    fires: o.fire.activeCount,
  };
};
const run = () => {
  const { ctx } = window.__op2;
  return { wave: ctx.waves.wave, score: ctx.progression.score, credits: ctx.contracts?.credits ?? ctx.contracts?.wallet?.credits, weapon: ctx.weapons.current?.id ?? ctx.weapons.currentId, alive: ctx.enemies.alive.length };
};

export default async function reset(page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 120000 });
  await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
  await h.sleep(1500);
  const out = { before: await page.evaluate(state), resets: [] };
  const views = async n => {
    // The dead are drawn too: without them, or the calls say nothing about the map.
    if (n) await page.evaluate(() => { window.__op2.ctx.gore.clear(); });
    await page.evaluate(() => {
      const { ctx } = window.__op2, r = ctx.render, c = r.camera, draw = (window.__draw ??= r.render.bind(r));
      const hide = [ctx.viewmodel.root, ...ctx.enemies.alive.map(e => e.char.root)];
      window.__hidden = hide.map(o => [o, o.visible]);
      ctx.time.paused = true;
      for (const el of document.querySelectorAll('#ui, .lab-hint')) el.style.visibility = 'hidden';
      r.render = () => { const [a, b] = window.__cam; c.position.set(...a); c.lookAt(...b); c.updateMatrixWorld(true); for (const o of hide) o.visible = false; draw(); window.__calls = r.renderer.info.render.calls; };
    });
    const calls = {};
    for (const [name, eye, look] of VIEWS) {
      await page.evaluate(v => { window.__cam = v; }, [eye, look]);
      await h.sleep(700);
      await h.shot(`${name}-${n}`);
      calls[name] = await page.evaluate(() => window.__calls);
    }
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.render.render = window.__draw;
      for (const [o, v] of window.__hidden) o.visible = v;
      ctx.time.paused = false;
      for (const el of document.querySelectorAll('#ui, .lab-hint')) el.style.visibility = '';
    });
    return calls;
  };
  out.calls = [await views(0)];
  for (let time = 1; time <= 2; time++) {
    await page.evaluate(() => {
      const { ctx } = window.__op2, p = ctx.player;
      p.teleport(p.position.clone().set(-30, 0.1, 44), 0);
      ctx.world.objects.nukeSweep(p.position.clone().set(0, 2, 0), 340);
    });
    await h.sleep(9000);
    // Into the ruins, with the wave round them, and things lying about.
    await page.evaluate(() => {
      const { ctx } = window.__op2, p = ctx.player, V = p.position;
      const top = (x, z) => { const hit = ctx.physics.raycast(V.clone().set(x, 14, z), V.clone().set(0, -1, 0), 20); return (hit ? 14 - hit.distance : 0) + 0.1; };
      p.teleport(V.clone().set(2, top(2, 2), 2), 0);
      // The nuke takes most of the wave with it.
      while (ctx.enemies.alive.length < 14) if (!ctx.enemies.spawn('husk', V.clone().set(0, 0.1, 40))) break;
      ctx.enemies.alive.slice(0, 12).forEach((e, i) => { const x = -20 + i * 3.7, z = i % 2 ? -6 : 7; e.position.set(x, top(x, z), z); });
      for (let i = 0; i < 6; i++) ctx.progression.pickupsManager.drop('health', V.clone().set(-15 + i * 6, 3, -6));
    });
    await h.sleep(500);
    await page.evaluate(() => { const { ctx } = window.__op2; ctx.enemies.alive.slice(0, 5).forEach(e => ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', source: 'smg', region: 'chest', force: 60, point: e.position.clone().setY(e.position.y + 1.2), dir: e.position.clone().set(1, 0, 0) })); });
    await h.sleep(2500);
    await h.shot(`ruins-${time}`);
    const ruined = await page.evaluate(state), was = await page.evaluate(run);
    await page.evaluate(() => {
      const { ctx } = window.__op2, w = ctx.world, restore = w.restore.bind(w);
      window.__took = 0;
      w.restore = () => { const t = performance.now(); restore(); window.__took = performance.now() - t; delete w.restore;
        const bad = window.__inside = [];
        const see = (n, p, r, tall) => { if (w.blocked(p, r, tall)) bad.push([n, ...p.toArray().map(v => +v.toFixed(2))].join(' ')); };
        see('player', ctx.player.position);
        for (const e of ctx.enemies.alive) if (!ctx.gore.owns(e.char)) see('enemy', e.position);
        for (const p of ctx.progression.pickups) if (p.active) see(p.kind, p.position, 0.25, 0.8);
        for (const b of ctx.gore.bodies) if (b.rag && b.sinking < 0) { const c = b.rag.center.clone(); c.y -= 0.1; see('body', c, 0.12, 0.45); }
      };
      ctx.hud.pause();
    });
    await h.sleep(500);
    await h.shot(`menu-${time}`);
    await page.evaluate(() => {
      window.__frames = []; let last = performance.now();
      const tick = t => { window.__frames.push(t - last); last = t; if (window.__frames.length < 240) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.locator('.scr-pause .mi', { hasText: 'Reset destruction' }).click();
    await page.waitForFunction(() => window.__took > 0, null, { timeout: 20000 });
    const now = await page.evaluate(run);
    await h.shot(`curtain-${time}`);
    const inside = await page.evaluate(() => window.__inside);
    await h.sleep(2500);
    const after = await page.evaluate(state), wrong = Object.keys(after).filter(k => after[k] !== out.before[k]).map(k => `${k}: ${out.before[k]} -> ${after[k]}`.slice(0, 120));
    const frames = await page.evaluate(() => window.__frames.map(Math.round).sort((a, b) => b - a).slice(0, 5));
    out.resets.push({ took: Math.round(await page.evaluate(() => window.__took)), frames, ruined: { ...ruined, spawns: undefined }, was, now, inside, wrong, bodies: await page.evaluate(() => window.__op2.ctx.gore.bodies.length) });
    await h.shot(`player-${time}`);
    out.calls.push(await views(time));
  }
  // The wave finds its way round the building that is back.
  const far = () => page.evaluate(() => { const { ctx } = window.__op2; return ctx.enemies.alive.map(e => [e.uid, e.position.toArray().map(v => +v.toFixed(1))]); });
  const a = new Map(await far());
  await h.sleep(8000);
  const b = await far();
const me = await page.evaluate(() => window.__op2.ctx.player.position.toArray());
  out.still = b.filter(([id, p]) => a.has(id) && Math.hypot(p[0] - a.get(id)[0], p[2] - a.get(id)[2]) < 1 && Math.hypot(p[0] - me[0], p[2] - me[2]) > 4).map(([, p]) => p.join());
  out.frames = await page.evaluate(() => new Promise(done => { const f = []; let last = performance.now(); const tick = t => { f.push(t - last); last = t; if (f.length < 180) requestAnimationFrame(tick); else { f.sort((x, y) => x - y); done([f[90], f[171], f[179]].map(v => +v.toFixed(1))); } }; requestAnimationFrame(tick); }));
  return out;
}
