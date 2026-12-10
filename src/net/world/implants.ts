/**
 * Co-op replication for Implants v2 (docs/proposals/implants-v2.md section 8):
 *   - Declarative visibility & authority tables (`REMOTE_CHIPS`, `REMOTE_IMPLANTS`)
 *   - Host-validated relay for shared Tags, Scramble outcomes/subtitles, Decoys, Bulwark shields,
 *     Blink warps, Uplink team chip-charge sync pulses, and Squad Leader team chip charges.
 *   - Team slow-mo (`slowmo` streak & `focus` chip) continues to flow exclusively through
 *     `SlowBoard` / `world/clock.ts` with the mandatory `"X used Y"` notice on every screen.
 */
import * as THREE from 'three';
import type { ChipId } from '../../contracts/chips';
import type { DreadChip } from '../../contracts/chipsCombat';
import { buildBulwarkMesh, buildDecoyMesh, BULWARK_DURATION, DECOY_DURATION, type BulwarkChip, type DecoyChip } from '../../contracts/chipsTactical';
import type { ImplantId } from '../../progression/implants';
import type { WorldContext, WorldModule } from './context';
import { validVec, type Vec } from './wire';

export interface RemoteAbilitySpec {
  /** What teammates see on their screen. */
  visual: string;
  /** What teammates hear (or 'none' for private analytical overlays). */
  audio: string;
  /** Whether the host validates/applies enemy-affecting outcomes. */
  hostAuthoritative: boolean;
  /** Wire transport mechanism. */
  wire: 'sonar' | 'clock' | 'implant' | 'boom' | 'kit' | 'local';
}

/**
 * Every Brain Chip's co-op visibility and authority contract (all 16 chips).
 * Checked by `src/net/world/implants.test.ts` so no new chip can ship without a co-op row.
 */
export const REMOTE_CHIPS: Readonly<Record<ChipId, RemoteAbilitySpec>> = {
  sonar: {
    visual: 'Expanding cyan sweep ring + shared red/grey ragdoll dead-or-alive highlights',
    audio: 'sonar_ping + feed line',
    hostAuthoritative: false,
    wire: 'sonar',
  },
  headlamp: {
    visual: 'Wide headlight flood cast ahead from remote contractor helmet regardless of weapon',
    audio: 'ui_toggle (local)',
    hostAuthoritative: false,
    wire: 'implant',
  },
  thermal: {
    visual: 'Private visor overlay (continuous through-wall outlines, VehicleVision target brackets & red-alive / grey-dead readout); remote helmet-tap gesture',
    audio: 'thermal_activate (local)',
    hostAuthoritative: false,
    wire: 'local',
  },
  focus: {
    visual: 'Shared team slow-mo grade + "X used Focus" team notice',
    audio: 'time_warp_in / time_warp_out',
    hostAuthoritative: true,
    wire: 'clock',
  },
  kata: {
    visual: 'Remote gun-kata stance + rapid gunfire bursts',
    audio: 'Remote weapon fire via remoteFire',
    hostAuthoritative: true,
    wire: 'local',
  },
  tag: {
    visual: 'Persistent through-wall gold Tag telemetry card (HP, plates, weak spots) on teammates',
    audio: 'ui_confirm + shared tag notice',
    hostAuthoritative: true,
    wire: 'implant',
  },
  scramble: {
    visual: 'Violet cranial lightning arcs + overhead unhinged subtitle + shared Tag',
    audio: 'scramble glitch FX + host-synced enemy chaos',
    hostAuthoritative: true,
    wire: 'implant',
  },
  decoy: {
    visual: 'Cyan holographic contractor decoy drawing host AI fire',
    audio: 'ui_confirm + volatile blast via boom when paired with Blast Boots',
    hostAuthoritative: true,
    wire: 'implant',
  },
  bloodhound: {
    visual: 'Glowing crimson blood trails on wounded enemies',
    audio: 'perk_butcher',
    hostAuthoritative: true,
    wire: 'implant',
  },
  cookOff: {
    visual: 'Staggered enemy ordnance detonations',
    audio: 'Explosion audio via host boom sync',
    hostAuthoritative: true,
    wire: 'boom',
  },
  dread: {
    visual: 'Violet acoustic shock ring + enemies panicking/surrendering',
    audio: 'Outpost surrender/panic chatter + Dread feed notice',
    hostAuthoritative: true,
    wire: 'implant',
  },
  strafingRun: {
    visual: 'Explosive airborne tracer blasts (6/frame cap)',
    audio: 'Explosion audio via host boom sync',
    hostAuthoritative: true,
    wire: 'boom',
  },
  phase: {
    visual: 'Remote contractor body shifts to translucent refractive shimmer',
    audio: 'perk_slowmo cloak shimmer',
    hostAuthoritative: false,
    wire: 'implant',
  },
  bulwark: {
    visual: 'Translucent cyan one-way shield wall blocking host enemy fire',
    audio: 'ui_confirm + shield impact sparks',
    hostAuthoritative: true,
    wire: 'implant',
  },
  blink: {
    visual: 'Start & arrival cyan distortion rings at warp endpoints',
    audio: 'ui_confirm warp burst',
    hostAuthoritative: false,
    wire: 'implant',
  },
  uplink: {
    visual: 'Emerald 24 m tactical sync ring + "+25% brain chip charge" team notice + passive Sonar/Tag relay',
    audio: 'ui_confirm + feed notice',
    hostAuthoritative: false,
    wire: 'implant',
  },
};

/** Visible Hardware & Streak Implants with distinct co-op replication rules. */
export const REMOTE_IMPLANTS: Readonly<Partial<Record<ImplantId, RemoteAbilitySpec>>> = {
  slowmo: {
    visual: 'Shared team slow-mo grade + "X earned SLOWMO" team notice (only when fitted)',
    audio: 'perk_slowmo',
    hostAuthoritative: true,
    wire: 'clock',
  },
  jumpJet: {
    visual: 'Back twin-cell thruster plumes on remote body',
    audio: 'Thruster loop',
    hostAuthoritative: false,
    wire: 'kit',
  },
  blastBoots: {
    visual: 'Landing/slam shockwave blasts replicated via boom',
    audio: 'Explosion audio via boom',
    hostAuthoritative: true,
    wire: 'boom',
  },
  kineticPlating: {
    visual: '9 m kinetic discharge shockwave via boom',
    audio: 'Explosion audio via boom',
    hostAuthoritative: true,
    wire: 'boom',
  },
  cloakWeave: {
    visual: 'Remote contractor body dims to active-baffle camouflage',
    audio: 'none',
    hostAuthoritative: false,
    wire: 'kit',
  },
  fieldMedic: {
    visual: '3x faster revive hold ring + +75 armour flash on revived teammate',
    audio: 'Revive confirmation',
    hostAuthoritative: true,
    wire: 'kit',
  },
  squadLeader: {
    visual: '20 m emerald team chip-charge pulse on coordinated kills',
    audio: 'style_bonus',
    hostAuthoritative: false,
    wire: 'implant',
  },
  deadeye: {
    visual: 'Gold-cyan piercing rail beam tracer',
    audio: 'perk_slowmo',
    hostAuthoritative: true,
    wire: 'implant',
  },
};

export type ImplantEvent =
  /** `v`: the uid is a vehicle's (enemy and vehicle uids count apart and can be the same number). */
  | { t: 'implant'; kind: 'tag'; enemyUid: number; v?: 1; slot?: number }
  /**
   * A Scramble. Guest to host: please scramble this target with this outcome (the host checks it and runs it as that guest's
   * doing, contracts/scramble.ts `applyRemote`). Host to guests (its own cast, or a guest's relayed): draw it.
   */
  | { t: 'implant'; kind: 'scramble'; enemyUid: number; v?: 1; outcome: string; line: string; at: Vec; slot?: number }
  /**
   * A Decoy. Guest to host: please stand a hologram here (`yaw` the way it faces, `twin` the Phantom 3pc's second one); the host
   * checks it is near the caster and runs it for real as that guest's (contracts/chipsTactical.ts `applyRemote`). Host to
   * guests: draw the ring and say who. The hologram itself reaches every screen as a `prop`.
   */
  | { t: 'implant'; kind: 'decoy'; at: Vec; duration: number; volatile: boolean; yaw?: number; twin?: Vec; slot?: number }
  /** A Bulwark wall; the same, and the host holds its hp and time to what the chip can give. */
  | { t: 'implant'; kind: 'bulwark'; at: Vec; yaw: number; hp: number; duration: number; slot?: number }
  /** Dread. Guest to host: I broadcast from here; the host panics its own men within reach of the guest. Host to guests: draw it. */
  | { t: 'implant'; kind: 'dread'; at: Vec; comm2?: 1; mass?: 1; slot?: number }
  /**
   * Host to guests: a hologram (`what: 'decoy'`) or wall (`'wall'`) stands in the host's world (any player's, its own too),
   * `left` seconds of life, or (`off`) is gone: broken, spent, or let go. Guests only draw it; the host decides everything.
   * Said again every few seconds so a screen that missed it, or joined late, has it.
   */
  | { t: 'implant'; kind: 'prop'; id: number; what: 'decoy' | 'wall'; at: Vec; yaw: number; left: number; off?: 1; slot?: number }
  | { t: 'implant'; kind: 'blink'; from: Vec; to: Vec; slot?: number }
  | { t: 'implant'; kind: 'uplink'; at: Vec; radius: number; share: number; slot?: number }
  | { t: 'implant'; kind: 'squadLeader'; at: Vec; radius: number; share: number; slot?: number }
  | { t: 'implant'; kind: 'headlamp'; on: boolean; slot?: number };

const RATE_LIMIT_MS = 120;
/** A guest's Decoy, Bulwark or Dread: no chip is ready again sooner than this (their cooldowns are 16 to 22 s; charge trims, never to nothing). */
const CHIP_GAP_MS = 1500;
/** How far from the caster's last known place a guest's Decoy or Bulwark may be put (m): 5.5 ahead, a 3 m twin, a pose a few metres behind. */
const PLACE_REACH = 16;
/** How far a Dread's origin may be from the caster's last known place (m). */
const DREAD_REACH = 10;
/** The host says its holograms and walls again this often (ms), for a screen that missed one. */
const PROP_REPEAT_MS = 3000;
/** Guest: a drawn prop that has not been said again for this long past its time is dropped (s). */
const PROP_GRACE = 0.6;
const MAX_PROPS = 16;

interface ShownProp { what: 'decoy' | 'wall'; mesh: THREE.Group | null; left: number }
const _up = new THREE.Vector3(0, 1, 0);

interface ContractsCoopAccess {
  decoy?: Pick<DecoyChip, 'clones' | 'applyRemote'>;
  bulwark?: Pick<BulwarkChip, 'walls' | 'applyRemote'>;
  dread?: Pick<DreadChip, 'applyRemote'>;
  chips?: { chargeAllFitted?(fraction: number): void; headlamp?: boolean };
  tag?: { shareTag(kind: 'enemy' | 'vehicle', uid: number): boolean };
  scramble?: { applyRemote(uid: number, vehicle: boolean, outcome: string, line: string, from: string | null): boolean };
}

/** The longest Scramble line any outcome has, with room: a longer one is not a line the game wrote. */
const SCRAMBLE_LINE_MAX = 120;

export class SharedImplants implements WorldModule {
  private readonly last = new Map<string, number>();
  /** Host: what has been said to the guests, by the object that stands in the world. */
  private readonly told = new Map<object, { id: number; what: 'decoy' | 'wall' }>();
  private nextId = 1;
  private repeatAt = 0;
  private lastNow = 0;
  /** Guest: the holograms and walls the host says stand, by id. */
  private readonly shown = new Map<number, ShownProp>();

  constructor(private readonly w: WorldContext) {
    const { ctx, session } = w;
    const mySlot = () => session.lobby.me?.slot;

    // Outbound listeners for local Implants v2 events.
    w.listen('tag:applied', e => {
      if (e.shared) return; // Never echo an already-shared remote tag back onto the wire.
      w.send({ t: 'implant', kind: 'tag', enemyUid: e.uid, ...(e.kind === 'vehicle' ? { v: 1 as const } : {}), slot: mySlot() });
    });

    // This browser's own cast only: a teammate's (`remote`) came over the wire and the host relays it to the rest.
    w.listen('scramble:triggered', e => {
      if (e.remote) return;
      const at: Vec = e.position
        ? (e.position.toArray() as Vec)
        : (ctx.player.position.toArray() as Vec);
      w.send({
        t: 'implant', kind: 'scramble', enemyUid: e.uid, ...(e.targetKind !== 'infantry' ? { v: 1 as const } : {}),
        outcome: e.outcome, line: e.line, at, slot: mySlot(),
      });
    });

    w.listen('decoy:deployed', e => {
      w.send({
        t: 'implant', kind: 'decoy',
        at: e.position.toArray() as Vec, duration: e.duration, volatile: e.volatile,
        ...(e.yaw !== undefined ? { yaw: e.yaw } : {}), ...(e.twin ? { twin: e.twin.toArray() as Vec } : {}), slot: mySlot(),
      });
    });

    w.listen('dread:cast', e => {
      w.send({
        t: 'implant', kind: 'dread', at: e.origin.toArray() as Vec,
        ...(e.comm2 ? { comm2: 1 as const } : {}), ...(e.massDefection ? { mass: 1 as const } : {}), slot: mySlot(),
      });
    });

    w.listen('bulwark:deployed', e => {
      w.send({
        t: 'implant', kind: 'bulwark',
        at: e.position.toArray() as Vec, yaw: e.yaw, hp: e.hp, duration: e.duration, slot: mySlot(),
      });
    });

    w.listen('blink:warped', e => {
      w.send({
        t: 'implant', kind: 'blink',
        from: e.from.toArray() as Vec, to: e.to.toArray() as Vec, slot: mySlot(),
      });
    });

    w.listen('uplink:pulse', e => {
      w.send({
        t: 'implant', kind: 'uplink',
        at: e.origin.toArray() as Vec, radius: e.radius, share: e.share, slot: mySlot(),
      });
    });

    w.listen('headlamp:tap', e => {
      w.send({ t: 'implant', kind: 'headlamp', on: e.on, slot: mySlot() });
    });

    // Inbound router (both host and guest).
    w.router.both('implant', (value, from, now) => {
      const player = w.playerOf(from, value.slot);
      if (!player || player.id === session.lobby.you) return;

      // Host validates rate limits & payloads before applying and relaying to other guests.
      if (session.hosting) {
        if (value.kind === 'prop') return; // The host says where holograms and walls are; a guest never does.
        const key = `${from}:${value.kind}`;
        const prev = this.last.get(key) ?? -Infinity;
        const gap = value.kind === 'decoy' || value.kind === 'bulwark' || value.kind === 'dread' ? CHIP_GAP_MS : RATE_LIMIT_MS;
        if (now - prev < gap) return;
        this.last.set(key, now);
      }

      if (!this.validPayload(value)) return;
      // What the host could not run (a Scramble's target gone, a cast from nowhere near its caster) is not shown to anyone else.
      if (!this.applyRemote(value, player.name, player.id, now) && session.hosting
        && (value.kind === 'scramble' || value.kind === 'decoy' || value.kind === 'bulwark' || value.kind === 'dread')) return;

      if (session.hosting) {
        w.relay({ ...value, slot: player.slot }, from);
      }
    });
  }

  private validPayload(v: ImplantEvent): boolean {
    switch (v.kind) {
      case 'tag':
        return Number.isFinite(v.enemyUid) && v.enemyUid >= 0;
      case 'scramble':
        return Number.isFinite(v.enemyUid) && typeof v.outcome === 'string' && typeof v.line === 'string'
          && v.line.length <= SCRAMBLE_LINE_MAX && validVec(v.at);
      case 'decoy':
        return validVec(v.at) && Number.isFinite(v.duration) && v.duration > 0 && v.duration <= 20
          && (v.yaw === undefined || Number.isFinite(v.yaw)) && (v.twin === undefined || validVec(v.twin));
      case 'dread':
        return validVec(v.at);
      case 'prop':
        return validVec(v.at) && Number.isFinite(v.id) && Number.isFinite(v.yaw) && Number.isFinite(v.left) && v.left >= 0 && v.left <= 30
          && (v.what === 'decoy' || v.what === 'wall');
      case 'bulwark':
        return validVec(v.at) && Number.isFinite(v.yaw) && Number.isFinite(v.hp) && v.hp > 0 && v.hp <= 2000;
      case 'blink':
        return validVec(v.from) && validVec(v.to);
      case 'uplink':
      case 'squadLeader':
        return validVec(v.at) && Number.isFinite(v.radius) && v.radius > 0 && v.radius <= 50 && Number.isFinite(v.share) && v.share > 0 && v.share <= 0.5;
      case 'headlamp':
        return typeof v.on === 'boolean';
    }
  }

  /** Shows (and, for the host's Scramble, runs) a teammate's ability here. False when a Scramble could not be had. */
  private applyRemote(v: ImplantEvent, name: string, from: string, now: number): boolean {
    const { ctx } = this.w;
    const contracts = ctx.contracts as ContractsCoopAccess | undefined;

    switch (v.kind) {
      case 'tag': {
        contracts?.tag?.shareTag(v.v ? 'vehicle' : 'enemy', v.enemyUid);
        break;
      }
      case 'scramble': {
        // The host runs it for real, as the caster's doing (kills and score theirs); a guest draws it. Tagged on both.
        if (!contracts?.scramble?.applyRemote(v.enemyUid, v.v === 1, v.outcome, v.line, from)) return false;
        const pos = new THREE.Vector3(...v.at);
        ctx.fx.ring?.(pos, _up, '#d838ff', 2.4);
        ctx.hud.feed(`${name} scrambled a target`, '#d838ff');
        break;
      }
      case 'decoy': {
        const pos = new THREE.Vector3(...v.at);
        // The host stands the real hologram up, as the caster's, where the caster really is.
        if (this.w.hosting) {
          if (!this.near(from, now, v.at, PLACE_REACH) || (v.twin && !this.near(from, now, v.twin, PLACE_REACH)) || !contracts?.decoy) return false;
          contracts.decoy.applyRemote(from, pos, v.yaw ?? 0, v.volatile === true, v.twin ? new THREE.Vector3(...v.twin) : null, v.duration);
        }
        ctx.fx.ring?.(pos, _up, '#46e2ff', 2.2);
        ctx.hud.feed(`${name} deployed ${v.volatile ? 'volatile decoy' : 'decoy'}`, '#46e2ff');
        break;
      }
      case 'bulwark': {
        const pos = new THREE.Vector3(...v.at);
        if (this.w.hosting) {
          if (!this.near(from, now, v.at, PLACE_REACH) || !contracts?.bulwark) return false;
          contracts.bulwark.applyRemote(from, pos, v.yaw, v.hp, v.duration);
        }
        ctx.fx.ring?.(pos, _up, '#39e0ff', 3.6);
        ctx.hud.feed(`${name} deployed bulwark shield`, '#39e0ff');
        break;
      }
      case 'dread': {
        const pos = new THREE.Vector3(...v.at);
        let reached = -1;
        if (this.w.hosting) {
          if (!this.near(from, now, v.at, DREAD_REACH) || !contracts?.dread) return false;
          reached = contracts.dread.applyRemote(pos, v.comm2 === 1, v.mass === 1);
        }
        ctx.render?.sweep?.(pos.clone().setY(pos.y + 1.6), 0xb838ff, 44, 26 * (v.comm2 === 1 ? 1.35 : 1));
        ctx.hud.feed(reached >= 0 ? `${name} broadcast Dread (${reached} panicked)` : `${name} broadcast Dread`, '#b838ff');
        break;
      }
      case 'prop': {
        if (!this.w.hosting) this.showProp(v);
        break;
      }
      case 'blink': {
        const from = new THREE.Vector3(...v.from);
        const to = new THREE.Vector3(...v.to);
        ctx.fx.ring?.(from, _up, '#66f2ff', 1.8);
        ctx.fx.ring?.(to, _up, '#66f2ff', 2.0);
        break;
      }
      case 'uplink':
      case 'squadLeader': {
        // A teammate's pulse charges every brain chip fitted here by its share, within its radius (chips.ts `chargeAllFitted`).
        const origin = new THREE.Vector3(...v.at);
        if (v.kind === 'uplink') ctx.fx.ring?.(origin, _up, '#4cffb0', Math.min(24, v.radius));
        if (ctx.player.alive && ctx.player.position.distanceTo(origin) <= v.radius && contracts?.chips?.chargeAllFitted) {
          contracts.chips.chargeAllFitted(v.share);
          ctx.hud.feed(`${name} synced ${v.kind === 'uplink' ? 'Uplink' : 'Squad Leader'} (+${Math.round(v.share * 100)}% brain chip charge)`, '#4cffb0');
        }
        break;
      }
      case 'headlamp': {
        const remote = this.w.session.remotes?.get(from);
        if (remote) remote.watcher.headlamp = v.on;
        break;
      }
    }
    return true;
  }

  /** Host: is this guest's body (last pose) within `reach` metres of `at`, and are they up? A caster the host has no body for is nowhere. */
  private near(id: string, now: number, at: Vec, reach: number): boolean {
    if (this.w.life(id).down) return false;
    const body = this.w.sender(id, now)?.char.root.position;
    return !!body && Math.hypot(body.x - at[0], body.y - at[1], body.z - at[2]) <= reach;
  }

  // ---- Holograms and walls on every screen ----------------------------------------------------------------------

  update(now: number): void {
    const dt = this.lastNow > 0 ? Math.min(0.25, (now - this.lastNow) / 1000) : 0;
    this.lastNow = now;
    if (this.w.hosting) this.hostSync(now);
    else this.guestStep(dt);
  }

  /** Host: tells the guests of each hologram and wall that stands, and of each that is gone, and repeats it now and then. */
  private hostSync(now: number): void {
    const contracts = this.w.ctx.contracts as ContractsCoopAccess | undefined;
    const repeat = now >= this.repeatAt;
    if (repeat) this.repeatAt = now + PROP_REPEAT_MS;
    const decoys = contracts?.decoy?.clones, walls = contracts?.bulwark?.walls;
    if (decoys) for (let i = 0; i < decoys.length; i++) {
      const c = decoys[i]!;
      const known = this.told.get(c);
      if (!known || repeat) this.say(c, 'decoy', c.position, c.yaw ?? 0, c.remaining, known);
    }
    if (walls) for (let i = 0; i < walls.length; i++) {
      const wall = walls[i]!;
      const known = this.told.get(wall);
      if (!known || repeat) this.say(wall, 'wall', wall.position, wall.yaw, wall.remaining, known);
    }
    if (this.told.size === 0) return;
    for (const [object, known] of this.told) {
      const still = known.what === 'decoy' ? decoys?.includes(object as never) : walls?.includes(object as never);
      if (still) continue;
      this.told.delete(object);
      this.w.send({ t: 'implant', kind: 'prop', id: known.id, what: known.what, at: [0, 0, 0], yaw: 0, left: 0, off: 1, slot: this.w.session.lobby.me?.slot });
    }
  }

  private say(object: object, what: 'decoy' | 'wall', at: THREE.Vector3, yaw: number, left: number, known?: { id: number; what: 'decoy' | 'wall' }): void {
    const entry = known ?? { id: this.nextId++, what };
    if (!known) this.told.set(object, entry);
    this.w.send({ t: 'implant', kind: 'prop', id: entry.id, what, at: [at.x, at.y, at.z], yaw, left: Math.max(0, left), slot: this.w.session.lobby.me?.slot });
  }

  /** Guest: draws (or, `off`, takes down) one of the host's holograms or walls. */
  private showProp(v: Extract<ImplantEvent, { kind: 'prop' }>): void {
    const have = this.shown.get(v.id);
    if (v.off) {
      if (have) this.drop(v.id, have);
      return;
    }
    if (have) { have.left = v.left + PROP_GRACE; return; }
    if (this.shown.size >= MAX_PROPS) return;
    const scene = this.w.ctx.render?.scene;
    const at = new THREE.Vector3(...v.at);
    const mesh = scene ? (v.what === 'decoy' ? buildDecoyMesh(at, v.yaw) : buildBulwarkMesh(at, v.yaw)) : null;
    if (mesh && scene) scene.add(mesh);
    this.shown.set(v.id, { what: v.what, mesh, left: Math.min(v.what === 'decoy' ? DECOY_DURATION : BULWARK_DURATION, v.left) + PROP_GRACE });
  }

  private guestStep(dt: number): void {
    for (const [id, prop] of this.shown) {
      prop.left -= dt;
      if (prop.mesh && prop.what === 'decoy') prop.mesh.rotation.y += dt * 0.4;
      if (prop.left <= 0) this.drop(id, prop);
    }
  }

  private drop(id: number, prop: ShownProp): void {
    this.shown.delete(id);
    const mesh = prop.mesh;
    if (!mesh) return;
    mesh.parent?.remove(mesh);
    mesh.traverse(o => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }

  resay(): void {
    const contracts = this.w.ctx.contracts as ContractsCoopAccess | undefined;
    if (contracts?.chips?.headlamp) {
      this.w.send({ t: 'implant', kind: 'headlamp', on: true, slot: this.w.session.lobby.me?.slot });
    }
  }

  dispose(): void {
    for (const [id, prop] of [...this.shown]) this.drop(id, prop);
  }

  forgetPeer(id: string): void {
    for (const k of this.last.keys()) {
      if (k.startsWith(`${id}:`)) this.last.delete(k);
    }
  }
}

export const IMPLANT_WIRE: import('../pressure').WireClasses<ImplantEvent> = { implant: 'fact' };
