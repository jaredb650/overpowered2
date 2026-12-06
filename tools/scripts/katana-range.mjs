// The katana in the real game on the Test Range (`/?map=range`), as a tools/sheet.mjs --script: the player stands at the
// range's origin (other spots have things that move the player), invulnerable, sword drawn, aim fixed. Inputs are counted
// in frames so they happen during the sheet. Plan: docs/proposals/katana-animation.md (view C).
//
//   KAT=chain node tools/sheet.mjs --port <PORT> --url "/?map=range" --script tools/scripts/katana-range.mjs \
//     --frames 150 --every 16 --pick 30 --w 1440 --h 900 --video tools/out/<job>/swings.mp4 --out tools/out/<job>/game-chain.png
//
// A 4x slow copy of a video: ffmpeg -t 1.9 -i swings.mp4 -filter:v "setpts=4*PTS" -an swings-slow4.mp4
//
// KAT=chain  hold fire through three slashes at three troopers, then a right click (after three slashes that is the tornado)
// KAT=stab   one right click at a trooper 3 m off
// KAT=stabkill  the same, the trooper on 1 health: the stab kills him, his body stays on the blade until the pull-out
//            (melee/stabSink.ts StabHold). `window.__stabLog` has, per frame: blade hidden, chest height and distance, hold on
// KAT=guard  hold right click (a stab, then the guard); six shots are blocked; let go, hold again, one shot is parried
// KAT=air    hold fire with nobody there
// KAT_LOG=1 prints the sword's pose on every frame as "[kat] pose ..." console errors (they come out in the sheet's
// `errors`); tools/scripts/katana-measure.mjs turns the sheet's JSON into the finish-line numbers.
const KAT = process.env.KAT ?? 'chain';
const LOG = process.env.KAT_LOG === '1';

export default async function katana(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(KAT => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    lab.draw('sword');
    const at = (ahead, side) => new V(side, 0, -ahead);
    if (KAT === 'chain') {
      lab.spawner.place('trooper', at(2.3, 0), 'off');
      lab.spawner.place('trooper', at(2.6, 1.0), 'off');
      lab.spawner.place('trooper', at(2.6, -1.0), 'off');
      lab.spawner.place('trooper', at(3.6, 0.1), 'off');
    } else if (KAT === 'stab' || KAT === 'stabkill') {
      lab.spawner.place('trooper', at(3.2, 0), 'off');
    }
    window.__aim = () => {
      P.teleport(new V(0, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = -0.06;
    };
    window.__aim();
  }, KAT);
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  if (LOG) await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const r = ctx.viewmodel;
    const a = r.a;
    const clipMod = await import('/src/weapons/viewmodels/models/swordClip.ts');
    for (const [m, b] of Object.entries(clipMod.KATANA_BEATS)) console.error(`[kat] beats ${m} ${[b.load, b.hit, b.stop, b.settle, b.set].map(x => x.toFixed(4)).join(' ')} n ${clipMod.KATANA_CUTS[m].n.map(x => x.toFixed(4)).join(' ')}`);
    console.error(`[kat] stab ${JSON.stringify(clipMod.STAB)}`);
    const t0 = ctx.time.elapsed;
    const update = r.update.bind(r);
    const f = x => x.toFixed(5);
    r.update = (...args) => {
      update(...args);
      const g = r.gun;
      console.error(`[kat] pose ${(ctx.time.elapsed - t0).toFixed(4)} ${a.swing ?? '-'} ${f(a.swingP)} ${f(clipMod.clipTime.t)} ${a.contact >= 0 ? f(a.contact) : -1} ${f(a.sink)} ${f(g.position.x)} ${f(g.position.y)} ${f(g.position.z)} ${f(g.quaternion.x)} ${f(g.quaternion.y)} ${f(g.quaternion.z)} ${f(g.quaternion.w)}`);
    };
  });
  await page.evaluate(KAT => {
    const { ctx } = window.__op2;
    const input = ctx.input;
    const P = ctx.player;
    const shot = side => () => {
      const from = P.eye.clone().addScaledVector(P.forward, 14);
      from.x += side;
      from.y += 0.2;
      const to = P.eye.clone();
      to.y -= 0.35;
      ctx.combat.fireRay(from, to.sub(from).normalize(), { damage: 12, source: 'trooper', team: 'enemy', tracer: 'enemy' });
    };
    const key = (a, on) => () => input.simulate(a, on);
    const plan = {
      chain: [[6, key('fire', true)], [58, key('fire', false)], [100, key('aim', true)], [103, key('aim', false)]],
      air: [[6, key('fire', true)], [58, key('fire', false)]],
      stab: [[6, key('aim', true)], [9, key('aim', false)]],
      stabkill: [[6, key('aim', true)], [9, key('aim', false)]],
      guard: [
        [6, key('aim', true)],
        [50, shot(0.6)], [57, shot(-0.4)], [64, shot(0.2)], [71, shot(-0.7)], [78, shot(0.5)], [85, shot(-0.2)],
        [100, key('aim', false)], [108, key('aim', true)], [128, shot(0.3)], [146, key('aim', false)],
      ],
    }[KAT];
    if (KAT === 'stabkill') {
      for (const e of ctx.enemies.alive) e.health = 1;
      const log = (window.__stabLog = []);
      const vm = ctx.viewmodel;
      const c = new P.position.constructor();
      const e0 = ctx.enemies.alive[0];
      const frame = () => {
        const has = e0 && ctx.gore.centerOf?.(e0.char, c);
        log.push({ t: ctx.time.elapsed, sink: vm.a?.sink ?? 0, p: vm.a?.swingP ?? 0, alive: e0?.alive, y: has ? c.y : null, d: has ? c.distanceTo(P.eye) : null });
        if (log.length < 400) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    let f = 0;
    const tick = () => {
      f++;
      while (plan.length && f >= plan[0][0]) plan.shift()[1]();
      if (plan.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, KAT);
}
