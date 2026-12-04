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
// WALL_TOUGH=1: every body too tough to die (100,000 health), so a wound shows on a man still standing. WALL_CAM=flank: from
// 3 m to the right of a file, square on, so the line through it shows; WALL_CAM=close: a metre off the first man's chest.
const TOUGH = process.env.WALL_TOUGH === '1';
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
  await page.evaluate(({ D, COLS, ROWS, GUN, GAP, ROW_GAP, MODS, X, KIND, TOUGH }) => {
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
    window.__first = null;
    const gap = GAP;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = X + (c - (COLS - 1) / 2) * gap + (r % 2 ? gap / 2 : 0);
        const e = lab.spawner.place(KIND, new V(x, 0, -(D + r * ROW_GAP)), 'off');
        if (e && TOUGH) { e.maxHealth = 100000; e.health = 100000; }
        if (e && !window.__first) window.__first = e;
      }
    }
    window.__aim = () => {
      P.teleport(new V(X, 0.1, 0), 0);
      P.velocity.set(0, 0, 0);
      P.yaw = 0;
      P.pitch = Math.atan2(1.2 - P.eye.y, D);
    };
    window.__aim();
  }, { D, COLS, ROWS, GUN, GAP, ROW_GAP, MODS, X, KIND, TOUGH });
  await h.sleep(900);
  await page.evaluate(() => window.__aim());
  await h.sleep(50);
  if (CAM === 'flank' || CAM === 'close') {
    await page.evaluate(({ D, X, ROWS, ROW_GAP, CAM }) => {
      const { ctx } = window.__op2;
      const r = ctx.render;
      const prev = r.render.bind(r);
      const midZ = -(D + ((ROWS - 1) * ROW_GAP) / 2);
      r.render = (...a) => {
        if (CAM === 'flank') { r.camera.position.set(X + 3, 1.5, midZ); r.camera.lookAt(X, 1.15, midZ); r.camera.fov = 75; }
        else {
          // Follows the first man's hips: knocked over or thrown, the camera stays on him.
          const e = window.__first;
          const v = e?.char?.bones?.[0] ? e.char.bones[0].getWorldPosition(r.camera.position.clone()) : null;
          if (v) { r.camera.position.set(v.x + 0.85, v.y + 0.35, v.z + 0.55); r.camera.lookAt(v.x, v.y + 0.15, v.z); }
          else { r.camera.position.set(X + 0.75, 1.4, -D + 0.9); r.camera.lookAt(X, 1.25, -D); }
          r.camera.fov = 50;
        }
        r.camera.updateProjectionMatrix();
        r.camera.updateMatrixWorld();
        if (ctx.viewmodel.root) ctx.viewmodel.root.visible = false;
        return prev(...a);
      };
    }, { D, X, ROWS, ROW_GAP, CAM });
  }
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
