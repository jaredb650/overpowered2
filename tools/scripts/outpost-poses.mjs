// Every soldier posture on one body, standing still, for looking at: a row for each thing he can be, from the front and from the side.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1" --dpr 2 --w 1440 --h 900 --script tools/scripts/outpost-poses.mjs --out tools/out/<you>/poses.png --wait 500 --timeout 120
//
// POSES_BODY=brute (any soldier's id) for another man. For motion, and for a man walking or firing: /?sandbox=soldiers.
const BODY = process.env.POSES_BODY ?? 'trooper';
const ROWS = {
  fighting: ['ready', 'guard', 'kneelFire', 'cover', 'peek', 'leanLeft', 'leanRight'],
  afraid: ['blindRight', 'blindOver', 'cower', 'cowerPlead', 'cowerHuddle', 'flee', 'breather'],
  wounded: ['limpLeft', 'limpKneelLeft', 'hunched', 'lung', 'dazed', 'tend', 'fleeHurtLeft'],
  out: ['handsUp', 'kneel', 'cuffed', 'drag', 'revive', 'floorFire', 'floorDying'],
};
const UNARMED = ['handsUp', 'kneel', 'cuffed', 'flee', 'fleeHurtLeft', 'breather', 'floorDying'];
const AIMED = ['ready', 'kneelFire', 'peek', 'leanLeft', 'leanRight', 'blindRight', 'blindOver', 'limpLeft', 'limpKneelLeft', 'hunched', 'lung', 'floorFire'];

export default async function poses(page, h) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 90000 });
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.update = () => {};
    ctx.player.modifiers.invulnerable = true;
    ctx.weapons.setHolstered(true);
    // Everything over the picture but the picture: the HUD, the speech boxes, the subtitles.
    ctx.render.renderer.domElement.id = 'the-picture';
    document.head.append(Object.assign(document.createElement('style'), { textContent: 'body *:not(#the-picture) { visibility: hidden !important }' }));
  });
  const out = {};
  for (const [name, row] of Object.entries(ROWS)) {
    out[name] = await page.evaluate(({ row, unarmed, aimed, body }) => {
      const { ctx } = window.__op2;
      const em = ctx.enemies;
      for (const e of [...em.alive]) em.withdraw(e);
      ctx.hud.showScreen?.('none');
      const at = ctx.player.position.clone();
      row.forEach((posture, i) => {
        at.set(-5.6 + i * (7.6 / (row.length - 1)), 0.05, -20.6);
        const e = em.spawn(body, at);
        e.behaviours = [];
        e.attacks = [];
        e.dummy = true;
        e.yaw = 0;
        e.mode = 'hold';
        e.face = 'lock';
        // The gun is up while his face is on the player; dummies do not turn, so the side view keeps its aim ahead of him.
        const anim = e.char.anim;
        const set = anim.setLocomotion.bind(anim);
        anim.setLocomotion = l => set({ ...l, aiming: aimed.includes(posture), aimYaw: 0, aimPitch: 0 });
        anim.setPosture(posture);
        if (unarmed.includes(posture)) {
          anim.disarm();
          for (const p of e.char.props) if (p.bone === 7 || p.bone === 10) p.object.visible = false;
        }
      });
      at.set(-1.8, 0.1, -15.6);
      ctx.player.teleport(at, 0);
      ctx.player.yaw = 0;
      ctx.player.pitch = -0.16;
      return em.alive.length;
    }, { row, unarmed: UNARMED, aimed: AIMED, body: BODY });
    await h.sleep(1400);
    await h.shot(`${name}-front`);
    // The same row and the same camera, every man turned side on: over half a second, for they are bodies with weight and one
    // spun round in a frame goes over.
    for (let i = 1; i <= 15; i++) {
      await page.evaluate(i => { for (const e of window.__op2.ctx.enemies.alive) e.yaw = (Math.PI / 2) * (i / 15); }, i);
      await h.sleep(35);
    }
    await h.sleep(900);
    await h.shot(`${name}-side`);
    // Whoever did not stay on his feet, by posture: nobody should have fallen.
    out[`${name} fell`] = await page.evaluate(row => window.__op2.ctx.enemies.alive.map((e, i) => (e.downed ? row[i] : '')).filter(Boolean), row);
  }
  return out;
}
