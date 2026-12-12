// The whip snap (executions/scenes/whipSnap.ts) looked at: stills at the moments of the scene on the frozen clock, and the
// scene's numbers. WS_AT is a comma list of seconds (default the key moments); WS_SIDE=1 shows it from a seat beside the two.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=whipSnap&state=floor&behind=1" --w 1440 --h 900 \
//     --wait 0 --script tools/scripts/whip-snap-look.mjs --out tools/out/<you>/ws.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

const AT = (process.env.WS_AT ?? '0.1,0.24,0.4,0.59,0.705,0.85,0.935,0.992,1.04,1.06,1.13,1.26,1.43,1.56,1.68,1.8,1.94,2.2')
  .split(',').map(Number);

export default async function (page, h) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  // On the frozen clock he needs a while longer than the page's own settle to get down on his belly.
  await steady.frames(page, Number(process.env.WS_SETTLE ?? 400));
  // WS_SEAT "x,y,z,tx,ty,tz": a fixed camera there looking there, the arms not drawn.
  const seat = process.env.WS_SEAT?.split(',').map(Number);
  const started = await page.evaluate(() => window.__exec.play());
  if (seat) {
    await page.evaluate(([x, y, z, tx, ty, tz]) => {
      const c = window.__exec.ctx;
      const dx = tx - x, dy = ty - y, dz = tz - z;
      const pos = c.player.position.clone().set(x, y, z);
      c.camera.setSeat({ position: pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0, shake: 0 });
      c.render.viewScene.visible = false;
    }, seat);
  }
  const rows = [];
  let done = 0;
  for (const at of AT) {
    const frames = Math.round(at / (steady.FRAME_MS / 1000));
    await steady.frames(page, Math.max(0, frames - done));
    done = Math.max(done, frames);
    await h.shot(`t${String(Math.round(at * 1000)).padStart(4, '0')}`);
    rows.push(await page.evaluate(t => {
      const x = window.__exec.x, c = window.__exec.ctx;
      const m = x.metrics;
      // The right wrist's bend on this frame, as the core measures it (forearm's line seen in the hand's frame).
      let bend = 0;
      const hands = c.viewmodel.execHands;
      if (x.active && hands) {
        const arm = hands.arm('R'), fore = arm.bones[1], hand = arm.bones[3];
        const v = hand.position.clone().sub(fore.position).normalize().applyQuaternion(hand.quaternion.clone().invert());
        bend = Math.max(Math.abs(Math.atan2(-v.y, -v.z)), Math.abs(Math.atan2(-v.x, -v.z))) * 180 / Math.PI;
      }
      return { t, bend: +bend.toFixed(1), active: x.active, alive: window.__exec.victim().alive, wristR: +m.wristR.toFixed(1), armEnd: m.armEndSeen, cam: +m.camNearest.toFixed(2), kills: m.kills, eye: +c.player.eye.y.toFixed(2) };
    }, at));
  }
  await steady.frames(page, 60);
  const end = await page.evaluate(() => {
    const m = window.__exec.x.metrics;
    return { wristR: m.wristR, armEndSeen: m.armEndSeen, playerDamage: m.playerDamage, fovRatio: m.fovRatio, kills: m.kills, standError: m.standError, camNearest: m.camNearest };
  });
  return { started, rows, end };
}
