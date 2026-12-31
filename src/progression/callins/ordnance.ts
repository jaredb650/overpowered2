/**
 * Hero munitions with an impact callback: the airstrike's big bomb and the nuke. combat.spawnProjectile carries the rank
 * and file, but it cannot say when it landed, and these two are timed to the frame of the flash.
 */
import * as THREE from 'three';
import { CG, type Ctx, type EmitterHandle, type RayHit } from '../../core/contracts';
import { ModelBuilder, type ModelMaterials } from '../modelkit';

export type MissileKind = 'finale' | 'nuke';

interface Shot {
  kind: MissileKind;
  group: THREE.Group;
  velocity: THREE.Vector3;
  trail: EmitterHandle | null;
  onImpact: (point: THREE.Vector3, normal: THREE.Vector3) => void;
  live: boolean;
  fall: BombFall | null;
  dive: Dive | null;
  bore: BoreThrough | null;
  /** The bomb's drogue, and seconds since it left the aircraft. */
  drogue: THREE.Object3D | null;
  age: number;
}

/** A missile that goes through whatever is over its target and bursts at height `floor`. `through` hears each thing it holes. */
export interface Dive {
  readonly floor: number;
  readonly through: (point: THREE.Vector3) => void;
}

/** What a bomb on a drogue does about something in its way: true when it went through it, and `out` is where it came out. */
export type BoreThrough = (hit: RayHit, dir: THREE.Vector3, out: THREE.Vector3) => boolean;

/** A bomb dropped on a drogue rather than a missile flying straight: `gravity` up to `terminal`, and `drag` off its sideways speed. */
export interface BombFall {
  readonly gravity: number;
  readonly terminal: number;
  readonly drag: number;
}

const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _nose = new THREE.Vector3(0, -1, 0);
const _look = new THREE.Vector3();
const _turn = new THREE.Quaternion();

function missileModel(materials: ModelMaterials, length: number, radius: number, band: string): THREE.Group {
  const b = new ModelBuilder();
  const bodyH = length * 0.72;
  b.cyl(radius, radius, bodyH, 10, '#d7dde4', { at: [0, 0, 0] });
  // The nose points down the model's -Y, so a falling missile needs no rotation at launch.
  b.solid(new THREE.ConeGeometry(radius, length * 0.28, 10), '#1c2128', { at: [0, -bodyH / 2 - length * 0.14, 0], rot: [Math.PI, 0, 0] });
  b.cyl(radius * 1.03, radius * 1.03, length * 0.05, 10, band, { at: [0, -bodyH * 0.22, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    b.box(radius * 1.9, length * 0.2, radius * 0.14, '#39424c', {
      at: [Math.cos(a) * radius * 1.25, bodyH * 0.42, Math.sin(a) * radius * 1.25], rot: [0, -a, 0],
    });
  }
  b.glow(new THREE.CylinderGeometry(radius * 0.7, radius * 0.3, length * 0.1, 8), '#ffb060', 6, { at: [0, bodyH / 2 + length * 0.05, 0] });
  return materials.group(b);
}

/**
 * The airstrike's last bomb, five and a half metres of it, with the drogue it hangs from. Nose down the model's -Y, as above.
 * The drogue is its own object, so it can open.
 */
export function bigBombModel(materials: ModelMaterials): { group: THREE.Group; drogue: THREE.Group } {
  const b = new ModelBuilder(true);
  const lathe = (points: readonly (readonly [number, number])[], color: string): void => {
    b.solid(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 24), color);
  };
  const olive = '#59614a', dark = '#23282b', steel = '#7d858c', yellow = '#e8b62a';
  // One turned body: a blunt ogive nose, a long barrel, a boat tail.
  lathe([[0.16, -2.72], [0.3, -2.6], [0.52, -2.25], [0.68, -1.8], [0.76, -1.3], [0.78, -0.8], [0.78, 1.05], [0.72, 1.5], [0.56, 2.05], [0.42, 2.45], [0, 2.47]], olive);
  lathe([[0, -2.98], [0.07, -2.96], [0.1, -2.84], [0.2, -2.8], [0.22, -2.68], [0.31, -2.58]], steel);
  // Live-round bands, the weld seams and the case's two lifting lugs.
  for (const [y, h, r, color] of [[-1.42, 0.2, 0.765, yellow], [-1.08, 0.07, 0.792, yellow], [0.2, 0.05, 0.8, dark], [1.02, 0.07, 0.798, steel]] as const) {
    b.solid(new THREE.CylinderGeometry(r, r - (y < -1.3 ? 0.03 : 0), h, 24, 1), color, { at: [0, y, 0] });
  }
  for (const y of [-0.42, 0.62]) b.solid(new THREE.TorusGeometry(0.11, 0.035, 8, 16), steel, { at: [0, y, 0.84], rot: [0, Math.PI / 2, 0] });
  // Four swept fins inside a ring.
  const fin = new THREE.Shape();
  fin.moveTo(0.4, 1.35);
  fin.lineTo(1.12, 2.0);
  fin.lineTo(1.12, 2.62);
  fin.lineTo(0.3, 2.62);
  fin.closePath();
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
    blade.translate(0, 0, -0.025);
    b.solid(blade, dark, { rot: [0, Math.PI / 4 + (i * Math.PI) / 2, 0] });
  }
  lathe([[1.1, 2.18], [1.15, 2.2], [1.15, 2.6], [1.1, 2.62], [1.08, 2.6], [1.08, 2.2], [1.1, 2.18]], olive);
  b.cyl(0.3, 0.34, 0.24, 16, steel, { at: [0, 2.56, 0] });

  // The drogue: eight gored panels in two colours with a vent at the crown, and a line from every seam to the tail.
  const c = new ModelBuilder(true);
  const GORES = 8, FOOT = 2.7, RIM = 6.1, RADIUS = 1.75;
  for (let i = 0; i < GORES; i++) {
    const from = (i / GORES) * Math.PI * 2, span = (Math.PI * 2) / GORES;
    const panel = new THREE.LatheGeometry([[RADIUS * 0.94, RIM - 0.14], [RADIUS, RIM], [RADIUS * 0.96, RIM + 0.5], [RADIUS * 0.78, RIM + 0.95], [RADIUS * 0.46, RIM + 1.24], [RADIUS * 0.16, RIM + 1.32]]
      .map(([r, y]) => new THREE.Vector2(r!, y!)), 4, from, span);
    // Both faces, so it shades as cloth from below as well as above.
    const lining = panel.clone().scale(0.985, 1, 0.985);
    const index = lining.index!;
    for (let t = 0; t < index.count; t += 3) {
      const x = index.getX(t);
      index.setX(t, index.getX(t + 2));
      index.setX(t + 2, x);
    }
    lining.computeVertexNormals();
    c.solid(panel, i % 2 ? '#d9d2c0' : '#c2571e').solid(lining, i % 2 ? '#a39d8f' : '#8a3f18');
    const seam = new THREE.Vector3(Math.sin(from) * RADIUS * 0.94, RIM - 0.14, Math.cos(from) * RADIUS * 0.94);
    const tail = new THREE.Vector3(0, FOOT, 0);
    const line = new THREE.CylinderGeometry(0.018, 0.018, seam.distanceTo(tail), 5);
    line.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, seam.clone().sub(tail).normalize()));
    c.solid(line, '#3b3a36', { at: [seam.x / 2, (seam.y + FOOT) / 2, seam.z / 2] });
  }
  const group = materials.group(b);
  const drogue = materials.group(c, materials.nearby);
  group.add(drogue);
  return { group, drogue };
}

/** Seconds the drogue takes to fill. */
const DROGUE_OPENS = 0.45;
/** How fast a falling bomb's nose comes round to the way it is going, a second. */
const NOSE_RATE = 5;

export class Ordnance {
  private readonly shots: Shot[] = [];

  constructor(private readonly ctx: Ctx, materials: ModelMaterials) {
    const make = (kind: MissileKind, length: number, radius: number, band: string) => {
      const big = kind === 'finale' ? bigBombModel(materials) : null;
      const group = big?.group ?? missileModel(materials, length, radius, band);
      group.visible = false;
      ctx.render.scene.add(group);
      this.shots.push({ kind, group, velocity: new THREE.Vector3(), trail: null, onImpact: () => undefined, live: false, fall: null, dive: null, bore: null, drogue: big?.drogue ?? null, age: 0 });
    };
    // Two finales can overlap once a cooldown is skipped by debug grants.
    make('finale', 5, 0.34, '#ff6600');
    make('finale', 5, 0.34, '#ff6600');
    make('nuke', 11, 0.62, '#ffd400');
  }

  /** Straight along `velocity`, in m/s, or falling as `fall` says from there. `dive`: down through everything to its floor. `bore`: down through what lets it. */
  launch(kind: MissileKind, from: THREE.Vector3, velocity: THREE.Vector3, onImpact: Shot['onImpact'], fall: BombFall | null = null, dive: Dive | null = null, bore: BoreThrough | null = null): void {
    const shot = this.shots.find(s => s.kind === kind && !s.live) ?? this.shots.find(s => s.kind === kind)!;
    shot.trail?.stop();
    shot.live = true;
    shot.fall = fall;
    shot.dive = dive;
    shot.bore = bore;
    shot.age = 0;
    if (shot.drogue) shot.drogue.visible = false;
    shot.onImpact = onImpact;
    shot.velocity.copy(velocity);
    shot.group.position.copy(from);
    shot.group.quaternion.setFromUnitVectors(_nose, _dir.copy(velocity).normalize());
    shot.group.visible = true;
    shot.trail = kind === 'nuke' ? this.ctx.fx.attachEmitter(shot.group, 'fireTrail', _up.clone().multiplyScalar(3)) : null;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const shot of this.shots) {
      if (!shot.live) continue;
      const pos = shot.group.position;
      shot.age += dt;
      const { fall } = shot;
      if (fall) {
        // The step's own average speeds, so a slow frame lands it on the same spot at the same time.
        const v = shot.velocity;
        const keep = Math.exp(-fall.drag * dt);
        const glide = (1 - keep) / fall.drag;
        const before = v.y;
        const reach = Math.max(-fall.terminal, before - fall.gravity * dt);
        const ramp = Math.max(0, before - reach) / fall.gravity;
        const down = (before + reach) / 2 * ramp + reach * (dt - ramp);
        _dir.set(v.x * glide, down, v.z * glide);
        v.set(v.x * keep, reach, v.z * keep);
        this.hang(shot, dt);
      } else {
        _dir.copy(shot.velocity).multiplyScalar(dt);
      }
      const step = _dir.length();
      if (step < 1e-6) continue;
      _dir.divideScalar(step);
      if (shot.dive) {
        const { floor, through } = shot.dive;
        const left = pos.y - floor;
        // One hole a step at most: at this speed that is a floor of a building every frame.
        const roof = left > 1 ? this.ctx.physics.raycast(pos, _dir, Math.min(step, left - 1), CG.World | CG.Air) : null;
        if (roof) through(roof.point);
        if (step < left) pos.addScaledVector(_dir, step);
        else this.land(shot, _look.copy(pos).addScaledVector(_dir, left).clone(), _up.clone());
        continue;
      }
      // From the sky: a nuke starts 470 m up, over the Crucible's invisible lid at 150 m, and would burst on it.
      const hit = this.ctx.physics.raycast(pos, _dir, step + 0.5, CG.World | CG.Air);
      if (hit) {
        if (!shot.bore?.(hit, _dir, pos)) this.land(shot, hit.point, hit.normal);
        continue;
      }
      pos.addScaledVector(_dir, step);
    }
  }

  private land(shot: Shot, point: THREE.Vector3, normal: THREE.Vector3): void {
    shot.live = false;
    shot.group.visible = false;
    shot.trail?.stop();
    shot.trail = null;
    shot.onImpact(point, normal);
  }

  /** A dropped bomb: it noses over the way it falls, and its drogue fills behind it. */
  private hang(shot: Shot, dt: number): void {
    _look.copy(shot.velocity).normalize();
    shot.group.quaternion.slerp(_turn.setFromUnitVectors(_nose, _look), 1 - Math.exp(-NOSE_RATE * dt));
    const drogue = shot.drogue;
    if (!drogue) return;
    const open = Math.min(1, Math.max(0, (shot.age - 0.12) / DROGUE_OPENS));
    drogue.visible = open > 0;
    // Pulled out long and thin, then it fills past its size and settles, breathing a little.
    const wide = open < 1 ? 0.12 + 0.98 * open * open : 1 + 0.1 * Math.exp(-(shot.age - 0.57) * 6) + 0.025 * Math.sin(shot.age * 17);
    drogue.scale.set(wide, 1, wide);
  }

  clear(): void {
    for (const shot of this.shots) {
      shot.live = false;
      shot.group.visible = false;
      shot.trail?.stop();
      shot.trail = null;
    }
  }
}
