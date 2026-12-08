// An Elite team filmed from above and to the side (for tools/clip.mjs, with sound, or tools/shot.mjs for stills), in the
// south yard of the Kill House. The player stands untouchable; a role tag follows each man and one marks the player.
//
//   TACTICS_SCENE=advance  (default) a Phalanx walks in and fans out close
//   TACTICS_SCENE=frag     a frag is thrown among them; TACTICS_ADAPT=explosive shows what they learn
//   TACTICS_SCENE=room     they stack on a door of the room the player is in, flash it and go in by two doors
//   TACTICS_TEAM, TACTICS_ADAPT (comma list), TACTICS_CAPTION, TACTICS_VIEW=high|top
//
//   node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --w 1440 --h 900 --dpr 2 \
//     --script tools/scripts/elite-tactics-video.mjs --seconds 14 --timeout 600 --out <mp4>
const SCENE = process.env.TACTICS_SCENE ?? 'advance';
const TEAM = process.env.TACTICS_TEAM ?? 'phalanx';
const ADAPT = (process.env.TACTICS_ADAPT ?? '').split(',').filter(Boolean);
const CAPTION = process.env.TACTICS_CAPTION ?? '';
const VIEW = process.env.TACTICS_VIEW ?? (SCENE === 'frag' ? 'top' : 'high');

export default async function (page, helpers) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(1500);
  await page.evaluate(({ scene, team, view, caption }) => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 599; }
    ctx.enemies.killAll('lab');
    document.head.insertAdjacentHTML('beforeend', `<style>
      #hud, .hud, .hud-root, [class^="hud"], [class^="lab"], [class*=" lab"], .cmd-box, .cmd-chips, .vignette, .np, #ui { display: none !important; }
      .tac-tag { position: fixed; z-index: 99999; transform: translate(-50%, -100%); font: 600 12px/1.2 system-ui, sans-serif; color: #fff;
        padding: 1px 5px; border-radius: 3px; background: rgba(10,12,16,.72); border: 1px solid rgba(255,90,70,.8); white-space: nowrap; pointer-events: none; }
      .tac-you { border-color: #ffb347; color: #ffb347; font-size: 14px; }
      .tac-cap { position: fixed; z-index: 99999; left: 18px; top: 16px; font: 600 20px system-ui, sans-serif; color: #fff;
        background: rgba(8,10,14,.78); padding: 8px 12px; border-radius: 4px; }
      .tac-radio { position: fixed; z-index: 99999; left: 50%; bottom: 22px; transform: translateX(-50%); font: 600 19px system-ui, sans-serif;
        color: #ffd7cf; background: rgba(20,6,6,.78); border: 1px solid rgba(255,90,70,.6); padding: 6px 14px; border-radius: 4px; white-space: nowrap; }
      .tac-sub { position: fixed; z-index: 99999; left: 18px; top: 62px; font: 500 15px system-ui, sans-serif; color: #cfe0ff;
        background: rgba(8,10,14,.7); padding: 5px 10px; border-radius: 4px; }
    </style>`);
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const at = (x, z) => { const y = nav.groundHeight(x, 2, z); return new V(x, Number.isNaN(y) ? 0 : y, z); };
    const caps = document.createElement('div');
    caps.className = 'tac-cap';
    caps.textContent = caption || { advance: 'Elite shield team: advance, shelter, fan out', frag: 'Your frag', room: 'You in a room' }[scene];
    document.body.appendChild(caps);
    const sub = document.createElement('div');
    sub.className = 'tac-sub';
    document.body.appendChild(sub);
    // What they say, as it is said: the tells.
    const radio = document.createElement('div');
    radio.className = 'tac-radio';
    radio.style.display = 'none';
    document.body.appendChild(radio);
    let hide = 0;
    ctx.events.on('comms:line', l => {
      if (!l.enemy?.id?.startsWith('elite_') || !l.text) return;
      radio.textContent = `"${l.text}"`;
      radio.style.display = '';
      clearTimeout(hide);
      hide = setTimeout(() => { radio.style.display = 'none'; }, 3200);
    });

    // Where the player stands and where they come from.
    let home = at(13, 31), from = at(-14, 31);
    if (scene === 'frag') { home = at(10.4, 31); from = at(-11, 31); }
    if (scene === 'room') {
      const graph = ctx.enemies.outpost.platoon.graph;
      const room = graph.rooms.find(r => r.id === 'scrapyard-room2') ?? graph.rooms.find(r => r.isIndoorRoom && r.exits.length >= 3);
      home = at(room.center.x, room.center.z);
      const ex = room.exits[0];
      from = at(ex.door.x + ex.outX * 12, ex.door.z + ex.outZ * 12);
      nav.nearest(from, 6, from);
    }
    const face = Math.atan2(-(from.x - home.x), -(from.z - home.z));
    ctx.player.teleport(home.clone(), face);
    window.__tac = { home, from, scene, view, tags: new Map(), sub };

    const names = {
      elite_riot: 'SHIELD', elite_gunner: 'SHOTGUN', elite_smg: 'SMG', elite_lmg: 'MACHINE GUN', elite_brute: 'MINIGUN', elite_trooper: 'RIFLE',
      elite_warden: 'MEDIC', elite_sniper: 'MARKSMAN', elite_rocketeer: 'ROCKET', elite_flamer: 'FLAME',
    };
    const tag = (key, text, cls) => {
      let el = window.__tac.tags.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = `tac-tag ${cls ?? ''}`;
        document.body.appendChild(el);
        window.__tac.tags.set(key, el);
      }
      el.textContent = text;
      return el;
    };
    const R = ctx.render;
    const draw = R.render.bind(R);
    const look = new V(), eye = new V(), p = new V();
    look.copy(from).lerp(home, 0.5);
    const axis = home.clone().sub(from).setY(0).normalize();
    const side = new V(-axis.z, 0, axis.x);
    R.render = () => {
      const men = ctx.enemies.outpost.elite.soldiers;
      const mid = new V();
      let n = 0;
      for (const s of men) { mid.add(s.e.position); n++; }
      if (n > 0) mid.multiplyScalar(1 / n); else mid.copy(from);
      const target = mid.clone().lerp(ctx.player.position, scene === 'room' ? 0.55 : scene === 'frag' ? 0.5 : 0.4);
      look.lerp(target, 0.05);
      const span = Math.max(9, mid.distanceTo(ctx.player.position));
      // Steep, from the inside of the map (the outer wall is the other way), with the team on the left and you on the right.
      const fit = scene === 'frag' ? Math.max(13, span * 0.92) : Math.max(11, span * 0.82);
      const back = view === 'top' ? 0.05 : fit * 0.34;
      const up = view === 'top' ? fit * 1.15 : fit * 0.98;
      eye.set(look.x - side.x * back, look.y + up, look.z - side.z * back);
      R.camera.position.copy(eye);
      R.camera.up.set(side.x, view === 'top' ? 0 : 0.2, side.z);
      R.camera.lookAt(look);
      R.camera.fov = 60;
      R.camera.updateProjectionMatrix();
      R.camera.updateMatrixWorld(true);
      if (ctx.viewmodel?.root) ctx.viewmodel.root.visible = false;
      draw();
      const w = window.innerWidth, h = window.innerHeight;
      const place = (el, pos, lift) => {
        p.copy(pos);
        p.y += lift;
        p.project(R.camera);
        el.style.display = p.z < 1 ? '' : 'none';
        el.style.left = `${(p.x * 0.5 + 0.5) * w}px`;
        el.style.top = `${(-p.y * 0.5 + 0.5) * h}px`;
      };
      const alive = new Set(['you']);
      for (const s of men) {
        if (!s.elite) continue;
        alive.add(s.e.uid);
        place(tag(s.e.uid, names[s.e.id] ?? s.e.id), s.e.position, 2.35);
      }
      place(tag('you', 'YOU', 'tac-you'), ctx.player.position, 2.1);
      for (const [key, el] of window.__tac.tags) if (!alive.has(key)) el.style.display = 'none';
      const b = [...(window.__tac.debug?.values() ?? [])][0];
      if (b) {
        const phase = { form: 'In formation', fan: 'FAN OUT', stack: 'Stacking on the door', throw: 'Grenade in', entry: 'Entry', hunt: 'Cutting you off', scatter: 'Shield gone: scatter', bound: 'Bounding', vip: 'Escort', hide: 'Taking cover indoors' }[b.phase] ?? b.phase;
        const d = b.anchor ? Math.round(b.anchor.e.position.distanceTo(ctx.player.position)) : 0;
        sub.textContent = `${phase}  ·  ${d} m`;
      }
    };
  }, { scene: SCENE, team: TEAM, view: VIEW, caption: CAPTION });
  await sleep(600);
  // Stills taken with tools/shot.mjs: run the whole scene here and shoot as it goes.
  if (helpers?.shot && process.env.TACTICS_STILLS) {
    during(page).catch(() => {});
    for (let i = 0; i < 7; i++) {
      await sleep(Number(process.env.TACTICS_STILLS_EVERY ?? 1800));
      await helpers.shot(`t${i}`);
    }
  }
}

async function start(page) {
  await page.evaluate(async ({ scene, team, adapt }) => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const { home, from } = window.__tac;
    if (scene === 'room') {
      // The Overtime rules for rooms apply: the squad may only go in once it has called its entry.
      o.waves.enterOvertime();
      o.waves.wave = 12;
      o.waves.nextWaveIn = 599;
      o.waves.phase = 'intermission';
    }
    const axis = home.clone().sub(from).setY(0).normalize();
    const side = new V(-axis.z, 0, axis.x);
    const spots = [[-2.4, 0], [0, 1.4], [-0.8, -0.3], [0.8, -0.3], [2.4, -1.4], [0, -1.8]];
    const places = spots.map(([s, f]) => {
      const q = from.clone().addScaledVector(side, s).addScaledVector(axis, f);
      const y = nav.groundHeight(q.x, 2, q.z);
      if (!Number.isNaN(y)) q.y = y; else nav.nearest(q, 3, q);
      return q;
    });
    const men = o.elite.deploy(team, places);
    for (const e of men) e.yaw = Math.atan2(home.x - e.position.x, home.z - e.position.z);
    // A spare man far away: the last Elite alive gives up, and a test wants them fighting.
    const t = o.elite.teams[o.elite.teams.length - 1];
    t.squad.adopt(home, ctx.time.elapsed);
    for (const id of adapt) o.elite.adapt(id, true);
    const mod = await import('/src/enemies/outpost/elite/tactics.ts');
    window.__tac.debug = mod.tacticsOf(o.elite)?.tac.brains;
  }, { scene: SCENE, team: TEAM, adapt: ADAPT });
}

export async function during(page) {
  await start(page);
  if (SCENE !== 'frag') return;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Let them come, then roll a frag in among them.
  await sleep(Number(process.env.TACTICS_FRAG_AT ?? 1900));
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const man = o.elite.soldiers.find(s => s.e.id === 'elite_gunner') ?? o.elite.soldiers[0];
    // A short high lob that drops among them from the player's side and stays there.
    const to = man.e.position.clone().add(new V(0.9, 0, 0.7));
    const dir = ctx.player.position.clone().sub(to).setY(0).normalize();
    const origin = to.clone().addScaledVector(dir, 1.6);
    origin.y += 3.2;
    const v = new V(-dir.x * 2.2, 0.5, -dir.z * 2.2);
    ctx.combat.spawnProjectile({
      origin, velocity: v, kind: 'grenade', team: 'player', damage: 120, source: 'grenade', gravity: 22, fuse: 2.8, lifetime: 3.8, trail: 'none',
      explosion: { radius: 6.5, damage: 420, kind: 'grenade', source: 'grenade', team: 'player', selfDamage: 0 },
    });
  });
}
