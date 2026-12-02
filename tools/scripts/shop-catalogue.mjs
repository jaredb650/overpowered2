// Procurement's slot catalogue (Mods page) and grouped Weapons page, in the real game, with the numbers a polish pass needs:
// how big the floating gun is, whether it stays inside its own area, whether the page scrolls, whether the mod card cuts its text.
//
//   node tools/shot.mjs --port 5284 --url "/?contract=outpost&autostart=1" --script tools/scripts/shop-catalogue.mjs \
//     --wait 500 --timeout 240 --dpr 2 --w 1440 --h 900 --out tools/out/shop-polish/after.png
//
// Endless Humans (contract outpost), a break after wave 5 with 4,200 credits: the Harrow with Red dot, AP rounds, Extended
// magazine and Weapon light fitted; the Ultramag with Suppressor, Reflex sight, Extended magazine and Weapon light; the Sword (its
// one mod is locked until a later wave); the Quiver with Cluster heads; the Shotgun and the Rivet stock. Then the same shop at
// wave 10 for the Quiver's 16 mods in 7 slot columns. Screenshots are named <out>-<name>.png; the result lists the numbers.
// SHOP_STEP=sweep also hovers every tile of the Harrow, Ultramag, Quiver, Shotgun and Rivet and reports the worst case.
export default async function shopCatalogue(page, h) {
  await page.evaluate(prelude);
  const out = {};
  out.playing = await until(page, h, () => window.__op2?.game?.state === 'playing' && window.__op2.ctx.contracts.shop != null);
  out.contract = await page.evaluate(() => window.__op2.ctx.contracts.active?.id ?? window.__op2.ctx.contracts.current?.id ?? null);

  // The break, the money, the guns and their fitted mods.
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.wave = 5;
    ctx.waves.phase = 'intermission';
    ctx.waves.nextWaveIn = 600;
    ctx.contracts.shop.credits = 4200;
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    const W = ctx.weapons;
    const kit = {
      harrow: ['reddot', 'harrowAp', 'harrowMag', 'harrowLight'],
      ultramag: ['ultramagCan', 'ultramagDot', 'ultramagMag', 'ultramagLight'],
      quiver: ['quiverCluster'],
      sword: [], shotgun: [], rivet: [],
    };
    for (const [gun, mods] of Object.entries(kit)) {
      W.give(gun);
      for (const m of mods) { W.grantMod(m); W.fitMod(m, true); }
    }
  });
  await open(page, h);
  out.opened = await page.evaluate(() => window.sh.state());

  // The Weapons page with the Harrow selected.
  // Hover, not click: Enter or a click on an owned gun jumps to its Mods page.
  await page.locator('.pc-row', { hasText: 'Harrow' }).first().hover();
  await h.sleep(900);
  await h.shot('weapons-harrow');
  out.weaponsCard = await page.evaluate(() => ({
    role: document.querySelector('.pc-role')?.textContent ?? null,
    modsHead: document.querySelector('.pc-gun-mods-h')?.textContent ?? null,
  }));

  // The Mods page.
  await page.evaluate(() => window.sh.tab('Mods'));
  await h.sleep(900);
  out.rail = await page.evaluate(() => [...document.querySelectorAll('.pc-gun-row')].map(r => r.textContent));
  await h.shot('rail');

  // The Harrow hovering Holo sight (replaces Red dot).
  await gun(page, h, 'Harrow');
  await page.hover('.pc-tile[data-mod="harrowHolo"]');
  await h.sleep(1400);
  await h.shot('harrow-holo');
  out.harrowHolo = await measure(page);

  // The Ultramag hovering Compensator (replaces Suppressor).
  await gun(page, h, 'Ultramag');
  await page.hover('.pc-tile[data-mod="ultramagComp"]');
  await h.sleep(1400);
  await h.shot('ultramag-comp');
  out.ultramagComp = await measure(page);

  // The rest of the five: Shotgun, Rivet, Sword.
  for (const [name, key] of [['Shotgun', 'shotgun'], ['Rivet', 'rivet']]) {
    await gun(page, h, name);
    await page.hover('.pc-tile');
    await h.sleep(1200);
    await h.shot(`${key}-hover`);
    out[`${key}Hover`] = await measure(page);
  }
  await gun(page, h, 'Sword');
  await h.sleep(900);
  await h.shot('sword');
  out.sword = await measure(page);

  // The Quiver at wave 10: all 16 mods in 7 slot columns, up to 4 tiles deep.
  await page.keyboard.press('Escape');
  await h.sleep(500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.wave = 10;
    ctx.contracts.shop.credits = 4200;
  });
  await open(page, h);
  await page.evaluate(() => window.sh.tab('Mods'));
  await h.sleep(700);
  await gun(page, h, 'Quiver');
  await page.hover('.pc-tile[data-mod="quiverWide"]');
  await h.sleep(1400);
  await h.shot('quiver-mods');
  out.quiver = await measure(page);

  if (process.env.SHOP_STEP === 'sweep') out.sweep = await sweep(page, h);
  return out;
}

function prelude() {
  const frame = () => new Promise(r => requestAnimationFrame(r));
  window.sh = {
    frame,
    async frames(n) { for (let i = 0; i < n; i++) await frame(); },
    state() {
      const { ctx, game } = window.__op2;
      const s = ctx.contracts.shop;
      return {
        game: game.state, screen: ctx.hud.screens.name, credits: s?.credits, wave: ctx.waves.wave, phase: ctx.waves.phase,
        owned: [...ctx.weapons.owned], fitted: [...ctx.weapons.fitted],
      };
    },
    tab(name) {
      const el = [...document.querySelectorAll('.pc-tabs *')].find(e => e.children.length === 0 && e.textContent.trim() === name);
      el?.click();
      return !!el;
    },
    clickRow(sel, name) {
      const el = [...document.querySelectorAll(sel)].find(e => e.textContent.includes(name));
      el?.click();
      return !!el;
    },
    // Where the floating gun is on screen (CSS px) against the box it was given and the chips under it.
    gunBox() {
      const proc = window.__op2.ctx.hud.screens.screens.procurement;
      const st = proc.stage;
      const V = st.camera.position.constructor;
      st.scene.updateMatrixWorld(true);
      st.camera.updateMatrixWorld(true);
      const p = new V();
      let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
      const vw = innerWidth, vh = innerHeight;
      const walk = o => {
        if (!o.visible) return;
        if (o.isMesh && o.geometry) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          const bb = o.geometry.boundingBox;
          for (let i = 0; i < 8; i++) {
            p.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z)
              .applyMatrix4(o.matrixWorld).project(st.camera);
            const x = (p.x * 0.5 + 0.5) * vw, y = (-p.y * 0.5 + 0.5) * vh;
            l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
          }
        }
        for (const c of o.children) walk(c);
      };
      walk(st.turntable);
      return { l, t, r, b };
    },
  };
}

async function until(page, h, test, tries = 160) {
  for (let i = 0; i < tries; i++) {
    if (await page.evaluate(test)) return true;
    await h.sleep(250);
  }
  return false;
}

async function open(page, h) {
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.events.emit('shop:open', {});
  });
  await h.sleep(1200);
}

// Select a gun on the Mods rail (a click on its row), and let the camera and slot angle settle.
async function gun(page, h, name) {
  await page.evaluate(n => window.sh.clickRow('.pc-gun-row', n), name);
  await h.sleep(500);
}

async function measure(page) {
  await page.evaluate(() => window.sh.frames(4));
  return page.evaluate(() => {
    const rect = sel => {
      const e = document.querySelector(sel);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    };
    const g = window.sh.gunBox();
    const stage = rect('.pc-cat-stage');
    const chips = rect('.pc-chips-bar');
    const title = rect('.pc-cat-gs');
    const card = document.querySelector('.pc-cat-card');
    const main = document.querySelector('.pc-cat-main');
    const tiles = [...document.querySelectorAll('.pc-tile')].map(e => e.getBoundingClientRect().bottom);
    const legend = rect('.pc-legend');
    const lore = document.querySelector('.pc-cat-clore');
    const round = n => Math.round(n * 10) / 10;
    return {
      gun: { l: round(g.l), t: round(g.t), r: round(g.r), b: round(g.b), w: round(g.r - g.l), h: round(g.b - g.t) },
      stageBox: stage && { w: round(stage.w), h: round(stage.h), t: round(stage.t), b: round(stage.b) },
      chipsTop: chips && round(chips.t),
      // Negative gaps mean the model runs into the title, the chips or out of its box.
      gapBelowToChips: chips && round(chips.t - g.b),
      gapAboveToTitle: title && round(g.t - title.b),
      insideBox: stage && g.l >= stage.l - 1 && g.r <= stage.r + 1 && g.t >= stage.t - 1 && g.b <= chips.t + 1,
      pageScroll: document.documentElement.scrollHeight - innerHeight,
      mainScroll: main && main.scrollHeight - main.clientHeight,
      lowestTile: tiles.length ? round(Math.max(...tiles)) : null,
      legendTop: legend && round(legend.t),
      cardCut: card && card.scrollHeight - card.clientHeight,
      loreCut: lore && lore.scrollHeight - lore.clientHeight,
      loreLines: lore && Math.round(lore.getBoundingClientRect().height / parseFloat(getComputedStyle(lore).lineHeight)),
      cardText: document.querySelector('.pc-cat-clore')?.textContent.slice(-40) ?? null,
    };
  });
}

// Every tile of five guns, hovered in turn: is the model always inside its box, and does the card ever cut its text?
async function sweep(page, h) {
  const res = {};
  for (const name of ['Harrow', 'Ultramag', 'Quiver', 'Shotgun', 'Rivet']) {
    await gun(page, h, name);
    const mods = await page.evaluate(() => [...document.querySelectorAll('.pc-tile')].map(e => e.dataset.mod));
    let worstGapBelow = 1e9, worstGapAbove = 1e9, outside = 0, cardCut = 0, loreCut = 0, maxLore = 0;
    for (const m of mods) {
      await page.hover(`.pc-tile[data-mod="${m}"]`);
      await h.sleep(900);
      const r = await measure(page);
      worstGapBelow = Math.min(worstGapBelow, r.gapBelowToChips);
      worstGapAbove = Math.min(worstGapAbove, r.gapAboveToTitle);
      if (!r.insideBox) outside++;
      if (r.cardCut > 0) cardCut++;
      if (r.loreCut > 0) loreCut++;
      maxLore = Math.max(maxLore, r.loreLines);
    }
    res[name] = { tiles: mods.length, worstGapBelow, worstGapAbove, outside, cardCut, loreCut, maxLoreLines: maxLore };
  }
  return res;
}
