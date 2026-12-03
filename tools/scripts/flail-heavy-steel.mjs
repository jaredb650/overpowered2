// The Flail's Heavy barrel (flailHeavy) on the shop's studio turntable: the side, and close on the shroud's windows to see the
// barrel tube through them. The sandbox's stepped clock makes it repeatable. HEAVY_OX/HEAVY_OY/HEAVY_ZOOM move the close-up.
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=flail" --script tools/scripts/flail-heavy-steel.mjs --out tools/out/<you>/x.png
export default async function flailHeavySteel(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const studio = async (name, yaw, pitch, zoom, ox, oy) => {
    await page.evaluate(async ([y, x, z, dx, dy]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('flail', new Set(['flailHeavy']));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, dx, dy, innerWidth, innerHeight);
      stage.camera.zoom = z;
      stage.camera.updateProjectionMatrix();
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [yaw, pitch, zoom, ox, oy]);
    await shot(name);
  };
  await studio('side', Math.PI / 2, 0, 1.5, 0, 0);
  const z = Number(process.env.HEAVY_ZOOM ?? 4);
  await studio('close', Math.PI / 2 - 0.25, 0.08, z, Number(process.env.HEAVY_OX ?? -480), Number(process.env.HEAVY_OY ?? -100));
}
