// Range input replay. Fix the ordinary simulation RNG per tick for the
// intact/shattered comparison. No override of the game's shatter decision.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let s = 122;
    Math.random = () => ((s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296);
  });
}

export default async function capture(page, helpers) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) break;
    await helpers.sleep(100);
    await page.waitForTimeout(50);
  }
  const settings = {
    manual: !!process.env.TETHER_FRAMES, pool: process.env.TETHER_POOL === '1',
    seed: Number(process.env.TETHER_SEED || 1529), hold: Number(process.env.TETHER_HOLD || 21),
    next: Number(process.env.TETHER_NEXT || 0), zoom: process.env.TETHER_ZOOM === '1',
  };
  await page.evaluate(opt => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const cam = r.camera, V = ctx.player.eye.constructor, canvas = r.renderer.domElement;
    const tick = ctx.time.tick.bind(ctx.time), frame = game.frame.bind(game);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    const seed = a => {
      Math.random = () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    seed(12345);
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.player.yaw = 0;
    ctx.player.pitch = -0.14;
    ctx.weapons.give('smg');
    ctx.weapons.switchTo('smg');
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 50; i++) step();
    const actor = lab.spawner.place('brute', new V(0, 0, 4.75), 'off');
    actor.yaw = 0;
    const a = actor.char.anim;
    a.time = 22.5; a.seed = 11.55; a.tickCount = 0;
    for (let i = 0; i < 30; i++) step();
    const at = new V(0, 1.55, 4.75), look = at.clone().sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-look.x, -look.z);
    ctx.player.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    for (let i = 0; i < 10; i++) step();

    const debris = ctx.enemies.debris, front = actor.plates[0], mesh = front.mesh;
    const log = window.tetherLog = { opt, hits: [], launches: [], marks: [], wipes: [], frames: [] };
    let n = 0;
    const launch = debris.launch.bind(debris);
    debris.launch = (plate, dir, chance, ...rest) => {
      const original = Math.random;
      let roll;
      Math.random = () => { const x = original(); roll ??= x; return x; };
      try { launch(plate, dir, chance, ...rest); }
      finally { Math.random = original; }
      log.launches.push({ n, part: actor.plates.indexOf(plate), chance, roll, intact: plate.mesh.visible });
    };
    const scrape = r.decals.plateScrape?.bind(r.decals);
    if (scrape) r.decals.plateScrape = (pt, norm, dir, length) => {
      log.marks.push({ n, point: pt.toArray(), normal: norm.toArray(), along: dir.toArray(), length });
      scrape(pt, norm, dir, length);
    };
    const contact = r.decals.contact?.bind(r.decals);
    if (contact) r.decals.contact = (pt, norm, dir, dist, ink, ...rest) => {
      log.wipes.push({ n, point: pt.toArray(), dist, ink });
      contact(pt, norm, dir, dist, ink, ...rest);
    };
    ctx.events.on('enemy:hit', ({ enemy, damage: d, result: t }) => {
      if (enemy !== actor) return;
      log.hits.push({ n, part: d.surface?.part, region: d.region, point: d.point.toArray(),
        armour: t.armour, blocked: t.blocked, source: d.source, hp: front.hp, health: actor.health });
    });
    const jpg = () => canvas.toDataURL('image/jpeg', 0.942).split(',')[1];
    window.nextTetherFrame = (save = false) => {
      seed(opt.seed + n * 104729);
      if (n === 44 && opt.pool) ctx.gore.blood.pool(new V(-0.9, 0.03, 4.27), 0.66, 0.25);
      if (n === 24 || n === opt.next && n) ctx.input.simulate('fire', true);
      if (n === 24 + opt.hold || n === opt.next + 1 && opt.next) ctx.input.simulate('fire', false);
      step();
      const f = debris.active.find(slot => slot.mesh === mesh), t = f?.tether;
      const pos = mesh.getWorldPosition(new V());
      const state = t ? t.settled ? 'rest' : t.landed ? 'skid' : t.hanging ? 'held' : 'free'
        : f ? 'thrown' : front.hp > 0 ? 'bolted' : mesh.visible ? 'retired' : 'shattered';
      log.frames.push({ n, state, pos: pos.toArray(), pivot: t?.pin.toArray(), swing: t?.swing, open: t?.open,
        vel: t?.velocity.toArray(), energy: actor.health, hp: front.hp, life: f?.life });
      if (r.renderer.getContext().getError()) throw Error('WebGL at ' + n);
      n++;
      const fp = save ? jpg() : null;
      if (save || opt.zoom) {
        const old = [cam.position.clone(), cam.quaternion.clone(), cam.fov, r.viewScene.visible];
        const focus = at.clone();
        const tFollow = Math.min(1, Math.max(0, (n - 48) / 23));
        const follow = tFollow * tFollow * (3 - 2 * tFollow);
        focus.y -= 0.045;
        if (t) focus.lerp(pos, follow * 0.85);
        cam.position.copy(focus).add(new V(-1.14 - 0.94 * follow, 0.31 + 0.93 * follow, 1.88 - 1.21 * follow));
        cam.lookAt(focus);
        cam.fov = 35;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        r.viewScene.visible = false;
        r.render();
        const detail = save ? jpg() : null;
        cam.position.copy(old[0]); cam.quaternion.copy(old[1]); cam.fov = old[2];
        cam.updateProjectionMatrix(); cam.updateMatrixWorld(); r.viewScene.visible = old[3];
        return save && { fp, detail };
      }
    };
    if (!opt.manual) game.frame = () => window.nextTetherFrame();
  }, settings);
  const last = Number(process.env.TETHER_FRAMES || 0);
  if (!last) return settings;
  const picks = new Set((process.env.TETHER_PICKS || '').split(',').map(Number));
  for (let i = 0; i < last; i++) {
    const jpg = await page.evaluate(save => window.nextTetherFrame(save), process.env.TETHER_ALL === '1' || picks.has(i));
    if (jpg) for (const k of ['fp', 'detail']) {
      writeFileSync(join(helpers.outDir, k + '-' + String(i).padStart(3, '0') + '.jpg'), Buffer.from(jpg[k], 'base64'));
    }
  }
  const log = await page.evaluate(() => window.tetherLog);
  writeFileSync(join(helpers.outDir, 'track.json'), JSON.stringify(log));
  return { launches: log.launches, hits: log.hits, marks: log.marks, wipes: log.wipes };
}
