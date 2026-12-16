// No scripted cuts or ejections. A stock Range actor takes ordinary
// player input. After the spill, follow a visible loose piece with the
// player camera, or set TRACK=1 for a second camera at render time.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export async function before(page) {
  await page.addInitScript(quality => {
    let seed = 19;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false }));
  }, Number(process.env.DETAIL ?? 3));
}

export default async function release(page, h) {
  const o = { ticks: +(process.env.TICKS ?? 240), start: +(process.env.FROM ?? 0), end: +(process.env.UNTIL ?? 500),
    seed: +(process.env.SEED ?? 27), idx: +(process.env.PIECE ?? 1), hold: +(process.env.HOLD ?? 15),
    walk: +(process.env.WALK ?? 67), strafe: +(process.env.STRAFE ?? 37), crouch: +(process.env.CROUCH ?? 88),
    item: process.env.ITEM ?? 'smg', track: !!process.env.TRACK, film: !!process.env.FILM,
    shots: (process.env.SHOTS ?? '129,162,198').split(',').map(Number), fov: +(process.env.FOV ?? 34),
    dist: +(process.env.DIST ?? 0.44), lift: +(process.env.LIFT ?? 0.4), side: +(process.env.SIDE ?? 0) };
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  const { frames, ...report } = await page.evaluate(o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, r = ctx.render;
    const { camera, renderer } = r, gl = renderer.getContext(), canvas = renderer.domElement;
    const V = p.eye.constructor, l = ctx.fx.core.liquid, chunks = ctx.gore.chunks;
    const gpu = gl.getExtension('WEBGL_debug_renderer_info');
    const device = gl.getParameter(gpu?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    r.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    p.teleport(new V(0,0.1,9),0);
    ctx.weapons.give('harrow');
    ctx.weapons.switchTo('harrow');
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 59; i++) step();
    const e = lab.spawner.place('trooper', new V(0,0,5.9), 'off');
    e.yaw = 0;
    for (let i = 0; i < 30; i++) step();
    const startHP = e.health, events = [], frames = [], trace = [];
    ctx.time.frame = 152;
    ctx.time.elapsed = ctx.time.realElapsed = ctx.time.playerElapsed = 2.5;
    let n = -8, seed = o.seed, calls = 0, piece;
    Math.random = () => { calls++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy === e) events.push({ n, event: 'hit', region: damage.region, health: enemy.health });
    });
    const hit = chunks.burstHit.bind(chunks), rays = [];
    const ray = chunks.raycastOrgan.bind(chunks);
    chunks.raycastOrgan = (from, dir, far) => {
      const distance = ray(from, dir, far);
      if (piece?.alive && o.shots.includes(n)) {
        const d = piece.p.clone().sub(from);
        rays.push({ n, distance, limit: far, center: d.dot(dir), offset: d.cross(dir).length() });
      }
      return distance;
    };
    chunks.burstHit = (target, dir, damage, point) => {
      const result = hit(target, dir, damage, point);
      if (result) events.push({ n, event: 'piece', item: damage.source, amount: damage.amount,
        aimed: target === piece, kind: target.kind, alive: target.alive, cuts: target.inertia?.section?.material?.cuts });
      return result;
    };
    const at = new V(0.06,1.27,5.9);
    const render = r.render.bind(r);
    if (o.track) r.render = (...args) => {
      if (!piece || n < o.start) return render(...args);
      const pos = camera.position.clone(), q = camera.quaternion.clone(), fov = camera.fov, visible = r.viewScene.visible;
      const torch = ctx.viewmodel.torch, lit = torch?.visible;
      try {
        // Keep the player headlamp off the close inspection camera.
        if (torch) torch.visible = false;
        camera.position.set(at.x + o.side, at.y + o.lift, at.z + o.dist);
        camera.lookAt(at);
        camera.fov = o.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = false;
        return render(...args);
      } finally {
        if (torch) torch.visible = lit;
        camera.position.copy(pos);
        camera.quaternion.copy(q);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = visible;
      }
    };
    let initial;
    for (; n < o.ticks; n++) {
      if (n === 0 || n === o.hold) ctx.input.simulate('fire', n === 0);
      if (n === 22 || n === o.strafe) ctx.input.simulate('right', n === 22 && o.strafe > 22);
      if (n === 25 || n === o.walk) ctx.input.simulate('forward', n === 25 && o.walk > 25);
      if (n === o.crouch) ctx.input.simulate('slide', true);
      if (n === 98) ctx.input.simulate('aim', true);
      if (n === 40) {
        ctx.weapons.give(o.item);
        ctx.weapons.switchTo(o.item);
        ctx.weapons.refillMagazines();
      }
      if (n === 70) {
        piece = chunks.organPieces[o.idx];
        initial = chunks.organPieces.map(c => ({ kind: c.kind, slot: c.slot, p: c.p.toArray(), section: !!c.inertia?.section }));
      }
      if (piece?.alive) at.copy(piece.p);
      const dir = at.clone().sub(p.eye);
      p.yaw = n > 18 && n < o.walk - 8 ? 0 : Math.atan2(-dir.x,-dir.z);
      p.pitch = Math.atan2(dir.y, Math.hypot(dir.x,dir.z));
      if (n > 18 && n < o.walk - 8) p.pitch = -0.35;
      if (piece?.alive && o.shots.includes(n)) ctx.input.simulate('fire', true);
      if (o.shots.includes(n-1)) ctx.input.simulate('fire', false);
      step();
      if (o.film && n >= o.start && n < o.end) frames.push([n, canvas.toDataURL('image/jpeg', 0.957).split(',')[1]]);
      const m = piece?.inertia?.section?.material;
      trace.push({ n, calls, seed, t: ctx.time.elapsed, hp: e.health, eye: p.eye.toArray(), count: chunks.organPieces.length,
        live: piece?.alive, p: piece?.p.toArray(), q: piece?.q.toArray(), asleep: piece?.restedAt >= 0,
        kind: piece?.kind, steps: piece?.detail?.flex?.steps, vertices: piece?.detail?.section?.lining.length,
        elements: piece?.detail?.flex?.volume.length, cuts: m?.cuts, loss: m?.loss, mass: l.balance().error,
        wake: l.runoff.pools.stats.wakes, coupled: l.stats.coupled, gl: gl.getError() });
    }
    return { rays, device, options: o, quality: r.qualityLevel, startHP, initial, trace, events, frames,
      lost: gl.isContextLost(), query: location.search, build: document.querySelector('script[type=module]').src };
  }, o);
  for (const [n, raw] of frames) writeFileSync(join(h.outDir, String(n).padStart(4,'0') + '.jpg'), Buffer.from(raw,'base64'));
  return report;
}
