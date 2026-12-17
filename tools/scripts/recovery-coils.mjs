// Range scene for the actual strand pool, its normal surfaces and the character spill.
// "split" and "loop" use the real character. The other takes isolate the same solver.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './recovery-range.mjs';

export default async function coils(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 95000 });
  const e = process.env;
  const config = {
    take: e.TAKE ?? 'loose',
    level: +(e.LEVEL ?? 1.035),
    actor: e.ACTOR ?? 'trooper',
    n: +(e.N ?? 182),
    hz: +(e.HZ ?? 60),
    first: +(e.FROM ?? 0),
    skip: +(e.SKIP ?? 8),
    seed: +(e.SEED ?? 7),
    target: e.TARGET?.split(',').map(Number),
    eye: e.EYE?.split(',').map(Number),
    fov: +(e.FOV ?? 44),
    sheet: !!e.OP2_SHEET,
    wind: +(e.WIND ?? 1),
    roll: +(e.ROLL ?? 0),
  };
  const { images, ...data } = await page.evaluate(async o => {
    const { ctx, game } = window.__op2,
      { gore, render, time, physics, player } = ctx;
    const V = player.eye.constructor;
    const { camera, renderer } = render,
      gl = renderer.getContext(),
      lab = window.__lab;
    const frame = game.frame.bind(game),
      tick = time.tick.bind(time);
    game.frame = time.tick = () => {};
    render.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.08, 7), 0);
    player.modifiers.invulnerable = true;
    for (let i = 0; i < 60; i++) {
      tick(1 / 60);
      frame(true);
    }
    render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    for (const el of document.body.children) if (!el.contains(renderer.domElement)) el.style.visibility = 'hidden';
    for (const el of renderer.domElement.parentElement.children) if (el !== renderer.domElement) el.style.visibility = 'hidden';
    let seed = o.seed;
    Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
    time.elapsed = time.realElapsed = time.playerElapsed = 3;
    time.frame = 180;
    const point = (x, y, z) => new V(x, y, z + 4);
    const field = gore.ropes,
      { take } = o;
    const images = [],
      track = [];
    let a,
      b,
      aim = [0, 0.23, 0.24],
      view = [0.03, 1.42, 1.34],
      c;
    if (take === 'loose' || take === 'payout') {
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.64,
          h = 0.52 + 0.11 * i;
        field.spill(
          point(x, h, -0.24),
          new V((i - 1) * 0.12, 0.28, 1.6 * o.wind),
          0.83,
          o.seed + i,
          take === 'payout' ? { coilRadius: 0.035, payOut: 0.22 } : undefined,
        );
      }
      aim = [0, 0.08, 0.2];
      view = [0, 1.5, 0.64];
    } else if (take === 'split' || take === 'loop' || take === 'wound') {
      c = ctx.characters.spawn(o.actor);
      c.setLod(0, true);
      render.scene.add(c.root);
      c.root.position.set(0, 0, 4);
      c.root.updateMatrixWorld(true);
      if (take === 'split') {
        const p = point(0, o.level, 0);
        gore.slice(c, p, new V(0.1, 1, 0.08).normalize(), {
          amount: 200,
          type: 'slash',
          point: p.clone(),
          dir: new V(1, 0.05, 0).normalize(),
          source: 'greatsword',
          force: 0,
        });
        aim = [0.34, 0.36, 0.1];
        view = [-0.74, 1.3, 1.65];
      } else {
        if (take === 'wound')
          gore.wound(
            c,
            {
              amount: 30,
              type: 'pellet',
              point: point(0, 1.075, 0.145),
              dir: new V(0, 0, -1),
              force: 0,
              source: 'shotgun',
              bone: 1,
              region: 'abdomen',
              spill: true,
            },
            0.72,
          );
        else gore.eviscerate(c, point(0, 1.05, 0.15), new V(0, 0, -1));
        aim = [0, 0.82, 0.1];
        view = [0.46, 0.15, 1.16];
      }
    } else {
      const code = await (await fetch('/src/gore/rope.ts')).text();
      const { Object3D } = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
      a = new Object3D();
      b = new Object3D();
      a.position.copy(point(0, 0.99, 0));
      b.position.copy(point(0.045, 0.96, 0.02));
      render.scene.add(a, b);
      if (take === 'hang') field.hang(a, new V(), a, 0.94);
      else if (take === 'both') field.hang(a, new V(-0.13, 0, 0), a, 1, new V(0.13, 0, 0));
      else if (take === 'drag')
        field.hang(a, new V(), a, 1, undefined, { coiled: true, inwardDir: new V(0, 1, 0), spillDir: new V(0, -1, 0.45) });
      else if (take === 'stretch')
        field.hang(a, new V(), a, 0.8, undefined, {
          coiled: true,
          inwardDir: new V(0, 1, 0),
          spillDir: new V(0, -1, 0.55),
          opposite: { mesh: b, side: { capCenter: new V(), capNormal: new V(0, -1, 0) } },
        });
      else throw Error(take);
      aim = take === 'stretch' ? [0.2, 0.66, 0] : [0, 0.51, 0];
      view = [0.42, 0.14, 1.53];
    }
    const focus = point(...(o.target ?? aim));
    const eye = new V(...(o.eye ?? view));
    const drawCamera = () => {
      camera.position.copy(focus).add(eye);
      camera.lookAt(focus);
      camera.rotateZ(o.roll);
      camera.fov = o.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    drawCamera();
    const ease = x => {
      x = Math.max(0, Math.min(x, 1));
      return x * x * (3 - 2 * x);
    };
    let f = 0;
    window.coilRender = () => {
      if (f >= o.n) return;
      tick(1 / o.hz);
      const t = f / o.hz;
      if (take === 'stretch') {
        b.position.x = 0.045 + 0.65 * ease((t - 0.35) * 1.8) - 0.64 * ease((t - 0.95) * 1.8) + 1.12 * ease((t - 1.96) * 1.3);
      } else if (take === 'drag') {
        a.position.y = 0.62 - 0.48 * ease((t - 0.4) * 2) + 0.62 * ease((t - 2) * 2.3);
        a.position.x = -0.4 + 1.25 * ease((t - 1.4) * 1.25);
      } else if ((take === 'loop' || take === 'wound') && f === Math.round(0.8 * o.hz)) {
        gore.ragdoll(c, { limp: true, velocity: new V(0, 0, -1) });
      }
      const start = performance.now();
      physics.step(time.dt);
      gore.update();
      const cost = performance.now() - start;
      drawCamera();
      const draw = o.sheet || (f >= o.first && o.skip > 0 && (f - o.first) % o.skip === 0);
      if (draw) render.render();
      track.push({
        f,
        cost,
        halves:
          take === 'split'
            ? gore.sliced.halves.flatMap(h => {
                const r = h.rag;
                return r?.active ? [{ root: r.build.chainRoot, bones: r.parts.map(p => p.bone), vest: !!r.ribs }] : [];
              })
            : undefined,
        organs: gore.chunks.aliveOrgans.length,
        ropes: field.ropes
          .filter(r => r.alive)
          .map(r => ({
            id: r.serial,
            both: r.looped,
            fixed: !!r.target,
            other: !!r.other,
            thick: r.thick,
            segment: r.segment,
            targetSegment: r.targetSegment,
            rest: r.restAt,
            pull: r.pull,
            contact: r.contact?.active,
            release: r.releasedAt,
            points: [...r.x].map(x => Math.round(x * 10000)),
          })),
      });
      if (gl.getError() || gl.isContextLost()) throw Error('render failed');
      if (draw && !o.sheet) images.push([f, renderer.domElement.toDataURL('image/jpeg', 0.96).split(',')[1]]);
      f++;
    };
    if (o.sheet) game.frame = window.coilRender;
    else for (let i = 0; i < o.n; i++) window.coilRender();
    return { images, config: o, detail: field.detail, query: location.search, track };
  }, config);
  for (const [i, bytes] of images) writeFileSync(join(outDir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(bytes, 'base64'));
  return data;
}
