/**
 * Co-op: Overtime's two swordsmen (docs/notes/duelists.md). The host fights them: where they stand, what they do, what they cut
 * and how much nerve they have left. A guest gets their bodies from the ordinary snapshots, and from here what those do not
 * carry: which man it is, the move he is in and how far into it, and whether his blade burns.
 *
 * A blow on a guest is the ordinary `hurt`. Only that guest's own machine knows whether a parry was up, so it says back what
 * became of it (`met`), and the host staggers him or not. The other way round, a guest's swing is the ordinary claim; the host
 * says when his blade was in it (`fx`), and the guest whose swing it was feels it in their arms.
 */
import * as THREE from 'three';
import { BladeTrail } from '../../characters/blade/trail';
import { BladeWarn, tellColor } from '../../characters/blade/warn';
import { SWORDS } from '../../characters/blade/swords';
import { bladeLook, type BladeLook } from '../../characters/blade/kit';
import type { HumanoidAnimator } from '../../characters/animation/HumanoidAnimator';
import type { PlayerSystem } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import { blowOf, BLOWS, DUELISTS, LEAD, type BlowId, type DuelistId } from '../../enemies/outpost/overtime/bosses/duel/numbers';
import { clipFor, FOOTING, swordOpts } from '../../enemies/outpost/overtime/bosses/duel/clips';
import {
  duelSegments, dressDuelist, Flight, liveDuels, TELL_GAIN, TRAIL, trailSpan, warnFx, type Duel, type DuelNet, type DuelNote,
} from '../../enemies/outpost/overtime/bosses/duel/duelists';
import { deflectFx } from '../../weapons/melee/show';
import { blowLanded, type BlowMet } from '../../weapons/melee/bladeGuard';
import type { WorldContext, WorldModule } from './context';
import type { Replicas } from './replicas';
import type { Targeting } from './targeting';
import { validVec, type Vec } from './wire';

/** One swordsman on the wire: who, his move and its count (so the same move twice is two), seconds in, turned about, alight, nerve gone 0..1, on his knees. */
export interface DuelWire { u: number; d: 0 | 1; c: string; n: number; t: number; m?: 1; h?: 1; s: number; k?: 1 }
const NOTES: readonly DuelNote[] = ['crash', 'cut', 'block', 'parry', 'turn', 'kindle', 'broken', 'warn', 'warnCrush'];
const RESULTS: readonly (BlowMet | 'hit')[] = ['parry', 'block', 'broken', 'hit'];

export type DuelistsEvent =
  | { t: 'otduel'; op: 'state'; list: DuelWire[] }
  | { t: 'otduel'; op: 'fx'; u: number; w: number; p: Vec }
  | { t: 'otduel'; op: 'arms'; w: 'block' | 'parry' }
  | { t: 'otduel'; op: 'fly'; k: 0 | 1; p: Vec; v: Vec }
  | { t: 'otduel'; op: 'met'; b: string; r: BlowMet | 'hit' };

/** Milliseconds between states while nothing changes. A change goes at once. */
const SEND_MS = 200;
/** How long after a blow its answer is still taken, milliseconds. */
const ANSWER_MS = 1500;

const _at = new THREE.Vector3();
const _n = new THREE.Vector3();
const _launch = new THREE.Vector3();
const vec = (v: THREE.Vector3): Vec => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];

interface Copy { uid: number; id: DuelistId; enemy: Enemy; look: BladeLook; trail: BladeTrail; warn: BladeWarn; n: number; hot: boolean }

export class DuelistsNet implements WorldModule, DuelNet {
  readonly stats = { sent: 0, recv: 0, answers: 0, dressed: 0 };
  // Host.
  private lastSend = -Infinity;
  private lastSig = '';
  private had = false;
  /** Blows dealt to guests and not yet answered for. */
  private readonly owed: { peer: string; blow: BlowId; until: number }[] = [];
  // Guest.
  private list: DuelWire[] = [];
  private readonly copies = new Map<number, Copy>();
  private readonly flights: Flight[] = [];
  private readonly eye = new THREE.Vector3();

  /** `applying`: the guest whose claim the host is working on (claims.ts). */
  constructor(private readonly w: WorldContext, private readonly replicas: Replicas, private readonly targeting: Targeting, private readonly applying: () => string | null) {
    if (w.hosting) {
      w.router.host('otduel', (value, from, now) => { if (value.op === 'met') this.metIn(value, from, now); });
      return;
    }
    w.router.guest('otduel', value => {
      if (value.op === 'state') this.stateIn(value.list);
      else if (value.op === 'fx') this.fxIn(value);
      else if (value.op === 'arms') { if (value.w === 'block' || value.w === 'parry') w.ctx.weapons?.bladeMet?.(value.w); }
      else if (value.op === 'fly' && validVec(value.p) && validVec(value.v)) {
        this.flights.push(new Flight(value.k === 1 ? 'drag' : 'wave', new THREE.Vector3(...value.p), new THREE.Vector3(...value.v).normalize()));
        if (this.flights.length > 8) this.flights.shift();
      }
    });
    targeting.afterHurt = (source, from) => this.hurt(source, from);
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Host
  // -------------------------------------------------------------------------------------------------------------------------

  update(now: number): void {
    if (!this.w.hosting || !this.w.ready) return;
    const m = liveDuels.m;
    if (m && m.net !== this) {
      m.net = this;
      m.onNote = (what, d, _k, at) => {
        const i = NOTES.indexOf(what);
        if (i >= 0) this.w.send({ t: 'otduel', op: 'fx', u: d.e.uid, w: i, p: vec(at ?? d.e.center) });
      };
    }
    this.push(now);
  }

  private wires(): DuelWire[] {
    const out: DuelWire[] = [];
    for (const d of liveDuels.m?.duels ?? []) if (d.e.alive && !d.dead) out.push(this.wire(d));
    return out;
  }

  private wire(d: Duel): DuelWire {
    const f = d.fencer;
    return {
      u: d.e.uid, d: d.id === 'retainer' ? 0 : 1, c: d.clip, n: d.clipN, t: Math.round(d.clipT * 100) / 100,
      ...(f.mirror ? { m: 1 as const } : {}), ...(d.hot ? { h: 1 as const } : {}), s: Math.round((f.composure / f.sheet.composure.most) * 100) / 100, ...(f.kneeling ? { k: 1 as const } : {}),
    };
  }

  private push(now: number, to?: string): void {
    const list = this.wires();
    if (!list.length && !this.had && !to) return;
    const sig = list.map(d => `${d.u}:${d.c}:${d.n}:${d.h ?? 0}:${d.k ?? 0}`).join('|');
    if (!to && sig === this.lastSig && now - this.lastSend < SEND_MS) return;
    this.had = list.length > 0;
    if (!to) {
      this.lastSig = sig;
      this.lastSend = now;
    }
    this.w.send({ t: 'otduel', op: 'state', list }, to);
    this.stats.sent++;
  }

  catchUp(id: string): void {
    if (this.w.hosting && (liveDuels.m?.duels.length ?? 0) > 0) this.push(performance.now(), id);
  }

  /** A blow went to this guest as a `hurt`. His own screen has the last word on it. */
  dealt(p: PlayerSystem, blow: BlowId): void {
    const peer = this.targeting.peerOf(p);
    if (!peer) return;
    const until = performance.now() + ANSWER_MS;
    this.owed.push({ peer, blow, until });
    if (this.owed.length > 16) this.owed.shift();
  }

  /** The guest whose swing he met: his arms, not everybody's. */
  arms(how: 'block' | 'parry'): void {
    const peer = this.applying();
    if (peer) this.w.send({ t: 'otduel', op: 'arms', w: how }, peer);
  }

  weaponOf(p: PlayerSystem): string | undefined {
    const peer = this.targeting.peerOf(p);
    return peer ? this.w.session.remotes.get(peer)?.buffer.latest?.()?.pose.weapon : undefined;
  }

  fly(kind: 'wave' | 'drag', pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.w.send({ t: 'otduel', op: 'fly', k: kind === 'drag' ? 1 : 0, p: vec(pos), v: vec(dir) });
  }

  private metIn(value: Extract<DuelistsEvent, { op: 'met' }>, from: string, now: number): void {
    if (!RESULTS.includes(value.r) || !Object.hasOwn(BLOWS, value.b)) return;
    // Only a blow that was dealt to them, once.
    const i = this.owed.findIndex(o => o.peer === from && o.blow === value.b && now <= o.until);
    if (i < 0) return;
    this.owed.splice(i, 1);
    this.stats.answers++;
    liveDuels.m?.answered(value.b as BlowId, value.r);
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Guest
  // -------------------------------------------------------------------------------------------------------------------------

  private stateIn(list: unknown): void {
    if (!Array.isArray(list)) return;
    this.stats.recv++;
    this.list = list.slice(0, 4).filter((d: DuelWire) => d && Number.isInteger(d.u) && (d.d === 0 || d.d === 1) && typeof d.c === 'string' && Number.isFinite(d.t) && Number.isFinite(d.s));
    for (const d of this.list) {
      const c = this.copies.get(d.u);
      if (c) this.show(c, d);
    }
  }

  private show(c: Copy, d: DuelWire): void {
    const anim = c.enemy.char.anim as unknown as HumanoidAnimator;
    if (d.n !== c.n) {
      const clip = clipFor(c.look.id, d.c);
      c.n = d.n;
      if (d.c !== 'iai') this.calm(c);
      if (clip) anim.playMove(clip, { mix: 0.08, mirror: d.m === 1, target: this.eye, sword: swordOpts(c.look) });
    }
    // He is as far into it as the host's was when this left: a move is never restarted, only nudged.
    if (!clipFor(c.look.id, d.c)?.loop && anim.move && Math.abs(anim.move.t - d.t) > 0.12) anim.syncMove(d.t);
    if (d.h === 1 && !c.hot) {
      c.hot = c.look.hot.visible = true;
      if (!c.warn.lit) this.calm(c);
    }
    c.enemy.bossSegments = duelSegments(c.enemy.health / Math.max(1, c.enemy.maxHealth), 1 - d.s, d.k === 1);
  }

  private calm(c: Copy): void {
    c.warn.off();
    const T = TRAIL[c.id];
    c.trail.setColor(c.hot ? T.hot : T.cold, c.hot ? T.hotGain : T.gain);
  }

  /** Guest, every frame, before the copies are drawn. */
  animate(dt: number): void {
    if (this.w.hosting) return;
    const { ctx } = this.w;
    this.eye.copy(ctx.player.eye);
    for (const d of this.list) {
      if (this.copies.has(d.u)) continue;
      const enemy = this.replicas.map.get(d.u)?.enemy;
      if (!enemy?.alive) continue;
      const id = DUELISTS[d.d]!;
      if (!dressDuelist(enemy, id, ctx, this.w.manager)) continue;
      const look = bladeLook(enemy.char)!;
      const trail = new BladeTrail(TRAIL[id].cold);
      trail.gain = TRAIL[id].gain;
      ctx.render.scene.add(trail.mesh);
      const c: Copy = { uid: d.u, id, enemy, look, trail, warn: new BladeWarn(look.sword, SWORDS[look.id].tip), n: -1, hot: false };
      this.copies.set(d.u, c);
      this.stats.dressed++;
      (enemy.char.anim as unknown as HumanoidAnimator).scriptPosture(FOOTING[look.id], 8);
      this.show(c, d);
    }
    for (const [uid, c] of this.copies) {
      if (!c.enemy.alive || c.enemy.uid !== uid || !this.replicas.map.has(uid)) {
        (c.enemy.char?.anim as unknown as HumanoidAnimator | undefined)?.endMove?.(0.08);
        c.trail.dispose();
        c.warn.dispose();
        this.copies.delete(uid);
        continue;
      }
      const [from, to] = trailSpan(c.id);
      c.trail.update(c.look.sword, from, to, dt);
      c.warn.update(dt);
    }
    for (let i = this.flights.length - 1; i >= 0; i--) if (this.flights[i]!.step(ctx, dt)) this.flights.splice(i, 1);
  }

  private fxIn(value: Extract<DuelistsEvent, { op: 'fx' }>): void {
    if (!validVec(value.p)) return;
    const what = NOTES[value.w];
    const { ctx } = this.w;
    const c = this.copies.get(value.u);
    _at.set(...value.p);
    _n.copy(ctx.player.eye).sub(_at).normalize();
    if (what === 'warn' || what === 'warnCrush') {
      if (c) warnFx(ctx, _at, what === 'warnCrush', c.enemy.center);
      c?.warn.start(what === 'warnCrush', LEAD);
      c?.trail.setColor(tellColor(what === 'warnCrush'), TELL_GAIN);
    } else if (what === 'cut') deflectFx(ctx, _at, _n.negate(), false, true);
    else if (what === 'block' || what === 'parry') ctx.fx.sparks(_at, _n, what === 'parry' ? 30 : 16, 0xdfeaff);
    else if (what === 'turn') {
      ctx.fx.sparks(_at, _n, 34, 0xffe0b0);
      ctx.fx.ring(_at, _n, 0xdfeaff, 1.3);
    } else if (what === 'kindle' && c) ctx.fx.ring(c.enemy.center, _n.set(0, 1, 0), TRAIL[c.id].hot, 3.2);
    else if (what === 'crash') ctx.fx.smoke(_at, 0x8a909a, 1.6, 0.9);
    else if (what === 'broken' && _at.distanceTo(ctx.player.position) < 14) ctx.hud.callout?.('COMPOSURE BROKEN');
  }

  /** A blow the host dealt this player has been taken, held or turned here: say which, and be thrown by it if it landed. */
  private hurt(source: string, from: THREE.Vector3): void {
    const blow = blowOf(source);
    const r = blowLanded.result;
    if (!blow || !r) return;
    blowLanded.result = null;
    const { ctx } = this.w;
    if (blow.parried > 0 || source === 'duel_incumbent_charge') this.w.send({ t: 'otduel', op: 'met', b: source, r });
    if ((r !== 'hit' && r !== 'broken') || blow.knock <= 0) return;
    const p = ctx.player;
    _launch.set(p.position.x - from.x, 0, p.position.z - from.z);
    const d = _launch.length();
    if (d < 0.01) return;
    const k = r === 'broken' ? 0.7 : 1;
    p.launch(_launch.multiplyScalar((blow.knock * k) / d).setY(blow.knock * 0.3 * k));
  }

  dispose(): void {
    for (const c of this.copies.values()) {
      c.trail.dispose();
      c.warn.dispose();
    }
    this.copies.clear();
    this.flights.length = 0;
    if (liveDuels.m?.net === this) {
      liveDuels.m.net = null;
      liveDuels.m.onNote = null;
    }
  }
}

export const DUELISTS_WIRE: import('../pressure').WireClasses<DuelistsEvent> = { otduel: 'fact' };
