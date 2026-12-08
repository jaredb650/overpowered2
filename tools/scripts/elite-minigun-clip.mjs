// The Elite Heavy Gunner spinning up and firing, for tools/clip.mjs (sound and picture). He starts turned well off the
// player, so the clip shows the gun being brought round at its slow rate through the spin-up, then the stream.
//
//   node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --w 1440 --h 900 --dpr 2 \
//     --script tools/scripts/elite-minigun-clip.mjs --seconds 5.5 --out <mp4>
export default async function (page) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 59; }
    document.head.insertAdjacentHTML('beforeend', '<style>.lab-hint,.cmd-box,.cmd-chips{display:none!important}</style>');
    ctx.enemies.killAll('lab');
    const V = ctx.player.position.constructor;
    // The south yard, as tools/scripts/elite-team-shot.mjs finds it.
    const p = new V(12, 0, 31);
    const spot = new V(7.4, 0, 31);
    // Looking a little to one side of him, so the player's own gun does not cover him.
    ctx.player.teleport(p.clone(), Math.atan2(-(spot.x - p.x), -(spot.z - p.z)) - 0.16);
    // A spare man out of sight behind the camera: an Elite who is the last enemy alive gives up.
    window.__lab.spawner.place('trooper', new V(24, 0, 31), 'off');
    const e = window.__lab.spawner.place('elite_brute', spot, 'on');
    const s = ctx.enemies.outpost.soldierOf(e);
    s.squad.directed = true;
    window.__gun = { e, s, attacks: e.attacks };
    e.attacks = [];
    // Turned off the player: the slow swing is part of what to see.
    e.yaw = Math.atan2(p.x - spot.x, p.z - spot.z) + 1.15;
    window.__gun.hold = setInterval(() => { e.face = 'lock'; e.mode = 'hold'; }, 15);
  });
  await sleep(1200);
}

export async function during(page) {
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const { e, s, attacks, hold } = window.__gun;
    clearInterval(hold);
    s.sees = true;
    s.exposed = true;
    s.squad.adopt(ctx.player.position, ctx.time.elapsed);
    e.attacks = attacks.filter(a => a.name === 'eliteMinigun');
    e.attackReadyAt = 0;
    e.thinkAt = 0;
  });
}
