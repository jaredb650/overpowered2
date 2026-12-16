// Replay two adjacent openings or several contacts on one measured surface.
// Uses the same held Range pose and actual front triangle lookup as the old-site check.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as steady from './lib/steady.mjs';
import { fitRange, before as range } from './gore6-punctures.mjs';
export async function before(page) {
  if (!process.env.SHEET) await steady.install(page, { seed: 221 });
  await range(page);
}
export default async function seams(page, { outDir }) {
  // Studio may be in another checkout. Its clock owns the page's request
  // tracker, so let that same instance finish loading the Range.
  const clock = process.env.SHEET
    ? await import(pathToFileURL(resolve('tools/scripts/lib/steady.mjs')).href)
    : steady;
  await clock.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'", grace: 18 });
  await page.evaluate(() => {
    let seed = 572;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const { ctx } = window.__op2;
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = 1;
    ctx.time.frame = 60;
  });
  await fitRange(page);
  const opt = {
    repeat: (process.env.REOPEN || '').split(',').filter(Boolean).map(Number),
    aim: (process.env.AIM || '0,0,0').split(',').map(Number),
    lift: +(process.env.LIFT ?? 0.064),
    eject: !!process.env.EJECT, track: !!process.env.TRACK,
    solid: !!process.env.SOLID, slice: !!process.env.SLICE, tilt: +(process.env.TILT ?? 0.29),
    x: +(process.env.X ?? -0.048), y: +(process.env.Y ?? 1.39),
    family: +(process.env.FAMILY ?? 1), motion: !!process.env.MOTION,
    gap: +(process.env.GAP ?? 0), radius: +(process.env.R ?? 0.013),
    setback: +(process.env.DIST ?? 0.285), yaw: +(process.env.YAW ?? -0.035),
    n: +(process.env.N ?? 4), hz: +(process.env.HZ ?? 120), spacing: +(process.env.STEPS ?? 26),
    tail: +(process.env.TAIL ?? 28), film: !!process.env.FILM, sheet: !!process.env.SHEET,
    start: +(process.env.START ?? 0),
  };
  const { frames, ...report } = await page.evaluate(async o => {
    const { c, ctx, r, camera, locate, hit, axis, side, place, V } = window.__fit;
    const { captureEdges } = await import('/src/characters/anatomy/looseMaterial.ts');
    // Freeze the same bind pose even when optional actors finish loading
    // at different times and consume a different number of idle pose draws.
    c.skeleton.pose();
    c.root.position.set(0, 0, 5.15);
    c.root.quaternion.identity();
    c.root.updateMatrixWorld(true);
    c.skeletonDirty = true;
    axis.set(0, 0, 1).transformDirection(window.__fit.bone.matrixWorld);
    side.set(1, 0, 0).transformDirection(window.__fit.bone.matrixWorld);
    const a = locate(o.x, o.y, 1), b = locate(o.x + o.gap, o.y + 0.002, 1);
    const target = place(new V(...a.slice(0, 3))).addScaledVector(side, o.gap / 2);
    camera.position.copy(target).addScaledVector(axis, o.setback).addScaledVector(side, o.yaw);
    camera.position.y += 0.024;
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const surface = r.renderer.domElement, gl = r.renderer.getContext();
    const frames = [], samples = [], poses = [], chain = new Uint8Array(c.bones.length).fill(1);
    let calls = 0;
    const random = Math.random;
    // Asset readiness and earlier idle draws can vary between processes.
    // Start the same stream at the first contact, then leave it running.
    let seed = 491;
    Math.random = () => { calls++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
    let tick = 0, piece, origin;
    const step = () => {
      const touch = tick % o.spacing === 0 && tick < o.n * o.spacing;
      ctx.time.elapsed += 1 / o.hz;
      if (touch && o.slice && tick === (o.n-1) * o.spacing) {
        const along = new V(Math.cos(o.tilt), Math.sin(o.tilt), 0).transformDirection(window.__fit.bone.matrixWorld);
        c.wound({ kind: 3, family: 5, bone: 2, point: place(new V(...a.slice(0,3))), dir: axis.clone().negate(),
          along, travel: along, traverse: true, length: 0.13, radius: 0.012, depth: 0.08, ragged: 0.22 });
      } else if (touch) hit(...(o.gap && tick / o.spacing % 2 ? b : a), o.radius, o.family);
      if (o.eject && tick === o.n * o.spacing) {
        origin = c.organInjuries?.map(({ surface, ...rest }) => ({ ...rest,
          section: surface && [surface.lining.length, surface.faces.length / 3] }));
        ctx.gore.blowOut(c, { source: 'harrow', amount: 200, type: 'bullet', bone: 2,
          point: target.clone().addScaledVector(axis, -0.23),
          dir: axis.clone().addScaledVector(side, -0.23).normalize(), force: 1 });
        piece = ctx.gore.chunks.aliveOrgans.at(-1);
        if (!piece) throw Error('Missing spill');
      }
      let spill, follow;
      if (piece) {
        ctx.physics.step(1 / o.hz);
        ctx.gore.chunks.update(1 / o.hz);
        if (o.track) {
          camera.position.copy(piece.p).addScaledVector(axis, o.setback).addScaledVector(side, o.yaw);
          camera.position.y += o.lift;
          camera.lookAt(piece.p);
          camera.updateMatrixWorld();
        }
        if (o.repeat.length) {
          ctx.time.dt = ctx.time.realDt = 1 / o.hz;
          ctx.time.frame++;
          const k = o.repeat.indexOf(tick);
          if (k >= 0 && piece.alive) {
            const dir = piece.p.clone().addScaledVector(side, o.aim[k] ?? 0).sub(camera.position).normalize();
            const chunks = ctx.gore.chunks;
            const distance = chunks.raycastOrgan(camera.position, dir, 1.8);
            follow = { distance, same: chunks.organHit === piece, resting: piece.restedAt >= 0 };
            if (distance >= 0 && follow.same) {
              const point = camera.position.clone().addScaledVector(dir, distance);
              ctx.gore.damageCorpse({ handle: chunks.organHit, bone: -1, point, normal: dir.clone().negate() },
                { type: 'bullet', source: 'range', point, dir, amount: 44, force: 1 });
            }
          }
          ctx.fx.update();
        }
        const damage = ctx.gore.chunks.meshes.get(piece.kind).geometry.attributes.aOrganDamage;
        const slot = piece.slot * 4;
        const detail = piece.detail;
        spill = { alive: piece.alive, cuts: detail?.section?.material?.cuts, loss: detail?.section?.material?.loss,
          follow, kind: piece.kind, gone: c.organsGone, origin, p: piece.p.toArray(), q: piece.q.toArray(),
          elements: detail?.flex?.volume.length, displacement: detail?.flex?.peak, steps: detail?.flex?.steps,
          detailed: detail?.mesh.visible, indices: detail?.mesh.geometry.drawRange.count,
          hidden: ctx.gore.chunks.meshes.get(piece.kind).instanceMatrix.array[piece.slot * 16 + 1] === 0 &&
            ctx.gore.chunks.meshes.get(piece.kind).instanceMatrix.array[piece.slot * 16] === 0,
          cut: damage && Array.from(damage.array.slice(slot, slot+4)) };
      }
      r.render();
      const folds = captureEdges(c.inside, chain) ?? [];
      if (touch) poses.push(folds.map(s => s.layout));
      const geo = c.inside?.getObjectByName('torn-surface')?.geometry;
      let travel;
      if (o.motion) {
        const body = c.book.bulk?.grid?.[0];
        let peak = 0, slip = 0;
        if (body) {
          const { u, mounted } = body;
          for (let i = 0, j = 0; i < u.length; i += 4, j += 6) {
            peak = Math.max(peak, Math.hypot(u[i], u[i + 1], u[i + 2]));
            if (mounted) slip = Math.max(slip, Math.hypot(mounted[j] - u[i], mounted[j + 1] - u[i + 1], mounted[j + 2] - u[i + 2]));
          }
        }
        travel = { peak, slip };
      }
      let solid;
      if (o.solid) {
        solid = folds.flatMap(f => {
          if (!f.solid) return [];
          const { points, outer, inner } = f.solid;
          let peak = 0, maxSpeed = 0, set = 0;
          for (let j = 0; j < points.length; j += 9) {
            peak = Math.max(peak, Math.hypot(points[j], points[j+3], points[j+6]) * 1e-5);
            set = Math.max(set, Math.hypot(points[j+1], points[j+4], points[j+7]) * 1e-5);
            maxSpeed = Math.max(maxSpeed, Math.hypot(points[j+2], points[j+5], points[j+8]) * 1e-4);
          }
          return [{ outer, inner, free: points.length / 9, peak, maxSpeed, set }];
        });
      }
      const organs = o.solid ? geo?.userData.injuries ?? [] : undefined;
      samples.push({ tick, spill, travel, solid, organs, calls, draws: r.renderer.info.render.calls, tris: r.renderer.info.render.triangles,
        points: geo?.attributes.position.count, error: gl.getError(),
        sites: c.book.cells.map(p => [p.hits, p.radius, p.loss, p.breaks]),
        seams: folds.flatMap(f => f.seams ? [Array.from(f.seams)] : []) });
      if (o.film && tick >= o.start) frames.push(surface.toDataURL('image/jpeg', 0.976).split(',')[1]);
      tick++;
    };
    if (o.sheet) {
      while (tick <= o.start) step();
      for (const item of document.querySelectorAll('body > :not(canvas)')) if (!item.contains(surface)) item.style.display = 'none';
      // The live sheet only needs its entry pose. Keep its child-process
      // JSON small and avoid accumulating samples for the rest of the take.
      samples.splice(0, samples.length - 1);
      requestAnimationFrame(function update() {
        samples.length = 0;
        step();
        requestAnimationFrame(update);
      });
    } else {
      const end = (o.n - 1) * o.spacing + o.tail;
      while (tick < end) step();
      Math.random = random;
    }
    return { frames, samples, poses, camera: [...camera.position.toArray(), ...camera.quaternion.toArray()],
      width: surface.width, height: surface.height, query: location.search, lost: gl.isContextLost() };
  }, opt);
  for (const [i, image] of frames.entries()) {
    writeFileSync(join(outDir, String(i + opt.start).padStart(4, '0') + '.jpg'), Buffer.from(image, 'base64'));
  }
  if (report.lost || report.samples.some(s => s.error)) throw Error('Range drawing failed');
  return { opt, ...report };
}
