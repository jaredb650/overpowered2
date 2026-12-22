// The Rocket's siege rocket: in the hands with every warhead and the longer tube, empty, its reload frame by frame, and the shop's studio.
//   TMPDIR=/tmp node tools/shot.mjs --port 5293 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 600 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=rocket" --script tools/scripts/siege-shots.mjs --out tools/out/siege/x.png
// SIEGE_ONLY=hip,reload,studio picks parts of it.
const only = (process.env.SIEGE_ONLY ?? 'hip,reload,studio').split(',');
const WARHEADS = ['rocketWp', 'rocketThermo', 'rocketTandem', 'rocketBunker', 'rocketTripwire'];

export default async function siegeShots(page, h) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const step = s => page.evaluate(v => window.__vm.step(v), s);
  const shot = async name => { await h.sleep(80); await h.shot(name); };
  const fit = async (list, mag = 1) => {
    await page.evaluate(([l, m]) => {
      const v = window.__vm;
      v.fakeWeapons.fitted = new Set(l);
      v.ammo.mag = m; v.ammo.magSize = 1; v.ammo.reserve = 3;
      v.rig.equip('rocket', 0.01);
    }, [list, mag]);
    await step(0.6);
  };
  if (only.includes('hip')) {
    await fit(['rocketSiege']); await shot('hip-he');
    await fit(['rocketSiege'], 0); await shot('hip-empty');
    for (const w of WARHEADS) { await fit(['rocketSiege', w]); await shot(`hip-${w}`); }
    await fit(['rocketSiege', 'rocketTube', 'rocketThermo', 'rocketBooster', 'rocketAirburst']); await shot('hip-long');
  }
  if (only.includes('reload')) for (const [name, mods] of [['reload', ['rocketSiege']], ['reload-long', ['rocketSiege', 'rocketTube']]]) {
    await fit(mods, 0);
    await page.evaluate(() => window.__vm.rig.reload(3.3));
    let t = 0;
    for (const p of [0.08, 0.16, 0.2, 0.25, 0.3, 0.36, 0.42, 0.5, 0.56, 0.61, 0.66, 0.7, 0.74, 0.79, 0.86, 0.94]) {
      await step(p * 3.3 - t); t = p * 3.3;
      await shot(`${name}-${String(Math.round(p * 100)).padStart(3, '0')}`);
    }
    await step(1);
  }
  if (only.includes('studio')) {
    const studio = async (mods, name, yaw, pitch) => {
      await page.evaluate(async ([list, y, x]) => {
        const view = window.__vm;
        if (!window.__stage) {
          const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
          const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
          stage.active = true;
          window.__stage = stage;
        }
        const stage = window.__stage;
        stage.show('rocket', new Set(list));
        for (let i = 0; i < 120; i++) stage.update(0.05);
        stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
        stage.turntable.rotation.set(x, y, 0);
        view.ctx.render.render();
      }, [mods, yaw, pitch]);
      await shot(name);
    };
    const side = Math.PI / 2;
    await studio([], 'studio-plain', side, 0.1);
    await studio(['rocketSiege'], 'studio-siege', side, 0.1);
    await studio(['rocketSiege'], 'studio-siege-quarter', side - 0.6, 0.25);
    await studio(['rocketSiege'], 'studio-siege-other', -side + 0.5, 0.2);
    for (const w of WARHEADS) await studio(['rocketSiege', w], `studio-${w}`, side, 0.1);
    await studio(['rocketSiege', 'rocketTube', 'rocketTandem', 'rocketBooster', 'rocketAirburst'], 'studio-long', side - 0.4, 0.2);
    await studio(['rocketTwin'], 'studio-after-twin', side, 0.1);
  }
}
