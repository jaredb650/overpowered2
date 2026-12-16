// Controlled Range drops. Pose and initial velocity are staged, then
// the game owns the collision, liquid, motion and voices. Use TWELVE=body,
// piece or edge. Mixer capture is a separate pass paced on the sound clock.
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { recordTicks } from './lib/checkpointFilm.mjs';
import * as tap from './lib/audio-tap.mjs';
import * as steady from './lib/steady.mjs';

const live = !!process.env.OP2_SHEET, sound = !!process.env.MIX;
export async function before(page) {
  if (sound) await tap.install(page);
  await page.addInitScript(() => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
  if (!live) await steady.install(page, { seed: 19 });
}

export default async function wake(page, h) {
  const o = { scene: process.env.TWELVE ?? 'piece', rate: +(process.env.RATE ?? 0.4),
    z: +(process.env.OFF_Z ?? 0), x: +(process.env.OFF_X ?? 0), distance: +(process.env.DIST ?? 1),
    shift: +(process.env.SHIFT ?? 0), tilt: +(process.env.TILT ?? 0.15),
    height: +(process.env.EYE ?? 0.29), speed: +(process.env.SLIP ?? 1.54), seed: +(process.env.SEED ?? 71) };
  const ticks = +(process.env.TICKS ?? 130);
  if (!live) {
    await steady.ready(page);
    await steady.advance(page, 480);
    h = steady.helpers(page, h);
  }
  for (let i = 0; i < 300 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
    await page.waitForTimeout(60);
    await h.sleep(64);
  }
  if (sound) {
    await page.evaluate(() => {
      const { audio } = window.__op2.ctx;
      audio.setVolumes(0.92, 1, 0);
      audio.unlock();
    });
    for (let i = 0; i < 1600; i++) {
      if (await page.evaluate(() => {
        const { audio } = window.__op2.ctx;
        if (!audio.loaded) audio.bank.pump({ timeRemaining: () => 16 });
        return audio.loaded;
      })) break;
      await page.waitForTimeout(7);
    }
  }
  await page.evaluate(async o => {
    const { ctx } = window.__op2;
    const { render: r, audio, physics, fx, gore } = ctx, { camera } = r;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    const canvas = r.renderer.domElement;
    window.__lab.settings.overlay = window.__lab.settings.progression = r.dynamicResolution.enabled = r.viewScene.visible = false;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(v(0, 0.02, 9.6), 0);
    const box = (pos, w, h, d, mat, solid) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), r.materials.world(mat));
      m.receiveShadow = m.castShadow = true;
      m.position.copy(pos);
      r.scene.add(m);
      return solid ? physics.addStaticBox(pos, v(w / 2, h / 2, d / 2), null, 'metal') : null;
    };
    const y = 0.72, z = 7.1;
    const tray = box(v(0, y - 0.045, z), 4, 0.09, 3.1, 'paintWhite', true);
    const body = o.scene === 'body';
    if (o.scene === 'edge') box(v(-0.128, y + 0.063, z), 0.048, 0.126, 0.85, 'steelDark', true);
    box(v(0, 1.46, z - 1.6), 6.8, 3.8, 0.03, 'concrete');
    for (const x of [-1.33, -0.76, 0.76, 1.33]) {
      box(v(x, 1.41, z - 1.58), 0.036, 3.4, 0.042, 'steelDark');
      box(v(x, y + 0.001, z), 0.017, 0.002, 3.08, 'steelDark');
    }
    physics.flushQueries();
    const { core } = fx, l = core.liquid, { flights, pools, stock } = l.runoff;
    ctx.camera.update = () => {
      const target = v(o.shift, y + (body ? 0.21 : 0.12), z);
      const offset = body ? v(-1.56, o.height, -0.73) : v(0.118, o.height, 0.79);
      camera.position.copy(target).addScaledVector(offset, o.distance);
      camera.fov = 34;
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    const subject = body && ctx.characters.spawn('trooper');
    window.supply = () => {
      fx.clear();
      if (body) gore.blood.placePool(o.x, y, z + o.z, 1.22);
      else {
        if (!pools.collect(core.bloodNow, v(o.x, y, z + o.z), v(0, 1), v(), 2.66, 0.16, tray)) throw Error('No pool');
        stock.issued += 2.66;
      }
    };
    window.drop = () => {
      let seed = o.seed, draws = 0;
      Math.random = () => { draws++; return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296; };
      const report = window.report12 = { query: location.search, trace: [], contacts: [], cues: [], start: core.bloodNow,
        ac: audio.ac?.currentTime, loaded: audio.loaded, rate: o.rate };
      const begin = audio.startVoice.bind(audio);
      audio.startVoice = (sound, opts, ...args) => {
        const voice = begin(sound, opts, ...args);
        report.cues.push({ tick: report.trace.length, ac: audio.ac?.currentTime, name: sound.def.id, started: !!voice,
          pitch: voice?.pitch, gain: voice?.gain, delay: opts.delay, local: opts.localVariation, p: opts.position?.toArray() });
        return voice;
      };
      const contact = fx.wetLanding.bind(fx);
      fx.wetLanding = (c, p, n, tangent, speed, width, rag) => {
        const accepted = contact(c, p, n, tangent, speed, width, rag);
        report.contacts.push({ tick: report.trace.length, p: p.toArray(), n: n.toArray(), relative: tangent.toArray(),
          speed, width, tray: c === tray, accepted });
        return accepted;
      };
      ctx.time.pushScale('wake', o.rate, 0, 0);
      if (body) {
        const c = subject;
        r.scene.add(c.root);
        c.setLod(0, true);
        c.root.position.set(-0.26, y + 1.04, z + 1.35);
        c.root.rotation.set(-Math.PI / 2 + 0.08, 0, 0, 'YXZ');
        c.root.rotateOnWorldAxis(v(0, 0, 1), o.tilt);
        c.root.updateMatrixWorld(true);
        const local = v(-0.05, 1.39, 0.153), joint = c.bones[2];
        const world = joint.localToWorld(local.clone().sub(c.a.bindPositions[2]));
        c.wound({ kind: 2, family: 2, bone: 2, point: world, dir: v(0, 0, -1).transformDirection(joint.matrixWorld),
          radius: 0.031, depth: 0.081, ragged: 0.4, surface: { point: local, normal: v(0, 0, 1), mask: 1, part: -1 } });
        const velocity = v(o.speed, -4.75, 0);
        gore.ragdoll(c, { limp: true, velocity });
        for (const p of gore.owned.get(c).rag.parts) {
          p.body.setLinvel(velocity, true);
          p.body.setAngvel(v(), true);
        }
      } else {
        gore.chunks.spawn('liver', -0.172 * o.speed, y + 0.73, z - 0.018, o.speed, -2.88, 0.095,
          0.14, new T.Quaternion().setFromAxisAngle(v(0, 1), 1.24), 0);
      }
      const sync = l.sync.bind(l);
      l.sync = now => {
        sync(now);
        const piece = gore.chunks.organPieces[0], f = pools.slots.find(q => q.support.collider && q.wake);
        const b = body ? gore.owned.get(subject)?.rag.partFor(2) : piece;
        report.trace.push({ t: now - report.start, ac: audio.ac?.currentTime, quality: r.qualityLevel, draws,
          p: b?.p.toArray(), q: b?.q?.toArray(), load: f?.wake.amount, spent: f?.wake.sent,
          profile: now - f?.wake.start < 0.006 ? { cover: Array.from(f.wake.cover), reach: Array.from(f.wake.reach) } : undefined,
          mass: l.balance(), wake: { ...pools.stats }, probes: l.stats.probes,
          audio: { ...flights.sound.stats }, flight: { ...flights.stats }, calls: r.renderer.info.render.calls,
          gl: r.renderer.getContext().getError() });
      };
      return report.ac;
    };
  }, o);
  await h.sleep(608);
  await page.evaluate(() => window.supply());
  await h.sleep(448);
  if (sound) {
    const count = await tap.start(page);
    if (!count) throw Error('No running audio context');
    await page.waitForTimeout(240);
  }
  const start = await page.evaluate(() => window.drop());
  if (live) return o;
  if (sound) {
    const ready = await page.evaluate(() => window.__audioTap.contexts());
    if (!ready.some(c => c.state === 'running')) throw Error('Mixer muted');
    for (let i = 0; i < ticks; i++) {
      const ac = await page.evaluate(() => window.__op2.ctx.audio.ac.currentTime);
      const left = i * 16 - 1000 * (ac - start);
      if (left > 0) await page.waitForTimeout(Math.min(left, 24));
      await steady.frames(page, 1);
    }
    await page.waitForTimeout(500);
    // The worklet recorder waits 120 ms for its final block on the
    // page clock. Advance that clock after detaching the trace.
    await page.evaluate(() => {
      window.result12 = structuredClone(window.report12);
      window.pendingMix = window.__audioTap.stop();
    });
    await steady.advance(page, 144);
    const tracks = (await page.evaluate(() => window.pendingMix)).tracks;
    const track = tracks.sort((a, b) => b.peak - a.peak)[0];
    if (!track || track.peak < 0.001) throw Error('Missing audio');
    writeFileSync(join(h.outDir, 'room.pcm'), Buffer.from(track.pcm, 'base64'));
    await page.evaluate(info => { window.result12.capture = info; },
      { first: track.firstFrame, samples: track.frames, rate: track.sampleRate, peak: track.peak });
  } else await recordTicks(page, h.outDir, ticks);
  return page.evaluate(() => window.result12 ?? window.report12);
}
