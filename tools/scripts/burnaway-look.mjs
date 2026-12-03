// Gore overhaul 2, stage 3a ("burnt away"): a trigger for tools/sheet.mjs (frozen clock, seeded dice), close up, the
// game's own camera moved where the case wants it. Add `&burnaway=0` to the url for the same case as stage 3b drew it.
//
//   BA_CASE=napalm node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/burnaway-look.mjs \
//     --frames 12 --every 1000 --cols 6 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/napalm.png
//
// BA_CASE  napalm  a Trooper coated by napalm (a direct coating, as the Kiln's globs or a napalm strike give), burning, dying, burning on
//          fire    an ordinary fire (caught from a blast or the man beside him): the slow burn, with its seared phase
//          flame   the flamethrower's own bites, 30 a second, until he dies, then his corpse
//          face    a burnt-out Trooper standing, cold, close on his face (BA_FACE 0 the skull, 1 the mask melted into the face)
//          melt    the same Trooper burning away on his feet, close on his head: the helmet sags and drops off (gore's own code)
//          helmet  a helmeted man coated by napalm, the camera following his head: the helmet blackens, blisters, sags, runs in
//                  drips and sloughs off as his face burns through, then lies in a heap (BA_TYPE gunner, rocketeer, riot too;
//                  BA_FIRE plain for an ordinary fire; BA_RATE 6 for thermite's rate)
//          shoot   a Trooper burnt out by napalm, then shotgun rounds into his corpse, then a rocket at it
//          floor   a Trooper burnt out by napalm, then the camera looks down at the floor where he lies (BA_HIDE=1 hides him)
//          wp      a Trooper set alight with white phosphorus (as if he had walked out of a cloud): its specks eat their own holes
// BA_DIST  metres from the camera (default by case)       BA_SIDE  radians round the body from its front (default by case)
// BA_TYPE  archetype (default trooper)                    BA_LIGHT 1 keeps the weapon light on
// BA_FLAMES 0 draws no flames (only to see shapes)
// BA_SMOKE 0 turns white phosphorus's smoke off (only to see its holes; the game always smokes)
const CASE = process.env.BA_CASE ?? 'napalm';
const TYPE = process.env.BA_TYPE ?? 'trooper';
const FACE = Number(process.env.BA_FACE ?? 0);
const HIDE = process.env.BA_HIDE === '1';
const LIGHT = process.env.BA_LIGHT === '1';
const DEF = {
  napalm: { dist: 2.6, side: 1.1, fov: 48, aim: 'spine' },
  fire: { dist: 2.6, side: 1.1, fov: 48, aim: 'spine' },
  flame: { dist: 2.6, side: 1.1, fov: 48, aim: 'spine' },
  face: { dist: 0.62, side: 0.35, fov: 40, aim: 'head' },
  melt: { dist: 0.95, side: 0.6, fov: 40, aim: 'head' },
  helmet: { dist: 1.05, side: 0.55, fov: 40, aim: 'head' },
  shoot: { dist: 2.0, side: 1.1, fov: 45, aim: 'hips' },
  floor: { dist: 2.2, side: 1.1, fov: 50, aim: 'hips' },
  wp: { dist: 1.5, side: 0.5, fov: 45, aim: 'spine' },
}[CASE] ?? { dist: 2.6, side: 1.1, fov: 48, aim: 'spine' };
const DIST = Number(process.env.BA_DIST ?? DEF.dist);
const SIDE = Number(process.env.BA_SIDE ?? DEF.side);

export default async function look(page, h) {
  await page.waitForFunction(() => window.__op2?.ctx && window.__lab, null, { timeout: 300000 });
  await h.sleep(600);
  const away = await page.evaluate(async () => (await import('/src/gore/burnBody.ts')));
  void away;
  // BA_FLAMES=0: no flames drawn (only to see the shapes under them; the game always has them).
  if (process.env.BA_FLAMES === '0') await page.evaluate(async () => { (await import('/src/gore/fire.ts')).FireTuning.rate = 0; });
  if (process.env.BA_SMOKE === '0') await page.evaluate(async () => { (await import('/src/gore/phosphorus.ts')).PhosTuning.smoke = 0; });
  const out = await page.evaluate(async ([CASE, TYPE, FACE, HIDE, LIGHT, DIST, SIDE, DEF, process_fire, process_rate]) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const r = ctx.render;
    r.dynamicResolution.enabled = false;
    lab.settings.overlay = false;
    r.viewScene.visible = false;
    const css = document.createElement('style');
    css.textContent = '.lab-hint, .hud, #hud, .crosshair, [class^="lab"], [class*=" lab"] { display: none !important; }';
    document.head.appendChild(css);
    if (!LIGHT) {
      const lights = [...(ctx.weapons.fitted ?? [])].filter(m => /Light$/.test(m));
      for (const m of lights) ctx.weapons.fitted.delete(m);
      if (lights.length) ctx.weapons.fittedVersion++;
    }
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    const start = p.position.clone();
    p.teleport(start, p.yaw + 2.2);
    p.pitch = 0;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const at = p.position.clone().addScaledVector(f, 2.6);
    at.y = 0;
    const e = lab.spawner.place(TYPE, at, 'off');
    if (!e) return { error: 'no body' };
    const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4 };
    const cam = ctx.camera;
    const setZoom = cam.setZoom.bind(cam);
    cam.setZoom = () => {};
    let eyeOwn = p.eyeHeight, eyeHeld = null;
    Object.defineProperty(p, 'eyeHeight', { get: () => eyeHeld ?? eyeOwn, set: v => { eyeOwn = v; } });
    const front = f.clone().negate();
    // The camera: `dist` from a bone (or a point), `side` radians round from the way the body first faced, `above` over it.
    const lookAt = (c, dist, side, fov, above) => {
      setZoom(fov);
      const cs = Math.cos(side), sn = Math.sin(side);
      const pos = start.clone();
      pos.x = c.x + (front.x * cs - front.z * sn) * dist;
      pos.z = c.z + (front.z * cs + front.x * sn) * dist;
      pos.y = start.y;
      const dx = c.x - pos.x, dz = c.z - pos.z;
      p.teleport(pos, Math.atan2(-dx, -dz));
      eyeHeld = Math.max(0.12, c.y + above - pos.y);
      p.pitch = Math.atan2(c.y - (pos.y + eyeHeld), Math.hypot(dx, dz));
    };
    const bonePos = name => e.char.bones[B[name]].getWorldPosition(new V());
    const look = (name, dist = DIST, side = SIDE, fov = DEF.fov, above) => {
      const c = bonePos(name);
      if (name === 'head') c.y += 0.08;
      lookAt(c, dist, side, fov, above ?? (name === 'head' ? 0.05 : 0.5));
    };
    window.__ba = { e, look, lookAt, bonePos, V, state: {} };
    const chest = () => e.char.bones[B.chest].getWorldPosition(new V()).addScaledVector(front, 0.15);
    const bite = () => ctx.enemies.applyDamage(e, { amount: 9, type: 'fire', point: chest(), dir: f.clone(), force: 1, source: 'kiln', bone: B.chest, region: 'chest' });
    window.__ba.bite = bite;
    if (CASE === 'helmet') {
      e.mode = 'hold';
      if (process_fire !== 'plain') bite();
      ctx.enemies.afflict(e, 'burn', 8, process_fire === 'plain' ? undefined : 'direct');
      if (process_rate > 1) e.burnRate = process_rate;
    }
    if (CASE === 'napalm' || CASE === 'shoot' || CASE === 'floor') {
      bite();
      ctx.enemies.afflict(e, 'burn', 8, 'direct');
    }
    if (CASE === 'fire') ctx.enemies.afflict(e, 'burn', 8);
    if (CASE === 'wp') {
      e.mode = 'hold';
      ctx.enemies.afflict(e, 'burn', 6, 'sticky');
      e.burnKind = 'wp';
    }
    if (CASE === 'face' || CASE === 'melt') {
      e.health = e.maxHealth = 1e6;
      const c = e.char;
      c.setBurnOrigin(B.chest, chest());
      c.setBurntFace?.(FACE);
      if (CASE === 'face') {
        // Burnt out, as a body burnt through by napalm ends (burnBody.ts: corpseMost), cold; its helmet gone.
        for (const [b, x, y] of [[B.head, 0, 0.1], [11, 0, -0.1], [6, 0, 0]]) c.setBurnOrigin(b, e.char.bones[b].localToWorld(new V(x, y, 0.08)));
        c.setBurn(1);
        c.setBurnThrough(0.75);
        c.setBurnOpen(0.94);
        c.setEmber(0.15);
        c.meltHeadgear?.(1);
        const shed = [];
        c.shedHeadgear?.(shed);
        for (const o of shed) o.visible = false;
      }
    }
    look(DEF.aim);
    return { type: e.def.id, burnaway: new URLSearchParams(location.search).get('burnaway') !== '0' };
  }, [CASE, TYPE, FACE, HIDE, LIGHT, DIST, SIDE, DEF, process.env.BA_FIRE ?? 'napalm', Number(process.env.BA_RATE ?? 1)]);

  await page.evaluate(async ([CASE, HIDE, DIST, SIDE, DEF]) => {
    const { ctx } = window.__op2;
    const { e, look, lookAt, bonePos, V, state, bite } = window.__ba;
    const { BurnAway } = await import('/src/gore/burnBody.ts');
    const start = ctx.time.elapsed;
    let last = start;
    const a = new BurnAway();
    a.reset(start, 0);
    a.toCorpse(1);
    const tick = () => {
      requestAnimationFrame(tick);
      const now = ctx.time.elapsed;
      const t = now - start;
      if (CASE === 'flame' && e.alive) {
        while (last + 1 / 30 <= now && e.alive) {
          last += 1 / 30;
          bite();
          ctx.enemies.afflict(e, 'burn', 4, 'direct');
        }
      }
      if (CASE === 'melt') {
        // His skin burns away on his feet, as a corpse's does (burnBody.ts), and gore's own code melts and drops his helmet.
        const c = e.char;
        c.setBurn(Math.min(1, t * 0.35));
        c.setBurnThrough(Math.min(0.75, t * 0.12));
        c.setEmber(Math.max(0.2, 1 - t * 0.08));
        ctx.gore.fire.awayField.step(a, c, false, 1, 0, t / 8, true, Math.max(0, now - last), 1, e.uid);
        last = now;
      }
      if (!e.alive && state.deadAt === undefined) state.deadAt = t;
      // The camera stays on his head (and, once it has come off, on the heap it made), the far side of the flames.
      if (CASE === 'helmet') {
        const lying = ctx.gore.fire.awayField.pieces?.find(p => p.state === 'lying' || p.state === 'falling');
        const c = lying && state.deadAt !== undefined && t > state.deadAt + 2.5 ? lying.loose.getWorldPosition(new V()) : bonePos('head');
        if (!(lying && state.deadAt !== undefined && t > state.deadAt + 2.5)) c.y += 0.08;
        const from = state.cam ?? c.clone();
        state.cam = from.lerp(c, 0.15);
        lookAt(state.cam, DIST, SIDE, DEF.fov, 0.12);
      }
      if (CASE === 'shoot' && t > 10 && !state.shots) state.shots = 0;
      if (CASE === 'shoot' && state.shots !== undefined && state.shots < 4 && t > 10 + state.shots * 0.7) {
        state.shots++;
        const eye = ctx.player.eye.clone();
        const target = bonePos(state.shots % 2 ? 'chest' : 'hips');
        for (let k = 0; k < 9; k++) {
          const dir = target.clone().sub(eye).normalize();
          dir.x += (Math.random() - 0.5) * 0.05; dir.y += (Math.random() - 0.5) * 0.05; dir.z += (Math.random() - 0.5) * 0.05;
          ctx.combat.fireRay(eye, dir.normalize(), { damage: 14, source: 'shotgun', team: 'player', type: 'pellet', force: 6 });
        }
      }
      if (CASE === 'shoot' && t > 13.6 && !state.rocket) {
        state.rocket = true;
        const c = bonePos('chest');
        ctx.combat.explode(c.clone().setY(c.y + 0.1), { radius: 3, damage: 400, kind: 'rocket', source: 'rocket', team: 'player' });
      }
      if ((CASE === 'napalm' || CASE === 'shoot' || CASE === 'fire' || CASE === 'flame' || CASE === 'wp') && state.deadAt !== undefined && !state.followed && t > state.deadAt + 1.2) {
        state.followed = true;
        look('hips', DIST, SIDE, DEF.fov, 0.9);
      }
      if (CASE === 'floor' && t > 11 && !state.down) {
        state.down = true;
        const c = bonePos('hips');
        c.y = 0;
        if (HIDE) e.char.root.visible = false;
        lookAt(c, 1.6, SIDE, 55, 2.2);
      }
    };
    requestAnimationFrame(tick);
  }, [CASE, HIDE, DIST, SIDE, DEF]);
  console.error('[burnaway-look]', JSON.stringify(out));
  return out;
}
