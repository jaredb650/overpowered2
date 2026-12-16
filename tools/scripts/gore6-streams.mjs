// Test Range. Add &streamLoad=1 for controlled landings between inputs.
// The extra fields share the renderer and audio, but have their own wet
// inventory and budgets so the test changes no boot pickup or body contacts.
import * as steady from './lib/steady.mjs';

const sheet = !!process.env.OP2_SHEET;
export async function before(page) {
  if (!sheet) await steady.install(page, { seed: 19 });
  await page.addInitScript(() => {
    // Let the bank finish in the frozen page, including sample variants.
    window.requestIdleCallback = cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 2);
    window.cancelIdleCallback = clearTimeout;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function streams(page, { sleep }) {
  if (sheet) {
    for (let i = 0; i < 450 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); i++) {
      await page.waitForTimeout(60);
      await sleep(64);
    }
    await sleep(1200);
  } else {
    await steady.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'" });
    await steady.ready(page, { until: 'window.__op2.ctx.audio.loaded', grace: 2, patience: 10000, timeout: 60000 });
    await steady.frames(page, 150);
  }
  const report = await page.evaluate(async ({ sheet, seed, count }) => {
    const { ctx, game } = window.__op2, lab = window.__lab;
    const { Gore6 } = await import('/src/core/gore6.ts');
    const { HumanoidBone: H } = await import('/src/characters/rig.ts');
    const { player: p, render: r, gore } = ctx, V = p.eye.constructor;
    const load = new URLSearchParams(location.search).get('streamLoad') === '1';
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
    if (sheet) {
      const hint = document.querySelector('.lab-hint');
      if (hint) hint.style.visibility = 'hidden';
    }
    p.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    p.teleport(new V(0, 0.1, 9), 0);
    ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = ctx.viewmodel.a.time = ctx.viewmodel.bloodClock = 1;
    ctx.time.frame = 60;
    ctx.camera.shakeHold = 0;
    let state = 927;
    const next = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    Math.random = next;
    ctx.weapons.give('smg');
    ctx.weapons.switchTo('smg');
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 59; i++) step();
    ctx.fx.clear();
    state = seed;
    // A pooled animator inherits the idle phase and seed it received at
    // loading time. Hold those fixed before the first pose, on both sides.
    const spawn = ctx.characters.spawn;
    let idle, e;
    ctx.characters.spawn = function(id) {
      const c = spawn.call(this, id);
      const a = c.anim;
      idle = [a.time, a.seed, a.tickCount];
      a.time = 7;
      a.seed = 23;
      a.tickCount = 0;
      return c;
    };
    try { e = lab.spawner.place('trooper', new V(0, 0, 5.9), 'off'); }
    finally { ctx.characters.spawn = spawn; }
    e.yaw = 0;
    e.thinkAt = e.barkAt = Infinity;
    const pour = new gore.pours.constructor(ctx), slide = new gore.blood.constructor(ctx);
    const root = new e.char.bones[0].constructor();
    r.scene.add(root);
    const source = { root, bones: [root] };
    for (let j = 0; j < 30; j++) step();
    const gl = r.renderer.getContext();
    const origin = new V(1.23, 0.13, 6.03);
    const order = [], sites = new Map(), hits = [], shots = [], samples = [], localVoices = {};
    let i = -8, extraRolls = 0, extraVoices = 0, inExtra = false;
    state = seed;
    if (!sheet) {
      const play = ctx.audio.play.bind(ctx.audio);
      ctx.audio.play = (id, o) => {
        if (inExtra) extraVoices++;
        if (o?.localVariation) localVoices[id] = (localVoices[id] ?? 0) + 1;
        return play(id, o);
      };
      Math.random = () => {
        const site = new Error().stack.split('\n').slice(2, 10).map(line => line.trim()
          .replace(location.origin + '/', '').replace(/@fs\/.*?\/deps\//, 'deps/').replace(/\?.*?:/, ':')).join(' → ');
        if (!sites.has(site)) sites.set(site, sites.size);
        order.push(sites.get(site));
        return next();
      };
    }
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (enemy === e) hits.push({ i, region: damage.region, bone: damage.bone, point: damage.point.toArray(),
        dealt: result.dealt, health: e.health, killed: result.killed, blocked: result.blocked });
    });
    ctx.events.on('weapon:fired', ev => shots.push({ i, seed: ev.note?.seed, dir: ev.dir.toArray() }));
    function extra() {
      // One moving source comes to rest. The other forms a single bead.
      root.position.set(-1.53 + Math.min(0.72, (i - 6) * 0.023), 0.34, 6.3);
      root.updateMatrixWorld(true);
      if (i === 6) {
        for (let j = 0; j < 2; j++) pour.feed(source, root, 0, 0, 0, 0, 0.8, 2);
        pour.feed(source, root, 0, 0, 0.22, 0.54, 0.27, 1);
      }
      if (i === 12) slide.smear(origin, 1, 0, 0.58, 0.45);
      if (i === 24) slide.bodySmear(origin, 0.1, 0.3, source);
      if (i === 36) slide.drag(origin, 0.3, 0.8, 1.38, source);
      slide.update(1 / 60);
      pour.update(1 / 60);
    }
    const pos = bone => e.char.bones[bone].getWorldPosition(new V()).toArray();
    function update() {
      if (load && i >= 6 && i < 83) {
        const before = order.length;
        inExtra = true;
        extra();
        inExtra = false;
        extraRolls += order.length - before;
      }
      const d = new V(0.06, 1.27, 5.9).sub(p.eye);
      if (i < 110) {
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      } else p.pitch = Math.max(-0.58, p.pitch - 0.017);
      if (i === 0 || i === 1 || i === 84 || i === 99) ctx.input.simulate('fire', i === 0 || i === 84);
      step();
      if (!sheet) samples.push({
        i, state, rolls: order.length, health: e.health, alive: e.alive, stagger: e.stagger, physical: e.physical,
        player: p.position.toArray(), camera: r.camera.quaternion.toArray(), actor: e.position.toArray(),
        velocity: e.velocity.toArray(), hips: pos(H.hips), head: pos(H.head), left: pos(H.footL), right: pos(H.footR),
      });
      i++;
    }
    if (sheet) {
      game.frame = update;
      return { load, seed, active: Gore6.streams };
    }
    while (i < count) update();
    const summary = f => ({ splashes: f.splashesEmitted, marks: f.dryDropsDropped, pools: f.poolsCreated, landed: f.dropsLanded });
    return { query: location.search, seed, active: Gore6.streams, load, initialQuality: r.qualityLevel,
      audio: ctx.audio.loaded, idle, hits, shots, samples, rolls: order.length, order, sites: [...sites.keys()],
      extraRolls, extraVoices, localVoices, extra: summary(pour), actual: summary(gore.pours),
      gl: gl.getError(), lost: gl.isContextLost() };
  }, { sheet, seed: Number(process.env.STREAM_SEED ?? 33), count: 180 });
  if (!sheet && (report.gl || report.lost || !report.audio || !report.hits.length ||
    (report.load && (!report.extra.splashes || !report.extra.marks || !report.extraVoices)) ||
    (report.active && report.extraRolls))) throw Error('Incomplete stream probe ' + JSON.stringify(report).slice(0, 650));
  return report;
}
