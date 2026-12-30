/**
 * The enemies' fire on every screen.
 *
 * Host: every enemy ray is checked against every remote player (a hit becomes `hurt`, targeting.ts). Every enemy projectile
 * (bullet, rocket, grenade, shell) is described once, as it leaves (`WireProjectile`: kind, origin, velocity, fuse, look), and each
 * guest flies its own harmless copy; the blast still comes from the host (`boom`). One that explodes carries a number, so its end
 * (`projx`) removes the copy, and a guest who shoots the copy out of the air asks the host to blow up the real one (`projhit`).
 *
 * While an enemy's attack runs its own code on the host (attacks.ts opens a `scope`), nothing here is sent piece by piece: the
 * shots of one `fire` are gathered (`record`, `take`) and ride in that attack's event, and its flashes and sounds are made by the
 * same code on each guest. Outside a scope (a vehicle's gun, a dropped grenade, the Commander's mortar team) flashes, sounds,
 * rays and projectiles go out one by one (`efx`, `ray`, `proj`), each capped per second.
 */
import * as THREE from 'three';
import type { MuzzleKind, MuzzleSource, TracerKind } from '../../core/contracts';
import type { GrenadeReturn, ProjectileSpec, ProjectileTrail } from '../../core/gameplay';
import { CATALOG } from '../../audio/catalog';
import { nearMiss } from '../../weapons/bulletAudio';
import { closestSegmentPoints } from '../../weapons/geometry';
import { checkTeammateShieldHit } from '../../weapons/shield';
import { cutFrom, cutPoint, guardCovers } from '../../weapons/melee/deflect';
import type { WorldContext } from './context';
import type { PlayerTarget, Targeting } from './targeting';
import { validVec, type Vec } from './wire';

// `acid`: the Bile Spitter's glob (enemies/attacks.ts acidLob), flown on guests since it came to the Crucible (2026-12-04).
const PROJECTILE_KINDS = ['bullet', 'rocket', 'grenade', 'shell', 'plasma', 'stake', 'acid'] as const;
type WireKind = typeof PROJECTILE_KINDS[number];
const TRAILS: readonly ProjectileTrail[] = ['none', 'smoke', 'big', 'hellfire', 'rings', 'sparks', 'swarm', 'plasma', 'missile', 'marker'];
const TRACERS: readonly TracerKind[] = ['scout', 'bullet', 'heavy', 'hellfire', 'bloodthirst', 'berserk', 'plasma', 'rail', 'enemy', 'carbine', 'pistol',
  'sabot', 'snipe', 'ap', 'hp', 'plusP', 'flechette', 'api', 'raufoss', 'scoutLong'];
const MUZZLES: readonly MuzzleKind[] = ['smg', 'rifle', 'shotgun', 'rocket', 'autocannon', 'plasma', 'railgun', 'minigun', 'revolver', 'flame', 'enemy',
  'carbine', 'pistol', 'sabot', 'snipe', 'quiver', 'rotary', 'hmg', 'suppressed'];

/**
 * An enemy projectile as it left the barrel: origin, velocity, kind; `id` if it explodes (its end is told), tracer, gravity
 * (m/s², down), lifetime and fuse (s), trail, size, and `x` if it carries a blast.
 */
/** `fl`: a flashbang, so a guest's copy is one too (its warning, and what it becomes if the guest sends it back). */
export interface WireProjectile { o: Vec; v: Vec; k: WireKind; id?: number; tr?: string; g?: number; l?: number; fu?: number; tl?: string; sz?: number; x?: 1; fl?: 1 }
/** An enemy's instant shot: where it left and where it stopped, its tracer and the sound of a near miss. */
export interface WireRay { o: Vec; e: Vec; tr?: string; wz?: string }
export type WireShot = WireProjectile | WireRay;

export type EnemyFireEvent =
  /** Host: an enemy's instant shot, for the guests' tracers. */
  | { t: 'ray'; from: Vec; to: Vec; tr?: string; wz?: string }
  /** Host: an enemy projectile that no attack event carries (a vehicle's shell, a dropped grenade). */
  | { t: 'proj'; p: WireProjectile }
  /** Host: enemy projectile `id` is gone (it blew up, or was shot down). */
  | { t: 'projx'; id: number }
  /** Guest to host: I shot the copy of enemy projectile `id` out of the air. */
  | { t: 'projhit'; id: number }
  /** Guest: the player sent the copy of enemy grenade `id` back (`how`): the host's real one goes quietly, and is told as returned. */
  | { t: 'projret'; id: number; how: GrenadeReturn }
  /**
   * Host to that guest: whether their return of `id` is theirs (`ok` 1: the host's was still live and nobody's, and it is gone
   * now) or not (0: it went off first, or another player sent it back first). Not theirs, their grenade goes quietly.
   */
  | { t: 'projok'; id: number; ok: 0 | 1 }
  /** Guest: their returned flash `id` (granted) went off at `at`: the host bangs it once, for every screen. */
  | { t: 'gbang'; id: number; at: Vec }
  /** Host: a flash (`mz`, along `dir`) and/or a sound (`snd`) at `at`, from something that is not an enemy's attack. */
  | { t: 'efx'; at: Vec; dir?: Vec; mz?: string; snd?: string; vol?: number; pitch?: number };

/** Loose events a second, each kind: enough for a truck's gun and a tank, never a flood. */
const PER_SECOND = 60;
const RETURNS: readonly GrenadeReturn[] = ['throw', 'kick', 'slice', 'shot'];
/** Shots one `fire` of an attack may carry (a shotgun's pellets). */
export const MAX_SHOTS = 16;
const PLAYER_RADIUS = 0.45;
const WHIZZ_RADIUS = 3;
/** Metres from a guest's eye inside which a shot's end may be a cut point their guard made (deflect.ts CUT: 0.6 ahead, 0.25 off, then the screen's middle). */
const CUT_REACH = 1;

const round = (n: number): number => Math.round(n * 100) / 100;
const pack = (v: THREE.Vector3): Vec => [round(v.x), round(v.y), round(v.z)];
const isRay = (shot: WireShot): shot is WireRay => (shot as WireRay).e !== undefined;
const finite = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

/** What a guest's copy of an attack needs of the game's combat, and gets from here instead. */
export interface CopyCombat {
  spawnProjectile(spec: ProjectileSpec): void;
  fireRay(origin: THREE.Vector3, dir: THREE.Vector3): void;
  enemyMuzzle(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, source?: MuzzleSource): void;
}

export class EnemyFire {
  /** Guest: what has been drawn, for the browser proofs. */
  readonly seen = { projectiles: 0, rays: 0, flashes: 0, sounds: 0, gone: 0, guestBangs: 0 };
  /** Host: enemy grenades a guest sent back and was given, by number, until their flash is told (`gbang`). */
  private readonly granted = new Map<number, { from: string; thrower: number }>();
  private depth = 0;
  private shots: WireShot[] | null = null;
  private readonly gathered: WireShot[] = [];
  private nextId = 1;
  private second = 0;
  private readonly spent = { ray: 0, proj: 0, efx: 0 };
  /** Guest: the shots of the `fire` being replayed, and how far into them the attack's own code has got. */
  private queue: readonly WireShot[] | null = null;
  private queued = 0;
  private readonly lastDir = new THREE.Vector3();
  private hasDir = false;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly shieldDir = new THREE.Vector3();
  private readonly shieldPoint = new THREE.Vector3();
  /** A katana guard's cut point for the shot at hand, and the line it is worked out on. */
  private readonly cutAt = new THREE.Vector3();
  private readonly cutDir = new THREE.Vector3();
  /** Scratch result for the last `enemyRay` call when a remote teammate's katana guard cut the shot. */
  private readonly remoteGuard = { hit: false, parry: false, id: '', cut: new THREE.Vector3(), forward: new THREE.Vector3() };
  private readonly spec: ProjectileSpec = { origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'bullet', team: 'enemy', damage: 0, source: 'coop', cosmetic: true };
  private readonly blast = { radius: 1, damage: 0, kind: 'enemy' as const };

  constructor(private readonly w: WorldContext, private readonly targeting: Targeting) {
    w.router.guest('ray', value => {
      if (validVec(value.from) && validVec(value.to)) this.drawRay(this.a.fromArray(value.from), this.b.fromArray(value.to), value.tr, value.wz);
    });
    w.router.guest('proj', value => { if (value.p) this.copy(value.p, null); });
    w.router.guest('projx', value => {
      if (!finite(value.id, 1, 0xffffffff)) return;
      this.seen.gone++;
      (w.ctx.combat as unknown as { dropProjectileCopy?(id: number): void }).dropProjectileCopy?.(value.id);
    });
    w.router.host('projhit', (value, from) => {
      if (!finite(value.id, 1, 0xffffffff) || w.life(from).down) return;
      const world = w.ctx.coop?.world;
      const before = world?.creditAs(from);
      try { (w.ctx.combat as unknown as { detonateProjectile?(id: number): void }).detonateProjectile?.(value.id); }
      finally { world?.creditAs(before ?? null); }
    });
    w.router.host('projret', (value, from) => {
      if (!finite(value.id, 1, 0xffffffff) || !RETURNS.includes(value.how)) return;
      const combat = w.ctx.combat as unknown as { returnProjectile?(id: number, how: GrenadeReturn): { flash: boolean; thrower: number; position?: THREE.Vector3 } | null };
      const result = w.life(from).down ? null : combat.returnProjectile?.(value.id, value.how);
      if (result?.flash) this.grant(value.id, from, result.thrower);
      if (result && (value.how === 'kick' || value.how === 'slice') && result.position) {
        this.soundExcept('grenade_punt', result.position, from);
      }
      this.w.send({ t: 'projok', id: value.id, ok: result ? 1 : 0 }, from);
    });
    w.router.guest('projok', value => {
      if (!finite(value.id, 1, 0xffffffff)) return;
      (w.ctx.combat as unknown as { returnVerdict?(id: number, ok: boolean): void }).returnVerdict?.(value.id, value.ok === 1);
    });
    w.router.host('gbang', (value, from) => {
      // Only a flash the host gave this guest, and only once: one grenade, one bang.
      if (!finite(value.id, 1, 0xffffffff) || !validVec(value.at)) return;
      const grant = this.granted.get(value.id);
      if (!grant || grant.from !== from) return;
      this.granted.delete(value.id);
      this.seen.guestBangs++;
      // As that guest's doing: what the bang stops (an Elite's execution) pays them.
      const before = w.ctx.coop?.world?.creditAs?.(from) ?? null;
      try { w.ctx.events.emit('flashbang:bang', { position: this.c.fromArray(value.at), by: grant.thrower, returned: true }); }
      finally { w.ctx.coop?.world?.creditAs?.(before); }
    });
    w.router.guest('efx', value => this.fxIn(value));
  }

  // ---------------------------------------------------------------------------------------------
  // Host: an attack's own code is running
  // ---------------------------------------------------------------------------------------------

  /** Host: true while an attack that guests play themselves is running its own code. */
  get scoped(): boolean { return this.depth > 0; }
  /** Host: whether the most recent `enemyRay` call was cut by a remote teammate's katana guard (scratch; read immediately). */
  get lastRemoteGuard(): Readonly<{ hit: boolean; parry: boolean; id: string; cut: THREE.Vector3; forward: THREE.Vector3 }> { return this.remoteGuard; }
  enter(): void { this.depth++; }
  leave(): void { if (this.depth > 0) this.depth--; }
  /** Host: from here until `take`, enemy shots are gathered instead of sent. */
  record(): void {
    this.gathered.length = 0;
    this.shots = this.gathered;
  }
  /** Host: the shots gathered since `record`, or undefined if there were none. */
  take(): WireShot[] | undefined {
    const shots = this.shots;
    this.shots = null;
    return shots && shots.length ? shots.slice() : undefined;
  }

  // ---------------------------------------------------------------------------------------------
  // Host: what enemies fire
  // ---------------------------------------------------------------------------------------------

  /** Host: an enemy's ray from `from` to `to`. Returns where it stopped on a remote player (or raised teammate shield), or null if it hit none. */
  enemyRay(from: THREE.Vector3, to: THREE.Vector3, damage: number, source: string, trace = true, tracer?: TracerKind, whizz?: string, armorPiercing?: boolean): THREE.Vector3 | null {
    this.remoteGuard.hit = false;
    this.remoteGuard.parry = false;
    if (!this.w.hosting) return null;
    const rayDir = this.shieldDir.subVectors(to, from);
    const rayLen = rayDir.length();
    if (rayLen > 1e-6) rayDir.multiplyScalar(1 / rayLen);

    let nearest = 2;
    let target: PlayerTarget | undefined;
    let shieldBlocked = false;
    const shieldPoint = this.shieldPoint;

    for (const candidate of this.targeting.players()) {
      if (!candidate.player.alive) continue;
      // Check raised riot shield on remote teammates first (protects the carrier AND teammates standing behind them).
      const remote = candidate.id !== this.w.session.lobby.you ? this.w.session.remotes.get(candidate.id) : undefined;
      if (!armorPiercing && remote?.shieldActive && rayLen > 1e-6) {
        const sh = checkTeammateShieldHit(
          from, rayDir, rayLen,
          candidate.player.position, remote.forward,
          true,
        );
        if (sh && sh.hit) {
          const s = sh.distance / rayLen;
          if (s < nearest) {
            nearest = s;
            target = candidate;
            shieldBlocked = true;
            shieldPoint.copy(sh.point);
          }
        }
      }
      const hit = closestSegmentPoints(from, to, candidate.player.position, candidate.player.eye);
      if (hit.dist2 < 0.4 * 0.4 && hit.s < nearest) {
        nearest = hit.s;
        target = candidate;
        shieldBlocked = false;
      }
    }
    let end = shieldBlocked ? shieldPoint.clone() : target ? from.clone().lerp(to, nearest) : to;
    // A katana's guard cuts the shot in front of its holder's eyes: every screen's tracer ends there, not in the body.
    if (target && !shieldBlocked && this.katanaCut(target, from, rayDir, end)) {
      end = this.cutAt.clone();
      if (target.id !== this.w.session.lobby.you) {
        const remote = this.w.session.remotes.get(target.id);
        if (remote) {
          this.remoteGuard.hit = true;
          this.remoteGuard.parry = remote.parrying;
          this.remoteGuard.id = target.id;
          this.remoteGuard.cut.copy(this.cutAt);
          this.remoteGuard.forward.copy(remote.forward);
        }
      }
    }
    if (trace) {
      const tr = tracer && tracer !== 'enemy' ? tracer : undefined;
      if (this.shots) {
        if (this.shots.length < MAX_SHOTS) this.shots.push({ o: pack(from), e: pack(end), ...(tr ? { tr } : {}), ...(whizz ? { wz: whizz } : {}) });
      } else if (this.spend('ray')) this.w.send({ t: 'ray', from: pack(from), to: pack(end), ...(tr ? { tr } : {}), ...(whizz ? { wz: whizz } : {}) });
    }
    if (shieldBlocked) {
      this.w.ctx.fx.sparks(end, this.shieldDir.negate(), 10, 0xfff2cc);
      this.sound('sword_deflect', end, 0.85, 1.0);
      return end;
    }
    if (!target || target.id === this.w.session.lobby.you) return null;
    this.targeting.hurt(target.id, { amount: damage, from, type: 'bullet', source });
    return end;
  }

  /**
   * Host: true, with the cut point in `cutAt`, when `target`'s katana guard takes this shot. The host's own guard is asked
   * as Combat.enemyRay asks it (the shot's own line); a teammate's from their pose, on the line from the shooter to their
   * eye, as their own screen cuts it (targeting.ts `hurtIn`, deflect.ts `cutFrom`). Their screen still decides the block.
   */
  private katanaCut(target: PlayerTarget, from: THREE.Vector3, dir: THREE.Vector3, end: THREE.Vector3): boolean {
    const { ctx, session } = this.w;
    if (target.id === session.lobby.you) {
      const w = ctx.weapons;
      const player = ctx.player;
      const claymore = w.current === 'greatsword';
      if ((w.current !== 'sword' && !claymore) || !w.guarding || (player.parked && player.interceptor !== null)) return false;
      if (!guardCovers(dir, player.forward, !claymore && w.fitted?.has('swordEnergy') === true, claymore)) return false;
      cutPoint(end, dir, player.eye, player.forward, this.cutAt);
      return true;
    }
    const remote = session.remotes.get(target.id);
    const rClaymore = remote?.watcher.holding === 'greatsword';
    if (!remote?.guardUp || (remote.watcher.holding !== 'sword' && !rClaymore)) return false;
    this.cutDir.subVectors(remote.eye, from).normalize();
    if (!guardCovers(this.cutDir, remote.forward, !rClaymore && remote.watcher.has('swordEnergy'), rClaymore)) return false;
    cutFrom(from, remote.eye, remote.forward, this.cutAt);
    return true;
  }

  /**
   * Guest: a shot the host says ends at me (at my body, or at the cut it foresaw) while my own katana/claymore guard takes it: it
   * ends at my own cut point, where my sparks and halves are (Combat.deflected from targeting.ts `hurtIn`). Null otherwise.
   */
  private ownCut(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null {
    const { ctx } = this.w;
    const player = ctx.player;
    const w = ctx.weapons;
    const claymore = w.current === 'greatsword';
    if (!player.alive || (w.current !== 'sword' && !claymore) || !w.guarding || (player.parked && player.interceptor !== null)) return null;
    const eye = player.eye;
    const atMe = to.distanceToSquared(eye) < CUT_REACH * CUT_REACH
      || closestSegmentPoints(to, to, player.position, eye).dist2 < PLAYER_RADIUS * PLAYER_RADIUS;
    if (!atMe) return null;
    this.cutDir.subVectors(eye, from).normalize();
    if (!guardCovers(this.cutDir, player.forward, !claymore && w.fitted?.has('swordEnergy') === true, claymore)) return null;
    return cutFrom(from, eye, player.forward, this.cutAt);
  }

  /**
   * Host: an enemy launched a projectile. Returns its number if its end must be told (it explodes), else 0. A flame is never
   * sent: its stream is drawn by each screen's own copy of the attack.
   */
  projectile(spec: ProjectileSpec): number {
    if (!this.w.hosting || !this.w.ready || spec.kind === 'flame') return 0;
    const id = spec.explosion || spec.fuse ? this.nextId++ : 0;
    if (this.nextId > 0xfffffff) this.nextId = 1;
    const wire: WireProjectile = { o: pack(spec.origin), v: pack(spec.velocity), k: spec.kind as WireKind };
    if (id) wire.id = id;
    if (spec.tracer && spec.tracer !== 'enemy') wire.tr = spec.tracer;
    if (spec.gravity) wire.g = round(Math.abs(spec.gravity));
    if (spec.lifetime !== undefined) wire.l = round(spec.lifetime);
    if (spec.fuse) wire.fu = round(spec.fuse);
    if (spec.trail) wire.tl = spec.trail;
    if (spec.size !== undefined && spec.size !== 1) wire.sz = round(spec.size);
    if (spec.explosion) wire.x = 1;
    if (spec.source === 'flashbang') wire.fl = 1;
    if (this.shots) {
      if (this.shots.length < MAX_SHOTS) this.shots.push(wire);
    } else if (this.spend('proj')) this.w.send({ t: 'proj', p: wire });
    return id;
  }

  /** Host: enemy projectile `id` is gone. */
  gone(id: number): void {
    if (this.w.hosting && this.w.ready && id > 0) this.w.send({ t: 'projx', id });
  }

  /** Guest: the local player shot the copy of enemy projectile `id` out of the air. */
  shot(id: number): void {
    if (!this.w.hosting && this.w.ready && id > 0) this.w.send({ t: 'projhit', id });
  }

  /** Guest: the local player sent the copy of enemy grenade `id` back. */
  returned(id: number, how: GrenadeReturn): void {
    if (!this.w.hosting && this.w.ready && id > 0) this.w.send({ t: 'projret', id, how });
  }

  /** Guest: the local player's returned flash `id`, which the host gave them, went off at `at`. */
  flashReturned(id: number, at: THREE.Vector3): void {
    if (!this.w.hosting && this.w.ready && id > 0) this.w.send({ t: 'gbang', id, at: pack(at) });
  }

  /** Host: grenade `id` is guest `from`'s now (`projret` honoured); kept until its flash is told (`gbang`), the newest 32. */
  private grant(id: number, from: string, thrower: number): void {
    this.granted.set(id, { from, thrower });
    if (this.granted.size > 32) this.granted.delete(this.granted.keys().next().value!);
  }

  /** Host: a muzzle flash that is not part of an attack the guests play themselves. */
  flash(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind): void {
    if (!this.w.hosting || !this.w.ready || this.depth > 0 || !this.spend('efx')) return;
    this.w.send({ t: 'efx', at: pack(position), dir: [round(dir.x), round(dir.y), round(dir.z)], mz: kind });
  }

  /** Host: a sound at a place, likewise. */
  sound(id: string, position: THREE.Vector3, volume = 1, pitch = 1): void {
    if (!this.w.hosting || !this.w.ready || this.depth > 0 || !this.spend('efx')) return;
    this.w.send({ t: 'efx', at: pack(position), snd: id, ...(volume !== 1 ? { vol: round(volume) } : {}), ...(pitch !== 1 ? { pitch: round(pitch) } : {}) });
  }

  /** Host: a sound at a place for every guest except `except` (who already played it locally). */
  private soundExcept(id: string, position: THREE.Vector3, except: string, volume = 1, pitch = 1): void {
    if (!this.w.hosting || !this.w.ready || !this.spend('efx')) return;
    this.w.relay({ t: 'efx', at: pack(position), snd: id, ...(volume !== 1 ? { vol: round(volume) } : {}), ...(pitch !== 1 ? { pitch: round(pitch) } : {}) }, except);
  }

  private spend(kind: 'ray' | 'proj' | 'efx'): boolean {
    const second = Math.floor(performance.now() / 1000);
    if (second !== this.second) { this.second = second; this.spent.ray = this.spent.proj = this.spent.efx = 0; }
    return ++this.spent[kind] <= PER_SECOND;
  }

  // ---------------------------------------------------------------------------------------------
  // Guest: drawing it
  // ---------------------------------------------------------------------------------------------

  /** Guest: the shots of the `fire` about to be replayed. The attack's own code then draws them through `combat`. */
  load(shots: readonly WireShot[] | null): void {
    this.queue = shots;
    this.queued = 0;
    this.hasDir = false;
  }

  /** Guest: what a copy of an attack calls where the host's called the game's combat. Nothing here can hurt. */
  readonly combat: CopyCombat = {
    spawnProjectile: spec => {
      // A flame is this screen's own: no damage, and gone at the first thing it touches.
      if (spec.kind === 'flame') {
        spec.damage = 0;
        spec.cosmetic = true;
        this.w.ctx.combat.spawnProjectile(spec);
        return;
      }
      const shot = this.queue?.[this.queued];
      if (!shot || isRay(shot)) return;
      this.queued++;
      this.copy(shot, spec.origin);
    },
    fireRay: origin => {
      const shot = this.queue?.[this.queued];
      if (!shot || !isRay(shot) || !validVec(shot.e)) return;
      this.queued++;
      this.b.fromArray(shot.e);
      this.lastDir.subVectors(this.b, origin).normalize();
      this.hasDir = true;
      this.drawRay(origin, this.b, shot.tr, shot.wz);
    },
    enemyMuzzle: (position, dir, kind, source) => {
      this.seen.flashes++;
      this.w.ctx.fx.muzzleFlash(position, this.hasDir ? this.lastDir : dir, kind, { source, world: true });
    },
  };

  /** Guest: flies a harmless copy of the host's projectile. `muzzle` is where this screen's copy of the gun is, to leave from. */
  private copy(wire: WireProjectile, muzzle: THREE.Vector3 | null): void {
    if (!validVec(wire.o) || !validVec(wire.v) || !PROJECTILE_KINDS.includes(wire.k)) return;
    const spec = this.spec;
    spec.origin.fromArray(wire.o);
    spec.velocity.fromArray(wire.v);
    if (spec.velocity.lengthSq() > 400 * 400) return;
    spec.kind = wire.k;
    spec.tracer = TRACERS.includes(wire.tr as TracerKind) ? wire.tr as TracerKind : 'enemy';
    spec.gravity = finite(wire.g, 0, 100) ? -wire.g : undefined;
    spec.lifetime = finite(wire.l, 0, 20) ? wire.l : undefined;
    spec.fuse = finite(wire.fu, 0, 20) ? wire.fu : undefined;
    spec.trail = TRAILS.includes(wire.tl as ProjectileTrail) ? wire.tl as ProjectileTrail : undefined;
    spec.size = finite(wire.sz, 0.1, 10) ? wire.sz : undefined;
    spec.explosion = wire.x ? this.blast : undefined;
    spec.source = wire.fl ? 'flashbang' : 'coop';
    // It leaves this screen's copy of the gun and slides onto the host's line, unless the two are too far apart to be one shot.
    spec.visualFrom = muzzle && muzzle.distanceToSquared(spec.origin) < 6 * 6 ? muzzle : undefined;
    this.lastDir.copy(spec.velocity).normalize();
    this.hasDir = true;
    this.seen.projectiles++;
    (this.w.ctx.combat as unknown as { spawnCopy?(spec: ProjectileSpec, id: number): void }).spawnCopy?.(spec, finite(wire.id, 1, 0xffffffff) ? wire.id : 0);
  }

  private drawRay(from: THREE.Vector3, to: THREE.Vector3, tracer: string | undefined, whizz: string | undefined): void {
    const { ctx } = this.w;
    this.seen.rays++;
    // At me, and my katana's guard takes it: it ends where my guard cut it.
    if (!this.w.hosting) to = this.ownCut(from, to) ?? to;
    ctx.fx.tracer(from, to, TRACERS.includes(tracer as TracerKind) ? tracer as TracerKind : 'enemy');
    // The crack of a round that passed close, as the host's own player hears it.
    const player = ctx.player;
    if (!player.alive) return;
    const hit = closestSegmentPoints(from, to, player.position, player.eye);
    if (hit.dist2 < PLAYER_RADIUS * PLAYER_RADIUS || hit.dist2 > WHIZZ_RADIUS * WHIZZ_RADIUS || hit.s < 0.02 || hit.s > 0.98) return;
    const id = whizz && CATALOG.has(whizz) ? whizz : 'bullet_whizz';
    nearMiss(ctx, this.c.copy(from).lerp(to, hit.s), id);
  }

  private fxIn(value: Extract<EnemyFireEvent, { t: 'efx' }>): void {
    const { ctx } = this.w;
    if (!validVec(value.at)) return;
    const at = this.a.fromArray(value.at);
    if (value.mz !== undefined && MUZZLES.includes(value.mz as MuzzleKind) && validVec(value.dir)) {
      this.seen.flashes++;
      ctx.fx.muzzleFlash(at, this.b.fromArray(value.dir).normalize(), value.mz as MuzzleKind, { world: true });
    }
    if (typeof value.snd === 'string' && CATALOG.has(value.snd)) {
      this.seen.sounds++;
      ctx.audio.play(value.snd, { position: at, volume: finite(value.vol, 0, 2) ? value.vol : 1, pitch: finite(value.pitch, 0.2, 4) ? value.pitch : 1, pitchJitter: 0.08 });
    }
  }
}

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const ENEMY_FIRE_WIRE: import('../pressure').WireClasses<EnemyFireEvent> = { ray: 'cosmetic', proj: 'fact', projx: 'fact', projhit: 'fact', projret: 'fact', projok: 'fact', gbang: 'fact', efx: 'cosmetic' };
