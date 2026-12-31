/**
 * Riot shield rules regression suite (src/enemies/shieldRules.ts, src/enemies/damage.ts, src/weapons/Projectiles.ts,
 * src/net/world/claims.ts).
 *
 * Covers the owner's core invariants:
 * - Every WeaponId has an explicit rule in SHIELD_WEAPON_RULES.
 * - Stopped hits NEVER spend the left-arm limb pool, sever armL, or damage health.
 * - Strain is short-memory and drains back to 0 quickly so spaced-out fire never cracks a shield.
 * - All required cases (a)-(l) plus co-op wire whitelisting and guest replay.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents } from '../core/contracts';
import type { EnemyId, WeaponId } from '../core/gameplay';
import { claimedDamage } from '../net/world/claims';
import { makeCtx } from '../sandbox/harness';
import { Combat } from '../weapons/Combat';
import { WEAPONS } from '../weapons/data';
import type { Enemy } from './Enemy';
import { EnemyManager } from './EnemyManager';
import {
  SHIELD_MODES,
  SHIELD_TUNING,
  SHIELD_WEAPON_RULES,
  resolveShieldHit,
  shieldBlocksAngleAndRegion,
  type ShieldMode,
} from './shieldRules';

function makeChar(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  // Attach a dummy shield mesh onto handL so hideShieldProp / attachPinnedShield can exercise it.
  const shieldProp = new THREE.Group();
  shieldProp.name = 'riotShield';
  const shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.04, 0.05), new THREE.MeshStandardMaterial());
  shieldProp.add(shieldMesh);
  bones[B.handL]!.add(shieldProp);

  const anim = {
    flinch: vi.fn(),
    stumble: vi.fn(),
    play: vi.fn(),
    daze: vi.fn(),
    guard: vi.fn(),
    holdWound: vi.fn(),
    setHurt: vi.fn(),
    getUp: vi.fn(),
    setLocomotion: vi.fn(),
    setShield: vi.fn(),
    breakShield: vi.fn(),
    update: vi.fn(),
  };
  return {
    archetype: id,
    rig,
    root,
    bones,
    severed: new Set(),
    strippedLimbs: new Map(),
    torsoTrauma: { energy: 0, at: 0, opened: false },
    anim,
    hitFlash: vi.fn(),
    setBloodiness: vi.fn(),
    isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(),
    setLod: vi.fn(),
  } as unknown as CharacterInstance;
}

/** Seeded mulberry32 PRNG for deterministic Bodkin pierce-rate testing. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeWorld() {
  const player = {
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.6, 0),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    grounded: true,
    alive: true,
    sliding: false,
    wallRunning: false,
    speed: 0,
    damage: vi.fn(),
    push: vi.fn(),
  };
  const gore = {
    wound: vi.fn(() => false),
    headPellets: vi.fn(() => 1),
    stripLimb: vi.fn(() => true),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => {
      (char.severed as Set<GoreRegion>).add(region);
      return { regions: [region], stump: new THREE.Vector3() };
    }),
    knockdown: vi.fn(() => true),
    downed: vi.fn(() => null),
    handedBack: vi.fn(() => null),
    rouse: vi.fn(),
    ragdoll: vi.fn(),
    collapse: vi.fn(),
    headshot: vi.fn(),
    gib: vi.fn(),
    slice: vi.fn(),
    vaporize: vi.fn(),
    blowOut: vi.fn(),
    owns: () => false,
  };
  const sounds: string[] = [];
  const ctx: Ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => makeChar(id) } as unknown as Ctx['characters'],
    audio: { play: (id: string) => { sounds.push(id); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);

  const brokenEvents: GameEvents['enemy:shieldBroken'][] = [];
  const pinnedEvents: GameEvents['enemy:shieldPinned'][] = [];
  ctx.events.on('enemy:shieldBroken', ev => brokenEvents.push(ev));
  ctx.events.on('enemy:shieldPinned', ev => pinnedEvents.push(ev));

  const spawnRiot = (z = -6): Enemy => {
    const e = manager.spawn('riot', new THREE.Vector3(0, 0, z))!;
    e.yaw = 0; // faces +Z (toward player at origin)
    e.dist = Math.abs(z);
    e.inView = true;
    e.shield = true;
    e.armor = 0; // isolate shield rules from torso plates
    e.plates = [];
    return e;
  };

  /** Advance simulation time & drain short-memory shield strain cleanly. */
  const step = (seconds: number, steps = Math.max(1, Math.ceil(seconds / 0.05))) => {
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
      ctx.time.elapsed += dt;
      ctx.time.dt = dt;
      ctx.time.playerDt = dt;
      (manager as unknown as { w: { now: number } }).w.now = ctx.time.elapsed;
      // Drain strain & expire Flail streak identically to EnemyManager.update().
      for (const e of manager.alive) {
        if (!e.alive) continue;
        if (e.shieldStrain > 0) e.shieldStrain = Math.max(0, e.shieldStrain - SHIELD_TUNING.strainDrainRate * dt);
        if (e.shieldFlailCount > 0 && ctx.time.elapsed - e.shieldFlailAt > SHIELD_TUNING.flailMaxGapSeconds) {
          e.shieldFlailCount = 0;
        }
        if (e.shieldBroken > 0) e.shieldBroken = Math.max(0, e.shieldBroken - dt);
      }
    }
  };

  return { ctx, manager, gore, sounds, brokenEvents, pinnedEvents, spawnRiot, step };
}

/** Builds a frontal hit aimed dead-center at a riot soldier facing +Z (`dir = (0, 0, -1)`). */
function frontHit(source: string, extra: Partial<DamageInfo> = {}): DamageInfo {
  const def = source in WEAPONS ? WEAPONS[source as WeaponId] : null;
  return {
    amount: def ? def.damage : 40,
    type: def && def.pellets > 1 ? 'pellet' : 'bullet',
    point: new THREE.Vector3(0, 1.2, -5.8),
    dir: new THREE.Vector3(0, 0, -1),
    force: def ? def.force : 20,
    source,
    region: 'chest',
    bone: B.chest,
    ...extra,
  };
}

function assertArmAndHealthUntouched(e: Enemy, startArmL: number, startHp: number): void {
  expect(e.limbHp.get('armL')).toBe(startArmL);
  expect(e.health).toBe(startHp);
  expect(e.char.severed.has('armL')).toBe(false);
}

describe('SHIELD_WEAPON_RULES table completeness', () => {
  it('defines an explicit rule for every WeaponId in WEAPONS', () => {
    const weaponIds = Object.keys(WEAPONS) as WeaponId[];
    const ruleIds = Object.keys(SHIELD_WEAPON_RULES) as WeaponId[];
    expect(ruleIds.sort()).toEqual(weaponIds.sort());
    for (const id of weaponIds) {
      expect(SHIELD_WEAPON_RULES[id], `missing rule for ${id}`).toBeDefined();
    }
    // Judge leaves a per-mod hook ready for a future .500 conversion.
    expect(SHIELD_WEAPON_RULES.judge.kind).toBe('nothing');
    expect(SHIELD_WEAPON_RULES.judge.mods).toBeDefined();
  });

  it('uses 3D facing dot product so blasts bounced underneath a shield pass under it', () => {
    // Straight frontal horizontal shot (yaw = 0 -> forward +Z; incoming dir = -Z -> facing = -1 <= -0.35).
    expect(shieldBlocksAngleAndRegion(0, 0, 0, -1, 'chest')).toBe(true);
    // Grenade bounced under his feet (Combat.blastOne adds dir.y += 0.6 before normalizing -> steep upward dir).
    // e.g. 0.4 m ahead and +1.2 m upward -> facing = -0.4 / hypot(0.4, 1.2) = -0.316 > -0.35 -> NOT blocked!
    expect(shieldBlocksAngleAndRegion(0, 0, 1.2, -0.4, 'chest')).toBe(false);
    // Right arm and shins/feet stay exposed.
    expect(shieldBlocksAngleAndRegion(0, 0, 0, -1, 'armR')).toBe(false);
    expect(shieldBlocksAngleAndRegion(0, 0, 0, -1, 'shinL')).toBe(false);
    expect(shieldBlocksAngleAndRegion(0, 0, 0, -1, 'footR')).toBe(false);
    // Flank / rear hits bypass.
    expect(shieldBlocksAngleAndRegion(0, 1, 0, 0, 'chest')).toBe(false);
    expect(shieldBlocksAngleAndRegion(0, 0, 0, 1, 'chest')).toBe(false);
  });
});

describe('Riot shield gameplay rules (cases a–l)', () => {
  it('(a) 1000 rounds each of harrow, sprig, judge, and metalstorm at 600 rpm leave the shield, armL, and health untouched', () => {
    for (const gun of ['harrow', 'sprig', 'judge', 'metalstorm'] as const) {
      const { manager, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let i = 0; i < 1000; i++) {
        const res = manager.applyDamage(e, frontHit(gun));
        expect(res.blocked).toBe(true);
        expect(res.dealt).toBe(0);
        if (i % 100 === 0) step(0.01);
      }
      expect(e.shield, gun).toBe(true);
      expect(e.shieldStrain, gun).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }
  });

  it('(b) flail: 49 uninterrupted hits intact; 50 shatter; a 0.5 s pause resets; reload resets', () => {
    // 1. 49 uninterrupted hits -> intact; 50th -> shatter (full health & both arms intact).
    {
      const { manager, brokenEvents, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let i = 0; i < 49; i++) {
        const res = manager.applyDamage(e, frontHit('flail'));
        expect(res.blocked).toBe(true);
        step(0.08);
      }
      expect(e.shield).toBe(true);
      expect(e.shieldFlailCount).toBe(49);
      assertArmAndHealthUntouched(e, startArmL, startHp);

      const res50 = manager.applyDamage(e, frontHit('flail'));
      expect(res50.blocked).toBe(true);
      expect(e.shield).toBe(false);
      expect(brokenEvents.length).toBe(1);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // 2. 50 hits with a 0.5 s gap halfway -> does NOT shatter.
    {
      const { manager, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let i = 0; i < 25; i++) {
        manager.applyDamage(e, frontHit('flail'));
        step(0.08);
      }
      step(0.5); // exceeds flailMaxGapSeconds (0.25 s)
      expect(e.shieldFlailCount).toBe(0);
      for (let i = 0; i < 25; i++) {
        manager.applyDamage(e, frontHit('flail'));
        step(0.08);
      }
      expect(e.shield).toBe(true);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // 3. Reload resets the Flail count on all shielded enemies.
    {
      const { ctx, manager, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      for (let i = 0; i < 30; i++) {
        manager.applyDamage(e, frontHit('flail'));
        step(0.05);
      }
      expect(e.shieldFlailCount).toBe(30);
      ctx.events.emit('weapon:reload', { weapon: 'flail', phase: 'start', duration: 2.5, fromEmpty: false, shells: 0, launcher: false });
      expect(e.shieldFlailCount).toBe(0);
      for (let i = 0; i < 30; i++) {
        manager.applyDamage(e, frontHit('flail'));
        step(0.05);
      }
      expect(e.shield).toBe(true);
    }
  });

  it('(c) pump shotgun: 3 full close blasts within 1 s shatter; 3 blasts 5 s apart do not; far blasts with few pellets do not', () => {
    const fireBlast = (manager: EnemyManager, e: Enemy, pellets: number) => {
      for (let p = 0; p < pellets; p++) {
        manager.applyDamage(e, frontHit('shotgun', { type: 'pellet' }));
      }
    };

    // 3 full close blasts (6 pellets each) at pump cadence (0.55 s spacing) -> shatter on 3rd blast, armL & HP untouched.
    {
      const { manager, brokenEvents, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      fireBlast(manager, e, 6);
      expect(e.shield).toBe(true);
      step(0.55);
      fireBlast(manager, e, 6);
      expect(e.shield).toBe(true);
      step(0.55);
      fireBlast(manager, e, 6);
      expect(e.shield).toBe(false);
      expect(brokenEvents.length).toBe(1);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // 3 full blasts spaced 5 s apart -> never shatters.
    {
      const { manager, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let b = 0; b < 3; b++) {
        fireBlast(manager, e, 6);
        expect(e.shield).toBe(true);
        step(5.0);
      }
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // Far blasts where only 2 pellets land per blast at normal pump cadence (0.55 s) -> never shatters.
    {
      const { manager, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let b = 0; b < 20; b++) {
        fireBlast(manager, e, 2);
        step(WEAPONS.shotgun.interval);
      }
      expect(e.shield).toBe(true);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }
  });

  it('(d) billhook slug: 2 quick slugs shatter and breaking slug is stopped; mattock slug: 1 slug shatters AND damages man behind', () => {
    // Billhook slug: 1st strains, 2nd shatters, breaking slug is STOPPED (man untouched).
    {
      const { manager, brokenEvents, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      const r1 = manager.applyDamage(e, frontHit('billhook', { type: 'bullet', shieldMode: 'slug', amount: 110 }));
      expect(r1.blocked).toBe(true);
      expect(e.shield).toBe(true);
      assertArmAndHealthUntouched(e, startArmL, startHp);

      step(WEAPONS.billhook.interval);
      const r2 = manager.applyDamage(e, frontHit('billhook', { type: 'bullet', shieldMode: 'slug', amount: 110 }));
      expect(r2.blocked).toBe(true);
      expect(r2.dealt).toBe(0);
      expect(e.shield).toBe(false);
      expect(brokenEvents.length).toBe(1);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // Mattock slug: 1 slug shatters AND passes through to damage the man behind (armL still untouched by shield hit).
    {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      const r = manager.applyDamage(e, frontHit('mattock', { type: 'bullet', shieldMode: 'slug', amount: 120 }));
      expect(e.shield).toBe(false);
      expect(brokenEvents.length).toBe(1);
      expect(r.blocked).toBe(false);
      expect(r.dealt).toBeGreaterThan(0);
      expect(e.health).toBeLessThan(startHp);
      expect(e.limbHp.get('armL')).toBe(startArmL);
      expect(e.char.severed.has('armL')).toBe(false);
    }
  });

  it('(e) 1-hit shatters (quad deuce, mattock pound+flechette, full-charge lance, direct rocket, direct quiver, satchel); tap/half lance does nothing', () => {
    const oneHitStopped: Array<{ label: string; hit: DamageInfo }> = [
      { label: 'deuce quadBlast', hit: frontHit('deuce', { shieldMode: 'quadBlast' }) },
      { label: 'mattock poundFlechette', hit: frontHit('mattock', { shieldMode: 'poundFlechette', load: 'flechette' }) },
    ];
    for (const { label, hit } of oneHitStopped) {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      const r = manager.applyDamage(e, hit);
      expect(r.blocked, label).toBe(true);
      expect(e.shield, label).toBe(false);
      expect(brokenEvents.length, label).toBe(1);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    const oneHitThrough: Array<{ label: string; hit: DamageInfo }> = [
      { label: 'lance full-charge beam', hit: frontHit('lance', { type: 'fire', shieldMode: 'lanceFull', amount: 80 }) },
      { label: 'lance full-charge giant ball', hit: frontHit('lance', { type: 'explosive', shieldMode: 'lanceFull', amount: 80 }) },
      { label: 'direct rocket', hit: frontHit('rocket', { type: 'explosive', shieldMode: 'directBlast', amount: 120 }) },
      { label: 'direct quiver rocket', hit: frontHit('quiver', { type: 'explosive', shieldMode: 'directBlast', amount: 120 }) },
      { label: 'satchel stuck to shield', hit: frontHit('satchel', { type: 'explosive', shieldMode: 'directBlast', amount: 120 }) },
    ];
    for (const { label, hit } of oneHitThrough) {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startHp = e.health;

      manager.applyDamage(e, hit);
      expect(e.shield, label).toBe(false);
      expect(brokenEvents.length, label).toBe(1);
      expect(e.health, label).toBeLessThan(startHp);
    }

    // Half-charge / tap Lance rail (even with armorPiercing: true) and tap plasma ball do NOTHING.
    {
      const { manager, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      for (let i = 0; i < 20; i++) {
        const tapRail = manager.applyDamage(e, frontHit('lance', { shieldMode: 'lanceTap', armorPiercing: true, amount: 90 }));
        expect(tapRail.blocked).toBe(true);
        const tapBall = manager.applyDamage(e, frontHit('lance', { shieldMode: 'lanceTap', amount: 60 }));
        expect(tapBall.blocked).toBe(true);
        const plainLance = manager.applyDamage(e, frontHit('lance', { amount: 60 }));
        expect(plainLance.blocked).toBe(true);
      }
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }
  });

  it('(f) splash explosions (2 m beside him, or huge blast that throws him) NEVER shatter or strain shields', () => {
    // 1. Rocket splash 2 m beside him (side direction, reach > 0): shield intact (man may take side blast, shield stays intact).
    {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      manager.applyDamage(e, {
        amount: 60,
        type: 'explosive',
        point: new THREE.Vector3(-2, 1, -6),
        dir: new THREE.Vector3(1, 0, 0),
        force: 180,
        source: 'rocket',
        region: 'chest',
        reach: 0.35,
      });
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      expect(brokenEvents.length).toBe(0);
    }

    // 2. Massive frontal splash blast (nuke / airstrike / rocket splash with reach > 0): shield stops it, stays intact, armL untouched.
    {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      const r = manager.applyDamage(e, frontHit('nuke', { type: 'explosive', amount: 900, force: 900, reach: 0.25 }));
      expect(r.blocked).toBe(true);
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      expect(brokenEvents.length).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }
  });

  it('(g) ultramag (~4 shots), piledriver (3–5 shots), and buzzsaw/Trommel (< 1 s spun up) shatter; spaced-out fire never does', () => {
    const cases: Array<{ gun: WeaponId; interval: number; maxShots: number; slowGap: number }> = [
      { gun: 'ultramag', interval: WEAPONS.ultramag.interval, maxShots: 4, slowGap: 0.7 },
      { gun: 'piledriver', interval: WEAPONS.piledriver.interval, maxShots: 5, slowGap: 0.5 },
      { gun: 'buzzsaw', interval: 0.04, maxShots: 16, slowGap: 0.2 },
    ];

    for (const { gun, interval, maxShots, slowGap } of cases) {
      // Sustained burst shatters within expected shot count and leaves armL & HP untouched.
      {
        const { manager, brokenEvents, spawnRiot, step } = makeWorld();
        const e = spawnRiot();
        const startArmL = e.limbHp.get('armL')!;
        const startHp = e.health;

        let shots = 0;
        while (e.shield && shots < maxShots + 5) {
          const r = manager.applyDamage(e, frontHit(gun));
          expect(r.blocked, `${gun} shot ${shots + 1}`).toBe(true);
          shots++;
          if (e.shield) step(interval);
        }
        expect(e.shield, `${gun} should shatter`).toBe(false);
        expect(shots, `${gun} shot count`).toBeLessThanOrEqual(maxShots);
        if (gun === 'buzzsaw') expect(shots * interval).toBeLessThan(1.0);
        expect(brokenEvents.length).toBe(1);
        assertArmAndHealthUntouched(e, startArmL, startHp);
      }

      // Spaced-out fire drains back to 0 and never shatters.
      {
        const { manager, spawnRiot, step } = makeWorld();
        const e = spawnRiot();
        const startArmL = e.limbHp.get('armL')!;
        const startHp = e.health;

        for (let i = 0; i < 30; i++) {
          manager.applyDamage(e, frontHit(gun));
          step(slowGap);
        }
        expect(e.shield, `${gun} spaced fire`).toBe(true);
        assertArmAndHealthUntouched(e, startArmL, startHp);
      }
    }
  });

  it('(h) the Sabot\'s dart breaks the shield and goes on into the man behind it', () => {
    const { manager, brokenEvents, spawnRiot } = makeWorld();
    const e = spawnRiot();
    const startHp = e.health;
    const r = manager.applyDamage(e, frontHit('sabot', { armorPiercing: true, amount: 50 }));
    expect(r.blocked).toBe(false);
    expect(e.health).toBeLessThan(startHp);
    expect(e.shield).toBe(false);
    expect(brokenEvents.length).toBe(1);
  });

  it('(h) auger, autocannon, awl50, and AP mods (*Ap / *Api / armorPiercing) pierce with shield intact; bodkin pierces ~20% over 1000 seeded shots', () => {
    const piercers: Array<{ label: string; hit: DamageInfo }> = [
      { label: 'auger', hit: frontHit('auger', { armorPiercing: true, amount: 50 }) },
      { label: 'autocannon', hit: frontHit('autocannon', { amount: 50 }) },
      { label: 'awl + awl50', hit: frontHit('awl', { shieldMode: 'awl50', amount: 50 }) },
      { label: 'harrow + harrowAp (load: ap)', hit: frontHit('harrow', { load: 'ap', amount: 50 }) },
      { label: 'piledriver + API (load: api)', hit: frontHit('piledriver', { load: 'api', amount: 50 }) },
      { label: 'generic armorPiercing: true', hit: frontHit('smg', { armorPiercing: true, amount: 50 }) },
    ];

    for (const { label, hit } of piercers) {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startHp = e.health;

      const r = manager.applyDamage(e, hit);
      expect(r.blocked, label).toBe(false);
      expect(r.dealt, label).toBeGreaterThan(0);
      expect(e.health, label).toBeLessThan(startHp);
      expect(e.shield, label).toBe(true);
      expect(brokenEvents.length, label).toBe(0);
    }

    // Bodkin: deterministic seeded RNG over 1000 shots -> ~20% pierce rate (160–240), 0 strain, shield stays intact.
    {
      const { manager, gore, brokenEvents, spawnRiot } = makeWorld();
      gore.knockdown.mockReturnValue(false); // keep soldier upright across 1000 rapid hits
      const model = manager.model;
      model.shieldRng = mulberry32(0x51e1d202);
      const e = spawnRiot();
      e.health = 100000;
      e.maxHealth = 100000;
      const startArmL = e.limbHp.get('armL')!;

      let pierced = 0;
      for (let i = 0; i < 1000; i++) {
        const r = manager.applyDamage(e, frontHit('bodkin', { armorPiercing: true, load: 'flechette', amount: 20, force: 1 }));
        if (!r.blocked) pierced++;
      }
      expect(pierced).toBeGreaterThanOrEqual(160);
      expect(pierced).toBeLessThanOrEqual(240);
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      expect(brokenEvents.length).toBe(0);
      expect(e.limbHp.get('armL')).toBe(startArmL);
    }
  });

  it('(i) thrown grenade bounces off active frontal riot shield keeping fuse running, and detonates on bare bodies / flanks', () => {
    const setupGrenadeTest = (enemy: { shield: boolean; yaw: number; shieldBroken?: number; downed?: boolean }) => {
      const scene = new THREE.Scene();
      const explodeCalls: THREE.Vector3[] = [];
      const playCalls: string[] = [];
      const e = {
        uid: 42,
        id: 'riot',
        alive: true,
        health: 200,
        maxHealth: 200,
        position: new THREE.Vector3(0, 0, -4),
        center: new THREE.Vector3(0, 1.1, -4),
        velocity: new THREE.Vector3(),
        yaw: enemy.yaw,
        shield: enemy.shield,
        shieldBroken: enemy.shieldBroken ?? 0,
        downed: enemy.downed ?? false,
        armor: 0,
        isBoss: false,
        char: { rig: { height: 1.8 } },
      };

      const ctx = {
        render: { scene, post: { flash: vi.fn() }, lights: { flash: vi.fn() }, decals: { add: vi.fn() } },
        physics: {
          raycast: () => null,
          raycastInto: () => false,
          radialImpulse: vi.fn(),
        },
        world: {
          objects: {
            damage: vi.fn(),
            damageBarrelsInSphere: vi.fn(),
            damageStructuresInSphere: vi.fn(),
            damageExplosivesInRadius: vi.fn(),
          },
          bounds: new THREE.Box3(new THREE.Vector3(-100, -10, -100), new THREE.Vector3(100, 100, 100)),
        },
        player: {
          alive: true,
          parked: false,
          position: new THREE.Vector3(0, 0, 0),
          eye: new THREE.Vector3(0, 1.65, 0),
          velocity: new THREE.Vector3(),
          forward: new THREE.Vector3(0, 0, -1),
          damage: vi.fn(),
          takeDamage: vi.fn(),
          push: vi.fn(),
          launch: vi.fn(),
        },
        weapons: { modifiers: { alwaysGib: false } },
        camera: { fovPunch: vi.fn(), addTrauma: vi.fn() },
        audio: { play: (id: string) => { playCalls.push(id); }, playOneOf: vi.fn() },
        fx: {
          explosion: (at: THREE.Vector3) => { explodeCalls.push(at.clone()); },
          ring: vi.fn(),
          sparks: vi.fn(),
          smoke: vi.fn(),
          impact: vi.fn(),
          tracer: vi.fn(),
          bloodHit: vi.fn(),
          embers: vi.fn(),
        },
        hud: { hitMarker: vi.fn(), callout: vi.fn(), feed: vi.fn() },
        progression: {
          isActive: () => false,
          award: vi.fn(),
          blastMultiplier: () => 1,
          damageMultiplier: () => 1,
        },
        enemies: {
          alive: [e],
          applyDamage: vi.fn(() => ({ killed: false, headshot: false, gibbed: false, dealt: 100, blocked: false, hitArmor: false })),
          query: (_at: THREE.Vector3, _r: number, out: unknown[]) => { out[0] = e; return 1; },
          raycast: (o: THREE.Vector3, d: THREE.Vector3, max: number) => {
            // Directional plane hit at enemy front (z = -3.55): only hits rays moving toward -Z that reach it.
            if (d.z >= -1e-4) return null;
            const dist = (-3.55 - o.z) / d.z;
            if (dist < 0 || dist > max) return null;
            return {
              enemy: e,
              point: o.clone().addScaledVector(d, dist),
              normal: new THREE.Vector3(0, 0, 1),
              distance: dist,
              region: 'chest' as GoreRegion,
              bone: B.chest,
              headshot: false,
            };
          },
        },
        events: { emit: vi.fn(), on: vi.fn(() => () => {}) },
        time: { dt: 1 / 60, playerDt: 1 / 60, elapsed: 1, realElapsed: 1, scale: 1, frame: 1, hitStop: vi.fn() },
        coop: null,
        vehicles: null,
        allies: null,
        playerGuard: null,
      } as unknown as Ctx;

      const combat = new Combat(ctx);
      const spec: Parameters<Combat['projectiles']['spawn']>[0] = {
        kind: 'grenade',
        team: 'player',
        origin: new THREE.Vector3(0, 1.1, -2.9),
        velocity: new THREE.Vector3(0, 0, -24),
        gravity: 9.8,
        fuse: 2.0,
        damage: 170,
        explosion: { radius: 5.5, damage: 170, kind: 'grenade' },
        source: 'grenade',
      };
      combat.projectiles.spawn(spec);
      const p = combat.projectiles.active[0]!;
      combat.projectiles.update(0.04);
      return { p, explodeCalls, playCalls };
    };

    // 1. Active frontal riot shield -> bounces back toward +Z, stays live with fuse running, no explosion.
    {
      const { p, explodeCalls, playCalls } = setupGrenadeTest({ shield: true, yaw: 0 });
      expect(p.live).toBe(true);
      expect(p.velocity.z).toBeGreaterThan(0); // reflected back toward thrower (+Z)
      expect(p.fuse).toBeCloseTo(1.96, 2);
      expect(explodeCalls.length).toBe(0);
      expect(playCalls).toContain('riot_shield_hit');
      expect(playCalls).toContain('grenade_clink');
    }

    // 2. Unshielded bare body -> detonates immediately on contact.
    {
      const { p, explodeCalls } = setupGrenadeTest({ shield: false, yaw: 0 });
      expect(p.live).toBe(false);
      expect(explodeCalls.length).toBe(1);
    }

    // 3. Shielded enemy struck from behind (yaw = PI -> facing -Z, grenade hits back) -> detonates immediately on contact.
    {
      const { p, explodeCalls } = setupGrenadeTest({ shield: true, yaw: Math.PI });
      expect(p.live).toBe(false);
      expect(explodeCalls.length).toBe(1);
    }
  });

  it('(j) 3 katana swings within 1.5 s break stance; Bellows (autoclave) and kicks break stance; zero arm damage and zero strain', () => {
    // 1. Katana: 2 swings keep stance up, 3rd within 1.5 s cracks stance open (shield stays intact, no arm damage).
    {
      const { manager, brokenEvents, spawnRiot, step } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      manager.applyDamage(e, frontHit('sword', { type: 'melee' }));
      expect(e.shieldBroken).toBe(0);
      step(0.4);
      manager.applyDamage(e, frontHit('sword_slash', { type: 'melee' }));
      expect(e.shieldBroken).toBe(0);
      step(0.4);
      manager.applyDamage(e, frontHit('sword_heavy', { type: 'melee' }));
      expect(e.shieldBroken).toBeGreaterThan(0);
      expect(e.shield).toBe(true);
      expect(e.shieldStrain).toBe(0);
      expect(brokenEvents.length).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }

    // 2. Bellows (autoclave) & kick: crack stance open with zero arm damage and zero strain.
    for (const source of ['autoclave', 'kick', 'diveKick'] as const) {
      const { manager, brokenEvents, spawnRiot } = makeWorld();
      const e = spawnRiot();
      const startArmL = e.limbHp.get('armL')!;
      const startHp = e.health;

      const r = manager.applyDamage(e, frontHit(source, { type: 'melee', force: 160 }));
      expect(r.blocked, source).toBe(true);
      expect(e.shieldBroken, source).toBeGreaterThan(0);
      expect(e.shield, source).toBe(true);
      expect(e.shieldStrain, source).toBe(0);
      expect(brokenEvents.length, source).toBe(0);
      assertArmAndHealthUntouched(e, startArmL, startHp);
    }
  });

  it('(k) gaff: kills shielded soldier, pins shield + harpoon to chest without shattering', () => {
    const { manager, brokenEvents, pinnedEvents, spawnRiot } = makeWorld();
    const e = spawnRiot();
    const startArmL = e.limbHp.get('armL')!;

    // Simulate PropBatcher having moved the carried riotShield prop onto layer 2 with autoBatch = true.
    const carried = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.08), new THREE.MeshStandardMaterial());
    carried.layers.set(2);
    carried.userData.autoBatch = true;
    (e.char as unknown as { props: { bone: number; object: THREE.Object3D }[] }).props = [{ bone: B.handL, object: carried }];

    const r = manager.applyDamage(e, frontHit('gaff', { armorPiercing: true, amount: 550 }));
    expect(r.killed).toBe(true);
    expect(e.alive).toBe(false);
    expect(e.shield).toBe(false);
    expect(e.shieldPinned).toBe(true);
    expect(brokenEvents.length).toBe(0);
    expect(pinnedEvents.length).toBe(1);
    expect(pinnedEvents[0]!.enemy).toBe(e);
    expect(e.limbHp.get('armL')).toBe(startArmL);
    expect(e.char.severed.has('armL')).toBe(false);
    // Pinned shield + harpoon assembly is attached to B.chest and rendered on layer 0 (never stranded on batcher layer 2).
    const chest = e.char.bones[B.chest]!;
    const pinnedGroup = chest.children.find(c => c.name === 'gaff_pinned_shield');
    expect(pinnedGroup).toBeDefined();
    pinnedGroup!.traverse(o => {
      expect(o.layers.isEnabled(0)).toBe(true);
      expect(o.userData.autoBatch).toBeUndefined();
    });
  });

  it('(l) bare left-arm shot (from behind / flank) still severs armL and drops the shield via updateMaim', () => {
    const { manager, gore, spawnRiot } = makeWorld();
    const e = spawnRiot();
    expect(e.shield).toBe(true);

    // Shoot his bare left arm from behind (dir = +Z -> facing = +1 > -0.35 -> shield does not block).
    const rearArmHit: DamageInfo = {
      amount: 160,
      type: 'bullet',
      point: new THREE.Vector3(-0.3, 1.2, -6.1),
      dir: new THREE.Vector3(0, 0, 1),
      force: 50,
      source: 'ultramag',
      region: 'armL',
      bone: B.upperArmL,
      severMult: 2,
    };
    const r = manager.applyDamage(e, rearArmHit);
    expect(r.blocked).toBe(false);
    expect(gore.sever).toHaveBeenCalledWith(e.char, 'armL', expect.anything(), expect.anything());
    expect(e.char.severed.has('armL')).toBe(true);
    expect(e.shield).toBe(false);
  });
});

describe('Co-op shield authority and wire whitelisting', () => {
  it('whitelists valid ShieldMode values in claimedDamage and drops unknown strings', () => {
    const baseClaim = {
      t: 'hitClaim' as const,
      id: 1,
      from: 2,
      seq: 1,
      uid: 7,
      amount: 50,
      type: 'bullet' as const,
      source: 'mattock',
      point: [0, 1, -5] as [number, number, number],
      dir: [0, 0, -1] as [number, number, number],
      force: 30,
    };
    for (const mode of SHIELD_MODES) {
      const dmg = claimedDamage({ ...baseClaim, shieldMode: mode });
      expect(dmg).not.toBeNull();
      expect(dmg!.shieldMode).toBe(mode);
    }
    const bogus = claimedDamage({ ...baseClaim, shieldMode: 'notARealMode' as ShieldMode });
    expect(bogus).not.toBeNull();
    expect(bogus!.shieldMode).toBeUndefined();
  });

  it('never rolls Bodkin pierce on co-op guests (rng === null)', () => {
    const bodkinHit = frontHit('bodkin', { armorPiercing: true, load: 'flechette' });
    for (let i = 0; i < 100; i++) {
      expect(resolveShieldHit(bodkinHit, null)).toEqual({ kind: 'nothing' });
    }
  });

  it('replays host shieldBreak and shieldPin facts cleanly on co-op guests', () => {
    const { manager, sounds, spawnRiot } = makeWorld();
    const e1 = spawnRiot();
    manager.model.showShieldShatter(e1, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1.2, -5.8));
    expect(e1.shield).toBe(false);
    expect(e1.face).toBe('move');
    expect(sounds).toContain('riot_shield_break');

    const e2 = spawnRiot();
    manager.model.showShieldPin(e2, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1.2, -5.8));
    expect(e2.shield).toBe(false);
    expect(e2.shieldPinned).toBe(true);
    expect(e2.char.bones[B.chest]!.children.some(c => c.name === 'gaff_pinned_shield')).toBe(true);
  });
});
