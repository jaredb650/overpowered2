// K2's probe for the kicks-and-parkour plan (docs/proposals/kick-parkour.md 4.8 "K2"): what bodies do when kicked, on the
// Test Range with the real damage model and gore. Until K1's kicks are merged it drives each scene with direct
// `applyDamage` calls (the hits K1's `Kick` will make) and its own `KickFlight` from the page's modules, ticked every frame.
//
//   KICK=splat node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-bodies.mjs \
//     --out tools/out/kick/k2/splat.png
//   KICK=splat node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-bodies.mjs \
//     --frames 150 --every 16 --pick 12 --w 1440 --h 900 --out tools/out/kick/k2/splat-sheet.png
//
// KICK = corpse (Sparta-kick a dead trooper 1.5 m ahead), corpseSide (the same with the side kick's numbers), bowl (side
// kick a trooper into a file of three 4 m behind him), splat (Sparta kick a trooper 3 m from a wall), juggle (flying knee,
// then a side kick), knee-sparta (ground knee, then a Sparta kick), knee-round (ground knee, then a roundhouse).
// KICK_MEASURE=1 waits and returns the numbers; without it the script returns at the kick, for sheet.mjs.
const SPARTA = 190;
const SIDE = 380;
const KNEE = 260;
const ROUND = 230;
const FLY_KNEE = 300;

export default async function kickBodies(page, h) {
  const scene = process.env.KICK ?? 'splat';
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  const tune = {
    per: process.env.KB_PER ? Number(process.env.KB_PER) : undefined,
    liftAdd: process.env.KB_LIFT_ADD ? Number(process.env.KB_LIFT_ADD) : undefined,
    edge: process.env.KB_EDGE ? Number(process.env.KB_EDGE) : undefined,
  };
  const setup = await page.evaluate(async ({ scene, tune }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const { KickFlight } = await import('/src/weapons/melee/kickFlight.ts');
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const V = ctx.player.position.constructor;
    const flight = new KickFlight(ctx);
    const K = (window.kb = { scene, flight, log: [], hits: [], events: [], out: [], tune });
    const tick = () => {
      flight.tick(ctx.time.dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    ctx.events.on('enemy:hit', e => K.hits.push({ t: +ctx.time.elapsed.toFixed(3), source: e.damage.source, amount: +e.damage.amount.toFixed(1) }));
    const start = ctx.player.position.clone();
    // The splat needs a wall: the nearest one within 30 m of the start, along one of 16 headings.
    let yaw = ctx.player.yaw;
    let wallDist = 0;
    if (scene === 'splat') {
      // The room's open east wall (the wall-kick probe's): straight at it along +x.
      const r = ctx.physics.raycast(new V(20, 1, 0), new V(1, 0, 0), 30);
      wallDist = r ? r.distance + 20 : 31;
      yaw = -Math.PI / 2;
      start.set(0, start.y, 0);
    }
    // The man stands `far` ahead of the player along `yaw`; the player looks at him from 2.5 m to the side and behind, so a
    // sheet sees him fly.
    const look = new V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const side = new V(-look.z, 0, look.x);
    const far = scene === 'splat' ? wallDist - 3.3 : scene.startsWith('corpse') ? 1.5 : 2;
    const at = start.clone().addScaledVector(look, far);
    // The camera off to the side of the flight, 6 m out, looking at its middle, so a sheet sees him go.
    const mid = scene === 'splat' ? 1.8 : scene === 'bowl' ? 4 : scene.startsWith('knee') || scene === 'juggle' ? 4 : 3;
    const cam = at.clone().addScaledVector(look, mid - 4.5).addScaledVector(side, -4.5);
    const aim = at.clone().addScaledVector(look, mid).sub(cam);
    ctx.player.teleport(cam, Math.atan2(-aim.x, -aim.z));
    ctx.player.pitch = -0.05;
    const v = lab.spawner.place('trooper', at, 'off');
    K.victim = v;
    K.at = at.toArray();
    K.look = look.toArray();
    K.side = side.toArray();
    K.wallDist = wallDist;
    K.file = [];
    if (scene === 'bowl') {
      for (let i = 0; i < 3; i++) K.file.push(lab.spawner.place('trooper', at.clone().addScaledVector(look, 4 + i * 0.8).addScaledVector(side, (i - 1) * 0.25), 'off'));
    }
    return { yaw: +yaw.toFixed(3), wallDist: +wallDist.toFixed(2), far, at: K.at };
  }, { scene, tune });
  await h.sleep(900);

  if (scene.startsWith('corpse')) {
    // Shot dead, then left to settle before the kick.
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const K = window.kb;
      const v = K.victim;
      const V = v.center.constructor;
      ctx.enemies.applyDamage(v, { amount: 5000, type: 'bullet', point: v.center.clone(), dir: new V(0, 0, -1), force: 10, source: 'test', region: 'chest', bone: 2 });
    });
    await h.sleep(2200);
  }

  const kicked = await page.evaluate(({ scene, SPARTA, SIDE, KNEE, ROUND, FLY_KNEE }) => {
    const { ctx } = window.__op2;
    const K = window.kb;
    const v = K.victim;
    const V = v.center.constructor;
    const look = new V(...K.look);
    const side = new V(...K.side);
    const hit = (source, dir, force, amount = 10) =>
      ctx.enemies.applyDamage(v, { amount, type: 'melee', point: v.center.clone(), dir: dir.clone().normalize(), force, source, region: 'chest', bone: 2 });
    const now = () => ctx.time.elapsed;
    K.t0 = now();
    const p0 = new V();
    if (scene.startsWith('corpse')) {
      // What Kick does at the hit time of every kick (plan 3.10): punt the dead in front of the boot.
      const eye = ctx.player.eye.clone();
      // From where the kicker would stand: 0.9 m behind the body along the look, at hip height.
      const origin = new V(...K.at).addScaledVector(look, -1.5);
      origin.y = eye.y - 0.7;
      const [speed, lift0, reach] = scene === 'corpse' ? [9, 0.22, 2.6] : [14, 0.15, 3.1];
      // Overrides, to try numbers: KB_PER (impulse a m/s), KB_LIFT_ADD (added to the lift), KB_EDGE (far-end share).
      const per = K.tune?.per ?? 80;
      const lift = lift0 + (K.tune?.liftAdd ?? 0);
      const edge = K.tune?.edge ?? 0.7;
      const n = ctx.gore.punt(origin, look, reach + 0.4, 0.64, per * speed, 1.0, edge, lift, K.out);
      K.thrown = n;
      for (const c of K.out) if (c.handle) K.flight.watchCorpse(c, scene === 'corpse' ? 'kick' : 'flyingSideKick');
      const body = K.out.find(c => c.handle);
      if (body) ctx.gore.centerOf(body, p0);
      K.p0 = p0.toArray();
      K.track = body ?? null;
      return { thrown: n, bodies: K.out.filter(c => c.handle).length };
    }
    p0.copy(v.center);
    K.p0 = p0.toArray();
    K.track = null;
    if (scene === 'splat') {
      hit('kick', look, SPARTA);
      K.flight.watch(v, 'kick');
    } else if (scene === 'bowl') {
      hit('sideKick', look, SIDE);
      K.flight.watch(v, 'flyingSideKick');
    } else if (scene === 'juggle' || scene === 'knee-sparta' || scene === 'knee-round') {
      const ground = scene !== 'juggle';
      hit(ground ? 'kickKnee' : 'flyingKnee', look.clone().multiplyScalar(0.3).setY(1), ground ? KNEE : FLY_KNEE);
      K.flight.watch(v, ground ? 'groundKnee' : 'flyingKnee');
      // The follow-up when the plan says it can land: 0.21 s after the knee's hit (3.14), 0.25 s for the air kick.
      const wait = ground ? 0.21 : 0.25;
      const follow = () => {
        if (now() - K.t0 < wait) return requestAnimationFrame(follow);
        const down = ctx.gore.downed(v.char);
        const hips = new V();
        ctx.gore.centerOf(v.char, hips);
        K.atFollow = { t: +(now() - K.t0).toFixed(3), landed: down?.landed ?? null, rise: down ? +(hips.y - (down.groundY ?? 0)).toFixed(2) : null };
        if (scene === 'juggle') hit('sideKick', look, SIDE * 1.3);
        else if (scene === 'knee-sparta') hit('kick', look, SPARTA * 1.5);
        else hit('roundhouse', side.clone().multiplyScalar(0.82).addScaledVector(look, 0.18), ROUND * 1.5);
        K.flight.watch(v, scene === 'juggle' ? 'flyingSideKick' : scene === 'knee-sparta' ? 'kick' : 'roundhouseR');
      };
      requestAnimationFrame(follow);
    }
    return { health: Math.round(v.health), downed: v.downed };
  }, { scene, SPARTA, SIDE, KNEE, ROUND, FLY_KNEE });

  // Track the body for 3 s: where it is, and for the splat, how near the wall point and for how long.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const K = window.kb;
    const v = K.victim;
    const V = v.center.constructor;
    const c = new V();
    const walls = ctx.enemies.model?.walls;
    K.stuck = 0;
    K.stuckFrom = -1;
    K.nearWall = [];
    const track = () => {
      const t = ctx.time.elapsed - K.t0;
      if (t > 3.2) return;
      let ok = false;
      if (K.track) ok = ctx.gore.centerOf(K.track, c);
      else if (ctx.gore.downed(v.char)) ok = ctx.gore.centerOf(v.char, c);
      else if (v.alive) {
        c.copy(v.center);
        ok = true;
      }
      if (ok) {
        K.last = c.toArray();
        K.log.push({ t: +t.toFixed(2), p: c.toArray().map(n => +n.toFixed(2)) });
        // What the tracker sees: its smoothed speed, and how far the wall is along the look from the hips.
        const slot = K.flight.slots.find(f => f.active);
        const r = ctx.physics.raycast(c, new V(...K.look), 5);
        if (K.dbg === undefined) K.dbg = [];
        let mine = '-';
        if (slot && slot.hasVel) {
          const dir = slot.vel.clone().normalize();
          const out = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
          const got = ctx.physics.raycastInto(slot.prev, dir, 1.1, 1, out);
          mine = got ? `${out.distance.toFixed(2)} n=${out.normal.toArray().map(n => n.toFixed(2))} into=${(-dir.dot(out.normal) * slot.vel.length()).toFixed(1)} flown=${slot.flown.toFixed(2)}` : `miss dir=${dir.toArray().map(n => n.toFixed(2))}`;
        }
        if (t < 0.4) K.dbg.push(`${t.toFixed(2)} v=${slot ? slot.vel.length().toFixed(1) : '-'} wall=${r ? r.distance.toFixed(2) + '/' + r.normal.y.toFixed(2) : '-'} mine=${mine}`);
      }
      if (walls) {
        const at = walls.pointOf(v);
        if (at) {
          if (K.stuckFrom < 0) K.stuckFrom = t;
          K.stuck = t - K.stuckFrom;
          const chest = new V().setFromMatrixPosition(v.char.bones[2].matrixWorld);
          K.nearWall.push(+chest.distanceTo(at).toFixed(2));
          if (K.nearWall.length % 10 === 1) (K.holdLog ??= []).push(`t=${t.toFixed(2)} at=${at.toArray().map(n => n.toFixed(2))} chest=${chest.toArray().map(n => n.toFixed(2))} hips=${c.toArray().map(n => n.toFixed(2))}`);
        }
      }
      requestAnimationFrame(track);
    };
    requestAnimationFrame(track);
  });

  if (!process.env.KICK_MEASURE) return { scene, setup, kicked };
  await h.sleep(3400);
  return page.evaluate(({ scene, setup, kicked }) => {
    const { ctx } = window.__op2;
    const K = window.kb;
    const V = K.victim.center.constructor;
    const p0 = new V(...K.p0);
    const end = K.last ? new V(...K.last) : p0;
    const look = new V(...K.look);
    const side = new V(...K.side);
    const d = end.clone().sub(p0);
    const near = K.nearWall;
    return {
      scene, setup, kicked, atFollow: K.atFollow ?? null,
      rest: { dist: +Math.hypot(d.x, d.z).toFixed(2), along: +d.dot(look).toFixed(2), sideways: +d.dot(side).toFixed(2), dy: +d.y.toFixed(2) },
      flight: K.flight.stats,
      hits: K.hits,
      victim: { alive: K.victim.alive, health: Math.round(K.victim.health), downed: K.victim.downed },
      file: K.file.map(e => ({ downed: e.downed, alive: e.alive, health: Math.round(e.health) })),
      splat: scene === 'splat' ? {
        heldFor: +K.stuck.toFixed(2), nearWallMax: near.length ? Math.max(...near.slice(3)) : null, nearWallMin: near.length ? Math.min(...near) : null,
        frames: near.length, restY: +(end.y).toFixed(2),
      } : undefined,
      path: K.log.filter((_, i) => i % 10 === 0).map(l => `${l.t}:${l.p.join(',')}`),
      dbg: K.dbg,
      holdLog: K.holdLog,
      speeds: K.log.slice(0, 40).map((l, i, a) => i === 0 ? 0 : +(Math.hypot(l.p[0] - a[i - 1].p[0], l.p[1] - a[i - 1].p[1], l.p[2] - a[i - 1].p[2]) / Math.max(1e-3, l.t - a[i - 1].t)).toFixed(1)),
    };
  }, { scene, setup, kicked });
}
