// The satchel's charge mods: in the hands, and on the shop's turntable.
//   TMPDIR=/tmp node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 600 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=satchel" --script tools/scripts/satchel-shots.mjs --out tools/out/satchel/x.png
// SATCHEL_ONLY=hip,throw, phone or studio (not both in one run: the turntable stays on the screen), SATCHEL_MODS a list of mods.
const only = (process.env.SATCHEL_ONLY ?? 'hip').split(',');
const MODS = (process.env.SATCHEL_MODS ?? ',satchelDemo,satchelMine,satchelClaymore,satchelShaped,satchelTankMine,satchelIed').split(',');

export default async function satchelShots(page, h) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const step = s => page.evaluate(v => window.__vm.step(v), s);
  const shot = async name => { await h.sleep(80); await h.shot(name); };
  const fit = async (mod, mag = 4) => {
    await page.evaluate(([l, m]) => {
      const v = window.__vm;
      v.fakeWeapons.fitted = new Set(l);
      v.ammo.mag = m; v.ammo.magSize = 4; v.ammo.reserve = 8;
      v.rig.equip('satchel', 0.01);
    }, [mod ? [mod] : [], mag]);
    await step(0.6);
  };
  if (only.includes('phone')) {
    // The IED: pressed down, then its phone shut, open, the aerial being drawn, and the call.
    await fit('satchelIed');
    const at = async (plant, phone, name) => { await page.evaluate(([a, b]) => { window.__vm.fakeWeapons.iedPlant = a; window.__vm.fakeWeapons.iedPhone = b; }, [plant, phone]); await step(0.2); await shot(`phone-${name}`); };
    for (const [plant, phone, name] of [[0, 0, '0-carry'], [0.3, 0, '1-plant'], [0.7, 0, '2-plant'], [0, 0.45, '3-open'], [0, 1, '4-open'], [0, 1.25, '5-reach'], [0, 1.5, '6-pull'], [0, 1.72, '7-pulled'], [0, 2, '8-ready'], [0, 2.6, '9-ring']]) await at(plant, phone, name);
    return;
  }
  for (const mod of MODS) {
    const name = mod || 'plain';
    if (only.includes('hip')) { await fit(mod); await shot(`hip-${name}`); }
    if (only.includes('throw')) {
      await fit(mod);
      await page.evaluate(() => window.__vm.rig.fire(1, false));
      let t = 0;
      for (const at of [0.06, 0.12, 0.18, 0.23, 0.5, 0.6, 0.7]) { await step(at - t); t = at; await shot(`throw-${name}-${Math.round(at * 100)}`); }
    }
    if (only.includes('studio')) for (const [view, yaw, pitch] of [['a', Math.PI / 2 - 0.6, 0.35], ['b', Math.PI / 2 + 2.4, 0.3]]) {
      await page.evaluate(async ([list, y, x]) => {
        const v = window.__vm;
        if (!window.__stage) {
          const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
          window.__stage = new GunStage({ ...v.ctx, viewmodel: v.rig });
          window.__stage.active = true;
        }
        const stage = window.__stage;
        stage.show('satchel', new Set(list));
        for (let i = 0; i < 120; i++) stage.update(0.05);
        stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
        stage.turntable.rotation.set(x, y, 0);
        v.ctx.render.render();
      }, [mod ? [mod] : [], yaw, pitch]);
      await shot(`studio-${name}-${view}`);
    }
  }
}
