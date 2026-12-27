/**
 * Hologram decoys draw enemy attention and fire (Implants v2, Decoy): the real EnemyManager with real enemies, a real
 * DecoyChip, and an enemy near the hologram fights IT and not the player, and goes back to the player once it is gone.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import type { CharacterInstance, Ctx, PlayerDamage } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { Chips } from '../contracts/chips';
import { DecoyChip } from '../contracts/chipsTactical';
import { Sonar } from '../contracts/sonar';
import { noop } from '../core/stubs';
import { makeCtx } from '../sandbox/harness';
import type { AiWorld } from './aiWorld';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = { flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn() };
  const char = { archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop), release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn(),
    burn: 0, setBurn() {}, setEmber: vi.fn(), setBurnOrigin: vi.fn() };
  return char as unknown as CharacterInstance;
}

async function rig(search = '') {
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const { EnemyManager: Manager } = await import('./EnemyManager');
  const { soldierOf } = await import('./outpost/soldier');
  const damage: PlayerDamage[] = [];
  const player = {
    position: new THREE.Vector3(0, 0, 0), eye: new THREE.Vector3(0, 1.6, 0), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, dashing: false, speed: 0, crouched: false, parked: false, interceptor: null,
    state: 'ground', modifiers: { speed: 1, jump: 1, damageTaken: 1, invulnerable: false },
    takeDamage: (d: PlayerDamage) => { damage.push({ ...d }); },
    push: vi.fn(), launch: vi.fn(), heal: vi.fn(), addArmor: vi.fn(),
  };
  const shots: { origin: THREE.Vector3; velocity: THREE.Vector3; team: string }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(), knockdown: vi.fn(() => true), downed: vi.fn(() => null),
    handedBack: vi.fn(() => null), rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(), gib: vi.fn(), slice: vi.fn(),
    blowOut: vi.fn(), vaporize: vi.fn(), owns: () => false, alight: vi.fn(), burnOn: vi.fn(),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'], player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null, duck: () => {} } as unknown as Ctx['audio'],
    world: { nav: { groundHeight: () => 0, nodeCount: 0, locate: () => -1, pathDistance: (p: THREE.Vector3) => Math.hypot(p.x, p.z), nearest: () => false, linkAhead: () => null, snap: () => false, clearance: () => 3,
      flowDirection: (p: THREE.Vector3, out: THREE.Vector3) => { out.set(-p.x, 0, -p.z).normalize(); return true; } }, objects: undefined, bounds: new THREE.Box3(new THREE.Vector3(-90, -5, -90), new THREE.Vector3(90, 30, 90)) } as unknown as Ctx['world'],
    physics: { raycast: () => null, raycastInto: () => false } as unknown as Ctx['physics'],
    combat: {
      // Rounds, not grenades: a lob goes up before it goes anywhere.
      spawnProjectile: (s: { origin: THREE.Vector3; velocity: THREE.Vector3; team: string; kind?: string }) => { if (s.kind !== 'grenade') shots.push({ origin: s.origin.clone(), velocity: s.velocity.clone(), team: s.team }); },
      enemyMuzzle: () => {}, fireRay: () => {}, explode: () => {},
    } as unknown as Ctx['combat'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { callout: () => {} };
  const manager = new Manager(ctx);
  (manager as unknown as { telegraphs: unknown }).telegraphs = noop('telegraphs');
  (ctx as { enemies: unknown }).enemies = manager;
  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  const decoy = new DecoyChip(ctx, chips);
  const w = (manager as unknown as { w: AiWorld }).w;
  return { ctx, manager, player, damage, decoy, w, shots, soldierOf };
}

describe('hologram decoy draws enemies', () => {
  it('an enemy within the taunt radius senses, chases and claws the hologram, not the player', async () => {
    const r = await rig();
    // The player is at the origin; the hologram stands 14 m off, a husk right beside it and 14+ m from the player.
    const clone = r.decoy.spawnAt(new THREE.Vector3(14, 0, 0), 0, false);
    const husk = r.manager.spawn('husk', new THREE.Vector3(14, 0, -1.2))!;
    husk.entrance = 'none';
    husk.rising = 0;
    expect(r.ctx.decoys!.pick(husk.position)).toBe(clone.quarryProxy);
    const startHp = clone.hp;
    for (let i = 0; i < 360 && clone.hp === startHp; i++) {
      r.ctx.time.tick(1 / 60);
      r.manager.update();
    }
    expect(husk.quarry).toBe(clone.quarryProxy);
    // It chose the hologram: aimed its senses at it, and the hologram took the blows.
    expect(clone.hp).toBeLessThan(startHp);
    expect(r.damage).toHaveLength(0);
    // After its own turn the AI's picture of "the player" is the real one again (nothing leaks into the next system).
    expect(r.w.ctx.player).toBe(r.player);
    expect(r.w.player.position.x).toBe(0);
  });

  it('goes back to the player when the hologram is gone', async () => {
    const r = await rig();
    const clone = r.decoy.spawnAt(new THREE.Vector3(14, 0, 0), 0, false);
    const husk = r.manager.spawn('husk', new THREE.Vector3(14, 0, -3))!;
    husk.entrance = 'none';
    husk.rising = 0;
    r.ctx.time.tick(1 / 60);
    r.manager.update();
    expect(husk.quarry).toBe(clone.quarryProxy);
    clone.hp = 0;
    r.decoy.update(0.016);
    expect(r.ctx.decoys!.count).toBe(0);
    expect(husk.quarry).toBeNull();
    r.ctx.time.tick(1 / 60);
    r.manager.update();
    expect(husk.quarry).toBeNull();
    expect(r.w.player.position.x).toBe(0);
    // And it is walking at the player now: closer along x than the hologram's 14 m, and no longer at the hologram.
    for (let i = 0; i < 120; i++) { r.ctx.time.tick(1 / 60); r.manager.update(); }
    expect(husk.position.x).toBeLessThan(13);
  });

  it('an enemy outside the taunt radius ignores the hologram', async () => {
    const r = await rig();
    r.decoy.spawnAt(new THREE.Vector3(14, 0, 0), 0, false);
    const far = r.manager.spawn('husk', new THREE.Vector3(14, 0, -40))!;
    far.entrance = 'none';
    r.ctx.time.tick(1 / 60);
    r.manager.update();
    expect(far.quarry).toBeNull();
  });

  it('an outpost soldier perceives the hologram, fires on it and goes back to the player afterwards', async () => {
    const r = await rig('?contract=bank_run');
    // The hologram is 30 m from the player; the soldier stands 14 m from it, in the open, with the player far behind him.
    const clone = r.decoy.spawnAt(new THREE.Vector3(30, 0, 0), 0, false);
    const man = r.manager.spawn('trooper', new THREE.Vector3(30, 0, -14))!;
    man.entrance = 'none';
    man.rising = 0;
    const toward = (s: { origin: THREE.Vector3; velocity: THREE.Vector3 }, to: THREE.Vector3) =>
      s.velocity.clone().normalize().dot(to.clone().sub(s.origin).normalize());
    for (let i = 0; i < 900 && r.shots.length < 3; i++) {
      r.ctx.time.tick(1 / 60);
      r.manager.update();
    }
    expect(man.quarry).toBe(clone.quarryProxy);
    expect(r.shots.length).toBeGreaterThan(0);
    // Every round is aimed at the hologram's chest, within the soldier's miss, and none at the player.
    const holo = clone.eye.clone().setY(1);
    for (const s of r.shots) {
      expect(toward(s, holo)).toBeGreaterThan(0.98);
      expect(toward(s, r.player.position.clone().setY(1))).toBeLessThan(0.5);
    }
    // And the AI's picture of the player is the real one again outside his turn.
    expect(r.w.ctx.player).toBe(r.player);
    expect(r.w.player.position.x).toBe(0);

    // The hologram goes: he is nobody's quarry and his next rounds head for the player.
    clone.hp = 0;
    r.decoy.update(0.016);
    expect(man.quarry).toBeNull();
    man.position.set(10, 0, -14);
    const soldier = r.soldierOf(man)!;
    // He has to see the real player again (he keeps firing where the hologram stood until he does), then he fires at him.
    let seen = -1;
    for (let i = 0; i < 2400 && (seen < 0 || r.shots.length < seen + 2); i++) {
      r.ctx.time.tick(1 / 60);
      r.manager.update();
      if (seen < 0 && i > 120 && soldier.sees) seen = r.shots.length;
    }
    expect(man.quarry).toBeNull();
    expect(seen).toBeGreaterThanOrEqual(0);
    const after = r.shots.slice(seen);
    expect(after.length).toBeGreaterThan(0);
    for (const s of after) expect(toward(s, r.player.position.clone().setY(1))).toBeGreaterThan(0.9);
  });
});
