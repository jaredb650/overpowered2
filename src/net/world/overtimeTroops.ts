/**
 * Stage 3N — Co-op Replication for all 7 Overtime Troops & Weapons Team Emplacements (`ottroop` + `otgun`).
 *
 * Host polls the 7 Overtime troop systems at 10 Hz and sends compact delta tuples (`[uid, kind, state, a?, b?, c?]`)
 * only when a troop spawns, disappears, or changes visual state. Guests dress each enemy replica with its exact
 * Overtime gear and animate per-frame visuals (Morale Officer megaphone raise, Optic 40 m through-wall eye glow,
 * Linked Pair synchronized neck strip pulse, Weapons Team carried gear & emplaced gun `E` manning, Item 9 5-part
 * limb lights + shutters + pulse shield + crawl, Air Liaison 2 m whip aerial + red designator beam).
 *
 * Bandwidth: delta-only compact tuples stay well under Overtime's `< 1.5 kB/s` per-guest budget.
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../../enemies/outpost/overtime/models';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { CallInManager } from '../../progression/callins/manager';
import type { Emplacement, Emplacements } from '../../vehicles/emplacement';
import type { WorldContext, WorldModule } from './context';
import type { Replicas } from './replicas';
import type { Targeting } from './targeting';
import { finite, uint } from './overtime';
import {
  dressAirLiaisonChar, snapshotAirLiaisons, syncAirLiaisonBeam, type AirLiaisonParts,
} from '../../enemies/outpost/overtime/troops/airLiaison';
import {
  dressFlameTrooperReplica, setFlameTrooperTanksVisible, snapshotFlameTroopers,
} from '../../enemies/outpost/overtime/troops/flameTrooper';
import { poseItem9 } from '../../enemies/outpost/overtime/combatPose';
import {
  buildItem9Body, createItem9State, ITEM9_PARTS, syncItem9Visuals,
  type Item9State, type Item9VisualRig,
} from '../../enemies/outpost/overtime/troops/item9';
import type { LimbState } from '../../enemies/outpost/overtime/plan';
import {
  applyLinkedRigVisual, attachLinkedGear, BERSERK_PULSE_HZ, LINKED_PULSE_HZ,
  type LinkedGearRig, type LinkVisualMode,
} from '../../enemies/outpost/overtime/troops/linkedPair';
import {
  dressMoraleOfficer, setMegaphoneRaise,
} from '../../enemies/outpost/overtime/troops/moraleOfficer';
import {
  dressOptic, snapshotStandaloneOptics, syncOpticGlow, type OpticVisuals,
} from '../../enemies/outpost/overtime/troops/optic';
import {
  dressEliteCrew, dressWeaponsTeamMember, type WeaponsTeamRole,
} from '../../enemies/outpost/overtime/troops/weaponsTeam';
// The Elite versions of these specialists (enemies/outpost/elite/specialists.ts): the same rows, dressed on an Elite body.
import { dressSpecialist, setSpecialistGlow, specialistKitOf } from '../../characters/elite/specialistKit';
import { isEliteId } from '../../enemies/outpost/elite/plan';
import { sermonRings } from '../../enemies/outpost/elite/specialistFx';
import { SPECIAL } from '../../enemies/outpost/elite/specialistPlan';
import { dressStrikeDirector } from '../../enemies/outpost/overtime/troops/airLiaison';
import { dressPanoptic } from '../../enemies/outpost/overtime/troops/optic';
import { attachTwinGear } from '../../enemies/outpost/overtime/troops/linkedPair';
import { ELITE_MOUNT } from '../../vehicles/emplacements/elite';

/** Compact 1-byte troop kind index on the wire (`0..6`). */
export const OT_TROOP_KINDS = [
  'flame',      // 0: Flame Trooper
  'morale',     // 1: Morale Officer
  'optic',      // 2: Optic
  'linked',     // 3: Linked Pair
  'weapons',    // 4: Weapons Team
  'item9',      // 5: Item 9
  'airLiaison', // 6: Air Liaison
] as const;

export type OtTroopKind = (typeof OT_TROOP_KINDS)[number];
export type OtTroopCode = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Compact per-troop state tuple: `[uid, kind, state, a?, b?, c?]`.
 *  - `0` flame: `state` = 0 intact, 1 tanks burst
 *  - `1` morale: `state` = 0 lowered, 1 megaphone raised
 *  - `2` optic: `state` = 0 eye off, 1 eye glow active (40 m through-wall)
 *  - `3` linked: `state` = 0 linked (cyan), 1 berserk (red), 2 dead (dark); `a` = pairId
 *  - `4` weapons: `state` = bit0 role (0 gunner, 1 loader) | bit1 carrying (2 = carrying, 0 = deployed)
 *  - `5` item9: `state` = 5 x 2-bit limb states (leftArm, rightArm, legs, head, core) | (coreOpen<<10) | (shield<<11) | (charge<<12) | (move<<13)
 *  - `6` airLiaison: `state` = 0 idle, 1 designating; when 1, `a, b, c` = quantized beam target (x, y, z)
 */
export type TroopRow =
  | readonly [number, OtTroopCode, number]
  | readonly [number, OtTroopCode, number, number]
  | readonly [number, OtTroopCode, number, number, number, number];

export type OvertimeTroopsEvent =
  | { t: 'ottroop'; op: 'sync'; rows: readonly TroopRow[]; full?: boolean }
  | { t: 'ottroop'; op: 'gone'; uids: readonly number[] }
  | { t: 'ottroop'; op: 'disconnect'; id: number; clean: boolean; at?: readonly [number, number, number]; bonus?: number }
  | { t: 'otgun'; op: 'place'; id: number; pos: readonly [number, number, number]; yaw: number; arc: number; pitchMax: number; elite?: boolean }
  | { t: 'otgun'; op: 'remove'; id: number; destroyed?: boolean }
  | { t: 'otgun'; op: 'state'; id: number; occ: number; yaw: number; pitch: number; firing: boolean }
  | { t: 'otgun'; op: 'seat'; id: number; on: boolean; yaw: number; pitch: number; firing: boolean };

export const OVERTIME_TROOPS_WIRE: import('../pressure').WireClasses<OvertimeTroopsEvent> = {
  ottroop: 'fact',
  otgun: 'fact',
};

const MAX_ROWS = 64;
const POLL_MS = 100;
const GUN_STATE_MS = 66; // ~15 Hz while aiming/firing an emplaced gun
const SEAT_REACH = 4.5;
const LINK_STATES: readonly LinkVisualMode[] = ['linked', 'berserk', 'dead'];
const LIMB_STATES: readonly LimbState[] = ['working', 'damaged', 'destroyed'];
const CLEAN_DISCONNECT_LABEL = 'CLEAN DISCONNECT';
const CLEAN_DISCONNECT_SCORE = 500;
const CLEAN_DISCONNECT_COLOR = '#63f0ff';

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;
const qCoord = (n: number): number => Math.round(n * 4) / 4; // 0.25 m step for Air Liaison beam target

/** Packs Item 9's 5 limb states + coreOpen + shieldActive + charging into one 13-bit integer. */
export function packItem9State(
  limbs: readonly [LimbState, LimbState, LimbState, LimbState, LimbState],
  coreOpen: boolean,
  shieldActive: boolean,
  charging: boolean,
): number {
  let bits = 0;
  for (let i = 0; i < 5; i++) {
    const code = limbs[i] === 'destroyed' ? 2 : limbs[i] === 'damaged' ? 1 : 0;
    bits |= code << (i * 2);
  }
  if (coreOpen) bits |= 1 << 10;
  if (shieldActive) bits |= 1 << 11;
  if (charging) bits |= 1 << 12;
  return bits;
}

/** Unpacks the 13-bit Item 9 wire integer into limb states and subsystem flags. */
export function unpackItem9State(bits: number): {
  limbs: [LimbState, LimbState, LimbState, LimbState, LimbState];
  coreOpen: boolean;
  shieldActive: boolean;
  charging: boolean;
} {
  const limbs: [LimbState, LimbState, LimbState, LimbState, LimbState] = [
    LIMB_STATES[(bits >>> 0) & 3] ?? 'working',
    LIMB_STATES[(bits >>> 2) & 3] ?? 'working',
    LIMB_STATES[(bits >>> 4) & 3] ?? 'working',
    LIMB_STATES[(bits >>> 6) & 3] ?? 'working',
    LIMB_STATES[(bits >>> 8) & 3] ?? 'working',
  ];
  return {
    limbs,
    coreOpen: Boolean(bits & (1 << 10)),
    shieldActive: Boolean(bits & (1 << 11)),
    charging: Boolean(bits & (1 << 12)),
  };
}

function validVec3(raw: unknown): raw is readonly [number, number, number] {
  return Array.isArray(raw) && raw.length === 3
    && raw.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 10_000);
}

const MAX_STATE_BY_KIND: readonly number[] = [1, 1, 1, 2, 3, 0xffff, 1];

function cleanRow(raw: unknown): TroopRow | null {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 6) return null;
  const [uid, kind, state] = raw;
  if (!uint(uid) || uid === 0) return null;
  if (!uint(kind, 6)) return null;
  const k = kind as OtTroopCode;
  if (!uint(state, MAX_STATE_BY_KIND[k]!)) return null;
  if (k === 3) {
    const pair = raw.length >= 4 && uint(raw[3], 100_000) ? raw[3] as number : 0;
    return [uid, k, state, pair];
  }
  if (k === 6 && state === 1) {
    if (raw.length !== 6) return null;
    const a = raw[3], b = raw[4], c = raw[5];
    if (typeof a !== 'number' || typeof b !== 'number' || typeof c !== 'number') return null;
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
    if (Math.abs(a) > 10_000 || Math.abs(b) > 10_000 || Math.abs(c) > 10_000) return null;
    return [uid, k, 1, a, b, c];
  }
  return [uid, k, state];
}

/** Validates an incoming `ottroop` packet from the wire. */
export function cleanOvertimeTroop(raw: unknown): Extract<OvertimeTroopsEvent, { t: 'ottroop' }> | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Extract<OvertimeTroopsEvent, { t: 'ottroop' }>;
  switch (v.op) {
    case 'sync': {
      if (!Array.isArray(v.rows) || v.rows.length > MAX_ROWS) return null;
      const rows: TroopRow[] = [];
      for (const item of v.rows) {
        const cleaned = cleanRow(item);
        if (!cleaned) return null;
        rows.push(cleaned);
      }
      return { t: 'ottroop', op: 'sync', rows, ...(v.full === true ? { full: true } : {}) };
    }
    case 'gone': {
      if (!Array.isArray(v.uids) || v.uids.length > MAX_ROWS) return null;
      if (!v.uids.every(id => uint(id) && id > 0)) return null;
      return { t: 'ottroop', op: 'gone', uids: [...v.uids] };
    }
    case 'disconnect': {
      if (!uint(v.id) || v.id === 0 || typeof v.clean !== 'boolean') return null;
      const at = v.at !== undefined ? (validVec3(v.at) ? [v.at[0], v.at[1], v.at[2]] as const : null) : undefined;
      if (v.at !== undefined && !at) return null;
      let bonus: number | undefined;
      if (v.bonus !== undefined) {
        if (!uint(v.bonus, 100_000)) return null;
        bonus = v.bonus;
      }
      return { t: 'ottroop', op: 'disconnect', id: v.id, clean: v.clean, ...(at ? { at } : {}), ...(bonus !== undefined ? { bonus } : {}) };
    }
    default: return null;
  }
}

/** Validates an incoming `otgun` packet from the wire. */
export function cleanOvertimeGun(raw: unknown): Extract<OvertimeTroopsEvent, { t: 'otgun' }> | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Extract<OvertimeTroopsEvent, { t: 'otgun' }>;
  if (!uint(v.id, 100_000) || v.id === 0) return null;
  switch (v.op) {
    case 'place':
      if (!validVec3(v.pos) || typeof v.yaw !== 'number' || !Number.isFinite(v.yaw) || Math.abs(v.yaw) > 20) return null;
      if (!finite(v.arc, Math.PI + 0.1) || !finite(v.pitchMax, Math.PI * 0.5)) return null;
      return { t: 'otgun', op: 'place', id: v.id, pos: [v.pos[0], v.pos[1], v.pos[2]], yaw: v.yaw, arc: v.arc, pitchMax: v.pitchMax, ...(v.elite === true ? { elite: true } : {}) };
    case 'remove':
      return { t: 'otgun', op: 'remove', id: v.id, ...(v.destroyed === true ? { destroyed: true } : {}) };
    case 'state':
      if (!Number.isInteger(v.occ) || v.occ < -1 || v.occ > 16) return null;
      if (typeof v.yaw !== 'number' || !Number.isFinite(v.yaw) || Math.abs(v.yaw) > 20) return null;
      if (typeof v.pitch !== 'number' || !Number.isFinite(v.pitch) || Math.abs(v.pitch) > Math.PI * 0.5) return null;
      if (typeof v.firing !== 'boolean') return null;
      return { t: 'otgun', op: 'state', id: v.id, occ: v.occ, yaw: v.yaw, pitch: v.pitch, firing: v.firing };
    case 'seat':
      if (typeof v.on !== 'boolean' || typeof v.firing !== 'boolean') return null;
      if (typeof v.yaw !== 'number' || !Number.isFinite(v.yaw) || Math.abs(v.yaw) > 20) return null;
      if (typeof v.pitch !== 'number' || !Number.isFinite(v.pitch) || Math.abs(v.pitch) > Math.PI * 0.5) return null;
      return { t: 'otgun', op: 'seat', id: v.id, on: v.on, yaw: v.yaw, pitch: v.pitch, firing: v.firing };
    default: return null;
  }
}

interface GuestTroopRecord {
  uid: number;
  kind: OtTroopCode;
  state: number;
  pairId: number;
  target: { x: number; y: number; z: number } | null;
  dressedOn: Enemy | null;
  opticVisuals?: OpticVisuals;
  linkedRig?: LinkedGearRig;
  item9Rig?: Item9VisualRig;
  item9State?: Item9State;
  liaisonParts?: AirLiaisonParts;
  /** The replica is an Elite (his rows are dressed as the Elite specialist's), and the state last shown on him. */
  elite?: boolean;
  shown?: number;
}

interface HostGunRecord {
  id: number;
  gun: Emplacement;
  lastKey: string;
  lastSentAt: number;
  remoteOwner: string | null;
  remoteSentinel: object | null;
}

interface GuestGunRecord {
  id: number;
  gun: Emplacement;
  sentinel: object;
  localMounted: boolean;
  lastSeatSentAt: number;
  lastSeatKey: string;
}

const _aimPoint = new THREE.Vector3();
const _floatPos = new THREE.Vector3();

function aimPointFromAngles(pivot: THREE.Vector3, yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
  const cosP = Math.cos(pitch);
  return out.set(
    pivot.x - Math.sin(yaw) * cosP * 30,
    pivot.y + Math.sin(pitch) * 30,
    pivot.z - Math.cos(yaw) * cosP * 30,
  );
}

function rowKey(row: TroopRow): string {
  return row.join(',');
}

export class OvertimeTroops implements WorldModule {
  // Host state
  private readonly hostRows = new Map<number, { row: TroopRow; key: string }>();
  private readonly hostGuns = new Map<number, HostGunRecord>();
  private pollAt = 0;

  // Guest state (exposed read-only via getters for unit tests & browser proofs)
  private readonly guestTroops = new Map<number, GuestTroopRecord>();
  private readonly guestGuns = new Map<number, GuestGunRecord>();
  /** Guest: the Elite Preacher's sermons. */
  private readonly rings = sermonRings();
  /** Diagnostic counters for unit tests & browser proofs. */
  readonly stats = {
    rowsSent: 0,
    rowsReceived: 0,
    disconnectsReceived: 0,
    gunsPlaced: 0,
    gunSeatsGranted: 0,
  };

  constructor(
    private readonly w: WorldContext,
    private readonly replicas: Replicas,
    private readonly targeting: Targeting,
  ) {
    if (w.hosting) {
      // Forward Linked Pair clean disconnect bonuses immediately so guests see the banner + popup.
      w.listen('overtime:disconnect', ev => {
        if (!ev.clean) return;
        const e = this.findHostEnemy(ev.id);
        const pos = e?.center;
        w.send({
          t: 'ottroop',
          op: 'disconnect',
          id: ev.id,
          clean: true,
          ...(pos ? { at: [r2(pos.x), r2(pos.y), r2(pos.z)] as const } : {}),
          bonus: CLEAN_DISCONNECT_SCORE,
        });
      });
      // Immediately send Flame Trooper tank-burst state if the burst killed him on the same tick.
      w.listen('enemy:killed', ev => {
        const e = ev.enemy as Enemy | undefined;
        if (!e) return;
        const prev = this.hostRows.get(e.uid);
        if (prev && prev.row[1] === 0 && e.tankBlown && prev.row[2] !== 1) {
          const burstRow: TroopRow = [e.uid, 0, 1];
          this.hostRows.set(e.uid, { row: burstRow, key: rowKey(burstRow) });
          w.send({ t: 'ottroop', op: 'sync', rows: [burstRow] });
          this.stats.rowsSent++;
        }
      });
      // Handle guest pressing `E` to man/aim/fire/leave an emplaced Weapons Team gun.
      w.router.host('otgun', (raw, from) => {
        const ev = cleanOvertimeGun(raw);
        if (!ev || ev.op !== 'seat') return;
        this.hostHandleSeat(ev, from);
      });
    } else {
      w.router.guest('ottroop', raw => {
        const ev = cleanOvertimeTroop(raw);
        if (!ev) return;
        this.guestHandleTroop(ev);
      });
      w.router.guest('otgun', raw => {
        const ev = cleanOvertimeGun(raw);
        if (!ev || ev.op === 'seat') return;
        this.guestHandleGun(ev);
      });
    }
  }

  /** Guest: read-only map of replicated Overtime troops currently tracked on this client (for tests/proofs). */
  get troops(): ReadonlyMap<number, {
    readonly uid: number;
    readonly kind: OtTroopKind;
    readonly code: OtTroopCode;
    readonly state: number;
    readonly pairId: number;
    readonly target: { x: number; y: number; z: number } | null;
    readonly dressed: boolean;
    readonly eyeGlowVisible: boolean;
    readonly beamVisible: boolean;
    readonly item9Limbs: readonly LimbState[] | null;
    readonly item9CoreOpen: boolean;
    readonly item9ShieldActive: boolean;
  }> {
    const out = new Map<number, {
      readonly uid: number;
      readonly kind: OtTroopKind;
      readonly code: OtTroopCode;
      readonly state: number;
      readonly pairId: number;
      readonly target: { x: number; y: number; z: number } | null;
      readonly dressed: boolean;
      readonly eyeGlowVisible: boolean;
      readonly beamVisible: boolean;
      readonly item9Limbs: readonly LimbState[] | null;
      readonly item9CoreOpen: boolean;
      readonly item9ShieldActive: boolean;
    }>();
    for (const [uid, rec] of this.guestTroops) {
      out.set(uid, {
        uid,
        kind: OT_TROOP_KINDS[rec.kind],
        code: rec.kind,
        state: rec.state,
        pairId: rec.pairId,
        target: rec.target,
        dressed: rec.dressedOn !== null,
        eyeGlowVisible: Boolean(rec.opticVisuals?.eyeGlow.visible),
        beamVisible: Boolean(rec.liaisonParts?.beamGroup.visible),
        item9Limbs: rec.item9State ? ITEM9_PARTS.map(p => rec.item9State!.parts[p].state) : null,
        item9CoreOpen: Boolean(rec.item9State?.coreOpen),
        item9ShieldActive: Boolean(rec.item9State && rec.item9State.shieldActive > 0),
      });
    }
    return out;
  }

  /** Guest: currently replicated Weapons Team emplaced guns by host gun id (for tests/proofs). */
  get guns(): ReadonlyMap<number, Emplacement> {
    const out = new Map<number, Emplacement>();
    for (const [id, rec] of this.guestGuns) out.set(id, rec.gun);
    return out;
  }

  /** Host: catch up a joining/reconnecting guest with all active Overtime troops and deployed Weapons Team guns. */
  catchUp(peerId: string): void {
    if (!this.w.hosting) return;
    this.pollHostTroops(false);
    if (this.hostRows.size > 0) {
      const rows = [...this.hostRows.values()].map(v => v.row);
      this.w.send({ t: 'ottroop', op: 'sync', rows, full: true }, peerId);
    }
    for (const rec of this.hostGuns.values()) {
      if (rec.gun.destroyed) continue;
      const p = rec.gun.spec.pos;
      this.w.send({
        t: 'otgun',
        op: 'place',
        id: rec.id,
        pos: [r2(p.x), r2(p.y), r2(p.z)],
        yaw: r2(rec.gun.spec.yaw),
        arc: r2(rec.gun.spec.arc),
        pitchMax: r2(rec.gun.spec.pitchMax ?? 0.45),
        ...(rec.gun.spec.mount?.elite ? { elite: true } : {}),
      }, peerId);
      this.w.send(this.gunStateEvent(rec), peerId);
    }
  }

  lostSeat(id: string): void {
    if (!this.w.hosting) return;
    for (const rec of this.hostGuns.values()) {
      if (rec.remoteOwner === id && rec.remoteSentinel) {
        rec.gun.vacate(rec.remoteSentinel);
        rec.remoteOwner = null;
        rec.remoteSentinel = null;
      }
    }
  }

  update(now: number): void {
    if (this.w.hosting) {
      if (now >= this.pollAt) {
        this.pollAt = now + POLL_MS;
        this.pollHostTroops(true);
      }
      this.pollHostGuns(now);
    } else {
      this.pollGuestGunSeats(now);
    }
  }

  /** Guest: per-frame visual animation for all dressed Overtime troop replicas (called from `CoopWorld.updateGuests`). */
  animate(dt: number): void {
    if (this.w.hosting) return;
    this.rings.update(dt);
    if (this.guestTroops.size === 0) return;
    const ctx = this.w.ctx;
    const elapsed = ctx.time?.elapsed ?? 0;
    const camPos = (ctx.camera as unknown as { cam?: { position?: THREE.Vector3 } } | undefined)?.cam?.position
      ?? ctx.player?.eye ?? ctx.player?.position;

    for (const rec of this.guestTroops.values()) {
      const e = this.replicas.enemy(rec.uid);
      if (!e || !e.alive) {
        // Hide live-only world beams & optic eye glows once the replica dies or despawns.
        if (rec.opticVisuals) syncOpticGlow(rec.opticVisuals, false, camPos);
        if (rec.liaisonParts) syncAirLiaisonBeam(rec.liaisonParts, false, null, ctx);
        // An Elite specialist's own lights go out with him.
        if (rec.elite && rec.dressedOn?.uid === rec.uid) {
          const kit = specialistKitOf(rec.dressedOn.char);
          if (kit) setSpecialistGlow(kit, 0);
        }
        if (rec.linkedRig) applyLinkedRigVisual(rec.linkedRig, 'dead', 0);
        if (rec.item9Rig && rec.item9State) {
          rec.item9State.alive = false;
          rec.item9State.shieldActive = 0;
          syncItem9Visuals(rec.item9Rig, rec.item9State, elapsed, dt);
        }
        continue;
      }

      if (rec.dressedOn !== e) this.dressReplica(rec, e);

      switch (rec.kind) {
        case 0: // Flame Trooper
          setFlameTrooperTanksVisible(e.char, rec.state === 0);
          break;
        case 1: // Morale Officer, or the Elite Preacher
          if (rec.elite) this.preach(rec, e, elapsed);
          else setMegaphoneRaise(e.char, rec.state === 1, dt, elapsed);
          break;
        case 2: // Optic — 40 m through-wall white eye glow synced on guest
          if (rec.opticVisuals && camPos) {
            syncOpticGlow(rec.opticVisuals, rec.state === 1 && e.alive, camPos);
          }
          if (rec.elite) {
            const kit = specialistKitOf(e.char);
            if (kit) setSpecialistGlow(kit, 1.1 + Math.max(0, Math.sin(elapsed * 5)) * 0.9);
          }
          break;
        case 3: // Linked Pair — synchronized cyan/berserk-red/dead neck strip pulse
          if (rec.linkedRig) {
            const mode = LINK_STATES[rec.state] ?? 'linked';
            const hz = mode === 'berserk' ? BERSERK_PULSE_HZ : LINKED_PULSE_HZ;
            applyLinkedRigVisual(rec.linkedRig, mode, elapsed * hz);
            if (rec.elite && mode === 'berserk' && rec.shown !== 1) {
              ctx.audio?.play?.('vox_scream', { position: e.center, pitch: 0.55, volume: 1 });
              ctx.hud?.feed?.('NEURAL TWIN IN FRENZY', '#ff3a28');
            }
            rec.shown = rec.state;
          }
          break;
        case 5: // Item 9 — 5 independent limb light states, back shutters, pulse shield, cannon charge, crawl
          if (rec.item9Rig && rec.item9State) {
            if (rec.item9State.parts.legs.state === 'destroyed') {
              e.maim.legs = 0;
              e.center.y = e.position.y + 0.45;
            }
            poseItem9(e.char, rec.item9State, (rec.state >>> 13) & 7);
            syncItem9Visuals(rec.item9Rig, rec.item9State, elapsed, dt);
          }
          break;
        case 6: // Air Liaison — crisp red designator beam
          if (rec.liaisonParts) {
            syncAirLiaisonBeam(rec.liaisonParts, rec.state === 1, rec.target, ctx);
          }
          break;
      }
    }
  }

  /** Guest: the Elite Preacher's horns flare while he preaches, and each sermon runs its ring out across the floor. */
  private preach(rec: GuestTroopRecord, e: Enemy, elapsed: number): void {
    const speaking = rec.state === 1;
    const kit = specialistKitOf(e.char);
    if (kit) setSpecialistGlow(kit, speaking ? 2.1 + Math.sin(elapsed * 17) * 0.9 : 1);
    if (speaking && rec.shown !== 1) {
      this.rings.start(this.w.ctx, e.position, SPECIAL.preacher.aura);
      this.w.ctx.audio?.play?.('stomp_sub', { position: e.center, volume: 0.8, pitch: 0.8 });
    }
    rec.shown = rec.state;
  }

  dispose(): void {
    this.rings.clear();
    this.hostRows.clear();
    for (const rec of this.hostGuns.values()) {
      if (rec.remoteSentinel) rec.gun.vacate(rec.remoteSentinel);
    }
    this.hostGuns.clear();
    for (const rec of this.guestTroops.values()) {
      if (rec.liaisonParts) syncAirLiaisonBeam(rec.liaisonParts, false, null, this.w.ctx);
    }
    this.guestTroops.clear();
    const emplacements = this.getEmplacements();
    for (const rec of this.guestGuns.values()) {
      if (emplacements) emplacements.remove(rec.gun);
      else rec.gun.dispose();
    }
    this.guestGuns.clear();
  }

  // ---- Host polling ---------------------------------------------------------------------------------------

  private collectHostRows(): Map<number, TroopRow> {
    const out = new Map<number, TroopRow>();
    const manager = this.w.ctx.enemies as EnemyManager | undefined;
    const outpost = manager?.outpost;
    const now = this.w.ctx.time?.elapsed ?? 0;

    // 0: Flame Trooper
    for (const f of snapshotFlameTroopers()) {
      out.set(f.uid, [f.uid, 0, f.tanksBurst ? 1 : 0]);
    }
    // 1: Morale Officer
    if (outpost?.moraleOfficers) {
      for (const m of outpost.moraleOfficers.snapshot(now)) {
        out.set(m.uid, [m.uid, 1, m.raised ? 1 : 0]);
      }
    }
    // 2: Optic (Outpost + standalone Test Range optics)
    if (outpost?.optic) {
      for (const o of outpost.optic.snapshot()) {
        out.set(o.uid, [o.uid, 2, o.eyeGlow ? 1 : 0]);
      }
    }
    for (const o of snapshotStandaloneOptics()) {
      if (!out.has(o.uid)) out.set(o.uid, [o.uid, 2, o.eyeGlow ? 1 : 0]);
    }
    // 3: Linked Pair
    if (manager?.linkedPairs) {
      for (const l of manager.linkedPairs.snapshot()) {
        const code = l.mode === 'berserk' ? 1 : l.mode === 'dead' ? 2 : 0;
        out.set(l.uid, [l.uid, 3, code, l.pairId]);
      }
    }
    // 4: Weapons Team
    if (outpost?.weaponsTeam) {
      for (const wt of outpost.weaponsTeam.snapshotCrew()) {
        const state = (wt.role === 'loader' ? 1 : 0) | (wt.carrying ? 2 : 0);
        out.set(wt.uid, [wt.uid, 4, state]);
      }
    }
    // 5: Item 9
    if (manager?.item9) {
      for (const it of manager.item9.snapshot()) {
        const bits = packItem9State(it.limbs, it.coreOpen, it.shieldActive, it.charging);
        out.set(it.uid, [it.uid, 5, bits | (it.move << 13)]);
      }
    }
    // 6: Air Liaison
    for (const al of snapshotAirLiaisons()) {
      if (al.designating && al.target) {
        out.set(al.uid, [al.uid, 6, 1, qCoord(al.target.x), qCoord(al.target.y), qCoord(al.target.z)]);
      } else {
        out.set(al.uid, [al.uid, 6, 0]);
      }
    }
    return out;
  }

  private pollHostTroops(broadcast: boolean): void {
    const next = this.collectHostRows();
    const changed: TroopRow[] = [];
    const gone: number[] = [];

    for (const [uid, row] of next) {
      const key = rowKey(row);
      const prev = this.hostRows.get(uid);
      if (!prev || prev.key !== key) {
        this.hostRows.set(uid, { row, key });
        changed.push(row);
      }
    }
    for (const uid of this.hostRows.keys()) {
      if (!next.has(uid)) {
        this.hostRows.delete(uid);
        gone.push(uid);
      }
    }

    if (!broadcast) return;
    if (changed.length > 0) {
      for (let i = 0; i < changed.length; i += MAX_ROWS) {
        const slice = changed.slice(i, i + MAX_ROWS);
        this.w.send({ t: 'ottroop', op: 'sync', rows: slice });
        this.stats.rowsSent += slice.length;
      }
    }
    if (gone.length > 0) {
      for (let i = 0; i < gone.length; i += MAX_ROWS) {
        this.w.send({ t: 'ottroop', op: 'gone', uids: gone.slice(i, i + MAX_ROWS) });
      }
    }
  }

  private pollHostGuns(now: number): void {
    const wt = (this.w.ctx.enemies as EnemyManager | undefined)?.outpost?.weaponsTeam;
    if (!wt) return;
    const live = new Set<number>();

    for (const dep of wt.allDeployedGuns) {
      live.add(dep.id);
      let rec = this.hostGuns.get(dep.id);
      if (!rec) {
        if (dep.gun.destroyed) continue;
        rec = { id: dep.id, gun: dep.gun, lastKey: '', lastSentAt: 0, remoteOwner: null, remoteSentinel: null };
        this.hostGuns.set(dep.id, rec);
        const p = dep.gun.spec.pos;
        this.w.send({
          t: 'otgun',
          op: 'place',
          id: dep.id,
          pos: [r2(p.x), r2(p.y), r2(p.z)],
          yaw: r2(dep.gun.spec.yaw),
          arc: r2(dep.gun.spec.arc),
          pitchMax: r2(dep.gun.spec.pitchMax ?? 0.45),
          ...(dep.gun.spec.mount?.elite ? { elite: true } : {}),
        });
        this.stats.gunsPlaced++;
      }

      if (dep.gun.destroyed) {
        this.w.send({ t: 'otgun', op: 'remove', id: dep.id, destroyed: true });
        this.hostGuns.delete(dep.id);
        continue;
      }

      // If remote guest died, release their seat cleanly.
      if (rec.remoteOwner && rec.remoteSentinel) {
        const life = this.w.life(rec.remoteOwner);
        if (!life || life.down) {
          rec.gun.vacate(rec.remoteSentinel);
          rec.remoteOwner = null;
          rec.remoteSentinel = null;
        }
      }

      const ev = this.gunStateEvent(rec);
      const key = `${ev.occ},${ev.yaw},${ev.pitch},${ev.firing ? 1 : 0}`;
      const occChanged = rec.lastKey === '' || Number(rec.lastKey.split(',')[0]) !== ev.occ;
      if (key !== rec.lastKey && (occChanged || now - rec.lastSentAt >= GUN_STATE_MS)) {
        rec.lastKey = key;
        rec.lastSentAt = now;
        this.w.send(ev);
      }
    }

    for (const [id, rec] of this.hostGuns) {
      if (!live.has(id)) {
        if (rec.remoteSentinel) rec.gun.vacate(rec.remoteSentinel);
        this.w.send({ t: 'otgun', op: 'remove', id, destroyed: rec.gun.destroyed });
        this.hostGuns.delete(id);
      }
    }
  }

  private gunStateEvent(rec: HostGunRecord): Extract<OvertimeTroopsEvent, { op: 'state' }> {
    const gun = rec.gun;
    let occ = 0;
    if (gun.occupant === 'player') {
      occ = 1; // host player (slot 0 -> occ 1)
    } else if (rec.remoteOwner && gun.occupant === rec.remoteSentinel) {
      const slot = this.w.session.lobby.players.find(p => p.id === rec.remoteOwner)?.slot ?? 1;
      occ = slot + 1;
    } else if (gun.occupant !== null) {
      occ = -1; // hostile Weapons Team crew
    }
    return {
      t: 'otgun',
      op: 'state',
      id: rec.id,
      occ,
      yaw: r2(gun.aimYaw),
      pitch: r2(gun.aimPitch),
      firing: gun.shooting,
    };
  }

  private hostHandleSeat(ev: Extract<OvertimeTroopsEvent, { op: 'seat' }>, from: string): void {
    const rec = this.hostGuns.get(ev.id);
    if (!rec || rec.gun.destroyed) return;
    const gun = rec.gun;

    if (!ev.on) {
      if (rec.remoteOwner === from && rec.remoteSentinel) {
        gun.vacate(rec.remoteSentinel);
        rec.remoteOwner = null;
        rec.remoteSentinel = null;
      }
      return;
    }

    const life = this.w.life(from);
    if (!life || life.down) return;

    if (rec.remoteOwner !== from) {
      // Only unoccupied guns can be manned by a guest (matches `E` prompt rules).
      if (gun.occupant !== null) return;
      const guestPlayer = this.targeting.players().find(p => p.id === from)?.player;
      if (guestPlayer && guestPlayer.position.distanceTo(gun.standAt) > SEAT_REACH) return;
      const sentinel = { coopGuest: from };
      if (!gun.occupy(sentinel, false)) return;
      gun.remote = true;
      rec.remoteOwner = from;
      rec.remoteSentinel = sentinel;
      this.stats.gunSeatsGranted++;
    }

    aimPointFromAngles(gun.pivot, ev.yaw, ev.pitch, _aimPoint);
    gun.aimAt(_aimPoint);
    gun.trigger(ev.firing);
  }

  // ---- Guest handling -------------------------------------------------------------------------------------

  private guestHandleTroop(ev: Extract<OvertimeTroopsEvent, { t: 'ottroop' }>): void {
    if (ev.op === 'disconnect') {
      this.stats.disconnectsReceived++;
      const bonus = ev.bonus ?? CLEAN_DISCONNECT_SCORE;
      this.w.ctx.events.emit('overtime:disconnect', { id: ev.id, clean: ev.clean });
      if (ev.clean) {
        const msg = `${CLEAN_DISCONNECT_LABEL} +${bonus}`;
        this.w.ctx.hud?.feed?.(msg, CLEAN_DISCONNECT_COLOR);
        if (ev.at) {
          _floatPos.set(ev.at[0], ev.at[1], ev.at[2]);
          this.w.ctx.hud?.floatText?.(_floatPos, msg, CLEAN_DISCONNECT_COLOR);
        }
        this.w.ctx.audio?.play?.('style_bonus');
      }
      return;
    }

    if (ev.op === 'gone') {
      for (const uid of ev.uids) {
        const rec = this.guestTroops.get(uid);
        if (rec) {
          if (rec.liaisonParts) syncAirLiaisonBeam(rec.liaisonParts, false, null, this.w.ctx);
          if (rec.opticVisuals) rec.opticVisuals.eyeGlow.visible = false;
          this.guestTroops.delete(uid);
        }
      }
      return;
    }

    // op === 'sync'
    if (ev.full) {
      const keep = new Set(ev.rows.map(r => r[0]));
      for (const [uid, rec] of this.guestTroops) {
        if (!keep.has(uid)) {
          if (rec.liaisonParts) syncAirLiaisonBeam(rec.liaisonParts, false, null, this.w.ctx);
          this.guestTroops.delete(uid);
        }
      }
    }

    for (const row of ev.rows) {
      this.stats.rowsReceived++;
      const uid = row[0];
      const kind = row[1];
      const state = row[2];
      const pairId = kind === 3 && row.length >= 4 ? (row[3] as number) : 0;
      const target = kind === 6 && state === 1 && row.length === 6
        ? { x: row[3] as number, y: row[4] as number, z: row[5] as number }
        : null;

      let rec = this.guestTroops.get(uid);
      if (!rec || rec.kind !== kind) {
        rec = { uid, kind, state, pairId, target, dressedOn: null };
        this.guestTroops.set(uid, rec);
      } else {
        rec.state = state;
        rec.pairId = pairId;
        rec.target = target;
      }

      // Apply immediately if replica (or kept corpse for Flame Trooper tank burst) is present; otherwise defer via `whenSeen`.
      const live = this.replicas.enemy(uid);
      if (live) {
        this.applyGuestRecord(rec, live);
      } else {
        // Flame Trooper tank-burst corpse update: hide tanks even after death!
        if (kind === 0 && state === 1) {
          const corpse = this.replicas.body(uid);
          if (corpse) setFlameTrooperTanksVisible(corpse.char, false);
        }
        const capturedUid = uid;
        this.replicas.whenSeen(uid, enemy => {
          const current = this.guestTroops.get(capturedUid);
          if (current && enemy.uid === capturedUid) this.applyGuestRecord(current, enemy);
        });
      }
    }
  }

  private dressReplica(rec: GuestTroopRecord, e: Enemy): void {
    const ctx = this.w.ctx;
    rec.dressedOn = e;
    rec.elite = isEliteId(e.id);
    rec.shown = undefined;
    if (rec.elite && this.dressEliteReplica(rec, e)) return;
    switch (rec.kind) {
      case 0: // Flame Trooper
        dressFlameTrooperReplica(e, ctx);
        setFlameTrooperTanksVisible(e.char, rec.state === 0);
        break;
      case 1: // Morale Officer
        dressMoraleOfficer(e, ctx);
        setMegaphoneRaise(e.char, rec.state === 1, 0, ctx.time?.elapsed ?? 0);
        break;
      case 2: // Optic
        rec.opticVisuals = dressOptic(e, ctx);
        break;
      case 3: // Linked Pair
        swapEnemyArchetype(e, ctx, 'ot_linked', { clearPlates: true });
        rec.linkedRig = attachLinkedGear(e.char);
        break;
      case 4: { // Weapons Team
        const role: WeaponsTeamRole = (rec.state & 1) ? 'loader' : 'gunner';
        const carrying = Boolean(rec.state & 2);
        dressWeaponsTeamMember(e, role, ctx, carrying);
        break;
      }
      case 5: // Item 9
        swapEnemyArchetype(e, ctx, 'ot_item9', { clearPlates: true });
        rec.item9Rig = buildItem9Body(e.char, ctx);
        rec.item9State = createItem9State();
        break;
      case 6: // Air Liaison
        rec.liaisonParts = dressAirLiaisonChar(e.char, ctx);
        break;
    }
  }

  /** An Elite replica wears the Elite specialist's add-ons, never the Garrison troop's body. */
  private dressEliteReplica(rec: GuestTroopRecord, e: Enemy): boolean {
    const ctx = this.w.ctx;
    switch (rec.kind) {
      case 1: dressSpecialist(ctx, e.char, 'preacher'); return true;
      case 2: rec.opticVisuals = dressPanoptic(e, ctx); return true;
      case 3: rec.linkedRig = attachTwinGear(e.char, ctx); return true;
      case 4: dressEliteCrew(e, (rec.state & 1) ? 'loader' : 'gunner', ctx, Boolean(rec.state & 2)); return true;
      case 6: rec.liaisonParts = dressStrikeDirector(e.char, ctx).parts; return true;
      default: return false;
    }
  }

  private applyGuestRecord(rec: GuestTroopRecord, e: Enemy): void {
    if (rec.dressedOn !== e) this.dressReplica(rec, e);
    const ctx = this.w.ctx;
    const elapsed = ctx.time?.elapsed ?? 0;

    if (rec.elite && rec.kind === 1) {
      this.preach(rec, e, elapsed);
      return;
    }
    if (rec.elite && rec.kind === 4) {
      dressEliteCrew(e, (rec.state & 1) ? 'loader' : 'gunner', ctx, Boolean(rec.state & 2));
      return;
    }

    switch (rec.kind) {
      case 0:
        setFlameTrooperTanksVisible(e.char, rec.state === 0);
        break;
      case 1:
        setMegaphoneRaise(e.char, rec.state === 1, 0.016, elapsed);
        break;
      case 2:
        if (rec.opticVisuals) {
          const camPos = (ctx.camera as unknown as { cam?: { position?: THREE.Vector3 } } | undefined)?.cam?.position
            ?? ctx.player?.eye ?? ctx.player?.position;
          if (camPos) syncOpticGlow(rec.opticVisuals, rec.state === 1 && e.alive, camPos);
        }
        break;
      case 3:
        if (rec.linkedRig) {
          const mode = LINK_STATES[rec.state] ?? 'linked';
          const hz = mode === 'berserk' ? BERSERK_PULSE_HZ : LINKED_PULSE_HZ;
          applyLinkedRigVisual(rec.linkedRig, mode, elapsed * hz);
        }
        break;
      case 4: {
        const role: WeaponsTeamRole = (rec.state & 1) ? 'loader' : 'gunner';
        const carrying = Boolean(rec.state & 2);
        dressWeaponsTeamMember(e, role, ctx, carrying);
        break;
      }
      case 5: {
        if (!rec.item9Rig || !rec.item9State) break;
        const unpacked = unpackItem9State(rec.state);
        for (let i = 0; i < ITEM9_PARTS.length; i++) {
          const part = ITEM9_PARTS[i]!;
          const nextSt = unpacked.limbs[i]!;
          const cur = rec.item9State.parts[part];
          if (cur.state !== nextSt) {
            cur.state = nextSt;
            cur.hp = nextSt === 'destroyed' ? 0 : nextSt === 'damaged' ? Math.round(cur.maxHp * 0.4) : cur.maxHp;
            ctx.events.emit('overtime:limb', { id: rec.uid, part, state: nextSt });
          }
        }
        rec.item9State.coreOpen = unpacked.coreOpen;
        rec.item9State.shieldActive = unpacked.shieldActive ? 1.5 : 0;
        rec.item9Rig.chargeVisual = unpacked.charging ? 0.85 : 0;
        if (rec.item9State.parts.legs.state === 'destroyed') {
          e.maim.legs = 0;
          e.center.y = e.position.y + 0.45;
        }
        syncItem9Visuals(rec.item9Rig, rec.item9State, elapsed, 0.016);
        break;
      }
      case 6:
        if (rec.liaisonParts) {
          syncAirLiaisonBeam(rec.liaisonParts, rec.state === 1, rec.target, ctx);
        }
        break;
    }
  }

  private guestHandleGun(ev: Extract<OvertimeTroopsEvent, { t: 'otgun' }>): void {
    const emplacements = this.getEmplacements();
    if (!emplacements) return;

    if (ev.op === 'place') {
      if (this.guestGuns.has(ev.id)) return;
      const gun = emplacements.place({
        pos: new THREE.Vector3(ev.pos[0], ev.pos[1], ev.pos[2]),
        yaw: ev.yaw,
        arc: ev.arc,
        level: 1,
        pitchMax: ev.pitchMax,
        ...(ev.elite ? { mount: ELITE_MOUNT } : {}),
      });
      this.guestGuns.set(ev.id, {
        id: ev.id,
        gun,
        sentinel: { otGun: ev.id },
        localMounted: false,
        lastSeatSentAt: 0,
        lastSeatKey: '',
      });
      this.stats.gunsPlaced++;
      return;
    }

    const rec = this.guestGuns.get(ev.id);
    if (!rec) return;

    if (ev.op === 'remove') {
      if (ev.destroyed && !rec.gun.destroyed) rec.gun.destroy('coop');
      else emplacements.remove(rec.gun);
      this.guestGuns.delete(ev.id);
      return;
    }

    if (ev.op === 'state') {
      const gun = rec.gun;
      if (gun.destroyed) return;
      const mySlot = this.w.session.lobby.me?.slot ?? 1;
      const myOcc = mySlot + 1;

      // Local guest currently mans this gun: keep control unless host explicitly assigned it to someone else.
      if (gun.occupant === 'player') {
        if (ev.occ !== 0 && ev.occ !== myOcc) {
          // Another player or enemy owns it on host -> yield cleanly.
          (gun as unknown as { seat?: { leave?: (q?: boolean) => void } }).seat?.leave?.(true);
        } else {
          return;
        }
      }

      if (ev.occ === 0 || ev.occ === myOcc) {
        if (gun.occupant === rec.sentinel) gun.vacate(rec.sentinel);
        return;
      }

      const hostile = ev.occ === -1;
      if (gun.occupant !== rec.sentinel) {
        if (gun.occupant !== null && gun.occupant !== 'player') gun.vacate(gun.occupant);
        gun.occupy(rec.sentinel, hostile);
      }
      gun.hostile = hostile;
      gun.remote = true;
      aimPointFromAngles(gun.pivot, ev.yaw, ev.pitch, _aimPoint);
      gun.aimAt(_aimPoint);
      gun.trigger(ev.firing);
    }
  }

  private pollGuestGunSeats(now: number): void {
    for (const rec of this.guestGuns.values()) {
      const gun = rec.gun;
      const mounted = !gun.destroyed && gun.occupant === 'player';
      if (mounted) {
        const yaw = r2(gun.aimYaw);
        const pitch = r2(gun.aimPitch);
        const firing = gun.shooting;
        const key = `${yaw},${pitch},${firing ? 1 : 0}`;
        const changed = !rec.localMounted || key !== rec.lastSeatKey;
        if (changed && (!rec.localMounted || now - rec.lastSeatSentAt >= GUN_STATE_MS)) {
          rec.localMounted = true;
          rec.lastSeatKey = key;
          rec.lastSeatSentAt = now;
          this.w.send({ t: 'otgun', op: 'seat', id: rec.id, on: true, yaw, pitch, firing });
        }
      } else if (rec.localMounted) {
        rec.localMounted = false;
        rec.lastSeatKey = '';
        this.w.send({ t: 'otgun', op: 'seat', id: rec.id, on: false, yaw: r1(gun.aimYaw), pitch: r1(gun.aimPitch), firing: false });
      }
    }
  }

  private getEmplacements(): Emplacements | null {
    const prog = this.w.ctx.progression as unknown as { callInsManager?: CallInManager } | undefined;
    return prog?.callInsManager?.emplacements ?? null;
  }

  private findHostEnemy(uid: number): Enemy | undefined {
    const list = (this.w.ctx.enemies as EnemyManager | undefined)?.alive;
    if (!list) return undefined;
    for (let i = 0; i < list.length; i++) {
      if (list[i]!.uid === uid) return list[i]!;
    }
    return undefined;
  }
}
