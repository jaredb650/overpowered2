// The siege rocket on the Test Range, for tools/clip.mjs (real game sound): twenty Troopers in a loose crowd, one rocket at them.
//   SIEGE_MODS=rocketSiege,rocketThermo SIEGE_AT=30 TMPDIR=/tmp node tools/clip.mjs --port <yours> --url "/?map=range&dev=1" \
//     --script tools/scripts/siege-clip.mjs --seconds 7 --out tools/out/siege/clip.mp4
// SIEGE_MODS= (empty) is the plain rocket, for comparison. SIEGE_STEER=1 fires 25 degrees wide and brings it back with the laser.
const MODS = (process.env.SIEGE_MODS ?? 'rocketSiege').split(',').filter(Boolean);
const AT = Number(process.env.SIEGE_AT ?? 21);
const STEER = process.env.SIEGE_STEER === '1';

export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  const got = await page.evaluate(([mods, at, steer]) => {
    const { ctx } = window.__op2;
    ctx.audio.setVolumes(0.8, 1, 0);
    Object.assign(window.__lab.settings, { ai: 'off', overlay: false });
    window.__lab.changed();
    // An open floor: the range's parked vehicles and guns stand in the lane and set each other off.
    const cm = ctx.progression.callInsManager;
    ctx.progression.driveables?.clear?.();
    (cm?.emplacements?.clear ?? cm?.emplacements?.reset)?.call(cm.emplacements);
    const P = ctx.player, V = P.eye.constructor;
    P.teleport(new V(0, 0.1, 14), 0);
    P.velocity.set(0, 0, 0);
    P.yaw = steer ? 0.44 : 0;
    P.pitch = Math.atan2(0.9 - P.eye.y, at);
    const w = ctx.weapons;
    w.give('rocket');
    for (const id of [...w.fitted]) if (id.startsWith('rocket')) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    w.switchTo('rocket');
    w.refillMagazines();
    let n = 0;
    for (let i = 0; i < 20; i++) {
      const a = i * 2.4, r = 1.5 + 2.2 * Math.sqrt(i);
      window.__lab.spawner.place('trooper', new V(Math.cos(a) * r, 0, 14 - at + Math.sin(a) * r * 0.8), 'off');
      n++;
    }
    window.__siege = { health: P.health, booms: [] };
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (p, b) => { window.__siege.booms.push([b.source, Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, b.radius]); explode(p, b); };
    return { fitted: [...w.fitted].filter(m => m.startsWith('rocket')), ammo: { ...w.ammo() }, mode: w.ammoMode, placed: n };
  }, [MODS, AT, STEER]);
  await h.sleep(1500);
  return got;
}

export async function during(page, h) {
  const at = AT, steer = STEER;
  return page.evaluate(([at, steer]) => new Promise(done => {
    const { ctx } = window.__op2;
    const t0 = performance.now();
    const fps = [];
    let last = t0, shot = false;
    if (steer) { ctx.input.simulate('aim', true); setTimeout(() => ctx.input.simulate('aim', false), 60); }
    const tick = () => {
      const now = performance.now(), t = now - t0;
      fps.push(now - last); last = now;
      if (!shot && t > 300) { shot = true; ctx.input.simulate('fire', true); setTimeout(() => ctx.input.simulate('fire', false), 60); }
      if (steer && t > 500) ctx.player.yaw = Math.max(0, 0.44 - (t - 500) / 900 * 0.44);
      if (t < 5600) return requestAnimationFrame(tick);
      fps.sort((a, b) => b - a);
      done({ standing: ctx.enemies.alive.filter(e => e.alive).length, booms: window.__siege.booms, healthLost: window.__siege.health - ctx.player.health, ammo: { ...ctx.weapons.ammo() }, worst: fps.slice(0, 4).map(Math.round), median: Math.round(fps[fps.length >> 1] * 10) / 10 });
    };
    requestAnimationFrame(tick);
  }), [at, steer]);
}
