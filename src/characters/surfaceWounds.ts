import { DevFlags } from '../core/devflags';
import { Gore5 } from '../core/gore5';
import { Gore4 } from '../core/gore4';
import type { WoundHit } from '../core/contracts';
import { OrganTracks } from './anatomy/organTracks';
import { Gore8 } from '../core/gore8';
import { partSolids } from './anatomy/solidDamage';
import { Gore6 } from '../core/gore6';
import { HumanoidBone as B } from './rig';
import { cutsSolid, lineLoad, MaterialCuts, type SectionCuts } from './anatomy/cutField';
import type { Object3D, Vector3 } from 'three';
import { Family, type DamageFamily } from '../gore/damageFamily';
import { BodyVolumes, type VolumeState } from './anatomy/volumeField';
import { VOLUME_TEXELS, type VolumeShape } from './anatomy/volumeShape';
import { BONE_TEXTURE_SIZE, EXTRA_ALL, EXTRA_DRAW, EXTRA_IDENTITY, EXTRA_ROAD, EXTRA_VOLUME, EXTRA_WOUNDS, HISTORY_FIRST, HISTORY_HEAD } from './anatomy/glsl';
import { CutHistory } from './anatomy/cutHistory';
import { RoadContact } from './anatomy/roadContact';
import { canLoad, cutSpokes, TISSUE_SETTLE, TissueField, type TissueFrame } from './anatomy/tissueField';
import { imprint } from './anatomy/imprint';
import { SWEEP_MARK } from './anatomy/traverse';
import { crossCut, incision, retracedCuts, sameCut } from './anatomy/incision';
import { findIsland } from './anatomy/islandTopology';
import type { Island } from './anatomy/islandShape';
import { DamageMemory, removesMaterial, type DamageCell } from './anatomy/damageMemory';
import { WoundRegion, newWoundSpec, MAX_WOUNDS, WOUND_TEXELS, WoundBook, WoundKind, TEAR_SHIFT, type WoundKindId, type WoundSpec } from './anatomy/wounds';

const EMPTY: readonly DamageCell[] = [];
type SurfaceSnapshot = ReturnType<WoundBook['save']> & {
  tracks?: Float32Array; damage?: Float32Array; identity?: Float32Array; motion?: TissueFrame; bulk?: VolumeState[]; cuts?: SectionCuts[];
  road?: Float32Array; history?: Float32Array; primaryAt?: number; scope?: number;
};

/** Keep a fresh impact on its own surface. Merging into a distant slot can drag the only mark off the shot. */
export class SurfaceWoundBook extends WoundBook {
  constructor(private readonly texels: Float32Array, private readonly first: number, private readonly upload: (count: number) => void,
      private readonly anatomy?: { readonly volumes?: readonly VolumeShape[]; readonly bindPositions?: readonly Vector3[] }, private readonly hidden?: Uint8Array,
      private readonly bones?: readonly Object3D[]) {
    super(texels, first, upload);
  }

  private damage?: DamageMemory;
  tracks?: OrganTracks;
  displayTracks = false;
  collectingTracks = false;

  /** Leave skin patch and tissue timing alone. Only the additional
   * fitted sections need a fresh pass at the end of a volley. */
  exposeTracks(): void {
    if (!this.tracks || (this.displayTracks && !this.collectingTracks)) return;
    this.collectingTracks = false;
    this.displayTracks = true;
    if (!this.refit) this.refit = this.lineRefit = true;
  }

  /** Record each shot independently of skin merging. Defer the mesh until
   * a tear, a broad mouth or an explicit opening can expose the inside. */
  projectile(hit: WoundHit): void {
    if (!Gore8.organs || !this.damage || !this.bones || !this.anatomy?.bindPositions || hit.bone > B.chest) return;
    if (hit.boreDepth && hit.boreRadius) {
      (this.tracks ??= new OrganTracks()).add(hit, this.bones, this.anatomy.bindPositions);
    } else if (hit.kind !== WoundKind.exit || hit.trackDepth === undefined || !this.tracks) return;
    const cell = this.cells.find(c => c.slot === this.struck);
    if (cell) cell.ballistic = true;
    if (hit.radius >= 0.025 || this.hasPatches) this.displayTracks = true;
    if (this.collectingTracks) return;
    if (!this.refit && (this.displayTracks || this.hasPatches)) this.refit = this.lineRefit = true;
  }
  private tissue?: TissueField;
  private bulk?: BodyVolumes;
  private cuts?: MaterialCuts;
  private history?: CutHistory;
  get retainedCuts(): number { return this.history?.count ?? 0; }
  get retainedPunctures(): number { return this.history?.punctures ?? 0; }
  get retainedSites(): ReadonlySet<DamageCell> | undefined { return this.history?.sites; }

  private retainPunctures(): void {
    if (!Gore6.history || !Gore6.punctures || this.count < MAX_WOUNDS || !this.damage) return;
    const first = this.first + (EXTRA_DRAW - EXTRA_WOUNDS) * 4;
    this.oldCuts()?.refresh(this.cells, first, this.scope, this.hidden);
  }

  private historyHead(): number {
    if (!Gore6.history || this.texels.length !== BONE_TEXTURE_SIZE ** 2 * 4 ||
        this.first + (EXTRA_DRAW - EXTRA_WOUNDS) * 4 > HISTORY_FIRST * 4) return this.texels.length;
    return HISTORY_HEAD * 4;
  }

  private oldCuts(): CutHistory | undefined {
    const start = this.historyHead();
    if (start < this.texels.length) return this.history ??= new CutHistory(this.texels, start, end => this.bulk?.limitPlanes(end));
  }
  get materialCuts(): MaterialCuts | undefined { return this.cuts; }
  private scope = -1;

  private volume(): BodyVolumes | undefined {
    if (this.bulk) return this.bulk;
    if (!Gore5.bulk || !Gore5.tissue || !this.anatomy || DevFlags.cavitation <= 0) return;
    const at = this.first + (EXTRA_VOLUME - EXTRA_WOUNDS) * 4;
    if (at + VOLUME_TEXELS * 4 > this.texels.length) return;
    const shapes = this.anatomy.volumes;
    if (!shapes) return;
    // Only a full instance texture owns its unused tail. A compact
    // snapshot or a subarray can have different data immediately after it.
    const tail = this.texels.length === BONE_TEXTURE_SIZE ** 2 * 4
      ? this.first + (EXTRA_DRAW - EXTRA_WOUNDS) * 4 : this.texels.length;
    return this.bulk = new BodyVolumes(shapes, this.texels, at, this.hidden, this.bones, tail, this.history?.start ?? this.historyHead());
  }

  get lastTissueAt(): number {
    return this.tissue?.lastTissueAt ?? -Infinity;
  }
  private primaryAt = -Infinity;
  get secondaryMotion(): boolean {
    return Gore6.landing && this.lastTissueAt - this.primaryAt > 0.12;
  }

  /** Reload material already on the body. Do not allocate a wound, alter
   * wear, restart an old cavity, or advance a contact before it occurred. */
  press(now: number, bone: number, point: Vector3, inward: Vector3, drag: Vector3, strength: number, seconds = 0): boolean {
    const bind = this.anatomy?.bindPositions?.[bone];
    if (!Gore6.landing || !this.count || !bind || !this.bones?.[bone] || this.hidden?.[bone] ||
        !(this.scope & (1 << bone)) || !DevFlags.underSkin || DevFlags.cavitation <= 0 || DevFlags.insideCap <= 0) return false;
    const bulk = this.volume();
    if (!bulk?.coupled) return false;
    this.tissue?.beforeMaterialChange(now);
    bulk.cuts = this.cuts;
    if (!bulk.press(now, bone, bind, point, inward, drag, strength, this.cells, this.scope, seconds)) return false;
    this.tissue ??= new TissueField(this.texels, this.first + (EXTRA_ALL - EXTRA_WOUNDS) * 4);
    this.tissue.connect(bulk);
    return true;
  }
  stepTissue(now: number, close = true): boolean {
    if (!this.tissue?.update(now, close)) return false;
    this.bulk?.update(now, close && this.lastTissueAt !== -Infinity, this.scope);
    if (Gore6.plastic && this.bulk) this.tissue.showRest(this.bulk.hasSet);
    return true;
  }

  /** A saved or transferred piece may already be asleep. Reconstruct its
   * resting outline from its own rows even if there is no motion frame. */
  private restoreShape(now: number): void {
    if (!Gore6.plastic || !this.cuts?.sections.some(s => !!s?.rest)) return;
    const bulk = this.volume();
    if (!bulk?.coupled) return;
    bulk.cuts = this.cuts;
    bulk.update(now, true, this.scope);
    this.tissue ??= new TissueField(this.texels, this.first + (EXTRA_ALL - EXTRA_WOUNDS) * 4);
    this.tissue.connect(bulk);
    this.tissue.showRest(bulk.hasSet);
  }
  beforeSplit(now: number): void {
    this.tissue?.beforeMaterialChange(now);
  }

  chainChanged(now: number, restored: boolean): void {
    if (this.hidden) this.tissue?.removeHidden(this.hidden);
    this.bulk?.chainChanged(now, this.cells, restored);
    this.restoreShape(now);
    this.retainPunctures();
  }
  private identity?: Float32Array;
  road?: RoadContact;

  private roadMark(): RoadContact | undefined {
    if (this.road) return this.road;
    const at = this.first + (EXTRA_ROAD - EXTRA_WOUNDS) * 4;
    if (!Gore6.identity || !this.anatomy?.bindPositions || at + 8 > this.texels.length) return;
    return this.road = new RoadContact(this.texels.subarray(at, at + 8), this.anatomy.bindPositions, () => this.upload(this.count));
  }

  private restoreRoad(saved?: Float32Array, chain?: Uint8Array): void {
    this.road?.data.fill(0);
    this.road = undefined;
    if (saved && (!chain || chain[Math.floor(saved[7]!) - 1])) this.roadMark()?.data.set(saved);
  }

  /** A view into the skeleton's existing upload. The snapshot prefix stops
   * before the transient cavity, so save and adopt the used records explicitly. */
  private marks(): Float32Array | undefined {
    if (this.identity) return this.identity;
    const at = this.first + (EXTRA_IDENTITY - EXTRA_WOUNDS) * 4;
    if (!Gore4.identity || at + MAX_WOUNDS * 4 > this.texels.length) return;
    return this.identity = this.texels.subarray(at, at + MAX_WOUNDS * 4);
  }
  damageRevision = 0;

  get cells(): readonly DamageCell[] {
    return this.damage?.cells ?? EMPTY;
  }

  override add(wound: WoundSpec, surface = false, bone = -1, family: DamageFamily = Family.none, now = 0,
               travel?: Vector3, close = true, traverse = false): void {
    this.tissue?.beforeMaterialChange(now);
    const memory = Gore4.anatomy && removesMaterial(wound) ? (this.damage ??= new DamageMemory()) : undefined;
    const line = Gore4.tissue && !surface && wound.kind === WoundKind.gash && family === Family.edge;
    const prior = memory?.find(wound, surface, bone, line
      ? c => sameCut(c, wound.hx, wound.hy, wound.hz, this.texels, this.first)
      : this.incisions && !surface ? c => !this.incisions!.includes(c) : undefined);
    const count = this.count;
    if (this.damage) this.damageRevision++;
    if (!surface) {
      // A gash never merges. At capacity, spend a covered pass before
      // making one of the other distinct cuts disappear.
      if (Gore6.cutting && line && count === MAX_WOUNDS && this.retraced) {
        this.remove(31 - Math.clz32(this.retraced & -this.retraced), true);
      }
      // Keep gameplay merging and promotion on the original fallback path.
      super.add(wound);
    } else {
      const mark = this.weather(wound, memory ? prior?.loss ?? 0 : undefined, prior);
      if (this.count === MAX_WOUNDS) this.recycle();
      this.lastPromoted = false;
      this.append(mark);
    }
    const i = this.lastSlot;
    const marks = family ? this.marks() : this.identity;
    if (marks) imprint(marks, this.texels, this.first, this.count, i, family, now, travel);
    if (family === Family.vehicle && marks && Gore6.identity) {
      const road = this.roadMark();
      if (road) road.until = now + 3.5;
    }
    // After a body turns a round may leave through a developed opening.
    // Its exit still has a measured location. Keep the larger torn record
    // in charge of the lining, pressure links and the hard ends beneath it.
    const returning = Gore6.splinters && surface && wound.kind === WoundKind.exit && prior &&
      prior.slot >= 0 && prior.tear && prior.radius >= wound.radius && DevFlags.layeredWounds &&
      DevFlags.underSkin && DevFlags.tornSurfaces && !(wound.regions & (WoundRegion.cranial | WoundRegion.channel)) &&
      !wound.hx && !wound.hy && !wound.hz;
    const owner = returning ? prior.slot : i;
    const cell = memory?.strike(prior, wound, surface, bone, owner, this.kind(owner) as WoundKindId, this.radius(owner), this.depth(owner));
    const shapes = this.anatomy?.volumes;
    let sweep = false;
    if (Gore6.tissue && Gore6.cutting && shapes && cell && bone >= 0 &&
        (this.scope & (1 << bone)) && !this.hidden?.[bone] && cutsSolid(cell, wound)) {
      this.cuts ??= new MaterialCuts(shapes);
      this.cuts.strike(cell, wound);
      if (this.bulk) this.bulk.cuts = this.cuts;
      sweep = lineLoad(wound);
    }
    if (this.cuts && cell) {
      if (sweep) {
        for (const c of this.cells) if (c.bone === bone && cutSpokes(c, this.cuts)) this.refit = true;
        this.tissue?.reconnect();
      } else if (cutSpokes(cell, this.cuts)) this.refit = true;
    }
    const skull = Gore6.tissue && shapes && (bone === B.head || bone === B.neck) &&
      wound.kind <= WoundKind.gash && wound.radius >= 0.006;
    if (Gore4.tissue && cell && (canLoad(cell, wound) || sweep || skull)) {
      this.tissue ??= new TissueField(this.texels, this.first + (EXTRA_ALL - EXTRA_WOUNDS) * 4);
      const admitted = close && DevFlags.cavitation > 0;
      const bulk = admitted ? this.volume() : undefined;
      if (bulk?.coupled) {
        bulk.cuts = this.cuts;
        this.tissue.connect(bulk);
      }
      // The head has fitted facial parts and its own wound/exit treatment.
      // Use the shell for the head, never a trunk disk across that opening.
      const shellOnly = sweep || (skull && bone === B.head);
      if (!shellOnly) this.tissue.hit(cell, wound, family, now, admitted, travel, this.cells);
      // A return pass must never briefly close an existing cut. Only a
      // fresh close sweep can move the lips apart over several ticks.
      const draw = !!(traverse && Gore6.traverse && marks && bulk?.coupled && line && sweep && !prior &&
        !(wound.regions & WoundRegion.cranial));
      if (draw) marks![i * 4 + 2] += SWEEP_MARK;
      bulk?.hit(now, cell, wound, family, this.cells, this.scope, travel, sweep, draw);
      if (shellOnly && bulk?.coupled) this.tissue.connect(bulk);
      if (Gore6.landing && this.lastTissueAt === now) this.primaryAt = now;
    }
    this.contact = this.struck = memory ? owner : -1;
    if (surface && this.count > 1) this.markTears(count < MAX_WOUNDS);
    else if (count === this.count && (this.hasPatches || (this.damage && count === MAX_WOUNDS))) this.markTears();
    if (Gore8.solid && cell && this.torn && partSolids(this.cells, cell, wound, sweep, travel)) {
      if (!this.refit) this.lineRefit = true;
      this.refit = true;
    }
    if (line || this.incisions) this.score(cell, line || count === this.count);
    if (returning && !this.refit) this.refit = this.lineRefit = true;
    this.retainPunctures();
  }

  incisions?: DamageCell[];
  // Fitting the incision lips consumes struck before the loss callback.
  private contact = -1;
  /** Only the current contact may free a patch. Restoring an old wound
   * or displaying the same body at a different detail never emits one. */
  loosePatch(): Island | undefined {
    if (!Gore6.islands || this.contact < 0 || !DevFlags.underSkin || !DevFlags.tornSurfaces || !DevFlags.layeredWounds) return;
    const patch = findIsland(this.cells, this.incisions, this.contact, this.texels, this.first);
    if (patch && (this.scope & (1 << patch.bone)) && !this.hidden?.[patch.bone]) return patch;
  }

  retraced = 0;
  lineRefit = false;
  private score(contact?: DamageCell, refresh = true): void {
    const refitting = this.refit;
    if (refresh) {
      const lines = Gore4.tissue && DevFlags.underSkin && DevFlags.tornSurfaces && DevFlags.layeredWounds && this.identity
        ? this.cells.filter(c => (!Gore6.cutting || (this.scope & (1 << c.bone))) &&
          incision(c, this.identity, this.texels, this.first)) : undefined;
      this.incisions = lines?.length ? lines.sort((a, b) => b.slot - a.slot) : undefined;
      this.retraced = Gore6.cutting && this.incisions
        ? retracedCuts(this.incisions, this.texels, this.first, this.identity!, this.count) : 0;
      if (this.incisions) this.refit = true;
    }
    if (this.incisions && contact) for (const c of this.incisions) {
      if (c === contact) {
        for (const other of this.cells) crossCut(c, other, this.texels, this.first);
      } else if (crossCut(c, contact, this.texels, this.first)) this.refit = true;
    }
    if (this.refit && !refitting) this.lineRefit = true;
  }

  /** Which of the current precise openings have lost the strip of material between them.
   * The texels carry the answer to a detached part or restored body. Only a changed book
   * needs to refit the close-up folds. */
  torn = false;
  refit = false;
  archived = false;
  /** An impulse belongs to a contact, never to adopting or restoring a book. */
  struck = -1;
  get hasPatches(): boolean { return this.torn || this.archived || !!this.incisions; }

  override clear(): void {
    super.clear();
    this.primaryAt = -Infinity;
    this.history?.clear();
    this.restoreRoad();
    this.tissue?.clear();
    this.bulk?.clear();
    this.scope = -1;
    this.identity?.fill(0);
    this.damage = undefined;
    this.collectingTracks = false;
    this.tracks = undefined;
    this.displayTracks = false;
    this.cuts = undefined;
    if (this.bulk) this.bulk.cuts = undefined;
    this.incisions = undefined;
    this.retraced = 0;
    this.lineRefit = false;
    this.damageRevision++;
    this.contact = this.struck = -1;
    this.archived = this.torn = this.refit = false;
  }

  private resume(frame: TissueFrame | undefined, now: number): void {
    if (!Gore5.tissue || !frame || !this.damage ||
        !frame.sites.some(site => now >= site.born && now - site.born < TISSUE_SETTLE)) return;
    this.tissue ??= new TissueField(this.texels, this.first + (EXTRA_ALL - EXTRA_WOUNDS) * 4);
    this.tissue.resume(frame, this.cells, now);
  }

  private resumeBulk(state: VolumeState[] | undefined, now: number): void {
    if (!state) return;
    const volume = this.volume();
    if (!volume || (!volume.coupled && this.lastTissueAt === -Infinity)) return;
    volume.cuts = this.cuts;
    volume.resume(now, state, this.scope, this.cells);
    if (volume.coupled && volume.born !== -Infinity) {
      this.tissue ??= new TissueField(this.texels, this.first + (EXTRA_ALL - EXTRA_WOUNDS) * 4);
      this.tissue.connect(volume);
      if (this.cuts) this.tissue.reconnect();
    }
  }

  override adopt(from: WoundBook, chain?: Uint8Array, now?: number): void {
    this.primaryAt = from instanceof SurfaceWoundBook ? from.primaryAt : -Infinity;
    if (chain && now !== undefined && from instanceof SurfaceWoundBook) from.beforeSplit(now);
    super.adopt(from);
    this.tissue?.clear();
    this.bulk?.clear();
    this.scope = -1;
    this.identity?.fill(0);
    if (from instanceof SurfaceWoundBook && from.identity) this.marks()?.set(from.identity);
    this.restoreRoad(from instanceof SurfaceWoundBook ? from.road?.data : undefined, chain);
    const past = from instanceof SurfaceWoundBook ? from.history?.save() : undefined;
    if (past) this.oldCuts()?.load(past, chain);
    else this.history?.clear();
    this.collectingTracks = false;
    this.tracks = from instanceof SurfaceWoundBook && from.tracks && (!chain || chain[B.chest])
      ? new OrganTracks(from.tracks.save()) : undefined;
    this.displayTracks = !!this.tracks && from instanceof SurfaceWoundBook && from.displayTracks;
    this.damage = Gore4.anatomy && from instanceof SurfaceWoundBook && from.damage ? new DamageMemory(from.damage) : undefined;
    this.cuts = undefined;
    if (this.bulk) this.bulk.cuts = undefined;
    if (chain) {
      this.scope = 0;
      for (let i = 0; i < Math.min(17, chain.length); i++) if (chain[i]) this.scope |= 1 << i;
      if (from instanceof SurfaceWoundBook && from.cuts && this.anatomy?.volumes) {
        this.cuts = new MaterialCuts(this.anatomy.volumes, from.cuts.sections.filter((c): c is SectionCuts => !!c), this.scope);
      }
      if (now !== undefined && from instanceof SurfaceWoundBook) {
        this.resume(from.tissue?.capture(now, chain), now);
        this.resumeBulk(from.bulk?.capture(now, this.scope), now);
      }
    }
    this.damageRevision++;
    this.contact = this.struck = -1;
    this.markTears();
    if (this.displayTracks && !this.refit) this.refit = this.lineRefit = true;
    this.score();
    this.retainPunctures();
    this.restoreShape(now ?? 0);
  }

  override save(now?: number): SurfaceSnapshot {
    const saved: SurfaceSnapshot = super.save();
    if (this.scope !== -1) saved.scope = this.scope;
    if (this.identity && this.count) saved.identity = this.identity.slice(0, this.count * 4);
    if (this.road && this.road.bone >= 0) saved.road = this.road.data.slice();
    if (this.tracks) saved.tracks = this.tracks.save();
    if (this.damage) saved.damage = this.damage.save();
    if (this.history?.count) saved.history = this.history.save();
    if (this.cuts) {
      const cuts = this.cuts.save();
      if (cuts) saved.cuts = cuts;
    }
    const motion = now !== undefined ? this.tissue?.capture(now) : undefined;
    if (motion) saved.motion = motion;
    if (now !== undefined && (motion || this.bulk?.coupled)) {
      const state = this.bulk?.capture(now, this.scope);
      if (state) saved.bulk = state;
      if ((motion || state) && Number.isFinite(this.primaryAt)) saved.primaryAt = this.primaryAt;
    }
    return saved;
  }

  override load(saved: SurfaceSnapshot, now?: number): void {
    super.load(saved);
    this.primaryAt = saved.primaryAt ?? -Infinity;
    this.tissue?.clear();
    this.bulk?.clear();
    this.scope = saved.scope ?? -1;
    this.identity?.fill(0);
    if (saved.identity) this.marks()?.set(saved.identity);
    this.restoreRoad(saved.road);
    if (saved.history) this.oldCuts()?.load(saved.history);
    else this.history?.clear();
    this.collectingTracks = false;
    this.tracks = saved.tracks ? new OrganTracks(saved.tracks) : undefined;
    this.damage = Gore4.anatomy && saved.damage ? new DamageMemory(saved.damage) : undefined;
    this.displayTracks = !!this.tracks && this.cells.some(c => c.ballistic && c.radius >= 0.025);
    this.cuts = Gore6.tissue && Gore6.cutting && saved.cuts && this.anatomy?.volumes
      ? new MaterialCuts(this.anatomy.volumes, saved.cuts, this.scope) : undefined;
    if (this.bulk) this.bulk.cuts = this.cuts;
    if (now !== undefined) {
      this.resume(saved.motion, now);
      this.resumeBulk(saved.bulk, now);
    }
    this.damageRevision++;
    this.contact = this.struck = -1;
    this.markTears();
    if (this.displayTracks && !this.refit) this.refit = this.lineRefit = true;
    this.score();
    this.retainPunctures();
    this.restoreShape(now ?? 0);
  }

  protected override remove(i: number, ordered = false): void {
    if (Gore6.history && Gore6.cutting && this.count === MAX_WOUNDS && this.incisions && !(this.retraced & (1 << i))) {
      const c = this.incisions.find(line => line.slot === i);
      if (c && (this.scope & (1 << c.bone)) && !this.hidden?.[c.bone]) {
        this.oldCuts()?.retire(this.first + i * WOUND_TEXELS * 4, c);
      }
    }
    super.remove(i, ordered);
    if (this.identity) {
      const last = this.count;
      this.identity.copyWithin(i * 4, (ordered ? i + 1 : last) * 4, (last + 1) * 4);
      this.identity.fill(0, last * 4, (last + 1) * 4);
    }
    this.damage?.remove(i, this.count, ordered);
  }

  private markTears(appended = false): void {
    this.lineRefit = false;
    const enabled = DevFlags.underSkin && DevFlags.layeredWounds && DevFlags.tornSurfaces;
    if (!enabled && !this.hasPatches && appended) return;
    const d = this.texels;
    const step = WOUND_TEXELS * 4;
    const end = this.first + this.count * step;
    // On append only compare the new mark. Merging, restoring and recycling have to
    // revisit the surviving pairs. An unrelated contact leaves the fitted mesh intact.
    const extend = appended && enabled;
    if (!extend) {
      this.torn = false;
      // Reconsider retired sites only on slot replacement or restore.
      this.archived = enabled && this.cells.some(c => c.surface && !c.visible);
      this.refit = this.archived;
    }
    for (let a = extend ? end - step : this.first; a < end; a += step) {
      const code = Math.floor(d[a + 11]!);
      d[a + 11] -= (code >> TEAR_SHIFT) << TEAR_SHIFT;
      if (!enabled || !canTear(d, a, code)) continue;
      for (let b = this.first; b < a; b += step) {
        const other = Math.floor(d[b + 11]!);
        if (!canTear(d, b, other) || !((code & other) >> 3 & WoundRegion.all)) continue;
        const dx = d[a]! - d[b]!, dy = d[a + 1]! - d[b + 1]!, dz = d[a + 2]! - d[b + 2]!;
        const r = Math.min(0.074, d[a + 7]! + d[b + 7]! + 0.004);
        const dsq = dx * dx + dy * dy + dz * dz;
        if (dsq >= r * r) continue;
        const ax = d[a + 8]!, ay = d[a + 9]!, az = d[a + 10]!;
        const bx = d[b + 8]!, by = d[b + 9]!, bz = d[b + 10]!;
        const l = Math.hypot(ax, ay, az), m = Math.hypot(bx, by, bz);
        if (ax * bx + ay * by + az * bz <= 0.57 * l * m) continue;
        // Opposite sides, and stacked parallel layers of a thin sleeve, must stay separate.
        // A curve can turn between contacts, but its chord runs across their average normal.
        const gap = (dx * ax + dy * ay + dz * az) / l + (dx * bx + dy * by + dz * bz) / m;
        if (Math.abs(gap) > 0.006 + 0.43 * Math.sqrt(dsq)) continue;
        if (d[a + 11]! < (3 << TEAR_SHIFT)) d[a + 11] += 1 << TEAR_SHIFT;
        if (d[b + 11]! < (3 << TEAR_SHIFT)) d[b + 11] += 1 << TEAR_SHIFT;
        this.torn = this.refit = true;
      }
    }
    // A once-detached edge stays detached when duplicate marks are recycled.
    // A neighbour alone does not count as another strike at this opening.
    for (const cell of this.cells) {
      if (cell.slot < 0) continue;
      const a = this.first + cell.slot * step;
      const code = Math.floor(d[a + 11]!);
      // Growing through the original size ceiling can coincide with a
      // change of interior detail. Keep the measured owner on the new
      // mesh instead of exposing an older, smaller copy of the opening.
      const developed = Gore8.solid && cell.surface && cell.hits >= 3 && cell.tear > 0;
      cell.tear = code >> TEAR_SHIFT;
      // A lone split uses the existing surface shader. Moving the creation
      // of THREE meshes earlier changes UUID draws during a multi-hit event.
      if (!enabled || cell.hits < 2 || !canTear(d, a, code, developed ? 0.084 : 0.06)) continue;
      const stage = Math.min(3, cell.hits - 1);
      if (stage <= cell.tear) continue;
      d[a + 11] += (stage - cell.tear) << TEAR_SHIFT;
      cell.tear = stage;
      if (cell.radius > 0.06 && !this.refit) this.lineRefit = true;
      this.torn = this.refit = true;
    }
  }

  private readonly worn = newWoundSpec();

  /** Use prior openings on the same face of the same body part. Working in
   * bind space makes this survive pose changes, severing and corpse baking.
   * Only the new visual cut grows. Nothing reports a gameplay promotion. */
  private weather(w: WoundSpec, loss?: number, prior?: DamageCell): WoundSpec {
    if (w.depth <= 0 || w.hx || w.hy || w.hz || w.regions & WoundRegion.channel) return w;
    if (w.regions & WoundRegion.cranial) {
      // Recede around a measured entry without turning it into a torso tear.
      // The fitted face owns the outline, depth, exit and any missing pieces.
      if (!prior || !DevFlags.woundGrowth || (w.kind !== WoundKind.hole && w.kind !== WoundKind.crater)
        || (prior.kind !== WoundKind.hole && prior.kind !== WoundKind.crater)) return w;
      const out = Object.assign(this.worn, w);
      const margin = 0.004 * (1 - prior.skin) + 0.006 * (1 - prior.muscle) + 0.004 * (1 - prior.boneIntegrity);
      out.radius = Math.max(w.radius, Math.min(w.limit, Math.max(prior.radius, w.radius + margin)));
      out.ragged += (1 - out.ragged) * Math.min(1, prior.loss / 4);
      return out;
    }
    const layers = DevFlags.layeredWounds;
    if (w.kind === WoundKind.crater && layers) {
      const out = Object.assign(this.worn, w);
      out.regions |= WoundRegion.impact;
      if (prior && DevFlags.woundGrowth) this.grow(out, prior.loss, prior);
      return out;
    }
    if (w.kind !== WoundKind.hole || (!layers && !DevFlags.woundGrowth)) return w;
    // The outer material breaks back a few millimetres beyond a small contact.
    // Keep the input immutable: gameplay, the exit and the blood walker each use it.
    const out = Object.assign(this.worn, w);
    if (layers) {
      out.regions |= WoundRegion.impact;
      const breakBack = Math.min(w.radius * 0.42, 0.0055, Math.max(0, (0.031 - w.radius) * 0.5));
      out.radius = Math.max(w.radius, Math.min(w.limit, w.radius + breakBack));
      out.ragged = Math.max(0.56, w.ragged);
    }
    if (!DevFlags.woundGrowth) return out;
    if (loss !== undefined) {
      if (loss > 0) this.grow(out, loss, prior);
      return out;
    }
    // Original 32-mark comparison when structural memory is switched off.
    let wear = 0;
    const d = this.texels;
    for (let i = 0; i < this.count && wear < 4; i++) {
      const o = this.first + i * WOUND_TEXELS * 4;
      const code = Math.floor(d[o + 11]!);
      if ((code & 7) !== WoundKind.hole && (code & 7) !== WoundKind.crater) continue;
      const regions = code >> 3;
      if (!(regions & w.regions & WoundRegion.all) || regions & WoundRegion.cranial) continue;
      if (d[o + 4] || d[o + 5] || d[o + 6]) continue;
      const dx = w.cx - d[o]!, dy = w.cy - d[o + 1]!, dz = w.cz - d[o + 2]!;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const reach = Math.min(0.065, out.radius + d[o + 7]! + 0.012);
      if (dist2 >= reach * reach) continue;
      const ax = d[o + 8]!, ay = d[o + 9]!, az = d[o + 10]!;
      if (ax * w.nx + ay * w.ny + az * w.nz <= 0.55 * Math.hypot(ax, ay, az)) continue;
      wear += 1 - dist2 / (reach * reach);
    }
    if (wear > 0) this.grow(out, wear);
    return out;
  }

  private grow(out: WoundSpec, wear: number, prior?: DamageCell): void {
    const load = Math.min(1, wear / 4);
    out.radius = Math.max(out.radius, Math.min(out.limit, Math.max(prior?.radius ?? 0, out.radius * (1 + 1.35 * load))));
    out.ragged += (1 - out.ragged) * load;
    out.depth = Math.max(prior?.depth ?? 0, out.depth + Math.min(0.035, Math.max(0, 0.2 - out.depth)) * load);
    if (wear >= 2.5 && out.radius >= 0.024) out.kind = WoundKind.crater;
  }

  private recycle(): void {
    let oldest = 0;
    let best = Infinity;
    for (let i = 0; i < this.count; i++) {
      const kind = this.kind(i);
      // Keep torn-open wounds and cuts before small paint and punctures. Equal sizes keep their age order.
      const priority = kind === WoundKind.graze ? 0 : kind === WoundKind.hole || kind === WoundKind.dent ? 1 : 2;
      const score = priority + this.radius(i) + (this.damage?.priority(i) ?? 0);
      if (score >= best) continue;
      oldest = i;
      best = score;
    }
    this.remove(oldest, true);
  }
}

function canTear(d: Float32Array, i: number, code: number, limit = 0.042): boolean {
  const kind = code & 7, region = code >> 3;
  return (kind === WoundKind.hole || kind === WoundKind.crater) && !!(region & WoundRegion.impact)
    && !(region & (WoundRegion.cranial | WoundRegion.channel)) && (region & WoundRegion.all) !== WoundRegion.all
    && d[i + 7]! >= 0.008 && d[i + 7]! <= limit && !d[i + 4] && !d[i + 5] && !d[i + 6];
}
