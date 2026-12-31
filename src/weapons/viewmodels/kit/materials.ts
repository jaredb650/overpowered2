/**
 * Viewmodel materials.
 *
 * One MeshStandardMaterial carries every opaque surface. Albedo, roughness, metalness, wear and heat are vertex
 * attributes, and all texture detail is triplanar in object space, so no model needs UVs and a part with six
 * different finishes is one draw call. The shader turns the edge tag into chipped paint, adds roughness breakup
 * and scratches, and hosts the perk looks (heat, berserk, frost) as shared uniforms.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { Gore4 } from '../../../core/gore4';
import { BLOOD_LAYERS, makeSpatter, SPATTER_FINE, SPATTER_SIZE, SPATTER_TILE } from '../blood';

export interface Patcher {
  patch<T extends THREE.MeshStandardMaterial>(material: T): T;
}

export interface VmUniforms {
  /** 0..1 gun heat from sustained fire. Lights surfaces with a heat tag. */
  uGunHeat: { value: number };
  /** 0..1 Hellfire. Lights the whole gun from the edges in. */
  uPerkHeat: { value: number };
  /** 0..1 Berserk pulse, driven by the rig. */
  uBerserk: { value: number };
  /** 0..1 frost cover. */
  uFrost: { value: number };
  /** Seconds, for crawling heat. */
  uClock: { value: number };
  /**
   * A magnified optic aimed (the ACOG): the eyepiece's clear circle in normalized device coordinates (x, y, radius in units of
   * the screen's half height) and the view depth of the eyepiece. Gun surfaces deeper than it inside the circle are not drawn,
   * so the eyepiece shows the world the camera's zoom magnifies and not the rail and barrel under it. Radius 0 is off.
   */
  uScope: { value: THREE.Vector4 };
  /** The view's width over its height, for that circle. */
  uScopeAspect: { value: number };
  /**
   * A blade sunk into a body or the floor (Anim.sink): the z in the model's frame past which (toward -z, the tip) the
   * weapon is not drawn. This covers every blade finish, including bevels and fullers. Far negative hides nothing.
   */
  uSink: { value: number };
}

/**
 * One surface's blood (../blood.ts `BloodCoat.write`). The guns share one set, which the rig fills from the coat of the gun
 * in the hands, and each glove has its own: a material each over one program.
 */
export interface BloodUniforms {
  uWater: { value: number };
  uWash: { value: Float32Array };
  /** Per layer, oldest first: the unit vector toward where the blood came from, in the mesh's own space, and its seed. */
  uBloodA: { value: THREE.Vector4[] };
  /** Per layer: how much, how wet (1 fresh, 0 dry), and the share that ignores how far forward a surface is. */
  uBloodB: { value: THREE.Vector4[] };
  /** The most any layer shows. At zero the shader does none of it. */
  uBloodOn: { value: number };
}

function bloodUniforms(): BloodUniforms {
  const row = () => Array.from({ length: BLOOD_LAYERS }, () => new THREE.Vector4(0, 0, -1, 0));
  return { uWash: { value: new Float32Array(BLOOD_LAYERS) }, uWater: { value: 0 }, uBloodA: { value: row() }, uBloodB: { value: row().map(v => v.set(0, 0, 0, 0)) }, uBloodOn: { value: 0 } };
}

// --- Detail textures -----------------------------------------------------------------------------

function lattice(size: number, period: number, rng: () => number): Float32Array {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const out = new Float32Array(size * size);
  const s = period / size;
  for (let y = 0; y < size; y++) {
    const fy = y * s;
    const y0 = Math.floor(fy);
    let ty = fy - y0;
    ty = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % period) * period;
    const r1 = ((y0 + 1) % period) * period;
    for (let x = 0; x < size; x++) {
      const fx = x * s;
      const x0 = Math.floor(fx);
      let tx = fx - x0;
      tx = tx * tx * (3 - 2 * tx);
      const c0 = x0 % period;
      const c1 = (x0 + 1) % period;
      const a = grid[r0 + c0]! + (grid[r0 + c1]! - grid[r0 + c0]!) * tx;
      const b = grid[r1 + c0]! + (grid[r1 + c1]! - grid[r1 + c0]!) * tx;
      out[y * size + x] = a + (b - a) * ty;
    }
  }
  return out;
}

function fbm(size: number, base: number, octaves: number, gain: number, rng: () => number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const period = Math.min(base << o, size);
    const layer = lattice(size, period, rng);
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + layer[i]! * amp;
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / total;
  return stretch(out);
}

/** Histogram stretch to 0..1, so shader thresholds mean the same thing for every noise. */
function stretch(a: Float32Array): Float32Array {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < a.length; i++) {
    if (a[i]! < lo) lo = a[i]!;
    if (a[i]! > hi) hi = a[i]!;
  }
  const k = 1 / (hi - lo || 1);
  for (let i = 0; i < a.length; i++) a[i] = (a[i]! - lo) * k;
  return a;
}

function scratches(size: number, rng: () => number): Float32Array {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  const line = (x: number, y: number, dx: number, dy: number, w: number, a: number) => {
    g.strokeStyle = `rgba(255,255,255,${a})`;
    g.lineWidth = w;
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + dx * 0.5 + dy * 0.05, y + oy + dy * 0.5 - dx * 0.05, x + ox + dx, y + oy + dy);
        g.stroke();
      }
    }
  };
  for (let i = 0; i < 520; i++) {
    const a = rng() * Math.PI * 2;
    const l = 8 + rng() * rng() * size * 0.5;
    line(rng() * size, rng() * size, Math.cos(a) * l, Math.sin(a) * l, 0.5 + rng() * 0.9, 0.15 + rng() * 0.6);
  }
  // Clusters of near-parallel marks read as handling wear rather than random hairs.
  for (let k = 0; k < 14; k++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const a = rng() * Math.PI * 2;
    for (let i = 0; i < 14; i++) {
      const l = 14 + rng() * 44;
      const aa = a + (rng() - 0.5) * 0.25;
      line(cx + (rng() - 0.5) * 36, cy + (rng() - 0.5) * 36, Math.cos(aa) * l, Math.sin(aa) * l, 0.6 + rng() * 0.6, 0.3 + rng() * 0.5);
    }
  }
  const px = g.getImageData(0, 0, size, size).data;
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4]! / 255;
  return out;
}

function dataTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function makeDetail(): { detail: THREE.DataTexture; normal: THREE.DataTexture } {
  const size = 512;
  const rng = mulberry32(0x0b5e55ed);
  const grunge = fbm(size, 4, 6, 0.55, rng);
  const scr = scratches(size, rng);
  const grain = fbm(size, 96, 3, 0.7, rng);
  const chip = fbm(size, 12, 6, 0.62, rng);
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    px[i * 4] = grunge[i]! * 255;
    px[i * 4 + 1] = scr[i]! * 255;
    px[i * 4 + 2] = grain[i]! * 255;
    px[i * 4 + 3] = chip[i]! * 255;
  }
  // Normal from a height of casting grain with scratches cut into it.
  const h = new Float32Array(size * size);
  for (let i = 0; i < h.length; i++) h[i] = grain[i]! * 0.55 + chip[i]! * 0.35 - scr[i]! * 0.5;
  const nx = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const yu = ((y + size - 1) % size) * size;
    const yd = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const xl = (x + size - 1) % size;
      const xr = (x + 1) % size;
      const dx = (h[y * size + xr]! - h[y * size + xl]!) * 2.2;
      const dy = (h[yd + x]! - h[yu + x]!) * 2.2;
      const i = (y * size + x) * 4;
      nx[i] = Math.max(0, Math.min(255, 127.5 - dx * 127.5));
      nx[i + 1] = Math.max(0, Math.min(255, 127.5 - dy * 127.5));
      nx[i + 2] = 255;
      nx[i + 3] = 255;
    }
  }
  return { detail: dataTexture(px, size), normal: dataTexture(nx, size) };
}

// --- Decal atlas ---------------------------------------------------------------------------------

type Region = readonly [number, number, number, number];

function makeDecals(): { texture: THREE.CanvasTexture; regions: Record<string, Region> } {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const regions: Record<string, Region> = {};
  let x = 8;
  let y = 8;
  let rowH = 0;
  const place = (name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    if (x + w > S - 8) {
      x = 8;
      y += rowH + 8;
      rowH = 0;
    }
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = g.strokeStyle = '#fff';
    draw(g, w, h);
    g.restore();
    regions[name] = [x / S, 1 - (y + h) / S, (x + w) / S, 1 - y / S];
    x += w + 8;
    rowH = Math.max(rowH, h);
  };
  const text = (s: string, font: string, spacing = 0) => (g2: CanvasRenderingContext2D, w: number, h: number) => {
    g2.font = font;
    g2.textBaseline = 'middle';
    g2.textAlign = 'center';
    (g2 as unknown as { letterSpacing: string }).letterSpacing = `${spacing}px`;
    g2.fillText(s, w / 2, h / 2 + 1);
  };
  const STENCIL = '800 44px "Courier New", monospace';
  const TECH = '700 26px "Courier New", monospace';
  place('op2', 256, 64, text('OP-2', STENCIL, 8));
  place('crucible', 320, 48, text('CRUCIBLE ARMS', TECH, 3));
  place('cal9', 256, 40, text('9x25 CASELESS', TECH, 2));
  place('cal12', 256, 40, text('12 GA  3.5"', TECH, 2));
  place('cal30', 256, 40, text('20x138B HE-I', TECH, 2));
  place('cal50', 256, 40, text('.500 JUDGE', TECH, 3));
  place('hv', 320, 48, text('!! 40 kV !!', TECH, 3));
  place('lance', 320, 64, text('LANCE MK IV', STENCIL, 5));
  place('kiln', 256, 64, text('KILN', STENCIL, 12));
  place('flam', 320, 48, text('FLAMMABLE', TECH, 5));
  place('stake', 320, 48, text('REBAR 16 MM', TECH, 3));
  place('press', 320, 48, text('MAX 300 BAR', TECH, 3));
  place('saw', 320, 64, text('BUZZSAW', STENCIL, 6));
  place('judge', 256, 64, text('JUDGE', STENCIL, 8));
  place('he', 128, 48, text('HE', STENCIL, 4));
  place('serial', 320, 36, text('SN 0451-77-OP2', TECH, 2));
  place('fire', 192, 40, text('SAFE  SEMI  AUTO', '700 17px "Courier New", monospace', 1));
  place('hazard', 256, 64, (g2, w, h) => {
    for (let i = -2; i < 12; i++) {
      g2.beginPath();
      g2.moveTo(i * 40, h);
      g2.lineTo(i * 40 + 20, h);
      g2.lineTo(i * 40 + 20 + h, 0);
      g2.lineTo(i * 40 + h, 0);
      g2.closePath();
      g2.fill();
    }
    void w;
  });
  place('warn', 96, 96, (g2, w, h) => {
    g2.lineWidth = 7;
    g2.lineJoin = 'round';
    g2.beginPath();
    g2.moveTo(w / 2, 8);
    g2.lineTo(w - 8, h - 10);
    g2.lineTo(8, h - 10);
    g2.closePath();
    g2.stroke();
    g2.font = '800 48px "Courier New", monospace';
    g2.textAlign = 'center';
    g2.textBaseline = 'middle';
    g2.fillText('!', w / 2, h / 2 + 10);
  });
  place('arrow', 96, 64, (g2, w, h) => {
    g2.beginPath();
    g2.moveTo(4, h / 2 - 9);
    g2.lineTo(w - 36, h / 2 - 9);
    g2.lineTo(w - 36, 6);
    g2.lineTo(w - 4, h / 2);
    g2.lineTo(w - 36, h - 6);
    g2.lineTo(w - 36, h / 2 + 9);
    g2.lineTo(4, h / 2 + 9);
    g2.closePath();
    g2.fill();
  });
  place('ticks', 256, 32, (g2, w, h) => {
    for (let i = 0; i <= 25; i++) g2.fillRect(i * (w - 3) / 25, 0, 3, i % 5 === 0 ? h : h * 0.55);
  });
  place('dial', 128, 128, (g2, w, h) => {
    g2.lineWidth = 4;
    g2.beginPath();
    g2.arc(w / 2, h / 2, w / 2 - 5, Math.PI * 0.75, Math.PI * 2.25);
    g2.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      const r0 = w / 2 - (i % 5 === 0 ? 24 : 16);
      g2.lineWidth = i % 5 === 0 ? 5 : 3;
      g2.beginPath();
      g2.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
      g2.lineTo(w / 2 + Math.cos(a) * (w / 2 - 6), h / 2 + Math.sin(a) * (w / 2 - 6));
      g2.stroke();
    }
    g2.font = '700 18px "Courier New", monospace';
    g2.textAlign = 'center';
    g2.fillText('BAR', w / 2, h - 20);
  });
  // Family members. Added at the end, so nothing above moves in the atlas.
  place('harrow', 320, 64, text('HARROW', STENCIL, 6));
  place('cal68', 256, 40, text('6.8x51 FMJ', TECH, 2));
  place('rivet', 256, 64, text('RIVET', STENCIL, 8));
  place('cal10', 256, 40, text('10 MM AUTO', TECH, 2));
  place('cal30ap', 320, 40, text('14.5x114 APFSDS', TECH, 2));
  place('quiver', 320, 64, text('QUIVER', STENCIL, 8));
  place('msl', 320, 40, text('66 MM SEEKER x4', TECH, 2));
  place('thresher', 320, 64, text('THRESHER', STENCIL, 5));
  place('drum20', 256, 40, text('12 GA x20', TECH, 2));
  // Key 8: the rotary cannon and the heavy machine gun.
  place('trommel', 320, 64, text('TROMMEL', STENCIL, 6));
  place('cal20', 256, 40, text('20x102 HEI', TECH, 2));
  place('piledriver', 384, 64, text('PILEDRIVER', STENCIL, 3));
  place('cal127', 256, 40, text('12.7x99 API', TECH, 2));
  // The double-barrel and the heavy pistol on keys 2 and 6.
  place('deuce', 256, 64, text('DEUCE', STENCIL, 8));
  place('ultramag', 384, 64, text('ULTRAMAG', STENCIL, 4));
  place('cal50m', 256, 40, text('.50 MAG HV', TECH, 2));
  // The carbine on key 1 and its ACOG.
  place('gimlet', 320, 64, text('GIMLET', STENCIL, 6));
  place('cal556', 256, 40, text('5.56x45 NATO', TECH, 2));
  place('optic4x', 192, 40, text('4x32', TECH, 2));
  // The machine pistol beside them on key 6.
  place('autoraffica', 448, 56, text('AUTORAFFICA', STENCIL, 3));
  // The light machine gun on key 1: a short strip, as it is all the atlas has left under the last row.
  place('flail', 176, 26, text('FLAIL', '800 22px "Courier New", monospace', 5));
  place('mattock', 240, 26, text('MATTOCK  23 MM', '800 21px "Courier New", monospace', 3));
  // The Ultramag's Hyper Mag name plate, tucked into the gap the fifth row left at its right end, so nothing else moves.
  {
    const cursor = [x, y, rowH] as const;
    x = 736;
    y = 256;
    place('hypermag', 272, 64, text('HYPER MAG', '800 40px "Courier New", monospace', 4));
    [x, y, rowH] = cursor;
  }
  // Stencil paint is never clean. Knock specks out of everything drawn so far.
  const rng = mulberry32(77);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 9000; i++) {
    g.globalAlpha = 0.3 + rng() * 0.7;
    const r = 0.4 + rng() * rng() * 2.6;
    g.beginPath();
    g.arc(rng() * S, rng() * S, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture: t, regions };
}

// --- Shader injection ----------------------------------------------------------------------------

const VERT_DECL = /* glsl */`
attribute vec4 aAlb;
attribute vec4 aSurf;
attribute float aKind;
attribute vec2 aBlood;
varying vec2 vBloodF;
varying vec4 vAlb;
varying vec4 vSurf;
varying float vKind;
varying vec3 vOP;
varying vec3 vON;
varying vec4 vScopeClip;
varying float vScopeZ;
`;

const VERT_BODY = /* glsl */`
vAlb = aAlb;
vSurf = aSurf;
vKind = aKind;
vOP = position;
vON = normal;
vBloodF = aBlood;
`;

const FRAG_DECL = /* glsl */`
uniform sampler2D tDetail;
uniform sampler2D tDetailN;
uniform float uGunHeat;
uniform float uPerkHeat;
uniform float uBerserk;
uniform float uFrost;
uniform float uClock;
uniform vec4 uScope;
uniform float uScopeAspect;
uniform float uSink;
uniform highp sampler3D tSpatter;
uniform vec4 uBloodA[${BLOOD_LAYERS}];
uniform vec4 uBloodB[${BLOOD_LAYERS}];
uniform float uBloodOn;
uniform float uWater;
uniform float uWash[${BLOOD_LAYERS}];
varying vec2 vBloodF;
varying vec4 vScopeClip;
varying float vScopeZ;
varying vec4 vAlb;
varying vec4 vSurf;
varying float vKind;
varying vec3 vOP;
varying vec3 vON;

vec4 vmTri(sampler2D t, vec3 p, vec3 w, float s) {
  return texture2D(t, p.zy * s) * w.x + texture2D(t, p.xz * s) * w.y + texture2D(t, p.xy * s) * w.z;
}
vec3 vmHeatRamp(float t) {
  t = clamp(t, 0.0, 1.0);
  return vec3(t * 2.6, t * t * 1.15, t * t * t * t * 0.55) * (0.5 + t * 2.6);
}
`;

const FRAG_SURFACE = /* glsl */`
vec3 vmN = normalize(vON);
vec3 vmW = abs(vmN);
vmW = vmW * vmW * vmW * vmW;
vmW /= (vmW.x + vmW.y + vmW.z);
vec4 vmFine = vmTri(tDetail, vOP, vmW, 7.0);
vec4 vmBig = vmTri(tDetail, vOP, vmW, 1.5);
float vmKindId = floor(vKind + 0.5);
// Hard surfaces (paint chips, the perk looks' veins): everything up to carbon, and satin.
float vmHard = (vmKindId < 4.5 || vmKindId > 8.5) ? 1.0 : 0.0;

vec3 vmAlb = pow(vAlb.rgb, vec3(2.2));
float vmRough = vSurf.x;
float vmMetal = vSurf.y;
float vmEdge = vSurf.z;
float vmAo = vAlb.a;
float vmBump = 0.16;
float vmBumpScale = 9.0;
float vmHeatShape = 1.0;

if (vmKindId > 0.5 && vmKindId < 1.5) {
  // Wood: long grain along the stock with a warped ring pattern.
  float warp = vmBig.a * 0.05 + vmBig.r * 0.02;
  float rings = sin((vOP.y * 1.3 + vOP.x * 0.8 + warp) * 240.0);
  float fibre = vmTri(tDetail, vOP * vec3(14.0, 14.0, 0.8), vmW, 3.0).b;
  vmAlb *= 0.72 + 0.34 * (0.5 + 0.5 * rings) + (fibre - 0.5) * 0.5;
  vmRough += (fibre - 0.5) * 0.2;
} else if (vmKindId > 1.5 && vmKindId < 2.5) {
  vmBump = 0.75;
  vmBumpScale = 34.0;
  vmAlb *= 0.9 + 0.3 * vmTri(tDetail, vOP, vmW, 30.0).b;
} else if (vmKindId > 2.5 && vmKindId < 3.5) {
  // Brushed: grain stretched along the barrel axis.
  float b = vmTri(tDetail, vOP * vec3(30.0, 30.0, 1.0), vmW, 3.0).b;
  vmRough += (b - 0.5) * 0.28;
  vmAlb *= 0.9 + b * 0.2;
} else if (vmKindId > 3.5 && vmKindId < 4.5) {
  // Carbon twill.
  vec2 cp = (vmW.x > vmW.y && vmW.x > vmW.z) ? vOP.zy : ((vmW.y > vmW.z) ? vOP.xz : vOP.xy);
  cp *= 190.0;
  vec2 cell = floor(cp);
  float twill = mod(cell.x + cell.y, 4.0) < 2.0 ? 1.0 : 0.0;
  vec2 f = fract(cp) - 0.5;
  float along = twill > 0.5 ? f.x : f.y;
  vmAlb *= 0.55 + 0.9 * twill * (0.65 + 0.35 * cos(along * 3.14));
  vmRough += (twill - 0.5) * 0.1;
  vmBump = 0.05;
} else if (vmKindId > 4.5 && vmKindId < 5.5) {
  vmBump = 0.32;
  vmBumpScale = 18.0;
} else if (vmKindId > 5.5 && vmKindId < 6.5) {
  // Cordura: a visible over-under weave, with grime in the threads.
  vec2 wp = (vmW.x > vmW.y && vmW.x > vmW.z) ? vOP.zy : ((vmW.y > vmW.z) ? vOP.xz : vOP.xy);
  wp *= 1900.0;
  // The weave fades out before it can alias: a moire on a sleeve looks like a rendering bug.
  float vmWeaveFade = 1.0 - smoothstep(0.5, 1.4, length(fwidth(wp)));
  float warp = sin(wp.x) * sin(wp.y);
  vmAlb *= 1.0 + vmWeaveFade * 0.2 * (smoothstep(-0.7, 0.7, warp) - 0.5);
  vmRough += 0.1;
  vmBump = 0.42;
  vmBumpScale = 42.0;
} else if (vmKindId > 6.5 && vmKindId < 7.5) {
  // Glove leather: a fine pebbled grain.
  vmBump = 0.3;
  vmBumpScale = 26.0;
  vmAlb *= 0.92 + 0.2 * vmBig.r;
} else if (vmKindId > 7.5 && vmKindId < 8.5) {
  // Polished blade. The wear tag carries position across the blade here, 0 at the spine and 1 on the edge, so the
  // temper line can follow the curve of the sword. Mist above the line, mirror below it.
  float across = vSurf.z;
  // Steel at the point of entry is dark and wet.
  float vmWet = 1.0 - smoothstep(0.02, 0.06, vOP.z - uSink); // 2 cm solid at the cut, gone by 6 cm (1.5 cm read as a few pixels)
  vmEdge = 0.0;
  float grainAlong = vmTri(tDetail, vOP * vec3(26.0, 26.0, 0.9), vmW, 3.0).b;
  float line = 0.6 + 0.055 * sin(vOP.z * 46.0 + vmBig.a * 5.0) + (vmFine.a - 0.5) * 0.1;
  float temper = smoothstep(-0.018, 0.03, across - line);
  float mist = 1.0 - smoothstep(0.0, 0.05, abs(across - line));
  vmAlb = mix(vec3(0.34, 0.35, 0.38), vec3(0.8, 0.82, 0.85), temper) * (0.92 + grainAlong * 0.16) + mist * 0.18;
  vmRough = mix(0.4, 0.22, temper) + (grainAlong - 0.5) * 0.12;
  vmMetal = 1.0;
  vmBump = 0.03;
  vmHeatShape = across * across;
  // Blood is not metal: a mirror blade only darkens by losing its metal at the cut.
  vmAlb = mix(vmAlb, vec3(0.11, 0.008, 0.006), vmWet);
  vmMetal = mix(vmMetal, 0.0, vmWet);
  vmRough = mix(vmRough, 0.16, vmWet);
} else if (vmKindId > 9.5) {
  // Worn: a dull coat a gun has been carried in. Mottled, dirty where oil has dried, and rubbed thin along its edges
  // in long soft patches, never in white flecks: the edge tag is a gradient, so the rub fades out into the coat.
  vec4 vmHuge = vmTri(tDetail, vOP, vmW, 0.6);
  vmAlb *= 0.74 + 0.34 * vmBig.r + 0.18 * vmHuge.r;
  float vmOil = smoothstep(0.46, 0.68, vmBig.a * 0.55 + vmHuge.a * 0.45);
  vmAlb *= 1.0 - 0.30 * vmOil;
  vmRough += 0.10 - 0.20 * vmOil;
  float vmRub = vmEdge * smoothstep(0.34, 0.66, vmEdge * 0.24 + vmBig.a * 0.55 + vmFine.a * 0.22);
  vmAlb = mix(vmAlb, vec3(0.20, 0.205, 0.215) * (0.8 + 0.5 * vmFine.b), vmRub * 0.8);
  vmMetal = mix(vmMetal, 0.85, vmRub * 0.8);
  vmRough = mix(vmRough, 0.36, vmRub * 0.8);
  vmEdge = 0.0;
  vmBump = 0.26;
} else if (vmKindId > 8.5) {
  // Satin: stainless brushed along the barrel in big flat faces. The brushing is the whole surface: it carries next to
  // none of the cast pitting and scratches the other finishes do, which on a bright flat reads as plaster.
  float b = vmTri(tDetail, vOP * vec3(34.0, 34.0, 0.9), vmW, 3.0).b;
  vmRough += (b - 0.5) * 0.3;
  vmAlb *= 0.88 + b * 0.24;
  vmBump = 0.03;
}

// Paint chips where the edge tag and the noise agree, and only there.
float vmChipNoise = vmFine.a * 0.62 + vmBig.a * 0.55 + vmFine.g * 0.2;
float vmChip = smoothstep(0.86, 0.93, vmEdge * 0.55 + vmChipNoise) * step(0.004, vmEdge);
float vmScuff = smoothstep(0.55, 0.9, vmBig.a) * smoothstep(0.25, 0.7, vmFine.g);
float vmPaint = (1.0 - vmMetal) * vmHard;
vmAlb = mix(vmAlb, vmAlb * 1.7 + 0.03, vmScuff * vmPaint * 0.5);
vec3 vmBare = vec3(0.46, 0.47, 0.49) * (0.8 + 0.4 * vmFine.b);
vmAlb = mix(vmAlb, vmBare, vmChip);
vmMetal = mix(vmMetal, 1.0, vmChip);
vmRough = mix(vmRough, 0.3 + vmFine.b * 0.24, vmChip);

vmRough += (vmBig.r - 0.5) * 0.26 + (vmFine.b - 0.5) * 0.12 - vmFine.g * 0.08 * vmMetal;

// Grime settles in cavities, and takes the shine with it.
vmAlb *= mix(0.42, 1.0, vmAo);
vmRough = mix(min(vmRough + 0.35, 1.0), vmRough, vmAo);

// Perk looks. A buffed gun has to stay a detailed gun, so none of these replace the surface: emission lives in thin
// veins and broken edge lines, and everything between them keeps its own albedo, wear and reflections.
vec3 vmEmis = vec3(0.0);
float vmHot = 0.0;
if (uFrost > 0.001) {
  float vmFrost = uFrost * smoothstep(0.46, 0.66, vmBig.r * 0.5 + vmFine.a * 0.3 + max(vmN.y, 0.0) * 0.18 + vmEdge * 0.2 + (uFrost - 0.5) * 0.35);
  vmAlb = mix(vmAlb, vec3(0.62, 0.76, 0.9) * (0.75 + 0.5 * vmFine.b), vmFrost * 0.8);
  vmMetal *= 1.0 - vmFrost * 0.8;
  vmRough = mix(vmRough, 0.42 + vmFine.a * 0.25, vmFrost);
  vmEmis += vec3(0.03, 0.1, 0.18) * vmFrost * vmFine.a;
}
if (uGunHeat > 0.001 || uPerkHeat > 0.001) {
  float vmHeatMask = vSurf.w;
  // Squared, so one shot leaves a barrel dark and it takes sustained fire to bring up a glow.
  vmHot = max(uGunHeat * uGunHeat * vmHeatMask * vmHeatShape * (0.72 + vmFine.a * 0.4), uPerkHeat * vmHeatMask * 0.2);
  vmEmis += vmHeatRamp(vmHot);
  vmAlb *= 1.0 - clamp(vmHot * 0.5, 0.0, 0.5);
}
if (uPerkHeat > 0.001 || uBerserk > 0.001) {
  float vmVeinN = vmFine.a * 0.72 + vmBig.a * 0.28;
  // Hard surfaces only, and only in patches: cracks everywhere read as a marble texture, not as a hot gun.
  float vmVeinMask = vmHard * smoothstep(0.5, 0.64, vmBig.r);
  float vmVein = vmVeinMask * (1.0 - smoothstep(0.0, 0.011, abs(vmVeinN - 0.5 - 0.05 * sin(uClock * 0.8 + vmBig.r * 6.0))));
  float vmEdgeLine = vmHard * smoothstep(0.35, 0.7, vmEdge) * smoothstep(0.5, 0.62, vmVeinN);
  vmEmis += vec3(1.9, 0.52, 0.1) * uPerkHeat * (vmVein * (0.8 + 0.3 * sin(uClock * 3.1 + vmBig.a * 9.0)) + vmEdgeLine * 0.35);
  vmEmis += vec3(2.4, 0.07, 0.05) * uBerserk * (vmVein * 0.9 + vmEdgeLine * 0.4);
}

// Blood on the weapon and the gloves (../blood.ts). Each layer is one spatter that came from one direction: drops from a
// tiling field, cut by a threshold, so more blood is more and bigger drops and never a tint. A surface square to where it
// came from takes round drops, one it only grazed takes long streaks down it, and the muzzle end takes more than the butt.
float vmBloodM = 0.0;
float vmBloodH = 0.0;
float vmBead = 0.0;
vec3 vmBloodCol = vec3(0.0);
if (uBloodOn > 0.003) {
  // Never on a sight: y is 0 round a gun's sight points (rig.ts bakeReach). A mesh with no aBlood reads 0 and stays clean.
  float vmTakes = step(0.002, vBloodF.x) * vBloodF.y;
  if (vmTakes > 0.001) {
    float vmFwd = clamp((vBloodF.x * 255.0 - 1.0) / 254.0, 0.0, 1.0);
    // Cloth drinks it: a stain with a soft edge and no shine. Everything else beads.
    float vmSoak = (vmKindId > 5.5 && vmKindId < 6.5) ? 1.0 : 0.0;
    ${Gore4.firstPerson ? `// Occlusion is baked against the assembled model. Keep the wet edges in its seams,
    // away from the polished bevels. A cloth cuff wicks most of the excess away.
    float pocket = smoothstep(0.12, 0.49, 1.0 - vmAo) * (1.0 - 0.64 * vmEdge) * (1.0 - 0.61 * vmSoak);` : ''}
    // Hot steel cooks it off.
    float vmCook = 1.0 - smoothstep(0.12, 0.45, vmHot);
    // Screen-up in the surface's own coordinates, including skinned fingers.
    vec3 vmUp = dFdy(vOP);
    vmUp /= max(length(vmUp), 0.00001);
    for (int i = 0; i < ${BLOOD_LAYERS}; i++) {
      vec4 bA = uBloodA[i];
      vec4 bB = uBloodB[i];
      if (bB.x < 0.004) continue;
      float wash = uWash[i];
      float wet = mix(bB.y, 1.0, smoothstep(0.0, 0.25, wash));
      float facing = dot(vmN, bA.xyz);
      // What the eye sees of a gun is mostly its back and top, which face away from a kill in front: so facing only shades
      // the amount, and it is the streaks that show which way the blood came.
      float cover = bB.x * mix(mix(0.42, 1.0, smoothstep(-0.8, 0.55, facing)), 1.0, bB.w) * mix(0.5 + 0.5 * vmFwd, 1.0, bB.z) * vmCook * vmTakes;
      ${Gore4.firstPerson ? `// Fill the same drop field further here. Preserve both the mask and the direction
      // of the original deposit, and leave a thinner, dark trace when the surface dries.
      cover += pocket * smoothstep(0.05, 0.36, cover) * (1.0 - cover) * mix(0.34, 0.59, wet);` : ''}
      // The field is squeezed along the way the blood was travelling, so its blobs are long that way: a surface square to
      // it cuts them round, and one it came in low over cuts them as streaks.
      // Sample uphill so drops run down. Uneven flow pulls them into narrow trails.
      float flow = wash * wash * (0.025 + 0.045 * vmBig.r + 0.012 * vmFine.g);
      vec3 sourceP = vOP + vmUp * flow;
      vec3 q = sourceP - bA.xyz * (dot(sourceP, bA.xyz) * 0.7);
      // A fresh spray's field is independent of the layer's order.
      // Otherwise a new layer makes every old drop jump across the gun.
      bool pinned = bA.w < 0.0;
      float seed = pinned ? -1.0 - bA.w : bA.w;
      q = q * ${(1 / SPATTER_TILE).toFixed(3)} + vec3(seed * 7.31 + (pinned ? 0.0 : float(i) * 0.37), seed * 3.17, seed * 5.53);
      float big = texture(tSpatter, q).r;
      float small = texture(tSpatter, q.zxy * ${SPATTER_FINE.toFixed(2)} + 0.41).r;
      // Drying, a drop draws in a little and the finest of it is lost.
      float at = 1.0 - cover + (1.0 - wet) * 0.03;
      float at2 = 1.0 - min(cover * 1.12, 0.93) + (1.0 - wet) * 0.07;
      float soft = 1.0 + vmSoak * 3.0;
      float sb = clamp(fwidth(big) * 0.75, 0.008, 0.25) * soft;
      float ss = clamp(fwidth(small) * 0.75, 0.008, 0.3) * soft;
      float drops = smoothstep(at - sb, at + sb, big);
      float specks = smoothstep(at2 - ss, at2 + ss, small);
      float remaining = 1.0;
      if (wash > 0.0) {
        // The top clears first, leaving translucent streaks behind the moving drops.
        float delay = clamp(vViewPosition.y * 1.6 + vmBig.b * 0.32, 0.0, 0.55);
        remaining = 1.0 - smoothstep(delay, delay + 0.45, wash);
        vec3 trail = (vmUp - bA.xyz * (dot(vmUp, bA.xyz) * 0.7)) * flow * ${(1 / SPATTER_TILE).toFixed(3)};
        float tail = max(texture(tSpatter, q - trail * 0.18).r, texture(tSpatter, q - trail * 0.36).r);
        drops = max(drops, 0.45 * smoothstep(at - sb, at + sb, tail) * smoothstep(0.0, 0.3, wash));
      }
      float m = max(drops, specks) * remaining;
      // Thin at a drop's edge, standing thick in its middle.
      float thick = max(drops * smoothstep(0.0, 0.16, big - at), specks * smoothstep(0.0, 0.2, small - at2) * 0.7);
      vec3 fresh = mix(vec3(0.46, 0.005, 0.007), vec3(0.13, 0.0015, 0.0025), thick);
      if (pinned) {
        // A deep red lens with a thin, lighter perimeter. Cloth absorbs
        // the drop, so its surface has no meniscus to catch the light.
        fresh *= 1.21 - 0.63 * thick;
        vmBead = max(vmBead, m * (0.22 + 0.78 * thick) * wet * (1.0 - vmSoak));
      }
      ${Gore4.firstPerson ? `vmBead = max(vmBead, pocket * m * wet * (1.0 - vmSoak));` : ''}
      vec3 dried = mix(vec3(0.15, 0.022, 0.013), vec3(0.06, 0.009, 0.006), thick);
      vec3 col = mix(dried, fresh, wet);
      // Soaked cloth is a dark stain in the cloth's own weave, not a film over it.
      col = mix(col, vmAlb * mix(vec3(0.3, 0.07, 0.06), vec3(0.75, 0.04, 0.04), wet), vmSoak * 0.75);
      float over = m * mix(0.93, 1.0, thick);
      vmAlb = mix(vmAlb, col, over);
      vmRough = mix(vmRough, mix(mix(0.74, 0.13, wet), 0.55 + 0.2 * (1.0 - wet), vmSoak), m);
      vmMetal *= 1.0 - over;
      vmBloodCol = mix(vmBloodCol, col, m);
      vmBloodM = max(vmBloodM, m);
      vmBloodH = max(vmBloodH, remaining * thick * mix(0.3, 1.0, wet) * (1.0 - vmSoak));
    }
  }
}

// A water film darkens cloth. Raised beads catch the light as it dries.
if (uWater > 0.001) {
  float bead = smoothstep(0.55, 0.78, vmFine.r * 0.75 + vmBig.b * 0.25);
  float film = uWater * (0.67 + 0.33 * bead);
  vmAlb *= 1.0 - film * mix(0.43, 0.12, vmMetal);
  vmRough = mix(vmRough, 0.075, film);
  vmBloodH = max(vmBloodH, uWater * bead);
  vmAlb += vec3(0.032, 0.061, 0.085) * bead * film;
}
diffuseColor.rgb = vmAlb;
`;

const FRAG_NORMAL = /* glsl */`
{
  vec2 nX = texture2D(tDetailN, vOP.zy * vmBumpScale).xy * 2.0 - 1.0;
  vec2 nY = texture2D(tDetailN, vOP.xz * vmBumpScale).xy * 2.0 - 1.0;
  vec2 nZ = texture2D(tDetailN, vOP.xy * vmBumpScale).xy * 2.0 - 1.0;
  vec3 vmD = vec3(0.0, nX.y, nX.x) * vmW.x + vec3(nY.x, 0.0, nY.y) * vmW.y + vec3(nZ.x, nZ.y, 0.0) * vmW.z;
  normal = normalize(normal + normalMatrix * (vmD * vmBump));
  // A wet drop stands up off the steel, which is what gives it its glint. From screen derivatives, so it needs no tangents.
  if (vmBloodH > 0.0) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 g = sign(det) * (dFdx(vmBloodH) * r1 + dFdy(vmBloodH) * r2) * 0.00045;
    normal = normalize(abs(det) * normal - g);
  }
}
`;

/**
 * The baked light runs from nothing to a trapped-corridor glare, and the gun fills a quarter of the screen through all
 * of it. So its ambient is squeezed into a band where forms always read: a soft ceiling, and a floor that keeps the
 * local hue, so a gun in the dark of the foundry is dim and orange rather than a black cut-out.
 */
const LIGHT_BAND = /* glsl */`
{
  float vmPeak = max(max(iblIrradiance.r, iblIrradiance.g), iblIrradiance.b);
  vec3 vmHue = (iblIrradiance + 0.012) / (vmPeak + 0.012);
  iblIrradiance = iblIrradiance / (1.0 + vmPeak * 0.5) + vmHue * 0.26;
  float vmPeakR = max(max(radiance.r, radiance.g), radiance.b);
  radiance = radiance / (1.0 + vmPeakR * 0.5) + vmHue * 0.09;
}
`;

/**
 * Red reflects nothing under cyan light, and most of these maps are lit cyan: blood on the gun would go black the moment
 * it landed. As the floor stains do (render/Decals.ts), it takes its brightness from the light and keeps its own hue.
 */
const BLOOD_LIGHT = /* glsl */`
// Reflect the soft overhead fill on the upper lip. Take derivatives
// across the whole quad, including fragments just outside the bead.
float vmLip = 0.0;
if (uBloodOn > 0.003) {
  float slope = dot(vec2(dFdx(vmBead), dFdy(vmBead)), vec2(0.51, -0.86));
  vmLip = smoothstep(0.12, 0.68, slope) * vmBead;
}
if (vmBloodM > 0.0) {
  float vmLit = dot(iblIrradiance + irradiance, vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.indirectDiffuse += vmBloodCol * (vmBloodM * vmLit * 0.32 * RECIPROCAL_PI);
  reflectedLight.indirectSpecular += vec3(1.0, 0.84, 0.77) * (vmLip * min(vmLit, 1.5) * 0.55);
}
`;

/**
 * A muzzle flash sits centimetres from the barrel, so its inverse-square light would burn the whole gun to one flat
 * colour on every shot. Limiting the light before it meets the surface keeps albedo and wear readable under the flash.
 */
const POINT_ATTENUATION = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );';
const POINT_LIMITED = THREE.ShaderChunk.lights_pars_begin.replace(POINT_ATTENUATION, `${POINT_ATTENUATION}
\tlight.color /= 1.0 + max( max( light.color.r, light.color.g ), light.color.b ) * 0.4;`);

function lightBand(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_pars_begin>', POINT_LIMITED)
    .replace('#include <lights_fragment_end>', `${LIGHT_BAND}\n#include <lights_fragment_end>`);
}

function inject(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, THREE.IUniform>): void {
  Object.assign(shader.uniforms, uniforms);
  lightBand(shader);
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `${BLOOD_LIGHT}\n#include <lights_fragment_end>`);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`)
    .replace('#include <project_vertex>', '#include <project_vertex>\nvScopeClip = gl_Position;\nvScopeZ = -mvPosition.z;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform mat3 normalMatrix;\n${FRAG_DECL}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (vOP.z < uSink) discard;
if (uScope.z > 0.0 && vScopeZ > uScope.w) {
  vec2 q = vScopeClip.xy / vScopeClip.w - uScope.xy;
  q.x *= uScopeAspect;
  if (dot(q, q) < uScope.z * uScope.z) discard;
}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_SURFACE}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vmRough, 0.05, 1.0);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = clamp(vmMetal, 0.0, 1.0);')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vmEmis;');
}

// --- Library -------------------------------------------------------------------------------------

export class VmMaterials {
  /** Every opaque surface of a gun. Its blood is `blood.gun`. */
  readonly hard: THREE.MeshStandardMaterial;
  /** The same surface for each arm, so each glove wears its own blood (`blood.handR`, `blood.handL`). */
  readonly handR: THREE.MeshStandardMaterial;
  readonly handL: THREE.MeshStandardMaterial;
  /** The same surface with no blood, ever: for a copy of a gun shown somewhere else (the shop's turntable). */
  readonly clean: THREE.MeshStandardMaterial;
  readonly blood: { gun: BloodUniforms; handR: BloodUniforms; handL: BloodUniforms };
  readonly glass: THREE.MeshStandardMaterial;
  readonly sightGlass: THREE.MeshStandardMaterial;
  readonly smokeGlass: THREE.MeshStandardMaterial;
  readonly decal: THREE.MeshStandardMaterial;
  readonly uniforms: VmUniforms;
  readonly decalRegions: Record<string, Region>;
  readonly detail: THREE.DataTexture;
  readonly detailNormal: THREE.DataTexture;
  private readonly patcher: Patcher;

  constructor(patcher: Patcher) {
    this.patcher = patcher;
    const { detail, normal } = makeDetail();
    this.detail = detail;
    this.detailNormal = normal;
    const { texture, regions } = makeDecals();
    this.decalRegions = regions;
    this.uniforms = {
      uGunHeat: { value: 0 },
      uPerkHeat: { value: 0 },
      uBerserk: { value: 0 },
      uFrost: { value: 0 },
      uClock: { value: 0 },
      uScope: { value: new THREE.Vector4() },
      uScopeAspect: { value: 1 },
      uSink: { value: -1e4 },
    };

    const spatter = new THREE.Data3DTexture(makeSpatter(), SPATTER_SIZE, SPATTER_SIZE, SPATTER_SIZE);
    spatter.format = THREE.RedFormat;
    spatter.type = THREE.UnsignedByteType;
    spatter.wrapS = spatter.wrapT = spatter.wrapR = THREE.RepeatWrapping;
    spatter.minFilter = spatter.magFilter = THREE.LinearFilter;
    spatter.unpackAlignment = 1;
    spatter.needsUpdate = true;
    this.blood = { gun: bloodUniforms(), handR: bloodUniforms(), handL: bloodUniforms() };
    // One program, a material per set of blood: three compiles by the cache key and keeps each material's own uniforms.
    const makeHard = (blood: BloodUniforms, own: Partial<VmUniforms> = {}): THREE.MeshStandardMaterial => {
      const uniforms = { ...this.uniforms, ...own, ...blood, tDetail: { value: detail }, tDetailN: { value: normal }, tSpatter: { value: spatter } } as unknown as Record<string, THREE.IUniform>;
      const hard = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.5, name: 'vm-hard' });
      // The engine's patch wraps whatever hook is present, so this has to be set first.
      hard.onBeforeCompile = shader => inject(shader, uniforms);
      hard.customProgramCacheKey = () => 'vm-hard';
      return this.patched(hard);
    };
    this.hard = makeHard(this.blood.gun);
    // The plane is in weapon space. Gloves and detached display models must never inherit it.
    const whole = { uSink: { value: -1e4 } };
    this.handR = makeHard(this.blood.handR, whole);
    this.handL = makeHard(this.blood.handL, whole);
    this.clean = makeHard(bloodUniforms(), whole);
    // How a copy of a gun made for somewhere else finds it (rest.ts `restingModel`).
    this.hard.userData.clean = this.clean;

    const glass = new THREE.MeshStandardMaterial({
      color: 0x8fb4c8, roughness: 0.06, metalness: 0.85, transparent: true, opacity: 0.22, depthWrite: false, name: 'vm-glass',
    });
    glass.onBeforeCompile = lightBand;
    glass.customProgramCacheKey = () => 'vm-glass';
    this.glass = this.patched(glass);

    // Smoked amber plastic, for magazines whose rounds have to be read through it: darker than glass and not a mirror.
    const smokeGlass = new THREE.MeshStandardMaterial({
      color: 0x5a4021, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.34, depthWrite: false, name: 'vm-smoke-glass',
    });
    smokeGlass.onBeforeCompile = lightBand;
    smokeGlass.customProgramCacheKey = () => 'vm-glass';
    this.smokeGlass = this.patched(smokeGlass);
    this.smokeGlass.userData.held = this.glass;

    // Panes aimed through: neutral, not metal and barely there, so the world keeps its own colour.
    const sightGlass = new THREE.MeshStandardMaterial({
      color: 0xb4b8bc, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.025, depthWrite: false, name: 'vm-sight-glass',
    });
    sightGlass.onBeforeCompile = lightBand;
    sightGlass.customProgramCacheKey = () => 'vm-sight-glass';
    this.sightGlass = this.patched(sightGlass);
    // Nobody aims through a held gun in the world: one glass draw there (heldModel.ts).
    this.sightGlass.userData.held = this.glass;

    const decal = new THREE.MeshStandardMaterial({
      map: texture, transparent: true, depthWrite: false, roughness: 0.65, metalness: 0, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: 'vm-decal',
    });
    decal.onBeforeCompile = lightBand;
    decal.customProgramCacheKey = () => 'vm-decal';
    this.decal = this.patched(decal);
  }

  private patched<T extends THREE.MeshStandardMaterial>(m: T): T {
    return this.patcher.patch(m);
  }

  /** HDR emissive for sights and readouts. Bloom wants values above 1, so the colour is pre-multiplied. */
  glow(color: THREE.ColorRepresentation, intensity: number): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color });
    m.color.multiplyScalar(intensity);
    m.userData.base = m.color.clone();
    return m;
  }
}
