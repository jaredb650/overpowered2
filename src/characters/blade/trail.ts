/**
 * The ribbon a moving blade leaves: the last few places its edge was, from the middle of the steel to the point, fading out.
 * It follows the sword itself, so it is right for every cut there is and for the ones nobody planned. Between two frames the
 * blade is taken to have turned, not jumped, so a fast cut is an arc and not a fan of boards. One mesh a sword, and nothing is
 * drawn while the blade is slow.
 */
import * as THREE from 'three';

/** Places kept, the most put in between two frames, and points across the ribbon (dark, dim, bright). */
const ROWS = 48, BETWEEN = 6;
const ACROSS = [0, 0.62, 1] as const;
const LIGHT = [0, 0.16, 1] as const;
/** Seconds a place stays lit, and the tip speed (m/s) at which the ribbon starts and at which it is full. */
const LIFE = 0.12, SPEED = [8, 18] as const;
/** Radians a step between two places may turn. */
const STEP = 0.12;

const _hilt = new THREE.Vector3();
const _way = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _tip = new THREE.Vector3();

interface Row { hilt: THREE.Vector3; way: THREE.Vector3; age: number; heat: number }

export class BladeTrail {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(ROWS * ACROSS.length * 3);
  private readonly col = new Float32Array(ROWS * ACROSS.length * 3);
  private readonly rows: Row[] = [];
  private readonly color = new THREE.Color();
  private readonly lastHilt = new THREE.Vector3();
  private readonly lastWay = new THREE.Vector3();
  private lastHeat = 0;
  private seen = false;
  /** How bright: 1 for cold steel, more once it burns. */
  gain = 1;

  /** Add `mesh` to the scene itself: its points are the world's. */
  constructor(color: number) {
    this.color.set(color);
    for (let i = 0; i < ROWS; i++) this.rows.push({ hilt: new THREE.Vector3(), way: new THREE.Vector3(0, 1, 0), age: LIFE, heat: 0 });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    const n = ACROSS.length;
    for (let i = 0; i < ROWS - 1; i++) {
      for (let k = 0; k < n - 1; k++) {
        const a = i * n + k, b = a + n;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.mesh.name = 'bladeTrail';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  setColor(hex: number, gain: number): void {
    this.color.set(hex);
    this.gain = gain;
  }

  private put(hilt: THREE.Vector3, way: THREE.Vector3, age: number, heat: number): void {
    const r = this.rows.pop()!;
    r.hilt.copy(hilt);
    r.way.copy(way);
    r.age = age;
    r.heat = heat;
    this.rows.unshift(r);
  }

  /** `sword`'s world matrix is this frame's. `from`, `to`: along its own +Y, where the ribbon begins and ends. */
  update(sword: THREE.Object3D, from: number, to: number, dt: number): void {
    if (dt <= 0) return;
    // The hilt, and the whole length of the blade to where the ribbon ends as one vector: a turn of it is an arc.
    _hilt.set(0, 0, 0).applyMatrix4(sword.matrixWorld);
    _tip.set(0, to, 0).applyMatrix4(sword.matrixWorld);
    _way.subVectors(_tip, _hilt);
    for (const r of this.rows) r.age += dt;
    let heat = 0;
    if (this.seen) {
      const speed = _tip.distanceTo(_p.copy(this.lastHilt).add(this.lastWay)) / dt;
      // A jump (he was moved, not swung) is no cut.
      heat = speed > 220 ? 0 : THREE.MathUtils.clamp((speed - SPEED[0]) / (SPEED[1] - SPEED[0]), 0, 1);
      const turn = this.lastWay.angleTo(_way);
      const n = heat > 0 || this.lastHeat > 0 ? Math.min(BETWEEN, Math.floor(turn / STEP)) : 0;
      const len0 = this.lastWay.length(), len1 = _way.length();
      const s = Math.sin(turn);
      for (let i = 1; i <= n; i++) {
        const u = i / (n + 1);
        if (s < 1e-3) _d.lerpVectors(this.lastWay, _way, u);
        else _d.copy(this.lastWay).multiplyScalar(Math.sin((1 - u) * turn) / s / len0).addScaledVector(_way, Math.sin(u * turn) / s / len1).multiplyScalar(len0 + (len1 - len0) * u);
        this.put(_p.lerpVectors(this.lastHilt, _hilt, u), _d, dt * (1 - u), this.lastHeat + (heat - this.lastHeat) * u);
      }
    }
    this.put(_hilt, _way, 0, heat);
    this.lastHilt.copy(_hilt);
    this.lastWay.copy(_way);
    this.lastHeat = heat;
    this.seen = true;

    let any = false;
    const inner = from / to;
    let v = 0;
    for (const r of this.rows) {
      const k = r.age < LIFE ? (1 - r.age / LIFE) ** 1.7 * r.heat * this.gain : 0;
      if (k > 0.01) any = true;
      for (let j = 0; j < ACROSS.length; j++) {
        const at = inner + (1 - inner) * ACROSS[j]!, lit = k * LIGHT[j]!;
        this.pos[v] = r.hilt.x + r.way.x * at;
        this.pos[v + 1] = r.hilt.y + r.way.y * at;
        this.pos[v + 2] = r.hilt.z + r.way.z * at;
        this.col[v] = this.color.r * lit;
        this.col[v + 1] = this.color.g * lit;
        this.col[v + 2] = this.color.b * lit;
        v += 3;
      }
    }
    this.mesh.visible = any;
    if (!any) return;
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.seen = false;
    this.lastHeat = 0;
    this.mesh.visible = false;
    for (const r of this.rows) r.heat = 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
