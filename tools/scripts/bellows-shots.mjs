// The Bellows (weapon id `autoclave`) in the viewmodel sandbox: at the hip, the frames of a shockwave's recoil, carrying (the
// horn drawn back, its warm lines lit), close cameras on the horn with the arms hidden, and the shop's studio.
//   OP2_NO_HMR=1 npx vite --port <yours> --strictPort
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=autoclave" --script tools/scripts/bellows-shots.mjs --out tools/out/bellows/vm.png
export default async function bellowsShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  await page.evaluate(() => { const v = window.__vm; v.ammo.mag = 0; v.ammo.magSize = 0; v.rig.equip('autoclave', 0.01); });
  await step(0.8);
  await shot('hip');

  // A shockwave: the horn thrown forward on the boot, the cone out, the lines lit, then home.
  await page.evaluate(() => window.__vm.rig.fire(1.5));
  for (const [name, t] of [['fire-016', 0.016], ['fire-060', 0.044], ['fire-150', 0.09], ['fire-350', 0.2]]) {
    await step(t);
    await shot(name);
  }
  await step(1);

  // Carrying: the weapon sets the rig's charge to 1 while it holds something.
  await page.evaluate(() => window.__vm.rig.setCharge(1));
  await step(0.4);
  await shot('carry');

  const close = async (name, eye, target) => {
    await page.evaluate(([e, t]) => {
      const view = window.__vm;
      const root = view.rig.allDefs.autoclave.model.root;
      root.updateMatrixWorld(true);
      const at = root.localToWorld(root.position.clone().set(...t));
      const from = root.localToWorld(root.position.clone().set(...e));
      const cam = view.ctx.render.viewCamera;
      if (!view.__update) view.__update = view.rig.update.bind(view.rig);
      view.rig.update = (...args) => {
        view.__update(...args);
        view.rig.armR.mesh.visible = view.rig.armL.mesh.visible = false;
        cam.position.copy(from); cam.lookAt(at); cam.updateMatrixWorld();
      };
    }, [eye, target]);
    await step(0.02);
    await shot(name);
  };
  // The horn from the front quarter and from the side, carrying (lines lit) and at rest.
  await close('close-front-carry', [-0.26, 0.2, -0.82], [0, 0.056, -0.5]);
  await close('close-side-carry', [-0.42, 0.12, -0.42], [0, 0.056, -0.42]);
  await page.evaluate(() => window.__vm.rig.setCharge(0));
  await step(0.5);
  await close('close-front-rest', [-0.26, 0.2, -0.82], [0, 0.056, -0.5]);
  await close('close-body', [-0.4, 0.2, 0.02], [0, 0.06, -0.12]);

  // The shop's studio: the same model, turning. Two angles.
  const studio = async (name, yaw, pitch = 0) => {
    await page.evaluate(async ([y, x]) => {
      const view = window.__vm;
      if (view.__update) { view.rig.update = view.__update; view.__update = null; }
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('autoclave', new Set());
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      // Closer than the shop's panel frames it, so the still shows the detail.
      stage.camera.zoom = 2.1;
      stage.camera.updateProjectionMatrix();
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [yaw, pitch]);
    await shot(name);
  };
  await studio('studio-side', -Math.PI / 2);
  await studio('studio-34', -Math.PI / 2 + 0.75, 0.22);
  await studio('studio-front', -Math.PI / 2 - 0.9, 0.18);
  return { ok: true };
}
