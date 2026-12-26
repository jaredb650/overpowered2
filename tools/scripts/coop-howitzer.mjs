// Co-op proof: another player sees a Frame's 105 mm run its barrel back, open its breech and take the next shell, and the flash
// starts at the longer 30 mm's mouth (src/frame/puppet.ts). The host fires both arms, the guest watches from ahead of it.
//   node tools/shot.mjs --port 5292 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 400 --script tools/scripts/coop-howitzer.mjs --out tools/out/mech-guns/coop.png
import { kit, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress } = kit(outDir, 'coop-howitzer', out, sleep);
  const party = await startParty(host, { mode: 'crucible', players: 2, out, progress, sleep });
  await live(party, { enemies: 1 });
  const guest = party.pages[1];
  await host.evaluate(() => {
    const { ctx } = window.__op2, P = ctx.player;
    ctx.progression.frame.board(P.position.clone(), P.yaw, Infinity, false,
      { leftArm: 'vulcan30L', rightArm: 'howitzerR', shoulders: ['pod6'], legs: 'legsStandard', cockpit: 'cockpitStandard', engine: 'engineStandard' });
  });
  await sleep(2000);
  // The guest's camera is held at the Frame's front right quarter, and every frame says where the barrel and the breech are.
  await guest.evaluate(() => {
    const { ctx } = window.__op2, { camera } = ctx.render;
    const mirror = ctx.progression.callinLink?.mirror ?? ctx.progression.callInsManager?.mirror;
    const puppet = mirror.frameOf(0);
    const log = window.__siege = { slide: 0, stages: 0, flash: [] };
    const gun = puppet.gunOf('right'), left = puppet.gunOf('left');
    const setActive = gun.setActive.bind(gun);
    gun.setActive = p => { if (p > 0 && p < 1) log.stages++; log.slide = Math.max(log.slide, gun.moving.position.z); window.__stage = p; setActive(p); };
    const flash = ctx.fx.muzzleFlash.bind(ctx.fx);
    ctx.fx.muzzleFlash = (at, dir, kind, o) => {
      if (o?.frame === 'vulcan30' && o.source) log.flash.push(at.distanceTo(left.root.position));
      return flash(at, dir, kind, o);
    };
    const render = ctx.render.render.bind(ctx.render);
    ctx.render.render = (...a) => {
      const yaw = puppet.target[4], f = puppet.walker.feet;
      const ahead = 7, side = 5;
      camera.position.set(f.x - Math.sin(yaw) * ahead + Math.cos(yaw) * side, f.y + 5.6, f.z - Math.cos(yaw) * ahead - Math.sin(yaw) * side);
      camera.lookAt(f.x - Math.sin(yaw) * 2 + Math.cos(yaw), f.y + 3.9, f.z - Math.cos(yaw) * 2 - Math.sin(yaw));
      camera.updateMatrixWorld();
      return render(...a);
    };
  });
  const trigger = (action, on) => host.evaluate(([action, on]) => window.__op2.ctx.input.simulate(action, on), [action, on]);
  await trigger('aim', true);
  await sleep(120);
  await trigger('aim', false);
  for (const [name, stage] of [['recoil', 0.01], ['tray', 0.5]]) {
    await guest.waitForFunction(s => window.__stage >= s, stage, { timeout: 8000, polling: 'raf' });
    await guest.screenshot({ path: `${outDir}/coop-howitzer-${name}.png` });
  }
  await sleep(2500);
  await trigger('fire', true);
  await sleep(1200);
  await guest.screenshot({ path: `${outDir}/coop-vulcan30.png` });
  await trigger('fire', false);
  await sleep(300);
  out.siege = await guest.evaluate(() => ({ ...window.__siege, end: window.__stage, flash: window.__siege.flash.slice(0, 3) }));
  check(out.siege.slide > 0.4, "the guest's copy runs its barrel back", out.siege.slide);
  check(out.siege.stages > 20 && out.siege.end === 0, 'its breech opens, loads and shuts again', out.siege);
  check(out.siege.flash.length > 0 && out.siege.flash.every(d => d > 3.4 && d < 3.7), 'its 30 mm flashes at the end of the longer barrels', out.siege.flash);
  return out;
}
