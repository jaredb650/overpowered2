/**
 * The Elite Troops' looks: the bake is all there and inside its budget, each unit wears its kit, the game's plates are
 * handed to what he really wears, the adaptations go on and off, and the new arm animation leaves other soldiers alone.
 */
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { archetypeById, CAST, rigFor } from '../archetypes';
import { HumanoidBone as B } from '../rig';
import { HumanoidAnimator } from '../animation/HumanoidAnimator';
import type { Character } from '../Character';
import type { CapsuleHit, Ctx } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { ENEMIES } from '../../enemies/data';
import { parseModel } from '../model';
import { hasRigidGear, SHELL, shellSlots } from './shell';
import { CARRIER, HELMET } from '../../enemies/wounds/armour';
import type { Plate, PlateSpec } from '../../enemies/armor';
import type { Manifest, ModelMeta, Socket } from '../format';
import { ELITE_CARRY } from './carry';
import { ELITE_SHIELD, ELITE_SHIELD_WORLD, ELITE_RIOT_SCALE } from './dims';
import { bindElitePlates } from '../../enemies/outpost/elite/dress';
import { abdomenPlate, armPlate, beltLink, boltVisor, breachRam, carrierBack, carrierFront, dripFrame, extinguisher, fireMantle, fireWrap, flashShutter, heldRound, rifleCase } from './geometry';
import { CAPE_BEHIND, capeGeometry, layCape } from './cape';
import { kitIndex, rayKit } from '../../gore/surface';

import { ELITE_EXTRA_MODELS, ELITE_IDS, type EliteId } from './ids';
import { ELITE_ADAPTATIONS, eliteLook, fitElite, poseEliteWings, refitElite, setEliteAdaptation, spinEliteBarrels, type PropSource } from './kit';

const DIR = 'public/assets/characters';
const manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, 'utf8')) as Manifest;

const metaOf = (id: string): ModelMeta => {
  const buf = readFileSync(`${DIR}/${manifest.models[id]!.file}`);
  const json = buf.readUInt32LE(8);
  return JSON.parse(buf.subarray(12, 12 + json).toString('utf8')) as ModelMeta;
};

const modelsOf = (id: EliteId): string[] => [id, ...archetypeById(id).props.map(p => p.model), ...(ELITE_EXTRA_MODELS[id] ?? [])];

describe('the Elite bake', () => {
  it('has every body and every piece it mounts, loaded only on request', () => {
    for (const id of ELITE_IDS) {
      const def = archetypeById(id);
      expect(def.onRequest, id).toBe(true);
      expect(def.stumps, id).toBe('flesh');
      expect(def.rig, id).toBe('humanoid');
      expect(CAST.some(a => a.id === id), `${id} must not load with the ordinary cast`).toBe(false);
      for (const model of modelsOf(id)) expect(manifest.models[model], `${id} needs ${model}`).toBeDefined();
    }
  });

  it('stays under 30 MB in all, with no file over 5 MB', () => {
    const models = new Set(ELITE_IDS.flatMap(modelsOf));
    let total = 0;
    for (const model of models) {
      const meta = metaOf(model);
      for (const file of [manifest.models[model]!.file, meta.atlas?.albedo, meta.atlas?.normal]) {
        if (!file) continue;
        const size = statSync(`${DIR}/${file}`).size;
        expect(size, file).toBeLessThan(5e6);
        total += size;
      }
    }
    expect(total).toBeLessThan(30e6);
  });

  it('keeps each body near the humanoid triangle budget, with stump caps to come apart at', () => {
    for (const id of ELITE_IDS) {
      const meta = metaOf(id);
      expect(meta.triangles, id).toBeGreaterThanOrEqual(12000);
      expect(meta.triangles, id).toBeLessThanOrEqual(16000);
      expect(meta.caps.length, id).toBeGreaterThan(5);
      expect(meta.atlas?.size, id).toBe(1024);
    }
  });

  it('draws the shield to the size the game stands people behind', () => {
    const wing = (ELITE_SHIELD_WORLD.width - ELITE_SHIELD_WORLD.centre) / 2;
    expect(ELITE_SHIELD.wingWidth * ELITE_RIOT_SCALE * Math.cos(ELITE_SHIELD_WORLD.cant)).toBeCloseTo(wing, 6);
    expect(2 * ELITE_SHIELD.centreHalf * ELITE_RIOT_SCALE).toBeCloseTo(1.2, 6);
    expect(ELITE_SHIELD.height * ELITE_RIOT_SCALE).toBeCloseTo(ELITE_SHIELD_WORLD.top - ELITE_SHIELD_WORLD.bottom, 6);
    expect(archetypeById('elite_riot').proportions.scale).toBe(ELITE_RIOT_SCALE);
    const sockets = metaOf('eliteShield').sockets;
    expect(sockets.hingeL!.pos[0] - sockets.hingeR!.pos[0]).toBeCloseTo(2 * ELITE_SHIELD.centreHalf, 4);
  });

  it('builds every code-made piece as sound geometry', () => {
    const pieces = [
      carrierFront(0.3, 0.24), carrierFront(0.25, 0.2, true), carrierBack(0.5, 0.4), abdomenPlate(0.4, 0.18), armPlate(0.18, 0.26),
      fireMantle(0.5, 0.3), fireWrap(0.1, 0.2), extinguisher(), flashShutter(0.13), boltVisor(0.15), { solid: beltLink(), glow: null },
      heldRound('mag'), heldRound('drum'), heldRound('box'), heldRound('rocket'), heldRound('cell'), rifleCase(1.42), breachRam(), dripFrame(),
    ];
    for (const p of pieces) {
      for (const g of [p.solid, p.glow]) {
        if (!g) continue;
        const a = g.getAttribute('position').array as Float32Array;
        expect(a.length).toBeGreaterThan(0);
        expect(a.every(Number.isFinite)).toBe(true);
      }
    }
  });
});

/** A body as the library would hand it to the kit: bones at rest, its archetype's props on them, no renderer. */
function fakeBody(id: EliteId) {
  const def = archetypeById(id);
  const rig = rigFor(def);
  const root = new THREE.Group();
  const bones = rig.bones.map(b => {
    const bone = new THREE.Bone();
    bone.position.set(...(b.offset as [number, number, number]));
    return bone;
  });
  rig.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));
  const anim = new HumanoidAnimator(bones, rig, def, root, new Set(), () => false);
  // A stand-in skin: a column the height of the man, deep enough to measure a chest and a face on.
  const column = new THREE.BoxGeometry(0.3, rig.height, 0.26, 2, 40, 2);
  column.translate(0, rig.height / 2, 0);
  const props: { bone: number; object: THREE.Object3D; untilReset: boolean }[] = [];
  const attachProp = (bone: number, object: THREE.Object3D, untilReset = false) => {
    bones[bone]!.add(object);
    props.push({ bone, object, untilReset });
  };
  const sockets = metaOf(id).sockets;
  const named = (model: string) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
    mesh.name = model;
    return mesh;
  };
  for (const p of def.props) attachProp(sockets[p.socket]!.bone, named(p.model));
  const c = {
    archetype: id, rig, root, bones, anim, props, attachProp, isHidden: () => false,
    mesh: new THREE.Mesh(column, new THREE.MeshStandardMaterial()),
  } as unknown as Character;
  const ctx = { render: { materials: { patch: <T>(m: T) => m } } } as unknown as Ctx;
  const file = readFileSync(`${DIR}/${id}.bin`);
  const source: PropSource = {
    shell: parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)).eliteShell,
    make: named,
    sockets: (model: string): Record<string, Socket> => metaOf(model).sockets,
  };
  fitElite(ctx, c, def, source);
  return { c, def, bones, anim, props, root };
}

const plate = (spec: PlateSpec): Plate => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.05), new THREE.MeshStandardMaterial());
  return { spec, hp: 40, mesh };
};

describe('the Elite kit on a body', () => {
  it.each(ELITE_IDS)('fits the complete %s shell with a distinct hit index per guard', id => {
    const { c, bones } = fakeBody(id);
    const look = eliteLook(c)!;
    const plates = ENEMIES[id].plates!.map(plate);
    bindElitePlates({ char: c, plates } as unknown as Enemy);
    expect([...look.plates.keys()]).toEqual([...shellSlots(id), ...(hasRigidGear(id) ? ['gear'] : [])]);
    expect(plates.length).toBe(look.plates.size + Number(!!look.helmet));
    expect(plates.length).toBeLessThan(31); // room for the adaptive visor and a positive cut mask
    expect(new Set(plates.map(p => p.mesh)).size).toBe(plates.length);
    for (const [slot, mount] of look.plates) {
      const index = plates.findIndex(p => p.mesh === mount.mesh);
      expect(index, slot).toBeGreaterThanOrEqual(0);
      expect(kitIndex(mount.mesh, '')).toBe(index);
      expect(plates[index]!.spec.bone, slot).toBe(slot === 'gear' ? B.chest : SHELL[slot as keyof typeof SHELL][0]);
      expect(mount.mesh.parent).toBe(bones[mount.bone]);
      expect(mount.size.every(v => v > 0 && v < c.rig.height), slot).toBe(true);
      expect(mount.mesh.geometry.attributes.position!.array.every(Number.isFinite)).toBe(true);
    }
  });

  it('hands back moving parts: barrels on the minigun, two wings on the shield hinges', () => {
    const brute = eliteLook(fakeBody('elite_brute').c)!;
    expect(brute.barrels?.parent).toBe(brute.gun);
    expect(brute.belt).not.toBeNull();
    const riot = fakeBody('elite_riot');
    const look = eliteLook(riot.c)!;
    expect(look.wings).toHaveLength(2);
    // The wing on his left first (+x), raked back by the cant; folding swings it further behind, mirrored on the right.
    expect(look.wings![0].position.x).toBeGreaterThan(look.wings![1].position.x);
    poseEliteWings(riot.c, 0);
    expect(look.wings![0].rotation.y).toBeCloseTo(ELITE_SHIELD_WORLD.cant, 6);
    expect(look.wings![1].rotation.y).toBeCloseTo(-ELITE_SHIELD_WORLD.cant, 6);
    poseEliteWings(riot.c, 1);
    expect(look.wings![0].rotation.y).toBeCloseTo(ELITE_SHIELD_WORLD.folded, 6);
    expect(spinEliteBarrels(fakeBody('elite_trooper').c, 1)).toBe(false);
  });

  it('gives each plate the game fits to the piece worn there, so the helmet and carrier are what shoot off', () => {
    const { c } = fakeBody('elite_trooper');
    const look = eliteLook(c)!;
    const chest = plate(CARRIER), head = plate(HELMET);
    const slabs = [chest.mesh, head.mesh];
    const e = { char: c, plates: [chest, head] } as unknown as Enemy;
    bindElitePlates(e);
    expect(chest.mesh).toBe(look.plates.get('front')!.mesh);
    expect(chest.worn).toBe(false);
    expect(chest.spec.offset).toEqual(look.plates.get('front')!.offset);
    expect(chest.spec.hp).toBe(CARRIER.hp);
    expect(head.mesh).toBe(look.helmet);
    expect(head.worn).toBe(true);
    for (const s of slabs) expect(s.parent).toBeNull();
    const specs = [chest.spec, head.spec];
    bindElitePlates(e);
    expect([chest.spec, head.spec]).toEqual(specs);
  });

  it('puts a plate and a helmet that were shot off back on a pooled body', () => {
    const { c, bones } = fakeBody('elite_trooper');
    const look = eliteLook(c)!;
    const front = look.plates.get('front')!.mesh;
    const helmet = look.helmet!;
    const air = new THREE.Group();
    air.add(front, helmet);
    refitElite(c);
    // The ones in the air keep flying; the body wears copies.
    expect(front.parent).toBe(air);
    expect(look.plates.get('front')!.mesh.parent).toBe(bones[B.chest]);
    expect(look.helmet!.parent).toBe(bones[B.head]);
    expect(look.helmet).not.toBe(helmet);
  });

  it('wears the adaptations only when asked, and sheds them for the next man', () => {
    const { c, props } = fakeBody('elite_gunner');
    const base = props.length;
    for (const kind of ELITE_ADAPTATIONS) {
      expect(setEliteAdaptation(c, kind, true)).toBe(true);
      expect(setEliteAdaptation(c, kind, true)).toBe(true);
    }
    const worn = props.slice(base);
    // The mantle and four wraps, the canister, the shutter and the bolted plate.
    expect(worn).toHaveLength(8);
    expect(worn.every(p => p.untilReset && p.object.parent)).toBe(true);
    setEliteAdaptation(c, 'coating', false);
    expect(props.length).toBe(base + 3);
    refitElite(c);
    expect(props.length).toBe(base);
  });
});

describe('the Elite arms', () => {
  const grip = () => ({ socketPos: new THREE.Vector3(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: new THREE.Vector3(0, 0, 0.22) });

  function posed(id: EliteId) {
    const b = fakeBody(id);
    b.anim.treadmill = true;
    // The Bulwark's sidearm is held in one hand: the other has the shield.
    b.anim.setGrip(id === 'elite_riot' ? { ...grip(), foregrip: null } : grip());
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) b.anim.update(1 / 60, 0);
      b.root.updateMatrixWorld(true);
    };
    run(0.5);
    const hand = (bone: number) => b.bones[bone]!.getWorldPosition(new THREE.Vector3());
    return { ...b, run, hand };
  }

  it('takes the off hand from the gun to reload and brings it back', () => {
    for (const id of ELITE_IDS) {
      if (id === 'elite_riot') continue;
      const b = posed(id);
      const held = b.hand(B.handL);
      expect(b.anim.reload(2), id).toBe(true);
      let away = 0;
      for (let i = 0; i < 20; i++) {
        b.run(0.1);
        away = Math.max(away, b.hand(B.handL).distanceTo(held));
      }
      b.run(0.5);
      expect(away, `${id} hand travel`).toBeGreaterThan(0.12);
      expect(b.anim.reloading, id).toBe(false);
      expect(b.hand(B.handL).distanceTo(held), `${id} hand back`).toBeLessThan(0.08);
    }
  });

  it('puts a magazine or a rocket in the free hand for the middle of a reload only', () => {
    for (const id of ELITE_IDS) {
      const b = posed(id);
      const held = eliteLook(b.c)!.held;
      // The minigun is only cleared by hand, and the Bulwark's free hand has the shield.
      if (id === 'elite_brute' || id === 'elite_riot') {
        expect(held, id).toBeNull();
        continue;
      }
      expect(held!.parent, id).toBe(b.bones[B.handL]);
      expect(held!.visible, `${id} before`).toBe(false);
      b.anim.reload(2);
      const seen: boolean[] = [];
      for (let i = 0; i < 24; i++) {
        b.run(0.1);
        seen.push(held!.visible);
      }
      expect(seen[0], `${id} at the start`).toBe(false);
      expect(seen.some(Boolean), `${id} in hand`).toBe(true);
      expect(seen[seen.length - 1], `${id} after`).toBe(false);
      // A reload cut short, and a body going back to the pool, both leave the hand empty.
      b.anim.reload(2);
      b.run(0.8);
      b.anim.cancelReload();
      b.run(0.1);
      expect(held!.visible, `${id} cancelled`).toBe(false);
    }
  });

  it('leaves every other soldier without a reload of this kind', () => {
    const def = archetypeById('trooper');
    const rig = rigFor(def);
    const root = new THREE.Group();
    const bones = rig.bones.map(() => new THREE.Bone());
    const anim = new HumanoidAnimator(bones, rig, def, root, new Set(), () => false);
    anim.setGrip(grip());
    expect(anim.reload(2)).toBe(false);
  });

  it('stands the shield where the game puts its hit surface', () => {
    const socket = metaOf('elite_riot').sockets.handL!;
    const b = posed('elite_riot');
    const rot = new THREE.Quaternion(...(socket.rot as [number, number, number, number]));
    b.anim.setShield(rot);
    b.run(1);
    // The shield mesh hangs on the hand's socket at the body's scale; its `centre` socket is the middle of the face.
    const hand = b.bones[B.handL]!;
    const turn = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(rot);
    const held = new THREE.Vector3(...(socket.pos as [number, number, number])).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()))
      .add(hand.getWorldPosition(new THREE.Vector3()));
    const face = new THREE.Vector3(...(metaOf('eliteShield').sockets.centre!.pos as [number, number, number]))
      .multiplyScalar(ELITE_RIOT_SCALE).applyQuaternion(turn).add(held);
    expect(face.x).toBeCloseTo(0, 1);
    expect(face.y).toBeCloseTo((ELITE_SHIELD_WORLD.top + ELITE_SHIELD_WORLD.bottom) / 2, 1);
    expect(face.z).toBeCloseTo(ELITE_SHIELD_WORLD.forward, 1);
  });

  it('holds the Bulwark shield at one height while he walks, its foot never under the floor on a knee', () => {
    const b = posed('elite_riot');
    b.anim.setShield(new THREE.Quaternion());
    const k = ELITE_CARRY.elite_riot.shield!;
    b.anim.setLocomotion({ speed: 2.5, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    const heights: number[] = [];
    for (let i = 0; i < 40; i++) {
      b.run(0.05);
      heights.push(b.hand(B.handL).y);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.07);
    b.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
    b.anim.setPosture('cover');
    b.run(1.5);
    const foot = b.hand(B.handL).y - (k.y - ELITE_SHIELD_WORLD.bottom);
    expect(foot).toBeGreaterThan(-0.06);
  });
});

describe('what stands clear of an Elite and the rounds that reach it', () => {
  const hit = (): CapsuleHit => ({ point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, bone: 0, region: 'chest' }) as unknown as CapsuleHit;

  it('hits the knee, shin and calf independently and leaves a clear shot after removal', () => {
    const { c, root, bones } = fakeBody('elite_trooper');
    const plates = ENEMIES.elite_trooper.plates!.map(plate);
    bindElitePlates({ char: c, plates } as unknown as Enemy);
    root.updateMatrixWorld(true);
    const aim = (slot: 'kneeL' | 'shinL' | 'calfL') => {
      const index = plates.findIndex(p => p.spec.eliteSlot === slot);
      const target = plates[index]!.mesh;
      const direction = new THREE.Vector3(0, 0, slot === 'calfL' ? 1 : -1);
      const from = target.getWorldPosition(new THREE.Vector3()).addScaledVector(direction, -1);
      const shot = hit();
      const fire = () => rayKit(bones, c.rig, null, from, direction, 1.07, shot);
      expect(fire(), slot).toBe(true);
      expect(shot.surface?.part).toBe(index);
      target.visible = false;
      expect(fire(), slot).toBe(false);
    };
    aim('kneeL');
    aim('shinL');
    aim('calfL');
    refitElite(c);
    expect(plates.every(p => p.mesh.visible)).toBe(true);
  });

  it('lets rounds knock rigid equipment off while passing through the cloth cape', () => {
    const wears: Partial<Record<EliteId, string>> = { elite_sniper: 'eliteRifleCase', elite_gunner: 'eliteRam', elite_warden: 'eliteDripFrame', elite_advisor: 'eliteCape' };
    for (const id of ELITE_IDS) {
      const b = fakeBody(id);
      const gear = eliteLook(b.c)!.gear;
      expect(gear?.name ?? null, id).toBe(wears[id] ?? null);
      if (!gear) continue;
      expect(gear.parent, id).toBe(b.bones[B.chest]);
      const plates = ENEMIES[id].plates!.map(plate);
      bindElitePlates({ char: b.c, plates } as unknown as Enemy);
      const index = kitIndex(gear, 'chest');
      if (id === 'elite_advisor') expect(index).toBeUndefined();
      else expect(plates[index!]!.spec.eliteSlot).toBe('gear');
    }
  });

  it('lets a round from behind land on a pack with a weak point, and passes one from the front', () => {
    for (const [id, model] of [['elite_flamer', 'eliteTanks'], ['elite_rocketeer', 'eliteRocketPack']] as const) {
      const b = fakeBody(id);
      const pack = b.props.find(p => p.object.name === model)!.object as THREE.Mesh;
      expect(kitIndex(pack, 'chest'), model).toBe(-2);
      pack.geometry = new THREE.BoxGeometry(0.7, 0.8, 0.2);
      pack.position.set(0, 0.2, -0.3);
      b.root.updateMatrixWorld(true);
      const at = pack.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.28, 0.2, 0));
      const rig = b.c.rig;
      const fromBehind = rayKit(b.bones, rig, null, at.clone().add(new THREE.Vector3(0, 0, -4)), new THREE.Vector3(0, 0, 1), 20, hit());
      const fromFront = rayKit(b.bones, rig, null, at.clone().add(new THREE.Vector3(0, 0, 4)), new THREE.Vector3(0, 0, -1), 20, hit());
      expect(fromBehind, `${model} from behind`).toBe(true);
      expect(fromFront, `${model} from the front`).toBe(false);
    }
  });
});

describe('gear above the helmet crown', () => {
  it.each([
    ['elite_trooper', 'eliteHelmetTrooper', 0.37],
    ['elite_smg', 'eliteHelmetSmg', 0.32],
  ] as const)('%s lets the mast or crest take a hit only when fitted as armor', (id, model, height) => {
    const b = fakeBody(id);
    const helmet = eliteLook(b.c)!.helmet!;
    expect(helmet.name).toBe(model);
    // A stand-in with a dome up to 0.27 m and a separate block at the height of the decoration.
    const dome = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    dome.translate(0, 0.17, 0);
    const top = new THREE.BoxGeometry(0.1, 0.06, 0.1);
    top.translate(0, height, 0);
    helmet.geometry = mergeGeometries([dome, top])!;
    b.root.updateMatrixWorld(true);
    const at = (x: number, y: number) => helmet.localToWorld(new THREE.Vector3(x, y, 0));
    const shoot = (to: THREE.Vector3) => {
      const out = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, bone: 0, region: 'chest' } as unknown as CapsuleHit;
      return rayKit(b.bones, b.c.rig, null, to.clone().add(new THREE.Vector3(0, 0, 4)), new THREE.Vector3(0, 0, -1), 20, out);
    };
    expect(shoot(at(0, 0.2))).toBe(true);
    expect(shoot(at(0, height))).toBe(false);
    bindElitePlates({ char: b.c, plates: [plate(HELMET)] } as unknown as Enemy);
    expect(shoot(at(0, height))).toBe(true);
  });
});

describe('the Advisor cape', () => {
  const SCALE = 1.08;
  const lay = (chest: THREE.Matrix4, floor = 0) => {
    const g = capeGeometry();
    layCape(g, chest, floor, SCALE);
    const at = g.sheet.getAttribute('position');
    const local = Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
    const world = local.map(v => v.clone().applyMatrix4(chest));
    return { local, world, low: Math.min(...world.map(v => v.y)), high: Math.max(...world.map(v => v.y)) };
  };
  const chestAt = (y: number, pitch = 0, roll = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, 0, roll)).setPosition(0, y, 0);

  it('hangs to about the knee on a standing man, behind his back', () => {
    const c = lay(chestAt(1.35));
    expect(c.low).toBeGreaterThan(0.3);
    expect(c.low).toBeLessThan(0.9);
    for (const v of c.local) expect(v.z).toBeLessThan(-0.1 * SCALE);
  });

  it('never goes under the floor: on a knee, lying out, or tumbling', () => {
    for (const y of [0.75, 0.55, 0.35]) {
      for (const pitch of [0, 0.7, 1.5, -1.2, 3.1]) {
        for (const roll of [0, -1.5, 3.1]) {
          const c = lay(chestAt(y, pitch, roll));
          expect(c.low, `chest ${y} pitch ${pitch} roll ${roll}`).toBeGreaterThanOrEqual(Math.min(0, y - 0.12 * SCALE) - 0.001);
        }
      }
    }
  });

  it('hangs from the same place on his back however he is turned, and is held behind it when he is upright', () => {
    const a = lay(chestAt(1.35));
    const b = lay(chestAt(1.35, 0.9, -1.4));
    for (let i = 0; i < 7; i++) expect(a.local[i]!.distanceTo(b.local[i]!)).toBeLessThan(1e-6);
    for (const v of lay(chestAt(1.35, 0.5)).local) expect(v.z).toBeLessThanOrEqual(-(CAPE_BEHIND - 0.02) * SCALE);
  });
});

