// Sets one Advisor move up on open ground in the Kill House (or the Office) and gives the order, for videos and sheets.
//
//   ADV_MOVE=kick|dive|vault|smoke|roll|slip|patch|swagger ADV_VIEW=player|side \
//   node tools/sheet.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" \
//     --until "window.__op2?.game?.state==='playing' && !!window.__lab" --script tools/scripts/elite-advisor-stage.mjs \
//     --frames 120 --every 16 --w 1440 --h 900 --video <out.mp4> --out <out.png>
//
// Also runs under shot.mjs (it reports what happened). The player cannot be hurt. ADV_SIDE=-1 looks from the other side.
// Under tools/clip.mjs (video with sound) set ADV_CLIP=1: the order is then given by `during`, once recording runs.
// ADV_MOVE=leap finds a gap on the Kill House's raised walks; the others use the yard.
export default async function (page, h) {
  const info = await stage(page, h);
  if (!process.env.ADV_CLIP) info.started = await trigger(page, process.env.ADV_MOVE ?? 'kick');
  return info;
}

export async function during(page) {
  await trigger(page, process.env.ADV_MOVE ?? 'kick');
}

async function stage(page, { sleep }) {
  const move = process.env.ADV_MOVE ?? 'kick';
  const view = process.env.ADV_VIEW ?? 'player';
  const side = Number(process.env.ADV_SIDE ?? 1);
  const out = Number(process.env.ADV_DIST ?? 0);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 150000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  // Long enough for the first wave's banner and the opening speech to be out of the way.
  for (let i = 0; i < 60; i++) await sleep(120);
  const info = await page.evaluate(async ({ move, view, side, out }) => {
    const { ctx } = window.__op2;
    const lab = await import('/src/enemies/outpost/elite/adv/lab.ts');
    const adv = await import('/src/enemies/outpost/elite/advisors.ts');
    const path = await import('/src/enemies/outpost/elite/adv/path.ts');
    const moves = await import('/src/enemies/outpost/elite/adv/moves.ts');
    void lab;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
    // The wave's speeches and banners are not what the video is about.
    document.head.insertAdjacentHTML('beforeend', '<style>.lab-hint,.hud-feed,.np,.banners,.cmd,.bb-layer,.col-right,.callout{display:none!important}</style>');
    ctx.enemies.killAll('lab');
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const clear = (a, b) => { const d = b.clone().sub(a); const len = d.length(); return !ctx.physics.raycast(a, d.normalize(), len, 1); };
    const pov = view !== 'side';
    const dist = out || (pov ? { kick: 5.6, dive: 7, smoke: 8, roll: 11, slip: 6, patch: 5, swagger: 11, vault: 8, leap: 8 }
      : { kick: 5.6, dive: 10, smoke: 9, roll: 11, slip: 7, patch: 6.5, swagger: 12, vault: 8, leap: 8 })[move] || 8;
    // Lateral moves: from the side camera they go to the player's right, in the player's own view to his left (the gun
    // covers the right), starting a little right of centre so they cross the middle of the screen.
    const travel = { dive: 4.2, roll: 2.4, slip: 1.3 }[move] ?? 0;
    const lateralMove = travel > 0;
    const start = pov && lateralMove ? (move === 'dive' ? 1.8 : move === 'roll' ? 1.1 : 0.6) : 0;
    const goes = pov && lateralMove ? -1 : 1;
    // The most open stretch of yard: somewhere to stand and a bearing with room ahead and to both sides.
    let best = null;
    for (let x = -18; x <= 18; x += 2) for (let z = -33; z <= 33; z += 2) {
      const p = new V(x, 0, z);
      const g = nav.groundHeight(x, 2, z);
      if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
      for (let k = 0; k < 8; k++) {
        const yaw = (k / 8) * Math.PI * 2;
        const f = new V(Math.sin(yaw), 0, Math.cos(yaw)), r = new V(-f.z, 0, f.x);
        let score = 0;
        for (const [s, o] of [[0, 4], [0, 8], [0, 12], [-3, 8], [3, 8], [-5, 6], [5, 6], [-3, 12], [3, 12], [-5, 3], [5, 3]]) {
          const q = p.clone().addScaledVector(f, o).addScaledVector(r, s);
          const gy = nav.groundHeight(q.x, 2, q.z);
          // Clear at knee height too: low crates stop a kick or a dive as surely as walls.
          if (!Number.isNaN(gy) && Math.abs(gy) < 0.2 && clear(new V(p.x, 1.2, p.z), new V(q.x, 1.2, q.z)) && clear(new V(p.x, 0.45, p.z), new V(q.x, 0.45, q.z))) score++;
        }
        // Side to side across the middle, for dives and rolls.
        for (const o of [4, 8, 12]) {
          const c = p.clone().addScaledVector(f, o);
          if (clear(new V(c.x, 0.45, c.z), new V(c.x - r.x * 5, 0.45, c.z - r.z * 5)) && clear(new V(c.x, 0.45, c.z), new V(c.x + r.x * 5, 0.45, c.z + r.z * 5))) score++;
        }
        // A lateral move must stay in the player's sight all the way: rounds fired from behind a pillar bury it in dust.
        let hidden = 0;
        if (lateralMove) {
          for (let n = 0; n <= 4; n++) {
            const q = p.clone().addScaledVector(f, dist).addScaledVector(r, start + goes * travel * (n / 4));
            for (const h of [0.5, 1.3]) if (!clear(new V(p.x, 1.6, p.z), new V(q.x, h, q.z))) hidden++;
          }
        }
        const rank = score * 100 - hidden * 400 - Math.hypot(x - 2, z - 20) - (f.z < 0.9 ? 20 : 0);
        if (!best || rank > best.rank) best = { rank, score, p, yaw, f, r };
      }
    }
    let { p, f, r } = best;
    const at = (o, s) => {
      const q = p.clone().addScaledVector(f, o).addScaledVector(r, s);
      const gy = nav.groundHeight(q.x, 2, q.z);
      if (!Number.isNaN(gy)) q.y = gy;
      return q;
    };
    let places = move === 'patch' ? [at(dist, -0.55), at(dist, 0.45)] : [at(dist, start)];
    window.__side = goes;
    if (move === 'vault') {
      // Waist cover with room both sides of it: stand him on one side and the player on the other.
      const pw = moves.pathWorld(ctx);
      const v = path.newVault();
      let found = null;
      for (let x = -19; x <= 19 && !found; x += 0.5) for (let z = -34; z <= 34 && !found; z += 0.5) {
        const g = nav.groundHeight(x, 1.5, z);
        if (Number.isNaN(g) || Math.abs(g) > 0.2) continue;
        for (let k = 0; k < 4 && !found; k++) {
          const yaw = (k / 4) * Math.PI * 2;
          const d = new V(Math.sin(yaw), 0, Math.cos(yaw));
          const a = new V(x, g, z);
          if (!path.findVault(pw, a, d, v) || v.height < 0.8) continue;
          const viewer = v.land.clone().addScaledVector(d, 4.5);
          const vg = nav.groundHeight(viewer.x, 1.5, viewer.z);
          if (Number.isNaN(vg) || Math.abs(vg) > 0.2) continue;
          viewer.y = vg;
          const s = new V(-d.z, 0, d.x);
          // Room for a side camera.
          const mid = v.hand.clone().setY(1.3);
          const camAt = mid.clone().addScaledVector(s, 5);
          const camOther = mid.clone().addScaledVector(s, -5);
          if (!clear(mid, camAt) && !clear(mid, camOther)) continue;
          if (!clear(new V(viewer.x, 1.6, viewer.z), new V(a.x, 1.6, a.z))) continue;
          found = { a, d, viewer, height: v.height };
        }
      }
      if (!found) return { error: 'no vault spot' };
      p = found.viewer;
      f = found.d.clone().negate();
      r = new V(-f.z, 0, f.x);
      places = [found.a];
      window.__vaultHeight = found.height;
    }
    if (move === 'leap') {
      // A gap on a raised walk, with somewhere beyond the landing for the player to stand and watch him come.
      const pw = moves.pathWorld(ctx);
      const land = new V();
      let found = null;
      for (let x = -26; x <= 26 && !found; x += 0.5) for (let z = -36; z <= 36 && !found; z += 0.5) {
        const g = nav.groundHeight(x, 4.9, z);
        if (Number.isNaN(g) || g < 4) continue;
        for (let k = 0; k < 8 && !found; k++) {
          const yaw = (k / 8) * Math.PI * 2;
          const d = new V(Math.sin(yaw), 0, Math.cos(yaw));
          const a = new V(x, g, z);
          const goal = a.clone().addScaledVector(d, 9);
          if (!path.findLeap(pw, a, goal, land) || Math.abs(land.y - g) > 0.3 || land.distanceTo(a) < 3.2) continue;
          const way = land.clone().sub(a).setY(0).normalize();
          // A real hole under the flight, not just a stair.
          const mid = a.clone().lerp(land, 0.5);
          const below = ctx.physics.raycast(new V(mid.x, g + 0.5, mid.z), new V(0, -1, 0), 8, 1);
          if (!below || below.distance < 2) continue;
          for (const back of [4.5, 3.5, 6, 2.8]) {
            const viewer = land.clone().addScaledVector(way, back);
            const vg = nav.groundHeight(viewer.x, g + 0.5, viewer.z);
            if (Number.isNaN(vg) || Math.abs(vg - g) > 0.3) continue;
            viewer.y = vg;
            if (!path.footing(pw, viewer.x, vg, viewer.z) || !clear(new V(viewer.x, vg + 1.6, viewer.z), new V(a.x, g + 1.2, a.z))) continue;
            found = { a, viewer, d: way, land: land.clone() };
            break;
          }
        }
      }
      if (!found) return { error: 'no gap found' };
      p = found.viewer;
      f = found.d.clone().negate();
      r = new V(-f.z, 0, f.x);
      places = [found.a];
      window.__leapTo = found.land;
    }
    // A swagger needs a player who is not aiming at him: his crosshair held on a man is a threat.
    ctx.player.teleport(p.clone(), Math.atan2(-f.x, -f.z) + (move === 'swagger' ? -0.26 : 0));
    const o = ctx.enemies.outpost;
    const men = o.elite.deploy('advisors', places, places.map(() => 'elite_advisor'));
    for (const e of men) {
      e.yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
      e.speedMul = 0;
      e.attacks = [];
    }
    const debug = adv.advisorsOf(o.elite);
    const soldiers = men.map(e => o.soldierOf(e));
    for (const s of soldiers) {
      const st = s.elite.advisor;
      st.kickAt = st.diveAt = st.dodgeAt = st.jumpAt = 1e9;
      st.smokes = 0;
      st.patchAt = 1e9;
    }
    window.__adv = { men, soldiers, debug, p, f, r };
    if (view === 'side') {
      // What the camera looks at (the middle of the move's travel). Lateral moves (dive, roll, slip) go to the player's right.
      const lateral = lateralMove;
      const target = lateral ? places[0].clone().addScaledVector(r, travel * 0.5)
        : move === 'patch' ? places[0].clone().lerp(places[1], 0.5) : move === 'swagger' ? at(dist - 2, 0)
        : move === 'kick' ? at(dist * 0.45, 0) : move === 'vault' ? places[0].clone().lerp(p, 0.25) : places[0].clone();
      // Over the cover, not inside it.
      target.y = (target.y || 0) + (move === 'dive' ? 0.95 : move === 'vault' ? 1.5 : 1.1);
      // Every part of the way must be in view, not only the middle.
      if (move === 'leap') target.copy(places[0]).lerp(window.__leapTo, 0.5).y += 1.1;
      const along = move === 'leap' ? [places[0], window.__leapTo]
        : lateral ? [places[0], places[0].clone().addScaledVector(r, travel)]
        : move === 'kick' ? [places[0], at(1.5, 0)] : move === 'vault' ? [places[0], p.clone().lerp(places[0], 0.4)]
        : move === 'patch' ? places : [places[0]];
      // The patch is done on the knees, so the camera has to see their feet too.
      const low = move === 'vault' ? 1.5 : move === 'patch' ? 0.1 : 0.5;
      const points = along.flatMap(q => [new V(q.x, (q.y || 0) + low, q.z), new V(q.x, (q.y || 0) + 1.7, q.z)]);
      // The angle wanted, from the way he came: broadside for most, from the player's side for the lateral ones.
      const base = Math.atan2(-f.x, -f.z);
      const wanted = lateral || move === 'patch' || move === 'smoke' ? base - 0.35 * side : Math.atan2(r.x * side, r.z * side);
      const room = c => [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]
        .every(d => !ctx.physics.raycast(c, new V(...d), 0.35, 1));
      let camAt = null;
      let bestScore = 1e9;
      for (let i = 0; i < 32; i++) {
        const a = wanted + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 16);
        for (const far of [5.6, 4.6, 6.6, 3.8, 7.6, 3]) {
          for (const up of [0.55, 1.1, 0.2, 1.8]) {
            const c = new V(target.x + Math.sin(a) * far, target.y + up, target.z + Math.cos(a) * far);
            // Both ways: a camera inside a solid sees out, so the ray is cast from it too.
            if (!clear(target, c) || !clear(c, target) || !room(c)) continue;
            const hidden = points.filter(q => !clear(c, q)).length;
            const score = hidden * 100 + Math.abs(Math.atan2(Math.sin(a - wanted), Math.cos(a - wanted))) * 10 + Math.abs(far - 5.2) * 2 + Math.abs(up - 0.55) * 2;
            if (score < bestScore) { bestScore = score; camAt = c; }
          }
        }
      }
      if (!camAt) camAt = target.clone().add(new V(0, 2, 0)).addScaledVector(r, 3);
      const R = ctx.render;
      const draw = R.render.bind(R);
      R.render = () => {
        const cam = R.camera;
        cam.position.copy(camAt);
        cam.lookAt(target);
        cam.fov = 55;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        R.viewScene.visible = false;
        draw();
      };
      document.head.insertAdjacentHTML('beforeend', '<style>#ui,.lab-panel,.lab-aim{display:none!important}</style>');
    }
    return { dist, men: men.length, cover: window.__vaultHeight };
  }, { move, view, side, out });
  if (info.error) throw new Error(info.error);
  // Let him settle where he stands.
  for (let i = 0; i < 12; i++) await sleep(48);
  return info;
}

/** The order, once he is standing ready. */
function trigger(page, move) {
  return page.evaluate(move => {
    const A = window.__adv;
    const s = A.soldiers[0];
    const st = s.elite.advisor;
    st.kickAt = st.diveAt = st.dodgeAt = st.jumpAt = st.patchAt = 0;
    st.smokes = 2;
    if (move === 'swagger' || move === 'vault') for (const e of A.men) e.speedMul = 1;
    if (move === 'patch') {
      A.soldiers[1].e.health = A.soldiers[1].e.maxHealth * 0.35;
    }
    // Lateral moves are called outright so they always go the same way (his left, the player's right).
    const m = A.debug.moves;
    let started = true;
    if (move === 'dive') started = m.dive(s, window.__side);
    else if (move === 'roll') started = m.dodge(s, true, window.__side);
    else if (move === 'slip') started = m.dodge(s, false, window.__side);
    else if (move === 'kick') started = m.kick(s);
    else if (move === 'smoke') started = m.smoke(s);
    else if (move === 'leap') started = m.jumpTo(s, window.__leapTo);
    else A.debug.order(s, move);
    // One move and no more: the video is of this one.
    if (move !== 'vault' && move !== 'patch') st.kickAt = st.diveAt = st.dodgeAt = st.jumpAt = st.patchAt = 1e9;
    if (move !== 'smoke') st.smokes = 0;
    window.__after = () => { st.kickAt = st.diveAt = st.dodgeAt = st.jumpAt = st.patchAt = 1e9; };
    if (move === 'vault' || move === 'patch') setTimeout(window.__after, 700);
    return started;
  }, move);
}
