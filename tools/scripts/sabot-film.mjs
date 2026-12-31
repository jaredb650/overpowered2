// The Sabot's review media and live checks on the Test Range (`/?map=range`), one trigger for tools/shot.mjs (stills), tools/sheet.mjs
// (frames, videos) and tools/clip.mjs (sound). Troopers stand with AI off. SABOT_FILM picks the scene, SABOT_MODS=a,b fits mods:
//   scope   three men ahead, the glass up (std, sabotLong or sabotReader by SABOT_MODS); SABOT_SHOT=<ms> fires that long after
//   wall    the piercing gallery's 1 m wall with men behind it, the glass up from in front
//   file    a file of five from 10 m, one shot, camera off the side
//   through the 1 m wall from the men's side, one shot
//   fan     six men spread either side of the line (the steering fins and the accelerator's wake), high camera
//   side    one man at 16 m, the camera beside the dart's path (tracer, petals)
//   hip     first person, one shot from the hip at a man 14 m out
// What happened to the men comes back as `men` (alive, health, burning, downed).
//
//   SABOT_FILM=scope SABOT_MODS=sabotLong node tools/shot.mjs --port 5391 --url "/?map=range&autostart=1" --script tools/scripts/sabot-film.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 1000 --out tools/out/<you>/long.png
const FILM = process.env.SABOT_FILM ?? 'scope';
const MODS = (process.env.SABOT_MODS ?? '').split(',').filter(Boolean);
const SHOT = Number(process.env.SABOT_SHOT ?? -1);
const LANE_X = -30;
const LANE_Z = 15;

export default async function sabotFilm(page, h) {
  for (let i = 0; i < 480; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  const mods = [...MODS];
  await page.evaluate(({ mods, LANE_X, LANE_Z }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    Object.assign(lab.settings, { ai: 'off', overlay: false });
    lab.changed();
    ctx.audio.setVolumes?.(0.8, 1, 0);
    ctx.player.modifiers.invulnerable = true;
    if (ctx.bulletCam) ctx.bulletCam.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const w = ctx.weapons;
    w.give('sabot');
    w.switchTo('sabot');
    for (const id of [...w.fitted]) if ((id.startsWith('sabot') || id === 'raufoss')) w.fitMod(id, false);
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
  const L = { LANE_X, LANE_Z, SHOT };
  const aim = on => ev(v => window.__op2.ctx.input.simulate('aim', v), on);
  const fire = async () => { await ev(() => window.__op2.ctx.input.simulate('fire', true)); await h.sleep(40); await ev(() => window.__op2.ctx.input.simulate('fire', false)); };
  if (FILM === 'scope' || FILM === 'hip') {
    await ev(({ LANE_X, LANE_Z }) => {
      const F = window.__F;
      F.at(FILM_D(), 0); F.at(26, 1.6); F.at(34, -2.2);
      F.look(LANE_X, LANE_Z, LANE_X + FILM_D(), 1.45, LANE_Z);
      function FILM_D() { return 20; }
    }, L);
  } else if (FILM === 'wall') {
    await ev(() => { const F = window.__F; for (const z of [20.6, 22, 23.2]) F.place(16.5, z); F.look(6, 22, 16.5, 1.35, 22); });
  } else if (FILM === 'file') {
    await ev(({ LANE_X, LANE_Z }) => {
      const F = window.__F;
      for (let k = 0; k < 5; k++) F.at(10 + k * 0.9);
      F.look(LANE_X, LANE_Z, LANE_X + 10, 1.25, LANE_Z);
      F.cam(LANE_X + 10.4, 1.9, LANE_Z + 5.2, LANE_X + 12.2, 1.0, LANE_Z, 50);
    }, L);
  } else if (FILM === 'through') {
    await ev(() => { const F = window.__F; for (const z of [21, 22, 23]) F.place(16.5, z); F.look(11, 22, 16.5, 1.25, 22); F.cam(18.1, 2.1, 15.6, 15.6, 1.1, 22, 58); });
  } else if (FILM === 'fan') {
    await ev(({ LANE_X, LANE_Z }) => {
      const F = window.__F;
      F.at(10, 0); F.at(14, 1.3); F.at(17, -1.2); F.at(21, 1.5); F.at(25, -1.4); F.at(29, 0.9);
      F.look(LANE_X, LANE_Z, LANE_X + 10, 1.3, LANE_Z);
      F.cam(LANE_X + 8, 5.4, LANE_Z + 8.5, LANE_X + 18, 0.8, LANE_Z, 58);
    }, L);
  }
  if (FILM === 'side') await ev(({ LANE_X, LANE_Z }) => {
    const F = window.__F;
    F.at(16, 0);
    F.look(LANE_X, LANE_Z, LANE_X + 16, 1.3, LANE_Z);
    F.cam(LANE_X + 6, 1.9, LANE_Z + 7, LANE_X + 7.5, 1.35, LANE_Z, 62);
  }, L);
  if (process.env.SABOT_SET === '1') await ev(() => { const t = document.querySelector('#ui'); if (t) for (const e of document.querySelectorAll('.lab-hint, .lab-tip')) e.style.display = 'none'; });
  await h.sleep(1200);
  if (FILM === 'scope' || FILM === 'wall') { await aim(true); await h.sleep(60); if (process.env.SABOT_HOLD !== '1') await aim(false); await h.sleep(1100); }
  if (process.env.SABOT_SET === '1') return { fitted: await ev(() => [...window.__op2.ctx.weapons.fitted]) };
  if (SHOT >= 0 || !['scope', 'wall', 'hip'].includes(FILM)) {
    await fire();
    await h.sleep(Math.max(SHOT, 0));
    if (SHOT >= 0) { await h.shot('shot'); }
    await h.sleep(900);
  }
  return ev(() => ({
    fitted: [...window.__op2.ctx.weapons.fitted], reader: { ...window.__op2.ctx.weapons.reader },
    men: window.__men.map(e => ({ alive: e.alive, hp: Math.round(e.health), burning: +e.burning.toFixed(1), downed: !!e.downed })),
  }));
}

/** For tools/clip.mjs (SABOT_SET=1). SABOT_DO=dump empties the clip and lets it reload; else one shot, SABOT_SHOTS of them. */
export async function during(page) {
  return page.evaluate(async ([dump, shots]) => {
    const i = window.__op2.ctx.input, w = ms => new Promise(r => setTimeout(r, ms));
    await w(350);
    for (let n = 0; n < (dump ? 5 : shots); n++) { i.simulate('fire', true); await w(45); i.simulate('fire', false); await w(dump ? 480 : 700); }
    return { gun: window.__op2.ctx.weapons.current };
  }, [process.env.SABOT_DO === 'dump', Number(process.env.SABOT_SHOTS ?? 1)]);
}
