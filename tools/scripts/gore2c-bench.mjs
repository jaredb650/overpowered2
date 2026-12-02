// Gore overhaul 2c: what torn limb stumps cost. Stage 1's bench (underskin-bench.mjs: bodies on screen at 3 to 8 m, the
// game loop stopped, each frame timed with a GPU sync at both ends), with its "opened" step replaced by cutting two limbs
// off every body through gore's own sever path: an arm at the elbow and a leg at the knee, so every body carries two
// stumps and its two loose limbs hang where they were cut with their torn ends on. Compare with the baked caps:
//
//   UB_BODIES=12 node tools/shot.mjs --port <yours> --url "/?map=range" --dpr 2 --w 1440 --h 900 --wait 500 --timeout 400 \
//     --quiet --script tools/scripts/gore2c-bench.mjs --out tools/out/<you>/bench-new.png
//   ... --url "/?map=range&tornstumps=0&boneshards=0" ... --out tools/out/<you>/bench-old.png
//
// Read `opened` (up close), `openedNextLevel` and `openedFar` (the bodies' stumps at their next levels of detail).
export { default } from './underskin-bench.mjs';

export const before = page => page.addInitScript(() => {
  let ub;
  Object.defineProperty(window, '__ub', {
    configurable: true,
    get: () => ub,
    set: v => {
      v.open = () => {
        const { ctx } = window.__op2;
        const P = ctx.player;
        let stumps = 0, bodies = 0;
        for (const e of [...ctx.enemies.alive]) {
          if (!e.char || !e.alive) continue;
          bodies++;
          for (const [region, bone, type, source] of [['forearmL', 6, 'bullet', 'ultramag'], ['shinR', 15, 'pellet', 'shotgun']]) {
            const at = e.char.bones[bone].getWorldPosition(P.eye.clone());
            ctx.gore.sever(e.char, region, { type, source, amount: 150, force: 60, point: at, dir: at.clone().sub(P.eye).normalize(), bone });
          }
        }
        ctx.render.scene.updateMatrixWorld(true);
        ctx.render.scene.traverse(o => { if (o.name?.startsWith('stump:limb') && o.visible) stumps++; });
        return { bodies, stumps };
      };
      ub = v;
    },
  });
});
