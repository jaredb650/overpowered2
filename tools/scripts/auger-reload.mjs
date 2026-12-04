// Trigger for a tools/sheet.mjs contact sheet (and video) of the AUGER's reload. AUGER_RELOAD picks which:
//   empty (default)  from empty, 2.6 s: magazine out and in, three strokes of the crank, the bolt let go
//   mag              a round still chambered, 1.87 s: magazine only
//   geared           from empty with the geared crank (mod augerCrank), 2.0 s: one stroke
// AUGER_MODS=a,b fits more mods. AUGER_VIEW=right puts a camera off the right flank behind the gun, to see the crank worked.
//   node tools/sheet.mjs --port 5341 --url "/?sandbox=viewmodels&engine=1&weapon=auger" --script tools/scripts/auger-reload.mjs \
//     --frames 170 --every 16 --pick 24 --w 1440 --h 900 --out tools/out/auger-model/pass1/reload.png \
//     --video tools/out/review/auger/reload.mp4
const KIND = process.env.AUGER_RELOAD ?? 'empty';
const SECONDS = { empty: 2.6, mag: 1.87, geared: 2.0 }[KIND] ?? 2.6;

export default async function augerReload(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const mods = (process.env.AUGER_MODS ?? '').split(',').filter(Boolean);
  if (KIND === 'geared' && !mods.includes('augerCrank')) mods.push('augerCrank');
  await page.evaluate(([list, kind, view]) => {
    const v = window.__vm;
    v.fakeWeapons.fitted = new Set(list);
    v.ammo.magSize = 10;
    v.ammo.mag = kind === 'mag' ? 4 : 0;
    v.rig.equip('auger', 0.01);
    if (!view) return;
    const cam = v.ctx.render.viewCamera;
    const root = v.rig.allDefs.auger.model.root;
    const update = v.rig.update.bind(v.rig);
    let from = null, at = null;
    v.rig.update = (...args) => {
      update(...args);
      if (!from) {
        root.updateMatrixWorld(true);
        from = root.localToWorld(root.position.clone().set(0.75, 0.3, 0.75));
        at = root.localToWorld(root.position.clone().set(0, 0.03, 0.12));
      }
      cam.position.copy(from);
      cam.lookAt(at);
      cam.updateMatrixWorld();
    };
  }, [mods, KIND, process.env.AUGER_VIEW ?? '']);
  await helpers.sleep(700);
  await page.evaluate(seconds => window.__vm.rig.reload(seconds), SECONDS);
}
