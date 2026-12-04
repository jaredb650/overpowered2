// Executions, live (build plan section 4.1, spec section 11): the real game in Endless Humans on the Kill House. A soldier is
// made to give up (as the morale code does it), the player stands 1.6 m off facing him, and the F key is HELD through the real
// input path: logs the kind played, the counts (enemy:executed, captives.executed), the witnesses' morale drop, the reward,
// and that F with no target in reach kicks on the press.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" --wait 0 --timeout 300 \
//     --script tools/scripts/executions-live.mjs --out tools/out/executions/a-core/live.png
const wait = ms => new Promise(r => setTimeout(r, ms));

export default async function executionsLive(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.length ?? 0) >= 3)) break;
    await wait(1000);
  }
  await wait(2000);
  const setup = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const p = ctx.player;
    p.maxHealth = 100;
    p.health = 40;
    // His friends are fighting: the player is kept alive for the proof (a parked player is untouchable anyway).
    p.modifiers.invulnerable = true;
    p.armor = 20;
    const log = { events: [], kicks: [] };
    for (const name of ['execution:start', 'execution:kill', 'execution:end', 'enemy:executed', 'enemy:killed']) {
      ctx.events.on(name, e => log.events.push({ name, t: +ctx.time.elapsed.toFixed(3), kind: e.kind ?? e.damage?.source ?? e.kill?.damage?.source ?? null }));
    }
    const kick = ctx.viewmodel.kick.bind(ctx.viewmodel);
    ctx.viewmodel.kick = (move, s) => { log.kicks.push({ move, t: +ctx.time.elapsed.toFixed(3), frame: window.__live.frame }); kick(move, s); };
    window.__live = { log, frame: 0 };
    const count = () => { window.__live.frame++; requestAnimationFrame(count); };
    requestAnimationFrame(count);
    // The man: a fighting soldier with friends near him. He gives up, as the morale code makes a man give up.
    const s = o.soldiers.find(x => x.fighting && x.e.alive && o.soldiers.some(y => y !== x && y.fighting && y.e.position.distanceTo(x.e.position) < 14))
      ?? o.soldiers.find(x => x.fighting && x.e.alive);
    s.squad.leave(s);
    s.fate = 'surrender';
    o.onSurrender(s);
    const witnesses = o.soldiers.filter(y => y !== s && y.fighting && y.e.position.distanceTo(s.e.position) < 14);
    window.__live.s = s;
    window.__live.witnesses = witnesses.map(w => ({ w, before: w.morale, fear: w.rankDef.fear }));
    // Stand 1.6 m in front of him, facing him.
    const V = p.position.constructor;
    const dir = new V(Math.sin(s.e.yaw), 0, Math.cos(s.e.yaw));
    const at = s.e.position.clone().addScaledVector(dir, 1.6);
    p.teleport(at, Math.atan2(-(s.e.position.x - at.x), -(s.e.position.z - at.z)));
    p.pitch = -0.3;
    return { victim: s.callsign, witnesses: witnesses.length, executedBefore: o.captives.executed };
  });
  // Let him kneel and the look find him.
  let focused = false;
  for (let i = 0; i < 40 && !focused; i++) {
    await wait(250);
    focused = await page.evaluate(() => {
      const { ctx } = window.__op2;
      const s = window.__live.s;
      // Hold him where he knelt and keep the player looking at him while the AI settles.
      const p = ctx.player;
      const d = s.e.center.clone().sub(p.eye);
      p.yaw = Math.atan2(-d.x, -d.z);
      p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      return ctx.enemies.outpost.executions.focused === s && p.state === 'ground';
    });
  }
  // A few frames more on his feet, so the press is not a landing's dive kick.
  await wait(300);
  const atPress = await page.evaluate(() => ({ state: window.__op2.ctx.player.state, focused: window.__op2.ctx.enemies.outpost.executions.focused === window.__live.s }));
  const before = await page.evaluate(() => ({ health: window.__op2.ctx.player.health, armour: window.__op2.ctx.player.armor }));
  await page.screenshot({ path: process.env.LIVE_PROMPT ?? 'tools/out/executions/a-core/live-prompt.png' });
  // Hold F for 0.6 s through the real keyboard.
  await page.keyboard.down('KeyF');
  await wait(600);
  await page.keyboard.up('KeyF');
  await wait(2500);
  const after = await page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    return {
      alive: window.__live.s.e.alive,
      executed: o.captives.executed,
      events: window.__live.log.events,
      kicksDuringHold: window.__live.log.kicks.length,
      health: ctx.player.health,
      armour: ctx.player.armor,
      metrics: o.executions.readMetrics(),
      witnesses: window.__live.witnesses.map(x => ({ drop: +(x.before - x.w.morale).toFixed(2), expected: +(27 * x.fear).toFixed(2), alive: x.w.e.alive })),
    };
  });
  // F with no target in reach: up in the air above the room, nobody near: the kick starts on the press.
  const noTarget = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    const o = ctx.enemies.outpost;
    let far = null;
    for (const sp of ctx.world.playerSpawns ?? []) {
      if (o.soldiers.every(x => x.e.position.distanceTo(sp.position) > 6)) { far = sp.position; break; }
    }
    if (far) p.teleport(far, 0);
    window.__live.log.kicks.length = 0;
    return { moved: !!far };
  });
  await wait(800);
  const pressFrame = await page.evaluate(() => window.__live.frame);
  await page.keyboard.down('KeyF');
  await wait(200);
  await page.keyboard.up('KeyF');
  await wait(300);
  const kick = await page.evaluate(() => window.__live.log.kicks.slice());
  return {
    setup, focused, atPress, before, after,
    reward: { health: +(after.health - before.health).toFixed(1), armour: +(after.armour - before.armour).toFixed(1) },
    noTarget: { ...noTarget, pressFrame, kicks: kick, framesAfterPress: kick[0] ? kick[0].frame - pressFrame : null },
  };
}
