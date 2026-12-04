// A trigger for tools/clip.mjs (main checkout) on the Test Range: the SPRIG with its mods, three Troopers at 10-12 m, then one
// of four scenes recorded with the game's own sound.
//
//   SPRIG_CLIP=sear node /home/jared/jared/overpowered2/tools/clip.mjs --port <yours> --url "/?map=range&dev=1" \
//     --script tools/scripts/sprig-clip.mjs --seconds 3.5 --w 1440 --h 900 --dpr 2 --out tools/out/review/sprig/clip-sear.mp4
//
// SPRIG_CLIP:
//   semi    no mods: five pulls 0.35 s apart
//   sear    Auto Sear + 33-round magazine: the trigger held until 33 rounds have left (the ring, flash, shake and spasm)
//   select  Auto Sear: hold R (SEMI: AS ISSUED), three pulls, hold R (AUTO: UNAUTHORISED), a short burst
//   akimbo  Auto Sear + akimbo: the trigger held until both magazines (34) are out
// The Troopers are placed with AI off and normal health, so they fall as the rounds land.
const SCENE = process.env.SPRIG_CLIP ?? 'sear';
const MODS = { semi: [], sear: ['sprigSear', 'sprigMag'], select: ['sprigSear'], akimbo: ['sprigSear', 'sprigAkimbo'] }[SCENE];

export default async function setup(page, h) {
  if (!MODS) throw new Error(`SPRIG_CLIP ${SCENE}: semi, sear, select or akimbo`);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  const got = await page.evaluate(mods => {
    const { ctx } = window.__op2;
    ctx.audio.setVolumes(0.8, 1, 0);
    Object.assign(window.__lab.settings, { ai: 'off', overlay: false });
    window.__lab.changed();
    const P = ctx.player;
    const V = P.eye.constructor;
    P.modifiers.invulnerable = true;
    P.teleport(new V(0, 0.1, 0), 0);
    P.velocity.set(0, 0, 0);
    P.yaw = 0;
    P.pitch = Math.atan2(1.2 - P.eye.y, 10);
    const w = ctx.weapons;
    w.give('sprig');
    for (const id of [...w.fitted]) if (id.startsWith('sprig')) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    w.switchTo('sprig');
    w.refillMagazines();
    for (const [d, x] of [[10, -1.2], [11, 0], [12, 1.2]]) window.__lab.spawner.place('trooper', new V(x, 0, -d), 'off');
    window.__clipFired = 0;
    ctx.events.on('weapon:fired', () => { window.__clipFired++; });
    return { gun: w.current?.id ?? w.currentId, fitted: [...w.fitted].filter(m => m.startsWith('sprig')), mag: w.ammo().mag };
  }, MODS);
  await h.sleep(1400); // the draw
  return { scene: SCENE, ...got };
}

export async function during(page) {
  return page.evaluate(SCENE => new Promise(done => {
    const { ctx } = window.__op2;
    const input = ctx.input;
    const t0 = performance.now();
    const log = [];
    // Steps: [startMs, action, arg]; 'fire' pulls for `arg` ms, 'R' holds reload `arg` ms, 'dump' holds fire until `arg` rounds.
    const plan = {
      semi: [0, 350, 700, 1050, 1400].map(t => [t, 'fire', 40]),
      sear: [[0, 'dump', 33]],
      akimbo: [[0, 'dump', 34]],
      select: [[0, 'R', 450], [900, 'fire', 40], [1200, 'fire', 40], [1500, 'fire', 40], [2000, 'R', 450], [2800, 'fire', 350]],
    }[SCENE];
    let i = 0, active = null;
    const tick = () => {
      const t = performance.now() - t0;
      if (!active && i < plan.length && t >= plan[i][0]) {
        const [, act, arg] = plan[i];
        active = { act, arg, at: t, fired0: window.__clipFired };
        input.simulate(act === 'R' ? 'reload' : 'fire', true);
        log.push({ act, atMs: Math.round(t) });
      } else if (active) {
        const { act, arg, at, fired0 } = active;
        const over = act === 'dump' ? window.__clipFired - fired0 >= arg || t - at > 3000 : t - at >= arg;
        if (over) { input.simulate(act === 'R' ? 'reload' : 'fire', false); active = null; i++; }
      }
      if (i < plan.length) requestAnimationFrame(tick);
      else done({ log, fired: window.__clipFired, mag: ctx.weapons.ammo().mag });
    };
    requestAnimationFrame(tick);
  }), SCENE);
}
