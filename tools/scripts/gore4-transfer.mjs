// Animation Studio trigger. A small spill on a real support. No direct
// calls to wet-contact or decal internals to create the hand motion or stain.
export default async function transfer(page, { sleep }) {
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { Mesh, BoxGeometry, MeshStandardMaterial, Vector3: V } = await import('/node_modules/three/build/three.module.js');
    const lab = window.__lab;
    lab.settings.overlay = false;
    ctx.enemies.reset();
    const canvas = ctx.render.renderer.domElement;
    ctx.render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    const { blood, tracks } = ctx.gore;
    const opts = new URLSearchParams(location.search);
    const boots = opts.has('boots');
    window.transferTrace = [];
    const contacts = blood.contacts;
    if (contacts) {
      const touch = contacts.touch.bind(contacts);
      contacts.touch = (...args) => {
        touch(...args);
        window.transferTrace.push({ t: +ctx.time.elapsed.toFixed(3), bone: args[1],
          at: args[2].toArray().map(v => +v.toFixed(3)), n: args[3].toArray().map(v => +v.toFixed(2)),
          picked: contacts.pickups, placed: contacts.deposits, relayed: contacts.relays });
      };
    }
    if (boots) {
      ctx.player.teleport(new V(0.28, 0.1, 9), 0);
      ctx.player.pitch = -1.05;
      window.startTransfer = () => {
        blood.pool(new V(-0.69, 0.05, 7.84), 0.81, 0.35);
        const traveler = {}, second = {};
        const steps = [[448,-0.99,7.84],[672,-0.48,7.84],[896,0.06,7.84],[1120,0.60,7.84],
          [1344,0.06,7.84],[1568,0.04,7.34],[1792,0.01,6.85],[2016,-0.01,6.42],[2240,-0.04,6.06]];
        for (const [ms, x, z] of steps) setTimeout(() => {
          const first = ms < 1344;
          const y = opts.has('raised') && ms === 1344 ? 0.12 : 0;
          tracks.footfall(first ? traveler : second, x + 0.28, y, z, first ? 1 : 0, first ? 0 : -1);
          window.transferTrace.push({ ms, x: x + 0.28, y, z, relayed: contacts?.relays, carried: tracks.stepsOf(second), prints: tracks.laid });
        }, ms);
        return { boots, enabled: !!contacts };
      };
      return;
    }
    const door = opts.has('door');
    const eye = door ? new V(-0.18, 0.11, 6.4) : new V(1.44, 0.08, 8.08);
    ctx.player.teleport(eye, Math.atan2(eye.x - 0.57, eye.z - 7.4));
    ctx.player.pitch = door ? -0.46 : -0.54;
    const e = lab.spawner.place('trooper', new V(0, 0, 7), 'off');
    e.yaw = 0;
    const p = new V(0.68, 0.54, 7.45);
    ctx.physics.addStaticBox(p, new V(0.25, 0.54, 0.7), null, 'concrete');
    ctx.physics.flushQueries();
    const top = new Mesh(new BoxGeometry(0.5, 1.08, 1.4), new MeshStandardMaterial({ color: 0x92a7bd }));
    top.position.copy(p);
    ctx.render.scene.add(top);
    const panel = new Mesh(new BoxGeometry(0.06, 0.52, 0.56), new MeshStandardMaterial({ color: 0xa9b4bf }));
    panel.position.set(1.28, 1.23, 7.36);
    let arm;
    const leaf = door ? ctx.physics.addStaticBox(panel.position, new V(0.03, 0.26, 0.28), null, 'concrete') : null;
    if (leaf) {
      const rail = new Mesh(new BoxGeometry(0.92, 0.06, 0.08), new MeshStandardMaterial({ color: 0x485563 }));
      rail.position.set(0.96, 1.91, 7.64);
      const post = new Mesh(new BoxGeometry(0.08, 1.91, 0.08), rail.material);
      post.position.set(1.38, 0.955, 7.64);
      arm = new Mesh(new BoxGeometry(0.04, 1, 0.055), rail.material);
      arm.scale.y = 0.42;
      arm.position.set(0, 0.47, 0.259);
      panel.add(arm);
      ctx.render.scene.add(panel, rail, post);
      ctx.physics.flushQueries();
    }
    blood.pool(new V(door ? 0.60 : 0.55, 1.1, 7.25), door ? 0.58 : 0.34, 0.22);
    window.startTransfer = () => {
      const c = e.char;
      ctx.gore.giveBack(c);
      e.physical = false;
      const dir = new V(0, 0, 1);
      c.anim.stumble(dir, 0.5, 2);
      const started = ctx.gore.knockdown(c, { velocity: dir.multiplyScalar(1.65), stumble: { seconds: 2.5, budget: 0.85 } });
      if (started) ctx.enemies.model.offFeet(e);
      if (leaf) {
        for (let i = 0; i < 15; i++) setTimeout(() => {
          panel.position.x -= (1.28 - Number(opts.get('edge') ?? 0.61))/15;
          leaf.setTranslation(panel.position);
        }, 416 + 16 * i);
        for (let i = 0; i < 20; i++) setTimeout(() => {
          panel.position.y += 0.017;
          arm.scale.y -= 0.017;
          arm.position.y -= 0.0085;
          leaf.setTranslation(panel.position);
        }, 1200 + 16 * i);
      }
      return { started, enabled: !!contacts };
    };
  });
  await sleep(512);
  return page.evaluate(() => window.startTransfer());
}
