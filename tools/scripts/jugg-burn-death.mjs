// A burning Juggernaut killed (JB_KILL fire: by fire ticks / bites, gun: by rounds) on the Test Range: does he explode and
// does the clock come back to full speed? Prints a timeline of time.slowmo, his state and any errors.
//   node tools/shot.mjs --port <yours> --url "/?map=range&dev=1" --script tools/scripts/jugg-burn-death.mjs --out tools/out/<you>/jb.png
//   JB_SHEET=1 node tools/sheet.mjs --port <yours> --url "/?map=range&dev=1" --script tools/scripts/jugg-burn-death.mjs --frames 18 --every 500 ...
// JB_KILL fire (default) | gun | tick (his own burn kills him) | kiln (the real hose); JB_AFTER seconds alight before the
// killing hits; JB_HOLD=0 lets him walk; JB_RATE thermite's rate; JB_WP=1 white phosphorus. A label top left shows the
// world clock's slow-mo factor and his state.
const KILL = process.env.JB_KILL ?? 'fire';
const AFTER = Number(process.env.JB_AFTER ?? 1.5);
const HOLD = process.env.JB_HOLD !== '0';
const RATE = Number(process.env.JB_RATE ?? 0);
const WP = process.env.JB_WP === '1';
export default async function run(page, h) {
  await page.waitForFunction(() => window.__op2?.ctx && window.__lab, null, { timeout: 300000 });
  await h.sleep(600);
  await page.evaluate(([r, wp]) => { window.__jbRate = r; window.__jbWp = wp; }, [RATE, WP]);
  const out = await page.evaluate(async ([KILL, AFTER, HOLD]) => {
    const { ctx } = window.__op2;
    const lab = window.__lab;
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    const V = p.position.constructor;
    const f = new V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const at = p.position.clone().addScaledVector(f, 14); at.y = 0;
    const e = lab.spawner.place('juggernaut', at, 'off');
    const chest0 = () => e.char.bones[2].getWorldPosition(new V());
    if (!e) return { error: 'no body' };
    if (HOLD) e.mode = 'hold';
    window.__jb = { e, log: [], errors: [] };
    addEventListener('error', ev => window.__jb.errors.push(String(ev.message)));
    let gibs = 0;
    const gib = ctx.gore.gib.bind(ctx.gore);
    ctx.gore.gib = (...a) => { gibs++; return gib(...a); };
    let booms = 0;
    const explode = ctx.combat.explode.bind(ctx.combat);
    ctx.combat.explode = (c, o) => { if (o?.source === 'juggernaut') booms++; return explode(c, o); };
    if (KILL !== 'kiln') ctx.enemies.afflict(e, 'burn', 30, 'direct');
    if (KILL === 'tick') e.health = 400;
    if (window.__jbRate) e.burnRate = window.__jbRate;
    if (window.__jbWp) { ctx.enemies.afflict(e, 'burn', 30, 'sticky'); e.burnKind = 'wp'; }
    if (KILL === 'kiln') {
      e.health = 600;
      ctx.weapons.switchTo('kiln');
      window.__jb.aim = () => {
        const c = chest0();
        const d = c.sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z);
        p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      };
    }
    const tag = document.createElement('div');
    tag.style.cssText = 'position:fixed;left:24px;top:24px;z-index:99999;font:600 28px monospace;color:#fff;background:#000a;padding:8px 14px';
    document.body.appendChild(tag);
    const start = performance.now();
    const chest = () => e.char.bones[2].getWorldPosition(new V());
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      if (t < 14) requestAnimationFrame(tick);
      if (KILL === 'kiln') { if (e.alive && t > 0.5) { window.__jb.aim(); ctx.input.simulate('fire', true); } else ctx.input.simulate('fire', false); }
      if (e.alive && t > AFTER && KILL !== 'tick' && KILL !== 'kiln') {
        if (KILL === 'fire') ctx.enemies.applyDamage(e, { amount: 400, type: 'fire', point: chest(), dir: f.clone(), force: 1, source: 'kiln', bone: 2, region: 'chest' });
        else ctx.enemies.applyDamage(e, { amount: 400, type: 'bullet', point: chest(), dir: f.clone(), force: 5, source: 'smg', bone: 2, region: 'chest' });
      }
      tag.textContent = `world clock ×${ctx.time.slowmo.toFixed(2)}   ${e.alive ? (e.burning > 0 ? 'burning' : 'alive') : e.dyingKind === 'boss' ? 'dying' : 'exploded'}`;
      window.__jb.log.push([+t.toFixed(2), +ctx.time.slowmo.toFixed(3), e.alive, e.dyingKind, +e.dying.toFixed(2), gibs, booms, [...ctx.time.requests?.keys?.() ?? []].join(',')]);
    };
    requestAnimationFrame(tick);
    return { ok: true };
  }, [KILL, AFTER, HOLD]);
  // As a trigger for tools/sheet.mjs (JB_SHEET=1) it returns at once: the sheet's own frames are the record.
  if (process.env.JB_SHEET === '1') return out;
  await h.sleep(15000);
  const res = await page.evaluate(() => {
    const L = window.__jb.log;
    const pick = L.filter((_, i) => i % 20 === 0 || i === L.length - 1);
    return { errors: window.__jb.errors, last: L[L.length - 1], pick };
  });
  console.error('[jb]', JSON.stringify({ out, ...res }));
  return res;
}
