/**
 * The men who work for the Commander and not for a squad leader. A squad with `directed` set skips its own brain, and everything it
 * does comes from here: go to this post, stay there, do this job. They still see, hear, bleed and break like anyone else, because the
 * whole point of a spotter is that he is a man you can kill.
 *
 * When the rest of the wave is gone the posts are abandoned and they hunt the player as a normal squad, because a wave must never
 * stall on a man sitting in a far corner of the yard.
 *
 * The mortar's men (its crew, the spotter and his guard) have no job while everybody is under a roof, which on the Office is
 * most of a round. Off duty they are an ordinary squad, and they go back to it when somebody has been out in the open a while (`duty`).
 */
import * as THREE from 'three';
import type { PostureName } from '../../characters/animation/postures';
import { HumanoidBone as B } from '../../characters/rig';
import { rand, TAU } from '../../core/math';
import type { AttackDef } from '../brain';
import type { Soldier } from '../outpost/soldier';
import { soldierAttacks } from '../outpost/weapons';
import type { OutpostSquad } from '../outpost/squad';
import type { SquadPlan, UnitKind } from './director';
import type { Commander } from './index';
import type { PropKind } from './props';

const EMPTY_ATTACKS: AttackDef[] = [];

/** Whose job is a fire mission. */
const FIRE_JOBS: ReadonlySet<UnitKind> = new Set<UnitKind>(['mortar', 'spotter']);
/** Seconds everybody has been under a roof before the mortar's men join the fight, and somebody out of it before they are sent back. */
const OFF_DUTY_AFTER = 6;
const ON_DUTY_AFTER = 3;
/** A man this near a player is in a fight, and is not called away from it. Just over `SELF_DEFENCE`. */
const IN_A_FIGHT = 14;

/** Seconds between looks at the job, per man. Staggered, and far slower than a frame: a post does not need a frame. */
const TICK = 0.4;
/** Close enough to the post to call it arrived. */
const AT_POST = 2.2;
/** On his way and not a metre further in this long: something is in it. */
const STUCK_SECONDS = 5;
/** Seconds without sight of the player before an observer finds new ground. */
const OBSERVER_PATIENCE = 7;
/** A man with a job puts it down and picks up his rifle inside this. */
const SELF_DEFENCE = 13;
const SPOTTER_RANGE: readonly [number, number] = [16, 48];
/** The shortest line an observer will settle for, and how long before he looks for one again if there is nothing at all. */
const CLOSEST_LINE = 10;
const LOOK_AGAIN = 2;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** What each job wears. */
const WORN: Partial<Record<UnitKind, PropKind>> = { spotter: 'designator', jammer: 'whip', radio: 'mast', sapper: 'satchel' };

export class Unit {
  kind: UnitKind = 'guard';
  s!: Soldier;
  readonly post = new THREE.Vector3();
  /** A post has been chosen. */
  placed = false;
  arrived = false;
  /** Where he was on his way to it, since when, and when he was last walking there: a man who gets nowhere is sent round. */
  readonly from = new THREE.Vector3();
  fromAt = 0;
  goingAt = -99;
  /** Set while the Commander holds his body in one pose. */
  pose: PostureName | null = null;
  tickAt = 0;
  /** Last time he saw the player. */
  sawAt = 0;
  /** What step of a trick he is on. */
  step = 0;
  /** When that step ends. */
  until = 0;
}

const UNITS = new WeakMap<Soldier, Unit>();
export const unitOf = (s: Soldier): Unit | undefined => UNITS.get(s);

export class Units {
  readonly list: Unit[] = [];
  /** The plan for each directed squad this wave, by its place in the queue. */
  private plans: (SquadPlan | null)[] = [];
  private forming: SquadPlan | null = null;
  private seat = 0;
  private released = false;
  /** The squads out there for the mortar, and how many men each came with. Kept on a map with roofs only. */
  private readonly fireTeams: { squad: OutpostSquad; men: number }[] = [];
  /** Is there anybody for the mortar to fire at? */
  private duty = true;
  private turnedAt = 0;
  private skyAt = 0;

  constructor(private readonly c: Commander) {}

  reset(): void {
    this.list.length = 0;
    this.plans = [];
    this.forming = null;
    this.seat = 0;
    this.released = false;
    this.fireTeams.length = 0;
    this.duty = true;
    this.turnedAt = this.skyAt = 0;
  }

  /** `plans` lines up with the wave's squads: null for a squad that thinks for itself. */
  setPlans(plans: (SquadPlan | null)[]): void {
    this.plans = plans;
    this.forming = null;
    this.released = false;
    this.fireTeams.length = 0;
    // They come in knowing where everybody is, so nobody walks to a post to be called off it.
    if (this.c.roofed) this.duty = this.c.anyoneOut();
  }

  /** The wave loop opened a squad at this place in its queue. */
  onSquadFormed(index: number): void {
    const plan = this.plans[index] ?? null;
    this.forming = plan;
    this.seat = 0;
    if (!plan) return;
    const squad = this.c.o.squads[this.c.o.squads.length - 1]!;
    squad.directed = true;
    if (plan.jobs[0] === 'cloaker') this.c.cloakers.dress();
    if (this.c.roofed && plan.jobs.some(j => FIRE_JOBS.has(j))) this.fireTeams.push({ squad, men: plan.jobs.length });
  }

  /** A man came through the gate. If his squad is directed he has a job. */
  onSpawn(s: Soldier): void {
    const plan = this.forming;
    // A sniper team looks after itself (outpost/sniperTeam.ts).
    if (!plan || !s.squad.directed || s.squad.sniperTeam) return;
    const kind = plan.jobs[this.seat++] ?? 'guard';
    this.enrol(s, kind);
    if (plan.jobs[this.seat] === 'cloaker') this.c.cloakers.dress();
  }

  enrol(s: Soldier, kind: UnitKind): Unit {
    const u = new Unit();
    u.kind = kind;
    u.s = s;
    u.tickAt = this.c.w.now + rand(0.1, TICK);
    u.sawAt = this.c.w.now;
    UNITS.set(s, u);
    this.list.push(u);
    const prop = WORN[kind];
    if (prop) this.c.props.fit(s.e.char, prop);
    // The jammer man, the sappers and the cloakers keep their guns: run into one and he shoots.
    if (kind === 'spotter' || kind === 'radio') s.e.attacks = EMPTY_ATTACKS;
    return u;
  }

  /** A man leaves the list, for any reason. */
  drop(s: Soldier): void {
    const u = UNITS.get(s);
    if (!u) return;
    this.c.jammer.left(u);
    this.c.sappers.left(u);
    this.c.cloakers.left(u);
    UNITS.delete(s);
    const i = this.list.indexOf(u);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** The first man still doing this job. */
  first(kind: UnitKind): Unit | null {
    for (const u of this.list) if (u.kind === kind && u.s.fighting && u.s.e.alive) return u;
    return null;
  }

  count(kind: UnitKind): number {
    let n = 0;
    for (const u of this.list) if (u.kind === kind && u.s.fighting && u.s.e.alive) n++;
    return n;
  }

  /** The man's head. A spotter's line has to leave from something you can aim at. */
  eyeOf(u: Unit, out: THREE.Vector3): THREE.Vector3 {
    const head = u.s.e.char.bones[B.head];
    if (head) head.getWorldPosition(out);
    else out.copy(u.s.e.center);
    return out;
  }

  /** How many men on the field still take orders from their own squad. */
  private regulars(): number {
    let n = 0;
    for (const q of this.c.o.squads) if (!q.directed) n += q.fighters();
    return n;
  }

  update(): void {
    const { c } = this;
    const now = c.w.now;
    const shared = c.o.crowd !== null;
    if (this.fireTeams.length > 0) this.watchSky(now);
    for (let i = this.list.length - 1; i >= 0; i--) {
      // An ambush going off takes several men off this list at once, so the slot may already be empty.
      const u = this.list[i];
      if (!u) continue;
      if (now < u.tickAt) continue;
      u.tickAt = now + TICK;
      if (!u.s.e.alive || !u.s.fighting) {
        this.drop(u.s);
        continue;
      }
      if (this.offDuty(u.s.squad)) continue;
      // Co-op: a man with a job does it about the player he is after (where to watch from, whose back is turned).
      if (shared) c.focus(u.s.e.quarry);
      this.tick(u, now);
    }
    if (shared) c.focus(null);
    if (!this.released && c.o.waves.phase === 'clearing' && this.list.length > 0 && this.regulars() === 0) this.abandonPosts();
  }

  /** One of the mortar's squads, thinking for itself just now. */
  private offDuty(squad: OutpostSquad): boolean {
    return !squad.directed && this.fireTeams.some(t => t.squad === squad);
  }

  /** The mortar's men fight while there is nobody to shell, and go back to it when there is. */
  private watchSky(now: number): void {
    const { c } = this;
    if (now >= this.skyAt) {
      this.skyAt = now + TICK;
      const out = c.mortars.siteReady && c.anyoneOut();
      if (out === this.duty) this.turnedAt = now;
      else if (now - this.turnedAt >= (out ? ON_DUTY_AFTER : OFF_DUTY_AFTER)) {
        this.duty = out;
        this.turnedAt = now;
      }
    }
    for (const t of this.fireTeams) {
      const { squad } = t;
      if (squad.directed === this.duty || squad.arrived < t.men || squad.members.length === 0) continue;
      if (!this.duty) this.joinFight(squad);
      else if (this.free(squad)) this.takeUp(squad);
    }
  }

  private joinFight(squad: OutpostSquad): void {
    squad.directed = false;
    for (const s of squad.members) {
      const u = UNITS.get(s);
      if (!u) continue;
      u.placed = u.arrived = false;
      if (u.step === 1) u.step = 0;
      s.e.attacks = soldierAttacks(s.e.id);
      s.e.thinkAt = 0;
      s.e.behaviourUntil = 0;
    }
  }

  /** All of them still his, on their feet and out of the fight. A squad that took in somebody else's man stays a squad. */
  private free(squad: OutpostSquad): boolean {
    for (const s of squad.members) {
      if (!UNITS.has(s) || !s.fighting || s.state === 'panicked' || s.e.dist < IN_A_FIGHT) return false;
    }
    return true;
  }

  private takeUp(squad: OutpostSquad): void {
    squad.directed = true;
    for (const s of squad.members) {
      const u = UNITS.get(s)!;
      u.sawAt = this.c.w.now;
      if (u.kind === 'spotter') s.e.attacks = EMPTY_ATTACKS;
    }
  }

  /** Nobody is left to hold the line for. Everyone with a post comes looking. */
  private abandonPosts(): void {
    const { c } = this;
    this.released = true;
    c.radio('radio.posts.abandon', null);
    for (const u of [...this.list]) this.stand(u);
  }

  /** Back to being an ordinary man in an ordinary squad. */
  stand(u: Unit): void {
    const s = u.s;
    s.squad.directed = false;
    s.e.attacks = soldierAttacks(s.e.id);
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    u.pose = null;
    this.drop(s);
  }

  private tick(u: Unit, now: number): void {
    const s = u.s;
    if (s.sees) u.sawAt = now;
    switch (u.kind) {
      case 'mortar': this.crew(u); break;
      case 'spotter': this.observe(u, now, OBSERVER_PATIENCE, SPOTTER_RANGE); break;
      case 'jammer': this.c.jammer.tick(u, now); break;
      case 'sapper': this.c.sappers.tick(u, now); break;
      case 'cloaker': this.c.cloakers.tick(u, now); break;
      case 'radio':
      case 'manpads': this.backRoom(u); break;
      case 'guard': this.guard(u); break;
    }
  }

  goTo(u: Unit, urgency: 0 | 1 | 2): void {
    const s = u.s;
    if (s.e.position.distanceTo(u.post) < AT_POST) {
      u.arrived = true;
      return;
    }
    u.arrived = false;
    const now = this.c.w.now;
    if (now - u.goingAt > 1 || u.from.distanceToSquared(s.e.position) > 1) {
      u.from.copy(s.e.position);
      u.fromAt = now;
    } else if (now - u.fromAt > STUCK_SECONDS) {
      u.fromAt = now;
      this.c.o.shunAhead(s);
      // A watcher has the whole map to watch from: somewhere he can get to.
      if (u.kind === 'spotter' || u.kind === 'sniper') u.placed = false;
    }
    u.goingAt = now;
    if (s.task === 'move' || s.hasOrder) return;
    this.c.o.order(s, u.post, null, urgency, 0);
  }

  private crew(u: Unit): void {
    const { mortars } = this.c;
    if (!mortars.siteReady) return;
    if (!u.placed) {
      const a = rand(0, TAU);
      u.post.set(mortars.site.x + Math.sin(a) * 1.5, mortars.site.y, mortars.site.z + Math.cos(a) * 1.5);
      u.placed = true;
    }
    this.goTo(u, 1);
  }

  /** Wants a line on the player from a long way off, from somewhere the player is not looking. */
  private observe(u: Unit, now: number, patience: number, range: readonly [number, number]): void {
    const { c } = this;
    const s = u.s;
    const close = s.e.dist < SELF_DEFENCE;
    if (u.kind === 'spotter') s.e.attacks = close ? soldierAttacks(s.e.id) : EMPTY_ATTACKS;
    if (close) return;
    if (!u.placed || (u.arrived && !s.sees && now - u.sawAt > patience)) {
      // A close line beats none. The far band is what he wants, and the near one is what a room full of walls may leave him.
      if (c.posts.overwatch(c.w.player.position, range[0], range[1], c.highGround, _a) || c.posts.overwatch(c.w.player.position, CLOSEST_LINE, range[0], true, _a)) {
        u.post.copy(_a);
        u.placed = true;
        u.arrived = false;
        u.sawAt = now;
      } else u.tickAt = now + LOOK_AGAIN;
    }
    if (u.placed) this.goTo(u, 2);
  }

  /** Somewhere a long walk from the player, inside the building, so finding him is a decision. */
  private backRoom(u: Unit): void {
    const { c } = this;
    if (!u.placed) {
      if (!c.posts.farRoom(u.kind === 'manpads' ? 18 : 30, _a)) return;
      u.post.copy(_a);
      u.placed = true;
    }
    this.goTo(u, 1);
  }

  private guard(u: Unit): void {
    const lead = u.s.squad.members[0];
    if (!lead || lead === u.s) return;
    const boss = unitOf(lead);
    if (!boss?.placed) return;
    const a = rand(0, TAU);
    if (!u.placed || u.post.distanceTo(boss.post) > 6) {
      _a.set(boss.post.x + Math.sin(a) * 2.6, boss.post.y, boss.post.z + Math.cos(a) * 2.6);
      if (this.c.w.ctx.world.nav.nearest(_a, 3, _b)) {
        u.post.copy(_b);
        u.placed = true;
      }
    }
    if (u.placed) this.goTo(u, 1);
  }
}
