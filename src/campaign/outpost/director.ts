/**
 * Runtime mission director for **The Outpost** (`Form 7742-C`, map `outpost`).
 *
 * Orchestrates the bespoke Level 1 boss sequence without touching Kill House Endless (`person.ts`):
 *   - `CommanderBoss` (`commanderBoss.ts`) — On-foot Commander (`CommanderOfficerModel`) + ~2.85 m
 *     Mk-IV Bastion Exo military combat mech suit (`CommanderSuitModel`) with visible windowed
 *     cockpit, War Room climb-in & glass-shattering minigun intro, stair pursuit to Comms Roof,
 *     and 3-phase rooftop boss battle with ballistic shield, rotary minigun, and dorsal 6-tube
 *     mortar rack.
 *   - Unified Boss Integrity HUD bar (`.fc-bar.fc-boss`) showing health, phase, shield/mortar/reactor
 *     status pips, and live tactical hints.
 */
import type { Ctx } from '../../core/contracts';
import { clamp } from '../../core/math';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { VehicleSystem } from '../../enemies/vehicles';
import { swapEnemyArchetype } from '../../enemies/outpost/overtime/models';
import { pose, soldierOf } from '../../enemies/outpost/soldier';
import type { Vector3 } from 'three';
import { div, Label, span } from '../../ui/dom';
import type { CampaignHud } from '../hud';
import type { MissionRunner } from '../runner';
import { placeContractor } from './wreck';
import { CommanderBoss, type CommanderBossHudState } from './commanderBoss';

/** Every `op.*` mission script call supported by `OutpostDirector`. */
export const OUTPOST_CALLS: ReadonlySet<string> = new Set([
  'op.stageCommander',
  'op.commanderIntro',
  'op.rooftop',
  'op.hideBoss',
]);

export class OutpostDirector {
  private disposed = false;
  private removeContractor?: () => void;

  private boss: CommanderBoss | null = null;

  // Signal guards (reset on clear / redeploy)
  private glassSignalled = false;
  private retreatSignalled = false;
  private rooftopSignalled = false;
  private phase3Signalled = false;
  private pilotUid: number | null = null;
  private pilotKilled = false;
  private unmarkPilot?: () => void;
  private readonly off: (() => void)[];
  private hudForcedHidden = false;

  // Boss Integrity HUD bar (reuses campaign.css `.fc-bar.fc-boss`, `.fc-pips`, `.fc-clause`)
  private readonly hudEl: HTMLElement;
  private readonly hudTitle: Label;
  private readonly hudPhase: Label;
  private readonly hudPct: Label;
  private readonly hudFill: HTMLElement;
  private readonly hudPipRow: HTMLElement;
  private readonly hudClause: Label;
  private readonly shieldPip: HTMLElement;
  private readonly mortarPip: HTMLElement;
  private readonly reactorPip: HTMLElement;
  private readonly shieldPipLabel: Label;
  private hudVisible = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly runner: MissionRunner,
    private readonly ui: CampaignHud,
  ) {
    // The first character load warms the kit shaders. Include a trooper because the pilot has no kit.
    void ctx.characters?.load?.(['outpost_commander', 'trooper']).catch(err => console.warn('[outpost] Commander model unavailable', err));
    void ctx.characters?.load?.(['contractor']).then(() => {
      if (!this.disposed) this.removeContractor = placeContractor(ctx);
    }).catch(err => console.warn('[outpost] Wreck model unavailable', err));
    const titleEl = span('fc-title', 'THE COMMANDER // MK-IV BASTION EXO');
    const phaseEl = span('fc-phase', '');
    const pctEl = span('fc-pct', '100%');
    const clauseEl = div('fc-clause');
    this.hudFill = div('fc-fill op-health');

    this.shieldPip = span('fc-pip', 'BALLISTIC SHIELD');
    this.mortarPip = span('fc-pip', 'MORTAR RACK');
    this.reactorPip = span('fc-pip', 'REAR REACTOR (2.5×)');
    this.shieldPipLabel = new Label(this.shieldPip);
    this.hudPipRow = div('fc-pips', this.shieldPip, this.mortarPip, this.reactorPip);

    this.hudEl = div(
      'fc-bar fc-boss op-boss',
      div('fc-head', titleEl, phaseEl, pctEl),
      div('fc-track', this.hudFill),
      this.hudPipRow,
      clauseEl,
    );
    this.hudTitle = new Label(titleEl);
    this.hudPhase = new Label(phaseEl);
    this.hudPct = new Label(pctEl);
    this.hudClause = new Label(clauseEl);
    this.ui.el.append(this.hudEl);
    this.off = [
      ctx.events.on('execution:start', ({ enemy }) => {
        if (enemy.uid === this.pilotUid) this.stopPleading();
      }),
      ctx.events.on('enemy:killed', ({ enemy }) => {
        if (enemy.uid !== this.pilotUid) return;
        this.stopPleading();
        this.pilotKilled = true;
      }),
    ];
    // Include the hidden suit and officer in the loading screen's first draw.
    this.boss = this.buildBoss();
    this.boss.warmModels();
  }

  private get manager(): EnemyManager {
    return this.ctx.enemies as EnemyManager;
  }

  private get vehicles(): VehicleSystem | null {
    return this.manager.vehicles ?? null;
  }

  /** Expose the live boss instance for debugging or tests. */
  get commanderBoss(): CommanderBoss | null {
    return this.boss;
  }

  private buildBoss(): CommanderBoss {
    return new CommanderBoss(this.ctx, this.vehicles, {
      onGlassShatter: () => {
        if (this.glassSignalled) return;
        this.glassSignalled = true;
        this.runner.signal('op:glassShattered');
      },
      onRetreatStart: () => {
        if (this.retreatSignalled) return;
        this.retreatSignalled = true;
        this.runner.signal('op:retreat');
      },
      onRooftopReady: () => {
        if (this.rooftopSignalled) return;
        this.rooftopSignalled = true;
        this.runner.signal('op:rooftopReady');
      },
      onShieldBroken: () => this.runner.signal('op:shield'),
      onPhaseChange: phase => {
        if (phase === 2) this.runner.signal('op:phase2');
        if (phase === 3 && !this.phase3Signalled) {
          this.phase3Signalled = true;
          this.runner.signal('op:phase3');
        }
      },
      onEject: () => {
        this.setHudVisible(false);
        this.runner.hush();
        this.ui.clearHint();
        this.runner.signal('op:eject');
      },
      onExploded: () => this.runner.signal('op:exploded'),
      onPilotLanded: at => this.landPilot(at),
    });
  }

  /** Hand off to a damageable officer on the standard humanoid rig. The execution system
   * owns targeting, input and the kneeling scene. A busy spawn pool retries next frame. */
  private landPilot(at: Vector3): boolean {
    const o = this.manager.outpost!;
    const e = this.manager.spawn('trooper', at);
    if (!e) return false;
    const s = soldierOf(e)!;
    const model = this.ctx.characters.has?.('outpost_commander') ? 'outpost_commander' : 'ot_officer';
    if (!swapEnemyArchetype(e, this.ctx, model, { clearPlates: true })) {
      for (const plate of e.plates) plate.mesh.visible = false;
      e.plates.length = 0;
    }
    e.armor = 0;
    e.health = 1;
    e.yaw = Math.atan2(this.ctx.player.position.x - at.x, this.ctx.player.position.z - at.z);
    s.silent = true;
    s.noLastStand = true;
    o.collapse(s, 'flee');
    // A normal cornered soldier eventually stands up and runs away.
    e.behaviours = [];
    e.mode = 'hold';
    e.face = 'player';
    s.corner = 'cower';
    pose(e, 'cower');
    // He hits the ground already folded up. Skip the blend from the pool's standing pose.
    e.char.root.rotation.y = e.yaw;
    e.char.anim.update(0.24, 0);
    this.ctx.campaign.enlist(e, 'commander');
    this.pilotUid = e.uid;
    if (o.executions.allowed()) this.ui.hint('Move close and press {melee} to execute, or shoot him.', 7);
    this.unmarkPilot = this.ctx.hud.follow(e.center, 'COMMANDER', '#ffb448');
    this.runner.signal('op:landed');
    return true;
  }

  private stopPleading(): void {
    if (this.runner.heardSignal('op:finishing')) return;
    this.unmarkPilot?.();
    this.unmarkPilot = undefined;
    this.ui.clearHint();
    this.runner.signal('op:finishing');
    this.runner.hush();
  }

  // -----------------------------------------------------------------------------------------------
  // Mission script call router (`op.*`)
  // -----------------------------------------------------------------------------------------------

  call(name: string, _arg?: string): void {
    if (this.disposed) return;
    switch (name) {
      case 'op.stageCommander':
        this.hudForcedHidden = false;
        this.boss?.stageInWarRoom();
        return;

      case 'op.commanderIntro':
        this.resetSignals();
        this.hudForcedHidden = false;
        this.boss?.startWarRoomIntro();
        return;

      case 'op.rooftop':
        // A continuous pursuit keeps the damage done on the stairs. Only
        // redeploys and direct starts need to create a new combat state.
        if (!this.boss?.onRooftop) {
          this.resetSignals();
          this.boss?.startRooftopDirect();
        }
        this.hudForcedHidden = false;
        return;

      case 'op.hideBoss':
        this.hudForcedHidden = true;
        this.setHudVisible(false);
        return;

      default:
        return;
    }
  }

  // -----------------------------------------------------------------------------------------------
  // Per-frame update & Boss Integrity HUD
  // -----------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (this.disposed || !this.boss) return;
    // A reverse dash under the sealing shutter, or the world's fall
    // recovery back at the LZ, can strand a solo player outside forever.
    // Co-op has its own regroup on the player who reached Sally Hall.
    const { player } = this.ctx;
    const checkpoint = this.runner.beat?.checkpoint;
    if (checkpoint && !this.ctx.coop?.world && player.alive && !player.parked && player.position.z > -11.4) {
      const mark = this.runner.mission.marks[checkpoint.at]!;
      if (mark.at[2] < -12) this.runner.host.place(mark);
    }
    this.boss.update(dt);
    this.updateHud(this.boss.hudState);
    // The lethal frame can precede the camera release, or follow it for a delayed execution.
    if (this.pilotKilled && !this.manager.outpost?.executions.active) {
      this.pilotKilled = false;
      this.pilotUid = null;
      this.runner.signal('op:bossDead');
    }
  }

  private setHudVisible(visible: boolean): void {
    if (this.hudVisible === visible) return;
    this.hudVisible = visible;
    this.hudEl.classList.toggle('on', visible);
  }

  private updateHud(s: CommanderBossHudState): void {
    const show = s.visible && !this.hudForcedHidden;
    this.setHudVisible(show);
    if (!show) return;

    this.hudTitle.set(s.label);
    const pct = Math.round(clamp((s.health / Math.max(s.maxHealth, 1)) * 100, 0, 100));
    this.hudPct.set(`${pct}%`);
    this.hudFill.style.transform = `scaleX(${s.health / s.maxHealth})`;

    // Shield pip
    if (s.shieldState === 'sheared') {
      this.shieldPipLabel.set('SHIELD SHEARED');
      this.shieldPip.classList.add('dead');
      this.shieldPip.classList.remove('hot');
    } else if (s.shieldState === 'cracked') {
      const shPct = Math.round(clamp((s.shieldHealth / Math.max(s.shieldMaxHealth, 1)) * 100, 0, 100));
      this.shieldPipLabel.set(`SHIELD CRACKED (${shPct}%)`);
      this.shieldPip.classList.remove('dead');
      this.shieldPip.classList.add('hot');
    } else {
      const shPct = Math.round(clamp((s.shieldHealth / Math.max(s.shieldMaxHealth, 1)) * 100, 0, 100));
      this.shieldPipLabel.set(`BALLISTIC SHIELD (${shPct}%)`);
      this.shieldPip.classList.remove('dead', 'hot');
    }

    // Mortar & Reactor pips
    this.mortarPip.classList.toggle('hot', s.mortarActive);
    this.reactorPip.classList.toggle('hot', s.reactorHot);

    const intro = s.stage.startsWith('intro_');
    this.hudPipRow.hidden = intro;
    this.hudEl.classList.toggle('op-danger', !!s.warning && !s.opening && !intro);
    this.hudEl.classList.toggle('op-open', s.opening > 0);
    if (intro) {
      const retreat = s.stage === 'intro_retreat';
      this.hudPhase.set(retreat ? 'PURSUIT' : 'POWERING UP');
      this.hudClause.set(retreat ? 'Through the broken pane · Stairs in the left bay' : 'Get clear of the centre pane');
      return;
    }

    const phase = s.phase === 1 ? 'SHIELD WALL' : s.phase === 2 ? 'OVERRUN' : 'BROKEN ARROW';
    this.hudPhase.set(s.opening > 0 ? `EXPOSED · ${s.opening.toFixed(1)}s` : `0${s.phase} / ${phase}`);
    this.hudClause.set(s.warning || (s.mortarActive
      ? s.phase === 3 ? 'Draw him into his own blast circles' : 'Move clear of the marked blast zones'
      : s.shieldState === 'sheared' ? 'Hit the cockpit or flank for the reactor' : 'Break his shield with heavy fire or flank him'));
  }

  // -----------------------------------------------------------------------------------------------
  // Reset / Clear / Dispose
  // -----------------------------------------------------------------------------------------------

  private resetSignals(): void {
    this.glassSignalled = false;
    this.retreatSignalled = false;
    this.rooftopSignalled = false;
    this.phase3Signalled = false;
    this.unmarkPilot?.();
    this.unmarkPilot = undefined;
    this.pilotUid = null;
    this.pilotKilled = false;
  }

  clear(): void {
    this.resetSignals();
    this.hudForcedHidden = false;
    this.setHudVisible(false);
    this.boss?.hide();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeContractor?.();
    for (const off of this.off) off();
    this.clear();
    this.boss?.dispose();
    this.boss = null;
    this.hudEl.remove();
  }
}
