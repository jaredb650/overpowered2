// Animation Studio / tools/sheet trigger. Use the same floor, camera and contacts on both passes.
export default async function pools(page, { sleep }) {
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2, canvas = ctx.render.renderer.domElement;
    const V = ctx.player.eye.constructor;
    window.__lab.settings.overlay = false;
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.player.pitch = -0.84;
    if (new URLSearchParams(location.search).has('step')) {
      const { Mesh, BoxGeometry, MeshStandardMaterial } = await import('/node_modules/three/build/three.module.js');
      const top = new Mesh(new BoxGeometry(1.4, 0.14, 1.65), new MeshStandardMaterial({ color: 0x8793a0 }));
      top.position.set(1.12, 0.07, 7.34);
      ctx.render.scene.add(top);
      ctx.physics.addStaticBox(top.position, new V(0.7, 0.07, 0.825), null, 'concrete');
      ctx.physics.flushQueries();
    }
    if (!new URLSearchParams(location.search).has('hud')) {
      ctx.render.viewScene.visible = false;
      if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
  });
  await sleep(576);
  return page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.eye.constructor, { blood, tracks } = ctx.gore;
    const row = [[-0.89, 7.3, 0.91], [-0.05, 7.48, 1.62], [0.74, 7.16, 0.85]];
    for (const [x, z, size] of row) blood.pool(new V(x, 0.03, z), size, 1.6);
    const walker = {};
    for (const [ms, x, z] of [[1600, -0.16, 7.41], [2048, 0.52, 7.75], [2464, 1.12, 7.93]]) {
      setTimeout(() => tracks.footfall(walker, x, 0, z, 0.92, 0.39), ms);
    }
    return { row, player: ctx.player.position.toArray() };
  });
}
