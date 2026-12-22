/**
 * Desert Raid (Mission 5 — Surplus) runtime director.
 *
 * Orchestrates all `dr.*` calls from `src/campaign/missions/desertRaid.ts` across the four
 * modular subsystems:
 *   - `DesertConvoy`      (`src/campaign/desert/convoy.ts`)      — 3-truck ally convoy, side-gate trucks, bandit chases
 *   - `DesertAirAndSquads`(`src/campaign/desert/airAndSquads.ts`)— escort gunships, Warthog breach, friendly squads, ending cutscene
 *   - `DesertSetpieces`   (`src/campaign/desert/setpieces.ts`)   — loudspeaker poles, bulldozer gate, water tower flood, Quist 5-outcome finale
 *   - `SaltbloodStyler`   (`src/campaign/desert/saltbloods.ts`)  — scarves, amber dust goggles & welded scrap armor
 *
 *   - `DesertOnFoot`      (`src/campaign/desert/onFoot.ts`)      — the Warren's mounted guns, snipers and ropes, cave lamps, Quist's sightings
 *
 * Also pulses loudspeaker poles whenever Quist speaks over the PA, handles bulkhead door breach-override fail-safes, and
 * tracks `quistCaptured` into Exfil and the town-flattening ending.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { Line } from '../enemies/commander/lines';
import type { OvertimeBossHud } from '../ui/state';
import { CARGO_PLANE, DESERT_Z } from '../world/map/desert/plan';
import { DesertAirAndSquads } from './desert/airAndSquads';
import { DesertConvoy } from './desert/convoy';
import { DesertOnFoot } from './desert/onFoot';
import { SaltbloodStyler } from './desert/saltbloods';
import { DesertSetpieces } from './desert/setpieces';
import type {
  AirAndSquadsController,
  ConvoyController,
  QuistHooks,
  QuistOutcome,
  SetpiecesController,
} from './desert/types';
import type { CampaignHud } from './hud';
import type { MissionRunner } from './runner';

/** Every `dr.*` script call supported by `DesertRaid.call`. */
export const DESERT_RAID_CALLS: ReadonlySet<string> = new Set([
  'dr.approachStage',
  'dr.approachStart',
  'dr.escortStart',
  'dr.banditsApproach',
  'dr.wallLoop',
  'dr.sideTruckWest',
  'dr.sideTruckEast',
  'dr.wallSurge',
  'dr.warthogGate',
  'dr.dropSquads',
  'dr.dismount',
  'dr.warrenStart',
  'dr.pumpStart',
  'dr.terracesStart',
  'dr.caveStart',
  'dr.planeStart',
  'dr.leave',
  'dr.perch',
  'dr.quistSeen',
  'dr.quistRuns',
  'dr.caveBreaker',
  'dr.exfilArrive',
  'dr.exfilChase',
  'dr.endingCutscene',
]);

/** Fallback aliases for keys Lane 4 (`setpieces.ts`) might pass into `QuistHooks.onLine`. */
const LINE_KEY_ALIASES: Readonly<Record<string, string>> = {
  'quist.pistol': 'quist.suicide',
  'quist.end.pistol': 'quist.suicide',
  'quist.end.grenade': 'quist.grenade',
  'quist.chase.1': 'quist.door1',
  'quist.chase.2': 'quist.door2',
  'quist.capture': 'quist.captured',
  'quist.speech1': 'quist.speech.1',
  'quist.speech2': 'quist.speech.2',
  'quist.speech3': 'quist.speech.3',
  'quist.speech4': 'quist.speech.4',
  'quist.reply1': 'quist.reply.1',
  'quist.reply2': 'quist.reply.2',
};

type DirectorPhase =
  | 'idle'
  | 'approach'
  | 'wall'
  | 'warren'
  | 'pump'
  | 'terraces'
  | 'cave'
  | 'plane'
  | 'exfil_arrive'
  | 'exfil_chase'
  | 'ending';

/** Seconds a bay has to stand empty before its door gives, whatever the books say: long enough that men still coming on are not missed. */
const BAY_EMPTY = 3.5;

const _v = new THREE.Vector3();

export class DesertRaid {
  readonly convoy: ConvoyController;
  readonly airAndSquads: AirAndSquadsController;
  readonly setpieces: SetpiecesController;
  readonly saltbloods: SaltbloodStyler;
  readonly foot: DesertOnFoot;

  private built = false;
  private speakWrapped = false;
  private phase: DirectorPhase = 'idle';
  private readonly emitted = new Set<string>();
  private readonly deferredSignals: string[] = [];

  // Plane bulkhead breach-override tracking (prevents any softlock)
  private door1Slammed = false;
  private door1Opened = false;
  private door1ClearClock = 0;
  private door2Slammed = false;
  private door2Opened = false;
  private door2ClearClock = 0;

  // Quist finale state — `quistCaptured` persists across an Exfil checkpoint reload
  quistCaptured = false;
  quistOutcome: QuistOutcome | null = null;

  constructor(
    private readonly ctx: Ctx,
    private readonly runner: MissionRunner,
    private readonly ui: CampaignHud,
  ) {
    this.convoy = new DesertConvoy(ctx, runner, ui);
    this.airAndSquads = new DesertAirAndSquads(ctx, runner, ui);
    this.setpieces = new DesertSetpieces(ctx, runner, ui);
    this.saltbloods = new SaltbloodStyler(ctx);
    this.foot = new DesertOnFoot(ctx, runner);
  }

  /** The Brine Hauler's bar, while it is on their tail. */
  get bossHud(): OvertimeBossHud | null {
    return this.convoy.bossHud ?? null;
  }

  ensureBuilt(): void {
    // Every time: a run opens with a `clear`, and the set has to be stood up again after it.
    this.setpieces.ensureBuilt();
    if (this.built) return;
    this.built = true;

    this.wrapSpeakForLoudspeakers();

    const op2 = typeof window !== 'undefined'
      ? (window as unknown as { __op2?: Record<string, unknown> }).__op2
      : undefined;
    if (op2) op2.desertRaid = this;
  }

  /** Intercepts CampaignHud.speak once so every Quist PA line pulses the nearest loudspeaker pole. */
  private wrapSpeakForLoudspeakers(): void {
    if (this.speakWrapped || !this.ui || typeof this.ui.speak !== 'function') return;
    this.speakWrapped = true;
    const origSpeak = this.ui.speak.bind(this.ui);
    this.ui.speak = (line: Line, done: () => void) => {
      if (line.speaker === 'quist') {
        this.setpieces.pulseLoudspeaker();
        if (this.ctx.audio?.has?.('walkietalkie_fire')) {
          this.ctx.audio.play('walkietalkie_fire', { pitch: 0.76, volume: 0.28, unaffectedByTime: true });
        }
      }
      origSpeak(line, done);
    };
  }

  private emitOnce(sig: string): void {
    if (this.emitted.has(sig)) return;
    this.emitted.add(sig);
    this.runner.signal(sig);
  }

  private resolveLine(key: string): Line | undefined {
    const normalized = LINE_KEY_ALIASES[key] ?? key;
    const fullId = normalized.startsWith('mission.desert_raid.')
      ? normalized
      : `mission.desert_raid.${normalized}`;
    return this.runner.mission.lines.find(l => l.id === fullId);
  }

  /** Off a set piece's own clock, through the mission's one radio queue: two queues had Quist and TIAMAT talking over each other. */
  private speakDirectorLine(key: string, now = false): void {
    const line = this.resolveLine(key);
    if (line) this.runner.voice(line.id, now);
  }

  private makeQuistHooks(): QuistHooks {
    return {
      onLine: (key: string, opts?: { now?: boolean }) => {
        this.speakDirectorLine(key, opts?.now === true);
      },
      onOutcome: (outcome: QuistOutcome) => {
        this.handleQuistOutcome(outcome);
      },
      onDoorSlam: (doorId: 'plane.door1' | 'plane.door2') => {
        if (doorId === 'plane.door1') {
          this.door1Slammed = true;
          this.door1ClearClock = 0;
          this.emitOnce('dr:door1_slam');
        } else if (doorId === 'plane.door2') {
          this.door2Slammed = true;
          this.door2ClearClock = 0;
          this.emitOnce('dr:door2_slam');
        }
      },
      onEscortLost: (reason: 'crushed' | 'shot') => {
        this.handleEscortLost(reason);
      },
    };
  }

  private handleEscortLost(reason: 'crushed' | 'shot'): void {
    if (!this.quistCaptured) return;
    this.quistCaptured = false;
    this.convoy.setQuistCaptured?.(false);
    this.speakDirectorLine(reason === 'crushed' ? 'tiamat.escort.crushed' : 'tiamat.escort.shot', true);
    this.emitOnce('dr:escort_lost');
  }

  private handleQuistOutcome(outcome: QuistOutcome): void {
    if (this.quistOutcome) return;
    this.quistOutcome = outcome;
    this.quistCaptured = outcome === 'captured';

    if (outcome === 'grenade_killed') {
      // Player died to Quist's grenade — checkpoint restarts `the_plane`, do not advance to exfil.
      this.emitOnce('dr:quist_grenade_killed');
      return;
    }

    if (outcome === 'killed') {
      // Cut off Quist's speech mid-word cleanly.
      this.runner.hush();
    }

    this.emitOnce(`dr:quist_${outcome}`);
    this.emitOnce('dr:quist_done');
  }

  private countLivingInHull(zMin: number, zMax: number): number {
    const alive = this.ctx.enemies?.alive;
    if (!alive) return 0;
    let count = 0;
    for (const e of alive) {
      if (!e.alive) continue;
      if (Math.abs(e.position.x) <= 6.5 && e.position.z >= zMin && e.position.z <= zMax) {
        count++;
      }
    }
    return count;
  }

  // -----------------------------------------------------------------------------------------------
  // Mission Script Call Dispatch (`dr.*`)
  // -----------------------------------------------------------------------------------------------

  call(name: string, arg?: string): void {
    this.ensureBuilt();
    switch (name) {
      case 'dr.approachStage':
        this.quistCaptured = false;
        this.quistOutcome = null;
        this.convoy.stageApproach?.();
        return;

      case 'dr.approachStart':
        this.quistCaptured = false;
        this.quistOutcome = null;
        this.phase = 'approach';
        this.convoy.startApproach();
        return;

      case 'dr.escortStart':
        this.airAndSquads.startEscort();
        return;

      case 'dr.banditsApproach': {
        const count = Number(arg);
        this.convoy.spawnBanditWave('approach', Number.isFinite(count) && count > 0 ? count : 4);
        return;
      }

      case 'dr.wallLoop':
        this.phase = 'wall';
        this.convoy.startWallLoop();
        return;

      case 'dr.sideTruckWest':
        this.convoy.spawnSideGateTruck('west');
        return;

      case 'dr.sideTruckEast':
        this.convoy.spawnSideGateTruck('east');
        return;

      case 'dr.wallSurge':
        this.convoy.surge?.(Number(arg) || 1);
        return;

      case 'dr.warthogGate':
        this.airAndSquads.strikeMainGate(() => {
          this.setpieces.shatterMainGate();
          this.emitDeferred('dr:gate_breached');
        });
        return;

      case 'dr.dropSquads':
        this.airAndSquads.dropWarrenSquads();
        return;

      case 'dr.dismount':
        this.phase = 'warren';
        this.convoy.dismountAtGate();
        return;

      case 'dr.warrenStart':
        this.phase = 'warren';
        this.setpieces.settleMainGate();
        this.foot.warren();
        this.airAndSquads.advanceSquads('warren');
        return;

      case 'dr.pumpStart':
        this.phase = 'pump';
        this.setpieces.settleMainGate();
        this.setpieces.armWaterTower();
        this.foot.pump();
        this.airAndSquads.advanceSquads('pumpyard');
        return;

      case 'dr.terracesStart':
        this.phase = 'terraces';
        this.setpieces.settleMainGate();
        this.setpieces.settleWaterTower();
        this.setpieces.clearSewerBeacon?.();
        this.foot.terraces();
        this.airAndSquads.advanceSquads('terraces');
        return;

      case 'dr.caveStart':
        this.phase = 'cave';
        this.setpieces.settleMainGate();
        this.setpieces.settleWaterTower();
        this.setpieces.clearSewerBeacon?.();
        this.setpieces.drySewer?.();
        this.foot.cave();
        this.airAndSquads.advanceSquads('cave');
        return;

      case 'dr.planeStart':
        this.phase = 'plane';
        this.quistCaptured = false;
        this.quistOutcome = null;
        this.door1Slammed = false;
        this.door1Opened = false;
        this.door1ClearClock = 0;
        this.door2Slammed = false;
        this.door2Opened = false;
        this.door2ClearClock = 0;
        this.setpieces.settleMainGate();
        this.setpieces.settleWaterTower();
        this.setpieces.clearSewerBeacon?.();
        this.setpieces.drySewer?.();
        this.foot.plane();
        // One Quist at a time.
        this.foot.sightings.clear();
        this.setpieces.startPlaneChase(this.makeQuistHooks());
        return;

      case 'dr.leave':
        if (arg) this.foot.leave(arg);
        return;

      case 'dr.perch':
        this.foot.perch();
        return;

      case 'dr.quistSeen':
        if (arg) this.foot.see(arg);
        return;

      case 'dr.quistRuns':
        this.foot.sightings.bolt();
        return;

      case 'dr.caveBreaker':
        this.foot.lamps.cut();
        return;

      case 'dr.exfilArrive':
        this.phase = 'exfil_arrive';
        this.foot.exfil();
        this.setpieces.settleMainGate();
        this.setpieces.settleWaterTower();
        this.setpieces.clearSewerBeacon?.();
        this.convoy.arriveForExfil(this.quistCaptured);
        // Coming back at the gate after the rig, there is nobody to walk to the truck and nobody in the way.
        if (this.convoy.resumesAtGate) this.setpieces.boardCapturedQuistToConvoy?.();
        else if (this.quistCaptured) {
          this.emitOnce('dr:escort_active');
        }
        return;

      case 'dr.exfilChase': {
        this.phase = 'exfil_chase';
        this.setpieces.boardCapturedQuistToConvoy?.();
        this.convoy.setQuistCaptured?.(this.quistCaptured);
        this.convoy.startExfilChase(this.quistCaptured);
        return;
      }

      case 'dr.endingCutscene': {
        this.phase = 'ending';
        this.convoy.enterEndingCruise?.();
        if (this.quistCaptured) {
          this.emitOnce('dr:ending_quist_captured');
        }
        const getQuistBedPos = this.convoy.getQuistBedPosition
          ? (out: THREE.Vector3) => this.convoy.getQuistBedPosition!(out)
          : undefined;
        const getTruckYaw = () => this.convoy.getTruckYaw();
        this.airAndSquads.startEndingCutscene(
          (out: THREE.Vector3) => this.convoy.getTruckPosition(out),
          this.quistCaptured,
          () => {
            this.emitDeferred('dr:ending_done');
          },
          getQuistBedPos,
          getTruckYaw,
        );
        return;
      }

      default:
        console.warn(`[desertRaid] unknown call "${name}"`);
    }
  }

  private emitDeferred(sig: string): void {
    if (this.emitted.has(sig) || this.deferredSignals.includes(sig)) return;
    this.deferredSignals.push(sig);
  }

  // -----------------------------------------------------------------------------------------------
  // Per-frame Update
  // -----------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (!this.built) return;

    if (this.deferredSignals.length > 0) {
      const pending = this.deferredSignals.splice(0);
      for (const sig of pending) this.emitOnce(sig);
    }

    this.convoy.update(dt);
    this.airAndSquads.update(dt);
    this.setpieces.update(dt);
    this.foot.update(dt);
    this.saltbloods.update();

    // Sync subsystem state -> mission runner signals (fail-safe against missed emits)
    if (this.phase === 'approach') {
      const pos = this.convoy.getTruckPosition(_v);
      if (pos.z <= DESERT_Z.convoyLoop + 6) {
        this.emitOnce('dr:approach_done');
      }
    }

    if (this.setpieces.gateBreached) {
      this.emitOnce('dr:gate_breached');
    }

    if (this.setpieces.towerDropped) {
      this.emitOnce('dr:tower_dropped');
    }

    if (this.setpieces.quistOutcome && !this.quistOutcome) {
      this.handleQuistOutcome(this.setpieces.quistOutcome);
    }

    // Cargo Plane bulkhead override fail-safe: clearing each compartment always unlocks its slammed door
    if (this.phase === 'plane') {
      if (this.door1Slammed && !this.door1Opened) {
        if (this.countLivingInHull(CARGO_PLANE.door1Z - 0.5, CARGO_PLANE.rampZ + 4) === 0) {
          this.door1ClearClock += dt;
          if (this.door1ClearClock >= BAY_EMPTY) {
            this.door1Opened = true;
            this.emitOnce('dr:door1_open');
          }
        } else {
          this.door1ClearClock = 0;
        }
      }
      if (this.door2Slammed && !this.door2Opened) {
        if (this.countLivingInHull(CARGO_PLANE.door2Z - 0.5, CARGO_PLANE.door1Z + 0.5) === 0) {
          this.door2ClearClock += dt;
          if (this.door2ClearClock >= BAY_EMPTY) {
            this.door2Opened = true;
            this.emitOnce('dr:door2_open');
          }
        } else {
          this.door2ClearClock = 0;
        }
      }
    }

    if (this.phase === 'exfil_arrive' && this.convoy.isPlayerBoarded()) {
      this.emitOnce('dr:exfil_boarded');
    }

    // The convoy says when the chase is over (`dr:exfil_clear`): it ends with the Brine Hauler, not with the gate.
  }

  // -----------------------------------------------------------------------------------------------
  // Lifecycle Cleanup
  // -----------------------------------------------------------------------------------------------

  clear(): void {
    this.phase = 'idle';
    this.emitted.clear();
    this.deferredSignals.length = 0;
    this.door1Slammed = false;
    this.door1Opened = false;
    this.door1ClearClock = 0;
    this.door2Slammed = false;
    this.door2Opened = false;
    this.door2ClearClock = 0;
    this.quistOutcome = null;

    this.convoy.clear();
    this.airAndSquads.clear();
    // Before the set: the cave's lamps hang on the same hook the gate and the tower listen on.
    this.foot.clear();
    this.setpieces.clear();
    this.saltbloods.clear();
  }

  /** A new run. The game also resets everything on the way back to a checkpoint, and then what the player has done has to outlive it. */
  reset(): void {
    const returning = this.ctx.campaign?.returning === true;
    if (!returning) this.quistCaptured = false;
    this.clear();
    if (!returning) this.convoy.reset();
    this.airAndSquads.reset();
    this.setpieces.reset();
  }
}
