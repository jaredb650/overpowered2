// The Mattock in the real game on the Test Range (docs/proposals/mattock.md): one shot at a man standing 2 to 25 m away, and
// how far and how fast his body is thrown; the pump at 2 m beside it; the momentum bleed on the ground and in the air; the
// rubber round's knockdown and daze; the flash shell's daze on three men round where it lands.
//   node tools/shot.mjs --port 5281 --url "/?map=range" --script tools/scripts/mattock-live.mjs --wait 500 --timeout 400 \
//     --out tools/out/mattock/live.png
// ML_ONLY=fling,bleed,rubber,flash runs some. ML_RUNS (3) shots a distance.
const only = (process.env.ML_ONLY ?? 'fling,bleed,rubber,flash').split(',');
const runs = Number(process.env.ML_RUNS ?? 3);

export default async function mattockLive(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  return page.evaluate(async ({ only, runs }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    const w = ctx.weapons;
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = async s => { const end = ctx.time.playerElapsed + s; while (ctx.time.playerElapsed < end) await frame(); };
    P.modifiers.invulnerable = true;
    const clear = async () => {
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      await wait(0.1);
    };
    const hold = async (gun, mods) => {
      w.give(gun);
      w.switchTo(gun);
      for (const id of [...w.fitted]) if (id.startsWith(gun)) w.fitMod(id, false);
      for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
      w.addAmmo(1);
      w.refillMagazines?.();
      await wait(0.6);
    };
    const tap = async a => { ctx.input.simulate(a, true); await wait(0.05); ctx.input.simulate(a, false); };
    const hipsOf = e => e.char.bones[0].getWorldPosition(new V());
    /** The player at the origin facing -Z, aimed at the chest of a man `d` m ahead. */
    const face = (d, y = 1.25) => {
      P.teleport(new V(0, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.pitch = Math.atan2(y - P.eye.y, d);
    };

    /** One shot at a man `d` m ahead: what the body did over the next 1.6 s. */
    const shoot = async (gun, mods, d, id = 'trooper') => {
      await clear();
      face(d);
      const e = lab.spawner.place(id, new V(0, 0, -d), 'off');
      await wait(0.5);
      face(d);
      await hold(gun, mods);
      face(d);
      const from = hipsOf(e);
      let peak = 0, far = 0, top = 0;
      let last = from.clone();
      await tap('fire');
      const end = ctx.time.playerElapsed + 1.6;
      while (ctx.time.playerElapsed < end) {
        const t0 = ctx.time.playerElapsed;
        await frame();
        const dt = Math.max(1e-3, ctx.time.playerElapsed - t0);
        const at = hipsOf(e);
        peak = Math.max(peak, at.distanceTo(last) / dt);
        far = Math.max(far, Math.hypot(at.x - from.x, at.z - from.z));
        top = Math.max(top, at.y - from.y);
        last = at;
      }
      return { killed: !e.alive, peakSpeed: +peak.toFixed(1), thrown: +far.toFixed(2), lift: +top.toFixed(2), health: Math.round(e.health) };
    };
    const avg = list => {
      const k = Object.keys(list[0]);
      const o = {};
      for (const key of k) o[key] = typeof list[0][key] === 'number' ? +(list.reduce((s, r) => s + r[key], 0) / list.length).toFixed(2) : list.map(r => r[key]).join('/');
      return o;
    };
    const out = {};

    if (only.includes('fling')) {
      out.fling = {};
      for (const d of [2, 5, 10, 15, 25]) {
        const list = [];
        for (let i = 0; i < runs; i++) list.push(await shoot('mattock', [], d));
        out.fling[`mattock ${d} m`] = avg(list);
      }
      const pump = [];
      for (let i = 0; i < runs; i++) pump.push(await shoot('shotgun', [], 2));
      out.fling['pump 2 m'] = avg(pump);
      const slug = [];
      for (let i = 0; i < runs; i++) slug.push(await shoot('mattock', ['mattockSlug'], 4));
      out.fling['slug 4 m'] = avg(slug);
      const brute = [];
      for (let i = 0; i < runs; i++) brute.push(await shoot('mattock', [], 3, 'brute'));
      out.fling['mattock 3 m, Brute'] = avg(brute);
    }

    if (only.includes('bleed')) {
      out.bleed = {};
      await clear();
      await hold('mattock', []);
      // On the ground, running forward at full speed: forward speed right after the shot and 0.2 and 0.5 s later.
      face(30);
      ctx.input.simulate('forward', true);
      await wait(0.8);
      const before = Math.hypot(P.velocity.x, P.velocity.z);
      await tap('fire');
      const after = Math.hypot(P.velocity.x, P.velocity.z);
      await wait(0.15);
      const at02 = Math.hypot(P.velocity.x, P.velocity.z);
      await wait(0.3);
      const at05 = Math.hypot(P.velocity.x, P.velocity.z);
      ctx.input.simulate('forward', false);
      out.bleed.ground = { before: +before.toFixed(2), afterShot: +after.toFixed(2), at02s: +at02.toFixed(2), at05s: +at05.toFixed(2) };
      await wait(0.5);
      // In the air, flying forward at 14 m/s: the velocity along the aim before and after the shot.
      face(30);
      P.teleport(new V(0, 4, 0), 0);
      await wait(0.05);
      P.velocity.set(0, 1, -14);
      const airBefore = P.velocity.clone();
      await tap('fire');
      out.bleed.air = { before: airBefore.toArray().map(v => +v.toFixed(2)), after: P.velocity.toArray().map(v => +v.toFixed(2)) };
      // Standing still and firing: never a shove.
      await wait(1.5);
      face(30);
      await wait(0.6);
      P.velocity.set(0, 0, 0);
      await tap('fire');
      out.bleed.standing = { after: P.velocity.toArray().map(v => +v.toFixed(3)) };
    }

    if (only.includes('rubber')) {
      const list = [];
      for (const [d, y] of [[4, 1.25], [10, 1.25], [6, 1.62]]) {
        await clear();
        face(d, y);
        const e = lab.spawner.place('trooper', new V(0, 0, -d), 'off');
        await wait(0.5);
        await hold('mattock', ['mattockRubber']);
        face(d, y);
        const hp = e.health;
        const from = hipsOf(e);
        let gore = 0;
        const off = ctx.events.on?.('enemy:hit', ev => { if (ev?.enemy === e) gore++; });
        await tap('fire');
        await wait(0.3);
        const r = {
          at: `${d} m ${y > 1.5 ? 'head' : 'chest'}`, alive: e.alive, hurt: Math.round(hp - e.health), downed: !!(e.downed || e.physical),
          dazed: +(e.char.anim.dazed ?? 0).toFixed(2), stagger: +(e.stagger ?? 0).toFixed(2), severed: e.char.severed?.size ?? 0,
          moved: +Math.hypot(hipsOf(e).x - from.x, hipsOf(e).z - from.z).toFixed(2), hits: gore,
        };
        if (typeof off === 'function') off();
        list.push(r);
      }
      out.rubber = list;
    }

    if (only.includes('flash')) {
      await clear();
      face(12, 1.25);
      const men = [[0, -12], [-2.5, -11], [3, -13.5], [0, -22]].map(([x, z]) => lab.spawner.place('trooper', new V(x, 0, z), 'off'));
      await wait(0.5);
      await hold('mattock', ['mattockFlash']);
      face(12, 1.25);
      const hp = men.map(e => e.health);
      await tap('fire');
      await wait(0.2);
      out.flash = men.map((e, i) => ({ at: ['0,-12 (hit)', '-2.5,-11', '3,-13.5', '0,-22 (10 m off)'][i], alive: e.alive, hurt: Math.round(hp[i] - e.health),
        dazed: +(e.char.anim.dazed ?? 0).toFixed(2), stagger: +(e.stagger ?? 0).toFixed(2) }));
    }
    return out;
  }, { only, runs });
}
