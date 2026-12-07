// The SPRIG's motion (docs/proposals/sprig.md, section 6). SPRIG_SET picks what it does.
//
// With tools/shot.mjs and the sandbox's manual clock: the slide's cycle in 4 ms steps, 14 tiles from 0 to 52 ms, seen from
// the left and close (tools/sheet.mjs steps 16 ms, too coarse for a 40 ms stroke):
//   SPRIG_SET=slide node tools/shot.mjs --port 5332 --dpr 2 --w 1440 --h 900 --wait 0 --timeout 300 --quiet \
//     --url "/?sandbox=viewmodels&manual=1&engine=1&weapon=sprig" --script tools/scripts/sprig-motion.mjs \
//     --out tools/out/sprig-model/pass1/slide.png
//   SPRIG_SET=slide-auto ...   the same strip in full auto (the slide never quite shuts), rounds 5 and 6 of a burst
//   SPRIG_SET=rack ...         the empty reload's second half as stills at fixed fractions of it (the hand-off from the magazine,
//                              the pinch, the pull, the slam, the way home). The top rows are the player's own view, the bottom
//                              rows the same moments from close behind the gun's left. SPRIG_AT=0.5,0.6,... picks the fractions.
//
// With tools/sheet.mjs, as the trigger of a motion sheet and its video:
//   SPRIG_SET=burst    fits the Auto Sear and fires 17 rounds, one every 0.05 s, the sear's level rising as the game's does
//   SPRIG_SET=burst33  the same with the 33-round magazine
//   SPRIG_SET=akimbo   two guns with the sear, 34 rounds, the hands taking turns
//   SPRIG_SET=shot     one shot            SPRIG_SET=shots  five, a pull every 0.4 s (for a video)
//   SPRIG_SET=lock     the last three rounds of a magazine: the slide locks open on the third
//   SPRIG_SET=reload   the reload from empty (1.15 s)     SPRIG_SET=swap   the reload with a round in (0.9 s)
//   SPRIG_SET=draw     the draw (0.14 s), twice
//   SPRIG_AIM=1 aims first; SPRIG_MODS=a,b fits those too; SPRIG_CAM=side looks at the gun from the left
//   SPRIG_SET=burst node tools/sheet.mjs --port 5332 --url "/?sandbox=viewmodels&engine=1&weapon=sprig" \
//     --script tools/scripts/sprig-motion.mjs --frames 90 --every 16 --pick 18 --w 1440 --h 900 \
//     --video tools/out/review/sprig/burst.mp4 --out tools/out/sprig-model/pass1/burst.png
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { crop, shrink, strip } from '../lib/image.mjs';

const SET = process.env.SPRIG_SET ?? 'shot';
const AIM = process.env.SPRIG_AIM === '1';
const MODS = (process.env.SPRIG_MODS ?? '').split(',').filter(Boolean);
const CAM = process.env.SPRIG_CAM ?? '';
// The viewmodel's own lights turned up to this (a black gun in a dark hall): for judging a strip, never for the owner's videos.
const LIGHT = Number(process.env.SPRIG_LIGHT ?? 0);

/** In the page: a full gun in the hands with `mods`, and the hooks the sets below use. */
function arm([mods, mag, size, aim, cam, light]) {
  const view = window.__vm;
  view.fakeWeapons.fitted = new Set(mods);
  view.fakeWeapons.searLevel = 0;
  view.ammo.magSize = size;
  view.ammo.mag = mag;
  view.rig.equip('knife', 0.01);
  view.rig.equip('sprig', 0.01);
  view.rig.setAkimbo(mods.includes('sprigAkimbo'));
  view.rig.setAim(aim ? 1 : 0);
  const update = view.__update ?? (view.__update = view.rig.update.bind(view.rig));
  // What runs before every frame of the rig: set by each set below.
  view.__each = null;
  view.rig.update = (...args) => {
    view.__each?.(view.ctx.time.playerDt);
    update(...args);
    if (light > 0) view.ctx.render.viewScene.traverse(o => { if (o.isDirectionalLight) o.intensity = light; });
    if (cam === 'side') {
      // From the left and a little above, close on the gun: the slide's travel side on.
      const camera = view.ctx.render.viewCamera;
      camera.position.set(-0.22, -0.06, -0.42);
      camera.lookAt(0.128, -0.1, -0.44);
      camera.updateMatrixWorld();
    }
  };
}

/**
 * In the page: fire `rounds`, one every `every` seconds of the game's clock. With `sear` each is a full-auto round (the rig's
 * recoil times 1.6) and the sear's level is kept as the game keeps it; without, each is a pull of the trigger.
 */
function burst([rounds, every, akimbo, sear]) {
  const view = window.__vm;
  let clock = 0;
  let next = 0.1;
  let fired = 0;
  let last = -1;
  let level = 0;
  view.__each = dt => {
    clock += dt;
    while (fired < rounds && clock >= next) {
      view.ammo.mag = Math.max(0, view.ammo.mag - 1);
      view.rig.fire(sear ? 1.6 : 1, akimbo && fired % 2 === 1);
      // The cone opens by a twelfth a round (src/weapons/sprig.ts: 0.0045 of 0.054).
      if (sear) level = Math.min(1, level + 1 / 12);
      fired++;
      last = clock;
      next += every;
    }
    // A tenth of a second after the last round it closes, full to rest in a quarter of a second.
    if (last >= 0 && clock - last > 0.1) level = Math.max(0, level - dt * 4.07);
    view.fakeWeapons.searLevel = level;
  };
}

/** In the page: start a reload of `seconds`, and fill the magazine when it ends, as the game does. */
function reload([seconds, fromEmpty, size]) {
  const view = window.__vm;
  let wait = 0.1;
  let started = false;
  view.__each = dt => {
    wait -= dt;
    if (!started && wait <= 0) { started = true; view.rig.reload(seconds, { fromEmpty }); return; }
    if (started && view.rig.a.reload < 0) view.ammo.mag = size;
  };
}

function tile(panels, cols) {
  const rows = [];
  for (let i = 0; i < panels.length; i += cols) rows.push(strip(panels.slice(i, i + cols), 4));
  const width = Math.max(...rows.map(r => r.width));
  const height = rows.reduce((sum, r) => sum + r.height + 4, 0);
  const png = new PNG({ width, height });
  png.data.fill(24);
  let top = 0;
  for (const r of rows) {
    for (let y = 0; y < r.height; y++) png.data.set(r.data.subarray(y * r.width * 4, (y + 1) * r.width * 4), ((top + y) * width) * 4);
    top += r.height + 4;
  }
  return PNG.sync.write(png);
}

/** The slide strip: 14 stills 4 ms apart, cropped to the gun, on one sheet. */
async function slideStrip(page, helpers, auto) {
  const size = MODS.includes('sprigMag') ? 33 : 17;
  await page.evaluate(arm, [auto ? ['sprigSear', ...MODS] : MODS, size, size, AIM, 'side', LIGHT || 9]);
  await page.evaluate(() => { window.__vm.ctx.render.renderer.setPixelRatio(2); window.__vm.step(0.6); });
  // One exact step of the clock and the rig: 4 ms is not a whole number of the sandbox's own 1/120 s steps.
  const tick = seconds => page.evaluate(dt => { const view = window.__vm; view.ctx.time.tick(dt); view.rig.update(); }, seconds);
  if (auto) {
    // Four rounds of a burst first, so the strip shows a round in the middle of one.
    await page.evaluate(() => { window.__vm.fakeWeapons.searLevel = 0.5; });
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => { window.__vm.ammo.mag--; window.__vm.rig.fire(1.6); });
      for (let k = 0; k < 10; k++) await tick(0.005);
    }
  }
  const panels = [];
  const numbers = [];
  await page.evaluate(strength => { window.__vm.ammo.mag--; window.__vm.rig.fire(strength); }, auto ? 1.6 : 1);
  for (let i = 0; i < 14; i++) {
    if (i > 0) await tick(0.004);
    // In full auto the next round comes at 50 ms, inside the strip.
    if (auto && i === 13) await page.evaluate(() => { window.__vm.ammo.mag--; window.__vm.rig.fire(1.6); });
    numbers.push(await page.evaluate(() => {
      const a = window.__vm.rig.a;
      return { ms: Math.round(a.sinceFire * 1000), slide: +a.parts.slide.position.z.toFixed(4) };
    }));
    await helpers.sleep(90);
    const file = await helpers.shot(`${String(i * 4).padStart(2, '0')}ms`);
    const png = PNG.sync.read(readFileSync(file));
    const whole = { width: png.width, height: png.height, data: new Uint8Array(png.data) };
    panels.push(shrink(crop(whole, { x: 560, y: 420, w: 1760, h: 1100 }), 560));
  }
  const sheet = tile(panels, 5);
  await page.setContent(`<body style="margin:0;background:#181a20"><img style="width:100vw;display:block" src="data:image/png;base64,${sheet.toString('base64')}"></body>`);
  await helpers.sleep(400);
  return { set: SET, numbers };
}

/** The rack strip: the empty reload stopped at each fraction in `RACK_AT`, in the player's view and from close by. */
const RACK_AT = (process.env.SPRIG_AT ?? '0.5,0.56,0.6,0.64,0.68,0.72,0.75,0.764,0.776,0.788,0.8,0.815,0.84,0.88,0.93,1').split(',').map(Number);
async function rackStrip(page, helpers) {
  const seconds = 1.15;
  const size = MODS.includes('sprigMag') ? 33 : 17;
  await page.evaluate(arm, [MODS, 0, size, AIM, '', LIGHT || 3]);
  await page.evaluate(() => { window.__vm.step(0.6); });
  await page.evaluate(s => { window.__vm.rig.reload(s, { fromEmpty: true }); }, seconds);
  // One exact step of the clock and the rig at a time, 4 ms: the fingers blend over time, so the clip is played, not jumped.
  const advance = (to, s) => page.evaluate(([goal, len]) => {
    const view = window.__vm;
    const a = view.rig.a;
    let guard = 0;
    while (a.reload >= 0 && a.reload < goal - 1e-6 && guard++ < 2000) {
      const left = (goal - a.reload) * len;
      view.ctx.time.tick(Math.min(0.004, Math.max(left, 0.0002)));
      view.rig.update();
    }
    return { p: +a.reload.toFixed(4), slide: +a.parts.slide.position.z.toFixed(4) };
  }, [to, s]);
  const read = file => { const png = PNG.sync.read(readFileSync(file)); return { width: png.width, height: png.height, data: new Uint8Array(png.data) }; };
  const own = [];
  const close = [];
  const numbers = [];
  for (const at of RACK_AT) {
    numbers.push(await advance(Math.min(at, 0.9995), seconds));
    await page.evaluate(() => {
      const camera = window.__vm.ctx.render.viewCamera;
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
      camera.updateMatrixWorld();
    });
    await helpers.sleep(90);
    const whole = read(await helpers.shot(`rack-${at}`));
    // The middle of the screen and down: where the gun is for the whole of the rack.
    own.push(shrink(crop(whole, { x: Math.round(whole.width * 0.2), y: Math.round(whole.height * 0.18), w: Math.round(whole.width * 0.66), h: Math.round(whole.height * 0.82) }), 640));
    await page.evaluate(() => {
      // From behind the gun's left and above it, close: the hand on the grooves.
      const view = window.__vm;
      const camera = view.ctx.render.viewCamera;
      const at = view.rig.allDefs.sprig.model.root.getWorldPosition(camera.position.clone());
      camera.position.set(at.x - 0.2, at.y + 0.12, at.z + 0.17);
      camera.lookAt(at.x, at.y + 0.02, at.z);
      camera.updateMatrixWorld();
    });
    await helpers.sleep(90);
    close.push(shrink(read(await helpers.shot(`rack-close-${at}`)), 640));
  }
  // Two sheets beside the stills, at their full size (the harness's own last picture is the first of them, shrunk to the page).
  const sheet = tile(own, 4);
  writeFileSync(join(helpers.outDir, 'rack-own.png'), sheet);
  writeFileSync(join(helpers.outDir, 'rack-close.png'), tile(close, 4));
  await page.setContent(`<body style="margin:0;background:#181a20"><img style="width:100vw;display:block" src="data:image/png;base64,${sheet.toString('base64')}"></body>`);
  await helpers.sleep(400);
  return { set: SET, at: RACK_AT, numbers };
}

export default async function sprigMotion(page, helpers) {
  await page.waitForFunction(() => !!window.__vm?.rig?.a, { timeout: 90000 });
  if (SET === 'slide' || SET === 'slide-auto') return slideStrip(page, helpers, SET === 'slide-auto');
  if (SET === 'rack') return rackStrip(page, helpers);

  const big = MODS.includes('sprigMag') || SET === 'burst33';
  const size = big ? 33 : 17;
  if (SET === 'burst' || SET === 'burst33' || SET === 'akimbo') {
    const akimbo = SET === 'akimbo';
    const mods = ['sprigSear', ...(big ? ['sprigMag'] : []), ...(akimbo ? ['sprigAkimbo'] : []), ...MODS];
    const rounds = akimbo ? size * 2 : size;
    await page.evaluate(arm, [mods, rounds, rounds, AIM, CAM, LIGHT]);
    await helpers.sleep(600);
    await page.evaluate(burst, [rounds, akimbo ? 0.025 : 0.05, akimbo, true]);
  } else if (SET === 'reload' || SET === 'swap') {
    const empty = SET === 'reload';
    await page.evaluate(arm, [MODS, empty ? 0 : 5, size, AIM, CAM, LIGHT]);
    await helpers.sleep(600);
    await page.evaluate(reload, [empty ? 1.15 : 0.9, empty, size]);
  } else if (SET === 'draw') {
    await page.evaluate(arm, [MODS, size, size, AIM, CAM, LIGHT]);
    await helpers.sleep(600);
    await page.evaluate(() => {
      const view = window.__vm;
      let clock = 0;
      let done = 0;
      view.__each = dt => { clock += dt; if (done < 2 && clock >= 0.1 + done * 1.1) { done++; view.rig.equip('sprig', 0.14); } };
    });
  } else if (SET === 'shots' || SET === 'lock') {
    // Pulls of the trigger 0.4 s apart: five from a full magazine, or the last three, the slide locking open on the third.
    const rounds = SET === 'lock' ? 3 : 5;
    await page.evaluate(arm, [MODS, SET === 'lock' ? 3 : size, size, AIM, CAM, LIGHT]);
    await helpers.sleep(600);
    await page.evaluate(burst, [rounds, 0.4, false, false]);
  } else {
    await page.evaluate(arm, [MODS, size, size, AIM, CAM, LIGHT]);
    await helpers.sleep(600);
    await page.evaluate(() => { const view = window.__vm; let wait = 0.1; let done = false; view.__each = dt => { wait -= dt; if (!done && wait <= 0) { done = true; view.ammo.mag--; view.rig.fire(1); } }; });
  }
  return { set: SET, mods: MODS };
}
