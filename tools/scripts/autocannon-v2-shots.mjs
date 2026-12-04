// The autocannon's look (2026-12-03 rework): hip, a shot's slam, the scope coming up, the reload, close cameras with the arms
// hidden, the long barrel and flak mods, and the shop's studio. AC_ONLY=hip,scope,reload,close,mods,studio picks sets.
//   OP2_NO_HMR=1 npx vite --port 5283 --strictPort
//   node tools/shot.mjs --port 5283 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=autocannon" --script tools/scripts/autocannon-v2-shots.mjs --out tools/out/<you>/x.png
export default async function autocannonShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  const only = (process.env.AC_ONLY ?? 'hip,scope,reload,close,mods,studio').split(',');
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const fit = list => page.evaluate(l => { window.__vm.fakeWeapons.fitted = new Set(l); }, list);
  const equip = async (mag = 3) => {
    await page.evaluate(m => {
      const v = window.__vm;
      v.ammo.mag = m;
      v.ammo.magSize = 3;
      v.rig.equip('autocannon', 0.01);
    }, mag);
    await step(0.6);
  };
  /** A close camera in the model's frame, arms hidden, until `free`. */
  const close = async (name, eye, target, arms = false) => {
    await page.evaluate(([e, t, showArms]) => {
      const view = window.__vm;
      const root = view.rig.allDefs.autocannon.model.root;
      root.updateMatrixWorld(true);
      const at = root.localToWorld(root.position.clone().set(...t));
      const from = root.localToWorld(root.position.clone().set(...e));
      const cam = view.ctx.render.viewCamera;
      if (!view.__update) view.__update = view.rig.update.bind(view.rig);
      view.rig.update = (...args) => {
        view.__update(...args);
        view.rig.armR.mesh.visible = view.rig.armL.mesh.visible = showArms;
        cam.position.copy(from); cam.lookAt(at); cam.updateMatrixWorld();
      };
    }, [eye, target, arms]);
    await step(0.02);
    await shot(name);
  };
  const free = () => page.evaluate(() => {
    const view = window.__vm;
    if (view.__update) { view.rig.update = view.__update; view.__update = null; }
    const cam = view.ctx.render.viewCamera;
    cam.position.set(0, 0, 0);
    cam.rotation.set(0, 0, 0);
    cam.updateMatrixWorld();
  });
  const studio = async (mods, name, yaw, pitch = 0) => {
    await page.evaluate(async ([list, y, x]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('autocannon', new Set(list));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [mods, yaw, pitch]);
    await shot(name);
  };
  const stopStage = () => page.evaluate(() => { if (window.__stage) { window.__stage.active = false; window.__stage = null; } });

  await fit([]);
  await equip();
  if (only.includes('hip')) {
    await shot('hip');
    await page.evaluate(() => window.__vm.rig.fire(1));
    await step(0.025);
    await shot('hip-fire-025');
    await step(0.075);
    await shot('hip-fire-100');
    await step(1.0);
  }
  if (only.includes('scope')) {
    // The scope coming up: its weight eases at 18 a second, so these are part way.
    await page.evaluate(() => window.__vm.rig.setScoped(true));
    for (const t of [0.04, 0.08, 0.12]) {
      await step(0.04);
      await shot(`scope-${String(Math.round(t * 1000)).padStart(3, '0')}`);
    }
    await page.evaluate(() => window.__vm.rig.setScoped(false));
    await step(0.6);
  }
  if (only.includes('reload')) {
    await page.evaluate(() => { const v = window.__vm; v.ammo.mag = 0; v.rig.reload(1.0); });
    let previous = 0;
    for (const t of [0.08, 0.2, 0.3, 0.45, 0.6, 0.76, 0.9]) {
      await step(t - previous);
      previous = t;
      await shot(`reload-${String(Math.round(t * 100)).padStart(2, '0')}`);
    }
    await page.evaluate(() => { window.__vm.ammo.mag = 3; });
    await step(0.6);
  }
  if (only.includes('close')) {
    await close('close-left', [-1.5, 0.16, -0.42], [0, 0.07, -0.42]);
    await close('close-right', [1.5, 0.16, -0.42], [0, 0.07, -0.42]);
    await close('close-left-rear', [-0.75, 0.3, 0.55], [0, 0.08, -0.1]);
    await close('close-jacket', [-0.5, 0.26, -0.2], [0, 0.08, -0.5]);
    await close('close-brake', [-0.45, 0.24, -1.6], [0, 0.09, -1.24]);
    await close('close-top', [0.02, 1.5, -0.38], [0, 0.07, -0.42]);
    await close('close-eye', [-0.05, 0.3, 0.55], [-0.1, 0.15, 0.0]);
    await close('close-hands', [-0.62, -0.02, -0.02], [0, -0.04, -0.12], true);
    await close('close-hands-right', [0.6, 0.0, 0.02], [0, -0.04, -0.1], true);
    await free();
  }
  if (only.includes('mods')) {
    await fit(['autocannonBarrel', 'autocannonFlak']);
    await step(0.3);
    await shot('long-hip');
    await page.evaluate(() => window.__vm.rig.fire(1));
    await step(0.025);
    await shot('long-hip-fire-025');
    await step(1.0);
    await close('long-close-left', [-1.75, 0.18, -0.55], [0, 0.07, -0.55]);
    await close('long-close-brake', [-0.5, 0.26, -1.9], [0, 0.09, -1.5]);
    await free();
    await fit([]);
    await step(0.3);
  }
  if (only.includes('studio')) {
    await studio([], 'studio-left', -Math.PI / 2, 0.12);
    await studio([], 'studio-three-quarter', -2.2, 0.2);
    await studio([], 'studio-right', Math.PI / 2, 0.12);
    await studio([], 'studio-front', -2.75, 0.22);
    await studio(['autocannonBarrel', 'autocannonFlak'], 'studio-long-left', -Math.PI / 2, 0.12);
    await stopStage();
  }
  return page.evaluate(() => {
    const d = window.__vm.rig.allDefs;
    const mz = [];
    window.__vm.rig.muzzle && mz.push(...window.__vm.muzzleCheck());
    return { dpr: devicePixelRatio, triangles: d.autocannon.model.triangles, draws: d.autocannon.model.draws, muzzle: mz };
  });
}
