import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { ModelBuilder } from './modelkit';

it('reuses the flat design without sharing final geometry or changing smooth close-ups', () => {
  const build = vi.fn((b: ModelBuilder) => {
    b.cyl(1, 2, 3, 8, '#ffcc44').glow(new THREE.BoxGeometry(), '#dd0000');
  });
  const cached = ModelBuilder.cached(build);
  function make(smooth = false) {
    const b = new ModelBuilder(smooth);
    cached(b);
    b.box(1, 2, 3, '#121212');
    return [b.solidGeometry()!, b.glowGeometry()!];
  }
  const original = make();
  for (const g of make()) {
    g.attributes.position.setX(0, 100);
    g.dispose();
  }
  const next = make();
  expect(build).toHaveBeenCalledTimes(1);
  next.forEach((g, i) => {
    expect(g.index).toBeNull();
    for (const key of ['position', 'normal', 'color']) {
      expect(g.attributes[key].array).not.toBe(original[i].attributes[key].array);
      expect(g.attributes[key].array).toEqual(original[i].attributes[key].array);
    }
  });
  expect(make(true)[0].index).not.toBeNull();
  expect(build).toHaveBeenCalledTimes(2);
});
