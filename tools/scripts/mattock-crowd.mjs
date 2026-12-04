// The Mattock's crowd test (owner, 2026-12-03: "the crowd-clearer"). On the Test Range, a packed Crucible-style crowd of husks
// (AI off, shoulder to shoulder, CROWD_COLS wide and CROWD_ROWS deep, each row staggered half a body) stands with its front row
// at each distance in CROWD_D, and one blast is fired at the front row's chest. Prints, per gun and distance, the bodies killed
// and the bodies hit (averaged over CROWD_REPS blasts, after one blast that is not counted), the median time of the trigger
// pull's own work (`shootGun`, ms), of all its pellets' rays together and of the slowest one, and the slowest frame in the
// second after it. Also a point-blank man (a Trooper at 2.5 m): killed or not.
//
//   CROWD_GUNS=shotgun,mattock node tools/shot.mjs --port 5281 --url "/?map=range" --script tools/scripts/mattock-crowd.mjs \
//     --out tools/out/mattock-wall/crowd.png --timeout 400
//
// CROWD_PATCH='{"pellets":36,"spread":0.15,"damage":24}' patches the Mattock's row in the page first (a what-if, no rebuild).
// CROWD_HP sets every husk's health (default: the row's 50; Crucible wave 10 is about 88). CROWD_GAP / CROWD_ROW_GAP space the
// crowd out (a wide, loose line: CROWD_COLS=12 CROWD_ROWS=2 CROWD_GAP=1.3). CROWD_MODS fits mods first.
const GUNS = (process.env.CROWD_GUNS ?? 'shotgun,mattock').split(',').filter(Boolean);
const DISTS = (process.env.CROWD_D ?? '6,10').split(',').map(Number);
const REPS = Number(process.env.CROWD_REPS ?? 6);
const COLS = Number(process.env.CROWD_COLS ?? 7);
const ROWS = Number(process.env.CROWD_ROWS ?? 4);
const HP = process.env.CROWD_HP ? Number(process.env.CROWD_HP) : 0;
// Shoulder to shoulder by default (0.86 m apart, rows 0.9 m behind each other); CROWD_GAP and CROWD_ROW_GAP spread them out.
const GAP = Number(process.env.CROWD_GAP ?? 0.86);
const ROW_GAP = Number(process.env.CROWD_ROW_GAP ?? 0.9);
// Mods fitted to the gun before each blast (comma list), e.g. CROWD_MODS=mattockDuckbill.
const MODS = (process.env.CROWD_MODS ?? '').split(',').filter(Boolean);
const PATCH = process.env.CROWD_PATCH ? JSON.parse(process.env.CROWD_PATCH) : null;
// CROWD_MODPATCH='{"mattockFlechette":{"pellets":100}}' patches mods' rows in the page first (a what-if, no rebuild).
const MODPATCH = process.env.CROWD_MODPATCH ? JSON.parse(process.env.CROWD_MODPATCH) : null;
const SOLO = process.env.CROWD_SOLO !== '0';

export default async function crowd(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  await page.evaluate(async ({ PATCH, MODPATCH }) => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (PATCH) {
      const { WEAPONS } = await import('/src/weapons/data.ts');
      Object.assign(WEAPONS.mattock, PATCH);
    }
    if (MODPATCH) {
      const { MODS } = await import('/src/weapons/mods.ts');
      for (const [id, p] of Object.entries(MODPATCH)) Object.assign(MODS[id].patch, p);
    }
    // Times the trigger pull's own work (every pellet's ray, hit, wound and kill) and every frame after it.
    const w = ctx.weapons;
    const shoot = w.shootGun;
    window.__pull = [];
    w.shootGun = function (...a) {
      const t = performance.now();
      const r = shoot.apply(this, a);
      window.__pull.push(performance.now() - t);
      return r;
    };
    // Each pellet's ray (hit, wound, sever, kill) on its own.
    const combat = w.combat;
    const ray = combat.fireRay;
    window.__rays = [];
    combat.fireRay = function (...a) {
      const t = performance.now();
      const r = ray.apply(this, a);
      window.__rays.push(performance.now() - t);
      return r;
    };
    // The living knocked flat (the slug's wave and bowling).
    window.__downs = new Set();
    const knock = ctx.enemies.knockdown.bind(ctx.enemies);
    ctx.enemies.knockdown = (e, dir, speed) => { const ok = knock(e, dir, speed); if (ok) window.__downs.add(e); return ok; };
    window.__frames = [];
    let last = performance.now();
    const tick = () => { const n = performance.now(); window.__frames.push(n - last); last = n; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, { PATCH, MODPATCH });

  const setup = (gun, D, solo) => page.evaluate(({ gun, D, COLS, ROWS, HP, solo, GAP, ROW_GAP, MODS }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(0, 0.1, 0), 0);
    const w = ctx.weapons;
    w.give(gun);
    w.switchTo(gun);
    for (const id of [...w.fitted]) if (id.startsWith(gun)) w.fitMod(id, false);
    for (const id of MODS) { w.grantMod(id); w.fitMod(id, true); }
    w.addAmmo(1);
    window.__crowd = [];
    if (solo) {
      const e = lab.spawner.place('trooper', new V(0, 0, -D), 'off');
      if (e) window.__crowd.push(e);
    } else {
      const gap = GAP;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const x = (c - (COLS - 1) / 2) * gap + (r % 2 ? gap / 2 : 0);
          const e = lab.spawner.place('husk', new V(x, 0, -(D + r * ROW_GAP)), 'off');
          if (!e) continue;
          if (HP) { e.maxHealth = HP; e.health = HP; }
          window.__crowd.push(e);
        }
      }
    }
    window.__aim = () => {
      P.teleport(new V(0, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(1.2 - P.eye.y, D);
    };
    window.__aim();
    return window.__crowd.length;
  }, { gun, D, COLS, ROWS, HP, solo, GAP, ROW_GAP, MODS });

  const blast = async () => {
    await page.evaluate(() => { window.__aim(); window.__frames.length = 0; window.__rays.length = 0; window.__downs.clear(); });
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await h.sleep(40);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(1100);
    return page.evaluate(() => {
      const crowd = window.__crowd;
      const killed = crowd.filter(e => !e.alive).length;
      const hit = crowd.filter(e => !e.alive || e.health < e.maxHealth).length;
      const pull = window.__pull.pop() ?? 0;
      window.__pull.length = 0;
      const frames = window.__frames.slice(1);
      const worst = frames.length ? Math.max(...frames) : 0;
      const rays = window.__rays;
      const downs = crowd.filter(e => e.alive && window.__downs.has(e)).length;
      return { killed, hit, downs, pull, worst, n: crowd.length, rays: rays.length, rayMs: rays.reduce((a, b) => a + b, 0), rayMax: Math.max(0, ...rays) };
    });
  };

  const rows = [];
  for (const gun of GUNS) {
    for (const D of DISTS) {
      let killed = 0, hit = 0, n = 0, downs = 0;
      const kills = [], pulls = [], worsts = [], rayMs = [], rayMax = [];
      const median = a => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
      // A blast first that is not counted: the first of a gun compiles shaders and fills pools.
      await setup(gun, D, false);
      await h.sleep(300);
      await blast();
      for (let r = 0; r < REPS; r++) {
        n = await setup(gun, D, false);
        await h.sleep(500);
        const res = await blast();
        killed += res.killed; hit += res.hit; downs += res.downs; pulls.push(res.pull); worsts.push(res.worst); rayMs.push(res.rayMs); rayMax.push(res.rayMax);
        kills.push(res.killed);
        if (r === 0 && D === DISTS[0]) await h.shot(`${gun}-${D}m`);
      }
      rows.push({ gun, D, crowd: n, killed: +(killed / REPS).toFixed(1), hit: +(hit / REPS).toFixed(1), downs: +(downs / REPS).toFixed(1), kills: kills.join(' '), pullMs: +median(pulls).toFixed(1), pullMaxMs: +Math.max(...pulls).toFixed(1), raysMs: +median(rayMs).toFixed(1), slowestRayMs: +median(rayMax).toFixed(1), worstFrameMs: +median(worsts).toFixed(1) });
    }
    if (SOLO) {
      let kills = 0;
      for (let r = 0; r < 3; r++) {
        await setup(gun, 2.5, true);
        await h.sleep(500);
        const res = await blast();
        kills += res.killed;
      }
      rows.push({ gun, D: 2.5, crowd: 'trooper', killed: `${kills}/3` });
    }
  }
  for (const r of rows) console.log(JSON.stringify(r));
  return rows;
}
