// The Elite Bulwark's wide shield in the real game: rounds at men sheltering behind it stop on its face, piercing rounds and
// shots from the side go by, a rocket-style direct hit shatters it; and its wings fold in a narrow Office doorway.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&dev=1&autostart=1" --timeout 400 \
//     --script tools/scripts/elite-shield.mjs --out tools/out/<you>/shield.png
export default async function (page, { sleep, shot }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  const setup = await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 59; }
    ctx.enemies.killAll('lab');
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav, phys = ctx.physics;
    const free = (p, dx, dz, reach) => phys.raycast(p, new V(dx, 0, dz), reach, 1)?.distance ?? reach;
    // An open place (4 m each way) and a doorway: a floor point with walls close on both sides along one axis, open on the other.
    let open = null, door = null;
    for (let x = -34; x <= 34 && !(open && door); x += 0.5) for (let z = -34; z <= 34; z += 0.5) {
      const g = nav.groundHeight(x, 1.5, z);
      if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
      const p = new V(x, 1.2, z);
      const ex = free(p, 1, 0, 6), wx = free(p, -1, 0, 6), sz = free(p, 0, 1, 6), nz = free(p, 0, -1, 6);
      if (!open && ex > 4 && wx > 4 && sz > 5.5 && nz > 5.5) open = { x, z };
      const w = ex + wx;
      if (!door && w > 1.7 && w < 2.5 && sz > 2.5 && nz > 2.5 && Math.abs(ex - wx) < 0.4) door = { x, z, width: +w.toFixed(2) };
    }
    return { open, door };
  });
  const out = { setup };
  if (setup.open) {
    out.shelter = await page.evaluate(async ({ x, z }) => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const S = window.__lab.spawner;
      // He faces +Z; the man behind stands 1.5 m back and 0.75 m to one side of his middle, outside his own body's width.
      const bearer = S.place('elite_riot', new V(x, 0, z), 'off');
      const man = S.place('elite_gunner', new V(x + 0.75, 0, z - 1.5), 'off');
      bearer.yaw = man.yaw = 0;
      bearer.face = man.face = 'lock';
      window.__pair = { bearer, man };
      await new Promise(r => setTimeout(r, 900));
      const aim = () => {
        const from = new V(man.center.x, man.center.y + 0.1, z + 12);
        const dir = man.center.clone().add(new V(0, 0.1, 0)).sub(from).normalize();
        return { from, dir };
      };
      const who = (through) => {
        const { from, dir } = aim();
        const h = ctx.enemies.raycast(from, dir, 40, false, through);
        return h ? `${h.enemy.id} ${h.region}` : null;
      };
      const res = { fold: bearer.eliteBody.fold, smgSees: who(false), piercingSees: who(true) };
      const hpMan = man.health, hpBearer = bearer.health;
      for (let i = 0; i < 20; i++) {
        const { from, dir } = aim();
        ctx.combat.fireRay(from, dir, { damage: 60, source: 'harrow', team: 'player', maxDistance: 60 });
      }
      res.after20Harrow = { manLost: Math.round(hpMan - man.health), bearerLost: Math.round(hpBearer - bearer.health), shield: bearer.shield, strain: bearer.shieldStrain };
      // From the side the face is no wall.
      const side = ctx.enemies.raycast(new V(x + 12, man.center.y, z - 1.5), new V(-1, 0, 0), 40);
      res.fromTheSide = side ? side.enemy.id : null;
      return res;
    }, setup.open);
    await page.evaluate(({ x, z }) => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.player.teleport(new V(x + 0.3, 0, z + 5), 0);
    }, setup.open);
    await sleep(700);
    await shot('open');
    out.shatter = await page.evaluate(({ x, z }) => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const { bearer } = window.__pair;
      const from = new V(x - 0.9, 1.1, z + 12);
      ctx.combat.fireRay(from, new V(0, 0, -1), { damage: 200, source: 'rocket', team: 'player', type: 'explosive', shieldMode: 'directBlast', maxDistance: 60 });
      return { shieldAfterDirectHit: bearer.shield };
    }, setup.open);
  }
  if (setup.door) {
    out.fold = await page.evaluate(async ({ x, z }) => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.enemies.killAll('lab');
      const e = window.__lab.spawner.place('elite_riot', new V(x, 0, z), 'off');
      e.yaw = 0; e.face = 'lock';
      window.__door = e;
      await new Promise(r => setTimeout(r, 1500));
      ctx.player.teleport(new V(x, 0, z + 2.4), 0);
      return { fold: +e.eliteBody.fold.toFixed(2) };
    }, setup.door);
    await sleep(700);
    await shot('door');
  }
  return out;
}
