import { Quaternion, Vector3 } from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { Physics } from '../physics/Physics';
import type { FxCore } from './core';
import { Inventory, LiquidFlights } from './liquidFlight';
import { RimFilm } from './rimFilm';
import { FixedSurface } from './stains';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const eye = v(1, 1, 1.5);

async function stage() {
  const physics = await Physics.create();
  onTestFinished(() => physics.world.free());
  const support = new FixedSurface(), half = v(0.25, 0.0625, 0.25);
  const shelf = physics.addStaticBox(v(0, 0.9375, 0), half, null, 'metal');
  const floor = physics.addStaticBox(v(0, 0.125), v(2, 0.125, 2), null, 'concrete');
  physics.step(1 / 60);
  support.hold(shelf);
  const bed = { edge: v(0, half.y, half.z), outward: v(0, 0, 1) };
  const dose = { bed }, source = { support, half, dose };
  const film = new RimFilm();
  film.hold(source);
  const head = v(0, 0.94, 0.285);
  const bead = (age = 0.08, size = 0.11) => film.fit(dose, head, age, size);
  const rows: Vector3[] = [];
  const bloodHose = { filmPair(a: Vector3, b: Vector3) { rows.push(a.clone().lerp(b, 0.5)); } };
  const stock = new Inventory();
  const events: unknown[] = [];
  let rays = 0;
  const flights = new LiquidFlights({ ctx: { physics }, bloodHose } as unknown as FxCore,
    stock, () => { rays++; return true; }, (_, stain, c, ink, hops, until, who) =>
      events.push([stain.at, stain.position.toArray(), c === floor, ink, hops, until, who === dose]));
  function spill(held: boolean) {
    return flights.spill(0, v(0, 1, 0.268), v(0, -0.14, 0.15), 0.1, 0.46, dose, held ? source : undefined);
  }
  return { physics, bead, shelf, dose, film, head, source, rows, stock, events, flights, spill, rays: () => rays };
}

describe('a sheet leaving a wet edge', () => {
  it('uses this tick’s rigid pose and the original outlet even as the bed drains elsewhere', async () => {
    const f = await stage();
    const q = new Quaternion().setFromAxisAngle(v(1, 0, 0), 0.04);
    const expected = f.dose.bed.edge.clone().add(v(0, 0.003)).applyQuaternion(q).add(v(0.017, 0.9375, 0));
    f.dose.bed.edge.x += 0.11;
    f.dose.bed.outward.negate();
    f.shelf.setRotation(q);
    f.shelf.setTranslation(v(0.017, 0.9375, 0));
    expect(f.bead()).toBe(true);
    const at = f.head.clone();
    f.film.section(at, 0, 0.015, 0.015, 0.2);
    expect(at.equals(f.head)).toBe(true);
    f.film.section(at, 1, 0.015, 0.015, 0.2);
    expect(at.distanceTo(expected)).toBeLessThan(1e-6);
  });

  it.each(['lifetime', 'slot', 'moved', 'under', 'disabled', 'removed'])('never reconnects a freed tail after %s', async why => {
    const f = await stage();
    expect(f.bead()).toBe(true);
    if (why === 'slot') f.source.dose = { ...f.dose };
    if (why === 'disabled') f.shelf.setEnabled(false);
    if (why === 'moved') f.shelf.setTranslation(v(0.1, 0.9375, 0));
    if (why === 'under') f.shelf.setTranslation(v(0, 0.9375, 0.05));
    if (why === 'removed') f.physics.world.removeCollider(f.shelf, false);
    expect(f.bead(why === 'lifetime' ? 0.22 : 0.09)).toBe(false);
    if (why !== 'removed') {
      f.source.dose = f.dose;
      f.shelf.setEnabled(true);
      f.shelf.setTranslation(v(0, 0.9375, 0));
      expect(f.bead(0.1)).toBe(false);
    }
  });

  it('releases small beads earlier and does not widen a pulled neck as the plate comes back', async () => {
    const f = await stage();
    expect(f.bead(0.15, 0.072)).toBe(false);
    f.film.hold(f.source);
    expect(f.bead(0.15, 0.2)).toBe(true);
    const width = () => {
      f.film.section(f.head.clone(), 0, 0.012, 0.012, 0.18);
      return f.film.section(f.head.clone(), 0.62, 0.012, 0.012, 0.18);
    };
    f.shelf.setTranslation(v(0.059, 0.9375, 0));
    expect(f.bead(0.151, 0.2)).toBe(true);
    const thin = width();
    f.shelf.setTranslation(v(0, 0.9375, 0));
    expect(f.bead(0.152, 0.2)).toBe(true);
    expect(width()).toBeLessThanOrEqual(thin);
  });

  it.each([30, 60, 120])('keeps the exact sweep, budget and landing through pressure at %i Hz', async hz => {
    const run = async (held: boolean) => {
      const f = await stage();
      expect(f.spill(held)).toBe(true);
      const tips: Vector3[] = [], ends: Vector3[] = [];
      for (let i = 1; i < hz; ++i) {
        f.rows.length = 0;
        if (i === hz / 10) f.flights.pressure(i / hz, v(0.02, 0.96, 0.29), v(1), 0.24, 0.75);
        const remaining = f.flights.sync(i / hz, eye, true, 13);
        if (!f.rows.length) break;
        expect(remaining).toBe(0);
        expect(f.rows).toHaveLength(13);
        expect(f.flights.ink).toBe(0.1);
        tips.push(f.rows[0]!);
        ends.push(f.rows[12]!);
      }
      expect(f.flights.stats.turned).toBe(1);
      expect(f.events).toHaveLength(1);
      expect(f.stock.lost + f.stock.picked + f.flights.ink).toBe(0);
      return { probes: f.rays(), tips, ends, events: f.events };
    };
    const base = await run(false), neck = await run(true);
    expect(neck.probes).toBe(base.probes);
    expect(neck.tips).toEqual(base.tips);
    expect(neck.ends[0]!.distanceTo(base.ends[0]!)).toBeGreaterThan(0.002);
    expect(neck.ends.slice(hz / 10 - 1)).toEqual(base.ends.slice(hz / 10 - 1));
    expect(neck.events).toEqual(base.events);
  });
});
