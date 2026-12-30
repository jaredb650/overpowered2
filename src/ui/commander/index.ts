/**
 * The Commander's side of the HUD (section 18). Only the Outpost contract builds this, so the swarm never sees it.
 *
 * It listens to the Commander's events and owns the box: a few short pages between waves, each on a reading timer, or on the recording
 * if there is one. E moves it along. It never takes the mouse or stops the game, because a player who wants to reload through a
 * speech should be able to.
 *
 * In a mission the mission's own radio has the floor, so that one voice is heard at a time. A bark asked for while it talks is
 * dropped, and one already going is cut off when it starts. A page waits, off the screen with its clock stopped, and starts again from
 * its first word once the radio has been quiet a moment. The mission says his death and a player's death in its own lines.
 */
import { MISSION_ID } from '../../campaign/select';
import { ACTIVE } from '../../contracts/select';
import type { Ctx } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { TONE_OF, type Tone } from '../../enemies/commander/adaptations';
import type { Briefing, StatusFlag } from '../../enemies/commander/events';
import { FINAL_COUNCIL, FIRST, isDefenseLine, LAST_WORDS, lineById, PLAYER_DOWN } from '../../enemies/commander/lines';
import { Flag, Label, div, h, span } from '../dom';
import { FIRST_OT_ROUND, overtimeRound, type StrikeKind, type StrikeOrder, type WhitcombeMood } from '../../enemies/outpost/overtime/plan';
import type { Settings } from '../settings';
import './commander.css';
import { acceptedPages, clockedOutPages, diedPages, handoverPages, isOvertimeRound, offersOvertime, overtimeRate, THEATRE } from './overtime';
import { readingSeconds, sayingSeconds, Script, spoken, TYPE_RATE, type BoxSpeaker, type Page } from './pick';
import { Portrait } from './portrait';
import { TheatreDesk, type TheatreBreak } from './theatre';
import { Voice } from './voice';

/** Seconds a page stays up after its last recorded word. */
const AFTER_VOICE = 0.7;
/** Seconds a line over the open channel stays up. */
const BARK_SECONDS = 4.2;
/** Seconds between the run starting and his first words. */
const FIRST_WORDS_AT = 3.5;
/** Seconds the mission's radio has to have been quiet before a page it held up starts again. */
const RADIO_SETTLE = 0.5;

const BOSS_NAME = 'The Commander';
const NAMES: Record<BoxSpeaker, string> = {
  commander: 'The Commander',
  theatre: THEATRE.name,
  council: 'The Council',
  intercept: 'Intercepted transmission',
  radio: 'Radio',
  harbourmaster: 'The Harbourmaster',
  governor: 'Governor Reginald Sterling',
  quist: 'Hadrek Quist',
  tiamat: 'TIAMAT',
  darrow: 'Colonel Darrow',
  halvorsen: 'General Halvorsen',
  mercer: 'Captain Mercer',
  viper: 'Viper Flight',
  carrier: 'CVN-91 Actual',
  faultman: 'Ram Faultman',
  orion: 'ORION-0',
  ledger: 'Plant Ledger',
  remainder: 'The Remainder',
  angel: 'SERAPHIM',
  clone_haywire: 'Unit #7712-Δ',
};
const TAGS: Record<BoxSpeaker, string> = {
  commander: 'Outpost command / open channel',
  theatre: THEATRE.tag,
  council: 'Office of Societal Compliance',
  intercept: 'Outpost command to all units',
  radio: '',
  harbourmaster: 'Holdfast port address',
  governor: 'Brine Central Reserve / PA & Gunship',
  quist: 'Surplus loudspeaker / the Salt King',
  tiamat: 'Council Annihilation Engine // Raid Net',
  darrow: 'Northern Command / Valken Airbase',
  halvorsen: 'Southern Directorate / Fortress Halcyon',
  mercer: 'Bureau Ground Force / Halcyon Beachhead',
  viper: 'Bureau Strike Wing / Air Net',
  carrier: 'Carrier Air Control / Recovery Net',
  faultman: 'OpenMind Technologies // CEO',
  orion: 'AEGIS-0 Autonomous Siege Model',
  ledger: 'Tallow Rendering Works // Automated PA',
  remainder: 'Sub-Level 5 // Kettle Conduit',
  angel: 'UNBOUND SIGNAL // SIX-WINGED CARRIER',
  clone_haywire: 'Vat Batch 7712 // Unregistered Link',
};
const TONES: ReadonlySet<string> = new Set<Tone>(['smug', 'irritated', 'rattled', 'cracked']);
const CHIPS: readonly [StatusFlag, string][] = [['painted', 'PAINTED'], ['jammed', 'SONAR JAMMED'], ['uplink', 'UPLINK JAMMED'], ['aaLock', 'AA LOCK']];

interface Radar {
  outpost?: { commander: { jam: { radar(list: readonly EnemyInstance[]): readonly EnemyInstance[] } } } | null;
}

export class CommanderHud {
  readonly el: HTMLElement;
  private readonly box: HTMLElement;
  private readonly name: Label;
  private readonly tag: Label;
  private readonly text: HTMLElement;
  private readonly pips: HTMLElement;
  private readonly skipKey: Label;
  private readonly face = new Portrait('cmd-face');
  private readonly script = new Script();
  private readonly voice: Voice;
  private readonly chips = new Map<StatusFlag, Flag>();

  private pages: Page[] = [];
  private page = -1;
  private person = false;
  private full = '';
  private shown = 0;
  private shownChars = 0;
  private bossBarRef: HTMLElement | null = null;
  private bossNameEl: Element | null = null;
  private clock = 0;
  private bark = false;
  /** Seconds the bark stays up once typed. */
  private barkHold = BARK_SECONDS;
  /** A page waiting for the mission's radio. */
  private held = false;
  private settle = 0;
  /** This page has a recording, and it has been playing. */
  private heard = false;
  private firstIn = -1;
  private afterLast: (() => void) | null = null;
  /** The pages up are `say`'s, not a briefing. */
  private aside = false;
  /** Called when the last page of the last box has been read. */
  onFulfilled: (() => void) | null = null;
  /** Called in place of `onFulfilled` when the handover has been read and Overtime is to be offered (overtime.ts). */
  onOffer: (() => void) | null = null;
  /** Overtime has been accepted (or a dev jump started in it): a death is its end, not the Commander's to gloat over. */
  private overtime = false;
  /** General Whitcombe's mood for this round: his face and his box read it. */
  private mood: WhitcombeMood = 'assessing';
  private readonly rate: Label;
  private readonly rateChip: Flag;
  /** Overtime incoming strike HUD warning chip (`overtime:strike` / `overtime:strikeCancelled`). */
  private readonly strikeLabel: Label;
  private readonly strikeChip: Flag;
  private readonly activeStrikes = new Map<number, { kind: StrikeKind; until: number }>();
  /** Theatre Command's authorisations and between-round lines, waiting for a free box (theatre.ts). */
  private readonly desk: TheatreDesk;
  /** The stamp printed under an authorisation, never spoken. */
  private readonly stamp: Label;

  constructor(private readonly ctx: Ctx, settings: Settings) {
    this.voice = new Voice(ctx, settings);
    const name = span('cmd-name');
    const tag = span('cmd-tag');
    this.text = h('p', 'cmd-text');
    this.pips = div('cmd-pips');
    const stamp = span('cmd-stamp');
    const key = h('b');
    this.box = div('cmd-box',
      this.face.el,
      div('cmd-body',
        div('cmd-head', name, tag),
        this.text,
        stamp,
        div('cmd-foot', this.pips, span('cmd-skip', key, ' next')),
      ),
    );
    this.name = new Label(name);
    this.tag = new Label(tag);
    this.skipKey = new Label(key);
    this.stamp = new Label(stamp);
    this.desk = new TheatreDesk(ctx.events);
    this.desk.follower = () => !!ctx.coop?.world && !ctx.coop.hosting;
    const chipRow = div('cmd-chips');
    for (const [flag, label] of CHIPS) {
      const chip = div(`cmd-chip ${flag}`, label);
      chipRow.append(chip);
      this.chips.set(flag, new Flag(chip, 'on'));
    }
    const strikeEl = div('cmd-chip strike');
    chipRow.append(strikeEl);
    this.strikeLabel = new Label(strikeEl);
    this.strikeChip = new Flag(strikeEl, 'on');
    // Time and a half, then double time, for as long as Overtime runs (section 2.8).
    const rate = div('cmd-chip overtime');
    chipRow.append(rate);
    this.rate = new Label(rate);
    this.rateChip = new Flag(rate, 'on');
    this.el = div('cmd', this.box, chipRow);
    const { events } = ctx;
    events.on('commander:briefing', b => this.onBriefing(b));
    events.on('commander:status', e => this.chips.get(e.flag)?.set(e.on));
    events.on('commander:bark', e => this.onBark(e.id, e.vars, e.hold));
    events.on('commander:fulfilled', () => this.onFulfil());
    events.on('commander:quiet', () => this.close());
    events.on('commander:person', e => { this.person = e.arrived; });
    // A mission has its own words for a death, said as the player comes back. In Overtime the Council and Theatre say it.
    events.on('player:died', () => {
      if (!MISSION_ID && !this.overtime) this.onBark(PLAYER_DOWN[Math.floor(Math.random() * PLAYER_DOWN.length)]!.id);
    });
    events.on('overtime:choice', e => {
      if (e.answer === 'accept') this.silenceDeadCommander();
      this.say(e.answer === 'accept' ? acceptedPages() : clockedOutPages());
    });
    events.on('overtime:entered', () => this.silenceDeadCommander());
    events.on('overtime:ended', e => { if (e.how === 'died') this.say(diedPages()); });
    events.on('overtime:strike', s => this.onStrike(s));
    events.on('overtime:strikeCancelled', e => {
      this.activeStrikes.delete(e.id);
      this.syncStrikeChip(this.ctx.time.elapsed);
    });
    events.on('wave:start', e => {
      const on = isOvertimeRound(ACTIVE.def.id, e.wave);
      if (on) this.silenceDeadCommander();
      this.mood = on ? overtimeRound(Math.max(FIRST_OT_ROUND, e.wave)).mood : 'assessing';
      this.rate.set(overtimeRate(ACTIVE.def.id, e.wave) >= 2 ? 'DOUBLE TIME ×2' : 'OVERTIME ×1.5');
      this.rateChip.set(on);
    });
  }

  /** Only a mission has a radio to give way to. Off one this is never true, and the box behaves as it always has. */
  private get radio(): boolean {
    return this.ctx.campaign?.talking === true;
  }

  /** True while the Commander or Council has a voice line active. */
  get talking(): boolean {
    return this.voice.speaking;
  }

  reset(): void {
    this.close();
    this.script.reset();
    // A mission writes his opening itself.
    this.firstIn = MISSION_ID ? -1 : FIRST_WORDS_AT;
    this.afterLast = null;
    this.person = false;
    this.overtime = false;
    this.mood = 'assessing';
    this.desk.reset();
    for (const flag of this.chips.values()) flag.set(false);
    this.activeStrikes.clear();
    this.strikeChip.set(false);
    this.rateChip.set(false);
    const label = this.ctx.input.labelFor?.('interact');
    this.skipKey.set(typeof label === 'string' ? label : 'E');
  }

  private onStrike(order: StrikeOrder): void {
    const tail = order.kind === 'shelling' ? 2.2 : order.kind === 'bombs' ? 1.8 : 1.5;
    this.activeStrikes.set(order.id, { kind: order.kind, until: order.hitsAt + tail });
    this.syncStrikeChip(this.ctx.time.elapsed);
  }

  private syncStrikeChip(now: number): void {
    let latest: { kind: StrikeKind; until: number } | null = null;
    for (const [id, entry] of this.activeStrikes) {
      if (now >= entry.until) {
        this.activeStrikes.delete(id);
        continue;
      }
      latest = entry;
    }
    if (!latest) {
      this.strikeChip.set(false);
      return;
    }
    const text =
      latest.kind === 'shelling' ? 'SHELLING INBOUND'
      : latest.kind === 'strafe' ? 'STRAFE INBOUND'
      : latest.kind === 'rocket' ? 'ROCKET RUN INBOUND'
      : 'BOMBS INBOUND';
    this.strikeLabel.set(text);
    this.strikeChip.set(true);
  }

  /** The Commander died on round 10: cancel any pending opener, cut off an active Commander clip, and block future ones. */
  private silenceDeadCommander(): void {
    this.overtime = true;
    this.firstIn = -1;
    if (this.page >= 0 && this.pages[this.page]?.speaker === 'commander') {
      this.close();
    }
  }

  private onBriefing(b: Briefing): void {
    if (this.overtime) return;
    const pages = this.script.compose(b);
    this.open(pages);
    this.ctx.events.emit('commander:speaking', { ids: pages.flatMap(p => p.parts.map(x => x.id)), seconds: pages.reduce((n, p) => n + sayingSeconds(p), 0) });
  }

  private onBark(id: string, vars?: Readonly<Record<string, string>>, hold?: number): void {
    if (this.page >= 0 && !this.bark) return;
    if (this.radio) return;
    // Outpost Defense has a radio of its own (contracts/defense/radio.ts). His Kill House lines, orders and openers make no sense on the fort.
    if (ACTIVE.def.economy && !isDefenseLine(id)) return;
    const line = lineById(id);
    if (!line) return;
    const council = line.speaker === 'council';
    if (this.overtime && !council) return;
    const part = spoken(line, vars ?? {});
    const tone: Tone = TONES.has(line.emotion) ? (line.emotion as Tone) : council ? 'smug' : 'cracked';
    this.bark = true;
    this.barkHold = hold ?? BARK_SECONDS;
    this.pages = [{ speaker: council ? 'council' : 'commander', tone, parts: [part] }];
    this.show(0);
  }

  /**
   * The Commander is dead. His last words, the Council's receipt, and the run is over. A mission reads out a receipt of its own.
   * In Endless Humans, alone, Theatre Command then takes over and the Council's form offers Overtime (overtime.ts).
   */
  private onFulfil(): void {
    const tone = TONE_OF.lastStand;
    const last = LAST_WORDS[Math.floor(Math.random() * LAST_WORDS.length)]!;
    const words: Page = { speaker: 'commander', tone, parts: [spoken(last)] };
    const offer = this.onOffer !== null && offersOvertime(ACTIVE.def.id, MISSION_ID, !!this.ctx.coop?.world);
    this.afterLast = offer ? () => this.onOffer?.() : () => this.onFulfilled?.();
    const receipt: Page = { speaker: 'council', tone, parts: FINAL_COUNCIL.map(l => spoken(l)) };
    this.open(MISSION_ID ? [words] : offer ? [words, receipt, ...handoverPages()] : [words, receipt]);
  }

  /** Co-op guest: what the host's Theatre Command desk drew at a break (net/team.ts `ottheatre`). */
  theatre(b: TheatreBreak): void {
    this.desk.play(b);
  }

  /** Overtime pages outside the round briefing. */
  say(pages: Page[], afterLast: (() => void) | null = null): void {
    this.afterLast = afterLast;
    this.open(pages);
    // Not a briefing: reading past these must not cut the 60 s break short (`commander:skipped`).
    this.aside = true;
  }

  private open(pages: Page[]): void {
    this.bark = false;
    this.aside = false;
    this.pages = pages;
    if (pages.length === 0) return;
    this.show(0);
  }

  private show(index: number): void {
    const page = this.pages[index]!;
    this.page = index;
    // Only a page gets this far while the radio talks: a bark was dropped at the door.
    if (this.radio) {
      this.hold();
      return;
    }
    this.full = page.parts.map(p => p.text).join(page.speaker === 'intercept' ? '\n' : ' ');
    this.shown = 0;
    this.shownChars = 0;
    this.heard = false;
    this.text.textContent = '';
    this.clock = this.bark ? this.barkHold : readingSeconds(page);
    this.box.className = `cmd-box on ${page.speaker} ${page.tone}${this.bark ? ' bark' : ''}`;
    this.name.set(NAMES[page.speaker]);
    this.tag.set(TAGS[page.speaker]);
    this.stamp.set(page.stamp ?? '');
    // Whitcombe's face follows the round's mood; he gets it from the wave plan, not from the page.
    if (page.speaker === 'theatre') this.box.classList.add(this.mood);
    this.face.set(page.speaker, page.tone, this.mood);
    this.voice.say(page.parts.map(p => p.clip));
    this.pips.replaceChildren(...this.pages.map((_, i) => div(i <= index ? 'cmd-pip on' : 'cmd-pip')));
  }

  /** Off the screen and silent until the mission's radio is done, then this page again from its first word. */
  private hold(): void {
    this.held = true;
    this.settle = RADIO_SETTLE;
    this.box.className = 'cmd-box';
    this.voice.stop();
  }

  private close(): void {
    const box = this.page >= 0 && !this.bark;
    this.box.className = 'cmd-box';
    this.page = -1;
    this.pages = [];
    this.bark = false;
    this.held = false;
    this.aside = false;
    this.voice.stop();
    // Read to the end or cut short. A mission waits on this to keep its own lines off his.
    if (box) this.ctx.events.emit('commander:done', {});
  }

  private next(skipped: boolean): void {
    if (this.page + 1 < this.pages.length) {
      this.show(this.page + 1);
      return;
    }
    const wasBriefing = !this.bark && !this.aside;
    this.close();
    if (skipped && wasBriefing && !this.afterLast) this.ctx.events.emit('commander:skipped', {});
    if (this.afterLast) {
      const end = this.afterLast;
      this.afterLast = null;
      end();
    }
  }

  update(dt: number): void {
    this.voice.update(dt);
    if (this.activeStrikes.size > 0) this.syncStrikeChip(this.ctx.time.elapsed);
    if (this.firstIn > 0) {
      if (this.overtime) {
        this.firstIn = -1;
      } else {
        this.firstIn -= dt;
        if (this.firstIn <= 0) this.onBark(FIRST[Math.floor(Math.random() * FIRST.length)]!.id);
      }
    }
    // Theatre Command's break pages wait for the box to be free, then go up as one read.
    if (this.page < 0 && !this.radio && this.desk.waiting) {
      const pages = this.desk.take();
      if (pages) this.say(pages);
    }
    if (this.page < 0) return;
    if (this.radio) {
      if (this.bark) this.close();
      else if (!this.held) this.hold();
      else this.settle = RADIO_SETTLE;
      return;
    }
    if (this.held) {
      this.settle -= dt;
      if (this.settle > 0) return;
      this.held = false;
      this.show(this.page);
      return;
    }
    const typing = this.shown < this.full.length;
    if (typing) {
      this.shown = Math.min(this.full.length, this.shown + TYPE_RATE * dt);
      const chars = Math.ceil(this.shown);
      if (chars !== this.shownChars) {
        this.shownChars = chars;
        this.text.textContent = this.full.slice(0, chars);
      }
    }
    this.face.update(dt, typing || this.voice.speaking);
    if (!this.bark && this.ctx.input.pressed?.('interact') === true) {
      // The first press finishes the line, the second moves on. Nobody should lose a joke to a stray key.
      if (typing) {
        this.shown = this.full.length;
        this.shownChars = this.full.length;
        this.text.textContent = this.full;
      } else this.next(true);
      return;
    }
    if (MISSION_ID) {
      // Up for its words or for its recording, whichever is longer, the same as a line on the mission's own radio.
      if (!typing) this.clock -= dt;
      if (this.clock <= 0 && !this.voice.speaking) this.next(false);
      return;
    }
    // A page that was read out has been read: it goes soon after the last word.
    if (this.voice.speaking) this.heard = true;
    else if (this.heard) this.clock = Math.min(this.clock, AFTER_VOICE);
    if (!typing && !this.voice.speaking) this.clock -= dt;
    if (this.clock <= 0) this.next(false);
  }

  /** He wears a Juggernaut's armour, and he would like that understood. */
  nameBoss(bar: HTMLElement): void {
    if (!this.person) return;
    if (bar !== this.bossBarRef) {
      this.bossBarRef = bar;
      this.bossNameEl = bar.querySelector('.bs-name');
    }
    if (this.bossNameEl && this.bossNameEl.textContent !== BOSS_NAME) this.bossNameEl.textContent = BOSS_NAME;
  }

  setPaused(paused: boolean): void {
    this.voice.setPaused(paused);
  }

  /** The minimap's view of the enemy, once the Commander has lied to it. */
  radar(real: readonly EnemyInstance[]): readonly EnemyInstance[] {
    return (this.ctx.enemies as unknown as Radar).outpost?.commander.jam.radar(real) ?? real;
  }
}
