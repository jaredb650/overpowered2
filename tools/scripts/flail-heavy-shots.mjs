// The Flail with its Heavy barrel (flailHeavy): the first-person viewmodel at the hip, with and without the barrel, and the
// shop's studio turntable from three sides. Built on flail-shots.mjs; the sandbox's stepped clock makes it repeatable.
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=flail" --script tools/scripts/flail-heavy-shots.mjs --out tools/out/<you>/x.png
export default async function flailHeavyShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const hip = async (mods, name) => {
    await page.evaluate(l => {
      const v = window.__vm;
      v.fakeWeapons.fitted = new Set(l);
      v.ammo.mag = v.ammo.magSize = 100;
      v.rig.equip('flail', 0.01);
    }, mods);
    await step(0.8);
    await shot(name);
  };
  await hip([], 'hip-plain');
  await hip(['flailHeavy'], 'hip-heavy');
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
  await studio([], 'studio-plain-side', Math.PI / 2, 0, 1.5);
  await studio(['flailHeavy'], 'studio-heavy-side', Math.PI / 2, 0, 1.5);
  await studio(['flailHeavy'], 'studio-heavy-34', Math.PI / 2 - 0.6, 0.15, 1.5);
  await studio(['flailHeavy'], 'studio-heavy-muzzle', Math.PI / 2 - 1.1, 0.1, 2.1);
}
