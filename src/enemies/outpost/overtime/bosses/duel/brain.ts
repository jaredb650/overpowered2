/**
 * How a swordsman fights (docs/notes/duelists.md): what he does next, what he makes of the player's swings and shots, and what
 * parries do to him. No engine in here: the manager (duelists.ts) tells him what he sees and carries out what he decides, so a
 * test can fight him with numbers alone.
 */
import {
  actOf, CHARGE, DRAW, EYE, LEAD, LEAP, SHEETS, TURN, type Act, type ActName, type BlowId, type Duelist, type DuelistId, type Strike,
} from './numbers';

/** What he sees this frame. Angles are cosines against the way he faces. */
export interface Sense {
  /** Flat metres to the player, how far the player's feet are over his, and whether the player is ahead of him. */
  dist: number;
  rise: number;
  ahead: number;
  /** A clear line, and a floor he could walk to him along. */
  sees: boolean;
  open: boolean;
  /** The player: guard up, a gun in his hands, seconds his sights have been on him. */
  guarding: boolean;
  gun: boolean;
  aimed: number;
  alive: boolean;
  /** Another swordsman is in the middle of something: they take turns. */
  wait: boolean;
}

export type State =
  | 'enter' | 'stalk' | 'act' | 'draw' | 'charge' | 'reel' | 'crash' | 'broken' | 'dead';

/** What the manager is asked to do. */
export interface Orders {
  play(clip: string, o?: { mix?: number; mirror?: boolean }): void;
  /** A short arm-only answer laid over the walk: a block, a flick. */
  gesture(clip: string): void;
  strike(s: Strike): void;
  launch(what: 'wave' | 'drag' | 'quake'): void;
  /** The warning: a blow lands `LEAD` seconds from now. */
  tell(crush: boolean): void;
  dash(): void;
  leap(): void;
  said(what: Line): void;
  /** He is on his knees and anyone may finish him, or he is up again. */
  opened(yes: boolean): void;
  kindled(): void;
}
export type Line = 'arrive' | 'parried' | 'rise' | 'second' | 'gun' | 'kill';

export type Swing = 'light' | 'heavy' | 'thrust' | 'kick' | 'blunt';
export type Meet = 'cut' | 'block' | 'parry';

/** How he wants to move while nothing else has his feet. */
export interface Walk { ahead: number; side: number; run: boolean }

const rnd = (roll: () => number, a: number, b: number) => a + (b - a) * roll();

const COMBOS: Record<DuelistId, readonly { acts: readonly ActName[]; second?: boolean; weight: number }[]> = {
  retainer: [
    { acts: ['kesa'], weight: 1 },
    { acts: ['kesa', 'gyaku'], weight: 2 },
    { acts: ['kesa', 'gyaku', 'yoko'], weight: 2 },
    { acts: ['yoko', 'kesa'], weight: 1 },
    { acts: ['jodan'], weight: 1.1 },
    { acts: ['kesa', 'gyaku', 'yoko', 'jodan'], weight: 2, second: true },
    { acts: ['yoko', 'kesa', 'gyaku', 'kesa'], weight: 1.6, second: true },
  ],
  incumbent: [
    { acts: ['sweepR'], weight: 1.2 },
    { acts: ['sweepR', 'sweepL'], weight: 2 },
    { acts: ['overhead'], weight: 1.4 },
    { acts: ['pommel', 'sweepR'], weight: 0.8 },
    { acts: ['sweepR', 'sweepL', 'overhead'], weight: 1.8, second: true },
  ],
};

export class Fencer {
  readonly sheet: Duelist;
  state: State = 'enter';
  health: number;
  composure = 0;
  /** Second wind: hotter, quicker, and with one more trick. */
  second = false;
  act: ActName | null = null;
  /** Seconds into the act, the reel or the kneel. */
  t = 0;
  mirror = false;
  /** Seconds left of an answer his arms are giving over the walk. */
  gesturing = 0;
  readonly walk: Walk = { ahead: 0, side: 0, run: false };
  /** The Retainer's: what is left of his eye for bullets. */
  eye: number = EYE.most;
  private queue: ActName[] = [];
  private struck = 0;
  private launched = false;
  private told = false;
  private rest = 0.8;
  private circle = 1;
  private hold = 0;
  private quiet = 0;
  private shotAgo = 9;
  private turnReady = 0;
  private lights = 0;
  private lightAgo = 9;
  private kickReady = 0;
  private slipReady = 0;
  private readonly ready: Partial<Record<ActName, number>> = {};
  private blocks = 0;
  private wantsSecond = false;

  constructor(readonly id: DuelistId, private readonly on: Orders, private readonly roll: () => number = Math.random) {
    this.sheet = SHEETS[id];
    this.health = this.sheet.health;
    this.circle = roll() < 0.5 ? -1 : 1;
  }

  /** He may be hurt to the full: reeling, crashed or on his knees. */
  get open(): boolean {
    return this.state === 'reel' || this.state === 'crash' || this.state === 'broken';
  }

  get kneeling(): boolean {
    return this.state === 'broken';
  }

  get data(): Act | null {
    return this.act ? actOf(this.id, this.act) : null;
  }

  /** Still turning to follow the player. */
  get tracking(): boolean {
    if (this.state === 'stalk' || this.state === 'enter' || this.state === 'draw') return true;
    if (this.state === 'act') return this.t < this.data!.track;
    return false;
  }

  /** In the middle of an attack, the other swordsman's reason to wait. */
  get busy(): boolean {
    return (this.state === 'act' && !!this.act && (this.data!.strikes.length > 0 || !!this.data!.launch)) || this.state === 'draw' || this.state === 'charge';
  }

  enter(): void {
    this.state = 'act';
    this.begin('salute');
    this.on.said('arrive');
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // The clock
  // -------------------------------------------------------------------------------------------------------------------------

  step(dt: number, s: Sense): void {
    if (this.state === 'dead') return;
    this.t += dt;
    this.quiet += dt;
    this.shotAgo += dt;
    this.lightAgo += dt;
    this.gesturing = Math.max(0, this.gesturing - dt);
    this.turnReady = Math.max(0, this.turnReady - dt);
    this.kickReady = Math.max(0, this.kickReady - dt);
    this.slipReady = Math.max(0, this.slipReady - dt);
    for (const k in this.ready) this.ready[k as ActName] = Math.max(0, this.ready[k as ActName]! - dt);
    if (this.lightAgo > 2.4) this.lights = 0;
    this.eye = Math.min(EYE.most, this.eye + (this.shotAgo > EYE.peace ? EYE.rested : EYE.busy) * dt);
    const c = this.sheet.composure;
    if (this.quiet > c.calm && this.state !== 'broken') this.composure = Math.max(0, this.composure - c.recover * dt);

    switch (this.state) {
      case 'enter':
        break;
      case 'stalk':
        this.stalk(dt, s);
        break;
      case 'act':
        this.runAct(s);
        break;
      case 'draw':
        // Down over the sheath, waiting for him to breathe. How long he waits is anybody's guess; how long after the light is not.
        if (!this.told && this.t >= this.hold - LEAD + DRAW.meets) {
          this.told = true;
          this.on.tell(true);
        }
        if (this.t >= this.hold) {
          this.begin('iai');
          this.on.dash();
        }
        break;
      case 'charge':
        if (this.t >= CHARGE.most) this.settle(0.5);
        break;
      case 'reel':
        if (this.t >= this.hold) this.settle(rnd(this.roll, 0.15, 0.5));
        break;
      case 'crash':
        if (this.t >= CHARGE.crash) this.settle(0.4);
        break;
      case 'broken':
        if (this.t >= this.sheet.broken) this.getUp();
        break;
    }
  }

  private runAct(s: Sense): void {
    const a = this.data!;
    const tellAt = Math.max(0, (a.strikes[0]?.at ?? a.launch?.at ?? 0) - LEAD);
    if (!this.told && (a.strikes.length || a.launch) && this.t >= tellAt) {
      this.told = true;
      this.on.tell(!!a.crush);
    }
    while (this.struck < a.strikes.length && this.t >= a.strikes[this.struck]!.at) {
      this.on.strike(a.strikes[this.struck++]!);
      // The blow may have been turned, and him with it.
      if (this.state !== 'act' || this.data !== a) return;
    }
    if (a.launch && !this.launched && this.t >= a.launch.at) {
      this.launched = true;
      this.on.launch(a.launch.what);
    }
    if (a.link !== undefined && this.queue.length && this.t >= a.link) {
      // He carries a combination on only while there is somebody in it.
      const next = this.queue.shift()!;
      if (s.alive && s.dist < 5.2 && Math.abs(s.rise) < 1.6) {
        this.begin(next);
        return;
      }
      this.queue.length = 0;
    }
    if (this.t < a.free) return;
    if (this.act === 'iaiSet') {
      this.state = 'draw';
      this.hold = rnd(this.roll, DRAW.wait[0], DRAW.wait[1]);
      this.t = 0;
      this.told = false;
      return;
    }
    if (this.act === 'chargeSet') {
      this.state = 'charge';
      this.act = 'charge';
      this.t = 0;
      this.on.play('charge', { mix: 0.12 });
      return;
    }
    if (this.act === 'rise' && this.wantsSecond) return this.kindle();
    this.settle(this.act === 'salute' ? 0.35 : undefined);
  }

  /** Back to walking round him with a guard up. */
  private settle(rest?: number): void {
    this.state = 'stalk';
    this.act = null;
    this.queue.length = 0;
    this.t = 0;
    const tempo = this.sheet.tempo[this.second ? 1 : 0];
    this.rest = rest ?? rnd(this.roll, 0.45, 1.15) * tempo;
    if (this.roll() < 0.4) this.circle = -this.circle;
    if (this.wantsSecond && !this.second) this.kindle();
  }

  private begin(name: ActName, o: { mix?: number; mirror?: boolean } = {}): void {
    this.state = 'act';
    this.act = name;
    this.t = 0;
    this.struck = 0;
    this.launched = this.told = false;
    this.gesturing = 0;
    this.walk.ahead = this.walk.side = 0;
    this.mirror = o.mirror ?? false;
    this.on.play(name, { mix: o.mix ?? 0.09, mirror: this.mirror });
    if (name === 'leap') this.on.leap();
  }

  private kindle(): void {
    this.wantsSecond = false;
    this.second = true;
    this.on.kindled();
    this.on.said('second');
    if (this.id === 'retainer') this.begin('kindle', { mix: 0.14 });
    else this.begin('rise', { mix: 0.14 });
  }

  private getUp(): void {
    this.on.opened(false);
    this.composure = 0;
    this.quiet = 0;
    this.on.said('rise');
    this.begin('rise', { mix: 0.12 });
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Choosing
  // -------------------------------------------------------------------------------------------------------------------------

  private stalk(dt: number, s: Sense): void {
    this.rest -= dt;
    this.steer(s);
    if (!s.alive || this.gesturing > 0.12) return;
    // Under a gun he does not stand still to be shot.
    if (this.id === 'retainer' && s.gun && s.aimed > 0.22 && s.sees && s.dist > 4 && this.slipReady <= 0) {
      this.slipReady = rnd(this.roll, 1.1, 2.1);
      this.begin('slip', { mirror: this.roll() < 0.5 });
      return;
    }
    if (this.rest > 0 || s.wait) return;
    const next = this.choose(s);
    if (!next) {
      this.rest = 0.12;
      return;
    }
    this.queue = next.slice(1);
    this.begin(next[0]!);
  }

  /** Where his feet go between attacks. */
  private steer(s: Sense): void {
    const { measure } = this.sheet;
    const w = this.walk;
    w.run = false;
    if (this.id === 'retainer' && s.sees && s.rise > 1.7 && s.dist < LEAP.from[1]) {
      // Up on something, and he can be jumped at from here: not from right under him.
      w.ahead = s.dist < 4 ? -0.8 : 0;
      w.side = this.circle * 0.8;
      return;
    }
    if (!s.sees || !s.open || s.dist > 9) {
      w.ahead = 1;
      w.side = 0;
      w.run = s.dist > 6.5 || !s.sees;
      return;
    }
    if (s.dist > measure[1]) {
      w.ahead = 1;
      w.side = this.circle * 0.55;
      w.run = s.gun && s.dist > 6;
    } else if (s.dist < measure[0]) {
      w.ahead = -0.7;
      w.side = this.circle * 0.7;
    } else {
      w.ahead = this.rest < 0.25 ? 0.5 : 0;
      w.side = this.circle;
    }
  }

  private can(name: ActName): boolean {
    return (this.ready[name] ?? 0) <= 0;
  }

  private use(name: ActName, seconds: number): ActName {
    this.ready[name] = seconds;
    return name;
  }

  choose(s: Sense): ActName[] | null {
    return this.id === 'retainer' ? this.retainer(s) : this.incumbent(s);
  }

  private retainer(s: Sense): ActName[] | null {
    const high = Math.abs(s.rise) > 1.7, r = this.roll;
    // Hiding on a roof over his head is no hiding.
    if (!s.sees) return high && s.rise > 0 && s.rise < 5.2 && s.dist < 4.5 && this.can('leap') ? [this.use('leap', rnd(r, 2, 3.4))] : null;
    // Out of his reach altogether: the cut goes instead of him, once he has it.
    // On top of something, he is not safe: the samurai goes up after him, or sends the cut.
    if (high && s.rise < 5.2 && s.dist < LEAP.from[1] && this.can('leap')) return [this.use('leap', rnd(r, 2, 3.4))];
    if ((high || !s.open || s.dist > 9) && (this.second || high) && s.dist > 2.5 && s.dist < 24 && this.can('wave')) return [this.use('wave', this.second ? rnd(r, 3.2, 5) : rnd(r, 4.5, 7))];
    if (high || !s.open) return null;
    if (s.dist >= DRAW.from[0] && s.dist <= DRAW.from[1] && this.can('iaiSet') && r() < (s.gun ? 0.75 : 0.45)) return [this.use('iaiSet', rnd(r, 6, 9.5) * (this.second ? 0.7 : 1))];
    if (s.dist >= LEAP.from[0] && s.dist <= LEAP.from[1] && this.can('leap') && r() < 0.5) return [this.use('leap', rnd(r, 5, 8))];
    if (s.dist > 5.2) return null;
    if (s.dist > 3.3 || (s.guarding && r() < 0.18)) return r() < 0.5 && this.can('tsuki') ? [this.use('tsuki', rnd(r, 2, 4))] : s.dist < 4.4 ? this.combo(s) : null;
    // Too close to swing: he makes room and cuts as he goes.
    if (s.dist < 1.5 && r() < 0.5) return ['back'];
    return this.combo(s);
  }

  private incumbent(s: Sense): ActName[] | null {
    const high = Math.abs(s.rise) > 1.7, r = this.roll;
    if (!s.sees) return high && s.rise > 0 && s.dist < 3.7 && this.can('overhead') ? [this.use('overhead', rnd(r, 1.6, 2.8))] : null;
    // Up on something within reach of the sword he is simply hit; higher, what he is standing on is.
    if (high && s.rise > 0 && s.dist < 3.7) return s.rise < this.sheet.above && r() < 0.5 ? ['sweepR'] : this.can('overhead') ? [this.use('overhead', rnd(r, 1.6, 2.8))] : null;
    if (!high && !s.open && s.dist < 18 && this.can('drag')) return [this.use('drag', rnd(r, 4, 6))];
    if (high || !s.open) return null;
    if (s.dist >= CHARGE.from[0] && s.dist <= CHARGE.from[1] && this.can('chargeSet') && r() < (s.gun ? 0.8 : 0.4)) return [this.use('chargeSet', rnd(r, 5.5, 8.5) * (this.second ? 0.65 : 1))];
    if (s.dist > 7 && s.dist < 18 && this.can('drag') && r() < 0.6) return [this.use('drag', rnd(r, 6, 9))];
    if (s.dist > 5.2) return null;
    // A man behind his own blade gets a boot in it.
    if (s.dist < 2.5 && s.guarding && this.can('boot') && r() < 0.6) return [this.use('boot', rnd(r, 3, 5)), ...(this.second && r() < 0.5 ? ['overhead' as const] : [])];
    if (s.dist < 1.9 && r() < 0.5) return ['pommel', 'sweepR'];
    if (s.dist > 3.5) return r() < 0.7 && this.can('halfsword') ? [this.use('halfsword', rnd(r, 2.5, 4.5))] : s.dist < 4.6 ? this.combo(s) : null;
    return this.combo(s);
  }

  private combo(s: Sense): ActName[] {
    const list = COMBOS[this.id].filter(c => !c.second || this.second);
    // Against a guard he goes for the one a guard will not hold.
    const weigh = (c: (typeof list)[number]) => c.weight * (s.guarding && actOf(this.id, c.acts[c.acts.length - 1]!).crush ? 4 : 1);
    let at = this.roll() * list.reduce((n, c) => n + weigh(c), 0);
    for (const c of list) if ((at -= weigh(c)) <= 0) return [...c.acts];
    return [...list[0]!.acts];
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // What is done to him
  // -------------------------------------------------------------------------------------------------------------------------

  /** A swing of the player's is about to land. What his blade makes of it; null lets it in. `ahead`: cosine it comes from. */
  swung(kind: Swing, ahead: number, full = false): Meet | null {
    this.quiet = 0;
    const c = this.sheet.composure;
    if (this.state === 'broken' || this.state === 'crash') return null;
    if (this.state === 'reel') {
      this.wear(c.open);
      return null;
    }
    if (kind === 'kick') return this.kicked(ahead);
    // Committed, or struck from behind: only his plates are in the way.
    const guards = this.state === 'stalk' || (this.state === 'act' && (this.act === 'rise' || this.act === 'salute' || this.act === 'kindle' || this.act === 'back' || this.act === 'slip'));
    if (!guards || ahead < -0.05) {
      if (this.state === 'draw' || this.state === 'charge') this.wear(c.block);
      return null;
    }
    this.lights = kind === 'light' ? this.lights + 1 : this.lights;
    this.lightAgo = 0;
    if (kind === 'heavy' || full) {
      // A blow with everything behind it cannot be flicked aside. It is held, and it costs him.
      this.wear(full ? c.heavy * 1.5 : c.heavy);
      if (this.kneeling) return null;
      this.answer('block', 0.3);
      return 'block';
    }
    const [first, more, most] = this.sheet.parry;
    const chance = Math.min(most, first + more * Math.max(0, this.lights - 1)) * (kind === 'thrust' ? 1.25 : 1);
    if (this.state === 'stalk' && this.roll() < chance) {
      this.lights = this.blocks = 0;
      this.answer('parry', this.id === 'retainer' ? 0.2 : 0.32);
      this.queue = [];
      this.rest = 0;
      return 'parry';
    }
    this.wear(c.block);
    if (this.kneeling) return null;
    this.answer('block', 0.24);
    if (++this.blocks >= 3) {
      // Three on the guard is enough of that.
      this.blocks = 0;
      this.rest = 0.05;
    }
    return 'block';
  }

  /** After he has thrown the player's blade aside. */
  riposte(): void {
    if (this.state !== 'stalk' && this.state !== 'act') return;
    if (this.id === 'retainer') {
      this.queue = this.second ? ['gyaku'] : [];
      this.begin('riposte', { mix: 0.05 });
    } else {
      this.queue = [];
      this.begin(this.roll() < 0.5 ? 'pommel' : 'boot', { mix: 0.08 });
    }
  }

  private kicked(ahead: number): Meet | null {
    if (this.state === 'act' && this.data!.strikes.length && this.t < (this.data!.strikes[0]?.at ?? 0) && this.id === 'retainer') {
      // A boot in the chest in the middle of a wind-up.
      this.wear(12);
      if (!this.kneeling) this.stagger(0.6);
      return null;
    }
    if (this.state !== 'stalk' || ahead < 0) return null;
    if (this.kickReady > 0) {
      this.answer('block', 0.24);
      return 'block';
    }
    this.kickReady = 4;
    this.wear(this.id === 'retainer' ? 12 : 7);
    if (!this.kneeling) this.stagger(this.id === 'retainer' ? 0.75 : 0.5);
    return null;
  }

  /** A round is on its way in. True if his blade is in it. The Incumbent never tries: that is what the plate is for. */
  shot(damage: number, ahead: number, o: { pellet?: boolean; big?: boolean } = {}): boolean {
    this.quiet = Math.min(this.quiet, 1);
    if (this.id !== 'retainer') return false;
    if (this.open || ahead < EYE.cos) return false;
    if (this.state === 'act' && (this.act === 'rise' || this.act === 'iai')) return false;
    if (o.big || damage >= EYE.big) {
      // Too heavy to part. With his eye in he gets the flat to it and is walked backwards; without, it goes through him.
      if (this.eye < EYE.bigCost) return false;
      this.eye -= EYE.bigCost;
      this.shotAgo = 0;
      this.wear(16);
      if (!this.kneeling) this.stagger(0.45);
      return true;
    }
    const attacking = this.state === 'act' || this.state === 'draw';
    const p = (EYE.chance[0] + (EYE.chance[1] - EYE.chance[0]) * (this.eye / EYE.most)) * (attacking ? EYE.attacking : 1);
    this.shotAgo = 0;
    if (this.roll() >= p) return false;
    const { base, share, most, pellet } = EYE.cost;
    this.eye = Math.max(0, this.eye - (o.pellet ? pellet : Math.min(most, base + damage * share)));
    this.wear(0.5);
    return true;
  }

  /** A rocket, a shell or a grenade is about to touch him. True if he turns it, and whether it goes back. */
  turns(ahead: number): 'back' | 'wide' | null {
    if (this.open || this.turnReady > 0 || ahead < TURN.cos[this.id]) return null;
    if (this.state === 'act' && this.data!.strikes.length > 0 && this.id === 'retainer') return null;
    if (this.state === 'act' && (this.act === 'iai' || this.act === 'rise')) return null;
    this.turnReady = TURN.again[this.id];
    if (this.id === 'retainer') this.eye = Math.max(0, this.eye - 30);
    return this.roll() < TURN.back[this.id] ? 'back' : 'wide';
  }

  /** A blast went off beside him: the way through for a man with only rockets. */
  blast(damage: number): void {
    if (this.state === 'broken' || this.state === 'dead') return;
    const c = this.sheet.composure;
    this.quiet = 0;
    const loss = Math.min(c.blastMost, damage * c.blast);
    this.wear(loss);
    if (!this.kneeling && loss > (this.id === 'retainer' ? 12 : 18)) this.stagger(this.id === 'retainer' ? 0.7 : 0.45);
  }

  /** What became of one of his blows on a player. */
  met(result: 'parry' | 'block' | 'broken' | 'hit' | 'miss', blow: { parried: number }): void {
    if (this.state === 'dead') return;
    if (result === 'parry') {
      this.quiet = 0;
      const last = this.health < this.sheet.health * 0.25;
      this.wear(last ? this.sheet.composure.most : blow.parried);
      if (this.kneeling) return;
      this.stagger(this.sheet.reel);
      if (this.roll() < 0.35) this.on.said('parried');
    } else if (result === 'broken') {
      // He has the player's guard down. He lets him know it, and does not take his head on the spot.
      this.queue.length = 0;
    } else if (result === 'block') this.wear(1.5);
  }

  private wear(amount: number): void {
    if (this.state === 'broken' || this.state === 'dead') return;
    this.composure = Math.min(this.sheet.composure.most, this.composure + amount);
    if (this.composure < this.sheet.composure.most) return;
    this.state = 'broken';
    this.act = null;
    this.queue.length = 0;
    this.t = 0;
    this.on.play('broken', { mix: 0.1 });
    this.on.opened(true);
  }

  private stagger(seconds: number): void {
    this.state = 'reel';
    this.act = null;
    this.queue.length = 0;
    this.t = 0;
    this.hold = seconds;
    this.on.play('reel', { mix: 0.05 });
  }

  private answer(clip: 'block' | 'parry', seconds: number): void {
    this.gesturing = seconds;
    if (this.state === 'act') this.settle(0.1);
    this.on.gesture(clip);
  }

  /** The charge ended against something: a player, or a wall. */
  impact(what: 'player' | 'wall'): void {
    if (this.state !== 'charge') return;
    if (what === 'player') return this.begin('bash', { mix: 0.05 });
    this.state = 'crash';
    this.act = null;
    this.t = 0;
    this.wear(24);
    if (this.kneeling) return;
    this.on.play('crash', { mix: 0.05 });
  }

  /** An execution let go of him. */
  freed(): void {
    if (this.state === 'dead') return;
    this.getUp();
  }

  /** The charge ran out of floor. */
  halt(): void {
    if (this.state === 'charge') this.settle(0.4);
  }

  /** The way round him he was going is a wall or a drop. */
  turnAbout(): void {
    this.circle = -this.circle;
  }

  /** Something short of a hit: a plate gone off him. */
  unsettle(amount: number): void {
    this.quiet = 0;
    this.wear(amount);
  }

  /** The cut he let fly came back. */
  returned(): void {
    this.quiet = 0;
    this.wear(30);
    if (!this.kneeling && this.state !== 'dead') this.stagger(this.sheet.reel);
  }

  /** His flesh took `amount`: the manager's word, after the plates. */
  hurt(health: number): void {
    this.health = health;
    this.quiet = 0;
    if (!this.second && health <= this.sheet.health * this.sheet.second) this.wantsSecond = true;
  }

  die(): void {
    this.state = 'dead';
    this.act = null;
    this.queue.length = 0;
  }
}

/** Which blow a sheathed cut, a charge or a landing is. */
export const SPECIAL: Readonly<Record<'draw' | 'charge' | 'wave' | 'drag' | 'quake', BlowId>> = {
  draw: 'duel_retainer_draw', charge: 'duel_incumbent_charge', wave: 'duel_retainer_wave', drag: 'duel_incumbent_quake', quake: 'duel_incumbent_quake',
};
