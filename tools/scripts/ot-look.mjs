// Endless Humans Overtime, piece 1E: pictures of the Council's extension form and of General Whitcombe's box.
//
//   OT_LOOK=form node tools/shot.mjs --port 5304 --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" --dpr 2 --w 1440 --h 900 \
//     --script tools/scripts/ot-look.mjs --out tools/out/ot-1e/form.png --wait 500 --timeout 240
//
// OT_LOOK=form: the form over the paused run, written to <out>. OT_LOOK=box: Whitcombe's box in each mood and the Commander's,
// cropped to the box, written to <out>-<mood>.png and <out>-commander.png. Prints whether any form text is clipped or overlaps.
const look = process.env.OT_LOOK ?? 'form';

export default async function otLook(page, h) {
  const until = async (fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await page.evaluate(fn)) return true;
      await h.sleep(200);
    }
    return false;
  };
  await until(() => window.__op2?.game?.state === 'playing', 90000);
  await h.sleep(1500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.takeDamage = () => {};
    ctx.enemies.killAll('test');
    // The dev page's mouse hint sits over the box: not part of the look.
    const st = document.createElement('style');
    st.textContent = '.lab-hint { visibility: hidden !important; }';
    document.head.append(st);
  });
  if (look === 'form') {
    await page.evaluate(() => window.__op2.ctx.hud.offerOvertime());
    await h.sleep(1200);
    const fit = await page.evaluate(() => {
      const form = document.querySelector('.ot-form');
      const r = form.getBoundingClientRect();
      const bad = [];
      const els = [...form.querySelectorAll('*')].filter(e => e.children.length === 0 && e.textContent.trim());
      for (const e of els) {
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') bad.push(`clipped: ${e.textContent.slice(0, 40)}`);
        const b = e.getBoundingClientRect();
        if (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1) bad.push(`outside form: ${e.textContent.slice(0, 40)}`);
        if (b.bottom > innerHeight || b.right > innerWidth) bad.push(`off screen: ${e.textContent.slice(0, 40)}`);
      }
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const a = els[i].getBoundingClientRect();
        const b = els[j].getBoundingClientRect();
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2 && !els[i].closest('.ot-stamp') && !els[j].closest('.ot-stamp')) bad.push(`overlap: "${els[i].textContent.slice(0, 30)}" / "${els[j].textContent.slice(0, 30)}"`);
      }
      const small = els.map(e => [e.textContent.slice(0, 30), parseFloat(getComputedStyle(e).fontSize)]).filter(([, s]) => s < 11);
      return { form: [Math.round(r.width), Math.round(r.height)], view: [innerWidth, innerHeight], bad, small };
    });
    console.log('OT_FIT', JSON.stringify(fit));
    await h.shot('');
    return fit;
  }
  // The box: each of Whitcombe's moods, then the Commander's, cropped to the box.
  const out = process.env.OT_OUT;
  const line = 'This is Theatre Command. The Outpost\'s commander is dead. From now on, you deal with me.';
  const shots = [];
  for (const mood of ['assessing', 'engaged', 'committed', 'total', 'commander']) {
    await page.evaluate(([m, text]) => {
      const box = window.__op2.ctx.hud.commander;
      box.mood = m === 'commander' ? 'assessing' : m;
      box.say([{ speaker: m === 'commander' ? 'commander' : 'theatre', tone: 'smug', parts: [{ id: 'x', text: m === 'commander' ? 'You\'ve been busy. Seventeen of my lads. I counted. I\'m very good at counting.' : text, clip: null }] }]);
    }, [mood, line]);
    await h.sleep(2600);
    const el = await page.$('.cmd-box.on');
    await el.screenshot({ path: `${out}-${mood}.png` });
    shots.push(`${out}-${mood}.png`);
  }
  return shots;
}
