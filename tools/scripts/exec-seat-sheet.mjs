// Executions: tools/scripts/exec-sheet.mjs with the side camera put where you want it, for a close look at one part of a
// man (his elbow, his head) that the test page's fixed side camera shows too small. The page is `cam=side`.
//
//   EXEC_SEAT="1.0,1.6,4.7,0,1.55,4.2" EXEC_FROM=1.5 node tools/sheet.mjs --port <yours> \
//     --url "/?sandbox=executions&exec=boneSpear&state=stand&cam=side" --until "window.__exec&&window.__exec.ready" \
//     --script tools/scripts/exec-seat-sheet.mjs --out <...>.png
//
// EXEC_SEAT is the camera's place and the point it looks at, world metres: x,y,z,tx,ty,tz. On the test page the player
// stands at (0, 0, 6) facing -Z and the man at (0, 0, 4). EXEC_FROM as in exec-sheet.mjs.
import * as steady from './lib/steady.mjs';

export default async function (page) {
  const seat = (process.env.EXEC_SEAT ?? '').split(',').map(Number);
  const started = await page.evaluate(s => {
    const ok = window.__exec.play();
    if (s.length === 6 && s.every(Number.isFinite)) {
      const [x, y, z, tx, ty, tz] = s;
      const dx = tx - x, dy = ty - y, dz = tz - z;
      window.__exec.ctx.camera.setSeat({
        position: window.__exec.ctx.render.camera.position.clone().set(x, y, z),
        yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0, shake: 0,
      });
    }
    return ok;
  }, seat);
  const from = Number(process.env.EXEC_FROM ?? 0);
  const frames = Math.round(from / (steady.FRAME_MS / 1000));
  if (frames > 0) await steady.frames(page, frames);
  return { started, from, frames };
}
