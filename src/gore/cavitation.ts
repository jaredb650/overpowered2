/**
 * Temporary cavitation: a fast rifle round swells the skin round where it went in for a moment, as the temporary cavity
 * does in ballistic gel, and lets it fall back with a small wobble. Small at 1x (a swell seen in slow motion); the
 * Settings slider takes it to a balloon at 10x (owner, 2026-12-02).
 *
 * The CPU side is here and pure: which rounds do it and how hard, how big a swell that is, and its shape in time. The body
 * keeps a few pulses in spare texels after its bone matrices (`Character.cavitate`), writes each pulse's height from
 * `cavityEnvelope` on the world clock as it is drawn, and the skin shader pushes the skin out along its normal: a bump
 * round the entry, and the part struck ballooning round the round's path so its outline grows from the shooter's own eye
 * (`CAVITY_VERTEX` in characters/anatomy/glsl.ts, mirrored by `cavityPush`). Docs: docs/notes/wounds.md, "Temporary
 * cavitation".
 */
import { DevFlags } from '../core/devflags';

export const CavitationTuning = {
  /**
   * The one number to tune: the Cavitation slider, 1 to 10 (0 off; `?cavitation=<n>` sets it at load). The height goes as
   * `strength ^ curve`, so 1x is small but seen and 10x is extreme without 5x already being most of the way there.
   */
  strength: DevFlags.cavitation,
  /** The slider's curve: 0.82 makes 5x 3.7 times 1x and 10x 6.6 times. */
  curve: 0.82,
  /**
   * Metres the skin stands out at its peak for a plain rifle round (`CAVITY` 1), on a 1.85 m body, at strength 1: the
   * Awl's is 4.5 cm, 17 cm at 5x and 30 cm at 10x (owner, 2026-12-02: 1x small but seen in slow motion, 5x the outline
   * plainly widening round the hit, 10x the Awl's trunk a yoga ball). It was 1 cm, pushed only along the skin straight at
   * the shooter, and even 10x read as "quite subtle" in play.
   */
  height: 0.022,
  /**
   * Metres: the swell's width (the 1/e radius of its bell) for a plain rifle round (`CAVITY` 1); it grows as `k^1.5`, so the
   * Awl (1.6) is 0.10 m. Real rifle cavities are grapefruit to watermelon sized (owner, 2026-12-02): the visible swell is
   * about 12 cm across for a rifle, 25 to 30 cm for the Awl.
   */
  radius: 0.05,
  /** Smallest 1/e radius (metres) any round gets, so pistol and SMG rounds stay a few cm wide, not nothing. */
  minRadius: 0.015,
  /**
   * Seconds of world time from the hit to the peak. The whole swell is slower than a real one (a few ms in gel) on purpose:
   * at 25 ms to the peak and 30 ms to fall it was over before the muzzle flash, the hit marker and the blood burst cleared,
   * and nobody saw it in play even at 5x (owner's playtest, 2026-12-02).
   */
  rise: 0.04,
  /** Seconds over which the collapse and wobble die away (time constant). */
  decay: 0.12,
  /** Seconds a wobble takes: the skin falls back past rest once, then rises a little once more. */
  period: 0.42,
  /** Seconds of world time after which the pulse is gone and its slot free. */
  life: 0.5,
  /**
   * How far round the round's path the part struck balloons: its girth (`cavityGirth`) is this times the radius of the
   * struck bone's hit capsule, or the bump's width if that is wider. The balloon pushes most at girth / sqrt(2) from the
   * path and fades out past two girths, so 2.2 moves the whole outline of a trunk seen along the path.
   */
  girth: 2.2,
  /**
   * The balloon's peak push (metres, straight away from the path) as a share of the swell's height. At 1 the edge of a
   * trunk hit square on moves out about 0.8 of the height on each side: the Awl's 3.7 cm at 1x, 14 cm at 5x, 22 cm at 10x
   * (held by `foldCap`); the Harrow's 1.8, 7 and 12 cm.
   */
  balloon: 1,
  /** Most the balloon may push, in girths: past about 0.96 the skin folds over itself where the push falls away (less, with the bump and the fade on it). */
  foldCap: 0.75,
  /** In girths squared: the balloon fades out from half this to this, and is nothing past it (2 girths). */
  girthCut: 4,
  /**
   * Metres (on a 1.85 m body) over which the swell fades out round the base of the neck on a body shot, so the head keeps
   * still under its helmet. A fade in space, not by skin weight: held by its bones' weights, the shoulders beside a still
   * neck stood up in two thin fins at 10x.
   */
  headFade: 0.12,
  /** The bump at the entry (along the skin's normal, toward the shooter) as a share of the height. */
  bump: 0.5,
  /** Most the bump may stand out, in widths: much over 1 and it reads as a spike. */
  bumpCap: 0.6,
  /** Most the bump tilts the skin's normal for the light (the length added to a unit normal, 0.6 is about 30 degrees). */
  maxTilt: 0.6,
  /**
   * How much slower a head swelling to burst runs than a body's swell: its whole timeline (the rise to the peak, the
   * fall, its life) and the wait until it bursts are stretched by this (owner's playtest, 2026-12-03: "it happens too
   * fast, maybe slow it down like 25%"). A body's swell keeps `rise` and `life`.
   */
  headSlow: 1.25,
  /**
   * A head a cavitating round bursts (gore/index.ts `burstHead`): it stays on for this many seconds of world time (slow
   * motion stretches it), ballooning, and bursts at the swell's peak (`rise` times `headSlow`, 50 ms). Everything else of
   * the kill (score, hit marker, sounds) is on the hit frame; only the burst waits. With the 25 ms hit-stop that is about
   * 75 ms at full speed. It was 40 ms.
   */
  headBeat: 0.05,
  /** Ballistic Pasted kills. World seconds to expose the wound and to release the pieces. */
  pasteRupture: 0.062,
  pasteBeat: 0.104,
  /**
   * The torn ring on a head swelling to burst (`headRingRadius`, `Character.tearHead`): a hole opens in the skin where the
   * round went in, on the shooter's side, and its torn, bloody rim races outward as the head swells, so the burst reads as
   * the skin giving way. Its radius in head hit radii: this much on the hit frame (a big exit-sized hole at once)...
   */
  ringFrom: 0.25,
  /** ...and this much at the burst, easing out (fast at first): about three quarters of the face. */
  ringTo: 0.75,
  /** How far it opens (`OpenDepth`): the skin goes and the meat under it shows, wet and red. */
  ringDepth: 1,
  /**
   * The cavity weight (`CAVITY` units) a head burst swells with when what burst it has none of its own: melee, a blast, a
   * call-in, fire, a stake or harpoon, a shotgun's pellets (their volley bursts the head as one), anything not in `CAVITY`.
   * The Awl's, so it reads (owner, 2026-12-03: "set the headshot cavitation to happen on every bursting headshot").
   */
  headBurstK: 1.6,
  /** The head's balloon push as a share of the round's swell height: the Awl at 1x grows the head about 1.45 times. */
  headSwell: 1.1,
  /** The head's balloon girth, in head hit radii: 2 swells the whole skull nearly evenly. */
  headGirth: 2,
  /** How far the head's swell reaches along the round's path, in head hit radii: through the whole skull. */
  headReach: 2.5,
  /** Metres: a head swell pushing less than this at its peak is not worth the wait, and the head bursts at once. */
  headMin: 0.01,
  /** Metres the head's swell fades in over round the base of the neck (on a 1.85 m body), so the shoulders stay. */
  neckFade: 0.08,
  /** Metres (on a 1.85 m body): pellets of one blast landing nearer than this to a swell's middle join it. */
  pelletReach: 0.3,
  /** A blast's swell is this many times as wide as its pellets' spread round their middle, if that is wider than its own. */
  pelletSpread: 1.2,
  /**
   * Shotguns' swells (every pellet gun's blast and the slugs, `SHOTGUNS`) are this many times as big, high and wide, as
   * the rest of the table gives (owner, 2026-12-03: they gib more often than they swell, so a swell they do make must be
   * seen). The cavity weight goes up by this to the 2/3 (size goes as weight^1.5). The fold cap still holds the push.
   */
  shotgunBoost: 1.5,
  /** Metres along the round's path, into the body, over which skin swells: the far side of a limb or a trunk too. */
  reach: 0.3,
  /** How much of the entry's swell the far side (exit) gets. */
  exitShare: 0.5,
};

/**
 * How hard each round swells the skin, by weapon id (`DamageInfo.source`, `type: 'bullet'`): 1 is a plain rifle round.
 * The rule (owner, 2026-12-03): anything that pierces skin at supersonic or near-supersonic speed. Rifles and the sniper
 * rifles, the Awl biggest; pistol and SMG rounds a trace; shotgun slugs one heavy round; pellets in `PELLET_CAVITY`.
 * Anything not listed none at all: melee, blasts, fire, slow projectiles (stakes, the harpoon), the Lance's beam.
 */
export const CAVITY: Readonly<Record<string, number>> = {
  // Rifles on key 1.
  harrow: 1,
  shear: 0.85,
  flail: 0.9,
  gimlet: 0.8,
  bodkin: 0.35,
  // Snipers on key 4: the Awl's is the biggest swell of any rifle round (a Mattock slug, with the shotguns' boost, is bigger).
  awl: 1.6,
  // The Furrow's heavier round: a body shot that kills where the Awl wants the head.
  furrow: 1.9,
  sabot: 1.3,
  // The AUGER's 20 mm shot: bigger than the Awl's, under the Mattock slug's 2.6 (docs/proposals/auger.md 2.3).
  auger: 1.9,
  // Key 8's machine guns.
  piledriver: 1.8,
  metalstorm: 0.6,
  // Shotgun slugs (`type: 'bullet'` only on a slug load: pellets are `PELLET_CAVITY`): one heavy, slow, wide round.
  // The Mattock's slug: the biggest swell in the game (owner, 2026-12-04: one giant cavity through a line of men), 2.6 with
  // the shotguns' boost against the Awl's 1.6.
  mattock: 2,
  billhook: 1.2,
  // Pistol and SMG rounds: barely there.
  ultramag: 0.4,
  judge: 0.35,
  smg: 0.2,
  rivet: 0.2,
  sprig: 0.2,
  autoraffica: 0.15,
  tacker: 0.16,
  // The Trommel's 7.62 mm on key 8 (its burst's fragments strike with no bone and swell nothing).
  buzzsaw: 1.3,
  // Allies' guns (allies/data.ts; their shotgun's pellets are each a round, in `PELLET_CAVITY`).
  ally_rifle: 1,
  ally_carbine: 0.8,
  ally_mg: 1.1,
  ally_sniper: 1.4,
  ally_pistol: 0.3,
  ally_recruit: 0.8,
  // Mounted and called-in guns that fire plain rounds (no shell that bursts).
  door_gun: 1.8,
  emplacement: 1.3,
  jackal_hmg: 1.3,
  jackal_auto_turret: 1,
  fob_defense: 1,
  sentry: 0.8,
  deadeye_pierce: 1.6,
  // A scrambled man's gun turned on his own side (contracts/scramble.ts).
  scramble_pistol: 0.4,
  scramble_berserk: 0.8,
  // The Distraint Frame's kinetic guns.
  frame_rotary: 1,
  frame_shoulder_gatling_ap: 1.2,
  frame_pointdef: 1.3,
  frame_vulcan30_ap: 2,
  frame_rail: 2,
};

/**
 * How hard one pellet (`type: 'pellet'`) swells the skin at point blank, by weapon id: the pellets of one blast that land on one
 * body are added together (`mergePellets`), so a blast's whole load is about a rifle round's (pump 6 x 0.2, Thresher
 * 4 x 0.26, Deuce 8 x 0.15 a barrel, Billhook 6 x 0.19) and the Mattock's 13 a heavy round's (13 x 0.13). The weight falls
 * with range (`pelletWeight`). Slugs are one round, in `CAVITY`. Fragments (the Raufoss's, flak) are small.
 */
export const PELLET_CAVITY: Readonly<Record<string, number>> = {
  shotgun: 0.2,
  thresher: 0.26,
  deuce: 0.15,
  billhook: 0.19,
  mattock: 0.13,
  // An ally's shotgun (each pellet arrives as its own round) and the Frame's.
  ally_shotgun: 0.15,
  frame_shotgun: 0.25,
  // Fragments and darts: supersonic, small, many (the Raufoss's, flak, a rocket's airburst, the Quiver's flechettes).
  sabot: 0.08,
  autocannon: 0.06,
  rocket: 0.06,
  quiver_flechette: 0.08,
  // The claymore mine's steel balls, and what a mine sends up through a boot.
  satchel_claymore: 0.09,
  satchel_mine: 0.1,
  frame_vulcan30_flak: 0.06,
};

/** What an ammo load does to the swell: hollow points open up, +P is faster, AP and flechettes go through with less. */
export const LOAD_CAVITY: Readonly<Record<string, number>> = {
  hp: 1.2,
  plusP: 1.1,
  ap: 0.9,
  api: 0.95,
  // A shotgun flechette load: 3.5 darts for every pellet, each a thin dart.
  flechette: 0.3,
  // Dragon's breath: burning magnesium, slower and lighter than lead.
  dragon: 0.5,
  // Blunt and none: they never reach here (no wound), but say so.
  rubber: 0,
  flash: 0,
};

/** The shotguns (`CavitationTuning.shotgunBoost`): their pellets, and the slugs of those that fire one as a round. */
export const SHOTGUNS: ReadonlySet<string> = new Set(['shotgun', 'thresher', 'deuce', 'billhook', 'mattock', 'ally_shotgun', 'frame_shotgun']);

/** What a shotgun's cavity weight is multiplied by: size goes as weight^1.5, so this makes it `shotgunBoost` times as big. */
export function shotgunWeight(): number {
  return CavitationTuning.shotgunBoost ** (2 / 3);
}

/** How hard this hit swells the skin, 0 for none: bullets and pellets that pierce skin fast. `strength` is not in it. */
export function cavityOf(type: string, source: string, load?: string): number {
  let k = type === 'bullet' ? CAVITY[source] ?? 0 : type === 'pellet' ? PELLET_CAVITY[source] ?? 0 : 0;
  if (k > 0 && SHOTGUNS.has(source)) k *= shotgunWeight();
  return k > 0 && load !== undefined ? k * (LOAD_CAVITY[load] ?? 1) : k;
}

/** Direct shell strikes arrive as bullets. Their splash, like all other explosions, has no shot path. */
export function pasteCavity(type: string, source: string, load?: string): number {
  if (type !== 'bullet' && type !== 'pellet') return 0;
  const weight = cavityOf(type, source, load);
  if (weight > 0) return weight;
  const shell = source === 'autocannon' || source === 'howitzer' || source === 'cannon';
  const base = type === 'pellet' ? 0.1 : shell ? 2.5 : 1;
  return base * (load ? LOAD_CAVITY[load] ?? 1 : 1);
}

/** The three skin shader slots. Each front starts deeper, peaks later and grows wider.
 * Distances along the shot are fractions of the measured wound channel. */
export const PASTE_FRONTS = [
  { at: 0,     along: 0,    reach: 0.72, height: 0.068, girth: 0.175, width: 0.065, slow: 0.75 },
  { at: 0.020, along: 0.39, reach: 0.87, height: 0.095, girth: 0.225, width: 0.082, slow: 0.90 },
  { at: 0.042, along: 0.85, reach: 0.62, height: 0.125, girth: 0.255, width: 0.098, slow: 0.95 },
] as const;

/**
 * The cavity weight a head burst swells with (`headBurstSwell`): a round's own (`CAVITY`, with its load) when it has one,
 * else `CavitationTuning.headBurstK`. Every head burst swells; only bodies keep to fast rounds that pierce skin.
 */
export function headBurstCavity(type: string, source: string, load?: string): number {
  const k = type === 'bullet' ? cavityOf(type, source, load) : 0;
  return k > 0 ? k : CavitationTuning.headBurstK;
}

/**
 * One pellet's share of a blast's swell from its range (0 point blank, 1 at the far end of the pellet rules, as
 * `WoundPlanner.pellet` measures it): full up close, a quarter at range, falling evenly in between (owner, 2026-12-03:
 * it fell as the square root, so half of it was gone a quarter of the way out).
 */
export function pelletWeight(k: number, range: number): number {
  return k * (1 - 0.75 * Math.min(1, Math.max(0, range)));
}

/** One pellet that landed, in world space: where, which way, its weight (`pelletWeight`) and the bone it struck. */
export interface PelletHit {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  w: number;
  bone: number;
}

/** A blast's swell on one body: the weighted middle of its pellets, their mean way in, the weight, how widely spread. */
export interface PelletSwell {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  /** The summed weight, as a round's cavity (`CAVITY` units), at most `PELLET_MAX`. */
  k: number;
  /** Metres: the weighted spread of its pellets round the middle (root mean square). */
  spread: number;
  /** The bone of its heaviest pellet. */
  bone: number;
  /** How many pellets it holds. */
  n: number;
  /** The heaviest pellet's weight, to pick the bone. */
  top: number;
}

/**
 * Most a blast's swell may be: a point-blank Mattock or a Deuce's two barrels is among the biggest, over the Awl. It was 2
 * before the shotguns' boost and goes up with it, so the biggest blast grows by `shotgunBoost` too.
 */
export const PELLET_MAX = 2 * CavitationTuning.shotgunBoost ** (2 / 3);
/** At most this many swells a blast puts on one body. */
export const PELLET_SWELLS = 2;

/**
 * Merges the pellets of one blast on one body into at most `PELLET_SWELLS` swells (`out`, which must hold that many),
 * so they neither fill a body's few pulse slots with crumbs nor push the big one out. Heaviest first, a pellet joins the
 * swell whose middle is within `reach` metres, or starts one; past two, a swell's weight goes to the nearer of the two
 * heaviest (where it landed does not move them), and a second swell under a quarter of the first's weight joins the first
 * the same way. Returns how many.
 */
export function mergePellets(hits: readonly PelletHit[], count: number, reach: number, out: PelletSwell[]): number {
  order.length = 0;
  for (let i = 0; i < count; i++) if (hits[i]!.w > 0) order.push(i);
  order.sort((a, b) => hits[b]!.w - hits[a]!.w);
  let n = 0;
  for (const i of order) {
    const h = hits[i]!;
    let best = -1, bestD = reach * reach;
    for (let c = 0; c < n; c++) {
      const s = work[c]!;
      const dx = h.x - s.x / s.k, dy = h.y - s.y / s.k, dz = h.z - s.z / s.k;
      const d = dx * dx + dy * dy + dz * dz;
      if (d <= bestD) { bestD = d; best = c; }
    }
    if (best < 0 && n < work.length) {
      best = n++;
      const s = work[best]!;
      s.x = s.y = s.z = s.dx = s.dy = s.dz = s.k = s.spread = s.n = s.top = 0;
      s.bone = h.bone;
    } else if (best < 0) {
      // More separate clusters than the work space: the nearest takes it.
      best = nearest(work, n, h.x, h.y, h.z, -1);
    }
    const s = work[best]!;
    s.x += h.x * h.w; s.y += h.y * h.w; s.z += h.z * h.w;
    s.dx += h.dx * h.w; s.dy += h.dy * h.w; s.dz += h.dz * h.w;
    // Sum of weighted squared offsets from the origin; turned into a spread round the middle below.
    s.spread += (h.x * h.x + h.y * h.y + h.z * h.z) * h.w;
    s.k += h.w;
    s.n++;
    if (h.w > s.top) { s.top = h.w; s.bone = h.bone; }
  }
  // Heaviest first; the rest fold their weight into the nearer of the two heaviest.
  for (let a = 1; a < n; a++) for (let b = a; b > 0 && work[b]!.k > work[b - 1]!.k; b--) [work[b], work[b - 1]] = [work[b - 1]!, work[b]!];
  let kept = Math.min(n, PELLET_SWELLS);
  if (kept === 2 && work[1]!.k < work[0]!.k * 0.25) kept = 1;
  for (let c = kept; c < n; c++) {
    const s = work[c]!;
    const into = work[nearest(work, kept, s.x / s.k, s.y / s.k, s.z / s.k, -1)]!;
    // Its weight, at the heavier one's middle: the bulge stays where most of the blast landed.
    const scale = s.k / into.k;
    into.x += into.x * scale; into.y += into.y * scale; into.z += into.z * scale;
    into.dx += s.dx; into.dy += s.dy; into.dz += s.dz;
    into.spread += into.spread * scale;
    into.k += s.k;
    into.n += s.n;
  }
  for (let c = 0; c < kept; c++) {
    const s = work[c]!;
    const o = out[c]!;
    o.x = s.x / s.k; o.y = s.y / s.k; o.z = s.z / s.k;
    const dl = Math.hypot(s.dx, s.dy, s.dz) || 1;
    o.dx = s.dx / dl; o.dy = s.dy / dl; o.dz = s.dz / dl;
    o.spread = Math.sqrt(Math.max(0, s.spread / s.k - (o.x * o.x + o.y * o.y + o.z * o.z)));
    o.k = Math.min(PELLET_MAX, s.k);
    o.bone = s.bone;
    o.n = s.n;
    o.top = s.top;
  }
  return kept;
}

function nearest(list: readonly PelletSwell[], n: number, x: number, y: number, z: number, skip: number): number {
  let best = 0, bestD = Infinity;
  for (let c = 0; c < n; c++) {
    if (c === skip) continue;
    const s = list[c]!;
    const dx = x - s.x / s.k, dy = y - s.y / s.k, dz = z - s.z / s.k;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

const order: number[] = [];
/** Work space: a blast's clusters before they are folded to two. Sixteen covers a Deuce's two barrels on one body. */
const work: PelletSwell[] = Array.from({ length: 16 }, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, k: 0, spread: 0, bone: 0, n: 0, top: 0 }));

/** A swell's peak height and width in metres, for a round of `k` on a body of `size` (its height over 1.85 m, to the 0.7). */
export function cavitySize(k: number, size: number, out: { height: number; radius: number }): { height: number; radius: number } {
  const t = CavitationTuning;
  const k15 = k * Math.sqrt(k);
  out.height = t.strength > 0 ? t.height * k15 * t.strength ** t.curve * size : 0;
  out.radius = Math.max(t.minRadius, t.radius * k15) * size;
  return out;
}

/**
 * What keeps still while a body swells (`CharacterInstance.cavitate`): on a body shot the head (its helmet is rigid), on
 * a head swell the body below the neck; 'torso' restricts the push to trunk skin weights for a Pasted kill.
 */
export type CavityHold = 'head' | 'body' | 'torso' | 'none';

/** What a head burst's swell is, in metres (`headBurstSwell`). */
export interface HeadSwell {
  /** The swell's height at its peak (the balloon's push). */
  height: number;
  /** The bump's width (its 1/e radius). */
  width: number;
  /** The balloon's girth. */
  girth: number;
  /** How far along the round's path it reaches. */
  reach: number;
}

/**
 * The swell a round of cavity `k` gives a head it bursts, on a body of `size` (as `cavitySize`) whose head's hit radius is
 * `headRadius` (metres, the rig's own size): null when the slider is off or it would push under `headMin`, and then the
 * head bursts at once as it always did.
 */
export function headBurstSwell(k: number, size: number, headRadius: number, out: HeadSwell): HeadSwell | null {
  const c = CavitationTuning;
  if (k <= 0 || c.strength <= 0 || headRadius <= 0) return null;
  const s = cavitySize(k, size, _size);
  out.girth = headRadius * c.headGirth;
  out.height = Math.min(s.height * c.headSwell, c.foldCap * out.girth);
  out.width = s.radius;
  out.reach = headRadius * c.headReach;
  return out.height >= c.headMin ? out : null;
}

const _size = { height: 0, radius: 0 };

/**
 * The torn ring's radius in metres (bind space) `t` seconds of world time after the round that bursts a head went in, on
 * a head of hit radius `headRadius`: `ringFrom` head radii at once, easing out to `ringTo` by the burst (`headBeat`), and
 * held there. Fast at first: half of its growth is in the first 30 % of the beat.
 */
export function headRingRadius(t: number, headRadius: number): number {
  const c = CavitationTuning;
  const u = Math.min(1, Math.max(0, t / c.headBeat));
  const e = 1 - (1 - u) * (1 - u);
  return headRadius * (c.ringFrom + (c.ringTo - c.ringFrom) * e);
}

/** The balloon's girth in metres (see `CavitationTuning.girth`): `capRadius` is the struck bone's hit capsule radius, 0 for none. */
export function cavityGirth(radius: number, capRadius: number): number {
  return Math.max(radius, CavitationTuning.girth * capRadius);
}

type V3 = readonly [number, number, number];

/** World seconds. The local fold lasts across a 30 Hz frame. Only the visual
 * rebound runs late, catching the old wave again at 132 ms. */
const PRESS_END = 0.043;
export const RELEASE_PEAK = 0.067;
export const CONTACT_END = 0.132;

function ease(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Keep even a small contact wide enough to catch several vertices. The
 * compressed patch is independent of the broad swell that follows it. */
export function contactRadius(width: number, scale: number, t: number): number {
  return Math.min(0.143 * scale, 0.078 * scale + width * 0.68) * (0.91 + 0.19 * ease(0, 0.028, t));
}

/** Sample a missed crest on a sparse draw. Keep the clock, expiry and
 * next events at their actual times. A body first drawn well after the
 * contact must not play a belated indentation. */
export function contactSampleTime(t: number, previous: number): number {
  if (previous < 0) return t > 0.027 && t <= 0.060 ? 0.017 : t;
  if (previous < RELEASE_PEAK && t >= RELEASE_PEAK && t - previous > 0.025 && t <= 0.115) return RELEASE_PEAK;
  return t;
}

/** Signed displacement in metres. A small hit can still pull in a sleeve.
 * The bound on depth / radius also limits lateral strain where it gathers. */
export function contactHeight(t: number, height: number, radius: number): number {
  if (t < 0 || height <= 0 || radius <= 0) return 0;
  if (t < PRESS_END) {
    const depth = Math.min(radius * 0.39, Math.sqrt(height * radius) * 0.93);
    return -depth * (0.86 + 0.14 * ease(0, 0.017, t)) * (1 - ease(0.022, PRESS_END, t));
  }
  if (t < RELEASE_PEAK) return height * ease(PRESS_END, RELEASE_PEAK, t);
  const lag = (RELEASE_PEAK - CavitationTuning.rise) * (1 - ease(RELEASE_PEAK, CONTACT_END, t));
  return height * cavityEnvelope(t - lag);
}

/**
 * Where one pulse moves the skin at bind-space point `p` with normal `nrm`, written to `out` (metres, bind space), as the
 * shader does (`op2Cavity` in characters/anatomy/glsl.ts; keep the two the same). `point`: where the round went in;
 * `path`: its way in, as long as the swell reaches; `height` the pulse's height now; `still` and `fade`: the bind-space
 * height round which it fades, and half that fade: over 0 the head keeps still above it, under 0 the body below it, 0 none.
 * With zero fade, a still height of -1 uses only the vertex's combined hips, spine and chest weights.
 * Plate in the skin moves with it. A positive `pressRadius` with negative
 * displacement denotes a local indentation before release, not the late wobble.
 */
export function cavityPush(
  p: V3, nrm: V3, point: V3, path: V3, width: number, girth: number, height: number, still = 0, fade = 0,
  out: [number, number, number] = [0, 0, 0], pressRadius = 0, torsoWeight = 1,
): [number, number, number] {
  const c = CavitationTuning;
  const clamp = (x: number, a: number): number => Math.min(a, Math.max(-a, x));
  out[0] = out[1] = out[2] = 0;
  girth = Math.max(girth, width);
  const reach = Math.max(Math.hypot(path[0], path[1], path[2]), 1e-4);
  const ax = path[0] / reach, ay = path[1] / reach, az = path[2] / reach;
  const dx = p[0] - point[0], dy = p[1] - point[1], dz = p[2] - point[2];
  const along = dx * ax + dy * ay + dz * az;
  const ox = dx - ax * along, oy = dy - ay * along, oz = dz - az * along;
  const rr = ox * ox + oy * oy + oz * oz;
  const moves = still === -1 && fade === 0 ? torsoWeight : fade > 0 ? 1 - ease(still - fade, still + fade, p[1]) : fade < 0 ? ease(still + fade, still - fade, p[1]) : 1;
  if (pressRadius > 0 && height < 0) {
    const u = rr / (pressRadius * pressRadius);
    const side = Math.abs(along) / pressRadius;
    if (u >= 4 || side >= 1.1) return out;
    const field = -height * moves * Math.exp(-1.25 * u) * (1 - ease(3, 4, u)) * (1 - ease(0.24, 1.1, side));
    const cup = (1 - 1.6 * u) * field;
    const gather = -1.17 * field / pressRadius;
    out[0] = ax * cup + ox * gather;
    out[1] = ay * cup + oy * gather;
    out[2] = az * cup + oz * gather;
    return out;
  }
  const r2 = rr / (width * width);
  const s2 = rr / (girth * girth);
  if ((r2 > 9 && s2 > c.girthCut) || along > reach) return out;
  const deep = (1 - ease(reach * 0.75, reach, along)) * (1 + (c.exitShare - 1) * Math.min(1, Math.max(0, along / reach)));
  const h = moves * clamp(height * c.bump, c.bumpCap * width) * ease(-width, 0, along) * deep * Math.exp(-r2);
  const amp = clamp(height * c.balloon, c.foldCap * girth) * ease(-girth, 0, along) * deep;
  const k = (amp / (BALLOON_PEAK * girth)) * Math.exp(-s2) * (1 - ease(c.girthCut * 0.5, c.girthCut, s2)) * moves;
  out[0] = nrm[0] * h + ox * k;
  out[1] = nrm[1] * h + oy * k;
  out[2] = nrm[2] * h + oz * k;
  return out;
}

/** x e^(-x^2/g^2) is greatest at x = g / sqrt(2), where it is this times g. The shader has the same number. */
export const BALLOON_PEAK = Math.SQRT1_2 * Math.exp(-0.5);

/**
 * The swell's height over time, as a share of its peak: 0 before the hit, up to 1 at `rise` (easing into the peak), then
 * a damped fall that dips a little below rest (about a sixth, at about 250 ms) and comes back up a little, and 0 from `life` on. The fall is
 * a damped spring let go at rest from full stretch (the cavity stands still at its widest), so it leaves the peak flat and
 * holds it: over half height for about 100 ms (six frames at 60 fps), most of it after the muzzle flash is gone.
 */
export function cavityEnvelope(t: number): number {
  const c = CavitationTuning;
  if (t <= 0 || t >= c.life) return 0;
  if (t < c.rise) {
    const u = 1 - t / c.rise;
    return 1 - u * u;
  }
  const u = t - c.rise;
  const fadeFrom = c.life * 0.75;
  const fade = t > fadeFrom ? 1 - (t - fadeFrom) / (c.life - fadeFrom) : 1;
  const w = (2 * Math.PI) / c.period;
  return Math.exp(-u / c.decay) * (Math.cos(w * u) + Math.sin(w * u) / (w * c.decay)) * fade;
}
