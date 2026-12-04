// The AUGER's fixed views (docs/proposals/auger.md section 6): ten stills and one contact sheet of them, 2 rows of 5.
//   1 hip   2 aim (irons)   3 left side   4 right side   5 top   6 three-quarter front   7 muzzle   8 magazine
//   9 reload mid-frame (from empty, magazine half out)   10 the shop's studio, from the side
// It also takes close-ups for the hand, crank and sight checks, and the same side views with the bipod down.
//
//   OP2_NO_HMR=1 node node_modules/vite/bin/vite.js --port 5341 --strictPort
//   node tools/shot.mjs --port 5341 --dpr 2 --w 1440 --h 900 --wait 4000 --timeout 400 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=auger" --script tools/scripts/auger-shots.mjs \
//     --out tools/out/auger-model/pass1/v.png
// The stills land beside --out as v-<name>.png and the sheet as sheet.png in the same folder.
// AUGER_MODS=augerScope,augerBipod fits mods (the sheet is then sheet-<mods>.png); AUGER_ONLY=hip,aim limits the stills.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { shrink } from '../lib/image.mjs';

const MODS = (process.env.AUGER_MODS ?? '').split(',').filter(Boolean);
const ONLY = (process.env.AUGER_ONLY ?? '').split(',').filter(Boolean);
const MID = -0.56;
const SIGHT_X = -0.0775;

/** Outside cameras, in the model's own frame: [name, eye, target, vertical field of view, up]. */
const CAMS = {
  left: [[-3.9, 0.03, MID], [0, 0.03, MID], 20],
  right: [[3.9, 0.03, MID], [0, 0.03, MID], 20],
  top: [[0, 3.9, MID], [0, 0, MID], 20, [1, 0, 0]],
  quarter: [[-0.95, 0.5, -2.45], [0, 0.02, -0.7], 36],
  muzzle: [[-0.3, 0.12, -1.78], [0, 0.045, -1.49], 30],
  magazine: [[-0.46, 0.36, 0.2], [-0.09, 0.06, -0.03], 40],
  crank: [[0.62, 0.16, 0.5], [0.04, 0.04, 0.2], 36],
  rear: [[-0.5, 0.3, 0.75], [0, 0.04, 0.1], 40],
  under: [[-0.5, -0.42, -0.1], [0, 0, -0.3], 40],
  handR: [[0.34, 0.0, 0.22], [0.01, -0.04, 0.03], 30],
  handR2: [[-0.3, -0.1, 0.16], [0.0, -0.04, 0.02], 30],
  handL: [[-0.32, -0.16, -0.6], [0, 0, -0.37], 30],
  handL2: [[0.36, -0.14, -0.2], [0, 0, -0.37], 30],
  handL3: [[0.0, -0.4, -0.3], [0, 0, -0.37], 30],
  handTop: [[-0.12, 0.5, 0.1], [0, 0, -0.2], 40],
  sights: [[-0.36, 0.3, 0.42], [-0.07, 0.12, -0.02], 30],
  bipod: [[-0.75, -0.05, -1.05], [0, -0.06, -0.5], 36],
  butt: [[0.55, 0.05, 0.75], [0, 0.0, 0.36], 36],
};

export default async function augerShots(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const step = seconds => page.evaluate(value => window.__vm.step(value), seconds);
  const files = {};
  const want = name => ONLY.length === 0 || ONLY.includes(name);
  // On the turntable page (the sandbox's own studio, which does not warm its shaders as the engine does) a frame now and then
  // comes out with whole parts missing though the renderer reports every draw. There the still is read straight off the
  // canvas, in the same task as a render made after compiling the scene's shaders and with the GPU finished.
  let canvas = false;
  const shot = async name => {
    await helpers.sleep(80);
    files[name] = await helpers.shot(name);
    if (!canvas) return;
    const data = await page.evaluate(() => new Promise(done => requestAnimationFrame(() => {
      const r = window.__vm.rig.ctx.render;
      r.renderer.compile(r.viewScene, r.viewCamera);
      r.render();
      r.renderer.getContext().finish();
      done(document.getElementById('game').toDataURL('image/png'));
    })));
    writeFileSync(files[name], Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
  };
  await page.evaluate(mods => {
    const v = window.__vm;
    v.ctx.render.renderer.setPixelRatio(2);
    v.ammo.magSize = 10;
    v.ammo.mag = 10;
    v.fakeWeapons.fitted = new Set(mods);
    v.rig.equip('auger', 0.01);
  }, MODS);
  await step(0.9);

  if (want('hip')) await shot('01-hip');
  if (want('aim')) {
    await page.evaluate(() => window.__vm.rig.setAim(1));
    await step(0.6);
    await shot('02-aim');
    await page.evaluate(() => window.__vm.rig.setAim(0));
    await step(0.5);
  }
  if (want('reload')) {
    await page.evaluate(() => { const v = window.__vm; v.ammo.mag = 0; v.rig.reload(2.6); });
    await step(0.22 * 2.6);
    await shot('09-reload');
    await step(0.45 * 2.6);
    await shot('09b-crank');
    await step(2.4);
    await page.evaluate(() => { window.__vm.ammo.mag = 10; });
    await step(0.1);
  }

  // Outside cameras. `arms` keeps the hands in the picture; `charge` puts the bipod down.
  const outside = async (name, cam, { arms = false, charge = 0 } = {}) => {
    const [eye, target, fov, up] = CAMS[cam];
    await page.evaluate(([e, t, f, u, showArms, ch]) => {
      const v = window.__vm;
      const root = v.rig.allDefs.auger.model.root;
      const cam = v.ctx.render.viewCamera;
      if (!v.__update) { v.__update = v.rig.update.bind(v.rig); v.__fov = cam.fov; }
      v.rig.setCharge(ch);
      v.rig.update = (...args) => {
        v.__update(...args);
        v.rig.armR.mesh.visible = v.rig.armL.mesh.visible = showArms;
        root.updateMatrixWorld(true);
        const at = root.localToWorld(root.position.clone().set(...t));
        const from = root.localToWorld(root.position.clone().set(...e));
        cam.fov = f;
        cam.updateProjectionMatrix();
        cam.up.set(0, 1, 0);
        if (u) cam.up.copy(root.localToWorld(root.position.clone().set(...u)).sub(root.localToWorld(root.position.clone().set(0, 0, 0)))).normalize();
        cam.position.copy(from);
        cam.lookAt(at);
        cam.updateMatrixWorld();
      };
    }, [eye, target, fov, up ?? null, arms, charge]);
    await step(0.5);
    await shot(name);
  };
  const inside = async () => {
    await page.evaluate(() => {
      const v = window.__vm;
      if (!v.__update) return;
      v.rig.update = v.__update;
      const cam = v.ctx.render.viewCamera;
      cam.fov = v.__fov;
      cam.up.set(0, 1, 0);
      cam.position.set(0, 0, 0);
      cam.rotation.set(0, 0, 0);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      v.rig.setCharge(0);
    });
    await step(0.3);
  };
  // The hands, close, from outside. The hall is dim: look at these brightened (a finger through steel must show).
  if (want('extra') || want('hands')) {
    for (const [name, cam] of [['x-hand-right', 'handR'], ['x-hand-right2', 'handR2'], ['x-hand-left', 'handL'], ['x-hand-left2', 'handL2'], ['x-hand-left3', 'handL3'], ['x-hand-top', 'handTop']]) {
      await outside(name, cam, { arms: true });
    }
  }
  await inside();

  if (want('studio')) {
    await page.evaluate(async mods => {
      const view = window.__vm;
      const { GunStage } = await import('/src/ui/backdrop/gunstage.ts');
      const stage = new GunStage({ ...view.ctx, viewmodel: view.rig });
      stage.active = true;
      window.__stage = stage;
      const show = (id, list) => {
        stage.show(id, new Set(list));
        stage.update(0);
        stage.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
        stage.camera.zoom = 1.5;
        stage.camera.updateProjectionMatrix();
        stage.turntable.rotation.set(0, Math.PI / 2, 0);
        view.ctx.render.render();
      };
      window.__show = show;
      show('auger', mods);
    }, MODS);
    await shot('10-studio');
    if (process.env.AUGER_REF) {
      for (const id of ['sabot', 'autocannon']) {
        await page.evaluate(gun => window.__show(gun, []), id);
        await shot(`x-studio-${id}`);
      }
      await page.evaluate(mods => window.__show('auger', mods), MODS);
    }
    if (want('extra')) {
      for (const [name, yaw, pitch] of [['studio-right', -Math.PI / 2, 0], ['studio-quarter', Math.PI / 2 - 0.75, 0.3], ['studio-top', Math.PI / 2, 1.2]]) {
        await page.evaluate(([y, x]) => { window.__stage.turntable.rotation.set(x, y, 0); window.__vm.ctx.render.render(); }, [yaw, pitch]);
        await shot(`x-${name}`);
      }
    }
  }

  // The turntable views: the same sandbox's inspect page (its own bright studio), the model dressed as it rests.
  // aim(yaw, pitch, distance, focus x, y, z); a long lens from 4.4 m, so the side views are near to flat.
  const turns = [
    ['03-left', 'left', 90, 0, 4.4, 0, 0.02, MID, 20],
    ['04-right', 'right', -90, 0, 4.4, 0, 0.02, MID, 20],
    ['05-top', 'top', 90, 89.9, 4.4, 0, 0.02, MID, 20],
    ['06-quarter', 'quarter', 152, 14, 3.0, 0, 0.03, -0.62, 30],
    ['07-muzzle', 'muzzle', 118, 10, 1.1, 0, 0.045, -1.47, 20],
    ['08-magazine', 'magazine', 62, 24, 1.5, -0.1, 0.05, -0.02, 20],
  ];
  const extras = [
    ['x-rear-right', -40, 12, 1.6, 0.02, 0.04, 0.2, 24],
    ['x-rear-left', 40, 14, 1.8, -0.05, 0.06, 0.1, 24],
    ['x-sights', 70, 30, 1.2, SIGHT_X, 0.13, -0.03, 20],
    ['x-butt', -100, 4, 1.6, 0, 0.02, 0.3, 22],
    ['x-under', 110, -40, 2.2, 0, 0, -0.25, 24],
    ['x-front', 178, 4, 2.6, 0, 0.02, -0.8, 14],
    ['x-collar', -95, 6, 1.5, 0, 0.04, -0.56, 20],
    ['x-receiver-right', -90, 0, 2.0, 0, 0.03, 0.1, 20],
    ['x-receiver-left', 90, 0, 2.0, 0, 0.03, 0.05, 20],
  ];
  if (turns.some(t => want(t[1])) || want('extra')) {
    const url = new URL(page.url());
    await page.goto(`${url.origin}/?sandbox=viewmodels&view=inspect&weapon=auger&mods=${MODS.join(',')}`);
    await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
    canvas = true;
    await page.evaluate(() => {
      const r = window.__vm.rig.ctx.render;
      r.renderer.setPixelRatio(2);
      r.renderer.setSize(innerWidth, innerHeight, false);
      r.viewScene.background.set(0x8a9099);
    });
    await helpers.sleep(1500);
    const turn = async (name, yaw, pitch, dist, fx, fy, fz, fov, down) => {
      await page.evaluate(([y, x, d, a, b, c, f, legs]) => {
        const v = window.__vm;
        const cam = v.rig.ctx.render.viewCamera;
        cam.fov = f;
        cam.updateProjectionMatrix();
        const P = v.rig.allDefs.auger.model.parts;
        P.bipod.rotation.x = legs ? 0 : Math.PI / 2;
        P.legL.rotation.z = legs ? -0.5 : 0;
        P.legR.rotation.z = legs ? 0.5 : 0;
        v.aim(y, x, d, a, b, c);
      }, [yaw, pitch, dist, fx, fy, fz, fov, !!down]);
      await helpers.sleep(300);
      await shot(name);
    };
    for (const [name, key, ...rest] of turns) if (want(key)) await turn(name, ...rest);
    if (want('extra')) {
      await turn('x-left-bipod', 90, 0, 4.4, 0, 0.02, MID, 20, true);
      await turn('x-right-bipod', -90, 0, 4.4, 0, 0.02, MID, 20, true);
      await turn('x-top-bipod', 90, 89.9, 4.4, 0, 0.02, MID, 20, true);
      await turn('x-bipod-down', 140, 6, 1.7, 0, -0.06, -0.5, 24, true);
      for (const [name, ...rest] of extras) await turn(name, ...rest);
    }
  }

  // The contact sheet: the ten fixed views, 2 rows of 5, each 720 wide.
  const order = ['01-hip', '02-aim', '03-left', '04-right', '05-top', '06-quarter', '07-muzzle', '08-magazine', '09-reload', '10-studio'];
  let sheet = null;
  if (order.every(name => files[name])) {
    const tiles = order.map(name => {
      const png = PNG.sync.read(readFileSync(files[name]));
      return shrink({ width: png.width, height: png.height, data: new Uint8Array(png.data) }, 720);
    });
    const gap = 6;
    const tw = tiles[0].width, th = tiles[0].height;
    const out = new PNG({ width: tw * 5 + gap * 4, height: th * 2 + gap });
    out.data.fill(24);
    tiles.forEach((tile, i) => {
      const ox = (i % 5) * (tw + gap), oy = Math.floor(i / 5) * (th + gap);
      for (let y = 0; y < tile.height; y++) out.data.set(tile.data.subarray(y * tile.width * 4, (y + 1) * tile.width * 4), ((oy + y) * out.width + ox) * 4);
    });
    sheet = join(helpers.outDir, MODS.length ? `sheet-${MODS.join('+')}.png` : 'sheet.png');
    writeFileSync(sheet, PNG.sync.write(out));
  }
  return page.evaluate(([s, mods]) => {
    const model = window.__vm.rig.allDefs.auger.model;
    return { sheet: s, mods, dpr: devicePixelRatio, triangles: model.triangles, draws: model.draws };
  }, [sheet, MODS]);
}
