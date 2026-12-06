// Trigger for tools/sheet.mjs (a strip) or tools/shot.mjs (numbers): the kicks-and-parkour moves on the Test Range, in the
// real game, with troopers (AI off) where each move should find them (docs/proposals/kick-parkour.md 4.8). Built on
// tools/scripts/wall-kicks.mjs. Every wait is a Node-side step (h.sleep), so it runs the same on the frozen clock.
//
//   KICK=dash node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-parkour.mjs \
//     --frames 150 --every 16 --pick 12 --w 1440 --h 900 --dpr 2 --out tools/out/<you>/dash.png
//   KICK=dash KICK_MEASURE=1 node tools/shot.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-parkour.mjs \
//     --w 960 --h 600 --out tools/out/<you>/dash-end.png
//
// KICK = dash (a forward dash into a trooper), vault (vault the parkour strip's cover into a trooper crouched behind it),
// ledge (mantle the strip's 2 m block with a trooper at its lip), hop (dash at a staggered trooper), boost (Jump Jet, Space
// held, F at a trooper ahead), chain (three troopers 6 m apart: kick, spring off, air kick, spring off, air kick), knee
// (S + F into a trooper, then the early Sparta kick), backdash (a backward dash + F with a trooper in front), speed (a
// Sparta kick from 12.5 and from 28 m/s, two troopers), tackle (slide tackle: is the man kept ahead of the slide?).
// vaultOpen (the vault kick over the range's long open panel, open floor behind him). K2's body scenes, here with real F presses (the merge's proof, K3): splat (a Sparta kick 3.3 m off the room's east wall),
// bowl (a flying side kick into a man with a file of three behind him), kneeRound (the knee, then D + F: the roundhouse),
// juggle (a flying knee, the bounce on past him, a flick round, then W + F in the air: the side kick on a man in the air), corpse / corpseSide (a dead trooper
// Sparta-kicked or flying-side-kicked from 1.5 m). `bodies` in the numbers: where each man's body came to rest.
// KICK_MEASURE=1 waits for the move to play out and returns the numbers the finish line asks for. KICK_HEALTH=<n> gives
// every trooper that much health (so the kick does not kill him). For dash and vault, `clear` is how far clear of him the
// player stays (owner, 2026-12-05).

const KEYS = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'melee'];

/** Installed in the page once: the recorder every scenario reads. */
export function prelude() {
  const { ctx } = window.__op2;
  const P = ctx.player;
  const V = P.position.constructor;
  ctx.enemies.reset();
  window.__lab.spawner.clearBodies();
  const kp = window.kp = {
    hits: [], kills: [], jumps: [], log: [], men: [], t0: ctx.time.elapsed, refills: 0, contacts: 0, lunges: [],
    V,
    floorAt(x, z, from = 8) {
      const hit = ctx.physics.raycast(new V(x, from, z), new V(0, -1, 0), 30, 1);
      return hit ? hit.point.y : 0;
    },
    man(x, z, y) {
      const at = new V(x, (y ?? kp.floorAt(x, z)) + 0.05, z);
      const e = window.__lab.spawner.place('trooper', at, 'off');
      // KICK_HEALTH: a man who lives through the kick (his throw, not his corpse's).
      if (window.kpHealth > 0) e.health = e.maxHealth = window.kpHealth;
      kp.men.push(e);
      return e;
    },
    chest(e) {
      const out = new V();
      // A dead man's body the kick punted: its corpse handle (the man himself may be back in the pool).
      const i = kp.men.indexOf(e);
      if (i >= 0 && kp.corpse[i] && ctx.gore.centerOf?.(kp.corpse[i], out)) return out;
      if (ctx.gore.centerOf?.(e.char, out)) return out;
      return out.setFromMatrixPosition(e.char.bones[2].matrixWorld);
    },
    corpse: [],
    /** A wall hold seen on a man: seconds held, by man. */
    held: [],
  };
  ctx.events.on('enemy:hit', e => {
    const i = kp.men.indexOf(e.enemy);
    kp.hits.push({
      man: i, t: +(ctx.time.elapsed - kp.t0).toFixed(3), source: e.damage.source, amount: +e.damage.amount.toFixed(1),
      force: +(e.damage.force ?? 0).toFixed(0), dir: e.damage.dir.toArray().map(n => +n.toFixed(2)),
      playerSpeed: +P.speed.toFixed(2), grounded: P.grounded, kick: ctx.weapons.kicker?.mode ?? null,
    });
  });
  ctx.events.on('enemy:killed', k => kp.kills.push({ man: kp.men.indexOf(k.enemy), source: k.damage.source }));
  // What the damage model asks gore for on the men: a knockdown's launch, a death's throw and its cap.
  kp.gore = [];
  for (const fn of ['knockdown', 'ragdoll', 'collapse']) {
    const orig = ctx.gore[fn].bind(ctx.gore);
    ctx.gore[fn] = (char, o) => {
      const i = kp.men.findIndex(e => e.char === char);
      if (i >= 0) {
        const r = v => (v ? v.toArray().map(n => +n.toFixed(1)) : null);
        kp.gore.push({ fn, man: i, t: +(ctx.time.elapsed - kp.t0).toFixed(3), velocity: r(o?.velocity), throw: r(o?.throw), maxThrow: o?.maxThrow });
      }
      return orig(char, o);
    };
  }
  ctx.events.on('player:jumped', e => kp.jumps.push({ t: +(ctx.time.elapsed - kp.t0).toFixed(3), ...e }));
  const refill = P.refillMoves.bind(P);
  P.refillMoves = () => { kp.refills++; refill(); };
  const contact = P.kickContact.bind(P);
  P.kickContact = () => { kp.contacts++; contact(); };
  /**
   * Presses made in the page, each `[n, seconds after the n-th hit (0 the first), action, key held with it]`: a strip keeps
   * stepping frames after the trigger, and these still happen on time. Game time (`ctx.time.elapsed`).
   */
  kp.autopilot = steps => {
    const todo = steps.map(s => ({ n: s[0], dt: s[1], action: s[2], hold: s[3], at: -1, down: 0 }));
    const step = () => {
      const now = ctx.time.elapsed;
      for (const s of todo) {
        if (s.down === 2) continue;
        if (s.at < 0) {
          const hit = kp.hits[s.n];
          if (hit) s.at = kp.t0 + hit.t + s.dt;
          continue;
        }
        if (s.down === 0 && now >= s.at && s.action === 'flick') {
          // A mouse flick: the view half way round.
          P.yaw += Math.PI;
          s.down = 2;
        } else if (s.down === 0 && now >= s.at) {
          if (s.hold) ctx.input.simulate(s.hold, true);
          ctx.input.simulate(s.action, true);
          s.down = 1;
        } else if (s.down === 1) {
          ctx.input.simulate(s.action, false);
          if (s.hold) ctx.input.simulate(s.hold, false);
          s.down = 2;
        }
      }
      if (todo.some(s => s.down < 2) && now - kp.t0 < 4) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Every frame: the player and each trooper's middle, for 2.5 s from the mark.
  kp.mark = () => {
    kp.t0 = ctx.time.elapsed;
    kp.p0 = P.position.clone();
    kp.m0 = kp.men.map(e => kp.chest(e));
    kp.log.length = 0;
    const track = () => {
      const t = ctx.time.elapsed - kp.t0;
      if (t > 2.5) return;
      kp.log.push({
        t: +t.toFixed(3), state: P.state, grounded: P.grounded, kick: ctx.weapons.kicker?.mode ?? null,
        x: +P.position.x.toFixed(2), y: +P.position.y.toFixed(2), z: +P.position.z.toFixed(2),
        speed: +P.speed.toFixed(2), vy: +P.velocity.y.toFixed(2), dash: +P.dashCharges.toFixed(2), fuel: +(P.jetFuel ?? 0).toFixed(2),
        men: kp.men.map(e => { const c = kp.chest(e); return [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2), e.alive ? 1 : 0]; }),
      });
      // The punted dead: their handles, the first time the kicker reports them (the first is the scene's corpse).
      const out = ctx.weapons.kicker?.puntOut;
      if (out && out.length && kp.corpseOf !== undefined && !kp.corpse[kp.corpseOf]) {
        const c = out.find(x => x.handle);
        if (c) { kp.corpse[kp.corpseOf] = { ...c, point: c.point.clone(), normal: c.normal.clone() }; kp.m0[kp.corpseOf] = kp.chest(kp.men[kp.corpseOf]); }
      }
      // The flight tracker's own smoothed speed of each body it watches: the most seen, and where (x) it was.
      const fl = ctx.weapons.kicker?.flight;
      if (fl) for (const f of fl.slots) if (f.active && f.hasVel) {
        const sp = f.vel.length();
        if (!(kp.flyPeak?.speed >= sp)) kp.flyPeak = { speed: +sp.toFixed(2), x: +f.prev.x.toFixed(2), z: +f.prev.z.toFixed(2), t: +t.toFixed(3) };
        if (kp.wallX !== undefined) (kp.flyLog ??= []).push(`${t.toFixed(3)} x=${f.prev.x.toFixed(2)} vx=${f.vel.x.toFixed(1)} |v|=${sp.toFixed(1)}`);
      }
      const walls = ctx.enemies.model?.walls;
      if (walls) kp.men.forEach((e, i) => { if (walls.pointOf(e)) kp.held[i] = (kp.held[i] ?? 0) + ctx.time.dt; });
      requestAnimationFrame(track);
    };
    requestAnimationFrame(track);
  };
}

export const SCENES = {
  /** A forward dash from 6 m/s at a trooper 7 m ahead; F during the dash. */
  dash: async (h, pg) => {
    // Looking a little down at him, so the throw is in the picture.
    await pg.ev(() => { const { P, kp } = pg.here(); pg.put(0, 8, -0.1); kp.man(0, 1); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await h.sleep(250);
    await pg.sim('dash', true); await h.sleep(32); await pg.sim('dash', false);
    await h.sleep(32);
    await pg.tap('melee');
  },
  /** Run at the strip's thin cover, jump to vault, F on the way over: a trooper 1.5 m past the cover. */
  vault: async (h, pg) => {
    await pg.ev(() => { pg.put(-29.5, 23, 0); window.kp.man(-29.5, 16); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await pg.until(() => window.__op2.ctx.player.position.z < 19.6, 3, h);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await pg.until(() => window.__op2.ctx.player.state === 'vault', 1, h);
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(300);
    await pg.sim('forward', false);
  },
  /**
   * The vault kick in the open (owner, 2026-12-05: is he blasted clear?): the range's long 1.1 m panel (x -24 to -14, z 4 to
   * 4.5) vaulted from its -Z side toward +Z (a tall wall stands at z 0.3, 4 m off its -Z face: the run-up starts just past it), a trooper 1.5 m
   * past it with 20 m of open floor behind him, the look a little down at him.
   */
  vaultOpen: async (h, pg) => {
    await pg.ev(() => { pg.put(-19, 0.9, -0.12, Math.PI); window.kp.man(-19, 6.0); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await pg.until(() => window.__op2.ctx.player.position.z > 2.4, 3, h);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await pg.until(() => window.__op2.ctx.player.state === 'vault', 1, h);
    await pg.tap('melee');
    if (pg.strip) {
      // The strip's frames start now: let go of W 0.35 s of game time after the press, so the player stops on the landing
      // and the picture stays on him flying off (not on the far wall).
      await pg.ev(() => {
        const { ctx } = window.__op2;
        const t0 = ctx.time.elapsed;
        const step = () => (ctx.time.elapsed - t0 > 0.35 ? ctx.input.simulate('forward', false) : requestAnimationFrame(step));
        requestAnimationFrame(step);
      });
      return;
    }
    await h.sleep(300);
    await pg.sim('forward', false);
  },
  /** Run at the strip's 2 m block and mantle it, F on the way up: a trooper standing 0.6 m in from its lip. */
  ledge: async (h, pg) => {
    await pg.ev(() => { pg.put(-29.5, -8, 0); window.kp.man(-29.5, -13.6, 2); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await pg.until(() => window.__op2.ctx.player.position.z < -11.2, 3, h);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await pg.until(() => window.__op2.ctx.player.state === 'mantle', 1.5, h);
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(600);
    await pg.sim('forward', false);
  },
  /** A staggered trooper 4 m ahead: dash at him, F. */
  hop: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 8, 0); window.kp.man(0, 4); });
    await h.sleep(3000);
    await pg.ev(() => { window.kp.mark(); window.kp.men[0].stagger = 3; });
    await pg.sim('forward', true);
    await h.sleep(120);
    await pg.sim('dash', true); await h.sleep(32); await pg.sim('dash', false);
    await h.sleep(16);
    await pg.ev(() => { window.kp.men[0].stagger = 3; });
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(600);
    await pg.sim('forward', false);
  },
  /** Jump Jet fitted: jump, hold Space (the jet lights), F with a trooper 9 m ahead and below the look. */
  boost: async (h, pg) => {
    await pg.ev(() => { const P = window.__op2.ctx.player; pg.put(0, 10, -0.1); P.jumpJet = true; P.jetFuel = 3; window.kp.man(0, 1); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('jump', true);
    await h.sleep(450);
    await pg.ev(() => { const P = window.__op2.ctx.player; P.pitch = -0.32; });
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(500);
    await pg.sim('jump', false);
  },
  /**
   * Three troopers 6 m apart: jump, side kick the first, spring off, side kick the second, spring off, the third. The
   * presses after the first are made in the page (`autopilot`), each timed from the hit before it, so a strip shows them.
   */
  chain: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 12, 0); window.kp.man(0, 6); window.kp.man(0, 0); window.kp.man(0, -6); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await h.sleep(250);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await h.sleep(120);
    // After the first and the second hit: Space 0.05 s later (the spring off him), F 0.1 s after that (the next air kick).
    await pg.ev(() => window.kp.autopilot([[0, 0.05, 'jump'], [0, 0.15, 'melee'], [1, 0.05, 'jump'], [1, 0.15, 'melee']]));
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(2000);
    await pg.sim('forward', false);
  },
  /** Backpedalling (S), F with a trooper 1.6 m ahead (the ground knee steps in), then F with W 0.13 s after its hit. */
  knee: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, 0); window.kp.man(0, 4.4); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('back', true);
    await h.sleep(150);
    // 0.13 s of game time after the knee's hit, W held: the early Sparta kick.
    await pg.ev(() => window.kp.autopilot([[0, 0.13, 'melee', 'forward']]));
    await pg.tap('melee');
    await pg.sim('back', false);
    if (pg.strip) return;
    await h.sleep(1500);
  },
  /** A trooper 1.4 m in front: a backward dash (S + Shift) and F at once. */
  backdash: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, 0); window.kp.man(0, 4.6); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('back', true);
    await h.sleep(32);
    // Shift and F together, as a player does it: the dash goes, the kick plants it.
    await pg.sim('dash', true); await h.sleep(16);
    await pg.tap('melee');
    await pg.sim('dash', false);
    await pg.sim('back', false);
    await h.sleep(600);
  },
  /** Two Sparta kicks on two troopers, one from a stand at run speed (12.5) and one at 28 m/s; where each body ends up. */
  speed: async (h, pg) => {
    // Each man stands where the boot is at the hit from that speed (1.6 m + the ground covered by `impactAt`).
    await pg.ev(() => { pg.put(-8, 6, 0); window.kp.man(-8, 6 - 2.7); window.kp.man(8, 6 - 4.1); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    for (const [x, v] of [[-8, 12.5], [8, 28]]) {
      await pg.ev(px => { window.__op2.ctx.player.teleport(new window.kp.V(px, 0.1, 6), 0); }, x);
      await h.sleep(250);
      await pg.sim('forward', true);
      await pg.ev(sp => {
        const P = window.__op2.ctx.player;
        P.velocity.set(0, 0, -sp);
        window.__op2.ctx.input.simulate('melee', true);
      }, v);
      await h.sleep(16);
      await pg.sim('melee', false);
      await pg.sim('forward', false);
      await h.sleep(1600);
    }
  },
  /**
   * One Sparta kick at `KP_SPEED` m/s (12.5 run speed, or 28) on one trooper in the open lane down x = 0, standing where
   * the boot is at the hit (K1's numbers: 2.7 m ahead at 12.5, 4.1 at 28). How far his body goes.
   */
  speedRun: async (h, pg) => {
    const v = Number(process.env.KP_SPEED ?? 12.5);
    await pg.ev(sp => { window.pg.put(0, 12, 0); window.kp.man(0, 12 - (sp > 20 ? 4.1 : 2.7)); }, v);
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await pg.ev(sp => {
      window.__op2.ctx.player.velocity.set(0, 0, -sp);
      window.__op2.ctx.input.simulate('melee', true);
    }, v);
    await h.sleep(16);
    await pg.sim('melee', false);
    await pg.sim('forward', false);
    if (pg.strip) return;
    await h.sleep(1600);
  },
  /** Run, slide at a trooper 12 m ahead, F at 3.2 m: is he kept in front of the slide (C24)? */
  tackle: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 10, 0); window.kp.man(0, -2); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await h.sleep(500);
    await pg.sim('slide', true);
    await pg.until(() => window.__op2.ctx.player.position.z < -2 + 3.2, 2, h);
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(900);
    await pg.sim('slide', false);
    await pg.sim('forward', false);
  },
  /** A Sparta kick on a trooper 3.3 m off the room's east wall, from 1.5 m, facing the wall (+X). */
  splat: async (h, pg) => {
    await pg.ev(() => {
      const kp = window.kp;
      const r = window.__op2.ctx.physics.raycast(new kp.V(20, 1, 0), new kp.V(1, 0, 0), 30);
      const wall = r ? r.distance + 20 : 31;
      kp.wallX = wall;
      kp.man(wall - 3.3, 0);
      window.pg.put(wall - 4.8, 0, 0, -Math.PI / 2);
    });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(1500);
  },
  /** Jump, W held, F: the flying side kick on a trooper 5 m ahead with three more 4, 4.8 and 5.6 m behind him. */
  bowl: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 10, 0); const kp = window.kp; kp.man(0, 5); kp.man(-0.25, 1); kp.man(0, 0.2); kp.man(0.25, -0.6); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await h.sleep(200);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await h.sleep(120);
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(600);
    await pg.sim('forward', false);
    await h.sleep(1200);
  },
  /** As `knee`, but the early second press holds D: the roundhouse throws him sideways. */
  kneeRound: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, 0); window.kp.man(0, 4.4); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('back', true);
    await h.sleep(150);
    await pg.ev(() => window.kp.autopilot([[0, 0.13, 'melee', 'right']]));
    await pg.tap('melee');
    await pg.sim('back', false);
    if (pg.strip) return;
    await h.sleep(1500);
  },
  /** Jump, S held, F: the flying knee pops a trooper; Space, a flick round, then W + F: the side kick on a man in the air. */
  juggle: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 7, 0); window.kp.man(0, 4.6); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await h.sleep(120);
    await pg.sim('forward', false);
    await pg.sim('jump', true); await h.sleep(32); await pg.sim('jump', false);
    await h.sleep(60);
    // The knee carries the player on past him (kicks keep your speed): Space with W 0.06 s after its hit (the bounce, on
    // and away), a flick round to face him, then W + F after the knee's 0.38 s and its cooldown: the side kick in the air.
    await pg.ev(() => window.kp.autopilot([[0, 0.06, 'jump', 'forward'], [0, 0.33, 'flick'], [0, 0.36, 'melee', 'forward']]));
    await pg.sim('back', true);
    await pg.tap('melee');
    await pg.sim('back', false);
    if (pg.strip) return;
    await h.sleep(1800);
  },
  /** A trooper shot dead and left to settle, then a Sparta kick from 1.5 m. */
  corpse: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6.5, 0); window.kp.man(0, 5); });
    await h.sleep(2500);
    await pg.ev(() => {
      const { ctx } = window.__op2;
      const v = window.kp.men[0];
      ctx.enemies.applyDamage(v, { amount: 5000, type: 'bullet', point: v.center.clone(), dir: new window.kp.V(0, 0, -1), force: 10, source: 'test', region: 'chest', bone: 2 });
    });
    await h.sleep(2500);
    await pg.ev(() => { const kp = window.kp; kp.corpseOf = 0; kp.mark(); });
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(1800);
  },
  /** The same dead trooper, met by a flying side kick: jump from 4 m, W held, F. */
  corpseSide: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 12, 0); window.kp.man(0, 5); });
    await h.sleep(2500);
    await pg.ev(() => {
      const { ctx } = window.__op2;
      const v = window.kp.men[0];
      ctx.enemies.applyDamage(v, { amount: 5000, type: 'bullet', point: v.center.clone(), dir: new window.kp.V(0, 0, -1), force: 10, source: 'test', region: 'chest', bone: 2 });
    });
    await h.sleep(2500);
    await pg.ev(() => { const kp = window.kp; kp.corpseOf = 0; kp.mark(); });
    await pg.sim('forward', true);
    // Jump 4.5 m short of him and kick at once, so the boot's hit (0.1 s on) comes with him still ahead and close below.
    await pg.until(() => window.__op2.ctx.player.position.z < 5 + 4.5, 3, h);
    await pg.sim('jump', true); await h.sleep(16); await pg.sim('jump', false);
    await pg.tap('melee');
    if (pg.strip) return;
    await h.sleep(600);
    await pg.sim('forward', false);
    await h.sleep(1200);
  },
};

/** The numbers each scene's finish line asks for, from the recorder (plan 4.8, K1). */
function measure([name, withLog]) {
  const kp = window.kp;
  const log = kp.log;
  const first = kp.hits[0] ?? null;
  const at = t => log.reduce((b, r) => (Math.abs(r.t - t) < Math.abs(b.t - t) ? r : b), log[0]);
  const flat = (a, b) => Math.hypot(a[0] - b.x, a[2] - b.z);
  const base = { hits: kp.hits, kills: kp.kills, refills: kp.refills, contacts: kp.contacts, gore: kp.gore };
  if (!log.length) return base;
  const end = log[log.length - 1];
  const manMoved = (i, row = end) => +Math.hypot(row.men[i][0] - kp.m0[i].x, row.men[i][2] - kp.m0[i].z).toFixed(2);
  const moves = [...new Set(log.map(r => r.kick).filter(Boolean))];
  const out = { ...base, moves };
  // The frame the kick began: where the player was, how fast, and how far each trooper's middle was (flat).
  const k0 = log.find(r => r.kick);
  if (k0) out.atPress = { t: k0.t, state: k0.state, speed: k0.speed, z: k0.z, men: k0.men.map(m => +Math.hypot(m[0] - k0.x, m[2] - k0.z).toFixed(2)) };
  if (withLog) out.log = log.filter((_, i) => i % 3 === 0).map(r => [r.t, r.state, r.kick, r.z, r.speed, r.men[0]?.[2], r.men[0]?.[1]]);
  if (first) {
    const h = at(first.t);
    const after = at(first.t + 0.05);
    out.atHit = { t: first.t, speed: h.speed, speedAfter: after.speed, dash: h.dash, dashAfter: after.dash, fuel: h.fuel, fuelAfter: after.fuel, state: h.state };
  }
  out.manMoved = kp.men.map((_, i) => manMoved(i));
  out.manY = kp.men.map((_, i) => ({ start: +kp.m0[i].y.toFixed(2), end: end.men[i][1], low: Math.min(...log.map(r => r.men[i][1])), high: Math.max(...log.map(r => r.men[i][1])) }));
  out.player = { from: kp.p0.toArray().map(n => +n.toFixed(2)), to: [end.x, end.y, end.z], speedEnd: end.speed };
  if (name === 'chain' && kp.hits.length) {
    const t1 = kp.hits[0].t;
    const tl = kp.hits[kp.hits.length - 1].t;
    out.chain = { men: [...new Set(kp.hits.map(x => x.man))], first: t1, last: tl, groundedBetween: log.some(r => r.t > t1 && r.t < tl && r.grounded), springs: kp.jumps.filter(j => j.enemy).length };
  }
  if (name === 'tackle' && first) {
    // Along the slide: his middle minus the player's feet, from the hit for 1 s. Above 0 = he is ahead of the player.
    const d0 = at(first.t);
    const dir = [d0.x - kp.p0.x, d0.z - kp.p0.z];
    const len = Math.hypot(dir[0], dir[1]) || 1;
    const along = r => ((r.men[0][0] - r.x) * dir[0] + (r.men[0][2] - r.z) * dir[1]) / len;
    const rows = log.filter(r => r.t >= first.t && r.t <= first.t + 1);
    out.tackle = { least: +Math.min(...rows.map(along)).toFixed(2), atHit: +along(d0).toFixed(2), after1s: +along(rows[rows.length - 1]).toFixed(2), slideSpeedAfter: at(first.t + 0.05).speed };
  }
  if ((name === 'dash' || name === 'vault' || name === 'vaultOpen') && first) {
    // Clear of him (owner, 2026-12-05): the least flat distance from the player to his chest through 0.5 s from the hit (the
    // dash) or from the landing (the vault), and for the vault how far past the landing spot he is when the feet touch down.
    const gapFrom = t0 => {
      const rows = log.filter(r => r.t >= t0 && r.t <= t0 + 0.5);
      return rows.length ? +Math.min(...rows.map(r => Math.hypot(r.men[0][0] - r.x, r.men[0][2] - r.z))).toFixed(2) : null;
    };
    out.clear = { hitT: first.t, leastGapAfterHit: gapFrom(first.t), playerSpeedAtHit: at(first.t).speed, playerSpeedAfter: at(first.t + 0.1).speed };
    if (name === 'vault' || name === 'vaultOpen') {
      const land = log.find(r => r.t > first.t && r.grounded && r.state !== 'vault');
      if (land) {
        const dir = [land.x - kp.p0.x, land.z - kp.p0.z];
        const len = Math.hypot(dir[0], dir[1]) || 1;
        out.clear.landT = land.t;
        out.clear.manPastLanding = +(((land.men[0][0] - land.x) * dir[0] + (land.men[0][2] - land.z) * dir[1]) / len).toFixed(2);
        out.clear.leastGapAfterLanding = gapFrom(land.t);
      }
    }
  }
  if ((name === 'knee' || name === 'kneeRound') && first) {
    const h = at(first.t);
    out.knee = { playerZ: { press: kp.p0.z, atHit: h.z }, manPeak: +(Math.max(...log.map(r => r.men[0][1])) - kp.m0[0].y).toFixed(2), second: kp.hits[1] ?? null };
  }
  // Where each body came to rest (flat metres from where it stood, along the press's look and sideways), the flight tracker's
  // counts, and wall holds.
  const fl = window.__op2.ctx.weapons.kicker?.flight;
  if (fl) out.flight = { ...fl.stats };
  out.bodies = kp.men.map((e, i) => {
    const m0 = kp.m0[i];
    const r = end.men[i];
    return { alive: e.alive, downed: !!e.downed, moved: manMoved(i), dx: +(r[0] - m0.x).toFixed(2), dz: +(r[2] - m0.z).toFixed(2), peakY: +(Math.max(...log.map(q => q.men[i][1])) - m0.y).toFixed(2), held: +(kp.held[i] ?? 0).toFixed(2) };
  });
  if (kp.wallX !== undefined) out.wallX = +kp.wallX.toFixed(2);
  if (kp.flyPeak) out.flyPeak = kp.flyPeak;
  if (kp.flyLog) out.flyLog = kp.flyLog.slice(0, 40);
  // The speed at the press, read back from the damage: 35 x scale (plan 3.1).
  if (name === 'speed' || name === 'speedRun') out.speed = kp.hits.map(x => ({ man: x.man, amount: x.amount, force: x.force, scale: +(x.amount / 35).toFixed(3), moved: manMoved(x.man) }));
  return out;
}

/** The page's helpers (`window.pg`) and the Node side's (`pg`) every scene is written against. `strip`: see `pg.strip`. */
export async function makePg(page, h, strip) {
  await page.evaluate(() => {
    window.pg = {
      here: () => ({ P: window.__op2.ctx.player, kp: window.kp }),
      put(x, z, pitch = 0, yaw = 0) {
        const P = window.__op2.ctx.player;
        P.teleport(new window.kp.V(x, window.kp.floorAt(x, z) + 0.1, z), yaw);
        P.pitch = pitch;
        P.dashCharges = 2;
      },
    };
  });
  return {
    /** A strip (no KICK_MEASURE): the trigger returns at the press, keys still held, and the frames show the rest. */
    strip,
    ev: (fn, arg) => page.evaluate(`(${fn.toString()})(${JSON.stringify(arg ?? null)})`.replace(/\bpg\./g, 'window.pg.')),
    sim: (a, on) => page.evaluate(([x, o]) => window.__op2.ctx.input.simulate(x, o), [a, on]),
    tap: async a => {
      await page.evaluate(x => window.__op2.ctx.input.simulate(x, true), a);
      await h.sleep(16);
      await page.evaluate(x => window.__op2.ctx.input.simulate(x, false), a);
    },
    here: null,
    until: async (fn, seconds, hh, arg) => {
      if (arg !== undefined) await page.evaluate(i => { window.kp.chainNext = i; }, arg);
      for (let t = 0; t < seconds * 1000; t += 16) {
        if (await page.evaluate(fn)) return true;
        await hh.sleep(16);
      }
      return false;
    },
  };
}

export const KEYS_HELD = KEYS;

export default async function kickParkour(page, h) {
  const name = process.env.KICK ?? 'dash';
  const scene = SCENES[name];
  if (!scene) throw new Error(`KICK must be one of ${Object.keys(SCENES).join(', ')}`);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(n => { window.kpHealth = n; }, Number(process.env.KICK_HEALTH ?? 0));
  await page.evaluate(prelude);
  const pg = await makePg(page, h, !process.env.KICK_MEASURE);
  await scene(h, pg);
  if (pg.strip) return { name };
  for (const k of KEYS) await pg.sim(k, false);
  if (process.env.KICK_MEASURE) {
    await h.sleep(1200);
    return { name, ...(await page.evaluate(measure, [name, !!process.env.KICK_LOG])) };
  }
  return { name };
}
