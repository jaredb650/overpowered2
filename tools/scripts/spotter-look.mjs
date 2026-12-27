// The spotter drone (enemies/outpost/spotter.ts) as the player sees it, in the real game.
//
//   SPOT=close node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --wait 0 --timeout 280 --script tools/scripts/spotter-look.mjs --out tools/out/<you>/close.png
//
// SPOT: close (the body from four sides, lit by the place it is in), wreck, trace (a whole search with no player to find, its path
// and any wall it came too near), hits (each kind of weapon on one).
const WAIT = () => window.__op2?.game?.state === 'playing';

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 })));
}

/** An empty field with one squad on it that stands where it is put. In the page. */
export const stage = ({ x, y = 0, z, px, py = 0, pz, look = true, calm = true }) => {
  const { ctx } = window.__op2, o = ctx.enemies.outpost, p = ctx.player, v = p.position.clone();
  window.__ctx = ctx; window.__o = o;
  ctx.player.modifiers.invulnerable = true;
  ctx.waves.update = () => {};
  for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
  const yaw = Math.atan2(px - x, pz - z);
  p.teleport(v.set(px, py + 0.1, pz), yaw);
  const at = v.clone().set(x, y, z);
  ctx.world.nav.nearest(at, 4, at);
  o.formSquad(3, at);
  const q = o.squads[o.squads.length - 1];
  const men = [0, 1, 2].map(i => {
    const s = at.clone(); s.x += i * 1.3;
    ctx.world.nav.nearest(s, 3, s);
    return ctx.enemies.spawn('trooper', s);
  });
  if (calm) for (const e of men) e.attacks = [];
  if (look) window.__aim = (tx, ty, tz) => { p.yaw = Math.atan2(p.position.x - tx, p.position.z - tz); p.pitch = Math.atan2(ty - p.eye.y, Math.hypot(tx - p.eye.x, tz - p.eye.z)); };
  return { squad: q.name, radio: q.radioman?.e.uid, at: at.toArray() };
};

export default async function look(page, { sleep, shot }) {
  await page.waitForFunction(WAIT, null, { timeout: 240000 });
  const what = process.env.SPOT ?? 'close', out = {};
  const spot = JSON.parse(process.env.SPOT_AT ?? '{"x":0,"z":0,"px":0,"pz":6}');
  if (what === 'close' || what === 'wreck') {
    out.stage = await page.evaluate(stage, spot);
    await page.evaluate(() => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost;
      o.spotter.launchNow();
      const d = o.spotter.all.find(x => x.alive);
      window.__d = d;
      // Held still in front of the lens: its mind is off, its body is not.
      const eye = ctx.player.eye.clone(), f = ctx.player.forward.clone().setY(0).normalize();
      ctx.player.pitch = 0;
      d.update = () => {
        const p = ctx.player, a = window.__turn ?? 0.6;
        const at = p.eye.clone().addScaledVector(p.forward, window.__far ?? 0.75);
        at.y += window.__lift ?? -0.02;
        const look = p.forward.clone().multiplyScalar(-1).applyAxisAngle(p.position.clone().set(0, 1, 0), window.__cam ?? 0.3);
        look.y -= 0.12; look.normalize();
        d.pos.copy(at); d.show.lamp = window.__lamp ?? false; d.show.spin = window.__spin ?? 1; d.phase = 'search';
        d.rig.setSolid(false);
        d.rig.pose(at, Math.atan2(-p.forward.x, -p.forward.z) + a, window.__pitch ?? 0, 0, look, d.show, ctx.time.dt);
      };
      ctx.viewmodel && (document.querySelector('.hud') ?? {}).style?.setProperty?.('opacity', '0');
    });
    await page.evaluate(() => { const s = window.__op2.ctx.render; if (s.viewScene) s.viewScene.visible = false; });
    for (const [name, set] of Object.entries({
      front: { __turn: 0.6 }, side: { __turn: 1.6, __cam: 0.9 }, back: { __turn: 2.7 },
      under: { __turn: 0.4, __lift: 0.32, __cam: 0, __pitch: -0.3 }, top: { __turn: 0.5, __lift: -0.3, __pitch: 0.1 }, still: { __turn: 0.6, __spin: 0, __lift: -0.1, __pitch: 0 },
    })) {
      await page.evaluate(set => { Object.assign(window, { __lift: -0.02, __cam: 0.3, __pitch: 0, __spin: 1 }, set); }, set);
      await sleep(name === 'still' ? 2500 : 700);
      await shot(name);
    }
  }
  if (what === 'trace') {
    out.stage = await page.evaluate(stage, spot);
    out.trace = await page.evaluate(async seconds => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost;
      const d0 = o.spotter;
      d0.gather = () => 0;
      d0.launchNow();
      const d = d0.all.find(x => x.alive);
      const path = [], tight = [];
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
      const v = d.pos.clone(), w = d.pos.clone();
      const until = performance.now() + seconds * 1000;
      let last = 0, slowest = 0, worst = 0;
      const up = d0.update.bind(d0);
      d0.update = (a, b) => { const t = performance.now(); up(a, b); const ms = performance.now() - t; worst = Math.max(worst, ms); slowest += ms; last++; };
      await new Promise(done => {
        let next = 0;
        const f = now => {
          if (d.phase === 'search') for (const [x, z] of dirs) {
            v.copy(d.pos); w.set(x, 0, z).normalize();
            v.addScaledVector(w, 0.46);
            const hit = ctx.physics.raycast(v, w.negate(), 0.18, 1 | 512);
            if (hit) { tight.push([...d.pos.toArray().map(n => +n.toFixed(2)), x, z, +hit.distance.toFixed(2)]); break; }
          }
          if (now >= next) { next = now + 500; path.push([d.phase, d.layer, ...d.pos.toArray().map(n => +n.toFixed(1)), +d.duckTo.toFixed(2), d.blocked ? 'B' : '', d.place ? '' : 'o']); }
          now < until && d.alive ? requestAnimationFrame(f) : done();
        };
        requestAnimationFrame(f);
      });
      return { places: d0.places.length, sky: d0.places.filter(p => p.sky).length, seen: d0.places.filter(p => p.seen).length, tight: tight.length, tightAt: tight.slice(0, 12), msAvg: +(slowest / last).toFixed(3), msWorst: +worst.toFixed(2), path };
    }, Number(process.env.SPOT_SECONDS ?? 60));
  }
  if (what === 'hits') {
    out.stage = await page.evaluate(stage, spot);
    out.hits = {};
    for (const id of (process.env.SPOT_GUNS ?? 'smg,shotgun,sprig,rocket,quiver,kiln,lance,harrow,stakegun,buzzsaw,sword,knife,fists,grenade').split(',')) {
      const got = await page.evaluate(async id => {
        const { ctx } = window.__op2, sp = ctx.enemies.outpost.spotter, p = ctx.player;
        const wait = s => new Promise(r => { const t = ctx.time.elapsed + s; const f = () => (ctx.time.elapsed >= t ? r() : requestAnimationFrame(f)); f(); });
        sp.reset(); sp.gather = () => 0;
        for (const s of ctx.enemies.outpost.soldiers) s.e.alive = true;
        const melee = ['sword', 'knife', 'fists', 'greatsword', 'flail'].includes(id);
        const blade = melee || id === 'grenade';
        if (id !== 'grenade') { ctx.weapons.give(id); ctx.weapons.switchTo(id); }
        await wait(1.2);
        if (!sp.launchNow()) return 'no launch';
        const d = sp.all.find(x => x.alive);
        await wait(1.4);
        const score = ctx.progression.score;
        const f = p.forward.clone().setY(0).normalize();
        d.fly = () => { d.pos.copy(p.position).addScaledVector(f, melee ? 1.5 : id === 'kiln' ? 3.5 : 7).setY(p.position.y + (melee ? 1.75 : 2.2)); };
        const up = sp.update.bind(sp);
        sp.update = (a, b) => { up(a, b); const t = d.center; p.yaw = Math.atan2(p.position.x - t.x, p.position.z - t.z); p.pitch = Math.atan2(t.y - p.eye.y, Math.hypot(t.x - p.eye.x, t.z - p.eye.z)); };
        await wait(0.5);
        const solid = d.rig.solid;
        if (blade && id === 'grenade') ctx.combat.explode(d.pos.clone().setY(p.position.y + 0.3), { radius: 6, damage: 130, kind: 'grenade', source: 'grenade', team: 'player' });
        const t0 = ctx.time.elapsed; let first = null;
        ctx.input.simulate('fire', true);
        for (let i = 0; i < 40 && d.alive; i++) { await wait(0.08); if (i % 6 === 5) { ctx.input.simulate('fire', false); await wait(0.05); ctx.input.simulate('fire', true); } if (first === null && d.hp < 40) first = +(ctx.time.elapsed - t0).toFixed(2); }
        ctx.input.simulate('fire', false);
        sp.update = up;
        return { solid, hp: +d.hp.toFixed(1), phase: d.phase, first, down: d.alive ? null : +(ctx.time.elapsed - t0).toFixed(2), paid: ctx.progression.score - score, gun: ctx.weapons.current };
      }, id);
      out.hits[id] = got;
    }
  }
  return out;
}
