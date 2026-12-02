// Walk the real player into Badlands dune 0, the boulder and rim mesa 7 (east side, clear of the dune); log how far in
// it got and take a still of each stop (<out>-<name>.png).
//   node tools/shot.mjs --port 5281 --url "/?map=badlands&autostart=1" --script tools/scripts/badlands-solid.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 800 --timeout 120 --out tools/out/badlands-solid/after.png
const A = Math.PI * 0.125;
const SPOTS = [
  { name: 'dune0', a: A, from: 122, pitch: 0.05 },
  { name: 'boulder0', a: A, from: 70, pitch: 0.05, off: 0 },
];
export default async function run(page, h) {
  await page.waitForFunction(() => !!window.__op2?.ctx?.waves && window.__op2.game.state === 'playing', null, { timeout: 120000, polling: 50 });
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    setInterval(() => { ctx.player.modifiers.invulnerable = true; }, 100);
  });
  const base = (process.env.WALK_OUT ?? 'tools/out/badlands-solid/walk');
  for (const s of SPOTS) {
    const r = await page.evaluate(async s => {
      const { ctx } = window.__op2;
      const P = ctx.player;
      const V = P.position.constructor;
      const frame = () => new Promise(r => requestAnimationFrame(r));
      const dx = Math.cos(s.a), dz = Math.sin(s.a);
      ctx.time.paused = false;
      P.teleport(new V(dx * s.from, 0.1, dz * s.from), Math.atan2(-dx, -dz));
      P.pitch = s.pitch;
      for (let i = 0; i < 10; i++) await frame();
      ctx.input.simulate('forward', true);
      const end = ctx.time.playerElapsed + 5;
      while (ctx.time.playerElapsed < end) await frame();
      ctx.input.simulate('forward', false);
      for (let i = 0; i < 5; i++) await frame();
      const p = P.position;
      return { name: s.name, startR: s.from, stopR: +Math.hypot(p.x, p.z).toFixed(2), angle: +(Math.atan2(p.z, p.x) * 180 / Math.PI).toFixed(1) };
    }, s);
    console.log('WALK ' + JSON.stringify(r));
    await page.screenshot({ path: `${base}-${s.name}.png` });
  }
}
