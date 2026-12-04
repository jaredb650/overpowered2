/**
 * Co-op's team rules: going down, bleeding out, reviving, spectating, how a run ends, the team's break between waves, and what
 * each player reports about themselves (health, kills, credits) for the teammates strip and the Tab board.
 *
 * The host decides every life. A player at 0 health goes DOWN: they crawl (Player.downed) and can be revived by any
 * teammate holding E beside them for ALLY.revive seconds (the allies' hold, src/allies/rules.ts OrderKey; no stim spent).
 * After BLEED_MS down they are DEAD and watch a living teammate. **Everyone dead or down comes back when the wave is
 * cleared**, so the whole team shops in the break; a second pass runs as the next wave starts.
 *
 * Endings: a run only ever ends through `finish` (host) and the `over` event, which puts the team board on every screen:
 * a wipe, the Commander dead in Endless Humans, a mission won. No screen falls back to the solo game-over or "complete" page,
 * and the host's world keeps running under the board.
 *
 * The break (teamBreak.ts): 45 s after a cleared wave, 60 s before a boss wave, ended early when every player has pressed the
 * next-wave key. Single player keeps its own break.
 *
 * Seats: what the host keeps for a player who drops and comes back, under the player's stable id (the browser's, lobby.ts):
 * the purse (credits, score, kills), the kit (kit.ts) and whether they were alive. A rejoin gives the kit back and is never a
 * free revive: someone who left dead or down comes back dead and waits for the team's next respawn.
 *
 * Economy: each player's own purse is their own Crucible shop (contracts/shop). Kill pay goes to whoever killed
 * (world/credit.ts attributes kills; a guest replays its own kills as local `enemy:killed`). The wave-clear bonus is shared:
 * every player, alive or not, is paid the full wave pay by their own shop when the host's `wave:clear` reaches them.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { WavePhase } from '../core/gameplay';
import { cheatsOn } from '../core/cheats';
import { OrderKey } from '../allies/rules';
import { MISSION_ID } from '../campaign/select';
import { adoptRules, crucibleRules } from '../contracts/crucible';
import { DEFAULT_RULES, diffRules, sanitizeRules, type CrucibleRules } from '../enemies/rules';
import { isTitanWave } from '../enemies/waves';
import { ACCEPT_BREAK_SECONDS, FIRST_OT_ROUND, overtimeRound, type Commitment, type FormAnswer, type NetChoice, type NetJoin, type NetRound, type OvertimeWaves } from '../enemies/outpost/overtime/plan';
import { cleanChoice, cleanJoin, cleanRound, cleanTheatre, finite, isOvertimeRound, OT_FORM_MS, OT_HANDOVER_MS, OT_TIMEOUT, OT_WHITCOMBE } from './world/overtime';
import type { NetTheatre } from './world/overtime';
import type { TheatreBreak } from '../ui/commander/theatre';
import { COLORS } from './remote';
import type { CoopSession } from './index';
import { applyKit, cleanKit, readKit, type Kit } from './kit';
import type { WorldEvent } from './worldProtocol';
import type { Router } from './world/router';
import { validVec, type Vec } from './world/wire';
import { spread } from './mission';
import { Marks } from './marks';
import { TeamBreak } from './teamBreak';

export type LifeState = 'up' | 'down' | 'dead';
/** How a run ended: everyone down, the contract fulfilled (the Commander dead) or a mission won. (A lost host is the session's own board.) */
export type Ending = 'wipe' | 'fulfilled' | 'mission' | 'overtime';
const ENDINGS: readonly Ending[] = ['wipe', 'fulfilled', 'mission', 'overtime'];
/** What one player shows the others: the teammates strip and the Tab board. Clamped on arrival (`cleanCard`). */
export interface Card {
  slot: number; state: LifeState; bleed: number; life: number; hp: number; max: number; armor: number;
  kills: number; score: number; credits: number; downs: number; revives: number; ping: number;
  /** This player has the cheat panel unlocked: said on the strip and the boards, never hidden. */
  cheats: boolean;
  /** In a menu, a shop or the loadout: standing still on purpose. */
  menu: boolean;
  /** A guest's own word that its seat is settled (the host's `restore` has been applied): only then is its purse kept. */
  ok: boolean;
}
/** The team's events on the wire. */
export type TeamEvent =
  /** Guest to host: I am at 0 health, on life `life`. */
  | { t: 'life'; slot: number; alive: boolean; life: number }
  /** Guest to host: my card, 4 Hz. Host to guests: everyone's, 4 Hz, with the host's word on life, bleed and ping. */
  | { t: 'card'; card: Card }
  /** `more`: what the host counts as left beyond the enemies alive (its queue, less its prisoners), for a guest's count of them. */
  | { t: 'team'; list: Card[]; more?: number }
  /** Guest to host: I held E over this downed player. */
  | { t: 'revive'; slot: number }
  /** Host: this player is up again, revived (`by` the reviver's slot) or respawned at a wave's end or start. */
  | { t: 'up'; slot: number; life: number; how: 'revive' | 'respawn'; by: number; at?: Vec; yaw?: number; medic?: boolean }
  /**
   * Host: the waves' own events, replayed on guests so their shops, pods, banners and ammo follow the host's waves.
   * `titan`: the boss of a boss wave, by the host's rules (a guest's own saved rules may differ). `phase`, `next`: the waves'
   * phase and clock as the event went out, which a guest sets before it replays the event (`followPhase`).
   */
  | { t: 'wave'; kind: 'start' | 'clear'; wave: number; total: number; boss: boolean; bonus: number; titan?: boolean; phase?: string; next?: number; overtime?: NetRound }
  /** Host: the run is over for everyone; the cards are the final board. `how` says which ending (absent: a wipe). */
  | { t: 'over'; wave: number; cards: Card[]; won?: boolean; how?: Ending }
  /**
   * Host to a guest whose world just came up, always, once: the seat is settled. For a returning player it carries the
   * purse and score they left with, the kit, and `dead` if they left dead or down.
   */
  | { t: 'restore'; credits: number; score: number; kills: number; kit?: Kit; dead?: boolean; hp?: number; armor?: number }
  /** Guest to host: my kit as it stands, sent when it changes (at most every KIT_MS). */
  | { t: 'kit'; kit: Kit }
  /** Guest to host: the next-wave key, pressed in a break. */
  | { t: 'ready' }
  /** Host: who has voted to start the next wave (slots), how many votes it takes, and whose vote this was (-1: a reset). */
  | { t: 'vote'; ready: number[]; need: number; by: number }
  /**
   * Host to a guest whose world has come up, or whose connection is back: where the waves stand. A new page gets the banner
   * the others had and, in a break, the clock and the vote. `back`: the same page returning after a drop, which has seen the
   * banner (or is sent the wave's own event it missed), so only the clock and the vote are put right. `rules`: the host's
   * Crucible rules where they differ from the standard game (`diffRules`), which are the run's rules on every screen.
   */
  | { t: 'sync'; wave: number; phase: WavePhase; left: number; rest: boolean; custom: boolean; rules?: Record<string, unknown>; ready: number[]; need: number; back?: boolean; overtime?: NetJoin }
  /** Only the host can open or answer the form. A late guest hears the current phase, with seconds remaining. */
  | { t: 'otform'; phase: 'handover' | 'offer'; left: number }
  | { t: 'otchoice'; choice: NetChoice; expired?: boolean }
  | { t: 'otenter'; join: NetJoin }
  | { t: 'otcommit'; round: number; index: number }
  /** Theatre Command's box at a break: the host's draw, so every screen reads the same line. Never replayed to a late joiner. */
  | ({ t: 'ottheatre' } & NetTheatre)
  /** A ping: a marker in the world, for everyone. A guest's goes to the host, who stamps the slot and passes it on. */
  | { t: 'mark'; at: Vec; slot?: number };
/** The events `receive` takes on each side, for the world's router. */
const HOST_EVENTS = ['life', 'card', 'revive', 'kit', 'ready'] as const;
const GUEST_EVENTS = ['team', 'up', 'wave', 'over', 'restore', 'vote', 'sync', 'otform', 'otchoice', 'otenter', 'otcommit', 'ottheatre'] as const;

/** Down to dead. The allies bleed for longer; a friend should be reached in a wave, not after it. */
export const BLEED_MS = 30_000;
/** Health a revived player gets back. */
export const REVIVE_HEALTH = 40;
/** Metres from a downed friend at which E revives. A little more for the host's check, for the pose's lag. */
export const REVIVE_REACH = 2.4;
const HOST_REACH = 4.5;
const CARD_MS = 250;
/** A guest that is down while the host's cards say it is up says so again after this long, and this often. */
export const DISPUTE_MS = 1000;
/** A guest whose seat is not settled yet asks the host for it this often (`worldsync`). */
const ASK_MS = 1000;
/** A guest's kit goes to the host when it has changed, checked this often. */
export const KIT_MS = 2000;
/**
 * A player whose connection drops while they are on their feet still counts as up, for a wipe, for this long. The session
 * keeps their seat 60 s and they are usually back in a few; without this the last one standing losing their link for a
 * second ended the run on that frame. Not back by then, the wipe rules apply. A deliberate leave is not a lost seat.
 */
export const LOST_UP_MS = 10_000;
/**
 * Once such a player's connection answers again they are on their way back in (the lobby has them 'loading' until their page
 * says where it is, a round trip or two): they get at least this long to arrive, even if the ten seconds run out meanwhile.
 */
export const LOST_BACK_MS = 5_000;
/** A host frame longer than this is a stall (a hitch, a sleeping tab): the bleed clocks do not count the excess. */
const STALL_MS = 250;
/** After the Commander falls his last words are read out before the board (ui/commander); if they never finish, the board comes anyway. */
const FULFILLED_WAIT_MS = 25_000;
const DOWN_COLOR = '#ff3b3b';
/** The host's custom Crucible rules run the shared world: every player is told, once. */
const CUSTOM_LINE = 'HOST\'S CUSTOM RULES APPLY · unranked';
const GOOD = '#79f1ad';

/** One player's life, as the host keeps it. `life` counts lives, so damage meant for an earlier one is dropped. */
export class TeamLife {
  state: LifeState = 'up';
  life = 0;
  bleedUntil = 0;
  get down(): boolean { return this.state !== 'up'; }
  /** At 0 health. False if already down or dead. */
  fall(now: number): boolean {
    if (this.state !== 'up') return false;
    this.state = 'down';
    this.bleedUntil = now + BLEED_MS;
    return true;
  }
  /** A teammate's hold: only from down. */
  revive(): boolean {
    if (this.state !== 'down') return false;
    this.state = 'up';
    this.life++;
    return true;
  }
  /** The wave is cleared, or a new one starts: the dead and anyone still down come back. */
  respawn(): boolean {
    if (this.state === 'up') return false;
    this.state = 'up';
    this.life++;
    return true;
  }
  /** True the moment a downed player bleeds out. */
  bleed(now: number): boolean {
    if (this.state !== 'down' || now < this.bleedUntil) return false;
    this.state = 'dead';
    return true;
  }
  accepts(life: number): boolean { return this.state === 'up' && life === this.life; }
}

/** Nobody is up: the run is over. An empty team is not a wipe. */
export const wiped = (lives: readonly TeamLife[]): boolean => lives.length > 0 && lives.every(life => life.state !== 'up');

const STATES: readonly LifeState[] = ['up', 'down', 'dead'];
const int = (value: unknown, max: number): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0;

/** A card as it arrives from someone else's browser: every field clamped, nothing else kept. */
export function cleanCard(value: unknown): Card | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Partial<Card>;
  if (!Number.isInteger(c.slot) || c.slot! < 0 || c.slot! > 3) return null;
  return {
    slot: c.slot!, state: STATES.includes(c.state as LifeState) ? c.state! : 'up', bleed: int(c.bleed, 60), life: int(c.life, 1e6),
    hp: int(c.hp, 1000), max: int(c.max, 1000) || 100, armor: int(c.armor, 1000), kills: int(c.kills, 1e6), score: int(c.score, 1e9),
    credits: int(c.credits, 1e9), downs: int(c.downs, 1e4), revives: int(c.revives, 1e4), ping: int(c.ping, 9999),
    cheats: c.cheats === true, menu: c.menu === true, ok: c.ok === true,
  };
}

/** Host: what is kept for a player across a drop, under their stable id. */
interface Seat {
  purse: Card | null;
  kit: Kit | null;
  /** They left dead or down: they come back dead. */
  dead: boolean;
  /** Their cheats were on the last time their card said. */
  cheats: boolean;
}

export class Team {
  /** Host: every player's life by lobby id. Guests mirror the host's cards into it. */
  readonly lives = new Map<string, TeamLife>();
  /** Every player's latest card, by slot. */
  readonly cards = new Map<number, Card>();
  /** Spent at the end: the cards as the run ended, for the end-of-run board. */
  final: Card[] | null = null;
  ending: Ending | null = null;
  overWave = 0;
  downs = 0;
  revives = 0;
  reviving = false;
  /** The boss of the wave that last started is a Titan, by the host's rules (the HUD's banner reads it). */
  titanWave = false;
  /** The host plays on custom Crucible rules: said once to everyone. */
  customRules = false;
  /** The break between waves: its length and the ready vote. */
  readonly rest: TeamBreak;
  /** Pings: markers in the world, for everyone. */
  readonly marks: Marks;
  private readonly key = new OrderKey();
  private nextCard = 0;
  private nextAsk = 0;
  private nextKit = 0;
  private sentKit = '';
  private watching = -1;
  private readonly seat = { position: new THREE.Vector3(), yaw: 0, pitch: -0.25, roll: 0, shake: 0 };
  private readonly specFrom = new THREE.Vector3();
  private readonly specDir = new THREE.Vector3();
  private prompt: { text: string; off: () => void } | null = null;
  private readonly promptAt = new THREE.Vector3();
  private myState: LifeState = 'up';
  /** Guest: the life I fell on, since when the host's card has said I am up all the same, and when I last said so again. */
  private fellOn = -1;
  private disputed = 0;
  private nextLife = 0;
  private readonly off: (() => void)[] = [];
  /** Host: what each player left with, by stable id (`seatKey`). */
  private readonly seats = new Map<string, Seat>();
  /** Guest: the host has settled my seat (its `restore` came): my purse and kit may be kept from now on. */
  private settled: boolean;
  /** The host has settled this player's seat: a new player's empty one, or a returning player's purse, kit and life. */
  get seated(): boolean { return this.settled; }
  /** Guest: my seat just gave my kit back (a reload that rejoined). Read once, by a mission's catch-up, which must not replace it. */
  private kitBack = false;
  private lastNow = 0;
  private fulfilledAt = 0;
  private overtimeEarned = false;
  private overtimeStage: 'handover' | 'offer' | 'answered' | null = null;
  private overtimeUntil = 0;
  overtimeChoice: NetChoice | null = null;
  overtimeRound: NetRound | null = null;
  overtimeJoin: NetJoin | null = null;
  onOvertimeForm: (phase: 'handover' | 'offer' | 'closed', left: number) => void = () => {};
  onOvertimeCommand: () => void = () => {};
  onOvertimeTheatre: (b: TheatreBreak) => void = () => {};
  private readonly overtimeNotices = new Set<number>();
  private toldCheats = false;
  private toldRules = false;
  /** Guest: the rules the host said the run is on (`sync`). null until it has. */
  private told: CrucibleRules | null = null;
  /** Host: each arrived guest's seat key, kept while they are in, because the lobby forgets a player the moment they leave. */
  private readonly left = new Map<string, string>();
  /** Host: arrived players who are out of the world right now, and those of them the team respawned meanwhile (with target mark). */
  private readonly awayIds = new Set<string>();
  private readonly rose = new Map<string, { at?: Vec; yaw?: number }>();
  /** Host: players lost while up: until when each still counts as up for a wipe (`LOST_UP_MS`), and whether their line is back. */
  private readonly lostUp = new Map<string, { until: number; back: boolean }>();
  onOver: (cards: Card[], wave: number, ending: Ending) => void = () => {};
  /**
   * Host: a guest's world is up, or back after a drop: the moment to hand it what it missed (world.ts runs every module's
   * catch-up from here). Called once the team's own words (`restore`, `sync`) have gone out.
   */
  onArrived: (id: string) => void = () => {};
  /** Guest: the host's `sync` came: it has this player in the world. The moment to say again what is said once (world.ts). */
  onSynced: () => void = () => {};
  private readonly arrived = new Set<string>();
  /** Host: when each player's seat was last sent to them (`restore`), so an impatient ask is not answered twice. */
  private readonly toldSeat = new Map<string, number>();
  /** Host: the last wave event each player missed while their connection was down, replayed as the same page comes back. */
  private readonly missed = new Map<string, Extract<WorldEvent, { t: 'wave' }>>();

  constructor(private readonly ctx: Ctx, private readonly session: CoopSession, private readonly send: (event: WorldEvent, to?: string) => void) {
    this.settled = session.hosting;
    this.rest = new TeamBreak(ctx, session, send, () => this.voters(), () => this.overtimePending());
    this.marks = new Marks(ctx, session, send);
    // A guest plays the host's rules, never its own saved ones: the standard game from the first frame (before the run
    // starts and reads them), then whatever the host's `sync` says.
    if (!session.hosting) {
      adoptRules(DEFAULT_RULES);
      // A guest's own run starts at its click to deploy, which may come after the host's word: a new run puts every
      // system back to its start (the manager's numbers to the standard game's), so the host's rules are set again after it.
      this.off.push(ctx.events.on('run:start', () => { if (this.told) this.applyRules(this.told); }));
    }
    this.off.push(ctx.events.on('player:died', () => this.fell(session.lobby.you)));
    if (session.hosting) {
      this.off.push(ctx.events.on('wave:start', e => {
        this.titanWave = e.boss && isTitanWave(e.wave, (ctx.waves as { rules?: Parameters<typeof isTitanWave>[1] }).rules);
        const overtime: NetRound | undefined = this.overtimeJoin && e.wave >= FIRST_OT_ROUND
          ? { round: e.wave, overtime: true, waveStart: Math.round(ctx.time.elapsed * 1000) / 1000 } : undefined;
        if (overtime && this.overtimeJoin) {
          this.overtimeRound = overtime;
          this.overtimeJoin.round = overtime.round;
        }
        this.tellWave({ t: 'wave', kind: 'start', wave: e.wave, total: e.total, boss: e.boss, bonus: 0, titan: this.titanWave,
          ...this.wavePhase(), ...(overtime ? { overtime } : {}) });
        this.rest.ended();
        // The second pass: anyone who fell in the break itself.
        this.respawnFallen();
      }));
      this.off.push(ctx.events.on('wave:clear', e => {
        // Before the wave's own news goes out: a guest is on its feet when its shop pays and its pod is called.
        this.respawnFallen();
        // The team's break is set first, so the clock the event carries is the team's.
        this.rest.began(e.wave);
        this.tellWave({ t: 'wave', kind: 'clear', wave: e.wave, total: 0, boss: false, bonus: e.bonus, ...this.wavePhase() });
      }));
      this.off.push(ctx.events.on('overtime:entered', e => {
        if (this.session.match.mode !== 'outpost') return;
        this.overtimeJoin = { round: Math.max(FIRST_OT_ROUND - 1, ctx.waves.wave), command: 'Whitcombe', retired: e.retired };
        this.send({ t: 'otenter', join: { ...this.overtimeJoin } });
      }));
      this.off.push(ctx.events.on('overtime:commit', e => {
        if (!this.overtimeJoin) return;
        const index = this.overtimeCommitIndex(e.round, e.what);
        if (index >= 0) this.send({ t: 'otcommit', round: e.round, index });
      }));
      this.off.push(ctx.events.on('overtime:theatre', e => {
        if (!this.overtimeJoin || this.final) return;
        this.send({ t: 'ottheatre', round: e.round, authorised: [...e.authorised], line: e.line, stamp: e.stamp !== null });
      }));
      // A mission won is the end of the run for everyone, with the board.
      this.off.push(ctx.events.on('campaign:complete', () => this.finish('mission')));
      // Endless Humans: the Commander is dead. The HUD calls `finish` once his last words are read; this is the backstop.
      this.off.push(ctx.events.on('commander:fulfilled', () => {
        if (MISSION_ID) return;
        this.fulfilledAt = performance.now() + FULFILLED_WAIT_MS;
        this.overtimeEarned = this.session.match.mode === 'outpost' && ctx.waves.wave === FIRST_OT_ROUND - 1 && !!this.overtimeWaves.enterOvertime;
      }));
    }
  }

  private overtimePending(): boolean {
    return this.overtimeStage === 'handover' || this.overtimeStage === 'offer';
  }

  private get overtimeWaves(): Partial<OvertimeWaves> & { nextWaveIn: number } {
    return this.ctx.waves as Partial<OvertimeWaves> & { nextWaveIn: number };
  }

  private overtimeCommitIndex(round: number, what: Commitment): number {
    if (!isOvertimeRound(round)) return -1;
    const key = JSON.stringify(what);
    return overtimeRound(round).commit.findIndex(entry => JSON.stringify(entry) === key);
  }

  private takeOvertimeJoin(join: NetJoin): boolean {
    const first = this.overtimeJoin === null;
    this.overtimeJoin = join;
    if (this.overtimePending()) this.onOvertimeForm('closed', 0);
    this.overtimeStage = 'answered';
    if (first) this.ctx.events.emit('overtime:entered', { retired: join.retired });
    return first;
  }

  /** The original fulfillment callback comes after the Commander's last words and the Council's receipt. */
  private beginHandover(now: number): boolean {
    if (!this.overtimeEarned || this.overtimeStage === 'answered' || this.overtimeJoin) return false;
    if (this.overtimeStage === null) this.showOvertime('handover', OT_HANDOVER_MS, now);
    return true;
  }

  /** Host: the handover finished playing, or its backstop elapsed. */
  offerOvertime(now = performance.now()): void {
    if (!this.session.hosting || this.overtimeStage !== 'handover') return;
    this.showOvertime('offer', OT_FORM_MS, now);
    this.ctx.events.emit('overtime:offered', {});
  }

  private showOvertime(phase: 'handover' | 'offer', left: number, now: number): void {
    this.overtimeStage = phase;
    this.overtimeUntil = now + left;
    this.send({ t: 'otform', phase, left });
    this.onOvertimeForm(phase, left);
  }

  /** Host's answer, once. A call arriving at the deadline counts as a timeout. */
  answerOvertime(answer: FormAnswer, now = performance.now()): void {
    if (!this.session.hosting || this.overtimeStage !== 'offer' || this.final) return;
    if (answer !== 'accept' && answer !== 'clockOut') return;
    const expired = now >= this.overtimeUntil;
    const choice: NetChoice = { answer: expired ? 'clockOut' : answer, by: this.session.lobby.you };
    this.send({ t: 'otchoice', choice, ...(expired ? { expired: true } : {}) });
    this.takeOvertimeChoice(choice, expired);
    if (choice.answer === 'accept') {
      this.overtimeWaves.enterOvertime?.();
      this.overtimeWaves.nextWaveIn = ACCEPT_BREAK_SECONDS;
    } else this.finish('fulfilled');
  }

  private takeOvertimeChoice(choice: NetChoice, expired: boolean): void {
    if (this.overtimeStage === 'answered') return;
    this.overtimeStage = 'answered';
    this.overtimeChoice = choice;
    this.overtimeUntil = 0;
    this.onOvertimeForm('closed', 0);
    const host = this.session.lobby.players.find(p => p.id === choice.by);
    const who = host?.name ?? 'The host';
    this.ctx.hud.feed(expired ? OT_TIMEOUT : choice.answer === 'accept' ? `${who} accepted overtime` : `${who} clocked out`, GOOD);
    this.ctx.events.emit('overtime:choice', { answer: choice.answer, by: choice.by });
  }

  private get me(): number { return this.session.lobby.me?.slot ?? 0; }
  private get mission(): boolean { return MISSION_ID !== null; }
  /** "back at wave clear", or in a mission, where there are no waves, the checkpoint. */
  private get backWhen(): string { return this.mission ? 'back at the checkpoint' : 'back at wave clear'; }

  /** Host: the waves' phase and clock as a wave event goes out. A guest's only other source is the next snapshot, which is later. */
  private wavePhase(): { phase: string; next: number } {
    const waves = this.ctx.waves;
    return { phase: waves.phase, next: Number.isFinite(waves.nextWaveIn) ? Math.max(0, Math.round(waves.nextWaveIn * 10) / 10) : 0 };
  }

  /**
   * Host: a wave's own event, to everyone in the world. A player whose connection is down just now cannot hear it: the
   * latest one is kept for them, and the same page gets it as it comes back (`arrive`), so its shop, pay and banner follow.
   */
  private tellWave(event: Extract<WorldEvent, { t: 'wave' }>): void {
    this.send(event);
    for (const player of this.session.lobby.players) if (player.away && this.arrived.has(player.id)) this.missed.set(player.id, event);
  }

  /**
   * Guest: the phase a wave event carries is set before the event is replayed, so what hears it (the supply pod, the shop) is
   * already in the break. Without it the pod was called in `spawning` and retired on the next frame (audit A5).
   */
  private followPhase(kind: 'start' | 'clear', phase: unknown, next: unknown, wave: number): void {
    // A clear is the break whatever the host's director said at that instant (Outpost Defense's still announces first).
    const known: WavePhase = kind === 'clear' ? 'intermission' : phase === 'boss' || phase === 'clearing' ? phase : 'spawning';
    const waves = this.ctx.waves as { wave: number; phase: WavePhase; nextWaveIn: number };
    waves.wave = wave;
    waves.phase = known;
    if (typeof next === 'number' && Number.isFinite(next) && next >= 0 && next < 100000) waves.nextWaveIn = next;
  }

  life(id: string): TeamLife {
    let life = this.lives.get(id);
    if (!life) this.lives.set(id, life = new TeamLife());
    return life;
  }

  private idOf(slot: number): string | undefined {
    return this.session.lobby.players.find(p => p.slot === slot)?.id;
  }

  private nameOf(slot: number): string {
    return this.session.lobby.players.find(p => p.slot === slot)?.name ?? 'A player';
  }

  /** Host: the players in the match whose world is up: the ones a wipe and a vote count. Not the away, the loading or the lost. */
  private present(): { id: string; slot: number; name: string }[] {
    const lobby = this.session.lobby;
    return lobby.players.filter(p => !p.away && (p as { lost?: boolean }).lost !== true && (p.id === lobby.you || this.arrived.has(p.id)));
  }

  /** Host: the slots whose vote ends the break: everyone in the match who is on their feet. The dead never hold the team up. */
  private voters(): number[] {
    return this.present().filter(p => this.life(p.id).state === 'up').map(p => p.slot);
  }

  /**
   * Host: the id a player's seat is kept under: the lobby's seat (one per browser, the same through reloads and reconnects),
   * else their browser's id, else their callsign.
   */
  private seatKey(id: string): string {
    const lobby = this.session.lobby as CoopSession['lobby'] & { browserOf?(id: string): string };
    const player = lobby.players.find(p => p.id === id);
    const seat = (player as { seat?: string } | undefined)?.seat;
    if (seat) return `s:${seat}`;
    const browser = lobby.browserOf?.(id);
    if (browser) return `b:${browser}`;
    return player?.name ? `n:${player.name}` : '';
  }

  private seatOf(key: string): Seat {
    let seat = this.seats.get(key);
    if (!seat) this.seats.set(key, seat = { purse: null, kit: null, dead: false, cheats: false });
    return seat;
  }

  /**
   * Host: credits owed to the player who had lobby id `id` when they earned them (a prisoner's bounty, paid when the drone
   * secures him, perhaps a minute later). Returns the id to send them to now: their own, or their seat's new one if they
   * reloaded meanwhile. Null: they are out of the match, and the credits wait in their seat's purse for the rejoin.
   * Undefined: nobody to pay (never seated), so the caller keeps the money where it is.
   */
  payee(id: string, amount: number): string | null | undefined {
    if (!this.session.hosting) return undefined;
    const lobby = this.session.lobby;
    const key = this.left.get(id) ?? (lobby.players.some(p => p.id === id) ? this.seatKey(id) : '');
    if (!key) return undefined;
    const now = lobby.players.find(p => !p.away && this.arrived.has(p.id) && this.seatKey(p.id) === key);
    if (now) return now.id;
    const seat = this.seatOf(key);
    if (!seat.purse) return undefined;
    seat.purse = { ...seat.purse, credits: Math.min(1e9, seat.purse.credits + Math.max(0, Math.round(amount))) };
    return null;
  }

  /** Host: this player's connection dropped (the session's hook, world.ts). On their feet, they hold a wipe off for a while. */
  lost(id: string): void {
    if (!this.session.hosting || this.final) return;
    if (this.arrived.has(id) && this.life(id).state === 'up') this.lostUp.set(id, { until: performance.now() + LOST_UP_MS, back: false });
  }

  /** Host: is a player who was up when their line dropped still inside the grace? Those who are back, gone or late are forgotten. */
  private graced(now: number): boolean {
    let held = false;
    for (const [id, grace] of this.lostUp) {
      const player = this.session.lobby.players.find(p => p.id === id);
      // Back in the world, gone, or out by choice (on the lobby page: away with no state): nothing to wait for.
      if (!player || !player.away || !player.state || this.lives.get(id)?.state !== 'up') { this.lostUp.delete(id); continue; }
      // Their line answers again: not in yet, but coming.
      if (player.state !== 'lost' && !grace.back) { grace.back = true; grace.until = Math.max(grace.until, now + LOST_BACK_MS); }
      if (now >= grace.until) this.lostUp.delete(id);
      else held = true;
    }
    return held;
  }

  /** Someone hit 0 health. Locally first (the crawl starts at once), then the host makes it so. */
  fell(id: string): void {
    if (this.final) return;
    if (id === this.session.lobby.you) {
      const p = this.ctx.player as unknown as { downed: boolean };
      p.downed = true;
      this.myState = 'down';
      this.downs++;
      this.ctx.hud.feed('YOU ARE DOWN · crawl to cover, a teammate can revive you with E', DOWN_COLOR);
    }
    if (!this.session.hosting) {
      if (id !== this.session.lobby.you) return;
      const life = this.life(id);
      this.fellOn = life.life;
      this.send({ t: 'life', slot: this.me, alive: false, life: life.life });
      // Until the host's word comes back, damage for this life is already moot.
      life.state = 'down';
      return;
    }
    if (!this.life(id).fall(performance.now())) return;
    const name = this.session.lobby.players.find(p => p.id === id)?.name ?? 'A player';
    if (id !== this.session.lobby.you) this.ctx.hud.feed(`${name} IS DOWN`, DOWN_COLOR);
    this.broadcastCards();
  }

  /** Host: a checkpoint (or the team's redeploy): everyone down or dead gets up beside the host, or beside `at` (the mission's leading player). */
  respawnAll(at: { x: number; y: number; z: number } = this.ctx.player.position, yaw = this.ctx.player.yaw): void {
    if (!this.session.hosting) return;
    for (const [id, life] of this.lives) if (life.respawn()) this.up(id, 'respawn', undefined, [at.x, at.y, at.z], yaw);
    this.forgiveSeats();
  }

  /** Host: the team has respawned. Someone who left dead and is not back yet has sat that out: they return alive. */
  private forgiveSeats(): void {
    for (const seat of this.seats.values()) seat.dead = false;
  }

  /** Host: the wave is cleared (or the next begins): the dead and the downed come back at the spawn, so everyone shops. */
  private respawnFallen(): void {
    for (const [id, life] of this.lives) if (life.respawn()) this.up(id, 'respawn');
    this.forgiveSeats();
  }

  /** Host: a revive or a respawn. The player's own browser puts them back on their feet: at the map's spawn, or beside `at`. */
  private up(id: string, how: 'revive' | 'respawn', by?: string, at?: [number, number, number], yaw = 0): void {
    const target = this.session.lobby.players.find(p => p.id === id);
    const slot = target?.slot;
    if (slot === undefined) return;
    // Out of the world just now (a dropped connection): the news waits for them (`update`).
    if (target!.away) this.rose.set(id, at ? { at, yaw } : {});
    const life = this.life(id);
    const byMedic = how === 'revive' && !!by && (
      (by === this.session.lobby.you && (this.ctx.progression as { loadout?: { fitted?: ReadonlySet<string> } }).loadout?.fitted?.has('fieldMedic') === true)
      || (this.seats.get(this.seatKey(by))?.kit?.implantsFitted?.includes('fieldMedic') === true)
    );
    const event: Extract<WorldEvent, { t: 'up' }> = {
      t: 'up', slot, life: life.life, how, by: by ? this.session.lobby.players.find(p => p.id === by)?.slot ?? -1 : -1,
      ...(at ? { at, yaw } : {}), ...(byMedic ? { medic: true } : {}),
    };
    this.send(event);
    this.applyUp(event);
  }

  private applyUp(event: Extract<WorldEvent, { t: 'up' }>): void {
    const lobby = this.session.lobby;
    const player = lobby.players.find(p => p.slot === event.slot);
    if (!player) return;
    if (!this.session.hosting) {
      const life = this.life(player.id);
      life.state = 'up';
      life.life = event.life;
    }
    const by = lobby.players.find(p => p.slot === event.by);
    const byMedic = event.how === 'revive' && !!by && (
      (by.id === lobby.you && (this.ctx.progression as { loadout?: { fitted?: ReadonlySet<string> } }).loadout?.fitted?.has('fieldMedic') === true)
      || (this.seats.get(this.seatKey(by.id))?.kit?.implantsFitted?.includes('fieldMedic') === true)
      || event.medic === true
    );
    if (player.id === lobby.you) {
      const p = this.ctx.player as unknown as { alive: boolean; downed: boolean; health: number; maxHealth: number; addArmor?(n: number): void };
      p.alive = true;
      p.downed = false;
      this.myState = 'up';
      this.stopWatching();
      if (event.how === 'revive') {
        p.health = REVIVE_HEALTH;
        if (byMedic) p.addArmor?.(75);
        this.ctx.hud.feed(by ? `${by.name} GOT YOU UP${byMedic ? ' · +75 ARMOUR' : ''}` : 'BACK ON YOUR FEET', GOOD);
      } else {
        p.health = p.maxHealth;
        const spawns = this.ctx.world.playerSpawns;
        const spawn = spawns[(lobby.me?.slot ?? 0) % Math.max(1, spawns.length)];
        const at = Array.isArray(event.at) && event.at.length === 3 && event.at.every(Number.isFinite) ? event.at : null;
        if (at) this.ctx.player.teleport(new THREE.Vector3(...spread(at, Number.isFinite(event.yaw) ? event.yaw! : 0, lobby.me?.slot ?? 0)), event.yaw);
        else if (spawn) this.ctx.player.teleport(spawn.position, spawn.yaw);
        this.ctx.hud.feed('BACK IN THE FIGHT', GOOD);
      }
    } else if (event.how === 'revive') {
      this.ctx.hud.feed(`${by?.name ?? 'Someone'} revived ${player.name}`, GOOD);
    }
    if (by?.id === lobby.you && event.how === 'revive') this.revives++;
  }

  /** Registers the team's events with the world's router (world/router.ts): each goes to `receive` on the side that hears it. */
  plug(router: Router): void {
    for (const type of HOST_EVENTS) router.host(type, (event, from) => { this.receive(event, from); });
    for (const type of GUEST_EVENTS) router.guest(type, (event, from) => { this.receive(event, from); });
    router.both('mark', (event, from) => { this.receive(event, from); });
  }

  /** Everything addressed to the team. True when the event was one of its own. */
  receive(value: WorldEvent, from: string): boolean {
    const lobby = this.session.lobby;
    if (value.t === 'mark') {
      if (!validVec(value.at)) return true;
      const slot = this.session.hosting ? lobby.players.find(p => p.id === from)?.slot : value.slot;
      if (!Number.isInteger(slot)) return true;
      // The host stamps who it was and passes it on to the others.
      if (this.session.hosting) {
        if (!this.marks.allow(from, performance.now())) return true;
        for (const p of lobby.players) if (!p.host && !p.away && p.id !== from) this.send({ t: 'mark', at: value.at, slot }, p.id);
      }
      this.marks.show(slot!, value.at);
      return true;
    }
    if (this.session.hosting) {
      switch (value.t) {
        case 'life':
          if (value.alive === false && value.life === this.life(from).life) this.fell(from);
          return true;
        case 'card': {
          const player = lobby.players.find(p => p.id === from);
          const card = cleanCard({ ...(value.card as object), slot: player?.slot });
          if (!card || !player) return true;
          // The session's own word (`loaded`) usually came first (world.ts); a lobby with no load barrier has only this.
          if (!this.arrived.has(from)) this.arrive(from);
          const life = this.life(from);
          Object.assign(card, { state: life.state, life: life.life, bleed: this.bleedLeft(life), ping: lobby.pingOf(from) ?? 0 });
          this.cards.set(card.slot, card);
          const seat = this.seatOf(this.seatKey(from));
          // Only a settled guest's numbers are kept: a card that left before the purse came back would wipe the purse.
          if (card.ok) seat.purse = card;
          if (card.cheats && !seat.cheats) lobby.notice(`${player.name} has cheats on · unranked`);
          seat.cheats = card.cheats;
          return true;
        }
        case 'kit': {
          const kit = cleanKit(value.kit);
          if (kit && this.arrived.has(from)) this.seatOf(this.seatKey(from)).kit = kit;
          return true;
        }
        case 'ready':
          this.rest.vote(from);
          return true;
        case 'revive': {
          const target = this.idOf(value.slot);
          if (!target || !this.near(from, target) || this.life(from).state !== 'up' || !this.life(target).revive()) return true;
          this.up(target, 'revive', from);
          return true;
        }
        default: return false;
      }
    }
    switch (value.t) {
      case 'team':
        if (!Array.isArray(value.list)) return true;
        if (typeof value.more === 'number' && Number.isInteger(value.more) && Math.abs(value.more) <= 100000) (this.ctx.enemies as { hostMore?: number | null }).hostMore = value.more;
        for (const raw of value.list.slice(0, 4)) {
          const card = cleanCard(raw);
          if (!card) continue;
          this.cards.set(card.slot, card);
          const id = this.idOf(card.slot);
          if (!id) continue;
          const life = this.life(id);
          life.state = card.state;
          life.life = card.life;
          // The host says this player bled out or got up while a message was lost: follow it.
          if (id === lobby.you && card.state !== this.myState) this.follow(card.state);
        }
        return true;
      case 'up': if (Number.isInteger(value.slot) && Number.isInteger(value.life)) this.applyUp(value); return true;
      case 'wave':
        if (!Number.isInteger(value.wave) || value.wave < 0 || value.wave > 100000) return true;
        this.followPhase(value.kind, value.phase, value.next, value.wave);
        if (value.kind === 'start') {
          const round = this.session.match.mode === 'outpost' ? cleanRound(value.overtime) : null;
          if (round && round.round === value.wave && (!this.overtimeRound || this.overtimeRound.round < round.round)) {
            this.overtimeRound = round;
            if (this.overtimeJoin) this.overtimeJoin.round = round.round;
            const r = overtimeRound(round.round);
            this.ctx.events.emit('overtime:round', { round: round.round, miniBoss: r.miniBoss?.kind ?? null, boss: r.boss?.kind ?? null });
          }
          this.titanWave = value.titan === true;
          this.rest.ended();
          this.ctx.events.emit('wave:start', { wave: value.wave, total: int(value.total, 1000), boss: value.boss === true });
        } else if (value.kind === 'clear') {
          this.rest.began(value.wave);
          this.ctx.events.emit('wave:clear', { wave: value.wave, bonus: int(value.bonus, 1e7) });
        }
        return true;
      case 'over': {
        const cards = Array.isArray(value.cards) ? value.cards.map(cleanCard).filter((c): c is Card => !!c) : [];
        this.over(cards, int(value.wave, 1e5), ENDINGS.includes(value.how as Ending) ? value.how! : value.won === true ? 'mission' : 'wipe');
        return true;
      }
      case 'otform':
        if (this.session.match.mode === 'outpost' && !this.overtimeJoin && !this.final && this.overtimeStage !== 'answered'
          && (value.phase === 'offer' || (value.phase === 'handover' && this.overtimeStage === null)) && finite(value.left, OT_FORM_MS)) {
          const first = this.overtimeStage !== value.phase;
          this.overtimeStage = value.phase;
          if (first) {
            this.onOvertimeForm(value.phase, value.left);
            if (value.phase === 'offer') this.ctx.events.emit('overtime:offered', {});
          }
        }
        return true;
      case 'otchoice': {
        const choice = this.session.match.mode === 'outpost' ? cleanChoice(value.choice) : null;
        if (choice && lobby.players.some(player => player.host && player.id === choice.by) && !this.final) this.takeOvertimeChoice(choice, value.expired === true);
        return true;
      }
      case 'otenter': {
        const join = this.session.match.mode === 'outpost' ? cleanJoin(value.join) : null;
        if (join && !this.final && !this.overtimeJoin) this.takeOvertimeJoin(join);
        return true;
      }
      case 'otcommit': {
        if (!this.overtimeJoin || !isOvertimeRound(value.round) || !Number.isInteger(value.index) || value.index < 0) return true;
        const what = overtimeRound(value.round).commit[value.index];
        const key = value.round * 32 + value.index;
        if (!what || this.overtimeNotices.has(key)) return true;
        if (this.overtimeNotices.size >= 64) this.overtimeNotices.clear();
        this.overtimeNotices.add(key);
        this.ctx.events.emit('overtime:commit', { round: value.round, what });
        return true;
      }
      case 'ottheatre': {
        const b = this.session.match.mode === 'outpost' && this.overtimeJoin && !this.final ? cleanTheatre(value) : null;
        if (b) this.onOvertimeTheatre(b);
        return true;
      }
      case 'restore': this.restored(value); return true;
      case 'vote': this.rest.voted(value); return true;
      case 'sync': this.synced(value); return true;
      default: return false;
    }
  }

  /** Guest: true once after the seat gave the kit back (`restore` with a kit); asking clears it. */
  takeKitBack(): boolean {
    const back = this.kitBack;
    this.kitBack = false;
    return back;
  }

  /**
   * Host: a guest's world is up. Called by the session's arrival hook (world.ts) for every way in, and by a new connection's
   * first card where there is no hook (a lobby with no load barrier); once per arrival is enough, twice is harmless.
   *
   * A new connection (a new page) has its seat settled first, always, once: a returning player's purse, kit and life.
   * `same`: the same page back after a drop. It still holds its own kit and purse, so no `restore`; it gets the wave event it
   * missed, with the clock as it stands now. Everyone then gets `sync`, the board if the run is over, and the world's catch-ups.
   */
  arrive(id: string, same = false, again = false): void {
    if (!this.session.hosting) return;
    if (!this.session.lobby.players.some(p => p.id === id && !p.host && !p.away)) return;
    const fresh = !this.arrived.has(id);
    this.arrived.add(id);
    if (fresh || again) {
      this.toldSeat.set(id, performance.now());
      const key = this.seatKey(id);
      if (key) {
        this.left.set(id, key);
        // If this player's previous connection just left (e.g. a fast page reload before `update()` ran its cleanup),
        // carry its dead/down state onto the seat right now so a fast reload is never a free revive.
        for (const [oldId, oldLife] of this.lives) {
          if (oldId === id || this.left.get(oldId) !== key) continue;
          if (this.session.lobby.players.some(p => p.id === oldId)) continue;
          if (oldLife.state !== 'up') this.seatOf(key).dead = true;
          this.lives.delete(oldId);
          this.arrived.delete(oldId);
          this.toldSeat.delete(oldId);
          this.missed.delete(oldId);
          this.lostUp.delete(oldId);
          this.awayIds.delete(oldId);
          this.rose.delete(oldId);
        }
      }
      const seat = this.seats.get(key);
      const purse = seat?.purse;
      const dead = seat?.dead === true || (!fresh && this.lives.get(id)?.state === 'dead');
      // Not a free revive: they wait, dead, for the team's next respawn.
      if (dead) this.life(id).state = 'dead';
      const returning = !!seat && (!!purse || !!seat.kit || dead);
      this.send({ t: 'restore', credits: purse?.credits ?? 0, score: purse?.score ?? 0, kills: purse?.kills ?? 0,
        ...(returning && seat.kit ? { kit: seat.kit } : {}), ...(dead ? { dead: true } : {}),
        ...(returning && purse && !dead ? { hp: purse.hp, armor: purse.armor } : {}) }, id);
      if (seat) seat.dead = false;
    }
    // Asked for again by a page that has already arrived (`asked`): the seat is all it lacked.
    if (!fresh && !same) return;
    const missed = this.missed.get(id);
    this.missed.delete(id);
    const back = same && !fresh;
    if (back && missed && !this.final) this.send({ ...missed, ...this.wavePhase() }, id);
    const rules = this.hostRules();
    if (!this.final && (this.overtimeStage === 'handover' || this.overtimeStage === 'offer')) {
      this.send({ t: 'otform', phase: this.overtimeStage, left: Math.max(0, Math.ceil(this.overtimeUntil - performance.now())) }, id);
    }
    this.send({ t: 'sync', wave: this.ctx.waves.wave, phase: this.ctx.waves.phase, left: Math.max(0, Math.ceil(this.ctx.waves.nextWaveIn)),
      rest: this.rest.on, custom: this.customRules || rules !== null, ...(rules ? { rules } : {}), ...this.rest.tally(), ...(back ? { back: true } : {}),
      ...(this.overtimeJoin ? { overtime: { ...this.overtimeJoin, round: this.ctx.waves.wave } } : {}) }, id);
    // The run ended while they loaded (or while their line was down): they get the board, not a finished world.
    if (this.final) this.send({ t: 'over', wave: this.overWave, cards: this.final, won: this.ending !== 'wipe', how: this.ending ?? 'wipe' }, id);
    this.onArrived(id);
  }

  /**
   * Host: a guest's `worldsync`: its world is up and its seat is not settled. Unknown here, it arrives now (the session's
   * word for it was missed). Known, and still not settled a while after its seat was sent, the seat is sent again.
   */
  asked(id: string): void {
    if (!this.arrived.has(id)) return this.arrive(id);
    const slot = this.session.lobby.players.find(p => p.id === id)?.slot;
    if (slot === undefined || this.cards.get(slot)?.ok === true) return;
    if (performance.now() - (this.toldSeat.get(id) ?? 0) >= ASK_MS * 0.8) this.arrive(id, false, true);
  }

  /** Guest: the host has settled my seat. A returning player gets the purse, the kit and their life back. */
  private restored(value: Extract<WorldEvent, { t: 'restore' }>): void {
    const { ctx } = this;
    // This page has been settled before (its connection dropped and came back): what it holds is newer than the host's copy.
    if (this.settled) return;
    const credits = int(value.credits, 1e9), score = int(value.score, 1e9), kills = int(value.kills, 1e6);
    const kit = value.kit ? cleanKit(value.kit) : null;
    const back = credits > 0 || score > 0 || !!kit || value.dead === true;
    if (back) {
      ctx.progression.resume(score, kills, kit?.headshots ?? ctx.progression.headshots);
      const wallet = ctx.contracts.wallet as { credits?: number } | null | undefined;
      if (wallet && typeof wallet.credits === 'number') wallet.credits = credits;
      if (kit) {
        try { applyKit(ctx, kit); }
        catch (error) { console.warn('[coop] The kit could not be put back whole', error); }
        // Outpost Defense arms each player from its own loadout screen as a run starts: not one who came back with a kit.
        (ctx.contracts as unknown as { defense?: { resumed?(): void } } | undefined)?.defense?.resumed?.();
        this.kitBack = true;
      }
      const p = ctx.player as unknown as { alive: boolean; downed: boolean; health: number; maxHealth: number; armor: number };
      if (value.dead === true) {
        p.alive = false; p.downed = false; p.health = 0;
        this.myState = 'dead';
        this.life(this.session.lobby.you).state = 'dead';
        ctx.hud.feed(`YOU LEFT DOWN · ${this.backWhen}`, DOWN_COLOR);
      } else {
        if (Number.isFinite(value.hp) && value.hp! > 0) p.health = Math.min(p.maxHealth, Math.max(1, int(value.hp, 1000)));
        if (Number.isFinite(value.armor)) p.armor = int(value.armor, 1000);
      }
      // The feed's lines are about forty characters wide: every line here fits.
      ctx.hud.feed(kit ? 'REJOINED · your kit and credits are back' : 'REJOINED · credits and score are back', GOOD);
    }
    this.settled = true;
    // The kit as it stands now is what the host has: nothing to send until it changes.
    this.sentKit = JSON.stringify(readKit(ctx));
  }

  /** Host: the run's Crucible rules where they are not the standard game's, for a guest to play by. null: the standard game. */
  private hostRules(): Record<string, unknown> | null {
    return this.session.match.mode === 'crucible' ? diffRules(crucibleRules()) : null;
  }

  /**
   * Guest: the host's rules are this run's rules here too. A copy of an enemy is then built as the host built it (health,
   * damage, helmets), and everything this page reads off the rules (the unranked tag, the wave it expects a Titan on) is the
   * host's. Every field is put on its grid and inside its range (`sanitizeRules`), whatever arrived.
   */
  private takeRules(custom: boolean, raw: unknown): void {
    this.told = custom ? sanitizeRules(raw) : DEFAULT_RULES;
    this.applyRules(this.told);
  }

  private applyRules(rules: CrucibleRules): void {
    adoptRules(rules);
    // Only the Crucible's own game sets the manager's numbers from the rules (`Waves.start`): in every other mode the host's
    // manager is on its own (no helmets by wave, for one), and so must a guest's be.
    if (this.session.match.mode !== 'crucible') return;
    (this.ctx.enemies as { tune?(rules: CrucibleRules): void }).tune?.(rules);
    (this.ctx.waves as { adopt?(rules: CrucibleRules): void }).adopt?.(rules);
  }

  /** Guest: arrived mid-run. The banner the others got, and in a break the clock and the vote as they stand. */
  private synced(value: Extract<WorldEvent, { t: 'sync' }>): void {
    const { ctx } = this;
    // The kit goes again at once, whatever was sent before: a kit the host dropped is otherwise never sent again.
    this.sentKit = '';
    this.nextKit = 0;
    this.onSynced();
    const wave = int(value.wave, 1e5);
    // The same page back after a drop: it has had the lines and the banners; only the clock and the vote are put right.
    const back = value.back === true;
    const custom = value.custom === true;
    if (custom && !(back && this.customRules)) ctx.hud.feed(CUSTOM_LINE, '#ffb33d');
    this.customRules = custom;
    this.takeRules(custom, value.rules);
    if (this.mission || wave < 1) return;
    const overtime = this.session.match.mode === 'outpost' ? cleanJoin(value.overtime) : null;
    if (overtime && overtime.round === wave) {
      const first = this.takeOvertimeJoin(overtime);
      const waves = this.ctx.waves as { wave: number; phase: WavePhase; nextWaveIn: number };
      waves.wave = wave;
      waves.phase = value.phase;
      waves.nextWaveIn = int(value.left, 255);
      if (first) {
        ctx.hud.feed(OT_WHITCOMBE, GOOD);
        this.onOvertimeCommand();
      }
      if (wave >= FIRST_OT_ROUND && !back) {
        const current = overtimeRound(wave);
        ctx.events.emit('wave:start', { wave, total: current.men, boss: current.boss !== null });
      }
    }
    if (value.rest === true) {
      // A break this page already knows of keeps its own state (the vote's feed lines are not said again).
      if (!back || !this.rest.on) this.rest.began(wave);
      this.rest.voted({ t: 'vote', ready: Array.isArray(value.ready) ? value.ready : [], need: int(value.need, 4), by: -1 });
      // The break's pod is shared: the world's own catch-up brings it (world/pods.ts).
      if (!back) ctx.hud.banner(`WAVE ${wave} CLEAR`, `wave ${wave + 1} in ${int(value.left, 255)} s · find the supply pod`);
    } else if (back) {
      if (this.rest.on) this.rest.ended();
    } else if (!overtime) ctx.hud.banner(`WAVE ${wave}`, 'in progress · you joined late');
  }

  /**
   * Guest: I am down and the host's cards go on saying I am up. `life` is said once and the host drops it from a player it
   * has marked away (a dropped line), so a guest could crawl for ever while the host thought them on their feet.
   *  - The host is still on the life I fell on: it never heard. Said again, once a second, until its card agrees.
   *  - The host has moved on to a later life: it got me up (a revive, a respawn) and that word is what was lost. After
   *    `DISPUTE_MS` more I stand up where I am.
   */
  private insist(now: number): void {
    const mine = this.cards.get(this.me);
    if (this.final || this.myState === 'up' || !mine || mine.state !== 'up') { this.disputed = 0; return; }
    if (!this.disputed) { this.disputed = now; return; }
    if (now - this.disputed < DISPUTE_MS) return;
    if (mine.life === this.fellOn) {
      if (this.myState !== 'down' || now < this.nextLife) return;
      this.nextLife = now + DISPUTE_MS;
      this.send({ t: 'life', slot: this.me, alive: false, life: mine.life });
    } else if (now - this.disputed >= DISPUTE_MS * 2) {
      this.disputed = 0;
      this.applyUp({ t: 'up', slot: this.me, life: mine.life, how: 'revive', by: -1 });
    }
  }

  /** A guest whose own state the host has moved on (a lost `up`, a bleed-out). */
  private follow(state: LifeState): void {
    // Only an `up` event brings a player back (and says how); a card that lags my own fall must not undo it.
    if (state === 'up') return;
    const p = this.ctx.player as unknown as { alive: boolean; downed: boolean; health: number };
    this.myState = state;
    if (state === 'dead') p.downed = false;
    if (state === 'down' && p.alive) { p.alive = false; p.downed = true; p.health = 0; }
  }

  /** Host: has the reviver's body really been beside the downed one? Positions from the pose lane or the host's own player. */
  private near(a: string, b: string): boolean {
    const at = (id: string) => id === this.session.lobby.you ? this.ctx.player.position : this.session.remotes.get(id)?.char.root.position;
    const pa = at(a), pb = at(b);
    return !!pa && !!pb && pa.distanceTo(pb) <= HOST_REACH;
  }

  private bleedLeft(life: TeamLife): number {
    return life.state === 'down' ? Math.max(0, Math.ceil((life.bleedUntil - performance.now()) / 1000)) : 0;
  }

  /** My own card: what the teammates strip and the Tab board show about me. */
  private card(): Card {
    const p = this.ctx.player;
    const wallet = this.ctx.contracts?.wallet as { credits?: number } | null | undefined;
    const life = this.life(this.session.lobby.you);
    return { slot: this.me, state: this.session.hosting ? life.state : this.myState, bleed: this.bleedLeft(life), life: life.life,
      hp: Math.max(0, Math.round(p.health)), max: Math.round(p.maxHealth), armor: Math.round(p.armor), kills: this.ctx.progression.kills,
      score: Math.round(this.ctx.progression.score), credits: Math.round(wallet?.credits ?? 0), downs: this.downs, revives: this.revives, ping: 0,
      cheats: cheatsOn(), menu: this.session.localPaused === true && !this.final, ok: this.settled };
  }

  private broadcastCards(): void {
    if (!this.session.hosting) return;
    const lobby = this.session.lobby;
    const mine = this.card();
    if (mine.cheats && !this.toldCheats) lobby.notice(`${lobby.me?.name ?? 'The host'} has cheats on · unranked`);
    this.toldCheats = mine.cheats;
    this.cards.set(this.me, mine);
    for (const player of lobby.players) {
      // A player whose own card has not come in yet still has a line, with what the host knows.
      if (!this.cards.has(player.slot)) this.cards.set(player.slot, cleanCard({ slot: player.slot })!);
      const card = this.cards.get(player.slot);
      const life = this.life(player.id);
      if (card) Object.assign(card, { state: life.state, life: life.life, bleed: this.bleedLeft(life), ping: player.host ? 0 : lobby.pingOf(player.id) ?? 0 });
    }
    for (const slot of [...this.cards.keys()]) if (!lobby.players.some(p => p.slot === slot)) this.cards.delete(slot);
    const foes = this.ctx.enemies as { remaining?: number; alive: readonly unknown[] };
    this.send({ t: 'team', list: [...this.cards.values()], ...(typeof foes.remaining === 'number' ? { more: foes.remaining - foes.alive.length } : {}) });
  }

  update(now: number, dt: number): void {
    const lobby = this.session.lobby;
    this.marks.update(now);
    if (this.final) return;
    if (now >= this.nextCard) {
      this.nextCard = now + CARD_MS;
      if (this.session.hosting) this.broadcastCards();
      else this.send({ t: 'card', card: this.card() });
    }
    // My world is up and the host has not settled my seat: its arrival word for me was lost, or it was not listening yet.
    // Said once as the world began (world.ts); again while the host's answer has not come.
    if (!this.session.hosting && !this.settled && now >= (this.nextAsk ||= now + ASK_MS)) {
      this.nextAsk = now + ASK_MS;
      this.send({ t: 'worldsync' });
    }
    if (!this.session.hosting && this.settled && now >= this.nextKit) {
      this.nextKit = now + KIT_MS;
      const kit = readKit(this.ctx);
      const text = JSON.stringify(kit);
      if (text !== this.sentKit) { this.sentKit = text; this.send({ t: 'kit', kit }); }
    }
    this.rest.update();
    this.marks.key();
    if (!this.session.hosting) this.insist(now);
    if (this.session.hosting) {
      if (!this.toldRules) {
        // The rules are read as the run starts (Hud.startRun), after this was built: said once, to everyone.
        this.toldRules = true;
        this.customRules = this.session.match.mode === 'crucible' && crucibleRules() !== DEFAULT_RULES;
        // Guests are told as they arrive (`sync`).
        if (this.customRules) this.ctx.hud.feed(CUSTOM_LINE, '#ffb33d');
      }
      // A stalled host (a long hitch, a sleeping laptop) must not eat a downed player's seconds.
      const frame = this.lastNow ? now - this.lastNow : 0;
      const stall = frame - STALL_MS;
      this.lastNow = now;
      if (stall > 0) for (const life of this.lives.values()) if (life.state === 'down') life.bleedUntil += stall;
      // A player whose connection dropped (or who is out of the world) is not bleeding: their seconds wait for them. When
      // the same page is back, a respawn the team had meanwhile reaches them now.
      for (const player of lobby.players) {
        if (!this.arrived.has(player.id)) continue;
        if (player.away) {
          this.awayIds.add(player.id);
          const life = this.lives.get(player.id);
          if (life?.state === 'down') life.bleedUntil += Math.min(frame, STALL_MS);
        } else if (this.awayIds.delete(player.id) && this.rose.has(player.id)) {
          const mark = this.rose.get(player.id)!;
          this.rose.delete(player.id);
          const life = this.life(player.id);
          if (life.state === 'up') this.send({ t: 'up', slot: player.slot, life: life.life, how: 'respawn', by: -1, ...(mark.at ? { at: mark.at, yaw: mark.yaw } : {}) }, player.id);
        }
      }
      const lives: TeamLife[] = [];
      for (const player of this.present()) {
        const life = this.life(player.id);
        lives.push(life);
        if (life.bleed(now)) {
          if (player.id === lobby.you) this.follow('dead');
          this.ctx.hud.feed(`${player.name} BLED OUT · ${this.backWhen}`, DOWN_COLOR);
          this.broadcastCards();
        }
      }
      // A player who has gone: their seat remembers whether they left alive, and their life is forgotten.
      for (const [id, life] of this.lives) {
        if (lobby.players.some(p => p.id === id)) continue;
        this.lives.delete(id);
        this.arrived.delete(id);
        this.toldSeat.delete(id);
        this.missed.delete(id);
        this.lostUp.delete(id);
        const key = this.left.get(id);
        if (key) this.seatOf(key).dead = life.state !== 'up';
        this.awayIds.delete(id);
        this.rose.delete(id);
      }
      for (const id of this.arrived) if (!this.left.has(id)) this.left.set(id, this.seatKey(id));
      // Kept after they go (a bounty may still be owed to that id, `payee`), but never without bound.
      if (this.left.size > 64) for (const id of [...this.left.keys()]) if (!lobby.players.some(p => p.id === id)) { this.left.delete(id); if (this.left.size <= 32) break; }
      if (this.fulfilledAt && now >= this.fulfilledAt) {
        this.fulfilledAt = 0;
        this.finish('fulfilled');
        if (this.final) return;
      }
      if (this.overtimePending() && this.ctx.waves.phase === 'intermission') {
        this.overtimeWaves.nextWaveIn = Math.max(1, this.overtimeWaves.nextWaveIn);
      }
      if (this.overtimeStage === 'handover' && now >= this.overtimeUntil) this.offerOvertime(now);
      if (this.overtimeStage === 'offer' && now >= this.overtimeUntil) {
        this.answerOvertime('clockOut', now);
        return;
      }
      // Before the barrier lifts (players still loading, nobody past "Click to deploy") there is no run to lose.
      if ((this.session as { holding?: boolean }).holding === true) { this.markers(); return; }
      // The last one standing may only have lost their link: the run is not over until they have had time to come back.
      if (wiped(lives) && !this.graced(now)) {
        if (this.checkpoint()) return;
        return this.finish('wipe');
      }
    }
    this.markers();
    this.reviveKey(dt);
    if (this.myState === 'dead') this.spectate();
  }

  /** Downed teammates carry a red tag with their seconds left, and E beside one revives them. */
  private markers(): void {
    const lobby = this.session.lobby;
    for (const player of lobby.players) {
      if (player.id === lobby.you) continue;
      const remote = this.session.remotes.get(player.id);
      const card = this.cards.get(player.slot);
      const life = this.lives.get(player.id);
      if (!remote) continue;
      remote.downed = life?.state === 'down';
      // Session lane: a teammate standing still under a menu or in a hidden tab says so on their tag (LobbyPlayer.idle).
      remote.setTag(remote.downed ? `${player.name} DOWN ${card?.bleed ?? ''}s` : player.idle ? `${player.name} · ${player.idle === 'hidden' ? 'tabbed out' : 'in a menu'}` : '',
        remote.downed ? DOWN_COLOR : '#9db0bd');
    }
  }

  private reviveKey(dt: number): void {
    const { player, input } = this.ctx;
    this.reviving = false;
    let target: { slot: number; name: string; at: THREE.Vector3 } | null = null;
    if (player.alive && !player.parked) {
      let best = REVIVE_REACH;
      for (const p of this.session.lobby.players) {
        if (this.lives.get(p.id)?.state !== 'down') continue;
        const body = this.session.remotes.get(p.id)?.char.root.position;
        const d = body?.distanceTo(player.position) ?? Infinity;
        if (d < best) { best = d; target = { slot: p.slot, name: p.name, at: body! }; }
      }
    }
    if (!target) {
      this.key.held = -1;
      this.setPrompt('');
      return;
    }
    const reviveScale = (player as { reviveSpeedScale?: number }).reviveSpeedScale ?? 1;
    const gesture = this.key.update(dt * reviveScale, input.pressed('interact'), input.isDown('interact'), true);
    this.reviving = this.key.held >= 0;
    if (this.key.held >= 0) this.ctx.hud.hold?.(this.key.progress(true));
    if (gesture === 'revive') {
      this.ctx.hud.hold?.(1);
      const id = this.idOf(target.slot);
      if (this.session.hosting) { if (id && this.life(id).revive()) this.up(id, 'revive', this.session.lobby.you); }
      else this.send({ t: 'revive', slot: target.slot });
    }
    // Above the name tag on the body, so the two never sit on each other.
    this.promptAt.copy(target.at).y += 1.9;
    // The ring round the crosshair shows the hold, so the words stay put.
    this.setPrompt(`Hold [${input.labelFor?.('interact') ?? 'E'}] to revive ${target.name}`);
  }

  private setPrompt(text: string): void {
    if (this.prompt?.text === text) return;
    this.prompt?.off();
    this.prompt = text ? { text, off: this.ctx.hud.follow(this.promptAt, text, GOOD) } : null;
  }

  /** Dead: the camera rides over a living teammate's shoulder. Fire cycles to the next one. */
  private spectate(): void {
    const lobby = this.session.lobby;
    const living = lobby.players.filter(p => p.id !== lobby.you && this.lives.get(p.id)?.state === 'up' && this.session.remotes.get(p.id)?.char.root.visible);
    if (!living.length) return this.stopWatching();
    let index = living.findIndex(p => p.slot === this.watching);
    if (index < 0 || this.ctx.input.pressed('fire')) index = (index + 1) % living.length;
    const watched = living[index]!;
    this.watching = watched.slot;
    const remote = this.session.remotes.get(watched.id)!;
    const root = remote.char.root;
    // The body faces +Z with a half turn (remote.ts); the camera looks down its -Z.
    const yaw = root.rotation.y - Math.PI;
    this.seat.yaw = yaw;
    this.specFrom.set(root.position.x, root.position.y + 1.6, root.position.z);
    const tx = root.position.x + Math.sin(yaw) * 3.2;
    const ty = root.position.y + 2.3;
    const tz = root.position.z + Math.cos(yaw) * 3.2;
    this.specDir.set(tx - this.specFrom.x, ty - this.specFrom.y, tz - this.specFrom.z);
    const dist = this.specDir.length();
    if (dist > 0.01 && this.ctx.physics?.raycast) {
      this.specDir.divideScalar(dist);
      const hit = this.ctx.physics.raycast(this.specFrom, this.specDir, dist, CG.World);
      const clamped = hit && Number.isFinite(hit.distance) ? Math.max(0.35, hit.distance - 0.3) : dist;
      this.seat.position.copy(this.specFrom).addScaledVector(this.specDir, clamped);
    } else {
      this.seat.position.set(tx, ty, tz);
    }
    this.ctx.camera.setSeat?.(this.seat);
    // Over a friend's shoulder there is no gun in my hands.
    const view = this.ctx.render.viewScene as { visible?: boolean } | undefined;
    if (view) view.visible = false;
    this.setPrompt('');
    if (this.ctx.time.frame % 30 === 0) this.ctx.hud.callout?.(`WATCHING ${watched.name} · ${this.backWhen} · fire: next`);
  }

  private stopWatching(): void {
    if (this.watching < 0) return;
    this.watching = -1;
    this.ctx.camera.setSeat?.(null);
    const view = this.ctx.render.viewScene as { visible?: boolean } | undefined;
    if (view) view.visible = true;
  }

  /**
   * Host, in a mission: everyone down sends the whole team back to the last checkpoint, as one player's death does alone.
   * False off a mission, or with no checkpoint to go back to.
   */
  private checkpoint(): boolean {
    const campaign = this.ctx.campaign as unknown as { active?: boolean; restart?(): boolean };
    if (!campaign?.active || !campaign.restart) return false;
    if (!campaign.restart()) return false;
    this.session.lobby.notice('EVERYONE DOWN · back to the checkpoint');
    this.respawnAll();
    return true;
  }

  /** Host, from the pause menu in a mission: the whole team goes back to the last checkpoint, and is told. False with none to go to. */
  restartCheckpoint(): boolean {
    if (!this.session.hosting || this.final) return false;
    const campaign = this.ctx.campaign as unknown as { active?: boolean; restart?(): boolean };
    if (!campaign?.active || !campaign.restart?.()) return false;
    this.session.lobby.notice('The host sent the team back to the checkpoint.');
    this.respawnAll();
    return true;
  }

  /**
   * Host: the run is over for the whole team, and every screen gets the board: everyone down (`wipe`), the Commander dead in
   * Endless Humans (`fulfilled`), a mission won (`mission`). The only way a co-op run ends.
   */
  finish(how: Ending): void {
    if (!this.session.hosting || this.final) return;
    this.fulfilledAt = 0;
    if (how === 'fulfilled' && this.beginHandover(performance.now())) return;
    if (how === 'wipe') how = this.overtimeJoin ? 'overtime' : this.overtimeEarned ? 'fulfilled' : 'wipe';
    if (this.overtimePending()) {
      this.overtimeStage = 'answered';
      this.onOvertimeForm('closed', 0);
      how = 'fulfilled';
    }
    this.broadcastCards();
    const cards = [...this.cards.values()];
    this.send({ t: 'over', wave: this.ctx.waves.wave, cards, won: how !== 'wipe', how });
    this.over(cards, this.ctx.waves.wave, how);
  }

  private over(cards: Card[], wave: number, ending: Ending): void {
    if (this.final) return;
    this.final = cards.sort((a, b) => b.score - a.score);
    this.ending = ending;
    this.overWave = wave;
    if (this.overtimePending()) {
      this.overtimeStage = 'answered';
      this.onOvertimeForm('closed', 0);
    }
    if (ending === 'overtime') this.ctx.events.emit('overtime:ended', { round: wave, how: 'died' });
    this.stopWatching();
    this.setPrompt('');
    this.onOver(this.final, wave, ending);
  }

  /** The strip and the board read this: every player in slot order, with the colour of their tag. */
  roster(): { card: Card; name: string; color: string; me: boolean }[] {
    const lobby = this.session.lobby;
    if (!this.session.hosting) this.cards.set(this.me, { ...this.card(), ...this.pick(this.cards.get(this.me)) });
    return lobby.players.filter(p => !p.away).sort((a, b) => a.slot - b.slot).flatMap(p => {
      const card = p.id === lobby.you ? { ...this.card(), ...this.pick(this.cards.get(p.slot)) } : this.cards.get(p.slot);
      return card ? [{ card, name: p.name, color: slotColor(p.slot), me: p.id === lobby.you }] : [];
    });
  }

  /** A player's name and tag colour by slot, for the kill feed and the pings. */
  who(slot: number): { name: string; color: string; me: boolean } {
    return { name: this.nameOf(slot), color: slotColor(slot), me: slot === this.me };
  }

  /** The host's word on state, bleed and ping, over my own numbers. */
  private pick(card: Card | undefined): Partial<Card> {
    return card ? { state: card.state, bleed: card.bleed, ping: card.ping } : {};
  }

  dispose(): void {
    for (const off of this.off) off();
    this.setPrompt('');
    this.stopWatching();
    this.marks.dispose();
    // The page's own rules again, should it play alone after this.
    if (!this.session.hosting) adoptRules(null);
  }
}

/** A slot's tag colour as CSS. */
export const slotColor = (slot: number): string => `#${(COLORS[slot] ?? COLORS[0]!).toString(16).padStart(6, '0')}`;

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const TEAM_WIRE: import('./pressure').WireClasses<TeamEvent> = { life: 'fact', card: 'latest', team: 'latest', revive: 'fact', up: 'fact', wave: 'fact', over: 'fact', restore: 'fact', kit: 'fact', ready: 'fact', vote: 'fact', sync: 'fact', mark: 'fact', otform: 'fact', otchoice: 'fact', otenter: 'fact', otcommit: 'fact', ottheatre: 'fact' };
