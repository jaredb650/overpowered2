// The Mattock slug's wave as a blast (weapons/mattock.ts SLUG_BLAST, mattockFire.ts `slugBlast`) on the range's open lane
// (from the spawn, down -z): two Troopers in the slug's file (skewered) and six beside it at 0.7, 0.9, 1.2, 1.4, 1.9 and 2.1 m, either side, from
// 9 to 16.5 m out. A slug fired down the file.
//
// SB_MODE=video (the default): sets the group up and fires once, for tools/sheet.mjs.
// SB_MODE=tally: SB_SHOTS shots (default 20), a fresh group each, and prints one line: deaths, limbs off, 2+ limbs off, and
// men knocked down by distance band (under 1 m, 1 to 1.6 m, 1.6 to 2.2 m). With SB_WALL=1 also runs a 5-shot cover-blocking
// proof across the range's panel wall (x 14..24, y 0..2.4, z 4..4.5).
// SB_MODE=tracer: clean side-view framing of the slug tracer at mid-flight (~30 ms) and lingering (~250 ms), viewmodel hidden.
const MODE = process.env.SB_MODE ?? 'video';
const SHOTS = Number(process.env.SB_SHOTS ?? 20);
const WALL = process.env.SB_WALL === '1';
const BESIDE = [[0.7, 9], [-0.9, 11], [1.2, 12], [-1.4, 14], [1.9, 15.5], [-2.1, 16.5]];
const FILE = [10, 13];

async function setup(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(({ BESIDE, FILE }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    const w = ctx.weapons;
    w.give('mattock');
    w.switchTo('mattock');
    for (const id of [...w.fitted]) if (id.startsWith('mattock')) w.fitMod(id, false);
    w.grantMod('mattockSlug');
    w.fitMod('mattockSlug', true);
    window.__sbAt ??= { x: P.position.x, z: P.position.z };
    const X = window.__sbAt.x, Z = window.__sbAt.z;
    window.__sb = { limbs: new Map(), downs: new Set() };
    ctx.events.on('enemy:severed', s => {
      if (s.cut === undefined) return;
      window.__sb.limbs.set(s.enemy, (window.__sb.limbs.get(s.enemy) ?? 0) + 1);
    });
    if (!ctx.enemies.__wrappedKnock) {
      const knock = ctx.enemies.knockdown.bind(ctx.enemies);
      ctx.enemies.knockdown = (e, dir, speed) => { const ok = knock(e, dir, speed); if (ok) window.__sb.downs.add(e); return ok; };
      ctx.enemies.__wrappedKnock = true;
    }
    window.__place = () => {
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      window.__sb.limbs.clear();
      window.__sb.downs.clear();
      window.__men = [];
      for (const z of FILE) window.__men.push({ d: 0, e: lab.spawner.place('trooper', new V(X, 0, Z - z), 'off') });
      for (const [dx, z] of BESIDE) window.__men.push({ d: Math.abs(dx), e: lab.spawner.place('trooper', new V(X + dx, 0, Z - z), 'off') });
      w.refillMagazines();
    };
    window.__aim = () => {
      P.teleport(new V(X, P.position.y, Z), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(1.25 - P.eye.y, FILE[0]);
    };
    window.__place();
    window.__aim();
  }, { BESIDE, FILE });
}

async function fire(page, h) {
  await page.evaluate(() => window.__aim());
  await h.sleep(40);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(20);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
}

async function wallProof(page, h) {
  // Range cover block: x 14..24, y 0..2.4, z 4..4.5. Fire parallel along z = 3.6 from (13, 0, 3.6) down +X.
  // Covered Trooper at (19, 0, 4.9) is 1.3 m from the path behind the wall; exposed Trooper at (19, 0, 2.3) is 1.3 m on the open side.
  const trials = 5;
  const res = { trials, coveredHit: 0, coveredDead: 0, coveredLimbs: 0, coveredMinHp: 999, exposedHit: 0, exposedDead: 0, exposedLimbs: 0 };
  for (let i = 0; i < trials; i++) {
    await page.evaluate(() => {
      const lab = window.__lab;
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const P = ctx.player;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      window.__sb.limbs.clear();
      window.__sb.downs.clear();
      const covered = lab.spawner.place('trooper', new V(19, 0, 4.9), 'off');
      const exposed = lab.spawner.place('trooper', new V(19, 0, 2.3), 'off');
      window.__wallMen = { covered, exposed };
      ctx.weapons.refillMagazines();
      P.teleport(new V(13, 0.1, 3.6), -Math.PI / 2);
      P.velocity.set(0, 0, 0);
      P.yaw = -Math.PI / 2;
      P.pitch = 0;
    });
    await h.sleep(250);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await h.sleep(20);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(900);
    const r = await page.evaluate(() => {
      const { covered, exposed } = window.__wallMen;
      return {
        cHp: covered.health, cMax: covered.maxHealth, cDead: !covered.alive, cLimbs: window.__sb.limbs.get(covered) ?? 0,
        eHp: exposed.health, eMax: exposed.maxHealth, eDead: !exposed.alive, eLimbs: window.__sb.limbs.get(exposed) ?? 0,
      };
    });
    if (r.cHp < r.cMax || r.cDead) res.coveredHit++;
    if (r.cDead) res.coveredDead++;
    res.coveredLimbs += r.cLimbs;
    res.coveredMinHp = Math.min(res.coveredMinHp, r.cHp);
    if (r.eHp < r.eMax || r.eDead) res.exposedHit++;
    if (r.eDead) res.exposedDead++;
    res.exposedLimbs += r.eLimbs;
    await h.sleep(600);
  }
  return res;
}

async function tracerShots(page, h) {
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    ctx.enemies.reset();
    window.__lab.spawner.clearBodies();
    // Clean unobstructed view from spawn looking down -Z across the range; hide viewmodel so no unrelated gun fills the foreground.
    P.teleport(new V(0, 0.1, 15), 0);
    P.velocity.set(0, 0, 0);
    P.yaw = 0;
    P.pitch = 0.02;
    ctx.viewmodel?.holster?.(0.01);
    for (const child of ctx.render?.camera?.children ?? []) child.visible = false;
  });
  await h.sleep(200);
  // Fire a 28 m slug trace left-to-right across the range at z = 4 (11 m in front of the camera).
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    ctx.fx.tracer(new V(-14, 1.85, 4), new V(14, 1.85, 4), 'mattockSlug');
  });
  // Mid-flight (~28 ms sleep + render lands ~35 ms into flight): white-hot head near center, warm rings opening, smoke blooming.
  await h.sleep(28);
  await h.shot('mid');
  // Let trace 1 clear completely, then fire a fresh trace for the ~250 ms linger shot so screenshot overhead doesn't expire the heat beam.
  await h.sleep(900);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    ctx.fx.tracer(new V(-14, 1.85, 4), new V(14, 1.85, 4), 'mattockSlug');
  });
  await h.sleep(190);
  await h.shot('t250');
}

export default async function slugBlast(page, h) {
  await setup(page, h);
  await h.sleep(1200);
  if (MODE === 'video') {
    await fire(page, h);
    return;
  }
  if (MODE === 'tracer') {
    await tracerShots(page, h);
    return;
  }
  // [men, dead, totalLimbs, withLimbOff, twoPlusLimbs, knockdowns]
  const bands = { file: [0, 0, 0, 0, 0, 0], near: [0, 0, 0, 0, 0, 0], mid: [0, 0, 0, 0, 0, 0], far: [0, 0, 0, 0, 0, 0] };
  for (let s = 0; s < SHOTS; s++) {
    if (s > 0) {
      await page.evaluate(() => window.__place());
      await h.sleep(900);
    }
    await fire(page, h);
    await h.sleep(1300);
    const men = await page.evaluate(() => window.__men.map(({ d, e }) => ({
      d, dead: !e.alive, limbs: window.__sb.limbs.get(e) ?? 0, down: window.__sb.downs.has(e),
    })));
    for (const m of men) {
      const b = m.d === 0 ? bands.file : m.d < 1 ? bands.near : m.d <= 1.6 ? bands.mid : bands.far;
      b[0]++;
      if (m.dead) b[1]++;
      b[2] += m.limbs;
      if (m.limbs > 0) b[3]++;
      if (m.limbs >= 2) b[4]++;
      if (m.down) b[5]++;
    }
    // Wait out the pump.
    await h.sleep(600);
  }
  await h.shot('tally');
  const row = ([men, dead, limbs, cut, twoPlus, downs]) => ({
    men, dead, deadPct: Math.round(100 * dead / men),
    limbs, withLimbOff: cut, limbPct: Math.round(100 * cut / men),
    twoPlusLimbs: twoPlus, twoPlusPct: Math.round(100 * twoPlus / men),
    knockdowns: downs, knockdownPct: Math.round(100 * downs / men),
  });
  const wall = WALL ? await wallProof(page, h) : undefined;
  const stats = await page.evaluate(() => window.__op2.ctx.combat.constructor.name);
  const summary = { shots: SHOTS, combat: stats, file: row(bands.file), under1m: row(bands.near), to1_6m: row(bands.mid), to2_2m: row(bands.far), ...(wall ? { wall } : {}) };
  console.log('SLUGBLAST', JSON.stringify(summary));
  return summary;
}
