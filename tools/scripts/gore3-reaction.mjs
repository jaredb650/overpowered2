// Animation Studio sheet. Isolate the pose from the flash, the spray and the
// damage rolls. View from the front or from the side with REACTION_SIDE=1.
export async function before(page) {
  await page.addInitScript(() => {
    let s = 105;
    Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
}
export default async function reaction(page, { sleep }) {
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  await page.evaluate(({ side, led }) => {
    const { ctx } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, canvas = ctx.render.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    lab.settings.overlay = false;
    ctx.enemies.reset();
    ctx.render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.player.pitch = -0.265;
    const actors = [-1.08, 0, 1.08].map(x => {
      const e = lab.spawner.place('trooper', new V(x, 0, 6.78), 'off');
      e.yaw = side ? 1.25 : 0;
      return e;
    });
    window.startReactions = () => actors.map((e, i) => {
      const name = ['chest', 'armL', 'legR'][i];
      const bone = e.char.rig.bones.findIndex(b => b.region === name);
      if (bone < 0) throw Error('Missing ' + name);
      const p = e.char.bones[bone].getWorldPosition(new V());
      const dir = new V(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      p.addScaledVector(dir, i === 0 ? -0.16 : -0.045);
      if (i === 0) p.add(new V(0.11 * Math.cos(e.yaw), 0.075, -0.11 * Math.sin(e.yaw)));
      if (led) e.char.anim.braceImpact(bone, dir, 1.05, p);
      else e.char.anim.flinch(bone, dir, 0.86, p);
      if (i === 0) e.char.anim.holdWound(bone, p, 1.3, 0.20);
      return { name, bone, led, point: p.toArray() };
    });
  }, { side: process.env.REACTION_SIDE === '1', led: process.env.REACTION_LED !== '0' });
  await sleep(688);
  return page.evaluate(() => window.startReactions());
}
