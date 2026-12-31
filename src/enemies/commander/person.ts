/**
 * The end of a run. The Commander stops talking to the player and comes down himself, in the green exosuit he fights the first mission in
 * (campaign/outpost/commanderBoss.ts: shield, minigun, back mortars, a weak spot behind, three phases). Here he walks the map it is
 * played on instead of the mission's roof (campaign/outpost/bossGround.ts). Beaten, he is thrown clear and begs, and dies as any man does.
 *
 * A mission may still stage him the old way, in the Juggernaut's armour with a cap on (`stage`).
 */
import * as THREE from 'three';
import { MISSION_ID } from '../../campaign/select';
import { CommanderBoss, COMMANDER_BOSS_CONFIG, type BossFoe } from '../../campaign/outpost/commanderBoss';
import { MapGround, type MapNav } from '../../campaign/outpost/bossGround';
import { ACTIVE } from '../../contracts/select';
import { CG } from '../../core/contracts';
import { isGuest } from '../../core/coop';
import { chance, pick } from '../../core/math';
import type { OvertimeBossHud } from '../../ui/state';
import { swapEnemyArchetype } from '../outpost/overtime/models';
import { pose, soldierOf } from '../outpost/soldier';
import type { Behaviour } from '../brain';
import { JUGGERNAUT_ATTACKS, JUGGERNAUT_BEHAVIOURS, type Juggernaut } from '../bosses';
import { ENEMIES } from '../data';
import type { Enemy } from '../Enemy';
import type { Commander } from './index';
import { ACCEPT_BREAK_SECONDS } from '../outpost/overtime/plan';

/** Seconds into the last wave. The men go first, which is the kind of commander he is. */
const ENTRY_DELAY = 26;
/** His body in the suit, for one player. More of it for each friend. */
const EXO_HEALTH = COMMANDER_BOSS_CONFIG.maxHealth * 1.25;
const EXO_FRIEND = 0.6;
/** Seconds between things he shouts in the suit, and the share of health under which he starts to beg. */
const SHOUT_GAP = 11;
const BEGS_UNDER = 0.22;
/** Men of his this near count as "right there". */
const THERE = 16;
const BEGGING = ['everything', 'command', 'officer', 'valuable', 'outpost', 'orders'] as const;
/** Share of health at which he has something new to say (the staged fight). */
const BARK_AT = [0.8, 0.6, 0.4, 0.2];
const HURT = ['cmd.boss.stores', 'cmd.boss.language', 'cmd.beg.officer', 'cmd.beg.surrender'];
const SHELL_EVERY = 16;
const SHELLS = 5;
/** Men left standing when he stops waiting. */
const HOLD_OUT = 2;
/** Seconds from the smoke going up to him being gone from under it. */
const SMOKE_COVER = 1.4;
const SMOKE_PUFFS = 7;
/** Seconds from him reaching the roof to the first shells on it, which is about how long the player takes to follow him up. */
const ROOF_SHELLS_AFTER = 14;
/** Higher than this over the player's head is sky. */
const OPEN_SKY = 40;
/** Share of him one hit can take in a staged fight. The swarm's 5% is 20 autocannon rounds, and a bot with the mission's kit had him dead in 16 s. */
const STAGED_MAX_HIT = 0.025;

/** Guns with barrels that go round: "okay, you have a minigun". */
const MINIGUNS: ReadonlySet<string> = new Set(['buzzsaw']);
const _d = new THREE.Vector3();
const _gate = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const STAND: Behaviour = {
  name: 'stand',
  score: () => 0.6,
  enter(e) {
    e.mode = 'hold';
    e.face = 'player';
  },
};

export class Person {
  body: Enemy | null = null;
  /** He has been killed. */
  dead = false;
  private dueAt = -1;
  private barks = 0;
  private shellAt = 0;
  /** The suit, built once and kept for the next run. */
  exo: CommanderBoss | null = null;
  /** He is out of it, on his knees: the man to kill. */
  private pilotUid = -1;
  private shoutAt = 0;
  /** Takes the marker off him. */
  private unmark: (() => void) | null = null;
  private readonly said = new Set<string>();
  /** A mission's mark for him. Null drops him from the sky. */
  private stagedAt: THREE.Vector3 | null = null;
  private fallTo: THREE.Vector3 | null = null;
  private fallAt = 0;
  /**
   * Overtime was accepted (ui/commander/overtime.ts), or a dev jump began in it. Until then, after his death, the break after his
   * round is held: round 11 may only ever start as Overtime, never the old way, built by him, while the handover is read, the
   * form is up, after a clock-out, or in co-op's no-answer clock-out. This is the host's world, so it holds on every screen.
   */
  private overtime = false;

  constructor(private readonly c: Commander) {
    // A test's stand-in Commander may have no world to listen to; the game's always has.
    const events = c.w?.ctx?.events;
    events?.on('overtime:choice', e => { if (e.answer === 'accept') this.overtime = true; });
    events?.on('overtime:entered', () => { this.overtime = true; });
  }

  reset(): void {
    this.body = null;
    this.dead = false;
    this.dueAt = -1;
    this.barks = 0;
    this.shellAt = 0;
    this.stagedAt = null;
    this.fallTo = null;
    this.overtime = false;
    this.exo?.hide();
    this.unmark?.();
    this.unmark = null;
    this.pilotUid = -1;
    this.shoutAt = 0;
    this.said.clear();
  }

  /** Called as the last wave starts. Outpost Defense and Rooftop have no Commander final wave, so he never comes down there. */
  arm(): void {
    if (this.body || this.dead || ACTIVE.def.economy || ACTIVE.def.noCommander) return;
    this.dueAt = this.c.w.now + ENTRY_DELAY;
    this.prepare();
  }

  /** Builds the suit and has its shaders ready, in the break before he is needed: it is a big model to meet for the first time in a fight. */
  prepare(): void {
    const { ctx } = this.c.w;
    if (this.exo || !this.c.manager?.vehicles || MISSION_ID !== null) return;
    void ctx.characters?.load?.(['outpost_commander', 'trooper'] as never)?.catch?.(() => {});
    const { physics, world } = ctx;
    this.exo = new CommanderBoss(ctx, this.c.manager.vehicles, {
      onPhaseChange: phase => { if (phase === 2) this.shout('cmd.boss.stores', true); },
      onPilotLanded: at => this.landed(at),
    }, {
      ground: new MapGround(world.nav as unknown as MapNav, this.c.o.routes, at => this.c.open(at)),
      foes: () => this.foes(),
      maxHealth: EXO_HEALTH * (1 + EXO_FRIEND * Math.max(0, this.foes().length - 1)),
      blocked: (a, b) => {
        _d.subVectors(b, a);
        const far = _d.length();
        // His own armour is world too, and the look starts inside it: without `owns` he is blind, and only ever calls mortars.
        return far > 0.5 && physics.raycast(a, _d.multiplyScalar(1 / far), far - 0.3, CG.World, c => !this.exo?.owns(c)) !== null;
      },
    });
    this.exo.warmModels();
  }

  private foes(): readonly BossFoe[] {
    const crowd = this.c.o.crowd?.players();
    return crowd ? crowd.map(p => p.player) : [this.c.w.ctx.player];
  }

  /** Straight in, for tests. */
  summon(): void {
    if (ACTIVE.def.noCommander) return;
    this.dueAt = this.c.w.now;
  }

  /** A mission has him standing there already, behind his own glass. */
  stage(at: THREE.Vector3): void {
    if (ACTIVE.def.noCommander) return;
    this.stagedAt = at;
    this.summon();
  }

  /** He walks out of his own fight, under smoke, and the next the player sees of him is up here. */
  fallBack(to: THREE.Vector3): void {
    const e = this.body;
    if (!e) return;
    const { fx, audio } = this.c.w.ctx;
    this.fallTo = to;
    this.fallAt = this.c.w.now + SMOKE_COVER;
    for (let i = 0; i < SMOKE_PUFFS; i++) fx.smoke(e.center, 0x9aa2aa, 2.6, 2.4);
    audio.play('steam_burst', { position: e.center });
  }

  get pending(): boolean {
    return !ACTIVE.def.noCommander && (this.dueAt >= 0 || this.fighting);
  }

  /** He is in the suit, or on his knees beside it. */
  get fighting(): boolean {
    return !this.dead && !!this.exo && this.exo.stage !== 'hidden';
  }

  /** The man on his knees, by uid, or -1. */
  get pilot(): number {
    return this.pilotUid;
  }

  /** The bar at the top of the screen while he is in the suit. */
  hud(): OvertimeBossHud | null {
    const h = this.exo?.hudState;
    if (!h?.visible || this.dead) return null;
    this.bar.health = h.health;
    this.bar.maxHealth = h.maxHealth;
    const [shield, mortars, vents] = this.bar.pips;
    shield!.health = h.shieldHealth;
    shield!.maxHealth = h.shieldMaxHealth;
    shield!.broken = h.shieldState === 'sheared';
    mortars!.health = h.mortarActive ? 0.5 : 1;
    vents!.health = h.reactorHot ? 0.5 : 1;
    return this.bar;
  }
  private readonly bar = {
    id: 'commander-exo', name: 'The Commander', health: 1, maxHealth: 1,
    pips: [
      { id: 'shield', label: 'SHIELD', health: 1, maxHealth: 1, broken: false },
      { id: 'mortars', label: 'MORTARS', health: 1, maxHealth: 1, broken: false },
      { id: 'vents', label: 'REAR VENTS', health: 1, maxHealth: 1, broken: false },
    ],
  };

  private shout(id: string, force = false): void {
    const { now } = this.c.w;
    if (this.said.has(id) || (!force && now < this.shoutAt)) return;
    this.said.add(id);
    this.shoutAt = now + SHOUT_GAP;
    this.c.bark(id);
  }

  private fight(now: number): void {
    const exo = this.exo!;
    exo.update(this.c.w.ctx.time.dt);
    if (this.pilotUid >= 0) return;
    const h = exo.health / exo.maxHealth;
    const { attack } = exo;
    if (h < BEGS_UNDER && exo.alive) {
      const near = this.c.o.soldiers.some(s => s.fighting && s.e.position.distanceTo(exo.position) < THERE);
      const left = BEGGING.filter(k => !this.said.has(`cmd.beg.${k}`));
      if (near && chance(0.5)) this.shout('cmd.beg.them');
      else if (left.length > 0) this.shout(`cmd.beg.${pick(left)}`);
    } else if (now >= this.shoutAt) {
      if (attack === 'shockwave_stomp') this.shout('cmd.boss.step');
      else if (attack === 'minigun_burst') this.shout(this.said.has('cmd.boss.minigun') || this.said.has('cmd.boss.minigunTwo') ? 'cmd.boss.language' : MINIGUNS.has(this.c.w.ctx.weapons.current) ? 'cmd.boss.minigunTwo' : 'cmd.boss.minigun');
    }
  }

  /** Thrown clear of it: the man himself, on his knees, for whoever wants him. False while there is no room for one more body. */
  private landed(at: THREE.Vector3): boolean {
    const { manager, o, w } = this.c;
    // A co-op guest's copy: the man is the host's, and comes as every enemy does (net/world/commanderExo.ts).
    if (isGuest(w.ctx)) return true;
    const e = manager.spawn('trooper', at);
    if (!e) return false;
    const s = soldierOf(e)!;
    const model = w.ctx.characters.has?.('outpost_commander' as never) ? 'outpost_commander' : 'ot_officer';
    if (!swapEnemyArchetype(e, w.ctx, model, { clearPlates: true })) {
      for (const plate of e.plates) plate.mesh.visible = false;
      e.plates.length = 0;
    }
    e.armor = 0;
    e.health = 1;
    e.yaw = Math.atan2(w.player.position.x - at.x, w.player.position.z - at.z);
    s.silent = true;
    s.noLastStand = true;
    o.collapse(s, 'flee');
    // A normal cornered soldier eventually stands up and runs away. He has nowhere to go.
    e.behaviours = [];
    e.mode = 'hold';
    e.face = 'player';
    s.corner = 'cower';
    pose(e, 'cower');
    // He lands already folded up: no blend from the pool's standing pose (as in the mission, campaign/outpost/director.ts).
    e.char.root.rotation.y = e.yaw;
    e.char.anim.update(0.24, 0);
    this.unmark?.();
    this.unmark = w.ctx.hud.follow(e.center, 'COMMANDER', '#ffb448');
    this.pilotUid = e.uid;
    this.body = e;
    this.shout('cmd.beg.surrender', true);
    return true;
  }

  update(): void {
    if (ACTIVE.def.noCommander) return;
    const { c } = this;
    const { w } = c;
    const now = w.now;
    if (this.dead) this.holdBreak();
    // He does not wait for the last man to die. He has that much pride left.
    if (this.dueAt >= 0 && (now >= this.dueAt || (c.o.waves.phase === 'clearing' && c.o.hostile <= HOLD_OUT))) this.arrive();
    if (this.exo && this.exo.stage !== 'hidden') this.fight(now);
    const e = this.body;
    if (!e) return;
    if (!e.alive || (this.pilotUid >= 0 && e.uid !== this.pilotUid)) {
      this.unmark?.();
      this.unmark = null;
      // His last words wait for the end of an execution.
      if (c.o.executions?.active) return;
      this.fall();
      return;
    }
    if (this.pilotUid >= 0) return;
    if (this.fallTo && now >= this.fallAt) {
      e.position.copy(this.fallTo);
      e.groundY = this.fallTo.y;
      e.velocity.set(0, 0, 0);
      this.fallTo = null;
      this.shellAt = now + ROOF_SHELLS_AFTER;
    }
    const share = e.health / e.maxHealth;
    if (this.barks < BARK_AT.length && share < BARK_AT[this.barks]!) {
      c.bark(HURT[this.barks]!);
      this.barks++;
    }
    if (now >= this.shellAt) {
      this.shellAt = now + SHELL_EVERY;
      // On the player, with the suit standing in it. He has stopped caring which of them it hits. A shell cannot find anyone under a roof.
      const staged = this.stagedAt !== null;
      // Co-op: on the player he is fighting.
      c.focus(e.quarry);
      const clear = !staged || !w.ctx.physics.raycast(w.player.eye, UP, OPEN_SKY);
      if (clear && c.mortars.call(w.player.position, 'mortar', SHELLS, !staged)) c.bark('cmd.boss.step');
      c.focus(null);
    }
  }

  /** After his death, the break never runs out until Overtime is accepted (see `overtime`). A mission ends on its own. */
  private holdBreak(): void {
    const waves = this.c.o.waves;
    if (this.overtime || MISSION_ID !== null || waves.phase !== 'intermission') return;
    if (waves.nextWaveIn < ACCEPT_BREAK_SECONDS) waves.nextWaveIn = ACCEPT_BREAK_SECONDS;
  }

  private arrive(): void {
    const { c } = this;
    const { manager, w } = c;
    this.dueAt = -1;
    if (!this.stagedAt) {
      this.prepare();
      if (this.exo && c.farGate(_gate)) {
        this.exo.startAt(_gate);
        this.shoutAt = w.now + 4;
        w.ctx.audio.play('boss_alarm');
        w.ctx.events.emit('commander:person', { arrived: true });
        return;
      }
      // No way in just now: he is late, never somebody else. The Juggernaut in a cap is only for a mission that stages him.
      if (MISSION_ID === null) {
        this.dueAt = w.now + 2;
        return;
      }
    }
    const e = this.stagedAt ? manager.spawn('juggernaut', this.stagedAt) : manager.spawnBoss('juggernaut');
    if (!e) {
      this.dueAt = w.now + 2;
      return;
    }
    this.body = e;
    if (this.stagedAt) this.plant(e);
    c.props.fit(e.char, 'cap');
    // A staged fight opens under a roof, and shells cannot reach him until he has gone up to the open.
    this.shellAt = this.stagedAt ? Infinity : w.now + SHELL_EVERY;
    w.ctx.audio.play('boss_alarm');
    w.ctx.events.emit('commander:person', { arrived: true });
    c.bark('cmd.boss.suit');
  }

  /**
   * A staged fight has a room and a roof to happen in. A swarm boss runs a flow field down whatever levels it likes, a charge runs
   * straight over a rail or a waist-high parapet, and a slam's leap lands on the deck above a four-metre ceiling. So he stands, in a suit
   * too big for him, and brings the machine gun the men on the wall carry, because all his own reach was in the charge.
   */
  private plant(e: Enemy): void {
    (e.boss as Juggernaut).maxHit = STAGED_MAX_HIT;
    e.behaviours = [STAND, ...JUGGERNAUT_BEHAVIOURS.filter(b => b.name !== 'bossAdvance')];
    e.attacks = [...JUGGERNAUT_ATTACKS.filter(a => a.name !== 'charge' && a.name !== 'slam'), ...ENEMIES.brute.attacks.filter(a => a.name === 'minigun')];
  }

  private fall(): void {
    const { c } = this;
    this.body = null;
    this.dead = true;
    c.w.ctx.events.emit('commander:person', { arrived: false });
    // With him gone nobody is left to tell them to stay. Every man still standing breaks.
    for (const s of c.o.soldiers) if (s.fighting) c.o.breakNerve(s);
    c.w.ctx.events.emit('commander:fulfilled', {});
  }
}
