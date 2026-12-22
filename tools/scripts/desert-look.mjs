// Desert Raid's map from the player's own eye. LOOK=name,name picks some. Each is [x, eye height over the ground, z, look x, y, z].
//   node tools/shot.mjs --port <yours> --url "/?sandbox=map&map=desert" --script tools/scripts/desert-look.mjs --out tools/out/you/look.png --w 1440 --h 900
const V = {
  start: [0, 2.6, 398, 4, 9, 338], needle: [2, 2.6, 366, 6, 9, 338], reveal: [4, 2.6, 330, -10, 6, 240], dunes: [-14, 2.6, 274, 16, 6, 190],
  post: [8, 2.6, 240, 40, 4, 222], bend: [12, 2.6, 204, -20, 6, 100], salt: [-10, 2.6, 160, 0, 6, 62], gate: [0, 2.6, 100, 0, 5, 62], back: [0, 2.6, 110, 0, 9, 338],
  wallW: [-20, 2.6, 82, -50, 4, 58], wallE: [24, 2.6, 82, 60, 4, 58], battlement: [-30, 5.3, 58, 0, 5, 62],
  avenue: [0, 1.65, 52, 0, 3, 0], avenue2: [2, 1.65, 26, -12, 3, -12], west: [-22, 1.65, 37, -46, 2.5, 12], east: [26, 1.65, 38, 50, 3, 8], market: [22, 1.65, 16, -10, 2.4, 14], alley: [-38, 1.65, 10, -20, 2.5, -8], roofs: [-16, 5.3, 42, 6, 4, 0], nest: [-14, 5.3, 23.5, 3, 1, -4],
  pump: [0, 1.65, -10, 0, 7, -44], pumpW: [-4, 1.65, -34, -34, 6, -34], pumpE: [6, 1.65, -20, 28, 4, -42], drop: [-20, 1.65, -24, -6, -2, -29],
  sewer: [0, -3.85, -32, 0, -4, -60], gallery: [-5, -3.85, -42, 3, -4, -62], sewerExit: [0, -3.85, -72, 9, -4, -80],
  terrace: [0, 1.65, -83, 2, 7, -130], terraceW: [-6, 1.65, -90, -30, 6, -112], terraceE: [10, 1.65, -92, 32, 6, -118], tier2: [0, 5.3, -106, 4, 7, -146], tier3: [-30, 8.9, -138, 10, 4, -96], cavemouth: [0, 3, -132, 0, 2, -160],
  cave: [0, -0.85, -158, 0, 0, -190], caveW: [6, -0.85, -170, -10, 0, -182], caveN: [-3, -0.85, -186, 0, 1.5, -204],
  forecourt: [0, 1.65, -203, 0, 6, -238], planeE: [30, 1.65, -206, 0, 5, -232], planeW: [-34, 1.65, -214, 2, 6, -236], bay: [0, 3.15, -220, 0, 3, -256], throne: [0, 3.15, -250, 0, 3, -264], bypass: [51, 2.6, -170, 51, 4, -60],
  closeMud: [22.6, 1.65, 33.4, 17, 2.4, 28], closeTin: [28, 1.65, 9.6, 22, 1.8, 4], closeGate: [3, 1.65, 74, 9.5, 5.4, 62], closeWall: [-20, 1.65, 70, -28, 2.6, 62], closeCave: [-4.6, -0.85, -172.4, -8.4, -1.4, -175.4], closeThrone: [0.6, 3.15, -257.6, 0, 2.6, -262.6], closeTent: [-6.4, 1.65, -87, -12, 2.6, -92], closePlane: [-12, 1.65, -219, -2, 4, -229],
  above: [90, 80, 170, 0, 0, -40], aboveN: [-90, 90, -300, 0, 0, -120], aboveS: [70, 60, 420, 0, 0, 240],
};
export default async function (page, { sleep, shot }) {
  for (let i = 0; i < 240; i++) { if (await page.evaluate(() => !!window.__op2?.view)) break; await sleep(250); }
  const want = process.env.LOOK ? process.env.LOOK.split(',') : Object.keys(V);
  await page.evaluate(async v => {
    const { groundY } = await import('/src/world/map/desert/land.ts');
    for (const [n, [x, h, z, lx, ly, lz]] of Object.entries(v)) window.__op2.world.spec.view(n, x, h + groundY(x, z), z, lx, ly + (lz > 96 ? groundY(lx, lz) : 0), lz);
  }, V);
  for (const v of want) { await page.evaluate(n => window.__op2.view(n), v); await sleep(Number(process.env.OP2_SETTLE ?? 500)); await shot(v); }
  return await page.evaluate(() => window.__op2.stats());
}
