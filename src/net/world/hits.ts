/**
 * Damage to enemies, as every screen but the deciding one shows it. The host decides (its own hits, and a guest's claims:
 * claims.ts). Nothing of the gore crosses the wire: each screen runs the same damage model on its own copy of the body
 * (`DamageModel.predict` and `show`, src/enemies/damage.ts) from a small event, and makes its own wounds, blood, reactions,
 * limbs, ragdolls and corpses.
 *
 * - **A guest's own hit is drawn on the frame of the shot** (`predict`): the wound at its real size, blood, the flinch or
 *   fall, the hit marker and sounds, and a guess at the kill for the shooter's ears. It carries a number (`DamageInfo.claim`)
 *   through the claim; the host's answer (`ack`) carries it back with what the host found, and only what was guessed wrong is
 *   put right. The host never sends a shooter its own hit's picture.
 * - **Anyone else's hit** comes as `hitfx`: the round and the host's findings, and who fired, so that what gore sizes by range
 *   goes by the shooter's eye.
 * - **A limb** comes as `sever` and **a death** as `kill`, each through the damage model's one path, with what the host found
 *   that a screen cannot work out (the blast's roll, a frozen body, a bursting head).
 *
 * Whose kill it was is credit.ts's word (`by`), so each player's own browser pays and scores only their kills.
 */
import * as THREE from 'three';
import { isKillTrick, killTrick } from '../../progression/skillshots';
import type { DamageInfo } from '../../core/contracts';
import type { DamageResult, EnemyId, EnemyInstance, KillEvent } from '../../core/gameplay';
import type { GoreRegion } from '../../characters/rig';
import { floors, newFacts, type HitFacts, type KillFacts } from '../../enemies/damage';
import type { Enemy } from '../../enemies/Enemy';
import type { ReactionLevel } from '../../enemies/reactions';
import { killSounds } from '../../audio/reactions';
import { seizureVoice } from '../../enemies/hitVoice';
import { severSound } from '../../audio/severSound';
import { COOP_FEEL } from '../feel';
import type { Claims, NackEvent } from './claims';
import type { Credit } from './credit';
import type { WorldContext, WorldModule } from './context';
import { moveKitImpact, skinImpactWorld } from '../../gore/surface';
import { packKickWire, unpackKickWire, unpackSplatGore } from '../../weapons/melee/kickGore';
import { nuclearBand, packFacts, packHit, packKill, packNormal, packTransfer, sameSkinHit, unpackFacts, unpackHit, unpackKill, unpackNack, unpackNormal, unpackTransfer, type WireFacts, type WireHit } from './hitWire';
import type { Replicas } from './replicas';
import { ENEMY_IDS, REGIONS, validVec, type Vec } from './wire';

export type HitEvent =
  /**
   * Host to every guest but the shooter: enemy `u` was hit. `d` the round (hitWire.ts), `f` what the host found, `by` the
   * shooter's slot, `h` and `a` its health and armour after, in tenths.
   */
  | { t: 'hitfx'; p?: number; u: number; by: number; h: number; a: number; f: WireFacts; d: WireHit }
  /** Host to the shooter: the answer to its hit number `c`. `k`: it killed. */
  | { t: 'ack'; p?: number; c: number; u: number; h: number; a: number; f: WireFacts; k: number }
  /**
   * `by` is the killer's slot (-1 the world's own), `head` the host's headshot verdict: the killer's browser pays itself.
   * `k` is what the host found about the death (hitWire.ts `packKill`), `d` the killing round. `kg`: packed kick-kill gore
   * and/or wall-splat outcome (weapons/melee/kickGore.ts `packKickWire`), left out when none.
   * `p`: a plate the hit penetrated, also on hitfx/ack. `c`: its claim, to avoid wounding twice on the shooter's copy.
   */
  | { t: 'kill'; p?: number; c?: number; uid: number; id: EnemyId; at: Vec; yaw: number; gib: boolean; by?: number; head?: boolean; k?: number; kg?: number; nb?: DamageInfo['nukeBand']; ns?: number; stand?: boolean; cuts?: number; trick?: DamageInfo['trick']; d: WireHit }
  /** A cut made at `region`, by the player in slot `by`. */
  | { t: 'sever'; uid: number; region: GoreRegion; by?: number; d: WireHit }
  /**
   * The plates a katana kill's cut went through (`enemy:armourCut`), bit i for plate i: broken on every screen ahead of the
   * cut's `sever` and the `kill`, which come after it in the same order they were made.
   */
  | { t: 'plates'; uid: number; m: number; b: number[]; d: WireHit }
  /** A long bone stripped. The point and direction in the hit are in the struck bone's frame. */
  | { t: 'strip'; uid: number; d: WireHit }
  /** A living trunk opened. The round's two torso bits carry the decision. */
  | { t: 'torsoOpen'; u: number; d: WireHit }
  /**
   * Host to guests: a kick-killed corpse splatted on a wall (`enemies/kickKills.ts`). `at` is the wall contact point,
   * `n` the octahedral-packed wall normal, `v` the impact speed in tenths of m/s, and `kg` the packed splat outcome
   * (`packSplatGore`).
   */
  | { t: 'ksplat'; uid: number; at: Vec; n: number; v: number; kg: number }
  /** Host to guests: an enemy's riot shield shattered (shards, sparks, sound, arm drop; no arm sever). */
  | { t: 'shieldBreak'; uid: number; at: Vec; dir: Vec }
  /** Host to guests: a Gaff harpoon impaled and pinned an enemy's riot shield to his chest before death. */
  | { t: 'shieldPin'; uid: number; at: Vec; dir: Vec };

/** A guest's own hits still unanswered. A ring this long: an answer older than that many hits is not waited for. */
const PENDING = 1024;
/** An unanswered hit is forgotten after this long: the host dropped the claim. */
const PENDING_MS = 2500;
/** A death is only started ahead of the host's word on an enemy whose state is no older than this, ms. */
const SURE_FRESH_MS = 400;
/** A whole death played ahead of the host's word waits this long for its `kill` before it is called wrong, ms. */
const FORETOLD_MS = 4000;
/** A body already dropped for dead is not kicked again by the round that is confirmed to have killed it. */
const CONFIRM_FORCE = 0.01;
/** How far a teammate's eye is taken to be above their feet. */
const EYE = 1.6;
/** Sources that are the world's own and never a player's claim (claims.ts answers these with nothing). */
const WORLD_SOURCES: readonly string[] = ['bleed', 'hazard', 'trample', 'coop'];

/** Unlike a compact hitfx, a cut or kill retains the host's world point. On a moving
 * copy that point can be in empty air. Use the same skin anchor for the visual
 * response, preserving the original round for credit and non-visual listeners. */
function onCopy(enemy: Enemy, damage: DamageInfo): DamageInfo {
  const { bone, surface } = damage;
  if (!surface || bone === undefined) return damage;
  if (surface.part >= 0) {
    const plate = enemy.plates[surface.part];
    if (plate && plate.hp > 0 && plate.spec.bone === bone) return { ...damage, point: plate.mesh.localToWorld(surface.point.clone()) };
  }
  if (surface.part !== -1) return damage;
  const { mesh, bones } = enemy.char;
  if (!mesh?.skeleton?.boneInverses[bone] || mesh.skeleton.bones[bone] !== bones[bone]) return damage;
  const point = new THREE.Vector3();
  return skinImpactWorld(mesh, bones[bone], bone, surface.point, point) ? { ...damage, point } : damage;
}

/** One of a guest's own hits, as it was drawn, waiting for the host's answer. */
interface Pending {
  live: boolean;
  claim: number;
  enemy: Enemy | null;
  /** The enemy's uid when the hit was drawn: its object is pooled, and may be another enemy by the time the answer comes. */
  uid: number;
  at: number;
  /** Health the guest reckoned it took, counted in `Enemy.owed` until it is answered. */
  owed: number;
  blocked: boolean;
  level: ReactionLevel;
  /** The round, kept for putting right what was drawn wrong. */
  damage: DamageInfo;
  /** What this hit took off the guest's own count of a limb's pool (a guess the host's "no" gives back). */
  region: GoreRegion | undefined;
  spent: number;
  /** The death this hit started ahead of the host's word, if any (kill prediction). */
  sure: DamageResult['sure'];
}

/** A whole death played ahead of the host's word (`sure: 'kill'`): what its `kill` will need once the body is long gone. */
interface Foretold {
  at: number; claim: number; def: Enemy['def']; maxHealth: number;
  /** The enemy's own object as it died (pooled: another enemy by the time the host's word comes), and what of it a kill's listeners read. */
  body: Enemy; boss: boolean; frozen: number; burning: number; severed: Set<GoreRegion>;
}

const newPending = (): Pending => ({
  live: false, claim: 0, enemy: null, uid: 0, at: 0, owed: 0, blocked: false, level: 'flinch', region: undefined, spent: 0, sure: undefined,
  damage: { amount: 0, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: '' },
});

export class Hits implements WorldModule {
  /** One observer's direct skin cut awaiting its round in the current packet only. */
  private cut?: { value: Extract<HitEvent, { t: 'sever' }>; enemy: Enemy; damage: DamageInfo };
  /** Guest: its own hits the host has not answered, by hit number. */
  private readonly pending: Pending[] = Array.from({ length: PENDING }, newPending);
  private claim = 0;
  /** Guest: enemies the shooter has already been told it killed (by its own guess), and when. */
  private readonly toldKill = new Map<number, number>();
  /** Guest: what to do to a body of this player's when the host says it died (a stake's pin, a blade's fling). */
  private readonly onKill = new Map<number, ((enemy: EnemyInstance) => void)[]>();
  private readonly facts: HitFacts = newFacts();
  private readonly eye = new THREE.Vector3();
  /** Guest: whole deaths played ahead of the host's word, by enemy, until its `kill` comes. */
  private readonly foretold = new Map<number, Foretold>();
  private readonly killGuess: KillFacts = { blast: null, shatter: false, heavyHead: false, wound: 0 };
  /**
   * For the proofs: what this screen has drawn, and how long the host took to answer. `nacks`: hits the host refused
   * (`gone`: the enemy was already dead there, which is no refusal); `wrongTold`: kills this player's marker and sound
   * announced that the host did not find. Kill prediction: `falls` and `deaths` started ahead of
   * the host's word, `fallsRight` and `deathsRight` the host then confirmed, `fallsWrong` (the body got up again: a
   * knockdown) and `deathsWrong` (a body that had to be brought back: must stay 0).
   */
  readonly seen = { predicted: 0, shown: 0, acks: 0, corrected: 0, lateKills: 0, severs: 0, kills: 0, ackMs: 0, ackMsMax: 0,
    nacks: 0, gone: 0, wrongTold: 0, falls: 0, deaths: 0, fallsRight: 0, deathsRight: 0, fallsWrong: 0, deathsWrong: 0 };

  /** `credit` is built first: its `enemy:killed` listener has named the killer before this one sends the death. */
  constructor(private readonly w: WorldContext, private readonly replicas: Replicas, private readonly credit: Credit, private readonly claims: Claims) {
    if (w.hosting) {
      w.listen('enemy:stripped', ({ enemy, damage }) => {
        const bone = damage.bone === undefined ? undefined : enemy.char.bones[damage.bone];
        if (!bone) return;
        bone.updateWorldMatrix(true, false);
        const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
        const point = damage.point.clone().applyMatrix4(inv);
        const dir = damage.dir.clone().transformDirection(inv);
        w.send({ t: 'strip', uid: enemy.uid, d: packHit({ ...damage, point, dir }) });
      });
      w.listen('enemy:hit', event => this.hitOut(event.enemy as Enemy, event.damage, event.result));
      w.listen('enemy:killed', event => {
        const by = this.credit.slot(event.enemy.uid);
        const found = w.manager.model.foundKill;
        const trick = killTrick(event);
        w.send({ t: 'kill', uid: event.enemy.uid, id: event.enemy.id, at: event.enemy.position.toArray() as Vec, yaw: event.enemy.yaw,
          ...(trick && { trick }),
          ...(found.transfer && { p: packTransfer(found.transfer), c: event.damage.claim }),
          ...(event.damage.nukeBand && { nb: event.damage.nukeBand, ns: event.damage.nukeSpeed, stand: event.damage.nukeStand, cuts: event.severedCount }),
          gib: event.gibbed, by, head: event.headshot, k: packKill(found), ...(found.kickGore ? { kg: found.kickGore } : {}), d: packHit(event.damage) });
      });
      // With each plate's bone, lowest bit first: a guest's copy of a soldier wears another list (damage.ts `armourCutShown`).
      w.listen('enemy:armourCut', ({ enemy, plates, bones, damage }) => {
        w.send({ t: 'plates', uid: enemy.uid, m: plates, b: [...bones], d: packHit(damage) });
      });
      // One event a cut, at the region it was made: a cut that takes two regions is still one limb.
      w.listen('enemy:severed', event => {
        if (event.cut) w.send({ t: 'sever', uid: event.enemy.uid, region: event.cut, by: this.shooterSlot(), d: packHit(event.damage) });
      });
      // Authoritative wall splat of a kick-killed body: host rolls the outcome and sends it to guests.
      w.listen('kick:splat', event => {
        w.send({
          t: 'ksplat',
          uid: event.uid,
          at: event.point.toArray() as Vec,
          n: packNormal(event.normal),
          v: Math.max(0, Math.min(10000, Math.round(event.speed * 10))),
          kg: event.splat,
        });
      });
      // Authoritative riot shield shatter & Gaff shield pin: sent reliably to every guest.
      w.listen('enemy:shieldBroken', event => {
        w.send({ t: 'shieldBreak', uid: event.enemy.uid, at: event.point.toArray() as Vec, dir: event.dir.toArray() as Vec });
      });
      w.listen('enemy:shieldPinned', event => {
        w.send({ t: 'shieldPin', uid: event.enemy.uid, at: event.point.toArray() as Vec, dir: event.dir.toArray() as Vec });
      });
    }
    if (!w.hosting) w.endBatch = () => this.finishCut();
    w.router.guest('kill', value => this.killIn(value));
    w.router.guest('hitfx', value => this.hitfxIn(value));
    w.router.guest('ack', (value, _from, now) => this.ackIn(value, now));
    w.router.guest('nack', (value, _from, now) => this.nackIn(value, now));
    w.router.guest('strip', value => this.stripIn(value));
    w.router.guest('sever', value => this.severIn(value));
    w.router.guest('plates', value => this.platesIn(value));
    w.router.guest('torsoOpen', value => this.torsoOpenIn(value));
    w.router.guest('ksplat', value => this.ksplatIn(value));
    w.router.guest('shieldBreak', value => this.shieldBreakIn(value));
    w.router.guest('shieldPin', value => this.shieldPinIn(value));
  }

  // -------------------------------------------------------------------------------------------
  // Host: what a hit did, to the screens that did not decide it
  // -------------------------------------------------------------------------------------------

  /** Host: the slot of whoever's damage is being applied: the guest whose claim it is, else the host's own. */
  private shooterSlot(): number {
    const { lobby } = this.w.session;
    const id = this.claims.applying ?? lobby.you;
    return lobby.players.find(p => p.id === id)?.slot ?? -1;
  }

  private hitOut(enemy: Enemy, damage: DamageInfo, result: DamageResult): void {
    const { w } = this;
    const shooter = this.claims.applying;
    const h = Math.round(enemy.health * 10), a = Math.round(enemy.armor * 10);
    const found = w.manager.model.found;
    const f = packFacts(found);
    const p = found.transfer && packTransfer(found.transfer);
    // A permanent wound needs to reach every guest, including the shooter who only predicted the ordinary hit.
    if (damage.torso === 'blowout' && !result.killed) w.send({ t: 'torsoOpen', u: enemy.uid, d: packHit(damage) });
    if (shooter === null) {
      w.send({ t: 'hitfx', ...(p && { p }), u: enemy.uid, by: this.shooterSlot(), h, a, f, d: packHit(damage, true) });
      return;
    }
    // A guest's claim. The shooter drew it when it fired: it gets the answer and no picture. Everyone else gets the hit.
    const claim = damage.claim;
    if (typeof claim === 'number' && Number.isInteger(claim) && claim > 0 && claim <= 0xffff) w.send({ t: 'ack', ...(p && { p }), c: claim, u: enemy.uid, h, a, f, k: result.killed ? 1 : 0 }, shooter);
    if (w.session.lobby.players.length > 2) w.relay({ t: 'hitfx', ...(p && { p }), u: enemy.uid, by: this.shooterSlot(), h, a, f, d: packHit(damage, true) }, shooter);
    // And the host's own screen, which the guest's gun never drew on: the blood or the sparks where it landed.
    w.ctx.combat.remoteHit?.(enemy, damage, result);
  }

  // -------------------------------------------------------------------------------------------
  // Guest: its own hit, drawn at once
  // -------------------------------------------------------------------------------------------

  /**
   * Guest, before the claim is sent: numbers the local player's hit so the host's answer can be matched to it. False for
   * damage that is the world's own (an enemy's blast on another enemy, bleeding), which is never claimed and never guessed:
   * the host decides it and every screen is shown it.
   */
  stamp(damage: DamageInfo): boolean {
    if (ENEMY_IDS.some(id => id === damage.source) || WORLD_SOURCES.includes(damage.source)) {
      damage.claim = undefined;
      return false;
    }
    this.claim = this.claim >= 0xffff ? 1 : this.claim + 1;
    damage.claim = this.claim;
    return true;
  }

  /** Guest: draws the local player's own hit now (`stamp` came first). The result is this machine's guess at the host's. */
  predict(enemy: Enemy, damage: DamageInfo): DamageResult {
    const { manager } = this.w;
    const now = performance.now();
    this.mirror(enemy);
    // A death is started ahead of the host's word only on what this page knows well: the player's setting, and a state of
    // the enemy that is fresh.
    const model = manager.model as { predictKills?: boolean };
    model.predictKills = COOP_FEEL.predictKills && now - (this.replicas.map.get(enemy.uid)?.heard ?? -Infinity) <= SURE_FRESH_MS;
    const region = damage.region;
    const pool = region ? enemy.limbHp.get(region) : undefined;
    const result = manager.predictDamage(enemy, damage);
    const found = manager.model.found;
    const slot = this.pending[damage.claim! % PENDING]!;
    if (slot.live) this.settle(slot);
    slot.live = true;
    slot.claim = damage.claim!;
    slot.enemy = enemy;
    slot.uid = enemy.uid;
    slot.at = now;
    slot.owed = result.blocked ? 0 : result.dealt;
    slot.blocked = result.blocked;
    slot.level = found.level;
    slot.region = region;
    slot.spent = pool !== undefined && region ? Math.max(0, pool - (enemy.limbHp.get(region) ?? pool)) : 0;
    slot.sure = result.sure;
    copyDamage(slot.damage, damage);
    enemy.owed += slot.owed;
    if (result.killSoon) this.toldKill.set(enemy.uid, slot.at);
    this.seen.predicted++;
    if (result.sure === 'fall') {
      // It went down limp inside the damage model (`fellForDead`). It lies until the host answers this hit.
      if (enemy.predead === 0) this.seen.falls++;
      enemy.predead = now;
    } else if (result.sure === 'kill') this.foretell(enemy, damage, slot);
    return result;
  }

  /**
   * Guest: the whole death, now, for a kill that is beyond doubt (`sure: 'kill'`): the one kill flow, with this machine's
   * own reading of what the host will find. The enemy is gone from this screen from here on; whose kill it was, the score
   * and the pay still wait for the host's `kill`.
   */
  private foretell(enemy: Enemy, damage: DamageInfo, slot: Pending): void {
    const { manager } = this.w;
    const uid = enemy.uid;
    const told = manager.model.guessKill(enemy, damage, this.killGuess);
    this.foretold.set(uid, { at: slot.at, claim: slot.claim, def: enemy.def, maxHealth: enemy.maxHealth,
      body: enemy, boss: enemy.isBoss, frozen: enemy.frozen, burning: enemy.burning, severed: new Set(enemy.char.severed) });
    this.replicas.dead.add(uid);
    this.seen.deaths++;
    enemy.predead = 0;
    try { manager.replayDeath(enemy, damage, damage.gib === true, told, null); }
    finally {
      this.replicas.keepBody(uid);
      this.replicas.map.delete(uid);
    }
  }

  /** Guest: a copy this player's hit dropped for dead is not dead on the host: it gets up, as from any knockdown. */
  private undoFall(enemy: Enemy): void {
    if (enemy.predead === 0) return;
    enemy.predead = 0;
    this.toldKill.delete(enemy.uid);
    if (!enemy.alive) return;
    this.seen.fallsWrong++;
    this.w.manager.rouseReplica(enemy);
  }

  /**
   * Guest: a whole death was played for an enemy the host says lives. It should not happen (the margin is wide), and it
   * is counted: the enemy is let back onto this screen from its next state, which is the one thing prediction must not do.
   */
  private undoDeath(uid: number): void {
    if (!this.foretold.delete(uid)) return;
    this.seen.deathsWrong++;
    this.toldKill.delete(uid);
    this.replicas.dead.delete(uid);
    console.warn(`[coop] A predicted death was wrong: enemy #${uid} lives on the host and is brought back (kill prediction; ${this.seen.deathsWrong} so far)`);
  }

  /** Guest: with every answer in, is a copy that was dropped for dead still alive on the host? Then it gets up. */
  private judgeFall(enemy: Enemy): void {
    if (enemy.predead !== 0 && enemy.alive && enemy.owed <= 1e-6 && enemy.health > 0) this.undoFall(enemy);
  }

  /** What the snapshot says of the host's body that the damage model reads off the enemy itself. */
  private mirror(enemy: Enemy): void {
    const state = this.replicas.map.get(enemy.uid)?.to;
    if (!state) return;
    enemy.entrance = (state.flags & 64) !== 0 ? 'boss' : 'none';
    enemy.ward = (state.flags & 32) !== 0 ? Math.max(enemy.ward, 1) : 0;
    // A plate the host still has (replicas.ts shows it) is on here too, with something left, whatever was guessed; one the
    // host has lost is already gone.
    for (const plate of enemy.plates) if (plate.mesh.visible && plate.hp <= 0) plate.hp = plate.spec.hp * enemy.maxHealth * 0.5;
  }

  /** An unanswered hit stops counting against its enemy's health. */
  private settle(slot: Pending): void {
    if (slot.enemy && slot.enemy.uid === slot.uid) slot.enemy.owed = Math.max(0, slot.enemy.owed - slot.owed);
    slot.live = false;
    slot.enemy = null;
  }

  /** Guest: the host's answer to one of this player's hits. Only what was drawn wrong is put right. */
  private ackIn(value: Extract<HitEvent, { t: 'ack' }>, now: number): void {
    const { manager, ctx } = this.w;
    if (!Number.isInteger(value.c) || value.c <= 0 || value.c > 0xffff) return;
    const slot = this.pending[value.c % PENDING]!;
    if (!slot.live || slot.claim !== value.c) return;
    const enemy = slot.enemy!;
    const took = now - slot.at;
    this.seen.acks++;
    this.seen.ackMs += took;
    this.seen.ackMsMax = Math.max(this.seen.ackMsMax, took);
    const sure = slot.sure;
    this.settle(slot);
    // A whole death played ahead for this hit, and the host says the enemy lives: brought back (and counted).
    if (sure === 'kill' && value.k !== 1 && Number.isFinite(value.h) && value.h > 0 && this.foretold.get(value.u)?.claim === value.c) this.undoDeath(value.u);
    const facts = unpackFacts(value.f, this.facts, value.p);
    // A bore or a worse wound this hit held back on a body wearing plates (gore's `holdOpen`) is drawn now the host says the
    // round got in; one a plate stopped is never drawn. Before the checks below: a killing round's hole goes on the corpse.
    if (facts && facts.stop === 'none') ctx.gore.openTold?.(value.c);
    if (!facts || !enemy.alive || this.replicas.enemy(value.u) !== enemy) return;
    if (Number.isFinite(value.h)) enemy.health = value.h / 10;
    if (Number.isFinite(value.a)) enemy.armor = value.a / 10;
    // A guessed penetration only dented a surviving plate. A wrong stop is shown in full below.
    if (facts.transfer && !slot.blocked && value.k !== 1) manager.model.confirmPlate(enemy, onCopy(enemy, slot.damage), facts.transfer, true);
    // A kill this player was told of that the host did not find (a man's wounds decided otherwise, or a hit was cut): the
    // next round into it is a hit on a living enemy again.
    if (value.k !== 1 && this.toldKill.has(enemy.uid) && enemy.owed <= 1e-6 && enemy.health > 0) { this.toldKill.delete(enemy.uid); this.seen.wrongTold++; }
    // Dropped for dead by this player's hit: it lies there until every answer is in. If it then lives, it gets up.
    if (enemy.predead !== 0) {
      if (value.k !== 1) this.judgeFall(enemy);
      return;
    }
    const stopped = facts.stop !== 'none';
    if (stopped && !slot.blocked) {
      // Drawn as flesh, and armour had it: the sparks and the ring of it, late. The blood stays where it was thrown.
      this.seen.corrected++;
      ctx.combat.remoteHit?.(enemy, onCopy(enemy, slot.damage), BLOCKED);
    } else if (!stopped && slot.blocked) {
      // Drawn as stopped, and it went in: the whole hit, now.
      this.seen.corrected++;
      const shown = onCopy(enemy, slot.damage);
      const result = manager.showDamage(enemy, shown, facts, null);
      ctx.combat.remoteHit?.(enemy, shown, result);
    } else if (!stopped) {
      const down = floors(facts.level), drawn = floors(slot.level);
      // What the host's body did and this one did not: it goes down now; or it went down here alone, and gets up.
      if (down !== drawn) this.seen.corrected++;
      if (down && !drawn) manager.showReaction(enemy, onCopy(enemy, slot.damage), facts);
      else if (!down && drawn) manager.rouseReplica(enemy);
      // A blast's ring is the host's roll: a body it laid open is opened now.
      else if (facts.blast === 'flesh') manager.showReaction(enemy, onCopy(enemy, slot.damage), facts, false);
    }
  }

  /**
   * Guest: the host did not apply one of this player's hits (`nack`). The blood already drawn stays; what is put right is
   * the arithmetic: the hit stops counting against the enemy's health (so the next guess starts from the truth), the
   * limb pool it wore is given back, a kill this player was told of on its strength is taken back (the next round into
   * the enemy is a hit again, not a round into a corpse), and a body it floored gets up.
   */
  private nackIn(value: NackEvent, _now: number): void {
    const told = unpackNack(value?.n);
    if (!told) return;
    const slot = this.pending[told.claim % PENDING]!;
    if (!slot.live || slot.claim !== told.claim) return;
    const enemy = slot.enemy!;
    const { region, spent, level, sure } = slot;
    this.settle(slot);
    if (told.why === 'gone') {
      // Dead on the host before the hit arrived: its `kill` has come or is coming, and says whose it was.
      this.seen.gone++;
      return;
    }
    this.seen.nacks++;
    if (sure === 'kill' && this.foretold.get(told.uid)?.claim === told.claim) { this.undoDeath(told.uid); return; }
    if (!enemy.alive || this.replicas.enemy(told.uid) !== enemy) return;
    if (region && spent > 0 && enemy.limbHp.has(region)) enemy.limbHp.set(region, enemy.limbHp.get(region)! + spent);
    if (enemy.health - enemy.owed > 0) this.toldKill.delete(enemy.uid);
    if (enemy.predead !== 0) this.judgeFall(enemy);
    else if (floors(level)) this.w.manager.rouseReplica(enemy);
  }

  /**
   * Guest: runs `then` on this enemy's body when the host says this player killed it (a stake pins it, a blade flings it).
   * The body dies on the host's word, so what needs the corpse waits for that. Forgotten if the host never says so.
   */
  whenKilled(enemy: EnemyInstance, then: (enemy: EnemyInstance) => void): void {
    // Its whole death was played a moment ago, ahead of the host's word (kill prediction): the corpse is here now.
    if (this.foretold.has(enemy.uid)) { then(enemy); return; }
    const list = this.onKill.get(enemy.uid);
    if (list) list.push(then);
    else this.onKill.set(enemy.uid, [then]);
  }

  // -------------------------------------------------------------------------------------------
  // Guest: what the host decided
  // -------------------------------------------------------------------------------------------

  /** Where the player in this slot is looking from, or null for the local player and the world. */
  private eyeOf(slot: number | undefined): THREE.Vector3 | null {
    const { lobby, remotes } = this.w.session;
    if (slot === undefined || slot < 0 || slot === lobby.me?.slot) return null;
    const player = lobby.players.find(p => p.slot === slot);
    const remote = player ? remotes.get(player.id) : undefined;
    if (!remote) return null;
    const root = remote.char.root.position;
    const reye = remote.eye;
    if (reye && Math.abs(reye.x - root.x) < 0.05 && Math.abs(reye.z - root.z) < 0.05 && reye.y > root.y + 0.1) {
      this.eye.copy(reye);
    } else {
      this.eye.copy(root);
      this.eye.y += EYE;
    }
    return this.eye;
  }

  private hitfxIn(value: Extract<HitEvent, { t: 'hitfx' }>): void {
    const { manager, ctx } = this.w;
    const enemy = this.replicas.enemy(value.u);
    // Not drawn here yet (this came reliably, its first state did not): kept a moment for it, not dropped.
    if (!enemy) { this.replicas.whenSeen(value.u, () => this.hitfxIn(value)); return; }
    if (!enemy.alive || this.replicas.dead.has(value.u)) return;
    const damage = unpackHit(value.d, enemy.char.rig.bones.length, enemy.char);
    const facts = unpackFacts(value.f, this.facts, value.p);
    if (!damage || !facts) return;
    if (Number.isFinite(value.h)) enemy.health = value.h / 10;
    if (Number.isFinite(value.a)) enemy.armor = value.a / 10;
    moveKitImpact(enemy.char, damage.bone, damage.surface, damage.point);
    const shownCut = this.pairedCut(enemy, value, facts.stop === 'none');
    const result = manager.showDamage(enemy, damage, shownCut ? { ...facts, shownCut } : facts, this.eyeOf(value.by));
    if (shownCut) this.finishCut();
    // The world's own (bleeding, fire, a fall) has no round to land.
    if (!WORLD_SOURCES.includes(damage.source) && damage.source !== 'burn') ctx.combat.remoteHit?.(enemy, damage, result);
    this.seen.shown++;
  }

  private stripIn(value: Extract<HitEvent, { t: 'strip' }>): void {
    const enemy = this.replicas.enemy(value.uid) ?? this.foretold.get(value.uid)?.body;
    if (!enemy) {
      this.replicas.whenSeen(value.uid, () => this.stripIn(value));
      return;
    }
    if (enemy.uid !== value.uid) return;
    const { char } = enemy;
    const damage = unpackHit(value.d, char.rig.bones.length);
    const bone = damage?.bone === undefined ? undefined : char.bones[damage.bone];
    if (!damage || !bone) return;
    bone.updateWorldMatrix(true, false);
    damage.point.applyMatrix4(bone.matrixWorld);
    damage.dir.transformDirection(bone.matrixWorld);
    this.w.ctx.gore.stripLimb?.(char, damage);
  }

  /** Guest: the plates the host's katana kill cut through, burst here too (damage.ts `armourCutShown`). */
  private platesIn(value: Extract<HitEvent, { t: 'plates' }>): void {
    const enemy = this.replicas.enemy(value.uid) ?? this.foretold.get(value.uid)?.body;
    if (!enemy) {
      this.replicas.whenSeen(value.uid, () => this.platesIn(value));
      return;
    }
    const bones = enemy.char.rig.bones.length;
    if (enemy.uid !== value.uid || !Number.isInteger(value.m) || value.m <= 0 || !Array.isArray(value.b)
      || value.b.length > 31 || !value.b.every(b => Number.isInteger(b) && b >= 0 && b < bones)) return;
    const damage = unpackHit(value.d, bones);
    if (!damage) return;
    this.w.manager.model.armourCutShown(enemy, value.m, value.b, damage);
  }

  private severIn(value: Extract<HitEvent, { t: 'sever' }>, inBatch = true): void {
    const { manager, session } = this.w;
    this.finishCut();
    const enemy = this.replicas.enemy(value.uid);
    if (!enemy) { this.replicas.whenSeen(value.uid, () => this.severIn(value, false)); return; }
    if (!REGIONS.includes(value.region) || enemy.char.severed.has(value.region)) return;
    const round = unpackHit(value.d, enemy.char.rig.bones.length);
    if (!round) return;
    const damage = onCopy(enemy, round);
    const mine = value.by !== undefined && value.by === session.lobby.me?.slot;
    // The host wounds first, but announces the cut before the hit. The observer
    // needs the fresh wound on the piece before it leaves. A shooter drew it already.
    const bones = enemy.char.rig.bones;
    const end = round.bone === undefined ? undefined : bones[round.bone]?.distalJoint;
    if (inBatch && !mine && round.surface?.part === -1 && (round.type === 'bullet' || round.type === 'pellet')
      && (value.region === round.region || (end !== undefined && value.region === bones[end]?.region))) {
      this.cut = { value, enemy, damage };
      return;
    }
    manager.showSever(enemy, value.region, damage, this.eyeOf(value.by), mine);
    this.cutSound(enemy, value.region, damage, mine);
  }

  /** Exact same round including its skin address. Only hitfx omits the three world coordinates. */
  private pairedCut(enemy: Enemy, hit: Extract<HitEvent, { t: 'hitfx' | 'kill' }>, wounds: boolean): GoreRegion | undefined {
    const cut = this.cut;
    if (!cut) return;
    const { d, by, region } = cut.value;
    if (wounds && enemy === cut.enemy && enemy.uid === cut.value.uid && hit.by === by
      && sameSkinHit(d, hit.d)) return region;
    this.finishCut();
    return;
  }

  /** A cut stands on its own if the cosmetic hit was dropped, split off or refused. */
  private finishCut(): void {
    if (!this.cut) return;
    const { value, enemy, damage } = this.cut;
    this.cut = undefined;
    if (enemy.uid !== value.uid) return;
    if (!enemy.char.severed.has(value.region)) this.w.manager.showSever(enemy, value.region, damage, this.eyeOf(value.by), false);
    this.cutSound(enemy, value.region, damage, false);
  }

  private cutSound(enemy: Enemy, region: GoreRegion, damage: DamageInfo, mine: boolean): void {
    const { ctx } = this.w;
    // The shooter's own: the sound and the stop its gun gives a limb in single player. A teammate's is heard where it was
    // cut (the rip audio lays under every `enemy:severed`, which here is the shooter's news alone).
    if (mine) ctx.combat.severConfirm?.(damage.point);
    else if (enemy.def?.machine !== true && enemy.id !== 'titan') {
      // Chosen as the cutter's own screen chooses it (audio/reactions.ts): the katana's chop or behead, nothing for the
      // energy blade's cauterized cut, a rip for anything else.
      const id = severSound(region, damage);
      if (id) ctx.audio.play(id, { position: damage.point });
    }
    this.seen.severs++;
  }

  private torsoOpenIn(value: Extract<HitEvent, { t: 'torsoOpen' }>): void {
    const enemy = this.replicas.enemy(value.u);
    if (!enemy) { this.replicas.whenSeen(value.u, () => this.torsoOpenIn(value)); return; }
    if (!enemy.alive || this.replicas.dead.has(value.u)) return;
    const damage = unpackHit(value.d, enemy.char.rig.bones.length);
    if (damage?.torso === 'blowout') this.w.ctx.gore.blowOut?.(enemy.char, onCopy(enemy, damage));
  }

  /** Guest: applies the host's authoritative wall-splat splatter and extra damage on a kick-killed corpse. */
  private ksplatIn(value: Extract<HitEvent, { t: 'ksplat' }>): void {
    if (!Number.isInteger(value.uid) || value.uid < 0 || !validVec(value.at)) return;
    if (!Number.isInteger(value.n) || value.n < 0 || value.n >= 512 * 512) return;
    if (typeof value.v !== 'number' || !Number.isFinite(value.v) || value.v < 0 || value.v > 10000) return;
    const splat = unpackSplatGore(value.kg);
    if (!splat) return;
    _ksplatAt.set(value.at[0], value.at[1], value.at[2]);
    unpackNormal(value.n, _ksplatNorm);
    this.w.manager.model.kickKills.applyRemote(value.uid, _ksplatAt, _ksplatNorm, value.v / 10, splat);
  }

  /** Guest: shatters an enemy's riot shield on the host's word (shards, sparks, sound, arm drop; no arm sever). */
  private shieldBreakIn(value: Extract<HitEvent, { t: 'shieldBreak' }>): void {
    if (!Number.isInteger(value.uid) || value.uid < 0 || !validVec(value.at) || !validVec(value.dir)) return;
    const enemy = this.replicas.enemy(value.uid);
    if (!enemy) { this.replicas.whenSeen(value.uid, () => this.shieldBreakIn(value)); return; }
    if (!enemy.alive || this.replicas.dead.has(value.uid)) return;
    _shieldAt.set(value.at[0], value.at[1], value.at[2]);
    _shieldDir.set(value.dir[0], value.dir[1], value.dir[2]);
    this.w.manager.model.showShieldShatter(enemy, _shieldDir, _shieldAt);
  }

  /** Guest: pins a Gaff-impaled riot shield + harpoon spear to the enemy's chest ahead of the host's kill event. */
  private shieldPinIn(value: Extract<HitEvent, { t: 'shieldPin' }>): void {
    if (!Number.isInteger(value.uid) || value.uid < 0 || !validVec(value.at) || !validVec(value.dir)) return;
    const enemy = this.replicas.enemy(value.uid) ?? this.foretold.get(value.uid)?.body;
    if (!enemy) { this.replicas.whenSeen(value.uid, () => this.shieldPinIn(value)); return; }
    _shieldAt.set(value.at[0], value.at[1], value.at[2]);
    _shieldDir.set(value.dir[0], value.dir[1], value.dir[2]);
    this.w.manager.model.showShieldPin(enemy, _shieldDir, _shieldAt);
  }

  private killIn(value: Extract<HitEvent, { t: 'kill' }>): void {
    const { manager, session, ctx } = this.w;
    const foretold = this.foretold.get(value.uid);
    if (foretold) { this.confirm(foretold, value); return; }
    if (this.replicas.dead.has(value.uid)) return;
    this.replicas.dead.add(value.uid);
    let enemy = this.replicas.enemy(value.uid);
    if (!enemy) {
      enemy = manager.spawn(value.id, new THREE.Vector3(...value.at)) ?? undefined;
      if (enemy) { enemy.uid = value.uid; enemy.yaw = value.yaw; }
    }
    const damage = enemy ? unpackHit(value.d, enemy.char.rig.bones.length) : null;
    // Whatever goes wrong drawing the death, the enemy is gone and the feed hears whose kill it was.
    try {
      if (enemy && damage) this.die(enemy, damage, value);
      else if (enemy) manager.withdraw(enemy);
    } finally {
      // Whose kill it was, for the kill feed (credit.ts).
      ctx.events.emit('coop:kill', { by: Number.isInteger(value.by) ? value.by! : -1, id: value.id, boss: enemy?.isBoss === true || enemy?.displayName !== undefined, head: value.head === true, name: enemy?.displayName });
      this.toldKill.delete(value.uid);
      this.onKill.delete(value.uid);
      this.replicas.keepBody(value.uid);
      this.replicas.map.delete(value.uid);
    }
  }

  /**
   * Guest: the host's `kill` for a death this screen played ahead of it. Nothing is left to draw: whose kill it was is
   * said, and if it was this player's, what waited on the host's word happens now (the score, the pay, the streak).
   */
  private confirm(foretold: Foretold, value: Extract<HitEvent, { t: 'kill' }>): void {
    const { session, ctx } = this.w;
    this.foretold.delete(value.uid);
    this.seen.deathsRight++;
    this.seen.kills++;
    try {
      const damage = unpackHit(value.d, 256);
      if (damage && value.by !== undefined && value.by === session.lobby.me?.slot) {
        // The enemy's own object may be another enemy by now (the pool): a stand-in carries what a kill's listeners read.
        this.ownKill(standIn(foretold, value), damage, value);
      }
    } finally {
      ctx.events.emit('coop:kill', { by: Number.isInteger(value.by) ? value.by! : -1, id: value.id, boss: foretold.boss === true, head: value.head === true, name: (this.replicas.map.get(value.uid)?.enemy as { displayName?: string } | undefined)?.displayName });
      this.toldKill.delete(value.uid);
      this.onKill.delete(value.uid);
    }
  }

  /** A kill arrives just before its ack. The local hit may have drawn a wound but
   * predicted survival, for instance when two players fired together. Only match
   * one unambiguous pending hit at the wire's full skin precision. */
  private drewContact(enemy: Enemy, damage: DamageInfo, wire: WireHit): boolean {
    if (damage.surface?.part !== -1 || (damage.type !== 'bullet' && damage.type !== 'pellet')) return false;
    let found = false;
    for (const slot of this.pending) {
      if (!slot.live || slot.blocked || slot.owed <= 0 || slot.enemy !== enemy || slot.uid !== enemy.uid) continue;
      const d = slot.damage;
      if (d.surface?.part !== -1 || d.type !== damage.type || d.source !== damage.source || d.load !== damage.load
        || d.bone !== damage.bone || d.region !== damage.region) continue;
      if (!sameSkinHit(wire, packHit(d, true), true)) continue;
      if (found) return false;
      found = true;
    }
    return found;
  }

  /** Guest: the host's death of this copy, drawn, and told to whoever's it was. */
  private die(enemy: Enemy, damage: DamageInfo, value: Extract<HitEvent, { t: 'kill' }>): void {
    const { manager, session, ctx } = this.w;
    {
      const mine = value.by !== undefined && value.by === session.lobby.me?.slot;
      nuclearBand(damage, value.nb, value.ns, value.stand);
      const told = unpackKill(value.k);
      const transfer = unpackTransfer(value.p);
      if (transfer) told.transfer = transfer;
      const parsed = unpackKickWire(value.kg);
      const kickWire = parsed ? packKickWire(parsed.kill, parsed.splat) : 0;
      if (kickWire) told.kickGore = kickWire;
      // The shooter drew the killing round itself, when it fired.
      const precise = damage.surface?.part === -1 && (damage.type === 'bullet' || damage.type === 'pellet');
      if (mine && told.wound) {
        if (transfer && value.c !== undefined && Number.isInteger(value.c) && value.c > 0 && value.c <= 0xffff) {
          const slot = this.pending[value.c % PENDING]!;
          if (slot.live && slot.claim === value.c && slot.enemy === enemy && slot.uid === value.uid && !slot.blocked && slot.owed > 0) told.wound = 0;
        } else if (precise ? this.drewContact(enemy, damage, value.d) : this.toldKill.has(value.uid)) told.wound = 0;
      }
      // Dropped for dead ahead of this word: it is the corpse where it lies, and the round does not kick it a second time.
      if (enemy.predead !== 0) {
        this.seen.fallsRight++;
        enemy.predead = 0;
        if (mine && !precise && !transfer) told.wound = 0;
        if (value.gib !== true) damage.force = CONFIRM_FORCE;
      }
      // An unseen enemy was just spawned for this death. It has no drawn pose yet.
      const shown = this.replicas.enemy(value.uid) === enemy ? onCopy(enemy, damage) : damage;
      const shownCut = this.pairedCut(enemy, value, !!told.wound);
      if (shownCut) told.shownCut = shownCut;
      manager.replayDeath(enemy, shown, value.gib, told, this.eyeOf(value.by));
      if (shownCut) this.finishCut();
      this.seen.kills++;
      if (mine) {
        // A kill this player's gun did not announce when it fired (the host knew better, or it is a man's wounds that
        // decided): the marker, the headshot's sound and the mist, now.
        if (!this.toldKill.has(value.uid)) {
          this.seen.lateKills++;
          ctx.combat.killConfirm?.(shown.point, value.head === true);
        }
        const then = this.onKill.get(value.uid);
        if (then) for (const run of then) run(enemy);
        // My own kill: my browser pays, scores and counts it, as the host's does its own.
        this.ownKill(enemy, damage, value);
      } else {
        // Somebody else's killing round, where it landed: blood and the thud of it, or for a head its red mist. And what
        // the death sounds like there, which this player's own kills get from their `enemy:killed`.
        if ((told.wound ?? 0) > 0 && !WORLD_SOURCES.includes(damage.source)) ctx.combat.remoteHit?.(enemy, shown, value.head === true ? HEAD_KILL : BODY_KILL);
        if (enemy.def?.machine !== true && (value.gib === true || value.head === true)) {
          killSounds(ctx.audio, enemy.center, value.gib === true, seizureVoice(ctx.gore, enemy));
        }
      }
    }
  }

  private ownKill(enemy: Enemy, damage: DamageInfo, value: Extract<HitEvent, { t: 'kill' }>): void {
    if (isKillTrick(value.trick)) damage.trick = value.trick;
    const gibbed = value.gib === true, headshot = value.head === true;
    const { ctx } = this.w;
    const p = ctx.player;
    const event: KillEvent = { enemy, damage, headshot, gibbed, sliced: !!damage.slicePlaneNormal, severedCount: damage.nukeBand && Number.isInteger(value.cuts) && value.cuts! >= 0 && value.cuts! <= 32 ? value.cuts! : enemy.char.severed.size + (ctx.gore.headGoing?.(enemy.char) ? 1 : 0),
      playerAirborne: !p.grounded, playerSliding: p.sliding, playerWallRunning: p.wallRunning, playerSpeed: p.speed,
      distance: enemy.position.distanceTo(p.position), explosionId: damage.explosionId ?? null };
    ctx.events.emit('enemy:killed', event);
  }

  /** Host: an enemy that blew itself up dies on the guests' screens too. */
  selfDestruct(enemy: Enemy): void {
    if (!this.w.hosting) return;
    this.w.send({ t: 'kill', uid: enemy.uid, id: enemy.id, at: enemy.position.toArray() as Vec, yaw: enemy.yaw, gib: true,
      d: packHit({ amount: enemy.health + 1, type: 'explosive', point: enemy.center, dir: UP, force: 300, source: enemy.id, gib: true }) });
  }

  update(now: number): void {
    if (this.w.hosting) return;
    for (const slot of this.pending) {
      if (!slot.live || now - slot.at <= PENDING_MS) continue;
      // Never answered (the claim was lost with a dropped link): what it started ahead of the host's word is judged now.
      const enemy = slot.enemy;
      this.settle(slot);
      if (enemy && enemy.predead !== 0) this.judgeFall(enemy);
    }
    for (const [uid, death] of this.foretold) if (now - death.at > FORETOLD_MS) this.undoDeath(uid);
    for (const [uid, at] of this.toldKill) if (now - at > PENDING_MS) this.toldKill.delete(uid);
    for (const uid of this.onKill.keys()) if (!this.replicas.map.has(uid)) this.onKill.delete(uid);
  }
}

/**
 * What a kill's listeners read of an enemy (score, pay, the run report, the floating text), for a death played so long ago
 * that the enemy's own object may have been given to another.
 */
/**
 * The enemy a foretold death's own kill is told about (`enemy:killed`). Every listener of a kill reads the enemy (the score,
 * the perks, the frost's shatter, the run report), so it must be a whole enemy: it stands on the pooled object the body was,
 * which has every field whoever it is by now, with what the kill is about set over it as it stood at the death. (A bare
 * object here threw in the first listener that read a field it lacked, and the kill was dropped: no score, no pay, no sound.)
 */
function standIn(was: Foretold, value: Extract<HitEvent, { t: 'kill' }>): Enemy {
  const at = new THREE.Vector3(value.at[0], value.at[1], value.at[2]);
  const over = (base: object, fields: Record<string, unknown>): object => {
    const made = Object.create(base) as object;
    for (const [key, v] of Object.entries(fields)) Object.defineProperty(made, key, { value: v, writable: true, enumerable: true, configurable: true });
    return made;
  };
  return over(was.body, {
    uid: value.uid, id: value.id, def: was.def, isBoss: was.boss, alive: false, health: 0, maxHealth: was.maxHealth, yaw: value.yaw,
    position: at, center: at.clone().setY(at.y + 1), velocity: new THREE.Vector3(), frozen: was.frozen, burning: was.burning,
    char: over(was.body.char, { severed: was.severed }),
  }) as Enemy;
}

const UP = new THREE.Vector3(0, 1, 0);
const _ksplatAt = new THREE.Vector3();
const _ksplatNorm = new THREE.Vector3();
const _shieldAt = new THREE.Vector3();
const _shieldDir = new THREE.Vector3();
/** A round armour stopped, and a headshot that killed, as `Combat.remoteHit` reads them. */
const BLOCKED: DamageResult = { dealt: 0, killed: false, headshot: false, severed: [], blocked: true, armour: 'stopped' };
const HEAD_KILL: DamageResult = { dealt: 0, killed: true, headshot: true, severed: [], blocked: false };
const BODY_KILL: DamageResult = { dealt: 0, killed: true, headshot: false, severed: [], blocked: false };

/** What of a round is kept to show it again: where, how hard, with what. */
function copyDamage(out: DamageInfo, d: DamageInfo): void {
  out.amount = d.amount;
  out.type = d.type;
  out.point.copy(d.point);
  out.dir.copy(d.dir);
  out.force = d.force;
  out.source = d.source;
  out.region = d.region;
  out.bone = d.bone;
  if (d.surface) {
    const surface = out.surface ?? { point: new THREE.Vector3(), normal: new THREE.Vector3(), part: -1, mask: 0 };
    surface.point.copy(d.surface.point);
    surface.normal.copy(d.surface.normal);
    surface.part = d.surface.part;
    surface.mask = d.surface.mask;
    out.surface = surface;
  } else out.surface = undefined;
  out.load = d.load;
  out.pierces = d.pierces;
  out.armorPiercing = d.armorPiercing;
  out.severMult = d.severMult;
  out.gib = d.gib;
  out.vaporize = d.vaporize;
  if (d.slicePlaneNormal) {
    if (out.slicePlaneNormal) out.slicePlaneNormal.copy(d.slicePlaneNormal);
    else out.slicePlaneNormal = d.slicePlaneNormal.clone();
  } else out.slicePlaneNormal = undefined;
  out.reach = d.reach;
  out.blastKind = d.blastKind;
  out.armour = d.armour;
  out.torso = d.torso;
  out.spill = d.spill;
  out.shieldMode = d.shieldMode;
}

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const HITS_WIRE: import('../pressure').WireClasses<HitEvent> = {
  hitfx: 'cosmetic', ack: 'fact', kill: 'fact', sever: 'fact', plates: 'fact', strip: 'fact', torsoOpen: 'fact', ksplat: 'fact',
  shieldBreak: 'fact', shieldPin: 'fact',
};
