// The Guided Heavy Missile's blast (src/fx/recipes/megaBlast.ts) from the cockpit, the chase camera and the side, on one page
// load: a motion sheet a view, on the frozen clock, so two builds can be laid side by side.
//
//   HM_SITE=office node tools/shot.mjs --port <yours> --wait 0 --w 1440 --h 900 --dpr 2 --timeout 280 \
//     --url "/?contract=crucible&map=office&time=day&autostart=1&dev=1" --script tools/scripts/heavy-missile.mjs --out tools/out/<you>/day.png
//
// HM_SITE   office (a street; time=day or time=night in the URL), outpost (?contract=outpost&map=outpost: open ground, night),
//           proving (?contract=proving_ground: open ground, moonlight), here (any map: from where the run starts)
// HM_VIEWS  cockpit,chase,side,fly (default the first three). `fly` is the missile in the air, side on; `above` looks down
//           at the crater
// HM_TIMES  milliseconds after the blast to photograph
// HM_VIDEO  1 writes an mp4 of each view as well (HM_SECONDS long, 31 frames a second)
// HM_KIND   sam or desert: the other two callers of megaBlast instead of the missile. plain: the missile's blast with the look
//           every other caller has, which is what the missile had until 2026-12-25
// HM_QUALITY  0 to 3, the graphics preset (default the page's own). HM_CALM=1 turns "Reduce screen flashes" on
// HM_MOB    men standing in the blast
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as steady from './lib/steady.mjs';

const SITES = {
  here: {},
  office: { feet: [52, 0, 47], target: [-2, 0, 36], sideFar: [-60, 7, 46] },
  outpost: { feet: [58, 0, 36], target: [-2, 0, 36], sideFar: [-2, 8, 96] },
  proving: { feet: [0, 0, 20], target: [0, 0, -40], sideFar: [60, 7, -40] },
};
const env = process.env;
const TIMES = (env.HM_TIMES ?? '0,32,64,112,176,256,368,512,720,992,1392,1904,2608,3600,5200,7200').split(',').map(Number);
const VIEWS = (env.HM_VIEWS ?? 'cockpit,chase,side').split(',');
const site = SITES[env.HM_SITE ?? 'office'];

export const before = page => steady.install(page, { seed: 1 });

export default async function heavyMissile(page, h0) {
  const h = steady.helpers(page, h0);
  await steady.ready(page, { until: 'window.__op2?.game?.state === "playing"', timeout: 150000 });
  await steady.frames(page, 40);
  const out = {};
  if (env.HM_CALM === '1') await page.evaluate(async () => { (await import('/src/render/post/PostState.ts')).FlashSetting.reduced = true; });
  if (env.HM_QUALITY) await page.evaluate(q => window.__op2.ctx.render.setQuality(q), Number(env.HM_QUALITY));
  out.setup = await page.evaluate(([given, mob]) => {
    let s = given;
    const { ctx } = window.__op2;
    const V = ctx.player.position.constructor;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
    ctx.player.modifiers.invulnerable = true;
    // No fixed site: from where the run starts, 60 m down the flattest clear line there is.
    if (!s.feet) {
      const from = ctx.player.position, floor = (x, z) => ctx.world.nav.groundHeight(x, from.y + 30, z);
      let best = Infinity;
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, X = Math.sin(a), Z = Math.cos(a);
        const up = from.clone().setY(from.y + 2);
        const wall = ctx.physics.raycast(up, new V(X, 0, Z), 95, 1);
        let rough = wall ? 95 - wall.distance : 0;
        for (let d = 5; d < 95; d += 5) rough += Math.abs((floor(from.x + X * d, from.z + Z * d) ?? 99) - from.y);
        if (!(rough < best)) continue;
        best = rough;
        const y = floor(from.x + X * 60, from.z + Z * 60) ?? from.y;
        s = { feet: from.toArray(), target: [from.x + X * 60, y, from.z + Z * 60], sideFar: [from.x + X * 60 + Z * 60, y + 8, from.z + Z * 60 - X * 60] };
      }
    }
    const at = new V(...s.target);
    const feet = new V(...s.feet);
    const f = ctx.progression.frame;
    f.board(feet, Math.atan2(feet.x - at.x, feet.z - at.z), Infinity, false,
      { leftArm: 'rotaryL', rightArm: 'cannonR', shoulders: ['wireBomb'], legs: 'legsStandard', cockpit: 'cockpitStandard', engine: 'engineStandard' });
    const wire = f.guns.shoulders.find(w => w.kind === 'wire');
    const cam = { on: null, look: new V() };
    ctx.render.beforeDraw.add(() => {
      if (!cam.on) return;
      const c = ctx.render.camera;
      // Beside the missile and a little ahead of it, drifting back along its trail.
      const m = cam.chase && wire.missile;
      if (m?.live) {
        cam.look.copy(m.pos).x += 4;
        cam.on.set(m.pos.x - 3 + m.age * 5, 5.2, at.z + 8);
      }
      c.position.copy(cam.on);
      c.up.set(0, 1, 0);
      c.lookAt(cam.look);
      c.updateMatrixWorld(true);
    });
    window.HM = {
      wire: !!wire, at, V,
      view(name) {
        f.setThirdPerson(name !== 'cockpit');
        cam.on = name === 'side' ? new V(...s.sideFar) : name === 'above' ? new V(at.x + 14, at.y + 42, at.z + 24) : name === 'fly' ? new V(at.x + 40, 4.5, at.z + 9) : null;
        cam.chase = name === 'fly';
        cam.look.set(at.x, at.y + (name === 'fly' ? 4 : name === 'above' ? 0 : 13), at.z);
        for (const el of document.querySelectorAll('.hud')) el.style.visibility = name === 'cockpit' || name === 'chase' ? '' : 'hidden';
        ctx.fx.clear?.();
        const seat = ctx.progression.callInsManager.seats.seat;
        const e = seat.view.position;
        seat.yaw = Math.atan2(e.x - at.x, e.z - at.z);
        seat.pitch = Math.atan2(at.y + 5 - e.y, Math.hypot(at.x - e.x, at.z - e.z));
      },
      crowd(n) {
        for (let i = 0; i < n; i++) {
          const a = i * 2.4, r = 6 + (i / n) * 40;
          ctx.enemies.spawn?.('trooper', new V(at.x + Math.cos(a) * r, 0.1, at.z + Math.sin(a) * r * 0.45));
        }
      },
      async boom(kind) {
        const p = at.clone().setY(at.y + 0.3);
        if (!kind) { wire.missile.live = true; wire.detonate(p); return; }
        const { megaBlast } = await import('/src/fx/recipes/megaBlast.ts');
        if (kind === 'sam') megaBlast(ctx, p, 16 / 70, { source: 'quiver_sam', cosmetic: true, placed: true });
        else if (kind === 'plain') megaBlast(ctx, p, 1, { source: 'wireBomb' });
        else megaBlast(ctx, p, 1.3, { source: 'nuke', cosmetic: true });
      },
      fly() {
        wire.launch(new V(at.x + 44, 4, at.z), new V(at.x - 60, 4, at.z), new V(-1, 0, 0), null);
      },
    };
    const tidy = document.createElement('style');
    tidy.textContent = '.lab-hint { display: none !important }';
    document.head.append(tidy);
    window.HM.crowd(mob);
    return { wire: !!wire, floor: at.y, quality: ctx.render.qualityLevel };
  }, [site, Number(env.HM_MOB ?? 0)]);

  const video = env.HM_VIDEO === '1';
  for (const view of VIEWS) {
    await page.evaluate(v => window.HM.view(v), view);
    // The seat plays its start-up over the first seconds of the cockpit.
    await steady.frames(page, view === 'cockpit' ? 260 : 45);
    // The second call: the seat's eye has moved to the new view.
    await page.evaluate(v => window.HM.view(v), view);
    await steady.frames(page, 3);
    const name = `${basename(env.HM_NAME ?? env.HM_SITE ?? 'office')}-${view}`;
    const dir = join(h.outDir, `${name}-frames`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    if (view === 'fly') await page.evaluate(() => window.HM.fly());
    else await page.evaluate(k => window.HM.boom(k), env.HM_KIND ?? '');
    const times = video ? Array.from({ length: Math.round(Number(env.HM_SECONDS ?? 8) * 31.25) }, (_, i) => i * 32) : TIMES;
    let done = 0;
    for (let i = 0; i < times.length; i++) {
      const target = Math.round(times[i] / steady.FRAME_MS) + 1;
      await steady.frames(page, target - done);
      done = target;
      await page.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
    if (video) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '31.25', '-i', join(dir, '%04d.jpg'), '-vf', 'scale=1440:-2', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', join(h.outDir, `${name}.mp4`)]);
    else execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, '%04d.jpg'), '-vf', 'scale=720:-2,tile=4x4', '-frames:v', '1', '-q:v', '3', join(h.outDir, `${name}.jpg`)]);
    out[view] = await page.evaluate(() => {
      const { ctx } = window.__op2;
      return { draws: ctx.render.renderer.info.render.calls, frameHp: Math.round(ctx.progression.frame.health) };
    });
  }
  return out;
}
