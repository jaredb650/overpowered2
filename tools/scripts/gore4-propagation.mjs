// Animation Studio. From the same player camera, isolate the animation targets or run the live combat path.
import { appendFileSync } from 'node:fs';

export default async function propagation(page, h) {
  const trace = process.env.PROP_TRACE;
  if (trace) await page.exposeFunction('writeTrace', row => appendFileSync(trace, JSON.stringify(row) + '\n'));
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await h.sleep(96);
  }
  return page.evaluate(({ play, angle }) => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor, render = ctx.render;
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(0.016); frame(true); };
    if (play) {
      ctx.weapons.give('smg');
      ctx.weapons.switchTo('smg');
      ctx.weapons.refillMagazines();
    } else {
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
      render.viewScene.visible = false;
      if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    }
    for (let i = 0; i < 44; i++) step();
    const positions = play ? [0] : [-1.19, 0, 1.19];
    const actors = positions.map((x, i) => {
      const e = lab.spawner.place(i === 1 ? 'husk' : 'trooper', new V(x, 0, play ? 5.67 : 6.9), 'off');
      e.yaw = play ? 0 : angle;
      if (play === 'burst') {
        e.health = e.maxHealth = 900;
        for (const limb of e.limbHp.keys()) e.limbHp.set(limb, 10000);
      }
      return e;
    });
    ctx.player.pitch = play ? -0.073 : -0.278;
    for (let i = 0; i < 50; i++) step();
    const strike = (e, region, side, size) => {
      const c = e.char, bone = c.rig.bones.findIndex(b => b.region === region);
      const dir = new V(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      const p = c.bones[bone].getWorldPosition(new V()).addScaledVector(dir, -0.12);
      if (region === 'chest') p.add(new V(0.13 * side * Math.cos(e.yaw), 0.08, -0.13 * side * Math.sin(e.yaw)));
      if (e === actors[1]) c.anim.flinch(bone, dir, size, p);
      else c.anim.braceImpact(bone, dir, size, p, { kind: 'bullet', lateral: side * 0.13 });
    };
    let n = 0, hits = 0;
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy !== actors[0]) return;
      hits++;
      window.writeTrace?.({ n, hit: damage.region, point: damage.point.toArray(), hp: enemy.health });
    });
    game.frame = () => {
      if (play) {
        if (n === 0 || n === (play === 'burst' ? 14 : 2)) ctx.input.simulate('fire', n === 0);
      } else if (n === 0) {
        strike(actors[0], 'chest', 1, 1.05);
        strike(actors[1], 'armL', 1, 0.85);
        strike(actors[2], 'shinR', -1, 1.1);
      } else if (n === 10) {
        strike(actors[0], 'armR', -1, 0.86);
        strike(actors[1], 'chest', -1, 0.86);
        strike(actors[2], 'armL', 1, 1.1);
      }
      step();
      if (window.writeTrace) {
        const c = actors[0].char, chain = c.anim.chain;
        const pos = i => c.bones[i].getWorldPosition(new V()).toArray();
        const pressures = chain && ['collar', 'ribs', 'down', 'elbow', 'wrist', 'prop'].map(k => chain[k].pressure);
        window.writeTrace({ n, ms: (n + 1) * 16, actual: ctx.time.elapsed, hits, hp: actors[0].health, pressures,
          left: pos(7), right: pos(10), shoulder: pos(5), hips: pos(0), head: pos(4), physical: !!actors[0].physical });
      }
      n++;
    };
    if (play) game.frame();
    return { play, angle, hits, health: actors[0].health, actors: actors.map(e => e.id), gl: render.renderer.getContext().getError() };
  }, { play: process.env.PROP_PLAY, angle: Number(process.env.PROP_ANGLE ?? -0.53) });
}
