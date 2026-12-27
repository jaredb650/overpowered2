/**
 * The two swordsmen in the world (docs/notes/duelists.md). `brain.ts` decides, `numbers.ts` says how hard, `clips.ts` how it
 * looks; this puts them on a floor: walks them, swings what they swing at whoever is there, cuts what flies at them, and says
 * who won. One `Duel` a swordsman, one manager for the field, used by Overtime's rounds and the Test Range alike.
 */
import * as THREE from 'three';
import { isKickSource } from '../../../../damage';
import { everyPlayer } from '../../../../attacks';
import { shockwave, type BossController } from '../../../../bosses';
import { bladesOut, duelHush, type Bladework, type BladeMeet } from '../../../../bladework';
import type { AiWorld } from '../../../../aiWorld';
import type { Enemy } from '../../../../Enemy';
import type { EnemyManager } from '../../../../EnemyManager';
import { ENEMIES, type EnemyDef } from '../../../../data';
import type { PlateSpec } from '../../../../armor';
import { canWalk, GRAVITY, leapTo, updateMovement } from '../../../../movement';
import { BLADE_SLOTS, bladeSlots, type BladeSlot } from '../../../../../characters/blade/ids';
import { BLADE_PAINT, bladeLook, swordMesh, type BladeLook } from '../../../../../characters/blade/kit';
import { SWORDS } from '../../../../../characters/blade/swords';
import { BladeTrail } from '../../../../../characters/blade/trail';
import { BladeWarn, GLINT, tellColor } from '../../../../../characters/blade/warn';
import type { HumanoidAnimator } from '../../../../../characters/animation/HumanoidAnimator';
import { CG, type Ctx, type DamageInfo, type PlayerSystem, type RayHit } from '../../../../../core/contracts';
import type { BossSegmentState } from '../../../../../core/gameplay';
import type { GoreRegion } from '../../../../../characters/rig';
import { DEV_TOOLS } from '../../../../../core/devflags';
import { WEAPONS } from '../../../../../weapons/data';
import { blowLanded } from '../../../../../weapons/melee/bladeGuard';
import { deflectFx } from '../../../../../weapons/melee/show';
import type { Outpost } from '../../../index';
import { Route, RouteFinder, type NavGrid } from '../../../routes';
import type { OvertimeHooks } from '../../loop';
import { swapEnemyArchetype } from '../../models';
import { Climb } from '../../climb';
import type { OvertimeRound } from '../../plan';
import { Fencer, SPECIAL, type Line, type Orders, type Sense, type Swing } from './brain';
import { clipFor, FOOTING, swordOpts } from './clips';
import {
  blowOf, BLOWS, BODY, CHARGE, DRAG, DRAW, DUELISTS, GUARD, HOP, LEAD, LEAP, QUAKE, SHEETS, WAVE, type BlowId, type DuelistId, type Strike,
} from './numbers';

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _at = new THREE.Vector3();
const _to = new THREE.Vector3();
const _n = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _left = new THREE.Vector3();
const _launch = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const clamp = THREE.MathUtils.clamp;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The air each blow moves. */
const SWISH: Readonly<Partial<Record<BlowId, string>>> = {
  duel_retainer_cut: 'katana_swing_light', duel_retainer_over: 'katana_swing_heavy', duel_retainer_leap: 'katana_swing_heavy',
  duel_retainer_thrust: 'katana_stab', duel_incumbent_boot: 'juggernaut_step', duel_incumbent_thrust: 'claymore_thrust',
};
/** The blow that goes through the floor: it hurts without a sword touching anybody. */
const QUAKED: BlowId = 'duel_incumbent_quake';

/** What each says, and how he says it: in writing, until somebody lends them a voice (docs/notes/voices.md). */
const LINES: Readonly<Record<DuelistId, Readonly<Record<Line, readonly string[]>>>> = {
  retainer: {
    arrive: ['My contract has one clause. You are it.', 'I am retained by the head. Yours is the last on the invoice.'],
    parried: ['Good.', 'Again.', 'Correct.'],
    rise: ['The engagement is not concluded.', 'That was the deposit.'],
    second: ['Clause two.'],
    gun: ['Put that away. It is embarrassing both of us.'],
    kill: ['Services rendered.'],
  },
  incumbent: {
    arrive: ['This post is occupied.', 'I hold this position. Applications are closed.'],
    parried: ['Noted.', 'Hm.'],
    rise: ['I have not been relieved.', 'I do not kneel twice.'],
    second: ['Extension granted.'],
    gun: ['Keep shooting. I am paid by the hour.'],
    kill: ['Vacancy filled.'],
  },
};
/**
 * The ribbon of a blade that is not coming at anybody: dim, dark steel, or the dull red and blue of a second wind. A blow's own is
 * the colour of its warning (`tellColor`) and far brighter, so whatever is bright is dangerous.
 */
export const TRAIL: Readonly<Record<DuelistId, { cold: number; hot: number; gain: number; hotGain: number }>> = {
  retainer: { cold: 0x33507c, hot: 0xb3120c, gain: 0.45, hotGain: 0.5 },
  incumbent: { cold: 0x2f6fc0, hot: 0x2f6fc0, gain: 0.35, hotGain: 0.6 },
};
/** How bright the ribbon of a blow is. */
export const TELL_GAIN = 1.5;
/** Where along the blade its ribbon runs, metres from the hilt. */
export const trailSpan = (id: DuelistId): readonly [number, number] => {
  const { tip } = SWORDS[BODY[id]];
  return [tip * (id === 'retainer' ? 0.42 : 0.6), tip * 0.98];
};
/** The bar over his head: his health, and his nerve beside it in a colour of its own. */
export const duelSegments = (condition: number, nerve: number, kneeling: boolean): BossSegmentState[] => [
  { label: 'CONDITION', fill: clamp(condition, 0, 1), active: !kneeling, broken: false },
  { label: kneeling ? 'COMPOSURE · BROKEN' : 'COMPOSURE', fill: clamp(nerve, 0, 1), active: kneeling || nerve < 1, broken: false, pale: true },
];

const BLADE_SOURCES = /^(sword|greatsword|knife|katana|claymore|bayonet|furrow)/;
/** What kind of swing a hit of the player's is, or null if it is not one at all. */
export function swingOf(d: Pick<DamageInfo, 'type' | 'source' | 'amount' | 'trick'>): Swing | null {
  if (isKickSource(d.source) || /Knee$/.test(d.source)) return 'kick';
  if (d.type !== 'slash' && d.type !== 'melee') return null;
  if (d.source.endsWith('_wave')) return 'heavy';
  if (d.trick === 'thrust' || d.trick === 'claymoreThrust' || /stab|thrust|flurry/.test(d.source)) return 'thrust';
  if (d.type === 'melee' && !BLADE_SOURCES.test(d.source)) return 'blunt';
  return d.amount >= (/^(greatsword|claymore)/.test(d.source) ? 190 : 110) ? 'heavy' : 'light';
}

/** A cut let fly, or a furrow running through the floor: where it is and what it looks like, on any screen. */
export class Flight {
  gone = 0;
  private drawn = 1;
  constructor(readonly kind: 'wave' | 'drag', readonly pos: THREE.Vector3, readonly dir: THREE.Vector3, public pace = 1) {}

  /** What it covers in `dt`, and whether a wall ends it there. */
  reach(ctx: Ctx, dt: number): { step: number; over: boolean } {
    const T = this.kind === 'wave' ? WAVE : DRAG;
    let step = T.speed * dt * this.pace;
    let over = this.gone + step >= T.range;
    _at.copy(this.pos);
    if (this.kind === 'drag') _at.y += 0.5;
    const wall = ctx.physics.raycast(_at, this.dir, step + 0.15, CG.World);
    if (wall) {
      step = wall.distance;
      over = true;
      ctx.fx.sparks(wall.point, wall.normal, 18, 0xffd0c0);
      ctx.render.decals.add('slash', wall.point, wall.normal, 1.5, Math.random() * 6.28);
    }
    return { step, over };
  }

  /** On by `step`, drawing itself as it goes. True when it has run out of floor. */
  advance(ctx: Ctx, step: number): boolean {
    this.pos.addScaledVector(this.dir, step);
    this.gone += step;
    this.drawn += step;
    if (this.kind === 'wave') {
      if (this.drawn < 0.75) return false;
      this.drawn = 0;
      // A flat crescent, lying across the way it goes.
      _left.crossVectors(UP, this.dir).normalize();
      _n.crossVectors(this.dir, _left).normalize();
      _v.copy(this.dir).multiplyScalar(Math.cos(1)).addScaledVector(_left, -Math.sin(1));
      ctx.fx.slash(_to.copy(this.pos).addScaledVector(this.dir, -1.55), _n, _v, 2, 1.7, 'wave');
      return false;
    }
    const g = ctx.world.nav.groundHeight(this.pos.x, this.pos.y + 0.9, this.pos.z);
    if (Number.isNaN(g) || Math.abs(g - this.pos.y) > 0.9) return true;
    this.pos.y = g;
    if (this.drawn < 0.55) return false;
    this.drawn = 0;
    ctx.fx.sparks(_to.copy(this.pos).setY(this.pos.y + 0.1), UP, 9, 0xbfe2ff);
    ctx.fx.dust?.(this.pos, UP, 1.1);
    ctx.render.lights?.flash?.(_to.setY(this.pos.y + 0.3), 0x9fd0ff, 5, 5, 0.16);
    ctx.render.decals.add('slash', _to.setY(this.pos.y + 0.02), UP, 0.9, Math.atan2(this.dir.x, this.dir.z));
    return false;
  }

  /** A teammate's copy: it hurts nobody. True when it is spent. */
  step(ctx: Ctx, dt: number): boolean {
    const { step, over } = this.reach(ctx, dt);
    return this.advance(ctx, step) || over;
  }
}

interface Flying {
  readonly flight: Flight;
  owner: Duel;
  /** Turned round by a parry: it is the player's now. */
  back: boolean;
  readonly hit: Set<PlayerSystem>;
}

export class Duel implements Orders, BossController, Bladework {
  readonly fencer: Fencer;
  readonly trail: BladeTrail;
  readonly warn: BladeWarn;
  phase = 0;
  readonly deathSeconds = 0.05;
  readonly blastThrough: number;
  look: BladeLook;
  /** The point of the sword, for a glint to ride on. */
  private readonly point = new THREE.Object3D();
  /** What his arms are at, for a teammate's screen: the clip, and its clock. */
  clip = '';
  clipT = 0;
  /** Moves begun so far: the same one twice is two. */
  clipN = 0;
  hot = false;
  private stance = '';
  private lastDt = 1 / 60;
  private readonly sense: Sense = { dist: 9, rise: 0, ahead: 1, sees: false, open: false, guarding: false, gun: true, aimed: 0, alive: true, wait: false };
  private target: PlayerSystem;
  private dashing: { from: THREE.Vector3; to: THREE.Vector3; t: number; len: number; hit: Set<PlayerSystem> } | null = null;
  private readonly rushed = new Set<PlayerSystem>();
  private blockedFor = 0;
  private saidAt = -9;
  private gunSaid = false;
  private flick = false;
  private flickAt = -9;
  private stuckFor = 0;
  private readonly way = new Route();
  /** The Office's stairs, when the player is on another floor and out of sight. */
  private readonly climb = new Climb(() => this.m.routes());
  private readonly waypoint = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private readonly planned = new THREE.Vector3(1e6, 0, 0);
  private planAt = 0;
  /** How fast a leap's own clock runs against the world's. */
  private air = 1;
  private readonly stood = new THREE.Vector3();
  private still = 0;
  /** Where he has been held up, and the jumps tried there. */
  private readonly jammed = new THREE.Vector3(1e6, 0, 0);
  private hops = 0;
  private bootAt = 0;
  /** The charge has been shown to whoever it is coming at. */
  private rushTold = false;
  /** A blow already on this machine's player, held back the moment in which a late press still turns it. */
  private owed: { p: PlayerSystem; blow: BlowId; left: number } | null = null;
  dead = false;
  /** In an execution's hands. */
  held = false;

  constructor(readonly id: DuelistId, readonly e: Enemy, private readonly m: DuelistManager, look: BladeLook, roll?: () => number) {
    this.look = look;
    this.fencer = new Fencer(id, this, roll);
    this.trail = new BladeTrail(TRAIL[id].cold);
    this.trail.gain = TRAIL[id].gain;
    this.warn = new BladeWarn(look.sword, SWORDS[look.id].tip);
    this.blastThrough = SHEETS[id].shaken[0];
    this.target = m.ctx.player;
    this.point.position.set(0, SWORDS[look.id].tip * 0.96, 0);
    look.sword.add(this.point);
    m.ctx.render.scene.add(this.trail.mesh);
    this.anim.scriptPosture(FOOTING[look.id], 8);
  }

  get anim(): HumanoidAnimator {
    return this.e.char.anim as unknown as HumanoidAnimator;
  }

  get kneeling(): boolean {
    return this.fencer.kneeling && this.e.alive && !this.dead;
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // His turn, each frame (EnemyManager.updateEnemyAs)
  // -------------------------------------------------------------------------------------------------------------------------

  drive(e: Enemy, w: AiWorld, dt: number): void {
    if (this.dead) return;
    // An execution has him: every bone is the scene's.
    if (e.scriptedNpc) return;
    const f = this.fencer;
    this.lastDt = Math.max(dt, 1e-3);
    this.clipT += dt;
    e.stagger = 0;
    e.poise = 0;
    if (this.owed) this.settle(dt);
    this.see(e, w);
    // In the air on his way over something he decides nothing; in a leap at somebody the blow is part of it.
    if (f.act === 'leap' && e.airborne) {
      // A higher leap is a longer one: the blow falls where the flight ends, whatever it took to get there.
      f.step(dt * this.air, this.sense);
      this.clipT = f.t;
      this.anim.syncMove(f.t);
    } else if (!e.airborne) f.step(dt, this.sense);
    else f.t += dt;
    if (this.dead || !e.alive) return;
    this.face(e, dt);
    if (this.dashing) this.runDash(e, w, dt);
    else {
      this.feet(e, w, dt);
      if (f.state === 'charge') this.rush(e, w, dt);
      this.going(e, w, dt);
      updateMovement(e, w, dt, w.enemies.alive);
    }
    this.pose();
    e.bossSegments = this.segments();
  }

  private see(e: Enemy, w: AiWorld): void {
    const s = this.sense, p = w.player;
    this.target = e.quarry ?? w.ctx.player;
    const dx = p.position.x - e.position.x, dz = p.position.z - e.position.z;
    s.dist = Math.hypot(dx, dz);
    s.rise = p.position.y - e.position.y;
    s.ahead = s.dist > 0.05 ? (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / s.dist : 1;
    // Within arm's reach a door leaf or a curtain between them hides nobody.
    s.sees = e.hasLos || (s.dist < 2.6 && Math.abs(s.rise) < 1.2);
    // A gap, a wall round a corner or a ledge: the way round is far longer than the line.
    s.open = Math.abs(s.rise) <= 1.7 && (p.decoy || !(e.pathDist < 900) || e.pathDist < s.dist * 1.7 + 4);
    s.alive = p.alive;
    s.aimed = e.aimedAt;
    const local = this.target === this.m.me;
    const weapons = w.ctx.weapons;
    s.guarding = local && (weapons?.guarding ?? false);
    const held = local ? weapons?.current : undefined;
    s.gun = held === undefined || WEAPONS[held]?.mode !== 'melee';
    s.wait = this.m.taken(this);
    if (s.gun && !this.gunSaid && s.aimed > 1.2) {
      this.gunSaid = true;
      this.said('gun');
    }
  }

  private face(e: Enemy, dt: number): void {
    const f = this.fencer, p = this.m.w.player;
    e.face = 'lock';
    const want = Math.atan2(p.position.x - e.position.x, p.position.z - e.position.z);
    if (f.state === 'charge') {
      e.yaw = wrap(e.yaw + clamp(wrap(want - e.yaw), -CHARGE.turn * dt, CHARGE.turn * dt));
      return;
    }
    if (f.state === 'stalk' && f.walk.run && (!this.sense.sees || this.sense.dist > 10)) {
      e.face = 'move';
      return;
    }
    if (!f.tracking) return;
    const rate = f.state === 'act' ? (this.id === 'retainer' ? 6.5 : 3.4) : this.id === 'retainer' ? 9 : 5;
    e.yaw = wrap(e.yaw + clamp(wrap(want - e.yaw), -rate * dt, rate * dt));
  }

  /** Where the brain wants his feet: round the player, up to him, or along the travel a blow is made of. */
  private feet(e: Enemy, w: AiWorld, dt: number): void {
    const f = this.fencer, s = this.sense, sheet = f.sheet;
    if (e.airborne) return;
    if (f.state !== 'stalk') {
      e.mode = 'hold';
      const a = f.data;
      if (f.state !== 'act' || !a) return;
      for (const t of a.travel) {
        if (f.t < t.from || f.t > t.to) continue;
        let ahead = t.speed;
        if (ahead > 0 && t.stop !== undefined) ahead = Math.min(ahead, Math.max(0, s.dist - t.stop) / Math.max(dt, 1 / 120));
        this.shove(e, w, ahead, (t.side ?? 0) * (f.mirror ? -1 : 1), dt);
      }
      return;
    }
    const { walk } = f;
    if (walk.run && (!s.sees || this.climb.on)) {
      if (this.climb.lead(e, w, sheet.pace.run)) return;
    } else this.climb.stop(e);
    if (walk.run && (!s.sees || !s.open || s.dist > 11)) {
      e.weave = 0;
      const planned = this.route(e, w);
      // No walking there, but there he is: straight at him, over what is in the way.
      e.mode = planned || s.sees ? 'point' : 'flow';
      if (planned) e.moveTarget.copy(this.waypoint);
      else if (s.sees) e.moveTarget.copy(w.player.position);
      e.pace = (this.footing(e, w) ? sheet.pace.run : Math.min(4.6, sheet.pace.run)) / e.def.speed;
      return;
    }
    const len = Math.max(s.dist, 0.05);
    _dir.set((w.player.position.x - e.position.x) / len, 0, (w.player.position.z - e.position.z) / len);
    _left.set(_dir.z, 0, -_dir.x);
    _v.copy(_dir).multiplyScalar(walk.ahead).addScaledVector(_left, walk.side);
    const size = _v.length();
    if (size < 0.05) {
      e.mode = 'hold';
      return;
    }
    _v.divideScalar(size);
    if (!canWalk(e, w, _v.x, _v.z, 1.1)) {
      // A ledge or a wall that way: the other way round him, or straight at him.
      f.turnAbout();
      if (walk.ahead < 0) {
        e.mode = 'hold';
        return;
      }
      _v.copy(_dir);
    }
    e.mode = 'point';
    e.moveTarget.copy(e.position).addScaledVector(_v, 3);
    const pace = walk.run ? sheet.pace.run * 0.8 : walk.ahead > 0.6 ? sheet.pace.close : sheet.pace.circle;
    e.pace = (pace * Math.min(1, size)) / e.def.speed;
    // Asked to go somewhere and not going: round the long way for a moment.
    this.stuckFor = Math.hypot(e.velocity.x, e.velocity.z) < pace * 0.2 && walk.ahead > 0.6 ? this.stuckFor + dt : 0;
    if (this.stuckFor > 0.7) {
      this.stuckFor = 0;
      e.flowUntil = w.now + 1.2;
    }
  }

  /**
   * The way to the player as the soldiers plan theirs (outpost/routes.ts), a leg at a time: the common flow cuts corners a man
   * at his pace does not make, and knows no stair's side for a ledge. False when there is no walking there.
   */
  private route(e: Enemy, w: AiWorld): boolean {
    const p = w.player.position, { way } = this;
    if (w.now >= this.planAt || way.done || this.planned.distanceToSquared(p) > 9) {
      this.planAt = w.now + 0.8;
      this.planned.copy(p);
      if (!this.m.routes().find(e.position, (this.id === 'retainer' && p.y - e.position.y > 1.7 && this.vantage(e, w, p)) || this.below(w, p), way)) way.clear();
      else way.next = Math.min(1, way.count - 1);
    }
    while (!way.done) {
      const i = way.next;
      this.waypoint.set(way.x[i]!, way.y[i]!, way.z[i]!);
      if (Math.hypot(this.waypoint.x - e.position.x, this.waypoint.z - e.position.z) > 0.75 || Math.abs(this.waypoint.y - e.position.y) > 1.4) return true;
      way.next++;
    }
    return false;
  }

  /** For the samurai, somewhere to jump at him from: the nearest floor a few metres off that he can be seen from. */
  private vantage(e: Enemy, w: AiWorld, p: THREE.Vector3): THREE.Vector3 | null {
    const nav = w.ctx.world.nav;
    let best = Infinity;
    for (const r of [5, 7.5]) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        const y = nav.groundHeight(x, p.y + 0.3, z);
        const far = Math.hypot(x - e.position.x, z - e.position.z);
        if (Number.isNaN(y) || p.y - y > 5 || far >= best) continue;
        if (!this.m.clear(_at.set(x, y + 1.6, z), _to.copy(p).setY(p.y + 1.2))) continue;
        best = far;
        this.goal.set(x, y, z);
      }
    }
    return best < Infinity ? this.goal : null;
  }

  /** The floor to walk to for a player who is up on something: beneath him, or beside him on his own side of the wall. */
  private below(w: AiWorld, p: THREE.Vector3): THREE.Vector3 {
    const nav = w.ctx.world.nav, out = this.goal;
    const g = nav.groundHeight(p.x, p.y + 0.3, p.z);
    if (!Number.isNaN(g)) return out.set(p.x, g, p.z);
    for (const r of [0.8, 1.5, 2.3]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        _dir.set(Math.sin(a), 0, Math.cos(a));
        const y = nav.groundHeight(p.x + _dir.x * r, p.y + 0.3, p.z + _dir.z * r);
        if (Number.isNaN(y) || this.m.ray(_at.copy(p).setY(p.y + 1), _dir, r)) continue;
        return out.set(p.x + _dir.x * r, y, p.z + _dir.z * r);
      }
    }
    return out.copy(p);
  }

  /** The way he is going, level: along his route, or down the flow. */
  private heading(e: Enemy, w: AiWorld, out: THREE.Vector3): boolean {
    if (!this.way.done) out.subVectors(this.waypoint, e.position);
    else if (!w.ctx.world.nav.flowDirection(e.position, out)) return false;
    out.setY(0);
    if (out.lengthSq() < 1e-4) return false;
    out.normalize();
    return true;
  }

  /** May he run flat out here? Not round a corner, on a stair or toward an edge: at his speed he would be over it. */
  private footing(e: Enemy, w: AiWorld): boolean {
    const nav = w.ctx.world.nav, { way } = this;
    if (!this.heading(e, w, _dir)) return true;
    const speed = Math.hypot(e.velocity.x, e.velocity.z);
    if (speed > 2 && (e.velocity.x * _dir.x + e.velocity.z * _dir.z) / speed < 0.7) return false;
    if (way.next + 1 < way.count && e.position.distanceToSquared(this.waypoint) < 2.6 * 2.6) {
      // The next leg turns away: into the corner at a walk.
      const ax = way.x[way.next + 1]! - this.waypoint.x, az = way.z[way.next + 1]! - this.waypoint.z;
      if ((ax * _dir.x + az * _dir.z) / (Math.hypot(ax, az) || 1) < 0.75) return false;
    }
    for (const far of [1.2, 2.6]) {
      const g = nav.groundHeight(e.position.x + _dir.x * far, e.position.y + 0.9, e.position.z + _dir.z * far);
      if (Number.isNaN(g) || Math.abs(g - e.position.y) > 0.35) return false;
    }
    return true;
  }

  /** Metres a second along his facing and to his left, for this frame, without walking him off anything. */
  private shove(e: Enemy, w: AiWorld, ahead: number, side: number, dt: number): void {
    _v.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)).multiplyScalar(ahead);
    _v.x += Math.cos(e.yaw) * side;
    _v.z -= Math.sin(e.yaw) * side;
    const speed = _v.length();
    if (speed < 0.05) return;
    const reach = Math.min(1, speed * dt + 0.4);
    if (!canWalk(e, w, _v.x / speed, _v.z / speed, reach)) return;
    // `updateMovement` bleeds knockback before it moves him: what is asked for is what he goes.
    e.push.copy(_v).multiplyScalar(Math.exp(7 * dt));
    e.velocity.x = e.velocity.z = 0;
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Orders from the brain
  // -------------------------------------------------------------------------------------------------------------------------

  play(clip: string, o: { mix?: number; mirror?: boolean } = {}): void {
    const k = clipFor(this.look.id, clip);
    if (!k) return;
    this.stance = '';
    this.clip = clip;
    this.clipT = 0;
    this.clipN++;
    // The dash out of the sheath and the charge are the blow their warning was for. Anything else is something new.
    if (clip !== 'iai') this.calm();
    this.anim.playMove(k, { mix: o.mix ?? 0.09, mirror: o.mirror, target: this.m.eye, sword: swordOpts(this.look) });
    const a = this.fencer.data;
    if (clip === 'charge') this.sound('juggernaut_step', 0.9, 0.8);
    if (!a || clip !== this.fencer.act) return;
    // The air each blow moves is heard just ahead of it.
    if (clip === 'overhead' || clip === 'jodan' || clip === 'halfsword') this.sound(this.id === 'retainer' ? 'katana_swing_heavy' : 'claymore_swing_heavy', 0.45, 0.7);
    if (clip === 'leap' || clip === 'slip' || clip === 'back') this.sound('katana_swing_light', 0.35, 0.8);
    if (clip === 'iaiSet') this.sound('katana_sheath', 0.9, 0.9);
    if (clip === 'kindle') this.sound('katana_energy_ignite', 1, 0.9);
    if (clip === 'salute') this.sound(this.id === 'retainer' ? 'katana_draw' : 'claymore_hit_armor', 0.9, this.id === 'retainer' ? 0.9 : 0.6);
  }

  gesture(clip: string): void {
    this.play(clip, { mix: 0.03 });
  }

  /** Between moves his arms hold a guard over the walk. */
  private pose(): void {
    const f = this.fencer;
    if (f.state !== 'stalk' || f.gesturing > 0 || this.m.w.now < this.flickAt) return;
    const s = this.sense;
    const want = this.id === 'retainer'
      ? (s.dist > 8 ? 'waki' : f.second || s.gun ? 'hasso' : 'chudan')
      : (s.dist > 9 && !s.gun ? 'carry' : s.gun || s.dist > 5 ? 'wall' : 'tag');
    if (this.stance === want) return;
    const k = clipFor(this.look.id, want);
    if (!k) return;
    this.stance = this.clip = want;
    this.clipT = 0;
    this.clipN++;
    this.calm();
    this.anim.playMove(k, { mix: 0.2, target: this.m.eye, sword: swordOpts(this.look) });
  }

  tell(crush: boolean): void {
    // Amber: turn it or hold it. Red: no guard will hold this one, so turn it or be somewhere else. `LEAD` seconds, always.
    this.m.w.telegraphs.glint(this.tip(_at), GLINT[crush ? 'crush' : 'hold'], crush ? 0.6 : 0.5, LEAD, this.point);
    this.m.note(crush ? 'warnCrush' : 'warn', this, 0, _at);
    warnFx(this.m.ctx, _at, crush, this.e.center);
    this.warn.start(crush, LEAD);
    this.trail.setColor(tellColor(crush), TELL_GAIN);
    this.sound(crush ? 'katana_heavy_ready' : 'sword_deflect', crush ? 0.95 : 0.6, crush ? (this.id === 'retainer' ? 0.8 : 0.6) : 1.7);
  }

  /** Nothing is on its way: the blade goes dark. */
  private calm(): void {
    this.warn.off();
    const T = TRAIL[this.id];
    this.trail.setColor(this.hot ? T.hot : T.cold, this.hot ? T.hotGain : T.gain);
  }

  /** The blow that was held back: turned after all, dodged after all, or it lands. */
  private settle(dt: number): void {
    const o = this.owed!;
    o.left -= dt;
    if (o.left > 0 && !this.m.turning()) return;
    this.owed = null;
    if (!o.p.alive) return;
    if (o.p.state === 'dash') {
      this.fencer.met('miss', BLOWS[o.blow]);
      this.m.stats.dodged++;
    } else this.deliver(o.p, o.blow, this.e.position);
  }

  strike(s: Strike): void {
    const { e } = this;
    this.sound(SWISH[s.blow] ?? 'claymore_swing_heavy', 0.95, this.id === 'retainer' ? 0.95 : 0.85);
    for (const p of this.m.players()) {
      if (!p.alive) continue;
      const dx = p.position.x - e.position.x, dz = p.position.z - e.position.z;
      const d = Math.hypot(dx, dz);
      const rise = p.position.y - e.position.y;
      if (d > s.reach + 0.35 || rise > this.fencer.sheet.above || rise < -1.8) continue;
      if (d > 0.4 && (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / d < s.cos) continue;
      // Under a waist-high cut on a slide; through any of them on a dash.
      if ((s.high && p.state === 'slide') || p.state === 'dash') {
        this.fencer.met('miss', BLOWS[s.blow]);
        this.m.stats.dodged++;
        continue;
      }
      // Shoulder to shoulder: a sword comes over a low wall, never through a high one.
      if (!this.m.clear(_at.copy(e.position).setY(e.position.y + 1.55), _to.copy(p.position).setY(p.position.y + 1.45))) {
        // What is in the way takes it instead, and is not in the way for long.
        if (this.m.ray(_at, _dir.subVectors(_to, _at).normalize(), d + 0.2)) this.wreck(this.id === 'retainer' ? 160 : 400);
        continue;
      }
      if (this.m.waits(p)) {
        // A thumb a breath behind the steel is a parry too: the blow waits that long to find out.
        this.owed = { p, blow: s.blow, left: GUARD.late };
        continue;
      }
      this.deliver(p, s.blow, e.position);
      if (this.fencer.state === 'dead' || this.dead) return;
    }
  }

  /** One blow on one player, and what he made of it. */
  deliver(p: PlayerSystem, id: BlowId, from: THREE.Vector3): 'parry' | 'block' | 'broken' | 'hit' | 'miss' | 'sent' {
    const blow = BLOWS[id];
    const met = this.m.hurt(p, id, from);
    // A teammate's own machine says what he made of it, and throws him (net/world/duelists.ts).
    if (met === 'miss' || met === 'sent') return met;
    this.m.stats[met]++;
    if (met === 'hit' || met === 'broken') {
      _launch.set(p.position.x - from.x, 0, p.position.z - from.z);
      const d = _launch.length();
      if (d > 0.01 && blow.knock > 0) {
        const k = met === 'broken' ? 0.7 : 1;
        p.launch(_launch.multiplyScalar((blow.knock * k) / d).setY(blow.knock * 0.3 * k));
      }
      if (!p.alive) this.said('kill');
    }
    this.fencer.met(met, blow);
    if (met === 'parry') this.beaten(true);
    return met;
  }

  /** His blade has been thrown back at him, and he goes back with it. `here`: by the player at this machine. */
  beaten(here: boolean): void {
    const { e, m } = this;
    this.warn.off();
    this.owed = null;
    if (here) m.breath();
    if (this.fencer.state === 'reel' && !e.airborne) this.shove(e, m.w, this.id === 'retainer' ? -3 : -2.4, 0, this.lastDt);
  }

  launch(what: 'wave' | 'drag' | 'quake'): void {
    const { e, m } = this;
    if (what === 'quake') {
      this.tip(_at).setY(e.position.y);
      shockwave(m.w, _at, QUAKE.radius, BLOWS[QUAKED].damage, QUAKED, BLOWS[QUAKED].knock);
      this.shakeOff();
      m.ctx.render.decals.add('crack', _at.setY(e.position.y + 0.02), UP, 2.4, Math.random() * 6.28);
      return;
    }
    _dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    const p = m.w.player.position;
    if (what === 'wave') {
      // Aimed with the arms, up or down at whoever is out of his reach.
      _at.copy(e.position).addScaledVector(_dir, 1).setY(e.position.y + 1.15);
      _to.set(p.x, p.y + 0.95, p.z);
      _dir.subVectors(_to, _at).normalize();
      this.sound('katana_wave', 1, 0.9);
    } else {
      _at.copy(e.position).addScaledVector(_dir, 1.4);
      this.sound('claymore_hit_wall', 1, 0.7);
    }
    m.fly({ flight: new Flight(what, _at.clone(), _dir.clone()), owner: this, back: false, hit: new Set() });
    m.net?.fly(what, _at, _dir);
  }

  /** What he struck is what somebody is standing on: down they come. */
  private shakeOff(): void {
    const { e, m } = this;
    for (const p of m.players()) {
      const rise = p.position.y - e.position.y;
      if (!p.alive || !p.grounded || rise < 0.9 || rise > QUAKE.high) continue;
      const dx = e.position.x - p.position.x, dz = e.position.z - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d > QUAKE.shake || p.state === 'dash') continue;
      m.stats.hit++;
      p.takeDamage({ amount: BLOWS[QUAKED].damage, from: _w.copy(e.position), type: 'crush', source: QUAKED });
      // Off the near side, on to the floor in front of him.
      p.launch(_launch.set((dx / (d || 1)) * 7, 4.5, (dz / (d || 1)) * 7));
      m.ctx.fx.dust?.(p.position, UP, 1.4);
    }
  }

  /** How high the thing in front of him stands, metres over his feet: the first height with nothing in it for `reach`. */
  private obstacle(e: Enemy, dir: THREE.Vector3, reach: number): number {
    for (let h = 0.7; h <= HOP.most; h += 0.7) {
      _at.copy(e.position).setY(e.position.y + h);
      if (!this.m.ray(_at, dir, reach)) return h;
    }
    return HOP.most;
  }

  /**
   * Over whatever has stopped him, in one jump made to its height: along the way round if there is one, at the player next, then
   * off to either side. Each try that gets him nowhere takes the next.
   */
  private hop(e: Enemy, w: AiWorld): void {
    const nav = w.ctx.world.nav;
    const p = w.player.position;
    const { dist } = this.sense;
    const at = Math.abs(p.y - e.position.y) > 1.7 && dist < 7;
    if (this.sense.rise < -1.7 && dist < 7) {
      // Over his head: down on the floor in front of him.
      _dir.set(e.position.x - p.x, 0, e.position.z - p.z);
      const off = _dir.length();
      // From straight above, over him and down behind; and the next try is off to a side.
      if (off < 1.1) _dir.set(-Math.sin(e.yaw + this.hops * 1.7), 0, -Math.cos(e.yaw + this.hops * 1.7));
      else _dir.divideScalar(off);
      this.hops++;
      _to.copy(p).addScaledVector(_dir, off < 1.1 ? 2 : Math.min(1.3, off));
      const g = -GRAVITY;
      return leapTo(e, _to, (Math.sqrt(2 * g * 0.9) + Math.sqrt(2 * g * (0.9 - this.sense.rise))) / g, 0);
    }
    const flows = this.heading(e, w, _dir);
    const turn = this.hops % 4;
    if (!flows || turn === 1 || (at && turn === 0)) _dir.set(p.x - e.position.x, 0, p.z - e.position.z);
    _dir.setY(0);
    if (_dir.lengthSq() < 1e-4) return;
    _dir.normalize();
    if (turn >= 2) _dir.applyAxisAngle(UP, (turn === 2 ? 1.3 : -1.3) * (this.hops >= 4 ? 1.8 : 1));
    if (++this.hops > HOP.tries && !(e.inView && e.hasLos)) {
      // Truly stuck, and nobody looking: what the game does for anyone stranded (EnemyManager.rescue).
      this.hops = 0;
      w.enemies.rescue(e);
      return;
    }
    // The second try is straight to the floor the player is on, if there is one in reach.
    for (const far of turn === 1 && dist < 13 ? [0, HOP.far, HOP.far * 1.6] : [HOP.far, HOP.far * 1.6, HOP.far * 0.5]) {
      if (far === 0) _at.copy(p).addScaledVector(_dir, -1.4);
      else _at.copy(e.position).addScaledVector(_dir, turn < 2 ? Math.min(far, Math.max(2, dist)) : far);
      if (!nav.nearest(_at, 2.6, _to)) {
        // Nothing at this height: he is up on a sill or a ledge, and the way on is down.
        const g = nav.groundHeight(_at.x, e.position.y + 0.3, _at.z);
        if (Number.isNaN(g)) continue;
        _to.set(_at.x, g, _at.z);
      }
      const flat = Math.hypot(_to.x - e.position.x, _to.z - e.position.z), rise = _to.y - e.position.y;
      if (flat < 1.2 || Math.abs(rise) > 6) continue;
      const top = Math.max(1, rise + 0.8, this.obstacle(e, _v.subVectors(_to, e.position).setY(0).normalize(), flat) + 0.5);
      // Up to `top` and down to where he lands: how long that takes is how long he has to get there.
      const g = -GRAVITY;
      leapTo(e, _to, (Math.sqrt(2 * g * top) + Math.sqrt(2 * g * Math.max(0.05, top - rise))) / g, 0);
      this.sound(this.id === 'retainer' ? 'katana_swing_light' : 'juggernaut_step', 0.5, 0.8);
      w.ctx.fx.dust?.(e.position, UP, this.id === 'retainer' ? 1 : 1.6);
      return;
    }
  }

  /** A window, a shut door or a thin wall in his way does not stay there. */
  private through(e: Enemy, w: AiWorld): void {
    if (!this.heading(e, w, _dir)) return;
    for (const h of [0.9, 1.5]) {
      _at.copy(e.position).setY(e.position.y + h);
      // Steel opens for him as it does for everyone; what he puts his shoulder to is glass and board.
      if (this.m.ray(_at, _dir, 1.8) && _hit.surface !== 'metal') this.wreck(this.id === 'retainer' ? 220 : 480);
    }
  }

  /** The last thing a ray of his met takes the blow. */
  private wreck(amount: number): void {
    const { ctx } = this.m;
    ctx.world.objects?.damageExplosive?.(_hit.collider, amount, this.id === 'retainer' ? SPECIAL.draw : SPECIAL.charge, _hit.point);
    ctx.fx.sparks(_hit.point, _hit.normal, 10, 0xdfeaff);
  }

  /** Has he got anywhere lately? Standing still on purpose does not count. */
  private going(e: Enemy, w: AiWorld, dt: number): void {
    const s = this.sense;
    // Where he can already get at a man up on something he only waits for his arm.
    const there = Math.abs(s.rise) > 1.7 && (this.id === 'retainer' ? s.sees && s.dist < LEAP.from[1] : s.rise > 0 && s.dist < 3.7);
    const wants = !there && this.fencer.state === 'stalk' && !e.airborne && this.fencer.gesturing <= 0 && this.fencer.walk.ahead > 0.6 && (this.sense.dist > 3 || !this.sense.open);
    if (!wants || e.position.distanceToSquared(this.stood) > 0.3 * 0.3) {
      this.stood.copy(e.position);
      this.still = 0;
      return;
    }
    if (e.position.distanceToSquared(this.jammed) > 4 * 4) {
      this.jammed.copy(e.position);
      this.hops = 0;
    }
    const was = this.still;
    if ((this.still += dt) > HOP.after * 0.4 && was <= HOP.after * 0.4) this.through(e, w);
    if (this.still < HOP.after) return;
    this.still = 0;
    this.hop(e, w);
  }

  leap(): void {
    const { e } = this;
    const { w } = this.m;
    const p = w.player;
    _to.copy(p.position).addScaledVector(p.velocity, 0.35);
    _to.y = p.position.y;
    _v.subVectors(e.position, _to).setY(0);
    const d = _v.length() || 1;
    _to.addScaledVector(_v, Math.min(1.5, d) / d);
    const rise = p.position.y - e.position.y;
    // At somebody up on a thing there may be no floor to land on: he goes through the place itself, and comes down after.
    if (Math.abs(rise) > 1.2) _to.copy(p.position).addScaledVector(_v, Math.min(0.9, d) / d).setY(p.position.y);
    else if (!w.ctx.world.nav.nearest(_to, 2.5, _to)) _to.copy(p.position);
    if (Math.abs(rise) > 1.2) {
      // Up over the edge of it and down on him, not into the side.
      const g = -GRAVITY, top = Math.max(0, rise) + 1.3;
      const t = (Math.sqrt(2 * g * top) + Math.sqrt(2 * g * (top - rise))) / g;
      this.air = LEAP.seconds / t;
      leapTo(e, _to, t, 0);
    } else {
      this.air = 1;
      leapTo(e, _to, LEAP.seconds, LEAP.apex);
    }
    w.ctx.fx.dust?.(e.position, UP, 1);
  }

  dash(): void {
    const { e, m } = this;
    const p = m.w.player.position;
    _dir.set(p.x - e.position.x, 0, p.z - e.position.z);
    const d = _dir.length() || 1;
    _dir.divideScalar(d);
    e.yaw = Math.atan2(_dir.x, _dir.z);
    let len = Math.min(d + DRAW.past, DRAW.from[1] + DRAW.past);
    _at.copy(e.position).setY(e.position.y + 1);
    if (m.ray(_at, _dir, len + 0.6)) len = Math.max(0, _hit.distance - 0.6);
    // Only as far as there is floor for it.
    const nav = m.ctx.world.nav;
    let y = e.position.y, ok = 0;
    for (let s = 0.5; s <= len; s += 0.5) {
      const g = nav.groundHeight(e.position.x + _dir.x * s, y + 0.9, e.position.z + _dir.z * s);
      if (Number.isNaN(g) || Math.abs(g - y) > 0.6) break;
      y = g;
      ok = s;
    }
    const from = e.position.clone();
    const to = from.clone().addScaledVector(_dir, ok).setY(y);
    this.dashing = { from, to, t: 0, len: Math.max(ok, 0.01), hit: new Set() };
    this.sound('katana_dash_slash', 1, 0.92);
    m.ctx.fx.dust?.(from, UP, 1.2);
    m.ctx.fx.blinkStreak?.(_at.copy(from).setY(from.y + 1.1), _to.copy(to).setY(to.y + 1.1), 0.22);
  }

  private runDash(e: Enemy, w: AiWorld, dt: number): void {
    const d = this.dashing!;
    const nav = w.ctx.world.nav;
    const was = d.t;
    d.t = Math.min(1, d.t + dt / DRAW.seconds);
    _at.lerpVectors(d.from, d.to, d.t);
    const g = nav.groundHeight(_at.x, Math.max(d.from.y, d.to.y) + 0.9, _at.z);
    if (!Number.isNaN(g)) _at.y = g;
    for (const p of this.m.players()) {
      if (!p.alive || d.hit.has(p)) continue;
      const dx = p.position.x - d.from.x, dz = p.position.z - d.from.z;
      const ux = (d.to.x - d.from.x) / d.len, uz = (d.to.z - d.from.z) / d.len;
      const along = dx * ux + dz * uz;
      // The edge leads him by a sword's length.
      if (along < was * d.len - 0.4 || along > d.t * d.len + 1.3) continue;
      if (Math.abs(dx * uz - dz * ux) > DRAW.half || Math.abs(p.position.y - _at.y) > 1.3 || p.state === 'dash') continue;
      d.hit.add(p);
      const met = this.deliver(p, SPECIAL.draw, d.from);
      if (met === 'parry') {
        // Steel on steel: he stops where they met.
        e.position.set(p.position.x - ux * 1.5, e.position.y, p.position.z - uz * 1.5);
        if (!nav.nearest(e.position, 2, e.position)) e.position.copy(_at);
        e.groundY = e.position.y;
        this.dashing = null;
        return;
      }
    }
    e.position.copy(_at);
    e.groundY = _at.y;
    e.velocity.set(0, 0, 0);
    if (d.t >= 1) this.dashing = null;
  }

  private rush(e: Enemy, w: AiWorld, dt: number): void {
    const f = this.fencer;
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    if (f.t < dt * 1.5) {
      this.rushed.clear();
      this.blockedFor = 0;
      this.rushTold = false;
    }
    if (!this.rushTold && this.sense.dist - 1.9 <= CHARGE.speed * LEAD) {
      this.rushTold = true;
      this.tell(true);
    }
    const k = clamp(f.t / 0.22, 0.35, 1);
    e.push.set(fx, 0, fz).multiplyScalar(CHARGE.speed * k * Math.exp(7 * dt));
    e.velocity.x = e.velocity.z = 0;
    if ((this.bootAt -= dt) <= 0) {
      this.bootAt = 0.24;
      this.sound('juggernaut_step', 0.9, 1.1);
      w.ctx.fx.dust?.(e.position, UP, 0.9);
      if (this.sense.dist < 14) w.ctx.camera.addTrauma(0.06);
    }
    for (const p of this.m.players()) {
      if (!p.alive || this.rushed.has(p)) continue;
      const dx = p.position.x - e.position.x, dz = p.position.z - e.position.z;
      const along = dx * fx + dz * fz;
      if (along < -0.2 || along > 1.9 || Math.abs(dx * fz - dz * fx) > CHARGE.half || Math.abs(p.position.y - e.position.y) > 1.5) continue;
      this.rushed.add(p);
      if (p.state === 'dash') {
        this.m.stats.dodged++;
        continue;
      }
      this.deliver(p, SPECIAL.charge, e.position);
      f.impact('player');
      return;
    }
    // A wall does what a sword cannot.
    _at.copy(e.position).setY(e.position.y + 1);
    _dir.set(fx, 0, fz);
    const wall = this.m.ray(_at, _dir, 1.25 + CHARGE.speed * dt) && Math.abs(_hit.normal.y) < 0.5;
    // Glass is not a wall.
    if (wall && _hit.surface === 'glass') return this.wreck(480);
    const ledge = !canWalk(e, w, fx, fz, 0.9);
    this.blockedFor = wall || ledge ? this.blockedFor + dt : 0;
    if (!wall && !(ledge && this.blockedFor > 0.05)) return;
    e.push.set(0, 0, 0);
    if (!wall) {
      // Nothing to hit, only an edge: he pulls up short of it.
      f.halt();
      return;
    }
    this.wreck(480);
    f.impact('wall');
    const { fx: dust, camera, render } = w.ctx;
    this.sound('juggernaut_slam', 0.9, 1.15);
    this.sound('claymore_hit_wall', 1, 0.7);
    dust.smoke(_hit.point, 0x8a909a, 1.6, 0.9);
    dust.sparks(_hit.point, _hit.normal, 22, 0xc8e6ff);
    render.decals.add('crack', _hit.point, _hit.normal, 1.7, Math.random() * 6.28);
    camera.addTrauma(clamp(0.5 - this.sense.dist * 0.025, 0.08, 0.4));
    this.m.note('crash', this, 0);
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // What comes at him
  // -------------------------------------------------------------------------------------------------------------------------

  meet(d: DamageInfo): BladeMeet | null {
    const { e, m } = this;
    if (this.dead || e.scriptedNpc || d.source.startsWith('execute_') || d.source === 'nuke') return null;
    const ahead = -(d.dir.x * Math.sin(e.yaw) + d.dir.z * Math.cos(e.yaw));
    if (d.type === 'bullet' || d.type === 'pellet') {
      if (!this.fencer.shot(d.amount, ahead, { pellet: d.type === 'pellet', big: d.armour === 'heavy' && d.amount >= 100 })) return null;
      this.flicked(d);
      return 'cut';
    }
    const kind = swingOf(d);
    if (!kind) return null;
    const met = this.fencer.swung(kind, ahead, d.amount >= (kind === 'heavy' ? 240 : 1e9));
    if (met === null) return kind !== 'kick' && kind !== 'blunt' && this.fencer.open ? 'open' : null;
    _at.copy(d.point);
    _n.copy(d.dir).negate();
    const parry = met === 'parry';
    m.ctx.fx.sparks(_at, _n, parry ? 30 : 16, 0xdfeaff);
    if (parry) m.ctx.fx.ring(_at, _n, 0xdfeaff, 0.9);
    m.ctx.render.lights?.flash?.(_at, 0xdfeaff, parry ? 9 : 4, 5, 0.12);
    this.sound(parry ? 'katana_deflect_parry' : 'katana_deflect_block', 1, this.id === 'retainer' ? 1.02 : 0.8);
    m.note(met, this, 0, _at);
    // The player's own arms feel it, and after a parry his answer is already on the way.
    if (m.byLocal(d)) m.ctx.weapons?.bladeMet?.(parry ? 'parry' : 'block');
    else m.net?.arms(parry ? 'parry' : 'block');
    if (parry) this.fencer.riposte();
    return met;
  }

  /** The steel passes through where the round was, and two halves go on without it. */
  private flicked(d: DamageInfo): void {
    const { e, m } = this;
    this.edge(_at, d.point);
    deflectFx(m.ctx, _at, d.dir, false, d.type !== 'pellet');
    if (m.w.now > this.flickAt - 0.16) {
      this.sound('sword_deflect', 0.75, 1.1 + Math.random() * 0.25);
      if (Math.random() < 0.4) this.sound('ricochet', 0.4, 1);
    }
    m.note('cut', this, 0, _at);
    if (this.fencer.state !== 'stalk') return;
    // One round is a flick of the wrists; a stream of them is a wheel of steel he walks behind.
    const stream = m.w.now < this.flickAt + 0.25;
    const want = stream ? 'weave' : (this.flick = !this.flick) ? 'flickR' : 'flickL';
    if (stream && this.clip === 'weave') {
      this.flickAt = m.w.now + 0.3;
      return;
    }
    if (!stream && m.w.now < this.flickAt) return;
    const k = clipFor(this.look.id, want);
    if (!k) return;
    this.stance = '';
    this.clip = want;
    this.clipT = 0;
    this.clipN++;
    this.flickAt = m.w.now + 0.26;
    this.anim.playMove(k, { mix: 0.03, target: m.eye, sword: swordOpts(this.look) });
    void e;
  }

  turn(at: THREE.Vector3, dir: THREE.Vector3): 'back' | 'wide' | null {
    const { e, m } = this;
    if (this.dead || e.scriptedNpc) return null;
    const ahead = -(dir.x * Math.sin(e.yaw) + dir.z * Math.cos(e.yaw));
    const way = this.fencer.turns(ahead);
    if (!way) return null;
    _n.copy(dir).negate();
    m.ctx.fx.sparks(at, _n, 34, 0xffe0b0);
    m.ctx.fx.ring(at, _n, 0xdfeaff, 1.3);
    m.ctx.render.lights?.flash?.(at, 0xffe0b0, 12, 7, 0.14);
    this.sound('katana_deflect_parry', 1, this.id === 'retainer' ? 0.9 : 0.65);
    this.sound('grenade_punt', 1, 0.8);
    m.note('turn', this, 0, at);
    m.stats.turned++;
    if (this.fencer.state === 'stalk') {
      this.fencer.gesturing = 0.34;
      this.play(this.id === 'incumbent' ? 'swat' : 'parry', { mix: 0.03 });
    }
    return way;
  }

  filter(e: Enemy, _w: AiWorld, amount: number, d: DamageInfo, _region: GoreRegion): number {
    const f = this.fencer, { cap, openBlade } = f.sheet;
    if (d.source.startsWith('execute_') || d.source === 'nuke' || d.type === 'true' || (e.scriptedNpc && amount >= e.health)) {
      this.fall(e);
      return amount;
    }
    const most = e.maxHealth;
    if (d.type === 'explosive') {
      f.blast(amount);
      amount = Math.min(amount * f.sheet.shaken[1], most * cap.blast);
    } else if (swingOf(d)) amount = Math.min(amount * (f.open ? openBlade : 1), most * cap.blade);
    else amount = Math.min(amount * (f.open ? 1.35 : 1), most * cap.shot);
    if (amount >= e.health) {
      // Out of composure is one end; this is the other. He dies like any man, and comes apart like one.
      this.fall(e);
      return amount;
    }
    f.hurt(e.health - amount);
    return amount;
  }

  onPlateLost(_e: Enemy, w: AiWorld): void {
    this.fencer.unsettle(1);
    w.ctx.audio.play('metal_clang', { position: this.e.center, volume: 0.7, pitchJitter: 0.1 });
  }

  onLimbLost(): void { /* His limbs are his until the end. */ }
  onDeath(): void { /* He has no boss's death: `fall` gives the body back to the ordinary rules. */ }
  dying(): void { /* as above */ }
  finish(): void { /* as above */ }

  /** No longer a boss: whatever kills him now cuts, throws and tears him as it would a man. */
  private fall(e: Enemy): void {
    if (this.dead) return;
    this.dead = true;
    this.fencer.die();
    e.boss = null;
    e.isBoss = false;
    e.blade = null;
    e.damageFilter = null;
    this.dashing = this.owed = null;
    this.warn.off();
    this.trail.clear();
    e.bossSegments = undefined;
    this.anim.endMove(0.08);
    this.m.dropSword(this);
    this.m.fell(this);
  }

  /**
   * An execution has him. He is an ordinary man from here, so that the scene's cut goes through him as through one; the
   * manager makes a boss of him again if it is broken off (`resume`).
   */
  taken(): void {
    this.held = true;
    const { e } = this;
    e.boss = null;
    e.isBoss = false;
    this.owed = null;
    this.warn.off();
    this.trail.clear();
    this.anim.endMove(0.06);
    this.m.dropSword(this);
  }

  /** Let go of alive: up, sword in hand, and not pleased. */
  resume(): void {
    this.held = false;
    const { e } = this;
    e.boss = this;
    e.isBoss = true;
    e.damageFilter = null;
    this.look.sword.visible = true;
    this.m.pickUp(this);
    this.fencer.freed();
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Show
  // -------------------------------------------------------------------------------------------------------------------------

  kindled(): void {
    this.hot = this.look.hot.visible = true;
    this.phase = 1;
    this.calm();
    const { fx, render } = this.m.ctx;
    fx.ring(this.e.center, UP, TRAIL[this.id].hot, 3.2);
    render.lights?.flash?.(this.e.center, TRAIL[this.id].hot, 12, 9, 0.4);
    this.m.note('kindle', this, 0);
  }

  opened(yes: boolean): void {
    const { hud, fx, audio } = this.m.ctx;
    if (!yes) return;
    audio.play('boss_alarm', { position: this.e.center, volume: 0.5, pitch: 1.3 });
    this.sound('claymore_hit_wall', 0.8, 1.2);
    fx.sparks(_at.copy(this.e.position).setY(this.e.position.y + 0.3), UP, 26, 0xdfeaff);
    if (this.sense.dist < 14) hud.callout?.('COMPOSURE BROKEN');
    this.m.note('broken', this, 0);
  }

  said(what: Line): void {
    const now = this.m.w.now;
    if (what !== 'arrive' && what !== 'second' && now < this.saidAt + 6) return;
    this.saidAt = now;
    const list = LINES[this.id][what];
    this.m.say(this.fencer.sheet.name, list[Math.floor(Math.random() * list.length)]!);
  }

  sound(id: string, volume = 1, pitch = 1): void {
    const { ctx } = this.m;
    ctx.audio.play(id, { position: this.e.center, volume, pitch, pitchJitter: 0.05 });
    if (ctx.coop?.hosting) ctx.coop.world?.enemySound?.(id, this.e.center, volume, pitch);
  }

  /** The point of the sword, in the world. */
  tip(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, SWORDS[this.look.id].tip * 0.96, 0).applyMatrix4(this.look.sword.matrixWorld);
  }

  /** The place on the blade nearest to `to`, held to his front: where a round was cut. */
  private edge(out: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
    const { e } = this;
    return out.copy(to).addScaledVector(_v.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)), 0.55);
  }

  segments(): BossSegmentState[] {
    const f = this.fencer;
    return duelSegments(this.e.health / Math.max(1, this.e.maxHealth), 1 - f.composure / f.sheet.composure.most, f.kneeling);
  }

  gone(): void {
    this.trail.dispose();
    this.warn.dispose();
    this.point.removeFromParent();
  }

  late(dt: number): void {
    if (this.dead || this.held || !this.e.alive) return this.trail.clear();
    const [from, to] = trailSpan(this.id);
    this.trail.update(this.look.sword, from, to, dt);
    this.warn.update(dt);
  }
}

/** Cosine of how far off his chest, on the screen, the flash may be. */
const NEAR_HIM = Math.cos(0.3);
/**
 * The flash that starts a warning, on any screen. It is at the point of the sword, unless that is down by the floor or out past the
 * edge of the view, as it is in a clinch: then as far along the way from his chest to it as a player looking at him cannot miss, and
 * in front of him, never in him. As big on the screen from any distance.
 */
export function warnFx(ctx: Ctx, at: THREE.Vector3, crush: boolean, chest: THREE.Vector3): void {
  const eye = ctx.render.camera.position;
  const him = _dir.subVectors(chest, eye).normalize();
  for (let i = 0; i < 6 && _n.subVectors(at, eye).normalize().dot(him) < NEAR_HIM; i++) at.lerp(chest, 0.3);
  _n.subVectors(eye, at);
  const far = _n.length();
  const near = Math.min(1.2, far * 0.6);
  at.addScaledVector(_n, near / Math.max(far, 0.01));
  ctx.fx.star?.(at, clamp((far - near) * 0.55, 0.35, 3.2) * (crush ? 1.2 : 1), 0.13, tellColor(crush), 2);
}

/** What the co-op host's side of the wire does for a duel. */
export interface DuelNet {
  dealt(p: PlayerSystem, blow: BlowId): void;
  arms(how: 'block' | 'parry'): void;
  fly(kind: 'wave' | 'drag', pos: THREE.Vector3, dir: THREE.Vector3): void;
  weaponOf(p: PlayerSystem): string | undefined;
}
/** The manager with somebody on the floor, for the co-op world to read. */
export const liveDuels: { m: DuelistManager | null } = { m: null };

export interface DuelStats { hit: number; block: number; broken: number; parry: number; dodged: number; cut: number; turned: number }

/** What a teammate's screen is told of besides the pose (net/world/overtimeBosses.ts). */
export type DuelNote = 'crash' | 'cut' | 'block' | 'parry' | 'turn' | 'kindle' | 'broken' | 'open' | 'warn' | 'warnCrush';

export class DuelistManager {
  readonly duels: Duel[] = [];
  readonly eye = new THREE.Vector3();
  readonly stats: DuelStats = { hit: 0, block: 0, broken: 0, parry: 0, dodged: 0, cut: 0, turned: 0 };
  /** Co-op host: sends what `note` hears. */
  onNote: ((what: DuelNote, d: Duel, k: number, at?: THREE.Vector3) => void) | null = null;
  /** Co-op host: the teammates' side of it (net/world/duelists.ts). */
  net: DuelNet | null = null;
  private readonly flying: Flying[] = [];
  private pending: DuelistId[] = [];
  private pendingIn = 0;
  private roundOn = false;
  private ordered = false;
  private readonly solo: PlayerSystem[] = [];
  private lastWave = 0;

  constructor(readonly ctx: Ctx, private readonly o: Outpost | null, private readonly manager: EnemyManager) {
    if (DEV_TOOLS && typeof window !== 'undefined') (window as unknown as { __duels?: DuelistManager }).__duels = this;
  }

  get w(): AiWorld {
    return this.manager.w;
  }

  hooks(): OvertimeHooks {
    return {
      round: r => this.onRound(r),
      update: dt => this.update(dt),
      holdsClear: () => this.active,
    };
  }

  /** Somebody is here, or on his way in. */
  get active(): boolean {
    return this.pending.length > 0 || this.duels.some(d => d.e.alive);
  }

  private onRound(r: OvertimeRound): void {
    this.pending = r.duel ? [...r.duel] : [];
    this.roundOn = this.pending.length > 0;
    this.ordered = false;
    // The first of the men are in before him: he walks out into something.
    this.pendingIn = 5;
  }

  /** General Whitcombe tells his own men, and what he tells them is what they do (`duelHush`). */
  private order(who: readonly DuelistId[]): void {
    this.say('WHITCOMBE', who.length > 1
      ? 'All units. Both swordsmen are coming through the gate. Give them room, and hold your fire on anyone who meets them with a blade.'
      : who[0] === 'retainer'
        ? 'All units. A swordsman is coming through the gate. He is ours. Give him room, and hold your fire on anyone who meets him with a blade.'
        : 'All units. The Incumbent is coming through the gate. Give him room, and hold your fire on anyone who meets him with a blade.');
  }

  private finder: RouteFinder | null = null;
  /** The Garrison's own planner, or one of his own where there is no Garrison. */
  routes(): RouteFinder {
    const theirs = this.o?.routes ?? this.manager.outpost?.routes;
    if (theirs?.ready) return theirs;
    if (!this.finder) {
      this.finder = new RouteFinder();
      this.finder.build(this.ctx.world.nav as unknown as NavGrid);
    }
    return this.finder;
  }

  /** The gate furthest from the player, on foot, like everybody. */
  private arrive(id: DuelistId): boolean {
    const gate = new THREE.Vector3();
    const nav = this.ctx.world.nav;
    if (!this.o?.commander?.farGate(gate)) {
      const p = this.ctx.player.position;
      if (!nav.nearest(_v.set(p.x + 20, p.y, p.z + 10), 14, gate)) return false;
    }
    return this.spawnAt(id, gate) !== null;
  }

  /** Puts one on the floor at `at`. Overtime and the Test Range both come here. */
  spawnAt(id: DuelistId, at: THREE.Vector3, aiOn = true): Duel | null {
    const { ctx, manager } = this;
    const archetype = BODY[id];
    if (!ctx.characters.has?.(archetype)) return null;
    // A Husk has no squad, no wounds of a soldier's and no morale: a clean body to dress.
    const e = manager.spawn('husk', at);
    if (!e) return null;
    const sheet = SHEETS[id];
    if (!dressDuelist(e, id, ctx, manager)) {
      manager.despawn(e);
      return null;
    }
    const look = bladeLook(e.char)!;
    e.health = e.maxHealth;
    e.damageMul = e.speedMul = 1;
    e.score = sheet.score;
    // Jump pads and ledges are nothing to either of them.
    e.footbound = false;
    for (const region of e.limbHp.keys()) e.limbHp.set(region, 1e9);
    const p = ctx.player.position;
    e.yaw = Math.atan2(p.x - at.x, p.z - at.z);
    const duel = new Duel(id, e, this, look);
    e.boss = duel;
    e.blade = duel;
    e.dummy = !aiOn;
    e.bossSegments = duel.segments();
    liveDuels.m = this;
    this.duels.push(duel);
    bladesOut.n = this.duels.length;
    ctx.audio.play('boss_intro', { position: at, volume: 0.8 });
    if (aiOn) duel.fencer.enter();
    else duel.fencer.state = 'enter';
    return duel;
  }

  /** Is the other one in the middle of something? They come one at a time, however they feel about it. */
  taken(d: Duel): boolean {
    return this.duels.some(o => o !== d && o.e.alive && !o.dead && (o.fencer.busy || o.fencer.kneeling) && o.e.position.distanceToSquared(this.w.player.position) < 14 * 14);
  }

  /** The player at this machine. In co-op the enemies' own `ctx.player` is whoever is being fought. */
  get me(): PlayerSystem {
    return this.ctx.coop?.world?.me ?? this.ctx.player;
  }

  players(): readonly PlayerSystem[] {
    const all = everyPlayer(this.w);
    if (all) return all;
    // Alone, or on a hologram's turn, the one he is fighting.
    this.solo[0] = this.w.ctx.player;
    return this.solo;
  }

  /** Deals a blow and reads back what the player's own guard made of it. */
  hurt(p: PlayerSystem, id: BlowId, from: THREE.Vector3): 'parry' | 'block' | 'broken' | 'hit' | 'miss' | 'sent' {
    blowLanded.result = null;
    const mine = p === this.me;
    if (!mine) this.net?.dealt(p, id);
    p.takeDamage({ amount: BLOWS[id].damage, from: _w.copy(from), type: 'melee', source: id });
    if (!mine) return 'sent';
    return blowLanded.result ?? 'miss';
  }

  /** A teammate's machine has answered for a blow he was dealt. */
  answered(blow: BlowId, met: 'parry' | 'block' | 'broken' | 'hit'): void {
    this.stats[met]++;
    const id: DuelistId = blow.startsWith('duel_retainer') ? 'retainer' : 'incumbent';
    const d = this.duels.find(o => o.id === id && o.e.alive && !o.dead);
    d?.fencer.met(met, BLOWS[blow]);
    if (met === 'parry') d?.beaten(false);
  }

  /** The player at this machine has just pressed: a blow landing on them now is turned. */
  turning(): boolean {
    return this.ctx.weapons?.turning ?? false;
  }

  /** Is it worth holding a blow back for a late press? Not with a guard already up, nor for anyone hammering the button. */
  waits(p: PlayerSystem): boolean {
    const w = this.ctx.weapons;
    return p === this.me && !w?.turning && !w?.guarding && (w?.turnsLate ?? false);
  }

  /** A breath of slow motion for a parry, so that the opening is seen before it has to be used. Alone only, as `fell`. */
  breath(): void {
    if (this.ctx.coop?.world || this.ctx.time.scaleLock || this.slowLeft > 0) return;
    this.slow('duelParry', 0.3, 0.34, 0.25);
  }

  private slowing = '';
  private slow(id: string, scale: number, seconds: number, out: number): void {
    if (this.slowing && this.slowing !== id) this.ctx.time.popScale(this.slowing);
    this.slowing = id;
    this.slowLeft = seconds;
    this.ctx.time.pushScale(id, scale, 0.03, out);
  }

  /** The round or the swing was fired by the player at this machine. */
  byLocal(d: DamageInfo): boolean {
    return d.from === undefined;
  }

  ray(from: THREE.Vector3, dir: THREE.Vector3, dist: number): boolean {
    const { physics } = this.ctx;
    if (typeof physics.raycastInto === 'function') return physics.raycastInto(from, dir, dist, CG.World, _hit);
    const h = physics.raycast(from, dir, dist, CG.World);
    if (!h) return false;
    _hit.point.copy(h.point);
    _hit.normal.copy(h.normal);
    _hit.distance = h.distance;
    _hit.surface = h.surface;
    _hit.collider = h.collider;
    return true;
  }

  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    return this.w.director.clearLine(a, b);
  }

  fly(f: Flying): void {
    this.flying.push(f);
  }

  note(what: DuelNote, d: Duel, k: number, at?: THREE.Vector3): void {
    if (what === 'cut') this.stats.cut++;
    this.onNote?.(what, d, k, at);
  }

  say(speaker: string, text: string): void {
    const comms = this.o?.comms;
    if (comms?.relay) comms.relay(text, null, speaker);
    else this.ctx.hud.feed(`${speaker}: ${text}`, '#dbe6f0');
  }

  fell(d: Duel): void {
    const { ctx } = this;
    ctx.audio.play('boss_death', { position: d.e.center, volume: 0.7 });
    // A breath of slow motion for the last cut. In co-op the slow motion is the team's and is not started here.
    if (!ctx.coop?.world && !ctx.time.scaleLock) this.slow('duelFell', 0.35, 0.55, 0.4);
    for (let i = this.flying.length - 1; i >= 0; i--) if (this.flying[i]!.owner === d) this.flying.splice(i, 1);
  }

  private slowLeft = 0;

  update(dt: number): void {
    const { ctx } = this;
    if (this.slowLeft > 0 && (this.slowLeft -= ctx.time.realDt) <= 0) ctx.time.popScale(this.slowing);
    if (!this.duels.length && !this.pending.length && !this.flying.length) {
      duelHush.who.clear();
      return this.falling(dt);
    }
    this.eye.copy(this.me.eye);
    if (this.pending.length && (this.pendingIn -= dt) <= 0) {
      if (!this.ordered) {
        this.ordered = true;
        this.order(this.pending);
      }
      const id = this.pending[0]!;
      this.pendingIn = this.arrive(id) ? 2.5 : 1;
      if (this.duels.some(d => d.id === id && d.e.alive)) this.pending.shift();
    }
    for (let i = this.duels.length - 1; i >= 0; i--) {
      const d = this.duels[i]!;
      if (d.dead || !d.e.alive) {
        // Killed past the filter (an execution, a pit): the same end, without the slow motion.
        if (!d.dead) {
          d.dead = true;
          if (!d.held) this.dropSword(d);
          ctx.audio.play('boss_death', { position: d.e.center, volume: 0.6 });
        }
        d.gone();
        this.duels.splice(i, 1);
        bladesOut.n = this.duels.length;
        if (!this.active && this.roundOn) this.roundOn = false;
        continue;
      }
      if (d.held && !d.e.scriptedNpc) d.resume();
      d.late(dt);
    }
    this.falling(dt);
    this.fliers(dt);
    this.hush();
  }

  /** The Garrison gives a sword fight room: nobody shoots a man who has put his gun away for it. */
  private hush(): void {
    const { who } = duelHush;
    who.clear();
    if (!this.duels.length) return;
    for (const p of this.players()) {
      const id = p === this.me ? this.ctx.weapons?.current : this.net?.weaponOf(p);
      if (!id || WEAPONS[id as keyof typeof WEAPONS]?.mode !== 'melee') continue;
      if (this.duels.some(d => d.e.alive && d.e.position.distanceToSquared(p.position) < 11 * 11)) who.add(p);
    }
  }

  private fliers(dt: number): void {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]!;
      const { step, over } = f.flight.reach(this.ctx, dt);
      const spent = this.meetFlier(f, step);
      if (f.flight.advance(this.ctx, step) || over || spent) this.flying.splice(i, 1);
    }
  }

  /** Whoever it crosses this frame. True when it is done. */
  private meetFlier(f: Flying, step: number): boolean {
    const { pos, dir, kind } = f.flight;
    if (f.back) {
      const { e } = f.owner;
      if (!e.alive || f.owner.dead || pos.distanceTo(e.center) > 1.5 + step) return false;
      // His own cut, home again.
      f.owner.fencer.returned();
      this.ctx.fx.sparks(e.center, _n.copy(dir).negate(), 34, 0xffd0c0);
      f.owner.sound('katana_deflect_parry', 1, 0.7);
      return true;
    }
    const half = (kind === 'wave' ? WAVE : DRAG).half;
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const ux = dir.x / flat, uz = dir.z / flat;
    for (const p of this.players()) {
      if (!p.alive || f.hit.has(p)) continue;
      const dx = p.position.x - pos.x, dz = p.position.z - pos.z;
      const along = dx * ux + dz * uz;
      if (along < -0.3 || along > step + 0.45 || Math.abs(dx * uz - dz * ux) > half) continue;
      if (kind === 'drag') {
        if (p.position.y > pos.y + DRAG.hop || p.state === 'dash') continue;
        f.hit.add(p);
        this.stats.hit++;
        p.takeDamage({ amount: BLOWS[QUAKED].damage, from: _w.copy(pos), type: 'crush', source: QUAKED });
        p.launch(_launch.set(ux * 3, 7, uz * 3));
        continue;
      }
      const low = p.state === 'slide' || p.state === 'crouch';
      if (pos.y < p.position.y - 0.1 || pos.y > p.position.y + (low ? 1 : 1.9) || p.state === 'dash') continue;
      f.hit.add(p);
      _to.copy(p.position).addScaledVector(dir, -3);
      if (f.owner.deliver(p, SPECIAL.wave, _to) !== 'parry') return true;
      // Turned: it goes home, faster than it came.
      f.back = true;
      f.flight.gone = 0;
      f.flight.pace = 1.5;
      dir.subVectors(f.owner.e.center, pos).normalize();
      return false;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // A sword nobody is holding
  // -------------------------------------------------------------------------------------------------------------------------

  private readonly dropped: { mesh: THREE.Mesh; owner: Duel | null; vel: THREE.Vector3; spin: THREE.Vector3; lie: THREE.Quaternion; floor: number; still: boolean }[] = [];

  /** It leaves his hand where it was, turns over once, and lies on the floor until the round is over. */
  dropSword(d: Duel): void {
    const from = d.look.sword;
    if (!from.visible) return;
    if (this.dropped.length >= 4) this.dropped.shift()!.mesh.removeFromParent();
    const { sword, hot } = swordMesh(this.ctx, d.look.id);
    hot.visible = d.look.hot.visible;
    from.updateWorldMatrix(true, false);
    from.matrixWorld.decompose(sword.position, sword.quaternion, sword.scale);
    this.ctx.render.scene.add(sword);
    from.visible = false;
    const g = this.ctx.world.nav.groundHeight(sword.position.x, d.e.position.y + 0.9, sword.position.z);
    // Flat on its side, the point the way it was going.
    _v.set(0, 1, 0).applyQuaternion(sword.quaternion).setY(0);
    if (_v.lengthSq() < 1e-3) _v.set(Math.cos(d.e.yaw), 0, -Math.sin(d.e.yaw));
    _v.normalize();
    _m.makeBasis(UP, _v, _n.crossVectors(UP, _v));
    this.dropped.push({
      mesh: sword, owner: d, vel: new THREE.Vector3(_v.x * 0.8, 1.6, _v.z * 0.8), spin: new THREE.Vector3(2, 1, 3),
      lie: new THREE.Quaternion().setFromRotationMatrix(_m), floor: (Number.isNaN(g) ? d.e.position.y : g) + 0.03, still: false,
    });
  }

  pickUp(d: Duel): void {
    const i = this.dropped.findIndex(x => x.owner === d);
    if (i < 0) return;
    this.dropped[i]!.mesh.removeFromParent();
    this.dropped.splice(i, 1);
  }

  private falling(dt: number): void {
    for (const s of this.dropped) {
      if (s.still) continue;
      const { mesh } = s;
      s.vel.y -= 14 * dt;
      mesh.position.addScaledVector(s.vel, dt);
      const near = clamp(1 - (mesh.position.y - s.floor) / 0.9, 0, 1);
      mesh.quaternion.slerp(s.lie, Math.min(1, near * 14 * dt));
      if (mesh.position.y > s.floor) continue;
      mesh.position.y = s.floor;
      if (s.vel.y < -1.4) {
        this.ctx.audio.play('claymore_hit_wall', { position: mesh.position, volume: 0.4, pitch: 1.5 });
        s.vel.set(s.vel.x * 0.4, -s.vel.y * 0.22, s.vel.z * 0.4);
        continue;
      }
      s.vel.set(0, 0, 0);
      if (mesh.quaternion.angleTo(s.lie) < 0.02) s.still = true;
      else mesh.quaternion.slerp(s.lie, Math.min(1, 16 * dt));
    }
  }

  reset(): void {
    for (const s of this.dropped) s.mesh.removeFromParent();
    this.dropped.length = 0;
    for (const d of this.duels) d.gone();
    this.duels.length = this.flying.length = bladesOut.n = 0;
    this.pending = [];
    this.roundOn = false;
    duelHush.who.clear();
    if (this.slowLeft > 0) this.ctx.time.popScale(this.slowing);
    this.slowLeft = 0;
  }

  /** Test Range: takes them off the floor. */
  clearAll(): void {
    for (const d of this.duels) if (d.e.alive) this.manager.despawn(d.e);
    this.reset();
  }
}

/**
 * Turns a bare body into him: model, armour, name and bar. The host's man and a guest's copy of him are dressed by the same
 * hands. False while his model is still on its way in.
 */
export function dressDuelist(e: Enemy, id: DuelistId, ctx: Ctx, manager: EnemyManager): boolean {
  const body = BODY[id];
  if (!ctx.characters.has?.(body)) return false;
  e.def = sheetDef(id);
  swapEnemyArchetype(e, ctx, body, { clearPlates: true });
  if (!bladeLook(e.char)) return false;
  e.maxHealth = SHEETS[id].health;
  e.isBoss = true;
  e.attacks = [];
  e.behaviours = [];
  e.behaviour = null;
  e.displayName = SHEETS[id].name;
  manager.fitPlates(e, platesOf(id));
  return true;
}

/** His plates as the armour system wants them: strengths as shares of his health. */
export function platesOf(id: DuelistId): PlateSpec[] {
  const body = BODY[id];
  const rows = BLADE_SLOTS[body];
  return bladeSlots(body).map((slot: BladeSlot) => {
    const [bone, region, hp, facing] = rows[slot]!;
    return {
      eliteSlot: slot, bone, regions: [region], hp: hp / SHEETS[id].health, paint: BLADE_PAINT[body], shape: 'slab', facing,
      offset: [0, 0, 0], size: [0, 0, 0],
    } as unknown as PlateSpec;
  });
}

const defs = new Map<DuelistId, EnemyDef>();
function sheetDef(id: DuelistId): EnemyDef {
  const had = defs.get(id);
  if (had) return had;
  const s = SHEETS[id];
  const big = id === 'incumbent';
  const def: EnemyDef = {
    ...ENEMIES.husk,
    name: s.name, hp: s.health, score: s.score, speed: s.pace.run, accel: 11, turn: 8,
    radius: big ? 0.75 : 0.55, contactRadius: big ? 0.55 : 0.42, eyeHeight: big ? 2.05 : 1.75, chest: big ? 1.6 : 1.35,
    mass: s.mass, poise: 9999, ducks: 1.85, limbFrac: 1e6, headPool: 1e6, headPoolFixed: true, fixedStats: true, mindless: false,
    behaviours: [], attacks: [], voice: ENEMIES.trooper.voice, plates: undefined, loop: undefined,
    footfall: big ? { sound: 'juggernaut_step', pitch: 1.25, volume: 0.55, impulse: 0.8 } : undefined,
  };
  defs.set(id, def);
  return def;
}

export { DUELISTS, blowOf };
