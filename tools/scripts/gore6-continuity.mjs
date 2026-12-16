// Record the campaign shot and the shared generator side by side. The only
// control edit removes the one catch-up call from the served scene in memory.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

process.env.PLAY ??= 'atrium';
process.env.PLAY_STRIDE ??= '1000';
const play = await import('./gore6-play.mjs');
const standing = process.env.CONTINUITY_FALL === 'stand';
let routed = false;

export async function before(page) {
  await play.before(page);
  await page.route('**/src/enemies/outpost/executions/scenes/airTakedown.ts*', async route => {
    const response = await route.fetch(), code = await response.text();
    const line = 'api.char.anim?.catchUp?.();';
    if (code.split(line).length !== 2) throw Error('Cannot isolate the landing call');
    routed = true;
    await route.fulfill({ response, body: standing ? code.replace(line, '') : code });
  });
}

function install() {
  const { game, ctx } = window.__op2;
  const { gore, player, weapons, events, audio, enemies, combat, render } = ctx;
  const draws = [], sites = [], frames = [], sounds = [], slams = [], contacts = [], shots = [];
  const ids = new Map(), owners = new WeakMap();
  const seed = window.seedPlay;
  // Preserve the capture's seed reset, including all 276 world warmup ticks.
  window.seedPlay = value => {
    seed(value);
    const roll = Math.random;
    Math.random = () => {
      const value = roll();
      const site = new Error().stack.split('\n').slice(2, 8).map(s => s.trim()
        .replace(/http:\/\/127\.0\.0\.1:\d+\/|\?[vt]=[a-f0-9]+/g, '')
        .replace(/@fs\/.*?\/deps\//g, 'deps/')).join(' / ');
      if (!ids.has(site)) {
        ids.set(site, sites.length);
        sites.push(site);
      }
      draws.push(ids.get(site), value * 4294967296);
      return value;
    };
  };
  const frame = game.frame.bind(game);
  game.frame = draw => {
    const result = frame(draw);
    const live = [];
    for (const a of enemies.alive) {
      if (a.char) owners.set(a.char.root, a.uid);
      live.push([a.uid, a.mode, a.attackPhase, a.health, a.yaw, ...a.position.toArray(), ...a.velocity.toArray()]);
    }
    frames.push({
      draws: draws.length / 2, bank: audio.loaded, live, locked: weapons.inputLocked(), holstered: weapons.holstered,
      parked: player.parked, motion: player.velocity.toArray(), pos: player.pos.toArray(),
      shake: [ctx.camera.shakeP, ctx.camera.shakeR, ctx.camera.shakeY, ctx.camera.trauma],
    });
    return result;
  };
  const muzzle = combat.enemyMuzzle.bind(combat);
  combat.enemyMuzzle = (p, d, kind) => {
    shots.push([frames.length, kind, ...p.toArray(), ...d.toArray()]);
    return muzzle(p, d, kind);
  };
  for (const name of ['gore:impact', 'gore:rustle']) events.on(name, e => {
    contacts.push({ frame: frames.length, name, at: e.position.toArray(), kind: e.kind, strength: e.strength });
  });
  const corpses = [], damageCorpse = gore.damageCorpse.bind(gore);
  gore.damageCorpse = (hit, damage) => {
    const event = { frame: frames.length, source: damage.source, region: hit.region, bone: hit.bone,
      uid: owners.get(hit.handle.char?.root), at: hit.point.toArray(), before: draws.length / 2 };
    damageCorpse(hit, damage);
    corpses.push({ ...event, after: draws.length / 2 });
  };
  const seams = [], seam = gore.sliced.seamBleed;
  const detach = seam.emitWorldDrop.bind(seam);
  const drip = gore.blood.drip.bind(gore.blood);
  let bead;
  seam.emitWorldDrop = (track, rag, bone, ...args) => {
    bead = { frame: frames.length, half: gore.sliced.halves.indexOf(track.half), rag, bone, before: draws.length / 2 };
    detach(track, rag, bone, ...args);
    seams.push({ ...bead, after: draws.length / 2 });
    bead = undefined;
  };
  gore.blood.drip = (p, v, size, random) => {
    const visible = drip(p, v, size, random);
    if (bead) Object.assign(bead, { at: p.toArray(), velocity: v.toArray(), size, local: !!random, visible });
    return visible;
  };
  let slam;
  const impact = gore.splatImpact.bind(gore);
  gore.splatImpact = (rag, part, speed, loose, ...args) => {
    const left = rag.slamSplatsLeft;
    slam = { frame: frames.length, uid: owners.get(rag.source.root), rag: rag.uid, loose, speed, bone: part.bone,
      at: part.p.toArray(), before: draws.length / 2, marks: [] };
    const result = impact(rag, part, speed, loose, ...args);
    if (left !== rag.slamSplatsLeft) slams.push({ ...slam, after: draws.length / 2 });
    slam = undefined;
    return result;
  };
  const spawn = render.decals.onSpawn;
  render.decals.onSpawn = (kind, at, width, local) => {
    if (slam) slam.marks.push([kind, at.toArray(), width, !!local]);
    return spawn(kind, at, width, local);
  };
  const start = audio.startVoice.bind(audio);
  audio.startVoice = (sound, opts, ...args) => {
    const before = draws.length / 2;
    const voice = start(sound, opts, ...args);
    if (slam || sound.def.family === 'decalWet') {
      sounds.push({ frame: frames.length, slam: !!slam, id: sound.def.id, local: !!opts.localVariation,
        take: sound.lastPick, rate: voice?.pitch, started: !!voice, before, after: draws.length / 2 });
    }
    return voice;
  };
  window.continuity = { draws, sites, frames, sounds, slams, seams, corpses, contacts, shots };
}

export default async function continuity(page, helpers) {
  await page.waitForFunction(() => window.__op2?.game.state === 'playing', null, { timeout: 90000 });
  if (!routed) throw Error('Landing control did not run');
  await page.evaluate(install);
  const result = await play.default(page, helpers);
  const trace = JSON.parse(gunzipSync(readFileSync(join(helpers.outDir, 'trace.json.gz'))));
  const audit = await page.evaluate(() => window.continuity);
  const { warm, count, seed } = trace.cfg;
  if (audit.frames.length !== warm + count || audit.frames.at(-1).draws !== audit.draws.length / 2) {
    throw Error('Unexpected simulation or draw count');
  }
  let state = seed;
  for (let i = 1; i < audit.draws.length; i += 2) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    if (audit.draws[i] !== state) throw Error('Incorrect generator state at draw ' + (i + 1) / 2);
  }
  writeFileSync(join(helpers.outDir, 'audit.json.gz'), gzipSync(JSON.stringify({ standing, ...audit })));
  return { ...result, standing, draws: audit.draws.length / 2, firstFrame: -warm,
    slams: audit.slams.map(s => [s.frame - warm, s.uid, s.bone, s.after - s.before]) };
}

function read(dir) {
  const load = name => JSON.parse(gunzipSync(readFileSync(join(dir, name + '.json.gz'))));
  const audit = load('audit'), trace = load('trace');
  const { cfg, errors, samples } = trace;
  if (audit.frames.length !== cfg.warm + cfg.count || samples.length !== cfg.lead + cfg.count || errors.length) {
    throw Error('Incomplete take in ' + dir);
  }
  return { ...audit, ...trace };
}

// Compare full call sites and states, including the warmup. Never match two
// runs just because their seed, final draw count or health happen to agree.
export function compare(standDir, floorDir) {
  const a = read(standDir), b = read(floorDir);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!a.standing || b.standing || !same(a.cfg, b.cfg) || a.url !== b.url || !same(a.size, b.size)) {
    throw Error('Use stand then floor with matching settings');
  }
  const { warm, lead } = a.cfg;
  const deltas = (left, right, offset, omit = []) => {
    const changes = {};
    for (const key of Object.keys(left[0])) {
      if (omit.includes(key)) continue;
      const i = left.findIndex((s, i) => !same(s[key], right[i][key]));
      if (i >= 0) changes[key] = i - offset;
    }
    return changes;
  };
  const simulation = deltas(a.frames, b.frames, warm);
  const samples = deltas(a.samples, b.samples, lead, ['cpuMs']);
  const draw = (r, j) => {
    if (j >= r.draws.length) return null;
    return { frame: r.frames.findIndex(f => f.draws > j / 2) - warm, site: r.sites[r.draws[j]], state: r.draws[j + 1] };
  };
  const frame = simulation.draws + warm;
  const limit = simulation.draws === undefined ? Infinity : Math.min(a.frames[frame].draws, b.frames[frame].draws) * 2;
  let j = 0;
  while (j < Math.min(a.draws.length, b.draws.length, limit) && a.draws[j + 1] === b.draws[j + 1]
    && a.sites[a.draws[j]] === b.sites[b.draws[j]]) j += 2;
  const firstDraw = j === a.draws.length && j === b.draws.length ? null : [draw(a, j), draw(b, j)];
  const before = r => r.cues.filter(e => e.i < 50);
  if ([...Object.values(samples), ...Object.values(simulation)].some(i => i < 50) || !same(before(a), before(b))
    || !same(a.shots.filter(s => s[0] < warm + 50), b.shots.filter(s => s[0] < warm + 50))
    || firstDraw?.some(d => d && d.frame < 50)) {
    throw Error('Different starts before impact. Compare runs with matching warmup and lead.');
  }
  for (const r of [a, b]) {
    if (!r.cues.some(e => e.name === 'execution:kill' && e.kind === 'airTakedown' && e.i === 50 && e.uid === 6)) {
      throw Error('Missing Bank Run landing at frame 50');
    }
  }
  const summarize = r => {
    const play = r.cues.filter(e => e.i >= 0);
    const ticks = name => play.filter(e => e.name === name).map(e => e.i);
    return {
      draws: r.draws.length / 2, state: r.draws.at(-1), headY: r.samples[lead + 50].poses.find(p => p.uid === 6)?.head[1],
      start: ticks('execution:start'), kill: ticks('execution:kill'), end: ticks('execution:end'),
      fire: ticks('weapon:fired'), incoming: ticks('enemyMuzzle'), hp239: r.samples[lead + 239].hp, hp: r.samples.at(-1).hp,
      damage: play.filter(e => ['enemy:hit', 'player:damaged'].includes(e.name)),
      slams: r.slams.map(s => [s.frame - warm, s.uid, s.bone, s.after - s.before]),
      seamDrops: r.seams?.length, seamDraws: r.seams?.reduce((n, s) => n + s.after - s.before, 0),
      corpses: r.corpses?.map(c => ({ ...c, frame: c.frame - warm })),
    };
  };
  return { stand: summarize(a), floor: summarize(b), simulation, samples, firstDraw,
    matchingMuzzles: same(a.shots, b.shots), matchingCalls: j / 2 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(compare(process.argv[2], process.argv[3]), null, 2));
}
