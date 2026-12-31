/**
 * No shader is waited for in play. The first time a thing is drawn with a program nobody has linked, three.js links it on the spot,
 * and the page stands still until the driver is done: 40 to 180 ms the first time a man lost an eye or was bandaged. Here such a
 * thing is left out of the picture for the few frames its program takes to be made in the background, and then drawn.
 *
 * It is a net under the warm-ups at load, not in place of them: what is warmed is there on its first frame.
 */
import * as THREE from 'three';

interface Linked { isReady(): boolean }
interface Asked { object: THREE.Object3D; material: THREE.Material; scene: THREE.Scene; camera: THREE.Camera }

/** Frames a thing may be missing. Past this it is drawn whatever it costs. */
const LONGEST = 90;

export class ShaderQueue {
  private readonly ready = new WeakSet<THREE.Material>();
  private readonly making = new WeakMap<THREE.Material, { program: Linked | null; frames: number }>();
  private asked: Asked[] = [];
  /** On from the first frame of play: at load everything is drawn and waited for. */
  on = false;
  /** Programs made this way since the page loaded. */
  made = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** Whether this can be drawn now without waiting. Asked of every draw, so a yes is remembered. */
  has(material: THREE.Material, object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): boolean {
    if (!this.on || this.ready.has(material)) return true;
    let job = this.making.get(material);
    if (!job) {
      const { currentProgram } = this.renderer.properties.get(material) as { currentProgram?: Linked };
      if (currentProgram !== undefined) {
        this.ready.add(material);
        return true;
      }
      this.making.set(material, job = { program: null, frames: 0 });
      this.asked.push({ object, material, scene, camera });
      return false;
    }
    if (job.frames++ < LONGEST && !job.program?.isReady()) return false;
    this.making.delete(material);
    this.ready.add(material);
    return true;
  }

  /** Starts what was asked for. Between frames only: three.js cannot start a program in the middle of a pass. */
  start(target: THREE.WebGLRenderTarget): void {
    if (this.asked.length === 0) return;
    const { renderer } = this, asked = this.asked, keep = renderer.getRenderTarget();
    this.asked = [];
    // A program belongs to the kind of picture it draws into.
    renderer.setRenderTarget(target);
    for (const { object, material, scene, camera } of asked) {
      const mesh = object as THREE.Mesh, own = mesh.material, under = object.children;
      mesh.material = material;
      object.children = [];
      try {
        renderer.compile(object, camera, scene);
      } finally {
        mesh.material = own;
        object.children = under;
      }
      this.made++;
      const job = this.making.get(material);
      if (job) job.program = (renderer.properties.get(material) as { currentProgram?: Linked }).currentProgram ?? null;
    }
    renderer.setRenderTarget(keep);
  }
}
