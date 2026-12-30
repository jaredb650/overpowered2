// The Commander's men and things, staged in front of the camera in the real game, for looking at.
//
//   CMD_LOOK=kit,box,throw,exo node tools/shot.mjs --port <yours> --w 1440 --h 900 --dpr 2 --wait 500 --timeout 300 \
//     --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" --script tools/scripts/commander-look.mjs --out tools/out/<you>/look.png
//
// kit: a sapper, the jammer man and his box, a cloaker walking, one standing, and a trooper beside them. box: the two pages of a break.
// throw: red smoke from a man's hand. exo: the suit. ambush: the Office's doors (map=office).
export default async function look(page, h) {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing'))) await h.sleep(500);
  const out = {};
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    setInterval(() => { ctx.player.maxHealth = ctx.player.health = 1e6; }, 200);
    const m = ctx.enemies, o = m.outpost, c = o.commander;
    window.__c = c;
    const V = (x, y, z) => ctx.player.position.clone().set(x, y, z);
    window.__V = V;
    // No wave of its own: only who is put here.
    window.__quiet = () => { o.waves.phase = 'intermission'; o.waves.nextWaveIn = 1e6; for (const e of [...m.alive]) m.withdraw ? m.withdraw(e) : m.killAll(); };
    window.__quiet();
    window.__man = (at, yaw = 0, id = 'trooper') => {
      const e = m.spawn(id, at);
      const s = o.soldierOf(e);
      e.behaviours = []; e.attacks = []; e.mode = 'hold'; e.yaw = yaw; e.char.root.rotation.y = yaw; e.face = 'lock';
      return { e, s };
    };
    // Where the player looks: `d` metres ahead and `side` to the right, on the floor.
    window.__ahead = (d, side = 0) => {
      const f = ctx.player.forward.clone().setY(0).normalize();
      const p = ctx.player.position.clone().addScaledVector(f, d);
      p.x += -f.z * side; p.z += f.x * side;
      return p;
    };
  });
  const at = process.env.CMD_AT?.split(',').map(Number) ?? [0, 0.1, 12];
  const yaw = Number(process.env.CMD_YAW ?? 0);
  const place = () => page.evaluate(([at, yaw]) => { const { ctx } = window.__op2; ctx.player.teleport(window.__V(...at), yaw); }, [at, yaw]);
  await place();
  await h.sleep(1200);
  for (const name of (process.env.CMD_LOOK ?? 'kit').split(',')) {
    if (name === 'kit') {
      out.kit = await page.evaluate(() => {
        const c = window.__c, back = Math.atan2(-window.__op2.ctx.player.forward.x, -window.__op2.ctx.player.forward.z);
        const sapper = window.__man(window.__ahead(5.2, -3.2), back + 2.2);
        c.props.fit(sapper.e.char, 'satchel');
        const op = window.__man(window.__ahead(5.2, -1.6), back + 0.6);
        c.props.fit(op.e.char, 'whip'); c.props.fit(op.e.char, 'jamBox');
        c.devices.jammer(window.__ahead(4.4, -0.4), back);
        window.__man(window.__ahead(5.2, 0.9), back);
        const cloak = window.__man(window.__ahead(5.2, 2.3), back);
        const still = window.__man(window.__ahead(5.2, 3.7), back);
        window.__op2.ctx.enemies.outpost.commander.cloakers.cloaks.push(
          { s: cloak.s, on: false, still: false, health: 1e9, loudAt: -99 }, { s: still.s, on: false, still: true, health: 1e9, loudAt: -99 });
        for (const k of c.cloakers.cloaks) c.cloakers.set(k, true);
        c.cloakers.update = () => {};
        c.devices.charge(window.__ahead(3.6, 1), 'rigged', 0); c.devices.mine(window.__ahead(3.4, -1.6));
        return { cloaks: c.cloakers.cloaks.map(k => [k.on, k.still]) };
      });
      await h.sleep(1500);
      await h.shot('kit');
    } else if (name === 'box') {
      await page.evaluate(() => {
        const { ctx } = window.__op2, c = window.__c;
        const report = { ...c.books.closeRound(4, 'killhouse'), wave: 4, kills: 14, stillSeconds: 70, damageTaken: 40 };
        ctx.events.emit('commander:briefing', { wave: 4, next: 5, phase: 'adaptation', report, adaptation: 'mortars', order: 'mortars', fielded: ['mortars'], seconds: 14 });
      });
      await h.sleep(1800);
      out.words = await page.evaluate(() => document.querySelector('.cmd-text')?.textContent);
      await h.shot('box-1');
      const from = Date.now();
      while (Date.now() - from < 30000 && !(await page.evaluate(() => document.querySelector('.cmd-box')?.classList.contains('intercept')))) await h.sleep(150);
      out.pageOneSeconds = (Date.now() - from) / 1000 + 1.8;
      await h.sleep(1600);
      out.order = await page.evaluate(() => document.querySelector('.cmd-text')?.innerText);
      await h.shot('box-2');
    } else if (name === 'throw') {
      await page.evaluate(() => { const c = window.__c; const m = window.__man(window.__ahead(16, 3), 0); c.thrower.start(m.s, window.__ahead(6, -1), true, at => { c.mortars.target.copy(at); c.mortars.count = 4; c.mortars.startSmoke(2.8); }); window.__m = m; });
      await h.sleep(500); await h.shot('throw-1');
      await h.sleep(900); await h.shot('throw-2');
      await h.sleep(1500); await h.shot('throw-3');
    } else if (name === 'exo') {
      out.exo = await page.evaluate(() => { const p = window.__c.person; p.prepare(); p.exo.startAt(window.__ahead(9, 0)); return p.exo.stage; });
      await h.sleep(1500); await h.shot('exo-1');
      await h.sleep(6000); await h.shot('exo-2');
      out.bar = await page.evaluate(() => [document.querySelector('.bs-name')?.textContent, window.__c.person.exo.attack, window.__c.person.exo.position.toArray().map(n => +n.toFixed(1))]);
      await page.evaluate(() => { const x = window.__c.person.exo; x.health = 1; x.applyHullDamage(5); x.triggerDeath(); });
      await h.sleep(3400); await h.shot('exo-3');
      out.pilot = await page.evaluate(() => { const b = window.__c.person.body; return b && { id: b.id, alive: b.alive, at: b.position.toArray().map(n => +n.toFixed(1)) }; });
    } else if (name === 'ambush') {
      out.rooms = await page.evaluate(() => window.__c.ambush.survey().map(r => `${r.doors.length}:${r.spots.length}:${r.y}`));
      const n = Number(process.env.CMD_ROOM ?? 5);
      await page.evaluate(n => {
        const { ctx } = window.__op2, c = window.__c, r = c.ambush.survey()[n];
        const d = r.doors[0];
        const mid = r.spots.reduce((a, p) => a.add(p), window.__V(0, 0, 0)).multiplyScalar(1 / r.spots.length);
        const to = window.__V(d.x, r.y, d.z).sub(mid);
        ctx.player.teleport(mid.setY(r.y + 0.1), Math.atan2(-to.x, -to.z));
        window.__room = r;
      }, n);
      await h.sleep(1200); await h.shot('ambush-open');
      await page.evaluate(() => window.__c.barricades.seal(window.__room.doors, window.__room.y));
      await h.sleep(900); await h.shot('ambush-shut');
    }
  }
  return out;
}
