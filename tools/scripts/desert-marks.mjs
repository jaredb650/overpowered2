// Desert Raid's marks against the built map: for every squad of the sections on foot, where each man would really appear (the host's own
// spread and nav snap), what is under his feet, and whether anything solid is where his body goes. Also every rack, drop and checkpoint.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-marks.mjs --out tools/out/you/marks.png --wait 500
export default async function desertMarks(page, h) {
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  return page.evaluate(async () => {
    const { ctx, campaign } = window.__op2, { mission } = campaign.runner, V = ctx.player.position.constructor;
    const { CG } = await import('/src/core/contracts.ts');
    const nav = ctx.world.nav, down = new V(0, -1, 0), out = [];
    const r = n => +n.toFixed(1);
    const check = (label, at) => {
      const want = new V(...at), got = new V(), row = { label, want: at.map(r) };
      if (!nav.nearest(want, 4, got)) { got.copy(want); row.noNav = true; }
      row.got = got.toArray().map(r);
      row.moved = r(got.distanceTo(want));
      const floor = ctx.physics.raycast(got.clone().setY(got.y + 0.6), down, 3, CG.World);
      row.floor = floor ? r(got.y + 0.6 - floor.distance) : 'NONE';
      const up = ctx.physics.raycast(got.clone().setY(got.y + 0.2), new V(0, 1, 0), 1.6, CG.World);
      if (up) row.roofAt = r(up.distance);
      const boxed = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, z]) => ctx.physics.raycast(got.clone().setY(got.y + 0.9), new V(x, 0, z), 0.4, CG.World)).length;
      if (boxed) row.walls = boxed;
      if (row.moved > 1.5 || row.noNav || row.floor === 'NONE' || row.roofAt || row.walls > 1 || Math.abs(row.floor - row.got[1]) > 0.3) row.bad = true;
      return row;
    };
    const beats = ['the_warren', 'pump_yard', 'high_terraces', 'salt_cave', 'the_plane'];
    for (const b of mission.beats) {
      if (!beats.includes(b.id)) continue;
      out.push(check(`${b.id} CHECKPOINT`, mission.marks[b.checkpoint.at].at));
      for (const s of [...b.start, ...(b.cues ?? []).flatMap(c => c.run)]) {
        if (s.do === 'drop' || s.do === 'rack') out.push(check(`${b.id} ${s.do} ${s.item ?? s.weapon}`, mission.marks[s.at].at));
        if (s.do !== 'squad') continue;
        const m = mission.marks[s.at].at;
        s.men.forEach((id, seat) => {
          const a = seat * 2.4, reach = seat === 0 ? 0 : 1.6 * Math.sqrt(seat);
          out.push(check(`${b.id} ${s.tag}#${seat} ${id}`, [m[0] + Math.cos(a) * reach, m[1], m[2] + Math.sin(a) * reach]));
        });
      }
    }
    return out.map(o => `${o.bad ? 'BAD ' : '    '}${o.label}  want ${o.want} got ${o.got} moved ${o.moved} floor ${o.floor}${o.roofAt ? ` roof +${o.roofAt}` : ''}${o.walls ? ` walls ${o.walls}` : ''}${o.noNav ? ' NO NAV' : ''}`);
  });
}
