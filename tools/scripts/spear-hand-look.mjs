// Spear-hand execution (scenes/spearHand.ts) D3 stills: plays it on the frozen clock to 3.4 s,
// then takes close stills of the chest hole on the fallen body at 0.75 m from front, behind, and side.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page, { shot }) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  const started = await page.evaluate(() => window.__exec.play());
  const at = Number(process.env.LOOK_AT ?? 3.4);
  await steady.frames(page, Math.round(at / (steady.FRAME_MS / 1000)));
  const metrics = await page.evaluate(() => ({ ...window.__exec.metrics(), spearHand: { ...globalThis.__spearHandMetrics } }));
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
  // Bone 2 is his chest; offsets are 0.75 m away from the chest bone on the fallen body.
  const shots = {
    front: [2, [0.0, 0.72, 0.21]],
    behind: [2, [0.0, 0.28, -0.70]],
    side: [2, [0.71, 0.24, 0.0]],
  };
  const names = (process.env.LOOK_SHOTS ?? 'front,behind,side').split(',');
  for (const name of names) if (shots[name]) await seat(shots[name][0], shots[name][1], name);
  return { started, ...metrics };
}
