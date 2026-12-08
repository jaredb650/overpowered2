// The Elite bodies under the game's own damage on the Test Range (frozen clock): plates and helmet shot off, a limb and a
// head severed, a ragdoll, burning, bullet wounds, the adaptations worn, and the heavy's belt when he goes down.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/elite-gore.mjs --dpr 2 \
//     --w 1440 --h 900 --timeout 400 --out tools/out/<you>/gore.png
//
// Until the game has Elite enemy ids of its own, each man is a Trooper dressed as one (characters/elite/dress.ts) with
// the game's carrier and helmet plates fitted. ONLY=<scenario,...> runs some of them.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 11 });

export default async function eliteGore(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    window.dress = await import('/src/characters/elite/dress.ts');
    window.kit = await import('/src/characters/elite/kit.ts');
    window.armour = await import('/src/enemies/wounds/armour.ts');
    window.__lab.settings.overlay = false;
    window.__lab.changed();
    ctx.viewmodel.root.visible = false;
    await window.dress.preloadEliteModels(ctx);
    window.start = ctx.player.position.clone();
    window.startYaw = ctx.player.yaw;
    window.BONE = { chest: 2, head: 4, armL: 5, forearmL: 6, armR: 8, forearmR: 9, legL: 11, shinL: 12, legR: 14 };
    window.man = (id, o = {}) => {
      ctx.enemies.reset();
      window.__lab.spawner.clearBodies();
      ctx.player.teleport(window.start, window.startYaw);
      ctx.player.pitch = o.pitch ?? -0.12;
      const f = ctx.player.forward;
      const at = ctx.player.position.clone();
      const d = o.distance ?? 2.7;
      at.x += f.x * d;
      at.z += f.z * d;
      const e = window.__lab.spawner.place('trooper', at, 'off');
      if (!e) return 'no body';
      window.e = e;
      const parts = window.dress.dressElite(e, id, ctx);
      window.parts = parts;
      const plates = id === 'elite_riot' ? [window.armour.HELMET] : id === 'elite_warden' || id === 'elite_sniper' ? [window.armour.CARRIER] : [window.armour.CARRIER, window.armour.HELMET];
      ctx.enemies.fitPlates(e, plates);
      e.shield = id === 'elite_riot';
      e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z) + (o.turn ?? 0);
      e.char.root.rotation.y = e.yaw;
      return e.char.archetype;
    };
    window.hit = (region, type, amount, source, o = {}) => {
      const e = window.e;
      const bone = window.BONE[region];
      const point = e.char.bones[bone].getWorldPosition(ctx.player.eye.clone());
      if (region === 'head') point.y += 0.1;
      if (o.dy) point.y += o.dy;
      if (o.dx) point.x += o.dx;
      const dir = point.clone().sub(ctx.player.eye).normalize();
      point.addScaledVector(dir, -0.12);
      const res = ctx.enemies.applyDamage(e, { amount, type, point, dir, force: o.force ?? 4, source, region, bone, severMult: o.severMult, armorPiercing: o.ap });
      return { alive: e.alive, health: +e.health.toFixed(0), plates: e.plates.map(p => +p.hp.toFixed(0)), severed: [...e.char.severed], blocked: !!res?.blocked };
    };
  });
  const frames = n => steady.frames(page, n);
  const only = process.env.ONLY?.split(',');
  const out = {};
  const scenario = async (name, fn) => {
    if (only && !only.includes(name)) return;
    out[name] = [];
    await fn(r => out[name].push(r));
  };
  const make = async (id, o) => {
    const got = await page.evaluate(([i, opt]) => window.man(i, opt), [id, o ?? {}]);
    await frames(45);
    return got;
  };
  const hit = (...a) => page.evaluate(args => window.hit(...args), a);

  await scenario('plates', async log => {
    log(await make('elite_trooper', { distance: 2.1, pitch: -0.05 }));
    await h.shot('plates-0-whole');
    for (let i = 0; i < 12; i++) {
      const r = await hit('head', 'bullet', 14, 'smg');
      await frames(2);
      if (r.plates[1] <= 0) { log(r); break; }
    }
    await frames(8);
    await h.shot('plates-1-helmet-off');
    for (let i = 0; i < 14; i++) {
      const r = await hit('chest', 'bullet', 14, 'smg');
      await frames(2);
      if (r.plates[0] <= 0) { log(r); break; }
    }
    await frames(30);
    await h.shot('plates-2-carrier-off');
  });

  await scenario('sever', async log => {
    log(await make('elite_gunner', { distance: 2.5 }));
    log(await hit('armR', 'slash', 200, 'sword', { severMult: 4, force: 8 }));
    await frames(22);
    await h.shot('sever-arm');
    log(await hit('legL', 'slash', 200, 'sword', { severMult: 4, force: 8 }));
    await frames(60);
    await h.shot('sever-leg');
  });

  await scenario('head', async log => {
    log(await make('elite_smg', { distance: 2.2 }));
    await page.evaluate(() => { for (const p of window.e.plates) p.hp = 0; window.e.plates.length = 0; });
    log(await hit('head', 'slash', 500, 'sword', { severMult: 5, force: 10 }));
    await frames(24);
    await h.shot('head-off');
  });

  await scenario('ragdoll', async log => {
    log(await make('elite_lmg', { distance: 3.2 }));
    log(await hit('chest', 'explosive', 900, 'grenade', { force: 30 }));
    await frames(120);
    await h.shot('ragdoll');
  });

  await scenario('wounds', async log => {
    log(await make('elite_advisor', { distance: 1.8, pitch: -0.04 }));
    await page.evaluate(() => { for (const p of window.e.plates) { p.mesh.visible = false; p.hp = 0; } window.e.plates.length = 0; });
    for (const [region, dx, dy] of [['chest', -0.1, 0], ['chest', 0.09, -0.12], ['armL', 0, -0.1], ['legL', 0, -0.2], ['chest', 0.02, 0.06]]) {
      log(await hit(region, 'bullet', 22, 'ultramag', { dx, dy, force: 6 }));
      await frames(8);
    }
    await frames(40);
    await h.shot('wounds');
  });

  await scenario('burn', async log => {
    log(await make('elite_warden', { distance: 2.4 }));
    await page.evaluate(() => { window.e.char.setBurn(0.5); });
    await frames(6);
    await h.shot('burn-half');
    await page.evaluate(() => { const c = window.e.char; c.setBurn(1); c.setEmber(0.4); c.setBurnOpen?.(0.55); });
    await frames(10);
    await h.shot('burn-whole');
    log(await page.evaluate(() => window.e.char.burn));
  });

  await scenario('adapt', async log => {
    log(await make('elite_trooper', { distance: 2.6 }));
    await h.shot('adapt-0-plain');
    log(await page.evaluate(() => ['coating', 'extinguisher', 'flashVisor'].map(k => window.kit.setEliteAdaptation(window.e.char, k, true))));
    await frames(12);
    await h.shot('adapt-1-coat-can-shutter');
    await page.evaluate(() => { window.kit.setEliteAdaptation(window.e.char, 'flashVisor', false); window.kit.setEliteAdaptation(window.e.char, 'visorArmour', true); window.e.yaw += 0.8; window.e.char.root.rotation.y = window.e.yaw; });
    await frames(20);
    await h.shot('adapt-2-bolted-visor');
  });

  await scenario('shield', async log => {
    log(await make('elite_riot', { distance: 3.6 }));
    await h.shot('shield-0');
    log(await hit('chest', 'bullet', 30, 'smg'));
    await frames(6);
    await h.shot('shield-1-hit');
    await page.evaluate(() => { window.e.yaw += 1.2; window.e.char.root.rotation.y = window.e.yaw; });
    await frames(30);
    await h.shot('shield-2-side');
  });

  await scenario('heavy', async log => {
    log(await make('elite_brute', { distance: 3.4, turn: 0.7 }));
    await h.shot('heavy-0');
    log(await hit('head', 'slash', 5000, 'sword', { severMult: 5 }));
    log(await hit('chest', 'explosive', 5000, 'grenade', { force: 30 }));
    await frames(100);
    await h.shot('heavy-1-down');
    log(await page.evaluate(() => {
      const belt = window.e.char?.root?.getObjectByName?.('eliteBelt');
      return { belt: !!belt };
    }));
  });

  out.errors = await page.evaluate(() => window.__op2.errors?.length ?? null);
  return out;
}
