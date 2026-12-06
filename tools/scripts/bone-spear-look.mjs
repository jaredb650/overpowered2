// The bone spear execution (scenes/boneSpear.ts): plays it on the frozen clock, returns the core's numbers and the scene's
// own (`__boneSpearMetrics`), and takes close stills of what it leaves: his head from the front, the side and behind, and
// his elbow, with the camera put round the body where it came to rest. The page is `cam=fp` (the test page's side camera does not
// start a scene on the frozen clock); the camera is taken from the player once the stills begin.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=boneSpear&state=stand&cam=fp" --wait 0 \
//     --script tools/scripts/bone-spear-look.mjs --out tools/out/<you>/look.png --w 1440 --h 900
//
// LOOK_AT=<seconds> stops there instead of running to the end (1.2: just after the elbow; 1.6: the spear aimed).
// LOOK_SHOTS=<names> picks the stills, in order: head-a, head-b, head-c, head-d, head-top, elbow, elbow-near, elbow-left.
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
  const shots = {
    'head-a': [4, [0.0, 0.25, 0.75]], 'head-b': [4, [0.75, 0.3, 0.0]], 'head-c': [4, [0.0, 0.3, -0.75]], 'head-d': [4, [-0.75, 0.3, 0.0]],
    'head-top': [4, [0.1, 0.8, 0.1]], elbow: [6, [0.45, 0.2, 0.45]], 'elbow-near': [6, [-0.05, 0.12, 0.5]], 'elbow-left': [6, [-0.5, 0.1, 0.1]],
  };
  // Each still moves the frozen clock on two frames: with LOOK_AT, name the one or two that matter first.
  const names = (process.env.LOOK_SHOTS ?? 'head-a,head-b,head-c,head-d,head-top,elbow').split(',');
  for (const name of names) if (shots[name]) await seat(shots[name][0], shots[name][1], name);
  return { started, ...metrics };
}
