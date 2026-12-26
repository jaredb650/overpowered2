/**
 * The picture of the Frame on its own armour screen: the arms, shoulders, head and legs it really wears, from the front and
 * mirrored, so the left arm is on the left. The live models are drawn once for each loadout into a small target and read
 * back as numbers; after that a change of damage only colours them again. Nothing here is drawn per frame.
 */
import * as THREE from 'three';
import type { Gun } from '../vehicles/guns';
import type { StandIn } from './cockpit';

const SIZE = 512;
/** Height and width of the picture's window, and how far ahead of the Frame its camera stands. */
const METRES = 10.5, AWAY = 20;
/** The arms hang out to the sides for it: pointed ahead they are only muzzles from the front. */
const ARM_PITCH = -0.8, ARM_SPLAY = 0.62;
/** What each pixel is part of, in the red channel. The legs are told apart by the side they stand on. */
const LEGS = 1, HULL = 2, POD = 3, ARMS = 4;

const _forward = new THREE.Vector3();

/** Everything flat-shaded off its own surface, so any part's geometry will do: part, light and depth. */
function plain(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { part: { value: 0 } },
    vertexShader: 'varying vec3 v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); v = p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform float part; varying vec3 v;
      void main() {
        vec3 n = normalize(cross(dFdx(v), dFdy(v)));
        gl_FragColor = vec4(part * 50. / 255., .5 + .5 * dot(n, normalize(vec3(.5, .75, .45))), (-v.z - ${(AWAY - 8).toFixed(1)}) / 16., 1.);
      }`,
  });
}

/** The read-back turned into brightness and part, cropped to the Frame and mirrored. Lines where the surface breaks. */
export function develop(pixels: Uint8Array, size: number): { w: number; h: number; light: Uint8Array; part: Uint8Array } | null {
  let x0 = size, x1 = -1, y0 = size, y1 = -1;
  for (let i = 0; i < size * size; i++) {
    if (!pixels[i * 4]) continue;
    const x = i % size, y = (i / size) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, light = new Uint8Array(w * h), part = new Uint8Array(w * h);
  const at = (x: number, y: number, c: number) => x < size && y < size ? pixels[(y * size + x) * 4 + c]! : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Rows come back from the bottom up. The camera faces the Frame, so its right is on the left until this turns it.
      const sx = x1 - x, sy = y1 - y, id = Math.round(at(sx, sy, 0) / 50), i = y * w + x;
      if (!id) continue;
      const lit = at(sx, sy, 1), deep = at(sx, sy, 2);
      let line = false;
      for (let k = 0; k < 2 && !line; k++) {
        const nx = sx + (k ? 0 : 2), ny = sy + (k ? 2 : 0);
        line = at(nx, ny, 0) !== at(sx, sy, 0) || Math.abs(at(nx, ny, 2) - deep) > 5 || Math.abs(at(nx, ny, 1) - lit) > 84;
      }
      // The guns stand out from the body behind them.
      light[i] = line ? 255 : id === ARMS ? 46 + (lit / 255) ** 2 * 118 : 24 + (lit / 255) ** 2 * 96;
      // The camera's right is the Frame's left.
      part[i] = id === LEGS ? sx > size / 2 ? 0 : 1 : id === POD ? 3 : 2;
    }
  }
  return { w, h, light, part };
}

/** Left leg, right leg, hull and arms, right shoulder. */
export type PartColors = readonly [string, string, string, string];

export class FramePortrait {
  /** Goes up with each new picture. 0 until there is one. */
  version = 0;
  private picture: ReturnType<typeof develop> = null;
  private canvas: HTMLCanvasElement | null = null;
  private colored = '';
  private kit: unknown = null;
  private left: Gun | null = null;
  private right: Gun | null = null;

  /** Takes the picture if what is worn has changed and the Frame is standing. */
  take(renderer: THREE.WebGLRenderer | undefined, kit: unknown, body: StandIn, left: Gun, right: Gun, yaw: number, standing: boolean): this {
    if (!standing || (kit === this.kit && left === this.left && right === this.right) || !renderer?.readRenderTargetPixelsAsync) return this;
    this.kit = kit;
    this.left = left;
    this.right = right;
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const pixels = new Uint8Array(SIZE * SIZE * 4), material = plain();
    this.draw(renderer, target, material, body, left, right, yaw);
    void renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE, pixels).then(() => {
      // Something else may have been fitted while this one was on its way.
      if (kit !== this.kit || left !== this.left || right !== this.right) return;
      this.picture = develop(pixels, SIZE);
      this.colored = '';
      if (this.picture) this.version++;
    }).catch(() => { /* A lost context: the screen stays without a picture. */ }).finally(() => {
      target.dispose();
      material.dispose();
    });
    return this;
  }

  private draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, material: THREE.ShaderMaterial, body: StandIn, left: Gun, right: Gun, yaw: number): void {
    // The models stay where they are in the world: this only lists them.
    const set = new THREE.Scene(), half = METRES / 2;
    set.overrideMaterial = material;
    const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, AWAY * 2);
    _forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    camera.position.copy(body.legs.position).addScaledVector(_forward, AWAY);
    camera.position.y += half - 0.6;
    camera.rotation.y = yaw + Math.PI;
    // The right shoulder's mount, told by where it stands on the hull.
    const [px, py, pz] = body.places.shoulders[0]!;
    const pod = body.hull.children.find(c => c.children.length > 0 && c.position.x === px && c.position.y === py && c.position.z === pz);
    const was = [body.hull.visible, left.root.rotation.x, left.root.rotation.y, right.root.rotation.x, right.root.rotation.y] as const;
    const before = renderer.getRenderTarget(), auto = renderer.autoClear, alpha = renderer.getClearAlpha();
    const pass = (part: number, clear: boolean, ...what: THREE.Object3D[]) => {
      set.children = what;
      material.uniforms.part!.value = part;
      material.uniformsNeedUpdate = true;
      renderer.autoClear = clear;
      renderer.render(set, camera);
    };
    body.hull.visible = true;
    left.root.rotation.x = right.root.rotation.x = ARM_PITCH;
    left.root.rotation.y = yaw + ARM_SPLAY;
    right.root.rotation.y = yaw - ARM_SPLAY;
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    if (pod) pod.visible = false;
    pass(HULL, true, body.torso);
    pass(ARMS, false, left.root, right.root);
    if (pod) {
      pod.visible = true;
      pass(POD, false, pod);
    }
    pass(LEGS, false, body.legs);
    set.children = [];
    renderer.setRenderTarget(before);
    renderer.setClearAlpha(alpha);
    renderer.autoClear = auto;
    [body.hull.visible, left.root.rotation.x, left.root.rotation.y, right.root.rotation.x, right.root.rotation.y] = was;
  }

  /** The picture in these colours, made again only when one of them has changed. */
  image(colors: PartColors): HTMLCanvasElement | null {
    const p = this.picture;
    if (!p) return null;
    const key = colors.join();
    if (key === this.colored) return this.canvas;
    this.colored = key;
    const canvas = this.canvas ??= document.createElement('canvas');
    canvas.width = p.w;
    canvas.height = p.h;
    const g = canvas.getContext('2d')!, image = g.createImageData(p.w, p.h), out = image.data;
    const rgb = colors.map(c => parseInt(c.slice(1), 16));
    for (let i = 0; i < p.light.length; i++) {
      if (!p.light[i]) continue;
      const c = rgb[p.part[i]!]!;
      out[i * 4] = c >> 16;
      out[i * 4 + 1] = c >> 8 & 255;
      out[i * 4 + 2] = c & 255;
      out[i * 4 + 3] = p.light[i]!;
    }
    g.putImageData(image, 0, 0);
    return canvas;
  }
}
