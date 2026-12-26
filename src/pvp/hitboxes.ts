/**
 * ARBITRATION (PVP): the other players on this screen, and what a shot of ours hits on them (docs/proposals/pvp.md 8.4).
 *
 * Up to 63 bodies are drawn. Near weapons use the shared, batched viewmodel assets. At range the silhouettes are instanced.
 *
 *   bodies      the co-op Bailiff, with shared team skins and reduced mesh and animation detail at range.
 *               Only model-free sandboxes use the instanced body parts.
 *   lights      four point lights, made once and left in the scene at nothing (adding a light recompiles every lit shader).
 *               Each frame they go to the four nearest muzzles that are flashing. There is never a fifth.
 *   nameplates  one draw: an instanced quad, names from one atlas, the health bar drawn by the shader.
 *
 * Bodies are placed 100 ms behind the newest snapshot and moved between the two snapshots either side of that moment, so a
 * late or lost one does not show. Past the newest they run on at their last velocity for at most 80 ms, then stand still.
 *
 * `raycastRemotePlayers` is the client's own guess at a hit, for the hitmarker, the sparks and the blood before the server
 * has answered. The server decides (`S2C_HIT_CONFIRM`). The Quick Host's authority (p2pHost.ts) tests against the same
 * shapes with `intersectPlayerHitbox`, so the guess and the ruling agree.
 *
 * Clocks: `update(dt)` only. A player faces -Z at yaw 0, as the camera does.
 */
import * as THREE from 'three';
import { smoothstep, wrapAngle } from '../core/math';
import type { PvpVehicleView } from './vehicles';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { intersectPlayerHitbox, stanceOf, type PvpBodyHit, type PvpStance } from './bodyShapes';
import { heldModel } from '../weapons/heldModel';
import { RemoteMotion, FLASH_SEC } from './remoteMotion';
import type { CharacterLibrary } from '../core/contracts';
import { CoopBody, PlayerSkins } from './coopBody';
import { poseRemote } from './remoteRig';
import { remoteMods } from './remoteKit';
import type { ModId, WeaponId } from '../core/gameplay';
import type { S2CSnapshot } from '../net/pvpWire';
import { PVP_PLAYER_MAX_HP, PVP_PLAYER_MAX_ARMOR, PVP_WEAPON_STATS } from './balance';
import {
  PVP_KILL_FLAG, PVP_MAX_SLOTS, PVP_PLAYER_FLAG, type PvpDamageSourceId, type PvpHitZone, type PvpKillEvent, type PvpPlayerSnapshot,
  type PvpTeam, type PvpWeaponStatId,
} from './types';

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

/** Bodies are drawn this far behind the newest snapshot, so there are two to move between. */
export const PVP_INTERP_DELAY_MS = 100;
/** Past the newest snapshot a body runs on at its last velocity for this long, then waits. */
export const PVP_EXTRAP_MAX_MS = 80;
/**
 * Milliseconds a player may be missing from the snapshots and still be drawn. The dedicated server sends a player further
 * than 90 m off, and the dead, in every other snapshot only (server/sim/world.ts `NEAR_TIER_M`), and a snapshot can be
 * lost: a body is not taken off the screen for either. A player who has really left is gone from the scoreboard too.
 */
export const PVP_ABSENT_GRACE_MS = 600;
/** Everyone but this player. */
export const PVP_MAX_REMOTE = PVP_MAX_SLOTS - 1;
/** The whole muzzle light budget, however many players fire. */
export const PVP_MUZZLE_LIGHTS = 4;
/** A step longer than this between two snapshots is a respawn or a teleport: the body is put there, not slid there. */
const TELEPORT_M = 12;
const TRACK_SIZE = 12;
// Hysteresis keeps runners near the distance threshold from repeatedly cloning and discarding their weapon.
const DETAIL_IN = 35, DETAIL_OUT = 40;
// A firing bit covers 150 ms on both hosts. Stop repeating shots if the snapshot stream dries up.
const FIRING_WINDOW_MS = 150;
const NAMEPLATE_RANGE_M = 90;

/**
 * The sides' colours in the world. Cold bodies: slate steel for the Syndicate, dark charcoal for the Directorate. The only
 * colour on a body is its trim (visor, shoulder stripe, chest line), muted so that blood and fire stay the brightest things.
 */
export const PVP_TEAM_LOOK = {
  /** Free-for-all, and anyone without a side: neutral amber trim. */
  0: { name: 'Open Contract', armor: 0x3d4046, trim: 0xd9962e, css: '#d9962e' },
  /** Team A, the Syndicate: slate steel, muted cyan. */
  1: { name: 'Syndicate', armor: 0x4b5a68, trim: 0x3fb4d6, css: '#38bdf8' },
  /** Team B, the Directorate: dark charcoal, muted crimson. */
  2: { name: 'Directorate', armor: 0x2d3036, trim: 0xc43a52, css: '#f43f5e' },
} as const satisfies Record<PvpTeam, { name: string; armor: number; trim: number; css: string }>;

const F = PVP_PLAYER_FLAG;
const isAkimbo = (id: ModId): boolean => id.endsWith('Akimbo');
/** What a death burst names as its cause before a kill has filled it in. */
const NO_SOURCE: PvpDamageSourceId = 'world';

// ---------------------------------------------------------------------------------------------
// Hit shapes: pure numbers, shared with the Quick Host's authority
// ---------------------------------------------------------------------------------------------

export { intersectPlayerHitbox, stanceOf, type PvpBodyHit, type PvpStance } from './bodyShapes';

// A shell's pellets and a strafing run's row are drawn in one place, balance.ts, which the dedicated server reads too (this
// file needs three.js and the server has none). They are handed on from here for the files that have always found them here.
export { PVP_STRAFE_RUNS, pvpPelletDirs, strafeBlastAt, strafeBlastsDue, type PvpStrafeRun } from './balance';

// ---------------------------------------------------------------------------------------------
// Weapon silhouettes: shared by the bodies here and the pads (pickups.ts)
// ---------------------------------------------------------------------------------------------

export type PvpWeaponShape = 'rifle' | 'shotgun' | 'pistol' | 'heavy' | 'blade';
export const PVP_WEAPON_SHAPES: readonly PvpWeaponShape[] = ['rifle', 'shotgun', 'pistol', 'heavy', 'blade'];

/** The outline a weapon is drawn with in another player's hands and over a pad. */
export function weaponShapeOf(weapon: string | null | undefined): PvpWeaponShape {
  const w = weapon ?? '';
  if (/^(shotgun|thresher|deuce|billhook|mattock)/.test(w)) return 'shotgun';
  if (/^(rivet|judge|ultramag|autoraffica|tacker|sprig)/.test(w)) return 'pistol';
  if (/^(fists|sword|greatsword|knife|crowbar|shovel|baton)/.test(w)) return 'blade';
  if (/^(rocket|quiver|mgl|sabot|howitzer|autocannon|piledriver|buzzsaw|metalstorm|lance|kiln|autoclave|satchel|stakegun|gaff)/.test(w)) return 'heavy';
  return 'rifle';
}

/** Side profiles, x along the barrel and y up, metres. The muzzle is the largest x. */
const WEAPON_PROFILES: Readonly<Record<PvpWeaponShape, readonly (readonly [number, number])[]>> = {
  rifle: [
    [-0.3, -0.02], [-0.3, 0.06], [-0.1, 0.07], [-0.05, 0.09], [0.25, 0.09], [0.25, 0.065], [0.5, 0.065], [0.5, 0.04], [0.25, 0.04],
    [0.22, 0], [0.08, 0], [0.06, -0.14], [0, -0.14], [0, 0], [-0.06, 0], [-0.1, -0.11], [-0.15, -0.11], [-0.13, 0], [-0.2, 0],
  ],
  shotgun: [
    [-0.32, -0.04], [-0.32, 0.05], [-0.1, 0.08], [0.52, 0.08], [0.52, 0.05], [0.5, 0.05], [0.5, 0.02], [0.12, 0.02], [0.12, -0.012],
    [-0.02, -0.012], [-0.02, 0.02], [-0.08, 0.02], [-0.12, -0.1], [-0.17, -0.1], [-0.15, 0],
  ],
  pistol: [[-0.06, 0.05], [0.16, 0.05], [0.16, 0.005], [0.02, 0.005], [0, -0.12], [-0.05, -0.12], [-0.06, 0]],
  heavy: [
    [-0.4, 0], [-0.4, 0.13], [-0.32, 0.15], [0.45, 0.15], [0.5, 0.17], [0.55, 0.17], [0.55, -0.02], [0.5, -0.02], [0.45, 0], [0.1, 0],
    [0.08, -0.12], [0.03, -0.12], [0.03, 0], [-0.12, 0], [-0.15, -0.1], [-0.2, -0.1], [-0.2, 0],
  ],
  blade: [
    [-0.12, -0.015], [-0.12, 0.015], [0.05, 0.02], [0.05, 0.045], [0.07, 0.045], [0.07, 0.022], [0.6, 0.03], [0.82, 0.06], [0.6, -0.005],
    [0.07, -0.012], [0.07, -0.04], [0.05, -0.04], [0.05, -0.015],
  ],
};
const MUZZLE_X: Readonly<Record<PvpWeaponShape, number>> = { rifle: 0.5, shotgun: 0.52, pistol: 0.16, heavy: 0.55, blade: 0.82 };

/** A weapon's bevelled silhouette, its barrel along -Z. The caller owns it and disposes it. */
export function buildWeaponShapeGeometry(kind: PvpWeaponShape): THREE.BufferGeometry {
  const pts = WEAPON_PROFILES[kind];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const depth = kind === 'heavy' ? 0.11 : kind === 'blade' ? 0.014 : 0.042;
  const bevel = kind === 'blade' ? 0.004 : 0.008;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

// ---------------------------------------------------------------------------------------------
// A player's last dozen snapshots
// ---------------------------------------------------------------------------------------------

export interface SampledPose {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  flags: number;
  /** Milliseconds this pose was run on past the newest snapshot (0 when it lies between two). */
  extrapolatedMs: number;
  weaponId?: WeaponId | null;
  meleeKind?: PvpPlayerSnapshot['meleeKind'];
  meleeSeq?: number;
  actionTimeMs?: number;
  /** Lower the old weapon during the buffered approach to a swap. */
  holster?: number;
}

const TAU = Math.PI * 2;
/** From `a` to `b` the short way round. */
const lerpAngle = (a: number, b: number, k: number): number => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return a + d * k;
};

/** A ring of snapshots of one player, by the server's clock. No allocation after it is made. */
export class PoseTrack {
  private readonly t = new Float64Array(TRACK_SIZE);
  private readonly v = new Float32Array(TRACK_SIZE * 8);
  private readonly f = new Uint16Array(TRACK_SIZE);
  private readonly weapons: (WeaponId | null)[] = new Array(TRACK_SIZE);
  private readonly kinds: PvpPlayerSnapshot['meleeKind'][] = new Array(TRACK_SIZE);
  private readonly sequences: (number | undefined)[] = new Array(TRACK_SIZE);
  private head = -1;
  count = 0;

  clear(): void {
    this.head = -1;
    this.count = 0;
  }

  /** The newest snapshot's time, or -1. */
  get newest(): number {
    return this.count ? this.t[this.head] : -1;
  }

  push(timeMs: number, s: PvpPlayerSnapshot): void {
    // A snapshot from before the newest (the unreliable lane reorders) says nothing new.
    if (this.count && timeMs <= this.t[this.head]) return;
    this.head = (this.head + 1) % TRACK_SIZE;
    if (this.count < TRACK_SIZE) this.count++;
    const i = this.head, o = i * 8;
    this.t[i] = timeMs;
    this.v[o] = s.pos[0]; this.v[o + 1] = s.pos[1]; this.v[o + 2] = s.pos[2];
    this.v[o + 3] = s.vel[0]; this.v[o + 4] = s.vel[1]; this.v[o + 5] = s.vel[2];
    this.v[o + 6] = s.yaw; this.v[o + 7] = s.pitch;
    this.f[i] = s.flags;
    this.weapons[i] = s.weaponId;
    this.kinds[i] = s.meleeKind;
    this.sequences[i] = s.meleeSeq;
  }

  // Keep the weapon, action and firing bit on exactly the same frame, including through swaps.
  private discrete(i: number, timeMs: number, out: SampledPose): void {
    out.flags = this.f[i];
    out.weaponId = this.weapons[i];
    out.meleeKind = this.kinds[i];
    out.meleeSeq = this.sequences[i];
    out.actionTimeMs = this.t[i];
    out.holster = 0;
    // Discrete changes happen half way between the two samples. Use the interpolation delay as the wind-down.
    while (i !== this.head) {
      const next = (i + 1) % TRACK_SIZE;
      const untilSwap = (this.t[i] + this.t[next]) * 0.5 - timeMs;
      if (untilSwap > 85) break;
      if (this.weapons[next] !== out.weaponId) {
        out.holster = 1 - Math.max(0, untilSwap) / 85;
        break;
      }
      i = next;
    }
  }

  /** The pose at `timeMs` on the server's clock. False if there is no snapshot yet. */
  sample(timeMs: number, out: SampledPose): boolean {
    if (!this.count) return false;
    const v = this.v;
    let j = this.head;
    if (timeMs >= this.t[j]) {
      const o = j * 8;
      const ms = Math.min(PVP_EXTRAP_MAX_MS, timeMs - this.t[j]);
      const s = ms / 1000;
      out.x = v[o] + v[o + 3] * s; out.y = v[o + 1] + v[o + 4] * s; out.z = v[o + 2] + v[o + 5] * s;
      out.vx = v[o + 3]; out.vy = v[o + 4]; out.vz = v[o + 5];
      out.yaw = v[o + 6]; out.pitch = v[o + 7]; this.discrete(j, timeMs, out);
      out.extrapolatedMs = ms;
      return true;
    }
    // Back from the newest to the first one at or before the moment.
    let i = j;
    for (let n = 1; n < this.count; n++) {
      i = (j - 1 + TRACK_SIZE) % TRACK_SIZE;
      if (this.t[i] <= timeMs) break;
      j = i;
    }
    const a = i * 8, b = j * 8;
    out.extrapolatedMs = 0;
    const span = this.t[j] - this.t[i];
    const far = Math.abs(v[b] - v[a]) + Math.abs(v[b + 1] - v[a + 1]) + Math.abs(v[b + 2] - v[a + 2]) > TELEPORT_M;
    if (i === j || span <= 0 || this.t[i] > timeMs || far) {
      // Older than everything kept, or a jump: the nearer snapshot as it is.
      const o = far && timeMs - this.t[i] < span / 2 ? a : b;
      out.x = v[o]; out.y = v[o + 1]; out.z = v[o + 2];
      out.vx = v[o + 3]; out.vy = v[o + 4]; out.vz = v[o + 5];
      out.yaw = v[o + 6]; out.pitch = v[o + 7]; this.discrete(o / 8, timeMs, out);
      return true;
    }
    const k = (timeMs - this.t[i]) / span;
    out.x = v[a] + (v[b] - v[a]) * k; out.y = v[a + 1] + (v[b + 1] - v[a + 1]) * k; out.z = v[a + 2] + (v[b + 2] - v[a + 2]) * k;
    out.vx = v[a + 3] + (v[b + 3] - v[a + 3]) * k; out.vy = v[a + 4] + (v[b + 4] - v[a + 4]) * k; out.vz = v[a + 5] + (v[b + 5] - v[a + 5]) * k;
    out.yaw = lerpAngle(v[a + 6], v[b + 6], k);
    out.pitch = v[a + 7] + (v[b + 7] - v[a + 7]) * k;
    // What the body is doing is whatever the nearer snapshot says: a flag is not a thing to blend.
    this.discrete(k < 0.5 ? i : j, timeMs, out);
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// One other player
// ---------------------------------------------------------------------------------------------

export class RemotePvpPlayer {
  team: PvpTeam = 0;
  name = '';
  /** Where the body is drawn now: the feet. */
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** `PVP_PLAYER_FLAG` bits, as drawn. */
  flags = 0;
  hp = 0;
  armor = 0;
  weaponId: WeaponId | null = null;
  vehicleSlot = -1;
  readonly climbedFrom = new THREE.Vector3();
  bot = false;
  /** In a recent snapshot: the newest, or one within `PVP_ABSENT_GRACE_MS` of it (a far player is in every other one). */
  present = false;
  alive = false;
  /** Drawn this frame: present, alive, on foot and with a pose. A dead player's body is the gore system's. */
  visible = false;
  /** The side's two shared materials this body is drawn with. Never cloned: every player of a side holds the same two. */
  materials: PvpTeamMaterials;
  /** The server's clock, milliseconds, until which this enemy is shown through walls (a Sonar ping). */
  spottedUntilMs = 0;
  /** Seen by this screen's rules right now: a teammate, or an enemy that is spotted and not jammed. */
  tagged = false;
  readonly track = new PoseTrack();
  readonly muzzlePoint = new THREE.Vector3();
  muzzle(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.muzzlePoint); }
  readonly motion = new RemoteMotion();
  /** @internal */ avatar?: CoopBody;
  /** @internal */ held: ReturnType<typeof heldModel> = null;
  /** @internal */ heldLeft: ReturnType<typeof heldModel> = null;
  /** @internal */ modelId: WeaponId | null = null;
  /** @internal */ modelMods?: readonly ModId[];

  releaseBody(): void {
    this.avatar?.release();
    this.avatar = undefined;
    this.releaseWeapon();
  }

  releaseWeapon(): void {
    this.held?.root.removeFromParent();
    this.heldLeft?.root.removeFromParent();
    this.heldLeft = this.held = null;
    this.modelId = null;
    this.modelMods = undefined;
  }
  /** @internal A kill hid this body: snapshots up to this tick cannot bring it back. */
  deadThroughTick = -1;
  /** @internal */ lastSeenTick = -1;
  /** @internal The server's clock at the newest snapshot that held this player. */
  lastSeenMs = -1e9;

  constructor(readonly slot: number, materials: PvpTeamMaterials) {
    this.materials = materials;
  }

  get jammed(): boolean { return (this.flags & F.jammed) !== 0; }
  get carrier(): boolean { return (this.flags & F.carrier) !== 0; }
  get stance(): PvpStance { return stanceOf(this.flags); }
}

export interface PvpTeamMaterials {
  readonly armor: THREE.MeshStandardMaterial;
  readonly trim: THREE.MeshStandardMaterial;
}

/** What the gore system is handed when another player dies: where, which way, how hard. */
export interface PvpDeathBurst {
  slot: number;
  team: PvpTeam;
  /** The feet of the body, exactly where the server says it died. */
  position: THREE.Vector3;
  /** The shot's direction, a unit vector. */
  direction: THREE.Vector3;
  /** `direction` times the throw, metres a second for a ragdoll's root. */
  impulse: THREE.Vector3;
  zone: PvpHitZone;
  headshot: boolean;
  sever: boolean;
  gib: boolean;
  source: PvpDamageSourceId;
  /** What they held, to drop beside the body. */
  weaponId: WeaponId | null;
  yaw: number;
  kill: PvpKillEvent;
}

export interface PvpRemoteHit {
  slot: number;
  zone: PvpHitZone;
  /** Where on the body, world space. The same vector every call: copy it to keep it. */
  point: THREE.Vector3;
  dist: number;
}

export interface RemotePlayerManagerOptions {
  vehicle?(id: number): PvpVehicleView | null | undefined;
  /** Optional so headless clients and sandboxes still work without loaded models. */
  viewmodel?: unknown;
  characters?: CharacterLibrary;
  /** This client's own slot: it is never drawn and never hit. */
  localSlot?: number;
  /** A remote player died: the body is hidden here and this draws the ragdoll and the gore in its place. */
  onDeath?: (burst: PvpDeathBurst) => void;
  /** A remote player's gun went off (from the snapshot's firing flag, at the gun's own rate): for the sound and a tracer. */
  onShot?: (player: RemotePvpPlayer, muzzle: THREE.Vector3, dir: THREE.Vector3) => void;
  /** Where nameplates are drawn from. Default: a canvas, where the page has one. */
  createCanvas?: () => HTMLCanvasElement | null;
}

/** How hard a body is thrown, metres a second, by what killed it. */
function throwOf(kill: PvpKillEvent): number {
  if (kill.flags & PVP_KILL_FLAG.gib) return 16;
  const stats = (PVP_WEAPON_STATS as Partial<Record<string, { splashRadius: number; instakill: boolean; pelletCount: number }>>)[kill.source as PvpWeaponStatId];
  if (stats?.instakill) return 14;
  if (stats && stats.splashRadius > 0) return 12;
  if (stats && stats.pelletCount > 1) return 9;
  if (kill.flags & PVP_KILL_FLAG.melee) return 7;
  return kill.flags & PVP_KILL_FLAG.headshot ? 4.5 : 6;
}

// ---------------------------------------------------------------------------------------------
// The body's parts
// ---------------------------------------------------------------------------------------------

const lathe = (profile: readonly (readonly [number, number])[], segments: number): THREE.BufferGeometry =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** A bevelled plate: a front-view outline pushed through `depth`, centred on z. */
function plate(outline: readonly (readonly [number, number])[], depth: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], outline[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

// Bake seams, straps and plates into the existing team instances. Tint is a linear multiplier on team steel.
function layered(...pieces: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  const parts = pieces.map(([source, tone]) => {
    const g = source.index && pieces.length > 1 ? source.toNonIndexed() : source;
    const tint = new Float32Array(g.getAttribute('position').count * 3).fill(tone);
    g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    return g;
  });
  return parts.length === 1 ? parts[0]! : mergeGeometries(parts, false)!;
}

const TORSO = 0.44;

function buildPartGeometries() {
  // Chest plate: wide at the shoulders, drawn in at the waist. The origin is the waist.
  const torso = plate([[-0.17, 0], [-0.25, 0.3], [-0.23, TORSO], [-0.08, TORSO + 0.04], [0.08, TORSO + 0.04], [0.23, TORSO], [0.25, 0.3], [0.17, 0]], 0.17, 0.035);
  // Hips: the origin is the hip line, the plate hangs below it.
  const pelvis = plate([[-0.17, 0.03], [-0.19, -0.1], [-0.1, -0.2], [0.1, -0.2], [0.19, -0.1], [0.17, 0.03]], 0.15, 0.03);
  // Helmet: a neck ring, a flared collar, a dome. The origin is the base of the neck; the head's middle is 0.17 above it.
  const helmet = lathe([[0.001, -0.02], [0.07, -0.02], [0.075, 0.03], [0.13, 0.05], [0.165, 0.13], [0.17, 0.2], [0.15, 0.28], [0.1, 0.33], [0.001, 0.345]], 12);
  // The visor: a thin band round the front of the helmet. The one place a side's colour shines.
  const visor = new THREE.TorusGeometry(0.165, 0.02, 4, 10, 1.9);
  visor.rotateZ(-Math.PI / 2 - 0.95);
  visor.rotateX(Math.PI / 2);
  visor.scale(1, 1.5, 1);
  visor.translate(0, 0.2, 0);
  // Limbs hang down -Y from the joint and are one metre long: an instance stretches them to the bone's length.
  const limbUpper = lathe([[0.001, 0.03], [0.07, 0.01], [0.084, -0.14], [0.072, -0.78], [0.058, -0.98], [0.001, -1.01]], 8);
  const limbLower = lathe([[0.001, 0.02], [0.058, 0], [0.068, -0.2], [0.05, -0.8], [0.062, -0.9], [0.064, -0.99], [0.001, -1.0]], 8);
  // Round caps keep the bent joints closed. The boot pivots at the ankle and the glove at the palm contact.
  const joint = new THREE.SphereGeometry(0.063, 8, 5);
  const glove = lathe([[0.001, 0.073], [0.049, 0.067], [0.064, 0.036], [0.069, -0.04], [0.052, -0.066], [0.001, -0.07]], 8);
  glove.scale(1, 1, 0.84);
  const boot = plate([[-0.067, -0.078], [-0.068, 0.023], [-0.04, 0.057], [0.045, 0.055],
    [0.079, -0.005], [0.175, -0.023], [0.192, -0.056], [0.179, -0.078]], 0.106, 0.016);
  boot.rotateY(Math.PI / 2);
  // Shoulder guard: a shallow dome over the joint.
  const pad = new THREE.SphereGeometry(0.115, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  pad.scale(1.05, 0.8, 1.25);
  // The stripe across it.
  const stripe = new THREE.TorusGeometry(0.118, 0.012, 4, 8, Math.PI);
  stripe.scale(1.05, 0.8, 1);
  // The chest line.
  const chest = new THREE.CapsuleGeometry(0.011, 0.2, 2, 6);
  chest.rotateZ(Math.PI / 2);
  // Recess the visor between the brow and a separate jaw guard. A comms unit sits behind each temple.
  const shellTop = lathe([[0.17, 0.239], [0.177, 0.25], [0.146, 0.308], [0.092, 0.343], [0.001, 0.354]], 12);
  const jaw = plate([[-0.109, 0.138], [-0.065, 0.062], [0.065, 0.062], [0.109, 0.138]], 0.046, 0.009).translate(0, 0, -0.124);
  const comms = lathe([[0.055, -0.183], [0.071, -0.172], [0.071, 0.172], [0.055, 0.183]], 8)
    .rotateZ(Math.PI / 2).translate(0, 0.174, 0.009);
  const inset = new THREE.CylinderGeometry(0.046, 0.046, 0.367, 8).rotateZ(Math.PI / 2).translate(0, 0.174, 0.009);
  const vest = plate([[-0.217, 0.34], [-0.16, 0.17], [0, 0.124], [0.16, 0.17], [0.217, 0.34],
    [0.136, 0.404], [0, 0.37], [-0.136, 0.404]], 0.026, 0.012);
  const webbing = plate([[-0.209, 0.012], [-0.196, -0.052], [0.196, -0.052], [0.209, 0.012]], 0.229, 0.008);
  const buckle = plate([[-0.05, 0.008], [-0.042, -0.049], [0.042, -0.049], [0.05, 0.008]], 0.022, 0.006).translate(0, 0, -0.124);
  const sleeve = lathe([[0.081, -0.17], [0.089, -0.21], [0.081, -0.56], [0.073, -0.59]], 8);
  const bracer = lathe([[0.063, -0.1], [0.077, -0.17], [0.065, -0.67], [0.055, -0.72]], 8);
  const cuff = lathe([[0.062, -0.82], [0.069, -0.84], [0.069, -0.94], [0.062, -0.96]], 8);
  return {
    torso: layered([torso, 0.66], [vest.clone().translate(0, 0, 0.118), 1.7], [vest.translate(0, 0, -0.118), 2.2]),
    pelvis: layered([pelvis, 0.61], [webbing, 1.45], [buckle, 3.1]),
    helmet: layered([helmet, 0.46], [shellTop, 2.4], [jaw, 1.65], [comms, 2.2], [inset, 0.52]),
    limbUpper: layered([limbUpper, 0.54], [sleeve, 1.72]),
    limbLower: layered([limbLower, 0.5], [bracer, 2.1], [cuff, 1.38]),
    joint: layered([joint, 0.32]), glove: layered([glove, 1.28]), boot: layered([boot, 0.75]), pad: layered([pad, 2.6]),
    visor, stripe, chest,
  };
}

function buildEffects() {
  // A Jump Jet's flame, point down.
  const flame = new THREE.ConeGeometry(0.06, 0.55, 6, 1, true);
  flame.rotateX(Math.PI);
  flame.translate(0, -0.275, 0);
  // The spawn shield: a shell round the whole body.
  const shell = new THREE.CapsuleGeometry(0.52, 0.95, 4, 10);
  // The flag carrier's beacon: a thin column, one metre tall, stretched by the instance.
  const beacon = new THREE.CylinderGeometry(0.025, 0.045, 1, 6, 1, true);
  beacon.translate(0, 0.5, 0);
  return { flame, shell, beacon };
}
const ARMOR_PARTS = ['pelvis', 'torso', 'helmet', 'limbUpper', 'limbLower', 'joint', 'glove', 'boot', 'pad'] as const;
const TRIM_PARTS = ['visor', 'stripe', 'chest'] as const;
const ALL_PARTS = [...ARMOR_PARTS, ...TRIM_PARTS];
type ArmorPart = (typeof ARMOR_PARTS)[number];
type TrimPart = (typeof TRIM_PARTS)[number];
/** Instances of each part one body uses. */
const PER_BODY: Readonly<Record<ArmorPart | TrimPart, number>> = { pelvis: 1, torso: 1, helmet: 1, limbUpper: 4, limbLower: 4, joint: 4, glove: 2, boot: 2, pad: 2, visor: 1, stripe: 2, chest: 1 };

interface TeamSet {
  materials: PvpTeamMaterials;
  meshes?: Record<ArmorPart | TrimPart, THREE.InstancedMesh>;
  /** Bodies written this frame. */
  bodies: number;
}

// ---------------------------------------------------------------------------------------------
// Nameplates: one draw for all of them
// ---------------------------------------------------------------------------------------------

const ATLAS_COLS = 4, ATLAS_ROWS = 16, CELL_W = 256, CELL_H = 32;

const PLATE_VERT = /* glsl */ `
attribute vec3 aAnchor;
attribute vec4 aInfo;
attribute vec3 aTint;
varying vec2 vUv;
varying vec4 vInfo;
varying vec3 vTint;
void main() {
  vUv = uv;
  vInfo = aInfo;
  vTint = aTint;
  vec4 mv = viewMatrix * vec4(aAnchor, 1.0);
  // The same size on screen from 14 m out, so a name can be read across a map.
  float s = max(1.0, -mv.z / 14.0);
  mv.xy += position.xy * s;
  gl_Position = projectionMatrix * mv;
}`;
const PLATE_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uCells;
varying vec2 vUv;
varying vec4 vInfo;
varying vec3 vTint;
void main() {
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (vUv.y > 0.36) {
    float cx = mod(vInfo.x, uCells.x);
    float cy = floor(vInfo.x / uCells.x);
    float t = (vUv.y - 0.36) / 0.64;
    vec2 m = texture2D(uAtlas, vec2((cx + vUv.x) / uCells.x, 1.0 - (cy + 1.0 - t) / uCells.y)).rg;
    col = vTint * m.r;
    a = m.g;
  } else if (vUv.y > 0.06 && vUv.y < 0.22 && vUv.x > 0.2 && vUv.x < 0.8) {
    float x = (vUv.x - 0.2) / 0.6;
    col = x < vInfo.y ? vTint : vec3(0.03, 0.04, 0.05);
    a = 0.92;
  } else if (vUv.y > 0.24 && vUv.y < 0.3 && vUv.x > 0.2 && vUv.x < 0.8 && vInfo.z > 0.0) {
    float x = (vUv.x - 0.2) / 0.6;
    if (x < vInfo.z) { col = vec3(0.78, 0.86, 0.92); a = 0.9; }
  }
  a *= vInfo.w;
  if (a < 0.02) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

class Nameplates {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly texture: THREE.Texture;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly anchor: THREE.InstancedBufferAttribute;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly drawn: string[] = [];
  count = 0;

  constructor(createCanvas: (() => HTMLCanvasElement | null) | undefined) {
    let canvas: HTMLCanvasElement | null = null;
    let g: CanvasRenderingContext2D | null = null;
    try {
      canvas = createCanvas ? createCanvas() : typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (canvas) {
        canvas.width = ATLAS_COLS * CELL_W;
        canvas.height = ATLAS_ROWS * CELL_H;
        g = canvas.getContext('2d');
      }
    } catch {
      g = null;
    }
    this.canvas = g ? canvas : null;
    this.g = g;
    if (g && canvas) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, canvas.width, canvas.height);
      this.texture = new THREE.CanvasTexture(canvas);
    } else {
      // No canvas (a headless run): plates still carry the health bar, which the shader draws.
      this.texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      this.texture.needsUpdate = true;
    }
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    const quad = new THREE.PlaneGeometry(0.96, 0.25);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('uv', quad.getAttribute('uv'));
    this.anchor = new THREE.InstancedBufferAttribute(new Float32Array(PVP_MAX_REMOTE * 3), 3);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(PVP_MAX_REMOTE * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(PVP_MAX_REMOTE * 3), 3);
    for (const a of [this.anchor, this.info, this.tint]) a.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aAnchor', this.anchor);
    this.geometry.setAttribute('aInfo', this.info);
    this.geometry.setAttribute('aTint', this.tint);
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      vertexShader: PLATE_VERT, fragmentShader: PLATE_FRAG,
      uniforms: { uAtlas: { value: this.texture }, uCells: { value: new THREE.Vector2(ATLAS_COLS, ATLAS_ROWS) } },
      transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'pvp-nameplates';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 900;
    this.mesh.visible = false;
  }

  /** Draws a slot's name into its cell, once a name. */
  name(slot: number, text: string): void {
    if (this.drawn[slot] === text) return;
    this.drawn[slot] = text;
    const g = this.g;
    if (!g) return;
    const x = (slot % ATLAS_COLS) * CELL_W, y = Math.floor(slot / ATLAS_COLS) * CELL_H;
    g.fillStyle = '#000';
    g.fillRect(x, y, CELL_W, CELL_H);
    g.save();
    g.beginPath();
    g.rect(x, y, CELL_W, CELL_H);
    g.clip();
    g.font = "800 22px 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, Menlo, monospace";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Red is the letters, green the letters and a dark edge round them: the shader tints one and darkens the other.
    g.lineJoin = 'round';
    g.lineWidth = 5;
    g.strokeStyle = '#00ff00';
    g.strokeText(text.toUpperCase().slice(0, 16), x + CELL_W / 2, y + CELL_H / 2 + 1);
    g.fillStyle = '#ffff00';
    g.fillText(text.toUpperCase().slice(0, 16), x + CELL_W / 2, y + CELL_H / 2 + 1);
    g.restore();
    this.texture.needsUpdate = true;
  }

  begin(): void {
    this.count = 0;
  }

  add(slot: number, x: number, y: number, z: number, hp: number, armor: number, alpha: number, color: THREE.Color): void {
    const i = this.count++;
    this.anchor.setXYZ(i, x, y, z);
    this.info.setXYZW(i, slot, hp, armor, alpha);
    this.tint.setXYZ(i, color.r, color.g, color.b);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.anchor.needsUpdate = this.info.needsUpdate = this.tint.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    void this.canvas;
  }
}

// ---------------------------------------------------------------------------------------------
// The manager
// ---------------------------------------------------------------------------------------------

const _weapon = new THREE.Matrix4(), _leftWeapon = new THREE.Matrix4();
const _chest = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _one = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _color = new THREE.Color();
const _pose: SampledPose = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, flags: 0, extrapolatedMs: 0 };
const _hit: PvpBodyHit = { zone: 'torso', dist: 0 };

/** `out` = `parent` x translate x rotate (yaw, then pitch, then roll). No scale: children hang off it. */
function joint(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  return out.compose(_p, _q, _one).premultiply(parent);
}

export class RemotePlayerManager {
  /** Every slot's record, made on first sight and kept: a player who leaves and returns takes theirs back. */
  readonly players = new Map<number, RemotePvpPlayer>();
  /** The four muzzle lights. Always four, always in the scene. */
  readonly lights: THREE.PointLight[] = [];
  /** Everything this manager draws hangs off this. */
  readonly root = new THREE.Group();
  localSlot: number;
  localTeam: PvpTeam = 0;
  ffa = false;
  /** This side has a Recon Drone up: every enemy that is not jammed is shown. */
  reconActive = false;
  /** The server's clock as this screen reckons it, milliseconds. Bodies are drawn `PVP_INTERP_DELAY_MS` behind it. */
  serverTimeMs = 0;

  private readonly viewmodel?: unknown;
  private readonly characters?: CharacterLibrary;
  private readonly skins = new PlayerSkins();
  private readonly geo = buildEffects();
  private readonly parts?: ReturnType<typeof buildPartGeometries>;
  private readonly weaponGeo: THREE.BufferGeometry[] = [];
  private readonly teams: Record<PvpTeam, TeamSet>;
  private readonly weapons: THREE.InstancedMesh[] = [];
  private readonly weaponCount = [0, 0, 0, 0, 0];
  private readonly gunMaterial: THREE.MeshStandardMaterial;
  private readonly glowMaterial: THREE.MeshBasicMaterial;
  private readonly shieldMaterial: THREE.MeshBasicMaterial;
  private readonly beaconMaterial: THREE.MeshBasicMaterial;
  private readonly flames: THREE.InstancedMesh;
  private readonly shields: THREE.InstancedMesh;
  private readonly beacons: THREE.InstancedMesh;
  private readonly plates: Nameplates;
  private readonly vehicle: RemotePlayerManagerOptions['vehicle'];
  private readonly onDeath: RemotePlayerManagerOptions['onDeath'];
  private readonly onShot: RemotePlayerManagerOptions['onShot'];
  private readonly hit: PvpRemoteHit = { slot: -1, zone: 'torso', point: new THREE.Vector3(), dist: 0 };
  private readonly burst: PvpDeathBurst;
  private readonly nearest: (RemotePvpPlayer | null)[] = [null, null, null, null];
  private readonly nearestD = [0, 0, 0, 0];
  private clockSet = false;
  private latestTick = -1;
  private time = 0;
  private disposed = false;

  constructor(readonly scene: THREE.Scene, options: RemotePlayerManagerOptions = {}) {
    this.vehicle = options.vehicle;
    this.viewmodel = options.viewmodel;
    // Model-free test scenes and standalone sandboxes have no character library.
    this.characters = options.characters && 'sockets' in options.characters ? options.characters : undefined;
    this.localSlot = options.localSlot ?? -1;
    this.onDeath = options.onDeath;
    this.onShot = options.onShot;
    this.root.name = 'pvp-remote-players';
    const parts = this.parts = this.characters ? undefined : buildPartGeometries();

    const set = (team: PvpTeam): TeamSet => {
      const look = PVP_TEAM_LOOK[team];
      // Barely metal: with no sky to reflect, a metal this dark is a black hole, and the body's form is lost.
      const armor = new THREE.MeshStandardMaterial({ color: look.armor, vertexColors: true, roughness: 0.63, metalness: 0.18 });
      armor.name = `pvp-armor-${team}`;
      // The trim is lit from inside, a little: it has to read at a hundred metres without becoming a lamp.
      const trim = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.4, metalness: 0.1, emissive: look.trim, emissiveIntensity: 0.55 });
      trim.name = `pvp-trim-${team}`;
      if (!parts) return { materials: { armor, trim }, bodies: 0 };
      const meshes = {} as NonNullable<TeamSet['meshes']>;
      for (const part of ARMOR_PARTS) meshes[part] = this.instanced(parts[part], armor, PVP_MAX_REMOTE * PER_BODY[part], `pvp-${part}-${team}`);
      for (const part of TRIM_PARTS) meshes[part] = this.instanced(parts[part], trim, PVP_MAX_REMOTE * PER_BODY[part], `pvp-${part}-${team}`);
      return { materials: { armor, trim }, meshes, bodies: 0 };
    };
    this.teams = { 0: set(0), 1: set(1), 2: set(2) };

    this.gunMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.42, metalness: 0.3 });
    this.gunMaterial.name = 'pvp-gunmetal';
    for (const kind of PVP_WEAPON_SHAPES) {
      const geo = buildWeaponShapeGeometry(kind);
      this.weaponGeo.push(geo);
      this.weapons.push(this.instanced(geo, this.gunMaterial, PVP_MAX_REMOTE * 2, `pvp-weapon-${kind}`));
    }
    // Jet exhaust. Muzzle gas is rendered by the engine through onShot.
    this.glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.shieldMaterial = new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
    this.beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flames = this.instanced(this.geo.flame, this.glowMaterial, PVP_MAX_REMOTE * 2, 'pvp-jets');
    this.shields = this.instanced(this.geo.shell, this.shieldMaterial, PVP_MAX_REMOTE, 'pvp-spawn-shields');
    this.beacons = this.instanced(this.geo.beacon, this.beaconMaterial, PVP_MAX_REMOTE, 'pvp-carrier-beacons');
    this.beacons.setColorAt(0, _color.set(0xffffff));

    this.plates = new Nameplates(options.createCanvas);
    this.root.add(this.plates.mesh);

    for (let i = 0; i < PVP_MUZZLE_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 14, 2);
      light.name = `pvp-muzzle-light-${i}`;
      this.lights.push(light);
      this.root.add(light);
    }
    this.burst = {
      slot: -1, team: 0, position: new THREE.Vector3(), direction: new THREE.Vector3(), impulse: new THREE.Vector3(), zone: 'torso',
      headshot: false, sever: false, gib: false, source: NO_SOURCE, weaponId: null, yaw: 0,
      kill: { killer: 255, victim: 0, assist: 255, source: NO_SOURCE, zone: 'torso', flags: 0, pos: [0, 0, 0], dir: [0, 0, 0] },
    };
    scene.add(this.root);
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    // Instances are all over the map: the mesh's own bounds would cull them wrongly.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(mesh);
    return mesh;
  }

  // ---- who is who ----

  /** This client's own slot and side. In a free-for-all every other player is an enemy and wears the neutral trim. */
  setLocal(slot: number, team: PvpTeam, ffa: boolean): void {
    this.localSlot = slot;
    this.localTeam = team;
    this.ffa = ffa;
    const mine = this.players.get(slot);
    if (mine) { mine.present = mine.visible = false; mine.releaseBody(); }
    for (const p of this.players.values()) p.materials = this.materialsOf(p.team);
  }

  /** The two shared materials a side is drawn with. The same objects every call. */
  materialsOf(team: PvpTeam): PvpTeamMaterials {
    return this.teams[this.ffa ? 0 : team].materials;
  }

  /** Materials owned here. Held models borrow their materials from the viewmodel. */
  sharedMaterials(): THREE.Material[] {
    return [
      this.teams[0].materials.armor, this.teams[0].materials.trim, this.teams[1].materials.armor, this.teams[1].materials.trim,
      this.teams[2].materials.armor, this.teams[2].materials.trim, this.gunMaterial, this.glowMaterial, this.shieldMaterial, this.beaconMaterial,
    ];
  }

  private player(slot: number): RemotePvpPlayer {
    let p = this.players.get(slot);
    if (!p) {
      p = new RemotePvpPlayer(slot, this.materialsOf(0));
      this.players.set(slot, p);
    }
    return p;
  }

  get(slot: number): RemotePvpPlayer | null {
    return this.players.get(slot) ?? null;
  }

  /** A name from the scoreboard, for the plate. */
  setName(slot: number, name: string, bot = false): void {
    if (slot === this.localSlot || slot < 0 || slot >= PVP_MAX_SLOTS) return;
    const p = this.player(slot);
    p.name = name;
    p.bot = bot;
    this.plates.name(slot, name);
  }

  /** Shows an enemy through walls for `durationMs` (a Sonar ping). A jammed player is not shown whatever this says. */
  spot(slot: number, durationMs: number): void {
    const p = this.players.get(slot);
    if (p) p.spottedUntilMs = Math.max(p.spottedUntilMs, this.serverTimeMs + durationMs);
  }

  setRecon(active: boolean): void {
    this.reconActive = active;
  }

  /** Is this player one this screen may mark: a teammate, or an enemy that is spotted and not behind a Signal Jammer? */
  isTagged(p: RemotePvpPlayer): boolean {
    if (!this.ffa && this.localTeam !== 0 && p.team === this.localTeam) return true;
    if (p.jammed) return false;
    return this.reconActive || p.spottedUntilMs > this.serverTimeMs;
  }

  isEnemy(p: RemotePvpPlayer): boolean {
    return this.ffa || p.team !== this.localTeam;
  }

  // ---- the network's side ----

  /** A snapshot from the server. Every player in it but this one gets a pose to move toward. */
  applySnapshot(snap: S2CSnapshot): void {
    if (snap.tick < this.latestTick) return;
    // The first snapshot sets the clock; after that each one nudges it, so a late one does not jerk every body.
    if (!this.clockSet || Math.abs(snap.timeMs - this.serverTimeMs) > 1000) {
      this.serverTimeMs = snap.timeMs;
      this.clockSet = true;
    } else {
      this.serverTimeMs += (snap.timeMs - this.serverTimeMs) * 0.1;
    }
    this.latestTick = snap.tick;
    for (const s of snap.players) {
      if (s.slot === this.localSlot) continue;
      const p = this.player(s.slot);
      const alive = (s.flags & F.alive) !== 0 && snap.tick > p.deadThroughTick;
      // Back from the dead, or seen for the first time in a while: no sliding in from where they were.
      if (alive && (!p.alive || !p.present || snap.tick - p.lastSeenTick > 90)) {
        p.track.clear();
        p.motion.reset();
      }
      p.present = true;
      p.alive = alive;
      p.lastSeenTick = snap.tick;
      p.lastSeenMs = snap.timeMs;
      if (p.team !== s.team) {
        p.team = s.team;
        p.materials = this.materialsOf(s.team);
      }
      p.hp = s.hp;
      p.armor = s.armor;
      p.weaponId = s.weaponId;
      if (p.vehicleSlot < 0 && s.vehicleSlot >= 0) p.climbedFrom.copy(p.position);
      p.vehicleSlot = s.vehicleSlot;
      p.bot = (s.flags & F.bot) !== 0;
      p.track.push(snap.timeMs, s);
    }
    // A snapshot need not hold everyone (the far and the dead come in every other one). Only a player missing from several
    // in a row is no longer there.
    for (const p of this.players.values()) if (p.present && snap.timeMs - p.lastSeenMs > PVP_ABSENT_GRACE_MS) p.present = false;
  }

  /** Sets the clock outright (a test, or a session that keeps its own). `update` then advances it. */
  setServerTime(ms: number): void {
    this.serverTimeMs = ms;
    this.clockSet = true;
  }

  /**
   * A kill from the server's feed. If the victim is another player their body is hidden at once and `onDeath` is handed the
   * place and the throw, so the ragdoll and the gore start where the server says they died.
   */
  handleKill(kill: PvpKillEvent): void {
    if (kill.victim === this.localSlot) return;
    const p = this.players.get(kill.victim);
    const b = this.burst;
    b.slot = kill.victim;
    b.team = p?.team ?? 0;
    b.position.set(kill.pos[0], kill.pos[1], kill.pos[2]);
    b.direction.set(kill.dir[0], kill.dir[1], kill.dir[2]);
    if (b.direction.lengthSq() < 1e-6) b.direction.set(0, 1, 0);
    b.direction.normalize();
    b.impulse.copy(b.direction).multiplyScalar(throwOf(kill));
    // A body always leaves the ground a little, or it only slides.
    b.impulse.y = Math.max(b.impulse.y, 1.5);
    b.zone = kill.zone;
    b.headshot = (kill.flags & PVP_KILL_FLAG.headshot) !== 0;
    b.sever = (kill.flags & PVP_KILL_FLAG.sever) !== 0;
    b.gib = (kill.flags & PVP_KILL_FLAG.gib) !== 0;
    b.source = kill.source;
    b.weaponId = p?.weaponId ?? null;
    b.yaw = p?.yaw ?? 0;
    b.kill = kill;
    if (p) {
      p.alive = false;
      p.visible = false;
      p.releaseBody();
      p.deadThroughTick = this.latestTick;
      p.track.clear();
    }
    this.onDeath?.(b);
  }

  /** A player left the server: the record goes, the plate's cell is free. */
  remove(slot: number): void {
    this.players.get(slot)?.releaseBody();
    this.players.delete(slot);
  }

  // ---- the frame ----

  /**
   * Places every body. `dt` seconds; `camera` is where the screen looks from (the four lights go to the muzzles nearest it).
   * `serverNowMs`, if the caller keeps the server's clock itself (`WsRoom.serverNow()`), replaces this manager's own.
   */
  update(dt: number, camera?: THREE.Vector3 | null, serverNowMs?: number): void {
    if (this.disposed) return;
    this.time += dt;
    if (serverNowMs !== undefined) this.setServerTime(serverNowMs);
    else if (this.clockSet) this.serverTimeMs += dt * 1000;
    const at = this.serverTimeMs - PVP_INTERP_DELAY_MS;

    for (const team of [0, 1, 2] as const) this.teams[team].bodies = 0;
    this.weaponCount.fill(0);
    let flames = 0, shields = 0, beacons = 0;
    for (let i = 0; i < PVP_MUZZLE_LIGHTS; i++) this.nearest[i] = null;
    this.plates.begin();
    // The shield breathes for everyone at once: one material, one opacity.
    this.shieldMaterial.opacity = 0.16 + 0.1 * Math.sin(this.time * 9);

    for (const p of this.players.values()) {
      p.visible = false;
      p.tagged = false;
      if (!p.present || !p.alive || p.slot === this.localSlot || !p.track.sample(at, _pose)) {
        p.releaseBody();
        continue;
      }
      p.position.set(_pose.x, _pose.y, _pose.z);
      p.velocity.set(_pose.vx, _pose.vy, _pose.vz);
      p.yaw = _pose.yaw;
      p.pitch = _pose.pitch;
      p.flags = _pose.flags;
      // A crew member is drawn by the vehicle (vehicles.ts).
      if (p.vehicleSlot >= 0) {
        // The host already owns the pilot. Draw their climb without adding
        // a second target to the local infantry hit checks.
        const v = this.vehicle?.(p.vehicleSlot);
        if (v?.kind === 'frame' && v.boarding >= 0 && v.boarding < 1.12) {
          const t = v.boarding, u = smoothstep(0, 0.31, t);
          const dx = p.climbedFrom.x - v.position.x, dz = p.climbedFrom.z - v.position.z;
          const yaw = 2 * Math.atan2(v.quaternion.y, v.quaternion.w) + v.turretYaw;
          p.yaw = yaw + wrapAngle(Math.atan2(dx, dz) - yaw) * (1 - u);
          const r = Math.hypot(dx, dz) * (1 - u) + 3.86 * u - 0.69 * smoothstep(0.31, 0.5, t) - 2.6 * smoothstep(0.62, 1.2, t);
          p.position.set(v.position.x + r * Math.sin(p.yaw), v.position.y + 2.55 * smoothstep(0, 0.51, t)
            + 1.14 * smoothstep(0.53, 0.88, t), v.position.z + r * Math.cos(p.yaw));
          p.weaponId = null;
          this.pose(p, this.teams[this.ffa ? 0 : p.team], undefined, false, dt, false, true, camera);
        } else p.releaseBody();
        continue;
      }
      p.weaponId = _pose.weaponId ?? null;
      p.visible = true;
      const set = this.teams[this.ffa ? 0 : p.team];
      const mods = p.weaponId ? remoteMods(p, p.weaponId) : undefined;
      const dual = !!mods?.some(isAkimbo);
      const stale = at - p.track.newest > FIRING_WINDOW_MS;
      const shot = p.motion.step(_pose, dt, stale, dual);
      this.pose(p, set, mods, dual, dt, shot, stale, camera);

      if (p.flags & F.jet) {
        for (const side of [-1, 1]) {
          const flick = 0.75 + 0.5 * Math.abs(Math.sin(this.time * 47 + p.slot * 1.7 + side));
          _s.set(1, flick, 1);
          joint(_m, _chest, 0.1 * side, 0.22, 0.13, 0.12).scale(_s);
          this.flames.setMatrixAt(flames++, _m);
        }
      }
      if (p.flags & F.spawnShield) {
        _m.makeTranslation(p.position.x, p.position.y + (p.stance === 'stand' ? 0.95 : 0.6), p.position.z);
        if (p.stance !== 'stand') _m.scale(_s.set(1, 0.65, 1));
        this.shields.setMatrixAt(shields++, _m);
      }
      if (p.flags & F.carrier) {
        _m.makeTranslation(p.position.x, p.position.y + 2.1, p.position.z).scale(_s.set(1, 26, 1));
        // The flag they carry is the other side's.
        _color.set(PVP_TEAM_LOOK[p.team === 1 ? 2 : p.team === 2 ? 1 : 0].trim);
        this.beacons.setColorAt(beacons, _color);
        this.beacons.setMatrixAt(beacons++, _m);
      }

      if (shot && this.onShot) {
        const cp = Math.cos(p.pitch);
        _dir.set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
        this.onShot(p, p.muzzlePoint, _dir);
      }
      if (p.motion.flash > 0) this.offer(p, camera ? camera.distanceToSquared(p.muzzlePoint) : p.slot);

      // The plate: teammates always, enemies only while spotted and never behind a jammer.
      p.tagged = this.isTagged(p);
      if (p.tagged) {
        const d = camera ? camera.distanceTo(p.position) : 0;
        if (d < NAMEPLATE_RANGE_M) {
          const teammate = !this.isEnemy(p);
          _color.set(PVP_TEAM_LOOK[this.ffa ? 0 : p.team].trim);
          const fade = Math.min(1, (NAMEPLATE_RANGE_M - d) / 15) * (teammate ? 1 : 0.9);
          this.plates.add(p.slot, p.position.x, p.position.y + (p.stance === 'stand' ? 2.05 : 1.45), p.position.z,
            Math.min(1, p.hp / PVP_PLAYER_MAX_HP), Math.min(1, p.armor / (PVP_PLAYER_MAX_ARMOR * 2)), fade, _color);
        }
      }
    }

    for (const team of [0, 1, 2] as const) {
      const set = this.teams[team];
      if (set.meshes) for (const part of ALL_PARTS) this.commit(set.meshes[part], set.bodies * PER_BODY[part]);
    }
    for (let i = 0; i < this.weapons.length; i++) this.commit(this.weapons[i], this.weaponCount[i]);
    this.commit(this.flames, flames);
    this.commit(this.shields, shields);
    this.commit(this.beacons, beacons);
    if (beacons && this.beacons.instanceColor) this.beacons.instanceColor.needsUpdate = true;
    this.plates.end();

    // The four lights, to the four nearest flashes. The rest of the muzzles make do with the flash itself.
    for (let i = 0; i < PVP_MUZZLE_LIGHTS; i++) {
      const light = this.lights[i];
      const p = this.nearest[i];
      if (!p) {
        light.intensity = 0;
        continue;
      }
      light.position.copy(p.muzzlePoint);
      light.intensity = 26 * p.motion.flash / FLASH_SEC;
    }
  }

  private commit(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  /** Keeps the `PVP_MUZZLE_LIGHTS` nearest flashing players, nearest first. */
  private offer(p: RemotePvpPlayer, d: number): void {
    const near = this.nearest, dist = this.nearestD;
    for (let i = 0; i < PVP_MUZZLE_LIGHTS; i++) {
      if (near[i] && dist[i] <= d) continue;
      for (let j = PVP_MUZZLE_LIGHTS - 1; j > i; j--) { near[j] = near[j - 1]; dist[j] = dist[j - 1]; }
      near[i] = p;
      dist[i] = d;
      return;
    }
  }

  private pose(p: RemotePvpPlayer, set: TeamSet, mods: readonly ModId[] | undefined,
    dual: boolean, dt: number, shot: boolean, stale: boolean, camera?: THREE.Vector3 | null): void {
    const id = p.weaponId;
    const kind = weaponShapeOf(id);
    const range = p.modelId === id ? DETAIL_OUT : DETAIL_IN;
    const distanceSq = camera?.distanceToSquared(p.position) ?? 0;
    const detailed = this.viewmodel && id !== 'fists' && distanceSq < range * range ? id : null;
    if (p.modelId !== detailed || mods !== p.modelMods) {
      p.releaseWeapon();
      p.modelId = detailed;
      p.modelMods = mods;
      if (detailed) {
        p.held = heldModel(this.viewmodel, detailed, mods);
        if (p.held && dual) p.heldLeft = heldModel(this.viewmodel, detailed, mods);
        for (const model of [p.held, p.heldLeft]) {
          if (!model) continue;
          model.root.name = 'pvp-held-' + (model === p.heldLeft ? 'left-' : '') + detailed;
          if (!this.characters) {
            model.root.matrixAutoUpdate = false;
            this.root.add(model.root);
          }
        }
      }
    }
    if (this.characters) {
      p.avatar ??= new CoopBody(this.characters, this.root);
      p.avatar.update(p, kind, dual, dt, distanceSq, this.skins, shot, stale, _weapon, _leftWeapon, _chest);
    } else if (set.meshes) poseRemote(p, set.meshes, set.bodies++, this.time, kind, p.held?.support ?? null, _weapon, _chest, dual ? _leftWeapon : null);
    for (let hand = 0; hand < (dual ? 2 : 1); hand++) {
      const model = hand ? p.heldLeft : p.held;
      const matrix = hand ? _leftWeapon : _weapon;
      const active = !dual || !!hand === p.motion.leftShot;
      if (model) {
        if (!p.avatar) {
          model.root.matrix.copy(matrix);
          model.root.matrixWorldNeedsUpdate = true;
        }
        if (active) p.muzzlePoint.copy(model.muzzle).applyMatrix4(matrix);
      } else if (id && id !== 'fists') {
        const index = PVP_WEAPON_SHAPES.indexOf(kind);
        const blade = kind === 'blade';
        joint(_m, matrix, 0, blade ? 0 : 0.048, blade ? 0 : kind === 'pistol' ? -0.024 : -0.112, 0);
        this.weapons[index].setMatrixAt(this.weaponCount[index]++, _m);
        if (active) p.muzzlePoint.set(0, blade ? 0 : kind === 'pistol' ? 0.028 : 0.053, -MUZZLE_X[kind]).applyMatrix4(_m);
      } else p.muzzlePoint.setFromMatrixPosition(matrix);
    }
  }

  // ---- hits ----

  /**
   * What a shot from `origin` along `dir` (a unit vector) hits first among the other players, as they are drawn now: the
   * client's own guess, for the hitmarker and the blood before the server answers. Teammates are passed through unless it
   * is a free-for-all. The result is one object, written again on the next call.
   */
  raycastRemotePlayers(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, myTeam: PvpTeam, isFfa: boolean): PvpRemoteHit | null {
    let best = -1;
    let bestDist = maxDist;
    let zone: PvpHitZone = 'torso';
    for (const p of this.players.values()) {
      if (!p.visible || p.slot === this.localSlot) continue;
      if (!isFfa && myTeam !== 0 && p.team === myTeam) continue;
      if (!intersectPlayerHitbox(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, bestDist, p.position.x, p.position.y, p.position.z, p.yaw, p.stance, _hit)) continue;
      best = p.slot;
      bestDist = _hit.dist;
      zone = _hit.zone;
    }
    if (best < 0) return null;
    const hit = this.hit;
    hit.slot = best;
    hit.zone = zone;
    hit.dist = bestDist;
    hit.point.copy(dir).multiplyScalar(bestDist).add(origin);
    return hit;
  }

  /** Every enemy within `radius` of `origin`, alive and drawn, for a Sonar ping or a Gun Kata burst. */
  enemiesWithin(origin: THREE.Vector3, radius: number, out: RemotePvpPlayer[] = []): RemotePvpPlayer[] {
    out.length = 0;
    const r2 = radius * radius;
    for (const p of this.players.values()) {
      if (p.visible && this.isEnemy(p) && _v.copy(p.position).sub(origin).lengthSq() <= r2) out.push(p);
    }
    return out;
  }

  /** What the frame costs, for a budget check. */
  stats(): { players: number; visible: number; lights: number; materials: number; drawCalls: number } {
    let visible = 0, draws = 0;
    const materials = new Set(this.sharedMaterials());
    for (const p of this.players.values()) {
      if (!p.visible) continue;
      visible++;
      if (p.avatar) materials.add(p.avatar.char.mesh.material as THREE.Material);
      p.held?.root.traverse(o => {
        if (o instanceof THREE.Mesh) materials.add(o.material);
      });
    }
    this.root.traverse(o => { if ((o as THREE.Mesh).isMesh && o.visible) draws++; });
    return { players: this.players.size, visible, lights: this.lights.length, materials: materials.size, drawCalls: draws };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.root);
    for (const g of Object.values(this.geo)) g.dispose();
    if (this.parts) for (const g of Object.values(this.parts)) g.dispose();
    for (const g of this.weaponGeo) g.dispose();
    for (const m of this.sharedMaterials()) m.dispose();
    for (const mesh of [...this.weapons, this.flames, this.shields, this.beacons]) mesh.dispose();
    for (const team of [0, 1, 2] as const) for (const mesh of Object.values(this.teams[team].meshes ?? {})) mesh.dispose();
    this.plates.dispose();
    for (const p of this.players.values()) p.releaseBody();
    this.skins.dispose();
    this.players.clear();
  }
}
