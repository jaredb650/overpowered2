// Match Test Range contacts at a fixed 60 Hz. The matrix uses the real
// enemy damage path on one pose. Add &familyMotion=heat|energy|blast|
// vehicle|input for Studio. &familyTrace=1 records the player and collision
// run. &inspectRoad=1 also checks the resting scrape on its original bone.
// &familyStudy=energy plays the isolated contact at the same 60 Hz.
// &familyFilm=1 exports every other rendered frame of the matrix.
// &familyProfile=1 times the warmed views, outside the fake clock.
// &familyProfile=pair alternates both shader versions on one still pose.
import { dirname, join } from 'node:path';
import { writeFileSync } from 'node:fs';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 46;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: +(new URLSearchParams(location.search).get('qualityTest') ?? 3), autoQuality: false }));
  });
}

export default async function study(page, { outDir, sleep }) {
  // sheet.mjs passes its chosen output through its own capture settings.
  if (process.env.OP2_SHEET) outDir = dirname(JSON.parse(process.env.OP2_SHEET).out);
  for (let n = 0; !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); n++) {
    if (n >= 400) throw Error('The range did not start');
    await page.waitForTimeout(75);
    await sleep(64);
  }
  const result = await page.evaluate(async () => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const params = new URLSearchParams(location.search);
    const motion = params.get('familyMotion'), trace = params.has('familyTrace'), study = params.get('familyStudy');
    const choices = ['heat','energy','vehicle','blast'];
    if (motion && ![...choices,'input'].includes(motion)) throw Error('Unknown familyMotion');
    const { player, render: r, time, enemies, fx } = ctx, cam = r.camera;
    const { nextCapsuleHit } = await import('/src/gore/raycast.ts');
    const { raySkin } = await import('/src/gore/surface.ts');
    const V = player.eye.constructor;
    const v = (x = 0, y = 0, z = 0) => new V(x, y, z);
    const gl = r.renderer.getContext(), canvas = r.renderer.domElement;
    const hideHud = () => {
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    };
    const tick = time.tick.bind(time), frame = game.frame.bind(game);
    const step = () => { tick(1 / 60); frame(true); };
    game.frame = time.tick = () => {};
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    time.elapsed = time.playerElapsed = time.realElapsed = 1;
    time.frame = 60;
    player.modifiers.invulnerable = true;
    enemies.reset();
    const road = motion === 'vehicle';
    player.teleport(v(road ? 1.65 : 0, 0.1, road ? 10.3 : 9), 0);
    player.pitch = road ? -0.24 : -0.16;
    if (motion === 'input' || params.has('noLamp')) {
      ctx.weapons.give('lance');
      ctx.weapons.switchTo('lance');
      ctx.weapons.refillMagazines();
    }
    for (let i = 0; i < 40; i++) step();
    const base = v(0, 0, road ? 6.54 : motion ? 6.61 : 5.15);
    let actor, ch, target, seed, rolls, probes = 0;
    const images = [], events = [], timings = [], supportLog = [];
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy === actor) events.push({ source: damage?.source, t: time.elapsed, hp: actor.health });
    });
    function spawn() {
      seed = 3941;
      rolls = 0;
      Math.random = () => { rolls++; return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296; };
      enemies.reset();
      fx.clear();
      actor = lab.spawner.place('trooper', base.clone(), 'off');
      actor.yaw = road ? -Math.PI / 2 : 0;
      if (!road) {
        actor.health = actor.maxHealth = +(params.get('maxHp') || 3000);
        for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
      } else actor.health = 34;
      for (let i = 0; i < 32; i++) step();
      ch = actor.char;
      ch.setLod(0, true);
      ch.root.updateMatrixWorld(true);
      target = base.clone().add(v(0.025, 0.98, 0));
    }
    const record = name => {
      const tags = ch.book.identity?.slice(0, 4 * ch.book.count);
      const marker = ch.book.road;
      const road = marker && marker.bone >= 0 ? marker.data : undefined;
      const rag = ctx.gore.bodies.find(b => b.char === ch)?.rag;
      return { name, rolls, hp: actor.health, t: time.elapsed, gl: gl.getError(), center: rag?.center.toArray(),
        speed: rag?.speed, slide: rag?.slideSpeed,
        support: rag ? rag.thudDir.y * rag.thudVector / Math.max(0.00001,rag.mass * time.dt) : undefined,
        road: road && [...road], tags: tags && [...tags],
        marks: ch.book.count, cells: ch.book.cells.map(c => [c.slot, c.hits, c.tear, c.loss, c.breaks]), draws: r.lastCalls,
        quality: r.qualityLevel, material: !!ch.mesh.material.defines?.OP2_RESPONSE, probes };
    };
    const film = params.has('familyFilm');
    const shot = name => {
      const image = canvas.toDataURL('image/webp', film ? 0.91 : 0.97).split(',')[1];
      images.push({ ...record(name), image });
    };
    function sample(x = 0, y = 0) {
      const hit = nextCapsuleHit(), dir = target.clone().add(v(x, y, 0)).sub(player.eye).normalize();
      if (!raySkin(ch.mesh, ch.rig, null, player.eye, dir, 12, hit) || !hit.surface) throw Error('Missed the test surface');
      return { dir, point: hit.point.clone(), region: hit.region, bone: hit.bone,
        surface: { ...hit.surface, point: hit.surface.point.clone(), normal: hit.surface.normal.clone() } };
    }
    const land = (name, dx = 0, dy = 0) => {
      const d = sample(dx, dy);
      const [type, source, amount] = {
        heat: ['fire','kiln',18], energy: ['shock','frame_laser_orbit',22],
        blast: ['explosive','rocket',220], vehicle: ['melee','jackal_roadkill',28],
        repeat: ['bullet','smg',18],
      }[name];
      if (name === 'vehicle' || name === 'blast') {
        delete d.surface;
        delete d.bone;
        d.dir.set(name === 'vehicle' ? 0.36 : 0.18, name === 'vehicle' ? 0.48 : 0.08, -1).normalize();
        d.point.copy(target).add(v(dx, dy));
      }
      return enemies.applyDamage(actor, { ...d, type, source, amount, force: 18 }).dealt;
    };
    if (motion) {
      spawn();
      if (road && trace) {
        const pairs = ctx.gore.roadDrag.pairs, probe = pairs.probe.bind(pairs);
        pairs.probe = (...args) => {
          probes++;
          probe(...args);
          const press = pairs.world;
          if (press.other && press.normal.y > 0.57) supportLog.push({ t: time.elapsed, bone: args[0].bone,
            at: press.a.toArray(), groups: press.other.collisionGroups() >>> 16, normal: press.normal.toArray(),
            load: press.load, fixed: press.other.parent()?.isFixed() ?? true });
        };
      }
      const vehicle = road && ctx.progression.driveables.spawn('jackal', v(-5.7, 0.022, 6.54), Math.PI / 2,
        { velocity: v(+(params.get('speed') || 12)) });
      let index = 0;
      const follow = road && params.has('follow');
      if (follow) hideHud();
      game.frame = () => {
        if (motion === 'input') {
          if (index === 0 || index === 37) ctx.input.simulate('fire', index === 0);
        } else if (!vehicle) {
          if (index === 0) {
            land(motion);
            if (motion === 'heat') enemies.afflict(actor, 'burn', 7);
          }
          if ((index === 12 || index === 25) && (motion === 'energy' || motion === 'heat')) land(motion, index === 12 ? -0.04 : 0.025);
        }
        step();
        if (follow) {
          const centre = ctx.gore.bodies.find(b => b.char === ch)?.rag.center;
          r.viewScene.visible = false;
          const x = Math.min(5.6, Math.max(0, centre?.x ?? 0));
          cam.position.set(x + 1.2, 1.91, 9.61);
          cam.lookAt(v(x, Math.max(0.57, centre?.y ?? 0.91), 6.54));
          cam.fov = 42;
          cam.updateProjectionMatrix(); cam.updateMatrixWorld();
          r.render();
        }
        index++;
      };
      const traceLog = [];
      for (let i = 0; i < (trace ? (road ? 152 : 96) : 1); i++) {
        game.frame();
        if (trace) {
          const f = record(i);
          if (vehicle) f.position = vehicle.phys.position.toArray();
          traceLog.push(f);
          if ([1, 9, 17, 25, 38, 51, 69, 92, 112, 142].includes(i)) shot(motion + '-' + i);
        }
      }
      let inspection;
      if (trace && road && params.has('inspectRoad')) {
        const scrape = ch.book.road;
        if (!scrape || scrape.bone < 0) throw Error('No loaded contact to inspect');
        const joint = ch.bones[scrape.bone], saved = scrape.data.slice();
        const at = joint.localToWorld(v().fromArray(saved).sub(ch.a.bindPositions[scrape.bone]));
        const out = v().fromArray(saved, 4).negate().transformDirection(joint.matrixWorld);
        r.viewScene.visible = false;
        cam.position.copy(at).addScaledVector(out, 0.41);
        cam.lookAt(at); cam.fov = 39;
        cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const pixels = () => {
          ch.mesh.skeleton.boneTexture.needsUpdate = true;
          r.render();
          const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
          return data;
        };
        const changed = (a,b) => {
          let count = 0;
          for (let i = 0; i < a.length; i += 4)
            if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])) > 7) count++;
          return count;
        };
        for (let i = 0; i < 4; i++) r.render();
        const original = pixels();
        shot('road-1');
        scrape.data.fill(0);
        const blank = pixels();
        shot('road-0');
        scrape.data.set(saved);
        const repeat = pixels();
        shot('road-2');
        const originalTime = time.elapsed, snap = ch.snapshot();
        const copy = ctx.characters.spawn('trooper');
        const part = ch.a.acquireLimb();
        try {
          time.elapsed += 300;
          copy.restore(snap);
          part.pose(copy,scrape.bone);
          const carries = object => object.book.road?.bone === scrape.bone &&
            saved.every((x,i) => x === object.book.road.data[i]) && object.book.road.until < time.elapsed;
          inspection = { bone: scrape.bone, at: at.toArray(), out: out.toArray(), changed: changed(original,blank),
            repeated: changed(original,repeat), total: original.length / 4,
            restored: carries(copy), detached: carries(part) };
          if (!inspection.restored || !inspection.detached) throw Error('The scrape did not survive transfer');
        } finally {
          part.release();
          copy.release();
          time.elapsed = originalTime;
        }
      }
      if (trace) game.frame = () => {};
      return { motion, traceLog, images, events, inspection, supportLog };
    }
    // Isolate the contact's own release while keeping its original noise.
    const releases = [], cast = fx.castFlecks.bind(fx);
    fx.castFlecks = h => releases.push({ ...h, point: h.point.clone(), dir: h.dir.clone(),
      travel: h.travel?.clone(), along: h.along?.clone() });
    const eye = cam.position.clone(), look = cam.quaternion.clone(), fov = cam.fov;
    const matrix = study ? [study] : params.get('matrix')?.split(',') ?? choices;
    for (const name of matrix) {
      if (!choices.includes(name)) throw Error('Unknown material study');
      cam.position.copy(eye); cam.quaternion.copy(look); cam.fov = fov;
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      r.viewScene.visible = true;
      spawn();
      releases.length = 0;
      const p = sample().point, start = time.elapsed;
      const apply = (kind, dx, dy) => {
        land(kind, dx, dy);
        fx.clear();
        for (const h of releases) cast(h);
        releases.length = 0;
      };
      apply(name);
      r.viewScene.visible = false;
      cam.position.copy(p).add(v(0.018, -0.024, name === 'blast' ? 0.97 : 0.72));
      cam.lookAt(p); cam.fov = 27;
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      if (name === 'heat') ch.setBurnOrigin(2, p);
      const renderFrame = frame => {
        time.elapsed = start + frame / 60;
        if (frame === 32 && name !== 'blast') apply(params.get('second') ?? name, +(params.get('spacing') ?? -0.05), 0.008);
        if (name === 'heat') {
          ch.setBurn(Math.min(0.42, frame * 0.0046));
          ch.setEmber(Math.min(1,Math.max(0,(134 - frame) / 44)));
        }
        fx.core.syncFrame();
        r.render();
      };
      if (study) {
        hideHud();
        let index = 0;
        game.frame = () => renderFrame(++index);
        game.frame();
        break;
      }
      const frames = film ? Array.from({length: name === 'heat' ? 76 : name === 'blast' ? 31 : 52}, (_, i) => 2 * i) :
        [1, 5, 14, 32, 39, 53, 96, 210];
      for (const frame of frames) {
        renderFrame(frame);
        shot(name + '-' + (film ? String(frame / 2).padStart(3, '0') : frame));
        if (frame === 53 && params.has('familyProfile')) {
          const draw = () => {
            r.render();
            gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          };
          const pixel = new Uint8Array(4);
          const measure = view => {
            const pair = params.get('familyProfile') === 'pair';
            const objects = new Set();
            if (pair) ch.root.traverseVisible(o => {
              if (o.material?.defines?.OP2_RESPONSE) objects.add(o.material);
            });
            if (pair && !objects.size) throw Error('Enable identity6 and full materials to pair timings');
            const variants = [...objects].map(m => {
              const on = m.defines, off = { ...on };
              delete off.OP2_RESPONSE;
              delete off.OP2_RESPONSE_HEAT;
              return { m, on, off };
            });
            const select = enabled => {
              for (const { m, on, off } of variants) {
                m.defines = enabled ? on : off;
                m.needsUpdate = true;
              }
            };
            const batches = new Map();
            try {
              // Alternate the order as well. Exclude shader compilation,
              // switching and cold draws from both groups of 32 samples.
              for (const enabled of pair ? [false,true,true,false,true,false,false,true] : [!!ch.mesh.material.defines?.OP2_RESPONSE]) {
                select(enabled);
                for (let i = 0; i < (pair ? 3 : 8); i++) draw();
                if (!batches.has(enabled)) batches.set(enabled, []);
                const elapsed = batches.get(enabled);
                for (let i = 0; i < (pair ? 8 : 32); i++) {
                  const start = performance.now();
                  draw();
                  elapsed.push(performance.now() - start);
                }
              }
            } finally {
              if (pair) select(true);
            }
            for (const [enabled, elapsed] of batches) {
              elapsed.sort((a,b) => a-b);
              timings.push({ name, view, enabled, variants: variants.length,
                median: (elapsed[15] + elapsed[16]) * 0.5, p90: elapsed[28], draws: r.lastCalls });
            }
          };
          const close = cam.position.clone(), turn = cam.quaternion.clone(), lens = cam.fov;
          measure('close');
          cam.position.copy(player.eye); cam.lookAt(p); cam.fov = fov;
          cam.updateProjectionMatrix(); cam.updateMatrixWorld();
          measure('player');
          cam.position.copy(close); cam.quaternion.copy(turn); cam.fov = lens;
          cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        }
      }
    }
    return { images, events, timings, gl: gl.getError() };
  });
  for (const entry of result.images) {
    if (entry.gl) throw Error('WebGL error ' + entry.gl);
    writeFileSync(join(outDir, entry.name + '.webp'), Buffer.from(entry.image, 'base64'));
    delete entry.image;
  }
  return result;
}
