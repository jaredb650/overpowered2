/**
 * The Sandbox's terminals in the world (docs/notes/proving-ground.md, "Terminals"): the "[E] Use terminal" prompt at a kiosk the
 * player stands at and faces, E to open its menu, the teleport list a pad opens when stepped on, the fade of a teleport, and the
 * Settings switches held every frame. The menu leaves the run going: the HUD lets the mouse go without pausing (`proving:modal`),
 * and while it is open this keeps every key from the game (input listens on the window, below a capture listener).
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import { PROVING_TELEPORT_PADS, PROVING_TERMINAL_LIST, type ProvingTeleportId, type ProvingTerminalDef } from '../world/map/proving/plan';
import { TerminalMenu } from './menu';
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

const _p = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

export class ProvingTerminals {
  readonly sandbox: SandboxActions;
  readonly menu: TerminalMenu;
  private near: ProvingTerminalDef | null = null;
  private unprompt: (() => void) | null = null;
  /** The pad the feet are on now: a pad opens its list on the step onto it, not while stood on. */
  private onPad: ProvingTeleportId | null = null;
  private fade: { t: number; target: ProvingTeleportId; moved: boolean } | null = null;
  private readonly fadeEl: HTMLElement;
  /** Teleports done this page, for the proofs. */
  teleports = 0;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.menu.open) return;
    // Every key stays with the menu: none reaches the game's input under it.
    e.stopPropagation();
    if (e.repeat) return;
    const interact = this.ctx.input.bindingsFor?.('interact') ?? ['KeyE'];
    if (e.code === 'Escape' || interact.includes(e.code)) {
      e.preventDefault();
      this.menu.close(true);
    }
  };

  constructor(private readonly ctx: Ctx) {
    this.sandbox = new SandboxActions(ctx);
    this.sandbox.teleporter = id => this.teleport(id);
    this.menu = new TerminalMenu(this.sandbox, relock => this.closed(relock));
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'pt-fade';
    document.body.appendChild(this.fadeEl);
    window.addEventListener('keydown', this.onKey, true);
    ctx.events.on('game:state', e => {
      if (e.to !== 'playing') this.menu.close(false);
    });
    ctx.events.on('run:start', () => {
      this.menu.close(false);
      this.fade = null;
      this.fadeEl.style.opacity = '0';
      this.onPad = null;
    });
  }

  /** Opens `terminal`'s menu (null: the pad's teleport list) on `page`. */
  openMenu(terminal: ProvingTerminalDef['id'] | null, page?: string): void {
    this.clearPrompt();
    (this.ctx.input as unknown as { reset?(): void }).reset?.();
    this.menu.show(terminal, page);
    this.ctx.audio.play?.('ui_click');
    this.ctx.events.emit('proving:modal', { open: true });
  }

  private closed(relock: boolean): void {
    if (relock) this.ctx.events.emit('proving:modal', { open: false });
  }

  /** Starts the fade to `id`. Returns why not, or null. */
  teleport(id: ProvingTeleportId): string | null {
    if (!this.ctx.player.alive) return 'Transit is not available to the deceased.';
    if (this.sandbox.seated) return 'Transit refused: dismount first. The network carries contractors, not vehicles.';
    if (this.fade) return 'Transit already in progress.';
    this.menu.close(true);
    this.fade = { t: 0, target: id, moved: false };
    this.ctx.audio.play?.('ui_confirm');
    return null;
  }

  /** The player on the target pad: just off its centre, facing away from it, standing still. */
  private arrive(id: ProvingTeleportId): void {
    const { physics, player, world } = this.ctx;
    const t = teleportTarget(id);
    _p.set(t.x, t.y + 4, t.z);
    const hit = physics.raycast(_p, _down, 10, CG.World);
    let y = hit ? hit.point.y : NaN;
    if (!Number.isFinite(y)) y = world.nav?.groundHeight?.(t.x, t.y + 3, t.z) ?? t.y;
    if (!Number.isFinite(y)) y = t.y;
    _p.set(t.x, y + 0.05, t.z);
    player.teleport(_p, t.yaw);
    player.velocity.set(0, 0, 0);
    this.onPad = id;
    this.teleports++;
    this.ctx.hud.feed?.(`TRANSIT: ${PROVING_TELEPORT_PADS[id].label}`, PROMPT_COLOR);
  }

  update(): void {
    const { player, input, time } = this.ctx;
    this.sandbox.hold();
    if (this.fade) {
      const f = this.fade;
      f.t += time.realDt;
      if (!f.moved && f.t >= FADE_OUT) {
        f.moved = true;
        this.arrive(f.target);
      }
      const o = f.t < FADE_OUT ? f.t / FADE_OUT : Math.max(0, 1 - (f.t - FADE_OUT) / FADE_IN);
      this.fadeEl.style.opacity = o.toFixed(3);
      if (f.t >= FADE_OUT + FADE_IN) {
        this.fade = null;
        this.fadeEl.style.opacity = '0';
      }
    }
    if (this.menu.open) {
      if (!player.alive) this.menu.close(false);
      this.clearPrompt();
      return;
    }
    if (!player.alive || this.fade || this.sandbox.seated) {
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
    for (const t of PROVING_TERMINAL_LIST) {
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
      if (near) {
        const key = input.labelFor?.('interact') ?? 'E';
        this.unprompt = this.ctx.hud.follow(new THREE.Vector3(near.at[0], near.at[1] + 2.2, near.at[2]), `[${key}] Use terminal · ${near.title}`, near.color);
      }
    }
    if (near && input.pressed('interact')) this.openMenu(near.id);
  }

  private clearPrompt(): void {
    this.unprompt?.();
    this.unprompt = null;
    this.near = null;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.clearPrompt();
    this.menu.dispose();
    this.fadeEl.remove();
  }
}
