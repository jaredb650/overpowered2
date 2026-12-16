// Range. A controlled cut, then a real fire or shock contact on the same
// attachment. One 120 Hz substep per frozen tick, or export with ?bake=N.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    window.draws = 0;
    window.resetHeatSeed = () => { seed = 3941; window.draws = 0; };
    Math.random = () => {
      window.draws++;
      return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function heat(page, { outDir, sleep }) {
  if (process.env.OP2_SHEET) outDir = dirname(JSON.parse(process.env.OP2_SHEET).out);
  for (let i = 0; !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    if (i === 400) throw Error('The range did not start');
    await page.waitForTimeout(75);
    await sleep(64);
  }
  const take = await page.evaluate(async () => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { player, enemies, render: r, time, gore } = ctx, field = gore.fabric;
    const camera = r.camera, V = player.eye.constructor, canvas = r.renderer.domElement;
    const q = new URLSearchParams(location.search);
    const opt = (key, d) => Number(q.get(key) ?? d);
    const mode = q.get('heatTake') || 'fire', bake = opt('bake', 0);
    const live = mode === 'live';
    const tick = time.tick.bind(time), frame = game.frame.bind(game);
    game.frame = time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    time.elapsed = time.playerElapsed = time.realElapsed = 1;
    time.frame = 60;
    enemies.reset();
    lab.spawner.clearBodies();
    player.teleport(new V(0, 0.1, live ? 7.24 : 9), 0);
    if (live) player.pitch = -0.17;
    if (!q.has('lamp')) { ctx.weapons.give('lance'); ctx.weapons.switchTo('lance'); ctx.weapons.refillMagazines(); }
    for (let i = 0; i < 40; i++) step();
    // Asset loading and warm-up can consume a different number of draws.
    // Start both observed runs at the same seed just before spawning.
    window.resetHeatSeed();
    // Optional field budget probe. Fit one sleeve every two ticks on four
    // independent actors, then light all of them on the same tick.
    const actors = (!live && q.has('stress') ? [0, -1, 1, -2] : [0]).map(x => {
      const a = lab.spawner.place(q.get('rig') || 'trooper', new V(x, 0, 5.15), 'off');
      a.health = a.maxHealth = 1200;
      a.yaw = 0;
      return a;
    });
    const actor = actors[0];
    for (let i = 0; i < 50; i++) step();
    // Let outstanding character textures and geometry finish before the
    // observation window. Their async Three.js UUID draws otherwise land
    // between batches, long after the first actor can be rendered.
    await Promise.allSettled([...ctx.characters.loading.values(), ...ctx.characters.models.values()]);
    const b = opt('bone', 2), c = actor.char;
    // Hold the same pose across both settings and keep the chest visible.
    for (const { char } of actors) {
      char.setLod(0, true);
      if (!live) for (let i = 5; i <= 10; i++) {
        char.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
        char.bones[i].updateMatrix();
      }
      if (!live) for (const p of char.props) if (p.bone === 10) p.object.visible = false;
      char.skeletonDirty = true;
      char.root.updateMatrixWorld(true);
    }
    const pos = (x, y, z, char = c) => char.bones[b].localToWorld(new V(x, y, z).sub(char.a.bindPositions[b]));
    const travel = (x, y, z, char = c) => new V(x, y, z).transformDirection(char.bones[b].matrixWorld);
    const x = opt('x', 0), y = opt('y', 1.369), angle = opt('tilt', 0.12);
    const z = opt('z', 0.128), skin = opt('skin', 0.158);
    const target = pos(x, y + 0.013, skin + 0.006), forward = travel(0, 0, 1), side = travel(1, 0, 0);
    const look = target.clone();
    if (!live) {
      camera.fov = opt('fov', 24);
      camera.updateProjectionMatrix();
      r.viewScene.visible = false;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    // Warm-up ends here. The optional audit records call sites for all
    // random draws during the observed frames, including effects.
    window.resetHeatSeed();
    if (q.has('audit')) {
      const next = Math.random;
      window.heatRandom = [];
      Math.random = () => {
        window.heatRandom.push(new Error().stack.split('\n').slice(2, 5).map(s => s.trim()).join(' '));
        return next();
      };
    }
    const samples = [];
    let index = 0, draws = 0, cpu = 0, landed = -1;
    for (const key of ['hit', 'update']) {
      const fn = field[key].bind(field);
      field[key] = (...a) => {
        const count = window.draws, start = performance.now();
        fn(...a);
        draws += window.draws - count;
        cpu += performance.now() - start;
      };
    }
    const cut = char => {
      const hit = { kind: 3, bone: b, family: 5, point: pos(x, y, z, char), dir: travel(0, 0, -1, char),
        radius: 0.024, depth: 0.088, ragged: 0.13, along: travel(Math.cos(angle), Math.sin(angle), 0, char), length: 0.161 };
      char.wound(hit);
      field.hit(char, hit);
    };
    const pulse = (recipient, arc, offset = opt('offset', -0.034)) => {
      const at = new V(x + offset, y + 0.022, skin);
      enemies.applyDamage(recipient, { type: arc ? 'shock' : 'fire', source: arc ? 'frame_laser_orbit' : 'kiln',
        amount: 18, force: 2, bone: b, point: pos(...at.toArray(), recipient.char), dir: travel(0, 0, -1, recipient.char),
        surface: { point: at, normal: new V(0, 0, 1), mask: 1, part: -1 } });
    };
    const dt = live ? 1 / 60 : 1 / 120;
    const draw = (paint = true) => {
      const i = index++;
      tick(dt);
      draws = cpu = 0;
      const opening = (i - 8) / 2;
      if (Number.isInteger(opening) && actors[opening]) cut(actors[opening].char);
      if (i === 49) for (const a of actors) pulse(a, mode === 'arc');
      if (i === opt('again', -1)) for (const a of actors) pulse(a, mode === 'arc', opt('second', 0.012));
      if (live && i === 49) enemies.afflict(actor, 'burn', 4);
      if (mode === 'fire' && i >= 49) for (const { char } of actors) {
        char.setBurn(Math.min(0.83, 0.07 + (i - 49) / 196));
        char.setEmber(1);
        char.setBurnOpen(Math.max(0, Math.min(0.58, (i - 68) / 206)));
      }
      if (q.has('floor') && (i === 242 || i === 335)) {
        const at = field.pieces[0].motion.leaves[1].centre;
        const fire = ctx.world.objects.fire;
        if (i === 242) fire.spillFuel(at, new V(0, 1, 0), 1, 'oil', 0.9);
        else fire.extinguishRadius(at, 2);
      }
      if (live) frame(true);
      else field.update(dt);
      const piece = field.pieces[0], m = piece?.motion, heat = m?.heat;
      if (!live) {
        const u = Math.min(1, i / 135);
        const follow = q.has('track') && !q.has('fixed') && m && !m.held;
        if (follow && landed < 0 && m.leaves[1].centre.y < 0.048) landed = i;
        const v = landed < 0 ? 0 : Math.min(1, (i - landed) / 52);
        const land = v * v * (3 - 2 * v);
        const yaw = opt('yaw', -0.62) + opt('orbit', 0.82) * u * u * (3 - 2 * u) - 0.34 * land;
        const distance = opt('dist', 0.393) + 0.053 * (1 - u) ** 2 - 0.157 * land;
        if (follow) look.lerp(m.leaves[1].centre.clone().lerp(m.leaves[0].centre, 0.5 * land), 0.71);
        else if (m && i > 10 && !q.has('fixed')) look.lerp(m.leaves[1].centre, Math.min(0.04, (i - 10) / 400));
        camera.position.copy(look).addScaledVector(forward, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += opt('up', 0.081) - 0.042 * land;
        camera.lookAt(look);
        camera.updateMatrixWorld();
        if (paint) r.render();
      }
      if (paint && r.renderer.getContext().getError()) throw Error('WebGL error');
      const attr = piece?.surface.mesh.geometry.attributes;
      samples.push({ i, draws, cpu, all: window.draws, hp: actor.health, burn: c.burn, opened: c.burnOpen, sites: c.book.count,
        pieces: field.count, heated: field.pieces.filter(p => p.motion.heat).length,
        held: m?.held, split: m?.split, rigid: m?.rigid, ink: piece?.ink, centre: m?.centre.toArray(), first: m?.leaves[0].centre.toArray(),
        next: m?.leaves[1].centre.toArray(), offset: piece?.surface.cut.offset, vertices: piece?.surface.cut.vertices.length,
        speed: m && Math.max(...m.velocity.map(v => v.length())), lowest: m && Math.min(...m.p.map(v => v.y)),
        dose: heat && [...heat.dose], hot: heat && [...heat.hot], arc: heat && [...heat.arc], dry: heat && [...heat.dry], floor: heat && [...heat.floor], grid: field.checkedFire,
        rest: m?.rest, corner: m?.p[11].toArray(), length: m && [m.p[0].distanceTo(m.p[8]), m.p[10].distanceTo(m.p[18])],
        camera: camera.position.toArray(), root: c.root.position.toArray(), cells: c.book.cells.length,
        tint: attr?.aColor.version, calls: r.renderer.info.render.calls });
    };
    const profile = q.has('profile'), every = opt('stride', 1);
    if (!bake) { game.frame = () => draw(); draw(); }
    else if (profile) {
      // shot.mjs has a real clock. Keep all measured ticks in one task
      // so idle work cannot consume random draws between image batches.
      while (index < bake) draw(index % every === 0);
      window.heatLog = samples;
    } else {
      window.heatBatch = (end) => {
        const images = [];
        while (index < end) {
          const i = index, paint = i % every === 0;
          draw(paint);
          if (paint) images.push([i, canvas.toDataURL('image/webp', 0.97).split(',')[1]]);
        }
        return images;
      };
      window.heatLog = samples;
    }
    return { mode, bake, profile, size: [canvas.width, canvas.height] };
  });
  if (take.bake) {
    for (let i = 0; !take.profile && i < take.bake; i += 16) {
      const images = await page.evaluate(n => window.heatBatch(n), Math.min(i + 16, take.bake));
      for (const [k, data] of images) writeFileSync(join(outDir, String(k).padStart(3, '0') + '.webp'), Buffer.from(data, 'base64'));
    }
    const log = await page.evaluate(() => window.heatLog);
    const audit = await page.evaluate(() => window.heatRandom);
    if (audit) writeFileSync(join(outDir, 'random.json'), JSON.stringify(audit));
    writeFileSync(join(outDir, 'heat.json'), JSON.stringify(log));
    return { ...take, openings: log.filter((r, i) => r.held !== log[i - 1]?.held).map(r => [r.i, r.held]),
      draws: log.reduce((n, r) => n + r.draws, 0), final: log.at(-1) };
  }
  return take;
}
