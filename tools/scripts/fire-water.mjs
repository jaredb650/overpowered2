// Fire against water in the real Office: furniture that burns, sprinklers that go off, coolers, extinguishers, and what men on fire do.
//
//   FW=desks node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/fire-water.mjs --out tools/out/<you>/x.png --wait 500 --timeout 240
// FW: desks, cooler, cloud, men (counts what twenty burning men do near a running sprinkler), foam, fountain. Several with commas.
const sleepIn = (page, s) => page.evaluate(s => new Promise(done => { const { ctx } = window.__op2, t = ctx.time.elapsed; const f = () => (ctx.time.elapsed - t >= s ? done() : requestAnimationFrame(f)); f(); }), s);

const setup = page => page.evaluate(() => {
  const { ctx } = window.__op2, p = ctx.player, o = ctx.world.objects;
  ctx.waves.update = () => {};
  const clear = () => { for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw ? ctx.enemies.withdraw(e) : ctx.enemies.despawn?.(e); };
  clear();
  p.modifiers.invulnerable = true;
  ctx.weapons.modifiers.bottomlessMag = true;
  const V = (x, y, z) => p.position.clone().set(x, y, z);
  const face = (x, y, z) => { p.yaw = Math.atan2(-(x - p.eye.x), -(z - p.eye.z)); p.pitch = Math.atan2(y - p.eye.y, Math.hypot(x - p.eye.x, z - p.eye.z)); };
  const go = (at, look) => { p.teleport(V(at[0], at[1] + 0.1, at[2]), 0); return new Promise(r => setTimeout(() => { face(...look); r(); }, 250)); };
  const gun = id => { ctx.weapons.give(id); ctx.weapons.switchTo(id); };
  const man = (x, y, z, id = 'trooper') => { const at = V(x, y, z); ctx.world.nav.nearest(at, 5, at); return ctx.enemies.spawn(id, at); };
  const head = (x, y, z) => o.props.parts.parts.filter(q => q.spec.leak === 'sprinkler' && q.c.y > y + 2 && q.c.y < y + 4.5).sort((a, b) => Math.hypot(a.c.x - x, a.c.z - z) - Math.hypot(b.c.x - x, b.c.z - z))[0];
  window.__fw = { ctx, p, o, V, face, go, gun, man, head, clear, drill: () => ctx.enemies.outpost?.fireDrill };
});

const state = page => page.evaluate(() => {
  const { o, ctx } = window.__fw;
  return { cells: o.fire.activeCount, furniture: o.props.parts.fires.lit.length, props: o.props.fires.lit.length, doors: o.doors.fires.lit.length, wet: o.wet.sources.map(s => s.kind).join(' '), hisses: o.wet.stats.hisses,
    burnt: o.props.parts.parts.filter(q => q.char > 0).length, gone: o.props.parts.parts.filter(q => q.char >= 1).length, washing: o.wet.washing, wetness: +o.wet.wetness.toFixed(2), fps: Math.round(1000 / (ctx.render.frameMs ?? window.__op2.game.frameMs ?? 16)), cpu: window.__op2.game.cpuMs };
});

const SCENES = {
  async desks(page, h, out) {
    await page.evaluate(async () => { const { go, gun } = window.__fw; await go([19, 4.4, 9], [19, 4.9, 2]); gun('kiln'); });
    await sleepIn(page, 1);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    out.desks = [];
    for (let i = 0; i < 9; i++) {
      await sleepIn(page, i < 4 ? 0.7 : 3.5);
      if (i === 3) await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
      out.desks.push(await state(page));
      await h.shot(`desks-${i}`);
    }
  },
  async dry(page, h, out) {
    // The same with the mains off: how far it goes by itself.
    await page.evaluate(async () => { const { go, gun, o } = window.__fw; o.props.parts.heads.length = 0; await go([19, 4.4, 9], [19, 4.9, 2]); gun('kiln'); });
    await sleepIn(page, 1);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await sleepIn(page, 2.4);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    out.dry = [];
    for (let i = 0; i < 8; i++) { await sleepIn(page, 6); out.dry.push(await state(page)); await h.shot(`dry-${i}`); }
  },
  async cooler(page, h, out) {
    await page.evaluate(async () => { const { go, gun, o } = window.__fw, c = o.props.props.find(q => q.kind === 'cooler' && q.p.y < 1 && q.p.x > 10 && q.p.x < 15); window.__cool = c; const f = c.p.clone().set(0, 0, 1).applyQuaternion(c.q); await go([c.p.x + f.x * 2 + f.z * 0.6, c.p.y, c.p.z + f.z * 2 + f.x * 0.6], [c.p.x, c.p.y + 1, c.p.z]); gun('sprig'); });
    await sleepIn(page, 1);
    const hit = (y, amount, gun) => page.evaluate(([y, amount, gun]) => { const { o, p, V } = window.__fw, c = window.__cool; const at = c.p.clone(); at.y += y; const d = p.eye.clone().sub(at).setY(0).normalize().multiplyScalar(0.16); at.add(d); o.props.hit(c.collider, amount, gun, at); return { alive: c.alive, burst: c.burst, holes: c.holes }; }, [y, amount, gun]);
    await h.shot('cooler-0');
    out.cooler = [await hit(1.15, 14, 'sprig')];
    await sleepIn(page, 0.35); await h.shot('cooler-1');
    await sleepIn(page, 1.2);
    out.cooler.push(await hit(1.2, 120, 'piledriver'));
    for (const [i, t] of [0.06, 0.12, 0.2, 0.5].entries()) { await sleepIn(page, t); await h.shot(`cooler-burst-${i}`); }
    await sleepIn(page, 1);
    await h.shot('cooler-cabinet');
    out.cooler.push(await hit(0.5, 60, 'sprig'));
    for (const [i, t] of [0.08, 0.2, 1.4].entries()) { await sleepIn(page, t); await h.shot(`cooler-apart-${i}`); }
  },
  async cloud(page, h, out) {
    await page.evaluate(async () => { const { go, o, V } = window.__fw, e = o.props.props.find(q => q.kind === 'extinguisher' && q.p.y > 4 && q.p.x === 7); window.__ext = e; const f = V(0, 0, 1).applyQuaternion(e.q); await go([e.p.x + f.x * 5.5 + 1, 4.4, e.p.z + f.z * 1.6], [e.p.x, 4.9, e.p.z + 0.4]); o.props.parts.heads.length = 0; o.fire.spillFuel(V(e.p.x + f.x * 1.4, 4.4, e.p.z + f.z * 1.4), V(0, 1, 0), 2, 'napalm', 1); });
    await sleepIn(page, 1.2);
    out.cloud = [await state(page)];
    await h.shot('cloud-0');
    await page.evaluate(() => { const { o } = window.__fw, e = window.__ext; o.props.hit(e.collider, 40, 'sprig', e.p.clone()); });
    for (const [i, t] of [0.25, 1, 2.5].entries()) { await sleepIn(page, t); out.cloud.push(await state(page)); await h.shot(`cloud-${i + 1}`); }
  },
  async men(page, h, out) {
    out.men = await page.evaluate(async () => {
      const { ctx, o, go, man, head, drill, clear, V } = window.__fw, wait = s => new Promise(d => { const t = ctx.time.elapsed; const f = () => (ctx.time.elapsed - t >= s ? d() : requestAnimationFrame(f)); f(); });
      const r = { lit: 0, ran: 0, out: 0, fighting: 0, survivors: 0, dead: 0 };
      await go([24, 4.4, 14], [14, 5, 6]);
      for (let round = 0; round < 5; round++) {
        const q = head(18, 4.4, 6);
        o.props.parts.hitById(q.id, 20, ctx.player.eye);
        const crew = [[10, 6], [22, 2], [12, 10], [20, 10]].map(([x, z]) => man(x, 4.4, z)).filter(Boolean);
        await wait(0.6);
        const before = drill().stats.water;
        for (const e of crew) ctx.enemies.afflict(e, 'burn', 3);
        await wait(11);
        r.lit += crew.length; r.ran += drill().stats.water - before;
        for (const e of crew) { if (!e.alive) r.dead++; else if (e.burning <= 0) { r.out++; if (e.burnSurvivor) r.survivors++; else r.fighting++; } }
        clear();
        await wait(0.3);
      }
      return { ...r, stats: { ...drill().stats } };
    });
  },
  async mates(page, h, out) {
    out.mates = await page.evaluate(async () => {
      const { ctx, o, go, man, drill, clear } = window.__fw, wait = s => new Promise(d => { const t = ctx.time.elapsed; const f = () => (ctx.time.elapsed - t >= s ? d() : requestAnimationFrame(f)); f(); });
      const r = [];
      o.props.parts.heads.length = 0;
      await go([26, 4.4, 14], [-9, 5.2, -4]);
      for (let round = 0; round < 8; round++) {
        const crew = [[-8, -4], [-11, -4.6], [-14, -4], [-5, -4.5]].map(([x, z]) => man(x, 4.4, z)).filter(Boolean);
        await wait(0.6);
        ctx.enemies.afflict(crew[0], 'burn', 3);
        let held = false;
        for (let i = 0; i < 40; i++) { await wait(0.25); held ||= crew[0].behaviour?.name === 'heldForFoam'; }
        const m = crew[0];
        r.push([JSON.stringify(drill().stats), held ? 'held' : '', m.alive ? (m.burning > 0 ? 'burning' : m.burnSurvivor ? 'survivor' : 'fighting') : 'dead'].join(' '));
        clear(); o.props.reset(); await wait(0.3);
      }
      return r;
    });
  },
  async rain(page, h, out) {
    await page.evaluate(async () => { const { ctx, o, go, man, head, V } = window.__fw, q = head(18, 4.4, 6); await go([q.c.x + 5, 4.4, q.c.z + 4.5], [q.c.x, 5.3, q.c.z]); o.props.parts.hitById(q.id, 20, ctx.player.eye); window.__m = man(q.c.x - 4, 4.4, q.c.z - 1); });
    await sleepIn(page, 0.5);
    await page.evaluate(() => { const { ctx, drill } = window.__fw; ctx.enemies.afflict(window.__m, 'burn', 3); });
    out.rain = [];
    for (let i = 0; i < 14; i++) { await sleepIn(page, 0.45); out.rain.push(await page.evaluate(() => { const m = window.__m, d = window.__fw.drill(); return { b: m.behaviour?.name, burning: +m.burning.toFixed(1), at: [m.position.x, m.position.z].map(v => +v.toFixed(1)), ran: d.stats.water, alive: m.alive, survivor: m.burnSurvivor }; })); await h.shot(`rain-${String(i).padStart(2, '0')}`); }
  },
  async foam(page, h, out) {
    await page.evaluate(async () => { const { ctx, go, man, o } = window.__fw; o.props.parts.heads.length = 0; await go([1.5, 4.4, -4], [-9, 5.2, -4]); window.__m = man(-8, 4.4, -4); window.__h = man(-11, 4.4, -4.6); ctx.player.modifiers.invulnerable = true; });
    await sleepIn(page, 0.8);
    out.foam = await page.evaluate(() => { const { ctx, drill, o } = window.__fw; ctx.enemies.afflict(window.__m, 'burn', 3); const s = ctx.enemies.outpost.soldiers, of = e => s.find(q => q.e === e), id = o.props.extinguisherNear(window.__h.position, 15); return { id, went: drill().start(of(window.__h), of(window.__m), id) }; });
    out.foamLog = [];
    for (let i = 0; i < 24; i++) { await sleepIn(page, 0.3); out.foamLog.push(await page.evaluate(() => { const m = window.__m, k = window.__h, d = window.__fw.drill(); return [k.behaviour?.name, m.behaviour?.name, +m.burning.toFixed(1), ...[k, m].flatMap(e => [e.position.x, e.position.z]).map(v => +v.toFixed(1)), JSON.stringify(d.stats)].join(' '); })); if (i % 2) await h.shot(`foam-${String(i).padStart(2, '0')}`); }
  },
  async fountain(page, h, out) {
    await page.evaluate(async () => { const { go, man } = window.__fw; await go([-3, 0, 43], [5, 0.6, 34]); window.__crew = [[-6, 36], [16, 34], [5, 24]].map(([x, z]) => man(x, 0, z)); });
    await sleepIn(page, 0.8);
    await page.evaluate(() => { const { ctx } = window.__fw; for (const e of window.__crew) ctx.enemies.afflict(e, 'burn', 3); });
    out.fountain = [];
    for (let i = 0; i < 18; i++) { await sleepIn(page, 0.45); out.fountain.push(await page.evaluate(() => window.__crew.map(m => [m.behaviour?.name, +m.burning.toFixed(1), +m.position.x.toFixed(1), +m.position.z.toFixed(1), m.downed ? 'down' : '', m.burnSurvivor ? 'survivor' : ''].join(' ')).join(' | ') + ' ' + JSON.stringify(window.__fw.drill().stats))); await h.shot(`fountain-${String(i).padStart(2, '0')}`); }
  },
};

export default async function (page, h) {
  for (let i = 0; i < 120 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(500);
  const out = {};
  await setup(page);
  for (const name of (process.env.FW ?? 'desks').split(',')) await SCENES[name](page, h, out);
  return out;
}
