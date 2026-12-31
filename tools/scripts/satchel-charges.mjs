// The satchel's charge mods at work on the Test Range, thrown by the real weapon. A clip with sound of each:
//   SATCHEL_SCENE=mine|claymore|trip|shaped|hull|tank|ied TMPDIR=/tmp node tools/clip.mjs --port <yours> --url "/?map=range&dev=1" \
//     --script tools/scripts/satchel-charges.mjs --seconds 6 --out tools/out/satchel/mine.mp4
//   mine: a patrol walks over one. claymore: six men in front of one, right click. trip: a man walks up to one by himself.
//   shaped: a beam across a patrol's beat. hull: one stuck on a parked tank, right click. tank: a tank drives over a mine.
//   ied: planted by hand, then the phone, the aerial and the call, with ten men round it.
//   SATCHEL_MOD=<id> puts another charge in the same scene ('' the plain satchel). SATCHEL_READ=1 through shot.mjs: plays it out and returns the numbers.
const scene = process.env.SATCHEL_SCENE ?? 'mine';
const MOD = process.env.SATCHEL_MOD ?? { mine: 'satchelMine', claymore: 'satchelClaymore', trip: 'satchelClaymore', shaped: 'satchelShaped', hull: 'satchelShaped', tank: 'satchelTankMine', ied: 'satchelIed' }[scene];

export default async function setup(page, h) {
  // The range starts by itself; any other map waits at the menu.
  if (process.env.SATCHEL_AT) {
    await page.waitForFunction(() => !!window.__lab && !!window.__op2?.game, null, { timeout: 60000 });
    await page.evaluate(() => { if (window.__op2.game.state !== 'playing') window.__op2.game.setState('playing'); });
    await h.sleep(1500);
  }
  for (let i = 0; i < 100 && !(await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')); i++) await h.sleep(100);
  await page.evaluate(mod => {
    const { ctx } = window.__op2;
    ctx.progression.driveables.clear();
    ctx.player.modifiers.invulnerable = true;
    ctx.weapons.give('satchel');
    if (mod) { ctx.weapons.grantMod(mod); ctx.weapons.fitMod(mod, true); }
    ctx.weapons.switchTo('satchel');
    const s = window.__sat = { blasts: [], men: [], kills: [] };
    ctx.events.on('enemy:killed', e => s.kills.push(e.damage.source));
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (at, spec) => { if (spec.source.startsWith('satchel')) s.before ??= s.men.map(e => [e.alive, ...e.position.toArray().map(n => +n.toFixed(1))]); if (spec.source.startsWith('satchel')) s.blasts.push([spec.source, ...at.toArray().map(n => +n.toFixed(2))]); explode(at, spec); };
    // What going off costs: the whole of it, and of that the rays; and the longest frames after.
    s.cost = { fire: 0, rays: 0, frames: [] };
    const detonate = ctx.combat.projectiles.explode.bind(ctx.combat.projectiles), ray = ctx.combat.fireRay.bind(ctx.combat);
    ctx.combat.fireRay = (...a) => { const t = performance.now(), r = ray(...a); s.cost.rays += performance.now() - t; return r; };
    ctx.combat.projectiles.explode = (...a) => { const t = performance.now(); detonate(...a); s.cost.fire += performance.now() - t; let last = t, n = 0; const f = now => { s.cost.frames.push(Math.round(now - last)); last = now; if (++n < 40) requestAnimationFrame(f); }; requestAnimationFrame(f); };
    s.look = (px, pz, tx, ty, tz) => {
      const { player } = ctx;
      player.teleport(player.position.clone().set(px, 0, pz));
      const dx = tx - px, dy = ty - 1.6, dz = tz - pz;
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    };
    s.man = (x, z, how = 'off', id = 'trooper') => { const e = window.__lab.spawner.place(id, ctx.player.position.clone().set(x, 0, z), how); if (e) s.men.push(e); return e; };
  }, MOD);
  await h.sleep(500);
  const look = (...a) => page.evaluate(v => window.__sat.look(...v), a);
  const tap = async action => {
    await page.evaluate(a => window.__op2.ctx.input.simulate(a, true), action);
    await h.sleep(60);
    await page.evaluate(a => window.__op2.ctx.input.simulate(a, false), action);
  };
  /** One laid at x, z, thrown from `from` metres down the lane of it. */
  const lay = async (x, z, from = 2.2) => { await look(x, z + from, x, 0, z + 0.35); await h.sleep(120); await tap('fire'); await h.sleep(1300); };
  if (scene === 'mine') {
    await lay(1.5, 2);
    await look(0.6, 7.5, 1, 0.8, 2);
  } else if (scene === 'claymore' || scene === 'trip') {
    await lay(0, 4);
    await look(1.1, 7, 0, 0.9, 0);
    if (scene === 'claymore') for (let i = 0; i < 6; i++) await page.evaluate(([x, z]) => window.__sat.man(x, z), [(i % 3) * 1.8 - 1.8, -3 - Math.floor(i / 3) * 3]);
  } else if (scene === 'shaped') {
    // On a wall at the side of the lane, so the beam crosses it.
    const wall = await page.evaluate(() => {
      const { ctx } = window.__op2, o = ctx.player.position.clone(), d = o.clone();
      let best = null;
      for (let z = 12; z > -40; z -= 2) for (const s of [-1, 1]) {
        const hit = ctx.physics.raycast(o.set(0, 1.1, z), d.set(s, 0, 0), 40, 0xffffffff), over = ctx.physics.raycast(o.set(0, 2.6, z), d, 40, 0xffffffff);
        if (hit && over && Math.abs(hit.distance - over.distance) < 0.1 && hit.distance > 9.5 && Math.abs(hit.normal.x) > 0.95 && (!best || hit.distance < best.d)) best = { d: hit.distance, x: hit.point.x, z, s };
      }
      return best;
    });
    if (!wall) throw new Error('no wall by the lane');
    await page.evaluate(w => { window.__sat.wall = w; }, wall);
    await look(wall.x - wall.s * 3, wall.z, wall.x, 1.0, wall.z);
    await h.sleep(120);
    await tap('fire');
    await h.sleep(1200);
    await look(wall.x - wall.s * 6, wall.z + 7, wall.x - wall.s * 6, 1, wall.z);
  } else if (scene === 'hull' || scene === 'tank') {
    if (scene === 'hull') {
      await page.evaluate(() => { const { ctx } = window.__op2; window.__lab.spawner.groundAt('tank', ctx.player.position.clone().set(0, 0, -2), 'off', ctx.player.position.clone().set(0, 0, -2)); });
      await h.sleep(600);
      await look(0, 6, 0, 0.9, -2);
      await h.sleep(120);
      await tap('fire');
      await h.sleep(900);
      await look(5, 9, 0, 1, -2);
    } else {
      await lay(0, -4);
      await look(7, 7, 0, 0.8, -6);
    }
  }
  if (scene === 'ied' && process.env.SATCHEL_AT) {
    // On another map: where the player starts there, or at x,z.
    const [x, z] = process.env.SATCHEL_AT.split(',').map(Number);
    await look(x, z + 2, x, 0, z);
    await page.evaluate(([x, z]) => { for (let i = 0; i < 10; i++) window.__sat.man(x + ((i * 37) % 11) - 5, z - 4 - ((i * 23) % 9)); }, [x, z]);
  } else if (scene === 'ied') {
    await look(0, 3, 0, 0, 0.9);
    await page.evaluate(() => { for (let i = 0; i < 10; i++) window.__sat.man(((i * 37) % 11) - 5, -4 - ((i * 23) % 9)); });
  }
  await h.sleep(300);
  if (process.env.SATCHEL_READ) {
    await during(page, h);
    await h.sleep(Number(process.env.SATCHEL_FOR ?? 7000));
    // SATCHEL_AGAIN=1: the IED or the claymore a second time, once everything it needs has been drawn before.
    if (process.env.SATCHEL_AGAIN) {
      if (scene === 'claymore') { await lay(0, 4); await look(1.1, 7, 0, 0.9, 0); } else await look(0, 3, 0, 0, 0.9);
      await page.evaluate(() => { window.__sat.cost.frames.length = 0; for (let i = 0; i < 10; i++) window.__sat.man(((i * 37) % 11) - 5, -4 - ((i * 23) % 9)); });
      await h.sleep(3000);
      await during(page, h);
      await h.sleep(3500);
    }
    return page.evaluate(() => {
      const { ctx } = window.__op2, s = window.__sat;
      return { from: s.from, cost: { ...s.cost, frames: s.cost.frames.join(' ') }, blasts: s.blasts, before: s.before, beam: ctx.combat.projectiles.active.filter(p => p.charge === 'shaped').map(p => [p.tripLen, p.tripArmed, ...p.velocity.toArray(), ...p.tripEnd.toArray().map(n => +n.toFixed(1))]), kills: s.kills, alive: s.men.map(e => e.alive), health: s.men.map(e => [+e.health.toFixed(0), e.armor, e.mode, e.dying ? 1 : 0, e.downed ? 1 : 0, e.outOfIt ? 1 : 0]), men: s.men.map(e => e.position.toArray().map(n => +n.toFixed(1))), tankAt: ctx.enemies.vehicles.live.map(v => v.position.toArray().map(n => +n.toFixed(1))), vehicles: ctx.enemies.vehicles.live.map(v => [v.def.kind, v.alive, +v.health.toFixed(0)]), left: ctx.combat.projectiles.active.filter(p => p.charge).map(p => [p.charge, p.resting, p.inward, ...p.position.toArray().map(n => +n.toFixed(2))]), mode: ctx.weapons.ammoMode, ammo: { ...ctx.weapons.ammo('satchel') } };
    });
  }
}

export async function during(page, h) {
  if (scene === 'claymore' || scene === 'hull') {
    await h.sleep(900);
    await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
    await h.sleep(60);
    await page.evaluate(() => window.__op2.ctx.input.simulate('aim', false));
    return;
  }
  if (scene === 'ied') {
    const press = async (a, ms) => { await page.evaluate(v => window.__op2.ctx.input.simulate(v, true), a); await h.sleep(ms); await page.evaluate(v => window.__op2.ctx.input.simulate(v, false), a); };
    await press('fire', 1750);
    // Back off to where it can be watched from.
    await page.evaluate(far => {
      // As far off as the map has open ground, up to `far` (the range has 24 m, which is inside the fireball): SATCHEL_FAR, on a bigger map.
      const { ctx } = window.__op2, p = ctx.combat.projectiles.active.find(q => q.charge === 'ied').position, o = p.clone(), d = p.clone();
      let best = { d: 0, x: p.x, z: p.z + 20, y: p.y };
      for (let a = 0; a < 64; a++) {
        d.set(Math.cos(a / 64 * Math.PI * 2), 0, Math.sin(a / 64 * Math.PI * 2));
        const free = Math.min(ctx.physics.raycast(o.copy(p).setY(p.y + 1.6), d, 400, 0xffffffff)?.distance ?? 400, ctx.physics.raycast(o.copy(p).setY(p.y + 5), d, 400, 0xffffffff)?.distance ?? 400);
        const r = Math.min(far, free - 2), g = ctx.physics.raycast(o.copy(p).addScaledVector(d, r).setY(p.y + 4), d.clone().set(0, -1, 0), 12, 0xffffffff);
        if (g && r > best.d) best = { d: r, x: p.x + d.x * r, z: p.z + d.z * r, y: g.point.y };
      }
      window.__sat.look(best.x, best.z, p.x, 5, p.z);
      window.__sat.from = best.d;
      ctx.player.teleport(ctx.player.position.clone().setY(best.y));
    }, Number(process.env.SATCHEL_FAR ?? 24));
    await h.sleep(900);
    await press('aim', 60);
    await h.sleep(1000);
    await press('aim', 60);
    return;
  }
  await page.evaluate(what => {
    const { ctx } = window.__op2, s = window.__sat;
    const at = (x, z) => ctx.player.position.clone().set(x, 0, z);
    if (what === 'mine') { s.man(0, 2, 'patrol'); s.man(0.6, 0.4, 'patrol'); }
    if (what === 'trip') s.man(0, 0.5, 'patrol');
    if (what === 'shaped') { const w = s.wall; for (const d of [6, 8.5]) s.man(w.x - w.s * d, w.z, 'patrol'); }
    if (what === 'tank') window.__lab.spawner.groundAt('tank', at(0, -26), 'on', at(0, 3));
  }, scene);
}
