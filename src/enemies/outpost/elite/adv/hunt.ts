/**
 * The hunt (docs/notes/elite-advisors.md). An Advisor team has its own brain and takes nobody's orders: each man takes a
 * different bearing round the player, comes by ground the player cannot see, and picks his moment for a move. They never
 * shelter behind anybody, never wait, and never give up. One of them carries the injector.
 */
import * as THREE from 'three';
import { SWAGGER_CLIP } from './clips';
import type { MoveClip, MoveOpts } from '../../../../characters/animation/moveClip';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { chance, rand } from '../../../../core/math';
import type { Behaviour } from '../../../brain';
import type { Enemy } from '../../../Enemy';
import { Intel } from '../../perception';
import { soldierOf, type Soldier } from '../../soldier';
import type { OutpostSquad } from '../../squad';
import type { EliteHost, EliteSoldier } from '../module';
import type { Moves } from './moves';
import { DIVE, DODGE, HUNT, KICK, PATCH, SMOKE, STEPS, VAULT } from './numbers';
import type { PathWorld } from './path';
import { findVault, newVault } from './path';
import type { AdvisorState, Cell } from './state';

const RECENT_SHOT = 1.2;
/** Cosines: the player is looking about at him (45 degrees), and has him near his crosshair (10 degrees). */
const WATCHED = 0.707;
/** Where each man of a team of n comes from, radians from the way the player faces (pi is behind him). */
const BEARINGS: readonly (readonly number[])[] = [
  [Math.PI], [Math.PI * 0.55, -Math.PI * 0.55], [Math.PI, Math.PI * 0.5, -Math.PI * 0.5],
  [Math.PI * 0.8, -Math.PI * 0.8, Math.PI * 0.42, -Math.PI * 0.42],
];
const TRIES = [0, 0.45, -0.45, 0.95, -0.95, 1.6, -1.6] as const;
/** A low, forward, quiet way of walking. */
export const STALK: PostureShape = { ...postureShape('stand'), drop: 0.13, bend: 0.32, head: -0.06, brace: 0.5 };

const _goal = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _near = new THREE.Vector3();
const _head = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _vault = newVault();

interface Animated {
  playMove?(clip: MoveClip, opts?: MoveOpts): void;
  endMove?(seconds?: number): void;
  readonly move?: { clip: MoveClip | null } | null;
  setPosture?(name: 'stand'): void;
  scriptPosture?(shape: Readonly<PostureShape>, rate?: number): void;
  onFootstep?: ((x: number, y: number, z: number, strength: number) => void) | null;
}

const animOf = (e: Enemy): Animated => e.char.anim as unknown as Animated;

export class Hunt {
  readonly cells = new Map<OutpostSquad, Cell>();
  /** When the player last fired. */
  private firedAt = -99;
  /** One route search a frame between them all. */
  private searched = false;
  private readonly stepped = new WeakSet<object>();
  private readonly swagger = new WeakMap<object, MoveOpts & { target: THREE.Vector3 }>();

  constructor(private readonly host: EliteHost, private readonly moves: Moves, private readonly path: PathWorld) {}

  reset(): void {
    this.cells.clear();
    this.firedAt = -99;
  }

  playerFired(): void {
    this.firedAt = this.host.w.now;
  }

  /** The team's mind, made for the first man of it. */
  cell(squad: OutpostSquad): Cell {
    let c = this.cells.get(squad);
    if (!c) {
      c = {
        squad, intel: new Intel(this.host.w.ctx.physics), smokeAt: 0, kickAt: 0, diveAt: 0, dealtFrom: new THREE.Vector3(1e6, 0, 0),
        dealtAt: -99, thinkAt: 0, cloud: new THREE.Vector3(), cloudUntil: 0, size: 0, saidLast: false,
      };
      this.cells.set(squad, c);
    }
    return c;
  }

  joined(s: EliteSoldier): void {
    const squad = s.squad;
    // Nobody orders them, nobody joins them, and they help nobody but each other.
    squad.directed = true;
    squad.eliteEntry = true;
    const c = this.cell(squad);
    c.size++;
    const st = s.elite.advisor;
    st.medic = c.size === 1;
    st.sawAt = -99;
    // He walks in as if the place were his, until something says otherwise.
    st.threatAt = -99;
    st.stuckFrom.copy(s.e.position);
    st.replanAt = this.host.w.now + rand(0, 0.3);
    this.wireSteps(s.e);
  }

  /** The men of a cell still on the field. */
  private forEach(c: Cell, fn: (s: EliteSoldier, i: number) => void): number {
    let n = 0;
    const list = this.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.squad !== c.squad || s.elite.id !== 'elite_advisor' || !s.e.alive) continue;
      fn(s, n++);
    }
    return n;
  }

  /** Living men of a cell. Every frame, so no closure. */
  count(c: Cell): number {
    let n = 0;
    const list = this.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.squad === c.squad && s.elite.id === 'elite_advisor' && s.e.alive) n++;
    }
    return n;
  }

  update(_dt: number, now: number): void {
    // Nothing to hunt with: a stand-in world (a test) has no eyes or no physics.
    if (this.cells.size === 0 || !this.host.w.player.eye || !this.host.w.ctx.physics) return;
    this.searched = false;
    const w = this.host.w;
    for (const c of this.cells.values()) {
      if (this.count(c) === 0) {
        this.cells.delete(c.squad);
        continue;
      }
      // Co-op host: a team hunts the player it is fighting, not always the host's own.
      const o = this.host.outpost;
      const quarry = o.quarryOf?.(c.squad) ?? null;
      if (quarry) o.focus(quarry);
      // What the player can see from where he stands, for the blind ways in.
      _eye.copy(w.player.eye);
      _eye.y -= 0.35;
      c.intel.report(_eye, now, true);
      c.intel.refreshFan(now);
      if (now >= c.thinkAt) {
        c.thinkAt = now + HUNT.think;
        this.deal(c, now);
        // Co-op: each man picks his moves against the player he is on himself, so a kick starts and homes on one man.
        this.forEach(c, s => {
          if (s.e.quarry && s.e.quarry !== quarry) o.focus(s.e.quarry);
          this.decide(s, c, now);
          if (s.e.quarry && s.e.quarry !== quarry) o.focus(quarry);
        });
      }
      if (quarry) o.focus(null);
    }
  }

  /** A bearing for every man, so they come at him from different sides. */
  private deal(c: Cell, now: number): void {
    const p = this.host.w.player;
    if (now - c.dealtAt < HUNT.rebear && c.dealtFrom.distanceTo(p.position) < HUNT.moved) return;
    c.dealtAt = now;
    c.dealtFrom.copy(p.position);
    const n = this.count(c);
    const set = BEARINGS[Math.min(n, BEARINGS.length) - 1]!;
    const facing = Math.atan2(p.forward.x, p.forward.z);
    // Each man takes the open bearing nearest to where he already is, so they do not cross.
    const taken = [false, false, false, false];
    this.forEach(c, s => {
      const own = Math.atan2(s.e.position.x - p.position.x, s.e.position.z - p.position.z);
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < set.length; k++) {
        if (taken[k]) continue;
        const a = facing + set[k]!;
        const d = Math.abs(Math.atan2(Math.sin(a - own), Math.cos(a - own)));
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      taken[best] = true;
      s.elite.advisor.bearing = facing + set[best % set.length]!;
    });
  }

  /** Is the player looking about at him? */
  private watched(e: Enemy): boolean {
    const p = this.host.w.player;
    _to.subVectors(e.center, p.eye);
    const d = _to.length() || 1;
    return _to.dot(p.forward) / d > WATCHED;
  }

  private threatened(s: Soldier, st: AdvisorState, now: number): boolean {
    const e = s.e;
    const hit = now - s.hitAt < 0.25 || e.pressure > 0.12 || e.aimedAt > 0.06 || e.burning > 0
      || (now - this.firedAt < RECENT_SHOT && e.dist < 34 && (e.hasLos || this.watched(e)));
    if (hit) st.threatAt = now;
    return now - st.threatAt < HUNT.swaggerCalm;
  }

  /** What one man does about it, a few times a second. */
  private decide(s: EliteSoldier, c: Cell, now: number): void {
    const e = s.e;
    const st = s.elite.advisor;
    const w = this.host.w;
    const sight = e.hasLos && w.player.alive;
    if (sight && !st.hadSight) st.sawAt = now;
    st.hadSight = sight;
    const threatened = this.threatened(s, st, now);
    // Hunters keep their own picture of him: they need no squad to tell them.
    s.alertUntil = now + 5;
    s.aim.copy(w.player.chest);
    s.squad.threat.copy(w.player.position);
    this.reload(s, now);
    if (!this.moves.able(s)) return;
    if (st.order && this.obey(s, st)) return;
    const dist = e.dist;
    const rested = now >= st.recoverUntil;

    // 1. A teammate to patch.
    if (st.medic) {
      st.tending = now >= st.patchAt ? this.worstOff(s, c) : null;
      if (st.tending) {
        const d = Math.hypot(st.tending.e.position.x - e.position.x, st.tending.e.position.z - e.position.z);
        if (d <= PATCH.reach + 0.2 && this.moves.patch(s, st.tending)) return this.done(s, st);
      }
    }
    if (st.patched) return;
    // 2. Under the crosshair: not there any more.
    if (sight && e.aimedAt >= DODGE.aimed && dist >= DODGE.nearest && dist < 45 && now >= st.dodgeAt && rested) {
      if (this.moves.dodge(s, dist > DODGE.rollFrom)) return this.done(s, st);
      st.dodgeAt = now + 0.7;
    }
    // 3. The kick: out of nowhere.
    if (rested && now >= st.kickAt && now >= c.kickAt && dist >= KICK.min && dist <= KICK.max && w.player.alive) {
      const smoked = now < c.cloudUntil && c.cloud.distanceTo(e.position) < SMOKE.radius + 1;
      const fresh = now - st.sawAt < 1.3;
      if ((sight && (!this.watched(e) || fresh || smoked || chance(0.14))) || (smoked && st.throughSmoke)) {
        if (this.moves.kick(s)) {
          st.throughSmoke = false;
          return this.done(s, st);
        }
        st.kickAt = now + 0.4;
      }
    }
    // 4. The dive: coming into the open, or shot at.
    if (rested && sight && now >= st.diveAt && now >= c.diveAt && dist >= DIVE.min && dist <= DIVE.max && Math.abs(w.player.position.y - e.position.y) < 2.5) {
      const fresh = now - st.sawAt < 0.8;
      if ((fresh && chance(0.6)) || (threatened && chance(0.14)) || chance(0.025)) {
        if (this.moves.dive(s)) return this.done(s, st);
        st.diveAt = now + 0.6;
      }
    }
    // 5. Smoke: when the team is taking it, or to cross to him.
    if (rested && st.smokes > 0 && now >= c.smokeAt && !this.host.outpost.commanderDisabled && dist > 5 && dist < 26) {
      let pressed = 0;
      this.forEach(c, m => { if (now - m.elite.advisor.threatAt < 1) pressed++; });
      const hurt = e.health < e.maxHealth * 0.6 && threatened;
      const crossing = sight && threatened && dist > 8 && this.watched(e) && chance(0.08);
      if ((pressed >= 2 && chance(0.4)) || (hurt && chance(0.5)) || crossing) {
        if (this.moves.smoke(s)) return this.done(s, st);
      }
    }
    this.travel(s, c, st, now, sight, threatened);
  }

  /** A move began: whatever he was doing with his body between moves is over. */
  private done(s: Soldier, st: AdvisorState): void {
    st.swaggering = false;
    this.stand(s.e, st);
  }

  /** Lab: do this now, rules or no rules. True once it has been done. */
  private obey(s: EliteSoldier, st: AdvisorState): boolean {
    const w = this.host.w;
    const e = s.e;
    const order = st.order;
    if (order === 'swagger') return false;
    let ok = false;
    if (order === 'kick') ok = this.moves.kick(s);
    else if (order === 'dive') ok = this.moves.dive(s);
    else if (order === 'smoke') ok = this.moves.smoke(s);
    else if (order === 'roll') ok = this.moves.dodge(s, true);
    else if (order === 'slip') ok = this.moves.dodge(s, false);
    else if (order === 'vault' || order === 'leap') {
      _dir.set(w.player.position.x - e.position.x, 0, w.player.position.z - e.position.z).normalize();
      ok = order === 'vault' ? this.moves.vaultOver(s, _dir) : this.moves.leap(s, w.player.position);
    } else if (order === 'patch') {
      const c = this.cell(s.squad);
      const other = this.worstOff(s, c, true);
      if (other && Math.hypot(other.e.position.x - e.position.x, other.e.position.z - e.position.z) <= PATCH.reach + 0.5) ok = this.moves.patch(s, other);
    }
    if (!ok) return false;
    st.order = null;
    this.done(s, st);
    return true;
  }

  private worstOff(medic: Soldier, c: Cell, any = false): Soldier | null {
    let best: Soldier | null = null;
    let bestScore = any ? Infinity : PATCH.below;
    const w = this.host.w;
    this.forEach(c, s => {
      if (s === medic) return;
      if (s.e.position.distanceTo(medic.e.position) > PATCH.seek) return;
      if (!any && s.e.position.distanceTo(w.player.position) < PATCH.danger) return;
      if (s.e.downed) return;
      const score = s.downed ? 0 : s.e.health / s.e.maxHealth;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    });
    return best;
  }

  private reload(s: Soldier, now: number): void {
    if (s.reloadUntil > 0) {
      if (now >= s.reloadUntil) {
        s.reloadUntil = 0;
        s.mag = s.def.mag;
        s.reserve--;
      }
    } else if (s.mag <= 0 && s.weapon === 'primary') {
      s.reloadUntil = now + s.def.reload;
      this.host.w.ctx.audio.play('smg_reload', { position: s.e.center, volume: 0.35, pitch: 1.25 });
      this.host.say(s, 'reload');
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Between moves
  // -------------------------------------------------------------------------------------------------------------------------

  private travel(s: EliteSoldier, c: Cell, st: AdvisorState, now: number, sight: boolean, threatened: boolean): void {
    const e = s.e;
    const w = this.host.w;
    const dist = e.dist;
    const calm = !threatened && st.order !== 'dive';
    const swagger = st.order === 'swagger' || (calm && sight && dist >= HUNT.swaggerMin && dist <= HUNT.swaggerMax && !st.tending && e.burning <= 0);
    if (st.order === 'swagger' && threatened) st.order = null;
    st.gait = swagger ? 'swagger'
      : st.tending ? 'sprint'
      : !sight && dist <= HUNT.stalkWithin ? 'stalk'
      : !sight || dist > 20 ? 'sprint'
      : dist < HUNT.near + 1.5 ? 'engage'
      : 'run';

    // Where to: the injector's patient, the man himself when swaggering, or his own side of the player.
    if (st.tending) _goal.copy(st.tending.e.position);
    else if (swagger) _goal.copy(w.player.position);
    else this.slot(e, st, w.player.position, dist, _goal);
    const moved = st.goal.distanceTo(_goal);
    st.goal.copy(_goal);
    if ((now >= st.replanAt || moved > 2.5 || st.route.count === 0) && !this.searched && now >= st.flowUntil) {
      this.searched = true;
      st.replanAt = now + HUNT.replan * rand(0.85, 1.2);
      // Out of sight he stays out of sight; in the open he takes the short way.
      const blind = !sight && !st.tending;
      if (!this.host.outpost.routes.find(e.position, _goal, st.route, blind ? c.intel : null)) st.route.clear();
      else st.route.next = st.route.count > 1 ? 1 : 0;
    }
    // Waist cover or a gap between him and where he is going: over it.
    if (!swagger && now >= st.jumpAt && now >= st.recoverUntil && dist > 2.5) this.shortcut(s, st);
  }

  /** His own side of the player: out wide on the way in, close once he is there. */
  private slot(e: Enemy, st: AdvisorState, player: THREE.Vector3, dist: number, out: THREE.Vector3): void {
    const there = dist < HUNT.far + 1;
    const radius = there ? (this.host.w.now >= st.kickAt ? 3.6 : HUNT.near) : HUNT.far;
    const nav = this.host.w.ctx.world.nav;
    for (const turn of TRIES) {
      const a = st.bearing + turn;
      out.set(player.x + Math.sin(a) * radius, player.y, player.z + Math.cos(a) * radius);
      if (!nav.nearest(out, 2.2, _near)) continue;
      if (Math.abs(_near.y - player.y) > 3.5) continue;
      out.copy(_near);
      // Not through a wall from him: the slot is a place to attack from.
      if (turn === TRIES[TRIES.length - 1] || this.open(out, player)) return;
    }
    out.copy(e.dist > 3 ? player : e.position);
  }

  private open(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _eye.set(a.x, a.y + 1.4, a.z);
    _dir.set(b.x - a.x, b.y + 1.4 - _eye.y, b.z - a.z);
    const len = _dir.length();
    if (len < 0.5) return true;
    return this.path.wall(_eye, _dir.divideScalar(len), len) >= len - 0.3;
  }

  private shortcut(s: Soldier, st: AdvisorState): void {
    const e = s.e;
    if (Math.hypot(e.velocity.x, e.velocity.z) < 1.2 && st.stalls === 0) return;
    const goal = st.goal;
    const left = Math.hypot(goal.x - e.position.x, goal.z - e.position.z);
    if (left < 1.8) return;
    _dir.set(goal.x - e.position.x, 0, goal.z - e.position.z).normalize();
    // Waist cover straight ahead, with the far side nearer to where he wants to be.
    if (findVault(this.path, e.position, _dir, _vault)
      && Math.hypot(goal.x - _vault.land.x, goal.z - _vault.land.z) < left - 1
      && this.moves.vaultOver(s, _dir)) return this.done(s, st);
    // A leap only when walking there is a long way round.
    if (st.route.count > 1 && st.route.length > left * 1.8 && st.route.length > 6) {
      if (this.moves.leap(s, goal)) return this.done(s, st);
    }
    st.jumpAt = this.host.w.now + VAULT.cooldown * 0.2;
  }

  private stand(e: Enemy, st: AdvisorState): void {
    if (!st.crouched) return;
    st.crouched = false;
    animOf(e).setPosture?.('stand');
  }

  /** Every frame while no move has him: walk the way, carry himself. */
  walk(s: EliteSoldier): void {
    const e = s.e;
    const st = s.elite.advisor;
    const w = this.host.w;
    const now = w.now;
    const anim = animOf(e);
    if (st.patched) {
      e.mode = 'hold';
      e.face = 'player';
      return;
    }
    // The carbine comes off his shoulder the moment anything is coming his way.
    if (st.gait === 'swagger' && (e.aimedAt > 0.06 || now - s.hitAt < 0.25 || e.pressure > 0.12 || (now - this.firedAt < 0.3 && e.hasLos))) {
      st.threatAt = now;
      st.gait = 'engage';
    }
    const swagger = st.gait === 'swagger';
    if (swagger !== st.swaggering) {
      st.swaggering = swagger;
      if (swagger) anim.playMove?.(SWAGGER_CLIP, this.swaggerOpts(e));
      else anim.endMove?.(0.14);
    }
    if (swagger) {
      this.swagger.get(e.char)?.target.copy(w.player.eye);
      e.attackReadyAt = Math.max(e.attackReadyAt, now + 0.25);
    }
    const stalk = st.gait === 'stalk' && !e.attack;
    if (stalk !== st.crouched) {
      st.crouched = stalk;
      if (stalk) anim.scriptPosture?.(STALK, 7);
      else anim.setPosture?.('stand');
    }
    const speed = st.gait === 'sprint' ? HUNT.sprint : st.gait === 'stalk' ? HUNT.stalk : st.gait === 'swagger' ? HUNT.swagger : st.gait === 'engage' ? 3.4 : HUNT.run;
    e.pace = speed / e.def.speed;
    s.exposed = !swagger;
    s.suppressing = false;

    const r = st.route;
    const close = st.gait === 'engage' && e.dist < 4.5 && e.hasLos;
    if (now < st.flowUntil || (r.done && e.dist > 6)) e.mode = 'flow';
    else if (close && r.done) {
      e.mode = 'orbit';
      e.orbitRadius = 4;
    } else if (r.done) {
      e.mode = 'point';
      e.moveTarget.copy(st.tending ? st.tending.e.position : st.goal);
    } else {
      if (Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z) < 0.8) r.next++;
      if (!r.done) {
        e.mode = 'point';
        e.moveTarget.set(r.x[r.next]!, r.y[r.next]!, r.z[r.next]!);
      }
    }
    // He keeps his front to the player whenever he can see him; running blind he looks where he is going.
    e.face = e.attack || swagger || (e.hasLos && st.gait !== 'sprint') ? 'player' : 'move';

    // Not getting anywhere: a fresh way, then the plain one.
    if (now - st.stuckAt >= HUNT.stuck) {
      const wants = e.mode !== 'hold' && (e.mode !== 'point' || Math.hypot(e.moveTarget.x - e.position.x, e.moveTarget.z - e.position.z) > 1.2);
      if (wants && st.stuckAt > 0 && st.stuckFrom.distanceTo(e.position) < 0.5) {
        st.replanAt = 0;
        if (++st.stalls >= 2) {
          st.flowUntil = now + 2;
          st.stalls = 0;
          st.route.clear();
        }
      } else st.stalls = 0;
      st.stuckAt = now;
      st.stuckFrom.copy(e.position);
    }
  }

  /** He stops swaggering and crouching: a move, a fall, or he has left the field. */
  rest(s: Soldier): void {
    const st = s.elite?.advisor;
    if (!st) return;
    if (st.swaggering) {
      st.swaggering = false;
      animOf(s.e).endMove?.(0.1);
    }
    this.stand(s.e, st);
  }

  private swaggerOpts(e: Enemy): MoveOpts {
    let o = this.swagger.get(e.char);
    if (!o) {
      o = { target: new THREE.Vector3(), gaitSway: 0.035 };
      this.swagger.set(e.char, o);
    }
    o.target.copy(this.host.w.player.eye);
    return o;
  }

  /** His own footfalls, heard: soft when he is stalking, plain when he does not care. */
  private wireSteps(e: Enemy): void {
    if (!e.char?.anim || this.stepped.has(e.char)) return;
    const anim = animOf(e);
    this.stepped.add(e.char);
    const char = e.char;
    const before = anim.onFootstep ?? null;
    anim.onFootstep = (x, y, z, strength) => {
      before?.(x, y, z, strength);
      // The body may have been pooled and worn by somebody else since.
      let s: EliteSoldier | null = null;
      const list = this.host.soldiers;
      for (let i = 0; i < list.length && !s; i++) if (list[i]!.e.char === char) s = list[i]!;
      if (!s || !s.e.alive || s.e.airborne || s.elite.advisor.move.kind !== null) return;
      const st = s.elite.advisor;
      const volume = st.gait === 'stalk' ? STEPS.stalk : st.gait === 'swagger' || st.gait === 'engage' ? STEPS.walk : STEPS.run;
      this.host.w.ctx.audio.play('footstep_metal', {
        position: _head.set(x, y, z), volume: volume * Math.max(0.5, strength), pitch: 0.92, pitchJitter: 0.08,
      });
    };
  }
}

/** The behaviour that walks an Advisor between his moves. It stands where the soldier's own hold and move would. */
export function huntBehaviour(hunt: () => Hunt): Behaviour {
  return {
    name: 'advisorHunt',
    score(e) {
      const s = soldierOf(e);
      return s?.elite?.id === 'elite_advisor' && s.fighting ? 1.45 : 0;
    },
    enter(e) {
      e.mode = 'point';
      e.face = 'move';
    },
    frame(e) {
      const s = soldierOf(e) as EliteSoldier | undefined;
      if (s?.elite) hunt().walk(s);
    },
    exit(e) {
      const s = soldierOf(e);
      if (!s) return;
      s.exposed = false;
      hunt().rest(s);
    },
  };
}
