import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { mulberry32 } from '../../core/math';

/** A branching spray for the street trees. Alpha testing keeps the leaves in the opaque pass. */
export function buildFoliageMaterial(ctx: Ctx): THREE.Material {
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
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.9, vertexColors: true,
  });
  const patched = ctx.render.materials?.patch?.(mat);
  return patched instanceof THREE.Material ? patched : mat;
}
