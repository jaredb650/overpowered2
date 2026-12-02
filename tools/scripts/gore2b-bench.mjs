// Gore overhaul 2b: what the cap on the full inner body saves (characters/insideCap.ts). Stage 1's bench
// (underskin-bench.mjs: bodies on screen, opened, timed with the game loop stopped), with the cap's ranking run after the
// bodies are opened, as gore runs it each frame in play. Compare `?insides=48` (no cap) with the default 6:
//
//   node tools/shot.mjs --port <yours> --url "/?map=range&insides=6" --dpr 2 --w 1440 --h 900 --wait 500 --timeout 400 \
//     --quiet --script tools/scripts/gore2b-bench.mjs --out tools/out/<you>/bench.png        (UB_BODIES=12 and the rest as there)
export { default } from './underskin-bench.mjs';

export const before = page => page.addInitScript(() => {
  let ub;
  Object.defineProperty(window, '__ub', {
    configurable: true,
    get: () => ub,
    set: v => {
      const open = v.open;
      v.open = async () => {
        const r = open();
        const cap = await import('/src/characters/insideCap.ts');
        const flags = await import('/src/core/devflags.ts');
        window.__wanted = cap.rankInsides(window.__op2.ctx.player.position, flags.DevFlags.insideCap);
        return r;
      };
      ub = v;
    },
  });
});
