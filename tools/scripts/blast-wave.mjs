// A blast into a crowd on the Test Range, seen from a fixed camera: the trigger for a contact sheet of a blast whose wall of
// air travels (the thermobaric rocket, a fuel-air bomb), or of any other kind for comparison.
//
//   WAVE_KIND=thermoRocket node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/blast-wave.mjs \
//     --frames 30 --every 32 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/thermo.png
//
// WAVE_KIND  thermoRocket (default) | rocket | howitzer | ac105 | bomb | any ExplosionKind
//            `bomb` drops a real BLU-121/B thermobaric bomb (the plane's own projectile), `ac105` is the AC-130's 105 mm
//            look (the `howitzer` recipe at its scale on a build that has it, the old `hellfire` one otherwise: WAVE_OLD=1)
// WAVE_CAM   camera "x,y,z" (default 0,6,26)      WAVE_AT   blast "x,y,z" (default 0.4,0.3,-0.3)
// WAVE_CROWD bodies (default 10)                  WAVE_SPREAD metres they stand over (default 9)
// WAVE_ID    enemy id (default trooper)           WAVE_LOOK  metres above the crowd the camera aims (default 0)
// WAVE_ORIGIN=spawn  on any other map (/?map=badlands&autostart=1): everything is placed about where the player stood,
//            on the ground there, where the Test Range's floor is too small (a bomb) or the wrong stuff (a 105 on earth)
// WAVE_COUNT  blasts set off at once, in a ring (default 1): with WAVE_REPORT, what a pile of them costs a frame
// WAVE_REPORT=1 (under tools/shot.mjs, real time): waits WAVE_WAIT ms and returns who lived, how hard the ragdolls landed
// (`gore:impact`) and which sounds played.
const kind = process.env.WAVE_KIND ?? 'thermoRocket';
const cam = (process.env.WAVE_CAM ?? '0,6,26').split(',').map(Number);
const at = (process.env.WAVE_AT ?? '0.4,0.3,-0.3').split(',').map(Number);
const crowd = Number(process.env.WAVE_CROWD ?? 10);
const spread = Number(process.env.WAVE_SPREAD ?? 9);
const id = process.env.WAVE_ID ?? 'trooper';
const old = process.env.WAVE_OLD === '1';
const settle = Number(process.env.WAVE_SETTLE ?? 30);
const origin = process.env.WAVE_ORIGIN ?? 'range';
const lift = Number(process.env.WAVE_LOOK ?? 0);
const count = Number(process.env.WAVE_COUNT ?? 1);

export default async function blastWave(page, h0) {
  const h = h0;
  // The page loads in real time whatever clock it runs on, so both are given: a frozen clock's sleep alone is over at once.
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await new Promise(r => setTimeout(r, 150));
    await h.sleep(250);
  }
  await page.evaluate(({ cam, crowd, spread, id, origin, lift }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    lab.settings.progression = false;
    lab.flags.progression = false;
    lab.settings.overlay = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.render.viewScene.visible = false;
    const canvas = document.querySelector('canvas');
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.killAll('lab');
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    // On the Test Range everything is about the middle of the floor. On any other map (WAVE_ORIGIN=spawn) it is about the
    // place the player stood when the map came up, with every height taken from the ground there.
    const base = origin === 'spawn' ? ctx.player.position.clone() : new V(0, 0, 0);
    const down = new V(0, -1, 0);
    const ground = (x, z) => {
      const hit = ctx.physics.raycast(new V(x, base.y + 30, z), down, 80, 1);
      return hit ? hit.point.y : base.y;
    };
    if (origin === 'spawn') base.y = ground(base.x, base.z);
    ctx.player.park(new V(base.x + cam[0], base.y + cam[1], base.z + cam[2]));
    const w = (window.__wave = { V, base, ground, crowd: [], impacts: [], sounds: {}, peak: {}, t0: 0 });
    for (let i = 0; i < crowd; i++) {
      const a = i * 2.399963;
      const d = 1.5 + spread * Math.sqrt((i + 0.5) / crowd);
      const x = base.x + Math.cos(a) * d;
      const z = base.z + Math.sin(a) * d;
      w.crowd.push(lab.spawner.place(id, new V(x, ground(x, z), z), 'off'));
    }
    const look = new V(base.x, base.y + 1.2 + lift, base.z).sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-look.x, -look.z);
    ctx.player.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    ctx.events.on('gore:impact', e => {
      w.impacts.push({ t: +(ctx.time.elapsed - w.t0).toFixed(2), strength: +(e.strength ?? 0).toFixed(2), kind: e.kind ?? e.part ?? '' });
    });
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (sid, o) => {
      if (w.t0 > 0) w.sounds[sid] = (w.sounds[sid] ?? 0) + 1;
      return play(sid, o);
    };
    // The fastest any body went and the farthest any got from the blast, sampled every frame.
    w.blastAt = null;
    // Frame times in real milliseconds: the second before the blast and the second and a half after it (WAVE_REPORT).
    w.frames = { before: [], after: [] };
    let last = performance.now();
    const watch = () => {
      const now = performance.now();
      const ms = now - last;
      last = now;
      if (!w.blastAt) { w.frames.before.push(ms); if (w.frames.before.length > 60) w.frames.before.shift(); }
      else if (w.frames.after.length < 90) w.frames.after.push(ms);
      if (w.blastAt) {
        for (const b of ctx.gore.bodies ?? []) {
          const rag = b.rag;
          if (!rag?.active) continue;
          w.peak.speed = Math.max(w.peak.speed ?? 0, +rag.speed.toFixed(1));
          w.peak.far = Math.max(w.peak.far ?? 0, +Math.hypot(rag.center.x - w.blastAt.x, rag.center.z - w.blastAt.z).toFixed(1));
          w.peak.high = Math.max(w.peak.high ?? 0, +rag.center.y.toFixed(1));
        }
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    w.report = () => {
      const alive = w.crowd.filter(e => e && e.alive);
      const far = w.crowd.filter(Boolean).map(e => +Math.hypot(e.position.x - base.x, e.position.z - base.z).toFixed(1));
      return {
        alive: alive.length, dead: w.crowd.length - alive.length, downed: alive.filter(e => e.downed).length,
        slams: w.impacts.filter(i => i.strength >= 0.85).length, impacts: w.impacts.length,
        hardest: w.impacts.reduce((m, i) => Math.max(m, i.strength), 0),
        ragdollSounds: Object.fromEntries(Object.entries(w.sounds).filter(([k]) => k.startsWith('ragdoll_'))),
        blastSounds: Object.fromEntries(Object.entries(w.sounds).filter(([k]) => /explo|cannon|blast|stomp|thump/.test(k))),
        peakSpeed: w.peak, distances: far,
        frameMs: Object.fromEntries(Object.entries(w.frames).map(([k, list]) => {
          const sorted = [...list].sort((a, b) => a - b);
          const at = q => +(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0).toFixed(1);
          return [k, { avg: +(list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)).toFixed(1), p95: at(0.95), max: at(1) }];
        })),
      };
    };
  }, { cam, crowd, spread, id, origin, lift });
  await h.sleep(settle * 16);
  await page.evaluate(({ kind, at, old, count }) => {
    const { ctx } = window.__op2;
    const w = window.__wave;
    const V = w.V;
    w.t0 = ctx.time.elapsed;
    const p = new V(w.base.x + at[0], 0, w.base.z + at[2]);
    p.y = w.ground(p.x, p.z) + at[1];
    w.blastAt = p.clone();
    if (kind === 'bomb') {
      ctx.combat.spawnProjectile({
        origin: new V(p.x, p.y + 2.2, p.z), velocity: new V(0, -30, 0), kind: 'shell', team: 'player', damage: 2800, source: 'lancer_thermobaric',
        gravity: 28, lifetime: 14, trail: 'none', size: 1.65, armorPiercing: true, bomb: true, thermobaric: true,
        explosion: { radius: 48, damage: 2600, kind: 'thermobaric', selfDamage: 0, scale: 1.45, shake: 2.4 },
      });
      return;
    }
    if (kind === 'ac105') {
      // The AC-130's 105 as `Ac130.hit105` draws it, with the blast its table gives it.
      const R = 12;
      const fx = ctx.fx;
      const up = new V(0, 1, 0);
      if (old) {
        fx.explosion(p, { kind: 'hellfire', radius: R, scale: 0.55, normal: up });
        fx.ring(p, up, '#ffaa00', R * 2.4);
        fx.heatShimmer(p, R, 1.6);
        fx.smoke(p, 0x6c747e, R * 0.7, 9);
        ctx.render.lights.flash(p, '#ffa040', 70, 55, 0.5);
      } else {
        fx.explosion(p, { kind: 'howitzer', radius: R, scale: 1.5, normal: up });
        fx.ring(p, up, '#e6edf6', R * 2.4);
        fx.smoke(p, 0x6c747e, R * 0.7, 9);
        ctx.render.lights.flash(p, '#ffc890', 70, 55, 0.2);
      }
      ctx.combat.explode(p, { kind: 'finisher', source: 'ac130_105mm', radius: R, damage: 600, shake: 0.2, team: 'player', selfDamage: 0, playerPush: 0, worldObject: true });
      return;
    }
    // WAVE_COUNT of them at once, in a ring 6 m out: what several players' rockets landing together cost.
    const many = (fn) => { for (let i = 0; i < count; i++) { const a = (i / count) * 6.2832; fn(count === 1 ? p : new V(p.x + Math.cos(a) * 6, p.y, p.z + Math.sin(a) * 6)); } };
    const spec = {
      thermoRocket: { radius: 13, damage: 90 }, rocket: { radius: 8, damage: 100 }, howitzer: { radius: 13.5, damage: 680, scale: 1.65, shake: 0.85 },
      thermobaric: { radius: 48, damage: 2600, scale: 1.45 },
    }[kind] ?? { radius: 8, damage: 100 };
    many(q => ctx.combat.explode(q, { ...spec, kind, source: kind === 'howitzer' ? 'howitzer' : 'rocket', team: 'player' }));
  }, { kind, at, old, count });
  if (process.env.WAVE_REPORT !== '1') return { kind };
  // Under tools/shot.mjs (real time): let the bodies fly and land, then say what happened.
  await h.sleep(Number(process.env.WAVE_WAIT ?? 4000));
  return { kind, ...(await page.evaluate(() => window.__wave.report())) };
}
