// The Flail held down on the Test Range, for a motion contact sheet of its kick, shake and recoil (owner, 2026-12-03: "a
// bullet emitter with no recoil"). The trigger is pressed when this returns, so the sheet's frames are the burst.
//
//   node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/flail-feel.mjs --frames 24 --every 50 \
//     --dpr 2 --w 1440 --h 900 --out tools/out/<you>/flail-burst.png
//
// FLAIL_MODS=flailBolt,flailHeavy fits those mods first. FLAIL_CREW=0 leaves the range empty (three Troopers 16 to 22 m out
// otherwise). The numbers behind the sheet: tools/scripts/flail-feel-probe.mjs.

/** Waits for the range, fits the gun and its mods, stands the Troopers, and points down the range. */
export async function setup(page, h) {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  const mods = (process.env.FLAIL_MODS ?? '').split(',').filter(Boolean);
  const crew = process.env.FLAIL_CREW !== '0';
  await page.evaluate(({ mods, crew }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    Object.assign(lab.settings, { spawn: 'trooper', ai: 'off', arsenal: false, overlay: false });
    lab.changed();
    ctx.player.modifiers.invulnerable = true;
    const p = ctx.player;
    const fwd = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    const side = { x: Math.cos(p.yaw), z: -Math.sin(p.yaw) };
    if (crew) {
      for (const [s, d] of [[-1.2, 18], [0.4, 22], [2, 16]]) {
        const v = p.position.clone();
        v.x += fwd.x * d + side.x * s;
        v.z += fwd.z * d + side.z * s;
        v.y = 0;
        lab.spawner.place('trooper', v, 'off');
      }
    }
    ctx.weapons.give('flail');
    for (const m of mods) {
      ctx.weapons.grantMod(m);
      ctx.weapons.fitMod(m, true);
    }
    ctx.weapons.switchTo('flail');
    p.pitch = -0.02;
  }, { mods, crew });
  await h.sleep(1200);
  await page.evaluate(() => window.__op2.ctx.weapons.refillMagazines());
  await h.sleep(100);
}

export default async function flailFeel(page, h) {
  await setup(page, h);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  return { mods: process.env.FLAIL_MODS ?? '' };
}
