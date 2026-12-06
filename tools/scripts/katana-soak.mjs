// A living trooper after N katana swings (or N SMG rounds), then a close front still on a frozen clock: what a blade leaves on
// a body that does not die (katana-no-soak, 2026-12-06). Repeatable: the clock is stepped frame by frame and Math.random seeded.
//
//   SOAK_SWINGS=4 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/katana-soak.mjs --out tools/out/<you>/after.png
//
// SOAK_WEAPON=smg fires SOAK_SHOTS rounds at his chest and belly instead. SOAK_DIST: how far in front of him the camera ends (1.5 m).
// He stands with his AI off; his health is topped up before every hit and his limb pools tripled, so he lives (a limb may still
// come off). SOAK_STUB=paintSoak,paintStreak,... turns those blood-map painters off, to see which one paints what. The result
// has every bleed started on him (`bleeds`: bone, tier, soak share and limit), his wear by region and the camera's distance.
// Run one at a time: two at once on one machine are not the same picture twice.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page) {
  await steady.ready(page, { until: "!!window.__lab && window.__op2?.game?.state === 'playing'" });
  await steady.frames(page, 30);
  const arg = {
    weapon: process.env.SOAK_WEAPON ?? 'sword',
    swings: Number(process.env.SOAK_SWINGS ?? 4),
    shots: Number(process.env.SOAK_SHOTS ?? 6),
    dist: Number(process.env.SOAK_DIST ?? 1.5),
    stub: (process.env.SOAK_STUB ?? '').split(','),
  };
  await page.evaluate(arg => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    Object.assign(lab.settings, { ai: 'off', overlay: false });
    lab.changed();
    const P = ctx.player;
    const V = P.position.constructor;
    const input = ctx.input;
    const a = ctx.viewmodel.a;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    P.yaw = 0;
    P.pitch = -0.16;
    lab.draw(arg.weapon);
    const log = (window.__soak = { hits: [], notes: [], done: false });
    ctx.events.on?.('enemy:killed', () => log.notes.push('KILLED'));
    ctx.events.on?.('enemy:severed', s => log.notes.push(`severed ${s.region}`));
    ctx.events.on?.('enemy:damaged', h => log.hits.push({ src: h.damage?.source ?? h.source ?? h.info?.source }));
    ctx.events.on?.('enemy:hit', h => log.hits.push({ src: h.damage?.source ?? h.source ?? h.info?.source }));
    // SOAK_STUB=paintSoak,paintStreak,...: those blood-map painters do nothing (finding which one paints what).
    const stubbed = new Set();
    const stub = () => {
      const pool = ctx.gore.surfaceBlood.pool;
      if (!pool) return;
      const proto = Object.getPrototypeOf(pool);
      for (const name of arg.stub) if (name && !stubbed.has(name)) { stubbed.add(name); proto[name] = () => false; }
    };
    // Every bleed started on a body, for the log.
    const SB = ctx.gore.surfaceBlood;
    const bleed = SB.bleedWound.bind(SB);
    log.bleeds = [];
    SB.bleedWound = (char, o) => {
      log.bleeds.push({ f: ctx.time.frame, bone: o.bone, tier: o.tier, soak: o.soak, most: o.soakMost, zone: o.zone, y: +o.point.y.toFixed(2) });
      return bleed(char, o);
    };
    let man = null;
    const topUp = () => { if (man && !man.dead) man.health = man.maxHealth * 20; };
    const wait = n => () => --n <= 0;
    const run = fn => () => { fn(); return true; };
    const until = test => { let n = 0; return () => test() || ++n > 600; };
    const press = (b, on) => run(() => input.simulate(b, on));
    const idle = () => !a.swing;
    const standing = () => !man || (!man.downed && !(man.rising > 0) && !(man.stagger > 0));
    const steps = [
      wait(8),
      run(() => {
        man = lab.spawner.place('trooper', new V(0, 0, -2.2), 'off');
        for (const r of [...man.limbHp.keys()]) man.limbHp.set(r, man.limbHp.get(r) * 3);
        man.yaw = 0;
        window.__man = man;
        stub();
      }),
      wait(30),
    ];
    if (arg.weapon === 'sword') {
      for (let i = 0; i < arg.swings; i++) {
        steps.push(until(standing), run(() => { P.teleport(new V(man.position.x, 0.1, man.position.z + 2.2), 0); P.velocity.set(0, 0, 0); P.yaw = 0; P.pitch = -0.16; topUp(); }), wait(6));
        steps.push(press('fire', true), wait(3), press('fire', false), until(() => !!a.swing), until(idle), wait(10));
      }
    } else {
      steps.push(run(() => { P.teleport(new V(man.position.x, 0.1, man.position.z + 3), 0); P.yaw = 0; }), wait(60));
      for (let i = 0; i < arg.shots; i++) {
        // Chest then belly, a little left and right: one round a tap.
        const k = i % 3;
        steps.push(until(standing), run(() => { P.yaw = (k - 1) * 0.035; P.pitch = i % 2 ? -0.16 : -0.08; topUp(); }), wait(4), press('fire', true), wait(4), press('fire', false), wait(24));
      }
    }
    steps.push(wait(20), until(standing), run(() => {
      // In front of him, looking at his chest.
      const f = [Math.sin(man.yaw), Math.cos(man.yaw)];
      P.teleport(new V(man.position.x + f[0] * arg.dist, man.position.y + 0.1, man.position.z + f[1] * arg.dist), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = Math.atan2(f[0], f[1]);
      P.pitch = -0.3;
    }), wait(90), run(() => { log.done = true; log.alive = !!man && !man.dead; }));
    const tick = () => {
      while (steps.length && steps[0]()) steps.shift();
      if (steps.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, arg);
  for (let i = 0; i < 400; i++) {
    await steady.frames(page, 10);
    if (await page.evaluate(() => window.__soak.done)) break;
  }
  return page.evaluate(() => {
    const m = window.__man;
    const ch = m?.char;
    const wear = {};
    for (const r of ['head', 'neck', 'chest', 'abdomen', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR']) {
      const w = ch?.wearOf?.(r);
      if (w) wear[r] = +w.toFixed(3);
    }
    const P = window.__op2.ctx.player;
    const dist = m ? +Math.hypot(P.position.x - m.position.x, P.position.z - m.position.z).toFixed(2) : null;
    return { ...window.__soak, wear, dist, bloodiness: ch?.bloodiness, blood: m?.blood };
  });
}
