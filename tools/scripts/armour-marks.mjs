// Armour hit marks (gore overhaul 2): what each round leaves on a plate, a helmet and a soft vest, by really shooting on the
// Test Range. A man stands in front of the player (AI off, reactions off, plates and health raised so nothing comes off), the
// player's own gun is aimed at a point on a plate or helmet and fired, then the camera goes up close to the piece.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 --timeout 600 --quiet \
//     --script tools/scripts/armour-marks.mjs --out tools/out/<you>/a.png
//
// CASES=name,name (default all). TAG goes into each file name (default `new`, or `old` with ?armourMarks=0 in the url).
// Pictures: `<case>-<tag>-<view>.png` beside --out. A view is [piece, metres, side angle, fov], or ['shot', i, metres, side,
// fov] for a close-up of shot i. What it costs: tools/scripts/armour-marks-bench.mjs.
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.SEED ?? 7) });

// Each shot: [gun, mods, piece, x, y] with x, y across the piece (-1..1 of its half size). Views: [piece, metres, side angle].
const four = piece => [
  ['rivet', [], piece, -0.65, -0.15], ['smg', [], piece, 0.65, -0.1], ['gimlet', [], piece, -0.3, -0.75], ['ultramag', [], piece, 0.3, -0.7],
];
const CASES = {
  'trooper-plate': { id: 'trooper', plates: true, shots: four('plate'), views: [['plate', 1.4, 0.25, 18], ['shot', 0, 1.3, 0.3, 4], ['shot', 1, 1.3, -0.3, 4], ['shot', 2, 1.3, 0.3, 4], ['shot', 3, 1.3, 0.3, 6]] },
  'trooper-helmet': {
    id: 'trooper', plates: true,
    shots: [['rivet', [], 'helmet', -0.55, -0.6], ['smg', [], 'helmet', 0.55, -0.6], ['gimlet', [], 'helmet', -0.05, -0.85], ['ultramag', [], 'helmet', 0.25, -0.55]], views: [['helmet', 1.2, 0.2], ['helmet', 1.3, -0.6], ['shot', 2, 1.3, 0.2, 5], ['shot', 3, 1.3, 0.2, 6]] },
  'brute-plate': {
    id: 'brute', shots: [...four('plate'), ['ultramag', ['ultramagHyper'], 'plate', 0, 0], ['sabot', [], 'plate', -0.1, 0.62], ['judge', [], 'plate', 0.62, 0.05], ['shotgun', [], 'plate', -0.62, -0.05]],
    views: [['plate', 2.2, 0.25], ['plate', 2.4, -0.55], ['shot', 4, 1.6, 0.2, 9], ['shot', 7, 1.6, 0.2, 6]],
  },
  'trooper-ap': { id: 'trooper', plates: true, shots: [['gimlet', ['gimletAp'], 'plate', -0.5, -0.6], ['shotgun', [], 'plate', 0.35, -0.2]], views: [['plate', 1.4, 0.2], ['shot', 0, 1.3, 0.2, 5]] },
  'trooper-vest': { id: 'trooper', shots: [['gimlet', [], 'vest', 0.5, -2.2], ['smg', [], 'vest', -0.8, -1.9], ['gimlet', [], 'sleeve', 0, 0], ['smg', [], 'sleeve', 0, 3]], views: [['vest', 1.4, 0.2], ['shot', 0, 1.3, 0.2, 7], ['shot', 2, 1.3, 0.2, 7], ['shot', 3, 1.3, 0.2, 7]] },
};

export default async function proof(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(install);
  const old = await page.evaluate(() => new URLSearchParams(location.search).get('armourMarks') === '0');
  const tag = process.env.TAG ?? (old ? 'old' : 'new');
  const names = (process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES)).filter(n => CASES[n]);
  const out = {};
  for (const name of names) {
    const c = CASES[name];
    if (!(await page.evaluate(a => window.man(...a), [c.id, !!c.plates]))) { out[name] = 'no spawn'; continue; }
    await steady.frames(page, 30);
    const log = [];
    for (const [gun, mods, piece, x, y] of c.shots) {
      await page.evaluate(a => window.arm(...a), [gun, mods]);
      await steady.frames(page, 90);
      log.push(await page.evaluate(a => window.shoot(...a), [piece, x, y]));
      await steady.frames(page, 3);
      await page.evaluate(() => window.release());
      await steady.frames(page, 40);
      log.push(await page.evaluate(() => window.hits.splice(0).join('; ')));
    }
    await steady.frames(page, 40);
    let n = 0;
    for (const v of c.views) {
      const sh = v[0] === 'shot' ? c.shots[v[1]] : null;
      await page.evaluate(a => window.look(...a), sh ? [sh[2], v[2], v[3], v[4], sh[3], sh[4]] : v);
      await steady.frames(page, 8);
      await h.shot(`${name}-${tag}-${++n}`);
    }
    await page.evaluate(() => window.back());
    out[name] = log;
  }
  return out;
}

/** Runs in the page. */
async function install() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const { ARMOUR } = await import('/src/enemies/wounds/armour.ts');
  window.__lab.settings.overlay = false;
  window.__lab.changed();
  ctx.viewmodel.root.visible = false;
  ctx.weapons.modifiers.bottomlessMag = true;
  ctx.enemies.model.react = () => {};
  P.modifiers.invulnerable = true;
  const wound = ctx.gore.wound.bind(ctx.gore);
  window.hits = [];
  ctx.gore.wound = (c, d, sev, o) => {
    window.hits.push(`wound ${d.type}/${d.source} bone ${d.bone} part ${d.surface?.part ?? '-'}`);
    return wound(c, d, sev, o);
  };
  ctx.events.on('weapon:fired', e => window.hits.push(`fired ${e.weapon}`));
  ctx.events.on('enemy:hit', e => window.hits.push(`hit ${e.damage.source} part ${e.damage.surface?.part ?? '-'} blocked ${!!e.result.blocked}`));
  const cam = ctx.camera;
  const setZoom = cam.setZoom.bind(cam);
  cam.setZoom = () => {};
  const V = () => P.eye.clone().set(0, 0, 0);
  const G = (window.G = { start: P.position.clone(), yaw: P.yaw });

  window.man = (id, plates) => {
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    P.teleport(G.start, G.yaw);
    P.pitch = 0;
    const f = P.forward;
    const at = P.position.clone();
    at.x += f.x * 3;
    at.z += f.z * 3;
    const e = (window.e = window.__lab.spawner.place(id, at, 'off'));
    if (!e) return false;
    if (plates) ctx.enemies.fitPlates(e, ARMOUR.rifle);
    // A body from the pool can still wear the last case's chest plate: off, for a man in his vest alone.
    else for (const b of e.char.bones) for (const o of b.children) if (o.isMesh && o.userData.plateLeft) o.visible = false;
    for (const p of e.plates ?? []) if (!p.worn) p.mesh.userData.plateLeft = true;
    // Nothing wears them: a medium round (the Ultra Mag) would otherwise knock a plate off on the spot.
    for (const p of e.plates ?? []) Object.defineProperty(p, 'hp', { get: () => 1e6, set() {}, configurable: true });
    e.armor = 1e6;
    e.health = 1e6;
    G.stood = e.position.clone();
    // His arms hang at his sides: the gun across his chest would take the rounds meant for the plate.
    const gun = e.char.bones[10].children.find(o => /smg|rifle|gun/i.test(o.name));
    if (gun) gun.visible = false;
    return true;
  };
  /** The piece's mesh: the front chest plate, the helmet, or the chest bone for the vest. */
  const pieceOf = piece => {
    const e = window.e;
    if (piece === 'vest') return null;
    const plates = e.plates ?? [];
    const p = piece === 'helmet'
      ? plates.find(q => q.spec.regions.includes('head'))
      : plates.find(q => q.spec.regions[0] === 'chest' && q.spec.facing === 'front');
    return p?.mesh ?? null;
  };
  /** A point on the piece and the way out of its face, in world space. */
  const spot = (piece, x, y) => {
    const mesh = pieceOf(piece);
    const out = V();
    if (piece === 'sleeve') {
      const toward = V().copy(G.start).sub(G.stood).setY(0).normalize();
      const p = window.e.char.bones[5].localToWorld(V().set(0, -0.1 + y * 0.03, x * 0.03));
      return { p, out: toward };
    }
    if (!mesh) {
      const b = window.e.char.bones[2];
      const p = b.localToWorld(V().set(x * 0.08, 0.1 + y * 0.07, 0));
      out.copy(G.start).sub(G.stood).setY(0).normalize();
      return { p, out };
    }
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    const c = bb.getCenter(V());
    const s = bb.getSize(V());
    const helmet = piece === 'helmet';
    // A slab faces +Z; the helmet's front is towards the player, so its spots go across the face of its box from there.
    const toward = V().copy(G.start).sub(G.stood).setY(0).normalize();
    if (helmet) {
      const centre = mesh.localToWorld(c.clone());
      const right = V().set(toward.z, 0, -toward.x);
      const sz = s.clone().multiply(mesh.getWorldScale(V()));
      const p = centre.addScaledVector(right, x * sz.x * 0.32).add(V().set(0, y * sz.y * 0.28 + sz.y * 0.1, 0));
      return { p, out: toward.clone().add(V().set(0, 0.25, 0)).normalize() };
    }
    const p = mesh.localToWorld(V().set(c.x + x * s.x * 0.4, c.y + y * s.y * 0.4, bb.max.z));
    out.set(0, 0, 1).transformDirection(mesh.matrixWorld);
    return { p, out };
  };

  window.arm = (gun, mods) => {
    const w = ctx.weapons;
    if (!w.owned.has(gun)) w.give(gun);
    for (const m of [...(w.fitted ?? [])]) if (!mods.includes(m)) w.fitMod(m, false);
    for (const m of mods) {
      w.grantMod?.(m);
      w.fitMod?.(m, true);
    }
    if (w.current !== gun) w.switchTo(gun);
  };
  let eyeOwn = P.eyeHeight, eyeHeld = null;
  Object.defineProperty(P, 'eyeHeight', { get: () => eyeHeld ?? eyeOwn, set: v => { eyeOwn = v; } });
  /** Puts the eye `dist` metres out from `p` along `dir`, looking at `p`. */
  const eyeAt = (p, dir, dist) => {
    const at = p.clone().addScaledVector(dir, dist);
    const ground = G.start.y;
    eyeHeld = Math.max(0.12, at.y - ground);
    P.teleport(at.clone().setY(ground), Math.atan2(-(p.x - at.x), -(p.z - at.z)));
    P.pitch = Math.atan2(p.y - at.y, Math.hypot(p.x - at.x, p.z - at.z));
  };
  window.shoot = (piece, x, y) => {
    const { p, out } = spot(piece, x, y);
    eyeAt(p, out, 3);
    setZoom(null);
    ctx.input.simulate('fire', true);
    return `${ctx.weapons.current} [${[...(ctx.weapons.fitted ?? [])].join(' ')}] at ${piece} ${x},${y}`;
  };
  window.release = () => ctx.input.simulate('fire', false);
  window.look = (piece, dist, side, fov = 18, x = 0, y = piece === 'helmet' ? 0.1 : 0) => {
    setZoom(fov);
    const { p, out } = spot(piece, x, y);
    const dir = out.clone().applyAxisAngle(V().set(0, 1, 0), side);
    eyeAt(p, dir, dist);
  };
  window.back = () => {
    setZoom(null);
    eyeHeld = null;
    P.teleport(G.start, G.yaw);
    P.pitch = 0;
  };
}
