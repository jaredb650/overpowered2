/**
 * Stage 4N — Co-op replication for Overtime Bosses (Captured Frame + W.O. Rook, and The Provost Marshal).
 *
 * Host is authoritative for boss AI, HP, 6 breakable Captured Frame parts, W.O. Rook climb-out, Provost Marshal's
 * 3-segment kit/drones, and Cuffs/Snatch. Guests render exact synced visual mirrors within <= 1 m pose and <= 0.3 s
 * part breaks, forward part/hull hits via `otframehit`, sync cuffed duration within <= 0.2 s, and can free a cuffed
 * teammate immediately by shooting the tether line or snatch drone (`otprovost` `cutline`).
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../../enemies/outpost/overtime/models';
import type { Ctx, ExplosionKind } from '../../core/contracts';
import type { BossSegmentState } from '../../core/gameplay';
import type { Enemy } from '../../enemies/Enemy';
import type { VehicleSystem } from '../../enemies/vehicles';
import {
  CapturedFrame,
  dressWarrantOfficerRook,
  peekStandaloneFrameController,
  type CapturedFrameController,
  type CapturedHitZoneId,
  type RemoteFrameState,
} from '../../enemies/outpost/overtime/bosses/capturedFrame';
import { poseProvost } from '../../enemies/outpost/overtime/combatPose';
import {
  createProvostDroneAirframe,
  dressMpDetailChar,
  positionBeam,
  rayToPointDistance,
  rayToSegmentDistance,
  syncProvostBody,
  setProvostCrackle,
  setProvostLauncherBroken,
  type ProvostMarshalManager,
  type ProvostNetSnapshot,
  type ProvostVisualRig,
} from '../../enemies/outpost/overtime/bosses/provostMarshal';
import type { Airframe } from '../../progression/callins/airframe';
import type { OvertimeBossHud } from '../../ui/state';
import { WEAPONS } from '../../weapons/data';
import type { WorldContext, WorldModule } from './context';
import type { Replicas } from './replicas';
import { validVec, type Vec } from './wire';

const FRAME_PARTS_SET: ReadonlySet<string> = new Set<CapturedHitZoneId>([
  'hull', 'missilePod', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'canopy',
]);
const PROVOST_SEG_LABELS = ['CAUTION', 'ARREST', 'SENTENCE'] as const;

export type OvertimeBossesEvent =
  | { t: 'otframe'; list: RemoteFrameState[] }
  | { t: 'otframehit'; id: number; part: CapturedHitZoneId; p: Vec; dmg: number; src: string; kind?: string }
  | { t: 'otprovost'; op: 'state'; s: ProvostNetSnapshot | null }
  | { t: 'otprovost'; op: 'melee' }
  | { t: 'otprovost'; op: 'cutline' }
  | { t: 'otprovost'; op: 'dronehit'; i: number; dmg: number };

const FRAME_SEND_MS = 100;   // 10 Hz during active Frame fight -> keeps pose well under 1 m
const PROVOST_SEND_MS = 100; // 10 Hz during active Provost fight -> keeps cuff duration within 0.2 s
const HIT_RATE_PER_SEC = 40;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _hitPt = new THREE.Vector3();

interface GuestDroneFx {
  frame: Airframe<'winch'>;
  winchRope: THREE.Mesh;
  hookMesh: THREE.Mesh;
  lineMesh: THREE.Mesh;
}

export class OvertimeBosses implements WorldModule {
  /** Guest: live mirrored Captured Frames keyed by host frame id. */
  readonly frames = new Map<number, CapturedFrame>();
  /** Guest: latest Provost Marshal wire snapshot from host (null when idle). */
  provostState: ProvostNetSnapshot | null = null;
  /** Diagnostic counters & wire bandwidth measurement for unit tests and browser proofs. */
  readonly stats = {
    frameSent: 0,
    frameRecv: 0,
    frameHitsSent: 0,
    frameHitsRecv: 0,
    provostSent: 0,
    provostRecv: 0,
    tetherCuts: 0,
    droneHits: 0,
    bytesSent: 0,
  };

  // Host state
  private readonly frameIds = new WeakMap<CapturedFrame, number>();
  private nextFrameId = 1;
  private lastFrameSend = -Infinity;
  private lastFrameSig = '';
  private hadFrames = false;
  private lastProvostSend = -Infinity;
  private lastProvostSig = '';
  private hadProvost = false;
  private hookedProvost: ProvostMarshalManager | null = null;
  private readonly hitRate = new Map<string, { sec: number; n: number }>();

  // Guest state
  private readonly dressedRooks = new Set<number>();
  private readonly dressedDetails = new Set<number>();
  private provostDressedUid = 0;
  private poseLeft = 0;
  private provostRig: ProvostVisualRig | null = null;
  private cuffSyncAt = 0;
  private cuffLeftAtSync = 0;
  private wasLocalCuffed = false;
  private prevLocalPresses = 0;
  private sightlineMesh: THREE.Mesh | null = null;
  private tetherMesh: THREE.Mesh | null = null;
  private dropRingMesh: THREE.Mesh | null = null;
  private snatchDroneFrame: Airframe<'winch'> | null = null;
  private snatchRopeMesh: THREE.Mesh | null = null;
  private readonly guestDrones = new Map<number, GuestDroneFx>();

  constructor(private readonly w: WorldContext, private readonly replicas: Replicas) {
    if (w.hosting) {
      w.router.host('otframehit', (value, from, now) => this.frameHitIn(value, from, now));
      w.router.host('otprovost', (value, from, now) => this.provostActionIn(value, from, now));
    } else {
      w.router.guest('otframe', value => this.frameStateIn(value));
      w.router.guest('otprovost', value => {
        if (value.op === 'state') this.provostStateIn(value.s);
      });
      // Guest weapon fire: allow a friend to shoot the active tether line or ARREST patrol drones!
      w.listen('weapon:fired', ev => this.onGuestWeaponFired(ev.origin, ev.dir, ev.weapon));
    }
  }

  // -------------------------------------------------------------------------------------------
  // Lookup helpers
  // -------------------------------------------------------------------------------------------

  private get overtimeLoop(): { capturedFrames?: CapturedFrameController; provost?: ProvostMarshalManager } | null {
    const waves = this.w.ctx.waves as { overtimeLoop?: { capturedFrames?: CapturedFrameController; provost?: ProvostMarshalManager } } | undefined;
    if (waves?.overtimeLoop) return waves.overtimeLoop;
    const manager = this.w.ctx.enemies as { outpost?: { waves?: { overtimeLoop?: { capturedFrames?: CapturedFrameController; provost?: ProvostMarshalManager } } } } | undefined;
    return manager?.outpost?.waves?.overtimeLoop ?? null;
  }

  private getHostFrames(): CapturedFrame[] {
    const out: CapturedFrame[] = [];
    const ot = this.overtimeLoop?.capturedFrames;
    if (ot) for (const f of ot.frames) if (f.phase !== 'idle') out.push(f);
    const standalone = peekStandaloneFrameController(this.w.manager);
    if (standalone && standalone !== ot) {
      for (const f of standalone.frames) if (f.phase !== 'idle') out.push(f);
    }
    return out;
  }

  private getHostProvost(): ProvostMarshalManager | null {
    const ot = this.overtimeLoop?.provost;
    if (ot && (ot.isActive || ot.boss)) return ot;
    const win = typeof window !== 'undefined' ? (window as unknown as { __otProvost?: ProvostMarshalManager }).__otProvost : undefined;
    if (win && (win.isActive || win.boss)) return win;
    return ot ?? win ?? null;
  }

  private get vehicleSystem(): VehicleSystem | null {
    return (this.w.ctx.enemies.vehicles as VehicleSystem | null | undefined) ?? null;
  }

  private sendTracked(ev: OvertimeBossesEvent, to?: string): void {
    this.w.send(ev, to);
    try {
      this.stats.bytesSent += JSON.stringify(ev).length;
    } catch { /* ignore */ }
  }

  // -------------------------------------------------------------------------------------------
  // Host: broadcast Captured Frame & Provost Marshal state + receive guest actions
  // -------------------------------------------------------------------------------------------

  private frameIdOf(frame: CapturedFrame): number {
    let id = this.frameIds.get(frame);
    if (!id) {
      id = this.nextFrameId++;
      this.frameIds.set(frame, id);
    }
    return id;
  }

  private buildFrameList(): RemoteFrameState[] {
    const frames = this.getHostFrames();
    const list: RemoteFrameState[] = [];
    for (const f of frames) list.push(f.getWireSnapshot(this.frameIdOf(f)));
    return list;
  }

  private frameSignature(list: readonly RemoteFrameState[]): string {
    return list.map(f => `${f.id}:${f.phase}:${f.hull}:${f.parts.join(',')}:${f.attack}:${f.kneeling ? 1 : 0}:${f.rookUid}`).join('|');
  }

  private pushFrames(now: number, force = false, to?: string): void {
    const list = this.buildFrameList();
    if (list.length === 0) {
      if (this.hadFrames || force) {
        this.hadFrames = false;
        this.lastFrameSig = '';
        this.lastFrameSend = now;
        this.sendTracked({ t: 'otframe', list: [] }, to);
        this.stats.frameSent++;
      }
      return;
    }
    const sig = this.frameSignature(list);
    if (!force && sig === this.lastFrameSig && now - this.lastFrameSend < FRAME_SEND_MS) return;
    this.hadFrames = true;
    this.lastFrameSig = sig;
    this.lastFrameSend = now;
    this.sendTracked({ t: 'otframe', list }, to);
    this.stats.frameSent++;
  }

  private provostSignature(s: ProvostNetSnapshot | null): string {
    if (!s) return 'none';
    const c = s.cuff ? `${s.cuff.slot}:${s.cuff.presses}:${s.cuff.snatch ? 1 : 0}:${Math.round(s.cuff.left * 5)}` : '-';
    const d = s.drones.map(dr => `${dr.i}:${dr.hp}:${dr.line ? 1 : 0}`).join(',');
    return `${s.uid}:${s.alive ? 1 : 0}:${s.seg}:${s.fills.join(',')}:${s.coatOff ? 1 : 0}:${s.launcherBroken ? 1 : 0}:${s.action}:${c}:${d}`;
  }

  private pushProvost(now: number, force = false, to?: string): void {
    const mgr = this.getHostProvost();
    if (mgr && this.hookedProvost !== mgr) {
      this.hookedProvost = mgr;
      mgr.onCuffChanged = () => {
        if (this.w.ready && this.w.hosting) this.pushProvost(performance.now(), true);
      };
    }
    const snap = mgr && mgr.isActive ? mgr.getNetSnapshot() : null;
    if (!snap) {
      if (this.hadProvost || (force && to)) {
        this.hadProvost = false;
        this.lastProvostSig = 'none';
        this.lastProvostSend = now;
        this.sendTracked({ t: 'otprovost', op: 'state', s: null }, to);
        this.stats.provostSent++;
      }
      return;
    }
    const sig = this.provostSignature(snap);
    if (!force && sig === this.lastProvostSig && now - this.lastProvostSend < PROVOST_SEND_MS) return;
    this.hadProvost = true;
    this.lastProvostSig = sig;
    this.lastProvostSend = now;
    this.sendTracked({ t: 'otprovost', op: 'state', s: snap }, to);
    this.stats.provostSent++;
  }

  private allowHitRate(from: string, now: number): boolean {
    let r = this.hitRate.get(from);
    if (!r) this.hitRate.set(from, r = { sec: 0, n: 0 });
    const sec = Math.floor(now / 1000);
    if (sec !== r.sec) { r.sec = sec; r.n = 0; }
    return ++r.n <= HIT_RATE_PER_SEC;
  }

  private frameHitIn(value: Extract<OvertimeBossesEvent, { t: 'otframehit' }>, from: string, now: number): void {
    if (!this.w.hosting || this.w.life(from).down) return;
    if (!this.allowHitRate(from, now)) return;
    if (!FRAME_PARTS_SET.has(value.part) || !validVec(value.p)) return;
    if (typeof value.dmg !== 'number' || !Number.isFinite(value.dmg) || value.dmg <= 0) return;

    const frames = this.getHostFrames();
    const frame = frames.find(f => this.frameIdOf(f) === value.id) ?? frames.find(f => f.alive);
    if (!frame || !frame.alive) return;

    const dmg = Math.min(value.dmg, 1e9);
    const src = typeof value.src === 'string' ? value.src.slice(0, 48) : 'weapon';
    const heavy = typeof value.kind === 'string' && value.kind.length > 0 ? true : undefined;
    _hitPt.set(value.p[0], value.p[1], value.p[2]);
    frame.applyHit(value.part, dmg, _hitPt, src, heavy);
    this.stats.frameHitsRecv++;
    // Broadcast immediately so guest sees the part break / hull drop well within 0.3 s!
    this.pushFrames(now, true);
  }

  private provostActionIn(value: Extract<OvertimeBossesEvent, { t: 'otprovost' }>, from: string, now: number): void {
    if (!this.w.hosting) return;
    const mgr = this.getHostProvost();
    if (!mgr || !mgr.isActive) return;
    if (value.op === 'melee') {
      mgr.meleeBreakFromPeer(from);
      this.pushProvost(now, true);
      return;
    }
    if (this.w.life(from).down) return;
    if (value.op === 'cutline') {
      if (mgr.cutTetherByFriend(from)) {
        this.stats.tetherCuts++;
        this.pushProvost(now, true);
      }
      return;
    }
    if (value.op === 'dronehit') {
      if (!this.allowHitRate(from, now)) return;
      if (typeof value.dmg !== 'number' || !Number.isFinite(value.dmg) || value.dmg <= 0) return;
      if (mgr.damagePatrolDroneByIndex(value.i, Math.min(200, value.dmg))) {
        this.stats.droneHits++;
        this.pushProvost(now, true);
      }
    }
  }

  catchUp(id: string): void {
    if (!this.w.hosting) return;
    const now = performance.now();
    if (this.getHostFrames().length > 0) this.pushFrames(now, true, id);
    if (this.getHostProvost()?.isActive) this.pushProvost(now, true, id);
  }

  update(now: number): void {
    if (!this.w.hosting || !this.w.ready) return;
    this.pushFrames(now, false);
    this.pushProvost(now, false);
  }

  // -------------------------------------------------------------------------------------------
  // Guest: receive Captured Frame & Provost Marshal state + render mirrors & HUD
  // -------------------------------------------------------------------------------------------

  /** Guest: Overtime Boss HUD snapshot for BossBar (Captured Frame hull + 6 part pips, or compact W.O. Rook bar). */
  hudState(): OvertimeBossHud | null {
    for (const frame of this.frames.values()) {
      const hud = frame.hudState();
      if (hud) return hud;
    }
    return null;
  }

  /** Guest: remaining cuff duration on local player in seconds (0 when not cuffed). */
  cuffRemaining(now = performance.now()): number {
    const s = this.provostState;
    const me = this.w.session.lobby.me?.slot ?? -1;
    if (!s?.cuff || s.cuff.slot !== me) return 0;
    return Math.max(0, this.cuffLeftAtSync - Math.max(0, now - this.cuffSyncAt) / 1000);
  }

  /** Guest: true while this local player is cuffed or snatched by The Provost Marshal. */
  isLocalCuffed(now = performance.now()): boolean {
    const s = this.provostState;
    const me = this.w.session.lobby.me?.slot ?? -1;
    if (!s?.cuff || s.cuff.slot !== me) return false;
    return s.cuff.snatch || this.cuffRemaining(now) > 0;
  }

  /** Guest: explicitly request tether cut on host (used by weapon hit check & proofs). */
  requestCutTether(): void {
    if (this.w.hosting) return;
    this.sendTracked({ t: 'otprovost', op: 'cutline' });
  }

  /** Guest: explicitly send a Captured Frame part hit to host (also triggered automatically by Frame colliders). */
  sendFrameHit(id: number, part: CapturedHitZoneId, point: THREE.Vector3, amount: number, source: string, kind?: ExplosionKind): void {
    if (this.w.hosting || !(amount > 0)) return;
    this.sendTracked({
      t: 'otframehit',
      id,
      part,
      p: [Math.round(point.x * 100) / 100, Math.round(point.y * 100) / 100, Math.round(point.z * 100) / 100],
      dmg: Math.min(amount, 1e9),
      src: source.slice(0, 48),
      ...(kind ? { kind } : {}),
    });
    this.stats.frameHitsSent++;
  }

  private frameStateIn(value: Extract<OvertimeBossesEvent, { t: 'otframe' }>): void {
    if (!Array.isArray(value.list)) return;
    this.stats.frameRecv++;
    const seen = new Set<number>();
    for (const s of value.list) {
      if (!s || !Number.isInteger(s.id) || s.id <= 0 || !validVec(s.pos)) continue;
      if (!Array.isArray(s.parts) || s.parts.length !== 6) continue;
      seen.add(s.id);
      let frame = this.frames.get(s.id);
      if (!frame) {
        const fid = s.id;
        frame = new CapturedFrame(this.w.ctx, this.vehicleSystem, {
          ordinal: Number.isFinite(s.ordinal) ? s.ordinal : 1,
          slotIndex: Number.isFinite(s.slotIndex) ? s.slotIndex : 0,
          remoteMode: true,
          onRemoteHit: (part, point, amount, source, kind) => this.sendFrameHit(fid, part, point, amount, source, kind),
        });
        this.frames.set(fid, frame);
      }
      frame.applyRemoteState(s);
    }
    for (const [id, frame] of this.frames) {
      if (!seen.has(id)) {
        frame.dispose();
        this.frames.delete(id);
      }
    }
  }

  private provostStateIn(snap: ProvostNetSnapshot | null): void {
    this.stats.provostRecv++;
    const prev = this.provostState;
    this.provostState = snap;
    this.poseLeft = snap?.actionLeft ?? 0;
    const now = performance.now();
    this.cuffSyncAt = now;
    this.cuffLeftAtSync = snap?.cuff ? Math.max(0, snap.cuff.left) : 0;

    const me = this.w.session.lobby.me?.slot ?? -1;
    const localNow = Boolean(snap?.cuff && snap.cuff.slot === me);
    const player = this.w.ctx.player as Ctx['player'] & { dashDisabled?: boolean };

    if (localNow && snap?.cuff) {
      player.dashDisabled = true;
      if (!this.wasLocalCuffed) {
        this.w.ctx.audio.play('cuff_click', { position: player.position });
        this.w.ctx.hud.callout?.('CUFFED — PRESS MELEE TWICE TO BREAK FREE');
      } else if (snap.cuff.presses < this.prevLocalPresses && snap.cuff.presses > 0) {
        this.w.ctx.hud.callout?.(`CUFFED — MELEE (${snap.cuff.presses} LEFT)`);
      }
      this.prevLocalPresses = snap.cuff.presses;
      if (snap.cuff.snatch && snap.cuff.carry) {
        if (!player.parked) player.park?.(player.position, true);
        _a.set(snap.cuff.carry[0], snap.cuff.carry[1], snap.cuff.carry[2]);
        player.carry?.(_a);
      } else if (player.parked && prev?.cuff?.snatch) {
        player.unpark?.(0);
      }
    } else if (this.wasLocalCuffed) {
      player.dashDisabled = false;
      if (player.parked) player.unpark?.(0);
      this.w.ctx.audio.play('cuff_click', { position: player.position });
      this.w.ctx.hud.callout?.('CUFFS BROKEN');
      this.prevLocalPresses = 0;
    }
    this.wasLocalCuffed = localNow;

    if (!snap) {
      this.hideGuestProvostFx();
      this.provostDressedUid = 0;
      this.provostRig = null;
    }
  }

  private onGuestWeaponFired(origin: THREE.Vector3, dir: THREE.Vector3, weapon: string): void {
    const s = this.provostState;
    if (!s || !s.alive) return;
    const me = this.w.session.lobby.me?.slot ?? -1;

    // 1. Friend shooting active tether line or snatch drone frees cuffed teammate immediately!
    if (s.cuff && s.cuff.slot !== me) {
      if (s.tether && s.tether.length === 6) {
        _a.set(s.tether[0], s.tether[1], s.tether[2]);
        _b.set(s.tether[3], s.tether[4], s.tether[5]);
        if (rayToSegmentDistance(origin, dir, 140, _a, _b) <= 1.0) {
          this.sendTracked({ t: 'otprovost', op: 'cutline' });
          return;
        }
      }
      if (s.cuff.snatch && s.cuff.carry) {
        _a.set(s.cuff.carry[0], s.cuff.carry[1] + 6.5, s.cuff.carry[2]);
        if (rayToPointDistance(origin, dir, 140, _a) <= 1.4) {
          this.sendTracked({ t: 'otprovost', op: 'cutline' });
          return;
        }
      }
    }

    // 2. Guest shooting ARREST patrol drones forwards hit to host.
    if (s.drones.length > 0) {
      const def = WEAPONS[weapon as keyof typeof WEAPONS];
      const dmg = Math.max(12, (def?.damage ?? 20) * (def?.pellets ?? 1));
      for (const d of s.drones) {
        _a.set(d.p[0], d.p[1], d.p[2]);
        if (rayToPointDistance(origin, dir, 140, _a) <= 1.25) {
          this.w.ctx.fx.sparks(_a, new THREE.Vector3(0, 1, 0), 12, 0xffd080);
          this.sendTracked({ t: 'otprovost', op: 'dronehit', i: d.i, dmg });
          return;
        }
      }
    }
  }

  /** Guest: per-frame interpolation of Captured Frames, W.O. Rook dressing, and Provost visuals/FX/cuff input. */
  animate(dt: number): void {
    if (this.w.hosting) return;

    // 1. Captured Frames & W.O. Rook replica dressing
    for (const frame of this.frames.values()) {
      frame.animateRemote(dt);
      const rookUid = frame.remoteRookUid;
      if (rookUid > 0 && !this.dressedRooks.has(rookUid)) {
        const rep = this.replicas.map.get(rookUid)?.enemy;
        if (rep && rep.alive) {
          rep.displayName = 'W.O. ROOK';
          dressWarrantOfficerRook(rep, this.w.ctx);
          this.dressedRooks.add(rookUid);
        }
      }
    }

    // 2. Provost Marshal replica kit, 3-segment HUD bar, cuff melee input, and 3D FX
    const s = this.provostState;
    if (!s || !s.alive) {
      this.hideGuestProvostFx();
      return;
    }

    const rep = this.replicas.map.get(s.uid)?.enemy as Enemy | undefined;
    if (rep) {
      if (this.provostDressedUid !== s.uid) {
        this.provostRig = syncProvostBody(rep, this.w.ctx, s.coatOff);
        this.provostDressedUid = s.uid;
      }
      rep.isBoss = true;
      rep.displayName = 'THE PROVOST MARSHAL';
      const segs: BossSegmentState[] = PROVOST_SEG_LABELS.map((label, i) => ({
        label,
        fill: s.fills[i] ?? 0,
        active: i === s.seg,
        broken: i < s.seg,
      }));
      rep.bossSegments = segs;
      if (this.provostRig?.coatOff !== s.coatOff) this.provostRig = syncProvostBody(rep, this.w.ctx, s.coatOff);
      setProvostLauncherBroken(rep.char, s.launcherBroken);
      poseProvost(rep.char, s.action, this.poseLeft, s.coatOff);
      this.poseLeft = Math.max(0, this.poseLeft - dt);
      if (this.provostRig) {
        const level = s.action === 'batonTell' ? 1.0 : s.action === 'batonSwing' ? 0.92 : s.coatOff ? 0.45 : 0.22;
        setProvostCrackle(this.provostRig, level, this.w.ctx.time.elapsed);
      }
    }

    for (const duid of s.detailUids) {
      if (this.dressedDetails.has(duid)) continue;
      const drep = this.replicas.map.get(duid)?.enemy;
      if (drep && drep.alive) {
        swapEnemyArchetype(drep, this.w.ctx, 'ot_mp', { rebindHelmetProp: 'mpHelmet' });
        dressMpDetailChar(drep.char, this.w.ctx);
        this.dressedDetails.add(duid);
      }
    }

    // Cuffed guest melee break input (2 melee presses -> host breaks cuffs)
    const me = this.w.session.lobby.me?.slot ?? -1;
    if (s.cuff && s.cuff.slot === me && !s.cuff.snatch) {
      if (this.w.ctx.input.pressed('melee')) {
        this.sendTracked({ t: 'otprovost', op: 'melee' });
      }
    }

    this.syncGuestProvostFx(s, dt);
  }

  private ensureGuestProvostFx(): void {
    const scene = this.w.ctx.render?.scene;
    if (!scene) return;
    if (!this.sightlineMesh) {
      this.sightlineMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      );
      this.sightlineMesh.visible = false;
      scene.add(this.sightlineMesh);
    }
    if (!this.tetherMesh) {
      this.tetherMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xd9e0e8, roughness: 0.3, metalness: 0.85 }),
      );
      this.tetherMesh.visible = false;
      scene.add(this.tetherMesh);
    }
    if (!this.dropRingMesh) {
      const geo = new THREE.RingGeometry(1.1, 1.45, 32);
      geo.rotateX(-Math.PI / 2);
      this.dropRingMesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xffc852, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
      );
      this.dropRingMesh.visible = false;
      scene.add(this.dropRingMesh);
    }
  }

  private syncGuestProvostFx(s: ProvostNetSnapshot, dt: number): void {
    this.ensureGuestProvostFx();
    const scene = this.w.ctx.render?.scene;
    if (this.sightlineMesh) {
      if (s.sight && s.sight.length === 6) {
        positionBeam(this.sightlineMesh, _a.set(s.sight[0], s.sight[1], s.sight[2]), _b.set(s.sight[3], s.sight[4], s.sight[5]), 0.016);
        this.sightlineMesh.visible = true;
      } else {
        this.sightlineMesh.visible = false;
      }
    }
    if (this.tetherMesh) {
      if (s.tether && s.tether.length === 6) {
        positionBeam(this.tetherMesh, _a.set(s.tether[0], s.tether[1], s.tether[2]), _b.set(s.tether[3], s.tether[4], s.tether[5]), 0.022);
        this.tetherMesh.visible = true;
      } else {
        this.tetherMesh.visible = false;
      }
    }
    if (this.dropRingMesh) {
      if (s.cuff?.snatch && s.cuff.drop) {
        this.dropRingMesh.position.set(s.cuff.drop[0], s.cuff.drop[1] + 0.06, s.cuff.drop[2]);
        this.dropRingMesh.visible = true;
      } else {
        this.dropRingMesh.visible = false;
      }
    }
    // Snatch drone + rope
    if (s.cuff?.snatch && s.cuff.carry && scene) {
      if (!this.snatchDroneFrame) {
        const frame = createProvostDroneAirframe(this.w.ctx);
        if (frame) {
          this.snatchDroneFrame = frame;
          this.snatchRopeMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
            new THREE.MeshStandardMaterial({ color: 0xd9e0e8, roughness: 0.3, metalness: 0.85 }),
          );
          scene.add(this.snatchRopeMesh);
        }
      }
      if (this.snatchDroneFrame && this.snatchRopeMesh) {
        this.snatchDroneFrame.root.visible = true;
        this.snatchDroneFrame.root.position.set(s.cuff.carry[0], s.cuff.carry[1] + 6.5, s.cuff.carry[2]);
        this.snatchDroneFrame.update(dt);
        _a.set(s.cuff.carry[0], s.cuff.carry[1] + 1.3, s.cuff.carry[2]);
        positionBeam(this.snatchRopeMesh, this.snatchDroneFrame.root.position, _a, 0.02);
        this.snatchRopeMesh.visible = true;
      }
    } else {
      if (this.snatchDroneFrame) this.snatchDroneFrame.root.visible = false;
      if (this.snatchRopeMesh) this.snatchRopeMesh.visible = false;
    }

    // Segment 2+ patrol snatch drones + yellow pass telegraph lines
    const seenDrones = new Set<number>();
    for (const d of s.drones) {
      seenDrones.add(d.i);
      let fx = this.guestDrones.get(d.i);
      if (!fx && scene) {
        const frame = createProvostDroneAirframe(this.w.ctx);
        if (!frame) continue;
        const lineMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffd666, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
        );
        const winchRope = new THREE.Mesh(
          new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
          new THREE.MeshStandardMaterial({ color: 0x7c8691, roughness: 0.4, metalness: 0.7 }),
        );
        const hookMesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.18, 0),
          new THREE.MeshStandardMaterial({ color: 0xd9e0e8, roughness: 0.25, metalness: 0.9 }),
        );
        scene.add(lineMesh, winchRope, hookMesh);
        fx = { frame, winchRope, hookMesh, lineMesh };
        this.guestDrones.set(d.i, fx);
      }
      if (!fx) continue;
      fx.frame.root.visible = true;
      fx.frame.root.position.set(d.p[0], d.p[1], d.p[2]);
      fx.frame.root.rotation.y = d.yaw;
      fx.frame.update(dt);
      positionBeam(fx.winchRope, _a.set(d.p[0], d.p[1], d.p[2]), _b.set(d.h[0], d.h[1], d.h[2]), 0.016);
      fx.winchRope.visible = true;
      fx.hookMesh.position.set(d.h[0], d.h[1], d.h[2]);
      fx.hookMesh.visible = true;
      if (d.line && d.line.length === 6) {
        positionBeam(fx.lineMesh, _a.set(d.line[0], d.line[1], d.line[2]), _b.set(d.line[3], d.line[4], d.line[5]), 0.045);
        fx.lineMesh.visible = true;
      } else {
        fx.lineMesh.visible = false;
      }
    }
    for (const [idx, fx] of this.guestDrones) {
      if (seenDrones.has(idx)) continue;
      fx.frame.root.visible = false;
      fx.winchRope.visible = false;
      fx.hookMesh.visible = false;
      fx.lineMesh.visible = false;
    }
  }

  private hideGuestProvostFx(): void {
    if (this.sightlineMesh) this.sightlineMesh.visible = false;
    if (this.tetherMesh) this.tetherMesh.visible = false;
    if (this.dropRingMesh) this.dropRingMesh.visible = false;
    if (this.snatchDroneFrame) this.snatchDroneFrame.root.visible = false;
    if (this.snatchRopeMesh) this.snatchRopeMesh.visible = false;
    for (const fx of this.guestDrones.values()) {
      fx.frame.root.visible = false;
      fx.winchRope.visible = false;
      fx.hookMesh.visible = false;
      fx.lineMesh.visible = false;
    }
  }

  forgetPeer(id: string): void {
    this.hitRate.delete(id);
  }

  dispose(): void {
    for (const frame of this.frames.values()) frame.dispose();
    this.frames.clear();
    if (this.wasLocalCuffed) {
      const player = this.w.ctx.player as Ctx['player'] & { dashDisabled?: boolean };
      player.dashDisabled = false;
      if (player.parked) player.unpark?.(0);
      this.wasLocalCuffed = false;
    }
    this.sightlineMesh?.removeFromParent();
    this.tetherMesh?.removeFromParent();
    this.dropRingMesh?.removeFromParent();
    this.snatchDroneFrame?.root.removeFromParent();
    this.snatchRopeMesh?.removeFromParent();
    for (const fx of this.guestDrones.values()) {
      fx.frame.root.removeFromParent();
      fx.winchRope.removeFromParent();
      fx.hookMesh.removeFromParent();
      fx.lineMesh.removeFromParent();
    }
    this.guestDrones.clear();
    this.dressedRooks.clear();
    this.dressedDetails.clear();
    this.hitRate.clear();
    if (this.hookedProvost) {
      this.hookedProvost.onCuffChanged = null;
      this.hookedProvost = null;
    }
  }
}

export const OVERTIME_BOSSES_WIRE: import('../pressure').WireClasses<OvertimeBossesEvent> = {
  otframe: 'fact',
  otframehit: 'fact',
  otprovost: 'fact',
};
