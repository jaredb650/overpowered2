// Stage 1 of gore overhaul 2: pictures of the layer under the skin, written straight onto bodies (no gun changes).
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 --timeout 300 --quiet \
//     --script tools/scripts/underskin-proof.mjs --out tools/out/<you>/us.png
//   CASES=name,name   which cases (default all)        TAG=after   goes into each file name
// Add `&light=1` to keep the weapon light on (charred bodies are black without it: that is the game's night).
// With `?underskin=0` in the url the same cases are written the way the 2026-12-02 audits wrote them onto the old inner body
// (deep craters, the fire's paint), for the "today" half of each pair. docs/notes/characters.md, "Under the skin".
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.SEED ?? 5) });

const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };

// view: [bone looked at, distance, radians round the body from the front, field of view, how far above the bone to aim,
//        how far above the aim point the camera is]
// js: run with the new layer; old: run on `?underskin=0` (what the audits could do with today's code).
const CASES = {
  'calf': { id: 'husk', view: [B.shinR, 0.95, 0.5, 40, -0.2, 0.3],
    js: "strip('calf', 0.085)",
    old: "carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('calf', 0.075, 0.06, 2, 'side')" },
  'calf-trooper': { id: 'trooper', view: [B.shinR, 0.95, 0.5, 40, -0.2, 0.3],
    js: "strip('calf', 0.085)",
    old: "carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('calf', 0.075, 0.06, 2, 'side')" },
  'bicep': { id: 'husk', view: [B.upperArmR, 0.9, -0.5, 40, -0.12, 0.1],
    js: "strip('bicep', 0.07)",
    old: "carve('bicep', 0.06, 0.05); carve('bicep', 0.06, 0.05, 2, true); carve('bicep', 0.06, 0.05, 2, 'side')" },
  // The Trooper's gun arm is seen from his own right and a little behind: from in front his other forearm hides it.
  'bicep-trooper': { id: 'trooper', body: [B.upperArmR, B.foreArmR, [-1, 0, -0.55], 0.85, 40, 0.08],
    js: "strip('bicep', 0.07)",
    old: "carve('bicep', 0.06, 0.05); carve('bicep', 0.06, 0.05, 2, true); carve('bicep', 0.06, 0.05, 2, 'side')" },
  'chest': { id: 'husk', view: [B.chest, 1.15, 0.25, 40, 0.08, 0.1],
    js: "patch('chestL', 0.095, 0.8)",
    old: "carve('chestL', 0.11, 0.09)" },
  // The Trooper holds his gun across his chest, so his is opened from behind, where nothing is in the way.
  'chest-trooper': { id: 'trooper', along: [1.0, 40, 0.1, 0.1],
    js: "patchOn(B.chest, [0.11, 0.12, 0], [0.55, 0, -1], 0.1, 0.8)",
    old: "carveOn(B.chest, [0.11, 0.12, 0], [0.55, 0, -1], 0.11, 0.09)" },
  'thigh': { id: 'husk', view: [B.thighR, 1.0, 0.0, 40, -0.2, 0.2],
    js: "bore('thigh', 0.04)",
    old: "carve('thigh', 0.045, 0.2, 2, false, 0.12); carve('thigh', 0.045, 0.2, 2, true, 0.12)" },
  'thigh-trooper': { id: 'trooper', view: [B.thighR, 1.0, 0.0, 40, -0.2, 0.2],
    js: "bore('thigh', 0.04)",
    old: "carve('thigh', 0.045, 0.2, 2, false, 0.12); carve('thigh', 0.045, 0.2, 2, true, 0.12)" },
  'calf-charred': { id: 'husk', view: [B.shinR, 0.95, 0.5, 40, -0.2, 0.3],
    js: "burnt(1, 0.45); strip('calf', 0.085, 1)",
    old: "burnt(1, 0.75); carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('calf', 0.075, 0.06, 2, 'side')" },
  // A whole burnt Trooper: skin and clothes partly gone (0.5), and burnt right through (0.9).
  'burnt-trooper': { id: 'trooper', view: [B.spine, 2.6, 0.35, 44, -0.1, 0.4],
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
  'burnt-trooper-close': { id: 'trooper', view: [B.chest, 1.2, 0.35, 42, 0.1, 0.1],
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
  'burnt-trooper-legs': { id: 'trooper', view: [B.shinR, 1.15, 0.5, 42, 0.05, 0.3],
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
  'burnt-trooper-through': { id: 'trooper', view: [B.spine, 2.6, 0.35, 44, -0.1, 0.4],
    js: "burnt(1, 0.75, 0.9)", old: "burnt(1, 0.75)" },
  'burnt-husk': { id: 'husk', view: [B.spine, 2.6, 0.35, 44, -0.1, 0.4],
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
  // What a face is over: the skinned face, the skull, and the burnt one (the Husk has no helmet in the way).
  'face-muscle': { id: 'husk', view: [B.head, 0.6, 0.45, 40, 0.1, 0.02],
    js: "patch('head', 0.2, 0.5)", old: "carve('head', 0.09, 0.03)" },
  'face-skull': { id: 'husk', view: [B.head, 0.6, 0.45, 40, 0.1, 0.02],
    js: "patch('head', 0.2, 0.78)", old: "carve('head', 0.09, 0.08)" },
  'face-burnt': { id: 'husk', view: [B.head, 0.6, 0.45, 40, 0.1, 0.02],
    js: "burnt(1, 0.75, 1, 'head')", old: "burnt(1, 0.75, 0, 'head')" },
  // The two burnt faces (anatomy/open.ts, BurntFace; the owner keeps both): the skull with bared teeth, and the mask
  // melted into the face. `setBurntFace` is missing before the shredded-look pass, which then draws the skull.
  'face-burnt-skull': { id: 'husk', view: [B.head, 0.6, 0.45, 40, 0.1, 0.02],
    js: "window.e.char.setBurntFace?.(0); burnt(1, 0.75, 1, 'head')", old: "burnt(1, 0.75, 0, 'head')" },
  'face-burnt-mask': { id: 'husk', view: [B.head, 0.6, 0.45, 40, 0.1, 0.02],
    js: "window.e.char.setBurntFace?.(1); burnt(1, 0.75, 1, 'head')", old: "burnt(1, 0.75, 0, 'head')" },
  'hand': { id: 'husk', view: [B.handR, 0.5, -0.6, 40, -0.08, 0.05],
    js: "patch('hand', 0.16, 0.5)", old: "carve('hand', 0.05, 0.03)" },
  'hand-bones': { id: 'husk', view: [B.handR, 0.5, -0.6, 40, -0.08, 0.05],
    js: "patch('hand', 0.16, 0.78)", old: "carve('hand', 0.05, 0.03)" },
  'foot-bones': { id: 'husk', view: [B.footR, 0.6, 0.6, 40, 0.0, 0.25],
    js: "patch('foot', 0.2, 0.78)", old: "carve('foot', 0.05, 0.03)" },
  // Far: 30 m off, which the game draws at the next level of detail (26 to 60 m): a stripped calf, a stripped bicep, an
  // opened chest or a bored thigh, and the burnt Trooper. Zoomed in, so there is something to look at. The Test Range
  // has no 60 m line, so the level past that (paint only) is held on the same body at 30 m: `paint` in the name.
  'far': { id: 'husk', dist: 31, view: [B.spine, 30, 0.04, 8, -0.1, 0.6],
    js: "strip('calf', 0.085); strip('bicep', 0.07); patch('chestL', 0.095, 0.8)",
    old: "carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('bicep', 0.06, 0.05); carve('chestL', 0.11, 0.09)" },
  'far-trooper': { id: 'trooper', dist: 31, view: [B.spine, 30, 0.04, 8, -0.1, 0.6],
    js: "strip('calf', 0.085); strip('bicep', 0.07); bore('thigh', 0.04)",
    old: "carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('bicep', 0.06, 0.05); carve('thigh', 0.045, 0.2, 2, false, 0.12)" },
  'far-burnt': { id: 'trooper', dist: 31, view: [B.spine, 30, 0.04, 8, -0.1, 0.6],
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
  'far-paint': { id: 'husk', dist: 31, view: [B.spine, 30, 0.04, 8, -0.1, 0.6], lod: 2,
    js: "strip('calf', 0.085); strip('bicep', 0.07); patch('chestL', 0.095, 0.8)",
    old: "carve('calf', 0.075, 0.06); carve('calf', 0.075, 0.06, 2, true); carve('bicep', 0.06, 0.05); carve('chestL', 0.11, 0.09)" },
  'far-paint-burnt': { id: 'trooper', dist: 31, view: [B.spine, 30, 0.04, 8, -0.1, 0.6], lod: 2,
    js: "burnt(1, 0.75, 0.5)", old: "burnt(1, 0.75)" },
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
  const tag = process.env.TAG ?? (await page.evaluate(() => (new URLSearchParams(location.search).get('underskin') === '0' ? 'today' : 'new')));
  const old = await page.evaluate(() => new URLSearchParams(location.search).get('underskin') === '0');
  const names = (process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES)).filter(n => CASES[n]);
  const out = {};
  for (const name of names) {
    const c = CASES[name];
    const ok = await page.evaluate(([id, d]) => window.man(id, d), [c.id, c.dist ?? 2.6]);
    if (!ok) { out[name] = 'no spawn'; continue; }
    await steady.frames(page, 30);
    out[name] = await page.evaluate(js => { try { return (0, eval)(js) ?? null; } catch (err) { return String(err.stack ?? err); } }, old ? c.old : c.js);
    await steady.frames(page, 4);
    if (c.along) await page.evaluate(a => window.lookAlong(...a), c.along);
    else if (c.body) await page.evaluate(a => window.lookBody(...a), c.body);
    else await page.evaluate(a => window.lookBone(...a), c.view);
    await steady.frames(page, 12);
    if (c.lod !== undefined) {
      await page.evaluate(l => { const ch = window.e.char; ch.setLod(l, true); ch.setLod = () => {}; }, c.lod);
      await steady.frames(page, 3);
    }
    out[name + '-flesh'] = await page.evaluate(() => [...(window.e.char.a.flesh ?? [])].map(v => +v.toFixed(3)).join(' '));
    out[name + '-lod'] = await page.evaluate(() => window.e.char.lod);
    await h.shot(`${name}-${tag}`);
    await page.evaluate(() => window.back());
    await steady.frames(page, 2);
  }
  return out;
}

/** Runs in the page. */
async function install() {
  const { ctx } = window.__op2;
  window.__lab.settings.overlay = false;
  window.__lab.changed();
  ctx.viewmodel.root.visible = false;
  // The weapon light off (it burns the middle of a close picture out), and the camera's zoom ours alone.
  if (!new URLSearchParams(location.search).has('light')) {
    const lights = [...(ctx.weapons.fitted ?? [])].filter(m => /Light$/.test(m));
    for (const m of lights) ctx.weapons.fitted.delete(m);
    if (lights.length) ctx.weapons.fittedVersion++;
  }
  const cam = ctx.camera;
  const setZoom = cam.setZoom.bind(cam);
  cam.setZoom = () => {};
  const zoom = fov => setZoom(fov);
  const V = () => ctx.player.eye.clone().set(0, 0, 0);
  const G = (window.G = { start: ctx.player.position.clone(), yaw: ctx.player.yaw });
  const B = (window.B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 });

  /** One enemy `dist` metres in front of the player, AI off, health raised so nothing here kills it. */
  window.man = (id, dist = 2.6) => {
    // A level of detail held for the last picture is let go: bodies are pooled.
    if (window.e?.char && Object.hasOwn(window.e.char, 'setLod')) delete window.e.char.setLod;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    ctx.player.teleport(G.start, G.yaw);
    ctx.player.pitch = 0;
    const f = ctx.player.forward;
    const at = ctx.player.position.clone();
    at.x += f.x * dist;
    at.z += f.z * dist;
    const e = (window.e = window.__lab.spawner.place(id, at, 'off'));
    if (!e) return false;
    G.stood = e.position.clone();
    e.health = 100000;
    return true;
  };

  const wp = b => window.e.char.bones[b].getWorldPosition(V());
  const mix = (a, b, t) => wp(a).lerp(wp(b), t);
  const local = (b, x, y, z) => window.e.char.bones[b].localToWorld(V().set(x, y, z));
  const SPOTS = (window.SPOTS = {
    head: () => local(B.head, 0, 0.09, 0.015),
    chest: () => local(B.chest, 0, 0.1, 0),
    chestL: () => local(B.chest, 0.07, 0.1, 0),
    chestSide: () => local(B.chest, 0.1, 0.12, 0),
    belly: () => local(B.spine, 0, 0.06, 0),
    hand: () => local(B.handR, 0, -0.07, 0.02),
    foot: () => local(B.footR, 0, -0.03, 0.06),
    bicep: () => mix(B.upperArmR, B.foreArmR, 0.5),
    forearm: () => mix(B.foreArmR, B.handR, 0.5),
    thigh: () => mix(B.thighR, B.shinR, 0.5),
    calf: () => mix(B.shinR, B.footR, 0.5),
  });
  const SPOT_BONE = { hand: B.handR, foot: B.footR, calf: B.shinR, forearm: B.foreArmR, bicep: B.upperArmR, thigh: B.thighR, chest: B.chest, chestL: B.chest, chestSide: B.chest, belly: B.spine, head: B.head };
  const front = () => G.start.clone().sub(G.stood).setY(0).normalize();

  /** Today's way: a crater written straight onto the body, from the front, the back (`flip` true) or the side. */
  window.carve = (spot, radius, depth, kind = 2, flip = false, half = 0.07) => {
    const mid = SPOTS[spot]();
    const dir = spot === 'chestSide' ? front().applyAxisAngle(V().set(0, 1, 0), -0.9).negate() : front().negate();
    if (flip === 'side') dir.set(-dir.z, 0, dir.x);
    else if (flip) dir.negate();
    const point = mid.clone().addScaledVector(dir, -half);
    window.e.char.wound({ kind, bone: SPOT_BONE[spot], point, dir, radius, depth, ragged: 1 });
    return 'carved';
  };
  /** The new layer: a limb stripped to the bone in a band `half` metres either side of the spot. */
  window.strip = (spot, half, char = 0) => window.e.char.stripLimb(SPOT_BONE[spot], SPOTS[spot](), half, undefined, char);
  /** A patch of skin and muscle gone at the spot, on the side facing the player. */
  window.patch = (spot, radius, depth, char = 0) => {
    const mid = SPOTS[spot]();
    // On the side facing the player, or for the body's own left side, half way round to it.
    const out = spot === 'chestSide' ? front().applyAxisAngle(V().set(0, 1, 0), -0.9) : front();
    const point = mid.clone().addScaledVector(out, 0.1);
    return window.e.char.openPatch(SPOT_BONE[spot], point, radius, depth, char);
  };
  /** A patch at a place given on a bone's own axes (`l`), on the side its own direction `n` faces; the camera can then look along it. */
  const on = (bone, l, n) => {
    const b = window.e.char.bones[bone];
    b.updateWorldMatrix(true, false);
    G.at = b.localToWorld(V().set(l[0], l[1], l[2]));
    G.out = V().set(n[0], n[1], n[2]).transformDirection(b.matrixWorld).setY(0).normalize();
  };
  window.patchOn = (bone, l, n, radius, depth, char = 0) => {
    on(bone, l, n);
    return window.e.char.openPatch(bone, G.at.clone().addScaledVector(G.out, 0.11), radius, depth, char);
  };
  window.carveOn = (bone, l, n, radius, depth) => {
    on(bone, l, n);
    window.e.char.wound({ kind: 2, bone, point: G.at.clone().addScaledVector(G.out, 0.07), dir: G.out.clone().negate(), radius, depth, ragged: 1 });
    return 'carved';
  };
  /** A hole right through, front to back. */
  window.bore = (spot, radius, char = 0) => window.e.char.boreThrough(SPOT_BONE[spot], SPOTS[spot]().addScaledVector(front(), 0.1), front().negate(), radius, char);
  /** Burnt as the game burns a corpse (char, burn-through from the chest), and with `open` the skin burnt open that far. */
  window.burnt = (burn, eaten, open = 0, from = 'chest') => {
    const c = window.e.char;
    c.setBurnOrigin(SPOT_BONE[from], SPOTS[from]().addScaledVector(front(), 0.12));
    c.setBurn(burn);
    c.setBurnThrough(eaten);
    c.setEmber(0);
    if (open > 0) c.setBurnOpen?.(open);
    return 'burnt';
  };

  // The eye's height is ours while a picture is taken (it is the player's own, and eases to standing height otherwise).
  let eyeOwn = ctx.player.eyeHeight, eyeHeld = null;
  Object.defineProperty(ctx.player, 'eyeHeight', { get: () => eyeHeld ?? eyeOwn, set: v => { eyeOwn = v; } });
  /** Camera: the player's own eye moved to look at a bone from `dist` away, `side` radians round the body from its front. */
  window.lookBone = (bone, dist = 1.2, side = 0, fov = 40, lift = 0, above = 0.25) => {
    zoom(fov);
    const c = window.e.char.bones[bone].getWorldPosition(V());
    c.y += lift;
    const f = front();
    const cs = Math.cos(side), sn = Math.sin(side);
    const at = G.start.clone();
    at.x = c.x + (f.x * cs - f.z * sn) * dist;
    at.z = c.z + (f.z * cs + f.x * sn) * dist;
    const dx = c.x - at.x, dz = c.z - at.z;
    ctx.player.teleport(at, Math.atan2(-dx, -dz));
    eyeHeld = Math.max(0.12, c.y + above - at.y);
    ctx.player.pitch = Math.atan2(c.y - (at.y + eyeHeld), Math.hypot(dx, dz));
  };
  /** Camera: looking back along the direction the last `patchOn` faced, `turn` radians round from it. */
  window.lookAlong = (dist = 1, fov = 40, turn = 0, above = 0.1) => {
    zoom(fov);
    const c = G.at.clone();
    const f = G.out.clone().applyAxisAngle(V().set(0, 1, 0), turn);
    const at = G.start.clone();
    at.x = c.x + f.x * dist;
    at.z = c.z + f.z * dist;
    const dx = c.x - at.x, dz = c.z - at.z;
    ctx.player.teleport(at, Math.atan2(-dx, -dz));
    eyeHeld = Math.max(0.12, c.y + above - at.y);
    ctx.player.pitch = Math.atan2(c.y - (at.y + eyeHeld), Math.hypot(dx, dz));
  };
  /** Camera: looking at the middle of a limb segment from a direction given on the chest's own axes (-X is his right, -Z his back). */
  window.lookBody = (a, b, n, dist = 1, fov = 40, above = 0.1) => {
    const chest = window.e.char.bones[B.chest];
    chest.updateWorldMatrix(true, false);
    G.at = mix(a, b, 0.5);
    G.out = V().set(n[0], n[1], n[2]).transformDirection(chest.matrixWorld).setY(0).normalize();
    window.lookAlong(dist, fov, 0, above);
  };
  window.back = () => {
    zoom(null);
    eyeHeld = null;
    ctx.player.teleport(G.start, G.yaw);
    ctx.player.pitch = 0;
  };
}
