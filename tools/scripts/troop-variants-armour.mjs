// Each regular subtype close up in the real game (docs/notes/troop-variants.md): how he stands, then every plate shot off him one
// at a time with an ordinary rifle round (and how many it took), what his ammunition does when it is hit, and his body afterwards.
//
//   node tools/shot.mjs --port <yours> --url "/?map=range&dev=1&autostart=1&recovery=today" --timeout 900 \
//     --script tools/scripts/troop-variants-armour.mjs --out tools/out/<you>/arm.png
//
// TA_IDS (all twelve), TA_ROUND (22: damage a round), TA_SOURCE (smg), TA_RANK (regular), TA_OUT (a JSON file), TA_PICS (1).
import { writeFileSync } from 'node:fs';

export default async function (page, { sleep, shot }) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 700)));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies && window.__lab, null, { timeout: 240000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const pics = process.env.TA_PICS !== '0';
  const all = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const v = await import('/src/enemies/outpost/variants/index.ts');
    const plan = await import('/src/enemies/outpost/variants/plan.ts');
    await v.preloadVariants(ctx);
    if (ctx.waves) ctx.waves.update = () => {};
    ctx.enemies.reset();
    window.__lab.settings.god = true;
    window.__lab.settings.ai = 'off';
    window.__lab.changed();
    Object.defineProperty(ctx.viewmodel.root, 'visible', { get: () => false, set() {} });
    const cam = ctx.render.camera;
    Object.defineProperty(cam, 'fov', { get: () => 52, set() {} });
    cam.updateProjectionMatrix();
    window.__ta = { home: ctx.player.position.clone(), bangs: 0, booms: [], clouds: 0 };
    ctx.events.on('flashbang:bang', () => { window.__ta.bangs++; });
    ctx.events.on('explosion', x => { window.__ta.booms.push(+(x.radius ?? 0).toFixed(1)); });
    const smoke = ctx.enemies.outpost?.commander?.smoke;
    if (smoke) { const pop = smoke.pop.bind(smoke); smoke.pop = at => { window.__ta.clouds++; return pop(at); }; }
    return plan.SPECIAL_IDS;
  });
  const ids = process.env.TA_IDS ? process.env.TA_IDS.split(',') : all;
  const out = { men: {}, errors };
  const look = (yaw, dist, h) => page.evaluate(({ yaw, dist, h }) => {
    // The camera stands off his front by `yaw`, at `dist`, looking at his middle.
    const { ctx } = window.__op2;
    const e = window.__ta.e, p = ctx.player;
    const a = e.yaw + yaw;
    const at = e.position.clone(); at.x += Math.sin(a) * dist; at.z += Math.cos(a) * dist;
    p.teleport(at, Math.atan2(at.x - e.position.x, at.z - e.position.z));
    const eye = at.clone(); eye.y += 1.65;
    p.yaw = Math.atan2(at.x - e.position.x, at.z - e.position.z);
    p.pitch = Math.atan2(e.position.y + h - eye.y, dist);
  }, { yaw, dist, h });
  const spawn = id => page.evaluate(({ id, rank }) => {
      const { ctx } = window.__op2;
      ctx.enemies.reset();
      ctx.enemies.outpost?.reset();
      ctx.gore?.reset?.();
      const p = ctx.player, V = p.position.constructor;
      const at = window.__ta.home.clone().add(new V(0, 0, -6));
      const e = window.__lab.variant(id, at, rank);
      if (!e) return null;
      e.yaw = 0; e.face = 'lock';
      // Plates are a share of his health as he was issued; now he only has to stay up for the pictures.
      e.health = 4000;
      Object.assign(window.__ta, { e, bangs: 0, booms: [], clouds: 0 });
      return { armour: Math.round(e.armor), hp: Math.round(e.health), plates: e.plates.map(q => q.mesh.name || q.spec.shape || 'slab') };
    }, { id, rank: process.env.TA_RANK ?? 'regular' });
  for (const id of ids) {
    const made = await spawn(id);
    out.men[id] = { made };
    if (!made) continue;
    await sleep(900);
    if (pics) {
      await look(0.45, 2.7, 1.0); await sleep(250); await shot(`${id}-0front`);
      await look(Math.PI - 0.5, 2.7, 1.0); await sleep(250); await shot(`${id}-1back`);
    }
    const steps = [];
    for (let i = 0; i < made.plates.length; i++) {
      // A fresh man for each piece, so every one is met standing.
      if (i > 0) { await spawn(id); await sleep(700); }
      const step = await page.evaluate(async ({ i, amount, source }) => {
        const { ctx } = window.__op2;
        const e = window.__ta.e;
        const plate = e.plates[i];
        const V = e.position.constructor;
        const hp0 = e.health;
        const f = new V(Math.sin(e.yaw), 0, Math.cos(e.yaw));
        const side = plate.spec.facing === 'back' ? f.clone().negate() : /R$/.test(plate.spec.prop ?? '') && !plate.spec.facing ? new V(-f.z, 0, f.x) : /L$/.test(plate.spec.prop ?? '') && !plate.spec.facing ? new V(f.z, 0, -f.x) : f;
        const pos = plate.mesh.geometry.attributes.position, nor = plate.mesh.geometry.attributes.normal;
        const p = new V(), q = new V();
        let n = 0, on = 0;
        const met = {};
        while (plate.hp > 0 && n < 90 && e.alive) {
          // A point really on the piece that the shooter can see: the first of a few dozen the game's own ray agrees about.
          e.char.root.updateMatrixWorld(true);
          let h = null, from = null, dir = null;
          for (let k = 0; k < 60; k++) {
            const j = (k * 7919 + n * 131) % pos.count;
            q.fromBufferAttribute(nor, j).transformDirection(plate.mesh.matrixWorld);
            if (q.dot(side) < 0.35) continue;
            p.fromBufferAttribute(pos, j).applyMatrix4(plate.mesh.matrixWorld).addScaledVector(q, -0.004);
            from = p.clone().addScaledVector(side, 5); from.y += 0.15;
            dir = p.clone().sub(from).normalize();
            h = ctx.enemies.raycast(from, dir, 9, true);
            if (h && h.surface && e.plates[h.surface.part] === plate) break;
          }
          if (!from) break;
          const who = h ? (h.surface && e.plates[h.surface.part] ? e.plates[h.surface.part].mesh.name || e.plates[h.surface.part].spec.shape || 'slab' : h.region) : 'miss';
          met[who] = (met[who] ?? 0) + 1;
          if (h && h.surface && e.plates[h.surface.part] === plate) on++;
          ctx.combat.fireRay(from, dir, { damage: amount, source, team: 'player', maxDistance: 20 });
          e.health = Math.max(e.health, 3000);
          n++;
          if (n % 8 === 0) await new Promise(r => setTimeout(r, 30));
        }
        return { i, name: plate.mesh.name || plate.spec.shape || 'slab', rounds: n, on, broke: plate.hp <= 0, met, hpLost: Math.round(hp0 - e.health), alive: e.alive, bangs: window.__ta.bangs, booms: window.__ta.booms.slice(), clouds: window.__ta.clouds };
      }, { i, amount: Number(process.env.TA_ROUND ?? 22), source: process.env.TA_SOURCE ?? 'smg' });
      steps.push(step);
      if (pics) { await sleep(60); await look(0.45, 3, 1.0); await sleep(120); await shot(`${id}-2off${i}`); }
    }
    out.men[id].steps = steps;
    await page.evaluate(() => {
      const { ctx } = window.__op2;
      const e = window.__ta.e;
      if (!e.alive) return;
      e.health = Math.min(e.health, 60);
      const V = e.position.constructor;
      for (let i = 0; i < 20 && e.alive; i++) {
        const c = e.center.clone(); c.y += 0.15;
        const from = c.clone().add(new V(Math.sin(e.yaw) * 4, 0.2, Math.cos(e.yaw) * 4));
        ctx.combat.fireRay(from, c.clone().sub(from).normalize(), { damage: 60, source: 'harrow', team: 'player', maxDistance: 20 });
      }
    });
    await sleep(1700);
    if (pics) { await look(0.6, 3, 0.3); await sleep(200); await shot(`${id}-3dead`); }
    out.men[id].dead = await page.evaluate(() => ({ alive: window.__ta.e.alive }));
    console.error(`[ta] ${id} ${steps.map(x => `${x.name}: ${x.broke ? '' : 'NOT BROKEN '}${x.rounds} rounds (${x.on} on it) ${JSON.stringify(x.met)} hp-${x.hpLost} alive=${x.alive} booms=${x.booms} bangs=${x.bangs} clouds=${x.clouds}`).join('\n     ')}`);
    if (process.env.TA_OUT) writeFileSync(process.env.TA_OUT, JSON.stringify(out, null, 1));
  }
  return out;
}
