// Executions on creatures, live, in a real swarm level: each kind is put in front of the player, hurt (or knocked down), and
// killed with a real press of F. Logs the prompt, the scene, the health and armour given, damage taken in the 1.5 s after,
// and that the player and the gun came back.
//
//   LIVE="husk:stand,spitter:down" node tools/shot.mjs --port <yours> --url "/?contract=sump&autostart=1&dev=1" --wait 0 \
//     --timeout 290 --script tools/scripts/exec-creatures-live.mjs --out tools/out/<you>/live-rim.png
import { writeFileSync } from 'node:fs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.argv[process.argv.indexOf('--out') + 1].replace(/\.png$/, '');
const list = (process.env.LIVE ?? 'husk:stand,husk:down').split(',').map(x => x.split(':'));

export default async function (page) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && !window.__op2.ctx.player.parked)) break;
    await wait(500);
  }
  console.error('playing', Date.now() - t0, await page.evaluate(() => ({ state: window.__op2?.game?.state, parked: window.__op2?.ctx.player.parked, alive: window.__op2?.ctx.enemies.alive.length })));
  // The game only listens to the keyboard with the mouse captured.
  for (let i = 0; i < 5 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) { await page.mouse.click(400, 500); await wait(500); }
  await wait(2000);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.__log = [];
    // The level's own guns and squads shoot our creature too: held off until F is pressed, logged after that.
    const hit = ctx.enemies.model.apply.bind(ctx.enemies.model);
    ctx.enemies.model.apply = (e, d) => { if (e === window.__e && !window.__go) return { killed: false, damage: 0 }; const r = hit(e, d); if (e === window.__e) window.__log.push({ n: 'hit', kind: `${d.source}/${d.weapon ?? d.type}`, amount: d.amount, t: ctx.time.elapsed }); return r; };
    for (const n of ['execution:start', 'execution:kill', 'execution:end', 'player:damaged']) ctx.events.on(n, e => window.__log.push({ n, kind: e.kind ?? e.type, amount: e.amount, t: ctx.time.elapsed }));
    ctx.events.on('enemy:killed', e => window.__log.push({ n: 'killed', kind: e.info?.source, amount: e.enemy === window.__e }));
    ctx.events.on('player:died', () => window.__log.push({ n: 'player died' }));
    window.__prompt = [];
    const follow = ctx.hud.follow.bind(ctx.hud);
    ctx.hud.follow = (at, label, ...rest) => { window.__prompt.push(label); return follow(at, label, ...rest); };
  });
  const results = [];
  for (const [id, state] of list) {
    const put = await page.evaluate(async ([kind, st]) => {
      const { ctx } = window.__op2, p = ctx.player, m = ctx.enemies;
      await ctx.characters.load([kind]);
      for (const o of [...m.alive]) if (o !== window.__e && !o.isBoss && o.position.distanceTo(p.position) < 25) m.despawn(o);
      window.__log.length = window.__prompt.length = 0;
      window.__go = window.__walked = false;
      p.pitch = 0;
      const V = p.position.constructor, at = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).multiplyScalar(1.7).add(p.position);
      const e = window.__e = m.spawn(kind, at);
      if (!e) return null;
      e.entrance = 'none';
      e.stagger = 4;
      e.health = e.maxHealth * 0.3;
      p.health = 30;
      p.armor = 0;
      if (st === 'down') m.knockdown(e, at.clone().sub(p.position).setY(0).normalize(), 4);
      return { id: e.id, hp: e.maxHealth };
    }, [id, state]);
    if (!put) { results.push({ id, state, spawned: false }); continue; }
    let focused = false;
    for (let i = 0; i < 80 && !focused; i++) {
      await wait(60);
      focused = await page.evaluate(([st, n]) => {
        const { ctx } = window.__op2, p = ctx.player, e = window.__e;
        if (!e.alive) return false;
        p.health = Math.max(p.health, 30);
        const head0 = e.char.bones[4].getWorldPosition(p.position.clone());
        // Down: walk up to the head once it lies still, as a player would.
        if (st === 'down' && !window.__walked && n > 18 && head0.y - p.position.y < 0.6) {
          window.__walked = true;
          p.teleport(p.position.clone().setX(head0.x + 0.9).setZ(head0.z + 0.7), 0);
        }
        const head = e.char.bones[4].getWorldPosition(p.position.clone()), d = head.sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.max(-1.2, Math.atan2(d.y, Math.hypot(d.x, d.z)));
        return ctx.enemies.executions.focused?.e === e;
      }, [state, i]);
    }
    if (!focused) console.error(id, state, 'never in focus', JSON.stringify(await page.evaluate(() => window.__log.slice(-12))));
    const before = await page.evaluate(() => {
      const p = window.__op2.ctx.player;
      window.__log.length = 0;
      window.__go = true;
      return { health: p.health, armour: p.armor, prompt: window.__prompt.at(-1) ?? null, alive: window.__e.alive, dist: +p.position.distanceTo(window.__e.position).toFixed(2) };
    });
    if (focused) {
      await page.keyboard.press('KeyF', { delay: 60 });
    }
    // At the kill, then until the scene is over and the last of its grace has run.
    for (let i = 0; focused && i < 80; i++) {
      await wait(40);
      if (await page.evaluate(() => window.__log.some(x => x.n === 'execution:kill'))) break;
    }
    if (focused) await page.screenshot({ path: `${OUT}-${id}-${state}-kill.png` });
    await page.waitForFunction(() => window.__log.some(x => x.n === 'execution:end'), null, { timeout: focused ? 8000 : 1 }).catch(() => {});
    const at = await page.evaluate(() => { const p = window.__op2.ctx.player; return { health: p.health, armour: p.armor }; });
    await wait(1500);
    console.error(id, state, focused);
    results.push({ id, state, focused, ...before, ...await page.evaluate(b => {
      const { ctx } = window.__op2, p = ctx.player, x = ctx.enemies.executions;
      return { scene: window.__log.find(l => l.n === 'execution:start')?.kind ?? null, kills: window.__log.filter(l => l.n === 'execution:kill').length,
        gained: [+(b.health).toFixed(0), +(b.armour).toFixed(0)], hurtDuring: x.readMetrics().playerDamage, damagedAfter: window.__log.filter(l => l.n === 'player:damaged').map(l => l.amount),
        log: window.__log.map(l => `${l.n}:${l.kind ?? ''}:${l.amount ?? ''}@${(l.t ?? 0).toFixed(2)}`), locked: !!document.pointerLockElement,
        dead: !window.__e.alive || window.__e.char === null, parked: p.parked, holstered: ctx.weapons.holstered ?? null, gun: ctx.weapons.current, hands: ctx.viewmodel.execHands.owns };
    }, { health: at.health - before.health, armour: at.armour - before.armour }) });
  }
  console.error(JSON.stringify(results));
  writeFileSync(`${OUT}.json`, JSON.stringify({ errors, results }, null, 1));
  return { errors, results };
}
