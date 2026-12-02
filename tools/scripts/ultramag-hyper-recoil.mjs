// Three Hyper Mag shots in the hands, a trigger for tools/sheet.mjs: the kick, the slide's run over the fixed block and its
// return, shot after shot, read off one sheet. The viewmodel sandbox, so no flash and no target: the gun alone.
//
//   node tools/sheet.mjs --port <yours> --url "/?sandbox=viewmodels&engine=1&weapon=ultramag" --until "!!window.__vm" \
//     --script tools/scripts/ultramag-hyper-recoil.mjs --w 1440 --h 900 --dpr 2 --frames 36 --every 32 --cols 6 --tile 480 \
//     --crop 620,330,820,570 --out tools/out/<you>/recoil.png
//
// HYPER_FIT: a comma list of mod ids to add to the Hyper Mag (ultramagComp, ultramagDot ...). HYPER_AIM=1 aims down the sights.
// HYPER_GAP: seconds between shots (default 0.56, just over the Hyper Mag's interval).
export default async function hyperRecoil(page, h) {
  const mods = ['ultramagHyper', ...(process.env.HYPER_FIT ?? '').split(',').filter(Boolean)];
  const aim = process.env.HYPER_AIM === '1';
  const gap = Number(process.env.HYPER_GAP ?? 0.56);
  await page.evaluate(({ mods, aim }) => {
    const view = window.__vm;
    const w = view.fakeWeapons;
    w.fitted = new Set(mods);
    w.fittedVersion = (w.fittedVersion ?? 0) + 1;
    view.ammo.magSize = 7;
    view.ammo.mag = 7;
    view.rig.equip('ultramag', 0.01);
    if (aim) view.rig.setAim(1);
  }, { mods, aim });
  await h.sleep(1000);
  // The shots are fired by the page's own clock, so they land on the sheet's frames whatever the machine is doing.
  await page.evaluate(({ gap }) => {
    const view = window.__vm;
    const rig = view.rig;
    const update = rig.update.bind(rig);
    const at = [0.03, 0.03 + gap, 0.03 + gap * 2];
    let t = 0;
    let next = 0;
    rig.update = (...args) => {
      t += 1 / 60;
      if (next < at.length && t >= at[next]) {
        next++;
        view.ammo.mag = Math.max(0, view.ammo.mag - 1);
        rig.fire(1);
      }
      return update(...args);
    };
  }, { gap });
}
