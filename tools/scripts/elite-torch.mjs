// Elites at night on the Test Range under the player's own weapon light (frozen clock): the way they are met in play.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/elite-torch.mjs --dpr 2 \
//     --w 1440 --h 900 --timeout 400 --out tools/out/<you>/torch.png
//
// ELITE_TORCH="id[+adaptation...]@distance,side;..." places other men (side is metres to the player's right).
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 7 });

const DEFAULT = 'elite_trooper@3.6,-1.15;elite_riot@6.4,-0.4;elite_brute@6.2,1.7;elite_advisor@4.2,0.85';

export default async function eliteTorch(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const men = (process.env.ELITE_TORCH ?? DEFAULT).split(';').filter(Boolean).map(s => {
    const [who, at] = s.split('@');
    const [id, ...adapt] = who.split('+');
    const [distance, side] = at.split(',').map(Number);
    return { id, adapt, distance, side };
  });
  const out = await page.evaluate(async list => {
    const { ctx } = window.__op2;
    window.__lab.settings.overlay = false;
    window.__lab.changed();
    const { setEliteAdaptation } = await import('/src/characters/elite/kit.ts');
    await ctx.enemies.preloadElite?.();
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.pitch = -0.1;
    const placed = list.map(({ id, adapt, distance, side }) => {
      const f = ctx.player.forward, at = ctx.player.position.clone();
      at.x += f.x * distance - f.z * side;
      at.z += f.z * distance + f.x * side;
      const e = window.__lab.spawner.place(id, at, 'off');
      if (!e) return { id, placed: false };
      e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
      e.char.root.rotation.y = e.yaw;
      for (const kind of adapt) setEliteAdaptation(e.char, kind, true);
      return { id, placed: true, adapt };
    });
    return { placed, weapon: ctx.weapons.current?.id ?? null, fitted: [...(ctx.weapons.fitted ?? [])] };
  }, men);
  await steady.frames(page, 90);
  await h.shot('torch');
  return out;
}
