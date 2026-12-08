/**
 * OWNER: the MODELS builder. This is the PLACEHOLDER look: replace it.
 *
 * The one hook: `dressElite(enemy, id, ctx)`. `EnemyManager.spawn` calls it for every Elite, on every screen (single player,
 * co-op host and guest, the Test Range), before plates are fitted and before the Outpost enlists him. It may swap
 * `enemy.char` for another body, hang gear on it and set `char.muzzle`, and returns the parts that move (body.ts `EliteRig`).
 * `preloadEliteModels` is asked for whatever it needs ahead of time.
 *
 * The placeholder: a normal man's mesh painted black with red where it glowed (archetypes.ts `ph_elite_*`), red eyes, a long
 * six-barrelled minigun that spins, a wide angular shield with folding wings built to `ELITE_SHIELD`, and a belt-fed gun.
 * Flat-shaded blocks: not the quality bar of the real thing.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import type { CharacterInstance, Ctx } from '../../../core/contracts';
import { ModelBuilder } from '../../../progression/modelkit';
import type { Enemy } from '../../Enemy';
import type { EliteRig } from './body';
import { ELITE_IDS, ELITE_SHIELD, type EliteId } from './plan';

const ARCHETYPE: Readonly<Record<EliteId, string>> = {
  elite_trooper: 'ph_elite_trooper', elite_gunner: 'ph_elite_gunner', elite_smg: 'ph_elite_smg', elite_lmg: 'ph_elite_lmg',
  elite_brute: 'ph_elite_brute', elite_rocketeer: 'ph_elite_rocketeer', elite_sniper: 'ph_elite_sniper', elite_riot: 'ph_elite_riot',
  elite_warden: 'ph_elite_warden', elite_flamer: 'ph_elite_flamer', elite_advisor: 'ph_elite_advisor',
};

export function preloadEliteModels(ctx?: Ctx | null): Promise<void> {
  const load = ctx?.characters?.load;
  if (!load) return Promise.resolve();
  return load.call(ctx.characters, ELITE_IDS.map(id => ARCHETYPE[id])).catch(err => console.warn('[elite] models did not load', err));
}

const BLACK = 0x0e1014;
const PLATE = 0x15181e;
const EDGE = 0x262b33;
const RED = 0xff1c0e;

let solidMaterial: THREE.Material | null = null;
let solidOwner: object | null = null;
const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

function metal(ctx: Ctx): THREE.Material {
  const owner = ctx.render?.materials ?? null;
  if (!solidMaterial || solidOwner !== owner) {
    // Matte: a polished wide shield threw the gun light straight back as a white wall.
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.18, roughness: 0.72 });
    solidMaterial = owner?.patch(m) ?? m;
    solidOwner = owner;
  }
  return solidMaterial;
}

/** A mesh of what was built: lit metal, with any glow as a child. A Mesh at the top, so a dropped gun can be thrown. */
function made(b: ModelBuilder, ctx: Ctx, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(b.solidGeometry() ?? new THREE.BufferGeometry(), metal(ctx));
  mesh.name = name;
  mesh.castShadow = true;
  const glow = b.glowGeometry();
  if (glow) mesh.add(new THREE.Mesh(glow, glowMaterial));
  return mesh;
}

const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);

/** Twin red slits, or the Advisor's cluster of lenses. */
function eyes(ctx: Ctx, cluster: boolean): THREE.Mesh {
  const b = new ModelBuilder();
  b.box(0.15, 0.05, 0.03, BLACK, { at: [0, 0.1, 0.118] });
  if (cluster) {
    for (const [x, y] of [[-0.045, 0.108], [0.045, 0.108], [0, 0.128], [0, 0.088]] as const) b.glow(box(0.022, 0.022, 0.012), RED, 3.2, { at: [x, y, 0.138] });
  } else {
    for (const side of [-1, 1]) b.glow(box(0.046, 0.013, 0.01), RED, 3.4, { at: [side * 0.038, 0.103, 0.137], rot: [0, 0, side * 0.16] });
  }
  return made(b, ctx, 'elite_eyes');
}

/** Angular shoulder slabs with a red edge, and a hose from the jaw to the back: on every Elite. */
function pauldron(ctx: Ctx, side: 1 | -1, big: number): THREE.Mesh {
  const b = new ModelBuilder();
  b.box(0.17 * big, 0.05 * big, 0.2 * big, PLATE, { at: [side * 0.05, 0.055, 0], rot: [0, 0, -side * 0.5] });
  b.box(0.12 * big, 0.04 * big, 0.17 * big, EDGE, { at: [side * 0.085, 0.01, 0], rot: [0, 0, -side * 0.85] });
  b.glow(box(0.012, 0.012, 0.16 * big), RED, 2.4, { at: [side * (0.05 + 0.08 * big), 0.052, 0] });
  return made(b, ctx, 'elite_pauldron');
}

/** The long rotary gun in hand space: grip at the origin, barrels along +Z. The cluster is its own part so it can turn. */
function minigun(ctx: Ctx): { gun: THREE.Mesh; spinner: THREE.Object3D; muzzle: THREE.Object3D } {
  const body = new ModelBuilder();
  body.box(0.13, 0.15, 0.36, PLATE, { at: [0, 0.045, 0.08] });
  body.box(0.035, 0.11, 0.045, BLACK, { at: [0, -0.04, -0.01] });
  body.box(0.17, 0.17, 0.12, BLACK, { at: [0, 0.045, -0.14] });
  body.box(0.03, 0.03, 0.3, EDGE, { at: [0, 0.17, 0.1] });
  for (const z of [-0.03, 0.22]) body.box(0.02, 0.07, 0.02, EDGE, { at: [0, 0.135, z] });
  // The drive motor, red hot.
  body.cyl(0.09, 0.09, 0.07, 10, EDGE, { at: [0, 0.045, 0.3], rot: [Math.PI / 2, 0, 0] });
  body.glow(new THREE.TorusGeometry(0.092, 0.008, 6, 18), RED, 3, { at: [0, 0.045, 0.3] });
  const gun = made(body, ctx, 'elite_minigun');
  const barrels = new ModelBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 0.052, y = Math.sin(a) * 0.052;
    barrels.cyl(0.017, 0.017, 1.1, 8, BLACK, { at: [x, y, 0.55], rot: [Math.PI / 2, 0, 0] });
    barrels.cyl(0.021, 0.021, 0.05, 8, EDGE, { at: [x, y, 1.09], rot: [Math.PI / 2, 0, 0] });
  }
  for (const z of [0.32, 0.72, 1.0]) barrels.cyl(0.08, 0.08, 0.032, 12, PLATE, { at: [0, 0, z], rot: [Math.PI / 2, 0, 0] });
  barrels.cyl(0.02, 0.02, 1.08, 8, EDGE, { at: [0, 0, 0.54], rot: [Math.PI / 2, 0, 0] });
  // One lit mark on one barrel, so the turning reads.
  barrels.glow(box(0.014, 0.014, 0.16), RED, 2.6, { at: [0, 0.074, 0.86] });
  const spinner = made(barrels, ctx, 'elite_barrels');
  spinner.position.set(0, 0.045, 0.3);
  gun.add(spinner);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.045, 1.43);
  gun.add(muzzle);
  return { gun, spinner, muzzle };
}

/** The drum on his back with the chute round to the gun. */
function drum(ctx: Ctx): THREE.Mesh {
  const b = new ModelBuilder();
  b.cyl(0.19, 0.19, 0.2, 12, PLATE, { at: [0, 0.04, -0.34], rot: [0, 0, Math.PI / 2] });
  b.box(0.3, 0.38, 0.09, BLACK, { at: [0, 0.07, -0.22] });
  b.glow(box(0.21, 0.016, 0.016), RED, 2.4, { at: [0, 0.23, -0.34] });
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.12, -0.08, -0.34), new THREE.Vector3(-0.34, -0.22, -0.18), new THREE.Vector3(-0.34, -0.24, 0.08), new THREE.Vector3(-0.24, -0.16, 0.24)]);
  b.solid(new THREE.TubeGeometry(curve, 16, 0.036, 6, false), EDGE);
  return made(b, ctx, 'elite_drum');
}

/** The belt-fed gun in hand space: a long receiver, a heavy barrel and a lit box under it. */
function beltGun(ctx: Ctx): { gun: THREE.Mesh; muzzle: THREE.Object3D } {
  const b = new ModelBuilder();
  b.box(0.065, 0.1, 0.42, PLATE, { at: [0, 0.055, 0.08] });
  b.box(0.032, 0.11, 0.044, BLACK, { at: [0, -0.03, -0.01] });
  b.box(0.05, 0.085, 0.2, BLACK, { at: [0, 0.035, -0.24] });
  b.cyl(0.02, 0.022, 0.5, 8, BLACK, { at: [0, 0.065, 0.54], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.036, 0.036, 0.22, 8, EDGE, { at: [0, 0.065, 0.4], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.03, 0.03, 0.06, 8, EDGE, { at: [0, 0.065, 0.8], rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.014, 0.014, 0.1, 6, BLACK, { at: [0, -0.01, 0.28] });
  b.box(0.12, 0.15, 0.14, BLACK, { at: [0.06, -0.075, 0.11] });
  b.glow(box(0.006, 0.02, 0.11), RED, 2.8, { at: [0.122, -0.05, 0.11] });
  const gun = made(b, ctx, 'elite_beltgun');
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.065, 0.85);
  gun.add(muzzle);
  return { gun, muzzle };
}

/**
 * Where the shield hand holds, in his frame at the riot body's size: metres above his feet, to his left and ahead. The hit
 * surface is measured from his feet (ELITE_SHIELD); this puts the model over it.
 */
const GRIP = { y: 1.26, left: 0.145, ahead: 0.5 };

/** The wide shield in grip space (face +Z, up +Y): a middle slab and two hinged wings. */
function shield(ctx: Ctx): { shield: THREE.Mesh; wings: [THREE.Object3D, THREE.Object3D] } {
  const { centre, width, bottom, top, forward, cant, port } = ELITE_SHIELD;
  // The held shield tips back a little, which lifts its top edge: built that much shorter.
  const low = bottom - GRIP.y, high = top - GRIP.y - 0.1, mid = (low + high) / 2, tall = high - low;
  const face = forward - GRIP.ahead;
  const across = -GRIP.left;
  const b = new ModelBuilder();
  // The middle, with the firing port cut out of his gun side (-X in the character's frame is his right).
  const portL = -port.from, portR = -port.to, portLow = port.low - GRIP.y, portHigh = port.high - GRIP.y;
  const slab = (x0: number, x1: number, y0: number, y1: number): void => {
    if (x1 - x0 <= 0.001 || y1 - y0 <= 0.001) return;
    b.box(x1 - x0, y1 - y0, 0.05, PLATE, { at: [across + (x0 + x1) / 2, (y0 + y1) / 2, face] });
  };
  slab(-centre / 2, portR, low, high);
  slab(portL, centre / 2, low, high);
  slab(portR, portL, low, portLow);
  slab(portR, portL, portHigh, high);
  // Raised ridges, a sight slit and the red lines.
  b.box(0.06, tall, 0.04, EDGE, { at: [across, mid, face + 0.04] });
  b.box(centre, 0.05, 0.04, EDGE, { at: [across, high - 0.03, face + 0.035] });
  b.box(centre, 0.07, 0.06, BLACK, { at: [across, low + 0.035, face + 0.02] });
  b.box(0.5, 0.075, 0.03, BLACK, { at: [across, high - 0.2, face + 0.036] });
  b.glow(box(0.42, 0.016, 0.008), RED, 3.2, { at: [across, high - 0.2, face + 0.056] });
  for (const side of [-1, 1]) b.glow(box(0.012, tall * 0.55, 0.006), RED, 2.4, { at: [across + side * 0.46, mid - 0.1, face + 0.029], rot: [0, 0, side * 0.12] });
  // The grip behind it.
  b.box(0.03, 0.2, 0.03, BLACK, { at: [0, 0, 0.02] });
  for (const y of [0.07, -0.07]) b.box(0.03, 0.03, Math.max(0.03, face), BLACK, { at: [0, y, face / 2] });
  const root = made(b, ctx, 'elite_shield');
  const length = (width - centre) / 2 / Math.cos(cant);
  const wing = (side: 1 | -1): THREE.Object3D => {
    const w = new ModelBuilder();
    w.box(length, tall * 0.94, 0.045, PLATE, { at: [side * length / 2, 0, 0] });
    w.box(0.04, tall * 0.94, 0.06, EDGE, { at: [side * (length - 0.02), 0, 0] });
    w.glow(box(0.01, tall * 0.5, 0.008), RED, 2.2, { at: [side * (length - 0.09), 0.05, 0.027] });
    const mesh = made(w, ctx, 'elite_wing');
    mesh.position.set(across + side * centre / 2, mid, face);
    mesh.rotation.y = side * cant;
    root.add(mesh);
    return mesh;
  };
  return { shield: root, wings: [wing(1), wing(-1)] };
}

interface Held {
  props?: readonly { bone: number; object: THREE.Object3D }[];
}

/** The body's own props the gear stands in for, by body: the pool shows them again on reuse, so each dressing hides them. */
const replaced = new WeakMap<CharacterInstance, THREE.Object3D[]>();

/** Puts `gear` where the body's own prop on `bone` hangs, and hides that one. */
function replace(char: CharacterInstance, bone: number, gear: THREE.Object3D): void {
  const own = ((char as unknown as Held).props ?? []).filter(p => p.bone === bone).map(p => p.object);
  const first = own[0];
  if (first) {
    gear.position.copy(first.position);
    gear.quaternion.copy(first.quaternion);
    gear.scale.copy(first.scale);
  } else gear.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  replaced.set(char, [...(replaced.get(char) ?? []), ...own]);
  char.attachProp(bone, gear);
}

const rigs = new WeakMap<CharacterInstance, EliteRig>();

/** Hangs the placeholder's gear on a body of its own pool, once for the body's life. */
function fit(char: CharacterInstance, id: EliteId, ctx: Ctx): EliteRig {
  let rig = rigs.get(char);
  if (rig) return rig;
  rig = { spinner: null, wings: null };
  const muzzled = char as CharacterInstance & { muzzle?: THREE.Object3D | null };
  const big = id === 'elite_brute' ? 1.45 : id === 'elite_gunner' || id === 'elite_riot' ? 1.2 : id === 'elite_advisor' || id === 'elite_smg' ? 0.8 : 1;
  char.attachProp(B.head, eyes(ctx, id === 'elite_advisor'));
  char.attachProp(B.upperArmL, pauldron(ctx, 1, big));
  char.attachProp(B.upperArmR, pauldron(ctx, -1, big));
  if (id === 'elite_brute') {
    const { gun, spinner, muzzle } = minigun(ctx);
    replace(char, B.handR, gun);
    muzzled.muzzle = muzzle;
    char.attachProp(B.chest, drum(ctx));
    rig = { spinner, wings: null };
  } else if (id === 'elite_lmg') {
    const { gun, muzzle } = beltGun(ctx);
    replace(char, B.handR, gun);
    muzzled.muzzle = muzzle;
  } else if (id === 'elite_riot') {
    const made = shield(ctx);
    replace(char, B.handL, made.shield);
    rig = { spinner: null, wings: made.wings };
  } else if (id === 'elite_warden') {
    const b = new ModelBuilder();
    for (const z of [0.2, -0.21]) {
      b.glow(box(0.035, 0.12, 0.008), RED, 2.6, { at: [0, 0.09, z] });
      b.glow(box(0.12, 0.035, 0.008), RED, 2.6, { at: [0, 0.09, z] });
    }
    for (const side of [-1, 1]) b.cyl(0.035, 0.035, 0.24, 8, EDGE, { at: [side * 0.09, 0.14, -0.22] });
    char.attachProp(B.chest, made(b, ctx, 'elite_medkit'));
  } else {
    // Everyone else: a pack on the back with a lit vent, so no two read as a plain man from behind.
    const b = new ModelBuilder();
    b.box(0.24, 0.28, 0.1, BLACK, { at: [0, 0.08, -0.2] });
    b.glow(box(0.15, 0.014, 0.008), RED, 2.2, { at: [0, 0.16, -0.253] });
    if (id !== 'elite_rocketeer' && id !== 'elite_flamer') char.attachProp(B.chest, made(b, ctx, 'elite_pack'));
  }
  rigs.set(char, rig);
  return rig;
}

export function dressElite(e: Enemy, id: EliteId, ctx: Ctx): EliteRig {
  const lib = ctx.characters;
  const scene = ctx.render?.scene;
  const want = ARCHETYPE[id];
  // Not loaded yet (or a test's stand-in library): he wears the normal man's body, and nothing is hung on a shared pool.
  if (!lib?.has?.(want) || !scene) return { spinner: null, wings: null };
  const was = e.char;
  const next = lib.spawn(want);
  next.root.position.copy(was.root.position);
  next.root.quaternion.copy(was.root.quaternion);
  scene.add(next.root);
  ctx.gore?.releaseChar?.(was);
  was.release();
  e.char = next;
  const rig = fit(next, id, ctx);
  for (const own of replaced.get(next) ?? []) own.visible = false;
  return rig;
}
