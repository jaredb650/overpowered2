/**
 * What the garrison does about a man on fire besides watching him burn (docs/notes/outpost.md, "The fire drill"). Host only.
 *
 *   water    A burning man may keep his head enough to run for water: a sprinkler that is raining, a holed pipe, the fountain, whose
 *            basin he throws himself into. `WATER` of them think of it when there is some near; the rest run about screaming as they
 *            always did, and one who did not may still see a sprinkler start and try again. Never white phosphorus or thermite.
 *   foam     A mate may run to the nearest extinguisher on a wall, take it off its hook, run to the burning man, who stops for
 *            him, and spray him down. The can has `CHARGES` in it: he sees to the next one alight before he throws it away. Shot
 *            off the wall first, there is none to take.
 *   after    How long he burned says what is left of him (EnemyManager `putOut`): put out soon he picks himself up and fights on.
 *
 * The water itself is world/water.ts: nothing here puts a fire out, it only gets the man, or the powder, to the place.
 * The Elites have their own drill (elite/survivalFire.ts) and leave the wall's extinguishers alone.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import { chance, rand } from '../../core/math';
import type { Breakables } from '../../world/breakables';
import type { WaterSource } from '../../world/water';
import type { AiWorld } from '../aiWorld';
import { shout } from '../attacks';
import { finishAttack, type Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import { quenchable } from '../slowBurn';
import { foamAim, foamHiss } from './elite/survivalFx';
import { holdNozzle, stowNozzle } from './elite/survivalKit';
import { heldStill, sprayPose } from './elite/survivalStunts';
import { FOAM } from './elite/survivalPlan';
import { pose, soldierOf, type Soldier } from './soldier';

/** Chance a burning man with water near thinks of it, the chance at each look after that, and how many looks he takes. */
export const WATER = 0.35;
const WATER_AGAIN = 0.12;
const LOOKS = 4;
/** Metres he will run for it. */
export const WATER_REACH = 26;
/** Chance the mates of a burning man go for an extinguisher when they could. */
export const HELP = 0.7;
/** Metres in all, to the wall and on to the man, that is still worth it, and the men doing it at once. */
export const HELP_REACH = 26;
const HELPERS = 2;
export const CHARGES = 3;
/** Seconds one may take over it before he gives it up. */
const TOO_LONG = 11;
const LOOK_EVERY = 0.25;

interface Plight {
  since: number;
  lookAt: number;
  looks: number;
  goal: WaterSource | null;
  dived: boolean;
  asked: boolean;
  helper: Soldier | null;
}

interface Carry {
  /** The extinguisher on the wall. */
  id: number;
  victim: Soldier;
  stage: 'fetch' | 'run' | 'spray';
  at: number;
  began: number;
  routed: number;
  charges: number;
  foam: WaterSource | null;
}

const plights = new WeakMap<Soldier, Plight>();
const carries = new WeakMap<Soldier, Carry>();
const _to = new THREE.Vector3(), _mouth = new THREE.Vector3(), _v = new THREE.Vector3(), _h = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** The can at his hip while he has one. Built once a body. */
const cans = new WeakMap<CharacterInstance, THREE.Mesh>();
let shape: THREE.BufferGeometry | null = null;
let red: THREE.Material | null = null;
export function wearCan(ctx: Ctx, char: CharacterInstance, on: boolean): void {
  let m = cans.get(char);
  if (!on) { if (m) m.visible = false; return; }
  if (!char.bones?.[B.hips] || !char.attachProp) return;
  if (!m) {
    shape ??= new THREE.LatheGeometry([[0, -0.26], [0.078, -0.25], [0.084, -0.23], [0.084, 0.13], [0.066, 0.2], [0.026, 0.23], [0.026, 0.28], [0.05, 0.285], [0.05, 0.305], [0, 0.31]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
    red ??= new THREE.MeshStandardMaterial({ color: 0xa31212, roughness: 0.38, metalness: 0.25 });
    m = new THREE.Mesh(shape, red);
    m.castShadow = true;
    m.position.set(0.24, -0.06, 0.02);
    m.rotation.z = -0.12;
    cans.set(char, m);
  }
  if (m.parent !== char.bones[B.hips]) char.attachProp(B.hips, m, true);
  m.visible = true;
}

/** What the drill needs of the Outpost. */
export interface DrillHost {
  readonly w: AiWorld;
  readonly soldiers: readonly Soldier[];
  routeTo(s: Soldier, to: THREE.Vector3): boolean;
  mayHelp(s: Soldier): boolean;
  dive(e: Enemy): void;
}

export class FireDrill {
  /** For the probes and the tests. */
  readonly stats = { water: 0, dives: 0, sent: 0, taken: 0, sprayed: 0, saved: 0 };
  private at = 0;
  private readonly carriers: Soldier[] = [];

  constructor(private readonly host: DrillHost) {}

  private get props(): Breakables | undefined {
    return (this.host.w.ctx.world?.objects as { props?: Breakables } | undefined)?.props;
  }

  reset(): void {
    this.at = 0;
    for (const s of [...this.carriers]) this.end(s);
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  /** He has an extinguisher to fetch or in his hands: no order reaches him. */
  busy(s: Soldier): boolean {
    return carries.has(s);
  }

  /** Every man spraying now, for the co-op wire (net/world/elite.ts): who, whom, and seconds into it. */
  eachSpray(take: (s: Soldier, victim: Soldier, t: number) => void): void {
    for (const s of this.carriers) {
      const c = carries.get(s);
      if (c?.stage === 'spray' && s.e.alive) take(s, c.victim, this.host.w.now - c.at);
    }
  }

  update(now: number): void {
    for (let i = this.carriers.length - 1; i >= 0; i--) {
      const s = this.carriers[i]!, c = carries.get(s);
      if (!c || !s.e.alive || !s.fighting || s.e.downed || s.e.burning > 0 || s.e.maim.arms === 0 || s.e.maim.legs < 2 || now - c.began > TOO_LONG * (CHARGES + 1 - c.charges)) this.end(s);
    }
    if (now < this.at) return;
    this.at = now + LOOK_EVERY;
    const { soldiers } = this.host, wet = this.host.w.ctx.world?.objects?.wet;
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i]!, e = s.e;
      if (e.burning <= 0 || !e.alive) {
        const was = plights.get(s);
        if (was) {
          if (e.alive && !e.burnSurvivor) this.stats.saved++;
          plights.delete(s);
        }
        continue;
      }
      if (s.elite || !quenchable(e)) { plights.delete(s); continue; }
      let p = plights.get(s);
      // A moment of nothing but fire first.
      if (!p) plights.set(s, p = { since: now, lookAt: now + rand(0.5, 1.5), looks: 0, goal: null, dived: false, asked: false, helper: null });
      if (p.goal && (p.goal.until <= 0 || !wet?.sources.includes(p.goal))) p.goal = null;
      if (wet && !p.goal && now >= p.lookAt && p.looks < LOOKS && e.maim.legs === 2 && !e.downed) {
        p.lookAt = now + rand(1.6, 2.6);
        const near = wet.nearest(e.position, WATER_REACH, e.def.speed);
        if (near && chance(p.looks++ ? WATER_AGAIN : WATER) && this.host.routeTo(s, this.spot(near, e.position))) {
          p.goal = near;
          this.stats.water++;
          // He has a better idea than rolling on the carpet.
          e.burnRollAt = Infinity;
          e.thinkAt = 0;
        }
      }
      if (!p.goal && !p.asked && !p.helper && now - p.since > 0.5 && this.carriers.length < HELPERS) this.send(s, p, now);
    }
  }

  /** Where in it he makes for: the middle of a sprinkler's rain, the near side of a pool. */
  private spot(at: WaterSource, from: THREE.Vector3): THREE.Vector3 {
    _to.copy(at.at);
    if (at.kind === 'pool') _to.add(_v.subVectors(from, at.at).setY(0).normalize().multiplyScalar(at.radius * 0.62));
    _to.y += 0.1;
    return _to;
  }

  /** Whoever is nearest to an extinguisher and to him, if anyone may go. */
  private send(victim: Soldier, p: Plight, now: number): void {
    const { props } = this;
    if (!props) return;
    let best: Soldier | null = null, id = -1, least = HELP_REACH;
    const spoken = (n: number): boolean => this.carriers.some(o => carries.get(o)?.stage === 'fetch' && carries.get(o)?.id === n);
    for (const s of this.host.soldiers) {
      const from = s.e.position, to = victim.e.position;
      if (s === victim || this.busy(s) || s.e.burning > 0 || Math.abs(from.y - to.y) > 1.6 || from.distanceTo(to) > HELP_REACH * 0.7 || !this.host.mayHelp(s)) continue;
      const n = props.extinguisherNear(from, 15, spoken);
      if (n < 0) continue;
      const at = props.props[n]!.p, d = Math.hypot(at.x - from.x, at.z - from.z) + Math.hypot(at.x - to.x, at.z - to.z);
      if (d < least) { least = d; best = s; id = n; }
    }
    // Nobody yet: he looks again next time. Somebody could, and thought better of it: that is his answer.
    if (!best) return;
    p.asked = true;
    if (!chance(HELP)) return;
    this.start(best, victim, id, now);
  }

  /** Sends `s` for extinguisher `id` to put `victim` out. */
  start(s: Soldier, victim: Soldier, id: number, now = this.host.w.now): boolean {
    const at = this.props?.props[id]?.p;
    if (!at) return false;
    s.cancelOrder();
    s.leaveCover();
    s.task = 'hold';
    if (s.e.attack) finishAttack(s.e, this.host.w, true);
    _to.copy(at);
    // He stands in front of it, not in the wall.
    _to.add(_v.set(0, 0, 0.55).applyQuaternion(this.props!.props[id]!.q)).y -= 0.95;
    if (!this.host.w.ctx.world.nav.nearest(_to, 2, _to) || !this.host.routeTo(s, _to)) return false;
    carries.set(s, { id, victim, stage: 'fetch', at: now, began: now, routed: now, charges: CHARGES, foam: null });
    this.carriers.push(s);
    const p = plights.get(victim);
    if (p) p.helper = s;
    this.stats.sent++;
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    return true;
  }

  /** Done, dead, or given up: what he holds goes on the floor. */
  end(s: Soldier): void {
    const c = carries.get(s), i = this.carriers.indexOf(s);
    if (i >= 0) this.carriers.splice(i, 1);
    if (!c) return;
    carries.delete(s);
    const p = plights.get(c.victim);
    if (p?.helper === s) p.helper = null;
    stowNozzle(s.e.char);
    wearCan(this.host.w.ctx, s.e.char, false);
    if (c.stage !== 'fetch') {
      _v.copy(s.e.position).setY(s.e.position.y + 0.8);
      _to.set(Math.cos(s.e.yaw) * 1.4, 0.8, -Math.sin(s.e.yaw) * 1.4);
      this.props?.debris.throw('steelDark', _v, _q.setFromAxisAngle(_h.set(1, 0, 0), 0.6), _h.set(0.08, 0.25, 0.08), _to, 25, [0.36, 0.005, 0.005]);
      this.host.w.ctx.audio.play('metal_clang', { position: _v, volume: 0.45, pitch: 1.3, pitchJitter: 0.1 });
    }
    if (s.e.alive && s.fighting) {
      pose(s.e, 'stand');
      s.e.mode = 'hold';
    }
    s.route.clear();
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    s.squad.thinkAt = Math.min(s.squad.thinkAt, this.host.w.now + 0.2);
  }

  // ---- what the behaviours ask --------------------------------------------------------------------------------

  goal(s: Soldier): WaterSource | null {
    return s.e.burning > 0 ? plights.get(s)?.goal ?? null : null;
  }

  /** A mate is on him with the nozzle, or all but: he stops for it. */
  helped(s: Soldier): Soldier | null {
    const by = s.e.burning > 0 ? plights.get(s)?.helper : null, c = by && carries.get(by);
    return c && c.stage !== 'fetch' && (c.stage === 'spray' || by.e.position.distanceToSquared(s.e.position) < 30) ? by : null;
  }

  /** One frame of a man running for water. */
  toWater(e: Enemy, s: Soldier, walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): void {
    const p = plights.get(s), goal = p?.goal;
    if (!p || !goal) return;
    const d = Math.hypot(goal.at.x - e.position.x, goal.at.z - e.position.z);
    if (goal.kind === 'pool' && d < goal.radius - 0.35 && !p.dived) {
      p.dived = true;
      this.stats.dives++;
      const { fx, audio } = this.host.w.ctx;
      _v.copy(e.position).setY(goal.top);
      fx.splash?.(_v, _to.set(Math.sin(e.yaw) * 1.5, 1.5, Math.cos(e.yaw) * 1.5), 9);
      audio.play('water_burst', { position: _v, pitch: 0.85, pitchJitter: 0.06 });
      this.host.dive(e);
      return;
    }
    if (d < Math.min(0.9, goal.radius * 0.4) || walk(e, s, this.host.w)) {
      // Under it. Beating at himself until it is out; if he never got there he runs on as before.
      if (d > goal.radius) { p.goal = null; return; }
      e.mode = 'hold';
    } else e.mode = 'point';
  }

  /** One frame of a man with an extinguisher on his mind. */
  carry(e: Enemy, s: Soldier, walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): void {
    const c = carries.get(s);
    if (!c) return;
    const { ctx, now } = this.host.w, target = c.victim.e;
    if (c.stage === 'fetch') {
      const prop = this.props?.props[c.id];
      // Shot off the wall, or the man it was for is past it.
      if (!prop?.alive || (!target.alive || target.burning <= 0)) return this.end(s);
      e.mode = 'point';
      const near = Math.hypot(prop.p.x - e.position.x, prop.p.z - e.position.z);
      if (near > 1.15 && !walk(e, s, this.host.w)) return;
      if (near > 1.9 || !this.props!.take(c.id)) return this.end(s);
      wearCan(ctx, e.char, true);
      this.stats.taken++;
      c.stage = 'run';
      c.at = now;
      c.routed = 0;
      return;
    }
    if (c.stage === 'run') {
      if (!target.alive || target.burning <= 0 || !quenchable(target)) return this.next(s, c);
      const d = e.position.distanceTo(target.position);
      if (d < FOAM.reach + 0.8 && this.host.w.director.clearLine(e.center, target.center)) {
        c.stage = 'spray';
        c.at = now;
        e.mode = 'hold';
        e.face = 'lock';
        return;
      }
      // A new way only when the man has run well off from where this one leads, or it has been walked: a route begun again
      // several times a second goes nowhere.
      if (c.routed === 0 || (now - c.routed > 0.5 && s.dest.distanceToSquared(target.position) > 9)) {
        c.routed = now;
        if (!this.host.routeTo(s, target.position)) return this.end(s);
      }
      e.mode = 'point';
      e.face = 'move';
      if (walk(e, s, this.host.w)) c.routed = 0;
      return;
    }
    const t = now - c.at;
    e.mode = 'hold';
    e.face = 'lock';
    e.yaw = Math.atan2(target.position.x - e.position.x, target.position.z - e.position.z);
    sprayPose(e, t, FOAM.up, FOAM.jet, FOAM.off);
    if (t >= FOAM.up && t < FOAM.off + 0.1) {
      foamAim(target.center, t, _to);
      holdNozzle(ctx, e.char, _to, _mouth);
      if (t >= FOAM.jet) {
        ctx.fx.foam?.(_mouth, _to);
        if (!c.foam) {
          // The powder lies about him a moment, and does the rest: him, and the floor he stands on.
          c.foam = ctx.world?.objects?.wet?.add('foam', target.center, 1.7, 2.2) ?? null;
          c.charges--;
          this.stats.sprayed++;
          foamHiss(ctx, _mouth);
        }
        c.foam?.at.set(target.position.x, target.position.y, target.position.z);
      }
    }
    if (t >= FOAM.end) this.next(s, c);
  }

  /** Another man alight in reach and something left in the can: on to him. */
  private next(s: Soldier, c: Carry): void {
    stowNozzle(s.e.char);
    const was = plights.get(c.victim);
    if (was?.helper === s) was.helper = null;
    let best: Soldier | null = null, least = 12;
    if (c.charges > 0) for (const o of this.host.soldiers) {
      const p = plights.get(o), d = o.e.position.distanceTo(s.e.position);
      if (!p || p.helper || o.e.burning <= 0 || !quenchable(o.e) || d >= least) continue;
      least = d;
      best = o;
    }
    if (!best) return this.end(s);
    plights.get(best)!.helper = s;
    c.victim = best;
    c.stage = 'run';
    c.at = this.host.w.now;
    c.routed = 0;
    c.foam = null;
  }
}

/** The three behaviours it adds to a soldier's (outpost/behaviours.ts, whose `walk` follows a route). */
export function fireBehaviours(walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): Behaviour[] {
  const drill = (w: AiWorld): FireDrill | undefined => w.enemies.outpost?.fireDrill;
  return [
    {
      name: 'heldForFoam',
      score: (e, w) => { const s = soldierOf(e); return s && e.burning > 0 && drill(w)?.helped(s) ? 4.4 : 0; },
      enter(e) { e.mode = 'hold'; e.face = 'lock'; },
      frame(e, w) {
        const by = drill(w)?.helped(soldierOf(e)!);
        if (!by) return;
        e.yaw = Math.atan2(by.e.position.x - e.position.x, by.e.position.z - e.position.z);
        heldStill(e);
      },
    },
    {
      name: 'toWater',
      score: (e, w) => { const s = soldierOf(e); return s && e.maim.legs === 2 && drill(w)?.goal(s) ? 4.2 : 0; },
      enter(e, w) {
        e.mode = 'point';
        e.face = 'move';
        e.pace = 1.25;
        shout(e, w, 'vox_scream');
      },
      frame(e, w) { drill(w)?.toWater(e, soldierOf(e)!, walk); },
    },
    {
      name: 'extinguish',
      score: (e, w) => { const s = soldierOf(e); return s && drill(w)?.busy(s) ? 3.5 : 0; },
      enter(e) {
        const s = soldierOf(e)!;
        s.exposed = s.suppressing = s.blind = false;
        e.mode = 'point';
        e.face = 'move';
        e.pace = 6 / e.def.speed;
        pose(e, 'stand');
      },
      frame(e, w) { drill(w)?.carry(e, soldierOf(e)!, walk); },
      exit(e, w) {
        const s = soldierOf(e);
        if (s && drill(w)?.busy(s)) drill(w)!.end(s);
      },
    },
  ];
}
