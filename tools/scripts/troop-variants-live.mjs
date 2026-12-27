// The regular troops' subtypes in the real game (docs/notes/troop-variants.md): each one put together by the game's own code,
// his body, plates, gun and muzzle read back, then left alone with a player who stands (or walks a circle) and cannot die,
// and everything he fires counted.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --timeout 900 \
//     --script tools/scripts/troop-variants-live.mjs --out tools/out/<you>/live.png
//
// TV_IDS (all twelve), TV_SECONDS (22 of game time each), TV_MOVE (stand | circle), TV_DIST (16), TV_OUT (a JSON file).
import { writeFileSync } from 'node:fs';

export default async function (page, { sleep, shot }) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 700)));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost && window.__lab, null, { timeout: 240000 });
  const all = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const v = await import('/src/enemies/outpost/variants/index.ts');
    const plan = await import('/src/enemies/outpost/variants/plan.ts');
    await v.preloadVariants(ctx);
    window.__tv = { v, plan };
    // No waves of its own: this page is a stage.
    ctx.waves.update = () => {};
    ctx.enemies.reset();
    window.__lab.settings.god = true;
    window.__lab.settings.ai = 'on';
    window.__lab.changed();
    return plan.SPECIAL_IDS.map(id => ({ id, ready: v.variantReady(ctx, id) }));
  });
  const out = { ready: all, men: {}, errors };
  const ids = process.env.TV_IDS ? process.env.TV_IDS.split(',') : all.map(a => a.id);
  const seconds = Number(process.env.TV_SECONDS ?? 22);
  const move = process.env.TV_MOVE ?? 'stand';
  const dist = Number(process.env.TV_DIST ?? 16);
  for (const id of ids) {
    const made = await page.evaluate(({ id, dist }) => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      ctx.enemies.reset();
      o.reset();
      const nav = ctx.world.nav, p = ctx.player;
      const V = p.position.constructor;
      // The clearest straight line from the player to stand him at the end of.
      let best = null;
      for (let i = 0; i < 48; i++) {
        const a = i / 48 * Math.PI * 2;
        const at = new V(p.position.x + Math.sin(a) * dist, p.position.y, p.position.z + Math.cos(a) * dist);
        const spot = new V();
        if (!nav.nearest(at, 3, spot) || Math.abs(spot.y - p.position.y) > 1.5) continue;
        const eye = p.eye.clone(), to = spot.clone(); to.y += 1.4;
        const d = to.sub(eye); const len = d.length();
        const hit = ctx.physics.raycast(eye, d.normalize(), len);
        const score = hit ? hit.distance - 40 : -Math.abs(spot.distanceTo(p.position) - dist);
        if (!best || score > best.score) best = { score, spot, a };
      }
      p.teleport?.(p.position.clone(), best.a + Math.PI);
      const log = window.__tv.log = { shots: {}, begins: {}, shells: {}, sounds: {}, said: {}, hurt: 0, clouds: 0, bangs: 0, minD: 99, maxD: 0, moved: 0 };
      if (!window.__tv.hooked) {
        window.__tv.hooked = true;
        const L = () => window.__tv.log;
        const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
        const spawn = ctx.combat.spawnProjectile.bind(ctx.combat);
        ctx.combat.spawnProjectile = spec => { if (spec.team === 'enemy') inc(L().shells, `${spec.kind}:${spec.source}`); return spawn(spec); };
        const pop = o.commander.smoke.pop.bind(o.commander.smoke);
        o.commander.smoke.pop = at => { L().clouds++; return pop(at); };
        ctx.events.on('flashbang:bang', () => { L().bangs++; });
        ctx.events.on('comms:line', l => { if (l.enemy) inc(L().said, `${l.kind}: ${l.text}`); });
        const hurt = p.takeDamage.bind(p);
        p.takeDamage = d => { L().hurt += d.amount; return hurt(d); };
        const play = ctx.audio.play.bind(ctx.audio);
        ctx.audio.play = (id, opt) => { if (/^enemy_(heavy|slug|double|drum|launcher|cannon)|elite_flail|enemy_smg|enemy_rifle/.test(id)) inc(L().sounds, id); return play(id, opt); };
      }
      const e = window.__lab.variant(id, best.spot);
      if (!e) return null;
      window.__tv.e = e;
      for (const a of e.attacks) {
        if (a.__tv) continue;
        a.__tv = true;
        const begin = a.begin, fire = a.fire;
        a.begin = (x, w) => { const l = window.__tv.log; l.begins[a.name] = (l.begins[a.name] ?? 0) + 1; return begin.call(a, x, w); };
        a.fire = (x, w, i) => { const l = window.__tv.log; l.shots[a.name] = (l.shots[a.name] ?? 0) + 1; return fire.call(a, x, w, i); };
      }
      const s = o.soldiers.find(x => x.e === e);
      return {
        body: e.char.archetype, name: e.def.name, hp: Math.round(e.maxHealth), armour: Math.round(e.armor), speed: +(e.def.speed).toFixed(2), role: s?.role, mag: s?.mag,
        variant: s?.variant?.id ?? null, code: e.variantCode, look: e.variantLook, grenades: s?.grenades, flashes: s?.flashes, tank: e.def.tank ?? null,
        plates: e.plates.map(q => `${q.mesh.name || 'slab'}@${q.spec.bone}:${Math.round(q.hp)}${q.mesh.visible ? '' : ' hidden'}`),
        attacks: e.attacks.map(a => a.name), muzzle: !!e.char.muzzle, gun: e.char.bones[e.def.muzzleBone].children.filter(c => c.isMesh && c.visible).map(c => c.name),
      };
    }, { id, dist });
    out.men[id] = { made };
    if (!made) continue;
    const t0 = await page.evaluate(() => window.__op2.ctx.time.elapsed);
    let i = 0;
    for (;;) {
      await sleep(250);
      const now = await page.evaluate(({ move, t0 }) => {
        const { ctx } = window.__op2;
        const e = window.__tv.e, l = window.__tv.log, p = ctx.player;
        const d = e.position.distanceTo(p.position);
        l.minD = Math.min(l.minD, d); l.maxD = Math.max(l.maxD, d);
        if (l.last) l.moved += e.position.distanceTo(l.last);
        l.last = e.position.clone();
        // Look at him, so the pictures show him.
        const to = e.center.clone().sub(p.eye);
        p.yaw = Math.atan2(-to.x, -to.z);
        p.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
        if (move === 'circle') {
          const nav = ctx.world.nav, a = (ctx.time.elapsed - t0) * 0.6;
          const at = p.position.clone(); at.x += Math.sin(a) * 1.2; at.z += Math.cos(a) * 1.2;
          const spot = p.position.clone();
          if (nav.nearest(at, 1, spot)) p.position.copy(spot);
        }
        return ctx.time.elapsed;
      }, { move, t0 });
      if (++i === 14 || i === 40) await shot(`${id}-${i}`);
      if (now - t0 > seconds) break;
    }
    out.men[id].did = await page.evaluate(() => {
      const l = window.__tv.log, e = window.__tv.e;
      const s = window.__op2.ctx.enemies.outpost.soldiers.find(x => x.e === e);
      return { ...l, last: undefined, moved: Math.round(l.moved), hurt: Math.round(l.hurt), minD: +l.minD.toFixed(1), maxD: +l.maxD.toFixed(1), left: { mag: s?.mag, grenades: s?.grenades, flashes: s?.flashes, reserve: s?.reserve } };
    });
    console.error(`[tv] ${id} ${JSON.stringify(out.men[id].did)}`);
    if (process.env.TV_OUT) writeFileSync(process.env.TV_OUT, JSON.stringify(out, null, 1));
  }
  return out;
}
