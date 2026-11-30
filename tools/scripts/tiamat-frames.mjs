// TIAMAT frame-by-frame probe: plays one case of tools/scripts/tiamat-anim.mjs on the frozen clock, and for a window of
// frames keeps a full-size picture of every frame plus a log of what the game did on it (which effects, lights, post
// effects and explosions were asked for, how bright the picture came out). Made to find a one-frame fault in a picture.
//
//   TIAMAT_CASE=palm-walk TIAMAT_CAM=left TIAMAT_FROM=464 TIAMAT_TO=592 node tools/shot.mjs --port <yours> \
//     --url "/?map=range" --wait 0 --w 1440 --h 900 --dpr 2 --script tools/scripts/tiamat-frames.mjs \
//     --out tools/out/<you>/frames.png
//
// TIAMAT_LIVE=1: the same case on the real clock, as a player has it (pass --wait 0 too). No pictures: the brightness of a
//   block of every finished frame is read back, and the frames much darker than the rest are listed.
// TIAMAT_FROM / TIAMAT_TO: the window, in ms after the case's action starts (every 16 ms frame in it is kept)
// TIAMAT_HIDE: comma list of things to switch off before the run, to find which one a fault needs:
//   explosion | lights | post | bloom | fog | ao | ssr | shadows | decals | sparks | ring | embers | scorch | explode
//   prewarm: not a switch-off, the fix under test (sets the decal render target up before the first decal is drawn)
// Writes <out>-frames/f-<ms>.png and prints { frames: [{ ms, luma, calls: [...] }] }: luma is the mean brightness of the
// picture (0..255), so a black frame shows as a number.
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import * as steady from './lib/steady.mjs';

process.env.OP2_SHEET ??= '1';                    // tiamat-anim.mjs then leaves the clock to this script
const anim = await import('./tiamat-anim.mjs');

const FROM = Number(process.env.TIAMAT_FROM ?? 464);
const TO = Number(process.env.TIAMAT_TO ?? 592);
const HIDE = (process.env.TIAMAT_HIDE ?? '').split(',').filter(Boolean);
const DUMP = process.env.TIAMAT_DUMP ?? '';        // 'dark': the darkest frame's in-between pictures, and the frame before
const READY = "window.__op2?.game?.state === 'playing' && !!window.__lab";

const LIVE = !!process.env.TIAMAT_LIVE;          // the real clock, as a player has it: no pictures, brightness of every frame

export const before = page => (LIVE ? null : steady.install(page, { seed: 1 }));

/** Runs in the page: wraps the effect, light, post and combat calls so each frame's calls can be read back. */
function tap(hide) {
  const { ctx } = window.__op2;
  const log = [];
  window.__tf = { log };
  const brief = a => {
    if (a == null) return a;
    if (typeof a === 'number') return Number.isFinite(a) ? +a.toFixed(3) : String(a);
    if (typeof a === 'string' || typeof a === 'boolean') return a;
    if (a.isVector3) return `(${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)})`;
    if (a.isColor) return `#${a.getHexString()}`;
    if (typeof a === 'object') { try { return JSON.stringify(a, (k, v) => (v && v.isVector3 ? `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})` : v)).slice(0, 160); } catch { return '{...}'; } }
    return typeof a;
  };
  const wrap = (obj, label, off = []) => {
    if (!obj) return;
    const names = new Set();
    for (let o = obj; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) for (const n of Object.getOwnPropertyNames(o)) names.add(n);
    for (const n of names) {
      if (n === 'constructor' || n === 'update' || n === 'render' || n === 'settle') continue;
      let fn;
      try { fn = obj[n]; } catch { continue; }
      if (typeof fn !== 'function') continue;
      const real = fn.bind(obj);
      const dead = off.includes(n);
      try {
        obj[n] = (...args) => {
          log.push(`${label}.${n}(${args.map(brief).join(', ')})${dead ? ' [OFF]' : ''}`);
          return dead ? undefined : real(...args);
        };
      } catch { /* read-only */ }
    }
  };
  const has = k => hide.includes(k);
  wrap(ctx.fx, 'fx', ['explosion', 'sparks', 'ring', 'embers'].filter(has));
  wrap(ctx.render.lights, 'lights', has('lights') ? ['flash'] : []);
  wrap(ctx.render.post, 'post', has('post') ? ['flash', 'chromatic', 'radialBlur', 'setGrade'] : []);
  wrap(ctx.decals, 'decals', has('scorch') ? ['add', 'stampScorchFloor'] : []);
  if (ctx.combat?.explode) {
    const real = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (...args) => { log.push(`combat.explode(${args.map(brief).join(', ')})${has('explode') ? ' [OFF]' : ''}`); return has('explode') ? undefined : real(...args); };
  }
  if (ctx.camera?.shake) {
    const real = ctx.camera.shake.bind(ctx.camera);
    ctx.camera.shake = (...args) => { log.push(`camera.shake(${args.map(brief).join(', ')})`); return real(...args); };
  }
  for (const pass of ['bloom', 'fog', 'ao', 'ssr', 'shadows', 'decals']) if (has(pass)) ctx.render.passes[pass] = false;
  // The fix under test for the black frame on the first decal: set the decal target up now, not on the first decal drawn.
  if (has('prewarm')) ctx.render.renderer.initRenderTarget(ctx.render.decalTarget);
  // What three.js has set up so far (a target is set up the first time it is drawn into).
  const made = t => !!ctx.render.renderer.properties.get(t).__webglFramebuffer;
  window.__tf.targets = () => ({ scene: made(ctx.render.sceneTarget), decal: made(ctx.render.decalTarget), hdr: made(ctx.render.hdrTarget), hdrColorOnly: made(ctx.render.hdrColorOnly), decalCount: ctx.render.decalSystem.mesh.count });
  return { passes: { ...ctx.render.passes } };
}

/** Runs in the page: this frame's calls and the state of the things that could darken a picture. */
function read() {
  const { ctx } = window.__op2;
  const tf = window.__tf, tp = window.__tp, r = ctx.render;
  const calls = tf.log.splice(0);
  const t = tp.t;
  const orbs = t.palmOrbs.filter(o => o.active).map(o => `(${o.position.x.toFixed(2)}, ${o.position.y.toFixed(2)}, ${o.position.z.toFixed(2)})`);
  const pool = r.pool;
  const lights = [];
  for (const l of pool?.lights ?? pool?.slots ?? pool?.flashes ?? []) {
    const left = l.left ?? l.life ?? l.ttl;
    if (left > 0 || l.intensity > 0) lights.push({ i: l.intensity, r: l.radius, left, at: l.position ? [l.position.x, l.position.y, l.position.z].map(n => +n.toFixed(2)) : null });
  }
  const ps = r.postState;
  const bad = [];
  const scan = (o, path, depth) => {
    if (!o || depth > 2) return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === 'number' && !Number.isFinite(v) && k !== 'sinceClimb') bad.push(`${path}.${k}=${v}`);
      else if (v && typeof v === 'object' && (v.isVector3 || v.isColor || v.isVector2 || Array.isArray(v) || depth < 1)) scan(v, `${path}.${k}`, depth + 1);
    }
  };
  scan(ps, 'post', 0);
  scan(pool, 'pool', 0);
  return {
    tau: +tp.tau.toFixed(3), act: t.action, dt: +ctx.time.dt.toFixed(4), realDt: +ctx.time.realDt.toFixed(4), scale: +ctx.time.scale?.toFixed?.(3),
    orbs, calls, lights, bad,
    flash: ps ? `#${ps.flashColor.getHexString()}` : null, chroma: ps?.chromaNow, radial: ps?.radialNow,
    targets: tf.targets(), drs: r.dynamicResolution.scale, size: r.renderSize(),
    exposure: r.renderer.toneMappingExposure,
    camY: +r.camera.position.y.toFixed(3),
  };
}

/**
 * Runs in the page: draws one of the renderer's own in-between pictures onto the canvas, so a screenshot shows it.
 * (The page is frozen, so the next real frame draws over it.)
 */
function blit(name) {
  const r = window.__op2.ctx.render;
  const list = {
    scene: r.sceneTarget.texture, hdr: r.hdrTarget.texture, fog: r.fogPass.texture, aoDepth: r.gtao.depth.texture,
    ao: r.gtao.texture, ssr: r.ssr.texture, bloom: r.bloom.output,
  };
  if (!name) return Object.keys(list);
  const tex = list[name];
  if (!tex) return false;
  const tf = window.__tf;
  // The game's own full-screen pass class, with a shader that shows a texture (magenta: not a number; green: below zero).
  tf.quad ??= new r.composite.pass.constructor(
    'uniform sampler2D map; uniform float gain; in vec2 vUv; out vec4 o; void main(){ vec4 c = texture(map, vUv); vec3 v = c.rgb * gain; if (any(isnan(c.rgb)) || any(isinf(c.rgb))) v = vec3(1.0, 0.0, 1.0); else if (any(lessThan(c.rgb, vec3(0.0)))) v = vec3(0.0, 1.0, 0.0); o = vec4(pow(clamp(v, 0.0, 1.0), vec3(0.4545)), 1.0); }',
    { map: { value: null }, gain: { value: 1 } });
  tf.quad.uniforms.map.value = tex;
  tf.quad.uniforms.gain.value = name === 'aoDepth' ? 0.02 : 1;
  // Into a small 8-bit target and read back: nothing here depends on what the page has presented.
  const W = 720, H = 450;
  tf.rt ??= new r.sceneTarget.constructor(W, H, { depthBuffer: false });
  tf.px ??= new Uint8Array(W * H * 4);
  tf.quad.render(r.renderer, tf.rt);
  r.renderer.readRenderTargetPixels(tf.rt, 0, 0, W, H, tf.px);
  r.renderer.setRenderTarget(null);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(tf.px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png').slice(22);
}

/** Mean brightness of a PNG, measured in the page from a downscaled copy (0..255). */
const luma = (page, b64) => page.evaluate(async data => {
  const img = new Image();
  img.src = `data:image/png;base64,${data}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 96; c.height = 60;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, 96, 60);
  const d = g.getImageData(0, 0, 96, 60).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return +(s / (d.length / 4)).toFixed(1);
}, b64);

/**
 * Runs in the page (real clock): after every frame the game draws, reads a block of the finished picture back and notes
 * its brightness, with the effect calls made since the frame before.
 */
function watch() {
  const { ctx } = window.__op2;
  const r = ctx.render, tf = window.__tf;
  const gl = r.renderer.getContext();
  const px = new Uint8Array(96 * 96 * 4);
  tf.live = [];
  const render = r.render.bind(r);
  r.render = () => {
    render();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    gl.readPixels((w >> 1) - 48, Math.round(h * 0.8) - 48, 96, 96, gl.RGBA, gl.UNSIGNED_BYTE, px);   // the wall above him
    let s = 0;
    for (let i = 0; i < px.length; i += 4) s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    const calls = tf.log.splice(0).filter(c => c.startsWith('fx.explosion') || c.startsWith('decals.'));
    tf.live.push({ t: +performance.now().toFixed(1), tau: +(window.__tp?.tau ?? 0).toFixed(3), luma: +(s / (px.length / 4)).toFixed(1), calls });
  };
}

async function live(page, h) {
  await page.waitForFunction(READY, null, { timeout: 90000 });
  await h.sleep(1500);
  const tapped = await page.evaluate(tap, HIDE);
  const info = await page.evaluate(anim.install, [process.env.TIAMAT_CASE ?? 'vulcan-track', process.env.TIAMAT_CAM ?? 'side']);
  await h.sleep(900);
  await page.evaluate(watch);
  await h.sleep(300);
  const action = await page.evaluate(() => window.__tp.go());
  await h.sleep(TO + 400);
  const frames = await page.evaluate(() => window.__tf.live);
  const lumas = frames.map(f => f.luma).sort((a, b) => a - b);
  const median = lumas[lumas.length >> 1];
  const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a, b) => a - b);
  return {
    ...info, action, clock: 'real', hide: HIDE, passes: tapped.passes, frames: frames.length, medianLuma: median,
    medianFrameMs: +gaps[gaps.length >> 1].toFixed(1),
    dark: frames.filter(f => f.luma < median * 0.6),
    explosions: frames.filter(f => f.calls.length),
  };
}

export default async (page, h) => {
  if (LIVE) return live(page, h);
  await steady.ready(page, { until: READY });
  await steady.advance(page, 500);
  const tapped = await page.evaluate(tap, HIDE);
  const info = await anim.default(page, h);        // builds the case and starts its action; returns at tau = 0
  const dir = join(h.outDir ?? '.', `${basename(process.env.TIAMAT_OUT ?? 'frames', extname(process.env.TIAMAT_OUT ?? ''))}-frames`);
  mkdirSync(dir, { recursive: true });
  const frames = [];
  let darkest = null, dumpedGood = 0;
  for (let ms = 0; ms <= TO; ms += steady.FRAME_MS) {
    if (ms > 0) await steady.frames(page, 1);
    const rec = await page.evaluate(read);
    rec.ms = ms;
    if (ms >= FROM) {
      const file = join(dir, `f-${String(ms).padStart(4, '0')}.png`);
      const buf = await page.screenshot({ path: file });
      rec.luma = await luma(page, buf.toString('base64'));
      rec.file = file;
      if (!darkest || rec.luma < darkest.luma) darkest = { ms, luma: rec.luma };
      if (DUMP && (rec.calls.some(c => c.startsWith('fx.explosion')) || rec.calls.some(c => c.startsWith('fx.embers')) && !dumpedGood++)) {
        for (const name of await page.evaluate(blit, null)) {
          const png = await page.evaluate(blit, name).catch(e => `!${e}`);
          if (typeof png === 'string' && !png.startsWith('!')) writeFileSync(join(dir, `t-${String(ms).padStart(4, '0')}-${name}.png`), Buffer.from(png, 'base64'));
          else (rec.dumpErrors ??= []).push(`${name}: ${png}`);
        }
      }
    }
    if (ms >= FROM || rec.calls.length) frames.push(rec);
  }
  return { ...info, hide: HIDE, passes: tapped.passes, darkest, frames };
};
