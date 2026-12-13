// Private Test Range. Advance the real physics and gore clocks while the
// camera is fixed. Use ?motion=1 for a Studio sheet after the aged wake.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function aging(page, { sleep, outDir }) {
  for (let n = 0; n < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game?.state === 'playing'); n++) {
    await page.waitForTimeout(80);
    await sleep(64);
  }
  const result = await page.evaluate(async () => {
    const { ctx, game } = window.__op2;
    const { time, gore, render, physics } = ctx;
    const { HumanoidBone: B } = await import('/src/characters/rig.ts');
    const { EXTRA_FIRE, EXTRA_REOPEN } = await import('/src/characters/anatomy/glsl.ts');
    const { Gore4 } = await import('/src/core/gore4.ts');
    const V = ctx.player.eye.constructor, down = new V(0,-1,0);
    const opts = new URLSearchParams(location.search);
    const motion = opts.has('motion'), passive = opts.has('passive'), young = opts.has('young');
    const check = (ok, msg) => { if (!ok) throw Error(msg); };
    const images = [], log = [], drops = [], sounds = [];
    const { renderer, camera } = render, canvas = renderer.domElement, gl = renderer.getContext();
    game.frame = () => {};
    window.__lab.settings.overlay = false;
    ctx.enemies.reset();
    ctx.fx.clear();
    ctx.player.teleport(new V(3.7,0.1,7.2), 0);
    render.dynamicResolution.enabled = false;
    render.viewScene.visible = false;
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    let seed = 487;
    Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296;
    time.clearScales();
    let runEffects = false;
    const tick = (n = 1) => {
      for (let i = 0; i < n; i++) {
        time.tick(1/60);
        physics.step(time.dt);
        gore.update();
        if (runEffects) ctx.fx.update();
      }
    };
    const settle = () => {
      for (let i = 0; i < 720 && body.rag.active; i++) tick();
      check(!body.rag.active, 'Ragdoll still active');
    };
    const view = (center, height) => {
      camera.position.copy(center).add(new V(0,height,0.04));
      camera.up.set(0,0,-1);
      camera.lookAt(center);
      camera.fov = 36;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    const snap = (name, pixels = false) => {
      render.render();
      check(!gl.getError(), 'GL error ' + name);
      const far = gore.farBodies[0];
      log.push({ name, t: +time.elapsed.toFixed(3), far: !!far, active: body.rag.active,
        dry: body.dry, skin: far ? undefined : c.data[c.extras + EXTRA_FIRE * 4 + 7],
        marks: far ? far.snap.wounds.count : c.book.count, sites: far ? undefined : c.book.cells.length });
      images.push({ name, image: canvas.toDataURL('image/webp',0.98).split(',')[1] });
      if (!pixels) return;
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const pen = copy.getContext('2d',{ willReadFrequently:true });
      pen.drawImage(canvas,0,0);
      return pen.getImageData(0,0,canvas.width,canvas.height).data;
    };
    const changes = (a,b,center) => {
      const q = center.clone().project(camera);
      const x = (1+q.x)*canvas.width/2, y = (1-q.y)*canvas.height/2;
      const r = canvas.height * 0.09 / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.position.distanceTo(center));
      let near = 0, outside = 0, peak = 0, red = 0;
      for (let i=0; i<a.length; i+=4) {
        const d = Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
        if (d < 5) continue;
        peak = Math.max(peak,d);
        if ((i/4 % canvas.width-x)**2 + (Math.floor(i/4 / canvas.width)-y)**2 < r*r) {
          near++;
          red += b[i]-a[i];
        } else outside++;
      }
      return { near, outside, peak, red, radius: Math.round(r) };
    };
    let c = ctx.characters.spawn('trooper');
    render.scene.add(c.root);
    c.root.position.set(2,0.36,7);
    c.root.rotation.x = -Math.PI/2;
    c.root.updateMatrixWorld(true);
    gore.ragdoll(c, { limp:true, velocity:new V(0,-0.6,0) });
    let body = gore.owned.get(c);
    const hitAt = p => gore.raycastCorpses(p.clone().add(new V(0,1,0)),down,2,true);
    const strike = hit => gore.damageCorpse(hit,{ type:'bullet', amount:14, force:5, point:hit.point.clone(),
      dir:down.clone(), source:'smg', bone:hit.bone, region:hit.region });
    const position = bone => c.bones[bone].getWorldPosition(new V());
    settle();
    c.setLod(0,true);
    const chest = position(B.chest);
    const center = chest.clone().add(new V(0,0.1,0.11));
    view(center,0.92);
    // Two independent regions on the upper side of the same resting body.
    const sites = [new V(0.095,0,0.06), new V(-0.09,0,0.08), new V(-0.055,0,0.184)];
    for (const offset of sites) {
      const hit = hitAt(chest.clone().add(offset));
      check(hit?.surface?.part === -1, 'Missing initial surface ' + JSON.stringify(offset));
      strike(hit);
    }
    settle();
    tick(90);
    ctx.fx.clear();
    c.setLod(0,true);
    const target = position(B.chest).add(sites[0]);
    snap('fresh');
    // In the side-by-side clip both surfaces should start dry. Let the
    // legacy skin finish drying before its clock would stop in the batch.
    if (motion && !young) tick(6000);
    check(gore.bake(body),'Cannot bake');
    const old = gore.farBodies[0], batch = gore.far.buffers;
    const v0 = old.slot * gore.far.shape.slotVerts * 4;
    const end = v0 + gore.far.verts[old.slot] * 4;
    const colors = batch.color.slice(v0,end);
    const rough = batch.mat.slice(v0,end);
    snap('baked');
    const rested = time.elapsed;
    const frames = young ? 60 : motion ? 12000 : 18000;
    tick(frames);
    check(time.elapsed - rested > frames/60 - 0.01,'Clock did not run');
    check(gore.farBodies[0] === old && !body.rag.active,'Lost baked slot');
    const aged = snap('aged',true);
    const baked = { rgb:colors.filter((v,i)=>v !== batch.color[v0+i]).length,
      rough:rough.filter((v,i)=>v !== batch.mat[v0+i]).length };
    // Isolate the mesh treatment from aging floor pools and any change in lighting.
    const agedColor = batch.color.slice(v0,end), agedMat = batch.mat.slice(v0,end);
    const replace = (color,mat) => {
      batch.color.set(color,v0);
      batch.mat.set(mat,v0);
      gore.far.attrs.color.needsUpdate = gore.far.attrs.mat.needsUpdate = true;
    };
    replace(colors,rough);
    const sameScene = snap('bake-control',true);
    replace(agedColor,agedMat);
    baked.changes = changes(sameScene,aged,target);
    hitAt(target);
    check(gore.farBodies.length === 0,'Ray did not restore body');
    body = gore.bodies.find(b => b.rag === old.rag);
    c = body.char;
    c.setLod(0,true);
    c.root.updateMatrixWorld(true);
    const before = c.book.cells.map(x => x.hits), damage = c.book.cells[0];
    const loss = [damage?.loss];
    snap('restored');
    // The first impact moved the pose. Reacquire that bind-space opening
    // with precise surface rays instead of replaying an old world point.
    if (damage) {
      const bind = new V(damage.cx,damage.cy,damage.cz);
      let distance = Infinity;
      for (const step of [0.012,0.002]) {
        const base = target.clone();
        for (let ix = -6; ix <= 6; ix++) for (let iz = -6; iz <= 6; iz++) {
          const p = base.clone().add(new V(ix*step,0,iz*step));
          const h = hitAt(p);
          if (h?.surface?.part !== -1 || h.bone !== damage.bone) continue;
          const d = h.surface.point.distanceTo(bind);
          if (d < distance) { distance = d; target.copy(p); }
        }
      }
    }
    const hit = hitAt(target);
    check(hit?.surface?.part === -1,'Missing second contact');
    const aim = hit.point.clone();
    runEffects = true;
    const enabled = Gore4.aging;
    const launch = () => check(gore.fling(c,new V(137,139,0)),'Fling failed');
    if (motion) {
      view(center.clone().add(new V(0.18,0,0)),1.16);
      render.render();
      let frame = 0;
      game.frame = () => {
        if (frame === 10 && !passive) strike(hitAt(target));
        if (frame++ === 31) launch();
        tick();
        render.render();
      };
      return { enabled, before, baked, log, images:[] };
    }
    let local = false;
    const shed = gore.blood.shed.bind(gore.blood);
    gore.blood.shed = (...args) => {
      const ok = shed(...args);
      if (ok) drops.push({ t:+time.elapsed.toFixed(3), at:args[0].toArray(), size:args[2], local });
      return ok;
    };
    ctx.events.on('gore:impact', e => sounds.push({ wet:e.wet, kind:e.kind }));
    if (!passive) {
      strike(hit);
      check(body.rag.active,'Contact failed to wake');
      if (body.looseFilm) {
        const move = body.looseFilm.move.bind(body.looseFilm);
        body.looseFilm.move = (...args) => {
          local = true;
          try { return move(...args); } finally { local = false; }
        };
      }
    }
    loss.push(damage?.loss);
    const after = c.book.cells.map(x => x.hits);
    ctx.fx.clear();
    snap('wake');
    tick(54);
    c.setLod(0,true);
    const first = c.extras + EXTRA_REOPEN * 4;
    const clocks = c.data.slice(first,first+4);
    // Matched draw diagnostic. Only the four local film clocks change.
    const film = snap('reopened',true);
    c.data.fill(0,first,first+4);
    c.skeletonDirty = true;
    const control = snap('without-film',true);
    c.data.set(clocks,first);
    c.skeletonDirty = true;
    const repeat = snap('repeat',true);
    const difference = changes(control,film,aim), noise = changes(film,repeat,aim);
    if (enabled && body.dry > 0) {
      c.setDry(0);
      const wet = snap('global-control',true);
      c.setDry(body.dry);
      difference.global = changes(film,wet,aim);
    }
    settle();
    const mark = c.snapshot().reopened, again = position(B.chest);
    const secondRest = time.elapsed;
    check(gore.bake(body),'Second bake failed');
    tick(15);
    hitAt(again);
    check(!gore.farBodies.length,'Second restoration failed');
    body = gore.bodies.find(b => b.rag === old.rag);
    c = body.char;
    c.setLod(0,true);
    const second = c.snapshot().reopened;
    const preserved = mark ? second?.every((n,i)=>n === mark[i]) : !second;
    check(preserved,'Film changed while baked');
    snap('second-rest');
    const secondBake = { start:secondRest, bytes:mark?.byteLength ?? 0, preserved,
      hits:c.book.cells.map(x=>x.hits), sleep:!body.rag.active };
    launch();
    tick(17);
    view(position(B.chest).add(new V(0,0.12,0.12)),1.25);
    snap('moving');
    settle();
    const moved = position(B.chest).distanceTo(chest);
    tick(2250);
    c.setLod(0,true);
    view(position(B.chest).add(new V(0,0.10,0.11)),0.92);
    snap('settled');
    const report = { enabled, before, after, loss, size:[canvas.width,canvas.height], baked, log, difference, noise,
      drops, sounds:sounds.slice(0,8), moved, secondBake, expired:!c.snapshot().reopened };
    return { ...report, images };
  });
  const { images, ...report } = result;
  for (const {name,image} of images) writeFileSync(join(outDir,name+'.webp'), Buffer.from(image,'base64'));
  if (images.length) writeFileSync(join(outDir,'aging.json'),JSON.stringify(report,null,2));
  return report;
}
