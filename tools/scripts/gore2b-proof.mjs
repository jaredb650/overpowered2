// Gore overhaul 2, stage 2b: strips, bores and a chest that gets worse, by really shooting on the Test Range. A man stands
// a few metres in front of the player (AI off, health raised so he lives through all of it), the player's own gun is
// aimed at a place on him and fired, and the camera then goes up to the wound.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 --timeout 600 --quiet \
//     --script tools/scripts/gore2b-proof.mjs --out tools/out/<you>/p.png
//
// CASES=name,name (default all); TAG goes into each file name (default `new`, or `off` with ?openwounds=0 in the url).
// Each case's pictures are `<case>-<tag>-<n>.png`: one after each shot, then the views that show it best.
// SHEET=<case>: the trigger for tools/sheet.mjs: every shot of the case but the last as above, then the last fired from
// the shooter's eye and handed over at once, so the sheet shows it happen:
//   SHEET=chest-cavity-husk node tools/sheet.mjs --port <yours> --url "/?map=range" --dpr 1 --w 1440 --h 900 \
//     --script tools/scripts/gore2b-proof.mjs --frames 18 --every 48 --out tools/out/<you>/cavity.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.SEED ?? 7) });

const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, upperArmL: 5, foreArmL: 6, handL: 7, upperArmR: 8, foreArmR: 9, handR: 10, thighL: 11, shinL: 12, footL: 13, thighR: 14, shinR: 15, footR: 16 };

// shots: [gun, mods, spot, metres away, frames to wait]. views: [bone, dist, side, fov, lift, above] as lookBone takes them.
const CASES = {};
for (const id of ['husk', 'trooper']) {
  CASES[`calf-ultramag-${id}`] = { id, shots: [['ultramag', [], 'calf', 3]],
    views: [[B.shinR, 0.9, 0.45, 40, -0.15, 0.3], [B.shinR, 0.9, -1.2, 40, -0.15, 0.3]] };
  // The same calf hit again: by the Gimlet (a rifle round, under the pool: the band tears wider), then by the Ultra Mag (a
  // full pool: lane 2a's rule cuts it at the nearer joint).
  CASES[`calf-again-${id}`] = { id, shots: [['ultramag', [], 'calf', 3], ['gimlet', [], 'calfLow', 3], ['gimlet', [], 'calfHigh', 3], ['ultramag', [], 'calf', 3]],
    views: [[B.shinR, 0.9, 0.45, 40, -0.15, 0.3]], every: true };
  CASES[`bicep-shotgun-${id}`] = { id, shots: [['shotgun', [], 'bicep', 2.6]],
    views: [[B.upperArmR, 0.85, -0.6, 40, -0.12, 0.1], [B.upperArmR, 0.85, -1.6, 40, -0.12, 0.1]] };
  // The Trooper holds his gun across his chest: his is shot from behind.
  const chest = id === 'trooper' ? -1 : 1;
  CASES[`chest-sabot-${id}`] = { id, shots: [['sabot', [], 'chest', 4 * chest]],
    views: [['shot', 1.1, 40], ['shot', -1.1, 40], [B.chest, 1.1, 0.35, 40, 0.1, 0.05], [B.chest, 1.1, Math.PI, 40, 0.1, 0.05]] };
  // His left thigh: the Husk's belt straps hang over the right one.
  CASES[`thigh-lance-${id}`] = { id, shots: [['lance', [], 'thighL', 4]],
    views: [['shot', 0.9, 40], ['shot', -0.9, 40], [B.thighL, 1.0, 1.2, 40, -0.2, 0.15]] };
  CASES[`thigh-hyper-${id}`] = { id, shots: [['ultramag', ['ultramagHyper'], 'thighL', 4]],
    views: [['shot', 0.9, 40], ['shot', -0.9, 40], [B.thighL, 1.0, 1.2, 40, -0.2, 0.15]] };
  CASES[`calf-ap-${id}`] = { id, shots: [['gimlet', ['gimletAp'], 'calf', 3]],
    views: [['shot', 0.7, 40], [B.shinR, 0.8, 0.4, 40, -0.1, 0.25]] };
  // A chest blown open by a shotgun, then three more blasts into the opening: lungs and heart out, then a cavity through.
  CASES[`chest-cavity-${id}`] = { id, shots: Array.from({ length: 4 }, () => ['shotgun', [], 'chest', 2.2 * chest]),
    views: [[B.chest, 1.1, 0.0, 40, 0.1, 0.05], ['shot', 1.1, 40], ['shot', -1.1, 40], [B.chest, 1.1, 0.4, 40, 0.1, 0.05], [B.chest, 1.2, Math.PI, 40, 0.1, 0.05]], every: true };
}

export default async function proof(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(install);
  const off = await page.evaluate(() => new URLSearchParams(location.search).get('openwounds') === '0');
  const tag = process.env.TAG ?? (off ? 'off' : 'new');
  const sheet = process.env.SHEET;
  const names = sheet ? [sheet] : (process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES)).filter(n => CASES[n]);
  const out = {};
  for (const name of names) {
    const c = CASES[name];
    if (!(await page.evaluate(id => window.man(id), c.id))) { out[name] = 'no spawn'; continue; }
    await steady.frames(page, 30);
    let n = 0;
    const log = [];
    for (let s = 0; s < c.shots.length; s++) {
      const [gun, mods, spot, dist] = c.shots[s];
      await page.evaluate(a => window.arm(...a), [gun, mods]);
      await steady.frames(page, 50);
      await page.evaluate(a => window.stand(...a), [spot, dist]);
      await steady.frames(page, 4);
      log.push(await page.evaluate(a => window.shoot(...a), [spot, dist]));
      if (sheet && s === c.shots.length - 1) {
        // Let go after 3 frames, by the page's own frames: the sheet's frames are what moves the clock now.
        await page.evaluate(() => { let k = 3; const f = () => (--k <= 0 ? window.release() : requestAnimationFrame(f)); requestAnimationFrame(f); });
        return log;
      }
      // The trigger is held for 3 frames (a tap: a Lance's rail shot), and the body settles.
      await steady.frames(page, 3);
      await page.evaluate(() => window.release());
      await steady.frames(page, 75);
      log.push(await page.evaluate(() => window.state()));
      if (c.every || s === c.shots.length - 1) {
        const views = c.every && s < c.shots.length - 1 ? c.views.slice(0, 1) : c.views;
        for (const v of views) {
          await page.evaluate(a => (a[0] === 'shot' ? window.lookShot(...a.slice(1)) : window.lookBone(...a)), v);
          await steady.frames(page, 6);
          await h.shot(`${name}-${tag}-${++n}`);
          await page.evaluate(() => window.back());
          await steady.frames(page, 2);
        }
      }
    }
    out[name] = log;
  }
  return out;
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
  window.back = () => {
    zoom(null);
    eyeHeld = null;
    P.teleport(G.start, G.yaw);
    P.pitch = 0;
  };
}
