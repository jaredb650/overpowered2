import * as THREE from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { CG } from '../../../core/contracts';
import type { HeadlessGame } from '../../../player/testkit/headless';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { MapSpec } from '../spec';
import {
  authorSumpWorks, SUMP_WORKS_BOUNDS, SUMP_WORKS_HUB, SUMP_WORKS_LEVELS, SUMP_WORKS_STAGES,
  SUMP_WORKS_ANCHORS, SUMP_WORKS_RACKS, COVER_LINES, TRIGGERS, type Vec3, BREACH_VATS, LV, WINCHES,
} from './index';
import { checkDoors, inside, startAt, walkTo } from './walkTest';
import { sumpWorksMission } from '../../../campaign/sump/missions/works';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let game: HeadlessGame;
let nav: NavGraph;
const spec = new MapSpec();

beforeAll(async () => {
  const paint = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 100 }) : () => undefined, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(physics => {
    const kit = new Kit(physics);
    for (const stage of SUMP_WORKS_STAGES) stage.run(kit, spec);
    authorSumpWorks(kit, spec);
  });
  nav = new NavGraph(game.ctx.physics);
  const b = SUMP_WORKS_BOUNDS;
  await nav.build(new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)), spec.jumpLinks,
    SUMP_WORKS_HUB, async () => {}, { mutual: true, levels: SUMP_WORKS_LEVELS });
});

const walk = (x: number, z: number) => walkTo(game, x, z);
const inZone = (id: keyof typeof TRIGGERS) => inside(TRIGGERS[id], game.player.position);

it('keeps checkpoints, squads and pickups on clear floors and the inside of each vat off the graph', () => {
  const { physics } = game.ctx;
  const check = (name: string, [x, y, z]: Vec3, onGraph = true) => {
    expect(physics.overlapCapsule(V(x, y + 0.97, z), 0.45, 0.45, CG.World | CG.Barrier), name).toBe(false);
    const floor = physics.raycast(V(x, y + 1.5, z), V(0, -1, 0), 45, CG.World);
    expect(floor?.point.y, name).toBeCloseTo(y, 1);
    if (onGraph) expect(nav.nearest(V(x, y, z), 1.3, V(0, 0, 0)), name).toBe(true);
  };
  for (const [id, line] of Object.entries(COVER_LINES)) for (const p of line.slots) check(id, p);
  for (const [id, a] of Object.entries(SUMP_WORKS_RACKS)) check(id, a.at, false);
  for (const beat of sumpWorksMission.beats) {
    if (beat.checkpoint) check(beat.id, sumpWorksMission.marks[beat.checkpoint.at]!.at);
    for (const s of beat.start ?? []) {
      if (s.do === 'squad') check(s.at, sumpWorksMission.marks[s.at]!.at, !s.tag.startsWith('drop_spitter'));
    }
  }
  for (const s of spec.spawns!) check('spawn', [s.position.x, s.position.y - 0.1, s.position.z]);
  for (const v of BREACH_VATS) {
    for (let i = 0; i < nav.nodeCount; i++) {
      if (nav.py[i]! > 0.1) continue;
      if (Math.hypot(nav.px[i]! - v.centre[0], nav.pz[i]! - v.centre[2]) < v.radius) throw Error(v.id);
    }
  }
});

it('seals each mission door and clears the whole capsule when it opens', () => checkDoors(game, sumpWorksMission));

it('allows shots on all three winches from the entrance and the Spitters from the shaft floor', () => {
  const shot = (eye: THREE.Vector3, at: Vec3, offset: number) => {
    const dir = V(...at).add(V(0, offset, 0)).sub(eye);
    const distance = dir.length();
    expect(game.ctx.physics.raycast(eye, dir.normalize(), distance - 0.1, CG.World)?.point, String(at)).toBeUndefined();
  };
  for (const w of Object.values(WINCHES)) shot(V(0, 1.62, 18), SUMP_WORKS_ANCHORS[w.anchor].at, 0);
  const a = SUMP_WORKS_ANCHORS;
  for (const p of [a.drop_spitter_perch_1, a.drop_spitter_perch_2, a.drop_spitter_perch_3]) {
    shot(V(-73, LV.shaftFloor + 1.62, -39), p.at, 1.3);
  }
});

it('goes under the bridge through the hall and the gallery into the shaft lock', () => {
  startAt(game, [0, 0, 72]);
  walk(0, 57);
  expect(inZone('yardEnter')).toBe(true);
  walk(0, 18);
  expect(inZone('hallEnter')).toBe(true);
  walk(0, -6);
  walk(34, -6);
  expect(inZone('galleryEnter')).toBe(true);
  walk(45, -6);
  walk(45, -31);
  expect(inZone('galleryMid')).toBe(true);
  walk(45, -58);
  expect(inZone('galleryEnd')).toBe(true);
  walk(23, -58);
  expect(inZone('breachEnter')).toBe(true);
  walk(23, -45);
  walk(-28, -45);
  walk(-30, -30);
  walk(-48, -30);
  expect(inZone('shaftHead')).toBe(true);
});

it('takes the high crossing above the Butcher and comes down behind the belts', () => {
  startAt(game, [-14.5, 0, 54]);
  walk(-14.5, 42);
  expect(game.player.position.y).toBeCloseTo(LV.sorter, 1);
  walk(14.5, 42);
  expect(game.player.position.y).toBeCloseTo(LV.sorter, 1);
  walk(14.5, 31);
  expect(game.player.position.y).toBeCloseTo(0, 1);
});

it('can flank the spine along both rows of vat lids and descend the far stair', () => {
  startAt(game, [25.5, 0, -34]);
  walk(25.5, -45);
  walk(6.5, -45);
  for (const z of [-57.4, -32.6]) {
    walk(6.5, z);
    walk(-3, z);
    expect(game.player.position.y).toBeCloseTo(LV.vatLid, 1);
    walk(-12.5, z);
    expect(game.player.position.y).toBeCloseTo(LV.catwalk, 1);
    if (z === -57.4) {
      walk(-12.5, -45);
      walk(6.5, -45);
    }
  }
  walk(-12.5, -45);
  walk(-31.5, -45);
  walk(-31.5, -56);
  expect(game.player.position.y).toBeCloseTo(0, 1);
});

it('takes the stair tower from the checkpoint to the freight lift', () => {
  startAt(game, [-48, 0, -32]);
  walk(-52.75, -35.55);
  for (let i = 0; i < 16; i++) {
    const x = i % 2 ? -52.75 : -57.25;
    walk(x, i % 2 ? -32.45 : -35.55);
    walk(x, i % 2 ? -35.55 : -32.45);
    expect(game.player.position.y, String(i)).toBeCloseTo(-2 * (i + 1), 0);
    if (i === 3) expect(inZone('shaftBreak')).toBe(true);
    if (i === 8) expect(inZone('shaftFarLip')).toBe(true);
  }
  walk(-52.75, -48);
  walk(-64, -48);
  expect(inZone('handoff')).toBe(true);
});

it('wall runs across the break and follows the remaining landings to the freight lift', () => {
  startAt(game, sumpWorksMission.marks.shaftTop!.at);
  walk(-51, -28.5);
  walk(-80, -28.5);
  expect(inZone('shaftBreak')).toBe(true);
  walk(-82.3, -31);
  game.player.yaw = 0.25;
  const { input, player } = game;
  input.simulate('forward', true);
  let run = false;
  for (let i = 0; i < 210; i++) {
    input.simulate('jump', i === 24);
    game.frame(1 / 60);
    if (player.wallRunning) { run = true; player.yaw = 0; }
    if (player.grounded && inZone('shaftFarLip')) break;
  }
  expect(run && player.grounded).toBe(true);
  expect(player.position.z).toBeLessThan(-58);
  expect(player.position.y).toBeCloseTo(LV.landingNW, 1);
  walk(-80, -67.5);
  walk(-46.5, -67.5);
  walk(-46.5, -39.5);
  walk(-54, -39.5);
  walk(-54, -48);
  walk(-64, -48);
  expect(inZone('handoff')).toBe(true);
});

it('recovers a missed jump without backtracking or activating the lift through its wall', () => {
  startAt(game, [-81, -7, -33.5]);
  game.input.simulate('forward', true);
  for (let i = 0; i < 120; i++) game.frame(1 / 60);
  game.input.simulate('forward', false);
  for (let i = 0; i < 60; i++) game.frame(1 / 60);
  expect(inZone('shaftBreak') && inZone('shaftFarLip')).toBe(true);
  expect(game.player.position.y).toBeLessThan(-29);
  walk(-74, -61);
  walk(-54, -61);
  walk(-54, -48);
  walk(-59, -48);
  expect(inZone('handoff')).toBe(false);
  walk(-64, -48);
  expect(inZone('handoff')).toBe(true);
});
