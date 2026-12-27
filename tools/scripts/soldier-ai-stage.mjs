// One new moment at a time on an empty field: a squad, no wave, a player who stands still (docs/notes/soldier-ai.md). For looking at how
// it moves; soldier-ai-film.mjs catches the same things in a real round. Frozen clock, for tools/sheet.mjs:
//
//   SCENE=slap node tools/sheet.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" \
//     --script tools/scripts/soldier-ai-stage.mjs --frames 16 --every 140 --out tools/out/<you>/slap.png
//
// SCENE: gun (a gunner shot, a rifleman takes his gun: only with the troop variants), slap, shake, knees, stray, charge, stand, radio, refuse, fetch, cap, pair, wall, vault, stack (&map=office), dive, back, body.
// AT='{"x":-3,"z":25,"px":5,"pz":36}' where the squad and the player stand; DIST the camera's distance; SIDE turns it round them.
import * as steady from './lib/steady.mjs';

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0, master: 0 })));
}

/** In the page: the field, the squad and what happens on it. Returns what to wait for. */
function set({ scene, at, dist, side }) {
  const { ctx } = window.__op2, o = ctx.enemies.outpost, p = ctx.player, V = p.position.constructor, nav = ctx.world.nav;
  p.modifiers.invulnerable = true;
  ctx.waves.update = () => {};
  // Late enough that they know every trick there is before Overtime.
  Object.defineProperty(o.waves, 'wave', { configurable: true, get: () => 9, set: () => {} });
  for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
  document.querySelectorAll('.lab-hint, .lab-aim').forEach(e => e.remove());
  const look = (x, z) => Math.atan2(p.position.x - x, p.position.z - z);
  const put = (n, x, z, y = 0) => {
    const c = new V(x, y, z);
    nav.nearest(c, 4, c);
    o.formSquad(n, c);
    const q = o.squads[o.squads.length - 1];
    const men = Array.from({ length: n }, (_, i) => {
      const m = new V(c.x + (i % 2) * 1.5, c.y, c.z + Math.floor(i / 2) * 1.5);
      nav.nearest(m, 3, m);
      return ctx.enemies.spawn('trooper', m);
    });
    const list = men.map(e => o.soldiers.find(s => s.e === e)).filter(Boolean);
    for (const s of list) { s.rank = 'regular'; s.arrivedAt = -60; s.e.attacks = []; s.flashes = s.grenades = 0; s.nextPeekAt = ctx.time.elapsed + 60; }
    return { q, list };
  };
  const now = ctx.time.elapsed;
  let pair = [];
  const freeze = q => { q.think = () => {}; q.update = () => {}; };
  window.__st = { ready: () => true };
  const tell = (q, x, z) => { q.threat.set(x, 1, z); q.knownAt = q.seenAt = ctx.time.elapsed; };
  if (!['pair', 'wall', 'vault', 'stack'].includes(scene)) {
    p.teleport(new V(at.px, 0.1, at.pz), 0);
    p.yaw = look(at.x, at.z);
    const { q, list } = put(scene === 'charge' || scene === 'radio' ? 1 : scene === 'slap' || scene === 'shake' || scene === 'knees' || scene === 'stray' ? 2 : 4, at.x, at.z);
    window.__q = q; window.__men = list;
    pair = [list[0], list[1] ?? list[0]];
    if (scene === 'slap' || scene === 'shake' || scene === 'knees' || scene === 'stray') {
      const [by, to] = list;
      freeze(q);
      to.e.position.set(by.e.position.x + 2.6, by.e.position.y, by.e.position.z);
      if (scene === 'stray') to.stray = true;
      else if (scene === 'knees') o.collapse(to, 'surrender');
      else { to.morale = -30; to.state = 'panicked'; to.panickedAt = -9; to.morale = -30; }
      const { nerve } = o;
      nerve.random = () => (scene === 'shake' ? 0.6 : 0);
      window.__st.go = () => { if (scene === 'slap' || scene === 'shake') { to.state = 'panicked'; to.morale = -30; } };
      window.__st.ready = () => { window.__st.go?.(); return nerve.active.length > 0 && nerve.active[0].stage !== 'go' && ((window.__st.go = null), true); };
      window.__go = () => { to.steadyAt = 0; if (!nerve.active.length) nerve.start(by, to, scene === 'stray' ? 'stray' : scene === 'knees' ? 'knees' : 'curled'); };
    } else if (scene === 'charge' || scene === 'radio') {
      list[0].lastMan = false;
      window.__go = () => { if (!window.__did) { window.__did = true; o.lastMen.end(scene, list[0]); } };
      window.__st.ready = () => window.__did && (scene === 'radio' ? list[0].posture === 'radio' : list[0].charging && list[0].e.velocity.length() > 2);
    } else if (scene === 'stand') {
      window.__go = () => { if (!window.__did) { window.__did = true; tell(q, at.px, at.pz); o.lastMen.make('stand', list.slice(0, 3)); } };
      window.__st.ready = () => list.slice(0, 3).filter(s => s.task === 'hold' && !s.hasOrder).length === 3;
    } else if (scene === 'refuse') {
      freeze(q);
      const lead = q.leader ?? list[0], man = list.find(s => s !== lead);
      pair = [lead, man];
      man.e.position.set(lead.e.position.x + 1, lead.e.position.y, lead.e.position.z);
      window.__go = () => { if (!window.__did) { for (const s of list) { s.state = 'steady'; s.morale = 90; } man.state = 'shaken'; man.morale = 40; const r = Math.random; Math.random = () => 0.1; window.__did = o.moments.refuse(q, ctx.time.elapsed); Math.random = r; } };
      window.__st.ready = () => man.posture === 'refuse';
    } else if (scene === 'fetch') {
      freeze(q);
      const dead = new V(at.x + 3.2, 0, at.z + 1); nav.nearest(dead, 3, dead);
      window.__go = () => { if (!window.__did) window.__did = o.moments.fetchRadio(q, dead, s => { pair[0] = pair[1] = s; window.__got = s; }); const s = list.find(m => m.errand); if (s) { pair[0] = pair[1] = s; } };
      window.__st.ready = () => list.some(s => s.errand && s.errand.stage === 'do');
    } else if (scene === 'gun') {
      freeze(q);
      const v = o.variants, plain = list.filter(s => !s.variant && s.role === 'rifle');
      const g = list.find(s => s.variant?.id === 'machineGunner') ?? plain.pop(), by = plain[0];
      pair = [by, by];
      window.__go = () => {
        if (window.__did === 2) return;
        if (!window.__did) {
          if (g.variant?.id !== 'machineGunner') { v.enroll(g, 'machineGunner'); if (!v.fit(g, 'machineGunner', 0)) return void v.unmake?.(g); }
          window.__did = 1; g.e.attacks = []; window.__when = ctx.time.elapsed + 0.7; g.e.position.set(by.e.position.x + 3.4, by.e.position.y, by.e.position.z + 0.6);
          return;
        }
        if (ctx.time.elapsed > window.__when) { window.__did = 2; for (const s of list) { s.state = 'steady'; s.reloadUntil = 0; } o.manager.model.kill(g.e, { amount: 200, type: 'bullet', source: 'smg', point: g.e.center.clone(), dir: new V(0, 0, 1), force: 60 }, 'chest', null); }
      };
      window.__st.ready = () => { const s = list.find(m => m.errand?.kind === 'gun'); if (s) { pair[0] = pair[1] = s; } return !!s && s.errand.stage === 'do'; };
    } else if (scene === 'cap') {
      freeze(q);
      window.__go = () => { if (!window.__did) window.__did = o.nerve.gesture(list[0], 'capUp'); };
      window.__st.ready = () => list[0].posture === 'capUp';
    } else {
      // A grenade of the player's at their feet.
      freeze(q);
      const s = list[0];
      pair = [s, scene === 'body' ? list[1] : s];
      if (scene !== 'dive') s.rank = 'veteran';
      window.__go = () => {
        if (window.__did) return;
        window.__did = true;
        const r = Math.random;
        const from = s.e.position.clone(); from.x += 0.9; from.y += 0.3;
        ctx.combat.spawnProjectile({ origin: from, velocity: new V(0, 0, 0), kind: 'grenade', team: 'player', damage: 0, source: 'grenade', gravity: -22, fuse: scene === 'dive' ? 1 : scene === 'body' ? 1.6 : 2.3, lifetime: 4, trail: 'none', explosion: { radius: 6.5, damage: 120, kind: 'grenade', selfDamage: 1 } });
        const g = o.grenadeResponse, up = g.update.bind(g);
        g.update = x => { Math.random = scene === 'body' ? () => 0.01 : () => 0.4; up(x); Math.random = r; };
      };
      window.__st.ready = () => { const t = o.grenadeResponse.stats; return t[scene === 'back' ? 'back' : scene === 'body' ? 'bodies' : 'dives'] > 0; };
    }
  } else {
    // Somewhere the map has what this needs: a tall wall with an end that looks out on the player, something waist-high, a door.
    const eye = new V(), a = new V(), b = new V();
    let found = null;
    if (scene === 'pair' || scene === 'wall') {
      for (const spot of o.cover.spots) {
        for (let k = 0; k < 16 && !found; k++) {
          const t = new V(spot.position.x + Math.sin(k * 0.39) * 15, spot.position.y, spot.position.z + Math.cos(k * 0.39) * 15);
          if (!nav.nearest(t, 1.5, t) || Math.abs(t.y - spot.position.y) > 0.5) continue;
          eye.copy(t).setY(t.y + 1.4);
          if (!o.cover.tallFrom(spot, eye)) continue;
          for (const sd of [1, -1]) if (o.cover.corner(spot, eye, sd, a, b) && Math.hypot(a.x - spot.position.x, a.z - spot.position.z) < 1.2) {
            const back = new V(a.x - (b.x - a.x) * 2, a.y, a.z - (b.z - a.z) * 2);
            if (nav.nearest(back, 0.5, back)) found = { spot, t };
          }
        }
        if (found) break;
      }
      const { q, list } = put(2, found.spot.position.x, found.spot.position.z, found.spot.position.y);
      window.__q = q; window.__men = list; freeze(q);
      p.teleport(found.t.clone().setY(found.t.y + 0.1), 0); p.yaw = look(found.spot.position.x, found.spot.position.z);
      const [m, n] = list;
      pair = [m, scene === 'pair' ? n : m];
      if (scene === 'wall') ctx.enemies.withdraw(n.e);
      o.order(m, found.spot.position, found.spot, 2, 0);
      const keep = () => { tell(q, found.t.x, found.t.z); q.threat.y = found.t.y + 1.4; q.pairAt = 0; for (const s of list) { s.state = 'steady'; s.morale = 90; s.mag = 20; } };
      window.__go = () => {
        keep();
        if (scene === 'pair' && m.spot && m.task === 'hold' && !m.corner2) { q.drill = 'firefight'; o.scenes.pairUp(q, ctx.time.elapsed); }
        if (m.task === 'hold' && (scene === 'wall' || (m.corner2 && n.task === 'hold' && !n.hasOrder)) && !window.__out) { window.__out = ctx.time.elapsed + 1.6; }
        if (window.__out && ctx.time.elapsed > window.__out) { window.__out = 1e9; m.nextPeekAt = 0; }
      };
      window.__st.ready = () => window.__out > 0;
      window.__always = window.__go;
    } else if (scene === 'vault') {
      const { list, q } = put(1, at.x, at.z);
      freeze(q);
      const s = list[0];
      window.__men = list; pair = [s, s];
      const dir = new V();
      for (const spot of o.cover.spots) {
        if (found) break;
        for (let k = 0; k < 12 && !found; k++) {
          const yaw = k * 0.5236;
          dir.set(Math.sin(yaw), 0, Math.cos(yaw));
          const far = spot.position.clone().addScaledVector(dir, 6);
          if (!nav.nearest(far, 1, far) || Math.abs(far.y - spot.position.y) > 0.4) continue;
          s.e.position.copy(spot.position); s.dest.copy(far);
          s.task = 'move'; s.urgency = 2; s.route.clear();
          if (!o.routeTo(s, far)) continue;
          s.task = 'move'; s.vaultAt = 0; s.hasOrder = false; s.reloadUntil = 0;
          const n0 = o.vaults.stats.vaults;
          o.vaults.update(ctx.time.elapsed);
          if (o.vaults.stats.vaults > n0) found = { spot, far };
        }
      }
      p.teleport(new V((found?.spot.position.x ?? 0) + 9, (found?.spot.position.y ?? 0) + 0.1, found?.spot.position.z ?? 0), 0);
      window.__go = () => {};
      window.__st.ready = () => !!found;
    } else {
      const d = ctx.world.objects.doors.doors.find(k => k.target === 0 && k.make !== 'lift' && k.make !== 'hatch' && o.doors.some(m => Math.hypot(m.x - k.center.x, m.z - k.center.z) < 1.2));
      const door = o.doors.find(m => Math.hypot(m.x - d.center.x, m.z - d.center.z) < 1.2);
      const { q, list } = put(4, door.x - door.dx * 4, door.z - door.dz * 4, d.floor);
      window.__q = q; window.__men = list;
      for (const s of list) { s.flashes = 1; }
      const t = new V(door.x + door.dx * 6, d.floor, door.z + door.dz * 6); nav.nearest(t, 5, t);
      p.teleport(t.setY(t.y + 0.1), 0);
      const { attacks } = list[0].e; void attacks;
      for (const e of list) { e.e.hasLos = false; }
      q.door = null;
      window.__go = () => { tell(q, t.x, t.z); if (!window.__did) { window.__did = true; q.seenAt = -99; q.goal = 'destroy'; q.enter('breach', ctx.time.elapsed); } q.seenAt = -99; };
      window.__always = window.__go;
      const mid = { e: { alive: true, position: new V(door.x, d.floor, door.z), yaw: 0 } };
      pair = [mid, mid];
      window.__st.ready = () => list.filter(s => s.posture === 'stackUp' || s.posture === 'ready').length >= 3;
    }
  }
  const upd = o.update.bind(o);
  o.update = (...a) => { upd(...a); (window.__always ?? (window.__filming ? null : window.__go))?.(); };
  window.__camera = () => {
    window.__filming = true;
    const cam = ctx.render.camera;
    ctx.enemies.localView = e => ({ dist: Math.min(e.dist, 8), inView: true, lod: 0 });
    ctx.viewmodel.update = () => {}; ctx.viewmodel.root.visible = false;
    document.querySelectorAll('#hud, .hud').forEach(h => { h.style.visibility = 'hidden'; });
    const mid = () => { const [s, t] = pair, m = s.e.position.clone(); if (t !== s && t.e.alive && t.e.position.distanceTo(m) < 5) m.lerp(t.e.position, 0.5); return m; };
    let eye = null;
    const pick = () => {
      const [s, t] = pair, m = mid(), from = m.clone().setY(m.y + 1.3);
      const base = (t !== s ? Math.atan2(t.e.position.x - s.e.position.x, t.e.position.z - s.e.position.z) + Math.PI / 2 : s.e.yaw + 0.9) + side;
      let best = null, far = 0;
      for (const k of [0, Math.PI, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2]) {
        const dir = new V(Math.sin(base + k), 0.16, Math.cos(base + k)).normalize();
        const hit = ctx.physics.raycast(from, dir, dist + 0.3, 1);
        const d = hit ? hit.distance - 0.3 : dist;
        if (d > far + 0.4) { far = d; best = from.clone().addScaledVector(dir, d); }
      }
      return best;
    };
    const look2 = new V(); let first = true;
    ctx.camera.update = () => {
      const m = mid();
      eye ??= pick();
      if (eye.distanceTo(m) > dist + 3) eye.lerp(m.clone().setY(m.y + 1.6), 0.05);
      look2.lerp(m.setY(m.y + 0.95), first ? 1 : 0.2); first = false;
      cam.position.copy(eye); cam.lookAt(look2); cam.fov = 50; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    };
  };
}

export default async function stage(page) {
  const scene = process.env.SCENE ?? 'slap';
  const until = async (js, most) => {
    for (let i = 0; i < most; i += 3) {
      if (await page.evaluate(js)) return i;
      await steady.frames(page, 3);
    }
    return -1;
  };
  const out = { scene, playing: await until('window.__op2?.game?.state === "playing"', 4000) };
  await steady.frames(page, 60);
  await page.evaluate(set, { scene, at: JSON.parse(process.env.AT ?? '{"x":-3,"z":25,"px":5,"pz":36}'), dist: Number(process.env.DIST ?? 3.2), side: Number(process.env.SIDE ?? 0) });
  out.ready = await until('!!window.__st.ready()', 900);
  await page.evaluate(() => window.__camera());
  await steady.frames(page, 1);
  if (process.env.PROBE) {
    out.probe = [];
    for (let i = 0; i < 16; i++) {
      out.probe.push(await page.evaluate(() => {
        const { ctx } = window.__op2, o = ctx.enemies.outpost, [A, B] = window.__men, V = ctx.player.position.constructor, a = new V(), b = new V(), sp = A.spot, res = [];
        if (!sp) return 'none';
        const at = new V(8.5, 1.4, -16.5);
        res.push(ctx.time.elapsed.toFixed(2), 'corner', +o.cover.corner(sp, at, 1, a, b), 'A', A.e.position.toArray().map(v => v.toFixed(2)).join(), 'B', B.e.position.toArray().map(v => v.toFixed(2)).join());
        for (const h of [0.35, 0.9, 1.3]) for (const [n, x, z] of [['w', -5.44, -22.04], ['f', -5.47, -21.66]]) {
          const f = new V(-5.5, h, -22.5), t = new V(x, h, z), d = t.clone().sub(f), L = d.length(); d.normalize();
          const r = ctx.physics.raycast(f, d, L, 1 | (1 << 10) | (1 << 11) | (1 << 12)); if (r) res.push(`${n}${h}:${r.distance.toFixed(2)}:g${(r.collider?.collisionGroups?.() >>> 16).toString(2)}:${r.collider?.parent?.()?.bodyType?.()}:${r.surface}`);
        }
        const r = ctx.physics.raycast(new V(-5.44, 0.9, -22.04), new V(0, 0, -1), 0.34, 1 | (1 << 10) | (1 << 11) | (1 << 12)); if (r) res.push('back:' + r.distance.toFixed(2));
        const r2 = ctx.physics.raycast(new V(-5.5, 1.35, -22.5), at.clone().sub(new V(-5.5, 1.4, -22.5)).normalize(), 1.6, 1 | (1 << 10) | (1 << 11) | (1 << 12)); res.push('wall:' + r2?.distance.toFixed(2));
        return res.join(' ');
      }));
      await steady.frames(page, 8);
    }
  }
  if (process.env.HANDS) {
    out.hands = [];
    for (let i = 0; i < 8; i++) {
      out.hands.push(await page.evaluate(() => window.__men.map(s => `${s.variant?.id ?? 'man'}:${s.role}:${s.posture}:${s.e.char.props?.filter(p => (p.bone === 10 || p.bone === 7) && p.object.visible).map(p => p.object.name).join('+')}:${s.e.attacks.map(a => a.name).join(',')}:mag${s.mag}:look${s.e.variantLook}`).join(' | ')));
      await steady.frames(page, 20);
    }
  }
  if (process.env.TRACE) {
    out.trace = [];
    for (let i = 0; i < Number(process.env.TRACE) * 5; i++) {
      out.trace.push(await page.evaluate(() => window.__op2.ctx.time.elapsed.toFixed(2) + ' ' + window.__men.map(s => `${s.posture}/${s.stage}/f${s.fireSide}/w${s.wallSide}/shoot${+s.canShoot}/np${(s.nextPeekAt - window.__op2.ctx.time.elapsed).toFixed(1)}/c${+!!s.corner2}${+s.cornerBack}/${s.state}/p${s.e.pressure.toFixed(1)}/r${+(s.reloadUntil > 0)}/v${Math.hypot(s.e.velocity.x, s.e.velocity.z).toFixed(1)}`).join(' | ')));
      await steady.frames(page, 12);
    }
  }
  if (process.env.CORNER) out.corner = await page.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, m = window.__men[Number(window.__who ?? 1)], V = ctx.player.position.constructor, a = new V(), b = new V(), sp = m.spot, res = [];
    const t = (at, n) => res.push(`${n} tall${+o.cover.tallFrom(sp, at)} corner${+o.cover.corner(sp, at, 1, a, b)} wait${a.toArray().map(v => v.toFixed(2))} fire${b.toArray().map(v => v.toFixed(2))} spot${sp.position.toArray().map(v => v.toFixed(2))} lean${sp.leanRight?.toArray().map(v => v.toFixed(2))} at${at.toArray().map(v => v.toFixed(2))}`);
    t(m.aim, 'aim'); t(m.squad.threat, 'threat'); t(ctx.enemies.outpost.w.player.chest, 'chest');
    const LEAN = 1.2, p = sp.position, lx = (sp.leanRight.x - p.x) / LEAN, lz = (sp.leanRight.z - p.z) / LEAN;
    for (const off of [0.25, 0.45, 0.65, 0.85, 1.05, 1.2]) res.push(`${off}: threat ${o.cover.clear(p.x + lx * off, p.y + 1.35, p.z + lz * off, m.squad.threat)} chest ${o.cover.clear(p.x + lx * off, p.y + 1.35, p.z + lz * off, o.w.player.chest)}`);
    return [...(globalThis.__pk ?? []), ...res];
  });
  out.info = await page.evaluate(() => { const o = window.__op2.ctx.enemies.outpost, m = o.moments; return { did: window.__did, loose: m.loose?.map(g => ({ at: g.at.toArray(), when: g.when, taker: !!g.taker, died: g.died })), stats: m.stats, now: window.__op2.ctx.time.elapsed, free: window.__men.map(s => [m.free(s, 1e9), s.variant?.id, s.role, s.weapon, s.e.alive, s.e.pressure, s.squad.directed, s.e.position.toArray().map(v => +v.toFixed(1))]) }; });
  out.men = await page.evaluate(() => window.__men.map(s => `${s.e.id} ${s.posture} ${s.task} ${s.state} ${s.fate}`));
  return out;
}
