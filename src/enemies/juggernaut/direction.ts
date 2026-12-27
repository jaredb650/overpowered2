import { Vector3, type Quaternion } from 'three';
import { smoothstep as ease, wrapAngle } from '../../core/math';
import { armsRestFov } from '../../weapons/adsZoom';
import type { AiWorld } from '../aiWorld';
import { smoothAt } from '../outpost/executions/scene';

const rad = Math.PI / 180;
const key = (t: number, x: number, height: number, z: number, yaw: number, down: number, bank: number, fov: number) =>
  ({ t, x, height, z, yaw, down, bank, fov });

// Seconds on the player clock. The joints, the eye and the sounds all use the same contacts.
export const FIRST = 0.50, SECOND = 1.06, LAND = 1.80, BREAK = 2.25, PEEL = 2.72, SNAP = 4.22;
export const GRAB = 0.47, HAMMER = 1.50, PLANT = 1.68, RIP = 3.88;
export const SPIKE = RIP + 0.735;
export const RECOVER = 1.58;

// Give the silhouette a frame or two to read when a blow lands. Keep the
// clock strictly increasing and return the borrowed time on the follow-through.
// All cues, including the kill, still cross their contact on the original frame.
const climbHits = [FIRST, SECOND, LAND, BREAK, PEEL, 3.19, 3.655, SNAP];
const dragHits = [HAMMER, PLANT, 2.65, RIP, SPIKE];
export function contactTime(elapsed: number, climb: boolean): number {
  const hits = climb ? climbHits : dragHits;
  for (const at of hits) {
    const age = elapsed - at;
    if (age < 0) break;
    const release = at === SNAP || at === RIP ? 0.124 : 0.105;
    if (age >= release) continue;
    return elapsed - 0.76 * age * (1 - ease(0, release, age));
  }
  return elapsed;
}

// Eye and sight line are separate tracks. Start looking for the next hold while
// the hips are still travelling. Distances in the crawler's frame, angles in degrees.
const climb = [
  key(0,      0,    1.63, 1.21,   0, 28,  0, 74),
  key(0.21,  -0.08, 1.47, 1.04,  -5, 31, -4, 75),
  key(0.39,  -0.19, 1.68, 1.01, -10, 42, -6, 70),
  key(FIRST, -0.14, 1.64, 0.95,  -9, 43, -3, 69),
  key(0.57,  -0.09, 1.45, 0.91,  -6, 53,  3, 67),
  key(0.72,  -0.11, 1.52, 0.94,  -7, 46,  1, 68),
  // Keep the eye low as the knee comes up again. The second stamp
  // follows the helmet into the floor before the player looks up the back.
  key(0.96,  -0.20, 1.78, 0.95, -12, 46, -6, 71),
  key(SECOND,-0.19, 1.72, 0.92, -12, 52, -4, 69),
  key(1.18,  -0.06, 1.36, 0.90,  -4, 64,  4, 67),
  key(1.28,  -0.02, 1.30, 0.86,  -1, 58,  3, 67),
  key(1.41,   0.12, 1.65, 0.70,   6, 44,  5, 73),
  key(1.62,   0.07, 2.06, 0.36,   4, 60, -1, 78),
  key(LAND,  -0.08, 1.74, 0.24,  -7, 63, -5, 72),
  key(1.88,  -0.11, 1.64, 0.21, -10, 66, -2, 68),
  // Hips rise with the right fist. The eye stays on the centre fastener.
  key(2.12,   0.09, 1.85, 0.27,   6, 61,  6, 72),
  key(2.19,   0.13, 1.82, 0.29,   7, 61,  6, 72),
  key(BREAK,  0.06, 1.78, 0.21,   5, 62,  3, 70),
  key(2.34,  -0.06, 1.55, 0.14,  -5, 68, -5, 65),
  key(2.48,  -0.07, 1.62, 0.18,  -8, 63, -2, 66),
  key(2.64,  -0.04, 1.54, 0.17,  -5, 64,  2, 64),
  key(2.79,  -0.10, 1.77, 0.22, -12, 65, -4, 71),
  key(3.03,  -0.11, 1.51, 0.16, -15, 63, -6, 63),
  key(3.12,  -0.09, 1.49, 0.15, -12, 63, -6, 63),
  // One arc across the wound. Lean over the right wrist and let the
  // joint wind against it instead of tracking every reversal of the pull.
  key(3.25,   0.01, 1.71, 0.19,   2, 65,  1, 68),
  key(3.46,   0.12, 1.55, 0.16,  19, 60,  5, 64),
  key(3.70,   0.34, 1.69, 0.13,  45, 49,  6, 67),
  key(3.86,   0.36, 1.60, 0.11,  50, 47,  2, 64),
  key(4.09,   0.32, 1.55, 0.10,  49, 46, -6, 61),
  key(SNAP,   0.31, 1.57, 0.11,  47, 46, -7, 61),
  key(4.34,   0.18, 1.78, 0.19,  27, 57,  4, 69),
  key(4.47,   0.07, 1.82, 0.33,  10, 56,  3, 72),
  key(4.66,  -0.06, 2.30, 1.25,  -2, 41, -4, 78),
  key(4.92,   0.05, 1.40, 2.03,   1, 23,  3, 75),
  key(4.99,   0.08, 1.29, 2.13,   3, 28,  2, 71),
  key(5.22,  -0.05, 1.58, 2.08,  -1, 22, -1, 72),
  key(5.35,  -0.06, 1.57, 2.07,  -2, 22, -1, 72),
  key(5.44,  -0.03, 1.64, 2.17,   1, 16,  3, 77),
  key(5.72,  -0.05, 1.63, 2.1,   -1, 23,  0, 74),
];

// Relative to the crawler. Drop inside his reach, recoil from the
// gauntlet and move in on the unguarded side with the counter.
const drag = [
  key(0,      0.59, 1.63, 1.13,  32, 27,  0, 74),
  key(0.28,   0.36, 1.43, 0.98,  25, 23,  3, 76),
  key(GRAB,   0.14, 1.28, 0.81,  14, 16,  1, 70),
  key(0.54,   0.09, 1.22, 0.74,  13, 13, -3, 67),
  key(0.69,   0.10, 1.28, 0.81,  18, 14, -4, 69),
  key(0.81,   0.16, 1.38, 0.96,  25, 18, -6, 71),
  key(0.93,   0.28, 1.47, 1.09,  28, 28, -8, 75),
  key(1.12,   0.18, 1.27, 0.78,   7, 16,  4, 70),
  key(1.22,   0.14, 1.23, 0.76,   3, 15,  5, 68),
  key(1.42,   0.27, 1.48, 0.97,   6, 28,  7, 73),
  key(HAMMER, 0.19, 1.53, 0.90,   4, 31,  1, 70),
  key(1.60,  -0.05, 1.49, 0.81,   0, 40, -8, 67),
  key(PLANT, -0.11, 1.66, 0.93,  -5, 42, -6, 72),
  key(1.79,  -0.10, 1.54, 0.88,  -4, 42, -3, 70),
  key(1.93,   0.02, 1.33, 0.78,   9, 21,  1, 66),
  key(2.12,   0.18, 1.38, 0.86,  28, 21,  5, 66),
  key(2.31,   0.19, 1.49, 0.94,  19, 19,  4, 71),
  key(2.52,   0.01, 1.36, 0.84,  -1, 19, -3, 68),
  key(2.65,  -0.06, 1.31, 0.78,  -4, 16, -5, 65),
  // Set the heel and start a pull that catches. Rock back in, then let
  // the neck open in the centre of the frame as both shoulders rise.
  key(2.76,  0.07, 1.44, 0.86,   8, 24,  2, 70),
  key(2.93,  0.13, 1.33, 0.79,  14, 19,  4, 64),
  key(3.12,  0.09, 1.47, 0.96,  11, 23, -3, 67),
  key(3.24,  0.05, 1.41, 0.90,   7, 21, -4, 65),
  key(3.38,  0.04, 1.38, 0.87,   7, 19, -3, 64),
  key(3.65,  0.09, 1.49, 1.01,  13, 19,  0, 63),
  key(3.79,  0.14, 1.46, 1.049,  14, 20,  2, 62),
  key(RIP,   0.09, 1.52, 1.04,  13, 19,  1, 63),
  // The hands get away from the eye on the pop. Settle on the loose
  // vertebrae for a moment before reversing direction for the slam.
  key(RIP + 0.115, 0.16, 1.75, 1.13, 15, 17,  7, 75),
  key(RIP + 0.245, 0.24, 1.64, 1.08, 17, 21,  4, 67),
  key(RIP + 0.38,  0.29, 1.61, 1.10, 18, 21,  2, 66),
  key(RIP + 0.545, 0.40, 1.77, 1.11, 17, 17,  7, 71),
  key(RIP + 0.62,  0.445, 1.84, 1.087, 19, 23,  6, 72),
  key(SPIKE,       0.31, 1.49, 0.97, 24, 47, -2, 70),
  key(RIP + 0.82,  0.22, 1.29, 0.95, 22, 54, -7, 67),
  key(RIP + 0.95,  0.49, 1.47, 1.08, 26, 39, -3, 73),
  key(RIP + 1.10,  0.86, 1.56, 1.12, 32, 27, -1, 73),
  key(RIP + 1.21,  0.97, 1.64, 1.18, 36, 20,  3, 77),
  key(RIP + 1.50,  0.94, 1.63, 1.08, 35, 24,  0, 74),
];

export class FirstPerson {
  private readonly start: Vector3;
  private readonly yaw: number;
  private readonly pitch: number;
  private readonly into: number;
  private readonly rear: number;
  private readonly heading: number;
  private readonly fov: number;
  private readonly armsFov: number;
  private readonly fixtures: number[] = [];
  private bank = 0;
  private lens = 0;
  private fade = 0;

  constructor(private w: AiWorld, private base: Vector3, private rotation: Quaternion,
    private front: boolean, private side: number, private end: number) {
    const { player, render } = w.ctx;
    this.start = player.position.clone();
    this.yaw = player.yaw;
    this.pitch = player.pitch;
    this.fov = render.camera?.fov;
    this.armsFov = armsRestFov(render.viewCamera);
    const facing = new Vector3(0, 0, 1).applyQuaternion(rotation);
    this.rear = front ? 0 : ease(0, 1.2, this.start.clone().sub(base).dot(facing) * -1);
    this.into = front ? 0.34 : 0.39 + 0.30 * this.rear;
    // Resolve the turn once so a rear entry cannot jump across the yaw seam mid-stride.
    const approach = front ? 0 : side * 21 * rad;
    this.heading = wrapAngle(Math.atan2(facing.x, facing.z) - this.yaw + approach) - approach;
    const light = (x: number, y: number, z: number, color: number, intensity: number) => {
      const position = new Vector3(x * side, y, z).applyQuaternion(rotation).add(base);
      const id = render.lights?.addFixture?.({ position, color, intensity, radius: 5 });
      if (id !== undefined) this.fixtures.push(id);
    };
    light(0.93, 1.53, 1.43, 0x99ccff, 11);
    light(-1.35, 2.1, 0.6, 0xff712d, 28);
    light(1.17, 2.20, 0.36, 0x78bcff, 37);
    light(0.19, 2.61, 2.18, 0xffdfbb, 19);
  }

  step(t: number, feet: Vector3, travel: number): void {
    const { player, camera } = this.w.ctx;
    const keys = this.front ? climb : drag;
    const sample = (channel: keyof typeof keys[number]) => smoothAt(keys, t, k => k[channel]);
    const enter = ease(0, this.into, t);
    const blend = enter * (1 - ease(this.end - 0.32, this.end, t));
    feet.set(sample('x') * this.side, 0, sample('z') + travel).applyQuaternion(this.rotation).add(this.base);
    feet.lerp(this.start, 1 - enter);
    player.carry(feet);
    player.eye.y += (this.base.y + sample('height') - player.eye.y) * blend;
    // A rear approach clears the exhaust stacks in a single arc before settling onto the visor.
    const vault = this.rear * Math.sin(Math.PI * enter);
    player.eye.y += 0.87 * vault;
    player.yaw = this.yaw + (this.heading + sample('yaw') * rad * this.side) * enter;
    player.pitch = this.pitch + (-sample('down') * rad - this.pitch) * enter - 0.76 * vault;
    const c = Math.cos(player.pitch);
    player.forward.set(-Math.sin(player.yaw) * c, Math.sin(player.pitch), -Math.cos(player.yaw) * c);
    this.bank = sample('bank') * rad * this.side * blend * (typeof camera.movementMotion === 'number' ? camera.movementMotion : 1);
    this.lens = sample('fov');
    this.fade = blend;
  }

  /** Keep the arms tucked while the player is still on the far side of the exhausts. */
  get reachDelay(): number { return this.rear * 0.27; }

  /** Keep the actual eye and the weapon camera. Resolve their shared projection before plotting any contacts. */
  draw(active: boolean): void {
    const { render, hud } = this.w.ctx;
    const world = render.camera, view = render.viewCamera;
    hud.dazzle?.(this.fade);
    world.rotateZ(this.bank);
    world.updateMatrixWorld(true);
    world.fov += (this.lens - world.fov) * this.fade;
    world.updateProjectionMatrix();
    const fov = active ? world.fov : this.armsFov;
    if (view.fov !== fov) { view.fov = fov; view.updateProjectionMatrix(); }
  }

  dispose(): void {
    const { render, hud } = this.w.ctx;
    hud.dazzle?.(0);
    if (render.camera) {
      render.camera.fov = this.fov;
      render.camera.updateProjectionMatrix();
    }
    render.viewCamera.fov = this.armsFov;
    render.viewCamera.updateProjectionMatrix();
    for (const id of this.fixtures) render.lights.removeFixture?.(id);
  }
}
