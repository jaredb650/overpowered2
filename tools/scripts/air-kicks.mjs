// Trigger for tools/sheet.mjs: one air kick on the Test Range, seen in first person. One trooper stands ahead with AI off;
// the player jumps, holds the move's key and presses F. Frames start right after the press.
//
//   AIRKICK=side node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/air-kicks.mjs \
//     --frames 150 --every 16 --pick 12 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/side.png --video tools/out/<you>/side.mp4
//
// AIRKICK = side (W held: flying side kick), knee (S held: flying knee), dive (no keys: dive kick). AIRKICK_FAR=<m> sets
// how far ahead the trooper stands (defaults: side 8, knee 2.6, dive 4.5). AIRKICK_WATCH=<s> watches his chest that long
// (default 1.5) and AIRKICK_MEASURE waits that long plus 0.1 s. AIRKICK_HEALTH=<n> sets his health (1: the kick kills him).
const MOVES = {
  side: { key: 'forward', far: 8, pitch: -0.06, lookUp: 0 },
  // The flying knee blasts him backward now (owner, 2026-12-05): no looking up after him.
  knee: { key: 'back', far: 2.6, pitch: -0.04, lookUp: 0 },
  dive: { key: null, far: 4.5, pitch: -0.06, lookUp: 0 },
};

export default async function airKicks(page, h) {
  const name = process.env.AIRKICK ?? 'side';
  const move = MOVES[name];
  if (!move) throw new Error(`AIRKICK must be one of ${Object.keys(MOVES).join(', ')}`);
  const far = Number(process.env.AIRKICK_FAR ?? move.far);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(({ far, pitch, lookUp, health }) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    // The range's own start, looking down the open floor.
    const start = ctx.player.position.clone();
    ctx.player.teleport(start, ctx.player.yaw);
    ctx.player.pitch = pitch;
    const fwd = ctx.player.forward.clone().setY(0).normalize();
    const at = start.clone().addScaledVector(fwd, far);
    window.airKick = { victim: lab.spawner.place('trooper', at, 'off'), log: [], hit: null };
    if (health > 0) window.airKick.victim.health = health;
    ctx.events.on('enemy:killed', k => { if (k.enemy === window.airKick.victim) window.airKick.killed = k.damage.source; });
    ctx.events.on('enemy:hit', e => {
      if (window.airKick.hit) return;
      window.airKick.hit = { source: e.damage.source, dir: e.damage.dir.toArray().map(n => +n.toFixed(2)), at: +ctx.time.elapsed.toFixed(3) };
    });
    // A player would look up to follow a man knocked into the air: ease the view up after the hit.
    if (lookUp > 0) {
      const follow = () => {
        if (window.airKick.hit && ctx.player.pitch < lookUp) ctx.player.pitch = Math.min(lookUp, ctx.player.pitch + 0.016);
        requestAnimationFrame(follow);
      };
      requestAnimationFrame(follow);
    }
  }, { far, pitch: move.pitch, lookUp: move.lookUp, health: Number(process.env.AIRKICK_HEALTH ?? 0) });
  await h.sleep(600);
  // Jump: off the floor and rising, as a jump would be, then the key and the kick.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.launch(new ctx.player.velocity.constructor(0, 6.5, 0));
  });
  await h.sleep(160);
  await page.evaluate(key => {
    const { ctx } = window.__op2;
    if (key) ctx.input.simulate(key, true);
    ctx.input.simulate('melee', true);
  }, move.key);
  await h.sleep(16);
  const atPress = await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.input.simulate('melee', false);
    const k = ctx.weapons.kicker;
    const v = window.airKick.victim;
    return {
      mode: k?.mode, magnet: !!k?.magnetTarget, grounded: ctx.player.grounded,
      dist: +Math.hypot(v.center.x - ctx.player.position.x, v.center.z - ctx.player.position.z).toFixed(2),
      dy: +(v.center.y - ctx.player.position.y).toFixed(2),
      vel: ctx.player.velocity.toArray().map(n => +n.toFixed(2)),
    };
  });
  // Watch the victim for the report: where his chest goes over the next 1.5 s (AIRKICK_WATCH).
  const watch = Number(process.env.AIRKICK_WATCH ?? 1.5);
  await page.evaluate(watch => {
    const { ctx } = window.__op2;
    window.airKick.watch = watch;
    const v = window.airKick.victim;
    // The chest bone (HumanoidBone.chest = 2) in the world, ragdoll or not.
    const chestOf = out => out.setFromMatrixPosition(v.char.bones[2].matrixWorld);
    const p0 = chestOf(v.center.clone());
    const chest = p0.clone();
    const t0 = ctx.time.elapsed;
    const track = () => {
      const t = ctx.time.elapsed - t0;
      if (t > window.airKick.watch) return;
      chestOf(chest);
      window.airKick.log.push({ t: +t.toFixed(2), rise: +(chest.y - p0.y).toFixed(2), away: +Math.hypot(chest.x - p0.x, chest.z - p0.z).toFixed(2), player: ctx.player.position.toArray().map(n => +n.toFixed(2)) });
      requestAnimationFrame(track);
    };
    requestAnimationFrame(track);
  }, watch);
  if (process.env.AIRKICK_MEASURE) {
    await h.sleep(watch * 1000 + 100);
    const after = await page.evaluate(() => ({ hit: window.airKick.hit, killed: window.airKick.killed ?? null, health: Math.round(window.airKick.victim.health), log: window.airKick.log.filter((_, i) => i % 8 === 0) }));
    return { move: name, far, atPress, ...after };
  }
  return { move: name, far, atPress };
}
