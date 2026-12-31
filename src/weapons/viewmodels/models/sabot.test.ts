/** The Sabot's model (2026-12-31): its size, its clip counting down, what moves on a shot, and what each mod puts on it. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { MOD_ORDER, MODS } from '../../mods';
import { WEAPONS } from '../../data';
import { SABOT_MAG } from '../../sabot';
import { Anim, type ViewDef } from '../def';
import { Kit } from '../kit/kit';
import type { VmMaterials } from '../kit/materials';
import { dressModel } from '../rest';
import { SABOT_EMPTY, SABOT_PARTIAL, barrelBack, boltBack, sabotDef } from './sabot';
import { BIG_ROUNDS, LEAN, STD_ROUNDS, STEP } from './sabotClip';
import { BARREL_RUN, BOLT_RUN, HALF } from './sabotParts';

let def: ViewDef;
beforeAll(() => {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material, glass: material, sightGlass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    screen: () => material,
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  def = sabotDef(new Kit(mats));
});

function pose(o: { sinceFire?: number; reload?: number; mag?: number; mods?: ModId[]; charge?: number; empty?: boolean } = {}): Anim {
  const a = new Anim();
  a.model = def.model;
  a.parts = def.model.parts;
  a.mods = new Set(o.mods ?? []);
  a.magSize = a.mods.has('sabotMag') ? 9 : 5;
  a.mag = o.mag ?? a.magSize;
  a.sinceFire = o.sinceFire ?? 99;
  a.reload = o.reload ?? -1;
  a.reloadFromEmpty = o.empty ?? false;
  a.charge = o.charge ?? 0;
  def.model.resetParts();
  a.right.begin(def.right);
  a.left.begin(def.left);
  def.animate(a);
  dressModel(def.model.root, def, a.mods);
  def.model.root.updateMatrixWorld(true);
  return a;
}
/** Darts to be seen: visible, and so is everything they hang on. */
function darts(): number {
  let n = 0;
  for (const [name, part] of Object.entries(def.model.parts)) {
    if (!/^(std|big)\d$/.test(name)) continue;
    let on = true;
    for (let p: THREE.Object3D | null = part; p; p = p.parent) on &&= p.visible;
    if (on) n++;
  }
  return n;
}
const at = (name: string): THREE.Vector3 => def.model.parts[name]!.getWorldPosition(new THREE.Vector3());

describe('the clip', () => {
  it('holds as many darts as the gun, and shows as many as are left', () => {
    expect(STD_ROUNDS).toBe(WEAPONS.sabot.magSize);
    expect(BIG_ROUNDS).toBe(SABOT_MAG.size);
    for (let n = 0; n <= 5; n++) { pose({ mag: n }); expect(darts(), `${n}`).toBe(n); }
    for (let n = 0; n <= 9; n++) { pose({ mag: n, mods: ['sabotMag'] }); expect(darts(), `big ${n}`).toBe(n); }
  });

  it('climbs: whatever is left, the next dart is where the first one was', () => {
    // Where a dart is drawn: its part's place in the clip and its own number down the stack.
    const height = (i: number): number => at(`std${i}`).y - i * STEP * Math.cos(LEAN);
    pose();
    const top = height(0);
    for (let left = 5; left > 0; left--) {
      pose({ mag: left });
      expect(height(5 - left), `${left} left`).toBeCloseTo(top, 5);
    }
  });

  it('feeds from the side: the shutting bolt takes the top dart into the gun, then the rest climb', () => {
    pose({ mag: 4 });
    const x = at('std1').x;
    pose({ mag: 4, sinceFire: 0.115 });
    expect(darts()).toBe(5);
    expect(at('std0').x - x).toBeGreaterThan(0.01);
    pose({ mag: 4, sinceFire: 0.2 });
    expect(darts()).toBe(4);
  });

  it('hangs straight down on the left, the player\'s side', () => {
    expect(LEAN).toBe(0);
    pose();
    const box = new THREE.Box3().setFromObject(def.model.parts.clipStd!);
    expect(box.max.x).toBeLessThan(0);
    expect(box.min.x).toBeLessThan(-HALF - 0.04);
  });

  it('comes out empty and goes back full', () => {
    pose({ mag: 0, empty: true, reload: SABOT_EMPTY.out + 0.05 });
    expect(darts()).toBe(0);
    pose({ mag: 0, empty: true, reload: SABOT_EMPTY.home });
    expect(darts()).toBe(5);
  });
});

describe('a shot', () => {
  it('runs the whole barrel back into the shroud and home before the next dart', () => {
    expect(barrelBack(0.04)).toBeCloseTo(BARREL_RUN, 5);
    // A long run, home hard enough to pass its stop, and settled (owner, 2026-12-31: "dramatically, back and forth").
    expect(BARREL_RUN).toBeGreaterThan(0.1);
    expect(Math.min(...Array.from({ length: 40 }, (_, i) => barrelBack(0.17 + i * 0.004)))).toBeLessThan(-0.004);
    expect(boltBack(0.07)).toBeCloseTo(BOLT_RUN, 5);
    const quick = WEAPONS.sabot.interval / 1.25 * 0.6;
    // Home by then; only the rebound off its stop is left.
    expect(Math.abs(barrelBack(quick))).toBeLessThan(0.012);
    expect(boltBack(quick)).toBe(0);
    pose();
    const rest = at('barrel').z, brake = at('brakeStd').z;
    pose({ sinceFire: 0.04, mag: 4 });
    expect(at('barrel').z - rest).toBeCloseTo(BARREL_RUN, 4);
    expect(at('brakeStd').z - brake).toBeCloseTo(BARREL_RUN, 4);
  });

  it('catches the bolt open on the last dart, and the reload lets it go', () => {
    pose();
    const rest = at('bolt').z;
    pose({ mag: 0, sinceFire: 5 });
    expect(at('bolt').z - rest).toBeCloseTo(BOLT_RUN, 4);
    pose({ mag: 0, empty: true, reload: 0.99 });
    expect(at('bolt').z - rest).toBeCloseTo(0, 3);
    pose({ mag: 3, reload: 0.5 });
    expect(at('bolt').z - rest).toBeCloseTo(0, 4);
  });

  it('sounds its reload in the model\'s order', () => {
    const cues = WEAPONS.sabot.reloadFoley.map(c => c[1]);
    expect(cues).toEqual(['sabot_gate_open', 'sabot_clip_out', 'sabot_clip_in', 'sabot_gate_close', 'sabot_bolt_back', 'sabot_bolt_forward']);
    // Each starts before the contact it leads up to, by its own lead (at most 0.15 s).
    const marks = [SABOT_EMPTY.open, SABOT_EMPTY.out, SABOT_EMPTY.home, SABOT_EMPTY.shut, SABOT_EMPTY.pull, SABOT_EMPTY.slam];
    WEAPONS.sabot.reloadFoley.forEach(([when], i) => {
      const lead = (marks[i]! - when) * WEAPONS.sabot.reloadTime;
      expect(lead).toBeGreaterThanOrEqual(0);
      expect(lead).toBeLessThan(0.15);
    });
    const part = WEAPONS.sabot.tacticalReload!, seconds = WEAPONS.sabot.reloadTime * part.scale;
    [SABOT_PARTIAL.open, SABOT_PARTIAL.out, SABOT_PARTIAL.home, SABOT_PARTIAL.shut].forEach((mark, i) => {
      const lead = (mark - part.foley[i]![0]) * seconds;
      expect(lead).toBeGreaterThanOrEqual(0);
      expect(lead).toBeLessThan(0.15);
    });
  });
});

describe('the mods', () => {
  it('every one of the Sabot\'s shows on the gun', () => {
    for (const m of MOD_ORDER) if (MODS[m].weapon === 'sabot') {
      const look = def.mods![m]!;
      expect(look, m).toBeDefined();
      pose({ mods: [m] });
      expect(def.model.parts[look.part]!.visible, m).toBe(true);
      for (const gone of [look.hides ?? []].flat()) expect(def.model.parts[gone]!.visible, `${m} hides ${gone}`).toBe(false);
      pose();
      expect(def.model.parts[look.part]!.visible, `${m} off`).toBe(false);
    }
  });

  it('moves the muzzle to the end of what is on it', () => {
    pose();
    const z = (s: string): number => def.model.sockets[s]!.getWorldPosition(new THREE.Vector3()).z;
    expect(z('muzzleCan')).toBeLessThan(z('muzzleBrake'));
    expect(z('muzzleBrake')).toBeLessThan(z('muzzle'));
  });

  it('is skinny, and swings its legs down only when braced', () => {
    pose();
    const upper = HALF * 2;
    expect(upper).toBeLessThan(0.045);
    pose({ mods: ['sabotBipod'] });
    const up = new THREE.Box3().setFromObject(def.model.parts.legL!).min.y;
    pose({ mods: ['sabotBipod'], charge: 1 });
    expect(new THREE.Box3().setFromObject(def.model.parts.legL!).min.y).toBeLessThan(up - 0.12);
  });
});
