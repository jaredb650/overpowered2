// node tools/clip.mjs --port <private> --url '/?map=range' --script tools/scripts/furrow-stance.mjs \
//   --no-click --seconds 6.5 --out tools/out/<task>/stance.mp4
// For anim sheet, use the same script and URL with FB_SHEET=1, --frames 100 --every 64.
import { setup } from './furrow-bayonet.mjs';

export default async function stance(page, h) {
  await page.keyboard.press('KeyI'); // Unlock audio without a trigger press.
  await setup(page, h, 'stab');
  await h.sleep(650);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    const V = p.position.constructor;
    const add = (x, z) => window.__lab.spawner.place('trooper', new V(x, 0, p.position.z - z), 'off');
    add(-1.3, 1.65);
    add(1.3, 1.65);
    add(0, 2.82);
    window.__fb.far = add(0, 6.6);
    p.pitch = -0.145;
    document.querySelector('.lab-hint')?.remove();
  });
  await h.sleep(1100);
  if (process.env.FB_SHEET) await during(page, h);
}

export async function during(page, h) {
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const w = ctx.weapons;
    const update = w.update.bind(w);
    let t = 0, last = '', fired = false;
    const steps = window.__fb.steps = [];
    const cues = [
      [0, 'reload', true], [0.5, 'reload', false],
      [0.8, 'fire', true], [0.87, 'fire', false],
      [1.12, 'fire', true], [1.19, 'fire', false],
      [1.49, 'fire', true], [1.56, 'fire', false],
      [2.42, 'aim', true], [2.55, 'aim', false],
      [2.76, 'fire', true], [2.86, 'fire', false],
      [4.08, 'reload', true], [4.53, 'reload', false],
    ];
    w.update = () => {
      t += ctx.time.playerDt;
      while (cues.length && t >= cues[0][0]) {
        const [, action, down] = cues.shift();
        ctx.input.simulate(action, down);
      }
      update();
      if (t >= 2.34 && !fired) {
        fired = true;
        const origin = window.__fb.far.center.clone();
        const velocity = ctx.player.eye.clone().sub(origin).normalize().multiplyScalar(40);
        ctx.combat.spawnProjectile({ origin, velocity, team: 'enemy', kind: 'bullet', source: 'trooper', damage: 5, tracer: 'enemy', lifetime: 1 });
      }
      const key = [w.ammoMode, w.bayonet.state, w.ammo().mag, w.bayonet.last.hit].join('/');
      if (last !== key) {
        steps.push([t.toFixed(2), key]);
        last = key;
      }
    };
  });
  if (process.env.FB_SHEET) return;
  await h.sleep(5800);
  return page.evaluate(() => window.__fb.steps);
}
