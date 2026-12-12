import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Physics } from '../physics/Physics';
import { createHeadlessGame, type HeadlessGame } from '../player/testkit/headless';

let glassCollider: unknown = null;
let solidRoofCollider: unknown = null;

function buildWorld(physics: Physics): void {
  // Ground floor at y = 0
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(80, 0.5, 80), null, 'concrete');
  // Breakable horizontal glass skylight at x = 0, y = 4.0..4.12
  glassCollider = physics.addStaticBox(new THREE.Vector3(0, 4.06, 0), new THREE.Vector3(4, 0.06, 4), null, 'glass');
  // Solid concrete roof at x = 30, y = 4.0..4.3
  solidRoofCollider = physics.addStaticBox(new THREE.Vector3(30, 4.15, 0), new THREE.Vector3(4, 0.15, 4), null, 'concrete');
}

describe('fast-fall through breakable glass', () => {
  let game: HeadlessGame;
  let glassIntact = true;
  let glassShatterCount = 0;

  beforeAll(async () => {
    game = await createHeadlessGame(buildWorld);
  });

  function installGlassWorld(physics: Physics) {
    glassIntact = true;
    glassShatterCount = 0;
    if (!glassCollider) {
      glassCollider = physics.addStaticBox(new THREE.Vector3(0, 4.06, 0), new THREE.Vector3(4, 0.06, 4), null, 'glass');
    }
    const objects = {
      isBreakableGlass: (col: unknown) => glassIntact && col !== null && col === glassCollider,
      shatterGlass: (col: unknown, _at: THREE.Vector3, _source: string) => {
        if (!glassIntact || col !== glassCollider) return false;
        glassIntact = false;
        glassShatterCount++;
        physics.world.removeCollider(glassCollider as never, false);
        physics.flushQueries();
        glassCollider = null;
        return true;
      },
    };
    (game.ctx as unknown as { world?: { objects?: unknown } }).world = { objects };
    return objects;
  }

  it('fast-falling (holding C / slamming) shatters breakable glass and falls straight through to the floor below', () => {
    installGlassWorld(game.ctx.physics as unknown as Physics);
    game.input.simulate('slide', false);
    game.player.reset();
    game.player.teleport(new THREE.Vector3(0, 7.5, 0));

    // Trigger slam / fast-fall by pressing C in air above the skylight
    game.input.simulate('slide', true);
    let landedOnGlass = false;
    for (let i = 0; i < 160; i++) {
      game.frame(1 / 120);
      if (game.player.grounded && game.player.position.y > 3.5) landedOnGlass = true;
      if (game.player.grounded && game.player.position.y < 0.5) break;
    }
    game.input.simulate('slide', false);

    expect(glassShatterCount).toBe(1);
    expect(glassIntact).toBe(false);
    expect(landedOnGlass).toBe(false);
    expect(game.player.grounded).toBe(true);
    expect(game.player.position.y).toBeLessThan(0.5);
  });

  it('static non-breakable concrete roof remains solid during a fast-fall', () => {
    installGlassWorld(game.ctx.physics as unknown as Physics);
    expect(solidRoofCollider).not.toBeNull();
    game.input.simulate('slide', false);
    game.player.reset();
    game.player.teleport(new THREE.Vector3(30, 8.0, 0));

    game.input.simulate('slide', true);
    for (let i = 0; i < 120 && !game.player.grounded; i++) game.frame(1 / 120);
    game.input.simulate('slide', false);

    expect(game.player.grounded).toBe(true);
    expect(game.player.position.y).toBeGreaterThan(4.0);
  });

  it('air-assassination targeting sees through breakable glass skylight while concrete blocks it', () => {
    installGlassWorld(game.ctx.physics as unknown as Physics);
    game.player.reset();

    const underGlass = {
      uid: 101,
      alive: true,
      isBoss: false,
      health: 100,
      position: new THREE.Vector3(0, 0, 0),
      center: new THREE.Vector3(0, 1, 0),
    };
    const underConcrete = {
      uid: 102,
      alive: true,
      isBoss: false,
      health: 100,
      position: new THREE.Vector3(30, 0, 0),
      center: new THREE.Vector3(30, 1, 0),
    };
    const list = [underGlass, underConcrete];
    (game.ctx as unknown as { enemies?: unknown }).enemies = {
      query(center: THREE.Vector3, radius: number, out: unknown[]) {
        out.length = 0;
        for (const e of list) if (e.alive && e.center.distanceTo(center) <= radius) out.push(e);
        return out.length;
      },
    };

    // Above the skylight: enemy beneath glass IS targetable
    game.player.teleport(new THREE.Vector3(0, 6.5, 0));
    expect(game.player.dropAssassinateTarget?.uid).toBe(101);

    // Above the concrete roof: enemy beneath solid concrete is NOT targetable
    game.player.teleport(new THREE.Vector3(30, 6.5, 0));
    expect(game.player.dropAssassinateTarget).toBeNull();
  });
});
