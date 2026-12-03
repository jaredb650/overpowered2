// The Flail's box: the 100's pouch against the shop's 200 (flailBox), at the hip in the sandbox and on the shop's studio turntable
// from the side, the front (to see its width) and from below. The sandbox's stepped clock makes it repeatable.
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=flail" --script tools/scripts/flail-box-shots.mjs --out tools/out/<you>/x.png
export default async function flailBoxShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const hip = async (mods, name, reload) => {
    await page.evaluate(([l, r]) => {
      const v = window.__vm;
      v.fakeWeapons.fitted = new Set(l);
      v.ammo.mag = v.ammo.magSize = 100;
      v.rig.equip('flail', 0.01);
    }, [mods, reload ?? 0]);
    await step(0.8);
    if (reload) {
      await page.evaluate(() => window.__vm.rig.reload(5));
      await step(reload * 5);
    }
    await shot(name);
  };
  await hip([], 'hip-std');
  await hip(['flailBox'], 'hip-box');
  if (process.env.FLAIL_RELOAD) {
    for (const p of [0.15, 0.42]) {
      await hip([], `reload-std-${p}`, p);
      await hip(['flailBox'], `reload-box-${p}`, p);
    }
  }
  const studio = async (mods, name, yaw, pitch, zoom) => {
    await page.evaluate(async ([list, y, x, z]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('flail', new Set(list));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.camera.zoom = z;
      stage.camera.updateProjectionMatrix();
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [mods, yaw, pitch, zoom]);
    await shot(name);
  };
  for (const [mods, tag] of [[[], 'std'], [['flailBox'], 'box']]) {
    await studio(mods, `studio-${tag}-side`, Math.PI / 2, 0, 1.5);
    await studio(mods, `studio-${tag}-front`, 0, 0.1, 2.2);
    await studio(mods, `studio-${tag}-34`, Math.PI / 2 - 0.7, -0.35, 1.8);
  }
}
