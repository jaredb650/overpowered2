// Live gameplay FX capture for all Quiver mods in the real game (`/?sandbox=range&live=1&load=husk,brute`).
// Captures clean multi-frame sequences and stitches each mod's sequence into a labelled motion sheet PNG
// in `tools/out/quiver-fx/`, plus individual key-moment frames.
//
// Usage:
//   TMPDIR=/tmp node tools/shot.mjs --port 5281 --dpr 2 --w 1440 --h 900 --wait 2000 --timeout 360 \
//     --url "/?sandbox=range&live=1&load=husk,brute" --script tools/scripts/quiver-fx.mjs \
//     --out tools/out/quiver-fx/quiver-fx.png
// Optional: QFX_ONLY=cluster,tandem,fuse (names: cluster tandem fuse flechette mirv mirvflechette overcharge loiter top braid
// airburst micro spotter)
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export default async function quiverFx(page, h) {
  await page.waitForFunction(() => !!window.__range, null, { timeout: 120000 });
  const only = (process.env.QFX_ONLY ?? '').split(',').filter(Boolean);
  const want = name => only.length === 0 || only.includes(name);
  const ev = (fn, arg) => page.evaluate(fn, arg);

  const now = () => ev(() => window.__range.ctx.time.elapsed);
  const until = async t => { while (await now() < t) await h.sleep(20); };
  const after = async s => until((await now()) + s);

  await ev(() => {
    const { ctx } = window.__range;
    ctx.player.modifiers.invulnerable = true;
    ctx.weapons.give('quiver');
    ctx.weapons.switchTo('quiver');
    ctx.weapons.modifiers.bottomlessMag = false;
  });
  await after(1.2);

  // Capture base home position (looking down the open range lane).
  const home = await ev(() => {
    const p = window.__range.ctx.player;
    return { x: p.position.x, y: p.position.y, z: p.position.z, yaw: p.yaw };
  });

  const resetArena = async (mods = []) => {
    await ev(([m, list]) => {
      const { ctx } = window.__range;
      ctx.time.paused = false;
      ctx.input.simulate('fire', false);
      ctx.input.simulate('aim', false);
      ctx.enemies.clear?.();
      for (const e of [...ctx.enemies.alive]) { e.health = 0; e.alive = false; }
      ctx.combat.projectiles.reset?.();
      ctx.player.teleport(ctx.player.position.clone().set(m.x, m.y, m.z), m.yaw);
      ctx.player.velocity.set(0, 0, 0);
      ctx.player.pitch = 0;
      const w = ctx.weapons;
      w.give('quiver');
      w.switchTo('quiver');
      for (const id of [...w.fitted]) w.fitMod(id, false);
      for (const id of list) { w.grantMod(id); w.fitMod(id, true); }
      w.refillMagazines();
    }, [home, mods]);
    await after(0.65);
  };

  const hold = (action, on) => ev(([a, d]) => window.__range.ctx.input.simulate(a, d), [action, on]);

  /** Captures a paused frame as a base64 PNG data URL (and optionally saves individual shot). */
  const snapBuf = async (saveName = null) => {
    await ev(() => { window.__range.ctx.time.paused = true; });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const buf = await page.screenshot({ type: 'png' });
    if (saveName) await h.shot(saveName);
    await ev(() => { window.__range.ctx.time.paused = false; });
    return 'data:image/png;base64,' + buf.toString('base64');
  };

  /** Stitches frames into a 2x2 (or 1xN) labelled motion sheet PNG directly via an offscreen canvas. */
  const stitch = async (filename, title, frames, cols = 2) => {
    const outPath = join(dirname(h.out ?? 'tools/out/quiver-fx/x.png'), filename);
    const dataUrl = await page.evaluate(async ([titleText, list, numCols]) => {
      const imgs = await Promise.all(list.map(f => new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res({ im, label: f.label });
        im.onerror = rej;
        im.src = f.src;
      })));
      const cellW = 720, cellH = 450, pad = 8, head = 38;
      const rows = Math.ceil(imgs.length / numCols);
      const cw = numCols * cellW + (numCols + 1) * pad;
      const ch = head + rows * cellH + (rows + 1) * pad;
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const g = c.getContext('2d');
      g.fillStyle = '#0e1116';
      g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#f2f5fa';
      g.font = 'bold 20px monospace';
      g.fillText(titleText, pad + 4, 26);
      imgs.forEach(({ im, label }, idx) => {
        const col = idx % numCols;
        const row = Math.floor(idx / numCols);
        const x = pad + col * (cellW + pad);
        const y = head + pad + row * (cellH + pad);
        g.drawImage(im, x, y, cellW, cellH);
        g.fillStyle = 'rgba(10,14,20,0.78)';
        g.fillRect(x + 8, y + 8, Math.min(cellW - 16, label.length * 10 + 20), 26);
        g.fillStyle = '#ffd166';
        g.font = 'bold 15px monospace';
        g.fillText(label, x + 16, y + 26);
      });
      return c.toDataURL('image/png');
    }, [title, frames, cols]);
    const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    writeFileSync(outPath, Buffer.from(b64, 'base64'));
    return outPath;
  };

  const results = {};

  // 1. Cluster heads: standoff pop + bomblet carpet ripple
  if (want('cluster')) {
    await resetArena(['quiverCluster']);
    await ev(() => {
      const R = window.__range;
      const e1 = R.spawn('husk', 24, -1.8);
      const e2 = R.spawn('husk', 25, 0);
      const e3 = R.spawn('husk', 24, 1.8);
      if (e2) R.aimAt(e2);
      window.__t = [e1, e2, e3];
    });
    await after(0.2);
    await hold('fire', true); await after(0.35); await hold('fire', false);
    const frames = [];
    await after(0.28); frames.push({ label: 't+0.28s launch', src: await snapBuf() });
    await after(0.24); frames.push({ label: 't+0.52s standoff pop', src: await snapBuf() });
    await after(0.30); frames.push({ label: 't+0.82s bomblet carpet', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+1.17s ripple pops', src: await snapBuf() });
    results.cluster = await stitch('sheet-cluster.png', 'QUIVER — CLUSTER HEADS (standoff pop + bomblet ripple)', frames);
  }

  // 2. Tandem penetrator: precursor pop + copper-white AP jet + far-side spall through lined-up enemies
  if (want('tandem')) {
    await resetArena(['quiverTandem']);
    await ev(() => {
      const R = window.__range;
      const e1 = R.spawn('brute', 17, 0);
      const e2 = R.spawn('husk', 20.5, 0);
      if (e1) { e1.health = e1.maxHealth = 1200; R.aimAt(e1); }
      if (e2) e2.health = e2.maxHealth = 1200;
    });
    await after(0.2);
    await hold('fire', true); await after(0.30); await hold('fire', false);
    const frames = [];
    await after(0.22); frames.push({ label: 't+0.22s incoming', src: await snapBuf() });
    await after(0.16); frames.push({ label: 't+0.38s precursor + AP jet', src: await snapBuf('tandem-jet') });
    await after(0.12); frames.push({ label: 't+0.50s far-side spall', src: await snapBuf() });
    await after(0.25); frames.push({ label: 't+0.75s aftermath', src: await snapBuf() });
    results.tandem = await stitch('sheet-tandem.png', 'QUIVER — TANDEM PENETRATOR (precursor + copper-white jet + spall)', frames);
  }

  // 3. Delayed fuse: punch, sever, ragdoll, lodge burning on body, flick around, then boom!
  if (want('fuse')) {
    await resetArena(['quiverFuse']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 14, 0);
      if (e) R.aimAt(e);
    });
    await after(0.2);
    await hold('fire', true); await after(0.25); await hold('fire', false);
    const frames = [];
    await after(0.32); frames.push({ label: 't+0.32s punch & lodge', src: await snapBuf() });
    await after(0.28); frames.push({ label: 't+0.60s burning ragdoll thrust', src: await snapBuf('fuse-thrust') });
    await after(0.38); frames.push({ label: 't+0.98s whipping airborne', src: await snapBuf() });
    await after(0.38); frames.push({ label: 't+1.36s delayed boom!', src: await snapBuf() });
    results.fuse = await stitch('sheet-fuse.png', 'QUIVER — DELAYED FUSE (punch + lodged ragdoll motor thrust + boom)', frames);
  }

  // 4. Flechette heads: no fireball, small canister pop + dart cone tracers shredding enemies
  if (want('flechette')) {
    await resetArena(['quiverFlechette']);
    await ev(() => {
      const R = window.__range;
      R.spawn('husk', 22, -1.5);
      const mid = R.spawn('husk', 23, 0);
      R.spawn('husk', 22, 1.5);
      if (mid) R.aimAt(mid);
    });
    await after(0.2);
    await hold('fire', true); await after(0.30); await hold('fire', false);
    const frames = [];
    await after(0.26); frames.push({ label: 't+0.26s approaching', src: await snapBuf() });
    await after(0.16); frames.push({ label: 't+0.42s canister pop + dart cone', src: await snapBuf('flechette-cone') });
    await after(0.14); frames.push({ label: 't+0.56s shred & severs', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+0.91s aftermath (no fireball)', src: await snapBuf() });
    results.flechette = await stitch('sheet-flechette.png', 'QUIVER — FLECHETTE HEADS (no fireball + dart cone tracers)', frames);
  }

  // 5. MIRV bus + Cluster ("cluster cluster")
  if (want('mirv')) {
    await resetArena(['quiverMirv', 'quiverCluster']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 32, 0);
      R.spawn('husk', 32, -2.5);
      R.spawn('husk', 32, 2.5);
      if (e) { e.health = e.maxHealth = 2000; R.aimAt(e); }
    });
    await after(0.2);
    await hold('fire', true); await after(0.35); await hold('fire', false);
    const frames = [];
    await after(0.36); frames.push({ label: 't+0.36s MIRV split & fan', src: await snapBuf() });
    await after(0.24); frames.push({ label: 't+0.60s children converging', src: await snapBuf() });
    await after(0.28); frames.push({ label: 't+0.88s child cluster pops', src: await snapBuf() });
    await after(0.45); frames.push({ label: 't+1.33s cluster-cluster carpet', src: await snapBuf() });
    results.mirv = await stitch('sheet-mirv-cluster.png', 'QUIVER — MIRV BUS x CLUSTER HEADS (split + fan + cluster-cluster)', frames);
  }

  // 5b. MIRV bus + Flechette: each child turns in, pops 6 m from its mark and throws its dart cone at him (QFX_ONLY=mirvflechette)
  if (want('mirvflechette')) {
    await resetArena(['quiverMirv', 'quiverFlechette']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 26, 0);
      R.spawn('husk', 27, -2.2);
      R.spawn('husk', 25, 2.2);
      if (e) R.aimAt(e);
    });
    await after(0.2);
    // Four marks over the group, then the salvo.
    await hold('fire', true); await after(0.95); await hold('fire', false);
    const frames = [];
    const at = [0.24, 0.34, 0.44, 0.54, 0.66, 0.95];
    const names = ['salvo leaving', 'first bus splits, children fan', 'children turn in', 'child pops 6 m out, darts at him', 'the ripple of pops', 'aftermath'];
    let t = 0;
    for (let i = 0; i < at.length; i++) {
      await after(at[i] - t);
      t = at[i];
      frames.push({ label: `t+${at[i].toFixed(2)}s ${names[i]}`, src: await snapBuf(i === 3 || i === 4 ? `mirv-flechette-${i}` : null) });
    }
    results.mirvflechette = await stitch('sheet-mirv-flechette.png', 'QUIVER — MIRV BUS x FLECHETTE HEADS (fan, turn in, dart cones at the marks)', frames, 3);
  }

  // 6. Overcharge: HUD label + amber charge strip + massive blast
  if (want('overcharge')) {
    await resetArena(['quiverOvercharge']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 22, 0);
      if (e) { e.health = e.maxHealth = 2000; R.aimAt(e); }
    });
    await after(0.2);
    await hold('fire', true);
    await after(1.0);
    const frames = [];
    frames.push({ label: 't+1.0s locks full -> charging', src: await snapBuf() });
    await after(1.3);
    frames.push({ label: 't+2.3s OVERCHARGE MAX', src: await snapBuf('overcharge-hud') });
    await hold('fire', false);
    await after(0.42); frames.push({ label: 'release +0.42s salvo', src: await snapBuf() });
    await after(0.24); frames.push({ label: 'release +0.66s overcharged blast', src: await snapBuf() });
    results.overcharge = await stitch('sheet-overcharge.png', 'QUIVER — OVERCHARGE (HUD + amber strip + boosted blast)', frames);
  }

  // 7. Loiter: climb + overhead smoke orbit + dive
  if (want('loiter')) {
    await resetArena(['quiverLoiter']);
    await ev(() => { window.__range.ctx.player.pitch = 0.22; });
    await after(0.15);
    await hold('fire', true); await after(0.06); await hold('fire', false);
    const frames = [];
    await after(0.35); frames.push({ label: 't+0.35s climb', src: await snapBuf() });
    await ev(() => { window.__range.ctx.player.pitch = 0.42; });
    await after(0.85); frames.push({ label: 't+1.20s overhead orbit', src: await snapBuf() });
    await ev(() => {
      const R = window.__range;
      R.ctx.player.pitch = 0.12;
      R.spawn('husk', 22, 0);
    });
    await after(0.45); frames.push({ label: 't+1.65s diving onto target', src: await snapBuf() });
    await after(0.65); frames.push({ label: 't+2.30s loiter impact', src: await snapBuf() });
    results.loiter = await stitch('sheet-loiter.png', 'QUIVER — LOITER MOTOR (climb + overhead circle + dive)', frames);
  }

  // 8. Top attack: climb high + tip over + vertical dive
  if (want('top')) {
    await resetArena(['quiverTop']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 28, 0);
      if (e) { e.health = e.maxHealth = 2000; R.aimAt(e); }
    });
    await after(0.2);
    await hold('fire', true); await after(0.35); await hold('fire', false);
    const frames = [];
    await after(0.35); frames.push({ label: 't+0.35s steep climb', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+0.70s apex & tip-over', src: await snapBuf() });
    await after(0.32); frames.push({ label: 't+1.02s vertical dive', src: await snapBuf() });
    await after(0.30); frames.push({ label: 't+1.32s top-down impact', src: await snapBuf() });
    results.top = await stitch('sheet-top.png', 'QUIVER — TOP ATTACK (steep climb + vertical dive)', frames);
  }

  // 9. Braid charge (RMB helix converging into 1 huge breaching blast)
  if (want('braid')) {
    await resetArena(['quiverBraid']);
    await ev(() => {
      const R = window.__range;
      const e = R.spawn('husk', 22, 0);
      if (e) R.aimAt(e);
    });
    await after(0.2);
    await hold('aim', true); await after(0.06); await hold('aim', false);
    const frames = [];
    await after(0.22); frames.push({ label: 't+0.22s braided spiral', src: await snapBuf() });
    await after(0.22); frames.push({ label: 't+0.44s converging', src: await snapBuf() });
    await after(0.18); frames.push({ label: 't+0.62s giant breach blast', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+0.97s far-side blast smoke', src: await snapBuf() });
    results.braid = await stitch('sheet-braid.png', 'QUIVER — BRAID CHARGE (helix convergence + breaching blast)', frames);
  }

  // 10. Air burst (RMB helix bursting overhead + downward shrapnel rain)
  if (want('airburst')) {
    await resetArena(['quiverAirburst']);
    await ev(() => {
      const R = window.__range;
      R.spawn('husk', 22, -1.5);
      const mid = R.spawn('husk', 22, 0);
      R.spawn('husk', 22, 1.5);
      if (mid) R.aimAt(mid);
    });
    await after(0.2);
    await hold('aim', true); await after(0.06); await hold('aim', false);
    const frames = [];
    await after(0.26); frames.push({ label: 't+0.26s climbing helix', src: await snapBuf() });
    await after(0.24); frames.push({ label: 't+0.50s overhead airburst', src: await snapBuf() });
    await after(0.14); frames.push({ label: 't+0.64s shrapnel rain', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+0.99s target zone cleared', src: await snapBuf() });
    results.airburst = await stitch('sheet-airburst.png', 'QUIVER — AIR BURST (overhead helix burst + downward shrapnel)', frames);
  }

  // 11. Micro-missile pod + Spotter paint + Six-tube salvo
  if (want('micro')) {
    await resetArena(['quiverMicro']);
    await ev(() => {
      const R = window.__range;
      R.spawn('husk', 22, -2);
      const mid = R.spawn('husk', 24, 0);
      R.spawn('husk', 22, 2);
      if (mid) R.aimAt(mid);
    });
    await after(0.2);
    await hold('fire', true);
    const frames = [];
    await after(0.35); frames.push({ label: 't+0.35s full-auto stream', src: await snapBuf() });
    await after(0.35); frames.push({ label: 't+0.70s swarming micro stream', src: await snapBuf() });
    await hold('fire', false);
    await after(0.35); frames.push({ label: 't+1.05s rapid impacts', src: await snapBuf() });
    await hold('aim', true); await after(0.06); await hold('aim', false);
    await after(0.25); frames.push({ label: 'RMB 8-round micro helix', src: await snapBuf() });
    results.micro = await stitch('sheet-micro.png', 'QUIVER — MICRO-MISSILE POD (full-auto stream + 8-round helix)', frames);
  }

  if (want('spotter')) {
    await resetArena(['quiverSpotter', 'quiverSix']);
    await ev(() => {
      const R = window.__range;
      const e1 = R.spawn('husk', 20, -2.2);
      const e2 = R.spawn('husk', 22, 0);
      const e3 = R.spawn('husk', 20, 2.2);
      if (e2) R.aimAt(e2);
    });
    await after(0.2);
    await hold('fire', true);
    await after(1.35);
    const frames = [];
    frames.push({ label: '6 marks + Spotter outline', src: await snapBuf('spotter-outline') });
    await hold('fire', false);
    await after(0.25); frames.push({ label: '6-tube salvo launch', src: await snapBuf() });
    await after(0.35); frames.push({ label: '6 missiles converging', src: await snapBuf() });
    await after(0.45); frames.push({ label: 'salvo impact', src: await snapBuf() });
    results.spotter = await stitch('sheet-six-spotter.png', 'QUIVER — SIX-TUBE POD + SPOTTER PAINT', frames);
  }

  return results;
}
