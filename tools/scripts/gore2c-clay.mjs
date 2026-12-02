// Gore overhaul 2c: the limb stump models alone on a grey post, or on a body. Driven by env:
//   G2C_SHOTS = "name|json options|view;..." where options go to window.__limbstumps.show.
export default async function (page, { shot, sleep }) {
  const list = (process.env.G2C_SHOTS ?? '').split(';').filter(Boolean);
  const out = [];
  for (const item of list) {
    const [name, json, view] = item.split('|');
    await page.evaluate(async ([o, v]) => { await window.__limbstumps.show(JSON.parse(o), v); }, [json, view ?? 'joint']);
    await sleep(350);
    await shot(name);
    out.push(name);
  }
  return { shots: out, tris: process.env.G2C_TRIS ? await page.evaluate(() => window.__limbstumps.tris()) : undefined };
}
