// Trigger for a tools/sheet.mjs contact sheet of the autocannon's long recoil. AC_VIEW=side puts a camera off the left flank
// with the arms hidden (AC_ARMS=1 shows them, to check the hands stay on the grips), so the barrel's run into the jacket reads; the default is the first-person view. AC_MODS=a,b fits mods.
//   AC_VIEW=side node tools/sheet.mjs --port 5283 --url "/?sandbox=viewmodels&engine=1&weapon=autocannon&mag=3" \
//     --script tools/scripts/autocannon-v2-recoil.mjs --frames 24 --every 16 --w 1440 --h 900 --out tools/out/<you>/recoil-side.png
export default async function recoil(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const mods = (process.env.AC_MODS ?? '').split(',').filter(Boolean);
  await page.evaluate(([side, list, arms]) => {
    const view = window.__vm;
    view.fakeWeapons.fitted = new Set(list);
    view.ammo.mag = 3;
    view.ammo.magSize = 3;
    if (!side) return;
    const cam = view.ctx.render.viewCamera;
    const update = view.rig.update.bind(view.rig);
    view.rig.update = (...args) => {
      update(...args);
      if (!arms) view.rig.armR.mesh.visible = view.rig.armL.mesh.visible = false;
      // The camera stays where the gun rests, so the gun's own kick shows too.
      cam.position.set(-1.3, -0.16, -1.02);
      cam.lookAt(0.25, -0.22, -1.02);
      cam.updateMatrixWorld();
    };
  }, [process.env.AC_VIEW === 'side', mods, process.env.AC_ARMS === '1']);
  await helpers.sleep(600);
  await page.evaluate(() => window.__vm.rig.fire(1));
}
