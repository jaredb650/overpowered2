// Run with tools/shot.mjs on /?map=range&contract=outpost. Isolate the skin
// renderer on one posed body. No spray, AI, camera shake or damage rolls.
export default async function wear(page, { shot }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing');
  await page.evaluate(async () => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { raySkin } = await import('/src/gore/surface.ts');
    const { nextCapsuleHit } = await import('/src/gore/raycast.ts');
    const { HumanoidBone } = await import('/src/characters/rig.ts');
    const V = ctx.player.eye.constructor, r = ctx.render;
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    lab.settings.overlay = false;
    ctx.enemies.reset();
    const e = lab.spawner.place('trooper', new V(8, 0, -6), 'off');
    e.yaw = 0;
    for (let i = 0; i < 24; ++i) await new Promise(requestAnimationFrame);
    game.frame = () => {};
    const c = e.char;
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    const at = c.bones[HumanoidBone.chest].getWorldPosition(new V());
    at.y += 0.06;
    const cam = r.camera;
    cam.position.copy(at).add(new V(0.14, 0.1, 0.86));
    cam.fov = 32;
    cam.updateProjectionMatrix();
    cam.lookAt(at);
    cam.updateMatrixWorld();
    const dir = at.sub(cam.position).normalize();
    const hit = nextCapsuleHit();
    if (!raySkin(c.mesh, c.rig, null, cam.position, dir, 2, hit) || !hit.surface) throw Error('No surface');
    window.wear = async () => {
      c.wound({ bone: hit.bone, point: hit.point, dir, surface: hit.surface, kind: 0, radius: 0.014, depth: 0.065, ragged: 0.35 });
      await new Promise(resolve => requestAnimationFrame(() => { r.render(); requestAnimationFrame(resolve); }));
      const i = c.book.count - 1;
      return [hit.region, c.book.radius(i), c.book.depth(i), c.book.kind(i)];
    };
  });
  const rows = [];
  for (let i = 1; i <= 5; i++) {
    rows.push(await page.evaluate(() => window.wear()));
    if (i % 2) await shot('wear-' + i);
  }
  return rows;
}
