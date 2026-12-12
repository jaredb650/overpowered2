import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import type { CorpsePlate, Ctx, DamageInfo } from '../core/contracts';
import { bucklePlate, deformPlateLocal, plateContact, PlateDebris, plateGeometry, plateMaterial, type Plate, type PlatePaint, type PlateSpec } from '../enemies/armor';
import { armourHit, classOf, plateShatterChance } from '../enemies/damage';
import { Props } from '../enemies/commander/props';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import { registerImpactPlate } from './surface';
import { TestDummy } from './testDummy';

const PAINT: PlatePaint = {
  body: 0x55606e,
  rib: 0x45505e,
  edge: 0x8090a0,
  bolt: 0xb0b8c0,
  stripe: 0xd0a030,
};

const CHEST_PLATE_SPEC: PlateSpec = {
  regions: ['chest'],
  bone: B.chest,
  hp: 0.5,
  size: [0.46, 0.42, 0.08],
  offset: [0, 0.02, 0.24],
  shape: 'slab',
  paint: PAINT,
};

const rig = humanoidRig('corpse-armor-test');
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('dead body armor plates stay damageable, deformable, and shootable/slashable off', () => {
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  let debris: PlateDebris;
  let scene: THREE.Scene;

  beforeAll(async () => {
    physics = await Physics.create();
    scene = new THREE.Scene();
    ctx = makeCtx({
      physics,
      render: {
        scene,
        decals: { add() {}, splat() {}, clear() {}, addArmourMark() {} },
        materials: { patch: <T extends THREE.Material>(m: T): T => m },
      } as unknown as Ctx['render'],
    });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
    physics.flushQueries();
    debris = new PlateDebris(ctx);
  });

  afterAll(() => {
    gore?.clear();
    debris?.clear();
  });

  function spawnArmoredCorpse(plateHp = 45): { char: TestDummy; plate: Plate; platePos: THREE.Vector3 } {
    gore.clear();
    debris.clear();
    const char = new TestDummy(rig);
    scene.add(char.root);
    char.root.updateMatrixWorld(true);
    char.mesh.skeleton.calculateInverses();

    const mesh = new THREE.Mesh(plateGeometry(CHEST_PLATE_SPEC), plateMaterial(ctx));
    mesh.position.set(CHEST_PLATE_SPEC.offset[0], CHEST_PLATE_SPEC.offset[1], CHEST_PLATE_SPEC.offset[2]);
    char.bones[B.chest]!.add(mesh);
    registerImpactPlate(mesh, 0);
    char.root.updateMatrixWorld(true);

    const plate: Plate = { spec: CHEST_PLATE_SPEC, hp: plateHp, mesh, worn: false };
    const wearOut = { wear: 0, through: 0 };
    const hitOut = { through: 0, broken: false };

    const adapter: CorpsePlate = {
      part: 0,
      bone: B.chest,
      helmet: false,
      get mesh() { return plate.mesh; },
      get hp() { return plate.hp; },
      contact(wp, wd, outPt, outN) {
        if (plate.hp <= 0 || !plate.mesh.visible) return false;
        plateContact(plate, wp, wd, outPt, outN);
        return true;
      },
      hit(d, localPt, localN) {
        if (plate.hp <= 0 || !plate.mesh.visible) {
          hitOut.through = d.amount;
          hitOut.broken = false;
          return hitOut;
        }
        deformPlateLocal(plate.mesh, localPt, localN, d);
        if (d.pierces) {
          wearOut.wear = plate.hp;
          wearOut.through = d.amount;
        } else {
          const cls = d.armour ?? classOf(d.source, d.amount);
          armourHit(cls, plate.hp, d.amount, d.amount, 1, d.load, wearOut);
        }
        plate.hp -= wearOut.wear;
        const broken = plate.hp <= 0;
        if (broken) {
          const overkill = Math.max(0, -plate.hp);
          plate.hp = 0;
          const shatter = plateShatterChance(d, plateHp, overkill);
          debris.launch(plate, d.dir.clone().negate(), shatter);
          hitOut.through = Math.max(wearOut.through, overkill > 0 ? overkill : d.amount * 0.35);
        } else {
          bucklePlate(plate, plateHp, localPt);
          hitOut.through = wearOut.through;
        }
        hitOut.broken = broken;
        return hitOut;
      },
      blast(strength, dir) {
        if (plate.hp <= 0 || !plate.mesh.visible || strength <= 0.1) return false;
        plate.hp -= plateHp * strength * 0.85;
        if (plate.hp <= 0) {
          plate.hp = 0;
          debris.launch(plate, dir, 0.92);
          return true;
        }
        return false;
      },
    };

    gore.attachPlates(char, [adapter]);
    gore.ragdoll(char);
    char.root.updateMatrixWorld(true);
    const platePos = new THREE.Vector3();
    mesh.getWorldPosition(platePos);
    return { char, plate, platePos };
  }

  it('lets a pellet take the rectangular visor off a fallen soldier without touching his carrier', () => {
    const { char, plate } = spawnArmoredCorpse();
    const props = new Props(ctx);
    props.fit(char, 'visor');
    const head = char.bones[B.head]!;
    head.updateWorldMatrix(true, true);
    // Outside the face, through the visor's side bracket.
    const origin = v(0.13, 0.06, 0.6).applyMatrix4(head.matrixWorld);
    const dir = v(0, 0, -1).transformDirection(head.matrixWorld);
    const hit = gore.raycastCorpses(origin, dir, 1, true)!;
    expect(hit.bone).toBe(B.head);
    expect(hit.surface?.part).toBe(-2);
    const before = gore.breaks.made.knocked;
    gore.damageCorpse(hit, { amount: 10, type: 'pellet', point: hit.point.clone(), dir, force: 5, source: 'shotgun' });
    expect(gore.breaks.made.knocked).toBe(before + 1);
    expect(props.mask(char)).toBe(0);
    expect(plate.hp).toBe(45);
    expect(gore.raycastCorpses(origin, dir, 1, true)?.surface?.part).not.toBe(-2);
  });

  it('deforms and buckles a dead body chest plate on light hits, then shoots it off and exposes flesh underneath', () => {
    const { plate, platePos } = spawnArmoredCorpse(40);
    const origin = platePos.clone().add(v(0, 0, 1.5));
    const dir = v(0, 0, -1);

    // 1. Precise raycast hits the corpse's fitted plate.
    const hit1 = gore.raycastCorpses(origin, dir, 4, true);
    expect(hit1).not.toBeNull();
    expect(hit1!.surface?.part).toBe(0);

    // 2. First light SMG round dents & buckles the plate, reducing HP without removing it.
    const smgDmg: DamageInfo = {
      amount: 22, type: 'bullet', point: hit1!.point.clone(), dir: dir.clone(), force: 12, source: 'smg',
    };
    gore.damageCorpse(hit1!, smgDmg);
    expect(plate.hp).toBeLessThan(40);
    expect(plate.hp).toBeGreaterThan(0);
    expect(plate.mesh.visible).toBe(true);
    expect(plate.mesh.userData.deformed).toBe(true);

    // 3. Medium rifle round destroys and shoots/shatters the plate off the corpse.
    const hit2 = gore.raycastCorpses(origin, dir, 4, true);
    expect(hit2).not.toBeNull();
    expect(hit2!.surface?.part).toBe(0);
    const rifleDmg: DamageInfo = {
      amount: 50, type: 'bullet', point: hit2!.point.clone(), dir: dir.clone(), force: 22, source: 'harrow',
    };
    gore.damageCorpse(hit2!, rifleDmg);
    expect(plate.hp).toBe(0);
    expect(plate.mesh.visible).toBe(false);
    expect(plate.mesh.parent).toBeNull();

    // 4. Subsequent ray passes right past where the plate was and hits the corpse skin directly (surface.part === -1).
    const hit3 = gore.raycastCorpses(origin, dir, 4, true);
    expect(hit3).not.toBeNull();
    expect(hit3!.surface?.part).toBe(-1);
  });

  it('allows katana slashes to scrape, deform, and slice plates off dead bodies', () => {
    const { plate, platePos } = spawnArmoredCorpse(35);
    const origin = platePos.clone().add(v(0, 0, 1.4));
    const dir = v(0, 0, -1);

    const hit1 = gore.raycastCorpses(origin, dir, 4, true);
    expect(hit1?.surface?.part).toBe(0);

    // Light katana slash scrapes and wears the corpse plate.
    const slash1: DamageInfo = {
      amount: 32, type: 'slash', point: hit1!.point.clone(), dir: dir.clone(), force: 40, source: 'sword',
      slicePlaneNormal: v(0.2, 0.98, 0).normalize(),
    };
    gore.damageCorpse(hit1!, slash1);
    expect(plate.hp).toBeLessThan(35);
    expect(plate.mesh.userData.deformed).toBe(true);

    // Follow-up heavy katana slash finishes breaking the plate off.
    const hit2 = gore.raycastCorpses(origin, dir, 4, true);
    expect(hit2?.surface?.part).toBe(0);
    const slash2: DamageInfo = {
      amount: 85, type: 'slash', point: hit2!.point.clone(), dir: dir.clone(), force: 65, source: 'sword',
      slicePlaneNormal: v(-0.3, 0.95, 0).normalize(),
    };
    gore.damageCorpse(hit2!, slash2);
    expect(plate.hp).toBe(0);
    expect(plate.mesh.visible).toBe(false);
  });

  it('blows surviving armor plates off dead bodies caught in nearby blasts', () => {
    const { plate, platePos } = spawnArmoredCorpse(40);
    // Close strong blast right next to the corpse tears the plate off.
    gore.blast(platePos.clone().add(v(0, 0, 0.6)), 6, 320);
    expect(plate.hp).toBe(0);
    expect(plate.mesh.visible).toBe(false);
  });
});
