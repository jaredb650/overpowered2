// Overtime map marks (piece 1C), drawn over a top-down picture of the map. Run on the map sandbox:
//   node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=office" --script tools/scripts/ot-marks-top.mjs \
//     --out tools/out/<you>/office-marks.png --dpr 2 --w 1440 --h 900 --wait 2000
// Hover points: cyan ring (rope spread) with the hover height. Drop points: orange circle at their radius. Tank pads: red
// 6 x 11 m outline with an arrow for the gun's facing. Player starts: white, with the 15 m keep-out ring. Approach headings:
// arrows in the legend. Frame pads: magenta dashed circle 7 m across. Every point is projected at its own height, so roof marks sit on the roof.
export default async function (page, { sleep, shot }) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__op2?.world?.navGraph)) break;
    await sleep(500);
  }
  const info = await page.evaluate(async () => {
    const world = window.__op2.world;
    const id = world.def.id;
    const plan = id === 'office' ? await import('/src/world/map/office/plan.ts') : await import('/src/world/map/killhouse/plan.ts');
    const marks = id === 'office' ? plan.OFFICE_MARKS : plan.KILLHOUSE_MARKS;
    const render = world.ctx.render;
    const cam = render.camera;
    if (render.scene.fog) render.scene.fog = null;
    // Straight down, north (-Z) up the screen, a narrow lens so walls barely lean.
    const b = world.def.bounds;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const spanX = b.max.x - b.min.x, spanZ = b.max.z - b.min.z;
    cam.fov = 24;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const h = Math.max(spanZ / 2 / tan, spanX / 2 / (tan * cam.aspect)) * 1.04;
    cam.position.set(cx, h, cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(cx, 0, cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    window.__otCam = { cx, cz, h };
    return { id, h, starts: world.playerSpawns.map(s => [s.position.x, s.position.y, s.position.z]), marks };
  });
  // The sandbox's fly camera writes the camera each frame only on keys; hold ours a few frames anyway.
  await sleep(1200);
  await page.evaluate(info => {
    const world = window.__op2.world;
    const cam = world.ctx.render.camera;
    const V3 = cam.position.constructor;
    const old = document.getElementById('ot-marks');
    if (old) old.remove();
    const cv = document.createElement('canvas');
    cv.id = 'ot-marks';
    const dpr = devicePixelRatio;
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:50;pointer-events:none';
    document.body.appendChild(cv);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const P = (x, y, z) => {
      const v = new V3(x, y, z).project(cam);
      return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight];
    };
    const mpp = (x, y, z) => { const a = P(x, y, z), c = P(x + 1, y, z); return Math.hypot(c[0] - a[0], c[1] - a[1]); };
    const label = (t, x, y, col) => {
      g.font = '600 12px ui-monospace,monospace';
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(t, x, y);
      g.fillStyle = col; g.fillText(t, x, y);
    };
    const m = info.marks;
    // Mark labels are queued and placed last, each in the first spot round its mark that stays on screen and clear of the
    // legend and of every label already placed.
    const queue = [];
    const tag = (t, ax, ay, r, col) => queue.push({ t, ax, ay, r, col });
    const lx = 16, ly = 16, lw = 300, lh = 168 + 18 * m.approaches.length;
    const taken = [{ x0: lx, y0: ly, x1: lx + lw, y1: ly + lh }];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const placeAll = () => {
      g.font = '600 12px ui-monospace,monospace';
      for (const q of queue) {
        const w = g.measureText(q.t).width, H = 14;
        let best = null, bestCost = Infinity;
        for (const gap of [4, 18, 34, 52]) {
          for (const [dx, dy] of [[1, 0], [1, -1], [1, 1], [-1, 0], [-1, -1], [-1, 1], [0, 1], [0, -1]]) {
            const x = dx > 0 ? q.ax + q.r + gap : dx < 0 ? q.ax - q.r - gap - w : q.ax - w / 2;
            const yb = dy > 0 ? q.ay + q.r + gap + H - 3 : dy < 0 ? q.ay - q.r - gap : q.ay + 4;
            const box = { x0: x - 2, y0: yb - H + 1, x1: x + w + 2, y1: yb + 4 };
            const off = box.x0 < 2 || box.y0 < 2 || box.x1 > innerWidth - 2 || box.y1 > innerHeight - 2;
            const cost = (off ? 1e6 : 0) + taken.reduce((c, t) => c + overlap(box, t), 0) + gap;
            if (cost < bestCost) { bestCost = cost; best = { x, yb, box }; }
            if (!off && cost === gap) break;
          }
          if (bestCost === gap) break;
        }
        taken.push(best.box);
        label(q.t, best.x, best.yb, q.col);
      }
    };
    // Player starts and the 15 m ring.
    for (const [x, y, z] of info.starts) {
      const [sx, sy] = P(x, y, z), k = mpp(x, y, z);
      g.setLineDash([6, 5]); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(sx, sy, 15 * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(sx, sy, 4, 0, Math.PI * 2); g.fill();
    }
    tag('START (15 m ring)', P(...info.starts[0])[0], P(...info.starts[0])[1], 6, '#fff');
    for (const p of m.pads) {
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      const at = (a, b) => P(p.x + a * c - b * s, p.y, p.z - a * s - b * c);
      const pts = [at(-3, -5.5), at(3, -5.5), at(3, 5.5), at(-3, 5.5)];
      g.fillStyle = 'rgba(255,60,60,0.28)'; g.strokeStyle = '#ff4a4a'; g.lineWidth = 2.5;
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
      const [ax, ay] = at(0, 0), [bx, by] = at(0, 7.5);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.beginPath(); g.arc(bx, by, 3.5, 0, Math.PI * 2); g.fillStyle = '#ff4a4a'; g.fill();
      tag(`PAD ${p.id} (${p.label})`, ax, ay, 5.5 * mpp(p.x, p.y, p.z), '#ff8080');
    }
    for (const f of m.mechPads) {
      const [sx, sy] = P(f.x, f.y, f.z), k = mpp(f.x, f.y, f.z);
      g.strokeStyle = '#ff50e0'; g.lineWidth = 2; g.setLineDash([10, 5]);
      g.beginPath(); g.arc(sx, sy, f.radius * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      tag(`F ${f.id}`, sx, sy, f.radius * k, '#ff9cf0');
    }
    for (const d of m.drop) {
      const [sx, sy] = P(d.x, d.y, d.z), k = mpp(d.x, d.y, d.z);
      g.fillStyle = 'rgba(255,160,40,0.3)'; g.strokeStyle = '#ffa028'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(sx, sy, d.radius * k, 0, Math.PI * 2); g.fill(); g.stroke();
      tag(`D ${d.id}${d.level === 'ground' ? '' : ' [' + d.level + ']'}`, sx, sy, d.radius * k, '#ffc070');
    }
    for (const hv of m.hover) {
      const [sx, sy] = P(hv.x, hv.y, hv.z), k = mpp(hv.x, hv.y, hv.z);
      g.strokeStyle = '#30e0ff'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(sx, sy, 2 * k, 0, Math.PI * 2); g.stroke();
      g.setLineDash([3, 4]); g.beginPath(); g.arc(sx, sy, 6 * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(sx - 5, sy); g.lineTo(sx + 5, sy); g.moveTo(sx, sy - 5); g.lineTo(sx, sy + 5); g.stroke();
      tag(`H ${hv.id} +${hv.hover}m${hv.level === 'ground' ? '' : ' [' + hv.level + ']'}`, sx, sy, 2 * k, '#80f0ff');
    }
    // Legend with the approach headings.
    g.fillStyle = 'rgba(8,12,20,0.82)'; g.fillRect(lx, ly, lw, lh);
    label(`${m.map.toUpperCase()} - Overtime marks (north up, ceiling ${m.ceiling} m)`, lx + 10, ly + 20, '#fff');
    label(`cyan: hover x${m.hover.length} (rope 2 m, rotor 6 m dashed)`, lx + 10, ly + 42, '#80f0ff');
    label(`orange: drop x${m.drop.length} (circle = radius)`, lx + 10, ly + 60, '#ffc070');
    label(`red: tank pad x${m.pads.length} (6 x 11 m, dot = facing)`, lx + 10, ly + 78, '#ff8080');
    label(`magenta: Frame pad x${m.mechPads.length} (7 m across)`, lx + 10, ly + 96, '#ff9cf0');
    label('white: player start, 15 m ring', lx + 10, ly + 114, '#fff');
    label(`approaches x${m.approaches.length} (direction of travel):`, lx + 10, ly + 136, '#d0ffb0');
    const ox = lx + 250, oy = ly + 136 + 9 * m.approaches.length;
    m.approaches.forEach((a, i) => {
      label(`${a.id} at ${a.altitude} m`, lx + 20, ly + 156 + 18 * i, '#d0ffb0');
      const dx = -Math.sin(a.yaw), dz = -Math.cos(a.yaw);
      // North (-Z) is up the screen, east (+X) right.
      g.strokeStyle = '#a8ff70'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(ox - dx * 30, oy - dz * 30); g.lineTo(ox + dx * 30, oy + dz * 30); g.stroke();
      g.beginPath(); g.arc(ox + dx * 30, oy + dz * 30, 3.5, 0, Math.PI * 2); g.fillStyle = '#a8ff70'; g.fill();
    });
    placeAll();
  }, info);
  await sleep(300);
  await shot('marks');
  return { map: info.id, height: info.h, hover: info.marks.hover.length, drop: info.marks.drop.length, pads: info.marks.pads.length, mechPads: info.marks.mechPads.length, approaches: info.marks.approaches.length };
}
