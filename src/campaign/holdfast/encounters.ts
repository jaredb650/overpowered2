import { Box3, Vector3 } from 'three';

function district(tags: string[], x0: number, z0: number, x1: number, z1: number) {
  return { tags, bounds: new Box3(new Vector3(x0, -8, z0), new Vector3(x1, 26, z1)) };
}

// Only gate-critical infantry. Allow for a fall from a demolished roof and
// for vehicle crews spilling out in the apron instead of on Salt Street.
export const PORT_FIGHTS: Readonly<Record<string, ReturnType<typeof district>>> = {
  landing: district(['shacks', 'sniper'], 26, 52, 128, 106),
  wall: district(['wallGun.west', 'wallGun.east'], 28, 40, 112, 56),
  market: district(['lanes', 'roof.west', 'roof.east', 'roof.north'], 29, 10, 118, 48),
  stacks: district(['stacks.aisle', 'stacks.sniperA', 'stacks.sniperB'], 42, -55, 98, 10),
  foreclosure: district(['back.aisle', 'back.men', 'back.crew'], 6, -60, 152, 49),
};

export const portBounds = new Map(Object.values(PORT_FIGHTS).flatMap(f => f.tags.map(tag => [tag, f.bounds] as const)));
