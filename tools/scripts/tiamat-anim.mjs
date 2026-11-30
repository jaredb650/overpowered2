// TIAMAT animation probe: stands him on the Test Range, takes his decisions away, gives him a scripted aim point and
// forces one attack, with a camera that is not the player's. Works on any build that has src/allies/tiamat (old or new),
// so the same case can be shot before and after a change.
//
// Pictures (24 frames on one sheet):
//   TIAMAT_CASE=vulcan-track TIAMAT_CAM=side node tools/sheet.mjs --port <yours> --url "/?map=range" \
//     --until "window.__op2?.game?.state === 'playing' && !!window.__lab" \
//     --script tools/scripts/tiamat-anim.mjs --frames 24 --every 128 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/vulcan.png
// Numbers (one JSON report; the clock is frozen and stepped, so a run repeats exactly):
//   TIAMAT_CASE=vulcan-track TIAMAT_MEASURE=1 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 \
//     --script tools/scripts/tiamat-anim.mjs --out tools/out/<you>/vulcan-end.png
//
// TIAMAT_CASE: vulcan-track | vulcan-left90 | vulcan-right90 | vulcan-jump | vulcan-high | palm-stand | palm-walk | palm-run | blast |
//              throw | throw-run | eyebeam | howitzer | barrage | leap | melee | melee-run | rip | taunt-chestbeat |
//              taunt-beckon | taunt-flex | walk | run | flinch |
//              run-circle (a 5 m circle to his right at a run) | run-circle-left | run-s (an S-curve at a run) |
//              run-snap (running straight, the target jumps 90 degrees to his right) | walk-circle
// TIAMAT_CAM:  side (his gun side) | left (his claw side) | shoulder (behind and above the gun shoulder) | front | top |
//              head-on (in front of him and turning with him: a lean shows as a tilt) | beside (at his gun side, turning
//              with him) | high (fixed, high over the floor: the path he runs)
// TIAMAT_LEAD: seconds of the case to play before the first frame (default 0)
// TIAMAT_SECONDS: how long the numbers run lasts (default 3.4)
//
// What the numbers mean (degrees):
//   rounds.boreToRound   angle between the cannon's bore and the tracer that left it      (the gun's own cone: up to 1.6)
//   rounds.boreToTarget  angle between the bore and the line from the muzzle to the target, at each round
//   orbs.axisToOrb       angle between the claw's axis (the forearm's line) and the orb's direction
//   orbs.elbow           how far the arm was from dead straight when the orb left
//   throws.sweepToLaunch angle between the claw's travel on the release frame and the body's launch velocity
//   motion.slide         how fast a foot that is on the ground moves over it (m/s): feet that stay put read near 0
//   motion.pop*          the largest turn of a trunk, claw-arm or gun-arm bone in one 16 ms frame
//   turn.lean*           how far the trunk (hips to head) tilts sideways; "into" is toward the inside of the turn
//   turn.leanRateMax     the fastest the tilt changes (degrees a second): a snap shows here
import * as steady from './lib/steady.mjs';

const SHEET = !!process.env.OP2_SHEET;
const CASE = process.env.TIAMAT_CASE ?? 'vulcan-track';
const CAM = process.env.TIAMAT_CAM ?? 'side';
const LEAD = Number(process.env.TIAMAT_LEAD ?? 0);
const SECONDS = Number(process.env.TIAMAT_SECONDS ?? 3.4);
const READY = "window.__op2?.game?.state === 'playing' && !!window.__lab";

export const before = async page => {
  if (!SHEET) await steady.install(page, { seed: 1 });
};

/** Runs in the page: builds the scene for one case and leaves `window.__tp` to drive and to read. */
export function install([name, cam]) {
  const { ctx } = window.__op2;
  const lab = window.__lab;
  const V = ctx.player.position.constructor;
  const cam3 = ctx.render.camera;
  const Q = cam3.quaternion.constructor;
  lab.settings.god = true;
  lab.settings.overlay = false;
  lab.settings.ai = 'off';
  lab.changed?.();
  const hide = document.createElement('style');
  hide.textContent = '#ui, .lab-aim, .lab-panel, .lab-hint { display: none !important; }';
  document.head.appendChild(hide);
  ctx.camera.update = () => {};
  ctx.viewmodel.update = () => {};
  ctx.viewmodel.root.visible = false;
  ctx.player.teleport(new V(-30, 0.1, -20));
  ctx.player.velocity?.set(0, 0, 0);

  const moving = /walk|run/.test(name);
  // Open floor on the near side of the range: the far side has the deck, and low walls run along z = 4.
  const Z0 = 14;
  // (He runs about 8 m during the settle before a turning case starts.)
  const start = name === 'run-circle' ? new V(-22, 0, 9) : name === 'run-circle-left' ? new V(-22, 0, 25) : name === 'walk-circle' ? new V(-20, 0, 9)
    : name === 'run-s' ? new V(-29.5, 0, 16) : name === 'run-snap' ? new V(-29, 0, 9)
    : name === 'palm-run' || name === 'run' || name === 'throw-run' || name === 'melee-run' ? new V(-29, 0, Z0)
    : moving ? new V(-26, 0, Z0) : new V(-12, 0, Z0);
  const yaw0 = Math.PI / 2;                      // facing +X; his left is -Z, his gun side is +Z
  const fwd = new V(1, 0, 0), right = new V(0, 0, 1), up = new V(0, 1, 0);
  const t = ctx.progression.callInsManager.tiamat;
  t.deploy(start, yaw0);
  t.radio.bark = () => {};
  const model = t.model;

  // His decisions are taken away: nothing starts unless this script starts it.
  const tryPalm = t.tryMobilePalmShot.bind(t);
  t.choosePrimaryAction = () => {};
  t.tryMobilePalmShot = () => {};
  t.heavyRecovery = 0;

  // The aim point, scripted. `tau` is seconds since the case's action began.
  const aim = new V();
  const paths = {
    'vulcan-track': tau => aim.set(18, 1.2 + 3.0 * (0.5 - 0.5 * Math.cos(1.7 * tau)), Z0 + 9.5 * Math.sin(0.95 * tau)),
    'vulcan-left90': tau => aim.set(-12 + 4 * Math.sin(tau), 1.2, Z0 - 24),
    'vulcan-right90': tau => aim.set(-12 + 3 * Math.sin(tau), 1.2, Z0 + 11.5),
    // In front of him, then all at once well round to his left in the middle of the burst: he has to hold fire and turn.
    'vulcan-jump': tau => (tau < 1.5 ? aim.set(18, 1.2, Z0) : aim.set(-12 + 6, 1.6, Z0 - 22)),
    'vulcan-high': tau => aim.set(12, 9 + 3 * Math.sin(1.2 * tau), Z0 + 6 * Math.sin(0.7 * tau)),
    'palm-stand': tau => aim.set(14, 1.2 + 2.2 * (0.5 - 0.5 * Math.cos(2.2 * tau)), Z0 + 7 * Math.sin(1.1 * tau)),
    'palm-walk': tau => aim.copy(t.position).addScaledVector(fwd, 10.4).addScaledVector(right, 3.2 * Math.sin(1.6 * tau)).setY(1.2),
    'palm-run': tau => aim.copy(t.position).addScaledVector(fwd, 30).addScaledVector(right, 9 * Math.sin(1.3 * tau)).setY(1.2 + 2 * Math.sin(tau) ** 2),
    blast: tau => aim.set(18, 1.2 + 1.6 * (0.5 - 0.5 * Math.cos(1.3 * tau)), Z0 + 7 * Math.sin(0.7 * tau)),
    throw: () => aim.copy(t.position).addScaledVector(fwd, 2).setY(1.2),
    'throw-run': () => aim.copy(t.position).addScaledVector(fwd, 30).setY(1.2),
    walk: () => aim.copy(t.position).addScaledVector(fwd, 10.4).setY(1.2),
    run: () => aim.copy(t.position).addScaledVector(fwd, 30).setY(1.2),
    'melee-run': () => aim.copy(t.position).addScaledVector(fwd, 30).setY(1.2),
    // Turning at speed: the point he runs at swings round him. `toward(a)` is 30 m off, `a` radians to his right of +X.
    'run-circle': tau => toward(2.0 * tau, 30),
    'run-circle-left': tau => toward(-2.0 * tau, 30),
    'walk-circle': tau => toward(1.6 * tau, 9),
    'run-s': tau => toward(0.9 * Math.sin(2.2 * tau), 30),
    'run-snap': tau => toward(tau < 0.5 ? 0 : Math.PI / 2, 30),
  };
  function toward(a, far) { return aim.copy(t.position).addScaledVector(fwd, far * Math.cos(a)).addScaledVector(right, far * Math.sin(a)).setY(1.2); }
  const path = paths[name] ?? (() => aim.set(18, 1.2, Z0));

  const marker = new (ctx.render.scene.children.find(o => o.isMesh)?.constructor ?? cam3.constructor)();
  const tp = { t, name, tau: 0, started: false, t0: 0, aim, rounds: [], frames: [], orbs: [], throws: [], inRound: false, notes: {} };
  window.__tp = tp;

  // A bright ball on the aim point, so a picture shows what he is meant to be pointing at.
  try {
    const any = [];
    ctx.render.scene.traverse(o => { if (o.isMesh && any.length < 1) any.push(o); });
    const Mesh = any[0].constructor;
    const geo = model.palmOrbGeo;
    const mat = new any[0].material.constructor();
    mat.color?.set?.(0xffb020);
    if ('emissive' in mat) { mat.emissive.set(0xffb020); mat.emissiveIntensity = 3; }
    tp.marker = new Mesh(geo, mat);
    tp.marker.scale.setScalar(0.3);
    tp.marker.frustumCulled = false;
    ctx.render.scene.add(tp.marker);
  } catch (err) { tp.notes.marker = String(err); }
  void marker;

  t.acquireTarget = () => {
    t.targetEnemy = null;
    t.targetVehicle = null;
    t.hasTarget = true;
    t.targetPoint.copy(aim);
  };

  const v = () => new V();
  const bore = v(), muz = v(), a = v(), b = v(), c = v();
  const deg = r => r * 180 / Math.PI;
  const ang = (p, q) => deg(Math.acos(Math.max(-1, Math.min(1, p.dot(q) / (p.length() * q.length() || 1)))));
  const hub = v(), axis = v();
  const clawAxis = () => {
    model.clawMount.getWorldPosition(hub);
    model.leftPalmAnchor.getWorldPosition(axis);
    return axis.sub(hub).normalize();
  };

  // Every cannon round: the tracer as drawn, against the bore and against the target.
  const tracer = ctx.fx.tracer.bind(ctx.fx);
  ctx.fx.tracer = (from, to, kind, ...rest) => {
    if (tp.inRound) {
      model.vulcanBore(bore);
      a.subVectors(to, from);
      b.subVectors(aim, from);
      tp.rounds.push({ tau: +tp.tau.toFixed(3), boreToRound: +ang(bore, a).toFixed(3), boreToTarget: +ang(bore, b).toFixed(3), roundToTarget: +ang(a, b).toFixed(3) });
    }
    return tracer(from, to, kind, ...rest);
  };
  const fire = t.fireVulcanRound.bind(t);
  t.fireVulcanRound = (...args) => { tp.inRound = true; try { fire(...args); } finally { tp.inRound = false; } };

  // Every palm orb: where it went against where the arm was pointing.
  const orb = t.spawnPalmOrb.bind(t);
  t.spawnPalmOrb = (origin, dir, charged) => {
    const bones = model.char?.bones;
    const rec = { tau: +tp.tau.toFixed(3), charged };
    clawAxis();
    rec.axisToOrb = +ang(axis, dir).toFixed(3);
    b.subVectors(aim, origin);
    rec.axisToTarget = +ang(axis, b).toFixed(3);
    rec.orbToTarget = +ang(dir, b).toFixed(3);
    if (bones) {
      const sh = bones[5].getWorldPosition(v()), el = bones[6].getWorldPosition(v());
      rec.shoulderToPalmVsOrb = +ang(c.subVectors(origin, sh), dir).toFixed(3);
      rec.elbow = +ang(c.subVectors(el, sh), b.subVectors(origin, el)).toFixed(3);
      rec.fade = model.palmFade ? +Math.max(model.palmFade.value, model.blastFade.value).toFixed(3) : null;
    }
    tp.orbs.push(rec);
    return orb(origin, dir, charged);
  };

  // The throw: the claw's travel over the release frame against the body's launch velocity.
  const grip = v(), gripPrev = v();
  const exec = t.executeThrow.bind(t);
  t.executeThrow = () => {
    const victim = t.grabbedEnemy;
    // `grip` is where the claw was at the end of the last frame; `at` is where it is now, on the frame of the release.
    const at = model.clawGripWorld(v());
    const sweep = v().subVectors(at, grip);
    exec();
    const arc = t.thrown.filter(x => x.active).sort((p, q) => p.age - q.age)[0];
    const rec = { tau: +tp.tau.toFixed(3), hadVictim: !!victim };
    if (arc) {
      rec.speed = +arc.velocity.length().toFixed(1);
      rec.sweepToLaunch = +ang(sweep, arc.velocity).toFixed(2);
      rec.sweepElevation = +deg(Math.asin(sweep.y / (sweep.length() || 1))).toFixed(1);
      rec.sweepYawOff = +ang(a.copy(sweep).setY(0), b.copy(arc.velocity).setY(0)).toFixed(2);
      rec.sweepSpeed = +(sweep.length() / 0.016).toFixed(1);
      rec.clawToBody = +at.distanceTo(arc.position).toFixed(3);
      rec.facingToLaunch = +ang(a.set(Math.sin(t.yaw), 0, Math.cos(t.yaw)), b.copy(arc.velocity).setY(0)).toFixed(2);
      rec.launchElevation = +deg(Math.asin(arc.velocity.y / arc.velocity.length())).toFixed(1);
    }
    if (t.aimLog) rec.logged = +deg(t.aimLog.throwSweepToLaunch).toFixed(2);
    tp.throws.push(rec);
  };

  // Per frame: the aim point moves first, then he updates, then the camera and the log.
  const POP = [1, 2, 5, 6, 8, 9];                // spine, chest, both upper arms and forearms
  const lastQ = POP.map(() => new Q());
  const feet = [{ at: v(), had: false }, { at: v(), had: false }];
  let seen = false;
  const camAt = v(), camTo = v();
  const update = t.update.bind(t);
  t.update = dt => {
    tp.tau = tp.started ? ctx.time.elapsed - tp.t0 : 0;
    path(tp.tau);
    tp.marker?.position.copy(aim);
    if (tp.marker) tp.marker.visible = !/taunt|rip|leap|melee|walk|^run|flinch|barrage/.test(name);
    const yawBefore = t.yaw;
    update(dt);

    const p = t.position;
    if (cam === 'side') { camAt.copy(p).addScaledVector(right, 8.6).addScaledVector(up, 2.9).addScaledVector(fwd, 1.6); camTo.copy(p).addScaledVector(up, 2.35).addScaledVector(fwd, 1.6); }
    else if (cam === 'left') { camAt.copy(p).addScaledVector(right, -8.6).addScaledVector(up, 2.9).addScaledVector(fwd, 1.6); camTo.copy(p).addScaledVector(up, 2.35).addScaledVector(fwd, 1.6); }
    else if (cam === 'shoulder') { camAt.copy(p).addScaledVector(fwd, -5.4).addScaledVector(right, 2.4).addScaledVector(up, 5.0); camTo.copy(p).addScaledVector(fwd, 12).addScaledVector(up, 2.0).addScaledVector(right, 0.9); }
    else if (cam === 'front') { camAt.copy(p).addScaledVector(fwd, 8.5).addScaledVector(right, 3.4).addScaledVector(up, 3.0); camTo.copy(p).addScaledVector(up, 2.35); }
    else if (cam === 'front-left') { camAt.copy(p).addScaledVector(fwd, 8.5).addScaledVector(right, -4.2).addScaledVector(up, 3.2); camTo.copy(p).addScaledVector(up, 2.35); }
    else if (cam === 'top') { camAt.copy(p).addScaledVector(up, 17).addScaledVector(fwd, -0.01); camTo.copy(p).addScaledVector(fwd, 3); }
    else if (cam === 'head-on' || cam === 'beside') {
      // Turning with him, level: his own forward is (sin yaw, cos yaw), his gun side is to the right of that.
      const hx = Math.sin(t.yaw), hz = Math.cos(t.yaw);
      if (cam === 'head-on') camAt.set(p.x + hx * 10.5, p.y + 2.5, p.z + hz * 10.5);
      else camAt.set(p.x - hz * 10.5, p.y + 2.5, p.z + hx * 10.5);
      camTo.copy(p).addScaledVector(up, 2.35);
    }
    else if (cam === 'high') { camAt.set(-13, 30, 16.01); camTo.set(-13, 0, 16); }
    else if (cam === 'far') { camAt.copy(p).addScaledVector(right, 22).addScaledVector(up, 6).addScaledVector(fwd, 6); camTo.copy(p).addScaledVector(up, 4).addScaledVector(fwd, 6); }
    if (name === 'leap') { camAt.set(-2, 5, Z0 + 11.5); camTo.set(-2, 4.5, Z0); }
    cam3.position.copy(camAt);
    cam3.lookAt(camTo);
    if (cam3.fov !== 48) { cam3.fov = 48; cam3.updateProjectionMatrix(); }
    cam3.updateMatrixWorld();

    if (!tp.started) return;
    gripPrev.copy(grip);
    model.clawGripWorld(grip);
    const bones = model.char?.bones;
    const rec = { tau: +tp.tau.toFixed(3), act: t.action, yaw: +deg(t.yaw - yaw0).toFixed(2) };
    // Positive: turning to his right.
    let dy = yawBefore - t.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    rec.yawRate = +(deg(dy) / Math.max(dt, 1e-3)).toFixed(1);
    rec.x = +p.x.toFixed(2); rec.z = +p.z.toFixed(2);
    model.vulcanBore(bore);
    model.vulcanMuzzle(muz);
    rec.boreToTarget = +ang(bore, a.subVectors(aim, muz)).toFixed(3);
    rec.muzzleY = +muz.y.toFixed(2);
    if (bones) {
      const pops = [0, 0, 0];                    // trunk, claw arm, gun arm
      for (let i = 0; i < POP.length; i++) {
        const q = bones[POP[i]].quaternion;
        const g = i >> 1;
        if (seen) pops[g] = Math.max(pops[g], deg(q.angleTo(lastQ[i])));
        lastQ[i].copy(q);
      }
      rec.pop = +Math.max(...pops).toFixed(2);
      rec.popTrunk = +pops[0].toFixed(2);
      rec.popClaw = +pops[1].toFixed(2);
      rec.popGun = +pops[2].toFixed(2);
      // A foot standing on the ground (low, and not rising or falling) should not be travelling over it.
      let slide = 0;
      for (let i = 0; i < 2; i++) {
        const f = bones[i ? 16 : 13].getWorldPosition(c);
        const down = f.y - p.y < 0.135 && Math.abs(f.y - feet[i].at.y) < 0.003;
        if (down && feet[i].had && seen) slide = Math.max(slide, Math.hypot(f.x - feet[i].at.x, f.z - feet[i].at.z) / Math.max(dt, 1e-3));
        feet[i].at.copy(f);
        feet[i].had = down;
      }
      rec.slide = +slide.toFixed(2);
      // Sideways tilt of the trunk, hips to head and hips to chest: positive is toward his right (his gun side).
      const hips = bones[0].getWorldPosition(a), rx = -Math.cos(t.yaw), rz = Math.sin(t.yaw);
      const tilt = bone => { bone.getWorldPosition(b).sub(hips); return +deg(Math.atan2(b.x * rx + b.z * rz, b.y)).toFixed(2); };
      rec.lean = tilt(bones[4]);
      rec.leanChest = tilt(bones[2]);
      seen = true;
    }
    tp.frames.push(rec);
  };

  const place = (id, x, z, hp) => {
    const e = lab.spawner.place(id, new V(x, 0, z), 'off');
    if (e && hp) e.health = hp;
    return e;
  };

  // Starts the case's action. Called once he has stood (or walked) for a moment.
  tp.go = () => {
    tp.started = true;
    tp.t0 = ctx.time.elapsed;
    tp.tau = 0;
    path(0);
    t.acquireTarget();
    t.heavyRecovery = 0;
    switch (name) {
      case 'vulcan-track': case 'vulcan-left90': case 'vulcan-right90': case 'vulcan-high': case 'vulcan-jump': t.startVulcanWindup(); break;
      case 'palm-stand': case 'palm-walk': case 'palm-run': t.palmShotCooldown = 0; tryPalm(); break;
      case 'blast': t.startPalmBlastCharge(); break;
      case 'throw': case 'throw-run': {
        place('trooper', 22, Z0 + 7, 1e9);
        const victim = place('trooper', t.position.x + 2.6, Z0 + 0.6);
        tp.notes.victim = !!victim;
        if (victim) t.startGrab(victim);
        break;
      }
      case 'eyebeam': t.startEyeBeamCharge(); break;
      case 'howitzer': t.startHowitzerAim(); break;
      case 'barrage': t.triggerHowitzerBarrage(new V(14, 0, Z0), true); break;
      case 'leap': t.triggerLeapSlam(new V(8, 0, Z0), true); break;
      case 'melee': case 'melee-run': t.meleeCooldown = 0; t.startMelee(false); break;
      case 'rip': {
        const j = place('juggernaut', t.position.x + 4.2, Z0);
        tp.notes.jugg = !!j;
        if (j) t.startJuggernautRip(j);
        break;
      }
      case 'taunt-chestbeat': t.triggerTaunt('taunt_chestbeat', true); break;
      case 'taunt-beckon': t.triggerTaunt('taunt_beckon', true); break;
      case 'taunt-flex': t.triggerTaunt('taunt_flex', true); break;
      case 'flinch': t.takeDamage(400, new V(10, 2, 0)); break;
      default: break;
    }
    return t.action;
  };
  return { hasChar: !!model.char, moving };
}

const stats = list => {
  const xs = list.filter(n => typeof n === 'number' && Number.isFinite(n));
  if (!xs.length) return null;
  return { n: xs.length, mean: +(xs.reduce((s, n) => s + n, 0) / xs.length).toFixed(3), max: +Math.max(...xs).toFixed(3) };
};

export default async (page, h0) => {
  const h = SHEET ? h0 : steady.helpers(page, h0);
  if (!SHEET) await steady.ready(page, { until: READY });
  const info = await page.evaluate(install, [CASE, CAM]);
  // Let the baked mesh mount and the landing settle (a moving case gets up to speed), then start the action.
  await steady.frames(page, /walk|run/.test(CASE) ? 50 : 40);
  const action = await page.evaluate(() => window.__tp.go());
  if (LEAD > 0) await steady.frames(page, Math.round(LEAD * 1000 / steady.FRAME_MS));
  if (SHEET && !process.env.TIAMAT_MEASURE) return { case: CASE, cam: CAM, action, ...info };

  await steady.frames(page, Math.round(SECONDS * 1000 / steady.FRAME_MS));
  if (!SHEET) await h.shot();
  const tp = await page.evaluate(() => {
    const { t, rounds, frames, orbs, throws, notes } = window.__tp;
    return { rounds, frames, orbs, throws, notes, aimLog: t.aimLog ?? null, hasChar: !!t.model.char };
  });
  const firing = tp.frames.filter(f => f.act === 'vulcan_fire');
  const firstRound = tp.rounds[0]?.tau ?? Infinity;
  const report = {
    case: CASE, action, hasChar: tp.hasChar, notes: tp.notes,
    rounds: tp.rounds.length ? {
      fired: tp.rounds.length,
      held: tp.aimLog?.vulcanHeld ?? null,
      firstRoundAt: tp.rounds[0].tau,
      fireStartedAt: firing[0]?.tau ?? null,
      boreToRound: stats(tp.rounds.map(r => r.boreToRound)),
      boreToTarget: stats(tp.rounds.map(r => r.boreToTarget)),
      roundToTarget: stats(tp.rounds.map(r => r.roundToTarget)),
    } : null,
    // Every frame of the firing phase from the first round on, fired or held: how well the bore stays on a moving target.
    tracking: firing.length ? stats(firing.filter(f => f.tau >= firstRound).map(f => f.boreToTarget)) : null,
    feetTurned: firing.length ? { fromDeg: firing[0].yaw, toDeg: firing.at(-1).yaw } : null,
    orbs: tp.orbs,
    throws: tp.throws,
    motion: {
      popTrunk: stats(tp.frames.map(f => f.popTrunk)),
      popClawArm: stats(tp.frames.map(f => f.popClaw)),
      popGunArm: stats(tp.frames.map(f => f.popGun)),
      slide: stats(tp.frames.map(f => f.slide)),
      worstPops: [...tp.frames].sort((p, q) => q.pop - p.pop).slice(0, 6).map(f => `${f.tau}s ${f.act} trunk ${f.popTrunk} claw ${f.popClaw} gun ${f.popGun}`),
      lowestMuzzle: tp.frames.length ? +Math.min(...tp.frames.map(f => f.muzzleY)).toFixed(2) : null,
    },
    actions: [...new Set(tp.frames.map(f => f.act))],
  };
  if (/circle|run-s|run-snap|^run$|^walk$/.test(CASE) && tp.frames.length > 2) {
    // The trunk's sideways tilt against the turn. "Into" is toward the inside of the turn. The stride rocks the trunk a
    // little each step, so the tilt is also given smoothed over one stride (about 0.4 s).
    const fs = tp.frames.filter(f => typeof f.lean === 'number');
    const win = 25;
    const smooth = fs.map((f, i) => { const part = fs.slice(Math.max(0, i - (win >> 1)), i + (win >> 1) + 1); return part.reduce((s2, g) => s2 + g.lean, 0) / part.length; });
    const rate = fs.slice(1).map((f, i) => (f.lean - fs[i].lean) / 0.016);
    const turning = fs.map((f, i) => ({ f, s: smooth[i] })).filter(o => Math.abs(o.f.yawRate) > 20);
    const into = turning.map(o => o.s * Math.sign(o.f.yawRate));
    const r1 = n => +n.toFixed(1);
    report.turn = {
      yawRateMax: r1(Math.max(...fs.map(f => Math.abs(f.yawRate)))),
      leanRight: { min: r1(Math.min(...fs.map(f => f.lean))), max: r1(Math.max(...fs.map(f => f.lean))) },
      leanSmoothedRight: { min: r1(Math.min(...smooth)), max: r1(Math.max(...smooth)) },
      leanIntoTurn: into.length ? { mean: r1(into.reduce((s2, n) => s2 + n, 0) / into.length), max: r1(Math.max(...into)), min: r1(Math.min(...into)) } : null,
      leanRateMax: r1(Math.max(...rate.map(Math.abs))),
      end: { x: fs.at(-1).x, z: fs.at(-1).z },
      series: fs.filter((f, i) => i % 6 === 0).map((f, i) => `${f.tau.toFixed(2)}s turn ${f.yawRate} lean ${f.lean} (smoothed ${r1(smooth[i * 6])}) slide ${f.slide}`),
    };
  }
  if (process.env.TIAMAT_DUMP) report.dump = { rounds: tp.rounds, frames: tp.frames };
  return report;
};
