/**
 * Getting on top of the Office, tried the way a person tries it: run at the building from anywhere outside it, hold W, jump at
 * the wall, look up and jump again off anything the hands catch. Same rules on any build, so two builds can be compared.
 *
 *   node tools/scripts/parkour-snags.mjs --roof [attempts] [seed]
 */
import * as THREE from 'three';

export async function main(args: string[]): Promise<void> {
  const attempts = Number(args[0] ?? 600);
  let seed = Number(args[1] ?? 3);
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const g = globalThis as Record<string, unknown>;
  g.location = { search: '?map=office', href: 'http://x/', hostname: 'x' };
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  g.document = { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) };
  const { World } = await import('../../src/world/World');
  const { createHeadlessGame } = await import('../../src/player/testkit/headless');
  const plan = await import('../../src/world/map/office/plan');
  const game = await createHeadlessGame(() => {});
  const ctx = game.ctx as unknown as Record<string, any>;
  ctx.weapons = { occupy() {} };
  const world = new World(game.ctx);
  ctx.world = world;
  await world.build();
  ctx.physics.flushQueries();
  const p = game.player as any, input = game.input as any, nav = (world as any).navGraph;
  const { B, LV } = plan;
  const keys = ['forward', 'jump'];
  let roof = 0, upstairs = 0, done = 0;
  const times: number[] = [];
  const out = new THREE.Vector3();
  while (done < attempts) {
    // A side of the building, a place along it, 7 to 12 m out, on the ground.
    const side = Math.floor(rnd() * 4), off = 7 + rnd() * 5;
    const x = side < 2 ? B.x0 + 2 + rnd() * (B.x1 - B.x0 - 4) : side === 2 ? B.x0 - off : B.x1 + off;
    const z = side < 2 ? (side === 0 ? B.z1 + off : B.z0 - off) : B.z0 + 2 + rnd() * (B.z1 - B.z0 - 4);
    if (!nav.nearest(new THREE.Vector3(x, 0.2, z), 1, out) || Math.abs(out.y) > 0.5) continue;
    done++;
    const yaw = (side === 0 ? 0 : side === 1 ? Math.PI : side === 2 ? -Math.PI / 2 : Math.PI / 2) + (rnd() - 0.5) * 0.35;
    const react = 0.1 + rnd() * 0.15, jumpAt = 1.6 + rnd() * 1.2;
    for (const k of keys) input.simulate(k, false);
    input.consumeLook();
    p.reset();
    p.teleport(new THREE.Vector3(out.x, 0.05, out.z), yaw);
    for (let i = 0; i < 6; i++) game.frame(1 / 60);
    input.simulate('forward', true);
    let held = 0, stuck = 0, press = 0, best = 0, up = false, t = 0;
    const hit = { toi: 0, normal: new THREE.Vector3(), point: new THREE.Vector3(), collider: null };
    for (; t < 9; t += 1 / 60) {
      p.pitch = p.hanging || p.clinging ? 0.6 : 0.1;
      let jump = false;
      const ahead = p.body.castRay(new THREE.Vector3(p.pos.x, p.pos.y + 0.7, p.pos.z), new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), 6, hit) ? hit.toi : 9;
      held = p.hanging ? held + 1 / 60 : 0;
      stuck = p.grounded && p.speed < 2 ? stuck + 1 / 60 : 0;
      if (p.grounded && ahead < jumpAt && p.speed > 8) jump = true;
      if (held > react) { jump = true; held = -0.4; }
      if (stuck > 0.25) { jump = true; stuck = 0; }
      if (jump && press <= 0) press = 0.08;
      input.simulate('jump', press > 0);
      press -= 1 / 60;
      p.yaw = yaw;
      game.frame(1 / 60);
      best = Math.max(best, p.pos.y);
      if (p.grounded && p.pos.y > LV.f2 - 0.2) up = true;
      if (p.grounded && p.pos.y > LV.roof - 0.1) break;
    }
    if (p.grounded && p.pos.y > LV.roof - 0.1) { roof++; times.push(t); }
    if (up) upstairs++;
  }
  times.sort((a, b) => a - b);
  console.log(`${done} attempts: on the roof ${roof} (${((100 * roof) / done).toFixed(0)}%), first floor or higher ${upstairs} (${((100 * upstairs) / done).toFixed(0)}%), median time to the roof ${times[times.length >> 1]?.toFixed(1) ?? '-'} s`);
}
