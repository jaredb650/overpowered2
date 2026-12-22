// Walks The Sump's maps in the real game, several pages in one browser, and writes down what happened: every line as it goes on air,
// with the player's place, the men standing and how far off they are, and the enemies up; every man or enemy who turned up or
// vanished where the player could see it; every time the walk stuck. It walks with the player's own keys along each map's ROUTE and
// shoots what it can see. Where it had to move itself it writes CHEAT.
//
//   RUNS=fast:sump,fast:sump_works,slow:sump_deep node tools/shot.mjs --port <yours> --url /credits.txt --wait 0 --timeout 900 \
//     --script tools/scripts/sump-walk.mjs --out tools/out/<you>/walk.png
//
// `fast` never stops and kills three a second; `slow` stands 12 s at each turn of the way and kills one every two seconds; `play` is
// between them and takes its time over a boss. A run ends when its map does. The page a handoff leads to is photographed from the
// curtain to the first frame of play. THROUGH lines at the end: where a man, an enemy or the player stood inside drawn scenery. &beat= starts later: RUNS=fast:sump_works@drop_shaft. SKIP=1 skips the Lip's film with the player's key; RECORD=1 films the run, 1280x720, to <run>.mp4.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RUNS = (process.env.RUNS ?? 'fast:sump,fast:sump_works,fast:sump_deep,fast:sump_kettle').split(',').map(r => {
  const [pace, rest] = r.split(':'), [contract, beat] = rest.split('@');
  return { pace, contract, beat, name: r.replace(/[:@]/g, '-') };
});
const LIMIT = Number(process.env.LIMIT ?? 600);
const SKIP = process.env.SKIP === '1', RECORD = process.env.RECORD === '1';
const SIZE = RECORD ? { width: 1280, height: 720 } : { width: 640, height: 360 };

/** Runs in the page. */
async function driver({ pace, contract, skip }) {
  const op = window.__op2, c = op.ctx, runner = op.campaign.runner, host = op.campaign.host;
  const map = { sump: 'Rim', sump_works: 'Works', sump_deep: 'Deep', sump_kettle: 'Kettle' }[contract];
  const plan = await import(`/src/world/map/sump${map}/plan.ts`);
  const { Route } = await import('/src/enemies/outpost/routes.ts');
  const { watched } = await import('/src/campaign/keepUp.ts');
  const V3 = c.player.position.constructor, P = c.player;
  const fast = pace === 'fast';
  const who = { fast: { dawdle: 0, kill: 3, boss: 260 }, play: { dawdle: 1.5, kill: 1.2, boss: 20 }, slow: { dawdle: 12, kill: 0.5, boss: 60 } }[pace];
  const paths = Object.fromEntries(plan.ROUTE.map(r => [r.section, r.path.map(p => [...p])]));
  // Down the stairs, not over the gap in the ramp: the walls are for a player.
  if (paths.drop_shaft) paths.drop_shaft = [[-38, 0, -30], [-48, 0, -30], paths.drop_shaft.at(-3), paths.drop_shaft.at(-1)];
  if (paths.seraphim_hack) paths.seraphim_hack = [];
  const n1 = v => Math.round(v * 10) / 10;
  const now = () => c.time.elapsed;
  const t0 = now();
  const foes = () => {
    const tags = {};
    for (const e of c.enemies.alive) {
      const tag = host.tagOf.get(e.uid) ?? '?', d = Math.round(e.position.distanceTo(P.position));
      const t = (tags[tag] ??= [0, d]);
      t[0]++;
      t[1] = Math.min(t[1], d);
    }
    return Object.entries(tags).map(([tag, [n, d]]) => `${tag}x${n}@${d}m`).join(' ') || 'none';
  };
  const men = () => {
    const list = c.allies?.allies ?? [], up = list.filter(a => a.state === 'up').length;
    return `${up}up/${list.length}[${list.map(a => `${a.type.slice(0, 2)}${a.state === 'up' ? '' : a.state}${a.order === 'post' ? '*' : ''}${Math.round(a.body.position.distanceTo(P.position))}`).join(' ')}]`;
  };
  const log = s => console.log(`[walk] ${(now() - t0).toFixed(1).padStart(6)} ${(runner.beat?.id ?? '').padEnd(15)} ${s}`);
  const where = () => `at ${n1(P.position.x)},${n1(P.position.y)},${n1(P.position.z)}`;
  const short = id => id.replace('mission.sump.', '');
  const speak = host.speak.bind(host);
  host.speak = (line, done) => {
    log(`SAY   ${short(line.id)} | ${where()} | men ${men()} | foes ${foes()}`);
    const t = now();
    speak(line, () => { log(`      end ${short(line.id)} after ${(now() - t).toFixed(1)}`); done(); });
  };
  const hush = host.hush.bind(host);
  host.hush = () => { if (runner.onAir) log(`CUT   ${short(runner.onAir.line.id)}`); hush(); };
  const film = host.cutscene.bind(host);
  host.cutscene = (id, scene, done, from) => {
    log(`film  ${id} | men ${men()}`);
    const t = now();
    film(id, scene, skipped => { log(`film  ${id} over after ${(now() - t).toFixed(1)}${skipped ? ', skipped' : ''}`); done(skipped); }, from);
  };
  const rack = host.rack.bind(host);
  host.rack = (weapon, ...rest) => { log(`rack  ${weapon} | has ${[...c.weapons.owned].join(' ')}`); rack(weapon, ...rest); };
  const banner = host.banner.bind(host);
  host.banner = (a, b) => { log(`banner ${a} / ${b ?? ''} | men ${men()}`); banner(a, b); };
  const signal = runner.signal.bind(runner);
  runner.signal = s => { log(`      * ${s}`); signal(s); };
  const down = c.input.simulate.bind(c.input);
  const die = P.die.bind(P);
  P.die = source => { log(`DIED  of ${source} ${where()}`); die(source); };
  const stop = () => { for (const k of ['forward', 'jump', 'dash', 'slide']) down(k, false); };

  // Every quarter metre anyone stood on, and afterwards what of the drawn world is there between his shins and his chest.
  const stood = new Map(), CELL = 0.25;
  const mark = (p, kind) => {
    const x = Math.round(p.x / CELL), z = Math.round(p.z / CELL), key = `${x},${z}`, list = stood.get(key) ?? stood.set(key, []).get(key);
    if (!list.some(m => m.kind === kind && Math.abs(m.y - p.y) < 0.4)) list.push({ x: x * CELL, y: p.y, z: z * CELL, kind });
  };
  const through = THREE => {
    const box = new THREE.Box3(), tri = new THREE.Triangle(), m4 = new THREE.Matrix4(), hits = new Map(), v = [tri.a, tri.b, tri.c];
    c.world.group.updateMatrixWorld(true);
    c.world.group.traverseVisible(o => {
      if (!o.isMesh || !o.geometry.attributes.position || [o.material].flat().every(m => m.transparent)) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
      for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
        m4.copy(o.matrixWorld);
        if (o.isInstancedMesh) { const i4 = new THREE.Matrix4(); o.getMatrixAt(k, i4); m4.multiply(i4); }
        for (let i = 0; i < n; i += 3) {
          for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(m4);
          const x1 = Math.max(tri.a.x, tri.b.x, tri.c.x), x0 = Math.min(tri.a.x, tri.b.x, tri.c.x), z1 = Math.max(tri.a.z, tri.b.z, tri.c.z), z0 = Math.min(tri.a.z, tri.b.z, tri.c.z);
          if ((x1 - x0) * (z1 - z0) > 400) continue;
          const y1 = Math.max(tri.a.y, tri.b.y, tri.c.y), y0 = Math.min(tri.a.y, tri.b.y, tri.c.y);
          for (let x = Math.round((x0 - 0.1) / CELL); x <= Math.round((x1 + 0.1) / CELL); x++) for (let z = Math.round((z0 - 0.1) / CELL); z <= Math.round((z1 + 0.1) / CELL); z++) {
            for (const s of stood.get(`${x},${z}`) ?? []) {
              if (y1 < s.y + 0.5 || y0 > s.y + 1.4) continue;
              box.min.set(s.x - 0.1, s.y + 0.5, s.z - 0.1);
              box.max.set(s.x + 0.1, s.y + 1.4, s.z + 0.1);
              if (!box.intersectsTriangle(tri)) continue;
              const what = [o.name || o.parent?.name, [o.material].flat()[0].name].filter(Boolean).join('/') || 'unnamed';
              const id = `${s.kind} ${what}`, spots = hits.get(id) ?? hits.set(id, new Set()).get(id);
              spots.add(`${s.x},${s.y.toFixed(1)},${s.z}`);
            }
          }
        }
      }
    });
    log(`THROUGH ${stood.size} spots stood on, ${hits.size} kinds of thing there`);
    for (const [id, spots] of [...hits].sort((p, q) => q[1].size - p[1].size)) log(`THROUGH ${id}: ${spots.size} at ${[...spots].filter((_, i) => i % Math.ceil(spots.size / 12) === 0).join(' ')}`);
  };
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => null);
  let checked = false;
  const check = () => { if (!checked) { checked = true; if (THREE) through(THREE); else log('THROUGH not checked: no three'); } };
  addEventListener('beforeunload', check);

  const route = new Route(), dir = new V3(), a = new V3(), b = new V3();
  let beat = '', path = [], point = 0, wait = 0, leg = 0, legs = 0, replan = 0, kill = 0, idle = 0, was = P.position.clone(), moved = now();
  let told = now(), last = now(), objective = '', doors = '', goalOf = null, tried = 0, target = '', aimAt = 0, dead = 0;
  const seenMen = new Map(), seenFoes = new Map();
  const clear = p => {
    dir.copy(p).sub(P.eye);
    const far = dir.length();
    const hit = c.physics.raycast(P.eye, dir.normalize(), far);
    return !hit || hit.distance > far - 1;
  };
  const shoot = (p, damage) => {
    dir.copy(p).sub(P.eye).normalize();
    return c.combat.fireRay(P.eye.clone(), dir.clone(), { source: 'harrow', damage, team: 'player', type: 'bullet', force: 1, tracer: 'bullet' });
  };
  const face = p => {
    dir.copy(p).sub(P.eye).normalize();
    P.yaw = Math.atan2(-dir.x, -dir.z);
    P.pitch = Math.asin(dir.y);
  };
  /** One frame of walking. True on arrival. */
  const walk = (to, within, dt) => {
    const p = P.position;
    if (Math.hypot(to[0] - p.x, to[2] - p.z) < within && Math.abs(to[1] - p.y) < (beat === 'extraction' ? 0.6 : 2.5)) { down('forward', false); return true; }
    if (goalOf !== to || (replan -= dt) <= 0) {
      goalOf = to;
      replan = 1.2;
      leg = 1;
      legs = (c.enemies.outpost?.routes ?? c.allies?.routes)?.find(a.copy(p).setY(p.y + 0.1), b.set(to[0], to[1] + 0.1, to[2]), route) ? route.count : 0;
    }
    while (leg < legs && Math.hypot(route.x[leg] - p.x, route.z[leg] - p.z) < 0.9) leg++;
    // Up a rib or off a ledge with jumps; down off anything he caught hold of on the way.
    const up = to[1] > p.y + 0.8;
    const leap = to === path.at(-1) && beat === 'extraction';
    down('jump', leap ? p.z < 25 && now() % 0.7 < 0.3 : up && now() % 0.5 < 0.2);
    down('slide', P.hanging && !up && now() % 0.5 < 0.2);
    const x = leg < legs ? route.x[leg] : to[0], z = leg < legs ? route.z[leg] : to[2];
    P.yaw = Math.atan2(-(x - p.x), -(z - p.z));
    P.pitch = 0;
    down('forward', true);
    down('dash', fast && now() % 1.4 < 0.1 && Math.hypot(x - p.x, z - p.z) > 5);
    return false;
  };
  const kettle = () => {
    // The boss's marked part, from a place on the floor or the terrace that sees it.
    const all = op.sump.targets?.targets, id = all && [...all.keys()].find(k => all.get(k).marker && !all.get(k).marker.hidden);
    if (!id) return;
    const p = all.get(id).point;
    // Again if it has been a while: he may have been knocked under what he is shooting at.
    if (id !== target || now() > aimAt + 6) {
      target = id;
      aimAt = now() + (fast ? 0.7 : 6);
      const at = id.startsWith('maw') ? p.clone().setY(0).normalize().multiplyScalar(17).setY(0.2)
        : id.startsWith('arm') ? new V3(id[3] === 'L' ? -14 : 14, 0.1, 12)
        : id.startsWith('lid') ? p.clone().setY(0).normalize().multiplyScalar(30).setY(12.15) : new V3(0, 12.08, 30);
      P.teleport(at);
      log(`      aim ${id}`);
    }
    face(p);
    const struck = op.sump.remainder.getHudState().airstrikesLanded > 0;
    if (now() > aimAt && (id !== 'core' || struck)) shoot(p, who.boss * 6 * 0.12);
  };

  const step = () => {
    window.__walk = requestAnimationFrame(step);
    const t = now(), dt = t - last;
    last = t;
    P.health = P.maxHealth = 1e5;
    if (runner.state === 'won') check();
    if (runner.state !== 'running' || dt <= 0) return;
    const d = runner.describe();
    if (runner.beat && runner.beat.id !== beat) {
      beat = runner.beat.id;
      // On through the door at the end of it, into the next section.
      path = [...(paths[beat] ?? [])];
      const next = plan.ROUTE[plan.ROUTE.findIndex(r => r.section === beat) + 1];
      if (beat === 'extraction') path = path.slice(0, 5);
      if (path.length && next) path.push([...next.path[0]]);
      point = 0;
      wait = who.dawdle;
      log(`==== ${beat} | ${where()} | men ${men()} | foes ${foes()}`);
    }
    const o = d.objectives.filter(s => s.startsWith('[ ]')).join(' + ');
    if (o !== objective) log(`goal  ${objective = o}`);
    const ds = JSON.stringify(d.doors);
    if (ds !== doors) { doors = ds; log(`doors ${ds} ${where()}`); }

    // Who turned up, jumped or went, in sight.
    const here = new Set();
    for (const m of c.allies?.allies ?? []) {
      here.add(m);
      const old = seenMen.get(m), p = m.body.position;
      if (!old) { if (watched(c, p) && !host.film.playing) log(`POP   ${m.type} turned up in view ${n1(p.distanceTo(P.position))} m off`); }
      else if (old.distanceTo(p) > 2.5) log(`moved ${m.type} ${n1(old.distanceTo(p))} m to ${n1(p.distanceTo(P.position))} m off${watched(c, p) || watched(c, old) ? ' POP in view' : ''}`);
      seenMen.set(m, (old ?? new V3()).copy(p));
      if (m.state === 'up') mark(p, 'squad');
      m.wasState = m.state;
    }
    for (const [m, p] of seenMen) if (!here.has(m)) {
      seenMen.delete(m);
      log(`gone  ${m.type} (${m.wasState}) ${n1(p.distanceTo(P.position))} m off${watched(c, p) ? ', in view' : ''}`);
    }
    here.clear();
    for (const e of c.enemies.alive) {
      here.add(e);
      const old = seenFoes.get(e);
      if (!old && !host.film.playing) {
        const far = e.position.distanceTo(P.position), seen = watched(c, e.position, undefined, 0.6);
        if (far < 7 || (seen && far < 40)) log(`spawn ${e.type ?? e.id} ${host.tagOf.get(e.uid) ?? ''} ${n1(far)} m off${seen ? ' in view' : ''}`);
      }
      seenFoes.set(e, (old ?? new V3()).copy(e.position));
      if (!e.isBoss) mark(e.position, 'enemy');
      e.lastHp = e.health;
    }
    for (const [e, p] of seenFoes) if (!here.has(e)) {
      seenFoes.delete(e);
      if (e.lastHp > 0 && e.health > 0) log(`swept ${e.type ?? e.id} ${n1(p.distanceTo(P.position))} m off${watched(c, p) ? ' POP in view' : ''}`);
    }

    if (P.position.distanceTo(was) > 1.2) { was.copy(P.position); moved = t; }
    if (skip && beat === 'lip_juggernaut') down('interact', host.film.playing && t % 0.4 < 0.2);
    if (host.film.playing || P.parked) { moved = t; stop(); return; }
    if (beat === 'remainder_boss' && op.sump.remainder && P.position.z < 33) { stop(); kettle(); moved = t; return; }
    if (beat === 'seraphim_hack' && !fast && !window.__held && d.radio && (idle += dt) > 20) { window.__held = true; down('interact', true); log('hold  interact'); }
    if (beat === 'extraction') down('interact', false);

    if (t - told > 20) {
      told = t;
      log(`still ${where()} | men ${men()} | ${c.enemies.alive.slice(0, 5).map(e => `${host.tagOf.get(e.uid) ?? e.id} hp${Math.round(e.health)} at ${n1(e.position.x)},${n1(e.position.y)},${n1(e.position.z)}${clear(e.center) ? ' clear' : ''}`).join('; ')} | left ${JSON.stringify(d.tags)}`);
    }
    // Fight.
    const winch = op.sump.misprint?.getOpenWinch?.();
    let near = null, best = 1e9;
    for (const e of c.enemies.alive) {
      const far = e.position.distanceTo(P.position), s = far + (clear(e.center) ? 0 : 1000);
      if (s < best) { best = s; near = e; }
    }
    kill += dt * who.kill;
    if (winch) { if ((aimAt += dt) > (fast ? 0.5 : 4)) shoot(op.sump.targets.targets.get(winch).point, who.boss * 0.4); }
    else {
      aimAt = 0;
      if (near && best < (fast ? 35 : 45)) {
        if (near.isBoss) shoot(near.char.bones[2].getWorldPosition(a), who.boss * dt * 8);
        else if (kill > 1) { kill = 0; shoot(near.center, 900); }
      }
    }
    kill = Math.min(kill, 1.2);
    // Walk.
    if ((wait -= dt) > 0) { stop(); moved = t; if (near && best < 100) face(near.center); return; }
    const fighting = near && !near.isBoss && best < 100 && !fast && beat !== 'drop_shaft';
    if (fighting) { stop(); face(near.center); moved = t; return; }
    const rack = (beat === 'the_cage' || !fast) && host.racks.racks.find(r => r.mesh.position.distanceTo(P.position) < 14);
    if (rack && t - moved < 6) { walk([rack.mesh.position.x, rack.mesh.position.y - 0.9, rack.mesh.position.z], 0.5, dt); return; }
    // Fell short of the ramp: up the rib again.
    if (beat === 'extraction' && point > 1 && P.position.y < 8 && P.grounded) { log(`missed the ramp ${where()}`); point = 0; }
    const goal = path[point];
    if (goal && !walk(goal, 1.6, dt)) {
      if (t - moved < 5) { if (near && t - moved > 1.2 && !P.hanging) { stop(); face(near.center); } return; }
      // Something to shoot first, or a shut door.
      if (near) { walk([near.position.x, near.position.y, near.position.z], 5, dt); if (t - moved < 14) return; }
      if (t - moved > 25) { log(`CHEAT stuck ${where()}, on to ${goal} | leg ${leg}/${legs}${c.enemies.outpost ?? c.allies?.routes ? '' : ', no routes here'}`); P.teleport(new V3(goal[0], goal[1] + 0.15, goal[2])); moved = t; }
      return;
    }
    if (goal) { if (beat === 'extraction') log(`      point ${point} ${where()}`); point++; wait = who.dawdle; moved = t; return; }
    if (near && best >= 35) walk([near.position.x, near.position.y, near.position.z], 5, dt);
    else stop();
    if (!near && !runner.onAir) { if ((dead += dt) > 6) { log(`IDLE  6 s with nothing on: ${objective}`); dead = 0; } } else dead = 0;
  };
  step();
  log(`start ${contract} ${pace}`);
}

export default async function walk(page, { sleep, outDir }) {
  const base = new URL(page.url()).origin;
  const browser = page.context().browser();
  const results = await Promise.all(RUNS.map(async (run, i) => {
    await sleep(i * 1500);
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, ...(RECORD && { recordVideo: { dir: join(outDir, 'raw'), size: SIZE } }) });
    const p = await context.newPage();
    const text = [], errors = [];
    p.on('console', m => { const s = m.text(); if (s.startsWith('[walk] ')) text.push(s.slice(7)); else if (m.type() === 'error') errors.push(s.slice(0, 300)); });
    p.on('pageerror', e => errors.push(String(e.stack ?? e).slice(0, 600)));
    const snap = name => p.screenshot({ path: join(outDir, `${run.name}-${name}.png`), timeout: 9000 }).catch(() => {});
    const save = () => writeFileSync(join(outDir, `${run.name}.log`), [...text, ...errors.map(e => 'ERROR ' + e)].join('\n'));
    try {
      await p.goto(`${base}/?contract=${run.contract}&autostart=1${run.beat ? `&beat=${run.beat}` : ''}`, { waitUntil: 'load', timeout: 90000 });
      await p.waitForFunction(() => window.__op2?.campaign?.runner.beat && window.__op2.sump && window.__op2.game.state === 'playing', null, { timeout: 120000 });
      await p.evaluate(driver, { ...run, skip: SKIP });
      const until = Date.now() + LIMIT * 1000;
      let state = 'running';
      while (Date.now() < until && state === 'running') {
        await sleep(200);
        state = await p.evaluate(() => (window.__op2?.campaign ? window.__op2.campaign.runner.state : 'left')).catch(() => 'left');
        if (state === 'down') state = 'running';
        save();
      }
      text.push(`END   ${state}`);
      save();
      if (state === 'running') { await snap('timeout'); return { run: run.name, state, errors: errors.length }; }
      if (run.contract === 'sump_kettle') { await sleep(4000); await snap('complete'); return { run: run.name, state, errors: errors.length }; }
      // Across the handoff.
      for (let k = 0; k < 12; k++) { await snap(`handoff${String(k).padStart(2, '0')}`); await sleep(500); }
      await p.waitForFunction(() => window.__op2?.game?.state === 'menu', null, { timeout: 90000 }).catch(() => text.push('no splash'));
      await sleep(1500);
      await snap('splash');
      text.push('SPLASH ' + await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 500)));
      await p.mouse.click(320, 180);
      await p.waitForFunction(() => window.__op2.campaign?.runner.beat && window.__op2.game.state === 'playing', null, { timeout: 60000 });
      await sleep(2500);
      await snap('next');
      text.push('NEXT  ' + await p.evaluate(() => JSON.stringify({ ...window.__op2.campaign.runner.describe(), guns: [...window.__op2.ctx.weapons.owned], men: window.__op2.ctx.allies.allies.length })));
      return { run: run.name, state, errors: errors.length };
    } catch (e) {
      text.push('FAILED ' + String(e).slice(0, 400));
      await snap('failed');
      return { run: run.name, failed: String(e).slice(0, 200) };
    } finally {
      save();
      const video = p.video();
      await context.close().catch(() => {});
      if (video) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', await video.path(), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', join(outDir, `${run.name}.mp4`)]);
    }
  }));
  return results;
}
