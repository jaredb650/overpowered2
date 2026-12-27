/**
 * The warning on a swordsman's blade (docs/notes/duelists.md): the whole length of it lights the moment a blow is `LEAD` seconds
 * off, and goes out as it lands. Amber: a guard will hold this one. Red: only a parry will. Never white, never the colour of cold
 * steel or of the sky behind it, and the ribbon the cut leaves is the same colour, so there is one thing to read and not three.
 */
import * as THREE from 'three';

export const TELL = { hold: 0xffa800, crush: 0xff1410 } as const;
/** The same two for the glint at the point, which burns several times as bright: darker, or the amber one would end up white. */
export const GLINT = { hold: 0xb06c00, crush: 0xd01008 } as const;
export const tellColor = (crush: boolean): number => (crush ? TELL.crush : TELL.hold);

/** Seconds of the first flash, and of going out after the blow. */
const POP = 0.09, OUT = 0.12;

export class BladeWarn {
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly color = new THREE.Color();
  private t = 0;
  private total = 0;

  /** Rides on `sword`, along its own +Y up to `tip`. */
  constructor(sword: THREE.Object3D, tip: number) {
    // A flat spindle over the steel: wide enough to be seen edge on at ten metres.
    const g = new THREE.CylinderGeometry(0.008, 0.034, tip * 0.98, 6, 1, true);
    g.translate(0, tip * 0.51, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
    }));
    this.mesh.name = 'bladeWarn';
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    sword.add(this.mesh);
  }

  get lit(): boolean {
    return this.t < this.total;
  }

  start(crush: boolean, seconds: number): void {
    this.color.set(tellColor(crush));
    this.t = 0;
    this.total = seconds;
    this.draw();
  }

  /** The blow is not coming after all, or has been turned. */
  off(): void {
    this.t = this.total + OUT;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.t += dt;
    this.draw();
  }

  private draw(): void {
    const { t, total } = this;
    const k = t < POP ? 2.4 - 1.2 * (t / POP) : t < total ? 1.2 + 0.5 * (t / total) : 1.7 * (1 - (t - total) / OUT);
    this.mesh.visible = k > 0.02 && t < total + OUT;
    this.mesh.material.color.copy(this.color).multiplyScalar(Math.max(0, k));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
