import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARMOUR_MARKS_BODY, ARMOUR_MARKS_PIECE, clearDecalAnchor, Decals, RING_CAPACITY, DECAL_RINGS } from '../render/Decals';
import { ArmourMark, CELL } from '../render/decalSheet';
import { DECAL_GLSL } from '../render/materials/decalAtlas.glsl';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { armourMarkOf, type ArmourMarkChoice } from './surface';
import type { DamageInfo } from '../core/contracts';

const patcher = { apply: (m: THREE.MeshStandardMaterial) => m } as unknown as MaterialPatcher;
const atlas = { albedo: null, surface: null } as unknown as BakedSet;
const out = new THREE.Vector3(0, 0, 1);

type Round = Pick<DamageInfo, 'type' | 'source' | 'amount' | 'load' | 'force' | 'blastKind'>;
const pick = (d: Partial<Round>): ArmourMarkChoice => armourMarkOf({ type: 'bullet', source: 'gimlet', amount: 40, force: 10, ...d }, { mark: ArmourMark.dent, size: 0 });

describe('the mark a round leaves on armour', () => {
  it('goes by the round: lead for pistols, SMGs and pellets, a dent for rifles, a crater for the big rounds, a scorch for splinters', () => {
    expect(pick({ source: 'rivet', amount: 30 }).mark).toBe(ArmourMark.lead);
    expect(pick({ source: 'smg', amount: 22 }).mark).toBe(ArmourMark.lead);
    expect(pick({ source: 'autoraffica', amount: 24 }).mark).toBe(ArmourMark.lead);
    expect(pick({ type: 'pellet', source: 'shotgun', amount: 26 }).mark).toBe(ArmourMark.lead);
    expect(pick({ source: 'gimlet', amount: 40 }).mark).toBe(ArmourMark.dent);
    expect(pick({ source: 'harrow', amount: 60 }).mark).toBe(ArmourMark.dent);
    expect(pick({ source: 'gimlet', amount: 40, load: 'ap' }).mark).toBe(ArmourMark.punch);
    for (const source of ['ultramag', 'judge', 'sabot']) expect(pick({ source, amount: 120 }).mark, source).toBe(ArmourMark.crater);
    expect(pick({ type: 'explosive', source: 'rocket', amount: 100 }).mark).toBe(ArmourMark.scorch);
    // Something with no row of its own goes by its damage.
    expect(pick({ source: 'turret', amount: 18 }).mark).toBe(ArmourMark.lead);
    expect(pick({ source: 'turret', amount: 250 }).mark).toBe(ArmourMark.crater);
  });

  it('sizes by the round: a pellet smallest, the heavier rifle round bigger, the Hyper Mag and the Sabot the biggest craters', () => {
    const pellet = pick({ type: 'pellet', source: 'shotgun', amount: 26 }).size;
    const pistol = pick({ source: 'rivet', amount: 30 }).size;
    const carbine = pick({ source: 'gimlet', amount: 40 }).size;
    const rifle = pick({ source: 'harrow', amount: 60 }).size;
    const ultra = pick({ source: 'ultramag', amount: 150, force: 120 }).size;
    const hyper = pick({ source: 'ultramag', amount: 150, force: 560 }).size;
    const sabot = pick({ source: 'sabot', amount: 600 }).size;
    expect(pellet).toBeLessThan(pistol);
    expect(carbine).toBeLessThan(rifle);
    expect(rifle).toBeLessThan(ultra);
    expect(ultra).toBeLessThan(hyper);
    expect(hyper).toBeLessThanOrEqual(sabot);
    // A few centimetres across at most: a mark, not a stain.
    expect(sabot).toBeLessThanOrEqual(0.16);
  });

  it('has a cell of its own for every mark, drawn by the sheet', () => {
    const marks = Object.values(ArmourMark);
    expect(CELL.armour + Math.max(...marks)).toBeLessThan(CELL.detail);
    expect(DECAL_GLSL).toContain(`else if (cell < ${CELL.armour + marks.length}) armourMark(p, seed, cell - ${CELL.armour}, s);`);
  });
});

/** Where a slot of the armour ring holds a mark, or null for an empty slot. */
function marks(d: Decals): THREE.Vector3[] {
  let base = 0;
  for (const r of DECAL_RINGS) {
    if (r === 'armour') break;
    base += RING_CAPACITY[r];
  }
  const m = d.mesh.instanceMatrix.array as Float32Array;
  const found: THREE.Vector3[] = [];
  for (let i = base; i < base + RING_CAPACITY.armour; i++) if (m[i * 16 + 15] !== 0) found.push(new THREE.Vector3(m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14]));
  return found;
}

const frame = (d: Decals) => d.update(0, null as unknown as THREE.Texture, new THREE.PerspectiveCamera());

describe('armour marks in the decal buffer', () => {
  it('ride the piece, hide with it and leave when it goes to another body', () => {
    const d = new Decals(patcher, atlas);
    const scene = new THREE.Scene();
    const body = new THREE.Object3D();
    const plate = new THREE.Object3D();
    scene.add(body);
    body.add(plate);
    plate.position.set(1, 0, 0);
    scene.updateMatrixWorld();
    d.addArmourMark(plate, body, new THREE.Vector3(0.1, 0.2, 0), out, 0.07, ArmourMark.dent);
    expect(marks(d)[0]!.x).toBeCloseTo(1.1);

    // He falls over: the plate turns and moves, and the mark with it.
    body.rotation.z = Math.PI / 2;
    body.position.set(4, 0, 0);
    scene.updateMatrixWorld();
    frame(d);
    const at = marks(d)[0]!;
    const want = plate.localToWorld(new THREE.Vector3(0.1, 0.2, 0));
    expect(at.distanceTo(want)).toBeLessThan(0.01);

    // Shot off and gone from view: no mark floating where it was.
    plate.visible = false;
    frame(d);
    expect(marks(d)).toHaveLength(0);
    plate.visible = true;
    scene.updateMatrixWorld();
    frame(d);
    expect(marks(d)).toHaveLength(1);

    // The pooled plate fitted to another man starts clean.
    clearDecalAnchor(plate);
    frame(d);
    expect(marks(d)).toHaveLength(0);
  });

  it('keeps at most ARMOUR_MARKS_PIECE on a piece and ARMOUR_MARKS_BODY on a body, giving up the oldest', () => {
    const d = new Decals(patcher, atlas);
    const scene = new THREE.Scene();
    const body = new THREE.Object3D();
    scene.add(body);
    const pieces = Array.from({ length: 6 }, () => body.add(new THREE.Object3D()) && body.children[body.children.length - 1]!);
    scene.updateMatrixWorld();
    for (let i = 0; i < ARMOUR_MARKS_PIECE + 5; i++) d.addArmourMark(pieces[0]!, body, new THREE.Vector3(i, 0, 0), out, 0.07, ArmourMark.lead);
    let xs = marks(d).map(v => v.x).sort((a, b) => a - b);
    expect(xs).toHaveLength(ARMOUR_MARKS_PIECE);
    // The five oldest went.
    expect(xs[0]).toBeCloseTo(5);
    for (let p = 1; p < pieces.length; p++) {
      for (let i = 0; i < ARMOUR_MARKS_PIECE; i++) d.addArmourMark(pieces[p]!, body, new THREE.Vector3(100 * p + i, 0, 0), out, 0.07, ArmourMark.dent);
    }
    xs = marks(d).map(v => v.x);
    expect(xs).toHaveLength(ARMOUR_MARKS_BODY);
    // Another body is counted on its own.
    const other = new THREE.Object3D();
    scene.add(other);
    scene.updateMatrixWorld();
    d.addArmourMark(other, other, new THREE.Vector3(9999, 0, 0), out, 0.07, ArmourMark.crater);
    expect(marks(d)).toHaveLength(ARMOUR_MARKS_BODY + 1);
  });

  it('never wipes a man\'s armour for bullet holes in the walls', () => {
    const d = new Decals(patcher, atlas);
    const scene = new THREE.Scene();
    const plate = new THREE.Object3D();
    scene.add(plate);
    scene.updateMatrixWorld();
    d.addArmourMark(plate, plate, new THREE.Vector3(), out, 0.07, ArmourMark.dent);
    for (let i = 0; i < RING_CAPACITY.mark * 2; i++) d.add('bullet', new THREE.Vector3(i, 5, 0), out, 0.1);
    frame(d);
    expect(marks(d)).toHaveLength(1);
  });

  it('picks directional scrapes for blade slashes and dents for blunt melee, stretching scrapes along the cut', () => {
    const slash = pick({ type: 'slash', source: 'sword', amount: 42 });
    expect(slash.mark).toBe(ArmourMark.scrape);
    expect(slash.size).toBeGreaterThanOrEqual(0.11);

    const heavySlash = pick({ type: 'slash', source: 'sword', amount: 110 });
    expect(heavySlash.mark).toBe(ArmourMark.scrape);
    expect(heavySlash.size).toBeGreaterThan(slash.size);

    const club = pick({ type: 'melee', source: 'club', amount: 45 });
    expect(club.mark).toBe(ArmourMark.dent);

    const d = new Decals(patcher, atlas);
    const scene = new THREE.Scene();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.05), new THREE.MeshStandardMaterial());
    scene.add(plate);
    scene.updateMatrixWorld();
    const along = new THREE.Vector3(1, 0.5, 0).normalize();
    d.addArmourMark(plate, plate, new THREE.Vector3(0, 0, 0.025), out, 0.12, ArmourMark.scrape, along);
    expect(marks(d)).toHaveLength(1);
    // Check that the scrape matrix is elongated along +X (scaleX > scaleY).
    let base = 0;
    for (const r of DECAL_RINGS) {
      if (r === 'armour') break;
      base += RING_CAPACITY[r];
    }
    const mat = new THREE.Matrix4().fromArray(d.mesh.instanceMatrix.array as Float32Array, base * 16);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    mat.decompose(pos, quat, scale);
    expect(scale.x).toBeGreaterThan(scale.y * 2);
  });
});
