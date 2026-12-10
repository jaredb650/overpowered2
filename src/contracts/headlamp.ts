/**
 * Headlamp brain chip runtime (src/contracts/chips.ts): twin wide-angle splayed headlights mounted at the player's brow.
 *
 * Unlike the weapon light (a tight 23 deg circle on one gun's muzzle that goes out when the gun is put away), the Headlamp
 * casts a wide horizontal headlight flood across the full field of view regardless of the weapon in hand, and toggles on/off
 * on key T with no cooldown.
 *
 * Both SpotLights are created once at boot and kept in the scene at intensity 0 while off so toggling never recompiles lit
 * shaders (matching viewmodels/rig.ts and net/remote.ts).
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { Chips } from './chips';

/**
 * Twin splayed headlight parameters. Two 45 deg half-cone lamps splayed +-24 deg horizontally with 0.85 penumbra overlap
 * smoothly dead ahead and sweep ~135 deg left-to-right across the 90 deg vFOV widescreen while tapering vertically into a
 * wide headlight band rather than a circular flashlight spot. Linear 1/d decay keeps close walls from clipping white while
 * lighting corridors out to 52 m.
 */
export const HEADLAMP_BEAM = {
  color: 0xfff6e6,
  candela: 145,
  decay: 1,
  range: 52,
  cone: 0.78,
  soft: 0.85,
  splay: 0.42,
  spread: 0.14,
  browUp: 0.06,
  browFwd: 0.08,
  aimDist: 20,
} as const;

const UP = new THREE.Vector3(0, 1, 0);
const COS_SPLAY = Math.cos(HEADLAMP_BEAM.splay);
const SIN_SPLAY = Math.sin(HEADLAMP_BEAM.splay);
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();

function makeLamp(name: string): THREE.SpotLight {
  const light = new THREE.SpotLight(
    HEADLAMP_BEAM.color,
    0,
    HEADLAMP_BEAM.range,
    HEADLAMP_BEAM.cone,
    HEADLAMP_BEAM.soft,
    HEADLAMP_BEAM.decay,
  );
  light.name = name;
  return light;
}

export class HeadlampChip {
  readonly left: THREE.SpotLight;
  readonly right: THREE.SpotLight;
  readonly lights: readonly [THREE.SpotLight, THREE.SpotLight];

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    this.left = makeLamp('headlamp-left');
    this.right = makeLamp('headlamp-right');
    this.lights = [this.left, this.right];
    const scene = ctx.render?.scene;
    if (scene) {
      scene.add(this.left, this.left.target, this.right, this.right.target);
    }
  }

  /** True while the headlights are actively illuminating the world. */
  get active(): boolean {
    return this.left.intensity > 0 || this.right.intensity > 0;
  }

  /** Updates both headlight transforms and intensity from the player's brow and look direction. */
  update(): void {
    const p = this.ctx.player;
    const on = this.chips.headlamp && p.alive && !p.parked;
    if (!on) {
      if (this.left.intensity !== 0) this.left.intensity = 0;
      if (this.right.intensity !== 0) this.right.intensity = 0;
      return;
    }

    _fwd.copy(p.forward);
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    else _fwd.normalize();

    _right.crossVectors(_fwd, UP);
    if (_right.lengthSq() < 1e-6) {
      const yaw = p.yaw ?? 0;
      _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    } else {
      _right.normalize();
    }

    _origin.copy(p.eye);
    _origin.y += HEADLAMP_BEAM.browUp;
    _origin.addScaledVector(_fwd, HEADLAMP_BEAM.browFwd);

    const { spread, aimDist, candela } = HEADLAMP_BEAM;

    this.left.intensity = candela;
    this.left.position.copy(_origin).addScaledVector(_right, -spread);
    _dir.copy(_fwd).multiplyScalar(COS_SPLAY).addScaledVector(_right, -SIN_SPLAY);
    this.left.target.position.copy(this.left.position).addScaledVector(_dir, aimDist);
    this.left.updateMatrixWorld();
    this.left.target.updateMatrixWorld();

    this.right.intensity = candela;
    this.right.position.copy(_origin).addScaledVector(_right, spread);
    _dir.copy(_fwd).multiplyScalar(COS_SPLAY).addScaledVector(_right, SIN_SPLAY);
    this.right.target.position.copy(this.right.position).addScaledVector(_dir, aimDist);
    this.right.updateMatrixWorld();
    this.right.target.updateMatrixWorld();
  }

  reset(): void {
    this.left.intensity = 0;
    this.right.intensity = 0;
  }

  dispose(): void {
    for (const light of this.lights) {
      light.intensity = 0;
      light.removeFromParent();
      light.target.removeFromParent();
      light.dispose();
    }
  }
}
