// The AUGER's review media: one trigger for tools/sheet.mjs (videos), tools/shot.mjs (stills) and tools/clip.mjs (sound clips) on
// the Test Range (`/?map=range`). Troopers placed with AI off as in auger-live.mjs; AUGER_FILM picks the scene:
//   file     a file of five Troopers from 10 m, one shot at the first one's chest; outside camera off the lane's side
//   wall     the piercing gallery's 1 m wall, three men 1.5 m behind it; camera in the bay behind the wall, on its open -Z side (AUGER_MODS=augerScab for Scab)
//   scab     Scab rounds fitted: the gallery's 0.3 m panel wall, three men behind it, camera in the bay behind
//   limb     a Trooper shot in the thigh at t 0, a second one beside him shot in the chest at 1.0 s; side camera
//   crack    a file of three with men 0.8 and 1.6 m either side of the line; high camera
//   hip | aim | scope | bipod   first-person stills with Troopers ahead (scope fits augerScope and aims; bipod fits augerBipod, at
//            the hip, braced by standing still)
//   shots    (clip.mjs) three Troopers, the `during` export fires one shot at each, 0.9 s apart
//   reload   (clip.mjs) the magazine emptied in setup, the `during` export reloads
// AUGER_MODS=a,b fits more mods. Shots planned during a video are timed in the page (its frame clock), so a frozen clock steps them.
//
//   AUGER_FILM=file node tools/sheet.mjs --port 5342 --url "/?map=range" --script tools/scripts/auger-film.mjs \
//     --frames 150 --every 16 --pick 12 --w 1440 --h 900 --out tools/out/review/auger/file.png --video tools/out/review/auger/file.mp4
//   AUGER_FILM=aim node tools/shot.mjs --port 5342 --url "/?map=range" --script tools/scripts/auger-film.mjs --dpr 2 --w 1440 --h 900 \
//     --wait 1000 --out tools/out/review/auger/aim.png
//   AUGER_FILM=shots node tools/clip.mjs --port 5342 --url "/?map=range" --script tools/scripts/auger-film.mjs --seconds 3.5 ...
const FILM = process.env.AUGER_FILM ?? 'file';
const MODS = (process.env.AUGER_MODS ?? '').split(',').filter(Boolean);
const LANE_X = -30;
const LANE_Z = 15;

export default async function augerFilm(page, h) {
  for (let i = 0; i < 480; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  const mods = [...MODS];
  if (FILM === 'scope') mods.push('augerScope');
  if (FILM === 'bipod') mods.push('augerBipod');
  await page.evaluate(({ mods, LANE_X, LANE_Z }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    Object.assign(lab.settings, { ai: 'off', overlay: false });
    lab.changed();
    ctx.audio.setVolumes?.(0.8, 1, 0);
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const w = ctx.weapons;
    w.give('auger');
    w.switchTo('auger');
    for (const id of [...w.fitted]) if (id.startsWith('auger')) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    const V = ctx.player.position.constructor;
    window.__men = [];
    const F = window.__F = {
      V,
      place(x, z) { const e = lab.spawner.place('trooper', new V(x, 0, z), 'off'); window.__men.push(e); return e; },
      at(d, side = 0) { return F.place(LANE_X + d, LANE_Z + side); },
      /** Stands the player at (x, z) looking at (tx, ty, tz). */
      look(x, z, tx, ty, tz) {
        const P = ctx.player;
        P.teleport(new V(x, 0.1, z), 0);
        P.velocity.set(0, 0, 0);
        const dx = tx - P.eye.x, dy = ty - P.eye.y, dz = tz - P.eye.z;
        P.yaw = Math.atan2(-dx, -dz);
        P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      },
      bone(i, b, c) {
        const e = window.__men[i];
        const a = e.char.bones[b].getWorldPosition(new V());
        if (c !== undefined) a.lerp(e.char.bones[c].getWorldPosition(new V()), 0.5);
        return a;
      },
      /** An outside camera: set after the game's own camera each frame; hides the gun, the arms and the HUD. */
      cam(px, py, pz, tx, ty, tz, fov = 50) {
        const r = ctx.render;
        r.viewScene.visible = false;
        const ui = document.getElementById('ui');
        if (ui) ui.style.visibility = 'hidden';
        const up = ctx.camera.update?.bind(ctx.camera);
        ctx.camera.update = () => {
          up?.();
          const c = r.camera;
          c.position.set(px, py, pz);
          c.lookAt(tx, ty, tz);
          c.fov = fov;
          c.updateProjectionMatrix();
          c.updateMatrixWorld();
        };
      },
      /** Shots planned on the page's own frame clock: [ms after the call, () => aim point [x, z, tx, ty, tz]]. */
      plan(list) {
        const t0 = performance.now();
        let i = 0, down = -1;
        const tick = () => {
          const t = performance.now() - t0;
          if (down >= 0 && t >= down + 40) { ctx.input.simulate('fire', false); down = -1; i++; }
          else if (down < 0 && i < list.length && t >= list[i][0]) {
            F.look(...list[i][1]());
            ctx.input.simulate('fire', true);
            down = t;
          }
          if (i < list.length) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },
    };
  }, { mods, LANE_X, LANE_Z });

  const ev = (fn, arg) => page.evaluate(fn, arg);
  const L = { LANE_X, LANE_Z };
  switch (FILM) {
    case 'file': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        for (let k = 0; k < 5; k++) F.at(10 + k * 0.9);
        F.look(LANE_X, LANE_Z, LANE_X + 10, 1.25, LANE_Z);
        F.cam(LANE_X + 10.4, 1.9, LANE_Z + 5.2, LANE_X + 12.2, 1.0, LANE_Z, 50);
      }, L);
      await h.sleep(900);
      await ev(({ LANE_X, LANE_Z }) => window.__F.plan([[0, () => [LANE_X, LANE_Z, LANE_X + 10, 1.25, LANE_Z]]]), L);
      break;
    }
    case 'wall': {
      // lab/range.ts GALLERY: the 1 m wall's near face at x 14, men at x 16.5, z 21..23; the shooter at x 11.
      await ev(() => {
        const F = window.__F;
        for (const z of [21, 22, 23]) F.place(16.5, z);
        F.look(11, 22, 16.5, 1.25, 22);
        F.cam(18.1, 2.1, 15.6, 15.6, 1.1, 22, 58);
      });
      await h.sleep(900);
      await ev(() => window.__F.plan([[0, () => [11, 22, 16.5, 1.25, 22]]]));
      break;
    }
    case 'scab': {
      // Scab rounds scab only walls up to 0.6 m: the gallery's first wall (0.3 m panel, near face x 6), men at x 7.8.
      if (!MODS.includes('augerScab')) await ev(() => { const w = window.__op2.ctx.weapons; w.grantMod('augerScab'); w.fitMod('augerScab', true); });
      await ev(() => {
        const F = window.__F;
        for (const z of [21, 22, 23]) F.place(7.8, z);
        F.look(3, 22, 7.8, 1.25, 22);
        F.cam(9.7, 2.1, 15.8, 6.6, 1.1, 22, 58);
      });
      await h.sleep(900);
      await ev(() => window.__F.plan([[0, () => [3, 22, 7.8, 1.25, 22]]]));
      break;
    }
    case 'limb': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        F.at(10, 0);
        F.at(10, 2.2);
        F.cam(LANE_X + 8.2, 1.7, LANE_Z - 4.2, LANE_X + 10.6, 0.9, LANE_Z + 1.1, 55);
      }, L);
      await h.sleep(800);
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        F.look(LANE_X, LANE_Z, LANE_X + 10, 1.2, LANE_Z);
        const chest = [LANE_X + 10, 1.25, LANE_Z + 2.2];
        F.plan([[0, () => { const a = F.bone(0, 11, 12); return [LANE_X, LANE_Z, a.x, a.y, a.z]; }], [1000, () => [LANE_X, LANE_Z, ...chest]]]);
      }, L);
      break;
    }
    case 'crack': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        for (let k = 0; k < 3; k++) F.at(10 + k * 0.9);
        for (const dx of [0.8, -0.8, 1.6, -1.6]) F.at(10.9, dx);
        F.look(LANE_X, LANE_Z, LANE_X + 10, 1.25, LANE_Z);
        F.cam(LANE_X + 9.0, 4.2, LANE_Z + 5.5, LANE_X + 11.2, 0.9, LANE_Z, 50);
      }, L);
      await h.sleep(900);
      await ev(({ LANE_X, LANE_Z }) => window.__F.plan([[0, () => [LANE_X, LANE_Z, LANE_X + 10, 1.25, LANE_Z]]]), L);
      break;
    }
    case 'hip': case 'aim': case 'scope': case 'bipod': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        F.at(14, -1.2); F.at(16, 1.0); F.at(19, -0.2); F.at(24, 2.0);
        F.look(LANE_X, LANE_Z, LANE_X + 16, 1.4, LANE_Z);
      }, L);
      await h.sleep(1500);
      if (FILM !== 'hip' && FILM !== 'bipod') {
        await ev(() => window.__op2.ctx.input.simulate('aim', true));
        await h.sleep(1500);
      }
      break;
    }
    case 'shots': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        F.at(12, -1.5); F.at(13, 0); F.at(12, 1.5);
        F.look(LANE_X, LANE_Z, LANE_X + 12, 1.25, LANE_Z - 1.5);
      }, L);
      await h.sleep(1500);
      break;
    }
    case 'reload': {
      await ev(({ LANE_X, LANE_Z }) => {
        const F = window.__F;
        F.at(14, -1.2); F.at(16, 1.0);
        F.look(LANE_X, LANE_Z, LANE_X + 16, 1.4, LANE_Z);
        window.__op2.ctx.weapons.slots.auger.ammo.mag = 0;
      }, L);
      await h.sleep(1500);
      break;
    }
    default: throw new Error(`AUGER_FILM ${FILM}?`);
  }
  return { film: FILM, mods };
}

/** clip.mjs's trigger: three shots (`shots`) or the reload (`reload`). */
export async function during(page) {
  if (FILM === 'reload') {
    await page.evaluate(() => window.__op2.ctx.input.simulate('reload', true));
    await new Promise(r => setTimeout(r, 150));
    await page.evaluate(() => window.__op2.ctx.input.simulate('reload', false));
    return { reload: true };
  }
  await page.evaluate(({ LANE_X, LANE_Z }) => window.__F.plan([
    [0, () => [LANE_X, LANE_Z, LANE_X + 12, 1.25, LANE_Z - 1.5]],
    [900, () => [LANE_X, LANE_Z, LANE_X + 13, 1.25, LANE_Z]],
    [1800, () => [LANE_X, LANE_Z, LANE_X + 12, 1.25, LANE_Z + 1.5]],
  ]), { LANE_X, LANE_Z });
  return { shots: 3 };
}
