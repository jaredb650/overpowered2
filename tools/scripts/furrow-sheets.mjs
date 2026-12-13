// Triggers for tools/sheet.mjs motion sheets and videos M1–M6 of The Furrow (docs/proposals/furrow-rifle.md section 9).
// Selected by FS_DO: m1 | m2 | m3 | m4 | m5 | m6 | blade. Use blade for a full stance review (--frames 88 --every 48).
// FS_MODS="furrowLong,furrowScope" adds mods for scope-clearance runs.
//   FS_DO=m1 node tools/sheet.mjs --port 5291 --dpr 2 --w 1440 --h 900 \
//     --url "/?sandbox=viewmodels&engine=1&weapon=furrow" --until "!!window.__vm" \
//     --script tools/scripts/furrow-sheets.mjs --frames 70 --every 16 --pick 12 \
//     --video tools/out/furrow/model/m1.mp4 --out tools/out/furrow/model/m1.png
const DO = (process.env.FS_DO ?? 'm1').toLowerCase();
const EXTRA_MODS = (process.env.FS_MODS ?? '').split(',').filter(Boolean);

export default async function furrowSheets(page, helpers) {
  await page.waitForFunction(() => !!window.__vm, { timeout: 60000 });
  const mods = [...EXTRA_MODS];
  if (['m4', 'm5', 'blade'].includes(DO) && !mods.includes('furrowBayonet')) mods.push('furrowBayonet');

  await page.evaluate(([mode, fitted]) => {
    const v = window.__vm;
    v.ctx.render.renderer.setPixelRatio(2);
    v.fakeWeapons.fitted = new Set(fitted);
    v.fakeWeapons.bayonetUp = mode === 'm4' || mode === 'm5';
    v.fakeWeapons.fittedVersion = (v.fakeWeapons.fittedVersion ?? 0) + 1;
    v.ammo.magSize = 5;
    v.ammo.mag = mode === 'm2' ? 0 : mode === 'm3' ? 2 : 5;
    v.ammo.reserve = 25;
    v.rig.setAim(0);
    v.rig.setCharge(0);
    // Start settled on the Furrow (M6 re-equips with the 0.30 s draw right after settling).
    v.rig.equip('furrow', 0.01);
  }, [DO, mods]);

  // Let the initial settle finish before triggering the recorded move.
  await helpers.sleep(320);

  await page.evaluate(mode => {
    const v = window.__vm;
    const t0 = v.ctx.time.elapsed;
    if (mode === 'm1') {
      // As Weapons.ts does for a bolt gun fired from the hip: start the cycle, then the shot.
      v.rig.cycle();
      v.rig.fire(1);
    } else if (mode === 'm2') {
      v.ammo.mag = 0;
      v.rig.reload(1.9, { fromEmpty: true });
    } else if (mode === 'm3') {
      v.ammo.mag = 2;
      // Single rounds: 0.40 s bolt open + 3 × 0.36 s rounds + 0.40 s bolt shut = 1.88 s.
      v.rig.reload(1.88, { shells: 3, startFrac: 0.4 / 1.88, stepFrac: 0.36 / 1.88, fromEmpty: false });
    } else if (mode === 'm4') {
      // Wind-up ramped over 0.10 s, then bayonet stab (0.34 s).
      const origUpdate = v.rig.update.bind(v.rig);
      let swung = false;
      v.rig.update = (...args) => {
        const dt = v.ctx.time.elapsed - t0;
        if (dt < 0.10) {
          v.rig.setCharge(Math.max(0, dt / 0.35));
        } else if (!swung) {
          swung = true;
          v.rig.setCharge(0);
          v.rig.swing('stab', 0.34, 0.06 / 0.34, 0.10 / 0.35);
        }
        return origUpdate(...args);
      };
    } else if (mode === 'm5') {
      // Wind-up ramped to 1 over 0.35 s, brief hold (0.12 s), then lunge thrust and pull-back (0.48 s).
      const origUpdate = v.rig.update.bind(v.rig);
      let swung = false;
      v.rig.update = (...args) => {
        const dt = v.ctx.time.elapsed - t0;
        if (dt < 0.35) {
          v.rig.setCharge(Math.min(1, Math.max(0, dt / 0.35)));
        } else if (dt < 0.47) {
          v.rig.setCharge(1);
        } else if (!swung) {
          swung = true;
          v.rig.setCharge(0);
          v.rig.swing('heavy', 0.48, 0, 1);
        }
        return origUpdate(...args);
      };
    } else if (mode === 'blade') {
      const update = v.rig.update.bind(v.rig);
      const cues = [
        [0.40, 'stab', 0.34, 0.06, 0.06 / 0.35],
        [0.74, 'stab2', 0.29, 0.075, 0],
        [1.03, 'heavyThrust', 0.48, 0.15, 0],
        [1.76, 'parryWhiff', 0.36, 0, 0],
        [2.60, 'heavy', 0.48, 0, 1],
        [3.14, 'cleave', 0.42, 0.14, 0],
      ];
      v.rig.update = (...args) => {
        const t = v.ctx.time.elapsed - t0;
        v.fakeWeapons.bayonetUp = t < 3.76;
        // The opening tap starts loading before release. The two buffered taps
        // flow straight from the preceding recovery with no extra hold time.
        const held = t >= 0.34 && t < 0.40 ? t - 0.34 : t >= 2.20 && t < 2.60 ? t - 2.20 : 0;
        v.rig.setCharge(Math.min(1, held / 0.35));
        if (cues.length && t >= cues[0][0]) {
          const [, move, seconds, impact, charge] = cues.shift();
          v.rig.swing(move, seconds, impact / seconds, charge);
        }
        return update(...args);
      };
    } else if (mode === 'm6') {
      // Off another gun so the rig runs the full bring-up. Film it with a short window (--frames 40): it is 0.30 s.
      v.rig.equip('awl', 0.01);
      v.rig.equip('furrow', 0.30);
    } else {
      throw new Error(`unknown FS_DO=${mode}`);
    }
  }, DO);

  return { mode: DO, mods };
}
