// The Furrow in the viewmodel sandbox: all 23 fixed stills S1-S23 (docs/proposals/furrow-rifle.md section 9)
// laid onto one contact sheet `sheet-model.png`, plus aimed screen-centre pixel measurements for S2, S14 and S17.
//   OP2_NO_HMR=1 npx vite --port 5291 --strictPort
//   node tools/shot.mjs --port 5291 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 600 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=furrow" \
//     --script tools/scripts/furrow-vm.mjs --out tools/out/furrow/model/vm.png
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { layout, sheetHtml } from '../lib/sheet-layout.mjs';

const BORE = 0.042;
// Compact battle-zero irons (models/furrow.ts SIGHT_H, POST_H).
const SIGHT_H = 0.025;
const POST_H = 0.026;

export default async function furrowVm(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const outDir = helpers.outDir;
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  await page.evaluate(() => window.__vm.ctx.render.renderer.setPixelRatio(2));

  const fit = list => page.evaluate(l => {
    window.__vm.fakeWeapons.fitted = new Set(l);
    window.__vm.fakeWeapons.fittedVersion = (window.__vm.fakeWeapons.fittedVersion ?? 0) + 1;
  }, list);

  const cross = on => page.evaluate(v => {
    let el = document.getElementById('cross');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cross';
      el.style.cssText = 'position:fixed;left:50%;top:50%;width:41px;height:41px;margin:-20px 0 0 -20px;pointer-events:none;z-index:99;'
        + 'background:linear-gradient(#0f0,#0f0) center/1px 100% no-repeat,linear-gradient(#0f0,#0f0) center/100% 1px no-repeat;opacity:0.8';
      document.body.append(el);
    }
    el.style.display = v ? 'block' : 'none';
  }, on);

  const equip = async (mag = 5, size = 5) => {
    await page.evaluate(([m, s]) => {
      const v = window.__vm;
      v.ammo.mag = m;
      v.ammo.magSize = s;
      v.rig.setAim(0);
      v.rig.setCharge(0);
      v.rig.equip('furrow', 0.01);
    }, [mag, size]);
    await step(0.6);
  };

  const stills = [];
  const capture = async (id, label) => {
    await helpers.sleep(80);
    const file = join(outDir, `${id}.png`);
    await page.screenshot({ path: file });
    stills.push({ id, file, name: `${id}.png`, label });
    return file;
  };

  const captureTemp = async name => {
    await helpers.sleep(80);
    const file = join(outDir, `${name}.png`);
    await page.screenshot({ path: file });
    return file;
  };

  const close = async (id, label, eye, target, arms = false, saveAsTemp = false, up = null) => {
    await page.evaluate(([e, t, keepArms, u]) => {
      const view = window.__vm;
      const root = view.rig.allDefs.furrow.model.root;
      root.updateMatrixWorld(true);
      const at = root.localToWorld(root.position.clone().set(...t));
      const from = root.localToWorld(root.position.clone().set(...e));
      const cam = view.ctx.render.viewCamera;
      // An up direction in the gun's frame (for views straight down on it); the world's up otherwise.
      if (u) cam.up.set(...u).transformDirection(root.matrixWorld);
      else cam.up.set(0, 1, 0);
      if (!view.__update) view.__update = view.rig.update.bind(view.rig);
      view.rig.update = (...args) => {
        view.__update(...args);
        if (!keepArms) view.rig.armR.mesh.visible = view.rig.armL.mesh.visible = false;
        cam.position.copy(from);
        cam.lookAt(at);
        cam.updateMatrixWorld();
      };
    }, [eye, target, arms, up]);
    await step(0.02);
    return saveAsTemp ? captureTemp(id) : capture(id, label);
  };

  const free = () => page.evaluate(() => {
    const view = window.__vm;
    if (view.__update) { view.rig.update = view.__update; view.__update = null; }
    const cam = view.ctx.render.viewCamera;
    cam.up.set(0, 1, 0);
    cam.position.set(0, 0, 0);
    cam.rotation.set(0, 0, 0);
    cam.updateMatrixWorld();
  });

  /** Projects a local point on the Furrow model root into CSS viewport pixels and returns offset from screen centre. */
  const projectPoint = localPt => page.evaluate(pt => {
    const view = window.__vm;
    const root = view.rig.allDefs.furrow.model.root;
    const cam = view.ctx.render.viewCamera;
    root.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    const v = root.position.clone().set(pt[0], pt[1], pt[2]).applyMatrix4(root.matrixWorld).project(cam);
    const x = (v.x * 0.5 + 0.5) * innerWidth;
    const y = (-v.y * 0.5 + 0.5) * innerHeight;
    const cx = innerWidth * 0.5;
    const cy = innerHeight * 0.5;
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      dx: Number((x - cx).toFixed(2)),
      dy: Number((y - cy).toFixed(2)),
      distPx: Number(Math.hypot(x - cx, y - cy).toFixed(2)),
    };
  }, localPt);

  const studio = async (id, label, mods, yaw = -Math.PI / 2, pitch = 0.04) => {
    await page.evaluate(async ([list, y, x]) => {
      const view = window.__vm;
      if (!window.__stage) {
        const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
        const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
        stage.active = true;
        // The shop gives the gun an area right of its sidebar (64% of a 68%-wide area); here the area is the whole frame so
        // the still shows the rifle large. The fit and the pivot are the shop's own (visible parts only).
        stage.setArea({ x: 0.5, y: 0.5, w: 1, h: 1, spanW: 0.74, spanH: 0.7 });
        window.__stage = stage;
      }
      const stage = window.__stage;
      stage.show('furrow', new Set(list));
      // Let the camera ease all the way to this build's fit (the shop eases it over a few frames).
      for (let i = 0; i < 80; i++) stage.update(0.1);
      stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
      stage.turntable.rotation.set(x, y, 0);
      view.ctx.render.render();
    }, [mods, yaw, pitch]);
    await capture(id, label);
  };

  const stopStage = () => page.evaluate(() => {
    if (window.__stage) { window.__stage.active = false; window.__stage = null; }
  });

  const aimMeasurements = {};

  // --- Plain rifle: S1..S8 -----------------------------------------------------------------------
  await fit([]);
  await equip();
  await capture('s01', 'S1 Hip (plain)');

  await page.evaluate(() => { window.__vm.rig.setAim(1); });
  await step(0.8);
  aimMeasurements.S2_frontPost = await projectPoint([0, BORE + POST_H, -0.755]);
  aimMeasurements.S2_rearNotch = await projectPoint([0, BORE + SIGHT_H, -0.235]);
  await cross(true);
  await capture('s02', 'S2 Aimed irons (plain)');
  await cross(false);
  await page.evaluate(() => { window.__vm.rig.setAim(0); });
  await step(0.8);

  // S3: Inspect left side, whole rifle (butt +0.33 to muzzle -0.78, centred at z -0.225).
  await close('s03', 'S3 Left side (plain)', [-0.88, 0.03, -0.225], [0, 0.015, -0.225]);
  // S4: Inspect right side (the bolt, handle, knob, receiver, trigger guard).
  await close('s04', 'S4 Right side / bolt', [0.34, 0.08, 0.05], [0.01, 0.025, -0.05]);
  // S5: From above, receiver close: clip guide, bolt, open top, rear sight.
  await close('s05', 'S5 Top receiver close', [0.012, 0.25, -0.09], [0, 0.045, -0.095], false, false, [-1, 0, 0]);
  // S6: Three-quarter front: muzzle, hooded front sight, nose cap, bayonet lug.
  await close('s06', 'S6 3/4 front / muzzle', [0.13, 0.08, -0.93], [0, 0.04, -0.71]);
  // S7: Close on right hand at wrist and trigger, arms shown.
  await close('s07', 'S7 Right hand / wrist', [0.24, -0.06, -0.17], [0.01, -0.02, 0.02], true);
  // S8: Close on left hand under fore-end, arms shown.
  await close('s08', 'S8 Left hand / fore-end', [-0.17, -0.19, -0.33], [0, -0.01, -0.28], true);
  await free();

  // --- Bayonet: S9, S10 --------------------------------------------------------------------------
  await fit(['furrowBayonet']);
  await equip();
  await capture('s09', 'S9 Hip (bayonet)');
  await close('s10', 'S10 Left side (bayonet)', [-1.14, 0.03, -0.42], [0, 0.01, -0.42]);
  await free();

  // --- Long barrel + Bayonet: S11, S12 -----------------------------------------------------------
  await fit(['furrowLong', 'furrowBayonet']);
  await equip();
  await capture('s11', 'S11 Hip (long + bayonet)');
  await close('s12', 'S12 Left side (long + bayonet)', [-1.26, 0.03, -0.50], [0, 0.01, -0.50]);
  await free();

  // --- Cut-down: S13, S14, S15 -------------------------------------------------------------------
  await fit(['furrowSawn']);
  await equip();
  await capture('s13', 'S13 Hip (cut-down)');

  await page.evaluate(() => { window.__vm.rig.setAim(1); });
  await step(0.8);
  aimMeasurements.S14_sawnBead = await projectPoint([0, BORE + SIGHT_H + 0.0005, -0.345]);
  aimMeasurements.S14_rearNotch = await projectPoint([0, BORE + SIGHT_H, -0.235]);
  await cross(true);
  await capture('s14', 'S14 Aimed (cut-down)');
  await cross(false);
  await page.evaluate(() => { window.__vm.rig.setAim(0); });
  await step(0.8);

  // S15: inspect left + both hands' close-ups composited in one frame.
  const s15Inspect = await close('s15-inspect', '', [-0.46, 0.04, -0.12], [0, 0.01, -0.12], false, true);
  const s15HandL = await close('s15-handL', '', [-0.22, -0.05, -0.42], [0, 0.0, -0.23], true, true);
  const s15HandR = await close('s15-handR', '', [0.22, -0.06, -0.12], [0.01, -0.02, 0.03], true, true);
  await free();

  // Composite S15 (top: full left inspect of cut-down; bottom-left: left hand; bottom-right: right hand).
  {
    const s15File = join(outDir, 's15.png');
    const ctx15 = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    try {
      const p15 = await ctx15.newPage();
      const b64 = f => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
      const html15 = `<!doctype html><meta charset="utf-8"><style>
        html,body{margin:0;width:1440px;height:900px;background:#14161b;overflow:hidden;font:600 16px ui-monospace,monospace;color:#e8eaf0}
        .top{position:absolute;left:0;top:0;width:1440px;height:490px;object-fit:cover;object-position:center}
        .bl{position:absolute;left:0;top:494px;width:718px;height:406px;object-fit:cover}
        .br{position:absolute;left:722px;top:494px;width:718px;height:406px;object-fit:cover}
        .tag{position:absolute;padding:3px 8px;background:rgba(16,18,24,0.78);border-radius:3px}
      </style>
      <img class="top" src="${b64(s15Inspect)}">
      <img class="bl" src="${b64(s15HandL)}">
      <img class="br" src="${b64(s15HandR)}">
      <div class="tag" style="left:10px;top:10px">S15 Cut-down — Left inspect</div>
      <div class="tag" style="left:10px;top:502px">Left hand on sawn fore-end</div>
      <div class="tag" style="left:732px;top:502px">Right hand on taped stub grip</div>`;
      await p15.setContent(html15, { waitUntil: 'load' });
      await p15.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0));
      await p15.screenshot({ path: s15File });
    } finally {
      await ctx15.close();
    }
    stills.push({ id: 's15', file: s15File, name: 's15.png', label: 'S15 Cut-down + hands' });
  }

  // --- Scope: S16, S17, S18 ----------------------------------------------------------------------
  await fit(['furrowScope']);
  await equip();
  await capture('s16', 'S16 Hip (scope)');

  await page.evaluate(() => { window.__vm.rig.setAim(1); });
  await step(0.8);
  aimMeasurements.S17_scopePost = await projectPoint([-0.024, BORE + 0.052, -0.03]);
  await cross(true);
  await capture('s17', 'S17 Aimed (3x scope)');
  await cross(false);
  await page.evaluate(() => { window.__vm.rig.setAim(0); });
  await step(0.8);

  // S18: Inspect left-rear (left mount plate, rings, brass elevation drum, and clip guide clearance).
  await close('s18', 'S18 Left-rear (scope mount)', [-0.20, 0.16, 0.24], [-0.01, 0.075, -0.05]);
  await free();

  // --- Cut-down + Scope: S19 ---------------------------------------------------------------------
  await fit(['furrowSawn', 'furrowScope']);
  await equip();
  await close('s19', 'S19 Left side (sawn + scope)', [-0.48, 0.06, -0.12], [0, 0.04, -0.12]);
  await free();

  // --- Shop studio turntable, side on: S20..S23 --------------------------------------------------
  await studio('s20', 'S20 Studio (plain)', []);
  await studio('s21', 'S21 Studio (bayonet)', ['furrowBayonet']);
  await studio('s22', 'S22 Studio (cut-down)', ['furrowSawn']);
  await studio('s23', 'S23 Studio (long+scope+bayo)', ['furrowLong', 'furrowScope', 'furrowBayonet']);
  await stopStage();
  await fit([]);

  // --- Contact sheet `sheet-model.png` with all 23 stills ----------------------------------------
  const grid = layout({ count: stills.length, cols: 6, tile: 480, frameW: 1440, frameH: 900 });
  const sheetPath = join(outDir, 'sheet-model.png');
  const html = sheetHtml({
    grid,
    tiles: stills.map(s => ({ src: s.name, text: s.label })),
    title: 'The Furrow — Stills S1–S23 (1440×900 dpr 2)',
  });
  const ctxSheet = await page.context().browser().newContext({
    viewport: { width: grid.width, height: grid.height },
    deviceScaleFactor: 1,
  });
  try {
    const sheet = await ctxSheet.newPage();
    await sheet.route('http://sheet.invalid/**', route => {
      const name = new URL(route.request().url()).pathname.slice(1);
      return name
        ? route.fulfill({ path: join(outDir, name), contentType: 'image/png' })
        : route.fulfill({ contentType: 'text/html', body: html });
    });
    await sheet.goto('http://sheet.invalid/');
    await sheet.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth > 0), null, { timeout: 60000 });
    await sheet.screenshot({ path: sheetPath });
  } finally {
    await ctxSheet.close();
  }

  const stats = await page.evaluate(() => {
    const d = window.__vm.rig.allDefs.furrow;
    return {
      dpr: devicePixelRatio,
      trianglesBuilt: d.model.triangles,
      draws: d.model.draws,
    };
  });

  return {
    ...stats,
    sheet: sheetPath,
    stillsCount: stills.length,
    aimMeasurements,
  };
}
