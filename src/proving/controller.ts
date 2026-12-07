/**
 * The Sandbox's terminals in the world (docs/notes/proving-ground.md, "Terminals"): the "[E] Use terminal" prompt at a kiosk the
 * player stands at and faces, E to open its menu, the teleport list a pad opens when stepped on, the fade of a teleport, and the
 * Settings switches held every frame. The menu leaves the run going: the HUD lets the mouse go without pausing (`proving:modal`),
 * and while it is open this keeps every key from the game (input listens on the window, below a capture listener).
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import { isTextField } from '../input';
import {
  PROVING_TELEPORT_PAD_LIST,
  PROVING_TELEPORT_PADS,
  PROVING_TERMINAL_LIST,
  type ProvingTeleportId,
  type ProvingTerminalDef,
} from '../world/map/proving/plan';
import { TerminalMenu } from './menu';
import { TeleportPadVfx } from './padVfx';
import { PARKOUR_RESTART_CODE, ParkourHud } from './parkour/hud';
import { PARKOUR_START, inParkourArea, type ParkourTimer } from './parkour/timer';
import { SandboxActions } from './sandbox';
import { FADE_IN, FADE_OUT, padAt, teleportTarget } from './teleport';
import './pages';

declare module '../core/contracts' {
  interface GameEvents {
    /** A Sandbox terminal menu opened or closed (src/proving). The HUD lets the mouse go, or takes it back; the run never pauses. */
    'proving:modal': { open: boolean };
  }
}

/** Metres from a kiosk's centre within which its prompt shows (its plinth is 1.8 m deep, so about 1.3 m from its face). */
export const KIOSK_REACH = 2.6;
/** How square to the kiosk the player has to look: the cosine of the widest angle. */
export const KIOSK_FACING = 0.35;
/** A pad opens its list only to feet this close to its deck in height. */
const PAD_HEIGHT = 1.6;
const PROMPT_COLOR = '#38f2ff';
/** Steps of the fade's opacity: the style is written only when the step changes, from strings made once. */
const FADE_STEPS = 50;
const FADE_OPACITY: readonly string[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) => String(i / FADE_STEPS));
const FADE_SWALLOW = ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu', 'pointerdown', 'pointerup'] as const;

const _p = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/** Each kiosk's prompt anchor and each pad's arrival, made once: entering a kiosk's reach or arriving allocates nothing. */
const KIOSK_PROMPT_AT = new Map(PROVING_TERMINAL_LIST.map(t => [t.id, new THREE.Vector3(t.at[0], t.at[1] + 2.2, t.at[2])] as const));
interface Arrival {
  readonly target: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  readonly pad: ProvingTeleportId | null;
  readonly feed: string;
}
const ARRIVALS = new Map<ProvingTeleportId, Arrival>(PROVING_TELEPORT_PAD_LIST.map(p => [
  p.id, { target: teleportTarget(p.id), pad: p.id, feed: `TRANSIT: ${p.label}` },
]));
const START_ARRIVAL: Arrival = { target: PARKOUR_START, pad: null, feed: 'TRANSIT: PARKOUR START' };

declare global {
  interface Window { __parkour?: ParkourTimer }
}

/** What opening a terminal reaches beyond `Ctx`: the gun's stand-down and the call-ins' cancel (Weapons.ts, progression/index.ts). */
interface Settle {
  standDown?(): void;
  cancelPendingCallIn?(): void;
}

export class ProvingTerminals {
  readonly sandbox: SandboxActions;
  readonly menu: TerminalMenu;
  private near: ProvingTerminalDef | null = null;
  private unprompt: (() => void) | null = null;
  /** The pad the feet are on now: a pad opens its list on the step onto it, not while stood on. */
  private onPad: ProvingTeleportId | null = null;
  /** The teleport under way: from the menu closing, through the move at black, to the fade back in. The keys stay with it throughout. */
  private readonly fade = { on: false, t: 0, arrival: START_ARRIVAL, moved: false };
  private fadeStep = -1;
  private readonly fadeEl: HTMLElement;
  private readonly parkourHud = new ParkourHud();
  private readonly padVfx: TeleportPadVfx;
  private readonly offState: () => void;
  private readonly offRun: () => void;
  private parkourKeyFree = true;
  /** Each kiosk's prompt text and the interact key it was made with: remade only when the key is rebound. */
  private readonly prompts = new Map<ProvingTerminalDef['id'], { key: string; text: string }>();
  /** Teleports done this page, for the proofs. */
  teleports = 0;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.menu.open || this.fade.on) {
      // Every key stays with the menu, and with a teleport until it is done.
      e.stopPropagation();
      if (e.repeat || !this.menu.open) return;
      const interact = this.ctx.input.bindingsFor?.('interact') ?? ['KeyE'];
      if (e.code === 'Escape' || interact.includes(e.code)) {
        e.preventDefault();
        this.menu.close(true);
      }
      return;
    }
    if (e.code !== PARKOUR_RESTART_CODE || e.repeat || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const { input, player, time } = this.ctx;
    if (time.paused || !input.locked || !player.alive || this.sandbox.seated || input.isDown('scoreboard') || isTextField(e.target)) return;
    if (this.sandbox.parkour.status !== 'Running' && !inParkourArea(player.position.x, player.position.z)) return;
    if (this.parkourRestartKeyFree()) {
      e.preventDefault();
      e.stopPropagation();
      this.sandbox.teleportToParkourStart();
    }
  };

  constructor(private readonly ctx: Ctx) {
    this.sandbox = new SandboxActions(ctx);
    this.padVfx = new TeleportPadVfx(ctx);
    this.sandbox.teleporter = id => this.teleport(id);
    this.sandbox.teleportToParkourStart = () => this.startFade(START_ARRIVAL);
    this.parkourKeyFree = this.parkourRestartKeyFree();
    this.menu = new TerminalMenu(this.sandbox, relock => this.closed(relock));
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'pt-fade';
    // While a teleport runs the black takes every click and wheel turn too (the mouse is free then): none reaches the game.
    for (const type of FADE_SWALLOW) this.fadeEl.addEventListener(type, e => e.stopPropagation(), { passive: type !== 'contextmenu' });
    this.fadeEl.addEventListener('contextmenu', e => e.preventDefault());
    document.body.appendChild(this.fadeEl);
    window.addEventListener('keydown', this.onKey, true);
    this.offState = ctx.events.on('game:state', e => {
      if (e.to === 'playing') {
        this.parkourKeyFree = this.parkourRestartKeyFree();
        return;
      }
      this.menu.close(false);
      // A pause at black still lands the player where they asked (the pause screen then hands the mouse back on Resume); a quit or
      // the end of the run drops the teleport. Either way the black goes, so it never sits over the pause screen or the next run.
      if (this.fade.on) this.endFade(e.to === 'paused' && this.ctx.player.alive);
      this.parkourHud.hide();
      if (e.to !== 'paused') this.sandbox.parkour.resetAttempt();
    });
    this.offRun = ctx.events.on('run:start', () => {
      this.menu.close(false);
      this.endFade(false);
      this.onPad = null;
      this.sandbox.parkour.resetAttempt();
      this.parkourHud.hide();
      this.padVfx.reset();
    });
  }

  private parkourRestartKeyFree(): boolean {
    return !this.ctx.input.conflicts?.(PARKOUR_RESTART_CODE).length;
  }

  /** Opens `terminal`'s menu (null: the pad's teleport list) on `page`. */
  openMenu(terminal: ProvingTerminalDef['id'] | null, page?: string): void {
    this.clearPrompt();
    this.takeControls();
    this.menu.show(terminal, page);
    this.parkourHud.hide();
    this.ctx.audio?.play?.('proving_terminal_open');
  }

  /**
   * The terminal takes the keys and the mouse while the run goes on. Losing them reads as every button let go, so first nothing
   * may be left waiting on a release: a cooked grenade gets its pin back and returns to the belt, a charge is dropped (nothing
   * fires or is thrown), and a call-in being aimed or a seat key being held is cancelled with the call-in still held.
   */
  private takeControls(): void {
    const { ctx } = this;
    (ctx.progression as unknown as Settle).cancelPendingCallIn?.();
    (ctx.weapons as unknown as Settle).standDown?.();
    (ctx.input as unknown as { reset?(): void }).reset?.();
    ctx.events.emit('proving:modal', { open: true });
  }

  private closed(relock: boolean): void {
    if (relock) this.ctx.events.emit('proving:modal', { open: false });
  }

  /**
   * Starts the fade to `id`. The menu closes but the controls stay with the terminal until the player stands on the target pad
   * (`endFade`): nothing can be boarded, fired or walked into on the way. Returns why not, or null.
   */
  teleport(id: ProvingTeleportId): string | null {
    return this.startFade(ARRIVALS.get(id)!);
  }

  private startFade(arrival: Arrival): string | null {
    if (!this.ctx.player.alive) return 'Transit is not available to the deceased.';
    if (this.sandbox.seated) return 'Transit refused: dismount first. The network carries contractors, not vehicles.';
    if (this.fade.on) return 'Transit already in progress.';
    if (this.menu.open) this.menu.close(false);
    else this.takeControls();
    if (arrival === START_ARRIVAL || this.sandbox.parkour.status === 'Running') this.sandbox.parkour.resetAttempt();
    this.parkourHud.hide();
    this.clearPrompt();
    this.fade.on = true;
    this.fade.t = 0;
    this.fade.arrival = arrival;
    this.fade.moved = false;
    this.fadeEl.classList.add('on');
    this.ctx.audio?.play?.('proving_teleport');
    return null;
  }

  /** A teleport under way (from the menu closing to the fade back in). */
  get transiting(): boolean {
    return this.fade.on;
  }

  /**
   * The teleport is over: `land` moves the player first if they have not been moved yet. The black goes at once. In a running game
   * the mouse goes back to it; otherwise (a pause, a quit, a run's end) the screen that took over has it.
   */
  private endFade(land: boolean): void {
    const f = this.fade;
    if (!f.on) {
      this.setFade(0);
      return;
    }
    if (land && !f.moved) {
      f.moved = true;
      this.arrive(f.arrival);
    }
    f.on = false;
    this.fadeEl.classList.remove('on');
    this.setFade(0);
    // The controls go back only to a live player in a running game: the HUD ignores this under a pause, a menu or a death.
    if (this.ctx.player.alive) this.ctx.events.emit('proving:modal', { open: false });
  }

  private setFade(o: number): void {
    const step = Math.round(Math.min(1, Math.max(0, o)) * FADE_STEPS);
    if (step === this.fadeStep) return;
    this.fadeStep = step;
    this.fadeEl.style.opacity = FADE_OPACITY[step]!;
  }

  /** Places a standing player on the arrival point's ground. */
  private arrive(a: Arrival): void {
    const { physics, player, world } = this.ctx;
    const t = a.target;
    _p.set(t.x, t.y + 4, t.z);
    const hit = physics.raycast(_p, _down, 10, CG.World);
    let y = hit ? hit.point.y : NaN;
    if (!Number.isFinite(y)) y = world.nav?.groundHeight?.(t.x, t.y + 3, t.z) ?? t.y;
    if (!Number.isFinite(y)) y = t.y;
    _p.set(t.x, y + 0.05, t.z);
    player.teleport(_p, t.yaw);
    player.velocity.set(0, 0, 0);
    this.onPad = a.pad;
    this.teleports++;
    this.ctx.hud.feed?.(a.feed, PROMPT_COLOR);
  }

  update(): void {
    const { player, input, time } = this.ctx;
    this.sandbox.hold();
    this.padVfx.update(time.realDt, player.position.x, player.position.z);
    const { parkour, seated } = this.sandbox;
    parkour.update(time.playerDt, player.position, player.teleportRevision, !player.alive || seated || this.fade.on);
    if (this.fade.on) {
      const f = this.fade;
      // Death on the way: no move, the death screen takes over.
      if (!player.alive) {
        f.moved = true;
        this.endFade(false);
      } else {
        f.t += time.realDt;
        if (!f.moved && f.t >= FADE_OUT) {
          f.moved = true;
          // Seated somehow on the way (nothing should allow it): the seat is never moved, the teleport is dropped.
          if (!seated) this.arrive(f.arrival);
        }
        if (f.t >= FADE_OUT + FADE_IN) this.endFade(true);
        else this.setFade(f.t < FADE_OUT ? f.t / FADE_OUT : 1 - (f.t - FADE_OUT) / FADE_IN);
      }
    }
    this.parkourHud.update(parkour,
      player.alive && !this.fade.on && !this.menu.open && (parkour.status === 'Running' || inParkourArea(player.position.x, player.position.z)),
      !seated && this.parkourKeyFree);
    if (this.menu.open) {
      if (!player.alive) this.menu.close(false);
      this.clearPrompt();
      return;
    }
    if (!player.alive || this.fade.on || seated) {
      this.clearPrompt();
      return;
    }
    // A pad: the list opens on the step onto it.
    const pad = padAt(player.position.x, player.position.z);
    const onDeck = pad !== null && Math.abs(player.position.y - PROVING_TELEPORT_PADS[pad].at[1]) < PAD_HEIGHT ? pad : null;
    if (onDeck !== this.onPad) {
      this.onPad = onDeck;
      if (onDeck) {
        this.openMenu(null, 'teleport');
        return;
      }
    }
    // A kiosk: the nearest one in reach that the player faces.
    let near: ProvingTerminalDef | null = null;
    let best = KIOSK_REACH;
    const fx = player.forward.x;
    const fz = player.forward.z;
    const fl = Math.hypot(fx, fz) || 1;
    for (let i = 0; i < PROVING_TERMINAL_LIST.length; i++) {
      const t = PROVING_TERMINAL_LIST[i]!;
      const dx = t.at[0] - player.position.x;
      const dz = t.at[2] - player.position.z;
      const d = Math.hypot(dx, dz);
      if (d > best || Math.abs(player.position.y - t.at[1]) > 2.5) continue;
      if (d > 0.3 && (dx * fx + dz * fz) / (d * fl) < KIOSK_FACING) continue;
      best = d;
      near = t;
    }
    if (near !== this.near) {
      this.clearPrompt();
      this.near = near;
      if (near) this.unprompt = this.ctx.hud.follow(KIOSK_PROMPT_AT.get(near.id)!, this.prompt(near, input.labelFor?.('interact') ?? 'E'), near.color);
    }
    if (near && input.pressed('interact')) this.openMenu(near.id);
  }

  private prompt(t: ProvingTerminalDef, key: string): string {
    let p = this.prompts.get(t.id);
    if (!p) this.prompts.set(t.id, (p = { key: '', text: '' }));
    if (p.key !== key || !p.text) {
      p.key = key;
      p.text = `[${key}] Use terminal · ${t.title}`;
    }
    return p.text;
  }

  private clearPrompt(): void {
    this.unprompt?.();
    this.unprompt = null;
    this.near = null;
  }

  dispose(): void {
    this.offState();
    this.offRun();
    window.removeEventListener('keydown', this.onKey, true);
    this.clearPrompt();
    this.menu.dispose();
    this.fadeEl.remove();
    this.parkourHud.dispose();
    this.padVfx.dispose();
    this.sandbox.dispose();
    if (window.__parkour === this.sandbox.parkour) delete window.__parkour;
  }
}
