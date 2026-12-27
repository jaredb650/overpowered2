// Tables thrown over for cover on the Office (src/world/flipTables.ts, docs/notes/world.md "Tables thrown over").
//
// Stills of tables standing and over, in the map sandbox (FLIP_CAMS or OP2_VIEWS as in office-props.mjs):
//   node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office&time=day" --dpr 2 --w 1440 --h 900 --wait 0 --timeout 280 \
//     --script tools/scripts/flip-tables.mjs --out tools/out/<you>/x.png
// Motion, as the trigger of a sheet: FLIP_SCENE=men|player|shot puts the camera by table FLIP_TABLE (default 1) and throws it over;
// `shot` then empties rounds into it, one every FLIP_EVERY ms of the page's clock.
//   FLIP_SCENE=men node tools/sheet.mjs --port <yours> --url "/?sandbox=map&map=office&time=day" --until "!!window.__op2?.view" --dpr 2 \
//     --w 1440 --h 900 --frames 24 --every 48 --script tools/scripts/flip-tables.mjs --out tools/out/<you>/men.png --timeout 280
import { join } from 'node:path';

/** Camera places in a table's own frame: along it, over the floor, across it (minus: the men's side); then what it looks at. */
const SCENES = { men: [-1.8, 1.6, -2.5, 0.1, 0.45, 0.6], player: [1.5, 1.5, 3.9, 0, 0.45, 0.7], shot: [1.3, 1.45, 3.9, 0, 0.5, 1] };

const place = (page, id, cam, fov = 60) => page.evaluate(([id, [x, y, z, u, v, w], fov]) => {
  const { ctx } = window.__op2, t = ctx.world.objects.tables.list[id], c = ctx.render.camera, V = c.position.constructor;
  const at = (a, b, d) => { const p = t.floor(a, d, new V()); p.y += b; return p; };
  c.fov = fov;
  c.updateProjectionMatrix();
  c.position.copy(at(x, y, z));
  c.lookAt(at(u, v, w));
}, [id, cam, fov]);
const flip = (page, id) => page.evaluate(id => {
  const { ctx } = window.__op2, { tables } = ctx.world.objects, t = tables.list[id];
  return { went: tables.flip(t, t.floor(0, -1, t.position.clone())), ms: tables.stats.flipMs, shelter: t.shelter.map(p => p.toArray()) };
}, id);

export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false })));
}

export default async function tables(page, { sleep, outDir }) {
  const scene = process.env.FLIP_SCENE, id = Number(process.env.FLIP_TABLE ?? 1);
  if (scene) {
    await place(page, id, SCENES[scene], 48);
    await sleep(48);
    if (scene !== 'shot') return flip(page, id);
    const went = await flip(page, id);
    await sleep(1200);
    await page.evaluate(([id, every, damage]) => {
      const { ctx } = window.__op2, t = ctx.world.objects.tables.list[id], V = ctx.render.camera.position.constructor;
      ctx.player.position.copy(t.floor(0.4, 5, new V()));
      let n = 0;
      const from = ctx.render.camera.position.clone();
      const go = setInterval(() => {
        if (t.state === 'broken') return clearInterval(go);
        const aim = t.floor(-0.75 + 1.5 * ((n * 0.37) % 1), t.reach, new V());
        aim.y += 0.25 + 0.6 * ((n++ * 0.61) % 1);
        const dir = aim.sub(from).normalize(), hit = ctx.physics.raycast(from, dir, 9, 1);
        if (!hit) return;
        const surface = ctx.world.objects.finishAt(hit.collider, hit.point, hit.normal) ?? hit.surface;
        ctx.fx.impact?.(hit.point, hit.normal, surface, 1);
        ctx.render.decals.add(surface === 'sheet' ? 'bulletMetal' : 'bulletWood', hit.point, hit.normal, 0.11);
        ctx.world.objects.damageExplosive(hit.collider, damage, 'smg', hit.point);
      }, every);
    }, [id, Number(process.env.FLIP_EVERY ?? 80), Number(process.env.FLIP_DAMAGE ?? 25)]);
    return went;
  }
  await page.waitForFunction(() => window.__op2?.view, null, { timeout: 240000 });
  await page.evaluate(() => { window.__op2.ctx.render.dynamicResolution.enabled = false; });
  // Table, name, camera, and the same place once it is over.
  const list = await page.evaluate(() => window.__op2.ctx.world.objects.tables.list.map(t => [t.id, window.__op2.world.zoneAt(t.position.clone().setY(t.position.y + 0.5)).id, ...t.position.toArray()]));
  const picks = (process.env.FLIP_TABLES ?? '').split(',').filter(Boolean).map(Number), out = [];
  for (const i of picks) {
    for (const [name, cam] of [['a', [1.9, 1.6, 3.6, 0, 0.5, 0.3]], ['b', [-1.9, 1.5, -2.6, 0, 0.4, 0.4]]]) {
      await place(page, i, cam);
      await sleep(700);
      await page.screenshot({ path: join(outDir, `t${i}-stands-${name}.jpg`), type: 'jpeg', quality: 88 });
    }
    out.push([i, await flip(page, i)]);
    await sleep(1800);
    for (const [name, cam] of [['player', [1.4, 1.5, 3.3, 0, 0.5, 1]], ['men', [-1.9, 1.5, -2, 0, 0.4, 0.8]]]) {
      await place(page, i, cam);
      await sleep(700);
      await page.screenshot({ path: join(outDir, `t${i}-over-${name}.jpg`), type: 'jpeg', quality: 88 });
    }
  }
  return { list, out };
}
