// Leak soak over many real Overtime rounds with Elites: each round the teams arrive and fight for a while, then the field
// is cut down a few men at a time (head shot, blast that gibs, blade), so Elite bodies, shields, packs, capes, ragdolls and
// severed parts are all made and let go. After each round, GPU memory, three.js's counts and the JS heap after a collection.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=12&ot=1&autostart=1" --wait 2000 \
//     --timeout 2400 --script tools/scripts/elite-soak.mjs --out tools/out/<you>/soak.png
//
// SOAK_ROUNDS (16), SOAK_FIGHT (14: seconds the round is left to fight before the cutting starts), SOAK_SETTLE (6).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as glmem from './lib/glmem.mjs';

export const before = page => glmem.inject(page);

export default async function (page, { sleep, outDir }) {
  const rounds = Number(process.env.SOAK_ROUNDS ?? 16);
  const fight = Number(process.env.SOAK_FIGHT ?? 14) * 1000;
  const settle = Number(process.env.SOAK_SETTLE ?? 6) * 1000;
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 300)));
  await page.waitForFunction(() => globalThis.__op2?.game?.state === 'playing' && globalThis.__op2.ctx.enemies?.outpost, null, { timeout: 240000 });
  const state = () => page.evaluate(() => {
    const { ctx } = globalThis.__op2;
    const o = ctx.enemies.outpost;
    ctx.player.modifiers.invulnerable = true;
    ctx.player.health = ctx.player.maxHealth;
    const gore = ctx.gore?.stats?.() ?? {};
    let sceneObjects = 0;
    ctx.render.scene.traverse(() => { sceneObjects++; });
    return {
      wave: ctx.waves.wave, phase: ctx.waves.phase, alive: ctx.enemies.alive.length, elites: o.elite.soldiers.length, teams: o.elite.teams.length,
      spawned: window.__soak?.spawned ?? 0, ragdolls: gore.ragdolls ?? null, corpses: gore.corpses ?? null, limbs: gore.limbs ?? null, sceneObjects,
      deserters: o.elite.modules.find(m => m.discipline)?.discipline.list.size ?? null,
    };
  });
  await page.evaluate(() => {
    const { ctx } = globalThis.__op2;
    window.__soak = { spawned: 0, kinds: {} };
    ctx.events.on('elite:spawned', s => { window.__soak.spawned++; window.__soak.kinds[s.unit] = (window.__soak.kinds[s.unit] ?? 0) + 1; });
  });
  const cull = turn => page.evaluate(n => {
    const { ctx } = globalThis.__op2;
    ctx.player.modifiers.invulnerable = true;
    const kinds = [
      { amount: 99999, type: 'bullet', source: 'smg', region: 'head', force: 10 },
      { amount: 99999, type: 'explosive', source: 'rocket', force: 900, gib: true },
      { amount: 99999, type: 'slash', source: 'sword', region: 'armL', force: 60, severMult: 4 },
      { amount: 99999, type: 'pellet', source: 'shotgun', region: 'chest', force: 200 },
    ];
    let i = 0;
    for (const e of [...ctx.enemies.alive].slice(0, 5)) {
      const dir = e.center.clone().sub(ctx.player.eye).normalize();
      ctx.enemies.applyDamage(e, { ...kinds[(n + i) % kinds.length], point: e.center.clone(), dir });
      i++;
    }
    return ctx.enemies.alive.length;
  }, turn);

  const table = [];
  const samples = [];
  const read = async label => {
    const s = await glmem.sample(page);
    const g = await state();
    samples.push(s);
    const line = `${label}: wave ${g.wave} elites so far ${g.spawned} | GPU ${glmem.mb(s.gpuTotal)} (tex ${glmem.mb(s.gpuTexture)}, buf ${glmem.mb(s.gpuBuffer)})`
      + ` | gl tex ${s.nTexture} buf ${s.nBuffer} vao ${s.nVertexArray} prog ${s.nProgram} | three geo ${s.threeGeometries} tex ${s.threeTextures} prog ${s.threePrograms}`
      + ` | heap ${glmem.mb(s.heap)} | scene ${g.sceneObjects} corpses ${g.corpses} limbs ${g.limbs} deserters ${g.deserters}`;
    table.push(line);
    console.error(line);
    return { ...s, ...g, label };
  };
  const rows = [await read('before')];
  let turn = 0;
  let base = null, grew = [];
  // SOAK_MODE=fixed: the waves are held and every round puts the same crowd on the same spots (three Elite teams and eight
  // Garrison men, or with SOAK_ELITES=0 the same number of Garrison men), so anything still growing after the pools have
  // filled is a leak.
  const fixed = process.env.SOAK_MODE === 'fixed';
  const muster = () => page.evaluate(elites => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    ctx.waves.nextWaveIn = 1e9;
    const V = ctx.player.position.constructor;
    const p0 = window.__soak.at ??= ctx.player.position.clone();
    const spots = [];
    for (let k = 0; spots.length < 26 && k < 4000; k++) {
      const a = k * 2.39996, d = 7 + (k % 90) * 0.22;
      const out = new V();
      if (!ctx.world.nav.nearest(new V(p0.x + Math.cos(a) * d, p0.y, p0.z + Math.sin(a) * d), 2, out)) continue;
      if (spots.some(q => q.distanceTo(out) < 1.4)) continue;
      spots.push(out.clone());
    }
    let at = 0;
    const next = () => spots[at++ % spots.length];
    const garrison = ['trooper', 'gunner', 'brute', 'sniper', 'rocketeer', 'riot', 'warden', 'trooper'];
    if (elites) for (const team of ['phalanx', 'hammer', 'breach']) o.elite.deploy(team, Array.from({ length: 6 }, next));
    const n = elites ? 8 : 26;
    for (let i = 0; i < n; i += 4) {
      const q = o.muster(4, spots[at % spots.length]);
      for (let j = 0; j < 4 && i + j < n; j++) o.enlistInto(q, garrison[(i + j) % garrison.length], next());
    }
    return ctx.enemies.alive.length;
  }, process.env.SOAK_ELITES !== '0');
  if (fixed) {
    await page.evaluate(() => { const { ctx } = window.__op2; ctx.waves.nextWaveIn = 1e9; ctx.enemies.killAll('lab'); });
    for (let r = 0; r < rounds; r++) {
      await muster();
      const t1 = Date.now();
      while (Date.now() - t1 < fight) { await sleep(500); await state(); }
      const t2 = Date.now();
      let left = 1;
      while (left > 0 && Date.now() - t2 < 60000) { left = await cull(turn++); await sleep(700); await state(); }
      await sleep(settle);
      rows.push(await read(`round ${r + 1}`));
      // What has multiplied since the pools were mostly full (or half way), by size: the group that keeps growing names it.
      if (r + 1 === Math.max(4, Math.floor(rounds / 2))) base = await glmem.groups(page);
      if (base && r + 1 > Math.max(4, Math.floor(rounds / 2))) grew = glmem.grown(base, await glmem.groups(page), 14).map(g => `${g.kind} ${g.bytesEach} B: ${g.was} -> ${g.now}`);
      const pools = await page.evaluate(() => {
        const lib = window.__op2.ctx.characters;
        const out = {};
        for (const [id, e] of lib.entries ?? []) if (e.active.size + e.free.length > 0) out[id] = e.active.size + e.free.length;
        return out;
      });
      rows.at(-1).pools = pools;
      rows.at(-1).survivors = await page.evaluate(() => window.__op2.ctx.enemies.alive.map(e => `${e.id}:${Math.round(e.health)}${e.downed ? ':down' : ''}:${e.behaviour?.name}`));
      writeFileSync(join(outDir, 'soak.json'), JSON.stringify({ rows, errors, grew }, null, 1));
    }
  }
  for (let r = 0; !fixed && r < rounds; r++) {
    // Wait for the round to be on.
    let at = await state();
    const t0 = Date.now();
    while (at.phase === 'intermission' && Date.now() - t0 < 90000) { await sleep(500); at = await state(); }
    const wave = at.wave;
    const t1 = Date.now();
    while (Date.now() - t1 < fight) { await sleep(500); at = await state(); }
    // Cut them down until the round clears. Whatever will not go that way (a boss, a machine) goes by force.
    const t2 = Date.now();
    while (at.phase !== 'intermission' && at.wave === wave) {
      await cull(turn++);
      await sleep(900);
      at = await state();
      if (Date.now() - t2 > 90000) await page.evaluate(() => globalThis.__op2.ctx.enemies.killAll('soak'));
      if (Date.now() - t2 > 150000) { errors.push(`wave ${wave} would not clear`); break; }
    }
    await sleep(settle);
    rows.push(await read(`round ${r + 1}`));
    writeFileSync(join(outDir, 'soak.json'), JSON.stringify({ rows, errors }, null, 1));
    if (at.wave === wave && at.phase !== 'intermission') break;
  }
  const verdict = glmem.verdict(samples.slice(3));
  const kinds = await page.evaluate(() => window.__soak.kinds);
  writeFileSync(join(outDir, 'soak.json'), JSON.stringify({ rows, errors, verdict, kinds, grew }, null, 1));
  return { table, verdict, kinds, grew, errors: errors.slice(0, 10) };
}
