// The Harrow's builds on film, for tools/clip.mjs (the game's own sound), one build a run: from the hip, a reload with rounds left,
// aimed until it is empty, a reload from empty. On the Test Range, troopers with their AI off.
//
//   REEL_MODS=harrow9mm,harrowSd REEL_TITLE="MP5SD" REEL_SUB="9 mm · SD barrel" TMPDIR=/tmp node tools/clip.mjs --port <yours> \
//     --url "/?map=range&dev=1" --script tools/scripts/harrow-reel.mjs --seconds 1 --w 1600 --h 900 --out tools/out/<you>/mp5sd.mp4
//
// --seconds 1: the clip runs until `during` returns.
const MODS = (process.env.REEL_MODS ?? '').split(',').filter(Boolean);
const TITLE = process.env.REEL_TITLE ?? 'Harrow';
const SUB = process.env.REEL_SUB ?? '';

export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(400, 500);
  await h.sleep(300);
  const got = await page.evaluate(async ([mods, title, sub]) => {
    const { ctx } = window.__op2;
    ctx.audio.setVolumes(0.8, 1, 0);
    Object.assign(window.__lab.settings, { ai: 'off', overlay: false });
    window.__lab.changed();
    const cm = ctx.progression.callInsManager;
    ctx.progression.driveables?.clear?.();
    (cm?.emplacements?.clear ?? cm?.emplacements?.reset)?.call(cm.emplacements);
    const P = ctx.player;
    const V = P.eye.constructor;
    P.modifiers.invulnerable = true;
    P.teleport(new V(0, 0.1, 14), 0);
    P.velocity.set(0, 0, 0);
    const w = ctx.weapons;
    w.give('harrow');
    for (const m of [...w.fitted]) if (m === 'reddot' || m.startsWith('harrow')) w.fitMod(m, false);
    for (const m of mods) { w.grantMod(m); w.fitMod(m, true); }
    w.switchTo('harrow');
    w.refillMagazines();
    window.reelMen = [[-2.6, 9], [-0.9, 10.5], [0.9, 10], [2.7, 9.2]].map(([x, d]) => {
      const e = window.__lab.spawner.place('trooper', new V(x, 0, 14 - d), 'off');
      return { e, x, z: 14 - d };
    });
    const css = document.createElement('style');
    css.textContent = `.reel-off { display: none !important; }
      .xh-prompt { display: none !important; }
      #reel-cap { position: fixed; left: 48px; top: 40px; z-index: 99999; font: 700 44px/1.05 system-ui, sans-serif; color: #fff; text-shadow: 0 2px 12px #000a; }
      #reel-cap small { display: block; font: 500 20px/1.5 system-ui, sans-serif; color: #bcd0e2; margin-top: 6px; }
      #reel-do { position: fixed; right: 48px; top: 44px; z-index: 99999; font: 600 24px system-ui, sans-serif; color: #ffd27a; text-shadow: 0 2px 10px #000c; }`;
    document.head.append(css);
    const cap = document.createElement('div');
    cap.id = 'reel-cap';
    cap.textContent = title;
    const small = document.createElement('small');
    small.textContent = sub;
    cap.append(small);
    const now = document.createElement('div');
    now.id = 'reel-do';
    document.body.append(cap, now);
    // Only the crosshair stays of the screen's readouts: they lie over the gun.
    const hud = document.querySelector('.hud');
    for (const c of [...(hud?.children ?? []), ...(hud?.parentElement?.children ?? [])]) if (c !== hud && !c.classList.contains('xh')) c.classList.add('reel-off');
    if (ctx.bulletCam) ctx.bulletCam.enabled = false; // a last man's slow motion would hide the gun
    return { cam: ctx.bulletCam?.enabled, fitted: [...w.fitted].filter(m => m === 'reddot' || m.startsWith('harrow')), ammo: { ...w.ammo() }, hud: hud ? [...hud.children].map(c => c.className) : null };
  }, [MODS, TITLE, SUB]);
  await h.sleep(2500);
  return got;
}

export async function during(page) {
  return page.evaluate(async () => {
    const { ctx } = window.__op2;
    const w = ctx.weapons;
    const P = ctx.player;
    const say = t => { document.getElementById('reel-do').textContent = t; };
    const log = [];
    const t0 = performance.now();
    const gaps = [];
    let last = t0;
    let at = { yaw: 0, pitch: -0.02 };
    let live = true;
    const look = (x, z, y = 1.25) => {
      const dx = x - P.eye.x;
      const dz = z - P.eye.z;
      at = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(y - P.eye.y, Math.hypot(dx, dz)) };
    };
    // The hand on the mouse: eases to the target, and pulls the kick back down.
    const steer = () => {
      if (!live) return;
      const n = performance.now();
      gaps.push(n - last);
      const k = 1 - Math.exp(-(n - last) / 90);
      last = n;
      P.yaw += (at.yaw - P.yaw) * k;
      P.pitch += (at.pitch - P.pitch) * k;
      requestAnimationFrame(steer);
    };
    requestAnimationFrame(steer);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = async s => { const end = performance.now() + s * 1000; while (performance.now() < end) await frame(); };
    const until = async (f, s = 6) => { const end = performance.now() + s * 1000; while (!f() && performance.now() < end) await frame(); return f(); };
    const tap = async k => { ctx.input.simulate(k, true); await wait(0.06); ctx.input.simulate(k, false); };
    const mark = t => log.push([t, Math.round(performance.now() - t0) / 1000, w.ammo().mag]);
    const [a, b, c, d] = window.reelMen;
    look(0, 0, 1.45);
    await wait(0.7);

    say('Hip fire');
    mark('hip');
    look(a.x, a.z);
    await wait(0.25);
    ctx.input.simulate('fire', true);
    await wait(0.55);
    look(b.x, b.z);
    await wait(0.5);
    ctx.input.simulate('fire', false);
    await wait(0.3);

    say('Reload');
    mark('reload');
    look(0, 0, 1.45);
    const size = () => w.ammo().magSize ?? 0;
    await tap('reload');
    const had = w.ammo().mag;
    await until(() => w.ammo().mag > had);
    await until(() => !w.reloading);
    await wait(0.45);

    say('Aimed');
    mark('aim');
    look(c.x, c.z);
    await tap('aim');
    await wait(0.45);
    ctx.input.simulate('fire', true);
    const full = w.ammo().mag;
    await until(() => w.ammo().mag <= full * 0.55, 4);
    look(d.x, d.z);
    // The trigger is let go on the last round, so the reload below is the empty one and is seen from its start.
    await until(() => w.ammo().mag === 0, 6);
    ctx.input.simulate('fire', false);
    say('Reload from empty');
    mark('empty');
    if (w.aim > 0.5) await tap('aim');
    look(0, 0, 1.45);
    await wait(0.12);
    if (!w.reloading && w.ammo().mag === 0) await tap('reload');
    await until(() => w.ammo().mag > 0);
    await until(() => !w.reloading);
    mark('done');
    await wait(0.6);
    live = false;
    gaps.sort((x, y) => y - x);
    return { log, magSize: size(), seconds: (performance.now() - t0) / 1000, worst: gaps.slice(0, 4).map(Math.round), median: gaps[gaps.length >> 1] };
  });
}
