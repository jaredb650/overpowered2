import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel, restingModel } from '../rest';
import { quiverDef } from './quiver';
import { ORD_MOUNT_SHIFT } from './quiverParts';
import {
  BOX_TUBES, MICRO_CELLS, MICRO_GROUPS, MOUNT, QUIVER_PUSH, SIX_KINDS, SIX_TUBES, setQuiverOvercharge, type SixKind,
} from './quiverSpec';

const ALL_QUIVER_MODS: readonly ModId[] = [
  'quiverSix', 'quiverMicro', 'quiverSam',
  'quiverCluster', 'quiverTandem', 'quiverFuse', 'quiverFlechette',
  'quiverMirv',
  'quiverWide', 'quiverSpotter',
  'quiverSprint', 'quiverLoiter', 'quiverTop',
  'quiverOvercharge',
  'quiverBraid', 'quiverAirburst',
  'quiverThermo', 'quiverNapalm', 'quiverArc', 'quiverCryo', 'quiverGravity', 'quiverAcid', 'quiverRing', 'quiverLine', 'quiverSkim', 'quiverRam',
  'quiverWire', 'quiverRadar', 'quiverChain', 'quiverVolley', 'quiverFeed', 'quiverScorch', 'quiverKicker',
];

function makeMockKit(): Kit {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  return new Kit(mats);
}

/** Whether an object and every ancestor up to root is visible. */
function isShown(o: THREE.Object3D | null | undefined): boolean {
  if (!o) return false;
  for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) {
    if (!cur.visible) return false;
  }
  return true;
}

function assertFiniteTransforms(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse(o => {
    for (const v of [o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z]) {
      expect(Number.isFinite(v), `${o.name} transform`).toBe(true);
    }
  });
}

let defTwin: ViewDef;
let defComb: ViewDef;
let defRing: ViewDef;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 96,
      height: 70,
      getContext: () => ({
        fillStyle: '',
        font: '',
        textBaseline: '',
        globalAlpha: 1,
        fillRect() {},
        fillText() {},
        beginPath() {},
        arc() {},
        fill() {},
      }),
    }),
  });
  defTwin = quiverDef(makeMockKit(), 'twin');
  defComb = quiverDef(makeMockKit(), 'comb');
  defRing = quiverDef(makeMockKit(), 'ring');
});

afterAll(() => {
  setQuiverOvercharge(0);
  vi.unstubAllGlobals();
});

function defsByKind(): Record<SixKind, ViewDef> {
  return { twin: defTwin, comb: defComb, ring: defRing };
}

describe('Quiver viewmodel & all 33 mods', () => {
  it('fits all 24 micro rounds inside the bezel with a lip between adjacent cells', () => {
    expect(MICRO_CELLS).toHaveLength(24);
    for (const [i, [x, y]] of MICRO_CELLS.entries()) {
      expect(Math.abs(x) + 0.009).toBeLessThan(0.058);
      expect(Math.abs(y) + 0.009).toBeLessThan(0.053);
      for (const [u, v] of MICRO_CELLS.slice(0, i)) expect(Math.hypot(x - u, y - v)).toBeGreaterThan(0.018);
    }
  });

  it('registers all 33 mods with single-string hides and valid scene targets', () => {
    const mods = defTwin.mods!;
    expect(Object.keys(mods).sort()).toEqual([...ALL_QUIVER_MODS].sort());

    for (const id of ALL_QUIVER_MODS) {
      const look = mods[id]!;
      expect(look, id).toBeDefined();
      expect(defTwin.model.root.getObjectByName(look.part), `${id}.part`).toBeTruthy();
      expect(defTwin.model.parts[look.part], `${id}.part in parts`).toBeDefined();
      if (look.hides !== undefined) {
        expect(typeof look.hides, `${id}.hides must be a single string`).toBe('string');
        expect(defTwin.model.root.getObjectByName(look.hides as string), `${id}.hides`).toBeTruthy();
      }
      if (look.also !== undefined) {
        const list = typeof look.also === 'string' ? [look.also] : look.also;
        for (const name of list) {
          expect(defTwin.model.root.getObjectByName(name), `${id}.also ${name}`).toBeTruthy();
        }
      }
      if (look.moves !== undefined) {
        expect(defTwin.model.root.getObjectByName(look.moves.part), `${id}.moves`).toBeTruthy();
      }
      if (look.alsoMoves !== undefined) {
        for (const mv of look.alsoMoves) {
          expect(defTwin.model.root.getObjectByName(mv.part), `${id}.alsoMoves ${mv.part}`).toBeTruthy();
        }
      }
      if (look.muzzle !== undefined) {
        expect(defTwin.model.sockets[look.muzzle], `${id}.muzzle`).toBeDefined();
      }
    }
  });

  it('bakes per-pass AO via bakeModAo on bare and mod geometry and stays within budget', () => {
    const hasShadedAo = (partName: string) => {
      const part = defTwin.model.parts[partName]!;
      let minAo = 255;
      part.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const alb = mesh.geometry.getAttribute('aAlb');
        if (!alb) return;
        for (let i = 0; i < alb.count; i++) {
          const ao = alb.getW(i);
          if (ao < minAo) minAo = ao;
        }
      });
      return minAo < 245;
    };
    expect(hasShadedAo('boxUnit')).toBe(true);
    expect(hasShadedAo('sixUnit')).toBe(true);
    expect(hasShadedAo('microUnit')).toBe(true);
    expect(hasShadedAo('samUnit')).toBe(true);
    expect(hasShadedAo('modOvercharge')).toBe(true);
    for (const def of [defTwin, defComb, defRing]) {
      expect(def.model.triangles).toBeGreaterThan(5000);
      // Every part of all 33 mods for four launchers, most of it hidden at any time. What is drawn is budgeted below.
      expect(def.model.triangles).toBeLessThan(165000);
    }
  });

  it('draws no more than 42,000 triangles in any full fit', () => {
    const rest = restingModel('quiver', defTwin);
    const slots: readonly (readonly ModId[])[] = [
      ['quiverCluster', 'quiverFlechette', 'quiverThermo', 'quiverGravity', 'quiverAcid', 'quiverCryo'], ['quiverMirv', 'quiverChain'], ['quiverWire', 'quiverRadar', 'quiverWide'],
      ['quiverRam', 'quiverSkim', 'quiverSprint'], ['quiverOvercharge', 'quiverVolley'], ['quiverRing', 'quiverLine', 'quiverBraid'],
      ['quiverFeed'], ['quiverScorch', 'quiverKicker'],
    ];
    for (const pod of [null, 'quiverSix', 'quiverMicro', 'quiverSam'] as const) {
      for (let pick = 0; pick < 6; pick++) {
        const fit = new Set<ModId>(slots.map(list => list[pick % list.length]!));
        if (pod) fit.add(pod);
        dressModel(rest.root, defTwin, fit);
        let shown = 0;
        rest.root.traverse(o => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh && isShown(mesh)) shown += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
        });
        expect(shown, `${pod} ${[...fit].join('+')}`).toBeLessThan(42000);
      }
    }
  });

  it('exposes 6 barrel muzzle sockets, SAM muzzle, hand sockets, and 6 BARRELS in rig.ts', () => {
    for (const sock of [
      'muzzle', 'muzzle1', 'muzzle2', 'muzzle3', 'muzzle4', 'muzzle5', 'muzzleSam', 'eject',
      'gripR', 'gripL', 'samGripL', 'leverHold', 'microHold', 'samLoad',
      'load0', 'load1', 'load2', 'load3',
      'sixLoad0', 'sixLoad1', 'sixLoad2', 'sixLoad3', 'sixLoad4', 'sixLoad5',
    ]) {
      expect(defTwin.model.sockets[sock], sock).toBeDefined();
    }
    const rigSrc = fs.readFileSync(path.resolve(__dirname, '../rig.ts'), 'utf8');
    expect(rigSrc).toContain("['muzzle', 'muzzle1', 'muzzle2', 'muzzle3', 'muzzle4', 'muzzle5']");
  });

  it('dresses bare, every single mod alone, and multi-slot combos cleanly in studio restingModel', () => {
    const rest = restingModel('quiver', defTwin);

    // Bare Quiver: boxLauncher + boxUnit + all 4 rounds visible; every pod/mod hidden.
    dressModel(rest.root, defTwin, new Set());
    expect(isShown(rest.root.getObjectByName('boxLauncher'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('boxUnit'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('painter'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('painterLens'))).toBe(true);
    for (let i = 0; i < 4; i++) expect(isShown(rest.root.getObjectByName(`round${i}`))).toBe(true);
    for (const hidden of ['sixUnit', 'microUnit', 'samUnit', 'modWide', 'modSpotter', 'modOvercharge', 'mirvBus', 'ordCluster']) {
      expect(isShown(rest.root.getObjectByName(hidden)), `bare hides ${hidden}`).toBe(false);
    }

    // Every single mod alone renders its primary part without hiding unrelated essentials.
    for (const id of ALL_QUIVER_MODS) {
      dressModel(rest.root, defTwin, new Set([id]));
      expect(isShown(rest.root.getObjectByName(defTwin.mods![id]!.part)), `alone ${id}`).toBe(true);
    }

    // Combo 1: Six-tube + Cluster + MIRV + Wide + Top + Overcharge + Braid.
    dressModel(rest.root, defTwin, new Set<ModId>([
      'quiverSix', 'quiverCluster', 'quiverMirv', 'quiverWide', 'quiverTop', 'quiverOvercharge', 'quiverBraid',
    ]));
    expect(isShown(rest.root.getObjectByName('boxUnit'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('sixUnit'))).toBe(true);
    for (let i = 0; i < 6; i++) {
      expect(isShown(rest.root.getObjectByName(`sixRound${i}`))).toBe(true);
      expect(isShown(rest.root.getObjectByName(`noseClusterSix${i}`))).toBe(true);
    }
    expect(isShown(rest.root.getObjectByName('noseClusterBox0'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('mirvBus'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('mirvCollarSix'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('mirvCollarBox'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('painterLens'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('modWide'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('modTop'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('modOvercharge'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('braidSix'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('braidBox'))).toBe(false);

    // Combo 2: Micro + Flechette + Spotter + Sprint + Airburst.
    dressModel(rest.root, defTwin, new Set<ModId>([
      'quiverMicro', 'quiverFlechette', 'quiverSpotter', 'quiverSprint', 'quiverAirburst',
    ]));
    expect(isShown(rest.root.getObjectByName('boxUnit'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('microUnit'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('microCassette'))).toBe(true);
    for (let g = 0; g < MICRO_GROUPS; g++) expect(isShown(rest.root.getObjectByName(`microGrp${g}`))).toBe(true);
    expect(isShown(rest.root.getObjectByName('noseFlechetteMicro'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('modSpotter'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('sprintMicro'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('airburstMicro'))).toBe(true);

    // Combo 3: SAM total model swap + Tandem + Wide + Sprint + Overcharge.
    dressModel(rest.root, defTwin, new Set<ModId>([
      'quiverSam', 'quiverTandem', 'quiverWide', 'quiverSprint', 'quiverOvercharge',
    ]));
    expect(isShown(rest.root.getObjectByName('boxLauncher'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('boxUnit'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('painter'))).toBe(false);
    expect(isShown(rest.root.getObjectByName('samUnit'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('samRound'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('noseTandemSam'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('ordTandem'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('modWide'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('sprintSam'))).toBe(true);
    expect(isShown(rest.root.getObjectByName('modOvercharge'))).toBe(true);
  });

  it('every new mod shows its own part on every pod, and only on the pod in hand', () => {
    const rest = restingModel('quiver', defTwin);
    const pods = [['Box', null], ['Six', 'quiverSix'], ['Micro', 'quiverMicro'], ['Sam', 'quiverSam']] as const;
    for (const [name, pod] of pods) {
      for (const [mod, part] of [['quiverRing', 'ring'], ['quiverLine', 'line'], ['quiverRam', 'ram'], ['quiverScorch', 'scorch'], ['quiverKicker', 'kicker']] as const) {
        dressModel(rest.root, defTwin, new Set<ModId>(pod ? [pod, mod] : [mod]));
        for (const [other] of pods) expect(isShown(rest.root.getObjectByName(`${part}${other}`)), `${part}${other} on ${name}`).toBe(other === name);
      }
      for (const w of ['Thermo', 'Napalm', 'Arc', 'Cryo', 'Gravity', 'Acid'] as const) {
        const mod = `quiver${w}` as ModId;
        dressModel(rest.root, defTwin, new Set<ModId>(pod ? [pod, mod] : [mod]));
        const nose = name === 'Box' ? `nose${w}Box0` : name === 'Six' ? `nose${w}Six0` : `nose${w}${name}`;
        expect(isShown(rest.root.getObjectByName(nose)), `${nose}`).toBe(true);
        expect(isShown(rest.root.getObjectByName(`ord${w}`))).toBe(true);
      }
      for (const [mod, part] of [['quiverSkim', 'modSkim'], ['quiverChain', 'chainBus'], ['quiverVolley', 'modVolley'], ['quiverWire', 'modWire'], ['quiverRadar', 'modRadar'], ['quiverFeed', 'modFeed']] as const) {
        dressModel(rest.root, defTwin, new Set<ModId>(pod ? [pod, mod] : [mod]));
        expect(isShown(rest.root.getObjectByName(part)), `${part} on ${name}`).toBe(true);
      }
    }
  });

  it('builds and positions mounts cleanly across all three SixKind layouts (twin, comb, ring)', () => {
    const byKind = defsByKind();
    for (const kind of SIX_KINDS) {
      const def = byKind[kind];
      const rest = restingModel('quiver', def);
      dressModel(rest.root, def, new Set<ModId>(['quiverSix', 'quiverOvercharge', 'quiverWide', 'quiverCluster']));
      const mnt = MOUNT[kind];
      const ord = ORD_MOUNT_SHIFT[kind];
      expect(rest.root.getObjectByName('painter')!.position.x, `${kind} painter x`).toBeCloseTo(mnt.painterX, 5);
      expect(rest.root.getObjectByName('painter')!.position.y, `${kind} painter y`).toBeCloseTo(mnt.painterY, 5);
      expect(rest.root.getObjectByName('sightMount')!.position.x, `${kind} sight x`).toBeCloseTo(mnt.painterX, 5);
      expect(rest.root.getObjectByName('deckMount')!.position.y, `${kind} deck y`).toBeCloseTo(mnt.top, 5);
      expect(rest.root.getObjectByName('ordMount')!.position.x, `${kind} ord x`).toBeCloseTo(ord.x, 5);
      expect(rest.root.getObjectByName('ordMount')!.position.y, `${kind} ord y`).toBeCloseTo(ord.y, 5);
      assertFiniteTransforms(rest.root);
    }
  });

  it('animates reload, fire, draw, overcharge segments, and readout cleanly for all 4 launchers', () => {
    const configs: readonly { name: string; mods: readonly ModId[]; magSize: number }[] = [
      { name: 'box', mods: [], magSize: 4 },
      { name: 'six', mods: ['quiverSix', 'quiverOvercharge'], magSize: 6 },
      { name: 'micro', mods: ['quiverMicro', 'quiverOvercharge'], magSize: 24 },
      { name: 'sam', mods: ['quiverSam', 'quiverOvercharge'], magSize: 1 },
    ];

    for (const cfg of configs) {
      const anim = new Anim();
      anim.model = defTwin.model;
      anim.parts = defTwin.model.parts;
      anim.mods = new Set(cfg.mods);
      anim.magSize = cfg.magSize;
      anim.mag = cfg.magSize;

      // Idle + firing shots.
      for (let shot = 1; shot <= Math.min(cfg.magSize, 6); shot++) {
        anim.shots = shot;
        anim.mag = Math.max(0, cfg.magSize - shot);
        anim.sinceFire = 0.04;
        anim.reload = -1;
        anim.charge = shot / Math.max(1, cfg.magSize);
        setQuiverOvercharge(shot / 6);
        defTwin.model.resetParts();
        anim.left.begin(defTwin.left);
        anim.right.begin(defTwin.right);
        defTwin.animate(anim);
        defTwin.readout?.(anim);
        assertFiniteTransforms(defTwin.model.root);
      }

      // Check SAM left hand targets `samGripL` at idle.
      if (cfg.name === 'sam') {
        anim.reload = -1;
        defTwin.model.resetParts();
        anim.left.begin(defTwin.left);
        defTwin.animate(anim);
        expect(anim.left.names.slice(0, anim.left.steps)).toContain('samGripL');
      }

      // Check six-tube aligns muzzle0..3 to `SIX_TUBES.twin[0..3]`.
      if (cfg.name === 'six') {
        expect(defTwin.model.sockets.muzzle!.position.x).toBeCloseTo(SIX_TUBES.twin[0]![0], 5);
        expect(defTwin.model.sockets.muzzle1!.position.x).toBeCloseTo(SIX_TUBES.twin[1]![0], 5);
      } else if (cfg.name === 'box') {
        expect(defTwin.model.sockets.muzzle!.position.x).toBeCloseTo(BOX_TUBES[0]![0], 5);
      }

      // Step through entire reload (0..1) and draw (0..1).
      for (let step = 0; step <= 20; step++) {
        const p = step / 20;
        anim.reload = p;
        anim.draw = p;
        anim.sinceFire = 99;
        defTwin.model.resetParts();
        anim.left.begin(defTwin.left);
        anim.right.begin(defTwin.right);
        defTwin.animate(anim);
        assertFiniteTransforms(defTwin.model.root);
      }
    }

    // Verify progressive overcharge glow levels on `oc0..oc4`.
    const a = new Anim();
    a.model = defTwin.model;
    a.parts = defTwin.model.parts;
    a.mods = new Set<ModId>(['quiverOvercharge']);
    a.mag = a.magSize = 4;
    setQuiverOvercharge(0);
    defTwin.model.resetParts();
    defTwin.animate(a);
    const idleOc4 = defTwin.model.glows.oc4!.color.r;

    setQuiverOvercharge(1);
    defTwin.model.resetParts();
    defTwin.animate(a);
    const fullOc4 = defTwin.model.glows.oc4!.color.r;
    expect(fullOc4).toBeGreaterThan(idleOc4 * 5);
    expect(QUIVER_PUSH.six.length).toBe(6);
  });
});
