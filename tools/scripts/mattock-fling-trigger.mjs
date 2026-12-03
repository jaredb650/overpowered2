// Trigger for tools/sheet.mjs: on the Test Range, a Trooper FLING_D m ahead (default 3), the Mattock with FLING_MODS fitted
// (comma list), aimed at his chest (FLING_Y, default 1.25 m), and the trigger pulled as the sheet starts. The camera sits off to
// the side (FLING_CAM=side, default) so the throw reads across the frame, or stays in the eyes (FLING_CAM=eye).
//   node tools/sheet.mjs --port 5281 --url "/?map=range" --script tools/scripts/mattock-fling-trigger.mjs --frames 24 --every 60 \
//     --w 1440 --h 900 --dpr 2 --out tools/out/mattock/fling-3m.png
const D = Number(process.env.FLING_D ?? 3);
const Y = Number(process.env.FLING_Y ?? 1.25);
const MODS = (process.env.FLING_MODS ?? '').split(',').filter(Boolean);
const CAM = process.env.FLING_CAM ?? 'side';

export default async function flingTrigger(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(({ D, Y, MODS }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    window.__fling = lab.spawner.place('trooper', new V(0, 0, -D), 'off');
    const w = ctx.weapons;
    w.give('mattock');
    w.switchTo('mattock');
    for (const id of [...w.fitted]) if (id.startsWith('mattock')) w.fitMod(id, false);
    for (const id of MODS) { w.grantMod(id); w.fitMod(id, true); }
    w.addAmmo(1);
    window.__aim = () => { P.teleport(new V(0, 0.1, 0), 0); P.velocity.set(0, 0, 0); P.pitch = Math.atan2(Y - P.eye.y, D); };
    window.__aim();
  }, { D, Y, MODS });
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(34);
  await page.evaluate(cam => {
    const { ctx } = window.__op2;
    ctx.input.simulate('fire', false);
    if (cam !== 'side') return;
    // A watcher off to the left, level with the man, looking across the line of the shot: the gun hidden.
    const r = ctx.render;
    const e = window.__fling;
    const at = e.position.clone();
    const prev = r.render.bind(r);
    ctx.viewmodel.root && (ctx.viewmodel.root.visible = false);
    r.render = (...a) => {
      r.camera.position.set(-5.5, 1.5, at.z - 3);
      r.camera.lookAt(0, 0.9, at.z - 3.5);
      r.camera.updateMatrixWorld();
      if (ctx.viewmodel.root) ctx.viewmodel.root.visible = false;
      return prev(...a);
    };
  }, CAM);
}
