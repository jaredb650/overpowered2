// Studio trigger. Ordinary range controls, stock player view, a durable target for the burst.
import { appendFileSync } from 'node:fs';

export default async function firstPerson(page, h) {
  const trace = process.env.GEAR_TRACE;
  if (trace) await page.exposeFunction('gearTrace', data => appendFileSync(trace, JSON.stringify(data) + '\n'));
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await h.sleep(96);
  }
  return page.evaluate(({ weapon, miss, age, skip, aim }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, rig = ctx.viewmodel;
    const V = ctx.player.eye.constructor, render = ctx.render;
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    const hint = document.querySelector('.lab-hint');
    if (hint) hint.style.visibility = 'hidden';
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    // A variable number of frames may have run during startup. Match the idle phase before the input sequence.
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = rig.a.time = rig.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.weapons.give(weapon);
    ctx.weapons.switchTo(weapon);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 45; i++) step();
    let seed = 9337;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const actor = lab.spawner.place('trooper', new V(miss ? 4 : 0, 0, 7.47), 'off');
    actor.yaw = 0;
    actor.health = actor.maxHealth = 3000;
    for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
    ctx.player.pitch = -0.198;
    if (aim) ctx.input.simulate('aim', true);
    for (let i = 0; i < 46; i++) step();
    seed = 6457;
    let n = 0, hits = 0;
    ctx.events.on('enemy:hit', ({ enemy }) => { if (enemy === actor) hits++; });
    game.frame = () => {
      if (n === 0 || n === 13) ctx.input.simulate('fire', n === 0);
      if (n === 36 && age) rig.bloodClock += age;
      if (n === 39 || n === 41) ctx.input.simulate('jump', n === 39);
      if (n === 72 || n === 74) ctx.input.simulate('reload', n === 72);
      step();
      const gear = rig.gear;
      window.gearTrace?.({ n, hits, hp: actor.health, seed,
        gun: rig.gun.position.toArray(), hand: rig.armL.bones[3].position.toArray(), fore: rig.armL.bones[1].position.toArray(),
        right: rig.armR.bones[3].position.toArray(), elbow: rig.armR.bones[1].position.toArray(), owns: rig.execHands.owns,
        eye: render.camera.position.toArray(), look: render.camera.quaternion.toArray(), clock: rig.a.time,
        aim: rig.a.aim, swing: rig.a.swingP, contact: rig.a.contact, reload: rig.a.reload, coat: rig.mats.blood.gun.uBloodOn.value,
        count: gear?.mesh.count ?? 0, slots: gear?.slots.filter(s => s.frame).map(s =>
          [s.frame.name, s.born, s.release, ...s.last.toArray(), s.load]) });
      n++;
    };
    for (let i = 0; i <= skip; i++) game.frame();
    return { weapon, hits, health: actor.health, gl: render.renderer.getContext().getError() };
  }, {
    weapon: process.env.GEAR_MODEL || 'smg',
    miss: process.env.GEAR_MISS === '1', aim: process.env.GEAR_AIM === '1',
    age: Number(process.env.GEAR_AGE || 0), skip: Number(process.env.GEAR_SKIP || 0),
  });
}
