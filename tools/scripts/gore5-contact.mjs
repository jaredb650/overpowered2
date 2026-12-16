// Feed real player input and hold the first draws while simulation continues.
// Run via tools/shot on ?map=range. DELAY=3 models one 50 ms gap at 60 Hz.
// With BUNDLE=1 use the public layout (EXTRA_CAV = 210) instead of Vite imports.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export { before } from './gore5-sheet.mjs';

export default async function contact(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const { images, ...report } = await page.evaluate(async ({ gap, source, bundle, play }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const extra = bundle ? 210 : (await import('/src/characters/anatomy/glsl.ts')).EXTRA_CAV;
    const player = ctx.player, V = player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = draw => { tick(1 / 60); frame(draw); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.1, 9), 0);
    ctx.weapons.give(source);
    ctx.weapons.switchTo(source);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 52; i++) step(true);
    let seed = 33;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const actor = lab.spawner.place('trooper', new V(0, 0, 6.75), 'off');
    actor.yaw = 0;
    actor.health = actor.maxHealth = 3000;
    for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
    const c = actor.char;
    const aim = () => {
      const v = new V(0.14, 0.62, 6.75).sub(player.eye);
      player.yaw = Math.atan2(-v.x, -v.z);
      player.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
    };
    for (let i = 0; i < 46; i++) { aim(); step(true); }
    const hits = [], samples = [], images = [], errors = [];
    let start;
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy !== actor) return;
      start ??= ctx.time.elapsed;
      hits.push({ t: ctx.time.elapsed - start, region: damage.region, amount: damage.amount });
    });
    const gl = r.renderer.getContext();
    const save = i => {
      const age = start === undefined ? -1 : Math.round((ctx.time.elapsed - start) * 1e3);
      const off = c.a.boneCount * 16 + extra * 4;
      const data = c.skeleton.boneMatrices;
      samples.push({ i, age, live: c.cavLive, height: data[off + 3], radius: data[off + 11], wounds: c.book.count });
      images.push([i, r.renderer.domElement.toDataURL('image/webp', 0.96).split(',')[1]]);
      const error = gl.getError();
      if (error) errors.push(error);
    };
    let since = 0;
    for (let i = -4; i < (play ? 85 : 36); i++) {
      aim();
      if (i === 0 || i === (play ? 47 : 1)) ctx.input.simulate('fire', i === 0);
      const draw = i < 0 || gap === 0 || (start !== undefined && ++since % gap === 0);
      step(draw);
      if (draw) save(i);
    }
    return { images, samples, hits, final: actor.health, errors, gap, source };
  }, { gap: Number(process.env.DELAY ?? 3), source: process.env.CONTACT_SOURCE ?? 'harrow',
    play: process.env.CONTACT_PLAY === '1', bundle: process.env.BUNDLE === '1' });
  for (const [i, data] of images) writeFileSync(join(outDir, String(i + 4).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'samples.json'), JSON.stringify(report));
  if (!report.hits.length || report.errors.length) throw Error('Unexpected trace ' + JSON.stringify(report));
  return report;
}
