// The Distraint Frame's rear hatch, the climb in and the cockpit startup, on a frozen clock (same picture every run).
// With shot.mjs it takes stills of the open hatch; with sheet.mjs it starts a climb or a startup for the sheet to film.
//   BOARD_KIT     chassis ids, comma separated, or "all" (default cockpitStandard)
//   BOARD_FROM    rear | side | front: where the pilot stands for the climb (default rear)
//   BOARD_START   climb (default) or seated: with sheet.mjs, what the first frame is
//   BOARD_VIEWS   stills: indexes into VIEWS, comma separated (default all)
//   BOARD_AT      stills of the climb or startup instead, at these milliseconds, comma separated
//   BOARD_SPOT    x,y,z: park the machine there instead of where the map put it
//   BOARD_REDUCED flash | motion: "Reduce screen flashes" on, or prefers-reduced-motion
//   BOARD_THIRD   1: chase view
//   BOARD_HUD     1: keep the HUD in the stills
//   node tools/shot.mjs --port 5293 --url "/?map=range&frame=1" --script tools/scripts/frame-boarding.mjs --wait 0 --dpr 2 --w 1440 --h 900 --out tools/out/<you>/x.png
//   BOARD_FROM=side node tools/sheet.mjs --port 5293 --url "/?map=range&frame=1" --script tools/scripts/frame-boarding.mjs --frames 24 --every 64 --out tools/out/<you>/climb.png
import * as steady from './lib/steady.mjs';

const KITS = (process.env.BOARD_KIT ?? 'cockpitStandard').split(',');
const FROM = process.env.BOARD_FROM ?? 'rear';
const FILM = !!process.env.OP2_SHEET;
// Metres from the hatch, angle off straight behind (radians), and the eye's height over the ground: on foot, then on a
// ledge or in the air, where the whole cab shows.
const VIEWS = [
  ['5m-ground', 5, 0, 1.62], ['4m-ground-left', 4, 0.6, 1.62], ['3m-level', 3, 0, 5.2], ['2m-level-right', 2, -0.7, 5.2], ['3m-high-left', 3, 0.9, 6],
];
const PICK = process.env.BOARD_VIEWS?.split(',').map(Number) ?? VIEWS.map((_, i) => i);

export async function before(page) {
  if (process.env.BOARD_REDUCED === 'motion') await page.emulateMedia({ reducedMotion: 'reduce' });
  if (!FILM) await steady.install(page, { seed: 1 });
}

export default async function frameBoarding(page, h0) {
  const h = FILM ? h0 : steady.helpers(page, h0);
  if (!FILM) await steady.ready(page);
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2.ctx.progression.frame?.occupied)) break;
    await h.sleep(64);
  }
  await page.evaluate(async ([flash, spot]) => {
    const { ctx } = window.__op2;
    window.V = ctx.player.position.constructor;
    window.F = ctx.progression.frame;
    const kit = await import('/src/frame/loadout.ts');
    window.chassis = kit.FRAME_PART_ORDER.filter(id => kit.FRAME_PARTS[id].slot === 'cockpit');
    window.kitOf = id => kit.fitPart(kit.defaultLoadout(), id);
    window.home = window.F.walker.feet.clone();
    if (spot) window.home.set(...spot);
    window.facing = window.F.walker.viewYaw;
    if (flash) (await import('/src/render/post/PostState.ts')).FlashSetting.reduced = true;
    // The pilot `r` metres from the hatch (or from the hips, with `back` 0) and `a` off straight behind, looking at the hatch.
    window.standAt = (r, a, eye, look = 4.95, back = 2.5) => {
      const yaw = window.facing + a, p = window.home;
      const ox = p.x + Math.sin(window.facing) * back, oz = p.z + Math.cos(window.facing) * back;
      const at = new window.V(ox + Math.sin(yaw) * r, p.y + eye - 1.62, oz + Math.cos(yaw) * r);
      ctx.player.teleport(at, yaw);
      const hx = p.x + Math.sin(window.facing) * 2.5 - at.x, hz = p.z + Math.cos(window.facing) * 2.5 - at.z;
      ctx.player.yaw = Math.atan2(-hx, -hz);
      ctx.player.pitch = Math.atan2(p.y + look - (at.y + 1.62), Math.hypot(hx, hz));
    };
  }, [process.env.BOARD_REDUCED === 'flash', process.env.BOARD_SPOT?.split(',').map(Number)]);
  const kits = KITS[0] === 'all' ? await page.evaluate(() => window.chassis) : KITS;
  const out = { kits };
  const park = async id => {
    await page.evaluate(k => { const f = window.F; f.leave(true); f.deploy(window.home, window.facing, window.kitOf(k)); }, id);
    await h.sleep(1100);
  };
  const start = async id => {
    await park(id);
    if (process.env.BOARD_START === 'seated') {
      await page.evaluate(([k, third]) => { window.F.board(window.home, window.facing, Infinity, false, window.kitOf(k)); if (third) window.F.setThirdPerson(true); }, [id, process.env.BOARD_THIRD === '1']);
    } else {
      const [r, a] = FROM === 'front' ? [4.4, Math.PI - 0.05] : FROM === 'side' ? [4.4, Math.PI / 2] : [5, 0.1];
      await page.evaluate(([r, a]) => window.standAt(r, a, 1.62, 4.7, 0), [r, a]);
      await h.sleep(240);
      await page.evaluate(() => window.F.enter());
    }
  };
  await page.addStyleTag({ content: '.lab-hint { visibility: hidden !important; }' });
  if (FILM) {
    await start(kits[0]);
    return out;
  }
  if (process.env.BOARD_HUD !== '1') await page.addStyleTag({ content: '.hud, .lab, .lab-hint, [class^="lab-"] { visibility: hidden !important; }' });
  if (process.env.BOARD_AT) {
    for (const id of kits) {
      await start(id);
      let now = 0;
      for (const ms of process.env.BOARD_AT.split(',').map(Number)) {
        await h.sleep(ms - now);
        now = ms;
        await h0.shot(`${id}-${FROM}-${ms}`);
      }
    }
    return out;
  }
  await page.evaluate(() => { window.__op2.ctx.render.viewScene.visible = false; });
  for (const id of kits) {
    await park(id);
    for (const i of PICK) {
      const [name, r, a, eye] = VIEWS[i];
      await page.evaluate(v => window.standAt(...v), [r, a, eye]);
      await h.sleep(32);
      await page.evaluate(v => window.standAt(...v), [r, a, eye]);
      await h.sleep(16);
      await h0.shot(`${id}-${name}`);
    }
  }
  return out;
}
