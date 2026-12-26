/**
 * The 105 mm siege howitzer. Drawn for the right arm: -X toward the pilot, -Z down the bore.
 *
 *   Fixed     the magazine house over the wrist, an open cradle that runs on ahead of the gun shield as two slotted rails, two
 *             recuperators over the barrel and a long buffer under it, two ready shells on the pilot's side
 *   Moving    the breech ring, the long tapering barrel and its muzzle brake: `STROKE` metres back into the open bay
 *   Extra     the breech block, the shell and its rammer, and the heat in the brake, all placed by how far a reload has run
 *
 * Nothing on the sliding part between the shield and the brake may be wider than the shield's bore (`SLEEVE`).
 */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { ModelBuilder } from '../../progression/modelkit';
import type { GunSpec } from '../../vehicles/guns';
import { shell } from './armor';
import { bore } from './ordnance';
import { ACROSS, ALONG_Z, AMBER, BRASS, DARK, FLAT, GUNMETAL, IRON, OBSIDIAN, PLATE, RED, STEEL, createFrameBuilder, prism } from './shared';

/** The barrel's run back after a shot, in metres. The breech ring stops just short of the magazine house. */
export const HOWITZER_STROKE = 0.8;
/** Where in a reload (0..1) each thing starts: the sounds and the empty case (arms/howitzer105.ts) keep the model's time. */
export const HOWITZER_CUES = { open: 0.24, ram: 0.6 } as const;

/** The mouth of the brake, 3.1 m ahead of the shield: slim and tapering, it has to read as a long gun from every side. */
const MOUTH = -5.4;
/** Height of the bore. */
const Y = 0.04;
const SLEEVE = 0.345;
const CASE = '#d6a23e';
const HEAD = '#a3afb7';
const AXLE = [0, 0, Math.PI / 2] as const;

type Points = readonly (readonly [number, number])[];

/** A chamfered plate with holes cut through it, centred on its depth: round, or slots `slot` longer each way. */
function plate(points: Points, depth: number, bevel: number, holes: Points, radius: number, slot = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const [x, y] of holes) {
    const hole = new THREE.Path();
    if (slot) {
      hole.absarc(x + slot, y, radius + bevel, Math.PI / 2, -Math.PI / 2, true);
      hole.absarc(x - slot, y, radius + bevel, -Math.PI / 2, Math.PI / 2, true);
      hole.closePath();
    } else hole.absarc(x, y, radius + bevel, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: radius > 0.2 ? 14 : 6,
  }).translate(0, 0, bevel - depth / 2);
}

/** A flat-sided casting round the bore: `w` and `h` are half sizes and `cut` the corner. */
const block = (w: number, h: number, cut: number): Points =>
  [[-w + cut, -h], [w - cut, -h], [w, -h + cut], [w, h - cut], [w - cut, h], [-w + cut, h], [-w, h - cut], [-w, -h + cut]];

/** One 105 mm round, its base at `z` and its nose toward -Z. */
function round(b: ModelBuilder, x: number, y: number, z: number): void {
  const at = (dz: number) => ({ at: [x, y, z - dz] as const, rot: ALONG_Z });
  b.cyl(0.158, 0.158, 0.035, 20, CASE, at(0.018));
  b.cyl(0.138, 0.146, 0.44, 20, CASE, at(0.25));
  b.cyl(0.05, 0.05, 0.01, 12, IRON, at(-0.003));
  b.cyl(0.132, 0.132, 0.05, 20, BRASS, at(0.49));
  b.cyl(0.129, 0.129, 0.05, 20, RED, at(0.54));
  b.cyl(0.092, 0.129, 0.14, 20, HEAD, at(0.635));
  b.cyl(0.038, 0.092, 0.1, 20, HEAD, at(0.755));
  b.cyl(0.018, 0.038, 0.04, 12, BRASS, at(0.825));
}

function cradle(b: ModelBuilder): void {
  // The magazine house over the wrist, in three layers of armour.
  shell(b, OBSIDIAN, [[-0.44, 0.86, 0.72, -0.03], [-0.32, 1.02, 0.92, 0], [0.56, 1.04, 0.98, 0.02], [1.12, 0.72, 0.64, 0.02]]);
  shell(b, GUNMETAL, [[-0.42, 0.8, 0.12, 0.38], [-0.28, 1.0, 0.24, 0.45], [0.58, 0.98, 0.24, 0.48], [1.02, 0.6, 0.12, 0.36]]);
  for (const s of [-1, 1]) {
    shell(b, PLATE, [[-0.48, 0.22, 0.09, 0.42], [-0.24, 0.36, 0.17, 0.55], [0.42, 0.34, 0.17, 0.57], [0.78, 0.2, 0.08, 0.48]], { at: [s * 0.27, 0, 0] });
    for (const z of [-0.14, 0.34]) b.cyl(0.036, 0.036, 0.03, 6, STEEL, { at: [s * 0.27, 0.65, z] });
  }
  b.box(0.13, 0.05, 1.02, DARK, { at: [0, 0.575, 0.12] });
  for (let i = 0; i < 6; i++) b.box(0.11, 0.05, 0.05, i ? STEEL : BRASS, { at: [0, 0.595, -0.3 + i * 0.16], rot: [-0.5, 0, 0] });
  // The port the next shell comes out of.
  bore(b, 0, Y, -0.52, 0.27, 0.185, 0.1, STEEL, 28);
  b.cyl(0.35, 0.35, 0.68, 28, STEEL, { at: [0, 0.18, 1.06], rot: AXLE });
  b.cyl(0.22, 0.22, 0.76, 6, IRON, { at: [0, 0.18, 1.06], rot: AXLE });

  // The open cradle: two walls cut out for weight, a floor, and the tray the shell slides on.
  const wall: Points = [[0.3, -0.52], [1.74, -0.52], [2.02, -0.42], [2.02, -0.2], [0.3, -0.2]];
  const cuts: Points = [[0.76, -0.36], [1.04, -0.36], [1.32, -0.36], [1.6, -0.36]];
  for (const s of [-1, 1]) {
    b.solid(plate(wall, 0.1, 0.018, cuts, 0.078), GUNMETAL, { at: [s * 0.44, 0, 0], rot: ACROSS });
    b.box(0.13, 0.035, 1.42, STEEL, { at: [s * 0.44, -0.185, -1.14] });
    b.cyl(0.026, 0.026, 1.02, 10, STEEL, { at: [s * 0.1, Y - 0.17, -1.02], rot: ALONG_Z });
  }
  shell(b, IRON, [[-1.95, 0.8, 0.06, -0.46], [-0.4, 0.8, 0.06, -0.46]]);
  for (let i = 0; i < 5; i++) b.box(0.26, 0.05, 0.045, GUNMETAL, { at: [0, -0.19, -0.66 - i * 0.18] });

  // The buffer under the cradle, as long as the rails.
  const buffer = (r0: number, r1: number, len: number, z: number, color: string) => b.cyl(r0, r1, len, 24, color, { at: [0, -0.56, z], rot: ALONG_Z });
  buffer(0.16, 0.16, 2.9, -1.78, PLATE);
  for (const z of [-0.5, -1.94]) buffer(0.186, 0.186, 0.09, z, BRASS);
  for (const z of [-2.56, -2.8]) buffer(0.166, 0.166, 0.13, z, HEAD);
  buffer(0.1, 0.16, 0.14, -3.29, IRON);
  buffer(0.16, 0.11, 0.12, -0.27, IRON);

  // The cradle runs on ahead of the shield as two slotted rails, tied together by a yoke round the barrel.
  const rail: Points = [[2.1, -0.46], [3.0, -0.4], [3.16, -0.26], [3.16, -0.02], [2.1, 0.06]];
  for (const s of [-1, 1]) {
    b.solid(plate(rail, 0.08, 0.016, [[2.46, -0.06], [2.86, -0.09], [2.46, -0.28], [2.86, -0.27]], 0.035, 0.09), PLATE, { at: [s * 0.4, 0, 0], rot: ACROSS });
    b.cyl(0.05, 0.05, 0.86, 12, STEEL, { at: [s * 0.4, -0.45, -2.66], rot: ALONG_Z });
  }
  const yoke: Points = [[-0.2, -0.74], [0.2, -0.74], [0.45, -0.42], [0.45, -0.05], [0.19, 0.37], [-0.19, 0.37], [-0.45, -0.05], [-0.45, -0.42]];
  b.solid(plate(yoke, 0.15, 0.024, [[0, Y]], 0.272), GUNMETAL, { at: [0, 0, -3.16] });
  b.solid(new THREE.TorusGeometry(0.288, 0.024, 8, 32), BRASS, { at: [0, Y, -3.24] });
  for (const s of [-1, 1]) {
    for (const [x, y] of [[0.375, -0.04], [0.375, -0.37]] as const) b.cyl(0.034, 0.034, 0.04, 6, STEEL, { at: [s * x, y, -3.245], rot: ALONG_Z });
  }

  // The gun shield: the casting the barrel slides through, and two swept cheeks bolted on clear of it.
  const face: Points = [[-0.6, -0.3], [-0.42, -0.52], [0.42, -0.52], [0.6, -0.3], [0.6, 0.24], [0.46, 0.44], [-0.46, 0.44], [-0.6, 0.24]];
  b.solid(plate(face, 0.24, 0.03, [[0, Y]], SLEEVE + 0.012), OBSIDIAN, { at: [0, 0, -2.0] });
  b.solid(plate(block(0.44, 0.42, 0.16).map(([x, y]) => [x, y + Y] as const), 0.16, 0.025, [[0, Y]], SLEEVE + 0.004), GUNMETAL, { at: [0, 0, -2.2] });
  const collar = new THREE.TorusGeometry(SLEEVE + 0.028, 0.03, 8, 32);
  b.solid(collar, BRASS, { at: [0, Y, -2.29] });
  // Swept forward to a beak at the bottom, with a step cut out of the top edge for the pilot's line of sight.
  const cheek: Points = [[-0.52, -0.2], [-0.2, -0.46], [0.26, -0.54], [0.46, -0.3], [0.38, 0.12], [0.2, 0.22], [0.1, 0.46], [-0.3, 0.52], [-0.58, 0.24]];
  const inlay: Points = [[-0.36, -0.14], [-0.14, -0.31], [0.18, -0.36], [0.29, -0.22], [0.22, 0.02], [0.04, 0.12], [-0.02, 0.3], [-0.24, 0.34], [-0.4, 0.16]];
  for (const s of [-1, 1]) {
    const lean = 0.3, yaw = Math.PI / 2 + s * lean;
    /** A place on the cheek: `u` ahead along it, `out` from its face. */
    const on = (u: number, y: number, out: number) => ({
      at: [s * (0.72 - u * Math.sin(lean) + out * Math.cos(lean)), y, -1.86 - u * Math.cos(lean) - out * Math.sin(lean)] as const,
      rot: [0, yaw, 0] as const,
    });
    b.solid(prism(cheek, 0.08, 0.02), PLATE, on(0, 0.02, 0));
    b.solid(prism(inlay, 0.05, 0.014), OBSIDIAN, on(0, 0.02, 0.05));
    for (const u of [-0.17, -0.02, 0.13]) {
      b.solid(prism([[-0.055, -0.13], [0.02, -0.13], [0.075, 0.0], [0.0, 0.0]], 0.02, 0.004), BRASS, on(u, 0.0, 0.082));
    }
    for (const [u, y] of [[-0.46, 0.24], [-0.4, -0.18], [0.34, -0.34], [0.12, 0.32]] as const) {
      const { at } = on(u, y, 0.045);
      b.cyl(0.034, 0.034, 0.04, 6, STEEL, { at, rot: [0, yaw - Math.PI / 2, Math.PI / 2] });
    }
    // Struts from the shield back to the house.
    b.cyl(0.042, 0.042, 1.2, 10, STEEL, { at: [s * 0.55, 0.13, -1.12], rot: [Math.PI / 2 + 0.1, 0, 0] });
  }

  // Twin recuperators over the barrel. Their rods are the barrel's (below) and draw out over the bay as it runs back.
  for (const s of [-1, 1]) {
    const ram = (r0: number, r1: number, len: number, z: number, color: string, sides = 24) =>
      b.cyl(r0, r1, len, sides, color, { at: [s * 0.19, 0.56, z], rot: ALONG_Z });
    ram(0.15, 0.15, 0.78, -2.02, PLATE);
    ram(0.17, 0.17, 0.085, -1.68, BRASS);
    for (const z of [-2.2, -2.35]) ram(0.156, 0.156, 0.085, z, HEAD);
    ram(0.166, 0.166, 0.12, -2.0, IRON);
    ram(0.15, 0.09, 0.1, -2.46, STEEL);
    ram(0.055, 0.055, 0.07, -2.53, IRON, 6);
    ram(0.09, 0.09, 0.05, -1.62, IRON);
  }
  b.solid(prism([[1.86, 0.4], [2.14, 0.4], [2.1, 0.74], [1.9, 0.74]], 0.2, 0.02), GUNMETAL, { rot: ACROSS });
  b.glow(new THREE.BoxGeometry(0.1, 0.012, 0.03), AMBER, 3.4, { at: [0, 0.745, -1.95] });
  b.glow(new THREE.BoxGeometry(0.1, 0.012, 0.03), AMBER, 3.4, { at: [0, 0.745, -2.03] });

  // Two ready shells in clips on the pilot's side of the house.
  b.solid(prism([[-0.5, -0.34], [0.36, -0.34], [0.46, -0.2], [0.46, 0.22], [0.36, 0.34], [-0.5, 0.34]], 0.08, 0.018), IRON, { at: [-0.53, 0, 0], rot: ACROSS });
  for (const y of [-0.165, 0.165]) {
    round(b, -0.7, y, 0.4);
    for (const z of [0.2, -0.05]) {
      b.solid(plate(block(0.2, 0.172, 0.07), 0.05, 0.01, [[0, 0]], 0.142), GUNMETAL, { at: [-0.69, y, z] });
    }
  }
  b.glow(new THREE.BoxGeometry(0.02, 0.022, 0.6), AMBER, 3.6, { at: [-0.516, 0.4, 0.06] });
}

function barrel(b: ModelBuilder): void {
  const tube = (r0: number, r1: number, len: number, z: number, color: string) =>
    b.cyl(r0, r1, len, 36, color, { at: [0, Y, z], rot: ALONG_Z });

  // The breech ring, with the lips the block slides between and the lugs the recuperator rods pull on.
  b.solid(plate(block(0.36, 0.34, 0.13).map(([x, y]) => [x, y + Y] as const), 0.3, 0.03, [[0, Y]], 0.19), GUNMETAL, { at: [0, 0, -1.68] });
  b.solid(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 28, 1, true).scale(-1, 1, 1), DARK, { at: [0, Y, -1.68], rot: ALONG_Z });
  b.cyl(0.2, 0.2, 0.02, 28, DARK, { at: [0, Y, -1.82], rot: ALONG_Z });
  for (const y of [-0.235, 0.235]) {
    b.solid(prism([[-0.66, -0.035], [0.34, -0.035], [0.34, 0.035], [-0.62, 0.035]], 0.18, 0.012), STEEL, { at: [0, Y + y, -1.45] });
  }
  for (const s of [-1, 1]) {
    b.solid(prism([[-0.1, 0.32], [0.1, 0.32], [0.085, 0.6], [0.04, 0.66], [-0.04, 0.66], [-0.085, 0.6]], 0.11, 0.014), IRON, { at: [s * 0.19, 0, -1.54] });
    b.cyl(0.05, 0.05, 1.0, 16, HEAD, { at: [s * 0.19, 0.56, -2.0], rot: ALONG_Z });
    b.cyl(0.06, 0.06, 0.05, 6, STEEL, { at: [s * 0.19, 0.56, -1.47], rot: ALONG_Z });
  }

  // The chamber fills the shield's sleeve, steps down inside the rails, and leaves the yoke as one long taper.
  tube(0.335, 0.335, 0.62, -2.12, IRON);
  tube(0.262, 0.335, 0.2, -2.53, GUNMETAL);
  tube(0.256, 0.262, 0.7, -2.98, GUNMETAL);
  tube(0.196, 0.25, 1.52, -4.09, STEEL);
  tube(0.262, 0.262, 0.05, -3.35, BRASS);

  // The brake: a collar, then two baffles with swept ears between an upper and a lower plate, open to both sides.
  tube(0.24, 0.24, 0.08, MOUTH + 0.62, BRASS);
  tube(0.225, 0.196, 0.1, MOUTH + 0.54, IRON);
  tube(0.18, 0.18, 0.4, MOUTH + 0.32, IRON);
  const ear: Points = [[0.14, 0.18], [0.42, -0.04], [0.47, -0.04], [0.47, 0.04], [0.16, 0.28]];
  for (const s of [-1, 1]) {
    for (const u of [-0.56, -0.36]) {
      // Mirrored by hand: a negative scale would turn the faces inside out.
      const points = ear.map(([x, v]) => [x * s, v] as const);
      b.solid(prism(s > 0 ? points : points.reverse(), 0.38, 0.014), PLATE, { at: [0, Y, MOUTH - u], rot: FLAT });
    }
    const cap: Points = [[-0.2, 0.02], [0.2, 0.02], [0.28, 0.12], [0.28, 0.34], [0.2, 0.46], [-0.2, 0.46], [-0.28, 0.34], [-0.28, 0.12]];
    b.solid(plate(cap, 0.06, 0.014, [[0, 0.24]], 0.06), OBSIDIAN, { at: [0, Y + s * 0.212, MOUTH + 0.52], rot: FLAT });
    for (const x of [-0.19, 0.19]) {
      for (const z of [0.4, 0.17]) b.cyl(0.026, 0.026, 0.03, 6, STEEL, { at: [x, Y + s * 0.248, MOUTH + z] });
    }
  }
  b.solid(plate(block(0.25, 0.23, 0.1).map(([x, y]) => [x, y + Y] as const), 0.12, 0.022, [[0, Y]], 0.178), OBSIDIAN, { at: [0, 0, MOUTH + 0.1] });
  bore(b, 0, Y, MOUTH, 0.185, 0.142, 0.45, STEEL, 36);
}

/** 0 until `from`, 1 from `to` on, eased between. */
function run(t: number, from: number, to: number): number {
  const k = clamp((t - from) / (to - from));
  return k * k * (3 - 2 * k);
}

/**
 * How far back the barrel is, `t` seconds after a shot: driven home in 50 ms, held, then drawn out again by the recuperators
 * before the breech opens.
 */
export function howitzerRecoil(t: number): number {
  return HOWITZER_STROKE * (t < 0.05 ? t / 0.05 : 1 - run(t, 0.1, 0.62));
}

export const HOWITZER_ARM: GunSpec = {
  name: 'frame-howitzer',
  build: cradle,
  moving: barrel,
  /** `setActive(p)`: `p` is how far the reload has run. 0 and 1 are the gun at rest, loaded and shut. */
  extra(materials, palette) {
    const group = new THREE.Group();
    const part = (build: (b: ModelBuilder) => void): THREE.Group => {
      const b = createFrameBuilder(palette);
      build(b);
      const g = materials.group(b, materials.nearby);
      group.add(g);
      return g;
    };
    const wedge = part(b => {
      b.solid(prism(block(0.27, 0.19, 0.05).map(([x, y]) => [x, y + Y] as const), 0.17, 0.022), STEEL, { at: [0, 0, -1.43] });
      b.solid(prism(block(0.15, 0.11, 0.05).map(([x, y]) => [x, y + Y] as const), 0.05, 0.014), PLATE, { at: [0.03, 0, -1.34] });
      b.cyl(0.045, 0.045, 0.05, 6, BRASS, { at: [0.03, Y, -1.31], rot: ALONG_Z });
      // The operating handle stands on the pilot's end.
      b.cyl(0.028, 0.028, 0.2, 10, BRASS, { at: [-0.2, Y + 0.1, -1.37], rot: [0.35, 0, 0] });
      b.glow(new THREE.BoxGeometry(0.02, 0.2, 0.02), RED, 3.2, { at: [-0.22, Y, -1.345] });
    });
    const load = part(b => round(b, 0, Y, 0));
    const rammer = part(b => {
      b.cyl(0.11, 0.11, 0.06, 20, IRON, { at: [0, Y, 0.035], rot: ALONG_Z });
      b.cyl(0.05, 0.05, 1.04, 14, HEAD, { at: [0, Y, 0.58], rot: ALONG_Z });
    });

    // Thin seams inside the brake that glow after a shot and cool as the next shell comes up.
    const seams = new ModelBuilder();
    for (const z of [MOUTH + 0.4, MOUTH + 0.21]) seams.glow(new THREE.CylinderGeometry(0.19, 0.19, 0.035, 28, 1, true), 0xffffff, 1, { at: [0, Y, z], rot: ALONG_Z });
    const glow = seams.glowGeometry()!;
    group.add(new THREE.Mesh(glow, materials.glow));
    const colors = glow.getAttribute('color');
    const hot = new THREE.Color('#ff6a18').lerp(new THREE.Color(palette.secondaryGlow), 0.2);

    let last = -1;
    const setActive = (amount: number): void => {
      const p = amount >= 1 ? 0 : clamp(amount);
      if (p === last) return;
      last = p;
      wedge.position.x = -0.5 * (run(p, HOWITZER_CUES.open, 0.34) - run(p, 0.84, 0.97));
      // Out of the house onto the tray, a breath, then rammed home. The base of the round is the origin.
      const base = 0.42 - 1.02 * run(p, 0.36, 0.54) - 0.99 * run(p, HOWITZER_CUES.ram, 0.7);
      load.position.z = base;
      load.visible = p > 0.36 && p < 0.97;
      rammer.position.z = Math.max(base, base + 1.7 * run(p, 0.72, 0.84));
      rammer.visible = p > 0.36 && p < 0.84;
      const heat = p > 0 ? (1 - p) ** 2 * 5 : 0;
      for (let i = 0; i < colors.count; i++) colors.setXYZ(i, 0.05 + hot.r * heat, 0.04 + hot.g * heat, 0.04 + hot.b * heat);
      colors.needsUpdate = true;
    };
    setActive(0);
    return { group, setActive };
  },
  muzzle: [0, Y, MOUTH - 0.04],
  follow: 14,
  return: 5.5,
};
