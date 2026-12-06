// A trigger for tools/clip.mjs (main checkout) on the executions test page: the music off so the scene's own sounds can be
// judged, then the scene the URL names, recorded in real time with the game's sound.
//
//   node /home/jared/jared/overpowered2/tools/clip.mjs --port <yours> --url "/?sandbox=executions&exec=boneSpear&state=stand&cam=fp" \
//     --until "window.__exec&&window.__exec.ready" --script tools/scripts/exec-clip.mjs --seconds 3.4 --w 1440 --h 900 --dpr 2 \
//     --out tools/out/review/<job>/<name>.mp4
export default async function setup(page) {
  // Master, effects, music: the playlist would sit over every blow.
  return page.evaluate(() => {
    window.__exec.ctx.audio.setVolumes?.(0.8, 1, 0);
    return true;
  });
}

export async function during(page) {
  return page.evaluate(() => window.__exec.play());
}
