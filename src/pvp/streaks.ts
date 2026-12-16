/**
 * ARBITRATION (PVP): what streaks and brain chips look and sound like on this screen (docs/proposals/pvp.md sections 3.4
 * and 5). The server decides who has earned what and what it kills; this file draws `S2C_STREAK_EVENT` and runs the local
 * player's brain chip.
 *
 * **Nothing here slows time, and nothing in PVP may.** `PVP_ZERO_SLOWMO` is asserted when this file loads; the controller's
 * time scale is the constant 1; `enforcePvpRealTime` puts any clock it is handed back to 1 and says that it had to. There
 * is no Focus brain chip here: the four that PVP has are Sonar, Thermal, Gun Kata and Signal Jammer.
 *
 * Streaks, as drawn:
 *   recon_drone      a drone circling overhead for as long as it sweeps
 *   procurement_pod  a marker ring, then a pod coming down on a trail
 *   sentry           a turret with a laser sight that swings to the nearest enemy
 *   airstrike        a red flare ring and a siren, jets across the sky, a row of blasts
 *   warthog          the same, lower, faster, a longer row
 *   distraint_drop   a column from orbit and the shock of the landing
 *   orbital_lance    a thin warning beam, then a pillar of plasma
 *   ac130            a gunship turning a wide circle overhead
 *   tactical_nuke    ten seconds of siren and countdown, then the screen goes white
 *
 * What an event's place means, the same from the dedicated server (server/sim/streaks.ts `tell`) and the Quick Host
 * (p2pHost.ts):
 *   'called'                          the mark on the ground: where the ring, the flare and the warning are drawn
 *   'active', airstrike or warthog    a point further along the run. A strafe needs a direction and the event carries a
 *                                     place only: the run goes from the mark toward this point. Where the two are the
 *                                     same, or 'active' never comes, the heading is taken from the call-in's id so that
 *                                     every screen still draws the same one.
 *   'active', orbital_lance           where the beam is now: its caller steers it, and it is drawn where it burns
 *   'active', recon_drone, ac130      where the drone or the gunship is in the sky, if that is not the mark: it is drawn
 *                                     there, because that is where it has to be shot. A host that sends the mark again
 *                                     (the Quick Host) leaves the flight path to this file.
 *   'active', recon_drone, no id      (id 0, owner nobody) a radar sweep for `team` with no drone: a held Uplink's
 *   'ended' for a pod, a Frame drop or the nuke does not stop the picture: the landing and the flash play out.
 *
 * The rows a strafe's blasts fall on are `PVP_STRAFE_RUNS` (balance.ts), which both hosts deal their damage on.
 *
 * Cost: every shape is one instanced mesh with a shared material; no lights. Clocks: `update(dt)` only.
 */
import { ModelBuilder } from '../progression/modelkit';
import { AC130_AIRFRAME } from '../progression/callins/ac130Model';
import { jetSkin } from '../vehicles/jetSkins';
import * as THREE from 'three';
import type { S2CStreakEvent } from '../net/pvpWire';
import {
  PVP_BRAIN_CHIPS, PVP_KATA_HALF_ANGLE, PVP_STRAFE_RUNS, PVP_STREAKS, PVP_ZERO_SLOWMO, pvpChipWaitSec, strafeBlastAt, strafeBlastsDue, type PvpStrafeRun,
} from './balance';
import type { RemotePlayerManager, RemotePvpPlayer } from './hitboxes';
import type { PvpHudBrainChip } from './hud';
import { PvpBatch } from './pickups';
import type { PvpBrainChipId, PvpStreakId, PvpTeam } from './types';

// ---------------------------------------------------------------------------------------------
// No slow motion
// ---------------------------------------------------------------------------------------------

// The owner's rule, checked where the effects are made: a build that turned slow motion on for PVP does not load them.
if (!PVP_ZERO_SLOWMO) throw new Error('PVP streak effects: PVP_ZERO_SLOWMO must be true. PVP has no slow motion.');

/** The only time scale PVP has. */
export const PVP_TIME_SCALE = 1;

/** The part of the game's clock (core/time.ts `GameTime`) that slow motion goes through. */
export interface PvpClock {
  scale: number;
  slowmo?: number;
  clearScales?(): void;
}

/**
 * Puts a clock back to real time. True if it had been slowed: that is a bug somewhere else (a perk, a capsule, a hit-stop
 * that was not switched off for PVP), and the caller should say so.
 */
export function enforcePvpRealTime(time: PvpClock | null | undefined): boolean {
  if (!time) return false;
  const slowed = time.scale !== PVP_TIME_SCALE || (time.slowmo !== undefined && time.slowmo !== PVP_TIME_SCALE);
  if (!slowed) return false;
  time.clearScales?.();
  time.scale = PVP_TIME_SCALE;
  if (time.slowmo !== undefined) time.slowmo = PVP_TIME_SCALE;
  return true;
}

/** Throws if a clock is not at real time. For tests and for a session's own check. */
export function assertPvpRealTime(time: PvpClock | null | undefined): void {
  if (time && (time.scale !== PVP_TIME_SCALE || (time.slowmo !== undefined && time.slowmo !== PVP_TIME_SCALE))) {
    throw new Error(`PVP has no slow motion: the clock is at ${time.scale}${time.slowmo !== undefined ? ` (slowmo ${time.slowmo})` : ''}, not 1.`);
  }
}

// ---------------------------------------------------------------------------------------------
// What the controller is given
// ---------------------------------------------------------------------------------------------

export interface PvpStreakFxOptions {
  /** A sound by id, at a place or (no place) in the player's head. Ids start `pvp.`. */
  playAudio?: (id: string, at?: THREE.Vector3) => void;
  /** One line across the HUD. */
  notice?: (text: string, hot?: boolean, seconds?: number) => void;
  /** A blast in the world: the game's own explosion (fire, smoke, shake) goes here. */
  explosion?: (at: THREE.Vector3, radius: number, streak: PvpStreakId) => void;
  /** Whites the screen out, 0..1 (the nuke). */
  setFlash?: (alpha: number) => void;
  /** The Thermal brain chip's tint over the picture. */
  setThermal?: (on: boolean) => void;
  /** The brain chip went off: the session sends the server a `C2S_GADGET` for it. `charge` is 0..1. */
  onChip?: (chip: PvpBrainChipId, charge: number) => void;
  nameOf?: (slot: number) => string;
}

export interface PvpStreakInstance {
  id: number;
  streak: PvpStreakId;
  owner: number;
  team: PvpTeam;
  /** Where it was called. */
  pos: THREE.Vector3;
  /** The way a run goes, a unit vector on the ground. */
  dir: THREE.Vector3;
  /** Where the server last said it is, for what moves or flies (the Lance's beam, a drone, the gunship). Null: not said. */
  hull: THREE.Vector3 | null;
  /** Seconds since it was called. */
  age: number;
  /** Seconds of warning before it does anything. */
  warning: number;
  /** Seconds it lasts once the warning is over. */
  duration: number;
  /** The warning is over (the server said so, or the time ran out). */
  live: boolean;
  /** Blasts of a run already set off. */
  blasts: number;
  /** The last whole second of a countdown that was announced. */
  lastBeat: number;
  hostile: boolean;
}

export interface PvpChipLocal {
  /** The eye. */
  origin: THREE.Vector3;
  /** Where the player looks, a unit vector. */
  forward: THREE.Vector3;
  alive: boolean;
  /** T is down. */
  held: boolean;
}

interface Blast { x: number; y: number; z: number; age: number; life: number; size: number; color: number }

const MAX_INSTANCES = 24;
const MAX_BLASTS = 48;
const SONAR_RING_SEC = 0.7;
/** Gun Kata reaches enemies inside this half-angle of where the player looks. */
const KATA_CONE_COS = Math.cos(PVP_KATA_HALF_ANGLE);
const NUKE_WHITE_SEC = 4;

const EMBER = 0xff5a26;
const AMBER = 0xffa033;
const HOSTILE = 0xff3b30;
const SONAR = 0x7fd6ff;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _at = { x: 0, z: 0 };
const IDENTITY_Q = new THREE.Quaternion();
const lathe = (profile: readonly (readonly [number, number])[], segments: number): THREE.BufferGeometry =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** The heading every screen gives a call-in that has none of its own. */
const headingOf = (id: number): number => ((id * 2.399963) % (Math.PI * 2));

export class PvpStreakFx {
  readonly root = new THREE.Group();
  /** Every call-in in the air or on the ground, by the server's id for it. */
  readonly active = new Map<number, PvpStreakInstance>();
  localSlot = -1;
  localTeam: PvpTeam = 0;
  ffa = false;
  /** The brain chip in the T slot. */
  chip: PvpBrainChipId = 'sonar';
  /** Seconds until it can be used again. */
  chipCooldown = 0;
  /** Seconds it has left to run (Sonar's reveal, the Jammer's cloak). */
  chipActive = 0;
  /** 0..1 while T is held on Gun Kata. */
  chipCharge = 0;
  thermalOn = false;
  /** The enemies Gun Kata would hit if it went off now. */
  readonly kataTargets: RemotePvpPlayer[] = [];
  /** 0..1: how white the screen is. */
  flash = 0;

  private readonly options: PvpStreakFxOptions;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly beams: PvpBatch;
  private readonly rings: PvpBatch;
  private readonly blastBatch: PvpBatch;
  private readonly drones: PvpBatch;
  private readonly sentries: PvpBatch;
  private readonly sentryGuns: PvpBatch;
  private readonly flyers: PvpBatch;
  private readonly warthogs: PvpBatch;
  private readonly gunships: PvpBatch;
  private readonly pods: PvpBatch;
  private readonly outlines: PvpBatch;
  private readonly heat: PvpBatch;
  private readonly domes: PvpBatch;
  private readonly reticles: PvpBatch;
  private readonly blasts: Blast[] = [];
  private readonly scratch: RemotePvpPlayer[] = [];
  private readonly sonarAt = new THREE.Vector3();
  private sonarAge = Infinity;
  /** Seconds of a radar sweep that needs no drone (a held Uplink's) still to run. */
  private reconPulse = 0;
  private wasHeld = false;
  private nukeWhite = 0;
  private time = 0;
  private disposed = false;

  constructor(readonly scene: THREE.Scene, options: PvpStreakFxOptions = {}) {
    this.options = options;
    this.root.name = 'pvp-streaks';
    const geo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const mat = <T extends THREE.Material>(m: T, name: string): T => {
      m.name = name;
      this.materials.push(m);
      return m;
    };
    const light = mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 'pvp-streak-light');
    const glow = mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 'pvp-streak-glow');
    const steel = mat(new THREE.MeshStandardMaterial({ color: 0x343c47, roughness: 0.55, metalness: 0.2 }), 'pvp-streak-steel');
    // Seen through walls: what Sonar and a Recon Drone show.
    const ghost = mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }), 'pvp-streak-outline');
    // Not through walls: what Thermal shows.
    const warm = mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 'pvp-streak-heat');
    const mark = mat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }), 'pvp-streak-reticle');

    const beam = geo(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true));
    beam.translate(0, 0.5, 0);
    const ring = geo(new THREE.TorusGeometry(1, 0.025, 4, 48));
    ring.rotateX(Math.PI / 2);
    const ball = geo(new THREE.IcosahedronGeometry(1, 1));
    // The drone: a flattened body with a sensor bulb under it.
    const drone = geo(lathe([[0.001, 0.12], [0.3, 0.1], [0.55, 0.02], [0.5, -0.06], [0.2, -0.1], [0.16, -0.24], [0.001, -0.3]], 10));
    // The sentry: a splayed foot, a column, a collar for the guns.
    const sentry = geo(lathe([[0.001, 0], [0.55, 0], [0.5, 0.08], [0.16, 0.16], [0.13, 0.8], [0.26, 0.86], [0.26, 0.98], [0.001, 1.02]], 10));
    // Its twin 20 mm: two barrels side by side, as one outline pushed through.
    const gunShape = new THREE.Shape();
    gunShape.moveTo(-0.3, -0.1); gunShape.lineTo(0.2, -0.12); gunShape.lineTo(0.2, -0.04); gunShape.lineTo(1.1, -0.04); gunShape.lineTo(1.1, 0.04); gunShape.lineTo(0.2, 0.04);
    gunShape.lineTo(0.2, 0.12); gunShape.lineTo(-0.3, 0.1);
    gunShape.closePath();
    const gun = geo(new THREE.ExtrudeGeometry(gunShape, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, steps: 1 }));
    gun.translate(0, 0, -0.15);
    gun.rotateY(Math.PI / 2);
    // The instance transforms expect a two-unit airframe facing -Z.
    const aircraft = mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .68, metalness: .24 }), 'pvp-airframe');
    const airBatch = (kind: 'hornet' | 'warthog' | 'ac130', length: number) => {
      const b = new ModelBuilder();
      if (kind === 'ac130') {
        AC130_AIRFRAME.build(b);
        for (const rotor of AC130_AIRFRAME.rotors) {
          const blades = new ModelBuilder();
          rotor.build(blades);
          b.solid(blades.solidGeometry()!, '#393f46', { at: rotor.at });
        }
      } else jetSkin(kind, { core: b });
      const g = geo(b.solidGeometry()!);
      const k = 2 / length;
      g.rotateY(Math.PI).scale(k,k,k);
      return new PvpBatch(g, aircraft, 12, 'pvp-streak-' + kind, false);
    };
    const pod = geo(lathe([[0.001, 0], [0.4, 0.05], [0.6, 0.3], [0.55, 1.2], [0.3, 1.5], [0.001, 1.55]], 10));
    const shell = geo(new THREE.CapsuleGeometry(0.42, 1.0, 3, 8));
    const dome = geo(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    // A lock: a diamond that stands in front of the target.
    const reticle = geo(new THREE.TorusGeometry(0.5, 0.03, 3, 4));

    this.beams = new PvpBatch(beam, light, 64, 'pvp-streak-beams', true);
    this.rings = new PvpBatch(ring, glow, 96, 'pvp-streak-rings', true);
    this.blastBatch = new PvpBatch(ball, glow, MAX_BLASTS + 4, 'pvp-streak-blasts', true);
    this.drones = new PvpBatch(drone, steel, 8, 'pvp-streak-drones', false);
    this.sentries = new PvpBatch(sentry, steel, 8, 'pvp-streak-sentries', false);
    this.sentryGuns = new PvpBatch(gun, steel, 8, 'pvp-streak-sentry-guns', false);
    this.flyers = airBatch('hornet', 11.6);
    this.warthogs = airBatch('warthog', 17);
    this.gunships = airBatch('ac130', 31);
    this.pods = new PvpBatch(pod, steel, 8, 'pvp-streak-pods', false);
    this.outlines = new PvpBatch(shell, ghost, 64, 'pvp-streak-outlines', true);
    this.heat = new PvpBatch(shell, warm, 64, 'pvp-streak-heat', true);
    this.domes = new PvpBatch(dome, light, 2, 'pvp-streak-jammer', true);
    this.reticles = new PvpBatch(reticle, mark, 32, 'pvp-streak-reticles', true);
    for (const b of [this.beams, this.rings, this.blastBatch, this.drones, this.sentries, this.sentryGuns, this.flyers, this.warthogs, this.gunships, this.pods, this.outlines, this.heat, this.domes, this.reticles]) {
      this.root.add(b.mesh);
    }
    this.outlines.mesh.renderOrder = 850;
    this.reticles.mesh.renderOrder = 860;
    scene.add(this.root);
  }

  setLocal(slot: number, team: PvpTeam, ffa: boolean): void {
    this.localSlot = slot;
    this.localTeam = team;
    this.ffa = ffa;
  }

  /** The time scale of everything this controller does, and of PVP: 1, always. */
  get timeScale(): number {
    return PVP_TIME_SCALE;
  }

  isTimeScaleLocked(): true {
    return true;
  }

  // ---- streaks ----

  private hostile(owner: number, team: PvpTeam): boolean {
    return owner !== this.localSlot && (this.ffa || team !== this.localTeam);
  }

  /** This side has a Recon Drone up: every enemy that is not jammed is marked. */
  get reconActive(): boolean {
    if (this.reconPulse > 0) return true;
    for (const s of this.active.values()) if (s.streak === 'recon_drone' && !s.hostile) return true;
    return false;
  }

  /** `S2C_STREAK_EVENT`. */
  onEvent(ev: S2CStreakEvent): void {
    const def = PVP_STREAKS[ev.streak];
    const hostile = this.hostile(ev.owner, ev.team);
    const who = this.options.nameOf?.(ev.owner) ?? '';
    switch (ev.event) {
      case 'earned':
        if (ev.owner === this.localSlot) {
          this.options.notice?.(`${def.name} READY`, false, 2.5);
          this.options.playAudio?.('pvp.streak.earned');
        }
        return;
      case 'denied':
        if (ev.owner === this.localSlot) {
          this.options.notice?.(`${def.name}: CALL-IN DENIED`, true, 2.5);
          this.options.playAudio?.('pvp.streak.denied');
        }
        return;
      case 'called': {
        if (this.active.size >= MAX_INSTANCES) {
          // The oldest goes: a fixed budget, as everywhere.
          const first = this.active.keys().next().value;
          if (first !== undefined) this.active.delete(first);
        }
        const a = headingOf(ev.id);
        const total = ev.durationMs / 1000;
        // The Orbital Lance's pillar stands for as long as the host says: the event carries the warning and the burn
        // together, and the burn is the table's. Everything else warns for what the table says.
        const warning = ev.streak === 'orbital_lance' && total > def.durationSec ? total - def.durationSec : def.warningSec;
        this.active.set(ev.id, {
          id: ev.id, streak: ev.streak, owner: ev.owner, team: ev.team, pos: new THREE.Vector3(ev.pos[0], ev.pos[1], ev.pos[2]),
          dir: new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)), hull: null, age: 0, warning,
          duration: total > warning ? total - warning : def.durationSec, live: warning <= 0, blasts: 0, lastBeat: -1, hostile,
        });
        if (ev.streak === 'tactical_nuke') {
          this.options.notice?.('NOTICE OF SITE LIQUIDATION', true, 4);
          this.options.playAudio?.('pvp.nuke.siren');
        } else if (hostile && def.warningSec > 0) {
          this.options.notice?.(`ENEMY ${def.name} INBOUND`, true, Math.max(2, def.warningSec));
          this.options.playAudio?.('pvp.streak.warning', this.sonarAt.set(ev.pos[0], ev.pos[1], ev.pos[2]));
        } else {
          this.options.notice?.(ev.owner === this.localSlot ? `${def.name} CALLED` : `${who ? `${who}: ` : ''}${def.name}`, hostile, 2.5);
          this.options.playAudio?.(hostile ? 'pvp.streak.enemy' : 'pvp.streak.called');
        }
        return;
      }
      case 'active': {
        const s = this.active.get(ev.id);
        if (!s) {
          // A radar sweep with no drone behind it (a held Uplink): this side sees the other for as long as it says.
          if (ev.streak === 'recon_drone' && ev.id === 0 && !hostile && ev.team === this.localTeam) this.reconPulse = Math.max(this.reconPulse, ev.durationMs / 1000);
          return;
        }
        if (s.streak === 'airstrike' || s.streak === 'warthog') {
          // A run goes from where it was called toward where the server says it is heading.
          _v.set(ev.pos[0] - s.pos.x, 0, ev.pos[2] - s.pos.z);
          if (_v.lengthSq() > 0.01) s.dir.copy(_v.normalize());
        } else if (s.streak === 'orbital_lance' || s.streak === 'recon_drone' || s.streak === 'ac130') {
          // Where it is now, if the host keeps track of that: the beam as it is steered, the drone, the gunship.
          _v.set(ev.pos[0], ev.pos[1], ev.pos[2]);
          if (s.hull) s.hull.copy(_v);
          else if (_v.distanceToSquared(s.pos) > 0.25) s.hull = _v.clone();
        }
        if (!s.live) {
          s.live = true;
          s.age = s.warning;
        }
        return;
      }
      case 'destroyed': {
        const s = this.active.get(ev.id);
        if (s) {
          this.blast(ev.pos[0], ev.pos[1] + 1, ev.pos[2], 3, 0.6, EMBER);
          this.options.explosion?.(_v.set(ev.pos[0], ev.pos[1], ev.pos[2]), 3, s.streak);
          this.options.notice?.(`${def.name} DESTROYED`, !s.hostile, 2);
        }
        this.active.delete(ev.id);
        return;
      }
      case 'ended': {
        const s = this.active.get(ev.id);
        if (!s) return;
        // The server's clock is a little ahead of this screen's: whatever of a run has not been drawn yet lands now.
        if (s.streak === 'airstrike' || s.streak === 'warthog') {
          s.age = s.warning + 1e3;
          this.run(s, PVP_STRAFE_RUNS[s.streak]);
        } else if (s.streak === 'procurement_pod' || s.streak === 'distraint_drop' || s.streak === 'tactical_nuke') {
          // A host for which these are over the moment they land says so at once. The landing and the flash are still to
          // be seen: each takes itself off this list when its picture is done (`update`).
          if (!s.live) { s.live = true; s.age = s.warning; }
          return;
        }
        this.active.delete(ev.id);
        return;
      }
    }
  }

  private blast(x: number, y: number, z: number, size: number, life: number, color: number): void {
    if (this.blasts.length >= MAX_BLASTS) this.blasts.shift();
    this.blasts.push({ x, y, z, age: 0, life, size, color });
  }

  /** A row of blasts along a run, one at a time as the aircraft passes. The same row the server's damage falls on. */
  private run(s: PvpStreakInstance, run: PvpStrafeRun): void {
    const due = strafeBlastsDue(run, s.age - s.warning);
    while (s.blasts < due) {
      strafeBlastAt(run, s.blasts, s.pos.x, s.pos.z, s.dir.x, s.dir.z, _at);
      this.blast(_at.x, s.pos.y + run.radius * 0.4, _at.z, run.radius, 0.7, EMBER);
      this.options.explosion?.(_v.set(_at.x, s.pos.y, _at.z), run.radius, s.streak);
      s.blasts++;
    }
  }

  // ---- brain chips ----

  /** The loadout's brain chip. Anything that is not one of PVP's four is refused, and Sonar stays. */
  setChip(chip: PvpBrainChipId): void {
    if (!Object.hasOwn(PVP_BRAIN_CHIPS, chip)) return;
    if (chip === this.chip) return;
    this.chip = chip;
    this.chipActive = 0;
    this.chipCharge = 0;
    if (this.thermalOn) this.thermal(false);
  }

  /** A new match, or a brain chip just fitted: it is ready, and nothing of the last one is still on. */
  resetChip(): void {
    this.chipCooldown = 0;
    this.newLife();
  }

  /**
   * A new life: nothing of the last life's is still on. The wait is not forgotten: both hosts keep a brain chip's cooldown
   * through a death, so the key is not shown ready while the server would still refuse it.
   */
  newLife(): void {
    this.chipActive = 0;
    this.chipCharge = 0;
    this.sonarAge = Infinity;
    if (this.thermalOn) this.thermal(false);
  }

  /** The Signal Jammer is cloaking the local player right now. */
  get jammerActive(): boolean {
    return this.chip === 'jammer' && this.chipActive > 0;
  }

  /** What the HUD's brain chip cell shows. */
  hudChip(): PvpHudBrainChip {
    const def = PVP_BRAIN_CHIPS[this.chip];
    return {
      id: this.chip,
      cooldown: def.cooldownSec > 0 ? Math.min(1, this.chipCooldown / pvpChipWaitSec(this.chip)) : 0,
      active: this.chip === 'thermal' ? this.thermalOn : this.chipActive > 0,
      charge: this.chipCharge,
    };
  }

  private thermal(on: boolean): void {
    this.thermalOn = on;
    this.options.setThermal?.(on);
    this.options.playAudio?.(on ? 'pvp.chip.thermal.on' : 'pvp.chip.thermal.off');
  }

  /** Runs the T key. Returns true on the frame the brain chip goes off. */
  private chipInput(dt: number, local: PvpChipLocal | null, players: RemotePlayerManager | null): boolean {
    const def = PVP_BRAIN_CHIPS[this.chip];
    this.chipCooldown = Math.max(0, this.chipCooldown - dt);
    this.chipActive = Math.max(0, this.chipActive - dt);
    const held = !!local && local.alive && local.held;
    const pressed = held && !this.wasHeld;
    this.wasHeld = held;
    this.kataTargets.length = 0;
    if (!local || !local.alive) {
      this.chipCharge = 0;
      if (this.thermalOn) this.thermal(false);
      return false;
    }
    if (this.chip === 'thermal') {
      if (pressed) this.thermal(!this.thermalOn);
      return false;
    }
    if (this.chip === 'kata') {
      // Whoever is in the cone while it charges is marked, so the player sees what the burst will take.
      if (players && (held || this.chipCharge > 0)) {
        for (const p of players.enemiesWithin(local.origin, def.radiusM, this.scratch)) {
          _v.copy(p.position).setY(p.position.y + 1).sub(local.origin).normalize();
          if (_v.dot(local.forward) >= KATA_CONE_COS) this.kataTargets.push(p);
        }
      }
      if (!held || this.chipCooldown > 0) {
        this.chipCharge = 0;
        return false;
      }
      if (pressed) this.options.playAudio?.('pvp.chip.kata.charge');
      this.chipCharge = Math.min(1, this.chipCharge + dt / def.chargeSec);
      if (this.chipCharge < 1) return false;
      this.chipCharge = 0;
      this.chipCooldown = pvpChipWaitSec(this.chip);
      this.chipActive = def.durationSec;
      this.options.playAudio?.('pvp.chip.kata.fire');
      this.options.onChip?.('kata', 1);
      return true;
    }
    if (!pressed || this.chipCooldown > 0) return false;
    // The Signal Jammer's wait starts when it stops: the same clock the server keeps (`pvpChipWaitSec`).
    this.chipCooldown = pvpChipWaitSec(this.chip);
    this.chipActive = def.durationSec;
    if (this.chip === 'sonar') {
      this.sonarAt.copy(local.origin);
      this.sonarAge = 0;
      // The ping shows every enemy inside the ring that is not behind a Signal Jammer.
      if (players) {
        for (const p of players.enemiesWithin(local.origin, def.radiusM, this.scratch)) if (!p.jammed) players.spot(p.slot, def.durationSec * 1000);
      }
      this.options.playAudio?.('pvp.chip.sonar');
    } else {
      this.options.notice?.('SIGNAL JAMMER ACTIVE', false, 2);
      this.options.playAudio?.('pvp.chip.jammer');
    }
    this.options.onChip?.(this.chip, 1);
    return true;
  }

  // ---- the frame ----

  /**
   * Draws every call-in and runs the brain chip. `dt` is real seconds, never scaled. `players` is who the brain chips and
   * the sentry's laser look at; `local` null means there is no body (dead, spectating).
   */
  update(dt: number, local: PvpChipLocal | null = null, players: RemotePlayerManager | null = null): void {
    if (this.disposed) return;
    this.time += dt;
    const t = this.time;
    this.chipInput(dt, local, players);
    if (players) players.setRecon(this.reconActive);

    const b = this.beams, r = this.rings;
    for (const batch of [b, r, this.blastBatch, this.drones, this.sentries, this.sentryGuns, this.flyers, this.warthogs, this.gunships, this.pods, this.outlines, this.heat, this.domes, this.reticles]) batch.begin();

    this.reconPulse = Math.max(0, this.reconPulse - dt);
    let white = 0;
    for (const s of this.active.values()) {
      s.age += dt;
      if (!s.live && s.age >= s.warning) s.live = true;
      // The Lance's beam goes where its caller steers it: the picture follows what the server says, a step at a time.
      if (s.hull && s.streak === 'orbital_lance') s.pos.lerp(s.hull, Math.min(1, dt * 12));
      const { x, y, z } = s.pos;
      const live = s.live ? s.age - s.warning : 0;
      const warn = s.warning > 0 ? Math.min(1, s.age / s.warning) : 1;
      const color = s.hostile ? HOSTILE : AMBER;
      // Everything that ends by the clock ends here if the server's word for it is late.
      if (s.live && s.duration > 0 && live > s.duration + 1.5 && s.streak !== 'tactical_nuke') {
        this.active.delete(s.id);
        continue;
      }
      switch (s.streak) {
        case 'recon_drone': {
          const a = t * 0.9 + s.id;
          // Where the server has it, if it said: a drone that can be shot down is drawn where the shot has to go.
          const dx = s.hull ? s.hull.x : x + Math.cos(a) * 9, dz = s.hull ? s.hull.z : z + Math.sin(a) * 9;
          const dy = s.hull ? s.hull.y : y + 14 + Math.sin(t * 2 + s.id) * 0.4;
          _q.setFromEuler(_e.set(0.12, -a, 0.2, 'YXZ'));
          this.drones.add(dx, dy, dz, _q, 1.2, 1.2, 1.2);
          // The sweep: a ring going out along the ground under it, once a second.
          const k = (t * 0.8 + s.id * 0.37) % 1;
          r.add(x, y + 0.1, z, IDENTITY_Q, 2 + k * 40, 1, 2 + k * 40, s.hostile ? HOSTILE : SONAR, (1 - k) * 0.5);
          b.add(dx, y, dz, IDENTITY_Q, 0.03, dy - y, 0.03, s.hostile ? HOSTILE : SONAR, 0.25);
          break;
        }
        case 'procurement_pod': {
          r.add(x, y + 0.08, z, IDENTITY_Q, 1.6, 1, 1.6, color, 0.6 + 0.4 * Math.sin(t * 8));
          if (!s.live) {
            const k = 1 - warn;
            this.pods.add(x, y + k * k * 160, z, IDENTITY_Q, 1, 1, 1);
            b.add(x, y + k * k * 160 + 1.5, z, IDENTITY_Q, 0.3, 18 * k + 1, 0.3, AMBER, 0.7);
          } else {
            this.pods.add(x, y, z, IDENTITY_Q, 1, 1, 1);
            if (s.blasts === 0) {
              s.blasts = 1;
              this.blast(x, y + 0.6, z, 2.2, 0.5, AMBER);
              this.options.playAudio?.('pvp.streak.pod.land', s.pos);
            }
            if (live > 6) this.active.delete(s.id);
          }
          break;
        }
        case 'sentry': {
          this.sentries.add(x, y, z, IDENTITY_Q, 1, 1.25, 1);
          // The laser sight: at the nearest enemy of the sentry's side in reach, or sweeping.
          let aim = t * 0.8 + s.id, pitch = 0, reach = 25;
          if (players) {
            let near: RemotePvpPlayer | null = null, nd = 25 * 25;
            for (const p of players.players.values()) {
              if (!p.visible || p.jammed || (!this.ffa && p.team === s.team) || p.slot === s.owner) continue;
              const d = _v.copy(p.position).sub(s.pos).lengthSq();
              if (d < nd) { near = p; nd = d; }
            }
            if (near) {
              _v.copy(near.position).setY(near.position.y + 1).sub(_w.set(x, y + 1.15, z));
              reach = _v.length();
              aim = Math.atan2(-_v.x, -_v.z);
              pitch = Math.asin(Math.max(-1, Math.min(1, _v.y / (reach || 1))));
            }
          }
          _q.setFromEuler(_e.set(pitch, aim, 0, 'YXZ'));
          this.sentryGuns.add(x, y + 1.15, z, _q, 1, 1, 1);
          // The beam's own axis is +Y: stood along the guns' line.
          _v.set(0, 0, -1).applyQuaternion(_q);
          _q.setFromUnitVectors(_up, _v);
          b.add(x + _v.x * 1.1, y + 1.15 + _v.y * 1.1, z + _v.z * 1.1, _q, 0.012, reach, 0.012, HOSTILE, s.hostile ? 0.9 : 0.5);
          break;
        }
        case 'airstrike':
        case 'warthog': {
          const hog = s.streak === 'warthog';
          const lane = PVP_STRAFE_RUNS[s.streak];
          const radius = lane.radius;
          const half = (lane.count * lane.spacing) / 2;
          if (!s.live) {
            // The flare: a red ring closing on the mark, and the lane it will run.
            r.add(x, y + 0.1, z, IDENTITY_Q, radius * (2 - warn), 1, radius * (2 - warn), HOSTILE, 0.5 + 0.5 * Math.sin(t * 16));
            r.add(x, y + 0.1, z, IDENTITY_Q, radius, 1, radius, HOSTILE, 0.9);
            b.add(x, y, z, IDENTITY_Q, 0.08, 40, 0.08, HOSTILE, 0.5 + 0.4 * Math.sin(t * 12));
            const beat = Math.floor(s.age * 2);
            if (beat !== s.lastBeat) {
              s.lastBeat = beat;
              this.options.playAudio?.('pvp.streak.siren', s.pos);
            }
          } else {
            this.run(s, lane);
            // The aircraft crosses overhead along the lane as the blasts walk under it.
            const speed = hog ? 95 : 70;
            const k = -half - 60 + live * speed;
            _q.setFromEuler(_e.set(0, Math.atan2(-s.dir.x, -s.dir.z), 0));
            for (let i = 0; i < (hog ? 1 : 2); i++) {
              const off = (i - 0.5) * (hog ? 0 : 16);
              (hog ? this.warthogs : this.flyers).add(x + s.dir.x * k - s.dir.z * off, y + (hog ? 38 : 60), z + s.dir.z * k + s.dir.x * off, _q, hog ? 9 : 7, 7, hog ? 9 : 7);
            }
          }
          break;
        }
        case 'distraint_drop': {
          if (!s.live) {
            const k = 1 - warn;
            r.add(x, y + 0.1, z, IDENTITY_Q, 4, 1, 4, color, 0.8);
            r.add(x, y + 0.1, z, IDENTITY_Q, 4 * (1 + k * 2), 1, 4 * (1 + k * 2), EMBER, 0.6 * warn);
            // The trail of the fall: a column that thickens as the Frame comes down it.
            b.add(x, y, z, IDENTITY_Q, 0.3 + warn * 0.9, 260, 0.3 + warn * 0.9, EMBER, 0.35 + 0.4 * warn);
            b.add(x, y + k * k * 240, z, IDENTITY_Q, 1.6, 30, 1.6, 0xffc27a, 0.8);
          } else {
            if (s.blasts === 0) {
              s.blasts = 1;
              this.blast(x, y + 1.5, z, 7, 0.8, EMBER);
              this.options.explosion?.(_v.copy(s.pos), 6, s.streak);
              this.options.playAudio?.('pvp.streak.frame.land', s.pos);
            }
            const k = Math.min(1, live / 0.9);
            r.add(x, y + 0.2, z, IDENTITY_Q, 4 + k * 14, 1, 4 + k * 14, 0xffc27a, (1 - k) * 1.4);
            if (live > 1.2) this.active.delete(s.id);
          }
          break;
        }
        case 'orbital_lance': {
          if (!s.live) {
            b.add(x, y, z, IDENTITY_Q, 0.06, 300, 0.06, HOSTILE, 0.6 + 0.4 * Math.sin(t * 22));
            r.add(x, y + 0.1, z, IDENTITY_Q, 4 * (2 - warn), 1, 4 * (2 - warn), HOSTILE, 0.9);
          } else {
            // The pillar: a white core in an ember sheath, shaking.
            const wob = 1 + 0.12 * Math.sin(t * 40 + s.id);
            b.add(x, y, z, IDENTITY_Q, 0.9 * wob, 300, 0.9 * wob, 0xfff1dc, 1);
            b.add(x, y, z, IDENTITY_Q, 2.2 * wob, 300, 2.2 * wob, EMBER, 0.45);
            r.add(x, y + 0.15, z, IDENTITY_Q, 3.5 + Math.sin(t * 18) * 0.6, 1, 3.5 + Math.sin(t * 18) * 0.6, 0xffc27a, 1);
            const beat = Math.floor(live * 5);
            if (beat !== s.lastBeat) {
              s.lastBeat = beat;
              this.blast(x + Math.sin(beat * 2.4) * 2, y + 0.8, z + Math.cos(beat * 2.4) * 2, 2.4, 0.35, EMBER);
              if (beat % 5 === 0) this.options.playAudio?.('pvp.streak.lance', s.pos);
            }
          }
          break;
        }
        case 'ac130': {
          if (s.hull) {
            // The server's gunship: drawn where it is, nose along the circle it turns about the mark.
            const a = Math.atan2(s.hull.z - z, s.hull.x - x);
            _q.setFromEuler(_e.set(0, -a, 0.35, 'YXZ'));
            this.gunships.add(s.hull.x, s.hull.y, s.hull.z, _q, 16, 12, 16);
          } else {
            const a = t * 0.16 + s.id;
            _q.setFromEuler(_e.set(0, -a, 0.35, 'YXZ'));
            this.gunships.add(x + Math.cos(a) * 85, y + 95, z + Math.sin(a) * 85, _q, 16, 12, 16);
          }
          break;
        }
        case 'tactical_nuke': {
          if (!s.live) {
            const left = Math.ceil(s.warning - s.age);
            if (left !== s.lastBeat) {
              s.lastBeat = left;
              this.options.notice?.(`NOTICE OF SITE LIQUIDATION · ${left}`, true, 1.2);
              this.options.playAudio?.('pvp.nuke.siren');
            }
            b.add(x, y, z, IDENTITY_Q, 0.4, 400, 0.4, HOSTILE, 0.5 + 0.5 * Math.sin(t * (6 + warn * 20)));
            r.add(x, y + 0.2, z, IDENTITY_Q, 30 * (1.2 - warn), 1, 30 * (1.2 - warn), HOSTILE, 1);
          } else {
            if (s.blasts === 0) {
              s.blasts = 1;
              this.nukeWhite = NUKE_WHITE_SEC;
              this.options.playAudio?.('pvp.nuke.detonate');
              this.options.explosion?.(_v.copy(s.pos), 200, s.streak);
            }
            // The fireball, for whoever is far enough to see it before the white.
            this.blastBatch.add(x, y, z, IDENTITY_Q, 20 + live * 120, 20 + live * 90, 20 + live * 120, 0xfff1dc, Math.max(0, 1 - live / 3));
            if (live > NUKE_WHITE_SEC + 1) this.active.delete(s.id);
          }
          break;
        }
      }
    }
    if (this.nukeWhite > 0) {
      // Up in a quarter of a second, then down slowly.
      const since = NUKE_WHITE_SEC - this.nukeWhite;
      white = since < 0.25 ? since / 0.25 : Math.max(0, this.nukeWhite / (NUKE_WHITE_SEC - 0.25));
      this.nukeWhite = Math.max(0, this.nukeWhite - dt);
    }
    if (white !== this.flash) {
      this.flash = white;
      this.options.setFlash?.(white);
    }

    // Blasts: a ball that swells and goes out.
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const bl = this.blasts[i];
      bl.age += dt;
      const k = bl.age / bl.life;
      if (k >= 1) {
        this.blasts.splice(i, 1);
        continue;
      }
      const size = bl.size * (0.35 + 0.65 * Math.sqrt(k));
      this.blastBatch.add(bl.x, bl.y, bl.z, IDENTITY_Q, size, size, size, bl.color, (1 - k) * (1 - k) * 1.4);
      r.add(bl.x, bl.y - bl.size * 0.3, bl.z, IDENTITY_Q, bl.size * (0.5 + k * 1.6), 1, bl.size * (0.5 + k * 1.6), 0xffc27a, (1 - k) * 0.8);
    }

    // Sonar: the ring going out from where it was pinged.
    if (this.sonarAge < SONAR_RING_SEC) {
      this.sonarAge += dt;
      const k = Math.min(1, this.sonarAge / SONAR_RING_SEC);
      const radius = PVP_BRAIN_CHIPS.sonar.radiusM * k;
      r.add(this.sonarAt.x, this.sonarAt.y - 1, this.sonarAt.z, IDENTITY_Q, radius, 1, radius, SONAR, (1 - k) * 1.2 + 0.1);
      r.add(this.sonarAt.x, this.sonarAt.y + 0.4, this.sonarAt.z, IDENTITY_Q, radius * 0.96, 1, radius * 0.96, SONAR, (1 - k) * 0.6);
    }
    if (players) {
      for (const p of players.players.values()) {
        if (!p.visible || !players.isEnemy(p)) continue;
        const stand = p.stance === 'stand';
        const cy = p.position.y + (stand ? 0.95 : 0.6), sy = stand ? 1 : 0.65;
        // Outlines through walls: only the enemies this screen has been shown (a ping, a drone), never a jammed one.
        if (players.isTagged(p)) this.outlines.add(p.position.x, cy, p.position.z, IDENTITY_Q, 1, sy, 1, SONAR, 0.9);
        // Thermal: heat inside 28 m, drawn with the depth test on, so a wall hides it.
        if (this.thermalOn && local && _v.copy(p.position).sub(local.origin).lengthSq() <= PVP_BRAIN_CHIPS.thermal.radiusM ** 2) {
          this.heat.add(p.position.x, cy, p.position.z, IDENTITY_Q, 0.95, sy, 0.95, 0xfff1dc, 1);
        }
      }
    }
    // Gun Kata: a lock on each target that tightens as the charge fills.
    if (local) {
      for (const p of this.kataTargets) {
        const size = 1.6 - this.chipCharge * 0.9;
        _q.setFromEuler(_e.set(0, Math.atan2(local.origin.x - p.position.x, local.origin.z - p.position.z), t * 3 + this.chipCharge * 4));
        this.reticles.add(p.position.x, p.position.y + 1.05, p.position.z, _q, size, size, size, HOSTILE, 0.5 + this.chipCharge * 0.5);
      }
      // The Signal Jammer: a dome of static round the player while it runs.
      if (this.jammerActive) {
        const flick = 0.14 + 0.08 * Math.sin(t * 61) * Math.sin(t * 17);
        this.domes.add(local.origin.x, local.origin.y - 1.6, local.origin.z, IDENTITY_Q, 3, 3, 3, 0x9fb4c8, flick);
      }
    }

    for (const batch of [b, r, this.blastBatch, this.drones, this.sentries, this.sentryGuns, this.flyers, this.warthogs, this.gunships, this.pods, this.outlines, this.heat, this.domes, this.reticles]) batch.end();
  }

  /** What the frame costs. */
  stats(): { drawCalls: number; materials: number; active: number } {
    let draws = 0;
    for (const o of this.root.children) if (o.visible) draws++;
    return { drawCalls: draws, materials: this.materials.length, active: this.active.size };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.thermalOn) this.options.setThermal?.(false);
    this.options.setFlash?.(0);
    this.scene.remove(this.root);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const o of this.root.children) (o as THREE.InstancedMesh).dispose?.();
    this.active.clear();
  }
}
