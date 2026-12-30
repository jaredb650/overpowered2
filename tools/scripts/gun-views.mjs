// A gun on the turntable from the sides that show its shape, and close-ups, in one page load.
//   VIEWS='right:90:0:0.95,left:-90:0:0.95,rearleft:-140:14:0.7' (name:yaw:pitch:dist[:fx:fy:fz]), GUNS=shear,gimlet, MODS='shearMag+shearLong|shearDot'
//   node tools/shot.mjs --port <yours> --url "/?sandbox=viewmodels&view=inspect&weapon=shear" --script tools/scripts/gun-views.mjs --dpr 2 --w 1440 --h 700 --out tools/out/<you>/x.png
export default async function (page, h) {
  const views = (process.env.VIEWS ?? 'right:90:0:0.95,left:-90:0:0.95,rearleft:-140:14:0.8,frontright:55:12:0.8').split(',').map(v => v.split(':'));
  const guns = (process.env.GUNS ?? '').split(',').filter(Boolean);
  const mods = (process.env.MODS ?? '').split('|').map(m => m.split('+').filter(Boolean));
  for (const gun of guns.length ? guns : [null]) for (const [i, set] of mods.entries()) {
    await page.evaluate(([g, s]) => { if (g) window.__vm.show(g); else window.__vm.dress(s); }, [gun, set]);
    for (const [name, ...n] of views) {
      const [yaw, pitch, dist, fx = 0, fy = 0.02, fz = -0.1] = n.map(Number);
      await page.evaluate(a => window.__vm.aim(...a), [yaw, pitch, dist, fx, fy, fz]);
      await h.sleep(120);
      await h.shot([gun, mods.length > 1 ? i : null, name].filter(x => x != null).join('-'));
    }
  }
}
