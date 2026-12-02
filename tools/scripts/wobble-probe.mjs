// Fresh bodies against their animation (gore overhaul 2, stage 4b wobble fix): how far each bone of an enemy nobody has hurt
// is from where its animation has it, frame by frame, on the Test Range. Frozen clock; with WOB_TRACE the numbers, without it
// a scene for tools/sheet.mjs.
//
//   WOB=course WOB_TRACE=600 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 \
//     --script tools/scripts/wobble-probe.mjs --out tools/out/<you>/wob.png
//   WOB=course node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/wobble-probe.mjs \
//     --frames 30 --every 64 --dpr 2 --w 1440 --h 900 --out tools/out/<you>/course.png
//
// WOB picks the scene:
//   course  a Trooper, a Husk, a Gunner and a Brute side by side, each walking, running, turning, strafing at the player and
//           standing in turn (2.5 s each), their AI's own animation, nobody shot (squad: the same seen from 3.5 m nearer)
//   fight   four Troopers and two Gunners with their AI on, fighting the player 12 m away (cover, strafing, shooting); the
//           player cannot be hurt and nobody shoots them
//   stairs  two Troopers walking up the range's stairs and down again
//   stalker two Stalkers and two Riots running a course (fast movers and a shield)
//   hit1    one Trooper walking at the player takes a chest, an arm and a leg round (a Gimlet's) and a blast's edge
//   die     one Trooper walking at the player takes a Gimlet round every 0.4 s until he dies
//   still   one Trooper standing still
//   hits    the course's four, each shot in turn (chest, arm, leg) after 2 s, and a blast's edge 3.5 m from two of them at 6 s:
//           for the hit reactions, not for the fresh numbers
//
// Measured on each enemy while it is fresh (full health, never hit, not burning, not dazed): its hands, feet, head and hips
// against the animation's (`MuscleState.animPoint`, the feet raised onto the real floor as their targets are). A body on its
// animation is exactly on it (0). Also: stumbles (a stagger or a catch step with no hit), falls, foot sliding (a planted
// foot's speed over the animation's foot's, while gore reads the animation's as planted), jitter (the 95th percentile of
// the second difference, frame to frame, of the error, and of the animation's and the body's own points: a smooth lag has
// none, a shake has it), and per joint how far it is off and how fast it turns (`partsDeg`).
// WOB_EVAL="<js>" runs in the page first (e.g. tuning: "import('/src/gore/stand.ts').then(m => { m.StandTuning.holdRate = 24 })").
// WOB_NOHIT=1 runs hit1 with every round and blast left out: the same seeded run, so the bones' paths (`track`, hit1 only)
// set against the shot run's give how far a hit moved each one.
import * as steady from './lib/steady.mjs';

const scene = process.env.WOB ?? 'course';
const trace = Number(process.env.WOB_TRACE ?? 0);

export const before = page => (process.env.OP2_SHEET ? undefined : steady.install(page, { seed: Number(process.env.WOB_SEED ?? 1) }));

export default async function (page, h0) {
  const sheet = !!process.env.OP2_SHEET;
  const h = sheet ? h0 : steady.helpers(page, h0);
  if (!sheet) await steady.ready(page);
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(96);
  }
  if (process.env.WOB_EVAL) await page.evaluate(process.env.WOB_EVAL);
  const nohit = !!process.env.WOB_NOHIT;
  const setup = await page.evaluate(async ({ scene, nohit }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const { WEAPONS } = await import('/src/weapons/data.ts');
    lab.settings.progression = false;
    lab.flags.progression = false;
    lab.flags.gibbing = false;
    lab.settings.overlay = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.render.viewScene.visible = false;
    const canvas = document.querySelector('canvas');
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.killAll('lab');
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    if (lab.paused) lab.togglePause();

    // A scripted course: each leg is [seconds, pace, face, dx, dz] from the man's start.
    const COURSE = [
      [2.5, 0.45, 'move', 0, 3], // walk at the player
      [2.5, 1, 'move', 0, -2], // run away (a turn about)
      [2.5, 1, 'move', 2.5, 1.5], // run, turning
      [2.5, 0.45, 'player', -2, 1.5], // strafe facing the player
      [2.5, 0.45, 'player', 2, 1.5], // strafe back
      [2.5, 0, 'player', 2, 1.5], // stand
      [2.5, 0.6, 'move', -1.5, -1], // walk, turning
    ];
    const course = (e, from) => {
      const at = new V();
      e.behaviours = [{
        name: 'wob', score: () => 1,
        enter(x) { x.mode = 'point'; },
        frame(x) {
          const t = ctx.time.elapsed - (x.__wob0 ??= ctx.time.elapsed);
          let k = 0, sum = 0;
          for (; k < COURSE.length; k++) { if (t < sum + COURSE[k][0]) break; sum += COURSE[k][0]; }
          const leg = COURSE[k % COURSE.length];
          at.set(from.x + leg[3], from.y, from.z + leg[4]);
          x.moveTarget.copy(at);
          x.pace = leg[1];
          x.face = leg[2];
          if (leg[1] === 0) x.moveTarget.copy(x.position);
        },
      }];
      e.behaviour = null;
      e.thinkAt = 0;
    };
    const walkTo = (e, pts, pace) => {
      let i = 0;
      e.behaviours = [{ name: 'wob', score: () => 1, enter(x) { x.mode = 'point'; x.face = 'move'; x.pace = pace; }, frame(x) {
        if (x.position.distanceTo(pts[i]) < 0.6) i = (i + 1) % pts.length;
        x.moveTarget.copy(pts[i]); x.pace = pace; x.face = 'move';
      } }];
      e.behaviour = null;
      e.thinkAt = 0;
    };
    const es = [];
    let look = new V(0, 1, -4);
    if (scene === 'hit1' || scene === 'die') {
      // One Trooper walking slowly at the player 7 m away, side on enough to see his arms: hit1 takes single rounds and a
      // blast's edge; die takes a rifle round every 0.4 s until he is dead.
      ctx.player.teleport(new V(0, 0.1, 1.5), 0);
      const e = lab.spawner.place('trooper', new V(1.2, 0, -3.5), 'on');
      e.attacks = [];
      const to = new V(-1.2, 0, -1.5);
      e.behaviours = [{ name: 'wob', score: () => 1, enter(x) { x.mode = 'point'; }, frame(x) { x.moveTarget.copy(to); x.pace = 0.32; x.face = 'player'; } }];
      e.behaviour = null;
      e.thinkAt = 0;
      es.push(e);
      look = null;
    } else if (scene === 'still') {
      // One Trooper standing still, facing the player: what the body does with nothing moving.
      ctx.player.teleport(new V(0, 0.1, 4), 0);
      const e = lab.spawner.place('trooper', new V(0, 0, -2), 'on');
      e.attacks = [];
      e.behaviours = [{ name: 'wob', score: () => 1, enter(x) { x.mode = 'point'; }, frame(x) { x.moveTarget.copy(x.position); x.pace = 0; x.face = 'player'; } }];
      e.behaviour = null;
      e.thinkAt = 0;
      es.push(e);
    } else if (scene === 'course' || scene === 'squad' || scene === 'hits' || scene === 'stalker') {
      // squad: the course seen from nearer, for the sheets.
      ctx.player.teleport(new V(0, 0.1, scene === 'squad' ? 2.5 : 6), 0);
      const kinds = scene === 'stalker' ? ['stalker', 'riot', 'stalker', 'riot'] : ['trooper', 'husk', 'gunner', 'brute'];
      kinds.forEach((k, i) => {
        const from = new V((i - 1.5) * 3.2, 0, -5);
        const e = lab.spawner.place(k, from.clone(), 'on');
        e.attacks = [];
        course(e, from);
        es.push(e);
      });
    } else if (scene === 'fight') {
      ctx.player.teleport(new V(0, 0.1, 8), 0);
      const kinds = ['trooper', 'trooper', 'gunner', 'trooper', 'gunner', 'trooper'];
      kinds.forEach((k, i) => es.push(lab.spawner.place(k, new V((i - 2.5) * 2.2, 0, -4 - (i % 2) * 2), 'on')));
      look = new V(0, 1, -3);
    } else if (scene === 'stairs') {
      ctx.player.teleport(new V(-9.5, 0.1, -15), Math.PI / 2);
      for (let i = 0; i < 2; i++) {
        const e = lab.spawner.place('trooper', new V(-16.6 + i * 1.2, 0, -8.5 - i * 1.5), 'off');
        e.dummy = false;
        e.mode = 'point';
        walkTo(e, [new V(-16.6 + i * 1.2, 3, -22), new V(-16.6 + i * 1.2, 0, -8)], 0.45 + i * 0.4);
        es.push(e);
      }
      look = null;
    }
    for (const e of es) e.barkAt = Infinity;
    const r = { scene, es, frame: 0, hit: es.map(() => false), stats: null, falls: 0, stumbles: 0, why: [], phys: 0, freshFrames: 0, physFrames: 0 };
    const BONES = { hips: 0, head: 4, handL: 7, handR: 10, footL: 13, footR: 16 };
    const NAMES = Object.keys(BONES);
    const d = Object.fromEntries(NAMES.map(n => [n, []]));
    const slide = [];
    const zero = new V();
    const a = new V(), b = new V();
    const last = es.map(() => ({ ok: false, phys: [new V(), new V()], anim: [new V(), new V()] }));
    const wasDown = es.map(() => false), wasStagger = es.map(() => 0), steps = es.map(() => 0);
    const region = (e, name) => Math.max(0, e.char.rig.bones.findIndex(x => x.region === name));
    const shoot = (e, i, regionName, amount, force) => {
      if (nohit) return;
      const bone = region(e, regionName);
      const point = new V().setFromMatrixPosition(e.char.bones[bone].matrixWorld);
      const dir = point.clone().sub(ctx.player.eye).normalize();
      r.hit[i] = true;
      ctx.enemies.applyDamage(e, { amount, type: 'bullet', point, dir, force, source: 'rifle', region: regionName, bone });
    };
    r.shoot = shoot;
    const rifle = WEAPONS.gimlet ?? WEAPONS.smg;
    const tick = () => {
      requestAnimationFrame(tick);
      const f = r.frame++;
      if (scene === 'hit1') {
        const e = es[0];
        if (e.alive) e.health = Math.max(e.health, e.maxHealth * 0.6);
        if (f === 40) shoot(e, 0, 'chest', 20, rifle.force);
        if (f === 100) shoot(e, 0, 'armR', 20, rifle.force);
        if (f === 160) shoot(e, 0, 'legL', 20, rifle.force);
        if (f === 230) {
          // Behind him and to his side, 3.9 m off: past the blast's damage (3.2 m), inside its push (4.3 m).
          const at = new V().copy(e.position).add(new V(3.3, 0.3, -2.1));
          if (!nohit) ctx.combat.explode(at, { radius: 3.2, damage: 25, kind: 'grenade', source: 'grenade', team: 'player' });
        }
        // Where his bones are, frame by frame, to set against the same run with no hits.
        (r.track ??= []).push([4, 2, 7, 10, 13, 16].map(bn => new V().setFromMatrixPosition(e.char.bones[bn].matrixWorld).toArray().map(x => Math.round(x * 1000) / 1000)));
      }
      if (scene === 'die') {
        const e = es[0];
        const parts = ['chest', 'armL', 'chest', 'legR', 'abdomen', 'chest', 'armR', 'chest'];
        if (e.alive && f >= 40 && (f - 40) % 25 === 0) shoot(e, 0, parts[((f - 40) / 25) % parts.length], 16, rifle.force);
        if (!e.alive && r.diedAt === undefined) r.diedAt = f;
      }
      if (scene === 'hits') {
        const parts = ['chest', 'armR', 'legL', 'chest'];
        for (let i = 0; i < es.length; i++) if (f === 120 + i * 20 && es[i].alive) shoot(es[i], i, parts[i], 8, rifle.force ?? 30);
        if (f === 360) {
          // Behind the Husk and the Gunner, 3.9 m from each: past the blast's damage (3.2 m), inside its push (4.3 m).
          const at = new V().copy(es[1].position).add(new V(1.6, 0.3, -3.6));
          ctx.combat.explode(at, { radius: 3.2, damage: 25, kind: 'grenade', source: 'grenade', team: 'player' });
          r.blastAt = f;
          for (const i of [1, 2]) r.hit[i] = true;
          r.blastOn = es.map(e => !!e.physical);
        }
      }
      if (look) {
        const aim = look.clone().sub(ctx.player.eye);
        ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
        ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      } else {
        const t = new V().setFromMatrixPosition(es[0].char.bones[0].matrixWorld);
        const aim = t.sub(ctx.player.eye);
        ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
        ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      }
      let phys = 0;
      es.forEach((e, i) => {
        if (e.physical !== (r.wasPhys ??= es.map(() => false))[i]) (r.toggles ??= []).push({ f, i, kind: e.def.id, on: !!e.physical, strength: +e.bodyStrength.toFixed(2) });
        r.wasPhys[i] = !!e.physical;
        // After a hit: how far its struck side's hand and its head get from the animation's, the reaction's size.
        const md = ctx.gore.owned.get(e.char)?.rag?.muscle, dr = md?.collapse;
        if (r.hit[i] && dr && e.physical) {
          for (const bone of [4, 7, 10]) {
            a.setFromMatrixPosition(e.char.bones[bone].matrixWorld);
            md.animPoint(dr, bone, zero, b);
            const key = e.def.id + '.' + bone;
            (r.react ??= {})[key] = Math.max(r.react[key] ?? 0, +(a.distanceTo(b) * 100).toFixed(1));
          }
        }
        const body = ctx.gore.downed(e.char);
        const isDown = e.downed || (body && !body.led) || !e.alive;
        if (!wasDown[i] && isDown && e.alive) { r.falls++; r.why.push({ f, i, kind: e.def.id, lost: ctx.gore.owned.get(e.char)?.rag?.muscle?.balance?.lost ?? null, hit: r.hit[i] }); }
        wasDown[i] = isDown;
        const fresh = e.alive && !r.hit[i] && e.health >= e.maxHealth && !(e.burning > 0) && !((e.char.anim.dazed ?? 0) > 0) && !isDown;
        if (fresh && e.stagger > 0 && wasStagger[i] <= 0) { r.stumbles++; r.why.push({ f, i, kind: e.def.id, stumble: 'stagger' }); }
        wasStagger[i] = e.stagger;
        const m = ctx.gore.owned.get(e.char)?.rag?.muscle;
        const drive = m?.collapse;
        const stand = drive?.stand;
        if (fresh && stand && stand.steps > steps[i]) { r.stumbles++; r.why.push({ f, i, kind: e.def.id, stumble: 'catch step' }); }
        steps[i] = stand?.steps ?? 0;
        const onBody = !!(e.physical && body?.led && drive);
        if (onBody) phys++;
        if (!fresh) { last[i].ok = false; r.jit?.delete(e); return; }
        r.freshFrames++;
        if (!onBody) {
          for (const n of NAMES) d[n].push(0);
          last[i].ok = false;
          return;
        }
        r.physFrames++;
        for (const n of NAMES) {
          const bone = BONES[n];
          a.setFromMatrixPosition(e.char.bones[bone].matrixWorld);
          m.animPoint(drive, bone, zero, b);
          // The ankle pin is on the part the foot is merged into (the shin).
          const up = e.char.rig.bones[bone].parent;
          const fi = bone === 13 || bone === 16 ? m.feet?.findIndex(x => x.part.bone === bone || x.part.bone === up) ?? -1 : -1;
          if (fi >= 0) b.y += drive.floor[fi] ?? 0;
          d[n].push(a.distanceTo(b));
          // Jitter: how much the error itself shakes, frame to frame (its second difference), which a smooth lag does not.
          const J = ((r.jit ??= new Map()).get(e) ?? (r.jit.set(e, {}), r.jit.get(e)));
          const ev = a.clone().sub(b), h2 = J[n] ?? [];
          if (h2.length === 2) (((r.jd ??= {})[n] ??= [])).push(ev.clone().addScaledVector(h2[1], -2).add(h2[0]).length());
          J[n] = [h2[1] ?? ev, ev];
          // The same for the animation's own point and the real one: which of them shakes.
          for (const [key, pt] of [['anim', b], ['body', a]]) {
            const kk = n + '.' + key, h3 = J[kk] ?? [];
            if (h3.length === 2) (((r.jd ??= {})[kk] ??= [])).push(pt.clone().addScaledVector(h3[1], -2).add(h3[0]).length());
            J[kk] = [h3[1] ?? pt.clone(), pt.clone()];
          }
          ((r.kd ??= {})[e.def.id + '.' + n] ??= []).push(a.distanceTo(b));
          if (r.first === undefined && n === 'handL') r.first = { f, kind: e.def.id, d: a.distanceTo(b) };
          if (fi >= 0 && fi < 2) {
            const L = last[i];
            if (L.ok) {
              const va = Math.hypot(b.x - L.anim[fi].x, b.z - L.anim[fi].z) / 0.016;
              const vp = Math.hypot(a.x - L.phys[fi].x, a.z - L.phys[fi].z) / 0.016;
              // Planted in the animation (gore's own reading, `CollapseDrive.swing`): how fast the real foot moves over it.
              if (!drive.swing[fi]) slide.push(Math.max(0, vp - va));
            }
            L.phys[fi].copy(a);
            L.anim[fi].copy(b);
          }
        }
        last[i].ok = true;
        // Each joint's angle off its target, in degrees, and the hips' turn off the animation's.
        const rag = ctx.gore.owned.get(e.char).rag;
        const Q = e.char.root.quaternion.constructor;
        const qq = new Q();
        for (const part of rag.parts) {
          const name = e.char.rig.bones[part.bone].name;
          let ang;
          if (!part.parent) ang = 2 * Math.acos(Math.min(1, Math.abs(qq.copy(part.q).invert().multiply(drive.hipsRot).w)));
          else ang = 2 * Math.acos(Math.min(1, Math.abs(qq.copy(part.parent.q).invert().multiply(part.q).invert().multiply(part.muscle.pose).w)));
          ((r.pa ??= {})[e.def.id + '.' + name] ??= []).push(ang * 57.3 / 100);
          ((r.pd ??= {})[e.def.id + '.' + name] ??= []).push(part.muscle.drive);
          ((r.pw ??= {})[e.def.id + '.' + name] ??= []).push((part.parent ? part.w.clone().sub(part.parent.w) : part.w).length());
          ((r.pt ??= {})[e.def.id + '.' + name] ??= []).push(part.parent ? (part.muscle.poseW?.length() ?? 0) : 0);
        }
      });
      r.phys = Math.max(r.phys, phys);
      r.stats = { d, slide };
    };
    requestAnimationFrame(tick);
    window.__wob = r;
    return { scene, men: es.map(e => e.def.id), alwaysOn: (await import('/src/core/devflags.ts')).DevFlags.alwaysOn };
  }, { scene, nohit });
  if (process.env.WOB_SKIP_MS) await h.sleep(Number(process.env.WOB_SKIP_MS));
  if (!trace) return setup;
  await steady.frames(page, trace);
  const out = await page.evaluate(() => {
    const r = window.__wob;
    const q = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 100).toFixed(1); };
    const per = {};
    for (const [n, xs] of Object.entries(r.stats.d)) per[n] = { p50: q(xs, 0.5), p95: q(xs, 0.95), max: q(xs, 1) };
    const kinds = {};
    for (const [n, xs] of Object.entries(r.kd ?? {})) kinds[n] = q(xs, 0.95);
    const parts = {};
    // Each joint: degrees off its target at the median and 95th percentile, its drive, how fast it turns against its
    // parent (median and 95th, rad/s) and how fast the animation turns it (95th).
    for (const [n, xs] of Object.entries(r.pa ?? {})) parts[n] = [q(xs, 0.5), q(xs, 0.95), q(r.pd[n], 0.5) / 100, q(r.pw[n], 0.5) / 100, q(r.pw[n], 0.95) / 100, q(r.pt[n], 0.95) / 100];
    return {
      diag: r.scene !== 'still' ? undefined : (() => {
        const e0 = r.es[0], mm = window.__op2.ctx.gore.owned.get(e0.char)?.rag?.muscle;
        return mm ? mm.rag.parts.map(part => {
          const m = part.muscle, Q = part.q.constructor;
          const rel = part.parent ? new Q().copy(part.parent.q).invert().multiply(part.q) : null;
          return { name: e0.char.rig.bones[part.bone].name, mass: +part.mass.toFixed(2), hinge: !!part.hinge, k: +mm.stiffness(m).toFixed(1), inertia: +m.inertia.toFixed(3), load: +m.load.toFixed(1), drive: m.drive, gain: m.gain, grav: +part.body.gravityScale().toFixed(2), lo: m.lo, hi: m.hi,
            rel: rel && [rel.x, rel.y, rel.z, rel.w].map(x => +x.toFixed(3)), pose: [m.pose.x, m.pose.y, m.pose.z, m.pose.w].map(x => +x.toFixed(3)), cols: part.body.numColliders(), w: [part.w.x, part.w.y, part.w.z].map(x => +x.toFixed(2)) };
        }) : null;
      })(),
      partsDeg: parts,
      track: r.track ?? null, toggles: r.toggles ?? [], diedAt: r.diedAt ?? null, reactCm: r.react ?? {}, blastAt: r.blastAt ?? null, blastOn: r.blastOn ?? null,
      jitterCm: Object.fromEntries(Object.entries(r.jd ?? {}).map(([n, xs]) => [n, q(xs, 0.95)])),
      cm: per, kindsP95: kinds, first: r.first, slideCmPerS: { p50: q(r.stats.slide, 0.5), p95: q(r.stats.slide, 0.95), max: q(r.stats.slide, 1) },
      freshFrames: r.freshFrames, onBodyFrames: r.physFrames, mostOnBody: r.phys, falls: r.falls, stumbles: r.stumbles, why: r.why.slice(0, 12),
    };
  });
  return { ...setup, ...out };
}
