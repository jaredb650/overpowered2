// The Mattock in the viewmodel sandbox: first person at the hip and aimed, close cameras with the arms hidden, and the shop's
// studio turntable, for the plain gun and each set of mods (docs/proposals/mattock.md).
//   OP2_NO_HMR=1 npx vite --port 5281 --strictPort
//   node tools/shot.mjs --port 5281 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 600 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=mattock" --script tools/scripts/mattock-vm.mjs --out tools/out/mattock/vm.png
// MV_ONLY=base,mods,studio picks sets. MV_SETS="name:modA+modB,..." overrides the mod sets.
const SETS = (process.env.MV_SETS ?? [
  'slug:mattockSlug', 'rubber:mattockRubber', 'dragon:mattockDragon', 'flechette:mattockFlechette', 'flash:mattockFlash',
  'sawn:mattockSawn', 'long:mattockLong', 'tube:mattockTube', 'brake:mattockBrake', 'grease:mattockGrease',
  'walnut:mattockWalnut', 'ribbed:mattockRibbed', 'slick:mattockSlick', 'dot:mattockDot', 'light:mattockLight+mattockLam',
  'long-brake:mattockLong+mattockBrake', 'sawn-brake:mattockSawn+mattockBrake+mattockLight+mattockLam',
  'duck:mattockDuckbill', 'long-duck:mattockLong+mattockDuckbill', 'sawn-duck:mattockSawn+mattockDuckbill',
].join(',')).split(',').map(s => { const [name, list] = s.split(':'); return [name, list ? list.split('+') : []]; });

export default async function mattockVm(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  const only = (process.env.MV_ONLY ?? 'base,mods,studio').split(',');
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const fit = list => page.evaluate(l => { window.__vm.fakeWeapons.fitted = new Set(l); }, list);
  const cross = on => page.evaluate(v => {
    let el = document.getElementById('cross');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cross';
      el.style.cssText = 'position:fixed;left:50%;top:50%;width:41px;height:41px;margin:-20px 0 0 -20px;pointer-events:none;z-index:99;'
        + 'background:linear-gradient(#0f0,#0f0) center/1px 100% no-repeat,linear-gradient(#0f0,#0f0) center/100% 1px no-repeat;opacity:0.7';
      document.body.append(el);
    }
    el.style.display = v ? 'block' : 'none';
  }, on);
  const equip = async (mag = 4, size = 4) => {
    await page.evaluate(([m, s]) => {
      const v = window.__vm;
      v.ammo.mag = m;
      v.ammo.magSize = s;
      v.rig.equip('mattock', 0.01);
    }, [mag, size]);
    await step(0.6);
  };
  const close = async (name, eye, target, arms = false) => {
    await page.evaluate(([e, t, keepArms]) => {
      const view = window.__vm;
      const root = view.rig.allDefs.mattock.model.root;
      root.updateMatrixWorld(true);
      const at = root.localToWorld(root.position.clone().set(...t));
      const from = root.localToWorld(root.position.clone().set(...e));
      const cam = view.ctx.render.viewCamera;
      if (!view.__update) view.__update = view.rig.update.bind(view.rig);
      view.rig.update = (...args) => { view.__update(...args); if (!keepArms) view.rig.armR.mesh.visible = view.rig.armL.mesh.visible = false; cam.position.copy(from); cam.lookAt(at); cam.updateMatrixWorld(); };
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
  const studio = async (id, mods, name, yaw, pitch = 0) => {
    await page.evaluate(async ([w, list, y, x]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show(w, new Set(list));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [id, mods, yaw, pitch]);
    await shot(name);
  };
  // The studio with its view cropped to `crop` (fractions of the screen: x, y, w, h): a close-up of one part, as the shop draws it.
  const studioClose = async (id, mods, name, yaw, pitch, crop) => {
    await page.evaluate(async ([w, list, y, x, c]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show(w, new Set(list));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, c[0] * innerWidth, c[1] * innerHeight, c[2] * innerWidth, c[3] * innerHeight);
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [id, mods, yaw, pitch, crop]);
    await shot(name);
  };
  const stopStage = () => page.evaluate(() => { if (window.__stage) { window.__stage.active = false; window.__stage = null; } });

  if (only.includes('base')) {
    // MV_FIT=a,b: the base shots with these mods fitted (MV_TAG names them).
    await fit((process.env.MV_FIT ?? '').split(',').filter(Boolean));
    await equip();
    await shot('hip');
    await page.evaluate(() => { window.__vm.rig.setAim(1); });
    await step(0.8);
    await cross(true);
    await shot('ads');
    await cross(false);
    await page.evaluate(() => { window.__vm.rig.setAim(0); });
    await step(0.8);
    await close('close-left', [-0.5, 0.18, 0.0], [0, 0.03, -0.15]);
    await close('close-right', [0.5, 0.18, -0.05], [0, 0.03, -0.15]);
    await close('close-receiver', [0.26, 0.12, 0.05], [0.02, 0.03, -0.08]);
    await close('close-muzzle', [0.18, 0.12, -0.95], [0, 0.03, -0.62]);
    // The muzzle from in front and a little up and to the side: a muzzle device's mouth (the duckbill's slot).
    await close('close-mouth', [0.16, 0.16, -1.02], [0, 0.048, -0.8]);
    await close('close-under', [-0.15, -0.3, -0.12], [0, -0.02, -0.1]);
    await close('hands-left', [-0.45, -0.05, -0.2], [0, -0.02, -0.25], true);
    await close('hands-right', [0.4, -0.06, 0.2], [0.02, -0.06, 0.06], true);
    await close('hands-under', [-0.12, -0.35, -0.3], [0, -0.02, -0.3], true);
    await close('stock-left', [-0.55, -0.05, 0.2], [0, -0.1, 0.18]);
    await free();
  }
  if (only.includes('sight')) {
    await fit([]);
    await equip();
    await close('sightline', [0, 0.0915, 0.3], [0, 0.0915, -0.63]);
    await close('sightline-side', [-0.25, 0.1, -0.3], [0, 0.085, -0.3]);
    await free();
  }
  if (only.includes('mods')) {
    for (const [name, mods] of SETS) {
      await fit(mods);
      await equip();
      await shot(`hip-${name}`);
      await close(`side-${name}`, [-0.6, 0.12, -0.1], [0, 0.02, -0.18]);
      await free();
      if (mods.includes('mattockDot') || mods.includes('mattockSawn')) {
        await page.evaluate(() => { window.__vm.rig.setAim(1); });
        await step(0.8);
        await cross(true);
        await shot(`ads-${name}`);
        await cross(false);
        await page.evaluate(() => { window.__vm.rig.setAim(0); });
        await step(0.8);
      }
    }
    await fit([]);
  }
  if (only.includes('studio')) {
    await studio('mattock', [], 'studio', -Math.PI / 2 + 0.5, 0.3);
    await studio('mattock', [], 'studio-side', -Math.PI / 2, 0);
    for (const [name, mods] of SETS) await studio('mattock', mods, `studio-${name}`, -Math.PI / 2 - 0.25, 0.12);
    await studio('shotgun', [], 'studio-pump-side', -Math.PI / 2, 0);
    // MV_CLOSE=a+b: a cropped close-up of the muzzle end with these mods, turned toward the eye (the duckbill's slot).
    if (process.env.MV_CLOSE) {
      const mods = process.env.MV_CLOSE.split('+');
      await studioClose('mattock', mods, 'studio-close', -Math.PI / 2 - 0.9, 0.35, [0.48, 0.4, 0.32, 0.32]);
      await studioClose('mattock', mods, 'studio-close-side', -Math.PI / 2 - 0.15, 0.08, [0.575, 0.334, 0.26, 0.26]);
    }
    await stopStage();
  }
  return page.evaluate(() => {
    const d = window.__vm.rig.allDefs;
    return { dpr: devicePixelRatio, mattock: d.mattock.model.triangles, draws: d.mattock.model.draws, shotgun: d.shotgun.model.triangles };
  });
}
