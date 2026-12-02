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
 * Every Brain Chip's co-op visibility and authority contract (all 15 chips).
 * Checked by `src/net/world/implants.test.ts` so no new chip can ship without a co-op row.
 */
export const REMOTE_CHIPS: Readonly<Record<ChipId, RemoteAbilitySpec>> = {
  sonar: {
    visual: 'Expanding cyan sweep ring + shared red/grey ragdoll dead-or-alive highlights',
    audio: 'sonar_ping + feed line',
    hostAuthoritative: false,
    wire: 'sonar',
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
    visual: 'Emerald 24 m tactical sync ring + "+25% chip charge" team notice + passive Sonar/Tag relay',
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
  | { t: 'implant'; kind: 'tag'; enemyUid: number; slot?: number }
  | { t: 'implant'; kind: 'scramble'; enemyUid: number; outcome: string; line: string; at: Vec; slot?: number }
  | { t: 'implant'; kind: 'decoy'; at: Vec; duration: number; volatile: boolean; slot?: number }
  | { t: 'implant'; kind: 'bulwark'; at: Vec; yaw: number; hp: number; duration: number; slot?: number }
  | { t: 'implant'; kind: 'blink'; from: Vec; to: Vec; slot?: number }
  | { t: 'implant'; kind: 'uplink'; at: Vec; radius: number; share: number; slot?: number }
  | { t: 'implant'; kind: 'squadLeader'; at: Vec; radius: number; share: number; slot?: number };

const RATE_LIMIT_MS = 120;
const _up = new THREE.Vector3(0, 1, 0);

interface ChipsCoopAccess {
  current?: ChipId | null;
  chargeChip?(id: ChipId, seconds: number, meterShare?: number): void;
  tag?: {
    tagEnemy(enemy: import('../../core/gameplay').EnemyInstance, shared?: boolean): boolean;
  };
}

export class SharedImplants implements WorldModule {
  private readonly last = new Map<string, number>();

  constructor(private readonly w: WorldContext) {
    const { ctx, session } = w;
    const mySlot = () => session.lobby.me?.slot;

    // Outbound listeners for local Implants v2 events.
    w.listen('tag:applied', e => {
      if (e.shared || e.kind !== 'enemy') return; // Never echo an already-shared remote tag back onto the wire.
      w.send({ t: 'implant', kind: 'tag', enemyUid: e.uid, slot: mySlot() });
    });

    w.listen('scramble:triggered', e => {
      const at: Vec = e.position
        ? (e.position.toArray() as Vec)
        : (ctx.player.position.toArray() as Vec);
      w.send({
        t: 'implant', kind: 'scramble', enemyUid: e.uid,
        outcome: e.outcome, line: e.line, at, slot: mySlot(),
      });
    });

    w.listen('decoy:deployed', e => {
      w.send({
        t: 'implant', kind: 'decoy',
        at: e.position.toArray() as Vec, duration: e.duration, volatile: e.volatile, slot: mySlot(),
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

    // Inbound router (both host and guest).
    w.router.both('implant', (value, from, now) => {
      const player = w.playerOf(from, value.slot);
      if (!player || player.id === session.lobby.you) return;

      // Host validates rate limits & payloads before applying and relaying to other guests.
      if (session.hosting) {
        const key = `${from}:${value.kind}`;
        const prev = this.last.get(key) ?? -Infinity;
        if (now - prev < RATE_LIMIT_MS) return;
        this.last.set(key, now);
      }

      if (!this.validPayload(value)) return;
      this.applyRemote(value, player.name);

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
        return Number.isFinite(v.enemyUid) && typeof v.outcome === 'string' && typeof v.line === 'string' && validVec(v.at);
      case 'decoy':
        return validVec(v.at) && Number.isFinite(v.duration) && v.duration > 0 && v.duration <= 20;
      case 'bulwark':
        return validVec(v.at) && Number.isFinite(v.yaw) && Number.isFinite(v.hp) && v.hp > 0 && v.hp <= 2000;
      case 'blink':
        return validVec(v.from) && validVec(v.to);
      case 'uplink':
      case 'squadLeader':
        return validVec(v.at) && Number.isFinite(v.radius) && v.radius > 0 && v.radius <= 50 && Number.isFinite(v.share) && v.share > 0 && v.share <= 0.5;
    }
  }

  private applyRemote(v: ImplantEvent, name: string): void {
    const { ctx } = this.w;
    const chips = (ctx.contracts as { chips?: ChipsCoopAccess } | undefined)?.chips;

    switch (v.kind) {
      case 'tag': {
        const enemy = ctx.enemies.alive.find(e => e.uid === v.enemyUid);
        if (enemy && chips?.tag) {
          chips.tag.tagEnemy(enemy, true);
        }
        break;
      }
      case 'scramble': {
        const pos = new THREE.Vector3(...v.at);
        ctx.fx.ring?.(pos, _up, '#d838ff', 2.4);
        const enemy = ctx.enemies.alive.find(e => e.uid === v.enemyUid);
        if (enemy && chips?.tag) chips.tag.tagEnemy(enemy, true);
        ctx.hud.feed(`${name} scrambled target: "${v.line.slice(0, 64)}"`, '#d838ff');
        break;
      }
      case 'decoy': {
        const pos = new THREE.Vector3(...v.at);
        ctx.fx.ring?.(pos, _up, '#46e2ff', 2.2);
        ctx.hud.feed(`${name} deployed ${v.volatile ? 'volatile decoy' : 'decoy'}`, '#46e2ff');
        break;
      }
      case 'bulwark': {
        const pos = new THREE.Vector3(...v.at);
        ctx.fx.ring?.(pos, _up, '#39e0ff', 3.6);
        ctx.hud.feed(`${name} deployed bulwark shield`, '#39e0ff');
        break;
      }
      case 'blink': {
        const from = new THREE.Vector3(...v.from);
        const to = new THREE.Vector3(...v.to);
        ctx.fx.ring?.(from, _up, '#66f2ff', 1.8);
        ctx.fx.ring?.(to, _up, '#66f2ff', 2.0);
        break;
      }
      case 'uplink': {
        const origin = new THREE.Vector3(...v.at);
        ctx.fx.ring?.(origin, _up, '#4cffb0', Math.min(24, v.radius));
        const dist = ctx.player.position.distanceTo(origin);
        if (dist <= v.radius && chips?.current && chips.chargeChip) {
          chips.chargeChip(chips.current, 0, v.share);
          ctx.hud.feed(`${name} synced Uplink (+${Math.round(v.share * 100)}% chip charge)`, '#4cffb0');
        }
        break;
      }
      case 'squadLeader': {
        const origin = new THREE.Vector3(...v.at);
        const dist = ctx.player.position.distanceTo(origin);
        if (dist <= v.radius && chips?.current && chips.chargeChip) {
          chips.chargeChip(chips.current, 0, v.share);
        }
        break;
      }
    }
  }

  forgetPeer(id: string): void {
    for (const k of this.last.keys()) {
      if (k.startsWith(`${id}:`)) this.last.delete(k);
    }
  }
}

export const IMPLANT_WIRE: import('../pressure').WireClasses<ImplantEvent> = { implant: 'fact' };
