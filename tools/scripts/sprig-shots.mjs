// The SPRIG's fixed views (docs/proposals/sprig.md, section 6): twelve stills tiled 4 by 3 into one contact sheet, or with
// SPRIG_SHEET=mods the eight mod views. Each still is 1440x900 at dpr 2, shrunk to 720 wide on the sheet; the stills
// themselves are kept beside it as <out>-<name>.png.
//   OP2_NO_HMR=1 npx vite --port 5332 --strictPort
//   node tools/shot.mjs --port 5332 --dpr 2 --w 1440 --h 900 --wait 0 --timeout 300 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=sprig" --script tools/scripts/sprig-shots.mjs \
//     --out tools/out/sprig-model/pass1/sheet.png
//   SPRIG_SHEET=mods ... --out tools/out/sprig-model/pass1/mods.png
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { shrink, strip } from '../lib/image.mjs';

const SHEET = process.env.SPRIG_SHEET ?? 'views';
const RELOAD = 1.15;
// The viewmodel's two directional lights, turned up to this for the model-alone views and the hands close-up.
const LIGHT = Number(process.env.SPRIG_LIGHT ?? 9);
// The model alone: yaw, pitch, distance, and the point of the gun looked at. Closer than the plan's 0.42, to fill the frame.
const MODEL_VIEWS = [
  ['07-left', [90, 0, 0.26, 0, -0.035, -0.02]], ['08-right', [-90, 0, 0.26, 0, -0.035, -0.02]],
  ['09-top', [90, 89, 0.26, 0, 0, -0.02]], ['10-front-34', [150, 12, 0.3, 0, -0.03, -0.03]],
];
const REAR_VIEW = ['11-rear-sear', [20, 15, 0.2, 0, 0.03, 0.06]];

/** Tiles the stills `cols` to a row at `tile` pixels wide, and returns the sheet as a PNG buffer. */
function tile(files, cols, tileW) {
  const read = file => { const png = PNG.sync.read(readFileSync(file)); return { width: png.width, height: png.height, data: new Uint8Array(png.data) }; };
  const small = files.map(file => shrink(read(file), tileW));
  const rows = [];
  for (let i = 0; i < small.length; i += cols) rows.push(strip(small.slice(i, i + cols), 0));
  const width = Math.max(...rows.map(r => r.width));
  const height = rows.reduce((sum, r) => sum + r.height, 0);
  const png = new PNG({ width, height });
  png.data.fill(24);
  let top = 0;
  for (const r of rows) {
    for (let y = 0; y < r.height; y++) png.data.set(r.data.subarray(y * r.width * 4, (y + 1) * r.width * 4), ((top + y) * width) * 4);
    top += r.height;
  }
  return PNG.sync.write(png);
}

export default async function sprigShots(page, helpers) {
  const files = [];
  const shot = async name => { await helpers.sleep(120); files.push(await helpers.shot(name)); };
  const origin = new URL(page.url()).origin;
  const ready = () => page.waitForFunction(() => !!window.__vm, { timeout: 90000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const fit = list => page.evaluate(mods => { window.__vm.fakeWeapons.fitted = new Set(mods); }, list);
  /** A fresh gun in the hands, full, at the hip, with `mods` on it. */
  const fresh = async (mods = [], mag = 17) => {
    await fit(mods);
    await page.evaluate(([rounds, big]) => {
      const view = window.__vm;
      view.ctx.render.renderer.setPixelRatio(2);
      view.ammo.magSize = big ? 33 : 17;
      view.ammo.mag = rounds;
      view.fakeWeapons.searLevel = 0;
      view.rig.setAkimbo(false);
      view.rig.setAim(0);
      view.rig.cancelReload();
      view.rig.equip('knife', 0.01);
      view.rig.equip('sprig', 0.01);
      view.ctx.render.viewCamera.position.set(0, 0, 0);
      view.ctx.render.viewCamera.rotation.set(0, 0, 0);
      view.ctx.render.viewCamera.updateMatrixWorld();
    }, [mag, mods.includes('sprigMag')]);
    await step(0.6);
  };
  /**
   * The model alone on the turntable, dressed with `mods`, in the game's renderer with the viewmodel's lights turned up (a black
   * gun in a dark hall). One page load a view, the camera given in the address: the sandbox's own studio and its `__vm.aim` left
   * parts of the gun undrawn at some angles.
   */
  const inspect = async (mods, views) => {
    for (const [name, [yaw, pitch, dist, fx, fy, fz]] of views) {
      await page.goto(`${origin}/?sandbox=viewmodels&engine=1&view=inspect&weapon=sprig&mods=${mods.join(',')}&yaw=${yaw}&pitch=${pitch}&dist=${dist}&fx=${fx}&fy=${fy}&fz=${fz}`);
      await ready();
      await page.evaluate(level => {
        const render = window.__vm.rig.ctx.render;
        render.renderer.setPixelRatio(2);
        render.viewScene.traverse(o => { if (o.isDirectionalLight) o.intensity = level; });
      }, LIGHT);
      await helpers.sleep(450);
      await shot(name);
    }
  };
  /** The shop's studio, side on, with `mods` fitted. */
  const studio = async (name, mods, yaw = -Math.PI / 2, pitch = 0) => {
    await page.evaluate(async ([list, y, x]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('sprig', new Set(list));
      stage.update(0);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.camera.zoom = 2.4;
      stage.camera.updateProjectionMatrix();
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [mods, yaw, pitch]);
    await shot(name);
  };

  await ready();
  if (SHEET === 'model') {
    // The model alone, for working on its shape: the five sheet views and two more.
    await inspect([], [...MODEL_VIEWS, ['13-under', [90, -55, 0.3, 0, -0.035, -0.02]], ['14-rear', [0, 8, 0.22, 0, -0.03, 0.05]]]);
    await inspect(['sprigSear'], [REAR_VIEW]);
  } else if (SHEET === 'mods') {
    // The shield in first person first (this page), then the left view with each mod.
    await fresh(['sprigShield']);
    await page.evaluate(() => window.__vm.rig.setAim(1));
    await step(0.6);
    await shot('8-shield');
    const side = [90, 0, 0.27, 0, -0.035, -0.02];
    const sets = [
      ['1-can', ['sprigCan'], [90, 0, 0.46, 0, -0.035, -0.1]], ['2-comp', ['sprigComp'], [90, 0, 0.33, 0, -0.035, -0.04]], ['3-dot', ['sprigDot'], side],
      ['4-lam-light', ['sprigLam', 'sprigLight'], side], ['5-magwell', ['sprigMagwell'], side],
      ['6-mag33', ['sprigMag'], [90, 0, 0.4, 0, -0.07, -0.02]], ['7-sear', ['sprigSear'], side],
    ];
    for (const [name, mods, pose] of sets) await inspect(mods, [[name, pose]]);
    files.push(files.shift());
  } else {
    await fresh();
    await shot('01-hip');
    await page.evaluate(() => window.__vm.rig.setAim(1));
    await step(0.5);
    await shot('02-aimed');
    // The last round: the slide locks open.
    await fresh([], 1);
    await page.evaluate(() => { window.__vm.ammo.mag = 0; window.__vm.rig.fire(1); });
    await step(0.3);
    await shot('03-locked');
    // The reload from empty at 0.30 of it: the old magazine gone, the new one coming up.
    await page.evaluate(seconds => window.__vm.rig.reload(seconds, { fromEmpty: true }), RELOAD);
    await step(RELOAD * 0.3);
    await shot('04-reload-030');
    // The hands, close, from the left and above.
    await fresh();
    await page.evaluate(level => {
      const view = window.__vm;
      if (!view.__update) view.__update = view.rig.update.bind(view.rig);
      view.rig.update = (...args) => { view.__update(...args); view.ctx.render.viewScene.traverse(o => { if (o.isDirectionalLight) o.intensity = level; }); view.cam(0.02, -0.05, -0.12, 0.128, -0.15, -0.4); };
    }, LIGHT);
    await step(0.02);
    await shot('05-hands');
    await page.evaluate(() => { const view = window.__vm; view.rig.update = view.__update; });
    await fresh(['sprigAkimbo', 'sprigSear']);
    await page.evaluate(() => window.__vm.rig.setAkimbo(true));
    await step(0.6);
    await shot('06-akimbo-sear');
    await page.evaluate(() => window.__vm.rig.setAkimbo(false));
    await studio('12-studio', ['sprigMag', 'sprigSear']);
    await inspect([], MODEL_VIEWS);
    await inspect(['sprigSear'], [REAR_VIEW]);
    // The studio still was taken before the page moved on: put it last.
    files.push(files.splice(6, 1)[0]);
  }
  const numbers = await page.evaluate(() => {
    const model = window.__vm.rig.allDefs.sprig.model;
    return { dpr: devicePixelRatio, triangles: model.triangles, draws: model.draws };
  });
  // The harness takes one last picture into --out: show it the sheet, so that picture is the sheet.
  const sheet = tile(files, 4, 720);
  await page.setContent(`<body style="margin:0;background:#181a20"><img style="width:100vw;display:block" src="data:image/png;base64,${sheet.toString('base64')}"></body>`);
  await helpers.sleep(400);
  return { ...numbers, stills: files.length };
}
