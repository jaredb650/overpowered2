// The Harrow's Flat Top on the viewmodel sandbox: bare and with each optic, on every barrel, at the hip and aimed, with a small red cross
// on the screen's middle when aimed. FLAT_SETS="reddot,harrowLong|harrowShort" picks other builds (the Flat Top is added to each;
// `-` in front of a build leaves it off, for a before picture).
//
//   node tools/shot.mjs --port 5291 --url "/?sandbox=viewmodels&weapon=harrow&manual=1" --script tools/scripts/harrow-flat-top.mjs \
//     --dpr 2 --w 1440 --h 900 --out tools/out/flat-top/fp.png
const sets = (process.env.FLAT_SETS ?? '|reddot|harrowHolo|harrowAcog|harrowShort|harrowSd|harrowLong').split('|');
const modes = (process.env.FLAT_MODES ?? 'hip,ads').split(',');
export default async function flatTop(page, h) {
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => !!window.__vm)) break;
    await h.sleep(300);
  }
  await page.evaluate(() => {
    const el = document.createElement('div');
    el.id = 'cross';
    el.style.cssText = 'position:fixed;left:50%;top:50%;width:15px;height:15px;margin:-7px 0 0 -7px;pointer-events:none;z-index:99;opacity:0.7;'
      + 'background:linear-gradient(red,red) center/1px 100% no-repeat,linear-gradient(red,red) center/100% 1px no-repeat';
    document.body.append(el);
  });
  for (const set of sets) {
    const off = set.startsWith('-');
    const mods = set.replace(/^-/, '').split(',').filter(Boolean);
    const all = off ? mods : [...mods, 'harrowFlatTop'];
    for (const mode of modes) {
      await page.evaluate(([list, aim, cross]) => {
        const vm = window.__vm;
        vm.fakeWeapons.fitted = new Set(list);
        vm.rig.equip('harrow', 0.01);
        vm.rig.setAim(aim);
        vm.step(0.8);
        document.getElementById('cross').style.display = cross ? '' : 'none';
      }, [all, mode === 'hip' ? 0 : 1, mode === 'ads']);
      await h.sleep(700); // newly shown parts take a few frames to draw
      await h.shot(`${off ? 'before-' : ''}${mods.join('+') || 'irons'}-${mode}`);
    }
  }
}
