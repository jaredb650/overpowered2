// Animation Studio sheet trigger. A short pillar on the left side of a moving character.
export default async function wall(page, { sleep }) {
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === "playing"); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { Mesh, BoxGeometry, MeshStandardMaterial, Vector3: V } = await import('/node_modules/three/build/three.module.js');
    ctx.render.viewScene.visible = false;
    const canvas = ctx.render.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    const lab = window.__lab;
    lab.settings.overlay = false;
    ctx.enemies.reset();
    ctx.player.teleport(new V(1.55, 0.1, 8.24), Math.PI * 0.46);
    ctx.player.pitch = -0.31;
    const e = lab.spawner.place('trooper', new V(0, 0, 8), 'off');
    e.yaw = 0;
    const p = new V(0.24, 1, 8.58);
    ctx.physics.addStaticBox(p, new V(0.16, 1, 0.05), null, 'concrete');
    ctx.physics.flushQueries();
    const mesh = new Mesh(new BoxGeometry(0.32, 2, 0.1), new MeshStandardMaterial({ color: 0x7790a6 }));
    mesh.position.copy(p);
    ctx.render.scene.add(mesh);
    window.startFall = () => ctx.gore.knockdown(e.char, { topple: new V(0, 0, 2.1), lie: 0.3, rise: 1.6, hurt: 0.6 });
  });
  await sleep(400);
  return { started: await page.evaluate(() => window.startFall()) };
}
