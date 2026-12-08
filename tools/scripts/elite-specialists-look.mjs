// Close-up pictures of the five Elite specialists (docs/notes/elite-specialists.md): each stood still in the Kill House
// yard, shot from the front and from behind, beside an ordinary Elite Rifleman for comparison.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --w 800 --h 900 --dpr 2 \
//     --script tools/scripts/elite-specialists-look.mjs --out tools/out/<you>/look.png
//
// Writes look-<name>-front.png and look-<name>-back.png beside --out.
import { stage } from './elite-survival-stage.mjs';

export default async function (page, helpers) {
  const { sleep, shot } = helpers;
  await stage(page, helpers);
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '.hud, .lab-hint, .cmd, .comms, .bubble, .bubbles { display: none !important; }';
    document.head.append(style);
  });
  const only = process.env.SPEC_ONLY?.split(',') ?? ['rifleman', 'preacher', 'director', 'emplacement', 'panoptic', 'twins'];
  for (const kind of only) {
    await page.evaluate(kind => {
      const { ctx } = window.__op2;
      ctx.enemies.killAll('lab');
      window.__lab.spawner.clearBodies();
      window.__spare();
      const at = window.__stage.at(0, 9);
      const men = kind === 'rifleman' ? [window.__lab.spawner.place('elite_trooper', at, 'off')] : window.__lab.spawner.eliteSpecialist(kind, 'off', at);
      for (const e of men) e.yaw = Math.atan2(window.__stage.p.x - e.position.x, window.__stage.p.z - e.position.z);
      window.__men = men;
      const wide = men.length > 1 ? 1.35 : 1;
      window.__view([0.75 * wide, 9 - 3.1 * wide, 1.75], [0, 9, 1.3]);
    }, kind);
    await sleep(1800);
    // The men cleared before him drop kits and ammo, which would stand in front of the picture.
    await page.evaluate(() => window.__op2.ctx.progression.pickupsManager?.clear());
    await sleep(100);
    await shot(`${kind}-front`);
    await page.evaluate(() => {
      const wide = window.__men.length > 1 ? 1.35 : 1;
      window.__view([-0.9 * wide, 9 + 3.0 * wide, 1.9], [0, 9, 1.3]);
    });
    await sleep(500);
    await page.evaluate(() => window.__op2.ctx.progression.pickupsManager?.clear());
    await sleep(100);
    await shot(`${kind}-back`);
  }
  return only;
}
