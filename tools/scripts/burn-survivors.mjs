// The slow burn and its survivors (enemies/slowBurn.ts): a trigger for tools/sheet.mjs on a real Endless Humans run, one
// Outpost soldier set alight in front of the camera, which stays SF_DIST metres from him and follows him wherever he runs.
// A label in the top left gives the world time since he caught, his health and what he is doing.
//
//   SF_CASE=burn node tools/sheet.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" \
//     --script tools/scripts/burn-survivors.mjs --frames 24 --every 1500 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/burn.png
//
// SF_CASE  burn   the flamethrower's coat (a bite and a direct 8 s coating); he never rolls: he burns ~31.5 s and dies of it
//          roll   an ordinary fire; he throws himself down and rolls 0.6 s in (use --every 160 for the roll itself)
// SF_FATE  crawl | shamble   what a survivor does after the roll (roll case; default shamble)
// SF_DIST  metres from the camera (default 7)
const CASE = process.env.SF_CASE ?? 'burn';
const FATE = process.env.SF_FATE ?? 'shamble';
const DIST = Number(process.env.SF_DIST ?? 6);
const FOV = Number(process.env.SF_FOV ?? 26);

export default async function burnSurvivors(page, h) {
  // A run, and a squad in it.
  for (let i = 0; i < 400; i++) {
    const ready = await page.evaluate(() => {
      const g = window.__op2?.game;
      if (g?.state === 'paused') g.setState('playing');
      return g?.state === 'playing' && window.__op2.ctx.enemies.alive.length > 0 && !!window.__op2.ctx.enemies.outpost;
    });
    if (ready) break;
    await h.sleep(500);
  }
  await h.sleep(1500);
  await page.evaluate(fov => { window.__sfFov = fov; }, FOV);
  const out = await page.evaluate(async ([CASE, FATE, DIST]) => {
    const { ctx } = window.__op2;
    const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
    const r = ctx.render;
    r.dynamicResolution.enabled = false;
    const css = document.createElement('style');
    css.textContent = '.hud, #hud, .crosshair, .lab-hint, [class^="lab"], [class*=" lab"] { display: none !important; }';
    document.head.appendChild(css);
    const label = document.createElement('div');
    label.style.cssText = 'position:fixed;left:16px;top:12px;z-index:99999;font:600 22px/1.3 monospace;color:#fff;background:rgba(0,0,0,.6);padding:6px 10px;white-space:pre';
    document.body.appendChild(label);
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    const V = p.position.constructor;
    // The nearest soldier on his feet.
    let e = null, best = Infinity;
    for (const x of ctx.enemies.alive) {
      const s = soldierOf(x);
      if (!s || x.downed || x.burning > 0) continue;
      const d = x.position.distanceTo(p.position);
      if (d < best) { best = d; e = x; }
    }
    if (!e) return { error: 'no soldier' };
    // Hold everyone else back: this is one man's fire.
    for (const x of ctx.enemies.alive) if (x !== e) { x.attacks = []; }
    e.attacks = [];
    const ws = ctx.enemies.outpost.wounds;
    if (CASE === 'roll') {
      const orig = ws.burnSurvived.bind(ws);
      ws.burnSurvived = (en, until) => {
        const rnd = Math.random;
        Math.random = () => (FATE === 'crawl' ? 0 : 0.99);
        try { orig(en, until); } finally { Math.random = rnd; }
      };
    }
    const B = { hips: 0, chest: 2, head: 4 };
    const chest = () => e.char.bones[B.chest].getWorldPosition(new V());
    // The camera: DIST metres off him along a fixed line, eye at a man's height, looking at his chest.
    // Bring him into the open in front of the player (the courtyard the run starts in), facing him, and the camera
    // stays where the player stands, turning to keep him in the middle; it walks up only if he gets more than 12 m away.
    const fwd = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const spot = p.position.clone().addScaledVector(fwd, DIST);
    if (ctx.world.nav.nearest(spot, 4, spot)) {
      e.position.copy(spot);
      e.char.root.position.copy(spot);
      e.velocity.set(0, 0, 0);
      e.yaw = Math.atan2(p.position.x - spot.x, p.position.z - spot.z);
    }
    const cam = p.position.clone();
    // A long lens (SF_FOV degrees, default 26) so he fills the frame at this distance.
    const lens = ctx.camera;
    lens.setZoom?.(Number(window.__sfFov ?? 26));
    lens.setZoom = () => {};
    const follow = () => {
      const c = e.alive ? chest() : (e.char.bones[B.hips].getWorldPosition(new V()));
      const flat = Math.hypot(c.x - cam.x, c.z - cam.z);
      if (flat > 12) {
        const k = (flat - 10) / flat;
        cam.x += (c.x - cam.x) * k * 0.05;
        cam.z += (c.z - cam.z) * k * 0.05;
        const g = ctx.world.nav.groundHeight(cam.x, cam.y + 2, cam.z);
        if (!Number.isNaN(g)) cam.y = g;
      }
      const dx = c.x - cam.x, dz = c.z - cam.z;
      p.teleport(cam, Math.atan2(-dx, -dz));
      p.pitch = Math.atan2(c.y - 0.3 - (cam.y + 1.6), Math.hypot(dx, dz));
    };
    follow();
    const t0 = ctx.time.elapsed;
    if (CASE === 'burn') {
      const f = new V().subVectors(e.position, p.position).setY(0).normalize();
      ctx.enemies.applyDamage(e, { amount: 9, type: 'fire', point: chest(), dir: f, force: 1, source: 'kiln', bone: B.chest, region: 'chest' });
      ctx.enemies.afflict(e, 'burn', 8, 'direct');
      e.burnRollAt = Infinity;
    } else {
      ctx.enemies.afflict(e, 'burn', 2.5);
      // He will roll, 0.6 s in (set before the fire rules throw their own dice, which they do only while it is 0).
      e.burnRollAt = ctx.enemies.w.now + 0.6;
    }
    const state = { deadAt: null, rolledAt: null, maxHealth: e.maxHealth, events: [] };
    window.__sf = { e, state };
    const tick = () => {
      const t = ctx.time.elapsed - t0;
      if (e.burnSurvivor && state.rolledAt === null) state.rolledAt = t;
      if (!e.alive && state.deadAt === null) state.deadAt = t;
      follow();
      const s = soldierOf(e);
      const what = !e.alive ? `dead (${state.deadAt.toFixed(1)} s)` : e.burning > 0 ? (e.burnRolling > 0 ? 'rolling' : 'on fire') : e.burnSurvivor ? (s?.injuries.floored ? 'survivor: crawling' : 'survivor: shambling') : 'out';
      const posture = e.char.anim.posture?.name ?? '';
      label.textContent = `t ${t.toFixed(1)} s   ${what}\nhp ${Math.max(0, (100 * e.health) / e.maxHealth).toFixed(0)}%   ${posture}${e.burnSurvivor ? '   (burn survivor)' : ''}`;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return { uid: e.uid, id: e.def.id, start: t0 };
  }, [CASE, FATE, DIST]);
  console.error('[burn-survivors]', JSON.stringify(out));
  return out;
}
