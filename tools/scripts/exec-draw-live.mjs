// The quiet draw's live checks (scenes/katanaDraw.ts), on the frozen clock: plays the scene the URL names (katanaDraw) and
// reads every frame what only the real game can show. Returns one JSON object (shot.mjs prints it as scriptResult):
//
//   victimStill  per trunk bone (hips, spine, chest, neck): the longest run of frames it moved under 2 mm a frame while he was
//                alive and meant to move (before 0.45), and over the locked stretch (0.45 to 1.52) its smallest and median
//                movement a frame (a breath or a tremble must show: never frozen)
//   hipsDrift    cm his hips moved from where they were at 0.45, worst up to the kill
//   centreAt140  where his sternum is on the screen at 1.40 (-1..1 across, -1..1 up)
//   topMoved     cm his head moved from 1.52 to 1.70 (the top piece slides)
//   sounds       every sound played after the tap, with its scene time
//   wrists       the times the worst wrist (metrics) grew past 40 degrees, and to what
//   travel       metres the player moved from the start of the dash to its end
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=executions&exec=katanaDraw&state=stand&weapon=sword&cam=fp" \
//     --wait 0 --script tools/scripts/exec-draw-live.mjs --out <...>.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page) {
  await steady.ready(page, { until: 'window.__exec&&window.__exec.ready' });
  await page.evaluate(() => {
    const ctx = window.__op2.ctx;
    const log = (window.__drawLog = { sounds: [], t0: null });
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => {
      const run = window.__exec.x.run;
      if (run) log.sounds.push([id, +run.t.toFixed(3)]);
      return play(id, o);
    };
  });
  const started = await page.evaluate(() => window.__exec.play());
  const rows = [];
  const n = Math.round(2.3 / (steady.FRAME_MS / 1000));
  for (let i = 0; i < n; i++) {
    await steady.frames(page, 1);
    const row = await page.evaluate(() => {
      const x = window.__exec.x;
      const run = x.run;
      if (!run) return null;
      const e = window.__exec.victim();
      const ctx = window.__op2.ctx;
      const bones = [0, 1, 2, 3, 4].map(b => {
        const m = e.char.bones[b].matrixWorld.elements;
        return [m[12], m[13], m[14]];
      });
      // His sternum on the screen.
      const ch = e.char.bones[2].matrixWorld.elements;
      const v = { x: ch[12], y: ch[13] + 0.1, z: ch[14] };
      const cam = ctx.render.camera;
      cam.updateMatrixWorld();
      const p = new cam.position.constructor(v.x, v.y, v.z).project(cam);
      const me = ctx.player.position;
      return { t: run.t, roll: (x.bladeOut ?? 0) * 57.2958, inTurn: (x.bladeIn ?? 0) * 57.2958, alive: e.alive, bones, screen: [p.x, p.y, p.z], wristR: x.metrics.wristR, wristL: x.metrics.wristL, me: [me.x, me.y, me.z] };
    });
    if (row) rows.push(row);
    else if (rows.length > 0) break;
  }
  const sounds = await page.evaluate(() => window.__drawLog.sounds);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const names = ['hips', 'spine', 'chest', 'neck'];
  const victimStill = {};
  for (let b = 0; b < 4; b++) {
    let run = 0, worstRun = 0, worstAt = 0, frozen = 0, worstFrozen = 0;
    const locked = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], q = rows[i - 1];
      if (!r.alive) break;
      const d = dist(r.bones[b], q.bones[b]) * 1000;
      if (r.t > 0.2 && r.t < 0.45) {
        run = d < 2 ? run + (r.t - q.t) : 0;
        if (run > worstRun) { worstRun = run; worstAt = r.t; }
      } else if (r.t >= 0.47 && r.t < 1.52) {
        locked.push(d);
        frozen = d < 0.1 ? frozen + (r.t - q.t) : 0;
        worstFrozen = Math.max(worstFrozen, frozen);
      }
    }
    locked.sort((a, c) => a - c);
    victimStill[names[b]] = {
      stillRun: +worstRun.toFixed(3), at: +worstAt.toFixed(3),
      lockedMinMm: +(locked[0] ?? NaN).toFixed(3), lockedMedianMm: +(locked[locked.length >> 1] ?? NaN).toFixed(3),
      lockedFrozenFrames: locked.filter(d => d < 0.05).length, lockedFrames: locked.length, lockedLongestStill: +worstFrozen.toFixed(3),
    };
  }
  const at = t => rows.reduce((best, r) => (Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), rows[0]);
  const h45 = at(0.45).bones[0];
  let hipsDrift = 0;
  for (const r of rows) if (r.t >= 0.45 && r.t < 1.52) hipsDrift = Math.max(hipsDrift, dist(r.bones[0], h45) * 100);
  const wrists = [];
  let wr = 0, wl = 0;
  for (const r of rows) {
    if (r.wristR > Math.max(40, wr)) wrists.push(['R', +r.t.toFixed(3), +r.wristR.toFixed(1)]);
    if (r.wristL > Math.max(40, wl)) wrists.push(['L', +r.t.toFixed(3), +r.wristL.toFixed(1)]);
    wr = Math.max(wr, r.wristR);
    wl = Math.max(wl, r.wristL);
  }
  const s = at(0.38).me, e = at(0.52).me;
  // The blade's roll outside the scene's turns, added up (the core's bladeRoll): where it grows.
  const roll = [];
  for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i].roll - rows[i - 1].roll) > 0.3) roll.push([+rows[i].t.toFixed(3), +(rows[i].roll - rows[i - 1].roll).toFixed(2)]);
  return {
    started, frames: rows.length, victimStill, hipsDrift: +hipsDrift.toFixed(2),
    centreAt140: at(1.4).screen.slice(0, 2).map(v => +v.toFixed(3)),
    topMoved: +(dist(at(1.7).bones[4], at(1.52).bones[4]) * 100).toFixed(1),
    travel: +Math.hypot(e[0] - s[0], e[2] - s[2]).toFixed(3),
    sounds, wrists, roll,
  };
}
