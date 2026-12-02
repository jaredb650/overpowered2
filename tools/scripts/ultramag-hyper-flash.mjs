// One Hyper Mag shot at a man, from the player's eye: a trigger for tools/sheet.mjs. A Trooper stands 7 m off in the lit Office with
// six times his health, the Ultramag wears the Hyper Mag Rebarrel (and what HYPER_FIT adds), and the trigger goes down as the
// script returns, so frame 1 is the moment before the shot and frame 2 the flash. How much of the target the flash hides, and
// for how long, is read off the sheet.
//
//   HYPER_FIT=comp node tools/sheet.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" \
//     --until "window.__op2?.game?.state==='playing'" --script tools/scripts/ultramag-hyper-flash.mjs \
//     --w 1440 --h 900 --frames 12 --every 16 --cols 6 --tile 480 --keep --out tools/out/<you>/flash-comp.png
//
// HYPER_FIT: hyper (default), comp, can, or a comma list of mod ids to add to the Hyper Mag. HYPER_AIM=1 aims down the sights.
// HYPER_HUD=1 leaves the HUD on.
const FITS = { hyper: [], comp: ['ultramagComp'], can: ['ultramagCan'] };

export default async function hyperFlash(page, h) {
  const fit = process.env.HYPER_FIT ?? 'hyper';
  const mods = ['ultramagHyper', ...(FITS[fit] ?? fit.split(',').filter(Boolean))];
  const aim = process.env.HYPER_AIM === '1';
  const hud = process.env.HYPER_HUD === '1';
  await page.evaluate(({ mods, hud }) => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.eye.constructor;
    ctx.render.dynamicResolution.enabled = false;
    ctx.waves.update = () => {};
    ctx.waves.start = () => {};
    P.modifiers.invulnerable = true;
    ctx.enemies.killAll('test');
    if (!hud) {
      const css = document.createElement('style');
      css.textContent = '.hud { visibility: hidden !important; }';
      document.head.appendChild(css);
    }
    // The open office: a long clear lane under the ceiling lights.
    const home = new V(8, 4.5, 6);
    P.teleport(home, 0);
    const at = new V(8, 4.4, -1);
    const e = ctx.enemies.spawn('trooper', at);
    if (e) {
      e.behaviours = [];
      e.attacks = [];
      e.mode = 'hold';
      e.dummy = true;
      e.yaw = 0;
      e.health = e.maxHealth = e.maxHealth * 6;
    }
    const w = ctx.weapons;
    w.give('ultramag');
    w.switchTo('ultramag');
    for (const id of [...w.fitted]) if (id.startsWith('ultramag')) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    window.__hyper = { e, look() {
      if (!e) return;
      const d = new V().subVectors(e.center, P.eye);
      P.yaw = Math.atan2(-d.x, -d.z);
      P.pitch = Math.atan2(d.y + 0.15, Math.hypot(d.x, d.z));
    } };
  }, { mods, hud });
  await h.sleep(900);
  if (aim) {
    await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
    await h.sleep(60);
    await page.evaluate(() => window.__op2.ctx.input.simulate('aim', false));
  }
  await h.sleep(900);
  const state = await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.__hyper.look();
    ctx.input.simulate('fire', true);
    const e = window.__hyper.e;
    return { fitted: [...ctx.weapons.fitted].filter(id => id.startsWith('ultramag')), aim: ctx.weapons.aim, enemy: !!e?.alive, mag: ctx.weapons.ammo().mag };
  });
  return state;
}
