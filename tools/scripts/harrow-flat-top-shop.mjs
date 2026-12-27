// The Harrow's Flat Top in Procurement: a break with no money at all, the tile hovered, clicked (free, no question asked), then with the
// ACOG, then the integrated sight hovered (it takes the Flat Top off).
//
//   node tools/shot.mjs --port 5291 --url "/?contract=outpost&autostart=1" --script tools/scripts/harrow-flat-top-shop.mjs \
//     --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/flat-top/shop.png
export default async function flatTopShop(page, h) {
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.contracts.shop != null).catch(() => false)) break;
    await h.sleep(300);
  }
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.wave = 1;
    ctx.waves.phase = 'intermission';
    ctx.waves.nextWaveIn = 600;
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    ctx.weapons.give('harrow');
    ctx.weapons.grantMod('harrowAcog');
    ctx.weapons.grantMod('harrowIsight');
    ctx.contracts.shop.credits = 0;
    ctx.events.emit('shop:open', {});
  });
  await h.sleep(1200);
  await page.evaluate(() => {
    [...document.querySelectorAll('.pc-tabs *')].find(e => e.children.length === 0 && e.textContent.trim() === 'Mods')?.click();
  });
  await h.sleep(700);
  await page.evaluate(() => { [...document.querySelectorAll('.pc-gun-row')].find(e => e.textContent.includes('Harrow'))?.click(); });
  await h.sleep(700);
  const read = () => page.evaluate(() => ({
    credits: window.__op2.ctx.contracts.shop.credits,
    fitted: [...window.__op2.ctx.weapons.fitted].filter(m => m.startsWith('harrow')),
    tile: document.querySelector('.pc-tile[data-mod="harrowFlatTop"]')?.textContent,
    role: document.querySelector('.pc-cat-crole')?.textContent ?? document.querySelector('.pc-cat-card')?.textContent,
  }));
  const out = {};
  const hover = async (id, name) => {
    await page.hover(`.pc-tile[data-mod="${id}"]`);
    await h.sleep(1500);
    out[name] = await read();
    await h.shot(name);
  };
  await hover('harrowFlatTop', 'hover');
  await page.click('.pc-tile[data-mod="harrowFlatTop"]');
  await h.sleep(800);
  out.bought = await read();
  await page.click('.pc-tile[data-mod="harrowAcog"]');
  await h.sleep(500);
  await hover('harrowAcog', 'acog');
  await hover('harrowIsight', 'isight-hover');
  return out;
}
