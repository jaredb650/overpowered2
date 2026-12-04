// Trigger for a tools/sheet.mjs contact sheet of the AUGER's shot: the barrel 6 cm back into its collar and home, the bolt's
// run, the shove into the shoulder. First person by default; AUGER_VIEW=side puts a camera off the right flank with the arms
// hidden (AUGER_ARMS=1 keeps them), =left off the left flank, so the barrel's and the bolt's travel read. AUGER_MODS=a,b fits
// mods; AUGER_BRACE=1 puts the bipod down.
//   node tools/sheet.mjs --port 5341 --url "/?sandbox=viewmodels&engine=1&weapon=auger" --script tools/scripts/auger-recoil.mjs \
//     --frames 36 --every 16 --w 1440 --h 900 --out tools/out/auger-model/pass1/recoil.png
export default async function augerRecoil(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const mods = (process.env.AUGER_MODS ?? '').split(',').filter(Boolean);
  await page.evaluate(([view, list, arms, brace]) => {
    const v = window.__vm;
    v.fakeWeapons.fitted = new Set(list);
    v.ammo.mag = 9;
    v.ammo.magSize = 10;
    v.rig.equip('auger', 0.01);
    v.rig.setCharge(brace ? 1 : 0);
    if (!view) return;
    const cam = v.ctx.render.viewCamera;
    const root = v.rig.allDefs.auger.model.root;
    const update = v.rig.update.bind(v.rig);
    // The camera is set once from the gun at rest and then stays, so the gun's own kick shows too.
    let from = null, at = null;
    v.rig.update = (...args) => {
      update(...args);
      if (!arms) v.rig.armR.mesh.visible = v.rig.armL.mesh.visible = false;
      if (!from) {
        root.updateMatrixWorld(true);
        const s = view === 'left' ? -1 : 1;
        from = root.localToWorld(root.position.clone().set(s * 1.5, 0.08, -0.35));
        at = root.localToWorld(root.position.clone().set(0, 0.04, -0.35));
      }
      cam.position.copy(from);
      cam.lookAt(at);
      cam.updateMatrixWorld();
    };
  }, [process.env.AUGER_VIEW ?? '', mods, process.env.AUGER_ARMS === '1', process.env.AUGER_BRACE === '1']);
  await helpers.sleep(700);
  await page.evaluate(() => window.__vm.rig.fire(1));
}
