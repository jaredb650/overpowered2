/**
 * Allies: friendly soldiers who hold an area, follow on E, fight what they see, go down and get revived. Outpost Defense piece 2
 * (docs/proposals/outpost-defense.md) and the hive mission's Bailiffs (docs/notes/hive-mission-plan.md, stage 2). docs/notes/allies.md.
 *
 *   data.ts    types, guns, the squad's numbers
 *   rules.ts   the rules as arithmetic: follow slots, the crosshair, the E key, what a hit does
 *   ally.ts    one man
 *   fire.ts    their guns, which only ever test the enemy
 *   orders.ts  the E key
 *   props.ts   the pack, the beacon and the bands that say "ours"
 *
 * They wear the Bureau's own bodies, the Bailiffs (`body`), and walk on the enemy's steering (`updateMovement`), routes and cover map, and take hits
 * through the wound system's zones and `Injuries`. They are not in `enemies.alive`, so `Combat` never sees them: the player's
 * rounds and blasts pass through (fact 11), and a line through one gets a green spark and CHECK FIRE. Enemy soldiers turn on
 * them through `Soldier.foe` (src/enemies/outpost/weapons.ts).
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type DamageType, type GameSystem, type PhysicsSystem, type PlayerSystem, type RayHit, type Structure } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import type { GoreRegion } from '../characters/rig';
import { clamp, damp, dampAngle, rand, randInt, TAU } from '../core/math';
import { DEV_TOOLS } from '../core/devflags';
import { Pool } from '../core/pool';
import { PlayerSense, type AiWorld } from '../enemies/aiWorld';
import { ENEMIES } from '../enemies/data';
import type { Director } from '../enemies/director';
import type { Enemy } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import { constrainPose } from '../characters/animation/poseCollision';
import { reachableStep, updateMovement } from '../enemies/movement';
import { ACTIVE } from '../contracts/select';
import { CoverMap, type CoverSpot, type SpotQuery, type SpotReading } from '../enemies/outpost/cover';
import { RouteFinder, type NavGrid, Route } from '../enemies/outpost/routes';
import { soldierOf, type Foe, type Soldier } from '../enemies/outpost/soldier';
import type { Telegraphs } from '../enemies/telegraph';
import { WoundTuning, ZONES } from '../enemies/wounds/rules';
import { resolveZone, type ZoneHit } from '../enemies/wounds/zones';
import type { PostureName } from '../characters/animation/postures';
import { Ally, type AllyMount, type Order } from './ally';
import { ALLY, ALLY_DOWN_COLOR, ALLY_ORDER, ALLY_TEXT, ALLY_TYPES, BAILIFF_BODIES, CHECK_FIRE_TEXT, type AllyType, type AllyWears } from './data';
import './events';
import { AllyGuns } from './fire';
import { AllyLab } from './lab';
import { Orders } from './orders';
import { AllyProps } from './props';
import { followSlot, prefersAlly, revive, takeHit } from './rules';
import { bladeNotShot } from '../weapons/bayonet';

export { ALLY_SOURCE, ALLY_TYPES, type AllyType } from './data';
export type { Ally, AllyMount } from './ally';

declare module '../core/contracts' {
  interface Ctx {
    /** Friendly soldiers. Optional: a stand-in context may not have them. */
    allies?: AllySystem;
  }
}

/** The character library's calls past the shared contract. */
interface Armory {
  load(ids: string[]): Promise<void>;
  prop(id: string): Promise<unknown>;
  spawn(id: string): CharacterInstance;
  arm(char: CharacterInstance, kit: AllyWears['kit'], stance: AllyWears['stance']): void;
}

/** Ally bodies take uids from here, so a cover spot they claim never reads as an enemy's. */
const UID_BASE = 1_000_000;
const WAYPOINT = 0.7;
const STALL_SECONDS = 1.2;
const STALL_METRES = 0.4;
const DOWN_TAG = 'MAN DOWN';
const LOD_NEAR = 26;
const LOD_FAR = 60;
/** Seconds one blast flinches a man, and what share of its radius reaches him. */
const BLAST_REACH = 0.9;
const MAX_CANDIDATES = 6;
/** A down tag shows within this, so a fight's worth of them do not cover the screen. */
const TAG_RANGE = 70;
/** A man on a mounted gun steps off it while the player stands this close to its seat, so the player can take it. */
const GUN_YIELD = 2.2;
/** Metres a man on a mounted gun engages to, and the seconds of each burst and of the pause after it (the gun has heat). */
const GUN_RANGE = 85;
const GUN_BURST = 1.4;
const GUN_PAUSE = 0.8;
/** Metres to a destination past which a route is searched with `LONG_ROUTE` nodes, and seconds such a route is kept through stalls. */
const LONG_FROM = 35;
const LONG_ROUTE = 120_000;
const LONG_KEEP = 6;
/** Metres in front of a lift gate a man waits for it to rise: inside its reach (`GATE_OPEN`, 4.5). */
const GATE_FRONT = 2.5;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _join = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _way = new Route();
const _dir = new THREE.Vector3();
const _slot = { x: 0, z: 0 };
const _reading: SpotReading = { hidden: false, canShoot: false, side: 0 };
const _zone: ZoneHit = { zone: 'thigh', side: 0, behind: false, glancing: false };
const UP = new THREE.Vector3(0, 1, 0);
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

function raycastWorld(physics: PhysicsSystem, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
  return typeof physics.raycastInto === 'function'
    ? (physics.raycastInto(origin, dir, maxDist, CG.World, _rayHit) ? _rayHit : null)
    : physics.raycast(origin, dir, maxDist, CG.World);
}

export interface AllyRayHit {
  ally: Ally;
  distance: number;
  point: THREE.Vector3;
}

export interface ShootableAllyHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  headshot: boolean;
  /** Optional explicit weakspot flag (e.g., TIAMAT's glowing orange furnace/vents/stacks vs bounced armor plates). */
  weakspot?: boolean;
  hit(damage: number, point: THREE.Vector3, dir: THREE.Vector3, source: string, headshot: boolean): void;
}

interface Posed {
  setPosture?(name: PostureName): void;
}

export class AllySystem implements GameSystem {
  readonly allies: Ally[] = [];
  readonly props: AllyProps;
  /** A riot line's mark: the gap they block, and which way is out. */
  breach: { point: THREE.Vector3; yaw: number } | null = null;
  /** Optional provider of non-infantry Foes (e.g., friendly AI armor for enemy AT rocketeers, or FOB Core). */
  extraFoeProvider: ((soldier: Soldier) => Foe | null) | null = null;
  /** Optional player-weapon raycast target for heavy allies (e.g., TIAMAT armor damage testing). */
  shootableProvider: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null = null;
  /** Optional explosion splash damage receiver for shootable heavy allies. */
  blastReceiver: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  /** Milliseconds this system took last frame, for the bench. */
  cpuMs = 0;
  /**
   * Something else wants a held E now (a wall to board up): the squad's hold gesture stands down unless the player is looking at a
   * man in reach. Set by whoever owns that use of the key.
   */
  keyTaken: (() => boolean) | null = null;

  /** True once the Bailiffs' bodies have loaded, or failed to: from then on `body` hands out what it will hand out for good. */
  ready = false;
  private bailiffs = false;
  private loading: Promise<void> | null = null;
  /** Cleared when handed out, not when given back: whoever still holds a dead man reads him as dead. */
  private readonly pool = new Pool<Ally>(() => new Ally());
  private readonly sense = new PlayerSense();
  private readonly w: AiWorld;
  private readonly bodies: Enemy[] = [];
  private readonly guns: AllyGuns;
  private readonly orders: Orders;
  /** The floor his men walk by: the soldiers' own where the page has soldiers. Null until there is a man. Scripted doors shut it (campaign/doors.ts). */
  routes: RouteFinder | null = null;
  private cover: CoverMap | null = null;
  private uid = UID_BASE;
  private foeAt = 0;
  private foeCursor = 0;
  private foesSet = false;
  private checkFireAt = -99;
  /** The frame of the last long route search. */
  private longAt = -1;
  private readonly candidates: EnemyInstance[] = [];
  private readonly ranked: EnemyInstance[] = [];
  private readonly rankScore: number[] = [];
  private readonly armourCands: Array<{ pos: THREE.Vector3; d2: number }> = [];
  private readonly downTags = new Map<Ally, () => void>();
  private readonly query: SpotQuery = {
    anchor: new THREE.Vector3(), radius: 0, threat: new THREE.Vector3(), near: 0, far: 0, bearing: Number.NaN, bearingSlack: 0,
    needShot: true, spacing: 1.6, uid: 0, from: new THREE.Vector3(), height: 0, anyFloor: false,
  };
  private readonly loco = { speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true, aiming: false };
  private readonly hurtInfo: DamageInfo = { amount: 0, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '' };

  constructor(private readonly ctx: Ctx) {
    this.props = new AllyProps(ctx);
    // Steering reads a director only for its wall probe and ledge leaps, which allies never use (`probeAt`, `footbound`).
    const director = { spendRay: () => false } as unknown as Director;
    this.w = { ctx, director, telegraphs: null as unknown as Telegraphs, get enemies() { return ctx.enemies as unknown as EnemyManager; }, player: this.sense, now: 0 };
    this.guns = new AllyGuns(ctx, (point, radius, damage, source) => this.hostileBlast(point, radius, damage, source));
    this.orders = new Orders(ctx, this);
  }

  /** The world's walls and gates, for whether a lift gate is up. */
  private get walls(): { isOpen(p: Structure): boolean } | null {
    return (this.ctx.world.objects as unknown as { walls?: { isOpen(p: Structure): boolean } } | undefined)?.walls ?? null;
  }

  private get enemies(): EnemyManager {
    return this.ctx.enemies as unknown as EnemyManager;
  }

  /** The player's stims (progression/stims.ts), or null on a page that has none: then a revive is free. */
  get stims(): { count: number; spend(): boolean } | null {
    return (this.ctx.progression as unknown as { stims?: { count: number; spend(): boolean } }).stims ?? null;
  }

  /** Metres to the man E would address now, or Infinity. For anything else that wants E. */
  get focusDistance(): number {
    return this.orders.focusDistance;
  }

  init(): void {
    const { events, physics } = this.ctx;
    // A bayonet's stab or charge is no round past an ally's head (weapons/bayonet.ts): no flinch, no CHECK FIRE.
    events.on('weapon:fired', f => { if (!bladeNotShot(f)) this.checkFire(f.origin, f.dir); });
    // A body handed to anyone comes back with nothing of ours on it.
    events.on('enemy:spawned', e => this.props.strip(e.enemy.char));
    physics.radialListeners.add((center, radius) => this.flinchFromBlast(center, radius));
    if (DEV_TOOLS) new AllyLab(this.ctx, this).install();
  }

  reset(): void {
    for (let i = this.allies.length - 1; i >= 0; i--) this.release(this.allies[i]!, true);
    this.allies.length = 0;
    this.bodies.length = 0;
    this.breach = null;
    this.guns.reset();
    this.orders.reset();
    this.clearFoes();
    this.cover?.release();
  }

  // -------------------------------------------------------------------------------------------
  // The map's routes and cover: the Outpost's when it runs, our own otherwise
  // -------------------------------------------------------------------------------------------

  private prepare(): boolean {
    if (this.routes) return true;
    const nav = this.ctx.world.nav as unknown as NavGrid;
    if (!nav?.nodeCount) return false;
    const o = this.enemies.outpost;
    if (o?.routes.ready) {
      this.routes = o.routes;
      this.cover = o.cover;
      return true;
    }
    this.routes = new RouteFinder();
    this.routes.build(nav);
    this.cover = new CoverMap(this.ctx.physics);
    this.cover.build(nav);
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Spawning and orders
  // -------------------------------------------------------------------------------------------

  /**
   * Loads the Bailiffs' bodies and the guns fitted to them. Only pages with allies pay for them, so those pages call this early (the
   * fort, `&allies=`); the first `body` asked for starts it otherwise.
   */
  preload(): Promise<void> {
    return this.loading ??= (async () => {
      const lib = this.ctx.characters as unknown as Armory;
      try {
        await lib.load([...BAILIFF_BODIES]);
        await Promise.all([...new Set(ALLY_ORDER.flatMap(t => ALLY_TYPES[t].wears.kit.map(k => k.model)))].map(id => lib.prop(id)));
        this.bailiffs = true;
      } catch (err) {
        console.warn('[allies] the Bailiffs did not load; allies wear the enemy bodies', err);
      }
      this.ready = true;
    })();
  }

  /**
   * A body for a man of this type with our kit on it: a Bailiff with his gun once they have loaded, the enemy body he stands in for
   * (with its own gun) until then. The caller adds it to the scene, and strips the kit (`props.strip`) before releasing it.
   */
  body(type: AllyType): CharacterInstance {
    const def = ALLY_TYPES[type];
    const lib = this.ctx.characters as unknown as Armory;
    let char: CharacterInstance;
    if (this.bailiffs) {
      char = lib.spawn(def.wears.model);
      lib.arm(char, def.wears.kit, def.wears.stance);
    } else {
      void this.preload();
      char = lib.spawn(def.body);
    }
    this.props.fit(char);
    return char;
  }

  /** One man at `at`, holding a post there (or at `post`) of `radius`. Null past the cap or off the map. */
  spawn(type: AllyType, at: THREE.Vector3, post?: THREE.Vector3, radius: number = ALLY.postRadius, yaw = Number.NaN): Ally | null {
    const maxAllies = ACTIVE.def.id === 'endless_war' ? 34 : ALLY.maxAlive;
    if (this.allies.length >= maxAllies || !this.prepare()) return null;
    const { ctx } = this;
    const def = ALLY_TYPES[type];
    const a = this.pool.get();
    a.clear();
    const e = a.body;
    e.reset();
    const char = this.body(type);
    e.uid = ++this.uid;
    e.id = def.body;
    e.def = ENEMIES[def.body];
    e.char = char;
    e.alive = true;
    e.position.copy(at);
    e.groundY = at.y;
    e.groundSampleAt.set(at.x, at.z);
    e.lastProgress.copy(at);
    e.mode = 'hold';
    e.face = 'move';
    e.footbound = true;
    e.probeAt = Infinity;
    e.speedMul = rand(0.95, 1.05);
    e.shield = def.shield === true;
    e.yaw = Number.isNaN(yaw) ? ctx.player.yaw + Math.PI : yaw;
    ctx.render.scene.add(char.root);
    a.type = type;
    a.def = def;
    a.maxHealth = a.health = def.hp;
    a.post.copy(post ?? at);
    a.postRadius = radius;
    a.postYaw = yaw;
    a.dest.copy(a.post);
    a.mag = def.gun.mag;
    a.stims = def.medic?.stims ?? 0;
    a.seat = this.allies.length;
    a.thinkAt = ctx.time.elapsed + rand(0, ALLY.think);
    a.shotAt = (from, damage, miss, source) => this.shotAt(a, from, damage, miss, source);
    a.blast = (at2, r, damage, delay, source) => this.guns.incoming(at2, r, damage, delay, source, this.ctx.time.elapsed);
    this.allies.push(a);
    this.bodies.push(e);
    this.place(a);
    return a;
  }

  /**
   * A squad of `count`, stood round `center` and posted in an arc `ahead` metres out along `yaw`, each with his own patch.
   * Types run rifleman, machine gunner, rifleman, medic, sniper, shotgunner, rocketeer, riot, unless `types` says otherwise.
   */
  spawnSquad(count: number, center: THREE.Vector3, yaw: number, ahead = 7, types?: readonly AllyType[]): Ally[] {
    const order: readonly AllyType[] = types ?? ['rifleman', 'gunner', 'rifleman', 'medic', 'sniper', 'shotgunner', 'rocketeer', 'riot'];
    const n = Math.min(count, ALLY.squadMax);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const out: Ally[] = [];
    const nav = this.ctx.world.nav;
    for (let i = 0; i < n; i++) {
      const type = order[i % order.length]!;
      const across = (i - (n - 1) / 2) * 3.4;
      const back = type === 'sniper' || type === 'medic' ? -5 : type === 'shotgunner' || type === 'riot' ? -2 : 0;
      _a.set(center.x + fx * (ahead + back) - fz * across, center.y + 1, center.z + fz * (ahead + back) + fx * across);
      // A room too narrow for the line (the Sump's airlock) takes its ends in closer, rather than lose the men.
      if (!nav.nearest(_a, 6, _b)) {
        _a.set(center.x - fz * across * 0.25, center.y + 1, center.z + fx * across * 0.25);
        if (!nav.nearest(_a, 6, _b)) continue;
      }
      _a.set(center.x - fz * across * 0.5 - fx * 1.5, center.y + 1, center.z + fx * across * 0.5 - fz * 1.5);
      const at = nav.nearest(_a, 6, _dir) ? _dir : _b;
      const a = this.spawn(type, at.clone(), _b.clone(), type === 'shotgunner' ? 4 : 5, yaw);
      if (a) out.push(a);
    }
    return out;
  }

  /** `by` (co-op host): the friend who gave the order, whom he then follows; the host's own screen says nothing of it. */
  setOrder(a: Ally, order: Order, by: PlayerSystem | null = null): void {
    if (a.state !== 'up' || a.order === order) return;
    a.order = order;
    a.leader = order === 'follow' ? by : null;
    a.thinkAt = 0;
    a.patrolAt = 0;
    if (!by) this.ctx.hud.floatText(_a.copy(a.body.center).setY(a.body.center.y + 1.1), order === 'follow' ? 'ON ME' : 'HOLDING POST', ALLY_TEXT);
    this.ctx.events.emit('ally:order', { ally: a, order });
  }

  /** The player he follows: the local one, or in co-op the friend who told him to, while that friend is on their feet. */
  private leaderOf(a: Ally): PlayerSystem {
    return a.leader?.alive ? a.leader : this.ctx.player;
  }

  toggle(a: Ally, by: PlayerSystem | null = null): void {
    this.setOrder(a, a.order === 'follow' ? 'post' : 'follow', by);
    if (!by) this.ctx.audio.play('ui_confirm', { volume: 0.6 });
  }

  /** Anyone of the player's own still on his post: they all follow. All already following: back to posts. Detached men are left to their fight. */
  toggleSquad(by: PlayerSystem | null = null): void {
    let posted = false;
    for (const a of this.allies) if (!a.detached && a.state === 'up' && a.order === 'post') posted = true;
    const order: Order = posted ? 'follow' : 'post';
    for (const a of this.allies) if (!a.detached) this.setOrder(a, order, by);
    if (by) return;
    this.ctx.hud.feed(order === 'follow' ? 'SQUAD: ON ME' : 'SQUAD: BACK TO POSTS', ALLY_TEXT);
    this.ctx.audio.play('ui_confirm', { volume: 0.8 });
  }

  /** The riot line's gap. `yaw` is which way is out, toward the attackers. */
  markBreach(point: THREE.Vector3, yaw: number): void {
    this.breach = { point: point.clone(), yaw };
    for (const a of this.allies) if (a.def.stance === 'line') a.thinkAt = 0;
  }

  clearBreach(): void {
    this.breach = null;
  }

  /** The player's own stim into a downed man. False if he has none, or the man is not down. */
  playerRevive(a: Ally): boolean {
    const kit = this.stims;
    if (a.state !== 'down') return false;
    if (kit && !kit.spend()) {
      this.ctx.audio.play('ui_error');
      this.ctx.hud.feed('NO STIMS', ALLY_TEXT);
      return false;
    }
    this.reviveAlly(a);
    return true;
  }

  /** Co-op host: a friend's stim into a downed man (their own game took the stim). False if he is not down. */
  reviveBy(a: Ally): boolean {
    if (a.state !== 'down') return false;
    this.reviveAlly(a);
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  update(): void {
    const t0 = performance.now();
    const { ctx, w } = this;
    const dt = ctx.time.dt;
    const now = ctx.time.elapsed;
    w.now = now;
    this.sensePlayer();
    if (this.cover && this.cover !== this.enemies.outpost?.cover) this.cover.keepUp(ctx.world.nav as unknown as NavGrid);
    this.orders.update(ctx.time.playerDt ?? dt);
    if (this.allies.length === 0) {
      if (this.extraFoeProvider) {
        if (now >= this.foeAt) this.assignFoes(now);
      } else if (this.foesSet) {
        this.clearFoes();
      }
      this.cpuMs = 0;
      return;
    }
    if (now >= this.foeAt) this.assignFoes(now);
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i]!;
      if (a.state === 'down') this.updateDown(a, now);
      else this.updateUp(a, dt, now);
      if (a.state !== 'up' && a.manning) this.dismount(a);
      if (a.state === 'dead') continue;
      this.place(a);
      this.animate(a, dt);
    }
    this.guns.update(now);
    this.cpuMs = performance.now() - t0;
  }

  private sensePlayer(): void {
    const p = this.sense;
    const src = this.ctx.player;
    p.position.copy(src.position);
    p.eye.copy(src.eye);
    p.chest.copy(src.position);
    p.chest.y += 1;
    p.velocity.copy(src.velocity);
    p.forward.copy(src.forward);
    p.alive = src.alive;
  }

  private updateUp(a: Ally, dt: number, now: number): void {
    if (a.inTransit) return;
    const e = a.body;
    const inj = a.injuries;
    if (a.essential) {
      if (a.health < a.maxHealth) {
        a.health = Math.min(a.maxHealth, a.health + a.maxHealth * 0.14 * dt);
      }
      if (inj.bleed > 0) inj.clear();
    } else if (inj.bleed > 0) {
      const lost = inj.bleed * a.maxHealth * dt;
      if (takeHit(a, lost, false) === 'down') {
        if (a.expendable) this.die(a, UP);
        else this.goDown(a, now);
      }
      if (a.state !== 'up') return;
    }
    if (now >= a.thinkAt) this.think(a, now);
    if (a.state !== 'up') return;
    this.steer(a, now);
    e.flowUntil = 0;
    updateMovement(e, this.w, dt, this.bodies);
    // A stalled point move asks for the flow field, which leads to the player. Ours handle their own stalls.
    if (e.flowUntil > now) {
      e.flowUntil = 0;
      this.reroute(a);
    }
    this.face(a, dt);
    if (!this.manGun(a, now)) this.shoot(a, now);
    this.posture(a, now);
  }

  // -------------------------------------------------------------------------------------------
  // Thinking: what to shoot, where to stand
  // -------------------------------------------------------------------------------------------

  private think(a: Ally, now: number): void {
    a.thinkAt = now + ALLY.think * rand(0.8, 1.2);
    if (a.patient && a.patient.state !== 'down') this.dropPatient(a);
    if (a.def.medic && !a.patient && a.stims > 0) this.findPatient(a);
    if (!a.patient) this.acquire(a, now);
    this.chooseDest(a, now);
  }

  /** The enemy's living, minus non-hostiles, prisoners and the downed: nobody on our side finishes a man on the floor. */
  private shootable(e: EnemyInstance): boolean {
    if (!e.alive) return false;
    if ((e as { nonHostile?: boolean }).nonHostile === true) return false;
    const s = soldierOf(e);
    return !s || (!s.surrendered && !s.downed && s.fate !== 'surrender');
  }

  private eye(a: Ally, out: THREE.Vector3): THREE.Vector3 {
    out.copy(a.body.position);
    out.y += a.body.def.eyeHeight;
    return out;
  }

  private clearLine(from: THREE.Vector3, to: THREE.Vector3): boolean {
    _dir.subVectors(to, from);
    const d = _dir.length();
    if (d < 0.3) return true;
    _dir.divideScalar(d);
    return !raycastWorld(this.ctx.physics, from, _dir, d - 0.3);
  }

  /** Scores the enemy he would rather shoot. Higher is better; -Infinity for never. */
  private rate(a: Ally, e: EnemyInstance, dist: number): number {
    const def = a.def;
    if (dist > this.range(a)) return -Infinity;
    // On a mounted gun he takes what the gun can swing to.
    if (a.manning && a.mount && !inArc(a.mount, e.center)) return -Infinity;
    let score = -dist;
    if (def.gun.closeBad > 0 && dist < def.gun.closeBad) score -= 30;
    if (def.stance === 'high') score += (e.id === 'sniper' || e.id === 'rocketeer' ? 25 : 0) + dist * 1.5;
    if (def.antiArmour) score += e.isBoss || e.id === 'brute' || e.id === 'juggernaut' ? 40 : 0;
    // The man the player is already on is his. Riflemen take what he is not shooting.
    _a.subVectors(e.center, this.ctx.player.eye).normalize();
    if (_a.dot(this.ctx.player.forward) > 0.985) score -= 8;
    if (e === a.target) score += 6;
    return score;
  }

  private acquire(a: Ally, now: number): void {
    const { enemies } = this;
    const def = a.def;
    const eye = this.eye(a, _b);
    a.hasArmour = false;
    if (def.antiArmour && this.findArmour(a, eye)) {
      a.target = null;
      a.seenAt = now;
      return;
    }
    const n = enemies.query(a.body.position, this.range(a), this.candidates);
    const ranked = this.ranked;
    const score = this.rankScore;
    ranked.length = score.length = 0;
    for (let i = 0; i < n; i++) {
      const e = this.candidates[i]!;
      if (!this.shootable(e)) continue;
      const s = this.rate(a, e, e.position.distanceTo(a.body.position));
      if (!Number.isFinite(s)) continue;
      let at = Math.min(ranked.length, MAX_CANDIDATES - 1);
      if (ranked.length === MAX_CANDIDATES && s <= score[at]!) continue;
      if (ranked.length < MAX_CANDIDATES) ranked.length = score.length = ranked.length + 1;
      while (at > 0 && score[at - 1]! < s) {
        ranked[at] = ranked[at - 1]!;
        score[at] = score[at - 1]!;
        at--;
      }
      ranked[at] = e;
      score[at] = s;
    }
    let rays: number = ALLY.raysPerThink;
    for (let i = 0; i < ranked.length && rays > 0; i++) {
      const e = ranked[i]!;
      rays--;
      if (!this.clearLine(eye, e.center)) continue;
      a.target = e;
      a.seenAt = now;
      a.lastSeen.copy(e.center);
      return;
    }
    if (a.target && (!this.shootable(a.target) || now - a.seenAt > ALLY.memory)) a.target = null;
  }

  /** Metres he engages to: his gun's, or the mounted gun's while he is on one. */
  private range(a: Ally): number {
    return a.manning ? GUN_RANGE : a.def.gun.range;
  }

  /** A rocketeer's first look is for a vehicle in range and in sight. */
  private findArmour(a: Ally, eye: THREE.Vector3): boolean {
    const v = this.enemies.vehicles;
    if (!v) return false;
    const maxR = a.def.gun.range;
    const minR = a.def.gun.closeBad;
    const maxR2 = maxR * maxR;
    const minR2 = minR * minR;
    const live = v.live;
    let n = 0;
    for (let i = 0; i < live.length; i++) {
      const car = live[i]!;
      if (!car.alive) continue;
      const d2 = car.position.distanceToSquared(a.body.position);
      if (d2 >= maxR2 || d2 < minR2) continue;
      let slot = this.armourCands[n];
      if (!slot) {
        slot = { pos: car.position, d2 };
        this.armourCands.push(slot);
      } else {
        slot.pos = car.position;
        slot.d2 = d2;
      }
      n++;
    }
    if (n === 0) return a.hasArmour;
    // Insertion sort by ascending squared distance so the first clear LOS is guaranteed closest.
    for (let i = 1; i < n; i++) {
      const cur = this.armourCands[i]!;
      let j = i - 1;
      while (j >= 0 && this.armourCands[j]!.d2 > cur.d2) {
        this.armourCands[j + 1] = this.armourCands[j]!;
        j--;
      }
      this.armourCands[j + 1] = cur;
    }
    for (let i = 0; i < n; i++) {
      const pos = this.armourCands[i]!.pos;
      _a.set(pos.x, pos.y + 1.2, pos.z);
      if (!this.clearLine(eye, _a)) continue;
      a.armour.copy(_a);
      a.hasArmour = true;
      return true;
    }
    return a.hasArmour;
  }

  private findPatient(a: Ally): void {
    let best: Ally | null = null;
    let bestD: number = a.def.medic!.reach;
    for (const o of this.allies) {
      if (o === a || o.state !== 'down' || o.treatedBy) continue;
      const d = o.body.position.distanceTo(a.body.position);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (!best) return;
    a.patient = best;
    best.treatedBy = a;
    a.treatUntil = 0;
    a.target = null;
  }

  private dropPatient(a: Ally): void {
    if (a.patient?.treatedBy === a) a.patient.treatedBy = null;
    a.patient = null;
    a.treatUntil = 0;
  }

  /** Where his feet should go: the anchor his order gives him, and cover near it if he is in a fight. */
  private chooseDest(a: Ally, now: number): void {
    const p = this.leaderOf(a);
    const e = a.body;
    if (a.scriptedGoal) {
      this.claim(a, null);
      e.pace = ALLY.runPace;
      this.setDest(a, a.scriptedGoal);
      return;
    }
    if (a.patient) {
      this.setDest(a, a.patient.body.position);
      return;
    }
    if (a.mount && a.order === 'post') {
      this.claim(a, null);
      e.pace = 1;
      this.setDest(a, this.gunSpot(a, a.mount, _a));
      return;
    }
    // The anchor: a slot behind the player, a place in the riot line, or the post.
    let radius = a.postRadius;
    const anchor = _a;
    if (a.order === 'follow') {
      let index = 0, count = 0;
      for (const o of this.allies) {
        if (o.state !== 'up' || o.order !== 'follow') continue;
        if (o === a) index = count;
        count++;
      }
      followSlot(index, count, p.position.x, p.position.z, p.forward.x, p.forward.z, _slot);
      anchor.set(_slot.x, p.position.y + 1, _slot.z);
      if (!this.ctx.world.nav.nearest(anchor, 4, anchor)) anchor.copy(p.position);
      radius = ALLY.followCover;
      e.pace = anchor.distanceTo(e.position) > ALLY.catchUp ? ALLY.runPace : 1.15;
    } else if (a.def.stance === 'line' && this.breach) {
      this.lineSlot(a, anchor);
      radius = 0;
      e.pace = 1.3;
    } else {
      anchor.copy(a.post);
      e.pace = a.target ? 1 : 0.6;
    }

    const threat = a.target ? a.target.position : a.hasArmour ? a.armour : null;
    if (threat && radius > 0 && this.cover) {
      const q = this.query;
      q.anchor.copy(anchor);
      q.radius = radius;
      q.threat.copy(threat);
      q.near = a.def.near;
      q.far = a.def.far;
      q.uid = e.uid;
      q.from.copy(e.position);
      q.height = a.def.height;
      const spot = this.keepSpot(a, threat) ?? this.cover.pick(q, _reading);
      if (spot !== a.spot) this.claim(a, spot);
      if (spot) {
        a.fireSide = _reading.side;
        const lean = _reading.side < 0 ? spot.leanLeft : _reading.side > 0 ? spot.leanRight : null;
        this.setDest(a, lean ?? spot.position);
        return;
      }
    } else if (!threat && a.spot) this.claim(a, null);

    if (threat) {
      // No cover: hold where he is if that is inside his ground, otherwise go to it.
      if (e.position.distanceTo(anchor) <= Math.max(radius, 1.5)) this.setDest(a, e.position);
      else this.setDest(a, anchor);
      return;
    }
    if (a.order === 'post' && (a.def.stance === 'patrol' || a.def.stance === 'guard') && radius > 0) {
      if (now < a.patrolAt && a.dest.distanceTo(a.post) <= radius + 0.5) return;
      a.patrolAt = now + rand(ALLY.patrolEvery[0], ALLY.patrolEvery[1]);
      const r = radius * (a.def.stance === 'guard' ? 0.5 : 1) * Math.sqrt(Math.random());
      const t = rand(0, TAU);
      _b.set(a.post.x + Math.sin(t) * r, a.post.y + 1, a.post.z + Math.cos(t) * r);
      if (this.ctx.world.nav.nearest(_b, 3, _b)) this.setDest(a, _b);
      return;
    }
    this.setDest(a, anchor);
  }

  /** The gun's seat, or a step beside it along the wall while the player is at it or anyone else is on it. */
  private gunSpot(a: Ally, g: AllyMount, out: THREE.Vector3): THREE.Vector3 {
    out.copy(g.standAt);
    const p = this.ctx.player.position;
    const taken = (g.occupant !== null && g.occupant !== a) || Math.hypot(p.x - g.standAt.x, p.z - g.standAt.z) < GUN_YIELD;
    if (!taken) return out;
    // Along the wall: square to the way the gun faces.
    out.x += Math.cos(g.spec.yaw) * 1.4;
    out.z -= Math.sin(g.spec.yaw) * 1.4;
    return out;
  }

  /**
   * A man posted on a mounted gun works it while he stands at its seat and holds his post: on, aimed at his target inside its arc, the
   * trigger in bursts. He steps off for the player, when he leaves the seat, or goes down. True while he is on it: his own gun is quiet.
   * Public for the tests.
   */
  manGun(a: Ally, now: number): boolean {
    const g = a.mount;
    if (!g || a.order !== 'post' || a.patient || a.state !== 'up' || a.body.downed || a.body.carried) {
      if (a.manning) this.dismount(a);
      return false;
    }
    const e = a.body;
    const p = this.ctx.player.position;
    const seated = e.position.distanceToSquared(g.standAt) < 0.75 ** 2;
    const player = Math.hypot(p.x - g.standAt.x, p.z - g.standAt.z) < GUN_YIELD;
    if (!a.manning) {
      if (!seated || player || !g.occupy(a)) return false;
      a.manning = true;
      a.target = null;
    } else if (!seated || player || g.occupant !== a) {
      this.dismount(a);
      return false;
    }
    const at = this.aimPoint(a);
    if (at && now - a.seenAt < ALLY.think * 2.5 && inArc(g, at)) {
      g.aimAt(at);
      g.trigger(now % (GUN_BURST + GUN_PAUSE) < GUN_BURST);
    } else g.trigger(false);
    return true;
  }

  private dismount(a: Ally): void {
    a.manning = false;
    if (!a.mount || a.mount.occupant !== a) return;
    a.mount.trigger(false);
    a.mount.vacate(a);
  }

  /** The spot he has, while it still gives him a shot at the threat from inside his ground. */
  private keepSpot(a: Ally, threat: THREE.Vector3): CoverSpot | null {
    const s = a.spot;
    if (!s || !this.cover) return null;
    this.cover.read(s, threat, _reading);
    return _reading.canShoot ? s : null;
  }

  private claim(a: Ally, spot: CoverSpot | null): void {
    if (a.spot && a.spot.claimedBy === a.body.uid) a.spot.claimedBy = 0;
    a.spot = spot;
    if (spot) spot.claimedBy = a.body.uid;
  }

  /** Riot line: shields side by side across the gap, square to the way out. */
  private lineSlot(a: Ally, out: THREE.Vector3): void {
    const b = this.breach!;
    let index = 0, count = 0;
    for (const o of this.allies) {
      if (o.state !== 'up' || o.def.stance !== 'line' || o.order !== 'post') continue;
      if (o === a) index = count;
      count++;
    }
    const across = (index - (count - 1) / 2) * ALLY.lineGap;
    out.set(b.point.x + Math.cos(b.yaw) * across, b.point.y + 1, b.point.z - Math.sin(b.yaw) * across);
    if (!this.ctx.world.nav.nearest(out, 2, out)) out.copy(b.point);
  }

  private setDest(a: Ally, to: THREE.Vector3): void {
    if (a.dest.distanceTo(to) < 1.2 && a.route.count > 0) return;
    a.dest.copy(to);
    this.reroute(a);
  }

  private reroute(a: Ally): void {
    const e = a.body;
    const now = this.w.now;
    // A post across the fort (a hire walking from the barracks to a gun, a man sent to the far side) is past the default search.
    // The long search is a few milliseconds, so one a frame, and a man keeps a long route he has rather than search it again.
    const far = Math.hypot(a.dest.x - e.position.x, a.dest.z - e.position.z) > LONG_FROM;
    if (far && (now === this.longAt || (a.longTo.distanceTo(a.dest) < 1.2 && a.route.count > 1 && now < a.longUntil))) {
      a.progressAt = now + (now === this.longAt ? 0.1 : STALL_SECONDS);
      a.progressFrom.copy(e.position);
      return;
    }
    if (far) {
      this.longAt = now;
      a.longTo.copy(a.dest);
      a.longUntil = now + LONG_KEEP;
    }
    a.via = null;
    const budget = far ? LONG_ROUTE : undefined;
    if (!this.routes?.find(e.position, a.dest, a.route, null, budget) || a.route.count === 0) {
      a.via = this.gateway(e.position, a.dest, budget, a.route);
      if (!a.via) {
        a.route.clear();
        a.route.push(a.dest.x, a.dest.y, a.dest.z);
      }
    }
    a.route.next = 0;
    a.progressAt = this.w.now + STALL_SECONDS;
    a.progressFrom.copy(e.position);
  }

  /**
   * No way there on the floor graph: a shut lift gate is in the way (it rises only for someone standing at it). Routes him to the
   * near side of the lift gate that best lies between, and returns it; he waits there for it to rise, then goes on (`steer`).
   */
  private gateway(from: THREE.Vector3, to: THREE.Vector3, budget: number | undefined, out: Route): Structure | null {
    const pieces = this.ctx.world.objects?.structures;
    if (!pieces || !this.routes) return null;
    const gates: { piece: Structure; score: number; x: number; z: number }[] = [];
    for (const p of pieces) {
      const spec = (p as Structure & { spec?: { x: number; z: number; yaw: number; opens?: boolean } }).spec;
      // An open gate is not what is in the way: he stands at it once it rises, and would only be routed back to it.
      if (p.kind !== 'gate' || p.stage !== 'intact' || !spec?.opens || this.walls?.isOpen(p)) continue;
      // Square to the gate, either side: a gate a ring further in has its near face on the far side of its line from him.
      const nx = Math.sin(spec.yaw), nz = Math.cos(spec.yaw);
      for (const side of [1, -1]) {
        const x = spec.x + nx * side * GATE_FRONT, z = spec.z + nz * side * GATE_FRONT;
        gates.push({ piece: p, score: Math.hypot(x - from.x, z - from.z) + Math.hypot(to.x - spec.x, to.z - spec.z), x, z });
      }
    }
    gates.sort((a, b) => a.score - b.score);
    for (let i = 0; i < Math.min(4, gates.length); i++) {
      const g = gates[i]!;
      _b.set(g.x, from.y + 1, g.z);
      if (!this.ctx.world.nav.nearest(_b, 3, _b)) continue;
      if (this.routes.find(from, _b, out, null, budget) && out.count > 0) return g.piece;
    }
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // Legs, eyes, hands
  // -------------------------------------------------------------------------------------------

  private steer(a: Ally, now: number): void {
    const e = a.body;
    const r = a.route;
    if (a.patient && a.body.position.distanceTo(a.patient.body.position) < ALLY.treatReach) {
      this.treat(a, now);
      e.mode = 'hold';
      return;
    }
    if (r.done) {
      e.mode = 'hold';
      // At a lift gate on the way: on as soon as it is up (or blown).
      if (a.via && (a.via.stage !== 'intact' || this.walls?.isOpen(a.via))) {
        a.longUntil = 0;
        this.reroute(a);
      }
      return;
    }
    const last = r.next === r.count - 1;
    const d = Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z);
    if (d < (last ? 0.4 : WAYPOINT)) {
      r.next++;
      if (r.done) {
        e.mode = 'hold';
        return;
      }
    }
    e.mode = 'point';
    e.moveTarget.set(r.x[r.next]!, r.y[r.next]!, r.z[r.next]!);
    if (now >= a.progressAt) {
      const moved = e.position.distanceTo(a.progressFrom);
      a.progressFrom.copy(e.position);
      a.progressAt = now + STALL_SECONDS;
      if (moved < STALL_METRES && e.stagger <= 0) {
        if (++a.stalls >= 3) {
          a.stalls = 0;
          if (this.ctx.world.nav.nearest(e.position, 3, _a) && reachableStep(e, this.w, _a)) {
            e.position.copy(_a);
            e.groundY = _a.y;
            e.groundSampleAt.set(_a.x, _a.z);
          }
        }
        this.reroute(a);
      } else a.stalls = 0;
    }
  }

  private aimPoint(a: Ally): THREE.Vector3 | null {
    if (a.hasArmour) return a.armour;
    return a.target ? a.target.center : null;
  }

  private face(a: Ally, dt: number): void {
    const e = a.body;
    const at = a.patient ? a.patient.body.position : this.aimPoint(a);
    if (at) {
      e.face = 'lock';
      e.yaw = dampAngle(e.yaw, Math.atan2(at.x - e.position.x, at.z - e.position.z), e.def.turn * 1.4, dt);
      return;
    }
    const moving = Math.hypot(e.velocity.x, e.velocity.z) > 0.5;
    if (moving) {
      e.face = 'move';
      return;
    }
    e.face = 'lock';
    // Standing: a riot line faces out, a follower faces where the player does, a post faces its own way.
    let yaw = a.postYaw;
    if (a.def.stance === 'line' && this.breach && a.order === 'post') yaw = this.breach.yaw;
    else if (a.order === 'follow') yaw = Math.atan2(this.leaderOf(a).forward.x, this.leaderOf(a).forward.z);
    if (!Number.isNaN(yaw)) e.yaw = dampAngle(e.yaw, yaw, e.def.turn * 0.6, dt);
  }

  private shoot(a: Ally, now: number): void {
    const at = this.aimPoint(a);
    const e = a.body;
    if (!at || a.patient || now - a.seenAt > ALLY.think * 2.5) {
      a.burstLeft = 0;
      return;
    }
    if (a.reloadUntil > 0) {
      if (now < a.reloadUntil) return;
      a.reloadUntil = 0;
      a.mag = a.def.gun.mag;
    }
    const g = a.def.gun;
    const moving = Math.hypot(e.velocity.x, e.velocity.z) > 0.8;
    if ((moving && !a.def.firesOnTheMove) || now < a.nextShotAt) return;
    // Turned far enough to have him in front.
    const want = Math.atan2(at.x - e.position.x, at.z - e.position.z);
    if (Math.abs(Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw))) > 0.5) return;
    if (a.burstLeft <= 0) a.burstLeft = randInt(g.burst[0], g.burst[1]);
    const miss = a.injuries.aimNow(now) * (moving ? 1.8 : 1);
    if (!this.guns.fire(a, at, miss, now)) {
      a.nextShotAt = now + 0.3;
      return;
    }
    a.mag--;
    a.burstLeft--;
    a.nextShotAt = now + (a.burstLeft > 0 ? g.gap : this.guns.rest(g, at.distanceTo(e.position)));
    if (a.mag <= 0) {
      a.reloadUntil = now + g.reload;
      a.burstLeft = 0;
    }
  }

  private posture(a: Ally, now: number): void {
    const e = a.body;
    let want: PostureName = 'stand';
    const moving = Math.hypot(e.velocity.x, e.velocity.z) > 0.6;
    const engaged = this.aimPoint(a) !== null && now - a.seenAt < ALLY.memory;
    if (a.treatUntil > 0) want = 'revive';
    else if (a.manning) want = 'stand';
    else if (engaged && !moving) {
      const firing = a.burstLeft > 0 || now >= a.nextShotAt - 0.15;
      if (a.spot && e.position.distanceTo(a.dest) < 0.8) {
        want = firing ? (a.fireSide < 0 ? 'leanLeft' : a.fireSide > 0 ? 'leanRight' : 'peek') : 'cover';
      // 'kneelFire', never 'kneel': that posture is a prisoner's, hands up.
      } else if (a.def.kneels) want = 'kneelFire';
      else want = 'ready';
    }
    if (a.injuries.hunched && (want === 'stand' || want === 'ready' || want === 'kneelFire' || want === 'peek')) want = 'hunched';
    (e.char.anim as unknown as Posed).setPosture?.(want);
  }

  private place(a: Ally): void {
    const e = a.body;
    const root = e.char.root;
    root.position.copy(e.position);
    root.rotation.y = e.yaw;
    e.center.copy(e.position);
    e.center.y += a.state === 'down' ? 0.35 : e.def.chest;
  }

  private animate(a: Ally, dt: number): void {
    const e = a.body;
    const player = this.ctx.player;
    const p = player.position;
    const dist = e.position.distanceTo(p);
    let inView = true;
    if (player.eye && player.forward) {
      const dx = e.position.x - player.eye.x;
      const dy = e.position.y + e.def.chest - player.eye.y;
      const dz = e.position.z - player.eye.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      inView = (dx * player.forward.x + dy * player.forward.y + dz * player.forward.z) / d > 0.62;
    }
    const near = dist < LOD_NEAR ? 0 : dist < LOD_FAR ? 1 : 2;
    e.lod = inView ? near : dist > 18 ? 3 : Math.min(near + 1, 2);
    const cos = Math.cos(e.yaw), sin = Math.sin(e.yaw);
    const vx = e.velocity.x, vz = e.velocity.z;
    const speed = a.state === 'down' ? 0 : Math.hypot(vx, vz);
    const l = this.loco;
    l.speed = speed;
    l.moveX = speed > 0.1 ? (vx * cos - vz * sin) / speed : 0;
    l.moveZ = speed > 0.1 ? (vx * sin + vz * cos) / speed : 0;
    const at = a.state === 'up' ? this.aimPoint(a) : null;
    if (at) {
      const dx = at.x - e.position.x, dz = at.z - e.position.z;
      let off = Math.atan2(dx, dz) - e.yaw;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      l.aimYaw = clamp(off, -1.2, 1.2);
      l.aimPitch = clamp(Math.atan2(at.y - (e.position.y + e.def.eyeHeight), Math.hypot(dx, dz) || 1), -0.8, 0.8);
    } else l.aimYaw = l.aimPitch = 0;
    l.aiming = at !== null;
    l.grounded = !e.airborne;
    e.char.anim.setLocomotion(l);
    e.char.anim.update(dt, e.lod);
    if (e.lod < 3) constrainPose(this.ctx.physics, e.char, a.state === 'down', dt);
    e.char.setLod?.(e.lod);
    e.char.setShadowActive?.(dist < 54);
  }

  // -------------------------------------------------------------------------------------------
  // Hurt, down, revived, dead
  // -------------------------------------------------------------------------------------------

  /**
   * An enemy round at him: rolls where it goes, then tests the world and our bodies (his and anyone behind him) for it.
   * `miss` is the shooter's nerve and gun, about 1 for a steady rifleman.
   */
  private shotAt(a: Ally, from: THREE.Vector3, damage: number, miss: number, source: string): void {
    const { physics, fx } = this.ctx;
    const range = from.distanceTo(a.body.center);
    const radius = 0.3 + range * 0.022 * miss;
    _a.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(radius * Math.sqrt(Math.random()));
    _a.add(a.body.center);
    _dir.subVectors(_a, from).normalize();
    const reach = range + 4;
    const wall = raycastWorld(physics, from, _dir, reach);
    const limit = wall ? wall.distance : reach;
    const hit = this.raycastBodies(from, _dir, limit, true);
    if (hit) {
      _b.copy(hit.point);
      const shield = hit.ally.def.shield && this.shieldStops(hit.ally, _dir);
      if (shield) fx.sparks(hit.point, _a.copy(_dir).negate(), 6, 0xffee88);
      else this.hurt(hit.ally, damage, hit.point, _dir, hit.bone, hit.region, 'bullet', source);
    } else if (wall) {
      fx.impact(wall.point, wall.normal, wall.surface, 0.5);
      _b.copy(wall.point);
    } else _b.copy(from).addScaledVector(_dir, limit);
    fx.tracer(from, _b, 'enemy');
  }

  /** A riot shield takes what comes from the front half of him. */
  private shieldStops(a: Ally, dir: THREE.Vector3): boolean {
    return -(Math.sin(a.body.yaw) * dir.x + Math.cos(a.body.yaw) * dir.z) > 0.35;
  }

  /** An enemy rocket's burst, landed on allies only. The rocket itself already did the rest. */
  private hostileBlast(point: THREE.Vector3, radius: number, damage: number, source: string): void {
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i]!;
      if (a.state === 'dead') continue;
      const d = a.body.center.distanceTo(point);
      if (d > radius || !this.clearLine(point, a.body.center)) continue;
      _dir.subVectors(a.body.center, point).add(UP).normalize();
      this.hurt(a, damage * (1 - (d / radius) * 0.5), a.body.center, _dir, undefined, 'chest', 'explosive', source);
    }
  }

  /** Any blast near him, ours included: he flinches from it and takes nothing. */
  private flinchFromBlast(center: THREE.Vector3, radius: number): void {
    for (const a of this.allies) {
      if (a.state !== 'up') continue;
      const d = a.body.center.distanceTo(center);
      if (d > radius * BLAST_REACH) continue;
      _dir.subVectors(a.body.center, center).normalize();
      a.body.char.anim.flinch(0, _dir, 0.6 * (1 - d / (radius * BLAST_REACH)));
    }
  }

  /**
   * What a hit does to him: the wound system's zones and `Injuries` price where it went, `takeHit` settles whether he stays up.
   * A head or heart hit is a hard hit rather than a death: he wears a helmet and he is worth reviving.
   */
  hurt(a: Ally, amount: number, point: THREE.Vector3, dir: THREE.Vector3, bone: number | undefined, region: GoreRegion, type: DamageType, source: string): void {
    if (a.inTransit || a.state === 'dead' || amount <= 0) return;
    const { ctx } = this;
    const now = ctx.time.elapsed;
    const char = a.body.char;
    resolveZone(bone === undefined ? undefined : char.bones[bone], bone, region, point, dir, char.rig.height / 1.85, _zone);
    const rule = ZONES[_zone.zone];
    // The wound system kills on a head or heart hit. An ally's helmet and plate make those hits hard ones instead: he is
    // worth more alive, and a man the player can revive is the point of him.
    if (_zone.zone === 'head') amount *= _zone.glancing ? 0.6 : 1.6;
    else if (_zone.zone === 'heart') amount *= 2;
    if (!a.essential && a.state === 'up' && amount > a.maxHealth * WoundTuning.graze) {
      a.injuries.add(_zone.zone, _zone.side, bone ?? 0, 0, 0, 0, amount / a.maxHealth, type, amount);
      a.body.speedMul = Math.max(0.55, a.injuries.speed) * rand(0.95, 1.05);
    }
    const floors = (rule.floors === true && amount > a.maxHealth * WoundTuning.graze) || a.injuries.legDestroyed;
    const d = this.hurtInfo;
    d.amount = amount;
    d.type = type;
    d.point.copy(point);
    d.dir.copy(dir);
    d.source = source;
    d.region = region;
    d.bone = bone;
    ctx.gore.wound(char, d, amount / a.maxHealth);
    char.hitFlash(0.5);
    if (bone !== undefined) char.anim.flinch(bone, dir, 0.7);
    ctx.fx.bloodHit(point, dir, 0.7);
    if (a.essential) {
      a.health = Math.max(a.maxHealth * 0.25, a.health - amount);
      return;
    }
    // A spared man's worst hit puts him down, and nothing finishes him there.
    if (a.spared) amount = Math.min(amount, a.state === 'down' ? 0 : a.maxHealth);
    const outcome = takeHit(a, amount, floors && a.state === 'up');
    if (outcome === 'down') {
      if (a.expendable) this.die(a, dir);
      else this.goDown(a, now);
    } else if (outcome === 'dead') this.die(a, dir);
  }

  private goDown(a: Ally, now: number): void {
    const e = a.body;
    a.bleedsOutAt = now + (a.spared ? ALLY.sparedSeconds : ALLY.downSeconds);
    a.target = null;
    a.hasArmour = false;
    a.burstLeft = 0;
    a.route.clear();
    e.mode = 'hold';
    e.velocity.set(0, 0, 0);
    this.claim(a, null);
    if (a.patient) this.dropPatient(a);
    (e.char.anim as unknown as Posed).setPosture?.('downed');
    this.props.setDown(e.char, true);
    this.ctx.audio.play(e.def.voice.pain, { position: e.center, pitch: e.def.voice.pitch });
    this.ctx.hud.feed(`${a.def.label.toUpperCase()} DOWN`, `#${ALLY_DOWN_COLOR.toString(16)}`);
    this.downTags.set(a, this.ctx.hud.follow(e.center, DOWN_TAG, `#${ALLY_DOWN_COLOR.toString(16)}`));
    this.ctx.events.emit('ally:down', { ally: a });
  }

  private updateDown(a: Ally, now: number): void {
    if (now >= a.bleedsOutAt && !a.treatedBy?.treatUntil) {
      if (a.spared) {
        this.reviveAlly(a);
        return;
      }
      a.state = 'dead';
      this.die(a, UP);
      return;
    }
    // The tag shows near enough to matter and goes when he is far off.
    const near = a.body.position.distanceTo(this.ctx.player.position) < TAG_RANGE;
    if (near !== this.downTags.has(a)) {
      if (near) this.downTags.set(a, this.ctx.hud.follow(a.body.center, DOWN_TAG, `#${ALLY_DOWN_COLOR.toString(16)}`));
      else this.untag(a);
    }
  }

  private untag(a: Ally): void {
    this.downTags.get(a)?.();
    this.downTags.delete(a);
  }

  /** A medic at his patient's side: kneels, works, and gets him up. */
  private treat(m: Ally, now: number): void {
    const p = m.patient!;
    if (m.treatUntil === 0) m.treatUntil = now + m.def.medic!.seconds;
    else if (now >= m.treatUntil) {
      m.stims--;
      this.reviveAlly(p);
      this.dropPatient(m);
    }
  }

  private reviveAlly(a: Ally): void {
    if (!revive(a)) return;
    a.injuries.clear();
    a.body.speedMul = rand(0.95, 1.05);
    a.thinkAt = 0;
    if (a.treatedBy) this.dropPatient(a.treatedBy);
    this.untag(a);
    (a.body.char.anim as unknown as Posed).setPosture?.('stand');
    this.props.setDown(a.body.char, false);
    this.ctx.hud.floatText(_a.copy(a.body.center).setY(a.body.center.y + 1.3), 'REVIVED', ALLY_TEXT);
    this.ctx.audio.play('ui_confirm', { position: a.body.center });
    this.ctx.events.emit('ally:revived', { ally: a });
  }

  /** Dead stays dead. The body goes to gore as a ragdoll and keeps his kit until the corpse is gone. */
  private die(a: Ally, dir: THREE.Vector3): void {
    const { ctx } = this;
    a.state = 'dead';
    this.ctx.audio.play(a.body.def.voice.die, { position: a.body.center, pitch: a.body.def.voice.pitch, volume: 0.7 });
    if (!a.expendable) {
      ctx.hud.feed(`${a.def.label.toUpperCase()} KILLED`, `#${ALLY_DOWN_COLOR.toString(16)}`);
    }
    _b.copy(a.body.velocity).addScaledVector(dir, 1.5);
    ctx.gore.ragdoll(a.body.char, { velocity: _b });
    ctx.events.emit('ally:dead', { ally: a });
    this.release(a, false);
  }

  /** Takes a man off unseen, body and all: the fight has moved on without him. */
  dismiss(a: Ally): void {
    const i = this.allies.indexOf(a);
    if (i >= 0) this.release(a, true);
  }

  /** A scene has him pull the trigger at a point, whatever he makes of it himself. */
  shootAt(a: Ally, at: THREE.Vector3): void {
    a.body.yaw = Math.atan2(at.x - a.body.position.x, at.z - a.body.position.z);
    this.guns.fire(a, at, 1, this.ctx.time.elapsed);
  }

  /** A scene kills him where he stands: a real body, thrown along `velocity`. */
  kill(a: Ally, velocity: THREE.Vector3): void {
    if (this.allies.includes(a)) this.die(a, velocity);
  }

  /** A scene takes him, and has its own body in his place already: dead to everyone who keeps count, with nothing left behind. */
  lose(a: Ally): void {
    if (!this.allies.includes(a)) return;
    a.state = 'dead';
    this.ctx.events.emit('ally:dead', { ally: a });
    this.release(a, true);
  }

  /** The floor joins him to his leader. A leader off the floor (a roof, a jump) says nothing either way, and counts as joined. */
  joined(a: Ally): boolean {
    const leader = this.leaderOf(a).position;
    if (!this.prepare() || !this.ctx.world.nav.nearest(leader, 1.5, _join)) return true;
    return this.routes!.find(a.body.position, _join, _way);
  }

  /**
   * Brings a man to his leader with nobody seeing him go or arrive: he comes round from behind, or from behind something, on floor that
   * joins up. `watched` says whether a body standing at a point is in any player's sight. False when it cannot be done yet.
   */
  bringUp(a: Ally, watched: (feet: THREE.Vector3) => boolean): boolean {
    const e = a.body;
    if (!this.prepare() || watched(e.position)) return false;
    const leader = this.leaderOf(a);
    const back = Math.atan2(-leader.forward.x, -leader.forward.z);
    const { nav } = this.ctx.world;
    if (!nav.nearest(leader.position, 1.5, _join)) return false;
    for (const metres of ALLY.joinAt) {
      for (let i = 0; i < 9; i++) {
        // Straight behind first, then out to either side.
        const turn = back + Math.ceil(i / 2) * (i % 2 ? 0.42 : -0.42);
        _spot.set(leader.position.x + Math.sin(turn) * metres, leader.position.y + 0.5, leader.position.z + Math.cos(turn) * metres);
        if (!nav.nearest(_spot, 2, _spot) || Math.abs(_spot.y - leader.position.y) > 4 || watched(_spot)) continue;
        if (this.allies.some(o => o !== a && o.body.position.distanceToSquared(_spot) < 1.2)) continue;
        if (this.enemies.query(_spot, 5, this.candidates) > 0) continue;
        if (!this.routes!.find(_spot, _join, _way) || _way.length > metres * 2.5) continue;
        this.claim(a, null);
        e.position.copy(_spot);
        e.groundY = _spot.y;
        e.groundSampleAt.set(_spot.x, _spot.z);
        e.lastProgress.copy(_spot);
        e.velocity.set(0, 0, 0);
        e.airborne = false;
        a.route.clear();
        a.dest.copy(_spot);
        a.longUntil = a.stalls = a.thinkAt = 0;
        this.place(a);
        return true;
      }
    }
    return false;
  }

  /** Off the roster. `keepBody` false: gore owns the body now. */
  private release(a: Ally, withBody: boolean): void {
    if (a.manning) this.dismount(a);
    this.untag(a);
    this.claim(a, null);
    if (a.patient) this.dropPatient(a);
    if (a.treatedBy) this.dropPatient(a.treatedBy);
    for (const o of this.allies) if (o.patient === a) this.dropPatient(o);
    if (withBody) {
      this.props.strip(a.body.char);
      a.body.char.release();
    }
    const i = this.allies.indexOf(a);
    if (i >= 0) this.allies.splice(i, 1);
    const j = this.bodies.indexOf(a.body);
    if (j >= 0) this.bodies.splice(j, 1);
    this.clearFoesOn(a);
    a.body.alive = false;
    this.pool.release(a);
  }

  // -------------------------------------------------------------------------------------------
  // The enemy's side: who they shoot
  // -------------------------------------------------------------------------------------------

  /** A few enemy soldiers a tick look for the nearest ally in sight, and turn on him if the rule says so. */
  private assignFoes(now: number): void {
    this.foeAt = now + ALLY.foeTick;
    const o = this.enemies.outpost;
    if (!o) return;
    const list = o.soldiers;
    if (list.length === 0) return;
    this.foesSet = true;
    let rays: number = ALLY.foeRays;
    for (let k = 0; k < list.length && rays > 0; k++) {
      this.foeCursor = (this.foeCursor + 1) % list.length;
      const s = list[this.foeCursor]!;
      if (!s.fighting) {
        s.foe = null;
        continue;
      }

      // Check priority non-infantry Foes (e.g., friendly tanks for AT rocketeers, or FOB Vanguard Core during a breach)
      const extra = this.extraFoeProvider ? this.extraFoeProvider(s) : null;
      const preferExtra = extra !== null && (s.e.id === 'rocketeer' || extra.center.distanceTo(s.e.position) < 42);

      let best: Ally | null = null;
      let bestD: number = ALLY.foeRange;
      if (!preferExtra) {
        for (const a of this.allies) {
          if (a.state !== 'up') continue;
          const d = a.body.position.distanceTo(s.e.position);
          if (d < bestD) {
            bestD = d;
            best = a;
          }
        }
      }

      const candidate: Foe | null = preferExtra ? extra : (best ?? extra);
      if (!candidate || !candidate.alive) {
        s.foe = null;
        continue;
      }

      rays--;
      _a.copy(s.e.position);
      _a.y += s.e.def.eyeHeight;
      const candD = candidate.center.distanceTo(s.e.position);
      const seen = this.clearLine(_a, candidate.center);
      if (candidate === extra) {
        // Extra war targets (tanks / FOB Core) are large & high-priority when visible or within close RPG range
        s.foe = (seen || candD < 36) ? extra : null;
      } else {
        s.foe = seen && prefersAlly(s.sees, s.e.dist, bestD) ? best : null;
      }
    }
  }

  private clearFoes(): void {
    const o = this.enemies.outpost;
    if (o) for (const s of o.soldiers) s.foe = null;
    this.foesSet = false;
  }

  private clearFoesOn(a: Ally): void {
    const o = this.enemies.outpost;
    if (o) for (const s of o.soldiers) if (s.foe === a) s.foe = null;
  }

  // -------------------------------------------------------------------------------------------
  // Rays: the crosshair, CHECK FIRE, enemy rounds
  // -------------------------------------------------------------------------------------------

  private readonly rayOut: AllyRayHit & { bone: number | undefined; region: GoreRegion } = { ally: null as unknown as Ally, distance: 0, point: new THREE.Vector3(), bone: undefined, region: 'chest' };

  /**
   * The nearest of our bodies along a ray, up or down. A cheap upright capsule first, then the bones. The result is reused.
   * `upOnly` skips the downed, for enemy rounds, which have stopped aiming at them.
   */
  raycastBodies(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, upOnly = false): (AllyRayHit & { bone: number | undefined; region: GoreRegion }) | null {
    let best = maxDist;
    let found = false;
    const out = this.rayOut;
    for (const a of this.allies) {
      if (a.state === 'dead' || (upOnly && a.state !== 'up')) continue;
      const e = a.body;
      const h = a.state === 'down' ? 0.7 : e.char.rig.height;
      // Ray against a vertical segment: the closest approach, in the flat, then a height check.
      _a.subVectors(e.position, origin);
      const along = _a.dot(dir);
      if (along < 0 || along - 1.5 > best) continue;
      _b.copy(origin).addScaledVector(dir, along);
      const flat = Math.hypot(_b.x - e.position.x, _b.z - e.position.z);
      if (flat > e.def.radius + 0.6 || _b.y < e.position.y - 0.3 || _b.y > e.position.y + h + 0.3) continue;
      const hit = this.ctx.gore.raycastCharacter(e.char, origin, dir, best);
      if (!hit || hit.distance >= best) continue;
      best = hit.distance;
      found = true;
      out.ally = a;
      out.distance = hit.distance;
      out.point.copy(hit.point);
      out.bone = hit.bone;
      out.region = hit.region;
    }
    return found ? out : null;
  }

  /** For the crosshair: the nearest ally along the ray, before any wall in the way or not (the caller tests walls). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): AllyRayHit | null {
    if (this.allies.length === 0) return null;
    return this.raycastBodies(origin, dir, maxDist);
  }

  /** The player fired along this line. A round that meets one of ours passes through him: a green spark, a flinch, CHECK FIRE. */
  private checkFire(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const allies = this.allies;
    const count = allies.length;
    if (count === 0) return;
    let nearRay = false;
    for (let i = 0; i < count; i++) {
      const a = allies[i]!;
      if (a.state === 'dead') continue;
      const c = a.body.center;
      const ox = c.x - origin.x;
      const oy = c.y - origin.y;
      const oz = c.z - origin.z;
      const along = ox * dir.x + oy * dir.y + oz * dir.z;
      if (along < -1.3 || along > 201.3) continue;
      const dx = ox - dir.x * along;
      const dy = oy - dir.y * along;
      const dz = oz - dir.z * along;
      if (dx * dx + dy * dy + dz * dz <= 1.69) {
        nearRay = true;
        break;
      }
    }
    if (!nearRay) return;
    const { ctx } = this;
    const wall = raycastWorld(ctx.physics, origin, dir, 200);
    const hit = this.raycastBodies(origin, dir, wall ? wall.distance : 200);
    if (!hit) return;
    const a = hit.ally;
    _dir.copy(dir).negate();
    ctx.fx.sparks(hit.point, _dir, 8, 0x3dff7a);
    if (hit.bone !== undefined) a.body.char.anim.flinch(hit.bone, dir, 0.5);
    const now = ctx.time.elapsed;
    a.checkFireAt = now;
    if (now - this.checkFireAt < ALLY.checkFireGap) return;
    this.checkFireAt = now;
    ctx.hud.floatText(_a.copy(a.body.center).setY(a.body.center.y + 1.2), 'CHECK FIRE', CHECK_FIRE_TEXT);
    ctx.events.emit('ally:checkFire', { ally: a });
  }
}

export function createAllies(ctx: Ctx): AllySystem {
  return new AllySystem(ctx);
}

/** Types in the order the lab shows them. */
export { ALLY_ORDER };

/** True when `at` is inside the arc the gun swings through. */
function inArc(g: AllyMount, at: THREE.Vector3): boolean {
  const want = Math.atan2(-(at.x - g.pivot.x), -(at.z - g.pivot.z));
  const off = Math.atan2(Math.sin(want - g.spec.yaw), Math.cos(want - g.spec.yaw));
  return Math.abs(off) <= g.spec.arc + 0.05;
}
