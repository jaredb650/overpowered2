// Visual look-check for sheathed katana parkour & off-hand animations on the Test Range.
//   OP2_NO_HMR=1 node tools/shot.mjs --port 5274 --url "/?map=range&dev=1" \
//     --script tools/scripts/katana-sheath-hands.mjs --w 1440 --h 900 --dpr 2 \
//     --wait 500 --timeout 240 --out tools/out/review/katana-sheath-hands/shot.png

function prelude() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const V = P.position.constructor;
  const input = ctx.input;
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const K = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'fire', 'grenade'];

  if (window.__lab) {
    Object.assign(window.__lab.settings, { ai: 'off', overlay: false });
    window.__lab.changed();
  }
  ctx.waves?.reset?.();
  for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
  P.modifiers.invulnerable = true;

  window.ks = {
    P, hook: null,
    release() { for (const k of K) input.simulate(k, false); },
    async place(x, y, z, yaw = 0, pitch = 0) {
      this.release();
      input.consumeLook();
      ctx.time.paused = false;
      P.teleport(new V(x, y, z), yaw);
      P.pitch = pitch;
      for (let i = 0; i < 10; i++) await frame();
    },
    async until(test, seconds = 3) {
      const end = ctx.time.playerElapsed + seconds;
      while (ctx.time.playerElapsed < end) {
        if (test()) return true;
        await frame();
      }
      return test();
    },
    async wait(seconds) {
      const end = ctx.time.playerElapsed + seconds;
      while (ctx.time.playerElapsed < end) await frame();
    },
    async tap(action) {
      input.simulate(action, true);
      await frame();
      await frame();
      input.simulate(action, false);
    },
    look(yaw, pitch = 0) {
      const s = P.sensitivity * P.lookScale;
      input.simulateLook(-yaw / s, -pitch / s);
    },
    freezeWhen(test, seconds = 3) {
      const end = ctx.time.playerElapsed + seconds;
      return new Promise(res => {
        this.hook = () => {
          const hit = test();
          if (!hit && ctx.time.playerElapsed < end) return;
          ctx.time.paused = true;
          this.hook = null;
          res(hit);
        };
      });
    },
    freezeAfter(seconds) {
      const at = ctx.time.playerElapsed + seconds;
      return this.freezeWhen(() => ctx.time.playerElapsed >= at, seconds + 1);
    },
    thaw() { ctx.time.paused = false; },
    async equipKatana(energy = false) {
      const w = ctx.weapons;
      w.give('sword');
      if (energy) w.grantMod('swordEnergy');
      if (w.fitted.has('swordEnergy') !== energy) w.fitMod('swordEnergy', energy);
      w.switchTo('sword');
      if (w.katanaSheath) w.katanaSheath.bloody = false;
      await this.wait(0.45);
    },
    info() {
      const m = P.moveAnim;
      const r = n => Math.round(n * 1000) / 1000;
      const eh = ctx.viewmodel.execHands;
      return {
        sheathState: ctx.weapons.katanaSheath?.state ?? null,
        wall: P.wallRunning,
        side: P.wallSide,
        mantling: P.mantling,
        sliding: P.sliding,
        swap: r(m.swap),
        handSide: m.handSide,
        handW: r(m.handW),
        endR: eh ? eh.endR.toArray().map(r) : null,
        endL: eh ? eh.endL.toArray().map(r) : null,
        posR: eh ? eh.R.position.toArray().map(r) : null,
        posL: eh ? eh.L.position.toArray().map(r) : null,
      };
    },
  };

  const update = ctx.camera.update.bind(ctx.camera);
  ctx.camera.update = () => {
    update();
    if (!ctx.time.paused) window.ks.hook?.();
  };
}

export default async function katanaSheathHands(page, h) {
  for (let i = 0; i < 180; i++) {
    const ok = await page.evaluate(() => {
      const g = window.__op2?.game;
      if (g?.state === 'paused') g.setState('playing');
      return !!window.__lab && g?.state === 'playing';
    }).catch(() => false);
    if (ok) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  await page.evaluate(prelude);
  await h.sleep(200);

  const report = {};
  const snap = async (name) => {
    await h.sleep(60);
    await h.shot(name);
    report[name] = await page.evaluate(() => window.ks.info());
    await page.evaluate(() => window.ks.thaw());
  };

  // 1. Hip idle (two-handed Iaido ready stance).
  await page.evaluate(async () => {
    await window.ks.place(0, 0.1, 4, 0, -0.04);
    await window.ks.equipKatana(false);
    await window.ks.freezeAfter(0.05);
  });
  await snap('01-hip-idle');

  // 2. Left wall-run: left hand on left wall, right hand grips mid-sheath with hilt up.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(-30.6, 0.1, 4.7, 0, -0.04);
    window.__op2.ctx.input.simulate('forward', true);
    await k.wait(0.2);
    k.look(0.32);
    await k.wait(0.05);
    await k.tap('jump');
    await k.until(() => k.P.wallRunning && k.P.wallSide < 0, 1.8);
    await k.freezeAfter(0.22);
  });
  await snap('02-wallrun-left');

  // 3. Right wall-run: right hand on right wall, left hand grips mid-sheath with hilt up.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(-29.0, 0.1, 4.7, 0, -0.04);
    window.__op2.ctx.input.simulate('forward', true);
    await k.wait(0.2);
    k.look(-0.32);
    await k.wait(0.05);
    await k.tap('jump');
    await k.until(() => k.P.wallRunning && k.P.wallSide > 0, 1.8);
    await k.freezeAfter(0.26);
  });
  await snap('03-wallrun-right');

  // 4. Mantle: left hand pulls over ledge, right hand holds mid-sheath upright.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(-30, 0.1, -6.5, 0, 0);
    window.__op2.ctx.input.simulate('forward', true);
    await k.until(() => k.P.position.z < -10.6, 2.0);
    await k.tap('jump');
    await k.freezeWhen(() => k.P.mantling && k.P.mantleProgress >= 0.35, 1.6);
  });
  await snap('04-mantle');

  // 5. Slide brace: left hand toward ground, right hand holds mid-sheath upright.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(0, 0.1, 9, 0, -0.05);
    window.__op2.ctx.input.simulate('forward', true);
    await k.wait(0.5);
    window.__op2.ctx.input.simulate('slide', true);
    await k.freezeAfter(0.14);
  });
  await snap('05-slide-brace');

  // 6. Off-hand frag grenade cooked in left hand, right hand holds mid-sheath upright.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(0, 0.1, 4, 0, -0.04);
    window.__op2.ctx.input.simulate('grenade', true);
    await k.freezeAfter(0.32);
  });
  await snap('06-grenade');
  await page.evaluate(async () => {
    window.__op2.ctx.viewmodel.cancelGrenade();
    window.__op2.ctx.input.simulate('grenade', false);
    await window.ks.wait(0.15);
  });

  // 7. Off-hand stim injection in left hand, right hand holds mid-sheath upright.
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(0, 0.1, 4, 0, -0.04);
    window.__op2.ctx.events.emit('stim:inject', {});
    await k.freezeAfter(0.22);
  });
  await snap('07-stim');
  await page.evaluate(() => window.ks.wait(0.8));

  // 8. Energy blade left wall-run (no sheath: unlit emitter hilt upright in right hand).
  await page.evaluate(async () => {
    const k = window.ks;
    await k.equipKatana(true);
    await k.place(-30.6, 0.1, 4.7, 0, -0.04);
    window.__op2.ctx.input.simulate('forward', true);
    await k.wait(0.2);
    k.look(0.32);
    await k.wait(0.05);
    await k.tap('jump');
    await k.until(() => k.P.wallRunning && k.P.wallSide < 0, 1.8);
    await k.freezeAfter(0.22);
  });
  await snap('08-energy-wallrun-left');

  // 9. Energy blade right wall-run (unlit emitter hilt upright in left hand).
  await page.evaluate(async () => {
    const k = window.ks;
    await k.place(-29.0, 0.1, 4.7, 0, -0.04);
    window.__op2.ctx.input.simulate('forward', true);
    await k.wait(0.2);
    k.look(-0.32);
    await k.wait(0.05);
    await k.tap('jump');
    await k.until(() => k.P.wallRunning && k.P.wallSide > 0, 1.8);
    await k.freezeAfter(0.26);
  });
  await snap('09-energy-wallrun-right');

  return report;
}
