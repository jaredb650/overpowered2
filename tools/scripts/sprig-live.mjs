// The SPRIG and its Auto Sear on the Test Range (docs/proposals/sprig.md, section 7): one scene a run, picked by SPRIG_SCENE,
// one JSON line (`SPRIG {...}`) a scene. Measured scenes (shot.mjs, real clock):
//   semi      no sear: 200 pulled rounds at a wall 20 m off: every hole's distance from the aim point, the closest two rounds
//   rate      sear: 17 and 33 rounds held, and akimbo 66: first to last round
//   cone      sear: 500 rounds held (bottomless) at 10 m, the aim held still: any round outside the cone it was fired in, the widest
//   hits      sear at full bloom: a standing Trooper (kept alive) at 5, 10 and 20 m, the share of rounds that strike him
//   bloom     sear: 13 rounds, then how long the cone takes back to rest; 3 rounds, a 0.2 s pause, 3 more: the widest cone
//   adsair    sear at full bloom: the cone aimed and in a jump against the hip's
//   selector  hold R, tap R, hold R mid-reload, switch away on semi and back: the notices and what happened
//   nosear    no sear: R held 1 s: reloads on the press, no notice, the circle never shown
//   ttk       one Trooper at 8 m, body shots: semi rounds to kill; sear seconds to kill
//   feel      the camera's peak offset per round (kick and shake) over a 33-round sear dump against the Tacker's held 30, and the
//             aim's climb, untouched
//   frames    akimbo sear dump into a crowd of 12: the slowest frames
//   circle    stills of the circle (dpr 2, 1440x900): at rest and at full, at the hip and aimed (game clock held for each)
// Trigger scenes for tools/sheet.mjs videos (frozen clock; they press and return): dump (33 rounds with the 33-round magazine,
// then the circle closing), akimbo (the akimbo pair with the sear), semipump (semi, a pull every 0.12 s).
//   node tools/shot.mjs --port 5321 --url "/?map=range&dev=1" --script tools/scripts/sprig-live.mjs --wait 0 --timeout 300 \
//     --dpr 2 --w 1440 --h 900 --out tools/out/sprig/live.png          (SPRIG_SCENE=semi|rate|...)
const SCENE = process.env.SPRIG_SCENE ?? 'rate';

function prelude() {
  const frame = () => new Promise(r => requestAnimationFrame(r));
  window.r3 = x => +x.toFixed(3);
  // The game sets its weapon modifiers again every frame (perks), so a bottomless magazine is kept on by a loop of our own.
  const keep = () => {
    const w = window.__op2?.ctx?.weapons;
    if (w && window.sp?.bottomless) { w.modifiers.bottomlessMag = true; if (w.ammo().mag < 2) w.refillMagazines(); }
    requestAnimationFrame(keep);
  };
  requestAnimationFrame(keep);
  window.sp = {
    frame,
    async frames(n) { for (let i = 0; i < n; i++) await frame(); },
    rays: [], fired: [], callouts: [],
    /** The player on the range, nobody about, the gun given with `mods`, every spy on. */
    async stage(x = 0, mods = [], gun = 'sprig') {
      const { ctx } = window.__op2;
      const lab = window.__lab;
      const P = ctx.player;
      const V = P.eye.constructor;
      P.modifiers.invulnerable = true;
      for (const e of [...ctx.enemies.alive]) e.health = 0;
      ctx.enemies.reset?.();
      lab?.spawner?.clearBodies?.();
      P.teleport(new V(x, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = 0;
      const w = ctx.weapons;
      w.give(gun);
      for (const id of [...w.fitted]) if (id.startsWith(gun)) w.fitMod(id, false);
      for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
      w.switchTo(gun);
      w.refillMagazines();
      w.modifiers.bottomlessMag = false;
      this.bottomless = false;
      if (!ctx.combat.__sprigSpy) {
        const fire = ctx.combat.fireRay.bind(ctx.combat);
        ctx.combat.fireRay = (o, d, spec) => {
          // `probe`: the round is not fired; where it would have gone is tested against the men's hitboxes alone.
          if (window.sp.probe) {
            const hit = ctx.enemies.raycast(o, d, 80);
            window.sp.rays.push({ at: ctx.time.elapsed, angle: d.angleTo(ctx.player.forward), dist: hit?.distance ?? 0, enemy: hit?.enemy ?? null, cone: window.sp.lastCone });
            return { hitEnemy: false, headshot: false, killed: false, kills: 0, end: o.clone().addScaledVector(d, 30), hitWorld: false };
          }
          const res = fire(o, d, spec);
          const end = res.end ?? res.point;
          window.sp.rays.push({
            at: ctx.time.elapsed, angle: d.angleTo(ctx.player.forward), dist: end ? end.distanceTo(o) : 0,
            enemy: res.hitEnemy ? (res.enemy ?? res.target ?? true) : null, cone: window.sp.lastCone, standing: window.sp.standing,
          });
          return res;
        };
        ctx.events.on('weapon:fired', e => { window.sp.lastCone = e.note?.cone ?? 0; window.sp.fired.push({ at: ctx.time.elapsed, cone: e.note?.cone ?? 0 }); });
        const callout = ctx.hud.callout?.bind(ctx.hud);
        ctx.hud.callout = t => { window.sp.callouts.push(t); return callout?.(t); };
        ctx.combat.__sprigSpy = true;
      }
      await this.frames(30);
      this.clear();
      return { gun: w.current, fitted: [...w.fitted].filter(m => m.startsWith(gun)), mag: w.ammo().mag };
    },
    clear() { this.rays.length = 0; this.fired.length = 0; this.callouts.length = 0; },
    /** Holds the aim where it is set, every frame, against the climb. */
    pin(pitch = 0, yaw = 0) {
      const P = window.__op2.ctx.player;
      this.pinned = true;
      const loop = () => { if (!this.pinned) return; P.pitch = pitch; P.yaw = yaw; requestAnimationFrame(loop); };
      loop();
    },
    unpin() { this.pinned = false; },
    fire(on) { window.__op2.ctx.input.simulate('fire', on); },
    key(a, on) { window.__op2.ctx.input.simulate(a, on); },
    /** The trigger held until `n` rays have left (or `maxS` seconds), then let go on that frame. */
    async holdFor(n, maxS = 10) {
      const t0 = performance.now();
      this.fire(true);
      while (this.rays.length < n && performance.now() - t0 < maxS * 1000) await frame();
      this.fire(false);
      await frame();
    },
    /** Pins the game clock (every dt reads 0) for a still, or lets it run again. */
    hold(on) {
      const t = window.__op2.ctx.time;
      for (const k of ['realDt', 'dt', 'playerDt']) {
        if (on) Object.defineProperty(t, k, { get: () => 0, set: () => {}, configurable: true });
        else delete t[k];
      }
    },
    place(d, x = 0, alive = false) {
      const { ctx } = window.__op2;
      const V = ctx.player.eye.constructor;
      const e = window.__lab.spawner.place('trooper', new V(x, 0, -d), 'off');
      if (e && alive) e.health = 1e6;
      return e;
    },
    /** The aim on a point `h` m up, `d` m ahead. */
    aimAt(d, h = 1.25) {
      const P = window.__op2.ctx.player;
      return Math.atan2(h - P.eye.y, d);
    },
    searCone() { return window.__op2.ctx.weapons.searCone ?? 0; },
    ringShown() {
      const el = document.querySelector('.xh-sear');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 ? +(el.getBoundingClientRect().width / 2).toFixed(1) : 0;
    },
  };
}

const r3 = x => +x.toFixed(3);

async function ready(page, h) {
  if (process.env.SPRIG_FRAMES_GUN) await page.evaluate(g => { window.__framesGun = g; }, process.env.SPRIG_FRAMES_GUN);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(prelude);
}

const SCENES = {
  async semi(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      await sp.stage(0);
      const w = window.__op2.ctx.weapons;
      sp.bottomless = true;
      sp.pin(0, 0);
      await sp.frames(10);
      sp.clear();
      // Pulled as fast as a finger: a short press, the next 0.12 s after the last.
      let pulls = 0;
      while (sp.rays.length < 200 && pulls < 400) {
        pulls++;
        sp.fire(true);
        await new Promise(r => setTimeout(r, 30));
        sp.fire(false);
        await new Promise(r => setTimeout(r, 90));
      }
      await sp.frames(5);
      sp.unpin();
      const off = sp.rays.map(r => Math.tan(r.angle) * r.dist * 100);
      let gap = Infinity;
      for (let i = 1; i < sp.rays.length; i++) gap = Math.min(gap, sp.rays[i].at - sp.rays[i - 1].at);
      return { rounds: sp.rays.length, wallM: +(sp.rays.reduce((a, r) => a + r.dist, 0) / sp.rays.length).toFixed(1), worstCm: +Math.max(...off).toFixed(3), closestGapS: +gap.toFixed(4), cones: [...new Set(sp.fired.map(f => f.cone))], circle: sp.ringShown() };
    });
  },
  async rate(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const out = {};
      for (const [label, mods, n] of [['17', ['sprigSear'], 17], ['33', ['sprigSear', 'sprigMag'], 33], ['akimbo66', ['sprigSear', 'sprigAkimbo', 'sprigMag'], 66]]) {
        await sp.stage(0, mods);
        sp.pin(0.2, 0);
        await sp.holdFor(n + 5, 4);
        sp.unpin();
        // The magazine's worth: past it the gun clicks dry (and reloads, still held).
        const t = sp.rays.slice(0, n).map(r => r.at);
        let worst = 0;
        for (let i = 1; i < t.length; i++) worst = Math.max(worst, t[i] - t[i - 1]);
        out[label] = { rounds: t.length, firedHeld: sp.rays.length, spanS: +(t.at(-1) - t[0]).toFixed(4), widestGapS: +worst.toFixed(4) };
      }
      return out;
    });
  },
  async cone(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      await sp.stage(0, ['sprigSear']);
      window.sp.bottomless = true;
      sp.pin(0, 0);
      await sp.holdFor(500, 40);
      sp.unpin();
      const outside = sp.rays.filter(r => r.angle > r.cone + 1e-9).length;
      const at10 = sp.rays.map(r => Math.tan(r.angle) * 10);
      return {
        rounds: sp.rays.length, outsideItsCone: outside, widestAt10m: r3(Math.max(...at10)),
        meanAt10mPastRound13: r3(at10.slice(13).reduce((a, b) => a + b, 0) / Math.max(1, at10.length - 13)),
        maxConeRad: r3(Math.max(...sp.rays.map(r => r.cone))),
      };
    });
  },
  async hits(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const out = {};
      for (const d of [5, 10, 20]) {
        await sp.stage(0, ['sprigSear']);
        window.sp.bottomless = true;
        // A standing Trooper, untouched: the rounds are probed against his hitboxes, not fired, so he never flinches or falls.
        const man = sp.place(d, 0, true);
        await sp.frames(40);
        sp.pin(sp.aimAt(d, 1.2), 0);
        sp.clear();
        sp.probe = true;
        await sp.holdFor(13 + Number(window.__hitsN ?? 400), 60);
        sp.probe = false;
        sp.unpin();
        const counted = sp.rays.slice(13);
        const struck = counted.filter(r => r.enemy === man).length;
        out[`${d}m`] = { rounds: counted.length, struck, share: r3(struck / counted.length) };
        if (man) man.health = 0;
      }
      return out;
    });
  },
  async bloom(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      await sp.stage(0, ['sprigSear']);
      const start = sp.searCone();
      window.sp.bottomless = true;
      sp.pin(0.2, 0);
      await sp.holdFor(13);
      const last = sp.rays.at(-1).at;
      const peak = sp.searCone();
      let restAfter = null;
      for (let i = 0; i < 120 && restAfter === null; i++) {
        await sp.frame();
        if (sp.searCone() <= start + 1e-9) restAfter = ctx.time.elapsed - last;
      }
      await sp.frames(40);
      sp.clear();
      await sp.holdFor(3);
      const t0 = ctx.time.elapsed;
      while (ctx.time.elapsed - t0 < 0.2) await sp.frame();
      await sp.holdFor(6);
      sp.unpin();
      return { restRad: r3(start), peakRad: r3(peak), restAfterS: restAfter === null ? null : +restAfter.toFixed(3), threePauseThreeRounds: sp.fired.length, widestOfThem: +Math.max(...sp.fired.map(f => f.cone)).toFixed(4) };
    });
  },
  async adsair(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const P = ctx.player;
      await sp.stage(0, ['sprigSear']);
      window.sp.bottomless = true;
      sp.pin(0.2, 0);
      // Held down the whole time, so the cone stays full while the stance changes.
      sp.fire(true);
      const until = async (ok, ms) => { const t = performance.now(); while (!ok() && performance.now() - t < ms) await sp.frame(); return ok(); };
      await until(() => sp.rays.length >= 16, 3000);
      const hip = sp.searCone();
      sp.key('aim', true);
      await until(() => ctx.weapons.aim >= 0.999, 2000);
      const aimed = sp.searCone();
      const aimV = ctx.weapons.aim;
      sp.key('aim', false);
      await until(() => ctx.weapons.aim <= 0.001, 2000);
      const hip2 = sp.searCone();
      sp.unpin();
      P.velocity.y = 6;
      const airborne = await until(() => P.grounded === false, 1000);
      const air = sp.searCone();
      sp.fire(false);
      return { hipRad: r3(hip), aimedRatio: r3(aimed / hip), aim: r3(aimV), backAtHipRad: r3(hip2), airborne, airRatio: r3(air / hip2) };
    });
  },
  async selector(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const w = ctx.weapons;
      const out = {};
      await sp.stage(0, ['sprigSear']);
      const hold = async s => { sp.key('reload', true); const t = ctx.time.elapsed; while (ctx.time.elapsed - t < s) await sp.frame(); sp.key('reload', false); await sp.frames(3); };
      await hold(0.36);
      out.holdR = { callouts: [...sp.callouts], reloading: w.reloading, cone: r3(sp.searCone()), circle: sp.ringShown() };
      sp.clear();
      w.ammo().mag = 5;
      await hold(0.05);
      out.tapR = { callouts: [...sp.callouts], reloading: w.reloading };
      sp.clear();
      await sp.frames(5);
      await hold(0.4);
      out.holdMidReload = { callouts: [...sp.callouts], stillReloading: w.reloading };
      await new Promise(r => setTimeout(r, 1400));
      out.afterReload = { mag: w.ammo().mag, coneStillSemi: r3(sp.searCone()) };
      sp.clear();
      w.give('rivet');
      w.switchTo('rivet');
      await new Promise(r => setTimeout(r, 400));
      w.switchTo('sprig');
      await new Promise(r => setTimeout(r, 400));
      out.drawnBack = { callouts: [...sp.callouts], cone: r3(sp.searCone()), circle: sp.ringShown() };
      return out;
    });
  },
  async nosear(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const w = ctx.weapons;
      await sp.stage(0);
      w.ammo().mag = 5;
      let shown = 0;
      sp.key('reload', true);
      await sp.frames(2);
      const reloadingOnPress = w.reloading;
      const t = performance.now();
      while (performance.now() - t < 1000) { await sp.frame(); if (sp.ringShown()) shown++; }
      sp.key('reload', false);
      await new Promise(r => setTimeout(r, 800));
      return { reloadingOnPress, callouts: [...sp.callouts], framesWithCircle: shown, cone: sp.searCone(), mag: w.ammo().mag };
    });
  },
  async ttk(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const out = {};
      await sp.stage(0);
      let man = sp.place(8, 0);
      await sp.frames(30);
      sp.pin(sp.aimAt(8, 1.15), 0);
      sp.clear();
      for (let i = 0; i < 12 && man.alive; i++) {
        sp.fire(true); await sp.frames(2); sp.fire(false);
        await new Promise(r => setTimeout(r, 140));
      }
      out.semi = { roundsToKill: sp.rays.filter(r => r.enemy).length, fired: sp.rays.length, dead: !man.alive };
      sp.unpin();
      await sp.stage(0, ['sprigSear']);
      man = sp.place(8, 0);
      await sp.frames(30);
      sp.pin(sp.aimAt(8, 1.15), 0);
      sp.clear();
      sp.fire(true);
      while (sp.rays.length === 0) await sp.frame();
      const t0 = sp.rays[0].at;
      let deadAt = null;
      for (let i = 0; i < 120 && deadAt === null; i++) { await sp.frame(); if (!man.alive) deadAt = ctx.time.elapsed - t0; }
      sp.fire(false);
      sp.unpin();
      out.sear = { secondsToKill: deadAt === null ? null : +deadAt.toFixed(3), roundsFired: sp.rays.length, struck: sp.rays.filter(r => r.enemy).length };
      return out;
    });
  },
  async feel(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const cam = ctx.camera;
      const offset = () => Math.hypot((cam.kickP?.x ?? 0) + (cam.shakeP ?? 0), (cam.kickY?.x ?? 0) + (cam.shakeY ?? 0));
      const run = async (gun, mods, n) => {
        await sp.stage(0, mods, gun);
        sp.pin(0.2, 0);
        await sp.frames(20);
        sp.clear();
        let peak = 0;
        sp.fire(true);
        while (sp.rays.length < n) { await sp.frame(); if (sp.rays.length > n / 2) peak = Math.max(peak, offset()); }
        sp.fire(false);
        sp.unpin();
        return peak;
      };
      const tacker = await run('tacker', [], 30);
      const sprig = await run('sprig', ['sprigSear', 'sprigMag'], 33);
      // The climb, untouched: 33 rounds with nobody holding the aim.
      await sp.stage(0, ['sprigSear', 'sprigMag'], 'sprig');
      ctx.player.pitch = 0;
      await sp.frames(5);
      const p0 = ctx.player.pitch;
      await sp.holdFor(33);
      const climb = ctx.player.pitch - p0;
      return { tackerPeakRad: r3(tacker), sprigPeakRad: r3(sprig), ratio: r3(sprig / tacker), climb33Rad: r3(climb) };
    });
  },
  async frames(page) {
    return page.evaluate(async () => {
      const sp = window.sp;
      // SPRIG_FRAMES_GUN=tacker: the same dump with the Tacker akimbo, for a baseline on the same machine.
      if (window.__framesGun === 'tacker') await sp.stage(0, ['tackerAkimbo', 'tackerMag'], 'tacker');
      else await sp.stage(0, ['sprigSear', 'sprigAkimbo', 'sprigMag']);
      for (let i = 0; i < 12; i++) sp.place(9 + (i % 4) * 1.5, (Math.floor(i / 4) - 1) * 1.4);
      await sp.frames(60);
      sp.pin(sp.aimAt(10, 1.2), 0);
      const dts = [];
      let t = performance.now();
      sp.fire(true);
      while (sp.rays.length < 66 && dts.length < 600) { await sp.frame(); const n = performance.now(); dts.push(n - t); t = n; }
      sp.fire(false);
      for (let i = 0; i < 90; i++) { await sp.frame(); const n = performance.now(); dts.push(n - t); t = n; }
      sp.unpin();
      dts.sort((a, b) => b - a);
      return { frames: dts.length, slowestMs: dts.slice(0, 5).map(x => +x.toFixed(1)), medianMs: +dts[Math.floor(dts.length / 2)].toFixed(1) };
    });
  },
  async circle(page, h) {
    return stills(page, h, false);
  },
  /** The full-auto flash at its worst: the game clock held on the frame of a round, at the hip and aimed. */
  async flash(page, h) {
    return stills(page, h, true);
  },
  // Triggers for sheet.mjs: set up, press, return.
  async dump(page) {
    return page.evaluate(async () => { await window.sp.stage(0, ['sprigSear', 'sprigMag']); window.sp.place(10, 0.8); window.sp.place(12, -1); await window.sp.frames(10); window.sp.fire(true); return 'firing'; });
  },
  async akimbo(page) {
    return page.evaluate(async () => { await window.sp.stage(0, ['sprigSear', 'sprigAkimbo']); window.sp.place(10, 0.8); window.sp.place(12, -1); await window.sp.frames(10); window.sp.fire(true); return 'firing'; });
  },
  async semipump(page) {
    return page.evaluate(async () => {
      await window.sp.stage(0);
      window.sp.place(12, 0);
      await window.sp.frames(10);
      // A pull every 0.12 s on the game clock (sheet.mjs freezes and steps it).
      const { ctx } = window.__op2;
      let last = -1;
      const loop = () => {
        const t = ctx.time.elapsed;
        if (last < 0 || t - last >= 0.12) { last = t; window.sp.fire(true); } else if (t - last > 0.03) window.sp.fire(false);
        requestAnimationFrame(loop);
      };
      loop();
      return 'pumping';
    });
  },
};

/**
 * Stills of the circle at rest and at full, aimed and at the hip, the game clock held for each. `onFlash`: held on the frame
 * of a round (the flash at its peak); otherwise three frames after the trigger is let go, inside the 0.1 s the cone holds.
 */
async function stills(page, h, onFlash) {
  const tag = onFlash ? 'flash' : 'circle';
  const until = `async (ok, ms) => { const t = performance.now(); while (!ok() && performance.now() - t < ms) await window.sp.frame(); }`;
  await page.evaluate(async () => { await window.sp.stage(0, ['sprigSear']); window.sp.pin(0.05, 0); await window.sp.frames(30); });
  const shots = {};
  const read = () => page.evaluate(() => ({ cone: window.sp.searCone(), px: window.sp.ringShown(), aim: window.__op2.ctx.weapons.aim }));
  if (!onFlash) {
    shots.restHip = await read();
    await h.shot(`${tag}-rest-hip`);
  }
  for (const [label, aimed] of [['fullHip', false], ['fullAimed', true]]) {
    await page.evaluate(async ([aimed, onFlash, until]) => {
      const sp = window.sp;
      const { ctx } = window.__op2;
      const wait = eval(until);
      sp.key('aim', aimed);
      await wait(() => (aimed ? ctx.weapons.aim >= 0.999 : ctx.weapons.aim <= 0.001), 2000);
      sp.bottomless = true;
      await sp.frames(30);
      sp.clear();
      sp.fire(true);
      await wait(() => sp.rays.length >= 16, 3000);
      if (onFlash) { sp.hold(true); sp.fire(false); await sp.frames(2); return; }
      sp.fire(false);
      await sp.frames(3);
      sp.hold(true);
      await sp.frames(2);
    }, [aimed, onFlash, until]);
    shots[label] = await read();
    await h.shot(`${tag}-${label}`);
    await page.evaluate(async () => { window.sp.hold(false); await window.sp.frames(40); });
  }
  if (!onFlash) {
    await page.evaluate(async until => { const wait = eval(until); await wait(() => window.__op2.ctx.weapons.searCone <= 0.0061, 2000); await window.sp.frames(5); }, until);
    shots.restAimed = await read();
    await h.shot(`${tag}-rest-aimed`);
  }
  await page.evaluate(() => { window.sp.unpin(); window.sp.key('aim', false); });
  for (const k of Object.keys(shots)) shots[k] = { coneRad: r3(shots[k].cone), ringPx: shots[k].px, aim: r3(shots[k].aim) };
  return shots;
}

export default async function sprigLive(page, h) {
  await ready(page, h);
  const scene = SCENES[SCENE];
  if (!scene) throw new Error(`SPRIG_SCENE ${SCENE}: none such (${Object.keys(SCENES).join(', ')})`);
  const result = await scene(page, h);
  console.log('SPRIG', JSON.stringify({ scene: SCENE, ...(typeof result === 'object' ? result : { result }) }));
  return result;
}
