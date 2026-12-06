// Blood on gear (2026-12-06): does the blood from a wound show on the kit over the body (the front plate, the helmet), or run
// underneath it? A living Trooper on the Test Range takes GEAR_SHOTS SMG rounds in the upper chest (GEAR_WEAPON=smg, the
// default), GEAR_SWINGS katana cuts at the collar (GEAR_WEAPON=sword), or rounds from any other gun; then the camera stands
// GEAR_DIST (1.5) m in front of him and stills are taken GEAR_AT seconds (comma list, "6,12") after the first hit, on a frozen
// clock (repeatable). The result measures where the blood went: every streak's path over the body's triangles (each one
// sorted as plate metal, cloth, skin or rubber, and whether it lies behind his front plate), and what the plate itself holds.
//
//   GEAR_WEAPON=smg GEAR_AT=6,12 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --dpr 2 --w 1440 --h 900 \
//     --timeout 600 --script tools/scripts/blood-on-gear.mjs --out tools/out/<you>/smg.png
//
// Stills land next to --out as <name>-<t>s.png. GEAR_MOVIE=1: no stills; the camera is set and the script returns at once, for
// tools/sheet.mjs --video (the hits come on the page's own clock as the sheet steps it).
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: Number(process.env.STEADY_SEED ?? 1) });

export default async function (page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page, { until: "!!window.__lab && window.__op2?.game?.state === 'playing'" });
  await steady.frames(page, 30);
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const arg = {
    weapon: process.env.GEAR_WEAPON ?? 'smg',
    swings: Number(process.env.GEAR_SWINGS ?? 3),
    shots: Number(process.env.GEAR_SHOTS ?? 1),
    dist: Number(process.env.GEAR_DIST ?? 1.5),
    pitch: process.env.GEAR_PITCH ? Number(process.env.GEAR_PITCH) : null,
    yaw: process.env.GEAR_YAW ? process.env.GEAR_YAW.split(',').map(Number) : [-0.03, 0, 0.03],
    fov: Number(process.env.GEAR_FOV ?? 50),
    plate: !!process.env.GEAR_PLATE,
  };
  const at = (process.env.GEAR_AT ?? '6,12').split(',').map(Number);
  await page.evaluate(install, arg);
  if (process.env.GEAR_MOVIE) return 'movie';
  // Wait for the first hit, then take each still that many seconds after it.
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => window.__gear.firstHit != null)) break;
    await steady.frames(page, 5);
  }
  const shots = [];
  let t = 0;
  for (const s of at) {
    // The camera is set 40 frames before each still, so its zoom has settled.
    await steady.frames(page, Math.max(0, Math.round(((s - t) * 1000) / steady.FRAME_MS) - 40));
    t = s;
    await page.evaluate(() => window.__gear.camera());
    await steady.frames(page, 40);
    await h.shot(`${s}s`);
    shots.push({ at: s, ...(await page.evaluate(() => window.__gear.measure())) });
  }
  return { log: await page.evaluate(() => window.__gear.log), shots };
}

/** Runs in the page. */
async function install(arg) {
  // GEAR_PLATE=1: he wears the front plate and helmet a rifleman wears in the Outpost modes (wounds/armour.ts).
  const armour = arg.plate ? (await import('/src/enemies/wounds/armour.ts')).ARMOUR : null;
  const lab = window.__lab;
  const { ctx } = window.__op2;
  Object.assign(lab.settings, { ai: 'off', overlay: false });
  lab.changed();
  const P = ctx.player;
  const V = P.position.constructor;
  const input = ctx.input;
  const a = ctx.viewmodel.a;
  ctx.viewmodel.root.visible = false;
  P.modifiers.invulnerable = true;
  ctx.weapons.modifiers.bottomlessMag = true;
  ctx.enemies.reset();
  lab.spawner.clearBodies();
  P.teleport(new V(0, 0.1, 0), 0);
  P.yaw = 0;
  P.pitch = -0.16;
  lab.draw(arg.weapon);
  // No mods: the SMG's torch would wash his chest white in every still.
  for (const m of [...(ctx.weapons.fitted ?? [])]) ctx.weapons.fitMod(m, false);
  const SB = ctx.gore.surfaceBlood;
  const G = (window.__gear = { log: { bleeds: [], notes: [] }, firstHit: null, paths: new Map(), done: [] });
  const bleed = SB.bleedWound.bind(SB);
  SB.bleedWound = (char, o) => {
    if (G.firstHit == null) G.firstHit = ctx.time.elapsed;
    const r = bleed(char, o);
    const tr = SB.bodies.find(b => b.char === char);
    const em = tr?.emitters.find(e => e.active && Math.abs(e.bx - 0) < 99 && e.started === ctx.time.elapsed) ?? null;
    G.log.bleeds.push({ bone: o.bone, tier: o.tier, zone: o.zone, y: +o.point.y.toFixed(2), tri: em?.tri ?? -1, ok: r });
    return r;
  };
  // Every streak's path: the triangles it stepped over, in order (a pooled droplet starts a new path when its age resets).
  const step = SB.stepDroplet.bind(SB);
  SB.stepDroplet = (d, dt, pool) => {
    let p = G.paths.get(d);
    if (!p || d.age < p.age) {
      if (p && p.tris.length) G.done.push(p);
      p = { age: 0, tris: [d.tri], plate: 0 };
      G.paths.set(d, p);
    }
    const before = { ...SB.ends };
    step(d, dt, pool);
    if (!d.active) for (const k in SB.ends) if (SB.ends[k] !== before[k] && k !== 'lipDrips' && k !== 'caught') p.end = k;
    p.age = d.age;
    if (p.tris[p.tris.length - 1] !== d.tri) p.tris.push(d.tri);
    if (d.gearSteps) p.plate = Math.max(p.plate, d.gearSteps);
  };
  let man = null;
  const topUp = () => { if (man && !man.dead) man.health = man.maxHealth * 20; };
  const wait = n => () => --n <= 0;
  const run = fn => () => { fn(); return true; };
  const until = test => { let n = 0; return () => test() || ++n > 600; };
  const press = (b, on) => run(() => input.simulate(b, on));
  const idle = () => !a.swing;
  const standing = () => !man || (!man.downed && !(man.rising > 0) && !(man.stagger > 0));
  const front = () => {
    const f = [Math.sin(man.yaw), Math.cos(man.yaw)];
    P.teleport(new V(man.position.x + f[0] * arg.dist, man.position.y + 0.1, man.position.z + f[1] * arg.dist), 0);
    P.velocity.set(0, 0, 0);
    P.yaw = Math.atan2(f[0], f[1]);
    P.pitch = -0.3;
  };
  G.camera = () => { front(); ctx.camera.setZoom?.(arg.fov); };
  const steps = [
    wait(8),
    run(() => {
      man = lab.spawner.place('trooper', new V(0, 0, -2.2), 'off');
      for (const r of [...man.limbHp.keys()]) man.limbHp.set(r, man.limbHp.get(r) * 3);
      man.yaw = 0;
      // He takes every round as it comes, without flinching away (wound rules untouched).
      ctx.enemies.model.react = () => {};
      if (armour) ctx.enemies.fitPlates(man, armour.rifle);
      window.__man = man;
      G.log.plates = (man.plates ?? []).map(p => ({ regions: p.spec.regions, worn: !!p.worn, hp: +p.hp.toFixed(0) }));
    }),
    wait(30),
  ];
  if (arg.weapon === 'sword') {
    for (let i = 0; i < arg.swings; i++) {
      steps.push(until(standing), run(() => { P.teleport(new V(man.position.x, 0.1, man.position.z + 2.2), 0); P.velocity.set(0, 0, 0); P.yaw = 0; P.pitch = arg.pitch ?? -0.16; topUp(); }), wait(6));
      steps.push(press('fire', true), wait(3), press('fire', false), until(() => !!a.swing), until(idle), wait(10));
    }
  } else {
    steps.push(run(() => { P.teleport(new V(man.position.x, 0.1, man.position.z + 3), 0); P.yaw = 0; P.pitch = arg.pitch ?? -0.06; }), wait(60));
    for (let i = 0; i < arg.shots; i++) {
      steps.push(until(standing), run(() => { P.yaw = arg.yaw[i % arg.yaw.length]; topUp(); }), wait(4), press('fire', true), wait(2), press('fire', false), wait(20));
    }
  }
  steps.push(run(front));
  const tick = () => {
    while (steps.length && steps[0]()) steps.shift();
    if (steps.length) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Where the blood is now.
  G.measure = () => {
    const ch = man.char;
    const tr = SB.bodies.find(b => b.char === ch);
    if (!tr) return { none: true };
    const mesh = tr.mesh;
    const model = ch.a.model;
    const lod = (model.lods[1] ?? model.lods[0]).getIndex().array;
    const mat = model.attributes.aMat.array;
    const bind = ch.a.bindPositions;
    const KIND = ['skin', 'cloth', 'metal', 'rubber'];
    const kindOf = t => {
      const n = [0, 0, 0, 0];
      for (let k = 0; k < 3; k++) n[(mat[lod[t * 3 + k] * 4 + 3] | 0) % 4]++;
      return KIND[n.indexOf(Math.max(...n))];
    };
    // The baked vest's front face (soldiers.ts cuirass: metal, chest high, facing forward), on a body without a separate plate.
    // Its plate metal, and the sternum seam down its middle (a groove the bake leaves cloth-coloured); not the straps.
    const vest = t => (kindOf(t) === 'metal' || (kindOf(t) === 'cloth' && Math.abs(mesh.triCenter[t * 3]) < 0.035)) && mesh.triNormal[t * 3 + 2] > 0.3 && mesh.triCenter[t * 3 + 1] > 1.15 && mesh.triCenter[t * 3 + 1] < 1.49 && Math.abs(mesh.triCenter[t * 3]) < 0.17 && mesh.triCenter[t * 3 + 2] > 0.08;
    // A streak that set off on his chest or collar, in front (not from a cut arm).
    const chestStart = p => { const t = p.tris[0]; return mesh.triCenter[t * 3 + 1] > 1.2 && Math.abs(mesh.triCenter[t * 3]) < 0.2 && mesh.triCenter[t * 3 + 2] > 0.03; };
    // His front plate in bind space (the plate hangs on its bone; bind rotations are identity).
    const plate = (man.plates ?? []).find(p => !p.worn && p.spec.regions.includes('chest'));
    let behind = () => false;
    if (plate) {
      const m = plate.mesh;
      m.updateMatrix();
      const inv = m.matrix.clone().invert();
      const b = bind[plate.spec.bone];
      const [w, hh] = plate.spec.size;
      const v = new V();
      behind = t => {
        v.set(mesh.triCenter[t * 3] - b.x, mesh.triCenter[t * 3 + 1] - b.y, mesh.triCenter[t * 3 + 2] - b.z).applyMatrix4(inv);
        return Math.abs(v.x) < w / 2 && Math.abs(v.y) < hh / 2 && v.z < 0.06 && v.z > -0.25 && mesh.triNormal[t * 3 + 2] > 0.2;
      };
    }
    const paths = [...G.done, ...[...G.paths.values()].filter(p => !G.done.includes(p))];
    let underPlate = 0, onPlate = 0, belowPlate = 0;
    const kinds = {};
    for (const p of paths) {
      const under = p.tris.some(behind);
      if (under) underPlate++;
      if (p.plate) onPlate++;
      for (const t of new Set(p.tris)) kinds[kindOf(t)] = (kinds[kindOf(t)] ?? 0) + 1;
      if (under && !behind(p.tris[p.tris.length - 1])) belowPlate++;
    }
    // The soak in the body's map: covered triangles by kind, and how many lie behind the plate.
    const pool = SB.pool;
    const out = [0, 0];
    const soak = {};
    let soakBehind = 0;
    for (let t = 0; t < mesh.triCount; t++) {
      const u = (mesh.triUv[t * 6] + mesh.triUv[t * 6 + 2] + mesh.triUv[t * 6 + 4]) / 3;
      const vv = (mesh.triUv[t * 6 + 1] + mesh.triUv[t * 6 + 3] + mesh.triUv[t * 6 + 5]) / 3;
      pool.sampleUv(tr.layer, u, vv, out);
      if (out[0] > 0.05) {
        soak[kindOf(t)] = (soak[kindOf(t)] ?? 0) + 1;
        if (behind(t)) soakBehind++;
      }
    }
    // Hidden layers: a front-facing triangle with another surface standing over it (0.4 to 6 cm out in front, within 1.5 cm
    // across): what lies under the kit. Counted by kind for what is hidden and what hides it, and which streak steps were hidden.
    const C = mesh.triCenter, N = mesh.triNormal;
    const hidden = new Uint8Array(mesh.triCount);
    const hid = {}, hider = {};
    for (let t = 0; t < mesh.triCount; t++) {
      if (N[t * 3 + 2] < 0.3 || C[t * 3 + 1] < 0.9 || C[t * 3 + 1] > 1.6) continue;
      for (let s = 0; s < mesh.triCount; s++) {
        if (s === t) continue;
        const dz = C[s * 3 + 2] - C[t * 3 + 2];
        if (dz < 0.008 || dz > 0.06) continue;
        if (Math.abs(C[s * 3] - C[t * 3]) > 0.015 || Math.abs(C[s * 3 + 1] - C[t * 3 + 1]) > 0.015) continue;
        if (N[s * 3 + 2] < 0.2) continue;
        hidden[t] = 1;
        hid[kindOf(t)] = (hid[kindOf(t)] ?? 0) + 1;
        const pair = `${kindOf(t)}<${kindOf(s)}`;
        hider[pair] = (hider[pair] ?? 0) + 1;
        break;
      }
    }
    let stepsHidden = 0, stepsAll = 0, pathsHidden = 0;
    for (const p of paths) {
      let any = false;
      for (const t of p.tris) { stepsAll++; if (hidden[t]) { stepsHidden++; any = true; } }
      if (any) pathsHidden++;
    }
    const emHidden = tr.emitters.filter(e => e.active && hidden[e.tri]).length;
    const emAt = tr.emitters.filter(e => e.active).map(e => ({ wound: [e.bx, e.by, e.bz].map(x => +x.toFixed(3)), tri: [0, 1, 2].map(k => +C[e.tri * 3 + k].toFixed(3)), kind: kindOf(e.tri), hidden: !!hidden[e.tri] }));
    const walk = paths.slice(0, Number(window.__gearWalk ?? 40)).map(p => `[${p.end ?? 'live'}] ` + p.tris.map(t => `${kindOf(t)[0]}${vest(t) ? 'V' : ''}@${C[t * 3].toFixed(2)},${C[t * 3 + 1].toFixed(2)},${C[t * 3 + 2].toFixed(2)}`).join(' '));
    const ends = {};
    for (const p of paths) ends[p.end ?? 'live'] = (ends[p.end ?? 'live'] ?? 0) + 1;
    const chest = paths.filter(chestStart);
    const overVest = chest.filter(p => p.tris.some(vest)).length;
    const onPlateChest = chest.filter(p => p.plate > 0).length;
    const layers = { stepsHidden, stepsAll, pathsHidden, emHidden, emAt, walk };
    const gs = SB.gear?.slots?.find(x => plate && x.owner === plate.mesh);
    const pg = gs ? { texels: SB.gear.covered(gs), of: gs.data.length / 2 } : null;
    return {
      streaks: paths.length, chestStreaks: chest.length, overVest, onPlateChest, ends, underPlate, belowPlate, onPlate, kinds, soak, soakBehind,
      emitters: tr.emitters.filter(e => e.active).map(e => `t${e.tier} ${kindOf(e.tri)}${behind(e.tri) ? ' BEHIND' : ''} r${e.soakRadius.toFixed(3)}`),
      layers, plate: pg, plates: G.log.plates, alive: !man.dead,
    };
  };
}
