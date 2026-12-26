// The Distraint Frame's own HUD on the Test Range, in the cab and the chase view. FRAME_HUD picks the scenes (all by default):
//   log      the left screen under a full radio log (and the co-op chat box)
//   threat   a real rocketeer locks the Frame from behind, the side and ahead, then its missile flies
//   ammo     the ammo notice for an arm and a shoulder
// FRAME_VIEW is cab, chase or both. The missile creeps on between two shots, so give `threat` one view a run for its missile pictures.
// FRAME_SIZES=1 adds four other window shapes to `log`; FRAME_SIDE (behind, side, ahead) keeps `threat` to one side.
//   node tools/shot.mjs --port 5278 --url "/?map=range&frame=1" --script tools/scripts/frame-hud.mjs --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/frame-hud/x.png
const SCENES = (process.env.FRAME_HUD ?? 'log,ammo,threat').split(',');
const VIEWS = (process.env.FRAME_VIEW ?? 'cab,chase').split(',');
const SIZES = process.env.FRAME_SIZES === '1' ? [[1600, 900], [2560, 1080], [1024, 768], [960, 540]] : [];

export default async function frameHud(page, h) {
  const ready = () => page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing' && window.__op2.ctx.progression.frame?.occupied);
  for (let i = 0; i < 240 && !(await ready()); i++) await h.sleep(500);
  await page.mouse.click(300, 400);
  await h.sleep(5500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    window.seat = () => ctx.progression.callInsManager.seats.seat;
    window.V = ctx.player.position.constructor;
    window.F = () => ctx.progression.frame;
    window.view = third => window.F().setThirdPerson(third);
    window.fillLog = () => {
      const say = [
        // The four longest lines the game has (chatter/lines.json).
        ['Whitcombe', 'Within fourteen metres, sir, discipline is absolute. Beyond that, I cannot vouch for the paperwork.'],
        ['Whitcombe', 'You were not required to brief them, Lieutenant. Give him room and let him work the shortest line.'],
        ['Sgt. Okafor', "Expected fail-safe venting. Keep the hostile's eyes to his front; he will not turn back for repairs."],
        ['Lt. Hargreave', 'Item Nine lost a limb and his back shutters popped open — flank him before the hostile gets behind him!'],
      ];
      for (const [speaker, text] of say) ctx.events.emit('comms:line', { text, speaker, squad: speaker, kind: 'walker', enemy: null, tier: 0, priority: 5, at: new window.V(0, 1, -10) });
    };
  });
  const out = {};
  for (const view of VIEWS) {
    await page.evaluate(third => window.view(third), view === 'chase');
    await h.sleep(700);
    if (SCENES.includes('log')) {
      await page.evaluate(() => {
        window.fillLog();
        if (!document.querySelector('.cq-chat')) {
          const chat = document.createElement('input');
          chat.className = 'cq-chat';
          chat.value = 'rocketeer on the roof behind you';
          const kills = document.createElement('div');
          kills.className = 'cq-kills';
          kills.innerHTML = '<div class="cq-kill"><span class="cq-kill-who">KESTREL</span><span class="cq-kill-what">Elite Rocketeer</span></div>'.repeat(5);
          document.querySelector('.hud').append(chat, kills);
        }
      });
      await h.sleep(500);
      out[view] = await page.evaluate(() => {
        const box = q => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
        return { w: innerWidth, h: innerHeight, comms: box('.comms'), chat: box('.cq-chat'), hull: box('.gn-fhull'), arms: box('.gn-arms'), feed: box('.feed'), minimap: box('.minimap') };
      });
      await h.shot(`log-${view}`);
      // The other window shapes, at one pixel a point.
      for (const [w, hh] of SIZES) {
        await page.setViewportSize({ width: w, height: hh });
        await page.evaluate(() => window.fillLog());
        await h.sleep(900);
        await h.shot(`log-${view}-${w}x${hh}`);
      }
      if (SIZES.length) await page.setViewportSize({ width: 1440, height: 900 });
    }
    if (SCENES.includes('ammo')) {
      await page.evaluate(() => window.F().guns.fitShoulders(['shoulderGatling']));
      for (const [key, name] of [['2', 'arm'], ['3', 'shoulder']]) {
        await h.press(key, 60);
        // The headless page is slow: hold the notice still for its picture.
        await page.waitForFunction(() => window.F().guns.loaded.left > 0, null, { timeout: 8000 });
        await page.evaluate(() => { window.F().guns.loaded.left = 60; });
        await h.sleep(400);
        out[`${view}-${name}`] = await page.evaluate(() => document.querySelector('.gn-loaded').innerText);
        await h.shot(`ammo-${view}-${name}`);
        await page.evaluate(() => { window.F().guns.loaded.left = 0; });
        await h.sleep(300);
        out[`${view}-${name}-gone`] = await page.evaluate(() => getComputedStyle(document.querySelector('.gn-loaded')).display);
      }
    }
  }
  if (SCENES.includes('threat')) Object.assign(out, await threats(page, h));
  return out;
}

/** A rocketeer the game itself picks to hunt the Frame (`AntiAir.pick`), from three sides, in both views. */
async function threats(page, h) {
  const out = {};
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.ft-mark')].filter(e => e.style.display !== 'none').map(e => `${e.className} ${e.innerText} ${e.style.transform}`));
  for (const [side, x, z] of [['behind', 6, 34], ['side', 34, 2], ['ahead', 4, -34]]) {
    if (process.env.FRAME_SIDE && process.env.FRAME_SIDE !== side) continue;
    await page.evaluate(([x, z]) => {
      const { ctx } = window.__op2;
      ctx.enemies.killAll('lab');
      const f = window.F(), s = window.seat(), aa = ctx.progression.callInsManager.antiAir;
      const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
      window.__lab.spawner.place('rocketeer', new window.V(f.walker.feet.x + x * c + z * n, 0, f.walker.feet.z - x * n + z * c), 'off');
      window.aa = aa;
      aa.rest = 0;
    }, [x, z]);
    const freezeWhen = (missile, timeout) => page.waitForFunction(missile => {
      if (!window.aa.hunts.some(t => missile ? t.missile?.age > 0.35 : !t.missile)) return false;
      window.__op2.ctx.time.pushScale('frame_hud_shot', 0.0001);
      return true;
    }, missile, { timeout, polling: 'raf' });
    await freezeWhen(false, 20000);
    // Stop the world in the frame that has the lock (then the missile), for a picture from each seat of the same instant.
    const both = async what => {
      for (const view of VIEWS) {
        await page.evaluate(third => window.view(third), view === 'chase');
        await h.sleep(500);
        out[`${side}-${what}-${view}`] = await marks();
        await h.shot(`threat-${side}-${what}-${view}`);
      }
      await page.evaluate(() => window.__op2.ctx.time.popScale('frame_hud_shot'));
    };
    await both('lock');
    await freezeWhen(true, 30000);
    await both('missile');
    await page.waitForFunction(() => window.aa.hunts.length === 0, null, { timeout: 30000 });
    await h.sleep(300);
    out[`${side}-after`] = await marks();
  }
  return out;
}
