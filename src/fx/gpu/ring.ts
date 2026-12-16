import * as THREE from 'three';

/**
 * Fixed-size ring of per-instance spawn records, one interleaved buffer per draw call.
 *
 * Emission writes one record at the head. The vertex shader computes motion from spawn data
 * and time. A rare late edit uploads only its affected records. A full ring overwrites its
 * oldest record, which is the oldest-out eviction the 30k budget depends on.
 */
export class InstanceRing<O extends THREE.Mesh | THREE.LineSegments = THREE.Mesh> {
  readonly stride: number;
  readonly data: Float32Array;
  readonly geometry: THREE.InstancedBufferGeometry;
  object!: O;

  /** Offset of the birth time and lifetime inside a record, for the live count. */
  birthAt = 3;
  lifeAt = 7;

  readonly deaths: Float64Array;
  readonly orderIndependent: boolean;

  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private head = 0;
  private high = 0;
  private nextDeath = Infinity;
  private nextPack = -Infinity;
  private pendingStart = 0;
  private pendingCount = 0;
  private tags: Uint32Array | null = null;
  private allocTag = 0;
  private readonly edits: number[] = [];
  private dirtyMin: number;
  private dirtyMax = -1;

  constructor(
    base: THREE.BufferGeometry,
    readonly cap: number,
    attributes: readonly string[],
    orderIndependent = false,
    /** For alpha layers whose appearance is independent of slot number. */
    private readonly packInOrder = false,
  ) {
    this.stride = attributes.length * 4;
    this.data = new Float32Array(cap * this.stride);
    this.deaths = new Float64Array(cap);
    this.deaths.fill(-Infinity);
    this.orderIndependent = orderIndependent;
    this.dirtyMin = cap;
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, this.stride, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);

    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.attributes[name]!);
    attributes.forEach((name, i) => {
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4, false));
    });
    g.instanceCount = 0;
    this.geometry = g;
  }

  /** Tags subsequent allocations with `tag` (0 = untagged) so one burst can be surgically despawned later. */
  setAllocTag(tag: number): void {
    this.allocTag = tag;
    if (tag !== 0 && !this.tags) this.tags = new Uint32Array(this.cap);
  }

  /** Immediately kills every record in this ring tagged with `tag` (including future-born staggered records). */
  killTag(tag: number): number {
    if (tag === 0 || !this.tags || this.high === 0) return 0;
    const tags = this.tags;
    const deaths = this.deaths;
    const data = this.data;
    const s = this.stride;
    const lifeAt = this.lifeAt;
    let killed = 0;
    for (let i = 0; i < this.high; i++) {
      if (tags[i] !== tag) continue;
      tags[i] = 0;
      deaths[i] = -Infinity;
      data[i * s + lifeAt] = 0;
      if (i < this.dirtyMin) this.dirtyMin = i;
      if (i > this.dirtyMax) this.dirtyMax = i;
      killed++;
    }
    return killed;
  }

  /** Visits every slot tagged with `tag`. When `fn` returns true, clears its tag and marks it dirty for upload. */
  forEachTag(tag: number, fn: (slot: number, offset: number) => boolean): number {
    if (tag === 0 || !this.tags || this.high === 0) return 0;
    const tags = this.tags;
    const s = this.stride;
    let touched = 0;
    for (let i = 0; i < this.high; i++) {
      if (tags[i] !== tag) continue;
      if (fn(i, i * s)) {
        tags[i] = 0;
        if (i < this.dirtyMin) this.dirtyMin = i;
        if (i > this.dirtyMax) this.dirtyMax = i;
        touched++;
      }
    }
    return touched;
  }

  /** Visits every slot tagged with `tag` without clearing the tag; marks dirty for upload whenever `fn` returns true. */
  updateTag(tag: number, fn: (slot: number, offset: number) => boolean): number {
    if (tag === 0 || !this.tags || this.high === 0) return 0;
    const tags = this.tags;
    const s = this.stride;
    let touched = 0;
    for (let i = 0; i < this.high; i++) {
      if (tags[i] !== tag) continue;
      if (fn(i, i * s)) {
        if (i < this.dirtyMin) this.dirtyMin = i;
        if (i > this.dirtyMax) this.dirtyMax = i;
        touched++;
      }
    }
    return touched;
  }

  /** Reserves the next record and returns its float offset. `death` is on the ring's own clock. */
  alloc(death: number): number {
    const slot = this.head;
    this.head = slot + 1 === this.cap ? 0 : slot + 1;
    if (slot >= this.high) this.high = slot + 1;
    this.deaths[slot] = death;
    if (this.tags) this.tags[slot] = this.allocTag;
    if (death < this.nextDeath) this.nextDeath = death;
    if (this.pendingCount === 0) this.pendingStart = slot;
    this.pendingCount++;
    return slot * this.stride;
  }

  /** Isolated edits retaining the same lifetime need no new death scan. */
  markDirty(slot: number): void {
    this.edits.push(slot);
  }

  /** Once per frame. Uploads only what was written, trims/compacts dead slots, and hides when empty. */
  sync(now: number): void {
    const n = this.pendingCount;
    const b = this.buffer;
    const s = this.stride;
    const deaths = this.deaths;
    const tags = this.tags;
    const dirtyMin = this.dirtyMin;
    const dirtyMax = this.dirtyMax;
    this.dirtyMin = this.cap;
    this.dirtyMax = -1;
    const hasDirty = dirtyMax >= dirtyMin;
    // A tagged edit can shorten a lifetime. Otherwise bursts with matching lifetimes
    // need no scan at all between birth and the first expiration.
    if (hasDirty) this.nextDeath = -Infinity;

    // Trim trailing dead slots for every ring (preserves draw order for order-dependent layers).
    let high = this.high;
    while (high > 0 && deaths[high - 1]! <= now) high--;

    // For additive/opaque order-independent layers, swap-compact dead holes with the live tail.
    let compactMin = this.cap;
    let compactMax = -1;
    if (this.orderIndependent && high > 1 && now >= this.nextDeath) {
      this.nextDeath = Infinity;
      const data = this.data;
      let i = 0;
      while (i < high) {
        if (deaths[i]! <= now) {
          const last = high - 1;
          if (i < last) {
            data.copyWithin(i * s, last * s, (last + 1) * s);
            deaths[i] = deaths[last]!;
            deaths[last] = -Infinity;
            if (tags) {
              tags[i] = tags[last]!;
              tags[last] = 0;
            }
            if (i < compactMin) compactMin = i;
            if (i > compactMax) compactMax = i;
          }
          high--;
          while (high > i && deaths[high - 1]! <= now) high--;
        }
        if (i < high && deaths[i]! < this.nextDeath) this.nextDeath = deaths[i]!;
        i++;
      }
    } else if (this.packInOrder && high >= 256 && now >= this.nextPack && now >= this.nextDeath) {
      // A steady stream of short puffs otherwise draws the entire historical ring.
      // Repack only occasionally, retaining transparent draw order and staggered births.
      this.nextPack = now + 0.25;
      let write = 0;
      this.nextDeath = Infinity;
      for (let read = 0; read < high; read++) {
        const death = deaths[read]!;
        if (death <= now) continue;
        if (death < this.nextDeath) this.nextDeath = death;
        if (write !== read) {
          this.data.copyWithin(write * s, read * s, (read + 1) * s);
          deaths[write] = death;
          if (tags) tags[write] = tags[read]!;
          if (write < compactMin) compactMin = write;
          compactMax = write;
        }
        write++;
      }
      if (write < high) {
        deaths.fill(-Infinity, write, high);
        high = write;
      }
    }
    // A full ring wraps its head to zero. Reuse any trimmed tail before overwriting live slots.
    if (high < this.cap) this.head = high;

    this.high = high;

    if (high === 0) {
      this.pendingCount = 0;
      this.edits.length = 0;
      if (this.object.visible || n > 0 || hasDirty) {
        this.object.visible = false;
        this.geometry.instanceCount = 0;
        this.head = 0;
        this.nextDeath = Infinity;
        this.nextPack = -Infinity;
        b.clearUpdateRanges();
      }
      return;
    }

    const hasCompact = compactMax >= compactMin;
    if (n > 0 || hasCompact || hasDirty || this.edits.length) {
      b.clearUpdateRanges();
      if (n >= this.cap) {
        b.addUpdateRange(0, high * s);
      } else {
        if (n > 0) {
          const start = this.pendingStart;
          const tail = Math.min(n, this.cap - start);
          const tailEnd = Math.min(start + tail, high);
          if (tailEnd > start) b.addUpdateRange(start * s, (tailEnd - start) * s);
          if (tail < n) {
            const wrapCount = Math.min(n - tail, high);
            if (wrapCount > 0) b.addUpdateRange(0, wrapCount * s);
          }
        }
        for (const slot of this.edits) if (slot < high) b.addUpdateRange(slot * s, s);
        if (hasCompact) {
          b.addUpdateRange(compactMin * s, (compactMax - compactMin + 1) * s);
        }
        if (hasDirty && dirtyMin < high) {
          const dEnd = Math.min(dirtyMax, high - 1);
          b.addUpdateRange(dirtyMin * s, (dEnd - dirtyMin + 1) * s);
        }
      }
      this.edits.length = 0;
      b.needsUpdate = true;
      this.pendingCount = 0;
    }

    this.geometry.instanceCount = high;
    this.object.visible = true;
  }

  /**
   * Draws the empty ring for one frame, so its program and GPU pipeline exist before anything needs them.
   * Record zero has no life, so the vertex shader throws it away and nothing shows.
   */
  warm(): void {
    if (this.high > 0) return;
    this.geometry.instanceCount = 1;
    this.object.visible = true;
  }

  /** Kills everything without a data upload: instanceCount 0 skips the draw and the next write starts over. */
  clear(): void {
    this.object.visible = false;
    this.geometry.instanceCount = 0;
    this.head = 0;
    this.high = 0;
    this.pendingCount = 0;
    this.nextDeath = Infinity;
    this.nextPack = -Infinity;
    this.allocTag = 0;
    this.edits.length = 0;
    this.dirtyMin = this.cap;
    this.dirtyMax = -1;
    this.deaths.fill(-Infinity);
    this.tags?.fill(0);
    this.buffer.clearUpdateRanges();
  }

  get active(): boolean {
    return this.object.visible;
  }

  get highCount(): number {
    return this.high;
  }

  /** Debug only: scans the ring. */
  countLive(now: number): number {
    let n = 0;
    const d = this.data;
    for (let i = 0, o = 0; i < this.high; i++, o += this.stride) {
      const age = now - d[o + this.birthAt]!;
      if (age >= 0 && age < d[o + this.lifeAt]!) n++;
    }
    return n;
  }
}
