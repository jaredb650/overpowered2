/**
 * The shop pod's model (`pods.ts`, supply mode): a six-sided armoured kiosk. Three of its sides are doors that fall outward as
 * ramps; behind each is a counter with a lit screen, a keypad, a card slot, a receipt hanging out and goods on the shelf below.
 * As the doors go down the nose rides up on its mast and uncovers a lit drum that turns: SHOP and a money bag, by turns.
 *
 * All the lettering and the screens' pages are one canvas. The three screens show different pages and change every few seconds.
 */
import * as THREE from 'three';
import { smoothstep, TAU } from '../../core/math';
import { MAP_ICONS } from '../../ui/hud/mapIcons';
import { ModelBuilder, type ModelMaterials } from '../modelkit';

const AMBER = '#ffb400';
const WARM = '#ffd98a';
const STEEL = '#5b6672';
const PALE = '#98a3ad';
const DARK = '#23282e';
const INNER = '#343c45';
const BURNT = '#1a1715';
const BRASS = '#a87b2a';

const BAYS = [0, TAU / 3, (2 * TAU) / 3] as const;
/** Where a door is hinged, and how far it falls: past flat, until its far edge is on the ground. */
const HINGE_Y = 0.32;
const HINGE_Z = 1.02;
const DOOR_H = 2.62;
export const SHOP_DOOR_OPEN = Math.PI / 2 + Math.asin((HINGE_Y - 0.05) / DOOR_H);

/** The drum's middle with the nose down, and how far the mast lifts it. */
const DRUM_Y = 3.36;
const DRUM_R = 0.96;
const DRUM_H = 0.8;
const LIFT = 0.94;
const SPIN = 0.55;

const SCREEN_W = 1.02;
const SCREEN_H = 0.765;
const SCREEN_TILT = -0.16;
const PAGE_SECONDS = 2.6;
const PAGES = 4;

/** The canvas: four pages, then the drum's two faces, then the strip over each screen. Pixels. */
const ATLAS = { w: 1024, h: 1152 } as const;
const PAGE_W = 512;
const PAGE_H = 384;
type Cell = readonly [x: number, y: number, w: number, h: number];
const page = (i: number): Cell => [(i % 2) * PAGE_W, Math.floor(i / 2) * PAGE_H, PAGE_W, PAGE_H];
const FACE_SHOP: Cell = [0, 768, 307, 256];
const FACE_BAG: Cell = [320, 768, 307, 256];
const STRIP: Cell = [0, 1032, 832, 112];

/** A plate with its corners cut and its edges bevelled, centred on the origin. */
function plate(w: number, h: number, d: number, cut = 0.05, bevel = 0.02): THREE.BufferGeometry {
  const x = w / 2 - bevel;
  const y = h / 2 - bevel;
  const c = Math.min(cut, x * 0.9, y * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-x + c, -y).lineTo(x - c, -y).lineTo(x, -y + c).lineTo(x, y - c).lineTo(x - c, y).lineTo(-x + c, y).lineTo(-x, y - c).lineTo(-x, -y + c);
  s.closePath();
  const depth = Math.max(0.002, d - bevel * 2);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 })
    .translate(0, 0, -depth / 2);
}

function profile(points: readonly (readonly [number, number])[], depth: number, hole?: readonly (readonly [number, number])[]): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])));
  if (hole) s.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p[0], p[1]))));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, steps: 1 })
    .translate(0, 0, -depth / 2);
}

/** Puts a part in a bay: tilted, moved to (x, y, z) as seen from in front of that side, then turned round to it. */
function inBay(geo: THREE.BufferGeometry, turn: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  return geo.rotateX(tilt).translate(x, y, z).rotateY(turn);
}

/** A carbine from the side, muzzle right, about 0.86 m long. */
const CARBINE: readonly (readonly [number, number])[] = [
  [-0.43, 0.05], [-0.43, -0.08], [-0.38, -0.09], [-0.24, -0.01], [-0.17, -0.02], [-0.2, -0.14], [-0.14, -0.15], [-0.1, -0.03], [-0.02, -0.03],
  [-0.01, -0.17], [0.06, -0.18], [0.07, -0.02], [0.27, -0.01], [0.27, 0.015], [0.43, 0.02], [0.43, 0.045], [0.27, 0.05], [0.27, 0.07],
  [0.1, 0.075], [0.09, 0.11], [-0.05, 0.11], [-0.06, 0.075], [-0.2, 0.07],
];

function body(): ModelBuilder {
  const b = new ModelBuilder();
  // The burnt thruster skirt, a nozzle ring and the deck the counters stand on.
  b.cyl(1.32, 1.5, 0.2, 12, BURNT, { at: [0, 0.1, 0] });
  b.cyl(1.2, 1.32, 0.12, 12, DARK, { at: [0, 0.26, 0] });
  b.cyl(0.62, 0.62, 2.7, 6, DARK, { at: [0, 1.65, 0], rot: [0, Math.PI / 6, 0] });
  // The collar the drum sits down into, with a brass lip.
  b.cyl(1.2, 1.24, 0.72, 6, STEEL, { at: [0, 3.36, 0] });
  b.cyl(1.24, 1.24, 0.08, 6, BRASS, { at: [0, 3.0, 0] });
  b.cyl(1.12, 1.2, 0.08, 6, BRASS, { at: [0, 3.76, 0] });
  b.cyl(0.16, 0.2, 1.4, 10, PALE, { at: [0, 3.5, 0] });
  for (const [bay, turn] of BAYS.entries()) {
    // Between the doors: an armoured pier, with a landing fin and foot on it.
    const pier = turn + Math.PI / 3;
    // Wedge-shaped, so its sides run straight back along the bays and hide none of a screen.
    b.solid(profile([[0, 0.68], [0.59, 1.01], [0.55, 1.03], [-0.55, 1.03], [-0.59, 1.01]], 2.72).rotateX(Math.PI / 2).translate(0, 1.66, 0).rotateY(pier), STEEL);
    b.solid(inBay(plate(0.8, 0.9, 0.05, 0.1), pier, 0, 2.38, 1.04), PALE);
    b.solid(inBay(plate(0.8, 0.06, 0.06, 0.01, 0.01), pier, 0, 1.84, 1.04), BRASS);
    const fin = profile([[0, 0], [0.5, 0], [0.5, 0.22], [0.42, 0.5], [0.3, 1.5], [0, 1.86]], 0.12, [[0.1, 0.42], [0.3, 0.42], [0.21, 1.2], [0.1, 1.34]]);
    b.solid(fin.rotateY(-Math.PI / 2).translate(0, 0, 1.0).rotateY(pier), STEEL);
    b.solid(inBay(plate(0.42, 0.1, 0.36, 0.06), pier, 0, 0.06, 1.4), BURNT);
    for (const x of [-0.42, 0.42]) b.glow(inBay(new THREE.BoxGeometry(0.03, 1.1, 0.02), pier, x, 1.1, 1.04), AMBER, 2.4);
    counter(b, turn, bay);
  }
  return b;
}

/** One side of the shop, behind its door. */
function counter(b: ModelBuilder, turn: number, bay: number): void {
  const solid = (g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, tilt = 0) => void b.solid(inBay(g, turn, x, y, z, tilt), color);
  const glow = (g: THREE.BufferGeometry, color: string, boost: number, x: number, y: number, z: number, tilt = 0) => void b.glow(inBay(g, turn, x, y, z, tilt), color, boost);
  solid(plate(1.12, 2.6, 0.06, 0.02, 0.01), INNER, 0, 1.64, 0.56);
  // The counter and what is on it: a keypad, a card reader and a receipt nobody took.
  solid(plate(1.12, 0.08, 0.44, 0.02), PALE, 0, 1.08, 0.78);
  solid(plate(1.12, 0.05, 0.03, 0.01, 0.008), BRASS, 0, 1.08, 1.0);
  solid(plate(0.3, 0.2, 0.05, 0.02, 0.01), DARK, -0.34, 1.17, 0.88, -0.9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    glow(new THREE.BoxGeometry(0.05, 0.035, 0.01), r === 2 && c === 2 ? '#5dff8a' : WARM, 1.3, -0.41 + c * 0.07, 1.225 - r * 0.033, 0.862 + r * 0.042, -0.9);
  }
  solid(plate(0.2, 0.14, 0.16, 0.02), DARK, 0.36, 1.18, 0.84);
  glow(new THREE.BoxGeometry(0.13, 0.016, 0.01), '#5dff8a', 2.6, 0.36, 1.2, 0.925);
  solid(new THREE.BoxGeometry(0.1, 0.2, 0.004), '#e8e6dc', 0.12, 1.0, 1.02);
  solid(new THREE.BoxGeometry(0.1, 0.12, 0.004), '#e8e6dc', 0.12, 0.85, 1.045, -0.4);
  // The screen's housing, a hood over it and two speaker posts.
  solid(plate(1.12, 0.9, 0.1, 0.05), DARK, 0, 1.78, 0.68, SCREEN_TILT);
  solid(plate(1.12, 0.05, 0.4, 0.02, 0.012), PALE, 0, 2.33, 0.78, 0.12);
  glow(new THREE.BoxGeometry(0.96, 0.02, 0.05), WARM, 2.6, 0, 2.295, 0.88);
  solid(plate(1.12, 0.36, 0.12, 0.03), DARK, 0, 2.58, 0.78);
  // The shelf below, lit, with this side's goods.
  solid(plate(1.12, 0.06, 0.4, 0.02), INNER, 0, 0.42, 0.78);
  glow(new THREE.BoxGeometry(0.96, 0.02, 0.03), WARM, 3, 0, 1.015, 0.9);
  if (bay === 0) {
    solid(profile(CARBINE, 0.05), '#11151a', 0, 0.83, 0.74, -0.1);
    solid(profile(CARBINE, 0.05).scale(0.8, 0.8, 1), '#6a5a3c', 0.02, 0.6, 0.84, -0.1);
  } else if (bay === 1) {
    for (const [x, y] of [[-0.32, 0.56], [0, 0.56], [0.32, 0.56], [-0.16, 0.78], [0.16, 0.78]] as const) {
      solid(plate(0.27, 0.2, 0.3, 0.03), '#4c5a3a', x, y, 0.78);
      solid(plate(0.12, 0.03, 0.05, 0.005, 0.005), PALE, x, y + 0.105, 0.78);
      solid(plate(0.18, 0.05, 0.02, 0.005, 0.005), AMBER, x, y, 0.935);
    }
  } else {
    // An armour plate, a medical case and a row of stims.
    solid(profile([[-0.17, -0.2], [0.17, -0.2], [0.2, 0.05], [0.12, 0.2], [-0.12, 0.2], [-0.2, 0.05]], 0.05), '#3d6d8f', -0.32, 0.68, 0.78, -0.15);
    solid(plate(0.36, 0.28, 0.24, 0.04), '#d8dcdf', 0.12, 0.6, 0.76);
    glow(new THREE.BoxGeometry(0.16, 0.05, 0.01), '#54ff7a', 1.6, 0.12, 0.6, 0.885);
    glow(new THREE.BoxGeometry(0.05, 0.16, 0.01), '#54ff7a', 1.6, 0.12, 0.6, 0.885);
    for (const x of [0.38, 0.46]) {
      solid(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), PALE, x, 0.56, 0.84);
      glow(new THREE.CylinderGeometry(0.027, 0.027, 0.07, 8), '#54ff7a', 1.6, x, 0.56, 0.84);
    }
  }
}

/** Hinged at its foot. Its outer side (+z) is armour; the inner side ends up on top, as the way in. */
function door(): ModelBuilder {
  const b = new ModelBuilder();
  const mid = DOOR_H / 2;
  b.solid(plate(1.12, DOOR_H, 0.1, 0.08), STEEL, { at: [0, mid, 0] });
  b.solid(plate(0.86, 1.5, 0.04, 0.12), PALE, { at: [0, 1.5, 0.06] });
  b.solid(plate(0.86, 0.07, 0.05, 0.01, 0.01), BRASS, { at: [0, 0.62, 0.06] });
  b.solid(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), BRASS, { rot: [0, 0, Math.PI / 2] });
  // The ramp: a dark tread, ribs, lit edges and arrows to the counter.
  b.solid(plate(0.94, DOOR_H - 0.2, 0.03, 0.06, 0.01), DARK, { at: [0, mid, -0.055] });
  for (let i = 0; i < 9; i++) b.solid(plate(0.78, 0.03, 0.02, 0.005, 0.005), INNER, { at: [0, 0.32 + i * 0.26, -0.075] });
  for (const x of [-0.5, 0.5]) b.glow(new THREE.BoxGeometry(0.025, DOOR_H - 0.4, 0.012), AMBER, 2.2, { at: [x, mid, -0.056] });
  for (let i = 0; i < 3; i++) {
    const y = 0.55 + i * 0.62;
    b.glow(profile([[0, y - 0.14], [0.26, y + 0.1], [0.26, y + 0.2], [0, y - 0.04], [-0.26, y + 0.2], [-0.26, y + 0.1]], 0.004), AMBER, 1.5, { at: [0, 0, -0.085] });
  }
  return b;
}

function nose(): ModelBuilder {
  const b = new ModelBuilder();
  const top = DRUM_H / 2;
  b.cyl(DRUM_R - 0.03, DRUM_R - 0.03, DRUM_H, 6, DARK);
  b.cyl(DRUM_R + 0.05, DRUM_R + 0.05, 0.06, 6, BRASS, { at: [0, -top + 0.02, 0] });
  b.cyl(1.12, 1.18, 0.12, 6, BRASS, { at: [0, top + 0.05, 0] });
  b.cyl(0.62, 1.12, 0.5, 6, STEEL, { at: [0, top + 0.36, 0] });
  b.cyl(0.2, 0.62, 0.46, 6, PALE, { at: [0, top + 0.84, 0] });
  b.cyl(0.05, 0.08, 0.4, 6, DARK, { at: [0, top + 1.2, 0] });
  b.glow(new THREE.CylinderGeometry(0.64, 0.64, 0.05, 6), AMBER, 3, { at: [0, top + 0.61, 0] });
  b.glow(new THREE.OctahedronGeometry(0.09), AMBER, 4, { at: [0, top + 1.44, 0] });
  return b;
}

/** Lays `cell` of the canvas on the four corners of a plane (three.js order: top left, top right, bottom left, bottom right). */
function setCell(uv: THREE.BufferAttribute, quad: number, [x, y, w, h]: Cell): void {
  const l = x / ATLAS.w, r = (x + w) / ATLAS.w, t = 1 - y / ATLAS.h, b = 1 - (y + h) / ATLAS.h;
  const o = quad * 4;
  uv.setXY(o, l, t);
  uv.setXY(o + 1, r, t);
  uv.setXY(o + 2, l, b);
  uv.setXY(o + 3, r, b);
}

/** Planes joined into one geometry, four corners each, in the order given. */
function quads(planes: readonly THREE.BufferGeometry[], cells: readonly Cell[]): THREE.BufferGeometry {
  const pos = new Float32Array(planes.length * 12);
  const index: number[] = [];
  planes.forEach((p, i) => {
    pos.set(p.getAttribute('position').array, i * 12);
    const o = i * 4;
    index.push(o, o + 2, o + 1, o + 2, o + 3, o + 1);
    p.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const uv = new THREE.BufferAttribute(new Float32Array(planes.length * 8), 2);
  cells.forEach((c, i) => setCell(uv, i, c));
  g.setAttribute('uv', uv);
  g.setIndex(index);
  return g;
}

let printed: THREE.MeshBasicMaterial | null = null;

/** The canvas, drawn once a page for every pod. Without a document (tests) the signs are plain amber. */
function print(): THREE.MeshBasicMaterial {
  if (printed) return printed;
  printed = new THREE.MeshBasicMaterial({ color: typeof document === 'undefined' ? AMBER : '#ffffff', fog: false, toneMapped: false });
  if (typeof document === 'undefined') return printed;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.w;
  canvas.height = ATLAS.h;
  const g = canvas.getContext('2d')!;
  draw(g);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  printed.map = map;
  // A little over white, so the letters bloom like the other lamps.
  printed.color.setScalar(1.5);
  return printed;
}

const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';

function draw(g: CanvasRenderingContext2D): void {
  const icon = (path: string, x: number, y: number, size: number, color: string) => {
    g.save();
    g.translate(x - size / 2, y - size / 2);
    g.scale(size / 24, size / 24);
    g.fillStyle = color;
    g.fill(new Path2D(path), 'evenodd');
    g.restore();
  };
  const text = (s: string, x: number, y: number, px: number, color: string, width: number, align: CanvasTextAlign = 'center') => {
    g.font = `800 ${px}px ${FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(s, x, y, width);
  };
  g.fillStyle = '#000000';
  g.fillRect(0, 0, ATLAS.w, ATLAS.h);
  for (let i = 0; i < PAGES; i++) {
    const [x, y, w, h] = page(i);
    g.fillStyle = '#0a1a26';
    g.fillRect(x, y, w, h);
    g.fillStyle = AMBER;
    g.fillRect(x, y, w, 58);
    text('PROCUREMENT', x + 20, y + 31, 36, '#0a1a26', 300, 'left');
    text('OPEN', x + w - 20, y + 31, 36, '#0a1a26', 120, 'right');
    g.fillStyle = '#12303f';
    g.fillRect(x, y + h - 50, w, 50);
    const mid = x + w / 2;
    if (i === 0) {
      icon(MAP_ICONS.shop, x + 120, y + 196, 190, AMBER);
      text('SHOP', x + 350, y + 160, 118, '#ffffff', 270);
      text('SPEND IT WHILE YOU CAN', x + 350, y + 250, 30, WARM, 270);
      text('CREDITS ACCEPTED. EXCUSES ARE NOT.', mid, y + h - 24, 26, '#9fd2e6', w - 40);
    } else if (i === 1) {
      icon(MAP_ICONS.gun, mid, y + 160, 190, '#ffffff');
      text('WEAPONS + MODS', mid, y + 282, 56, AMBER, w - 40);
      text('NO RETURNS. NO WITNESSES.', mid, y + h - 24, 26, '#9fd2e6', w - 40);
    } else if (i === 2) {
      for (const [k, name, color] of [['health', 'HEALTH', '#54ff7a'], ['armor', 'ARMOUR', '#5cc8ff'], ['ammo', 'AMMO', AMBER]] as const) {
        const cx = x + (k === 'health' ? 92 : k === 'armor' ? 256 : 420);
        icon(MAP_ICONS[k], cx, y + 165, 112, color);
        text(name, cx, y + 268, 38, '#ffffff', 150);
      }
      text('RESUPPLY BEFORE THE NEXT WAVE', mid, y + h - 24, 26, '#9fd2e6', w - 40);
    } else {
      text('ALL SALES FINAL', mid, y + 140, 68, '#ffffff', w - 40);
      text('SO ARE MOST CUSTOMERS', mid, y + 214, 40, AMBER, w - 40);
      text('OFFICE OF SOCIETAL COMPLIANCE', mid, y + h - 24, 26, '#9fd2e6', w - 40);
    }
    // Scan lines.
    g.fillStyle = 'rgba(0,0,0,0.16)';
    for (let k = 0; k < h; k += 6) g.fillRect(x, y + k, w, 2);
  }
  for (const face of [FACE_SHOP, FACE_BAG]) {
    const [x, y, w, h] = face;
    g.fillStyle = AMBER;
    g.fillRect(x, y, w, h);
    g.fillStyle = '#17120a';
    g.fillRect(x + 10, y + 10, w - 20, h - 20);
    if (face === FACE_SHOP) text('SHOP', x + w / 2, y + h / 2 + 6, 138, AMBER, w - 44);
    else icon(MAP_ICONS.shop, x + w / 2, y + h / 2, 196, AMBER);
  }
  const [sx, sy, sw, sh] = STRIP;
  g.fillStyle = '#17120a';
  g.fillRect(sx, sy, sw, sh);
  text('$  SHOP  $', sx + sw / 2, sy + sh / 2 + 4, 100, AMBER, sw - 60);
}

/** One pod: `group` goes into the scene, `doors` are turned by the pod, and `pose` runs the rest. */
export class ShopPodModel {
  readonly group: THREE.Group;
  readonly doors: THREE.Group[] = [];
  private readonly head: THREE.Group;
  private readonly screens: THREE.Mesh;
  private readonly drum: THREE.Mesh;
  private shown = -1;

  constructor(materials: ModelMaterials) {
    this.group = materials.group(body(), materials.nearby);
    for (const turn of BAYS) {
      const pivot = new THREE.Group();
      pivot.rotation.y = turn;
      const hinge = new THREE.Group();
      hinge.position.set(0, HINGE_Y, HINGE_Z);
      hinge.add(materials.group(door(), materials.nearby));
      pivot.add(hinge);
      this.group.add(pivot);
      this.doors.push(hinge);
    }
    this.screens = new THREE.Mesh(quads([
      ...BAYS.map(turn => inBay(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), turn, 0, 1.79, 0.74, SCREEN_TILT)),
      ...BAYS.map(turn => inBay(new THREE.PlaneGeometry(1.04, 0.24), turn, 0, 2.58, 0.846)),
    ], [page(0), page(1), page(2), STRIP, STRIP, STRIP]), print());
    this.group.add(this.screens);

    this.head = materials.group(nose(), materials.nearby);
    const apothem = DRUM_R * Math.cos(Math.PI / 6);
    const sides = [0, 1, 2, 3, 4, 5];
    this.drum = new THREE.Mesh(quads(
      sides.map(i => new THREE.PlaneGeometry(DRUM_R * 0.94, DRUM_H * 0.9).translate(0, 0, apothem + 0.005).rotateY((i + 0.5) * TAU / 6)),
      sides.map(i => i % 2 ? FACE_BAG : FACE_SHOP),
    ), print());
    this.head.add(this.drum);
    this.group.add(this.head);
    this.pose(0, 0);
  }

  /** `open` 0 shut to 1 trading; `clock` is seconds since its doors were down, for the pages and the turning sign. */
  pose(open: number, clock: number): void {
    this.screens.visible = open > 0.35;
    this.drum.visible = open > 0.05;
    this.head.position.y = DRUM_Y + LIFT * smoothstep(0.15, 1, open);
    this.head.rotation.y = clock * SPIN;
    const turn = Math.floor(clock / PAGE_SECONDS);
    if (turn === this.shown) return;
    this.shown = turn;
    const uv = this.screens.geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < BAYS.length; i++) setCell(uv, i, page((turn + i) % PAGES));
    uv.needsUpdate = true;
  }
}
