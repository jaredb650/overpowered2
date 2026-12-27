/**
 * The spotter drone's body (spotter.ts has its mind): a quadcopter about 0.55 m across that a man carries on his webbing. Four
 * ducted rotors on swept arms, a bevelled hull with a battery behind, wire skids, and under the nose a camera on two axes that
 * turns to what it looks at. A thin searchlight comes out of it, with a pool where it lands: cold white while it hunts, red
 * once it is sure. The same rig is flown by the host's drone, a guest's copy and the wreck on the floor.
 *
 * Nose along +Z, up +Y, left +X, as every airframe here (progression/callins/airframe.ts).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type LoopHandle, type RayHit } from '../../core/contracts';
import { clamp, damp, smoothstep, TAU } from '../../core/math';
import { ModelBuilder } from '../../progression/modelkit';

/** The box a round has to meet: the four ducts and a hand's breadth, so it is fair at thirty metres. */
export const HULL_HALF = 0.31;
const HULL_TALL = 0.13;
/** Where the camera hangs, on the hull. */
const EYE = new THREE.Vector3(0, -0.052, 0.112);
const MOTOR_X = 0.172;
const MOTOR_Z = 0.152;
const DUCT = 0.098;
/** Skids under the hull's middle: what it stands on. */
export const STAND = 0.118;
/** Tangent of the searchlight's half angle: a lamp on the camera, far narrower than what the camera sees. */
const BEAM_SPREAD = Math.tan(0.085);
/** Metres of light when it falls on nothing. */
const BEAM_REACH = 30;

const HULL = '#3c444c';
const PANEL = '#2a3036';
const CARBON = '#15181b';
const STEEL = '#8d979f';
const RUBBER = '#101214';
/** The garrison's cold accent, and the lamp's two colours. */
const ACCENT = '#5fd0ff';
const COLD = new THREE.Color('#cfe6ff');
const HOT = new THREE.Color('#ff3a28');

/** How bright, how red, how fast: what the mind tells the body each frame. */
export interface DroneShow {
  /** 0 still, 1 flying. */
  spin: number;
  /** 0..1: how near it is to being sure of a player. */
  lock: number;
  /** It has one. */
  found: boolean;
  /** Nobody is flying it any more: the lights stutter. */
  lost: boolean;
  lamp: boolean;
}

interface Kit {
  shell: THREE.BufferGeometry;
  metal: THREE.BufferGeometry;
  carbon: THREE.BufferGeometry;
  strip: THREE.BufferGeometry;
  yoke: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  blades: THREE.BufferGeometry;
  blur: THREE.BufferGeometry;
  led: THREE.BufferGeometry;
  beam: THREE.BufferGeometry;
  pool: THREE.BufferGeometry;
  paint: THREE.Material;
  bare: THREE.Material;
  weave: THREE.Material;
  lens: THREE.Material;
  glow: THREE.Material;
  smear: THREE.Material;
}

const CORNERS = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const FORWARD = new THREE.Vector3(0, 0, 1);
const _half = new THREE.Vector3(HULL_HALF, HULL_TALL, HULL_HALF);
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** A flat outline given as [x, z] points, thickened along Y with bevelled edges, its middle at `y`. */
function slab(points: readonly (readonly [number, number])[], thick: number, bevel: number, y: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 });
  return g.translate(0, 0, -thick / 2).rotateX(-Math.PI / 2).translate(0, y, 0);
}

/** Left half of an outline, front to back, mirrored into the whole of it. */
const mirrored = (half: readonly (readonly [number, number])[]): [number, number][] => [
  ...half.map(([x, z]) => [x, z] as [number, number]), ...[...half].reverse().map(([x, z]) => [-x, z] as [number, number]),
];

function tube(points: readonly (readonly [number, number, number])[], r: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.3), 18, r, 7);
}

function rgba(g: THREE.BufferGeometry, at: (x: number, y: number, z: number, i: number) => readonly [number, number, number, number]): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const out = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) out.set(at(p.getX(i), p.getY(i), p.getZ(i), i), i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(out, 4));
  return g;
}

function buildKit(ctx: Ctx): Kit {
  const shell = new ModelBuilder(true);
  const metal = new ModelBuilder(true);
  const carbon = new ModelBuilder(true);
  const strip = new ModelBuilder();

  // The hull: a blunt arrowhead, a second deck on it, and a raised spine with the battery behind.
  shell.solid(slab(mirrored([[0.026, 0.142], [0.05, 0.106], [0.058, 0.03], [0.05, -0.062], [0.034, -0.108]]), 0.03, 0.008, 0), HULL);
  shell.solid(slab(mirrored([[0.016, 0.104], [0.036, 0.07], [0.04, 0.0], [0.03, -0.04]]), 0.012, 0.006, 0.03), PANEL);
  shell.solid(slab(mirrored([[0.008, 0.07], [0.013, 0.02], [0.01, -0.03]]), 0.006, 0.004, 0.046), HULL);
  carbon.solid(slab(mirrored([[0.032, -0.052], [0.036, -0.07], [0.036, -0.128], [0.03, -0.142]]), 0.03, 0.006, 0.03), RUBBER);
  // Its latch, three cooling fins, and the seam it slides out by.
  metal.cyl(0.0045, 0.0045, 0.03, 8, STEEL, { at: [0, 0.052, -0.14], rot: [0, 0, Math.PI / 2] });
  for (let i = 0; i < 3; i++) metal.solid(slab([[-0.026, 0.0015], [0.026, 0.0015], [0.026, -0.0015], [-0.026, -0.0015]], 0.006, 0.001, 0), STEEL, { at: [0, 0.052, -0.084 - i * 0.015] });
  // A belly plate for the gimbal to hang from.
  carbon.solid(slab(mirrored([[0.02, 0.128], [0.034, 0.1], [0.03, -0.06]]), 0.006, 0.003, -0.026), CARBON);

  // Swept arms, a tapered blade each, with a steel cap where they bolt on.
  for (const [sx, sz] of CORNERS) {
    const x = sx * MOTOR_X, z = sz * MOTOR_Z;
    const ax = sx * 0.036, az = sz * 0.05;
    const len = Math.hypot(x - ax, z - az), turn = Math.atan2(x - ax, z - az);
    carbon.solid(slab([[-0.017, 0], [-0.0085, len], [0.0085, len], [0.017, 0]], 0.009, 0.0035, 0), CARBON, { at: [ax, 0.006, az], rot: [0, turn, 0] });
    metal.cyl(0.0075, 0.0085, 0.01, 6, STEEL, { at: [sx * 0.05, 0.016, sz * 0.066] });
    // The motor: a waisted can with a cap, and three thin vanes out to the duct.
    metal.solid(new THREE.LatheGeometry([[0, -0.02], [0.015, -0.02], [0.018, -0.014], [0.0165, 0.0], [0.018, 0.012], [0.014, 0.018], [0, 0.018]].map(p => new THREE.Vector2(p[0]!, p[1]!)), 16), STEEL, { at: [x, 0.006, z] });
    for (let k = 0; k < 3; k++) {
      const a = turn + Math.PI / 3 + (k * TAU) / 3;
      carbon.solid(slab([[-0.0018, 0.014], [0.0018, 0.014], [0.0018, DUCT], [-0.0018, DUCT]], 0.007, 0.001, 0), CARBON, { at: [x, -0.006, z], rot: [0, a, 0] });
    }
    // The duct: a wing section turned round, thick at the lip and thin below.
    const section = [[0, 0.018], [0.005, 0.0215], [0.0098, 0.018], [0.0105, 0.009], [0.006, -0.0165], [0.0022, -0.0185], [0, -0.014], [0, 0.018]];
    shell.solid(new THREE.LatheGeometry(section.map(p => new THREE.Vector2(DUCT + p[0]!, p[1]!)), 30), PANEL, { at: [x, 0.006, z] });
    // One pale band on each front duct, so its heading reads.
    if (sz > 0) shell.solid(new THREE.TorusGeometry(DUCT + 0.0092, 0.0026, 6, 24, 1.5), STEEL, { at: [x, 0.02, z], rot: [Math.PI / 2, 0, sx > 0 ? -0.1 : Math.PI / 2 + 0.17] });
  }

  // Wire skids, a rubber sleeve on each runner.
  for (const s of [1, -1] as const) {
    metal.solid(tube([[s * 0.036, -0.018, 0.05], [s * 0.07, -0.07, 0.066], [s * 0.088, -STAND + 0.012, 0.074], [s * 0.09, -STAND + 0.005, 0.05], [s * 0.09, -STAND + 0.005, -0.06], [s * 0.088, -STAND + 0.012, -0.084], [s * 0.07, -0.07, -0.076], [s * 0.036, -0.018, -0.05]], 0.0038), STEEL);
    carbon.solid(new THREE.CapsuleGeometry(0.0068, 0.07, 4, 8), RUBBER, { at: [s * 0.09, -STAND + 0.006, -0.005], rot: [Math.PI / 2, 0, 0] });
    // Whip aerials, raked back.
    carbon.solid(tube([[s * 0.02, 0.03, -0.13], [s * 0.034, 0.075, -0.158], [s * 0.052, 0.128, -0.196]], 0.0022), RUBBER);
    // The flank's inset line of light.
    strip.glow(slab([[-0.0012, 0.04], [0.0012, 0.04], [0.0012, -0.04], [-0.0012, -0.04]], 0.003, 0.0008, 0), ACCENT, 1.7, { at: [s * 0.0655, 0.001, 0.02], rot: [0, s * 0.09, 0] });
  }

  // The camera: a yoke that turns, a ball in it that tilts, a hooded lens.
  const yoke = new ModelBuilder(true);
  yoke.cyl(0.014, 0.017, 0.012, 14, STEEL, { at: [0, 0.028, 0] });
  const fork = new THREE.Shape();
  fork.absarc(0, 0, 0.034, 0, Math.PI, false);
  fork.lineTo(-0.034, -0.008);
  fork.lineTo(-0.0275, -0.008);
  fork.lineTo(-0.0275, 0);
  fork.absarc(0, 0, 0.0275, Math.PI, 0, true);
  fork.lineTo(0.0275, -0.008);
  fork.lineTo(0.034, -0.008);
  yoke.solid(new THREE.ExtrudeGeometry(fork, { depth: 0.01, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2, curveSegments: 12 }).translate(0, 0, -0.005), HULL);
  const head = new ModelBuilder(true);
  head.solid(new THREE.SphereGeometry(0.0245, 20, 14), CARBON);
  const barrel = new ModelBuilder(true);
  barrel.solid(new THREE.LatheGeometry([[0.0115, 0], [0.0172, 0], [0.0186, 0.006], [0.0186, 0.018], [0.0164, 0.021], [0.0142, 0.021], [0.0135, 0.013]].map(p => new THREE.Vector2(p[0]!, p[1]!)), 20), STEEL, { at: [0, 0, 0.0165], rot: [Math.PI / 2, 0, 0] });
  // Its lamp, a small one over the lens.
  barrel.solid(new THREE.LatheGeometry([[0, 0], [0.006, 0], [0.0075, 0.01], [0.006, 0.0115]].map(p => new THREE.Vector2(p[0]!, p[1]!)), 12), STEEL, { at: [0, 0.0245, 0.012], rot: [Math.PI / 2, 0, 0] });
  const glass = new THREE.SphereGeometry(0.0225, 18, 8, 0, TAU, 0, 0.66).rotateX(Math.PI / 2).translate(0, 0, 0.0128);

  const blades = new ModelBuilder(true);
  blades.solid(new THREE.LatheGeometry([[0, 0.016], [0.006, 0.013], [0.0115, 0.004], [0.0115, 0]].map(p => new THREE.Vector2(p[0]!, p[1]!)), 14), STEEL);
  for (let k = 0; k < 3; k++) {
    const blade = slab([[-0.004, 0.008], [-0.0105, 0.03], [-0.0085, 0.07], [-0.003, 0.0925], [0.003, 0.0925], [0.0065, 0.068], [0.0075, 0.028], [0.004, 0.008]], 0.0016, 0.0006, 0);
    blades.solid(blade.rotateZ(0.26), CARBON, { at: [0, 0.006, 0], rot: [0, (k * TAU) / 3, 0] });
  }
  // What the eye makes of them at speed: a thin smoke with three brighter smears in it and a glint at the rim.
  const blur = rgba(new THREE.RingGeometry(0.013, 0.0945, 54, 5).rotateX(-Math.PI / 2), (x, _y, z) => {
    const r = Math.hypot(x, z) / 0.0945;
    const a = (((Math.atan2(z, x) + TAU) / TAU) * 3) % 1;
    const smear = Math.exp(-a * 4.2);
    return [0.36, 0.45, 0.56, (0.05 + 0.15 * smear) * (0.45 + 0.55 * r) + (r > 0.95 ? 0.1 : 0)];
  });

  const beam = rgba(new THREE.CylinderGeometry(1, 0.035, 1, 26, 8, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), (_x, _y, z) => {
    const k = 1 - z;
    return [1, 1, 1, k * k * (0.35 + 0.65 * k)];
  });
  const pool = rgba(new THREE.RingGeometry(0, 1, 40, 8), (x, y) => {
    const r = Math.hypot(x, y);
    const soft = clamp(1 - r);
    // A hot middle and a long soft edge: light, not a sticker.
    return [1, 1, 1, Math.pow(soft, 1.5) * (0.55 + 0.45 * soft)];
  });

  const { materials } = ctx.render;
  return {
    shell: shell.solidGeometry()!, metal: metal.solidGeometry()!, carbon: carbon.solidGeometry()!, strip: strip.glowGeometry()!,
    yoke: yoke.solidGeometry()!, head: head.solidGeometry()!, barrel: barrel.solidGeometry()!, glass, blades: blades.solidGeometry()!, blur,
    led: new THREE.SphereGeometry(0.0062, 10, 8), beam, pool,
    // Lifted a little out of the black, or it is a hole in a night sky (modelkit.ts `nearby`).
    paint: materials.patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.52, emissive: '#0c1116' })),
    bare: materials.patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.88, roughness: 0.3, emissive: '#0a0d10' })),
    weave: materials.patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.12, roughness: 0.74, emissive: '#05070a' })),
    lens: materials.patch(new THREE.MeshStandardMaterial({ color: '#0a1422', metalness: 0.6, roughness: 0.06, emissive: '#0b2036' })),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
    smear: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  };
}

const kits = new WeakMap<object, Kit>();
/** Geometry and fixed materials are built once, on the first launch, and shared by every drone and wreck. */
function kitFor(ctx: Ctx): Kit {
  const key = ctx.render.scene;
  let k = kits.get(key);
  if (!k) kits.set(key, k = buildKit(ctx));
  return k;
}

export class DroneRig {
  readonly root = new THREE.Group();
  /** The hull's middle, live. */
  readonly center = new THREE.Vector3();
  /** Where the camera is, live. */
  readonly eye = new THREE.Vector3();
  collider: RAPIER.Collider | null = null;
  readonly meshes: THREE.Mesh[] = [];
  private readonly gimbal = new THREE.Group();
  private readonly ball = new THREE.Group();
  private readonly rotors: THREE.Mesh[] = [];
  private readonly smears: THREE.Mesh[] = [];
  private readonly leds: THREE.Mesh[] = [];
  private readonly beam: THREE.Mesh;
  private readonly pool: THREE.Mesh;
  /** The lamp seen from in front: a point of light that turns to whoever it is on. */
  private readonly glint: THREE.Mesh;
  private readonly glintMat: THREE.MeshBasicMaterial;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private readonly poolMat: THREE.MeshBasicMaterial;
  private readonly ledMat = new THREE.MeshBasicMaterial({ color: '#ff1a0a', toneMapped: false, fog: false });
  private hum: LoopHandle | null = null;
  private humAt = 0;
  private blink = 0;
  private spin = 0;
  private solid = false;
  private red = 0;

  constructor(private readonly ctx: Ctx) {
    const k = kitFor(ctx);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, body = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      to.add(mesh);
      if (body) {
        mesh.castShadow = true;
        mesh.userData.dynamicShadow = true;
        this.meshes.push(mesh);
      }
      return mesh;
    };
    const { root, gimbal, ball } = this;
    root.name = 'spotter-drone';
    add(root, k.shell, k.paint);
    add(root, k.metal, k.bare);
    add(root, k.carbon, k.weave);
    add(root, k.strip, k.glow, false);
    gimbal.position.copy(EYE);
    ball.rotation.order = 'YXZ';
    add(gimbal, k.yoke, k.paint);
    add(ball, k.head, k.weave);
    add(ball, k.barrel, k.bare);
    add(ball, k.glass, k.lens, false);
    gimbal.add(ball);
    root.add(gimbal);
    for (const [sx, sz] of CORNERS) {
      const rotor = add(root, k.blades, k.weave, false);
      rotor.position.set(sx * MOTOR_X, 0.022, sz * MOTOR_Z);
      this.rotors.push(rotor);
      const smear = add(root, k.blur, k.smear, false);
      smear.position.set(sx * MOTOR_X, 0.0285, sz * MOTOR_Z);
      smear.renderOrder = 2;
      this.smears.push(smear);
    }
    for (const at of [[0, 0.056, -0.05], [0, -0.012, 0.153]] as const) {
      const led = add(root, k.led, this.ledMat, false);
      led.position.set(at[0], at[1], at[2]);
      this.leds.push(led);
    }
    const light = () => new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.lampMat = light();
    this.poolMat = light();
    // Seen only from the side the light falls on: from under a wall's top the disc would hang in the sky.
    this.poolMat.side = THREE.FrontSide;
    this.glintMat = light();
    this.glint = new THREE.Mesh(k.pool, this.glintMat);
    this.glint.renderOrder = 4;
    this.beam = new THREE.Mesh(k.beam, this.lampMat);
    this.pool = new THREE.Mesh(k.pool, this.poolMat);
    this.beam.renderOrder = this.pool.renderOrder = 3;
    this.beam.frustumCulled = false;
    root.visible = this.beam.visible = this.pool.visible = this.glint.visible = false;
    ctx.render.scene.add(root, this.beam, this.pool, this.glint);
  }

  get shown(): boolean {
    return this.root.visible;
  }

  show(): void {
    this.root.visible = true;
    this.red = this.blink = 0;
  }

  /** Everything off and out of the world. The rig stays for the next flight. */
  hide(): void {
    this.root.visible = this.beam.visible = this.pool.visible = this.glint.visible = false;
    this.quiet(0.15);
    this.setSolid(false);
    this.spin = 0;
  }

  /** The lamp and the lens go dark: a dead drone. */
  dark(): void {
    this.beam.visible = this.pool.visible = this.glint.visible = false;
    for (const led of this.leds) led.visible = false;
  }

  quiet(fade: number): void {
    this.hum?.stop(fade);
    this.hum = null;
  }

  /**
   * Its hit box is in the world or out of it. In it, rounds, blades, flames and grenades meet it as they meet any thing that stands
   * there. Queries that carry CG.Air, CG.Sturdy or CG.Barrier (fire from outside the map, its own look at the ground) pass it.
   */
  setSolid(on: boolean): void {
    if (on === this.solid) return;
    this.solid = on;
    const { physics } = this.ctx;
    if (on && !this.collider) {
      if (!physics?.addStaticBox) return;
      this.collider = physics.addStaticBox(this.center, _half, null, 'metal');
      this.collider.setCollisionGroups?.((CG.World << 16) | CG.Sturdy);
    }
    this.collider?.setEnabled?.(on);
  }

  /**
   * One frame: at `at`, heading `yaw`, leaning `pitch` (nose down) and `roll`, its camera on `look` (a unit vector in the world).
   */
  pose(at: THREE.Vector3, yaw: number, pitch: number, roll: number, look: THREE.Vector3, show: DroneShow, dt: number): void {
    const { root, ball } = this;
    root.position.copy(at);
    root.quaternion.setFromEuler(_e.set(pitch, yaw, roll));
    this.center.copy(at);
    this.eye.copy(EYE).applyQuaternion(root.quaternion).add(at);
    if (this.solid && this.collider) this.collider.setTranslation(at);

    _v.copy(look).applyQuaternion(_q.copy(root.quaternion).invert());
    this.gimbal.rotation.y = Math.atan2(_v.x, _v.z);
    ball.rotation.x = -Math.asin(clamp(_v.y, -1, 1));

    this.spin = damp(this.spin, show.spin, show.spin > this.spin ? 3.2 : 2.2, dt);
    const fast = this.spin > 0.45;
    for (let i = 0; i < 4; i++) {
      const way = i === 0 || i === 3 ? 1 : -1;
      const rotor = this.rotors[i]!, smear = this.smears[i]!;
      rotor.visible = !fast;
      smear.visible = fast;
      rotor.rotation.y = (rotor.rotation.y + way * this.spin * 62 * dt) % TAU;
      // The smears walk slowly round, as a camera sees a prop near its frame rate.
      smear.rotation.y = (smear.rotation.y + way * 9 * dt) % TAU;
      smear.scale.x = way;
    }

    this.blink += dt;
    const sure = show.found || show.lock > 0.02;
    const lit = show.lost ? Math.sin(this.blink * 47) > 0.2 : sure || this.blink % 1.1 < 0.14;
    for (const led of this.leds) led.visible = lit && show.spin > 0;
    this.red = damp(this.red, show.found ? 1 : show.lock, 14, dt);
    this.shine(look, show);
    this.sing(at, show);
  }

  /** The searchlight: a ray for where it lands, the cone as long as that, the pool lying on what it met. */
  private shine(look: THREE.Vector3, show: DroneShow): void {
    const on = show.lamp && !show.lost;
    this.beam.visible = on;
    if (!on) {
      this.pool.visible = this.glint.visible = false;
      return;
    }
    const { beam, pool, glint } = this;
    const met = this.ctx.physics?.raycastInto?.(this.eye, look, BEAM_REACH, CG.World | CG.Air, _hit) === true;
    const reach = met ? _hit.distance : BEAM_REACH;
    const wide = 0.03 + reach * BEAM_SPREAD;
    const spill = wide * 1.7;
    beam.position.copy(this.eye).addScaledVector(look, 0.03);
    beam.quaternion.setFromUnitVectors(FORWARD, look);
    beam.scale.set(wide, wide, reach);
    _c.lerpColors(COLD, HOT, this.red);
    // From inside the beam it is a light in the eyes and not a fog over the whole picture.
    const camera = this.ctx.render.camera?.position ?? this.eye;
    _n.subVectors(camera, this.eye);
    const away = Math.max(0.01, _n.length());
    const facing = _n.dot(look) / away;
    const within = smoothstep(0.93, 0.995, facing);
    this.lampMat.color.copy(_c).multiplyScalar((0.085 + this.red * 0.09) * (1 - within * 0.86));
    glint.visible = facing > 0.2;
    if (glint.visible) {
      glint.position.copy(this.eye).addScaledVector(look, 0.05);
      glint.quaternion.setFromUnitVectors(FORWARD, _n.divideScalar(away));
      const at = smoothstep(0.2, 1, facing);
      glint.scale.setScalar((0.03 + away * 0.015) * (0.4 + at * at * 1.1));
      this.glintMat.color.copy(_c).multiplyScalar(0.4 + at * 1.25);
    }
    pool.visible = met;
    if (!met) return;
    pool.position.copy(_hit.point).addScaledVector(_hit.normal, 0.025);
    pool.quaternion.setFromUnitVectors(FORWARD, _hit.normal);
    // A slanting beam lands long: stretched along its own way over the surface.
    const slant = Math.max(0.45, Math.abs(_hit.normal.dot(look)));
    pool.scale.set(spill, spill, 1);
    if (slant < 0.95) {
      _n.copy(look).addScaledVector(_hit.normal, -look.dot(_hit.normal)).normalize().applyQuaternion(_q.copy(pool.quaternion).invert());
      pool.rotateZ(Math.atan2(_n.y, _n.x));
      pool.scale.x = spill / slant;
    }
    // On a wall the disc hangs past the wall's edge, which nobody sees but from right beside it: there it fades. A floor has no such edge.
    const beside = _hit.normal.y > 0.7 ? 1 : smoothstep(spill * 0.6, spill * 2, camera.distanceTo(_hit.point));
    this.poolMat.color.copy(_c).multiplyScalar((0.62 + this.red * 0.5) * beside);
  }

  /** The lift drone's four props pitched up to something the size of a dinner plate. Heard through a doorway before it is seen. */
  private sing(at: THREE.Vector3, show: DroneShow): void {
    const { audio, time } = this.ctx;
    if (show.spin <= 0) {
      if (this.hum) this.quiet(0.4);
      return;
    }
    if (!this.hum) this.hum = audio.startLoop?.('liftdrone_rotor_loop', { position: at, doppler: true, volume: 0.42, pitch: 1.5, fadeIn: 0.6 }) ?? null;
    this.hum?.setPosition(at);
    this.humAt -= time.dt;
    if (this.humAt > 0) return;
    this.humAt = 0.1;
    this.hum?.setPitch(show.lost ? 1.35 + Math.sin(this.blink * 23) * 0.22 : 1.1 + this.spin * 0.85 + show.lock * 0.12, 0.12);
  }

  dispose(): void {
    this.hide();
    if (this.collider) this.ctx.physics?.world?.removeCollider(this.collider, false);
    this.collider = null;
    this.root.removeFromParent();
    this.beam.removeFromParent();
    this.pool.removeFromParent();
    this.glint.removeFromParent();
    this.glintMat.dispose();
    this.lampMat.dispose();
    this.poolMat.dispose();
    this.ledMat.dispose();
  }
}

