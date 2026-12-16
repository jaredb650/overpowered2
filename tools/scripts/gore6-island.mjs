// Controlled contacts on an in-game surface, with independent camera and optional readback.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const paths = {
  dart: [[0, -90], [85, 61], [0, 0], [-85, 61]],
  v: [[-79, -69], [79, -69], [79, 64], [0, -14], [-79, 64]],
  l: [[-80, -69], [80, -69], [80, -6], [-5, -6], [-5, 77], [-80, 77]],
};

// Optional direct check of the shipped fragment code against the CPU
// decoder. Pass the exact saved opening, including all packed bits.
async function compareDistances(opening) {
  const { ISLAND_COMMON, islandDistance } = await import('/src/characters/anatomy/islandShape.ts');
  const size = 128, gl = new OffscreenCanvas(size, size).getContext('webgl2');
  if (!gl?.getExtension('EXT_color_buffer_float')) throw Error('Float readback unavailable');
  const program = gl.createProgram();
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  };
  shader(gl.VERTEX_SHADER, `
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    uniform vec4 a1, a2;
    uniform float depth;
    out vec4 colour;
    ${ISLAND_COMMON}
    void main() {
      vec3 d = vec3((gl_FragCoord.xy - 64.0) * (a1.w / 61.0), depth), radial;
      colour = vec4(op2Island(d, a1, a2, radial), d);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  const target = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, target);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA32F, size, size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, target);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('Float framebuffer incomplete');
  const d = new Float32Array(opening), pixels = new Float32Array(size * size * 4);
  gl.uniform4fv(gl.getUniformLocation(program, 'a1'), d.subarray(4, 8));
  gl.uniform4fv(gl.getUniformLocation(program, 'a2'), d.subarray(8));
  let count = 0, positive = 0, signErrors = 0, maxError = 0;
  for (const z of [0, 0.032, -0.05, 0.044, -0.073]) {
    gl.uniform1f(gl.getUniformLocation(program, 'depth'), z);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, pixels);
    if (gl.getError()) throw Error('WebGL readback error');
    for (let i = 0; i < pixels.length; i += 4) {
      const cpu = islandDistance(d, 0, pixels[i + 1], pixels[i + 2], pixels[i + 3]), gpu = pixels[i];
      count++;
      if (cpu > 0) positive++;
      if ((cpu > 0) !== (gpu > 0)) signErrors++;
      maxError = Math.max(maxError, Math.abs(cpu - gpu));
    }
  }
  return { count, positive, signErrors, maxError };
}

export async function before(page) {
  await page.addInitScript(() => {
    let seed = 221;
    window.draws = 0;
    Math.random = () => {
      window.draws++;
      return (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function island(page, { outDir }) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  const path = paths[process.env.NOTCH];
  if (process.env.NOTCH && !path) throw Error('NOTCH must be dart, v or l');
  const sides = path ? path.length : Number(process.env.SIDES || 3);
  const { samples, images, opening } = await page.evaluate(async ({
    all, pair, orbit, track, web, sides, y, x, size, speed, count, tilt, interrupt, diag, path, reverse, wind, radius, sync,
  }) => {
    const { ctx, game } = window.__op2, lab = window.__lab, r = ctx.render;
    const camera = r.camera, V = ctx.player.eye.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    // Keep post-process grain and skin response aligned across comparison runs.
    if (sync) ctx.time.realElapsed = ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.frame = 0;
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    ctx.player.teleport(new V(0, 0.1, 9), 0);
    ctx.weapons.give("lance"); ctx.weapons.switchTo("lance"); ctx.weapons.refillMagazines();
    for (let i = 0; i < 40; i++) step();
    const actor = lab.spawner.place('trooper', new V(0, 0, 5.15), 'off');
    actor.yaw = 0;
    for (let i = 0; i < 50; i++) step();
    const c = actor.char, bone = c.bones[2];
    c.setLod(0, true);
    // The normal ready pose holds equipment directly in front of this sample.
    for (let i = 5; i <= 10; i++) {
      c.bones[i].rotation.set(0, 0, i === 5 ? 0.26 : i === 8 ? -0.26 : 0);
      c.bones[i].updateMatrix();
    }
    for (const p of c.props) if (p.bone === 10) p.object.visible = false;
    c.skeletonDirty = true;
    c.root.updateMatrixWorld(true);
    const target = bone.localToWorld(new V(x, y, 0.154).sub(c.a.bindPositions[2]));
    const axis = new V(0, 0, 1).transformDirection(bone.matrixWorld);
    const side = new V(1, 0, 0).transformDirection(bone.matrixWorld);
    camera.position.copy(target).addScaledVector(axis, 0.583).addScaledVector(side, -0.04);
    camera.position.y += 0.065;
    camera.fov = 31;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.viewScene.visible = false;
    const samples = [], images = [];
    const place = p => bone.localToWorld(p.sub(c.a.bindPositions[2]));
    const travel = p => p.transformDirection(bone.matrixWorld);
    const field = ctx.gore.fabric;
    const dt = 1 / speed;
    const points = path ? path.map(([u, v]) => new V(u / 1000, v / 1000)) :
      sides === 3 ? [new V(-0.088, -0.052), new V(0.088, -0.052), new V(0, 0.094)] :
      Array.from({ length: sides }, (_, i) => {
        const a = (2 * i - 1) * Math.PI / sides - Math.PI / 2;
        return new V(Math.cos(a) * (0.091 + 0.011 * Math.sin(a)), 0.074 * Math.sin(a) + 0.008 * Math.cos(2 * a));
      });
    const pts = points.map(v =>
      v.multiplyScalar(size * (web ? 0.412 : 1)).applyAxisAngle(new V(0, 0, 1), tilt)
        .add(new V(x, y, web ? 0.154 : 0.128)));
    const times = sides === 3 ? [8, 35, 65] : pts.map((_, i) => Math.round(8 + 57 * i / (sides - 1)));
    const strike = k => {
      const j = reverse ? sides - 1 - k : k;
      const a = pts[j], b = pts[(j + 1) % sides], diff = b.clone().sub(a), length = 0.65 * diff.length();
      if (wind < 0 || (wind === 0 && k % 2)) diff.negate();
      const hit = web ? { kind: 2, family: 2, bone: 2, point: place(a.clone()), dir: travel(new V(0, 0, -1)),
        radius: 0.029 * size, depth: 0.074, ragged: 0.46, surface: { point: a.clone(), normal: new V(0, 0, 1), mask: 1, part: -1 },
      } : { kind: 3, bone: 2, family: 5, point: place(a.clone().lerp(b, 0.5)), dir: travel(new V(0, 0, -1)),
        radius, depth: 0.088, ragged: 0.13, along: travel(diff.normalize()), length };
      c.wound(hit);
      const before = window.draws;
      field.hit(c, hit);
      return window.draws - before;
    };
    const costs = [];
    if (diag) for (const [obj, name] of [[field, 'lift'], [c, 'liftPatch'], [c, 'showInside']]) {
      const call = obj[name].bind(obj);
      obj[name] = (...args) => {
        const start = performance.now(), result = call(...args);
        costs.push([name, performance.now() - start]);
        return result;
      };
    }
    const look = target.clone(), initialDraws = window.draws;
    if (path) look.y += 0.007;
    for (let i = 0; i < count; i++) {
      tick(dt);
      const spent = times.includes(i) ? strike(times.indexOf(i)) : 0;
      if (interrupt && i === 70) field.blast(target, 0.52, 36);
      const before = window.draws, start = performance.now();
      field.update(dt);
      const cpu = performance.now() - start, draws = window.draws - before + spent;
      const piece = field.lifted[0], m = piece?.motion, mesh = piece?.surface.mesh, cut = piece?.surface.cut;
      if (orbit || track) {
        const u = Math.min(i / 128, 1);
        const yaw = (track ? 0.71 : 0.46) * Math.sin(Math.PI * (u - 0.39));
        const distance = (path ? 0.59 : 0.532) - 0.152 * Math.sin(Math.PI * u);
        if (track && m) {
          if (path) {
            // The fan hub sits deep in the corner of an L. Keep both
            // arms in frame by following the mean rim position.
            const middle = m.p[0].clone();
            for (let j = 1; j < 6; j++) middle.add(m.p[j]);
            look.lerp(middle.multiplyScalar(1 / 6), Math.min(1, (i - 65) / 11));
          } else look.lerp(m.centre, Math.min(1, (i - 65) / 15));
        }
        camera.position.copy(look).addScaledVector(axis, distance * Math.cos(yaw)).addScaledVector(side, Math.sin(yaw) * distance);
        camera.position.y += 0.11 - 0.089 * u + (track && m ? Math.min(0.19, (i - 65) * 0.0014) : 0);
        camera.lookAt(look);
        camera.updateMatrixWorld();
      }
      r.render();
      samples.push({ i, cpu, draws, rng: window.draws - initialDraws, calls: r.renderer.info.render.calls, queued: !!field.candidate, active: field.count,
        sites: c.book.cells.length, lines: c.book.incisions?.length, opens: c.opens.count, quality: r.qualityLevel,
        held: m?.held, source: piece?.patch.perimeter, radius: piece?.patch.radius, coverage: cut?.coverage,
        notched: piece?.patch.notched, nodes: m?.p.length,
        offset: cut?.offset, vertices: cut?.vertices.length, rigid: cut?.rigid, centre: m?.centre.toArray(), ink: piece?.ink,
        volume: m?.leastVolumeRatio, height: m && Math.min(...m.p.map(v => v.y)), speed: m && Math.max(...m.velocity.map(v => v.length())),
        rest: m?.rest, support: piece?.support[0].supported, n: m?.normal.toArray(),
        ...(i === 65 ? { patch: field.candidate?.patch, cells: c.book.cells, costs } : {}) });
      if (all || [0, 8, 14, 33, 35, 39, 50, 64, 65, 66, 69, 73, 78, 81, 87, 93, 98, 101, 110, 121, 132, 144, 152, 164, 190].includes(i)) {
        const take = prefix => images.push([i, r.renderer.domElement.toDataURL(pair ? 'image/png' : 'image/webp', 0.97).split(',')[1], prefix]);
        take('');
        if (pair && mesh) {
          const head = c.opens.base;
          mesh.visible = false;
          r.render();
          take('opening-');
          if (diag && i === 93) {
            for (const [key, obj] of [['backing', c.backing], ['interior', c.inside], ['skin', c.mesh],
              ['lips', c.inside.getObjectByName('torn-surface')]]) {
              const visible = obj.visible;
              obj.visible = false;
              r.render();
              take('no-' + key + '-');
              obj.visible = visible;
            }
            const g = c.inside.geometry;
            c.inside.geometry = c.a.interiorFar;
            r.render(); take('far-');
            c.inside.geometry = g;
            const depth = c.data[head + 12];
            for (const value of [0.39, 0.5, 0.78]) {
              c.data[head + 12] = value;
              c.skeleton.boneTexture.needsUpdate = true;
              r.render(); take('d-' + value + '-');
            }
            c.data[head + 12] = depth;
          }
          const saved = c.data[head];
          c.data[head] = 0;
          c.skeleton.boneTexture.needsUpdate = true;
          r.render();
          take('attached-');
          c.data[head] = saved;
          c.skeleton.boneTexture.needsUpdate = true;
          mesh.visible = true;
          r.render();
          take('restored-');
        }
      }
      if (r.renderer.getContext().getError()) throw Error('WebGL error');
    }
    const head = c.opens.base + 4;
    return { samples, images, opening: c.opens.count ? Array.from(c.data.slice(head, head + 12)) : null };
  }, { all: Boolean(process.env.ALL), pair: Boolean(process.env.PAIR), web: Boolean(process.env.WEB), sides,
    path, reverse: !!process.env.REVERSE, wind: Number(process.env.WIND ?? 1), radius: Number(process.env.RADIUS ?? (path ? 0.011 : 0.017)),
    sync: !!process.env.SYNC,
    diag: Boolean(process.env.DIAG), orbit: Boolean(process.env.ORBIT), track: Boolean(process.env.TRACK), interrupt: Boolean(process.env.KICK),
    y: Number(process.env.Y ?? 1.37), x: Number(process.env.X ?? 0),
    tilt: Number(process.env.TILT ?? 0), size: Number(process.env.SIZE ?? 1),
    speed: Number(process.env.HZ ?? 120), count: Number(process.env.N ?? 195) });
  for (const [i, data, prefix] of images) writeFileSync(join(outDir, prefix + String(i).padStart(3, '0') +
    (process.env.PAIR ? '.png' : '.webp')), Buffer.from(data, 'base64'));
  writeFileSync(join(outDir, 'island.json'), JSON.stringify(samples));
  const enabled = await page.evaluate(async ({ n, path }) => {
    const { Gore6 } = await import('/src/core/gore6.ts');
    return path ? Gore6.notch : n === 3 ? Gore6.islands : Gore6.loops;
  }, { n: sides, path });
  const distances = process.env.GPU && opening ? await page.evaluate(compareDistances, opening) : null;
  return { frames: images.length, opening, distances, events: [65, 66, 70, 84, 128, 190].map(i => samples[i]), checks: [
    ...(distances ? [{ ok: !!(distances.positive && !distances.signErrors && distances.maxError < 1e-6), label: 'near/far distances' }] : []),
    { ok: samples[65].queued === enabled && !samples[65].centre && !!samples[66].held === enabled, label: 'fit on the next step' },
    { ok: !path || !enabled || (samples[66].notched && samples[66].nodes === 14), label: 'concave volume' },
    { ok: samples.every(v => !v.draws), label: 'field random draws' },
    { ok: samples.slice(66).every(v => v.opens === +enabled), label: 'persistent opening' },
    { ok: !enabled || samples.slice(66).every(v => v.volume > 0.16 && v.height > -0.01 && v.speed <= 8.01), label: 'motion' },
  ] };
}
