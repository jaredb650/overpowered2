import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { mulberry32 } from '../../core/math';
import { SHADOW_ONLY_LAYER } from '../../render/MoonShadows';

/**
 * A spray for trees that are seen from close by: many small lobed leaves, each with its own hue, a midrib, side veins and spots.
 * The colours lie around white, since the vertex tint gives the tree its season.
 */
function fineSpray(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!, rng = mulberry32(41029);
  c.lineCap = c.lineJoin = 'round';
  const leaf = (x: number, y: number, angle: number, h: number): void => {
    const lobes = 2 + Math.floor(rng() * 2), w = h * (0.3 + 0.16 * rng()), curl = (rng() - 0.5) * 0.24 * h;
    const v = 150 + 90 * rng(), hue = rng();
    const rgb = (k: number) => `rgb(${Math.min(255, v * k * (1.08 - 0.2 * hue))},${Math.min(255, v * k * (0.62 + 0.62 * hue))},${v * k * 0.8})`;
    // Half of the outline, from the stalk to the tip: a lobe, a notch, a smaller lobe.
    const half: [number, number][] = [];
    for (let i = 0; i < lobes; i++) {
      const t = (i + 0.62) / (lobes + 0.35), r = w * Math.sin(Math.PI * Math.min(t + 0.16, 0.94)) * (0.9 + 0.25 * rng());
      half.push([r, t], [r * 0.56, t + 0.34 / lobes]);
    }
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    for (const s of [-1, 1]) {
      const at = (r: number, t: number): [number, number] => [s * r + curl * t * t, -h * t];
      c.beginPath();
      c.moveTo(0, 0);
      let pt = 0;
      for (const [r, t] of [...half, [0, 1] as [number, number]]) {
        const [cx, cy] = at(r * 1.12, (pt + t) / 2), [ex, ey] = at(r, t);
        c.quadraticCurveTo(cx, cy, ex, ey);
        pt = t;
      }
      c.quadraticCurveTo(curl * 0.3, -h * 0.5, 0, 0);
      // One half of a folded leaf always lies in its own shade.
      c.fillStyle = c.strokeStyle = rgb(s > 0 ? 0.94 : 0.67);
      c.lineWidth = 0.8;
      c.fill();
      c.stroke();
      c.strokeStyle = rgb(s > 0 ? 1.4 : 1.12);
      c.lineWidth = 0.9;
      for (let i = 0; i < lobes; i++) {
        const [r, t] = half[i * 2]!, [ax, ay] = at(0, Math.max(t - 0.24, 0.06)), [bx, by] = at(r * 0.84, t);
        c.beginPath();
        c.moveTo(ax, ay);
        c.lineTo(bx, by);
        c.stroke();
      }
    }
    c.strokeStyle = rgb(1.5);
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, h * 0.14);
    c.quadraticCurveTo(0, -h * 0.5, curl * 0.86, -h * 0.93);
    c.stroke();
    c.fillStyle = 'rgba(70,40,24,0.55)';
    for (let i = Math.floor(rng() * 4); i > 0; i--) {
      c.beginPath();
      c.arc((rng() - 0.5) * w, -h * (0.25 + 0.5 * rng()), 0.8 + 1.4 * rng(), 0, 7);
      c.fill();
    }
    c.restore();
  };
  const twig = (x: number, y: number, angle: number, length: number, depth: number): void => {
    const bend = angle + (rng() - 0.5) * 0.3, dx = Math.sin(bend) * length, dy = -Math.cos(bend) * length;
    c.strokeStyle = depth ? '#6b574a' : '#8d7a63';
    c.lineWidth = 1.4 + depth * 2.1;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + dx, y + dy);
    c.stroke();
    const n = depth ? 7 : 8;
    for (let i = 0; i < n; i++) {
      const t = 0.16 + 0.84 * i / (n - 1), a = bend + (i % 2 ? 1 : -1) * (1.15 - 0.7 * t + 0.35 * rng());
      if (depth) twig(x + t * dx, y + t * dy, a, length * (0.58 - 0.24 * t + 0.1 * rng()), depth - 1);
      else leaf(x + t * dx, y + t * dy, a + (rng() - 0.5) * 0.7, 27 + 27 * rng() * (1.15 - 0.3 * t));
    }
  };
  twig(512, 1000, 0.03, 640, 2);
  return canvas;
}

/** Leaves let light through, so they drop out of the static shadow map's one plain material and are drawn into it by this one. */
export function foliageShadow(mesh: THREE.Mesh): THREE.Mesh {
  const { map } = mesh.material as THREE.MeshStandardMaterial;
  const shadow = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({
    map, alphaTest: 0.3, colorWrite: false, side: THREE.DoubleSide, allowOverride: false,
  }));
  shadow.name = 'foliage:shadow';
  shadow.castShadow = true;
  shadow.layers.set(SHADOW_ONLY_LAYER);
  mesh.castShadow = false;
  return shadow;
}

/** A branching spray for the street trees. Alpha testing keeps the leaves in the opaque pass. `fine` ones bear a close look and glow with a sun behind them. */
export function buildFoliageMaterial(ctx: Ctx, fine = false): THREE.Material {
  const tex = new THREE.CanvasTexture(fine ? fineSpray() : plainSpray());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.36, side: THREE.DoubleSide, roughness: fine ? 0.62 : 0.9, vertexColors: true,
  });
  if (fine) mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 opMoonColor;')
      // Small leaves would vanish from the smaller pictures of the texture.
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 opTexel = fwidth(vMapUv) * 1024.0;
        diffuseColor.a *= 1.0 + 0.3 * max(log2(max(opTexel.x, opTexel.y)), 0.0);`)
      .replace('#include <opaque_fragment>', `float opBehind = max(dot(normalize(opWP - cameraPosition), opMoonDir), 0.0);
        outgoingLight += diffuseColor.rgb * vec3(1.05, 1.25, 0.6) * opMoonColor * (0.25 + 0.75 * abs(dot(opWN, opMoonDir))) * (0.09 + 0.26 * opBehind * opBehind) * (0.3 + 0.7 * opMoonVisibility(opWP, opMoonDir));
        #include <opaque_fragment>`);
  };
  const patched = ctx.render.materials?.patch?.(mat);
  return patched instanceof THREE.Material ? patched : mat;
}

function plainSpray(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!, rng = mulberry32(91017);
  c.lineCap = 'round';
  function twig(x: number, y: number, angle: number, length: number, depth: number): void {
    const dx = Math.sin(angle) * length, dy = -Math.cos(angle) * length;
    c.strokeStyle = depth ? '#716258' : '#b5ad8e';
    c.lineWidth = 1.6 + depth * 1.67;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + dx, y + dy);
    c.stroke();
    for (let i = 0; i < (depth ? 6 : 10); i++) {
      const t = 0.13 + 0.85 * i / (depth ? 5 : 9);
      const a = angle + (i % 2 ? 1 : -1) * (1.18 - t * 0.67 + 0.37 * rng());
      const px = x + t * dx, py = y + t * dy;
      if (depth) {
        twig(px, py, a, length * (0.61 - 0.24 * t + 0.09 * rng()), depth - 1);
        continue;
      }
      c.save();
      c.translate(px, py);
      c.rotate(a + (rng() - 0.5) * 0.88);
      const value = 148 + Math.floor(100 * rng());
      const w = 8 + 12 * rng(), h = 20 + 24 * rng();
      c.fillStyle = 'rgb(' + value + ',' + value + ',' + Math.floor(value * 0.86) + ')';
      c.beginPath();
      c.moveTo(0, 1);
      c.bezierCurveTo(-w, -0.25 * h, -0.55 * w, -0.68 * h, 0, -h);
      c.bezierCurveTo(w, -0.55 * h, 0.8 * w, -0.09 * h, 0, 1);
      c.fill();
      c.restore();
    }
  }
  twig(256, 486, 0.045, 318, 2);
  return canvas;
}
