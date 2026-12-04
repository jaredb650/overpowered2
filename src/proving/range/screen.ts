/**
 * The Range readout on screens (docs/notes/proving-ground.md, "Range"): the range house's blank 44 x 6.4 m wall screen
 * (`SHOOTING_RANGE_SPEC.screen`) and a lane monitor on the counter of each booth (lanes 1, 3, 5), which repeats it for a shooter
 * who cannot read a wall 110 m off at a slant. Two canvases, drawn only when a shown value changes (a hit, a kill, a reset, or
 * a damage-per-second figure as it rises and falls), never every frame. Four draw calls in all: the wall, the three monitors'
 * faces as one mesh, their housings as one, and their thin glow lines as one.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import { SHOOTING_RANGE_SPEC } from '../../world/map/proving/plan';
import { emptyReadout, readoutText, shownDps, type RangeStats, type ReadoutText } from './stats';

const S = SHOOTING_RANGE_SPEC;

/** The wall's canvas, at the screen's own shape (44 : 6.4). */
export const WALL_PX = [2048, 298] as const;
/** A lane monitor's canvas and its face in metres. */
export const MONITOR_PX = [1024, 512] as const;
export const MONITOR_SIZE = [1.2, 0.6] as const;
/** Where a lane monitor stands on its booth's counter, from the booth's centre: downrange edge, the shooter's right. */
const MONITOR_AT = { dx: 0.26, dz: 3.1, y: 1.62, tilt: 0.16, turn: 0.42 } as const;

/** The wall screen's face sits this far proud of the bezel's front (south.ts draws the blank face at `center.x + 4.10 + 0.04`). */
const WALL_FACE_X = S.screen.center[0] + 4.10 + 0.04 + 0.03;
const WALL_FACE_Y = S.screen.center[1] + 5.2;

const INK = '#e9f2f7';
const STEEL = '#8ea4b4';
const DIM = '#4f6272';
/** Warm for what the player did (art direction: the world is cold, the player's doing is warm). */
const HOT = '#ffb03a';
const COOL = '#7fe3ff';
const BG_TOP = '#0a1620';
const BG_BOTTOM = '#050b11';
const DISPLAY = '"Anton", Impact, "Arial Narrow", sans-serif';
const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

export class RangeScreens {
  readonly root = new THREE.Group();
  private readonly wall: HTMLCanvasElement;
  private readonly booth: HTMLCanvasElement;
  private readonly wallTex: THREE.CanvasTexture;
  private readonly boothTex: THREE.CanvasTexture;
  private readonly text: ReadoutText = emptyReadout();
  private drawnVersion = -1;
  private drawnDps1 = NaN;
  private drawnDps5 = NaN;
  /** Times either canvas was drawn (the proofs read it: a still range draws nothing). */
  draws = 0;

  constructor(ctx: Ctx, private readonly stats: RangeStats) {
    this.root.name = 'range-readout';
    this.wall = canvas(WALL_PX[0], WALL_PX[1]);
    this.booth = canvas(MONITOR_PX[0], MONITOR_PX[1]);
    this.wallTex = texture(this.wall, ctx);
    this.boothTex = texture(this.booth, ctx);

    // The wall: one quad on the blank face, looking east down the lanes.
    const wallGeo = new THREE.PlaneGeometry(S.screen.width, S.screen.height);
    const wall = new THREE.Mesh(wallGeo, screenMaterial(this.wallTex));
    wall.position.set(WALL_FACE_X, WALL_FACE_Y, S.screen.center[2]);
    wall.rotation.y = Math.PI / 2;
    wall.name = 'range-readout-wall';
    this.root.add(wall);

    // The lane monitors: three faces in one mesh, three housings in one, their glow lines in one.
    const faces: THREE.BufferGeometry[] = [];
    const housing = new ModelBuilder();
    for (const lane of S.lanes) {
      if (!lane.boothAt) continue;
      const [bx, , bz] = lane.boothAt;
      const m = monitorMatrix(bx, bz);
      const face = new THREE.PlaneGeometry(MONITOR_SIZE[0], MONITOR_SIZE[1]);
      face.applyMatrix4(m);
      faces.push(face);
      monitorHousing(housing, m);
    }
    const merged = mergePlanes(faces);
    const monitors = new THREE.Mesh(merged, screenMaterial(this.boothTex));
    monitors.name = 'range-readout-monitors';
    this.root.add(monitors);
    const materials = new ModelMaterials(ctx);
    const body = materials.group(housing, materials.solid);
    body.name = 'range-readout-housings';
    this.root.add(body);
    // Nothing here moves after it is placed.
    this.root.traverse(o => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
    ctx.render.scene.add(this.root);

    // Anton may still be on its way: draw again once it is in.
    void (document as Document & { fonts?: FontFaceSet }).fonts?.load(`64px ${DISPLAY}`).then(() => this.invalidate()).catch(() => {});
  }

  /** Draws on the next `update` whatever has changed or not. */
  invalidate(): void {
    this.drawnVersion = -1;
  }

  /** Once a frame: redraws only when a value on show would change. */
  update(now: number): void {
    const s = this.stats;
    const d1 = shownDps(s.dps(now, 1));
    const d5 = shownDps(s.dps(now, 5));
    if (s.version === this.drawnVersion && d1 === this.drawnDps1 && d5 === this.drawnDps5) return;
    this.drawnVersion = s.version;
    this.drawnDps1 = d1;
    this.drawnDps5 = d5;
    readoutText(s, now, this.text);
    drawWall(this.wall.getContext('2d')!, this.text, s.last !== null);
    drawMonitor(this.booth.getContext('2d')!, this.text, s.last !== null);
    this.wallTex.needsUpdate = true;
    this.boothTex.needsUpdate = true;
    this.draws++;
  }

  /** The strings now on show (proofs). */
  get shown(): Readonly<ReadoutText> {
    return this.text;
  }
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function texture(c: HTMLCanvasElement, ctx: Ctx): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, ctx.render.renderer?.capabilities?.getMaxAnisotropy?.() ?? 1);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function screenMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  // A lit display: no lighting, no fog, under the bloom threshold (values stay at or below 1).
  return new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
}

/** A booth's monitor: on the counter's downrange edge, to the shooter's right, turned in toward them and tipped back a little. */
function monitorMatrix(bx: number, bz: number): THREE.Matrix4 {
  const e = new THREE.Euler(0, -Math.PI / 2 - MONITOR_AT.turn, 0, 'YXZ');
  e.x = -MONITOR_AT.tilt;
  const q = new THREE.Quaternion().setFromEuler(e);
  return new THREE.Matrix4().compose(new THREE.Vector3(bx + MONITOR_AT.dx, MONITOR_AT.y, bz + MONITOR_AT.dz), q, new THREE.Vector3(1, 1, 1));
}

/**
 * The monitor's housing, in the face's own frame (face on +Z at z = 0, 1.2 x 0.6): a bevelled bezel with the screen's opening
 * cut out, a deep back shell, a yoke on a post down to a base plate on the counter, and one thin glow line under the face.
 */
function monitorHousing(b: ModelBuilder, m: THREE.Matrix4): void {
  const [w, h] = MONITOR_SIZE;
  const bezel = 0.06;
  // Bezel: a rounded slab with the face's opening cut through it.
  const outer = roundedRect(w / 2 + bezel, h / 2 + bezel, 0.05);
  outer.holes.push(roundedRect(w / 2 - 0.004, h / 2 - 0.004, 0.012, true));
  const bezelGeo = new THREE.ExtrudeGeometry(outer, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 4 });
  bezelGeo.translate(0, 0, -0.045);
  b.solid(bezelGeo.applyMatrix4(m), '#1d252e');
  // Back shell: a deeper, smaller rounded slab with a chamfer.
  const shell = new THREE.ExtrudeGeometry(roundedRect(w / 2 - 0.04, h / 2 - 0.05, 0.06), { depth: 0.1, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 4 });
  shell.translate(0, 0, -0.19);
  b.solid(shell.applyMatrix4(m), '#2c3743');
  // Yoke and post: down to the counter top (y 1.10 world; the face's centre sits at MONITOR_AT.y).
  const drop = MONITOR_AT.y - 1.1;
  const post = new THREE.CylinderGeometry(0.035, 0.045, drop, 10);
  post.translate(0, -drop / 2, -0.16);
  b.solid(post.applyMatrix4(m), '#3d4955');
  const yoke = new THREE.ExtrudeGeometry(roundedRect(0.16, 0.05, 0.02), { depth: 0.05, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1, curveSegments: 3 });
  yoke.translate(0, -h / 2 - 0.02, -0.2);
  b.solid(yoke.applyMatrix4(m), '#3d4955');
  const base = new THREE.CylinderGeometry(0.17, 0.2, 0.035, 16);
  base.translate(0, -drop + 0.018, -0.16);
  b.solid(base.applyMatrix4(m), '#1d252e');
  // One thin warm-white status line inset under the face.
  const line = new THREE.PlaneGeometry(w * 0.6, 0.008);
  line.translate(0, -h / 2 - bezel * 0.5, 0.012);
  b.glow(line.applyMatrix4(m), '#ffb03a', 1.6);
}

function roundedRect(hx: number, hy: number, r: number, hole = false): THREE.Shape {
  const s = hole ? new THREE.Path() as unknown as THREE.Shape : new THREE.Shape();
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy);
  s.quadraticCurveTo(hx, -hy, hx, -hy + r);
  s.lineTo(hx, hy - r);
  s.quadraticCurveTo(hx, hy, hx - r, hy);
  s.lineTo(-hx + r, hy);
  s.quadraticCurveTo(-hx, hy, -hx, hy - r);
  s.lineTo(-hx, -hy + r);
  s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  return s;
}

/** Plane geometries (position, normal, uv, index) merged into one. */
function mergePlanes(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const g of list) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    uv.push(...(g.getAttribute('uv').array as Float32Array));
    for (const i of g.index!.array as ArrayLike<number> as number[]) idx.push(base + i);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// --- Drawing ----------------------------------------------------------------------------------------------------

function background(c: CanvasRenderingContext2D, w: number, h: number): void {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, BG_TOP);
  g.addColorStop(1, BG_BOTTOM);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  // A hairline frame and faint scan rows: a display, not a painted board.
  c.fillStyle = 'rgba(127, 227, 255, 0.035)';
  for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 2);
  c.strokeStyle = 'rgba(127, 227, 255, 0.35)';
  c.lineWidth = 3;
  c.strokeRect(6, 6, w - 12, h - 12);
}

function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = STEEL, align: CanvasTextAlign = 'left'): void {
  c.font = `600 ${size}px ${MONO}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(text, x, y);
}

function big(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', maxW?: number): void {
  c.font = `${size}px ${DISPLAY}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  if (maxW) c.fillText(text, x, y, maxW);
  else c.fillText(text, x, y);
}

function divider(c: CanvasRenderingContext2D, x: number, y0: number, y1: number): void {
  c.fillStyle = 'rgba(142, 164, 180, 0.28)';
  c.fillRect(x, y0, 3, y1 - y0);
}

/** The wall: four blocks left to right, last hit, distance and weapon, damage per second, last kill. */
function drawWall(c: CanvasRenderingContext2D, t: ReadoutText, any: boolean): void {
  const [w, h] = WALL_PX;
  background(c, w, h);
  const top = 52;
  const base = 222;
  const cols = [28, 560, 1080, 1520];
  label(c, 'LAST HIT', cols[0]! + 8, top, 30);
  big(c, t.damage, cols[0]! + 4, base, 188, any ? HOT : DIM);
  c.font = `188px ${DISPLAY}`;
  const dw = c.measureText(t.damage).width;
  big(c, t.zone, cols[0]! + dw + 34, base - 80, 84, any ? INK : DIM, 'left', cols[1]! - cols[0]! - dw - 60);
  if (t.armour) big(c, t.armour, cols[0]! + dw + 36, base, 60, COOL, 'left', cols[1]! - cols[0]! - dw - 60);
  divider(c, cols[1]! - 28, 30, h - 30);
  label(c, 'DISTANCE', cols[1]! + 8, top, 30);
  big(c, t.distance, cols[1]! + 4, base - 60, 124, any ? INK : DIM, 'left', cols[2]! - cols[1]! - 60);
  big(c, t.weapon, cols[1]! + 6, base + 46, 62, any ? COOL : DIM, 'left', cols[2]! - cols[1]! - 60);
  divider(c, cols[2]! - 28, 30, h - 30);
  label(c, 'DAMAGE / S', cols[2]! + 8, top, 30);
  label(c, '1 S', cols[2]! + 8, 112, 26, DIM);
  big(c, t.dps1, cols[2]! + 4, 200, 104, HOT, 'left', 200);
  label(c, '5 S', cols[2]! + 228, 112, 26, DIM);
  big(c, t.dps5, cols[2]! + 224, 200, 104, INK, 'left', 200);
  divider(c, cols[3]! - 28, 30, h - 30);
  label(c, 'LAST KILL', cols[3]! + 8, top, 30);
  big(c, t.ttk, cols[3]! + 4, base - 60, 124, any || t.ttk !== '--' ? HOT : DIM, 'left', 250);
  big(c, t.stk, cols[3]! + 280, base - 60, 70, INK, 'left', w - cols[3]! - 310);
  big(c, t.killWeapon, cols[3]! + 6, base + 46, 54, COOL, 'left', w - cols[3]! - 40);
}

/** A lane monitor: the same in a 2 x 2 grid. */
function drawMonitor(c: CanvasRenderingContext2D, t: ReadoutText, any: boolean): void {
  const [w, h] = MONITOR_PX;
  background(c, w, h);
  const mx = w / 2;
  const my = h / 2 + 6;
  c.fillStyle = 'rgba(142, 164, 180, 0.28)';
  c.fillRect(mx - 1, 30, 3, h - 60);
  c.fillRect(30, my - 1, w - 60, 3);
  label(c, 'LAST HIT', 34, 58, 26);
  big(c, t.damage, 32, 196, 132, any ? HOT : DIM, 'left', 250);
  c.font = `132px ${DISPLAY}`;
  const dw = Math.min(250, c.measureText(t.damage).width);
  big(c, t.zone, 32 + dw + 20, 128, 58, any ? INK : DIM, 'left', mx - dw - 80);
  if (t.armour) big(c, t.armour, 32 + dw + 20, 190, 40, COOL, 'left', mx - dw - 80);
  label(c, 'DISTANCE', mx + 30, 58, 26);
  big(c, t.distance, mx + 28, 160, 92, any ? INK : DIM, 'left', mx - 60);
  big(c, t.weapon, mx + 30, 214, 42, any ? COOL : DIM, 'left', mx - 60);
  label(c, 'DAMAGE / S   1 S · 5 S', 34, my + 52, 26);
  big(c, t.dps1, 32, my + 172, 104, HOT, 'left', 200);
  big(c, t.dps5, 250, my + 172, 104, INK, 'left', 200);
  label(c, 'LAST KILL', mx + 30, my + 52, 26);
  big(c, t.ttk, mx + 28, my + 152, 92, t.ttk !== '--' ? HOT : DIM, 'left', 230);
  big(c, t.stk, mx + 270, my + 152, 50, INK, 'left', mx - 300);
  big(c, t.killWeapon, mx + 30, my + 206, 38, COOL, 'left', mx - 60);
}
