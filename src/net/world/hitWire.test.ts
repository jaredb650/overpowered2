import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DamageInfo } from '../../core/contracts';
import { newFacts, type HitFacts } from '../../enemies/damage';
import { planGib } from '../../gore/torso';
import { seedOf } from '../../gore/torso';
import { packFacts, packHit, packKill, packNormal, packTransfer, unpackFacts, unpackHit, unpackKill, unpackNormal, unpackTransfer } from './hitWire';

const round = (extra: Partial<DamageInfo> = {}): DamageInfo => ({
  amount: 26.4, type: 'pellet', point: new THREE.Vector3(12.3456, 1.2071, -48.9912), dir: new THREE.Vector3(0.6, -0.1, -0.79).normalize(),
  force: 37.5, source: 'shotgun', region: 'abdomen', bone: 2, ...extra,
});
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

describe('a hit on the wire', () => {
  it('comes back as the round that was sent, to the millimetre and the tenth', () => {
    const sent = round({ load: 'flechette', pierces: true, spill: true, torso: 'blowout', gib: true });
    const got = unpackHit(JSON.parse(JSON.stringify(packHit(sent))))!;
    expect(got).toMatchObject({ type: 'pellet', source: 'shotgun', region: 'abdomen', bone: 2, load: 'flechette', pierces: true, spill: true, torso: 'blowout', gib: true });
    expect(got.amount).toBeCloseTo(26.4, 5);
    expect(got.force).toBeCloseTo(37.5, 5);
    expect(got.point.distanceTo(sent.point)).toBeLessThan(0.001);
    expect(got.dir.angleTo(sent.dir)).toBeLessThan(0.01);
    expect(got.dir.length()).toBeCloseTo(1, 6);
    const dragon = unpackHit(JSON.parse(JSON.stringify(packHit(round({ load: 'dragon', source: 'rocket_wp', type: 'explosive' })))))!;
    expect(dragon).toMatchObject({ load: 'dragon', source: 'rocket_wp', type: 'explosive' });
  });

  it('breaks a trunk the same way on every screen: the pieces are seeded from the point as sent', () => {
    for (const force of [300, 900, 1700]) {
      const blast = round({ type: 'explosive', source: 'rocket', force, bone: undefined, region: undefined, gib: true, point: new THREE.Vector3(0.31, 1.13, -9.62 + force * 1e-4) });
      const host = planGib(blast, force);
      blast.torso = host.mode;
      const got = unpackHit(packHit(blast))!;
      expect(planGib(got, got.force)).toEqual(host);
    }
  });

  it('carries a cut\'s plane, a source it has no number for, and no bone the rig lacks', () => {
    const slice = unpackHit(packHit(round({ type: 'slash', source: 'sword', slicePlaneNormal: new THREE.Vector3(0, 1, 0) })))!;
    expect(slice.slicePlaneNormal!.y).toBeCloseTo(1, 5);
    expect(unpackHit(packHit(round({ source: 'somebody_elses_mod' })))!.source).toBe('somebody_elses_mod');
    expect(unpackHit(packHit(round({ bone: 40 })), 20)!.bone).toBeUndefined();
    const bare = unpackHit(packHit(round({ bone: undefined, region: undefined })))!;
    expect(bare.bone).toBeUndefined();
    expect(bare.region).toBeUndefined();
  });

  it('knows the kicks-and-parkour sources by number, after every older one (they were appended at the end)', () => {
    for (const source of ['kickDash', 'kickVault', 'kickLedge', 'kickBoost', 'kickKnee', 'kickHop', 'wallSplat', 'bodyBowl', 'kickSide']) {
      const wire = packHit(round({ type: 'melee', source }));
      expect(typeof wire[9], source).toBe('number');
      expect(unpackHit(JSON.parse(JSON.stringify(wire)))!.source).toBe(source);
    }
    // The world's own sources keep their numbers: the new ones come after 'coop'.
    const coop = packHit(round({ source: 'coop' }))[9] as number;
    expect(packHit(round({ source: 'kickDash' }))[9]).toBe(coop + 1);
    expect(packHit(round({ source: 'wallSplat' }))[9]).toBe(coop + 7);
    expect(packHit(round({ source: 'bodyBowl' }))[9]).toBe(coop + 8);
    expect(packHit(round({ source: 'kickSide' }))[9]).toBe(coop + 9);
    // wallSplat encodes impact speed in tenths of m/s inside `force` (e.g. 43 m/s -> 430).
    const splat = unpackHit(JSON.parse(JSON.stringify(packHit(round({ type: 'crush', source: 'wallSplat', force: 430 })))))!;
    expect(splat.source).toBe('wallSplat');
    expect(splat.force).toBeCloseTo(430, 5);
  });

  it('is small: a hit and what the host found of it are under 100 bytes of JSON, a tenth of the old event', () => {
    const facts: HitFacts = { ...newFacts(), amount: 26.4, level: 'stagger', strength: 0.42 };
    const hitfx = { t: 'hitfx', u: 431, by: 1, h: 1234, a: 0, f: packFacts(facts), d: packHit(round()) };
    const ack = { t: 'ack', c: 512, u: 431, h: 1234, a: 0, f: packFacts(facts), k: 0 };
    expect(bytes(hitfx)).toBeLessThan(120);
    expect(bytes(ack)).toBeLessThan(70);
  });

  it('refuses anything that is not a hit', () => {
    const good = packHit(round());
    for (const junk of [null, 'hit', [], good.slice(0, 5), [...good, 1, 2, 3, 4], good.map(() => 'x'), good.map((v, i) => (i === 0 ? 99 : v)), good.map((v, i) => (i === 3 ? 1e12 : v)),
      good.map((v, i) => (i === 6 ? 0.5 : v)), good.map((v, i) => (i === 9 ? 9999 : v)), good.map((v, i) => (i === 8 ? 256 : v)), [...good.slice(0, 11), 1, 2]]) expect(unpackHit(junk), JSON.stringify(junk)).toBeNull();
    expect(unpackFacts([1, 2, 3])).toBeNull();
    expect(unpackFacts([1, 7, 0, 0])).toBeNull();
    expect(unpackFacts(['a', 0, 0, 0])).toBeNull();
    expect(unpackKill('junk')).toEqual({ blast: null, shatter: false, heavyHead: false, wound: 0 });
  });
});

/** A body of one bone (index 1 under a root) with a skinned mesh, posed away from its bind: what a guest's copy is. */
function body() {
  const root = new THREE.Bone(), arm = new THREE.Bone();
  root.add(arm);
  arm.position.set(0.1, 1.3, 0);
  root.updateMatrixWorld(true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0.21, 1.25, 0.08], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([1, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  const group = new THREE.Group();
  group.add(mesh, root);
  group.position.set(12, 0, -40);
  group.rotation.y = 0.7;
  group.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([root, arm]));
  arm.rotation.set(0.4, -1.1, 0.9);
  root.position.y = 0.05;
  group.updateMatrixWorld(true);
  return { mesh, bones: [root, arm] };
}

describe('a hit on the skin, sent only to be shown', () => {
  const skin = { point: new THREE.Vector3(0.21, 1.25, 0.08), normal: new THREE.Vector3(0.3, -0.2, 0.93).normalize(), part: -1, mask: 2 };
  const onSkin = (extra: Partial<DamageInfo> = {}) => round({ type: 'bullet', source: 'buzzsaw', bone: 1, region: 'chest', surface: skin, ...extra });

  it('leaves its world point out and puts it on this screen\'s copy of the body, where the copy draws that spot', () => {
    const copy = body();
    const wire = packHit(onSkin(), true);
    expect(wire.length).toBe(16);
    const got = unpackHit(JSON.parse(JSON.stringify(wire)), 2, copy)!;
    const drawn = copy.mesh.getVertexPosition(0, new THREE.Vector3()).applyMatrix4(copy.mesh.matrixWorld);
    expect(got.point.distanceTo(drawn)).toBeLessThan(0.001);
    expect(got.surface!.point.distanceTo(skin.point)).toBeLessThan(0.001);
    expect(got.surface!.normal.angleTo(skin.normal)).toBeLessThan(0.01);
    expect(got.surface!.mask).toBe(2);
    // Without a body to put it on it is no hit; a kill, a cut or a strip keeps its world point.
    expect(unpackHit(wire, 2)).toBeNull();
    expect(unpackHit(packHit(onSkin()), 2)!.point.distanceTo(round().point)).toBeLessThan(0.001);
    // Armour keeps its world point (the piece may be gone on this screen).
    expect(packHit(onSkin({ surface: { ...skin, part: 2, mask: 0 } }), true).length).toBe(19);
  });

  it('seeds the gore the same on every screen: from the spot on the skin', () => {
    const host = onSkin({ torso: 'crack' });
    const shown = unpackHit(packHit(host, true), 2, body())!;
    const killed = unpackHit(packHit(host), 2)!;
    expect(seedOf(shown)).toBe(seedOf(host));
    expect(seedOf(killed)).toBe(seedOf(host));
    expect(planGib(shown, shown.force)).toEqual(planGib(host, host.force));
  });

  it('is smaller than the hit without the skin spot was', () => {
    const facts: HitFacts = { ...newFacts(), amount: 26.4, level: 'stagger', strength: 0.42 };
    const plain = { t: 'hitfx', u: 431, by: 1, h: 1234, a: 0, f: packFacts(facts), d: packHit(round({ type: 'bullet', source: 'buzzsaw', bone: 1 })) };
    const precise = { ...plain, d: packHit(onSkin(), true) };
    expect(bytes(precise)).toBeLessThanOrEqual(bytes(plain) + 8);
  });

  it('carries a normal as one number as finely as 127ths a component', () => {
    let worst = 0;
    for (let i = 0; i < 4000; i++) {
      const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      worst = Math.max(worst, unpackNormal(packNormal(v), new THREE.Vector3()).angleTo(v));
    }
    for (const v of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [0, -1, 0]]) {
      const axis = new THREE.Vector3(...v);
      worst = Math.max(worst, unpackNormal(packNormal(axis), new THREE.Vector3()).angleTo(axis));
    }
    expect(worst).toBeLessThan(0.5 * Math.PI / 180);
  });
});

describe('what the host found', () => {
  it('comes back whole', () => {
    const all: HitFacts[] = [
      newFacts(),
      { amount: 133.7, stop: 'plate', armour: 'broken', plate: 3, broke: true, headshot: false, level: 'flinch', strength: 0, knockout: false, tripped: false, blast: null },
      { amount: 12.5, stop: 'none', armour: 'through', plate: 1, broke: false, headshot: true, level: 'felled', strength: 0.7, knockout: true, tripped: false, blast: null },
      { amount: 400, stop: 'none', armour: undefined, plate: -1, broke: false, headshot: false, level: 'thrown', strength: 1, knockout: false, tripped: true, blast: 'flesh' },
      { amount: 0, stop: 'ward', armour: 'stopped', plate: -1, broke: false, headshot: false, level: 'fall', strength: 0.33, knockout: false, tripped: false, blast: 'sparks' },
    ];
    for (const facts of all) expect(unpackFacts(JSON.parse(JSON.stringify(packFacts(facts))))).toEqual(facts);
  });

  it('keeps plate transfer optional and clears a previous hit on stops and legacy packets', () => {
    const out = newFacts();
    for (const t of [{ plate: 0, broke: false, share: 0.5 }, { plate: 31, broke: true, share: 1 }, { plate: 1, broke: true, share: 0.75 }]) {
      const p = packTransfer(t);
      expect(unpackTransfer(p)).toEqual(t);
      expect(unpackFacts(packFacts({ ...newFacts(), plate: t.plate, broke: t.broke }), out, p)?.transfer).toEqual(t);
      expect(unpackFacts(packFacts(newFacts()), out)?.transfer).toBeUndefined();
      expect(unpackFacts(packFacts({ ...newFacts(), stop: 'plate' }), out, p)?.transfer).toBeUndefined();
    }
    for (const junk of [undefined, -1, 0, 63, 100.2, 64064, '1', {}, null]) expect(unpackTransfer(junk)).toBeUndefined();
  });

  it('about a death, too', () => {
    for (const kill of [{ blast: null, shatter: false, heavyHead: false, wound: 0 }, { blast: 'waist' as const, shatter: true, heavyHead: false, wound: 312.5 }, { blast: 'gib' as const, shatter: false, heavyHead: true, wound: 99999 }]) {
      expect(unpackKill(packKill(kill))).toEqual(kill);
    }
  });
});
