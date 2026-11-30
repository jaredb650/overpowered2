/**
 * A vat of tallow on the boil: the surface under the Abattoir Bridge and along the Slurry Trench.
 *
 * A grey-amber scum of plates that drifts, with the heat of what is under it showing dull orange in the cracks between
 * them, and bubbles that swell through it and burst. It is a look, not a hazard: the map and the mission decide what
 * falling in does.
 *
 * Origin: the centre of the surface, at the liquid's level. `width` runs along X, `depth` along Z.
 * Call `update(dt)` every frame with the world's `ctx.time.dt`, so it slows with the world.
 */
import * as THREE from 'three';
import { TALLOW, Parts, cached, lathe, seeded, tallowMaterials, patched, canvasTexture, kitGeneration, onKitDispose } from './core';

export interface BoilingSumpOpts {
  /** Different seeds put the bubbles in different places. */
  seed?: number;
  /** How many bubbles are alive at once. Default one per 5 square metres, between 4 and 36. */
  bubbles?: number;
}

export interface BoilingSump {
  group: THREE.Group;
  surface: THREE.Mesh;
  /** Advances the drift, the glow and the bubbles. */
  update(dt: number): void;
  /** 0 a cold skin to 1 a rolling boil (the default): the glow in the cracks and how fast it bubbles. */
  setHeat(level: number): void;
  dispose(): void;
}

/** Metres of surface one repeat of the scum covers. */
const TILE = 3.2;
const SIZE = 256;

interface Skin { map: THREE.Texture; glow: THREE.Texture }
let skin: Skin | null = null;
let skinGeneration = -1;

/** The scum, drawn once: cells of set tallow with dark seams, and the same seams as a light map. It tiles. */
function makeSkin(): Skin {
  const cells = 7;
  const rng = seeded(4471);
  const px: number[] = [], py: number[] = [], shade: number[] = [];
  for (let i = 0; i < cells * cells; i++) {
    px.push(rng.range(0.12, 0.88));
    py.push(rng.range(0.12, 0.88));
    shade.push(rng.range(0.62, 1.1));
  }
  const TAU = Math.PI * 2;
  /** Distance to the nearest plate centre and to the second nearest, and which plate is nearest. */
  const sample = (u0: number, v0: number): [number, number, number] => {
    // Bend the grid first (in whole waves, so it still tiles): the seams come out curved, not ruled.
    const u = u0 + 0.035 * Math.sin(TAU * (2 * v0 + 0.3)) + 0.02 * Math.sin(TAU * (5 * v0 + u0));
    const v = v0 + 0.035 * Math.sin(TAU * (2 * u0 + 0.7)) + 0.02 * Math.sin(TAU * (4 * u0 - v0));
    const cx = Math.floor(u * cells), cy = Math.floor(v * cells);
    let d1 = 9, d2 = 9, who = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const gx = cx + ox, gy = cy + oy;
      const k = ((((gy % cells) + cells) % cells) * cells) + (((gx % cells) + cells) % cells);
      const d = Math.hypot((gx + px[k]!) / cells - u, (gy + py[k]!) / cells - v) * cells;
      if (d < d1) { d2 = d1; d1 = d; who = k; } else if (d < d2) d2 = d;
    }
    return [d1, d2, who];
  };
  const paint = (seams: boolean) => (c: CanvasRenderingContext2D, w: number, h: number) => {
    const img = c.createImageData(w, h);
    const noise = seeded(seams ? 3 : 9);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, v = (y + 0.5) / h;
      const [d1, d2, who] = sample(u, v);
      // Seams open and close across the surface: where they close, plates have set together into rafts.
      const open = 0.5 + 0.5 * Math.sin(TAU * (u + 2 * v)) * Math.sin(TAU * (2 * u - v + 0.2));
      const width = 0.02 + 0.2 * open * open;
      const seam = Math.max(0, 1 - (d2 - d1) / width);
      const o = (y * w + x) * 4;
      if (seams) {
        // Light: only in the open seams, hottest down the middle of each.
        const hot = seam * seam * open;
        img.data[o] = 255 * Math.min(1, hot);
        img.data[o + 1] = 255 * Math.min(1, hot * 0.8);
        img.data[o + 2] = 255 * Math.min(1, hot * 0.34);
      } else {
        // Plates: grey tallow gone amber, thicker and paler at the middle, wrinkled; seams dark.
        const wrinkle = 0.5 + 0.5 * Math.sin(d1 * 21 + who);
        const s = shade[who]! * (0.82 + 0.18 * Math.min(1, d1 * 1.5)) * (0.93 + 0.07 * wrinkle) * (0.95 + 0.1 * noise.next());
        const k = 1 - seam * 0.85;
        img.data[o] = Math.min(255, 104 * s * k + 30 * seam);
        img.data[o + 1] = Math.min(255, 92 * s * k + 17 * seam);
        img.data[o + 2] = Math.min(255, 62 * s * k + 6 * seam);
      }
      img.data[o + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  };
  const tile = (t: THREE.Texture): THREE.Texture => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  return { map: tile(canvasTexture(SIZE, SIZE, paint(false))), glow: tile(canvasTexture(SIZE, SIZE, paint(true))) };
}

function sharedSkin(): Skin {
  if (!skin || skinGeneration !== kitGeneration()) {
    skin = makeSkin();
    skinGeneration = kitGeneration();
  }
  return skin;
}

onKitDispose(() => {
  skin?.map.dispose();
  skin?.glow.dispose();
  skin = null;
});

interface Bubble { x: number; z: number; r: number; age: number; life: number }

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function createBoilingSumpSurface(width: number, depth: number, opts: BoilingSumpOpts = {}): BoilingSump {
  const shared = sharedSkin();
  // Each surface drifts by itself, so each has its own handles on the two shared pictures.
  const map = shared.map.clone(), glow = shared.glow.clone();
  // A copy of a texture is not sent to the GPU until it is marked; the picture behind it is uploaded once and shared.
  map.needsUpdate = glow.needsUpdate = true;
  const material = patched(new THREE.MeshStandardMaterial({
    map, emissiveMap: glow, emissive: new THREE.Color('#ffa23c'), emissiveIntensity: 0.5, metalness: 0, roughness: 0.42,
  }));
  const plane = new THREE.PlaneGeometry(width, depth, 1, 1);
  plane.rotateX(-Math.PI / 2);
  const uv = plane.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (width / TILE), uv.getY(i) * (depth / TILE));
  const surface = new THREE.Mesh(plane, material);
  surface.name = 'surface';
  const group = new THREE.Group();
  group.name = 'tallow:boilingSump';
  group.add(surface);

  // Bubbles: one dome, drawn as many.
  const dome = cached('sump:bubble', () => {
    const b = new Parts();
    b.wax(lathe([1, 0, 0.92, 0.38, 0.7, 0.72, 0.38, 0.93, 0, 1], 8, { soft: true }), TALLOW.tallowDeep, {
      grade: (p, c) => c.multiplyScalar(0.5 + 0.4 * p.y),
    });
    return b;
  }).geo.get('wax')!;
  const count = Math.round(Math.min(36, Math.max(4, opts.bubbles ?? (width * depth) / 5)));
  const bubbles = new THREE.InstancedMesh(dome, tallowMaterials().wax, count);
  bubbles.name = 'bubbles';
  bubbles.frustumCulled = false;
  group.add(bubbles);

  const rng = seeded(opts.seed ?? 1);
  const pool: Bubble[] = [];
  const respawn = (b: Bubble, wait: number) => {
    b.r = rng.range(0.1, 0.42);
    b.x = rng.range(-width / 2 + b.r, width / 2 - b.r);
    b.z = rng.range(-depth / 2 + b.r, depth / 2 - b.r);
    b.life = rng.range(1.1, 3.0);
    b.age = -wait;
  };
  for (let i = 0; i < count; i++) {
    const b: Bubble = { x: 0, z: 0, r: 0, age: 0, life: 1 };
    respawn(b, 0);
    b.age = rng.next() * b.life;
    pool.push(b);
  }

  let heat = 1, clock = 0;
  const place = () => {
    for (let i = 0; i < count; i++) {
      const b = pool[i]!;
      const k = b.age / b.life;
      let wide = 0, tall = 0;
      if (k > 0 && k < 1) {
        // Swells slowly, holds, then goes flat and wide in the last tenth: the burst.
        const swell = Math.min(1, k / 0.55);
        const eased = swell * swell * (3 - 2 * swell);
        const burst = Math.max(0, (k - 0.9) / 0.1);
        wide = b.r * eased * (1 + 0.35 * burst);
        tall = b.r * 0.62 * eased * (1 - burst);
      }
      _m.compose(_p.set(b.x, 0.002, b.z), _q.identity(), _s.set(wide, tall, wide));
      bubbles.setMatrixAt(i, _m);
    }
    bubbles.instanceMatrix.needsUpdate = true;
  };
  place();

  return {
    group, surface,
    update: dt => {
      clock += dt;
      // Two slow drifts at an angle to each other: the plates slide, and the light under them slides a little differently.
      map.offset.set(clock * 0.011, clock * 0.006);
      glow.offset.set(clock * 0.011 + Math.sin(clock * 0.21) * 0.004, clock * 0.006 + Math.cos(clock * 0.17) * 0.004);
      material.emissiveIntensity = heat * (0.46 + 0.07 * Math.sin(clock * 1.7) + 0.04 * Math.sin(clock * 4.3));
      const rate = dt * (0.25 + 0.75 * heat);
      for (let i = 0; i < count; i++) {
        const b = pool[i]!;
        b.age += rate;
        if (b.age >= b.life) respawn(b, rng.range(0, 1.2));
      }
      place();
    },
    setHeat: level => {
      heat = Math.min(1, Math.max(0, level));
      material.emissiveIntensity = heat * 0.46;
      bubbles.visible = heat > 0.02;
    },
    dispose: () => {
      map.dispose();
      glow.dispose();
      material.dispose();
      plane.dispose();
      bubbles.dispose();
    },
  };
}
