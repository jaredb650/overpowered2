/**
 * Host: who each enemy is after. Every player is a target: the host's own player, and each guest through a stand-in that reads
 * their body's pose and turns damage into a `hurt` event for them. Also the path a chaser takes to a remote player.
 * Guest: takes the `hurt` the host sends.
 */
import { isLow } from '../pose';
import * as THREE from 'three';
import type { PlayerDamage, PlayerSystem } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import type { PlayerSense } from '../../enemies/aiWorld';
import type { Foe } from '../../enemies/outpost/soldier';
import { soldierOf } from '../../enemies/outpost/soldier';
import { Route, RouteFinder, type NavGrid } from '../../enemies/outpost/routes';
import { MOVE } from '../../player/tuning';
import { WEAPONS } from '../../weapons/data';
import type { TeamLife } from '../team';
import type { WorldContext, WorldModule } from './context';
import { validVec, type Vec } from './wire';

export type HurtEvent =
  /** Host to one guest: an enemy hurt you. `life` is the life it was meant for (team.ts); damage for an earlier one is dropped. */
  | { t: 'hurt'; amount: number; from: Vec; type: string; source: string; life: number }
  /** Host to one guest: an enemy threw you (a slam, a ram, a shield bash). `push` adds to your speed; without it, it is a launch. */
  | { t: 'shove'; v: Vec; push?: 1; life: number }
  /** Guest to host: my Ghost power-up went on or off. */
  | { t: 'ghost'; on: boolean };

/** A guest's latest pose spares them a melee hit when it is this fresh (ms) and this far (m) outside the swing's reach. */
export const DODGE_FRESH_MS = 150;
export const DODGE_MARGIN = 0.5;
/** Speed of a soldier's round at a friend (m/s): between the rifle's 88 and the pistol's 70. */
const FOE_ROUND_SPEED = 85;
/** No shove is harder than this (m/s): the hardest in the game is a ram, far under it. */
const MAX_SHOVE = 60;
/** Poses in which a friend's feet are off the ground: a ground slam passes under them. */
const OFF_GROUND: ReadonlySet<string> = new Set(['airborne', 'jet', 'wallrun', 'wallrunR', 'mantle', 'hang', 'peek', 'pipe']);

export interface PlayerTarget { id: string; player: PlayerSystem; life: TeamLife; foe: Foe }

/** How long a list of players built outside a ticking world is good for, ms. */
const LIST_MS = 100;

/** The distance as `selectTarget` works it out, to the last bit, so the two never part on a tie. */
const apart = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The player an enemy at `from` goes for: the nearest one alive, and the one it already had unless another is closer than
 * four fifths of the way (authority.ts `selectTarget`, which this must agree with). Run per enemy per frame on the host,
 * so it makes nothing: no arrays, no copies of positions.
 */
export function pickTarget<T extends { id: string; player: { alive: boolean; position: THREE.Vector3 } }>(from: THREE.Vector3, players: readonly T[], previous?: string): T | undefined {
  let best: T | undefined;
  let range = Infinity;
  if (previous !== undefined) for (let i = 0; i < players.length; i++) {
    const candidate = players[i]!;
    if (candidate.id !== previous || !candidate.player.alive) continue;
    best = candidate;
    range = apart(from, candidate.player.position) * 0.8;
    break;
  }
  for (let i = 0; i < players.length; i++) {
    const candidate = players[i]!;
    if (!candidate.player.alive) continue;
    const next = apart(from, candidate.player.position);
    if (next < range) { best = candidate; range = next; }
  }
  return best;
}

export class Targeting implements WorldModule {
  /** Host: the player the enemy being updated is after (EnemyManager reads and clears it). */
  targetPlayer: PlayerSystem | null = null;
  /** Guest: true while the host's `hurt` is being applied, so the player takes it (`allowsLocalDamage`). */
  receivingDamage = false;
  private readonly selections = new Map<number, string>();
  private readonly sight = new Map<number, { target: string; at: number; visible: boolean }>();
  private readonly adapters = new Map<string, PlayerTarget>();
  private readonly finder = new RouteFinder();
  private readonly routes = new Map<number, { route: Route; at: number; target: THREE.Vector3 }>();
  private searchFrame = -1;
  /** Host: guests with the Ghost power-up on (lobby ids). */
  private readonly ghosts = new Set<string>();
  /** Guest: the Ghost state last told to the host. */
  private ghostSent = false;
  /** Every player in the world, built once a frame and handed to every caller (`players`). */
  private readonly list: PlayerTarget[] = [];
  /** The body each entry of `list` was read from (undefined for the local player). */
  private readonly listFrom: (import('../remote').RemotePlayer | undefined)[] = [];
  private listStale = true;
  private listAt = -Infinity;
  /** Host: every player as the game's player type, rebuilt once a frame (`hostPlayers`). */
  private readonly everyone: PlayerSystem[] = [];
  private everyoneStale = true;
  /** Host: melee hits a guest was spared because their own screen had them clear (`dodged`). */
  dodges = 0;

  constructor(private readonly w: WorldContext) {
    w.router.guest('hurt', value => this.hurtIn(value));
    w.router.guest('shove', value => this.shoveIn(value));
    w.router.host('ghost', (value, from) => {
      if (value.on === true) this.ghosts.add(from);
      else this.ghosts.delete(from);
    });
    w.snapshotSent.push(alive => {
      for (const uid of this.selections.keys()) if (!alive.has(uid)) { this.selections.delete(uid); this.sight.delete(uid); this.routes.delete(uid); }
    });
  }

  /** Host: the lobby id of the player this enemy is after, once it has picked one. */
  targetOf(uid: number): string | undefined { return this.selections.get(uid); }

  /**
   * Every player whose body is in the world, the local one included. The list is worked out once a frame, with each
   * friend's pose read once, and shared by every caller (an enemy's target pick asks for it per enemy): read it, never
   * keep or change it. A world that is not being ticked rebuilds it after `LIST_MS`.
   */
  players(): readonly PlayerTarget[] {
    const now = performance.now();
    const { ctx, session } = this.w;
    if (!this.listStale && now - this.listAt < LIST_MS) {
      // A friend's body replaced since (a new name, a new page) is a new list at once: its place is read from that body.
      let same = true;
      for (let i = 0; i < this.list.length && same; i++) same = session.remotes.get(this.list[i]!.id) === this.listFrom[i];
      if (same) return this.list;
    }
    this.listStale = false;
    this.listAt = now;
    const localId = session.lobby.you;
    const result = this.list;
    result.length = this.listFrom.length = 0;
    for (const roster of session.lobby.players) {
      const remote = session.remotes.get(roster.id);
      const pose = remote ? remote.buffer.sample(now) : null;
      if (roster.id !== localId && !pose) continue;
      let adapter = this.adapters.get(roster.id);
      if (!adapter) {
        const position = new THREE.Vector3(), eye = new THREE.Vector3(), velocity = new THREE.Vector3(), forward = new THREE.Vector3();
        const life = this.w.life(roster.id);
        const player = roster.id === localId ? ctx.player : new Proxy(ctx.player, {
          get: (target, key) => {
            switch (key) {
              case 'position': return position;
              case 'eye': return eye;
              case 'velocity': return velocity;
              case 'forward': return forward;
              case 'alive': return !life.down;
              // A friend in the air is in the air here too: a ground slam can be jumped by anyone.
              case 'grounded': return !OFF_GROUND.has(session.remotes.get(roster.id)?.buffer.latest?.()?.pose.move ?? 'walk');
              case 'takeDamage': return (damage: PlayerDamage) => this.hurt(roster.id, damage);
              case 'launch': return (velocity: THREE.Vector3) => this.shove(roster.id, velocity, false);
              case 'push': return (velocity: THREE.Vector3) => this.shove(roster.id, velocity, true);
              // Reflect the friend's own movement state from their pose rather than always false.
              case 'parked': case 'dashing': return false;
              case 'sliding': return session.remotes.get(roster.id)?.buffer.latest?.()?.pose.move === 'slide';
              case 'wallRunning': {
                const move = session.remotes.get(roster.id)?.buffer.latest?.()?.pose.move;
                return move === 'wallrun' || move === 'wallrunR';
              }
              case 'speed': return Math.hypot(velocity.x, velocity.z);
              default: return Reflect.get(target, key);
            }
          },
        });
        const foe: Foe = {
          get alive() { return player.alive; }, get center() { return eye; },
          // A round at a friend is the slow round the host's own player gets, half led, so it can be seen coming and dodged
          // the same way (it used to be an instant ray, as a round at an allied soldier is).
          shotAt: (from, damage, miss, source) => {
            const flight = from.distanceTo(eye) / FOE_ROUND_SPEED;
            const end = position.clone().addScaledVector(velocity, flight * 0.5)
              .add(new THREE.Vector3((Math.random() - 0.5) * miss, 1 + (Math.random() - 0.5) * miss, (Math.random() - 0.5) * miss));
            ctx.combat.spawnProjectile({ origin: from, velocity: end.sub(from).normalize().multiplyScalar(FOE_ROUND_SPEED), kind: 'bullet', team: 'enemy',
              damage, source, tracer: 'enemy', lifetime: 1.6 });
          },
          // The real rocket's own blast reaches every player (booms.ts); a second one here would hit a friend twice.
          blast: () => {},
        };
        adapter = { id: roster.id, player, life, foe };
        this.adapters.set(roster.id, adapter);
      }
      if (remote && pose) {
        adapter.player.position.copy(remote.char.root.position);
        const eyeH = adapter.life.down || pose.move === 'downed' ? 0.4 : pose.move === 'slide' ? MOVE.eyeSlide : isLow(pose.move) ? MOVE.eyeCrouch : MOVE.eyeStand;
        adapter.player.eye.copy(remote.char.root.position).y += eyeH;
        adapter.player.velocity.fromArray(pose.velocity);
        adapter.player.forward.set(-Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
      }
      result.push(adapter);
      this.listFrom.push(remote);
    }
    return result;
  }

  /** Host: picks this enemy's target and fills in what it senses of them. */
  select(enemy: Enemy, sense: PlayerSense): void {
    const { ctx, session } = this.w;
    const target = pickTarget(enemy.position, this.players(), this.selections.get(enemy.uid));
    this.targetPlayer = target?.player ?? ctx.player;
    const player = this.targetPlayer;
    if (target) this.selections.set(enemy.uid, target.id);
    sense.position.copy(player.position); sense.eye.copy(player.eye); sense.chest.copy(player.position).y += 1;
    sense.velocity.copy(player.velocity); sense.forward.copy(player.forward); sense.speed = player.velocity.length();
    sense.alive = !!target && player.alive; sense.grounded = player.grounded;
    // The Ghost power-up hides whoever holds it: the host's own from its perks, a guest's from their word.
    sense.ghost = !target ? false : target.id === session.lobby.you ? ctx.progression.isActive?.('ghost') ?? false : this.ghosts.has(target.id);
    sense.evasion = Math.max(0, Math.min(1, (sense.speed - 2) / 9.5));
    if (target) {
      let sight = this.sight.get(enemy.uid);
      if (!sight || sight.target !== target.id || performance.now() >= sight.at) {
        sight = { target: target.id, at: performance.now() + 200, visible: this.w.visible(enemy.center.toArray() as Vec, player.eye.toArray() as Vec) };
        this.sight.set(enemy.uid, sight);
      }
      enemy.hasLos = sight.visible;
    } else enemy.hasLos = false;
    const soldier = soldierOf(enemy);
    // A guest proxy can be selected behind a wall. Only direct observation lets it act as a visible ally target.
    if (soldier) soldier.foe = target && target.id !== session.lobby.you && soldier.sees && enemy.hasLos ? target.foe : null;
  }

  /** Every live player's eyes, for the host's fleeing men to run from (outpost/flight.ts). */
  playerEyes(): THREE.Vector3[] { return this.players().filter(target => target.player.alive).map(target => target.player.eye); }

  /**
   * Host: every player in the world as the game's own player type, the host's first: what an enemy's flame, slam, ram or
   * fire must test. A guest's takes damage as `hurt` and a throw as `shove`. Null on a guest. Built once a frame.
   */
  hostPlayers(): readonly PlayerSystem[] | null {
    if (!this.w.hosting) return null;
    if (this.everyoneStale) {
      this.everyoneStale = false;
      this.everyone.length = 0;
      for (const target of this.players()) this.everyone.push(target.player);
    }
    return this.everyone;
  }

  /** Host: is this player (as `hostPlayers` hands them out) hidden by the Ghost power-up? A guest's is their own word. */
  ghosted(player: PlayerSystem): boolean {
    if (player === this.w.ctx.player) return this.w.ctx.progression.isActive?.('ghost') ?? false;
    for (const [id, adapter] of this.adapters) if (adapter.player === player) return this.ghosts.has(id);
    return false;
  }

  /** Host: the slot of the player this enemy is after (the host's own if it has picked none). */
  slotFor(uid: number): number {
    const { lobby } = this.w.session;
    const id = this.selections.get(uid);
    return (id ? lobby.players.find(player => player.id === id)?.slot : undefined) ?? lobby.me?.slot ?? 0;
  }

  /**
   * Host: a melee swing from `from` with this `reach` is about to land on `player`. True if that player is a guest whose
   * newest pose, no older than DODGE_FRESH_MS, puts them more than DODGE_MARGIN outside it: on their screen they got clear,
   * and the host's copy of them is a little behind. The swing then misses them.
   */
  dodged(player: PlayerSystem, from: THREE.Vector3, reach: number): boolean {
    if (!this.w.hosting || player === this.w.ctx.player) return false;
    for (const [id, adapter] of this.adapters) {
      if (adapter.player !== player) continue;
      const newest = this.w.session.remotes.get(id)?.buffer.latest?.();
      if (!newest || performance.now() - newest.at > DODGE_FRESH_MS) return false;
      const clear = Math.hypot(newest.pose.position[0] - from.x, newest.pose.position[2] - from.z) > reach + DODGE_MARGIN;
      if (clear) this.dodges++;
      return clear;
    }
    return false;
  }
  isRemoteTarget(): boolean { return !!this.targetPlayer && this.targetPlayer !== this.w.ctx.player; }

  /** Guest: may this damage reach the local player? Only the host's word, a hazard, or their own gun or grenade. */
  allowsLocalDamage(damage: PlayerDamage): boolean {
    return this.receivingDamage || damage.type === 'hazard' || Object.hasOwn(WEAPONS, damage.source) || damage.source === 'grenade';
  }

  /** Host: the way a chaser runs at a remote target. False leaves the enemy's own movement in charge. */
  steer(enemy: Enemy, direction: THREE.Vector3): boolean {
    const { ctx } = this.w;
    // A hologram in reach is who it runs at (EnemyManager.updateEnemyAs picks the same one); with no line to it, over the nav to it.
    const decoy = ctx.decoys?.count && !enemy.scriptedNpc ? ctx.decoys.pickTarget(enemy.position) : null;
    if (!decoy && !this.isRemoteTarget()) return false;
    const target = decoy ? decoy.position : this.targetPlayer!.position;
    if (enemy.hasLos) { direction.subVectors(target, enemy.position).setY(0).normalize(); return true; }
    const grid = ctx.world.nav as unknown as NavGrid;
    if (!grid.nodeCount) return false;
    if (!this.finder.ready) this.finder.build(grid);
    let cached = this.routes.get(enemy.uid);
    const now = performance.now();
    if ((!cached || now >= cached.at || cached.target.distanceToSquared(target) > 16) && this.searchFrame !== ctx.time.frame) {
      this.searchFrame = ctx.time.frame;
      if (!cached) { cached = { route: new Route(), at: 0, target: new THREE.Vector3() }; this.routes.set(enemy.uid, cached); }
      cached.at = now + 1200; cached.target.copy(target);
      this.finder.find(enemy.position, target, cached.route, null, 2000);
    }
    if (!cached || cached.route.done) return false;
    const route = cached.route;
    while (!route.done) {
      direction.set(route.x[route.next]!, route.y[route.next]!, route.z[route.next]!).sub(enemy.position);
      if (direction.lengthSq() > 0.75 * 0.75) break;
      route.next++;
    }
    if (route.done) { cached.at = 0; return false; }
    direction.setY(0).normalize();
    return true;
  }

  /** Host: an enemy's damage on a remote player goes to them as `hurt`; their own browser takes it. */
  hurt(id: string, damage: PlayerDamage): void {
    const life = this.w.life(id);
    if (life.down || damage.amount <= 0) return;
    // What the enemy side notes of it (world/crowd.ts): whom it caught, and with what.
    this.w.ctx.events.emit('coop:hurt', { id, amount: damage.amount, source: damage.source });
    this.w.send({ t: 'hurt', amount: damage.amount, from: (damage.from ?? this.w.ctx.player.position).toArray() as Vec,
      type: damage.type, source: damage.source, life: life.life }, id);
  }

  /** Host: an enemy threw a remote player; their own browser moves them. */
  private shove(id: string, velocity: THREE.Vector3, push: boolean): void {
    const life = this.w.life(id);
    if (life.down) return;
    this.w.send({ t: 'shove', v: [Math.round(velocity.x * 100) / 100, Math.round(velocity.y * 100) / 100, Math.round(velocity.z * 100) / 100],
      ...(push ? { push: 1 as const } : {}), life: life.life }, id);
  }

  private shoveIn(value: Extract<HurtEvent, { t: 'shove' }>): void {
    const { ctx, session } = this.w;
    if (!this.w.life(session.lobby.you).accepts(value.life) || !validVec(value.v) || !ctx.player.alive) return;
    const velocity = new THREE.Vector3(...value.v);
    if (velocity.length() > MAX_SHOVE) velocity.setLength(MAX_SHOVE);
    if (value.push) ctx.player.push(velocity);
    else ctx.player.launch(velocity);
  }

  private hurtIn(value: Extract<HurtEvent, { t: 'hurt' }>): void {
    const { ctx, session } = this.w;
    if (this.w.life(session.lobby.you).accepts(value.life) && Number.isFinite(value.amount) && value.amount > 0 && value.amount < 10000 && validVec(value.from)) {
      const from = new THREE.Vector3(...value.from);
      // A round the host says hit me is still mine to block or send back with the sword, as it is in single player.
      if (value.type === 'bullet') {
        const combat = ctx.combat as unknown as {
          guard?(incoming: THREE.Vector3): string;
          deflected?(point: THREE.Vector3, incoming: THREE.Vector3, damage: number, guard: string, shooter?: null, fromOrigin?: THREE.Vector3): void;
        };
        const incoming = ctx.player.eye.clone().sub(from).normalize();
        const guard = combat.guard?.(incoming) ?? 'none';
        if (guard !== 'none' && combat.deflected) { combat.deflected(ctx.player.eye.clone().addScaledVector(incoming, -0.6), incoming, value.amount, guard, null, from); return; }
      }
      this.receivingDamage = true;
      try { ctx.player.takeDamage({ amount: value.amount, from, type: value.type as PlayerDamage['type'], source: value.source }); }
      finally { this.receivingDamage = false; }
      this.afterHurt?.(value.source, from);
    }
  }

  /** Guest: told of each hurt after the player has taken it (a swordsman's blow is answered: duelists.ts). */
  afterHurt: ((source: string, from: THREE.Vector3) => void) | null = null;

  /** Host: whose stand-in this is, or null for the player at this machine. */
  peerOf(player: PlayerSystem): string | null {
    for (const [id, adapter] of this.adapters) if (adapter.player === player) return player === this.w.ctx.player ? null : id;
    return null;
  }

  /** Host: this guest as the game's player type, if they have ever stood in the world (kept while their connection is down). */
  standIn(id: string): PlayerSystem | null { return this.adapters.get(id)?.player ?? null; }

  /** Host: a lost player's Ghost is over. Their own page says so again when it is back, if it still runs. */
  lostSeat(id: string): void { this.ghosts.delete(id); }

  forgetPeer(id: string): void {
    this.adapters.delete(id); this.ghosts.delete(id); this.w.validator.forget(id);
  }

  /** Guest: my Ghost as it stands now, whatever the host last heard (it forgets it when my connection drops). */
  resay(): void {
    if (this.w.hosting) return;
    this.ghostSent = this.w.ctx.progression.isActive?.('ghost') ?? false;
    this.w.send({ t: 'ghost', on: this.ghostSent });
  }

  /** A player who left takes their stand-in and their claim history with them. */
  update(): void {
    this.everyoneStale = true;
    this.listStale = true;
    for (const id of this.adapters.keys()) if (!this.w.session.lobby.players.some(player => player.id === id)) {
      this.adapters.delete(id); this.ghosts.delete(id); this.w.validator.forget(id);
    }
    // Guest: the host hides me from its enemies while my Ghost power-up runs.
    if (!this.w.hosting) {
      const ghost = this.w.ctx.progression.isActive?.('ghost') ?? false;
      if (ghost !== this.ghostSent) { this.ghostSent = ghost; this.w.send({ t: 'ghost', on: ghost }); }
    }
  }
}

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const TARGETING_WIRE: import('../pressure').WireClasses<HurtEvent> = { hurt: 'fact', shove: 'fact', ghost: 'fact' };
