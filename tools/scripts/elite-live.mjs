// The real Elite enemies on the Test Range (frozen clock): every unit id spawned through the game, its body, plates and
// moving parts read back; the Heavy Gunner and the Bulwark left to fight so the minigun spins up and the pistol fires
// through the shield's window.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/elite-live.mjs --dpr 2 \
//     --w 1440 --h 900 --timeout 400 --out tools/out/<you>/live.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 5 });

const IDS = ['elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot', 'elite_warden', 'elite_flamer', 'elite_advisor'];

export default async function eliteLive(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    window.__lab.settings.overlay = false;
    window.__lab.changed();
    await ctx.enemies.preloadElite?.();
    window.start = ctx.player.position.clone();
    window.startYaw = ctx.player.yaw;
    window.put = (id, distance, side, ai = 'off') => {
      const f = ctx.player.forward, at = ctx.player.position.clone();
      at.x += f.x * distance - f.z * side;
      at.z += f.z * distance + f.x * side;
      const e = window.__lab.spawner.place(id, at, ai);
      if (!e) return null;
      e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
      e.char.root.rotation.y = e.yaw;
      return e;
    };
    window.clearAll = () => {
      ctx.enemies.reset();
      window.__lab.spawner.clearBodies();
      ctx.player.teleport(window.start, window.startYaw);
      ctx.player.pitch = -0.08;
    };
  });
  const frames = n => steady.frames(page, n);
  const out = {};

  out.units = await page.evaluate(ids => {
    window.clearAll();
    return ids.map((id, i) => {
      const e = window.put(id, 6 + (i % 2) * 2.2, (i - 5) * 1.15);
      if (!e) return { id, spawned: false };
      return {
        id,
        body: e.char.archetype,
        hp: Math.round(e.maxHealth),
        plates: e.plates.map(p => `${p.spec.regions[0]}:${p.mesh.name}${p.worn ? '(worn)' : ''}`),
        spinner: e.eliteBody?.rig.spinner?.name ?? null,
        wings: e.eliteBody?.rig.wings?.length ?? 0,
        muzzle: !!e.char.muzzle,
      };
    });
  }, IDS);
  await page.evaluate(() => { window.__op2.ctx.viewmodel.root.visible = false; });
  await frames(90);
  await h.shot('all');

  // The Heavy Gunner left to fight, invulnerable player: the barrels come up before the first round.
  await page.evaluate(() => {
    window.clearAll();
    window.__lab.settings.god = true;
    window.__lab.changed?.();
    window.e = window.put('elite_brute', 9, 1.4, 'on');
  });
  out.brute = [];
  for (let i = 0; i < 16; i++) {
    await frames(18);
    out.brute.push(await page.evaluate(() => {
      const e = window.e;
      return { spin: +(e.eliteBody?.spin ?? -1).toFixed(2), turned: +(e.eliteBody?.rig.spinner?.rotation.z ?? 0).toFixed(2), attack: e.attack?.name ?? null, phase: e.attackPhase };
    }));
    if (i === 5) await h.shot('brute-fight-a');
    if (i === 9) await h.shot('brute-fight-b');
  }

  await page.evaluate(() => {
    window.clearAll();
    window.e = window.put('elite_riot', 8, 0.6, 'on');
  });
  out.riot = [];
  for (let i = 0; i < 10; i++) {
    await frames(24);
    out.riot.push(await page.evaluate(() => {
      const e = window.e;
      return { fold: +(e.eliteBody?.fold ?? -1).toFixed(2), attack: e.attack?.name ?? null, shield: e.shield, dist: +e.position.distanceTo(window.__op2.ctx.player.position).toFixed(1) };
    }));
    if (i === 3 || i === 8) await h.shot(`riot-fight-${i}`);
  }
  return out;
}
