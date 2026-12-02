/**
 * Co-op sync for systemic world fire (`world/fire.ts`).
 *
 * Host is authoritative for spread, thermal cook-offs, structure combustion, and enemy fire damage.
 * Cell phase transitions and periodic intensity updates are batched into compact 9-number tuples
 * (max 16 cells per flush at 10 Hz). Guests set `fire.remoteControlled = true` and render synced
 * cells locally (particles, dynamic lights, ScorchMap floor charring, spatial fire audio) with
 * zero duplicate enemy damage or spread drift.
 */
import * as THREE from 'three';
import type { FirePhase, FuelKind } from '../../core/contracts';
import type { WireClass } from '../pressure';
import {
  decodeFirePhase,
  decodeFuelKind,
  encodeFirePhase,
  encodeFuelKind,
  fireCellKey,
  FireSim,
} from '../../world/fire';
import type { Objects } from '../../world/objects';
import type { WorldContext, WorldModule } from './context';

/** Compact tuple for one fire cell update: [gx, gy, gz, phaseCode, fuelCode, intensity0..100, x, y, z]. */
export type FireCellWire = readonly [
  gx: number,
  gy: number,
  gz: number,
  phase: number,
  fuel: number,
  intensityQ: number,
  x: number,
  y: number,
  z: number,
];

export type FireSyncEvent =
  | { t: 'fire_cells'; cells: FireCellWire[] }
  | { t: 'fire_ext'; at: [number, number, number]; r: number };

export const FIRE_WIRE: Readonly<Record<FireSyncEvent['t'], WireClass>> = {
  // A fact, not a picture: a cell's burn-out (`ash`/`unlit`) is only ever sent once, and a guest never ends a cell on its
  // own, so a peer that was left out would keep a fire burning on its screen for good.
  fire_cells: 'fact',
  fire_ext: 'fact',
};

const FLUSH_INTERVAL_MS = 100;
const MAX_CELLS_PER_FLUSH = 16;
const MAX_CELLS_PER_PACKET = 48;
const SNAPSHOT_CHUNK = 24;

const _extPos = new THREE.Vector3();

const q2 = (n: number): number => Math.round(n * 100) / 100;

export function packFireCell(
  gx: number,
  gy: number,
  gz: number,
  phase: FirePhase,
  fuel: FuelKind,
  intensity: number,
  x: number,
  y: number,
  z: number,
): FireCellWire {
  return [
    Math.trunc(gx),
    Math.trunc(gy),
    Math.trunc(gz),
    encodeFirePhase(phase),
    encodeFuelKind(fuel),
    Math.max(0, Math.min(120, Math.round(intensity * 100))),
    q2(x),
    q2(y),
    q2(z),
  ];
}

export function validFireCellWire(entry: unknown): entry is FireCellWire {
  if (!Array.isArray(entry) || entry.length !== 9) return false;
  for (let i = 0; i < 9; i++) {
    const v = entry[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  }
  const [gx, gy, gz, phase, fuel, intensityQ, x, y, z] = entry as number[];
  return (
    Math.abs(gx!) <= 4000
    && Math.abs(gy!) <= 1000
    && Math.abs(gz!) <= 4000
    && phase! >= 0 && phase! <= 5
    && fuel! >= 0 && fuel! <= 5
    && intensityQ! >= 0 && intensityQ! <= 150
    && Math.abs(x!) <= 20000
    && Math.abs(y!) <= 5000
    && Math.abs(z!) <= 20000
  );
}

export class FireNet implements WorldModule {
  readonly stats = { sentBatches: 0, sentCells: 0, receivedCells: 0, extinguished: 0, snapshots: 0 };
  private fire: FireSim | null = null;
  private readonly pending = new Map<number, FireCellWire>();
  private nextFlush = 0;
  private readonly snapBuf: {
    gx: number; gy: number; gz: number;
    phase: FirePhase; fuel: FuelKind; intensity: number;
    x: number; y: number; z: number;
  }[] = [];

  constructor(private readonly w: WorldContext) {
    w.router.guest('fire_cells', event => this.onGuestCells(event));
    w.router.guest('fire_ext', event => this.onGuestExtinguish(event));
  }

  begin(): void {
    const objects = this.w.ctx.world?.objects as Objects | undefined;
    const fire = objects?.fire;
    if (!(fire instanceof FireSim)) return;
    this.fire = fire;
    if (this.w.hosting) {
      fire.remoteControlled = false;
      fire.setCoupling({
        onSyncCell: (gx, gy, gz, phase, fuel, intensity, x, y, z) => {
          this.pending.set(fireCellKey(gx, gy, gz), packFireCell(gx, gy, gz, phase, fuel, intensity, x, y, z));
        },
        onSyncExtinguish: (x, y, z, radius) => {
          if (!this.w.ready) return;
          this.w.send({ t: 'fire_ext', at: [q2(x), q2(y), q2(z)], r: q2(radius) });
        },
      });
    } else {
      fire.remoteControlled = true;
    }
  }

  update(now: number): void {
    if (!this.w.hosting || !this.w.ready || this.pending.size === 0) return;
    if (now < this.nextFlush) return;
    this.nextFlush = now + FLUSH_INTERVAL_MS;

    const batch: FireCellWire[] = [];
    for (const [key, cell] of this.pending) {
      batch.push(cell);
      this.pending.delete(key);
      if (batch.length >= MAX_CELLS_PER_FLUSH) break;
    }
    if (batch.length === 0) return;
    this.stats.sentBatches++;
    this.stats.sentCells += batch.length;
    this.w.send({ t: 'fire_cells', cells: batch });
  }

  catchUp(id: string): void {
    if (!this.w.hosting || !this.fire) return;
    this.fire.snapshotCells(this.snapBuf);
    if (this.snapBuf.length === 0) return;
    this.stats.snapshots++;
    for (let i = 0; i < this.snapBuf.length; i += SNAPSHOT_CHUNK) {
      const end = Math.min(this.snapBuf.length, i + SNAPSHOT_CHUNK);
      const chunk: FireCellWire[] = [];
      for (let j = i; j < end; j++) {
        const c = this.snapBuf[j]!;
        chunk.push(packFireCell(c.gx, c.gy, c.gz, c.phase, c.fuel, c.intensity, c.x, c.y, c.z));
      }
      this.w.send({ t: 'fire_cells', cells: chunk }, id);
    }
    this.snapBuf.length = 0;
  }

  private onGuestCells(event: Extract<FireSyncEvent, { t: 'fire_cells' }>): void {
    if (!this.fire || !Array.isArray(event.cells)) return;
    const count = Math.min(event.cells.length, MAX_CELLS_PER_PACKET);
    for (let i = 0; i < count; i++) {
      const entry = event.cells[i];
      if (!validFireCellWire(entry)) continue;
      const [gx, gy, gz, phaseCode, fuelCode, intensityQ, x, y, z] = entry;
      this.fire.applyRemoteCell(
        gx, gy, gz,
        decodeFirePhase(phaseCode),
        decodeFuelKind(fuelCode),
        intensityQ / 100,
        x, y, z,
      );
      this.stats.receivedCells++;
    }
  }

  private onGuestExtinguish(event: Extract<FireSyncEvent, { t: 'fire_ext' }>): void {
    if (!this.fire || !Array.isArray(event.at) || event.at.length !== 3) return;
    const [x, y, z] = event.at;
    const r = event.r;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(r) || r <= 0 || r > 60) return;
    this.fire.extinguishRadius(_extPos.set(x, y, z), r);
    this.stats.extinguished++;
  }

  dispose(): void {
    if (this.fire) {
      this.fire.remoteControlled = false;
      this.fire.setCoupling({ onSyncCell: undefined, onSyncExtinguish: undefined });
      this.fire = null;
    }
    this.pending.clear();
    this.snapBuf.length = 0;
  }
}
