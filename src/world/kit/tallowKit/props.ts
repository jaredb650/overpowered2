/**
 * The works' smaller furniture: the Holdfast transit crate, the Bureau notice plate, the rendering pot and the
 * control-booth news monitor.
 *
 * Every piece stands on the floor at its origin and faces +Z, except the notice, whose origin is the middle of its
 * back (lay it on a wall).
 */
import * as THREE from 'three';
import {
  TALLOW, Parts, cached, mesh, lathe, tube, rod, chamferBox, prism, stud, seeded, hashText, tallowMaterials, glowMaterial,
  patched, canvasTexture, sprayStencil, stencilDecal, layDecal, STENCIL_FONT, kitGeneration, onKitDispose,
} from './core';

const PROFILE_ROT: readonly [number, number, number] = [0, -Math.PI / 2, 0];

// ---------------------------------------------------------------------------------------------------------------------
// Holdfast transit crate
// ---------------------------------------------------------------------------------------------------------------------

/** Low cover: a crouching Contractor is hidden behind one, a standing one is not. */
export const HOLDFAST_CRATE = { width: 1.3, height: 0.9, depth: 0.86 } as const;

export interface TallowProp {
  group: THREE.Group;
  dispose(): void;
}

function crate(): Parts {
  const b = new Parts();
  const paint = '#35414d', rail = '#2b343e', E = TALLOW.steelEdge, M = TALLOW.steelMid;
  const W = 1.26, D = 0.82, Y0 = 0.1, Y1 = 0.82;
  // The box, then a frame of rails round every edge so each face reads as a sunk panel.
  b.steel(chamferBox(W - 0.04, Y1 - Y0, D - 0.04, 0.01), paint, { at: [0, (Y0 + Y1) / 2, 0] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.steel(chamferBox(0.08, Y1 - Y0, 0.08, 0.015), rail, { at: [sx * (W / 2 - 0.03), (Y0 + Y1) / 2, sz * (D / 2 - 0.03)] });
  for (const y of [Y0 + 0.04, Y1 - 0.04]) {
    for (const sz of [-1, 1]) b.steel(chamferBox(W - 0.12, 0.08, 0.07, 0.015), rail, { at: [0, y, sz * (D / 2 - 0.025)] });
    for (const sx of [-1, 1]) b.steel(chamferBox(0.07, 0.08, D - 0.12, 0.015), rail, { at: [sx * (W / 2 - 0.025), y, 0] });
  }
  // Lid, with a lip, and three skids underneath.
  b.steel(chamferBox(HOLDFAST_CRATE.width, 0.08, HOLDFAST_CRATE.depth, 0.02), paint, { at: [0, Y1 + 0.04, 0] });
  for (const x of [-0.48, 0, 0.48]) b.steel(chamferBox(0.12, Y0, D - 0.06, 0.02), TALLOW.steelDeep, { at: [x, Y0 / 2, 0] });
  // Two steel straps over the lid and down both faces, each with a buckle on the front.
  for (const x of [-0.45, 0.45]) {
    b.steel(new THREE.BoxGeometry(0.085, 0.01, HOLDFAST_CRATE.depth + 0.02), E, { at: [x, Y1 + 0.085, 0] });
    for (const sz of [-1, 1]) b.steel(new THREE.BoxGeometry(0.085, Y1 + 0.085 - Y0, 0.01), E, { at: [x, (Y1 + 0.085 + Y0) / 2, sz * (HOLDFAST_CRATE.depth / 2 + 0.006)] });
    b.steel(chamferBox(0.13, 0.08, 0.035, 0.01), M, { at: [x, 0.62, HOLDFAST_CRATE.depth / 2 + 0.02] });
    b.steel(chamferBox(0.05, 0.11, 0.02, 0.006), E, { at: [x, 0.59, HOLDFAST_CRATE.depth / 2 + 0.042] });
  }
  // A drop handle on each end.
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.012);
    b.round(tube([x, 0.56, -0.15, x + s * 0.035, 0.5, -0.15, x + s * 0.045, 0.46, 0, x + s * 0.035, 0.5, 0.15, x, 0.56, 0.15], 0.012, 4, 1), E);
    for (const z of [-0.15, 0.15]) b.steel(chamferBox(0.03, 0.07, 0.07, 0.01), M, { at: [x, 0.56, z] });
  }
  return b;
}

export function createHoldfastCrate(): TallowProp {
  const built = cached('crate', crate);
  const group = new THREE.Group();
  group.name = 'tallow:holdfastCrate';
  mesh(group, built, 'steel', tallowMaterials().steel);
  const z = 0.82 / 2 - 0.02;
  for (const s of [-1, 1]) {
    group.add(layDecal(stencilDecal('HOLDFAST', 0.15, 0.72), [0, 0.56, s * z], [0, 0, s], [s, 0, 0]));
    group.add(layDecal(stencilDecal('7742-F', 0.13, 0.6), [0, 0.36, s * z], [0, 0, s], [s, 0, 0]));
  }
  group.add(layDecal(stencilDecal('HOLDFAST 7742-F', 0.11, 0.74), [0, 0.9, 0.1], [0, 1, 0], [1, 0, 0]));
  return { group, dispose: () => {} };
}

// ---------------------------------------------------------------------------------------------------------------------
// Bureau notice plate
// ---------------------------------------------------------------------------------------------------------------------

export interface NoticeOpts {
  /** Metres. Default: as wide as the words need at this height, between 0.9 and 2.8. */
  width?: number;
  /** Default 0.42. */
  height?: number;
  /** How much the paint lights itself, so the words still read in a dark hall. Default 0.1; 0 for none. */
  glow?: number;
}

const noticeFaces = new Map<string, THREE.MeshStandardMaterial>();
let noticeGeneration = -1;

function noticeFace(text: string, aspect: number, glow: number): THREE.MeshStandardMaterial {
  if (noticeGeneration !== kitGeneration()) {
    noticeFaces.clear();
    noticeGeneration = kitGeneration();
  }
  const key = `${text}|${aspect.toFixed(2)}|${glow}`;
  let m = noticeFaces.get(key);
  if (m) return m;
  const W = 512, H = Math.max(64, Math.round((512 / aspect) / 16) * 16);
  const tex = canvasTexture(W, H, (c, w, h) => {
    const rng = seeded(hashText(text) + 5);
    c.fillStyle = TALLOW.paint;
    c.fillRect(0, 0, w, h);
    // The Bureau's inset keyline and the small print over it.
    c.strokeStyle = '#8b949b';
    c.lineWidth = 3;
    c.strokeRect(14, 14, w - 28, h - 28);
    c.fillStyle = '#8b949b';
    c.font = `${Math.round(h * 0.085)}px ${STENCIL_FONT}`;
    c.textBaseline = 'middle';
    c.fillText('OFFICE OF SOCIETAL COMPLIANCE', 26, 14 + h * 0.085);
    c.textAlign = 'right';
    c.fillText('TALLOW RENDERING WORKS', w - 26, h - 14 - h * 0.085);
    c.textAlign = 'left';
    // Stencil the words onto their own layer first, so the bridges cut the letters and not the plate.
    const layer = document.createElement('canvas');
    layer.width = w;
    layer.height = h;
    sprayStencil(layer.getContext('2d')!, text, 30, h * 0.25, w - 60, h * 0.5);
    c.drawImage(layer, 0, 0);
    // Chips down to dark steel, and a run of tallow from the top edge.
    c.fillStyle = '#1d2126';
    for (let i = 0; i < 14; i++) {
      const s = rng.range(1.5, 5);
      c.beginPath();
      c.ellipse(rng.range(0, w), rng.range(0, h), s * rng.range(1, 2), s, rng.range(0, 3), 0, Math.PI * 2);
      c.fill();
    }
  });
  m = patched(new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: glow, metalness: 0.15, roughness: 0.7 }));
  noticeFaces.set(key, m);
  return m;
}

/** A stencilled plate: `FORM 7743-R`, `SUB-LEVEL 2`, `FIRE IS LIGHT`, or anything else in capitals. */
export function createBureauNoticeSign(text: string, opts: NoticeOpts = {}): TallowProp {
  const height = opts.height ?? 0.42;
  const width = opts.width ?? Math.min(2.8, Math.max(0.9, 0.36 + text.length * height * 0.36));
  const built = cached(`notice:${width.toFixed(3)}:${height.toFixed(3)}`, () => {
    const b = new Parts();
    const hw = width / 2, hh = height / 2, k = 0.04;
    // The plate, corners cut, standing off the wall on two channel brackets.
    b.steel(prism([-hw + k, -hh, hw - k, -hh, hw, -hh + k, hw, hh - k, hw - k, hh, -hw + k, hh, -hw, hh - k, -hw, -hh + k], 0.018, 0.005), TALLOW.steelMid, { at: [0, 0, 0.044] });
    for (const s of [-1, 1]) b.steel(chamferBox(0.07, height * 0.8, 0.035, 0.008), TALLOW.steelDeep, { at: [s * (hw - 0.2), 0, 0.0175] });
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.steel(stud(0.018, 0.012, 6), TALLOW.steelEdge, { at: [sx * (hw - 0.06), sy * (hh - 0.06), 0.053], rot: [Math.PI / 2, 0, 0] });
    return b;
  });
  const group = new THREE.Group();
  group.name = `tallow:notice:${text}`;
  mesh(group, built, 'steel', tallowMaterials().steel);
  const face = new THREE.Mesh(facePlane(), noticeFace(text, (width - 0.03) / (height - 0.03), opts.glow ?? 0.1));
  face.scale.set(width - 0.03, height - 0.03, 1);
  face.position.z = 0.0545;
  face.name = 'face';
  group.add(face);
  return { group, dispose: () => {} };
}

let unitFace: THREE.PlaneGeometry | null = null;
const facePlane = () => (unitFace ??= new THREE.PlaneGeometry(1, 1));

// ---------------------------------------------------------------------------------------------------------------------
// Rendering pot
// ---------------------------------------------------------------------------------------------------------------------

/** Full cover: taller than a crouch, a head shows over the rim when standing. */
export const RENDERING_POT = { radius: 1.22, height: 1.72 } as const;

export interface RenderingPotOpts {
  /** Brim-full of set tallow (the default), or scraped out. */
  full?: boolean;
}

function pot(full: boolean): Parts {
  const b = new Parts();
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid, DK = TALLOW.steelDeep;
  const SEG = 24;
  // The kettle: a dished bottom, a belly that swells a little, a heavy rolled rim.
  b.round(lathe([0, 0.3, 0.62, 0.33, 0.98, 0.5, 1.13, 0.8, 1.17, 1.15, 1.13, 1.5, 1.12, 1.6], SEG, { soft: true }), S);
  b.round(lathe([1.12, 1.6, 1.22, 1.6, 1.22, 1.7, 1.2, 1.72, 1.08, 1.72, 1.06, 1.7], SEG), M);
  if (full) b.round(lathe([1.06, 1.7, 1.06, 1.5], SEG), DK);
  else b.round(lathe([1.06, 1.7, 1.08, 1.15, 0.94, 0.62, 0.6, 0.45, 0, 0.42], SEG, { soft: true }), DK);
  // Three riveted hoops.
  for (const [y, r] of [[0.66, 1.075], [1.1, 1.168], [1.48, 1.135]] as const) {
    b.round(lathe([r - 0.01, y - 0.06, r + 0.022, y - 0.05, r + 0.022, y + 0.05, r - 0.01, y + 0.06], SEG), M);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + y;
      b.steel(stud(0.026, 0.02, 4), E, { at: [Math.cos(a) * (r + 0.022), y, Math.sin(a) * (r + 0.022)], rot: [0, -a, -Math.PI / 2] });
    }
  }
  // Three cast legs with a pad each.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const c = Math.cos(a), s = Math.sin(a);
    b.steel(prism([-0.3, 0, 0.2, 0, 0.13, 0.62, -0.2, 0.78, -0.42, 0.5], 0.16, 0.03), DK, { at: [c * 0.98, 0.04, s * 0.98], rot: [0, -a, 0] });
    b.steel(chamferBox(0.6, 0.05, 0.34, 0.015), M, { at: [c * 0.95, 0.025, s * 0.95], rot: [0, -a, 0] });
  }
  // Trunnions to tip it by, and the drain: a valve, a hand wheel and a spout.
  for (const s of [-1, 1]) {
    b.round(lathe([0.15, 0, 0.15, 0.04, 0.1, 0.06, 0.1, 0.24, 0.13, 0.24, 0.13, 0.28, 0, 0.28], 8), E, { at: [s * 1.15, 1.2, 0], rot: [0, 0, -s * Math.PI / 2] });
  }
  b.round(rod([0, 0.52, 0.95], [0, 0.44, 1.32], 0.06, 8), M);
  b.steel(chamferBox(0.2, 0.2, 0.16, 0.03), E, { at: [0, 0.475, 1.14], rot: [0.21, 0, 0] });
  b.round(rod([0, 0.56, 1.14], [0, 0.72, 1.17], 0.016, 5), S);
  b.round(new THREE.TorusGeometry(0.1, 0.014, 3, 10), E, { at: [0, 0.72, 1.17], rot: [Math.PI / 2 - 0.2, 0, 0] });
  b.round(lathe([0.075, 0, 0.075, 0.05], 8), E, { at: [0, 0.44, 1.32], rot: [1.36, 0, 0] });
  if (full) {
    // Set tallow to the brim: a crust that domes, cracks darker toward the wall, and has run over in four places.
    b.wax(lathe([1.06, 1.6, 0.9, 1.645, 0.5, 1.675, 0, 1.685], SEG, { soft: true }), TALLOW.tallow, {
      grade: (p, c) => c.multiplyScalar(0.7 + 0.3 * (1 - Math.hypot(p.x, p.z) / 1.06) + 0.06 * Math.sin(p.x * 9) * Math.sin(p.z * 11)),
    });
    for (const [a, len, w] of [[0.5, 0.75, 0.05], [1.9, 0.4, 0.04], [3.4, 1.0, 0.06], [4.9, 0.55, 0.045]] as const) {
      const c = Math.cos(a), s = Math.sin(a);
      const at = (r: number, y: number) => [c * r, y, s * r];
      b.wax(tube([...at(1.07, 1.7), ...at(1.15, 1.735), ...at(1.235, 1.69), ...at(1.235, 1.6), ...at(1.15, 1.56), ...at(1.165, 1.56 - len * 0.5), ...at(1.15, 1.56 - len)], w, 5, 1), TALLOW.tallow);
    }
  }
  return b;
}

export function createRenderingPot(opts: RenderingPotOpts = {}): TallowProp {
  const full = opts.full ?? true;
  const built = cached(`pot:${full ? 1 : 0}`, () => pot(full));
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = 'tallow:renderingPot';
  mesh(group, built, 'steel', m.steel);
  mesh(group, built, 'wax', m.wax);
  return { group, dispose: () => {} };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cracked news monitor
// ---------------------------------------------------------------------------------------------------------------------

export const NEWS_MONITOR = {
  width: 1.3,
  depth: 0.94,
  height: 1.72,
  /** The picture: metres on the glass, and pixels on the canvas behind it. */
  screen: [0.64, 0.48],
  pixels: [512, 384],
} as const;

export interface NewsMonitor {
  group: THREE.Group;
  /** The picture tube's face. Its material's `map` is what is on air. */
  screen: THREE.Mesh;
  /** The built-in picture, to draw on (null where there is no page). Call `refresh()` after drawing. */
  canvas: HTMLCanvasElement | null;
  context: CanvasRenderingContext2D | null;
  /** Puts another texture on air (a video, a canvas of your own); null goes back to the built-in one. The cracks stay on top. */
  setScreenTexture(texture: THREE.Texture | null): void;
  refresh(): void;
  setPower(on: boolean): void;
  dispose(): void;
}

function monitorConsole(): Parts {
  const b = new Parts();
  const S = TALLOW.steel, E = TALLOW.steelEdge, M = TALLOW.steelMid, DK = TALLOW.steelDeep;
  // Desk: one side profile through the width. A toe recess, a sloped panel, a flat shelf the set stands on.
  b.steel(prism([-0.55, 0, 0.26, 0, 0.26, 0.1, 0.34, 0.1, 0.34, 0.7, 0.39, 0.78, 0.37, 0.84, -0.09, 1.02, -0.55, 1.02], 1.3, 0.025), S, { rot: PROFILE_ROT });
  for (const s of [-1, 1]) b.steel(chamferBox(0.04, 0.9, 0.8, 0.012), M, { at: [s * 0.665, 0.5, -0.1] });
  // On the slope: two rows of rocker switches, two dials, a key lock, and one thin cold line.
  const tilt = 0.373;
  const onPanel = (x: number, along: number, lift = 0): [number, number, number] => [x, 0.84 + along * 0.364 + lift * 0.931, 0.37 - along * 0.931 + lift * 0.364];
  b.steel(chamferBox(1.14, 0.012, 0.4, 0.004), DK, { at: onPanel(0, 0.25, 0.004), rot: [tilt, 0, 0] });
  for (let row = 0; row < 2; row++) for (let i = 0; i < 7; i++) {
    b.steel(new THREE.BoxGeometry(0.035, 0.022, 0.05), i % 3 === 0 ? E : M, { at: onPanel(-0.5 + i * 0.075, 0.13 + row * 0.1, 0.018), rot: [tilt + ((i + row) % 2 ? 0.25 : -0.25), 0, 0] });
  }
  for (const x of [0.18, 0.36]) {
    b.round(lathe([0.05, 0, 0.05, 0.012, 0.036, 0.018, 0.036, 0.05, 0, 0.05], 10), E, { at: onPanel(x, 0.2, 0.01), rot: [tilt, 0, 0] });
    b.steel(chamferBox(0.008, 0.006, 0.034, 0.002), DK, { at: onPanel(x, 0.19, 0.062), rot: [tilt, 0.5, 0] });
  }
  b.round(lathe([0.026, 0, 0.026, 0.02, 0, 0.02], 8), M, { at: onPanel(0.52, 0.2, 0.01), rot: [tilt, 0, 0] });
  b.glow(new THREE.BoxGeometry(0.36, 0.004, 0.012), TALLOW.beacon, 1.6, { at: onPanel(0.27, 0.36, 0.012), rot: [tilt, 0, 0], smooth: false });
  // The set: a tube housing that tapers to the back, on a short neck.
  b.round(lathe([0.2, 1.02, 0.2, 1.05, 0.14, 1.07], 10), DK, { at: [0, 0, -0.3] });
  b.steel(prism([-0.06, 1.06, -0.06, 1.7, -0.2, 1.72, -0.52, 1.58, -0.52, 1.16, -0.2, 1.06], 0.8, 0.03), M, { rot: PROFILE_ROT });
  for (let i = 0; i < 5; i++) b.steel(chamferBox(0.5, 0.012, 0.03, 0.004), DK, { at: [0, 1.25 + i * 0.06, -0.525] });
  // Bezel: a frame with the picture cut out, and a strip under it for the grille and two knobs.
  const sx = 0.32, sy0 = 1.2, sy1 = 1.68;
  b.steel(prism([-0.4, 1.06, 0.4, 1.06, 0.4, 1.7, 0.37, 1.73, -0.37, 1.73, -0.4, 1.7], 0.06, 0.012,
    [[-sx, sy0, sx, sy0, sx, sy1, -sx, sy1]]), TALLOW.paint, { at: [0, 0, -0.035] });
  for (let i = 0; i < 4; i++) b.steel(new THREE.BoxGeometry(0.2, 0.008, 0.004), DK, { at: [-0.2, 1.1 + i * 0.022, -0.004] });
  for (const x of [0.2, 0.3]) b.round(lathe([0.024, 0, 0.024, 0.02, 0.016, 0.026, 0, 0.026], 8), E, { at: [x, 1.13, -0.005], rot: [Math.PI / 2, 0, 0] });
  // Two cables out of the back, down to the floor.
  b.matte(tube([0.15, 1.3, -0.52, 0.2, 1.1, -0.66, 0.24, 0.5, -0.62, 0.3, 0.03, -0.72], 0.016, 4, 2), TALLOW.rubber);
  b.matte(tube([-0.1, 1.24, -0.52, -0.16, 1.04, -0.62, -0.12, 0.4, -0.6, -0.3, 0.03, -0.8], 0.012, 4, 2), TALLOW.rubber);
  return b;
}

function drawTestCard(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#0a1418';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#12303a';
  c.fillRect(0, 0, w, h * 0.16);
  c.fillStyle = '#9fd3e0';
  c.textBaseline = 'middle';
  c.font = `${Math.round(h * 0.1)}px ${STENCIL_FONT}`;
  c.fillText('BUREAU NEWS 7', w * 0.05, h * 0.085);
  c.textAlign = 'center';
  c.font = `${Math.round(h * 0.17)}px ${STENCIL_FONT}`;
  c.fillText('PLEASE STAND BY', w / 2, h * 0.47, w * 0.86);
  c.font = `${Math.round(h * 0.07)}px ${STENCIL_FONT}`;
  c.fillStyle = '#5d8f9c';
  c.fillText('THE SITUATION IS UNDER REVIEW', w / 2, h * 0.64, w * 0.86);
  c.textAlign = 'left';
  c.fillStyle = '#12303a';
  c.fillRect(0, h * 0.86, w, h * 0.14);
  c.fillStyle = '#9fd3e0';
  c.fillText('TALLOW · BASIN 4 · ALL STAFF REMAIN AT YOUR VATS', w * 0.04, h * 0.93, w * 0.92);
  c.fillStyle = 'rgba(0, 0, 0, 0.28)';
  for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 2);
}

function drawCracks(c: CanvasRenderingContext2D, w: number, h: number): void {
  const rng = seeded(7743);
  const ix = w * 0.7, iy = h * 0.34;
  c.clearRect(0, 0, w, h);
  // The dead patch round the blow, where the phosphor is gone.
  const dead = c.createRadialGradient(ix, iy, 4, ix, iy, w * 0.17);
  dead.addColorStop(0, 'rgba(2, 3, 4, 0.98)');
  dead.addColorStop(0.55, 'rgba(2, 3, 4, 0.8)');
  dead.addColorStop(1, 'rgba(2, 3, 4, 0)');
  c.fillStyle = dead;
  c.fillRect(0, 0, w, h);
  // Cracks run out from it, kinking, each with a bright edge beside the dark line.
  const run = (angle: number, len: number, width: number) => {
    let x = ix, y = iy, a = angle;
    const pts: [number, number][] = [[x, y]];
    for (let d = 0; d < len; d += 22) {
      a += rng.range(-0.34, 0.34);
      x += Math.cos(a) * 22;
      y += Math.sin(a) * 22;
      pts.push([x, y]);
    }
    for (const [color, dx, lw] of [['rgba(4, 6, 8, 0.95)', 0, width], ['rgba(215, 240, 250, 0.7)', 1.6, 1]] as const) {
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.beginPath();
      pts.forEach(([px, py], i) => (i ? c.lineTo(px + dx, py + dx) : c.moveTo(px + dx, py + dx)));
      c.stroke();
    }
    return pts;
  };
  for (let i = 0; i < 9; i++) {
    const pts = run((i / 9) * Math.PI * 2 + rng.range(-0.25, 0.25), rng.range(w * 0.25, w * 0.75), rng.range(1.6, 3.2));
    // A few short branches off each.
    for (let k = 0; k < 2; k++) {
      const [bx, by] = pts[Math.min(pts.length - 1, 2 + Math.floor(rng.next() * 4))]!;
      c.strokeStyle = 'rgba(4, 6, 8, 0.9)';
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(bx, by);
      c.lineTo(bx + rng.range(-70, 70), by + rng.range(-70, 70));
      c.stroke();
    }
  }
  // Rings round the blow.
  for (const r of [w * 0.045, w * 0.085]) {
    c.strokeStyle = 'rgba(205, 232, 245, 0.55)';
    c.lineWidth = 1.2;
    c.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2, rr = r * rng.range(0.82, 1.18);
      const px = ix + Math.cos(a) * rr, py = iy + Math.sin(a) * rr;
      if (i) c.lineTo(px, py); else c.moveTo(px, py);
    }
    c.stroke();
  }
}

/** The tube's face: a shallow bulge, so the picture is glass and not a sticker. */
function tubeFace(lift: number): THREE.BufferGeometry {
  const [w, h] = NEWS_MONITOR.screen;
  const g = new THREE.PlaneGeometry(w, h, 8, 6);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / (w / 2), v = pos.getY(i) / (h / 2);
    pos.setZ(i, lift + 0.022 * (1 - u * u) * (1 - v * v));
  }
  return g;
}

export function createCrackedNewsMonitor(): NewsMonitor {
  const built = cached('monitor', monitorConsole);
  const m = tallowMaterials();
  const group = new THREE.Group();
  group.name = 'tallow:newsMonitor';
  mesh(group, built, 'steel', m.steel);
  mesh(group, built, 'matte', m.matte);
  const lineMat = glowMaterial();
  mesh(group, built, 'glow', lineMat);

  const [pw, ph] = NEWS_MONITOR.pixels;
  const card = canvasTexture(pw, ph, drawTestCard);
  const canvas = typeof HTMLCanvasElement !== 'undefined' && card.image instanceof HTMLCanvasElement ? card.image : null;
  const context = canvas ? canvas.getContext('2d') : null;
  const screenMat = new THREE.MeshBasicMaterial({ map: card, toneMapped: false, fog: false });
  const faceGeo = tubeFace(0), crackGeo = tubeFace(0.003);
  const screen = new THREE.Mesh(faceGeo, screenMat);
  screen.name = 'screen';
  screen.position.set(0, 1.44, -0.058);
  const crackTex = canvasTexture(pw, ph, drawCracks);
  const crackMat = new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const cracks = new THREE.Mesh(crackGeo, crackMat);
  cracks.name = 'cracks';
  cracks.position.copy(screen.position);
  cracks.renderOrder = 1;
  group.add(screen, cracks);

  const LEVEL = 1.25;
  screenMat.color.setScalar(LEVEL);
  return {
    group, screen, canvas, context,
    setScreenTexture: texture => {
      screenMat.map = texture ?? card;
      screenMat.needsUpdate = true;
    },
    refresh: () => { card.needsUpdate = true; },
    setPower: on => {
      screenMat.color.setScalar(on ? LEVEL : 0.012);
      lineMat.color.setScalar(on ? 1 : 0);
    },
    dispose: () => {
      card.dispose();
      crackTex.dispose();
      screenMat.dispose();
      crackMat.dispose();
      lineMat.dispose();
      faceGeo.dispose();
      crackGeo.dispose();
    },
  };
}

onKitDispose(() => {
  for (const m of noticeFaces.values()) {
    m.map?.dispose();
    m.dispose();
  }
  noticeFaces.clear();
});
