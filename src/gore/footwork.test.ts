import { describe, expect, it } from 'vitest';
import { newTemper, temper, type Condition } from './between';
import { Footwork, FootworkTuning, type Ground } from './footwork';

const DT = 1 / 60;
const FRESH: Condition = { hurt: 0, woozy: 0 };
const HURT: Condition = { hurt: 1, woozy: 0 };
const WOOZY: Condition = { hurt: 0, woozy: 1 };
const FLAT: Ground = { floor: () => 0, way: () => 1 };

function man(seed = 5): Footwork {
  const w = new Footwork(seed);
  for (const [i, f] of w.feet.entries()) {
    f.x = f.homeX = i ? -0.13 : 0.13;
    f.z = f.homeZ = i ? -0.1 : 0.1;
  }
  return w;
}

/** A man of standing height pushed at `speed` m/s toward `way`: every frame to `see`, until his legs let him down. */
function push(c: Condition, speed: number, way: number, seconds: number, ground = FLAT, seed = 5, see?: (w: Footwork) => void): Footwork {
  const { gait } = temper(c, newTemper());
  const w = man(seed);
  w.take(0, 0, 0, 0, -1, gait);
  w.shove(Math.sin(way) * speed, Math.cos(way) * speed);
  for (let f = 0; f < seconds * 60 && !w.lost; f++) {
    w.update(DT, gait, 0.7, ground, 0, 0.855, 0.79);
    see?.(w);
  }
  return w;
}

const HEADINGS = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

describe('a step to stay up', () => {
  it('lands where his weight is heading, and holds him there', () => {
    let stepped = 0;
    for (const way of HEADINGS) {
      let up = -1;
      let off = NaN;
      const w = push(FRESH, 0.9, way, 3, FLAT, 5, q => {
        const i = q.feet.findIndex(f => f.air);
        if (up >= 0 && i !== up && Number.isNaN(off)) {
          const f = q.feet[up]!;
          off = Math.hypot(q.x + q.vx / FootworkTuning.tip - f.x, q.z + q.vz / FootworkTuning.tip - f.z);
        }
        up = i;
      });
      expect(w.lost).toBeNull();
      expect(w.steps).toBeLessThanOrEqual(4);
      // Pushed square to the side, his feet are wide enough apart as they are.
      if (w.steps > 0) stepped++;
      if (w.steps > 0) expect(off).toBeLessThan(0.15);
    }
    expect(stepped).toBeGreaterThanOrEqual(10);
  });

  it('is caught by nearly every fresh man, by fewer of the badly wounded and by the fewest of the concussed', () => {
    const caught = (c: Condition) => [0.6, 0.9, 1.2].flatMap(speed => HEADINGS.map((way, i) => push(c, speed, way, 6, FLAT, 5 + 97 * i))).filter(w => !w.lost).length;
    const fresh = caught(FRESH);
    const hurt = caught(HURT);
    const woozy = caught(WOOZY);
    expect(fresh).toBeGreaterThanOrEqual(34);
    expect(hurt).toBeLessThan(fresh * 0.8);
    expect(woozy).toBeLessThanOrEqual(hurt);
    expect(woozy).toBeGreaterThan(4);
  });

  it('never puts a foot down on the other, or moves one that is down', () => {
    for (const c of [FRESH, HURT, WOOZY]) for (const way of HEADINGS) {
      const last = [NaN, NaN, NaN, NaN];
      push(c, 0.8, way, 4, FLAT, 5, w => {
        const [L, R] = w.feet;
        if (!L.air && !R.air) expect(Math.hypot(L.x - R.x, L.z - R.z)).toBeGreaterThan(0.12);
        w.feet.forEach((f, i) => {
          if (!f.air && !Number.isNaN(last[i * 2]!)) expect(Math.hypot(f.x - last[i * 2]!, f.z - last[i * 2 + 1]!)).toBe(0);
          last[i * 2] = f.air ? NaN : f.x;
          last[i * 2 + 1] = f.air ? NaN : f.z;
        });
      });
    }
  });

  it('goes neither over an edge nor into a wall', () => {
    const edge: Ground = { floor: (_, _y, z) => (z < -0.35 ? NaN : 0), way: () => 1 };
    const wall: Ground = { floor: () => 0, way: (_x, z0, _x1, z1) => (z1 < -0.5 ? Math.max(0, (z0 + 0.5) / (z0 - z1)) * 0.999 : 1) };
    for (const speed of [0.4, 0.8, 1.2]) {
      push(FRESH, speed, Math.PI, 3, edge, 5, w => { for (const f of w.feet) if (!f.air) expect(f.z).toBeGreaterThanOrEqual(-0.35); });
      push(FRESH, speed, Math.PI, 3, wall, 5, w => { for (const f of w.feet) expect(f.z).toBeGreaterThan(-0.5); });
    }
  });

  it('is all a concussed man does: he weaves off by himself, and some of them go down', () => {
    const men = Array.from({ length: 40 }, (_, i) => push(WOOZY, 0, 0, 10, FLAT, i * 31));
    const down = men.filter(w => w.lost).length;
    expect(down).toBeGreaterThan(3);
    expect(down).toBeLessThan(30);
    for (const w of men.filter(m => !m.lost)) expect(w.steps).toBeGreaterThan(8);
    expect(push(FRESH, 0, 0, 10).steps).toBe(0);
  });

  it('steps at the speed of a leg, and never leaves one behind in a split', () => {
    for (const c of [FRESH, HURT, WOOZY]) for (const way of HEADINGS) {
      const last = [0.13, 0.1, -0.13, -0.1];
      push(c, 0.9, way, 4, FLAT, 5, w => {
        if (w.lost) return;
        w.feet.forEach((f, i) => {
          expect(Math.hypot(f.x - last[i * 2]!, f.z - last[i * 2 + 1]!) / DT).toBeLessThan(7.5);
          last[i * 2] = f.x;
          last[i * 2 + 1] = f.z;
        });
        expect(Math.hypot(w.feet[0].x - w.feet[1].x, w.feet[0].z - w.feet[1].z)).toBeLessThan(1.35);
      });
    }
  });

  it('fails when the legs cannot hold him, whatever his balance', () => {
    const { gait } = temper(HURT, newTemper());
    const w = man();
    for (const f of w.feet) f.leg = 0.2;
    w.take(0, 0, 0, 0, -1, gait);
    for (let f = 0; f < 120 && !w.lost; f++) w.update(DT, gait, 1, FLAT, 0, 0.855, 0.79);
    expect(w.lost).toBe('sunk');
  });
});
