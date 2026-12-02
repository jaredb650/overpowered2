// Gore overhaul 2, stage 2c: torn limb stumps and the bone a cut throws, on the Test Range. A man stands a few metres in
// front of the player (AI off, health raised), a limb is cut at one joint through gore's own sever path with a hit of the
// gun named, and the camera goes up to the stump. Or the player's own shotgun is fired at his elbow (SHEET).
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 --timeout 900 --quiet \
//     --script tools/scripts/gore2c-proof.mjs --out tools/out/<you>/p.png
//
// CASES=name,name (default all: <joint>-<husk|trooper>, far-<id>); TAG goes into each file name (default `new`, or `old`
// with ?tornstumps=0 in the url). TEAR=pull|snap|shred|flap asks for that tear on every case (the hit's point is nudged by
// millimetres until the hit picks it, as the game picks: from the hit). Pictures are `<case>-<tag>-<n>.png`.
// SHEET=1: the trigger for tools/sheet.mjs, a real shotgun blast at a Trooper's elbow from 2.4 m (SHEET=cut: the cut alone,
// by an Ultra Mag round's hit, without the blast's blood in front of it):
//   SHEET=1 node tools/sheet.mjs --port <yours> --url "/?map=range" --dpr 1 --w 1440 --h 900 \
//     --script tools/scripts/gore2c-proof.mjs --frames 24 --every 40 --out tools/out/<you>/arm-off.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.SEED ?? 7) });

const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };

// [region cut, the bone that leaves, the gun, the tear it is shown with, views]. A view is [bone, dist, side, fov, lift, above].
const JOINTS = {
  shoulder: ['armL', B.upperArmL, 'shotgun', 'shred', [[B.upperArmL, 0.62, -0.95, 34, -0.02, 0.06], [B.upperArmL, 0.6, -1.9, 34, -0.02, -0.12]]],
  elbow: ['forearmL', B.foreArmL, 'ultramag', 'snap', [[B.foreArmL, 0.55, -0.9, 34, -0.02, 0.0], [B.foreArmL, 0.55, -1.9, 34, -0.02, -0.18]]],
  wrist: ['handL', B.handL, 'ultramag', 'pull', [[B.handL, 0.45, -0.25, 34, 0.0, 0.1], [B.handL, 0.42, -2.5, 34, 0.0, 0.12]]],
  hip: ['legL', B.thighL, 'shotgun', 'shred', [[B.thighL, 0.75, -0.75, 34, -0.06, 0.0], [B.thighL, 0.7, -1.5, 34, -0.06, -0.25]]],
  knee: ['shinL', B.shinL, 'ultramag', 'flap', [[B.shinL, 0.6, -0.8, 34, -0.02, 0.0], [B.shinL, 0.55, -1.6, 34, -0.02, -0.2]]],
  ankle: ['footL', B.footL, 'ultramag', 'snap', [[B.footL, 0.5, -0.8, 34, 0.0, 0.12], [B.footL, 0.48, -1.7, 34, 0.0, 0.0]]],
};
const GUNS = { shotgun: { type: 'pellet', amount: 75, force: 30 }, ultramag: { type: 'bullet', amount: 300, force: 120 } };

export default async function proof(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(install);
  await page.evaluate(install2c);
  const off = await page.evaluate(() => new URLSearchParams(location.search).get('tornstumps') === '0');
  const tag = process.env.TAG ?? (off ? 'old' : 'new');
  if (process.env.SHEET) {
    await page.evaluate(id => window.man(id), process.env.SHEET_ID ?? 'trooper');
    await steady.frames(page, 30);
    await page.evaluate(a => window.arm(...a), ['shotgun', []]);
    await steady.frames(page, 50);
    await page.evaluate(() => window.sheetView());
    await steady.frames(page, 6);
    // SHEET=cut: one Ultra Mag round's worth at the elbow through the sever path, with no blast on the chest behind it:
    // the pieces of bone are easier to follow without a shotgun's cloud of blood.
    if (process.env.SHEET === 'cut') return page.evaluate(a => window.cut(...a), ['forearmL', B.foreArmL, GUNS.ultramag, process.env.TEAR ?? 'snap', 'ultramag']);
    const said = await page.evaluate(() => window.blast());
    await page.evaluate(() => { let k = 3; const f = () => (--k <= 0 ? window.release() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    return said;
  }
  const all = [];
  for (const id of ['trooper', 'husk']) {
    for (const joint of Object.keys(JOINTS)) all.push(`${joint}-${id}`);
    all.push(`far-${id}`);
  }
  const names = process.env.CASES ? process.env.CASES.split(',') : all;
  const out = {};
  for (const name of names) {
    const [what, id] = name.split('-');
    if (!(await page.evaluate(i => window.man(i), id))) { out[name] = 'no spawn'; continue; }
    await steady.frames(page, 30);
    if (what === 'far') {
      // Both arms and a leg off, seen from 22 m: what the far level of detail shows.
      const log = [];
      for (const joint of ['shoulder', 'knee']) log.push(await page.evaluate(a => window.cut(...a), [JOINTS[joint][0], JOINTS[joint][1], GUNS[JOINTS[joint][2]], process.env.TEAR ?? JOINTS[joint][3], JOINTS[joint][2]]));
      log.push(await page.evaluate(a => window.cut(...a), ['forearmR', B.foreArmR, GUNS.ultramag, process.env.TEAR ?? 'snap', 'ultramag']));
      await steady.frames(page, 120);
      await page.evaluate(() => window.lookBone(2, 22, -0.5, 12, 0, 0.2));
      await steady.frames(page, 20);
      log.push(await page.evaluate(() => window.e.char.lod));
      await h.shot(`${name}-${tag}-1`);
      await page.evaluate(() => window.back());
      out[name] = log;
      continue;
    }
    const [region, bone, gun, tear, views] = JOINTS[what];
    out[name] = await page.evaluate(a => window.cut(...a), [region, bone, GUNS[gun], process.env.TEAR ?? tear, gun]);
    // Until the stump has stopped pumping: the jet is in front of what is to be seen.
    await steady.frames(page, Number(process.env.SETTLE ?? 560));
    let n = 0;
    for (const v of views) {
      await page.evaluate(a => window.lookBone(...a), v);
      await steady.frames(page, 6);
      await h.shot(`${name}-${tag}-${++n}`);
      await page.evaluate(() => window.back());
      await steady.frames(page, 2);
    }
    // The limb that left, where it fell: its torn end.
    if (await page.evaluate(() => window.lookLimb())) {
      await steady.frames(page, 6);
      await h.shot(`${name}-${tag}-limb`);
      await page.evaluate(() => window.back());
    }
  }
  return out;
}

/** Runs in the page, after the Test Range helpers below. */
async function install2c() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const limbs = await import('/src/gore/stumps/limbs.ts');
  /** Cuts `region` through gore's own sever path with a hit of `gun` at the joint, nudged until it picks `tear`. */
  window.cut = (region, bone, gun, tear, source) => {
    const e = window.e;
    const at = e.char.bones[bone].getWorldPosition(P.eye.clone());
    const dir = at.clone().sub(P.eye).normalize();
    const d = { ...gun, point: at.clone(), dir, source, bone };
    for (let i = 0; i < 400 && tear && limbs.chooseLimbTear(d) !== tear; i++) d.point.set(at.x + (i % 20) * 0.001, at.y + Math.floor(i / 20) * 0.001, at.z);
    const picked = limbs.chooseLimbTear(d);
    const res = ctx.gore.sever(e.char, region, d);
    return `${region} by ${source}: ${picked}${res ? '' : ' (no cut)'}`;
  };
  const eye = { held: null };
  /** Camera on the nearest loose limb's cut end, from 0.5 m. */
  window.lookLimb = () => {
    const g = ctx.gore;
    const list = g.limbs ?? [];
    const l = list[list.length - 1];
    if (!l) return false;
    const root = l.piece.bones[l.rootBone];
    const c = root.getWorldPosition(P.eye.clone());
    // Out of the cut end: the stump mesh's own +Y.
    const end = root.children.find(o => o.name?.startsWith('stump:limb'));
    const out = end ? end.localToWorld(P.eye.clone().set(0, 1, 0)).sub(end.getWorldPosition(P.eye.clone())).normalize() : P.eye.clone().set(0, 0, 1);
    const at = c.clone().addScaledVector(out, 0.36);
    at.x += out.z * 0.22; at.z -= out.x * 0.22;
    at.y = Math.max(c.y + 0.28, at.y + 0.2);
    window.lookFrom(at, c, 34);
    return true;
  };
  /** The shooter's view for the contact sheet: 2.4 m off, a step to his left so the arm and what flies off it are in profile, zoomed. */
  window.sheetView = () => {
    const e = window.e;
    const el = e.char.bones[6].getWorldPosition(P.eye.clone());
    const f = window.G.start.clone().sub(window.G.stood).setY(0).normalize();
    const at = el.clone().addScaledVector(f, 2.3);
    at.x += f.z * 0.7; at.z -= f.x * 0.7;
    at.y = el.y + 0.15;
    window.lookFrom(at, el.clone().setY(el.y - 0.1), Number(new URLSearchParams(location.search).get('fov') ?? 34));
  };
  window.blast = () => {
    const e = window.e;
    const target = e.char.bones[6].getWorldPosition(P.eye.clone());
    target.y += 0.03;
    const d = target.clone().sub(P.eye);
    P.yaw = Math.atan2(-d.x, -d.z);
    P.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    // His arm's pools are a share of his health, which the proof raised: put them back to a Trooper's own.
    for (const k of e.limbHp.keys()) e.limbHp.set(k, Math.min(e.limbHp.get(k), 40));
    ctx.input.simulate('fire', true);
    return 'shotgun at his left elbow from 2.4 m';
  };
}

/** Runs in the page. */
async function install() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  window.__lab.settings.overlay = false;
  window.__lab.changed();
  ctx.viewmodel.root.visible = false;
  ctx.weapons.modifiers.bottomlessMag = true;
  // He takes every round standing, with no flinch or fall (the wound rules are untouched): a body knocked over shows its
  // wound to the floor. `?react=1` keeps the game's reactions.
  if (!new URLSearchParams(location.search).has('react')) ctx.enemies.model.react = () => {};
  P.modifiers.invulnerable = true;
  // What gore was asked to wound with, for the log.
  const wound = ctx.gore.wound.bind(ctx.gore);
  window.hits = [];
  ctx.gore.wound = (c, d, sev, o) => {
    const was = c.openings;
    const r = wound(c, d, sev, o);
    window.hits.push(`${d.type}/${d.source} bone ${d.bone} part ${d.surface?.part ?? '-'} force ${d.force}${d.vaporize ? ' vapor' : ''}${d.slicePlaneNormal ? ' slice' : ''}${o?.holdOpen ? ' held' : ''} opens ${was}->${c.openings}`);
    return r;
  };
  const cam = ctx.camera;
  const setZoom = cam.setZoom.bind(cam);
  cam.setZoom = () => {};
  const zoom = fov => setZoom(fov);
  const V = () => P.eye.clone().set(0, 0, 0);
  const G = (window.G = { start: P.position.clone(), yaw: P.yaw });
  const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };

  window.man = id => {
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
    G.stood = e.position.clone();
    // Lives through everything here. Only his health: his limb pools are shares of his max health.
    e.health = 100000;
    return true;
  };
  const wp = b => window.e.char.bones[b].getWorldPosition(V());
  const mix = (a, b, t) => wp(a).lerp(wp(b), t);
  const local = (b, x, y, z) => window.e.char.bones[b].localToWorld(V().set(x, y, z));
  const SPOTS = {
    chest: () => local(B.chest, 0.03, 0.1, 0),
    bicep: () => mix(B.upperArmR, B.foreArmR, 0.5),
    thigh: () => mix(B.thighR, B.shinR, 0.5),
    thighL: () => mix(B.thighL, B.shinL, 0.55),
    calf: () => mix(B.shinR, B.footR, 0.5),
    calfLow: () => mix(B.shinR, B.footR, 0.62),
    calfHigh: () => mix(B.shinR, B.footR, 0.38),
  };
  const SPOT_BONE = { chest: B.chest, bicep: B.upperArmR, thigh: B.thighR, thighL: B.thighL, calf: B.shinR, calfLow: B.shinR, calfHigh: B.shinR };
  const front = () => G.start.clone().sub(G.stood).setY(0).normalize();

  /** The player's gun, with its mods fitted, in the hands. */
  window.arm = (gun, mods) => {
    const w = ctx.weapons;
    if (!w.owned.has(gun)) w.give(gun);
    // Only these mods: nothing left from the last case.
    for (const m of [...(w.fitted ?? [])]) if (!mods.includes(m)) w.fitMod(m, false);
    for (const m of mods) {
      w.grantMod?.(m);
      w.fitMod?.(m, true);
    }
    if (w.current !== gun) w.switchTo(gun);
  };
  /** Stands `dist` metres from the spot, on his front (negative: behind him). */
  window.stand = (spot, dist) => {
    const f = front();
    const at = SPOTS[spot]().addScaledVector(f, dist);
    at.y = G.start.y;
    P.teleport(at, Math.atan2(f.x, f.z));
  };
  /** Aims the gun in the hands at the spot and pulls the trigger. */
  window.shoot = (spot, dist) => {
    const w = ctx.weapons;
    const gun = w.current;
    const target = SPOTS[spot]();
    const d = target.clone().sub(P.eye);
    G.shot = { bone: SPOT_BONE[spot], local: window.e.char.bones[SPOT_BONE[spot]].worldToLocal(target.clone()), dir: d.clone().normalize() };
    P.yaw = Math.atan2(-d.x, -d.z);
    P.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    ctx.input.simulate('fire', true);
    return `${gun} [${[...(w.fitted ?? [])].join(' ')}] at ${spot} from ${dist} m`;
  };
  window.release = () => ctx.input.simulate('fire', false);
  /** What the body carries now: openings, strips, the chest's steps, cut parts. */
  window.state = () => {
    const c = window.e.char;
    const hits = window.hits.splice(0).join('; ');
    return { hits, openings: c.openings, stripped: [...c.strippedLimbs.keys()], severed: [...c.severed], opened: c.torsoTrauma.opened,
      worse: c.torsoTrauma.worse ?? null, organs: c.organsGone?.toString(2), alive: window.e.alive };
  };

  let eyeOwn = P.eyeHeight, eyeHeld = null;
  Object.defineProperty(P, 'eyeHeight', { get: () => eyeHeld ?? eyeOwn, set: v => { eyeOwn = v; } });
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
    P.teleport(at, Math.atan2(-dx, -dz));
    eyeHeld = Math.max(0.12, c.y + above - at.y);
    P.pitch = Math.atan2(c.y - (at.y + eyeHeld), Math.hypot(dx, dz));
  };
  /** Camera: back along the last shot's line from where it struck (`dist` metres; negative: from the far side, looking back). */
  window.lookShot = (dist = 1, fov = 40, off = 0) => {
    zoom(fov);
    const s = G.shot;
    const c = window.e.char.bones[s.bone].localToWorld(s.local.clone());
    const at = c.clone().addScaledVector(s.dir, -dist);
    at.x += s.dir.z * off;
    at.z -= s.dir.x * off;
    const dx = c.x - at.x, dz = c.z - at.z;
    const ground = G.start.y;
    eyeHeld = Math.max(0.12, at.y - ground);
    P.teleport(at.clone().setY(ground), Math.atan2(-dx, -dz));
    P.pitch = Math.atan2(c.y - at.y, Math.hypot(dx, dz));
  };
  /** Camera at `at` looking at `c`. */
  window.lookFrom = (at, c, fov = 40) => {
    zoom(fov);
    const dx = c.x - at.x, dz = c.z - at.z;
    const ground = G.start.y;
    eyeHeld = Math.max(0.12, at.y - ground);
    P.teleport(at.clone().setY(ground), Math.atan2(-dx, -dz));
    P.pitch = Math.atan2(c.y - at.y, Math.hypot(dx, dz));
  };
  window.back = () => {
    zoom(null);
    eyeHeld = null;
    P.teleport(G.start, G.yaw);
    P.pitch = 0;
  };
}
