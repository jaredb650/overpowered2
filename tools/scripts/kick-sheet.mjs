// Trigger for tools/sheet.mjs: one kick's legs on the viewmodel test page, seen in first person, with its camera cues
// (kicks-and-parkour plan 8.3, views V1 to V3). The move starts right after the trigger; frames follow.
//
//   KICK=kick KICK_SLOW=4 node tools/sheet.mjs --port <yours> --url "/?sandbox=viewmodels&weapon=smg&engine=1" \
//     --script tools/scripts/kick-sheet.mjs --frames 144 --every 16 --pick 24 --w 1440 --h 900 --out tools/out/<you>/kick-slow.png
//
// KICK        the move (a KickMove: kick, diveKick, tornadoL, stomp, wallKickR, ...). Default kick.
// KICK_SLOW   play it this many times slower (the whole page's clock runs slower). Default 1: its real length.
// KICK_HIT=0  leave the hit out (a miss). Otherwise `rig.kickHit(1)` is called when the move reaches its `impactAt`.
// KICK_VARIANT, KICK_AIM  the frame's `variant` and `aim` (viewmodels/kicks/types.ts). Default 0.
// KICK_CUES=0 leaves the camera still (for a before/after of the legs alone). On a build from before the kicks were split
//             (no viewmodels/kicks), the move's length comes from melee/Kick.ts and the camera is left still.
//
// The move's cues (viewmodels/kicks) are played on the page's world camera: `cam` through the game camera's own kick
// spring, `fov` as the game's FOV punch, `camY` as the game camera's lift, `camTurn` as its held turn or full spin, and a `hit` cue with
// `afterHit` that long after the hit, as Kick plays them. Shake and sounds are not drawn (the sheet is silent and steady).
const IMPORTS = ['/src/weapons/viewmodels/kicks/index.ts', '/src/weapons/melee/kickData.ts', '/src/player/moveMath.ts', '/src/player/tuning.ts', '/src/player/CameraRig.ts', '/src/core/track.ts'];

export default async function kickSheet(page, h) {
  const opts = {
    move: process.env.KICK ?? 'kick',
    slow: Number(process.env.KICK_SLOW ?? 1) || 1,
    hit: process.env.KICK_HIT !== '0',
    variant: Number(process.env.KICK_VARIANT ?? 0),
    aim: Number(process.env.KICK_AIM ?? 0),
    cues: process.env.KICK_CUES !== '0',
    imports: IMPORTS,
  };
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__vm?.rig)) break;
    await h.sleep(250);
  }
  return page.evaluate(async ({ move, slow, hit, variant, aim, cues, imports }) => {
    const { rig, ctx } = window.__vm;
    let def;
    let T;
    let springStep;
    let VIEW;
    let liftShape = null;
    let spinYaw;
    // The kick's own camera path (CameraRig.path): pitch, yaw, roll, height.
    let path = null;
    let viewAt = null;
    const view = new Float64Array(4);
    let clock = 0;
    try {
      const [kicks, data, math, tuning, rigMod, track] = await Promise.all(imports.map(p => import(p)));
      liftShape = rigMod.liftShape ?? null;
      path = kicks.KICK_CAMS?.[move] ?? null;
      if (path && cues) viewAt = s => { if (s < track.trackEnd(path)) track.sampleTrack(path, s, view); else view.fill(0); };
      spinYaw = rigMod.spinYaw;
      def = kicks.KICK_DEFS[move];
      if (!def) throw new Error(`KICK must be a KickMove, one of ${Object.keys(kicks.KICK_DEFS).join(', ')}`);
      T = data.timesOf(move);
      springStep = math.springStep;
      VIEW = tuning.VIEW;
    } catch (err) {
      if (String(err).includes('KICK must be')) throw err;
      // A build from before the split: the move's times from its block in Kick.ts, no cues, no hit call.
      const k = await import('/src/weapons/melee/Kick.ts');
      const BLOCK = {
        kick: 'KICK', backKick: 'BACK_KICK', stomp: 'STOMP', diveKick: 'DIVE_KICK', flyingSideKick: 'FLYING_SIDE_KICK',
        flyingKnee: 'FLYING_KNEE', slideTackle: 'SLIDE_TACKLE', legSweepL: 'LEG_SWEEP', legSweepR: 'LEG_SWEEP',
        roundhouseL: 'ROUNDHOUSE', roundhouseR: 'ROUNDHOUSE', tornadoL: 'TORNADO', tornadoR: 'TORNADO',
        wallKickL: 'WALL_KICK', wallKickR: 'WALL_KICK',
      };
      const b = k[BLOCK[move]];
      if (!b) throw new Error(`no move ${move} on this build`);
      T = { duration: b.duration, impactAt: b.impactAt, liveEnd: b.liveEnd ?? b.impactAt, chamberEnd: 0 };
      def = { cues: [], space: 'view', law: null };
      cues = false;
    }
    if (!cues) def = { ...def, cues: [] };

    // Slow motion for the whole page: every clock step is 1/slow as long, so the kick's own seconds stay its own.
    if (slow !== 1) {
      const tick = ctx.time.tick.bind(ctx.time);
      ctx.time.tick = raw => tick(raw / slow);
    }

    // The world camera, kicked as the game's CameraRig kicks it: a spring on pitch, yaw and roll, and FOV punches.
    const cam = ctx.render.camera;
    if (cues) cam.rotation.setFromQuaternion(cam.quaternion, 'YXZ');
    const base = { p: cam.rotation.x, y: cam.rotation.y, r: cam.rotation.z, fov: cam.fov };
    const kp = { x: 0, v: 0 };
    const ky = { x: 0, v: 0 };
    const kr = { x: 0, v: 0 };
    const punches = [];
    const lifts = [];
    const turns = [];
    const later = [];
    const play = q => {
      if (q.camY && liftShape) lifts.push({ metres: q.camY[0], left: q.camY[1], duration: q.camY[1] });
      if (q.camTurn && liftShape) {
        const [p, y, duration, mode, peakAt = duration] = q.camTurn;
        turns.push({ p, y, left: duration, duration, spin: mode === 'spin', peakAt });
      }
      if (q.cam) {
        kp.x += q.cam[0];
        ky.x += q.cam[1];
        kr.x += q.cam[2];
      }
      if (q.fov) punches.push({ degrees: q.fov[0], left: q.fov[1], duration: q.fov[1] });
    };
    const played = new Set();
    const log = [];
    const cuesAt = (event, t) => def.cues.forEach((q, i) => {
      const due = typeof q.at === 'number' ? event === 'time' && q.at <= t && !played.has(i) : q.at === event;
      if (!due) return;
      played.add(i);
      if (event === 'hit' && q.afterHit > 0) {
        later.push({ q, at: t + q.afterHit, i });
        return;
      }
      log.push({ at: q.at, t: +t.toFixed(3) });
      play(q);
    });

    let t = 0;
    let hitDone = false;
    let missDone = false;
    const update = rig.update.bind(rig);
    rig.update = () => {
      const dt = ctx.time.playerDt;
      // The clock runs on past the move's end for cues timed from the hit.
      for (let k = later.length - 1; k >= 0; k--) {
        if (t + dt < later[k].at) continue;
        log.push({ at: 'hit', afterHit: later[k].q.afterHit, t: +(t + dt).toFixed(3) });
        play(later[k].q);
        later.splice(k, 1);
      }
      if (t > T.duration) t += dt;
      if (t <= T.duration) {
        t += dt;
        cuesAt('time', t);
        if (hit && !hitDone && t >= T.impactAt) {
          hitDone = true;
          rig.kickHit?.(1);
          cuesAt('hit', t);
        }
        if (!hit && !missDone && t > T.liveEnd) {
          missDone = true;
          cuesAt('miss', t);
        }
      }
      if (cues) {
        springStep(kp, VIEW.kickOmega, VIEW.kickZeta, dt);
        springStep(ky, VIEW.kickOmega, VIEW.kickZeta, dt);
        springStep(kr, VIEW.kickOmega, VIEW.kickZeta, dt);
        let punch = 0;
        for (const p of punches) {
          if (p.left <= 0) continue;
          p.left -= dt;
          if (p.left > 0) punch += p.degrees * (p.left / p.duration) ** 2;
        }
        let tp = 0;
        let ty = 0;
        for (const h of turns) {
          if (h.left <= 0) continue;
          h.left = Math.max(0, h.left - dt);
          if (h.left === 0) continue;
          const elapsed = h.duration - h.left;
          const k = liftShape(elapsed / h.peakAt);
          tp += h.p * k;
          ty += h.spin ? spinYaw(h.y, elapsed, h.peakAt, h.duration) : h.y * k;
        }
        clock += dt;
        viewAt?.(clock);
        cam.rotation.set(base.p + kp.x + tp + view[0], base.y + ky.x + ty + view[1], base.r + kr.x + view[2], 'YXZ');
        let lift = 0;
        for (const l of lifts) {
          if (l.left <= 0) continue;
          l.left = Math.max(0, l.left - dt);
          lift += l.metres * liftShape(1 - l.left / l.duration);
        }
        cam.position.y = (base.y0 ??= cam.position.y) + lift + view[3];
        cam.fov = base.fov + punch;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
      }
      update();
    };

    rig.kick(move, T.duration, variant);
    rig.kickAim?.(aim);
    cuesAt('time', 0);
    return { move, slow, hit, variant, aim, times: T, space: def.space, law: def.law, cues: log };
  }, opts);
}
