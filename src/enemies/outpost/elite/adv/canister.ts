/**
 * The Advisor's smoke canister, so the drop can be seen: in his left hand from the belt, flung down in front of him, and
 * lying there until the cloud has swallowed it. A turned black can with a chamfered cap, a spoon and one thin red line.
 * Shows on the screen that decides (a co-op guest's copy is the co-op builder's).
 */
import * as THREE from 'three';
import { HumanoidBone as H } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import type { Enemy } from '../../../Enemy';

const SLOTS = 4;
/** Seconds the throw is in the air, and how long it lies. */
const FLIGHT = 0.15;
const LIE = 2.5;

interface Can {
  mesh: THREE.Group | null;
  holder: Enemy | null;
  /** Seconds since it left the hand; -1 while it is held or not out. */
  t: number;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
}

let parts: { body: THREE.BufferGeometry; line: THREE.BufferGeometry; spoon: THREE.BufferGeometry; steel: THREE.Material; red: THREE.Material } | null = null;

function build(): THREE.Group {
  if (!parts) {
    const profile = [
      [0, -0.075], [0.03, -0.075], [0.041, -0.064], [0.041, 0.048], [0.033, 0.058], [0.018, 0.06], [0.018, 0.078], [0.012, 0.084], [0, 0.084],
    ].map(p => new THREE.Vector2(p[0], p[1]));
    const spoon = new THREE.Shape();
    spoon.moveTo(0, 0);
    spoon.lineTo(0.012, 0);
    spoon.lineTo(0.012, -0.1);
    spoon.lineTo(0.004, -0.115);
    spoon.lineTo(0, -0.1);
    spoon.closePath();
    parts = {
      body: new THREE.LatheGeometry(profile, 14),
      line: new THREE.CylinderGeometry(0.0418, 0.0418, 0.006, 14, 1, true),
      spoon: new THREE.ExtrudeGeometry(spoon, { depth: 0.014, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x171a20, metalness: 0.7, roughness: 0.42 }),
      red: new THREE.MeshBasicMaterial({ color: 0xff2414 }),
    };
  }
  const can = new THREE.Group();
  const body = new THREE.Mesh(parts.body, parts.steel);
  const line = new THREE.Mesh(parts.line, parts.red);
  line.position.y = 0.012;
  const spoon = new THREE.Mesh(parts.spoon, parts.steel);
  spoon.position.set(0.037, 0.075, -0.007);
  can.add(body, line, spoon);
  can.scale.setScalar(1.25);
  return can;
}

export class Canisters {
  private readonly slots: Can[] = Array.from({ length: SLOTS }, () => ({ mesh: null, holder: null, t: -1, from: new THREE.Vector3(), to: new THREE.Vector3() }));
  private next = 0;

  constructor(private readonly ctx: () => Ctx) {}

  /** In his left hand. */
  take(e: Enemy): void {
    if (this.of(e)) return;
    const hand = e.char.bones[H.handL];
    if (!hand || !this.ctx().render?.scene) return;
    const c = this.slots[this.next]!;
    this.next = (this.next + 1) % SLOTS;
    c.mesh ??= build();
    c.holder = e;
    c.t = -1;
    c.mesh.removeFromParent();
    // Down the fingers from the wrist, which is the way the hand bone sits on its forearm.
    c.mesh.position.copy(hand.position).setLength(0.07);
    c.mesh.rotation.set(0, 0, 0);
    c.mesh.visible = true;
    hand.add(c.mesh);
  }

  /** Out of the hand, down to `to`. */
  throw(e: Enemy, to: THREE.Vector3): void {
    const c = this.of(e);
    const scene = this.ctx().render?.scene;
    if (!c?.mesh || !scene) return;
    c.mesh.getWorldPosition(c.from);
    c.to.copy(to);
    c.to.y += 0.07;
    c.holder = null;
    c.t = 0;
    scene.add(c.mesh);
    c.mesh.position.copy(c.from);
  }

  /** His hand no longer has it, whatever happened: it drops where he is. */
  drop(e: Enemy): void {
    if (!this.of(e)) return;
    this.throw(e, e.position);
  }

  private of(e: Enemy): Can | null {
    for (const c of this.slots) if (c.holder === e) return c;
    return null;
  }

  update(dt: number): void {
    for (const c of this.slots) {
      if (c.t < 0 || !c.mesh) continue;
      c.t += dt;
      const u = Math.min(1, c.t / FLIGHT);
      c.mesh.position.lerpVectors(c.from, c.to, u);
      c.mesh.position.y += Math.sin(Math.PI * u) * 0.18;
      // Tumbles end over end, and comes to rest on its side.
      c.mesh.rotation.x = u < 1 ? u * 9 : Math.PI / 2;
      if (c.t > LIE) this.hide(c);
    }
  }

  reset(): void {
    for (const c of this.slots) this.hide(c);
  }

  private hide(c: Can): void {
    c.mesh?.removeFromParent();
    c.holder = null;
    c.t = -1;
  }
}
