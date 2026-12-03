// A cavitating round that bursts a head (docs/notes/wounds.md, "Head bursts"), as tools/sheet.mjs's trigger on the frozen
// clock: Badlands, an enemy spawned by the lab's spawn panel, the Cavitation slider saved before load, the Awl fired at his
// head from the player's own eye. The sheet then steps exact 16 ms frames: the head balloons, then bursts.
//
//   node tools/sheet.mjs --port <yours> --url "/?contract=badlands&autostart=1" --script tools/scripts/cavitation-headburst.mjs \
//     --dpr 2 --w 1440 --h 900 --frames 12 --every 16 --crop 470,180,500,420 --out tools/out/<you>/head.png
//
// HEAD_ENEMY: husk or trooper (husk). HEAD_GUN: awl (awl). HEAD_DIST: metres (3.5). HEAD_STRENGTH: the slider (10).
// HEAD_SLOW: world time scale from just before the shot (1, full speed; 0.1 a tenth). HEAD_PUFF: every blood puff slider's
// step (0 is 25%; unset leaves them). HEAD_TURN: radians he is turned from facing the player (0.3). HEAD_HITTEXT: the
// hit text setting (2 is off, so the score over his head does not hide it; unset leaves it).
// HEAD_HOW: fire (the gun, default), stomp (a head stomp through the combat system's strike, as the game's stomp kills),
// blast (gore's headshot as a blast's 'head' outcome calls it, the blast about 1.5 m off, between him and the player, the hit's direction from it).
const env = process.env;
const enemy = env.HEAD_ENEMY ?? 'husk';
const gun = env.HEAD_GUN ?? 'awl';
const dist = Number(env.HEAD_DIST ?? 3.5);
const strength = Number(env.HEAD_STRENGTH ?? 10);
const slow = Number(env.HEAD_SLOW ?? 1);
const turn = Number(env.HEAD_TURN ?? 0.3);
const puff = env.HEAD_PUFF;
const hitText = env.HEAD_HITTEXT;
const how = env.HEAD_HOW ?? 'fire';

export async function before(page) {
  await page.addInitScript(([value, puffAt, text]) => {
    try {
      const key = 'op2.settings.v1';
      const s = JSON.parse(localStorage.getItem(key) ?? '{}');
      s.cavitation = value;
      if (puffAt !== null) {
        for (const k of ['bloodPuffScale', 'bloodPuffBullet', 'bloodPuffShotgun', 'bloodPuffHeadshot', 'bloodPuffHeadburst', 'bloodPuffLimb', 'bloodPuffBlowout', 'bloodPuffGib']) s[k] = puffAt;
      }
      if (text !== null) s.hitText = text;
      localStorage.setItem(key, JSON.stringify(s));
    } catch { /* a fresh profile */ }
  }, [strength, puff === undefined ? null : Number(puff), hitText === undefined ? null : Number(hitText)]);
}

export default async function headburst(page, h) {
  // The frozen clock moves only when told: on through loading and the drop-in until the game is played.
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate(() => !!window.__lab && window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(250);
  }
  await page.evaluate(o => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    window.__lab.settings.overlay = false;
    ctx.weapons.give(o.gun);
    ctx.weapons.switchTo(o.gun);
  }, { gun });
  await h.sleep(1500);
  const placed = await page.evaluate(o => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const V = P.position.constructor;
    P.pitch = 0;
    const f = P.forward;
    const at = new V(P.position.x + f.x * o.dist, 0, P.position.z + f.z * o.dist);
    at.y = ctx.world.nav.groundHeight(at.x, 3, at.z);
    const e = window.__lab.spawner.place(o.enemy, at, 'off');
    e.yaw += o.turn;
    window.__head = e;
    return !!e;
  }, { enemy, dist, turn });
  if (!placed) throw new Error('no enemy placed');
  await h.sleep(1500);
  const aim = await page.evaluate(o => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    const e = window.__head;
    e.char.root.updateMatrixWorld(true);
    const i = e.char.rig.bones.findIndex(b => b.name === 'head');
    const t = e.char.bones[i].getWorldPosition(new P.position.constructor());
    t.y += 0.06;
    const eye = P.eye;
    const dx = t.x - eye.x, dy = t.y - eye.y, dz = t.z - eye.z;
    P.yaw = Math.atan2(-dx, -dz);
    P.pitch = Math.asin(dy / Math.hypot(dx, dy, dz));
    if (o.slow < 1) ctx.time.pushScale('headProbe', o.slow, 0, 0);
    return { head: t.toArray().map(n => +n.toFixed(2)) };
  }, { slow });
  await h.sleep(200);
  if (how !== 'fire') {
    await page.evaluate(o => {
      const { ctx } = window.__op2;
      const e = window.__head;
      const V = ctx.player.position.constructor;
      const i = e.char.rig.bones.findIndex(b => b.name === 'head');
      const head = e.char.bones[i].getWorldPosition(new V());
      if (o.how === 'stomp') {
        const opt = ctx.combat.strikeOptions('melee', 'stomp');
        ctx.combat.strike(e, head, new V(0, 1, 0), new V(0, -1, 0), i, 'head', 500, opt);
      } else {
        // Between him and the player, off to the right: the blast's centre, and the hit's way from it to his head.
        const f = ctx.player.forward;
        const at = head.clone().add(new V(-f.z - f.x, -0.3, f.x - f.z).multiplyScalar(1.1));
        const dir = head.clone().sub(at).normalize();
        ctx.gore.headshot(e.char, { amount: 300, type: 'explosive', source: 'frag', point: head.clone(), dir, force: 30, region: 'head', bone: i });
      }
    }, { how });
    return aim;
  }
  // The trigger is pulled and held (a bolt gun fires once): the sheet's first frame is the next one, the shot's.
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
  return aim;
}
