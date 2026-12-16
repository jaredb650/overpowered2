// Range trigger for tools/clip.mjs. Record three close contacts in sequence with a short pause between bursts.
export default async function setup(page, h) {
  await page.evaluate(() => {
    const { ctx } = window.__op2, lab = window.__lab;
    const V = ctx.player.eye.constructor;
    ctx.audio.setVolumes?.(0.75, 1, 0);
    lab.settings.overlay = false;
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.enemies.reset();
    ctx.weapons.give('smg');
    ctx.weapons.switchTo('smg');
    for (const x of [-1.32, 0, 1.32]) {
      const e = lab.spawner.place('trooper', new V(x, 0, 6.7), 'off');
      e.yaw = Math.atan2(-x, 2.3);
    }
    ctx.player.yaw = 0.52;
    ctx.player.pitch = -0.13;
    window.hitLog = [];
    ctx.events.on('enemy:hit', ({ result, damage }) => window.hitLog.push([damage.source, result.dealt, result.blocked]));
  });
  await h.sleep(1200);
}

export async function during(page, { sleep }) {
  const trigger = down => page.evaluate(v => window.__op2.ctx.input.simulate('fire', v), down);
  for (const [yaw, ms] of [[0.52, 225], [0, 260], [-0.52, 320]]) {
    await page.evaluate(async yaw => {
      const p = window.__op2.ctx.player;
      const start = performance.now(), from = p.yaw;
      while (true) {
        const t = Math.min(1, (performance.now() - start) / 260);
        p.yaw = from + (yaw - from) * (t * t * (3 - 2 * t));
        if (t >= 1) break;
        await new Promise(requestAnimationFrame);
      }
    }, yaw);
    await trigger(true);
    await sleep(ms);
    await trigger(false);
    await sleep(390);
  }
  return page.evaluate(() => ({ hits: window.hitLog, coat: window.__op2.ctx.viewmodel.weaponBlood('smg') }));
}
