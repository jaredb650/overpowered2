// Two proofs in the real game (docs/notes/troop-variants.md): what explosions, rounds and rockets do to the Ultra Heavy Grenadier's
// bomb suit beside an ordinary Rocketeer, and a Warden throwing bubbles round a squad under fire.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --timeout 600 \
//     --script tools/scripts/suit-ward-live.mjs --out tools/out/<you>/sw.png
export default async function (page, { sleep, shot }) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 900)));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost && window.__lab, null, { timeout: 240000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const v = await import('/src/enemies/outpost/variants/index.ts');
    await v.preloadVariants(ctx);
    await ctx.characters.load(['warden']);
    ctx.waves.update = () => {};
    ctx.enemies.reset();
    window.__lab.settings.god = true;
    window.__lab.changed();
    Object.defineProperty(ctx.viewmodel.root, 'visible', { get: () => false, set() {} });
    window.__sw = { home: ctx.player.position.clone(), said: [],
      // Somewhere the player can see, 8 m off.
      spot: (ctx, V) => {
        const p = ctx.player; let best = null;
        for (let i = 0; i < 48; i++) {
          const a = i / 48 * Math.PI * 2, at = new V(p.position.x + Math.sin(a) * 8, p.position.y, p.position.z + Math.cos(a) * 8), spot = new V();
          if (!ctx.world.nav.nearest(at, 1.5, spot) || Math.abs(spot.y - p.position.y) > 0.6) continue;
          const d = spot.clone().setY(spot.y + 1).sub(p.eye), len = d.length(), hit = ctx.physics.raycast(p.eye.clone(), d.normalize(), len);
          const score = hit ? hit.distance - 50 : -Math.abs(len - 8);
          if (!best || score > best.score) best = { score, spot };
        }
        return best.spot;
      } };
    ctx.events.on('comms:line', l => { if (l.enemy) window.__sw.said.push(l.kind); });
  });
  const out = { errors };
  // Blasts, one a second, 2 m from his feet, the size of a frag and of a rocket: standing, stumbling, or on his back.
  out.suit = {};
  for (const id of ['rocketMan', 'ultraGrenadier']) {
    out.suit[id] = await page.evaluate(async id => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost, V = ctx.player.position.constructor;
      const rows = [];
      for (const [label, dist, blast, gap] of [['frag 2.5 m', 2.5, { radius: 6, damage: 90, kind: 'grenade' }, 900], ['rocket splash 2 m', 2, { radius: 5.5, damage: 150, kind: 'rocket' }, 900]]) {
        ctx.enemies.reset(); o.reset();
        window.__lab.settings.ai = 'off'; window.__lab.changed();
        const e = window.__lab.variant(id, window.__sw.spot(ctx, V));
        if (!e) return null;
        await new Promise(r => setTimeout(r, 800));
        const clear = ctx.physics.raycast(e.center.clone(), ctx.player.eye.clone().sub(e.center).normalize(), dist);
        const row = { label, hp: Math.round(e.maxHealth), blocked: !!clear, at: +e.position.distanceTo(ctx.player.position).toFixed(1), after: [] };
        for (let i = 0; i < 6 && e.alive; i++) {
          const at = ctx.player.position.clone().sub(e.position).setY(0).setLength(dist).add(e.position); at.y += 0.9;
          const before = e.health;
          ctx.combat.explode(at, { ...blast, source: 'frag', team: 'player' });
          const took = Math.round(before - e.health), rocked = e.rocked.toFixed(1);
          // The lab heals its targets, so what this one did is read at once and where it left him over the next second.
          let low = 9;
          for (let k = 0; k < gap / 60; k++) { await new Promise(r => setTimeout(r, 60)); const y = e.char.bones[4].getWorldPosition(new V()).y - e.position.y; low = Math.min(low, y); }
          row.after.push(`-${took} ${!e.alive ? 'dead' : low < 0.9 ? 'DOWN' : 'on his feet'} head ${low.toFixed(2)} m (rocked ${rocked}, limbs off ${e.char.severed.size})`);
          if (low < 0.9) break;
        }
        rows.push(row);
      }
      // Rounds in the belly, past the plates: how many of 22 it takes.
      ctx.enemies.reset(); o.reset();
      const e = window.__lab.variant(id, window.__sw.spot(ctx, V));
      await new Promise(r => setTimeout(r, 600));
      const h0 = e.health, p = e.char.bones[1].getWorldPosition(new V());
      ctx.enemies.applyDamage(e, { amount: 22, type: 'bullet', point: p, dir: new V(0, 0, -1), force: 10, source: 'smg', region: 'abdomen', bone: 1 });
      rows.push({ label: 'one 22 round in the belly', took: +(h0 - e.health).toFixed(1) });
      return rows;
    }, id);
    console.error(`[suit] ${id} ${JSON.stringify(out.suit[id])}`);
  }
  // A squad with a Warden, shot at.
  const made = await page.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, V = ctx.player.position.constructor, nav = ctx.world.nav, p = ctx.player;
    ctx.enemies.reset(); o.reset();
    window.__lab.settings.ai = 'on'; window.__lab.changed();
    let best = null;
    for (let i = 0; i < 64; i++) {
      const a = i / 64 * Math.PI * 2, at = new V(window.__sw.home.x + Math.sin(a) * 15, window.__sw.home.y, window.__sw.home.z + Math.cos(a) * 15), spot = new V();
      if (!nav.nearest(at, 2, spot) || Math.abs(spot.y - window.__sw.home.y) > 1) continue;
      const eye = p.eye.clone(), d = spot.clone().setY(spot.y + 1.2).sub(eye), len = d.length(), hit = ctx.physics.raycast(eye, d.normalize(), len);
      const score = hit ? hit.distance - 40 : -Math.abs(len - 15);
      if (!best || score > best.score) best = { score, spot };
    }
    const roster = ['trooper', 'trooper', 'warden', 'trooper', 'brute'];
    const squad = o.muster(5, best.spot, roster);
    const men = roster.map((id, i) => { const at = new V(); nav.nearest(best.spot.clone().add(new V((i % 3 - 1) * 1.5, 0, Math.floor(i / 3) * 1.5)), 3, at); return o.enlistInto(squad, id, at); });
    o.fix?.(true);
    window.__sw.men = men;
    window.__sw.ward = men[2];
    return men.map(e => `${e.displayName ?? e.def.name} ${o.soldiers.find(s => s.e === e)?.role}`);
  });
  out.ward = { made, log: [] };
  let pics = 0;
  for (let i = 0; i < 60; i++) {
    await sleep(350);
    const at = await page.evaluate(i => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost, m = window.__sw, p = ctx.player;
      const up = m.men.filter(e => e.alive && e.ward > 0), live = m.men.filter(e => e.alive && e !== m.ward);
      const target = up[0] ?? live[i % Math.max(1, live.length)] ?? m.ward;
      const to = target.center.clone().sub(p.eye);
      p.yaw = Math.atan2(-to.x, -to.z); p.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
      // A light round into whoever is in the open now and then, so somebody needs one.
      const s = o.soldiers.find(x => x.e === live[i % Math.max(1, live.length)]);
      if (i % 3 === 0 && s && s.e.ward <= 0) ctx.enemies.applyDamage(s.e, { amount: 9, type: 'bullet', point: s.e.center.clone(), dir: to.normalize(), force: 6, source: 'smg', region: 'chest', bone: 2 });
      return { up: up.length, cast: o.wards.cast, ward: m.ward.alive ? `${m.ward.behaviour?.name} ${m.ward.attack?.name ?? ''}` : 'dead', dist: up[0] ? +p.position.distanceTo(up[0].position).toFixed(1) : null };
    }, i);
    if (at.up && pics < 4) { await shot(`ward-${pics++}`); }
    if (i % 6 === 0) out.ward.log.push(at);
  }
  // Whom he looks after: the gunner; with the gunner dead, the medic; then the lead. Each is killed once his bubble has been seen.
  out.ladder = await page.evaluate(async () => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, m = window.__sw, rows = [];
    const S = e => o.soldiers.find(s => s.e === e), kind = s => (s.role === 'machinegun' ? 'gunner' : s.role === 'medic' ? 'medic' : s.isLeader ? 'lead' : s.role);
    for (let k = 0; k < 3; k++) {
      const men = m.men.filter(e => e.alive && e !== m.ward && S(e)?.fighting);
      for (const e of men) ctx.enemies.dropWard(e);
      if (S(m.ward)) S(m.ward).ownAt = 0;
      let first = null;
      for (let i = 0; i < 80 && !first; i++) { await new Promise(r => setTimeout(r, 100)); o.intel.report(ctx.player.position, ctx.time.elapsed, true); for (const q of o.squads) q.seenAt = ctx.time.elapsed; first = men.find(e => e.alive && e.ward > 0); }
      rows.push({ had: men.filter(e => S(e)).map(e => kind(S(e))), first: first && S(first) ? kind(S(first)) : null });
      if (!first) break;
      ctx.enemies.dropWard(first);
      for (let i = 0; i < 4 && first.alive; i++) ctx.enemies.applyDamage(first, { amount: 9000, type: 'bullet', point: first.center.clone(), dir: ctx.player.forward.clone(), force: 6, source: 'harrow', region: 'head', bone: 4 });
      await new Promise(r => setTimeout(r, 300));
    }
    return rows;
  });
  console.error(`[ladder] ${JSON.stringify(out.ladder)}`);
  // Break one, then kill him: his others go with him.
  out.ward.end = await page.evaluate(async () => {
    const { ctx } = window.__op2, m = window.__sw;
    const up = m.men.filter(e => e.alive && e.ward > 0), was = up.length;
    if (up[0]) { const hp = up[0].health; ctx.enemies.applyDamage(up[0], { amount: 30, type: 'bullet', point: up[0].center.clone(), dir: up[0].center.clone().sub(ctx.player.eye).normalize(), force: 6, source: 'smg', region: 'chest', bone: 2 }); m.held = { blocked: up[0].health === hp, left: Math.round(up[0].ward) }; }
    if (m.ward.alive) ctx.enemies.applyDamage(m.ward, { amount: 5000, type: 'bullet', point: m.ward.center.clone(), dir: m.ward.center.clone().sub(ctx.player.eye).normalize(), force: 6, source: 'harrow', region: 'head', bone: 4 });
    await new Promise(r => setTimeout(r, 300));
    return { was, held: m.held ?? null, wardAlive: m.ward.alive, left: m.men.filter(e => e.alive && e.ward > 0).length };
  });
  out.said = [...new Set(await page.evaluate(() => window.__sw.said))];
  console.error(`[ward] ${JSON.stringify(out.ward)}\n[said] ${out.said.join(' ')}`);
  return out;
}
