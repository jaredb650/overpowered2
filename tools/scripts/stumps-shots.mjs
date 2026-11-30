// The generic stumps (src/gore/stumps, docs/notes/stumps.md), photographed in the stumps sandbox.
//   node tools/shot.mjs --port <yours> --url "/?sandbox=stumps" --script tools/scripts/stumps-shots.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 3000 --out tools/out/stumps/x.png
// STUMPS_MODE:
//   sheet   (default) one contact sheet of all six, labelled, on STUMPS_ARCH (default `bust`) from STUMPS_VIEW (default `three`)
//   all     every picture of the set: per stump a three-quarter and a top view alone and a view seated on a body
//           (STUMPS_BODY, default trooper), then the fit proof on STUMPS_FIT (default husk,trooper,juggernaut)
// Files land next to --out as <name>.png.
const mode = process.env.STUMPS_MODE ?? 'sheet';
const KINDS = ['brainpan', 'jaw', 'shear', 'shell', 'spike', 'neckhole'];
const LABEL = {
  brainpan: '1 BRAIN PAN  top of the skull gone', jaw: '2 JAW  everything above the lower jaw gone',
  shear: '3 SHEAR  one side sliced off', shell: '4 SHELL  face blown out from behind',
  spike: '5 SPIKE  spine and a shard of skull', neckhole: '6 NECK HOLE  whole decapitation',
};

/** Draws `tiles` ([kind, arch, view, label]) into one labelled grid over the page. */
async function sheet(page, h, name, tiles, cols) {
  await page.evaluate(([cols, n]) => {
    const dpr = devicePixelRatio;
    const out = document.createElement('canvas');
    const rows = Math.ceil(n / cols);
    out.width = innerWidth * dpr;
    out.height = innerHeight * dpr;
    out.id = 'stump-sheet';
    out.dataset.cols = cols;
    out.dataset.rows = rows;
    out.style.cssText = `position:fixed;left:0;top:0;z-index:9;background:#05070a;width:${innerWidth}px;height:${innerHeight}px;display:none`;
    document.body.appendChild(out);
  }, [cols, tiles.length]);
  for (let i = 0; i < tiles.length; i++) {
    const [kind, arch, view, label] = tiles[i];
    await page.evaluate(([k, a, v]) => window.__stumps.show(k, a, v), [kind, arch, view]);
    await h.sleep(350);
    await page.evaluate(([i, label]) => {
      const s = window.__stumps;
      s.render.render();
      const out = document.getElementById('stump-sheet');
      const cols = +out.dataset.cols, rows = +out.dataset.rows;
      const c = out.getContext('2d');
      const src = document.querySelector('canvas#game');
      const w = out.width / cols, hh = out.height / rows;
      // The middle of the frame, in the tile's shape.
      const zoom = 0.96;
      let sw = src.width * zoom, sh = sw * (hh / w);
      if (sh > src.height * zoom) { sh = src.height * zoom; sw = sh * (w / hh); }
      const col = i % cols, row = Math.floor(i / cols);
      c.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, col * w, row * hh, w, hh);
      const dpr = devicePixelRatio;
      c.fillStyle = 'rgba(5,7,10,0.72)';
      c.fillRect(col * w, row * hh, w, 26 * dpr);
      c.fillStyle = '#f2f4f7';
      c.font = `600 ${14 * dpr}px ui-monospace, monospace`;
      c.fillText(label, col * w + 10 * dpr, row * hh + 18 * dpr);
      c.strokeStyle = '#05070a';
      c.lineWidth = 2 * dpr;
      c.strokeRect(col * w, row * hh, w, hh);
    }, [i, label]);
  }
  await page.evaluate(() => { document.getElementById('stump-sheet').style.display = 'block'; });
  await h.sleep(250);
  await h.shot(name);
  await page.evaluate(() => document.getElementById('stump-sheet').remove());
}

async function single(page, h, name, kind, arch, view) {
  await page.evaluate(([k, a, v]) => window.__stumps.show(k, a, v), [kind, arch, view]);
  await h.sleep(500);
  await h.shot(name);
}

export default async function shots(page, h) {
  for (let i = 0; i < 80; i++) {
    if (await page.evaluate(() => !!window.__stumps)) break;
    await h.sleep(250);
  }
  const arch = process.env.STUMPS_ARCH ?? 'bust';
  const view = process.env.STUMPS_VIEW ?? 'three';
  const tris = await page.evaluate(() => window.__stumps.tris());
  if (mode === 'sheet') {
    await sheet(page, h, process.env.STUMPS_NAME ?? `sheet-${arch}-${view}`, KINDS.map(k => [k, arch, view, LABEL[k]]), 3);
    return { tris };
  }
  const body = process.env.STUMPS_BODY ?? 'trooper';
  const fits = (process.env.STUMPS_FIT ?? 'husk,trooper,juggernaut').split(',');
  await sheet(page, h, 'contact-sheet', KINDS.map(k => [k, 'bust', 'three', `${LABEL[k]}  (${tris[k]} tris)`]), 3);
  await sheet(page, h, 'contact-sheet-on-body', KINDS.map(k => [k, body, k === 'neckhole' ? 'three' : 'front', `${LABEL[k]}  on a ${body}`]), 3);
  await sheet(page, h, 'contact-sheet-top', KINDS.map(k => [k, 'bust', 'top', `${LABEL[k]}  from above`]), 3);
  for (const k of KINDS) {
    await single(page, h, `${k}-1-three`, k, 'bust', 'three');
    await single(page, h, `${k}-2-top`, k, 'bust', 'top');
    await single(page, h, `${k}-3-on-${body}`, k, body, 'body');
  }
  for (const k of KINDS) {
    await sheet(page, h, `fit-${k}`, fits.map(a => [k, a, 'three', `${k} on ${a}`]), fits.length);
  }
  return { tris };
}
