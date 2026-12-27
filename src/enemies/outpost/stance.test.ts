import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FEAR_POSTURES, FLOOR_POSTURES, type PostureName } from '../../characters/animation/postures';
import { POSTURES } from '../../net/world/snapshot';
import type { AttackDef } from '../brain';
import type { Enemy } from '../Enemy';
import type { Injuries } from '../wounds/injuries';
import { kneels } from './behaviours';
import { ROLES } from './doctrine';
import { calm, cowerPose, enlist, pose, Soldier, terrified, worn } from './soldier';
import type { OutpostSquad } from './squad';
import { backup, canAim, canAimFoe, canFire, grenade, soldierAttacks } from './weapons';

/** A man with everything he needs to use every weapon there is, so the only thing that can stop him is his nerve. */
function man() {
  const setPosture = vi.fn();
  const w = { now: 10, player: { airborne: false, mount: 'foot' }, director: { release: vi.fn() }, ctx: {} };
  const e = {
    alive: true, downed: false, dist: 10, shield: true, shieldBroken: 0, attack: null as AttackDef | null, attackPhase: 'idle', attackReadyAt: 0,
    attackCooldowns: new Map(), attackLoop: null, maim: { arms: 2, legs: 2, gunArm: true }, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    char: { anim: { setPosture }, severed: new Set(), props: [] },
  };
  const s = new Soldier();
  s.e = e as unknown as Enemy;
  s.squad = { outpost: { w, captives: { stopsFire: () => false } } } as unknown as OutpostSquad;
  s.def = ROLES.rifle;
  s.mag = 10;
  s.exposed = s.sees = true;
  s.throwKind = 'frag';
  enlist(s.e, s);
  return { s, e: s.e, w, setPosture };
}

const fearful = [...FEAR_POSTURES];

describe('fear and fighting are kept apart', () => {
  it('lets a calm man use everything, and a man in any fear posture nothing', () => {
    const { s, e } = man();
    const long = [canFire, canAim, canAimFoe, ...[...soldierAttacks('riot'), ...soldierAttacks('trooper')].filter(a => a !== backup).map(a => a.requires!)];
    const each = (want: boolean, from: string) => {
      s.throwKind = 'frag';
      s.weapon = 'primary';
      for (const may of long) expect(may(e), from).toBe(want);
      s.weapon = 'sidearm';
      expect(backup.requires!(e), from).toBe(want);
    };
    pose(e, 'ready');
    each(true, 'ready');
    for (const name of fearful) {
      pose(e, name);
      each(false, name);
      expect(calm(s)).toBe(false);
    }
    // Shooting blind round a corner is panic, and it is shooting: a fighting posture, never a cower.
    for (const name of ['blindLeft', 'blindRight', 'blindOver'] as const) {
      pose(e, name);
      each(true, name);
    }
  });

  it.each(fearful)('stops an attack under way, a throw included, on the way into %s', name => {
    const { s, e, w } = man();
    pose(e, 'ready');
    const end = vi.fn();
    e.attack = { ...grenade, end };
    pose(e, name);
    expect(e.attack).toBeNull();
    expect(end).toHaveBeenCalledWith(e, w, true);
    expect(s.throwKind).toBeNull();
  });

  it('keeps him in a fear posture whatever his wounds say, except on the floor', () => {
    const { s, e, setPosture } = man();
    s.injuries.hunched = true;
    s.sidearmLeft = true;
    s.weapon = 'sidearm';
    for (const name of fearful) {
      pose(e, name);
      expect(FEAR_POSTURES.has(setPosture.mock.lastCall![0] as PostureName), name).toBe(true);
    }
    s.injuries.floored = true;
    pose(e, 'cower');
    expect(FLOOR_POSTURES.has(setPosture.mock.lastCall![0] as PostureName)).toBe(true);
  });

  it.each([
    ['limpLeft', 'ready', (b: Injuries) => { b.limp = 1; }],
    ['limpRight', 'guard', (b: Injuries) => { b.limp = -1; }],
    ['limpKneelLeft', 'kneelFire', (b: Injuries) => { b.limp = 1; }],
    ['limpKneelRight', 'kneelFire', (b: Injuries) => { b.limp = -1; }],
    ['hunched', 'ready', (b: Injuries) => { b.hunched = true; b.limp = 1; }],
    ['lung', 'ready', (b: Injuries) => { b.breathless = true; }],
    ['armLeft', 'ready', (b: Injuries) => { b.armL = true; }],
    ['dazed', 'ready', (b: Injuries) => { b.concussedUntil = 99; b.hunched = true; }],
    ['fleeHurtLeft', 'flee', (b: Injuries) => { b.limp = 1; }],
    ['fleeHurtRight', 'fleeDuck', (b: Injuries) => { b.limp = -1; }],
    ['panicRunLeft', 'panicRun', (b: Injuries) => { b.hunched = true; }],
    ['panicRunRight', 'panicRun', (b: Injuries) => { b.limp = -1; }],
    ['cover', 'cover', (b: Injuries) => { b.limp = 1; b.hunched = true; }],
    ['handsUp', 'handsUp', (b: Injuries) => { b.limp = 1; b.hunched = true; }],
  ] as const)('shows his wound: %s when told to %s', (look, asked, hurt) => {
    const { s, e } = man();
    s.injuries.condition = 'wounded';
    hurt(s.injuries);
    pose(e, asked);
    expect(s.posture).toBe(look);
    // A wound changes how he fights or runs, never which of the two he is doing.
    expect(calm(s)).toBe(!FEAR_POSTURES.has(asked as PostureName));
    s.injuries.clear();
    expect(worn(s, s.asked)).toBe(asked);
  });

  it('tells the men on the floor apart: shooting, crawling, going out', () => {
    const { s, e } = man();
    s.injuries.floored = true;
    e.mode = 'point';
    s.injuries.limp = -1;
    expect(worn(s, 'downed')).toBe('floorCrawlRight');
    e.mode = 'hold';
    expect(worn(s, 'downed')).toBe('floorDying');
    s.weapon = 'sidearm';
    expect(worn(s, 'downed')).toBe('floorFire');
    e.downed = true;
    expect(worn(s, 'downed')).toBe('downed');
    // Hit so hard he will fall, but still staggering: he is on his feet until the fall itself takes him.
    e.downed = false;
    e.fallIn = 0.2;
    expect(worn(s, 'ready')).toBe('limpRight');
  });

  it('uses no weapon while his hands are on his own wound', () => {
    const { s, e, w } = man();
    e.attack = { ...grenade, end: vi.fn() };
    pose(e, 'tend');
    expect(e.attack).toBeNull();
    expect(calm(s)).toBe(false);
    e.attackReadyAt = 0;
    pose(e, 'ready');
    expect(e.attackReadyAt).toBeGreaterThan(w.now + 0.3);
  });

  it('gives him a moment to pick his gun up before he can do anything with it', () => {
    const { e, w } = man();
    pose(e, 'cower');
    e.attackReadyAt = 0;
    pose(e, 'blindLeft');
    expect(e.attackReadyAt).toBeGreaterThan(w.now + 0.3);
  });

  it('cowers one way for as long as it lasts, and a last stand does not cower at all', () => {
    const { s } = man();
    s.state = 'panicked';
    expect(terrified(s)).toBe(true);
    const first = cowerPose(s);
    for (let i = 0; i < 20; i++) expect(cowerPose(s)).toBe(first);
    const seen = new Set<PostureName>();
    for (let i = 0; i < 60; i++) {
      s.cowers = null;
      seen.add(cowerPose(s));
    }
    expect(seen.size).toBe(3);
    for (const name of seen) expect(FEAR_POSTURES.has(name)).toBe(true);
    s.holdout = true;
    expect(terrified(s)).toBe(false);
  });
});

describe('how he stands in the open', () => {
  it('stands up close, and kneels at a distance once he has stopped and got his gun up', () => {
    expect(kneels(false, 5, 60)).toBe(false);
    expect(kneels(false, 25, 0.2)).toBe(false);
    expect(kneels(false, 25, 1)).toBe(true);
    // In between he goes down only when he has settled there.
    expect(kneels(false, 12, 1)).toBe(false);
    expect(kneels(false, 12, 6)).toBe(true);
  });

  it('does not bob up and down as the distance wavers', () => {
    for (const edge of [15, 9, 7.5]) {
      let on = kneels(false, edge + 0.6, 1.5), changes = 0;
      for (let i = 0; i < 40; i++) {
        const next = kneels(on, edge + (i % 2 ? 0.6 : -0.6), 1.5);
        if (next !== on) changes++;
        on = next;
      }
      expect(changes, `${edge} m`).toBeLessThanOrEqual(1);
    }
  });
});

it('sends every posture a soldier can be in to the other players', () => {
  for (const name of [...fearful, ...FLOOR_POSTURES, 'ready', 'guard', 'kneelFire', 'blindLeft', 'blindRight', 'blindOver',
    'hunched', 'limpLeft', 'limpRight', 'limpKneelLeft', 'limpKneelRight', 'lung', 'armLeft', 'armRight', 'dazed', 'tend'] as const) expect(POSTURES).toContain(name);
  // A guest reads the index: what was there keeps its place.
  expect(POSTURES.indexOf('selfShot')).toBe(23);
});
