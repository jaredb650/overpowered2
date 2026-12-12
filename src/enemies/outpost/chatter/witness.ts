/**
 * Witnessed moments (docs/proposals/squad-chatter-2.md, part D). Host only; every line an ordinary row.
 *
 *   grief       how a friend died, in place of a plain "Man down" (squad.ts onLoss asks `grief` first): his head off, blown
 *               apart, vaporised by the energy blade or the beam, boiled by the dish, harpooned and reeled in, pinned by a stake,
 *               kicked or stomped to death, beaten with a tool. A man the body flew past says that instead, and one within arm's
 *               reach of a man taken apart has his blood on him. Played straight, except where the absurd weapon is the point
 *   call-ins    a shouted reaction near where it lands (in place of today's one fear line): airstrike, the Warthog (and after
 *               its run, on the net: "What was that?" -> "That was Charlie."), the gunship circling, the orbital strike, the
 *               sentry, the choppers, the Frame, TIAMAT's first kill; the nuke is one radio call cut off by static, once a run
 *   hazards     napalm on the ground, phosphorus clouds, a building on fire, burning bodies, a charge on the wall, a sticky bomb
 *               on a friend: the warning is tactical and never waits for the funny-line gap (`hazardWarn` is URGENT); the joke
 *               after it does wait. Exploding barrels get their remark after the bang. The sticky bomb on a friend's back is,
 *               once a match, the conversation that ends with the blast ("...That was a bomb.")
 *   prisoners   a man let go ("He let Hart walk." -> "...Can he do that?"), the drone lifting a cuffed man, a questioned man
 *               heard giving them up, a man shot with his hands up (straight)
 *   moments     the player stimming in plain view ("He's patching up, push!"), a co-op player picked back up
 *
 * No allocation in the scans: fixed pools and one reused facts object.
 */
import * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { Outpost } from '../index';
import { soldierOf, type Soldier } from '../soldier';
import type { CommsKind } from '../events';
import type { EnemyInstance, KillEvent } from '../../../core/gameplay';
import { isGuest } from '../../../core/coop';
import { snapDead } from '../comms';
import { PATIENCE, netListener } from './notice';
import type { Conversations, Convo } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { RULES } from './lines';
import { EXEC_WITNESS, SPEAK_RATE } from './rules';
import { BLADE_SOURCES, CALLIN_FACT, DEATH_FLAGS, deathFlags, type DeathFacts } from './kit';
/** Seconds within which a second blade death in one squad makes the men ask what he is. */
export const NINJA_SQUAD = 8;
import { CAST } from './personality';

/** Metres within which a man sees a friend die, and how far a call-in is seen from. */
export const GRIEF_RANGE = 25;
/** Execution witness rules (stage D, finish line D2): within 14 m, 0.4 to 1.2 s after the kill, at most once every 20 s. */
export const EXEC_WITNESS_RANGE = 14;
export const EXEC_WITNESS_DELAY_MIN = 0.4;
export const EXEC_WITNESS_DELAY_MAX = 1.2;
export const EXEC_WITNESS_GAP = 20;
const CALLIN_RANGE = 90;
/** A body this close behind a friend, from where the player stood, flew past him. */
const FLEW_PAST = 3.5;
/** A man this close to a friend taken apart has his blood on him. */
const SPLASH = 2.2;
/** Seconds between hazard scans, soldiers looked at per scan, and the side-wide gap between warnings of one kind. */
const HAZARD_SCAN = 1;
const HAZARD_MEN = 8;
export const HAZARD_GAP = 10;
/** Chance a warning is followed by a remark, when the funny-line gap allows. */
const HAZARD_JOKE = 0.4;
/** Metres from a napalm patch's edge, a phosphorus cloud's centre, and the heat (0..1) of a fire, that make a warning. */
const NAPALM_NEAR = 3;
const WP_NEAR = 7;
const FIRE_HEAT = 0.35;
/** Seconds after the Warthog's call that the net asks what that was. */
const WARTHOG_AFTER = 7;
const MAX_STUCK = 8;

type Hazard = 'napalm' | 'phosphorus' | 'fire' | 'bodies' | 'charge' | 'stuckBomb' | 'barrels';

const NO_FLAGS: Record<string, boolean> = {};
const WIPED: Record<string, boolean> = { wiped: true };
const _eye = new THREE.Vector3();
const _seen = new THREE.Vector3();

export class Witness {
  private readonly facts: DeathFacts = {
    beheaded: false, blownApart: false, vaporised: false, boiled: false, harpooned: false, pinned: false, kicked: false, stomped: false, blunt: false,
    halved: false, burned: false, bladed: false, ninja: false,
  };
  /** The last few blade deaths, by squad: a second one in a squad within `NINJA_SQUAD` s is "What is he, a ninja?". */
  private readonly bladeSquad: unknown[] = new Array<unknown>(8).fill(null);
  private readonly bladeAt = new Float64Array(8).fill(-Infinity);
  private bladeHead = 0;
  private readonly flags: Record<string, boolean> = {};
  /** The last call-in and when: Outpost.spike leaves out its generic fear line for one that has its own. */
  private callinAt = -99;
  private callinId = '';
  private nukeSaid = false;
  private tiamatSeen = false;
  private warthogAt = -99;
  private warthogAsked = true;
  /** Warthog kills by squad during its run. */
  private readonly warthogLoss = new Map<object, number>();
  private hazardAt = 0;
  private cursor = 0;
  private readonly warnedAt = new Map<Hazard, number>();
  private readonly wpAt: THREE.Vector3[] = Array.from({ length: 16 }, () => new THREE.Vector3());
  private readonly stuck: unknown[] = new Array<unknown>(MAX_STUCK).fill(null);
  /** Men already warned about with a bomb on them, by uid; and the once-a-match gag. */
  private readonly stuckSaid = new Set<number>();
  private stuckGag = false;
  /**
   * The once-a-match sticky bomb gag, while it runs: the man with the charge on him (his body, by uid), when an exploding bolt
   * in him goes off, and how he died if he did. Its punchline waits for that charge, not for any death.
   */
  private readonly gag = { c: null as Convo | null, serial: 0, uid: -1, e: null as unknown, char: null as unknown, boltAt: 0, dead: false, blast: false };
  private chargeAt = -99;
  private readonly chargePos = new THREE.Vector3();
  private barrelAt = -99;
  private readonly barrelPos = new THREE.Vector3();
  /** Stage D execution witness cooldown and per-kill dedup so a witness line replaces manDown/deathSeen and never fires twice. */
  private execWitnessAt = -99;
  private execClaimedUid = -1;

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    const ev = w.ctx.events;
    ev.on('callin:used', c => this.callin(c.id, c.position));
    ev.on('callin:teammate', c => this.callin(c.id, c.position));
    ev.on('enemy:killed', k => {
      if (k.enemy.uid === this.gag.uid) {
        this.gag.dead = true;
        this.gag.blast = k.damage?.type === 'explosive';
      }
      this.killed(k);
    });
    ev.on('world:explosion', x => {
      if (x.kind === 'barrel' || x.kind === 'tank') {
        this.barrelAt = this.w.now + 1.4;
        this.barrelPos.copy(x.position);
      }
    });
    ev.on('weapon:fired', f => {
      if (f.weapon === 'satchel') {
        this.chargeAt = this.w.now + 0.8;
        this.chargePos.copy(f.origin);
      }
    });
    ev.on('prisoner:freed', p => this.prisoner('released', p.enemy, 40, 'prisonerAsk'));
    ev.on('prisoner:secured', p => { if (!p.onFoot) this.prisoner('lifted', p.enemy, 60, 'prisonerAsk'); });
    ev.on('prisoner:questioned', p => {
      if (p.truthful) this.prisoner('talked', p.enemy, 35, 'prisonerAnswer');
    });
    ev.on('enemy:executed', x => this.prisoner('executed', x.kill.enemy, 40, 'prisonerAnswer'));
    ev.on('execution:kill', x => {
      const s = soldierOf(x.enemy);
      if (s) this.execution(s, x.kind);
    });
    ev.on('stim:inject', () => this.stim((this.w.ctx.player as { position?: THREE.Vector3 } | undefined)?.position ?? this.w.player.position));
  }

  reset(): void {
    this.bladeSquad.fill(null);
    this.bladeAt.fill(-Infinity);
    this.bladeHead = 0;
    this.callinAt = -99;
    this.callinId = '';
    this.nukeSaid = this.tiamatSeen = false;
    this.warthogAt = -99;
    this.warthogAsked = true;
    this.warthogLoss.clear();
    this.hazardAt = this.cursor = 0;
    this.warnedAt.clear();
    this.stuck.fill(null);
    this.stuckSaid.clear();
    this.stuckGag = false;
    this.gag.c = this.gag.e = this.gag.char = null;
    this.gag.uid = -1;
    this.chargeAt = this.barrelAt = this.execWitnessAt = -99;
    this.execClaimedUid = -1;
  }

  private get host(): boolean {
    return !isGuest(this.w.ctx);
  }

  private get now(): number {
    return this.w.now;
  }

  // -------------------------------------------------------------------------------------------
  // Grief by how he died (squad.ts onLoss, before "Man down")
  // -------------------------------------------------------------------------------------------

  /**
   * A friend killed in front of `voice`'s squad. True when a man who saw it said how he died, so the plain "Man down" is left
   * out; false to say it as before.
   */
  /**
   * One witness within 14 m reacts 0.4 to 1.2 s after a non-surrendered execution, at most once every 20 s.
   * Takes the place of manDown/deathSeen (never both); a surrendered man keeps the existing prisonerSeen conversation.
   */
  execution(victim: Soldier, _id: string): boolean {
    const o = this.talk.o;
    if (!o || !this.host || victim.surrendered) return false;
    const uid = victim.e.uid;
    if (this.execClaimedUid === uid) return true;
    if (this.now - this.execWitnessAt < EXEC_WITNESS_GAP) return false;
    const at = victim.e.position;
    const w = this.nearestExecWitness(o, at, victim);
    if (!w) return false;
    this.execClaimedUid = uid;
    this.execWitnessAt = this.now;
    const spot = at.clone();
    const dead = snapDead(victim, w);
    const delay = EXEC_WITNESS_DELAY_MIN + Math.random() * (EXEC_WITNESS_DELAY_MAX - EXEC_WITNESS_DELAY_MIN);
    this.talk.comms.after(delay, () => {
      const speaker = w.e.alive && w.fighting && this.talk.can(w, EXEC_WITNESS) ? w : this.nearestExecWitness(o, spot, victim);
      if (!speaker) return;
      this.talk.comms.say(EXEC_WITNESS, speaker, dead, { personal: Math.random() < 0.35, noQueue: true });
    });
    return true;
  }

  private nearestExecWitness(o: Outpost, at: THREE.Vector3, not: Soldier): Soldier | null {
    let best: Soldier | null = null;
    let near = EXEC_WITNESS_RANGE * EXEC_WITNESS_RANGE;
    for (const s of o.soldiers) {
      if (s === not || !s.fighting || !s.e.alive) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d <= near && this.talk.can(s, EXEC_WITNESS) && this.saw(s, at)) {
        near = d;
        best = s;
      }
    }
    return best;
  }

  grief(k: KillEvent, dead: Soldier | null, voice: Soldier): boolean {
    const o = this.talk.o;
    if (!o || !this.host || !dead) return false;
    const src = k.damage?.source ?? '';
    if (src.startsWith('execute_')) {
      const execs = (o as { executions?: { isVictim?: (e: EnemyInstance) => boolean; hasPendingExecWitness?: () => boolean } }).executions;
      if (!execs?.isVictim || execs.isVictim(dead.e)) {
        if (this.execClaimedUid === dead.e.uid || this.execution(dead, src.slice(8))) return true;
      } else if (
        (this.now - this.execWitnessAt >= EXEC_WITNESS_GAP && execs.hasPendingExecWitness?.()) ||
        (this.now - this.execWitnessAt >= 0 && this.now - this.execWitnessAt <= EXEC_WITNESS_DELAY_MAX)
      ) {
        return true;
      }
    }
    const char = (dead.e as { char?: { severed?: { has?: (r: string) => boolean } } }).char;
    const headOff = char?.severed?.has?.('head') === true;
    if (!deathFlags(k, headOff, this.facts)) return false;
    let method = '';
    for (const f of DEATH_FLAGS) if (this.facts[f]) method = f;
    // A squad cut down by the blade, one after another: said in the squad, not only on the net after a run (notice.ts 'ninja').
    if (BLADE_SOURCES.has(k.damage?.source ?? '')) {
      const now = this.now;
      let again = false;
      for (let i = 0; i < this.bladeAt.length; i++) if (this.bladeSquad[i] === dead.squad && now - this.bladeAt[i]! < NINJA_SQUAD) again = true;
      this.bladeSquad[this.bladeHead] = dead.squad;
      this.bladeAt[this.bladeHead] = now;
      this.bladeHead = (this.bladeHead + 1) % this.bladeAt.length;
      if (again) method = 'ninja';
    }
    const at = dead.e.position;
    // The man the body flew past, and the man his blood landed on, say that instead.
    const p = (this.w.ctx.player as { position?: THREE.Vector3 } | undefined)?.position ?? this.w.player.position;
    let a: Soldier | null = null;
    if (method === 'kicked' || method === 'blownApart') {
      for (const m of dead.squad.members) {
        if (m === dead || !m.fighting || !this.talk.can(m, 'deathSeen') || !this.saw(m, at)) continue;
        const d = m.e.position.distanceTo(at);
        // Behind the body, from where the player stood: it came his way.
        const behind = (m.e.position.x - at.x) * (at.x - p.x) + (m.e.position.z - at.z) * (at.z - p.z) > 0;
        if (d < FLEW_PAST && behind) {
          a = m;
          method = 'flewPast';
          break;
        }
      }
    }
    if (!a && (method === 'beheaded' || method === 'blownApart' || method === 'vaporised' || method === 'boiled')) {
      for (const m of dead.squad.members) {
        if (m === dead || !m.fighting || !this.talk.can(m, 'deathSeen') || m.e.position.distanceTo(at) > SPLASH || !this.saw(m, at)) continue;
        if (method === 'vaporised') break;
        a = m;
        method = 'bloodOnMe';
        break;
      }
    }
    if (!a) {
      // His buddy if he saw it, else the nearest of the squad who did.
      a = voice !== dead && voice.fighting && voice.e.position.distanceTo(at) <= GRIEF_RANGE && this.talk.can(voice, 'deathSeen') && this.saw(voice, at) ? voice : null;
      if (!a) {
        let near = GRIEF_RANGE * GRIEF_RANGE;
        for (const m of dead.squad.members) {
          if (m === dead || !m.fighting || !this.talk.can(m, 'deathSeen')) continue;
          const d = m.e.position.distanceToSquared(at);
          if (d < near && this.saw(m, at)) {
            near = d;
            a = m;
          }
        }
      }
    }
    if (!a) return false;
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    flags[method] = true;
    // Said at once, or "Man down" after all: never both.
    const until = this.talk.comms.say('deathSeen', a, dead, { flags, noQueue: true });
    if (until < 0) return false;
    // Sometimes a friend answers him: steadying him, or as lost as he is.
    if (Math.random() < 0.45) {
      const b = this.talk.mate(a, 'deathSeenReply', SHOUT_RANGE, CAST.flat);
      const c = b ? this.talk.open('death', b, a) : null;
      if (c) {
        c.subject = method;
        c.dead = snapDead(dead, b);
        c.nextAt = until + 0.3;
        c.step('a', 'deathSeenReply', { about: 'dead', personal: true, patience: PATIENCE });
      }
    }
    return true;
  }

  /** He could see it happen: a clear line from his eyes to the body. Only a man who saw it says how he died. */
  private saw(m: Soldier, at: THREE.Vector3): boolean {
    const d = this.w.director as { clearLine?(a: THREE.Vector3, b: THREE.Vector3): boolean } | undefined;
    if (typeof d?.clearLine !== 'function') return true;
    _eye.copy(m.e.position);
    _eye.y += 1.6;
    _seen.copy(at);
    _seen.y += 1;
    return d.clearLine(_eye, _seen);
  }

  // -------------------------------------------------------------------------------------------
  // Call-ins
  // -------------------------------------------------------------------------------------------

  /** True when the call-in just used has its own lines: Outpost.spike leaves out its generic fear line. */
  covered(cause: string): boolean {
    return this.callinId === cause && this.now - this.callinAt < 0.05;
  }

  private callin(id: string, at: THREE.Vector3): void {
    const o = this.talk.o;
    const fact = CALLIN_FACT[id];
    if (!o || !this.host || !fact) return;
    if (fact === 'warthog') {
      this.warthogAt = this.now;
      this.warthogAsked = false;
      this.warthogLoss.clear();
    }
    if (fact === 'nuke' ? this.nuke(o) : this.react(o, fact, at)) {
      this.callinId = id;
      this.callinAt = this.now;
    }
  }

  /** The men near where it lands: what is that, and is it ours. */
  private react(o: Outpost, fact: string, at: THREE.Vector3): boolean {
    let a: Soldier | null = null;
    let near = CALLIN_RANGE * CALLIN_RANGE;
    for (const s of o.soldiers) {
      if (!s.fighting || !this.talk.can(s, 'callinSeen')) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d < near) {
        near = d;
        a = s;
      }
    }
    if (!a) return false;
    const b = this.talk.mate(a, 'callinAsk', SHOUT_RANGE, CAST.ask);
    const c = this.talk.open('callin', a, b);
    if (!c) {
      // No room for the conversation: the warning alone, as the old fear line was.
      return this.talk.comms.say('callinSeen', a, null, { flags: { [fact]: true } }) >= 0;
    }
    c.subject = fact;
    c.step('a', 'callinSeen', { essential: true, patience: PATIENCE });
    if (b) {
      c.step('b', 'callinAsk', { personal: true, patience: PATIENCE });
      c.c = this.talk.mate(a, 'callinAnswer', SHOUT_RANGE, CAST.flat, b) ?? a;
      c.step('c', 'callinAnswer', { personal: true, patience: PATIENCE });
    }
    this.talk.advance(c, this.now);
    return true;
  }

  /** "Command, we have a bright light over—" and static. Once a run. */
  private nuke(o: Outpost): boolean {
    if (this.nukeSaid) return false;
    let r: Soldier | null = null;
    for (const q of o.squads) if (!r && q.radioman?.fighting && this.talk.can(q.radioman, 'callinRadio')) r = q.radioman;
    if (!r) return false;
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    flags.nuke = true;
    const from = this.now;
    const until = this.talk.comms.say('callinRadio', r, null, { flags, slots: { squad: r.squad.name }, noQueue: true }, null, true);
    if (until < 0) return false;
    this.nukeSaid = true;
    // Cut off two thirds of the way through the words (static takes the rest): this call, by this man, and nothing he or anyone
    // given his body says after it.
    const e = r.e;
    const uid = e.uid;
    const words = RULES[this.talk.comms.memory.why.row]?.text.length ?? 30;
    this.talk.comms.after(words * SPEAK_RATE * 0.68, () => this.talk.comms.cutLine(e, uid, from));
    return true;
  }

  /** After the Warthog's run, on the net: "What was that?" -> "That was Charlie." */
  private warthogAfter(o: Outpost): void {
    this.warthogAsked = true;
    let worst: object | null = null;
    let most = 0;
    for (const [q, n] of this.warthogLoss) {
      if (n > most) {
        most = n;
        worst = q;
      }
    }
    if (!worst) return;
    const hit = o.squads.find(q => q === worst) ?? null;
    if (!hit) return;
    let a: Soldier | null = null;
    for (const q of o.squads) if (!a && q !== hit && q.radioman?.fighting && this.talk.can(q.radioman, 'callinRadio')) a = q.radioman;
    if (!a) return;
    const b = netListener(o, a.squad, 'callinRadioReply', this.talk);
    const answer = b && b.squad !== hit ? b : null;
    const c = this.talk.open('callinRadio', a, answer, 'radio');
    if (!c) return;
    c.subject = 'warthog';
    c.slots.squad = hit.name;
    c.slots.to = a.squad.name;
    c.step('a', 'callinRadio', { essential: true, patience: PATIENCE });
    if (answer) c.step('b', 'callinRadioReply', { flags: () => (hit.fighters() === 0 ? WIPED : NO_FLAGS), patience: PATIENCE });
    this.talk.advance(c, this.now);
  }

  private killed(k: KillEvent): void {
    const o = this.talk.o;
    if (!o || !this.host) return;
    const source = k.damage?.source ?? '';
    const s = soldierOf(k.enemy);
    if (s && source.startsWith('warthog') && this.now - this.warthogAt < WARTHOG_AFTER) this.warthogLoss.set(s.squad, (this.warthogLoss.get(s.squad) ?? 0) + 1);
    // TIAMAT's first kill: the men see what is on the player's side.
    if (!this.tiamatSeen && source.startsWith('ally_tiamat')) {
      this.tiamatSeen = this.react(o, 'tiamat', k.enemy.position);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Hazards, the scans, and the moments
  // -------------------------------------------------------------------------------------------

  update(o: Outpost, now: number): void {
    if (!this.host) return;
    this.watchGag();
    if (!this.warthogAsked && now - this.warthogAt >= WARTHOG_AFTER) this.warthogAfter(o);
    if (now >= this.chargeAt && this.chargeAt > 0) {
      this.chargeAt = -99;
      const a = this.nearest(o, this.chargePos, 30, 'hazardWarn', true);
      if (a) this.warn(a, 'charge');
    }
    if (now >= this.barrelAt && this.barrelAt > 0) {
      this.barrelAt = -99;
      const a = this.nearest(o, this.barrelPos, 25, 'hazardJoke', false);
      if (a) this.joke(a, 'barrels', true);
    }
    if (now < this.hazardAt) return;
    this.hazardAt = now + HAZARD_SCAN;
    this.hazards(o, now);
  }

  private hazards(o: Outpost, now: number): void {
    const men = o.soldiers;
    if (men.length === 0) return;
    const ctx = this.w.ctx;
    const combat = ctx.combat as { flames?: { patches?: readonly { live: boolean; cosmetic: boolean; position: THREE.Vector3; radius: number }[] }; projectiles?: { wp?: { liveCenters?(out: readonly THREE.Vector3[]): number }; stuckBodies?(out: unknown[]): number } } | undefined;
    const patches = combat?.flames?.patches;
    const clouds = combat?.projectiles?.wp?.liveCenters?.(this.wpAt) ?? 0;
    const stuck = combat?.projectiles?.stuckBodies?.(this.stuck) ?? 0;
    const fire = (ctx.world as { fire?: { heatAt(p: THREE.Vector3): number; activeCount?: number } } | undefined)?.fire;
    // A few men a scan, round the roster.
    for (let k = 0; k < Math.min(HAZARD_MEN, men.length); k++) {
      const s = men[(this.cursor + k) % men.length]!;
      if (!s.fighting || !s.e.alive) continue;
      const at = s.e.position;
      // A bomb on him: the friend next to him sees it.
      if ((s.e.bolted > now || this.isStuck(s, stuck)) && !this.stuckSaid.has(s.e.uid)) {
        // Warned once he really has been: a scan with nobody to say it, or no room to, tries again.
        if (this.bomb(o, s)) this.stuckSaid.add(s.e.uid);
        continue;
      }
      if (patches) {
        let hot = false;
        for (let i = 0; i < patches.length && !hot; i++) {
          const p = patches[i]!;
          if (p.live && !p.cosmetic && p.position.distanceTo(at) < p.radius + NAPALM_NEAR) hot = true;
        }
        if (hot && this.warn(s, 'napalm')) continue;
      }
      let wp = false;
      for (let i = 0; i < clouds && !wp; i++) if (this.wpAt[i]!.distanceTo(at) < WP_NEAR) wp = true;
      if (wp && this.warn(s, 'phosphorus')) continue;
      if (fire && (fire.activeCount ?? 1) > 0 && fire.heatAt(at) > FIRE_HEAT && this.warn(s, 'fire')) continue;
      if (typeof o.watchingBurn === 'function' && o.watchingBurn(s, now) > 0) this.bodies(s);
    }
    this.cursor = (this.cursor + HAZARD_MEN) % Math.max(1, men.length);
  }

  private isStuck(s: Soldier, n: number): boolean {
    const char = (s.e as { char?: unknown }).char;
    for (let i = 0; i < n; i++) if (this.stuck[i] === s.e || (char && this.stuck[i] === char)) return true;
    return false;
  }

  /** Burning bodies in front of him: said quietly, never cutting anything (not a warning). */
  private bodies(s: Soldier): void {
    const now = this.now;
    if (now - (this.warnedAt.get('bodies') ?? -99) < HAZARD_GAP * 3 || !this.talk.can(s, 'bodiesSeen')) return;
    if (this.talk.comms.say('bodiesSeen', s) >= 0) this.warnedAt.set('bodies', now);
  }

  /** The warning: said now, whatever the gap. A remark after it, sometimes, when the gap allows. */
  private warn(s: Soldier, hazard: Hazard): boolean {
    const now = this.now;
    if (now - (this.warnedAt.get(hazard) ?? -99) < HAZARD_GAP) return false;
    if (!this.talk.can(s, 'hazardWarn')) return false;
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    flags[hazard] = true;
    // The bomb on a man is said now or tried again on the next scan (he is marked warned only once it is said).
    const until = this.talk.comms.say('hazardWarn', s, null, { flags, noQueue: hazard === 'stuckBomb' });
    if (until < 0) return false;
    this.warnedAt.set(hazard, now);
    // Nobody jokes about fire on the ground while a man with a flamethrower is out there (fireFear.ts, owner 2026-12-04).
    const hoseOut = (hazard === 'napalm' || hazard === 'fire') && (this.talk.o?.hoses?.n ?? 0) > 0;
    if (hazard !== 'stuckBomb' && !hoseOut && Math.random() < HAZARD_JOKE) {
      const a = this.talk.mate(s, 'hazardJoke', SHOUT_RANGE, CAST.ask);
      if (a) this.joke(a, hazard, false, s, until);
    }
    return true;
  }

  /** "Where do I breathe, then?" -> "Through your teeth." Light: the funny gap applies. */
  private joke(a: Soldier, hazard: Hazard, after: boolean, b: Soldier | null = null, from = this.now): void {
    const reply = b ?? this.talk.mate(a, 'hazardReply', SHOUT_RANGE, CAST.undercut);
    const c = this.talk.open('hazardJoke', a, reply);
    if (!c) return;
    c.subject = hazard;
    c.nextAt = Math.max(this.now, from + 0.3);
    c.step('a', 'hazardJoke', { personal: true, essential: true, patience: PATIENCE });
    if (reply) c.step('b', 'hazardReply', { personal: true, patience: PATIENCE });
    if (after) this.talk.advance(c, this.now);
  }

  /**
   * A sticky bomb on a friend: once a match the joke that ends in the blast, otherwise a plain warning. True when one was said
   * (or the joke opened with its warning as its first line).
   */
  private bomb(o: Outpost, s: Soldier): boolean {
    let a: Soldier | null = null;
    let near = 10 * 10;
    for (const m of o.soldiers) {
      if (m === s || !m.fighting || !this.talk.can(m, 'stuckOnYou')) continue;
      const d = m.e.position.distanceToSquared(s.e.position);
      if (d < near) {
        near = d;
        a = m;
      }
    }
    if (!a) return false;
    if (!this.stuckGag && this.talk.can(s, 'stuckWhat') && Math.random() < 0.7) {
      const c = this.talk.open('stuck', a, s);
      if (c) {
        this.stuckGag = true;
        const g = this.gag;
        g.c = c;
        g.serial = c.serial;
        g.uid = s.e.uid;
        g.e = s.e;
        g.char = (s.e as { char?: unknown }).char ?? null;
        g.boltAt = s.e.bolted > this.now ? s.e.bolted : 0;
        g.dead = g.blast = false;
        c.dead = snapDead(s, a);
        c.c = this.talk.mate(a, 'stuckAfter', SHOUT_RANGE, CAST.flat, s);
        c.step('a', 'stuckOnYou', { about: 'b', essential: true, patience: PATIENCE });
        c.step('b', 'stuckWhat', { patience: PATIENCE });
        // The punchline waits for that charge to go off; shot first, or it never goes, there is none.
        if (c.c) c.step('c', 'stuckAfter', { about: 'dead', waitFor: () => this.chargeOff(), waitMax: 7, patience: PATIENCE });
        this.talk.advance(c, this.now);
        return true;
      }
    }
    return this.warn(a, 'stuckBomb');
  }

  /** The gag's charge has gone off: the bolt's time has come, or the sticky charge is no longer on him. Not if he was shot first. */
  private chargeOff(): boolean {
    const g = this.gag;
    if (g.dead && !g.blast) return false;
    if (g.boltAt > 0) return this.now >= g.boltAt;
    const combat = this.w.ctx.combat as { projectiles?: { stuckBodies?(out: unknown[]): number } } | undefined;
    const n = combat?.projectiles?.stuckBodies?.(this.stuck) ?? 0;
    for (let i = 0; i < n; i++) if (this.stuck[i] === g.e || (g.char && this.stuck[i] === g.char)) return false;
    return true;
  }

  /** The gag over before its warning was said (a busy squad): he can be warned again, and the gag is still to come. */
  private watchGag(): void {
    const g = this.gag;
    const c = g.c;
    if (!c || (c.live && c.serial === g.serial)) return;
    if (c.serial === g.serial && c.said === 0) {
      this.stuckSaid.delete(g.uid);
      this.stuckGag = false;
    }
    g.c = g.e = g.char = null;
    g.uid = -1;
  }

  /** What became of a man who gave up, seen by his own side. */
  private prisoner(what: 'released' | 'lifted' | 'talked' | 'executed', enemy: object, range: number, answer: CommsKind): void {
    const o = this.talk.o;
    const s = soldierOf(enemy);
    if (!o || !this.host || !s) return;
    const a = this.nearest(o, s.e.position, range, 'prisonerSeen', false, s);
    if (!a) return;
    const b = this.talk.mate(a, answer, SHOUT_RANGE, what === 'executed' ? CAST.flat : what === 'released' ? CAST.log : CAST.ask);
    const c = this.talk.open('prisoner', a, b);
    if (!c) return;
    c.subject = what;
    c.dead = snapDead(s, a);
    c.step('a', 'prisonerSeen', { about: 'dead', essential: true, patience: PATIENCE });
    if (b) c.step('b', answer, { personal: true, about: 'dead', patience: PATIENCE });
    // "Took him where?" -> "Up."
    if (what === 'lifted' && b) c.step('a', 'prisonerAnswer', { patience: PATIENCE });
    this.talk.advance(c, this.now);
  }

  /** A player stims in plain view at `at` (the host's own, or a co-op guest's: chatter/notice.ts reads their pose): push him. */
  stim(at: THREE.Vector3): void {
    const o = this.talk.o;
    if (!o || !this.host) return;
    const a = this.nearest(o, at, 40, 'momentSeen', true);
    if (!a) return;
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    flags.stim = true;
    this.talk.comms.say('momentSeen', a, null, { flags });
  }

  /** A co-op player picked back up by a teammate, seen by `a` (chatter/notice.ts tells). */
  revived(a: Soldier): void {
    const b = this.talk.mate(a, 'momentReply', SHOUT_RANGE, CAST.ask);
    const c = this.talk.open('moment', a, b);
    if (!c) return;
    c.subject = 'revived';
    c.step('a', 'momentSeen', { essential: true, patience: PATIENCE });
    if (b) c.step('b', 'momentReply', { personal: true, patience: PATIENCE });
    this.talk.advance(c, this.now);
  }

  private nearest(o: Outpost, at: THREE.Vector3, range: number, kind: CommsKind, sees: boolean, not: Soldier | null = null): Soldier | null {
    let best: Soldier | null = null;
    let near = range * range;
    for (const s of o.soldiers) {
      if (s === not || !s.fighting || !s.e.alive || (sees && !s.sees)) continue;
      const d = s.e.position.distanceToSquared(at);
      if (d < near && this.talk.can(s, kind)) {
        near = d;
        best = s;
      }
    }
    return best;
  }
}
