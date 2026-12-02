// The Ultramag's Hyper Mag Rebarrel in the viewmodel sandbox: first person at the hip and aimed, close cameras round the upper
// and the muzzle, and the shop studio, for the Hyper Mag alone and with each muzzle, sight and rail mod it may wear.
//   node tools/shot.mjs --port 5281 --dpr 2 --w 1440 --h 900 --wait 4000 \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=ultramag" --script tools/scripts/ultramag-hyper-shots.mjs --out tools/out/twintail/h.png
// UHYPER_ONLY=fp,close,studio picks the sets; UHYPER_SETS=hyper,dot,comp,can,kit,cankit,akimbo,shield picks the fits; UHYPER_CAMS=behind,left picks the close cameras.
const FITS = {
  hyper: ['ultramagHyper'],
  dot: ['ultramagHyper', 'ultramagDot'],
  comp: ['ultramagHyper', 'ultramagComp'],
  can: ['ultramagHyper', 'ultramagCan'],
  kit: ['ultramagHyper', 'ultramagComp', 'ultramagDot', 'ultramagLam', 'ultramagLight', 'ultramagMag', 'ultramagMagwell', 'ultramagTrigger'],
  cankit: ['ultramagHyper', 'ultramagCan', 'ultramagDot', 'ultramagLam', 'ultramagLight'],
  akimbo: ['ultramagHyper', 'ultramagAkimbo', 'ultramagDot'],
  shield: ['ultramagHyper', 'ultramagShield'],
};
// Cameras in the gun's frame (eye, target, both model-space metres).
const CAMS = {
  'right': [[0.42, 0.06, -0.2], [0, 0.02, -0.19]],
  'left': [[-0.42, 0.06, -0.2], [0, 0.02, -0.19]],
  'front-right': [[0.2, 0.13, -0.62], [0, 0.03, -0.36]],
  'front': [[0.05, 0.07, -0.72], [0, 0.03, -0.38]],
  'top': [[0.04, 0.34, -0.2], [0, 0.04, -0.22]],
  'rear-right': [[0.2, 0.15, 0.2], [0, 0.03, -0.12]],
  // The tail, as the player sees most of it: from behind and above, each side, and square on.
  'behind': [[0.03, 0.12, 0.3], [0, 0.045, 0]],
  'tail-right': [[0.13, 0.13, 0.22], [0, 0.05, 0.04]],
  'tail-left': [[-0.13, 0.13, 0.22], [0, 0.05, 0.04]],
  'back': [[0, 0.055, 0.34], [0, 0.05, 0]],
  'muzzle-left': [[-0.2, 0.09, -0.52], [0, 0.03, -0.38]],
};

export default async function hyperShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  const only = (process.env.UHYPER_ONLY ?? 'fp,close,studio').split(',');
  const sets = (process.env.UHYPER_SETS ?? 'hyper,dot,comp,can,kit,cankit').split(',');
  const fit = ids => page.evaluate(list => {
    const w = window.__vm.fakeWeapons;
    w.fitted = new Set(list);
    w.fittedVersion = (w.fittedVersion ?? 0) + 1;
  }, ids);
  await page.evaluate(() => {
    const view = window.__vm;
    view.ctx.render.renderer.setPixelRatio(2);
    view.ammo.magSize = 7;
    view.ammo.mag = 7;
  });
  const equip = async () => {
    await page.evaluate(() => window.__vm.rig.equip('ultramag', 0.01));
    await step(0.6);
  };
  const out = {};
  if (only.includes('fp')) {
    for (const label of sets) {
      await fit(FITS[label]);
      await equip();
      await shot(`fp-hip-${label}`);
      await page.evaluate(() => { window.__vm.rig.setAim(1); window.__vm.step(0.8); });
      await shot(`fp-ads-${label}`);
      await page.evaluate(() => { window.__vm.rig.setAim(0); window.__vm.step(0.8); });
    }
  }
  if (only.includes('close')) {
    for (const label of sets) {
      await fit(FITS[label]);
      await equip();
      const cams = process.env.UHYPER_CAMS ? process.env.UHYPER_CAMS.split(',') : Object.keys(CAMS);
      for (const [name, [eye, target]] of Object.entries(CAMS)) {
        if (!cams.includes(name)) continue;
        await page.evaluate(([e, t]) => {
          const view = window.__vm;
          const root = view.rig.allDefs.ultramag.model.root;
          root.updateMatrixWorld(true);
          const cam = view.ctx.render.viewCamera;
          window.__camSaved ??= { p: cam.position.clone(), q: cam.quaternion.clone(), update: view.rig.update.bind(view.rig) };
          const eyeW = root.localToWorld(root.position.clone().set(...e));
          const targetW = root.localToWorld(root.position.clone().set(...t));
          view.rig.update = () => { window.__camSaved.update(); cam.position.copy(eyeW); cam.lookAt(targetW); cam.updateMatrixWorld(); };
        }, [eye, target]);
        await step(0.05);
        await shot(`close-${label}-${name}`);
      }
      // The slide locked back on an empty magazine, from three sides: the block stays, the slide runs, the barrel's hood shows.
      await page.evaluate(() => { window.__vm.ammo.mag = 0; });
      for (const name of ['left', 'tail-right', 'top']) {
        const [eye, target] = CAMS[name];
        await page.evaluate(([e, t]) => {
          const view = window.__vm;
          const root = view.rig.allDefs.ultramag.model.root;
          root.updateMatrixWorld(true);
          const cam = view.ctx.render.viewCamera;
          const eyeW = root.localToWorld(root.position.clone().set(...e));
          const targetW = root.localToWorld(root.position.clone().set(...t));
          view.rig.update = () => { window.__camSaved.update(); cam.position.copy(eyeW); cam.lookAt(targetW); cam.updateMatrixWorld(); };
        }, [eye, target]);
        await step(0.3);
        await shot(`close-${label}-open-${name}`);
      }
      await page.evaluate(() => { window.__vm.ammo.mag = 7; });
      await step(0.6);
      await page.evaluate(() => {
        const view = window.__vm;
        const s = window.__camSaved;
        if (!s) return;
        view.rig.update = s.update;
        const cam = view.ctx.render.viewCamera;
        cam.position.copy(s.p);
        cam.quaternion.copy(s.q);
        cam.updateMatrixWorld();
        delete window.__camSaved;
      });
    }
  }
  if (only.includes('studio')) {
    await page.evaluate(async () => {
      const view = window.__vm;
      const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
      const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
      stage.active = true;
      stage.update(0);
      const c = stage.camera;
      c.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      window.__stage = stage;
    });
    // The turntable at a yaw and a tilt, the camera zoomed in so the gun fills the picture (the shop frames it small, beside its panel).
    const turn = (y, x = 0.12, zoom = 2.2, aim = [0, -0.02, -0.14]) => page.evaluate(([yaw, p, z, at]) => {
      const stage = window.__stage;
      stage.turntable.rotation.set(p, yaw, 0);
      stage.turntable.updateMatrixWorld(true);
      // Look at a point of the gun (model metres: the holder centres the gun with every mod part on it, the long suppressor
      // too, so the turntable's middle is well ahead of the gun) so a close view stays on the upper.
      const gun = stage.turntable.children[0].children[0];
      const c = stage.camera;
      c.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      c.lookAt(gun.localToWorld(gun.position.clone().set(at[0], at[1], at[2])));
      c.zoom = z;
      c.updateProjectionMatrix();
      window.__vm.ctx.render.render();
    }, [y, x, zoom, aim]);
    for (const label of sets) {
      await page.evaluate(list => window.__stage.show('ultramag', new Set(list)), FITS[label]);
      await turn(Math.PI / 2);
      await shot(`studio-${label}-left`);
      await turn(-Math.PI / 2);
      await shot(`studio-${label}-right`);
      // From behind and above, the way the player holds it, and a quarter turn round each side of the tail and the nose.
      await turn(0.02, 0.5, 3.2, [0, 0.03, -0.08]);
      await shot(`studio-${label}-behind`);
      await turn(-0.62, 0.42, 3, [0, 0.02, -0.12]);
      await shot(`studio-${label}-three-quarter`);
      await turn(0.62, 0.42, 3, [0, 0.02, -0.12]);
      await shot(`studio-${label}-three-quarter-left`);
      await turn(Math.PI / 2 - 0.9, 0.3);
      await shot(`studio-${label}-front-quarter`);
    }
  }
  out.cost = await page.evaluate(() => {
    const model = window.__vm.rig.allDefs.ultramag.model;
    return { triangles: model.triangles, draws: model.draws };
  });
  return out;
}
