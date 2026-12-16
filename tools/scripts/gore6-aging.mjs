// Private Range. ?ageCase=walk|board|baked|approach|surface|load|quality|pressure, &aging6=0 for the reference.
// Animation Studio captures motion by default. Use &ageProof for measured stills.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 73;
    Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function trigger(page, { sleep, outDir }) {
  for (let i = 0; i < 490 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  const result = await page.evaluate(async () => {
    const { ctx, game } = window.__op2;
    const { time, physics, gore, render, player } = ctx;
    const { camera, renderer } = render, canvas = renderer.domElement;
    const { HumanoidBone: B } = await import('/src/characters/rig.ts');
    const { MessTuning, MESS } = await import('/src/gore/mess.ts');
    const { Gore6 } = await import('/src/core/gore6.ts');
    const params = new URLSearchParams(location.search);
    const mode = params.get('ageCase') ?? 'board', proof = params.has('ageProof');
    const v = (x = 0, y = 0, z = 0) => player.position.clone().set(x,y,z);
    const pool = ctx.characters.bloodPool, debris = ctx.world.objects.walls.debris;
    const check = (q, msg) => { if (!q) throw Error(msg); };
    const run = game.frame.bind(game), clock = time.tick.bind(time);
    game.frame = time.tick = () => {};
    window.__lab.settings.overlay = false;
    ctx.enemies.reset();
    ctx.fx.clear();
    player.teleport(v(3.7,0.1,7.2), 0);
    render.dynamicResolution.enabled = false;
    render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    let seed = 487;
    Math.random = () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
    time.clearScales();
    const images = [], trace = [], contacts = [];
    let track = false;
    const drop = (x, z) => {
      const c = ctx.characters.spawn('trooper');
      render.scene.add(c.root);
      c.root.position.set(x, 0.36, z);
      c.root.rotation.x = -Math.PI/2;
      c.root.updateMatrixWorld(true);
      gore.ragdoll(c, { limp:true, velocity:v(0,-0.6,0) });
      return gore.owned.get(c);
    };
    const old = drop(2,7), rag = old.rag;
    const owner = () => gore.bodies.find(b => b.rag === rag);
    const archived = () => gore.farBodies.find(b => b.rag === rag);
    const chest = () => owner().char.bones[B.chest].getWorldPosition(v());
    const tick = (n = 1, draw = true) => {
      for (let i = 0; i < n; i++) {
        clock(1/60);
        physics.step(time.dt);
        if (track) debris.update(time.dt);
        gore.update();
        if (track) ctx.fx.update();
        const c = draw && owner()?.char;
        if (c) {
          c.root.updateMatrixWorld(true);
          c.skeleton.update();
        }
      }
    };
    const settle = () => {
      for (let i = 0; i < 720 && rag.active; i++) tick();
      check(!rag.active, 'Body did not settle');
    };
    const view = (center, offset, fov = 36, across = false) => {
      camera.position.copy(center).add(offset);
      camera.up.set(...(across ? [-1,0,0] : offset.z > 1 ? [0,1,0] : [0,0,-1]));
      camera.lookAt(center);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    const snap = name => {
      if (!proof) return;
      render.render();
      check(!renderer.getContext().getError(), 'WebGL error ' + name);
      const body = owner(), far = archived();
      const layer = body ? pool.layerOf(body.char) : -1;
      trace.push({ name, t: +time.elapsed.toFixed(3), far: !!far, active: rag.active, dry: (body ?? old).dry,
        hits:body?.char.book.cells.map(c => c.hits), center:rag.center.toArray(), layer, distance:camera.position.distanceTo(rag.center),
        player:mode === 'walk' ? player.position.toArray() : undefined,
        wakes:gore.mess.stats().pushWakes, board:debris.moving[0]?.p.toArray() });
      images.push({ name, image:canvas.toDataURL('image/webp',0.97).split(',')[1] });
    };
    const hitAt = p => gore.raycastCorpses(p.clone().add(v(0,1)),v(0,-1),2,true);
    const strike = hit => {
      check(hit?.surface?.part === -1, 'Missed fitted surface');
      gore.damageCorpse(hit, { type:'bullet', amount:14, force:5, point:hit.point.clone(),
        dir:v(0,-1), source:'smg', bone:hit.bone, region:hit.region });
    };
    const coverage = c => {
      const layer = pool.layerOf(c);
      return layer < 0 ? new Uint8Array(65536) : pool.data.slice(layer * 131072, (layer + 1) * 131072).filter((_,i) => !(i & 1));
    };
    settle();
    const start = chest(), sites = [v(0.095,0,0.06),v(-0.09,0,0.08),v(-0.055,0,0.184)];
    view(start.clone().add(v(0,0.1,0.11)),v(0,0.9,0.04));
    old.char.setLod(0,true);
    for (const [i,offset] of sites.entries()) {
      const hit = hitAt(start.clone().add(offset));
      strike(hit);
      if (!i) { strike(hit); strike(hit); }
      gore.bleedWound(old.char, hit.bone, hit.point, 2, { normal:hit.normal, duration:2.1, soak:0.6 });
    }
    settle();
    tick(240);
    ctx.fx.clear();
    old.char.setLod(0,true);
    const target = chest().add(sites[0]), macro = chest().add(v(0,0.1,0.11));
    const resting = rag.center.clone();
    view(macro,v(0,0.82,0.04));
    snap('fresh');
    const walking = mode === 'approach' || mode === 'walk';
    if (walking) {
      drop(-4,-4);
      tick(420);
    }
    const before = coverage(old.char), prepared = old.char.snapshot();
    const positions = old.char.bones.map(b => b.getWorldPosition(v()));
    if (walking) {
      MessTuning.eased = { ...MESS.standard, drawn:1, full:0 };
      view(resting,v(0,1.6,18),62);
      tick(33);
    } else check(gore.bake(old), 'Failed to bake');
    const far = archived(), away = time.elapsed;
    check(far, 'No far slot');
    const meta = { enabled:Gore6.aging, mode, size:[canvas.width, canvas.height],
      paintBytes:far.snap.paint?.pixels.byteLength ?? 0, painted:before.filter(x=>x).length,
      bendBytes:far.snap.folds?.reduce((n,b)=>n+b.points.byteLength, 0) ?? 0,
      foldNames:far.snap.folds?.reduce((n,b)=>n+b.layout.length, 0) ?? 0 };
    // Five minutes of fixed-step simulation, with no rendering in between.
    tick(18000,false);
    check(far === archived() && !rag.active && time.elapsed - away > 299.99, 'Did not remain baked');
    meta.elapsed = time.elapsed - away;
    meta.drift = resting.distanceTo(rag.center);
    const inspect = () => {
      const c = owner().char, snap = c.snapshot();
      const after = coverage(c);
      meta.coverageChanges = before.filter((b,i) => b !== after[i]).length;
      meta.footprintChanges = before.filter((b,i) => !!b !== !!after[i]).length;
      meta.coverageRetained = after.reduce((n,b)=>n+b,0) / before.reduce((n,b)=>n+b,0);
      meta.meanByteError = before.reduce((n,b,i)=>n+Math.abs(b-after[i]), 0) / before.length;
      meta.poseChanges = prepared.pose.filter((b,i) => b !== snap.pose[i]).length;
      meta.bendsMatch = !!snap.folds?.length && snap.folds.length === prepared.folds?.length &&
        snap.folds.every((b,i) => b.points.length === prepared.folds[i].points.length && b.points.every((p,j) => p === prepared.folds[i].points[j]));
      meta.restDry = owner().dry;
    };
    const spray = gore.blood.spray.bind(gore.blood);
    let measuring = false;
    gore.blood.spray = (...args) => {
      if (measuring) contacts.push({ count:args[2], speed:args[3], size:args[5] });
      return spray(...args);
    };
    let frame = 0, advance;
    if (mode === 'pressure') {
      // Reuse the same atlas slots with high-priority clients. Leave the
      // old layer occupied. The next available slot must take the print.
      check(proof && Gore6.aging && pool.activeCount === 0,'Need a clean pool');
      const clients = Array.from({ length:32 }, () => ({ setBloodMapLayer() {} }));
      for (const c of clients) pool.acquire(c, 3, time.elapsed);
      hitAt(target);
      tick(6);
      const first = owner().char.bloodMapLayer;
      check(pool.activeCount === 32 && !first,'A busy slot was stolen');
      snap('occupied');
      const index = pool.layerOf(clients[23]);
      pool.release(clients[23]);
      tick();
      const restored = owner().char.bloodMapLayer;
      const retained = clients.filter(c => pool.layerOf(c) >= 0).length;
      check(restored === index + 1 && retained === 31, 'Reclaimed another active slot');
      inspect();
      snap('reclaimed');
      meta.pressure = { first, restored, retained, count:pool.activeCount };
      return { ...meta, trace, contacts, images };
    } else if (mode === 'load') {
      const { propContacts } = await import('/src/gore/restProps.ts');
      const fields = propContacts.get(physics), q = camera.quaternion.clone().identity();
      for (let i = 0; i < 72; i++) {
        const pos = resting.clone().add(v((i%9 - 4) * 0.22,0.065,(Math.floor(i/9) - 4) * 0.58));
        debris.throw('plywood', pos, q, v(0.09,0.12,0.28),v(4,0,0),0,1);
      }
      physics.flushQueries();
      const loaded = fields?.movers.length;
      const ignore = () => true; // Visit the whole contact budget without consuming a piece.
      const times = [];
      let queries = 0, checks = 0;
      for (let i = 0; i < 32; i++) {
        const t = performance.now();
        for (let n = 0; n < 72; n++) {
          fields.step(1/60, player.position, ignore);
          queries = Math.max(queries,fields.scans);
          checks = Math.max(checks,fields.checks);
        }
        if (i >= 4) times.push((performance.now()-t)/72);
      }
      times.sort((a,b)=>a-b);
      meta.load = { fragments:debris.bodies, loaded, queries, checks, calls:times.length*72, medianMs:times[14], p95Ms:times[26] };
      const { packPaint, unpackPaint } = await import('/src/characters/anatomy/settledPaint.ts');
      const raw = new Uint8Array(before.length*2), dst = raw.slice(), bounds = {};
      for (let i = 0; i < before.length; i++) {
        raw[2*i] = before[i];
        raw[2*i+1] = before[i] ? 180 : 0;
      }
      const median = action => {
        const ms = [];
        for (let i = 0; i < 20; i++) {
          const t = performance.now();
          for (let n = 0; n < 16; n++) action();
          if (i > 3) ms.push((performance.now()-t)/16);
        }
        return ms.sort((a,b)=>a-b)[8];
      };
      let saved;
      meta.load.packMs = median(() => { saved = packPaint(raw,0,256,0); });
      meta.load.unpackMs = median(() => { dst.fill(0); unpackPaint(saved,dst,0,256,300,bounds); });
      return { ...meta, trace, contacts, images };
    } else if (mode === 'walk') {
      // One real movement input drives the entire walk, collision and
      // release. Preserve the one-drawn-body pressure for this fixture.
      const limit = MessTuning.eased;
      player.teleport(resting.clone().add(v(0,0,18)).setY(0.06),0);
      camera.up.set(0,1,0);
      ctx.camera.setBaseFov(62);
      const from = player.position.clone();
      let moving = false;
      advance = () => {
        const dz = player.position.z - resting.z;
        const walk = frame >= 5 && dz > 0.35 && frame < 230;
        if (moving !== walk) ctx.input.simulate('forward', moving = walk);
        player.pitch = Math.atan2(-1.55, Math.max(0.44, dz+0.16));
        MessTuning.eased = limit;
        clock(1/60);
        run(false);
        if (!meta.promoted && owner()) {
          meta.promoted = camera.position.distanceTo(rag.center);
          inspect();
        }
        if (rag.active && !meta.wakeFrame) meta.wakeFrame = frame;
        meta.walked = player.position.distanceTo(from);
      };
      advance();
    } else if (mode === 'approach') {
      snap('away');
      if (proof) {
        player.teleport(resting.clone().add(v(0,0,14)), Math.PI);
        view(resting,v(0,1.6,14),62);
        snap('switch-before');
        tick(18);
        snap('switch-after');
        if (owner()) {
          meta.promoted = camera.position.distanceTo(rag.center);
          inspect();
        }
      }
      advance = () => {
        const z = Math.max(1.2, (proof ? 14 : 18) - frame * 0.106);
        player.teleport(resting.clone().add(v(0,0,z)), Math.PI);
        view(resting,v(0,1.6,z),62);
        tick();
        if (!meta.promoted && owner()) {
          meta.promoted = camera.position.distanceTo(rag.center);
          inspect();
        }
      };
    } else if (mode === 'surface' || mode === 'quality') {
      hitAt(target);
      check(owner(), 'Ray did not restore');
      const c = owner().char;
      c.setLod(0,true);
      c.root.updateMatrixWorld(true);
      inspect();
      tick();
      snap('returned');
      if (mode === 'quality') {
        // Diagnostic only. Hold the pose, time and lighting fixed. Compare
        // against the uncompressed coverage after the same 300 s of drying.
        const layer = pool.layerOf(c), base = layer * 131072;
        check(layer >= 0 && proof, 'Need proof mode and a restored layer');
        const restored = coverage(c), half = new Uint8Array(before.length);
        for (let y = 0; y < 256; y += 2) for (let x = 0; x < 256; x += 2) {
          const i = 256 * y + x;
          half[i] = half[i+1] = half[i+256] = half[i+257] =
            Math.round((before[i] + before[i+1] + before[i+256] + before[i+257]) / 68) * 17;
        }
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const pen = copy.getContext('2d', { willReadFrequently:true });
        const compare = (map, name) => {
          for (let i = 0; i < map.length; i++) pool.data[base + 2*i] = map[i];
          pool.slots[layer].dirty = true;
          pool.flush();
          snap(name);
          pen.drawImage(canvas,0,0);
          return pen.getImageData(0,0,canvas.width,canvas.height).data;
        };
        const delta = (a,b) => {
          let error = 0, five = 0, peak = 0;
          for (let i = 0; i < a.length; i+=4) {
            const d = Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
            if (d >= 5) five++;
            error += d;
            peak = Math.max(peak,d);
          }
          return { five, error, peak };
        };
        const quality = [];
        for (const height of [0.82,2,4.2]) {
          view(macro,v(0,height,0.04));
          const exact = compare(before,'exact-'+height);
          const coarse = delta(exact, compare(half,'coarse-'+height));
          const packed = delta(exact, compare(restored,'packed-'+height));
          const repeat = delta(exact, compare(before,'repeat-'+height));
          quality.push({ height, coarse, packed, repeat });
        }
        return { ...meta, quality, trace, contacts, images };
      }
      const cell = c.book.cells[0], bind = v(cell.cx, cell.cy, cell.cz);
      // Re-find the original root on each contact. A fixed point in the
      // room can land on a new opening once the body has moved.
      const reacquire = () => {
        let distance = Infinity;
        for (const step of [0.012,0.002]) {
          const base = target.clone();
          for (let ix = -6; ix <= 6; ix++) for (let iz = -6; iz <= 6; iz++) {
            const p = base.clone().add(v(ix*step,0,iz*step)), h = hitAt(p);
            if (h?.surface?.part !== -1 || h.bone !== cell.bone) continue;
            const d = h.surface.point.distanceTo(bind);
            if (d < distance) { distance = d; target.copy(p); }
          }
        }
        return distance;
      };
      meta.bindErrors = [];
      advance = () => {
        if (frame === 24 || frame === 54) {
          meta.bindErrors.push(reacquire());
          measuring = true;
          strike(hitAt(target));
          measuring = false;
        }
        tick();
      };
    } else {
      view(resting.clone().add(v(0,0,-0.33)),v(0,3.76,0.04),36);
      if (mode === 'board') {
        hitAt(target);
        check(owner(), 'Ray did not restore');
        inspect();
        tick(12);
        snap('returned');
      } else snap('away');
      const at = v(rag.restMin.x - 1.78,0.17,resting.z + Number(params.get('offset') ?? -0.25));
      advance = () => {
        if (frame === 12) debris.throw('plywood', at, camera.quaternion.clone().identity(),
          v(0.12,0.13,0.43),v(10.2,0.9,0.1),0,1.15);
        tick();
        if (owner() && proof) {
          const deltas = owner().char.bones.map((b,i) => b.getWorldPosition(v()).distanceTo(positions[i]));
          meta.maxBoneTravel = Math.max(meta.maxBoneTravel ?? 0, ...deltas);
        }
        if (!meta.wakeFrame && rag.active) {
          meta.wakeFrame = frame;
          meta.restoredPaint = pool.layerOf(owner().char);
        }
      };
    }
    track = true;
    if (!proof) {
      render.render();
      game.frame = () => { advance(); frame++; render.render(); };
    } else {
      const key = mode === 'walk' ? [0,18,32,54,78,95,118,132,157,178,214,260] :
        mode === 'approach' ? [12,27,43,85,119,147] : mode === 'surface' ? [16,26,45,56,84,138] : [14,21,25,29,34,41,65,102];
      for (; frame <= key.at(-1); frame++) {
        advance();
        if (key.includes(frame)) snap(mode + '-' + frame);
      }
      settle();
      tick(90);
      meta.displacement = rag.center.distanceTo(resting);
      if (mode === 'baked' && !owner()) hitAt(target);
      if (owner()) {
        view(chest().add(v(0,0.1,0.11)),v(0,0.82,0.04));
        snap('settled');
      }
    }
    return { ...meta, trace, contacts, images };
  });
  const { images, ...report } = result;
  for (const { name,image } of images) writeFileSync(join(outDir,name+'.webp'),Buffer.from(image,'base64'));
  if (images.length || report.load) writeFileSync(join(outDir,report.mode+'.json'),JSON.stringify(report,null,2));
  return report;
}
