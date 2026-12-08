// The game's own bullet test against everything that stands clear of an Elite, from in front of him and from behind, on
// the Test Range (frozen clock). Each row says what was struck: nothing, or the body region and what carried it.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range" --wait 0 --script tools/scripts/elite-tall-hits.mjs --timeout 400 \
//     --out tools/out/<you>/tall.png
import * as steady from './lib/steady.mjs';

export const before = page => steady.install(page, { seed: 3 });

// [unit, piece, mesh or bone the point is measured on, point in its space]
const SPOTS = [
  ['elite_trooper', 'mast block', 'eliteHelmetTrooper', 'mast'],
  ['elite_trooper', 'helmet brow', 'eliteHelmetTrooper', 'brow'],
  ['elite_gunner', 'ram end', 'eliteRam', [0.55, 0, 0]],
  ['elite_sniper', 'rifle case top', 'eliteRifleCase', [0, 0.66, 0]],
  ['elite_warden', 'drip bar', 'eliteDripFrame', [0.28, 0.695, 0]],
  ['elite_flamer', 'tank beside his head', 'eliteTanks', [0.29, 0.46, -0.02]],
  ['elite_rocketeer', 'rocket over his head', 'eliteRocketPack', [0.25, 0.34, -0.02]],
  ['elite_advisor', 'cape beside him', 'eliteCape', 'edge'],
];

export default async function eliteTallHits(page) {
  await steady.ready(page);
  for (let i = 0; i < 600; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await steady.frames(page, 10, { grace: 30 });
  }
  await page.evaluate(async () => {
    await window.__op2.ctx.enemies.preloadElite();
    window.__lab.settings.overlay = false;
    window.__lab.changed();
  });
  const rows = [];
  for (const [id, piece, name, point] of SPOTS) {
    await page.evaluate(unit => {
      const { ctx } = window.__op2;
      ctx.enemies.reset();
      window.__lab.spawner.clearBodies();
      const f = ctx.player.forward, at = ctx.player.position.clone();
      at.x += f.x * 6;
      at.z += f.z * 6;
      const e = window.__lab.spawner.place(unit, at, 'off');
      e.yaw = Math.atan2(ctx.player.position.x - e.position.x, ctx.player.position.z - e.position.z);
      e.char.root.rotation.y = e.yaw;
      window.e = e;
    }, id);
    await steady.frames(page, 45);
    rows.push(await page.evaluate(([unit, label, meshName, spot]) => {
      const { ctx } = window.__op2;
      const e = window.e;
      e.char.root.updateMatrixWorld(true);
      let mesh = null;
      e.char.root.traverse(o => { if (o.name === meshName && !mesh) mesh = o; });
      if (!mesh) return { unit, label, missing: true };
      const geo = mesh.geometry;
      const at = ctx.player.eye.clone();
      if (Array.isArray(spot)) at.set(spot[0], spot[1], spot[2]);
      else {
        // A point of the mesh itself: the highest vertex for the helmet's mast, the foremost for its brow, the
        // outermost for the cape.
        const p = geo.getAttribute('position');
        let best = -Infinity, pick = 0;
        for (let i = 0; i < p.count; i++) {
          const score = spot === 'edge' ? -p.getX(i) - Math.abs(p.getY(i)) * 0.2 : spot === 'brow' ? p.getZ(i) : p.getY(i);
          if (score > best) { best = score; pick = i; }
        }
        at.fromBufferAttribute(p, pick);
        // Down a little from the very tip, so the ray meets a face.
        if (spot === 'mast') at.y -= 0.03;
      }
      at.applyMatrix4(mesh.matrixWorld);
      const facing = ctx.player.eye.clone().set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
      const cast = from => {
        // From in front a round travels against his facing; from behind, with it.
        const dir = facing.clone().multiplyScalar(from === 'front' ? -1 : 1);
        const origin = at.clone().addScaledVector(dir, -4);
        const h = ctx.enemies.raycast(origin, dir, 8, true);
        if (!h) return 'passes';
        const part = h.surface?.part;
        return `${h.region}${part === -1 || part === undefined ? ' (skin)' : part === -2 ? ' (helmet or pack)' : ' (plate ' + part + ')'}`;
      };
      return { unit, label, height: +(at.y - e.position.y).toFixed(2), front: cast('front'), behind: cast('behind') };
    }, [id, piece, name, point]));
  }
  return rows;
}
