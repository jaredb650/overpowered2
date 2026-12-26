// The Office coming apart, one scene at a time, from a fixed camera. A trigger for tools/sheet.mjs (motion sheet and mp4):
//
//   OFFICE_SCENE=wall node tools/sheet.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1" \
//     --script tools/scripts/office-structure.mjs --until "window.__op2?.game?.state === 'playing'" --frames 60 --every 48 --pick 12 \
//     --dpr 1 --w 1440 --h 900 --out tools/out/<you>/wall.png --video tools/out/<you>/wall.mp4
//
// or for shot.mjs, which then takes OFFICE_AT (ms after the first burst, comma list) as stills.
// Scenes: wall, inside, partition, floor, wing, tower, flat; canopy, scaffold, escape, gondola, sign, bridge; park, implode, implodeIn, implodeOut, implodeSide, core, legs, ramp, booth. Aircraft shot down over it, with contract=outpost: gunship, gunshipIn, transport, ac130. Each is { eye, look, blasts: [[ms, x, y, z, source, radius, damage]] }.
// `ruins` is the player's own view: the building is already flat, and a wave comes over the rubble until it is finished.
import * as steady from './lib/steady.mjs';

const line = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// Every support of the car park's ground floor, and the side its charge is thrown at.
const LEGS = [...[-12, 0, 12].flatMap(z => [[46, z, 1], [59, z, -1]]), ...[-17.55, -6, 6, 19.55].flatMap(z => [[40.45, z, 1], [69.55, z, -1]])];
export const SCENES = {
  // A rocket through the front wall, from the plaza and from the room behind it.
  wall: { eye: [-9, 1.8, 28], look: [-15, 2.2, 18], blasts: [[200, -15, 1.5, 18.2, 'rocket', 8, 100]] },
  inside: { eye: [-19, 1.7, 8], look: [-14, 1.5, 18], blasts: [[200, -15, 1.5, 18.2, 'rocket', 8, 100]] },
  partition: { eye: [2, 6.1, -4], look: [8, 5.6, -10], blasts: [[200, 8, 5.6, -5.8, 'rocket', 8, 100]] },
  // Three into the first floor from below: it cracks, then the middle of the room comes down.
  floor: { eye: [-24, 1.7, 13], look: [-13, 3.4, 2], blasts: line(5, i => [200 + i * 700, -14 + (i % 3) * 2.4, 4.0, 3 + (i % 2) * 2.4, 'rocket', 8, 100]) },
  // The front goes bay by bay until the floors behind it have nothing to stand on.
  wing: { eye: [6, 7, 38], look: [-14, 4, 14], blasts: line(7, i => [200 + i * 450, -27 + i * 4.6, 1.6 + (i % 2) * 4, 17.6, 'airstrike', 12, 900]) },
  tower: { eye: [30, 9, 49], look: [-10, 21, -6], blasts: line(14, i => [200 + i * 260, -26 + (i % 5) * 6.5, 1.6, i < 5 ? 17.4 : i < 10 ? -17.4 : -5.8, 'ac130_105mm', 13.5, 680]) },
  // What hangs on the outside goes with the wall it hangs from.
  canopy: { eye: [17, 2.2, 34], look: [5, 3.4, 20], blasts: [[200, 1, 4.4, 18.6, 'rocket', 8, 100], [1500, 6.5, 4.4, 18.6, 'rocket', 8, 100]] },
  scaffold: { eye: [-47, 4, 20], look: [-29, 3.6, 7], blasts: [[200, -28.6, 3.4, 8, 'rocket', 8, 100], [1400, -28.6, 3.2, 12.5, 'rocket', 8, 100]] },
  escape: { eye: [5, 3.4, -31], look: [15, 4, -18], blasts: [[200, 13.5, 3.2, -18.6, 'rocket', 8, 100], [1400, 16, 3.2, -18.6, 'rocket', 8, 100], [2600, 10.8, 3.4, -18.6, 'rocket', 8, 100]] },
  gondola: { eye: [28, 3, 34], look: [18, 7, 18], blasts: [[200, 13.4, 9.4, 18.6, 'rocket', 8, 100], [900, 22, 9.4, 18.6, 'rocket', 8, 100]] },
  sign: { eye: [33, 2.2, 6], look: [34, 9, -13], blasts: [[200, 40.6, 9, -13.4, 'satchel', 10.5, 420]] },
  bridge: { eye: [35, 2, 6], look: [33, 5.4, -10], blasts: [[200, 34, 4.4, -8, 'rocket', 8, 100], [1500, 32, 4.4, -10, 'rocket', 8, 100], [2700, 36, 4.4, -10, 'rocket', 8, 100]] },
  // The car park: a bay at a time off its columns, and a length out of the ramp.
  park: { eye: [31, 8, 41], look: [50, 4, 4], blasts: line(4, i => [200 + i * 700, 46, 1.6, 12 - i * 9, 'ac130_105mm', 13.5, 680]) },
  // One satchel on every support, thrown by the weapon, one press of the trigger. From the office's roof, from the drive-in under the decks, from the plaza.
  implode: { eye: [25, 13.5, 15], look: [56, 1.5, 0], satchels: LEGS, blasts: [[200, 'trigger']] },
  implodeIn: { eye: [50, 1.7, 18.6], look: [57, 2.4, -4], satchels: LEGS, blasts: [[200, 'trigger']] },
  implodeOut: { eye: [37.5, 1.8, 33], look: [55, 5, 6], satchels: LEGS, blasts: [[200, 'trigger']] },
  // Three on one side only.
  implodeSide: { eye: [25, 13.5, 15], look: [56, 1.5, 0], satchels: LEGS.filter(([x, z]) => x < 41 && z > -10), blasts: [[200, 'trigger']] },
  implodeSideIn: { eye: [33, 2, 24], look: [44, 3.6, 10], satchels: LEGS.filter(([x, z]) => x < 41 && z > -10), blasts: [[200, 'trigger']] },
  // The charges on what the office's own floors lie on inside.
  core: { eye: [30, 14, 52], look: [-6, 12, -2], satchels: [[-25.8, -6, 0, 1], [-21.4, -6, 0, 1], [-15.1, -6, 0, 1], [-11.9, -6, 0, 1], [-5.6, -6, 0, 1], [0.8, -6, 0, 1], [7.2, -6, 0, 1], [12.6, -6, 0, 1], [-4, -8, -1], [2, -8, -1], [6, -8, 1], [0, 12, 1], [10, 12, -1]], blasts: [[200, 'trigger']] },
  legs: { eye: [-41, 2, 24.5], look: [-31.5, 2.6, 9], blasts: [[200, -30, 0.3, 10, 'satchel', 10.5, 420]] },
  ramp: { eye: [60.2, 2.6, 8.6], look: [65.6, 1.4, 1.5], blasts: [[200, 64, 1.4, 6, 'rocket', 8, 100], [1200, 65.6, 1.5, 4.5, 'rocket', 8, 100], [2200, 65, 1.6, 5, 'rocket', 8, 100]] },
  // The ticket office and its louvred plant go over whole.
  booth: { eye: [50, 2.6, 38], look: [58, 2.6, 22], blasts: [[200, 58.5, 2.4, 26, 'rocket', 8, 100], [900, 59.5, 2, 25.8, 'rocket', 8, 100], [1600, 62.5, 2, 25.2, 'rocket', 8, 100], [2300, 55, 1.4, 26, 'rocket', 8, 100], [3000, 55, 1.4, 26, 'rocket', 8, 100]] },
  // Outside: a street lamp, and the mast at a gate.
  lamp: { eye: [-28, 1.7, 36], look: [-19, 3.4, 45], blasts: [[200, -19.5, 0.4, 44.2, 'rocket', 8, 100]] },
  mast: { eye: [20, 1.7, -22], look: [30, 3, -33], blasts: [[200, 29.4, 0.4, -31, 'rocket', 8, 100]] },
  shelter: { eye: [-31.5, 1.7, 41.5], look: [-37.5, 1.3, 49], blasts: [[200, -36, 0.6, 47.6, 'rocket', 8, 100]] },
  fountain: { eye: [-2.5, 2.4, 39.5], look: [4, 0.2, 33.5], blasts: [[200, 0.6, 0.5, 36, 'rocket', 8, 100]] },
  container: { eye: [-48, 2.6, 7], look: [-39.5, 1, 0.5], blasts: [[200, -38, 0.6, 2.6, 'rocket', 8, 100], [900, -40, 0.6, 2.6, 'rocket', 8, 100]] },
  pen: { eye: [-49.5, 2.6, -4], look: [-41.5, 0.8, -11.5], blasts: [[200, -43, 0.6, -13.2, 'rocket', 8, 100], [1000, -40, 1, -8, 'rocket', 8, 100], [1500, -41, 1, -8, 'rocket', 8, 100]] },
  yard: { eye: [-51, 2, 10.5], look: [-57, 0.7, 6], blasts: [[200, -55.6, 0.5, 6, 'rocket', 8, 100], [900, -55.8, 0.5, 5, 'rocket', 8, 100]] },
  dumpster: { eye: [-29, 2, 9.5], look: [-34, 0.6, 5.5], blasts: [[200, -32.7, 0.6, 4.2, 'rocket', 8, 100], [900, -32.8, 0.6, 4, 'rocket', 8, 100]] },
  dock: { eye: [6.5, 2.4, -33], look: [13.5, 1.4, -25.5], blasts: [[200, 12, 0.6, -29, 'rocket', 8, 100], [1500, 14.6, 0.6, -28.6, 'rocket', 8, 100]] },
  alley: { eye: [2, 2, -35], look: [6, 0.8, -26], blasts: [[200, 9, 0.5, -29.6, 'rocket', 8, 100], [900, -2, 0.5, -21.4, 'rocket', 8, 100]] },
  promenade: { eye: [21, 1.9, 31.5], look: [17, 0.6, 38], blasts: [[200, 17, 0.4, 37.6, 'rocket', 8, 100], [900, 22.6, 0.4, 35, 'rocket', 8, 100]] },
  kerb: { eye: [27, 1.5, 41], look: [20, 0.6, 46], blasts: [[200, 21, 0.4, 45, 'rocket', 8, 100]] },
  // Aircraft shot down over it (contract=outpost, which has the enemy's). `air`: kind, where it comes from, what it falls on, how far short of that it is hit.
  gunship: { eye: [31, 24, 33], look: [11, 7.5, 8], blasts: [], air: ['gunship', [62, 24, 34], [12, 24, 8], 28] },
  gunshipIn: { eye: [21.5, 1.7, 14.5], look: [13, 3.6, 8], blasts: [], air: ['gunship', [62, 24, 34], [12, 24, 8], 28] },
  transport: { eye: [33, 24, 27], look: [52, 7, 3], blasts: [], air: ['transport', [54, 26, 62], [52, 24, 4], 40] },
  ac130: { eye: [38, 30, 46], look: [3, 7, 4], blasts: [], air: ['ac130', null, [6, 9, 2]] },
  flat: { eye: [52, 24, 62], look: [0, 6, 0], blasts: [[200, 0, 2, 0, 'nuke', 90, 20000]] },
};

export const before = page => steady.install(page, { seed: 1 });

export default async function (page, h0) {
  const h = steady.helpers(page, h0);
  const scene = { ...SCENES[process.env.OFFICE_SCENE ?? 'wall'] };
  // OFFICE_VIEW="x,y,z,x,y,z" looks at the same scene from elsewhere: eye, then target.
  const view = (process.env.OFFICE_VIEW ?? '').split(',').map(Number);
  if (view.length === 6) Object.assign(scene, { eye: view.slice(0, 3), look: view.slice(3) });
  await steady.ready(page, { until: "window.__op2?.game?.state === 'playing'", timeout: 240000 });
  if (process.env.OFFICE_SCENE === 'ruins') return ruins(page, h);
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player;
    p.modifiers.invulnerable = true;
    p.teleport(p.position.clone().set(-30, 0.1, 44), 0);
    ctx.viewmodel.root.visible = false;
    ctx.waves.nextWaveIn = 1e9;
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
  });
  await h.sleep(1200);
  // Walks up to each support and throws one at it.
  for (const [x, z, dx, dz = 0] of scene.satchels ?? []) {
    await page.evaluate(([x, z, dx, dz]) => {
      const { ctx } = window.__op2, p = ctx.player;
      if (ctx.weapons.current !== 'satchel') { ctx.weapons.give('satchel'); ctx.weapons.switchTo('satchel'); }
      p.teleport(p.position.clone().set(x + dx * 2, 0.05, z + dz * 2), Math.atan2(dx, dz));
      p.pitch = -0.12;
    }, [x, z, dx, dz]);
    await h.sleep(400);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
    await h.sleep(60);
    await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await h.sleep(700);
  }
  if (scene.satchels) await page.evaluate(() => { const { ctx } = window.__op2, p = ctx.player; console.log('planted', ctx.combat.projectiles.stickyCount('satchel')); window.__planted = ctx.combat.projectiles.stickyCount('satchel'); p.teleport(p.position.clone().set(-30, 0.1, 44), 0); });
  await page.evaluate(scene => {
    const { ctx } = window.__op2, v = a => ctx.player.position.clone().set(...a);
    const { camera } = ctx.render, draw = ctx.render.render.bind(ctx.render);
    const eye = v(scene.eye), look = v(scene.look);
    // The world culls and lights by the camera, so it is moved for every frame, not only the picture.
    ctx.render.render = () => { ctx.viewmodel.root.visible = false; camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look); camera.fov = 72; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); draw(); };
    window.__office = () => {
      const c = ctx.world.objects.destruction.getCluster('office'), o = {};
      for (const n of c.nodes) o[n.state] = (o[n.state] ?? 0) + 1;
      return { ...o, planted: window.__planted, ...c.frame.census(), bodies: ctx.world.objects.destruction.activeDynamicBodies };
    };
    for (const [ms, x, y, z, source, radius, damage] of scene.blasts) {
      setTimeout(() => {
        if (x === 'trigger') { ctx.input.simulate('aim', true); setTimeout(() => ctx.input.simulate('aim', false), 60); }
        else if (source === 'nuke') ctx.world.objects.nukeSweep(v([x, y, z]), 340);
        else ctx.combat.explode(v([x, y, z]), { radius, damage, kind: 'rocket', source, team: 'player' });
      }, ms);
    }
  }, scene);
  if (scene.air) {
    const falls = await page.evaluate(([kind, from, over, lead]) => {
      const { ctx } = window.__op2, v = a => ctx.player.position.clone().set(...a), at = v(over);
      const sys = ctx.enemies.vehicles, callins = ctx.progression.callInsManager;
      window.__down = false;
      if (kind === 'ac130') { callins.callAt('ac130', at); return kind; }
      const craft = kind === 'transport' ? sys.spawnTransport(v(from), at.clone().setY(9), over[1], []) : sys.spawnChopper(v(from), [at], null);
      const watch = () => {
        const p = craft.position;
        if (Math.hypot(p.x - at.x, p.z - at.z) > lead) return setTimeout(watch, 16);
        // Rounds, not one great hit, which would blow it up in the air.
        for (let i = 0; i < 40 && craft.health > 1; i++) craft.take(100, null, 'harrow', p);
        window.__down = true;
      };
      watch();
      return kind;
    }, scene.air);
    if (falls === 'ac130') {
      await h.sleep(6000);
      // Its circle takes it round: it is hit when it is on the far side of the block from the camera.
      for (let i = 0; i < 400 && !(await page.evaluate(() => { const p = window.__op2.ctx.progression.callInsManager.aircraft[0]?.position; return !!p && p.z < -60 && p.x < 20; })); i++) await h.sleep(100);
      await page.evaluate(() => { window.__op2.ctx.progression.callInsManager.shootDown('ac130'); window.__down = true; });
      // The fall itself: the picture starts for its last second and a half.
      await h.sleep(4700);
    } else for (let i = 0; i < 300 && !(await page.evaluate(() => window.__down)); i++) await h.sleep(50);
  }
  // Two frames, so that the first picture is already taken from the scene's camera.
  await h.sleep(32);
  const at = (process.env.OFFICE_AT ?? '').split(',').filter(Boolean).map(Number);
  let now = 0;
  for (const ms of at) {
    await h.sleep(ms + 200 - now);
    now = ms + 200;
    await h.shot(String(ms));
  }
  return page.evaluate(() => window.__office());
}

async function ruins(page, h) {
  await page.addStyleTag({ content: '[class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player;
    p.modifiers.invulnerable = true;
    ctx.waves.nextWaveIn = 1e9;
    p.teleport(p.position.clone().set(0, 0.2, 34), 0);
    ctx.world.objects.nukeSweep(p.position.clone().set(0, 0, 0), 340);
  });
  for (let i = 0; i < 40; i++) {
    await h.sleep(500);
    if (i > 8 && await page.evaluate(() => window.__op2.ctx.world.objects.destruction.getCluster('office').frame.idle)) break;
  }
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, at = p.position.clone(), to = at.clone();
    ctx.world.navGraph.nearest(at.clone().set(4, 0.8, 4), 8, at);
    p.teleport(at.setY(at.y + 0.2), 0);
    ctx.waves.nextWaveIn = 0.1;
    // Turns to the nearest one in sight and holds the trigger while on target.
    const aim = () => {
      let best = null, near = 45;
      for (const e of ctx.enemies.alive) {
        const d = e.position.distanceTo(p.position);
        if (d < near && !ctx.physics.raycast(p.eye, to.subVectors(e.center, p.eye).normalize(), Math.max(0.1, d - 1), 1)) { best = e; near = d; }
      }
      let on = false;
      if (best) {
        to.subVectors(best.center, p.eye);
        const turn = Math.atan2(-to.x, -to.z) - p.yaw, yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
        const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) - p.pitch;
        p.yaw += yaw * 0.14; p.pitch += pitch * 0.14;
        on = Math.abs(yaw) < 0.06 && Math.abs(pitch) < 0.06;
      }
      ctx.input.simulate('fire', on);
      requestAnimationFrame(aim);
    };
    aim();
  });
}
