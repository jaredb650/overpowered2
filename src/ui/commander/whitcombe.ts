/**
 * General Whitcombe, Theatre Command: the face in the box from Overtime on (docs/proposals/endless-humans-overtime.md, 2.1).
 *
 * Drawn the Commander's way (plain canvas shapes on the box's 96-pixel canvas, shown big, low frame rate), and built to read as
 * his opposite at a glance. The Commander is a round red face under a cap, a moustache, a cigar, a head that shakes by the end.
 * Whitcombe is older, lean and still: a long lined face, silver hair combed and parted, clean-shaven, dark service dress with a
 * shirt and tie, an orderly operations room behind him. His head never moves. He does not crack, so his four moods are not
 * four men: they are the room changing around one man (more marks on the plot, harder light, the room's lamps going red) and a
 * few small things on him (reading glasses while he is still assessing, a headset once he is committed).
 *
 * No real insignia: collar tabs are plain, the shoulder boards carry plain diamond pips, the ribbons are colour bars.
 */
import type { WhitcombeMood } from '../../enemies/outpost/overtime/plan';

const SIZE = 96;
/** Framed nearly as tight as the Commander (the eyes do the acting at this size), with his shoulder boards still in frame. */
const ZOOM = 1.27;
const FACE_Y = 45;

interface Look {
  wall: string;
  wallLow: string;
  plot: string;
  plotLine: string;
  mark: string;
  skin: string;
  shade: string;
  /** The side of the face away from the lamp. */
  dark: string;
  /** How hard the light falls across him, 0 to 1. */
  hard: number;
  /** Rim light down his right side, or null. */
  rim: string | null;
}

const LOOK: Record<WhitcombeMood, Look> = {
  assessing: {
    wall: '#18222a', wallLow: '#10171c', plot: '#0f2430', plotLine: '#1f4656', mark: '#7fd4ee',
    skin: '#c8a48c', shade: '#937260', dark: '#a7856f', hard: 0.15, rim: null,
  },
  engaged: {
    wall: '#16202a', wallLow: '#0e151b', plot: '#0e2533', plotLine: '#235068', mark: '#8fe0ff',
    skin: '#c6a189', shade: '#8f6e5b', dark: '#9c7a65', hard: 0.35, rim: null,
  },
  committed: {
    wall: '#141b23', wallLow: '#0b1116', plot: '#10283a', plotLine: '#2a5d7c', mark: '#ffcf6a',
    skin: '#c39d84', shade: '#8a6855', dark: '#8a6a57', hard: 0.6, rim: '#5f8fae',
  },
  total: {
    wall: '#1e1214', wallLow: '#120a0c', plot: '#2a0f12', plotLine: '#6a2226', mark: '#ff5a4a',
    skin: '#bd967f', shade: '#7e5a4a', dark: '#6f4c40', hard: 0.85, rim: '#c2463c',
  },
};

const TUNIC = '#232c35';
const TUNIC_DARK = '#161d24';
const LAPEL = '#2b3640';
const SHIRT = '#c9cdc6';
const TIE = '#1a1f24';
const TAB = '#6e2a2c';
const BRASS = '#c4a453';
const SILVER = '#cdd2d4';
const HAIR = '#cfd2d2';
const HAIR_SHADE = '#9da3a6';
const BROW = '#b9bdbd';
const LINE = 'rgba(92, 60, 46, 0.55)';

/** Draws him at `frame` (the box's own frame count). `talking` moves the mouth, a little: he does not waste movement. */
export function drawWhitcombe(g: CanvasRenderingContext2D, mood: WhitcombeMood, frame: number, talking: boolean): void {
  const L = LOOK[mood];
  const d = new Pen(g);
  d.rect(0, 0, SIZE, SIZE, L.wall);
  g.save();
  g.translate(SIZE / 2, SIZE / 2);
  g.scale(ZOOM, ZOOM);
  g.translate(-SIZE / 2, -FACE_Y);
  room(d, L, mood, frame);
  body(d, L, mood);
  head(d, L, mood, frame, talking);
  g.restore();
  // Light falling off to the corners: a lit man in a dim room.
  const v = g.createRadialGradient(48, 46, 22, 48, 50, 70);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${0.35 + L.hard * 0.25})`);
  g.fillStyle = v;
  g.fillRect(0, 0, SIZE, SIZE);
}

/** The operations room: a plot board on the wall, its marks multiplying with his commitment, and a lamp's pool of light. */
function room(d: Pen, L: Look, mood: WhitcombeMood, f: number): void {
  d.rect(-10, -10, 116, 116, L.wall);
  d.rect(-10, 62, 116, 50, L.wallLow);
  // Wall panelling: two clean vertical seams.
  d.rect(14, -10, 1, 80, L.wallLow);
  d.rect(82, -10, 1, 80, L.wallLow);
  // The plot board, right of him: a grid, a coast, his marks.
  const x0 = 64;
  const y0 = 4;
  const w = 34;
  const h = 30;
  d.rect(x0 - 1, y0 - 1, w + 2, h + 2, '#05090c');
  d.rect(x0, y0, w, h, L.plot);
  for (let i = 1; i < 4; i++) {
    d.rect(x0 + (i * w) / 4, y0, 0.6, h, L.plotLine);
    d.rect(x0, y0 + (i * h) / 4, w, 0.6, L.plotLine);
  }
  d.line(L.plotLine, 1.2, x0, y0 + 20, x0 + 9, y0 + 17, x0 + 14, y0 + 22, x0 + 24, y0 + 18, x0 + w, y0 + 21);
  const marks = mood === 'assessing' ? 2 : mood === 'engaged' ? 4 : mood === 'committed' ? 7 : 10;
  for (let i = 0; i < marks; i++) {
    const mx = x0 + 3 + ((i * 11 + 5) % (w - 6));
    const my = y0 + 3 + ((i * 7 + 3) % (h - 8));
    d.rect(mx, my, 1.6, 1.6, L.mark);
  }
  if (mood !== 'assessing') {
    // Arrows: where he is sending them. They close on one point.
    const n = mood === 'engaged' ? 1 : mood === 'committed' ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const sx = x0 + 3 + i * 10;
      const sy = y0 + h - 3;
      d.line(L.mark, 0.9, sx, sy, x0 + 18, y0 + 11);
    }
    d.ring(x0 + 18, y0 + 11, 2.6, L.mark, 0.8);
  }
  // The one live thing in the room: a cursor blinking on the board.
  if ((f >> 2) % 2 === 0) d.rect(x0 + w - 5, y0 + 2, 2, 1, L.mark);
  // Left: a clock face, because he keeps time and the Commander never did.
  d.blob(12, 12, 6, 6, '#0b1014');
  d.ring(12, 12, 6, '#3b4954', 0.9);
  const a = (f * 0.06) % (Math.PI * 2);
  d.line('#9fb0bb', 0.8, 12, 12, 12 + Math.sin(a) * 4.4, 12 - Math.cos(a) * 4.4);
  d.line('#9fb0bb', 1.1, 12, 12, 14.6, 10.4);
  // The lamp's light pool behind his head.
  const glow = d.g.createRadialGradient(42, 30, 2, 44, 34, 34);
  glow.addColorStop(0, mood === 'total' ? 'rgba(220,90,80,0.22)' : 'rgba(170,200,215,0.16)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  d.g.fillStyle = glow;
  d.g.fillRect(0, 0, 96, 70);
}

/** Service dress: square shoulders, open lapels, a shirt and a tie, plain tabs, pips on the boards, a short neat ribbon bar. */
function body(d: Pen, L: Look, mood: WhitcombeMood): void {
  const cx = 48;
  d.poly(TUNIC, 2, 110, 6, 74, 20, 67, 36, 64, 60, 64, 76, 67, 90, 74, 94, 110);
  // The far side of him is in shadow, more as the light hardens.
  d.alpha(0.25 + L.hard * 0.45, () => d.poly(TUNIC_DARK, 2, 110, 6, 74, 20, 67, 36, 64, 40, 110));
  // Shirt and tie in the V.
  d.poly(SHIRT, cx - 9, 63, cx, 82, cx + 9, 63);
  d.poly(TIE, cx - 2.4, 66, cx + 2.4, 66, cx + 3.2, 86, cx, 90, cx - 3.2, 86);
  d.poly('#0e1215', cx - 2.6, 64, cx + 2.6, 64, cx + 1.8, 67.5, cx - 1.8, 67.5);
  // Lapels, pressed flat.
  d.poly(LAPEL, cx - 10, 63, cx - 17, 66, cx - 6, 92, cx - 2, 84);
  d.poly(LAPEL, cx + 10, 63, cx + 17, 66, cx + 6, 92, cx + 2, 84);
  d.line('#0f1418', 0.7, cx - 10, 63, cx - 2, 84);
  d.line('#0f1418', 0.7, cx + 10, 63, cx + 2, 84);
  // Collar tabs: plain, with one brass line.
  d.poly(TAB, cx - 15, 67, cx - 10, 66, cx - 8, 71, cx - 13, 72);
  d.poly(TAB, cx + 15, 67, cx + 10, 66, cx + 8, 71, cx + 13, 72);
  d.line(BRASS, 0.5, cx - 14.5, 69, cx - 9.5, 68.4);
  d.line(BRASS, 0.5, cx + 14.5, 69, cx + 9.5, 68.4);
  // Shoulder boards, each with three small diamond pips.
  d.poly('#2e3842', 8, 73, 24, 66.5, 27, 69, 11, 76.5);
  d.poly('#2e3842', 88, 73, 72, 66.5, 69, 69, 85, 76.5);
  for (let i = 0; i < 3; i++) {
    d.diamond(13 + i * 4.4, 72.8 - i * 1.8, 1.3, SILVER);
    d.diamond(83 - i * 4.4, 72.8 - i * 1.8, 1.3, SILVER);
  }
  // A short ribbon bar, two rows, muted. A long career, not a showy one.
  const rib = ['#5d6f5a', '#6e3a34', '#3e5670', '#8a7a4a', '#4a4a5e', '#6a5a48'];
  for (let i = 0; i < 6; i++) d.rect(56 + (i % 3) * 4.2, 76 + Math.floor(i / 3) * 2.6, 4, 2.2, rib[i]!);
  // Committed: the headset goes on and stays on. A thin band, a boom to the mouth.
  if (mood === 'committed' || mood === 'total') d.rect(65, 79, 4, 1.4, '#3a434b');
}

function head(d: Pen, L: Look, mood: WhitcombeMood, f: number, talking: boolean): void {
  const cx = 48;
  // Neck, a little lined.
  d.poly(L.shade, cx - 7, 52, cx + 7, 52, cx + 7.5, 65, cx, 67, cx - 7.5, 65);
  // A lean, long face: high cheekbones, a narrow jaw. Not the Commander's round one.
  d.poly(L.skin, cx - 14, 26, cx - 14.5, 40, cx - 12.5, 49, cx - 7, 57, cx - 2, 60, cx + 2, 60, cx + 7, 57, cx + 12.5, 49, cx + 14.5, 40, cx + 14, 26, cx + 9, 17, cx - 9, 17);
  // Ears, set back, close to the head.
  d.blob(cx - 14.6, 39, 2.4, 4.6, L.shade);
  d.blob(cx + 14.6, 39, 2.4, 4.6, L.shade);
  // The light: the far half of the face (his right, our left) in shadow, harder with each mood.
  d.alpha(0.3 + L.hard * 0.6, () =>
    d.poly(L.dark, cx - 14, 26, cx - 14.5, 40, cx - 12.5, 49, cx - 7, 57, cx - 2, 60, cx - 4, 44, cx - 6, 30, cx - 9, 17),
  );
  if (L.rim) d.alpha(0.75, () => d.line(L.rim!, 1, cx + 14, 27, cx + 14.4, 40, cx + 12.4, 49, cx + 7, 56.5));
  // Cheekbone shadows and the hollows under them: age, and a man who does not eat much.
  d.alpha(0.45, () => {
    d.poly(L.shade, cx - 12.5, 43, cx - 7, 46, cx - 9, 51);
    d.poly(L.shade, cx + 12.5, 43, cx + 7, 46, cx + 9, 51);
  });
  // Lines: forehead, crow's feet, the two long ones from nose to mouth.
  d.line(LINE, 0.6, cx - 8, 22.5, cx + 7, 22.2);
  d.line(LINE, 0.6, cx - 6, 24.4, cx + 6, 24.6);
  d.line(LINE, 0.6, cx - 14, 34.5, cx - 12, 35.5);
  d.line(LINE, 0.6, cx - 14, 36.8, cx - 12, 36.8);
  d.line(LINE, 0.6, cx + 14, 34.5, cx + 12, 35.5);
  d.line(LINE, 0.6, cx + 14, 36.8, cx + 12, 36.8);
  d.line(LINE, 0.8, cx - 4, 44, cx - 6.5, 50, cx - 5.5, 53);
  d.line(LINE, 0.8, cx + 4, 44, cx + 6.5, 50, cx + 5.5, 53);

  eyes(d, L, mood, f);
  // Nose: long, straight, lit from his left.
  d.poly(L.shade, cx - 0.6, 33, cx + 2.8, 45, cx + 0.6, 47, cx - 2.4, 46.4);
  d.line('rgba(255,236,220,0.35)', 0.7, cx - 0.3, 34, cx - 1, 44);
  mouth(d, L, mood, f, talking);
  hair(d, L);
  // Reading glasses while he is still reading you: half-rims, low on the nose.
  if (mood === 'assessing') {
    for (const s of [-1, 1]) {
      d.line('#c9ced2', 0.7, cx + s * 2.2, 40.2, cx + s * 4, 42.6, cx + s * 9, 42.6, cx + s * 11, 40.4);
      d.alpha(0.12, () => d.rect(cx + s * 6.5 - 4, 38.4, 8, 4, '#cfe8f4'));
    }
    d.line('#c9ced2', 0.6, cx - 2.2, 40.2, cx, 39.4, cx + 2.2, 40.2);
  }
  // The headset: band over the hair, cup at his ear, a boom to the corner of the mouth.
  if (mood === 'committed' || mood === 'total') {
    d.line('#2b3238', 1.6, cx + 15.5, 36, cx + 14, 19, cx + 4, 12.6, cx - 6, 12.8);
    d.blob(cx + 15.6, 38.6, 2.8, 4, '#2b3238');
    d.line('#2b3238', 0.9, cx + 15, 42, cx + 11, 52, cx + 5.5, 54.5);
    d.blob(cx + 5, 54.6, 1.3, 1.1, '#11161a');
  }
}

function eyes(d: Pen, L: Look, mood: WhitcombeMood, f: number): void {
  const cx = 48;
  const y = 37.5;
  // A slow blink, rarely. He does not need to look away from you.
  const blink = f % 47 === 0;
  // Assessing: eyes lowered to the report in front of him. After that: on you.
  const lookY = mood === 'assessing' ? 0.6 : 0;
  const lookX = mood === 'assessing' ? -0.4 : 0;
  for (const s of [-1, 1]) {
    const x = cx + s * 6.6;
    // Deep sockets.
    d.alpha(0.55, () => d.blob(x, y - 0.4, 4.6, 2.8, L.shade));
    if (blink) {
      d.line('#4a3226', 1, x - 3.4, y, x + 3.4, y);
    } else {
      // Narrow, level eyes under a heavy lid: an assessment, not a glare.
      d.blob(x, y, 3.2, mood === 'total' ? 1.35 : 1.6, '#e2ddd2');
      d.blob(x + lookX, y + lookY * 0.3, 1.25, 1.25, '#5f7a8a');
      d.blob(x + lookX, y + lookY * 0.3, 0.6, 0.6, '#0d1114');
      d.rect(x + lookX + 0.3, y - 0.7, 0.5, 0.5, '#eef6fa');
      d.line('#4a3226', 0.9, x - 3.4, y - 0.6, x, y - 1.7, x + 3.4, y - 0.8);
    }
    // Brows: thin, silver, straight. They lower a hair as he commits, and never more than that.
    const drop = mood === 'assessing' ? 0 : mood === 'engaged' ? 0.5 : mood === 'committed' ? 0.9 : 1.2;
    d.line(BROW, 1.5, x - s * 3.8, y - 4.4 + drop * 0.6, x + s * 4, y - 5 + drop * 0.2);
  }
}

function mouth(d: Pen, L: Look, mood: WhitcombeMood, f: number, talking: boolean): void {
  const cx = 48;
  const y = 52.5;
  const open = talking && f % 3 !== 2 ? (f % 3 === 0 ? 1.4 : 0.8) : 0;
  if (open > 0) d.blob(cx, y + 0.3, 3.6, open, '#3a1c18');
  // A thin, level mouth, the corners set a touch down. No smile, no sneer.
  d.line('#6b4136', 1, cx - 5, y + 0.6, cx - 2, y, cx + 2, y, cx + 5, y + 0.6);
  d.alpha(0.5, () => d.line(L.shade, 0.8, cx - 3, y + 3.2, cx + 3, y + 3.2));
  // Mood barely touches the mouth: by `total` it is a straight line pressed shut between words.
  if (mood === 'total' && open === 0) d.line('#5a332a', 1.1, cx - 4.6, y + 0.2, cx + 4.6, y + 0.2);
}

/** Silver hair, short, combed back from a hard parting on his left, receding at the temples. */
function hair(d: Pen, L: Look): void {
  const cx = 48;
  d.poly(HAIR_SHADE, cx - 14.6, 32, cx - 15, 22, cx - 11, 14, cx - 3, 11, cx + 7, 11.4, cx + 13, 15, cx + 15, 23, cx + 14.6, 31, cx + 13, 24, cx + 10, 19.5, cx - 1, 18.6, cx - 10, 19.6, cx - 13, 24);
  // The top, combed over from the parting.
  d.poly(HAIR, cx - 13.6, 24, cx - 12, 15.4, cx - 5, 11.8, cx + 6, 12, cx + 12.5, 15.6, cx + 14, 23, cx + 11, 18.6, cx + 2, 17.4, cx - 6, 18.6, cx - 9, 18.2, cx - 11.6, 21);
  // The parting: one clean line.
  d.line('#7f8589', 0.7, cx - 7, 12.4, cx - 9.4, 18.4);
  // Comb lines.
  for (let i = 0; i < 4; i++) d.alpha(0.5, () => d.line(HAIR_SHADE, 0.5, cx - 5 + i * 4.2, 12.6, cx - 3 + i * 4.8, 17.6));
  // Short, neat sides, grey at the temple.
  d.poly(HAIR_SHADE, cx - 15, 24, cx - 13.4, 24, cx - 13.6, 33, cx - 15, 34);
  d.poly(HAIR_SHADE, cx + 15, 24, cx + 13.4, 24, cx + 13.6, 33, cx + 15, 34);
  void L;
}

/** The handful of canvas strokes the face is made of. */
class Pen {
  constructor(readonly g: CanvasRenderingContext2D) {}
  rect(x: number, y: number, w: number, h: number, c: string): void {
    this.g.fillStyle = c;
    this.g.fillRect(x, y, w, h);
  }
  blob(x: number, y: number, rx: number, ry: number, c: string): void {
    const { g } = this;
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }
  ring(x: number, y: number, r: number, c: string, w: number): void {
    const { g } = this;
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
  }
  diamond(x: number, y: number, r: number, c: string): void {
    this.poly(c, x, y - r, x + r, y, x, y + r, x - r, y);
  }
  poly(c: string, ...pts: number[]): void {
    const { g } = this;
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
    g.closePath();
    g.fill();
  }
  line(c: string, w: number, ...pts: number[]): void {
    const { g } = this;
    g.strokeStyle = c;
    g.lineWidth = w;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
    g.stroke();
  }
  alpha(a: number, draw: () => void): void {
    const prev = this.g.globalAlpha;
    this.g.globalAlpha = prev * a;
    draw();
    this.g.globalAlpha = prev;
  }
}
