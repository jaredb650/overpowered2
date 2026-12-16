// OP2 Studio range trigger. IDENTITY_PLAY uses player input, with a stock
// weapon. The matrix uses the same pose and the real enemy damage path.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function identity(page, helpers) {
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => window.__op2?.game.state === 'playing' && !!window.__lab)) break;
    await helpers.sleep(125);
    await page.waitForTimeout(55);
  }
  const result = await page.evaluate(async play => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { nextCapsuleHit } = await import('/src/gore/raycast.ts');
    const { raySkin } = await import('/src/gore/surface.ts');
    const V = ctx.player.eye.constructor, render = ctx.render, cam = render.camera;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = render.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    if (play) {
      ctx.weapons.give(play);
      ctx.weapons.switchTo(play);
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < 35; i++) step();
    const base = new V(0,0,play ? 6.75 : 5.15);
    const aim = base.clone().setY(play ? 1.3 : 0.91);
    const look = aim.clone().sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-look.x, -look.z);
    ctx.player.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    let actor;
    const spawn = () => {
      actor = lab.spawner.place('trooper', base.clone(), 'off');
      actor.yaw = 0;
      actor.health = actor.maxHealth = 3000;
      for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
    };
    const gl = () => render.renderer.getContext().getError();
    const tags = () => {
      const { count, identity } = actor.char.book;
      return Array.from({ length: count }, (_, i) => identity?.[i * 4 + 2] ?? 0);
    };
    if (play) {
      spawn();
      for (let i = 0; i < 48; i++) step();
      let n = 0, hits = 0;
      ctx.events.on('enemy:hit', ({enemy}) => { if (actor === enemy) hits++; });
      game.frame = () => {
        if (n === 0 || n === 14) ctx.input.simulate('fire', n === 0);
        step();
        n++;
      };
      game.frame();
      return { source: play, hits, tags: tags(), gl: gl() };
    }
    const images = [], canvas = render.renderer.domElement;
    // In this fixed-pose comparison only, clear unrelated blood jets and
    // lights before replaying the GPU flecks actually requested by the hit.
    const releases = [];
    const cast = ctx.fx.castFlecks.bind(ctx.fx);
    ctx.fx.castFlecks = hit => releases.push({ ...hit, point: hit.point.clone(), dir: hit.dir.clone(),
      travel: hit.travel?.clone(), along: hit.along?.clone() });
    for (const [name, type, source] of [
      ['rapid','bullet','smg'], ['heavy','bullet','awl'], ['spread','pellet','shotgun'],
      ['blunt','melee','kick'], ['edge','slash','sword'], ['blast','explosive','rocket'],
      ['heat','fire','kiln'], ['energy','shock','frame_laser_orbit'], ['vehicle','melee','jackal_roadkill'],
    ]) {
      let seed = 3941;
      Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
      ctx.enemies.reset();
      ctx.fx.clear();
      releases.length = 0;
      // A dispersed group at range keeps each landing visible.
      base.z = aim.z = name === 'spread' ? 0.55 : 5.15;
      spawn();
      for (let i = 0; i < 24; i++) step();
      const c = actor.char;
      c.setLod(0, true);
      c.root.updateMatrixWorld(true);
      const sample = (dx, dy) => {
        const hit = nextCapsuleHit(), dir = aim.clone().add(new V(dx,dy,0)).sub(ctx.player.eye).normalize();
        if (!raySkin(c.mesh, c.rig, null, ctx.player.eye, dir, 12, hit) || !hit.surface) throw Error('No surface');
        const weight = name === 'spread' ? 8 : 20;
        return { amount: weight, force: weight, type, source, dir, point: hit.point.clone(), region: hit.region, bone: hit.bone,
          surface: { ...hit.surface, point: hit.surface.point.clone(), normal: hit.surface.normal.clone() } };
      };
      const d = sample(0.026,0);
      const target = d.point.clone();
      if (['blast','energy','vehicle'].includes(name)) {
        delete d.surface; delete d.bone;
        d.dir.set(0.12,0.13,-1).normalize();
        d.point.copy(aim);
        if (name === 'blast') d.amount = 220;
      }
      if (name === 'edge') d.slicePlaneNormal = new V(0.46, 0.85, 0).normalize();
      const dealt = ctx.enemies.applyDamage(actor, d).dealt;
      if (name === 'spread') {
        for (const [x,y] of [[-0.019,-0.03],[-0.031,0.054],[0.065,0.081]]) ctx.enemies.applyDamage(actor, sample(x,y));
      }
      if (name === 'rapid') ctx.enemies.applyDamage(actor, sample(0.067,0.018));
      ctx.fx.clear();
      for (const release of releases) cast(release);
      const start = ctx.time.elapsed;
      render.viewScene.visible = false;
      const camera = cam.position.clone(), rotation = cam.quaternion.clone(), fov = cam.fov;
      cam.position.copy(target).add(new V(0.01,-0.025,0.62));
      cam.lookAt(target);
      cam.fov = 27;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const times = [0.067,0.25,1.9];
      for (const age of times) {
        ctx.time.elapsed = start + age;
        ctx.fx.core.syncFrame();
        render.render();
        const image = canvas.toDataURL('image/webp', 0.97).split(',')[1];
        images.push({ name, source, age, dealt, releases: releases.length, tags: tags(), gl: gl(), image });
      }
      cam.position.copy(camera); cam.quaternion.copy(rotation); cam.fov = fov;
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      render.viewScene.visible = true;
    }
    return images;
  }, process.env.IDENTITY_PLAY || '');
  if (!Array.isArray(result)) return result;
  return result.map(({ image, ...info }) => {
    writeFileSync(join(helpers.outDir, info.name + '-' + info.age + '.webp'), Buffer.from(image, 'base64'));
    return info;
  });
}
