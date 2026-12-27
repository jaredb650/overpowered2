// The Harrow's builds in the real game, on the range: each at the hip and aimed at a man.
//
//   node tools/shot.mjs --port 5291 --url "/?map=range" --script tools/scripts/harrow-live.mjs --dpr 2 --w 1440 --h 900 \
//     --wait 500 --timeout 240 --out tools/out/flat-top/live.png
//
// FLAT_SETS as in harrow-flat-top.mjs (`-` in front of a build leaves the Flat Top off); FLAT_ONLY=hip skips the aimed still.
// FLAT_REPEAT=12 takes that many stills of one frozen moment, to see whether anything flickers. FLAT_FAR is the man's distance, metres (25; 0 for no man). FLAT_FIRE=1 also shoots a still aimed, two frames after a round.
const sets = (process.env.FLAT_SETS ?? '|reddot|harrowHolo|harrowAcog|-|-reddot|harrowShort').split('|');
const far = Number(process.env.FLAT_FAR ?? 25);

export default async function flatTopLive(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(300, 400);
  await h.sleep(300);
  await page.evaluate(async dist => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    const frame = () => new Promise(r => requestAnimationFrame(r));
    P.modifiers.invulnerable = true;
    window.__lab.settings.overlay = false;
    window.flat = {
      async wait(s) {
        const end = ctx.time.playerElapsed + s;
        while (ctx.time.playerElapsed < end) await frame();
      },
      async aim(on) {
        if ((ctx.weapons.aim > 0.5) !== on) {
          ctx.input.simulate('aim', true);
          await this.wait(0.05);
          ctx.input.simulate('aim', false);
        }
        await this.wait(0.8);
      },
    };
    ctx.weapons.give('harrow');
    ctx.weapons.switchTo('harrow');
    P.teleport(new V(-29, 0.1, 4.7), -Math.PI / 2);
    P.pitch = -0.012;
    await window.flat.wait(1);
    const f = P.forward;
    if (dist > 0) window.__lab.spawner.place('trooper', new V(P.position.x + f.x * dist, P.position.y, P.position.z + f.z * dist), 'off');
    await window.flat.wait(1);
  }, far);
  const out = {};
  for (const set of sets) {
    const off = set.startsWith('-');
    const mods = set.replace(/^-/, '').split(',').filter(Boolean);
    const name = `${off ? 'before-' : ''}${mods.join('+') || 'irons'}`;
    out[name] = await page.evaluate(async list => {
      const w = window.__op2.ctx.weapons;
      for (const m of [...w.fitted]) if (m === 'reddot' || m.startsWith('harrow')) w.fitMod(m, false);
      for (const m of list) { w.grantMod(m); w.fitMod(m, true); }
      await window.flat.aim(false);
      return [...w.fitted].filter(m => m === 'reddot' || m.startsWith('harrow'));
    }, off ? mods : [...mods, 'harrowFlatTop']);
    await h.shot(`${name}-hip`);
    if (process.env.FLAT_REPEAT) {
      await page.evaluate(() => { window.__op2.ctx.time.paused = true; });
      for (let i = 0; i < Number(process.env.FLAT_REPEAT); i++) { await h.sleep(120); await h.shot(`${name}-r${i}`); }
      await page.evaluate(() => { window.__op2.ctx.time.paused = false; });
    }
    if (process.env.FLAT_ONLY === 'hip') continue;
    await page.evaluate(() => window.flat.aim(true));
    await h.shot(`${name}-ads`);
    if (process.env.FLAT_FIRE) {
      // Stopped two frames after a round leaves, so every build is seen at the same moment of its flash.
      await page.evaluate(async () => {
        const { ctx } = window.__op2;
        const frame = () => new Promise(r => requestAnimationFrame(r));
        const mag = ctx.weapons.ammo().mag;
        ctx.input.simulate('fire', true);
        while (ctx.weapons.ammo().mag === mag) await frame();
        ctx.input.simulate('fire', false);
        await frame();
        ctx.time.paused = true;
      });
      await h.sleep(200);
      await h.shot(`${name}-fire`);
      await page.evaluate(() => { window.__op2.ctx.time.paused = false; });
    }
    await page.evaluate(() => window.flat.aim(false));
  }
  return out;
}
