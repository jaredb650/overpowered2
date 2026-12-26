// The Distraint Frame's cab, its living sight and its readouts on the Test Range, on a frozen clock so that a flash or a snap can
// be caught. FRAME_SIGHT picks the scenes (cab by default):
//   cab      the consoles and both arm guns at rest: the default guns, then the biggest arms (FRAME_ARMS)
//   mechs    the armour screen's picture for several loadouts
//   sights   every shoulder weapon's sight, its key held on eight men (FRAME_KINDS picks some)
//   wait     what is not ready: one weapon, then five, a trigger pulled too soon, then READY
//   notice   the change of ammunition on an arm and on a shoulder
//   track    the T lock closing on a man, held, and let go
//   hits     a hit, a kill, and the hull thrown
//   boot     the sight putting itself together (from the start of the page: use it alone)
// FRAME_VIEW is cab or chase (default cab). FRAME_DAY=1 puts a day sky over the range. FRAME_SIZES=1 adds 1600x900, 1024x768 and
// 2560x1080 to `cab`. FRAME_CALM=1 turns "Reduce screen flashes" on.
//   node tools/shot.mjs --port 5291 --url "/?map=range&frame=1" --wait 0 --script tools/scripts/frame-sight.mjs --timeout 400 --dpr 2 --w 1440 --h 900 --out tools/out/mech-hud2/x.png
import * as steady from './lib/steady.mjs';

const list = (name, all) => (process.env[name] ?? all).split(',');
const SCENES = list('FRAME_SIGHT', 'cab');
const SIZES = process.env.FRAME_SIZES === '1' ? [[1600, 900], [1024, 768], [2560, 1080]] : [];
const ARMS = list('FRAME_ARMS', 'rotary+cannon40,vulcan30+howitzer105,shotgun+rail,bunker+shield');
const KINDS = list('FRAME_KINDS', 'pod6,plasmaMissiles,storm,wire,mortar,mirv,fpv,laserOrbit,arcNeedle,twinGrenade,shoulderGatling,pointdef,flares');
const CHASE = process.env.FRAME_VIEW === 'chase';

export const before = page => steady.install(page);

/** Takes a page to a pilot in the seat, the start-up done unless `boot`. Shared with the motion sheets' triggers. */
export async function board(page, h0, boot = false) {
  const h = steady.helpers(page, h0);
  await steady.ready(page);
  const seated = () => page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing' && !!window.__op2.ctx.progression.frame?.occupied);
  for (let i = 0; i < 400 && !(await seated()); i++) await steady.frames(page, 5, { grace: 5 });
  await page.evaluate(async ([chase, day, calm]) => {
    const { ctx } = window.__op2;
    ctx.render.setAdaptive(false); // full resolution in a slow headless page
    window.V = ctx.player.position.constructor;
    window.F = () => ctx.progression.frame;
    window.seat = () => ctx.progression.callInsManager.seats.seat;
    window.F().setThirdPerson(chase);
    if (day) {
      await ctx.render.prepareEnvironment('day');
      ctx.render.setAtmosphere('day');
    }
    if (calm) (await import('/src/render/post/PostState.ts')).FlashSetting.reduced = true;
    /** Men in a fan ahead of the Frame, `n` metres out and more. */
    window.men = (count, near, ai = 'off') => {
      const f = window.F().walker.feet, s = window.seat(), c = Math.cos(s.yaw), n = Math.sin(s.yaw);
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * 4.2, z = -near - (i % 3) * 5;
        window.__lab.spawner.place('trooper', new window.V(f.x + x * c + z * n, 0, f.z - x * n + z * c), ai);
      }
    };
    /** Fits shoulder weapons, and gives the seat their lines as a real refit does. */
    window.fit = kinds => {
      window.F().guns.fitShoulders(kinds);
      const { weapons } = window.seat();
      weapons.length = 0;
      weapons.push(...window.F().guns.rows);
    };
    window.clearMen = () => ctx.enemies.killAll('lab');
    window.aimAt = (x, y, z) => {
      const s = window.seat(), e = s.view.position;
      s.yaw = Math.atan2(-(x - e.x), -(z - e.z));
      s.pitch = Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z));
    };
  }, [CHASE, process.env.FRAME_DAY === '1', process.env.FRAME_CALM === '1']);
  if (!boot) {
    await page.mouse.click(300, 400);
    await h.sleep(4300);
  }
  return h;
}

export default async function frameSight(page, h0) {
  const out = {}, on = name => SCENES.includes(name);
  const h = await board(page, h0, on('boot'));
  const errors = () => page.evaluate(() => window.F().guns.glass.waits.map(w => [w.state, w.name, w.word, +w.progress.toFixed(2), +w.left.toFixed(2)].join(' ')));
  if (on('boot')) {
    for (let i = 0; i < 14; i++) {
      await h.shot(`boot-${String(i).padStart(2, '0')}`);
      await h.sleep(200);
    }
    return out;
  }
  if (on('cab')) {
    for (const pair of ARMS) {
      const [left, right] = pair.split('+');
      await page.evaluate(([l, r]) => window.F().guns.fitArms(l, r), [left, right]);
      await h.sleep(900);
      await h.shot(`cab-${left}-${right}`);
      for (const [w, hh] of SIZES) {
        await page.setViewportSize({ width: w, height: hh });
        await h.sleep(300);
        await h.shot(`cab-${left}-${right}-${w}x${hh}`);
      }
      if (SIZES.length) await page.setViewportSize({ width: 1440, height: 900 });
    }
  }
  if (on('mechs')) {
    const kits = JSON.parse(process.env.FRAME_KITS ?? '[{}]');
    for (let i = 0; i < kits.length; i++) {
      out[`mech-${i}`] = await page.evaluate(kit => {
        const f = window.F();
        f.fit({ ...f.loadout, ...kit });
        return Object.values(f.loadout).filter(v => typeof v === 'string').join(' ');
      }, kits[i]);
      await h.sleep(1200);
      await h.shot(`mech-${i}`);
    }
    await page.evaluate(() => {
      const p = window.F().parts;
      p.leftLeg = p.maxLeg * 0.4;
      p.pod = 0.1 * p.pod;
      p.hp = p.maxHp * 0.5;
    });
    await h.sleep(300);
    await h.shot('mech-hurt');
  }
  if (on('notice')) {
    await page.evaluate(() => window.fit(['shoulderGatling', 'pod6']));
    for (const [key, name] of [['2', 'arm'], ['3', 'shoulder']]) {
      await h.press(key, 32);
      await h.sleep(110);
      await h.shot(`notice-${name}-typing`);
      await h.sleep(480);
      await h.shot(`notice-${name}`);
      await h.sleep(1300);
    }
  }
  if (on('wait')) {
    await page.evaluate(() => window.fit(['arcNeedle', 'mirv', 'twinGrenade']));
    await page.mouse.down({ button: 'right' });
    for (let i = 0; i < 60 && !(await page.evaluate(() => window.F().guns.glass.waits[1].state)); i++) await h.sleep(160);
    await page.mouse.up({ button: 'right' });
    await h.sleep(700);
    out.one = await errors();
    await h.shot('wait-one');
    // The trigger pulled on it.
    await page.mouse.down({ button: 'right' });
    await h.sleep(64);
    await h.shot('wait-pressed');
    await page.mouse.up({ button: 'right' });
    for (let i = 0; i < 100 && (await page.evaluate(() => window.F().guns.glass.waits[1].state)) !== 2; i++) await h.sleep(48);
    await h.sleep(64);
    out.ready = await errors();
    await h.shot('wait-ready');
    // Both arms and all three shoulders.
    await page.mouse.down({ button: 'left' });
    await page.mouse.down({ button: 'right' });
    for (let round = 0; round < 6; round++) {
      for (const key of ['g', 'v', 'b']) {
        await h.press(key, 120);
        await h.sleep(160);
      }
    }
    for (let i = 0; i < 60 && !(await page.evaluate(() => window.F().guns.glass.waits[0].state)); i++) await h.sleep(160);
    await page.mouse.up({ button: 'left' });
    await page.mouse.up({ button: 'right' });
    await h.sleep(500);
    out.many = await errors();
    await h.shot('wait-many');
  }
  if (on('sights')) {
    await page.evaluate(() => window.men(8, 30));
    for (const kind of KINDS) {
      await page.evaluate(k => { window.F().guns.silence(); window.fit([k]); }, kind);
      await h.sleep(400);
      await page.keyboard.down('g');
      await h.sleep(kind === 'storm' ? 520 : 330);
      await h.shot(`sight-${kind}-1`);
      await h.sleep(kind === 'wire' ? 900 : 1500);
      out[kind] = await page.evaluate(() => { const c = window.F().guns.glass.cue; return { ...c, at: !!c.at }; });
      await h.shot(`sight-${kind}-2`);
      await page.evaluate(() => window.fit(['pod6'])); // reset with nobody painted, so nothing goes up as the key does
      await page.keyboard.up('g');
      await h.sleep(700);
    }
    await page.evaluate(() => window.clearMen());
  }
  if (on('track')) {
    await page.evaluate(() => {
      window.men(1, 30);
      const f = window.F().walker.feet, yaw = window.seat().yaw;
      window.aimAt(f.x - Math.sin(yaw) * 30, f.y + 1.2, f.z - Math.cos(yaw) * 30); // the chase camera stands to one side
    });
    await h.sleep(400);
    await page.keyboard.down('t');
    for (const ms of [32, 64, 96, 400]) {
      await h.sleep(ms);
      await h.shot(`track-${ms}`);
    }
    await page.keyboard.up('t');
    await h.press('t', 32);
    await h.sleep(80);
    await h.shot('track-gone');
    await page.evaluate(() => window.clearMen());
    await h.sleep(500);
  }
  if (on('hits')) {
    for (const kind of ['body', 'armor', 'kill']) {
      await page.evaluate(k => window.__op2.ctx.hud.hitMarker(k), kind);
      await h.sleep(64);
      await h.shot(`hit-${kind}`);
      await h.sleep(500);
    }
    await page.evaluate(() => window.F().balance.hit?.(9999));
    out.balance = await page.evaluate(() => Object.keys(window.F().balance));
    await h.sleep(160);
    await h.shot('staggered');
  }
  return out;
}
