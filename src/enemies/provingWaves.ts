/**
 * Wave director for "The Sandbox" (`proving_ground`).
 *
 * Waves NEVER start on their own. The Wave Control terminal (src/proving/waves/page.ts) drives `startWaves(rules)`,
 * `stopWaves(clearAlive)` and `setRules(rules)` (or emits `'proving:waves_control'`). What a wave holds is the chosen preset's
 * (src/proving/waves/rules.ts): the Crucible's list, Endless Humans' squads, a vehicle assault or a boss rush, each through the
 * base `Waves` loop and its hooks. Squads come in at the 8 survival gates (all, or the 4 farthest from the player).
 */
import * as THREE from 'three';
import type { Ctx, SpawnPoint } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import {
  assaultInfantry, assaultVehicles, ASSAULT_VEHICLE_CAP, bossRushBosses, cleanRules, crewFor, crucibleRulesFor, gateChoices, humansWave,
  lastWave, presetRules, PRESET_NAMES, type AssaultVehicle, type WaveControlRules,
} from '../proving/waves/rules';
import type { Enemy } from './Enemy';
import type { EnemyManager } from './EnemyManager';
import type { CrucibleRules } from './rules';
import type { GroundVehicle } from './vehicles/ground';
import { Waves } from './waves';

declare module '../core/contracts' {
  interface GameEvents {
    /** The Wave Control terminal's hook: start, stop, or change the waves on The Sandbox. Plain Crucible rules play the Crucible preset. */
    'proving:waves_control':
      | { action: 'start'; rules?: WaveControlRules | CrucibleRules }
      | { action: 'stop'; clearAlive?: boolean }
      | { action: 'rules'; rules: WaveControlRules | CrucibleRules };
  }
}

/** A gate used for a squad stays cold this long, so packs spread over the gates allowed. */
const GATE_COLD = 4;
/** Seconds between vehicles rolling out in Vehicle Assault. */
const VEHICLE_GAP = 3.5;
/** A vehicle's route ends this far short of where the player stood when it rolled out. */
const STOP_SHORT = 35;
const PACK_SPREAD = 3.2;
const MAX_GATES = 16;
/** Two spawn points closer than this are one gate. */
const GATE_SAME = 3;

const _p = new THREE.Vector3();

const isControl = (r: WaveControlRules | CrucibleRules): r is WaveControlRules => 'preset' in r;

export class ProvingGroundWaves extends Waves {
  /** The run's waves, for the terminal page (one game per page). */
  static current: ProvingGroundWaves | null = null;

  private wavesArmed = false;
  private boundCtx: Ctx | null = null;
  private control: WaveControlRules = presetRules('crucible');
  /** Plain Crucible rules handed in (the old hook and its test): they play as they are. */
  private legacy: CrucibleRules | null = null;
  private tallow: Promise<void> | null = null;

  // Gates: the map's ground spawn points, cold times, and scratch for the choice. Filled once.
  private gates: SpawnPoint[] = [];
  private gateXZ: { x: number; z: number }[] = [];
  private readonly gateCold = new Float64Array(MAX_GATES);
  private readonly choice: number[] = [];
  private readonly scratch: number[] = [];

  // Vehicle Assault: the column still to roll out, and the vehicles of the waves that are still alive.
  private readonly column: AssaultVehicle[] = [];
  private columnClock = 0;
  private readonly fleet: GroundVehicle[] = [];

  override init(ctx: Ctx): void {
    super.init(ctx);
    this.boundCtx = ctx;
    ProvingGroundWaves.current = this;
    ctx.events.on('proving:waves_control', msg => {
      if (msg.action === 'start') this.startWaves(msg.rules);
      else if (msg.action === 'stop') this.stopWaves(msg.clearAlive ?? false);
      else if (msg.action === 'rules') this.setRules(msg.rules);
    });
  }

  private get mgr(): EnemyManager {
    return this.boundCtx!.enemies as EnemyManager;
  }

  /** Whether the Wave Control terminal has armed active waves. */
  get active(): boolean {
    return this.wavesArmed;
  }

  /** The rules in play, or the ones the next Start plays. */
  get settings(): Readonly<WaveControlRules> {
    return this.control;
  }

  /** Enemies on the field: on foot, and the waves' vehicles still running. */
  get aliveCount(): number {
    let n = this.mgr.alive?.length ?? 0;
    for (const v of this.fleet) if (v.alive) n++;
    return n;
  }

  /** Still to come this wave: squads held back by the cap, bosses yet to land, vehicles yet to roll out. */
  get toCome(): number {
    return Math.max(0, this.mgr.queued ?? 0) + this.column.length;
  }

  /** No-op on automatic run start: waves stay idle until explicitly started by Wave Control. */
  override start(_rules?: CrucibleRules): void {
    this.wavesArmed = false;
    this.dropFleet();
    this.reset();
  }

  /**
   * Loads the Tallow zombies' models (EnemyManager.preloadTallow), once a page. The terminal asks for them when Wave Control
   * opens, and a start asks again (the same promise), so they are in long before wave 3 brings the first.
   */
  preloadTallow(): Promise<void> {
    this.tallow ??= this.mgr.preloadTallow?.() ?? Promise.resolve();
    return this.tallow;
  }

  /** Starts the waves on `rules` (a preset's, edited or not; plain Crucible rules play as the Crucible preset). */
  startWaves(rules: WaveControlRules | CrucibleRules = this.control): void {
    this.take(rules);
    void this.preloadTallow();
    this.wavesArmed = true;
    this.dropFleet();
    super.start(this.crucible());
  }

  /** Stops the waves at once. `clearAlive` removes every enemy (and enemy vehicle) too; otherwise they stay and fight. */
  stopWaves(clearAlive = false): void {
    this.wavesArmed = false;
    this.reset();
    this.dropFleet();
    if (clearAlive) {
      const enemies = this.boundCtx?.enemies;
      enemies?.killAll('lab');
      // A vehicle's crew bails out as it dies, after the first pass (as the Settings page's clear does).
      if ((enemies?.alive.length ?? 0) > 0) enemies?.killAll('lab');
    }
  }

  /**
   * New rules. Idle, they wait for Start. Running, a new preset or start wave starts over from that wave; the cap, the break, the
   * families and the gates change on the wave in play.
   */
  setRules(rules: WaveControlRules | CrucibleRules): void {
    const before = this.control;
    this.take(rules);
    if (!this.wavesArmed) {
      this.adopt(this.crucible());
      return;
    }
    if (this.legacy || before.preset !== this.control.preset || before.startWave !== this.control.startWave) {
      this.startWaves(this.legacy ?? this.control);
      return;
    }
    const next = this.crucible();
    this.adopt(next);
    if (this.phase === 'intermission' && this.nextWaveIn > next.breakSeconds && this.wave >= next.startWave) this.nextWaveIn = next.breakSeconds;
  }

  override update(): void {
    super.update();
    if (!this.wavesArmed) return;
    // The break is the one set here. Procurement stretches every break to its supply break (contracts/shop: 25 s) the frame after a
    // clear; on The Sandbox, where the shop is open and free at any time, Wave Control's own break wins. The first countdown is left alone.
    if (this.phase === 'intermission' && this.wave >= this.rules.startWave && this.nextWaveIn > this.rules.breakSeconds) this.nextWaveIn = this.rules.breakSeconds;
    if (this.column.length > 0) this.rollOut();
    // Endless Humans ends at round 10, here as there.
    if (this.phase === 'intermission' && this.wave >= lastWave(this.control.preset)) {
      this.boundCtx?.hud.feed(`${PRESET_NAMES[this.control.preset].toUpperCase()}: FINAL WAVE CLEARED`, '#7ad8ff');
      this.stopWaves(false);
    }
  }

  // --- The base loop's hooks ---------------------------------------------------------------------------------------

  protected override composeFor(wave: number): EnemyId[][] {
    const r = this.control;
    if (this.legacy || r.preset === 'crucible') return super.composeFor(wave);
    if (r.preset === 'humans') return humansWave(r, wave, Math.random);
    if (r.preset === 'vehicles') {
      this.column.length = 0;
      for (const v of assaultVehicles(wave)) this.column.push(v);
      this.columnClock = 1;
      return assaultInfantry(r, wave, Math.random);
    }
    return [];
  }

  protected override bossesOn(wave: number): EnemyId[] {
    if (this.legacy || this.control.preset === 'crucible') return super.bossesOn(wave);
    return this.control.preset === 'bosses' ? bossRushBosses(wave) : [];
  }

  protected override announcesDebuts(): boolean {
    return this.legacy !== null || this.control.preset === 'crucible';
  }

  protected override holdsClear(): boolean {
    if (this.column.length > 0) return true;
    for (const v of this.fleet) if (v.alive) return true;
    return false;
  }

  /** A squad comes in at one gate the rules allow, chosen at random among those not used in the last few seconds. */
  protected override spawnSquad(squad: readonly EnemyId[]): void {
    const point = squad[0] === 'drone' ? null : this.pickGate();
    if (!point) {
      super.spawnSquad(squad);
      return;
    }
    const m = this.mgr;
    const { director, player } = m.aiWorld;
    const nav = this.boundCtx!.world.nav;
    const bearing = Math.atan2(point.position.x - player.position.x, point.position.z - player.position.z);
    const group = director.makeSquad(squad.length, bearing);
    let last: Enemy | null = null;
    for (let i = 0; i < squad.length; i++) {
      _p.copy(point.position);
      if (i > 0) {
        const a = i * 2.399963;
        const r = PACK_SPREAD * Math.sqrt(i / 4);
        _p.x += Math.sin(a) * r;
        _p.z += Math.cos(a) * r;
        if (!nav.nearest(_p, 4, _p)) _p.copy(point.position);
      }
      const e: Enemy | null = m.pairUp(last, squad[i]!, _p, () => m.spawn(squad[i]!, _p));
      last = e;
      if (!e) continue;
      m.spawner.enter(e, point);
      director.joinSquad(e, group, i);
    }
  }

  // --- Inside -----------------------------------------------------------------------------------------------------

  private take(rules: WaveControlRules | CrucibleRules): void {
    if (isControl(rules)) {
      this.control = cleanRules(rules);
      this.legacy = null;
    } else {
      this.legacy = rules;
      this.control = { ...this.control, preset: 'crucible', startWave: rules.startWave };
    }
  }

  private crucible(): CrucibleRules {
    return this.legacy ?? crucibleRulesFor(this.control);
  }

  private pickGate(): SpawnPoint | null {
    const ctx = this.boundCtx!;
    if (this.gates.length === 0) {
      // The map lists each survival gate twice, as a ground spawn and as a gate (a walk-out entrance): one per place, the gate kept.
      for (const s of ctx.world.spawnPoints ?? []) {
        if (s.kind === 'air') continue;
        const same = this.gateXZ.findIndex(g => Math.hypot(g.x - s.position.x, g.z - s.position.z) < GATE_SAME);
        if (same >= 0) {
          if (s.kind === 'gate') this.gates[same] = s;
          continue;
        }
        if (this.gates.length >= MAX_GATES) continue;
        this.gates.push(s);
        this.gateXZ.push({ x: s.position.x, z: s.position.z });
      }
    }
    if (this.gates.length === 0) return null;
    const pp = ctx.player.position;
    const n = gateChoices(this.control.gates, this.gateXZ, pp.x, pp.z, this.choice, this.scratch);
    const now = ctx.time.elapsed;
    let warm = 0;
    for (let i = 0; i < n; i++) if (this.gateCold[this.choice[i]!]! <= now) warm++;
    let roll = Math.floor(Math.random() * (warm > 0 ? warm : n));
    let pick = this.choice[0]!;
    for (let i = 0; i < n; i++) {
      const g = this.choice[i]!;
      if (warm > 0 && this.gateCold[g]! > now) continue;
      if (roll-- === 0) {
        pick = g;
        break;
      }
    }
    this.gateCold[pick] = now + GATE_COLD;
    return this.gates[pick]!;
  }

  /** Vehicle Assault: the next vehicle of the column leaves a gate for where the player is, when the director has room for it. */
  private rollOut(): void {
    const ctx = this.boundCtx!;
    const vehicles = this.mgr.vehicles;
    if (!vehicles) {
      this.column.length = 0;
      return;
    }
    this.columnClock -= ctx.time.dt;
    if (this.columnClock > 0 || vehicles.live.length >= ASSAULT_VEHICLE_CAP) return;
    const gate = this.pickGate();
    if (!gate) {
      this.column.length = 0;
      return;
    }
    const kind = this.column.shift()!;
    const pp = ctx.player.position;
    const dx = pp.x - gate.position.x;
    const dz = pp.z - gate.position.z;
    const d = Math.hypot(dx, dz);
    const k = d > STOP_SHORT ? (d - STOP_SHORT) / d : 0;
    const gy = ctx.world.nav.groundHeight(gate.position.x, gate.position.y + 3, gate.position.z);
    const v = vehicles.spawnGround(kind, {
      x: gate.position.x, y: Number.isFinite(gy) ? gy : gate.position.y, z: gate.position.z,
      route: [{ x: gate.position.x + dx * k, z: gate.position.z + dz * k, hold: 0 }],
      tag: null, crew: crewFor(this.control, kind), crewTag: null, holds: false, holdYaw: NaN, parked: false,
      maxHostile: this.control.cap,
    });
    // Dead ones are dropped as new ones join, so the list never outgrows the director's limit.
    for (let i = this.fleet.length - 1; i >= 0; i--) if (!this.fleet[i]!.alive) this.fleet.splice(i, 1);
    this.fleet.push(v);
    this.columnClock = VEHICLE_GAP;
  }

  private dropFleet(): void {
    this.column.length = 0;
    this.fleet.length = 0;
  }
}
