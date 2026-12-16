import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
// Run with tools/shot.mjs against a private Vite range. Save image samples under --out.
// Replaying measured contacts isolates storage and handoff from AI and combat.
export default async function archive(page, {outDir}) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const result=await page.evaluate(async () => {
    const { ctx, game } = window.__op2;
    const { HumanoidBone: B } = await import('/src/characters/rig.ts');
    const { raySkin } = await import('/src/gore/surface.ts');
    const { nextCapsuleHit } = await import('/src/gore/raycast.ts');

    const V = ctx.player.eye.constructor;
    ctx.enemies.reset();
    const enemy = window.__lab.spawner.place('trooper', new V(8, 0, -6), 'off');
    enemy.yaw = 0;
    for (let i = 0; i < 22; i++) await new Promise(requestAnimationFrame);
    game.frame = () => {};
    const c = enemy.char;
    c.setLod(0, true);
    c.root.updateMatrixWorld(true);
    const check = (ok, msg) => { if (!ok) throw Error(msg); };
    const sample = (at, front = true) => {
      const p = nextCapsuleHit(), dir = new V(0, 0, front ? -1 : 1);
      if (!raySkin(c.mesh, c.rig, null, at.clone().addScaledVector(dir, -0.8), dir, 1.6, p) || !p.surface) return;
      const surface = { ...p.surface, point: p.surface.point.clone(), normal: p.surface.normal.clone() };
      return { point: p.point.clone(), kind: 0, bone: p.bone, surface, dir, radius: 0.0125, depth: 0.05, ragged: 0.4 };
    };
    const world = i => c.bones[i].getWorldPosition(new V());

    const render = ctx.render, camera = render.camera, shots = [], log = [];
    const patch = () => c.inside?.children.find(o => o.name === 'torn-surface');
    const center = world(B.chest).add(new V(0, -0.108, 0));
    camera.position.copy(center).add(new V(0, 0.025, 0.72));
    camera.lookAt(center);
    camera.fov = 40;
    camera.updateProjectionMatrix();
    render.viewScene.visible = false;
    render.dynamicResolution.enabled = false;
    const save = name => {
      c.skeletonDirty = true;
      render.render();
      check(!render.renderer.getContext().getError(), 'GL error ' + name);
      const image = render.renderer.domElement.toDataURL('image/webp', 0.98).split(',')[1];
      shots.push({name,image});
      const g = patch()?.geometry;
      const tint = g?.attributes.aTint;
      let vertices = 0;
      for (let i = 0; i < (tint?.count ?? 0); i++) if ((tint.getW(i) >> 3) === 12) vertices++;
      log.push({name,marks:c.book.count,cells:c.book.cells.length,
        retired:c.book.cells.filter(s=>s.slot < 0).length,vertices,
        triangles:(g?.index.count || 0) / 3});
    };
    const front = [], rear = [], costs = [];
    for (let y = -3; y <= 3; y++) for (let x = -2; x <= 2; x++) {
      const at = center.clone().add(new V(x * 0.061, y * 0.055, 0));
      const f = sample(at), r = sample(at, false);
      if (f) front.push(f);
      if (r) rear.push(r);
    }
    check(front.length >= 24 && rear.length >= 23,'insufficient opposing contacts');
    const add = h => {
      const t = performance.now(); c.wound(h); costs.push(performance.now()-t);
    };
    save('clear');
    front.slice(0,27).forEach(add);
    save('front');
    rear.forEach(add);
    save('retired');
    const g = patch();
    check(!!g && log.at(-1).vertices > 80, 'No retired marks');
    g.visible = false;
    save('hidden');
    g.visible = true;
    c.setLod(2, true);
    check(!g.visible, 'Far patch');
    c.setLod(0,true);
    save('returned');
    const state = c.snapshot(), first = c.book.cells.findIndex(s => !s.visible);
    check(first >= 0 && first < 27,'No front pressure');
    c.reset();
    check(!c.book.cells.length,'Pool history');
    c.restore(state);
    c.setLod(0,true);
    c.root.updateMatrixWorld(true);
    save('restored');
    check(log.at(-1).vertices === log[2].vertices, 'Snapshot changed marks');
    add(front[first]);
    save('reopened');
    check(c.book.cells[first].hits === 2 && c.book.cells[first].visible, 'Cannot reopen');
    costs.sort((a,b)=>a-b);
    const percentile=f=>costs[Math.floor((costs.length-1)*f)];
    return { shots, log, ms: {median:percentile(.5),p95:percentile(.95),max:percentile(1)} };
  });
  for (const { name, image } of result.shots) writeFileSync(join(outDir,name+'.webp'),Buffer.from(image,'base64'));
  return { log:result.log, ms:result.ms };
}
