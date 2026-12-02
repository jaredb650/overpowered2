// Always on its muscles, the nearest few (gore overhaul 2, stage 4b): four scenes on the Test Range for tools/sheet.mjs
// (frozen clock, the same sheet every run) and, with AO_TRACE, the numbers.
//
//   AO=squad node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/alwayson-seq.mjs \
//     --frames 36 --every 64 --cols 6 --dpr 2 --w 1440 --h 900 --out tools/out/<you>/ao-squad.png
//   AO=squad AO_TRACE=300 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 \
//     --script tools/scripts/alwayson-seq.mjs --out tools/out/<you>/ao-squad-trace.png
//   Add `&alwayson=0` to the URL for stage 4a (only a hard stagger puts a body on its muscles).
//
// AO picks the scene:
//   squad   five Troopers walking at the player and shooting, an SMG round into one of them every 5 frames (chest and
//           arms in turn), their health kept up: every round pushes a real body, and none of them switches
//   stairs  a Trooper walks up the range's stairs toward the player on the deck and takes a rifle round half way up
//   burn    a Trooper set alight 6 m away, kept alive: loose and shaking on his own body as he burns
//   crowd   sixteen Husks bunched up and rushing the player through each other. AO_LEGS=meet puts their legs back among
//           the other bodies every frame (the collisions of before stage 4b), to compare
// AO_COUNT sets how many may be on their body (the "Physical bodies" setting; default: the setting's own). AO_SKIP_MS lets
// the scene run that long before the sheet's first frame (stairs: 3900 puts the round half way up in view).
import * as steady from './lib/steady.mjs';

const scene = process.env.AO ?? 'squad';
const trace = Number(process.env.AO_TRACE ?? 0);
const count = process.env.AO_COUNT ? Number(process.env.AO_COUNT) : null;
const legsMeet = process.env.AO_LEGS === 'meet';

export const before = page => (process.env.OP2_SHEET ? undefined : steady.install(page, { seed: Number(process.env.AO_SEED ?? 1) }));

export default async function (page, h0) {
  const sheet = !!process.env.OP2_SHEET;
  const h = sheet ? h0 : steady.helpers(page, h0);
  if (!sheet) await steady.ready(page);
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(96);
  }
  const setup = await page.evaluate(async ({ scene, count, legsMeet }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const ao = await import('/src/enemies/alwaysOn.ts');
    const { WEAPONS } = await import('/src/weapons/data.ts');
    if (count !== null) ao.AlwaysOnTuning.count = count;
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

    const walkTo = (e, at, pace, face) => {
      e.behaviours = [{ name: 'ao', score: () => 1, enter(x) { x.mode = 'point'; x.face = face; x.pace = pace; x.moveTarget.copy(at); }, frame(x) { x.moveTarget.copy(at); x.pace = pace; } }];
      e.behaviour = null;
      e.thinkAt = 0;
    };
    const es = [];
    let look = null;
    if (scene === 'squad') {
      ctx.player.teleport(new V(0, 0.1, 4), 0);
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 1.5;
        const e = lab.spawner.place('trooper', new V(x, 0, -6 - (i % 2) * 1.2), 'on');
        walkTo(e, new V(x * 0.8, 0, 0), 0.45, 'player');
        es.push(e);
      }
      look = new V(0, 1.0, -3.5);
    } else if (scene === 'stairs') {
      // Beside the stairs, at their foot: he climbs across the view.
      ctx.player.teleport(new V(-9.5, 0.1, -15), Math.PI / 2);
      const e = lab.spawner.place('trooper', new V(-16, 0, -8.5), 'off');
      e.dummy = false;
      e.mode = 'point';
      walkTo(e, new V(-16, 3, -22), 0.5, 'move');
      es.push(e);
      look = null;
    } else if (scene === 'burn') {
      ctx.player.teleport(new V(0, 0.1, 7), 0);
      const e = lab.spawner.place('trooper', new V(0, 0, 0), 'on');
      e.attacks = [];
      es.push(e);
      look = null;
    } else {
      ctx.player.teleport(new V(0, 0.1, 13), 0);
      for (let i = 0; i < 16; i++) {
        const col = i % 4, row = Math.floor(i / 4);
        es.push(lab.spawner.place('husk', new V((col - 1.5) * 0.85 + (row % 2) * 0.3, 0, -3 - row * 0.85), 'on'));
      }
      look = new V(0, 1, 2);
    }
    for (const e of es) e.barkAt = Infinity;
    const smg = WEAPONS.smg ?? WEAPONS.rivet;
    const r = { es, frame: 0, rows: [], switches: 0, falls: 0, hits: 0, wasPhysical: es.map(() => false), wasDown: es.map(() => false), hitFrom: scene === 'squad' ? 20 : -1 };
    const region = (e, name) => Math.max(0, e.char.rig.bones.findIndex(b => b.region === name));
    r.shoot = (e, regionName, amount, force) => {
      const bone = region(e, regionName);
      const point = new V().setFromMatrixPosition(e.char.bones[bone].matrixWorld);
      const dir = point.clone().sub(ctx.player.eye).normalize();
      ctx.enemies.applyDamage(e, { amount, type: 'bullet', point, dir, force, source: 'smg', region: regionName, bone });
      r.hits++;
    };
    const tick = () => {
      requestAnimationFrame(tick);
      const f = r.frame++;
      for (const e of es) if (e.alive) e.health = Math.max(e.health, e.maxHealth * 0.7);
      if (scene === 'squad' && f >= r.hitFrom && (f - r.hitFrom) % 5 === 0) {
        const alive = es.filter(e => e.alive && !e.downed);
        const e = alive[Math.floor((f - r.hitFrom) / 5) % Math.max(1, alive.length)];
        const parts = ['chest', 'armR', 'chest', 'armL', 'chest'];
        if (e) r.shoot(e, parts[Math.floor((f - r.hitFrom) / 25) % parts.length], 6, smg.force ?? 20);
      }
      if (scene === 'stairs') {
        const e = es[0];
        if (e.alive && r.hitAt === undefined && e.position.z < -16.6) { r.hitAt = f; r.shoot(e, 'chest', 14, 34); }
      }
      if (scene === 'burn' && f === 30) ctx.enemies.afflict(es[0], 'burn', 14);
      if (legsMeet) for (const e of es) ctx.gore.owned.get(e.char)?.rag?.living?.(false);
      // The camera: on the scene's middle, or on the one man.
      const t = look ?? new V().setFromMatrixPosition(es[0].char.bones[0].matrixWorld);
      const aim = t.clone().sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
      ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      let physical = 0, down = 0;
      es.forEach((e, i) => {
        const body = ctx.gore.downed(e.char);
        const isDown = e.downed || (body && !body.led);
        if (e.physical) physical++;
        if (isDown) down++;
        // A switch: on its body and then not, standing and alive both frames. A fall is not one.
        if (r.wasPhysical[i] && !e.physical && e.alive && !isDown) r.switches++;
        if (!r.wasDown[i] && isDown) {
          r.falls++;
          const m = ctx.gore.owned.get(e.char)?.rag?.muscle;
          (r.why ??= []).push({ f, i, lost: m?.balance?.lost ?? null, speed: +Math.hypot(e.velocity.x, e.velocity.z).toFixed(1), stagger: +e.stagger.toFixed(2), hp: Math.round(e.health) });
        }
        r.wasPhysical[i] = e.physical;
        r.wasDown[i] = !!isDown;
      });
      const e0 = es[0];
      const hips = new V().setFromMatrixPosition(e0.char.bones[0].matrixWorld);
      const footL = new V().setFromMatrixPosition(e0.char.bones[13].matrixWorld);
      const footR = new V().setFromMatrixPosition(e0.char.bones[16].matrixWorld);
      r.rows.push({ f, physical, down, strength: +e0.bodyStrength.toFixed(2), y: +e0.position.y.toFixed(2), z: +e0.position.z.toFixed(2), hipsY: +hips.y.toFixed(2), footL: +footL.y.toFixed(2), footR: +footR.y.toFixed(2), burning: +e0.burning.toFixed(1) });
    };
    requestAnimationFrame(tick);
    window.__ao = r;
    return { scene, count: ao.AlwaysOnTuning.count, flag: (await import('/src/core/devflags.ts')).DevFlags.alwaysOn, men: es.length };
  }, { scene, count, legsMeet });
  // AO_SKIP_MS: let the scene run this long before the sheet's first frame.
  if (process.env.AO_SKIP_MS) await h.sleep(Number(process.env.AO_SKIP_MS));
  if (!trace) return setup;
  await steady.frames(page, trace);
  const out = await page.evaluate(() => {
    const r = window.__ao;
    const rows = r.rows;
    return {
      frames: rows.length, why: r.why ?? [], hits: r.hits, switches: r.switches, falls: r.falls,
      physicalMean: +(rows.reduce((a, x) => a + x.physical, 0) / rows.length).toFixed(2),
      physicalMost: Math.max(...rows.map(x => x.physical)),
      downMost: Math.max(...rows.map(x => x.down)),
      leastStrength: Math.min(...rows.map(x => x.strength)),
      hitAt: r.hitAt ?? null,
      rows: rows.filter((_, i) => i % 15 === 0),
    };
  });
  return { ...setup, ...out };
}
