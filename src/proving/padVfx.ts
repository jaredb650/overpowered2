/**
 * Subtle animated cyan pulse/hover glow on the 7 Sandbox teleport pads (`PROVING_TELEPORT_PAD_LIST`).
 *
 * Uses two shared `InstancedMesh` layers (hover ring + soft additive energy curtain, 2 draw calls total across all 7 pads)
 * pulsing at ~0.8 Hz and subtly brightening as the player approaches within ~8 m. Zero per-frame allocations; cleanly
 * disposed on teardown.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { PROVING_TELEPORT_PAD_LIST } from '../world/map/proving/plan';

/** Base pulse frequency (Hz). */
export const PAD_PULSE_HZ = 0.8;
/** Horizontal proximity radius (m) over which a pad brightens as the player approaches. */
export const PAD_PROXIMITY_RADIUS = 8.0;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _col = new THREE.Color();

/** Builds an open-ended cylinder whose vertex colors fade cleanly from bright at the base to zero at the rim. */
function buildCurtainGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(2.18, 2.34, 0.92, 16, 1, true);
  // Shift so bottom sits at y = 0, top at y = 0.92
  geo.translate(0, 0.46, 0);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, pos.getY(i) / 0.92));
    // Fade quadratically toward the top so there is never a hard rim edge
    const fade = (1 - t) * (1 - t);
    colors[i * 3] = fade;
    colors[i * 3 + 1] = fade;
    colors[i * 3 + 2] = fade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export class TeleportPadVfx {
  private readonly scene: THREE.Scene | null;
  private readonly ringGeo: THREE.BufferGeometry | null = null;
  private readonly ringMat: THREE.MeshBasicMaterial | null = null;
  private readonly ringMesh: THREE.InstancedMesh | null = null;
  private readonly curtainGeo: THREE.BufferGeometry | null = null;
  private readonly curtainMat: THREE.MeshBasicMaterial | null = null;
  private readonly curtainMesh: THREE.InstancedMesh | null = null;
  private elapsed = 0;
  private disposed = false;

  constructor(ctx: Ctx) {
    const scene = ctx.render?.scene ?? null;
    this.scene = scene;
    if (!scene) return;

    const count = PROVING_TELEPORT_PAD_LIST.length;

    // 1. Floating horizontal octagonal/smooth cyan ring hovering gently over the pad bevel
    const ringGeo = new THREE.RingGeometry(1.98, 2.34, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, count);
    ringMesh.name = 'proving.teleportPadRings';
    ringMesh.frustumCulled = false;

    // 2. Soft vertical additive shimmer curtain rising from the pad collar
    const curtainGeo = buildCurtainGeometry();
    const curtainMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const curtainMesh = new THREE.InstancedMesh(curtainGeo, curtainMat, count);
    curtainMesh.name = 'proving.teleportPadCurtains';
    curtainMesh.frustumCulled = false;

    this.ringGeo = ringGeo;
    this.ringMat = ringMat;
    this.ringMesh = ringMesh;
    this.curtainGeo = curtainGeo;
    this.curtainMat = curtainMat;
    this.curtainMesh = curtainMesh;

    scene.add(ringMesh, curtainMesh);
    this.update(0, 0, 0);
  }

  /** Resets animation phase cleanly (e.g. on run restart). */
  reset(): void {
    this.elapsed = 0;
  }

  /** Updates the 7 instanced rings & curtains in place with zero allocations. */
  update(dt: number, playerX: number, playerZ: number): void {
    if (this.disposed || !this.ringMesh || !this.curtainMesh) return;
    this.elapsed += Math.max(0, dt);
    const omega = this.elapsed * Math.PI * 2 * PAD_PULSE_HZ;

    for (let i = 0; i < PROVING_TELEPORT_PAD_LIST.length; i++) {
      const [px, py, pz] = PROVING_TELEPORT_PAD_LIST[i]!.at;
      const dist = Math.hypot(playerX - px, playerZ - pz);
      const near = Math.max(0, 1 - dist / PAD_PROXIMITY_RADIUS);
      // Smooth cubic proximity boost
      const prox = near * near * (3 - 2 * near);
      // Gentle staggered phase per pad so the plaza feels alive without looking noisy
      const wave = 0.5 + 0.5 * Math.sin(omega + i * 0.85);
      const lift = 0.32 + wave * 0.14 + prox * 0.12;
      const ringScale = 0.96 + wave * 0.05 + prox * 0.05;

      _pos.set(px, py + lift, pz);
      _quat.identity();
      _scale.set(ringScale, 1, ringScale);
      _mat.compose(_pos, _quat, _scale);
      this.ringMesh.setMatrixAt(i, _mat);

      const ringBoost = 0.65 + wave * 0.40 + prox * 0.75;
      _col.setRGB(0.18 * ringBoost, 0.88 * ringBoost, 1.05 * ringBoost);
      this.ringMesh.setColorAt(i, _col);

      const curtainH = 0.82 + wave * 0.24 + prox * 0.36;
      _pos.set(px, py + 0.23, pz);
      _scale.set(1, curtainH, 1);
      _mat.compose(_pos, _quat, _scale);
      this.curtainMesh.setMatrixAt(i, _mat);

      const curtainBoost = 0.55 + wave * 0.35 + prox * 0.70;
      _col.setRGB(0.15 * curtainBoost, 0.85 * curtainBoost, 1.05 * curtainBoost);
      this.curtainMesh.setColorAt(i, _col);
    }

    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    this.curtainMesh.instanceMatrix.needsUpdate = true;
    if (this.curtainMesh.instanceColor) this.curtainMesh.instanceColor.needsUpdate = true;
  }

  /** Number of active instanced meshes attached to the scene (for tests & audits). */
  get attached(): boolean {
    return !this.disposed && this.ringMesh !== null && this.ringMesh.parent === this.scene;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ringMesh?.removeFromParent();
    this.curtainMesh?.removeFromParent();
    this.ringMesh?.dispose();
    this.curtainMesh?.dispose();
    this.ringGeo?.dispose();
    this.ringMat?.dispose();
    this.curtainGeo?.dispose();
    this.curtainMat?.dispose();
  }
}
