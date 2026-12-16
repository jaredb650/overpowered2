// node --import tsx tools/scripts/gore6-finishers.mjs <root> [scene]
// Recheck saved gore6-executions takes. Each rate has <id>-off and <id>-on folders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { HumanoidBone as B } from '../../src/characters/rig.ts';
import { SCENES } from '../../src/enemies/outpost/executions/registry.ts';
import { compare } from './gore6-executions.mjs';

const [, , root, only] = process.argv;
const rates = new Set(['airTakedown', 'katanaFace', 'furrowSwitchback']);
const rows = [];
const matrix = m => m?.length === 15 && m.every(Number.isFinite);

function read(id, hz, side) {
  const dir = join(root, String(hz), id + '-' + side);
  const trace = JSON.parse(gunzipSync(readFileSync(join(dir, 'trace.json.gz'))));
  const { query, events, frames, metrics } = trace;
  const params = new URLSearchParams(query);
  const label = [id, hz, side].join(' ');
  assert.equal(params.get('gore6'), side === 'off' ? '0' : null, label);
  assert(trace.hz === hz && trace.kind === id && metrics.id === id && trace.fixedShake === false, label);
  assert(trace.input === (id !== 'airTakedown') && metrics.playerDamage === 0 && metrics.kills === 1, label);
  for (const name of ['execution:start', 'execution:kill', 'enemy:killed', 'execution:end']) {
    const found = events.filter(e => e.name === name);
    assert(found.length === 1 && !found[0].aborted, label + ' ' + name);
  }
  assert(frames.every((f, i) => f.i === i && f.bones.length === 17 && f.bones.every(matrix)
    && f.hands.length === 2 && f.hands.every(a => a.rig.length === 19 && a.rig.every(matrix))), label);
  return trace;
}

function inspect({ kind, frames, metrics }, { kill, end }) {
  const hit = frames[kill];
  const common = { wristDeg: [metrics.wristL, metrics.wristR], contacts: [metrics.contactErrL, metrics.contactErrR],
    sleeve: metrics.armEndSeen, playerOverlap: metrics.playerThroughWall, bodyOverlap: metrics.victimThroughWall };
  if (kind === 'airTakedown') {
    const floor = frames.slice(kill, end + 1);
    const head = f => f.bones[B.head][13];
    const peak = Math.max(...floor.map(head));
    const near = Math.min(...floor.flatMap(f => [B.head, B.chest, B.hips].map(b => {
      const m = f.bones[b];
      return Math.hypot(m[12] - f.camera[0], m[13] - f.camera[1], m[14] - f.camera[2]);
    })));
    assert(peak < .28, 'The aerial target rose above the landing height in airTakedown.fall.test.ts');
    return { ...common, headM: head(hit), peakHeadM: peak, nearestM: near };
  }
  if (kind === 'katanaFace') {
    const world = frames.findIndex(f => f.damage.tether === 'world');
    assert(world >= 0 && world < kill && frames.slice(world).every(f =>
      f.damage.tether === (f.i < kill ? 'world' : 'body') && Number.isFinite(f.damage.gap)), 'Lost partial split');
    const gap = i => frames.at(i).damage.gap * 1000;
    return { ...common, world, transferMM: gap(kill), nextMM: gap(kill + 1), releaseMM: gap(end), lastMM: gap(-1) };
  }
  if (kind === 'furrowSwitchback') {
    const changes = frames.filter((f, i) => i && frames[i - 1].damage.marks !== f.damage.marks);
    assert.deepEqual(changes.map(f => f.damage.marks), [1, 2, 3], 'Switchback marks');
    return { ...common, marks: changes.map(f => f.i), leadDeg: metrics.edgeLead };
  }
  if (kind === 'grenade') return { ...common, loose: hit.loose.map(g => g.length), fragments: hit.fragments.length };
  return common;
}

for (const { id } of SCENES) {
  if (only && only !== id) continue;
  for (const hz of rates.has(id) ? [30, 60, 120] : [60]) {
    const off = read(id, hz, 'off'), on = read(id, hz, 'on');
    const r = compare(off, on);
    const label = id + ' ' + hz;
    assert(r.eventsMatch && r.recovered && r.simReached === r.end + 1, label + ' control');
    assert(r.reached === r.end + (hz === 120 ? 2 : 1), label + ' movement');
    assert(r.peak.eyeMM === 0 && r.peak.trackDeg < 1e-6, label + ' camera');
    assert(!on.metrics.playerThroughWall && !off.metrics.playerThroughWall, label + ' player overlap');
    assert(!on.metrics.armEndSeen || off.metrics.armEndSeen, label + ' new sleeve exposure');
    assert(!r.changed.limbs || (id === 'grenade' && r.first.limbs >= r.kill), label + ' loose groups');
    for (const key of ['clock', 'controls', 'simulation', 'player', 'fov', 'trauma', 'visibility0', 'visibility1',
      'alive', 'hp', 'rag', 'marks', 'open', 'detached', 'tether', 'held', 'shape', 'canyon', 'y', 'cap', 'snap', 'pieces']) {
      assert(!r.changed[key], label + ' ' + key);
    }
    // A random subdivision can change the number of groups. Check their total at release.
    // Once a piece settles, Rag.freeze clears its physics parts while keeping its pose.
    const parts = f => f.loose.reduce((n, group) => n + group.length, 0);
    const changes = on.frames.filter((f, i) => parts(f) !== parts(off.frames[i]));
    assert(changes.every(f => f.i > Math.max(r.kill, r.end)), label + ' loose parts');
    const active = on.frames.filter(f => f.controls.active).length;
    rows.push({ hz, active, ...r, firstActivePartDifference: changes[0]?.i,
      off: inspect(off, r), on: inspect(on, r) });
  }
}
assert(rows.length, 'Unknown scene');
console.log(JSON.stringify(rows, null, 2));
