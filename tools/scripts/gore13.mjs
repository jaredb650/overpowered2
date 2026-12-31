// Gore 13's inspection scene: one body on the Test Range, shot with real weapons through ordinary input on a fixed clock, then
// looked at from several sides. The cameras are placed from the struck bone, so "front" stays the front of the chest when he falls.
//
//   CASE=chest node tools/shot.mjs --port PORT --url '/?map=range&contract=outpost' --w 900 --h 900 --wait 0 \
//     --script tools/scripts/gore13.mjs --out OUT/end.png        (one PNG a view and moment, named <tick>-<view>.png)
//
// Add &gore13=0 to the URL for the gore before this update. ARCH=husk, LIGHT=neutral|day|night|side, DRY=1 (no blood in the air),
// SEED, TICKS=30,60 (moments), VIEWS=front,side (see VIEWS), FILM=front (every frame of one view), FROM/UNTIL.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CHEST = 2, HEAD = 4;
/** gun, bone aimed at, offset in the bone's own space, tick. dist: how far the shooter stands. */
export const CASES = {
  chest: { bone: CHEST, dist: 3, shots: [['shotgun', CHEST, [0.05, 0.1, 0], 0]], ticks: [4, 40, 150] },
  chest2: { bone: CHEST, dist: 3, shots: [['shotgun', CHEST, [0.05, 0.1, 0], 0], ['shotgun', CHEST, [0.03, 0.06, 0], 70]], ticks: [40, 78, 200] },
  chest4: { bone: CHEST, dist: 2.6, shots: [0, 70, 140, 210].map((t, i) => ['shotgun', CHEST, [0.05 - i * 0.03, 0.1 - i * 0.02, 0], t]), ticks: [40, 110, 180, 330] },
  oblique: { bone: CHEST, dist: 3, yaw: 0.9, shots: [['shotgun', CHEST, [0.02, 0.1, 0], 0]], ticks: [4, 40, 150] },
  living: { bone: CHEST, dist: 3, immortal: true, shots: [['shotgun', CHEST, [0.05, 0.1, 0], 0]], ticks: [4, 40, 100] },
  rifle: { bone: CHEST, dist: 4, immortal: true, hold: 45, shots: [['harrow', CHEST, [0.03, 0.08, 0], 0]], ticks: [20, 60, 120] },
  belly: { bone: 1, dist: 3, immortal: true, shots: [['shotgun', 1, [0, 0.02, 0], 0]], ticks: [4, 40, 100] },
  judge: { bone: CHEST, dist: 4, immortal: true, shots: [['judge', CHEST, [0.06, 0.1, 0], 0], ['judge', CHEST, [-0.03, 0.05, 0], 50]], ticks: [20, 70, 120] },
  pool: { bone: CHEST, dist: 3, shots: [['shotgun', CHEST, [0.05, 0.1, 0], 0]], ticks: [60, 120] },
  // Rounds piled into one place, and the same rounds spread over him.
  pile: { bone: CHEST, dist: 4, immortal: true, hold: 120, shots: [['harrow', CHEST, [0.04, 0.09, 0], 0]], ticks: [12, 30, 60, 100, 140] },
  spray: { bone: CHEST, dist: 4, immortal: true, hold: 70, shots: [['smg', CHEST, [0.0, 0.06, 0], 0]], ticks: [20, 50, 110] },
  magnum: { bone: CHEST, dist: 4, shots: [['ultramag', CHEST, [0.04, 0.09, 0], 0]], ticks: [20, 60, 120] },
  // Real kills for the before and after films (FILM=film WORLD=1).
  burst: { bone: CHEST, dist: 4, hold: 28, shots: [['harrow', CHEST, [0.03, 0.08, 0], 0]], ticks: [] },
  gimlet: { bone: CHEST, dist: 4, hold: 26, shots: [['gimlet', CHEST, [0.03, 0.08, 0], 0]], ticks: [] },
  // A rocket at his feet: the whole body goes.
  boom: { bone: CHEST, dist: 7, shots: [['rocket', 0, [0, -0.35, 0], 0]], ticks: [14, 24, 40, 80] },
  gib: { bone: CHEST, dist: 9, shots: [['rocket', CHEST, [0, 0, 0], 0]], ticks: [20, 30, 40, 60] },
  blade: { bone: CHEST, dist: 1.7, shots: [['sword', CHEST, [0, 0.05, 0], 0]], ticks: [10, 20, 40, 60] },
  slug: { bone: CHEST, dist: 4, shots: [['mattock', CHEST, [0.05, 0.1, 0], 0]], ticks: [4, 40, 150] },
  sabot: { bone: CHEST, dist: 5, shots: [['sabot', CHEST, [0.05, 0.1, 0], 0]], ticks: [4, 40, 150] },
  face: { bone: HEAD, dist: 4, immortal: true, hold: 10, shots: [['smg', HEAD, [0.03, 0.06, 0], 0]], ticks: [10, 40, 100], bare: true },
  face2: { bone: HEAD, dist: 4, immortal: true, hold: 30, shots: [['harrow', HEAD, [0.03, 0.05, 0], 0]], ticks: [20, 60, 120], bare: true },
  head: { bone: HEAD, dist: 4, shots: [['harrow', HEAD, [0.03, 0.08, 0], 0]], ticks: [4, 30, 120], bare: true },
  headgun: { bone: HEAD, dist: 3, shots: [['shotgun', HEAD, [0.03, 0.05, 0], 0]], ticks: [4, 30, 120], bare: true },
  headjudge: { bone: HEAD, dist: 4, shots: [['judge', HEAD, [0.03, 0.05, 0], 0]], ticks: [4, 30, 120], bare: true },
  arm: { bone: 5, dist: 3, immortal: true, shots: [['shotgun', 5, [0, -0.12, 0], 0]], ticks: [4, 40, 100] },
  thigh: { bone: 11, dist: 3, immortal: true, shots: [['shotgun', 11, [0, -0.2, 0], 0]], ticks: [4, 40, 100] },
};
// Standing cases: the same wounds put straight on a living, still body through the gore calls every hit ends in, so two builds
// can be laid side by side. [gun, type, damage, force, bone, offset, tick, pellets, blown open]
const still = (bone, hits, more = {}) => ({ bone, dist: 3, immortal: true, still: hits, shots: [['harrow', CHEST, [0, 0, 0], 9999]], ticks: [12, 60], ...more });
Object.assign(CASES, {
  s1: still(CHEST, [['shotgun', 'pellet', 26, 40, CHEST, [0.05, 0.1, 0], 0, 9, true]]),
  s2: still(CHEST, [['shotgun', 'pellet', 26, 40, CHEST, [0.05, 0.1, 0], 0, 9, true], ['shotgun', 'pellet', 26, 40, CHEST, [0.02, 0.06, 0], 30, 9]]),
  s4: still(CHEST, [0, 20, 40, 60].map((t, i) => ['shotgun', 'pellet', 26, 40, CHEST, [0.05 - i * 0.03, 0.1 - i * 0.02, 0], t, 9, !i]), { ticks: [12, 32, 52, 90] }),
  sm: still(CHEST, [0, 8, 16, 24, 32].map((t, i) => ['harrow', 'bullet', 34, 12, CHEST, [[0.05, 0.12], [-0.06, 0.1], [0.07, 0.03], [-0.02, 0.02], [0.03, 0.09]][i], t, 1])),
  sb: still(1, [['shotgun', 'pellet', 26, 40, 1, [0.01, 0.04, 0], 0, 9, true]], { up: 0.02 }),
  sj: still(CHEST, [['ultramag', 'bullet', 140, 120, CHEST, [0.06, 0.1, 0], 0, 1]]),
  sd: still(CHEST, [['mattock', 'bullet', 400, 600, CHEST, [0.05, 0.09, 0], 0, 1, true]]),
  sa: still(5, [['shotgun', 'pellet', 26, 40, 5, [0, -0.12, 0], 0, 9, false, true]], { up: -0.12 }),
  st: still(11, [['shotgun', 'pellet', 26, 40, 11, [0, -0.2, 0], 0, 9, false, true]], { up: -0.2 }),
  sp: still(CHEST, [0, 4, 8, 12, 16, 20].map((t, i) => ['smg', 'bullet', 9, 4, CHEST, [[0.05, 0.12], [-0.06, 0.1], [0.07, 0.03], [-0.02, 0.02], [0.0, 0.13], [0.03, 0.07]][i], t, 1])),
  sk: still(CHEST, [['sword', 'slash', 40, 20, CHEST, [0.02, 0.1, 0], 0, 1]]),
  sf: still(HEAD, [0, 6, 12, 18].map((t, i) => ['smg', 'bullet', 14, 6, HEAD, [[0.04, 0.03], [-0.02, 0.0], [0.03, 0.09], [0.05, -0.02]][i], t, 1]), { ticks: [30, 60], bare: true }),
  sh: still(HEAD, [['harrow', 'bullet', 60, 20, HEAD, [0.03, 0.07, 0], 0, 1], ['harrow', 'bullet', 60, 20, HEAD, [0.05, 0.03, 0], 15, 1]], { ticks: [10, 40], bare: true }),
});
/** yaw and pitch round the bone, metres off, and how far up the bone to look. */
export const VIEWS = {
  front: [0, 0.05, 0.95], left: [1.0, 0.1, 0.95], right: [-1.0, 0.1, 0.95], graze: [1.42, 0.0, 0.9], above: [0.25, 0.75, 0.9], back: [Math.PI, 0.05, 0.95],
  film: [0.45, 0.42, 1.9], filmWound: [0.28, 0.12, 1.45], filmHead: [0.3, 0.1, 0.85],
  close: [0.25, 0.08, 0.5], limb: [0.55, 0.1, 0.62], limb2: [-0.6, 0.2, 0.62], under: [0.3, -0.5, 0.7], top: [0, 1.2, 3], lie: [1.1, 0.55, 1.5], w3: [0.5, 0.12, 3.2], w5: [0.7, 0.2, 5], ws: [1.45, 0.1, 3.6], s3: [1.25, 0.12, 3.4], m1: [0.35, 0.1, 1], m3: [0.35, 0.1, 3], m6: [0.35, 0.1, 6], m10: [0.35, 0.1, 10],
};

export async function before(page) {
  await page.addInitScript(([quality, bloodGlobs, bloodStreams]) => {
    let seed = 19;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false, bloodGlobs, bloodStreams }));
  }, [Number(process.env.DETAIL ?? 3), Number(process.env.GLOBS ?? 1), Number(process.env.STREAMS ?? 1)]);
}

export default async function run(page, h) {
  const c = { ...CASES[process.env.CASE ?? 'chest'] };
  const env = process.env;
  const o = { ...c, arch: env.ARCH ?? c.arch ?? 'trooper', light: env.LIGHT ?? 'neutral', dry: !!env.DRY, seed: +(env.SEED ?? 27), shake: +(env.SHAKE ?? 0),
    ticks: env.TICKS ? env.TICKS.split(',').map(Number) : c.ticks, views: (env.VIEWS ?? 'front,left,graze').split(','), film: env.FILM ?? '', orbit: +(env.ORBIT ?? 0), fixed: +(env.FIXED ?? 0), world: !!env.WORLD, noao: !!env.NOAO, hide: env.HIDE ?? '', bake: env.BAKE ? env.BAKE.split(',').map(Number) : [], tilt: +(env.TILT ?? 0.08), spin: env.SPIN ? env.SPIN.split(',').map(Number) : [],
    from: +(env.FROM ?? 0), until: +(env.UNTIL ?? 0), fov: +(env.FOV ?? 40), up: +(env.UP ?? (c.bone === HEAD ? 0.08 : 0.12)), table: VIEWS, mode: env.MODE ?? '' };
  await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 125000 });
  const { shots, frames, ...report } = await page.evaluate(async o => {
    const { ctx, game } = window.__op2, lab = window.__lab, p = ctx.player, r = ctx.render;
    const { camera, renderer, scene } = r, canvas = renderer.domElement;
    const V = p.eye.constructor, Q = camera.quaternion.constructor;
    const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const step = () => { tick(1 / 60); frame(true); };
    if (o.noao) r.passes.ao = false;
    r.dynamicResolution.enabled = lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const yaw = o.yaw ?? 0;
    p.teleport(new V(Math.sin(yaw) * o.dist, 0.1, 5.9 + Math.cos(yaw) * o.dist), 0);
    for (const s of o.shots) ctx.weapons.give(s[0]);
    let gun = o.shots[0][0];
    ctx.weapons.switchTo(gun);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 59; i++) step();
    const e = lab.spawner.place(o.arch, new V(0, 0, 5.9), 'off');
    e.yaw = 0;
    // The Range is lit by the moon, which the map sets again every frame. Other light is added beside it, from lamps of our own.
    if (o.light !== 'night') {
      let moon;
      scene.traverse(x => { if (x.isDirectionalLight) moon ??= x; });
      const lamp = (at, power, rgb) => { const l = new moon.constructor(); l.color.setRGB(...rgb); l.intensity = power; l.position.set(at[0], at[1], 5.9 + at[2]); l.target.position.set(0, 1.2, 5.9); l.castShadow = false; scene.add(l, l.target); };
      const white = [1, 0.97, 0.93];
      ({ neutral: () => { lamp([2, 3, 4], 1.5, white); lamp([-3, 1.5, 3], 0.9, white); lamp([0, 2, -4], 0.6, white); },
        day: () => { lamp([3, 6, 3], 4.2, [1, 0.95, 0.84]); lamp([-3, 2, 3], 1.1, [0.75, 0.86, 1]); lamp([0, 2, -4], 0.9, [0.8, 0.88, 1]); },
        side: () => { lamp([6, 0.8, 0.4], 5, white); },
        indoor: () => { lamp([0.5, 5, 1.2], 1.6, [1, 0.86, 0.66]); lamp([-2, 1, 3], 0.4, [1, 0.86, 0.66]); } })[o.light]();
    }
    for (let i = 0; i < 30; i++) step();
    if (o.immortal) e.health = e.maxHealth = 1e7;
    let seed = o.seed;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const char = e.char, events = [];
    ctx.events.on('enemy:hit', ({ enemy, damage }) => { if (enemy === e) events.push([n, damage.region, damage.source, Math.round(damage.amount), damage.torso ?? '']); });
    if (o.bare) for (const t of ['helmet', 'headgear']) ctx.gore.clearHeadgear?.(char, new V(0, 0, -1), true);
    let held;
    const q = new Q(), at = new V(), dir = new V(), up = new V();
    const look = name => {
      const [ay, ap, d] = o.table[name];
      const b = char.bones[o.bone];
      b.updateWorldMatrix(true, false);
      b.getWorldQuaternion(q);
      at.set(0, o.up, 0).applyMatrix4(b.matrixWorld);
      // FIXED=1: the camera stays where it stood before the first shot, and he turns and falls in front of it.
      if (o.fixed) { held ??= [q.clone(), at.clone()]; q.copy(held[0]); if (o.fixed > 1) at.lerp(held[1], 0.0); else at.copy(held[1]); }
      // WORLD=1: level cameras round where he stood, or round where he is now with WORLD=1 and no FIXED.
      if (o.world) q.identity();
      dir.set(Math.sin(ay) * Math.cos(ap), Math.sin(ap), Math.cos(ay) * Math.cos(ap)).applyQuaternion(q);
      up.set(0, 1, 0).applyQuaternion(q);
      return d;
    };
    const plain = r.render.bind(r);
    let pose = () => {}, hide = '';
    const view = (name, ...args) => {
      const pos = camera.position.clone(), qq = camera.quaternion.clone(), fov = camera.fov, vs = r.viewScene.visible, u = camera.up.clone();
      const torch = ctx.viewmodel.torch, lit = torch?.visible;
      try {
        if (torch) torch.visible = false;
        const d = look(name);
        camera.up.copy(up);
        camera.position.copy(at).addScaledVector(dir, d);
        if (camera.position.y < 0.12) camera.position.y = 0.12;
        camera.lookAt(at);
        camera.fov = o.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        r.viewScene.visible = false;
        pose();
        const gone = [];
        if (hide) char.root.traverse(x => { if (x.isMesh && x.visible && new RegExp(hide).test(`${x.name}/${x.material.type}/${x.material.side}`)) { x.visible = false; gone.push(x); } });
        plain(...args);
        for (const x of gone) x.visible = true;
      } finally {
        if (torch) torch.visible = lit;
        camera.up.copy(u); camera.position.copy(pos); camera.quaternion.copy(qq); camera.fov = fov;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld();
        r.viewScene.visible = vs;
      }
    };
    const shots = [], frames = [];
    let args = [], n = -8, turnTo = 0;
    r.render = (...a) => { args = a; if (o.film && o.film !== 'eye') return view(o.film, ...a); return plain(...a); };
    // Nothing in front of the wound: no gun, no plate, arms held away from the sides (for the pictures only).
    if (o.still) for (const p of char.props) if (!/helmet/i.test(p.object.name) || o.bare) { p.object.visible = false; p.object.removeFromParent(); }
    pose = () => {
      if (!o.still) return;
      for (const [b, z] of [[5, 0.75], [8, -0.75]]) { char.bones[b].rotation.set(0.15, 0, z); char.bones[b + 1].rotation.set(-0.15, 0, 0); }
      char.root.updateMatrixWorld(true);
    };
    const strike = async ([source, type, amount, force, bone, at, , pellets, blown, strip]) => {
      const b = char.bones[bone], aim = new V(at[0], at[1], at[2] ?? 0), eye = new V(Math.sin(yaw) * o.dist, 1.45, 5.9 + Math.cos(yaw) * o.dist);
      char.root.updateMatrixWorld(true);
      aim.applyMatrix4(b.matrixWorld);
      let first = true;
      for (let k = 0; k < pellets; k++) {
        const a = k * 2.4, r = pellets > 1 ? 0.012 + 0.075 * Math.sqrt(k / pellets) : 0;
        const d = aim.clone().add(new V(Math.cos(a) * r, Math.sin(a) * r, 0)).sub(eye).normalize();
        const hit = ctx.gore.raycastCharacter(char, eye, d, 8, true);
        if (!hit) continue;
        const info = { ...(type === 'slash' ? { slicePlaneNormal: new V(0.6, 0.8, 0) } : {}), amount, type, point: hit.point.clone(), dir: d, force, source, region: hit.region, bone: hit.bone, surface: hit.surface };
        ctx.gore.wound(char, info, 0.7);
        if (first && blown) ctx.gore.blowOut(char, info);
        if (first && strip) ctx.gore.stripLimb(char, info);
        first = false;
        events.push([n, hit.region, hit.surface?.part]);
      }
    };
    if (o.dry) {
      // DRY=1: no blood of any kind, in the air, on him or on the floor. What is left is the anatomy.
      const mute = (x, test) => { for (let q = x; q && q !== Object.prototype; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (k !== 'constructor' && test(k)) { let v; try { v = x[k]; } catch { continue; } if (typeof v === 'function') x[k] = () => undefined; } };
      mute(ctx.fx, k => /^(blood|bone|gib|meat)/i.test(k));
      const b = ctx.gore.blood; mute(b, k => /^(spray|fan|splatter|burst|pool|onHit|stain|bleed|sheet|mist)/i.test(k));
      ctx.gore.surfaceBlood.bleedWound = () => undefined; ctx.gore.spurts.start = () => undefined;
      char.setBloodiness = () => undefined;
    }
    const last = Math.max(o.until, ...o.ticks);
    for (; n <= last; n++) {
      for (const s of o.shots) {
        if (n === s[3] - 45 && gun !== s[0]) ctx.weapons.switchTo(gun = s[0]);
        if (n === s[3] - 30) ctx.weapons.refillMagazines();
        if (n === s[3]) ctx.input.simulate('fire', true);
        if (n === s[3] + (o.hold ?? 2)) ctx.input.simulate('fire', false);
      }
      if (o.still) for (const s of o.still) if (n === s[6]) await strike(s);
      const s = o.shots.findLast(x => n >= x[3] - 20) ?? o.shots[0];
      const b = char.bones[s[1]];
      b.updateWorldMatrix(true, false);
      const t = new V(...s[2]).applyMatrix4(b.matrixWorld).sub(p.eye);
      p.yaw = Math.atan2(-t.x, -t.z);
      p.pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
      // SPIN=30,60: turned hard to one side and back at these ticks. WALK: walks on the spot of the camera's own frame.
      if (o.spin.includes(n)) turnTo = turnTo ? 0 : 2.2;
      e.yaw += Math.max(-0.16, Math.min(0.16, turnTo - e.yaw)) * (o.spin.length ? 1 : 0);
      // ORBIT=<from>: from that tick the world stands still and the camera goes once round him.
      if (o.orbit && n > o.orbit) { o.table[o.film] = [(n - o.orbit) / (o.until - o.orbit) * Math.PI * 2, o.tilt, o.table[o.film][2]]; view(o.film, ...args); }
      else step();
      if (o.film && n >= o.from && n <= o.until) frames.push([n, canvas.toDataURL('image/jpeg', 0.93).split(',')[1]]);
      // BAKE=300,330: his corpse goes into the far batch at the one tick and is stood up again at the other (use with FIXED=1).
      if (n === o.bake[0]) { const g = ctx.gore, b = g.bodies.find(x => x.char === char); b.holdUntil = 0; events.push(['bake', b.rag?.active, g.bake(b), g.farBodies.length, g.farBodies[0]?.flaps?.length ?? null]); }
      if (n === o.bake[1]) { const g = ctx.gore, b = g.standUp(g.farBodies[0]); events.push(['stand', !!b]); }
      if (o.ticks.includes(n)) for (const name of o.views.filter(v => v !== 'eye')) {
        view(name, ...args);
        // A second draw lets the temporal passes settle on the new camera.
        for (let i = 0; i < 6; i++) view(name, ...args);
        shots.push([n, name, canvas.toDataURL('image/png').split(',')[1]]);
        // HIDE=a,b: the same moment again without the meshes each pattern names ("name/material/side"), to find what draws a spot.
        for (const [i, w] of o.hide.split(',').entries()) if (w) { hide = w; for (let k = 0; k < 7; k++) view(name, ...args); hide = ''; shots.push([n, `${name}-h${i}`, canvas.toDataURL('image/png').split(',')[1]]); }
      }
      if (n % 20 === 0) await new Promise(f => setTimeout(f));
    }
    const wear = []; char.root.traverse(x => { if (x.isMesh) wear.push([x.name, x.material.type, x.material.side, x.parent?.name, x.visible, x.geometry.index?.count ?? 0]); });
    return { wear, shots, frames, events, dead: !e.alive, cells: char.woundCells?.length };
  }, o);
  for (const [n, name, raw] of shots) writeFileSync(join(h.outDir, `${String(n).padStart(3, '0')}-${name}.png`), Buffer.from(raw, 'base64'));
  for (const [n, raw] of frames) writeFileSync(join(h.outDir, `f${String(n - o.from).padStart(4, '0')}.jpg`), Buffer.from(raw, 'base64'));
  return report;
}
