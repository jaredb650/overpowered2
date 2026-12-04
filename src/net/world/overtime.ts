/** Host-owned Overtime facts shared by the team and its world. */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { buildCanopyMesh, paratrooperCanopyPhase, PARATROOPER_JET_SPEED } from '../../enemies/rooftop/paratroopers';
import { warthogModel } from '../../progression/callins/warthog';
import { ModelMaterials } from '../../progression/modelkit';
import type { WorldContext } from './context';
import type { Replicas } from './replicas';
import { authorisationOf, otLine, ordersStandStamp } from '../../enemies/commander/overtimeLines';
import type { TheatreBreak } from '../../ui/commander/theatre';
import { COOP_FORM_TIMEOUT_SECONDS, FIRST_OT_ROUND, HANDOVER_SECONDS, RETIRED, TROOP_IDS, type CanopyState, type NetChoice, type NetDrop, type NetJoin, type NetRound, type Point, type TroopId } from '../../enemies/outpost/overtime/plan';

export const OT_FORM_MS = COOP_FORM_TIMEOUT_SECONDS * 1000;
/**
 * Reading the host's pages is the normal trigger. This is the backstop for a hidden or stalled HUD, so it must outlast the
 * voiced handover: Whitcombe's four recordings are 25.9 s, then the Council's objection page, about 35 s in all.
 */
export const OT_HANDOVER_MS = (HANDOVER_SECONDS + 40) * 1000;
export const OT_WHITCOMBE = 'General Whitcombe';
export const OT_TIMEOUT = 'No answer was received. Silence has been filed as a resignation.';

export const OT_MAX_DROP = 10;
export const OT_MAX_DROPS = 12;
export const OT_CANOPIES = ['open', 'shot', 'collapsed', 'cut'] as const;

export const finite = (x: unknown, max: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;
export const uint = (x: unknown, max = 0xffffffff): x is number => finite(x, max) && Number.isInteger(x);
export const isOvertimeRound = (x: unknown): x is number => uint(x, 100_000) && x >= FIRST_OT_ROUND;

export function cleanChoice(raw: unknown): NetChoice | null {
  const c = raw as NetChoice | null;
  if (!c || (c.answer !== 'accept' && c.answer !== 'clockOut') || typeof c.by !== 'string' || c.by.length < 1 || c.by.length > 96) return null;
  return { answer: c.answer, by: c.by };
}

export function cleanRound(raw: unknown): NetRound | null {
  const r = raw as NetRound | null;
  if (!r || r.overtime !== true || !isOvertimeRound(r.round) || !finite(r.waveStart, 1e9)) return null;
  return { round: r.round, overtime: true, waveStart: r.waveStart };
}

export function cleanJoin(raw: unknown): NetJoin | null {
  const j = raw as NetJoin | null;
  if (!j || !uint(j.round, 100_000) || j.round < FIRST_OT_ROUND - 1 || j.command !== 'Whitcombe'
    || !Array.isArray(j.retired) || j.retired.length > RETIRED.length || !j.retired.every(id => RETIRED.includes(id))) return null;
  return { round: j.round, command: j.command, retired: [...new Set(j.retired)] };
}

/** Theatre Command's box at a break, as the host sends it: line ids only; the guest rebuilds the stamp from the round. */
export interface NetTheatre { round: number; authorised: TroopId[]; line: string | null; stamp: boolean }

export function cleanTheatre(raw: unknown): TheatreBreak | null {
  const b = raw as NetTheatre | null;
  if (!b || !isOvertimeRound(b.round) || typeof b.stamp !== 'boolean' || !Array.isArray(b.authorised)
    || b.authorised.length > TROOP_IDS.length || new Set(b.authorised).size !== b.authorised.length
    || !b.authorised.every(t => TROOP_IDS.includes(t) && !!authorisationOf(t))) return null;
  if (b.line !== null) {
    if (typeof b.line !== 'string' || !b.line.startsWith('ot.theatre.break.')) return null;
    try { otLine(b.line); } catch { return null; }
  }
  return { round: b.round, authorised: [...b.authorised], line: b.line, stamp: b.stamp ? ordersStandStamp(b.round) : null };
}

function point(raw: unknown): raw is Point {
  const v = raw as Point | null;
  return !!v && [v.x, v.y, v.z].every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 10_000);
}

export function cleanDrop(raw: unknown): NetDrop | null {
  const d = raw as NetDrop | null;
  if (!d || !uint(d.id) || d.id === 0 || !point(d.from) || !point(d.to) || !uint(d.seed)
    || !Array.isArray(d.canopies) || d.canopies.length < 1 || d.canopies.length > OT_MAX_DROP
    || !d.canopies.every(c => OT_CANOPIES.includes(c))) return null;
  return {
    id: d.id, from: { x: d.from.x, y: d.from.y, z: d.from.z }, to: { x: d.to.x, y: d.to.y, z: d.to.z },
    seed: d.seed, canopies: [...d.canopies],
  };
}

export type OvertimeAirEvent =
  | { t: 'otair'; op: 'drop'; drop: NetDrop; age: number; uids: readonly number[] }
  | { t: 'otair'; op: 'canopy'; drop: number; i: number; uid: number; state: CanopyState };

export const OVERTIME_AIR_WIRE: import('../pressure').WireClasses<OvertimeAirEvent> = { otair: 'fact' };

export function cleanAir(value: unknown): OvertimeAirEvent | null {
  if (value === null || typeof value !== 'object') return null;
  const raw = value as OvertimeAirEvent;
  switch (raw.op) {
    case 'drop': {
      const drop = cleanDrop(raw.drop);
      if (!drop || !finite(raw.age, 60) || !Array.isArray(raw.uids) || raw.uids.length !== drop.canopies.length
        || !raw.uids.every(uid => uint(uid))) return null;
      const assigned = raw.uids.filter(uid => uid !== 0);
      if (new Set(assigned).size !== assigned.length) return null;
      return { t: 'otair', op: 'drop', drop, age: raw.age, uids: [...raw.uids] };
    }
    case 'canopy':
      return uint(raw.drop) && raw.drop > 0 && uint(raw.i, OT_MAX_DROP - 1) && uint(raw.uid) && OT_CANOPIES.includes(raw.state)
        ? raw : null;
    default: return null;
  }
}

type DropRecord = Omit<NetDrop, 'canopies'> & { canopies: CanopyState[] };
interface Flight {
  drop: DropRecord;
  uids: number[];
  duration: number;
  at: number;
  age: number;
  jet?: THREE.Group;
  chutes: Map<number, Chute>;
}
interface Chute { uid: number; mesh: THREE.Group; age: number; fold: number; phase: number }

const pointCopy = (p: Point): Point => ({
  x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, z: Math.round(p.z * 100) / 100,
});
const durationOf = (d: NetDrop): number => Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y, d.to.z - d.from.z) / PARATROOPER_JET_SPEED;

/**
 * The flight is one reliable path with a speed shared with Rooftop's paratroopers. Each harness is bound once to the enemy
 * already on the snapshot lane, then released once. Guests never spawn or move a soldier here.
 */
export class OvertimeAir {
  private serial = 0;
  private readonly flights = new Map<number, Flight>();
  private materials: ModelMaterials | null = null;

  constructor(private readonly w: WorldContext, private readonly replicas: Replicas) {
    w.router.guest('otair', raw => {
      if (w.session.match.mode !== 'outpost') return;
      const event = cleanAir(raw);
      if (!event) return;
      if (event.op === 'drop') this.takeDrop(event);
      else this.takeCanopy(event);
    });
  }

  get active(): boolean { return this.w.hosting && this.w.session.match.mode === 'outpost' && !!this.w.team.overtimeJoin; }

  /** The number of open canopies actually drawn, by the soldier whose harness they are attached to. */
  eachCanopy(visit: (uid: number, mesh: THREE.Group) => void): void {
    for (const f of this.flights.values()) {
      for (const c of f.chutes.values()) if (c.fold === 0 && c.mesh.visible) visit(c.uid, c.mesh);
    }
  }

  launch(from: Point, to: Point, seed: number, count: number): number {
    if (!this.active || count < 1 || count > OT_MAX_DROP || this.flights.size >= OT_MAX_DROPS) return 0;
    const drop: DropRecord = { id: ++this.serial, from: pointCopy(from), to: pointCopy(to), seed, canopies: Array<CanopyState>(count).fill('open') };
    const flight = this.add(drop, Array<number>(count).fill(0), 0);
    this.w.send({ t: 'otair', op: 'drop', drop, age: 0, uids: flight.uids });
    return drop.id;
  }

  canopy(drop: number, i: number, uid: number, state: CanopyState): void {
    const flight = this.flights.get(drop);
    if (!flight || i < 0 || i >= flight.uids.length) return;
    flight.uids[i] = uid;
    flight.drop.canopies[i] = state;
    this.w.send({ t: 'otair', op: 'canopy', drop, i, uid, state });
    if (uid) this.w.ctx.events.emit('overtime:canopy', { owner: 'man', id: uid, canopy: 0, state });
  }

  private add(drop: DropRecord, uids: number[], age: number): Flight {
    const flight: Flight = { drop, uids, duration: durationOf(drop), at: this.w.ctx.time.elapsed - age, age, chutes: new Map() };
    this.flights.set(drop.id, flight);
    return flight;
  }

  catchUp(id: string): void {
    if (!this.active) return;
    for (const f of this.flights.values()) {
      this.w.send({ t: 'otair', op: 'drop', drop: f.drop, age: Math.round((this.w.ctx.time.elapsed - f.at) * 1000) / 1000, uids: f.uids }, id);
    }
  }

  private takeDrop(event: Extract<OvertimeAirEvent, { op: 'drop' }>): void {
    let f = this.flights.get(event.drop.id);
    const scene = this.w.ctx.render?.scene;
    if (!scene || (!f && this.flights.size >= OT_MAX_DROPS)) return;
    if (!f) {
      f = this.add({ ...event.drop, canopies: [...event.drop.canopies] }, [...event.uids], event.age);
      if (event.age < f.duration) {
        this.materials ??= new ModelMaterials(this.w.ctx);
        f.jet = warthogModel(this.materials);
        f.jet.name = 'overtime-drop-plane';
        f.jet.scale.setScalar(1.15);
        this.fly(f);
        scene.add(f.jet);
        if (event.age === 0) {
          this.w.ctx.audio.play('warthog_flyby', { position: f.jet.position, volume: 1.35 });
          this.w.ctx.hud.feed('PARATROOPERS INBOUND', '#6ec8ff');
        }
      }
    }
    for (let i = 0; i < f.uids.length; i++) {
      const uid = event.uids[i]!, state = event.drop.canopies[i]!;
      this.takeCanopy({ t: 'otair', op: 'canopy', drop: f.drop.id, i, uid, state });
    }
  }

  private takeCanopy(event: Extract<OvertimeAirEvent, { op: 'canopy' }>): void {
    const { drop, i, uid, state } = event;
    const f = this.flights.get(drop);
    if (!f || i >= f.uids.length || (f.uids[i] !== 0 && f.uids[i] !== uid)) return;
    const old = f.chutes.get(i);
    f.uids[i] = uid;
    f.drop.canopies[i] = state;
    if (state === 'open') {
      if (!uid || old) return;
      const mesh = buildCanopyMesh();
      mesh.visible = false;
      mesh.name = 'paratrooper-canopy';
      mesh.userData.soldier = uid;
      this.w.ctx.render.scene.add(mesh);
      f.chutes.set(i, { uid, mesh, age: 0, fold: 0, phase: paratrooperCanopyPhase(f.drop.seed, i) });
    } else {
      if (!old || old.fold > 0) return;
      old.age = 0;
      old.fold = state === 'shot' ? 1.4 : 0.55;
    }
    this.w.ctx.events.emit('overtime:canopy', { owner: 'man', id: uid, canopy: 0, state });
  }

  private fly(f: Flight): void {
    if (!f.jet) return;
    const { from, to } = f.drop;
    const k = clamp(f.age / Math.max(0.001, f.duration), 0, 1);
    f.jet.position.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, from.z + (to.z - from.z) * k);
    f.jet.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
  }

  update(): void {
    if (!this.w.hosting || this.flights.size === 0) return;
    for (const [id, f] of this.flights) {
      if (this.w.ctx.time.elapsed - f.at >= f.duration + 0.1 && !f.uids.some((uid, i) => uid && f.drop.canopies[i] === 'open')) this.flights.delete(id);
    }
  }

  /** After the ordinary guest enemy and vehicle interpolation, so the harnesses use the drawn men. */
  animate(dt: number): void {
    if (this.w.hosting) return;
    for (const [id, f] of this.flights) {
      f.age += dt;
      if (f.age < f.duration) this.fly(f);
      else if (f.jet) {
        this.removeJet(f);
      }
      for (const [i, c] of f.chutes) {
        c.age += dt;
        if (c.fold > 0) {
          const k = Math.min(1, c.age / c.fold);
          c.mesh.position.y -= dt * (c.fold > 1 ? 2.6 : 1.1);
          c.mesh.rotation.z += dt * 1.4;
          c.mesh.scale.set(1 - k * 0.92, 1 - k * 0.85, 1 - k * 0.92);
          if (k === 1) {
            c.mesh.removeFromParent();
            f.chutes.delete(i);
          }
          continue;
        }
        const e = this.replicas.enemy(c.uid);
        c.mesh.visible = e?.alive === true;
        if (!c.mesh.visible || !e) continue;
        c.mesh.position.copy(e.position);
        c.mesh.rotation.z = Math.sin(c.age * 2.1 + c.phase) * 0.1;
        c.mesh.rotation.x = Math.cos(c.age * 1.7 + c.phase) * 0.08;
      }
      if (f.age >= f.duration + 0.5 && f.chutes.size === 0) this.flights.delete(id);
    }
  }

  private removeJet(f: Flight): void {
    if (!f.jet) return;
    f.jet.removeFromParent();
    for (const mesh of f.jet.children) (mesh as THREE.Mesh).geometry.dispose();
    delete f.jet;
  }

  dispose(): void {
    for (const f of this.flights.values()) {
      this.removeJet(f);
      for (const c of f.chutes.values()) c.mesh.removeFromParent();
    }
    this.flights.clear();
    if (this.materials) {
      this.materials.solid.dispose();
      this.materials.glow.dispose();
      this.materials.nearby.dispose();
      this.materials = null;
    }
  }
}
