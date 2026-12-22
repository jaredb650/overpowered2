/**
 * THE BRINE HAULER: Quist's war rig, the last fight of Desert Raid.
 *
 * It breaks out through the gate behind the convoy and hunts it over the dunes. It runs on the same road as the convoy, so many
 * metres behind and so many to one side, which is what keeps it in range, out of the rock, and unable to block the way.
 *
 * What it does, each with a warning, and what stops it:
 *   charge      the furnace flares and the horn sounds, then it closes and rams. Enough fire into the tyres or the grille breaks it.
 *   broadside   it draws level and four tubes light up one after another. Breaking the tubes while they are lit sets them off.
 *   plough      the blade drops and throws rock. Breaking the blade while it is down digs the nose in.
 *   roof gun    a glint, then a stream of rounds, between the others. Shooting the gunner off ends it.
 *
 * Six corners of tyres, the blade, the cab plate and the driver behind it, the gun, both sets of tubes, the grille and the tank all
 * come off, and each changes what is left. It dies by its driver, its engine, its frame, its last tyre, or the Needle's Eye.
 */
import * as THREE from 'three';
import type { Ctx, EmitterHandle, LoopHandle } from '../../core/contracts';
import { clamp, damp, dampAngle, lerp, rand, wrapAngle } from '../../core/math';
import type { ModelMaterials } from '../../progression/modelkit';
import type { OvertimeBossHud, OvertimeBossPip } from '../../ui/state';
import { DESERT_Z, NEEDLE_ARCH } from '../../world/map/desert/plan';
import { groundY } from '../../world/map/desert/land';
import { buildHaulerModel, HAULER_WHEEL, HITCH_BACK, HITCH_LENGTH, PLOUGH_CARRY, type HaulerModel } from './haulerModel';
import { GroundRide, lyingHeight, sandNormal, settlePitch } from './ride';
import { steerClear } from './route';

export type HaulerPart =
  | 'tyreFL' | 'tyreFR' | 'tyreDL' | 'tyreDR' | 'tyreBL' | 'tyreBR'
  | 'plough' | 'plate' | 'driver' | 'gun' | 'tubesL' | 'tubesR' | 'tank' | 'grille' | 'hull';
export type HaulerDeath = 'driver' | 'engine' | 'frame' | 'tyres' | 'arch' | 'boiler';
export type HaulerState = 'away' | 'breakout' | 'hunt' | 'stagger' | 'needle' | 'dying' | 'wreck';
export type HaulerMove = 'none' | 'charge' | 'broadside' | 'plough';

export const HAULER = {
  frame: 15_000,
  hp: {
    tyreFL: 620, tyreFR: 620, tyreDL: 700, tyreDR: 700, tyreBL: 700, tyreBR: 700,
    plough: 1700, plate: 3400, driver: 2300, gun: 900, tubesL: 780, tubesR: 780, tank: 2300, grille: 4600, hull: Infinity,
  } as Record<HaulerPart, number>,
  /** Share of a hull hit the frame feels. Parts pay in full, up to what they had left. */
  hullShare: 0.4,
  /** Everything open to it hurts this much more while it is staggered. */
  staggerBonus: 1.5,
  /** Coming out of the gate through its own dust, this much of a round gets to it. */
  breakoutShare: 0.35,
  huntGap: 27,
  /** Never closer than its own nose. */
  touchGap: 9.4,
  chargeTell: 1.7,
  chargeSeconds: 5,
  chargeBreak: 540,
  ramDamage: 60,
  tubesTell: 1.5,
  tubeDamage: 17,
  tubeRadius: 5,
  ploughTell: 1.2,
  ploughSeconds: 4.2,
  rockDamage: 9,
  gunTell: 0.75,
  gunSeconds: 1.5,
  gunRps: 9,
  gunDamage: 4,
  gunHit: 0.32,
  rest: 1.9,
  staggerSeconds: 2.6,
  /** What a part shot off is worth to the truck: its crew patch it while the rig is hurting. */
  patch: 30,
  score: { part: 400, kill: 6000 },
  needleRev: 3.4,
  needleSpeed: 15,
  shells: 16,
} as const;

/** The convoy, as the rig sees it. */
export interface Quarry {
  /** The player's truck. */
  readonly position: THREE.Vector3;
  /** Metres along the road, and how fast. */
  readonly s: number;
  readonly speed: number;
  /** A point on the road, and which way it runs there. */
  road(s: number, at: THREE.Vector3, tangent: THREE.Vector3): void;
  hurt(amount: number, from: THREE.Vector3, source: string): void;
  /** Knocked: -1 from the left, 1 from the right, 0 from behind. */
  shove(side: number, strength: number): void;
  patch(amount: number): void;
}

export interface HaulerNews {
  part?(part: HaulerPart): void;
  dead(cause: HaulerDeath): void;
  /** What to tell the player, on the feed. */
  say(text: string, color?: string): void;
}

interface Zone {
  readonly part: HaulerPart;
  /** 0 the tractor, 1 the trailer. */
  readonly unit: 0 | 1;
  readonly at: THREE.Vector3;
  readonly half: THREE.Vector3;
}

interface Shell {
  readonly mesh: THREE.Mesh;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  live: boolean;
  t: number;
  seconds: number;
  rise: number;
  damage: number;
  radius: number;
  rock: boolean;
}

interface Tumble {
  readonly root: THREE.Group;
  /** The middle of it, `up` above its wheels. */
  readonly at: THREE.Vector3;
  readonly v: THREE.Vector3;
  readonly spin: THREE.Vector3;
  up: number;
  /** Half its width, height and length. */
  readonly half: THREE.Vector3;
  bounces: number;
}

interface Debris extends Tumble { age: number }

/** A lump of the red rock the blade turns up. */
function boulder(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.34, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.82 + 0.3 * Math.sin(x * 13 + z * 5) * Math.cos(y * 11 - x * 4);
    p.setXYZ(i, x * k * 1.25, y * k * 0.85, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const zone = (part: HaulerPart, unit: 0 | 1, at: THREE.Vector3, half: THREE.Vector3): Zone => ({ part, unit, at, half });

/** Where a round can land, in each half's own space, nose along -Z (so its left is -X). */
const ZONES: readonly Zone[] = [
  zone('tyreFL', 0, v3(-1.3, 0.84, -2.7), v3(0.42, 0.9, 0.9)),
  zone('tyreFR', 0, v3(1.3, 0.84, -2.7), v3(0.42, 0.9, 0.9)),
  zone('tyreDL', 0, v3(-1.24, 0.84, 2.82), v3(0.46, 0.9, 1.75)),
  zone('tyreDR', 0, v3(1.24, 0.84, 2.82), v3(0.46, 0.9, 1.75)),
  zone('tyreBL', 1, v3(-1.18, 0.84, 0), v3(0.46, 0.9, 1.78)),
  zone('tyreBR', 1, v3(1.18, 0.84, 0), v3(0.46, 0.9, 1.78)),
  zone('plough', 0, v3(0, PLOUGH_CARRY, -5.1), v3(1.75, 0.62, 0.5)),
  zone('plate', 0, v3(0, 2.8, -1.1), v3(1.38, 0.56, 0.5)),
  zone('driver', 0, v3(0, 2.7, -0.6), v3(1.2, 0.55, 0.5)),
  zone('gun', 0, v3(0, 4.0, 0.62), v3(0.85, 0.72, 0.85)),
  zone('tubesL', 1, v3(-1.86, 2.28, -5.9), v3(0.55, 0.5, 1.15)),
  zone('tubesR', 1, v3(1.86, 2.28, -5.9), v3(0.55, 0.5, 1.15)),
  zone('grille', 0, v3(0, 1.65, -3.85), v3(1.0, 0.62, 0.3)),
  zone('tank', 1, v3(0, 2.78, -3.1), v3(1.38, 1.38, 5.6)),
  zone('hull', 0, v3(0, 1.72, -2.2), v3(1.12, 0.6, 1.5)),
  zone('hull', 0, v3(0, 2.1, 0.35), v3(1.42, 1.15, 1.02)),
  zone('hull', 0, v3(0, 1.0, 0.4), v3(0.7, 0.35, 4)),
];
const TYRES: readonly HaulerPart[] = ['tyreFL', 'tyreFR', 'tyreDL', 'tyreDR', 'tyreBL', 'tyreBR'];
const PARTS = Object.keys(HAULER.hp) as HaulerPart[];

const LABEL: Partial<Record<HaulerPart, string>> = {
  plough: 'THE PLOUGH IS OFF', plate: 'CAB PLATE GONE — THE DRIVER IS OPEN', gun: 'ROOF GUN SILENCED', tubesL: 'PORT TUBES DESTROYED',
  tubesR: 'STARBOARD TUBES DESTROYED', tank: 'THE TANK IS RUPTURED — ITS ENGINE IS COOKING',
};

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _tan = new THREE.Vector3(), _road = new THREE.Vector3();
const _q = new THREE.Quaternion(), _step = new THREE.Quaternion();
const _e = new THREE.Euler();
const _lo = new THREE.Vector3(), _ld = new THREE.Vector3();
const _clear = { x: 0, z: 0 };

/** Masonry only gives to things it knows for explosives, by name. */
const DEMOLITION = 'satchel';
/** The middle of the arch's crown, over the road. */
const ARCH_CROWN = 18.5;
const DEBRIS_HALF = v3(0.5, 0.35, 0.45);
const SAND = 0xb3a48c, SOOT = 0x1c1a18, BRINE = 0xdfeef2;

/** Distance along a ray to a box in the same space, or -1. */
export function boxHit(o: THREE.Vector3, d: THREE.Vector3, at: THREE.Vector3, half: THREE.Vector3, reach: number): number {
  let near = 0, far = reach;
  for (let i = 0; i < 3; i++) {
    const p = o.getComponent(i), v = d.getComponent(i), lo = at.getComponent(i) - half.getComponent(i), hi = at.getComponent(i) + half.getComponent(i);
    if (Math.abs(v) < 1e-7) {
      if (p < lo || p > hi) return -1;
      continue;
    }
    const t0 = (lo - p) / v, t1 = (hi - p) / v;
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
    if (near > far) return -1;
  }
  return near;
}

interface CampaignWarnings {
  zone?(at: THREE.Vector3, radius: number, seconds: number, color?: THREE.ColorRepresentation): void;
  glint?(at: THREE.Vector3, color: THREE.ColorRepresentation, size: number, seconds: number, follow?: THREE.Object3D | null): void;
}

export class BrineHauler {
  state: HaulerState = 'away';
  move: HaulerMove = 'none';
  /** The part of a move it is in: its warning, or the thing itself. */
  tell = false;
  frame: number = HAULER.frame;
  readonly hp = { ...HAULER.hp };
  readonly broken = new Set<HaulerPart>();
  cause: HaulerDeath | null = null;
  /** Metres along the road and to its right. */
  s = 0;
  lat = 0;
  readonly position = new THREE.Vector3();
  yaw = 0;

  private model: HaulerModel | null = null;
  private readonly ride = new GroundRide({ half: 2.7, track: 1.25, travel: 0.2 });
  private readonly bogie = new THREE.Vector3();
  private trailerYaw = 0;
  private trailerBounce = 0;
  private readonly velocity = new THREE.Vector3();
  private speed = 0;
  private clock = 0;
  private rest = 0;
  private turn = 0;
  private breakDamage = 0;
  private fired = 0;
  private side: -1 | 1 = 1;
  private swerve = 0;
  private swerveLeft = 0;
  private list = 0;
  private gunClock = 2.4;
  private gunLeft = 0;
  private gunNext = 0;
  private gunYaw = 0;
  private gunPitch = 0;
  private gunSlide = 0;
  private bladeDrop = 0;
  private heat = 0.35;
  private smoke = 0;
  private dust = 0;
  private leak = 0;
  private burst = 0;
  private smashed = false;
  private archDown = false;
  private archHits = 0;
  private vault = false;
  private engine: LoopHandle | null = null;
  private marker: (() => void) | null = null;
  private readonly markerAt = new THREE.Vector3();
  private readonly shells: Shell[] = [];
  private readonly debris: Debris[] = [];
  private readonly tumbles: Tumble[] = [];
  private readonly fires: EmitterHandle[] = [];
  private readonly pips: (OvertimeBossPip & { part: HaulerPart | 'tyres' | 'tubes' })[] = [];
  private readonly bar: { id: string; name: string; health: number; maxHealth: number; pips: readonly OvertimeBossPip[] };

  constructor(private readonly ctx: Ctx, private readonly materials: ModelMaterials, private readonly quarry: Quarry, private readonly news: HaulerNews) {
    const pip = (part: HaulerPart | 'tyres' | 'tubes', label: string) => {
      const p = { id: part, part, label, broken: false, health: 1, maxHealth: 1 } as unknown as OvertimeBossPip & { part: HaulerPart | 'tyres' | 'tubes' };
      this.pips.push(p);
    };
    pip('tyres', 'TYRES');
    pip('grille', 'GRILLE');
    pip('plate', 'CAB');
    pip('gun', 'GUN');
    pip('tubes', 'TUBES');
    pip('plough', 'BLADE');
    pip('tank', 'TANK');
    this.bar = { id: 'brine_hauler', name: 'BRINE HAULER', health: HAULER.frame, maxHealth: HAULER.frame, pips: this.pips };
  }

  // ---------------------------------------------------------------------------------------------
  // What the convoy and the HUD read
  // ---------------------------------------------------------------------------------------------

  /** Still something to fight. */
  get fighting(): boolean {
    return this.state !== 'away' && this.state !== 'dying' && this.state !== 'wreck';
  }

  get dead(): boolean {
    return this.state === 'dying' || this.state === 'wreck';
  }

  get gap(): number {
    return this.quarry.s - this.s;
  }

  get tyresLeft(): number {
    let n = 0;
    for (const t of TYRES) if (!this.broken.has(t)) n++;
    return n;
  }

  get liveShells(): number {
    let n = 0;
    for (const s of this.shells) if (s.live) n++;
    return n;
  }

  get roots(): readonly [THREE.Group, THREE.Group] | null {
    return this.model ? [this.model.tractor, this.model.trailer] : null;
  }

  hud(): OvertimeBossHud | null {
    // Its name goes across the screen first, where the bar will be.
    if (!this.fighting || (this.state === 'breakout' && this.clock < 2.4)) return null;
    this.bar.health = this.frame;
    for (const p of this.pips) {
      const w = p as { broken: boolean; health: number; maxHealth: number; stage?: string };
      if (p.part === 'tyres' || p.part === 'tubes') {
        const of = p.part === 'tyres' ? TYRES.length : 2;
        const left = p.part === 'tyres' ? this.tyresLeft : (this.broken.has('tubesL') ? 0 : 1) + (this.broken.has('tubesR') ? 0 : 1);
        w.health = left;
        w.maxHealth = of;
        w.broken = left === 0;
        w.stage = `${left}/${of}`;
        continue;
      }
      // Once its plate is off, the cab's pip is the driver's.
      const part = p.part === 'plate' && this.broken.has('plate') ? 'driver' : p.part;
      w.health = this.hp[part];
      w.maxHealth = HAULER.hp[part];
      w.broken = this.broken.has(part);
    }
    return this.bar as unknown as OvertimeBossHud;
  }

  /** Where to aim at it. */
  aim(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + 2.2, this.position.z);
  }

  // ---------------------------------------------------------------------------------------------
  // Coming and going
  // ---------------------------------------------------------------------------------------------

  /** Out through the gate, from this far along the road. */
  start(s: number): void {
    this.clear();
    const model = this.build();
    this.state = 'breakout';
    this.s = s;
    this.lat = 0;
    this.speed = 20;
    this.quarry.road(s, _road, _tan);
    this.position.copy(_road);
    this.yaw = this.trailerYaw = Math.atan2(-_tan.x, -_tan.z);
    this.bogie.copy(_road).addScaledVector(_tan, -(HITCH_BACK + HITCH_LENGTH));
    this.ride.snap(this.position.x, this.position.z, this.yaw);
    model.tractor.visible = model.trailer.visible = true;
    this.place(0);
    this.ctx.audio?.play?.('vehicle_horn', { position: this.position, volume: 1, pitch: 0.52 });
    this.engine = this.ctx.audio?.startLoop?.('tank_engine_loop', { position: this.position, volume: 0.9, pitch: 0.82, fadeIn: 0.4 }) ?? null;
  }

  private build(): HaulerModel {
    if (this.model) return this.model;
    const model = this.model = buildHaulerModel(this.materials);
    const { scene } = this.ctx.render;
    scene.add(model.tractor, model.trailer);
    const rock = boulder(), can = new THREE.CapsuleGeometry(0.13, 0.34, 4, 10);
    can.rotateX(Math.PI / 2);
    const stone = new THREE.MeshStandardMaterial({ color: 0x6e4632, roughness: 1, flatShading: true });
    const hot = new THREE.MeshBasicMaterial({ color: 0xff6a22, toneMapped: false });
    for (let i = 0; i < HAULER.shells; i++) {
      const isRock = i >= HAULER.shells / 2;
      const mesh = new THREE.Mesh(isRock ? rock : can, isRock ? stone : hot);
      mesh.visible = false;
      scene.add(mesh);
      this.shells.push({ mesh, from: v3(0, 0, 0), to: v3(0, 0, 0), live: false, t: 0, seconds: 1, rise: 0, damage: 0, radius: 0, rock: isRock });
    }
    return model;
  }

  /** Builds it ahead of time, out of sight, so nothing is made in the middle of the chase. */
  preload(): void {
    const m = this.build();
    m.tractor.visible = m.trailer.visible = false;
  }

  clear(): void {
    this.setMarker(null);
    this.engine?.stop(0.3);
    this.engine = null;
    for (const f of this.fires) f.stop();
    this.fires.length = 0;
    for (const s of this.shells) { s.live = false; s.mesh.removeFromParent(); }
    this.shells.length = 0;
    for (const d of this.debris) d.root.removeFromParent();
    this.debris.length = this.tumbles.length = 0;
    this.model?.dispose();
    this.model = null;
    this.state = 'away';
    this.move = 'none';
    this.tell = false;
    this.cause = null;
    this.frame = HAULER.frame;
    Object.assign(this.hp, HAULER.hp);
    this.broken.clear();
    this.clock = this.turn = this.breakDamage = this.fired = this.swerve = this.swerveLeft = this.list = 0;
    this.rest = 1.6;
    this.gunClock = 2.4;
    this.gunLeft = this.gunSlide = this.bladeDrop = this.leak = this.burst = this.archHits = 0;
    this.heat = 0.35;
    this.smashed = this.archDown = this.vault = false;
  }

  /** The convoy is through the arch. One last run at it, whatever is left. */
  needle(): void {
    if (this.state !== 'hunt' && this.state !== 'stagger' && this.state !== 'breakout') return;
    this.endMove();
    this.state = 'needle';
    this.clock = 0;
    this.archDown = !this.archStands();
    this.ctx.audio?.play?.('vehicle_horn', { position: this.position, volume: 1, pitch: 0.46 });
    if (!this.archDown) {
      this.markerAt.set(NEEDLE_ARCH.x, groundY(NEEDLE_ARCH.x, NEEDLE_ARCH.z) + ARCH_CROWN, NEEDLE_ARCH.z);
      this.mark("SHOOT THE ARCH", this.markerAt);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Being shot
  // ---------------------------------------------------------------------------------------------

  /** The nearest thing on it along a ray, closer than `reach`. */
  raycast(from: THREE.Vector3, dir: THREE.Vector3, reach: number): { part: HaulerPart; distance: number } | null {
    if (!this.fighting || !this.model) return null;
    let best = reach;
    let part: HaulerPart | null = null;
    const { tractor, trailer } = this.model;
    for (const root of [tractor, trailer]) {
      const unit = root === tractor ? 0 : 1;
      _lo.subVectors(from, root.position);
      _q.copy(root.quaternion).invert();
      _lo.applyQuaternion(_q);
      _ld.copy(dir).applyQuaternion(_q);
      for (let i = 0; i < ZONES.length; i++) {
        const z = ZONES[i]!;
        if (z.unit !== unit || !this.open(z.part)) continue;
        const d = boxHit(_lo, _ld, z.at, z.half, best);
        if (d < 0 || d >= best) continue;
        best = d;
        part = z.part;
      }
    }
    if (!part) return null;
    this.hit.part = part;
    this.hit.distance = best;
    return this.hit;
  }
  private readonly hit: { part: HaulerPart; distance: number } = { part: 'hull', distance: 0 };

  /** Whether a round can reach it: it is still there, and nothing covers it. */
  private open(part: HaulerPart): boolean {
    if (part === 'hull' || part === 'tank') return true;
    if (part === 'driver') return this.broken.has('plate') && !this.broken.has('driver');
    return !this.broken.has(part);
  }

  /** World position of a part. */
  partAt(part: HaulerPart, out: THREE.Vector3): THREE.Vector3 {
    const z = ZONES.find(o => o.part === part)!;
    const root = z.unit === 0 ? this.model?.tractor : this.model?.trailer;
    out.copy(z.at);
    return root ? out.applyQuaternion(root.quaternion).add(root.position) : out.add(this.position);
  }

  damage(part: HaulerPart, amount: number, at: THREE.Vector3): boolean {
    if (!this.fighting || !(amount > 0)) return false;
    const { fx, audio, hud } = this.ctx;
    const staggered = this.state === 'stagger';
    if (staggered) amount *= HAULER.staggerBonus;
    if (this.state === 'breakout') amount *= HAULER.breakoutShare;
    if (part === 'grille' && this.broken.has('tank')) amount *= 1.35;
    if (part === 'tank' && this.broken.has('tank')) part = 'hull';
    if (part !== 'hull' && !this.open(part)) part = 'hull';

    const soft = part.startsWith('tyre') || part === 'grille' || part === 'driver' || part === 'gun';
    fx?.sparks?.(at, UP, soft ? 9 : 5, soft ? 0xffc04a : 0xffa860);
    audio?.play?.(soft ? 'vehicle_weak_point' : 'veh_hit_light', { position: at, volume: soft ? 0.6 : 0.5, pitchJitter: 0.1 });

    if (part === 'hull') {
      this.frame -= amount * HAULER.hullShare;
      hud?.hitMarker?.('armor');
    } else {
      const before = this.hp[part];
      this.hp[part] = Math.max(0, before - amount);
      this.frame -= Math.min(before, amount);
      if (this.move === 'charge' && (part.startsWith('tyre') || part === 'grille')) this.breakDamage += amount;
      if (part === 'driver') fx?.bloodHit?.(at, UP, 1);
      hud?.hitMarker?.(this.hp[part] <= 0 ? 'kill' : soft ? 'armorThrough' : 'armor');
      if (this.hp[part] <= 0) this.lose(part, at);
    }
    if (!this.fighting) return true;
    if (this.frame <= 0) this.die('frame');
    else if (this.move === 'charge' && this.breakDamage >= HAULER.chargeBreak) this.breakCharge();
    return true;
  }

  /** A blast near it: two of the things it reaches feel it. */
  blast(center: THREE.Vector3, radius: number, amount: number, not: HaulerPart | null = null): number {
    if (!this.fighting || !this.model) return 0;
    let hits = 0;
    for (const z of ZONES) {
      if (hits >= 2) break;
      if (z.part === not || z.part === 'hull' || !this.open(z.part) || this.hp[z.part] <= 0) continue;
      const root = z.unit === 0 ? this.model.tractor : this.model.trailer;
      _lo.subVectors(center, root.position).applyQuaternion(_q.copy(root.quaternion).invert()).sub(z.at);
      const d = Math.hypot(Math.max(0, Math.abs(_lo.x) - z.half.x), Math.max(0, Math.abs(_lo.y) - z.half.y), Math.max(0, Math.abs(_lo.z) - z.half.z));
      if (d > radius * 0.6) continue;
      hits++;
      this.damage(z.part, amount * (1 - d / radius) * 0.32, center);
      if (!this.fighting) break;
    }
    return hits;
  }

  private lose(part: HaulerPart, at: THREE.Vector3): void {
    if (this.broken.has(part)) return;
    this.broken.add(part);
    const m = this.model!;
    const { fx, audio, camera } = this.ctx;
    this.news.part?.(part);
    this.quarry.patch(HAULER.patch);
    camera?.addTrauma?.(0.16);
    audio?.play?.('plate_destroyed', { position: at, volume: 0.95 });
    if (part.startsWith('tyre')) {
      const i = TYRES.indexOf(part);
      m.tyres[i]!.forEach((t, k) => {
        this.shed(t, t.parent!, i % 2 ? 1 : -1, 5 + k);
        m.rims[i]![k]!.visible = true;
      });
      fx?.explosion?.(at, { radius: 2.4, kind: 'grenade', scale: 0.6 });
      audio?.play?.('explosion_small', { position: at, volume: 0.7, pitch: 1.3 });
      const left = this.tyresLeft;
      this.kick(i % 2 ? 1 : -1, 1.1);
      this.list += (i % 2 ? -1 : 1) * 0.028;
      this.news.say(left > 0 ? `TYRE SHREDDED — ${left} LEFT, IT IS SLOWING` : 'NOT A TYRE LEFT ON IT');
      if (left === 0) this.die('tyres');
      return;
    }
    fx?.explosion?.(at, { radius: 4, kind: 'grenade', scale: 0.9 });
    const text = LABEL[part];
    if (text) this.news.say(text);
    switch (part) {
      case 'plough':
        this.shed(m.plough, m.tractorBody, 1, 6);
        if (this.move === 'plough') {
          // It was carrying the nose. The front axle goes in.
          this.news.say('THE BLADE CAUGHT — ITS NOSE IS IN THE SAND', '#9be88a');
          this.stagger(1.2);
          this.ride.pitch -= 0.16;
        }
        return;
      case 'plate':
        this.shed(m.cabPlate, m.tractorBody, -1, 8);
        return;
      case 'gun':
        m.gunner.root.visible = false;
        fx?.gibBurst?.(at, UP, 18);
        fx?.bloodMist?.(at, 1.4);
        audio?.play?.('gore_splat', { position: at, volume: 0.8 });
        this.shed(m.gun, m.tractorBody, 1, 9);
        this.gunLeft = 0;
        return;
      case 'tubesL':
      case 'tubesR': {
        const i = part === 'tubesL' ? 0 : 1;
        const lit = this.move === 'broadside' && this.side === (i === 0 ? -1 : 1);
        this.shed(m.launchers[i]!, m.trailerBody, i === 0 ? -1 : 1, 6);
        if (lit) {
          // Loaded and lit: they go off in the rack.
          fx?.explosion?.(at, { radius: 7, kind: 'barrel', scale: 1.4 });
          audio?.play?.('explosion_barrel', { position: at, volume: 1 });
          this.news.say('ITS OWN SHELLS WENT OFF IN THE RACK', '#9be88a');
          this.frame -= 900;
          this.stagger();
        }
        return;
      }
      case 'tank':
        m.wounds[0].visible = m.wounds[1].visible = true;
        audio?.play?.('steam_burst', { position: at, volume: 1 });
        return;
      case 'driver':
        m.driver.root.visible = false;
        fx?.gibBurst?.(at, UP, 20);
        this.die('driver');
        return;
      case 'grille':
        this.shed(m.grille, m.tractorBody, 1, 7);
        this.die('engine');
        return;
      default:
    }
  }

  /** Lets go of a piece where it is, and throws it. */
  private shed(piece: THREE.Object3D, _from: THREE.Object3D, side: number, up: number): void {
    const { scene } = this.ctx.render;
    piece.updateWorldMatrix(true, false);
    const root = new THREE.Group();
    piece.getWorldPosition(root.position);
    piece.getWorldQuaternion(root.quaternion);
    scene.add(root);
    piece.removeFromParent();
    piece.position.set(0, 0, 0);
    piece.rotation.set(0, 0, 0);
    root.add(piece);
    if (this.debris.length >= 14) this.debris.shift()!.root.removeFromParent();
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.debris.push({
      root, at: root.position.clone(), age: 0, up: 0, half: DEBRIS_HALF, bounces: 0,
      v: v3(this.velocity.x * 0.7 + c * side * rand(3, 6), up + rand(-1, 1), this.velocity.z * 0.7 - s * side * rand(3, 6)),
      spin: v3(rand(-7, 7), rand(-4, 4), rand(-7, 7)),
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Moves
  // ---------------------------------------------------------------------------------------------

  private get warnings(): CampaignWarnings | null {
    return (this.ctx.enemies as unknown as { aiWorld?: { telegraphs?: CampaignWarnings } } | undefined)?.aiWorld?.telegraphs ?? null;
  }

  private setMarker(off: (() => void) | null): void {
    this.marker?.();
    this.marker = off;
  }

  private mark(text: string, at: THREE.Vector3): void {
    this.setMarker(this.ctx.hud?.follow?.(at, text, '#ff8c42') ?? null);
  }

  private endMove(): void {
    this.move = 'none';
    this.tell = false;
    this.clock = 0;
    this.rest = HAULER.rest * (0.7 + 0.3 * (this.frame / HAULER.frame));
    this.setMarker(null);
  }

  private kick(side: number, strength: number): void {
    this.swerve = side * strength * 3.2;
    this.swerveLeft = 1.3;
  }

  private stagger(extra = 0): void {
    this.endMove();
    this.state = 'stagger';
    this.clock = HAULER.staggerSeconds + extra;
    this.kick(Math.random() < 0.5 ? -1 : 1, 1.5);
    this.ctx.audio?.play?.('metal_groan', { position: this.position, volume: 1 });
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.9, pitch: 0.7 });
    this.partAt('grille', _a);
    this.ctx.fx?.smoke?.(_a, BRINE, 2.4, 1.4);
  }

  private breakCharge(): void {
    this.news.say('CHARGE BROKEN — POUR IT ON', '#9be88a');
    this.stagger();
  }

  /** What it can still do, in the order it does it. */
  private next(): HaulerMove {
    const nearArch = Math.abs(this.quarry.position.z - DESERT_Z.needle) < 55;
    for (let i = 0; i < 3; i++) {
      const move = (['charge', 'broadside', 'plough'] as const)[this.turn++ % 3]!;
      if (move === 'charge' && this.tyresLeft > 1) return move;
      if (move === 'broadside' && !nearArch && !(this.broken.has('tubesL') && this.broken.has('tubesR'))) return move;
      if (move === 'plough' && !this.broken.has('plough')) return move;
    }
    return 'charge';
  }

  begin(move: HaulerMove): void {
    this.move = move;
    this.tell = true;
    this.clock = 0;
    this.fired = 0;
    this.breakDamage = 0;
    const { audio } = this.ctx;
    if (move === 'charge') {
      audio?.play?.('vehicle_horn', { position: this.position, volume: 1, pitch: 0.6 });
      audio?.play?.('titan_charge', { position: this.position, volume: 0.7, pitch: 0.8 });
      this.news.say('IT IS CHARGING — TYRES OR GRILLE!');
      this.mark('BREAK THE CHARGE', this.partAt('grille', this.markerAt));
    } else if (move === 'broadside') {
      // Its port tubes bear when it is on the right of the convoy.
      const wants: -1 | 1 = this.turn % 2 ? 1 : -1;
      this.side = this.broken.has(wants < 0 ? 'tubesL' : 'tubesR') ? (-wants as -1 | 1) : wants;
      audio?.play?.('vehicle_horn', { position: this.position, volume: 0.8, pitch: 0.75 });
      this.news.say('BROADSIDE COMING — HIT THE TUBES!');
      this.mark('TUBES', this.partAt(this.side < 0 ? 'tubesL' : 'tubesR', this.markerAt));
    } else if (move === 'plough') {
      audio?.play?.('metal_groan', { position: this.position, volume: 1, pitch: 1.2 });
      this.news.say('PLOUGH DOWN — SMASH THE BLADE!');
      this.mark('BLADE', this.partAt('plough', this.markerAt));
    }
  }

  /** Where it wants to be this frame: metres behind the convoy, metres to its right, and how hard it pushes to get there. */
  private want = { gap: HAULER.huntGap as number, lat: 0, push: 9 };

  private think(dt: number): void {
    const want = this.want;
    const wounded = 6 - this.tyresLeft;
    want.gap = HAULER.huntGap + wounded * 1.6;
    want.lat = Math.sin(this.s * 0.045) * 4.5;
    want.push = 10 - wounded * 0.8;
    this.clock += this.state === 'stagger' ? -dt : dt;

    if (this.state === 'breakout') {
      want.gap = 30;
      want.push = 13;
      if (this.gap < 36 || this.clock > 5) {
        this.state = 'hunt';
        this.clock = 0;
      }
      return;
    }
    if (this.state === 'stagger') {
      want.gap = 36;
      want.push = 5;
      if (this.clock <= 0) {
        this.state = 'hunt';
        this.clock = 0;
      }
      return;
    }
    if (quarryNear(this.quarry.s, this.archS)) {
      // The arch is coming up. It drops back to take its run at it, and there is room to bring the arch down in between.
      if (this.move !== 'none') this.endMove();
      this.rest = 1;
      want.gap = 46;
      want.lat = 0;
      return;
    }
    if (this.move === 'none') {
      this.rest -= dt;
      if (this.rest <= 0) this.begin(this.next());
      return;
    }
    if (this.move === 'charge') {
      this.partAt('grille', this.markerAt);
      if (this.tell) {
        want.lat = 0;
        want.gap = HAULER.huntGap + 4;
        if (this.clock >= HAULER.chargeTell) {
          this.tell = false;
          this.clock = 0;
        }
      } else {
        want.lat = 0;
        want.gap = HAULER.touchGap - 1;
        want.push = 11.5 - wounded * 1.1;
        if (this.gap <= HAULER.touchGap && Math.abs(this.lat) < 4) this.ram();
        else if (this.clock > HAULER.chargeSeconds + 1.5) this.endMove();
      }
    } else if (this.move === 'broadside') {
      want.lat = -this.side * 14;
      want.gap = -3.5;
      want.push = 13 - wounded * 0.6;
      this.partAt(this.side < 0 ? 'tubesL' : 'tubesR', this.markerAt);
      const level = this.gap < 4 && Math.abs(this.lat - want.lat) < 5;
      // The lamps in the tubes only count down once it bears.
      if (this.tell) {
        if (!level && this.clock > 0.2) this.clock = Math.min(this.clock, 0.2);
        this.fired += dt;
        if (this.clock >= HAULER.tubesTell) {
          this.tell = false;
          this.clock = this.fired = 0;
        } else if (this.fired > 7) this.endMove();
      } else {
        while (this.fired < 4 && this.clock >= this.fired * 0.24) this.tube(this.fired++);
        if (this.clock > 1.5) this.endMove();
      }
    } else {
      this.partAt('plough', this.markerAt);
      want.gap = 20;
      want.lat = 0;
      if (this.tell) {
        if (this.clock >= HAULER.ploughTell) {
          this.tell = false;
          this.clock = 0;
        }
      } else {
        while (this.fired < 5 && this.clock >= this.fired * 0.75) {
          this.fired++;
          for (let i = 0; i < 2; i++) this.throwRock();
        }
        if (this.clock > HAULER.ploughSeconds) this.endMove();
      }
    }
  }

  private ram(): void {
    const { fx, audio, camera } = this.ctx;
    this.partAt('plough', _a);
    fx?.explosion?.(_a, { radius: 3, kind: 'grenade', scale: 0.7 });
    fx?.sparks?.(_a, UP, 40, 0xffc060);
    audio?.play?.('veh_crash_heavy', { position: _a, volume: 1 });
    audio?.play?.('veh_hit_heavy', { volume: 1 });
    camera?.addTrauma?.(0.75);
    this.quarry.hurt(HAULER.ramDamage * (this.broken.has('plough') ? 0.7 : 1), _a, 'brine_hauler_ram');
    this.quarry.shove(0, 1);
    this.endMove();
    this.speed -= 7;
    this.s -= 1.5;
  }

  private free(rock: boolean): Shell | null {
    for (const s of this.shells) if (!s.live && s.rock === rock) return s;
    return null;
  }

  /** Lobs something at where the convoy will be, so it lands on the road beside it as often as on it. */
  private lob(shell: Shell, from: THREE.Vector3, seconds: number, rise: number, scatter: number, damage: number, radius: number): void {
    const { quarry } = this;
    quarry.road(quarry.s + quarry.speed * seconds, _road, _tan);
    shell.from.copy(from);
    shell.to.set(_road.x + rand(-scatter, scatter), 0, _road.z + rand(-scatter, scatter));
    shell.to.y = groundY(shell.to.x, shell.to.z);
    shell.live = shell.mesh.visible = true;
    shell.t = 0;
    shell.seconds = seconds;
    shell.rise = rise;
    shell.damage = damage;
    shell.radius = radius;
    shell.mesh.position.copy(from);
    if (radius > 3) this.warnings?.zone?.(_c.copy(shell.to).addScaledVector(UP, 0.12), radius, seconds, 0xff5a1e);
  }

  private tube(i: number): void {
    const shell = this.free(false);
    const m = this.model;
    if (!shell || !m) return;
    const part = this.side < 0 ? 'tubesL' : 'tubesR';
    if (this.broken.has(part)) return;
    this.partAt(part, _a);
    _b.set(this.quarry.position.x - _a.x, 6, this.quarry.position.z - _a.z).normalize();
    _a.addScaledVector(_b, 0.8);
    this.ctx.fx?.muzzleFlash?.(_a, _b, 'rocket');
    this.ctx.fx?.smoke?.(_a, 0xb9ada0, 1.5, 0.9);
    this.ctx.audio?.play?.('mortar_tube', { position: _a, volume: 1, pitch: 1 + i * 0.05 });
    this.lob(shell, _a, 1.15, 5.5, 3.4, HAULER.tubeDamage, HAULER.tubeRadius);
  }

  private throwRock(): void {
    const shell = this.free(true);
    if (!shell) return;
    this.partAt('plough', _a);
    _a.y += 0.6;
    this.ctx.fx?.smoke?.(_a, SAND, 2.6, 1.1);
    this.ctx.fx?.chips?.(_a, 0xc0a070, 8);
    this.ctx.audio?.play?.('concrete_crumble', { position: _a, volume: 0.6, pitchJitter: 0.15 });
    this.lob(shell, _a, rand(0.85, 1.1), 3.2, 2.7, HAULER.rockDamage, 2.6);
  }

  private flyShells(dt: number): void {
    for (const s of this.shells) {
      if (!s.live) continue;
      s.t += dt / s.seconds;
      const t = Math.min(1, s.t);
      _a.copy(s.mesh.position);
      s.mesh.position.lerpVectors(s.from, s.to, t);
      s.mesh.position.y += 4 * s.rise * t * (1 - t);
      if (s.rock) {
        s.mesh.rotation.x += dt * 7;
        s.mesh.rotation.z += dt * 5;
      } else {
        this.ctx.fx?.tracer?.(_a, s.mesh.position, 'enemy');
        s.mesh.lookAt(_b.copy(s.mesh.position).multiplyScalar(2).sub(_a));
      }
      if (t < 1) continue;
      s.live = s.mesh.visible = false;
      sandNormal(s.to.x, s.to.z, _n);
      const d = Math.hypot(s.to.x - this.quarry.position.x, s.to.z - this.quarry.position.z);
      if (s.rock) {
        this.ctx.fx?.chips?.(s.to, 0xc0a070, 12);
        this.ctx.fx?.smoke?.(s.to, SAND, 1.6, 0.9);
        this.ctx.audio?.play?.('impact_heavy_concrete', { position: s.to, volume: 0.7 });
      } else {
        this.ctx.fx?.explosion?.(s.to, { radius: s.radius, kind: 'grenade', scale: 1, normal: _n });
        this.ctx.audio?.play?.('grenade_explode', { position: s.to, volume: 0.9 });
        this.ctx.camera?.addTrauma?.(clamp(0.4 - d * 0.03, 0, 0.35));
      }
      // The truck is a couple of metres across itself.
      const reach = Math.max(0, d - 1.6);
      if (reach < s.radius) this.quarry.hurt(s.damage * (1 - 0.5 * reach / s.radius), s.to, s.rock ? 'brine_hauler_rock' : 'brine_hauler_shell');
    }
  }

  private workGun(dt: number): void {
    const m = this.model;
    if (!m || this.broken.has('gun')) return;
    this.gunSlide = damp(this.gunSlide, 0, 14, dt);
    m.gunBarrels.position.z = -this.gunSlide;
    m.gun.getWorldPosition(_a);
    _b.copy(this.quarry.position).addScaledVector(UP, 1.6).sub(_a);
    const want = Math.atan2(-_b.x, -_b.z);
    this.gunYaw = dampAngle(this.gunYaw, wrapAngle(want - this.yaw), 6, dt);
    this.gunPitch = damp(this.gunPitch, clamp(Math.atan2(_b.y, Math.hypot(_b.x, _b.z)), -0.4, 0.4), 6, dt);
    m.gun.rotation.set(-this.gunPitch, this.gunYaw, 0, 'YXZ');
    if (this.state !== 'hunt' && this.state !== 'needle') return;
    if (this.gunLeft > 0) {
      this.gunLeft -= dt;
      this.gunNext -= dt;
      const { fx, audio, camera } = this.ctx;
      while (this.gunNext <= 0 && this.gunLeft > 0) {
        this.gunNext += 1 / HAULER.gunRps;
        this.gunSlide = 0.09;
        _b.set(-Math.sin(this.yaw + this.gunYaw) * Math.cos(this.gunPitch), Math.sin(this.gunPitch), -Math.cos(this.yaw + this.gunYaw) * Math.cos(this.gunPitch));
        _a.addScaledVector(_b, 2.1);
        _a.y += 0.67;
        const hits = Math.random() < HAULER.gunHit;
        const r = hits ? 0.7 : 2.6;
        _c.copy(this.quarry.position);
        _c.x += rand(-r, r);
        _c.y += rand(0.6, 2.2);
        _c.z += rand(-r, r);
        fx?.tracer?.(_a, _c, 'enemy');
        fx?.muzzleFlash?.(_a, _b, 'hmg');
        audio?.play?.('hmg_shot', { position: _a, volume: 0.6, pitch: 0.84, pitchJitter: 0.05 });
        // Rounds going past shake the sight as much as the ones that land: that is what the gun is for.
        camera?.addTrauma?.(hits ? 0.07 : 0.035);
        if (hits) this.quarry.hurt(HAULER.gunDamage, _a, 'brine_hauler_gun');
        m.gun.getWorldPosition(_a);
      }
      if (this.gunLeft <= 0) this.gunClock = rand(2.2, 3.2);
      return;
    }
    this.gunClock -= dt;
    if (this.move === 'broadside' || this.gunClock > 0) return;
    this.gunClock = 99;
    this.gunLeft = HAULER.gunSeconds;
    this.gunNext = HAULER.gunTell;
    this.gunLeft += HAULER.gunTell;
    this.warnings?.glint?.(_a, 0xff5030, 1.1, HAULER.gunTell, m.gun);
    this.ctx.audio?.play?.('sniper_charge', { position: _a, volume: 0.6, pitch: 0.8 });
  }

  // ---------------------------------------------------------------------------------------------
  // The arch
  // ---------------------------------------------------------------------------------------------

  private get destruction() {
    return this.ctx.world?.objects?.destruction as unknown as {
      isClusterAlive?(tag: string): boolean;
      getCluster?(tag: string): { nodes?: readonly { state: string; collider?: unknown }[]; center?: THREE.Vector3 } | undefined;
      blast?(at: THREE.Vector3, radius: number, amount: number, source: string): void;
      damageCollider?(c: unknown, amount: number, source: string, at?: THREE.Vector3): boolean;
    } | undefined;
  }

  /** The arch is on this map and has not come down. */
  archStands(): boolean {
    return this.destruction?.isClusterAlive?.('needle.arch') === true;
  }

  /**
   * A round into the arch while the rig is running at it. The arch has its own strength, but however strong the map makes it, this much
   * from the player brings it down: the last shot of the mission may not turn out to be impossible.
   */
  shootArch(at: THREE.Vector3, amount: number): void {
    if (this.state !== 'needle' || this.archDown || Math.abs(at.z - NEEDLE_ARCH.z) > 7 || Math.abs(at.x - NEEDLE_ARCH.x) > NEEDLE_ARCH.span) return;
    this.archHits += amount;
    if (this.archHits >= 700) this.dropArch();
  }

  /** Down, by whatever it takes. */
  dropArch(): void {
    const d = this.destruction;
    if (!d || !this.archStands()) return;
    const y = groundY(NEEDLE_ARCH.x, NEEDLE_ARCH.z);
    for (const at of [[0, ARCH_CROWN], [-1, 7], [1, 7]] as const) {
      _a.set(NEEDLE_ARCH.x + at[0] * (NEEDLE_ARCH.span / 2 + 1), y + at[1], NEEDLE_ARCH.z);
      d.blast?.(_a, 7, 6000, DEMOLITION);
      this.ctx.fx?.explosion?.(_a, { radius: 6, kind: 'barrel', scale: 1.4 });
    }
    // Whatever is still up is told directly.
    const cluster = d.getCluster?.('needle.arch');
    if (this.archStands()) for (const n of cluster?.nodes ?? []) if (n.state === 'intact' && n.collider) d.damageCollider?.(n.collider, 6000, DEMOLITION, _a);
    this.ctx.audio?.play?.('concrete_destroyed', { position: _a, volume: 1 });
    this.ctx.camera?.addTrauma?.(0.6);
  }

  private lastRun(dt: number): void {
    this.clock += dt;
    const { quarry } = this;
    quarry.road(quarry.s, _road, _tan);
    const arch = this.archS;
    const was = this.archDown;
    if (!was && !this.archStands()) {
      this.archDown = true;
      this.setMarker(null);
      this.news.say("THE NEEDLE'S EYE IS COMING DOWN", '#9be88a');
      this.ctx.camera?.addTrauma?.(0.7);
      this.ctx.audio?.play?.('explosion_debris', { position: this.markerAt, volume: 1 });
      if (Math.abs(this.s - arch) < 15) this.die('arch');
      else {
        this.vault = true;
        this.clock = Math.max(this.clock, HAULER.needleRev);
      }
      if (!this.fighting) return;
    }
    const hold = arch - 38;
    let v: number;
    if (this.clock < HAULER.needleRev) v = clamp((hold - this.s) * 0.9, -4, quarry.speed + 9);
    else v = HAULER.needleSpeed;
    this.speed = damp(this.speed, v, 3, dt);
    this.s += this.speed * dt;
    this.lat = damp(this.lat, 0, 2.5, dt);
    if (this.s < arch - 7 && this.clock < 16) return;
    if (this.archDown) this.die(was && this.archHits === 0 && !this.destruction?.getCluster?.('needle.arch') ? 'boiler' : 'arch');
    else {
      // Its stacks take the keystone with them.
      this.dropArch();
      this.partAt('plate', _a);
      this.quarry.hurt(45, _a, 'brine_hauler_arch');
      this.die('arch');
    }
  }

  /** How far along the road the arch is. The convoy tells it once. */
  archS = Infinity;

  // ---------------------------------------------------------------------------------------------
  // Dying
  // ---------------------------------------------------------------------------------------------

  die(cause: HaulerDeath): void {
    if (!this.fighting || !this.model) return;
    this.endMove();
    this.state = 'dying';
    this.cause = cause;
    this.clock = 0;
    this.burst = 0;
    this.frame = 0;
    this.gunLeft = 0;
    this.engine?.stop(0.5);
    this.engine = null;
    for (const s of this.shells) { s.live = false; s.mesh.visible = false; }
    const { fx, audio, camera, render } = this.ctx;
    const { tractor, trailer } = this.model;
    const { velocity: v } = this;
    const side = this.lat >= 0 ? 1 : -1;
    const cx = Math.cos(this.yaw), cz = -Math.sin(this.yaw);
    // How each death throws the two halves: along, up and across, then the spin of each.
    const throws: Record<HaulerDeath, readonly [number, number, number, number, number, number, number, number]> = {
      //        tractor: along up  roll  pitch   trailer: along up  roll  pitch
      driver: [0.8, 4.5, 3.4, -0.4, 0.85, 4, 3, 0.2],
      engine: [0.55, 7.5, 0.5, 2.6, 0.95, 3.4, 1.6, -0.5],
      frame: [0.7, 5, 2.2, 1.2, 0.9, 5, -2.6, 0.4],
      tyres: [0.6, 3.6, 0.6, -2.3, 1, 6.5, 1.2, -1.5],
      arch: [0.12, 1.5, 0.4, -0.7, 0.5, 6, 1, -1.4],
      boiler: [0.5, 8.5, 1.1, 2.4, 0.8, 4.5, -2, 0.6],
    };
    // Coming at a heap of rock at full tilt, it goes up it and over, onto the convoy's side, where it can be seen to die.
    const t = cause === 'arch' && this.vault ? [0.95, 9, 0.7, -1.5, 0.9, 8, 1.3, -1.1] as const : throws[cause];
    const tumble = (root: THREE.Group, i: number, up: number, half: THREE.Vector3): void => {
      const at = v3(0, up, 0).applyQuaternion(root.quaternion).add(root.position);
      this.tumbles.push({
        root, at, up, half, bounces: 0,
        v: v3(v.x * t[i]! + cx * side * 2.5, t[i + 1]!, v.z * t[i]! + cz * side * 2.5),
        spin: v3(t[i + 3]!, rand(-0.5, 0.5), -side * t[i + 2]!),
      });
    };
    tumble(tractor, 0, 1.5, v3(1.4, 1.35, 3.6));
    tumble(trailer, 4, 2.2, v3(1.45, 1.75, 4.6));
    const at = this.partAt(cause === 'driver' ? 'driver' : 'grille', _a);
    fx?.explosion?.(at, { radius: 10, kind: 'barrel', scale: 2 });
    fx?.ring?.(at, UP, 0xffa040, 22);
    fx?.embers?.(at, 36, 5);
    render?.lights?.flash?.(at, 0xff8a30, 140, 70, 0.6);
    audio?.play?.('veh_destroyed', { position: at, volume: 1, pitch: 0.8 });
    audio?.play?.('explosion_tank', { position: at, volume: 1 });
    camera?.addTrauma?.(0.7);
    this.ctx.events?.emit?.('vehicle:destroyed', { kind: 'truck', source: 'jackal_hmg', position: at.clone() });
    this.news.dead(cause);
  }

  private roll(t: Tumble, dt: number): boolean {
    t.v.y -= 15 * dt;
    t.at.addScaledVector(t.v, dt);
    _e.set(t.spin.x * dt, t.spin.y * dt, t.spin.z * dt);
    t.root.quaternion.multiply(_step.setFromEuler(_e));
    // How far its middle can come down to the sand depends on which way up it is.
    const lie = groundY(t.at.x, t.at.z) + lyingHeight(t.root.quaternion, t.half);
    _n.copy(UP).applyQuaternion(t.root.quaternion);
    let landed = false;
    if (t.at.y < lie) {
      t.at.y = lie;
      t.spin.x += settlePitch() * 9 * dt;
      if (t.v.y < -3) {
        landed = true;
        t.bounces++;
        t.v.y *= -0.32;
        t.v.x *= 0.72;
        t.v.z *= 0.72;
        t.spin.multiplyScalar(0.62);
      } else {
        t.v.y = Math.max(0, t.v.y);
        const drag = Math.max(0, 1 - 2.6 * dt);
        t.v.x *= drag;
        t.v.z *= drag;
        t.spin.multiplyScalar(Math.max(0, 1 - 4 * dt));
      }
    }
    t.root.position.copy(t.at).addScaledVector(_n, -t.up);
    return landed;
  }

  private updateDying(dt: number): void {
    this.clock += dt;
    const { fx, audio, camera, render } = this.ctx;
    for (const t of this.tumbles) {
      if (!this.roll(t, dt)) continue;
      _a.set(t.at.x, groundY(t.at.x, t.at.z) + 0.2, t.at.z);
      fx?.explosion?.(_a, { radius: 5, kind: 'barrel', scale: 1.1 });
      for (let i = 0; i < 4; i++) fx?.smoke?.(_b.set(_a.x + rand(-3, 3), _a.y + 0.4, _a.z + rand(-3, 3)), SAND, 3.4, 1.6);
      audio?.play?.('wreck_land', { position: _a, volume: 1, pitch: 0.7 });
      camera?.addTrauma?.(0.35);
    }
    if (this.state === 'dying' && this.clock >= this.burst) {
      // Cooking off, faster, until the tank goes.
      this.burst += lerp(0.42, 0.16, clamp(this.clock / 2.4));
      const t = this.tumbles[this.tumbles.length > 1 && Math.random() < 0.5 ? 1 : 0];
      if (t) {
        _a.set(t.at.x + rand(-2, 2), t.at.y + rand(0, 1.4), t.at.z + rand(-2, 2));
        fx?.explosion?.(_a, { radius: 3.4, kind: 'grenade', scale: 0.9 });
        fx?.sparks?.(_a, UP, 16, 0xffc070);
        audio?.play?.('explosion_small', { position: _a, volume: 0.8 });
      }
      if (this.clock > 2.5) {
        this.state = 'wreck';
        const tank = this.tumbles[1]?.at ?? this.position;
        _a.copy(tank);
        fx?.explosion?.(_a, { radius: 15, kind: 'hellfire', scale: 2.6 });
        fx?.ring?.(_a, UP, 0xffd0a0, 34);
        fx?.embers?.(_a, 60, 9);
        for (let i = 0; i < 8; i++) fx?.smoke?.(_b.set(_a.x + rand(-5, 5), _a.y + rand(0, 4), _a.z + rand(-5, 5)), i % 2 ? BRINE : SOOT, 6, 2.6);
        render?.lights?.flash?.(_a, 0xffa050, 260, 110, 0.9);
        render?.post?.flash?.('#ffd9a8', 0.4, 0.3);
        audio?.play?.('hellfirerocket_explode', { position: _a, volume: 1.2 });
        audio?.play?.('explosion_debris', { position: _a, volume: 1 });
        camera?.addTrauma?.(0.85);
        for (const o of this.tumbles) {
          o.v.y = Math.max(o.v.y, 4);
          o.spin.x += rand(-1, 1);
          const e = fx?.attachEmitter?.(o.root, 'burning', v3(0, 1.4, 0), 40);
          if (e) this.fires.push(e);
        }
      }
    }
    if (this.state === 'wreck') {
      this.smoke -= dt;
      if (this.smoke <= 0) {
        this.smoke = 0.16;
        for (const t of this.tumbles) fx?.smoke?.(_a.set(t.at.x + rand(-1.5, 1.5), t.at.y + 1.2, t.at.z + rand(-1.5, 1.5)), SOOT, 4.2, 2.6);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Every frame
  // ---------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (this.state === 'away' || dt <= 0) return;
    this.flyDebris(dt);
    if (this.dead) {
      this.updateDying(dt);
      return;
    }
    if (this.state === 'needle') this.lastRun(dt);
    else {
      this.think(dt);
      this.drive(dt);
    }
    if (!this.fighting) return;
    this.place(dt);
    this.workGun(dt);
    this.flyShells(dt);
    this.look(dt);
  }

  private drive(dt: number): void {
    const { want, quarry } = this;
    const goal = quarry.s - want.gap;
    const v = quarry.speed + clamp((goal - this.s) * 1.1, -9, want.push);
    this.speed = damp(this.speed, Math.max(2, v), 2.6, dt);
    this.s += this.speed * dt;
    // Whatever else happens, it is behind them or beside them and never on top of them.
    if (Math.abs(this.lat) < 7) this.s = Math.min(this.s, quarry.s - HAULER.touchGap + 0.6);
    let lat = want.lat;
    if (this.swerveLeft > 0) {
      this.swerveLeft -= dt;
      lat += this.swerve * Math.sin(this.swerveLeft * 7) * this.swerveLeft;
    }
    // Pulling level, it goes wide before it goes past.
    const near = clamp((14 - (quarry.s - this.s)) / 8);
    if (this.move === 'broadside' && Math.abs(this.lat) < 9 && near > 0) this.s = Math.min(this.s, quarry.s - 11);
    this.lat += clamp((lat - this.lat) * 1.8, -8.5, 8.5) * dt;
  }

  private place(dt: number): void {
    const { model, position } = this;
    if (!model) return;
    this.quarry.road(this.s, _road, _tan);
    _a.set(_road.x - _tan.z * this.lat, 0, _road.z + _tan.x * this.lat);
    if (_a.z > 90 && this.state !== 'needle') {
      steerClear(_a.x, _a.z, _clear, 0.8);
      _a.x = _clear.x;
      _a.z = _clear.z;
    }
    const px = position.x, pz = position.z;
    if (dt > 0) {
      const k = 1 - Math.exp(-9 * dt);
      position.x += (_a.x - px) * k;
      position.z += (_a.z - pz) * k;
      const dx = position.x - px, dz = position.z - pz;
      this.velocity.set(dx / dt, 0, dz / dt);
      if (dx * dx + dz * dz > 1e-5) this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 4.2, dt);
      this.ride.step(position.x, position.z, this.yaw, dt);
    } else position.set(_a.x, 0, _a.z);
    position.y = this.ride.y;
    this.ride.pose(model.tractor, position.x, position.z, this.yaw);
    const pull = this.move === 'charge' ? (this.tell ? -0.035 : 0.03) : 0;
    const { tractorBody, trailerBody } = model;
    tractorBody.position.y = this.ride.bounce;
    tractorBody.rotation.x = damp(tractorBody.rotation.x, pull, 5, dt);
    tractorBody.rotation.z = damp(tractorBody.rotation.z, this.list + clamp(-this.swerve * this.swerveLeft * 0.03, -0.12, 0.12), 5, dt);

    // The trailer follows its kingpin, and its bogie never slips sideways.
    _b.set(0, 0, HITCH_BACK).applyQuaternion(model.tractor.quaternion).add(model.tractor.position);
    const bx = this.bogie.x - _b.x, bz = this.bogie.z - _b.z;
    const d = Math.hypot(bx, bz) || 1;
    this.bogie.x = _b.x + (bx / d) * HITCH_LENGTH;
    this.bogie.z = _b.z + (bz / d) * HITCH_LENGTH;
    this.trailerYaw = Math.atan2(bx, bz);
    const c = Math.cos(this.trailerYaw), s = Math.sin(this.trailerYaw);
    const left = groundY(this.bogie.x - c * 1.2, this.bogie.z + s * 1.2), right = groundY(this.bogie.x + c * 1.2, this.bogie.z - s * 1.2);
    this.bogie.y = (left + right) / 2;
    model.trailer.position.copy(this.bogie);
    model.trailer.rotation.set(Math.atan2(_b.y - this.bogie.y, HITCH_LENGTH), this.trailerYaw, Math.atan2(right - left, 2.4), 'YXZ');
    this.trailerBounce = damp(this.trailerBounce, this.ride.bounce, 6, dt);
    trailerBody.position.y = this.trailerBounce * 0.7;
    trailerBody.rotation.z = damp(trailerBody.rotation.z, this.list * 1.2, 4, dt);

    const spin = (this.speed / HAULER_WHEEL) * dt;
    for (let i = 0; i < model.tyres.length; i++) {
      for (const r of model.rims[i]!) {
        const hub = r.parent!;
        hub.rotation.order = 'YXZ';
        hub.rotation.x += spin;
        if (i < 2) hub.rotation.y = clamp(wrapAngle(Math.atan2(-_tan.x, -_tan.z) - this.yaw) * 1.4, -0.5, 0.5);
        // A bare rim runs that much lower.
        hub.position.y = damp(hub.position.y, this.broken.has(TYRES[i]!) ? HAULER_WHEEL * 0.62 : HAULER_WHEEL, 9, dt);
      }
    }
    this.engine?.setPosition?.(position);
  }

  private look(dt: number): void {
    const m = this.model!;
    const { fx, audio, camera } = this.ctx;
    if (this.ride.thump > 0) {
      const d = position2d(this.position, this.quarry.position);
      audio?.play?.('veh_landing', { position: this.position, volume: 0.9, pitch: 0.7 });
      camera?.addTrauma?.(clamp(0.2 - d * 0.005, 0, 0.14));
      fx?.smoke?.(_a.copy(this.position).addScaledVector(UP, 0.4), SAND, 3, 1.1);
    }
    // The fire behind the grille is the charge's fuse: dull, then white as it comes.
    const hot = this.move === 'charge' || (this.state === 'needle' && this.clock < HAULER.needleRev + 2);
    this.heat = damp(this.heat, hot ? 1 : this.state === 'stagger' ? 0.1 : 0.35, 4, dt);
    const pulse = hot && this.tell ? 0.75 + 0.25 * Math.sin(this.clock * 26) : 1;
    m.furnace.color.setRGB((0.5 + this.heat * 3.4) * pulse, (0.12 + this.heat * this.heat * 1.7) * pulse, 0.03 + this.heat * this.heat * 0.4 * pulse);
    m.lamps.color.setRGB(1.6 + this.heat * 2, 1.3 + this.heat * 1.4, 0.8 + this.heat * 0.4);
    for (let i = 0; i < 2; i++) {
      const lit = this.move === 'broadside' && this.side === (i === 0 ? -1 : 1);
      const k = lit ? clamp(this.tell ? 0.35 + this.clock / HAULER.tubesTell : 1) * (0.8 + 0.2 * Math.sin(this.clock * 34)) : 0.08;
      m.mouths[i]!.color.setRGB(k * 4, k * 0.9, k * 0.15);
    }
    const down = this.move === 'plough' ? 1 : 0;
    this.bladeDrop = damp(this.bladeDrop, down, down ? 7 : 4, dt);
    if (!this.broken.has('plough')) {
      m.plough.position.y = PLOUGH_CARRY - 0.42 * this.bladeDrop;
      m.plough.rotation.x = 0.12 * this.bladeDrop;
    }

    this.dust -= dt;
    if (this.dust <= 0 && this.speed > 2) {
      this.dust = 0.07;
      for (const side of [-1, 1]) {
        _a.set(side * 1.3, 0.4, rand(-1, 1.6));
        _a.applyQuaternion(m.trailer.quaternion).add(m.trailer.position);
        fx?.smoke?.(_a, SAND, 2.7, 1.3);
      }
      if (this.move === 'plough' && !this.tell) {
        this.partAt('plough', _a);
        fx?.smoke?.(_a, SAND, 3.6, 1);
        fx?.sparks?.(_a, UP, 8, 0xffb060);
      }
      for (let i = 0; i < TYRES.length; i++) if (this.broken.has(TYRES[i]!)) {
        this.partAt(TYRES[i]!, _a).y -= 0.6;
        fx?.sparks?.(_a, UP, 4, 0xffb050);
      }
    }
    this.smoke -= dt;
    if (this.smoke <= 0) {
      this.smoke = hot ? 0.07 : 0.16;
      for (const side of [-1, 1]) {
        _a.set(side * 1.24, 4.85, 1.66).applyQuaternion(m.tractor.quaternion).add(m.tractor.position);
        fx?.smoke?.(_a, SOOT, hot ? 2 : 1.35, 1.1);
        if (hot) fx?.flameLick?.(_a, 0.9, 0.22);
      }
      if (this.frame < HAULER.frame * 0.5 || this.broken.has('tank')) {
        this.partAt('grille', _a).y += 0.6;
        fx?.smoke?.(_a, this.broken.has('tank') ? 0xe6e2da : SOOT, 1.8, 1.2);
      }
    }
    if (this.broken.has('tank')) {
      this.leak -= dt;
      if (this.leak <= 0) {
        this.leak = 0.05;
        for (const side of [-1, 1]) {
          _a.set(side * 1.5, 2.7, -1.25).applyQuaternion(m.trailer.quaternion).add(m.trailer.position);
          _b.set(side * rand(1.5, 4), -1.2, rand(-0.5, 1.4)).applyQuaternion(m.trailer.quaternion).add(_a);
          fx?.smoke?.(_a, BRINE, 1.3, 0.45);
          fx?.smoke?.(_b, BRINE, 1.7, 0.8);
        }
      }
    }
    // Out through the gate, and what was left of it goes too.
    if (!this.smashed && this.position.z > DESERT_Z.wallLine - 7) {
      this.smashed = true;
      this.smashGate();
    }
  }

  private smashGate(): void {
    const { fx, audio, camera } = this.ctx;
    for (const x of [-9.5, 9.5, -5, 5]) {
      _a.set(x, 2.6, DESERT_Z.wallLine);
      this.destruction?.blast?.(_a, 6.5, 2400, DEMOLITION);
      fx?.explosion?.(_a, { radius: 7, kind: 'barrel', scale: 1.3 });
      fx?.smoke?.(_a, SAND, 6, 2.2);
      fx?.chips?.(_a, 0x8e5638, 22);
    }
    audio?.play?.('veh_crash_heavy', { position: _a, volume: 1 });
    audio?.play?.('sheet_metal_destroyed', { position: _a, volume: 1 });
    audio?.play?.('explosion_barrel', { position: _a, volume: 1 });
    camera?.addTrauma?.(0.6);
  }

  private flyDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.age += dt;
      if (this.roll(d, dt)) {
        this.ctx.fx?.smoke?.(d.at, SAND, 1.6, 0.9);
        this.ctx.fx?.sparks?.(d.at, UP, 6, 0xffb060);
      }
      if (d.age < 9) continue;
      d.root.removeFromParent();
      this.debris.splice(i, 1);
    }
  }
}

/** On the last stretch to the arch. */
const quarryNear = (s: number, arch: number): boolean => s > arch - 80;

function position2d(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
