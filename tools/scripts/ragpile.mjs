// Dead bodies keep their shape and lie on each other (the owner's "abstract pile" report, 2026-12-02): a bunch of
// Troopers and Husks spawned close in front of the player (so the nearest are on their physical bodies, stage 4b) are shot
// dead, and their corpses settle. With RP_TRACE the numbers: for every corpse, whether any part is still in the living
// collision groups, how far its joints are bent past bind, and how deep corpses sink into each other.
//
//   node tools/sheet.mjs --port <yours> --url "/?map=range" --script tools/scripts/ragpile.mjs \
//     --frames 24 --every 120 --cols 6 --dpr 2 --w 1440 --h 900 --out tools/out/<you>/ragpile.png
//   RP_TRACE=1 node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/ragpile.mjs \
//     --out tools/out/<you>/ragpile-trace.png
//
// RP_MEN (default 8) bodies, half Troopers and half Husks. RP_SPAWN=lab spawns them through the cheat panel's spawn action
// instead (as the owner did) where they stand.
import * as steady from './lib/steady.mjs';

const trace = !!process.env.RP_TRACE;
const men = Number(process.env.RP_MEN ?? 8);
const near = Number(process.env.RP_NEAR ?? 4);
const ai = process.env.RP_AI ?? 'on';
const gap = Number(process.env.RP_GAP ?? 2);
const region = process.env.RP_REGION ?? 'chest';
/** kill: a lethal round; knock: knocked flat alive (`EnemyManager.knockdown`, 6 m/s away from the player), kept alive. */
const how = process.env.RP_HOW ?? 'kill';

// RP_REAL=1: no frozen clock (a big map such as the Badlands loads on real time), frames waited for on the page's own.
const real = !!process.env.RP_REAL;
const frames = (page, n) => (real ? page.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n) : steady.frames(page, n));

export const before = page => (process.env.OP2_SHEET || real ? undefined : steady.install(page, { seed: Number(process.env.RP_SEED ?? 1) }));

export default async function (page, h0) {
  const sheet = !!process.env.OP2_SHEET;
  const h = sheet || real ? h0 : steady.helpers(page, h0);
  if (!sheet && !real) await steady.ready(page);
  for (let i = 0; i < 1500; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(96);
  }
  const setup = await page.evaluate(async ({ men, near, ai, gap, region, how }) => {
    const lab = window.__lab;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    const { DevFlags } = await import('/src/core/devflags.ts');
    lab.settings.progression = false;
    lab.flags.progression = false;
    lab.flags.gibbing = false;
    lab.settings.overlay = false;
    ctx.player.modifiers.invulnerable = true;
    ctx.render.viewScene.visible = false;
    const canvas = document.querySelector('canvas');
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    // The gun's torch would wash the pile out at this range.
    for (const id of [...(ctx.weapons.fitted ?? [])]) if (String(id).endsWith('Light')) ctx.weapons.fitted.delete(id);
    ctx.enemies.killAll('lab');
    ctx.enemies.reset();
    lab.spawner.clearBodies();
    if (lab.paused) lab.togglePause();
    const p0 = ctx.player.position.clone();
    const fx = -Math.sin(ctx.player.yaw), fz = -Math.cos(ctx.player.yaw);
    // A tight bunch 4..6 m ahead, so the bodies fall on each other.
    const es = [];
    for (let i = 0; i < men; i++) {
      const col = i % 4, row = Math.floor(i / 4);
      const side = (col - 1.5) * 0.55;
      const ahead = near + row * 0.6;
      const at = new V(p0.x + fx * ahead + fz * side, p0.y, p0.z + fz * ahead - fx * side);
      const e = lab.spawner.place(i % 2 ? 'husk' : 'trooper', at, ai);
      if (e) { e.attacks = []; e.barkAt = Infinity; e.behaviours = []; e.behaviour = null; e.mode = 'hold'; e.face = 'player'; }
      if (e) es.push(e);
    }
    const look = new V(p0.x + fx * (near + 0.6), p0.y - 0.2, p0.z + fz * (near + 0.6));
    const r = { es, frame: 0, killAt: 90, physicalAtKill: -1 };
    const tick = () => {
      requestAnimationFrame(tick);
      const f = r.frame++;
      // Every one dies within a second, on its feet, a round in the chest: the ones in front fall on the ones behind.
      if (how === 'knock') for (const e of es) if (e.alive) e.health = e.maxHealth;
      if (f === r.killAt) r.physicalAtKill = es.filter(e => e.physical).length;
      if (f >= r.killAt) {
        const k = Math.floor((f - r.killAt) / gap);
        const e = es[k];
        if (e && e.alive && (f - r.killAt) % gap === 0) {
          const bone = Math.max(0, e.char.rig.bones.findIndex(b => b.region === region));
          const point = new V().setFromMatrixPosition(e.char.bones[bone].matrixWorld);
          const dir = point.clone().sub(ctx.player.eye).normalize();
          if (how === 'knock') ctx.enemies.knockdown(e, new V(dir.x, 0, dir.z).normalize(), 6);
          else ctx.enemies.applyDamage(e, { amount: 9000, type: 'bullet', point, dir, force: 30, source: 'smg', region, bone });
        }
      }
      const aim = look.clone().sub(ctx.player.eye);
      ctx.player.yaw = Math.atan2(-aim.x, -aim.z);
      ctx.player.pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
    };
    requestAnimationFrame(tick);
    window.__rp = r;
    return { men: es.length, alwaysOn: DevFlags.alwaysOn };
  }, { men, near, ai, gap, region, how });
  // RP_SKIP_MS: let the scene run this long before the sheet's first frame (the shots start 1.44 s in).
  if (process.env.RP_SKIP_MS) await h.sleep(Number(process.env.RP_SKIP_MS));
  if (!trace) return setup;
  const probe = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const r = window.__rp;
    const LIVING = (1 << 10) | (1 << 11);
    const out = { frame: r.frame, physicalAtKill: r.physicalAtKill, bodies: [] };
    const hips = [];
    for (const e of r.es) {
      const b = ctx.gore.owned.get(e.char);
      const rag = b?.rag;
      const row = { alive: e.alive, physicalWhenAlive: e.physical, owned: !!b, active: !!rag?.active, livingFlag: !!rag?.livingLegs, living: 0, colliders: 0, groups: [], bent: 0, worst: 0, solverSelf: null };
      if (rag?.active) {
        const seen = new Set();
        for (const part of rag.parts) {
          for (let i = 0, n = part.body.numColliders(); i < n; i++) {
            const c = part.body.collider(i);
            row.colliders++;
            const g = c.collisionGroups();
            if ((g >>> 16) & LIVING) row.living++;
            seen.add(((g >>> 16) & 0xffff).toString(2) + '/' + (g & 0xffff).toString(2));
            const s = c.solverGroups();
            // Does a body's own part solve contacts with its own other parts? (its membership in its own filter)
            row.solverSelf = (((s >>> 16) & s) & 0xffff) !== 0;
          }
          if (part.parent) {
            const q = part.parent.body.rotation();
            const c = part.body.rotation();
            // Relative rotation from bind (identity at bind): its angle.
            const w = Math.abs(q.w * c.w + q.x * c.x + q.y * c.y + q.z * c.z);
            const ang = 2 * Math.acos(Math.min(1, w));
            if (ang > 2.0) row.bent++;
            if (ang > row.worst) row.worst = ang;
          }
        }
        row.groups = [...seen];
        // Joints still marked held on the animation (stage 4b's hold) with no hold running: their ligaments are skipped.
        const m = rag.muscle;
        row.firm = m ? rag.parts.filter(p => p.parent && p.muscle && p.muscle.firm > 0).length : 0;
        row.firmFull = m ? rag.parts.filter(p => p.parent && p.muscle && p.muscle.firm >= 1).length : 0;
        row.collapse = !!m?.collapse;
        row.worst = +row.worst.toFixed(2);
        const t = rag.parts[0].body.translation();
        hips.push({ x: t.x, y: t.y, z: t.z });
        row.hips = [+t.x.toFixed(2), +t.y.toFixed(2), +t.z.toFixed(2)];
      }
      out.bodies.push(row);
    }
    // Hips closer than 0.22 m to another's: the two lie inside each other.
    let inside = 0;
    for (let i = 0; i < hips.length; i++) for (let j = i + 1; j < hips.length; j++) {
      const a = hips[i], b = hips[j];
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.22) inside++;
    }
    out.hipsInside = inside;
    return out;
  });
  await frames(page, 90 + gap * men + 20);
  const early = await probe();
  await frames(page, 240);
  const late = await probe();
  return { ...setup, early, late };
}
