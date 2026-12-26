// The Office's outdoor furniture whole, just hit, a few seconds later, and after the pause menu's reset. In a live game, by day or night.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=crucible&map=office&time=day&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 --wait 0 \
//     --timeout 280 --script tools/scripts/office-props-break.mjs --out tools/out/<you>/break/x.png
//
// OP2_VIEWS=skips,bench does only those. Writes <name>-0-whole, -1-hit, -2-after and -3-reset.jpg beside --out.
import { join } from 'node:path';

// [name, eye, look, bursts [x, y, z, radius, damage, source]]
const R = [8, 100, 'rocket'], G = [2.2, 60, 'frag'];
export const SCENES = [
  ['skip-waste', [-37.5, 1.7, 7.4], [-34, 0.7, 4], [[-35.2, 0.6, 5.2, ...R], [-34, 0.6, 5.6, ...R]]],
  ['skip-paper', [-38, 1.7, 13], [-34, 0.7, 10.5], [[-35.2, 0.6, 9.3, ...R], [-34, 0.6, 9, ...R]]],
  ['container', [-46.5, 2.6, 8], [-39, 1, 1.5], [[-38, 0.6, 2.6, ...R], [-40, 0.6, 2.6, ...R]]],
  ['bench', [18.5, 1.6, 32.5], [22, 0.5, 30], [[22.6, 0.4, 30.9, ...G]]],
  ['seat-bin', [20.4, 1.7, 33.2], [18.5, 0.5, 37.4], [[17, 0.4, 37.8, ...R], [22.8, 0.4, 35, ...R]]],
  ['lamp', [-28, 1.7, 36], [-19, 3.4, 45], [[-19.5, 0.4, 44.2, ...R]]],
  ['mast', [20, 1.7, -22], [30, 3, -33], [[29.4, 0.4, -31, ...R]]],
  ['skylight', [9.6, 10.9, 9.4], [5.8, 9, 5.8], [[5, 9.6, 5, ...G], [7.2, 9.6, 7, ...G]]],
  ['skylight-roof', [1, 11.6, 10.5], [6, 8.8, 6], [[7.6, 9, 8.6, 10.5, 420, 'satchel']]],
  ['tank', [-45, 1.8, -4.5], [-50, 1.4, -10], [[-49, 1, -8.4, ...R], [-49, 1.4, -9, ...R]]],
  ['crates', [-51, 2, 10.5], [-57, 0.7, 6], [[-55.6, 0.5, 6, ...R]]],
  ['shelter', [-31.5, 1.7, 41.5], [-37.5, 1.3, 49], [[-36, 0.6, 47.6, ...R]]],
  ['planter', [-16, 1.9, 33], [-20, 0.8, 28], [[-19, 1.1, 29.6, ...R]]],
  ['roof-plant', [-9, 10.6, 7.5], [-14, 9.4, -2], [[-15.6, 9.2, -2.9, ...R], [-10, 9.2, 3.2, ...R], [-6, 9.4, 2.8, ...R]]],
];

export default async function (page, { sleep, outDir }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 240000 });
  const only = process.env.OP2_VIEWS?.split(','), scenes = SCENES.filter(([n]) => !only || only.includes(n));
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, v = a => p.position.clone().set(...a), { camera } = ctx.render, draw = ctx.render.render.bind(ctx.render);
    p.modifiers.invulnerable = true;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
    window.__look = (eye, look) => { window.__cam = [v(eye), v(look)]; };
    window.__look([0, 9, 50], [0, 0, 0]);
    ctx.render.dynamicResolution.enabled = false;
    ctx.render.render = () => { ctx.viewmodel.root.visible = false; camera.position.copy(window.__cam[0]); camera.up.set(0, 1, 0); camera.lookAt(window.__cam[1]); camera.fov = 62; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); draw(); };
    p.teleport(v([60, 0.1, 44]), 0);
  });
  const shot = name => page.screenshot({ path: join(outDir, `${name}.jpg`), type: 'jpeg', quality: 88 });
  const state = () => page.evaluate(() => {
    const o = window.__op2.ctx.world.objects, c = o.destruction.getCluster('office');
    return { down: c.nodes.filter(n => n.state !== 'intact').length, parts: o.props.parts.parts.filter(p => p.state > 0).length, props: o.props.props.filter(p => !p.alive || p.body).length };
  });
  const out = {};
  for (const [name, eye, look, bursts] of scenes) {
    await page.evaluate(([e, l]) => window.__look(e, l), [eye, look]);
    await sleep(700);
    await shot(`${name}-0-whole`);
    await page.evaluate(b => {
      const { ctx } = window.__op2;
      for (const [x, y, z, radius, damage, source] of b) ctx.combat.explode(ctx.player.position.clone().set(x, y, z), { radius, damage, kind: 'rocket', source, team: 'player' });
    }, bursts);
    await sleep(180);
    await shot(`${name}-1-hit`);
    await sleep(3200);
    await shot(`${name}-2-after`);
    out[name] = await state();
  }
  await page.evaluate(() => { const { ctx } = window.__op2; ctx.world.restore(); ctx.gore.clear?.(); });
  await sleep(1500);
  out.reset = await state();
  for (const [name, eye, look] of scenes) {
    await page.evaluate(([e, l]) => window.__look(e, l), [eye, look]);
    await sleep(500);
    await shot(`${name}-3-reset`);
  }
  return out;
}
