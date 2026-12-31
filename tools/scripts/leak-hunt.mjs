// Who keeps geometry? Plays whole waves with the shop bot on a fixed clock and lists, every HUNT_EVERY frames, the meshes the renderer
// holds buffers for that are in no scene any more, by the name they were first drawn under. What only ever grows is a leak.
//
//   HUNT_SCENARIO=humans-shop node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" --wait 0 \
//     --timeout 3400 --script tools/scripts/leak-hunt.mjs --out tools/out/<you>/hunt.png
import { mulberry32 } from './lib/steady.mjs';
import { SCENARIOS } from './lib/solo-scenarios.mjs';
/** Goes round the building breaking it: big guns at walls, columns and floors, men in between. */
function wrecker(ctx, game, n, memo) {
  const p = ctx.player, V = p.eye.constructor, guns = ['rocket', 'autocannon', 'auger', 'howitzer', 'mattock', 'satchel', 'sword', 'sabot'];
  if (!n) { ctx.waves.update = () => {}; ctx.weapons.modifiers.bottomlessMag = true; memo.guns = guns.filter(g => { try { ctx.weapons.give(g); return true; } catch { return false; } }); }
  const spots = [[5, 0, 12], [-9, 0, 12], [8, 4.4, 6], [-16, 0, -4], [25, 4.4, 15], [46, 0, 10], [-22, 0, 8], [2, 4.4, -8]];
  if (n % 400 === 0) { const s = spots[(n / 400) % spots.length]; p.teleport(new V(s[0], s[1] + 0.1, s[2]), 0); }
  if (n % 200 === 0) ctx.weapons.switchTo(memo.guns[(n / 200) % memo.guns.length]);
  if (n % 50 === 0) { p.yaw = Math.random() * 6.28; p.pitch = (Math.random() - 0.5) * 0.7; }
  if (n % 120 === 0 && ctx.enemies.alive.length < 6) try { ctx.enemies.spawn(['trooper', 'riot', 'gunner'][(n / 120) % 3], new V(p.position.x + 3, p.position.y, p.position.z + 2)); } catch { /* full */ }
  ctx.input.simulate('fire', n % 20 < 8);
}
const env = process.env, scenario = env.HUNT_SCENARIO === 'wreck' ? { bot: wrecker } : SCENARIOS[env.HUNT_SCENARIO ?? 'humans-shop'];
export async function before(page) {
  await page.addInitScript(`Math.random = (${mulberry32})(1);`);
  await page.addInitScript(() => { localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality: 2, autoQuality: false })); localStorage.setItem('op2.played.v1', '1'); });
}
export default async function (page) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(`window.__solo = { memo: {} }`);
  if (scenario.setup) await page.evaluate(`(${scenario.setup})(window.__op2.ctx, window.__op2.game)`);
  return page.evaluate(async ([src, o]) => {
    const { ctx, game } = window.__op2, gl = ctx.render.renderer, bot = (0, eval)(`(${src})`), memo = window.__solo.memo;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    ctx.player.modifiers.invulnerable = true;
    const made = new Map(), dc = gl.renderBufferDirect.bind(gl), errors = [], rows = [];
    gl.renderBufferDirect = (cam, scene, g, m, ob, grp) => {
      if (!made.has(g)) { const chain = []; for (let q = ob; q; q = q.parent) if (q.name) chain.push(q.name.replace(/[\d-]+/g, '*').slice(0, 24)); made.set(g, `${ob.type}|${chain.slice(0, 3).join('<')}|${m.name || m.type}|${Object.keys(g.attributes).join(',').slice(0, 48)}|${game.state}`); g.addEventListener('dispose', () => made.delete(g)); }
      return dc(cam, scene, g, m, ob, grp);
    };
    // Who made it: the first lines of our own code on the stack when its attributes were set.
    const born = new WeakMap(); let some = null; ctx.render.scene.traverse(x => { some ??= x.geometry; });
    let proto = Object.getPrototypeOf(some); while (!Object.hasOwn(proto, 'setAttribute')) proto = Object.getPrototypeOf(proto);
    const setA = proto.setAttribute; proto.setAttribute = function (...a) { if (!born.has(this)) born.set(this, new Error().stack.split('\n').filter(l => l.includes('/src/')).slice(0, 5).map(l => l.replace(/^.*at (async )?/, '').replace(/\(?https?:\/\/[^/]+\/src\//, '').replace(/\?[^:]*/, '')).join(' < ')); return setA.apply(this, a); };
    for (let n = 0; n < o.frames; n++) {
      try { bot(ctx, game, n, memo); } catch { /* goes on */ }
      try { tick(1 / 60); frame(n % 5 === 0); } catch (e) { if (errors.length < 4) errors.push(String(e.stack).slice(0, 300)); }
      if (n % 40 === 0) await new Promise(f => setTimeout(f));
      if (n % o.every === 0) {
        const live = new Set(); for (const s of [ctx.render.scene, ctx.render.viewScene]) s.traverse(x => { if (x.geometry) live.add(x.geometry); });
        const kinds = {}, by = {}, inScene = {}; let loose = 0; for (const [g, k] of made) if (live.has(g)) { const w = born.get(g) ?? 'before'; inScene[w] = (inScene[w] ?? 0) + 1; } else { const w = k.split('|').slice(1, 3) + ' :: ' + (born.get(g) ?? 'before'); by[w] = (by[w] ?? 0) + 1; loose++; kinds[k] = (kinds[k] ?? 0) + 1; }
        rows.push({ n, wave: ctx.waves?.wave, state: game.state, kills: ctx.progression?.kills, geo: gl.info.memory.geometries, tex: gl.info.memory.textures, live: live.size, loose, by: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 24), inScene: Object.entries(inScene).sort((a, b) => b[1] - a[1]).slice(0, 24), top: Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 14) });
      }
    }
    return { errors, rows };
  }, [String(scenario.bot), { frames: Number(env.HUNT_FRAMES ?? 40000), every: Number(env.HUNT_EVERY ?? 4000) }]);
}
