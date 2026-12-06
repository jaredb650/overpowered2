// The bone spear execution (scenes/boneSpear.ts): plays it on the frozen clock, returns the core's numbers and the scene's
// own (`__boneSpearMetrics`), and takes close stills of what it leaves: his head from the front, the side and behind, and
// his elbow, with the camera put round the body where it came to rest. The page is `cam=fp` (the test page's side camera does not
// start a scene on the frozen clock); the camera is taken from the player once the stills begin.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=boneSpear&state=stand&cam=fp" --wait 0 \
//     --script tools/scripts/bone-spear-look.mjs --out tools/out/<you>/look.png --w 1440 --h 900
//
// LOOK_AT=<seconds> stops there instead of running to the end (1.2: just after the elbow; 1.6: the spear aimed).
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page, { shot }) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const started = await page.evaluate(() => window.__exec.play());
  const at = Number(process.env.LOOK_AT ?? 3.6);
  await steady.frames(page, Math.round(at / (steady.FRAME_MS / 1000)));
  const metrics = await page.evaluate(() => ({ ...window.__exec.metrics(), scene: { ...globalThis.__boneSpearMetrics } }));
  const seat = async (bone, off, name) => {
    await page.evaluate(([bone, off]) => {
      const x = window.__exec;
      x.ctx.render.viewScene.visible = false;
      const b = x.victim().char.bones[bone];
      b.updateWorldMatrix(true, false);
      const at = x.ctx.render.camera.position.clone().setFromMatrixPosition(b.matrixWorld);
      const pos = at.clone();
      pos.x += off[0]; pos.y += off[1]; pos.z += off[2];
      const dx = at.x - pos.x, dy = at.y - pos.y, dz = at.z - pos.z;
      x.ctx.camera.setSeat({ position: pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0, shake: 0 });
    }, [bone, off]);
    await steady.frames(page, 2);
    await shot(name);
  };
  // Bone 4 is his head, 6 his left forearm (the elbow is its joint).
  await seat(4, [0.0, 0.25, 0.75], 'head-a');
  await seat(4, [0.75, 0.3, 0.0], 'head-b');
  await seat(4, [0.0, 0.3, -0.75], 'head-c');
  await seat(4, [-0.75, 0.3, 0.0], 'head-d');
  await seat(4, [0.1, 0.8, 0.1], 'head-top');
  await seat(6, [0.45, 0.2, 0.45], 'elbow');
  return { started, ...metrics };
}
