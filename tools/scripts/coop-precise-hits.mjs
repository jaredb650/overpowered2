// A guest fires the Gimlet into the vest, with the host's copy in a different pose.
// Compare the wound written on the shot frame with the one written from the claim.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ahead, calm, dummy, give, live, startParty, teleport } from './coop-kit.mjs';

export default async (page, h) => {
  const p = await startParty(page, { sleep: h.sleep, players: 2 });
  try {
    await live(p);
    await calm(p.host);
    const near = await ahead(p.host, 7);
    const uid = await dummy(p.host, near.at, 'trooper');
    await teleport(p.guest, near.spawn, near.yaw);
    await give(p.guest, 'gimlet');
    for (const peer of p.pages) {
      await peer.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid);
      await peer.evaluate(uid => {
        const { ctx } = window.__op2;
        const e = ctx.enemies.alive.find(e => e.uid === uid);
        e.health = 5000;
        window.__preciseProof = { hits: [] };
        const write = e.char.wound;
        e.char.wound = function (hit) {
          const result = write.call(this, hit);
          if (hit.surface?.part === -1) {
            const b = this.book;
            const start = b.base + (b.count - 1) * 12;
            window.__preciseProof.hits.push({ point: [...b.data.slice(start, start + 3)], kind: hit.kind, bone: hit.bone, frame: ctx.time.frame });
          }
          return result;
        };
      }, uid);
    }
    await p.host.evaluate(uid => {
      const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
      e.char.anim.play('stagger');
    }, uid);
    const shot = await p.guest.evaluate(uid => {
      const { ctx } = window.__op2;
      const e = ctx.enemies.alive.find(e => e.uid === uid);
      const o = ctx.player.eye.clone();
      const target = e.char.bones[2].localToWorld(o.clone().set(.06, .03, .05));
      const dir = target.sub(o).normalize();
      const hit = ctx.enemies.raycast(o, dir, 15, true);
      if (hit?.enemy.uid !== uid || hit.surface?.part !== -1) return { immediate: false, reason: 'the ray did not strike cloth' };
      const frame = ctx.time.frame;
      ctx.combat.fireRay(o, dir, { source: 'gimlet', type: 'bullet', damage: 40, force: 10, maxDistance: 15 });
      return { immediate: window.__preciseProof.hits[0]?.frame === frame, frame, region: hit.region };
    }, uid);
    if (!shot.immediate) return { ok: false, failure: shot.reason ?? 'no wound on the firing frame' };
    await p.host.waitForFunction(() => window.__preciseProof.hits.length > 0, null, { timeout: 10000 });
    const [host, guest] = await Promise.all(p.pages.map(peer => peer.evaluate(() => window.__preciseProof.hits)));
    const error = Math.hypot(...host[0].point.map((x, i) => x - guest[0].point[i]));
    const ok = error < .002 && host[0].bone === guest[0].bone && host[0].kind === guest[0].kind;
    const result = { ok, checks: ok ? ['guest wound on the firing frame', 'host and guest use the same point on the vest'] : [],
      failure: ok ? undefined : 'the wound on the host differs from the shot-frame wound', errorMm: error * 1000, shot, host, guest };
    await writeFile(join(h.outDir, 'precise-hits.json'), JSON.stringify(result, null, 2));
    return result;
  } finally {
    for (const g of p.guests) await g.close();
  }
};
