// Still fighting on its muscles (gore overhaul 2, stage 4a): a Trooper on the Test Range, strafing and shooting at the
// player, takes a hard hit. A trigger for tools/sheet.mjs (the frozen clock, so the same sheet every run), and a probe.
//
//   The sheet (what it looks like):
//     LED=run node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/led-seq.mjs \
//       --frames 36 --every 96 --cols 6 --dpr 2 --w 1440 --h 900 --crop 420,190,600,520 --out tools/out/<you>/led-run.png
//   The numbers (what it did, frame by frame): LED_TRACE=<frames> with tools/shot.mjs and the same script and URL:
//     LED=run LED_TRACE=300 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/led-seq.mjs --out tools/out/<you>/led-run-trace.png
//   Add `&physai=0` to the URL for the game of before (on its muscles = out of the fight).
//
// LED picks the case:
//   run    strafing at a run and shooting, a hard chest shot it may catch (the dice loaded against a fall)
//   walk   the same at a walk
//   down   the same, hit hard enough to go down
//   again  `run`, then a second hard shot 0.5 s later while it is still on its muscles, which fells it
//   fire   `run`, then an SMG held on it: a round every 6 frames for 1.5 s
//   stand  standing and shooting, a hard chest shot
// LED_PACE sets how fast it strafes (1.35 is a run, 0.75 a walk). LED_KIND another enemy (gunner, husk, brute).
import * as steady from './lib/steady.mjs';

const kind = process.env.LED ?? 'run';
const trace = Number(process.env.LED_TRACE ?? 0);
const CASES = {
  run: { pace: 1.35, hit: { amount: 18, force: 34, shock: 0.85, sure: true } },
  walk: { pace: 0.75, hit: { amount: 18, force: 34, shock: 0.85, sure: true } },
  stand: { pace: 0, hit: { amount: 18, force: 34, shock: 0.85, sure: true } },
  down: { pace: 1.35, hit: { amount: 18, force: 60, shock: 9 } },
  again: { pace: 1.35, hit: { amount: 18, force: 34, shock: 0.85, sure: true }, then: { after: 30, amount: 10, force: 110, shock: 9 } },
  fire: { pace: 1.35, hit: { amount: 18, force: 34, shock: 0.85, sure: true }, stream: { after: 12, gap: 6, frames: 90, amount: 6, force: 20 } },
};

// Under tools/sheet.mjs the clock is already frozen; alone, this freezes it.
export const before = page => (process.env.OP2_SHEET ? undefined : steady.install(page, { seed: Number(process.env.LED_SEED ?? 1) }));

export default async function (page, h0) {
  const sheet = !!process.env.OP2_SHEET;
  const h = sheet ? h0 : steady.helpers(page, h0);
  if (!sheet) await steady.ready(page);
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(96);
  }
  const c = { ...CASES[kind] ?? CASES.run };
  if (process.env.LED_PACE) c.pace = Number(process.env.LED_PACE);
  const id = process.env.LED_KIND ?? 'trooper';
  const setup = await page.evaluate(({ c, id }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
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
    ctx.player.teleport(new V(0, 0.1, Number(c.view ?? 6)), 0);
    // Walking a line across the player's view, as the lab's "Walking" does, but armed and facing the player: it strafes
    // and shoots. With no pace it stands and shoots.
    const e = lab.spawner.place(id, new V(0, 0, 0), c.pace > 0 ? 'patrol' : 'on');
    e.attacks = e.def.attacks;
    if (c.pace <= 0) { e.behaviours = []; e.mode = 'hold'; }
    const shots = { n: 0 };
    const combat = ctx.combat;
    for (const name of ['spawnProjectile', 'fireRay']) {
      const real = combat[name];
      if (typeof real !== 'function') continue;
      combat[name] = function (o, ...rest) {
        if (o && (o.team === 'enemy' || o.source === e.id)) shots.n++;
        return real.call(this, o, ...rest);
      };
    }
    const r = { e, shots, frame: 0, hitAt: -1, rows: [], streaming: null, pending: null, c };
    r.hit = (spec, sure) => {
      const bone = e.char.rig.bones.findIndex(b => b.region === 'chest');
      const point = new V().setFromMatrixPosition(e.char.bones[bone].matrixWorld);
      // From the player's side, as a shot from where the camera is.
      const dir = new V(e.position.x - ctx.player.position.x, 0, e.position.z - ctx.player.position.z).normalize();
      if (spec.shock !== undefined) { e.shock = spec.shock; e.reactAt = 0; }
      const before = Math.random;
      if (sure) Math.random = () => 0.999;
      try { ctx.enemies.applyDamage(e, { amount: spec.amount, type: 'bullet', point, dir, force: spec.force, source: 'test', region: 'chest', bone }); } finally { Math.random = before; }
    };
    // Every frame: keep it strafing at its pace and facing the player, keep the camera on it, and note what it is doing.
    const tick = () => {
      requestAnimationFrame(tick);
      if (!e.alive && r.frame > 600) return;
      if (e.alive) {
        e.health = Math.max(e.health, e.maxHealth * 0.6);
        if (c.pace > 0) { e.pace = c.pace; e.face = 'player'; }
      }
      const hips = new V().setFromMatrixPosition(e.char.bones[0].matrixWorld);
      const eye = ctx.player.eye;
      const aim = new V(hips.x, Math.max(0.6, hips.y * 0.95), hips.z).sub(eye);
      ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
      ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      if (r.hitAt >= 0) {
        const since = r.frame - r.hitAt;
        const t = c.then;
        if (t && since === t.after && e.alive) r.hit(t, false);
        const s = c.stream;
        if (s && since >= s.after && since < s.after + s.frames && (since - s.after) % s.gap === 0 && e.alive) r.hit(s, false);
        const body = ctx.gore.downed(e.char);
        const stand = ctx.gore.owned.get(e.char)?.rag?.muscle?.collapse?.stand ?? null;
        r.rows.push({
          f: since, alive: e.alive, physical: e.physical === true, downed: e.downed, led: body?.led === true, standing: body?.standing === true,
          strength: +(e.physical ? e.bodyStrength : body ? body.strength : 1).toFixed(2), gap: body ? +body.gap.toFixed(3) : 0,
          budget: stand ? +stand.budget.toFixed(2) : null, stagger: +Math.max(0, e.stagger).toFixed(2), speed: +Math.hypot(e.velocity.x, e.velocity.z).toFixed(2),
          attack: e.attack ? e.attackPhase : null, shots: shots.n, hipsY: +hips.y.toFixed(2),
          off: +Math.hypot(hips.x - e.position.x, hips.z - e.position.z).toFixed(3), x: +e.position.x.toFixed(2), z: +e.position.z.toFixed(2),
        });
      }
      r.frame++;
    };
    requestAnimationFrame(tick);
    window.__led = r;
    return { id, hp: e.maxHealth };
  }, { c, id });

  // Up to speed and shooting before the hit.
  await h.sleep(16 * (c.pace > 0 ? 150 : 90));
  const at = await page.evaluate(() => {
    const r = window.__led;
    const before = r.shots.n;
    r.hitAt = r.frame;
    r.hit(r.c.hit, r.c.hit.sure === true);
    return { shotsBefore: before, speed: +Math.hypot(r.e.velocity.x, r.e.velocity.z).toFixed(2), physical: r.e.physical === true, downed: r.e.downed };
  });
  if (!trace) return { case: kind, ...setup, at };

  await steady.frames(page, trace);
  const rows = await page.evaluate(() => window.__led.rows);
  // What the trace says, in a few numbers.
  const first = (test) => { const i = rows.findIndex(test); return i < 0 ? -1 : rows[i].f; };
  const onMuscles = rows.filter(r => r.led || r.standing || r.downed);
  const physical = rows.filter(r => r.physical);
  const summary = {
    case: kind, ...setup, at, frames: rows.length,
    physicalFrames: physical.length,
    handedBackAt: (() => { let last = -1; rows.forEach(r => { if (r.physical || r.downed) last = r.f; }); return last >= 0 && last < rows[rows.length - 1].f ? last + 1 : -1; })(),
    downedAt: first(r => r.downed),
    shotsWhilePhysical: physical.length ? physical[physical.length - 1].shots - at.shotsBefore : 0,
    firstShotAfterHit: first(r => r.shots > at.shotsBefore),
    firstAttackAfterHit: first(r => r.attack !== null),
    leastStrength: physical.length ? Math.min(...physical.map(r => r.strength)) : null,
    mostGap: onMuscles.length ? Math.max(...onMuscles.map(r => r.gap)) : 0,
    mostHipsOffAi: physical.length ? Math.max(...physical.map(r => r.off)) : 0,
    lowestHips: Math.min(...rows.map(r => r.hipsY)),
    movedWhilePhysical: physical.length ? +Math.hypot(physical[physical.length - 1].x - physical[0].x, physical[physical.length - 1].z - physical[0].z).toFixed(2) : 0,
    totalShots: rows.length ? rows[rows.length - 1].shots - at.shotsBefore : 0,
  };
  return { summary, rows: process.env.LED_ROWS ? rows : rows.filter((_, i) => i % 10 === 0) };
}
