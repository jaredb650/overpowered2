// OP2 animation studio, game on /?map=range. Keep motion on the normal game clock.
export default async function wall(page, { sleep }) {
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  await page.evaluate(async ({ mode, side }) => {
    const { ctx } = window.__op2;
    const three = performance.getEntriesByType('resource').find(e => e.name.includes('/deps/three.js?'));
    const { Mesh, BoxGeometry, MeshStandardMaterial, Vector3: V } = await import(three?.name ?? '/node_modules/three/build/three.module.js');
    ctx.render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    const canvas = ctx.render.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    const lab = window.__lab;
    lab.settings.overlay = false;
    ctx.enemies.reset();
    const eye = side ? new V(-1.85, 0.15, 8.25) : new V(-0.24, 0.04, 9.02);
    ctx.player.teleport(eye, Math.atan2(eye.x - 0.15, eye.z - 7.4));
    ctx.player.pitch = side ? -0.36 : -0.33;
    const e = lab.spawner.place('trooper', new V(0, 0, 7), 'off');
    e.yaw = 0;
    const p = new V(0.99, 1.1, 7.45);
    const box = ctx.physics.addStaticBox(p, new V(0.25, 1.1, 0.7), null, 'concrete');
    ctx.physics.flushQueries();
    const mesh = new Mesh(new BoxGeometry(0.5, 2.2, 1.4), new MeshStandardMaterial({ color: 0x698399 }));
    mesh.position.copy(p);
    ctx.render.scene.add(mesh);
    window.startStumble = () => {
      const c = e.char;
      ctx.gore.giveBack(c);
      e.physical = false;
      const dir = new V(0.7, 0, 1).normalize();
      c.anim.stumble(dir, 0.5, 2);
      const started = ctx.gore.knockdown(c, { velocity: dir.multiplyScalar(1.65), stumble: { seconds: 2.5, budget: 0.85 } });
      if (started) ctx.enemies.model.offFeet(e);
      const rag = ctx.gore.owned.get(c)?.rag;
      const drive = rag?.muscle?.collapse;
      let fired = false;
      window.plantTrace = [];
      const update = ctx.gore.update.bind(ctx.gore);
      ctx.gore.update = function (...args) {
        const plant = drive?.handSupport;
        if (mode !== 'recover' && !fired && plant?.phase === 'hold' && plant.load > 0.45) {
          fired = true;
          if (mode === 'loss') {
            mesh.visible = false;
            ctx.physics.world.removeCollider(box, true);
          }
          if (mode === 'impact') {
            const point = c.bones[2].getWorldPosition(new V());
            ctx.gore.knockdown(c, { impulses: [{ bone: 2, point, impulse: new V(-110, 0, 0) }], cost: 0.95 });
          }
        }
        const result = update(...args);
        if (window.plantTrace.length < 120) {
          const h = c.bones[7].getWorldPosition(new V());
          const hit = c.rig.bones[7].hit;
          const skin = new V(...hit.to).applyMatrix4(c.bones[7].matrixWorld);
          skin.x += hit.radius;
          const p = drive?.handSupport;
          window.plantTrace.push({
            ms: (window.plantTrace.length + 1) * 16, time: drive?.time, phase: p?.phase, reason: p?.loss,
            load: p?.load, push: p?.wall?.push, active: rag.active, spring: p?.spring, impulse: p?.impulse, blend: p?.blend,
            hips: c.bones[0].getWorldPosition(new V()).toArray(), hand: h.toArray(), skin: skin.toArray(), can: c.anim.canPlantHand(1),
            shoulder: rag.parts.find(p => p.bone === 5)?.p.toArray(), target: p?.wall?.wrist?.toArray(), drift: drive?.drift.toArray(), standing: ctx.gore.downed(c)?.standing,
            current: ctx.gore.owned.get(c)?.rag === rag, back: ctx.gore.handedBack(c), fired,
          });
        }
        return result;
      };
      return { started, mode, side, held: !!drive, canPlant: c.anim.canPlantHand(1), hasCapsule: !!rag?.handCollider(7) };
    };
  }, { mode: process.env.WALL_MODE ?? 'recover', side: process.env.WALL_SIDE === '1' });
  await sleep(512);
  return page.evaluate(() => window.startStumble());
}
