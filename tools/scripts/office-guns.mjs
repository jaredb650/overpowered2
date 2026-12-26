// Real guns at the real Office: every shotgun and the heavy rifles empty magazines into a partition, an outer bay, a core wall and
// a column, and no part of the building may break; the big bores may break only what they hit. Prints one line a gun.
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" --wait 0 --dpr 1 --w 480 --h 300 \
//     --script tools/scripts/office-guns.mjs --out tools/out/<you>/guns.png      (OFFICE_GUNS=a,b,c for some guns; OFFICE_SECONDS a wall)
import * as steady from './lib/steady.mjs';

const GUNS = ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock', 'ultramag', 'awl', 'furrow', 'buzzsaw', 'metalstorm', 'sabot', 'piledriver', 'auger', 'autocannon'];
export const before = page => steady.install(page, { seed: 1 });

export default async function (page, h0) {
  const h = steady.helpers(page, h0), seconds = Number(process.env.OFFICE_SECONDS ?? 5);
  await steady.ready(page, { until: "window.__op2?.game?.state === 'playing'", timeout: 240000 });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, m = p.modifiers;
    m.invulnerable = true;
    ctx.waves.nextWaveIn = 1e9;
    const cluster = () => ctx.world.objects.destruction.getCluster('office');
    const seen = n => {
      // A clear line from the floor beside it: no other wall, desk or door between.
      const thin = n.half.x < n.half.z, v = p.position.clone();
      for (const s of [1, -1]) for (const d of [3.2, 2.4]) {
        v.set(n.basePos.x + (thin ? s * d : 0), n.basePos.y - n.half.y + 0.3, n.basePos.z + (thin ? 0 : s * d));
        const at = v.clone();
        if (!ctx.world.navGraph.nearest(v, 0.9, at)) continue;
        const eye = at.clone().setY(at.y + 1.7), to = n.basePos.clone().setY(at.y + 1.4).sub(eye), far = to.length();
        const hit = ctx.physics.raycast(eye, to.normalize(), far + 1, 1);
        if (hit && ctx.world.objects.destruction.nodeOf(hit.collider)?.origId === n.origId) return { at, eye, to };
      }
      return null;
    };
    window.__guns = {
      aim(kind) {
        for (const n of cluster().nodes) {
          if (!n.id.startsWith(kind) || n.state !== 'intact' || n.isFractureCell || n.basePos.x > 28 || n.basePos.y > 4) continue;
          const s = seen(n);
          if (!s) continue;
          p.teleport(s.at.setY(s.at.y + 0.05), Math.atan2(-s.to.x, -s.to.z));
          p.pitch = Math.asin(s.to.y);
          return n.origId;
        }
        return null;
      },
      take(id) { if (!ctx.weapons.owned.has(id)) ctx.weapons.give(id); ctx.weapons.switchTo(id);  },
      count() {
        const c = cluster(), lost = new Set();
        let hurt = 0;
        for (const n of c.nodes) { if (n.state !== 'intact') lost.add(n.origId); if (n.hp < n.maxHp) hurt++; }
        return { nodes: c.nodes.length, lost: [...lost], hurt };
      },
      fired: 0, by: {},
    };
    ctx.events.on('weapon:fired', e => { window.__guns.fired++; window.__guns.by[e.weapon] = (window.__guns.by[e.weapon] ?? 0) + 1; });
    // What the building was hit with, by name: only what took something off it.
    const { frame } = cluster(), F = Object.getPrototypeOf(frame), { hit, blast } = F;
    F.hit = function (n, a, source, at) { const r = hit.call(this, n, a, source, at); if (r) window.__guns.by[`hit ${source}`] = (window.__guns.by[`hit ${source}`] ?? 0) + 1; return r; };
    F.blast = function (at, r, source) { window.__guns.by[`blast ${source} ${r}`] = (window.__guns.by[`blast ${source} ${r}`] ?? 0) + 1; return blast.call(this, at, r, source); };
  });
  const out = {};
  for (const gun of (process.env.OFFICE_GUNS ?? GUNS.join()).split(',')) {
    await page.evaluate(() => { window.__op2.ctx.world.reset(); Object.assign(window.__guns, { fired: 0, by: {} }); });
    const aimed = [];
    for (const kind of ['partition', 'facade', 'core', 'column']) {
      aimed.push(await page.evaluate(([g, k]) => { window.__guns.take(g); return window.__guns.aim(k); }, [gun, kind]));
      await h.sleep(500);
      // Pulled over and over: a held trigger fires a pump or a bolt once.
      for (let t = 0; t < seconds * 1000; t += 160) {
        await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
        await h.sleep(96);
        await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
        await h.sleep(64);
      }
    }
    await h.sleep(2500);
    out[gun] = { aimed: aimed.join(' '), ...await page.evaluate(() => ({ fired: window.__guns.fired, by: window.__guns.by, ...window.__guns.count() })) };
    console.log(gun, JSON.stringify(out[gun]));
  }
  return out;
}
