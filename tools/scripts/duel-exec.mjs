// One swordsman put on his knees in front of the player on the Test Range, and executed (docs/notes/duelists.md):
//   WHO=retainer BLADE=sword SCENE=katanaBehead node tools/shot.mjs --port <PORT> --url "/?map=range" --script tools/scripts/duel-exec.mjs --out tools/out/<job>/exec.png
const env = (k, d) => process.env[k] ?? d;
const O = { who: env('WHO', 'retainer'), blade: env('BLADE', 'sword'), scene: env('SCENE', '') };
const EVERY = Number(env('EVERY', '260')), SHOTS = Number(env('SHOTS', '10'));
export default async function exec(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(async O => {
    const lab = window.__lab, { ctx } = window.__op2, P = ctx.player, V = P.position.constructor;
    await ctx.characters.load(['ot_retainer', 'ot_incumbent']);
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 4), 0);
    lab.draw(O.blade);
    const d = (window.__d = lab.spawner.duelist(O.who, 'on', new V(0, 0, 2.1)));
    if (O.scene) (await import('/src/enemies/outpost/executions/index.ts')).EXEC_LAB.force = O.scene;
    window.__events = [];
    ctx.events.on('execution:start', e => window.__events.push(`start ${e.kind}`));
    ctx.events.on('enemy:killed', e => window.__events.push(`killed ${e.source ?? ''}`));
    d.fencer.state = 'stalk';
    d.fencer.unsettle(1000);
  }, O);
  await h.sleep(1100);
  const at = await page.evaluate(() => {
    const { ctx } = window.__op2, P = ctx.player, e = window.__d.e;
    const t = e.center.clone().sub(P.eye);
    P.yaw = Math.atan2(-t.x, -t.z); P.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
    return { dist: e.position.distanceTo(P.position), kneel: window.__d.kneeling, state: window.__d.fencer.state };
  });
  await h.sleep(200);
  await h.shot(`${O.who}-${O.blade}-prompt`);
  const why = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const X = ctx.enemies.executions;
    if (!X) return 'no executions system';
    const t = await import('/src/enemies/outpost/executions/targets.ts');
    const c = await import('/src/enemies/outpost/executions/creatures.ts');
    const s = c.standIn(window.__d.e);
    const m = X.manFacts(s, {});
    return { state: t.execState(m), focus: X.focus?.e?.uid ?? null, free: X.playerFree(false), allowed: X.allowed(), check: X.check(s, 'cower', false), place: X.place(s, 'cower', false), aim: X.aimCheck(s, 'cower', new (window.__op2.ctx.player.position.constructor)()) };
  });
  await page.evaluate(() => { const i = window.__op2.ctx.input; i.simulate('melee', true); setTimeout(() => i.simulate('melee', false), 60); });
  for (let k = 0; k < SHOTS; k++) { await h.sleep(EVERY); await h.shot(`${O.who}-${O.blade}-${O.scene || 'any'}-${k}`); }
  const end = await page.evaluate(() => ({ events: window.__events, alive: window.__d.e.alive }));
  const r = { at, why, end };
  console.log(`[exec] ${JSON.stringify(r)}`);
  return r;
}
