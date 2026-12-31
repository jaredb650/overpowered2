// The Trommel's gear ratio, tracer belt and twin in the viewmodel sandbox: first person (rest, aimed, reload, each stack) and
// the shop's studio. T2_ONLY=hip,studio,aim,reload picks sets.
//   OP2_NO_HMR=1 npx vite --port 5463 --strictPort
//   node tools/shot.mjs --port 5463 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=buzzsaw" --script tools/scripts/trommel-mods2-shots.mjs --out tools/out/trommel2/x.png
const SETS = {
  stock: [], gear: ['trommelGear'], tracer: ['trommelTracer'], twin: ['trommelTwin'],
  'twin-gear-tracer': ['trommelTwin', 'trommelGear', 'trommelTracer'],
  ap: ['trommelAp'], 'twin-ap': ['trommelTwin', 'trommelAp', 'trommelGear'], 'ap-tracer': ['trommelAp', 'trommelTracer'], 'ap-pack': ['trommelAp', 'trommelPack'],
  holo: ['trommelHolo'], 'twin-holo': ['trommelTwin', 'trommelHolo', 'trommelTracer'],
  'twin-12': ['trommelTwin', 'trommel12', 'trommelGear'],
  all: ['trommelTwin', 'trommel12', 'trommelGear', 'trommelTracer', 'trommelPack', 'trommelMotor', 'trommelSight'],
};
export default async function shots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = s => page.evaluate(v => window.__vm.step(v), s);
  const shot = async name => { await helpers.sleep(80); await helpers.shot(name); };
  const only = (process.env.T2_ONLY ?? 'hip,aim,reload,studio').split(',');
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));
  const fit = l => page.evaluate(m => { window.__vm.fakeWeapons.fitted = new Set(m); }, l);
  const equip = async size => { await page.evaluate(n => { const v = window.__vm; v.ammo.mag = n; v.ammo.magSize = n; v.rig.equip('buzzsaw', 0.01); }, size); await step(0.6); };
  if (only.includes('hip')) for (const [name, mods] of Object.entries(SETS)) {
    await fit(mods); await equip(mods.includes('trommelTwin') ? 240 : 120); await shot(`hip-${name}`);
  }
  if (only.includes('aim')) for (const name of ['all', 'holo', 'twin-holo']) {
    await fit(SETS[name]); await equip(240);
    await page.evaluate(() => window.__vm.rig.setAim(1)); await step(0.4); await shot(`aim-${name}`);
    await page.evaluate(() => window.__vm.rig.setAim(0)); await step(0.4);
  }
  if (only.includes('reload')) {
    await fit(SETS['twin-gear-tracer']); await equip(240);
    await page.evaluate(() => window.__vm.rig.reload(2.4));
    for (let i = 1; i <= 6; i++) { await step(0.36); await shot(`reload-${i}`); }
    await step(1);
  }
  if (only.includes('studio')) for (const [name, mods] of Object.entries(SETS).filter(([n]) => !process.env.T2_SET || process.env.T2_SET.split(',').includes(n))) for (const [side, yaw, pitch] of [['left', -0.7, 0.18], ['right', 2.5, 0.18], ['front', 0.55, 0.3]]) {
    await page.evaluate(async ([list, y, x]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        window.__stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        window.__stage.active = true;
      }
      const stage = window.__stage;
      stage.show('buzzsaw', new Set(list)); stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.turntable.rotation.set(x, y, 0);
      stage.camera.zoom = 2.6; stage.camera.setViewOffset(innerWidth, innerHeight, innerWidth * -0.08, innerHeight * 0.02, innerWidth, innerHeight); stage.camera.updateProjectionMatrix();
      view.ctx.render.render();
    }, [mods, yaw, pitch]);
    await shot(`studio-${name}-${side}`);
  }
}
