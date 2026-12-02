// The boxer's curl (gore overhaul 2, stage 3b; gore/fire.ts `drawUpBoxer`, the `burning` posture): a man burning to death
// and his corpse drawing up, seen from the side, as a trigger for tools/sheet.mjs (frozen clock, seeded dice) or a still
// for tools/shot.mjs. `?boxer=0` in the URL gives the weak curl of before, for the same scene side by side.
//
//   BOXER_CASE=napalm node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/boxer-curl.mjs \
//     --frames 24 --every 500 --cols 6 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/napalm.png
//
// Env:
//   BOXER_CASE  napalm   a Trooper caught square by napalm (a direct, sticky burn): burns through, collapses, dies, curls
//               ordinary a Trooper lit by ordinary fire and shot dead a second later: a short burn, a small curl
//               corpse   a Trooper shot dead, then his corpse set alight once it has fallen (`gore.burnOn`)
//               crowd    BOXER_N men (default 8) killed by napalm at once, in a row: the cost (`window.__boxer.cost`)
//   BOXER_AI    1: his brain on (he panics and runs; the camera follows him)
//   BOXER_DIST  metres from the camera to him (default 3.2; 1.3 for a close look)
//   BOXER_SIDE  which side the camera stands on, 1 or -1 (default 1)
//   BOXER_HIGH  metres the camera stands above the floor (default eye height)
//   BOXER_TUNE  JSON merged into FireTuning.boxer (`pose` into curlPose), e.g. '{"shoulder":[0,0,0]}'
// `window.__boxer.log` has, once a second, his elbow, knee and hip bends (radians) and how far each fist is from his chin.
const CASE = process.env.BOXER_CASE ?? 'napalm';
const AI = process.env.BOXER_AI === '1';
const DIST = Number(process.env.BOXER_DIST ?? 3.2);
const SIDE = Number(process.env.BOXER_SIDE ?? 1);
const N = Number(process.env.BOXER_N ?? 8);
const HIGH = process.env.BOXER_HIGH === undefined ? null : Number(process.env.BOXER_HIGH);

export default async function boxerCurl(page, h) {
  await page.waitForFunction(() => window.__op2?.ctx && window.__lab, null, { timeout: 120000 });
  await h.sleep(600);
  // BOXER_TUNE: JSON merged into FireTuning.boxer (and `pose` into curlPose) before the scene starts, to try values.
  if (process.env.BOXER_TUNE) {
    await page.evaluate(async tune => {
      const T = (await import('/src/gore/fire.ts')).FireTuning;
      const { pose, ...rest } = JSON.parse(tune);
      Object.assign(T.boxer, rest);
      if (pose) Object.assign(T.curlPose, pose);
    }, process.env.BOXER_TUNE);
  }
  const out = await page.evaluate(([CASE, AI, DIST, SIDE, N, HIGH]) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const r = ctx.render;
    r.dynamicResolution.enabled = false;
    lab.settings.overlay = false;
    r.viewScene.visible = false;
    const css = document.createElement('style');
    css.textContent = '.lab-hint, .hud, #hud, .crosshair { visibility: hidden !important; }';
    document.head.appendChild(css);
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    p.teleport(p.position.clone(), p.yaw + 2.2);
    p.pitch = 0;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = new V(-f.z, 0, f.x);
    const at = p.position.clone().addScaledVector(f, 6);
    at.y = 0;
    const made = [];
    const kill = (e, type) => ctx.enemies.applyDamage(e, { amount: type === 'fire' ? 1e4 : 160, type, point: e.center.clone(), dir: right.clone().multiplyScalar(-1), force: type === 'fire' ? 1 : 6, source: type === 'fire' ? 'kiln' : 'rifle', bone: 2, region: 'chest' });
    if (CASE === 'crowd') {
      for (let i = 0; i < N; i++) {
        const e = lab.spawner.place('trooper', at.clone().addScaledVector(right, (i % 4 - 1.5) * 1.4).addScaledVector(f, Math.floor(i / 4) * 2.2), 'off');
        if (!e) continue;
        ctx.enemies.afflict(e, 'burn', 8, 'direct');
        kill(e, 'fire');
        made.push(e);
      }
    } else {
      const e = lab.spawner.place('trooper', at, AI ? 'on' : 'off');
      if (!e) return { error: 'no body' };
      made.push(e);
      if (CASE === 'napalm') ctx.enemies.afflict(e, 'burn', 8, 'direct');
      if (CASE === 'ordinary') ctx.enemies.afflict(e, 'burn', 1.4);
      if (CASE === 'corpse') kill(e, 'bullet');
    }
    // The camera stands off to his side, at eye height, looking at him.
    // Where the spawner really put him (it may move him onto the nav mesh).
    if (CASE !== 'crowd') at.set(made[0].position.x, 0, made[0].position.z);
    const from = (CASE === 'crowd' ? at.clone().addScaledVector(f, 1.1) : at.clone()).addScaledVector(right, SIDE * (CASE === 'crowd' ? DIST + 4 : DIST)).addScaledVector(f, CASE === 'crowd' ? -0.5 : 0.4);
    from.y = HIGH ?? p.position.y;
    p.teleport(from, p.yaw);
    window.__boxer = { made, log: [], at: at.clone(), state: {}, cost: null, high: HIGH };
    return { made: made.length, fire: !!ctx.gore.fire };
  }, [CASE, AI, DIST, SIDE, N, HIGH]);

  await page.evaluate(([CASE, N]) => {
    const { ctx } = window.__op2;
    const B = window.__boxer;
    const e = B.made[0];
    const V = ctx.player.position.constructor;
    const names = e.char.rig.bones.map(b => b.name);
    const bone = n => e.char.bones[names.indexOf(n)];
    const pos = (n, o = new V()) => bone(n).getWorldPosition(o);
    const bend = (a, b, c) => +(Math.PI - pos(a).sub(pos(b)).angleTo(pos(c).sub(pos(b)))).toFixed(2);
    const chin = () => pos('head').add(new V(0, 0.02, 0));
    const start = ctx.time.elapsed;
    let next = 0;
    let lit = false;
    // Physics and gore time over the crowd's first seconds: what 8 curling bodies cost.
    if (CASE === 'crowd') {
      const physics = ctx.physics;
      const step = physics.step.bind(physics);
      const gore = ctx.gore;
      const upd = gore.update.bind(gore);
      const cost = { physics: [], gore: [], curling: [], ragdolls: [] };
      B.cost = cost;
      physics.step = (...a) => { const t0 = performance.now(); const r = step(...a); cost.physics.push(performance.now() - t0); return r; };
      gore.update = (...a) => { const t0 = performance.now(); const r = upd(...a); cost.gore.push(performance.now() - t0); cost.curling.push(B.made.filter(m => gore.fire.curling(m.char)).length); cost.ragdolls.push(gore.stats().ragdolls); return r; };
    }
    const tick = () => {
      requestAnimationFrame(tick);
      const t = ctx.time.elapsed - start;
      // Follow him with the eye: aim at his hips.
      const p = ctx.player;
      const hips = pos('hips');
      if (CASE !== 'crowd') {
        const d = hips.clone().add(new V(0, 0.15, 0)).sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      } else {
        const d = B.at.clone().add(new V(0, 0.3, 0)).sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      }
      if (CASE === 'ordinary' && e.alive && t > 1.0) {
        ctx.enemies.applyDamage(e, { amount: 160, type: 'bullet', point: e.center.clone(), dir: new V(1, 0, 0), force: 6, source: 'rifle', bone: 2, region: 'chest' });
      }
      if (CASE === 'corpse' && !lit && t > 1.5) {
        lit = true;
        ctx.gore.burnOn(e.char);
      }
      if (!e.alive && B.state.deadAt === undefined) B.state.deadAt = +t.toFixed(2);
      if (t < next) return;
      next += 1;
      const c = chin();
      B.log.push({
        t: +t.toFixed(1), alive: e.alive, posture: e.char.anim.posture?.name,
        elbow: [bend('upperArmL', 'foreArmL', 'handL'), bend('upperArmR', 'foreArmR', 'handR')],
        knee: [bend('thighL', 'shinL', 'footL'), bend('thighR', 'shinR', 'footR')],
        fistToChin: [+pos('handL').distanceTo(c).toFixed(2), +pos('handR').distanceTo(c).toFixed(2)],
        curling: ctx.gore.fire.curling(e.char), ragdolls: ctx.gore.stats().ragdolls,
        camToHips: +p.eye.distanceTo(hips).toFixed(2),
      });
    };
    requestAnimationFrame(tick);
  }, [CASE, N]);
  console.error('[boxer-curl]', JSON.stringify(out));
  return out;
}
