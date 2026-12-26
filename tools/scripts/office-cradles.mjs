// The window cleaners' cradles losing a cable, an arm, both, or the parapet under one, a scene at a time from a fixed camera or, with
// `stand`, from the eyes of whoever stands on it. A trigger for tools/sheet.mjs:
//
//   CRADLE_SCENE=left OP2_SHOT_SLOTS=3 node tools/sheet.mjs --port <yours> --url "/?contract=crucible&map=office&autostart=1&dev=1&time=day" \
//     --until "window.__op2?.game?.state === 'playing'" --script tools/scripts/office-cradles.mjs --frames 120 --every 48 --pick 24 --video <out.mp4> --out <out.png>
//
// CRADLE_VIEW="x,y,z,x,y,z": the same scene from elsewhere.
const line = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** Rounds at the cable over the low (13.25) or high (22.25) end. */
const cable = (x, at, n = 3) => line(n, i => [at + i * 90, [x - 2, 1.6, 34], [x, 8.6, 19.31], 24]);
const rocket = (ms, x, y = 11, z = 18.6) => [ms, x, y, z, 'rocket', 8, 200];
export const SCENES = {
  left: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], blasts: [rocket(300, 13.25)] },
  right: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], blasts: [rocket(300, 22.25)] },
  both: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], blasts: [rocket(300, 13.25), rocket(1200, 22.25)] },
  shot: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], fire: cable(22.25, 300) },
  // Then the cable that is left, once it has come to rest.
  last: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], fire: [...cable(13.25, 300), ...cable(22.25, 3200, 5)] },
  ride: { stand: [17, 5.4, 19.1, -0.9, -0.25], fire: cable(22.25, 500) },
  rideOut: { eye: [9.4, 2.6, 30.5], look: [17.6, 4.9, 18.8], stand: [17, 5.4, 19.1, -0.9, -0.25], fire: cable(22.25, 500) },
  parapet: { eye: [29, 12.4, 27], look: [21, 8.6, 18], blasts: [[300, 22.4, 9.5, 17.5, 'satchel', 8, 420]] },
  roof: { eye: [15, 12.6, 9.5], look: [21.6, 9.6, 18], blasts: [[300, 22.4, 9.5, 17.5, 'satchel', 8, 420]] },
  perch: { eye: [-7, 14.4, 5], look: [-17, 13.6, -7.5], blasts: [rocket(300, -14.25, 19, -6.6)] },
};

const scene = () => {
  const s = { ...SCENES[process.env.CRADLE_SCENE ?? 'left'] }, view = (process.env.CRADLE_VIEW ?? '').split(',').map(Number);
  return view.length === 6 ? { ...s, eye: view.slice(0, 3), look: view.slice(3) } : s;
};

export default async function (page, h) {
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await page.evaluate(scene => {
    const { ctx } = window.__op2, p = ctx.player, v = a => p.position.clone().set(a[0], a[1], a[2]), { objects } = ctx.world;
    p.modifiers.invulnerable = true;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.despawn?.(e);
    ctx.world.reset();
    const at = scene.stand ?? [-30, 0.1, 44, 0, 0];
    p.teleport(v(at), at[3]);
    p.pitch = at[4];
    const { camera } = ctx.render, draw = ctx.render.render.bind(ctx.render);
    const eye = scene.eye && v(scene.eye), look = scene.look && v(scene.look);
    // The sandbox clock is frozen: what happens when is counted in the game's own time.
    const todo = [...(scene.fire ?? []).map(([ms, ...a]) => [ms, () => {
      const from = v(a[0]), d = v(a[1]).sub(from).normalize(), hit = ctx.physics.raycast(from, d, 60, 1);
      if (!hit) return;
      ctx.fx.impact(hit.point, hit.normal, 'metal', 1);
      objects.damageExplosive(hit.collider, a[2], 'smg', hit.point);
    }]), ...(scene.blasts ?? []).map(([ms, x, y, z, source, radius, damage]) => [ms, () => ctx.combat.explode(v([x, y, z]), { radius, damage, kind: 'rocket', source, team: 'player' })])];
    const t0 = ctx.time.elapsed;
    window.__cradle = [];
    ctx.render.render = () => {
      const t = (ctx.time.elapsed - t0) * 1000;
      for (let i = todo.length - 1; i >= 0; i--) if (t >= todo[i][0]) todo.splice(i, 1)[0][1]();
      window.__cradle.push([Math.round(t), ...objects.cradles.all.flatMap(c => c.p.toArray().map(n => +n.toFixed(2))), p.position.toArray().map(n => +n.toFixed(2)).join(' ')]);
      ctx.viewmodel.root.visible = false;
      if (eye) { camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look); camera.fov = 62; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); }
      draw();
    };
  }, scene());
  await h.sleep(48);
}
