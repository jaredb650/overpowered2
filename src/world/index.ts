import type { Ctx, WorldSystem } from '../core/contracts';
import { selectMap } from './map/maps';
import { World } from './World';

export async function createWorld(ctx: Ctx): Promise<WorldSystem> {
  return new World(ctx, await selectMap());
}

export type { World } from './World';
