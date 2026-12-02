/**
 * Talking to TIAMAT (`TiamatTalk`): stand close, look at him, and a `[E] TALK` prompt shows on him. A tap
 * gets a voiced answer picked by the moment (mid-fight, hurt, just wrecked a crowd, just shot by you, calm; pressing again and
 * again annoys him). The prompt never offers orders (he takes none), but holding E is a hidden joke: the player trying to give
 * him an order gets one of his refusals, loudly.
 *
 * Lowest priority on the key: the prompt hides, and E does nothing here, whenever any other `[E]` prompt is on the HUD
 * (vehicles, guns, prisoners, revives, pods, squad orders...), while the player is in a seat, downed or dead, or after his
 * death. Hosted by `TiamatRadio.update`, which the controller calls every frame.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { isInteractivePrompt } from '../../ui/hud/worldlayer';
import type { TiamatLine, TiamatTalkKind } from './lines';
import type { TiamatRadio } from './radio';

/** Metres (flat) from his centre within which the prompt shows. */
export const TALK_RANGE = 6.5;
/** Cosine of the widest angle off the view he may stand at: he is huge, so this is lenient (about 55 degrees). */
export const TALK_FACING = 0.57;
/** Seconds E must be held to count as an order. */
export const ORDER_HOLD = 0.45;
/** Presses inside this window that make him snap. */
const ANNOY_WINDOW = 10;
const ANNOY_PRESSES = 3;
/** The player shot him this recently: he is still sore. */
const SHOT_MEMORY = 20;
/** His `hurt` bark this recent, or `low_health` this recent, means he answers hurt. */
const HURT_MEMORY = 6;
const LOW_MEMORY = 60;
/** Height above his feet the prompt hangs, metres. */
const PROMPT_HEIGHT = 3.0;
const PROMPT_COLOR = '#ff7a4a';

/** What decides his answer. */
export interface TalkMoment {
  readonly order: boolean;
  /** Presses in the last ANNOY_WINDOW seconds, this one included. */
  readonly presses: number;
  readonly shotAgo: number;
  readonly hurt: boolean;
  readonly fighting: boolean;
  readonly recentKills: number;
}

/** Which pool he answers from. Order first, then annoyance, then grudges, pain, the fight, glory, calm. */
export function tiamatTalkKind(m: TalkMoment): TiamatTalkKind {
  if (m.order) return 'talk_order';
  if (m.presses >= ANNOY_PRESSES) return 'talk_annoyed';
  if (m.shotAgo < SHOT_MEMORY) return 'talk_shot';
  if (m.hurt) return 'talk_hurt';
  if (m.fighting) return 'talk_fight';
  if (m.recentKills >= 4) return 'talk_wrecked';
  return 'talk_calm';
}

/** True when the player at `eye` looking along `forward` may talk to him standing at `at`. */
export function tiamatInTalkReach(eye: THREE.Vector3, forward: THREE.Vector3, at: THREE.Vector3): boolean {
  const dx = at.x - eye.x;
  const dz = at.z - eye.z;
  const d = Math.hypot(dx, dz);
  if (d > TALK_RANGE) return false;
  if (d < 0.5) return true;
  const fl = Math.hypot(forward.x, forward.z);
  if (fl < 1e-4) return true; // looking straight up or down at him
  return (forward.x * dx + forward.z * dz) / (fl * d) >= TALK_FACING;
}

interface MarkerLike {
  readonly live?: boolean;
  readonly labelText?: string;
  readonly target?: THREE.Vector3 | null;
}

/** True when some other system shows an `[E]` prompt right now, so the key is theirs. */
export function otherInteractPrompt(markers: readonly MarkerLike[] | null | undefined, mine: THREE.Vector3, key: string): boolean {
  if (!markers) return false;
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i]!;
    if (!m.live || m.target === mine || !m.labelText) continue;
    if (isInteractivePrompt(m.labelText, m.target ?? null, key)) return true;
  }
  return false;
}

interface PlayerLike {
  readonly alive?: boolean;
  readonly parked?: boolean;
  readonly downed?: boolean;
  readonly position: THREE.Vector3;
  readonly eye?: THREE.Vector3;
  readonly forward?: THREE.Vector3;
}

interface AllyLike {
  readonly body?: { readonly position?: THREE.Vector3 };
}

export class TiamatTalk {
  private readonly anchor = new THREE.Vector3();
  private unprompt: (() => void) | null = null;
  private promptText = '';
  private holding = -1;
  private orderSent = false;
  private clock = 0;
  private readonly presses: number[] = [];
  private lastShotAt = -1e9;
  private lastHurtAt = -1e9;
  private lastLowAt = -1e9;
  /** Seconds his current answer still has to run: presses meanwhile only add to his annoyance. */
  private answering = 0;
  /**
   * Co-op guest: the press goes to the host, which answers for everyone near (net/world/tiamat.ts). Null alone and on the
   * host: he answers here.
   */
  ask: ((order: boolean) => void) | null = null;

  constructor(private readonly ctx: Ctx, private readonly radio: TiamatRadio) {
    radio.onSaid(line => {
      if (line.kind === 'player_shot' || (line.kind === 'hurt' && line.subject === 'player') || (line.kind === 'grudge' && line.subject === 'player')) {
        this.lastShotAt = this.clock;
      }
      if (line.kind === 'hurt') this.lastHurtAt = this.clock;
      if (line.kind === 'low_health') this.lastLowAt = this.clock;
    });
  }

  /** The controller may call this on every player hit on him (the bark itself may be on cooldown). */
  notePlayerShot(): void {
    this.lastShotAt = this.clock;
  }

  /** True while the `[E] TALK` prompt is up. */
  get prompted(): boolean {
    return this.unprompt !== null;
  }

  update(dt: number, origin: THREE.Vector3 | null): void {
    const real = (this.ctx.time as unknown as { realDt?: number } | undefined)?.realDt ?? dt;
    this.clock += real;
    if (this.answering > 0) this.answering = Math.max(0, this.answering - real);

    const input = this.ctx.input as Ctx['input'] | undefined;
    const player = this.ctx.player as unknown as PlayerLike | undefined;
    if (!origin || !input || typeof input.pressed !== 'function' || !player || this.radio.isDown) {
      this.setPrompt('');
      this.holding = -1;
      return;
    }
    const key = input.labelFor?.('interact') || 'E';
    this.anchor.set(origin.x, origin.y + PROMPT_HEIGHT, origin.z);

    const eye = player.eye ?? player.position;
    const forward = player.forward;
    const layer = (this.ctx.hud as unknown as { worldLayer?: { markers?: readonly MarkerLike[] } } | undefined)?.worldLayer;
    const free =
      player.alive !== false
      && !player.parked
      && !player.downed
      && !!forward
      && tiamatInTalkReach(eye, forward, origin)
      && !otherInteractPrompt(layer?.markers, this.anchor, key);
    if (!free) {
      this.setPrompt('');
      this.holding = -1;
      return;
    }
    // Squad allies near own the held E (their orders), so the hidden order joke is only for when none are close.
    const canOrder = !this.squadNear(player.position);
    this.setPrompt(`[${key}] TALK`);

    if (input.pressed('interact')) {
      this.holding = 0;
      this.orderSent = false;
    }
    if (this.holding < 0) return;
    if (input.isDown('interact')) {
      this.holding += real;
      if (canOrder && !this.orderSent && this.holding >= ORDER_HOLD) {
        this.orderSent = true;
        this.answer(true, origin);
      }
      return;
    }
    // Released.
    const tapped = !this.orderSent;
    this.holding = -1;
    if (tapped) this.answer(false, origin);
  }

  private answer(order: boolean, origin: THREE.Vector3): void {
    if (this.ask) {
      this.ask(order);
      return;
    }
    this.answerFor(order, origin);
  }

  /**
   * His answer to one press, said for everyone in earshot. The host runs it for its own player's press and for each
   * guest's press it has checked (net/world/tiamat.ts); the line is null when he is still on his last answer.
   */
  answerFor(order: boolean, origin: THREE.Vector3): TiamatLine | null {
    const now = this.clock;
    this.presses.push(now);
    while (this.presses.length > 0 && this.presses[0]! < now - ANNOY_WINDOW) this.presses.shift();
    if (this.answering > 0 && !order) return null;
    const share = this.radio.healthShare?.() ?? 1;
    const kind = tiamatTalkKind({
      order,
      presses: this.presses.length,
      shotAgo: now - this.lastShotAt,
      hurt: share < 0.35 || now - this.lastHurtAt < HURT_MEMORY || now - this.lastLowAt < LOW_MEMORY,
      fighting: this.radio.banter.fighting,
      recentKills: this.radio.banter.recentKills,
    });
    const line = this.radio.bark(kind, origin, true);
    if (line) this.answering = Math.min(4, line.text.length * 0.075);
    if (kind === 'talk_annoyed') this.presses.length = 0;
    return line;
  }

  /** Squad allies near: their orders own the held E. */
  private squadNear(p: THREE.Vector3): boolean {
    const list = (this.ctx as unknown as { allies?: { allies?: readonly AllyLike[] } }).allies?.allies;
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const q = list[i]!.body?.position;
      if (q && q.distanceToSquared(p) < 20 * 20) return true;
    }
    return false;
  }

  private setPrompt(text: string): void {
    if (text === this.promptText) return;
    this.unprompt?.();
    this.unprompt = null;
    this.promptText = text;
    if (!text) return;
    const follow = (this.ctx.hud as unknown as { follow?: (t: THREE.Vector3, l: string, c?: string) => () => void } | undefined)?.follow;
    if (typeof follow !== 'function') return;
    this.unprompt = follow.call(this.ctx.hud, this.anchor, text, PROMPT_COLOR);
  }

  dispose(): void {
    this.setPrompt('');
  }
}
