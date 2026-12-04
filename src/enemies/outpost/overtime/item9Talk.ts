/**
 * Item 9's own voice (the approved Overtime script, section 5) and his exchanges with the General on the net. Item 9 is not built
 * yet: this is ready for his builder to make one of and call. It already follows the events the plan gives him (`overtime:limb`,
 * `overtime:troop`), so the limb, core, death and arrival lines need nothing more than those events and a body to speak from.
 *
 * His lines go out as relayed chatter (`comms:line`, row -1, a clip key and his voice), so the bubble, the voice bus and co-op's
 * chatter relay carry them like any trooper's: `<id>.i9.mp3` under `audio/chatter`. The General's replies on the net are radio lines
 * in his voice (`.gwhit`). A hit cuts Item 9 off mid-word, like everyone (`cut`). Every pool is dealt like a deck: no line again
 * until the pool is used up. Host only: a guest hears the host's lines through the relay.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import type { EnemyInstance } from '../../../core/gameplay';
import type { CommsLine } from '../events';
import { airtime } from '../chatter/rules';
import { VOICE_INDEX } from '../chatter/voices';
import { item9Lines, ITEM9_NET, netStepId, otLine, spokenText, type Item9Kind, type OtLine } from '../../commander/overtimeLines';
import type { Item9Part } from './plan';

/** Seconds before the same kind may be said again. Limb and death lines are events, said every time. */
export const ITEM9_KIND_GAP: Readonly<Record<Item9Kind, number>> = {
  arrive: 0, hunt: 14, leap: 6, charge: 8, shieldRocket: 10, limbHurt: 7, leftArm: 0, rightArm: 0, legs: 0, head: 0, bySound: 14,
  coreOpen: 0, mending: 10, past: 30, downsPlayer: 4, dying: 0, answer: 0,
};
/** Seconds of quiet after any of his lines before a chosen (not event) one. */
const AFTER_LINE = 1.2;
/** Seconds alive with both arms before the General asks for his status, once. */
export const STATUS_AFTER = 40;
/** Pauses on the net: between steps of an exchange, and from his arrival or death to the General's line. */
const NET_STEP = 0.5;
const LOST_AFTER = 1.5;
const ARRIVE_AFTER = 1.0;

const LIMB_LINE: Readonly<Partial<Record<Item9Part, Item9Kind>>> = { leftArm: 'leftArm', rightArm: 'rightArm', legs: 'legs', head: 'head' };
/** Kinds said whatever he was saying: a limb going, the core opening, dying. */
const EVENT: ReadonlySet<Item9Kind> = new Set<Item9Kind>(['leftArm', 'rightArm', 'legs', 'head', 'coreOpen', 'dying']);

export interface Item9TalkDeps {
  /** His body by enemy id, or null once gone. */
  body(id: number): EnemyInstance | null;
  /** 0 to 1. */
  roll(): number;
}

interface Pending {
  at: number;
  /** Item 9's own kind, or one step of a net exchange. */
  kind: Item9Kind | null;
  net: string | null;
  id: number;
}

interface Unit {
  id: number;
  alive: boolean;
  destroyed: Set<Item9Part>;
  aliveFor: number;
  asked: boolean;
}

export class Item9Talk {
  private now = 0;
  private quietUntil = 0;
  private readonly kindAt = new Map<Item9Kind, number>();
  /** Dealt like a deck: what is left of each pool. */
  private readonly decks = new Map<Item9Kind, OtLine[]>();
  private readonly pending: Pending[] = [];
  private readonly units = new Map<number, Unit>();
  /** What he is saying now, for a cut. */
  private talking: { id: number; from: number; until: number; text: string } | null = null;
  private readonly line: CommsLine = {
    kind: 'order', text: '', squad: 'Item 9', speaker: 'Item 9', enemy: null, position: new THREE.Vector3(), row: -1, name: -1, dead: -1,
    slots: null, why: '', voice: VOICE_INDEX.i9, clip: null, radio: false, ally: false, bubble: 'stockLabel',
  };
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: Ctx, private readonly deps: Item9TalkDeps) {
    const { events } = ctx;
    this.offs.push(
      events.on('overtime:troop', e => {
        if (e.troop !== 'item9') return;
        if (e.state === 'arrived') this.arrived(e.id);
        else this.gone(e.id, e.state === 'dead');
      }),
      events.on('overtime:limb', e => this.limb(e.id, e.part, e.state)),
    );
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  reset(): void {
    this.now = this.quietUntil = 0;
    this.kindAt.clear();
    this.decks.clear();
    this.pending.length = 0;
    this.units.clear();
    this.talking = null;
  }

  /**
   * His builder: he does something worth a word. Returns true if he said it. A hunting line from a man with no head is a
   * listening one. Event kinds always go; the others wait their gap and the quiet after a line.
   */
  say(id: number, kind: Item9Kind): boolean {
    const u = this.units.get(id);
    if (u && !u.alive) return false;
    if (kind === 'hunt' && u?.destroyed.has('head')) kind = 'bySound';
    const event = EVENT.has(kind);
    if (!event) {
      if (this.now < this.quietUntil) return false;
      if (this.now < (this.kindAt.get(kind) ?? -Infinity)) return false;
    }
    const body = this.deps.body(id);
    if (!body) return false;
    const l = this.deal(kind);
    if (!l) return false;
    this.kindAt.set(kind, this.now + ITEM9_KIND_GAP[kind]);
    this.emit(l, body, id);
    return true;
  }

  /** He was hit hard while talking: the line ends here, with a dash. */
  cut(id: number): void {
    const t = this.talking;
    if (!t || t.id !== id || this.now >= t.until) return;
    const at = Math.max(1, Math.min(t.text.length - 1, Math.round(((this.now - t.from) / (t.until - t.from)) * t.text.length)));
    this.talking = null;
    this.ctx.events.emit('comms:cut', { enemy: this.deps.body(id), speaker: 'Item 9', at, radio: false });
  }

  update(dt: number): void {
    this.now += dt;
    for (const u of this.units.values()) {
      if (!u.alive) continue;
      u.aliveFor += dt;
      // Mid-fight, the General checks on him once, while he still has both arms to report.
      if (!u.asked && u.aliveFor >= STATUS_AFTER && !u.destroyed.has('leftArm') && !u.destroyed.has('rightArm')) {
        u.asked = true;
        this.exchange('status', u.id, 0);
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (this.now < p.at) continue;
      this.pending.splice(i, 1);
      if (p.kind) this.say(p.id, p.kind);
      else if (p.net) this.netStep(p.net, p.id);
    }
  }

  private arrived(id: number): void {
    if (this.units.has(id)) return;
    this.units.set(id, { id, alive: true, destroyed: new Set(), aliveFor: 0, asked: false });
    // The General clears him on the net, then he says good afternoon to the player.
    const end = this.exchange('cleared', id, 0);
    this.pending.push({ at: this.now + end + ARRIVE_AFTER, kind: 'arrive', net: null, id });
  }

  private gone(id: number, died: boolean): void {
    const u = this.units.get(id);
    if (!u || !u.alive) return;
    if (died) this.say(id, 'dying');
    u.alive = false;
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i]!.id === id && this.pending[i]!.kind) this.pending.splice(i, 1);
    if (died) {
      const t = this.talking;
      this.exchange('lost', id, (t && t.id === id ? t.until - this.now : 0) + LOST_AFTER);
    }
  }

  private limb(id: number, part: Item9Part, state: 'working' | 'damaged' | 'destroyed'): void {
    const u = this.units.get(id);
    if (!u || !u.alive) return;
    if (state === 'damaged') {
      this.say(id, 'limbHurt');
      return;
    }
    if (state === 'working') {
      // Mended, after being left alone.
      if (u.destroyed.delete(part)) this.say(id, 'mending');
      return;
    }
    const kind = LIMB_LINE[part];
    if (!kind || u.destroyed.has(part)) return;
    u.destroyed.add(part);
    this.say(id, kind);
    const limbs = [...u.destroyed].filter(p => p !== 'core').length;
    if (limbs === 2) {
      const t = this.talking;
      this.pending.push({ at: (t && t.id === id ? t.until : this.now) + 0.4, kind: 'coreOpen', net: null, id });
    }
  }

  /** Queues an exchange's steps on the net from `delay` s; returns the seconds until its last step ends. */
  private exchange(key: string, id: number, delay: number): number {
    const x = ITEM9_NET.find(n => n.key === key)!;
    let at = delay;
    x.steps.forEach((s, i) => {
      this.pending.push({ at: this.now + at, kind: null, net: netStepId(key, i), id });
      at += airtime(s.text) + NET_STEP;
    });
    return at;
  }

  private netStep(lineId: string, id: number): void {
    const l = otLine(lineId);
    if (l.speaker === 'item9') {
      const u = this.units.get(id);
      const body = this.deps.body(id);
      if (!u?.alive || !body) return;
      this.emit(l, body, id, true);
      return;
    }
    this.emit(l, null, id, true);
  }

  private deal(kind: Item9Kind): OtLine | null {
    let deck = this.decks.get(kind);
    if (!deck || deck.length === 0) {
      deck = [...item9Lines(kind)];
      this.decks.set(kind, deck);
    }
    if (deck.length === 0) return null;
    const i = Math.min(deck.length - 1, Math.floor(this.deps.roll() * deck.length));
    return deck.splice(i, 1)[0]!;
  }

  private emit(l: OtLine, body: EnemyInstance | null, id: number, net = false): void {
    const line = this.line;
    const general = l.speaker === 'theatre';
    line.text = l.text;
    line.clip = l.id;
    line.voice = general ? VOICE_INDEX.gwhit : VOICE_INDEX.i9;
    line.speaker = general ? 'Theatre Command' : 'Item 9';
    line.squad = general ? 'Theatre' : 'Item 9';
    line.radio = net || !body;
    line.enemy = body;
    line.bubble = general ? undefined : 'stockLabel';
    line.why = `overtime ${l.id}`;
    if (body) line.position.copy(body.position);
    else line.position.copy(this.ctx.player.position);
    const until = this.now + airtime(spokenText(l.text));
    if (!general) {
      this.talking = { id, from: this.now, until, text: l.text };
      this.quietUntil = until + AFTER_LINE;
    }
    this.ctx.events.emit('comms:line', line);
  }
}
