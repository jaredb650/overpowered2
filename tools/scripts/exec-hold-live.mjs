// Stomps under fire: a creature is knocked down in a real level and F is pressed. CASES is a list of case:kind:runs. From the
// press on, `bullets` has allied rounds hit the body every frame, `blast` those and one allied rocket beside it, `none` only what
// the level's own squad fires. Counts the stomps that ended in a kill, and logs who pushed the body and why a stomp was let go.
//
//   CASES=bullets:lurker:12,blast:husk:6 node tools/shot.mjs --port <yours> --url "/?contract=sump&autostart=1&dev=1" --wait 0 \
//     --timeout 290 --script tools/scripts/exec-hold-live.mjs --out tools/out/<you>/hold.png
import { writeFileSync } from 'node:fs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.argv[process.argv.indexOf('--out') + 1].replace(/\.png$/, '');
const runs = (process.env.CASES ?? 'bullets:lurker:12').split(',').flatMap(c => { const [how, kind, n] = c.split(':'); return Array.from({ length: +n }, () => [how, kind]); });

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
  for (let i = 0; i < 5 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) { await page.mouse.click(400, 500); await wait(500); }
  await wait(2000);
  await page.evaluate(() => {
    const { ctx } = window.__op2, m = ctx.enemies, x = m.executions;
    const hit = window.__hit = m.model.apply.bind(m.model);
    window.__log = [];
    // Nobody but the player may hurt it before F: it has to be there to be stomped. After F everything goes through.
    m.model.apply = (e, d) => {
      if (e === window.__e && !window.__go) return { killed: false, damage: 0 };
      if (e === window.__e && !d.source?.startsWith('execute_')) window.__log.push(`hit ${d.source}/${d.type}`);
      return hit(e, d);
    };
    for (const n of ['execution:start', 'execution:kill', 'execution:end']) ctx.events.on(n, e => window.__log.push(`${n.slice(10)} ${e.kind}${e.aborted ? ' aborted' : ''} @${ctx.time.elapsed.toFixed(3)}`));
    // Blasts throw a body straight through gore, damage or none: who, how far off, how wide.
    const thrown = ctx.gore.throwFromBlast.bind(ctx.gore);
    ctx.gore.throwFromBlast = (b, rag, at, radius, ...rest) => {
      const d = rag.center.distanceTo(at), was = rag.speed;
      thrown(b, rag, at, radius, ...rest);
      if (window.__go && b.char === window.__e?.char && d <= radius) window.__log.push(`blast ${window.__boom ?? '?'} at ${d.toFixed(1)} of ${radius.toFixed(1)} m, landed=${b.down?.landed} held=${b.down?.held} was ${was.toFixed(1)} m/s`);
    };
    const boom = ctx.combat.blast.bind(ctx.combat);
    ctx.combat.blast = (at, spec) => { window.__boom = `${spec.source} (damage radius ${spec.radius})`; boom(at, spec); };
    // Why the ground check said no, read in the frame it did.
    const valid = x.groundContactValid.bind(x);
    x.groundContactValid = run => {
      const ok = valid(run), g = ctx.gore, body = g.owned?.get(run.char), rag = body?.rag, down = g.downed(run.char);
      const head = run.char.bones[4].getWorldPosition(ctx.player.position.clone());
      window.__log.push(`check ${ok} t=${run.t.toFixed(3)} landed=${down?.landed} phase=${rag?.muscle?.reflex?.phase} calm=${rag?.calm.toFixed(3)} speed=${rag?.speed.toFixed(2)} flat=${Math.hypot(head.x - run.spot.x, head.z - run.spot.z).toFixed(2)} up=${(head.y - run.spot.y).toFixed(2)}`);
      if (rag && !rag.__seen) {
        rag.__seen = true;
        for (const n of ['applyImpulse', 'shove']) {
          const f = rag[n].bind(rag);
          rag[n] = (...a) => { if (window.__go) window.__log.push(`${n} by ${new Error().stack.split('\n').slice(2, 7).map(l => l.trim().split(' ')[1]).join(' < ')}`); return f(...a); };
        }
      }
      return ok;
    };
  });
  const results = [];
  for (const [how, kind] of runs) {
    await page.evaluate(async kind => {
      const { ctx } = window.__op2, p = ctx.player, m = ctx.enemies;
      await ctx.characters.load([kind]);
      for (const o of [...m.alive]) if (!o.isBoss && o.position.distanceTo(p.position) < 25) m.despawn(o);
      window.__log.length = 0;
      window.__go = window.__walked = false;
      const at = p.position.clone().setX(p.position.x - Math.sin(p.yaw) * 1.7).setZ(p.position.z - Math.cos(p.yaw) * 1.7);
      const e = window.__e = m.spawn(kind, at);
      e.entrance = 'none';
      e.health = e.maxHealth * 0.3;
      p.health = 60;
      window.__t0 = [ctx.time.elapsed, performance.now()];
      m.knockdown(e, at.clone().sub(p.position).setY(0).normalize(), 4);
    }, kind);
    let focused = false;
    // Five seconds of the game's time, not the clock's: in slow motion or on a busy machine a body takes longer to land.
    const spent = () => page.evaluate(() => window.__op2.ctx.time.elapsed - window.__t0[0]);
    for (let i = 0; i < 500 && !focused && await spent() < 5; i++) {
      await wait(60);
      focused = await page.evaluate(() => {
        const { ctx } = window.__op2, p = ctx.player, e = window.__e;
        if (!e.alive) return false;
        p.health = Math.max(p.health, 60);
        const head = e.char.bones[4].getWorldPosition(p.position.clone());
        if (!window.__walked && ctx.time.elapsed - window.__t0[0] > 1.1 && head.y - p.position.y < 0.6) {
          window.__walked = true;
          p.teleport(p.position.clone().setX(head.x + 0.9).setZ(head.z + 0.7), 0);
        }
        const d = head.sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.max(-1.2, Math.atan2(d.y, Math.hypot(d.x, d.z)));
        const f = ctx.enemies.executions;
        window.__took = [ctx.time.elapsed - window.__t0[0], (performance.now() - window.__t0[1]) / 1000].map(v => +v.toFixed(1));
        return f.focused?.e === e && f.focusState === 'downed';
      });
    }
    if (!focused) {
      // Not counted: it never got to F. Why, for the log.
      const why = await page.evaluate(() => {
        const { ctx } = window.__op2, p = ctx.player, e = window.__e, d = e.char && ctx.gore.downed(e.char);
        const f = ctx.enemies.executions, r = d && ctx.gore.owned.get(e.char)?.rag, head = e.char?.bones[4].getWorldPosition(p.position.clone());
        return { world: +(ctx.time.elapsed - window.__t0[0]).toFixed(2), real: +((performance.now() - window.__t0[1]) / 1000).toFixed(2), scale: ctx.time.scale, kept: r?.muscle?.reflex?.kept, phase: r?.muscle?.reflex?.phase, up: +(head.y - p.position.y).toFixed(2), walked: window.__walked, playerAt: p.position.toArray().map(v => +v.toFixed(1)), facts: { grounded: p.grounded, sliding: p.sliding, state: p.state, weapon: ctx.weapons.current, coolOff: f.graceUntil - ctx.time.playerElapsed }, state: window.__op2.game.state, player: p.alive, parked: p.parked, alive: e.alive, scripted: e.scriptedNpc, pinned: e.pinned, hp: +(e.health / e.maxHealth).toFixed(2), downed: e.downed, landed: d?.landed, held: d?.held, dist: +e.position.distanceTo(p.position).toFixed(1), focus: ctx.enemies.executions.focused?.e.id ?? null, focusState: ctx.enemies.executions.focusState };
      });
      console.error('-', how, kind, 'no prompt', JSON.stringify(why));
      results.push({ how, kind, focused, why });
      continue;
    }
    // The squad's fire, dense and the same for every run: rays into the body through the game's own hit path, on the game's clock.
    await page.evaluate(([bullets, blast]) => {
      const { ctx } = window.__op2, e = window.__e, V = ctx.player.position.constructor;
      window.__go = true;
      let shots = 0;
      const fire = () => {
        if (!e.alive || window.__log.some(l => l.startsWith('end')) || shots > 60) return;
        if (window.__log.some(l => l.startsWith('start'))) {
          const bone = [0, 2, 4, 8][shots % 4], to = e.char.bones[bone].getWorldPosition(new V());
          const from = to.clone().add(new V(6, 1.4, 3)), dir = to.clone().sub(from).normalize();
          if (bullets) ctx.combat.fireRay(from, dir, { damage: 11, source: shots % 2 ? 'ally_rifle' : 'ally_jackal', team: 'player', maxDistance: 20, force: 60 });
          // The allied rocketeer's own (allies/data.ts), going off beside it, once.
          if (blast && shots === 4) ctx.combat.explode(to.clone().add(new V(0.8, 0.2, 0.4)), { radius: 5, damage: 120, kind: 'rocket', source: 'ally_rocket', team: 'player', selfDamage: 0, playerPush: 0 });
          shots++;
        }
        requestAnimationFrame(fire);
      };
      requestAnimationFrame(fire);
    }, [how !== 'none', how === 'blast']);
    await page.keyboard.press('KeyF', { delay: 60 });
    await page.waitForFunction(() => window.__log.some(l => l.startsWith('end')), null, { timeout: 20000 }).catch(() => {});
    await wait(300);
    const log = await page.evaluate(() => window.__log.slice());
    const r = { how, kind, focused, took: await page.evaluate(() => window.__took), started: log.some(l => l.startsWith('start')), killed: log.some(l => l.startsWith('kill')), hits: log.filter(l => l.startsWith('hit')).length, no: log.find(l => l.startsWith('check false')) ?? null, log };
    console.error(results.length, how, kind, 'start', r.started, 'kill', r.killed, 'hits', r.hits, r.no ?? '');
    results.push(r);
  }
  const sum = { errors };
  for (const how of new Set(runs.map(r => r[0]))) {
    const ran = results.filter(r => r.how === how && r.started);
    sum[how] = { started: ran.length, killed: ran.filter(r => r.killed).length, cancelled: ran.filter(r => !r.killed).length, underFire: ran.filter(r => r.hits > 0).length };
  }
  console.error(JSON.stringify(sum));
  writeFileSync(`${OUT}.json`, JSON.stringify({ sum, results }, null, 1));
  return sum;
}
