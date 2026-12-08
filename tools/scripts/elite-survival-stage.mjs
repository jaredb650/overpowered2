// A stage for the Elite survival probes and clips (docs/notes/elite-survival.md): an open stretch of the Kill House yard, the
// player at one end of it (the threat, invulnerable, waves stopped), and an optional free camera to watch from the side.
//
// Link: /?contract=outpost&map=killhouse&dev=1&autostart=1
export async function stage(page, { sleep = ms => new Promise(r => setTimeout(r, ms)), clean = true } = {}) {
  // Polled with `sleep` (not waitForFunction), so a frozen clock (tools/sheet.mjs) is stepped while it waits.
  for (let i = 0; i < 1500 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__lab && !!window.__op2.ctx.enemies?.outpost)); i++) await sleep(100);
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  await page.evaluate(async ([clean, debug]) => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    window.__svlab = await import('/src/enemies/outpost/elite/survivalLab.ts');
    const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 600; }
    ctx.enemies.killAll('lab');
    if (clean) {
      document.head.insertAdjacentHTML('beforeend', `<style>
        .lab-hint,.cmd,.hud .xh,.hud .col-right,.hud .compass,.hud .tach,.hud .banners,.hud .wl,.hud .lowframe,.hud .boss,
        .hud .callout,.hud .targeting,.hud .tag-layer,.bb-warn { display: none !important; }
        .hud .col-left > *:not(.comms) { visibility: hidden; }
      </style>`);
    }
    const nav = ctx.world.nav;
    const clear = (a, b) => {
      const d = b.clone().sub(a);
      const len = d.length();
      return !ctx.physics.raycast(a, d.normalize(), len, 1);
    };
    // The most open stretch of yard: a standing place and a bearing with flat, unobstructed floor out to 14 m, 5 m each side.
    const flat = (p, f, r, side, out) => {
      const q = p.clone().addScaledVector(f, out).addScaledVector(r, side);
      const gy = nav.groundHeight(q.x, 2, q.z);
      // On the walkable graph (the map's own floor, not the sea beyond its walls).
      return !Number.isNaN(gy) && Math.abs(gy) < 0.15 && nav.locate(q) >= 0 && clear(new V(p.x, 1.4, p.z), new V(q.x, 0.45, q.z));
    };
    const coarse = [];
    for (let x = -30; x <= 30; x += 2) for (let z = -32; z <= 32; z += 2) {
      const p = new V(x, 0, z);
      const g = nav.groundHeight(x, 2, z);
      if (Number.isNaN(g) || Math.abs(g) > 0.15 || nav.locate(p) < 0) continue;
      for (let k = 0; k < 4; k++) {
        const yaw = (k / 4) * Math.PI * 2;
        const f = new V(Math.round(Math.sin(yaw)), 0, Math.round(Math.cos(yaw))), r = new V(-f.z, 0, f.x);
        let score = 0;
        for (const out of [4, 7, 10, 13]) for (const side of [-4, 0, 4]) if (flat(p, f, r, side, out)) score++;
        if (score >= 9) coarse.push({ p, f, r, score });
      }
    }
    coarse.sort((a, b) => b.score - a.score);
    let best = null;
    for (const c of coarse.slice(0, 60)) {
      let score = 0;
      for (let out = 1; out <= 14; out++) for (let side = -5; side <= 5; side++) if (flat(c.p, c.f, c.r, side, out)) score++;
      if (!best || score > best.score) best = { ...c, score };
    }
    const { p, f, r, score } = best;
    // The stage is flat floor at height 0.
    const at = (side, out) => p.clone().addScaledVector(f, out).addScaledVector(r, side);
    ctx.player.teleport(p.clone(), Math.atan2(-f.x, -f.z));
    window.__stage = { p, f, r, at, score };
    // The free camera: set window.__cam = { pos, at } (vectors) and the frame is drawn from there with no gun.
    const render = ctx.render;
    if (!window.__camHooked) {
      window.__camHooked = true;
      const draw = render.render.bind(render);
      render.render = () => {
        const follow = window.__follow;
        if (follow && window.__cam) {
          // The camera keeps its offset to a man, easing so it does not jerk.
          follow.eased.lerp(follow.man.position, 0.08);
          window.__cam.pos.copy(follow.eased).add(follow.offset);
          // It travels only `reach` metres down the stage (walls stand further on) and from there just keeps looking at him.
          const along = (follow.eased.x - follow.from.x) * f.x + (follow.eased.z - follow.from.z) * f.z;
          if (along > follow.reach) window.__cam.pos.addScaledVector(f, follow.reach - along);
          window.__cam.at.copy(follow.eased);
          window.__cam.at.y += follow.look;
        }
        const c = window.__cam;
        if (c) {
          render.camera.position.copy(c.pos);
          render.camera.lookAt(c.at);
          render.camera.updateMatrixWorld(true);
          render.viewScene.visible = false;
        }
        draw();
      };
    }
    // Any view: from (side, out, height) to (side, out, height) in the stage's own measure.
    window.__view = (from, to) => {
      const a = at(from[0], from[1]);
      a.y += from[2];
      const b = at(to[0], to[1]);
      b.y += to[2];
      window.__cam = { pos: a, at: b };
    };
    // The same, following a man: the offset is (side, out, up) from him in the stage's measure.
    window.__followMan = (man, [side, out, up], look = 0.6, reach = Infinity) => {
      const offset = new V().addScaledVector(r, side).addScaledVector(f, out);
      offset.y = up;
      window.__follow = { man, offset, look, reach, eased: man.position.clone(), from: man.position.clone() };
      window.__cam = { pos: man.position.clone().add(offset), at: man.position.clone() };
    };
    // Side view of a spot `out` metres down the stage, from `side` metres to the right.
    window.__side = (out, side = 6.5, up = 2.1, look = 0.9, along = 0) => {
      const to = at(0, out);
      to.y += look;
      const from = at(side, out + along);
      from.y += up;
      window.__cam = { pos: from, at: to };
    };
    const log = window.__sv = [];
    const t = () => +ctx.time.elapsed.toFixed(2);
    for (const n of ['elite:fire', 'elite:roll', 'elite:foam', 'elite:mercy', 'elite:deserter', 'elite:rescue', 'elite:adapt']) {
      ctx.events.on(n, e => log.push({ t: t(), ev: n.slice(6), what: e.what ?? '', who: e.enemy?.uid ?? 0, id: e.enemy?.id ?? '', other: e.target?.uid ?? e.by?.uid ?? 0, thermal: e.thermal }));
    }
    ctx.events.on('comms:line', l => { if (l.enemy?.id?.startsWith('elite_')) log.push({ t: t(), ev: 'say', id: l.enemy.id, who: l.enemy.uid, text: l.text, key: l.kind }); });
    const sm = ctx.enemies.outpost.commander?.smoke;
    if (sm && debug) {
      const real = sm.pop.bind(sm);
      sm.pop = at => { console.error('SMOKE at ' + at.toArray().map(v => v.toFixed(1)) + ' ' + new Error().stack.split('\n').slice(2, 5).join(' | ')); real(at); };
    }
    if (debug) {
      ctx.events.on('elite:rescue', r => {
        if (r.what !== 'smoke' && r.what !== 'go' && r.what !== 'abort') return;
        const men = ctx.enemies.outpost.elite.soldiers.map(s => `${s.e.id.slice(6)} job=${s.elite.survival.job} down=${s.e.downed} shield=${s.e.shield} broken=${s.e.shieldBroken} cond=${s.injuries.condition} hp=${Math.round(s.e.health)} y=${s.e.position.y.toFixed(1)} at=${s.e.position.x.toFixed(1)},${s.e.position.z.toFixed(1)}`);
        console.error(`RESCUE ${r.what} t=${ctx.time.elapsed.toFixed(2)} | ${men.join(' | ')}`);
      });
    }
    // Everybody here is a scripted actor: squads plan nothing of their own.
    window.__still = () => { for (const q of ctx.enemies.outpost.squads) q.directed = true; };
    // The formation brain (outpost/elite/tactics.ts) held still, so actors stay in frame. The films use it; the checks run
    // with it live.
    window.__holdTactics = () => { for (const m of ctx.enemies.outpost.elite.modules) if (m.composeTeam && m.squadThink) m.update = () => {}; };
    // A man stood where the floor is not the stage's (a ledge, a crate) is moved to the nearest place that is.
    const onFloor = (s, o) => {
      for (let r2 = 0; r2 <= 2.5; r2 += 0.5) for (let k = 0; k < 8; k++) {
        const q = at(s + Math.cos(k * Math.PI / 4) * r2, o + Math.sin(k * Math.PI / 4) * r2);
        const g = nav.groundHeight(q.x, 2, q.z);
        if (!Number.isNaN(g) && Math.abs(g) < 0.15 && [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(([dx, dz]) => Math.abs(nav.groundHeight(q.x + dx, 2, q.z + dz)) < 0.15)) return q;
      }
      return at(s, o);
    };
    window.__onFloor = onFloor;
    window.__deploy = (ids, spots, face = true) => {
      const men = ctx.enemies.outpost.elite.deploy('phalanx', spots.map(([s, o]) => onFloor(s, o)), ids);
      if (face) for (const e of men) e.yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
      window.__still();
      return men;
    };
    window.__soldier = soldierOf;
    window.__sys = () => ctx.enemies.outpost.elite.modules.find(m => 'discipline' in m);
    // An Elite who is the last enemy alive gives up: one spare man far behind the camera, doing nothing.
    window.__spare = () => window.__lab.spawner.place('trooper', at(0, -6), 'off');
  }, [clean, process.env.SV_DEBUG === '1']);
  await sleep(300);
}

export default async function (page, helpers) {
  await stage(page, helpers);
  return page.evaluate(() => ({ score: window.__stage.score, p: window.__stage.p.toArray(), f: window.__stage.f.toArray() }));
}
