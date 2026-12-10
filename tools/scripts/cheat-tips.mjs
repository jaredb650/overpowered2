// The cheat panel's hover box: opens the panel, rests the mouse on a cut-off button, a described button and a checkbox, and shoots each.
export default async function (page, { sleep, shot }) {
  for (let i = 0; i < 180; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing')) break;
    await sleep(500);
  }
  await sleep(800);
  await page.keyboard.press('F1');
  await sleep(500);
  const hover = async (selector, name) => {
    const box = await page.locator(selector).first();
    await box.evaluate(el => {
      for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    });
    await box.scrollIntoViewIfNeeded();
    await sleep(400);
    const b = await box.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(900);
    return await shot(name);
  };
  const tipText = () => page.evaluate(() => document.querySelector('.lab-tip')?.innerText ?? null);
  const out = {};
  await hover('.lab-panel button:has-text("JUGGERNAUT")', 'tip-enemy');
  out.enemy = await tipText();
  await hover('.lab-panel button:has-text("Unlock shop wave locks")', 'tip-shop');
  out.shop = await tipText();
  await hover('.lab-panel .lab-check:has-text("God mode")', 'tip-god');
  out.god = await tipText();
  await hover('.lab-panel button:has-text("Quiver: draw it")', 'tip-quiver');
  out.quiver = await tipText();
  await page.mouse.move(100, 100);
  await sleep(400);
  out.gone = await page.evaluate(() => getComputedStyle(document.querySelector('.lab-tip')).display);
  return out;
}
