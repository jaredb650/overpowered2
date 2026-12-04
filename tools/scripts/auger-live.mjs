// The AUGER's range scenes (docs/proposals/auger.md section 7). On the Test Range (`/?map=range&dev=1`), Troopers placed with AI
// off, the gun given and fitted through `ctx.weapons`, and every hit, sever, daze, knockdown and fragment ray counted from the
// page. AUGER_SCENE picks the scene (default `file`); each is the mean of AUGER_REPS shots (default 5) and prints one JSON line
// starting `AUGER`. AUGER_MODS fits mods first (comma list). AUGER_VIEW=behind moves a free camera behind the wall in the
// `wall` scene, for the video.
//
//   AUGER_SCENE=file node tools/shot.mjs --port 5340 --url "/?map=range&dev=1" --script tools/scripts/auger-live.mjs \
//     --out tools/out/auger/file.png --timeout 400
//
// Scenes: file, crack, spall, wall, limb, armour, throw, shove, rate, boss, crowd, and the mods' own: tungsten, scab, bipod,
// crank, scope. The page is fresh for each run, so a scene's own walls (invisible test boxes) never meet another's.
const SCENE = process.env.AUGER_SCENE ?? 'file';
const REPS = Number(process.env.AUGER_REPS ?? 5);
const MODS = (process.env.AUGER_MODS ?? '').split(',').filter(Boolean);
const VIEW = process.env.AUGER_VIEW ?? '';
// What-ifs with no rebuild: AUGER_PATCH='{"force":120}' patches the row, AUGER_RULES='{"throwPerForce":0.1}' the rules (auger.ts AUGER).
const PATCH = process.env.AUGER_PATCH ? JSON.parse(process.env.AUGER_PATCH) : null;
const RULES = process.env.AUGER_RULES ? JSON.parse(process.env.AUGER_RULES) : null;
// The lane: down +X along z = LANE_Z, from x = LANE_X (the range room's floor, clear for 63 m; x 37 is outside the room and
// a body thrown there falls through the world). A spot `d` m down it and `side` m to its right is (LANE_X + d, LANE_Z + side).
const LANE_X = -30;
const LANE_Z = 15;

export default async function augerLive(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(async ({ PATCH, RULES }) => {
    if (PATCH) Object.assign((await import('/src/weapons/data.ts')).WEAPONS.auger, PATCH);
    if (RULES) Object.assign((await import('/src/weapons/auger.ts')).AUGER, RULES);
  }, { PATCH, RULES });
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    const A = window.__A = {
      hits: new Map(), severs: [], dazes: new Map(), downs: new Set(), frags: 0, fragRays: [], fired: [], vehicle: [], pulls: [], frames: [],
      clear() {
        A.hits.clear(); A.severs.length = 0; A.dazes.clear(); A.downs.clear(); A.frags = 0; A.fragRays.length = 0; A.fired.length = 0;
        A.vehicle.length = 0; A.pulls.length = 0; A.frames.length = 0;
      },
      of(e) {
        let r = A.hits.get(e);
        if (!r) A.hits.set(e, r = { bullet: [], pellet: [], dealt: 0, armour: [] });
        return r;
      },
    };
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      const r = A.of(enemy);
      (damage.type === 'pellet' ? r.pellet : r.bullet).push(+damage.amount.toFixed(1));
      r.dealt += result.dealt;
      if (result.armour) r.armour.push(result.armour);
    });
    ctx.events.on('enemy:severed', e => A.severs.push({ enemy: e.enemy, region: e.region }));
    ctx.events.on('weapon:fired', e => { if (e.weapon === window.__gun) A.fired.push(ctx.time.elapsed); });
    const afflict = ctx.enemies.afflict.bind(ctx.enemies);
    ctx.enemies.afflict = (e, kind, s) => { if (kind === 'daze') A.dazes.set(e, Math.max(A.dazes.get(e) ?? 0, s)); return afflict(e, kind, s); };
    const knock = ctx.enemies.knockdown.bind(ctx.enemies);
    ctx.enemies.knockdown = (e, dir, speed) => { const ok = knock(e, dir, speed); if (ok) A.downs.add(e); return ok; };
    const combat = ctx.weapons.combat;
    const ray = combat.fireRay;
    combat.fireRay = function (o, d, spec) {
      if (spec.type === 'pellet' && spec.source === 'auger') { A.frags++; A.fragRays.push(spec.damage); }
      return ray.call(this, o, d, spec);
    };
    const w = ctx.weapons;
    const shoot = w.shootGun;
    w.shootGun = function (...a) {
      const v0 = P.velocity.clone();
      const t = performance.now();
      const r = shoot.apply(this, a);
      A.pulls.push(performance.now() - t);
      A.lastShove = P.velocity.clone().sub(v0);
      A.lastMove = `${P.grounded ? 'g' : 'a'}${P.dashing ? 'D' : ''}${P.sliding ? 'S' : ''}`;
      return r;
    };
    const vehicles = ctx.enemies.vehicles;
    if (vehicles) {
      const shot = vehicles.shot.bind(vehicles);
      vehicles.shot = (collider, point, amount, source, quiet) => {
        const hit = shot(collider, point, amount, source, quiet);
        if (hit) A.vehicle.push({ amount: +amount.toFixed(1), source });
        return hit;
      };
    }
    let last = performance.now();
    const tick = () => { const n = performance.now(); A.frames.push(n - last); last = n; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });

  /** Fresh range: no enemies, no bodies, the gun in hand with `mods` fitted, a full magazine. */
  const setup = (gun = 'auger', mods = MODS) => page.evaluate(({ gun, mods }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    window.__gun = gun;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const w = ctx.weapons;
    w.give(gun);
    w.switchTo(gun);
    for (const id of [...w.fitted]) if (id.startsWith(gun)) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    window.__men = [];
    window.__A.clear();
  }, { gun, mods });

  /** Places `id` at (x, z), AI off; returns its index in `__men`. */
  const place = (id, x, z) => page.evaluate(({ id, x, z }) => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const e = window.__lab.spawner.place(id, new V(x, 0, z), 'off');
    window.__men.push(e);
    return window.__men.length - 1;
  }, { id, x, z });

  /** Places `id` `d` m down the lane, `side` m to its right. */
  const placeAt = (id, d, side = 0) => place(id, LANE_X + d, LANE_Z + side);
  /** Stands the player at the head of the lane looking at the point `d` m down it, `side` to its right, `y` up. */
  const aimAt = (d, y, side = 0) => aim(LANE_X, LANE_Z, LANE_X + d, y, LANE_Z + side);

  /** Stands the player at (x, z) looking at the point (tx, ty, tz). */
  const aim = (x, z, tx, ty, tz) => page.evaluate(({ x, z, tx, ty, tz }) => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    window.__aim = () => {
      P.teleport(new V(x, 0.1, z), 0);
      P.velocity.set(0, 0, 0);
      const dx = tx - P.eye.x, dy = ty - P.eye.y, dz = tz - P.eye.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    };
    window.__aim();
  }, { x, z, tx, ty, tz });

  /** Aims at bone `bone` (HumanoidBone index; the middle of it and its child when `child` is given) of man `i`. */
  const aimBone = (x, z, i, bone, child) => page.evaluate(({ x, z, i, bone, child }) => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    const e = window.__men[i];
    const a = e.char.bones[bone].getWorldPosition(new V());
    if (child !== undefined) a.lerp(e.char.bones[child].getWorldPosition(new V()), 0.5);
    window.__aim = () => {
      P.teleport(new V(x, 0.1, z), 0);
      P.velocity.set(0, 0, 0);
      const dx = a.x - P.eye.x, dy = a.y - P.eye.y, dz = a.z - P.eye.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    };
    window.__aim();
  }, { x, z, i, bone, child });

  const fire = async (settle = 900) => {
    await page.evaluate(() => { window.__aim(); window.__op2.ctx.input.simulate('fire', true); });
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(settle);
  };

  /** Each man: alive, the round's hits (amounts), fragments (amounts), dazed seconds, knocked down, severed regions. */
  const men = () => page.evaluate(() => window.__men.map((e, i) => {
    const A = window.__A;
    const r = A.hits.get(e) ?? { bullet: [], pellet: [], dealt: 0, armour: [] };
    return {
      i, alive: e.alive, bullet: r.bullet, pellet: r.pellet, dealt: +r.dealt.toFixed(1), armour: r.armour,
      dazed: A.dazes.get(e) ?? 0, down: A.downs.has(e), severed: A.severs.filter(s => s.enemy === e).map(s => s.region),
    };
  }));
  const frags = () => page.evaluate(() => window.__A.frags);
  const mean = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : 0;
  const out = (o) => { console.log('AUGER ' + JSON.stringify({ scene: SCENE, mods: MODS, ...o })); return o; };
  /** Adds an invisible concrete box across the lane, 6 m wide: its near face `d` m down it, `thick` m deep. */
  const box = (d, thick) => page.evaluate(({ x, z, thick }) => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    ctx.physics.addStaticBox(new V(x + thick / 2, 2, z), new V(thick / 2, 2, 3), null, 'concrete');
    ctx.physics.flushQueries?.();
  }, { x: LANE_X + d, z: LANE_Z, thick });

  const scenes = {
    // 5 Troopers 0.9 m apart from 10 m, shot at the first one's chest.
    async file() {
      const n = MODS.includes('augerTungsten') ? 9 : 5;
      const runs = [];
      for (let r = 0; r < REPS; r++) {
        await setup();
        for (let k = 0; k < n; k++) await placeAt('trooper', 10 + k * 0.9);
        await aimAt(10, 1.25);
        await h.sleep(900);
        await fire();
        if (r === 0) await h.shot('file');
        runs.push({ men: await men(), frags: await frags() });
      }
      const struck = runs.map(x => x.men.filter(m => m.bullet.length > 0).length);
      const dead = runs.map(x => x.men.filter(m => !m.alive).map(m => m.i).join(''));
      const dmg = [0, 1, 2].map(k => mean(runs.map(x => x.men[k].bullet[0] ?? 0)));
      const backFrags = runs.map(x => x.men.slice(3).map(m => `${m.bullet.length}b/${m.pellet.length}f`).join(' '));
      return out({ struck: mean(struck), struckEach: struck.join(' '), dead, dmg, backFrags, frags: runs.map(x => x.frags).join(' ') });
    },
    // A file of 3 with bystanders 0.8 and 1.6 m beside it, either side.
    async crack() {
      const runs = [];
      for (let r = 0; r < REPS; r++) {
        await setup();
        for (let k = 0; k < 3; k++) await placeAt('trooper', 10 + k * 0.9);
        for (const dx of [0.8, -0.8, 1.6, -1.6]) await placeAt('trooper', 10.9, dx);
        await aimAt(10, 1.25);
        await h.sleep(900);
        await fire();
        runs.push(await men());
      }
      const at = (k) => runs.map(m => m[k]);
      return out({
        each08: [...at(3), ...at(4)].map(m => `${m.dazed}${m.alive ? '' : 'x'}`).join(' '),
        dazed08: mean([...at(3), ...at(4)].map(m => m.dazed)), dazed16: mean([...at(5), ...at(6)].map(m => m.dazed)),
        hurt08: mean([...at(3), ...at(4)].map(m => m.bullet.length + m.pellet.length)),
        knockdowns: runs.reduce((a, m) => a + m.filter(x => x.down).length, 0),
      });
    },
    // One man at 10 m, four in a fan 2 m behind him, one 6 m behind.
    async spall() {
      const runs = [];
      for (let r = 0; r < REPS; r++) {
        await setup();
        await placeAt('trooper', 10);
        for (const a of [-0.4, -0.2, 0.2, 0.4]) await placeAt('trooper', 10 + 2 * Math.cos(a), 2 * Math.sin(a));
        await placeAt('trooper', 16, 0.8);
        await aimAt(10, 1.25);
        await h.sleep(900);
        await fire();
        if (r === 0) await h.shot('spall');
        runs.push({ men: await men(), frags: await frags(), dmg: await page.evaluate(() => window.__A.fragRays.slice()) });
      }
      const onFan = runs.map(x => x.men.slice(1, 5).reduce((a, m) => a + m.pellet.length, 0));
      const each = runs.flatMap(x => x.men.slice(1, 5).flatMap(m => m.pellet));
      const fanRound = runs.map(x => x.men.slice(1, 5).reduce((a, m) => a + m.bullet.length, 0));
      return out({
        frags: mean(runs.map(x => x.frags)), onFan: mean(onFan), onFanEach: onFan.join(' '),
        fragDamage: each.length ? [Math.min(...each), Math.max(...each)] : [], fanStruckByRound: fanRound.join(' '),
        far6: runs.map(x => x.men[5].bullet.length + x.men[5].pellet.length).join(' '),
        fanDead: mean(runs.map(x => x.men.slice(1, 5).filter(m => !m.alive).length)),
      });
    },
    // The piercing gallery (lab/range.ts GALLERY): a 1 m concrete wall with three men 1.5 m behind it, 1 m apart; the Sabot in the
    // same scene; then a 1.6 m wall.
    async wall() {
      const one = async (gun, stand, face, thick) => {
        await setup(gun, gun === 'auger' ? MODS : []);
        const behind = face + thick + 1.5;
        for (const z of [21, 22, 23]) await place('trooper', behind, z);
        await aim(stand, 22, behind, 1.25, 22);
        if (VIEW === 'behind') {
          await page.evaluate(({ behind }) => {
            const { ctx } = window.__op2;
            window.__freeCam = { x: behind + 4.5, y: 2.2, z: 26.5 };
            const cam = ctx.render.camera;
            ctx.events.on?.('frame:end', () => {});
            window.__op2.game.__camHook ??= (() => {
              const f = () => { if (window.__freeCam) { cam.position.set(window.__freeCam.x, window.__freeCam.y, window.__freeCam.z); cam.lookAt(behind - 1.2, 1.2, 22); } requestAnimationFrame(f); };
              requestAnimationFrame(f);
              return true;
            })();
          }, { behind });
        }
        await h.sleep(900);
        await fire(1100);
        return { men: await men(), frags: await frags() };
      };
      const runs = [], sabot = [], thick = [];
      for (let r = 0; r < REPS; r++) {
        runs.push(await one('auger', 11, 14, 1));
        if (r === 0) await h.shot('wall');
      }
      for (let r = 0; r < REPS; r++) sabot.push(await one('sabot', 11, 14, 1));
      for (let r = 0; r < REPS; r++) thick.push(await one('auger', 15.3, 18.5, 1.6));
      const hurt = x => x.men.filter(m => m.bullet.length + m.pellet.length > 0).length;
      return out({
        passed: runs.map(x => x.men[1].bullet.length).join(' '), hurtBy: runs.map(hurt).join(' '), meanHurt: mean(runs.map(hurt)),
        fragsHit: runs.map(x => x.men.reduce((a, m) => a + m.pellet.length, 0)).join(' '), fragsFired: runs.map(x => x.frags).join(' '),
        sabotHurt: sabot.map(x => x.men.map(m => m.bullet.length + m.pellet.length).join('')).join(' '),
        thickHurt: thick.map(hurt).join(' '), thickFrags: thick.map(x => x.frags).join(' '),
      });
    },
    // One Trooper at 10 m, shot in the forearm, the thigh, the head.
    async limb() {
      const parts = { forearm: [6, 7], thigh: [11, 12], head: [4, undefined] };
      const res = {};
      for (const [name, [bone, child]] of Object.entries(parts)) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup();
          await placeAt('trooper', 10);
          await h.sleep(700);
          await aimBone(LANE_X, LANE_Z, 0, bone, child);
          await fire(1200);
          if (r === 0) await h.shot(`limb-${name}`);
          runs.push((await men())[0]);
        }
        res[name] = { severed: runs.map(m => m.severed.join('+') || '-').join(' '), dead: runs.filter(m => !m.alive).length };
      }
      return out(res);
    },
    // A Brute (chest and back plates) shot on the chest plate, and a Riot (carried shield) shot through the shield.
    async armour() {
      const res = {};
      for (const id of ['brute', 'riot']) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup();
          await placeAt(id, 12);
          await h.sleep(800);
          await aimAt(12, id === 'brute' ? 1.5 : 1.25);
          await fire(1000);
          runs.push((await men())[0]);
        }
        res[id] = { dead: runs.filter(m => !m.alive).length, amount: runs.map(m => m.bullet[0] ?? 0).join(' '), armour: runs.map(m => m.armour.join('+') || '-').join(' ') };
      }
      return out(res);
    },
    // One Trooper killed at 10 m and at 40 m: peak speed and distance of the throw (the lab overlay's `lastThrow`).
    async throw() {
      const res = {};
      for (const D of [10, 40]) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup();
          await placeAt('trooper', D);
          await aimAt(D, 1.2);
          await h.sleep(900);
          await fire(2400);
          runs.push(await page.evaluate(() => {
            const t = window.__lab.overlay.lastThrow;
            return { dead: !window.__men[0].alive, metres: +(t?.distance ?? 0).toFixed(1), peak: +(t?.peakSpeed ?? 0).toFixed(1), gibbed: !!t?.gibbed };
          }));
        }
        res[`d${D}`] = { dead: runs.filter(x => x.dead).length, peak: mean(runs.map(x => x.peak)), metres: mean(runs.map(x => x.metres)), each: runs.map(x => `${x.metres}m@${x.peak}`).join(' ') };
      }
      return out(res);
    },
    // The shooter standing, running, in the air and in a dash: the shove (velocity change at the shot) and, standing, how far it moved.
    async shove() {
      const res = {};
      for (const how of ['stand', 'run', 'air', 'dash']) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup();
          await aimAt(30, 1.4);
          await h.sleep(500);
          const z0 = await page.evaluate(async (how) => {
            const { ctx } = window.__op2;
            const P = ctx.player;
            if (how === 'run') ctx.input.simulate('forward', true);
            if (how === 'air') { P.teleport(P.position.clone().setY(4), 0); P.velocity.set(0, 0, 0); }
            return P.position.x;
          }, how);
          if (how === 'run') await h.sleep(600);
          if (how === 'air') await h.sleep(80);
          if (how === 'dash') {
            await page.evaluate(() => window.__op2.ctx.input.simulate('dash', true));
            await h.sleep(40);
          }
          await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
          await h.sleep(40);
          await page.evaluate(() => { const i = window.__op2.ctx.input; i.simulate('fire', false); i.simulate('dash', false); });
          await h.sleep(how === 'stand' ? 1000 : 200);
          runs.push(await page.evaluate(({ z0 }) => {
            const { ctx } = window.__op2;
            ctx.input.simulate('forward', false);
            const s = window.__A.lastShove ?? { x: 0, y: 0, z: 0 };
            const f = ctx.player.forward;
            const level = Math.hypot(f.x, f.z) || 1;
            // Back along the aim: level on the ground; the whole aim in the air.
            const back = -(s.x * f.x + s.z * f.z) / level;
            const backAim = -(s.x * f.x + s.y * f.y + s.z * f.z);
            // How far back down the lane (-X) it moved.
            return { back: +back.toFixed(2), backAim: +backAim.toFixed(2), moved: +(z0 - ctx.player.position.x).toFixed(2), move: window.__A.lastMove };
          }, { z0 }));
        }
        res[how] = { back: mean(runs.map(x => x.back)), each: runs.map(x => `${x.back}${x.move}`).join(' '), backAim: mean(runs.map(x => x.backAim)), moved: mean(runs.map(x => x.moved)) };
      }
      return out(res);
    },
    // The trigger pumped every frame: 10 rounds from first to last; a reload from empty and one with a round left.
    async rate() {
      await setup();
      await aimAt(40, 1.4);
      await h.sleep(500);
      const pump = await page.evaluate(() => new Promise(done => {
        const { ctx } = window.__op2;
        const A = window.__A;
        let on = false, frames = 0;
        const f = () => {
          on = !on;
          ctx.input.simulate('fire', on);
          if (++frames < 60 * 9 && A.fired.length < 10) requestAnimationFrame(f);
          else { ctx.input.simulate('fire', false); done(A.fired.slice()); }
        };
        requestAnimationFrame(f);
      }));
      const reloadTime = (left) => page.evaluate((left) => new Promise(done => {
        const { ctx } = window.__op2;
        const w = ctx.weapons;
        const s = w.ammo('auger');
        s.mag = left;
        ctx.input.simulate('reload', true);
        let t0 = -1, frames = 0, sum = 0, last = ctx.time.elapsed;
        const f = () => {
          ctx.input.simulate('reload', false);
          const now = ctx.time.elapsed;
          frames++; sum += now - last; last = now;
          // From the frame the reload is first seen to the first frame it is over: within one frame of its length.
          if (w.reloading && t0 < 0) t0 = now;
          if (t0 >= 0 && !w.reloading) return done({ seconds: +(now - t0).toFixed(3), frameMs: +((sum / frames) * 1000).toFixed(1) });
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }), left);
      const fromEmpty = await reloadTime(0);
      await h.sleep(400);
      const withOne = await reloadTime(1);
      const intervals = pump.slice(1).map((t, i) => t - pump[i]);
      const frameMs = await page.evaluate(() => { const f = window.__A.frames.slice(-120); return +(f.reduce((a, b) => a + b, 0) / f.length).toFixed(1); });
      return out({ shots: pump.length, tenIn: +(pump[pump.length - 1] - pump[0]).toFixed(3), interval: mean(intervals), frameMs, fromEmpty, withOne });
    },
    // A Juggernaut (AI off) shot until dead with the AUGER and with the Sabot; a parked humvee hit once.
    async boss() {
      const res = {};
      for (const gun of ['auger', 'sabot']) {
        await setup(gun, gun === 'auger' ? MODS : []);
        await placeAt('juggernaut', 18);
        await aimAt(18, 1.6);
        await h.sleep(1200);
        let shots = 0;
        for (; shots < 20; shots++) {
          await page.evaluate(() => window.__op2.ctx.weapons.refillMagazines());
          await fire(gun === 'auger' ? 720 : 480);
          if (!(await page.evaluate(() => window.__men[0].alive))) { shots++; break; }
        }
        const m = (await men())[0];
        const hp = await page.evaluate(() => window.__men[0].maxHealth);
        // A boss with its AI off does not fall down dead on the range: count the rounds whose damage reaches his health.
        let sum = 0, need = 0;
        for (const x of m.bullet) { if (sum >= hp) break; sum += x; need++; }
        const interval = gun === 'auger' ? 0.7 : 0.45;
        res[gun] = {
          roundsToKill: need, secondsToKill: +((need - 1) * interval).toFixed(2), fired: shots, amounts: [...new Set(m.bullet)].join(' '), hits: m.bullet.length, dealt: m.dealt,
          hp: await page.evaluate(() => window.__men[0].maxHealth), left: await page.evaluate(() => Math.round(window.__men[0].health)),
        };
      }
      await setup();
      // Aimed at the floor 16 m out, so the lab drops the humvee there; then at its flank.
      await aimAt(16, 0);
      await h.sleep(400);
      await page.evaluate(() => window.__lab.spawner.vehicle('humvee', 'off'));
      await aimAt(16, 1);
      await h.sleep(1500);
      await fire(800);
      res.vehicle = await page.evaluate(() => window.__A.vehicle.map(v => v.amount).join(' '));
      return out(res);
    },
    // The 28-husk block of tools/scripts/mattock-crowd.mjs (7 wide, 4 deep, shoulder to shoulder) at 8 m.
    async crowd() {
      const runs = [];
      for (let r = 0; r <= REPS; r++) {
        await setup();
        for (let row = 0; row < 4; row++) {
          for (let c = 0; c < 7; c++) await placeAt('husk', 8 + row * 0.9, (c - 3) * 0.86 + (row % 2 ? 0.43 : 0));
        }
        await aimAt(8, 1.2);
        await h.sleep(700);
        await page.evaluate(() => { window.__A.frames.length = 0; });
        await fire(1100);
        const res = await page.evaluate(() => {
          const A = window.__A;
          const hitBy = window.__men.filter(e => A.hits.get(e)?.pellet.length).length;
          return { killed: window.__men.filter(e => !e.alive).length, wounded: window.__men.filter(e => e.alive && e.health < e.maxHealth).length, hitBy, pull: A.pulls.pop() ?? 0, worst: Math.max(0, ...A.frames.slice(1)), frags: A.frags };
        });
        if (r === 0) continue;
        runs.push(res);
        if (r === 1) await h.shot('crowd');
      }
      const median = a => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
      return out({ killed: mean(runs.map(x => x.killed)), each: runs.map(x => x.killed).join(' '), wounded: mean(runs.map(x => x.wounded)), fragHitMen: mean(runs.map(x => x.hitBy)), pullMs: +median(runs.map(x => x.pull)).toFixed(2), pullMaxMs: +Math.max(...runs.map(x => x.pull)).toFixed(2), worstFrameMs: +median(runs.map(x => x.worst)).toFixed(1), worstFrameMaxMs: +Math.max(...runs.map(x => x.worst)).toFixed(1), frags: mean(runs.map(x => x.frags)) });
    },
    // Tungsten: a file of 9 (via `file`) and walls of 2.3 and 2.5 m (test boxes) with a man behind.
    async tungsten() {
      const res = {};
      for (const thick of [2.3, 2.5]) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup('auger', ['augerTungsten']);
          if (r === 0) await box(10, thick);
          await placeAt('trooper', 10 + thick + 1.5);
          await aimAt(20, 1.25);
          await h.sleep(800);
          await fire();
          runs.push({ m: (await men())[0], frags: await frags() });
        }
        res[`wall${thick}`] = { passed: runs.map(x => x.m.bullet.length).join(' '), frags: runs.map(x => x.frags).join(' ') };
      }
      // Fragments out of one body.
      const body = [];
      for (let r = 0; r < REPS; r++) {
        await setup('auger', ['augerTungsten']);
        await placeAt('trooper', 10);
        await aimAt(10, 1.25);
        await h.sleep(700);
        await fire();
        body.push(await frags());
      }
      res.bodyFrags = body.join(' ');
      return out(res);
    },
    // Scab: walls of 0.5 and 0.8 m (test boxes), three men 1.5 m behind; and the throw of a kill at 10 m.
    async scab() {
      const res = {};
      for (const thick of [0.5, 0.8]) {
        const runs = [];
        for (let r = 0; r < REPS; r++) {
          await setup('auger', ['augerScab']);
          if (r === 0) await box(10, thick);
          for (const dx of [-1, 0, 1]) await placeAt('trooper', 10 + thick + 1.5, dx);
          await aimAt(20, 1.25);
          await h.sleep(800);
          await fire();
          if (r === 0) await h.shot(`scab-${thick}`);
          runs.push({ men: await men(), frags: await frags() });
        }
        res[`wall${thick}`] = {
          passed: runs.map(x => x.men.reduce((a, m) => a + m.bullet.length, 0)).join(' '), frags: runs.map(x => x.frags).join(' '),
          hurt: runs.map(x => x.men.filter(m => m.pellet.length > 0).length).join(' '),
        };
      }
      const t = [];
      for (let r = 0; r < REPS; r++) {
        await setup('auger', ['augerScab']);
        await placeAt('trooper', 10, 6);
        await aimAt(10, 1.2, 6);
        await h.sleep(900);
        await fire(2400);
        t.push(await page.evaluate(() => {
          const t = window.__lab.overlay.lastThrow;
          return { dead: !window.__men[0].alive, peak: +(t?.peakSpeed ?? 0).toFixed(1), gibbed: !!t?.gibbed };
        }));
      }
      res.throw = { peak: mean(t.filter(x => !x.gibbed).map(x => x.peak)), each: t.map(x => `${x.peak}${x.gibbed ? 'g' : ''}`).join(' ') };
      return out(res);
    },
    // Bipod: the trigger pumped standing still (braced after 0.25 s) and walking.
    async bipod() {
      const res = {};
      for (const how of ['still', 'walk']) {
        await setup('auger', ['augerBipod']);
        await aimAt(40, 1.4);
        await h.sleep(700);
        const times = await page.evaluate((how) => new Promise(done => {
          const { ctx } = window.__op2;
          const A = window.__A;
          if (how === 'walk') { ctx.input.simulate('left', true); }
          let on = false, frames = 0;
          const f = () => {
            on = !on;
            ctx.input.simulate('fire', on);
            if (++frames < 60 * 8 && A.fired.length < 8) requestAnimationFrame(f);
            else { ctx.input.simulate('fire', false); ctx.input.simulate('left', false); done(A.fired.slice()); }
          };
          requestAnimationFrame(f);
        }), how);
        const iv = times.slice(1).map((t, i) => t - times[i]);
        res[how] = { interval: mean(iv), shove: await page.evaluate(() => +(window.__A.lastShove?.length() ?? 0).toFixed(2)) };
      }
      return out(res);
    },
    // Crank: reloads from empty and with one left.
    async crank() {
      MODS.push('augerCrank');
      return scenes.rate();
    },
    // Scope: the magnification aimed (hip FOV over aimed FOV, as tangents), with and without the telescope.
    async scope() {
      const res = {};
      for (const mods of [[], ['augerScope']]) {
        await setup('auger', mods);
        await aimAt(40, 1.4);
        await h.sleep(600);
        const hip = await page.evaluate(() => window.__op2.ctx.render.camera.fov);
        await page.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
        await h.sleep(900);
        const aimed = await page.evaluate(() => window.__op2.ctx.render.camera.fov);
        await page.evaluate(() => window.__op2.ctx.input.simulate('aim', false));
        await h.sleep(300);
        const t = d => Math.tan((d * Math.PI) / 360);
        res[mods[0] ?? 'irons'] = { hip, aimed: +aimed.toFixed(2), x: +(t(hip) / t(aimed)).toFixed(2) };
      }
      return out(res);
    },
  };
  if (!scenes[SCENE]) throw new Error(`no scene ${SCENE}`);
  return scenes[SCENE]();
}
