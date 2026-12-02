// The Bellows (weapon id `autoclave`) in the real game on the Test Range: its shockwave into a group of troopers, and its
// draw: a body lifted, swung about, moved on the wheel and thrown. One script, three uses:
//
//   A numbers run (what it did, and the sounds heard): prints JSON, takes stills.
//     node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/bellows-live.mjs --w 1440 --h 900 \
//       --wait 500 --timeout 300 --out tools/out/bellows/live.png
//   A contact sheet of one scene (BELLOWS_SCENE=punt | grab | corpse): the scene is set up and started, frames follow.
//     BELLOWS_SCENE=punt node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/bellows-live.mjs \
//       --until "window.__op2?.game?.state === 'playing' && !!window.__lab" --frames 24 --every 48 --out tools/out/bellows/punt.png
//
// Everything in the page runs off the game's own clock (ctx.time.elapsed), so it reads the same live or stepped.
function prelude() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const V = P.position.constructor;
  const input = ctx.input;
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const heard = [];
  const audio = ctx.audio;
  const note = id => { heard.push([Math.round(ctx.time.elapsed * 1000), id]); };
  const { play, playOneOf, layer } = audio;
  audio.play = (id, o) => { note(id); return play.call(audio, id, o); };
  audio.playOneOf = (ids, o) => { note(ids[0]); return playOneOf.call(audio, ids, o); };
  audio.layer = (layers, o) => { for (const l of layers) note(l.id); return layer.call(audio, layers, o); };
  window.b = {
    heard,
    async wait(seconds) {
      const end = ctx.time.elapsed + seconds;
      const real = performance.now() + seconds * 4000 + 2000;
      while (ctx.time.elapsed < end && performance.now() < real) await frame();
    },
    async place(yaw = 0, pitch = -0.04) {
      for (const k of ['forward', 'back', 'left', 'right', 'jump', 'dash', 'fire', 'aim']) input.simulate(k, false);
      input.consumeLook();
      // The middle of the room: lit, open, and ruled at a metre.
      P.teleport(new V(0, 0.1, 14), yaw);
      P.pitch = pitch;
      await this.wait(0.3);
    },
    async equip() {
      const w = ctx.weapons;
      w.give('autoclave');
      w.switchTo('autoclave');
      await this.wait(0.8);
    },
    clear() {
      ctx.enemies.killAll?.('test');
      ctx.gore.clear();
    },
    /** `n` of `id` standing in a loose group `ahead` metres down the player's aim. */
    spawn(id, n, ahead = 6, spread = 1.5) {
      const out = [];
      const f = P.forward;
      const hx = f.x, hz = f.z, len = Math.hypot(hx, hz) || 1;
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / 3), col = (i % 3) - 1;
        const x = P.position.x + (hx / len) * (ahead + row * 1.4) + (-hz / len) * col * spread;
        const z = P.position.z + (hz / len) * (ahead + row * 1.4) + (hx / len) * col * spread;
        const e = ctx.enemies.spawn(id, new V(x, P.position.y, z));
        if (e) out.push(e);
      }
      return out;
    },
    /** Stops them walking off or shooting while the picture is taken. */
    hold(list) {
      // As the lab's "AI off" spawn (src/lab/spawn.ts): they stand and face the player.
      for (const e of list) {
        e.yaw = Math.atan2(P.position.x - e.position.x, P.position.z - e.position.z);
        e.attacks = [];
        e.barkAt = Infinity;
        e.behaviours = [];
        e.mode = 'hold';
        e.face = 'lock';
      }
    },
    tap(action, seconds = 0.05) {
      input.simulate(action, true);
      return this.wait(seconds).then(() => input.simulate(action, false));
    },
    /** Turns the view by `yaw`, `pitch` radians over `seconds`, as a mouse would. */
    async look(yaw, pitch, seconds) {
      const start = ctx.time.elapsed;
      let done = 0;
      while (done < 1) {
        const t = Math.min(1, (ctx.time.elapsed - start) / seconds);
        const s = t * t * (3 - 2 * t);
        P.yaw += yaw * (s - done);
        P.pitch += pitch * (s - done);
        done = s;
        if (t >= 1) break;
        await frame();
      }
    },
    wheel(notches) {
      const el = document.querySelector('canvas') ?? window;
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: notches * 100, deltaMode: 0, bubbles: true }));
      void el;
    },
    stats() {
      const g = ctx.gore.stats?.() ?? {};
      const bel = ctx.weapons.bellows;
      return {
        gun: ctx.weapons.current, status: ctx.weapons.ammoMode, holding: bel.holding, kind: bel.heldKind, dist: Math.round(bel.dist * 100) / 100,
        ...bel.stats, alive: ctx.enemies.alive.filter(e => e.alive).length, ragdolls: g.ragdolls, corpses: g.corpses, knockdowns: g.knockdowns,
      };
    },
    sounds(from = 0) {
      const count = {};
      for (const [at, id] of heard) if (at >= from) count[id] = (count[id] ?? 0) + 1;
      return count;
    },
    /** How far each of `list` now is from where it stood, and how high: metres. */
    moved(list, from) {
      return list.map((e, i) => {
        const c = e.center;
        return [Math.round(Math.hypot(c.x - from[i][0], c.z - from[i][2]) * 10) / 10, Math.round((c.y - from[i][1]) * 10) / 10];
      });
    },
    where: list => list.map(e => [e.center.x, e.center.y, e.center.z]),
  };
  P.modifiers.invulnerable = true;
}

const SCENES = {
  /** Six troopers in a group, and the shockwave into them. */
  punt: async () => {
    const b = window.b;
    await b.place();
    await b.equip();
    b.clear();
    const list = b.spawn('trooper', 6, 5, 1.4);
    b.hold(list);
    await b.wait(0.9);
    window.__scene = { list, from: b.where(list), at: window.__op2.ctx.time.elapsed };
    window.__op2.ctx.input.simulate('fire', true);
    requestAnimationFrame(() => requestAnimationFrame(() => window.__op2.ctx.input.simulate('fire', false)));
  },
  /** One living trooper: lifted, swung left and right, pushed out on the wheel, thrown. The page drives it while frames are taken. */
  grab: async () => {
    const b = window.b;
    const { ctx } = window.__op2;
    await b.place();
    await b.equip();
    b.clear();
    const list = b.spawn('trooper', 1, 6, 0);
    const pins = b.spawn('trooper', 3, 13, 1.2);
    b.hold(list);
    b.hold(pins);
    await b.wait(0.9);
    window.__scene = { list, pins, from: b.where(list), at: ctx.time.elapsed };
    (async () => {
      ctx.input.simulate('aim', true);
      await b.wait(0.7);
      await b.look(0.5, -0.22, 0.45);
      await b.look(-1.0, 0.1, 0.6);
      await b.look(0.5, 0.06, 0.45);
      b.wheel(-3);
      await b.wait(0.45);
      window.__scene.thrownAt = ctx.time.elapsed;
      await b.tap('fire');
      await b.wait(0.2);
      ctx.input.simulate('aim', false);
    })();
  },
  /** The same with a dead one: killed first, then lifted by whatever bone is under the crosshair, swung and thrown. */
  corpse: async () => {
    const b = window.b;
    const { ctx } = window.__op2;
    await b.place();
    await b.equip();
    b.clear();
    const list = b.spawn('trooper', 1, 5, 0);
    b.hold(list);
    await b.wait(0.5);
    ctx.enemies.applyDamage(list[0], { amount: 9999, type: 'bullet', point: list[0].center.clone(), dir: ctx.player.forward.clone(), force: 20, source: 'smg', region: 'chest' });
    await b.wait(2.2);
    window.__scene = { list, from: b.where(list), at: ctx.time.elapsed };
    (async () => {
      // The corpse lies on the floor ahead: look down at it.
      await b.look(0, -0.3, 0.2);
      ctx.input.simulate('aim', true);
      await b.wait(0.4);
      await b.look(0.45, 0.42, 0.5);
      await b.look(-0.9, 0.0, 0.6);
      await b.look(0.45, -0.05, 0.45);
      await b.wait(0.3);
      window.__scene.thrownAt = ctx.time.elapsed;
      await b.tap('fire');
      await b.wait(0.2);
      ctx.input.simulate('aim', false);
    })();
  },
};

/** Milliseconds of each scene's setup, after which a contact sheet starts taking frames. */
const LEAD = { punt: 1950, grab: 2050, corpse: 3850 };

export default async function bellowsLive(page, h) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(500);
  }
  await page.mouse.click(300, 400);
  await h.sleep(300);
  await page.evaluate(prelude);
  const scene = process.env.BELLOWS_SCENE;
  if (scene) {
    // A contact sheet's trigger: set the scene going, step through its setup (the sheet's clock is frozen: only `h.sleep`
    // moves it), and hand back as the action starts. The frames are the sheet's to take.
    await page.evaluate(`void (${SCENES[scene].toString()})()`);
    await h.sleep(Number(process.env.BELLOWS_LEAD ?? LEAD[scene]));
    return { scene };
  }

  const report = {};
  // 1. The shockwave into six troopers.
  await page.evaluate(`(${SCENES.punt.toString()})()`);
  await h.sleep(250);
  await h.shot('punt-early');
  await h.sleep(900);
  await h.shot('punt-late');
  await h.sleep(3500);
  report.punt = await page.evaluate(() => ({
    stats: window.b.stats(), moved: window.b.moved(window.__scene.list, window.__scene.from),
    sounds: window.b.sounds(window.__scene.at * 1000),
  }));

  // 2. A living trooper lifted, swung, pushed out and thrown.
  await page.evaluate(`(${SCENES.grab.toString()})()`);
  await h.sleep(1500);
  await h.shot('grab-held');
  report.held = await page.evaluate(() => ({ ...window.b.stats(), y: Math.round(window.__scene.list[0].center.y * 100) / 100, alive: window.__scene.list[0].alive }));
  await h.sleep(1700);
  await h.shot('grab-thrown');
  await h.sleep(4000);
  report.grab = await page.evaluate(() => ({
    stats: window.b.stats(), moved: window.b.moved(window.__scene.list, window.__scene.from),
    pins: window.__scene.pins.map(e => ({ alive: e.alive, downed: !!e.downed })),
    sounds: window.b.sounds((window.__scene.thrownAt ?? window.__scene.at) * 1000),
  }));

  // 3. A corpse lifted by the bone under the crosshair, swung and thrown.
  await page.evaluate(`(${SCENES.corpse.toString()})()`);
  await h.sleep(1500);
  await h.shot('corpse-held');
  report.corpseHeld = await page.evaluate(() => window.b.stats());
  await h.sleep(1600);
  await h.shot('corpse-thrown');
  await h.sleep(3500);
  report.corpse = await page.evaluate(() => ({ stats: window.b.stats(), sounds: window.b.sounds((window.__scene.thrownAt ?? window.__scene.at) * 1000) }));

  // 4. Too heavy: a Brute cannot be lifted, and the HUD says so.
  report.heavy = await page.evaluate(async () => {
    const b = window.b;
    const { ctx } = window.__op2;
    await b.place();
    b.clear();
    const list = b.spawn('brute', 1, 6, 0);
    b.hold(list);
    await b.wait(0.6);
    ctx.input.simulate('aim', true);
    await b.wait(0.3);
    const out = { status: ctx.weapons.ammoMode, holding: ctx.weapons.bellows.holding, denied: ctx.weapons.bellows.stats.denied };
    ctx.input.simulate('aim', false);
    return out;
  });
  await h.shot('heavy');
  return report;
}
