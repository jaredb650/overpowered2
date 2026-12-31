// The owner's reel of every kick (docs/proposals/kick-parkour.md 9.3, R1): a tools/clip.mjs script (video with the game's own
// sound), one chapter a run. On the Test Range, live troopers with their AI off, first person. Each scene opens on a title card
// drawn by this script over the page (not game code) while its troopers settle, then plays with a caption in the corner; after
// the last kick the view eases round to keep the kicked man in the picture while he flies. The scenes are kick-parkour.mjs's
// where it has one (`SCENES`), and this file's own for the rest.
//
//   REEL=1 node <main checkout>/tools/clip.mjs --port <yours> --url "/?map=range" --script tools/scripts/kick-reel.mjs \
//     --seconds 1 --w 1440 --h 900 --dpr 2 --timeout 900 --out tools/out/review/kicks-final/reel-1.mp4
//
// REEL = 1 (ground), 2 (air), 3 (wall and parkour), 4 (bodies, kills and the burst), kgKnee / kgWall / kgDive / kgSide / kgDash (kill gore, 2026-12-06), live (the flying side kick on a live
// trooper, 2026-12-06), look (every kick redone 2026-12-31), chain (the kick chain, 2026-12-31). REEL_ONLY=<name,...> plays some scenes of
// the chapter. --seconds 1 makes the clip exactly as long as the chapter (clip.mjs records until `during` returns).
// `during` returns, per scene, when it started (seconds into the chapter), its hits, kills and burst count.
import { SCENES, makePg, prelude, KEYS_HELD } from './kick-parkour.mjs';
import { ROUTES, drive } from './kick-chain.mjs';

/** Seconds a scene's troopers settle behind its card (kick-parkour.mjs waits 3 s; 1.6 is enough for a man to stop stumbling). */
const SETTLE_MS = 1600;
/** Seconds of play kept after a scene's last step, the view on the kicked man. */
const AFTER_MS = 1700;

/** This file's own scenes, written against kick-parkour.mjs's helpers (`pg`). Each calls `kp.mark()` when its action starts. */
const OWN = {
  /** Standing, W: the Sparta kick on a trooper 1.6 m ahead. */
  sparta: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.12); window.kp.man(0, 4.4); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.tap('melee');
  },
  /** Standing, D + F: the roundhouse on a trooper ahead and a little right. */
  roundhouse: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.12); window.kp.man(0.7, 4.4); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('right', true);
    await pg.tap('melee');
    await h.sleep(60);
    await pg.sim('right', false);
  },
  /** Crouched (C held), D + F: the leg sweep on a trooper ahead-right; he pops up. */
  sweep: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.16); window.kp.man(1.0, 4.0); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('slide', true);
    await h.sleep(300);
    await pg.sim('right', true);
    await pg.tap('melee');
    await h.sleep(80);
    await pg.sim('right', false);
    await h.sleep(500);
    await pg.sim('slide', false);
  },
  /** The leg sweep looked down at (2026-12-06): his feet go out from under him and he falls where he stood. */
  sweepFeet: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.42); window.kp.man(1.0, 4.0); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('slide', true);
    await h.sleep(300);
    await pg.sim('right', true);
    await pg.tap('melee');
    await h.sleep(80);
    await pg.sim('right', false);
    await h.sleep(700);
    await pg.sim('slide', false);
  },
  /**
   * The ledge kick hooking him at the lip, seen from the top (2026-12-06): W is let go at the press so the player stays on the
   * block, and the view may look steeply down after him as he trips off the edge.
   */
  ledgeFeet: async (h, pg) => {
    await pg.ev(() => { pg.put(-29.5, -8, 0); window.kp.man(-29.5, -13.6, 2); window.reel.pitchMin = -1.1; });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('forward', true);
    await pg.until(() => window.__op2.ctx.player.position.z < -11.2, 3, h);
    await pg.tap('jump');
    await pg.until(() => window.__op2.ctx.player.state === 'mantle', 1.5, h);
    await pg.tap('melee');
    await pg.sim('forward', false);
    await h.sleep(900);
  },
  /** Jump, no keys, F: the dive kick on a trooper 4.5 m ahead. */
  dive: async (h, pg) => air(h, pg, null, 4.5, -0.1),
  /** Jump, W held, F: the flying side kick on a trooper 8 m ahead. */
  side: async (h, pg) => air(h, pg, 'forward', 8, -0.08),
  /** Jump, S held, F: the flying knee on a trooper 2.6 m ahead; he is blasted backward (and the impact burst). */
  airKnee: async (h, pg) => air(h, pg, 'back', 2.6, -0.1),
  /** Jump, D held, F: the tornado on a trooper ahead and right, the body carried right as the boot sweeps. */
  tornado: async (h, pg) => air(h, pg, 'right', 2.2, -0.1, 1.4),
  /** Running the corridor's west wall (the newly lit one), F with a trooper out in the corridor ahead: the homing wall kick. */
  wallrun: async (h, pg) => wall(h, pg, 'wallrun', true),
  /** The same run with nobody in reach: F springs you off the wall. */
  wallEmpty: async (h, pg) => wall(h, pg, 'wallrun', false),
  /** Climbing the room's east wall, a trooper behind you: F turns and kicks him. */
  climb: async (h, pg) => wall(h, pg, 'climb', true),
  /** Clinging to the east wall with nobody near: F springs you off it. */
  cling: async (h, pg) => wall(h, pg, 'cling', false),
  /** A Sparta kick that kills (the trooper on 20 health): the kicker's kill sound over the hit, the red marker, his grunt. */
  killSparta: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.12); const e = window.kp.man(0, 4.4); e.health = 20; });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.tap('melee');
  },
  /**
   * The juggle (C14): the ground knee (S + F) pops him up, a jump 0.45 s after its hit, then W + F 0.13 s later in the air: the flying side
   * kick on a man in the air (JUGGLE), x1.5. (The flying knee blasts a man away now, so it no longer starts one.)
   */
  juggleKnee: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6, -0.05); window.kp.man(0, 4.4); });
    await h.sleep(3000);
    await pg.ev(() => window.kp.mark());
    await pg.sim('back', true);
    await h.sleep(150);
    await pg.ev(() => window.kp.autopilot([[0, Number(window.reelJump ?? 0.45), 'jump'], [0, Number(window.reelKick ?? 0.58), 'melee', 'forward']]));
    await pg.tap('melee');
    await pg.sim('back', false);
    await h.sleep(1200);
  },
  /** A trooper shot dead (his health and 50 more to the chest, so a whole body, not a gibbed one) lying 2 m ahead, looked down at: a Sparta kick throws it. */
  deadKick: async (h, pg) => {
    await pg.ev(() => { pg.put(0, 6.6, -0.32); window.kp.man(0, 4.4); });
    await h.sleep(1200);
    await pg.ev(() => {
      const { ctx } = window.__op2;
      const v = window.kp.men[0];
      ctx.enemies.applyDamage(v, { amount: v.health + 50, type: 'bullet', point: v.center.clone(), dir: new window.kp.V(0, 0, -1), force: 10, source: 'test', region: 'chest', bone: 2 });
    });
    await h.sleep(2500);
    await pg.ev(() => { const kp = window.kp; kp.corpseOf = 0; kp.mark(); });
    await pg.sim('forward', true);
    await h.sleep(260);
    await pg.sim('forward', false);
    await pg.tap('melee');
  },
  /** A flying knee that kills: the burst, the kill sound, the grunt, the body blasted back. */
  killKnee: async (h, pg) => air(h, pg, 'back', 2.6, -0.1, 0, 20),
  /** A dive kick that kills. */
  killDive: async (h, pg) => air(h, pg, null, 4.5, -0.1, 0, 20),
  /** A flying side kick that kills (kill gore, 2026-12-06). */
  killSide: async (h, pg) => air(h, pg, 'forward', 8, -0.08, 0, 20),
  /** A flying knee that kills a trooper 3.8 m off the room's east wall, facing it: the body flies into the wall and bursts. */
  killKneeWall: async (h, pg) => {
    await pg.ev(() => {
      const kp = window.kp;
      const r = window.__op2.ctx.physics.raycast(new kp.V(20, 1, 0), new kp.V(1, 0, 0), 30);
      const wall = r ? r.distance + 20 : 31;
      kp.wallX = wall;
      const e = kp.man(wall - 3.8, 0);
      e.health = 20;
      window.pg.put(wall - 6.4, 0, -0.1, -Math.PI / 2);
    });
    await h.sleep(3000);
    await pg.ev(() => {
      window.kp.mark();
      const P = window.__op2.ctx.player;
      P.launch(new P.velocity.constructor(0, 6.5, 0));
    });
    await h.sleep(160);
    await pg.sim('back', true);
    await pg.tap('melee');
    await h.sleep(250);
    await pg.sim('back', false);
  },
  /**
   * The free launches, side by side (2026-12-06): from the same spot and the same standing jump, F at the top of it, first with
   * no keys (the dive kick's lurch), then with W (the flying side kick's burst and brake). Each one's press-to-landing
   * distance and fastest flat speed go in `window.reel.launches` and on the caption.
   */
  freeLaunch: async (h, pg) => {
    const one = async (key, label) => {
      await pg.ev(() => { pg.put(0, 14, -0.05); });
      await h.sleep(700);
      await pg.ev(l => {
        const { ctx } = window.__op2;
        const P = ctx.player;
        window.kp.mark();
        P.launch(new P.velocity.constructor(0, 9.5, 0));
        const R = window.reel;
        R.launch = { label: l, z0: null, peak: 0, t0: 0, done: false };
        const watch = () => {
          const L = R.launch;
          if (!L || L.done) return;
          if (L.z0 !== null) {
            L.peak = Math.max(L.peak, Math.hypot(P.velocity.x, P.velocity.z));
            if (P.grounded) {
              L.done = true;
              L.metres = +(L.z0 - P.position.z).toFixed(2);
              L.seconds = +(ctx.time.elapsed - L.t0).toFixed(3);
              L.peak = +L.peak.toFixed(1);
              (R.launches ??= []).push({ label: L.label, metres: L.metres, seconds: L.seconds, peak: L.peak });
              document.getElementById('reel-cap').textContent = R.launches.map(x => `${x.label}: ${x.metres} m`).join('   ·   ');
              return;
            }
          }
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      }, label);
      // The top of the jump (9.5 m/s up at 32 m/s²: 0.30 s).
      await h.sleep(290);
      await pg.ev(() => { const P = window.__op2.ctx.player; const L = window.reel.launch; L.z0 = P.position.z; L.t0 = window.__op2.ctx.time.elapsed; });
      if (key) await pg.sim(key, true);
      await pg.tap('melee');
      await h.sleep(900);
      if (key) await pg.sim(key, false);
    };
    await one(null, 'Dive kick');
    await one('forward', 'Flying side kick');
  },
};

/** An air kick: a trooper `far` ahead (and `side` right), a jump (6.5 m/s up), then the key and F 0.16 s later. */
async function air(h, pg, key, far, pitch, side = 0, health = 0) {
  await pg.ev(a => {
    pg.put(0, 8, a.pitch);
    const e = window.kp.man(a.side, 8 - a.far);
    if (a.health > 0) e.health = a.health;
  }, { far, pitch, side, health });
  await h.sleep(3000);
  await pg.ev(() => {
    window.kp.mark();
    const P = window.__op2.ctx.player;
    P.launch(new P.velocity.constructor(0, 6.5, 0));
  });
  await h.sleep(160);
  if (key) await pg.sim(key, true);
  await pg.tap('melee');
  await h.sleep(250);
  if (key) await pg.sim(key, false);
}

/** The wall kicks (tools/scripts/wall-kicks.mjs's spots): off a run in the lit corridor, or off a climb or a cling on the east wall. */
async function wall(h, pg, kind, withMan) {
  const SPOT = {
    wallrun: { place: [-30.6, 4.7, 0, 0], look: 0.32, until: 'wallrun', after: 120, man: { abs: [-29.2, -6.5] } },
    climb: { place: [30.4, 0, 0.15, -Math.PI / 2], until: 'climb', after: 100, man: { out: 5, side: 1.6 } },
    cling: { place: [30.4, 0, 0, -Math.PI / 2], until: 'cling', after: 150, man: null },
  }[kind];
  await pg.ev(s => {
    window.pg.put(s.place[0], s.place[1], s.place[2], s.place[3]);
    if (s.man?.abs && s.withMan) window.kp.man(s.man.abs[0], s.man.abs[1]);
  }, { ...SPOT, withMan });
  await h.sleep(3000);
  await pg.ev(() => window.kp.mark());
  await pg.sim('forward', true);
  if (kind === 'wallrun') {
    await h.sleep(200);
    await pg.ev(y => { window.__op2.ctx.player.yaw += y; }, SPOT.look);
    await h.sleep(50);
  } else await h.sleep(100);
  await pg.tap('jump');
  await pg.until(`window.__op2.ctx.player.state === ${JSON.stringify(SPOT.until)}`, 2.5, h);
  await h.sleep(SPOT.after);
  if (withMan && SPOT.man && !SPOT.man.abs) {
    // Out from the wall and to the side of where the climb has got to.
    await pg.ev(m => {
      const { ctx } = window.__op2;
      const P = ctx.player;
      const V = window.kp.V;
      const n = new V();
      P.wallOut?.(n);
      const fwd = P.forward.clone().setY(0).normalize();
      const right = new V(-fwd.z, 0, fwd.x);
      const at = new V(P.position.x, 0, P.position.z).addScaledVector(n, m.out).addScaledVector(right, m.side);
      window.kp.man(at.x, at.z);
    }, SPOT.man);
  }
  await pg.tap('melee');
  await pg.sim('forward', false);
}

/** A route of the kick chain (kick-chain.mjs), played by its own driver. */
const chain = (name, ms = 2600) => async (h, pg) => {
  const route = ROUTES[name];
  await pg.ev(w => { const W = window.__op2.ctx.weapons; if (w) W.give(w); W.switchTo(w ?? 'smg'); }, route.weapon ?? null);
  await pg.ev(men => { window.pg.put(0, 6, -0.08); for (const [x, z] of men) window.kp.man(x, z); }, route.men);
  await h.sleep(3000);
  await pg.ev(() => window.kp.mark());
  await pg.ev(drive, route);
  await h.sleep(ms > 2400 ? 2400 : ms);
};
for (const name of Object.keys(ROUTES)) OWN[`chain:${name}`] = chain(name);

const CHAPTERS = {
  look: { name: 'The new look', scenes: [
    ['sparta', 'Sparta kick'],
    ['dive', 'Dive kick'],
    ['roundhouse', 'Roundhouse (D + F)'],
    ['tornado', 'Tornado (jump, D + F)'],
    ['dash', 'Dash kick'],
    ['tackle', 'Slide tackle'],
    ['vaultOpen', 'Vault kick'],
  ] },
  chain: { name: 'Kick chains', scenes: [
    ['chain:lift', 'Keep him up: S+F, A+F, D+F, A+F, then F'],
    ['chain:chase', 'Run him down: F, F, F'],
    ['chain:crowd', 'Next man: F, A+F, D+F'],
    ['chain:spin', 'Spinning finish: S+F, A+F, W+F'],
    ['chain:kneeSolo', 'Flying knee on its own: no slow motion'],
    ['chain:knee', 'Flying knee in a chain, gun out: quick slow motion, then gone'],
    ['chain:kneeBlade', 'Flying knee in a chain, katana out: the prompt'],
  ] },
  1: { name: 'Ground', scenes: [
    ['sparta', 'Sparta kick'],
    ['knee', 'Ground knee, then a Sparta kick: LAUNCH'],
    ['kneeRound', 'Ground knee, then a roundhouse: LAUNCH'],
    ['roundhouse', 'Roundhouse (D + F)'],
    ['backdash', 'Back kick off a backward dash'],
    ['sweep', 'Leg sweep (crouch + D + F): he pops up'],
    ['tackle', 'Slide tackle: thrown on ahead of the slide'],
    ['hop', 'Hop over a stunned man (dash + F)'],
  ] },
  2: { name: 'Air', scenes: [
    ['dive', 'Dive kick'],
    ['side', 'Flying side kick (W + F)'],
    ['airKnee', 'Flying knee (S + F): the backward blast and the impact burst'],
    ['tornado', 'Tornado (D + F)'],
    ['boost', 'Boost kick (Jump Jet, Space held, F)'],
    ['chain', 'Spring-off chain: kick, jump off him, kick, across 3 men'],
  ] },
  3: { name: 'Wall and parkour', scenes: [
    ['wallrun', 'Wall-run kick on a man (lit corridor)'],
    ['wallEmpty', 'Wall-run kick with nobody near: the spring off the wall'],
    ['climb', 'Climb kick: the man behind you'],
    ['cling', 'Cling kick with nobody near: the spring off'],
    ['dash', 'Dash kick'],
    ['vaultOpen', 'Vault kick'],
    ['ledge', 'Ledge kick'],
  ] },
  4: { name: 'Bodies, kills and the burst', scenes: [
    ['splat', 'Wall splat: he sticks, then slides'],
    ['bowl', 'Body bowling: a flying side kick into a file of three', 0],
    ['deadKick', 'A dead body, Sparta-kicked: it flies'],
    ['juggleKnee', 'The juggle: ground knee pops him, jump, side kick in the air: JUGGLE'],
    ['killSparta', 'Kick kill: the kill sound, the red marker, his grunt'],
    ['killKnee', 'Flying knee kill: the burst, the kill sound, his grunt'],
    ['killDive', 'Dive kick kill'],
  ] },
  feet: { name: 'Feet kicked out from under him', scenes: [
    ['sweepFeet', 'Leg sweep (crouch + D + F): his feet go out, he falls where he stood'],
    ['ledgeFeet', 'Ledge kick hooking him at the lip: feet out, off the edge'],
  ] },
  // Kill gore (owner, 2026-12-06): a flying kick that kills tears the man apart; the flying knee launches comically hard.
  kgKnee: { name: 'Flying knee kills, open floor', scenes: [
    ['killKnee', 'Flying knee kill: launched at 43 m/s, chest punched through', 400, 'chest'],
    ['killKnee', 'Flying knee kill: head bursts', 400, 'head'],
    ['killKnee', 'Flying knee kill: limbs torn off', 400, 'limbs'],
    ['killKnee', 'Flying knee kill: a limb and the chest', 400, 'mix'],
  ] },
  kgWall: { name: 'Flying knee kills into a wall', scenes: [
    ['killKneeWall', 'Flying knee kill into the wall: the wall gibs him'],
    ['killKneeWall', 'Flying knee kill into the wall (again)', 400, 'limbs'],
  ] },
  kgDive: { name: 'Dive kick kills', scenes: [
    ['killDive', 'Dive kick kill: head bursts', 400, 'head'],
    ['killDive', 'Dive kick kill: chest punched through', 400, 'chest'],
  ] },
  kgSide: { name: 'Flying side kick: kills and the free launch', scenes: [
    ['killSide', 'Flying side kick kill: limbs torn off', 400, 'limbs'],
    ['killSide', 'Flying side kick kill: the roll'],
    ['freeLaunch', 'Free launch from the top of a jump: dive kick, then side kick'],
  ] },
  kgDash: { name: 'Dash and boost kick kills', scenes: [
    ['dash', 'Dash kick kill: limbs torn off', 1, 'limbs'],
    ['dash', 'Dash kick kill: head bursts', 1, 'head'],
    ['boost', 'Boost kick kill (Jump Jet): the roll', 1],
  ] },
  live: { name: 'Flying side kick on a live trooper', scenes: [
    ['side', 'Flying side kick: a live trooper (400 health), open floor'],
    ['bowl', 'Flying side kick from a run-in: a live trooper into a file of three', 400],
  ] },
};

/** The scene a chapter row names: this file's own, else kick-parkour.mjs's. */
const sceneOf = (_chapter, key) => OWN[key] ?? SCENES[key];

/** In the page: the title card, the corner caption, the per-scene reset and the follow camera. */
function install() {
  const { ctx } = window.__op2;
  const css = document.createElement('style');
  css.textContent = `
    #reel-card { position: fixed; inset: 0; z-index: 99999; display: none; align-items: center; justify-content: center;
      flex-direction: column; background: #070b10; color: #e8eef4; font: 600 44px/1.2 system-ui, sans-serif; letter-spacing: 0.02em; }
    #reel-card small { font: 500 22px system-ui, sans-serif; color: #8fa3b5; margin-bottom: 14px; text-transform: uppercase; letter-spacing: 0.2em; }
    #reel-cap { position: fixed; left: 28px; bottom: 26px; z-index: 99998; display: none; padding: 8px 14px; background: rgba(5,9,14,0.72);
      color: #e8eef4; font: 600 22px system-ui, sans-serif; border-left: 4px solid #7fb4e8; }
    /* The Test Range's numbers under the crosshair (lab/overlay.ts): not for the reel. */
    .lab-aim, .lab-hint { display: none !important; }`;
  document.head.appendChild(css);
  const card = document.createElement('div');
  card.id = 'reel-card';
  const cap = document.createElement('div');
  cap.id = 'reel-cap';
  document.body.append(card, cap);
  const P = ctx.player;
  const kp = window.kp;
  const R = window.reel = { following: false, followFrom: 0, bursts: 0, sounds: {} };
  // Count the kick-kill sounds the scene played (the game's calls; this only counts them).
  const play = ctx.audio.play.bind(ctx.audio);
  ctx.audio.play = (id, o) => { if (id === 'kick_kill' || id === 'kick_kill_grunt') R.sounds[id] = (R.sounds[id] ?? 0) + 1; return play(id, o); };
  // Count the bursts the scene drew (the fx call is the game's; this only counts it).
  const burst = ctx.fx.kickBurst?.bind(ctx.fx);
  if (burst) ctx.fx.kickBurst = (...a) => { const ok = burst(...a); if (ok) R.bursts++; return ok; };
  // The card goes when the scene's action starts (`kp.mark`).
  const mark = kp.mark;
  kp.mark = () => { card.style.display = 'none'; cap.style.display = 'block'; R.followFrom = ctx.time.elapsed; mark(); };
  R.begin = (chapter, title) => {
    for (const k of ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide', 'melee']) ctx.input.simulate(k, false);
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    kp.men.length = 0; kp.hits.length = 0; kp.kills.length = 0; kp.corpse.length = 0; kp.held.length = 0; kp.jumps.length = 0;
    kp.gore.length = 0; kp.log.length = 0; kp.corpseOf = undefined; kp.wallX = undefined;
    P.velocity.set(0, 0, 0);
    P.health = P.maxHealth;
    P.jumpJet = false;
    P.dashCharges = 2;
    ctx.camera.setZoom?.(null);
    R.bursts = 0;
    R.sounds = {};
    R.pitchMin = undefined;
    R.following = false;
    card.innerHTML = `<small>${chapter}</small>${title}`;
    card.style.display = 'flex';
    cap.textContent = title;
    cap.style.display = 'none';
  };
  R.end = () => { cap.style.display = 'none'; R.following = false; ctx.camera.setZoom?.(null); };
  // After the last kick: ease the view round to the man last struck, so he stays in the picture while he flies.
  const follow = () => {
    requestAnimationFrame(follow);
    if (!R.following || !kp.hits.length) return;
    const kicker = ctx.weapons.kicker;
    if (kicker?.active) return;
    const last = kp.hits[kp.hits.length - 1];
    if (ctx.time.elapsed - (kp.t0 + last.t) < 0.25) return;
    const e = kp.men[last.man];
    if (!e) return;
    const c = kp.chest(e);
    const dx = c.x - P.eye.x, dy = c.y - P.eye.y, dz = c.z - P.eye.z;
    const flat = Math.hypot(dx, dz);
    if (flat < 0.8 && !(R.pitchMin < -0.45)) return;
    const yaw = Math.atan2(-dx, -dz);
    let dyaw = yaw - P.yaw;
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    // A little down toward him, never steeply.
    const pitch = Math.max(R.pitchMin ?? -0.45, Math.min(0.15, Math.atan2(dy, flat) - 0.04));
    const k = Math.min(1, ctx.time.realDt * 5);
    P.yaw += dyaw * k;
    P.pitch += (pitch - P.pitch) * k;
    // Far off, the view closes in on him (the camera's zoom, as a scope's), so he reads as big as at 6 m, down to 15 degrees.
    const dist = Math.hypot(flat, dy);
    const base = ctx.camera.baseFov ?? 90;
    if (dist > 6) ctx.camera.setZoom?.(Math.max(15, 2 * Math.atan(Math.tan((base * Math.PI) / 360) * (6 / dist)) * (180 / Math.PI)));
  };
  requestAnimationFrame(follow);
}

/** Setup (not recorded): the range ready, the recorder and the reel's page parts in. */
export default async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    // No music: the kicks' own sounds only.
    ctx.audio.setVolumes?.(0.8, 1, 0);
  });
  // Troopers live through the kicks (400 health: their throws, not their corpses) unless a scene's row gives its own (0: a
  // trooper's own health), or a kill scene sets its man's.
  await page.evaluate(prelude);
  await page.evaluate(install);
  return { ready: true };
}

/** The chapter, recorded: each scene its card, its action, then the view on the man. */
export async function during(page, h) {
  const chapter = String(process.env.REEL ?? '1');
  const C = CHAPTERS[chapter];
  if (!C) throw new Error(`REEL must be one of ${Object.keys(CHAPTERS).join(', ')}`);
  const only = (process.env.REEL_ONLY ?? '').split(',').filter(Boolean);
  const pg = await makePg(page, h, false);
  // The scenes' 3 s settles (and 2.5 s for a corpse) are the card's time, shortened.
  const hh = { ...h, sleep: ms => h.sleep(ms >= 2500 ? SETTLE_MS : ms) };
  await page.evaluate(([j, k]) => { if (j) window.reelJump = j; if (k) window.reelKick = k; }, [process.env.REEL_JUMP, process.env.REEL_KICK]);
  const t0 = Date.now();
  const out = [];
  for (const [key, title, hp = 400, gore = ''] of C.scenes) {
    if (only.length && !only.includes(key)) continue;
    const scene = sceneOf(chapter, key);
    if (!scene) throw new Error(`no scene ${key}`);
    const at = (Date.now() - t0) / 1000;
    // A row's fourth entry makes a flying kick's kill tear him that way (the lab's `flags.kickGore`; empty: the roll).
    await page.evaluate(([c, t, n, g]) => { window.kpHealth = n; window.__lab.flags.kickGore = g; window.reel.begin(c, t); }, [`${chapter} · ${C.name}`, title, hp, gore]);
    let error = null;
    try {
      await scene(hh, pg);
    } catch (err) {
      error = String(err?.message ?? err);
    }
    for (const k of KEYS_HELD) await pg.sim(k, false);
    await page.evaluate(() => { window.reel.following = true; });
    await h.sleep(AFTER_MS);
    const got = await page.evaluate(() => ({
      hits: window.kp.hits.map(x => `${x.man}:${x.source}:${x.amount}`), kills: window.kp.kills.map(x => `${x.man}:${x.source}`),
      bursts: window.reel.bursts, sounds: window.reel.sounds, moves: [...new Set(window.kp.log.map(r => r.kick).filter(Boolean))],
      // The kill gore the damage model found (kickGore.ts packed: kind 1 limbs, 2 head, 3 chest, 4 mix; limbs from bit 3).
      kickGore: window.__op2.ctx.enemies.model?.foundKill?.kickGore ?? 0, gibs: window.__op2.ctx.enemies.model?.kickKills?.stats.gibs ?? 0,
      launches: window.reel.launches ?? undefined,
    }));
    await page.evaluate(() => window.reel.end());
    out.push({ key, title, at: +at.toFixed(2), ...got, ...(error ? { error } : {}) });
  }
  return { chapter, seconds: +((Date.now() - t0) / 1000).toFixed(1), scenes: out };
}
