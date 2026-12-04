// Trigger for tools/sheet.mjs and tools/shot.mjs: on the Test Range, a packed crowd of husks (AI off, WALL_COLS wide and WALL_ROWS
// deep, shoulder to shoulder, each row staggered half a body) with its front row WALL_D m ahead (default 8), the Mattock in hand
// with no mods, aimed at the front row's chests, and the trigger pulled as the sheet starts. WALL_GUN picks another gun (the
// pump, to compare). The camera stays in the eyes (WALL_CAM=eye, default) or watches from above, behind and to the right, through a 55 degree lens (WALL_CAM=high).
//   node tools/sheet.mjs --port 5281 --url "/?map=range" --script tools/scripts/mattock-crowd-trigger.mjs --frames 24 --every 50 \
//     --w 1440 --h 900 --dpr 2 --out tools/out/mattock-wall/sheet.png
const D = Number(process.env.WALL_D ?? 8);
const COLS = Number(process.env.WALL_COLS ?? 7);
const ROWS = Number(process.env.WALL_ROWS ?? 4);
const GUN = process.env.WALL_GUN ?? 'mattock';
const CAM = process.env.WALL_CAM ?? 'eye';
const FIRE = process.env.WALL_FIRE !== '0';
// Spacing (default shoulder to shoulder) and mods fitted first (comma list), e.g. WALL_GAP=1.3 WALL_MODS=mattockDuckbill.
const GAP = Number(process.env.WALL_GAP ?? 0.86);
const ROW_GAP = Number(process.env.WALL_ROW_GAP ?? 0.9);
const MODS = (process.env.WALL_MODS ?? '').split(',').filter(Boolean);
// The lane (WALL_X: the range's middle has a wall at 20 m, x 35 to 40 is open past 45 m) and the body (WALL_KIND, default husk).
// WALL_CAM=side watches from above and behind the shooter's right shoulder through a 40 degree lens: the beam down the lane.
const X = Number(process.env.WALL_X ?? 0);
const KIND = process.env.WALL_KIND ?? 'husk';
// WALL_MODPATCH='{"mattockFlechette":{"tracer":"flechette"}}' patches mods' rows in the page before they are fitted.
const MODPATCH = process.env.WALL_MODPATCH ? JSON.parse(process.env.WALL_MODPATCH) : null;

export default async function crowdTrigger(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  if (MODPATCH) {
    await page.evaluate(async MODPATCH => {
      const { MODS } = await import('/src/weapons/mods.ts');
      for (const [id, p] of Object.entries(MODPATCH)) Object.assign(MODS[id].patch, p);
    }, MODPATCH);
  }
  await page.evaluate(({ D, COLS, ROWS, GUN, GAP, ROW_GAP, MODS, X, KIND }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    P.teleport(new V(X, 0.1, 0), 0);
    const w = ctx.weapons;
    w.give(GUN);
    w.switchTo(GUN);
    for (const id of [...w.fitted]) if (id.startsWith(GUN)) w.fitMod(id, false);
    for (const id of MODS) { w.grantMod(id); w.fitMod(id, true); }
    w.addAmmo(1);
    const gap = GAP;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = X + (c - (COLS - 1) / 2) * gap + (r % 2 ? gap / 2 : 0);
        lab.spawner.place(KIND, new V(x, 0, -(D + r * ROW_GAP)), 'off');
      }
    }
    window.__aim = () => {
      P.teleport(new V(X, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(1.2 - P.eye.y, D);
    };
    window.__aim();
  }, { D, COLS, ROWS, GUN, GAP, ROW_GAP, MODS, X, KIND });
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  if (CAM === 'side') {
    await page.evaluate(({ D, X }) => {
      const { ctx } = window.__op2;
      const r = ctx.render;
      const prev = r.render.bind(r);
      r.render = (...a) => {
        r.camera.position.set(X + 2.2, 2.6, 2.5);
        r.camera.lookAt(X, 1.2, -D);
        r.camera.fov = 40;
        r.camera.updateProjectionMatrix();
        r.camera.updateMatrixWorld();
        if (ctx.viewmodel.root) ctx.viewmodel.root.visible = false;
        return prev(...a);
      };
    }, { D, X });
  }
  if (CAM === 'high') {
    await page.evaluate(D => {
      const { ctx } = window.__op2;
      const r = ctx.render;
      const prev = r.render.bind(r);
      r.render = (...a) => {
        r.camera.position.set(4.2, 3.4, -D + 5.5);
        r.camera.lookAt(0, 0.7, -D - 1.4);
        r.camera.fov = 55;
        r.camera.updateProjectionMatrix();
        r.camera.updateMatrixWorld();
        if (ctx.viewmodel.root) ctx.viewmodel.root.visible = false;
        return prev(...a);
      };
    }, D);
  }
  if (!FIRE) return;
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  await h.sleep(34);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
}
