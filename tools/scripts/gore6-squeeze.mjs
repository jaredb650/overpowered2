// Range trigger. The press, the bridge, the spreading wake and the lower
// landing are all game responses. The trigger supplies a moving support
// and the initial velocity of one ordinary loose piece.
import * as steady from './lib/steady.mjs';

const probe = !process.env.OP2_SHEET;
export async function before(page) {
  await page.addInitScript(() => localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false })));
  if (probe) await steady.install(page);
}

export default async function squeeze(page, helpers) {
  if (probe) {
    await steady.ready(page);
    await steady.advance(page, 500);
    helpers = steady.helpers(page, helpers);
  }
  for (let i = 0; i < 480 && !await page.evaluate(() => window.__op2?.game?.state === 'playing'); i++) {
    await page.waitForTimeout(80);
    await helpers.sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { physics, characters, player, render, gore, enemies } = ctx;
    const source = await (await fetch('/src/gore/rope.ts')).text();
    const path = source.match(/from "([^"]+\/deps\/three\.js[^"]*)"/)?.[1];
    if (!path) throw Error('Missing renderer module');
    const { Group, Vector3, Quaternion, BoxGeometry, Mesh, MeshStandardMaterial, CylinderGeometry } = await import(path);
    const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
    const params = new URLSearchParams(location.search);
    const scene = params.get('press') ?? 'tray';
    const lift = scene === 'lift';
    const tray = scene === 'tray' || lift;
    const natural = scene === 'split';
    const close = natural && params.has('close');
    if (!tray && !natural) throw Error('Use press=tray, lift or split');
    window.__lab.settings.overlay = false;
    window.__lab.hint.style.visibility = 'hidden';
    render.dynamicResolution.enabled = false;
    enemies.reset();
    if (!params.has('hud')) {
      render.viewScene.visible = false;
      const canvas = render.renderer.domElement;
      for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
      for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    }
    const eye = lift ? v(0.24, 0.05, 8.57) : tray ? v(0.81, 0.05, 8.39)
      : close ? v(-0.94, 0.05, 8.51) : v(0.82, 0.05, 8.93);
    const aim = lift ? v(-0.01, 1.25, 7.04) : tray ? v(0, 0.58, 7.02)
      : close ? v(0.09, 0.14, 7.30) : v(0.27, 0.46, 7.21);
    player.teleport(eye, Math.atan2(eye.x - aim.x, eye.z - aim.z));
    player.pitch = Math.atan2(aim.y - eye.y - 1.6, Math.hypot(eye.x - aim.x, eye.z - aim.z));
    if (!params.has('hud')) ctx.camera.setBaseFov(close ? 24 : natural ? 40 : lift ? 18 : 20);
    if (ctx.viewmodel.torch) ctx.viewmodel.torch.visible = false;
    let move, table, character;
    if (tray) {
      const { R, world } = physics;
      function deck(at, w, d, moving) {
        const group = new Group();
        render.scene.add(group);
        group.position.copy(at);
        function panel(color, x, y, z, sx, sy, sz) {
          const m = new Mesh(new BoxGeometry(sx, sy, sz),
            new MeshStandardMaterial({ color, roughness: 0.66, metalness: 0.07 }));
          m.castShadow = m.receiveShadow = true;
          m.position.set(x, y, z);
          group.add(m);
        }
        panel(0xc0cad0, 0, -0.026, 0, w, 0.052, d);
        panel(0x213546, 0, -0.072, 0, w - 0.014, 0.045, d - 0.014);
        panel(0xe0ae59, 0, -0.046, d / 2 + 0.0005, w, 0.009, 0.002);
        panel(0xe0ae59, w / 2 + 0.0005, -0.046, 0, 0.002, 0.009, d);
        for (const sign of [-1, 1]) for (const end of [-1, 1]) {
          const x = (w * 0.5 - 0.036) * sign, z = (d * 0.5 - 0.037) * end;
          const bolt = new Mesh(new CylinderGeometry(0.009, 0.009, 0.003, 6),
            new MeshStandardMaterial({ color: 0x4b535b, roughness: 0.27, metalness: 0.67 }));
          bolt.position.set(x, 0, z);
          group.add(bolt);
          if (!moving) panel(0x425867, x, -at.y / 2 - 0.04, z, 0.063, at.y - 0.08, 0.063);
        }
        if (moving) {
          panel(0x425867, -0.22, -0.345, -0.17, 0.097, 0.52, 0.097);
          panel(0x273343, -0.22, -0.61, -0.17, 0.31, 0.08, 0.26);
        }
        const type = moving ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
        const body = world.createRigidBody(type.setTranslation(...at.toArray()));
        world.createCollider(R.ColliderDesc.cuboid(w * 0.5, 0.026, d * 0.5).setTranslation(0, -0.026, 0)
          .setFriction(0.75).setRestitution(0.78).setCollisionGroups(0x1ffff), body);
        if (moving) {
          table = body;
          move = t => {
            const u = Math.min(1, Math.max(0, t / 0.86));
            group.position.copy(at).add(v(-0.26, 0, 0.04).multiplyScalar(u * u * (3 - 2 * u)));
            if (lift) {
              const f = Math.min(1, Math.max(0, (t - 0.195) / 0.18));
              group.position.y -= 0.195 * f * f * (3 - 2 * f);
            }
            table.setNextKinematicTranslation(group.position);
          };
        }
      }
      deck(lift ? v(-0.02, 1.28, 7) : v(-0.22, 0.66, 7), lift ? 1.2 : 0.86, 0.64, true);
      if (!lift) deck(v(0.31, 0.41, 7), 0.81, 0.72, false);
      physics.flushQueries();
    } else if (natural) {
      character = characters.spawn('trooper');
      render.scene.add(character.root);
      character.root.position.set(0, 0, 7);
      character.root.updateMatrixWorld(true);
    }
    window.startSqueeze = () => {
      const { liquid } = ctx.fx.core;
      const { flow, flights, pools } = liquid.runoff;
      const start = ctx.time.elapsed;
      let draws = 0;
      const count = Math.random;
      const trace = window.squeezeTake = { scene, query: location.search, start, frame: ctx.time.frame, events: [], frames: [] };
      const step = physics.step.bind(physics);
      physics.step = dt => {
        move?.(ctx.time.elapsed - start);
        step(dt);
      };
      const press = liquid.organPress.bind(liquid);
      liquid.organPress = (piece, hit) => {
        const event = { ms: Math.round(1000 * (ctx.time.elapsed - start)), piece: piece.kind,
          point: hit.point.toArray(), normal: hit.normal.toArray(), foot: hit.foot.toArray(), jet: hit.jet.toArray(),
          root: hit.root.toArray(), box: [piece.hx, piece.hy, piece.hz],
          table: !!table && hit.support.parent() === table, ink: hit.ink, accepted: press(piece, hit) };
        trace.events.push(event);
        return event.accepted;
      };
      const update = ctx.fx.update.bind(ctx.fx);
      ctx.fx.update = () => {
        update();
        if (trace.frames.length >= 168) return;
        const grip = liquid.organs?.bridges?.find(b => b.piece);
        trace.frames.push({ ms: Math.round(1000 * (ctx.time.elapsed - start)),
          pieces: gore.chunks.organPieces.map(p => [p.kind, ...p.p.toArray(), ...p.q.toArray(), p.wob]),
          table: table?.translation(), grip: grip?.strain, held: liquid.organs?.ink ?? 0, draws,
          broke: grip && grip.broke >= 0, uptake: liquid.organs?.stats.uptake ?? 0,
          flow: [flow.stats.live, flow.stats.carried, flow.stats.drips], air: flights.stats.live,
          pools: pools.stats.live, balance: liquid.balance(), calls: render.renderer.info.render.calls });
      };
      if (natural) {
        Math.random = () => { draws++; return count(); };
        const p = v(0, 1.035, 7);
        gore.slice(character, p, v(0.1, 1, 0.08).normalize(), {
          amount: 200, type: 'slash', point: p.clone(), dir: v(1, 0.05, 0).normalize(), source: 'greatsword', force: 0,
        });
      } else {
        // Match the released pose on both sides even if audio finished
        // at a different point during startup.
        let seed = 71;
        Math.random = () => {
          draws++;
          return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        };
        gore.chunks.spawn('liver', -0.075, lift ? 1.61 : 0.99, 7, 0.61, 0, 0.12, 0.14,
          new Quaternion().setFromAxisAngle(v(0, 1), 1.24), 0);
      }
      return scene;
    };
  });
  // Loading can reach play one frame earlier on a warm server. Match
  // the world tick before comparing both branches of the replay.
  const warm = await page.evaluate(() => window.__op2.ctx.time.frame);
  await helpers.sleep(16 * Math.max(28, 36 - warm));
  const mode = await page.evaluate(() => window.startSqueeze());
  await helpers.sleep(16);
  if (!probe) return mode;
  await steady.frames(page, 156);
  return page.evaluate(() => window.squeezeTake);
}
