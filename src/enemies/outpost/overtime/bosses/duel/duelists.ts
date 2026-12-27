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
import { canWalk, leapTo, updateMovement } from '../../../../movement';
import { BLADE_SLOTS, bladeSlots, type BladeSlot } from '../../../../../characters/blade/ids';
import { BLADE_PAINT, bladeLook, swordMesh, type BladeLook } from '../../../../../characters/blade/kit';
import { SWORDS } from '../../../../../characters/blade/swords';
import { BladeTrail } from '../../../../../characters/blade/trail';
import type { HumanoidAnimator } from '../../../../../characters/animation/HumanoidAnimator';
import { CG, type Ctx, type DamageInfo, type PlayerSystem, type RayHit } from '../../../../../core/contracts';
import type { GoreRegion } from '../../../../../characters/rig';
import { DEV_TOOLS } from '../../../../../core/devflags';
import { WEAPONS } from '../../../../../weapons/data';
import { blowLanded } from '../../../../../weapons/melee/bladeGuard';
import { deflectFx } from '../../../../../weapons/melee/show';
import type { Outpost } from '../../../index';
import type { OvertimeHooks } from '../../loop';
import { swapEnemyArchetype } from '../../models';
import type { OvertimeRound } from '../../plan';
import { Fencer, SPECIAL, type Line, type Orders, type Sense, type Swing } from './brain';
import { clipFor, FOOTING, swordOpts } from './clips';
import {
  blowOf, BLOWS, BODY, CHARGE, DRAG, DRAW, DUELISTS, LEAP, QUAKE, SHEETS, WAVE, type BlowId, type DuelistId, type Strike,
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
const COLOR: Readonly<Record<DuelistId, { trail: number; hot: number; glint: number }>> = {
  retainer: { trail: 0xb9c4d6, hot: 0xff2a22, glint: 0xdfe9ff },
  incumbent: { trail: 0x9fd0ff, hot: 0x9fd0ff, glint: 0xaadcff },
};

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

interface Flying {
  kind: 'wave' | 'drag';
  owner: Duel;
  readonly pos: THREE.Vector3;
  readonly dir: THREE.Vector3;
  gone: number;
  drawn: number;
  /** Turned round by a parry: it is the player's now. */
  back: boolean;
  readonly hit: Set<PlayerSystem>;
}

export class Duel implements Orders, BossController, Bladework {
  readonly fencer: Fencer;
  readonly trail: BladeTrail;
  phase = 0;
  readonly deathSeconds = 0.05;
  readonly blastThrough: number;
  look: BladeLook;
  /** The point of the sword, for a glint to ride on. */
  private readonly point = new THREE.Object3D();
  /** What his arms are at, for a teammate's screen: the clip, and its clock. */
  clip = '';
  clipT = 0;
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
  private bootAt = 0;
  dead = false;
  /** In an execution's hands. */
  held = false;

  constructor(readonly id: DuelistId, readonly e: Enemy, private readonly m: DuelistManager, look: BladeLook, roll?: () => number) {
    this.look = look;
    this.fencer = new Fencer(id, this, roll);
    this.trail = new BladeTrail(COLOR[id].trail);
    this.trail.gain = id === 'incumbent' ? 1.3 : 0.75;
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
    this.see(e, w);
    if (!e.airborne) f.step(dt, this.sense);
    else f.t += dt;
    if (this.dead || !e.alive) return;
    this.face(e, dt);
    if (this.dashing) this.runDash(e, w, dt);
    else {
      this.feet(e, w, dt);
      if (f.state === 'charge') this.rush(e, w, dt);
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
    s.sees = e.hasLos;
    // A gap, a wall round a corner or a ledge: the way round is far longer than the line.
    s.open = Math.abs(s.rise) <= 1.7 && (p.decoy || !(e.pathDist < 900) || e.pathDist < s.dist * 1.7 + 4);
    s.alive = p.alive;
    s.aimed = e.aimedAt;
    const local = this.target === w.ctx.player;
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
    if (walk.run && (!s.sees || !s.open || s.dist > 11)) {
      e.mode = 'flow';
      e.weave = 0;
      e.pace = sheet.pace.run / e.def.speed;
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
    this.anim.playMove(k, { mix: 0.2, target: this.m.eye, sword: swordOpts(this.look) });
  }

  tell(crush: boolean): void {
    const { w } = this.m;
    // Red: no guard will hold this one. Turn it, or be somewhere else.
    w.telegraphs.glint(this.tip(_at), crush ? 0xff2018 : COLOR[this.id].glint, crush ? 1.5 : 0.7, crush ? 0.42 : 0.22, this.point);
    this.sound(crush ? 'katana_heavy_ready' : 'sword_deflect', crush ? 0.85 : 0.2, crush ? (this.id === 'retainer' ? 0.8 : 0.6) : 1.7);
  }

  strike(s: Strike): void {
    const { e } = this;
    this.sound(SWISH[s.blow] ?? 'claymore_swing_heavy', 0.95, this.id === 'retainer' ? 0.95 : 0.85);
    for (const p of this.m.players()) {
      if (!p.alive) continue;
      const dx = p.position.x - e.position.x, dz = p.position.z - e.position.z;
      const d = Math.hypot(dx, dz);
      const rise = p.position.y - e.position.y;
      if (d > s.reach + 0.35 || rise > 2 || rise < -1.6) continue;
      if (d > 0.4 && (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / d < s.cos) continue;
      // Under a waist-high cut on a slide; through any of them on a dash.
      if ((s.high && p.state === 'slide') || p.state === 'dash') {
        this.fencer.met('miss', BLOWS[s.blow]);
        this.m.stats.dodged++;
        continue;
      }
      if (!this.m.clear(e.center, _to.copy(p.position).setY(p.position.y + 1))) continue;
      this.deliver(p, s.blow, e.position);
      if (this.fencer.state === 'dead' || this.dead) return;
    }
  }

  /** One blow on one player, and what he made of it. */
  deliver(p: PlayerSystem, id: BlowId, from: THREE.Vector3): 'parry' | 'block' | 'broken' | 'hit' | 'miss' {
    const blow = BLOWS[id];
    const met = this.m.hurt(p, id, from);
    if (met === 'miss') return met;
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
    return met;
  }

  launch(what: 'wave' | 'drag' | 'quake'): void {
    const { e, m } = this;
    if (what === 'quake') {
      this.tip(_at).setY(e.position.y);
      shockwave(m.w, _at, QUAKE.radius, BLOWS[QUAKED].damage, QUAKED, BLOWS[QUAKED].knock);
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
    m.fly({ kind: what, owner: this, pos: _at.clone(), dir: _dir.clone(), gone: 0, drawn: 1, back: false, hit: new Set() });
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
    if (!w.ctx.world.nav.nearest(_to, 2.5, _to)) _to.copy(p.position);
    leapTo(e, _to, LEAP.seconds, LEAP.apex);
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
    const ledge = !canWalk(e, w, fx, fz, 0.9);
    this.blockedFor = wall || ledge ? this.blockedFor + dt : 0;
    if (!wall && !(ledge && this.blockedFor > 0.05)) return;
    e.push.set(0, 0, 0);
    if (!wall) {
      // Nothing to hit, only an edge: he pulls up short of it.
      f.halt();
      return;
    }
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
    this.fencer.unsettle(4);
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
    this.dashing = null;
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
    this.trail.setColor(COLOR[this.id].hot, this.id === 'retainer' ? 1.5 : 1.8);
    const { fx, render } = this.m.ctx;
    fx.ring(this.e.center, UP, COLOR[this.id].hot, 3.2);
    render.lights?.flash?.(this.e.center, COLOR[this.id].hot, 12, 9, 0.4);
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
    this.m.ctx.audio.play(id, { position: this.e.center, volume, pitch, pitchJitter: 0.05 });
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

  segments(): Enemy['bossSegments'] {
    const f = this.fencer;
    return [
      { label: 'CONDITION', fill: clamp(this.e.health / Math.max(1, this.e.maxHealth), 0, 1), active: !f.kneeling, broken: false },
      { label: f.kneeling ? 'COMPOSURE · BROKEN' : 'COMPOSURE', fill: clamp(1 - f.composure / f.sheet.composure.most, 0, 1), active: f.kneeling || f.composure > 0, broken: false, pale: true },
    ];
  }

  gone(): void {
    this.trail.dispose();
    this.point.removeFromParent();
  }

  late(dt: number): void {
    if (this.dead || this.held || !this.e.alive) return this.trail.clear();
    const s = SWORDS[this.look.id];
    this.trail.update(this.look.sword, s.half * 0.75, s.tip * 0.98, dt);
  }
}

export interface DuelStats { hit: number; block: number; broken: number; parry: number; dodged: number; cut: number; turned: number }

/** What a teammate's screen is told of besides the pose (net/world/overtimeBosses.ts). */
export type DuelNote = 'crash' | 'cut' | 'block' | 'parry' | 'turn' | 'kindle' | 'broken' | 'open';

export class DuelistManager {
  readonly duels: Duel[] = [];
  readonly eye = new THREE.Vector3();
  readonly stats: DuelStats = { hit: 0, block: 0, broken: 0, parry: 0, dodged: 0, cut: 0, turned: 0 };
  /** Co-op host: sends what `note` hears. */
  onNote: ((what: DuelNote, d: Duel, k: number, at?: THREE.Vector3) => void) | null = null;
  /** Co-op host: a blow on a teammate, whose own machine says what became of it. */
  onRemoteBlow: ((p: PlayerSystem, d: DuelistId, blow: BlowId, from: THREE.Vector3) => void) | null = null;
  private readonly flying: Flying[] = [];
  private pending: DuelistId[] = [];
  private pendingIn = 0;
  private roundOn = false;
  private ordered = false;
  private solo: PlayerSystem[] = [];
  private lastWave = 0;

  constructor(readonly ctx: Ctx, private readonly o: Outpost | null, private readonly manager: EnemyManager) {
    this.solo = [ctx.player];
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
    e.def = sheetDef(id);
    swapEnemyArchetype(e, ctx, archetype, { clearPlates: true });
    const look = bladeLook(e.char);
    if (!look) {
      manager.despawn(e);
      return null;
    }
    e.maxHealth = e.health = sheet.health;
    e.damageMul = e.speedMul = 1;
    e.score = sheet.score;
    e.isBoss = true;
    e.attacks = [];
    e.behaviours = [];
    e.behaviour = null;
    e.footbound = true;
    for (const region of e.limbHp.keys()) e.limbHp.set(region, 1e9);
    manager.fitPlates(e, platesOf(id));
    e.displayName = sheet.name;
    const p = ctx.player.position;
    e.yaw = Math.atan2(p.x - at.x, p.z - at.z);
    const duel = new Duel(id, e, this, look);
    e.boss = duel;
    e.blade = duel;
    e.dummy = !aiOn;
    e.bossSegments = duel.segments();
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

  players(): readonly PlayerSystem[] {
    return everyPlayer(this.w) ?? this.solo;
  }

  /** Deals a blow and reads back what the player's own guard made of it. */
  hurt(p: PlayerSystem, id: BlowId, from: THREE.Vector3): 'parry' | 'block' | 'broken' | 'hit' | 'miss' {
    blowLanded.result = null;
    p.takeDamage({ amount: BLOWS[id].damage, from: _w.copy(from), type: 'melee', source: id });
    if (p !== this.ctx.player) return 'hit';
    return blowLanded.result ?? 'miss';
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
    if (!ctx.coop?.world && !ctx.time.scaleLock) {
      ctx.time.pushScale('duelFell', 0.35, 0.03, 0.4);
      this.slowLeft = 0.55;
    }
    for (let i = this.flying.length - 1; i >= 0; i--) if (this.flying[i]!.owner === d) this.flying.splice(i, 1);
  }

  private slowLeft = 0;

  update(dt: number): void {
    const { ctx } = this;
    if (this.slowLeft > 0 && (this.slowLeft -= ctx.time.realDt) <= 0) ctx.time.popScale('duelFell');
    if (!this.duels.length && !this.pending.length && !this.flying.length) {
      duelHush.on = false;
      return this.falling(dt);
    }
    this.eye.copy(ctx.player.eye);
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
    let on = false;
    const id = this.ctx.weapons?.current;
    if (this.duels.length && !this.ctx.coop?.world && id && WEAPONS[id]?.mode === 'melee') {
      const p = this.ctx.player.position;
      for (const d of this.duels) if (d.e.alive && d.e.position.distanceToSquared(p) < 11 * 11) on = true;
    }
    duelHush.on = on;
  }

  private fliers(dt: number): void {
    const { ctx } = this;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]!;
      const T = f.kind === 'wave' ? WAVE : DRAG;
      let step = T.speed * dt * (f.back ? 1.5 : 1);
      let over = f.gone + step >= T.range;
      _at.copy(f.pos);
      if (f.kind === 'drag') _at.y += 0.5;
      if (this.ray(_at, f.dir, step + 0.15)) {
        step = _hit.distance;
        over = true;
        ctx.fx.sparks(_hit.point, _hit.normal, 18, 0xffd0c0);
        ctx.render.decals.add('slash', _hit.point, _hit.normal, 1.5, Math.random() * 6.28);
      }
      this.meetFlier(f, step);
      f.pos.addScaledVector(f.dir, step);
      f.gone += step;
      f.drawn += step;
      if (f.kind === 'drag') {
        const g = ctx.world.nav.groundHeight(f.pos.x, f.pos.y + 0.9, f.pos.z);
        if (Number.isNaN(g) || Math.abs(g - f.pos.y) > 0.9) over = true;
        else f.pos.y = g;
        if (f.drawn >= 0.55) {
          f.drawn = 0;
          ctx.fx.sparks(_to.copy(f.pos).setY(f.pos.y + 0.1), UP, 9, 0xbfe2ff);
          ctx.fx.dust?.(f.pos, UP, 1.1);
          ctx.render.lights?.flash?.(_to.setY(f.pos.y + 0.3), 0x9fd0ff, 5, 5, 0.16);
          ctx.render.decals.add('slash', _to.setY(f.pos.y + 0.02), UP, 0.9, Math.atan2(f.dir.x, f.dir.z));
        }
      } else if (f.drawn >= 0.75) {
        f.drawn = 0;
        // A flat crescent, lying across the way it goes.
        _left.crossVectors(UP, f.dir).normalize();
        _n.crossVectors(f.dir, _left).normalize();
        _v.copy(f.dir).multiplyScalar(Math.cos(1)).addScaledVector(_left, -Math.sin(1));
        ctx.fx.slash(_to.copy(f.pos).addScaledVector(f.dir, -1.55), _n, _v, 2, 1.7, 'wave');
      }
      if (over) this.flying.splice(i, 1);
    }
  }

  private meetFlier(f: Flying, step: number): void {
    const T = f.kind === 'wave' ? WAVE : DRAG;
    if (f.back) {
      const { e } = f.owner;
      if (!e.alive || f.owner.dead || f.pos.distanceTo(e.center) > 1.5 + step) return;
      // His own cut, home again.
      f.gone = 1e9;
      f.owner.fencer.returned();
      this.ctx.fx.sparks(e.center, _n.copy(f.dir).negate(), 34, 0xffd0c0);
      f.owner.sound('katana_deflect_parry', 1, 0.7);
      return;
    }
    for (const p of this.players()) {
      if (!p.alive || f.hit.has(p)) continue;
      const dx = p.position.x - f.pos.x, dz = p.position.z - f.pos.z;
      const flat = Math.hypot(f.dir.x, f.dir.z) || 1;
      const ux = f.dir.x / flat, uz = f.dir.z / flat;
      const along = dx * ux + dz * uz;
      if (along < -0.3 || along > step + 0.45 || Math.abs(dx * uz - dz * ux) > T.half) continue;
      if (f.kind === 'drag') {
        if (p.position.y > f.pos.y + DRAG.hop || p.state === 'dash') continue;
        f.hit.add(p);
        this.stats.hit++;
        p.takeDamage({ amount: BLOWS[QUAKED].damage, from: _w.copy(f.pos), type: 'crush', source: QUAKED });
        p.launch(_launch.set(ux * 3, 7, uz * 3));
        continue;
      }
      const y = f.pos.y;
      const low = p.state === 'slide' || p.state === 'crouch';
      if (y < p.position.y - 0.1 || y > p.position.y + (low ? 1 : 1.9) || p.state === 'dash') continue;
      f.hit.add(p);
      _to.copy(p.position).addScaledVector(f.dir, -3);
      const met = f.owner.deliver(p, SPECIAL.wave, _to);
      if (met === 'parry') {
        f.back = true;
        f.gone = 0;
        f.dir.subVectors(f.owner.e.center, f.pos).normalize();
      } else f.gone = 1e9;
      return;
    }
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
    duelHush.on = false;
    if (this.slowLeft > 0) this.ctx.time.popScale('duelFell');
    this.slowLeft = 0;
  }

  /** Test Range: takes them off the floor. */
  clearAll(): void {
    for (const d of this.duels) if (d.e.alive) this.manager.despawn(d.e);
    this.reset();
  }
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
    mass: s.mass, poise: 9999, limbFrac: 1e6, headPool: 1e6, headPoolFixed: true, fixedStats: true, mindless: false,
    behaviours: [], attacks: [], voice: ENEMIES.trooper.voice, plates: undefined, loop: undefined,
    footfall: big ? { sound: 'juggernaut_step', pitch: 1.25, volume: 0.55, impulse: 0.8 } : undefined,
  };
  defs.set(id, def);
  return def;
}

export { DUELISTS, blowOf };
