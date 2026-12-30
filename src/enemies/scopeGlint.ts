/**
 * The light off a sniper's scope (owner, 2026-12-27): a hard white star on his glass whenever the gun is on you or near it, at any
 * range, so a man in a window two hundred steps away can be found before he fires. It swells while he takes his aim.
 *
 * Drawn from the body in front of this camera and nothing else, so every screen in co-op sees the glint of the gun that is on it.
 */
import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import type { Enemy } from './Enemy';

const MOST = 8;
/** The glass, from the muzzle, in the gun's own metres: back along the barrel and up. */
const GLASS = new THREE.Vector3(0, 0.074, -0.74);
/** Cosine off the barrel at which the first of it shows, and at which all of it does. */
export const OFF_LINE = 0.9;
const ON_LINE = 0.985;
/** Nothing at arm's length, all of it from here on. */
const NEAR = 9;
const FULL = 18;
/** Metres across for each metre away: the same small star on the screen from 20 m and from 90. */
const SIZE = 0.075;

const _at = new THREE.Vector3();
const _look = new THREE.Vector3();
const _to = new THREE.Vector3();

/** 0..1 for a gun `off` (cosine) the line to the camera, `dist` metres off. */
export const glintOf = (off: number, dist: number): number =>
  smoothstep(OFF_LINE, ON_LINE, off) * smoothstep(NEAR, FULL, dist);

/** A hot point with two long thin arms and two short ones: light off glass, not a lamp. */
function flare(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128, c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const image = g.createImageData?.(size, size);
  if (!image) return null;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = Math.abs(x + 0.5 - c) / c, v = Math.abs(y + 0.5 - c) / c, r = Math.hypot(u, v);
    const arm = (along: number, across: number, long: number): number => Math.max(0, 1 - along / long) ** 1.6 * Math.exp(-((across / 0.022) ** 2) * (1 + along * 5));
    const light = Math.exp(-((r / 0.075) ** 2)) * 1.4 + arm(u, v, 1) + arm(v, u, 0.62) + 0.16 * Math.max(0, 1 - r / 0.42) ** 2;
    const i = (y * size + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    image.data[i + 3] = Math.min(255, light * 255);
  }
  g.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

interface Star { sprite: THREE.Sprite; material: THREE.SpriteMaterial }
interface Armed { readonly muzzle?: THREE.Object3D | null }

export class ScopeGlints {
  private readonly stars: Star[] = [];
  /** For the probes: stars on screen this frame. */
  shown = 0;

  constructor(private readonly scene: () => THREE.Scene) {}

  /** The first sniper on the field brings them: most fights have none. */
  private build(): void {
    const scene = this.scene();
    const map = flare();
    for (let i = 0; i < MOST; i++) {
      const material = new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 6;
      sprite.name = 'scopeGlint';
      scene.add(sprite);
      this.stars.push({ sprite, material });
    }
  }

  update(enemies: readonly Enemy[], camera: THREE.Camera, now: number): void {
    let n = 0;
    for (let i = 0; i < enemies.length && n < MOST; i++) {
      const e = enemies[i]!;
      if ((e.id !== 'sniper' && e.id !== 'elite_sniper') || !e.alive || e.downed || !e.maim.gunArm) continue;
      if (this.stars.length === 0) this.build();
      const muzzle = (e.char as unknown as Armed).muzzle;
      if (!muzzle) continue;
      muzzle.updateWorldMatrix(true, false);
      _at.copy(GLASS).applyMatrix4(muzzle.matrixWorld);
      _look.setFromMatrixColumn(muzzle.matrixWorld, 2).normalize();
      _to.subVectors(camera.position, _at);
      const d = _to.length();
      if (d < NEAR) continue;
      _to.multiplyScalar(1 / d);
      const seen = glintOf(_look.dot(_to), d);
      if (seen <= 0.01) continue;
      const aiming = e.attack && e.attackPhase === 'windup' ? clamp(e.attackClock / Math.max(0.1, e.attackWindup)) : 0;
      // Glass in a hand that is never quite still.
      const alive = 0.78 + 0.16 * Math.sin(now * 5.3 + e.uid) + 0.1 * Math.sin(now * 13.7 + e.uid * 2.1);
      const s = this.stars[n++]!;
      // Clear of the barrel and the hood it sits in, or half of the star is inside them.
      s.sprite.position.copy(_at).addScaledVector(_to, 0.35);
      s.sprite.scale.setScalar(d * SIZE * (0.45 + 0.55 * seen) * (0.85 + 0.15 * alive) * (1 + 0.7 * aiming));
      s.material.rotation = 0.22 + Math.sin(now * 0.7 + e.uid) * 0.1;
      s.material.color.setRGB(1, 0.98, 1).multiplyScalar(seen * alive * (2.6 + 5 * aiming));
      s.sprite.visible = true;
    }
    this.shown = n;
    for (let i = n; i < this.stars.length; i++) this.stars[i]!.sprite.visible = false;
  }

  clear(): void {
    this.shown = 0;
    for (const s of this.stars) s.sprite.visible = false;
  }
}
