// OP2 Animation Studio sheet trigger. The frozen driver advances one render per tick.
// A fixed pose isolates the surface, CONTACT_PLAY=1 uses the range and player camera.
export default async function contact(page, h) {
  for (let i = 0; i < 160; i++) {
    if (await page.evaluate(() => window.__op2?.game.state === 'playing' && !!window.__lab)) break;
    await h.sleep(128);
    await page.waitForTimeout(65);
  }
  return page.evaluate(async ({ source, play, distance }) => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { raySkin } = await import('/src/gore/surface.ts');
    const { nextCapsuleHit } = await import('/src/gore/raycast.ts');
    const { WoundPlanner } = await import('/src/gore/wounds.ts');
    const { EXTRA_CAV } = await import('/src/characters/anatomy/glsl.ts');
    const V = ctx.player.eye.constructor, render = ctx.render, cam = render.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.weapons.give(source);
    ctx.weapons.switchTo(source);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 45; i++) step();
    // Keep the pose and surface sample independent of page loading time.
    let seed = 1707;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const target = new V(0, 0, 9 - distance);
    const actor = lab.spawner.place('trooper', target, 'off');
    actor.yaw = 0;
    actor.health = actor.maxHealth = 3000;
    for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
    const c = actor.char;
    for (let i = 0; i < 22; i++) step();
    const at = target.clone().setY(0.62);
    at.x += 0.14;
    const look = at.clone().sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-look.x, -look.z);
    ctx.player.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    for (let i = 0; i < 28; i++) step();
    if (play) {
      let n = 0, hits = 0;
      ctx.events.on('enemy:hit', ({ enemy }) => { if (enemy === actor) hits++; });
      game.frame = () => {
        if (n === 0 || n === 16) ctx.input.simulate('fire', n === 0);
        step();
        n++;
      };
      game.frame();
      return { source, hits, health: actor.health, first: c.skeleton.boneMatrices[c.a.boneCount * 16 + EXTRA_CAV * 4 + 3], gl: render.renderer.getContext().getError() };
    }
    render.viewScene.visible = false;
    const canvas = render.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    cam.position.copy(at).add(new V(-0.09, 0.13, 0.82));
    cam.fov = 32;
    cam.updateProjectionMatrix();
    const hit = nextCapsuleHit(), dir = at.clone().sub(ctx.player.eye).normalize();
    if (!raySkin(c.mesh, c.rig, null, ctx.player.eye, dir, 10, hit) || !hit.surface) throw Error('No surface');
    cam.lookAt(hit.point);
    cam.updateMatrixWorld();
    const planner = new WoundPlanner(ctx, () => false, () => {});
    const damage = { amount: 1, force: 1, source, type: 'bullet', dir, point: hit.point, region: hit.region, bone: hit.bone, surface: hit.surface };
    planner.onBody(c, damage, 0.2);
    const start = ctx.time.elapsed;
    const offset = c.a.boneCount * 16 + EXTRA_CAV * 4 + 3;
    let n = 0;
    game.frame = () => {
      ctx.time.elapsed = start + Math.round(n++ * 1000 / 60) * 0.001;
      render.render();
    };
    game.frame();
    return { source, region: hit.region, point: hit.surface.point.toArray(), first: c.skeleton.boneMatrices[offset], gl: render.renderer.getContext().getError() };
  }, { source: process.env.CONTACT_SOURCE ?? 'smg', play: process.env.CONTACT_PLAY === '1', distance: Number(process.env.CONTACT_DIST ?? (process.env.CONTACT_PLAY ? 2.05 : 3.85)) });
}
