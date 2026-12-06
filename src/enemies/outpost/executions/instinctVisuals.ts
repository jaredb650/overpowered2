/**
 * 3D X-ray vitals rendered during Katana Instinct mode: a glowing brain at `HB.head` and a
 * pulsing heart at `HB.chest` for every highlighted executable soldier within 12 m.
 *
 * Rendered through bodies and walls (`depthTest: false`, `depthWrite: false`, `toneMapped: false`)
 * using a fixed object pool so per-frame updates perform zero allocations.
 */
import * as THREE from 'three';

const MAX_VITALS = 24;

interface VitalEntry {
  readonly root: THREE.Group;
  readonly brain: THREE.Group;
  readonly brainL: THREE.Mesh;
  readonly brainR: THREE.Mesh;
  readonly brainHalo: THREE.Mesh;
  readonly heart: THREE.Group;
  readonly heartCore: THREE.Mesh;
  readonly heartLobeL: THREE.Mesh;
  readonly heartLobeR: THREE.Mesh;
  readonly heartHalo: THREE.Mesh;
}

/** Double-peak lub-dub heartbeat waveform in [0, 1] for phase in [0, 1). */
function lubDub(phase: number): number {
  const p = phase - Math.floor(phase);
  // First beat (lub) around p = 0.12, second (dub) around p = 0.30.
  const d1 = (p - 0.12) / 0.065;
  const d2 = (p - 0.30) / 0.055;
  return Math.min(1, Math.exp(-d1 * d1) + 0.72 * Math.exp(-d2 * d2));
}

export class InstinctVisuals {
  private group: THREE.Group | null = null;
  private scene: THREE.Scene | undefined;
  private readonly pool: VitalEntry[] = [];
  private attached = false;

  private brainGeo: THREE.SphereGeometry | null = null;
  private haloGeo: THREE.SphereGeometry | null = null;
  private heartApexGeo: THREE.ConeGeometry | null = null;
  private heartLobeGeo: THREE.SphereGeometry | null = null;

  private brainMat: THREE.MeshBasicMaterial | null = null;
  private brainTargetMat: THREE.MeshBasicMaterial | null = null;
  private brainHaloMat: THREE.MeshBasicMaterial | null = null;
  private heartMat: THREE.MeshBasicMaterial | null = null;
  private heartTargetMat: THREE.MeshBasicMaterial | null = null;
  private heartHaloMat: THREE.MeshBasicMaterial | null = null;
  private heartTargetHaloMat: THREE.MeshBasicMaterial | null = null;

  private activeCount = 0;

  private ensureBuilt(): void {
    if (this.group) return;
    const group = new THREE.Group();
    group.name = 'instinct_vitals';
    group.visible = false;
    this.group = group;

    this.brainGeo = new THREE.SphereGeometry(0.066, 12, 10);
    this.haloGeo = new THREE.SphereGeometry(0.115, 10, 8);
    this.heartApexGeo = new THREE.ConeGeometry(0.052, 0.105, 10);
    this.heartApexGeo.rotateX(Math.PI); // apex points downward
    this.heartLobeGeo = new THREE.SphereGeometry(0.044, 10, 8);

    this.brainMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.75, 0.72, 0.22),
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.brainTargetMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.35, 0.38),
      transparent: true,
      opacity: 0.98,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.brainHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.6, 0.6, 0.15),
      transparent: true,
      opacity: 0.26,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });

    this.heartMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.9, 0.18, 0.28),
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.heartTargetMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.6, 0.35, 0.42),
      transparent: true,
      opacity: 1.0,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.heartHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.8, 0.15, 0.25),
      transparent: true,
      opacity: 0.28,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });
    this.heartTargetHaloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.35, 0.38),
      transparent: true,
      opacity: 0.42,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < MAX_VITALS; i++) {
      const entry = this.makeEntry();
      this.pool.push(entry);
      group.add(entry.root);
    }
    if (this.scene && !this.attached) {
      this.scene.add(group);
      this.attached = true;
    }
  }

  private makeEntry(): VitalEntry {
    const root = new THREE.Group();
    root.visible = false;

    const brain = new THREE.Group();
    const brainL = new THREE.Mesh(this.brainGeo!, this.brainMat!);
    brainL.position.set(-0.032, 0, 0);
    brainL.scale.set(0.66, 0.84, 1.18);
    brainL.renderOrder = 950;
    brainL.frustumCulled = false;

    const brainR = new THREE.Mesh(this.brainGeo!, this.brainMat!);
    brainR.position.set(0.032, 0, 0);
    brainR.scale.set(0.66, 0.84, 1.18);
    brainR.renderOrder = 950;
    brainR.frustumCulled = false;

    const brainHalo = new THREE.Mesh(this.haloGeo!, this.brainHaloMat!);
    brainHalo.scale.set(1.05, 0.95, 1.2);
    brainHalo.renderOrder = 949;
    brainHalo.frustumCulled = false;

    brain.add(brainHalo, brainL, brainR);

    const heart = new THREE.Group();
    heart.rotation.z = 0.22; // anatomical slight left tilt
    const heartCore = new THREE.Mesh(this.heartApexGeo!, this.heartMat!);
    heartCore.position.set(0, -0.025, 0);
    heartCore.scale.set(1.0, 1.0, 0.85);
    heartCore.renderOrder = 950;
    heartCore.frustumCulled = false;

    const heartLobeL = new THREE.Mesh(this.heartLobeGeo!, this.heartMat!);
    heartLobeL.position.set(-0.026, 0.024, 0);
    heartLobeL.scale.set(0.95, 1.05, 0.85);
    heartLobeL.renderOrder = 950;
    heartLobeL.frustumCulled = false;

    const heartLobeR = new THREE.Mesh(this.heartLobeGeo!, this.heartMat!);
    heartLobeR.position.set(0.026, 0.02, 0);
    heartLobeR.scale.set(0.9, 0.98, 0.85);
    heartLobeR.renderOrder = 950;
    heartLobeR.frustumCulled = false;

    const heartHalo = new THREE.Mesh(this.haloGeo!, this.heartHaloMat!);
    heartHalo.scale.set(1.0, 1.1, 1.0);
    heartHalo.renderOrder = 949;
    heartHalo.frustumCulled = false;

    heart.add(heartHalo, heartCore, heartLobeL, heartLobeR);
    root.add(brain, heart);

    return { root, brain, brainL, brainR, brainHalo, heart, heartCore, heartLobeL, heartLobeR, heartHalo };
  }

  attach(scene: THREE.Scene | undefined): void {
    this.scene = scene;
    if (!scene || !this.group || this.attached) return;
    scene.add(this.group);
    this.attached = true;
  }

  /** Begins a frame of Instinct rendering. */
  begin(): void {
    this.activeCount = 0;
  }

  /** Places one soldier's glowing brain and pulsing heart. */
  place(
    headPos: THREE.Vector3,
    chestPos: THREE.Vector3,
    yaw: number,
    targeted: boolean,
    time: number,
    phaseOffset: number,
  ): void {
    if (this.activeCount >= MAX_VITALS) return;
    this.ensureBuilt();
    const entry = this.pool[this.activeCount++]!;
    entry.root.visible = true;

    const beatRate = targeted ? 2.15 : 1.45;
    const beat = lubDub(time * beatRate + phaseOffset);
    const brainPulse = 1 + 0.04 * Math.sin(time * 3.5 + phaseOffset * 6.28);
    const baseScale = targeted ? 1.18 : 1.0;

    entry.brain.position.set(headPos.x, headPos.y + 0.03, headPos.z);
    entry.brain.rotation.set(0, yaw, 0);
    entry.brain.scale.setScalar(baseScale * brainPulse);

    const bMat = targeted ? this.brainTargetMat! : this.brainMat!;
    entry.brainL.material = bMat;
    entry.brainR.material = bMat;

    // Offset heart slightly left of sternum in character local space.
    const lx = Math.cos(yaw) * 0.035;
    const lz = -Math.sin(yaw) * 0.035;
    entry.heart.position.set(chestPos.x + lx, chestPos.y + 0.02, chestPos.z + lz);
    entry.heart.rotation.set(0, yaw, 0.22);
    const hScale = baseScale * (1 + (targeted ? 0.24 : 0.16) * beat);
    entry.heart.scale.setScalar(hScale);

    const hMat = targeted ? this.heartTargetMat! : this.heartMat!;
    entry.heartCore.material = hMat;
    entry.heartLobeL.material = hMat;
    entry.heartLobeR.material = hMat;
    entry.heartHalo.material = targeted ? this.heartTargetHaloMat! : this.heartHaloMat!;
    entry.heartHalo.scale.setScalar(1.0 + 0.28 * beat);
  }

  /** Finishes the frame and hides unused pooled entries. */
  end(): void {
    if (!this.group) return;
    for (let i = this.activeCount; i < MAX_VITALS; i++) {
      this.pool[i]!.root.visible = false;
    }
    this.group.visible = this.activeCount > 0;
  }

  /** Hides all vitals immediately (when Instinct turns off, scene starts, or reset). */
  hide(): void {
    if (!this.group || (!this.group.visible && this.activeCount === 0)) return;
    this.activeCount = 0;
    for (let i = 0; i < MAX_VITALS; i++) {
      this.pool[i]!.root.visible = false;
    }
    this.group.visible = false;
  }
}
