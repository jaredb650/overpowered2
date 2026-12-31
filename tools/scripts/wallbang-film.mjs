// The bullet camera following a round through a wall, on the Test Range (`/?map=range&autostart=1`). For tools/sheet.mjs, shot.mjs, clip.mjs.
//   WB_GUN=sabot  WB_MODS=a,b  the gun and its mods
//   WB_SPOT=panel | thick | steel | thin | open   which wall (0.5 m panel cover, or the piercing gallery's)
//   WB_GAP=1.6    metres from the far face to the man
//   WB_BACK=8     metres from the muzzle to the near face
//   WB_SKEW=0     metres the shooter stands off to the side, for a slanting shot
//   WB_HP=1       his health, so any gun finishes him
//   WB_FIND=glass on a real map ("/?contract=outpost&map=office&autostart=1&dev=1"): the first such wall with a man's room behind it
//   WB_FACE=0.4   his turn, radians off facing the wall
// Returns whether the camera ran and what it was given.
//   WB_CLIP=1 for tools/clip.mjs (picture and sound): sets up only, and fires once the recording runs.
//   WB_GUN=harrow node tools/sheet.mjs --port 5391 --url "/?map=range&autostart=1" --script tools/scripts/wallbang-film.mjs --frames 66 --every 48 \
//     --out tools/out/<you>/harrow.png --video tools/out/<you>/harrow.mp4
const E = process.env;
const SPOTS = {
  // axis the shot runs along, near and far face, and the middle of the wall across it
  panel: { axis: 'z', near: 4.5, far: 4, mid: 19 },
  thin: { axis: 'x', near: 6, far: 6.3, mid: 22 },
  thick: { axis: 'x', near: 14, far: 15, mid: 22 },
  // Nothing in the way, to compare.
  open: { axis: 'z', near: 4.5, far: 4, mid: 0 },
  steel: { axis: 'x', near: 24, far: 24.1, mid: 22 },
};

export default async function wallbang(page, h) {
  for (let i = 0; i < 480; i++) {
    if (await page.evaluate(FIND => (!!window.__lab || FIND) && window.__op2?.game?.state === 'playing', !!E.WB_FIND).catch(() => false)) break;
    await h.sleep(250);
  }
  const o = {
    gun: E.WB_GUN ?? 'sabot', mods: (E.WB_MODS ?? '').split(',').filter(Boolean), spot: SPOTS[E.WB_SPOT ?? 'panel'], gap: Number(E.WB_GAP ?? 1.6),
    back: Number(E.WB_BACK ?? 8), skew: Number(E.WB_SKEW ?? 0), hp: Number(E.WB_HP ?? 1), face: Number(E.WB_FACE ?? 0.4), height: Number(E.WB_HEIGHT ?? 1.3),
  };
  if (E.WB_FIND) await find(page, h, o, E.WB_FIND, Number(E.WB_NTH ?? 0));
  else await page.evaluate(o => {
    const { ctx } = window.__op2, lab = window.__lab;
    Object.assign(lab.settings, { ai: 'off', overlay: false });
    lab.changed();
    ctx.player.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    const w = ctx.weapons;
    w.give(o.gun);
    w.switchTo(o.gun);
    for (const id of o.mods) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    const V = ctx.player.position.constructor;
    const s = o.spot, way = Math.sign(s.far - s.near);
    const at = (along, across) => s.axis === 'z' ? new V(across, 0, along) : new V(along, 0, across);
    const e = window.__man = lab.spawner.place('trooper', at(s.far + way * o.gap, s.mid), 'off');
    e.health = o.hp;
    const P = ctx.player;
    P.teleport(at(s.near - way * o.back, s.mid + o.skew).setY(0.1), 0);
    P.velocity.set(0, 0, 0);
    window.__aim = () => {
      const dx = e.position.x - P.eye.x, dz = e.position.z - P.eye.z, dy = e.position.y + o.height - P.eye.y;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      e.yaw = Math.atan2(-dx, -dz) + o.face;
    };
    // The range has no waves: the kill stands in for the last of one.
    ctx.events.on('enemy:killed', () => { ctx.bulletCam.clearFrame = ctx.time.frame; });
  }, o);
  await h.sleep(1500);
  await page.evaluate(() => window.__aim());
  await h.sleep(120);
  await page.evaluate(() => window.__aim());
  if (E.WB_CLIP) return; // tools/clip.mjs records from here: `during` fires
  return fire(page, h);
}

export const during = (page, h) => fire(page, h);

async function fire(page, h) {
  await page.evaluate(() => window.__aim());
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(34);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
  return page.evaluate(() => {
    const b = window.__op2.ctx.bulletCam, l = b.live;
    return { ran: !!l, dead: !window.__man.alive, man: window.__man.position.toArray().map(n => +n.toFixed(1)), me: window.__op2.ctx.player.position.toArray().map(n => +n.toFixed(1)), seconds: l?.seconds, wall: l?.shot.wall && { surface: l.shot.wall.surface, scale: l.shot.wall.scale },
      cam: l && { enter: l.cam.enter, burst: l.cam.burst, cut: l.cam.cut, contact: l.cam.contact, squeeze: l.cam.squeeze, distance: l.cam.distance } };
  });
}

/** Stands a man behind a wall of one kind on a real map, and the player in front of it. */
async function find(page, h, o, surface, nth) {
  await h.sleep(1500);
  await page.evaluate(async ({ o, surface, nth }) => {
    const { ctx } = window.__op2;
    const { passWall, makeBudget, loadBudget } = await import('/src/weapons/penetration.ts');
    const V = ctx.player.position.constructor, P = ctx.physics, nav = ctx.world.nav, player = ctx.player, home = player.position.clone();
    player.modifiers.invulnerable = true;
    const w = ctx.weapons;
    w.give(o.gun);
    w.switchTo(o.gun);
    for (const id of o.mods) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
    const spot = () => { for (;;) { const v = new V(home.x + (Math.random() - 0.5) * 80, home.y, home.z + (Math.random() - 0.5) * 80), out = new V(); if (nav.nearest(v, 3, out)) return out; } };
    let man, me;
    for (let n = 0, hit = 0; n < 200000; n++) {
      man = spot(); me = spot();
      if (Math.abs(man.y - me.y) > 0.3) continue;
      const eye = me.clone().setY(me.y + 1.62), at = man.clone().setY(man.y + o.height), d = eye.distanceTo(at);
      if (d < 7 || d > 14) continue;
      const dir = at.clone().sub(eye).normalize(), first = P.raycast(eye, dir, d, 1);
      if (!first || first.surface !== surface || first.distance < 3) continue;
      const exit = new V(), wall = { ...first, point: first.point.clone(), normal: first.normal.clone() };
      if (!passWall(P, loadBudget(makeBudget(), 0.45), wall, dir, exit) || exit.distanceTo(at) < 0.8 || P.raycast(exit.addScaledVector(dir, 0.02), dir, exit.distanceTo(at), 1)) continue;
      if (hit++ === nth) break;
    }
    ctx.waves.reset();
    ctx.enemies.reset();
    const army = ctx.enemies.outpost, e = window.__man = army.enlistInto(army.muster(1, man.clone()), 'trooper', man.clone());
    e.scriptedNpc = e.dummy = true;
    e.mode = 'hold';
    army.soldierOf(e).holdout = true;
    player.teleport(me.setY(me.y + 0.05), 0);
    window.__aim = () => {
      e.scriptedNpc = e.dummy = false;
      e.health = o.hp;
      const at = e.position, dx = at.x - player.eye.x, dz = at.z - player.eye.z, dy = at.y + o.height - player.eye.y;
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      e.yaw = Math.atan2(-dx, -dz) + o.face;
    };
    ctx.events.on('enemy:killed', () => { ctx.bulletCam.clearFrame = ctx.time.frame; });
  }, { o, surface, nth });
}
