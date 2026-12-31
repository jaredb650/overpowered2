/**
 * The mission's hands in the real game. Every method here is the plainest thing that works with what the game has today, and any of
 * them can be replaced with `campaign.provide`, as `vehicle` is by the system that has the vehicles.
 */
import { CHIPS, migrateChipId, type ChipRack } from '../contracts/chips';
import * as THREE from 'three';
import type { Ally, AllyType } from '../allies';
import { CG, type Ctx, type GameEvents, type MusicState } from '../core/contracts';
import type { CallInId, EnemyId, EnemyInstance, ModId, PickupKind, WeaponId } from '../core/gameplay';
import type { AdaptationId } from '../enemies/commander/adaptations';
import type { Rank } from '../enemies/outpost/rank';
import type { Line } from '../enemies/commander/lines';
import type { Enemy } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import { MAX_HOSTILE } from '../enemies/outpost/doctrine';
import type { ActionId } from '../enemies/outpost/planner';
import { Route } from '../enemies/outpost/routes';
import type { OutpostSquad } from '../enemies/outpost/squad';
import type { Emplacement } from '../vehicles/emplacement';
import { Courier } from './courier';
import { CutscenePlayer } from './cutscene';
import { Doors, floors } from './doors';
import { KeepUp, watched } from './keepUp';
import type { CampaignHud } from './hud';
import { CLEAR_FIGHTS, confineDefender } from './outpost/encounters';
import { Incursion } from './holdfast/incursion';
import { PORT_FIGHTS, portBounds } from './holdfast/encounters';
import { portTurn } from './holdfast/route';
import { nextTurn, type Turn } from './outpost/route';
import { Racks } from './racks';
import { WEAPONS } from '../weapons/data';
import type { MissionRunner } from './runner';
import type { BattleOrder, Beat, Callout, Cutscene, DoorDef, FrameAct, Loadout, Mark, MissionHost, ObjectiveState, SquadOrder, SquadOrders } from './types';
import { War } from './war';

/** Seconds between men coming on, the same walk-in the waves use. */
const MAN_GAP = 0.55;
/** A squad spreads over this much ground when it arrives, so nobody spawns inside anybody. */
const SPREAD = 1.6;
const SPAWN_SEARCH = 4;
/** Nobody picks a place this near a player to come on at, if his mark gives him another. */
const SPAWN_CLEAR = 9;
/** A squad with other places to come on waits this long for one of them to be out of sight, looking this often. */
const SIGHT_WAIT = 5, SIGHT_LOOK = 0.5;
const INTERMISSION = 8;
/** Share of the score the Council keeps for each replacement. */
const REDEPLOY_FEE = 0.1;
const MARKER_COLOR = '#ffc14a';
/** Seconds the picture takes to go, and to come back once the player is out of the dark room. */
const LIGHTS_OUT = 0.12;
const LIGHTS_BACK = 1.4;
/** Seconds of black after the Packmule goes in. */
const CRASH_SECONDS = 1.6;
/** How long a squad is held to a drill it was told to run. */
const DRILL_SECONDS = 14;
/** Men leaving unseen: this often, this many looked at, one gone at most. */
const SLIP_EVERY = 0.1;
const SLIP_LOOKS = 4;
const DEPLOY_GRACE = 2.5;
/** A sniper's round into one of the player's own men (`wound`, `lose`): from this high over a mark, and what it does. */
const SNIPED = { height: 3.5, wound: 1, kill: 3 } as const;
const CRASH_UP = new THREE.Vector3(0, 1, 0);
const _paneRotation = new THREE.Quaternion();
const _paneHalf = new THREE.Vector3();

const _v = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _berth = new THREE.Vector3();
const _join = new THREE.Vector3();
const _way = new Route();
const _eye = new THREE.Vector3();
const _look = new THREE.Vector3();

interface Arrival {
  tag: string;
  men: readonly EnemyId[];
  at: THREE.Vector3;
  seat: number;
  orders: SquadOrders;
  light: boolean;
  /** Seconds it has been held back because every place of its was in view. */
  waited: number;
  /** Where else it may come on, if somebody can see `at` (types.ts, Mark.or). */
  or: readonly (readonly [number, number, number])[];
}

export class GameHost implements MissionHost {
  readonly doors: Doors;
  private readonly keepUp: KeepUp;
  /** Tags told to leave unseen (`sweep`), and where the next look starts. */
  private readonly slipping = new Set<string>();
  private slipClock = 0;
  private slipNext = 0;
  readonly racks: Racks;
  readonly film: CutscenePlayer;
  readonly war: War;
  readonly courier: Courier;
  runner!: MissionRunner;

  private readonly tagOf = new Map<number, string>();
  private readonly arrivals: Arrival[] = [];
  private readonly held = new Map<string, OutpostSquad[]>();
  private readonly markers = new Map<string, { at: Mark; turn?: Turn | null; off: () => void }>();
  private readonly stragglers = new Map<number, () => void>();
  private readonly outsideSince = new Map<number, number>();
  private arrivalClock = 0;
  /** Tag for the next body to appear. */
  private tagging: string | null = null;
  private bossTag: string | null = null;
  private rideDone: (() => void) | null = null;
  /** Where a circling ride's missile comes from, once `comeAbout` has been called. Null keeps it circling. */
  private launcher: THREE.Vector3 | null = null;
  private level = 1;
  /** The player's Bailiffs, and each battle's. A man leaves these lists as he dies, before the pool can hand him out again. */
  readonly squadMen: Ally[] = [];
  private insertion: Incursion | null = null;
  private readonly battles = new Map<string, Ally[]>();

  constructor(private readonly ctx: Ctx, private readonly ui: CampaignHud, calls: readonly Callout[] = [], fronts: Readonly<Record<string, { name: string; place: string }>> = {}) {
    this.doors = new Doors(ctx, this.squadMen);
    this.keepUp = new KeepUp(ctx, this.squadMen, () => this.crowd?.());
    this.racks = new Racks(ctx);
    this.film = new CutscenePlayer(ctx, ui);
    this.war = new War(ctx, {
      tagOf: uid => this.tagOf.get(uid),
      squadMen: this.squadMen,
      release: tag => this.release(tag),
      signal: name => this.runner.signal(name),
      // Read each time: co-op replaces both (net/mission.ts).
      cue: (name, ...args) => this.cue(name, ...args),
      crowd: () => this.crowd?.(),
    }, calls, fronts);
    this.courier = new Courier(ctx, name => this.runner.signal(name));
    const { events } = ctx;
    events.on('enemy:spawned', e => {
      if (this.tagging) this.enlist(e.enemy, this.tagging);
    });
    events.on('enemy:killed', e => this.gone(e.enemy, true, e.damage.source));
    events.on('enemy:surrendered', e => this.gone(e.enemy, false, ''));
    events.on('enemy:escaped', e => this.gone(e.enemy, false, ''));
    events.on('enemy:hit', e => {
      if (this.runner?.mission.stealth) return;
      const tag = this.tagOf.get(e.enemy.uid);
      if (tag) this.release(tag);
    });
    events.on('ally:dead', e => {
      for (const list of [this.squadMen, ...this.battles.values()]) {
        const i = list.indexOf(e.ally);
        if (i >= 0) list.splice(i, 1);
      }
    });
    events.on('commander:person', e => {
      const body = this.manager.outpost?.commander.person.body;
      if (e.arrived && body && this.bossTag) this.tagOf.set(body.uid, this.bossTag);
    });
  }

  private get manager(): EnemyManager {
    return this.ctx.enemies as EnemyManager;
  }

  enlist(e: EnemyInstance, tag: string): void {
    this.tagOf.set(e.uid, tag);
    if (this.runner.mission.id === 'outpost') confineDefender(e as Enemy, tag);
    if (this.runner.mission.id === 'foreclosure') (e as Enemy).combatBounds = portBounds.get(tag) ?? null;
  }

  private gone(e: EnemyInstance, killed: boolean, source: string): void {
    const tag = this.tagOf.get(e.uid);
    if (tag === undefined) {
      if (killed) this.runner.noteKill(null, source);
      return;
    }
    this.stragglers.get(e.uid)?.();
    this.stragglers.delete(e.uid);
    this.tagOf.delete(e.uid);
    this.outsideSince.delete(e.uid);
    if (this.runner.mission.id === 'outpost' || this.runner.mission.id === 'foreclosure') (e as Enemy).combatBounds = null;
    this.runner.unitGone(tag, killed, source);
    if (killed && this.ctx.bulletCam) {
      const beat = this.runner.beat?.id ?? '';
      const fights = this.runner.mission.id === 'foreclosure' ? PORT_FIGHTS : CLEAR_FIGHTS;
      const tags = fights[beat]?.tags;
      if (tags?.includes(tag) && tags.every(t => this.runner.spawned(t) > 0 && this.runner.left(t) === 0))
        this.ctx.bulletCam.encounterCleared(e.uid);
    }
  }

  playerAt(out: { x: number; y: number; z: number }): void {
    const { position } = this.ctx.player;
    out.x = position.x;
    out.y = position.y;
    out.z = position.z;
  }

  listen(name: keyof GameEvents, fn: (payload: unknown) => void): () => void {
    return this.ctx.events.on(name, fn);
  }

  speak(line: Line, done: () => void): void {
    this.ui.speak(line, done);
  }

  isSpeaking(): boolean {
    return this.ui.isSpeaking();
  }

  hush(): void {
    this.ui.hush();
  }

  objectives(list: readonly ObjectiveState[]): void {
    this.ui.objectives(list);
    if (this.runner.mission.id === 'foreclosure') {
      this.racks.guide(list.find(o => !o.done && (o.id === 'shanties' || o.id === 'wall' && o.at))?.id);
    }
    for (const [id, marker] of this.markers) {
      if (list.some(o => o.id === id && !o.done && o.at === marker.at)) continue;
      marker.off();
      this.markers.delete(id);
    }
    for (const o of list) {
      if (o.done || !o.at || this.markers.has(o.id)) continue;
      this.markers.set(o.id, { at: o.at, off: () => {} });
    }
    this.updateMarkers();
  }

  /** A thrown or carried body can bypass steering. Allow it to land before
   * treating a defender lost outside the encounter as an escape, never a kill. */
  private checkDefenders(): void {
    const { alive } = this.manager;
    for (let i = alive.length - 1; i >= 0; i--) {
      const e = alive[i]!;
      const bounds = e.combatBounds;
      if (!bounds) continue;
      if (bounds.containsPoint(e.position) || e.carried || e.airborne && e.position.y > bounds.max.y) {
        this.outsideSince.delete(e.uid);
        continue;
      }
      const since = this.outsideSince.get(e.uid);
      if (since === undefined) this.outsideSince.set(e.uid, this.runner.elapsed);
      else if (this.runner.elapsed - since >= 3) {
        this.ctx.events.emit('enemy:escaped', { enemy: e });
        this.manager.withdraw(e);
      }
    }
  }

  private markStragglers(): void {
    const port = this.runner.mission.id === 'foreclosure';
    const beat = this.runner.beat?.id ?? '';
    const fight = port ? PORT_FIGHTS[beat] : undefined;
    const tags = port ? fight?.tags : CLEAR_FIGHTS[beat]?.tags;
    let left = 0;
    if (tags) for (const tag of tags) left += this.runner.left(tag);
    // A runner beyond the encounter needs a live bearing back even when the
    // whole squad is still up. Show one survivor until the last few remain.
    const overshot = fight && !fight.bounds.containsPoint(this.ctx.player.position);
    const many = left > (port ? 3 : 2);
    if (!tags || left === 0 || many && !overshot) {
      if (this.stragglers.size) this.clearStragglers();
      return;
    }
    for (const e of this.manager.alive) {
      if (many && this.stragglers.size) break;
      const tag = this.tagOf.get(e.uid);
      if (this.stragglers.has(e.uid) || !tag || !tags.includes(tag)) continue;
      let label = 'REMAINING';
      if (beat === 'wall') label = tag === 'wallGun.west' ? 'WEST GUNNER' : 'EAST GUNNER';
      if (port && beat === 'landing') label = tag === 'sniper' ? 'SNIPER' : 'SHANTY GUARD';
      this.stragglers.set(e.uid, this.ctx.hud.follow(e.center, label, '#ff7048', false, true));
    }
  }

  private clearStragglers(): void {
    for (const off of this.stragglers.values()) off();
    this.stragglers.clear();
  }

  private updateMarkers(): void {
    const port = this.runner.mission.id === 'foreclosure';
    const routed = this.runner.mission.id === 'outpost';
    for (const [id, m] of this.markers) {
      const { position, parked } = this.ctx.player;
      let turn = port ? portTurn(id, position, parked, this.ctx.world.objects.structures) : routed ? nextTurn(id, m.at, position) : null;
      if (port && id === 'wall' && this.war.planting) turn = null;
      if (m.turn === turn) continue;
      m.off();
      m.turn = turn;
      if (port && !turn) continue;
      const point = _v.set(...(turn?.at ?? m.at.at)).clone();
      if (routed || port) point.y += 0.65;
      // Leave the glass clear for the reveal. Restore the route pin when the Commander retreats.
      const persistent = port || routed && (id !== 'boss' || turn !== null);
      m.off = this.ctx.hud.marker(point, turn?.label ?? '', MARKER_COLOR, persistent);
    }
  }

  hint(text: string, seconds: number): void {
    this.ui.hint(text, seconds);
  }

  banner(text: string, sub?: string): void {
    this.ctx.hud.banner(text, sub);
  }

  door(id: string, def: DoorDef, open: number, seconds: number, done: () => void): void {
    this.doors.set(id, def, open, seconds, done);
  }

  squad(order: SquadOrder, at: Mark): void {
    this.arrivals.push({ tag: order.tag, men: order.men, at: new THREE.Vector3(...at.at), seat: 0, orders: order.orders ?? 'hunt', light: order.light === true, or: at.or ?? [], waited: 0 });
  }

  release(tag: string): void {
    // A fast player can trip the ambush while its squad is still queued.
    for (const a of this.arrivals) if (a.tag === tag) a.orders = 'hunt';
    const squads = this.held.get(tag);
    if (!squads) return;
    for (const squad of squads) squad.stopLying();
    this.held.delete(tag);
  }

  sweep(tag?: string, unseen = false): void {
    for (const t of tag !== undefined ? [tag] : new Set(this.arrivals.map(a => a.tag))) this.callOff(t);
    if (unseen && tag !== undefined) {
      this.slipping.add(tag);
      return;
    }
    const { events } = this.ctx;
    const { manager } = this;
    for (const e of [...manager.alive]) {
      if (tag !== undefined && this.tagOf.get(e.uid) !== tag) continue;
      // A prisoner on the player's arm goes where the player goes.
      if ((e as Enemy).escorted) continue;
      events.emit('enemy:escaped', { enemy: e });
      manager.withdraw(e as Enemy);
    }
    if (tag === undefined) events.emit('campaign:sweep', {});
  }

  /** Men told to leave unseen go one at a time, each while nobody is looking his way. A player who watches one has to kill him. */
  private slipAway(dt: number): void {
    if (this.slipping.size === 0 || (this.slipClock -= dt) > 0) return;
    this.slipClock = SLIP_EVERY;
    const { alive } = this.manager;
    for (let looked = 0, n = alive.length; looked < SLIP_LOOKS && n > 0; n--) {
      const e = alive[this.slipNext++ % alive.length]!;
      if (!this.slipping.has(this.tagOf.get(e.uid) ?? '')) continue;
      looked++;
      if (watched(this.ctx, e.position, this.crowd?.())) continue;
      this.ctx.events.emit('enemy:escaped', { enemy: e });
      this.manager.withdraw(e as Enemy);
      return;
    }
  }

  /** Everyone still up under a tag, written into `out`. */
  bodies(tag: string, out: Enemy[]): Enemy[] {
    out.length = 0;
    for (const e of this.manager.alive) if (this.tagOf.get(e.uid) === tag) out.push(e as Enemy);
    return out;
  }

  /** Some of the men ordered under a tag have still to come on. */
  arriving(tag: string): boolean {
    return this.arrivals.some(a => a.tag === tag);
  }

  /** Men ordered under a tag who have not come on yet will not. */
  callOff(tag: string): void {
    for (let n = this.arrivals.length - 1; n >= 0; n--) {
      const a = this.arrivals[n]!;
      if (a.tag !== tag) continue;
      for (let i = a.seat; i < a.men.length; i++) this.runner.unitGone(a.tag, false, '');
      this.arrivals.splice(n, 1);
    }
  }

  drill(tag: string, drill: ActionId): boolean {
    const o = this.manager.outpost;
    if (!o) return false;
    this.release(tag);
    let obeyed = false;
    const asked = new Set<OutpostSquad>();
    for (const e of this.manager.alive) {
      if (this.tagOf.get(e.uid) !== tag) continue;
      const squad = o.soldierOf(e)?.squad;
      if (!squad || asked.has(squad)) continue;
      asked.add(squad);
      if (squad.obey(drill, DRILL_SECONDS)) obeyed = true;
    }
    return obeyed;
  }

  place(at: Mark): void {
    this.ctx.player.teleport(_v.set(...at.at), at.yaw);
  }

  private inSight(at: THREE.Vector3): boolean {
    const crowd = this.crowd?.();
    const { player, physics } = this.ctx;
    const from = (x: number, y: number, z: number): boolean => {
      if (Math.hypot(x - at.x, z - at.z) < SPAWN_CLEAR && Math.abs(y - at.y) < 4) return true;
      for (const up of [1.5, 0.5]) {
        _look.set(at.x - x, at.y + up - y, at.z - z);
        const far = _look.length();
        if (!physics.raycast(_eye.set(x, y, z), _look.divideScalar(far), far - 0.3, CG.World)) return true;
      }
      return false;
    };
    return crowd ? crowd.some(p => from(p.x, p.y + 1.6, p.z)) : from(player.eye.x, player.eye.y, player.eye.z);
  }

  /** The first of a squad's places nobody can see into. False if every one of them is watched. */
  private takeCover(a: Arrival): boolean {
    if (a.or.length === 0 || !this.inSight(a.at)) return true;
    for (const p of a.or) {
      if (this.inSight(_v.set(...p))) continue;
      a.at.copy(_v);
      return true;
    }
    return false;
  }

  private spawnNext(dt: number): void {
    const head = this.arrivals[0];
    if (!head) return;
    this.arrivalClock -= dt;
    if (this.arrivalClock > 0) return;
    const o = this.manager.outpost;
    const cap = this.runner?.mission.maxHostile ?? MAX_HOSTILE;
    if (head.seat === 0 && o) {
      // The same rule as the waves: the rest wait outside the wire until there is room in the fight.
      if (o.hostile + head.men.length > cap) return;
      // Every way in is watched: let the others by and look again, but not for ever.
      if (!this.takeCover(head) && head.waited < SIGHT_WAIT) {
        head.waited += SIGHT_LOOK;
        this.arrivalClock = SIGHT_LOOK / this.arrivals.length;
        this.arrivals.push(this.arrivals.shift()!);
        return;
      }
      o.formSquad(head.men.length, head.at, head.men);
      if (head.orders !== 'hunt') {
        const squad = o.squads[o.squads.length - 1]!;
        squad.lieStill(head.orders === 'ambush');
        const list = this.held.get(head.tag);
        if (list) list.push(squad);
        else this.held.set(head.tag, [squad]);
      }
    }
    const angle = head.seat * 2.4;
    const reach = head.seat === 0 ? 0 : SPREAD * Math.sqrt(head.seat);
    _v.set(head.at.x + Math.cos(angle) * reach, head.at.y, head.at.z + Math.sin(angle) * reach);
    const seat = head.seat === 0 && this.war.crewPost(head.tag);
    if (seat) _v.copy(seat);
    let aloft = false;
    if (!seat && !this.ctx.world.nav.nearest(_v, SPAWN_SEARCH, _v)) {
      // A perch: no floor at the mark, and one well below it. Each comes down off the mark itself (beside it may be a rail or nothing),
      // his head where his feet were due. Looked for from under the pipe, or the lookup starts inside it and finds that.
      _v.copy(head.at).y -= 2;
      const drop = _v.y - this.ctx.world.nav.groundHeight(_v.x, _v.y, _v.z);
      aloft = drop > 1 && drop < 20;
      if (!aloft) _v.copy(head.at);
    }
    if (head.orders === 'hunt') this.giveBerth(_v);
    this.tagging = head.tag;
    const body = this.ctx.enemies.spawn(head.men[head.seat]!, _v);
    this.tagging = null;
    if (aloft && body && (body as Enemy).def.id !== 'drone') {
      (body as Enemy).airborne = true;
      (body as Enemy).verticalSpeed = 0;
    }
    // A skipped Sump boss can never emit its completion signal. Retry the same seat after the pool drains.
    if (!body && (head.tag === 'lip_jugg_1' || head.men[head.seat] === 'misprint' || head.men[head.seat] === 'damaged_titan')) {
      this.arrivalClock = MAN_GAP;
      return;
    }
    // The pool is full. This man does not exist, and must not hold the mission open.
    if (!body) this.runner.unitGone(head.tag, false, '');
    else if (head.light) this.strip(body as Enemy);
    head.seat++;
    this.arrivalClock = this.runner.mission.id === 'foreclosure' ? 0.23 : head.tag.startsWith('in.') && this.runner.mission.id === 'outpost'
      ? 0.17 : head.men.length >= 10 ? 0.14 : MAN_GAP;
    if (head.seat >= head.men.length) this.arrivals.shift();
  }

  /** Moves the place a man is about to turn up at off the player, if somebody quick has got there first (`Mission.berth`). */
  private giveBerth(at: THREE.Vector3): void {
    const { berth } = this.runner.mission;
    if (berth === undefined) return;
    const { player: { position: feet }, world } = this.ctx;
    // Over or under them is another floor, or a perch he drops from.
    if (Math.abs(at.y - feet.y) > 3 || at.distanceTo(feet) > berth) return;
    let best = Infinity;
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 4, far = berth * (i < 8 ? 1.2 : 1.8);
      _spot.set(feet.x + Math.cos(angle) * far, feet.y, feet.z + Math.sin(angle) * far);
      if (!world.nav.nearest(_spot, 2, _spot) || Math.abs(_spot.y - feet.y) > 2.5) continue;
      if (_spot.distanceTo(feet) < berth) continue;
      const score = _spot.distanceTo(at) + (watched(this.ctx, _spot, this.crowd?.()) ? 100 : 0);
      // Not behind a wall or a shut door from the fight. The men's routes know the scripted doors; the crowd's floor does not.
      if (score >= best || this.walk(_spot) > far * 2.5) continue;
      best = score;
      _berth.copy(_spot);
    }
    if (best < Infinity) at.copy(_berth);
  }

  /** Metres on foot from `from` to the player, or Infinity. */
  private walk(from: THREE.Vector3): number {
    const { nav } = this.ctx.world, [routes] = floors(this.ctx);
    if (!routes) return nav.pathDistance(from);
    return nav.nearest(this.ctx.player.position, 1.5, _join) && routes.find(from, _join, _way) ? _way.length : Infinity;
  }

  /** The pool keeps a man's plates on his body, so they have to be hidden as well as taken off the books. */
  private strip(e: Enemy): void {
    for (const plate of e.plates) plate.mesh.visible = false;
    e.plates = [];
    e.armor = 0;
  }

  /** `VehicleSystem` provides this on every page with a mission. */
  vehicle(): void {}

  boss(tag: string, at: Mark): void {
    this.bossTag = tag;
    this.manager.outpost?.commander.person.stage(new THREE.Vector3(...at.at));
  }

  health(tag: string): number {
    for (const e of this.ctx.enemies.alive) if (this.tagOf.get(e.uid) === tag) return e.health / e.maxHealth;
    return 1;
  }

  arrived(tag: string): boolean {
    return !this.arrivals.some(a => a.tag === tag) || this.ctx.enemies.alive.some(e => this.tagOf.get(e.uid) === tag);
  }

  rounds(weapon: WeaponId): number {
    const { weapons } = this.ctx;
    if (!weapons.owned.has(weapon)) return Infinity;
    const { mag, reserve } = weapons.ammo(weapon);
    return mag + reserve;
  }

  give(weapon: WeaponId): void {
    this.ctx.weapons.give(weapon);
    this.ctx.weapons.switchTo(weapon);
  }

  grenades(count: number): void {
    this.ctx.weapons.addGrenades(count);
  }

  rack(weapon: WeaponId, at: Mark, took: () => void, mods?: readonly ModId[], label?: string, hidden?: boolean): void {
    // The gunship may already have brought down the cab before the case is issued.
    if (weapon === 'sabot' && this.runner.mission.id === 'foreclosure' && this.ctx.world.objects.destruction?.getCluster('gantryCrane')?.collapsed) {
      at = this.runner.mission.marks.craneSalvage!;
    }
    this.racks.add(weapon, at, took, mods, label, hidden);
  }

  drop(item: PickupKind, at: Mark): void {
    const { progression } = this.ctx;
    _v.set(...at.at);
    // Map pickups never expire. Repeated low-ammo reminders must not fill
    // the pool with stacks of boxes and starve the next resupply point.
    if (item === 'ammo' && this.runner.mission.id === 'outpost' &&
        progression.pickups.some(p => p.active && p.kind === item && p.position.distanceToSquared(_v) < 0.25)) return;
    if (item === 'weaponCache') progression.spawnPickup(item, _v);
    else progression.placePickup(item, _v);
  }

  /** `from`: seconds into it, for a co-op player who arrives while it runs. */
  cutscene(id: string, scene: Cutscene, done: (skipped: boolean) => void, from = 0): void {
    if (id === 'intercept' && this.ctx.player.parked && !this.film.playing) {
      // The last roof guard can die while the player is driving. Use the
      // vehicle's safe exit before giving the cockpit camera to the film.
      const seats = this.ctx.progression as { driveables?: { active?: { exit(quiet: boolean): void } }; leaveSeat?(): void };
      seats.driveables?.active?.exit(true);
      seats.leaveSeat?.();
    }
    this.film.play(scene, skipped => {
      this.cue('filmEnd', skipped);
      done(skipped);
    }, from);
  }

  /**
   * A route is flown as written, and calls its marks as `ride:<mark>`. `circle` circles over the fight first, until `comeAbout`. With no
   * route it is the ordinary call-in, circling for its time.
   */
  ride(seat: CallInId, route: readonly Mark[], done: () => void, circle = false): void {
    this.rideDone = done;
    this.launcher = null;
    this.riding = true;
    if (route.length < 2 || seat !== 'doorGunner') {
      this.ctx.progression.boardCallIn(seat);
      return;
    }
    const names = new Map(Object.entries(this.runner.mission.marks).map(([name, mark]) => [mark, name]));
    this.ctx.progression.boardFlight({
      marks: route.map(m => ({ x: m.at[0], y: m.at[1], z: m.at[2], hold: m.hold ?? 0, name: names.get(m) ?? '', hit: m.hit ?? false })),
      reached: name => this.runner.signal(`ride:${name}`),
      loiter: circle ? () => this.launcher : undefined,
    });
  }

  /** The gunship's circle is centred on the mark itself (`boardCallIn` with a point), not on wherever the crosshair falls from it. */
  sortie(over: Mark, done: () => void): void {
    this.place(over);
    this.rideDone = done;
    this.riding = true;
    this.ctx.progression.boardCallIn('ac130', _v.set(...over.at));
  }

  /** The Frame is stage 3's (src/frame), which provides this. Until it lands, a banner says what would happen and the beat goes on. */
  frame(act: FrameAct, at: Mark, done: () => void): void {
    if (act === 'eject') this.place(at);
    this.ctx.hud.banner('DISTRAINT FRAME', `Stand-in: ${act}`);
    this.cue('frame', act);
    done();
  }

  roster(men: readonly AllyType[], at: Mark | null): void {
    const allies = this.ctx.allies;
    if (!allies) return;
    while (this.squadMen.length > men.length) this.dismiss(this.squadMen.pop()!);
    const missing = men.slice(this.squadMen.length);
    if (missing.length === 0) return;
    const { player } = this.ctx;
    const center = at ? new THREE.Vector3(...at.at) : player.position.clone();
    // Fill vacancies from the previous line, out of the player's approach.
    if (this.insertion && at === this.runner.mission.marks.shanties) center.set(40, 0, 105);
    if (this.insertion && at === this.runner.mission.marks.gate) center.set(49, 0, 78);
    const reinforcements = allies.spawnSquad(missing.length, center, (at?.yaw ?? player.yaw) + Math.PI, 3, missing);
    if (this.runner.mission.id === 'foreclosure' && at === this.runner.mission.marks.lz) {
      if (!this.insertion) {
        this.insertion = new Incursion(this.ctx);
        this.battles.set('beachhead', this.insertion.stage(this.gun(4)));
      }
      this.insertion.jump(reinforcements);
    }
    for (const a of reinforcements) {
      allies.setOrder(a, 'follow');
      this.squadMen.push(a);
    }
  }

  callins(held: boolean): void {
    (this.ctx.progression as unknown as { holdCallIns(held: boolean): void }).holdCallIns(held);
  }

  /** The Bureau's side posted and detached from the player's orders, the militia's held on their ground by the war (war.ts). */
  battle(order: BattleOrder, at: Mark, from: Mark): void {
    const facing = Math.atan2(from.at[0] - at.at[0], from.at[2] - at.at[2]);
    const convoy = order.id === 'flats' ? this.insertion : null;
    const men = convoy ? [] : this.ctx.allies?.spawnSquad(order.bailiffs.length, new THREE.Vector3(...at.at), facing, 4, order.bailiffs) ?? [];
    convoy?.drive(order.bailiffs, men, new THREE.Vector3(...at.at));
    if (order.id === 'westWall' || order.id === 'eastStreet') this.insertion?.flank(men);
    this.battles.set(order.id, men);
    this.war.front(order.id, at, from, men);
    this.squad({ do: 'squad', tag: order.id, men: order.militia, at: order.from, orders: 'hold' }, from);
  }

  stop(battle: string): void {
    if (battle === 'flats') this.insertion?.stop();
    for (const a of this.battles.get(battle) ?? []) this.dismiss(a);
    this.battles.delete(battle);
    this.war.end(battle);
    this.sweep(battle);
  }

  private dismiss(a: Ally): void {
    this.ctx.allies?.dismiss(a);
  }

  /** A sniper's round into the player's man of this type (or the last man up), from over `from`: `wound` puts him down, `lose` kills him. */
  private snipe(type: string, from: string, kill: boolean): void {
    const allies = this.ctx.allies;
    const up = this.squadMen.filter(a => a.state === 'up');
    const a = up.find(m => m.type === type) ?? up[up.length - 1];
    const mark = this.runner.mission.marks[from];
    if (!allies || !a || !mark) return;
    const shooter = new THREE.Vector3(mark.at[0], mark.at[1] + SNIPED.height, mark.at[2]);
    const dir = a.body.center.clone().sub(shooter).normalize();
    this.ctx.fx.tracer(shooter, a.body.center, 'sabot');
    this.ctx.audio.play('sniper_fire', { position: shooter, volume: 1 });
    this.cue('sniped', shooter.toArray(), a.body.center.toArray());
    // Just enough to put him down, or plenty: the wound table decides how he falls, `takeHit` whether he gets up.
    const amount = kill ? a.maxHealth * SNIPED.kill : a.health * SNIPED.wound;
    allies.hurt(a, amount, a.body.center, dir, undefined, 'chest', 'bullet', 'sniper');
  }

  private gun(index: number): Emplacement | undefined {
    const p = this.ctx.progression as unknown as { callInsManager?: { emplacements?: { all: readonly Emplacement[] } } };
    return p.callInsManager?.emplacements?.all[index];
  }

  adapt(): void {
    this.manager.outpost?.commander.intermission(this.level, INTERMISSION, true);
  }

  field(answer: AdaptationId): void {
    this.manager.outpost?.commander.adopt(answer);
  }

  threat(level: number, grade?: Rank): void {
    this.level = level;
    this.manager.setWave(level);
    this.manager.outpost?.setGrade(grade ?? null);
  }

  music(state: MusicState): void {
    this.ctx.audio.music(state);
  }

  /** The few things a mission does that are nobody's system. Anyone else's goes through `provide`, which replaces this. */
  call(name: string, arg: string | undefined): void {
    const { ctx } = this;
    switch (name) {
      case 'lights':
        ctx.render.post.setGrade(arg === 'emergency' ? 'blackout' : 'default', arg === 'emergency' ? LIGHTS_OUT : LIGHTS_BACK);
        if (arg === 'emergency') ctx.audio.play('lights_out');
        return;
      case 'crash':
        this.ui.curtain(1);
        this.ui.lift(CRASH_SECONDS);
        ctx.camera.addTrauma(1);
        // Throw dust across the wake-up view, away from the rim the player needs to read.
        const wake = this.runner.mission.marks.lzWake;
        if (wake) {
          for (const side of [-1, 1]) {
            _v.set(wake.at[0] + 4 * side, wake.at[1] + 0.25, wake.at[2] - 2);
            ctx.fx.dust(_v, CRASH_UP, 2);
            ctx.fx.smoke(_v, 0x65574c, 2.4, 3.2);
            ctx.fx.embers(_v, 12, 2.2);
          }
        }
        ctx.audio.play('wreck_land', { unaffectedByTime: true });
        ctx.audio.play('ear_ring', { volume: 0.5, duration: CRASH_SECONDS * 2, unaffectedByTime: true });
        return;
      case 'shatter': {
        const { at, width, height, yaw } = this.runner.mission.doors[arg!]!;
        // One bounded sheet of shards. The pane is gone, so skip impact decals and debris queries.
        _v.set(at[0], at[1] + height / 2, at[2]);
        ctx.fx.glassBreak?.(_v, _paneRotation.setFromAxisAngle(CRASH_UP, yaw), _paneHalf.set(width / 2, height / 2, 0.012));
        ctx.audio.play('glass_break', { position: _v });
        return;
      }
      // A circling ride heads for its route, with the missile to come from the `arg` mark.
      case 'comeAbout':
        if (arg) this.launcher = new THREE.Vector3(...this.runner.mission.marks[arg]!.at);
        return;
      case 'mark':
        if (arg) this.manager.vehicles?.target(arg);
        return;
      case 'quiet':
        ctx.events.emit('commander:quiet', {});
        return;
      case 'commanderToRoof':
        if (arg) this.manager.outpost?.commander.person.fallBack(new THREE.Vector3(...this.runner.mission.marks[arg]!.at));
        return;
      // Foreclosure's war (war.ts, courier.ts). `crew` is `tag:gun`, a tag's man on the map's mounted gun of that index.
      case 'crew': {
        const [tag, index] = (arg ?? '').split(':');
        const gun = this.gun(Number(index));
        if (tag && gun) this.war.crew(gun, tag);
        return;
      }
      case 'charge':
        if (arg) this.war.breach(this.runner.mission.marks[arg]!);
        return;
      case 'watch':
        if (arg) this.war.watch(this.runner.zone(arg));
        return;
      // `type@mark`: one of the player's own is shot from over the mark.
      case 'wound':
      case 'lose': {
        const [type, from] = (arg ?? '').split('@');
        this.snipe(type ?? '', from ?? '', name === 'lose');
        return;
      }
      // The mission's `courier` route, shot at from its `flak` route, down onto the `arg` mark.
      case 'courier': {
        const { marks, routes } = this.runner.mission;
        this.courier.fly(routes.courier!.map(m => marks[m]!), (routes.flak ?? []).map(m => marks[m]!), marks[arg!]!);
        return;
      }
      case 'wreck':
        if (arg) this.courier.burn(this.runner.mission.marks[arg]!);
        return;
      // A brain chip fitted for the mission (contracts/chips.ts): `{ do: 'call', name: 'chip', arg: 'thermal' }`.
      case 'chip': {
        const chips = (ctx.contracts as unknown as { chips?: { rack: ChipRack; select?(id: string): boolean } }).chips;
        const id = arg ? migrateChipId(arg) : null;
        if (id && chips) {
          chips.rack.fit(id, true);
          chips.select?.(id);
        }
        return;
      }
      case 'fc.flakSalvo':
      case 'fc.slipWreck':
      case 'fc.slipBoot':
      case 'fc.slipBootOff':
      case 'fc.sappers':
      case 'fc.flakStart':
      case 'fc.motherReveal':
      case 'fc.motherFight':
      case 'fc.motherDeck':
      case 'fc.surrender':
      case 'fc.hideBoss':
        this.foreclosureCall?.(name, arg);
        return;
      case 'dp.skyline':
      case 'dp.chopperWatch':
      case 'dp.glassRun':
      case 'dp.office':
      case 'dp.elevatorHold':
      case 'dp.elevatorRide':
      case 'dp.datacenter':
      case 'dp.breakout':
      case 'dp.orionStage1':
      case 'dp.orionStage2':
      case 'dp.orionStage3':
      case 'dp.hideBoss':
        this.deprecationCall?.(name, arg);
        return;
      case 'op.stageCommander':
      case 'op.commanderIntro':
      case 'op.rooftop':
      case 'op.hideBoss':
        this.outpostCall?.(name, arg);
        return;
      default:
        if (name.startsWith('op.')) {
          this.outpostCall?.(name, arg);
          return;
        }
        if (name.startsWith('fc.')) {
          this.foreclosureCall?.(name, arg);
          return;
        }
        if (name.startsWith('qt.')) {
          this.chanceryCall?.(name, arg);
          return;
        }
        if (name.startsWith('bk.')) {
          this.bankRunCall?.(name, arg);
          return;
        }
        if (name.startsWith('dr.')) {
          this.desertRaidCall?.(name, arg);
          return;
        }
        if (name.startsWith('cf.')) {
          this.crossfireCall?.(name, arg);
          return;
        }
        if (name.startsWith('dp.')) {
          this.deprecationCall?.(name, arg);
          return;
        }
        if (name.startsWith('sump.')) {
          this.sumpCall?.(name, arg);
          return;
        }
        console.warn(`[campaign] nothing provides the call "${name}"`);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Co-op (campaign/coop.ts has the table; net/mission.ts does the carrying)
  // ---------------------------------------------------------------------------------------------

  /** The Outpost's Commander boss & War Room set-piece runtime handler (campaign/outpost/director.ts). */
  outpostCall?: (name: string, arg: string | undefined) => void;
  /** Foreclosure's set-piece call handler (campaign/foreclosure.ts), wired by Campaign when running Foreclosure. */
  foreclosureCall?: (name: string, arg: string | undefined) => void;
  /** Quiet Title's Chancery Estate runtime handler (campaign/chancery.ts), wired by Campaign when running Quiet Title. */
  chanceryCall?: (name: string, arg: string | undefined) => void;
  /** Bank Run's heist & highway chase runtime handler (campaign/bankRun.ts), wired by Campaign when running Bank Run. */
  bankRunCall?: (name: string, arg: string | undefined) => void;
  /** Desert Raid's Surplus convoy, warren & Quist runtime handler (campaign/desertRaid.ts). */
  desertRaidCall?: (name: string, arg: string | undefined) => void;
  /** Crossfire's 4-part multi-map runtime handler (campaign/crossfire/director.ts). */
  crossfireCall?: (name: string, arg: string | undefined) => void;
  /** Deprecation's OpenMind HQ & ORION-0 runtime handler (campaign/deprecation/director.ts). */
  deprecationCall?: (name: string, arg: string | undefined) => void;
  /** The Sump's 4-map multi-part runtime handler (campaign/sump/director.ts). */
  sumpCall?: (name: string, arg: string | undefined) => void;

  /** Co-op: every living player's feet (types.ts). net/mission.ts provides it; alone it is unset. */
  crowd?: () => readonly { x: number; y: number; z: number }[];

  /**
   * A set piece's look, for the other screens (coop.ts, CUES). Alone, and on the host itself, this does nothing: the host has
   * already drawn its own. In co-op net/mission.ts replaces it on the host with one that sends the cue, and a guest plays it (`show`).
   */
  cue(_name: string, ..._args: unknown[]): void {}

  /** Co-op, on a guest: plays a cue the host sent. What arrives came from another browser, so every field is checked. */
  show(name: string, args: readonly unknown[]): void {
    const { ctx } = this;
    const vec = (v: unknown): THREE.Vector3 | null =>
      Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n)) ? new THREE.Vector3(v[0], v[1], v[2]) : null;
    switch (name) {
      // The host's ride is over. A seat that is still flying its own copy lets go; nothing else is touched.
      case 'alight':
        if (this.riding) (ctx.progression as unknown as { leaveSeat?(): void }).leaveSeat?.();
        this.riding = false;
        return;
      case 'filmEnd':
        this.film.end(args[0] === true);
        return;
      case 'votes':
        this.ui.votes(typeof args[0] === 'string' ? args[0].slice(0, 12) : '');
        return;
      case 'callout': {
        const at = vec(args[3]);
        if (at) this.war.heard(String(args[0] ?? '').slice(0, 160), args[1] === null ? null : String(args[1] ?? '').slice(0, 60), String(args[2] ?? '').slice(0, 40), at, args[4] === true);
        return;
      }
      case 'charge': {
        const at = vec(args[0]);
        if (at) this.war.showCharge(at, typeof args[1] === 'number' ? args[1] : -1);
        return;
      }
      case 'sniped': {
        const from = vec(args[0]);
        const to = vec(args[1]);
        if (!from || !to) return;
        ctx.fx.tracer(from, to, 'sabot');
        ctx.audio.play('sniper_fire', { position: from, volume: 1 });
        return;
      }
      case 'frame':
        ctx.hud.banner('DISTRAINT FRAME', `Stand-in: ${String(args[0] ?? '').slice(0, 12)}`);
        return;
      default:
        console.warn(`[campaign] no cue "${name}"`);
    }
  }

  /** Co-op: true from a mirrored ride or sortie until the host says it is over. */
  riding = false;

  /**
   * Co-op: a teammate took the gun off a rack, for the team. This player's copy of the rack goes and the gun is issued, in the hand
   * they already hold: only the one who walked over it draws it.
   */
  issue(weapon: WeaponId, by: string): void {
    this.racks.pull(weapon);
    if (this.ctx.weapons.owned.has(weapon)) return;
    this.ctx.weapons.give(weapon);
    this.ctx.hud.feed(`${by} took the ${WEAPONS[weapon].name}: one issued to you`, MARKER_COLOR);
  }

  /** Co-op, on the host: a guest walked over their copy of this rack. True when it was still there to take. */
  taken(weapon: WeaponId): boolean {
    const took = this.racks.pull(weapon);
    if (!took) return false;
    this.ctx.weapons.give(weapon);
    took();
    return true;
  }

  deploy(at: Mark | null, loadout: Loadout): void {
    const { player, weapons } = this.ctx;
    if (at) {
      // An execution under way (it always parks the player) ends first, its kill counted (enemies/outpost/executions).
      if (player.parked) this.ctx.events.emit('execution:abort', { reason: 'deploy' });
      player.teleport(_v.set(...at.at), at.yaw);
      // Back at a checkpoint with the guns already on it: the first second is the player's, so a death cannot start another.
      player.park(_v);
      player.unpark(DEPLOY_GRACE);
    }
    if (loadout.mods !== undefined || loadout.exclusiveMods) {
      weapons.setLoadout(loadout.weapons, loadout.grenades, { mods: loadout.mods, exclusiveMods: loadout.exclusiveMods });
    } else {
      weapons.setLoadout(loadout.weapons, loadout.grenades);
    }
    // A mission hands out the Gaff to climb with: it starts on the hook (hold R for the spear).
    if (loadout.weapons.includes('gaff')) weapons.setGaffHook?.(true);
    if (loadout.chip) this.call('chip', loadout.chip);
  }

  saved(_beat?: Beat): void {
    this.ui.saved();
  }

  /** Set by a mission of several maps: true when this one ended by handing over to the next. */
  carriesOn: (() => boolean) | null = null;

  finished(): void {
    // A way down is not a win: no complete screen, no win on record. Co-op's board still needs the end of the match.
    if (this.carriesOn?.() && !this.ctx.coop?.world) return;
    this.ctx.events.emit('campaign:complete', {});
  }

  /** What the next run opens with, once the Council has taken its cut. */
  bank(): { score: number; kills: number; headshots: number } {
    const { progression: p } = this.ctx;
    return { score: Math.round(p.score * (1 - REDEPLOY_FEE)), kills: p.kills, headshots: p.headshots };
  }

  update(dt: number): void {
    this.spawnNext(dt);
    if (this.runner.mission.id === 'outpost' || this.runner.mission.id === 'foreclosure') {
      if (this.markers.size) this.updateMarkers();
      this.checkDefenders();
      this.markStragglers();
    }
    this.doors.update(dt);
    this.keepUp.update(dt);
    this.slipAway(dt);
    this.racks.update(dt);
    this.film.update(this.ctx.time.realDt);
    this.insertion?.update(dt);
    this.war.update(dt);
    this.courier.update(dt);
    if (this.rideDone && !this.ctx.player.parked) {
      const done = this.rideDone;
      this.rideDone = null;
      this.riding = false;
      this.cue('alight');
      done();
    }
  }

  /** A new run has emptied the map, so nothing that was tracking it can be right any more. */
  clear(): void {
    this.clearStragglers();
    this.insertion?.clear();
    this.insertion = null;
    this.tagOf.clear();
    this.outsideSince.clear();
    this.arrivals.length = 0;
    this.held.clear();
    this.slipping.clear();
    this.tagging = null;
    this.bossTag = null;
    this.rideDone = null;
    this.launcher = null;
    this.riding = false;
    this.squadMen.length = 0;
    this.battles.clear();
    this.arrivalClock = 0;
    this.level = 1;
    for (const marker of this.markers.values()) marker.off();
    this.markers.clear();
    this.racks.reset();
    this.film.reset();
    this.war.clear();
    this.courier.clear();
  }
}
